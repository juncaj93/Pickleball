import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { audit, getSession, loadCancelCharges, loadRoster } from './repo';
import { loadLedger } from './credit';
import { soloIdFor } from './autoIn';
import { adminHiddenGameIds, moneyReworkFor, sessionHasMoney, setAdminHiddenGame } from './moneyRework';
import { hiddenGameIds, setHiddenFromPlayers } from './hideGame';
import { dayKey } from '../shared/courtReserve';

// Zip 161 (Alex): a canceled game must never sit on the player screen after it left the organizer's list (he can no longer reach its
// "Remove from player screen"). ONE rule, here: a canceled game that leaves the organizer's list leaves every player screen too, with the
// same hidden_from_players mark (server/hideGame.ts). Settings > Advanced > Hidden games > Restore brings it back to his list, where the
// game's menu has "Show on player screen again". The tournament night below only takes games with no money in them; Zip 214 lets the
// organizer hide a settled canceled game by hand, which takes it off the player screens too.

/** Take a game off the organizer's list and every player screen (the two marks). Writes only marks that are not there yet. */
export async function hideEverywhere(ctx: Ctx, groupId: string, sessionId: string, already?: { list: boolean; players: boolean }): Promise<boolean> {
  const list = already?.list ?? (await adminHiddenGameIds(ctx.db, groupId)).has(sessionId);
  const players = already?.players ?? (await hiddenGameIds(ctx.db, groupId)).has(sessionId);
  if (!list) {
    await setAdminHiddenGame(ctx.db, groupId, sessionId, true, ctx.nowIso);
    await audit(ctx.db, groupId, sessionId, 'session_hidden_from_list', {}, ctx.nowIso);
  }
  if (!players) {
    await setHiddenFromPlayers(ctx.db, groupId, sessionId, true, ctx.nowIso);
    await audit(ctx.db, groupId, sessionId, 'session_hidden_from_players', {}, ctx.nowIso);
  }
  return !list || !players;
}

/** The tournament nights with a final date (not canceled, not ended), as "YYYY-MM-DD" (every one: the same rule as the sync). */
async function tourNights(ctx: Ctx, groupId: string): Promise<Set<string>> {
  const { results } = await ctx.db
    .prepare("SELECT final_date FROM tournaments WHERE group_id = ? AND final_date IS NOT NULL AND status NOT IN ('canceled', 'ended')")
    .bind(groupId)
    .all<{ final_date: string }>();
  return new Set(results.map((r) => r.final_date));
}

/**
 * The tournament's night: the canceled games on it with no money leave the organizer's list and the player screens (Zip 86 kept them off
 * his list only, which stranded them on the player screen). Called after a game is canceled and after the tournament's date is locked in.
 * `day`: the night to look at (null: the game's own day must be the tournament's night). Never throws: the cancel or the lock already landed.
 */
export async function hideCanceledOnTourNight(ctx: Ctx, group: Pick<GroupRow, 'id' | 'timezone' | 'organizer_player_id' | 'organizer_name'>, only: { sessionId?: string; day?: string }): Promise<number> {
  try {
    if (!(await moneyReworkFor(ctx, group.id))) return 0;
    let games: { id: string }[];
    if (only.sessionId) {
      const s = await getSession(ctx.db, group.id, only.sessionId);
      games = s && s.status === 'canceled' && (await tourNights(ctx, group.id)).has(dayKey(Date.parse(s.starts_at), group.timezone)) ? [s] : [];
    } else {
      const night = only.day;
      if (!night) return 0;
      // The night's games: a day's window wide enough for any offset, then the exact Eastern day.
      const from = new Date(Date.parse(`${night}T00:00:00Z`) - 86_400_000).toISOString();
      const to = new Date(Date.parse(`${night}T00:00:00Z`) + 2 * 86_400_000).toISOString();
      const { results } = await ctx.db
        .prepare("SELECT * FROM sessions WHERE group_id = ? AND status = 'canceled' AND starts_at >= ? AND starts_at < ?")
        .bind(group.id, from, to)
        .all<{ id: string; starts_at: string }>();
      games = results.filter((s) => dayKey(Date.parse(s.starts_at), group.timezone) === night);
    }
    if (games.length === 0) return 0;
    const ledgerIds = new Set((await loadLedger(ctx.db, group.id)).map((e) => e.sessionId).filter((x): x is string => !!x));
    const charges = await loadCancelCharges(ctx.db, group.id);
    const soloId = await soloIdFor(ctx, group);
    const list = await adminHiddenGameIds(ctx.db, group.id);
    const players = await hiddenGameIds(ctx.db, group.id);
    let n = 0;
    for (const g of games) {
      const s = await getSession(ctx.db, group.id, g.id);
      if (!s || s.status !== 'canceled') continue;
      if (sessionHasMoney(s, await loadRoster(ctx.db, s.id), ledgerIds, charges, soloId)) continue;
      if (await hideEverywhere(ctx, group.id, s.id, { list: list.has(s.id), players: players.has(s.id) })) n++;
    }
    return n;
  } catch {
    return 0;
  }
}
