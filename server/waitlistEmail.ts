// Zip 122 (🎾122.waitlist email): a CourtReserve waitlist email becomes one Telegram. The clock Worker (worker/waitlistMail.ts) receives the
// forwarded email, reads it, and POSTs only the few facts it found to /api/cron/waitlist-email with the same X-Cron-Secret the 5-minute
// tick uses. This file is the site's side: it checks the secret, checks every fact again (shared/waitlistEmail.ts verifyBody), and sends
// the Telegram with the site's own secrets through deliver() (the 20 an hour limit, "connected", the main "Telegram alerts to me" switch).
//
// Kept on purpose: for one slot, only a hash (task_log row 'waitlist_slot:<hash>', no game, kind 'mark', the same pattern the switch rows use)
// and the plain date, time and court words. Never the email, its headers, the booking link or the Gmail code. No migration.
import { deliver, connected, prefsOf, type AlertRow } from './alerts';
import type { Ctx } from './context';
import { newId } from './crypto';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { getGroup } from './repo';
import { cronSecretOk } from './tasks';
import { COURTRESERVE_BOOKING_URL } from '../shared/settings';
import { googleConfirmationMessage, verifyGoogleConfirmation } from '../shared/googleConfirm';
import { slotMessage, slotYear, UNREADABLE_MESSAGE, verifyBody } from '../shared/waitlistEmail';
import { localParts, zonedTimeToUtc } from '../shared/time';

/** One Telegram per distinct slot (date + time + court) in this long (Gmail can forward the same email twice). */
export const SLOT_DEDUPE_MS = 6 * 3600_000;
/** One "I could not read it" Telegram in this long: a double forward says it once, a real problem tomorrow says it again. */
export const UNREADABLE_DEDUPE_MS = 3600_000;
export const SLOT_TASK = 'waitlist_slot:';
export const UNREADABLE_TASK = 'waitlist_unreadable';
/** A slot's mark is kept this long (a day), then cleaned up the next time one arrives. */
const KEEP_MS = 24 * 3600_000;

export type WaitlistResult = { ok: true; sent: boolean; skipped?: string };

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Take the one claim for `task` within `windowMs`, or say it is already taken. One statement (insert only when no live row exists), so two
 * emails at the same moment cannot both win whatever order their clocks say. Returns the claim's id, or null when someone has it.
 */
async function claim(ctx: Ctx, groupId: string, task: string, detail: string | null, windowMs: number): Promise<string | null> {
  const since = new Date(ctx.nowMs - windowMs).toISOString();
  const id = newId();
  const res = await ctx.db
    .prepare(
      `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at)
       SELECT ?1, ?2, NULL, ?3, 'mark', ?4, ?5
       WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ?2 AND session_id IS NULL AND task = ?3 AND kind = 'mark' AND at > ?6)`,
    )
    .bind(id, groupId, task, detail, ctx.nowIso, since)
    .run();
  return res.meta.changes > 0 ? id : null;
}

/** This endpoint's own hourly cap, so a flood at the private address can never use up the 20 an hour the clock's own alerts share. */
export const MAX_WAITLIST_PER_HOUR = 10;
const CAP_KIND = 'waitlist_mail';

/** Take one of this endpoint's hourly places (written first, counted after); false when they are used up. */
async function takePlace(ctx: Ctx): Promise<boolean> {
  const id = newId();
  await ctx.db.prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, ?, 'server', ?)").bind(id, CAP_KIND, ctx.nowIso).run();
  const row = await ctx.db
    .prepare('SELECT COUNT(*) AS n FROM rate_events WHERE kind = ? AND created_at > ?')
    .bind(CAP_KIND, new Date(ctx.nowMs - 3600_000).toISOString())
    .first<{ n: number }>();
  if ((row?.n ?? 0) > MAX_WAITLIST_PER_HOUR) {
    await ctx.db.prepare('DELETE FROM rate_events WHERE id = ?').bind(id).run();
    return false;
  }
  return true;
}

async function release(ctx: Ctx, id: string): Promise<void> {
  await ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(id).run().catch(() => {});
}

/** Old slot marks go (kept a day). Never worth failing anything over. */
async function cleanUp(ctx: Ctx, groupId: string): Promise<void> {
  await ctx.db
    .prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND kind = 'mark' AND (task LIKE ? OR task = ?) AND at < ?")
    .bind(groupId, `${SLOT_TASK}%`, UNREADABLE_TASK, new Date(ctx.nowMs - KEEP_MS).toISOString())
    .run()
    .catch(() => {});
  await ctx.db.prepare('DELETE FROM rate_events WHERE kind = ? AND created_at < ?').bind(CAP_KIND, new Date(ctx.nowMs - KEEP_MS).toISOString()).run().catch(() => {});
}

/**
 * Google's forwarding confirmation as ONE Telegram (Zip 122), the caller's secret already checked. Zip 159: the Venmo mail Worker's new
 * private address needs the same confirmation, so /api/cron/venmo-email calls this too. Sent once (the hourly cap bounds a repeat), nothing
 * stored. A body that is not a confirmation: 400.
 */
export async function sendGmailConfirmation(ctx: Ctx, body: Record<string, unknown>): Promise<WaitlistResult> {
  const confirmation = verifyGoogleConfirmation(body);
  if (!confirmation) throw new HttpError(400, 'bad_request', 'Bad request.');
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return { ok: true, sent: false, skipped: 'demo' };
  const group = await getGroup(ctx.db);
  if (!group) return { ok: true, sent: false, skipped: 'no_group' };
  if (!connected(ctx.env)) return { ok: true, sent: false, skipped: 'not_connected' };
  const row = await ctx.db.prepare('SELECT * FROM organizer_alerts WHERE group_id = ?').bind(group.id).first<AlertRow>();
  if (!prefsOf(row).enabled) return { ok: true, sent: false, skipped: 'alerts_off' };
  if (!(await takePlace(ctx))) return { ok: true, sent: false, skipped: 'limit' };
  const sent = await deliver(ctx, group.id, googleConfirmationMessage(confirmation), false, undefined, true);
  if (!sent.ok) throw new HttpError(503, 'send_failed', 'Not sent.');
  return { ok: true, sent: true };
}

/** POST /api/cron/waitlist-email { kind: 'slot' | 'unreadable' | 'gmail_text', ... }. The secret, or 401 and nothing else. */
export async function cronWaitlistEmail(ctx: Ctx, body: Record<string, unknown>): Promise<WaitlistResult> {
  if (!cronSecretOk(ctx)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  // A confirmation that reads goes the shared way (same order of checks as before: demo, group, connected, the switch, the cap, send).
  if (body.kind === 'gmail_text' && verifyGoogleConfirmation(body)) return sendGmailConfirmation(ctx, body);
  // Zip 122: Google's forwarding confirmation is sent as it is (subject + first 600 characters), nothing looked for, nothing stored.
  const confirmation = body.kind === 'gmail_text' ? verifyGoogleConfirmation(body) : null;
  const facts = confirmation ? null : verifyBody(body);
  if (!confirmation && !facts) throw new HttpError(400, 'bad_request', 'Bad request.');
  // Never from the demo or Pretend; never when Telegram is not connected or the main "Telegram alerts to me" switch is off.
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return { ok: true, sent: false, skipped: 'demo' };
  const group = await getGroup(ctx.db);
  if (!group) return { ok: true, sent: false, skipped: 'no_group' };
  if (!connected(ctx.env)) return { ok: true, sent: false, skipped: 'not_connected' };
  const row = await ctx.db.prepare('SELECT * FROM organizer_alerts WHERE group_id = ?').bind(group.id).first<AlertRow>();
  if (!prefsOf(row).enabled) return { ok: true, sent: false, skipped: 'alerts_off' };

  if (!(await takePlace(ctx))) return { ok: true, sent: false, skipped: 'limit' };

  if (confirmation) {
    // Nothing is remembered: it is sent once, and the hourly cap bounds a repeat. Every https address in it is tappable.
    const sent = await deliver(ctx, group.id, googleConfirmationMessage(confirmation), false, undefined, true);
    if (!sent.ok) throw new HttpError(503, 'send_failed', 'Not sent.');
    return { ok: true, sent: true };
  }
  if (!facts) throw new HttpError(400, 'bad_request', 'Bad request.');

  let id: string | null;
  let text: string;
  let link: string | undefined;
  // A waitlist email whose date makes no sense (a Monday Dec 2, a Feb 30) is told as unreadable, never silence.
  let year: number | null = null;
  if (facts.kind === 'slot') {
    const s = facts.slot;
    // The email's own date picks the year, unless it is far from now (a clock gone wrong): then today does.
    const around = s.emailDateMs !== null && Math.abs(s.emailDateMs - ctx.nowMs) <= 45 * 86_400_000 ? s.emailDateMs : ctx.nowMs;
    year = slotYear(s, around, group.timezone, (ms, z) => localParts(ms, z).year);
  }
  if (facts.kind === 'unreadable' || year === null) {
    id = await claim(ctx, group.id, UNREADABLE_TASK, null, UNREADABLE_DEDUPE_MS);
    text = UNREADABLE_MESSAGE;
  } else {
    const s = (facts as Extract<typeof facts, { kind: 'slot' }>).slot;
    const tz = group.timezone;
    const startsMs = zonedTimeToUtc(year, s.month, s.day, s.hour, s.minute, tz);
    // A slot that has already started is no use.
    if (startsMs <= ctx.nowMs) return { ok: true, sent: false, skipped: 'past' };
    const key = `${year}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')} ${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.court.toLowerCase().replace(/\s+/g, ' ')}`;
    id = await claim(ctx, group.id, `${SLOT_TASK}${(await sha256Hex(key)).slice(0, 24)}`, key, SLOT_DEDUPE_MS);
    // The email's own Reserve Now link when it is on CourtReserve, else the site's normal CourtReserve booking link (never a redirect address).
    link = s.link ?? COURTRESERVE_BOOKING_URL;
    text = slotMessage(s, link);
  }
  if (!id) return { ok: true, sent: false, skipped: 'duplicate' };
  const sent = await deliver(ctx, group.id, text, false, link);
  if (!sent.ok) {
    // Not sent (Telegram down, or the hour's limit): give the claim back and answer 503, so the Worker tries again a few seconds later.
    await release(ctx, id);
    throw new HttpError(503, 'send_failed', 'Not sent.');
  }
  ctx.waitUntil(cleanUp(ctx, group.id));
  return { ok: true, sent: true };
}
