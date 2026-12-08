// Zip 137 (🎾137.walkthrough), PREVIEW ONLY: the 12 stages of the Tournament test page's "Americano walkthrough" (server/tournamentTest.ts calls
// zip137Stage; the same preview-only route, nothing on live). One tap each puts the fake database at that moment of one Americano night, in the order
// Alex walks it on his phone. Nearly every stage is an OLDER stage reused as it was (the night, the clocks, the names); this file only
//   1. renames the night "Americano Classic" and gives it the walkthrough's prices ($20, early $18), and
//   2. rewrites the SEEDED SCORES of the games already in, so every board follows the new ranking (Zip 135: total points, then point
//      difference, then wins; averages per game when games played differ). The old seeds were written wins-first: the same winners 11 to a few.
// The new scores are searched, not typed in: a sheet for the whole night (seeded by the night's id, so a second tap of the same stage gives the
// same night again) where
//   after Round 3  a player with FEWER games played ranks above one with more total points (per-game averages decide, "Uneven games"),
//   after Round 5  every player has played 4 games; two neighbours are level on total points and the point difference splits them (the tie-break),
//                  and a player with fewer wins ranks above one with more (wins and points disagree). Zip 139: Round 5 is now the night's last
//                  (10 players on 2 courts plan 5 even rounds), so this is the final board: "10.0 PPG" twice with the "+0.8 diff" lines,
//   at the end     Vic is first (never Alex), nobody is level at the top, wins and points disagree, and the Overachiever is a fourth player
//                  (not 1st, not 2nd, not Alex) so the Overachiever line reads on its own.
// Nothing here moves money, a switch or live data; the page answers 404 anywhere but a preview.
import type { Ctx } from './context';
import type { requireAdmin } from './auth';
import { americanoNight, pointsTable, slotPair, type PointsRow } from '../shared/americanoSchedule';
import { localParts } from '../shared/time';
import { americanoPlan, ROUND_MINUTES, WARM_UP } from '../shared/tournamentPlan';
import { avgOf, OVERACHIEVER, overTable } from '../shared/overachiever';
import { newId } from './crypto';

export const ZIP137_STAGES = [
  'zip137_s01',
  'zip137_s02',
  'zip137_s03',
  'zip137_s04',
  'zip137_s05',
  'zip137_s06',
  'zip137_s07',
  'zip137_s08',
  'zip137_s09',
  'zip137_s10',
  'zip137_s11',
  'zip137_s12',
] as const;
export type Zip137Stage = (typeof ZIP137_STAGES)[number];
export const isZip137Stage = (s: unknown): s is Zip137Stage => typeof s === 'string' && (ZIP137_STAGES as readonly string[]).includes(s);

/** Zip 139: the walk night's planned rounds (10 players, 2 courts, 2.5 hours; steered to even games: 5, everyone plays 4). */
export const WALK_ROUNDS = americanoPlan(10, 2, 150).rounds;

/** The night's name through the walkthrough (the January night Alex is previewing). */
export const WALK_NAME = 'Americano Classic';
/** Regular and early ticket prices of the walkthrough (cents). */
export const WALK_TICKET_CENTS = 2000;
export const WALK_EARLY_CENTS = 1800;

type Group = Awaited<ReturnType<typeof requireAdmin>>;
type Made = { id?: string } & Record<string, unknown>;
type PlacesFn = () => Promise<{ playerId: string; finish: number | null; avg: number | null }[]>;
export type BeforeEnd = (id: string, places: PlacesFn) => Promise<void>;

export interface Zip137Deps {
  /** An older stage, by the page's own route (it resets the fake tournament first). */
  run: (stage: string, walkDone?: number, walkId?: string) => Promise<Made>;
  /** Zip 77's reveal night (running = 6 seconds after the tap, revealed = 10 minutes ago); `beforeEnd` runs on the scored night before End. */
  reveal: (stage: 'zip77_running' | 'zip77_revealed', beforeEnd: BeforeEnd, walkId: string) => Promise<Made>;
  /** The organizer's player id (never first or second in the walkthrough). */
  organizer: () => Promise<string | null>;
}

// ---------------------------------------------------------------------------------------------------------------------
// The score sheet (pure: tests/zip137-walkthrough.test.ts)
// ---------------------------------------------------------------------------------------------------------------------

export interface WalkGame {
  num: number;
  round: number;
  a: readonly [string, string];
  b: readonly [string, string];
  playTo: number;
}
export type WalkSheet = ReadonlyMap<number, readonly [number, number]>;

/** A small seeded random generator (the same seed always gives the same numbers). */
function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The old order (before Zip 135): wins share first, then point difference, then points, each per game played. */
const winShare = (r: Pick<PointsRow, 'wins' | 'played'>): number => (r.played ? r.wins / r.played : 0);

/** Some higher row has a smaller share of wins than a lower one: the old wins-first order would have put them the other way round. */
export function winsDisagree(rows: readonly PointsRow[], top = 5): boolean {
  const head = rows.slice(0, top).filter((r) => r.played > 0);
  for (let i = 0; i < head.length; i++) for (let j = i + 1; j < head.length; j++) if (winShare(head[i]) < winShare(head[j])) return true;
  return false;
}
/** A player with fewer games played ranks above one with more total points (the per-game average decided). */
export function averagesDecide(rows: readonly PointsRow[], top = 6): boolean {
  const head = rows.slice(0, top).filter((r) => r.played > 0);
  for (let i = 0; i < head.length; i++) for (let j = i + 1; j < head.length; j++) if (head[i].played < head[j].played && head[i].points < head[j].points) return true;
  return false;
}
/** Two neighbours level on total points, split by point difference. */
export function tieBreakShows(rows: readonly PointsRow[], top = 5): boolean {
  for (let i = 0; i < Math.min(top, rows.length - 1); i++) {
    if (rows[i].played > 0 && rows[i].played === rows[i + 1].played && rows[i].points === rows[i + 1].points && rows[i].diff !== rows[i + 1].diff) return true;
  }
  return false;
}

/**
 * The latest round after which every player has played the same number of games; null when there is none. Zip 139: the last round counts too
 * (the walk night now plans 5 even rounds, so its only equal point is the end: the tie the boards explain shows on the End card, the reveal
 * and History).
 */
export function equalRound(games: readonly WalkGame[], ids: readonly string[]): number | null {
  const last = Math.max(...games.map((g) => g.round));
  for (let r = last; r >= 2; r--) {
    const n = new Map(ids.map((id) => [id, 0]));
    for (const g of games) if (g.round <= r) for (const id of [...g.a, ...g.b]) n.set(id, (n.get(id) ?? 0) + 1);
    if (new Set(n.values()).size === 1) return r;
  }
  return null;
}

export interface WalkPeople {
  /** Everyone in the night, in name order. */
  ids: readonly string[];
  vic: string | null;
  organizer: string | null;
}

const ALL = (g: WalkGame) => g;

function scoredGames(games: readonly WalkGame[], sheet: WalkSheet, upto: number) {
  return games
    .filter((g) => g.round <= upto)
    .map((g) => ({ a: g.a, b: g.b, scoreA: sheet.get(g.num)![0], scoreB: sheet.get(g.num)![1] }));
}

/** How many of the walkthrough's pictures this sheet gets right (all of them: the number of checks). */
export function sheetChecks(games: readonly WalkGame[], sheet: WalkSheet, people: WalkPeople): { passed: number; total: number } {
  const last = Math.max(...games.map((g) => g.round));
  let passed = 0;
  let total = 0;
  const check = (ok: boolean) => {
    total++;
    if (ok) passed++;
  };
  // After Round 3: the per-game averages decide.
  check(averagesDecide(pointsTable(people.ids, scoredGames(games, sheet, 3), { final: false })));
  // After the round everyone has sat once (Round 5 on a 10 player night): equal games, a tie-break, wins and points disagree.
  const eqAt = equalRound(games, people.ids);
  check(eqAt !== null);
  const eq = pointsTable(people.ids, scoredGames(games, sheet, eqAt ?? last - 1), { final: false });
  check(tieBreakShows(eq));
  check(winsDisagree(eq));
  check(!people.organizer || eq.findIndex((r) => r.id === people.organizer) >= 3);
  // After the round before the last (the night's Round 7 on, standings hidden from players): wins and points still disagree.
  const pre = pointsTable(people.ids, scoredGames(games, sheet, last - 1), { final: false });
  check(winsDisagree(pre));
  check(!people.organizer || pre.findIndex((r) => r.id === people.organizer) >= 3);
  // The night's end.
  const fin = pointsTable(people.ids, scoredGames(games, sheet, last), { final: true });
  check(winsDisagree(fin, 4));
  check(fin.slice(0, 4).every((r) => !r.tied));
  if (people.vic) check(fin[0].id === people.vic);
  if (people.organizer) check(fin.findIndex((r) => r.id === people.organizer) >= 3);
  const levels = new Map(people.ids.map((id) => [id, 300] as const));
  const over = overTable(
    games.map((g) => ({ a: g.a, b: g.b, scoreA: sheet.get(g.num)![0], scoreB: sheet.get(g.num)![1] })),
    levels,
    people.ids,
  );
  const second = fin[1]?.id;
  const o = over[0];
  check(!!o && avgOf(o) >= 0.8 && (!over[1] || over[1].units < o.units) && o.id !== people.vic && o.id !== second && o.id !== people.organizer);
  return { passed, total };
}

/**
 * The score sheet for a night: a score for every game (the winner's side gets the game's own "play to", the other side less), the first
 * seeded try that gets every check right (else the best one tried). Same night, same sheet.
 */
export function findWalkSheet(games: readonly WalkGame[], people: WalkPeople, seedText: string): { sheet: WalkSheet; passed: number; total: number } {
  const base = hashOf(seedText);
  let best: { sheet: WalkSheet; passed: number; total: number } | null = null;
  for (let trial = 0; trial < 60000; trial++) {
    const next = rng(base + Math.imul(trial, 2654435761));
    const sheet = new Map<number, readonly [number, number]>();
    for (const g of games.map(ALL)) {
      const aWins = next() < 0.5;
      // Mostly close games (so points add up for a loser), some lopsided ones.
      const r = next();
      const lose = Math.min(g.playTo - 1, Math.floor(r < 0.45 ? g.playTo * (0.75 + next() * 0.25) : r < 0.8 ? g.playTo * (0.4 + next() * 0.35) : next() * g.playTo * 0.4));
      sheet.set(g.num, aWins ? [g.playTo, Math.max(0, lose)] : [Math.max(0, lose), g.playTo]);
    }
    const c = sheetChecks(games, sheet, people);
    if (!best || c.passed > best.passed) best = { sheet, ...c };
    if (c.passed === c.total) break;
  }
  return best!;
}

// ---------------------------------------------------------------------------------------------------------------------
// One fixed night for the whole walkthrough
// ---------------------------------------------------------------------------------------------------------------------

/** The preview's 10 fixed names in the order the older Americano stages lock them in. */
export const WALK_NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];

/** The night id a walkthrough tap asked for (set on the request's own copy of ctx, so older stages build THIS night; none: they pick their own). */
export const walkIdOf = (ctx: Ctx): string | undefined => (ctx as Ctx & { walkId?: string }).walkId;
export const withWalkId = (ctx: Ctx, walkId: string): Ctx => ({ ...ctx, walkId }) as Ctx;

/**
 * The night every stage of the walkthrough is: the first fixed id (00000137-...) whose schedule has Vic playing everything but Round 4 (as the
 * older Americano stages want) and whose score sheet gets every check right. Same names, same ids of players, same night on every tap.
 */
export async function pickWalkNight(ctx: Ctx, group: Group): Promise<string> {
  const { results: players } = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1').bind(group.id).all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const locked = WALK_NAMES.filter((n) => idOf.has(n)).map((n) => idOf.get(n)!);
  const vic = idOf.get('Vic') ?? null;
  const alex = idOf.get('Alex') ?? null;
  const sorted = WALK_NAMES.filter((n) => idOf.has(n))
    .sort()
    .map((n) => idOf.get(n)!);
  let fallback = '';
  for (let i = 1; i <= 4000; i++) {
    const id = `00000137-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const night = americanoNight(locked, 2, 150, id);
    if (vic) {
      const sits = [...night.sits.entries()].filter(([, ids]) => ids.includes(vic)).map(([r]) => r);
      if (!(sits.length === 1 && sits[0] === 4)) continue;
    }
    fallback ||= id;
    const games: WalkGame[] = night.games.map((g) => ({ num: g.num, round: g.round, a: g.a, b: g.b, playTo: g.playTo }));
    const found = findWalkSheet(games, { ids: sorted, vic, organizer: alex }, id);
    if (found.passed === found.total) return id;
  }
  return fallback || `00000137-0000-4000-8000-${'1'.padStart(12, '0')}`;
}

/**
 * Every round already played took the table's 16 minutes (after the 10 minute warm-up), so the Time check has nothing to say: the night started `done` rounds and
 * a few minutes ago, each score came in at the end of its round (Court 2 a minute after Court 1). Only the clocks of the games move.
 */
export async function onPace(ctx: Ctx, group: Group, id: string, done: number): Promise<void> {
  if (done < 1) return;
  const now = localParts(ctx.nowMs, group.timezone);
  const nowMin = now.hour * 60 + now.minute;
  // The table's own pace (shared/tournamentPlan.ts): a 10 minute warm-up, then 16 minutes a round to 11; the next round has been on 6 minutes.
  const start = Math.max(0, nowMin - (WARM_UP + done * ROUND_MINUTES[11] + 6));
  const startMs = ctx.nowMs - (nowMin - start) * 60_000;
  const { results } = await ctx.db.prepare('SELECT num, round, court FROM tournament_games WHERE tournament_id = ? AND winner IS NOT NULL').bind(id).all<{ num: number; round: number; court: number }>();
  await ctx.db.batch([
    ctx.db.prepare('UPDATE tournaments SET start_minutes = ?, updated_at = ? WHERE id = ?').bind(start, ctx.nowIso, id),
    ...results.map((g) => {
      const when = new Date(startMs + (WARM_UP + g.round * ROUND_MINUTES[11] - 2 + g.court) * 60_000).toISOString();
      return ctx.db.prepare('UPDATE tournament_games SET claim_at = ?, result_at = ?, updated_at = ? WHERE tournament_id = ? AND num = ?').bind(when, when, when, id, g.num);
    }),
  ]);
}

// ---------------------------------------------------------------------------------------------------------------------
// The stages
// ---------------------------------------------------------------------------------------------------------------------

/** Turns the Overachiever award's switch on if its row is missing (a re-seed from another channel drops it): the same insert Zip 130 uses. */
async function overOn(ctx: Ctx, group: Group) {
  await ctx.db
    .prepare(
      "INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT ?, ?, NULL, ?, 'mark', ? WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark')",
    )
    .bind(newId(), group.id, OVERACHIEVER.task, ctx.nowIso, group.id, OVERACHIEVER.task)
    .run();
}

/** The night's name and prices as the walkthrough tells them: Americano Classic, $20 (early $18), everyone who paid at $18, Alex free. */
async function story(ctx: Ctx, id: string) {
  await ctx.db.batch([
    ctx.db
      .prepare('UPDATE tournaments SET name = ?, ticket_cents = ?, early_cents = ?, early_until = ?, updated_at = ? WHERE id = ?')
      .bind(WALK_NAME, WALK_TICKET_CENTS, WALK_EARLY_CENTS, new Date(ctx.nowMs - 2 * 86_400_000).toISOString(), ctx.nowIso, id),
    ctx.db
      .prepare('UPDATE tournament_tickets SET price_cents = ?, paid_cents = CASE WHEN paid_cents > 0 THEN ? ELSE 0 END WHERE tournament_id = ? AND price_cents > 0')
      .bind(WALK_EARLY_CENTS, WALK_EARLY_CENTS, id),
  ]);
}

/** Rewrites the scores of the games already in (whoever won stays a game with a winner; the numbers are the sheet's). */
export interface WalkWho {
  first: string | null;
  second: string | null;
  over: string | null;
}
export async function walkScores(ctx: Ctx, id: string, organizer: string | null): Promise<{ passed: number; total: number; who: WalkWho } | null> {
  const { results: rows } = await ctx.db
    .prepare("SELECT num, round, slot_a, slot_b, play_to, winner FROM tournament_games WHERE tournament_id = ? AND stage = 'pool' ORDER BY num")
    .bind(id)
    .all<{ num: number; round: number; slot_a: string; slot_b: string; play_to: number; winner: string | null }>();
  const games: WalkGame[] = [];
  for (const r of rows) {
    const a = slotPair(r.slot_a);
    const b = slotPair(r.slot_b);
    if (a && b) games.push({ num: r.num, round: r.round, a, b, playTo: r.play_to });
  }
  if (!games.length) return null;
  const { results: people } = await ctx.db
    .prepare("SELECT p.id, p.display_name FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? AND s.status = 'in' ORDER BY p.display_name")
    .bind(id)
    .all<{ id: string; display_name: string }>();
  const vic = people.find((p) => p.display_name === 'Vic')?.id ?? null;
  const { sheet, passed, total } = findWalkSheet(games, { ids: people.map((p) => p.id), vic, organizer }, id);
  const writes = rows
    .filter((r) => r.winner !== null && sheet.has(r.num))
    .map((r) => {
      const [sa, sb] = sheet.get(r.num)!;
      return ctx.db.prepare("UPDATE tournament_games SET score_a = ?, score_b = ?, winner = ? WHERE tournament_id = ? AND num = ?").bind(sa, sb, sa > sb ? 'a' : 'b', id, r.num);
    });
  if (writes.length) await ctx.db.batch(writes);
  // Who the full night ends with (the page prints it under the stage's button: the names to look for).
  const nameOf = new Map(people.map((p) => [p.id, p.display_name]));
  const ids = people.map((p) => p.id);
  const last = Math.max(...games.map((g) => g.round));
  const fin = pointsTable(ids, scoredGames(games, sheet, last), { final: true });
  const over = overTable(
    games.map((g) => ({ a: g.a, b: g.b, scoreA: sheet.get(g.num)![0], scoreB: sheet.get(g.num)![1] })),
    new Map(ids.map((x) => [x, 300] as const)),
    ids,
  );
  return { passed, total, who: { first: nameOf.get(fin[0]?.id) ?? null, second: nameOf.get(fin[1]?.id) ?? null, over: nameOf.get(over[0]?.id) ?? null } };
}

export async function zip137Stage(ctx: Ctx, group: Group, stage: Zip137Stage, deps: Zip137Deps): Promise<unknown> {
  await overOn(ctx, group);
  const walkId = stage === 'zip137_s01' ? '' : await pickWalkNight(ctx, group);
  // Early bird pricing is ON on live (since Dec 2): every stage shows the early price rows.
  const { setEarlyBirdForAll } = await import('./earlyBird');
  await setEarlyBirdForAll(ctx.db, group.id, true, ctx.nowIso);
  const org = await deps.organizer();
  // The older stage each tap starts from; the night is renamed and its scores rewritten afterwards (the ones that have scores).
  const FROM: Partial<Record<Zip137Stage, string>> = {
    zip137_s02: 'am_before',
    zip137_s03: 'am_before',
    zip137_s04: 'am_round3',
    zip137_s05: 'zip89_am_ahead',
    zip137_s06: 'zip92_slow',
    zip137_s07: 'am_standings', // Zip 139: all but the last round (Round 4 in, Round 5 playing; games played differ)
    zip137_s08: 'am_break',
    zip137_s09: 'zip77_last',
    zip137_s11: 'am_done',
  };
  if (stage === 'zip137_s01') {
    // No tournament at all: the Create form with Early bird pricing on (as on live) and the Overachiever award's switch on.
    const made = await deps.run('none');
    await setEarlyBirdForAll(ctx.db, group.id, true, ctx.nowIso);
    return { ...made, ok: true, stage };
  }
  if (stage === 'zip137_s10' || stage === 'zip137_s12') {
    await deps.run('none'); // the page's own reset first (the reveal builders start from no tournament)
    let who: WalkWho | null = null;
    const made = await deps.reveal(
      stage === 'zip137_s10' ? 'zip77_running' : 'zip77_revealed',
      async (id) => {
        await story(ctx, id);
        who = (await walkScores(ctx, id, org))?.who ?? null;
      },
      walkId,
    );
    return { ...made, stage, who137: who };
  }
  const made = await deps.run(FROM[stage]!, undefined, walkId);
  if (!made.id) return { ...made, stage };
  await story(ctx, made.id);
  if (stage === 'zip137_s02') {
    await signupStory(ctx, group, made.id);
    return { ...made, stage };
  }
  if (stage === 'zip137_s03') return { ...made, stage };
  const scored = await walkScores(ctx, made.id, org);
  // Rounds 1 and 2 at the plan's pace; the fast night (5) and the slow night (6) keep their own clocks.
  // Zip 139: the walk night plans WALK_ROUNDS even rounds (5: everyone plays 4), so the stages after Round 3 follow that count.
  const ON_PACE: Partial<Record<Zip137Stage, number>> = { zip137_s04: 2, zip137_s07: WALK_ROUNDS - 1, zip137_s08: 3, zip137_s09: WALK_ROUNDS - 1, zip137_s11: WALK_ROUNDS };
  const rounds = ON_PACE[stage];
  if (rounds) await onPace(ctx, group, made.id, rounds);
  return { ...made, stage, ...(stage === 'zip137_s11' ? { who137: scored?.who ?? null } : {}) };
}

/**
 * Stage 2: sign-ups open in January. Alex (free), Parker, Rowan, Sage and Wren locked in at the early $18; Vic, Zoe and Quinn signed up and
 * not paid yet ($20 or $18 until 12/31 7 PM, then $20); Christopher Vanderberg and Reese not in. Pay by two days before; nobody has played.
 */
async function signupStory(ctx: Ctx, group: Group, id: string) {
  const tz = group.timezone;
  const { todayKey } = await import('./tournament');
  const { dayKey, dayParts } = await import('../shared/tournament');
  const { zonedTimeToUtc } = await import('../shared/time');
  const today = dayParts(todayKey(ctx.nowMs, tz));
  const plus = (n: number) => {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + n));
    return { key: dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), p: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() } };
  };
  // Early until the 23rd day from today at 7 PM (Dec 8 gives Dec 31), the night 32 days out (Jan 9), Pay by two days before it at 7 PM.
  const early = plus(23).p;
  const night = plus(32);
  const payBy = plus(30).p;
  const at = (p: { year: number; month: number; day: number }) => new Date(zonedTimeToUtc(p.year, p.month, p.day, 19, 0, tz)).toISOString();
  const out = ['Christopher Vanderberg', 'Reese'];
  const unpaid = ['Vic', 'Zoe', 'Quinn'];
  const q = (n: number) => Array.from({ length: n }, () => '?').join(', ');
  await ctx.db.batch([
    ctx.db
      // Zip 139 (Alex): Americano PICKED on Create (format_source 'admin'): no format vote, and the ticket shows Americano from the start.
      .prepare("UPDATE tournaments SET final_date = ?, offered_dates = ?, pay_by = ?, early_until = ?, format = 'americano', format_source = 'admin', updated_at = ? WHERE id = ?")
      .bind(night.key, JSON.stringify([night.key]), at(payBy), at(early), ctx.nowIso, id),
    ctx.db.prepare('UPDATE tournament_signups SET dates = ? WHERE tournament_id = ?').bind(JSON.stringify([night.key]), id),
    ctx.db
      .prepare(`DELETE FROM tournament_tickets WHERE tournament_id = ? AND player_id IN (SELECT id FROM players WHERE group_id = ? AND display_name IN (${q(out.length)}))`)
      .bind(id, group.id, ...out),
    ctx.db
      .prepare(`DELETE FROM tournament_signups WHERE tournament_id = ? AND player_id IN (SELECT id FROM players WHERE group_id = ? AND display_name IN (${q(out.length)}))`)
      .bind(id, group.id, ...out),
    ctx.db
      .prepare(
        `UPDATE tournament_tickets SET place = 'none', place_at = NULL, paid_cents = 0, paid_at = NULL, price_cents = ?, updated_at = ?
         WHERE tournament_id = ? AND player_id IN (SELECT id FROM players WHERE group_id = ? AND display_name IN (${q(unpaid.length)}))`,
      )
      .bind(WALK_TICKET_CENTS, ctx.nowIso, id, group.id, ...unpaid),
  ]);
}
