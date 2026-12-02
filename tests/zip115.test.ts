import { describe, expect, it } from 'vitest';
import {
  asksTo,
  levelText,
  pairList,
  pairRowGold,
  pairRowWords,
  pairState,
  pairsLine,
  pairSums,
  type PartnerRow,
  rankWith,
  type RatedPlayer,
  teamsFromPairs,
  turnedDownOf,
} from '../shared/partner';
import { nextRepeatRound, partnerMinutes, partnerPlan, partnerSchedule, rematchNums, regularGamesOf, repeatCap, withRepeats } from '../shared/partnerSchedule';
import { doublesPlan, doublesStructure, nightPlan } from '../shared/tournamentPlan';
import { schedule } from '../shared/tournamentSchedule';

// Zip 115 (🎾115.partner): Pick your partner's rules on their own: who is paired, who asked whom, who is open; the organizer's ranking by team
// total; teams from approved pairs; and the night's spare time (semifinals, then repeat games between similar totals, then a best of 3 Final).

const row = (playerId: string, partnerId: string | null, at: string | null = null, extra: Partial<PartnerRow> = {}): PartnerRow => ({
  playerId,
  name: playerId[0].toUpperCase() + playerId.slice(1),
  status: 'in',
  level: 300,
  partnerId,
  partnerAt: at,
  teamName: null,
  pairOk: null,
  ...extra,
});

describe('pairState: pairs, asks and the open list', () => {
  it('two players who picked each other are a pair; one-way picks are asks; the rest are open', () => {
    const s = pairState([
      row('wren', 'parker', '2026-11-20T10:00:00Z'),
      row('parker', 'wren', '2026-11-20T11:00:00Z'),
      row('quinn', 'sage', '2026-11-21T10:00:00Z'),
      row('vic', null),
      row('zoe', null),
    ]);
    expect(s.pairs).toEqual([{ a: 'wren', b: 'parker', at: '2026-11-20T11:00:00Z', approved: false, teamName: null }]);
    expect(s.asks).toEqual([{ from: 'quinn', to: 'sage', at: '2026-11-21T10:00:00Z', approved: false }]);
    expect(s.open).toEqual(['vic', 'zoe']);
    expect(s.partnerOf.get('parker')).toBe('wren');
  });

  it('an ask to someone not on the list yet stands (their card asks them to sign up)', () => {
    const s = pairState([row('wren', 'quinn', '2026-11-20T10:00:00Z')]);
    expect(asksTo(s, 'quinn').map((x) => x.from)).toEqual(['wren']);
    expect(s.open).toEqual([]);
  });

  it('an ask to someone already in a pair does not stand: the asker is open again', () => {
    const s = pairState([row('wren', 'parker', 'a'), row('parker', 'wren', 'b'), row('quinn', 'parker', 'c')]);
    expect(s.asks).toEqual([]);
    expect(s.open).toEqual(['quinn']);
  });

  it('players off the list are never paired, asked or open', () => {
    const s = pairState([row('wren', 'parker', 'a'), row('parker', 'wren', 'b', { status: 'out' }), row('vic', null, null, { status: 'kept' })]);
    expect(s.pairs).toEqual([]);
    expect(s.asks.map((x) => x.to)).toEqual(['parker']);
    expect(s.open).toEqual([]);
  });

  it('a pair is approved only when both rows carry the organizer OK; the team name is either row', () => {
    const s = pairState([row('wren', 'parker', 'a', { pairOk: 'x', teamName: 'Net Ninjas' }), row('parker', 'wren', 'b', { pairOk: 'x' })]);
    expect(s.pairs[0]).toMatchObject({ approved: true, teamName: 'Net Ninjas' });
    const half = pairState([row('wren', 'parker', 'a', { pairOk: 'x' }), row('parker', 'wren', 'b')]);
    expect(half.pairs[0].approved).toBe(false);
  });

  it('asks to one player, newest first; a turned down ask reads back its marker', () => {
    const s = pairState([row('wren', 'quinn', '2026-11-20T10:00:00Z'), row('vic', 'quinn', '2026-11-22T10:00:00Z'), row('quinn', null)]);
    expect(asksTo(s, 'quinn').map((x) => x.from)).toEqual(['vic', 'wren']);
    expect(turnedDownOf('no:parker')).toBe('parker');
    expect(turnedDownOf('2026-11-20T10:00:00Z')).toBeNull();
    expect(turnedDownOf(null)).toBeNull();
  });
});

const rated = (list: [string, string, number | null, RatedPlayer['from'], boolean?][]): Map<string, RatedPlayer> =>
  new Map(list.map(([id, name, level, from, paid]) => [id, { id, name, level, from, ...(paid ? { paid: true } : {}) }]));

describe('the organizer Pairs list: ranked by team total, pending pairs included', () => {
  const rows: PartnerRow[] = [
    row('alex', 'reese', '1', { pairOk: 'x' }),
    row('reese', 'alex', '2'),
    row('vic', 'rowan', '3', { pairOk: 'x' }),
    row('rowan', 'vic', '4', { pairOk: 'x' }),
    row('zoe', 'christopher', '5', { pairOk: 'x' }),
    row('christopher', 'zoe', '6', { pairOk: 'x' }),
    row('quinn', 'sage', '7'),
    row('wren', null),
  ];
  const r = rated([
    ['alex', 'Alex', 350, 'now'],
    ['reese', 'Reese', 350, 'now'],
    ['vic', 'Vic', 350, 'now', true],
    ['rowan', 'Rowan', 310, 'now', true],
    ['zoe', 'Zoe', 340, 'now', true],
    ['christopher', 'Christopher Vanderberg', 320, 'now'],
    ['quinn', 'Quinn', 330, 'now'],
    ['sage', 'Sage', 300, 'last'],
    ['wren', 'Wren', 320, 'now'],
  ]);
  const list = pairList(pairState(rows), r);

  it('strongest total first, pending pairs ranked with the rest, then the players still looking', () => {
    expect(list.map((x) => x.key)).toEqual(['alex+reese', 'vic+rowan', 'zoe+christopher', 'quinn>sage', 'wren']);
    expect(list.map((x) => x.rank)).toEqual([1, 2, 3, 4, null]);
    expect(list.map(pairSums)).toEqual(['3.5 + 3.5 = 7.0', '3.5 + 3.1 = 6.6', '3.4 + 3.2 = 6.6', '3.3 + 3.0 = 6.3', '3.2 alone']);
  });

  it('the words and the ball: approved and both paid is Locked in (gold), approved is Approved (gold), the rest plain', () => {
    expect(list.map(pairRowWords)).toEqual(['Pending approval', 'Locked in', 'Approved', 'Sage not yet', 'Looking']);
    expect(list.map(pairRowGold)).toEqual([false, true, true, false, false]);
  });

  it('the Home button line counts pairs, the ones waiting (pending approval or not answered) and the players looking', () => {
    expect(pairsLine(pairState(rows))).toBe('3 pairs · 2 waiting · 1 looking');
    expect(pairsLine(pairState([]))).toBe('No pairs yet');
  });

  it('where a new pair would rank: the old pair leaves, the new one is placed by its total', () => {
    const where = rankWith(list, { key: 'quinn+wren', a: r.get('quinn')!, b: r.get('wren')! }, ['quinn', 'sage']);
    expect(where.map((x) => `${x.rank}:${x.key}`)).toEqual(['1:alex+reese', '2:vic+rowan', '3:zoe+christopher', '4:quinn+wren']);
    // Equal totals: the pair being looked at goes first.
    const tie = rankWith(list, { key: 'x', a: { id: 'p', name: 'P', level: 340, from: 'now' }, b: { id: 'q', name: 'Q', level: 320, from: 'now' } });
    expect(tie.findIndex((x) => x.key === 'x')).toBe(1);
  });

  it('a level shows with one decimal (or two when it has them)', () => {
    expect([300, 350, 660, 700, 325, 360].map(levelText)).toEqual(['3.0', '3.5', '6.6', '7.0', '3.25', '3.6']);
  });
});

describe('teams lock from approved pairs only', () => {
  const names = new Map([
    ['wren', 'Wren'],
    ['parker', 'Parker'],
    ['zoe', 'Zoe'],
    ['rowan', 'Rowan'],
    ['vic', 'Vic'],
    ['reese', 'Reese'],
    ['sage', 'Sage'],
  ]);
  const ok = (a: string, b: string) => [row(a, b, '1', { pairOk: 'x' }), row(b, a, '2', { pairOk: 'x' })];
  it('every locked in player in an approved pair: three teams', () => {
    const s = pairState([...ok('wren', 'parker'), ...ok('zoe', 'rowan'), ...ok('vic', 'reese')]);
    const res = teamsFromPairs(s, new Set(['wren', 'parker', 'zoe', 'rowan', 'vic', 'reese']), names);
    expect(res.ok && res.pairs.length).toBe(3);
  });
  it('says who is missing a partner, who has not paid, and which pair is not approved', () => {
    const s = pairState([...ok('wren', 'parker'), ...ok('zoe', 'rowan'), ...ok('vic', 'reese'), row('sage', null)]);
    expect(teamsFromPairs(s, new Set(['wren', 'parker', 'zoe', 'rowan', 'vic', 'reese', 'sage']), names)).toEqual({ ok: false, why: 'Sage has no partner yet.' });
    expect(teamsFromPairs(s, new Set(['wren', 'zoe', 'rowan', 'vic', 'reese']), names)).toEqual({ ok: false, why: 'Parker hasn’t paid.' });
    const pending = pairState([row('wren', 'parker', '1'), row('parker', 'wren', '2'), ...ok('zoe', 'rowan'), ...ok('vic', 'reese')]);
    expect(teamsFromPairs(pending, new Set(['wren', 'parker', 'zoe', 'rowan', 'vic', 'reese']), names)).toEqual({ ok: false, why: 'Wren + Parker is not approved yet.' });
  });
  it('needs 3 teams at least', () => {
    const s = pairState([...ok('wren', 'parker'), ...ok('zoe', 'rowan')]);
    expect(teamsFromPairs(s, new Set(['wren', 'parker', 'zoe', 'rowan']), names)).toEqual({ ok: false, why: 'Needs at least 3 teams. 2 are ready.' });
  });
});

describe('the spare time rule: semifinals, then repeat games, then a best of 3 Final', () => {
  it('no spare time: exactly the Locked doubles plan', () => {
    for (const [p, c, m] of [
      [8, 2, 120],
      [10, 2, 150],
      [16, 2, 150],
      [14, 2, 150],
      [8, 1, 150],
    ] as const) {
      const pp = partnerPlan(p, c, m);
      const ld = doublesPlan(p, c, m);
      expect(pp.repeats, `${p}/${c}/${m}`).toBe(0);
      expect([pp.gameTo, pp.rounds, pp.minutesUsed, pp.builtIn.semis, pp.builtIn.bestOf3]).toEqual([ld.gameTo, ld.rounds, ld.minutesUsed, ld.builtIn.semis, ld.builtIn.bestOf3]);
    }
  });

  it('6 players (3 teams), 2.5 hours: repeat games fill the time (Locked doubles would play Americano; nothing idle)', () => {
    // Zip 118 (16 minute rounds): every repeat (the cap, 3) fits; Zip 115 (20 minutes) had 2.
    const pp = partnerPlan(6, 2, 150);
    expect(pp.repeats).toBe(3);
    expect(pp.builtIn.bestOf3).toBe(false);
    expect(pp.minutesUsed).toBe(10 + 6 * 16 + 20);
    // 3 teams: one game at a time; 3 + 3 regular games and the Final.
    const games = partnerSchedule(3, 2, [700, 650, 600], pp);
    expect(games.map((g) => g.stage)).toEqual(['pool', 'pool', 'pool', 'pool', 'pool', 'pool', 'final']);
  });

  it('8 players (4 teams), 2.5 hours, 2 courts: the semifinals come first (as Locked doubles builds them in)', () => {
    const pp = partnerPlan(8, 2, 150);
    expect(pp.builtIn.semis).toBe(true);
    // Zip 118: with 16 minute rounds one repeat round fits after them too (Zip 115: none).
    expect(pp.repeats).toBe(1);
  });

  it('8 players, 3 hours: semifinals, then a repeat round, and no best of 3 while a repeat is still possible (Alex: the fallback)', () => {
    const pp = partnerPlan(8, 2, 180);
    // Zip 118: two repeat rounds (Zip 115: one).
    expect([pp.builtIn.semis, pp.repeats, pp.builtIn.bestOf3]).toEqual([true, 2, false]);
    expect(pp.minutesUsed).toBeLessThanOrEqual(180 - 20);
  });

  it('the best of 3 Final only once every repeat is in (the cap: every two teams meet twice); never over the budget', () => {
    for (const p of [6, 8, 10, 12, 14, 16])
      for (const c of [1, 2])
        for (const m of [90, 120, 150, 180, 210, 240]) {
          const pp = partnerPlan(p, c, m);
          const s = doublesStructure(p / 2, c);
          if (pp.builtIn.bestOf3) expect(pp.repeats, `${p}/${c}/${m}`).toBe(repeatCap(s));
          if (pp.fits) expect(pp.minutesUsed - 10, `${p}/${c}/${m}`).toBeLessThanOrEqual(m - 30);
          // One more repeat round never fits, or (Zip 118) it would leave a team 2 regular games behind (the plan takes every fair repeat that fits).
          if (pp.fits && pp.repeats < repeatCap(s)) {
            const over = partnerMinutes(s, pp.gameTo, pp.builtIn.semis, pp.repeats + 1, false) > m - 30;
            const counts = regularGamesOf(withRepeats(schedule(p / 2, c), p / 2, c, new Array(p / 2).fill(0), pp.repeats + 1), p / 2);
            expect(over || Math.max(...counts) - Math.min(...counts) > 1, `${p}/${c}/${m}`).toBe(true);
          }
        }
    const big = partnerPlan(6, 2, 240);
    expect([big.repeats, big.builtIn.bestOf3]).toEqual([3, true]);
    // Zip 118: 3 repeats (Zip 115: 2).
    expect([partnerPlan(12, 2, 180).repeats, partnerPlan(12, 2, 180).builtIn.bestOf3]).toEqual([3, false]);
  });

  it('every team gets the same number of regular games, give or take 1, at every size and length', () => {
    for (const p of [6, 8, 10, 12, 14, 16])
      for (const c of [1, 2])
        for (const m of [120, 150, 180, 210, 240]) {
          const pp = partnerPlan(p, c, m);
          const totals = Array.from({ length: p / 2 }, (_, i) => 720 - i * 17);
          const counts = regularGamesOf(partnerSchedule(p / 2, c, totals, pp), p / 2);
          // The pools of 4 and 3 (14 players) start one game apart (Locked doubles' own pools); repeats never make it worse.
          expect(Math.max(...counts) - Math.min(...counts), `${p}/${c}/${m}: ${counts}`).toBeLessThanOrEqual(1);
        }
  });

  it('nightPlan (Locked doubles, Americano) is untouched by Pick your partner', () => {
    expect(nightPlan(8, 2, 150, 'doubles')).toEqual(doublesPlan(8, 2, 150));
    expect(nightPlan(7, 2, 150, 'doubles').style).toBe('americano');
  });
});

describe('repeat pairing: similar team totals first', () => {
  it('4 teams: the first repeat round plays 1st v 2nd and 3rd v 4th by total, then the next closest', () => {
    const base = schedule(4, 2);
    const totals = [700, 690, 600, 590];
    const r1 = nextRepeatRound(base, 4, 2, totals);
    expect(r1.map((g) => [g.a, g.b])).toEqual([
      ['T1', 'T2'],
      ['T3', 'T4'],
    ]);
    const two = withRepeats(base, 4, 2, totals, 3);
    const extra = two
      .filter((g) => g.round > 3 && g.stage === 'pool')
      .map((g) => `${g.round}:${g.a}-${g.b}`)
      .sort();
    // Round 5: 1 v 3 and 2 v 4 (gaps 100 + 100) beat 1 v 4 and 2 v 3 (110 + 90 is the same sum, the seat order decides); round 6 the last pair.
    expect(extra).toEqual(['4:T1-T2', '4:T3-T4', '5:T1-T3', '5:T2-T4', '6:T1-T4', '6:T2-T3']);
  });

  it('similar totals are read from the totals, not the seats', () => {
    const r1 = nextRepeatRound(schedule(4, 2), 4, 2, [700, 600, 690, 590]);
    expect(r1.map((g) => [g.a, g.b]).sort()).toEqual([
      ['T1', 'T3'],
      ['T2', 'T4'],
    ]);
  });

  it('5 teams: the team with the most games sits; nobody sits twice before everyone sat', () => {
    const totals = [700, 680, 660, 640, 620];
    const games = withRepeats(schedule(5, 2), 5, 2, totals, 5);
    const counts = regularGamesOf(games, 5);
    expect(counts).toEqual([8, 8, 8, 8, 8]);
  });

  it('pools: repeats stay inside each pool (Pool A on Court 1, Pool B on Court 2)', () => {
    const totals = [700, 690, 680, 600, 590, 580];
    const games = withRepeats(schedule(6, 2), 6, 2, totals, 2);
    const extra = games.filter((g) => g.stage === 'pool' && g.round > 3);
    for (const g of extra) {
      const seats = [Number(g.a.slice(1)), Number(g.b.slice(1))];
      expect(seats.every((x) => (g.pool === 'A' ? x <= 3 : x > 3))).toBe(true);
      expect(g.court).toBe(g.pool === 'A' ? 1 : 2);
    }
  });

  it('the playoffs move on: their winner slots still name the semifinals', () => {
    const pp = partnerPlan(16, 2, 240);
    const games = partnerSchedule(8, 2, Array.from({ length: 8 }, (_, i) => 700 - i * 10), pp);
    const semis = games.filter((g) => g.stage === 'semi').map((g) => g.num);
    const fin = games.find((g) => g.stage === 'final')!;
    expect([fin.a, fin.b]).toEqual([`W${semis[0]}`, `W${semis[1]}`]);
    // Numbers are 1..n in play order.
    expect(games.map((g) => g.num)).toEqual(games.map((_, i) => i + 1));
  });

  it('Rematch: only regular games between teams that already met', () => {
    const totals = [700, 690, 600, 590];
    const games = withRepeats(schedule(4, 2), 4, 2, totals, 2);
    const re = rematchNums(games);
    expect([...re].sort((a, b) => a - b)).toEqual(games.filter((g) => g.stage === 'pool' && g.round > 3).map((g) => g.num));
    expect(rematchNums(schedule(5, 2)).size).toBe(0);
  });
});
