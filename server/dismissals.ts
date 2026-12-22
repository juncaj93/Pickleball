// Zip 178: player alerts that were closed with an X or Dismiss, saved per player so they stay closed on every phone. Writes only here; the
// list is read in the player's own "did anything change?" trip (server/stamp.ts), so it costs no extra round trip.
import type { Ctx } from './context';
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
