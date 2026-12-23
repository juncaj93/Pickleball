// Zip 183 (🎾183.quick tourney): "Pickup tourney", a fun tournament made from a normal game (shared/quickTourney.ts has the rules both sides read).
//
// HOW IT REUSES THE TOURNAMENT CODE AND NEVER TOUCHES A PLANNED ONE. A Pickup tourney lives in its own five tables (migration 0041). The night
// code (server/americanoDay.ts, server/tournamentDay.ts, server/tournamentEnd.ts, server/partner.ts) is handed
//   1. a tournament row, sign-ups and tickets built from those tables (nightFrom), so every screen comes from the same functions, and
//   2. for a tap, a copy of the request whose database (quickDb) points the tournament tables' names at the quick tables. A tap on a Quick
//      tourney cannot reach a planned tournament's rows, whatever the code does.
// Nothing here reads or writes prices, payments, credit, medals, champions or levels, sends a Telegram or a text, or changes the game.
//
// Who plays: `quick_people`. A guest has no players row, so everyone has their own id here; `person_of` is the player behind it (a guest: none,
// so the others in their games enter the score).
import type { Ctx } from './context';
import type { D1Database, D1PreparedStatement } from './db';
import { HttpError } from './http';
import { newId } from './crypto';
import * as v from './validate';
import { requireAdmin } from './auth';
import { audit, type GroupRow, organizerIdOf, type ReadSpec } from './repo';
import { adminRoundsView, americanoOutcome, playerRoundsView } from './americanoDay';
import { adminDayView, type DayRows, type GameRow, gamesAction, lockedInIds, playerDayView, type TeamRow, teamsAction, type TieRow, writeTeamsAndGames } from './tournamentDay';
import { endPlan, type EndRow } from './tournamentEnd';
import {
  type ActiveRow,
  markDetailSql,
  nightOver,
  nightStartMs,
  NS_LEVEL_SQL,
  organizerPhone,
  salesClosed,
  type SignupRow,
  START_TASK,
  startNowOpen,
  todayKey,
  type TournamentActor,
  type TournamentRow,
  type TourPre,
  type TourReads,
} from './tournament';
import type { TicketWithName } from './tournamentMoney';
import { LATE_TASK, MAYBE_TASK } from '../shared/lateArrivals';
import { guestsInOf, type GuestCols } from '../shared/guestSpot';
import { boardRows, type ResultSource } from '../shared/results';
import { localParts } from '../shared/time';
import type { AdminEndView, AdminTournamentView, PlayerTournamentView, TournamentFormat } from '../shared/tournament';
import { startMsOf } from '../shared/tournamentTickets';
import { type DraftPlayer, draftTeams, TEAM_NAMES } from '../shared/tournamentSchedule';
import {
  type AdminQuickView,
  isQuickId,
  QUICK,
  QUICK_FORMATS,
  QUICK_ID,
  QUICK_MIDDLE_LEVEL,
  QUICK_MIN_IN,
  QUICK_MIN_MINUTES,
  quickAllowed,
  type QuickFormat,
  type QuickHistoryRow,
  type QuickPerson,
  type QuickWho,
  quickPeople,
  quickProblem,
  quickTimes,
} from '../shared/quickTourney';

const bad = (code: string, message: string): never => {
  throw new HttpError(409, code, message);
};
const LOOK_AGAIN = 'This just changed. Look again.';

// ---------------------------------------------------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------------------------------------------------

/** The one switch question (server/speed.ts answers it from the one read of every switch row). */
const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";

/** This phone's private link (/admin?pickuptourney=on). */
const linkOn = (ctx: Ctx) => (ctx.req.headers.get(QUICK.header) ?? '').trim().toLowerCase() === 'on';

/** The Settings row (`forAll`), and whether it is on for this request (the row, or this phone's private link). */
export async function quickFlags(ctx: Ctx, groupId: string): Promise<{ on: boolean; forAll: boolean }> {
  const forAll = !!(await ctx.db.prepare(SWITCH_READ).bind(groupId, QUICK.task).first().catch(() => null));
  return { on: quickAllowed(ctx.env.QUICK_TOURNEY) && (forAll || linkOn(ctx)), forAll };
}

/** PUT /api/admin/quick-tourney-switch { on } */
export async function setQuickSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, QUICK.task),
    ...(on ? [ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, QUICK.task, ctx.nowIso)] : []),
  ]);
  await audit(ctx.db, group.id, null, on ? 'quick_tourney_on' : 'quick_tourney_off', {}, ctx.nowIso);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// The quick tables under the tournament tables' names
// ---------------------------------------------------------------------------------------------------------------------

/** Everyone playing holds a $0 spot: the night code asks the tickets who is locked in. Read only. */
const TICKETS = `(SELECT rowid AS rowid, id, tournament_id, player_id, 'spot' AS place, created_at AS place_at, 0 AS price_cents, 0 AS credit_cents, 0 AS paid_cents, 0 AS claim_cents, NULL AS claim_at, created_at, updated_at FROM quick_people)`;

/** The same statement on the quick tables. Every tournament table the night code names is here; the rest of the database keeps its names. */
export const quickSql = (sql: string): string =>
  sql
    .replace(/\btournament_tickets\b/g, TICKETS)
    .replace(/\btournament_signups\b/g, 'quick_people')
    .replace(/\btournament_(teams|games|ties)\b/g, 'quick_$1')
    .replace(/\btournaments\b/g, 'quick_tourneys')
    .replace(/\b(FROM|JOIN) players\b/g, '$1 quick_people');

export function quickDb(inner: D1Database): D1Database {
  return { prepare: (sql) => inner.prepare(quickSql(sql)), batch: (list: D1PreparedStatement[]) => inner.batch(list) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------------

interface QuickRow {
  id: string;
  group_id: string;
  session_id: string;
  name: string;
  format: string;
  pick_partner: number | null;
  courts: number;
  court_numbers: string | null;
  final_date: string;
  start_minutes: number;
  minutes: number;
  game_starts_at: string;
  game_ends_at: string;
  status: string;
  teams_at: string | null;
  paused_at: string | null;
  award_pick: string | null;
  ended_at: string | null;
  ended_early: number;
  results: string | null;
  created_at: string;
  updated_at: string;
  started_early: string | null;
  late_json: string | null;
  maybe_json: string | null;
  people_json: string;
  teams_json: string;
  games_json: string;
  ties_json: string;
  /** The game as it is now. */
  now_starts: string | null;
  now_ends: string | null;
  now_courts: number | null;
  now_court: number | null;
  now_court2: number | null;
}

const PERSON_COLS = ['id', 'person_of', 'guest_of', 'display_name', 'picked_level', 'joined_at', 'partner_id', 'partner_at', 'team_name', 'pair_ok', 'updated_at'] as const;
const TEAM_COLS = ['id', 'tournament_id', 'seat', 'name', 'player_a', 'player_b', 'pool', 'out_at', 'changed_at', 'created_at', 'updated_at'] as const;
const GAME_COLS = [
  'id', 'tournament_id', 'num', 'round', 'court', 'stage', 'pool', 'slot_a', 'slot_b', 'play_to', 'claim', 'claim_at', 'claim_by', 'disputed_at', 'winner',
  'result_at', 'result_by', 'skipped', 'seat_a', 'seat_b', 'score_a', 'score_b', 'created_at', 'updated_at',
] as const;
const TIE_COLS = ['id', 'tournament_id', 'tie_key', 'kind', 'bye_seat', 'picks', 'game_a', 'game_b', 'spun_by', 'spun_at', 'created_at', 'updated_at'] as const;
/** A player's name as it is today (a rename shows everywhere, a finished one in History too); a guest's as it was written down. */
const LIVE_NAME = '(CASE WHEN x.person_of IS NULL THEN x.display_name ELSE COALESCE((SELECT p.display_name FROM players p WHERE p.id = x.person_of), x.display_name) END)';
const PEOPLE_SQL = (): string => rowsSql('quick_people', PERSON_COLS, 'people_json');
/** One table's rows as one JSON column (rows as arrays: D1 allows 32 arguments a call), so a whole night is ONE row of ONE statement. */
const rowsSql = (table: string, cols: readonly string[], as: string) =>
  `(SELECT json_group_array(json_array(${cols.map((c) => (c === 'display_name' ? LIVE_NAME : `x.${c}`)).join(', ')})) FROM ${table} x WHERE x.tournament_id = q.id) AS ${as}`;
function rowsOf<T>(json: string, cols: readonly string[]): T[] {
  return (JSON.parse(json || '[]') as unknown[][]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])) as T);
}

let nightText: string | null = null;
/** One night, whole. Built at the first use (the tournament files point at each other: at load time their names may not be there yet). */
const nightSql = (): string =>
  (nightText ??= `SELECT q.*, ${markDetailSql(START_TASK, 'q.id')} AS started_early, ${markDetailSql(LATE_TASK, 'q.id')} AS late_json, ${markDetailSql(MAYBE_TASK, 'q.id')} AS maybe_json,
    s.starts_at AS now_starts, s.ends_at AS now_ends, s.courts AS now_courts, s.court AS now_court, s.court2 AS now_court2,
    ${PEOPLE_SQL()}, ${rowsSql('quick_teams', TEAM_COLS, 'teams_json')}, ${rowsSql('quick_games', GAME_COLS, 'games_json')}, ${rowsSql('quick_ties', TIE_COLS, 'ties_json')}
  FROM quick_tourneys q LEFT JOIN sessions s ON s.id = q.session_id`);

/** The screens' one read: every Pickup tourney being played (its game not canceled) and the ones that ended today or yesterday. */
export function quickRead(groupId: string, nowMs: number, tz: string): ReadSpec {
  const from = todayKey(nowMs - 86_400_000, tz);
  return {
    sql: `${nightSql()} WHERE q.group_id = ? AND (q.status = 'tickets' OR (q.status = 'ended' AND q.final_date >= ?))
      AND s.status IS NOT 'canceled' ORDER BY CASE q.status WHEN 'tickets' THEN 0 ELSE 1 END, q.created_at DESC`,
    values: [groupId, from],
  };
}

type Person = Pick<SignupRow, 'display_name' | 'picked_level' | 'joined_at' | 'partner_id' | 'partner_at' | 'team_name' | 'pair_ok' | 'updated_at'> & { id: string; person_of: string | null; guest_of: string | null };

/** One Pickup tourney as the night code reads a tournament. */
export interface QuickNight {
  row: QuickRow;
  t: TournamentRow;
  signups: SignupRow[];
  tickets: TicketWithName[];
  day: DayRows;
  /** Who each name is (a player, or a guest on a player's spot). */
  who: QuickWho[];
  /** A player's id -> their id in this night. */
  personOf: Map<string, string>;
  /** Their id in this night -> the player behind it (a guest: missing). */
  playerOf: Map<string, string>;
}

/** The game's own court numbers, once it has one for each court this is played on (null: Alex picks them on the card). */
function gameCourtsOf(row: QuickRow): number[] | null {
  const nums = (row.courts === 2 ? [row.now_court, row.now_court2] : [row.now_court]).filter((x): x is number => typeof x === 'number');
  return (row.now_courts === 2 ? 2 : 1) === row.courts && nums.length === row.courts ? nums : null;
}

/**
 * The game was moved, or made longer or shorter, since this was set up: until the first score it follows the game's own date and time (as if it
 * had been set up on the game as it is now). From the first score on the night keeps its plan. The court numbers always follow.
 */
function followGame(row: QuickRow, tz: string): QuickRow {
  if (row.status !== 'tickets' || !row.now_starts || !row.now_ends) return row;
  let out = row;
  const nums = gameCourtsOf(row);
  if (nums) out = { ...out, court_numbers: JSON.stringify(nums) };
  if ((row.now_starts === row.game_starts_at && row.now_ends === row.game_ends_at) || rowsOf<GameRow>(row.games_json, GAME_COLS).some(hasScore)) return out;
  const began = Date.parse((row.format === 'doubles' ? row.teams_at : null) ?? row.created_at);
  const time = timesOf({ starts_at: row.now_starts, ends_at: row.now_ends }, tz, began);
  if (time.minutes < QUICK_MIN_MINUTES) return out;
  return { ...out, final_date: time.date, start_minutes: time.start, minutes: time.minutes, game_starts_at: row.now_starts, game_ends_at: row.now_ends };
}

export function nightFrom(saved: QuickRow, tz: string): QuickNight {
  const row = followGame(saved, tz);
  const people = rowsOf<Person>(row.people_json, PERSON_COLS);
  const signups = people.map(
    (p) => ({ ...p, player_id: p.id, tournament_id: row.id, is_active: 1, status: 'in', approved_level: null, dates: JSON.stringify([row.final_date]), backed_out_at: null, first_level: null, created_at: p.joined_at }) as unknown as SignupRow,
  );
  const tickets = people.map(
    (p) =>
      ({ id: p.id, tournament_id: row.id, player_id: p.id, display_name: p.display_name, signup_status: 'in', place: 'spot', place_at: p.joined_at, price_cents: 0, credit_cents: 0, paid_cents: 0, claim_cents: 0, claim_at: null }) as unknown as TicketWithName,
  );
  const t = {
    id: row.id,
    quick: true,
    group_id: row.group_id,
    name: row.name,
    size: people.length,
    courts: row.courts,
    minutes: row.minutes,
    start_minutes: row.start_minutes,
    ticket_cents: 0,
    champion_credit_cents: 0,
    second_credit_cents: 0,
    offered_dates: JSON.stringify([row.final_date]),
    final_date: row.final_date,
    status: row.status,
    visibility: 'all',
    created_at: row.created_at,
    updated_at: row.updated_at,
    date_picked_at: row.created_at,
    shown_at: row.created_at,
    canceled_at: null,
    format: row.format,
    // The style is decided from the start (nothing to sell, nothing to wait for).
    pay_by: row.created_at,
    format_source: null,
    teams_at: row.teams_at,
    court_numbers: row.court_numbers,
    paused_at: row.paused_at,
    ended_at: row.ended_at,
    award_pick: row.award_pick,
    pick_partner: row.pick_partner,
    // Zip 184: a "Start now" tap counts only for the day it was tapped on. A game moved to another day has not started.
    started_early: row.started_early && todayKey(Date.parse(row.started_early), tz) === row.final_date ? row.started_early : null,
    late_json: row.late_json,
    maybe_json: row.maybe_json,
  } as unknown as TournamentRow;
  return {
    row,
    t,
    signups,
    tickets,
    day: { teams: rowsOf<TeamRow>(row.teams_json, TEAM_COLS).sort((a, b) => a.seat - b.seat), games: rowsOf<GameRow>(row.games_json, GAME_COLS).sort((a, b) => a.num - b.num), ties: rowsOf<TieRow>(row.ties_json, TIE_COLS) },
    who: people.map((p) => ({ name: p.display_name, player: p.person_of, host: p.guest_of })),
    personOf: new Map(people.filter((p) => p.person_of).map((p) => [p.person_of!, p.id])),
    playerOf: new Map(people.filter((p) => p.person_of).map((p) => [p.id, p.person_of!])),
  };
}

const formatOf = (t: TournamentRow): TournamentFormat => (t.format === 'americano' ? 'americano' : 'doubles');
/** Locked doubles and Pick your partner before Start: the teams are drafted, players see nothing yet. */
const isPairing = (n: QuickNight): boolean => n.row.format === 'doubles' && !n.row.teams_at;
const keyOf = (row: Pick<QuickRow, 'format' | 'pick_partner'>): QuickFormat => (row.pick_partner === 1 ? 'partner' : row.format === 'americano' ? 'americano' : 'doubles');
const styleName = (row: Pick<QuickRow, 'format' | 'pick_partner'>): string => QUICK_FORMATS.find((f) => f.key === keyOf(row))!.name;
const hasScore = (g: GameRow): boolean => !g.skipped && !!g.winner;

/** The planned tournaments' reads with the Pickup tourneys' one read after them, for the screen's own trip (either may be missing). */
export function withQuickRead<Row>(tour: TourReads<Row> | null, quick: ReadSpec | null): TourReads<Row> | null {
  if (!quick) return tour;
  const own = tour?.reads.length ?? 0;
  return {
    reads: [...(tour?.reads ?? []), quick],
    from: (all) => ({ ...(tour ? tour.from(all.slice(0, own)) : ({} as ReturnType<TourReads<Row>['from']>)), quick: (all[own]?.results ?? []) as unknown[] }),
  };
}

async function nightById(db: D1Database, groupId: string, tz: string, id: string): Promise<QuickNight | null> {
  const row = await db.prepare(`${nightSql()} WHERE q.id = ? AND q.group_id = ?`).bind(id, groupId).first<QuickRow>();
  return row ? nightFrom(row, tz) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's Home
// ---------------------------------------------------------------------------------------------------------------------

/** The end card without a prize anywhere: no medals, no credit. */
function endViewOf(n: QuickNight, tz: string, nowMs: number): AdminEndView | null {
  const plan = endPlan(n.t as EndRow, formatOf(n.t), n.signups, n.tickets, n.day, tz, nowMs, null);
  if (!plan) return null;
  const { over: _over, money: _money, ...view } = plan.view as AdminEndView & { over?: unknown; money?: unknown };
  void _over;
  void _money;
  return { ...(view as AdminEndView), standings: view.standings.map(({ medal: _m, ...r }) => (void _m, r)) };
}

function adminViewOf(n: QuickNight, tz: string, nowMs: number): AdminQuickView {
  const { t } = n;
  const format = formatOf(t);
  const pairing = isPairing(n);
  const end = pairing ? null : endViewOf(n, tz, nowMs);
  const startsMs = startMsOf(t.final_date!, t.start_minutes, tz);
  // Ratings and team totals, as on a planned tournament: this view is the organizer's only (players get playerQuickFrom, names only).
  const day = format === 'doubles' ? adminDayView(t, format, n.signups, n.tickets, n.day, tz, nowMs) : null;
  // Choosing teams took too long: Start is off with the reason (the server would say the same).
  const late = pairing && n.row.now_starts && n.row.now_ends ? quickProblem(keyOf(n.row), n.signups.length, timesOf({ starts_at: n.row.now_starts, ends_at: n.row.now_ends }, tz, nowMs).minutes) : null;
  const tour: AdminTournamentView = {
    id: t.id,
    name: t.name,
    quick: true,
    ...(gameCourtsOf(n.row) ? { gameCourts: true as const } : {}),
    format,
    formatLocked: true,
    startSet: true,
    styleDecided: true,
    lockedIn: lockedInIds(n.tickets).length,
    status: 'tickets',
    visibility: 'all',
    size: n.signups.length,
    courts: n.row.courts,
    minutes: t.minutes,
    start: t.start_minutes,
    closed: salesClosed(t, tz, nowMs),
    over: nightOver(t, tz, nowMs),
    ...(n.row.pick_partner === 1 ? { pickPartner: true as const } : {}),
    ...(startNowOpen({ ...t, court_numbers: '[1]' }, format, tz, nowMs) ? { startNow: true as const } : {}),
    ...(t.started_early && nightStartMs(t, tz) < startsMs ? { startedEarly: t.started_early } : {}),
    ...(day ? { day: late ? { ...day, canDraft: false, why: late } : day } : { rounds: adminRoundsView(t, n.signups, n.tickets, n.day.games, tz, nowMs) }),
    ...(end ? { end } : {}),
    ticketCents: 0,
    championCreditCents: 0,
    secondCreditCents: 0,
    offeredDates: [t.final_date!],
    finalDate: t.final_date,
    createdAt: t.created_at,
    signups: n.signups.map((s) => ({
      playerId: s.player_id,
      name: s.display_name,
      pickedLevel: s.picked_level,
      level: s.picked_level,
      reviewed: true,
      dates: [t.final_date!],
      at: s.joined_at,
    })),
    backedOut: [],
  } as AdminTournamentView;
  return { id: t.id, sessionId: n.row.session_id, people: n.who, ...(pairing ? { pairing: true as const } : {}), ...(n.day.games.some(hasScore) ? { scored: true as const } : {}), tour };
}

/** The dashboard's `quick`: every Pickup tourney set up or being played (from the rows the screen's own trip read). */
export function adminQuickFrom(rows: unknown[], tz: string, nowMs: number): AdminQuickView[] {
  return (rows as QuickRow[])
    .filter((r) => r.status === 'tickets')
    .flatMap((r) => {
      // One row that cannot be read never takes the organizer's Home with it.
      try {
        const n = nightFrom(r, tz);
        // Never played (no score, or the teams never chosen) and its day is over: nothing to end or keep, so it leaves Home by itself.
        return !n.day.games.some(hasScore) && !onItsDay(n.t, tz, nowMs) ? [] : [adminViewOf(n, tz, nowMs)];
      } catch (err) {
        console.error('pickup tourney', r.id, err);
        return [];
      }
    });
}

// ---------------------------------------------------------------------------------------------------------------------
// A player's Home
// ---------------------------------------------------------------------------------------------------------------------

interface SavedResults {
  rows: ResultSource[];
}
const savedOf = (row: QuickRow): ResultSource[] => {
  try {
    const names = new Map(rowsOf<Person>(row.people_json, PERSON_COLS).map((p) => [p.id, p.display_name]));
    return ((JSON.parse(row.results ?? 'null') as SavedResults | null)?.rows ?? []).filter((r) => r && typeof r.display_name === 'string').map((r) => ({ ...r, display_name: names.get(r.player_id) ?? r.display_name }));
  } catch {
    return [];
  }
};
/** The final board, no medal on anyone. */
const boardOf = (row: QuickRow, personId: string | null) => boardRows(row.format === 'americano' ? 'americano' : 'doubles', savedOf(row), personId).map(({ medal: _m, ...r }) => (void _m, r));

/** On its day (and, for a game that runs past midnight, until an hour after its end). */
function onItsDay(t: TournamentRow, tz: string, nowMs: number): boolean {
  if (todayKey(nowMs, tz) <= t.final_date!) return true;
  return nowMs < startMsOf(t.final_date!, t.start_minutes, tz) + (t.minutes + 60) * 60_000;
}

/**
 * The card a player in a Pickup tourney gets (the planned tournaments' own night screens): from 30 minutes before it starts, the results that
 * night, and nothing the next day. Someone in the game who was left out, or not in the game, gets nothing. Names only: no levels, no money.
 */
export async function playerQuickFrom(ctx: Ctx, group: GroupRow, playerId: string | null, viewAs: boolean, rows: unknown[], pre?: TourPre<ActiveRow>): Promise<PlayerTournamentView | null> {
  if (!playerId) return null;
  const tz = group.timezone;
  for (const row of rows as QuickRow[]) {
    const n = nightFrom(row, tz);
    const me = n.personOf.get(playerId);
    const { t } = n;
    if (!me || isPairing(n) || !onItsDay(t, tz, ctx.nowMs)) continue;
    const format = formatOf(t);
    const base: PlayerTournamentView = {
      id: t.id,
      name: t.name,
      quick: true,
      format,
      status: row.status === 'ended' ? 'ended' : 'tickets',
      start: t.start_minutes,
      minutes: t.minutes,
      startSet: true,
      openDates: [],
      finalDate: t.final_date,
      names: [],
      me: null,
    };
    if (row.status === 'ended') {
      const board = boardOf(row, me);
      if (!row.ended_at || !board.length) continue;
      const done = { ...base, results: { night: true, rows: board } };
      if (format === 'doubles') {
        const day = playerDayView(t, n.signups, n.day, me, tz, ctx.nowMs);
        return day.team ? { ...done, day } : done;
      }
      const day = playerRoundsView(t, n.signups, n.tickets, n.day.games, me, tz, ctx.nowMs, 'final');
      if (!day) return done;
      const standings = board.map((r) => ({
        rank: r.rank,
        name: r.name,
        record: r.record,
        points: r.points ?? 0,
        ...(r.ppg !== undefined ? { ppg: r.ppg } : {}),
        ...(r.tie ? { tie: r.tie } : {}),
        ...(r.me ? { me: true as const } : {}),
        ...(r.out ? { out: true as const } : {}),
      }));
      return { ...done, day: { ...day, standings }, reveal: { tapMs: Date.parse(row.ended_at), players: standings.length } };
    }
    if (format === 'doubles') {
      if (!t.teams_at) continue;
      const day = playerDayView(t, n.signups, n.day, me, tz, ctx.nowMs);
      if (!day.today) continue;
      return { ...base, day };
    }
    const mine = await organizerPhone(ctx, group, playerId, viewAs, async () => (pre?.org ? pre.org.id : organizerIdOf(ctx.db, group)), pre);
    const day = playerRoundsView(t, n.signups, n.tickets, n.day.games, me, tz, ctx.nowMs, mine ? 'live' : 'hidden');
    if (!day?.today) continue;
    return { ...base, day };
  }
  return null;
}

/** GET /api/group and the dashboard when the screen's own trip did not carry the rows (they are read here; none while the switch is off). */
export async function quickRows(ctx: Ctx, group: GroupRow): Promise<unknown[]> {
  if (!(await quickFlags(ctx, group.id)).on) return [];
  const read = quickRead(group.id, ctx.nowMs, group.timezone);
  return ctx.db
    .prepare(read.sql)
    .bind(...read.values)
    .all()
    .then((r) => r.results as unknown[])
    .catch(() => []);
}

// ---------------------------------------------------------------------------------------------------------------------
// Taps
// ---------------------------------------------------------------------------------------------------------------------

/** What a tap on the shared night code carries (Ctx.quick): the row it is about, and the ids. */
export interface QuickCtx {
  t: TournamentRow;
  personOf: ReadonlyMap<string, string>;
  playerOf: ReadonlyMap<string, string>;
}

/** The request as the night code should see it: the quick tables, and this one Pickup tourney as the open tournament. */
const ctxOf = (ctx: Ctx, n: QuickNight): Ctx => ({ ...ctx, db: quickDb(ctx.db), params: { ...ctx.params, id: n.t.id }, quick: { t: n.t, personOf: n.personOf, playerOf: n.playerOf } });

async function openNight(ctx: Ctx, group: GroupRow, id: string): Promise<QuickNight> {
  if (!(await quickFlags(ctx, group.id)).on) throw new HttpError(403, 'quick_off', 'Pickup tourney is switched off.');
  const n = await nightById(ctx.db, group.id, group.timezone, id);
  if (!n || n.row.status !== 'tickets') throw new HttpError(409, 'tournament_changed', LOOK_AGAIN);
  // The game's new time is written down before anything else is, so the first score keeps it.
  await ctx.db
    .prepare("UPDATE quick_tourneys SET final_date = ?, start_minutes = ?, minutes = ?, game_starts_at = ?, game_ends_at = ? WHERE id = ? AND status = 'tickets' AND (game_starts_at <> ? OR game_ends_at <> ?)")
    .bind(n.row.final_date, n.row.start_minutes, n.row.minutes, n.row.game_starts_at, n.row.game_ends_at, id, n.row.game_starts_at, n.row.game_ends_at)
    .run();
  // A "Start now" left over from another day goes, so it can be tapped again on the game's new day.
  if (n.row.started_early && !n.t.started_early)
    await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, START_TASK + id).run();
  return n;
}

async function adminNight(ctx: Ctx): Promise<{ group: GroupRow; n: QuickNight }> {
  const group = await requireAdmin(ctx);
  return { group, n: await openNight(ctx, group, v.id(ctx.params.id, 'tournament')) };
}

/** A route of the planned tournaments that a Pickup tourney's screens also call: a quick id goes to the same code on the quick tables. */
type Handler<B extends unknown[]> = (ctx: Ctx, ...rest: B) => Promise<unknown>;
export const orQuick =
  <B extends unknown[]>(planned: Handler<B>, quick: Handler<B>): Handler<B> =>
  (ctx, ...rest) =>
    isQuickId(ctx.params.id) ? quick(ctx, ...rest) : planned(ctx, ...rest);

/** POST /api/admin/tournament/<quick id>/games: scores, Fix, the Time check, breaks, Pause, Running late, Player left (all as on a planned night). */
export async function quickGames(ctx: Ctx, body: Record<string, unknown>) {
  const { n } = await adminNight(ctx);
  // Start now asks for the courts' numbers on a planned night; a game without them still starts here ("Court 1", "Court 2").
  const t = body.action === 'start' && !n.t.court_numbers ? { ...n.t, court_numbers: JSON.stringify(n.row.courts === 2 ? [1, 2] : [1]) } : n.t;
  return gamesAction(ctxOf(ctx, { ...n, t }), body);
}

/**
 * POST /api/admin/tournament/<quick id>/teams: Draft teams (swap two players, Redo the draw, Start), later a team's name. Start (`publish`) begins
 * the night: now, or with the game when it is not close yet.
 */
export async function quickTeams(ctx: Ctx, body: Record<string, unknown>) {
  const { group, n } = await adminNight(ctx);
  // The planned tournaments' court count and signed up pairs have no meaning here (who plays was picked at the start, the site draws the teams).
  if (body.action === 'count' || body.action === 'pairs') bad('tournament_changed', LOOK_AGAIN);
  // The draw is the same for both formats (a planned Pick your partner has none: its players pair up themselves).
  if (body.action === 'redo' || body.action === 'draft') return teamsAction(ctxOf(ctx, { ...n, t: { ...n.t, pick_partner: null } as TournamentRow }), body);
  if (body.action !== 'publish' || !isPairing(n)) return teamsAction(ctxOf(ctx, n), body);
  // Choosing teams took a while: the time left counts from now.
  const game = await ctx.db.prepare('SELECT starts_at, ends_at FROM sessions WHERE id = ?').bind(n.row.session_id).first<{ starts_at: string; ends_at: string }>();
  if (!game) bad('tournament_changed', LOOK_AGAIN);
  const time = timesOf(game!, group.timezone, ctx.nowMs);
  const why = quickProblem(keyOf(n.row), n.signups.length, time.minutes);
  if (why) bad('cannot_start', why);
  await ctx.db
    .prepare("UPDATE quick_tourneys SET final_date = ?, start_minutes = ?, minutes = ?, game_starts_at = ?, game_ends_at = ?, updated_at = ? WHERE id = ? AND status = 'tickets' AND teams_at IS NULL")
    .bind(time.date, time.start, time.minutes, game!.starts_at, game!.ends_at, ctx.nowIso, n.t.id)
    .run();
  const t = { ...n.t, final_date: time.date, start_minutes: time.start, minutes: time.minutes };
  return teamsAction(ctxOf(ctx, { ...n, t }), body);
}

/**
 * A player's tap on the shared night code (a score, the wheel, a team name): the same handler with the quick tables when the id is a quick one.
 * Any player in the game can enter its score, the first one counts, only the organizer changes it: the planned night's own rules.
 */
export async function playerTap<T>(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>, run: (c: Ctx, w: TournamentActor, b: Record<string, unknown>) => Promise<T>): Promise<T> {
  if (!isQuickId(body.tournamentId)) return run(ctx, who, body);
  if (who.viewAsName && !ctx.env.SANDBOX) throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const n = await openNight(ctx, who.group, v.id(body.tournamentId, 'tournamentId'));
  if (!n.personOf.has(who.playerId) || isPairing(n)) throw new HttpError(404, 'tournament_not_open', 'This tournament is not open.');
  return run(ctxOf(ctx, n), who, body);
}

function timesOf(game: { starts_at: string; ends_at: string }, tz: string, nowMs: number): { date: string; start: number; minutes: number } {
  const p = localParts(Date.parse(game.starts_at), tz);
  const startMs = Date.parse(game.starts_at);
  const start = p.hour * 60 + p.minute;
  const minutes = Math.round((Date.parse(game.ends_at) - startMs) / 60_000);
  return { date: todayKey(startMs, tz), ...quickTimes(start, minutes, start + (nowMs - startMs) / 60_000) };
}

interface SeatRow extends GuestCols {
  player_id: string;
  display_name: string;
  level: number | null;
}

/** Everyone in the game as the setup sheet names them, with who is behind each and the level the fair draw uses (none saved: the middle). */
function peopleOf(seats: readonly SeatRow[]): (QuickPerson & { player: string | null; host: string | null; level: number })[] {
  const bySeat = new Map(seats.map((s) => [s.player_id, s]));
  return quickPeople(seats.map((s) => ({ id: s.player_id, name: s.display_name, guests: guestsInOf(s).map((g) => g.name) }))).map((p) => {
    const host = p.guest ? p.key.slice(0, p.key.indexOf(':')) : null;
    return { ...p, player: host ? null : p.key, host, level: host ? QUICK_MIDDLE_LEVEL : (bySeat.get(p.key)!.level ?? QUICK_MIDDLE_LEVEL) };
  });
}

/**
 * POST /api/admin/quick-tourney { sessionId, format: 'doubles' | 'americano' | 'partner', play: [keys] }: Start on the setup sheet. The game is
 * only read. Americano and Locked doubles begin (now, or with the game when it is not close yet); Pick your partner waits for the teams.
 */
export async function startQuick(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (!(await quickFlags(ctx, group.id)).on) throw new HttpError(403, 'quick_off', 'Pickup tourney is switched off.');
  const sessionId = v.id(body.sessionId, 'sessionId');
  const format = v.oneOf(body.format, 'format', ['doubles', 'americano', 'partner'] as const) as QuickFormat;
  const play = Array.isArray(body.play) && body.play.length <= 40 && body.play.every((x) => typeof x === 'string') ? new Set(body.play as string[]) : null;
  if (!play) throw new HttpError(400, 'invalid_play', 'Pick who plays.');
  const [g, s, open] = await ctx.db.batch([
    ctx.db.prepare('SELECT * FROM sessions WHERE id = ? AND group_id = ?').bind(sessionId, group.id),
    ctx.db
      .prepare(`SELECT sp.*, p.display_name, ${NS_LEVEL_SQL('p.id', 'p.group_id')} AS level FROM session_players sp JOIN players p ON p.id = sp.player_id WHERE sp.session_id = ? AND sp.status = 'confirmed'`)
      .bind(sessionId),
    ctx.db.prepare("SELECT id, format, teams_at FROM quick_tourneys WHERE session_id = ? AND status = 'tickets'").bind(sessionId),
  ]);
  const game = g.results[0] as { starts_at: string; ends_at: string; status: string; courts?: number | null; court?: number | null; court2?: number | null } | undefined;
  if (!game || game.status === 'canceled') bad('game_gone', 'This game is off.');
  const everyone = peopleOf(s.results as unknown as SeatRow[]);
  if (everyone.length < QUICK_MIN_IN) bad('few_in', `Needs ${QUICK_MIN_IN} or more in the game.`);
  const people = everyone.filter((p) => play!.has(p.key));
  if (people.length !== play!.size) bad('game_changed', 'Who is in just changed. Look again.');
  const time = timesOf(game!, group.timezone, ctx.nowMs);
  const why = quickProblem(format, people.length, time.minutes);
  if (why) bad('cannot_start', why);
  const on = open.results[0] as { id: string; format: string; teams_at: string | null } | undefined;
  if (on && !(on.format === 'doubles' && !on.teams_at)) bad('already_on', 'This game already has a Pickup tourney.');

  const id = QUICK_ID + newId().slice(QUICK_ID.length);
  const nowIso = ctx.nowIso;
  const courts = game!.courts === 2 ? 2 : 1;
  const nums = (courts === 2 ? [game!.court, game!.court2] : [game!.court]).filter((x): x is number => typeof x === 'number');
  const ids = people.map((p) => ({ ...p, id: newId() }));
  // Locked doubles and Pick your partner: the fair draw (the planned tournaments' own). Alex swaps on Draft teams, then starts it; the games are
  // made then. Americano has no teams and begins right here.
  let teams: D1PreparedStatement[] = [];
  if (format !== 'americano') {
    const pairs = draftTeams(ids.map((p): DraftPlayer => ({ id: p.id, name: p.name, level: p.level })));
    const list = pairs.map(([a, b], i) => ({ id: newId(), name: TEAM_NAMES[i] ?? `Team ${i + 1}`, a: a.id, b: b.id, pool: null, changed: false, out: null }));
    teams = writeTeamsAndGames(quickDb(ctx.db), { id } as TournamentRow, list, null, 11, nowIso, '1 = 1', []);
  }
  const res = await ctx.db
    .batch([
      // Teams never chosen for this game: started over.
      ...(on ? [ctx.db.prepare("UPDATE quick_tourneys SET status = 'canceled', updated_at = ? WHERE id = ? AND status = 'tickets' AND teams_at IS NULL").bind(nowIso, on.id)] : []),
      ctx.db
        .prepare(
          `INSERT INTO quick_tourneys (id, group_id, session_id, name, format, pick_partner, courts, court_numbers, final_date, start_minutes, minutes, game_starts_at, game_ends_at, teams_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, group.id, sessionId, QUICK.name, format === 'americano' ? 'americano' : 'doubles', format === 'partner' ? 1 : null, courts, nums.length === courts ? JSON.stringify(nums) : null, time.date, time.start, time.minutes, game!.starts_at, game!.ends_at, null, nowIso, nowIso),
      ...ids.map((p) =>
        ctx.db
          .prepare(
            `INSERT INTO quick_people (id, player_id, tournament_id, group_id, person_of, guest_of, display_name, picked_level, dates, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(p.id, p.id, id, group.id, p.player, p.host, p.name, p.level, JSON.stringify([time.date]), nowIso, nowIso, nowIso),
      ),
      ...teams,
    ])
    // Two taps at once: one Pickup tourney per game (the unique index).
    .catch((err: unknown) => (/UNIQUE/i.test(String((err as Error)?.message ?? err)) ? bad('already_on', 'This game already has a Pickup tourney.') : Promise.reject(err)));
  void res;
  await audit(ctx.db, group.id, sessionId, 'quick_tourney_started', { tournament: QUICK.name, style: QUICK_FORMATS.find((f) => f.key === format)!.name, players: people.length }, nowIso);
  return { ok: true, id, ...(format !== 'americano' ? { pairing: true } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The end
// ---------------------------------------------------------------------------------------------------------------------

/** Locked doubles ended before the Final: the teams in the order their games so far put them (both pools together). */
function doublesSoFar(n: QuickNight, tz: string, nowMs: number): ResultSource[] {
  const rows = (adminDayView(n.t, 'doubles', n.signups, n.tickets, n.day, tz, nowMs).standings ?? []).flatMap((g) => g.rows);
  const num = (s: string) => s.split('-').map((x) => Number(x) || 0);
  const chip = (s: string) => Number(s.replace(/[−–]/g, '-').replace(/[^0-9.-]/g, '')) || 0;
  const order = rows.map((r, i) => ({ r, i, w: num(r.record)[0], l: num(r.record)[1] ?? 0 })).sort((x, y) => Number(!!x.r.out) - Number(!!y.r.out) || y.w - x.w || x.l - y.l || chip(y.r.chip) - chip(x.r.chip) || x.i - y.i);
  return order.flatMap(({ r, w, l }, i) => {
    const team = n.day.teams.find((x) => x.name === r.name);
    return [team?.player_a, team?.player_b]
      .filter((x): x is string => !!x)
      .map((pid) => ({
        player_id: pid,
        finish: r.out ? null : i + 1,
        wins: w,
        losses: l,
        points: null,
        team_name: r.name,
        partner_id: (pid === team!.player_a ? team!.player_b : team!.player_a) ?? null,
        display_name: n.signups.find((s) => s.player_id === pid)?.display_name ?? 'A player',
      }));
  });
}

/**
 * POST /api/admin/quick-tourney/:id/end { seen?, early? }: Reveal standings (Americano) or End. Every score in: exactly the standings the card
 * showed (`seen`). `early`: End early, the standings of the games played so far; the rest are not played. Saves the final standings on the row.
 */
export async function endQuick(ctx: Ctx, body: Record<string, unknown>) {
  const { group, n } = await adminNight(ctx);
  if (isPairing(n)) bad('tournament_changed', LOOK_AGAIN);
  const tz = group.timezone;
  const format = formatOf(n.t);
  const early = body.early === true;
  const full = endViewOf(n, tz, ctx.nowMs);
  if (!early && !full) bad('not_ready', format === 'americano' ? 'The last round is not in yet.' : 'The Final is not in yet.');
  if (!early && body.seen !== full!.seen) bad('tournament_changed', LOOK_AGAIN);
  if (early && !n.day.games.some(hasScore)) bad('no_scores', 'No score is in yet.');
  // Ended early: the games still to play are off, then the standings are worked out the same way.
  const night: QuickNight = full ? n : { ...n, day: { ...n.day, games: n.day.games.map((g) => (g.winner || g.skipped ? g : { ...g, skipped: 1, result_by: 'skipped' })) } };
  let rows: ResultSource[];
  if (format === 'doubles' && !full) rows = doublesSoFar(n, tz, ctx.nowMs);
  else {
    const plan = endPlan(night.t as EndRow, format, night.signups, night.tickets, night.day, tz, ctx.nowMs, null);
    if (!plan) bad('not_ready', LOOK_AGAIN);
    const names = new Map(n.signups.map((s) => [s.player_id, s.display_name]));
    const against = new Map(format === 'americano' ? americanoOutcome(night.t, night.signups, night.tickets, night.day.games, tz, ctx.nowMs).table.map((r) => [r.id, r.points - r.diff]) : []);
    rows = plan!.results.map((r) => ({
      player_id: r.playerId,
      finish: r.finish,
      wins: r.wins,
      losses: r.losses,
      points: r.points,
      team_name: r.teamName,
      partner_id: r.partnerId,
      display_name: names.get(r.playerId) ?? 'A player',
      ...(against.has(r.playerId) ? { against: against.get(r.playerId)! } : {}),
    }));
  }
  if (!rows.length) bad('not_ready', LOOK_AGAIN);
  const newest = n.day.games.reduce<string | null>((m, g) => (m === null || g.updated_at > m ? g.updated_at : m), null);
  const [res] = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE quick_tourneys SET status = 'ended', ended_at = ?, ended_early = ?, results = ?, updated_at = ? WHERE id = ? AND status = 'tickets'
           AND (SELECT MAX(g.updated_at) FROM quick_games g WHERE g.tournament_id = quick_tourneys.id) IS ?`,
      )
      .bind(ctx.nowIso, full ? 0 : 1, JSON.stringify({ rows }), ctx.nowIso, n.t.id, newest),
    ctx.db
      .prepare(
        `UPDATE quick_games SET skipped = 1, result_by = 'skipped', updated_at = ? WHERE tournament_id = ? AND winner IS NULL AND skipped = 0
           AND EXISTS (SELECT 1 FROM quick_tourneys q WHERE q.id = quick_games.tournament_id AND q.status = 'ended' AND q.ended_at = ?)`,
      )
      .bind(ctx.nowIso, n.t.id, ctx.nowIso),
  ]);
  if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', LOOK_AGAIN);
  const first = boardOf({ ...n.row, results: JSON.stringify({ rows }) }, null)[0];
  await audit(ctx.db, group.id, n.row.session_id, 'quick_tourney_ended', { tournament: n.t.name, first: first?.name ?? '', early: !full }, ctx.nowIso);
  return { ok: true };
}

/** POST /api/admin/quick-tourney/:id/throw-away: gone from every screen, never in History. The rows stay in the database. */
export async function throwAwayQuick(ctx: Ctx) {
  const { group, n } = await adminNight(ctx);
  const res = await ctx.db.prepare("UPDATE quick_tourneys SET status = 'canceled', updated_at = ? WHERE id = ? AND status = 'tickets'").bind(ctx.nowIso, n.t.id).run();
  if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', LOOK_AGAIN);
  await audit(ctx.db, group.id, n.row.session_id, 'quick_tourney_thrown_away', { tournament: n.t.name }, ctx.nowIso);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// History (its own request, only when the tab opens)
// ---------------------------------------------------------------------------------------------------------------------

export const quickHistoryRead = (ctx: Ctx, groupId: string): ReadSpec => ({
  // The switch is asked inside the read (no row comes back while it is off for this phone), so History makes no trip more.
  sql: `SELECT q.id, q.format, q.pick_partner, q.final_date, q.ended_early, q.results, ${PEOPLE_SQL()} FROM quick_tourneys q WHERE group_id = ? AND status = 'ended' AND (? = 1 OR (? = 1 AND EXISTS (${SWITCH_READ}))) ORDER BY final_date DESC, ended_at DESC`,
  values: [groupId, quickAllowed(ctx.env.QUICK_TOURNEY) && linkOn(ctx) ? 1 : 0, quickAllowed(ctx.env.QUICK_TOURNEY) ? 1 : 0, groupId, QUICK.task],
});
export const quickHistoryFrom = (rows: unknown[]): QuickHistoryRow[] =>
  (rows as QuickRow[]).map((r) => {
    const top = boardOf(r, null)[0];
    return {
      id: r.id,
      date: r.final_date,
      style: styleName(r),
      players: savedOf(r).length,
      ...(r.ended_early ? { early: true as const } : {}),
      first: top ? { name: top.name, ...(top.players?.length ? { players: top.players } : {}) } : null,
    };
  });

/** One finished Pickup tourney with everything its page needs. */
export async function quickFinished(ctx: Ctx, group: Pick<GroupRow, 'id' | 'timezone'>, id: string) {
  const n = await nightById(ctx.db, group.id, group.timezone, id);
  if (!n || n.row.status !== 'ended') throw new HttpError(404, 'not_found', 'This tournament is not in History.');
  return { ...n, results: savedOf(n.row), early: n.row.ended_early === 1 };
}
