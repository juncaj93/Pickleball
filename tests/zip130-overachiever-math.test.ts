import { describe, expect, it } from 'vitest';
import {
  avgOf,
  avgWords,
  EXPECT_PER_LEVEL,
  SURPLUS_CAP,
  namesWords,
  OVER_DEFAULT_CENTS,
  type OverGame,
  overCentsFor,
  overSavedOf,
  overTable,
  overPickOf,
  overSwapsOf,
  playedBy,
  withOverPick,
  withOverSwap,
  overWinners,
  overWonOf,
  reasonWords,
  shares250,
  splitCents,
  surplus25,
  UNITS,
  withOver,
  withOverWon,
} from '../shared/overachiever';
import { withPicks, withPrizes } from '../shared/tournamentPrizes';
import { overAtEnd, overRowsOf } from '../server/overachiever';

// Zip 130 (🎾130.overachiever): the math, checked by hand. Levels in hundredths (300 = 3.0). Units: 1 point = 250.

const lv = (o: Record<string, number | null>) => new Map(Object.entries(o));
const g = (a: [string, string], b: [string, string], scoreA: number, scoreB: number): OverGame => ({ a, b, scoreA, scoreB });

describe('the hand-checked cases', () => {
  it('a rating gap of 0.5 expects a margin of 4', () => {
    // 3.5 + 3.5 (team 3.5) vs 3.0 + 3.0 (team 3.0): expected margin 8 x 0.5 = 4. Winning by exactly 4 is a surplus of 0.
    expect(surplus25(700, 600, 4)).toBe(0);
    // 25 x surplus: winning by 11-4 = 7 is 3 points above.
    expect(surplus25(700, 600, 7) / 25).toBe(3);
    // The other side: losing by 4 when 4 was expected is 0 too.
    expect(surplus25(600, 700, -4)).toBe(0);
  });

  it('3.0 + 3.5 beating 3.5 + 3.5 by 1: the lower rated partner gets 60%', () => {
    // Team ratings 3.25 vs 3.5: gap 0.25, the other team expected to win by 2. Won by 1: surplus 1 - (-2) = 3.
    const s = surplus25(300 + 350, 350 + 350, 1);
    expect(s / 25).toBe(3);
    const [low, high] = shares250(300, 350, s);
    expect(low / UNITS).toBeCloseTo(1.8, 10); // 60% of 3
    expect(high / UNITS).toBeCloseTo(1.2, 10); // 40% of 3
    const t = overTable([g(['A', 'B'], ['C', 'D'], 11, 10)], lv({ A: 300, B: 350, C: 350, D: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('A')).toBeCloseTo(1.8, 10);
    expect(by.get('B')).toBeCloseTo(1.2, 10);
    // The losers share -3 equally (both 3.5).
    expect(by.get('C')).toBeCloseTo(-1.5, 10);
    expect(by.get('D')).toBeCloseTo(-1.5, 10);
    expect(t[0].id).toBe('A');
  });

  it('a loss splits the same way (the lower rated partner takes 60% of the minus)', () => {
    // 3.0 + 3.5 (650) lose to 3.5 + 3.5 (700) by 9: expected -2, surplus -7, capped at -6. Lower: -3.6, higher: -2.4.
    const t = overTable([g(['A', 'B'], ['C', 'D'], 2, 11)], lv({ A: 300, B: 350, C: 350, D: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('A')).toBeCloseTo(-3.6, 10);
    expect(by.get('B')).toBeCloseTo(-2.4, 10);
    expect(by.get('C')).toBeCloseTo(3, 10);
  });
});

describe('the fixed numbers', () => {
  it('8 points per 1.0 of team rating gap and a cap of 6 (never re-fitted; the exact arithmetic needs the 8)', () => {
    expect(EXPECT_PER_LEVEL).toBe(8);
    expect(SURPLUS_CAP).toBe(6);
  });
});

describe('the cap', () => {
  it('caps a game at +6 / -6 points', () => {
    // Equal teams, 11-0: margin 11, expected 0, capped at 6.
    expect(surplus25(600, 600, 11) / 25).toBe(6);
    expect(surplus25(600, 600, -11) / 25).toBe(-6);
    const t = overTable([g(['A', 'B'], ['C', 'D'], 11, 0)], lv({ A: 300, B: 300, C: 300, D: 300 }));
    expect(t.map((r) => avgOf(r))).toEqual([3, 3, -3, -3]);
  });
});

describe('a fixed fake night', () => {
  // Six players, Americano style partners. Levels: Vic 3.0, Wren 3.0, Zoe 3.5, Sage 3.5, Parker 3.2, Quinn null (the median of the rated).
  const levels = lv({ Vic: 300, Wren: 300, Zoe: 350, Sage: 350, Parker: 320, Quinn: null });
  const games = [
    g(['Vic', 'Zoe'], ['Wren', 'Sage'], 11, 7), // 650 vs 650: expected 0, +4 / -4 (Vic 3.0 is the lower partner: 60%)
    g(['Vic', 'Wren'], ['Zoe', 'Sage'], 11, 9), // 600 vs 700: expected -4, Vic+Wren +6 (capped from 6) / -6
    g(['Parker', 'Quinn'], ['Zoe', 'Vic'], 8, 11), // Quinn = median 320 (300,300,320,350,350): 640 vs 650: expected -0.4, -2.6 / +2.6
  ];
  const t = overTable(games, levels, ['Vic', 'Wren', 'Zoe', 'Sage', 'Parker', 'Quinn', 'Rowan']);

  it('averages over the games played, not the total; sit-outs add nothing', () => {
    const by = new Map(t.map((r) => [r.id, r]));
    // Vic: game 1 60% of +4 = 2.4 (3.0 with 3.5), game 2 +3 (equal), game 3 60% of 2.6 = 1.56. Average (2.4 + 3 + 1.56) / 3 = 2.32.
    expect(by.get('Vic')!.games).toBe(3);
    expect(avgOf(by.get('Vic')!)).toBeCloseTo((2.4 + 3 + 1.56) / 3, 10);
    // Wren: game 1 3.0 with 3.5 lost: -4 x 60% = -2.4; game 2 +3. Two games: (−2.4 + 3) / 2 = 0.3.
    expect(by.get('Wren')!.games).toBe(2);
    expect(avgOf(by.get('Wren')!)).toBeCloseTo(0.3, 10);
    // Quinn rated as the median 3.2, equal with Parker: -1.3 each.
    expect(by.get('Quinn')!.level).toBe(320);
    expect(avgOf(by.get('Quinn')!)).toBeCloseTo(-1.3, 10);
    // Rowan sat out every game: listed last, no score.
    expect(t[t.length - 1].id).toBe('Rowan');
    expect(by.get('Rowan')!.games).toBe(0);
  });

  it('the winner is the best average', () => {
    expect(t[0].id).toBe('Vic');
    expect(overWinners(t).map((r) => r.id)).toEqual(['Vic']);
    expect(reasonWords(avgOf(t[0]))).toBe('Beat expectations by 2.3 points per game.');
  });

  it('counts only games with a final score', () => {
    const more = [...games, { a: ['Wren', 'Sage'], b: ['Parker', 'Quinn'], scoreA: 11, scoreB: 11 }, { a: ['Wren', 'Sage'], b: ['Parker', 'Quinn'], scoreA: NaN, scoreB: 3 }];
    const t2 = overTable(more, levels);
    expect(t2.find((r) => r.id === 'Wren')!.games).toBe(2);
  });
});

describe('ties', () => {
  it('then more points scored in the night wins', () => {
    // A and C each +2 on one game at equal levels, but A's side scored 11 and C's 9.
    const t = overTable([g(['A', 'B'], ['X', 'Y'], 11, 9), g(['C', 'D'], ['P', 'Q'], 9, 7)], lv({ A: 300, B: 300, C: 300, D: 300, X: 300, Y: 300, P: 300, Q: 300 }));
    expect(overWinners(t).map((r) => r.id).sort()).toEqual(['A', 'B']);
  });

  it('then the LOWER rated player wins', () => {
    // Same average and same points: A (3.0) and C (3.4), each with a 3.4 / 3.0 split that gives both the same share.
    // A (3.0) + B (3.4) beat X+Y (3.2+3.2) 11-7: expected 0, +4: A 2.4, B 1.6. C (3.4) + D (3.4) beat P+Q (3.4+3.4) 11-6.2? Use whole points:
    // C (3.4) + D (3.4) beat P+Q (3.4+3.4)... equal partners get 50%, so C needs +4.8: not a whole margin. Instead: C (3.4) + D (3.0) vs
    // P+Q (3.2+3.2): C is the higher partner, 40% of +6 (11-5) = 2.4. Both 2.4 on one game, both scored 11.
    const t = overTable(
      [g(['A', 'B'], ['X', 'Y'], 11, 7), g(['C', 'D'], ['P', 'Q'], 11, 5)],
      lv({ A: 300, B: 340, X: 320, Y: 320, C: 340, D: 300, P: 320, Q: 320 }),
    );
    const top = overWinners(t);
    // D (3.0, 60% of 6 = 3.6) wins outright here; check the A/C order below it instead.
    expect(top.map((r) => r.id)).toEqual(['D']);
    const a = t.findIndex((r) => r.id === 'A');
    const c = t.findIndex((r) => r.id === 'C');
    expect(avgOf(t[a])).toBeCloseTo(2.4, 10);
    expect(avgOf(t[c])).toBeCloseTo(2.4, 10);
    expect(a).toBeLessThan(c); // same average, same points: the lower rated (A, 3.0) first
  });

  it('still tied: they share', () => {
    const t = overTable([g(['A', 'B'], ['X', 'Y'], 11, 5)], lv({ A: 300, B: 300, X: 300, Y: 300 }));
    expect(overWinners(t).map((r) => r.id)).toEqual(['A', 'B']);
    expect(splitCents(700, 2)).toEqual([350, 350]);
    expect(splitCents(700, 3)).toEqual([234, 233, 233]);
    expect(namesWords(['A', 'B'])).toBe('A and B');
    expect(namesWords(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('nobody before any score', () => {
    expect(overWinners(overTable([], lv({ A: 300 }), ['A']))).toEqual([]);
  });

  it('nobody rated: everyone the same, so the score is just the margin', () => {
    const t = overTable([g(['A', 'B'], ['X', 'Y'], 11, 8)], lv({}));
    expect(avgOf(t[0])).toBeCloseTo(1.5, 10);
  });
});

describe('the amount: on, off, defaults', () => {
  it('Americano starts at $7, Locked doubles and Pick your partner start off', () => {
    expect(overCentsFor(null, 'americano')).toBe(OVER_DEFAULT_CENTS);
    expect(overCentsFor(null, 'doubles')).toBe(0);
    expect(overCentsFor(null, 'doubles', true)).toBe(0);
    expect(overCentsFor(null, 'americano', true)).toBe(0);
  });

  it('a saved amount wins; $0 (cleared) is off in every style', () => {
    expect(overCentsFor(0, 'americano')).toBe(0);
    expect(overCentsFor(500, 'doubles')).toBe(500);
    const pick = withOver(null, 0);
    expect(overSavedOf(pick)).toBe(0);
    expect(overSavedOf(null)).toBeNull();
    expect(overSavedOf('{"prizes":{"over":"7"}}')).toBeNull();
  });

  it('survives the prize boxes and the winner picks being saved, and the record survives too', () => {
    let pick = withOver(null, 900);
    pick = withPrizes(pick, { doubles: { first: 1400, second: 0 }, americano: { first: 1400, second: 700 } });
    expect(overSavedOf(pick)).toBe(900);
    pick = withPicks(pick, { first: 'x', second: 'y' });
    expect(overSavedOf(pick)).toBe(900);
    pick = withOverWon(pick, { cents: 900, avg: 4.2, games: 5, winners: [{ id: 'v', name: 'Vic', cents: 900 }] });
    expect(overWonOf(pick)?.winners[0].name).toBe('Vic');
    expect(overSavedOf(pick)).toBe(900);
    expect(overWonOf(withPicks(pick, { first: 'x' }))?.cents).toBe(900);
  });

  it('words', () => {
    expect(avgWords(4.24)).toBe('+4.2');
    expect(avgWords(-1.26)).toBe('−1.3');
    expect(avgWords(0.01)).toBe('0.0');
    expect(reasonWords(0)).toBe('Matched expectations.');
    expect(reasonWords(-1)).toBe('Came closest to expectations.');
  });
});

describe('zip 130 round 2: the organizer is skipped, the Finalize choice, the swaps', () => {
  // A beats expectations most, then C; A is the organizer.
  const table = () => overTable([g(['A', 'B'], ['C', 'D'], 11, 2), g(['A', 'C'], ['B', 'D'], 11, 3)], lv({ A: 300, B: 350, C: 300, D: 350 }));
  const names = new Map([
    ['A', 'Alex'],
    ['B', 'Bo'],
    ['C', 'Cy'],
    ['D', 'Di'],
  ]);

  it('the organizer on top is skipped: the next player wins (in the list and at End)', () => {
    const t = table();
    expect(t[0].id).toBe('A');
    expect(overWinners(t).map((r) => r.id)).toEqual(['A']);
    expect(overWinners(t, 'A').map((r) => r.id)).toEqual([t[1].id]);
    const rows = overRowsOf(t, names, 'A');
    expect(rows.find((r) => r.key === 'A')).toMatchObject({ org: true });
    expect(rows.find((r) => r.key === 'A')?.top).toBeUndefined();
    expect(rows.find((r) => r.key === t[1].id)?.top).toBe(true);
    // Round 4: each winner also carries their own number (one decimal), the one players see; the pay is unchanged.
    expect(overAtEnd(700, t, names, 'A')!.winners).toEqual([{ id: t[1].id, name: names.get(t[1].id), cents: 700, avg: Math.round(avgOf(t[1]) * 10) / 10 }]);
  });

  it('the Finalize choice: any player (the whole amount), nobody (nothing), never the organizer (the computed winner instead)', () => {
    const t = table();
    expect(overAtEnd(700, t, names, 'A', 'D')).toMatchObject({ cents: 700, games: 2, winners: [{ id: 'D', name: 'Di', cents: 700 }] });
    expect(overAtEnd(700, t, names, 'A', 'none')).toBeNull();
    expect(overAtEnd(700, t, names, 'A', 'A')!.winners.map((w) => w.id)).toEqual([t[1].id]);
    expect(overAtEnd(0, t, names, 'A', 'D')).toBeNull();
  });

  it('the choice is stored with the award settings and kept by every other save', () => {
    const j = withOverPick(withOver(null, 700), 'D');
    expect(overPickOf(j)).toBe('D');
    expect(overSavedOf(j)).toBe(700);
    expect(overPickOf(withPicks(j, { first: 'A', second: 'B' }))).toBe('D');
    expect(overPickOf(withOverPick(j, null))).toBeNull();
  });

  it('a swap: games before it count for the player who left, games after it for the player who came in', () => {
    const swaps = [{ seat: 2, out: 'X', in: 'Y', at: '2026-11-13T01:00:00.000Z' }];
    expect(playedBy(2, ['Y', 'Z'], '2026-11-13T00:30:00.000Z', swaps)).toEqual(['X', 'Z']);
    expect(playedBy(2, ['Y', 'Z'], '2026-11-13T01:30:00.000Z', swaps)).toEqual(['Y', 'Z']);
    expect(playedBy(3, ['Y', 'Z'], '2026-11-13T00:30:00.000Z', swaps)).toEqual(['Y', 'Z']);
    // Two swaps on one team: X out for Y, then Y out for W.
    const two = [...swaps, { seat: 2, out: 'Y', in: 'W', at: '2026-11-13T02:00:00.000Z' }];
    expect(playedBy(2, ['W', 'Z'], '2026-11-13T00:30:00.000Z', two)).toEqual(['X', 'Z']);
    expect(playedBy(2, ['W', 'Z'], '2026-11-13T01:30:00.000Z', two)).toEqual(['Y', 'Z']);
    expect(playedBy(2, ['W', 'Z'], '2026-11-13T02:30:00.000Z', two)).toEqual(['W', 'Z']);
    expect(overSwapsOf(withPicks(withOverSwap(null, swaps[0]), { first: 'A' }))).toEqual(swaps);
  });

  it('a swap that lists the games already on a court or done: those count for the player who left, whenever the score came in', () => {
    const swaps = [{ seat: 2, out: 'X', in: 'Y', at: '2026-11-13T01:00:00.000Z', before: [3, 5] }];
    // Game 5 was being played at the swap; its score came in after it: still X's.
    expect(playedBy(2, ['Y', 'Z'], '2026-11-13T01:05:00.000Z', swaps, 5)).toEqual(['X', 'Z']);
    // Game 7 started after the swap: Y's.
    expect(playedBy(2, ['Y', 'Z'], '2026-11-13T01:30:00.000Z', swaps, 7)).toEqual(['Y', 'Z']);
  });
});
