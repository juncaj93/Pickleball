// Zip 130 (🎾130.overachiever): the Overachiever award on the server. ORGANIZER ONLY until End / Reveal standings: the night's table rides the
// organizer's tournament view (no new trip: worked out from the rows that view already read), the Prizes sheet and Edit awards save the amount,
// End pays it (one credit row each, like the champion's) and records the winner; players get one line only after the reveal.
// The math is shared/overachiever.ts.
import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import * as v from './validate';
import { requireAdmin } from './auth';
import { SWITCH_READ } from './speed';
import { HttpError } from './http';
import { audit } from './repo';
import { formatPrice } from '../shared/money';
import type { AdminOverachiever, TournamentFormat } from '../shared/tournament';
import { avgOf, OVERACHIEVER, overCentsFor, overSavedOf, overTable, overWinners, type OverRow, type OverWon, splitCents, withOver } from '../shared/overachiever';
import type { AdminRoundGame } from '../shared/tournament';
import { doublesOverGames, type DayRows } from './tournamentDay';
import { levelsOf } from './americanoDay';
import { OPEN_GUARD, openById, organizerOn, type SignupRow, type TournamentRow } from './tournament';
import { isPartner } from './partner';
import type { TicketWithName } from './tournamentMoney';

/** The award in force for a tournament played (or priced) in `style`: the saved amount, else the style's default. 0 = off. */
export const overCentsOf = (t: TournamentRow & { award_pick?: string | null }, style: TournamentFormat): number =>
  t.over_on ? overCentsFor(overSavedOf(t.award_pick), style, isPartner(t)) : 0;

/** The night's table and the names, from the rows already read. `rounds`: the Americano view's games (already worked out). */
export function overNight(
  t: TournamentRow,
  format: TournamentFormat,
  signups: readonly SignupRow[],
  tickets: readonly TicketWithName[],
  day: DayRows,
  tz: string,
  nowMs: number,
  rounds?: readonly AdminRoundGame[],
): { table: OverRow[]; names: Map<string, string> } {
  const names = new Map<string, string>();
  for (const s of signups) names.set(s.player_id, s.display_name);
  for (const k of tickets) names.set(k.player_id, k.display_name);
  const levels = levelsOf(signups);
  if (format === 'americano') {
    const list = rounds ?? [];
    const games = list
      .filter((g) => g.status === 'done' && typeof g.scoreA === 'number' && typeof g.scoreB === 'number')
      .map((g) => ({ a: g.a.ids, b: g.b.ids, scoreA: g.scoreA as number, scoreB: g.scoreB as number }));
    const players = [...new Set(list.flatMap((g) => [...g.a.ids, ...g.b.ids]))];
    return { table: overTable(games, levels, sortByName(players, names)), names };
  }
  const d = doublesOverGames(t, day, tz, nowMs);
  return { table: overTable(d.games, levels, sortByName(d.players, names)), names };
}

const sortByName = (ids: string[], names: Map<string, string>) => [...ids].sort((x, y) => (names.get(x) ?? '').localeCompare(names.get(y) ?? ''));

/** The organizer's night row: every player (name, average above expected, games), best first, the leader(s) marked. */
export function adminOver(cents: number, table: readonly OverRow[], names: Map<string, string>): AdminOverachiever {
  const top = new Set(overWinners(table).map((r) => r.id));
  return {
    cents,
    rows: table.map((r) => ({ name: names.get(r.id) ?? 'A player', avg: Math.round(avgOf(r) * 10) / 10, games: r.games, ...(top.has(r.id) ? { top: true as const } : {}) })),
  };
}

/**
 * What End records and pays: the winners (a tie shares the amount), the organizer's share 0 (he never holds credit). Null when the award is
 * off or nobody has a scored game.
 */
export function overAtEnd(cents: number, table: readonly OverRow[], names: Map<string, string>, orgId: string | null): OverWon | null {
  if (cents <= 0) return null;
  const won = overWinners(table);
  if (!won.length) return null;
  const split = splitCents(cents, won.length);
  return {
    cents,
    avg: Math.round(avgOf(won[0]) * 10) / 10,
    games: won[0].games,
    winners: won.map((r, i) => ({ id: r.id, name: names.get(r.id) ?? 'A player', cents: r.id === orgId ? 0 : split[i] })),
  };
}

/**
 * POST /api/admin/tournament/:id/overachiever { cents }: the night row's own amount box (any time until End / Reveal standings). $0 turns it off.
 * Only the amount in the award settings changes: no money moves until End.
 */
export async function overachieverAction(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = (await openById(ctx, group)) as TournamentRow & { award_pick?: string | null; end_key?: string | null };
  const cents = Number(body.cents);
  if (!Number.isInteger(cents) || cents < 0 || cents > 20_000 || cents % 100 !== 0) throw new HttpError(400, 'invalid_cents', 'Type whole dollars ($0 to turn it off).');
  const res = await ctx.db
    .prepare(`UPDATE tournaments SET award_pick = ?, updated_at = ? WHERE id = ? AND group_id = ? ${OPEN_GUARD} AND end_key IS NULL AND award_pick IS ?`)
    .bind(withOver(t.award_pick, cents), ctx.nowIso, t.id, group.id, t.award_pick ?? null)
    .run();
  if ((res.meta?.changes ?? 0) === 0) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  await audit(ctx.db, group.id, null, 'tournament_awards', { tournament: t.name, words: cents > 0 ? `Overachiever award ${formatPrice(cents)}` : 'Overachiever award off' }, ctx.nowIso);
  return { ok: true };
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
