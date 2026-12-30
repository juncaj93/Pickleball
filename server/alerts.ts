// Telegram alerts to the organizer (Settings > Alerts). Only player taps
// cause them: never the organizer's own taps, the demo, or Pretend it's....
// The message goes out after the tap has its answer, with a short timeout,
// so a slow or broken Telegram can't slow down or break anyone's tap. The
// bot token and chat ID are Cloudflare secrets: they never reach a browser
// and the bot only ever messages that one chat.
import { type AlertPerson, type AlertPrefs, alertMessage, cashOutUsedMessage, DEFAULT_ALERT_PREFS, refundRequestMessage, secondCourtDown, secondCourtDownMessage } from '../shared/alerts';
import { alertName, guestsInOf } from '../shared/guestSpot';
import type { AdminDashboard } from '../shared/api';
import { deadlineMs } from '../shared/cards';
import { lateFeeCutoffMs } from '../shared/lateFees';
import { lateFeesFor } from './lateFees';
import { requireAdmin } from './auth';
import type { Ctx } from './context';
import { newId } from './crypto';
import type { D1Database, Env } from './db';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL } from '../shared/settings';
import { confirmedOf, type GroupRow, loadRoster, playerNameRead, rosterRead, type SessionRow, settingsOf, visibleFrom } from './repo';
import { asFewer } from './speed';
import * as v from './validate';
import { setSmartAlerts, smartAlertsOn } from './tasks';
import { alertsCleanupOn } from './alertsCleanup';
import { dropWorthPing } from '../shared/alertsCleanup';
import { cancelByAndLink, FINAL_CALL_TASK, finalCallMs } from '../shared/finalCall';
import { MIN_PLAYERS } from '../shared/spots';
import { deadlineMsOf } from '../shared/tasks';
import { CANCEL_BY_HOURS } from '../shared/time';
import { isAdminPage, linkText, ourAddress } from './telegram-links';

/** A bug can't send more than this many alerts in an hour (test alerts count too). */
export const MAX_ALERTS_PER_HOUR = 20;
/** Alerts caused by player taps (drops, cash outs) stop at this many an hour, so the clock's alerts always keep a few of the 20. */
export const MAX_PLAYER_ALERTS_PER_HOUR = 15;
const SEND_TIMEOUT_MS = 5000;
/** What deliver() says when Telegram took too long: the message may still have arrived. */
export const TIMEOUT_ERROR = "Telegram didn’t answer in time.";
/** How deliver() starts its message when the hour's alert limit is used up (nothing went to Telegram). */
export const PAUSED_PREFIX = 'Paused:';
const HOUR_MS = 3600_000;

export interface AlertRow {
  enabled: number;
  drop_36h: number;
  below_min: number;
  refund_requests: number;
  last_at: string | null;
  last_ok: number | null;
  last_error: string | null;
}

/** alertRow's one read, word for word (Zip 68: the dashboard sends it in its shared trip). */
export const alertRowRead = (groupId: string) => ({ sql: 'SELECT * FROM organizer_alerts WHERE group_id = ?', values: [groupId] as unknown[] });

async function alertRow(db: D1Database, groupId: string): Promise<AlertRow | null> {
  const q = alertRowRead(groupId);
  return db.prepare(q.sql).bind(...q.values).first<AlertRow>();
}

/** The organizer's switches, read fresh. */
export async function prefsOfGroup(db: D1Database, groupId: string): Promise<AlertPrefs> {
  return prefsOf(await alertRow(db, groupId));
}

export function prefsOf(row: AlertRow | null): AlertPrefs {
  if (!row) return { ...DEFAULT_ALERT_PREFS };
  return {
    enabled: !!row.enabled,
    drop36: !!row.drop_36h,
    belowMin: !!row.below_min,
    refundRequests: !!row.refund_requests,
  };
}

export function connected(env: Env): boolean {
  return !!env.TELEGRAM_BOT_TOKEN && /^-?\d{1,20}$/.test(env.TELEGRAM_CHAT_ID ?? '');
}

/** What Settings shows: the switches and a status. Never the token or chat ID. */
export async function alertsView(ctx: Ctx, groupId: string): Promise<AdminDashboard['alerts']> {
  const row = await alertRow(ctx.db, groupId);
  return {
    ...prefsOf(row),
    // Display only: if the new table is ever missing, Settings still loads.
    smartAlerts: await smartAlertsOn(ctx.db, groupId).catch(() => true),
    connected: connected(ctx.env),
    lastAt: row?.last_at ?? null,
    lastOk: row?.last_ok === null || row?.last_ok === undefined ? null : !!row.last_ok,
    lastError: row?.last_ok === 0 ? row.last_error : null,
  };
}

/** PUT /api/admin/alerts { enabled?, drop36?, belowMin?, refundRequests?, smartAlerts? }: one switch at a time is fine. */
export async function updateAlerts(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (body.smartAlerts !== undefined) await setSmartAlerts(ctx.db, group.id, v.bool(body.smartAlerts, 'smartAlerts'), ctx.nowIso);
  const cur = prefsOf(await alertRow(ctx.db, group.id));
  const pick = (key: keyof AlertPrefs) => (body[key] === undefined ? cur[key] : v.bool(body[key], key));
  const next: AlertPrefs = {
    enabled: pick('enabled'),
    drop36: pick('drop36'),
    belowMin: pick('belowMin'),
    refundRequests: pick('refundRequests'),
  };
  const bit = (b: boolean) => (b ? 1 : 0);
  await ctx.db
    .prepare(
      // (The old reached_min column stays in the table, unused: no schema change. A new row gets its default.)
      `INSERT INTO organizer_alerts (group_id, enabled, drop_36h, below_min, refund_requests) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (group_id) DO UPDATE SET enabled = ?2, drop_36h = ?3, below_min = ?4, refund_requests = ?5`,
    )
    .bind(group.id, bit(next.enabled), bit(next.drop36), bit(next.belowMin), bit(next.refundRequests))
    .run();
  return { ok: true, alerts: await alertsView(ctx, group.id) };
}

/** The row "Alerts still work" counts its 14 days from (server/house.ts alertsStillWork): the last Telegram known to have gone out. */
export const ALERTS_TASK = 'house_alerts';

async function recordResult(ctx: Ctx, groupId: string, ok: boolean, error: string | null) {
  // A failure is about to hide a success nobody has noted yet: note when that was first (Zip 185).
  if (!ok)
    await ctx.db
      .prepare(
        `UPDATE task_log SET at = (SELECT last_at FROM organizer_alerts WHERE group_id = ?1) WHERE group_id = ?1 AND session_id IS NULL AND task = ?2 AND kind = 'mark'
           AND at < (SELECT last_at FROM organizer_alerts WHERE group_id = ?1 AND last_ok = 1)`,
      )
      .bind(groupId, ALERTS_TASK)
      .run();
  await ctx.db
    .prepare(
      `INSERT INTO organizer_alerts (group_id, last_at, last_ok, last_error) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (group_id) DO UPDATE SET last_at = ?2, last_ok = ?3, last_error = ?4`,
    )
    .bind(groupId, new Date(ctx.nowMs).toISOString(), ok ? 1 : 0, error)
    .run();
}

/**
 * One of the hour's alert slots, or false when they're used up. Written first, so a burst can't slip past.
 * A player alert first holds a 'telegram_pending' slot and counts every slot, its own included; only once
 * it fits does the slot become a plain 'telegram' one. The clock's alerts count only plain slots, so a
 * flood of player alerts being turned away can never push the clock's alerts over the limit.
 */
async function takeSlot(ctx: Ctx, max: number, fromPlayer: boolean): Promise<boolean> {
  const id = newId();
  const nowIso = new Date(ctx.nowMs).toISOString();
  const kind = fromPlayer ? 'telegram_pending' : 'telegram';
  await ctx.db.prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, ?, 'server', ?)").bind(id, kind, nowIso).run();
  const row = await ctx.db
    .prepare(`SELECT COUNT(*) AS n FROM rate_events WHERE kind IN (${fromPlayer ? "'telegram', 'telegram_pending'" : "'telegram'"}) AND created_at > ?`)
    .bind(new Date(ctx.nowMs - HOUR_MS).toISOString())
    .first<{ n: number }>();
  if ((row?.n ?? 0) > max) {
    await ctx.db.prepare('DELETE FROM rate_events WHERE id = ?').bind(id).run();
    return false;
  }
  if (fromPlayer) await ctx.db.prepare("UPDATE rate_events SET kind = 'telegram' WHERE id = ?").bind(id).run();
  await ctx.db
    .prepare("DELETE FROM rate_events WHERE kind IN ('telegram', 'telegram_pending') AND created_at < ?")
    .bind(new Date(ctx.nowMs - 86_400_000).toISOString())
    .run();
  return true;
}

/** Plain words for what went wrong. Never includes the token. */
function telegramProblem(status: number, description: string): string {
  if (status === 401 || status === 404) return 'Telegram refused the bot token. Check TELEGRAM_BOT_TOKEN on Cloudflare.';
  if (status === 403) return "The bot can’t message you yet. Open the bot in Telegram and tap Start.";
  if (status === 400 && /chat not found/i.test(description)) return 'Telegram could not find your chat. Check TELEGRAM_CHAT_ID on Cloudflare.';
  if (status === 429) return 'Telegram asked us to slow down. Try again in a minute.';
  return `Telegram said no (error ${status}).`;
}

/** Send one message to the organizer's chat, with an "Open site" button. */
/** The message with each "words: address" shown as tappable words, and the /admin page (the Open site button) as plain words (see telegram-links.ts). */
function telegramText(text: string, siteUrl: string, alsoLink?: string, urlEntities = false, onlyAlso = false): { text: string; entities?: { type: string; offset: number; length: number; url?: string }[] } {
  // Zip 122: Google's forwarding confirmation is sent as it came (no "words: address" linking), with every https address marked tappable.
  if (urlEntities) {
    const entities = [...text.matchAll(/https:\/\/[^\s<>"'\])]+/g)].map((m) => {
      const url = m[0].replace(/[.,;:!?]+$/, '');
      return { type: 'url', offset: m.index, length: url.length };
    });
    return entities.length ? { text, entities } : { text };
  }
  const ours = ourAddress(siteUrl, [COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL]);
  // Zip 122: one more exact address a message may link (the waitlist email's Book now link), never a pattern.
  // Zip 123: a player-caused message links ONLY its one exact address (nothing a name holds can become a link, not even one of ours).
  const linked = onlyAlso && alsoLink ? linkText(text, () => false, (url) => url === alsoLink) : linkText(text, isAdminPage, alsoLink ? (url) => url === alsoLink || ours(url) : ours);
  return linked.entities.length ? linked : { text: linked.text };
}

async function sendTelegram(env: Env, siteUrl: string, text: string, links: boolean, alsoLink?: string, urlEntities = false, onlyAlso = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const doFetch = env.TELEGRAM_FETCH ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        ...(links ? telegramText(text, siteUrl, alsoLink, urlEntities, onlyAlso) : { text }),
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [[{ text: 'Open site', url: `${siteUrl}/admin` }]] },
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { ok: false, error: timedOut ? TIMEOUT_ERROR : "Couldn’t reach Telegram." };
  }
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { description?: unknown };
  return { ok: false, error: telegramProblem(res.status, typeof data.description === 'string' ? data.description : '') };
}

function siteUrl(ctx: Ctx): string {
  return (ctx.env.SITE_URL || ctx.url.origin).replace(/\/$/, '');
}

/** Rate limit, send, write down how it went. Never throws. */
/**
 * `fromPlayer`: a message a player's tap caused (drops, cash outs). It carries names, so it is
 * sent with no links at all (nothing in a name can turn into one), and it stops at
 * MAX_PLAYER_ALERTS_PER_HOUR so one player can't use up the hour and silence the clock's alerts.
 */
/**
 * `playerLinks` (Zip 123, the moved-up-from-the-waiting-list Telegram): a player-caused message (the player hourly limit) whose ONE exact
 * address `alsoLink` still becomes tappable words. Names never become links: only that one address is linked.
 */
export async function deliver(
  ctx: Ctx,
  groupId: string,
  text: string,
  fromPlayer = false,
  alsoLink?: string,
  urlEntities = false,
  playerLinks = false,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const max = fromPlayer ? MAX_PLAYER_ALERTS_PER_HOUR : MAX_ALERTS_PER_HOUR;
    if (!(await takeSlot(ctx, max, fromPlayer))) {
      const error = `${PAUSED_PREFIX} more than ${max} alerts in an hour.`;
      await recordResult(ctx, groupId, false, error);
      return { ok: false, error };
    }
    const sent = await sendTelegram(ctx.env, siteUrl(ctx), text, !fromPlayer || (playerLinks && !!alsoLink), alsoLink, urlEntities, fromPlayer && playerLinks);
    // Once Telegram took it, it counts as sent even if writing down the result fails (so it is never sent twice).
    await recordResult(ctx, groupId, sent.ok, sent.ok ? null : sent.error).catch(() => {});
    return sent;
  } catch {
    return { ok: false, error: 'Something went wrong sending the alert.' };
  }
}

/** POST /api/admin/alerts/test: a real message right now, so the organizer knows it works. */
export async function testAlert(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  if (ctx.env.SANDBOX || isPretend(ctx.db)) throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
  if (!connected(ctx.env)) throw new HttpError(409, 'not_connected', 'Not connected: the bot token or chat ID is missing on Cloudflare.');
  const sent = await deliver(ctx, group.id, 'Test alert from Pickleball. Alerts are working.');
  if (!sent.ok) throw new HttpError(502, 'telegram_failed', sent.error);
  return { ok: true, alerts: await alertsView(ctx, group.id) };
}

/** What a tap needs to remember from just before it, to compare after. */
export interface AlertWatch {
  group: GroupRow;
  session: SessionRow;
  actor: AlertPerson;
  prefs: AlertPrefs;
  before: AlertPerson[];
}

// Zip 42 "Guest spot": a guest in is a person too (so "4 in now" counts them, and a guest moving up is named "Sam (guest)").
const people = (roster: Awaited<ReturnType<typeof loadRoster>>): AlertPerson[] =>
  confirmedOf(roster).flatMap((r) => [
    { playerId: r.player_id, name: r.display_name },
    // (One guest: the id is as before; more: each is their own person, by name.)
    ...guestsInOf(r).map((g, i) => ({ playerId: `guest:${r.player_id}${i ? `:${g.name}` : ''}`, name: `${g.name} (guest)` })),
  ]);

/**
 * Call just before a player's tap changes a roster. Returns null (and costs
 * almost nothing) whenever no alert could follow.
 */
export async function watchTap(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string): Promise<AlertWatch | null> {
  try {
    return await watchInner(ctx, group, session, playerId);
  } catch {
    return null;
  }
}

/** Whether watchTap reads anything for this tap (its checks before its first read). */
function watchMayRead(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string): boolean {
  // Zip 172: the preview (PREVIEW_CALM, never on live) has no Telegram, but a 2-court game still watches so its "would send" shows on Home.
  if (ctx.env.SANDBOX || isPretend(ctx.db) || !(connected(ctx.env) || (session.courts === 2 && previewOnly(ctx)))) return false;
  if (playerId === group.organizer_player_id) return false; // the organizer's own taps
  if (session.status === 'canceled' || ctx.nowMs >= Date.parse(session.starts_at)) return false;
  if (session.starts_at < visibleFrom(group) && !session.shown_early) return false; // hidden before the first session date
  return true;
}

/**
 * Zip 144: the reads watchTap will make for this tap, word for word (a tap sends them early with its own reads, one trip). None when it reads
 * nothing (alerts not connected, the organizer's own tap, a canceled, started or hidden game).
 */
export function watchTapReads(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string): { kind: 'first' | 'all'; sql: string; values: unknown[] }[] {
  if (!watchMayRead(ctx, group, session, playerId)) return [];
  return [
    { kind: 'first', ...alertRowRead(group.id) },
    { kind: 'all', ...rosterRead(session.id) },
    { kind: 'first', ...playerNameRead(playerId) },
  ];
}

async function watchInner(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string): Promise<AlertWatch | null> {
  if (!watchMayRead(ctx, group, session, playerId)) return null;
  const prefs = prefsOf(await alertRow(ctx.db, group.id));
  // Zip 172: a 2-court game is watched under the main Alerts switch alone (its "down to 7" message has no switch of its own: no new column).
  if (!prefs.enabled || !(prefs.drop36 || prefs.belowMin || session.courts === 2)) return null;
  const roster = await loadRoster(ctx.db, session.id);
  const nr = playerNameRead(playerId);
  const me = await ctx.db.prepare(nr.sql).bind(...nr.values).first<{ display_name: string }>();
  // Zip 42: one alert for a pair, "Rowan (and guest Sam) dropped out ...". No guest: the name alone, as before.
  const mine = roster.find((r) => r.player_id === playerId);
  const name = alertName(me?.display_name ?? 'Someone', mine ? guestsInOf(mine).map((g) => g.name) : null);
  return { group, session, prefs, actor: { playerId, name }, before: people(roster) };
}

/**
 * A player asked for a refund of their credit: one message with the name and
 * the amount (never their Venmo or phone). Sent in the background, never
 * from the demo or Pretend, and never worth failing the request over. At
 * most one per player an hour, so asking, canceling and asking again can't
 * use up the hour's alerts (the Home card still shows the latest request).
 */
export async function notifyRefundRequest(ctx: Ctx, group: GroupRow, playerId: string, name: string, cents: number, requestId: string): Promise<void> {
  try {
    if (ctx.env.SANDBOX || isPretend(ctx.db) || !connected(ctx.env)) return;
    const prefs = prefsOf(await alertRow(ctx.db, group.id));
    if (!prefs.enabled || !prefs.refundRequests) return;
    const recent = await ctx.db
      .prepare("SELECT 1 FROM rate_events WHERE kind = 'refund_alert' AND client_key = ? AND created_at > ? LIMIT 1")
      .bind(playerId, new Date(ctx.nowMs - HOUR_MS).toISOString())
      .first();
    if (recent) return;
    await ctx.db
      .prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, 'refund_alert', ?, ?)")
      .bind(newId(), playerId, new Date(ctx.nowMs).toISOString())
      .run();
    // Zip 190: one tap link to this request's card on admin Home (the one exact address this message may link).
    const link = `${siteUrl(ctx)}/admin?cashout=${requestId}`;
    ctx.waitUntil(deliver(ctx, group.id, `${refundRequestMessage(name, cents)} Open request: ${link}`, true, link, false, true));
  } catch {
    // Never worth failing the request over.
  }
}

/**
 * Zip 64 (🎾64.finalize): a tournament alert ("The Cold Open switched to Americano (odd number of players)."). Under the main Alerts switch (no
 * per-alert switch: no new column). A player's tap usually causes it (a back out), so it counts toward the player-caused hourly limit and
 * carries no links. Never from the demo or Pretend, and never worth failing anything over.
 */
export async function notifyTournament(ctx: Ctx, group: GroupRow, text: string): Promise<void> {
  try {
    if (ctx.env.SANDBOX || isPretend(ctx.db) || !connected(ctx.env)) return;
    const prefs = prefsOf(await alertRow(ctx.db, group.id));
    if (!prefs.enabled) return;
    ctx.waitUntil(deliver(ctx, group.id, text, true));
  } catch {
    // Never worth failing the request over.
  }
}

/**
 * One short line when a player puts their pending cash out toward a game
 * ("Use it" at sign-up), under the same "Refund requests" switch. Never from
 * the demo or Pretend, and never worth failing the request over.
 */
export async function notifyCashOutUsed(ctx: Ctx, group: GroupRow, name: string, usedCents: number, requestCents: number, startsAt: string): Promise<void> {
  try {
    if (ctx.env.SANDBOX || isPretend(ctx.db) || !connected(ctx.env)) return;
    const prefs = prefsOf(await alertRow(ctx.db, group.id));
    if (!prefs.enabled || !prefs.refundRequests) return;
    ctx.waitUntil(deliver(ctx, group.id, cashOutUsedMessage(name, usedCents, requestCents, startsAt, group.timezone), true));
  } catch {
    // Never worth failing the request over.
  }
}

/** Zip 144: the request's context for work that runs beside it (see server/speed.ts direct); unchanged when "Fewer database trips" is off. */
function besideRequest(ctx: Ctx): Ctx {
  const fewer = asFewer(ctx.db);
  if (!fewer) return ctx;
  const db = fewer.direct();
  return { ...ctx, db, env: { ...ctx.env, DB: db } };
}

/**
 * Zip 172 (review fix): the host's own "Remove guest" on a 2-court game. Only the "down to 7" message (a guest counts in "N in"); the
 * drop messages stay as they were for a guest removal (none).
 */
export async function afterGuestRemoved(ctx: Ctx, watch: AlertWatch | null): Promise<void> {
  if (!watch || watch.session.courts !== 2) return;
  try {
    const after = people(await loadRoster(ctx.db, watch.session.id));
    if (secondCourtDown(watch.session.courts, watch.before.length, after.length)) await sendSecondCourtDown(ctx, watch, after.length);
  } catch {
    // Never fails the tap.
  }
}

/**
 * Call right after the tap. Sends at most one message, in the background.
 * `dropperOwesCents`: the person who dropped now owes this (late fees on and the drop created the debt); the message says so.
 */
export async function afterTap(ctx: Ctx, watch: AlertWatch | null, dropperOwesCents: number | null = null): Promise<void> {
  if (!watch) return;
  try {
    // Zip 141: everyone in counts, the organizer's own seat too ("1 in now" when only he is left; Zip 121b said 0).
    const after = people(await loadRoster(ctx.db, watch.session.id));
    const before = watch.before;
    const input = {
      dropperOwesCents,
      actor: watch.actor,
      before,
      after,
      startsAt: watch.session.starts_at,
      deadlineMs: deadlineMs({ startsAt: watch.session.starts_at, cancellationDeadlineAt: watch.session.cancellation_deadline_at }, settingsOf(watch.group)),
      nowMs: ctx.nowMs,
      timezone: watch.group.timezone,
      prefs: watch.prefs,
    };
    // Zip 172: a 2-court game going from 8 or more down to 7 or fewer: ONE message to Alex (no names). First, on its own, so the switches
    // below that silence a drop message never silence this one.
    if (secondCourtDown(watch.session.courts, before.length, after.length)) await sendSecondCourtDown(ctx, watch, after.length);
    // The preview (no Telegram) watches a 2-court game only for the message above.
    if (!connected(ctx.env)) return;
    let text = alertMessage(input);
    // Zip 123 (Alerts cleanup on): a drop pings only when it leaves fewer than 4 in (after the only-me rule above). The switch costs a read
    // only when there is something to send.
    if (text && !dropWorthPing(after.length) && (await alertsCleanupOn(ctx, watch.group.id))) return;
    // Zip 185: "Late drop:" follows the money rule's own clock (10:00 PM the night before) while late fees are on. Read only for a drop to send.
    if (text && after.length < before.length && (await lateFeesFor(ctx, watch.group.id))) {
      input.deadlineMs = lateFeeCutoffMs(watch.session.starts_at, watch.group.timezone);
      text = alertMessage(input) ?? text;
    }
    // Zip 144: the send runs beside the tap on the database itself (server/speed.ts direct), so its writes never undo the tap's early reads.
    if (text) ctx.waitUntil(sendDropAlert(besideRequest(ctx), watch.group, watch.session, text, before.length, after.length));
  } catch {
    // An alert is never worth failing a tap over.
  }
}

/**
 * Zip 212: a drop (a tap, or a guest taken off by the host) that first leaves a booked game under 4 AFTER its final-call time and before
 * cancel-by IS the final call: the drop Telegram also gives the cancel-by and the Cancel court link, and takes the final call's claim so the
 * clock never sends a second one. Every other drop Telegram is word for word as before. Never throws.
 */
export async function sendDropAlert(ctx: Ctx, group: GroupRow, session: SessionRow, text: string, before: number, after: number): Promise<void> {
  try {
    const cancelBy = deadlineMsOf({ startsAt: session.starts_at, cancellationDeadlineAt: session.cancellation_deadline_at }, CANCEL_BY_HOURS);
    const isFinal =
      before >= MIN_PLAYERS && after < MIN_PLAYERS && session.booking_status === 'booked' && session.status !== 'canceled' && !session.finalized_at &&
      ctx.nowMs >= finalCallMs(cancelBy, group.timezone) && ctx.nowMs < cancelBy && ctx.nowMs < Date.parse(session.starts_at);
    if (!isFinal) {
      await deliver(ctx, group.id, text, true);
      return;
    }
    const claimId = newId();
    const claim = await ctx.db
      .prepare("INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, ?, ?, 'sent', ?)")
      .bind(claimId, group.id, session.id, FINAL_CALL_TASK, ctx.nowIso)
      .run();
    // Once per game: the final call already went (or an earlier drop carried it), so this drop is the plain one.
    if (claim.meta.changes !== 1) {
      await deliver(ctx, group.id, text, true);
      return;
    }
    // Still a player-caused message (names never become links): only the one CourtReserve address is linked.
    const full = `${text} ${cancelByAndLink(cancelBy, ctx.nowMs, group.timezone, COURTRESERVE_CANCEL_URL)}`;
    const sent = await deliver(ctx, group.id, full, true, COURTRESERVE_CANCEL_URL, false, true);
    // Not sent: the claim goes back, so the clock's final call can still go.
    if (!sent.ok && sent.error !== TIMEOUT_ERROR) await ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(claimId).run();
  } catch {
    // An alert is never worth failing anything over.
  }
}

/** Preview only (PREVIEW_CALM is "on" only in [env.preview.vars]): Telegrams are kept as a visible "would send", never sent. */
function previewOnly(ctx: Pick<Ctx, 'env'>): boolean {
  return (ctx.env.PREVIEW_CALM ?? '').trim().toLowerCase() === 'on';
}

/** Zip 172: the task_log rows the preview keeps its "would send" texts in (kind 'sent', the text in detail). Never written on live. */
export const SECOND_COURT_WOULD_TASK = 'court2_down_would';

/**
 * Zip 172: how long one crossing holds the message, so two drops in the same instant (both read 8 before either wrote) send it once. Short,
 * so a real second crossing (8 to 7, back to 8, then 7 again) a little later still sends.
 */
export const SECOND_COURT_HOLD_MS = 10_000;

/**
 * Zip 172: "Tue, Dec 22 is down to 7. Cancel second court and tell the group." Sent once per crossing: the tap that crosses claims it
 * with ONE statement (a rate_events row written only when none was written in the last few seconds), so two drops at once send it once.
 * Not a player-caused alert for the hourly limit (no names, no links, and it must not be turned away). The preview never sends: it writes
 * a "would send" row instead (shown on admin Home). Never throws.
 */
async function sendSecondCourtDown(ctx: Ctx, watch: AlertWatch, inCount: number): Promise<void> {
  try {
    const nowIso = new Date(ctx.nowMs).toISOString();
    const key = watch.session.id;
    const claim = await ctx.db
      .prepare(
        `INSERT INTO rate_events (id, kind, client_key, created_at) SELECT ?1, 'court2_down', ?2, ?3
         WHERE NOT EXISTS (SELECT 1 FROM rate_events WHERE kind = 'court2_down' AND client_key = ?2 AND created_at > ?4)`,
      )
      .bind(newId(), key, nowIso, new Date(ctx.nowMs - SECOND_COURT_HOLD_MS).toISOString())
      .run();
    if (claim.meta.changes !== 1) return;
    const text = secondCourtDownMessage(watch.session.starts_at, inCount, watch.group.timezone);
    if (previewOnly(ctx)) {
      await ctx.db
        .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'sent', ?, ?)")
        .bind(newId(), watch.group.id, SECOND_COURT_WOULD_TASK, text, nowIso)
        .run();
      return;
    }
    if (!connected(ctx.env)) return;
    ctx.waitUntil(deliver(besideRequest(ctx), watch.group.id, text, false));
  } catch {
    // An alert is never worth failing a tap over.
  }
}

/** Zip 172, preview only: the newest "would send" texts for admin Home (nothing at all on live: no read). */
export async function secondCourtWouldSend(ctx: Ctx, groupId: string): Promise<{ text: string; at: string }[] | null> {
  if (!previewOnly(ctx)) return null;
  const { results } = await ctx.db
    .prepare(`SELECT detail, at FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = '${SECOND_COURT_WOULD_TASK}' AND kind = 'sent' ORDER BY at DESC LIMIT 3`)
    .bind(groupId)
    .all<{ detail: string | null; at: string }>();
  return results.filter((r) => !!r.detail).map((r) => ({ text: r.detail!, at: r.at }));
}
