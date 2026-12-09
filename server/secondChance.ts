// Zip 15: SECOND_CHANCE (shared/secondChance.ts). On for a request when:
//  - its wrangler.toml var is not "off" (the kill switch, needs a deploy), and
//  - the organizer switched it on in Settings > Feature switches (every phone), or this phone opened /admin with ?secondchance=on
//    (it then sends X-Second-Chance: a private test switch for that phone only: the Home cards and the Request buttons).
// The two Telegrams follow the Settings row ONLY (never a phone's private link), so trying it on live with the link sends nothing.
// "On for everyone" is one row in task_log (kind 'mark', no game): no schema change, the same way the other switches are stored.
// Card steps and sent Telegrams are task_log rows on the game (the table's unique index keeps each to one per game).
import { asFewer } from './speed';
import type { AdminDashboard, AdminSessionView } from '../shared/api';
import { headCount } from '../shared/guestSpot';
import { MIN_PLAYERS } from '../shared/spots';
import { pickTimes } from '../shared/secondChanceTimes';
import { checkBookingTimes, dateKeyOf, dayRule, hoursLine, venueHoursOf } from '../shared/bookingHours';
import { COURTRESERVE_BOOKING_URL } from '../shared/settings';
import { siteAddress } from '../shared/messages';
import { localParts, zonedTimeToUtc } from '../shared/time';
import {
  counts,
  dayKey,
  duePing,
  isChance,
  noonOf,
  pingInMessage,
  pingPaidMessage,
  SC,
  SECOND_CHANCE,
  SECOND_CHANCE_TEST,
  secondChanceAllowed,
  secondChanceCards,
  type ScGame,
  type ScUnpaid,
} from '../shared/secondChance';
import { connected, deliver, PAUSED_PREFIX, prefsOf, TIMEOUT_ERROR, type AlertRow } from './alerts';
import { requireAdmin } from './auth';
import { bookingHoursFlags } from './bookingHours';
import type { Ctx } from './context';
import { newId } from './crypto';
import type { D1Database } from './db';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { confirmedOf, getSession, GROUP_ID_SUB, GROUP_SQL, type GroupRow, loadRoster, organizerIdOf, organizerIdRead, rosterRead, type RosterRow, sessionInGroupTrip, type SessionRow } from './repo';
import type { ExtraRead } from './speed';
import { viewOnlyCookie } from './viewOnly';
import { PREVIEW_CALM } from '../shared/previewCalm';
import * as v from './validate';
import { alertsCleanupOn, calendarShowsDay, type GameOutbox } from './alertsCleanup';
import { dayKey as crDayKey } from '../shared/courtReserve';

/** The one switch question every feature switch asks, word for word (server/speed.ts answers it from one read when it can). */
const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";

export async function secondChanceForAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, SECOND_CHANCE.task).first().catch(() => null);
  return !!row;
}

export async function setSecondChanceForAll(db: D1Database, groupId: string, on: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, SECOND_CHANCE.task).run();
  if (on) {
    await db
      .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)")
      .bind(newId(), groupId, SECOND_CHANCE.task, nowIso)
      .run();
  }
}

/** The switch for this screen, and the Settings row: one read of the row for both. */
export async function secondChanceFlags(ctx: Ctx, groupId: string): Promise<{ on: boolean; forAll: boolean }> {
  if (!secondChanceAllowed(ctx.env.SECOND_CHANCE)) return { on: false, forAll: await secondChanceForAll(ctx.db, groupId) };
  const row = await secondChanceForAll(ctx.db, groupId);
  const header = (ctx.req.headers.get(SECOND_CHANCE.header) ?? '').toLowerCase() === 'on';
  return { on: header || row, forAll: row };
}

export async function secondChanceFor(ctx: Ctx, groupId: string): Promise<boolean> {
  return (await secondChanceFlags(ctx, groupId)).on;
}

/** Preview only: SECOND_CHANCE_TEST is "on" (only [env.preview.vars] has it). Then the Telegrams are a visible fake, never sent. */
export function isPreviewTest(ctx: Ctx): boolean {
  return (ctx.env.SECOND_CHANCE_TEST ?? '').trim().toLowerCase() === 'on';
}

/** Preview only: this phone asked to pretend it's noon on game day (?noontest=on). Always false on live. */
function pretendNoon(ctx: Ctx): boolean {
  return isPreviewTest(ctx) && (ctx.req.headers.get(SECOND_CHANCE_TEST.header) ?? '').toLowerCase() === 'on';
}

/**
 * "Now" for these features. Live: the real clock. A preview phone with ?noontest=on: noon (Eastern) on the date of the next Second Chance
 * game (a game canceled with exactly 3 in that has not started), else the next Tuesday or Thursday. Nothing else reads it.
 */
export async function scNowMs(ctx: Ctx, group: GroupRow): Promise<number> {
  if (!pretendNoon(ctx)) return ctx.nowMs;
  // The games these features are about, still to come: canceled with exactly 3 in, reopened from the card, or added with + Add game.
  const { results } = await ctx.db
    .prepare(
      `SELECT s.starts_at, s.canceled_at, s.status, s.is_extra, s.created_at,
         (SELECT COUNT(*) FROM session_players sp WHERE sp.session_id = s.id AND sp.status = 'confirmed') AS n,
         EXISTS (SELECT 1 FROM task_log t WHERE t.session_id = s.id AND t.task = ? AND t.kind = 'mark') AS reopened
       FROM sessions s WHERE s.group_id = ? AND s.starts_at > ? AND s.booking_status <> 'booked'
         AND (s.status = 'canceled' OR s.is_extra = 1 OR EXISTS (SELECT 1 FROM task_log t WHERE t.session_id = s.id AND t.task = ? AND t.kind = 'mark'))
       ORDER BY s.starts_at LIMIT 60`,
    )
    .bind(SC.reopened, group.id, ctx.nowIso, SC.reopened)
    .all<{ starts_at: string; canceled_at: string | null; status: string; is_extra: number; created_at: string; n: number; reopened: number }>()
    .catch(() => ({ results: [] as { starts_at: string; canceled_at: string | null; status: string; is_extra: number; created_at: string; n: number; reopened: number }[] }));
  const tz = group.timezone;
  const day = (iso: string) => dayKey(Date.parse(iso), tz);
  const nightBefore = (r: { starts_at: string; canceled_at: string | null }) => !!r.canceled_at && dayKey(Date.parse(r.canceled_at) + 86_400_000, tz) === day(r.starts_at);
  // First a Second Chance game (canceled the night before with 3 in, or already reopened from the card), then a same-day add, then any
  // canceled game with 3 in. The pretend day stays on that game's day through every step.
  const row =
    results.find((r) => (r.status === 'canceled' && Number(r.n) === MIN_PLAYERS - 1 && nightBefore(r)) || (r.status !== 'canceled' && !!r.reopened)) ??
    results.find((r) => r.status !== 'canceled' && !!r.is_extra && day(r.created_at) === day(r.starts_at)) ??
    results.find((r) => r.status === 'canceled' && Number(r.n) === MIN_PLAYERS - 1);
  if (row) return noonOf(day(row.starts_at), tz);
  for (let i = 0; i < 8; i++) {
    const ms = ctx.nowMs + i * 86_400_000;
    const wd = new Date(`${dayKey(ms, group.timezone)}T12:00:00Z`).getUTCDay();
    if (wd === 2 || wd === 4) return noonOf(dayKey(ms, group.timezone), group.timezone);
  }
  return ctx.nowMs;
}

interface MarkRow {
  session_id: string;
  task: string;
  kind: string;
  detail: string | null;
  at: string;
}

const SC_TASKS = Object.values(SC);

/** marksFor's one read, word for word. */
const marksForRead = (groupId: string, ids: string[]) => ({
  sql: `SELECT session_id, task, kind, detail, at FROM task_log WHERE group_id = ? AND task IN (${SC_TASKS.map(() => '?').join(',')}) AND session_id IN (${ids.map(() => '?').join(',')})`,
  values: [groupId, ...SC_TASKS, ...ids] as unknown[],
});

/**
 * Zip 68: secondChanceView's marks read for these games, word for word, so the dashboard can send it in a shared trip. Null when it reads
 * nothing (no game near now), and on "Pretend it's noon", whose clock comes from a read of its own (look-only: nothing is sent early there).
 */
export function secondChanceMarksRead(ctx: Ctx, groupId: string, sessions: readonly SessionRow[]): { sql: string; values: unknown[] } | null {
  if (pretendNoon(ctx)) return null;
  const ids = sessions.filter((s) => near(s, ctx.nowMs)).map((s) => s.id);
  return ids.length ? marksForRead(groupId, ids) : null;
}

async function marksFor(db: D1Database, groupId: string, ids: string[]): Promise<MarkRow[]> {
  if (ids.length === 0) return [];
  const q = marksForRead(groupId, ids);
  const { results } = await db
    .prepare(q.sql)
    .bind(...q.values)
    .all<MarkRow>();
  return results;
}

/** Who is in, who has paid (the organizer's own seat counts as covered), who still owes. */
export function factsOf(roster: readonly RosterRow[], organizerId: string | null, owes: ReadonlyMap<string, number> = new Map()) {
  // Zip 141: everyone in counts, the organizer's own seat too (Zip 121b counted his seat alone as nobody in).
  const inRows = confirmedOf([...roster]);
  const others = inRows.filter((r) => r.player_id !== organizerId);
  const paid = others.filter((r) => r.payment_status === 'paid').length + (inRows.length > others.length ? 1 : 0);
  const unpaid: ScUnpaid[] = others
    .filter((r) => r.payment_status !== 'paid')
    .map((r) => ({ playerId: r.player_id, name: r.display_name, owesCents: owes.get(r.player_id) ?? 0, phone: r.phone_number }));
  // Paid by the player's own "I paid", not confirmed by the organizer yet (Mark paid confirms it): still counted, and Telegram 2 says how many.
  const unconfirmed = others.filter((r) => r.payment_status === 'paid' && !!r.self_paid_at).length;
  // Zip 42: a guest in counts as a person (headCount is inRows.length with no guest).
  return { inCount: headCount(inRows), paidCount: paid, unpaid, unconfirmed };
}

function gameOf(s: SessionRow, facts: ReturnType<typeof factsOf>, marks: MarkRow[]): ScGame {
  const mine = marks.filter((m) => m.session_id === s.id);
  return {
    id: s.id,
    startsAt: s.starts_at,
    endsAt: s.ends_at,
    canceled: s.status === 'canceled',
    booked: s.booking_status === 'booked',
    canceledAt: s.canceled_at,
    canceledBy: s.canceled_by,
    createdAt: s.created_at ?? '1970-01-01T00:00:00.000Z',
    extra: !!s.is_extra,
    inCount: facts.inCount,
    paidCount: facts.paidCount,
    unpaid: facts.unpaid,
    marks: new Set(mine.filter((m) => m.kind === 'mark').map((m) => m.task)),
    reopenedFrom: mine.find((m) => m.kind === 'mark' && m.task === SC.reopened)?.detail ?? null,
  };
}

/** Games within a day either side of `nowMs` (the only ones these features can be about). */
const near = (s: { starts_at: string }, nowMs: number) => Math.abs(Date.parse(s.starts_at) - nowMs) < 36 * 3600_000;

/**
 * The dashboard's Second Chance part (only while on): the Home cards, "now" for these features, and on a preview the fake Telegrams.
 * `views`: the dashboard's own game views (their owed amounts), so a Request button asks for exactly what the Money screens say.
 */
export async function secondChanceView(
  ctx: Ctx,
  group: GroupRow,
  sessions: readonly SessionRow[],
  rosters: ReadonlyMap<string, RosterRow[]>,
  organizerId: string | null,
  views: readonly AdminSessionView[],
  playerLink: string,
): Promise<NonNullable<AdminDashboard['secondChance']>> {
  const nowMs = await scNowMs(ctx, group);
  const tz = group.timezone;
  const today = sessions.filter((s) => near(s, nowMs));
  const marks = await marksFor(ctx.db, group.id, today.map((s) => s.id));
  const games = today.map((s) => {
    const view = views.find((x) => x.id === s.id);
    const owes = new Map((view?.roster ?? []).map((r) => [r.playerId, r.owesCents]));
    return gameOf(s, factsOf(rosters.get(s.id) ?? [], organizerId, owes), marks);
  });
  const alsoToday = pretendNoon(ctx) ? dayKey(ctx.nowMs, tz) : null;
  const cards = secondChanceCards(games, nowMs, tz, siteAddress(playerLink), alsoToday);
  const fake = isPreviewTest(ctx)
    ? marks
        .filter((m) => m.kind === 'sent' && (m.task === SC.pingIn || m.task === SC.pingPaid) && m.detail)
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((m) => ({ at: m.at, sessionId: m.session_id, text: m.detail! }))
    : [];
  return {
    now: new Date(nowMs).toISOString(),
    cards,
    ...(isPreviewTest(ctx) ? { preview: true as const, fakeTelegrams: fake } : {}),
    ...(pretendNoon(ctx) ? { pretendNoon: true as const } : {}),
  };
}

/** Preview only: PREVIEW_CALM is set (only [env.preview.vars] has it), whatever this phone asked. Always false on live. */
export function previewSiteFor(ctx: Ctx): boolean {
  return (ctx.env.PREVIEW_CALM ?? '').trim().toLowerCase() === 'on';
}

/** Preview only (shared/previewCalm.ts): show only this zip's cards, unless this phone opened ?alerts=all. Always false on live. */
export function previewCalmFor(ctx: Ctx): boolean {
  if ((ctx.env.PREVIEW_CALM ?? '').trim().toLowerCase() !== 'on') return false;
  return (ctx.req.headers.get(PREVIEW_CALM.header) ?? '').toLowerCase() !== 'all';
}

// ---------- The card's taps ----------

/**
 * POST /api/admin/sessions/:id/second-chance { action, minutes? }
 *   booking  step 1's Book a court was tapped (the card moves to step 2)
 *   dismiss  the X (no Second Chance card for this game)
 *   reopen   step 2's Reopen game: the site's own Reopen of the canceled game, then (a new time) its own time change
 *   cancel   the cutoff card's Cancel game: the site's own cancel, no fee asked (the court was never booked)
 * `reopen` and `cancel` are passed in from server/admin.ts (the existing decide and reschedule), so every money rule is theirs.
 */
export async function secondChanceAction(
  ctx: Ctx,
  body: Record<string, unknown>,
  tools: { decide: (ctx: Ctx, body: Record<string, unknown>) => Promise<unknown>; reschedule: (ctx: Ctx, body: Record<string, unknown>, whileCanceled?: boolean, restoring?: boolean) => Promise<unknown> },
) {
  const group = await requireAdmin(ctx);
  if (!(await secondChanceFor(ctx, group.id))) throw new HttpError(404, 'not_found', 'Not found.');
  const action = v.oneOf(body.action, 'action', ['booking', 'dismiss', 'reopen', 'cancel'] as const);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  const nowMs = await scNowMs(ctx, group);
  const tz = group.timezone;
  const organizerId = await organizerIdOf(ctx.db, group);
  const rows = await marksFor(ctx.db, group.id, [session.id]);
  const game = gameOf(session, factsOf(await loadRoster(ctx.db, session.id), organizerId), rows);
  const sentMarks = new Set(rows.filter((m) => m.kind === 'sent').map((m) => m.task));

  if (action === 'booking' || action === 'dismiss') {
    await mark(ctx.db, group.id, session.id, action === 'booking' ? SC.booking : SC.dismissed, null, ctx.nowIso);
    return { ok: true };
  }

  if (action === 'cancel') {
    if (session.status === 'canceled') return { ok: true, changed: false };
    // Only what the card offers right now: a reopened or same-day game still under 4 inside the last two hours (a 4th who joined since the
    // screen was drawn, a booked game, a regular game: refused, look again).
    const card = secondChanceCards([game], nowMs, tz, '', pretendNoon(ctx) ? dayKey(ctx.nowMs, tz) : null)[0];
    if (!card || card.kind !== 'open' || card.step !== 'cutoff') throw new HttpError(409, 'changed', 'This game just changed. Look again.');
    // Once 4 had paid (Telegram 2 went), the court may have been booked on CourtReserve: the usual cancel asks about the fee instead.
    if (sentMarks.has(SC.pingPaid)) throw new HttpError(409, 'maybe_booked', 'Four had paid, so the court may be booked. Use the gear menu > Cancel game to answer the fee question.');
    // Never booked, so no fee: the plain cancel (everyone's money back as credit), with the late-fee question answered for it.
    const out = await tools.decide(ctx, { decision: 'cancel', confirm: true, venueWaived: true, chargedCents: 0 });
    await mark(ctx.db, group.id, session.id, SC.cut, null, ctx.nowIso);
    return out;
  }

  // Reopen. Already reopened from the card (a retry after a time change that did not save): only the time change is left to do.
  const already = game.marks.has(SC.reopened) && session.status !== 'canceled';
  if (!already && !isChance(game, nowMs, tz)) throw new HttpError(409, 'not_second_chance', 'This game is not a Second Chance game any more. Look again.');
  // Booking hours known (Zip 35, A-11): offer only starts whose END is inside the venue hours too, and check the pick BEFORE anything is
  // reopened. Off: every line below is the old flow, step for step.
  const hoursOn = (await bookingHoursFlags(ctx, group.id)).on;
  const length = Date.parse(session.ends_at) - Date.parse(session.starts_at);
  // Zip 81: the hours of the game's own date (special hours too).
  const venueHours = venueHoursOf(group.settings_json);
  const choices = pickTimes(session.starts_at, tz, nowMs, hoursOn ? { lengthMs: length, hours: venueHours } : undefined);
  if (hoursOn && !already && choices.length === 0) {
    throw new HttpError(409, 'no_time_fits', `${hoursLine(dayRule(venueHours, dateKeyOf(Date.parse(session.starts_at), tz)))} No time fits a game this long, so nothing was reopened or changed.`);
  }
  const minutes = body.minutes === undefined || body.minutes === null ? null : Number(body.minutes);
  if (minutes !== null && !choices.includes(minutes)) throw new HttpError(400, 'invalid_time', 'Pick one of the times shown.');
  const p = localParts(Date.parse(session.starts_at), tz);
  const newStart = minutes === null ? session.starts_at : new Date(zonedTimeToUtc(p.year, p.month, p.day, Math.floor(minutes / 60), minutes % 60, tz)).toISOString();
  const moved = newStart !== session.starts_at;
  const newEnd = new Date(Date.parse(newStart) + length).toISOString();
  if (hoursOn && (moved || !already)) {
    // The time that would be saved (a game left at its own time too) must fit, or nothing at all happens.
    const fits = checkBookingTimes(newStart, newEnd, tz, venueHours);
    if (!fits.ok) throw new HttpError(400, 'invalid_time', fits.message);
    if (moved && Date.parse(newStart) <= ctx.nowMs) throw new HttpError(400, 'invalid_time', 'Pick a time in the future.');
  }
  const move = (whileCanceled = false) => tools.reschedule(ctx, { startsAt: newStart, endsAt: newEnd }, whileCanceled);
  if (already) {
    if (moved) await move();
    return { ok: true, changed: moved };
  }
  if (moved) {
    const clash = await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND starts_at = ? AND id <> ?').bind(group.id, newStart, session.id).first();
    if (clash) throw new HttpError(409, 'time_taken', "There’s already a game at that time. Pick another time.");
  }
  // Booking hours on: the move goes FIRST, while the game is still canceled (one all-or-nothing save: refused means nothing changed, the
  // game stays canceled and no money moves), then the reopen. A reopen that does not go through puts the original time back.
  if (hoursOn && moved) await move(true);
  // The mark first (the original time goes with it, for TEXT 2's "(instead of 7:30)"), so a reopened game is never left without its card;
  // taken back if the reopen itself does not go through.
  await mark(ctx.db, group.id, session.id, SC.reopened, session.starts_at, ctx.nowIso);
  try {
    await tools.decide(ctx, { decision: 'reopen' });
  } catch (err) {
    if ((await getSession(ctx.db, group.id, session.id))?.status === 'canceled') {
      await ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(session.id, SC.reopened).run();
      if (hoursOn && moved) {
        // Best effort: back to the original time (the card then offers the same choices again). If this too is refused the time stays moved.
        const back = { startsAt: session.starts_at, endsAt: session.ends_at };
        await tools.reschedule(ctx, back, true, true).catch(() => undefined);
      }
    }
    throw err;
  }
  if (moved && !hoursOn) await move();
  return { ok: true, changed: true };
}

async function mark(db: D1Database, groupId: string, sessionId: string, task: string, detail: string | null, nowIso: string) {
  await db
    .prepare("INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'mark', ?, ?)")
    .bind(newId(), groupId, sessionId, task, detail, nowIso)
    .run();
}

// ---------- The two Telegrams ----------

/** A failed Telegram is tried again on later taps or ticks, at most this many times in all. */
const MAX_TRIES = 3;
/** No Telegram before this hour (Eastern). */
export const QUIET_UNTIL_HOUR = 7;

/** The routes after which a game's Telegrams are checked (joins, pays, the organizer's roster and payment taps). */
const TAP = /^\/api\/(?:admin\/)?sessions\/([^/]+)\/(?:join|withdraw|paid|use-credit|undo-credit|use-cash-out|confirm|still-in|decline|payment|roster|me|claim|second-chance|booking|court-status|court|time|decision)$/;

/**
 * Before a tap runs (server/app.ts): is it a tap on a game whose Telegrams must be checked afterwards? The game's id, or null. The one
 * switch read happens here, BEFORE the tap, so with the switch off nothing at all happens after the tap's own work (the same order of
 * database work as main). Never for the demo, Pretend, the read-only PIN, or a GET.
 */
export async function tapWatch(ctx: Ctx, method: string, path: string): Promise<string | null> {
  return tapWatchStart(ctx, method, path).watched;
}

/**
 * Zip 144: tapWatch, with `rides` true when its read was queued to ride the request's first trip (server/speed.ts rideFirst). Then the caller
 * runs the tap without waiting for it (the read still lands before anything the tap reads or writes) and waits for `watched` after the tap.
 * `rides` false: wait for `watched` BEFORE the tap, exactly as before.
 */
export function tapWatchStart(ctx: Ctx, method: string, path: string): { watched: Promise<string | null>; rides: boolean } {
  const none = { watched: Promise.resolve(null), rides: false };
  if (method === 'GET' || method === 'HEAD') return none;
  const m = TAP.exec(path);
  if (!m) return none;
  if (ctx.env.SANDBOX || isPretend(ctx.db) || viewOnlyCookie(ctx) || !secondChanceAllowed(ctx.env.SECOND_CHANCE)) return none;
  // One read, no group needed (the site has one group): the Settings row. While "Fewer database trips" is on it rides the request's first trip;
  // off, read here on its own as before.
  const sql = "SELECT 1 AS x FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";
  let ride: Promise<unknown> | null = null;
  try {
    ride = asFewer(ctx.db)?.rideFirst(sql, [SECOND_CHANCE.task]) ?? null;
  } catch {
    ride = null;
  }
  const read = async (): Promise<string | null> => {
    try {
      const on = await (ride ?? ctx.db.prepare(sql).bind(SECOND_CHANCE.task).first());
      return on ? decodeURIComponent(m[1]) : null;
    } catch {
      return null;
    }
  };
  return { watched: read(), rides: ride !== null };
}

/**
 * After a successful tap that tapWatch picked, inside the request: check that game's Telegrams. A due Telegram is claimed here, in order
 * with the tap; only the send itself goes on in the background. Never worth failing a tap over.
 */
export async function afterTap(ctx: Ctx, sessionId: string | null): Promise<void> {
  if (!sessionId) return;
  try {
    await checkPings(ctx, sessionId, null, true);
  } catch {
    // An alert is never worth failing a tap over.
  }
}

/** The 5-minute clock: today's games (Telegrams for taps that came in another way, like a link from a text). */
export async function tickPings(ctx: Ctx, group: GroupRow, outbox: GameOutbox | null = null, calendarDays: ReadonlySet<string> | null = null): Promise<void> {
  try {
    if (!secondChanceAllowed(ctx.env.SECOND_CHANCE)) return;
    await checkPings(ctx, null, group, false, outbox, calendarDays);
  } catch {
    // Never breaks the tick.
  }
}

const ORG_ALERTS_SQL = 'SELECT * FROM organizer_alerts WHERE group_id = ?';
const SMART_OFF_SQL = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = 'smart_alerts' AND kind = 'off' LIMIT 1";
const pingLogRead = (sessionId: string) => ({
  sql: `SELECT task, kind FROM task_log WHERE session_id = ? AND task IN (?, ?) AND kind IN ('sent', 'failed')`,
  values: [sessionId, SC.pingIn, SC.pingPaid] as unknown[],
});

/**
 * Zip 144: the group row a tap's check starts from. While "Fewer database trips" is on: with the switch rows in the SAME trip (the tap's writes
 * made the request forget them, and the switch question below needs them), and, when alerts can go out (connected, or the preview's fake
 * sends), every other read this check makes for the tapped game, in its order: the alert settings, Smart alerts off, the game, the organizer,
 * the roster and the pings already sent. Each is kept only for the very question the code asks (read for the very group row of the trip).
 * Off: the group read alone, as before.
 */
async function tapGroup(ctx: Ctx, sessionId: string): Promise<GroupRow | null> {
  const stmt = ctx.db.prepare(GROUP_SQL);
  const fewer = asFewer(ctx.db);
  if (!fewer) return stmt.first<GroupRow>();
  const sendsAny = isPreviewTest(ctx) || connected(ctx.env);
  const byGroup = (sql: string, asked: (g: GroupRow) => { sql: string; values: unknown[] } | null, keep: (r: Record<string, unknown>) => unknown): ExtraRead<GroupRow> => ({
    kind: 'first',
    send: { sql, values: [] },
    asked: (g) => (g ? asked(g) : null),
    keep: (sent, g) => {
      const r = sent as Record<string, unknown> | null;
      if (!g || !r || r.pb_group_id !== g.id) return undefined;
      return keep(r);
    },
  });
  const extras: ExtraRead<GroupRow>[] = sendsAny
    ? [
        byGroup(
          `SELECT a.*, g.id AS pb_group_id FROM ${GROUP_ID_SUB} g LEFT JOIN organizer_alerts a ON a.group_id = g.id`,
          (g) => ({ sql: ORG_ALERTS_SQL, values: [g.id] }),
          (r) => {
            if (r.group_id === null || r.group_id === undefined) return null;
            const { pb_group_id: _, ...row } = r;
            return row;
          },
        ),
        byGroup(
          `SELECT g.id AS pb_group_id, (SELECT 1 FROM task_log WHERE group_id = g.id AND session_id IS NULL AND task = 'smart_alerts' AND kind = 'off' LIMIT 1) AS x FROM ${GROUP_ID_SUB} g`,
          (g) => ({ sql: SMART_OFF_SQL, values: [g.id] }),
          (r) => (r.x === 1 ? { x: 1 } : null),
        ),
        sessionInGroupTrip(GROUP_ID_SUB, [], sessionId),
        byGroup(
          `SELECT g.id AS pb_group_id, (SELECT p.id FROM players p WHERE p.id = g.organizer_player_id AND p.group_id = g.id) AS id FROM groups g WHERE g.id = ${GROUP_ID_SUB}`,
          (g) => (g.organizer_player_id ? organizerIdRead(g) : null),
          (r) => (r.id === null || r.id === undefined ? null : { id: r.id }),
        ),
        { kind: 'all', send: rosterRead(sessionId), asked: () => rosterRead(sessionId) },
        { kind: 'all', send: pingLogRead(sessionId), asked: () => pingLogRead(sessionId) },
      ]
    : [];
  return fewer.firstWithSwitchesAnd<GroupRow>(stmt, extras);
}

/** Check one game (a tap) or every game today (the clock), and send what is due. Returns how many went out (or were faked). */
/**
 * Zip 123 (Alerts cleanup on): `outbox` holds the clock's claimed pings to go out as one message per game; `calendarDays` the dates the
 * calendar shows a booking on ("Book it now" stays quiet there). A tap passes neither: with the switch on it reads the calendar's copy itself,
 * only when "Book it now" is due.
 */
export async function checkPings(
  ctx: Ctx,
  sessionId: string | null,
  group: GroupRow | null = null,
  background = false,
  outbox: GameOutbox | null = null,
  calendarDays: ReadonlySet<string> | null = null,
): Promise<number> {
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return 0;
  const g = group ?? (sessionId ? await tapGroup(ctx, sessionId) : await ctx.db.prepare('SELECT * FROM groups ORDER BY created_at LIMIT 1').first<GroupRow>());
  if (!g || !(await secondChanceForAll(ctx.db, g.id))) return 0;
  const fake = isPreviewTest(ctx);
  if (!fake) {
    if (!connected(ctx.env)) return 0;
    const prefs = prefsOf(await ctx.db.prepare(ORG_ALERTS_SQL).bind(g.id).first<AlertRow>());
    if (!prefs.enabled) return 0;
  }
  // Zip 76 (the 🎾75 audit): Settings > Alerts > Smart alerts OFF pauses these Telegrams too (the tick already checked it; a tap checks here).
  if (sessionId && (await ctx.db.prepare(SMART_OFF_SQL).bind(g.id).first())) return 0;
  const nowMs = await scNowMs(ctx, g);
  const tz = g.timezone;
  // Never in the night: nothing before 7:00 AM (the 7:00 AM tick sends what came due overnight).
  if (localParts(nowMs, tz).hour < QUIET_UNTIL_HOUR) return 0;
  const rows = sessionId
    ? [await getSession(ctx.db, g.id, sessionId)].filter((s): s is SessionRow => !!s)
    : (
        await ctx.db
          .prepare("SELECT * FROM sessions WHERE group_id = ? AND status <> 'canceled' AND booking_status <> 'booked' AND starts_at > ? AND starts_at < ? ORDER BY starts_at")
          .bind(g.id, new Date(nowMs).toISOString(), new Date(nowMs + 86_400_000).toISOString())
          .all<SessionRow>()
      ).results;
  const live = rows.filter((s) => counts({ startsAt: s.starts_at, canceled: s.status === 'canceled', booked: s.booking_status === 'booked' }, nowMs, tz));
  if (live.length === 0) return 0;
  const organizerId = await organizerIdOf(ctx.db, g);
  const site = (ctx.env.SITE_URL || ctx.url.origin).replace(/\/$/, '');
  let sent = 0;
  for (const s of live) {
    const roster = await loadRoster(ctx.db, s.id);
    const facts = factsOf(roster, organizerId);
    const lr = pingLogRead(s.id);
    const { results: logRows } = await ctx.db
      .prepare(lr.sql)
      .bind(...lr.values)
      .all<{ task: string; kind: string }>();
    const has = (task: string, kind: string) => logRows.filter((r) => r.task === task && r.kind === kind).length;
    const due = duePing({ startsAt: s.starts_at, canceled: false, booked: false, inCount: facts.inCount, paidCount: facts.paidCount }, { in: has(SC.pingIn, 'sent') > 0, paid: has(SC.pingPaid, 'sent') > 0 }, nowMs, tz);
    if (!due) continue;
    const task = due === 'in' ? SC.pingIn : SC.pingPaid;
    if (has(task, 'failed') >= MAX_TRIES) continue;
    // Zip 123 item 1: "Book it now" never goes while the calendar shows a booking that day (the clock passes the dates it read; a tap with the
    // switch on reads the calendar's last good copy; the clock with the switch off reads nothing more).
    if (due === 'paid') {
      if (calendarDays) {
        if (calendarDays.has(crDayKey(Date.parse(s.starts_at), tz))) continue;
      } else if (sessionId !== null && !outbox && !fake && (await alertsCleanupOn(ctx, g.id)) && (await calendarShowsDay(ctx, g.id, s.starts_at, tz))) continue;
    }
    const text =
      due === 'in'
        ? pingInMessage(s.starts_at, facts.inCount, facts.paidCount, facts.unpaid, tz, nowMs, facts.unpaid.some((u) => !!u.phone) ? `${site}/admin?unpaid=${s.id}` : null)
        : pingPaidMessage(s.starts_at, facts.inCount, facts.paidCount, tz, nowMs, COURTRESERVE_BOOKING_URL, facts.unconfirmed);
    // Claimed before sending (the table's unique index): two taps at once can never both send it. Only while the game is still on and
    // not booked: a cancel or booking saved since this check read the game stops it here.
    const claimId = newId();
    const claim = await ctx.db
      .prepare(
        `INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, detail, at)
         SELECT ?1, ?2, ?3, ?4, 'sent', ?5, ?6 WHERE EXISTS (SELECT 1 FROM sessions WHERE id = ?3 AND status <> 'canceled' AND booking_status <> 'booked')`,
      )
      .bind(claimId, g.id, s.id, task, text, ctx.nowIso)
      .run();
    if (claim.meta.changes !== 1) continue;
    if (fake) {
      sent++;
      continue;
    }
    if (outbox) {
      // Zip 123: sent at the end of the clock's run, merged with this game's other pings.
      outbox.add({ sessionId: s.id, startsAt: s.starts_at, text, claimId, task });
      sent++;
      continue;
    }
    // The same rules as the clock's own alerts (server/tasks.ts): the hour's limit is not a try (the claim goes back, a later tap or tick
    // sends it); Telegram too slow to answer may still have delivered it, so the claim stays (a missed alert beats a double one); any other
    // failure gives the claim back and counts as a try.
    const send = async () => {
      const out = await deliver(ctx, g.id, text);
      if (out.ok) return true;
      if (out.error.startsWith(PAUSED_PREFIX)) {
        await ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(claimId).run();
        return false;
      }
      const logFailure = ctx.db
        .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'failed', ?, ?)")
        .bind(newId(), g.id, s.id, task, out.error.slice(0, 200), ctx.nowIso);
      if (out.error === TIMEOUT_ERROR) await logFailure.run();
      else await ctx.db.batch([ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(claimId), logFailure]);
      return false;
    };
    // After a tap the answer does not wait for Telegram (the same as every other alert); the clock waits for it.
    if (background) {
      ctx.waitUntil(send().catch(() => false));
      sent++;
    } else if (await send()) sent++;
  }
  return sent;
}

/** The phone numbers and words Telegram 1's link opens (only the unpaid players), for the signed-in organizer's own Home. */
export type { ScUnpaid };
