import { describe, expect, it } from 'vitest';
import {
  avgOf,
  avgWords,
  EXPECT_LIMIT,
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
// Zip 156 (🎾156.overach): 24 points per 1.0 of gap, the expected margin limited to 5 either way, the cap 8, the split 70/30. Every hand-checked
// number below was recomputed by hand for the new rules.

const lv = (o: Record<string, number | null>) => new Map(Object.entries(o));
const g = (a: [string, string], b: [string, string], scoreA: number, scoreB: number): OverGame => ({ a, b, scoreA, scoreB });

describe('the hand-checked cases', () => {
  it('a rating gap of 0.5 expects a margin of 5 (24 x 0.5 = 12, limited to 5)', () => {
    // 3.5 + 3.5 (team 3.5) vs 3.0 + 3.0 (team 3.0): expected margin limited to 5. Winning by exactly 5 is a surplus of 0.
    expect(surplus25(700, 600, 5)).toBe(0);
    // 25 x surplus: winning by 11-4 = 7 is 2 points above.
    expect(surplus25(700, 600, 7) / 25).toBe(2);
    // The other side: losing by 5 when 5 was expected is 0 too.
    expect(surplus25(600, 700, -5)).toBe(0);
  });

  it('inside the limit the expected margin is 24 per 1.0 (a gap of 0.2 expects 4.8)', () => {
    // 3.0 + 3.4 (640) vs 3.4 + 3.4 (680): gap 0.2, expected -4.8 (not limited). Winning by 0 is not possible, so lose by 4: surplus +0.8.
    expect(surplus25(640, 680, -4) / 25).toBeCloseTo(0.8, 10);
    expect(surplus25(680, 640, 4) / 25).toBeCloseTo(-0.8, 10);
  });

  it('3.0 + 3.5 beating 3.5 + 3.5 by 1: the lower rated partner gets 70%', () => {
    // Team ratings 3.25 vs 3.5: gap 0.25, the other team expected to win by 6, limited to 5. Won by 1: surplus 1 - (-5) = 6.
    const s = surplus25(300 + 350, 350 + 350, 1);
    expect(s / 25).toBe(6);
    const [low, high] = shares250(300, 350, s);
    expect(low / UNITS).toBeCloseTo(4.2, 10); // 70% of 6
    expect(high / UNITS).toBeCloseTo(1.8, 10); // 30% of 6
    const t = overTable([g(['A', 'B'], ['C', 'D'], 11, 10)], lv({ A: 300, B: 350, C: 350, D: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('A')).toBeCloseTo(4.2, 10);
    expect(by.get('B')).toBeCloseTo(1.8, 10);
    // The losers share -6 equally (both 3.5).
    expect(by.get('C')).toBeCloseTo(-3, 10);
    expect(by.get('D')).toBeCloseTo(-3, 10);
    expect(t[0].id).toBe('A');
  });

  it('a loss splits the same way (the lower rated partner takes 70% of the minus)', () => {
    // 3.0 + 3.5 (650) lose to 3.5 + 3.5 (700) by 9: expected -5, surplus -4. Lower: -2.8, higher: -1.2. The winners share +4: 2 each.
    const t = overTable([g(['A', 'B'], ['C', 'D'], 2, 11)], lv({ A: 300, B: 350, C: 350, D: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('A')).toBeCloseTo(-2.8, 10);
    expect(by.get('B')).toBeCloseTo(-1.2, 10);
    expect(by.get('C')).toBeCloseTo(2, 10);
  });
});

describe('the fixed numbers', () => {
  it('24 points per 1.0 of team rating gap, expected margin limited to 5, a cap of 8 (Zip 156; never re-fitted; the exact arithmetic needs a multiple of 8)', () => {
    expect(EXPECT_PER_LEVEL).toBe(24);
    expect(EXPECT_LIMIT).toBe(5);
    expect(SURPLUS_CAP).toBe(8);
    expect(EXPECT_PER_LEVEL % 8).toBe(0);
  });

  it('the split is 70/30 to the lower rated partner, 50/50 on equal ratings (7 and 3, 5 and 5 in 1/250 points)', () => {
    expect(shares250(300, 350, 1)).toEqual([7, 3]);
    expect(shares250(350, 300, 1)).toEqual([3, 7]);
    expect(shares250(320, 320, 1)).toEqual([5, 5]);
  });
});

describe('Zip 156: the limit on the expected margin', () => {
  it('(a) 3.0 + 3.5 against two 3.5s: gap 0.25, expected -6, limited to -5', () => {
    // 650 vs 700. Unlimited it would be 24 x 0.25 = 6. Losing by 5 is exactly as expected: surplus 0 (it would be +1 with the limit missing).
    expect(surplus25(650, 700, -5)).toBe(0);
    // Winning by 1: 1 - (-5) = 6 above expectations.
    expect(surplus25(650, 700, 1) / 25).toBe(6);
    // The other side (the two 3.5s) is expected to win by 5.
    expect(surplus25(700, 650, 5)).toBe(0);
  });

  it('(b) 2.5 + 3.5 against two 3.5s: gap 0.5, expected -12, limited to -5: the same as (a)', () => {
    expect(surplus25(600, 700, -5)).toBe(0);
    expect(surplus25(600, 700, 1) / 25).toBe(6);
    for (const m of [-11, -5, 0, 1, 7]) expect(surplus25(600, 700, m)).toBe(surplus25(650, 700, m));
    // A lone 2.5 with a 3.5 partner wins 11-6 against two 3.5s: margin 5, expected -5 (not -12), surplus 10, capped at 8.
    const t = overTable([g(['L', 'H1'], ['H2', 'H3'], 11, 6)], lv({ L: 250, H1: 350, H2: 350, H3: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('L')).toBeCloseTo(0.7 * 8, 10); // margin 5 + 5 = 10, capped at 8; 70% of 8
    expect(by.get('H1')).toBeCloseTo(0.3 * 8, 10);
    expect(by.get('H2')).toBeCloseTo(-4, 10);
  });

  it('(c) a night with 7 players at 3.5 and 3 at 3.0, a 3.0 team beating expectations', () => {
    const levels = lv({ H1: 350, H2: 350, H3: 350, H4: 350, H5: 350, H6: 350, H7: 350, L1: 300, L2: 300, L3: 300 });
    const games = [
      g(['L1', 'H1'], ['H2', 'H3'], 11, 6), // 650 vs 700: expected -5, margin +5, surplus 10 capped at 8. L1 70% = 5.6, H1 2.4; H2, H3 -4 each
      g(['L2', 'L3'], ['H4', 'H5'], 11, 9), // 600 vs 700: expected -5, margin +2, surplus 7 (equal partners): L2, L3 +3.5; H4, H5 -3.5
      g(['L1', 'H6'], ['L2', 'H7'], 8, 11), // 650 vs 650: expected 0, margin -3: L1 70% of -3 = -2.1, H6 -0.9; L2 +2.1, H7 +0.9
    ];
    const t = overTable(games, levels);
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('L1')).toBeCloseTo((5.6 - 2.1) / 2, 10); // 1.75
    expect(by.get('L2')).toBeCloseTo((3.5 + 2.1) / 2, 10); // 2.8
    expect(by.get('L3')).toBeCloseTo(3.5, 10);
    expect(by.get('H1')).toBeCloseTo(2.4, 10);
    expect(by.get('H2')).toBeCloseTo(-4, 10);
    expect(by.get('H6')).toBeCloseTo(-0.9, 10);
    expect(by.get('H7')).toBeCloseTo(0.9, 10);
    // The cap showed in game 1: the raw surplus was 10, the team got 8 (5.6 + 2.4).
    expect(t.slice(0, 4).map((r) => r.id)).toEqual(['L3', 'L2', 'H1', 'L1']);
    expect(overWinners(t).map((r) => r.id)).toEqual(['L3']);
  });

  it('(d) everyone the same level: expected 0, behavior unchanged (cap now 8)', () => {
    expect(surplus25(700, 700, 7) / 25).toBe(7);
    expect(surplus25(700, 700, -7) / 25).toBe(-7);
    expect(surplus25(700, 700, 11) / 25).toBe(8);
    const t = overTable([g(['A', 'B'], ['C', 'D'], 11, 4), g(['A', 'C'], ['B', 'D'], 11, 0)], lv({ A: 350, B: 350, C: 350, D: 350 }));
    const by = new Map(t.map((r) => [r.id, avgOf(r)]));
    expect(by.get('A')).toBeCloseTo((3.5 + 4) / 2, 10);
    expect(by.get('B')).toBeCloseTo((3.5 - 4) / 2, 10);
    expect(by.get('C')).toBeCloseTo((-3.5 + 4) / 2, 10);
    expect(by.get('D')).toBeCloseTo((-3.5 - 4) / 2, 10);
  });
});

describe('the cap', () => {
  it('caps a game at +8 / -8 points', () => {
    // Equal teams, 11-0: margin 11, expected 0, capped at 8.
    expect(surplus25(600, 600, 11) / 25).toBe(8);
    expect(surplus25(600, 600, -11) / 25).toBe(-8);
    const t = overTable([g(['A', 'B'], ['C', 'D'], 11, 0)], lv({ A: 300, B: 300, C: 300, D: 300 }));
    expect(t.map((r) => avgOf(r))).toEqual([4, 4, -4, -4]);
  });
});

describe('a fixed fake night', () => {
  // Six players, Americano style partners. Levels: Vic 3.0, Wren 3.0, Zoe 3.5, Sage 3.5, Parker 3.2, Quinn null (the median of the rated).
  const levels = lv({ Vic: 300, Wren: 300, Zoe: 350, Sage: 350, Parker: 320, Quinn: null });
  const games = [
    g(['Vic', 'Zoe'], ['Wren', 'Sage'], 11, 7), // 650 vs 650: expected 0, +4 / -4 (Vic 3.0 is the lower partner: 70%)
    g(['Vic', 'Wren'], ['Zoe', 'Sage'], 11, 9), // 600 vs 700: expected -5 (limited), Vic+Wren +7 / -7
    g(['Parker', 'Quinn'], ['Zoe', 'Vic'], 8, 11), // Quinn = median 320 (300,300,320,350,350): 640 vs 650: expected -1.2, -1.8 / +1.8
  ];
  const t = overTable(games, levels, ['Vic', 'Wren', 'Zoe', 'Sage', 'Parker', 'Quinn', 'Rowan']);

  it('averages over the games played, not the total; sit-outs add nothing', () => {
    const by = new Map(t.map((r) => [r.id, r]));
    // Vic: game 1 70% of +4 = 2.8 (3.0 with 3.5), game 2 +3.5 (equal), game 3 70% of 1.8 = 1.26. Average (2.8 + 3.5 + 1.26) / 3 = 2.52.
    expect(by.get('Vic')!.games).toBe(3);
    expect(avgOf(by.get('Vic')!)).toBeCloseTo((2.8 + 3.5 + 1.26) / 3, 10);
    // Wren: game 1 3.0 with 3.5 lost: -4 x 70% = -2.8; game 2 +3.5. Two games: (−2.8 + 3.5) / 2 = 0.35.
    expect(by.get('Wren')!.games).toBe(2);
    expect(avgOf(by.get('Wren')!)).toBeCloseTo(0.35, 10);
    // Quinn rated as the median 3.2, equal with Parker: -0.9 each (one game).
    expect(by.get('Quinn')!.level).toBe(320);
    expect(avgOf(by.get('Quinn')!)).toBeCloseTo(-0.9, 10);
    // Rowan sat out every game: listed last, no score.
    expect(t[t.length - 1].id).toBe('Rowan');
    expect(by.get('Rowan')!.games).toBe(0);
  });

  it('the winner is the best average', () => {
    expect(t[0].id).toBe('Vic');
    expect(overWinners(t).map((r) => r.id)).toEqual(['Vic']);
    expect(reasonWords(avgOf(t[0]))).toBe('Beat expectations by 2.5 points per game.');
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
    // A (3.0) + B (3.4) beat X+Y (3.2+3.2) 11-8: expected 0, +3: A (lower) 70% = 2.1, B 0.9.
    // C (3.4) + D (3.0) beat P+Q (3.2+3.2) 11-4: expected 0, +7: C (higher) 30% = 2.1, D 70% = 4.9. Both A and C: 2.1, both scored 11.
    const t = overTable(
      [g(['A', 'B'], ['X', 'Y'], 11, 8), g(['C', 'D'], ['P', 'Q'], 11, 4)],
      lv({ A: 300, B: 340, X: 320, Y: 320, C: 340, D: 300, P: 320, Q: 320 }),
    );
    const top = overWinners(t);
    // D (3.0, 70% of 7 = 4.9) wins outright here; check the A/C order below it instead.
    expect(top.map((r) => r.id)).toEqual(['D']);
    const a = t.findIndex((r) => r.id === 'A');
    const c = t.findIndex((r) => r.id === 'C');
    expect(avgOf(t[a])).toBeCloseTo(2.1, 10);
    expect(avgOf(t[c])).toBeCloseTo(2.1, 10);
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
