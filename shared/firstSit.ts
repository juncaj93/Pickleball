// Zip 119 (🎾119.late arrivals): MIGHT BE LATE, set before the night. A team (Locked doubles, Pick your partner) or a player (Americano) the
// organizer tags gets the night's first break (the first round they sit), so if they do come late, nothing waits for them. Only the ORDER of
// the rounds changes: who plays whom, partners, courts within a round and every count stay exactly as planned. Never once the night started.
//
//   Locked doubles / Pick your partner: only 5 teams on 2 courts has a break to give (one team sits each round of the round robin). 4 teams on
//   2 courts play every round (nothing to give: no chip), and 1 court or pools are left as they are. The 5 rounds of the round robin are put in
//   their planned order (the circle method: the team that sits Round 1 is seat 5, then 4, 3, 2, 1), then the tagged teams' rounds go first, in
//   the order they were tagged. Every team sits exactly once, so no team ever sits twice in a row.
//   Americano (rounds with sit-outs): the first round a tagged player sits moves to the front (then the next tagged player's), only when every
//   rule of the night's order still holds (endsFair: the sit limit in a row, fair sit-outs, partners, the last lap). A tag that cannot be given
//   without breaking one is left as it is ("no sit to give").

import { endsFair, type SeatRound, sitLimit } from "./americanoSchedule";

/** One round in play order: its number and who sits it (team ids or player ids). */
export interface SitRound {
  round: number;
  sit: readonly string[];
}

/** The longest run of rounds in a row anyone sits, over rounds in this order. */
export function longestSitRun(rounds: readonly SitRound[]): number {
  const run = new Map<string, number>();
  let best = 0;
  for (const r of rounds) {
    const now = new Set(r.sit);
    for (const k of [...run.keys()]) if (!now.has(k)) run.delete(k);
    for (const k of now) {
      const n = (run.get(k) ?? 0) + 1;
      run.set(k, n);
      best = Math.max(best, n);
    }
  }
  return best;
}

/**
 * THE ORDER: the rounds (in play order) with each tag's first sit moved to the front, in tag order. `keepLast` rounds at the end never move;
 * no order is used whose longest sit run is over `limit` (or over the plan's own, if that is already longer). Returns the new order (round
 * numbers) and, for each tag, the position (1-based) of its first sit in it (absent: no sit could be given).
 */
export function firstSitOrder(
  rounds: readonly SitRound[],
  tags: readonly string[],
  keepLast = 0,
  limit = Infinity,
  ok: (order: number[]) => boolean = () => true,
): { order: number[]; gave: Map<string, number> } {
  const byNum = new Map(rounds.map((r) => [r.round, r]));
  let order = rounds.map((r) => r.round);
  const gave = new Map<string, number>();
  const cap = Math.max(limit, longestSitRun(rounds));
  let front = 0;
  const sits = (round: number, u: string) => byNum.get(round)!.sit.includes(u);
  for (const u of tags) {
    if (gave.has(u)) continue;
    // Already given (two tagged teams or players sit the same round).
    const already = order.slice(0, front).findIndex((r) => sits(r, u));
    if (already >= 0) {
      gave.set(u, already + 1);
      continue;
    }
    const movable = order.slice(
      front,
      Math.max(front, order.length - keepLast),
    );
    for (const c of movable.filter((r) => sits(r, u))) {
      const trial = [
        ...order.slice(0, front),
        c,
        ...order.slice(front).filter((r) => r !== c),
      ];
      if (longestSitRun(trial.map((r) => byNum.get(r)!)) > cap || !ok(trial))
        continue;
      order = trial;
      front++;
      gave.set(u, front);
      break;
    }
  }
  return { order, gave };
}

/** The words on the chip: "sits first", "sits Round 2". */
export const sitWords = (position: number): string =>
  position === 1 ? "sits first" : `sits Round ${position}`;

// ---------------------------------------------------------------------------------------------------------------------
// Locked doubles / Pick your partner: the stored schedule's round robin (5 teams on 2 courts).
// ---------------------------------------------------------------------------------------------------------------------

/** A game of the schedule as the reorder needs it (stored rows and planned games alike). */
export interface SlotGame {
  num: number;
  round: number;
  court: number;
  stage: string;
  a: string;
  b: string;
}

const seatOf = (slot: string): number | null =>
  /^T\d+$/.test(slot) ? Number(slot.slice(1)) : null;

/** The round robin the tags can reorder: 5 teams, rounds 1 to 5 of the pool games, two games each, one team sitting each. Else null. */
export function roundRobinOf(
  games: readonly SlotGame[],
  teamCount: number,
): SitRound[] | null {
  if (teamCount !== 5) return null;
  const pool = games.filter((g) => g.stage === "pool");
  const out: SitRound[] = [];
  for (let r = 1; r <= 5; r++) {
    const list = pool.filter((g) => g.round === r);
    if (list.length !== 2) return null;
    const playing = new Set(list.flatMap((g) => [seatOf(g.a), seatOf(g.b)]));
    const sit = [1, 2, 3, 4, 5].filter((s) => !playing.has(s));
    if (sit.length !== 1 || playing.has(null)) return null;
    out.push({ round: r, sit: [`T${sit[0]}`] });
  }
  return out;
}

/**
 * The round robin's rounds in the planned order (the team sitting Round 1 is seat 5, then 4 ... 1), then the tagged seats' rounds first.
 * Returns each game's new round, court (as it was) and number (the same numbers, in the new play order), in the order given; null when the
 * schedule has no round robin to reorder. With no tag: the planned order (what Publish wrote).
 */
export function reorderRoundRobin<G extends SlotGame>(
  games: readonly G[],
  teamCount: number,
  tagSeats: readonly number[],
): {
  games: (G & { round: number; num: number })[];
  gave: Map<number, number>;
} | null {
  const rr = roundRobinOf(games, teamCount);
  if (!rr) return null;
  const planned = [...rr].sort(
    (x, y) => Number(y.sit[0].slice(1)) - Number(x.sit[0].slice(1)),
  );
  const { order, gave } = firstSitOrder(
    planned,
    tagSeats.map((s) => `T${s}`),
  );
  const newRound = new Map(order.map((r, i) => [r, i + 1]));
  const moved = games.filter(
    (g) => g.stage === "pool" && newRound.has(g.round),
  );
  const nums = moved.map((g) => g.num).sort((x, y) => x - y);
  const inOrder = [...moved].sort(
    (x, y) =>
      newRound.get(x.round)! - newRound.get(y.round)! || x.court - y.court,
  );
  const numOf = new Map(inOrder.map((g, i) => [g, nums[i]]));
  return {
    games: games.map((g) =>
      numOf.has(g)
        ? { ...g, round: newRound.get(g.round)!, num: numOf.get(g)! }
        : { ...g },
    ),
    gave: new Map([...gave].map(([k, v]) => [Number(k.slice(1)), v])),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Americano: the computed night (before its rows are written).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * An Americano night with the tagged players' first sits moved to the front. `games` in play order with their round and pairs; `sits` each
 * round's sitters. Games keep their pairs and courts; rounds and numbers follow the new order. Every rule of the night's order holds in the new
 * order (shared/americanoSchedule.ts endsFair: the sit limit in a row, sit-outs never more than 1 apart, partners never repeated early, everyone
 * plays in the last lap); an order that breaks one is never used. Unchanged with no tag (or nothing could be given).
 */
export function reorderAmericano<
  G extends {
    num: number;
    round: number;
    court: number;
    a: readonly [string, string];
    b: readonly [string, string];
  },
>(
  night: {
    games: readonly G[];
    sits: ReadonlyMap<number, string[]>;
    rounds: number;
  },
  tags: readonly string[],
  everyone: readonly string[],
  onCourt: number,
): { games: G[]; sits: Map<number, string[]>; gave: Map<string, number> } {
  const rounds: SitRound[] = Array.from({ length: night.rounds }, (_, i) => ({
    round: i + 1,
    sit: night.sits.get(i + 1) ?? [],
  }));
  const none = {
    games: [...night.games],
    sits: new Map(night.sits),
    gave: new Map<string, number>(),
  };
  if (!tags.length || !rounds.some((r) => r.sit.length)) return none;
  const ids = [...new Set(everyone)].sort();
  const seat = new Map(ids.map((id, i) => [id, i]));
  const seatRound = (r: number): SeatRound => ({
    sit: (night.sits.get(r) ?? []).map((id) => seat.get(id)!),
    games: night.games
      .filter((g) => g.round === r)
      .map(
        (g) =>
          ({
            court: g.court,
            a: [seat.get(g.a[0])!, seat.get(g.a[1])!],
            b: [seat.get(g.b[0])!, seat.get(g.b[1])!],
          }) as SeatRound["games"][number],
      ),
  });
  const n = ids.length;
  const fairNow = endsFair(
    n,
    onCourt,
    rounds.map((r) => seatRound(r.round)),
  );
  const ok = (order: number[]) =>
    !fairNow || endsFair(n, onCourt, order.map(seatRound));
  const { order, gave } = firstSitOrder(
    rounds,
    tags,
    0,
    sitLimit(n, onCourt),
    ok,
  );
  if (order.every((r, i) => r === i + 1)) return { ...none, gave };
  const newRound = new Map(order.map((r, i) => [r, i + 1]));
  const games = night.games
    .map((g) => ({ ...g, round: newRound.get(g.round) ?? g.round }))
    .sort((x, y) => x.round - y.round || x.court - y.court)
    .map((g, i) => ({ ...g, num: i + 1 }));
  return {
    games,
    sits: new Map(order.map((r, i) => [i + 1, night.sits.get(r) ?? []])),
    gave,
  };
}
