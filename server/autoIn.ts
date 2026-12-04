// Zip 121 auto-in (Alex, Thu Dec 3; replaces START_HERE's In/Out rule). Only while the CourtReserve sync is on (COURTRESERVE_SYNC, server/
// courtReserve.ts): the organizer's own player is in EVERY game by himself (Zip 121b, Fri Dec 4: hidden games and games with a late drop too).
//  - New games, at once: the weekly upkeep, Add game, a game the calendar made, a tournament that became a game, first setup (each calls
//    autoInGames or autoInNew). He is put in as his own In would (joinSession: the same seat, the same money rules: the organizer never uses
//    credit, never owes, is never "paid"), except that his seat is never a sub (it clears nobody's late fee).
//  - Any game made since the switch went on, however it was made: the 5 minute clock's catch-up (autoInCatchUp), so no path can leave him out.
//  - Games already there when the switch went on: autoInBackfill. Preview only for now (server/zip121Test.ts runs it); live waits for Alex's go.
//  - Never a second row: a game where he already has a row of any kind (in, or out by his own choice) is left as it is.
//  - His one way out is the gear's "Out, keep court" (server/admin.ts organizerInOut with keepCourt): off that game's roster only, the game and
//    its court as they were, no late fee, no credit change, no Telegram (an organizer tap). "Back in" puts him back.
//  - The only-me rule (shared/autoIn.ts): a game with only his seat in counts as nobody in (no money, 0 in every count). soloIdFor gives the id.
import type { Ctx } from './context';
import { COURTRESERVE_SYNC } from '../shared/courtReserve';
import { courtReserveOn } from './courtReserve';
import { audit, getSession, type GroupRow, organizerIdOf, settingsOf } from './repo';
import { joinSession } from './roster';

/** Auto-in is on for this request (the sync's own switch: its kill switch, then its Settings row). */
export const autoInOn = (ctx: Ctx, groupId: string) => courtReserveOn(ctx, groupId);

/** Zip 121b only-me rule (shared/autoIn.ts): the organizer's player id while auto-in is on, else null (every count exactly main's). */
export async function soloIdFor(ctx: Ctx, group: Pick<GroupRow, 'id' | 'organizer_player_id' | 'organizer_name'>): Promise<string | null> {
  return (await autoInOn(ctx, group.id)) ? organizerIdOf(ctx.db, group) : null;
}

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
    const name = (await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(me).first<{ display_name: string }>())?.display_name ?? null;
    let joined = 0;
    for (const id of sessionIds) {
      const session = await getSession(ctx.db, group.id, id);
      if (!session || session.status === 'canceled' || session.finalized_at || Date.parse(session.starts_at) <= ctx.nowMs) continue;
      if (await hasRow(ctx, id, me)) continue;
      // His seat is never a sub: someone's late-drop debt on this game stays theirs until a real player takes the spot.
      const res = await joinSession(ctx.db, session, me, ctx.nowMs, 'organizer', settings, { noSub: true }).catch(() => null);
      if (res?.result !== 'confirmed') continue;
      joined++;
      // History, like his own In (marked as auto-in).
      await audit(ctx.db, group.id, id, 'player_join', { player: name ?? 'Organizer', result: res.result, organizer: true, source: 'auto_in' }, ctx.nowIso, name ?? 'organizer').catch(() => undefined);
    }
    return joined;
  } catch {
    // Never fails the step that made the games: the clock's catch-up tries again in 5 minutes.
    return 0;
  }
}

/** The weekly upkeep's hook (repo.ts ensureSessions): the games it just made. */
export const autoInNew = (ctx: Ctx, group: GroupRow) => (ids: readonly string[]) => autoInGames(ctx, group, ids).then(() => undefined);

/** The upcoming games without any row of his: still ahead, not canceled, not finalized. `since`: only games made at or after that moment. */
async function gamesWithoutHim(ctx: Ctx, group: GroupRow, me: string, since: string | null): Promise<string[]> {
  const { results } = await ctx.db
    .prepare(
      `SELECT s.id FROM sessions s
       WHERE s.group_id = ?1 AND s.status <> 'canceled' AND s.finalized_at IS NULL AND s.starts_at > ?2
         AND (?4 IS NULL OR s.created_at >= ?4)
         AND NOT EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = s.id AND sp.player_id = ?3)
       ORDER BY s.starts_at`,
    )
    .bind(group.id, ctx.nowIso, me, since)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/**
 * The clock's catch-up (server/tasks.ts, every 5 minutes while on): every game made since the switch went on that he has no row on, however
 * it was made. Games older than the switch wait for the backfill (Alex's go on live). Never throws.
 */
export async function autoInCatchUp(ctx: Ctx, group: GroupRow): Promise<number> {
  try {
    const me = await organizerIdOf(ctx.db, group);
    if (!me) return 0;
    const on = await ctx.db
      .prepare("SELECT at FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
      .bind(group.id, COURTRESERVE_SYNC.task)
      .first<{ at: string }>();
    if (!on) return 0;
    const ids = await gamesWithoutHim(ctx, group, me, on.at);
    return ids.length ? await autoInGames(ctx, group, ids, { on: true }) : 0;
  } catch {
    return 0;
  }
}

/**
 * Every upcoming game he has no row on (hidden games and games with a late drop included; a game he left by choice keeps his row, so it is left
 * alone). `run`: put him in them.
 */
export async function autoInBackfill(ctx: Ctx, group: GroupRow, run: boolean): Promise<{ games: number; joined: number; ids: string[] }> {
  const me = await organizerIdOf(ctx.db, group);
  if (!me) return { games: 0, joined: 0, ids: [] };
  const ids = await gamesWithoutHim(ctx, group, me, null);
  const joined = run ? await autoInGames(ctx, group, ids) : 0;
  return { games: ids.length, joined, ids };
}

/** Upcoming games (ahead, not canceled, not finalized), the ones he is in, and the ones he left by choice ("Out, keep court"). */
export async function autoInTally(ctx: Ctx, group: GroupRow): Promise<{ upcoming: number; in: number; out: number }> {
  const me = await organizerIdOf(ctx.db, group);
  const r = await ctx.db
    .prepare(
      `SELECT COUNT(*) AS upcoming,
         SUM(EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = s.id AND sp.player_id = ?3 AND sp.status = 'confirmed')) AS inn,
         SUM(EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = s.id AND sp.player_id = ?3 AND sp.status <> 'confirmed')) AS outt
       FROM sessions s WHERE s.group_id = ?1 AND s.status <> 'canceled' AND s.finalized_at IS NULL AND s.starts_at > ?2`,
    )
    .bind(group.id, ctx.nowIso, me ?? '')
    .first<{ upcoming: number; inn: number | null; outt: number | null }>();
  return { upcoming: Number(r?.upcoming ?? 0), in: Number(r?.inn ?? 0), out: Number(r?.outt ?? 0) };
}
