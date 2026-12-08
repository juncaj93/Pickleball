// Zip 61 (🎾61.americano): THE AMERICANO SCHEDULE. Every round you get a new partner, everyone plays for their own points, nobody has a fixed team.
// A pure function of the player list, the court count and the court time (shared/tournamentPlan.ts americanoPlan gives the rounds and the game
// length, the game plan table), so tests/zip61-americano.test.ts checks it for every size 6 to 16 and every row of the table.
//
// The rules (the brief, part 1):
//   - every round, everyone plays on a court or sits; players on court = 4 x the smaller of (courts, players / 4)
//   - nobody sits twice before everyone has sat once (sit-outs differ by at most 1, at every round)
//   - partners do not repeat until every possible partner has been used (and later: nobody partners someone a 3rd time before every partner twice)
//   - opponents are spread as evenly as possible
//   - courts rotate so nobody is stuck on one court
//
// How: the pattern for a size is worked out over seat numbers 0..n-1 (who sits, who partners whom, which court), and then the night's players
// are put in the seats. Finding a good pattern takes a search (many tries, keep the best), which is too slow to run on every screen refresh, so
// the patterns for 6 to 16 players, 1 and 2 courts, up to 16 rounds are worked out once by scripts/americano-patterns.ts and saved in
// shared/americanoPatterns.ts. A night longer than that (more than 16 rounds) carries on from the saved pattern with the same rules, one round
// at a time (`extendRounds`). The tests check the saved patterns against the rules, so a hand edit that breaks one fails them.
import { americanoPlan, type GameTo, type NightPlan } from './tournamentPlan';
import { AMERICANO_PATTERNS } from './americanoPatterns';

/** One game of a pattern: two pairs of seats, and the court (1 or 2). */
export interface SeatGame {
  court: 1 | 2;
  a: [number, number];
  b: [number, number];
}
/** One round of a pattern: its games and who sits. */
export interface SeatRound {
  games: SeatGame[];
  sit: number[];
}

/** The rounds a saved pattern holds (a longer night carries on with extendRounds). */
export const PATTERN_ROUNDS = 16;

/** Players on court each round (the table's rule): 4 x the smaller of (courts, players / 4). */
export const onCourtFor = (players: number, courts: number): number => 4 * Math.max(1, Math.min(courts >= 2 ? 2 : 1, Math.floor(players / 4)));

/**
 * Zip 80: the most rounds in a row anyone may sit (the saved patterns hold it at every length, tests/zip80-sits.test.ts checks it). 2 wherever
 * it can be done: 2 courts, and 1 court up to 10 players. On 1 court only 4 play a round, so with 12 or more someone must sit 3 in a row unless
 * the same three foursomes play all night, and with 13 or more it cannot be done at all; there it is the least the mix allows: 3 for 11 to 13
 * (11 could sit only 2, but then 11 pairs meet as opponents twice in 11 rounds instead of 5; at 3 nobody meets anyone twice), 4 for 14 to 16
 * (at 3 some opponents meet twice from round 7; at 4 nobody does in 16 rounds).
 */
export const sitLimit = (players: number, onCourt: number): number => (onCourt >= 8 || players <= 10 ? 2 : players <= 13 ? 3 : 4);

/** A small seeded random number source (mulberry32), so the search is the same every time it runs. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The counts the rules are checked on, as a pattern grows. */
export interface Tally {
  n: number;
  sits: number[];
  partner: number[][];
  opp: number[][];
  court: number[][];
}
export function emptyTally(n: number): Tally {
  const grid = () => Array.from({ length: n }, () => new Array<number>(n).fill(0));
  return { n, sits: new Array<number>(n).fill(0), partner: grid(), opp: grid(), court: Array.from({ length: n }, () => [0, 0]) };
}
export function addRound(t: Tally, r: SeatRound): void {
  for (const s of r.sit) t.sits[s]++;
  for (const g of r.games) {
    for (const [x, y] of [g.a, g.b]) {
      t.partner[x][y]++;
      t.partner[y][x]++;
    }
    for (const x of g.a)
      for (const y of g.b) {
        t.opp[x][y]++;
        t.opp[y][x]++;
      }
    for (const x of [...g.a, ...g.b]) t.court[x][g.court - 1]++;
  }
}
export function tallyOf(n: number, rounds: readonly SeatRound[]): Tally {
  const t = emptyTally(n);
  for (const r of rounds) addRound(t, r);
  return t;
}

/** The fewest times this seat has partnered anyone. */
const minPartner = (t: Tally, x: number): number => {
  let m = Infinity;
  for (let y = 0; y < t.n; y++) if (y !== x && t.partner[x][y] < m) m = t.partner[x][y];
  return m;
};

/** Every way to put 4 players into two pairs, and 8 players into two games of two pairs (each game once). */
function splitsOf(p: readonly number[]): [number, number][][] {
  // [pair1, pair2] for 4; [pair1, pair2, pair3, pair4] for 8 (game 1 is pairs 1 and 2, game 2 is pairs 3 and 4).
  const four = (q: readonly number[]): [number, number][][] => [
    [
      [q[0], q[1]],
      [q[2], q[3]],
    ],
    [
      [q[0], q[2]],
      [q[1], q[3]],
    ],
    [
      [q[0], q[3]],
      [q[1], q[2]],
    ],
  ];
  if (p.length === 4) return four(p);
  const out: [number, number][][] = [];
  const rest = p.slice(1);
  for (let i = 0; i < rest.length; i++)
    for (let j = i + 1; j < rest.length; j++)
      for (let k = j + 1; k < rest.length; k++) {
        const g1 = [p[0], rest[i], rest[j], rest[k]];
        const g2 = rest.filter((_, x) => x !== i && x !== j && x !== k);
        for (const s1 of four(g1)) for (const s2 of four(g2)) out.push([...s1, ...s2]);
      }
  return out;
}

/**
 * What a round costs against the counts so far (lower is better): a partner repeat while a partner is still unused is by far the worst; then
 * repeats at all; then opponents met again (squared, so the spread stays even).
 */
function roundCost(t: Tally, pairs: [number, number][]): number {
  return partnerCost(t, pairs) + oppCost(t, pairs);
}
/** The partner part of roundCost (Zip 106: the bonus round ranks splits by it first, so partners repeat as little as possible). */
function partnerCost(t: Tally, pairs: [number, number][]): number {
  let c = 0;
  for (const [x, y] of pairs) {
    const k = t.partner[x][y];
    if (k > minPartner(t, x) || k > minPartner(t, y)) c += 1_000_000;
    c += 1000 * k * k;
  }
  return c;
}
/** The opponents part of roundCost. */
function oppCost(t: Tally, pairs: [number, number][]): number {
  let c = 0;
  for (let g = 0; g < pairs.length; g += 2)
    for (const x of pairs[g])
      for (const y of pairs[g + 1]) {
        const k = t.opp[x][y];
        c += 10 * (k + 1) * (k + 1);
      }
  return c;
}

/** Who sits this round: the seats that have sat least (so nobody sits twice before everyone sat once), ties at random. */
function pickSitters(t: Tally, count: number, rnd: () => number): number[] {
  if (count <= 0) return [];
  const order = [...Array(t.n).keys()].map((s) => ({ s, k: t.sits[s], r: rnd() })).sort((a, b) => a.k - b.k || a.r - b.r);
  return order.slice(0, count).map((x) => x.s);
}

type Duo = [[number, number], [number, number]];

/** How uneven each player's court 1 and court 2 games get with `one` on court 1 and `two` on court 2 (squared, summed). */
function courtSpread(t: Tally, one: Duo, two: Duo): number {
  let c = 0;
  for (const x of [...one[0], ...one[1]]) c += (t.court[x][0] + 1 - t.court[x][1]) ** 2;
  for (const x of [...two[0], ...two[1]]) c += (t.court[x][0] - t.court[x][1] - 1) ** 2;
  return c;
}

/** Which game goes on court 1: the way that keeps each player's court 1 and court 2 games closest to even (so everyone moves between them). */
function placeCourts(t: Tally, games: Duo[]): { games: SeatGame[]; cost: number } {
  if (games.length === 1) return { games: [{ court: 1, a: games[0][0], b: games[0][1] }], cost: 0 };
  const keep = courtSpread(t, games[0], games[1]);
  const flip = courtSpread(t, games[1], games[0]);
  const [x, y] = keep <= flip ? [games[0], games[1]] : [games[1], games[0]];
  return {
    games: [
      { court: 1, a: x[0], b: x[1] },
      { court: 2, a: y[0], b: y[1] },
    ],
    cost: Math.min(keep, flip),
  };
}

/**
 * One more round with the rules, against the counts so far (`tally` is updated). The best split, ties at random. Zip 80: `sitters` gives who
 * sits (scripts/americano-patterns-lib.ts picks them with the sit-in-a-row rule); without it, the least-sat seats at random, as before.
 */
export function nextRound(t: Tally, onCourt: number, rnd: () => number, courtWeight = 2, sitters?: readonly number[]): SeatRound {
  const sit = sitters ? [...sitters] : pickSitters(t, t.n - onCourt, rnd);
  const sitting = new Set(sit);
  const playing = [...Array(t.n).keys()].filter((s) => !sitting.has(s));
  let best: SeatGame[] | null = null;
  let bestCost = Infinity;
  for (const split of splitsOf(playing)) {
    const games: Duo[] = [];
    for (let g = 0; g < split.length; g += 2) games.push([split[g], split[g + 1]]);
    const placed = placeCourts(t, games);
    const c = roundCost(t, split) + courtWeight * placed.cost + rnd();
    if (c < bestCost) {
      bestCost = c;
      best = placed.games;
    }
  }
  const round: SeatRound = { games: best!, sit: sit.sort((a, b) => a - b) };
  addRound(t, round);
  return round;
}

/** The fewest and most times any two players met as opponents, and the most uneven court split of any player (2 court nights). */
export function spreadOf(t: Tally): { oppMin: number; oppMax: number; courts: number } {
  let oppMin = Infinity;
  let oppMax = 0;
  let courts = 0;
  for (let x = 0; x < t.n; x++) {
    for (let y = 0; y < t.n; y++) if (x !== y) (oppMin = Math.min(oppMin, t.opp[x][y])), (oppMax = Math.max(oppMax, t.opp[x][y]));
    courts = Math.max(courts, Math.abs(t.court[x][0] - t.court[x][1]));
  }
  return { oppMin, oppMax, courts };
}

/**
 * How good a whole pattern is (lower is better), over every length a night can cut it to (a night uses its first rounds): a partner repeat while
 * a partner is unused counts most; then the gap between the most and fewest times two players meet as opponents; then uneven courts; then
 * the opponents' repeats themselves.
 */
export function patternCost(n: number, rounds: readonly SeatRound[]): number {
  const t = emptyTally(n);
  let total = 0;
  rounds.forEach((r, i) => {
    for (const g of r.games) {
      for (const [x, y] of [g.a, g.b]) {
        const k = t.partner[x][y];
        if (k > minPartner(t, x) || k > minPartner(t, y)) total += 1_000_000;
      }
    }
    addRound(t, r);
    // Lengths a real night uses weigh most (4 to 10 rounds).
    const w = i + 1 >= 4 && i + 1 <= 10 ? 10 : 1;
    const s = spreadOf(t);
    total += w * (100 * (s.oppMax - s.oppMin) + 30 * Math.max(0, s.courts - 1));
  });
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) total += t.opp[x][y] ** 2;
  return total;
}

/** Swap the two courts of a round (the same games, the other way round). */
const flipped = (r: SeatRound): SeatRound => (r.games.length === 2 ? { ...r, games: r.games.map((g) => ({ ...g, court: (3 - g.court) as 1 | 2 })) } : r);

/** Courts, once the games are set: flip whole rounds while that makes the courts more even (the games and who sits never change). */
export function balanceCourts(n: number, rounds: SeatRound[]): SeatRound[] {
  if (!rounds.some((r) => r.games.length === 2)) return rounds;
  let list = rounds;
  let cost = patternCost(n, list);
  for (let pass = 0; pass < 6; pass++) {
    let better = false;
    for (let i = 0; i < list.length; i++) {
      const next = list.map((r, k) => (k === i ? flipped(r) : r));
      const c = patternCost(n, next);
      if (c < cost) {
        list = next;
        cost = c;
        better = true;
      }
    }
    if (!better) break;
  }
  return list;
}

/**
 * 8 players on 2 courts (everyone plays every round): a whole night with every partner exactly once in 7 rounds and every opponent exactly twice
 * (a "whist" night), found by trying the rounds in turn and stepping back when one cannot go on. Then the 7 rounds are put in the order, and
 * each round's courts the way round, that keeps everyone's court 1 and court 2 games closest to even at every round (the order of the rounds
 * changes nothing about partners or opponents over the whole night). Null when it is not found in time.
 */
export function perfectEight(rnd: () => number): SeatRound[] | null {
  const partner = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const opp = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const all = splitsOf([0, 1, 2, 3, 4, 5, 6, 7]);
  const out: [number, number][][] = [];
  let steps = 0;
  const mark = (sp: [number, number][], d: number) => {
    for (const [x, y] of sp) (partner[x][y] += d), (partner[y][x] += d);
    for (const g of [0, 2]) for (const x of sp[g]) for (const y of sp[g + 1]) (opp[x][y] += d), (opp[y][x] += d);
  };
  const go = (): boolean => {
    if (out.length === 7) return true;
    if (++steps > 50000) return false;
    const options = all.filter((sp) => sp.every(([x, y]) => partner[x][y] === 0) && [0, 2].every((g) => sp[g].every((x) => sp[g + 1].every((y) => opp[x][y] < 2))));
    for (const sp of options.map((o) => ({ o, r: rnd() })).sort((a, b) => a.r - b.r).map((x) => x.o)) {
      mark(sp, 1);
      out.push(sp);
      if (go()) return true;
      out.pop();
      mark(sp, -1);
    }
    return false;
  };
  if (!go()) return null;
  // The order and the courts: every order of the 7 rounds and every way round of each, the evenest courts at every round kept.
  const perms: number[][] = [];
  const perm = (rest: number[], acc: number[]) => (rest.length ? rest.forEach((x, i) => perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x])) : perms.push(acc));
  perm([0, 1, 2, 3, 4, 5, 6], []);
  let best: { order: number[]; mask: number } | null = null;
  let bestCost = Infinity;
  const diff = new Array<number>(8);
  for (const order of perms) {
    for (let mask = 0; mask < 128; mask++) {
      diff.fill(0);
      let c = 0;
      for (let i = 0; i < 7; i++) {
        const sp = out[order[i]];
        const flip = mask & (1 << i) ? -1 : 1;
        for (const x of [...sp[0], ...sp[1]]) diff[x] += flip;
        for (const x of [...sp[2], ...sp[3]]) diff[x] -= flip;
        let worst = 0;
        for (const d of diff) worst = Math.max(worst, Math.abs(d));
        c += Math.max(0, worst - 1) * (i + 1 >= 4 ? 10 : 1);
        if (c >= bestCost) break;
      }
      if (c < bestCost) {
        bestCost = c;
        best = { order, mask };
      }
    }
  }
  return best!.order.map((k, i) => {
    const sp = out[k];
    const [one, two] = best!.mask & (1 << i) ? [[sp[2], sp[3]], [sp[0], sp[1]]] : [[sp[0], sp[1]], [sp[2], sp[3]]];
    return { games: [{ court: 1, a: one[0], b: one[1] }, { court: 2, a: two[0], b: two[1] }], sit: [] } as SeatRound;
  });
}

/** The search: many seeded tries of the round by round rules, the best one kept (scripts/americano-patterns.ts runs it once, offline). */
export function searchPattern(n: number, onCourt: number, rounds: number, tries: number, seed = 61): SeatRound[] {
  let best: SeatRound[] = [];
  let bestCost = Infinity;
  // 8 players on 2 courts start from the whist night (worked out once; the tries differ in the rounds after it).
  const whist = n === 8 && onCourt === 8 ? perfectEight(seeded(seed)) : null;
  for (let i = 0; i < tries; i++) {
    const rnd = seeded(seed * 7919 + i);
    let list: SeatRound[] = whist ? [...whist] : [];
    const t = tallyOf(n, list);
    while (list.length < rounds) list.push(nextRound(t, onCourt, rnd, 0));
    list = balanceCourts(n, list.slice(0, rounds));
    const c = patternCost(n, list);
    if (c < bestCost) {
      bestCost = c;
      best = list;
    }
  }
  return bestCourts(n, best);
}

/** The best way round for the courts of the first 10 rounds, every one of the 1,024 tried (then the rest flipped one by one). */
export function bestCourts(n: number, rounds: SeatRound[]): SeatRound[] {
  const head = Math.min(10, rounds.length);
  if (!rounds.slice(0, head).some((r) => r.games.length === 2)) return rounds;
  let best = rounds;
  let bestCost = Infinity;
  for (let mask = 0; mask < 1 << head; mask++) {
    const list = rounds.map((r, i) => (i < head && mask & (1 << i) ? flipped(r) : r));
    // Every length a night stops at counts (not only the last): the worst court split at each of them.
    const t = emptyTally(n);
    let c = 0;
    for (let i = 0; i < head; i++) {
      addRound(t, list[i]);
      c += 1000 * Math.max(0, spreadOf(t).courts - 1) * (i + 1 >= 4 ? 10 : 1);
    }
    if (c < bestCost) {
      bestCost = c;
      best = list;
    }
  }
  return balanceCourts(n, best);
}

/**
 * Carry a pattern on past its saved rounds with the same rules (a night longer than 16 rounds). Zip 80: who sits keeps the sit rule too: the
 * least-sat seats, never one that has already sat its limit in a row while another least-sat seat can sit instead (sitLimit), ties at random.
 */
export function extendRounds(n: number, onCourt: number, start: readonly SeatRound[], rounds: number): SeatRound[] {
  const out = start.slice(0, rounds);
  if (out.length >= rounds) return out;
  const t = tallyOf(n, out);
  const rnd = seeded(n * 100 + onCourt);
  const limit = sitLimit(n, onCourt);
  const run = new Array<number>(n).fill(0);
  for (const r of out) for (let x = 0; x < n; x++) run[x] = r.sit.includes(x) ? run[x] + 1 : 0;
  while (out.length < rounds) {
    const sit = [...Array(n).keys()]
      .map((s) => ({ s, k: t.sits[s], must: run[s] >= limit ? 1 : 0, r: rnd() }))
      .sort((a, b) => a.k - b.k || a.must - b.must || a.r - b.r)
      .slice(0, n - onCourt)
      .map((x) => x.s)
      .sort((a, b) => a - b);
    const round = nextRound(t, onCourt, rnd, 2, sit);
    for (let x = 0; x < n; x++) run[x] = round.sit.includes(x) ? run[x] + 1 : 0;
    out.push(round);
  }
  return out;
}

/**
 * Zip 92 (Alex's fairness rule 3): nobody's night ends early while others keep playing. The last regular rounds are a "lap" (two rounds, or as
 * many as it takes for everyone to get on a court once: ceil(players / on court)); everyone plays at least once in it. When the night's rounds
 * (the saved pattern cut to the plan) do not, the fewest round swaps that do (one round from the lap swapped with an earlier one, the latest
 * first), keeping the sit rule (sitLimit). The rounds themselves never change: the same games, partners, sits and game counts, only their
 * order. Nothing found: the order as it was.
 */
export const lapOf = (n: number, onCourt: number): number => Math.max(2, Math.ceil(n / onCourt));
export function endsFair(n: number, onCourt: number, rounds: readonly SeatRound[]): boolean {
  const R = rounds.length;
  const lap = lapOf(n, onCourt);
  if (R <= lap) return true;
  const inLap = new Set(rounds.slice(R - lap).flatMap((r) => r.games.flatMap((g) => [...g.a, ...g.b])));
  if (inLap.size < n) return false;
  const limit = sitLimit(n, onCourt);
  const run = new Array<number>(n).fill(0);
  const sits = new Array<number>(n).fill(0);
  const partner = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const r of rounds) {
    for (let x = 0; x < n; x++) {
      run[x] = r.sit.includes(x) ? run[x] + 1 : 0;
      if (run[x] > limit) return false;
      if (r.sit.includes(x)) sits[x]++;
    }
    // The fair sit-out rule (Zip 80): after every round, sit-outs never differ by more than 1.
    if (Math.max(...sits) - Math.min(...sits) > 1) return false;
    // Partners never repeat before every possible partner has been used, at the moment of each game (Zip 61).
    for (const g of r.games)
      for (const [x, y] of [g.a, g.b]) {
        const minX = Math.min(...partner[x].filter((_, o) => o !== x));
        const minY = Math.min(...partner[y].filter((_, o) => o !== y));
        if (partner[x][y] > minX || partner[y][x] > minY) return false;
      }
    for (const g of r.games)
      for (const [x, y] of [g.a, g.b]) {
        partner[x][y]++;
        partner[y][x]++;
      }
  }
  return true;
}
export function fairEnd(n: number, onCourt: number, rounds: readonly SeatRound[]): SeatRound[] {
  const list = [...rounds];
  const R = list.length;
  const lap = lapOf(n, onCourt);
  if (endsFair(n, onCourt, list) || R <= lap || 2 * (n - onCourt) > n * (lap - 1)) return list;
  for (let j = R - 1; j >= R - lap; j--)
    for (let i = R - lap - 1; i >= 0; i--) {
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      if (endsFair(n, onCourt, next)) return next;
    }
  // A lap of two: any two rounds whose sitters differ, moved to the end (the latest rounds first), the rest in their order.
  if (lap === 2)
    for (let j = R - 1; j >= 0; j--)
      for (let i = R - 1; i >= 0; i--) {
        if (i === j || list[i].sit.some((x) => list[j].sit.includes(x))) continue;
        const next = [...list.filter((_, k) => k !== i && k !== j), list[i], list[j]];
        if (endsFair(n, onCourt, next)) return next;
      }
  // Still none (15 and 16 on 2 courts: about half sit every round): the last round is made again with the same rules, its sitters from the
  // players of the round before it, kept only when every rule above still holds.
  if (lap === 2) {
    const t = tallyOf(n, list.slice(0, R - 1));
    // The least-sat of the round before's players sit (ties by seat), so the sit counts stay within one.
    const sit = [...Array(n).keys()]
      .filter((x) => !list[R - 2].sit.includes(x))
      .sort((a, b) => t.sits[a] - t.sits[b] || a - b)
      .slice(0, n - onCourt)
      .sort((a, b) => a - b);
    const tryRemake = (who: readonly number[], seed: number): SeatRound[] | null => {
      const next = [...list.slice(0, R - 1), nextRound(t, onCourt, seeded(seed), 2, who)];
      const sits = tallyOf(n, next).sits;
      return endsFair(n, onCourt, next) && Math.max(...sits) - Math.min(...sits) <= 1 ? next : null;
    };
    if (sit.length === n - onCourt) {
      const first = tryRemake(sit, n * 1000 + R);
      if (first) return first;
      // Zip 97 (the faster pace gives 7 players an 8th round at 3 hours): when that one breaks a rule, every other choice of sitters from the
      // round before's players (the least-sat first), a few seeds each, the first that keeps every rule. Deterministic.
      const pool = [...Array(n).keys()].filter((x) => !list[R - 2].sit.includes(x)).sort((a, b) => t.sits[a] - t.sits[b] || a - b);
      const k = n - onCourt;
      const sets: number[][] = [];
      const pick = (from: number, cur: number[]) => {
        if (cur.length === k) return void sets.push([...cur].sort((a, b) => a - b));
        for (let i = from; i < pool.length && sets.length < 64; i++) pick(i + 1, [...cur, pool[i]]);
      };
      pick(0, []);
      for (const who of sets)
        for (let s = 0; s < 8; s++) {
          const next = tryRemake(who, n * 1000 + R + 1 + s);
          if (next) return next;
        }
    }
  }
  return list;
}

/** "8:4" (players and players on court): a saved pattern's key. */
export const patternKey = (n: number, onCourt: number): string => `${n}:${onCourt}`;

/** The pattern for a size: the saved one cut to the night's rounds (or carried on past it). */
export function seatRounds(n: number, onCourt: number, rounds: number): SeatRound[] {
  const saved = (AMERICANO_PATTERNS[patternKey(n, onCourt)] ?? []).map(decodeRound);
  if (saved.length) return extendRounds(n, onCourt, saved, rounds);
  return extendRounds(n, onCourt, [], rounds);
}

/** Saved patterns are short strings so the file stays small: "0 1 2 3|4 5 6 7/8 9" (court 1 game | court 2 game / who sits). */
export function encodeRound(r: SeatRound): string {
  const games = [...r.games].sort((a, b) => a.court - b.court).map((g) => [...g.a, ...g.b].join(' '));
  return `${games.join('|')}/${r.sit.join(' ')}`;
}
export function decodeRound(s: string): SeatRound {
  const [g, sit] = s.split('/');
  const games = g.split('|').map((x, i): SeatGame => {
    const q = x.split(' ').map(Number);
    return { court: (i + 1) as 1 | 2, a: [q[0], q[1]], b: [q[2], q[3]] };
  });
  return { games, sit: sit ? sit.split(' ').filter(Boolean).map(Number) : [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// The night: the players put in the seats
// ---------------------------------------------------------------------------------------------------------------------

/** One game of the night: round, court, the two pairs (player ids) and what it is played to. */
export interface AmericanoGame {
  num: number;
  round: number;
  court: 1 | 2;
  a: [string, string];
  b: [string, string];
  playTo: GameTo;
}
export interface AmericanoNight {
  plan: NightPlan;
  games: AmericanoGame[];
  /** Who sits each round (player ids), by round number. */
  sits: Map<number, string[]>;
  rounds: number;
}

/** A number from a string (the tournament id), so the seats differ between tournaments but never between two reads of one. */
function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Who gets which seat: the players in id order, shuffled by the tournament's own number (the same for every read of the same list). */
export function seatOrder(players: readonly string[], key: string): string[] {
  const list = [...new Set(players)].sort();
  const rnd = seeded(hashOf(key));
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 106 (🎾106.fair-pairs): FAIR SEATS. The saved pattern already gives every partner mix the size allows; what changes is WHO sits in WHICH
// seat. With levels, many seatings are tried (seeded from the tournament id, so every read of the same players and levels gives the same one)
// and the one whose games are closest in strength over the whole night is kept: for every game, the gap between the two teams' combined
// levels (squared, so one lopsided game counts more than two near ones), plus a penalty each time two of the strongest, or two of the weakest,
// partner. The rules (sits, partners, opponents, courts, the last lap) belong to the seats, so they hold for any seating.
// A player with no level counts as the middle (the median) of the rated players. Nobody rated: the seats exactly as before (seatOrder).
// ---------------------------------------------------------------------------------------------------------------------

/** A player's level in hundredths (shared/tournament.ts LEVELS: 200 = 2.0 ... 400 = 4.0; older saved levels such as 320 still work, any number does), by player id. */
export type Levels = ReadonlyMap<string, number>;

/** The cost of two of the strongest (or the weakest) as partners, in the gap's units (hundredths, squared): about a 0.6 gap. */
export const SAME_END_PENALTY = 4000;
/** How many seatings are tried (each one improved by swapping two players while that helps), at most. */
export const FAIR_TRIES = 12;
/**
 * The most two-player swaps looked at in all (the tries stop when it is used up). It keeps the search well inside a request's time on a server
 * copy that has just started (where code runs slower until it warms up): about 2 to 3 ms there, well under 1 ms once warm.
 */
export const FAIR_SWAPS = 600;

/** Each player's level (ids in the order given), the unrated at the median of the rated; null when nobody is rated. */
export function levelsFor(ids: readonly string[], levels?: Levels | null): number[] | null {
  if (!levels) return null;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const rated = ids
    .map((id) => levels.get(id))
    .filter(ok)
    .sort((a, b) => a - b);
  if (!rated.length) return null;
  const h = rated.length >> 1;
  const mid = rated.length % 2 ? rated[h] : Math.round((rated[h - 1] + rated[h]) / 2);
  return ids.map((id) => {
    const v = levels.get(id);
    return ok(v) ? v : mid;
  });
}

/**
 * Who counts as "the strongest" and "the weakest" for the partner penalty: everyone at or above the 2nd highest level (at or below the 2nd
 * lowest), as long as that group is no more than half the players (when half the field shares the top level, partnering two of them is not
 * "the two strongest together"; the gap still counts). All the same level: nobody.
 */
export function endsOf(lv: readonly number[]): { strong: boolean[]; weak: boolean[] } {
  const n = lv.length;
  const down = [...lv].sort((a, b) => b - a);
  const hi = down[1] ?? Infinity;
  const lo = down[n - 2] ?? -Infinity;
  const strong = lv.map((v) => v >= hi);
  const weak = lv.map((v) => v <= lo);
  const small = (xs: boolean[]) => xs.filter(Boolean).length * 2 <= n;
  return { strong: small(strong) ? strong : lv.map(() => false), weak: small(weak) ? weak : lv.map(() => false) };
}

/** The games of a pattern as seat numbers, 4 per game (a1 a2 b1 b2). */
function seatGames(pattern: readonly SeatRound[]): Int32Array {
  const out: number[] = [];
  for (const r of pattern) for (const g of r.games) out.push(g.a[0], g.a[1], g.b[0], g.b[1]);
  return Int32Array.from(out);
}

/** What one game costs: the gap between the two teams' levels, squared, and the penalty for each pair of the strongest or the weakest. */
export function gameCost(a: readonly [number, number], b: readonly [number, number], lv: readonly number[], ends: { strong: boolean[]; weak: boolean[] }): number {
  const gap = lv[a[0]] + lv[a[1]] - lv[b[0]] - lv[b[1]];
  let c = gap * gap;
  for (const [x, y] of [a, b]) {
    if (ends.strong[x] && ends.strong[y]) c += SAME_END_PENALTY;
    if (ends.weak[x] && ends.weak[y]) c += SAME_END_PENALTY;
  }
  return c;
}

/** One game's cost (game `k` of `games`) with `who[seat]` the player index into `lv`. */
function costAt(games: Int32Array, k: number, who: ArrayLike<number>, lv: readonly number[], strong: readonly boolean[], weak: readonly boolean[]): number {
  const i = 4 * k;
  const a0 = who[games[i]];
  const a1 = who[games[i + 1]];
  const b0 = who[games[i + 2]];
  const b1 = who[games[i + 3]];
  const gap = lv[a0] + lv[a1] - lv[b0] - lv[b1];
  let c = gap * gap;
  if (strong[a0] && strong[a1]) c += SAME_END_PENALTY;
  if (strong[b0] && strong[b1]) c += SAME_END_PENALTY;
  if (weak[a0] && weak[a1]) c += SAME_END_PENALTY;
  if (weak[b0] && weak[b1]) c += SAME_END_PENALTY;
  return c;
}

/** The biggest gap between two teams in any game (hundredths), and the gaps added up: how the report and the tests compare seatings. */
export function teamGaps(games: readonly { a: readonly [string, string]; b: readonly [string, string] }[], levels: Levels): { max: number; total: number } {
  let max = 0;
  let total = 0;
  for (const g of games) {
    const lv = levelsFor([...g.a, ...g.b], levels);
    if (!lv) continue;
    const gap = Math.abs(lv[0] + lv[1] - lv[2] - lv[3]);
    max = Math.max(max, gap);
    total += gap;
  }
  return { max, total };
}

// The answer for the same players, levels, pattern and key is always the same, so it is worked out once per server copy (a screen refreshing
// every 5 seconds on game day asks again and again until the night's first save writes the rows).
const fairCache = new Map<string, string[]>();
const FAIR_CACHE_MAX = 64;
/** Tests only: forget every remembered seating (so a test sees the search run, not the memory of an earlier call). */
export const forgetFairSeats = (): void => fairCache.clear();

/**
 * Zip 106: THE SEATS. `players` the night's ids; `pattern` the rounds the night plays (seat numbers 0..n-1). Nobody rated (no levels, or none
 * of these players has one): seatOrder, exactly as before. Otherwise the fairest seating found: today's seating is the first try (so a field
 * where every seating is as fair, such as everyone on the same level, keeps it), then FAIR_TRIES seeded shuffles; each try swaps two players
 * while that lowers the cost; the lowest cost wins (the earliest try on a tie), among the seatings whose most uneven game is no more uneven
 * than with today's seats (so the new seats never make the worst game worse). Pure and deterministic.
 */
export function fairSeats(players: readonly string[], key: string, pattern: readonly SeatRound[], levels?: Levels | null): string[] {
  const base = seatOrder(players, key);
  const lv = levelsFor(base, levels);
  if (!lv || base.length < 4 || !pattern.length) return base;
  const games = seatGames(pattern);
  const memo = `${key}|${base.map((id, i) => `${id}=${lv[i]}`).join(',')}|${Array.from(games).join(' ')}`;
  const hit = fairCache.get(memo);
  if (hit) return [...hit];
  const n = base.length;
  const { strong, weak } = endsOf(lv);
  const same = (x: number, y: number) => lv[x] === lv[y] && strong[x] === strong[y] && weak[x] === weak[y];
  const rnd = seeded(hashOf(`${key}:fair`));
  const G = games.length / 4;
  // The games each seat plays in (a swap of two seats changes only those).
  const inGames: number[][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < G; k++) for (let q = 0; q < 4; q++) if (!inGames[games[4 * k + q]].includes(k)) inGames[games[4 * k + q]].push(k);
  const cost = new Float64Array(G);
  const total = (who: Int32Array) => {
    let c = 0;
    for (let k = 0; k < G; k++) c += cost[k] = costAt(games, k, who, lv, strong, weak);
    return c;
  };
  const mark = new Int32Array(G).fill(-1);
  const touched = new Int32Array(G);
  const next = new Float64Array(G);
  let stamp = 0;
  // The biggest gap of any game (the report's number): a seating is kept only when its worst game is no worse than today's seats' worst game.
  const worst = (who: Int32Array) => {
    let m = 0;
    for (let k = 0; k < G; k++) {
      const i = 4 * k;
      m = Math.max(m, Math.abs(lv[who[games[i]]] + lv[who[games[i + 1]]] - lv[who[games[i + 2]]] - lv[who[games[i + 3]]]));
    }
    return m;
  };
  let best = Int32Array.from(base.keys());
  let bestCost = total(best);
  const baseWorst = worst(best);
  let budget = FAIR_SWAPS;
  for (let tryNo = 0; tryNo <= FAIR_TRIES && budget > 0; tryNo++) {
    // `who[seat]` = player index (into base / lv). Try 0 is today's seating; then seeded shuffles.
    const who = Int32Array.from(base.keys());
    if (tryNo > 0)
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [who[i], who[j]] = [who[j], who[i]];
      }
    let sum = total(who);
    for (let pass = 0; pass < 20; pass++) {
      let better = false;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          if (same(who[i], who[j])) continue;
          if (--budget < 0) break;
          stamp++;
          let m = 0;
          for (const k of inGames[i]) if (mark[k] !== stamp) (mark[k] = stamp), (touched[m++] = k);
          for (const k of inGames[j]) if (mark[k] !== stamp) (mark[k] = stamp), (touched[m++] = k);
          const wi = who[i];
          who[i] = who[j];
          who[j] = wi;
          let delta = 0;
          for (let x = 0; x < m; x++) {
            const k = touched[x];
            const c = costAt(games, k, who, lv, strong, weak);
            next[x] = c;
            delta += c - cost[k];
          }
          if (delta < 0) {
            for (let x = 0; x < m; x++) cost[touched[x]] = next[x];
            sum += delta;
            better = true;
          } else {
            who[j] = who[i];
            who[i] = wi;
          }
        }
      if (!better) break;
    }
    if (sum < bestCost && worst(who) <= baseWorst) {
      bestCost = sum;
      best = who;
    }
  }
  const seats = Array.from(best, (p) => base[p]);
  if (fairCache.size >= FAIR_CACHE_MAX) fairCache.delete(fairCache.keys().next().value!);
  fairCache.set(memo, seats);
  return [...seats];
}

/**
 * THE FUNCTION (players, courts, minutes): the Americano night. `key` (the tournament id) decides who gets which seat. Players are the ids of the
 * players locked in; 6 to 16 (fewer than 4 makes no game; more than 16 is held to the cap's plan). Every game of the night in play order.
 * Zip 106: `levels` (each player's level, the one the organizer's level list shows) makes the partners fair (fairSeats); without it, or with
 * nobody rated, the seats are exactly as before.
 */
export function americanoNight(players: readonly string[], courts: number, minutes: number, key: string, levels?: Levels | null): AmericanoNight {
  const n = new Set(players).size;
  const plan = americanoPlan(Math.max(n, 4), courts >= 2 ? 2 : 1, minutes);
  if (n < 4) return { plan, games: [], sits: new Map(), rounds: 0 };
  const onCourt = onCourtFor(n, courts);
  // Zip 92: everyone plays in the night's last lap (fairEnd: only the order of the rounds may change).
  const pattern = fairEnd(n, onCourt, seatRounds(n, onCourt, plan.rounds));
  const seats = fairSeats(players, key, pattern, levels);
  const games: AmericanoGame[] = [];
  const sits = new Map<number, string[]>();
  pattern.forEach((r, i) => {
    const round = i + 1;
    sits.set(round, r.sit.map((s) => seats[s]));
    for (const g of [...r.games].sort((x, y) => x.court - y.court)) {
      games.push({ num: games.length + 1, round, court: g.court, a: [seats[g.a[0]], seats[g.a[1]]], b: [seats[g.b[0]], seats[g.b[1]]], playTo: plan.gameTo });
    }
  });
  return { plan, games, sits, rounds: pattern.length };
}

/** How a game is stored (tournament_games.slot_a / slot_b): the two player ids with "+" between ("id1+id2"). */
export const pairSlot = (p: readonly [string, string]): string => `${p[0]}+${p[1]}`;
export const slotPair = (s: string): [string, string] | null => {
  const parts = s.split('+');
  return parts.length === 2 && parts[0] && parts[1] ? [parts[0], parts[1]] : null;
};
/** A stored game is an Americano game (its slots are two players each, not a team seat like "T3"). */
export const isAmericanoSlot = (s: string): boolean => slotPair(s) !== null;

// ---------------------------------------------------------------------------------------------------------------------
// The points table (part 4)
// ---------------------------------------------------------------------------------------------------------------------

/** One game's score as the table sees it (only games that count: a score that stands or is waiting for the other side). */
export interface ScoredGame {
  a: readonly string[];
  b: readonly string[];
  scoreA: number;
  scoreB: number;
}

export interface PointsRow {
  id: string;
  wins: number;
  losses: number;
  /** Points scored in every game played. */
  points: number;
  /** Points scored minus points against. */
  diff: number;
  played: number;
  /** 1, 2, 3 in order (players level on every rule keep the order they came in). */
  rank: number;
  /** The night is over and this player is still level with another on every rule: "Tied" (the organizer is told). */
  tied: boolean;
}

/**
 * The live points table (Alex, Nov 19; Zip 135, Alex Dec 6: real Americano ranks by points). While everyone has played the same number of games:
 * most total points first, then best point difference (points scored minus points allowed), then most wins. Whenever players have played
 * different numbers of games (a sit-out, a late player, someone left): the same three as averages per game (points per game, then point
 * difference per game, then win percentage), so sitting out neither helps nor hurts. Players still level keep their order (the caller passes
 * ids in name order) and, once the night's games are all in (`final`), are marked tied: the screens say "Tied" and the organizer is told.
 * (Zip 131 had wins first, then difference, then points; no Americano night finished under it.)
 */
export function pointsTable(ids: readonly string[], games: readonly ScoredGame[], opts: { final: boolean }): PointsRow[] {
  const rec = new Map(ids.map((id) => [id, { wins: 0, losses: 0, points: 0, against: 0, played: 0 }]));
  for (const g of games) {
    const aWon = g.scoreA > g.scoreB;
    for (const [side, mine, theirs, won] of [
      [g.a, g.scoreA, g.scoreB, aWon],
      [g.b, g.scoreB, g.scoreA, !aWon],
    ] as const) {
      for (const id of side) {
        const r = rec.get(id);
        if (!r) continue;
        r.played++;
        r.points += mine;
        r.against += theirs;
        if (won) r.wins++;
        else r.losses++;
      }
    }
  }
  // Different numbers of games: every rule is a per-game average, compared as fractions (cross multiplied, so 30 in 3 games and 20 in 2 are
  // equal, with no rounding; no games is 0 per game). Equal games: plain totals (the same order, since every count is the same).
  const unequal = new Set([...rec.values()].map((r) => r.played)).size > 1;
  const cmp = (x: string, y: string): number => {
    const a = rec.get(x)!;
    const b = rec.get(y)!;
    const aDiff = a.points - a.against;
    const bDiff = b.points - b.against;
    if (!unequal) return b.points - a.points || bDiff - aDiff || b.wins - a.wins;
    const an = a.played || 1;
    const bn = b.played || 1;
    return b.points * an - a.points * bn || bDiff * an - aDiff * bn || b.wins * an - a.wins * bn;
  };
  const order = [...ids].sort((x, y) => cmp(x, y) || ids.indexOf(x) - ids.indexOf(y));
  const rows: PointsRow[] = order.map((id, i) => {
    const r = rec.get(id)!;
    return { id, wins: r.wins, losses: r.losses, points: r.points, diff: r.points - r.against, played: r.played, rank: i + 1, tied: false };
  });
  if (opts.final) {
    for (let i = 0; i < rows.length; i++) {
      const near = [rows[i - 1], rows[i + 1]].filter((o): o is PointsRow => !!o);
      rows[i].tied = rows[i].played > 0 && near.some((o) => o.played > 0 && cmp(rows[i].id, o.id) === 0);
    }
  }
  return rows;
}

/** "2-0" (wins-losses), the same as the Locked doubles standings. */
export const winLoss = (r: Pick<PointsRow, 'wins' | 'losses'>): string => `${r.wins}-${r.losses}`;

/** Players have played different numbers of games (the table then ranks by averages per game: points, point difference, win percentage). */
export const gamesDiffer = (rows: readonly Pick<PointsRow, 'played'>[]): boolean => new Set(rows.map((r) => r.played)).size > 1;

// ---------------------------------------------------------------------------------------------------------------------
// Zip 89 (🎾89.smart pacing): one more round (a bonus round the organizer added)
// ---------------------------------------------------------------------------------------------------------------------

/** One stored game as the bonus round reads it: the round, the court, the two pairs, and whether it was not played. */
export interface PlayedGame {
  round: number;
  court: number;
  a: readonly [string, string];
  b: readonly [string, string];
  skipped: boolean;
}

const gameText = (g: { court: number; a: readonly string[]; b: readonly string[] }) =>
  `${g.court}:${[[...g.a].sort().join('+'), [...g.b].sort().join('+')].sort().join('|')}`;

/**
 * Zip 89: THE BONUS ROUND for an Americano night: one more round with new partners, chosen so partners repeat as little as possible and sit-outs
 * stay as even as possible (nobody sits twice before everyone has sat once, when the count allows), with the same rules as the night itself.
 *   - Nobody left and the night is the saved pattern (it always is, when the rows came from americanoNight): the pattern's NEXT round. The
 *     saved patterns are searched for the whole length up to 16 rounds (and carried on past it with the same rules), so the bonus round is the
 *     round a longer night would have had; tests/zip61 and zip80 check every one against the partner, sit and sit-in-a-row rules.
 *   - Otherwise (someone left, or rows from another schedule): one round worked out from the night as played: the players still in, the
 *     least-sat sit (never one who already sat the limit in a row while another least-sat player can sit instead), then the split with the
 *     fewest partner repeats and the most even opponents and courts (nextRound).
 * `players`: everyone in the stored games; `gone`: who left. Returns the round's games (court 1 first), or null when fewer than 4 are left.
 */
export function bonusRound(
  played: readonly PlayedGame[],
  players: readonly string[],
  gone: ReadonlySet<string>,
  courts: number,
  key: string,
  levels?: Levels | null,
): { court: 1 | 2; a: [string, string]; b: [string, string] }[] | null {
  // Zip 106: with levels, the fair bonus round (fairBonusRound); nobody rated, or everyone still in on the same level: exactly as before.
  const lvIn = levelsFor([...new Set(players)].filter((id) => !gone.has(id)), levels);
  if (lvIn && new Set(lvIn).size > 1) return fairBonusRound(played, players, gone, courts, key, levels!);
  const rounds = Math.max(0, ...played.map((g) => g.round));
  const seats = seatOrder(players, key);
  const n = seats.length;
  if (!gone.size && n >= 4) {
    const onCourt = onCourtFor(n, courts);
    const pattern = seatRounds(n, onCourt, rounds + 1);
    const mapped = (r: SeatRound) => r.games.map((g) => ({ court: g.court, a: [seats[g.a[0]], seats[g.a[1]]] as [string, string], b: [seats[g.b[0]], seats[g.b[1]]] as [string, string] }));
    const matches = (list: readonly SeatRound[]) =>
      list.every((r, i) => {
        const stored = played.filter((g) => g.round === i + 1).map(gameText).sort();
        return stored.join(' ') === mapped(r).map(gameText).sort().join(' ');
      });
    // The night as written: the pattern in its order, or (Zip 92) its first k rounds in fairEnd's order and the bonus rounds after them.
    const head = pattern.slice(0, rounds);
    // Zip 92: only a night written in the pattern's own order continues it; a night fairEnd reordered gets the round worked out from the night
    // as played below (the next saved round was made to follow the original order, so its sits could break the sit rules: review).
    if (matches(head) && pattern[rounds]) return mapped(pattern[rounds]).sort((x, y) => x.court - y.court);
  }
  const still = seats.filter((id) => !gone.has(id));
  const m = still.length;
  if (m < 4) return null;
  const onCourt = onCourtFor(m, courts);
  const index = new Map(still.map((id, i) => [id, i]));
  const t = emptyTally(m);
  const run = new Array<number>(m).fill(0);
  for (let r = 1; r <= rounds; r++) {
    const list = played.filter((g) => g.round === r && !g.skipped);
    const on = new Set<number>();
    for (const g of list) {
      const a = g.a.map((id) => index.get(id));
      const b = g.b.map((id) => index.get(id));
      for (const x of [...a, ...b]) if (x !== undefined) on.add(x);
      if (a.some((x) => x === undefined) || b.some((x) => x === undefined)) continue;
      addRound(t, { games: [{ court: (g.court === 2 ? 2 : 1) as 1 | 2, a: a as [number, number], b: b as [number, number] }], sit: [] });
    }
    for (let x = 0; x < m; x++) {
      if (on.has(x)) run[x] = 0;
      else {
        t.sits[x]++;
        run[x]++;
      }
    }
  }
  const rnd = seeded(hashOf(`${key}:bonus:${rounds + 1}`));
  const limit = sitLimit(m, onCourt);
  const sit = [...Array(m).keys()]
    .map((s) => ({ s, k: t.sits[s], must: run[s] >= limit ? 1 : 0, r: rnd() }))
    .sort((a, b) => a.k - b.k || a.must - b.must || a.r - b.r)
    .slice(0, m - onCourt)
    .map((x) => x.s);
  const round = nextRound(t, onCourt, rnd, 2, sit);
  return round.games
    .map((g) => ({ court: g.court, a: [still[g.a[0]], still[g.a[1]]] as [string, string], b: [still[g.b[0]], still[g.b[1]]] as [string, string] }))
    .sort((x, y) => x.court - y.court);
}

/** Zip 106: the counts of a night as played, over the players still in (`still`; index = seat): the tally and each one's sits in a row now. */
function playedTally(played: readonly PlayedGame[], still: readonly string[], rounds: number): { t: Tally; run: number[]; index: Map<string, number> } {
  const m = still.length;
  const index = new Map(still.map((id, i) => [id, i]));
  const t = emptyTally(m);
  const run = new Array<number>(m).fill(0);
  for (let r = 1; r <= rounds; r++) {
    const list = played.filter((g) => g.round === r && !g.skipped);
    const on = new Set<number>();
    for (const g of list) {
      const a = g.a.map((id) => index.get(id));
      const b = g.b.map((id) => index.get(id));
      for (const x of [...a, ...b]) if (x !== undefined) on.add(x);
      if (a.some((x) => x === undefined) || b.some((x) => x === undefined)) continue;
      addRound(t, { games: [{ court: (g.court === 2 ? 2 : 1) as 1 | 2, a: a as [number, number], b: b as [number, number] }], sit: [] });
    }
    for (let x = 0; x < m; x++) {
      if (on.has(x)) run[x] = 0;
      else {
        t.sits[x]++;
        run[x]++;
      }
    }
  }
  return { t, run, index };
}

/**
 * Zip 106: which player sat in which seat of `head` (the saved pattern's first rounds), read back from the games as stored: whatever seating the
 * night was made with (before Zip 106, fair seats, any levels then), so a level changed since never matters. Each stored round must hold the
 * pattern round's games (the courts may have rolled, the sides and pair orders may differ). Null when the night is not the pattern in its own
 * order (Zip 92's fairEnd swapped rounds, someone left, or rows from another schedule). Seats nobody played in so far take the players who did
 * not play, in order.
 */
export function seatsOfNight(head: readonly SeatRound[], played: readonly PlayedGame[], ids: readonly string[]): string[] | null {
  const n = ids.length;
  if (!head.length) return null;
  const known = new Set(ids);
  const stored = head.map((_, i) => played.filter((g) => g.round === i + 1 && !g.skipped));
  if (stored.some((list, i) => list.length !== head[i].games.length)) return null;
  if (stored.some((list) => list.some((g) => ![...g.a, ...g.b].every((id) => known.has(id))))) return null;
  const idOf: (string | undefined)[] = new Array(n).fill(undefined);
  const seatOf = new Map<string, number>();
  const bound: number[] = [];
  const bind = (seat: number, id: string): boolean => {
    const was = idOf[seat];
    if (was !== undefined) return was === id;
    if (seatOf.has(id)) return false;
    idOf[seat] = id;
    seatOf.set(id, seat);
    bound.push(seat);
    return true;
  };
  const undo = (to: number) => {
    while (bound.length > to) {
      const seat = bound.pop()!;
      seatOf.delete(idOf[seat]!);
      idOf[seat] = undefined;
    }
  };
  // Every pattern game in order, each with the stored games of its round it may be.
  const tasks: { g: SeatGame; r: number; k: number }[] = [];
  head.forEach((round, r) => round.games.forEach((g, k) => tasks.push({ g, r, k })));
  const used = head.map(() => new Set<number>());
  let steps = 0;
  const pairWays = (seats: readonly [number, number], pair: readonly [string, string]): [number, string][][] => [
    [
      [seats[0], pair[0]],
      [seats[1], pair[1]],
    ],
    [
      [seats[0], pair[1]],
      [seats[1], pair[0]],
    ],
  ];
  const go = (i: number): boolean => {
    if (i === tasks.length) return true;
    if (++steps > 20000) return false;
    const { g, r } = tasks[i];
    for (let j = 0; j < stored[r].length; j++) {
      if (used[r].has(j)) continue;
      const s = stored[r][j];
      for (const [x, y] of [
        [s.a, s.b],
        [s.b, s.a],
      ] as const)
        for (const one of pairWays(g.a, x as [string, string]))
          for (const two of pairWays(g.b, y as [string, string])) {
            const mark = bound.length;
            if ([...one, ...two].every(([seat, id]) => bind(seat, id))) {
              used[r].add(j);
              if (go(i + 1)) return true;
              used[r].delete(j);
            }
            undo(mark);
          }
    }
    return false;
  };
  if (!go(0)) return null;
  const rest = ids.filter((id) => !seatOf.has(id));
  let k = 0;
  return idOf.map((id) => id ?? rest[k++]);
}

/**
 * Zip 106: one round of the night, fair: among every split of the players on court, the fewest partner repeats first (roundCost's partner part,
 * so never more repeats than the round the rules alone would pick), then the closest teams (gameCost), then the opponents and courts as before.
 */
function fairRound(t: Tally, onCourt: number, sit: readonly number[], lv: readonly number[], rnd: () => number): SeatRound {
  void onCourt;
  const sitting = new Set(sit);
  const playing = [...Array(t.n).keys()].filter((s) => !sitting.has(s));
  const ends = endsOf(lv);
  let best: SeatGame[] | null = null;
  let bp = Infinity;
  let bl = Infinity;
  let br = Infinity;
  for (const split of splitsOf(playing)) {
    const games: Duo[] = [];
    for (let g = 0; g < split.length; g += 2) games.push([split[g], split[g + 1]]);
    const placed = placeCourts(t, games);
    const p = partnerCost(t, split);
    let l = 0;
    for (const [a, b] of games) l += gameCost(a, b, lv, ends);
    const r = oppCost(t, split) + 2 * placed.cost + rnd();
    if (p < bp || (p === bp && (l < bl || (l === bl && r < br)))) {
      bp = p;
      bl = l;
      br = r;
      best = placed.games;
    }
  }
  const round: SeatRound = { games: best!, sit: [...sit].sort((a, b) => a - b) };
  addRound(t, round);
  return round;
}

/**
 * Zip 106: THE BONUS ROUND with levels. Who sits is decided exactly as before: the saved pattern's next round when the night is the pattern
 * (its seats read back from the stored games, seatsOfNight), else the least-sat players (never one who already sat the limit in a row while
 * another least-sat player can sit). Then the partners: fairRound (fewest repeats first, then the closest teams).
 */
function fairBonusRound(
  played: readonly PlayedGame[],
  players: readonly string[],
  gone: ReadonlySet<string>,
  courts: number,
  key: string,
  levels: Levels,
): { court: 1 | 2; a: [string, string]; b: [string, string] }[] | null {
  const rounds = Math.max(0, ...played.map((g) => g.round));
  const still = seatOrder(players, key).filter((id) => !gone.has(id));
  const m = still.length;
  if (m < 4) return null;
  const onCourt = onCourtFor(m, courts);
  let sitIds: string[] | null = null;
  if (!gone.size) {
    const pattern = seatRounds(m, onCourt, rounds + 1);
    const seats = pattern[rounds] ? seatsOfNight(pattern.slice(0, rounds), played, still) : null;
    if (seats) sitIds = pattern[rounds].sit.map((s) => seats[s]);
  }
  const { t, run, index } = playedTally(played, still, rounds);
  const rnd = seeded(hashOf(`${key}:bonus:${rounds + 1}`));
  const limit = sitLimit(m, onCourt);
  const sit = sitIds
    ? sitIds.map((id) => index.get(id)!)
    : [...Array(m).keys()]
        .map((s) => ({ s, k: t.sits[s], must: run[s] >= limit ? 1 : 0, r: rnd() }))
        .sort((a, b) => a.k - b.k || a.must - b.must || a.r - b.r)
        .slice(0, m - onCourt)
        .map((x) => x.s);
  const lv = levelsFor(still, levels)!;
  const round = fairRound(t, onCourt, sit, lv, rnd);
  return round.games
    .map((g) => ({ court: g.court, a: [still[g.a[0]], still[g.a[1]]] as [string, string], b: [still[g.b[0]], still[g.b[1]]] as [string, string] }))
    .sort((x, y) => x.court - y.court);
}
