// Zip 178: player alerts that were closed with an X or Dismiss, saved per player so they stay closed on every phone. Writes only here; the
// list is read in the player's own "did anything change?" trip (server/stamp.ts), so it costs no extra round trip.
//
// Zip 182 (🎾182.followups): the organizer's own X's on admin Home are kept here too, as the player "organizer" (never a real player's id), so an
// X on one of his devices hides the card on all of them. One row per card: "card#what it was about when he closed it" (src/pages/admin/
// alertDismiss.ts), so a card whose situation changed shows again. The row STAMP changes with every save: the 5 second check looks at that one
// row. The list itself rides admin Home's one small read (server/venmoCards.ts venmoHomeRead): no new read, no new trip.
import { requireAdmin } from './auth';
import type { Ctx } from './context';
import { newId } from './crypto';
import { HttpError } from './http';
import type { GroupRow } from './repo';

const KEEP_MS = 90 * 86_400_000;
const MAX_KEYS = 400;
const MAX_LENGTH = 200;
/** The most one player keeps (the newest); far above what 90 days of alerts can add up to. */
const MAX_ROWS = 500;

export async function saveDismissals(ctx: Ctx, group: GroupRow, playerId: string, body: Record<string, unknown>) {
  const keys = body.keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_KEYS || !keys.every((k) => typeof k === 'string' && k.length > 0 && k.length <= MAX_LENGTH)) {
    throw new HttpError(400, 'invalid_keys', 'Say which alert.');
  }
  await ctx.db.batch([
    // One statement for the whole list, however many there are (a phone sending its old memory can have a few hundred).
    ctx.db
      .prepare('INSERT OR IGNORE INTO alert_dismissals (group_id, player_id, alert_key, at) SELECT ?1, ?2, value, ?3 FROM json_each(?4)')
      .bind(group.id, playerId, ctx.nowIso, JSON.stringify(keys)),
    ctx.db.prepare('DELETE FROM alert_dismissals WHERE group_id = ? AND at < ?').bind(group.id, new Date(ctx.nowMs - KEEP_MS).toISOString()),
    ctx.db
      .prepare(
        `DELETE FROM alert_dismissals WHERE group_id = ?1 AND player_id = ?2 AND alert_key NOT IN
           (SELECT alert_key FROM alert_dismissals WHERE group_id = ?1 AND player_id = ?2 ORDER BY at DESC, alert_key LIMIT ${MAX_ROWS})`,
      )
      .bind(group.id, playerId),
  ]);
  return { ok: true };
}

/** The organizer's rows in alert_dismissals. Player ids are made by newId(), so this can never be one. */
export const ORGANIZER = 'organizer';
/** One row that only says "something changed" (its time and a random bit). Never sent to a phone. */
export const STAMP = '*';
/** The most cards closed at once; the oldest go first. */
const MAX_CLOSED = 80;
const CARD = /^[^#*]{1,120}$/;
const TOKEN = /^[^#]{1,70}$/;

interface ClosedIn {
  key: string;
  token: string;
  /** How long ago the X was tapped (a tap that could not be sent at once), so an older tap never wins over a newer one. */
  agoMs?: number;
}
function closedList(v: unknown): ClosedIn[] {
  if (v === undefined) return [];
  const ok = Array.isArray(v) && v.length <= MAX_CLOSED && v.every((x) => x && typeof x === 'object' && typeof x.key === 'string' && CARD.test(x.key) && typeof x.token === 'string' && TOKEN.test(x.token));
  if (!ok) throw new HttpError(400, 'invalid_keys', 'Say which alert.');
  return v as ClosedIn[];
}

/**
 * POST /api/admin/alerts-dismiss { close?: [{ key, token, agoMs? }], open?: [{ key, token }], old?: true }. `close` is an X, `open` its Undo (or
 * a card whose situation changed). `old`: what a phone remembered from before Zip 182, which never replaces anything already here. Organizer
 * only; the read-only PIN is refused before this runs, like every save. Nothing about money, players or games is touched.
 */
export async function organizerAlertsDismiss(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const close = closedList(body.close);
  const open = closedList(body.open);
  if (!close.length && !open.length) throw new HttpError(400, 'invalid_keys', 'Say which alert.');
  const at = (x: ClosedIn) => new Date(ctx.nowMs - Math.min(KEEP_MS, Math.max(0, Number(x.agoMs) || 0))).toISOString();
  // "card#" up to "card$": every row of that card.
  const mine = "group_id = ?1 AND player_id = ?2 AND alert_key >= ?3 || '#' AND alert_key < ?3 || '$'";
  await ctx.db.batch([
    ...open.map((x) => ctx.db.prepare('DELETE FROM alert_dismissals WHERE group_id = ? AND player_id = ? AND alert_key = ?').bind(group.id, ORGANIZER, `${x.key}#${x.token}`)),
    ...close.flatMap((x) => [
      ...(body.old === true ? [] : [ctx.db.prepare(`DELETE FROM alert_dismissals WHERE ${mine} AND at <= ?4`).bind(group.id, ORGANIZER, x.key, at(x))]),
      ctx.db.prepare(`INSERT INTO alert_dismissals (group_id, player_id, alert_key, at) SELECT ?1, ?2, ?3 || '#' || ?5, ?4 WHERE NOT EXISTS (SELECT 1 FROM alert_dismissals WHERE ${mine})`).bind(group.id, ORGANIZER, x.key, at(x), x.token),
    ]),
    ctx.db.prepare('DELETE FROM alert_dismissals WHERE group_id = ? AND at < ?').bind(group.id, new Date(ctx.nowMs - KEEP_MS).toISOString()),
    ctx.db
      .prepare(
        `DELETE FROM alert_dismissals WHERE group_id = ?1 AND player_id = ?2 AND alert_key NOT IN
           (SELECT alert_key FROM alert_dismissals WHERE group_id = ?1 AND player_id = ?2 AND alert_key <> '${STAMP}' ORDER BY at DESC, alert_key LIMIT ${MAX_CLOSED})`,
      )
      .bind(group.id, ORGANIZER),
    ctx.db.prepare('INSERT OR REPLACE INTO alert_dismissals (group_id, player_id, alert_key, at) VALUES (?, ?, ?, ?)').bind(group.id, ORGANIZER, STAMP, `${ctx.nowIso} ${newId().slice(0, 8)}`),
  ]);
  return { ok: true, now: ctx.nowIso };
}
