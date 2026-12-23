// Zip 57 (🎾57.tourney3), "Tournaments" piece 3: Locked doubles teams, the schedule and game day (migration 0027: tournament_teams,
// tournament_games, and tournaments.teams_at / court_numbers / paused_at). The rules are pure functions in shared/tournamentSchedule.ts and
// shared/tournamentPlan.ts; this file stores teams and results and builds what each screen sees.
//
//   The organizer: Draft teams (from the players locked in, once tickets close and only for Locked doubles with an even count), Swap, a team's
//   name, Redo the draw, Publish teams (the games are made then), the courts' numbers, a result for any game (Fix), the Time check's Apply,
//   Pause, Player left (swap in, or the team sits out), and Fix teams when a back out after publishing leaves the teams out of step.
//   A player: Enter score (Zip 72: every Locked doubles game has a score; sent after the card's 5 second Undo). The first score from any of
//   the 4 players is the result (Zip 71, no confirming); only the organizer changes it afterward.
//
// Who sees what: everything rides on the tournament view, which a player gets only while the tournament is visible to them (Only me, the switch
// and Who can see it, server/tournament.ts visibleTo). A player gets names only: their own games, the games being played now, the standings and the
// night's times. No money, no levels, no other player's phone. No money moves anywhere in this file.
import { OVERACHIEVER, overSwapsOf, playedBy, withOverSwap } from '../shared/overachiever';

/** Zip 130: the Overachiever award's switch, read with a swap (only there: never on admin Home). */
const OVER_SWITCH_SQL = `(SELECT 1 FROM task_log oa WHERE oa.group_id = tournaments.group_id AND oa.session_id IS NULL AND oa.task = '${OVERACHIEVER.task}' AND oa.kind = 'mark' LIMIT 1)`;
import type { Ctx } from './context';
import type { D1Database } from './db';
import { HttpError } from './http';
import { newId } from './crypto';
import * as v from './validate';
import { audit } from './repo';
import { releaseKeptStatements } from './tournamentMoney';
import {
  type AdminDayGame,
  type AdminDayTeam,
  type AdminDayView,
  type AdminTieView,
  type PlayerDayBreak,
  type PlayerDayGame,
  type PlayerDayView,
  type PlayerTieView,
  type PlayoffRow,
  type TournamentFormat,
  MAX_SPOTS,
  playsAmericano,
  shortAlertOf,
} from '../shared/tournament';
import { firstAnswer, saidTeamScore, saidWon } from '../shared/partnerTaps';
import { about, BREAK_MINUTES, clockLabel, doublesNoSit, doublesStructure, type DoublesStructure, type GameTo, type NightPlan, nightPlan, PLAYOFF_MINUTES, PLAYOFF_TO, ROUND_MINUTES, TIE_MINUTES, WARM_UP } from '../shared/tournamentPlan';
import { nextRepeatRound, partnerPlan, partnerSchedule, rematchNums } from '../shared/partnerSchedule';
import { pairState, teamsFromPairs } from '../shared/partner';
import { isPartner, partnerRowsOf } from './partner';
import { BONUS_ROUNDS, type BonusKind, breakStarts, breakState, lateCarry, nightPace, pendingLate, provisionalCarry, paceForCheck, pacing, type PaceResult, type PaceRound } from '../shared/smartPacing';
import {
  draftNote,
  draftTeams,
  type DraftPlayer,
  type GameResult,
  groupName,
  groupsOf,
  type Pair,
  type PlannedGame,
  poolsOf,
  poolSizes,
  recordLabel,
  resolveGames,
  schedule,
  slotWords,
  standings,
  TEAM_NAME_MAX,
  suggestTeamName,
  TEAM_NAMES,
  timeCheck,
  timeCheckWords,
  type RoundState,
  groupTable,
  type GroupKey,
  type TieBlock,
  tieBlocks,
  tieGames,
  withBuiltIn,
  tieGamesAhead,
  type TieRecord,
  TIE_TO,
} from '../shared/tournamentSchedule';
import { startMsOf, ticketOwed } from '../shared/tournamentTickets';
import { claimTime, isPinText, pinOf, pinText, rollCourts, type RollResult } from '../shared/rollingCourts';
import { reorderRoundRobin, sitWords } from '../shared/firstSit';
import { dropBrokenBreaks, isOpen, LATE_TASK, lateSpans, type LateMark, MAYBE_TASK, nudgeWords, openMarks, parseLate, parseMaybe } from '../shared/lateArrivals';
import { diffLabel } from '../shared/scores';
import type { CourtNow, LateCard, LateView, MaybeView } from '../shared/tournament';
import type { TicketWithName } from './tournamentMoney';
import { americanoGameAction, americanoGamesAction, amFacts, amLateView, amMaybeView, lastAddedAt, NOT_ON_COURT, readNight, readPair, saveAmericanoCourts } from './americanoDay';
import {
  firstName,
  logPlayer,
  nightOver,
  nightStartMs,
  openById,
  START_TASK,
  startNowOpen,
  todayKey,
  organizerOn,
  playerTarget,
  realTimes,
  salesClosed,
  type SignupRow,
  statusOf,
  styleDecided,
  type TournamentActor,
  type TournamentRow,
} from './tournament';

export interface TeamRow {
  id: string;
  tournament_id: string;
  seat: number;
  name: string;
  player_a: string | null;
  player_b: string | null;
  pool: string | null;
  out_at: string | null;
  changed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GameRow {
  id: string;
  tournament_id: string;
  num: number;
  round: number;
  court: number;
  stage: string;
  pool: string | null;
  slot_a: string;
  slot_b: string;
  play_to: number;
  claim: string | null;
  claim_at: string | null;
  /** Zip 61 (Americano) and Zip 71 (Locked doubles): the player who answered for the side in `claim`. */
  claim_by?: string | null;
  disputed_at: string | null;
  winner: string | null;
  result_at: string | null;
  result_by: string | null;
  skipped: number;
  /** Zip 72 (columns from 0028): the points each side scored. Null on a result from before Zip 72 (who won only). */
  score_a?: number | null;
  score_b?: number | null;
  /** The seats in the game when it got its result (frozen), or null. */
  seat_a?: number | null;
  seat_b?: number | null;
  created_at: string;
  updated_at: string;
}

/** SQL: no other team of the tournament has this name, any case (values: the tournament id, the name, this team's id). */
const NAME_FREE = 'NOT EXISTS (SELECT 1 FROM tournament_teams o WHERE o.tournament_id = ? AND lower(o.name) = lower(?) AND o.id <> ?)';

/** A team name typed by the organizer or a player: trimmed, at most 24 letters, no hidden characters. */
function readTeamName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new HttpError(400, 'invalid_name', 'Type a team name.');
  if (Array.from(name).length > TEAM_NAME_MAX) throw new HttpError(400, 'invalid_name', `Keep it to ${TEAM_NAME_MAX} letters.`);
  v.text(name, 'name', { max: TEAM_NAME_MAX * 2 });
  return name;
}

/** The live view on Home starts this long before the start, and ends this long after the night's end (until piece 4's End tournament). */
export const LIVE_BEFORE_MS = 30 * 60_000;
export const LIVE_AFTER_MS = 6 * 3_600_000;

/** Zip 58 (migration 0029): a tie's stored answer (the wheel's bye and the playoff games it made, or the organizer's picks). */
export interface TieRow {
  id: string;
  tournament_id: string;
  tie_key: string;
  kind: string;
  bye_seat: number | null;
  picks: string | null;
  game_a: number | null;
  game_b: number | null;
  spun_by: string | null;
  spun_at: string | null;
  created_at: string;
  updated_at: string;
}

/** The rows of one night: the teams, the games and (Zip 58) the ties' answers. */
export interface DayRows {
  teams: TeamRow[];
  games: GameRow[];
  ties?: TieRow[];
}

/** The two reads, for a screen's batch (Zip 62: no trip of their own). `idSql`: a `?` or the screen's pick subquery. */
export const teamsSqlFor = (idSql: string) => `SELECT * FROM tournament_teams WHERE tournament_id = ${idSql} ORDER BY seat`;
export const gamesSqlFor = (idSql: string) => `SELECT * FROM tournament_games WHERE tournament_id = ${idSql} ORDER BY num`;
/** Zip 58: the ties' answers on their own (a write's fresh read: loadDay). */
export const tiesSqlFor = (idSql: string) => `SELECT * FROM tournament_ties WHERE tournament_id = ${idSql} ORDER BY created_at, id`;
/** The ties' answers read back from that column (in the order they were made); anything odd reads as none. */
export function tiesFromJson(json: unknown): TieRow[] {
  try {
    const v = typeof json === 'string' ? JSON.parse(json) : [];
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is unknown[] => Array.isArray(x) && x.length >= 9)
      .map((x) => ({
        id: String(x[0]),
        tournament_id: '',
        tie_key: String(x[1]),
        kind: String(x[2]),
        bye_seat: typeof x[3] === 'number' ? x[3] : null,
        picks: typeof x[4] === 'string' ? x[4] : null,
        game_a: typeof x[5] === 'number' ? x[5] : null,
        game_b: typeof x[6] === 'number' ? x[6] : null,
        spun_by: null,
        spun_at: typeof x[7] === 'string' ? x[7] : null,
        created_at: String(x[8]),
        updated_at: String(x[8]),
      }))
      .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1));
  } catch {
    return [];
  }
}

/** Teams and games of one tournament (a database before 0027 has none: empty), and the ties' answers (none before 0029). */
export async function loadDay(db: D1Database, tournamentId: string): Promise<DayRows> {
  let day: DayRows;
  try {
    const [a, b] = await db.batch([db.prepare(teamsSqlFor('?')).bind(tournamentId), db.prepare(gamesSqlFor('?')).bind(tournamentId)]);
    day = { teams: a.results as unknown as TeamRow[], games: b.results as unknown as GameRow[] };
  } catch {
    return { teams: [], games: [], ties: [] };
  }
  const ties = await db
    .prepare(tiesSqlFor('?'))
    .bind(tournamentId)
    .all<TieRow>()
    .then((r) => r.results)
    .catch(() => [] as TieRow[]);
  return { ...day, ties };
}

/** A stored tie row as the pure rules read it. */
export function tieRecordOf(r: TieRow): TieRecord {
  let picks: number[] = [];
  try {
    const v = JSON.parse(r.picks ?? '[]');
    if (Array.isArray(v)) picks = v.filter((x) => Number.isInteger(x));
  } catch {
    picks = [];
  }
  return { key: r.tie_key, kind: r.kind === 'pick' ? 'pick' : 'wheel', bye: r.bye_seat ?? null, picks, gameA: r.game_a ?? null, gameB: r.game_b ?? null };
}

/** Play order: by round, and in a round the tie games first (they decide who plays the rest), then by number. */
const STAGE_ORDER: Record<string, number> = { pool: 0, tie: 1, semi: 2, final: 3, third: 3 };
const byPlay = (x: GameRow, y: GameRow) => x.round - y.round || (STAGE_ORDER[x.stage] ?? 2) - (STAGE_ORDER[y.stage] ?? 2) || x.num - y.num;

// ---------------------------------------------------------------------------------------------------------------------
// What the rows mean
// ---------------------------------------------------------------------------------------------------------------------

/** Zip 72: the score as the standings read it (both numbers, or none: a result from before Zip 72 is who won only). */
const scoresOf = (g: GameRow): { scoreA: number; scoreB: number } | null =>
  typeof g.score_a === 'number' && typeof g.score_b === 'number' ? { scoreA: g.score_a, scoreB: g.score_b } : null;

/**
 * The result that counts for the standings: the winner (and Zip 72's score) when one stands. A We won saved before Zip 71 that was never
 * answered counts as the result (nothing waits now); one the other team said no to before Zip 71 is the organizer's to settle.
 */
export function resultOf(g: GameRow): GameResult {
  if (g.skipped) return { num: g.num, winner: null, skipped: true };
  if (g.winner === 'a' || g.winner === 'b') return { num: g.num, winner: g.winner, ...scoresOf(g) };
  if ((g.claim === 'a' || g.claim === 'b') && !g.disputed_at) return { num: g.num, winner: g.claim, ...scoresOf(g) };
  return { num: g.num, winner: null };
}
const decided = (g: GameRow) => !!g.skipped || !!resultOf(g).winner;
const asPlanned = (g: GameRow): PlannedGame => ({
  num: g.num,
  round: g.round,
  court: g.court,
  stage: g.stage as PlannedGame['stage'],
  pool: g.pool === 'A' || g.pool === 'B' ? g.pool : null,
  a: g.slot_a,
  b: g.slot_b,
});

/** Locked in as everyone sees it (Zip 63's trust rule): a spot, or a whole-ticket I paid waiting for the organizer. Still on the list. */
export function lockedInIds(tickets: readonly TicketWithName[]): string[] {
  return tickets
    .filter(
      (k) =>
        k.signup_status === 'in' &&
        (k.place === 'spot' ||
          (k.place !== 'line' && k.claim_cents > 0 && ticketOwed({ priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents }) === 0)),
    )
    .map((k) => k.player_id);
}

/** The court numbers the organizer set ([9, 10]), or null. */
export function courtNumbersOf(t: Pick<TournamentRow, 'court_numbers'>): number[] | null {
  try {
    const v = JSON.parse(t.court_numbers ?? 'null');
    return Array.isArray(v) && v.length > 0 && v.every((n) => Number.isInteger(n) && n >= 1 && n <= 99) ? v : null;
  } catch {
    return null;
  }
}
const courtsOf = (t: TournamentRow): number => (t.courts === 1 ? 1 : 2);

/**
 * Zip 115: the night's plan. Pick your partner's (shared/partnerSchedule.ts: the Locked doubles plan, then the spare time as semifinals, repeat
 * rounds, a best of 3 Final) or Locked doubles' as before. Its `doubles.poolRounds` counts the repeat rounds, so they are planned rounds (never a
 * bonus) for the pace, the Time check and the players' "Round N of M".
 */
function planOf(t: TournamentRow, teamCount: number, minutes: number = realTimes(t).minutes): NightPlan {
  return isPartner(t) ? partnerPlan(teamCount * 2, courtsOf(t), minutes) : nightPlan(teamCount * 2, courtsOf(t), minutes, 'doubles');
}
/** Zip 115: the night's structure (pool rounds include Pick your partner's repeat rounds). */
function shapeOf(t: TournamentRow, teamCount: number): DoublesStructure {
  return isPartner(t) ? (planOf(t, teamCount).doubles ?? doublesStructure(teamCount, courtsOf(t))) : doublesStructure(teamCount, courtsOf(t));
}

/** "Court 9": the venue's number for court 1 or 2 of the night, or the plain 1 and 2 until they are set. */
const courtNo = (t: TournamentRow, court: number): number => courtNumbersOf(t)?.[court - 1] ?? court;

/** Minutes after midnight (Eastern, the tournament's day) of a moment. */
function minuteOf(t: TournamentRow, tz: string, ms: number): number {
  const r = realTimes(t);
  return r.start + (ms - startMsOf(t.final_date!, r.start, tz)) / 60_000;
}

/** Everything the screens need, worked out once from the rows. */
interface DayFacts {
  teams: TeamRow[];
  /** Zip 118: games on a court past their table time with no score yet (the players' Enter score nudge). */
  dueNums: ReadonlySet<number>;
  /** The night's games in play order (Zip 58: with only the tie games of ties that still stand). */
  games: GameRow[];
  /** Zip 58: the ties that matter (settled or not), and their stored answers. */
  blocks: TieBlock[];
  records: TieRecord[];
  /** Zip 58: tie game number -> 'Game A' / 'Game B'. */
  tieLabel: Map<number, string>;
  /** Zip 58: when each tie's wheel was spun (by key). */
  spunAt: Map<string, string>;
  bySeat: Map<number, TeamRow>;
  /** Teams that left at any point of the night (they never play again). */
  gone: Set<number>;
  results: Map<number, GameResult>;
  resolved: Map<number, { a: number | null; b: number | null; tied: boolean }>;
  out: Set<number>;
  plan: ReturnType<typeof nightPlan>;
  anyResult: boolean;
  started: boolean;
  over: boolean;
  check: ReturnType<typeof timeCheck> | null;
  /** Shorter games in force for rounds not played yet: from which round, to what. */
  shorter: { fromRound: number; to: GameTo } | null;
  /** Zip 80: by round, when the tie games it waits for end (minutes after midnight). */
  tiesEnd: Map<number, number>;
  start: number;
  end: number;
  /** Zip 88 (rolling courts): the replay (which game is on which court, since when). `games` carry the court each really got. */
  roll: RollResult;
  /** Games that reached a court (on one now, or played), and the ones on a court right now. */
  startedNums: Set<number>;
  liveNums: Set<number>;
  /** Zip 89: the Final's games (one, or a best of 3: game 3 only once it is 1-1) and who leads; the live pace and the bonus offer. */
  series: FinalSeries;
  pace: PaceResult;
  /** Zip 89: Round 1 is being played ("Warm up 5 to 10 min, then play."), and the break on now (the round after it, until when: ms). */
  warmUp: boolean;
  breakNow: { round: number; until: number } | null;
  /** Zip 119: every Running late mark of the night, and the teams late right now (their seat). Held games and waiting courts: `roll`. */
  lateMarks: LateMark[];
  lateNow: { mark: LateMark; seat: number }[];
}

/** Zip 89: the Final as a series. One game (as always), or best of 3: the games so far, the wins of side a and side b, and the winner's side. */
export interface FinalSeries {
  nums: number[];
  bestOf3: boolean;
  wins: [number, number];
  winner: 'a' | 'b' | null;
}

function facts(t: TournamentRow, teams: TeamRow[], all: GameRow[], tz: string, nowMs: number, tieRows: readonly TieRow[] = []): DayFacts {
  const bySeat = new Map(teams.map((x) => [x.seat, x]));
  // Zip 119: Running late marks (shared/lateArrivals.ts), read with the tournament row.
  const lateMarks = parseLate(t.late_json);
  // Teams that left: all of them never play again (`gone`); the ones that left during pool play (a pool game of theirs skipped) also drop below
  // every team still playing (`out`). A team that left after its pool was done keeps its place, and a playoff it cannot play is a walkover.
  const gone = new Set(teams.filter((x) => x.out_at).map((x) => x.seat));
  const out = new Set([...gone].filter((seat) => all.some((g) => g.stage === 'pool' && g.skipped && (g.slot_a === `T${seat}` || g.slot_b === `T${seat}`))));
  // Zip 58: the ties' answers. A tie game belongs to an answer; it is part of the night only while that tie still stands (a pool result fixed
  // after the wheel spun can end the tie, or make another one: its games are then set aside, kept, and come back if the tie does).
  const records = tieRows.map(tieRecordOf);
  // (Admin speed rule: with no tie game stored, nothing to set aside: the first pass is skipped.)
  const standing = all.some((g) => g.stage === 'tie') ? tieBlocks(teams.length, all.map(asPlanned), new Map(all.map((g) => [g.num, resultOf(g)])), out, records, gone) : [];
  const liveTieGames = new Set(standing.flatMap((b) => (b.record ? [b.record.gameA, b.record.gameB] : [])).filter((n): n is number => n !== null));
  const stored = all.filter((g) => g.stage !== 'tie' || liveTieGames.has(g.num)).sort(byPlay);
  const tieLabel = new Map<number, string>();
  for (const b of standing) {
    if (b.record?.gameA != null) tieLabel.set(b.record.gameA, 'Game A');
    if (b.record?.gameB != null) tieLabel.set(b.record.gameB, 'Game B');
  }
  // A game that got a result keeps the teams it had then (a later change to an earlier game never moves it to other teams).
  const frozen = new Map(stored.filter((g) => g.seat_a != null || g.seat_b != null).map((g) => [g.num, { a: g.seat_a ?? null, b: g.seat_b ?? null }]));
  // Zip 89 (review): a best of 3 Final is one series between the same two teams: once game 1 has its teams frozen (its result), games 2 and 3
  // are between those teams too (a semifinal fixed later never moves the rest of the series to another team).
  const finalRows = stored.filter((g) => g.stage === 'final').sort((x, y) => x.num - y.num);
  const g1Frozen = finalRows.length > 1 ? frozen.get(finalRows[0].num) : undefined;
  if (g1Frozen) for (const g of finalRows.slice(1)) if (!frozen.has(g.num)) frozen.set(g.num, g1Frozen);
  const resolve = (list: GameRow[]) =>
    new Map(resolveGames(teams.length, list.map(asPlanned), new Map(list.map((g) => [g.num, resultOf(g)])), out, frozen, gone, records).map((r) => [r.num, r]));
  // A playoff game one side of which can never be filled is not played (counted as skipped): the team there goes on (a walkover).
  const first = resolve(stored);
  let planned = stored.map((g) => (first.get(g.num)?.never && !g.winner && !g.skipped ? { ...g, skipped: 1, claim: null, result_by: 'skipped' } : g));
  let hiddenRound: number | null = null;
  // Zip 89: a best of 3 Final (a bonus): its game 3 is part of the night only once the series is 1-1 (or it was already played or put on a court).
  const finals = planned.filter((g) => g.stage === 'final').sort((x, y) => x.num - y.num);
  if (finals.length >= 3) {
    const [g1, g2, g3] = finals;
    const w1 = resultOf(g1).winner;
    const w2 = resultOf(g2).winner;
    const needed = !!w1 && !!w2 && w1 !== w2;
    if (!needed && !decided(g3) && !g3.result_at && !pinOf(g3.claim_at, g3.court)) {
      planned = planned.filter((g) => g.num !== g3.num);
      // Not on the screens until 1-1, but while the series is open it may still be played: the Time check and the pace count it (review).
      if (!(w1 && w2 && w1 === w2)) hiddenRound = g3.round;
    }
  }
  const results = new Map(planned.map((g) => [g.num, resultOf(g)]));
  const resolved = resolve(planned);
  // Zip 88: ROLLING COURTS (shared/rollingCourts.ts), replayed from the moments games finished (result_at, kept when a score is fixed or
  // cleared; a team leaving: its skip time). Pool games roll; a tie's games exist from the wheel's spin; the playoffs start only when every game
  // of the stage before is in and their teams are known (the Final and 3rd place side by side). A game called off by a rule with no time (a
  // walkover) is not part of the replay.
  // Zip 89 (Alex): BREAKS when nobody sits (4 teams on 2 courts): the round after every 2nd round waits 5 minutes from the moment the round
  // before it is fully scored (a round with a game on both courts); Skip break puts it on its courts at once (saved courts).
  const noSit = doublesNoSit(shapeOf(t, teams.length)) && !gone.size;
  const plannedRounds = new Map<number, GameRow[]>();
  for (const g of planned) plannedRounds.set(g.round, [...(plannedRounds.get(g.round) ?? []), g]);
  const breaks = breakStarts(
    new Map(
      [...plannedRounds].map(([r, list]) => {
        const times = list.map((g) => g.result_at ?? claimTime(g.claim_at)).filter((x): x is string => !!x);
        return [r, { games: list.length, doneMs: list.every(decided) && times.length ? Math.max(...times.map((x) => Date.parse(x))) : null }];
      }),
    ),
    courtsOf(t),
    noSit,
  );
  // Zip 119: a round a late hold already began (a game of it on a court before the round before it ended) owes no break.
  dropBrokenBreaks(breaks, BREAK_MINUTES * 60_000, lateMarks.length > 0, (r) =>
    (plannedRounds.get(r) ?? []).map((g) => pinOf(g.claim_at, g.court)?.at).filter((x): x is number => x !== undefined),
  );
  const roll = rollCourts(
    planned.map((g) => {
      const r = resolved.get(g.num);
      const at = g.result_at ?? claimTime(g.claim_at);
      const finished = decided(g) || !!g.result_at;
      // Zip 88 (Alex): a game whose court is saved keeps it (its row's court and claim_at, saved after every write).
      const pin = pinOf(g.claim_at, g.court);
      return {
        num: g.num,
        round: g.round,
        rank: STAGE_ORDER[g.stage] ?? 2,
        players: r?.a && r?.b ? [`T${r.a}`, `T${r.b}`] : [],
        doneAt: finished ? (at ? Date.parse(at) : -1e15) : g.skipped && pin ? nowMs : null,
        ...(g.skipped && !at && !pin ? { gone: true } : {}),
        // Zip 92 (review): an extra round robin round's games exist from the tap that added them (never placed on a court before it).
        ...(g.stage === 'tie' || (g.stage === 'pool' && g.round > shapeOf(t, teams.length).poolRounds)
          ? { from: Math.max(Date.parse(g.created_at), breaks.get(g.round) ?? -Infinity) }
          : breaks.has(g.round)
            ? { from: breaks.get(g.round)! }
            : {}),
        ...(pin ? { pin } : {}),
      };
    }),
    courtsOf(t),
    nowMs,
    // Zip 119: Running late (a team is the unit: its seat is what the replay calls it). Kept after the team leaves (Not coming): the night's past
    // replays the same (its held game never went back on a court; its games still to play are off).
    lateSpans(lateMarks, (u) => {
      const team = teams.find((x) => x.id === u);
      return team ? `T${team.seat}` : null;
    }),
  );
  const roundBegan = new Map<number, number>();
  for (const [num, ms] of roll.startAt) {
    const r = planned.find((g) => g.num === num)?.round;
    if (r !== undefined && Number.isFinite(ms)) roundBegan.set(r, Math.min(roundBegan.get(r) ?? Infinity, ms));
  }
  const brk = breakState(breaks, roundBegan, nowMs);
  const games = planned.map((g) => (roll.court.has(g.num) ? { ...g, court: roll.court.get(g.num)! } : g));
  const startedNums = new Set(roll.court.keys());
  const liveNums = new Set(roll.onCourt.filter((x): x is number => x !== null));
  const blocks = tieBlocks(teams.length, games.map(asPlanned), results, out, records, gone);
  const real = realTimes(t);
  const plan = planOf(t, teams.length, real.minutes);
  // Zip 88: the planned start, or Start now's tap when earlier.
  const started = nowMs >= nightStartMs(t, tz);
  const over = nightOver(t, tz, nowMs);
  const anyResult = stored.some((g) => !!g.winner || !!g.claim || !!g.skipped);
  // The Time check, from the rounds as they are.
  const rounds = new Map<number, GameRow[]>();
  for (const g of games) rounds.set(g.round, [...(rounds.get(g.round) ?? []), g]);
  const nowMin = minuteOf(t, tz, nowMs);
  // Zip 118: the minutes an undecided game has been on a court (Round 1 after the warm-up), or null when it is not on one.
  const nightAt = nightStartMs(t, tz);
  const tableMin = (g: GameRow) => (g.stage === 'pool' ? (ROUND_MINUTES[g.play_to as GameTo] ?? ROUND_MINUTES[11]) : g.stage === 'tie' ? TIE_MINUTES : PLAYOFF_MINUTES);
  // (Rolling courts start the night's first games at -Infinity: they count from the night's start.)
  const playFrom = (g: GameRow, at: number) => (g.round === 1 ? Math.max(at, nightAt + WARM_UP * 60_000) : Number.isFinite(at) ? at : nightAt);
  // A game put on a court right after a late score there counts from when that court was due free (lateCarry).
  const courtGames = games.flatMap((g) => {
    const at = roll.startAt.get(g.num);
    const court = roll.court.get(g.num);
    if (at === undefined || Number.isNaN(at) || court === undefined || (!decided(g) && !startedNums.has(g.num))) return [];
    const end = g.result_at ? Date.parse(g.result_at) : null;
    return [{ num: g.num, round: g.round, court, start: playFrom(g, at), end: decided(g) && end !== null && Number.isFinite(end) ? end : null, table: tableMin(g) }];
  });
  const carry = lateCarry(courtGames);
  // The Time check's benefit of the doubt (never the offer's): a score that may just not be typed yet (the next round's game its players are
  // on counts from when the round really ended), and the game put on a court the minute a late score came in, until its own score.
  const pending = pendingLate(courtGames, nowMs);
  const provisional = provisionalCarry(courtGames, nowMs);
  const onCourtMin = (g: GameRow): number | null => {
    if (decided(g)) return null;
    const at = roll.startAt.get(g.num);
    if (at === undefined || Number.isNaN(at) || !startedNums.has(g.num)) return null;
    return Math.max(0, (nowMs - Math.min(playFrom(g, at), carry.get(g.num) ?? Infinity)) / 60_000);
  };
  // The recent pace's spans: from when each game counts, and its result (minutes after midnight of the night).
  const spanOf = (g: GameRow): { from: number; end: number | null }[] => {
    const at = roll.startAt.get(g.num);
    if (at === undefined || Number.isNaN(at) || !startedNums.has(g.num)) return [];
    const end = decided(g) && g.result_at ? Date.parse(g.result_at) : null;
    return [{ from: minuteOf(t, tz, Math.min(playFrom(g, at), carry.get(g.num) ?? Infinity)), end: end !== null && Number.isFinite(end) ? minuteOf(t, tz, end) : null }];
  };
  const gamesOf = new Map<number, PaceRound['games']>();
  const states: RoundState[] = [...rounds.entries()].map(([round, all]) => {
    // Zip 80: a tie's Game A and Game B (to 5) are stored with the first playoff round's number, but they are played as soon as the wheel
    // spins: the round's own games wait for them (tiesEnd), and they never count as that round's playoff minutes.
    const tieList = all.filter((g) => g.stage === 'tie');
    const list = tieList.length && tieList.length < all.length ? all.filter((g) => g.stage !== 'tie') : all;
    // Zip 118: the round's games as the pace from the whole night reads them.
    const on = list.map(onCourtMin).filter((m): m is number => m !== null);
    const spans = list.flatMap(spanOf);
    const decidedN = list.filter(decided).length;
    const lenOn = list.flatMap((g) => {
      const m = onCourtMin(g);
      const p = provisional.get(g.num);
      return m === null ? [] : [p === undefined ? m : Math.max(m, (nowMs - p) / 60_000)];
    });
    const lenSpans = list.flatMap((g) => spanOf(g).map((x) => (provisional.has(g.num) ? { ...x, from: Math.min(x.from, minuteOf(t, tz, provisional.get(g.num)!)) } : x)));
    for (const p of pending.filter((x) => x.round === round)) {
      if (decidedN + lenOn.length >= list.length) break;
      lenOn.push(Math.max(0, (nowMs - p.from) / 60_000));
      lenSpans.push({ from: minuteOf(t, tz, p.from), end: null });
    }
    // (Review: skipped games take no court time; tie games beside the round take time that is no round's work.)
    gamesOf.set(round, {
      total: list.length,
      decided: decidedN,
      onCourt: on,
      spans,
      played: list.filter((g) => !g.skipped).length,
      ties: list === all ? [] : tieList.flatMap(spanOf),
      lenient: { onCourt: lenOn, spans: lenSpans },
    });
    const times = all.map((g) => g.result_at ?? claimTime(g.claim_at)).filter((x): x is string => !!x);
    const tieTimes = tieList.map((g) => g.result_at ?? claimTime(g.claim_at)).filter((x): x is string => !!x);
    const tiesEnd =
      list === all
        ? undefined
        : tieList.every(decided)
          ? tieTimes.length
            ? minuteOf(t, tz, Math.max(...tieTimes.map((x) => Date.parse(x))))
            : undefined
          : nowMin + tieGamesAhead(tieList.filter((g) => !decided(g))) * TIE_MINUTES;
    return {
      round,
      pool: list.every((g) => g.stage === 'pool'),
      playTo: Math.max(...list.map((g) => g.play_to)) as GameTo,
      done: all.every(decided),
      anyResult: list.some((g) => !!g.winner || !!g.claim || (!!g.skipped && g.result_by !== null)),
      // Zip 92: a round with a game on a court is never shortened.
      onCourt: list.some((g) => startedNums.has(g.num)),
      doneAt: all.every(decided) && times.length ? minuteOf(t, tz, Math.max(...times.map((x) => Date.parse(x)))) : undefined,
      ...(tiesEnd !== undefined ? { tiesEnd } : {}),
      // Zip 89: a break before it (5 planned, or as taken).
      ...(noSit && round > 1 && (round - 1) % 2 === 0 && round <= Math.max(...plannedRounds.keys()) ? { gap: brk.taken.get(round) ?? BREAK_MINUTES } : {}),
    };
  });
  if (hiddenRound !== null && !states.some((r) => r.round === hiddenRound)) states.push({ round: hiddenRound, pool: false, playTo: PLAYOFF_TO, done: false, anyResult: false });
  // Zip 89: the night's real start (Start now included) and its measured pace; the bonus the night would get next: Locked doubles 4 or 5 teams on
  // 2 courts first get SEMIFINALS (1 vs 4, 2 vs 3), then a best of 3 Final; every other night (semis already, or 1 court) only the best of 3
  // Final. None once the Final is best of 3, or while a team is out of the night. With a bonus in the night, the Time check counts the rounds
  // still to play at the measured pace (shared/tournamentSchedule.ts).
  const series = finalSeries(games, results);
  const shape = shapeOf(t, teams.length);
  const semisIn = games.some((g) => g.stage === 'semi');
  // Zip 89: a bonus is what the night has beyond its plan (semifinals or a best of 3 the plan built in are not bonuses).
  const real0 = realTimes(t);
  const planned0 = planOf(t, teams.length, real0.minutes);
  const semisBonus = shape.shape === 'rr' && semisIn && !planned0.builtIn.semis;
  const bo3Bonus = series.bestOf3 && !planned0.builtIn.bestOf3;
  // Zip 92 (🎾91 change 1): one more round robin round (a pool round after the planned ones) is a bonus too.
  const extraPool = games.filter((g) => g.stage === 'pool' && g.round > shape.poolRounds);
  const bonusIn = semisBonus || bo3Bonus || extraPool.length > 0;
  // The bonuses the night could get next, in order: semifinals (4 or 5 teams on 2 courts), a best of 3 Final, then (Zip 92) ONE MORE ROUND
  // ROBIN ROUND, the offer when the semifinals and the best of 3 are already in the night (the plan's or an earlier offer's) or cannot be
  // offered now (a best of 3 needs 3 planned rounds left; it costs two games). Round robin nights only (4 or 5 teams); none while a team is out.
  // Zip 118 (Alex): Locked doubles offers ONE MORE ROUND FIRST, again after every fully scored round while the night is ahead, until the
  // playoffs start (round robin nights, and pools nights on 2 courts: one more game in each pool); the semifinals and a best of 3 Final are the
  // last offers (when no round can be offered). Pick your partner keeps Zip 115's order exactly (semifinals, best of 3, then a round).
  const canBonus = !!series.nums.length && !gone.size && plan.fits;
  // Zip 97: a playoff game has started (on a court, or anything happened to it): no more round robin rounds can go before the playoffs.
  const playoffStarted = games.some((g) => g.stage !== 'pool' && (startedNums.has(g.num) || g.winner !== null || g.claim !== null || !!g.skipped || (g.claim_at ?? '').startsWith('on:')));
  const partner = isPartner(t);
  // (Review: not on 1 court, where a "round" is one game and would leave two teams a game ahead.)
  const roundOk = (shape.shape === 'rr' || (!partner && shape.shape === 'pools')) && shape.courtsUsed === 2 && !games.some((g) => g.stage === 'tie') && !playoffStarted;
  const playoffKinds: BonusKind[] = [...(shape.shape === 'rr' && shape.courtsUsed === 2 && !semisIn ? (['semis'] as const) : []), ...(!series.bestOf3 ? (['bestOf3'] as const) : [])];
  const kinds: BonusKind[] = !canBonus ? [] : partner ? [...playoffKinds, ...(roundOk ? (['round'] as const) : [])] : [...(roundOk ? (['round'] as const) : []), ...playoffKinds];
  const startMin = t.final_date ? minuteOf(t, tz, nightStartMs(t, tz)) : real.start;
  // Zip 89: Round 1 is measured from the start + the warm-up; a round after a break from the break's end (the pace never counts either).
  const paceRounds: PaceRound[] = states.map((r) => ({
    round: r.round,
    // Zip 92: an extra round robin round (a bonus) is never a planned round.
    planned: r.pool && r.round <= shape.poolRounds,
    done: r.done,
    doneAt: r.doneAt,
    minutes: r.pool ? (ROUND_MINUTES[r.playTo] ?? TIE_MINUTES) : PLAYOFF_MINUTES,
    ...(r.pool ? {} : { fixed: true }),
    ...(r.round === 1 ? { pauseBefore: WARM_UP } : r.gap ? { pauseBefore: r.gap } : {}),
    ...(gamesOf.has(r.round) ? { games: gamesOf.get(r.round) } : {}),
  }));
  // Zip 118: the Time check reads THE PACE FROM THE WHOLE NIGHT (start to now against the work done; a round running long counts as it goes, a
  // late score never freezes it), eased in over the first rounds on a slow night (paceForCheck).
  const measured = nightPace(paceRounds, startMin, nowMin, true);
  // The Time check counts each round by the same share played.
  const shared = states.map((r) => (measured.share.has(r.round) && !r.done ? { ...r, credit: measured.share.get(r.round)! } : r));
  const check =
    started && !over && !t.paused_at && games.length && t.final_date
      ? timeCheck(shared, real.start + WARM_UP, real.start + real.minutes, nowMin, paceForCheck(bonusIn, measured.pace, measured.counted))
      : null;
  const lowered = games.filter((g) => g.stage === 'pool' && !decided(g) && g.play_to < plan.gameTo);
  const shorter = lowered.length ? { fromRound: Math.min(...lowered.map((g) => g.round)), to: Math.min(...lowered.map((g) => g.play_to)) as GameTo } : null;
  // Zip 92: the extra round is played at the length the last pool round is played to now (the Time check may have shortened it).
  const poolTo = (Math.min(...games.filter((g) => g.stage === 'pool').map((g) => g.play_to), plan.gameTo) || plan.gameTo) as GameTo;
  const paceFor = (kind: BonusKind | null) =>
    pacing({
      rounds: paceRounds,
      startMin,
      endMin: real.start + real.minutes,
      nowMin,
      kind: t.teams_at ? kind : null,
      // Semifinals and a best of 3 are playoff games (never shortened); the extra round robin round can be shortened like any pool round.
      fixedBonus: kind !== 'round',
      breaks: noSit,
      onBreak: brk.now ? Math.max(0.1, (brk.now.until - nowMs) / 60_000) : 0,
      bonusMinutes: kind === 'round' ? ROUND_MINUTES[poolTo] : kind ? BONUS_ROUNDS[kind] * PLAYOFF_MINUTES : 0,
      // Zip 97 (Alex): one more round robin round can come after ANY fully scored pool round, right up until the playoffs start (the last
      // planned pool round included); `kinds` holds it only while no playoff game has started.
      ...(kind === 'round' ? { minLeft: 0 } : {}),
      started,
      over,
      paused: !!t.paused_at,
      behind: !!check?.suggest || !!shorter || (check?.behind ?? 0) > 0,
      leftOpen: false,
      // When the last bonus was added: the semifinals' rows on a round robin night, the Final's games 2 and 3, an extra round robin round.
      lastBonusAt: lastAddedAt(
        t,
        tz,
        [...(semisBonus ? stored.filter((g) => g.stage === 'semi') : []), ...(bo3Bonus ? stored.filter((g) => g.stage === 'final' && g.num !== series.nums[0]) : []), ...extraPool].map((g) => g.created_at),
      ),
    });
  // The first bonus (in the order above) that can be offered now; ONE offer at a time, one round per offer.
  let pace = paceFor(kinds[0] ?? null);
  for (const k of kinds.slice(1)) {
    if (pace.offer) break;
    const next = paceFor(k);
    if (next.offer) pace = next;
  }
  const spunAt = new Map(tieRows.filter((r) => r.spun_at).map((r) => [r.tie_key, r.spun_at!]));
  // Zip 80: when the tie games a round waits for end (the night's times below follow it too).
  const tiesEnd = new Map(states.filter((r) => r.tiesEnd !== undefined).map((r) => [r.round, r.tiesEnd!]));
  // Zip 89: Round 1's warm-up line, and the break on now.
  const firstOpen = Math.min(...games.filter((g) => !decided(g)).map((g) => g.round));
  const warmUp = started && !over && firstOpen === 1;
  const breakNow = started && !over && !t.paused_at ? brk.now : null;
  // Zip 119: the teams still late (open marks of teams still in the night), with the seat the replay knows them by.
  const lateNow = openMarks(lateMarks).flatMap((m) => {
    const team = teams.find((x) => x.id === m.u && !x.out_at);
    return team ? [{ mark: m, seat: team.seat }] : [];
  });
  // Zip 118: games on a court past their table time with no score yet (the players' card nudges Enter score).
  const dueNums = new Set(t.paused_at ? [] : games.filter((g) => (onCourtMin(g) ?? -1) >= tableMin(g)).map((g) => g.num));
  // Zip 119 (Alex, Dec 3): no offer while a team is late (their held game keeps a round open; the offer comes back on They're here or Not coming).
  return { teams, games, blocks, records, tieLabel, spunAt, bySeat, gone, results, resolved, out, plan, anyResult, started, over, check, shorter, tiesEnd, start: real.start, end: real.start + real.minutes, roll, startedNums, liveNums, series, pace: lateNow.length ? { ...pace, offer: null } : pace, warmUp, breakNow, lateMarks, lateNow, dueNums };
}

/** Zip 89: the break on now as the screens get it (the round after it, when it ends, and the server's clock for the countdown). */
export const breakView = (b: { round: number; until: number }, nowMs: number) => ({ round: b.round, until: new Date(b.until).toISOString(), serverNow: new Date(nowMs).toISOString() });

/** Zip 89: the Final's series from the night's games (in number order: game 1 is the Final the schedule made, games 2 and 3 the bonus's). */
export function finalSeries(games: readonly GameRow[], results: ReadonlyMap<number, GameResult>): FinalSeries {
  const nums = games
    .filter((g) => g.stage === 'final')
    .map((g) => g.num)
    .sort((a, b) => a - b);
  const wins: [number, number] = [0, 0];
  for (const n of nums) {
    const w = results.get(n)?.winner;
    if (w === 'a') wins[0]++;
    if (w === 'b') wins[1]++;
  }
  const bestOf3 = nums.length > 1;
  const need = bestOf3 ? 2 : 1;
  return { nums, bestOf3, wins, winner: wins[0] >= need ? 'a' : wins[1] >= need ? 'b' : null };
}

/** Zip 88: a game of this team (seat) has a score (its pool games by slot; a playoff by the seats frozen with its result). */
export function teamHasScore(games: readonly GameRow[], seat: number): boolean {
  const t = `T${seat}`;
  return games.some((g) => !g.skipped && (!!g.winner || !!g.claim) && (g.slot_a === t || g.slot_b === t || g.seat_a === seat || g.seat_b === seat));
}

/** "1st of the Dink group", "2nd", "Winner of game 9". */
function slotName(slot: string): string {
  const k = slot[0];
  const n = Number(slot.slice(1));
  const nth = n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
  if (k === 'A' || k === 'B') return `${nth} of the ${groupName(k)}`;
  if (k === 'P') return nth;
  if (k === 'W') return `Winner of game ${n}`;
  if (k === 'L') return `Loser of game ${n}`;
  return slot;
}

/** Zip 58: a team as every screen names it (its name and its two players). */
function sideFor(f: DayFacts, names: ReadonlyMap<string, string>, seat: number): { name: string; players: string[] } {
  const x = f.bySeat.get(seat);
  return { name: x?.name ?? `Team ${seat}`, players: x ? [x.player_a, x.player_b].filter((id): id is string => !!id).map((id) => names.get(id) ?? 'A player') : [] };
}

/**
 * Zip 58: the Playoff card (picture 21) for a tie the wheel has spun: Game A, Game B, then every playoff game the tie feeds, each side named by
 * its team or by what decides it ("Winner of B", "Losers of A and B").
 */
function playoffRows(t: TournamentRow, f: DayFacts, names: ReadonlyMap<string, string>, b: TieBlock): PlayoffRow[] {
  const rec = b.record;
  if (!rec || rec.bye === null || rec.gameA === null) return [];
  const side = (seat: number) => sideFor(f, names, seat);
  const tieGamesHere = [rec.gameA, rec.gameB].map((n) => (n === null ? undefined : f.games.find((g) => g.num === n))).filter((g): g is GameRow => !!g);
  const open = tieGamesHere.find((g) => !decided(g));
  const rows: PlayoffRow[] = [];
  for (const g of tieGamesHere) {
    const r = f.resolved.get(g.num);
    const isA = g.num === rec.gameA;
    const a = r?.a ? side(r.a).name : isA ? 'A team' : 'Winner of A';
    const bb = r?.b ? side(r.b).name : side(rec.bye).name;
    rows.push({ label: isA ? 'Game A' : 'Game B', court: courtNo(t, g.court), title: `${a} vs ${bb}`, sub: `To ${g.play_to}. Loser is out.`, state: decided(g) ? 'done' : g === open ? 'next' : 'later' });
  }
  const places = b.seats.map((_, i) => b.from + i);
  const words = (pos: number) => (b.shape === 'a' ? [side(rec.bye!).name, 'Winner of A', 'Loser of A'] : ['Winner of B', 'Loser of B', 'Loser of A'])[pos];
  const fromTie = (slot: string) => (slot[0] === b.group && places.includes(Number(slot.slice(1))) ? Number(slot.slice(1)) - b.from : null);
  const finalRound = f.games.find((g) => g.stage === 'final')?.round ?? null;
  for (const g of f.games) {
    if (g.stage === 'pool' || g.stage === 'tie') continue;
    const pa = fromTie(g.slot_a);
    const pb = fromTie(g.slot_b);
    if (pa === null && pb === null) continue;
    const r = f.resolved.get(g.num);
    const na = r?.a ? side(r.a).name : pa !== null ? words(pa) : slotName(g.slot_a);
    const nb = r?.b ? side(r.b).name : pb !== null ? words(pb) : slotName(g.slot_b);
    const losers = [na, nb].sort().join('|') === 'Loser of A|Loser of B';
    const title = losers ? 'Losers of A and B' : pa !== null ? `${na} vs ${nb}` : `${nb} vs ${na}`;
    const sub = g.stage === 'third' && finalRound === g.round ? 'Same time as the final' : `To ${g.play_to}`;
    rows.push({ label: stageLabel(g.stage), court: courtNo(t, g.court), title, sub, state: decided(g) ? 'done' : 'later' });
  }
  return rows;
}

/** The players' and the organizer's Time check words while shorter games are in force (and how far behind it is now). */
function shorterNote(f: DayFacts): string | undefined {
  if (!f.shorter) return undefined;
  return timeCheckWords(f.check?.behind ?? 0, f.shorter.fromRound, f.shorter.to, clockLabel(f.end));
}

/**
 * Zip 113 (audit 109): the organizer's gray line under the Time check. Once the shorter games are in and the night now ends by the courts'
 * close, it is gone ("Running about 11 minutes behind" read as a problem that was already fixed). Still over: the same words as before.
 */
export function organizerShorterNote(note: string | undefined, check: { finish: number } | null, end: number): string | undefined {
  if (!note || (check && check.finish <= end)) return undefined;
  return note;
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's view
// ---------------------------------------------------------------------------------------------------------------------

export function adminDayView(
  t: TournamentRow,
  format: TournamentFormat,
  signups: readonly SignupRow[],
  tickets: readonly TicketWithName[],
  rows: DayRows,
  tz: string,
  nowMs: number,
): AdminDayView {
  const locked = lockedInIds(tickets as TicketWithName[]);
  const names = new Map<string, string>();
  for (const s of signups) names.set(s.player_id, s.display_name);
  for (const k of tickets) names.set(k.player_id, k.display_name);
  const levels = new Map(signups.map((s) => [s.player_id, s.approved_level ?? s.picked_level]));
  const f = facts(t, rows.teams, rows.games, tz, nowMs, rows.ties ?? []);
  const phase: AdminDayView['phase'] = rows.teams.length === 0 ? 'none' : t.teams_at ? 'published' : 'draft';
  const why =
    format !== 'doubles'
      ? 'Americano night: no teams.'
      : statusOf(t) !== 'tickets' || !t.final_date
        ? 'Teams come after the date is finalized.'
        : !styleDecided(t, nowMs)
          ? isPartner(t)
            ? 'Lock teams opens when tickets close (Pay by).'
            : 'Draft teams opens when tickets close (Pay by).'
          : f.over
            ? 'The night is over.'
            : locked.length < 6
              ? `Needs at least 6 locked in. ${locked.length} are.`
              : // Zip 74: never more than 16 (the cap); an older row past it gets a plain answer, never a crash.
                locked.length > MAX_SPOTS
                ? `${locked.length} are locked in. Take ${locked.length - MAX_SPOTS} off first (16 at most).`
              : locked.length % 2 === 1
                ? `Needs an even number locked in. ${locked.length} are.`
                : f.anyResult
                  ? 'Games have started.'
                  : undefined;
  const onTeam = new Set(rows.teams.flatMap((x) => [x.player_a, x.player_b]).filter((x): x is string => !!x));
  const lockedSet = new Set(locked);
  const teams: AdminDayTeam[] = rows.teams.map((x) => {
    const ps = [x.player_a, x.player_b].map((id) => ({
      id,
      name: id ? (names.get(id) ?? 'A player') : 'Empty',
      level: id ? (levels.get(id) ?? 300) : 0,
      ...(id && !lockedSet.has(id) ? { gone: true as const } : {}),
    }));
    return { id: x.id, seat: x.seat, name: x.name, players: ps, total: ps[0].level + ps[1].level, pool: x.pool === 'A' || x.pool === 'B' ? x.pool : null, out: !!x.out_at };
  });
  const games: AdminDayGame[] = f.games.map((g) => {
    const r = f.resolved.get(g.num);
    const side = (seat: number | null | undefined) => {
      const x = seat ? f.bySeat.get(seat) : undefined;
      return seat ? { seat, name: x?.name ?? `Team ${seat}`, players: x ? [x.player_a, x.player_b].filter((id): id is string => !!id).map((id) => names.get(id) ?? 'A player') : [] } : null;
    };
    return {
      num: g.num,
      round: g.round,
      court: g.court,
      courtNumber: courtNumbersOf(t)?.[g.court - 1] ?? null,
      stage: g.stage as AdminDayGame['stage'],
      pool: g.pool === 'A' || g.pool === 'B' ? g.pool : null,
      a: side(r?.a),
      b: side(r?.b),
      ...(r?.a ? {} : { waitA: r?.tied ? 'Tied' : slotName(g.slot_a) }),
      ...(r?.b ? {} : { waitB: r?.tied ? 'Tied' : slotName(g.slot_b) }),
      playTo: g.play_to,
      // Zip 71/72: no answer waits. The result is the winner (an unanswered We won from before Zip 71 counts as one), with its score.
      winner: f.results.get(g.num)?.winner ?? null,
      scoreA: typeof g.score_a === 'number' && !g.skipped ? g.score_a : null,
      scoreB: typeof g.score_b === 'number' && !g.skipped ? g.score_b : null,
      skipped: !!g.skipped,
      resultBy: g.result_by,
      ...(g.claim_by && g.result_by === 'players' ? { by: names.get(g.claim_by) ?? 'A player' } : {}),
      ...(f.tieLabel.get(g.num) ? { tieLabel: f.tieLabel.get(g.num) } : {}),
      started: f.startedNums.has(g.num),
      ...(f.roll.held.has(g.num) ? { held: true as const } : {}),
      ...(f.series.bestOf3 && g.stage === 'final' ? { finalGame: f.series.nums.indexOf(g.num) + 1 } : {}),
    };
  });
  // Zip 58: the ties still being settled (the wheel not spun, its games still being played, or the organizer's picks).
  const ties: AdminTieView[] = f.blocks
    .filter((b) => !b.order)
    .map((b) => {
      const side = (seat: number) => sideFor(f, names, seat);
      const picks = b.record?.kind === 'pick' ? b.record.picks.filter((x) => b.seats.includes(x)) : [];
      return {
        key: b.key,
        mode: b.mode,
        target: b.target,
        pool: b.pool,
        teams: b.seats.map((seat) => ({ seat, ...side(seat) })),
        spinner: b.spinner ? side(b.spinner) : null,
        ...(b.record?.bye != null ? { bye: { seat: b.record.bye, index: b.seats.indexOf(b.record.bye), ...side(b.record.bye) } } : {}),
        ...(f.spunAt.get(b.key) ? { spunAt: f.spunAt.get(b.key) } : {}),
        needPicks: b.needPicks,
        picked: picks.map((x) => side(x).name),
        picks,
      };
    });
  // After publishing, before any result: the teams no longer match the players locked in (a back out, a late join).
  const gone = teams.flatMap((x) => x.players.filter((p) => p.gone && p.id).map((p) => p.name));
  const spare = locked.filter((id) => !onTeam.has(id)).map((id) => names.get(id) ?? 'A player');
  const fix =
    phase === 'published' && !f.anyResult && !f.over && format === 'doubles' && (gone.length || spare.length)
      ? {
          gone,
          spare,
          text: [gone.length ? `${list(gone)} ${gone.length === 1 ? 'is' : 'are'} not locked in now.` : '', spare.length ? `${list(spare)} ${spare.length === 1 ? 'is' : 'are'} on no team.` : '']
            .filter(Boolean)
            .join(' '),
        }
      : null;
  // Swap in candidates for Player left: locked in but on no team, then paid standby.
  const spares = [
    ...locked.filter((id) => !onTeam.has(id)).map((id) => ({ id, name: names.get(id) ?? 'A player', standby: false })),
    ...tickets
      .filter((k) => k.signup_status === 'in' && k.place === 'line' && k.credit_cents + k.paid_cents >= k.price_cents && !onTeam.has(k.player_id))
      .map((k) => ({ id: k.player_id, name: k.display_name, standby: true })),
  ];
  const sug = f.check?.suggest ?? null;
  return {
    phase,
    canDraft: !why && phase !== 'published',
    ...(why ? { why } : {}),
    lockedIn: locked.length,
    teams,
    courtNumbers: courtNumbersOf(t),
    courts: courtsOf(t),
    games,
    plan: rows.teams.length ? { gameTo: f.plan.gameTo, rounds: f.plan.rounds, fits: f.plan.fits, minutesUsed: f.plan.minutesUsed } : null,
    round: f.check?.current ?? null,
    anyResult: f.anyResult,
    started: f.started,
    over: f.over,
    paused: !!t.paused_at,
    timeCheck: sug
      ? { text: timeCheckWords(f.check!.behind, sug.fromRound, sug.to, clockLabel(f.end), sug.stillOver), fromRound: sug.fromRound, to: sug.to, key: `tc:${t.id}:r${f.check!.current ?? 0}` }
      : null,
    ...(organizerShorterNote(shorterNote(f), f.check, f.end) ? { timeNote: organizerShorterNote(shorterNote(f), f.check, f.end) } : {}),
    // Zip 121: the night's own end estimate (the CourtReserve "may run long" card).
    ...(f.check ? { finishMin: f.check.finish } : {}),
    fix,
    spares,
    ...(ties.length ? { ties } : {}),
    ...(phase === 'published' && f.games.length ? { courtsNow: courtsNowOf(f), sittingNow: sittingNowOf(f, names), standings: standingsNowOf(f, names) } : {}),
    ...(phase === 'published' && f.pace.offer ? { bonus: f.pace.offer } : {}),
    ...(phase === 'published' && f.warmUp ? { warmUp: true as const } : {}),
    ...(phase === 'published' && f.breakNow ? { breakNow: breakView(f.breakNow, nowMs) } : {}),
    ...(f.series.bestOf3 ? { bestOf3: { wins: f.series.wins, winner: f.series.winner } } : {}),
    // After the end time an open mark keeps its line (They're here, Not coming); only a new Running late is closed then.
    ...(phase === 'published' && f.games.length && (!f.over || f.lateNow.length) ? { late: lateViewOf(f, names, nowMs) } : {}),
    ...(phase === 'published' ? maybeOf(t, rows, tz, nowMs) : {}),
  };
}

/** Zip 119: the schedule's games as the Might be late reorder reads them. */
const slotGames = (games: readonly GameRow[]) => games.map((g) => ({ num: g.num, round: g.round, court: g.court, stage: g.stage, a: g.slot_a, b: g.slot_b, id: g.id }));
/** Zip 119: nothing of the night has happened yet (no result, no saved court, nothing called off): the schedule's order may still change. */
const untouched = (games: readonly GameRow[]) => games.every((g) => !g.winner && !g.claim && !g.skipped && !isPinText(g.claim_at));

/**
 * Zip 119: Might be late on the teams card (published, before the night starts, nothing played): only on a schedule with a round robin to
 * reorder (5 teams on 2 courts). Each tagged team and the round it now sits.
 */
function maybeOf(t: TournamentRow, rows: DayRows, tz: string, nowMs: number): { maybe?: MaybeView } {
  if (!t.final_date || nowMs >= nightStartMs(t, tz) || !untouched(rows.games)) return {};
  const tags = parseMaybe(t.maybe_json);
  const seatOf = new Map(rows.teams.map((x) => [x.id, x.seat]));
  const r = reorderRoundRobin(slotGames(rows.games), rows.teams.length, tags.flatMap((u) => (seatOf.has(u) ? [seatOf.get(u)!] : [])));
  if (!r) return {};
  return { maybe: { can: true, tagged: tags.filter((u) => seatOf.has(u)).map((u) => ({ unit: u, words: r.gave.has(seatOf.get(u)!) ? sitWords(r.gave.get(seatOf.get(u)!)!) : 'no sit to give' })) } };
}

/**
 * Zip 119: Running late on the organizer's night card. The teams late now (mark order) with the 15 minute nudge, and who can be marked: a team
 * still in the night, not late now, with a game still to start (a team on a court, or done for the night, has nothing to hold).
 */
function lateViewOf(f: DayFacts, names: ReadonlyMap<string, string>, nowMs: number): LateView {
  const playersOf = (x: TeamRow) => [x.player_a, x.player_b].filter((id): id is string => !!id).map((id) => names.get(id) ?? 'A player');
  const nowIso = new Date(nowMs).toISOString();
  const lateIds = new Set(f.lateNow.map((x) => x.mark.u));
  const toStart = new Set(
    f.games
      .filter((g) => !decided(g) && !f.startedNums.has(g.num))
      .flatMap((g) => [f.resolved.get(g.num)?.a, f.resolved.get(g.num)?.b])
      .filter((x): x is number => typeof x === 'number'),
  );
  return {
    now: f.lateNow.map(({ mark, seat }) => {
      const nudge = nudgeWords(mark.at, nowIso);
      return { unit: mark.u, players: playersOf(f.bySeat.get(seat)!), at: mark.at, ...(nudge ? { nudge } : {}) };
    }),
    choices: f.over ? [] : f.teams.filter((x) => !x.out_at && !lateIds.has(x.id) && toStart.has(x.seat)).map((x) => ({ unit: x.id, players: playersOf(x) })),
  };
}

/** Zip 88: the organizer's Standings sheet on the night card: each group's table (THE TIE RULE, as players see it). */
function standingsNowOf(f: DayFacts, names: ReadonlyMap<string, string>): NonNullable<AdminDayView['standings']> {
  const planned = f.games.map(asPlanned);
  return groupsOf(f.teams.length).map((grp) => ({
    pool: grp.pool,
    rows: groupTable(f.teams.length, planned, f.results, f.out, f.records, (grp.pool ?? 'P') as GroupKey, f.gone).rows.map((r) => {
      const x = f.bySeat.get(r.seat);
      return {
        name: x?.name ?? `Team ${r.seat}`,
        players: x ? [x.player_a, x.player_b].filter((id): id is string => !!id).map((id) => names.get(id) ?? 'A player') : [],
        record: recordLabel(r),
        chip: diffLabel(r.diff),
        ...(x?.out_at ? { out: true as const } : {}),
      };
    }),
  }));
}

/**
 * Zip 88 (Alex): SAVE THE COURTS (Locked doubles; see saveAmericanoCourts): every game on a court now, or played, gets its court written into
 * its row once (court, claim_at "on:<when>"), so it never moves later (a team removed, a pool score cleared during the semis). After every
 * write of the night, and before one that could change who plays. updated_at is not touched.
 */
export async function saveDoublesCourts(ctx: Ctx, t: TournamentRow, tz: string): Promise<void> {
  if (!t.teams_at) return;
  const day = await loadDay(ctx.db, t.id);
  if (!day.games.length) return;
  const f = facts(t, day.teams, day.games, tz, ctx.nowMs, day.ties ?? []);
  const writes = f.games.filter((g) => f.startedNums.has(g.num) && !isPinText(g.claim_at));
  if (!writes.length) return;
  await ctx.db.batch(
    writes.map((g) =>
      ctx.db
        .prepare("UPDATE tournament_games SET court = ?, claim_at = ? WHERE id = ? AND (claim_at IS NULL OR claim_at NOT LIKE 'on:%')")
        .bind(g.court, pinText(f.roll.startAt.get(g.num) ?? 0), g.id),
    ),
  );
}

/** Zip 88: each court now (the game on it, the last game it finished). */
const courtsNowOf = (f: DayFacts): CourtNow[] =>
  f.roll.onCourt.map((num, i) => ({ court: i + 1, num, last: f.roll.lastOn[i], ...(f.roll.waiting[i] != null ? { waiting: f.roll.waiting[i]! } : {}) }));

/** Zip 88: the players of the teams that sit now (teams still in the night, seat order): not on a court, not in a waiting court's Done box. */
function sittingNowOf(f: DayFacts, names: ReadonlyMap<string, string>): string[] {
  const shown = new Set(f.roll.onCourt.map((num, i) => num ?? f.roll.lastOn[i]).filter((x): x is number => x !== null));
  const on = new Set(f.games.filter((g) => f.liveNums.has(g.num) || shown.has(g.num)).flatMap((g) => [f.resolved.get(g.num)?.a, f.resolved.get(g.num)?.b]));
  return f.teams
    .filter((x) => !on.has(x.seat) && !x.out_at)
    .flatMap((x) => [x.player_a, x.player_b])
    .filter((id): id is string => !!id)
    .map((id) => names.get(id) ?? 'A player');
}

const list = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// ---------------------------------------------------------------------------------------------------------------------
// A player's view
// ---------------------------------------------------------------------------------------------------------------------

/** "Game 1", "Semifinal", "Final", "3rd place". */
const stageLabel = (stage: string) => (stage === 'semi' ? 'Semifinal' : stage === 'final' ? 'Final' : stage === 'third' ? '3rd place' : 'Game');
/** Zip 89: a best of 3 Final's games are "Final · Game 1", "Final · Game 2", "Final · Game 3". */
const finalLabel = (f: DayFacts, g: GameRow) => (g.stage === 'final' && f.series.bestOf3 ? `Final · Game ${f.series.nums.indexOf(g.num) + 1}` : stageLabel(g.stage));

export function playerDayView(
  t: TournamentRow,
  signups: readonly SignupRow[],
  rows: DayRows,
  playerId: string,
  tz: string,
  nowMs: number,
): PlayerDayView {
  const names = new Map(signups.map((s) => [s.player_id, s.display_name]));
  const f = facts(t, rows.teams, rows.games, tz, nowMs, rows.ties ?? []);
  const playersOf = (x: TeamRow) => [x.player_a, x.player_b].filter((id): id is string => !!id).map((id) => names.get(id) ?? 'A player');
  const mine = rows.teams.find((x) => x.player_a === playerId || x.player_b === playerId) ?? null;
  const seat = mine?.seat ?? null;
  const pools = !!poolSizes(rows.teams.length);
  const real = realTimes(t);
  // The live window (Alex's PM): from 30 minutes before the start until the tournament is over (piece 4's End tournament; until then, 6 hours
  // after the night's end, so the morning after Home is back to normal).
  const startMs = t.final_date ? startMsOf(t.final_date, real.start, tz) : Infinity;
  const today = nowMs >= Math.min(startMs - LIVE_BEFORE_MS, nightStartMs(t, tz)) && nowMs < startMs + real.minutes * 60_000 + LIVE_AFTER_MS;
  // My games: the ones I am in (decided or not), then the playoff game I may still reach.
  const games: PlayerDayGame[] = [];
  let poolNo = 0;
  const sideOf = (g: GameRow): 'a' | 'b' | null => {
    const r = f.resolved.get(g.num);
    return r?.a === seat ? 'a' : r?.b === seat ? 'b' : null;
  };
  let firstOpen = true;
  const lateSeats = new Set(f.lateNow.map((x) => x.seat));
  // The round being played: the first with a game still to play.
  const roundNow = Math.min(f.check?.current ?? Infinity, ...f.games.filter((g) => !decided(g)).map((g) => g.round));
  // Zip 112 (Alex): a round robin night on 2 courts (4 or 5 teams; Pick your partner later too) says "Round 1" ... on every row, and a team's
  // round without a game (5 teams: one team sits each round) is a Break row. 1 court (one game a round) and pools keep "Game 1", "Game 2".
  const shape = shapeOf(t, rows.teams.length);
  const poolRoundNums = [...new Set(f.games.filter((g) => g.stage === 'pool').map((g) => g.round))].sort((a, b) => a - b);
  const poolGamesIn = (r: number) => f.games.filter((g) => g.stage === 'pool' && g.round === r).length;
  // Zip 115 (the brief): Pick your partner on 2 courts uses this look on its pools nights too (Round N rows, Break rows, the playoff block).
  const partner = isPartner(t);
  const roundRows = (partner || !pools) && (shape.shape === 'rr' || (partner && shape.shape === 'pools')) && shape.courtsUsed === 2 && poolRoundNums.some((r) => poolGamesIn(r) >= 2);
  // Zip 115: Pick your partner's repeat games say "Rematch" (a regular game against a team they already played tonight).
  const rematch = partner ? rematchNums(f.games.map(asPlanned)) : new Set<number>();
  for (const g of f.games) {
    if (seat === null) break;
    const side = sideOf(g);
    if (!side) continue;
    const r = f.resolved.get(g.num)!;
    const other = side === 'a' ? r.b : r.a;
    const res = f.results.get(g.num)!;
    const done = !!res.skipped || !!res.winner;
    const opp = other ? f.bySeat.get(other) : null;
    const entry: PlayerDayGame = {
      num: g.num,
      label: g.stage === 'pool' ? (roundRows ? `Round ${g.round}` : `Game ${++poolNo}`) : g.stage === 'tie' ? (f.tieLabel.get(g.num) ?? 'Playoff') : finalLabel(f, g),
      stage: g.stage as PlayerDayGame['stage'],
      round: g.round,
      // Zip 88: a game's court is known once it is on one (rolling courts).
      // Zip 119: a held game waiting on a free court shows that court (picture 6).
      court: f.startedNums.has(g.num) ? courtNo(t, g.court) : f.roll.waiting.includes(g.num) ? courtNo(t, f.roll.waiting.indexOf(g.num) + 1) : null,
      opponent: opp ? { name: opp.name, players: playersOf(opp) } : null,
      ...(opp ? {} : { pending: r.tied ? 'Decided by the tie' : 'Not decided yet' }),
      state: done ? 'done' : firstOpen ? 'next' : 'later',
      ...(done && res.winner ? { won: res.winner === side } : {}),
      // Zip 72: the score from their side (mine first): "Won 11–7", "Lost 7–11".
      ...(done && res.winner && typeof res.scoreA === 'number' && typeof res.scoreB === 'number'
        ? { score: side === 'a' ? { mine: res.scoreA, theirs: res.scoreB } : { mine: res.scoreB, theirs: res.scoreA } }
        : {}),
      playTo: g.play_to,
      ...(g.skipped ? { skipped: true as const } : {}),
      // Zip 58: a tie game is played as soon as both its teams are known (a pool can be done while the other still plays).
      // Zip 71: an old disputed game (from before no confirming) is the organizer's to settle: no buttons on it.
      // Zip 88: Enter score as soon as the game is on a court (rolling courts).
      ...(!done && opp && f.started && !g.disputed_at && f.startedNums.has(g.num) ? { onNow: true as const } : {}),
      // Zip 118: on a court past its table time and no score yet: Enter score shows more prominently (a gentle nudge, nothing else).
      ...(!done && opp && f.started && !g.disputed_at && f.dueNums.has(g.num) ? { scoreDue: true as const } : {}),
      ...(rematch.has(g.num) ? { rematch: true as const } : {}),
      // Zip 119: the other team is late now (the small "Late" tag).
      ...(!done && other && lateSeats.has(other) ? { late: true as const } : {}),
    };
    if (!done) firstOpen = false;
    games.push(entry);
  }
  // The playoff they may still reach, while it is not decided (mock 16: "Final · If you finish in the top 2 · Against the other finalist").
  if (seat !== null && !f.out.has(seat)) {
    const myPool = mine?.pool === 'A' || mine?.pool === 'B' ? (mine.pool as 'A' | 'B') : null;
    const playoff = f.games.filter((g) => g.stage !== 'pool');
    const inSemi = playoff.some((g) => g.stage === 'semi' && sideOf(g));
    const semisOpen = playoff.filter((g) => g.stage === 'semi').some((g) => !f.resolved.get(g.num)?.a || !f.resolved.get(g.num)?.b);
    const fin = playoff.find((g) => g.stage === 'final');
    const finOpen = !!fin && (!f.resolved.get(fin.num)?.a || !f.resolved.get(fin.num)?.b);
    const add = (stage: 'semi' | 'final' | 'third', pending: string, g?: GameRow) =>
      games.push({ num: g?.num ?? 0, label: stageLabel(stage), stage, round: g?.round ?? 0, court: null, opponent: null, pending, state: firstOpen ? 'next' : 'later', playTo: PLAYOFF_TO });
    const poolSeats = groupsOf(rows.teams.length).find((x) => x.seats.includes(seat))?.seats ?? [];
    const semisRr = !pools && playoff.some((g) => g.stage === 'semi');
    const stillIn = () => {
      // Out of reach once the group is done and they finished below the places that go on.
      const st = standings(f.games.map(asPlanned), f.results, poolSeats, f.out);
      const done = f.games.filter((g) => g.stage === 'pool' && poolSeats.includes(Number(g.slot_a.slice(1)))).every(decided);
      return !done || (st.find((x) => x.seat === seat)?.rank ?? 99) <= (semisRr ? 4 : 2) || st.some((x) => x.tied && x.seat === seat);
    };
    // Zip 112: 3rd or 4th is still possible (the group not done, or finished there, or tied).
    const stillInThird = () => {
      const st = standings(f.games.map(asPlanned), f.results, poolSeats, f.out);
      const done = f.games.filter((g) => g.stage === 'pool' && poolSeats.includes(Number(g.slot_a.slice(1)))).every(decided);
      const rank = st.find((x) => x.seat === seat)?.rank ?? 99;
      return !done || (rank >= 3 && rank <= 4) || st.some((x) => x.tied && x.seat === seat);
    };
    if (semisRr) {
      // Zip 89: a round robin night with the semifinals bonus: the top 4 go on (1st vs 4th, 2nd vs 3rd).
      if (semisOpen && !inSemi && stillIn()) {
        add('semi', 'If you finish in the top 4', playoff.find((g) => g.stage === 'semi'));
        add('final', 'If you win your semifinal', fin);
      } else if (inSemi && finOpen) add('final', 'If you win your semifinal', fin);
    } else if (pools) {
      if (semisOpen && !inSemi && stillIn()) {
        add('semi', slotWords('semi', myPool), playoff.find((g) => g.stage === 'semi'));
        add('final', 'If you win your semifinal', fin);
      } else if (inSemi && finOpen) add('final', 'If you win your semifinal', fin);
    } else {
      // (Zip 112 review: not when this team is already in the Final, e.g. 1st while a tie decides 2nd.)
      if (fin && finOpen && !sideOf(fin) && stillIn()) add('final', slotWords('final', null), fin);
      // Zip 112 (Alex): 2 courts have a 3rd place game: "3rd place · If you finish 3rd or 4th" while 3rd or 4th can still happen.
      const third = playoff.find((g) => g.stage === 'third');
      const thirdOpen = !!third && (!f.resolved.get(third.num)?.a || !f.resolved.get(third.num)?.b);
      if (roundRows && third && thirdOpen && !sideOf(third) && stillInThird()) add('third', slotWords('third', null), third);
    }
  }
  // Zip 112 (Alex): the Break rows (round robin nights on 2 courts). A round of the round robin in which this team has no game while other teams
  // play. Over once the night has moved past it, or (rolling courts) once a later game of theirs is on a court or done. The one current row (the
  // only blue one): the first row not over, a break or a game, so a team that sits Round 1 has its Break current and its first game later.
  const breaks: PlayerDayBreak[] = [];
  let doneNight = false;
  if (roundRows && seat !== null && !f.out.has(seat)) {
    const mineNums = new Set(games.map((g) => g.num));
    for (const r of poolRoundNums) {
      if (poolGamesIn(r) < 2) continue;
      if (f.games.some((g) => g.stage === 'pool' && g.round === r && sideOf(g))) continue;
      const over = r < roundNow || f.games.some((g) => g.round > r && mineNums.has(g.num) && !!sideOf(g) && (f.startedNums.has(g.num) || decided(g)));
      breaks.push({ round: r, state: over ? 'done' : 'later' });
    }
    // Every row in order (pool rows by round, then the playoffs), and the first one not over is the current one.
    type Item = { round: number; pool: boolean; done: boolean; set: (s: 'next' | 'later') => void };
    const items: Item[] = [
      ...games.map((g) => ({ round: g.round, pool: g.stage === 'pool', done: g.state === 'done', set: (s: 'next' | 'later') => (g.state = s) })),
      ...breaks.map((b) => ({ round: b.round, pool: true, done: b.state === 'done', set: (s: 'next' | 'later') => (b.state = s) })),
    ];
    const order = items.map((x, i) => ({ x, i })).sort((p, q) => (p.x.pool === q.x.pool ? (p.x.pool ? p.x.round - q.x.round : 0) || p.i - q.i : p.x.pool ? -1 : 1));
    let first = true;
    for (const { x } of order) {
      if (x.done) continue;
      x.set(first ? 'next' : 'later');
      first = false;
    }
    // The team is out of the playoffs (5 teams: 5th place): the round robin is in, no playoff game of theirs, none they can still reach.
    const poolIn = f.games.filter((g) => g.stage === 'pool').every(decided);
    const inTie = f.blocks.some((b) => !b.order && b.seats.includes(seat));
    doneNight = poolIn && !inTie && !games.some((g) => g.stage !== 'pool') && games.every((g) => g.state === 'done');
  }
  // Zip 119: a held game never keeps the current row from a game of theirs that is on a court now (the 5 team example: Kitchen Crew plays
  // Round 2 while Round 1 waits for Third Shot Gang). And while their current game waits for a late team: the dark card (pictures 5 and 6).
  const onMine = games.find((g) => g.state !== 'done' && f.liveNums.has(g.num));
  if (onMine && onMine.state !== 'next') {
    for (const g of games) if (g.state === 'next') g.state = 'later';
    for (const b of breaks) if (b.state === 'next') b.state = 'later';
    onMine.state = 'next';
  }
  const heldNow = !onMine && seat !== null ? games.find((g) => g.state === 'next' && f.roll.held.has(g.num)) : undefined;
  const lateCard: LateCard | undefined = heldNow
    ? lateSeats.has(seat!)
      ? { me: true, kicker: `${heldNow.label} · Running late`, title: 'Your game waits for you', sub: `Next: vs ${heldNow.opponent?.name ?? 'your opponent'}${heldNow.court ? ` on Court ${heldNow.court}` : ''}.` }
      : { me: false, kicker: heldNow.label, title: `Waiting on ${heldNow.opponent?.name ?? 'the other team'}`, sub: 'Your game starts when they arrive.' }
    : undefined;
  // The header: "Game 2 of 3" (or "Pool play · Round 1 of 3" with pools), "Semifinal", "Final", "Done".
  const poolGames = games.filter((g) => g.stage === 'pool');
  const poolDone = poolGames.filter((g) => g.state === 'done').length;
  const poolRounds = Math.max(0, ...f.games.filter((g) => g.stage === 'pool').map((g) => g.round));
  const next = games.find((g) => g.state === 'next');
  let label: string;
  let done = poolDone;
  let total = Math.max(1, poolGames.length);
  if (pools && !roundRows && Number.isFinite(roundNow) && roundNow <= poolRounds) {
    label = `Group play · Round ${roundNow} of ${poolRounds}`;
    done = roundNow - 1;
    total = poolRounds;
  } else if (roundRows && seat !== null) {
    // Zip 112 (Alex): "Round 4 of 6" (the round robin's rounds plus the Final round; plus the semifinals round when they are in), then
    // "Semifinal", "Final" or "3rd place" once the team's playoff game is the current row. Waiting for the standings: the round being played.
    const semisIn = f.games.some((g) => g.stage === 'semi');
    total = poolRounds + (semisIn ? 2 : 1);
    const brk = breaks.find((b) => b.state === 'next');
    if (brk || (next && next.stage === 'pool')) {
      const round = brk ? brk.round : next!.round;
      label = `Round ${round} of ${total}`;
      done = round - 1;
    } else if (next && next.opponent) {
      label = next.label;
      done = next.stage === 'final' || next.stage === 'third' ? total - 1 : poolRounds;
    } else if (next && Number.isFinite(roundNow) && roundNow <= poolRounds) {
      label = `Round ${roundNow} of ${total}`;
      done = roundNow - 1;
    } else if (next) {
      label = next.label;
      done = poolRounds;
    } else {
      label = 'Done';
      done = total;
    }
  } else if (next && next.stage === 'pool') label = `${next.label} of ${poolGames.length}`;
  else if (next) label = next.label;
  else label = seat === null ? 'Teams' : 'Done';
  // Games being played now that are not theirs.
  const live = f.games
    .filter((g) => f.started && f.liveNums.has(g.num) && !sideOf(g))
    .map((g) => {
      const r = f.resolved.get(g.num)!;
      const team = (seat: number) => ({ name: f.bySeat.get(seat)!.name, players: playersOf(f.bySeat.get(seat)!) });
      // Zip 70 (dry run fix 6): a playoff game is named for what it is ("Final", "3rd place", "Semifinal", "Game A"), a pool game by its round.
      const label = g.stage === 'pool' ? `Round ${g.round}` : g.stage === 'tie' ? (f.tieLabel.get(g.num) ?? 'Playoff') : finalLabel(f, g);
      return r.a && r.b ? { round: g.round, label, court: courtNo(t, g.court), a: team(r.a), b: team(r.b) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  // Zip 58: a tie for a playoff place still being settled (this player's group first), and who is already through while it is.
  const pendingTies = f.blocks.filter((b) => !b.order);
  const myGroup: GroupKey | null = mine ? (mine.pool === 'A' || mine.pool === 'B' ? mine.pool : 'P') : null;
  const blk = pendingTies.find((b) => b.group === myGroup) ?? pendingTies[0] ?? null;
  const through = new Map<number, 'final' | 'semi'>();
  if (blk) {
    for (const g of f.games) {
      if (g.stage !== 'final' && g.stage !== 'semi') continue;
      const r = f.resolved.get(g.num);
      for (const x of [r?.a, r?.b]) if (x && !through.has(x)) through.set(x, g.stage);
    }
  }
  const side = (x: number) => sideFor(f, names, x);
  let tie: PlayerTieView | undefined;
  let playoff: PlayoffRow[] | undefined;
  if (blk) {
    const spun = blk.mode === 'wheel' && blk.record?.bye != null;
    tie = {
      key: blk.key,
      state: blk.mode === 'pick' ? 'pick' : spun ? 'playoff' : 'spin',
      target: blk.target,
      teams: blk.seats.map(side),
      spinner: blk.spinner ? side(blk.spinner) : null,
      ...(blk.spinner !== null && seat === blk.spinner && !spun && mine && !mine.out_at ? { canSpin: true as const } : {}),
      ...(spun ? { bye: { ...side(blk.record!.bye!), index: blk.seats.indexOf(blk.record!.bye!) } } : {}),
      ...(spun && f.spunAt.get(blk.key) ? { spunAt: f.spunAt.get(blk.key) } : {}),
    };
    if (spun) playoff = playoffRows(t, f, names, blk);
  }
  // Zip 58 (picture 22): the other game being played beside this player's Final (the 3rd place game, both teams known).
  const nextMine = games.find((g) => g.state === 'next');
  const third = f.games.find((g) => g.stage === 'third' && !decided(g));
  const thirdR = third ? f.resolved.get(third.num) : undefined;
  const alsoNow = nextMine?.stage === 'final' && nextMine.opponent && third && thirdR?.a && thirdR?.b ? { label: '3rd place', court: courtNo(t, third.court), a: side(thirdR.a), b: side(thirdR.b) } : undefined;
  // Standings: THE TIE RULE (shared/tournamentSchedule.ts standings); with pools, where each team plays the round now (or round 1 before the
  // night). Zip 72: once any pool game has a score, each row has its point difference chip ("+4 pts"), which takes the place of "where".
  const showRound = Number.isFinite(roundNow) ? roundNow : 1;
  const planned = f.games.map(asPlanned);
  const scored = f.games.some((g) => g.stage === 'pool' && !g.skipped && !!scoresOf(g) && !!f.results.get(g.num)?.winner);
  const standingsOut = groupsOf(rows.teams.length).map((grp) => ({
    pool: grp.pool,
    rows: groupTable(rows.teams.length, planned, f.results, f.out, f.records, (grp.pool ?? 'P') as GroupKey, f.gone).rows.map((r) => {
      const x = f.bySeat.get(r.seat)!;
      const here = f.games.find((g) => g.round === showRound && g.stage === 'pool' && (g.slot_a === `T${r.seat}` || g.slot_b === `T${r.seat}`));
      return {
        rank: r.rank,
        name: x.name,
        players: playersOf(x),
        record: recordLabel(r),
        ...(scored ? { diff: r.diff } : {}),
        ...(r.seat === seat ? { me: true as const } : {}),
        ...(r.tied ? { tied: true as const } : {}),
        ...(x.out_at ? { out: true as const } : {}),
        ...(pools && showRound <= poolRounds && !scored ? { where: here ? `Court ${courtNo(t, here.court)}` : 'Sits' } : {}),
        ...(through.get(r.seat) ? { through: through.get(r.seat) } : {}),
      };
    }),
  }));
  // The night's times (pools): pool play, the semifinals, the Final and 3rd place, from the real start and each round's length now.
  const night: { label: string; time: string }[] = [];
  if (pools) {
    const byRound = new Map<number, GameRow[]>();
    for (const g of f.games) byRound.set(g.round, [...(byRound.get(g.round) ?? []), g]);
    // Zip 89: play starts after the warm-up.
    let at = real.start + WARM_UP;
    let semiAt: number | null = null;
    let finalAt: number | null = null;
    for (const [round, all] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
      // Zip 80: a round waiting for tie games (to 5) starts no earlier than they end; the tie games are not its playoff minutes.
      const list = all.some((g) => g.stage !== 'tie') ? all.filter((g) => g.stage !== 'tie') : all;
      at = Math.max(at, f.tiesEnd.get(round) ?? -Infinity);
      if (list.some((g) => g.stage === 'semi') && semiAt === null) semiAt = at;
      if (list.some((g) => g.stage === 'final') && finalAt === null) finalAt = at;
      at += list.every((g) => g.stage === 'pool') ? ROUND_MINUTES[Math.max(...list.map((g) => g.play_to)) as GameTo] : PLAYOFF_MINUTES;
    }
    night.push({ label: `Group play · ${poolRounds} rounds`, time: clockLabel(real.start) });
    if (semiAt !== null) night.push({ label: 'Semifinals', time: clockLabel(about(semiAt)) });
    if (finalAt !== null) night.push({ label: f.games.some((g) => g.stage === 'third') ? 'Final and 3rd place' : 'Final', time: clockLabel(about(finalAt)) });
  }
  const note = shorterNote(f);
  // Zip 74 (pictures pair-3 and pair-5): the night's two alerts at the top of a player's Home, the night only.
  const shortAlert = today && f.started && !f.over ? shortAlertOf(t.id, f.games.map((g) => ({ round: g.round, playTo: g.play_to, pool: g.stage === 'pool', decided: decided(g) })), f.plan.gameTo) : undefined;
  // Zip 89: a best of 3 Final: one alert for the series (its first game's key), while the series is still open; the court of the game on now.
  const finFirst = f.games.find((g) => g.stage === 'final');
  const finGame = f.series.bestOf3 ? (f.games.find((g) => g.stage === 'final' && !decided(g)) ?? finFirst) : finFirst;
  const finR = finGame ? f.resolved.get(finGame.num) : undefined;
  const finOpenNow = f.series.bestOf3 ? f.series.winner === null : !!finGame && !decided(finGame);
  const finalAlert =
    today && !f.over && seat !== null && mine && !mine.out_at && finGame && finFirst && finR?.a && finR?.b && (finR.a === seat || finR.b === seat) && finOpenNow
      ? {
          key: `final:${t.id}:${finFirst.num}:${finR.a}-${finR.b}`,
          title: f.series.bestOf3 ? `You’re in the Final! Best of 3 games to ${PLAYOFF_TO}.` : `You’re in the Final! It goes to ${PLAYOFF_TO} points.`,
          sub: f.startedNums.has(finGame.num) || !f.series.bestOf3 ? `Head to Court ${courtNo(t, finGame.court)}.` : 'Your court shows when it frees up.',
        }
      : undefined;
  // Zip 58: while a tie is settled the bar says so (picture 20: "Tied for the final"; picture 21: "Playoff").
  if (tie && today) {
    label = tie.state === 'playoff' ? 'Playoff' : tie.target === 'semi' ? 'Tied for the semifinals' : tie.target === 'third' ? 'Tied for 3rd place' : 'Tied for the final';
  }
  return {
    // Either partner can rename their team until their team's first game has a score (then the pencil and the dice disappear).
    // Zip 88: until their team's first game has a score (no longer the start time).
    team: mine ? { name: mine.name, players: playersOf(mine), seat: mine.seat, ...(!teamHasScore(rows.games, mine.seat) && !mine.out_at ? { canRename: true as const } : {}) } : null,
    teams: rows.teams.map((x) => ({ name: x.name, players: playersOf(x), ...(x.seat === seat ? { me: true as const } : {}), ...(x.out_at ? { out: true as const } : {}) })),
    pools,
    games,
    ...(roundRows ? { roundRows: true as const } : {}),
    ...(breaks.length ? { breaks } : {}),
    ...(doneNight ? { doneNight: true as const } : {}),
    started: f.started,
    today,
    beginsAt: clockLabel(real.start),
    // Zip 88: game day, the night not started (planned or Start now): "Games start soon", with its countdown in the last 30 minutes.
    ...(t.final_date && t.final_date === todayKey(nowMs, tz) && !f.started && !f.over && seat !== null ? { startsSoon: { startsAt: new Date(startMs).toISOString() } } : {}),
    courtsSet: !!courtNumbersOf(t),
    progress: { label, done, total },
    live,
    standings: standingsOut,
    night,
    ...(note ? { timeNote: note } : {}),
    ...(shortAlert ? { shortAlert } : {}),
    ...(finalAlert ? { finalAlert } : {}),
    ...(t.paused_at ? { paused: true as const } : {}),
    ...(today && seat !== null && f.warmUp ? { warmUp: true as const } : {}),
    ...(today && seat !== null && f.breakNow ? { breakNow: breakView(f.breakNow, nowMs) } : {}),
    ...(tie ? { tie } : {}),
    ...(playoff && playoff.length ? { playoff } : {}),
    ...(alsoNow ? { alsoNow } : {}),
    ...(mine && mine.changed_at && t.teams_at
      ? {
          partnerNote: {
            key: `partner:${mine.id}:${mine.changed_at}:${playerId}`,
            text: `Your new partner is ${playersOf(mine).find((n) => n !== names.get(playerId)) ?? 'on your card'}.`,
          },
        }
      : {}),
    ...(lateCard && !t.paused_at ? { lateCard } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's taps
// ---------------------------------------------------------------------------------------------------------------------

/** The tournament, its sign-ups, tickets, teams and games, read fresh for a write. */
async function readAll(ctx: Ctx, t: TournamentRow) {
  const db = ctx.db;
  const [s, k] = await db.batch([
    db.prepare(`SELECT s.*, p.display_name, p.is_active, NULL AS first_level FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? ORDER BY s.joined_at, s.rowid`).bind(t.id),
    db
      .prepare(
        `SELECT k.*, p.display_name, COALESCE(s.status, 'out') AS signup_status FROM tournament_tickets k JOIN players p ON p.id = k.player_id
         LEFT JOIN tournament_signups s ON s.tournament_id = k.tournament_id AND s.player_id = k.player_id WHERE k.tournament_id = ? ORDER BY k.place_at, k.rowid`,
      )
      .bind(t.id),
  ]);
  // A database before 0027 has no teams table: say so plainly (the organizer screens then offer nothing that writes).
  const ready = await db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'tournament_games'").first().catch(() => null);
  if (!ready) throw new HttpError(409, 'tournaments_not_ready', 'Teams are not set up on this site yet.');
  const day = await loadDay(db, t.id);
  return { signups: s.results as unknown as SignupRow[], tickets: k.results as unknown as TicketWithName[], ...day };
}

/** The style as the screens show it (an odd count, or 12 (Zip 92), after Pay by plays Americano). */
function shownFormat(t: TournamentRow, tickets: readonly TicketWithName[], nowMs: number, tz: string): TournamentFormat {
  const f: TournamentFormat = t.format === 'americano' ? 'americano' : 'doubles';
  // Zip 183: a Pickup tourney keeps the format the organizer picked (6, 12 and 14 can play Pick your partner).
  if ((t as { quick?: true }).quick) return f;
  if (styleDecided(t, nowMs) && !salesClosed(t, tz, nowMs) && !isPartner(t) && playsAmericano(lockedInIds(tickets as TicketWithName[]).length)) return 'americano';
  return f;
}

const bad = (code: string, message: string): never => {
  throw new HttpError(409, code, message);
};

/** Rows to write for a set of teams (seat order) and their games. Guarded by `when` (SQL that must hold when the batch lands). */
export function writeTeamsAndGames(
  db: D1Database,
  t: TournamentRow,
  teams: { id: string; name: string; a: string | null; b: string | null; pool: string | null; changed: boolean; out: string | null; keepChanged?: string | null }[],
  games: PlannedGame[] | null,
  playTo: GameTo,
  nowIso: string,
  when: string,
  whenValues: unknown[],
) {
  // Zip 119: Might be late: the tagged teams' sits first (only the order of the round robin's rounds; with no tag, the games as planned).
  const tags = parseMaybe(t.maybe_json);
  const tagSeats = tags.flatMap((u) => {
    const i = teams.findIndex((x) => x.id === u);
    return i >= 0 ? [i + 1] : [];
  });
  if (games && tagSeats.length) games = reorderRoundRobin(games.map((g) => ({ ...g, a: g.a, b: g.b })), teams.length, tagSeats)?.games ?? games;
  const out = [
    db.prepare(`DELETE FROM tournament_games WHERE tournament_id = ? AND ${when}`).bind(t.id, ...whenValues),
    db.prepare(`DELETE FROM tournament_teams WHERE tournament_id = ? AND ${when}`).bind(t.id, ...whenValues),
    ...teams.map((x, i) =>
      db
        .prepare(
          `INSERT INTO tournament_teams (id, tournament_id, seat, name, player_a, player_b, pool, out_at, changed_at, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${when}`,
        )
        .bind(x.id, t.id, i + 1, x.name, x.a, x.b, x.pool, x.out, x.changed ? nowIso : (x.keepChanged ?? null), nowIso, nowIso, ...whenValues),
    ),
    ...(games ?? []).map((g) =>
      db
        .prepare(
          `INSERT INTO tournament_games (id, tournament_id, num, round, court, stage, pool, slot_a, slot_b, play_to, skipped, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ? WHERE ${when}`,
        )
        .bind(newId(), t.id, g.num, g.round, g.court, g.stage, g.pool, g.a, g.b, g.stage === 'pool' ? playTo : PLAYOFF_TO, nowIso, nowIso, ...whenValues),
    ),
  ];
  return out;
}

/** The games of a set of teams (seats 1..n): the schedule and the plan's game length for this night's courts and hours. */
export function gamesFor(t: TournamentRow, teamCount: number, totals?: readonly number[]): { games: PlannedGame[]; playTo: GameTo } {
  // Zip 115: Pick your partner: the same schedule with the repeat rounds between similar team totals (seat order totals).
  if (isPartner(t)) {
    const p = partnerPlan(teamCount * 2, courtsOf(t), realTimes(t).minutes);
    return { games: partnerSchedule(teamCount, courtsOf(t), totals ?? new Array(teamCount).fill(0), p), playTo: p.gameTo };
  }
  const plan = nightPlan(teamCount * 2, courtsOf(t), realTimes(t).minutes, 'doubles');
  // Zip 89 (Alex): the semifinals and the best of 3 Final the plan builds in (they fit at the table's pace).
  return { games: withBuiltIn(schedule(teamCount, courtsOf(t)), plan.builtIn), playTo: plan.gameTo };
}

/** Teams in pool order with their pools (6 teams and more): Pool A first. */
function withPools<T extends { total: number }>(teams: T[]): (T & { pool: 'A' | 'B' | null })[] {
  if (!poolSizes(teams.length)) return teams.map((x) => ({ ...x, pool: null }));
  const pools = poolsOf(teams.map((x) => x.total));
  const tagged = teams.map((x, i) => ({ ...x, pool: pools[i] }));
  return [...tagged.filter((x) => x.pool === 'A'), ...tagged.filter((x) => x.pool === 'B')];
}

/**
 * POST /api/admin/tournament/:id/teams { action, ... }: the organizer's team taps.
 *   draft                  Draft teams (or draw again: `redo`)
 *   swap { a, b }          swap two players between teams (before any result)
 *   rename { teamId, name }
 *   publish                players see their team; the games are made
 *   unpublish              back to the draft (before any result)
 *   fix                    after a back out or a late join, before any result: pair the left-over players by closest level and publish again
 *   courts { numbers }     the venue's court numbers ([9, 10])
 */
export async function teamsAction(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const action = v.oneOf(body.action, 'action', ['draft', 'redo', 'swap', 'rename', 'publish', 'unpublish', 'fix', 'courts', 'count', 'pairs'] as const);
  const all = await readAll(ctx, t);
  const tz = group.timezone;
  const view = adminDayView(t, shownFormat(t, all.tickets, ctx.nowMs, tz), all.signups, all.tickets, all, tz, ctx.nowMs);
  const nowIso = ctx.nowIso;
  const levelOf = new Map(all.signups.map((s) => [s.player_id, s.approved_level ?? s.picked_level]));
  const nameOf = new Map(all.signups.map((s) => [s.player_id, s.display_name]));
  const notPublished = '(SELECT teams_at FROM tournaments WHERE id = ?) IS NULL';
  const noResult = 'NOT EXISTS (SELECT 1 FROM tournament_games WHERE tournament_id = ? AND (winner IS NOT NULL OR claim IS NOT NULL OR skipped = 1))';

  // How many courts (Finalize's Courts row, changed from the plan check card): only before the teams are published (the games follow it).
  if (action === 'count') {
    const n = body.courts === 1 ? 1 : body.courts === 2 ? 2 : bad('invalid_courts', 'Pick 1 or 2 courts.');
    if (t.teams_at) bad('tournament_changed', 'The teams are published. Edit teams first.');
    if (!t.final_date) bad('tournament_changed', 'Finalize the date first.');
    const [res] = await ctx.db.batch([
      ctx.db
        .prepare(`UPDATE tournaments SET courts = ?, court_numbers = CASE WHEN json_array_length(COALESCE(court_numbers, '[]')) = ? THEN court_numbers ELSE NULL END, updated_at = ? WHERE id = ? AND teams_at IS NULL`)
        .bind(n, n, nowIso, t.id),
      // Zip 70: down to 1 court, no second court is lost: kept late drops get their credit back in this same step.
      ...releaseKeptStatements(ctx.db, group.id, t.id, nowIso),
    ]);
    if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    await audit(ctx.db, group.id, null, 'tournament_courts', { tournament: t.name, count: n }, nowIso);
    return { ok: true };
  }

  if (action === 'courts') {
    const raw = body.numbers;
    const nums = Array.isArray(raw) ? raw : [];
    if (nums.length !== courtsOf(t) || !nums.every((n) => Number.isInteger(n) && n >= 1 && n <= 16) || new Set(nums).size !== nums.length) {
      throw new HttpError(400, 'invalid_courts', `Pick ${courtsOf(t) === 1 ? 'the court' : 'two different courts'}.`);
    }
    await ctx.db.prepare('UPDATE tournaments SET court_numbers = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(nums), nowIso, t.id).run();
    await audit(ctx.db, group.id, null, 'tournament_courts', { tournament: t.name, courts: nums.join(' and ') }, nowIso);
    return { ok: true };
  }

  // Zip 115: Pick your partner's LOCK TEAMS: the approved pairs become the teams (strongest total first, pools balanced by total), published with
  // their games in one step (the repeat rounds between similar totals are part of them). No draw: players picked their partners.
  if (action === 'pairs') {
    if (!isPartner(t)) bad('not_partner', 'This tournament is not Pick your partner.');
    if (view.phase === 'published') return { ok: true, changed: false };
    if (!view.canDraft) bad('cannot_draft', view.why ?? 'Teams cannot be locked now.');
    const state = pairState(partnerRowsOf(all.signups));
    const ready = teamsFromPairs(state, new Set(lockedInIds(all.tickets)), nameOf);
    if (!ready.ok) bad('pairs_not_ready', ready.why);
    const pairs = ready.ok ? ready.pairs : [];
    // Names: the pair's own, else one nobody has (any case).
    const used = new Set(pairs.map((p) => (p.teamName ?? '').toLowerCase()).filter(Boolean));
    const teams = pairs
      .map((p, i) => {
        const name = p.teamName ?? suggestTeamName([...used], () => 0);
        used.add(name.toLowerCase());
        return { id: newId(), name, player_a: p.a, player_b: p.b, total: (levelOf.get(p.a) ?? 300) + (levelOf.get(p.b) ?? 300), i };
      })
      .sort((x, y) => y.total - x.total || x.i - y.i);
    const ordered = withPools(teams);
    const { games, playTo } = gamesFor(t, ordered.length, ordered.map((x) => x.total));
    const res = await ctx.db.batch([
      ctx.db.prepare('UPDATE tournaments SET teams_at = ?, updated_at = ? WHERE id = ? AND teams_at IS NULL').bind(nowIso, nowIso, t.id),
      ...writeTeamsAndGames(
        ctx.db,
        t,
        ordered.map((x) => ({ id: x.id, name: x.name, a: x.player_a, b: x.player_b, pool: x.pool, changed: false, out: null })),
        games,
        playTo,
        nowIso,
        '(SELECT teams_at FROM tournaments WHERE id = ?) = ?',
        [t.id, nowIso],
      ),
    ]);
    if ((res[0].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    await audit(ctx.db, group.id, null, 'tournament_teams_published', { tournament: t.name, teams: ordered.length, games: games.length, pairs: true }, nowIso);
    return { ok: true };
  }

  if (action === 'draft' || action === 'redo') {
    // Zip 115: Pick your partner never draws teams (Lock teams uses the pairs players picked).
    if (isPartner(t)) bad('not_draft', 'Pick your partner: lock the pairs as teams.');
    if (!view.canDraft) bad('cannot_draft', view.why ?? 'Teams are published. Use Edit teams first.');
    const players: DraftPlayer[] = lockedInIds(all.tickets).map((id) => ({ id, name: nameOf.get(id) ?? 'A player', level: levelOf.get(id) ?? 300 }));
    const current: Pair[] | undefined =
      action === 'redo' && all.teams.length
        ? all.teams
            .filter((x) => x.player_a && x.player_b)
            .map((x) => [players.find((p) => p.id === x.player_a), players.find((p) => p.id === x.player_b)] as Pair)
            .filter((p) => p[0] && p[1])
        : undefined;
    const pairs = draftTeams(players, Math.random, current);
    const teams = pairs.map((p, i) => ({ id: newId(), name: all.teams[i]?.name ?? TEAM_NAMES[i] ?? `Team ${i + 1}`, a: p[0].id, b: p[1].id, pool: null, changed: false, out: null }));
    await ctx.db.batch(writeTeamsAndGames(ctx.db, t, teams, null, 11, nowIso, notPublished, [t.id]));
    await audit(ctx.db, group.id, null, 'tournament_teams_drafted', { tournament: t.name, teams: teams.length, redo: action === 'redo' }, nowIso);
    return { ok: true, note: draftNote(pairs) };
  }

  if (action === 'rename') {
    const teamId = v.id(body.teamId, 'teamId');
    const name = readTeamName(body.name);
    if (all.teams.some((x) => x.id !== teamId && x.name.toLowerCase() === name.toLowerCase())) throw new HttpError(400, 'invalid_name', 'Another team has that name.');
    // The organizer can rename any team at any time (also after Game 1). No two teams of a tournament share a name, checked when it lands.
    const res = await ctx.db.prepare(`UPDATE tournament_teams SET name = ?, updated_at = ? WHERE id = ? AND tournament_id = ? AND ${NAME_FREE}`).bind(name, nowIso, teamId, t.id, t.id, name, teamId).run();
    if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'Another team has that name, or this just changed. Look again.');
    const row = all.teams.find((x) => x.id === teamId);
    await audit(ctx.db, group.id, null, 'tournament_team_named', { tournament: t.name, team: name, ...(row ? { players: [row.player_a, row.player_b].map((id) => (id ? (nameOf.get(id) ?? 'A player') : '')).filter(Boolean).join(' + ') } : {}) }, nowIso);
    return { ok: true };
  }

  if (action === 'swap') {
    if (view.anyResult) bad('games_started', 'Games have started. Use Player left.');
    const a = v.id(body.a, 'a');
    const b = v.id(body.b, 'b');
    const ta = all.teams.find((x) => x.player_a === a || x.player_b === a);
    const tb = all.teams.find((x) => x.player_a === b || x.player_b === b);
    if (!ta || !tb || ta.id === tb.id) bad('tournament_changed', 'Pick two players on different teams.');
    const put = (x: TeamRow, from: string, to: string) => (x.player_a === from ? { a: to, b: x.player_b } : { a: x.player_a, b: to });
    const na = put(ta!, a, b);
    const nb = put(tb!, b, a);
    const published = !!t.teams_at;
    const res = await ctx.db.batch([
      ctx.db
        .prepare(`UPDATE tournament_teams SET player_a = ?, player_b = ?, updated_at = ?, changed_at = ? WHERE id = ? AND updated_at = ? AND ${noResult}`)
        .bind(na.a, na.b, nowIso, published ? nowIso : null, ta!.id, ta!.updated_at, t.id),
      ctx.db
        .prepare(`UPDATE tournament_teams SET player_a = ?, player_b = ?, updated_at = ?, changed_at = ? WHERE id = ? AND updated_at = ? AND ${noResult}`)
        .bind(nb.a, nb.b, nowIso, published ? nowIso : null, tb!.id, tb!.updated_at, t.id),
    ]);
    if ((res[0].meta?.changes ?? 0) === 0 || (res[1].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    await audit(ctx.db, group.id, null, 'tournament_teams_swapped', { tournament: t.name, players: `${nameOf.get(a) ?? 'A player'} and ${nameOf.get(b) ?? 'a player'}` }, nowIso);
    return { ok: true };
  }

  if (action === 'publish') {
    if (view.phase !== 'draft') bad('tournament_changed', 'Draft the teams first.');
    if (!view.canDraft) bad('cannot_draft', view.why ?? 'Teams cannot be published now.');
    const lockedSet = new Set(lockedInIds(all.tickets));
    const members = all.teams.flatMap((x) => [x.player_a, x.player_b]);
    if (members.some((id) => !id || !lockedSet.has(id)) || members.length !== lockedSet.size) bad('roster_changed', 'Who is locked in changed. Redo the draw.');
    const ordered = withPools(all.teams.map((x) => ({ ...x, total: (levelOf.get(x.player_a!) ?? 0) + (levelOf.get(x.player_b!) ?? 0) })));
    const { games, playTo } = gamesFor(t, ordered.length, ordered.map((x) => x.total));
    const res = await ctx.db.batch([
      ctx.db.prepare('UPDATE tournaments SET teams_at = ?, updated_at = ? WHERE id = ? AND teams_at IS NULL').bind(nowIso, nowIso, t.id),
      ...writeTeamsAndGames(
        ctx.db,
        t,
        ordered.map((x) => ({ id: x.id, name: x.name, a: x.player_a, b: x.player_b, pool: x.pool, changed: false, out: null })),
        games,
        playTo,
        nowIso,
        '(SELECT teams_at FROM tournaments WHERE id = ?) = ?',
        [t.id, nowIso],
      ),
    ]);
    if ((res[0].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    await audit(ctx.db, group.id, null, 'tournament_teams_published', { tournament: t.name, teams: ordered.length, games: games.length }, nowIso);
    return { ok: true };
  }

  if (action === 'unpublish') {
    if (view.phase !== 'published') return { ok: true, changed: false };
    if (view.anyResult) bad('games_started', 'Games have started. The teams stay.');
    const res = await ctx.db.batch([
      ctx.db.prepare(`UPDATE tournaments SET teams_at = NULL, updated_at = ? WHERE id = ? AND teams_at IS NOT NULL AND ${noResult}`).bind(nowIso, t.id, t.id),
      ctx.db.prepare(`DELETE FROM tournament_games WHERE tournament_id = ? AND (SELECT teams_at FROM tournaments WHERE id = ?) IS NULL`).bind(t.id, t.id),
    ]);
    if ((res[0].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    await audit(ctx.db, group.id, null, 'tournament_teams_unpublished', { tournament: t.name }, nowIso);
    return { ok: true };
  }

  // fix: pair the left-over players (partners whose teammate is gone, and players on no team) by closest level, then publish again.
  if (!view.fix) return { ok: true, changed: false };
  const lockedSet = new Set(lockedInIds(all.tickets));
  const keep = all.teams.filter((x) => x.player_a && x.player_b && lockedSet.has(x.player_a) && lockedSet.has(x.player_b));
  const kept = new Set(keep.flatMap((x) => [x.player_a!, x.player_b!]));
  const loose = [...lockedSet].filter((id) => !kept.has(id)).sort((x, y) => (levelOf.get(y) ?? 0) - (levelOf.get(x) ?? 0));
  if (loose.length % 2 === 1) bad('odd_count', `Locked doubles needs an even number. ${lockedSet.size} are locked in.`);
  if (keep.length + loose.length / 2 < 3) bad('cannot_draft', 'Needs at least 6 locked in.');
  // Names: kept teams keep theirs; a reused team keeps its own; a new team gets a name nobody has.
  const reused = all.teams.filter((x) => !keep.includes(x) && [x.player_a, x.player_b].some((id) => id && loose.includes(id)));
  const used = new Set([...keep, ...reused].map((x) => x.name.toLowerCase()));
  const freeNames = TEAM_NAMES.filter((n) => !used.has(n.toLowerCase()));
  // Closest level: neighbors in level order.
  const taken = new Set<string>();
  const fresh = Array.from({ length: loose.length / 2 }, (_, i) => {
    const old = all.teams.find((x) => x.player_a === loose[i * 2] || x.player_b === loose[i * 2] || x.player_a === loose[i * 2 + 1] || x.player_b === loose[i * 2 + 1]);
    const own = old && !keep.includes(old) && !taken.has(old.id) ? old : null;
    if (own) taken.add(own.id);
    return { id: own ? own.id : newId(), name: own ? own.name : (freeNames.shift() ?? `Team ${keep.length + i + 1}`), player_a: loose[i * 2], player_b: loose[i * 2 + 1], changed: true, changed_at: null as string | null };
  });
  const ordered = withPools([...keep.map((x) => ({ ...x, changed: false })), ...fresh].map((x) => ({ ...x, total: (levelOf.get(x.player_a!) ?? 0) + (levelOf.get(x.player_b!) ?? 0) })));
  // A kept team keeps its earlier partner note (changed_at).
  const { games, playTo } = gamesFor(t, ordered.length, ordered.map((x) => x.total));
  await ctx.db.batch(
    writeTeamsAndGames(
      ctx.db,
      t,
      ordered.map((x) => ({ id: x.id, name: x.name, a: x.player_a, b: x.player_b, pool: x.pool, changed: x.changed, out: null, keepChanged: x.changed_at ?? null })),
      games,
      playTo,
      nowIso,
      noResult,
      [t.id],
    ),
  );
  await audit(ctx.db, group.id, null, 'tournament_teams_fixed', { tournament: t.name, paired: fresh.map((x) => `${nameOf.get(x.player_a) ?? 'A player'} and ${nameOf.get(x.player_b) ?? 'a player'}`).join('; ') }, nowIso);
  return { ok: true, paired: fresh.length };
}

/**
 * POST /api/admin/tournament/:id/games { action, ... }: the organizer on game night (mocks 48 to 50).
 *   result { num, a, b, seen }                  Zip 72: set or fix any game's score (picture pair-5: two numbers); it is the result
 *   result { num, winner: null, seen }          clear it (the game is to play again)
 *   apply { fromRound, to }                      the Time check: pool games from that round on are played to 9 or 7
 *   pause / resume
 *   left { playerId, swapIn? }                   a player left: swap in another player, or (no swapIn) the team sits out its later games
 */
export async function gamesAction(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  // Zip 88: Start now (both styles): the night starts at this moment instead of the planned start. One task_log row, written once.
  if (body.action === 'start') {
    const out = await startNow(ctx, group, t);
    // The night's first games are on their courts now: saved (Americano's rows are written by the night's first save).
    if (t.format === 'americano') await saveAmericanoCourts(ctx, t, group.timezone);
    else await saveDoublesCourts(ctx, t, group.timezone);
    return out;
  }
  // Zip 119: Might be late (before the night; both styles).
  if (body.action === 'maybe') return maybeTap(ctx, group, t, body);
  // Zip 119: Running late, They're here, Not coming (both styles).
  if (body.action === 'late' || body.action === 'here' || body.action === 'notComing') return lateTap(ctx, group, t, body);
  // Zip 61: an Americano night has its own controls (scores, not who won), server/americanoDay.ts.
  if (t.format === 'americano') return americanoGamesAction(ctx, body);
  if (!t.teams_at) bad('tournament_changed', 'The teams are not published.');
  const action = v.oneOf(body.action, 'action', ['result', 'apply', 'pause', 'resume', 'left', 'spin', 'pick', 'bonus', 'skipBreak'] as const);
  if (action === 'pause' || action === 'resume' || action === 'apply') return doublesGamesAction(ctx, body, group, t, action);
  // Zip 88: the courts as they are, saved before this tap changes anything, and again after it (a result, a team leaving, the wheel's games).
  await saveDoublesCourts(ctx, t, group.timezone);
  const out = await doublesGamesAction(ctx, body, group, t, action);
  await saveDoublesCourts(ctx, t, group.timezone);
  return out;
}

async function doublesGamesAction(
  ctx: Ctx,
  body: Record<string, unknown>,
  group: Awaited<ReturnType<typeof organizerOn>>,
  t: TournamentRow,
  action: 'result' | 'apply' | 'pause' | 'resume' | 'left' | 'spin' | 'pick' | 'bonus' | 'skipBreak',
) {
  const nowIso = ctx.nowIso;
  const day = await loadDay(ctx.db, t.id);
  // Zip 89: Add a round (the offer the screen showed, by its key).
  if (action === 'bonus') return addDoublesBonus(ctx, group, t, day, body);
  // Zip 89: Skip break: the round after the break goes on its courts now.
  if (action === 'skipBreak') {
    const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
    if (!f.breakNow) bad('tournament_changed', 'The break is over.');
    const n = await skipBreakWrite(ctx, day.games.filter((g) => g.round === f.breakNow!.round && !f.startedNums.has(g.num)));
    await audit(ctx.db, group.id, null, 'tournament_break_skipped', { tournament: t.name, round: f.breakNow!.round }, nowIso);
    return { ok: true, games: n };
  }

  // Zip 58: the organizer spins the wheel (always allowed: the team that spins may not be looking), or picks for four or more tied.
  if (action === 'spin') return spinTie(ctx, group, t, day, v.text(body.key, 'key', { max: 80 }), 'organizer');
  if (action === 'pick') return pickTie(ctx, group, t, day, body);

  if (action === 'pause' || action === 'resume') {
    await ctx.db.prepare(`UPDATE tournaments SET paused_at = ${action === 'pause' ? '?' : 'NULL'}, updated_at = ? WHERE id = ?`).bind(...(action === 'pause' ? [nowIso] : []), nowIso, t.id).run();
    await audit(ctx.db, group.id, null, action === 'pause' ? 'tournament_paused' : 'tournament_resumed', { tournament: t.name }, nowIso);
    return { ok: true };
  }

  if (action === 'apply') {
    const from = Number(body.fromRound);
    const to = Number(body.to);
    if (!Number.isInteger(from) || from < 1 || (to !== 9 && to !== 7)) throw new HttpError(400, 'invalid_apply', 'Pick a round and 9 or 7.');
    // Zip 92: a game already on a court keeps its length (never shortened mid-game).
    const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
    const onCourt = [...f.startedNums];
    const res = await ctx.db
      .prepare(
        `UPDATE tournament_games SET play_to = ?, updated_at = ? WHERE tournament_id = ? AND stage = 'pool' AND round >= ? AND play_to > ? AND winner IS NULL AND claim IS NULL AND skipped = 0
           AND num NOT IN (${onCourt.map(() => '?').join(', ') || '-1'})`,
      )
      .bind(to, nowIso, t.id, from, to, ...onCourt)
      .run();
    await audit(ctx.db, group.id, null, 'tournament_time_check', { tournament: t.name, round: from, to, games: res.meta?.changes ?? 0 }, nowIso);
    return { ok: true, games: res.meta?.changes ?? 0 };
  }

  if (action === 'result') {
    const num = Number(body.num);
    const g = day.games.find((x) => x.num === num);
    if (!g) bad('tournament_changed', 'That game is not on the schedule.');
    // Zip 72: a result is a score (two numbers, not equal); `winner: null` clears it. A winner without a score is refused (every game has one).
    const clear = body.winner === null && body.a === undefined && body.b === undefined;
    const pair = clear ? null : readPair(body, 'a', 'b');
    const winner = pair ? (pair[0] > pair[1] ? 'a' : 'b') : null;
    const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
    const r = f.resolved.get(num);
    if (winner && (!r?.a || !r?.b)) bad('not_ready', 'Both teams of that game are not known yet.');
    // Zip 88: a score for a game still waiting for a court is refused (a Fix of a game that has one is always fine).
    if (winner && !f.startedNums.has(num) && !decided(g!)) bad('not_yet', NOT_ON_COURT);
    // What the organizer saw (the screen sends the result it showed: who won and the score): a tap on a game that changed since does nothing.
    const seen = body.seen && typeof body.seen === 'object' ? (body.seen as { winner?: unknown; scoreA?: unknown; scoreB?: unknown }) : null;
    const sideOk = (x: unknown) => x === null || x === 'a' || x === 'b';
    const numOk = (x: unknown) => x === null || x === undefined || (Number.isInteger(x) && (x as number) >= 0);
    if (seen && (!sideOk(seen.winner ?? null) || !numOk(seen.scoreA) || !numOk(seen.scoreB))) throw new HttpError(400, 'invalid_seen', 'Look again.');
    const res = await ctx.db
      .prepare(
        `UPDATE tournament_games SET winner = ?, score_a = ?, score_b = ?, claim = NULL, claim_by = NULL, disputed_at = NULL, skipped = 0,
           result_at = CASE WHEN skipped = 1 THEN ? ELSE COALESCE(result_at, ?) END, result_by = ?,
           seat_a = ?, seat_b = ?, updated_at = ?
         WHERE id = ? AND updated_at = ? ${seen ? "AND (CASE WHEN skipped = 1 THEN NULL WHEN winner IS NOT NULL THEN winner WHEN disputed_at IS NULL THEN claim END) IS ? AND score_a IS ? AND score_b IS ?" : ''}
           AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = tournament_games.tournament_id AND tt.status = 'tickets')`,
      )
      .bind(
        winner,
        pair ? pair[0] : null,
        pair ? pair[1] : null,
        // Zip 88: a game called off (skipped) and then cleared was never played: no finish time, it is to play (it goes on a court as usual).
        winner ? nowIso : null,
        winner ? nowIso : null,
        winner ? 'organizer' : null,
        winner ? r!.a : null,
        winner ? r!.b : null,
        nowIso,
        g!.id,
        g!.updated_at,
        ...(seen ? [seen.winner ?? null, seen.scoreA ?? null, seen.scoreB ?? null] : []),
      )
      .run();
    if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    const nameOf = (seat: number | null | undefined) => (seat ? (f.bySeat.get(seat)?.name ?? 'A team') : 'A team');
    const winSeat = winner ? (winner === 'a' ? r?.a : r?.b) : null;
    const winTeam = winSeat ? f.bySeat.get(winSeat) : undefined;
    const pnames = new Map<string, string>(((await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ?').bind(group.id).all<{ id: string; display_name: string }>()).results ?? []).map((p) => [p.id, p.display_name]));
    await audit(
      ctx.db,
      group.id,
      null,
      'tournament_result',
      {
        tournament: t.name,
        game: num,
        winner: winner ? nameOf(winSeat) : null,
        ...(pair ? { score: `${Math.max(...pair)} to ${Math.min(...pair)}` } : {}),
        ...(winTeam ? { winnerPlayers: [winTeam.player_a, winTeam.player_b].map((id) => (id ? (pnames.get(id) ?? 'A player') : '')).filter(Boolean).join(' + ') } : {}),
        by: 'organizer',
      },
      nowIso,
    );
    return { ok: true };
  }

  // left: a player left during the night.
  const playerId = v.id(body.playerId, 'playerId');
  const team = day.teams.find((x) => x.player_a === playerId || x.player_b === playerId);
  if (!team) bad('tournament_changed', 'They are on no team.');
  const names = new Map<string, string>(
    ((await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ?').bind(group.id).all<{ id: string; display_name: string }>()).results ?? []).map((p) => [p.id, p.display_name]),
  );
  if (body.swapIn !== undefined && body.swapIn !== null) {
    const swapIn = v.id(body.swapIn, 'swapIn');
    const all = await readAll(ctx, t);
    const view = adminDayView(t, 'doubles', all.signups, all.tickets, day, group.timezone, ctx.nowMs);
    if (!view.spares.some((s) => s.id === swapIn)) bad('tournament_changed', 'They cannot swap in. Look again.');
    const [a, b] = team!.player_a === playerId ? [swapIn, team!.player_b] : [team!.player_a, swapIn];
    const standby = view.spares.find((x) => x.id === swapIn)?.standby === true;
    // Zip 130 (round 2): with the Overachiever award's switch on, the swap is written down with the team change, in the same batch (the award
    // settings as read; the batch lands whole or not at all): the games of this team already on a court or finished count for the player who
    // left, every later one for the player who came in. Off: nothing is written.
    const read = await ctx.db.prepare(`SELECT award_pick, ${OVER_SWITCH_SQL} AS on_ FROM tournaments WHERE id = ?`).bind(t.id).first<{ award_pick: string | null; on_: number | null }>();
    const overOn = !!read?.on_;
    const fs = overOn ? facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []) : null;
    const before = fs
      ? day.games
          .filter((g) => (fs.resolved.get(g.num)?.a === team!.seat || fs.resolved.get(g.num)?.b === team!.seat) && (decided(g) || fs.startedNums.has(g.num) || (g.claim_at ?? '').startsWith('on:')))
          .map((g) => g.num)
      : [];
    const awardNow = read?.award_pick ?? null;
    const [res, sw] = await ctx.db.batch([
      ctx.db
        .prepare(
          'UPDATE tournament_teams SET player_a = ?, player_b = ?, changed_at = ?, updated_at = ? WHERE id = ? AND updated_at = ? AND NOT EXISTS (SELECT 1 FROM tournament_teams o WHERE o.tournament_id = ? AND (o.player_a = ? OR o.player_b = ?))',
        )
        .bind(a, b, nowIso, nowIso, team!.id, team!.updated_at, t.id, swapIn, swapIn),
      ...(overOn
        ? [
            ctx.db
              .prepare('UPDATE tournaments SET award_pick = ? WHERE id = ? AND award_pick IS ? AND EXISTS (SELECT 1 FROM tournament_teams WHERE id = ? AND updated_at = ? AND (player_a = ? OR player_b = ?))')
              .bind(withOverSwap(awardNow, { seat: team!.seat, out: playerId, in: swapIn, at: nowIso, before }), t.id, awardNow, team!.id, nowIso, swapIn, swapIn),
          ]
        : []),
    ]);
    if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    if (overOn && (sw?.meta?.changes ?? 0) === 0) {
      // The award settings changed between the read and the batch (Edit awards, Prizes): the swap is written on the settings as they are now.
      for (let i = 0; i < 5; i++) {
        const cur = (await ctx.db.prepare('SELECT award_pick FROM tournaments WHERE id = ?').bind(t.id).first<{ award_pick: string | null }>())?.award_pick ?? null;
        const w = await ctx.db
          .prepare('UPDATE tournaments SET award_pick = ? WHERE id = ? AND award_pick IS ?')
          .bind(withOverSwap(cur, { seat: team!.seat, out: playerId, in: swapIn, at: nowIso, before }), t.id, cur)
          .run();
        if ((w.meta?.changes ?? 0) > 0) break;
        if (i === 4) bad('tournament_changed', 'The swap is in. Look again.');
      }
    }
    // Alex: a paid standby player who takes over plays for their hold, so it becomes their spot (it no longer comes back as credit at the end of the
    // night). No money moves: the hold is already paid in full (a spot needs that, the ticket's own check), only its place changes. At the 16-spot
    // cap the hold stays on standby (the cap trigger would refuse it).
    let spot = false;
    if (standby) {
      const up = await ctx.db
        .prepare(
          `UPDATE tournament_tickets SET place = 'spot', place_at = ?, updated_at = ? WHERE tournament_id = ? AND player_id = ? AND place = 'line'
             AND credit_cents + paid_cents >= price_cents AND (SELECT COUNT(*) FROM tournament_tickets WHERE tournament_id = ? AND place = 'spot') < ${MAX_SPOTS}`,
        )
        .bind(nowIso, nowIso, t.id, swapIn, t.id)
        .run()
        .catch(() => ({ meta: { changes: 0 } }));
      spot = (up.meta?.changes ?? 0) === 1;
    }
    await audit(
      ctx.db,
      group.id,
      null,
      'tournament_player_left',
      { tournament: t.name, player: names.get(playerId) ?? 'A player', swapIn: names.get(swapIn) ?? 'a player', team: team!.name, ...(standby ? { holdToSpot: spot } : {}) },
      nowIso,
    );
    return { ok: true, holdToSpot: spot };
  }
  // The team sits out: its games still to play are skipped (they count for nobody), its played games stay.
  const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
  const skip = day.games.filter((g) => !decided(g) && (f.resolved.get(g.num)?.a === team!.seat || f.resolved.get(g.num)?.b === team!.seat || g.slot_a === `T${team!.seat}` || g.slot_b === `T${team!.seat}`));
  await ctx.db.batch([
    ctx.db.prepare('UPDATE tournament_teams SET out_at = ?, updated_at = ? WHERE id = ? AND out_at IS NULL').bind(nowIso, nowIso, team!.id),
    ...skip.map((g) =>
      ctx.db
        .prepare(
          `UPDATE tournament_games SET skipped = 1, winner = NULL, claim = NULL, disputed_at = NULL, score_a = NULL, score_b = NULL, result_by = 'skipped', result_at = COALESCE(result_at, ?), seat_a = ?, seat_b = ?, updated_at = ? WHERE id = ? AND winner IS NULL`,
        )
        .bind(nowIso, f.resolved.get(g.num)?.a ?? null, f.resolved.get(g.num)?.b ?? null, nowIso, g.id),
    ),
  ]);
  await audit(ctx.db, group.id, null, 'tournament_player_left', { tournament: t.name, player: names.get(playerId) ?? 'A player', team: team!.name, skipped: skip.length }, nowIso);
  return { ok: true, skipped: skip.length };
}

/**
 * Zip 89: ADD A ROUND on a Locked doubles night (the organizer's tap on "Ahead of time"), only the offer the screen showed while it still stands:
 *   SEMIFINALS (4 or 5 teams on 2 courts, the first bonus): 1st vs 4th and 2nd vs 3rd of the round robin, both courts at once, to 11; then the
 *     Final (the semifinal winners) and the 3rd place game (the semifinal losers). The schedule's Final and 3rd place rows (never started) are
 *     renumbered after the two new semifinals, so the game numbers stay in play order exactly as a groups night's schedule has them. A 5th team's
 *     night ends after the round robin (its record stays).
 *   BEST OF 3 FINAL (the next bonus; the first one on nights that already have semifinals, or on 1 court): the Final's games 2 and 3, the same
 *     two teams, to 11, each after the one before (game 3 is part of the night only at 1-1). The 3rd place game stays one game.
 * Every write is guarded on the rows as read (nothing started or scored in the playoffs), in one batch, each step only if the step before it
 * happened. No money moves.
 */
async function addDoublesBonus(ctx: Ctx, group: { id: string; timezone: string }, t: TournamentRow, day: DayRows, body: Record<string, unknown>) {
  const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
  const key = typeof body.key === 'string' ? body.key : '';
  const offer = f.pace.offer;
  if (!offer || offer.key !== key) bad('tournament_changed', 'This just changed. Look again.');
  const ok =
    offer!.kind === 'semis' ? await writeSemis(ctx.db, t, day, ctx.nowIso) : offer!.kind === 'round' ? await writePoolRound(ctx.db, t, day, ctx.nowIso) : await writeBestOf3(ctx.db, t, day, ctx.nowIso);
  if (!ok) bad('tournament_changed', 'This just changed. Look again.');
  await audit(
    ctx.db,
    group.id,
    null,
    'tournament_bonus_round',
    { tournament: t.name, bonus: offer!.kind === 'semis' ? 'semifinals' : offer!.kind === 'round' ? 'round robin round' : 'best of 3 final', pace: Math.round(f.pace.pace ?? 0) },
    ctx.nowIso,
  );
  return { ok: true, bonus: offer!.kind };
}

/**
 * Zip 89: SKIP BREAK (both styles): the round after the break goes on its planned courts at this moment, written as saved courts (court and
 * claim_at "on:<now>"), which rolling courts place at once; nothing else is stored. Only games nothing has happened to yet.
 */
export async function skipBreakWrite(ctx: Ctx, rows: readonly GameRow[]): Promise<number> {
  if (!rows.length) return 0;
  const res = await ctx.db.batch(
    rows.map((g) =>
      ctx.db
        .prepare("UPDATE tournament_games SET claim_at = ? WHERE id = ? AND winner IS NULL AND claim IS NULL AND skipped = 0 AND (claim_at IS NULL OR claim_at NOT LIKE 'on:%')")
        .bind(pinText(ctx.nowMs), g.id),
    ),
  );
  return res.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

/** A game row nothing has happened to yet (no result, not skipped, never put on a court). SQL on the given table alias. */
const freshGame = (alias: string) => `${alias}.winner IS NULL AND ${alias}.claim IS NULL AND ${alias}.skipped = 0 AND (${alias}.claim_at IS NULL OR ${alias}.claim_at NOT LIKE 'on:%')`;
const INSERT_GAME = `INSERT INTO tournament_games (id, tournament_id, num, round, court, stage, pool, slot_a, slot_b, play_to, skipped, created_at, updated_at)`;

/**
 * Zip 89: THE SEMIFINALS write (a round robin night of 4 or 5 teams on 2 courts): the Final and 3rd place rows (never started, the last two game
 * numbers) move one round later and two numbers on, and point at the semifinals' winners and losers; the two semifinals take their numbers:
 * 1st vs 4th on Court 1, 2nd vs 3rd on Court 2, to 11. One batch, each step only if the one before it happened; anything off: put back, false.
 * (The preview's test stage uses it too.)
 */
export async function writeSemis(db: D1Database, t: TournamentRow, day: DayRows, nowIso: string): Promise<boolean> {
  const fin = day.games.find((g) => g.stage === 'final');
  const third = day.games.find((g) => g.stage === 'third');
  if (!fin || !third || day.games.some((g) => g.stage === 'semi' || g.stage === 'tie') || third.num !== fin.num + 1 || Math.max(...day.games.map((g) => g.num)) !== third.num) return false;
  const F = fin.num;
  const R = fin.round;
  const noSemi = `NOT EXISTS (SELECT 1 FROM tournament_games s WHERE s.tournament_id = ? AND s.stage = 'semi' AND s.created_at <> ?)`;
  const res = await db
    .batch([
      db
        .prepare(`UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ?, updated_at = ? WHERE id = ? AND num = ? AND stage = 'third' AND ${freshGame('tournament_games')} AND ${noSemi}`)
        .bind(F + 3, R + 1, `L${F}`, `L${F + 1}`, nowIso, third.id, third.num, t.id, nowIso),
      db
        .prepare(
          `UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ?, updated_at = ? WHERE id = ? AND num = ? AND stage = 'final' AND ${freshGame('tournament_games')} AND ${noSemi}
             AND EXISTS (SELECT 1 FROM tournament_games x WHERE x.id = ? AND x.num = ?)`,
        )
        .bind(F + 2, R + 1, `W${F}`, `W${F + 1}`, nowIso, fin.id, F, t.id, nowIso, third.id, F + 3),
      ...[
        { num: F, court: 1, a: 'P1', b: 'P4' },
        { num: F + 1, court: 2, a: 'P2', b: 'P3' },
      ].map((g) =>
        db
          .prepare(
            `${INSERT_GAME} SELECT ?, ?, ?, ?, ?, 'semi', NULL, ?, ?, ?, 0, ?, ?
               WHERE EXISTS (SELECT 1 FROM tournament_games x WHERE x.id = ? AND x.num = ?) AND ${noSemi}
                 AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ? AND tt.status = 'tickets')`,
          )
          .bind(newId(), t.id, g.num, R, g.court, g.a, g.b, PLAYOFF_TO, nowIso, nowIso, fin.id, F + 2, t.id, nowIso, t.id),
      ),
    ])
    .catch(() => null);
  if (res && res.every((r) => (r.meta?.changes ?? 0) === 1)) return true;
  // A step did not happen (something changed in between): put the two rows back exactly as they were, if they moved.
  await db
    .batch([
      db.prepare(`DELETE FROM tournament_games WHERE tournament_id = ? AND stage = 'semi' AND created_at = ?`).bind(t.id, nowIso),
      db.prepare(`UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ? WHERE id = ? AND updated_at = ?`).bind(fin.num, fin.round, fin.slot_a, fin.slot_b, fin.id, nowIso),
      db.prepare(`UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ? WHERE id = ? AND updated_at = ?`).bind(third.num, third.round, third.slot_a, third.slot_b, third.id, nowIso),
    ])
    .catch(() => undefined);
  return false;
}

/**
 * Zip 92 (🎾91 change 1): ONE MORE ROUND ROBIN ROUND (4 or 5 teams). It goes after the last pool round: the next round of the round robin played
 * again (round (R mod K) + 1 of the K planned rounds, so the rematches come in the round robin's own order and no pair meets a third time before
 * every pair has met twice; with 5 teams the team that sat that round sits again, never the one that sat the round just before). The playoff
 * rows (semifinals, Final, 3rd place; none started) move one round later and as many numbers on as the new games, their "winner / loser of game
 * N" slots following. Played to the length the last pool round is played to now. One batch, each step only if nothing changed in between (no
 * other extra round written meanwhile, every moved row still untouched); anything off: put back, false.
 */
export async function writePoolRound(db: D1Database, t: TournamentRow, day: DayRows, nowIso: string): Promise<boolean> {
  const shape = doublesStructure(day.teams.length, courtsOf(t));
  const pool = day.games.filter((g) => g.stage === 'pool');
  const rest = day.games.filter((g) => g.stage !== 'pool');
  const partner = isPartner(t);
  // Zip 118: pools nights (2 courts) get one more game in each pool too (Locked doubles; Pick your partner keeps round robin nights only).
  if ((shape.shape !== 'rr' && (partner || shape.shape !== 'pools' || shape.courtsUsed !== 2)) || !pool.length || rest.some((g) => g.stage === 'tie' || !(g.winner === null && g.claim === null && g.skipped === 0 && !(g.claim_at ?? '').startsWith('on:'))))
    return false;
  const R = Math.max(...pool.map((g) => g.round));
  // Zip 115: Pick your partner's extra round is the next repeat round (similar team totals first), as the plan's own repeat rounds are. Zip 118
  // (Alex): Locked doubles' extra rounds use the same repeat rule (fewest games first, then fewest meetings, then similar team totals, then not
  // two rounds in a row), and never the same two teams back to back (Locked doubles only; Pick your partner's rule is unchanged).
  const { results } = await db.prepare('SELECT player_id, COALESCE(approved_level, picked_level) AS level FROM tournament_signups WHERE tournament_id = ?').bind(t.id).all<{ player_id: string; level: number }>();
  const lv = new Map(results.map((r) => [r.player_id, Number(r.level) || 300]));
  const totals = [...day.teams].sort((a, b) => a.seat - b.seat).map((x) => (lv.get(x.player_a ?? '') ?? 300) + (lv.get(x.player_b ?? '') ?? 300));
  const tmpl: { court: number; pool: string | null; slot_a: string; slot_b: string }[] = nextRepeatRound(pool.map(asPlanned), day.teams.length, courtsOf(t), totals, { notBackToBack: !partner }).map((g) => ({
    court: g.court,
    pool: g.pool,
    slot_a: g.a,
    slot_b: g.b,
  }));
  if (!tmpl.length) return false;
  const lastTo = Math.min(...pool.filter((g) => g.round === R).map((g) => g.play_to));
  const P = rest.length ? Math.min(...rest.map((g) => g.num)) : Math.max(...pool.map((g) => g.num)) + 1;
  if (pool.some((g) => g.num >= P)) return false;
  const m = tmpl.length;
  const shift = (slot: string) => (/^[WL]\d+$/.test(slot) && Number(slot.slice(1)) >= P ? `${slot[0]}${Number(slot.slice(1)) + m}` : slot);
  // No other extra round was written in between (two taps at once: the second finds the first's rows).
  const noOther = `NOT EXISTS (SELECT 1 FROM tournament_games o WHERE o.tournament_id = ? AND o.stage = 'pool' AND o.round > ? AND o.created_at <> ?)`;
  // Highest number first, so no two rows ever share a number on the way.
  const moved = [...rest].sort((a, b) => b.num - a.num);
  const ids = tmpl.map(() => newId());
  const steps = [
    ...moved.map((g) =>
      db
        .prepare(`UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ?, updated_at = ? WHERE id = ? AND num = ? AND updated_at = ? AND ${freshGame('tournament_games')} AND ${noOther}`)
        .bind(g.num + m, g.round + 1, shift(g.slot_a), shift(g.slot_b), nowIso, g.id, g.num, g.updated_at, t.id, R, nowIso),
    ),
    ...tmpl.map((g, i) =>
      db
        .prepare(
          `${INSERT_GAME} SELECT ?, ?, ?, ?, ?, 'pool', ?, ?, ?, ?, 0, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM tournament_games x WHERE x.tournament_id = ? AND x.num = ?) AND ${noOther}
               AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ? AND tt.status = 'tickets')`,
        )
        .bind(ids[i], t.id, P + i, R + 1, g.court, g.pool, g.slot_a, g.slot_b, lastTo, nowIso, nowIso, t.id, P + i, t.id, R, nowIso, t.id),
    ),
  ];
  const res = await db.batch(steps).catch((e) => (console.error('writePoolRound', e), null));
  if (res && res.every((r) => (r.meta?.changes ?? 0) === 1)) return true;
  // A step did not happen: undo exactly what THIS tap did (review: by its own new ids and the moves that took, never by the time, which a
  // second tap in the same millisecond shares), the moved rows back as they were.
  if (res) {
    const undo = [
      ...ids.filter((_, i) => (res[moved.length + i]?.meta?.changes ?? 0) === 1).map((id) => db.prepare('DELETE FROM tournament_games WHERE id = ?').bind(id)),
      ...moved
        .map((g, i) => ({ g, took: (res[i]?.meta?.changes ?? 0) === 1 }))
        .filter((x) => x.took)
        .sort((a, b) => a.g.num - b.g.num)
        .map(({ g }) => db.prepare('UPDATE tournament_games SET num = ?, round = ?, slot_a = ?, slot_b = ?, updated_at = ? WHERE id = ?').bind(g.num, g.round, g.slot_a, g.slot_b, g.updated_at, g.id)),
    ];
    if (undo.length) await db.batch(undo).catch(() => undefined);
  }
  return false;
}

/**
 * Zip 89: THE BEST OF 3 write: the Final's games 2 and 3 (the same two teams, to 11, a round after the Final's own round and one after that, the
 * next game numbers), only while the Final is the only final game and nothing has happened to it. False when anything was off.
 */
export async function writeBestOf3(db: D1Database, t: TournamentRow, day: DayRows, nowIso: string): Promise<boolean> {
  const finals = day.games.filter((g) => g.stage === 'final');
  if (finals.length !== 1) return false;
  const fin = finals[0];
  const next = Math.max(...day.games.map((g) => g.num)) + 1;
  const oneFinal = `(SELECT COUNT(*) FROM tournament_games x WHERE x.tournament_id = ? AND x.stage = 'final' AND x.created_at <> ?) = 1`;
  const notStarted = `EXISTS (SELECT 1 FROM tournament_games x WHERE x.id = ? AND ${freshGame('x')})`;
  const res = await db
    .batch(
      [1, 2].map((i) =>
        db
          .prepare(
            `${INSERT_GAME} SELECT ?, ?, ?, ?, 1, 'final', NULL, ?, ?, ?, 0, ?, ? WHERE ${oneFinal} AND ${notStarted}
               AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ? AND tt.status = 'tickets')`,
          )
          .bind(newId(), t.id, next + i - 1, fin.round + i, fin.slot_a, fin.slot_b, PLAYOFF_TO, nowIso, nowIso, t.id, nowIso, fin.id, t.id),
      ),
    )
    .catch(() => null);
  if (res && res.every((r) => (r.meta?.changes ?? 0) === 1)) return true;
  await db.prepare(`DELETE FROM tournament_games WHERE tournament_id = ? AND stage = 'final' AND created_at = ? AND id <> ?`).bind(t.id, nowIso, fin.id).run().catch(() => undefined);
  return false;
}

/**
 * Zip 88: Start now. Allowed only when the card offers it (startNowOpen: game day, before the start, the style decided, the teams published on
 * Locked doubles, the courts' numbers set). Writes one task_log row (START_TASK) with this moment; a second tap (two phones) changes nothing.
 * Money never moves: the planned start and end, the court cost, the tickets and the prizes stay as they are.
 */
/**
 * Zip 119 (🎾119.late arrivals): the organizer's three taps for a team (Locked doubles, Pick your partner) or a player (Americano):
 *   late { unit }       Running late: their games wait (shared/rollingCourts.ts holds them); everyone else keeps playing. A game of theirs on a
 *                       court with no score steps off (its saved court is cleared, so its real start is saved when it goes on again).
 *   here { unit }       They're here: their held games go first as courts free up.
 *   notComing { unit }  Not coming: exactly Player left (Locked doubles: the team sits out, no swap in; Americano: their games still to play are
 *                       off), then the mark is closed.
 * Never automatic. The marks are one task_log row (shared/lateArrivals.ts), each write guarded on the marks as read. No money, no scores.
 */
async function lateTap(ctx: Ctx, group: Awaited<ReturnType<typeof organizerOn>>, t: TournamentRow, body: Record<string, unknown>) {
  const action = v.oneOf(body.action, 'action', ['late', 'here', 'notComing'] as const);
  const unit = v.id(body.unit, 'unit');
  const tz = group.timezone;
  const nowIso = ctx.nowIso;
  if (t.status !== 'tickets' || !t.final_date || ctx.nowMs < nightStartMs(t, tz) - LIVE_BEFORE_MS) bad('not_started', 'Running late opens 30 minutes before the start.');
  const am = t.format === 'americano';
  // The courts are saved with the marks as they are at that moment (after the mark is written: the tournament row with the new marks).
  const save = (row: TournamentRow = t) => (am ? saveAmericanoCourts(ctx, row, tz) : saveDoublesCourts(ctx, row, tz));
  // The night as it is now: who can be marked, who is late, and (for Running late) the unit's games on a court with no score.
  let view: LateView;
  let who: string;
  let onCourt: GameRow[] = [];
  let leftId: string | null = null;
  if (am) {
    const night = await readNight(ctx.db, t);
    const f = amFacts(t, night.signups, night.tickets, night.games, tz, ctx.nowMs);
    if (f.over && action === 'late') bad('tournament_changed', 'The night is over.');
    view = amLateView(f, ctx.nowMs);
    who = [...view.now, ...view.choices].find((x) => x.unit === unit)?.players[0] ?? 'A player';
    onCourt = f.games.filter((g) => g.started && !g.winner && !g.claim && !g.skipped && g.row && [...g.a, ...g.b].includes(unit)).map((g) => g.row!);
    leftId = unit;
  } else {
    if (!t.teams_at) bad('tournament_changed', 'The teams are not published.');
    const day = await loadDay(ctx.db, t.id);
    const f = facts(t, day.teams, day.games, tz, ctx.nowMs, day.ties ?? []);
    if (f.over && action === 'late') bad('tournament_changed', 'The night is over.');
    view = lateViewOf(f, new Map(), ctx.nowMs);
    const team = day.teams.find((x) => x.id === unit);
    who = team?.name ?? 'A team';
    onCourt = team ? f.games.filter((g) => f.startedNums.has(g.num) && !decided(g) && (f.resolved.get(g.num)?.a === team.seat || f.resolved.get(g.num)?.b === team.seat)) : [];
    leftId = team?.player_a ?? team?.player_b ?? null;
  }
  const marks = parseLate(t.late_json);
  const isLate = view.now.some((x) => x.unit === unit);
  if (action === 'late') {
    if (isLate) return { ok: true, already: true };
    if (!view.choices.some((x) => x.unit === unit)) bad('tournament_changed', 'They cannot be marked late now. Look again.');
  } else if (!isLate) bad('tournament_changed', 'They are not marked late. Look again.');
  if (action === 'notComing') {
    // Exactly Player left (no swap in), then the mark is closed (a team or player that left is never held again, closed or not).
    if (!leftId) bad('tournament_changed', 'They are on no team.');
    // Americano's Player left opens 15 minutes before the start (its rows are written then); before that the mark stays as it is.
    if (am && ctx.nowMs < nightStartMs(t, tz) - 15 * 60_000) bad('not_started', 'Not coming opens 15 minutes before the start. Until then they stay Running late.');
    if (am) await americanoGamesAction(ctx, { action: 'left', playerId: leftId });
    else {
      await saveDoublesCourts(ctx, t, tz);
      await doublesGamesAction(ctx, { action: 'left', playerId: leftId }, group, t, 'left');
    }
    // Player left is done, so the mark must close: when another tap changed the marks in between, read them again and close it there.
    let row = t;
    let json: string | null = null;
    for (let i = 0; i < 3 && json === null; i++) {
      json = await writeLateMarks(ctx, group.id, row, closeMark(parseLate(row.late_json), unit, 'out', nowIso)).catch(() => null);
      if (json === null) {
        const now = await ctx.db.prepare("SELECT detail FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark'").bind(LATE_TASK + t.id).first<{ detail: string }>();
        row = { ...t, late_json: now?.detail ?? null };
      }
    }
    await save({ ...t, late_json: json ?? row.late_json ?? null });
    return { ok: true };
  }
  // The courts as they are, saved before the mark (everything up to now stays as it was).
  await save();
  const json = await writeLateMarks(ctx, group.id, t, action === 'late' ? [...marks, { u: unit, at: nowIso }] : closeMark(marks, unit, 'here', nowIso));
  if (action === 'late' && onCourt.length) {
    // Their game on a court with no score steps off (it goes first when they arrive, and its real start is saved then).
    await ctx.db.batch(
      onCourt.map((g) =>
        ctx.db.prepare("UPDATE tournament_games SET claim_at = NULL WHERE id = ? AND winner IS NULL AND claim IS NULL AND skipped = 0 AND claim_at LIKE 'on:%'").bind(g.id),
      ),
    );
  }
  await audit(ctx.db, group.id, null, action === 'late' ? 'tournament_late' : 'tournament_here', { tournament: t.name, who }, nowIso);
  // The games that start now (the other court's next game; on They're here, the held game) get their courts saved.
  await save({ ...t, late_json: json });
  return { ok: true };
}

/**
 * Zip 119: MIGHT BE LATE, the organizer's chip (before the night starts, nothing played): tag or untag a team (Locked doubles, Pick your
 * partner: 5 teams on 2 courts) or a player (Americano, a night with sit-outs). Locked doubles: the round robin's rounds are written in the new
 * order (shared/firstSit.ts: who plays whom never changes) in the same batch as the tags, each write guarded on nothing having happened.
 * Americano: only the tags are written; the night (computed until its rows are written) reads them.
 */
async function maybeTap(ctx: Ctx, group: Awaited<ReturnType<typeof organizerOn>>, t: TournamentRow, body: Record<string, unknown>) {
  const unit = v.id(body.unit, 'unit');
  const tz = group.timezone;
  if (t.status !== 'tickets' || !t.final_date || ctx.nowMs >= nightStartMs(t, tz)) bad('tournament_changed', 'The night has started. Might be late is for before it.');
  const tags = parseMaybe(t.maybe_json);
  const on = !tags.includes(unit);
  const next = on ? [...tags, unit] : tags.filter((x) => x !== unit);
  const task = MAYBE_TASK + t.id;
  const json = JSON.stringify(next);
  const fresh = "NOT EXISTS (SELECT 1 FROM tournament_games x WHERE x.tournament_id = ? AND (x.winner IS NOT NULL OR x.claim IS NOT NULL OR x.skipped = 1 OR x.claim_at LIKE 'on:%'))";
  const markWrite =
    t.maybe_json == null
      ? ctx.db
          .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?, ?, NULL, ?, 'mark', ?, ? WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark') AND ${fresh}`)
          .bind(newId(), group.id, task, json, ctx.nowIso, task, t.id)
      : ctx.db.prepare(`UPDATE task_log SET detail = ? WHERE session_id IS NULL AND task = ? AND kind = 'mark' AND detail = ? AND ${fresh}`).bind(json, task, t.maybe_json, t.id);
  let who = 'a player';
  const writes = [markWrite];
  if (t.format === 'americano') {
    const night = await readNight(ctx.db, t);
    const f = amFacts(t, night.signups, night.tickets, night.games, tz, ctx.nowMs);
    if (!amMaybeView(t, f, night.signups, night.tickets, tz, ctx.nowMs)) bad('tournament_changed', 'Might be late is not open now. Look again.');
    if (!f.roster.includes(unit)) bad('tournament_changed', 'They are not in the night.');
    who = f.names.get(unit) ?? 'a player';
  } else {
    if (!t.teams_at) bad('tournament_changed', 'The teams are not published.');
    const day = await loadDay(ctx.db, t.id);
    if (!maybeOf(t, day, tz, ctx.nowMs).maybe) bad('tournament_changed', 'Might be late is not open now. Look again.');
    const team = day.teams.find((x) => x.id === unit);
    if (!team) bad('tournament_changed', 'That team is not in the night.');
    who = team!.name;
    const seatOf = new Map(day.teams.map((x) => [x.id, x.seat]));
    const r = reorderRoundRobin(slotGames(day.games), day.teams.length, next.flatMap((u) => (seatOf.has(u) ? [seatOf.get(u)!] : [])))!;
    const moved = r.games.filter((g) => {
      const old = day.games.find((x) => x.id === g.id)!;
      return old.num !== g.num || old.round !== g.round;
    });
    // Only once the tags are written (the statement before), and only on rows exactly as read (numbers parked out of the way first: each
    // game's number is unique in its night).
    const PARK = 100_000;
    const tagged = "EXISTS (SELECT 1 FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark' AND detail = ?)";
    if (moved.length) {
      // Each row parks only as it was read (number, round and last change): a second tap that raced this one (the same tags, so `tagged`
      // holds for it too) finds the rows already moved and parks nothing (review: a shared park stranded rows at 100001 and up).
      writes.push(
        ...moved.map((g) => {
          const old = day.games.find((x) => x.id === g.id)!;
          return ctx.db
            .prepare(`UPDATE tournament_games SET num = num + ${PARK} WHERE id = ? AND tournament_id = ? AND num = ? AND round = ? AND updated_at = ? AND ${tagged} AND ${fresh}`)
            .bind(g.id, t.id, old.num, old.round, old.updated_at, task, json, t.id);
        }),
        ...moved.map((g) => {
          const old = day.games.find((x) => x.id === g.id)!;
          return ctx.db
            .prepare(`UPDATE tournament_games SET num = ?, round = ?, updated_at = ? WHERE id = ? AND num = ? AND updated_at = ? AND ${tagged}`)
            .bind(g.num, g.round, ctx.nowIso, g.id, old.num + PARK, old.updated_at, task, json);
        }),
      );
    }
  }
  const res = await ctx.db.batch(writes);
  if ((res[0].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
  await audit(ctx.db, group.id, null, 'tournament_maybe', { tournament: t.name, who, on }, ctx.nowIso);
  return { ok: true, on };
}

/** Zip 119, PREVIEW ONLY (server/zip119Test.ts): the organizer's Might be late tap, for the "119: late arrivals" stage. */
export const maybeTapForStage = (ctx: Ctx, group: { id: string; timezone: string }, t: TournamentRow, body: Record<string, unknown>) =>
  maybeTap(ctx, group as Awaited<ReturnType<typeof organizerOn>>, t, body);

/** Zip 119: the marks with this unit's open mark closed (They're here, Not coming). */
const closeMark = (marks: readonly LateMark[], unit: string, field: 'here' | 'out', at: string): LateMark[] => {
  let done = false;
  return marks.map((m) => (!done && m.u === unit && isOpen(m) ? ((done = true), { ...m, [field]: at }) : m));
};

/** Zip 119: the marks written over the ones read (one task_log row; a tap that raced another changes nothing and says so). */
async function writeLateMarks(ctx: Ctx, groupId: string, t: TournamentRow, marks: readonly LateMark[]): Promise<string> {
  const task = LATE_TASK + t.id;
  const json = JSON.stringify(marks);
  const res =
    t.late_json == null
      ? await ctx.db
          .prepare(
            `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?, ?, NULL, ?, 'mark', ?, ?
               WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark')`,
          )
          .bind(newId(), groupId, task, json, ctx.nowIso, task)
          .run()
      : await ctx.db.prepare("UPDATE task_log SET detail = ? WHERE session_id IS NULL AND task = ? AND kind = 'mark' AND detail = ?").bind(json, task, t.late_json).run();
  if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
  return json;
}

async function startNow(ctx: Ctx, group: { id: string; timezone: string }, t: TournamentRow) {
  const tz = group.timezone;
  if (t.started_early && Date.parse(t.started_early) <= ctx.nowMs) return { ok: true, started: t.started_early, already: true };
  if (!startNowOpen(t, t.format === 'americano' ? 'americano' : 'doubles', tz, ctx.nowMs)) bad('cannot_start', 'The night cannot start yet. Set the teams and the courts first.');
  const res = await ctx.db
    .prepare(
      `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?, ?, NULL, ?, 'mark', ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE session_id IS NULL AND task = ? AND kind = 'mark')
           AND EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND status = 'tickets')`,
    )
    .bind(newId(), group.id, START_TASK + t.id, ctx.nowIso, ctx.nowIso, START_TASK + t.id, t.id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return { ok: true, already: true };
  await audit(ctx.db, group.id, null, 'tournament_started_now', { tournament: t.name }, ctx.nowIso);
  return { ok: true, started: ctx.nowIso };
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 58: how a Locked doubles night ended (End tournament)
// ---------------------------------------------------------------------------------------------------------------------

export interface DoublesOutcome {
  /** The Final has a result that counts (or was a walkover): the organizer can end the tournament. */
  ready: boolean;
  champion: number | null;
  runnerUp: number | null;
  /** The 3rd place game's winner (or, with no such game, the next place), and 4th. */
  third: number | null;
  fourth: number | null;
  /** Every team in finishing order (teams that left during pool play last). */
  order: number[];
  /** Each team's record over every game of the night (pool, tie, playoff). */
  record: Map<number, { wins: number; losses: number }>;
  /** Zip 82: each team's point difference over every scored game of the night. */
  diff: Map<number, number>;
  /** Teams that left during pool play (no finish). */
  out: Set<number>;
  teams: TeamRow[];
}

export function doublesOutcome(t: TournamentRow, rows: DayRows, tz: string, nowMs: number): DoublesOutcome {
  const f = facts(t, rows.teams, rows.games, tz, nowMs, rows.ties ?? []);
  const fin = f.games.find((g) => g.stage === 'final');
  const fr = fin ? f.resolved.get(fin.num) : undefined;
  const fres = fin ? f.results.get(fin.num) : undefined;
  let champion: number | null = null;
  let runnerUp: number | null = null;
  // Zip 89: a best of 3 Final: the team with 2 game wins is the Final's winner (champion, medals, credit); the other is the runner-up.
  const won = f.series.bestOf3 ? f.series.winner : (fres?.winner ?? null);
  // A team left during the series (a game of it not played): the team still in wins the Final, as a single Final's walkover (review).
  const seriesOff = f.series.bestOf3 && !won && f.series.nums.some((n) => f.results.get(n)?.skipped);
  if (fin && won && fr?.a && fr?.b) {
    champion = won === 'a' ? fr.a : fr.b;
    runnerUp = champion === fr.a ? fr.b : fr.a;
  } else if (fin && (fres?.skipped || seriesOff) && fr) {
    // A walkover: the one team still there wins it.
    const still = [fr.a, fr.b].filter((x): x is number => x !== null && !rows.teams.find((tm) => tm.seat === x)?.out_at);
    if (still.length === 1) champion = still[0];
  }
  const third = f.games.find((g) => g.stage === 'third');
  const tr = third ? f.resolved.get(third.num) : undefined;
  const tres = third ? f.results.get(third.num) : undefined;
  let p3: number | null = null;
  let p4: number | null = null;
  if (third && tres?.winner && tr?.a && tr?.b) {
    p3 = tres.winner === 'a' ? tr.a : tr.b;
    p4 = p3 === tr.a ? tr.b : tr.a;
  }
  const record = new Map<number, { wins: number; losses: number }>(rows.teams.map((x) => [x.seat, { wins: 0, losses: 0 }]));
  // Zip 82: the point difference over every game of the night with a score (the End card's "+4 pts" chip; results from before Zip 72 have none).
  const diff = new Map<number, number>(rows.teams.map((x) => [x.seat, 0]));
  for (const g of f.games) {
    const r = f.resolved.get(g.num);
    const res = f.results.get(g.num);
    if (!r?.a || !r?.b || !res?.winner) continue;
    const win = res.winner === 'a' ? r.a : r.b;
    const lose = win === r.a ? r.b : r.a;
    record.get(win)!.wins++;
    record.get(lose)!.losses++;
    if (typeof res.scoreA === 'number' && typeof res.scoreB === 'number') {
      diff.set(r.a, (diff.get(r.a) ?? 0) + res.scoreA - res.scoreB);
      diff.set(r.b, (diff.get(r.b) ?? 0) + res.scoreB - res.scoreA);
    }
  }
  // The rest in table order: with pools, 3rd of each pool, then 4th, ... (Zip 72: better record first, then point difference, then points
  // scored, the tie rule's steps that work across pools); a semifinal loser with no 3rd place game is 3rd.
  const placed = [champion, runnerUp, p3, p4].filter((x): x is number => x !== null);
  const semiLosers = f.games
    .filter((g) => g.stage === 'semi')
    .map((g) => {
      const r = f.resolved.get(g.num);
      const res = f.results.get(g.num);
      return r?.a && r?.b && res?.winner ? (res.winner === 'a' ? r.b : r.a) : null;
    })
    .filter((x): x is number => x !== null && !placed.includes(x));
  const tables = groupsOf(rows.teams.length).map((grp) => groupTable(rows.teams.length, f.games.map(asPlanned), f.results, f.out, f.records, (grp.pool ?? 'P') as GroupKey, f.gone).rows);
  const rest: number[] = [];
  for (let rank = 1; rank <= Math.max(0, ...tables.map((x) => x.length)); rank++) {
    const atRank = tables
      .map((x) => x[rank - 1])
      .filter((x) => !!x)
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.diff - a.diff || b.pointsFor - a.pointsFor || a.seat - b.seat);
    for (const r of atRank) if (!placed.includes(r.seat) && !semiLosers.includes(r.seat) && !f.out.has(r.seat) && !rest.includes(r.seat)) rest.push(r.seat);
  }
  const order = [...placed, ...semiLosers, ...rest, ...[...f.out].filter((x) => !placed.includes(x))];
  return {
    ready: champion !== null,
    champion,
    runnerUp,
    third: p3 ?? semiLosers[0] ?? null,
    fourth: p4 ?? semiLosers[1] ?? null,
    order,
    record,
    diff,
    out: f.out,
    teams: rows.teams,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 58: the wheel and the organizer's picks
// ---------------------------------------------------------------------------------------------------------------------

/** A fair whole number from 0 to n - 1 (the wheel's answer is the server's, never the phone's). */
function fairPick(n: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/**
 * Spin the wheel for a three-way tie (`key`): the server picks the bye team, stores it, and makes the playoff games (Game A, and Game B when the
 * tie needs it) in the first playoff round on the first free court. Once only: a second spin (a double tap, two phones, a refresh) changes nothing
 * and answers with the stored result.
 */
export async function spinTie(ctx: Ctx, group: { id: string; timezone: string }, t: TournamentRow, day: DayRows, key: string, by: 'organizer' | 'team', playerId?: string) {
  const groupId = group.id;
  const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
  const b = f.blocks.find((x) => x.key === key && x.mode === 'wheel' && !x.order);
  const settledBefore = f.blocks.find((x) => x.key === key && x.record?.bye != null);
  if (settledBefore?.record?.bye != null) return { ok: true, bye: settledBefore.record.bye, index: settledBefore.seats.indexOf(settledBefore.record.bye), already: true };
  if (!b) bad('tournament_changed', 'This just changed. Look again.');
  if (by === 'team' && (b!.spinner === null || !f.teams.some((x) => x.seat === b!.spinner && (x.player_a === playerId || x.player_b === playerId)))) bad('not_spinner', 'Another team spins the wheel.');
  const bye = b!.seats[fairPick(b!.seats.length)];
  const firstNum = Math.max(0, ...day.games.map((g) => g.num)) + 1;
  const playoffRounds = f.games.filter((g) => g.stage !== 'pool' && g.stage !== 'tie').map((g) => g.round);
  const round = playoffRounds.length ? Math.min(...playoffRounds) : Math.max(1, ...f.games.map((g) => g.round));
  // The first free court: one with no game being played on it now (a pool still playing, another tie's game).
  const busy = new Set(f.games.filter((g) => !decided(g) && (g.stage === 'pool' || g.stage === 'tie') && f.resolved.get(g.num)?.a && f.resolved.get(g.num)?.b).map((g) => g.court));
  const court = [1, 2].slice(0, courtsOf(t)).find((c) => !busy.has(c)) ?? 1;
  const planned = tieGames(b!, bye, firstNum, round, court);
  const id = newId();
  const nowIso = ctx.nowIso;
  // Two ties spun at the same moment can pick the same game number: the second batch is refused whole ("look again"), nothing half written.
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO tournament_ties (id, tournament_id, tie_key, kind, bye_seat, picks, game_a, game_b, spun_by, spun_at, created_at, updated_at)
         SELECT ?, ?, ?, 'wheel', ?, NULL, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND status = 'tickets')
         ON CONFLICT (tournament_id, tie_key) DO NOTHING`,
      )
      .bind(id, t.id, key, bye, planned[0].num, planned[1]?.num ?? null, by, nowIso, nowIso, nowIso, t.id),
    ...planned.map((g) =>
      ctx.db
        .prepare(
          `INSERT INTO tournament_games (id, tournament_id, num, round, court, stage, pool, slot_a, slot_b, play_to, skipped, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, 'tie', ?, ?, ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM tournament_ties WHERE id = ?)`,
        )
        .bind(newId(), t.id, g.num, g.round, g.court, g.pool, g.a, g.b, TIE_TO, nowIso, nowIso, id),
    ),
  ]).catch(() => bad('tournament_changed', 'This just changed. Look again.'));
  const row = await ctx.db.prepare('SELECT bye_seat, id FROM tournament_ties WHERE tournament_id = ? AND tie_key = ?').bind(t.id, key).first<{ bye_seat: number | null; id: string }>();
  if (!row || row.bye_seat === null) bad('tournament_changed', 'This just changed. Look again.');
  if (row!.id !== id) return { ok: true, bye: row!.bye_seat, index: b!.seats.indexOf(row!.bye_seat!), already: true };
  const team = (seat: number) => f.bySeat.get(seat)?.name ?? `Team ${seat}`;
  await audit(ctx.db, groupId, null, 'tournament_wheel', { tournament: t.name, tied: b!.seats.map(team).join(', '), bye: team(bye), by, games: planned.length }, nowIso);
  return { ok: true, bye, index: b!.seats.indexOf(bye), already: false };
}

/** Four or more tied (or two that never played each other): the organizer taps the team for the next place, one tap per place. */
async function pickTie(ctx: Ctx, group: { id: string; timezone: string }, t: TournamentRow, day: DayRows, body: Record<string, unknown>) {
  const groupId = group.id;
  const key = v.text(body.key, 'key', { max: 80 });
  const seat = Number(body.seat);
  const f = facts(t, day.teams, day.games, group.timezone, ctx.nowMs, day.ties ?? []);
  const b = f.blocks.find((x) => x.key === key && x.mode === 'pick');
  if (!b || b.needPicks === 0 || !b.seats.includes(seat)) bad('tournament_changed', 'This just changed. Look again.');
  const had = b!.record?.picks.filter((x) => b!.seats.includes(x)) ?? [];
  const seen = Array.isArray(body.picks) ? (body.picks as unknown[]).map(Number) : had;
  if (JSON.stringify(seen) !== JSON.stringify(had) || had.includes(seat)) bad('tournament_changed', 'This just changed. Look again.');
  const before = b!.record ? JSON.stringify(b!.record.picks) : null;
  const next = JSON.stringify([...had, seat]);
  const nowIso = ctx.nowIso;
  const res = await ctx.db
    .prepare(
      `INSERT INTO tournament_ties (id, tournament_id, tie_key, kind, bye_seat, picks, game_a, game_b, spun_by, spun_at, created_at, updated_at)
       SELECT ?, ?, ?, 'pick', NULL, ?, NULL, NULL, 'organizer', NULL, ?, ? WHERE EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND status = 'tickets')
       ON CONFLICT (tournament_id, tie_key) DO UPDATE SET picks = excluded.picks, updated_at = excluded.updated_at WHERE tournament_ties.picks IS ?`,
    )
    .bind(newId(), t.id, key, next, nowIso, nowIso, t.id, before)
    .run();
  if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
  await audit(ctx.db, groupId, null, 'tournament_tie_pick', { tournament: t.name, team: f.bySeat.get(seat)?.name ?? `Team ${seat}`, place: b!.from + had.length }, nowIso);
  return { ok: true };
}

/** POST /api/tournament/spin { tournamentId, key }: a player of the team that spins taps "spin the wheel". */
export async function playerSpin(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  if (!t.teams_at || t.format === 'americano') bad('tournament_changed', 'This just changed. Look again.');
  const day = await loadDay(ctx.db, t.id);
  await saveDoublesCourts(ctx, t, who.group.timezone);
  const r = await spinTie(ctx, who.group, t, day, v.text(body.key, 'key', { max: 80 }), 'team', playerId);
  if (!r.already) await logPlayer(ctx, who.group, playerId, 'tournament_wheel_spun', { tournament: t.name });
  await saveDoublesCourts(ctx, t, who.group.timezone);
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// A player's taps
// ---------------------------------------------------------------------------------------------------------------------

/**
 * POST /api/tournament/game { tournamentId, num, action: 'score', mine, theirs }: on game night, a player in that game (either team).
 * Zip 72: every Locked doubles game has a score (picture pair-2: "Final score", the two team names, Submit score; sent after the card's 5
 * second Undo). The winner is the side with more points.
 * Zip 71, NO CONFIRMING (Alex, Nov 20): the FIRST score from ANY of the 4 players is the result, at once (who entered it is kept in claim_by).
 * Nobody confirms it. A second score from anyone is refused with who entered it ("Vic entered 11 to 7. Ask Alex to fix it."); the same player
 * sending the same score again (a refresh, two phones) is fine. Only the organizer changes a result afterward (Fix, or clear it).
 * The old 'won', 'lost', 'confirm', 'dispute' and 'undo' are refused: a result needs a score, there is nothing to confirm, and the Undo is the
 * 5 seconds on the phone.
 */
export async function playerGameAction(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  // Zip 61: on an Americano night a player enters a score (server/americanoDay.ts), once tickets have closed on Americano.
  if (t.format === 'americano' && styleDecided(t, ctx.nowMs)) return americanoGameAction(ctx, who, t, playerId, body);
  if (!t.teams_at) bad('tournament_changed', 'This just changed. Look again.');
  const action = v.oneOf(body.action, 'action', ['score', 'won', 'lost', 'confirm', 'dispute', 'undo'] as const);
  const num = Number(body.num);
  const day = await loadDay(ctx.db, t.id);
  const tz = who.group.timezone;
  const f = facts(t, day.teams, day.games, tz, ctx.nowMs, day.ties ?? []);
  const g = day.games.find((x) => x.num === num);
  const team = day.teams.find((x) => (x.player_a === playerId || x.player_b === playerId) && !x.out_at);
  const r = g ? f.resolved.get(g.num) : null;
  const side = team && r ? (r.a === team.seat ? 'a' : r.b === team.seat ? 'b' : null) : null;
  if (!g || !side || !r?.a || !r?.b) bad('not_your_game', 'That is not your game. Look again.');
  // Results open 15 minutes before the start (a team warming up early) and stay open through the night.
  const real = realTimes(t);
  if (ctx.nowMs < nightStartMs(t, tz) - 15 * 60_000) bad('not_started', `Games begin at ${clockLabel(real.start)}.`);
  if (t.format === 'americano') bad('tournament_changed', 'The style is Americano now. Look again.');
  const org = firstName(who.group);
  const nameOfSide = (x: string | null) => (x === 'a' || x === 'b' ? (f.bySeat.get(x === 'a' ? r!.a! : r!.b!)?.name ?? 'A team') : 'A team');
  // What a refused answer says: who gave the result that stands (with its score; a result from before Zip 72 says who won).
  const standing = async (game: GameRow) => {
    if (game.skipped) return `That game is off. Ask ${org}.`;
    const w = game.winner ?? game.claim;
    const sc = scoresOf(game);
    const by = !game.claim_by ? null : game.claim_by === playerId ? 'You' : ((await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(game.claim_by).first<{ display_name: string }>())?.display_name ?? 'A player');
    if (game.result_by === 'organizer') return firstAnswer(sc ? saidTeamScore(org, 'set', nameOfSide(w), sc.scoreA, sc.scoreB) : `${org} set ${nameOfSide(w)} as the winner.`, org);
    if (sc) return firstAnswer(saidTeamScore(by ?? 'Someone', 'entered', nameOfSide(w), sc.scoreA, sc.scoreB), org);
    return firstAnswer(by ? saidWon(by, nameOfSide(w)) : `${nameOfSide(w)} won.`, org);
  };
  const decidedNow = (x: GameRow) => !!x.winner || !!x.skipped || !!x.claim;
  if (action !== 'score') {
    if (decidedNow(g!)) bad('decided', await standing(g!));
    bad('no_confirm', action === 'undo' ? 'Nothing to take back.' : action === 'won' || action === 'lost' ? 'Enter the score. Pull down to refresh.' : 'Nothing to confirm. Enter the score.');
  }
  // Zip 88 (rolling courts): a game can be scored as soon as it is on a court; one still waiting for a court cannot.
  if (!decidedNow(g!) && !f.startedNums.has(g!.num)) bad('not_yet', NOT_ON_COURT);
  // Zip 88: the courts as they are, saved before this score moves anything (updated_at untouched, so the guard below still holds).
  await saveDoublesCourts(ctx, t, tz);
  // A bad score is refused before anything is written ("mine" is this player's team).
  const sent = readPair(body, 'mine', 'theirs');
  const [x, y] = side === 'a' ? sent : [sent[1], sent[0]];
  const answer: 'a' | 'b' = x > y ? 'a' : 'b';
  const same = (z: GameRow) => z.claim_by === playerId && z.score_a === x && z.score_b === y;
  // A result stands: the same player's same score is fine, anything else is refused.
  if (decidedNow(g!)) {
    if (same(g!) && !g!.skipped) return { ok: true, result: 'score' };
    // Someone else's score that says the same thing: refused (it is the second answer), but nothing needs fixing.
    if (!g!.skipped && g!.score_a === x && g!.score_b === y) bad('decided', (await standing(g!)).replace(` Ask ${org} to fix it.`, ' It is in.'));
    bad('decided', await standing(g!));
  }
  // Every result keeps the two teams it was given for (seat_a, seat_b), so a later change to an earlier game never moves it to other teams.
  const res = await ctx.db
    .prepare(
      `UPDATE tournament_games SET winner = ?, score_a = ?, score_b = ?, claim = NULL, claim_by = ?, disputed_at = NULL, result_at = COALESCE(result_at, ?), result_by = 'players', seat_a = ?, seat_b = ?, updated_at = ?
       WHERE id = ? AND updated_at = ? AND skipped = 0 AND winner IS NULL AND claim IS NULL
         AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = tournament_games.tournament_id AND tt.status = 'tickets')`,
    )
    .bind(answer, x, y, playerId, ctx.nowIso, r!.a, r!.b, ctx.nowIso, g!.id, g!.updated_at)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    // Two phones at once: another score landed first. The same player with the same score: it is in. Anyone else: who entered it.
    const now = await ctx.db.prepare('SELECT * FROM tournament_games WHERE id = ?').bind(g!.id).first<GameRow>().catch(() => null);
    if (now && same(now) && now.winner === answer) return { ok: true, result: 'score' };
    if (now && decidedNow(now)) bad('decided', await standing(now));
    bad('tournament_changed', 'This just changed. Look again.');
  }
  await logPlayer(ctx, who.group, playerId, 'tournament_result', { tournament: t.name, game: num, result: `${nameOfSide(answer)} won ${Math.max(x, y)} to ${Math.min(x, y)}`, by: 'player' });
  // Zip 88: the games this score put on the courts, saved.
  await saveDoublesCourts(ctx, t, tz);
  return { ok: true, result: 'score' };
}

/**
 * POST /api/tournament/team-name { tournamentId, name? }: either partner names their team (the pencil), or rolls the dice (no `name`: a new
 * suggestion nobody else in the tournament has). Zip 74: { suggest: true, not? } answers a suggestion and saves nothing (the sheet's Randomize). Until Game 1 starts; the last save wins and the partner sees it at once. No two teams share a name.
 */
export async function playerTeamName(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  if (!t.teams_at || !t.final_date) bad('tournament_changed', 'This just changed. Look again.');
  const { teams, games } = await loadDay(ctx.db, t.id);
  const team = teams.find((x) => (x.player_a === playerId || x.player_b === playerId) && !x.out_at);
  if (!team) bad('not_your_team', 'You are on no team. Look again.');
  // Zip 88: the name is theirs to change until their team's first game has a score (the organizer can rename any team any time).
  if (teamHasScore(games, team!.seat)) bad('started', 'Your first game has a score. The name stays.');
  // Zip 74 (picture pair-2): "Need help? Randomize a name" only fills the sheet's box (`suggest`: a name nobody else has, never the one in the
  // box); nothing is saved until Save. A typed name is checked for a clash when it is saved, as before.
  if (body.suggest === true) {
    const not = typeof body.not === 'string' ? body.not.trim() : team!.name;
    return { ok: true, name: suggestTeamName(teams.filter((x) => x.id !== team!.id).map((x) => x.name), Math.random, not), suggested: true };
  }
  const name = body.name === undefined || body.name === null ? suggestTeamName(teams.filter((x) => x.id !== team!.id).map((x) => x.name), Math.random, team!.name) : readTeamName(body.name);
  if (name === team!.name) return { ok: true, name };
  const res = await ctx.db.prepare(`UPDATE tournament_teams SET name = ?, updated_at = ? WHERE id = ? AND ${NAME_FREE}`).bind(name, ctx.nowIso, team!.id, t.id, name, team!.id).run();
  if ((res.meta?.changes ?? 0) === 0) bad('name_taken', 'Another team has that name. Try another.');
  await logPlayer(ctx, who.group, playerId, 'tournament_team_named', { tournament: t.name, team: name, was: team!.name });
  return { ok: true, name };
}

/**
 * Zip 130 (🎾130.overachiever): the Locked doubles (and Pick your partner) night's games with a final score, as the Overachiever award reads them:
 * each game's two teams by their players (the team as it stands: a swapped-in player counts for the team's games), and every player on a team.
 */
export function doublesOverGames(t: TournamentRow, rows: DayRows, tz: string, nowMs: number): { games: { a: string[]; b: string[]; scoreA: number; scoreB: number }[]; players: string[] } {
  const f = facts(t, rows.teams, rows.games, tz, nowMs, rows.ties ?? []);
  const pair = (seat: number | null) => {
    const tm = seat === null ? undefined : f.bySeat.get(seat);
    return tm && tm.player_a && tm.player_b ? [tm.player_a, tm.player_b] : null;
  };
  // Round 2: a swapped-in player gets only the games played after the swap; the games before count for the player who left.
  const swaps = overSwapsOf((t as { award_pick?: string | null }).award_pick);
  const byGame = new Map(rows.games.map((g) => [g.num, g]));
  const games: { a: string[]; b: string[]; scoreA: number; scoreB: number }[] = [];
  for (const g of f.games) {
    const r = f.resolved.get(g.num);
    const res = f.results.get(g.num);
    if (!r || !res || res.skipped || !res.winner || typeof res.scoreA !== 'number' || typeof res.scoreB !== 'number') continue;
    const a = pair(r.a);
    const b = pair(r.b);
    if (!a || !b) continue;
    // A swap written with the games already on a court or done goes by those; an older one by when the game got its first answer.
    const row = byGame.get(g.num);
    const at = [row?.claim_at, row?.result_at, row?.updated_at].filter((x): x is string => !!x && !x.startsWith('on:')).sort()[0] ?? '';
    games.push({ a: swaps.length ? playedBy(r.a!, a, at, swaps, g.num) : a, b: swaps.length ? playedBy(r.b!, b, at, swaps, g.num) : b, scoreA: res.scoreA, scoreB: res.scoreB });
  }
  // A player who left is listed only with a game of their own (one who left before playing is not in the award).
  const playedIds = new Set(games.flatMap((x) => [...x.a, ...x.b]));
  const players = [...new Set([...rows.teams.flatMap((x) => [x.player_a, x.player_b]), ...swaps.map((s) => s.out).filter((id) => playedIds.has(id))].filter((id): id is string => !!id))];
  return { games, players };
}
