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
// game's menu has "Show on player screen again". Money is never hidden: a game with money on it (credit owed, a payment, a charge) is
// never marked, so the players in it see what they saw before.

/** Take a CANCELED game off the organizer's list and every player screen (the two marks). Writes only marks that are not there yet. */
export async function hideCanceledEverywhere(ctx: Ctx, groupId: string, sessionId: string, already?: { list: boolean; players: boolean }): Promise<boolean> {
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

/** The tournament night with a final date (not canceled, not ended), as "YYYY-MM-DD", or null. */
async function tourNight(ctx: Ctx, groupId: string): Promise<string | null> {
  const row = await ctx.db
    .prepare("SELECT final_date FROM tournaments WHERE group_id = ? AND final_date IS NOT NULL AND status NOT IN ('canceled', 'ended') ORDER BY created_at DESC LIMIT 1")
    .bind(groupId)
    .first<{ final_date: string }>()
    .catch(() => null);
  return row?.final_date ?? null;
}

/**
 * The tournament's night: the canceled games on it with no money leave the organizer's list and the player screens (Zip 86 kept them off
 * his list only, which stranded them on the player screen). Called after a game is canceled and after the tournament's date is locked in.
 * `day`: the night to look at (null: the game's own day must be the tournament's night). Never throws: the cancel or the lock already landed.
 */
export async function hideCanceledOnTourNight(ctx: Ctx, group: Pick<GroupRow, 'id' | 'timezone' | 'organizer_player_id' | 'organizer_name'>, only: { sessionId?: string; day?: string }): Promise<number> {
  try {
    if (!(await moneyReworkFor(ctx, group.id))) return 0;
    const night = only.day ?? (await tourNight(ctx, group.id));
    if (!night) return 0;
    let games: { id: string }[];
    if (only.sessionId) {
      const s = await getSession(ctx.db, group.id, only.sessionId);
      games = s && s.status === 'canceled' && dayKey(Date.parse(s.starts_at), group.timezone) === night ? [s] : [];
    } else {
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
      if (await hideCanceledEverywhere(ctx, group.id, s.id, { list: list.has(s.id), players: players.has(s.id) })) n++;
    }
    return n;
  } catch {
    return 0;
  }
}
