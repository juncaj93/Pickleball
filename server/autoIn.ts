// Zip 121 auto-in (Alex, Thu Dec 3; replaces START_HERE's In/Out rule). Only while the CourtReserve sync is on (COURTRESERVE_SYNC, server/
// courtReserve.ts): the organizer's own player is in every game by himself.
//  - New games (the weekly upkeep, Add game, a game the calendar made): he is put in as his own In would (joinSession, the same seat, the same
//    money rules: the organizer never uses credit, never owes, is never "paid").
//  - Games already there: autoInBackfill. Preview only for now (server/zip121Test.ts runs it); live waits for Alex's go.
//  - Never a second row: a game where he already has a row of any kind (in, or out by his own choice) is left as it is.
//  - His one way out is the gear's "Out, keep court" (server/admin.ts organizerInOut with keepCourt): off that game's roster only, the game and
//    its court as they were, no late fee, no credit change, no Telegram (an organizer tap). "Back in" puts him back.
import type { Ctx } from './context';
import { courtReserveOn } from './courtReserve';
import { HIDDEN_GAME_TASK } from './moneyRework';
import { getSession, type GroupRow, organizerIdOf, settingsOf } from './repo';
import { joinSession } from './roster';

/** Auto-in is on for this request (the sync's own switch: its kill switch, then its Settings row). */
export const autoInOn = (ctx: Ctx, groupId: string) => courtReserveOn(ctx, groupId);

/** Does he have a row on this game already (in, out, anything)? */
async function hasRow(ctx: Ctx, sessionId: string, playerId: string): Promise<boolean> {
  return !!(await ctx.db.prepare('SELECT 1 AS x FROM session_players WHERE session_id = ? AND player_id = ?').bind(sessionId, playerId).first());
}

/** Put him in each of these games (only while on, only games still ahead and open, never a second row). Returns how many he joined. */
export async function autoInGames(ctx: Ctx, group: GroupRow, sessionIds: readonly string[], known?: { on: boolean }): Promise<number> {
  if (sessionIds.length === 0) return 0;
  try {
    if (!(known?.on ?? (await autoInOn(ctx, group.id)))) return 0;
    const me = await organizerIdOf(ctx.db, group);
    if (!me) return 0;
    const settings = settingsOf(group);
    let joined = 0;
    for (const id of sessionIds) {
      const session = await getSession(ctx.db, group.id, id);
      if (!session || session.status === 'canceled' || session.finalized_at || Date.parse(session.starts_at) <= ctx.nowMs) continue;
      if (await hasRow(ctx, id, me)) continue;
      const res = await joinSession(ctx.db, session, me, ctx.nowMs, 'organizer', settings).catch(() => null);
      if (res?.result === 'confirmed') joined++;
    }
    return joined;
  } catch {
    // Never fails the step that made the games: he can still be put in by hand.
    return 0;
  }
}

/** The weekly upkeep's hook (repo.ts ensureSessions): the games it just made. */
export const autoInNew = (ctx: Ctx, group: GroupRow) => (ids: readonly string[]) => autoInGames(ctx, group, ids).then(() => undefined);

/**
 * The games already there that auto-in would put him in: still ahead, not canceled, not finalized, not hidden from the organizer's lists
 * (a game he hid stays as he left it), and no row of his at all (a game he left by choice is left alone). `run`: put him in them.
 */
export async function autoInBackfill(ctx: Ctx, group: GroupRow, run: boolean): Promise<{ games: number; joined: number; ids: string[] }> {
  const me = await organizerIdOf(ctx.db, group);
  if (!me) return { games: 0, joined: 0, ids: [] };
  const { results } = await ctx.db
    .prepare(
      `SELECT s.id FROM sessions s
       WHERE s.group_id = ?1 AND s.status <> 'canceled' AND s.finalized_at IS NULL AND s.starts_at > ?2
         AND NOT EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = s.id AND sp.player_id = ?3)
         AND NOT EXISTS (SELECT 1 FROM task_log t WHERE t.session_id = s.id AND t.task = ?4 AND t.kind = 'mark')
       ORDER BY s.starts_at`,
    )
    .bind(group.id, ctx.nowIso, me, HIDDEN_GAME_TASK)
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  const joined = run ? await autoInGames(ctx, group, ids) : 0;
  return { games: ids.length, joined, ids };
}
