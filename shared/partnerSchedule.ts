// Zip 115 (🎾115.partner): the Pick your partner night plan and its REPEAT GAMES. The night is Locked doubles (shared/tournamentSchedule.ts
// schedule: round robin, or two pools balanced by team total, then the playoffs from the standings); this file only decides what the court
// time left over buys, in Alex's order (Nov 30):
//   1. semifinals (4 or 5 teams on 2 courts, exactly as Locked doubles builds them in: 1st v 4th, 2nd v 3rd, then the Final and 3rd place;
//      pools nights always have them),
//   2. repeat regular games, between teams of SIMILAR rating total where possible (a "rematch"),
//   3. a best of 3 Final, only as a fallback once the repeats are used up (at most one more full round robin: every two teams meet twice).
// (8 players on 2 courts, 3 hours: semifinals and one repeat round, 20 minutes free; a second repeat round needs a 5 minute break too. A best of 3
// would fill it, but Alex's order puts the repeat first: his call, in the report. On a fast night "Ahead of time" can still add a round.)
// Games are shortened (to 9 or 7, never the playoffs) when the night runs behind: the Time check does that as on every Locked doubles night
// (repeat games are ordinary pool games). Locked doubles and Americano are not changed by this file.
import {
  BREAK_MINUTES,
  breaksFor,
  doublesNoSit,
  doublesStructure,
  type DoublesStructure,
  GAME_LENGTHS,
  type GameTo,
  MAX_PLAYERS,
  type NightPlan,
  planBudget,
  PLAYOFF_MINUTES,
  ROUND_MINUTES,
  WARM_UP,
} from './tournamentPlan';
import { poolSizes, schedule, withBuiltIn, type PlannedGame, type PoolName } from './tournamentSchedule';

/** The fewest teams a Pick your partner night is planned for (3 teams = 6 players). Alex designed it for 6 to 8 teams; 3 to 5 work too. */
export const PARTNER_MIN_TEAMS = 3;

export interface PartnerPlan extends NightPlan {
  /** Repeat rounds added after the round robin (or the pools), before the playoffs. */
  repeats: number;
  /** The round robin's (or the pools') own rounds, before any repeat. */
  basePoolRounds: number;
}

/** The minutes a Pick your partner night of this shape takes (no warm-up): its rounds, the semifinals, a best of 3's two games, the breaks. */
export function partnerMinutes(s: DoublesStructure, len: GameTo, semis: boolean, rep: number, bo3: boolean): number {
  const pool = s.poolRounds + rep;
  const playoff = s.playoffRounds + (semis ? 1 : 0);
  return pool * ROUND_MINUTES[len] + (playoff + (bo3 ? 2 : 0)) * PLAYOFF_MINUTES + breaksFor(pool + playoff, doublesNoSit(s)) * BREAK_MINUTES;
}

/** At most one more full cycle: every two teams of a group meet at most twice. */
export const repeatCap = (s: DoublesStructure): number => s.poolRounds;

/**
 * THE Pick your partner plan: the Locked doubles plan (the longest game length that fits, the same warm-up, breaks and 20 minutes kept free),
 * then the spare time, in order: the semifinals, repeat rounds while they fit (up to the cap), then a best of 3 Final only once every repeat
 * is in and it still fits. `doubles.poolRounds` counts the repeats, so every Locked doubles rule that reads the planned pool rounds (the Time
 * check, the pace, the Your rounds header) sees the whole night.
 */
export function partnerPlan(players: number, courts: number, minutes: number): PartnerPlan {
  const n = Math.min(MAX_PLAYERS, Math.max(PARTNER_MIN_TEAMS * 2, Math.round(players)));
  const c = courts >= 2 ? 2 : 1;
  const s = doublesStructure(Math.floor(n / 2), c);
  const budget = planBudget(minutes);
  const noSit = doublesNoSit(s);
  const total = (len: GameTo, semis: boolean, rep: number, bo3: boolean) => partnerMinutes(s, len, semis, rep, bo3);
  const len = GAME_LENGTHS.find((l) => total(l, false, 0, false) <= budget);
  const gameTo = len ?? 7;
  const canSemis = s.shape === 'rr' && s.courtsUsed === 2;
  const semis = !!len && canSemis && total(gameTo, true, 0, false) <= budget;
  // Alex's order: repeats while they fit (up to the cap), then the best of 3 Final only once every repeat is in and it still fits.
  // Zip 118: with 16 minute rounds more repeats fit, and on 1 court a repeat "round" is one game: a count is taken only when every team still has
  // the same number of regular games, give or take 1 (the fairness rule; 12 players on 1 court for 4 hours would leave a team 2 behind).
  const fair = (rep: number) => {
    const counts = regularGamesOf(withRepeats(schedule(s.teams, c), s.teams, c, new Array(s.teams).fill(0), rep), s.teams);
    return Math.max(...counts) - Math.min(...counts) <= Math.max(1, spreadOf(s.teams, c));
  };
  let repeats = 0;
  if (len) for (let r = 1; r <= repeatCap(s) && total(gameTo, semis, r, false) <= budget; r++) if (fair(r)) repeats = r;
  const bestOf3 = !!len && repeats === repeatCap(s) && (!canSemis || semis) && total(gameTo, semis, repeats, true) <= budget;
  const pool = s.poolRounds + repeats;
  const playoff = s.playoffRounds + (semis ? 1 : 0);
  return {
    style: 'doubles',
    players: n,
    courts: c,
    minutes,
    fits: !!len,
    gameTo,
    rounds: pool + playoff + (bestOf3 ? 2 : 0),
    shortRounds: pool,
    minutesUsed: WARM_UP + total(gameTo, semis, repeats, bestOf3),
    noSit,
    breaks: breaksFor(pool + playoff, noSit),
    builtIn: { semis, bestOf3 },
    doubles: { ...s, poolRounds: pool },
    repeats,
    basePoolRounds: s.poolRounds,
  };
}

/** The spread of regular games the schedule itself starts with (pools of 4 and 3: one apart), so a repeat never counts against it. */
function spreadOf(teams: number, courts: number): number {
  const counts = regularGamesOf(schedule(teams, courts), teams);
  return Math.max(...counts) - Math.min(...counts);
}

/** A game of a repeat round, before it is numbered. */
export interface RepeatGame {
  court: number;
  pool: PoolName | null;
  a: string;
  b: string;
}

type PoolGame = Pick<PlannedGame, 'round' | 'court' | 'stage' | 'pool' | 'a' | 'b'>;

const seatOf = (slot: string): number | null => (/^T\d+$/.test(slot) ? Number(slot.slice(1)) : null);
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** Every way to pick `k` games (pairs with no team in two) from these seats. */
function combos(seats: readonly number[], k: number): [number, number][][] {
  const out: [number, number][][] = [];
  const walk = (from: number, used: Set<number>, acc: [number, number][]) => {
    if (acc.length === k) {
      out.push(acc.map((p) => [p[0], p[1]] as [number, number]));
      return;
    }
    for (let i = from; i < seats.length; i++) {
      if (used.has(seats[i])) continue;
      for (let j = i + 1; j < seats.length; j++) {
        if (used.has(seats[j])) continue;
        used.add(seats[i]);
        used.add(seats[j]);
        acc.push([seats[i], seats[j]]);
        walk(i + 1, used, acc);
        acc.pop();
        used.delete(seats[i]);
        used.delete(seats[j]);
      }
    }
  };
  walk(0, new Set(), []);
  return out;
}

/**
 * THE REPEAT RULE: the next repeat round after the pool games played or planned so far (`pool`, the stored or planned pool games with team
 * slots). Inside each group (the whole round robin, or each pool, so the standings still compare teams that played each other), the games of
 * the round are picked by, in order:
 *   1. the teams with the fewest regular games so far (everyone the same number, give or take 1: the fairness rule),
 *   2. the two teams that have met the fewest times (no third meeting before every pair met twice),
 *   3. the SIMILAR rating total (the smallest gap between the two teams' totals; `totals` by seat, seat 1 first),
 *   4. not playing two rounds in a row where it can be helped,
 * and the seat order last, so the same night always gives the same games. 2 courts: a round robin plays two games side by side (the courts
 * swap every other round, as the round robin does); pools play one game each, Pool A on Court 1, Pool B on Court 2. 1 court: one game a round
 * (pools take turns).
 */
export function nextRepeatRound(
  pool: readonly PoolGame[],
  teams: number,
  courts: number,
  totals: readonly number[],
  /** Zip 118 (Locked doubles' extra rounds): after the fewest meetings, never the same two teams who just played each other (Pick your partner
   *  leaves it off: its rule is unchanged). */
  opts: { notBackToBack?: boolean } = {},
): RepeatGame[] {
  const s = doublesStructure(teams, courts);
  const sizes = poolSizes(teams);
  const two = s.courtsUsed === 2;
  const games = new Map<number, number>(range(1, teams).map((x) => [x, 0]));
  const meets = new Map<string, number>();
  const key = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
  let last = 0;
  for (const g of pool) {
    if (g.stage !== 'pool') continue;
    const x = seatOf(g.a);
    const y = seatOf(g.b);
    if (x === null || y === null) continue;
    games.set(x, (games.get(x) ?? 0) + 1);
    games.set(y, (games.get(y) ?? 0) + 1);
    meets.set(key(x, y), (meets.get(key(x, y)) ?? 0) + 1);
    last = Math.max(last, g.round);
  }
  const lastSeats = new Set(pool.filter((g) => g.stage === 'pool' && g.round === last).flatMap((g) => [seatOf(g.a), seatOf(g.b)]).filter((x): x is number => x !== null));
  const tot = (seat: number) => totals[seat - 1] ?? 0;
  const lastPairs = new Set(
    pool.filter((g) => g.stage === 'pool' && g.round === last).flatMap((g) => {
      const x = seatOf(g.a);
      const y = seatOf(g.b);
      return x === null || y === null ? [] : [key(x, y)];
    }),
  );
  const score = (c: [number, number][]): number[] => [
    c.reduce((sum, [x, y]) => sum + (games.get(x) ?? 0) + (games.get(y) ?? 0), 0),
    c.reduce((sum, [x, y]) => sum + (meets.get(key(x, y)) ?? 0), 0),
    ...(opts.notBackToBack ? [c.reduce((sum, [x, y]) => sum + Number(lastPairs.has(key(x, y))), 0)] : []),
    c.reduce((sum, [x, y]) => sum + Math.abs(tot(x) - tot(y)), 0),
    c.reduce((sum, [x, y]) => sum + Number(lastSeats.has(x)) + Number(lastSeats.has(y)), 0),
  ];
  const better = (p: number[], q: number[]) => {
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] < q[i];
    return false;
  };
  const best = (seats: number[], k: number): [number, number][] => {
    let pick: [number, number][] = [];
    let at: number[] | null = null;
    for (const c of combos(seats, k)) {
      const sc = score(c);
      if (!at || better(sc, at)) {
        pick = c;
        at = sc;
      }
    }
    return pick;
  };
  const round = last + 1;
  if (sizes) {
    const A = range(1, sizes[0]);
    const B = range(sizes[0] + 1, teams);
    if (two) {
      return [
        ...best(A, 1).map(([x, y]) => ({ court: 1, pool: 'A' as const, a: `T${x}`, b: `T${y}` })),
        ...best(B, 1).map(([x, y]) => ({ court: 2, pool: 'B' as const, a: `T${x}`, b: `T${y}` })),
      ];
    }
    // 1 court: the pool that did not play the last game goes (A first).
    const lastPool = pool.filter((g) => g.stage === 'pool' && g.round === last).map((g) => g.pool)[0] ?? 'B';
    const turn: PoolName = lastPool === 'A' ? 'B' : 'A';
    return best(turn === 'A' ? A : B, 1).map(([x, y]) => ({ court: 1, pool: turn, a: `T${x}`, b: `T${y}` }));
  }
  const all = range(1, teams);
  const k = two && s.shape === 'rr' ? Math.min(2, Math.floor(teams / 2)) : 1;
  const chosen = best(all, k);
  // The courts swap every other round (the round robin's own rule), the stronger pair on Court 1 on odd rounds.
  const ordered = [...chosen].sort((p, q) => tot(q[0]) + tot(q[1]) - (tot(p[0]) + tot(p[1])) || p[0] - q[0]);
  return ordered.map(([x, y], i) => ({ court: k === 2 && round % 2 === 0 ? 2 - i : i + 1, pool: null, a: `T${x}`, b: `T${y}` }));
}

/**
 * The schedule with `count` repeat rounds after the pool games, before the playoffs: the playoffs move on by those rounds and game numbers
 * (their "winner of game N" slots follow). Pure; the same input always gives the same night.
 */
export function withRepeats(games: readonly PlannedGame[], teams: number, courts: number, totals: readonly number[], count: number): PlannedGame[] {
  if (count <= 0) return games.map((g) => ({ ...g }));
  const pool = games.filter((g) => g.stage === 'pool').map((g) => ({ ...g }));
  const rest = games.filter((g) => g.stage !== 'pool');
  const lastRound = Math.max(0, ...pool.map((g) => g.round));
  const added: PlannedGame[] = [];
  let num = Math.max(0, ...pool.map((g) => g.num));
  for (let i = 0; i < count; i++) {
    const round = lastRound + i + 1;
    const next = nextRepeatRound([...pool, ...added], teams, courts, totals).sort((p, q) => p.court - q.court);
    for (const g of next) added.push({ num: ++num, round, court: g.court, stage: 'pool', pool: g.pool, a: g.a, b: g.b });
  }
  const P = rest.length ? Math.min(...rest.map((g) => g.num)) : num + 1;
  const shift = (slot: string) => (/^[WL]\d+$/.test(slot) && Number(slot.slice(1)) >= P ? `${slot[0]}${Number(slot.slice(1)) + added.length}` : slot);
  return [...pool, ...added, ...rest.map((g) => ({ ...g, num: g.num + added.length, round: g.round + count, a: shift(g.a), b: shift(g.b) }))];
}

/** The Pick your partner night's games: the Locked doubles schedule, the repeat rounds, then the semifinals or best of 3 the plan builds in. */
export function partnerSchedule(teams: number, courts: number, totals: readonly number[], plan: Pick<PartnerPlan, 'repeats' | 'builtIn'>): PlannedGame[] {
  return withBuiltIn(withRepeats(schedule(teams, courts), teams, courts, totals, plan.repeats), plan.builtIn);
}

/** The pool games between two teams that already met earlier in the night ("Rematch"). Team slots only; the playoffs never say it. */
export function rematchNums(games: readonly Pick<PlannedGame, 'num' | 'stage' | 'a' | 'b'>[]): Set<number> {
  const seen = new Set<string>();
  const out = new Set<number>();
  for (const g of [...games].sort((p, q) => p.num - q.num)) {
    if (g.stage !== 'pool') continue;
    const x = seatOf(g.a);
    const y = seatOf(g.b);
    if (x === null || y === null) continue;
    const k = x < y ? `${x}-${y}` : `${y}-${x}`;
    if (seen.has(k)) out.add(g.num);
    seen.add(k);
  }
  return out;
}

/** Regular games each team gets (seat -> count): the fairness check reads it. */
export function regularGamesOf(games: readonly Pick<PlannedGame, 'stage' | 'a' | 'b'>[], teams: number): number[] {
  const out = new Array(teams).fill(0);
  for (const g of games) {
    if (g.stage !== 'pool') continue;
    for (const slot of [g.a, g.b]) {
      const x = seatOf(slot);
      if (x !== null && x >= 1 && x <= teams) out[x - 1]++;
    }
  }
  return out;
}
