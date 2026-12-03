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
import { codeMessage, slotMessage, slotYear, UNREADABLE_MESSAGE, verifyBody } from '../shared/waitlistEmail';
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
 * Take the one claim for `task` within `windowMs`, or say it is already taken. Written first and re-checked, so two emails at the same
 * moment cannot both go (the earliest row wins and the other deletes its own). Returns the claim's id, or null when someone has it.
 */
async function claim(ctx: Ctx, groupId: string, task: string, detail: string | null, windowMs: number): Promise<string | null> {
  const since = new Date(ctx.nowMs - windowMs).toISOString();
  const taken = await ctx.db
    .prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' AND at > ? LIMIT 1")
    .bind(groupId, task, since)
    .first();
  if (taken) return null;
  const id = newId();
  await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(id, groupId, task, detail, ctx.nowIso).run();
  const first = await ctx.db
    .prepare("SELECT id FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' AND at > ? ORDER BY at, id LIMIT 1")
    .bind(groupId, task, since)
    .first<{ id: string }>();
  if (first?.id !== id) {
    await release(ctx, id);
    return null;
  }
  return id;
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
}

/** POST /api/cron/waitlist-email { kind: 'slot' | 'unreadable' | 'gmail_code', ... }. The secret, or 401 and nothing else. */
export async function cronWaitlistEmail(ctx: Ctx, body: Record<string, unknown>): Promise<WaitlistResult> {
  if (!cronSecretOk(ctx)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  const facts = verifyBody(body);
  if (!facts) throw new HttpError(400, 'bad_request', 'Bad request.');
  // Never from the demo or Pretend; never when Telegram is not connected or the main "Telegram alerts to me" switch is off.
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return { ok: true, sent: false, skipped: 'demo' };
  const group = await getGroup(ctx.db);
  if (!group) return { ok: true, sent: false, skipped: 'no_group' };
  if (!connected(ctx.env)) return { ok: true, sent: false, skipped: 'not_connected' };
  const row = await ctx.db.prepare('SELECT * FROM organizer_alerts WHERE group_id = ?').bind(group.id).first<AlertRow>();
  if (!prefsOf(row).enabled) return { ok: true, sent: false, skipped: 'alerts_off' };

  if (facts.kind === 'gmail_code') {
    // Nothing is remembered for the code: it is sent once, and the hourly limit bounds a repeat.
    const sent = await deliver(ctx, group.id, codeMessage(facts.code, facts.link), false, facts.link ?? undefined);
    return { ok: true, sent: sent.ok, ...(sent.ok ? {} : { skipped: 'send_failed' }) };
  }

  let id: string | null;
  let text: string;
  let link: string | undefined;
  if (facts.kind === 'unreadable') {
    id = await claim(ctx, group.id, UNREADABLE_TASK, null, UNREADABLE_DEDUPE_MS);
    text = UNREADABLE_MESSAGE;
  } else {
    const s = facts.slot;
    const tz = group.timezone;
    // The email gives no year: pick the one that makes that weekday true, nearest the email's own date (else now).
    const year = slotYear(s, s.emailDateMs ?? ctx.nowMs, tz, (ms, z) => localParts(ms, z).year);
    if (year === null) return { ok: true, sent: false, skipped: 'bad_date' };
    const startsMs = zonedTimeToUtc(year, s.month, s.day, s.hour, s.minute, tz);
    // A slot that has already started is no use.
    if (startsMs <= ctx.nowMs) return { ok: true, sent: false, skipped: 'past' };
    const key = `${year}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')} ${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.court.toLowerCase().replace(/\s+/g, ' ')}`;
    id = await claim(ctx, group.id, `${SLOT_TASK}${(await sha256Hex(key)).slice(0, 24)}`, key, SLOT_DEDUPE_MS);
    text = slotMessage(s);
    link = s.link;
  }
  if (!id) return { ok: true, sent: false, skipped: 'duplicate' };
  const sent = await deliver(ctx, group.id, text, false, link);
  if (!sent.ok) {
    // Not sent (Telegram down, or the hour's limit): give the claim back so the next forward can try again.
    await release(ctx, id);
    return { ok: true, sent: false, skipped: 'send_failed' };
  }
  ctx.waitUntil(cleanUp(ctx, group.id));
  return { ok: true, sent: true };
}
