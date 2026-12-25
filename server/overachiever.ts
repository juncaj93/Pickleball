// Zip 130 (🎾130.overachiever): the Overachiever award on the server. ORGANIZER ONLY until the reveal: the night's table rides the organizer's
// tournament view (no new trip: worked out from the rows that view already read) and shows under the Standings; the amount is saved only in the
// Prizes sheet and Edit awards (round 2); Edit awards can also change the winner (or pick nobody); End pays it (one credit row each, like the
// champion's) and records the winner; players get one line with the reveal board.
// The math is shared/overachiever.ts.
import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import * as v from './validate';
import { requireAdmin } from './auth';
import { SWITCH_READ } from './speed';
import { audit } from './repo';
import type { AdminOverachiever, AdminRoundsView, TournamentFormat } from '../shared/tournament';
import { avgOf, OVERACHIEVER, overCentsFor, overSavedOf, overTable, overWinners, type OverRow, type OverWon, splitCents } from '../shared/overachiever';
import { doublesOverGames, type DayRows } from './tournamentDay';
import { levelsOf } from './americanoDay';
import type { SignupRow, TournamentRow } from './tournament';
import { isPartner } from './partner';
import type { TicketWithName } from './tournamentMoney';

/** The award in force for a tournament played (or priced) in `style`: the saved amount, else the style's default. 0 = off. */
export const overCentsOf = (t: TournamentRow & { award_pick?: string | null }, style: TournamentFormat): number =>
  t.over_on ? overCentsFor(overSavedOf(t.award_pick), style, isPartner(t)) : 0;

/** The night's table and the names, from the rows already read. `rounds`: the Americano view (already worked out). `left`: who left early. */
export function overNight(
  t: TournamentRow,
  format: TournamentFormat,
  signups: readonly SignupRow[],
  tickets: readonly TicketWithName[],
  day: DayRows,
  tz: string,
  nowMs: number,
  rounds?: Pick<AdminRoundsView, 'games' | 'players'>,
): { table: OverRow[]; names: Map<string, string>; left: Set<string> } {
  const names = new Map<string, string>();
  for (const s of signups) names.set(s.player_id, s.display_name);
  for (const k of tickets) names.set(k.player_id, k.display_name);
  const levels = levelsOf(signups);
  if (format === 'americano') {
    const list = rounds?.games ?? [];
    const games = list
      .filter((g) => g.status === 'done' && typeof g.scoreA === 'number' && typeof g.scoreB === 'number')
      .map((g) => ({ a: g.a.ids, b: g.b.ids, scoreA: g.scoreA as number, scoreB: g.scoreB as number }));
    const players = [...new Set(list.flatMap((g) => [...g.a.ids, ...g.b.ids]))];
    return { table: overTable(games, levels, sortByName(players, names)), names, left: new Set((rounds?.players ?? []).filter((p) => p.left).map((p) => p.id)) };
  }
  const d = doublesOverGames(t, day, tz, nowMs);
  return { table: overTable(d.games, levels, sortByName(d.players, names)), names, left: new Set() };
}

const sortByName = (ids: string[], names: Map<string, string>) => [...ids].sort((x, y) => (names.get(x) ?? '').localeCompare(names.get(y) ?? ''));

/** The rows of the list under the organizer's Standings (and Finalize's): every player, best first, the winner(s) marked. The organizer is never
 * marked (Alex, round 2: skipped, the next player wins). */
export function overRowsOf(table: readonly OverRow[], names: Map<string, string>, orgId: string | null, left?: ReadonlySet<string>) {
  const top = new Set(overWinners(table, orgId, left).map((r) => r.id));
  return table.map((r) => ({
    key: r.id,
    name: names.get(r.id) ?? 'A player',
    avg: Math.round(avgOf(r) * 10) / 10,
    games: r.games,
    ...(top.has(r.id) ? { top: true as const } : {}),
    ...(r.id === orgId ? { org: true as const } : {}),
  }));
}

/** The organizer's list under the Standings: every player (name, average above expected, games), best first, the leader(s) marked. */
export function adminOver(cents: number, table: readonly OverRow[], names: Map<string, string>, orgId: string | null, left?: ReadonlySet<string>): AdminOverachiever {
  return { cents, rows: overRowsOf(table, names, orgId, left).map(({ key: _k, org: _o, ...r }) => r) };
}

/**
 * What End records and pays. `pick`: the organizer's choice at Finalize (a player, or 'none': nobody); else the computed winners (a tie shares
 * the amount; the organizer is skipped). Null when the award is off, nobody has a scored game, or the organizer picked nobody.
 */
export function overAtEnd(cents: number, table: readonly OverRow[], names: Map<string, string>, orgId: string | null, pick: string | null = null, left?: ReadonlySet<string>): OverWon | null {
  if (cents <= 0 || pick === 'none') return null;
  const chosen = pick ? table.find((r) => r.id === pick && r.id !== orgId) : undefined;
  const won = chosen ? [chosen] : overWinners(table, orgId, left);
  if (!won.length) return null;
  const split = splitCents(cents, won.length);
  return {
    cents,
    avg: Math.round(avgOf(won[0]) * 10) / 10,
    games: won[0].games,
    winners: won.map((r, i) => ({ id: r.id, name: names.get(r.id) ?? 'A player', cents: r.id === orgId ? 0 : split[i], avg: Math.round(avgOf(r) * 10) / 10 })),
  };
}

/** The Settings row: on for everyone (the one switch question; server/speed.ts answers it from the one read of every switch row). */
export async function overachieverForAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, OVERACHIEVER.task).first().catch(() => null);
  return !!row;
}

/** PUT /api/admin/overachiever-switch { on }: Settings > Feature switches > Overachiever award (ships OFF). Works with no deploy. */
export async function setOverachieverSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, OVERACHIEVER.task),
    ...(on ? [ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, OVERACHIEVER.task, ctx.nowIso)] : []),
  ]);
  await audit(ctx.db, group.id, null, on ? 'overachiever_on' : 'overachiever_off', {}, ctx.nowIso);
  return { ok: true, on };
}
