import { LATE_TASK, MAYBE_TASK } from '../shared/lateArrivals';
import type { Ctx } from './context';
import { takeBackOpen, takeBackUntil } from '../shared/payCheck';
import type { D1Database } from './db';
import { HttpError } from './http';
import { bookingHoursFlags } from './bookingHours';
import { checkDay, dayRule, isDateKey, venueHoursOf } from '../shared/bookingHours';
import { newId, sha256 } from './crypto';
import { requireAdmin } from './auth';
import * as v from './validate';
import { organizerSignedIn } from './zip13';
import { ADMIN_COOKIE } from './context';
import { VIEW_ONLY_COOKIE_PREFIX, VIEW_ONLY_SESSION_PREFIX } from './viewOnly';
import { audit, type GroupRow, organizerIdOf, organizerIdRead, playerNameRead, playersRead, type ReadSpec } from './repo';
import { asFewer } from './speed';
import { localParts } from '../shared/time';
import { boardRows, RESULT_AGAINST_SQL, resultsShowing } from '../shared/results';
import { revealHolding } from '../shared/reveal';
import { formatPrice } from '../shared/money';
import {
  type AdminTicketView,
  type PlayerTicketsView,
  type TicketPlaceView,
  DEFAULT_FORMAT,
  DEFAULT_FORMAT_CHOICE,
  decideFormat,
  FORMAT_CHOICES,
  type FormatChoice,
  type FormatSource,
  dateMoveWords,
  isFormatVote,
  isVoteSource,
  sourceOf,
  tallyVotes,
  type FinalizeView,
  formatName,
  isOddSource,
  oddSwitchWords,
  doublesRefusal,
  playsAmericano,
  AMERICANO_EVEN,
  styleAtClose,
  planFit,
  type TournamentFormat,
  type VoteCounts,
  voteCountsLine,
  winnerWords,
  type AdminTournamentView,
  cleanDays,
  dayKey,
  dayLong,
  levelShort,
  SNAP_LEVEL_SQL,
  snapLevel,
  signupLevelCounts,
  levelPick,
  MAX_DATES,
  MAX_PRICE_CENTS,
  MAX_SPOTS,
  NAME_MAX,
  NIGHT_END_MINUTES,
  NIGHT_START_MINUTES,
  suggestedPlan,
  smartPlan,
  planCount,
  planRange,
  STORED_PLAN,
  type PlayerOverLine,
  type PlayerTournamentView,
  TOURNAMENTS,
  tournamentsAllowed,
  type TournamentStatus,
  type Visibility,
  type OwedTicketView,
} from '../shared/tournament';
import { recOf, recShown } from '../shared/levelCheck';

import { DOWNGRADE_TASK, downgradeNotice, readDowngradeMark } from '../shared/tournamentDowngrade';
import { EXPECT_MAX, EXPECT_MIN, expectedPlayers, planMoney, savedExpect, timeMoveWords } from '../shared/tournamentMoney';
import { boxCostCents, columnsOf, prizesOfRow, readPrizes, withPrizes } from '../shared/tournamentPrizes';
import { namesWords, OVERACHIEVER, overCentsFor, overSavedOf, overWonOf } from '../shared/overachiever';
import { adminOver, overNight } from './overachiever';
import { hideCanceledOnTourNight } from './zip161';
import { defaultPayBy, OWED_MARK, payByLabel, salesCutoffMs, startMsOf, ticketOwed } from '../shared/tournamentTickets';
import { EARLY_BIRD, earlyLive, lockedAdjustCents, priceNow, ticketPrice } from '../shared/earlyBird';
import { earlyBirdFlags, earlyBirdOn, earlyLocked, readCreateEarly } from './earlyBird';
import { notifyTournament } from './alerts';
import { alertsCleanupOn, peekLine, tellPromoted } from './alertsCleanup';
import { prizesOver } from '../shared/alertsCleanup';
import { type NotSignedUpView } from '../shared/tournamentNudge';
import { adminDayView, courtNumbersOf, type DayRows, gamesSqlFor, LIVE_AFTER_MS, LIVE_BEFORE_MS, loadDay, playerDayView, teamsSqlFor, tiesFromJson } from './tournamentDay';
import { adminRoundsView, americanoStarted, freezeAmericanoNight, playerRoundsView } from './americanoDay';
import { fitWords, nightPlan } from '../shared/tournamentPlan';
import { partnerPlan } from '../shared/partnerSchedule';
import { TURNED_DOWN } from '../shared/partner';
import { checkSignupPick, isPartner, leaveStatements, pickStatements, playerPartnerView } from './partner';
import { adminEndView, type AwardsPre, awardsFrom, awardsReads } from './tournamentEnd';
import { fillSpotsStatements, KEPT, keptOff, LATE_DROP_FLOOR, releaseKeptStatements, loadTickets, offListBack, organizerSeatStatement, sqlText, ticketBackStatements, ticketOf, ticketsSqlFor, type TicketWithName, tournamentCanceled } from './tournamentMoney';

// Zip 55: TOURNAMENTS (shared/tournament.ts), piece 1. On for a request when:
//  - its wrangler.toml var is not "off" (the kill switch, needs a deploy), and
//  - the organizer switched it on in Settings > Feature switches (one task_log row, kind 'mark', no game), or this phone opened the site with
//    ?tournaments=on (it then sends X-Tournaments: a private test switch for that phone only).
// No Cloudflare variable (Zip 45's rule): the preview turns the row on in its seed, and the preview-only Tournament test page turns it on too.
// Off: nothing here is read beyond that one switch question (answered by the shared switch read when "Fewer database trips" is on), and no
// answer carries anything new: every screen is exactly main's.
//
// Who sees a tournament (each tournament's own "Who can see it"):
//   Everyone   every player with a name picked;
//   Only me    ONLY the organizer's own player, on a phone signed in as the organizer (the real PIN), or the organizer's View as of their own
//              player. Anyone else (a player, a phone that merely picked the organizer's name, a read-only PIN helper on the player page) gets
//              nothing: the answer has no `tournament` key at all, and every player route answers "not open". (A read-only helper sees it where
//              they already see every organizer screen: the dashboard, and View as of the organizer's own player.)
// The organizer screens always see it while the switch is on.
//
// No money moves in piece 1: the ticket price and the champion credit are stored, nothing is charged, paid or credited.

/** The one switch question every feature switch asks, word for word (server/speed.ts answers it from one read when it can). */
const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";

/** The Settings row alone (no phone, no request). The kill switch is not visible there. */
export async function tournamentsForAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, TOURNAMENTS.task).first().catch(() => null);
  return !!row;
}

export async function setTournamentsForAll(db: D1Database, groupId: string, on: boolean, nowIso: string): Promise<void> {
  // One batch: the row is exactly on or off afterwards (two quick saves can never leave two rows).
  await db.batch([
    db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, TOURNAMENTS.task),
    ...(on ? [db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, TOURNAMENTS.task, nowIso)] : []),
  ]);
}

/** The switch for this request, and the Settings row: one read of the row for both. */
export async function tournamentsFlags(ctx: Ctx, groupId: string): Promise<{ on: boolean; forAll: boolean }> {
  const forAll = await tournamentsForAll(ctx.db, groupId);
  const header = (ctx.req.headers.get(TOURNAMENTS.header) ?? '').trim().toLowerCase() === 'on';
  return { on: tournamentsAllowed(ctx.env.TOURNAMENTS) && (forAll || header), forAll };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------------------------------

export interface TournamentRow {
  id: string;
  group_id: string;
  name: string;
  size: number;
  courts: number;
  minutes: number;
  start_minutes: number;
  ticket_cents: number;
  champion_credit_cents: number;
  offered_dates: string;
  final_date: string | null;
  status: string;
  visibility: string;
  created_at: string;
  updated_at: string;
  date_picked_at: string | null;
  shown_at: string | null;
  canceled_at: string | null;
  format: string;
  second_credit_cents: number;
  /** Zip 58 (migration 0029): Edit awards' picks as JSON; Zip 87: also both styles' prize boxes (shared/tournamentPrizes.ts). */
  award_pick?: string | null;
  /** Zip 56 (migration 0024): when ticket money is due; NULL until tickets first open. Missing on a database before 0024. */
  pay_by?: string | null;
  /** Zip 60 (migration 0025): how the format was set ('vote', 'tie', 'admin', or NULL for the organizer's own choice). Missing before 0025. */
  format_source?: string | null;
  /** Zip 57 (migration 0027): teams published, the venue's court numbers (JSON), game day paused. Missing before 0027. */
  teams_at?: string | null;
  court_numbers?: string | null;
  paused_at?: string | null;
  /** Zip 70: the Plan's saved Expect number (task_log detail, read in the same statement as the row), when the screen's read carried it. */
  expect_saved?: string | null;
  /** Zip 70: the last time move players are told about (task_log detail, JSON), when the screen's read carried it. */
  time_moved?: string | null;
  /** Zip 160: MOVED_TASK's detail (ACTIVE_FOR_PLAYER_SQL only). */
  date_moved?: string | null;
  /** Zip 88: when the organizer tapped Start now (task_log detail, an ISO time), when the read carried it. */
  started_early?: string | null;
  /** Zip 94 (migration 0030): the early price and its deadline (shared/earlyBird.ts). NULL (or missing before 0030): no early bird. */
  early_cents?: number | null;
  early_until?: string | null;
  /** Zip 94: the Early bird pricing switch row (1: on), when the read carried it (every read with START_COL does). */
  early_on?: number | null;
  /** Zip 130: the Overachiever award switch row (START_COL): 1 on, null off. */
  over_on?: number | null;
  /** Zip 115 (migration 0031): 1 = Pick your partner (format 'doubles'; the teams are the pairs players picked). Missing before 0031. */
  pick_partner?: number | null;
  /** Zip 119: the Running late marks and the Might be late tags (task_log details, JSON; shared/lateArrivals.ts), when the read carried them. */
  late_json?: string | null;
  maybe_json?: string | null;
  /** Zip 114: the "Downgrade to normal night" marker, when the read carried it (organizer: its detail; player: its detail and their seat, JSON). */
  downgraded?: string | null;
}

/**
 * Zip 88: Start now can be tapped: game day (Eastern), tickets closed on the style played, before the night has started (planned or tapped),
 * the teams published (Locked doubles; Americano needs no teams) and the venue's court numbers set.
 */
export function startNowOpen(t: TournamentRow, format: TournamentFormat, tz: string, nowMs: number): boolean {
  if (statusOf(t) !== 'tickets' || !t.final_date || t.final_date !== todayKey(nowMs, tz) || nowMs >= nightStartMs(t, tz) || nightOver(t, tz, nowMs)) return false;
  if (!styleDecided(t, nowMs) || !courtNumbersOf(t)) return false;
  return format === 'americano' || !!t.teams_at;
}

/** Zip 114: "Downgrade to normal night" can be offered: a date is set (tickets open on it) and the night has not started (its start, or Start now). */
export function downgradeOpen(t: TournamentRow, tz: string, nowMs: number): boolean {
  return (statusOf(t) === 'tickets' || statusOf(t) === 'date_picked') && !!t.final_date && nowMs < nightStartMs(t, tz);
}

/**
 * Zip 88: when the night starts (ms): the planned start, or Start now's tap when that came first. Every "has the night started" question asks
 * this; the planned start and end (realTimes) never move.
 */
export function nightStartMs(t: Pick<TournamentRow, 'final_date' | 'start_minutes' | 'minutes' | 'started_early'>, tz: string): number {
  if (!t.final_date) return Infinity;
  const planned = startMsOf(t.final_date, realTimes(t).start, tz);
  const early = t.started_early ? Date.parse(t.started_early) : NaN;
  return Number.isFinite(early) && early < planned ? early : planned;
}

/** Zip 146: a stored level as the sheet's number (a number, else null). */
const levelOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export interface SignupRow {
  id: string;
  tournament_id: string;
  player_id: string;
  status: string;
  picked_level: number;
  approved_level: number | null;
  dates: string;
  joined_at: string;
  created_at: string;
  updated_at: string;
  backed_out_at: string | null;
  /** Zip 60 (migration 0025): this player's format vote ('locked', 'americano', 'either'; NULL counts as either). Never sent to another player. */
  format_vote?: string | null;
  display_name: string;
  /** Zip 146: only on the organizer's batch (signupsSqlFor withNsLevel): the "Not signed up" sheet's level (Rec, else the latest finalized level). */
  ns_level?: number | null;
  is_active: number;
  /** The level the player picked first for this tournament (the level history), or null for none: it stays theirs (Alex). */
  first_level: number | null;
  /** Zip 115 (migration 0031): Pick your partner. Who they picked (or 'no:<id>' in partner_at: an ask turned down), the pair's name, the OK. */
  partner_id?: string | null;
  partner_at?: string | null;
  team_name?: string | null;
  pair_ok?: string | null;
}

/** SQL over a sign-up alias: the level this player picked first for this tournament (their own picks in the level history, oldest first). */
const FIRST_LEVEL_SQL = (s: string) =>
  `(SELECT h.level FROM tournament_level_history h WHERE h.tournament_id = ${s}.tournament_id AND h.player_id = ${s}.player_id AND h.set_by = 'player' ORDER BY h.created_at, h.rowid LIMIT 1)`;

/**
 * Zip 58 (Alex's admin speed rule): the ties' answers as one JSON column ON the tournament row a screen already reads (`alias`: that row's
 * table name), so a screen's batch has no extra statement. Only a tournament with published teams can have a tie, and with no tie answer stored
 * anywhere (the usual case) nothing is looked up at all; '[]' when there are none.
 */
const tiesJsonSql = (alias: string): string =>
  `(SELECT json_group_array(json_array(x.id, x.tie_key, x.kind, x.bye_seat, x.picks, x.game_a, x.game_b, x.spun_at, x.created_at)) FROM tournament_ties x WHERE x.tournament_id = ${alias}.id) AS ties_json`;

/**
 * Zip 70: two small per-tournament facts kept as one task_log row each (kind 'mark', no game), exactly how a hidden tournament is kept: no new
 * table or column. 'tournament_expect:<id>' holds the Plan's saved Expect number in `detail`; 'tournament_time:<id>' holds the last time move
 * players are told about (JSON: from start and minutes, to start and minutes). Read as a column of the tournament row's own statement (the
 * task_log_once index), so no screen makes an extra trip.
 */
export const EXPECT_TASK = 'tournament_expect:';
export const TIME_TASK = 'tournament_time:';
/** Zip 160: 'tournament_moved:<id>' holds the date players knew before the last Reschedule and its time (JSON `{"from":"YYYY-MM-DD","at":"<ISO>"}`), for the "moved to" alert. */
export const MOVED_TASK = 'tournament_moved:';
/**
 * Zip 88: "Start now" on game day: one task_log row (kind 'mark', no game) holding the tap's time in `detail`, read as a column of the
 * tournament row's own statement like the two above (no extra trip, no migration). The night then starts at that moment instead of the planned
 * start; the planned start and end, the court cost, the tickets and the prizes stay exactly as they are.
 */
export const START_TASK = 'tournament_start:';
// Zip 119: Running late (the night) and Might be late (before it), two more marks read the same way (shared/lateArrivals.ts).
const START_COL = (idRef: string) =>
  `${markDetailSql(START_TASK, idRef)} AS started_early, ${EARLY_ON_COL(idRef)}, ${OVER_ON_COL(idRef)}, ${markDetailSql(LATE_TASK, idRef)} AS late_json, ${markDetailSql(MAYBE_TASK, idRef)} AS maybe_json`;
/** Zip 130: the Overachiever award switch row, read the same way (no trip of its own): 1 on, NULL off. */
const OVER_ON_COL = (idRef: string) =>
  `(SELECT 1 FROM task_log oa WHERE oa.group_id = (SELECT g.group_id FROM tournaments g WHERE g.id = ${idRef}) AND oa.session_id IS NULL AND oa.task = '${OVERACHIEVER.task}' AND oa.kind = 'mark' LIMIT 1) AS over_on`;
/** Zip 130: one tournament row with its Overachiever switch column (the preview's test stages read the row this way before End, as the real End does). */
export const ROW_WITH_SWITCHES_SQL = `SELECT *, ${OVER_ON_COL('tournaments.id')} FROM tournaments WHERE id = ?`;
/** Zip 94: the Early bird pricing switch row, read in the row's own statement (no trip of its own, in any mode): 1 on, NULL off. */
const EARLY_ON_COL = (idRef: string) =>
  `(SELECT 1 FROM task_log eb WHERE eb.group_id = (SELECT g.group_id FROM tournaments g WHERE g.id = ${idRef}) AND eb.session_id IS NULL AND eb.task = '${EARLY_BIRD.task}' AND eb.kind = 'mark' LIMIT 1) AS early_on`;
export const markDetailSql = (prefix: string, idRef: string) =>
  `(SELECT h.detail FROM task_log h WHERE h.session_id IS NULL AND h.task = '${prefix}' || ${idRef} AND h.kind IN ('mark', 'sent') AND h.kind = 'mark' LIMIT 1)`;
/** Zip 88: every column of a tournament row and Start now's time, for a write's own read (`SELECT ${TOURNAMENT_COLS} FROM tournaments ...`). */
export const TOURNAMENT_COLS = `*, ${START_COL('tournaments.id')}`;

/** The stages a tournament is open in: piece 1's two, then piece 2's (Zip 56) tickets and rescheduled. Later pieces add theirs here. */
const OPEN = "('signup', 'date_picked', 'tickets', 'rescheduled')";

/**
 * Zip 56: a canceled tournament keeps a plain Canceled card (organizer Home, and the players who were on the list) for this many days, never
 * past its picked date, and only when it got that far (a date picked or tickets open); piece 1's early cancel still just hides it.
 */
export const CANCELED_DAYS = 7;
const canceledFrom = (nowMs: number) => new Date(nowMs - CANCELED_DAYS * 86_400_000).toISOString();
/** SQL: a canceled tournament that still shows its Canceled card (?2: the cutoff). `t`: the table's alias, or '' for none. */
const shownCanceled = (t = '') =>
  `(${t}status = 'canceled' AND ${t}canceled_at >= ?2 AND (${t}final_date IS NOT NULL OR ${t}pay_by IS NOT NULL) AND ${notHiddenSql(t ? `${t}id` : 'tournaments.id')})`;

/**
 * Zip 59: Hide on a canceled tournament's card. One task_log row per hidden tournament (task 'tournament_hidden:<id>', kind 'mark', no game):
 * no new table or column, exactly how a hidden game is kept. A hidden tournament is out of Home and every list for everyone; nothing about it is
 * ever deleted (its tickets, credit and History stay), and Settings > Advanced > Hidden tournaments > Restore brings it back.
 */
export const hiddenTask = (tournamentId: string): string => `tournament_hidden:${tournamentId}`;
// Zip 62: a hide mark never has a game (hideTournament writes session_id NULL), and with the kind list written the way the task_log_once index
// is (its own WHERE is kind IN ('mark', 'sent')), SQLite looks the one mark up in that index instead of reading every task_log row for each
// tournament (on live about 220 rows per read, on every 5-second check). Same answer, no new index.
const notHiddenSql = (idRef: string) =>
  `NOT EXISTS (SELECT 1 FROM task_log h WHERE h.session_id IS NULL AND h.task = 'tournament_hidden:' || ${idRef} AND h.kind IN ('mark', 'sent') AND h.kind = 'mark')`;

/** The group's open tournament, or null. Null too while the tables do not exist yet. (Create's "one at a time" and every organizer save.) */
export async function activeTournament(db: D1Database, groupId: string): Promise<TournamentRow | null> {
  return db
    .prepare(`SELECT *, ${START_COL('tournaments.id')} FROM tournaments WHERE group_id = ? AND status IN ${OPEN} ORDER BY created_at DESC LIMIT 1`)
    .bind(groupId)
    .first<TournamentRow>()
    .catch(() => null);
}

/** Its picked date has passed (Eastern): a canceled one stops showing then. */
const datePassed = (t: TournamentRow, today: string) => !!t.final_date && t.final_date < today;

/**
 * What the organizer's screens show (Zip 56): the open tournament, else one canceled in the last CANCELED_DAYS days (its plain Canceled card),
 * in ONE read.
 */
export async function shownTournament(db: D1Database, group: GroupRow, nowMs: number): Promise<TournamentRow | null> {
  const row = await db
    .prepare(SHOWN_SQL)
    .bind(group.id, canceledFrom(nowMs))
    .first<ShownRow>()
    .catch(() => null);
  return shownFrom(row, group, nowMs);
}

// A canceled one with an I paid still waiting stays until the organizer answers it (only confirmed money becomes credit), whatever its age.
const WAITING = 'EXISTS (SELECT 1 FROM tournament_tickets k WHERE k.tournament_id = tournaments.id AND k.claim_cents > 0)';
/** The organizer's pick (?1 the group, ?2 the canceled cutoff): the open tournament, else one canceled lately, else one with an I paid waiting. */
const SHOWN_WHERE = `group_id = ?1 AND (status IN ${OPEN} OR (${shownCanceled()} AND ${markDetailSql(DOWNGRADE_TASK, 'tournaments.id')} IS NULL) OR (status = 'canceled' AND ${WAITING}))
       ORDER BY CASE WHEN status = 'canceled' THEN 1 ELSE 0 END, created_at DESC, id LIMIT 1`;
const SHOWN_SQL = `SELECT *, (status = 'canceled' AND ${WAITING}) AS claims_waiting, ${tiesJsonSql('tournaments')}, ${markDetailSql(EXPECT_TASK, 'tournaments.id')} AS expect_saved, ${START_COL('tournaments.id')},
         CASE WHEN status = 'canceled' THEN ${markDetailSql(DOWNGRADE_TASK, 'tournaments.id')} ELSE NULL END AS downgraded FROM tournaments
       WHERE ${SHOWN_WHERE}`;
type ShownRow = TournamentRow & { claims_waiting: number; ties_json?: string };

/** shownTournament's rule on the row its read picked: a canceled one stops showing once its date has passed (unless an I paid waits). */
function shownFrom(row: ShownRow | null, group: GroupRow, nowMs: number): TournamentRow | null {
  if (!row) return null;
  const { claims_waiting: claims, ties_json: _ties, ...t } = row;
  void _ties;
  if (t.status === 'canceled' && !claims && datePassed(t, todayKey(nowMs, group.timezone))) return null;
  // Zip 114: a tournament downgraded to a regular game shows no Canceled card: the game it became is on Home.
  if (t.status === 'canceled' && !claims && t.downgraded) return null;
  return t;
}

/** Zip 56: a canceled tournament still has an I paid waiting for the organizer's answer (Create waits for it: nowhere else would show it). */
async function canceledClaimWaiting(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS x FROM tournament_tickets k JOIN tournaments t ON t.id = k.tournament_id WHERE t.group_id = ? AND t.status = 'canceled' AND k.claim_cents > 0 LIMIT 1")
    .bind(groupId)
    .first()
    .catch(() => null);
  return !!row;
}

/**
 * The same read for a player's phone, in the SAME single trip: on an Only me tournament it also brings the two facts that decide whether this
 * player is the organizer's own (the organizer's saved player still exists; this player's name). So Only me costs any player exactly the trips
 * of "none open" (nothing to time), whether the organizer's player is saved by id or matched by name. Zip 56: a recently canceled one too
 * (open ones first), with whether this player was on its list (only they see the Canceled card), still in the same one trip.
 */
async function activeTournamentForPlayer(db: D1Database, group: GroupRow, playerId: string, nowMs: number): Promise<ActiveRow | null> {
  return db
    .prepare(ACTIVE_FOR_PLAYER_SQL)
    .bind(group.id, canceledFrom(nowMs), group.organizer_player_id ?? '', playerId)
    .first<ActiveRow>()
    .catch(() => null);
}

export type ActiveRow = TournamentRow & { org_saved: string | null; viewer_name: string | null; my_signup: string | null; ties_json?: string; ended_at?: string | null };
/**
 * Zip 79 (was Zip 77's Americano-only 6 hours): an ended tournament (either style) whose date is at most 2 days back, so its results card can
 * show on the night and the whole next day (shared/results.ts resultsShowing decides to the day, Eastern). Worked out from ?2 (the canceled
 * cutoff, now minus CANCELED_DAYS days), so the reads keep their values; the day check after the read is exact.
 */
// Review: ?2 plus CANCELED_DAYS days is now; 5 hours back (Eastern standard time) and one day back is Eastern yesterday, so a tournament dated
// two days ago is never picked over a canceled card (in summer time the read is one hour wide, from midnight to 1:00 AM, and the day check
// after it is exact).
/** Zip 77: a reveal's board can play for this long after the tap. */
export const REVEAL_SHOW_HOURS = 6;
const shownEnded = (t = '') => `(${t}status = 'ended' AND ${t}ended_at IS NOT NULL AND ${t}final_date >= date(?2, '+${CANCELED_DAYS - 1} days', '-5 hours'))`;
/**
 * Zip 114: on a canceled tournament, the downgrade marker, this player's seat (?4) and the game it became (its start now, canceled or not), as one JSON column of the row's own
 * statement (the task_log_once index; nothing at all is looked up for a tournament that is not canceled): no new trip.
 */
const DOWNGRADE_FOR_PLAYER = (idRef: string) =>
  `(SELECT json_object('d', h.detail, 'seat', (SELECT sp.status FROM session_players sp WHERE sp.session_id = json_extract(h.detail, '$.s') AND sp.player_id = ?4),
      'game', json((SELECT json_object('at', g.starts_at, 'status', g.status) FROM sessions g WHERE g.id = json_extract(h.detail, '$.s'))))
    FROM task_log h WHERE h.session_id IS NULL AND h.task = '${DOWNGRADE_TASK}' || ${idRef} AND h.kind IN ('mark', 'sent') AND h.kind = 'mark' LIMIT 1)`;

/** A player's pick (?1 the group, ?2 the canceled cutoff): the open tournament, else one ended in the last two days, else one canceled lately. */
const ACTIVE_WHERE = `t.group_id = ?1 AND (t.status IN ${OPEN} OR ${shownEnded('t.')} OR ${shownCanceled('t.')})
       ORDER BY CASE WHEN t.status = 'canceled' THEN 2 WHEN t.status = 'ended' THEN 1 ELSE 0 END, t.created_at DESC, t.id LIMIT 1`;
const ACTIVE_FOR_PLAYER_SQL = `SELECT t.*, ${tiesJsonSql('t')}, ${markDetailSql(TIME_TASK, 't.id')} AS time_moved, ${markDetailSql(MOVED_TASK, 't.id')} AS date_moved, ${START_COL('t.id')},
         CASE WHEN t.visibility = 'all' THEN NULL ELSE (SELECT id FROM players WHERE id = ?3 AND group_id = t.group_id) END AS org_saved,
         CASE WHEN t.visibility = 'all' THEN NULL ELSE (SELECT display_name FROM players WHERE id = ?4 AND group_id = t.group_id) END AS viewer_name,
         CASE WHEN t.status = 'canceled' THEN (SELECT status FROM tournament_signups WHERE tournament_id = t.id AND player_id = ?4) ELSE NULL END AS my_signup,
         CASE WHEN t.status = 'canceled' THEN ${DOWNGRADE_FOR_PLAYER('t.id')} ELSE NULL END AS downgraded
       FROM tournaments t WHERE ${ACTIVE_WHERE}`;

/** Zip 77: a tournament's saved results with the names (the reveal board). Only an ended tournament has any. */
const resultsSqlFor = (idSql: string) =>
  `SELECT r.player_id, r.finish, r.wins, r.losses, r.points, r.team_name, r.partner_id, p.display_name, ${RESULT_AGAINST_SQL} FROM tournament_results r JOIN players p ON p.id = r.player_id WHERE r.tournament_id = ${idSql} ORDER BY r.rowid`;

/**
 * Zip 79: a player's (?1) finalized level at their last ended tournament in the group (?2): the organizer's level if he changed it, else their pick.
 * Zip 95: in the same row, whether the player is LOCKED IN for a later tournament that is not canceled (`since`: then the recommendation is used
 * up). Alex: a canceled sign-up never uses it up, and a back out before being locked in brings it back next time. Locked in is lockedInSql's
 * rule: a spot, or a whole-ticket I paid still waiting, on a sign-up still 'in'.
 * Zip 126: the recommendation is the player's ONE Rec (players.rec_level, migration 0032; a primary key lookup in this same row), no longer the
 * Level check answer of that tournament (that per-tournament read is gone).
 * Zip 155: the row now starts from the player's own players row (primary key), so a player with NO finished tournament still comes back with their
 * Rec (level and since empty). Same one statement, same trip: no new read.
 */
const PREVIOUS_LEVEL_SQL = `SELECT x.level AS level, p.rec_level AS rec, x.since AS since
       FROM players p LEFT JOIN (
         SELECT COALESCE(r.approved_level, r.picked_level) AS level,
         (SELECT 1 FROM tournament_tickets k JOIN tournaments t2 ON t2.id = k.tournament_id
            JOIN tournament_signups s2 ON s2.tournament_id = k.tournament_id AND s2.player_id = k.player_id AND s2.status = 'in'
            WHERE k.player_id = r.player_id AND t2.group_id = t.group_id AND t2.id <> t.id AND t2.status <> 'canceled'
              AND t2.created_at > COALESCE(t.ended_at, t.final_date)
              AND (k.place = 'spot' OR (k.place <> 'line' AND k.claim_cents > 0 AND k.credit_cents + k.paid_cents + k.claim_cents >= k.price_cents)) LIMIT 1) AS since
         FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id
         WHERE r.player_id = ?1 AND t.group_id = ?2 AND t.status = 'ended' AND COALESCE(r.approved_level, r.picked_level) IS NOT NULL
         ORDER BY t.final_date DESC, t.ended_at DESC, t.id LIMIT 1) x ON 1 = 1
       WHERE p.id = ?1`;

/**
 * Zip 146: the level the organizer's "Not signed up" sheet shows next to a name: his Rec (players.rec_level) if there is one, else the player's
 * latest finalized level (the last ended tournament's result). `pid`: the SQL of the player's id, `gid`: the SQL of the group's id. Rides the
 * rows the admin batch already reads (no new trip); the result row is a primary key / player index lookup per listed player.
 */
export const NS_LEVEL_SQL = (pid: string, gid: string) => `COALESCE(
  (SELECT x.rec_level FROM players x WHERE x.id = ${pid}),
  (SELECT COALESCE(r.approved_level, r.picked_level) FROM tournament_results r JOIN tournaments tt ON tt.id = r.tournament_id
     WHERE r.player_id = ${pid} AND tt.group_id = ${gid} AND tt.status = 'ended' AND COALESCE(r.approved_level, r.picked_level) IS NOT NULL
     ORDER BY tt.final_date DESC, tt.ended_at DESC, tt.id LIMIT 1))`;

/** A tournament's sign-ups (names, and each player's first level). `idSql`: a `?`, or Zip 62's subquery that picks the tournament in the same trip.
 *  `withNsLevel` (the organizer's batch only): each row also carries `ns_level`, the "Not signed up" sheet's level (NS_LEVEL_SQL). */
const signupsSqlFor = (idSql: string, withNsLevel = false) => `SELECT s.*, p.display_name, p.is_active, ${FIRST_LEVEL_SQL('s')} AS first_level${
  withNsLevel ? `, ${NS_LEVEL_SQL('s.player_id', 'p.group_id')} AS ns_level` : ''
} FROM tournament_signups s JOIN players p ON p.id = s.player_id
       WHERE s.tournament_id = ${idSql} ORDER BY s.joined_at, s.rowid`;

export async function signupRows(db: D1Database, tournamentId: string, withNsLevel = false): Promise<SignupRow[]> {
  const { results } = await db.prepare(signupsSqlFor('?', withNsLevel)).bind(tournamentId).all<SignupRow>();
  return results;
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 62 (🎾62.speed): a screen's tournament reads in the SAME trip as the screen's own "did anything change?" reads
// ---------------------------------------------------------------------------------------------------------------------
// Before Zip 62 every screen with the switch on read the tournament one step at a time (its row, then its sign-ups, then its tickets, then the
// organizer's player), each a trip to the database in a row, and the full answers did all of it twice (once for the stamp, once for the answer).
// Now the stamp's one batch carries these reads too: the row and, through a subquery that picks the SAME tournament (the same WHERE and ORDER
// BY, ending on the id, in the same batch, so the same rows), its sign-ups and tickets, the organizer's player, and for a player's card the
// freed-spot count (after Pay by) and what a cancel gave back (a canceled card). The views are then built from those rows with no trip of their
// own, and the full answer uses the view its stamp built. Still read on their own, as before: a piece 1 date pick opening tickets and a hold
// coming back after the night (each writes), and Only me on the organizer's own phone (its sign-in check).

/** What the one batched read brought for a screen's tournament. */
export interface TourPre<Row> {
  row: Row | null;
  signups: SignupRow[];
  tickets: TicketWithName[];
  /** The organizer's player as organizerIdOf finds it, when the batch could tell (missing: ask organizerIdOf). */
  org?: { id: string | null };
  /** A player's card: freedSpots for the picked tournament (0 while it has no Pay by). */
  freed?: number;
  /** A player's card: canceledMoneyOf for the picked tournament (null while it is not canceled). */
  canceledMoney?: { backCents: number; claimCents: number } | null;
  /** Zip 66, the organizer's card: every active, not hidden player (recentPlayersRead). */
  recent?: { id: string; display_name: string; level?: number | null }[];
  /** Zip 57: the teams and games of the picked tournament (empty before any draft). Zip 58: and the ties' answers. */
  day?: DayRows;
  /** Zip 123, the organizer's card: someone who had paid got ticket money back as credit (refundedRead). Missing: not read in the batch. */
  refunded?: boolean;
  /** Zip 58: a player's screen: the winners banners up now, their winners, and every medal (server/tournamentEnd.ts). */
  awards?: AwardsPre;
  /** Zip 77: a player's screen: the saved results of the picked tournament (only an ended one has any; Zip 79: either style). */
  results?: ResultRead[];
  /** Zip 79: a player's screen: their level at their last ended tournament (null: never played one; missing: not read). */
  previousLevel?: number | null;
  /** Zip 95: a player's screen: the level the organizer recommended after that tournament, still unused (null: none; missing: not read). */
  recommendedLevel?: number | null;
  /** Zip 77: the phone's organizer cookie is a real organizer sign-in (read in the same trip; missing: no cookie, or not read). */
  orgSignedIn?: boolean;
  /** Zip 85: a player's screen: their tickets marked Didn't pay after the night started (missing: not read). */
  owed?: OwedTicketView[];
  /** Zip 183: the Pickup tourneys' rows (server/quick.ts), when their one read rode this trip. Missing: not read. */
  quick?: unknown[];
}

/** Zip 85: the tickets one player owes after a Didn't pay on the night (OWED_MARK), newest night first. */
export const OWED_TICKETS_SQL = `SELECT k.tournament_id AS id, t.name, t.final_date, k.claim_cents FROM tournament_tickets k JOIN tournaments t ON t.id = k.tournament_id
  WHERE k.player_id = ? AND t.group_id = ? AND k.claim_cents > 0 AND k.claim_at = 'owed' ORDER BY t.final_date DESC, t.id`;
export const owedFrom = (rows: unknown[]): OwedTicketView[] =>
  (rows as { id: string; name: string; final_date: string | null; claim_cents: number }[]).map((r) => ({ tournamentId: r.id, name: r.name, date: r.final_date, cents: Number(r.claim_cents) || 0 }));

/** Zip 77: one row of a tournament's saved results, as the reveal board shows it (names only; never money or levels). */
export interface ResultRead {
  player_id: string;
  finish: number | null;
  wins: number;
  losses: number;
  points: number | null;
  display_name: string;
  /** Zip 79: Locked doubles' team (the board lists teams). */
  team_name?: string | null;
  partner_id?: string | null;
  /** Zip 139: Americano, points against in the games that counted (RESULT_AGAINST_SQL), for the board's tiebreak line. */
  against?: number | null;
}

/** The reads (for the screen's batch) and how to read their answers back. Only while the switch is on for the request. */
export interface TourReads<Row> {
  reads: ReadSpec[];
  from: (results: { results?: unknown[] }[]) => TourPre<Row>;
}

/** organizerIdOf's reads for the batch: the saved player if there is one (else the name in Settings, over every player in getPlayers' order). */
function orgReads(group: GroupRow): { read: ReadSpec; from: (rows: unknown[]) => { id: string | null } | undefined } {
  if (group.organizer_player_id) {
    // A saved player that is gone falls back to the name: organizerIdOf then reads, as before (rare).
    return { read: organizerIdRead(group), from: (rows) => (rows[0] ? { id: (rows[0] as { id: string }).id } : undefined) };
  }
  return {
    read: playersRead(group.id),
    from: (rows) => {
      const name = (group.organizer_name ?? '').trim().toLowerCase();
      if (!name) return { id: null };
      return { id: (rows as { id: string; display_name: string }[]).find((x) => x.display_name.trim().toLowerCase() === name)?.id ?? null };
    },
  };
}

/** Only me: a phone without the organizer's own sign-in cookie can never see it (organizerSignedIn), so its batch reads none of its rows. */
function mayBeOrganizerPhone(ctx: Ctx): boolean {
  const token = ctx.cookies[ADMIN_COOKIE];
  return !!token && !token.startsWith(VIEW_ONLY_COOKIE_PREFIX);
}

/** A player's screen (GET /api/group and its 5-second check): the same row activeTournamentForPlayer reads, its sign-ups and tickets. */
export function playerTourReads(ctx: Ctx, group: GroupRow, playerId: string, adminHash: string | null = null): TourReads<ActiveRow> {
  const cutoff = canceledFrom(ctx.nowMs);
  // The same pick as the row read; then nothing at all for an Only me tournament on a phone that cannot be the organizer's (?3 = 0).
  const pick = `(SELECT p.id FROM (SELECT t.id, t.visibility FROM tournaments t WHERE ${ACTIVE_WHERE}) p WHERE ?3 = 1 OR p.visibility = 'all')`;
  const values = [group.id, cutoff, mayBeOrganizerPhone(ctx) ? 1 : 0];
  const org = orgReads(group);
  const reads: ReadSpec[] = [
    { sql: ACTIVE_FOR_PLAYER_SQL, values: [group.id, cutoff, group.organizer_player_id ?? '', playerId] },
    { sql: signupsSqlFor(pick), values },
    { sql: ticketsSqlFor(pick), values },
    org.read,
    // freedSpots' two counts (only once the tournament has a Pay by).
    {
      sql: `SELECT
         (SELECT COUNT(*) FROM admin_audit_log WHERE group_id = ?1 AND action IN ('tournament_back_out', 'tournament_taken_off') AND created_at >= f.pay_by
            AND json_extract(details_json, '$.tournamentId') = f.id AND json_extract(details_json, '$.freedSpot') = 1) AS gone,
         (SELECT COUNT(*) FROM tournament_tickets WHERE tournament_id = f.id AND place = 'spot' AND place_at >= f.pay_by) AS taken
       FROM (SELECT t.id, t.pay_by FROM tournaments t WHERE t.id = ${pick} AND t.pay_by IS NOT NULL) f`,
      values,
    },
    // canceledMoneyOf's sums for this player (only on a canceled tournament).
    {
      sql: `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?4 AND kind = 'kept' AND reason = 'tour:' || c.id || ':cancel') +
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?4 AND kind = 'used' AND reason = 'tour:' || c.id AND ended_reason = 'canceled') AS back,
         (SELECT COALESCE(SUM(claim_cents), 0) FROM tournament_tickets WHERE tournament_id = c.id AND player_id = ?4) AS claim
       FROM (SELECT t.id FROM tournaments t WHERE t.id = ${pick} AND t.status = 'canceled') c`,
      values: [...values, playerId],
    },
    // Zip 57: the teams and games (published teams only reach a player; the view decides). Zip 58: the ties' answers.
    { sql: teamsSqlFor(pick), values },
    { sql: gamesSqlFor(pick), values },
    // Zip 58: after a tournament ends, the ticker, the congratulations card and medals (three small reads, in this same trip).
    ...awardsReads(group.id, ctx.nowMs),
    // Zip 77: the saved results (only an ended tournament has any: the board's order, as End wrote it).
    { sql: resultsSqlFor(pick), values },
    // Zip 79: this player's level at their last ended tournament (Sign up starts on it: "PREVIOUS RATING"). One small read on the player index.
    { sql: PREVIOUS_LEVEL_SQL, values: [playerId, group.id] },
    // Zip 85: this player's tickets marked Didn't pay after the night started (OWED_MARK): their You owe card, whatever tournament the card
    // shows. One small read on the player index, in this same trip.
    { sql: OWED_TICKETS_SQL, values: [playerId, group.id] },
    // Zip 77: a phone with an organizer cookie: is it a real organizer sign-in (the organizer's own phone keeps the live standings)? In this
    // same trip, so the organizer's own Home makes no more trips than before (zip62-speed). Every other phone: no read.
    ...(adminHash ? [{ sql: 'SELECT id FROM admin_sessions WHERE token_hash = ? AND group_id = ? AND expires_at > ?', values: [adminHash, group.id, ctx.realNowIso] }] : []),
  ];
  return {
    reads,
    from: (res) => {
      const rows = (i: number) => (res[i]?.results ?? []) as never[];
      const freed = rows(4)[0] as { gone: number; taken: number } | undefined;
      const money = rows(5)[0] as { back: number; claim: number } | undefined;
      return {
        row: (rows(0)[0] as ActiveRow | undefined) ?? null,
        signups: rows(1),
        tickets: rows(2),
        org: org.from(rows(3)),
        freed: freed ? Math.max(0, Number(freed.gone ?? 0) - Number(freed.taken ?? 0)) : 0,
        canceledMoney: money ? { backCents: money.back ?? 0, claimCents: money.claim ?? 0 } : null,
        day: { teams: rows(6), games: rows(7), ties: tiesFromJson((rows(0)[0] as { ties_json?: string } | undefined)?.ties_json) },
        awards: awardsFrom(res.slice(8, 11)),
        results: rows(11),
        ...previousFrom(rows(12)[0] as PreviousRow | undefined),
        owed: owedFrom(rows(13)),
        ...(adminHash ? { orgSignedIn: (rows(14) as { id: string }[]).some((r) => !String(r.id).startsWith(VIEW_ONLY_SESSION_PREFIX)) } : {}),
      };
    },
  };
}

/**
 * Zip 147: every active player on the roster, in the Players tab's order (the organizer, who is left out later, and anyone the organizer hid
 * are not read). Before Zip 147 this was only players who had played in the last 3 months; that subquery read thousands of rows and is gone.
 * Only while the tournament is still at its sign-up step does the card use it.
 */
export const recentPlayersRead = (groupId: string): ReadSpec => ({
  // Only while a tournament sits at its sign-up step (else SQLite stops at the first line and reads nothing more).
  sql: `SELECT p.id, p.display_name, ${NS_LEVEL_SQL('p.id', 'p.group_id')} AS level FROM players p
        WHERE p.group_id = ?1 AND p.is_active = 1
          AND EXISTS (SELECT 1 FROM tournaments t WHERE t.group_id = ?1 AND t.status IN ('signup', 'rescheduled'))
          AND NOT EXISTS (SELECT 1 FROM task_log h WHERE h.group_id = ?1 AND h.session_id IS NULL AND h.kind = 'mark' AND h.task = 'admin_hidden_player:' || p.id)
        ORDER BY p.sort_order, p.display_name`,
  values: [groupId],
});

/** The organizer's screens (the dashboard and its 5-second check): the same row shownTournament reads, its sign-ups and tickets. */
/**
 * Zip 123: SQL, one row when someone who had paid a ticket of the tournament `pick` got money back as credit because they backed out or were
 * taken off (cash: a 'kept' entry 'tour:<id>:back' or ':off'; credit used: its 'used' entry ended 'dropped'). Read through each ticket's
 * player (the ledger's player index), never a scan of the ledger.
 */
export const refundedSqlFor = (pick: string) => `SELECT 1 AS x FROM tournament_tickets k JOIN credit_ledger c ON c.player_id = k.player_id
  WHERE k.tournament_id = ${pick}
    AND ((c.kind = 'kept' AND c.reason IN ('tour:' || k.tournament_id || ':back', 'tour:' || k.tournament_id || ':off'))
      OR (c.kind = 'used' AND c.reason = 'tour:' || k.tournament_id AND c.ended_reason = 'dropped'))
  LIMIT 1`;

export function adminTourReads(group: GroupRow, nowMs: number, cleanup = false): TourReads<ShownRow> {
  const values = [group.id, canceledFrom(nowMs)];
  const pick = `(SELECT id FROM tournaments WHERE ${SHOWN_WHERE})`;
  const org = orgReads(group);
  return {
    // Zip 66: the players who played lately ride in the same trip (one more small read in the batch, no trip of its own). Zip 57: the teams and games.
    reads: [
      { sql: SHOWN_SQL, values },
      { sql: signupsSqlFor(pick, true), values },
      { sql: ticketsSqlFor(pick), values },
      org.read,
      recentPlayersRead(group.id),
      { sql: teamsSqlFor(pick), values },
      { sql: gamesSqlFor(pick), values },
      // Zip 123 (only while Alerts cleanup is on): did anyone get ticket money back (the prizes card)? One small read in the same trip.
      ...(cleanup ? [{ sql: refundedSqlFor(pick), values }] : []),
    ],
    from: (res) => {
      const rows = (i: number) => (res[i]?.results ?? []) as never[];
      return {
        row: (rows(0)[0] as ShownRow | undefined) ?? null,
        signups: rows(1),
        tickets: rows(2),
        org: org.from(rows(3)),
        recent: rows(4),
        day: { teams: rows(5), games: rows(6), ties: tiesFromJson((rows(0)[0] as { ties_json?: string } | undefined)?.ties_json) },
        ...(cleanup ? { refunded: rows(7).length > 0 } : {}),
      };
    },
  };
}

/**
 * Zip 62: two rare moments make a read write (a piece 1 date pick opening tickets, and a hold coming back after the night; both guarded on the
 * rows as read). A view whose build tried one is not handed on to the full answer: that answer builds its own from fresh reads, exactly as
 * before Zip 62 (so a change that landed in between, which made the guarded write change nothing, is what the answer shows).
 */
export interface Upkeep {
  tried: boolean;
}

/** organizerIdOf, asked at most once per view: the saved player the batch read, else the usual read (a group with no saved organizer). */
function orgLookup(ctx: Ctx, group: GroupRow, pre?: TourPre<unknown>): () => Promise<string | null> {
  let p: Promise<string | null> | null = pre?.org ? Promise.resolve(pre.org.id) : null;
  return () => (p ??= organizerIdOf(ctx.db, group));
}

/** A stored list of days, read safely (anything odd reads as no days). */
export function storedDays(json: string | null | undefined): string[] {
  try {
    return cleanDays(JSON.parse(json ?? '[]')) ?? [];
  } catch {
    return [];
  }
}

/** The stored format, read safely (anything odd reads as Doubles). */
const formatOf = (t: TournamentRow): TournamentFormat => (t.format === 'americano' ? 'americano' : 'doubles');

const STATUSES: readonly TournamentStatus[] = ['signup', 'date_picked', 'tickets', 'rescheduled', 'canceled', 'ended'];
export const statusOf = (t: TournamentRow): TournamentStatus => (STATUSES.find((s) => s === t.status) ?? 'signup');

/** The date is set (picked, or tickets open on it): sign-up and Edit offer only that one date. */
const dateFixed = (t: TournamentRow) => (statusOf(t) === 'date_picked' || statusOf(t) === 'tickets') && !!t.final_date;

/** Zip 56: tickets have been open at some point (Pay by is set): the price, size, format and Who can see it stay as they are. */
export const ticketsEverOpened = (t: TournamentRow): boolean => !!t.pay_by;

/**
 * Zip 56 (reviews): players may hold tickets, so the price, the format and Everyone stay: tickets are open on Everyone right now, or a player
 * other than the organizer has a ticket row (Lock my spot, Join waitlist or Mark paid made it; it stays after a back out). On Only me, after a
 * Reschedule nobody bought into, or before tickets, every setting stays free. `playerTicket`: such a row exists (playerTicketExists, or the
 * tickets already loaded).
 */
export const playersHoldTickets = (t: TournamentRow, playerTicket: boolean): boolean => (statusOf(t) === 'tickets' && t.visibility === 'all') || playerTicket;

/** SQL (inside an UPDATE of tournaments): the same rule, read when the write lands, so a Lock that lands in between counts. */
const playersHoldTicketsSql = (orgId: string | null) =>
  `((status = 'tickets' AND visibility = 'all') OR EXISTS (SELECT 1 FROM tournament_tickets k WHERE k.tournament_id = tournaments.id AND k.player_id <> ${sqlText(orgId ?? '')}))`;

/** A player other than the organizer has a ticket row on this tournament (one small read). */
async function playerTicketExists(db: D1Database, tournamentId: string, orgId: string | null): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM tournament_tickets WHERE tournament_id = ? AND player_id <> ? LIMIT 1')
    .bind(tournamentId, orgId ?? '')
    .first()
    .catch(() => null);
  return !!row;
}

/**
 * Zip 60: the vote is open: the players' vote decides this tournament's format and the date is not locked. The card then says "Tournament style
 * TBD" and sign-up asks "Format you'd like". After a Reschedule that players hold tickets on, the format stays (they bought that format): not open.
 * `tickets`: the tickets already loaded (else one small read, and only in the Reschedule case).
 */
export async function votePending(
  ctx: Ctx,
  group: GroupRow,
  t: TournamentRow,
  tickets?: readonly { player_id: string }[],
  orgOf: () => Promise<string | null> = () => organizerIdOf(ctx.db, group),
): Promise<boolean> {
  if (!isVoteSource(t.format_source) || t.final_date) return false;
  if (!ticketsEverOpened(t)) return true;
  const org = await orgOf();
  const other = tickets ? tickets.some((k) => k.player_id !== org) : await playerTicketExists(ctx.db, t.id, org);
  return !playersHoldTickets(t, other);
}

/**
 * Zip 60: the format of the most recent EARLIER tournament that was not canceled (the tie rule), or null when there is none (the first one ever).
 * A tournament whose vote was never decided (no date, no tickets) has no format yet and does not count.
 */
export async function previousFormat(db: D1Database, t: TournamentRow): Promise<TournamentFormat | null> {
  const row = await db
    .prepare(
      `SELECT format FROM tournaments WHERE group_id = ? AND id <> ? AND status <> 'canceled' AND created_at < ?
         AND (COALESCE(format_source, '') NOT IN ('vote', 'tie') OR final_date IS NOT NULL OR pay_by IS NOT NULL)
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(t.group_id, t.id, t.created_at)
    .first<{ format: string }>()
    .catch(() => null);
  return row ? (row.format === 'americano' ? 'americano' : 'doubles') : null;
}

/**
 * The dates a player can pick now: every offered date from today on while sign-up is open (also after a Reschedule); only the picked one once
 * it is picked (and while tickets are open on it). A day that has passed is never a choice (so the list can be empty: every offered date, or
 * the picked one, has passed). `today`: the Eastern calendar day ('YYYY-MM-DD'). A canceled tournament offers none.
 */
export function openDatesOf(t: TournamentRow, today: string): string[] {
  if (statusOf(t) === 'canceled') return [];
  const days = dateFixed(t) ? [t.final_date as string] : storedDays(t.offered_dates);
  return days.filter((d) => d >= today);
}

/**
 * Zip 56: the tournament night (ms), or null without a date: 7:00 PM (the earliest a plan starts) to 10:00 PM (the venue closes) on the picked
 * date, Eastern. The plan itself moves with the players (shared/tournament.ts smartPlan), so the site's rules use the whole window: ticket taps
 * stop at its start, and a hold that never got a spot comes back after its end.
 */
export function nightOf(t: TournamentRow, tz: string): { start: number; end: number } | null {
  if (!t.final_date) return null;
  // Zip 64: the night starts at the tournament's real start (Finalize's "Plays" box, stored in start_minutes; a date picked before Zip 64 kept
  // the 7:00 PM default there, so its night is exactly what it was) and ends at its end, never before 10:00 PM (unused holds come back after).
  const r = realTimes(t);
  return { start: startMsOf(t.final_date, r.start, tz), end: Math.max(startMsOf(t.final_date, r.start + r.minutes, tz), startMsOf(t.final_date, NIGHT_END_MINUTES, tz)) };
}

/**
 * Zip 64: the tournament's real start and length, minutes after midnight Eastern and minutes, once the organizer finalized the date ("Plays 7:30 PM
 * to 10:00 PM" on the Finalize screen, stored in the existing start_minutes and minutes columns; no new column). Before a date is picked the
 * screens show the plan's estimate instead (startSetOf is false then).
 */
export function realTimes(t: Pick<TournamentRow, 'start_minutes' | 'minutes'> & { quick?: true }): { start: number; minutes: number } {
  // Zip 183: a Pickup tourney has its game's time as it is: 45 minutes left, or a start past midnight (1440 and up) in a game from the day before.
  if (t.quick) return { start: t.start_minutes, minutes: t.minutes };
  const start = Number.isInteger(t.start_minutes) && t.start_minutes >= 0 && t.start_minutes < 1440 ? t.start_minutes : NIGHT_START_MINUTES;
  const minutes = Number.isInteger(t.minutes) && t.minutes >= 60 && t.minutes <= 360 ? t.minutes : NIGHT_END_MINUTES - NIGHT_START_MINUTES;
  return { start, minutes };
}
/** Zip 64: the date is finalized, so start_minutes and minutes are the real times (the stub drops its "~"). */
export const startSetOf = (t: TournamentRow): boolean => !!t.final_date && (statusOf(t) === 'tickets' || statusOf(t) === 'date_picked' || statusOf(t) === 'canceled');
/** Zip 64: what the Finalize screen's "Plays" boxes start on: 7:30 PM to 10:00 PM. */
export const FINALIZE_TIMES = { start: 19 * 60 + 30, minutes: 150 } as const;

/** The players locked in (a spot, still on the list): what the smart plan follows. */
export const lockedCount = (tickets: readonly { place: string; signup_status: string }[]): number =>
  tickets.filter((k) => k.place === 'spot' && k.signup_status === 'in').length;

/**
 * Zip 64: the players locked in as everyone sees them (Zip 63's trust rule): every spot, and every I paid for a whole ticket (not a standby hold)
 * still waiting for the organizer. The style follows this count, so the gold balls and the style always agree.
 */
export const lockedInCount = (tickets: readonly TicketWithName[]): number =>
  tickets.filter(
    (k) =>
      k.signup_status === 'in' &&
      (k.place === 'spot' || (k.place !== 'line' && k.claim_cents > 0 && ticketOwed({ priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents }) === 0)),
  ).length;

/** Zip 64: lockedInCount as SQL (read when a write lands, so a back out in between is seen). `id`: SQL for the tournament id. */
export const lockedInSql = (id: string) =>
  `(SELECT COUNT(*) FROM tournament_tickets k JOIN tournament_signups s ON s.tournament_id = k.tournament_id AND s.player_id = k.player_id AND s.status = 'in'
     WHERE k.tournament_id = ${id} AND (k.place = 'spot' OR (k.place <> 'line' AND k.claim_cents > 0 AND k.credit_cents + k.paid_cents + k.claim_cents >= k.price_cents)))`;

/** Zip 64: tickets have closed for the style (Pay by has passed): the style is decided from who is locked in. */
export const styleDecided = (t: TournamentRow, nowMs: number): boolean => statusOf(t) === 'tickets' && !!t.pay_by && nowMs >= Date.parse(t.pay_by);

/**
 * Zip 64: the style rule at work. Once Pay by has passed and until the night starts, an ODD number locked in on Locked doubles switches the
 * tournament to Americano, once (the write is guarded on the row as read, so two screens reading at the same moment switch it once and send one
 * alert). It never switches back by itself: the organizer's card asks. Run by the first screen that reads the tournament (no clock job), like
 * the unused holds after the night. A look-only database (the read-only PIN, "Pretend it's...") writes nothing; the views still show
 * Americano for an odd count (styleAtClose), so every screen agrees either way.
 */
async function settleStyle(ctx: Ctx, group: GroupRow, t: TournamentRow, tickets: readonly TicketWithName[], upkeep?: Upkeep): Promise<TournamentRow> {
  if (!styleDecided(t, ctx.nowMs) || salesClosed(t, group.timezone, ctx.nowMs)) return t;
  const n = lockedInCount(tickets);
  // Zip 92 (Alex): an odd count, 12 or 14 plays Americano (playsAmericano, the fairness rule); 8, 10 and 16 keep Locked doubles.
  // Zip 115: Pick your partner never switches (the players picked their partners).
  if (!playsAmericano(n) || formatOf(t) !== 'doubles' || isPartner(t)) return t;
  if (upkeep) upkeep.tried = true;
  const source = `odd:${ctx.nowIso}`;
  try {
    const res = await ctx.db
.prepare(
        `UPDATE tournaments SET format = 'americano', format_source = ?, updated_at = ? WHERE id = ? AND status = 'tickets' AND format = 'doubles' AND format_source IS ? AND pay_by = ?
           AND (${lockedInSql('tournaments.id')} % 2 = 1 OR ${lockedInSql('tournaments.id')} IN (${AMERICANO_EVEN.join(', ')}))`,
      )
      .bind(source, ctx.nowIso, t.id, t.format_source ?? null, t.pay_by)
      .run();
    if ((res.meta?.changes ?? 0) !== 1) return t;
  } catch {
    return t;
  }
  await audit(ctx.db, group.id, null, 'tournament_format', { tournament: t.name, format: 'americano', how: 'odd', lockedIn: n }, ctx.nowIso).catch(() => undefined);
  await notifyTournament(ctx, group, `${oddSwitchWords(t.name, n)} ${n} are locked in.`);
  return { ...t, format: 'americano', format_source: source, updated_at: ctx.nowIso };
}

/**
 * Zip 59: where ticket sales stand for NEW activity.
 *   open   before Pay by (the night before at 7:00 PM): tickets and the waitlist take anyone
 *   after  Pay by has passed: no new tickets and no waitlist joins; only a spot freed by a back out can still be claimed (below)
 *   cut    3 hours before the start: nothing more, a freed spot included
 */
export type TicketPhase = 'open' | 'after' | 'cut';
export function ticketPhase(t: TournamentRow, tz: string, nowMs: number, startMinutes: number = realTimes(t).start): TicketPhase {
  if (!t.final_date) return 'open';
  // The cutoff follows the REAL start of the games (the plan: 7:30 PM start means 4:30 PM), not a fixed 7:00 PM.
  if (nowMs >= salesCutoffMs(startMsOf(t.final_date, startMinutes, tz))) return 'cut';
  if (t.pay_by && nowMs >= Date.parse(t.pay_by)) return 'after';
  return 'open';
}

/** Zip 59: the same "a freed spot is still unclaimed" test as freedSpots, as SQL (inside the write that claims it, so two taps cannot both win). */
export const freedSpotSql = (groupId: string, t: TournamentRow): string =>
  `((SELECT COUNT(*) FROM admin_audit_log WHERE group_id = ${sqlText(groupId)} AND action IN ('tournament_back_out', 'tournament_taken_off') AND created_at >= ${sqlText(t.pay_by ?? '')}
      AND json_extract(details_json, '$.tournamentId') = ${sqlText(t.id)} AND json_extract(details_json, '$.freedSpot') = 1)
    - (SELECT COUNT(*) FROM tournament_tickets WHERE tournament_id = ${sqlText(t.id)} AND place = 'spot' AND place_at >= ${sqlText(t.pay_by ?? '')})) > 0`;

/**
 * Zip 59: spots freed since Pay by and not claimed yet. A spot held since before Pay by that is given up after it (a back out, or taken off) counts
 * one (the History line says so: `freedSpot`); a spot taken after Pay by uses one up (the first paid person in line gets it by itself, or a new
 * buyer claims it). Never below 0. No column: read from the History lines and the tickets. Only worth asking after Pay by.
 */
export async function freedSpots(db: D1Database, groupId: string, t: TournamentRow): Promise<number> {
  if (!t.pay_by) return 0;
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM admin_audit_log WHERE group_id = ?1 AND action IN ('tournament_back_out', 'tournament_taken_off') AND created_at >= ?2
            AND json_extract(details_json, '$.tournamentId') = ?3 AND json_extract(details_json, '$.freedSpot') = 1) AS gone,
         (SELECT COUNT(*) FROM tournament_tickets WHERE tournament_id = ?3 AND place = 'spot' AND place_at >= ?2) AS taken`,
    )
    .bind(groupId, t.pay_by, t.id)
    .first<{ gone: number; taken: number }>()
    .catch(() => null);
  return Math.max(0, Number(row?.gone ?? 0) - Number(row?.taken ?? 0));
}

/** Zip 59: this ticket held a spot since before Pay by (so giving it up after Pay by frees a spot that can be claimed again). */
export const heldSpotSincePayBy = (t: TournamentRow, k: { place: string; place_at: string | null } | null): boolean =>
  !!k && k.place === 'spot' && !!t.pay_by && !!k.place_at && k.place_at < t.pay_by;

/** Ticket sales are closed: the tournament night has started. */
export const salesClosed = (t: TournamentRow, tz: string, nowMs: number) => {
  const n = nightOf(t, tz);
  // Zip 88: Start now closes them too (the night has started).
  return !!n && nowMs >= Math.min(n.start, nightStartMs(t, tz));
};

/** The tournament night is over (10:00 PM on the date): it has been played, so nothing gives its tickets back any more. */
export const nightOver = (t: TournamentRow, tz: string, nowMs: number) => {
  const n = nightOf(t, tz);
  return !!n && nowMs >= n.end;
};

/** Eastern calendar day of a moment, 'YYYY-MM-DD'. */
export function todayKey(nowMs: number, tz = 'America/Detroit'): string {
  const p = localParts(nowMs, tz);
  return dayKey(p.year, p.month, p.day);
}

// ---------------------------------------------------------------------------------------------------------------------
// Who sees it
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The open tournament this player may see, or null (switch off, none open, or Only me and this is not the organizer's own signed-in phone).
 * `viewAs`: the organizer's View as (the request already passed the organizer's sign-in).
 */
async function visibleTo(
  ctx: Ctx,
  group: GroupRow,
  playerId: string,
  viewAs: boolean,
  pre?: TourPre<ActiveRow>,
  orgOf: () => Promise<string | null> = () => organizerIdOf(ctx.db, group),
): Promise<{ t: TournamentRow; onlyMe: boolean } | null> {
  // Zip 62: a screen's batch reads the rows only after this same switch question said on (playerTourReads), so it is not asked twice.
  if (!pre && !(await tournamentsFlags(ctx, group.id)).on) return null;
  // Zip 62: the row the screen's batch already read, else the one read of before.
  const row = pre ? pre.row : await activeTournamentForPlayer(ctx.db, group, playerId, ctx.nowMs);
  if (!row) return null;
  const { org_saved: orgSaved, viewer_name: viewerName, my_signup: mySignupStatus, ties_json: _ties, ...t } = row;
  void _ties;
  // Zip 56: a canceled tournament's plain card is only for the players who were on its list, and only until its date has passed.
  if (statusOf(t) === 'canceled' && (mySignupStatus !== 'in' || datePassed(t, todayKey(ctx.nowMs, group.timezone)))) return null;
  // Every offered date has passed with none picked: hidden from every player (Alex, Zip 55 feedback), the same as none open. The organizer's
  // Home card says "Dates have passed. Add dates."; Edit settings with new dates shows it again.
  if (statusOf(t) === 'signup' && openDatesOf(t, todayKey(ctx.nowMs, group.timezone)).length === 0) return null;
  if (t.visibility === 'all') return { t, onlyMe: false };
  // Only me: the organizer's own player, on the organizer's own signed-in phone (or the organizer's View as of their own player). Any other
  // player is answered from the one read above (organizerIdOf's own rule: the saved player if it still exists, else the name in Settings), so
  // the Only me path costs exactly the trips of "no tournament open". Only a phone that passes this is checked further.
  const orgName = (group.organizer_name ?? '').trim().toLowerCase();
  const maybeOrganizer = orgSaved ? playerId === orgSaved : !!orgName && (viewerName ?? '').trim().toLowerCase() === orgName;
  if (!maybeOrganizer) return null;
  // The sign-in check next: a phone with no organizer cookie (every player, also one that picked the organizer's name) is refused with no trip.
  if (!viewAs && !(await organizerSignedIn(ctx, group.id))) return null;
  // Only the organizer's own signed-in phone (or View as) gets here: two players with the organizer's name, only the first is theirs.
  if (!orgSaved && playerId !== (await orgOf())) return null;
  return { t, onlyMe: true };
}

/** The picked date as the screens show it: once picked, while tickets are open on it, and on a canceled tournament's card. */
const shownDate = (t: TournamentRow): string | null => (statusOf(t) === 'date_picked' || statusOf(t) === 'tickets' || statusOf(t) === 'canceled' ? t.final_date : null);

/**
 * Zip 160 (Alex): the ONE tournament alert a player gets about the date: the organizer moved it (Reschedule, then a new date different from the
 * one they were told). "The Americano Classic moved to Wed Jan 20", X to close (dismissed per player; a later move is a new alert). A new
 * tournament or its first date shows nothing (Zip 60's "is scheduled for" and Zip 93's "is tomorrow." are gone). Never on the night's own day.
 * `date_moved` is the Reschedule's mark (MOVED_TASK), read in the row's own statement: no extra trip.
 */
function dateMovedAlertFor(t: TournamentRow, group: GroupRow, playerId: string, nowMs: number, mine: SignupRow | null): { key: string; title: string; sub: string } | null {
  if (!t.final_date || (statusOf(t) !== 'tickets' && statusOf(t) !== 'date_picked')) return null;
  const moved = readDateMove(t.date_moved);
  if (!moved || moved.from === t.final_date) return null;
  // Only for someone who knew the old date: on the list since before that Reschedule (a newer sign-up never saw it).
  if (!mine || (moved.at && mine.joined_at > moved.at)) return null;
  if (t.final_date <= todayKey(nowMs, group.timezone)) return null;
  return { key: `moved:${t.id}:${t.final_date}:${playerId}`, ...dateMoveWords(t.name, t.final_date) };
}

/** Zip 160: the date players knew before the last Reschedule and when it happened (MOVED_TASK's detail, `{"from":"2027-01-19","at":"<ISO>"}`), or null. */
function readDateMove(detail: string | null | undefined): { from: string; at: string | null } | null {
  if (!detail) return null;
  try {
    const d = JSON.parse(detail) as { from?: unknown; at?: unknown };
    if (typeof d.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.from)) return null;
    return { from: d.from, at: typeof d.at === 'string' ? d.at : null };
  } catch {
    return null;
  }
}

/**
 * Zip 56 (Alex, after testing piece 1): picking the date opens tickets. A tournament whose date was picked before that rule (piece 1, by the
 * organizer's own test on live) opens them the first time a screen reads it, exactly as a date pick does now: Pay by the night before at 7:00 PM,
 * the organizer's $0 seat. Only before its night starts. A read with the read-only PIN writes nothing, so it waits for the next real reader.
 */
async function upgradeDatePicked(ctx: Ctx, group: GroupRow, t: TournamentRow, upkeep?: Upkeep): Promise<TournamentRow> {
  if (t.status !== 'date_picked' || !t.final_date) return t;
  const night = nightOf(t, group.timezone);
  if (!night || ctx.nowMs >= night.start) return t;
  if (upkeep) upkeep.tried = true;
  try {
    const org = await organizerIdOf(ctx.db, group);
    const payBy = defaultPayBy(t.final_date, NIGHT_START_MINUTES, group.timezone, ctx.nowMs);
    // Only while the tournament is exactly as this screen read it (the stage, the date, who can see it, the price): the answer is then this row with tickets
    // open, so nobody is shown anything a change in between (Only me, Cancel) took away. Anything else: this screen shows what it read.
    const [res] = await ctx.db.batch([
      ctx.db
        .prepare("UPDATE tournaments SET status = 'tickets', pay_by = ?, updated_at = ? WHERE id = ? AND status = 'date_picked' AND final_date = ? AND visibility = ? AND ticket_cents = ?")
        .bind(payBy, ctx.nowIso, t.id, t.final_date, t.visibility, t.ticket_cents),
      ...(org ? [organizerSeatStatement(ctx.db, t.id, org, ctx.nowIso)] : []),
      ...fillSpotsStatements(ctx.db, group.id, t.id, ctx.nowIso),
    ]);
    if ((res.meta?.changes ?? 0) !== 1) return t;
    // The same History line a date pick writes now.
    await audit(ctx.db, group.id, null, 'tournament_tickets_opened', { tournament: t.name, date: dayLong(t.final_date), priceCents: t.ticket_cents, payBy: payByLabel(payBy, group.timezone, t.final_date) }, ctx.nowIso);
    return { ...t, status: 'tickets', pay_by: payBy, updated_at: ctx.nowIso };
  } catch {
    return t;
  }
}

/** Zip 62: hiddenTournamentsView's one read, so the dashboard can send it in its shared trip (SPEED_FEWER_QUERIES prefetch). */
export const hiddenTournamentsRead = (group: Pick<GroupRow, 'id'>): ReadSpec => ({
  sql: `SELECT id, name, final_date, canceled_at FROM tournaments WHERE group_id = ? AND status = 'canceled' AND NOT ${notHiddenSql('tournaments.id')} ORDER BY canceled_at DESC, created_at DESC LIMIT 50`,
  values: [group.id],
});

/** Zip 59: the canceled tournaments the organizer hid, newest first, for Settings > Advanced > Hidden tournaments (each with Restore). */
export async function hiddenTournamentsView(db: D1Database, group: GroupRow): Promise<{ id: string; name: string; finalDate: string | null; canceledAt: string | null }[]> {
  const read = hiddenTournamentsRead(group);
  const { results } = await db
    .prepare(read.sql)
    .bind(...read.values)
    .all<{ id: string; name: string; final_date: string | null; canceled_at: string | null }>()
    .catch(() => ({ results: [] as { id: string; name: string; final_date: string | null; canceled_at: string | null }[] }));
  return results.map((r) => ({ id: r.id, name: r.name, finalDate: r.final_date, canceledAt: r.canceled_at }));
}

/**
 * POST /api/admin/tournament/:id/hide { hidden }: Hide (or Restore) a CANCELED tournament. It only hides: nothing is deleted or refunded here.
 * A canceled tournament with an I paid still waiting is not hidden (that answer is on its card).
 */
export async function hideTournament(ctx: Ctx, body: Record<string, unknown>) {
  const group: GroupRow = await organizerOn(ctx);
  const id = v.id(ctx.params.id, 'tournament');
  const hidden = v.bool(body.hidden, 'hidden');
  const t = await ctx.db.prepare("SELECT * FROM tournaments WHERE id = ? AND group_id = ?").bind(id, group.id).first<TournamentRow>().catch(() => null);
  if (!t || t.status !== 'canceled') throw new HttpError(409, 'tournament_changed', 'Only a canceled tournament can be hidden. Look again.');
  const was = !!(await ctx.db.prepare("SELECT 1 AS x FROM task_log WHERE kind = 'mark' AND task = ?").bind(hiddenTask(id)).first());
  if (was === hidden) return { ok: true, changed: false, hidden };
  if (hidden) {
    if (await canceledClaimWaiting(ctx.db, group.id)) {
      const waiting = await ctx.db.prepare('SELECT 1 AS x FROM tournament_tickets WHERE tournament_id = ? AND claim_cents > 0 LIMIT 1').bind(id).first();
      if (waiting) throw new HttpError(409, 'claim_waiting', 'An I paid is still waiting. Answer it first.');
    }
    await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, hiddenTask(id), ctx.nowIso).run();
  } else {
    await ctx.db.prepare("DELETE FROM task_log WHERE kind = 'mark' AND task = ?").bind(hiddenTask(id)).run();
  }
  await audit(ctx.db, group.id, null, hidden ? 'tournament_hidden' : 'tournament_restored', { tournament: t.name }, ctx.nowIso);
  return { ok: true, changed: true, hidden };
}

/** GET /api/group `tournament`: this player's card, or null (then the answer has no `tournament` key at all). */
export async function playerTournamentFor(
  ctx: Ctx,
  group: GroupRow,
  playerId: string | null,
  viewAs: boolean,
  /** Zip 62: the rows the screen's batch read (playerTourReads); left out, the view reads them itself as before. */
  pre?: TourPre<ActiveRow>,
  /** Zip 62: set when building the view tried one of the two writes a read can make (see Upkeep). */
  upkeep?: Upkeep,
): Promise<PlayerTournamentView | null> {
  if (!playerId) return null;
  const orgOf = orgLookup(ctx, group, pre);
  const seen = await visibleTo(ctx, group, playerId, viewAs, pre, orgOf);
  if (!seen) return null;
  // Zip 79: an ended tournament: the results row (and, on the night, Zip 77's reveal for the players who were in an Americano night).
  if (statusOf(seen.t) === 'ended') return endedViewFor(ctx, group, seen.t as ActiveRow, playerId, pre);
  const { onlyMe } = seen;
  const t = await upgradeDatePicked(ctx, group, seen.t, upkeep);
  // A piece 1 date pick that just opened tickets wrote the organizer's seat and the spots: its tickets are read again (as before, after it).
  const readTickets = pre && t === seen.t ? pre.tickets : null;
  const all = pre ? pre.signups : await signupRows(ctx.db, t.id);
  const rows = all.filter((r) => r.status === 'in' && r.is_active === 1);
  const mine = rows.find((r) => r.player_id === playerId) ?? null;
  // Off the list after signing up before: their first level stays theirs (Alex), so Sign up skips the level step.
  const before = mine ? null : (all.find((r) => r.player_id === playerId) ?? null);
  // Zip 56: the tickets (once they have opened), and the smart plan they decide: the start time and the hours players see.
  const tickets =
    ticketsEverOpened(t) && statusOf(t) !== 'canceled' ? await returnUnusedHolds(ctx, group, t, readTickets ?? (await loadTickets(ctx.db, t.id)), upkeep) : [];
  // Zip 64: the style rule (an odd number locked in after Pay by plays Americano).
  const t2 = await settleStyle(ctx, group, t, tickets, upkeep);
  const plan = smartPlan(lockedCount(tickets));
  // Zip 60: the vote is open (the card says "Tournament style TBD"), or the date was locked (the alert). Their own vote only, never anyone else's.
  const tbd = statusOf(t) !== 'canceled' && (await votePending(ctx, group, t, tickets, orgOf));
  // Zip 64: the date is finalized but tickets have not closed: the style is still "TBD" on the card. After: the style in play, and its banner.
  const decided = styleDecided(t2, ctx.nowMs);
  // Once the night starts the style is frozen as stored (no switch after the start; review).
  const live = decided && !salesClosed(t2, group.timezone, ctx.nowMs);
  // Zip 115: Pick your partner is never TBD (it never switches). Zip 139 (Alex): a style the organizer PICKED on Create is never TBD either:
  // the card shows it from the start (a Locked doubles pick that an odd count turns into Americano at Pay by gets the usual style banner).
  // Only a style left to the players' vote reads "Tournament style TBD" until Pay by.
  const styleTbd =
    !tbd && !decided && isVoteSource(t.format_source) && (statusOf(t) === 'tickets' || statusOf(t) === 'date_picked') && !!t.final_date && !isPartner(t);
  const real = startSetOf(t) ? realTimes(t) : null;
  const alert = dateMovedAlertFor(t2, group, playerId, ctx.nowMs, mine);
  // Zip 70 (picture 6): the organizer moved the time after Finalize: everyone on the list gets one card per change until they dismiss it.
  const moved = mine && real && statusOf(t) === 'tickets' && !nightOver(t, group.timezone, ctx.nowMs) ? readTimeMove(t.time_moved) : null;
  const movedWords = moved && moved.to.start === real!.start && moved.to.minutes === real!.minutes ? timeMoveWords(t.name, moved.from, moved.to) : null;
  const base: PlayerTournamentView = {
    id: t.id,
    name: t.name,
    format: live ? styleAtClose(formatOf(t2), lockedInCount(tickets), isPartner(t2)) : formatOf(t2),
    status: statusOf(t),
    start: real ? real.start : plan.start,
    minutes: real ? real.minutes : plan.minutes,
    ...(real ? { startSet: true as const } : {}),
    ...(styleTbd ? { styleTbd: true as const } : {}),
    ...(movedWords ? { timeNote: { key: `time:${t.id}:${real!.start}-${real!.minutes}:${playerId}`, ...movedWords } } : {}),
    openDates: openDatesOf(t, todayKey(ctx.nowMs, group.timezone)),
    finalDate: shownDate(t),
    names: rows.map((r) => r.display_name),
    // Zip 63: the card's balls once a date is picked: how many on the list can make it (a count, never who).
    // Zip 63 round 2: the names, so See who's in lists exactly the people the balls are (Alex); still never anyone's dates or money.
    ...(shownDate(t) ? { going: rows.filter((r) => storedDays(r.dates).includes(shownDate(t)!)).map((r) => ({ name: r.display_name, ...(r.player_id === playerId ? { me: true as const } : {}) })) } : {}),
    // Their own pick only (never the organizer's level for them).
    me: mine ? { level: mine.picked_level, dates: storedDays(mine.dates), ...(tbd ? { formatVote: isFormatVote(mine.format_vote) ? mine.format_vote : ('either' as const) } : {}) } : null,
    ...(tbd ? { formatTbd: true as const } : {}),
    ...(alert ? { formatAlert: alert } : {}),
    // Zip 127: an old level (3.2) snaps to the nearest of the five (the sign-up skips the level step on it).
    ...(before ? { lockedLevel: snapLevel(before.first_level ?? before.picked_level) } : {}),
    // Zip 79: never on the list of this one: Sign up starts on the level agreed at their last tournament (and picking higher plays the level up).
    ...(!mine && !before && statusOf(t) !== 'canceled' ? await previousLevelOf(ctx, group, playerId, pre) : {}),
    // Zip 127: the pickleballs on each level (counts only), with the level step. Zip 141 (Alex): ONLY the players signed up for THIS tournament
    // (on the list, active), one ball on the level each picked in their sign-up; nobody's history or roster level adds a ball, so the first
    // person to open the sheet sees every circle empty. From the sign-ups this view already holds: no read of its own.
    ...(!mine && !before && statusOf(t) !== 'canceled' ? { levelCounts: signupLevelCounts(rows) } : {}),
    ...(onlyMe ? { onlyMe: true as const } : {}),
  };
  // Zip 115: Pick your partner: the pairs as this player sees them (names only), from the rows already read (and the group's players, by id).
  // A player asked who is not on the list has no name here: the phone fills it from the group's players it already has (no new read).
  if (isPartner(t) && statusOf(t) !== 'canceled') base.partner = playerPartnerView(t2, all, tickets, playerId, new Map(all.map((r) => [r.player_id, r.display_name])));
  // Zip 56: the plain Canceled card, with what came back to this player (Zip 62: from the screen's batch when it read this very row).
  if (statusOf(t) === 'canceled') {
    const canceled = (readTickets && pre?.canceledMoney) || (await canceledMoneyOf(ctx.db, t.id, playerId));
    // Zip 114: downgraded to a regular game: the notice (for everyone still in that game) takes the Canceled card's place.
    const down = downgradeNoteOf(t, canceled.backCents, playerId, group.timezone);
    // Once downgraded the Canceled card never shows (its "$18 is back" would be wrong once the game took $14): the notice, or nothing.
    return { ...base, canceled, ...(t.downgraded ? { downgraded: true as const } : {}), ...(down ? { downgrade: down } : {}) };
  }
  // Piece 1's stage (tickets never opened) sends what it did.
  if (!ticketsEverOpened(t)) return base;
  // Zip 57: the teams and game day, once the organizer published the teams, while the style is Locked doubles (an Americano night has no teams).
  const dayView =
    statusOf(t2) === 'tickets' && t2.teams_at && t2.final_date && base.format === 'doubles'
      ? playerDayView(t2, all, readTickets && pre?.day ? pre.day : await loadDay(ctx.db, t.id), playerId, group.timezone, ctx.nowMs)
      : // Zip 61: the Americano night, once tickets close on Americano, for a player in it (their rounds, the games now, the points table).
        statusOf(t2) === 'tickets' && t2.final_date && base.format === 'americano' && decided
        ? playerRoundsView(
            t2,
            all,
            tickets,
            (readTickets && pre?.day ? pre.day : await loadDay(ctx.db, t.id)).games,
            playerId,
            group.timezone,
            ctx.nowMs,
            // Zip 77: the standings stay on the server until the reveal, except on the organizer's own phone (he catches wrong scores there).
            (await organizerPhone(ctx, group, playerId, viewAs, orgOf, pre)) ? 'live' : 'hidden',
          )
        : null;
  return { ...base, tickets: await playerTicketsView(ctx, t, tickets, playerId, group, orgOf, readTickets ? pre?.freed : undefined), ...(dayView ? { day: dayView } : {}) };
}

type PreviousRow = { level?: number | null; rec?: number | null; since?: number | null };
/**
 * Zip 95: the previous level and, still unused, the organizer's recommended one (PREVIOUS_LEVEL_SQL's row). Zip 126: the recommended one is the
 * player's Rec, shown when it DIFFERS from the previous level (higher or lower; shared/levelCheck.ts recDiffers), never when it is the same.
 */
export function previousFrom(row: PreviousRow | undefined): { previousLevel: number | null; recommendedLevel: number | null } {
  // Zip 127: an old level (3.2) starts the sign-up on the nearest of the five (3.0).
  const previous = typeof row?.level === 'number' && row.level > 0 ? snapLevel(row.level) : null;
  const rec = recOf(row?.rec);
  // Zip 155: with no previous level at all, a Rec that is set shows as RECOMMENDED anyway; with one, today's rule (only when it differs).
  return { previousLevel: previous, recommendedLevel: recShown(rec, previous) && !row?.since ? rec : null };
}

/**
 * Zip 79: `previousLevel` for the view (from the screen's batch when it read it; else one read), left out for a first-timer. Zip 95: and
 * `recommendedLevel`, only when the player is not locked in for a later one. Zip 126: the player's Rec, only when it differs from the previous level.
 */
async function previousLevelOf(ctx: Ctx, group: GroupRow, playerId: string, pre?: TourPre<ActiveRow>): Promise<{ previousLevel?: number; recommendedLevel?: number }> {
  const got =
    pre && pre.previousLevel !== undefined
      ? { previousLevel: pre.previousLevel, recommendedLevel: pre.recommendedLevel ?? null }
      : await ctx.db
          .prepare(PREVIOUS_LEVEL_SQL)
          .bind(playerId, group.id)
          .first<PreviousRow>()
          .then((r) => previousFrom(r ?? undefined))
          .catch(() => ({ previousLevel: null, recommendedLevel: null }));
  // Zip 155: no previous level can still carry a Rec (a new player Alex knows).
  return { ...(got.previousLevel !== null ? { previousLevel: got.previousLevel } : {}), ...(got.recommendedLevel !== null ? { recommendedLevel: got.recommendedLevel } : {}) };
}

/**
 * Zip 77: the organizer's own player on the organizer's own signed-in phone (not the read-only PIN), or the organizer's View as of their own
 * player. Every other phone is answered with no database trip (no organizer cookie, or another player).
 */
export async function organizerPhone(ctx: Ctx, group: GroupRow, playerId: string, viewAs: boolean, orgOf: () => Promise<string | null>, pre?: TourPre<ActiveRow>): Promise<boolean> {
  if (!viewAs && !mayBeOrganizerPhone(ctx)) return false;
  if (playerId !== (await orgOf())) return false;
  if (viewAs) return true;
  return pre?.orgSignedIn ?? organizerSignedIn(ctx, group.id);
}

/** Zip 77: the hash of this phone's organizer cookie (for playerTourReads' sign-in read), or null with no such cookie. No database trip. */
export async function adminCookieHash(ctx: Ctx): Promise<string | null> {
  return mayBeOrganizerPhone(ctx) ? sha256(ctx.cookies[ADMIN_COOKIE]!) : null;
}

/**
 * Zip 79 (was Zip 77's revealed Americano card): an ended tournament's card, for everyone who can see the tournament, from the end until
 * midnight Eastern of the day after its date (shared/results.ts): the final board (`results`, names, records, Americano points; no money, no
 * levels). On the night (the live window: until 6 hours after the scheduled end) a player who was in it also gets the night as it ended (Your
 * rounds / Your games) and, on Americano, the reveal's clock (`reveal.tapMs`): every phone runs the board from that moment on the server's
 * clock, then shows the one row. Someone who was not in an Americano night gets nothing until the reveal's hold is over (nothing tells the
 * winner before the board does). Null once the row's time is over.
 */
/**
 * Zip 130: the Overachiever for players, from what End recorded: the name only (round 3, Alex: prizes never show the amount to everyone; it
 * shows on the winner's own prize card). Never before the reveal: nothing exists before End. On an Americano night it travels WITH the board
 * for a player who was in the night (their phone plays it as the secondary reveal, on the board's clock, after every place has landed);
 * everyone else waits until that moment is over on the longest board (REVEAL_OVER_HOLD_MS). Nothing when nobody won it ($0, Nobody, off).
 * `mine`: the phone's own player won it.
 */
function overLineOf(t: ActiveRow, format: TournamentFormat, nowMs: number, inIt: boolean, playerId: string): { over?: PlayerOverLine } {
  // What End recorded decides (not today's switch): an award already paid keeps its name, as History keeps its row.
  if (!t.ended_at) return {};
  const w = overWonOf((t as { award_pick?: string | null }).award_pick);
  if (!w || !w.winners.length) return {};
  if (format === 'americano' && !inIt && revealHolding(t.ended_at, nowMs, true)) return {};
  const mine = w.winners.some((x) => x.id === playerId);
  // Round 4: each winner's own number (one decimal; an older record has the one shared average). Round 5 (Alex): a winner at 0 or below (a
  // Finalize pick) is still revealed by name; only the number is left out, so no negative number ever reaches a phone.
  const people = w.winners.map((x) => {
    const avg = Math.round((x.avg ?? w.avg) * 10) / 10;
    return { name: x.name, ...(avg > 0 ? { avg } : {}), ...(x.id === playerId ? { mine: true as const } : {}) };
  });
  return { over: { names: namesWords(w.winners.map((x) => x.name)), ...(mine ? { mine: true as const } : {}), people } };
}

async function endedViewFor(ctx: Ctx, group: GroupRow, t: ActiveRow, playerId: string, pre?: TourPre<ActiveRow>): Promise<PlayerTournamentView | null> {
  if (!t.ended_at || !t.final_date) return null;
  if (!resultsShowing(t.final_date, todayKey(ctx.nowMs, group.timezone))) return null;
  const results =
    pre?.results ??
    (await ctx.db
      .prepare(resultsSqlFor('?'))
      .bind(t.id)
      .all<ResultRead>()
      .then((r) => r.results)
      .catch(() => [] as ResultRead[]));
  if (!results.length) return null;
  const format = formatOf(t);
  const real = realTimes(t);
  const startMs = startMsOf(t.final_date, real.start, group.timezone);
  const night = ctx.nowMs >= startMs - LIVE_BEFORE_MS && ctx.nowMs < startMs + real.minutes * 60_000 + LIVE_AFTER_MS;
  const inIt = results.some((r) => r.player_id === playerId);
  // Americano: until the board has had its time, someone who was not in the night sees nothing (the ticker waits too).
  if (format === 'americano' && !inIt && revealHolding(t.ended_at, ctx.nowMs)) return null;
  const base: PlayerTournamentView = {
    id: t.id,
    name: t.name,
    format,
    status: 'ended',
    start: real.start,
    minutes: real.minutes,
    startSet: true,
    openDates: [],
    finalDate: t.final_date,
    names: [],
    me: null,
    results: { night, rows: boardRows(format, results, playerId), ...overLineOf(t, format, ctx.nowMs, inIt, playerId) },
  };
  // Americano: the reveal keeps Zip 77's own window too (6 hours from the tap), so a reveal tapped late (the next morning, after fixing a score)
  // still plays its board on every phone that was in the night.
  const revealing = format === 'americano' && ctx.nowMs < Date.parse(t.ended_at) + REVEAL_SHOW_HOURS * 3_600_000;
  if (!(night || revealing) || !inIt) return base;
  const signups = pre ? pre.signups : await signupRows(ctx.db, t.id);
  const dayRows = pre?.day ?? (await loadDay(ctx.db, t.id));
  if (format === 'americano') {
    const tickets = pre ? pre.tickets : await loadTickets(ctx.db, t.id);
    const day = playerRoundsView(t, signups, tickets, dayRows.games, playerId, group.timezone, ctx.nowMs, 'final');
    if (!day) return base;
    // The reveal's board (Zip 77) reads the same order as the row's board. Zip 82: the same one function (shared/results.ts boardRows), which
    // the organizer's End card reads too, so the order and places can never differ.
    const standings = boardRows('americano', results, playerId).map((r) => ({
      rank: r.rank,
      name: r.name,
      record: r.record,
      points: r.points ?? 0,
      // Zip 139: the board shows points per game and, where a tiebreaker split two neighbors, why (shared/ppg.ts, inside boardRows).
      ...(r.ppg !== undefined ? { ppg: r.ppg } : {}),
      ...(r.tie ? { tie: r.tie } : {}),
      ...(r.me ? { me: true as const } : {}),
      ...(r.out ? { out: true as const } : {}),
    }));
    return { ...base, day: { ...day, standings }, reveal: { tapMs: Date.parse(t.ended_at), players: standings.length } };
  }
  // Locked doubles: Your games as the night ended (only a player who had a team).
  if (!t.teams_at) return base;
  const day = playerDayView(t, signups, dayRows, playerId, group.timezone, ctx.nowMs);
  return day.team ? { ...base, day } : base;
}

/** Zip 56: the ticket part of one player's card: names only for everyone else, their own money only. */
async function playerTicketsView(
  ctx: Ctx,
  t: TournamentRow,
  tickets: TicketWithName[],
  playerId: string,
  group: GroupRow,
  orgOf: () => Promise<string | null>,
  /** Zip 62: freedSpots as the screen's batch read it for this very row (left out: read here, as before). */
  freedRead?: number,
): Promise<PlayerTicketsView> {
  const listed = tickets.filter((k) => k.signup_status === 'in');
  const me = (k: TicketWithName) => (k.player_id === playerId ? { me: true as const } : {});
  const money = (k: TicketWithName) => ({ priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents });
  const own = tickets.find((k) => k.player_id === playerId) ?? null;
  // The organizer's seat: their $0 ticket, or (no ticket yet) the organizer as the site finds them (read only then, as before).
  const orgSeat = own ? own.price_cents === 0 : playerId === (await orgOf());
  const ebOn = await earlyBirdOn(ctx, group.id, t);
  const price = ticketPrice(t, own, orgSeat, ebOn, ctx.nowMs);
  // Zip 94: the card's early bird words (picture 1, C2): the regular price and the deadline, while this tournament has one and the switch is on.
  const eb = earlyLive(t, ebOn);
  const early = eb && !orgSeat && statusOf(t) === 'tickets' ? { regularCents: t.ticket_cents, earlyCents: eb.cents, until: eb.untilIso } : null;
  const locked = lockedCount(tickets);
  const phase = statusOf(t) === 'tickets' ? ticketPhase(t, group.timezone, ctx.nowMs) : 'open';
  const freed = phase === 'after' ? (freedRead ?? (await freedSpots(ctx.db, group.id, t))) : 0;
  // Someone who already holds something (a spot, a paid place in line, an I paid waiting) keeps seeing it. Everyone else: closed once the night
  // started or 3 hours before the real start. Zip 64 (late paying and late joining): after Pay by a player on the list can still lock a spot
  // while one is open (the cap of 16); only with every spot taken are tickets closed for them then.
  const holding = !!own && (own.place === 'spot' || own.claim_cents > 0 || (own.place === 'line' && own.credit_cents + own.paid_cents >= own.price_cents));
  const closed = statusOf(t) === 'tickets' && (salesClosed(t, group.timezone, ctx.nowMs) || (!holding && (phase === 'cut' || (phase === 'after' && lockedInCount(tickets) >= MAX_SPOTS))));
  // Zip 70: Drop out closes 3 hours before the start; the late drop rule (the same test the back out runs in its statement, lateDropKeepsSql).
  const dropClosed = statusOf(t) === 'tickets' && dropClosedAt(t, group.timezone, ctx.nowMs);
  // Zip 76 (the 🎾75 audit): a whole-ticket I paid still waiting counts the way players see it (lockedInCount), for the dropper and the count.
  const ownWaiting = !!own && own.place !== 'line' && own.claim_cents > 0 && own.credit_cents + own.paid_cents + own.claim_cents >= own.price_cents;
  const ownSpot = !!own && own.signup_status === 'in' && ((own.place === 'spot' && own.credit_cents + own.paid_cents > 0) || ownWaiting);
  const dropKeeps =
    !dropClosed && statusOf(t) === 'tickets' && t.courts === 2 && !!t.pay_by && ctx.nowMs >= Date.parse(t.pay_by) && ownSpot && lockedInCount(tickets) <= LATE_DROP_FLOOR;
  return {
    // The spots players see: the planned size (Alex's smart plan); every spot is taken only at the cap (16, Zip 63).
    size: smartPlan(locked).size,
    // Zip 74: full once 16 are locked in as everyone sees it (spots and waiting whole-ticket I paids), the count the server's cap uses.
    full: Math.max(locked, lockedInCount(tickets)) >= MAX_SPOTS,
    // The organizer pays the venue, never the group: their own seat is $0 (the organizer found as the site always finds them, saved or by name).
    // Zip 94: the price this player's next tap locks in (shared/earlyBird.ts): early before the deadline, the ticket price after it; a ticket
    // with money on it keeps its own. Without an early bird (or the switch off): exactly as before.
    priceCents: price,
    ...(early ? { early } : {}),
    payBy: statusOf(t) === 'tickets' ? (t.pay_by ?? null) : null,
    // Zip 59: closed for a player who is not locked in: the night has started, 3 hours before the start, or Pay by has passed with no freed spot
    // (a player already on the waitlist, or with an I paid waiting, can still finish what they started).
    ...(closed ? { closed: true as const } : { closed: false as const }),
    started: statusOf(t) === 'tickets' && salesClosed(t, group.timezone, ctx.nowMs),
    ...(dropClosed ? { dropClosed: true as const } : {}),
    ...(dropKeeps ? { dropKeeps: true as const } : {}),
    freed,
    // Zip 63 (Alex, the trust rule): what players see as locked in is every spot AND every I paid for a spot that waits for the organizer, in the
    // order they paid (a spot by when it was taken, an I paid by when it was tapped). Players never see "waiting"; the organizer confirms or
    // undoes it as before. Display only: the spots, the cap, the plan and every money row are counted exactly as before.
    locked: listed
      .filter((k) => k.place === 'spot' || (k.place !== 'line' && k.claim_cents > 0 && ticketOwed(money(k)) === 0))
      .map((k) => ({ k, at: (k.place === 'spot' ? k.place_at : k.claim_at) ?? k.updated_at }))
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) // stable: a tie keeps the tickets' own order (as before)
      .map(({ k }) => ({ name: k.display_name, ...me(k) })),
    // Alex (ship answer 5): names only. Paid or Not paid is for the organizer's screen; a player's own ticket is in `mine`.
    line: listed.filter((k) => k.place === 'line').map((k) => ({ name: k.display_name, ...me(k) })),
    mine: own
      ? {
          place: placeOf(own),
          creditCents: own.credit_cents,
          paidCents: own.paid_cents,
          claimCents: own.claim_cents,
          owedCents: ticketOwed({ ...money(own), priceCents: price }),
          // Zip 167: the quiet "Didn't pay" link on the ticket card, only while this I paid is unanswered and under 5 minutes old (not for
          // "Pays another way", not on a ticket owed after the night).
          ...(await takeBackOf(ctx, own, playerId)),
        }
      : null,
  };
}

/**
 * Zip 167: `{ takeBackUntil }` for a ticket whose I paid can still be taken back. Zip 169: `verifying` for as long as that I paid waits for
 * Alex or a Venmo email ("Verifying payment"; the link only inside its first 5 minutes). Nothing for "Pays another way". The one extra read
 * runs only while an I paid is waiting.
 */
async function takeBackOf(ctx: Ctx, k: { claim_cents: number; claim_at: string | null }, playerId: string): Promise<{ takeBackUntil?: string; verifying?: true }> {
  if (k.claim_cents <= 0 || !k.claim_at || k.claim_at.startsWith(OWED_MARK)) return {};
  const until = takeBackUntil(k.claim_at);
  if (!until) return {};
  const row = await ctx.db.prepare('SELECT pays_another_way AS a FROM players WHERE id = ?').bind(playerId).first<{ a: number | null }>();
  if (Number(row?.a) === 1) return {};
  return { verifying: true, ...(takeBackOpen(until, ctx.nowMs) ? { takeBackUntil: until } : {}) };
}

const placeOf = (k: { place: string }): TicketPlaceView => (k.place === 'spot' || k.place === 'line' ? k.place : 'none');

/**
 * Zip 114: the notice for a player still in the regular game a downgraded tournament became (null for anyone else: off the list, never in that
 * game, or out of it since). `backCents`: what their ticket gave back (the game then took its price from it).
 */
function downgradeNoteOf(t: TournamentRow, backCents: number, playerId: string, tz: string): { key: string; title: string; sub: string } | null {
  if (!t.downgraded) return null;
  let read: { d?: string | null; seat?: string | null; game?: { at?: string; status?: string } | null };
  try {
    read = JSON.parse(t.downgraded) as typeof read;
  } catch {
    return null;
  }
  const mark = readDowngradeMark(read.d);
  // Only while they are still in it and it is still on; the time as the game has it now (it may have been moved since).
  if (!mark || read.seat !== 'confirmed' || !read.game || read.game.status === 'canceled') return null;
  return { key: `down:${t.id}:${playerId}`, ...downgradeNotice(t.name, read.game.at ?? mark.at, tz, backCents, mark.p) };
}

/**
 * Zip 56: what a cancel gave back to this player (the plain Canceled card): the cash that became credit and the credit that went back to the
 * pot, both written by the cancel, and an I paid still waiting for the organizer. One small read, only on a canceled tournament's card.
 */
async function canceledMoneyOf(db: D1Database, tournamentId: string, playerId: string): Promise<{ backCents: number; claimCents: number }> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?1 AND kind = 'kept' AND reason = ?2) +
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?1 AND kind = 'used' AND reason = ?3 AND ended_reason = 'canceled') AS back,
         (SELECT COALESCE(SUM(claim_cents), 0) FROM tournament_tickets WHERE tournament_id = ?4 AND player_id = ?1) AS claim`,
    )
    .bind(playerId, `tour:${tournamentId}:cancel`, `tour:${tournamentId}`, tournamentId)
    .first<{ back: number; claim: number }>()
    .catch(() => null);
  return { backCents: row?.back ?? 0, claimCents: row?.claim ?? 0 };
}

/**
 * Zip 56: a hold that never got a spot comes back as credit once the tournament night is over (10:00 PM on its date, nightOf):
 * every ticket in line or not placed, with credit or confirmed cash on it and no I paid waiting, by the site's own credit rules (credit used goes
 * back to the pot, cash becomes a credit entry). Done by the first screen that reads the tournament after that moment (a player's, the
 * organizer's, or a 5-second check), in one all-or-nothing batch that a second reader finds nothing left to do in. A read with the read-only
 * PIN writes nothing (server/viewOnly.ts), so it waits for the next real reader. Returns the tickets as they are now.
 */
async function returnUnusedHolds(ctx: Ctx, group: GroupRow, t: TournamentRow, tickets: TicketWithName[], upkeep?: Upkeep): Promise<TicketWithName[]> {
  if (statusOf(t) !== 'tickets') return tickets;
  const night = nightOf(t, group.timezone);
  if (!night || ctx.nowMs < night.end) return tickets;
  // Zip 57 (Alex): a standby player who took over on a team during the night played for their hold: it never comes back as credit.
  const onTeam = new Set(t.teams_at ? (await loadDay(ctx.db, t.id)).teams.flatMap((x) => [x.player_a, x.player_b]).filter((x): x is string => !!x) : []);
  // Zip 70: a kept late drop's money stays with the night (it paid for the second court); it never comes back as an unused hold.
  const due = tickets.filter((k) => k.place !== 'spot' && k.claim_cents === 0 && (k.credit_cents > 0 || k.paid_cents > 0) && !onTeam.has(k.player_id) && k.signup_status !== KEPT);
  if (due.length === 0) return tickets;
  if (upkeep) upkeep.tried = true;
  const endIso = new Date(night.end).toISOString();
  const played = t.teams_at
    ? (x: string) => ` AND NOT EXISTS (SELECT 1 FROM tournament_teams tm WHERE tm.tournament_id = ${x}.tournament_id AND (tm.player_a = ${x}.player_id OR tm.player_b = ${x}.player_id))`
    : () => '';
  const when = (x: string) =>
    `(${x}.place <> 'spot' AND NOT ${keptOff(x)} AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ${x}.tournament_id AND tt.status = 'tickets') AND ${sqlText(ctx.nowIso)} >= ${sqlText(endIso)}${played(x)})`;
  try {
    const res = await ctx.db.batch(ticketBackStatements(ctx.db, { groupId: group.id, tournamentId: t.id, playerId: null, why: 'unused', endedReason: 'canceled', nowIso: ctx.nowIso, when }));
    if ((res[2]?.meta?.changes ?? 0) > 0) {
      await audit(ctx.db, group.id, null, 'tournament_holds_returned', { tournament: t.name, count: due.length, amountCents: due.reduce((s, k) => s + k.credit_cents + k.paid_cents, 0) }, ctx.nowIso);
    }
  } catch {
    return tickets;
  }
  return loadTickets(ctx.db, t.id);
}

/** The organizer's view of the open tournament (dashboard `tournament`), else of one canceled lately (its Canceled card), or null. */
export async function adminTournamentFor(
  ctx: Ctx,
  group: GroupRow,
  /** Zip 62: the rows the stamp's batch read (adminTourReads); left out, the view reads them itself as before. */
  pre?: TourPre<ShownRow>,
  /** Zip 62: set when building the view tried one of the two writes a read can make (see Upkeep). */
  upkeep?: Upkeep,
): Promise<AdminTournamentView | null> {
  const shown = pre ? shownFrom(pre.row, group, ctx.nowMs) : await shownTournament(ctx.db, group, ctx.nowMs);
  if (!shown) return null;
  const orgOf = orgLookup(ctx, group, pre);
  const t = await upgradeDatePicked(ctx, group, shown, upkeep);
  // A piece 1 date pick that just opened tickets wrote the organizer's seat and the spots: its tickets are read again (as before, after it).
  const readTickets = pre && t === shown ? pre.tickets : null;
  const allSignups = pre ? pre.signups : await signupRows(ctx.db, t.id, true);
  const rows = allSignups.filter((r) => r.is_active === 1);
  const tickets = ticketsEverOpened(t) ? await returnUnusedHolds(ctx, group, t, readTickets ?? (await loadTickets(ctx.db, t.id)), upkeep) : [];
  const tz = group.timezone;
  // Zip 64: the style rule, and the real times once the date is finalized.
  const ts = await settleStyle(ctx, group, t, tickets, upkeep);
  const decided = styleDecided(ts, ctx.nowMs);
  const nIn = lockedInCount(tickets);
  const real = startSetOf(t) ? realTimes(t) : null;
  const oddNow = decided && isOddSource(ts.format_source);
  // The organizer, as the site always finds them (saved, or by the name in Settings): their seat is the $0 one.
  const orgId = tickets.length ? await orgOf() : group.organizer_player_id;
  // Alex's smart plan: the planned size, the courts and the hours; the organizer's cost follows. Zip 64 part 8: sized from the players signed
  // up before tickets open (nobody has paid yet), then from the larger of those who can make the picked date and those locked in.
  const locked = tickets.filter((k) => k.place === 'spot' && k.signup_status === 'in');
  const listed = rows.filter((r) => r.status === 'in');
  const count = planCount({
    signedUp: listed.length,
    going: t.final_date ? listed.filter((r) => storedDays(r.dates).includes(t.final_date!)).length : listed.length,
    locked: locked.length,
    ticketsOpen: statusOf(t) === 'tickets',
  });
  const plan = smartPlan(count);
  const paidNow = locked.filter((k) => k.player_id !== orgId && k.price_cents > 0).length;
  // Zip 70: the Plan's expected players: the organizer's saved Expect number, else the site's suggestion (the real count above), never fewer
  // than the players locked in, 6 to 16. Before the date is finalized the courts and hours are the table's suggestion for that many (the saved
  // courts once the organizer saved a plan).
  const savedN = savedExpect(shown.expect_saved);
  const suggested = Math.min(EXPECT_MAX, Math.max(EXPECT_MIN, count));
  const expected = expectedPlayers({ saved: savedN, suggested, locked: nIn });
  const sug = suggestedPlan(expected);
  // Zip 57: once the date is finalized the plan line, the cost and the venue card use the courts the organizer chose there (and the real hours).
  const courts = real || savedN !== null ? (t.courts === 1 ? 1 : 2) : sug.courts;
  const planMinutes = real ? real.minutes : sug.minutes;
  const prizes = prizesOfRow(t);
  // Zip 94 (early bird): the price a new lock in pays now, and what the tickets locked in really cost (some early, some not). A tournament with
  // no early bird set: the ticket price and 0, exactly as before.
  const eb = await earlyBirdFlags(ctx, group.id, shown.early_on);
  const nowPrice = priceNow(t, eb.on, ctx.nowMs);
  const paying = tickets.filter((k) => k.signup_status === 'in' && k.player_id !== orgId && k.price_cents > 0 && (k.place === 'spot' || (k.place !== 'line' && k.claim_cents > 0 && k.credit_cents + k.paid_cents + k.claim_cents >= k.price_cents)));
  const adjustCents = lockedAdjustCents(t, paying, nowPrice);
  const early = t.early_cents === null || t.early_cents === undefined ? null : t;
  const paidNowCents = early ? locked.filter((k) => k.player_id !== orgId && k.price_cents > 0).reduce((n, k) => n + k.price_cents, 0) : paidNow * t.ticket_cents;
  // Zip 70: THE money line for the expected players: the card, the Time and Plan boxes and the Plan card. Zip 85: the prizes (and the price
  // check) by the style the expected count really plays, the one shared function Finalize and the boxes call too (shared/tournamentMoney.ts).
  const money = planMoney({
    format: formatOf(ts),
    partner: isPartner(ts),
    closed: salesClosed(t, tz, ctx.nowMs),
    expected,
    courts,
    minutes: planMinutes,
    ticketCents: nowPrice,
    championCents: t.champion_credit_cents,
    secondCents: t.second_credit_cents ?? 0,
    // Zip 87: the box of the style priced (both styles are set on the Prizes sheet).
    prizes,
    adjustCents,
    // Zip 130: the Overachiever award counts with the prizes ($7 on Americano unless Alex changed it).
    ...(shown.over_on ? { overSaved: overSavedOf(t.award_pick) } : {}),
  });
  const prize = money.ticketsCents - money.courtCents - money.youCents;
  // Zip 70: Time and Plan can change until the night starts: the teams are published, or the night window opens (30 minutes before the start).
  const changeOpen =
    statusOf(t) !== 'canceled' &&
    !nightOver(t, tz, ctx.nowMs) &&
    !t.teams_at &&
    !(real && t.final_date && ctx.nowMs >= Math.min(startMsOf(t.final_date, real.start, tz) - LIVE_BEFORE_MS, nightStartMs(t, tz)));
  const shownFormat: TournamentFormat = decided && !salesClosed(t, tz, ctx.nowMs) ? styleAtClose(formatOf(ts), nIn, isPartner(ts)) : formatOf(ts);
  // Zip 123 (the prizes card, drawn only with Alerts cleanup on): the prizes set for the style shown, against EXACTLY the Tickets number the Prizes
  // sheet shows (src/pages/admin/Tournament.tsx PrizesBody): the tickets expected before the night, the tickets paid once sales close (Alex,
  // Dec 5: the card and the sheet say the same kind of number). Only once someone who had paid got money back.
  // Zip 130 (round 2): with the Overachiever award on, its amount is a prize too (the Prizes sheet counts it the same way).
  const prizeCostNow = boxCostCents(shownFormat, prizes[shownFormat]) + (shown.over_on ? overCentsFor(overSavedOf(t.award_pick), shownFormat, isPartner(ts)) : 0);
  const ticketsNow = salesClosed(t, tz, ctx.nowMs) ? paidNowCents : money.ticketsCents;
  // The switch question costs no trip (the sign-in check's switch rows answer it); off, nothing below reads anything.
  const overBefore = statusOf(t) === 'tickets' && prizeCostNow > 0 && prizeCostNow > ticketsNow && (await alertsCleanupOn(ctx, t.group_id));
  const refunded = overBefore ? (pre?.refunded ?? !!(await ctx.db.prepare(refundedSqlFor('?')).bind(t.id).first().catch(() => null))) : false;
  const prizesOverNow = overBefore && prizesOver({ prizeCents: prizeCostNow, ticketsCents: ticketsNow, refunded });
  // Zip 57: the check when tickets close, with the players really locked in (amber): under 6, too tight, or a court no longer needed.
  let closeCheck: AdminTournamentView['closeCheck'] = null;
  if (decided && real && statusOf(t) === 'tickets' && !nightOver(t, tz, ctx.nowMs)) {
    const fit = isPartner(ts) ? partnerPlan(Math.max(6, nIn - (nIn % 2)), courts, real.minutes) : nightPlan(nIn, courts, real.minutes, shownFormat);
    const nums = courtNumbersOf(t);
    if (nIn < 6) closeCheck = { kind: 'few', text: `Only ${nIn} locked in. Cancel or reschedule?` };
    else if (!fit.fits) closeCheck = { kind: 'tight', text: fitWords(fit, real.start, isPartner(ts)).text };
    else if (courts === 2 && nIn <= 7) closeCheck = { kind: 'extra_court', text: `${nIn} locked in: 1 court is enough. Call the venue to cancel court ${nums?.[1] ?? 2}.` };
  }
  const dayRows = statusOf(t) === 'tickets' && t.final_date ? (readTickets && pre?.day ? pre.day : await loadDay(ctx.db, t.id)) : null;
  const pending = statusOf(t) !== 'canceled' && (await votePending(ctx, group, t, tickets, orgOf));
  const voters = rows.filter((r) => r.status === 'in' && (!t.final_date || storedDays(r.dates).includes(t.final_date)));
  const votesSent = !!sourceOf(ts.format_source);
  // Zip 66: the "Not signed up" row (organizer only).
  const notSignedUp = await notSignedUpOf(ctx, group, t, listed, tickets, orgOf, pre);
  const overRows = !!shown.over_on || (ctx.req.headers.get(OVERACHIEVER.header) ?? '').trim().toLowerCase() === 'on';
  // Zip 61: the Americano night's rounds (worked out once: the view and, Zip 130, the Overachiever table read the same games).
  const roundsView = dayRows && decided && shownFormat === 'americano' ? adminRoundsView(ts, allSignups, tickets, dayRows.games, tz, ctx.nowMs) : null;
  return {
    id: t.id,
    name: t.name,
    format: shownFormat,
    // Zip 64: the style can change until the tournament starts (Finalize or Edit); only the night starting (or a cancel) locks it.
    formatLocked: statusOf(t) === 'canceled' || salesClosed(t, tz, ctx.nowMs),
    startSet: !!real,
    styleDecided: decided,
    lockedIn: nIn,
    oddSwitch: oddNow && playsAmericano(nIn) && !isPartner(ts) ? { key: `odd:${t.id}:${ts.format_source}` } : null,
    switchBack: oddNow && !playsAmericano(nIn) && !salesClosed(t, tz, ctx.nowMs) && !isPartner(ts) ? { key: `back:${t.id}:${ts.format_source}:${nIn}` } : null,
    ...(isPartner(t) ? { pickPartner: true as const } : {}),
    // Zip 60: the vote, with the counts (organizer only): while the date is not locked every player on the list, then the players who can make the picked date.
    ...(pending ? { formatPending: true } : {}),
    ...(votesSent ? { formatSource: sourceOf(ts.format_source), votes: tallyVotes(voters.map((r) => r.format_vote)) } : {}),
    ...(notSignedUp ? { notSignedUp } : {}),
    settingsLocked: playersHoldTickets(t, tickets.some((k) => k.player_id !== orgId)),
    payBy:
      statusOf(t) === 'tickets' ? (t.pay_by ?? null) : statusOf(t) === 'date_picked' && t.final_date ? defaultPayBy(t.final_date, NIGHT_START_MINUTES, tz, ctx.nowMs) : null,
    closed: salesClosed(t, tz, ctx.nowMs),
    over: nightOver(t, tz, ctx.nowMs),
    ...(downgradeOpen(t, tz, ctx.nowMs) ? { downgradeOpen: true } : {}),
    tickets: tickets.map(
      (k): AdminTicketView => ({
        playerId: k.player_id,
        name: k.display_name,
        place: placeOf(k),
        placeAt: k.place_at,
        // Zip 94: what this ticket costs at its next tap (an empty early ticket after the deadline: the ticket price); as stored otherwise.
        priceCents: early ? ticketPrice(t, k, !!orgId && k.player_id === orgId, eb.on, ctx.nowMs) : k.price_cents,
        creditCents: k.credit_cents,
        paidCents: k.paid_cents,
        claimCents: k.claim_cents,
        claimAt: k.claim_at,
        out: k.signup_status !== 'in',
        organizer: !!orgId && k.player_id === orgId,
      }),
    ),
    canceledAt: t.canceled_at,
    status: statusOf(t),
    visibility: t.visibility === 'all' ? 'all' : 'me',
    size: plan.size,
    // Zip 70: the spots players see ("6 of 8"), the Plan's expected players and how they were set, and the money line for them.
    spots: smartPlan(locked.length).size,
    expected,
    suggested,
    expectSaved: savedN !== null,
    money,
    timeOpen: !!real && statusOf(t) === 'tickets' && changeOpen,
    planOpen: changeOpen,
    courts,
    minutes: planMinutes,
    start: real ? real.start : sug.start,
    // Zip 64: once the date is finalized the court bill follows the real hours ("Plays"); Zip 57: on the courts chosen there. Zip 70 (dry run
    // fix 5): "if it fills" is the money line for the Plan's expected players, not the plan size.
    cost: { courtCents: money.courtCents, ifFillsCents: -money.youCents, nowCents: money.courtCents - paidNowCents + prize, paidNow, ...(early ? { paidNowCents } : {}) },
    ...(real ? { chosenCourts: courts } : {}),
    closeCheck,
    ...(startNowOpen(ts, shownFormat, tz, ctx.nowMs) ? { startNow: true as const } : {}),
    ...(ts.started_early && nightStartMs(ts, tz) < (ts.final_date ? startMsOf(ts.final_date, realTimes(ts).start, tz) : Infinity) ? { startedEarly: ts.started_early } : {}),
    ...(dayRows ? { day: adminDayView(ts, shownFormat, rows, tickets, dayRows, tz, ctx.nowMs) } : {}),
    // Zip 61: the Americano night (once tickets close on Americano): the rounds, the scores, the Time check, Player left.
    // Zip 106: every sign-up row (the player screens' list), so the fair seats are worked out from the same levels on every screen.
    ...(roundsView ? { rounds: roundsView } : {}),
    // Zip 58: End tournament, once the Final (or the last round) is in.
    ...(() => {
      const end = dayRows && decided ? adminEndView(ts, shownFormat, rows, tickets, dayRows, tz, ctx.nowMs, orgId ?? null, { signups: allSignups, rounds: roundsView ?? undefined }) : null;
      return end ? { end } : {};
    })(),
    ticketCents: t.ticket_cents,
    ...(nowPrice !== t.ticket_cents ? { priceNowCents: nowPrice } : {}),
    // Zip 94: the gear sheet's Early price rows (the switch on, or this phone's private link).
    ...(eb.rows ? { early: { cents: t.early_cents ?? null, until: t.early_until ?? null, locked: earlyLocked(tickets), on: eb.on } } : {}),
    championCreditCents: t.champion_credit_cents,
    secondCreditCents: t.second_credit_cents ?? 0,
    prizes,
    // Zip 130: the Overachiever award's rows (the switch on, or this organizer phone's private link): the saved amount for the Prizes row, and
    // the night's table for the list under the Standings (organizer only), while the night is played (from the rows read above).
    ...(overRows ? { overSaved: overSavedOf(t.award_pick), overRows: true as const, ...(shown.over_on ? { overOn: true as const } : {}) } : {}),
    ...(() => {
      if (!overRows || !dayRows || !decided || statusOf(t) !== 'tickets') return {};
      if (shownFormat === 'doubles' && !t.teams_at) return {};
      const cents = overCentsFor(overSavedOf(t.award_pick), shownFormat, isPartner(ts));
      // Off ($0, or Locked doubles and Pick your partner before an amount is set in Prizes): no list under the Standings, nothing worked out.
      if (cents <= 0) return {};
      const n = overNight(ts, shownFormat, allSignups, tickets, dayRows, tz, ctx.nowMs, roundsView ?? undefined);
      return { overachiever: adminOver(cents, n.table, n.names, orgId ?? null, n.left) };
    })(),
    ...(prizesOverNow ? { prizesOver: { prizeCents: prizeCostNow, ticketsCents: ticketsNow } } : {}),
    offeredDates: storedDays(t.offered_dates),
    finalDate: shownDate(t),
    createdAt: t.created_at,
    signups: rows
      .filter((r) => r.status === 'in')
      .map((r) => ({
        playerId: r.player_id,
        name: r.display_name,
        pickedLevel: r.picked_level,
        level: r.approved_level ?? r.picked_level,
        reviewed: r.approved_level !== null,
        dates: storedDays(r.dates),
        at: r.joined_at,
        // Zip 66: each player's vote, with the counts (the card's Votes row lists the names). A missing vote counts as Either.
        ...(votesSent ? { vote: isFormatVote(r.format_vote) ? r.format_vote : ('either' as const) } : {}),
        // Zip 115: Pick your partner's pick, the pair's name and the organizer's OK (the Pairs button counts them; no new read).
        ...(isPartner(t)
          ? {
              partnerId: r.partner_id ?? null,
              partnerAt: r.partner_at && !r.partner_at.startsWith(TURNED_DOWN) ? r.partner_at : null,
              teamName: r.team_name ?? null,
              pairOk: r.pair_ok ?? null,
            }
          : {}),
      })),
    backedOut: rows
      .filter((r) => r.status !== 'in')
      .sort((a, b) => (b.backed_out_at ?? '').localeCompare(a.backed_out_at ?? ''))
      .map((r) => ({ playerId: r.player_id, name: r.display_name })),
  };
}

/**
 * Zip 66: the organizer's "Not signed up" row. Sign-up step (sign-up open, or rescheduled): the active players who played a game in the last 3
 * months and are not on the list (never the organizer). Tickets open: the players on the list who did NOT pick the date and have not answered
 * the in-or-out alert (no spot, nothing paid in full, no I paid), while they can still lock a spot (before the last 3 hours, a spot open, the
 * night not started); `closeAt` is Pay by, or the 3-hour cutoff once Pay by has passed. Otherwise none (the row hides).
 */
async function notSignedUpOf(
  ctx: Ctx,
  group: GroupRow,
  t: TournamentRow,
  listed: readonly SignupRow[],
  tickets: readonly TicketWithName[],
  orgOf: () => Promise<string | null>,
  pre?: TourPre<ShownRow>,
): Promise<NotSignedUpView | null> {
  const st = statusOf(t);
  const on = new Set(listed.map((r) => r.player_id));
  if (st === 'signup' || st === 'rescheduled') {
    const read = recentPlayersRead(group.id);
    const recent =
      pre?.recent ??
      (
        await ctx.db
          .prepare(read.sql)
          .bind(...read.values)
          .all<{ id: string; display_name: string; level?: number | null }>()
      ).results;
    const org = await orgOf();
    return { mode: 'recent', players: recent.filter((p) => p.id !== org && !on.has(p.id)).map((p) => ({ playerId: p.id, name: p.display_name, level: levelOrNull(p.level) })), closeAt: null };
  }
  // The same fullness the player's card uses (spots taken: lockedCount), so the row and the player's alert agree.
  if (st !== 'tickets' || !t.final_date || salesClosed(t, group.timezone, ctx.nowMs) || Math.max(lockedCount(tickets), lockedInCount(tickets)) >= MAX_SPOTS) return null;
  const phase = ticketPhase(t, group.timezone, ctx.nowMs);
  if (phase === 'cut') return null;
  const byId = new Map(tickets.map((k) => [k.player_id, k]));
  const org = await orgOf();
  // Answered, by the player's own card rules (shared/tournamentNudge.ts ticketStateOf): a spot, paid in full, a standby place with money or an I
  // paid on it, or an I paid for the whole ticket. A partial I paid still owes, so the alert still asks them (and so does this row).
  const answered = (k: TicketWithName | undefined) => {
    if (!k) return false;
    const money = { priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents };
    if (k.place === 'spot' || k.credit_cents + k.paid_cents >= k.price_cents) return true;
    if (k.place === 'line') return k.claim_cents > 0;
    return k.claim_cents > 0 && ticketOwed(money) === 0;
  };
  const players = listed
    .filter((r) => r.player_id !== org && !storedDays(r.dates).includes(t.final_date!) && !answered(byId.get(r.player_id)))
      .map((r) => ({ playerId: r.player_id, name: r.display_name, level: levelOrNull(r.ns_level) }));
  const closeAt = phase === 'open' && t.pay_by ? t.pay_by : new Date(salesCutoffMs(startMsOf(t.final_date, realTimes(t).start, group.timezone))).toISOString();
  return { mode: 'missed', players, closeAt };
}

/**
 * The "did anything change?" part for a player's screen: only while the tournament is visible to them (so an Only me tournament changes
 * nothing a player's phone can see, not even its fingerprint). Null: nothing to add (the stamp is then exactly main's).
 */
export async function playerTournamentStamp(
  ctx: Ctx,
  group: GroupRow,
  playerId: string | null,
  pre?: TourPre<ActiveRow>,
): Promise<{ part: string | null; view?: PlayerTournamentView | null }> {
  // Absent while there is nothing this player may see (switch off, none open, Only me for someone else): the stamp is then main's.
  // Zip 62: the view comes back too (only when it was built without an error and without trying a write), so GET /api/group sends it
  // instead of building it again.
  try {
    const upkeep: Upkeep = { tried: false };
    const view = await playerTournamentFor(ctx, group, playerId, false, pre, upkeep);
    return { part: view ? `tour:${JSON.stringify(view)}` : null, ...(upkeep.tried ? {} : { view }) };
  } catch {
    return { part: null };
  }
}

/** The organizer's "did anything change?" part, only while the switch is on (null: the stamp is exactly main's). */
export async function adminTournamentStamp(ctx: Ctx, group: GroupRow, pre?: TourPre<ShownRow>): Promise<{ part: string | null; view?: AdminTournamentView | null }> {
  // (The stamp's batch reads `pre` only after this same switch question said on, so it is not asked twice.)
  if (!pre && !(await tournamentsFlags(ctx, group.id)).on) return { part: null };
  // Zip 62: the view comes back too (only when it was built without an error and without trying a write), so the dashboard sends it instead
  // of building it again.
  try {
    const upkeep: Upkeep = { tried: false };
    const view = await adminTournamentFor(ctx, group, pre, upkeep);
    return { part: `tour:${view ? JSON.stringify(view) : 'none'}`, ...(upkeep.tried ? {} : { view }) };
  } catch {
    return { part: 'tour:none' };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's taps
// ---------------------------------------------------------------------------------------------------------------------

/** Organizer routes: the organizer's sign-in, and the switch on for this phone (off: refused, nothing read or written). */
export async function organizerOn(ctx: Ctx): Promise<GroupRow> {
  const group = await requireAdmin(ctx);
  // Zip 183: a tap on a Pickup tourney (server/quick.ts asked its own switch); the Tournaments switch is not its business.
  if (ctx.quick) return group;
  if (!(await tournamentsFlags(ctx, group.id)).on) throw new HttpError(403, 'tournaments_off', 'Tournaments are switched off.');
  return group;
}

export async function openById(ctx: Ctx, group: GroupRow): Promise<TournamentRow> {
  const id = v.id(ctx.params.id, 'tournament');
  // Zip 183: the Pickup tourney this tap is about (already read, on its own tables).
  if (ctx.quick) return ctx.quick.t;
  const t = await activeTournament(ctx.db, group.id);
  if (!t || t.id !== id) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  return t;
}

/** Only an open tournament is ever changed: a save racing a Cancel changes nothing and says "look again". */
export const OPEN_GUARD = `AND status IN ${OPEN}`;
/** Zip 56: the date step (pick a date, take it back) is open before tickets open, and again after a Reschedule. */
const DATE_GUARD = "AND status IN ('signup', 'date_picked', 'rescheduled')";
export const changedOrLookAgain = (res: { meta?: { changes?: number } }) => {
  if ((res.meta?.changes ?? 0) === 0) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
};

const bad = (code: string, message: string): never => {
  throw new HttpError(400, code, message);
};

function wholeCents(v: unknown, field: string, label: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_PRICE_CENTS) bad(`invalid_${field}`, `${label} must be between $0 and $${MAX_PRICE_CENTS / 100}.`);
  return v as number;
}

/** A Pay by time from the organizer: an exact moment from now on, no later than 3 hours before the start of the tournament night. */
export function readPayByTime(raw: unknown, nowMs: number, startMs: number): string {
  const iso = v.isoTime(raw, 'payBy');
  if (!iso) throw new HttpError(400, 'invalid_pay_by', 'Pick a Pay by time.');
  const ms = Date.parse(iso);
  if (ms <= nowMs) throw new HttpError(400, 'invalid_pay_by', 'Pick a Pay by time that has not passed.');
  if (ms > salesCutoffMs(startMs)) throw new HttpError(400, 'invalid_pay_by', 'Pick a Pay by time at least 3 hours before the tournament starts.');
  return iso;
}

interface Settings {
  name: string;
  dates: string[];
  ticketCents: number;
  creditCents: number;
  secondCreditCents: number;
  /** Zip 60: a format, or "Let players vote". Left out by an older screen: Create starts on the vote; Edit keeps what the tournament has. */
  format: FormatChoice;
  visibility: Visibility;
}

/**
 * The Create (and Edit) screen's fields, checked. `keep`: dates already offered, which may stay even once they are in the past. Alex (after
 * testing piece 1): no players expected and no court plan any more; the smart plan follows the players locked in (shared/tournament.ts), and a
 * size or plan sent by an older screen is ignored.
 */
function readSettings(body: Record<string, unknown>, group: GroupRow, nowMs: number, keep: readonly string[] = []): Settings {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) bad('invalid_name', 'Type a name.');
  if (Array.from(name).length > NAME_MAX) bad('invalid_name', `Keep the name to ${NAME_MAX} letters.`);
  v.text(name, 'name', { max: NAME_MAX * 2 }); // control and hidden characters refused
  const dates = cleanDays(body.dates);
  if (!dates || dates.length === 0) bad('invalid_dates', 'Pick at least one date.');
  if (dates!.length > MAX_DATES) bad('invalid_dates', `Pick at most ${MAX_DATES} dates.`);
  const today = todayKey(nowMs, group.timezone);
  if (dates!.some((d) => d < today && !keep.includes(d))) bad('invalid_dates', 'Pick dates from today on.');
  return {
    name,
    dates: dates!,
    ticketCents: wholeCents(body.ticketCents, 'ticket', 'The ticket price'),
    creditCents: wholeCents(body.creditCents, 'credit', 'The credit'),
    // Americano's 2nd place credit (left out, e.g. by Doubles: $0, nothing to pay).
    secondCreditCents: body.secondCreditCents === undefined ? 0 : wholeCents(body.secondCreditCents, 'second_credit', 'The 2nd place credit'),
    format: body.format === undefined ? DEFAULT_FORMAT_CHOICE : v.oneOf(body.format, 'format', FORMAT_CHOICES),
    visibility: v.oneOf(body.visibility, 'visibility', ['me', 'all'] as const),
  };
}

const tablesMissing = (err: unknown) => err instanceof Error && /no such table/i.test(err.message);
const notReady = () => new HttpError(409, 'tournaments_not_ready', 'Tournaments are not set up on this site yet.');

/** POST /api/admin/tournament: Create tournament ("Open sign-up"). One open tournament at a time. */
export async function createTournament(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const s = readSettings(body, group, ctx.nowMs);
  // Zip 117: Create's Early price and Early until (server/earlyBird.ts readCreateEarly; left out: none, exactly as before).
  const early = await readCreateEarly(ctx, group.id, body, s.ticketCents, s.dates, group.timezone);
  if (await activeTournament(ctx.db, group.id)) throw new HttpError(409, 'tournament_open', 'A tournament is already open.');
  if (await canceledClaimWaiting(ctx.db, group.id)) throw new HttpError(409, 'claim_waiting', 'Answer the I paid waiting on the canceled tournament first.');
  const id = newId();
  try {
    await ctx.db
      .prepare(
        `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, final_date,
           status, visibility, created_at, updated_at, shown_at, format, second_credit_cents, format_source${s.format === 'partner' ? ', pick_partner' : ''}${early ? ', early_cents, early_until' : ''})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'signup', ?, ?, ?, ?, ?, ?, ?${s.format === 'partner' ? ', 1' : ''}${early ? ', ?, ?' : ''})`,
      )
      // The size and plan columns are NOT NULL; no screen asks for them now: they hold harmless defaults (the 12-spot cap and the whole night).
      // Zip 115: Pick your partner is stored as Locked doubles with pick_partner = 1 (the column is only written for it, so a database before
      // migration 0031 still takes every other style).
      .bind(id, group.id, s.name, STORED_PLAN.size, STORED_PLAN.courts, STORED_PLAN.minutes, STORED_PLAN.start, s.ticketCents, s.creditCents, JSON.stringify(s.dates), s.visibility, ctx.nowIso, ctx.nowIso, s.visibility === 'all' ? ctx.nowIso : null, s.format === 'vote' ? DEFAULT_FORMAT : s.format === 'partner' ? 'doubles' : s.format, s.secondCreditCents, s.format === 'vote' ? 'vote' : null, ...(early ? [early.cents, early.until] : []))
      .run();
  } catch (err) {
    if (tablesMissing(err)) throw notReady();
    // The one-open index: another Create landed first.
    if (err instanceof Error && /unique/i.test(err.message)) throw new HttpError(409, 'tournament_open', 'A tournament is already open.');
    throw err;
  }
  // Zip 117: the early price rides the same History entry's details (its line reads as before: "Alex opened sign-up for ...").
  await audit(ctx.db, group.id, null, 'tournament_created', { tournament: s.name, visibility: s.visibility, format: s.format, ...(early ? { priceCents: s.ticketCents, earlyCents: early.cents, earlyUntil: early.until } : {}) }, ctx.nowIso);
  return { ok: true, id };
}

/**
 * PUT /api/admin/tournament/:id: Edit the tournament's settings. A date taken off the offer comes off every player's picks too; the picked
 * date cannot be taken off (pick another one first).
 */
export async function updateTournament(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const offered = storedDays(t.offered_dates);
  const s = readSettings(body, group, ctx.nowMs, offered);
  // A save that leaves the format or the 2nd place credit out keeps what the tournament has (only Create starts them at their defaults).
  if (body.secondCreditCents === undefined) s.secondCreditCents = t.second_credit_cents ?? 0;
  // Once players may hold tickets (tickets open on Everyone, Zip 56), also after a Reschedule: the format, the price and Everyone stay (players
  // have paid that price, and a player who holds a ticket must always see it). On Only me nobody else can hold one: every setting stays free.
  const org = await organizerIdOf(ctx.db, group);
  const held = playersHoldTickets(t, await playerTicketExists(ctx.db, t.id, org));
  // Zip 60: the format choice (a format, or "Let players vote"). The vote can be switched on only while no date is locked; a format picked by hand
  // after the vote was open is the organizer's ('admin'): its date alert then says only the format.
  const wasSource = t.format_source ?? null;
  let nextFormat = formatOf(t);
  let nextSource: string | null = wasSource;
  // Zip 115: Pick your partner on or off (stored as Locked doubles plus the flag). It can change only before tickets open (players pick their
  // partners at sign up; once tickets are open the pairs are what players paid for).
  const wasPartner = isPartner(t);
  const nextPartner = body.format === undefined ? wasPartner : s.format === 'partner';
  if (nextPartner !== wasPartner && (ticketsEverOpened(t) || held)) throw new HttpError(409, 'format_locked', 'Tickets are open. The style stays.');
  if (s.format === 'partner') {
    s.format = 'doubles';
    nextSource = null;
    nextFormat = 'doubles';
  } else if (body.format !== undefined) {
    if (s.format === 'vote') {
      if (!isVoteSource(wasSource)) {
        if (t.final_date) {
          // Zip 64: "Auto" after the date is finalized: the vote's winner for that date again (the vote itself closed with the date).
          const tally = await voteTally(ctx, t, t.final_date);
          const d = decideFormat(tally.counts, await previousFormat(ctx.db, t));
          nextFormat = d.format;
          nextSource = d.rule === 'majority' ? 'vote' : 'tie';
        } else nextSource = 'vote';
      }
    } else if (isVoteSource(wasSource)) {
      // A hand pick while the vote is still open, or a different format. Saving the format as it already stands (the form after a Reschedule that
      // players hold tickets on, or after the vote decided it) changes nothing and keeps the vote as the source.
      if (s.format !== nextFormat || (!t.final_date && !held)) {
        nextFormat = s.format;
        nextSource = 'admin';
      }
    } else if (s.format !== nextFormat) {
      nextFormat = s.format;
    }
  }
  // Zip 64 (Alex): the style can change at any time before the tournament starts, tickets or not. Once tickets have closed, Locked doubles needs
  // an even number locked in; switching back to it from an odd switch says so to players ("back to Locked doubles").
  if (nextFormat !== formatOf(t) || nextSource !== wasSource || nextPartner !== wasPartner) {
    if (salesClosed(t, group.timezone, ctx.nowMs)) throw new HttpError(409, 'format_locked', 'The tournament has started. The style stays.');
    if (styleDecided(t, ctx.nowMs) && nextFormat !== formatOf(t)) {
      const n = lockedInCount(await loadTickets(ctx.db, t.id));
      if (nextFormat === 'doubles' && playsAmericano(n)) throw new HttpError(409, 'odd_count', doublesRefusal(n));
      nextSource = nextFormat === 'doubles' && isOddSource(wasSource) ? `back:${ctx.nowIso}` : 'admin';
    }
  }
  // Zip 94: the ticket price stays above the early price (clear the early price first to go lower).
  if (t.early_cents !== null && t.early_cents !== undefined && s.ticketCents <= t.early_cents) {
    throw new HttpError(409, 'early_not_lower', `The ticket price must stay above the early price (${formatPrice(t.early_cents)}).`);
  }
  if (held) {
    if (s.ticketCents !== t.ticket_cents) throw new HttpError(409, 'ticket_locked', `Tickets have been sold. The price stays ${formatPrice(t.ticket_cents)}.`);
    if (s.visibility !== 'all') throw new HttpError(409, 'visibility_locked', 'Players have tickets. It stays on Everyone.');
  }
  if (t.final_date && dateFixed(t) && !s.dates.includes(t.final_date)) {
    throw new HttpError(409, 'final_date_kept', 'That date is the one you picked. Pick another date first.');
  }
  // Zip 87 (picture 9): both styles' prize boxes. The Prizes sheet and the Edit page send them; an older screen sends only the credit amounts,
  // which go into the box of the style it showed once boxes were saved (before that, the columns alone, exactly as before). The columns keep the
  // planned style's box (what older code reads).
  const sent = body.prizes === undefined ? null : readPrizes(body.prizes);
  if (body.prizes !== undefined && !sent) bad('invalid_prizes', 'Type whole dollars for each prize ($0 to skip it).');
  const had = prizesOfRow(t);
  const voting = isVoteSource(nextSource) && !t.final_date;
  const boxes =
    sent ??
    (had.saved
      ? nextFormat === 'americano' || voting
        ? { doubles: voting ? { first: s.creditCents, second: had.doubles.second } : had.doubles, americano: { first: s.creditCents, second: s.secondCreditCents } }
        : { doubles: { first: s.creditCents, second: had.doubles.second }, americano: had.americano }
      : null);
  if (boxes) {
    const planned = nextFormat === 'americano' || voting ? boxes.americano : boxes.doubles;
    s.creditCents = columnsOf(planned).championCents;
    s.secondCreditCents = voting ? boxes.americano.second : columnsOf(planned).secondCents;
  }
  const awardPick = boxes ? withPrizes(t.award_pick, boxes) : (t.award_pick ?? null);
  // For History only: how many players on the list (shown on the level list) lose a date they had picked. The trim itself runs on the rows as
  // they are when the save lands (below), so a player's own edit that lands in between is never overwritten.
  const offer = JSON.stringify(s.dates);
  const trimmed = (await signupRows(ctx.db, t.id)).filter((r) => r.status === 'in' && r.is_active === 1 && storedDays(r.dates).some((d) => !s.dates.includes(d))).length;
  const [res] = await ctx.db.batch([
    // Also guarded on the picked date still being in the new offer: a date pick that lands between the read above and this save is never left
    // outside the offered dates ("look again" instead).
    ctx.db
      .prepare(
        `UPDATE tournaments SET name = ?, ticket_cents = ?, champion_credit_cents = ?, offered_dates = ?,
           visibility = ?, shown_at = CASE WHEN ? = 'all' THEN COALESCE(shown_at, ?) ELSE shown_at END, updated_at = ?, format = ?, second_credit_cents = ?, format_source = ?,
           award_pick = ?${nextPartner !== wasPartner ? `, pick_partner = ${nextPartner ? 1 : 'NULL'}` : ''}
         WHERE id = ? AND group_id = ? ${OPEN_GUARD} AND (final_date IS NULL OR final_date IN (SELECT value FROM json_each(?)))
           AND format_source IS ? AND award_pick IS ?
           AND (NOT ${playersHoldTicketsSql(org)} OR (ticket_cents = ? AND ? = 'all'))
           AND (early_cents IS NULL OR early_cents < ${Number(s.ticketCents) | 0})`,
      )
      .bind(s.name, s.ticketCents, s.creditCents, offer, s.visibility, s.visibility, ctx.nowIso, ctx.nowIso, nextFormat, s.secondCreditCents, nextSource, awardPick, t.id, group.id, offer, wasSource, t.award_pick ?? null, s.ticketCents, s.visibility),
    // Every player's dates lose only the days taken off the offer, read from the row as it is now, and only when the save above landed (the
    // tournament holds exactly the new offer and is still open).
    ctx.db
      .prepare(
        `UPDATE tournament_signups SET
           dates = (SELECT json_group_array(value) FROM (SELECT j.value AS value FROM json_each(tournament_signups.dates) j WHERE j.value IN (SELECT value FROM json_each(?1)) ORDER BY j.value)),
           updated_at = ?2
         WHERE tournament_id = ?3
           AND EXISTS (SELECT 1 FROM json_each(tournament_signups.dates) j WHERE j.value NOT IN (SELECT value FROM json_each(?1)))
           AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?3 AND offered_dates = ?1 ${OPEN_GUARD})`,
      )
      .bind(offer, ctx.nowIso, t.id),
  ]);
  changedOrLookAgain(res);
  await audit(ctx.db, group.id, null, 'tournament_edited', { tournament: s.name, ...(trimmed ? { trimmed } : {}) }, ctx.nowIso);
  if (nextPartner !== wasPartner) await audit(ctx.db, group.id, null, 'tournament_format', { tournament: s.name, format: nextPartner ? 'partner' : nextFormat, how: 'admin' }, ctx.nowIso);
  else if (nextFormat !== formatOf(t) || nextSource !== wasSource) {
    await audit(ctx.db, group.id, null, 'tournament_format', { tournament: s.name, format: nextFormat, how: nextSource === 'vote' ? (t.final_date ? 'vote' : 'vote_open') : nextSource === 'tie' ? 'tie' : 'admin' }, ctx.nowIso);
  }
  if (s.visibility !== (t.visibility === 'all' ? 'all' : 'me')) await audit(ctx.db, group.id, null, s.visibility === 'all' ? 'tournament_shown' : 'tournament_hidden', { tournament: s.name }, ctx.nowIso);
  return { ok: true };
}

/** PUT /api/admin/tournament/:id/visibility { visibility }: Only me or Everyone (also the player page's "Show to everyone"). */
export async function setTournamentVisibility(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const visibility = v.oneOf(body.visibility, 'visibility', ['me', 'all'] as const);
  // Zip 56: once tickets have been open on Everyone, players may hold tickets: it stays on Everyone (a player must always see a ticket they hold).
  // Tickets open on Only me (the date picked on the organizer's private test): Everyone is one tap, and Only me stays free until then.
  const org = await organizerIdOf(ctx.db, group);
  if (visibility === 'me' && playersHoldTickets(t, await playerTicketExists(ctx.db, t.id, org))) throw new HttpError(409, 'visibility_locked', 'Players have tickets. It stays on Everyone.');
  changedOrLookAgain(
    await ctx.db
      .prepare(`UPDATE tournaments SET visibility = ?, shown_at = CASE WHEN ? = 'all' THEN COALESCE(shown_at, ?) ELSE shown_at END, updated_at = ? WHERE id = ? ${OPEN_GUARD} AND (? = 'all' OR NOT ${playersHoldTicketsSql(org)})`)
      .bind(visibility, visibility, ctx.nowIso, ctx.nowIso, t.id, visibility)
      .run(),
  );
  if (visibility !== (t.visibility === 'all' ? 'all' : 'me')) await audit(ctx.db, group.id, null, visibility === 'all' ? 'tournament_shown' : 'tournament_hidden', { tournament: t.name }, ctx.nowIso);
  return { ok: true, visibility };
}

/**
 * Zip 64: POST /api/admin/tournament/:id/switch-back: "Switch back to Locked doubles?" > Switch. Only after an odd switch (the vote's winner or
 * the organizer's pick was Locked doubles), with an even number locked in, before the night starts. Guarded on the style as read: a second tap
 * changes nothing. Players see "Tournament style is back to Locked doubles."
 */
export async function switchBackStyle(ctx: Ctx) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  if (!isOddSource(t.format_source) || formatOf(t) !== 'americano') return { ok: true, changed: false };
  if (salesClosed(t, group.timezone, ctx.nowMs)) throw new HttpError(409, 'format_locked', 'The tournament has started. The style stays.');
  // Zip 61: a score is in for the Americano night (results open 15 minutes before the start): the rounds have started, the style stays.
  if (await americanoStarted(ctx.db, t.id)) throw new HttpError(409, 'format_locked', 'The rounds have started. The style stays Americano.');
  const n = lockedInCount(await loadTickets(ctx.db, t.id));
  if (playsAmericano(n)) throw new HttpError(409, 'odd_count', doublesRefusal(n));
  changedOrLookAgain(
    await ctx.db
      .prepare(`UPDATE tournaments SET format = 'doubles', format_source = ?, updated_at = ? WHERE id = ? AND format = 'americano' AND format_source = ? ${OPEN_GUARD} AND ${lockedInSql('tournaments.id')} % 2 = 0 AND ${lockedInSql('tournaments.id')} NOT IN (${AMERICANO_EVEN.join(', ')})`)
      .bind(`back:${ctx.nowIso}`, ctx.nowIso, t.id, t.format_source)
      .run(),
  );
  await audit(ctx.db, group.id, null, 'tournament_format', { tournament: t.name, format: 'doubles', how: 'back', lockedIn: n }, ctx.nowIso);
  return { ok: true, changed: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 70 (🎾70.time): move the start or the end after Finalize, and the Plan (expected players and courts)
// ---------------------------------------------------------------------------------------------------------------------

/** Zip 70: a stored time move ('tournament_time:<id>' detail): where the times were before the first move players were told about, and now. */
export interface TimeMove {
  from: { start: number; minutes: number };
  to: { start: number; minutes: number };
}
export function readTimeMove(detail: string | null | undefined): TimeMove | null {
  if (typeof detail !== 'string') return null;
  try {
    const j = JSON.parse(detail) as { fs?: unknown; fm?: unknown; ts?: unknown; tm?: unknown };
    const ok = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 1440;
    if (!ok(j.fs) || !ok(j.fm) || !ok(j.ts) || !ok(j.tm)) return null;
    return { from: { start: j.fs, minutes: j.fm }, to: { start: j.ts, minutes: j.tm } };
  } catch {
    return null;
  }
}

/** Zip 70: the start, the end, or both can move until the teams are published or the night window opens (30 minutes before the start). */
function changeClosed(t: TournamentRow, tz: string, nowMs: number): string | null {
  if (t.teams_at) return 'The teams are published. The time and the plan stay.';
  if (nightOver(t, tz, nowMs)) return 'The tournament night is over.';
  if (t.final_date && startSetOf(t) && nowMs >= Math.min(startMsOf(t.final_date, realTimes(t).start, tz) - LIVE_BEFORE_MS, nightStartMs(t, tz)))
    return 'The night has started. The time and the plan stay.';
  return null;
}
/** SQL: no game of the night has been written (Locked doubles publishes them; Americano writes them at the night's first save). */
const NO_GAMES_SQL = 'NOT EXISTS (SELECT 1 FROM tournament_games g WHERE g.tournament_id = tournaments.id) AND teams_at IS NULL';

/**
 * PUT /api/admin/tournament/:id/time { start, minutes }: the Time box on the organizer's card (pictures 1 and 2). After Finalize the start and the end
 * can move until the night starts. Everything that reads the real times follows by itself (the plan and fit line, the Time check, the 3 hour
 * cutoff, the night on Home, the court cost, the venue card); Pay by does not move. Players on the list get one dismissible card per change
 * ("The Cold Open now ends at 9:30 PM (was 10 PM)."), kept as one task_log row: "was" is the time before the first move they were told about.
 */
export async function moveTournamentTime(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const tz = group.timezone;
  if (statusOf(t) !== 'tickets' || !t.final_date || !startSetOf(t)) throw new HttpError(409, 'not_finalized', 'Finalize the date first.');
  const was = realTimes(t);
  const ok = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi && x % 5 === 0;
  if (!ok(body.start, 6 * 60, 23 * 60) || !ok(body.minutes, 60, 360) || (body.start as number) + (body.minutes as number) > 24 * 60) {
    bad('invalid_plays', 'Pick a start and an end on the same night, 1 to 6 hours apart.');
  }
  const next = { start: body.start as number, minutes: body.minutes as number };
  if (next.start === was.start && next.minutes === was.minutes) return { ok: true, changed: false, ...next };
  // Zip 81: a moved start or end must sit inside the venue hours of the night's date (only while Booking hours is on).
  await enforceTournamentHours(ctx, group, t.final_date, () => next);
  const closed = changeClosed(t, tz, ctx.nowMs);
  if (closed) throw new HttpError(409, 'time_locked', closed);
  const newStart = startMsOf(t.final_date, next.start, tz);
  if (ctx.nowMs >= newStart - LIVE_BEFORE_MS) bad('too_soon', 'That start is too soon. Pick a later one.');
  // Zip 70 (review): a move that would close tickets and Drop out at once (its 3 hour cutoff already passed) is refused while they are still open.
  if (ctx.nowMs >= salesCutoffMs(newStart) && ctx.nowMs < salesCutoffMs(startMsOf(t.final_date, was.start, tz))) {
    bad('too_soon', 'That start would close tickets and Drop out right now. Pick a later one.');
  }
  // Pay by never moves by itself: a start that would close tickets (3 hours before it) before Pay by asks for Pay by first.
  if (t.pay_by && Date.parse(t.pay_by) > ctx.nowMs && Date.parse(t.pay_by) > salesCutoffMs(newStart)) {
    throw new HttpError(409, 'pay_by_late', `Pay by is ${payByLabel(t.pay_by, tz, t.final_date)}, less than 3 hours before that start. Move Pay by first.`);
  }
  // "was" stays the time players were first told (the record's own "from"), so a second move still says the time they knew.
  const prior = readTimeMove(
    (await ctx.db
      .prepare("SELECT detail FROM task_log WHERE session_id IS NULL AND task = ? AND kind IN ('mark', 'sent') AND kind = 'mark' LIMIT 1")
      .bind(TIME_TASK + t.id)
      .first<{ detail: string | null }>()
      .catch(() => null))?.detail,
  );
  const from = prior ? prior.from : was;
  const same = from.start === next.start && from.minutes === next.minutes;
  const landed = `EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND start_minutes = ${next.start} AND minutes = ${next.minutes} AND updated_at = ?)`;
  const res = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE tournaments SET start_minutes = ?, minutes = ?, updated_at = ? WHERE id = ? AND status = 'tickets' AND final_date = ? AND start_minutes = ? AND minutes = ?
           AND ${NO_GAMES_SQL}`,
      )
      .bind(next.start, next.minutes, ctx.nowIso, t.id, t.final_date, was.start, was.minutes),
    ctx.db.prepare(`DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' AND ${landed}`).bind(group.id, TIME_TASK + t.id, t.id, ctx.nowIso),
    // Back to the time players were told first: no card (nothing changed for them).
    ...(same
      ? []
      : [
          ctx.db
            .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?, ?, NULL, ?, 'mark', ?, ? WHERE ${landed}`)
            .bind(newId(), group.id, TIME_TASK + t.id, JSON.stringify({ fs: from.start, fm: from.minutes, ts: next.start, tm: next.minutes }), ctx.nowIso, t.id, ctx.nowIso),
        ]),
  ]);
  changedOrLookAgain(res[0]);
  await audit(ctx.db, group.id, null, 'tournament_time', { tournament: t.name, from: planRange(was.start, was.minutes), to: planRange(next.start, next.minutes) }, ctx.nowIso);
  return { ok: true, changed: true, ...next };
}

/**
 * PUT /api/admin/tournament/:id/plan { expected, courts }: the Plan box (picture 7). Expect (6 to 16, never fewer than the players locked in) is
 * kept as one task_log row; the courts are the night's real courts (the tournament's existing courts field). The site keeps suggesting the number
 * on its own until a number is saved. Until the night starts (the same moment as the Time box).
 */
export async function saveTournamentPlan(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const n = body.expected;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < EXPECT_MIN || n > EXPECT_MAX) bad('invalid_expected', `Pick ${EXPECT_MIN} to ${EXPECT_MAX} players.`);
  if (body.courts !== 1 && body.courts !== 2) bad('invalid_courts', 'Pick 1 or 2 courts.');
  const courts = body.courts as 1 | 2;
  const closed = changeClosed(t, group.timezone, ctx.nowMs);
  if (closed) throw new HttpError(409, 'plan_locked', closed);
  const locked = ticketsEverOpened(t) ? lockedInCount(await loadTickets(ctx.db, t.id)) : 0;
  if ((n as number) < locked) throw new HttpError(409, 'expect_below_locked', `${locked} are locked in. Expect at least ${locked}.`);
  // The same numbers saved again (a double tap): nothing to write.
  const had = savedExpect(
    (await ctx.db
      .prepare("SELECT detail FROM task_log WHERE session_id IS NULL AND task = ? AND kind IN ('mark', 'sent') AND kind = 'mark' LIMIT 1")
      .bind(EXPECT_TASK + t.id)
      .first<{ detail: string | null }>()
      .catch(() => null))?.detail,
  );
  if (had === n && t.courts === courts) return { ok: true, expected: n, courts, changed: false };
  const landed = `EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND courts = ${courts} AND updated_at = ?)`;
  const res = await ctx.db.batch([
    ctx.db.prepare(`UPDATE tournaments SET courts = ?, updated_at = ? WHERE id = ? ${OPEN_GUARD} AND ${NO_GAMES_SQL}`).bind(courts, ctx.nowIso, t.id),
    ctx.db.prepare(`DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' AND ${landed}`).bind(group.id, EXPECT_TASK + t.id, t.id, ctx.nowIso),
    ctx.db
      .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?, ?, NULL, ?, 'mark', ?, ? WHERE ${landed}`)
      .bind(newId(), group.id, EXPECT_TASK + t.id, String(n), ctx.nowIso, t.id, ctx.nowIso),
    // Zip 70 (review): 1 court now: there is no second court to lose, so kept late drops get their credit back.
    ...(statusOf(t) === 'tickets' ? releaseKeptStatements(ctx.db, group.id, t.id, ctx.nowIso) : []),
  ]);
  changedOrLookAgain(res[0]);
  await audit(ctx.db, group.id, null, 'tournament_plan', { tournament: t.name, expected: n, courts }, ctx.nowIso);
  return { ok: true, expected: n, courts };
}

/** PUT /api/admin/tournament/:id/level { playerId, level }: the organizer's level for one player (kept in the level history too). */
export async function setTournamentLevel(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const playerId = v.id(body.playerId, 'playerId');
  // Zip 127: one of the five; a level from the old list (a page open from before) is saved snapped to the nearest of the five.
  const picked = levelPick(body.level);
  if (picked === null) bad('invalid_level', 'Pick a level.');
  const level = picked as number;
  const row = await ctx.db
    .prepare("SELECT s.id, p.display_name FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? AND s.player_id = ? AND s.status = 'in'")
    .bind(t.id, playerId)
    .first<{ id: string; display_name: string }>();
  if (!row) throw new HttpError(409, 'not_signed_up', 'They are not on the list any more.');
  // Zip 106: an Americano night that has started keeps its partners: its rows are written (as the screens show them now) before the new level.
  await freezeAmericanoNight(ctx, t, group.timezone);
  const [res] = await ctx.db.batch([
    ctx.db.prepare(`UPDATE tournaments SET updated_at = ? WHERE id = ? ${OPEN_GUARD}`).bind(ctx.nowIso, t.id),
    ctx.db
      .prepare(`UPDATE tournament_signups SET approved_level = ?, updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM tournaments WHERE id = ? ${OPEN_GUARD})`)
      .bind(level, ctx.nowIso, row.id, t.id),
    ctx.db
      .prepare(
        `INSERT INTO tournament_level_history (id, tournament_id, player_id, level, set_by, created_at)
         SELECT ?, ?, ?, ?, 'organizer', ? WHERE EXISTS (SELECT 1 FROM tournaments WHERE id = ? ${OPEN_GUARD})`,
      )
      .bind(newId(), t.id, playerId, level, ctx.nowIso, t.id),
  ]);
  changedOrLookAgain(res);
  await audit(ctx.db, group.id, null, 'tournament_level', { tournament: t.name, player: row.display_name, playerId, level: levelShort(level) }, ctx.nowIso);
  return { ok: true, level };
}

/** PUT /api/admin/tournament/:id/date { date }: pick the date (an offered one), or null to go back to picking. */
export async function setTournamentDate(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  // Zip 81: Finalize is refused outside that date's venue hours, the same way a game is (only while Booking hours is on). Taking the date back
  // (date: null) is never refused. The preview's Tournament test page calls lockDate itself and is not checked.
  // Only for a date the organizer can pick now (lockDate's own refusals stay first for anything else); the times are read only then.
  if (typeof body.date === 'string' && statusOf(t) !== 'tickets' && storedDays(t.offered_dates).includes(body.date) && body.date >= todayKey(ctx.nowMs, group.timezone)) {
    await enforceTournamentHours(ctx, group, body.date, () => readPlays(body, t));
  }
  return lockDate(ctx, group, t, body);
}

/**
 * Zip 81: a tournament's night must sit inside the venue hours of its date (special hours too), like a game: start at or after opening, end at
 * or before closing (a venue open until midnight lets it end at midnight). 400 invalid_time with the games' own message. Booking hours off:
 * nothing is checked (as before).
 */
async function enforceTournamentHours(ctx: Ctx, group: GroupRow, date: string, timesOf: () => { start: number; minutes: number }): Promise<void> {
  if (!(await bookingHoursFlags(ctx, group.id)).on) return;
  if (!isDateKey(date)) return;
  const plays = timesOf();
  const r = checkDay(dayRule(venueHoursOf(group.settings_json), date), plays.start, plays.start + plays.minutes);
  if (!r.ok) throw new HttpError(400, 'invalid_time', r.message);
}

/** Zip 60: the votes of the players on the list who picked `date` (names in sign-up order), and the newest sign-up write they were counted from. */
async function voteTally(ctx: Ctx, t: TournamentRow, date: string): Promise<{ names: string[]; counts: VoteCounts; stamp: string }> {
  const all = await signupRows(ctx.db, t.id);
  const voters = all.filter((r) => r.status === 'in' && r.is_active === 1 && storedDays(r.dates).includes(date));
  return { names: voters.map((r) => r.display_name), counts: tallyVotes(voters.map((r) => r.format_vote)), stamp: all.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '') };
}

/**
 * GET /api/admin/tournament/:id/finalize?date=YYYY-MM-DD: the Finalize screen's facts for ONE date, before anything is locked: who can make it,
 * what the plan fits, the votes of those same players and who wins (and why), the usual Pay by and the ticket price. Organizer only; reads only.
 */
export async function finalizeView(ctx: Ctx): Promise<FinalizeView> {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const date = ctx.url.searchParams.get('date');
  if (statusOf(t) === 'tickets') throw new HttpError(409, 'tickets_open', 'Tickets are open. Reschedule to change the date.');
  if (!date || !storedDays(t.offered_dates).includes(date)) bad('invalid_date', 'Pick one of the dates you offered.');
  if (date! < todayKey(ctx.nowMs, group.timezone)) bad('invalid_date', 'That date has passed. Pick another one.');
  const plays = finalizeTimesOf(t);
  if (ctx.nowMs >= startMsOf(date!, plays.start, group.timezone)) bad('invalid_date', 'That night has started. Pick another date.');
  const org = await organizerIdOf(ctx.db, group);
  const held = playersHoldTickets(t, await playerTicketExists(ctx.db, t.id, org));
  const tally = await voteTally(ctx, t, date!);
  // Zip 64 part 8: the same count as the organizer's card will use once this date is picked (who can make it, or more locked in already).
  const fit = planFit(Math.max(tally.names.length, ticketsEverOpened(t) ? lockedCount(await loadTickets(ctx.db, t.id)) : 0));
  let votes: VoteCounts | null = null;
  let winner: FinalizeView['winner'] = null;
  if (isVoteSource(t.format_source) && !held) {
    votes = tally.counts;
    const previous = await previousFormat(ctx.db, t);
    const d = decideFormat(tally.counts, previous);
    winner = { format: d.format, rule: d.rule, previous: d.rule === 'tie' ? previous : null, words: winnerWords(tally.counts, d, previous) };
  }
  return {
    date: date!,
    players: tally.names,
    fits: fit.fits,
    over: fit.over,
    // Zip 57: the Courts row starts on the tournament's courts field (2 until the organizer picks 1 on Finalize).
    courts: t.courts === 1 ? 1 : 2,
    votes,
    winner,
    format: formatOf(t),
    locked: held,
    ticketCents: t.ticket_cents,
    payBy: defaultPayBy(date!, plays.start, group.timezone, ctx.nowMs),
    start: plays.start,
    minutes: plays.minutes,
  };
}

/**
 * Zip 64: what "Plays" starts on: 7:30 PM to 10:00 PM, or after a Reschedule the times the organizer finalized before (a tournament created
 * before Zip 64 still holds Create's placeholder 7:00 PM for 3 hours there, which is not a real choice, so it starts on 7:30 PM too).
 */
function finalizeTimesOf(t: TournamentRow): { start: number; minutes: number } {
  const placeholder = t.start_minutes === STORED_PLAN.start && t.minutes === STORED_PLAN.minutes;
  return placeholder ? { ...FINALIZE_TIMES } : realTimes(t);
}

/** Zip 64: the Finalize screen's "Plays" (start and length): whole 5 minutes, 1 to 6 hours, ending by midnight. Left out: finalizeTimesOf. */
function readPlays(body: Record<string, unknown>, t: TournamentRow): { start: number; minutes: number } {
  if (body.start === undefined && body.minutes === undefined) return finalizeTimesOf(t);
  const start = body.start;
  const minutes = body.minutes;
  const ok = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi && x % 5 === 0;
  if (!ok(start, 6 * 60, 23 * 60) || !ok(minutes, 60, 360) || start + minutes > 24 * 60) bad('invalid_plays', 'Pick a start and an end on the same night, 1 to 6 hours apart.');
  return { start: start as number, minutes: minutes as number };
}

/**
 * The date step itself (also what the preview's Tournament test page runs, so its stages are made by the real statements). Zip 60: when the
 * players' vote decides the format, picking the date counts the votes and saves the winner in the SAME statement that locks the date: only
 * the votes of players who are on the list and picked THIS date count, Either counts for neither side, the majority of Locked doubles and
 * Americano wins, a tie (or nobody picking a side) goes by the tie rule (shared/tournament.ts decideFormat). Picking again, or after a
 * Reschedule, counts again. Once players hold tickets the format stays (they bought it).
 */
export async function lockDate(ctx: Ctx, group: GroupRow, t: TournamentRow, body: Record<string, unknown>) {
  // Zip 56: once tickets are open the date stays; Cancel or reschedule changes it (Reschedule goes back to this step).
  if (statusOf(t) === 'tickets') throw new HttpError(409, 'tickets_open', 'Tickets are open. Reschedule to change the date.');
  if (body.date === null) {
    // Back to picking. A tournament that has had tickets goes back to Rescheduled (players keep seeing "Pick your dates again").
    changedOrLookAgain(
      await ctx.db
        .prepare(`UPDATE tournaments SET status = CASE WHEN pay_by IS NOT NULL THEN 'rescheduled' ELSE 'signup' END, final_date = NULL, date_picked_at = NULL, updated_at = ? WHERE id = ? ${DATE_GUARD}`)
        .bind(ctx.nowIso, t.id)
        .run(),
    );
    if (t.final_date) await audit(ctx.db, group.id, null, 'tournament_date', { tournament: t.name, date: null }, ctx.nowIso);
    return { ok: true, date: null };
  }
  const date = body.date;
  if (typeof date !== 'string' || !storedDays(t.offered_dates).includes(date)) bad('invalid_date', 'Pick one of the dates you offered.');
  if ((date as string) < todayKey(ctx.nowMs, group.timezone)) bad('invalid_date', 'That date has passed. Pick another one.');
  // Zip 64: the real start and end ("Plays" on the Finalize screen), saved in the existing start_minutes and minutes columns.
  const plays = readPlays(body, t);
  if (ctx.nowMs >= startMsOf(date as string, plays.start, group.timezone)) bad('invalid_date', 'That night has started. Pick another date.');
  // Zip 57: the Courts row (1 or 2), saved in the tournament's existing courts field. Left out: kept as it is.
  if (body.courts !== undefined && body.courts !== 1 && body.courts !== 2) bad('invalid_courts', 'Pick 1 or 2 courts.');
  const courts = body.courts === 1 ? 1 : body.courts === 2 ? 2 : t.courts === 1 ? 1 : 2;
  // Zip 56 (Alex): picking the date opens tickets, for everyone on the list, in the same tap: Pay by starts at the night before at 7:00 PM (the
  // organizer can change it), the organizer's own $0 seat is taken when they are on the list. No other trigger.
  const night = startMsOf(date as string, plays.start, group.timezone);
  const org = await organizerIdOf(ctx.db, group);
  const held = playersHoldTickets(t, await playerTicketExists(ctx.db, t.id, org));
  // Zip 60 (the Finalize screen): everything the organizer may set while locking, all optional (a plain pick sends none of them and gets today's
  // defaults): Pay by, the ticket price, and the format (a format, or "Let players vote" = take the vote's winner).
  const payBy = body.payBy === undefined ? defaultPayBy(date as string, plays.start, group.timezone, ctx.nowMs) : readPayByTime(body.payBy, ctx.nowMs, night);
  const ticketCents = body.ticketCents === undefined ? t.ticket_cents : wholeCents(body.ticketCents, 'ticket', 'The ticket price');
  if (ticketCents !== t.ticket_cents && held) throw new HttpError(409, 'ticket_locked', `Tickets have been sold. The price stays ${formatPrice(t.ticket_cents)}.`);
  const choice = body.format === undefined ? undefined : v.oneOf(body.format, 'format', FORMAT_CHOICES);
  // The vote, when the players decide the format and no player holds a ticket yet.
  let decided: { format: TournamentFormat; source: FormatSource; counts: VoteCounts; stamp: string } | null = null;
  if (isVoteSource(t.format_source) && !held) {
    const tally = await voteTally(ctx, t, date as string);
    const d = decideFormat(tally.counts, await previousFormat(ctx.db, t));
    // `stamp`: the newest sign-up write the count was made from; the lock lands only if no sign-up changed since ("look again" otherwise).
    decided = { format: d.format, source: d.rule === 'majority' ? 'vote' : 'tie', counts: tally.counts, stamp: tally.stamp };
    // The sheet showed this winner: if the votes changed while it was open and the winner moved, say so and lock nothing.
    const seen = body.seenWinner;
    if (seen !== undefined && seen !== d.format) {
      throw new HttpError(409, 'votes_changed', `The votes changed. ${formatName(d.format)} wins now (${voteCountsLine(tally.counts)}). Look again, then tap Finalize.`);
    }
  }
  // The result written with the lock: the vote's winner, unless the organizer picked the other format by hand (then the format is the organizer's:
  // 'admin', and the alert never claims a vote). Picking the winner itself, or "Let players vote", changes nothing.
  let setFormat: TournamentFormat | null = decided?.format ?? null;
  let setSource: string | null = decided?.source ?? null;
  // Zip 115: Pick your partner keeps its style at Finalize (the pairs were picked for it).
  if ((choice === 'doubles' || choice === 'americano') && !isPartner(t)) {
    const cur = decided ? decided.format : formatOf(t);
    if (choice !== cur) {
      // Zip 64: the style may change until the tournament starts (players who hold tickets after a Reschedule too).
      setFormat = choice;
      setSource = 'admin';
    }
  }
  // Zip 94: an early price set before the date must still end before this Pay by and stay below the ticket price (the gear sheet's rules).
  if (t.early_cents !== null && t.early_cents !== undefined && t.early_until) {
    if (Date.parse(t.early_until) >= Date.parse(payBy)) {
      throw new HttpError(409, 'early_after_pay_by', `The early price ends after Pay by (${payByLabel(payBy, group.timezone, date as string)}). Change Early price until first.`);
    }
    if (ticketCents <= t.early_cents) throw new HttpError(409, 'early_not_lower', `The ticket price must stay above the early price (${formatPrice(t.early_cents)}).`);
  }
  const res = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE tournaments SET status = 'tickets', final_date = ?, date_picked_at = ?, pay_by = ?, updated_at = ?,
           format = COALESCE(?, format), format_source = COALESCE(?, format_source), ticket_cents = ?, start_minutes = ${plays.start}, minutes = ${plays.minutes}, courts = ${courts}
         WHERE id = ? ${DATE_GUARD} AND EXISTS (SELECT 1 FROM json_each(tournaments.offered_dates) WHERE value = ?) AND format_source IS ? AND ticket_cents = ?
           AND (? IS NULL OR (SELECT COALESCE(MAX(updated_at), '') FROM tournament_signups WHERE tournament_id = tournaments.id) = ?)
           AND (early_cents IS NULL OR (early_until < ? AND early_cents < ?))`,
      )
      .bind(date, ctx.nowIso, payBy, ctx.nowIso, setFormat, setSource, ticketCents, t.id, date, t.format_source ?? null, t.ticket_cents, decided?.stamp ?? null, decided?.stamp ?? null, payBy, ticketCents),
    ...(org ? [organizerSeatStatement(ctx.db, t.id, org, ctx.nowIso)] : []),
    ...fillSpotsStatements(ctx.db, group.id, t.id, ctx.nowIso),
  ]);
  changedOrLookAgain(res[0]);
  await audit(ctx.db, group.id, null, 'tournament_date', { tournament: t.name, date: dayLong(date as string), day: date }, ctx.nowIso);
  if (decided || setSource === 'admin') {
    await audit(ctx.db, group.id, null, 'tournament_format', { tournament: t.name, format: setFormat, how: setSource === 'admin' ? 'admin' : decided!.source, ...(decided ? decided.counts : {}) }, ctx.nowIso);
  }
  await audit(
    ctx.db,
    group.id,
    null,
    'tournament_tickets_opened',
    { tournament: t.name, date: dayLong(date as string), priceCents: ticketCents, payBy: payByLabel(payBy, group.timezone, date as string), plays: planRange(plays.start, plays.minutes), courts },
    ctx.nowIso,
  );
  // Zip 161: a game already canceled on this night (no money on it) leaves Alex's list and the player screens together.
  await hideCanceledOnTourNight(ctx, group, { day: date as string });
  return { ok: true, date, payBy, format: setFormat ?? formatOf(t), source: setSource ?? t.format_source ?? null, start: plays.start, minutes: plays.minutes, courts };
}

/**
 * POST /api/admin/tournament/:id/cancel: the tournament is over before it started. The list is kept. Zip 56: every paid ticket comes back as
 * credit in the SAME all-or-nothing batch (credit used goes back to the pot, confirmed cash becomes a credit entry), once and only once: a second
 * tap finds it canceled and changes nothing. An I paid still waiting stays as it is until the organizer answers it (then it becomes credit).
 */
export async function cancelTournament(ctx: Ctx) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  // Once the night is over it has been played: Cancel would give every ticket back (review, Zip 56). Piece 3's End tournament closes it.
  if (nightOver(t, group.timezone, ctx.nowMs)) throw new HttpError(409, 'tournament_played', 'The tournament night is over. It cannot be canceled now.');
  const before = ticketsEverOpened(t) ? await loadTickets(ctx.db, t.id) : [];
  const [res] = await ctx.db.batch([
    ctx.db.prepare(`UPDATE tournaments SET status = 'canceled', canceled_at = ?, updated_at = ? WHERE id = ? ${OPEN_GUARD}`).bind(ctx.nowIso, ctx.nowIso, t.id),
    // Zip 85 (review): a ticket owed after a Didn't pay on the night (claim_at 'owed') is no debt once the night is canceled: it goes, before the
    // money-back statements (an I paid the player sent on it, 'owed:<time>', stays an I paid waiting, as every one on a canceled tournament).
    ctx.db
      .prepare(`UPDATE tournament_tickets SET claim_cents = 0, claim_at = NULL, updated_at = ?1 WHERE tournament_id = ?2 AND claim_at = 'owed' AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?2 AND status = 'canceled')`)
      .bind(ctx.nowIso, t.id),
    ...ticketBackStatements(ctx.db, { groupId: group.id, tournamentId: t.id, playerId: null, why: 'cancel', endedReason: 'canceled', nowIso: ctx.nowIso, when: tournamentCanceled }),
    // Zip 80: a kept late drop is off the list like any drop; its money came back just above, so it is no longer 'kept' (it was left 'kept'
    // forever, though nothing was held any more). Only once the tournament really is canceled (this batch).
    ctx.db
      .prepare(`UPDATE tournament_signups SET status = 'out', updated_at = ?1 WHERE tournament_id = ?2 AND status = '${KEPT}' AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?2 AND status = 'canceled')`)
      .bind(ctx.nowIso, t.id),
  ]);
  changedOrLookAgain(res);
  const back = before.filter((k) => k.claim_cents === 0 && k.credit_cents + k.paid_cents > 0);
  const returnedCents = back.reduce((s, k) => s + k.credit_cents + k.paid_cents, 0);
  const waiting = before.filter((k) => k.claim_cents > 0).length;
  await audit(
    ctx.db,
    group.id,
    null,
    'tournament_canceled',
    { tournament: t.name, ...(back.length ? { returned: back.length, amountCents: returnedCents } : {}), ...(waiting ? { waiting } : {}) },
    ctx.nowIso,
  );
  return { ok: true, returned: back.length, returnedCents, waiting };
}

// ---------------------------------------------------------------------------------------------------------------------
// The player's taps (sign up, edit, back out). Only on a tournament this player may see; never in View as on the live site (the demo copy only).
// ---------------------------------------------------------------------------------------------------------------------

export interface TournamentActor {
  group: GroupRow;
  playerId: string | null;
  viewAsName: string | null;
}

export async function playerTarget(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>): Promise<{ t: TournamentRow; playerId: string }> {
  if (who.viewAsName && !ctx.env.SANDBOX) throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  // Zip 183: a Pickup tourney (server/quick.ts playerTap): the row it read, and this player's own id in it.
  if (ctx.quick) return { t: ctx.quick.t, playerId: ctx.quick.personOf.get(who.playerId) ?? '' };
  const seen = await visibleTo(ctx, who.group, who.playerId, !!who.viewAsName);
  // The same answer for "none", "switched off", "Only me" and (Zip 56) a canceled one: nothing leaks through an error either.
  // Zip 77 (review): an Americano night just revealed is shown to its players, but nothing on it can be tapped (sign-up, edit, back out).
  if (!seen || statusOf(seen.t) === 'canceled' || statusOf(seen.t) === 'ended') throw new HttpError(404, 'tournament_not_open', 'This tournament is not open.');
  if (typeof body.tournamentId === 'string' && body.tournamentId !== seen.t.id) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  return { t: seen.t, playerId: who.playerId };
}

/**
 * A player's save lands only while the tournament is still as this request read it (the same stage, offered dates and picked date), so a
 * sign-up racing the organizer's date pick, Edit settings or Cancel never keeps a date that is gone ("look again" instead). Five values.
 */
const UNCHANGED = 'EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND status = ? AND offered_dates = ? AND final_date IS ?)';
const unchangedValues = (t: TournamentRow) => [t.id, t.status, t.offered_dates, t.final_date ?? null];

/**
 * Zip 60: the vote this save stores. Only while the vote is open (`pending`) a sent vote counts (a bad value is refused); a sign-up that sends none
 * keeps the one it had (NULL counts as Either). Once the date is locked a sent vote is ignored: the format is decided.
 */
function readVote(body: Record<string, unknown>, pending: boolean, had: string | null | undefined): string | null {
  if (!pending || body.formatVote === undefined) return had ?? null;
  if (!isFormatVote(body.formatVote)) bad('invalid_format_vote', 'Pick Locked doubles, Americano or Either.');
  return body.formatVote as string;
}
/** A missing vote and Either are the same vote. */
const sameVote = (a: string | null | undefined, b: string | null | undefined) => (a ?? 'either') === (b ?? 'either');

function readDates(body: Record<string, unknown>, open: readonly string[]): string[] {
  const dates = cleanDays(body.dates);
  if (!dates || dates.length === 0) bad('invalid_dates', 'Pick at least one date.');
  if (dates!.some((d) => !open.includes(d))) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  return dates!;
}

/**
 * A player's own tap in History, under their own name. No phone code (Zip 30 "Acting for others" keeps to the game taps it was built for;
 * a tournament sign-up never shows on its Home card).
 */
export async function logPlayer(ctx: Ctx, group: GroupRow, playerId: string, action: string, details: Record<string, unknown>, known?: string) {
  // Zip 144: `known` is the same read made earlier in the tap's own trip (a name never changes inside a tap); undefined: read here, as before.
  const p = known === undefined ? await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(playerId).first<{ display_name: string }>() : null;
  const name = known ?? p?.display_name ?? 'A player';
  await audit(ctx.db, group.id, null, action, { player: name, playerId: ctx.quick?.playerOf.get(playerId) ?? playerId, ...details }, ctx.nowIso, name);
}

/** mySignup's read, word for word (Zip 144: Sign up sends it early, and once more at the end of its own save). */
const mySignupRead = (tournamentId: string, playerId: string) => ({ sql: 'SELECT id, status, picked_level, dates, format_vote FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', values: [tournamentId, playerId] as unknown[] });
/** Sign up's first-pick read, word for word (Zip 144). */
const firstPickRead = (tournamentId: string, playerId: string) => ({
  sql: "SELECT level FROM tournament_level_history WHERE tournament_id = ? AND player_id = ? AND set_by = 'player' ORDER BY created_at, rowid LIMIT 1",
  values: [tournamentId, playerId] as unknown[],
});

export async function mySignup(db: D1Database, tournamentId: string, playerId: string) {
  const r = mySignupRead(tournamentId, playerId);
  return db
    .prepare(r.sql)
    .bind(...r.values)
    .first<{ id: string; status: string; picked_level: number; dates: string; format_vote: string | null }>();
}

/**
 * POST /api/tournament/signup { tournamentId, level, dates }: on the list (again, after a back out: at the end of it). Alex (after testing
 * piece 1): a player picks their level ONCE. Someone who signs up again (after Drop out or Back out) keeps the level they picked first (the
 * level history), whatever this tap sends, and the organizer's level for them stays; only the organizer changes a level (the pencil).
 */
export async function playerTournamentSignup(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  // Zip 144: while "Fewer database trips" is on, the reads before the save go in ONE trip (the first pick, the sign-up as it is, the name the
  // History line uses, and the organizer's id when the save or the vote asks it), and the sign-up as it landed rides the save's own batch.
  // Each is answered exactly as if read on its own (server/speed.ts prefetch). Off: as before.
  const fewer = asFewer(ctx.db);
  const fast = !!fewer?.isFast();
  if (fast) {
    const org = who.group.organizer_player_id ? [{ kind: 'first' as const, ...organizerIdRead(who.group) }] : [];
    await fewer!.prefetch([
      { kind: 'first', ...firstPickRead(t.id, playerId) },
      { kind: 'first', ...mySignupRead(t.id, playerId) },
      { kind: 'first', ...playerNameRead(playerId) },
      ...(statusOf(t) === 'tickets' || (isVoteSource(t.format_source) && !t.final_date && ticketsEverOpened(t)) ? org : []),
    ]);
  }
  const knownName = fast ? ((await ctx.db.prepare(playerNameRead(playerId).sql).bind(playerId).first<{ display_name: string }>())?.display_name ?? 'A player') : undefined;
  const fp = firstPickRead(t.id, playerId);
  const first = await ctx.db
    .prepare(fp.sql)
    .bind(...fp.values)
    .first<{ level: number }>();
  // Zip 127: one of the five; a level from the old list (a sheet open from before) is saved snapped to the nearest of the five. A first pick
  // on the old list (3.2, in the level history) comes back as the nearest of the five.
  const sent = levelPick(body.level);
  if (!first && sent === null) bad('invalid_level', 'Pick your level.');
  const level = first ? snapLevel(first.level) : (sent as number);
  // Zip 169 (Alex): once the date is picked (and still ahead) a Sign up is for THAT date, always. Whatever the phone sent (the date, an old
  // one from a sheet opened before the pick, or nothing) is ignored, so the sign-up can never land without the picked date and drop out of
  // the card's count. Before the pick, and for the Edit sheet (PUT), the dates are read as before.
  const open = openDatesOf(t, todayKey(ctx.nowMs, who.group.timezone));
  const dates = dateFixed(t) && open.length === 1 ? [t.final_date as string] : readDates(body, open);
  const before = await mySignup(ctx.db, t.id, playerId);
  const vote = readVote(body, await votePending(ctx, who.group, t), before?.format_vote);
  // Zip 70 (review): a kept late drop can come back only while tickets are open (back onto their own paid spot); after the 3 hour cutoff the
  // money stays kept (a sign-up then would leave paid money with no place, which the night's end would hand back).
  if (before?.status === KEPT && statusOf(t) === 'tickets' && dropClosedAt(t, who.group.timezone, ctx.nowMs)) throw new HttpError(409, 'tickets_closed', 'Tickets are closed.');
  // A second tap of Sign up (or another phone) with exactly the same answers: nothing to save, nothing to write in History.
  if (before && before.status === 'in' && JSON.stringify(storedDays(before.dates)) === JSON.stringify(dates) && sameVote(before.format_vote, vote)) return { ok: true, result: 'signed_up' };
  // Zip 115: Pick your partner's step 2: the partner picked (none: the open list), checked as an ask is, written in the same batch.
  const partnerId = isPartner(t) && typeof body.partnerId === 'string' && body.partnerId ? v.id(body.partnerId, 'partnerId') : null;
  if (partnerId) await checkSignupPick(ctx.db, t, who.group.id, playerId, partnerId);
  // Zip 144: the sign-up as it landed, read at the end of the same batch (nothing else writes in between): the History line's level below.
  const landedRead = fast && !first && (!before || before.status !== 'in') ? mySignupRead(t.id, playerId) : null;
  const saved = await ctx.db.batch([
    // The level history gets the pick only the first time (first in the batch, so the list row below reads it).
    ctx.db
      .prepare(
        `INSERT INTO tournament_level_history (id, tournament_id, player_id, level, set_by, created_at) SELECT ?, ?, ?, ?, 'player', ? WHERE ${UNCHANGED}
           AND NOT EXISTS (SELECT 1 FROM tournament_level_history WHERE tournament_id = ? AND player_id = ? AND set_by = 'player')`,
      )
      .bind(newId(), t.id, playerId, level, ctx.nowIso, ...unchangedValues(t), t.id, playerId),
    // The list row's level is the FIRST one in the level history, read when the batch lands: two first sign-ups from two phones at once both end
    // on the one that landed first. The organizer's level for them stays as it is.
    ctx.db
      .prepare(
        `INSERT INTO tournament_signups (id, tournament_id, player_id, status, picked_level, approved_level, dates, joined_at, created_at, updated_at, backed_out_at, format_vote)
         SELECT ?1, ?2, ?3, 'in',
           COALESCE(${SNAP_LEVEL_SQL("(SELECT level FROM tournament_level_history WHERE tournament_id = ?2 AND player_id = ?3 AND set_by = 'player' ORDER BY created_at, rowid LIMIT 1)")}, ?4),
           NULL, ?5, ?6, ?6, ?6, NULL, ?11 WHERE EXISTS (SELECT 1 FROM tournaments WHERE id = ?7 AND status = ?8 AND offered_dates = ?9 AND final_date IS ?10)
         ON CONFLICT (tournament_id, player_id) DO UPDATE SET
           joined_at = CASE WHEN tournament_signups.status = 'in' THEN tournament_signups.joined_at ELSE excluded.joined_at END,
           status = 'in', picked_level = excluded.picked_level, dates = excluded.dates, updated_at = excluded.updated_at, backed_out_at = NULL,
           format_vote = excluded.format_vote`,
      )
      .bind(newId(), t.id, playerId, level, JSON.stringify(dates), ctx.nowIso, ...unchangedValues(t), vote),
    // Zip 56: the organizer signing up while tickets are open takes their own $0 seat at once (a spot if one is open, else first paid in line).
    ...(statusOf(t) === 'tickets' && playerId === (await organizerIdOf(ctx.db, who.group))
      ? [organizerSeatStatement(ctx.db, t.id, playerId, ctx.nowIso), ...fillSpotsStatements(ctx.db, who.group.id, t.id, ctx.nowIso)]
      : []),
    // Zip 70 (review): a kept late drop who signs up again takes their own paid ticket back: into line (the list row above made them 'in' in this
    // same batch), then the line fills an open spot. So the kept money is theirs again only by playing, never by dropping a second time.
    ...(before?.status === KEPT && statusOf(t) === 'tickets'
      ? [
          ctx.db
            .prepare(
              `UPDATE tournament_tickets SET place = 'line', place_at = ?1, updated_at = ?1
               WHERE tournament_id = ?2 AND player_id = ?3 AND place = 'none' AND credit_cents + paid_cents >= price_cents
                 AND EXISTS (SELECT 1 FROM tournament_signups s WHERE s.tournament_id = ?2 AND s.player_id = ?3 AND s.status = 'in' AND s.updated_at = ?1)`,
            )
            .bind(ctx.nowIso, t.id, playerId),
          ...fillSpotsStatements(ctx.db, who.group.id, t.id, ctx.nowIso),
        ]
      : []),
    ...(partnerId ? pickStatements(ctx.db, t.id, playerId, partnerId, ctx.nowIso) : []),
    ...(landedRead ? [ctx.db.prepare(landedRead.sql).bind(...landedRead.values)] : []),
  ]);
  const listRow = saved[1];
  const landed = landedRead ? ((saved[saved.length - 1].results ?? [])[0] ?? null) as Awaited<ReturnType<typeof mySignup>> : undefined;
  changedOrLookAgain(listRow);
  // (The pick is its own statement: refused when the partner paired with someone meanwhile; the sign-up stands, on the open list.)
  if (partnerId && (await ctx.db.prepare('SELECT 1 AS x FROM tournament_signups WHERE tournament_id = ? AND player_id = ? AND partner_id = ?').bind(t.id, playerId, partnerId).first())) {
    const pair = await ctx.db.prepare("SELECT 1 AS x FROM tournament_signups WHERE tournament_id = ? AND player_id = ? AND partner_id = ? AND status = 'in'").bind(t.id, partnerId, playerId).first();
    const nm = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(partnerId).first<{ display_name: string }>();
    await logPlayer(ctx, who.group, playerId, pair ? 'tournament_partner_agreed' : 'tournament_partner_asked', { tournament: t.name, partner: nm?.display_name ?? 'A player' });
  }
  if (!before || before.status !== 'in') {
    // The level as it landed (a first pick from another phone that landed just before this one wins).
    const stored = first ? null : landed !== undefined ? landed : await mySignup(ctx.db, t.id, playerId);
    await logPlayer(ctx, who.group, playerId, 'tournament_signup', { tournament: t.name, level: levelShort(stored?.picked_level ?? level) }, knownName);
  } else await logPlayer(ctx, who.group, playerId, 'tournament_signup_edited', { tournament: t.name }, knownName);
  return { ok: true, result: 'signed_up' };
}

/**
 * PUT /api/tournament/signup { tournamentId, dates }: Edit sign-up. Alex (after testing piece 1): DATES only. The level was picked once at
 * sign-up; only the organizer changes it (a `level` sent by an older screen is ignored).
 */
export async function playerTournamentEdit(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  const before = await mySignup(ctx.db, t.id, playerId);
  if (!before || before.status !== 'in') throw new HttpError(409, 'not_signed_up', 'You are not on the list. Sign up first.');
  const dates = body.dates === undefined ? storedDays(before.dates) : readDates(body, openDatesOf(t, todayKey(ctx.nowMs, who.group.timezone)));
  // Zip 60: the format vote can change until the date is locked (the same save as the dates).
  const vote = readVote(body, await votePending(ctx, who.group, t), before.format_vote);
  if (JSON.stringify(dates) === JSON.stringify(storedDays(before.dates)) && sameVote(before.format_vote, vote)) return { ok: true, result: 'saved' };
  const res = await ctx.db
    .prepare(`UPDATE tournament_signups SET dates = ?, format_vote = ?, updated_at = ? WHERE id = ? AND status = 'in' AND ${UNCHANGED}`)
    .bind(JSON.stringify(dates), vote, ctx.nowIso, before.id, ...unchangedValues(t))
    .run();
  changedOrLookAgain(res);
  await logPlayer(ctx, who.group, playerId, 'tournament_signup_edited', { tournament: t.name });
  return { ok: true, result: 'saved' };
}

/**
 * POST /api/tournament/back-out { tournamentId, backCents? }: off the list (the row stays, so their level stays with this tournament).
 * Zip 56: their ticket comes back as credit in the SAME all-or-nothing batch (credit used goes back to the pot, confirmed cash becomes a credit
 * entry), the spot opens, and the first PAID person in line takes it. An I paid still waiting stays until the organizer answers it (then it
 * becomes credit). `backCents`: what the Back out? sheet said comes back; if the ticket changed since, nothing moves ("look again"). A second
 * tap finds them off the list and moves nothing. From the start of the tournament night a ticket that holds a spot or money stays (ask Alex).
 */
export async function playerTournamentBackOut(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  const before = await mySignup(ctx.db, t.id, playerId);
  if (!before || before.status !== 'in') return { ok: true, result: 'not_signed_up' };
  const k = ticketsEverOpened(t) ? await ticketOf(ctx.db, t.id, playerId) : null;
  const holds = !!k && (k.place === 'spot' || k.credit_cents + k.paid_cents + k.claim_cents > 0);
  if (holds && salesClosed(t, who.group.timezone, ctx.nowMs)) throw new HttpError(409, 'tickets_closed', `The tournament has started. Ask ${firstName(who.group)}.`);
  // Zip 70 (Alex): Drop out closes 3 hours before the start (the moment tickets close). After that players text the organizer, who uses Player left.
  if (statusOf(t) === 'tickets' && dropClosedAt(t, who.group.timezone, ctx.nowMs)) {
    throw new HttpError(409, 'drop_closed', `Drop out has closed. Text ${firstName(who.group)}.`);
  }
  if (body.backCents !== undefined) {
    const shown = v.cents(body.backCents, 'backCents') ?? 0;
    if (shown !== (k ? k.credit_cents + k.paid_cents + k.claim_cents : 0)) throw new HttpError(409, 'amount_changed', 'Your ticket just changed. Look again.');
  }
  // The money-back statements always run (they do nothing without a ticket): a Lock that lands between the read above and this batch still has
  // its money come back (review, Zip 56). Never after a Cancel: that already gave every ticket back.
  // Zip 70 (review): what the Drop out sheet said about the money (`keeps`); when sent, the drop lands only if the rule still says the same.
  const shownKeeps = typeof body.keeps === 'boolean' ? body.keeps : null;
  // Zip 123 (Alerts cleanup on): who is in line now, so a paid player who takes the freed spot gets Alex one Telegram with a text to send.
  const peek = ticketsEverOpened(t) ? await peekLine(ctx, who.group.id, t.id) : null;
  // Zip 70 (Alex, the late drop rule): after Pay by, a drop that takes the number locked in below 8 on a 2 court night gives no credit back
  // (the sign-up becomes 'kept': off the list, the money stays on the ticket) until the spots are back to 8. Worked out IN the statement from the
  // rows as they are when it lands (lateDropKeepsSql), so two taps or a join landing at the same moment can never both win.
  const res = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE tournament_signups SET status = CASE WHEN ${lateDropKeepsSql(t.id, playerId, ctx.nowIso)} THEN '${KEPT}' ELSE 'out' END, backed_out_at = ?, updated_at = ?
         WHERE id = ? AND status = 'in' AND EXISTS (SELECT 1 FROM tournaments WHERE id = ? AND status <> 'canceled')${shownKeeps === null ? '' : ` AND (CASE WHEN ${lateDropKeepsSql(t.id, playerId, ctx.nowIso)} THEN 1 ELSE 0 END) = ${shownKeeps ? 1 : 0}`}`,
      )
      .bind(ctx.nowIso, ctx.nowIso, before.id, t.id),
    ...(ticketsEverOpened(t)
      ? [
          ...ticketBackStatements(ctx.db, { groupId: who.group.id, tournamentId: t.id, playerId, why: 'back', endedReason: 'dropped', nowIso: ctx.nowIso, when: offListBack }),
          // A kept ticket keeps its money but gives up its spot (or place in line), so the spot is open for someone else.
          ctx.db
            .prepare(`UPDATE tournament_tickets SET place = 'none', place_at = NULL, updated_at = ?1 WHERE tournament_id = ?2 AND player_id = ?3 AND place <> 'none' AND ${keptOff('tournament_tickets')}`)
            .bind(ctx.nowIso, t.id, playerId),
          ...fillSpotsStatements(ctx.db, who.group.id, t.id, ctx.nowIso),
        ]
      : []),
    // Zip 115: off the list, off their pair: the partner and everyone who asked them are open again ("Parker dropped out").
    ...(isPartner(t) ? leaveStatements(ctx.db, t.id, playerId, ctx.nowIso) : []),
  ]);
  if ((res[0].meta?.changes ?? 0) === 0) {
    // Zip 70 (review): the sheet said one thing about the money and the rule now says the other (someone else dropped, Pay by passed): nothing
    // moved; the player looks again.
    const still = shownKeeps !== null ? await ctx.db.prepare("SELECT 1 AS x FROM tournament_signups s JOIN tournaments tt ON tt.id = s.tournament_id WHERE s.id = ? AND s.status = 'in' AND tt.status <> 'canceled'").bind(before.id).first() : null;
    if (still) throw new HttpError(409, 'drop_changed', 'This just changed. Look again.');
    return { ok: true, result: 'not_signed_up' };
  }
  // Kept, and not released by a paid standby taking the spot in this same batch: no credit back now.
  const keptNow = ticketsEverOpened(t) ? await keptCents(ctx.db, t.id, playerId) : 0;
  // What this very batch moved (the ledger rows it wrote at this moment), and what waits for the organizer's answer to an I paid.
  const moved = ticketsEverOpened(t) ? await movedBack(ctx.db, t.id, playerId, 'back', 'dropped', ctx.nowIso) : { cash: 0, credit: 0, waiting: 0 };
  const { waiting, cash, credit } = moved;
  await logPlayer(ctx, who.group, playerId, 'tournament_back_out', {
    tournament: t.name,
    tournamentId: t.id,
    ...(heldSpotSincePayBy(t, k) ? { freedSpot: true } : {}),
    ...(cash + credit > 0 ? { amountCents: cash + credit } : {}),
    ...(waiting && !keptNow ? { waitingCents: waiting } : {}),
    ...(keptNow ? { keptCents: keptNow } : {}),
  });
  await tellPromoted(ctx, who.group, peek, playerId);
  // creditBackCents: cash that became credit; creditReturnedCents: credit that went back; waitingCents: held until the organizer answers an I paid.
  // Zip 70: keptCents: kept by the late drop rule (comes back as credit if the spots are back to 8).
  if (keptNow) return { ok: true, result: 'backed_out', creditBackCents: 0, creditReturnedCents: 0, waitingCents: 0, keptCents: keptNow };
  return { ok: true, result: 'backed_out', creditBackCents: cash, creditReturnedCents: credit, waitingCents: waiting };
}

/** Zip 70: Drop out has closed: 3 hours before the real start (the moment tickets close), or the night has started. */
export function dropClosedAt(t: TournamentRow, tz: string, nowMs: number): boolean {
  if (!t.final_date) return false;
  return nowMs >= salesCutoffMs(startMsOf(t.final_date, realTimes(t).start, tz));
}

/**
 * Zip 70: SQL, true when THIS drop keeps the dropper's money (the late drop rule): the tournament has tickets open on 2 courts and Pay by has
 * passed; the dropper is locked in (a spot, or an I paid for the whole ticket waiting) and has money on the ticket; and the number locked in,
 * the dropper included, is 8 or fewer (so the drop takes it below 8). Read inside the statement that takes them off the list.
 * Zip 76 (the 🎾75 audit): "locked in" is counted the way players see it (lockedInSql: spots and whole-ticket I paids still waiting), for the
 * dropper too, so a Venmo payer whose I paid waits is held to the same rule as a credit payer. Giving kept money back still needs real money
 * (refilledSql counts paid spots), so an I paid that later turns out unpaid never releases anyone.
 */
export function lateDropKeepsSql(tournamentId: string, playerId: string, nowIso: string): string {
  const t = sqlText(tournamentId);
  return `(EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ${t} AND tt.status = 'tickets' AND tt.courts = 2 AND tt.pay_by IS NOT NULL AND tt.pay_by <= ${sqlText(nowIso)})
    AND EXISTS (SELECT 1 FROM tournament_tickets kk WHERE kk.tournament_id = ${t} AND kk.player_id = ${sqlText(playerId)}
      AND ((kk.place = 'spot' AND kk.credit_cents + kk.paid_cents > 0)
        OR (kk.place <> 'line' AND kk.claim_cents > 0 AND kk.credit_cents + kk.paid_cents + kk.claim_cents >= kk.price_cents)))
    AND ${lockedInSql(t)} <= ${LATE_DROP_FLOOR})`;
}

/** Zip 70: the money a kept late drop holds now (0 when they are not kept, or it already came back). */
async function keptCents(db: D1Database, tournamentId: string, playerId: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT k.credit_cents + k.paid_cents + k.claim_cents AS c FROM tournament_tickets k JOIN tournament_signups s ON s.tournament_id = k.tournament_id AND s.player_id = k.player_id
       WHERE k.tournament_id = ? AND k.player_id = ? AND s.status = '${KEPT}'`,
    )
    .bind(tournamentId, playerId)
    .first<{ c: number }>();
  return Number(row?.c ?? 0);
}

/**
 * Zip 56: what a money-back batch moved for one player, read from the rows it wrote at that moment (`nowIso`): cash that became a credit entry,
 * credit that went back to the pot, and the money still on a ticket whose I paid waits for the organizer.
 */
export async function movedBack(db: D1Database, tournamentId: string, playerId: string, why: 'back' | 'off', endedReason: 'dropped', nowIso: string) {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?1 AND kind = 'kept' AND reason = ?2 AND created_at = ?4) AS cash,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE player_id = ?1 AND kind = 'used' AND reason = ?3 AND ended_at = ?4 AND ended_reason = ?5) AS credit,
         (SELECT COALESCE(SUM(credit_cents + paid_cents + claim_cents), 0) FROM tournament_tickets WHERE tournament_id = ?6 AND player_id = ?1 AND claim_cents > 0) AS waiting`,
    )
    .bind(playerId, `tour:${tournamentId}:${why}`, `tour:${tournamentId}`, nowIso, endedReason, tournamentId)
    .first<{ cash: number; credit: number; waiting: number }>();
  return { cash: Number(row?.cash ?? 0), credit: Number(row?.credit ?? 0), waiting: Number(row?.waiting ?? 0) };
}

/** The organizer's first name for the players' words ("Ask Alex"), or "the organizer". */
export function firstName(group: GroupRow): string {
  return (group.organizer_name ?? '').trim().split(/\s+/)[0] || 'the organizer';
}

// ---------------------------------------------------------------------------------------------------------------------
// View as (server/zip18.ts): the organizer's in-browser copy gets the tournament rows too, only while the switch is on (off: nothing new).
// ---------------------------------------------------------------------------------------------------------------------

export interface TournamentTables {
  tournaments: Record<string, unknown>[];
  tournament_signups: Record<string, unknown>[];
  tournament_level_history: Record<string, unknown>[];
  /** Zip 56: the tickets (missing from an older server's answer). */
  tournament_tickets?: Record<string, unknown>[];
  /** Zip 57: the teams and games (missing from an older server's answer, or a database before 0027). */
  tournament_teams?: Record<string, unknown>[];
  tournament_games?: Record<string, unknown>[];
}

export async function tournamentTablesFor(db: D1Database, groupId: string): Promise<TournamentTables | null> {
  // Zip 56: the tickets too (a database before 0024 has none: the three tables alone, as before).
  const tickets = await db
    .prepare('SELECT k.* FROM tournament_tickets k JOIN tournaments t ON t.id = k.tournament_id WHERE t.group_id = ? ORDER BY k.created_at, k.id')
    .bind(groupId)
    .all<Record<string, unknown>>()
    .then((r) => r.results)
    .catch(() => null);
  // Zip 57: the teams and games (a database before 0027 has neither: left out, as before).
  const day = await db
    .batch([
      db.prepare('SELECT x.* FROM tournament_teams x JOIN tournaments t ON t.id = x.tournament_id WHERE t.group_id = ? ORDER BY x.created_at, x.id').bind(groupId),
      db.prepare('SELECT g.* FROM tournament_games g JOIN tournaments t ON t.id = g.tournament_id WHERE t.group_id = ? ORDER BY g.tournament_id, g.num').bind(groupId),
    ])
    .then(([x, g]) => ({ teams: x.results as Record<string, unknown>[], games: g.results as Record<string, unknown>[] }))
    .catch(() => null);
  try {
    const [a, b, c] = await db.batch([
      db.prepare('SELECT * FROM tournaments WHERE group_id = ? ORDER BY created_at, id').bind(groupId),
      db.prepare('SELECT s.* FROM tournament_signups s JOIN tournaments t ON t.id = s.tournament_id WHERE t.group_id = ? ORDER BY s.created_at, s.id').bind(groupId),
      db.prepare('SELECT h.* FROM tournament_level_history h JOIN tournaments t ON t.id = h.tournament_id WHERE t.group_id = ? ORDER BY h.created_at, h.id').bind(groupId),
    ]);
    return {
      tournaments: a.results as Record<string, unknown>[],
      tournament_signups: b.results as Record<string, unknown>[],
      tournament_level_history: c.results as Record<string, unknown>[],
      ...(tickets ? { tournament_tickets: tickets } : {}),
      ...(day ? { tournament_teams: day.teams, tournament_games: day.games } : {}),
    };
  } catch {
    return null;
  }
}
