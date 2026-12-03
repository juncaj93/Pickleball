// Zip 89 (🎾89.smart pacing): THE LIVE PACE and THE BONUS OFFER, pure (the server's two night views call it; tests/zip89-pacing.test.ts and the
// whole-night simulations, tests/zip89-pacing-sim.test.ts, check it). Alex, Nov 24: plan honestly (shared/tournamentPlan.ts: 20 minutes a round
// to 11, 20 minutes kept free at the end); when the night clearly runs fast, offer ONE bonus round EARLY (never a surprise round at the end);
// leftover time is free play.
//
//   THE PACE   the average length of the rounds fully scored so far, counted from the real start (Start now included) to when the last of them
//              got its last score, as minutes for a round to 11: a round played to 9 or 7 counts against its own table time (16 or 13), so a
//              night of shorter games is measured fairly. Never under PACE_FLOOR (12 minutes a round to 11 since Zip 118; Zip 97 had 12, Zip 105 14), so one lucky round never
//              over-promises.
//   THE OFFER  after a round is fully scored, ONE bonus is offered when ALL of this holds:
//                a. everything still to play (whole rounds; a round in progress counts as at most half done) plus the bonus, at the pace,
//                   ends at least BONUS_SPARE (20) minutes before the booked end; rounds the Time check can never shorten (playoffs) and
//                   the bonus itself count at the table's time at least (review: a night that slows down after a bonus can still finish);
//                b. at least 2 PLANNED pool / round robin rounds are still to play (a bonus round is never counted as planned, so an offer
//                   never comes near the end); a Locked doubles best of 3 Final (two playoff games the Time check can never shorten) needs 3;
//                c. the night is on (started, not over), not paused, not behind (the Time check wins over bonuses: no offer while it asks
//                   for shorter games or shorter games are in force), and nobody is mid "Player left".
//              The organizer decides: nothing is ever added by itself. One offer at a time, at most one bonus per scored round (after a
//              bonus is added, the next offer waits for another round to be fully scored); it goes away when (b) closes and can come back
//              after a later round while the pace still allows.
//
// Zip 118 (Alex, Dec 1: The Cold Open ran fast but got one offer, and scores came in late, some a whole round late):
//   THE PACE FROM THE WHOLE NIGHT (nightPace): the minutes from the real start to NOW (less the warm-up and the breaks as taken), against the
//              work done: every round fully finished, plus the rounds in progress by how far along their games are (a game on a court counts
//              its minutes there against its table time, up to all of it; a decided game all of it). One late score no longer freezes the
//              pace: the game it belongs to counts as played once its table time has passed, and the round after it counts as it is played.
//              The servers read this for the offer AND the Time check (measuredPace and livePace stay for their tests only).
//   THE OFFER  everything still to play is counted from NOW, each round by the part of it still to play. The offer still comes only right after a
//              round is fully scored (any round, in any order: rolling courts can finish Round 4 before a late score closes Round 3), one per
//              scored round, and it REPEATS: after every fully scored round while the night is still ahead (Locked doubles: one more round
//              until the playoffs start; Americano: one more round while 2 rounds, planned or added, are still to play).
import { BREAK_MINUTES, END_BUFFER, PLAYOFF_MINUTES, ROUND_MINUTES } from './tournamentPlan';

/** The fastest a round to 11 is ever assumed to be, whatever the measured pace (minutes). Zip 118: 12 (with the 16 minute table; Zip 97 had 12 at
 *  17, Zip 105 14 at 20): a fast night may finish fuller (Alex). */
export const PACE_FLOOR = 12;
/** Minutes of court time that must still be free after the night with the bonus in it (the base plan keeps the same). */
export const BONUS_SPARE = END_BUFFER;
/** Zip 118: an offer also leaves this many minutes on top of the spare, so the Time check (which keeps the 20) never asks for shorter games right
 *  after an offer was taken, when the pace moves a little. */
export const OFFER_MARGIN = 5;
/** Zip 118 (Alex, Dec 3, the safer option): an offer must also fit if every game still to play slows to 20 minutes a game to 11: a round of
 *  22 with the score and the court change (the table's 16 counts them too). */
export const SAFE_PACE = 22;
/** Planned pool / round robin rounds that must still be left to play for an offer (Americano; Locked doubles' semifinals and best of 3 need
 *  more, below). Zip 97 (Alex): Locked doubles' ONE MORE ROUND ROBIN ROUND needs none: it can come after any fully scored pool round until the
 *  playoffs start (PaceInput.minLeft 0; the server offers it only while no playoff game has started). */
export const BONUS_MIN_LEFT = 2;
/** The table's minutes for a REGULAR round to 11: the pace is told in these (Zip 97: 17; Zip 105: 20 again, the same as a playoff round, PLAYOFF_MINUTES). */
const FULL = ROUND_MINUTES[11];

/** One round of the night as the pace sees it. */
export interface PaceRound {
  round: number;
  /** A planned pool / round robin round (an Americano round of the plan; never a bonus round, never a playoff). */
  planned: boolean;
  done: boolean;
  /** Minutes after midnight (the night's day) of its last result, once done. */
  doneAt?: number;
  /** Its table minutes at the length it is played to (shared/tournamentPlan.ts ROUND_MINUTES, a playoff PLAYOFF_MINUTES; a regular round to 11
   *  when not given). */
  minutes?: number;
  /** The Time check can never shorten it (a playoff round): the offer counts it at the table's time at least, never faster. */
  fixed?: boolean;
  /** Zip 89: minutes before it that were not play (Round 1: the warm-up; after a break: the break as taken). The pace never counts them. */
  pauseBefore?: number;
  /** Zip 118: a round not fully scored yet: the share of it played so far (0 to 1). Missing: from `games` below, else 0. */
  credit?: number;
  /** Zip 118: the round's games, how many are decided, and the minutes each undecided game has been on a court (Round 1 after its warm-up). The
   *  share played is worked out from them at the night's own speed (shareAt). */
  games?: {
    total: number;
    decided: number;
    onCourt: readonly number[];
    /** Every game of the round that has been on a court: from when it counts (minutes after midnight; Round 1 after the warm-up, a late score's
     *  next game from when the court was due free) and its result (null while it is played). The recent pace reads them. */
    spans?: readonly { from: number; end: number | null }[];
    /** Zip 118 (review): the games of the round that are really played (not skipped: a team left). The recent pace shares a round's work among
     *  them only (a skipped game never takes court time). Missing: `total`. */
    played?: number;
    /** Zip 118 (review): tie games (Game A, Game B) played beside this round: court time that is no round's work. While one was on a court in
     *  the recent window, the recent pace is not read (the whole night's is). */
    ties?: readonly { from: number; end: number | null }[];
    /** Zip 118: the same, read leniently for the Time check only (a late score's benefit of the doubt: pendingLate, provisional carries). */
    lenient?: { onCourt: readonly number[]; spans: readonly { from: number; end: number | null }[] };
  };
}

/** What the bonus is ('round' Americano; 'semis' Locked doubles 4 and 5 teams; 'bestOf3' the Final). How many rounds it adds to the night. */
export type BonusKind = 'round' | 'semis' | 'bestOf3';
export const BONUS_ROUNDS: Record<BonusKind, number> = { round: 1, semis: 1, bestOf3: 2 };

export interface PaceInput {
  rounds: readonly PaceRound[];
  /** The real start (Start now's tap when earlier) and the booked end, minutes after midnight. */
  startMin: number;
  endMin: number;
  nowMin: number;
  /** The bonus the night would get next (null: none left for this night). */
  kind: BonusKind | null;
  /** The table minutes the bonus adds (an Americano round at the plan's length; semifinals a round to 11; best of 3 two games to 11). */
  bonusMinutes?: number;
  started: boolean;
  over: boolean;
  paused: boolean;
  /** The Time check asks for shorter games, or shorter games are in force, or the night is behind its plan. */
  behind: boolean;
  /** A "Player left" is not finished. */
  leftOpen: boolean;
  /** When the last bonus was added (minutes after midnight), if any: ONE offer per round, so none until a round is fully scored after it. */
  lastBonusAt?: number | null;
  /** The bonus adds playoff games, which the Time check never shortens (Locked doubles): it needs more planned rounds left. */
  fixedBonus?: boolean;
  /** Zip 97: planned pool rounds that must still be left for this offer, in place of the usual rule (Locked doubles' one more round: 0). */
  minLeft?: number;
  /** Zip 89: a night where nobody sits has a 5 minute break after every 2nd round (the estimate counts the ones still to come). */
  breaks?: boolean;
  /** Zip 89: a break is on now (no offer during a break), and the minutes of it still to run. */
  onBreak?: number;
  /** Zip 118 (Americano's repeating offers): `minLeft` counts every round still to play (added rounds too), not only the planned ones. */
  countAdded?: boolean;
  /** Zip 118: the planned length of the night's shortest games (the Time check may shorten every pool round not yet on a court to it). */
  shortest?: number;
}

export interface PaceResult {
  /** Rounds fully scored from Round 1 on (rounds after a round still open do not count yet). */
  done: number;
  /** The measured pace (minutes for a round to 11, floor included), or null before the first round is in. */
  pace: number | null;
  /** When everything still to play plus the bonus would end (minutes after midnight), or null. */
  finishWithBonus: number | null;
  /** Planned pool rounds still to play. */
  plannedLeft: number;
  /** The offer, or null. `key` names this exact moment (a tap on an offer that has changed since is refused). */
  offer: { kind: BonusKind; key: string } | null;
}

const tableOf = (r: PaceRound) => r.minutes ?? FULL;
const isDone = (r: PaceRound) => r.done && r.doneAt !== undefined;

/** Zip 118: the share of a round played so far, its games on a court counted at `scale` (the night's speed: 1 is the table's), each at most whole. */
export function shareAt(r: PaceRound, scale: number): number {
  if (isDone(r)) return 1;
  if (r.games && r.games.total > 0) {
    const t = tableOf(r) * Math.max(0.01, scale);
    return Math.max(0, Math.min(1, (r.games.decided + r.games.onCourt.reduce((sum, m) => sum + Math.max(0, Math.min(1, m / t)), 0)) / r.games.total));
  }
  return Math.max(0, Math.min(1, r.credit ?? 0));
}

/**
 * Zip 118: THE PACE FROM THE WHOLE NIGHT. Play minutes (start to now, less the warm-up and the breaks as taken) against the work done (each round's
 * table minutes times the share of it played), as minutes for a round to 11, never under PACE_FLOOR. The games on a court count at the speed of the
 * rounds already scored (the table's before the first), so the pace holds still while a round is played at that speed and rises at once when it
 * runs longer. `done`: rounds fully scored (any order); `lastAt`: the latest of their last scores; `counted`: rounds fully scored or run past
 * their time (the Time check may read a pace from the first such round, so Round 1 running long is caught before it is scored); `share`: each
 * round's share played (the Time check counts the same). Null pace while nothing is counted.
 */
export function nightPace(
  rounds: readonly PaceRound[],
  startMin: number,
  nowMin: number,
  /** Zip 118: read each round's `games.lenient` (the Time check); the offer never does. */
  lenient = false,
): { done: number; counted: number; lastAt: number; pace: number | null; whole: number | null; share: Map<number, number> } {
  const list = [...rounds]
    .sort((a, b) => a.round - b.round)
    .map((r) => (lenient && r.games?.lenient ? { ...r, games: { ...r.games, onCourt: r.games.lenient.onCourt, spans: r.games.lenient.spans } } : r));
  let done = 0;
  let lastAt = -Infinity;
  let doneWork = 0;
  let donePaused = 0;
  for (const r of list)
    if (isDone(r)) {
      done++;
      lastAt = Math.max(lastAt, r.doneAt!);
      doneWork += tableOf(r);
      donePaused += r.pauseBefore ?? 0;
    }
  // The speed of the rounds fully scored (to the last of their scores), for the games still on a court.
  const scale0 = done ? Math.max(PACE_FLOOR / FULL, Math.max(0, lastAt - startMin - donePaused) / doneWork) : 1;
  const share = new Map(list.map((r) => [r.round, shareAt(r, scale0)]));
  const work = list.reduce((m, r) => m + tableOf(r) * share.get(r.round)!, 0);
  const counted = list.filter((r) => share.get(r.round)! >= 1).length;
  if (counted === 0 || work <= 0) return { done, counted, lastAt, pace: null, whole: null, share };
  // A pause counts once the round after it began (or is next: the break on now, as taken so far). Round 1's warm-up always.
  let paused = 0;
  let prevDone = true;
  for (const r of list) {
    if (share.get(r.round)! > 0 || prevDone) paused += r.pauseBefore ?? 0;
    prevDone = isDone(r);
  }
  const whole = Math.max(PACE_FLOOR, (Math.max(0, nowMin - startMin - paused) / work) * FULL);
  const recent = recentPace(list, startMin, nowMin, scale0);
  return { done, counted, lastAt, pace: recent !== null ? Math.max(whole, recent) : whole, whole, share };
}

/** Zip 118: minutes of the recent window (two rounds to 11 at the table). */
export const RECENT_WINDOW = 2 * ROUND_MINUTES[11];

/**
 * Zip 118: THE RECENT PACE, the same measure over the last RECENT_WINDOW minutes only (the work its games did in the window against the play
 * minutes in it), so a night that starts fast and then slows down is seen within a round or so (the whole night's average would lag; Zips 89 to 92
 * read the latest round alone for this, which a late score made look 25 minutes long). Null until the window is all inside the night's play, or
 * when no game has `spans`.
 */
export function recentPace(rounds: readonly PaceRound[], startMin: number, nowMin: number, scale = 1): number | null {
  const from = nowMin - RECENT_WINDOW;
  const warm = rounds.find((r) => r.round === 1)?.pauseBefore ?? 0;
  if (from < startMin + warm) return null;
  let any = false;
  let work = 0;
  const shareAtT = (sp: { from: number; end: number | null }, table: number, at: number) =>
    sp.end !== null && sp.end <= at ? 1 : sp.from <= at ? Math.min(1, (at - sp.from) / (table * Math.max(0.01, scale))) : 0;
  for (const r of rounds) {
    const g = r.games;
    if (g?.ties?.some((x) => x.from < nowMin && (x.end === null || x.end > from))) return null;
    const n = g?.played ?? g?.total ?? 0;
    if (!g?.spans || !n) continue;
    any = true;
    for (const sp of g.spans) work += ((shareAtT(sp, tableOf(r), nowMin) - shareAtT(sp, tableOf(r), from)) * tableOf(r)) / n;
  }
  if (!any || work <= 0.5) return null;
  // The breaks taken inside the window are not play (a break before round r runs from the round before it fully scored).
  const byRound = new Map(rounds.map((r) => [r.round, r]));
  let paused = 0;
  for (const r of rounds) {
    if (r.round === 1 || !r.pauseBefore) continue;
    const d = byRound.get(r.round - 1)?.doneAt;
    if (d === undefined) continue;
    paused += Math.max(0, Math.min(nowMin, d + r.pauseBefore) - Math.max(from, d));
  }
  const play = RECENT_WINDOW - paused;
  if (play < RECENT_WINDOW / 2) return null;
  return Math.max(PACE_FLOOR, (play / work) * FULL);
}

/** THE PACE alone: rounds fully scored from Round 1 on, when the last of them got its last result, and the pace (null before Round 1 is in). */
export function measuredPace(rounds: readonly PaceRound[], startMin: number): { done: number; lastAt: number; pace: number | null; latest: number | null } {
  const list = [...rounds].sort((a, b) => a.round - b.round);
  let done = 0;
  let lastAt = -Infinity;
  let table = 0;
  // The latest full round alone (minutes for a round to 11), so the Time check sees a night slowing down at once (review: the average lags).
  let latest: number | null = null;
  let paused = 0;
  for (const r of list) {
    if (!r.done || r.doneAt === undefined) break;
    done++;
    table += tableOf(r);
    paused += r.pauseBefore ?? 0;
    const from = (Number.isFinite(lastAt) ? lastAt : startMin) + (r.pauseBefore ?? 0);
    latest = (Math.max(0, r.doneAt - from) / tableOf(r)) * FULL;
    lastAt = Math.max(lastAt, r.doneAt);
  }
  if (done === 0 || !Number.isFinite(lastAt) || table <= 0) return { done, lastAt, pace: null, latest: null };
  // Zip 89: the warm-up and the breaks are not play: the pace is the play time only.
  return { done, lastAt, pace: Math.max(PACE_FLOOR, (Math.max(0, lastAt - startMin - paused) / table) * FULL), latest };
}

/**
 * Zip 92 (🎾91's dry run): THE PACE AS THE TIME CHECK READS IT, live. As measuredPace, and the round being played counts as finished NOW once it
 * has run longer than its table time (from the end of the round before it, after its warm-up or break): so on a slow night the estimate rises
 * minute by minute while a round runs long, and nothing jumps when that round's last score comes in (it then reads the same). A round still
 * inside its table time changes nothing. The bonus offer keeps measuredPace (only rounds really scored).
 */
export function livePace(rounds: readonly PaceRound[], startMin: number, nowMin: number): ReturnType<typeof measuredPace> {
  const list = [...rounds].sort((a, b) => a.round - b.round);
  const m = measuredPace(list, startMin);
  const cur = list.find((r) => !r.done || r.doneAt === undefined);
  if (!cur) return m;
  const from = (m.done ? m.lastAt : startMin) + (cur.pauseBefore ?? 0);
  if (nowMin - from <= tableOf(cur)) return m;
  return measuredPace(
    list.map((r) => (r === cur ? { ...r, done: true, doneAt: nowMin } : r)),
    startMin,
  );
}

/** Zip 118: one game on a court, for lateCarry (times in ms; `start` after Round 1's warm-up; `end` its result, null while it is played). */
export interface CourtGame {
  num: number;
  round: number;
  court: number;
  start: number;
  end: number | null;
  /** Its table minutes at the length it is played to. */
  table: number;
}

/** Zip 118: a held-back game scored within this share of its table time after it went on its court was already played when it went on. */
export const QUICK_SHARE = 0.5;

/**
 * Zip 118 (late scores): the games a LATE score held back. A game ran past its table time while another game of its round, on another court,
 * was in on time; then a game that went on a court the moment its score came in (the next game on its court, or a game that waited for its
 * players) got its own score within half its table time: its players had already played it, only the score came late. Such a game is counted
 * from when that round really ended, about (the last of its other games in on time; or its own court free, if later). Without that proof
 * nothing is carried: a court that is just slower (one court 14 minutes a game, the other 20) is slowness, and the Time check must see it.
 * Returns the games counted from earlier, and from when (ms).
 */
export function lateCarry(games: readonly CourtGame[]): Map<number, number> {
  const out = new Map<number, number>();
  const byCourt = new Map<number, CourtGame[]>();
  for (const g of games) byCourt.set(g.court, [...(byCourt.get(g.court) ?? []), g]);
  for (const list of byCourt.values()) list.sort((a, b) => a.start - b.start || a.num - b.num);
  /** When a game's court was free before it (the end of the game before it there; the late game's own court: when its round really ended). */
  const courtFree = (g: CourtGame, late: CourtGame, really: number) => {
    const list = byCourt.get(g.court) ?? [];
    const i = list.indexOf(g);
    if (i <= 0) return -Infinity;
    return list[i - 1] === late ? really : (list[i - 1].end ?? Infinity);
  };
  for (const late of games) {
    if (late.end === null) continue;
    const due = late.start + late.table * 60_000;
    if (late.end <= due) continue;
    // The other games of its round, on other courts, in by its due time: the latest of them is when the round really ended (about).
    const ends = games.filter((x) => x.round === late.round && x.num !== late.num && x.court !== late.court && x.end !== null && x.end <= due).map((x) => x.end!);
    if (!ends.length) continue;
    const really = Math.max(...ends);
    for (const g of games) {
      if (g === late || g.start < late.end || g.start > late.end + 60_000 || g.start <= really) continue;
      // The proof: it was scored within half its table time of going on.
      if (g.end === null || g.end - g.start > g.table * QUICK_SHARE * 60_000) continue;
      const from = Math.min(g.start, Math.max(really, courtFree(g, late, really)));
      if (from < g.start) out.set(g.num, Math.min(out.get(g.num) ?? Infinity, from));
    }
  }
  return out;
}

/**
 * Zip 118 (late scores, while the score is still missing): a game on its court past its table time while another game of its round, on another
 * court, was in on time looks like a score not typed yet: its players are most likely on their next game. Until its score comes in (and at most
 * one table time past due), that next game counts as being played from when the round really ended (the other court's last score): one game
 * of the next round, from then. On a slow night every court runs long together, so nothing is counted; one court a few minutes slower is counted
 * only until its score is in (then the score's real time counts, and lateCarry asks for proof).
 */
export function pendingLate(games: readonly CourtGame[], nowMs: number): { round: number; from: number }[] {
  const out: { round: number; from: number }[] = [];
  for (const g of games) {
    if (g.end !== null) continue;
    const due = g.start + g.table * 60_000;
    if (nowMs <= due || nowMs > due + g.table * 60_000) continue;
    const ends = games.filter((x) => x.round === g.round && x.num !== g.num && x.court !== g.court && x.end !== null && x.end <= due).map((x) => x.end!);
    if (ends.length) out.push({ round: g.round + 1, from: Math.max(...ends) });
  }
  return out;
}

/**
 * Zip 118 (late scores, the minute after one comes in): a game that went on a court the moment a late-looking score came in (lateCarry's case)
 * and is still within half its table time of going on: until its own score proves or disproves it, the Time check counts it from when that round
 * really ended (the benefit of the doubt; the offer never reads it). Returns those games and from when (ms).
 */
export function provisionalCarry(games: readonly CourtGame[], nowMs: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const late of games) {
    if (late.end === null) continue;
    const due = late.start + late.table * 60_000;
    if (late.end <= due) continue;
    const ends = games.filter((x) => x.round === late.round && x.num !== late.num && x.court !== late.court && x.end !== null && x.end <= due).map((x) => x.end!);
    if (!ends.length) continue;
    const really = Math.max(...ends);
    for (const g of games) {
      if (g.end !== null || g.start < late.end || g.start > late.end + 60_000 || g.start <= really) continue;
      if (nowMs - g.start > g.table * QUICK_SHARE * 60_000) continue;
      out.set(g.num, Math.min(out.get(g.num) ?? Infinity, really));
    }
  }
  return out;
}

/**
 * Zip 118: the minutes a round still to play is counted at, live, by the night's pace (minutes for a round to 11): a regular round its table time
 * scaled by the pace. A playoff round (planned at 20, PLAYOFF_MINUTES) on a night on time or AHEAD counts like a regular round to 11 at the pace
 * (on a fast night every game to 11 runs about the same: The Cold Open's semifinals and Final went as fast as its round robin); as the night
 * runs BEHIND it grows to its full 20 minutes scaled by the pace, all of it once the night is a quarter slow (the slow night keeps all of the
 * plan's slack). Smooth, so a night a minute behind does not jump. The offer and the Time check count the same.
 */
export function liveMinutes(table: number, playoff: boolean, pace: number): number {
  if (!playoff) return (table * pace) / FULL;
  const behind = Math.max(0, Math.min(1, (pace - FULL) / (FULL * 0.25)));
  return pace * (1 + (table / FULL - 1) * behind);
}

/** THE PACE and THE OFFER (Zip 118: the pace from the whole night, everything still to play counted from now). */
export function pacing(p: PaceInput): PaceResult {
  const list = [...p.rounds].sort((a, b) => a.round - b.round);
  const { done, lastAt, pace, share } = nightPace(list, p.startMin, p.nowMin);
  const plannedLeft = list.filter((r) => r.planned && !isDone(r)).length;
  if (pace === null || done === 0) return { done, pace: null, finishWithBonus: null, plannedLeft, offer: null };
  const scale = pace / FULL;
  // Zip 118: every round still to play, and the bonus, at the night's speed against its own table time (a playoff's 20 minutes stays 25% longer
  // than a regular round's 16), each by the part of it still to play (a round in progress by how far along its games are). Exactly how the Time
  // check counts a night with a bonus in it, so an offer never comes with the Time check then asking for shorter games. (Zips 89 to 105 counted
  // playoffs and the bonus at the table's time at least: on a fast night the offers then never fitted. What protects the end now: playoffs
  // planned 25% longer, the 20 minutes kept free, and the Time check, which can shorten every pool round still to play, extra rounds included.)
  const left = list.reduce((m, r) => m + liveMinutes(tableOf(r), !!r.fixed, pace) * (1 - share.get(r.round)!), 0);
  const extra = !p.kind
    ? 0
    : p.kind === 'round'
      ? // The extra round itself at its table time at least: each one taken must fit even if it is played at the plan's speed (a fast night that
        // slows down after taking extra rounds still has the time; review of the speed-change nights).
        (p.bonusMinutes ?? FULL) * Math.max(1, scale)
      : BONUS_ROUNDS[p.kind] * liveMinutes((p.bonusMinutes ?? BONUS_ROUNDS[p.kind] * PLAYOFF_MINUTES) / BONUS_ROUNDS[p.kind], true, pace);
  // Zip 89: breaks still to come (after every 2nd round, never after the last, the bonus counted), and the one on now.
  const total = list.length + (p.kind ? BONUS_ROUNDS[p.kind] : 0);
  const firstOpen = list.find((r) => !isDone(r))?.round ?? total + 1;
  let breaksLeft = 0;
  if (p.breaks) for (let r = firstOpen; r < total; r++) if (r % 2 === 0) breaksLeft++;
  const finishWithBonus = p.nowMin + left + extra + breaksLeft * BREAK_MINUTES + (p.onBreak ?? 0);
  const fresh = p.lastBonusAt === undefined || p.lastBonusAt === null || p.lastBonusAt < lastAt;
  const open = !!p.kind && fresh && !p.onBreak && p.started && !p.over && !p.paused && !p.behind && !p.leftOpen;
  // A bonus that adds games the Time check can never shorten (Locked doubles' playoff games) needs that many more planned pool rounds still to
  // play, so a night that slows down afterwards still has pool games to shorten (review): semifinals 2, a best of 3 Final 3.
  const need = p.minLeft ?? Math.max(BONUS_MIN_LEFT, p.fixedBonus ? BONUS_ROUNDS[p.kind!] + 1 : 0);
  const have = p.countAdded ? list.filter((r) => !isDone(r)).length : plannedLeft;
  const ok = open && have >= need && finishWithBonus <= p.endMin - BONUS_SPARE - OFFER_MARGIN && fitsIfSlow(list, share, p, total, firstOpen);
  return { done, pace, finishWithBonus, plannedLeft, offer: ok ? { kind: p.kind!, key: `${p.kind}:${done}:${list.length}` } : null };
}

/**
 * Zip 118 (Alex, Dec 3: the safer option): THE SLOW-DOWN TEST. The night with the bonus in it must still end by the booked end if every game
 * still to play slowed to SAFE_PACE (20 minutes a game to 11) from now on, with the Time check doing its part: every pool round not yet on a court
 * (the bonus round too) played to 7, the rounds on a court and the next round as they are (the Time check sees a slow-down a round late), a
 * playoff game at a 20 minute game too (22 with the change). Breaks counted. So a
 * fast night that takes extra rounds and then slows down to 20 still finishes inside the courts' time.
 */
function fitsIfSlow(list: readonly PaceRound[], share: ReadonlyMap<number, number>, p: PaceInput, total: number, firstOpen: number): boolean {
  if (!p.kind) return false;
  const short = p.shortest ?? ROUND_MINUTES[7];
  const at = (minutes: number) => (minutes * SAFE_PACE) / FULL;
  let left = 0;
  // The Time check sees a slow-down only once a round runs long: the next round that has not started yet goes on at its length too.
  let lag = true;
  for (const r of list) {
    const s = share.get(r.round)!;
    if (s >= 1) continue;
    // A pool round nothing has started in can go to 7 (after the lag round); anything already on a court, and the playoffs, cannot.
    const fixed = r.fixed || s > 0 || lag;
    if (!r.fixed && s === 0) lag = false;
    // (A playoff round at a 20 minute game too: SAFE_PACE itself, not its planned 20 scaled up.)
    left += r.fixed ? SAFE_PACE * (1 - s) : fixed ? at(tableOf(r)) * (1 - s) : at(Math.min(tableOf(r), short));
  }
  // The bonus round: to 7 too, unless it is the next round to go on (the lag round).
  const bonus = p.kind === 'round' ? at(lag ? (p.bonusMinutes ?? FULL) : Math.min(p.bonusMinutes ?? FULL, short)) : BONUS_ROUNDS[p.kind] * SAFE_PACE;
  let breaksLeft = 0;
  if (p.breaks) for (let r = firstOpen; r < total; r++) if (r % 2 === 0) breaksLeft++;
  return p.nowMin + left + bonus + breaksLeft * BREAK_MINUTES + (p.onBreak ?? 0) <= p.endMin;
}

/**
 * Zip 89: the pace the Time check counts the rounds still to play at (shared/tournamentSchedule.ts timeCheck), or undefined for the table as
 * before. Two cases: a night with a bonus round in it (it was judged by its pace when the bonus was added), and a night running SLOWER than the
 * table (its real pace warns earlier, so the courts are not run past the booked end). A fast night with no bonus is checked exactly as before.
 * Zip 92 (🎾91's dry run): a slow night EASES into its pace: after Round 1 a third of the way from the table to the measured pace, after Round 2
 * two thirds, from Round 3 all of it (EASE_ROUNDS). It used to jump from the table to the whole pace once 2 rounds were in ("9 minutes behind",
 * then a minute later "25 minutes behind"). One slow round still never sets the whole night's time by itself.
 */
export function paceForCheck(bonusIn: boolean, pace: number | null, done = 2): number | undefined {
  if (pace === null) return undefined;
  // With a bonus in the night: the night's pace, never under the floor. Zip 118: the whole night's pace to now (nightPace) already rises minute by
  // minute while a round runs long, so the latest round alone is no longer read (one score typed a round late made it look 25 minutes long, the
  // night read "behind" and every offer stopped).
  if (bonusIn) return Math.max(pace, PACE_FLOOR);
  if (done < 1) return undefined;
  // Zip 118: a night on or ahead of the table is counted at the table (FULL), from now (the round in progress by how far along it is).
  if (pace <= FULL) return FULL;
  return FULL + (pace - FULL) * Math.min(1, done / EASE_ROUNDS);
}
/** Zip 92: rounds fully in before a slow night is counted at its whole measured pace (before that, part of the way, one step a round). Zip 118:
 *  2 (was 3): half after the first round, all of it from the second; one odd round (a 27 minute overtime game) no longer reads as the night. */
export const EASE_ROUNDS = 2;

/**
 * Zip 89 (Alex): BREAKS when nobody sits (every player plays every round): 5 minutes after every 2nd round, never after the last. A round is a
 * full round when it has a game on every court. `rounds`: each round's game count and when its last game got its result (ms, or null). Returns,
 * for each round that follows a break, the moment it may start (the round before it fully scored + 5 minutes). Skip break puts that round's games
 * on their courts at once (saved courts), so nothing else is stored.
 */
export function breakStarts(rounds: ReadonlyMap<number, { games: number; doneMs: number | null }>, courts: number, noSit: boolean): Map<number, number> {
  const out = new Map<number, number>();
  if (!noSit) return out;
  const last = Math.max(0, ...rounds.keys());
  for (const [r, x] of rounds) {
    if (r % 2 !== 0 || r >= last || x.doneMs === null) continue;
    const next = rounds.get(r + 1);
    if (x.games !== courts || !next || next.games !== courts) continue;
    out.set(r + 1, x.doneMs + BREAK_MINUTES * 60_000);
  }
  return out;
}

/** Zip 89: the break on now (the round after it has not started and its moment is still to come), and each round's break as taken (minutes). */
export function breakState(
  starts: ReadonlyMap<number, number>,
  roundStartMs: ReadonlyMap<number, number>,
  nowMs: number,
): { now: { round: number; until: number } | null; taken: Map<number, number> } {
  let now: { round: number; until: number } | null = null;
  const taken = new Map<number, number>();
  for (const [round, until] of starts) {
    const began = roundStartMs.get(round);
    const doneMs = until - BREAK_MINUTES * 60_000;
    if (began === undefined) {
      if (until > nowMs) now = { round, until };
      taken.set(round, Math.max(0, Math.min(BREAK_MINUTES, (Math.max(nowMs, until) - doneMs) / 60_000)));
    } else taken.set(round, Math.max(0, Math.min(BREAK_MINUTES, (began - doneMs) / 60_000)));
  }
  return { now, taken };
}
