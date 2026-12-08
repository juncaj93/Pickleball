// Zip 139 (🎾139.ppg): Americano boards show points per game, the tiebreak line only where a tiebreaker split two neighbors, and the nights
// steer to a round count where everyone plays the same number of games.
import { describe, expect, it } from 'vitest';
import { ppgLines, type PpgSource } from '../shared/ppg';
import { americanoNight, pointsTable } from '../shared/americanoSchedule';
import { bonusGamesLine } from '../server/americanoDay';
import { AMERICANO_RULE_WORDS, americanoRuleWords, AMERICANO_TIED_WORDS } from '../shared/americanoRule';
import { boardRows } from '../shared/results';
import { americanoPlan, evenGamesLine, fitWords } from '../shared/tournamentPlan';

const row = (points: number, played: number, diff: number, wins: number, out = false): PpgSource => ({ points, played, diff, wins, out });

describe('the PPG number and the tiebreak line', () => {
  it('rows nobody tied with show one decimal and no line', () => {
    expect(ppgLines([row(66, 6, 12, 5), row(60, 6, 2, 3), row(51, 6, -9, 1)])).toEqual([{ ppg: '11.0' }, { ppg: '10.0' }, { ppg: '8.5' }]);
  });

  it('equal PPG, split by point differential per game: "+1.7 diff" on both rows', () => {
    // The brief's case: a 2-4 player with 60 points above a 4-2 player with 60 points (the differential decided).
    expect(ppgLines([row(60, 6, 10, 2), row(60, 6, 4, 4)])).toEqual([
      { ppg: '10.0', tie: '+1.7 diff' },
      { ppg: '10.0', tie: '+0.7 diff' },
    ]);
  });

  it('a differential that rounds the same gets a second decimal; a negative one shows the minus sign', () => {
    // 60 in 6 and 70 in 7 (10.0 each); +4 in 6 = +0.67, +5 in 7 = +0.71: both "+0.7" at one decimal.
    expect(ppgLines([row(70, 7, 5, 4), row(60, 6, 4, 3)])).toEqual([
      { ppg: '10.0', tie: '+0.71 diff' },
      { ppg: '10.0', tie: '+0.67 diff' },
    ]);
    expect(ppgLines([row(60, 6, -4, 3), row(70, 7, -5, 4)])).toEqual([
      { ppg: '10.0', tie: '\u22120.67 diff' },
      { ppg: '10.0', tie: '\u22120.71 diff' },
    ]);
  });

  it('two PPGs that look the same but are not: two decimals for those rows, no tie line', () => {
    // 62 in 6 = 10.333, 72 in 7 = 10.286: both "10.3" at one decimal.
    expect(ppgLines([row(62, 6, 5, 3), row(72, 7, 5, 4), row(50, 6, 0, 2)])).toEqual([{ ppg: '10.33' }, { ppg: '10.29' }, { ppg: '8.3' }]);
  });

  it('same PPG and differential, same games played: the wins, "3 wins"', () => {
    expect(ppgLines([row(60, 6, 6, 3), row(60, 6, 6, 2)])).toEqual([
      { ppg: '10.0', tie: '3 wins' },
      { ppg: '10.0', tie: '2 wins' },
    ]);
  });

  it('Alex: same PPG and differential, different games played: the WIN PERCENTAGE, "75% wins"', () => {
    // 40 in 4 (+8, 3 wins) and 50 in 5 (+10, 3 wins): 10.0 and +2.0 per game each; 75% beats 60%.
    expect(ppgLines([row(40, 4, 8, 3), row(50, 5, 10, 3)])).toEqual([
      { ppg: '10.0', tie: '75% wins' },
      { ppg: '10.0', tie: '60% wins' },
    ]);
    // The ranking puts the higher percentage first, as the line says (fewer wins than a 4 of 6 player, better share).
    const t = pointsTable(
      ['a', 'b'],
      [
        { a: ['a', 'x'], b: ['y', 'z'], scoreA: 11, scoreB: 7 },
        { a: ['a', 'x'], b: ['y', 'z'], scoreA: 11, scoreB: 9 },
        { a: ['b', 'x'], b: ['y', 'z'], scoreA: 11, scoreB: 9 },
      ],
      { final: false },
    );
    expect(t.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('fresh review: a row next to a grown neighbor never reads the same or out of order (10.83, 10.80, 10.75; 9.33, 9.29, 9.25)', () => {
    const r = (points: number, played: number): PpgSource => ({ points, played, diff: 0, wins: 0 });
    expect(ppgLines([r(65, 6), r(54, 5), r(43, 4)]).map((x) => x.ppg)).toEqual(['10.83', '10.80', '10.75']);
    expect(ppgLines([r(56, 6), r(65, 7), r(74, 8)]).map((x) => x.ppg)).toEqual(['9.33', '9.29', '9.25']);
    for (const rows of [[r(65, 6), r(54, 5), r(43, 4)], [r(56, 6), r(65, 7), r(74, 8)]]) {
      const shown = ppgLines(rows).map((x) => Number(x.ppg));
      for (let k = 1; k < shown.length; k++) expect(shown[k]).toBeLessThan(shown[k - 1]);
    }
  });
  it('fresh review: level on all three (partners after Round 1) gets no line; one wins format for the whole board', () => {
    const lines = ppgLines([
      { points: 11, played: 1, diff: 4, wins: 1 },
      { points: 11, played: 1, diff: 4, wins: 1 },
      { points: 7, played: 1, diff: -4, wins: 0 },
    ]);
    expect(lines.map((x) => x.tie)).toEqual([undefined, undefined, undefined]);
    // A and B (4 games, 3 wins) are level on everything; B and C (5 games) split by wins: the board's counts differ, so percentages only.
    const mixed = ppgLines([
      { points: 40, played: 4, diff: 8, wins: 3 },
      { points: 40, played: 4, diff: 8, wins: 3 },
      { points: 50, played: 5, diff: 10, wins: 3 },
    ]);
    expect(mixed.map((x) => x.tie)).toEqual([undefined, '75% wins', '60% wins']);
  });
  it('a row that left the night is never compared with a neighbor', () => {
    expect(ppgLines([row(60, 6, 6, 3), row(30, 3, 3, 1, true), row(60, 6, 2, 3)])).toEqual([
      { ppg: '10.0', tie: '+1.0 diff' },
      { ppg: '10.0' },
      { ppg: '10.0', tie: '+0.3 diff' },
    ]);
  });

  it('uneven games: a player with fewer games and fewer total points can rank higher, and the PPG explains it', () => {
    // 5 games 55 points (11.0) above 6 games 60 points (10.0).
    expect(ppgLines([row(55, 5, 10, 4), row(60, 6, 4, 4)])).toEqual([{ ppg: '11.0' }, { ppg: '10.0' }]);
  });

  it('the saved board (boardRows) carries PPG and the tie line, the points against read from the games', () => {
    const rows = boardRows(
      'americano',
      [
        { player_id: 'p1', finish: 1, wins: 2, losses: 4, points: 60, display_name: 'Vic', against: 50 },
        { player_id: 'p2', finish: 2, wins: 4, losses: 2, points: 60, display_name: 'Wren', against: 56 },
        { player_id: 'p3', finish: 3, wins: 5, losses: 1, points: 58, display_name: 'Zoe', against: 40 },
      ],
      null,
    );
    expect(rows.map((r) => [r.name, r.ppg, r.tie ?? ''])).toEqual([
      ['Vic', '10.0', '+1.7 diff'],
      ['Wren', '10.0', '+0.7 diff'],
      ['Zoe', '9.7', ''],
    ]);
  });
});

describe('the rule in words', () => {
  it('one sentence on every screen, win percentage as the third tiebreaker', () => {
    expect(AMERICANO_RULE_WORDS).toBe('Ranked by points per game. Tiebreakers: point differential, then win percentage.');
    expect(americanoRuleWords(true)).toBe(AMERICANO_RULE_WORDS);
    expect(americanoRuleWords(false)).toBe(AMERICANO_RULE_WORDS);
    expect(AMERICANO_TIED_WORDS).toBe('Same points per game, point differential and win percentage. Settle it on the court.');
  });
});

describe('steer to even games (the schedule table)', () => {
  // players, courts, minutes -> rounds, game length, everyone the same
  const table: [number, number, number, number, number, boolean][] = [
    [6, 2, 120, 6, 9, true],
    [6, 2, 150, 6, 11, true],
    [7, 2, 120, 7, 7, true],
    [7, 2, 150, 7, 11, true],
    [8, 2, 120, 5, 11, true],
    [8, 2, 150, 6, 11, true],
    [9, 2, 120, 5, 11, false],
    [9, 2, 150, 7, 11, false],
    [10, 2, 120, 5, 11, true],
    [10, 2, 150, 5, 11, true],
    [11, 2, 120, 6, 9, false],
    [11, 2, 150, 7, 11, false],
    [12, 2, 120, 6, 9, true],
    [12, 2, 150, 6, 11, true],
    [8, 1, 150, 8, 9, true],
    [10, 1, 150, 10, 7, true],
    [11, 1, 150, 11, 7, true],
    // The cap: 10 on 2 courts in 3 hours keeps its 9 rounds (5 would leave an hour of court idle).
    [10, 2, 180, 9, 11, false],
  ];
  it.each(table)('%i players, %i court(s), %i minutes: %i rounds to %i, even %s', (n, c, m, rounds, to, even) => {
    const p = americanoPlan(n, c, m);
    expect([p.rounds, p.gameTo, !!p.even]).toEqual([rounds, to, even]);
    if (even) expect(((p.rounds * p.onCourt!) % n)).toBe(0);
  });

  it('never more rounds than fit, never under 4 games each when it steers', () => {
    for (const c of [1, 2])
      for (let n = 6; n <= 16; n++)
        for (const m of [90, 120, 150, 180]) {
          const p = americanoPlan(n, c, m);
          expect(p.minutesUsed).toBeLessThanOrEqual(m - 20);
          if (p.fits) expect(p.gamesEach!).toBeGreaterThanOrEqual(4);
        }
  });

  it('the plan line names the games: even and uneven', () => {
    expect(evenGamesLine(americanoPlan(10, 2, 150))).toBe('Everyone plays 4 games.');
    expect(evenGamesLine(americanoPlan(9, 2, 150))).toBe('Some players will play one game more. That’s fine.');
    expect(fitWords(americanoPlan(10, 2, 150), 19 * 60 + 30).text).toBe('Americano for 10: games to 11, done about 9:00 PM. Everyone plays 4 games.');
  });
});

describe('Add a round: the games line on the confirm', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
  const factsOf = (players: string[], minutes: number, keepRounds: number) => {
    const night = americanoNight(players, 2, minutes, 'zip139-night');
    const games = night.games.filter((g) => g.round <= keepRounds).map((g) => ({ ...g, skipped: false }));
    return { roster: [...players].sort(), gone: new Set<string>(), games, levels: new Map<string, number>() } as unknown as Parameters<typeof bonusGamesLine>[1];
  };
  const t = { id: 'zip139-night', courts: 2 } as unknown as Parameters<typeof bonusGamesLine>[0];

  it('8 on 2 courts: nobody sits, a round keeps everyone even', () => {
    expect(bonusGamesLine(t, factsOf(ids(8), 120, 5))).toBe('Everyone plays 6 games.');
  });
  it('10 on 2 courts after an even night (5 rounds, 4 games each): the warning first', () => {
    expect(bonusGamesLine(t, factsOf(ids(10), 120, 5))).toBe('Some players will play one game more.');
  });
  it('10 on 2 courts after 4 rounds (two have played one fewer): the round brings them level', () => {
    expect(bonusGamesLine(t, factsOf(ids(10), 120, 4))).toBe('Everyone plays 4 games.');
  });
  it('9 on 2 courts (never even): the warning', () => {
    expect(bonusGamesLine(t, factsOf(ids(9), 150, 7))).toBe('Some players will play one game more.');
  });
});
