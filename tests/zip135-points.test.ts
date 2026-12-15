import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup, TestApp } from './harness';
import { pointsTable, type ScoredGame, winLoss } from '../shared/americanoSchedule';
import { americanoRuleWords, recordsUneven } from '../shared/americanoRule';
import { overTable, overWinners } from '../shared/overachiever';
import { REVEAL_HOLD_MS } from '../shared/reveal';
import { americanoNote, americanoUneven } from '../server/tournamentHistory';
import type { TournamentDetailView } from '../shared/tournamentHistory';

// Zip 135 (🎾135.points, Alex Dec 6): real Americano ranks by TOTAL POINTS. The order (shared/americanoSchedule.ts pointsTable, the one sort
// behind admin Standings, the board, the reveal, End and its prizes, History):
//   1 most total points, 2 best point difference, 3 most wins; players with different game counts compare averages per game.
// Zip 131's wins, then difference, then points is gone. The Overachiever award keeps its own math.

const g = (a: string[], b: string[], scoreA: number, scoreB: number): ScoredGame => ({ a, b, scoreA, scoreB });
const at = (rows: ReturnType<typeof pointsTable>, id: string) => rows.find((r) => r.id === id)!;
const order = (rows: ReturnType<typeof pointsTable>) => rows.map((r) => r.id);

/** Zip 131's order, kept here only to show where the two disagree: wins (win % when counts differ), then difference, then points. */
function zip131Order(ids: readonly string[], games: readonly ScoredGame[]): string[] {
  const rows = pointsTable(ids, games, { final: false });
  const unequal = new Set(rows.map((r) => r.played)).size > 1;
  const by = new Map(rows.map((r) => [r.id, r]));
  return [...ids].sort((x, y) => {
    const a = by.get(x)!;
    const b = by.get(y)!;
    const rest = b.diff - a.diff || b.points - a.points;
    const w = unequal ? b.wins * (a.played || 1) - a.wins * (b.played || 1) : b.wins - a.wins;
    return w || rest || ids.indexOf(x) - ids.indexOf(y);
  });
}

describe('zip 135: the Americano order', () => {
  it('(a) equal games: more total points beats more wins', () => {
    // Everyone plays all 3 games. A 1-2 with 30 points; B 2-1 with 25.
    const games = [g(['A', 'C'], ['B', 'D'], 11, 3), g(['A', 'D'], ['B', 'C'], 9, 11), g(['A', 'C'], ['B', 'D'], 10, 11)];
    const rows = pointsTable(['A', 'B', 'C', 'D'], games, { final: true });
    const a = at(rows, 'A');
    const b = at(rows, 'B');
    expect([winLoss(a), a.points, a.diff]).toEqual(['1-2', 30, 5]);
    expect([winLoss(b), b.points, b.diff]).toEqual(['2-1', 25, -5]);
    expect(order(rows)).toEqual(['C', 'A', 'B', 'D']);
    expect(rows.map((r) => r.points)).toEqual([32, 30, 25, 23]);
    // Zip 131 put B (more wins) above A.
    expect(zip131Order(['A', 'B', 'C', 'D'], games).indexOf('B')).toBeLessThan(zip131Order(['A', 'B', 'C', 'D'], games).indexOf('A'));
    expect(rows.some((r) => r.tied)).toBe(false);
  });

  it('(b) equal points: the better point differential wins', () => {
    // A 20 for, 16 against (+4); B 20 for, 20 against (0). Same wins (1). B comes first by name, so the differential decided it.
    const rows = pointsTable(['B', 'A'], [g(['A', 'x'], ['y', 'z'], 11, 5), g(['A', 'x'], ['y', 'z'], 9, 11), g(['B', 'x'], ['y', 'z'], 11, 9), g(['B', 'x'], ['y', 'z'], 9, 11)], { final: true });
    expect(rows.map((r) => [r.id, r.points, r.diff, r.wins])).toEqual([
      ['A', 20, 4, 1],
      ['B', 20, 0, 1],
    ]);
    expect(rows.some((r) => r.tied)).toBe(false);
  });

  it('(c) equal points and differential: more wins wins', () => {
    // C 11-5, 11-13: 22 for, 18 against, +4, 1 win. D 11-9, 11-9: 22 for, 18 against, +4, 2 wins.
    const rows = pointsTable(['C', 'D'], [g(['C', 'x'], ['y', 'z'], 11, 5), g(['C', 'x'], ['y', 'z'], 11, 13), g(['D', 'x'], ['y', 'z'], 11, 9), g(['D', 'x'], ['y', 'z'], 11, 9)], { final: true });
    expect(rows.map((r) => [r.id, r.points, r.diff, winLoss(r)])).toEqual([
      ['D', 22, 4, '2-0'],
      ['C', 22, 4, '1-1'],
    ]);
    expect(rows.some((r) => r.tied)).toBe(false);
    // Level on all three: Tied once the night is in (the existing tie handling, unchanged).
    const level = pointsTable(['C', 'D'], [g(['C', 'x'], ['y', 'z'], 11, 9), g(['D', 'x'], ['y', 'z'], 11, 9)], { final: true });
    expect(level.map((r) => [r.id, r.rank, r.tied])).toEqual([
      ['C', 1, true],
      ['D', 2, true],
    ]);
  });

  it('(d) uneven games: averages per game decide (points, then differential, then win share), never totals', () => {
    // E: 1 game, 11-13 (11 per game, 0 wins). G: 2 games, 11-0 and 9-11 (20 points, 10 per game, 1 win). E has fewer points, a worse
    // differential and fewer wins, but more points per game.
    const games = [g(['E', 'x'], ['y', 'z'], 11, 13), g(['G', 'x'], ['y', 'z'], 11, 0), g(['G', 'x'], ['y', 'z'], 9, 11)];
    const rows = pointsTable(['G', 'E'], games, { final: true });
    expect(rows.map((r) => [r.id, r.played, r.points, r.diff, r.wins])).toEqual([
      ['E', 1, 11, -2, 0],
      ['G', 2, 20, 9, 1],
    ]);
    // Same points per game (10): differential per game next. H 10-12 in 1 game (−2 a game); I 11-9 and 9-11 in 2 (0 a game).
    const tie = pointsTable(['H', 'I'], [g(['H', 'x'], ['y', 'z'], 10, 12), g(['I', 'x'], ['y', 'z'], 11, 9), g(['I', 'x'], ['y', 'z'], 9, 11)], { final: true });
    expect(order(tie)).toEqual(['I', 'H']);
    // Same points and differential per game: win share. J 11-9 in 1 game (100%); K 11-9, 11-13, 11-5 in 3 (33 points, +6: 11 and +2 a game, 67%).
    const share = pointsTable(['K', 'J'], [g(['J', 'x'], ['y', 'z'], 11, 9), g(['K', 'x'], ['y', 'z'], 11, 9), g(['K', 'x'], ['y', 'z'], 11, 13), g(['K', 'x'], ['y', 'z'], 11, 5)], { final: true });
    expect(share.map((r) => [r.id, r.points, r.diff, r.wins, r.played])).toEqual([
      ['J', 11, 2, 1, 1],
      ['K', 33, 6, 2, 3],
    ]);
    // Exact fractions, no rounding: 30 in 3 games and 20 in 2 are level on points per game.
    const exact = pointsTable(['L', 'M'], [g(['L', 'x'], ['y', 'z'], 10, 12), g(['L', 'x'], ['y', 'z'], 10, 12), g(['L', 'x'], ['y', 'z'], 10, 12), g(['M', 'x'], ['y', 'z'], 10, 12), g(['M', 'x'], ['y', 'z'], 10, 12)], { final: true });
    expect(exact.every((r) => r.tied)).toBe(true);
  });

  it('(e) a night with a player who left: everyone compared per game; the one who left keeps their own average', () => {
    // 5 players, 1 court. E plays Round 1 and leaves; D sits Round 1. A and B both 3-1, B has more points per game.
    const games = [
      g(['A', 'B'], ['C', 'E'], 11, 7),
      g(['A', 'C'], ['B', 'D'], 11, 9),
      g(['A', 'D'], ['B', 'C'], 8, 11),
      g(['A', 'B'], ['C', 'D'], 11, 6),
    ];
    const rows = pointsTable(['A', 'B', 'C', 'D', 'E'], games, { final: true });
    expect(rows.map((r) => [r.id, r.played, r.points, winLoss(r)])).toEqual([
      ['B', 4, 42, '3-1'],
      ['A', 4, 41, '3-1'],
      ['C', 4, 35, '2-2'],
      ['D', 3, 23, '0-3'],
      ['E', 1, 7, '0-1'],
    ]);
    expect(rows.some((r) => r.tied)).toBe(false);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('(f) the Overachiever result is the same whatever the order: its table reads the games and levels only', () => {
    const p = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
    const games = [
      g(['P1', 'P2'], ['P3', 'P4'], 11, 9),
      g(['P5', 'P6'], ['P7', 'P8'], 13, 11),
      g(['P1', 'P3'], ['P5', 'P7'], 4, 11),
      g(['P2', 'P4'], ['P6', 'P8'], 11, 3),
      g(['P1', 'P4'], ['P6', 'P7'], 10, 12),
      g(['P2', 'P3'], ['P5', 'P8'], 11, 7),
    ];
    const levels = new Map(p.map((id, i) => [id, [250, 300, 300, 350, 250, 300, 350, 400][i]]));
    // The ranking moved (Zip 131's top player is not Zip 135's) ...
    expect(order(pointsTable(p, games, { final: true }))[0]).not.toBe(zip131Order(p, games)[0]);
    // ... and the Overachiever table and winner are exactly what they were before Zip 135 (pinned on the Zip 134 code; the numbers moved in Zip 156 with the new Overachiever rules, the order-independence did not).
    const table = overTable(games, levels, p);
    expect(table.map((r) => [r.id, r.games, r.units, r.points])).toEqual([
      ['P2', 3, 2925, 33],
      ['P1', 3, 1400, 25],
      ['P4', 3, 300, 30],
      ['P5', 3, 175, 31],
      ['P3', 3, -375, 24],
      ['P7', 3, -1300, 34],
      ['P6', 3, -1400, 28],
      ['P8', 3, -1725, 21],
    ]);
    // Zip 156: the units above were recomputed by hand for the new rules (24 per level, limit 5, cap 8, 70/30); the winner is still P2.
    expect(overWinners(table).map((r) => r.id)).toEqual(['P2']);
  });

  it('the words: one plain rule everywhere; History keeps the old words for nights before Dec 6', () => {
    // Zip 139 (Alex, Dec 8): one sentence whatever the game counts (the board shows points per game).
    expect(americanoRuleWords(false)).toBe('Ranked by points per game. Tiebreakers: point differential, then win percentage.');
    expect(americanoRuleWords(true)).toBe(americanoRuleWords(false));
    expect(americanoNote(false, false)).toBe(americanoRuleWords(false));
    expect(americanoNote(true, false)).toBe(americanoRuleWords(true));
    expect(americanoNote(false, true)).toBe('Ranked by wins, then total points.');
    expect(americanoNote(true, true)).toBe('Ranked by share of games won, then total points.');
    expect(recordsUneven(['2-1', '1-2', '0-3'])).toBe(false);
    expect(recordsUneven(['2-1', '1-1'])).toBe(true);
    // History counts a player who left (saved with no finish place) like the sort does: their 2 games make the night per game.
    const saved = [
      { finish: 1, wins: 4, losses: 2 },
      { finish: 2, wins: 3, losses: 3 },
      { finish: null, wins: 1, losses: 1 },
    ];
    expect(americanoUneven(saved)).toBe(true);
    expect(americanoUneven(saved.filter((r) => r.finish !== null))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The 8 player dry run: a whole Americano night on the preview's own stage and the real server code, with scores where the most wins and the
// most points are different players. Admin Standings, the End card (Finalize), the reveal board, the saved finish, the prizes and History must
// all give the same order: the points table's.
// ---------------------------------------------------------------------------------------------------------------------

const EIGHT = ['Parker', 'Rowan', 'Sage', 'Vic', 'Wren', 'Zoe', 'Quinn'];

async function nightOfEight() {
  // Set up a few hours before the night, so the organizer's sign-in is still good at 9:00 PM.
  const app = new TestApp();
  app.now = Date.parse('2026-12-10T17:00:00.000Z');
  const ctx = await setupGroup(app);
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  for (const n of EIGHT) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  const byName: Record<string, string> = {};
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  // Thursday Dec 10, 9:00 PM Eastern: a night after the change (History's note follows the night's date).
  ctx.app.now = Date.parse('2026-12-11T02:00:00.000Z');
  const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: 'am_done' });
  expect(r.status, r.text).toBe(200);
  return { ctx, c: { ...ctx, byName }, id: r.data.id as string, byName };
}

/** A small fixed random: the same scores every run. */
function scorer(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe('zip 135: the 8 player dry run', () => {
  it('Standings, End, the reveal board, the finish, the prizes and History agree on the points order', async () => {
    const { ctx, c, id, byName } = await nightOfEight();
    const raw = ctx.app.db.raw;
    const nameOf = new Map(Object.entries(byName).map(([n, pid]) => [pid, n]));
    const stored = raw.prepare('SELECT num, slot_a, slot_b FROM tournament_games WHERE tournament_id = ? ORDER BY num').all(id) as { num: number; slot_a: string; slot_b: string }[];
    const roster = [...new Set(stored.flatMap((x) => [...x.slot_a.split('+'), ...x.slot_b.split('+')]))];
    expect(roster.length).toBe(8);
    // Scores where Zip 131 and Zip 135 disagree on 1st or 2nd, but every player in it has a different point total (no tie to settle).
    let scored: ScoredGame[] = [];
    for (let seed = 1; seed < 500; seed++) {
      const rnd = scorer(seed);
      scored = stored.map((x) => {
        const lose = Math.floor(rnd() * 10);
        const aWins = rnd() < 0.5;
        return g(x.slot_a.split('+'), x.slot_b.split('+'), aWins ? 11 : lose, aWins ? lose : 11);
      });
      const nowRows = pointsTable(roster, scored, { final: true });
      const old = zip131Order(roster, scored);
      const apart = new Set(nowRows.map((r) => r.points)).size === roster.length;
      if (apart && (old[0] !== nowRows[0].id || old[1] !== nowRows[1].id)) break;
    }
    stored.forEach((x, i) => {
      const s = scored[i];
      raw.prepare('UPDATE tournament_games SET score_a = ?, score_b = ?, winner = ? WHERE tournament_id = ? AND num = ?').run(s.scoreA, s.scoreB, s.scoreA > s.scoreB ? 'a' : 'b', id, x.num);
    });
    const expected = pointsTable(roster, scored, { final: true });
    const names = expected.map((r) => nameOf.get(r.id)!);
    expect(zip131Order(roster, scored).map((pid) => nameOf.get(pid))).not.toEqual(names);
    const dash = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    // Admin Standings (the night's Standings sheet).
    expect(dash.rounds.standings.map((r: { name: string }) => r.name)).toEqual(names);
    expect(dash.rounds.byPercent).toBe(false);
    // The End card (Finalize): the same order and records.
    expect(dash.end.standings.map((r: { name: string }) => r.name)).toEqual(names);
    expect(dash.end.standings.map((r: { record: string }) => r.record)).toEqual(expected.map((r) => winLoss(r)));
    // Reveal standings (End) by the real tap.
    const end = await ctx.organizer.call('POST', `/api/admin/tournament/${id}/awards`, { action: 'end', seen: dash.end.seen });
    expect(end.status, end.text).toBe(200);
    // The saved finish.
    const finish = raw.prepare('SELECT player_id, finish FROM tournament_results WHERE tournament_id = ? AND finish IS NOT NULL ORDER BY finish').all(id) as { player_id: string; finish: number }[];
    expect(finish.map((f) => nameOf.get(f.player_id))).toEqual(names);
    // The prizes: 1st the champion credit, 2nd the 2nd place credit (the organizer plays free and gets no credit).
    const prizes = raw.prepare("SELECT player_id, amount_cents, reason FROM credit_ledger WHERE reason LIKE ? ORDER BY reason").all(`tour:${id}:%`) as { player_id: string; amount_cents: number; reason: string }[];
    const credited = (place: 'champion' | 'second') => prizes.filter((p) => p.reason === `tour:${id}:${place}`).map((p) => nameOf.get(p.player_id));
    const paid = (n: string) => (n === 'Alex' ? [] : [n]);
    expect(credited('champion')).toEqual(paid(names[0]));
    expect(credited('second')).toEqual(paid(names[1]));
    // The reveal board every player gets once the hold is over.
    ctx.app.now += REVEAL_HOLD_MS + 10_000;
    const board = (await (await playerPhone(c, 'Vic')).call('GET', '/api/group')).data.tournament.results.rows as { name: string; points: number }[];
    expect(board.map((r) => r.name)).toEqual(names);
    expect(board.map((r) => r.points)).toEqual(expected.map((r) => r.points));
    // History.
    const d = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).data as TournamentDetailView;
    expect(d.standings.map((r) => r.name)).toEqual(names);
    expect(d.standingsNote).toBe('Ranked by points per game. Tiebreakers: point differential, then win percentage.');
  });
});
