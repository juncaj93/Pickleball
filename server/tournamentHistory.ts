// Zip 125 (🎾125.tourney drilldown): GET /api/admin/tournament-history/:id, one finished tournament for History > Tournaments' detail page.
// Organizer only, read only, loaded only when the organizer taps a tournament in the list: ONE database trip (one batch). The list
// (GET /api/admin/tournament-history, server/tournamentEnd.ts tournamentHistory) is unchanged and never carries any of this.
//
// What it reuses (nothing is ranked or priced twice):
//   - the standings: End's saved order through the board's one function (shared/results.ts boardRows), the same rows players see after End and
//     the End card showed; Locked doubles' point difference from doublesOutcome (the End card's "+4 pts"), Americano's points as saved.
//   - the games: the organizer's own night views (server/tournamentDay.ts adminDayView, server/americanoDay.ts adminRoundsView), so a game's
//     labels ("Final · Court 1", "Game A · Court 1") and scores read exactly as on the night's All rounds scoreboard.
//   - the prizes: the ledger rows End wrote (reason 'tour:<id>:champion' / ':second'), who got which finish from the saved results.
// Hidden tournaments stay out (the list's own rule). An old tournament (no games, no scores, no teams) answers with what it has.
import type { Ctx } from './context';
import { requireAdmin } from './auth';
import { quickFinished, quickFlags } from './quick';
import { isQuickId } from '../shared/quickTourney';
import { overWonOf } from '../shared/overachiever';
import { americanoRuleWords } from '../shared/americanoRule';
import { HttpError } from './http';
import * as v from './validate';
import { organizerIdRead } from './repo';
import { organizerOn, type SignupRow, type TournamentRow } from './tournament';
import { NOT_HIDDEN } from './tournamentEnd';
import { adminDayView, doublesOutcome, type DayRows, type GameRow, gamesSqlFor, type TeamRow, type TieRow, teamsSqlFor, tiesSqlFor } from './tournamentDay';
import { adminRoundsView } from './americanoDay';
import { ticketsSqlFor, type TicketWithName } from './tournamentMoney';
import { boardRows, RESULT_AGAINST_SQL, type ResultSource } from '../shared/results';
import { diffLabel } from '../shared/scores';
import { formatName, type TournamentFormat } from '../shared/tournament';
import { PARTNER_NAME } from '../shared/partner';
import {
  americanoDiffs,
  doublesScored,
  type HistoryStanding,
  type PrizeLedgerRow,
  prizeReasons,
  prizesOf,
  type PrizeResult,
  signedNumber,
  type TournamentDetailView,
} from '../shared/tournamentHistory';

/**
 * Zip 135 (Alex, Dec 6): from this date Americano ranks most total points, then point difference, then wins (averages per game when game counts
 * differ). Nights before it were finished under wins (or win %), then total points. Zip 131's wins, then difference, then points (live Dec 6 to
 * Zip 135) finished no Americano night on live, so no night carries it.
 */
const AMERICANO_POINTS_FROM = '2026-12-06';

/**
 * The night's game counts differed (so the table compared per game), counted over EVERY saved row, the way the sort counts them: a player who
 * left is saved with no finish place but was in the table (fresh review, Zip 135: counting only finishers could call a per-game night "total
 * points").
 */
export function americanoUneven(results: readonly { wins: number; losses: number }[]): boolean {
  return new Set(results.map((r) => r.wins + r.losses)).size > 1;
}

/** History's note under an Americano night's standings, in the words of the rule the night was finished under. */
export function americanoNote(uneven: boolean, beforePoints: boolean): string {
  if (beforePoints) return `Ranked by ${uneven ? 'share of games won' : 'wins'}, then total points.`;
  return americanoRuleWords(uneven);
}

type ResultRow = ResultSource & PrizeResult;

/** The tournament's rows, in one batch. Everything but the tournament itself is keyed by its id; the first read decides whether it may be shown. */
function detailReads(ctx: Ctx, groupId: string, id: string, orgRead: { sql: string; values: unknown[] } | null) {
  const db = ctx.db;
  const [champ, second, over] = prizeReasons(id);
  return [
    db.prepare(`SELECT t.* FROM tournaments t WHERE t.id = ? AND t.group_id = ? AND t.status = 'ended' AND ${NOT_HIDDEN}`).bind(id, groupId),
    db
      .prepare(
        `SELECT r.player_id, r.finish, r.wins, r.losses, r.points, r.team_name, r.partner_id, r.medal, r.award, p.display_name, ${RESULT_AGAINST_SQL} FROM tournament_results r
         JOIN players p ON p.id = r.player_id WHERE r.tournament_id = ? ORDER BY r.rowid`,
      )
      .bind(id),
    db.prepare(teamsSqlFor('?')).bind(id),
    db.prepare(gamesSqlFor('?')).bind(id),
    db.prepare(tiesSqlFor('?')).bind(id),
    db.prepare(`SELECT s.*, p.display_name, p.is_active, NULL AS first_level FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? ORDER BY s.joined_at, s.rowid`).bind(id),
    db.prepare(ticketsSqlFor('?')).bind(id),
    db
      // Only the finishers' rows (End credits only them): the player index finds them, never a pass over the group's whole ledger.
      .prepare(
        `SELECT l.player_id, l.amount_cents, l.reason, p.display_name FROM credit_ledger l LEFT JOIN players p ON p.id = l.player_id
         WHERE l.player_id IN (SELECT player_id FROM tournament_results WHERE tournament_id = ?) AND l.group_id = ? AND l.reason IN (?, ?, ?) ORDER BY l.rowid`,
      )
      .bind(id, groupId, champ, second, over),
    ...(orgRead ? [db.prepare(orgRead.sql).bind(...orgRead.values)] : []),
  ];
}

/** What the page is built from. Zip 183: a Quick tourney's comes from its own tables (server/quick.ts), with no ledger and no prizes. */
interface Finished {
  tz: string;
  t: TournamentRow;
  results: ResultRow[];
  day: DayRows;
  signups: SignupRow[];
  tickets: TicketWithName[];
  ledger: PrizeLedgerRow[];
  orgId: string | null;
  quick?: { early: boolean };
}

async function plannedFinished(ctx: Ctx): Promise<Finished> {
  const group = await organizerOn(ctx);
  const id = v.id(ctx.params.id, 'tournament');
  const res = await ctx.db.batch(detailReads(ctx, group.id, id, group.organizer_player_id ? organizerIdRead(group) : null));
  const t = (res[0].results as unknown as TournamentRow[])[0];
  if (!t) throw new HttpError(404, 'not_found', 'This tournament is not in History.');
  const results = res[1].results as unknown as ResultRow[];
  const day: DayRows = { teams: res[2].results as unknown as TeamRow[], games: res[3].results as unknown as GameRow[], ties: res[4].results as unknown as TieRow[] };
  const saved = res[5].results as unknown as SignupRow[];
  // An old tournament kept its results but not its sign-ups: the night's views name players from the sign-ups, so a finisher missing there is
  // added by name only (no level, no ticket), never "A player" on a card.
  const signed = new Set(saved.map((s) => s.player_id));
  const signups: SignupRow[] = [
    ...saved,
    ...results.filter((r) => !signed.has(r.player_id)).map((r) => ({ player_id: r.player_id, display_name: r.display_name, picked_level: null, approved_level: null }) as unknown as SignupRow),
  ];
  const tickets = res[6].results as unknown as TicketWithName[];
  const ledger = res[7].results as unknown as PrizeLedgerRow[];
  // The organizer's own player (server/repo.ts organizerIdOf's two ways, with no trip of its own): the linked player, else the organizer's name.
  const orgName = (group.organizer_name ?? '').trim().toLowerCase();
  const orgId = (res[8]?.results as { id: string }[] | undefined)?.[0]?.id ?? (orgName ? (results.find((r) => r.display_name.trim().toLowerCase() === orgName)?.player_id ?? null) : null);
  return { tz: group.timezone, t, results, day, signups, tickets, ledger, orgId };
}

async function quickOne(ctx: Ctx, id: string): Promise<Finished> {
  const group = await requireAdmin(ctx);
  if (!(await quickFlags(ctx, group.id)).on) throw new HttpError(404, 'not_found', 'This tournament is not in History.');
  const q = await quickFinished(ctx, group.id, id);
  return { tz: group.timezone, t: q.t, results: q.results.map((r) => ({ ...r, medal: 0, award: null }) as unknown as ResultRow), day: q.day, signups: q.signups, tickets: q.tickets, ledger: [], orgId: null, quick: { early: q.early } };
}

export async function tournamentHistoryDetail(ctx: Ctx): Promise<TournamentDetailView> {
  const asked = String(ctx.params.id ?? '');
  const { tz, t, results, day, signups, tickets, ledger, orgId, quick } = await (isQuickId(asked) ? quickOne(ctx, asked) : plannedFinished(ctx));
  const format: TournamentFormat = t.format === 'americano' ? 'americano' : 'doubles';
  const partner = format === 'doubles' && (t as TournamentRow & { pick_partner?: number | null }).pick_partner === 1;

  // The games, through the night's own views. Only rows that were saved: an old night with none says so (never a schedule worked out now).
  let games: TournamentDetailView['games'] = format === 'doubles' ? { kind: 'doubles', list: [] } : { kind: 'americano', list: [], sits: [] };
  let diff: ReadonlyMap<number, number> = new Map();
  try {
    if (format === 'doubles' && day.teams.length && day.games.length) {
      games = { kind: 'doubles', list: adminDayView(t, 'doubles', signups, tickets, day, tz, ctx.nowMs).games };
      diff = doublesOutcome(t, day, tz, ctx.nowMs).diff;
    } else if (format === 'americano' && day.games.some((g) => g.slot_a.includes('+'))) {
      const r = adminRoundsView(t, signups, tickets, day.games, tz, ctx.nowMs);
      games = { kind: 'americano', list: r.games, sits: r.sits };
    }
  } catch {
    // An old row the night's rules cannot read: the page still opens, with the standings and prizes.
    games = format === 'doubles' ? { kind: 'doubles', list: [] } : { kind: 'americano', list: [], sits: [] };
    diff = new Map();
  }
  const scored = games.list.some((g) => g.scoreA !== null && g.scoreB !== null);

  // The standings: End's saved order (the board's one function), the End card's chip, and the other tiebreaker number as a small line.
  // Zip 183: a Quick tourney has no medals, so its page never draws one.
  const medals = boardRows(format, results, null);
  const board = quick ? medals.map(({ medal: _m, ...r }) => (void _m, r as (typeof medals)[number])) : medals;
  let standings: HistoryStanding[];
  if (format === 'doubles') {
    const seatByName = new Map(day.teams.map((x) => [x.name, x.seat]));
    const pointsFor = games.kind === 'doubles' ? doublesScored(games.list) : new Map<number, number>();
    standings = board.map((r) => {
      const seat = seatByName.get(r.name);
      const show = scored && seat !== undefined;
      return {
        name: r.name,
        ...(r.players?.length ? { players: r.players } : {}),
        record: r.record,
        chip: show ? diffLabel(diff.get(seat) ?? 0) : '',
        ...(show ? { detail: `${pointsFor.get(seat) ?? 0} points scored` } : {}),
        ...(r.medal ? { medal: true as const } : {}),
        ...(r.out ? { out: true as const } : {}),
      };
    });
  } else {
    const diffs = games.kind === 'americano' ? americanoDiffs(games.list) : new Map<string, number>();
    // By name (the board's rows carry names); two finishers with one name get no line rather than each other's.
    const seen = new Map<string, number>();
    for (const r of results) seen.set(r.display_name, (seen.get(r.display_name) ?? 0) + 1);
    const idOf = new Map(results.filter((r) => seen.get(r.display_name) === 1).map((r) => [r.display_name, r.player_id]));
    // A night finished before Zip 135 was ranked by wins: its rows keep the record and the points (a PPG column would read out of order).
    const beforePoints = !!t.final_date && t.final_date < AMERICANO_POINTS_FROM;
    standings = board.map((r) => {
      const pid = idOf.get(r.name);
      // Zip 139: points per game with the tiebreak line where two neighbors show the same (the board's one function); the record and the
      // point difference line only for a night without saved scores (nothing per game to show then).
      if (scored && r.ppg !== undefined && !beforePoints) {
        return {
          name: r.name,
          record: r.record,
          // The same row the End card sends (the list shows the PPG, not the chip, when a row has one).
          chip: `${r.points ?? 0} pts`,
          ppg: r.ppg,
          ...(r.tie ? { tie: r.tie } : {}),
          ...(r.medal ? { medal: true as const } : {}),
          ...(r.out ? { out: true as const } : {}),
        };
      }
      return {
        name: r.name,
        record: r.record,
        chip: `${r.points ?? 0} pts`,
        ...(scored && pid !== undefined ? { detail: `${signedNumber(diffs.get(pid) ?? 0)} point difference` } : {}),
        ...(r.medal ? { medal: true as const } : {}),
        ...(r.out ? { out: true as const } : {}),
      };
    });
  }
  const top = medals.find((r) => r.medal);
  // Zip 135 (Alex, Dec 6): Americano ranks by total points, then point difference, then wins; per game when the schedule gave players different
  // game counts (the night's own rule). Earlier nights were finished under wins (or the share of games won), then total points.
  const standingsNote =
    quick?.early && format === 'doubles'
      ? 'Ended early. Ranked by games won, then point difference.'
      : format === 'americano'
      ? americanoNote(americanoUneven(results), !!t.final_date && t.final_date < AMERICANO_POINTS_FROM)
      : `${games.kind === 'doubles' && games.list.some((g) => g.stage === 'third') ? 'The Final and the 3rd place game set the top four.' : 'The Final’s winners first.'} ${scored ? 'W-L and point difference count every game.' : 'W-L counts every game.'}`;
  const gamesNote = !games.list.length ? 'No games were saved for this tournament.' : !scored ? 'Scores were not saved for these games, only who won.' : undefined;
  const { prizes, paidCents } = prizesOf(t.id, results, ledger, orgId, overWonOf((t as { award_pick?: string | null }).award_pick));
  return {
    id: t.id,
    name: t.name,
    date: t.final_date,
    format,
    style: partner ? 'partner' : format,
    styleName: partner ? PARTNER_NAME : formatName(format),
    players: results.length,
    winner: top ? { name: top.name, ...(top.players?.length ? { players: top.players } : {}) } : null,
    standings,
    standingsNote,
    games,
    ...(gamesNote ? { gamesNote } : {}),
    prizes,
    paidCents,
    ...(quick ? { quick: true as const, ...(quick.early ? { early: true as const } : {}) } : {}),
  };
}
