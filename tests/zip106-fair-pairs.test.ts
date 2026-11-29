// Zip 106 (🎾106.fair-pairs): FAIR AMERICANO PARTNERS. The night's seats come from the players' levels (shared/americanoSchedule.ts fairSeats):
// the saved pattern is the same, only who sits in which seat changes, so every rule of the night holds; the games get closer in strength; the
// answer never changes between reads; nobody rated behaves exactly as before; and once the night has started a level change never moves a team
// (server/americanoDay.ts freezeAmericanoNight writes the night's rows first). The bonus round is fair the same way.
import { describe, expect, it } from 'vitest';
import {
  americanoNight,
  bonusRound,
  endsFair,
  endsOf,
  encodeRound,
  fairEnd,
  forgetFairSeats,
  gameCost,
  fairSeats,
  levelsFor,
  onCourtFor,
  type PlayedGame,
  seatOrder,
  seatRounds,
  seatsOfNight,
  sitLimit,
  teamGaps,
} from '../shared/americanoSchedule';
import { americanoPlan } from '../shared/tournamentPlan';
import { playerPhone } from './harness';
import { adminTour, START_MS, teams, world, type World } from './zip58-world';
import { score } from './zip89-world';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
const LADDER = [360, 350, 340, 320, 300, 275, 250];
/** A mixed field: the seven levels in turn (2.5 to 3.6+). */
const mixed = (players: readonly string[]) => new Map(players.map((id, i) => [id, LADDER[(i * 3) % LADDER.length]]));

/** The new night is the old night with the players relabeled (the very same pattern): returns the relabeling, or fails. */
function sameShape(a: ReturnType<typeof americanoNight>, b: ReturnType<typeof americanoNight>) {
  expect(b.games.length).toBe(a.games.length);
  expect(b.rounds).toBe(a.rounds);
  const f = new Map<string, string>();
  const back = new Map<string, string>();
  const link = (x: string, y: string) => {
    expect(f.get(x) ?? y).toBe(y);
    expect(back.get(y) ?? x).toBe(x);
    f.set(x, y);
    back.set(y, x);
  };
  a.games.forEach((g, i) => {
    const h = b.games[i];
    expect([h.num, h.round, h.court, h.playTo]).toEqual([g.num, g.round, g.court, g.playTo]);
    [...g.a, ...g.b].forEach((x, k) => link(x, [...h.a, ...h.b][k]));
  });
  for (const [r, sit] of a.sits) for (const [k, x] of sit.entries()) link(x, b.sits.get(r)![k]);
  return f;
}

/** The rules, checked straight on a night (as tests/zip61 and zip80 do on the old seats); `lastLap`: the old night's Zip 92 answer. */
function checkRules(players: readonly string[], courts: number, night: ReturnType<typeof americanoNight>, lastLap: boolean) {
  const n = players.length;
  const onCourt = onCourtFor(n, courts);
  const sits = new Map(players.map((p) => [p, 0]));
  const run = new Map(players.map((p) => [p, 0]));
  const games = new Map(players.map((p) => [p, 0]));
  const partner = new Map(players.map((p) => [p, new Map<string, number>()]));
  const limit = sitLimit(n, onCourt);
  for (let r = 1; r <= night.rounds; r++) {
    const list = night.games.filter((g) => g.round === r);
    const on = list.flatMap((g) => [...g.a, ...g.b]);
    expect(on).toHaveLength(onCourt);
    expect(new Set([...on, ...(night.sits.get(r) ?? [])]).size).toBe(n);
    for (const s of night.sits.get(r) ?? []) {
      sits.set(s, sits.get(s)! + 1);
      run.set(s, run.get(s)! + 1);
      expect(run.get(s)!).toBeLessThanOrEqual(limit);
    }
    for (const x of on) (run.set(x, 0), games.set(x, games.get(x)! + 1));
    const sc = [...sits.values()];
    expect(Math.max(...sc) - Math.min(...sc)).toBeLessThanOrEqual(1);
    for (const g of list)
      for (const [x, y] of [g.a, g.b]) {
        const least = (p: string) => Math.min(...players.filter((o) => o !== p).map((o) => partner.get(p)!.get(o) ?? 0));
        expect(partner.get(x)!.get(y) ?? 0).toBeLessThanOrEqual(least(x));
        expect(partner.get(y)!.get(x) ?? 0).toBeLessThanOrEqual(least(y));
        partner.get(x)!.set(y, (partner.get(x)!.get(y) ?? 0) + 1);
        partner.get(y)!.set(x, (partner.get(y)!.get(x) ?? 0) + 1);
      }
  }
  const gc = [...games.values()];
  expect(Math.max(...gc) - Math.min(...gc)).toBeLessThanOrEqual(1);
  // Everyone plays in the night's last lap (Zip 92), wherever the old seats did (1 court with 13 or more is too tight for it: Zip 92's table).
  const index = new Map(players.map((p, i) => [p, i]));
  const asSeats = [...Array(night.rounds).keys()].map((i) => ({
    games: night.games.filter((g) => g.round === i + 1).map((g) => ({ court: g.court, a: g.a.map((x) => index.get(x)!) as [number, number], b: g.b.map((x) => index.get(x)!) as [number, number] })),
    sit: (night.sits.get(i + 1) ?? []).map((x) => index.get(x)!),
  }));
  expect(endsFair(n, onCourt, asSeats)).toBe(lastLap);
}
const lapOk = (players: readonly string[], courts: number, night: ReturnType<typeof americanoNight>) => {
  const index = new Map(players.map((p, i) => [p, i]));
  const asSeats = [...Array(night.rounds).keys()].map((i) => ({
    games: night.games.filter((g) => g.round === i + 1).map((g) => ({ court: g.court, a: g.a.map((x) => index.get(x)!) as [number, number], b: g.b.map((x) => index.get(x)!) as [number, number] })),
    sit: (night.sits.get(i + 1) ?? []).map((x) => index.get(x)!),
  }));
  return endsFair(players.length, onCourtFor(players.length, courts), asSeats);
};

describe('zip 106: fair seats (pure)', () => {
  it('the same players and levels give the same night on every read, whatever order the list comes in', () => {
    const p = ids(10);
    const lv = mixed(p);
    forgetFairSeats();
    const one = americanoNight(p, 2, 150, 'tour-a', lv);
    // Worked out again from nothing (not remembered), from a new map and from the list in another order: the same night.
    forgetFairSeats();
    expect(americanoNight(p, 2, 150, 'tour-a', new Map(lv))).toEqual(one);
    forgetFairSeats();
    expect(americanoNight([...p].reverse(), 2, 150, 'tour-a', new Map([...lv].reverse()))).toEqual(one);
    // And the fair seats really differ from the old ones on this field.
    expect(one).not.toEqual(americanoNight(p, 2, 150, 'tour-a'));
    // Another tournament: other seats (the key still decides between equally fair seatings).
    expect(fairSeats(p, 'tour-a', seatRounds(10, 8, 7), lv)).toEqual(fairSeats([...p].reverse(), 'tour-a', seatRounds(10, 8, 7), lv));
  });

  it('nobody rated (no levels, an empty map, or none of these players): exactly the old seats', () => {
    for (const n of [6, 9, 10, 16]) {
      const p = ids(n);
      const old = americanoNight(p, 2, 150, `k${n}`);
      expect(americanoNight(p, 2, 150, `k${n}`, null)).toEqual(old);
      expect(americanoNight(p, 2, 150, `k${n}`, new Map())).toEqual(old);
      expect(americanoNight(p, 2, 150, `k${n}`, new Map([['someone-else', 360]]))).toEqual(old);
      expect(fairSeats(p, `k${n}`, seatRounds(n, onCourtFor(n, 2), 6))).toEqual(seatOrder(p, `k${n}`));
    }
  });

  it('everyone on the same level: the old seats (no seating is fairer than another)', () => {
    for (let n = 6; n <= 16; n++)
      for (const courts of [1, 2]) {
        const p = ids(n);
        expect(americanoNight(p, courts, 150, `same${n}`, new Map(p.map((x) => [x, 320])))).toEqual(americanoNight(p, courts, 150, `same${n}`));
      }
  });

  it('a player with no level counts as the middle of the rated players (the median)', () => {
    const p = ids(5);
    expect(levelsFor(p, new Map([['p01', 250], ['p02', 300], ['p03', 360]]))).toEqual([250, 300, 360, 300, 300]);
    expect(levelsFor(p, new Map([['p01', 250], ['p02', 360]]))).toEqual([250, 360, 305, 305, 305]);
    // Two unrated players on a mixed field: the night is the night of that field with them at the median.
    const q = ids(10);
    const lv = mixed(q);
    const some = new Map(lv);
    some.delete('p03');
    some.delete('p07');
    const rated = [...some.values()].sort((a, b) => a - b);
    const mid = Math.round((rated[3] + rated[4]) / 2);
    expect(americanoNight(q, 2, 150, 'unrated', some)).toEqual(americanoNight(q, 2, 150, 'unrated', new Map([...some, ['p03', mid], ['p07', mid]])));
  });

  for (let n = 6; n <= 16; n++)
    for (const courts of [1, 2])
      for (const minutes of [120, 150, 180])
        it(`${n} players, ${courts} court${courts > 1 ? 's' : ''}, ${minutes / 60}h: mixed and same levels keep the pattern and every rule`, () => {
          const p = ids(n);
          const old = americanoNight(p, courts, minutes, `rules-${n}-${courts}-${minutes}`);
          for (const lv of [mixed(p), new Map(p.map((x) => [x, 300])), new Map(p.map((x, i) => [x, i < n / 2 ? 360 : 250]))]) {
            const fair = americanoNight(p, courts, minutes, `rules-${n}-${courts}-${minutes}`, lv);
            expect(fair.plan).toEqual(old.plan);
            sameShape(old, fair);
            checkRules(p, courts, fair, lapOk(p, courts, old));
          }
        });

  it('closer games than the old seats on mixed fields (several fields, several tournaments)', () => {
    const fields: number[][] = [
      [360, 350, 350, 340, 320, 320, 300, 300, 275, 250],
      [360, 350, 340, 320, 320, 300, 300, 275, 250],
      [360, 360, 350, 350, 340, 320, 320, 300, 300, 275, 275, 250],
      [360, 360, 350, 350, 340, 340, 320, 320, 300, 300, 275, 275, 250, 250],
      [360, 360, 360, 350, 350, 340, 340, 320, 320, 300, 300, 300, 275, 275, 250, 250],
      [360, 340, 320, 300, 275, 250],
      [360, 360, 360, 360, 250, 250, 250, 250],
    ];
    for (const lv of fields)
      for (const courts of [1, 2]) {
        const p = ids(lv.length);
        const levels = new Map(p.map((x, i) => [x, lv[i]]));
        let oldTotal = 0;
        let newTotal = 0;
        for (const key of ['t1', 't2', 't3', 't4']) {
          const o = teamGaps(americanoNight(p, courts, 150, key).games, levels);
          const f = teamGaps(americanoNight(p, courts, 150, key, levels).games, levels);
          // Never a bigger worst game than the old seats, and the games add up closer.
          expect(f.max, `${lv.length} ${courts} ${key}`).toBeLessThanOrEqual(o.max);
          oldTotal += o.total;
          newTotal += f.total;
        }
        expect(newTotal, `${lv.length} players, ${courts} courts`).toBeLessThan(oldTotal);
      }
  });

  it('the two strongest and the two weakest partner less often than with the old seats', () => {
    const p = ids(10);
    const lv = new Map(p.map((x, i) => [x, [360, 360, 340, 320, 320, 300, 300, 300, 275, 250][i]]));
    const together = (night: ReturnType<typeof americanoNight>, a: string, b: string) => night.games.filter((g) => [g.a, g.b].some((t) => t.includes(a) && t.includes(b))).length;
    let old = 0;
    let fair = 0;
    for (const key of ['s1', 's2', 's3', 's4', 's5', 's6']) {
      const o = americanoNight(p, 2, 150, key);
      const f = americanoNight(p, 2, 150, key, lv);
      old += together(o, 'p01', 'p02') + together(o, 'p09', 'p10');
      fair += together(f, 'p01', 'p02') + together(f, 'p09', 'p10');
    }
    expect(fair).toBeLessThanOrEqual(old);
    expect(fair).toBe(0);
  });

  it('a seating is quick to work out (16 players, 2 courts, 3 hours, cold)', () => {
    const p = ids(16);
    const lv = mixed(p);
    const t0 = performance.now();
    americanoNight(p, 2, 180, `speed-${Math.random()}`, lv);
    expect(performance.now() - t0).toBeLessThan(60);
  });
});

describe('zip 106: the bonus round, fair the same way (pure)', () => {
  const played = (night: ReturnType<typeof americanoNight>): PlayedGame[] => night.games.map((g) => ({ round: g.round, court: g.court, a: g.a, b: g.b, skipped: false }));
  const partnerRepeats = (list: PlayedGame[], round: { a: [string, string]; b: [string, string] }[]) =>
    round.flatMap((g) => [g.a, g.b]).filter(([x, y]) => list.some((h) => [h.a, h.b].some((t) => t.includes(x) && t.includes(y)))).length;

  it('nobody rated, or everyone on the same level: exactly the round it was before', () => {
    const p = ids(10);
    const night = played(americanoNight(p, 2, 150, 'b0'));
    expect(bonusRound(night, p, new Set(), 2, 'b0', null)).toEqual(bonusRound(night, p, new Set(), 2, 'b0'));
    expect(bonusRound(night, p, new Set(), 2, 'b0', new Map())).toEqual(bonusRound(night, p, new Set(), 2, 'b0'));
    expect(bonusRound(night, p, new Set(), 2, 'b0', new Map(p.map((x) => [x, 320])))).toEqual(bonusRound(night, p, new Set(), 2, 'b0'));
  });

  it('a night in the pattern\'s own order: the bonus round sits exactly who the pattern\'s next round sits (its seats read back)', () => {
    let checked = 0;
    for (const n of [8, 9, 10, 11, 12, 13, 14, 15, 16])
      for (const courts of [1, 2]) {
        const p = ids(n);
        const lv = mixed(p);
        const onCourt = onCourtFor(n, courts);
        const rounds = americanoPlan(n, courts, 150).rounds;
        const plain = seatRounds(n, onCourt, rounds);
        if (fairEnd(n, onCourt, plain).map(encodeRound).join() !== plain.map(encodeRound).join()) continue;
        const night = americanoNight(p, courts, 150, `next-${n}-${courts}`, lv);
        const seats = seatsOfNight(plain, played(night), p);
        expect(seats, `${n} ${courts}`).not.toBeNull();
        const next = seatRounds(n, onCourt, rounds + 1)[rounds];
        const sit = new Set(next.sit.map((x) => seats![x]));
        const fair = bonusRound(played(night), p, new Set(), courts, `next-${n}-${courts}`, lv)!;
        const on = new Set(fair.flatMap((g) => [...g.a, ...g.b]));
        expect(p.filter((x) => !on.has(x)).sort(), `${n} ${courts}`).toEqual([...sit].sort());
        checked++;
      }
    expect(checked).toBeGreaterThan(4);
  });

  /** Every way to split 4 or 8 players into games of two pairs. */
  const splits = (on: string[]): [string, string][][] => {
    const four = (q: string[]): [string, string][][] => [
      [[q[0], q[1]], [q[2], q[3]]],
      [[q[0], q[2]], [q[1], q[3]]],
      [[q[0], q[3]], [q[1], q[2]]],
    ];
    if (on.length === 4) return four(on);
    const out: [string, string][][] = [];
    const rest = on.slice(1);
    for (let i = 0; i < 7; i++)
      for (let j = i + 1; j < 7; j++)
        for (let k = j + 1; k < 7; k++) {
          const g1 = [on[0], rest[i], rest[j], rest[k]];
          const g2 = rest.filter((_, x) => x !== i && x !== j && x !== k);
          for (const x of four(g1)) for (const y of four(g2)) out.push([...x, ...y]);
        }
    return out;
  };

  for (const n of [8, 9, 10, 11, 12, 13, 14, 16])
    for (const courts of [1, 2])
      it(`${n} players, ${courts} court${courts > 1 ? 's' : ''}: sit-outs by the rules; of every split, the fewest partner repeats, then the closest teams`, () => {
        const p = ids(n);
        const lv = mixed(p);
        const onCourt = onCourtFor(n, courts);
        const night = americanoNight(p, courts, 150, `bonus-${n}-${courts}`, lv);
        let list = played(night);
        const all = levelsFor(p, lv)!;
        const ends = endsOf(all);
        const at = new Map(p.map((x, i) => [x, i]));
        const cost = (pairs: [string, string][]) => {
          let c = 0;
          for (let g = 0; g < pairs.length; g += 2) c += gameCost(pairs[g].map((x) => at.get(x)!) as [number, number], pairs[g + 1].map((x) => at.get(x)!) as [number, number], all, ends);
          return c;
        };
        // Three bonus rounds in a row, each on the night as played so far.
        for (let k = 0; k < 3; k++) {
          const fair = bonusRound(list, p, new Set(), courts, `bonus-${n}-${courts}`, lv)!;
          expect(fair).toHaveLength(onCourt / 4);
          const on = fair.flatMap((g) => [...g.a, ...g.b]);
          expect(new Set(on).size).toBe(onCourt);
          const mine = fair.flatMap((g) => [g.a, g.b]);
          const best = splits(on).reduce(
            (m, sp) => {
              const r = partnerRepeats(list, sp.reduce((acc, _, i) => (i % 2 ? acc : [...acc, { a: sp[i], b: sp[i + 1] }]), [] as { a: [string, string]; b: [string, string] }[]));
              return r < m.r ? { r, c: cost(sp) } : r === m.r ? { r, c: Math.min(m.c, cost(sp)) } : m;
            },
            { r: Infinity, c: Infinity },
          );
          expect(partnerRepeats(list, fair)).toBe(best.r);
          expect(cost(mine)).toBe(best.c);
          // Never more partner repeats than the round the rules alone would pick.
          expect(partnerRepeats(list, fair)).toBeLessThanOrEqual(partnerRepeats(list, bonusRound(list, p, new Set(), courts, `bonus-${n}-${courts}`)!));
          const r = Math.max(...list.map((g) => g.round)) + 1;
          list = [...list, ...fair.map((g) => ({ round: r, court: g.court, a: g.a, b: g.b, skipped: false }))];
        }
        // Sit-outs stay even after every bonus round.
        const R = Math.max(...list.map((g) => g.round));
        const sits = p.map((x) => [...Array(R).keys()].filter((i) => !list.some((g) => g.round === i + 1 && [...g.a, ...g.b].includes(x))).length);
        expect(Math.max(...sits) - Math.min(...sits)).toBeLessThanOrEqual(1);
      });

  it('someone left: a fair round of the players still in (never the one who left)', () => {
    const p = ids(10);
    const lv = mixed(p);
    const list = played(americanoNight(p, 2, 150, 'gone', lv));
    const next = bonusRound(list, p, new Set(['p01']), 2, 'gone', lv)!;
    const on = next.flatMap((g) => [...g.a, ...g.b]);
    expect(on).not.toContain('p01');
    expect(new Set(on).size).toBe(8);
    expect(bonusRound(list, p, new Set(p.slice(0, 7)), 2, 'gone', lv)).toBeNull();
  });

  it('the seats are read back from the stored games (any levels then), so a level changed since never breaks the pattern', () => {
    // A size whose night is the pattern in its own order (Zip 92's fairEnd did not swap rounds; which sizes depends on the round count, so on
    // the pace table: Zip 105 changed it), so its seats must read back. A night fairEnd reordered gets the least-sat sitters instead, as before.
    const pick = [10, 12, 9, 11, 8, 13, 14]
      .flatMap((n) => [150, 120, 180].map((minutes) => ({ n, minutes })))
      .find(({ n, minutes }) => {
        const head = seatRounds(n, onCourtFor(n, 2), americanoPlan(n, 2, minutes).rounds);
        return fairEnd(n, onCourtFor(n, 2), head).map(encodeRound).join() === head.map(encodeRound).join();
      });
    expect(pick).toBeDefined();
    if (!pick) return;
    const p = ids(pick.n);
    const onCourt = onCourtFor(pick.n, 2);
    const night = americanoNight(p, 2, pick.minutes, 'readback', mixed(p));
    const head = seatRounds(pick.n, onCourt, americanoPlan(pick.n, 2, pick.minutes).rounds);
    const seats = seatsOfNight(head, played(night), p);
    expect(seats).not.toBeNull();
    {
      if (!seats) return;
      // The seats rebuild the stored night exactly (sides and pair orders aside).
      const text = (a: readonly string[], b: readonly string[]) => [[...a].sort().join('+'), [...b].sort().join('+')].sort().join('|');
      head.forEach((r, i) => {
        const built = r.games.map((g) => text([seats[g.a[0]], seats[g.a[1]]], [seats[g.b[0]], seats[g.b[1]]])).sort();
        const stored = night.games.filter((g) => g.round === i + 1).map((g) => text(g.a, g.b)).sort();
        expect(built).toEqual(stored);
      });
    }
    // A night that is not the pattern (rounds swapped) is not read back.
    const swapped = played(night).map((g) => ({ ...g, round: g.round === 1 ? 2 : g.round === 2 ? 1 : g.round }));
    const a = night.games.filter((g) => g.round === 1).map((g) => [...g.a, ...g.b].sort().join()).sort();
    const b = night.games.filter((g) => g.round === 2).map((g) => [...g.a, ...g.b].sort().join()).sort();
    if (a.join() !== b.join()) expect(seatsOfNight(head, swapped, p)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// On the real server
// ---------------------------------------------------------------------------------------------------------------------

const teamsOf = (games: any[]) => games.map((g) => ({ num: g.num, round: g.round, a: [...g.a.ids].sort(), b: [...g.b.ids].sort() }));
async function nightGames(ctx: World) {
  const t = await adminTour(ctx);
  return t.rounds.games as any[];
}
/** The levels on the organizer's list (the level that counts). */
async function listLevels(ctx: World): Promise<Map<string, number>> {
  const t = await adminTour(ctx);
  return new Map((t.signups as any[]).map((s) => [s.playerId, s.level]));
}

describe('zip 106: an Americano night on the real server', () => {
  it('before the start the rounds follow the list (the pure function with its levels); a level change then gives the fair rounds for the new levels', async () => {
    const ctx = await world(10, { format: 'americano' });
    const games = await nightGames(ctx);
    const locked = [...new Set(games.flatMap((g) => [...g.a.ids, ...g.b.ids]))];
    forgetFairSeats();
    const expected = americanoNight(locked, 2, 150, ctx.tid, await listLevels(ctx));
    expect(teamsOf(games)).toEqual(teamsOf(expected.games.map((g) => ({ ...g, a: { ids: g.a }, b: { ids: g.b } }))));
    // Players never see a level: no level anywhere in a player's answer.
    const phone = await playerPhone(ctx, 'Casey');
    const mine = (await phone.call('GET', '/api/group')).data.tournament;
    // Only their own pick (Sign up's), never anyone else's level, and none in the night's rounds.
    expect(JSON.stringify(mine.day)).not.toMatch(/level|approved/);
    expect(JSON.stringify(mine).match(/"level"/g)).toHaveLength(1);
    expect(mine.me.level).toBeDefined();
    // Before the start a level change is allowed to change the plan (nothing has been shown to players yet).
    const r = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/level`, { playerId: ctx.byName.Blair, level: 250 });
    expect(r.status, r.text).toBe(200);
    forgetFairSeats();
    const after = americanoNight(locked, 2, 150, ctx.tid, await listLevels(ctx));
    expect(teamsOf(await nightGames(ctx))).toEqual(teamsOf(after.games.map((g) => ({ ...g, a: { ids: g.a }, b: { ids: g.b } }))));
  });

  it('THE NIGHT DOES NOT SHUFFLE: after the start (no score yet) a level change, a refresh and later scores never move a team', async () => {
    const ctx = await world(10, { format: 'americano' });
    ctx.app.now = START_MS + 60_000;
    const before = teamsOf(await nightGames(ctx));
    const levelsBefore = await listLevels(ctx);
    // The organizer changes two levels mid-night: the strongest to the bottom, the weakest to the top.
    const strongest = [...levelsBefore].sort((x, y) => y[1] - x[1])[0][0];
    const weakest = [...levelsBefore].sort((x, y) => x[1] - y[1])[0][0];
    for (const [id, level] of [
      [strongest, 250],
      [weakest, 360],
    ] as const) {
      const r = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/level`, { playerId: id, level });
      expect(r.status, r.text).toBe(200);
    }
    // The levels did change (the fair seats for the new levels would be different), the night did not.
    const locked = [...new Set(before.flatMap((g) => [...g.a, ...g.b]))];
    forgetFairSeats();
    const wouldBe = teamsOf(americanoNight(locked, 2, 150, ctx.tid, await listLevels(ctx)).games.map((g) => ({ ...g, a: { ids: g.a }, b: { ids: g.b } })));
    expect(wouldBe).not.toEqual(before);
    expect(teamsOf(await nightGames(ctx))).toEqual(before);
    // A refresh a minute later, a player's phone, and a score: still the same teams.
    ctx.app.now += 60_000;
    expect(teamsOf(await nightGames(ctx))).toEqual(before);
    const first = (await nightGames(ctx)).find((g) => g.round === 1)!;
    const who = Object.entries(ctx.byName).find(([, id]) => id === first.a.ids[0])![0];
    const mine = (await (await playerPhone(ctx, who)).call('GET', '/api/group')).data.tournament.day.rounds.find((x: any) => x.num === first.num);
    expect(mine).toBeTruthy();
    const s = await score(ctx, who, first.num, 11, 7);
    expect(s.status, s.text).toBe(200);
    expect(teamsOf(await nightGames(ctx))).toEqual(before);
    // One more level change after a score: nothing moves either.
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/level`, { playerId: strongest, level: 360 })).status).toBe(200);
    expect(teamsOf(await nightGames(ctx))).toEqual(before);
  });

  it('Start now counts as the start: a level change after it keeps the teams', async () => {
    const ctx = await world(10, { format: 'americano' });
    ctx.app.now = START_MS - 9 * 3_600_000;
    expect((await teams(ctx, { action: 'courts', numbers: [1, 2] })).status).toBe(200);
    expect((await adminTour(ctx)).startNow).toBe(true);
    const sn = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, { action: 'start' });
    expect(sn.status, sn.text).toBe(200);
    const before = teamsOf(await nightGames(ctx));
    for (const id of [...new Set(before.flatMap((g) => [...g.a, ...g.b]))].slice(0, 3)) expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/level`, { playerId: id, level: 250 })).status).toBe(200);
    expect(teamsOf(await nightGames(ctx))).toEqual(before);
  });
});
