import { describe, expect, it } from "vitest";
import { americanoNight } from "../shared/americanoSchedule";
import {
  rollCourts,
  startable,
  type LateSpan,
  type RollGame,
  type RollResult,
} from "../shared/rollingCourts";
import { rollCourts as rollBefore } from "./fixtures/rollingCourts-before119";
import { schedule } from "../shared/tournamentSchedule";

// Zip 119 (🎾119.late arrivals): the court order rule with Running late, on the pure function. Whole nights are played minute by minute with
// uneven courts: every game is played exactly once, nobody is ever on two courts, a held game never starts while its team or player is late,
// everyone else may play a later game ahead of a held one (and only a held one), the late team or player keeps its own order, and on They're
// here its first held game goes on the first court that frees while its players are free. With nobody late the rule is the one from before
// (a frozen copy of main's file), game by game.

const STAGE_RANK: Record<string, number> = {
  pool: 0,
  tie: 1,
  semi: 2,
  final: 3,
  third: 3,
};

interface Mark {
  key: string;
  at: number;
  here?: number;
  notComing?: number;
}

interface Played {
  games: RollGame[];
  starts: Map<number, number>;
  courtOf: Map<number, number>;
  last: RollResult;
  /** Every snapshot (time, result) of the night, for the checks. */
  snaps: { now: number; r: RollResult }[];
  end: number;
}

const spansAt = (marks: readonly Mark[], now: number): LateSpan[] =>
  marks
    .filter((m) => m.at <= now)
    .map((m) => {
      const close = [m.here, m.notComing].filter(
        (x): x is number => x !== undefined && x <= now,
      );
      return {
        key: m.key,
        from: m.at,
        until: close.length ? Math.min(...close) : null,
      };
    });

/** Plays a night with Running late marks. `len(court, num)`: minutes on the court it got. Not coming calls the unit's games still to play off. */
function play(
  base: RollGame[],
  courts: number,
  len: (court: number, num: number) => number,
  marks: Mark[] = [],
  playersAt?: (g: RollGame, done: ReadonlySet<number>) => string[],
): Played {
  const games = base.map((g) => ({
    ...g,
    players: [...g.players],
    doneAt: null as number | null,
  }));
  const starts = new Map<number, number>();
  const courtOf = new Map<number, number>();
  const snaps: { now: number; r: RollResult }[] = [];
  let now = 0;
  for (let guard = 0; ; guard++) {
    if (guard > 800) throw new Error("no end");
    // Not coming: the unit's games still to play are called off at that moment (Player left).
    for (const m of marks) {
      if (m.notComing === undefined || m.notComing > now) continue;
      for (const g of games)
        if (
          g.doneAt === null &&
          g.players.includes(m.key) &&
          !starts.has(g.num)
        )
          g.doneAt = m.notComing;
    }
    if (playersAt) {
      const done = new Set(
        games.filter((g) => g.doneAt !== null).map((g) => g.num),
      );
      for (const g of games)
        if (!g.players.length) g.players = playersAt(g, done);
    }
    const spans = spansAt(marks, now);
    const r = rollCourts(games, courts, now, spans);
    snaps.push({ now, r });
    // Nobody on two courts.
    const on = r.onCourt
      .filter((x): x is number => x !== null)
      .flatMap((num) => games.find((g) => g.num === num)!.players);
    expect(new Set(on).size, `double-booked at ${now}`).toBe(on.length);
    // A held game is never on a court.
    for (const num of r.onCourt)
      if (num !== null)
        expect(r.held.has(num), `held game ${num} on a court at ${now}`).toBe(
          false,
        );
    // No court waits while it may start a game (held games aside).
    if (r.onCourt.some((x) => x === null))
      expect(startable(games, r), `idle court at ${now}`).toEqual([]);
    for (const [num, at] of r.startAt) {
      if (!starts.has(num) || starts.get(num) !== Math.max(0, at))
        starts.set(num, Math.max(0, at));
      courtOf.set(num, r.court.get(num)!);
    }
    // A game that stepped off (held) forgets its old start.
    for (const num of [...starts.keys()])
      if (!r.court.has(num)) starts.delete(num);
    const playing = r.onCourt.filter((x): x is number => x !== null);
    const ends = playing.map((num) => ({
      num,
      end: starts.get(num)! + len(r.court.get(num)!, num),
    }));
    const markTimes = marks
      .flatMap((m) => [m.at, m.here, m.notComing])
      .filter((x): x is number => x !== undefined && x > now);
    const next = Math.min(...ends.map((e) => e.end), ...markTimes);
    if (!Number.isFinite(next)) break;
    for (const e of ends)
      if (e.end === next) games.find((g) => g.num === e.num)!.doneAt = next;
    now = next;
  }
  const last = rollCourts(games, courts, Infinity, spansAt(marks, Infinity));
  return {
    games,
    starts,
    courtOf,
    last,
    snaps,
    end: Math.max(0, ...games.map((g) => g.doneAt ?? 0)),
  };
}

/** The checks every night with marks must pass. */
function checkNight(
  p: Played,
  marks: Mark[],
  late: string[] = marks.map((m) => m.key),
) {
  const out = new Set(
    marks.filter((m) => m.notComing !== undefined).map((m) => m.key),
  );
  for (const g of p.games) {
    expect(g.doneAt, `game ${g.num} finished`).not.toBeNull();
    // Played exactly once, on a court: every game but the ones Not coming called off.
    if (!g.players.some((x) => out.has(x)))
      expect(p.starts.has(g.num), `game ${g.num} was played`).toBe(true);
  }
  // A held game never started while late.
  for (const m of marks) {
    const until = m.here ?? m.notComing ?? Infinity;
    for (const g of p.games.filter(
      (x) => x.players.includes(m.key) && p.starts.has(x.num),
    )) {
      const s = p.starts.get(g.num)!;
      expect(
        s >= m.at && s < until,
        `${m.key}: game ${g.num} started at ${s} while late (${m.at} to ${until})`,
      ).toBe(false);
    }
  }
  const byPlayer = new Map<string, RollGame[]>();
  for (const g of p.games)
    for (const x of g.players) byPlayer.set(x, [...(byPlayer.get(x) ?? []), g]);
  const played = (list: RollGame[]) => list.filter((g) => p.starts.has(g.num));
  const byStart = (list: RollGame[]) =>
    [...list]
      .sort(
        (a, b) => p.starts.get(a.num)! - p.starts.get(b.num)! || a.num - b.num,
      )
      .map((g) => g.num);
  for (const [who, list] of byPlayer) {
    // Only a game with a late team or player in it may come later than its place (for the late one itself: one held by ANOTHER late one, after
    // it arrived); every other game keeps its order. So the late team or player keeps its own order.
    const rest = played(list).filter(
      (g) => !g.players.some((x) => x !== who && late.includes(x)),
    );
    expect(
      byStart(rest),
      `${who}: order of the games no other late one is in`,
    ).toEqual(rest.map((g) => g.num));
  }
}

/** On They're here, the unit's first held game starts at the first moment a court is free while its players are all free. */
function checkJumps(
  p: Played,
  m: Mark,
  courts: number,
  allMarks: Mark[] = [m],
) {
  if (m.here === undefined) return;
  const mine = p.games
    .filter((g) => g.players.includes(m.key))
    .sort((a, b) => a.num - b.num);
  const first = mine.find(
    (g) => !(p.starts.has(g.num) && p.starts.get(g.num)! < m.at),
  );
  if (!first) return;
  const start = p.starts.get(first.num)!;
  const busyAt = (who: string, t: number) =>
    p.games.some(
      (g) =>
        g.players.includes(who) &&
        p.starts.has(g.num) &&
        p.starts.get(g.num)! <= t &&
        (g.doneAt ?? Infinity) > t,
    );
  const courtsBusy = (t: number) =>
    p.games.filter(
      (g) =>
        p.starts.has(g.num) &&
        p.starts.get(g.num)! <= t &&
        (g.doneAt ?? Infinity) > t,
    ).length;
  // Every moment from They're here to its start where something finished or the mark closed.
  const moments = [
    m.here,
    ...p.games.map((g) => g.doneAt!).filter((t) => t >= m.here! && t < start),
  ];
  for (const t of moments) {
    const free = first.players.every((x) => !busyAt(x, t));
    const court = courtsBusy(t) < courts;
    // Every earlier game of its four (or two teams) is in or on a court, so it is each one's next game; nobody in it is still late.
    const allNext = first.players.every((x) =>
      p.games
        .filter((g) => g.num < first.num && g.players.includes(x))
        .every(
          (g) =>
            (g.doneAt !== null && g.doneAt <= t) ||
            (p.starts.has(g.num) && p.starts.get(g.num)! <= t),
        ),
    );
    const stillLate = first.players.some((x) =>
      spansAt(allMarks, t).some((s) => s.key === x && s.until === null),
    );
    expect(
      free && court && allNext && !stillLate,
      `${m.key}: game ${first.num} could have started at ${t} (started ${start})`,
    ).toBe(false);
  }
}

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, "0")}`);
const americano = (n: number, courts = 2): RollGame[] =>
  americanoNight(ids(n), courts, 150, `night-${n}`).games.map((g) => ({
    num: g.num,
    round: g.round,
    rank: 0,
    players: [...g.a, ...g.b],
    doneAt: null,
  }));
const uneven = (court: number, num: number) =>
  court === 1 ? 11 + (num % 3) : 15 + ((num * 7) % 5);

/** Locked doubles: the schedule's games, teams as players; a playoff's teams come once the stage before is done. */
function doubles(
  teams: number,
  courts = 2,
): {
  base: RollGame[];
  playersAt: (g: RollGame, done: ReadonlySet<number>) => string[];
} {
  const sched = schedule(teams, courts);
  const base = sched.map((g) => ({
    num: g.num,
    round: g.round,
    rank: STAGE_RANK[g.stage],
    players: g.stage === "pool" ? [g.a, g.b] : ([] as string[]),
    doneAt: null,
  }));
  const playersAt = (g: RollGame, done: ReadonlySet<number>) => {
    const before = base.filter((x) => x.rank < g.rank);
    if (!before.every((x) => done.has(x.num))) return [];
    const s = sched.find((x) => x.num === g.num)!;
    const same = sched.filter(
      (x) => STAGE_RANK[x.stage] === STAGE_RANK[s.stage],
    );
    const i = same.findIndex((x) => x.num === g.num);
    return [`T${i * 2 + 1}`, `T${i * 2 + 2}`];
  };
  return { base, playersAt };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------

describe("zip 119: nobody late is exactly the rule from before (frozen copy of main)", () => {
  const same = (a: ReturnType<typeof rollBefore>, b: RollResult) => {
    expect([...b.court]).toEqual([...a.court]);
    expect([...b.startAt]).toEqual([...a.startAt]);
    expect(b.onCourt).toEqual(a.onCourt);
    expect(b.lastOn).toEqual(a.lastOn);
    expect(b.freeSince).toEqual(a.freeSince);
    expect(b.held.size).toBe(0);
    expect(b.waiting.every((x) => x === null)).toBe(true);
  };
  /** Every step of a whole night, played with the OLD rule, compared with the new one (no marks, and marks for nobody in the night). */
  const night = (
    base: RollGame[],
    courts: number,
    len: (c: number, n: number) => number,
    playersAt?: (g: RollGame, done: ReadonlySet<number>) => string[],
  ) => {
    const games = base.map((g) => ({ ...g, players: [...g.players] }));
    let steps = 0;
    for (let guard = 0; guard < 500; guard++) {
      if (playersAt) {
        const done = new Set(
          games.filter((g) => g.doneAt !== null).map((g) => g.num),
        );
        for (const g of games)
          if (!g.players.length) g.players = playersAt(g, done);
      }
      const old = rollBefore(games, courts);
      same(old, rollCourts(games, courts));
      same(old, rollCourts(games, courts, Infinity, []));
      // A mark for someone who is not in the night changes nothing either.
      const ghost = rollCourts(games, courts, Infinity, [
        { key: "nobody", from: 0, until: null },
      ]);
      expect([...ghost.court]).toEqual([...old.court]);
      expect(ghost.onCourt).toEqual(old.onCourt);
      steps++;
      const playing = old.onCourt.filter((x): x is number => x !== null);
      if (!playing.length) break;
      const ends = playing.map((num) => ({
        num,
        end: Math.max(0, old.startAt.get(num)!) + len(old.court.get(num)!, num),
      }));
      const next = Math.min(...ends.map((e) => e.end));
      for (const e of ends)
        if (e.end === next) games.find((g) => g.num === e.num)!.doneAt = next;
    }
    return steps;
  };
  for (const n of [6, 8, 9, 10, 11, 12, 13, 14, 16]) {
    for (const courts of [1, 2]) {
      it(`Americano ${n} players, ${courts} court${courts === 1 ? "" : "s"}: every step identical`, () => {
        expect(night(americano(n, courts), courts, uneven)).toBeGreaterThan(3);
        expect(night(americano(n, courts), courts, () => 14)).toBeGreaterThan(
          3,
        );
      });
    }
  }
  for (const teams of [3, 4, 5, 6, 7, 8]) {
    for (const courts of [1, 2]) {
      it(`Locked doubles ${teams} teams, ${courts} court${courts === 1 ? "" : "s"}: every step identical`, () => {
        const { base, playersAt } = doubles(teams, courts);
        expect(night(base, courts, uneven, playersAt)).toBeGreaterThan(2);
      });
    }
  }
  it("saved courts, breaks and a tie game: identical", () => {
    const base = americano(10);
    const games = base.map((g, i) =>
      i < 4
        ? {
            ...g,
            doneAt: 10 + i,
            pin: { court: (i % 2) + 1, at: i < 2 ? 0 : 10 + i - 2 },
          }
        : g.round === 3
          ? { ...g, from: 40 }
          : g,
    );
    for (const now of [0, 20, 39, 41, Infinity])
      same(rollBefore(games, 2, now), rollCourts(games, 2, now));
  });
});

describe("zip 119: the 5 team example (The Cold Open shape: 5 teams, 2 courts)", () => {
  // Seats as the published teams card: 1 Net Ninjas, 2 Third Shot Gang, 3 Kitchen Crew, 4 Dill With It, 5 Dink Dynasty.
  const NAMES: Record<string, string> = {
    T1: "Net Ninjas",
    T2: "Third Shot Gang",
    T3: "Kitchen Crew",
    T4: "Dill With It",
    T5: "Dink Dynasty",
  };
  const { base, playersAt } = doubles(5);
  const game = (a: string, b: string) =>
    base.find((g) => g.players.includes(a) && g.players.includes(b))!;
  const label = (num: number) => {
    const g = base.find((x) => x.num === num)!;
    return g.players.length
      ? `${NAMES[g.players[0]]} vs ${NAMES[g.players[1]]}`
      : `game ${num}`;
  };

  it("Round 1 is as Alex wrote it", () => {
    const r1 = base.filter((g) => g.round === 1).map((g) => label(g.num));
    expect(r1).toEqual([
      "Net Ninjas vs Dill With It",
      "Third Shot Gang vs Kitchen Crew",
    ]);
    expect(
      base.filter((g) => g.round === 1).flatMap((g) => g.players),
    ).not.toContain("T5");
  });

  it("Third Shot Gang late: Court 1 starts Net Ninjas vs Dill With It, Court 2 starts Kitchen Crew vs Dink Dynasty (Dink Dynasty loses its break)", () => {
    const r = rollCourts(base, 2, 0, [{ key: "T2", from: 0, until: null }]);
    expect(r.onCourt.map((x) => (x === null ? null : label(x)))).toEqual([
      "Net Ninjas vs Dill With It",
      "Kitchen Crew vs Dink Dynasty",
    ]);
    expect(r.held.has(game("T2", "T3").num)).toBe(true);
  });

  it("marked late after the night started (their game already on Court 2 with no score): it steps off and Kitchen Crew vs Dink Dynasty takes Court 2", () => {
    // The night opened at 0 with both Round 1 games on their courts (saved); the pin of the held game is cleared by the mark (server), but the
    // rule steps it off even with its pin still there.
    const games = base.map((g) =>
      g.round === 1 ? { ...g, pin: { court: g.num === 1 ? 1 : 2, at: 0 } } : g,
    );
    const r = rollCourts(games, 2, 2, [{ key: "T2", from: 2, until: null }]);
    expect(r.onCourt.map((x) => (x === null ? null : label(x)))).toEqual([
      "Net Ninjas vs Dill With It",
      "Kitchen Crew vs Dink Dynasty",
    ]);
    expect(r.startAt.get(game("T3", "T5").num)).toBe(2);
    expect(r.court.has(game("T2", "T3").num)).toBe(false);
  });

  it("They are here: their held game goes first when a court frees, the next free game on the other court; everyone plays every game", () => {
    // Court 1 takes 12 minutes a game, Court 2 15. They arrive at minute 10.
    const len = (c: number) => (c === 1 ? 12 : 15);
    const marks: Mark[] = [{ key: "T2", at: 0, here: 10 }];
    const p = play(base, 2, len, marks, playersAt);
    checkNight(p, marks);
    checkJumps(p, marks[0], 2);
    const held = game("T2", "T3");
    // Court 1 frees at 12 (Net Ninjas vs Dill With It): Third Shot Gang vs Kitchen Crew cannot start (Kitchen Crew still on Court 2 until 15),
    // nothing else may start; at 15 Kitchen Crew is free: the held game goes on first.
    expect(p.starts.get(game("T1", "T4").num)).toBe(0);
    expect(p.starts.get(game("T3", "T5").num)).toBe(0);
    expect(p.starts.get(held.num)).toBe(15);
    expect(p.courtOf.get(held.num)).toBe(1);
    // And the next free game goes on the other court as soon as one may start there (no court waits while a game it may start exists).
    const later = [...p.starts]
      .filter(([num, t]) => t > 15 && p.courtOf.get(num) === 2)
      .sort((a, b) => a[1] - b[1]);
    expect(later.length).toBeGreaterThan(0);
    // Every team still plays every round robin game (4 each).
    for (const k of ["T1", "T2", "T3", "T4", "T5"])
      expect(
        p.games.filter(
          (g) => g.rank === 0 && g.players.includes(k) && p.starts.has(g.num),
        ),
      ).toHaveLength(4);
  });

  it("Not coming: their games still to play are called off, the rest of the night plays on", () => {
    const marks: Mark[] = [{ key: "T2", at: 0, notComing: 20 }];
    const p = play(base, 2, uneven, marks, playersAt);
    checkNight(p, marks);
    expect(
      p.games.filter(
        (g) => g.rank === 0 && g.players.includes("T2") && p.starts.has(g.num),
      ),
    ).toHaveLength(0);
    expect(
      p.games
        .filter((g) => g.rank === 0 && !g.players.includes("T2"))
        .every((g) => p.starts.has(g.num)),
    ).toBe(true);
  });

  it("refresh or another phone: the same answer from the same marks", () => {
    const marks: Mark[] = [{ key: "T2", at: 0, here: 10 }];
    const p = play(base, 2, uneven, marks, playersAt);
    const again = rollCourts(p.games, 2, Infinity, spansAt(marks, Infinity));
    expect([...again.court]).toEqual([...p.last.court]);
    expect([...again.startAt]).toEqual([...p.last.startAt]);
  });
});

describe("zip 119: Locked doubles nights with late teams (uneven courts)", () => {
  const cases: {
    name: string;
    teams: number;
    courts: number;
    marks: Mark[];
  }[] = [
    {
      name: "4 teams, one late team (one court sits until they come)",
      teams: 4,
      courts: 2,
      marks: [{ key: "T2", at: 0, here: 20 }],
    },
    {
      name: "4 teams on 1 court, one late team",
      teams: 4,
      courts: 1,
      marks: [{ key: "T1", at: 0, here: 15 }],
    },
    {
      name: "3 teams on 1 court, one late team",
      teams: 3,
      courts: 1,
      marks: [{ key: "T1", at: 0, here: 9 }],
    },
    {
      name: "5 teams, two late teams",
      teams: 5,
      courts: 2,
      marks: [
        { key: "T2", at: 0, here: 14 },
        { key: "T4", at: 0, here: 30 },
      ],
    },
    {
      name: "5 teams, the same team late twice",
      teams: 5,
      courts: 2,
      marks: [
        { key: "T3", at: 0, here: 8 },
        { key: "T3", at: 30, here: 50 },
      ],
    },
    {
      name: "5 teams, late then not coming",
      teams: 5,
      courts: 2,
      marks: [{ key: "T5", at: 0, notComing: 25 }],
    },
    {
      name: "5 teams, marked late mid-night (game on court), then here",
      teams: 5,
      courts: 2,
      marks: [{ key: "T1", at: 13, here: 40 }],
    },
    {
      name: "6 teams, pools (the semifinals wait for the late team)",
      teams: 6,
      courts: 2,
      marks: [{ key: "T4", at: 0, here: 35 }],
    },
    {
      name: "8 teams, pools, two late teams",
      teams: 8,
      courts: 2,
      marks: [
        { key: "T1", at: 0, here: 12 },
        { key: "T6", at: 0, here: 28 },
      ],
    },
    {
      name: "8 teams, pools, late then not coming",
      teams: 8,
      courts: 2,
      marks: [{ key: "T7", at: 0, notComing: 18 }],
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const { base, playersAt } = doubles(c.teams, c.courts);
      const p = play(base, c.courts, uneven, c.marks, playersAt);
      checkNight(p, c.marks);
      for (const m of c.marks) checkJumps(p, m, c.courts, c.marks);
      // Playoffs only after every pool game is in (a late team can stall the night: no cutoff).
      for (const g of p.games.filter(
        (x) => x.rank > 0 && p.starts.has(x.num),
      )) {
        for (const b of p.games.filter((x) => x.rank === 0))
          expect(
            b.doneAt!,
            `${c.name}: playoff ${g.num} after pool ${b.num}`,
          ).toBeLessThanOrEqual(p.starts.get(g.num)!);
      }
    });
  }

  it("pools: while a team is late the semifinals cannot start, whatever else is done", () => {
    const { base } = doubles(6);
    // Every pool game done but the late team's last one.
    const late = "T1";
    const lastOfLate = Math.max(
      ...base.filter((g) => g.players.includes(late)).map((g) => g.num),
    );
    const games = base.map((g) =>
      g.rank === 0 && g.num !== lastOfLate
        ? { ...g, doneAt: g.num }
        : g.rank > 0
          ? { ...g, players: [`T${g.num}`, `T${g.num + 10}`] }
          : g,
    );
    const r = rollCourts(games, 2, 100, [{ key: late, from: 0, until: null }]);
    expect(r.onCourt).toEqual([null, null]);
    expect(r.held.has(lastOfLate)).toBe(true);
    // The court shows the held game waiting.
    expect(r.waiting).toContain(lastOfLate);
  });

  it("a held game is shown waiting on the court it stepped off (picture 3: 4 teams, Court 1)", () => {
    const { base } = doubles(4);
    const games = base.map((g) =>
      g.round === 1 ? { ...g, pin: { court: g.num, at: 0 } } : g,
    );
    const late = games[0].players[1];
    const r = rollCourts(games, 2, 1, [{ key: late, from: 1, until: null }]);
    expect(r.onCourt).toEqual([null, 2]);
    expect(r.waiting).toEqual([1, null]);
    // They're here: the game goes back on that court at once.
    const back = rollCourts(games, 2, 3, [{ key: late, from: 1, until: 3 }]);
    expect(back.onCourt).toEqual([1, 2]);
    expect(back.startAt.get(1)).toBe(3);
    expect(back.held.size).toBe(0);
  });
});

describe("zip 119: Americano nights with late players (uneven courts)", () => {
  const cases: { n: number; courts: number; marks: Mark[] }[] = [
    { n: 6, courts: 2, marks: [{ key: "p02", at: 0, here: 20 }] },
    {
      n: 6,
      courts: 2,
      marks: [
        { key: "p02", at: 0, here: 12 },
        { key: "p05", at: 0, here: 30 },
      ],
    },
    { n: 8, courts: 2, marks: [{ key: "p03", at: 0, here: 16 }] },
    {
      n: 8,
      courts: 2,
      marks: [
        { key: "p01", at: 0, here: 16 },
        { key: "p08", at: 0, here: 40 },
      ],
    },
    { n: 8, courts: 1, marks: [{ key: "p04", at: 0, here: 25 }] },
    { n: 10, courts: 2, marks: [{ key: "p06", at: 0, here: 18 }] },
    {
      n: 10,
      courts: 2,
      marks: [
        { key: "p02", at: 0, here: 14 },
        { key: "p09", at: 5, here: 45 },
      ],
    },
    { n: 10, courts: 2, marks: [{ key: "p07", at: 0, notComing: 30 }] },
    {
      n: 12,
      courts: 2,
      marks: [
        { key: "p01", at: 0, here: 20 },
        { key: "p12", at: 0, here: 20 },
      ],
    },
  ];
  for (const c of cases) {
    it(`${c.n} players, ${c.courts} court${c.courts === 1 ? "" : "s"}, ${c.marks.length} late${c.marks.some((m) => m.notComing) ? " (not coming)" : ""}`, () => {
      const base = americano(c.n, c.courts);
      const p = play(base, c.courts, uneven, c.marks);
      checkNight(p, c.marks);
      for (const m of c.marks) checkJumps(p, m, c.courts, c.marks);
      // Partners never change: the same games (the same four in each).
      expect(p.games.map((g) => g.players.join(","))).toEqual(
        base.map((g) => g.players.join(",")),
      );
    });
  }

  it("10 players: the late player joins the next free game, not only at the next round", () => {
    const base = americano(10);
    const late = base[0].players[0];
    const marks: Mark[] = [{ key: late, at: 0, here: 5 }];
    const p = play(base, 2, uneven, marks);
    const first = base.find((g) => g.players.includes(late))!;
    // Their Round 1 game starts as soon as a court frees with its four free (before Round 2 is over).
    const r2end = Math.max(
      ...p.games.filter((g) => g.round === 2).map((g) => g.doneAt!),
    );
    expect(p.starts.get(first.num)!).toBeLessThan(r2end);
  });
});
