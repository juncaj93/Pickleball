// Zip 58 (🎾58.tourney4), "Tournaments" piece 4 of 4: End tournament (pictures 37 and 41 to 43), the awards (medals and credit), the winners
// banner (the slim ticker, pictures 38 to 40), the one-time congratulations card, medals next to names (26, 28), and each tournament's saved
// results (History > Tournaments, 46; the admin Players sheet's TOURNAMENTS card, 47).
//
// The money: Locked doubles gives each of the two winners the champion credit stored on the tournament ($14 to start; $0 skips it). Americano
// gives 1st place the champion credit and a medal, 2nd place the 2nd place credit (no medal). Each is ONE credit_ledger row, kind 'kept', reason
// 'tour:<tournament id>:champion' or ':second', no game: exactly how the site already keeps tournament credit (shared/credit.ts reads it, the
// credit history says "Tournament champion" or "Tournament 2nd place"). Granted once: the rows are written only by the one batch whose
// random end key landed on the tournament (a double tap or a retry finds the key taken and writes nothing), and migration 0029's unique index
// refuses a second award row for the same player and tournament whatever writes it. The organizer pays the venue and never holds credit (the
// site's rule): an organizer who wins gets the medal, not the credit.
//
// After End tournament the tournament's status is 'ended': it is no open tournament any more, so every tap on its games, teams, results and
// tickets finds nothing open and changes nothing (server/tournament.ts openById and playerTarget), and Home is back to normal.
//
// Who sees what: the ticker, the congratulations and medals reach a player only while the switch is on for them, and only from a tournament
// they could see (Everyone; Only me only on the organizer's own signed-in phone, and never as medals). Levels never reach a player.
import type { Ctx } from './context';
import type { D1Database } from './db';
import { HttpError } from './http';
import { newId } from './crypto';
import * as v from './validate';
import { audit, type GroupRow, organizerIdOf, type ReadSpec } from './repo';
import { formatPrice } from '../shared/money';
import {
  type AdminEndView,
  type AwardPick,
  BANNER_WEEKS,
  bannerLabel,
  DEFAULT_BANNER_WEEKS,
  MAX_PRICE_CENTS,
  placeWord,
  type PlayerTournamentsView,
  type TickerView,
  type TourAwardsView,
  type TournamentFormat,
  type TournamentHistoryView,
  type WinsView,
} from '../shared/tournament';
import { adminRoundsView, americanoOutcome } from './americanoDay';
import { overAtEnd, overCentsOf, overNight, overRowsOf } from './overachiever';
import { namesWords, overPickOf, overSavedOf, type OverWon, overWonOf, withOverPick, withOverWon } from '../shared/overachiever';
import { boardRows } from '../shared/results';
import { diffLabel } from '../shared/scores';
import { type AdminOwedTicket, type CongratsView, courtCentsOf } from '../shared/tournament';
import { revealHolding } from '../shared/reveal';
import { prizesOfRow, readPrizes, withPicks, withPrizes } from '../shared/tournamentPrizes';
import { isOwedClaim, OWED_MARK } from '../shared/tournamentTickets';
import { doublesOutcome, type DayRows, loadDay } from './tournamentDay';
import { KEPT, keptOff, loadTickets, sqlText, ticketBackStatements, type TicketWithName } from './tournamentMoney';
import { logPlayer, organizerOn, openById, realTimes, styleDecided, type SignupRow, todayKey, type TournamentActor, type TournamentRow, tournamentsFlags } from './tournament';
import { requireAdmin } from './auth';
import { quickFlags, quickHistoryFrom, quickHistoryRead } from './quick';
import type { SkillsView } from '../shared/skills';
import { recOf } from '../shared/levelCheck';
import { type ChampionRow, type ChampionsView, championsFrom } from '../shared/champions';
import { organizerSignedIn } from './zip13';
import { ADMIN_COOKIE } from './context';
import { VIEW_ONLY_COOKIE_PREFIX } from './viewOnly';

/** The newest change to any game of the night (End is refused if a result changed after the card was read: review). */
const lastGameChange = (day: DayRows): string | null => day.games.reduce<string | null>((m, g) => (m === null || g.updated_at > m ? g.updated_at : m), null);

/** The ledger reason of an award. */
export const awardReason = (tournamentId: string, award: 'champion' | 'second' | 'overachiever'): string => `tour:${tournamentId}:${award}`;

export type EndRow = TournamentRow & { banner_weeks?: number | null; award_pick?: string | null; end_key?: string | null; ended_at?: string | null; banner_until?: string | null };

function pickOf(t: EndRow): { first?: string; second?: string } {
  try {
    const v = JSON.parse(t.award_pick ?? 'null');
    return v && typeof v === 'object' ? { ...(typeof v.first === 'string' ? { first: v.first } : {}), ...(typeof v.second === 'string' ? { second: v.second } : {}) } : {};
  } catch {
    return {};
  }
}

const weeksOf = (t: EndRow): number => (BANNER_WEEKS as readonly number[]).includes(t.banner_weeks ?? 0) ? t.banner_weeks! : DEFAULT_BANNER_WEEKS;
const plusList = (xs: string[]) => xs.join(' + ');

/** One player's place in the saved results (what End tournament writes). */
interface ResultRow {
  playerId: string;
  finish: number | null;
  wins: number;
  losses: number;
  points: number | null;
  teamName: string | null;
  partnerId: string | null;
  medal: boolean;
  award: 'champion' | 'second' | null;
  creditCents: number;
}

/** What End tournament will do, worked out from the night as it stands: the card, and the rows Confirm writes. */
export interface EndPlan {
  view: AdminEndView;
  results: ResultRow[];
  /** Zip 130: the Overachiever award to pay and record (null: off, or nobody has a score). */
  over: OverWon | null;
}

/** Zip 130: the award End pays, from the stored games and the levels, and its line on the card. */
/**
 * Zip 130: what the card can pass in so the award reads exactly what Confirm reads (every sign-up, as readNight has them, players made inactive
 * since included) and the Americano games the organizer's view already worked out (no second pass on a 5 second refresh).
 */
export interface OverInputs {
  signups?: readonly SignupRow[];
  rounds?: ReturnType<typeof adminRoundsView>;
}

function overOf(t: EndRow, format: TournamentFormat, signups: readonly SignupRow[], tickets: readonly TicketWithName[], day: DayRows, tz: string, nowMs: number, orgId: string | null, given: OverInputs = {}) {
  const cents = overCentsOf(t, format);
  if (cents <= 0) return { over: null, card: {} };
  if (given.signups) signups = given.signups;
  const rounds = format === 'americano' ? (given.rounds ?? adminRoundsView(t, signups, tickets, day.games, tz, nowMs)) : undefined;
  const n = overNight(t, format, signups, tickets, day, tz, nowMs, rounds);
  // Round 2 (Finalize): the organizer's own choice in Edit awards (a player, or nobody) wins over the computed one; a choice no longer in the
  // table (cannot happen once the night is over) falls back to the computed winner.
  const saved = overPickOf(t.award_pick);
  const pick = saved === 'none' || (saved && saved !== orgId && n.table.some((r) => r.id === saved)) ? saved : null;
  const over = overAtEnd(cents, n.table, n.names, orgId, pick, n.left);
  if (!n.table.length) return { over, card: {} };
  const free = over?.winners.find((w) => w.id === orgId)?.name;
  return {
    over,
    card: {
      over: {
        names: over ? namesWords(over.winners.map((w) => w.name)) : '',
        cents,
        avg: over?.avg ?? 0,
        ...(free ? { noCredit: free } : {}),
        rows: overRowsOf(n.table, n.names, orgId, n.left),
        winners: over ? over.winners.map((w) => w.id) : [],
        ...(pick ? { picked: pick } : {}),
      },
    },
  };
}

/**
 * The End card (null until the Final, or every round, is in). `format`: the style the night is played in. `orgId`: the organizer's own player
 * (a medal, never credit).
 */
export function endPlan(t: EndRow, format: TournamentFormat, signups: readonly SignupRow[], tickets: readonly TicketWithName[], day: DayRows, tz: string, nowMs: number, orgId: string | null, over: OverInputs = {}): EndPlan | null {
  if (t.status !== 'tickets' || !t.final_date || !styleDecided(t, nowMs)) return null;
  // Admin speed rule: nothing more is worked out until the rows say the night could be over (the Final has a result, or, Americano, every
  // stored game has one). The full check follows.
  const hasResult = (g: { winner: string | null; claim: string | null; skipped: number }) => !!g.winner || !!g.claim || !!g.skipped;
  if (format === 'doubles' ? !day.games.some((g) => g.stage === 'final' && hasResult(g)) : !day.games.length || !day.games.every(hasResult)) return null;
  const names = new Map<string, string>();
  for (const s of signups) names.set(s.player_id, s.display_name);
  for (const k of tickets) names.set(k.player_id, k.display_name);
  const nameOf = (id: string | null | undefined) => (id ? (names.get(id) ?? 'A player') : 'A player');
  const pick = pickOf(t);
  const weeks = weeksOf(t);
  // Zip 87 (picture 9): the box of the style played (shared/tournamentPrizes.ts). Locked doubles may pay a 2nd place team again (Alex, reversing
  // Zip 83), each player once, never at $0. A row with no saved boxes reads as before: Locked doubles never pays the 2nd place amount saved on it
  // (a voting tournament keeps Americano's amount in case it switches).
  const box = prizesOfRow(t)[format];
  const championCents = box.first;
  const secondCents = box.second;
  // An I paid still waiting: the organizer answers it first (only confirmed money is real; after the end nothing on the ticket can change).
  // Zip 85: a ticket marked Didn't pay after the night started (OWED_MARK) is a debt, not an I paid waiting: it never holds End up.
  const waiting = tickets.filter((k) => k.claim_cents > 0 && !isOwedClaim(k)).map((k) => k.display_name);
  const blocked = waiting.length ? `${waiting.join(', ')} tapped I paid. Confirm or undo it first.` : undefined;
  const credit = (id: string, cents: number) => (id === orgId ? 0 : cents);
  // Zip 130: the Overachiever award (worked out only once the night could be over, like everything here). What the card showed: who and how
  // much, so a score fixed in between is caught by Confirm.
  const ov = overOf(t, format, signups, tickets, day, tz, nowMs, orgId, over);
  const overSeen = ov.over ? [ov.over.cents, ov.over.winners.map((w) => `${w.id}:${w.cents}`).join(',')] : [];

  if (format === 'doubles') {
    if (!t.teams_at) return null;
    const o = doublesOutcome(t, day, tz, nowMs);
    if (!o.ready || o.champion === null) return null;
    const team = (seat: number) => o.teams.find((x) => x.seat === seat);
    const playersOf = (seat: number) => {
      const x = team(seat);
      return x ? [x.player_a, x.player_b].filter((id): id is string => !!id).map(nameOf) : [];
    };
    const asPick = (seat: number): AwardPick => ({ key: String(seat), name: team(seat)?.name ?? `Team ${seat}`, players: playersOf(seat) });
    const seatOf = (k: string | undefined): number | null => (k && team(Number(k)) && !o.out.has(Number(k)) ? Number(k) : null);
    const firstSeat = seatOf(pick.first) ?? o.champion;
    // Zip 87: a 2nd place team only while its credit is above $0 (Edit awards can change it, like Americano's): the Final's runner-up, or the
    // next team in the Final's order when 1st was moved, so the Final's winner is never saved below the team it beat (Zip 82's review rule).
    const pickedSecond = seatOf(pick.second);
    const secondSeat =
      secondCents > 0 ? (pickedSecond !== null && pickedSecond !== firstSeat ? pickedSecond : (o.order.find((x) => x !== firstSeat && !o.out.has(x)) ?? null)) : null;
    const champ = asPick(o.champion);
    const done = {
      kicker: 'Final is done',
      title: `${champ.name} won`,
      sub: o.runnerUp !== null ? `${plusList(champ.players!)} beat ${asPick(o.runnerUp).name} (${plusList(playersOf(o.runnerUp))}).` : `${plusList(champ.players!)} won the Final.`,
    };
    const winners = [team(firstSeat)?.player_a, team(firstSeat)?.player_b].filter((id): id is string => !!id);
    const seconds = secondSeat === null ? [] : [team(secondSeat)?.player_a, team(secondSeat)?.player_b].filter((id): id is string => !!id);
    const order = [firstSeat, ...(secondSeat !== null ? [secondSeat] : []), ...o.order.filter((s) => s !== firstSeat && s !== secondSeat)];
    const results: ResultRow[] = [];
    for (const x of o.teams) {
      const finish = o.out.has(x.seat) ? null : order.indexOf(x.seat) + 1 || null;
      const rec = o.record.get(x.seat) ?? { wins: 0, losses: 0 };
      for (const [id, partner] of [
        [x.player_a, x.player_b],
        [x.player_b, x.player_a],
      ] as [string | null, string | null][]) {
        if (!id) continue;
        const won = x.seat === firstSeat;
        const second = !won && x.seat === secondSeat;
        results.push({
          playerId: id,
          finish,
          wins: rec.wins,
          losses: rec.losses,
          points: null,
          teamName: x.name,
          partnerId: partner,
          medal: won,
          award: won ? 'champion' : second ? 'second' : null,
          creditCents: won ? credit(id, championCents) : second ? credit(id, secondCents) : 0,
        });
      }
    }
    const org = winners.find((id) => id === orgId);
    const orgSecond = seconds.find((id) => id === orgId);
    // Zip 82: the final order of the teams, exactly the board players see after End (shared/results.ts boardRows over the rows End saves), with
    // each team's point difference.
    const board = boardRows(
      'doubles',
      results.map((r) => ({ player_id: r.playerId, finish: r.finish, wins: r.wins, losses: r.losses, points: null, display_name: nameOf(r.playerId), team_name: r.teamName, partner_id: r.partnerId })),
      null,
    );
    const seatByName = new Map(o.teams.map((x) => [x.name, x.seat]));
    return {
      view: {
        format,
        hero: 'Final',
        done,
        first: asPick(firstSeat),
        second: secondSeat !== null ? asPick(secondSeat) : null,
        third: o.third !== null && o.third !== firstSeat && o.third !== secondSeat ? asPick(o.third) : null,
        championCents,
        secondCents,
        weeks,
        choices: o.teams.filter((x) => !o.out.has(x.seat)).map((x) => asPick(x.seat)),
        ...(org && championCents > 0 ? { noCredit: nameOf(org) } : orgSecond ? { noCredit: nameOf(orgSecond) } : {}),
        ...(blocked ? { blocked } : {}),
        seen: JSON.stringify([String(firstSeat), secondSeat === null ? null : String(secondSeat), championCents, secondCents, weeks, ...overSeen]),
        ...ov.card,
        standings: board.map((r) => {
          const seat = seatByName.get(r.name);
          return {
            name: r.name,
            ...(r.players?.length ? { players: r.players } : {}),
            record: r.record,
            chip: diffLabel(seat !== undefined ? (o.diff.get(seat) ?? 0) : 0),
            ...(r.medal ? { medal: true as const } : {}),
            ...(r.out ? { out: true as const } : {}),
          };
        }),
        money: nightMoney(t, tickets, day),
      },
      results,
      over: ov.over,
    };
  }

  // Americano: the points table.
  const o = americanoOutcome(t, signups, tickets, day.games, tz, nowMs);
  if (!o.ready || o.table.length < 2) return null;
  const ids = o.table.map((r) => r.id);
  // Zip 195 (Alex): a player who left early is never suggested. They stay on the board, and Edit awards can still pick them.
  const suggest = [...ids.filter((x) => !o.gone.has(x)), ...ids.filter((x) => o.gone.has(x))];
  const firstId = pick.first && ids.includes(pick.first) ? pick.first : suggest[0];
  const secondId = pick.second && ids.includes(pick.second) && pick.second !== firstId ? pick.second : suggest.find((x) => x !== firstId)!;
  const order = [firstId, secondId, ...suggest.filter((x) => x !== firstId && x !== secondId)];
  const asPick = (id: string): AwardPick => ({ key: id, name: nameOf(id) });
  const results: ResultRow[] = o.table.map((r) => ({
    playerId: r.id,
    finish: o.gone.has(r.id) && r.id !== firstId && r.id !== secondId ? null : order.indexOf(r.id) + 1,
    wins: r.wins,
    losses: r.losses,
    points: r.points,
    teamName: null,
    partnerId: null,
    medal: r.id === firstId,
    award: r.id === firstId ? 'champion' : r.id === secondId ? 'second' : null,
    creditCents: r.id === firstId ? credit(r.id, championCents) : r.id === secondId ? credit(r.id, secondCents) : 0,
  }));
  const org = [firstId, secondId].find((id) => id === orgId && (id === firstId ? championCents : secondCents) > 0);
  return {
    view: {
      format,
      hero: `Round ${o.rounds} of ${o.rounds}`,
      done: { kicker: `Round ${o.rounds} is done`, title: `${nameOf(suggest[0])} finished first`, sub: `${nameOf(suggest[1])} was second.` },
      first: asPick(firstId),
      second: asPick(secondId),
      third: null,
      championCents,
      secondCents,
      weeks,
      choices: ids.map(asPick),
      ...(org ? { noCredit: nameOf(org) } : {}),
      ...(blocked ? { blocked } : {}),
      seen: JSON.stringify([firstId, secondId, championCents, secondCents, weeks, ...overSeen]),
      ...ov.card,
      // Zip 82: exactly the reveal board (shared/results.ts boardRows over the rows End will save, the board's one function), the gold medal on
      // 1st only.
      // Zip 139: points per game and the tiebreak line (the table's own points against, as the board reads them from the games after End).
      standings: boardRows(
        'americano',
        results.map((r) => ({
          player_id: r.playerId,
          finish: r.finish,
          wins: r.wins,
          losses: r.losses,
          points: r.points,
          display_name: nameOf(r.playerId),
          against: (r.points ?? 0) - (o.table.find((x) => x.id === r.playerId)?.diff ?? 0),
        })),
        null,
      ).map((r) => ({
        name: r.name,
        record: r.record,
        chip: `${r.points ?? 0} pts`,
        ...(r.ppg !== undefined ? { ppg: r.ppg } : {}),
        ...(r.tie ? { tie: r.tie } : {}),
        ...(r.medal ? { medal: true as const } : {}),
        ...(r.out ? { out: true as const } : {}),
      })),
      money: nightMoney(t, tickets, day),
    },
    results,
    over: ov.over,
  };
}

/**
 * Zip 82: the night's real money, as Money > Totals counts it (server/money.ts monthTournamentsRead and tournamentsOf): tickets in (credit used
 * and cash confirmed, on tickets with a price) and the courts (the court rate x courts x the final hours). From the rows already read.
 */
export function nightMoney(t: TournamentRow, tickets: readonly TicketWithName[], day: DayRows): { ticketsCents: number; courtCents: number } {
  // Review: only the money that STAYS after End (as Totals reads it then): a spot, a kept late drop, or a standby who took over on a team.
  // An unused standby hold goes back as credit at End (writeEnd), so it never counts.
  const onTeam = new Set(t.teams_at ? day.teams.flatMap((x) => [x.player_a, x.player_b]).filter((id): id is string => !!id) : []);
  const stays = (k: TicketWithName) => k.place === 'spot' || k.signup_status === KEPT || onTeam.has(k.player_id);
  const ticketsCents = tickets.filter((k) => k.price_cents > 0 && stays(k)).reduce((a, k) => a + (Number(k.credit_cents) || 0) + (Number(k.paid_cents) || 0), 0);
  const courts = Math.max(1, Math.min(4, Number(t.courts) || 1));
  return { ticketsCents, courtCents: courtCentsOf({ courts, minutes: realTimes(t).minutes }) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's taps: Edit awards (Save), Confirm winners and end
// ---------------------------------------------------------------------------------------------------------------------

const bad = (code: string, message: string): never => {
  throw new HttpError(409, code, message);
};

function cents(raw: unknown, label: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PRICE_CENTS || n % 100 !== 0) throw new HttpError(400, 'invalid_cents', `${label}: whole dollars from $0 to ${formatPrice(MAX_PRICE_CENTS)}.`);
  return n;
}

/** Everything End tournament needs, read fresh for a write. */
export async function readNight(ctx: Ctx, t: TournamentRow) {
  const db = ctx.db;
  const [s] = await db.batch([
    db.prepare(`SELECT s.*, p.display_name, p.is_active, NULL AS first_level FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? ORDER BY s.joined_at, s.rowid`).bind(t.id),
  ]);
  const tickets = await loadTickets(db, t.id);
  const day = await loadDay(db, t.id);
  return { signups: s.results as unknown as SignupRow[], tickets, day };
}

/** The style the night is played in (the stored one: the night has started, so it no longer switches). */
const formatOf = (t: TournamentRow): TournamentFormat => (t.format === 'americano' ? 'americano' : 'doubles');

/**
 * POST /api/admin/tournament/:id/awards { action, ... }: the organizer's End tournament card.
 *   save { first, second?, championCents, secondCents?, weeks }   Edit awards: the winners (Change), the credit amounts, the banner (1 to 4 weeks)
 *   end { seen }                                                    Confirm winners and end: medals, credit, the banner, results saved, all locked
 */
export async function awardsAction(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = (await openById(ctx, group)) as EndRow;
  const action = v.oneOf(body.action, 'action', ['save', 'end'] as const);
  const night = await readNight(ctx, t);
  const orgId = await organizerIdOf(ctx.db, group);
  const plan = endPlan(t, formatOf(t), night.signups, night.tickets, night.day, group.timezone, ctx.nowMs, orgId);
  if (!plan) bad('not_ready', formatOf(t) === 'americano' ? 'The last round is not in yet.' : 'The Final is not in yet.');
  const view = plan!.view;
  const nowIso = ctx.nowIso;

  if (action === 'save') {
    const keys = view.choices.map((c) => c.key);
    const first = typeof body.first === 'string' && keys.includes(body.first) ? body.first : bad('invalid_pick', 'Pick the winners again.');
    // Zip 87 (picture 9): Edit awards sends both styles' boxes (the Prizes sheet's); an older screen sends the amounts of the style played.
    const sent = body.prizes === undefined ? null : readPrizes(body.prizes);
    if (body.prizes !== undefined && !sent) throw new HttpError(400, 'invalid_cents', 'Type whole dollars for each prize ($0 to skip it).');
    const had = prizesOfRow(t);
    const doubles = view.format === 'doubles';
    const champion = sent ? sent[view.format].first : cents(body.championCents, doubles ? 'Credit for each winner' : '1st place credit');
    const secondCents = sent
      ? sent[view.format].second
      : !doubles
        ? cents(body.secondCents, '2nd place credit')
        : body.secondCents !== undefined
          ? cents(body.secondCents, '2nd place credit for each')
          : had.doubles.second;
    const boxes = sent ?? { doubles: had.doubles, americano: had.americano, [view.format]: { first: champion, second: secondCents } };
    // 2nd place: Americano always picks one; Locked doubles only while its 2nd place credit is above $0 (Zip 87; left out: the saved pick, or the
    // Final's runner-up).
    const second = !doubles
      ? typeof body.second === 'string' && keys.includes(body.second) && body.second !== first
        ? body.second
        : bad('invalid_pick', 'Pick 2nd place again.')
      : secondCents > 0 && typeof body.second === 'string'
        ? keys.includes(body.second) && body.second !== first
          ? body.second
          : bad('invalid_pick', 'Pick 2nd place again.')
        : null;
    const weeks = Number(body.weeks);
    if (!(BANNER_WEEKS as readonly number[]).includes(weeks)) throw new HttpError(400, 'invalid_weeks', 'Pick 1 to 4 weeks.');
    // Round 2 (Finalize): the Overachiever winner, only when this save sends one: a player of the list (never the organizer: he is skipped),
    // 'none' (nobody gets it) or null (back to the computed winner). What is saved here is what End pays and records.
    const overKeys = view.over?.rows.map((r) => r.key) ?? [];
    const overPick =
      body.overPick === undefined
        ? undefined
        : body.overPick === null
          ? null
          : body.overPick === 'none' || (typeof body.overPick === 'string' && overKeys.includes(body.overPick) && body.overPick !== orgId)
            ? (body.overPick as string)
            : bad('invalid_pick', 'Pick the Overachiever again.');
    const pickJson = (() => {
      const j = withPrizes(withPicks(t.award_pick, { first, second }), boxes);
      return overPick === undefined ? j : withOverPick(j, overPick);
    })();
    const res = await ctx.db
      .prepare(
        "UPDATE tournaments SET champion_credit_cents = ?, second_credit_cents = ?, banner_weeks = ?, award_pick = ?, updated_at = ? WHERE id = ? AND status = 'tickets' AND end_key IS NULL AND award_pick IS ?",
      )
      // Zip 130 (round 2, review): the award settings as read (a swap written in between is never lost: "look again").
      .bind(champion, secondCents, weeks, pickJson, nowIso, t.id, t.award_pick ?? null)
      .run();
    if ((res.meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
    const nameOf = (k: string | null) => view.choices.find((c) => c.key === k)?.name ?? '';
    const words = [
      !doubles ? `1st ${nameOf(first)}, 2nd ${nameOf(second)}` : `winners ${nameOf(first)}${second ? `, 2nd ${nameOf(second)}` : ''}`,
      `${formatPrice(champion)}${!doubles ? ` and ${formatPrice(secondCents)}` : secondCents > 0 ? ` and ${formatPrice(secondCents)} each` : ' each'}`,
      `banner ${bannerLabel(weeks)}`,
      // Zip 130: the Overachiever amount, when this save changed it.
      ...('over' in boxes && typeof boxes.over === 'number' && boxes.over !== overSavedOf(t.award_pick) ? [boxes.over > 0 ? `Overachiever award ${formatPrice(boxes.over)}` : 'Overachiever award off'] : []),
      // Round 2: the Overachiever winner, when this save changed it.
      ...(overPick !== undefined && overPick !== overPickOf(t.award_pick)
        ? [
            overPick === null
              ? 'Overachiever award to the top player'
              : overPick === 'none'
                ? 'Overachiever award to nobody'
                : `Overachiever award to ${view.over?.rows.find((r) => r.key === overPick)?.name ?? 'a player'}`,
          ]
        : []),
    ].join(', ');
    await audit(ctx.db, group.id, null, 'tournament_awards', { tournament: t.name, words }, nowIso);
    return { ok: true };
  }

  // end: exactly what the card showed, nothing waiting.
  if (view.blocked) bad('claim_waiting', view.blocked);
  if (body.seen !== view.seen) bad('tournament_changed', 'This just changed. Look again.');
  return writeEnd(ctx, group, t, night, plan!);
}

/**
 * Confirm winners and end: ONE all-or-nothing batch. The tournament takes a fresh random end key and becomes 'ended'; every other row (the
 * saved results, the award credit, unused standby holds back as credit) is written only by the batch whose key landed, so a double tap or a
 * retry writes nothing more. Also used by the preview's Tournament test page ("Tournament ended"), so it runs exactly this code.
 */
export async function writeEnd(ctx: Ctx, group: GroupRow, t: EndRow, night: Awaited<ReturnType<typeof readNight>>, plan: EndPlan) {
  const view = plan.view;
  const nowIso = ctx.nowIso;
  const key = newId();
  const weeks = view.weeks;
  const until = new Date(ctx.nowMs + weeks * 7 * 86_400_000).toISOString();
  const mine = `(SELECT end_key FROM tournaments WHERE id = ${sqlText(t.id)}) = ${sqlText(key)}`;
  const levels = new Map(night.signups.map((s) => [s.player_id, s]));
  // Unused holds (standby that never got a spot) come back as credit now, as they would at the end of the night: the tournament is over. A
  // standby player who took over on a team played for their hold (Zip 57), so theirs never comes back.
  const played = t.teams_at
    ? (x: string) => ` AND NOT EXISTS (SELECT 1 FROM tournament_teams tm WHERE tm.tournament_id = ${x}.tournament_id AND (tm.player_a = ${x}.player_id OR tm.player_b = ${x}.player_id))`
    : () => '';
  // Zip 70: a kept late drop's money stays with the night (never an unused hold).
  const when = (x: string) => `(${x}.place <> 'spot' AND NOT ${keptOff(x)} AND EXISTS (SELECT 1 FROM tournaments tt WHERE tt.id = ${x}.tournament_id AND tt.end_key = ${sqlText(key)})${played(x)})`;
  const awards = plan.results.filter((r) => r.award && r.creditCents > 0);
  // Zip 130: the Overachiever award, recorded with the award settings (History and the players' line read it from there) and paid like the
  // champion's credit (one 'kept' row each, reason 'tour:<id>:overachiever'; a shared award is split; the organizer's share is 0, no row).
  const overPick = plan.over ? withOverWon(t.award_pick, plan.over) : (t.award_pick ?? null);
  const overPaid = plan.over ? plan.over.winners.filter((w) => w.cents > 0) : [];
  const statements = [
    ctx.db
      .prepare(
        `UPDATE tournaments SET status = 'ended', ended_at = ?, end_key = ?, banner_until = ?, updated_at = ?, award_pick = ?
         WHERE id = ? AND status = 'tickets' AND end_key IS NULL AND champion_credit_cents = ? AND COALESCE(second_credit_cents, 0) = ? AND COALESCE(banner_weeks, ?) = ?
           AND award_pick IS ?
           AND (SELECT MAX(updated_at) FROM tournament_games WHERE tournament_id = tournaments.id) IS ?`,
      )
      // Zip 87: the columns and the award settings exactly as read (the boxes the card paid by live in award_pick; nothing changed in between).
      .bind(nowIso, key, until, nowIso, overPick, t.id, t.champion_credit_cents, t.second_credit_cents ?? 0, DEFAULT_BANNER_WEEKS, weeks, t.award_pick ?? null, lastGameChange(night.day)),
    ...plan.results.map((r) =>
      ctx.db
        .prepare(
          `INSERT INTO tournament_results (id, tournament_id, player_id, finish, wins, losses, points, team_name, partner_id, picked_level, approved_level, medal, award, credit_cents, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${mine}`,
        )
        .bind(
          newId(),
          t.id,
          r.playerId,
          r.finish,
          r.wins,
          r.losses,
          r.points,
          r.teamName,
          r.partnerId,
          levels.get(r.playerId)?.picked_level ?? null,
          levels.get(r.playerId)?.approved_level ?? null,
          r.medal ? 1 : 0,
          r.award,
          r.creditCents,
          nowIso,
        ),
    ),
    // The award credit: one 'kept' row each (no game), the site's own pot. The unique index refuses a second one for this tournament.
    ...awards.map((r) =>
      ctx.db
        .prepare(`INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) SELECT ?, ?, ?, 'kept', ?, 0, NULL, ?, ? WHERE ${mine}`)
        .bind(newId(), group.id, r.playerId, r.creditCents, nowIso, awardReason(t.id, r.award!)),
    ),
    ...overPaid.map((w) =>
      ctx.db
        .prepare(`INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) SELECT ?, ?, ?, 'kept', ?, 0, NULL, ?, ? WHERE ${mine}`)
        .bind(newId(), group.id, w.id, w.cents, nowIso, awardReason(t.id, 'overachiever')),
    ),
    ...ticketBackStatements(ctx.db, { groupId: group.id, tournamentId: t.id, playerId: null, why: 'unused', endedReason: 'canceled', nowIso, when }),
  ];
  const res = await ctx.db.batch(statements);
  if ((res[0].meta?.changes ?? 0) === 0) bad('tournament_changed', 'This just changed. Look again.');
  const nameOf = (id: string) => night.signups.find((s) => s.player_id === id)?.display_name ?? night.tickets.find((k) => k.player_id === id)?.display_name ?? 'A player';
  const words =
    view.format === 'americano'
      ? `1st ${view.first.name} (medal${awards.find((r) => r.award === 'champion') ? `, ${formatPrice(view.championCents)}` : ''}), 2nd ${view.second?.name ?? ''}${awards.find((r) => r.award === 'second') ? ` (${formatPrice(view.secondCents)})` : ''}`
      : `${view.first.name} (${(view.first.players ?? []).join(' + ')}), a medal each${awards.length ? `, ${awards.map((r) => `${nameOf(r.playerId)} ${formatPrice(r.creditCents)}`).join(', ')}` : ''}`;
  const overWords = plan.over ? `, Overachiever award ${namesWords(plan.over.winners.map((w) => w.name))} (${formatPrice(plan.over.cents)})` : '';
  await audit(
    ctx.db,
    group.id,
    null,
    'tournament_ended',
    { tournament: t.name, words: `${words}${overWords}, banner ${bannerLabel(weeks)}`, creditCents: awards.reduce((s, r) => s + r.creditCents, 0) + overPaid.reduce((s, w) => s + w.cents, 0) },
    nowIso,
  );
  return { ok: true, granted: [...awards.map((r) => ({ playerId: r.playerId, cents: r.creditCents })), ...overPaid.map((w) => ({ playerId: w.id, cents: w.cents }))] };
}

// ---------------------------------------------------------------------------------------------------------------------
// A player's Home after the end: the ticker, the congratulations card, medals
// ---------------------------------------------------------------------------------------------------------------------

/** The three small reads (in the screen's own batch while the switch is on): the banners up now, their winners, and every medal. */
/** Zip 130 round 3: the result row is one of the Overachiever's winners as End recorded them (their row carries the prize card's Nice). */
const OVER_WINNER_SQL = `SELECT 1 FROM tournaments ot, json_each(CASE WHEN json_valid(ot.award_pick) THEN ot.award_pick ELSE '{}' END, '$.overWon.winners') ow
  WHERE ot.id = r.tournament_id AND ow.type = 'object' AND json_extract(ow.value, '$.id') = r.player_id AND COALESCE(json_extract(ow.value, '$.cents'), 0) > 0`;

export function awardsReads(groupId: string, nowMs: number): ReadSpec[] {
  const now = new Date(nowMs).toISOString();
  return [
    {
      // Zip 130 round 3: award_pick too (the Overachiever End recorded: the winner's prize card, and the longer hold of a night that has one).
      sql: "SELECT id, name, format, visibility, ended_at, award_pick FROM tournaments WHERE group_id = ? AND status = 'ended' AND banner_until > ? ORDER BY ended_at DESC, id LIMIT 3",
      values: [groupId, now],
    },
    {
      sql: `SELECT r.tournament_id, r.player_id, r.award, r.medal, r.team_name, r.credit_cents, r.seen_at, p.display_name FROM tournament_results r JOIN players p ON p.id = r.player_id
            WHERE (r.award IS NOT NULL OR EXISTS (${OVER_WINNER_SQL})) AND r.tournament_id IN (SELECT id FROM tournaments WHERE group_id = ? AND status = 'ended' AND banner_until > ?) ORDER BY r.rowid`,
      values: [groupId, now],
    },
    {
      // Medals are permanent and count across tournaments; only from tournaments everyone could see.
      sql: `SELECT p.display_name AS name, COUNT(*) AS n FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id JOIN players p ON p.id = r.player_id
            WHERE t.group_id = ? AND t.status = 'ended' AND t.visibility = 'all' AND r.medal = 1 GROUP BY r.player_id ORDER BY p.display_name`,
      values: [groupId],
    },
  ];
}

export interface AwardsPre {
  banners: { id: string; name: string; format: string; visibility: string; ended_at: string; award_pick?: string | null }[];
  /** `award` is null on a row that is only an Overachiever's (round 3). */
  winners: { tournament_id: string; player_id: string; award: string | null; medal: number; team_name: string | null; credit_cents: number; seen_at: string | null; display_name: string }[];
  medals: { name: string; n: number }[];
}

export const awardsFrom = (res: { results?: unknown[] }[]): AwardsPre => ({
  banners: (res[0]?.results ?? []) as AwardsPre['banners'],
  winners: (res[1]?.results ?? []) as AwardsPre['winners'],
  medals: (res[2]?.results ?? []) as AwardsPre['medals'],
});

async function readAwards(db: D1Database, groupId: string, nowMs: number): Promise<AwardsPre> {
  try {
    const reads = awardsReads(groupId, nowMs);
    return awardsFrom(await db.batch(reads.map((r) => db.prepare(r.sql).bind(...r.values))));
  } catch {
    return { banners: [], winners: [], medals: [] };
  }
}

/**
 * Zip 77: an Americano night whose reveal is still playing (REVEAL_HOLD_MS from Reveal standings, on the server's clock) keeps its ticker, its
 * congratulations card and its medals back, so nothing at the top of Home tells the winner before the board does. Then they come at the next
 * check, as before (the change stamp carries them, so the moment the hold ends is a change).
 */
export function withoutRevealing(a: AwardsPre, nowMs: number): AwardsPre {
  // Zip 130 round 3: a night with an Overachiever holds until its secondary reveal is over too (the winner's prize card shows it).
  const held = new Set(a.banners.filter((b) => b.format === 'americano' && revealHolding(b.ended_at, nowMs, hasOverWinner(b.award_pick))).map((b) => b.id));
  if (!held.size) return a;
  const medals = a.medals.map((m) => ({ ...m }));
  // The medal counts are of tournaments everyone could see (awardsReads), so only those give one back.
  const heldPublic = new Set(a.banners.filter((b) => held.has(b.id) && b.visibility === 'all').map((b) => b.id));
  for (const w of a.winners) {
    if (!heldPublic.has(w.tournament_id) || !w.medal) continue;
    const m = medals.find((x) => x.name === w.display_name);
    if (m) m.n = Number(m.n) - 1;
  }
  return {
    banners: a.banners.filter((b) => !held.has(b.id)),
    winners: a.winners.filter((w) => !held.has(w.tournament_id)),
    medals: medals.filter((m) => Number(m.n) > 0),
  };
}

/** Zip 130 round 3: End recorded an Overachiever who got credit. */
const hasOverWinner = (awardPick: string | null | undefined): boolean => !!overWonOf(awardPick)?.winners.some((w) => w.cents > 0);

/** Only me: the organizer's own player on the organizer's own signed-in phone (or the organizer's View as of their own player). */
async function onlyMeOk(ctx: Ctx, group: GroupRow, playerId: string, viewAs: boolean): Promise<boolean> {
  if (playerId !== (await organizerIdOf(ctx.db, group))) return false;
  if (viewAs) return true;
  const token = ctx.cookies[ADMIN_COOKIE];
  if (!token || token.startsWith(VIEW_ONLY_COOKIE_PREFIX)) return false;
  return organizerSignedIn(ctx, group.id);
}

/**
 * GET /api/group `tourAwards`: the ticker (the newest tournament whose banner is still up), this player's congratulations card (until Nice), and
 * medals by name. Null when there is nothing (the answer then has no key at all) or the switch is off for this phone.
 */
export async function playerAwardsFor(ctx: Ctx, group: GroupRow, playerId: string | null, viewAs: boolean, pre?: AwardsPre): Promise<TourAwardsView | null> {
  if (!playerId) return null;
  if (!pre && !(await tournamentsFlags(ctx, group.id)).on) return null;
  const a = withoutRevealing(pre ?? (await readAwards(ctx.db, group.id, ctx.nowMs)), ctx.nowMs);
  if (!a.banners.length && !a.medals.length) return null;
  const meOk = a.banners.some((b) => b.visibility !== 'all') ? await onlyMeOk(ctx, group, playerId, viewAs) : false;
  const banners = a.banners.filter((b) => b.visibility === 'all' || meOk);
  const medals: Record<string, number> = {};
  for (const m of a.medals) medals[m.name] = Number(m.n);
  const medalsOf = (name: string) => Math.max(1, medals[name] ?? 0);
  const out: TourAwardsView = {};
  const b = banners[0];
  if (b) {
    const ws = a.winners.filter((w) => w.tournament_id === b.id);
    const champs = ws.filter((w) => w.award === 'champion');
    const second = ws.find((w) => w.award === 'second');
    const ticker: TickerView =
      b.format === 'americano'
        ? {
            key: `ticker:${b.id}`,
            name: b.name,
            format: 'americano',
            ...(champs[0] ? { winner: { name: champs[0].display_name, medals: medalsOf(champs[0].display_name) } } : {}),
            ...(second ? { runnerUp: { name: second.display_name, medals: medals[second.display_name] ?? 0 } } : {}),
          }
        : {
            key: `ticker:${b.id}`,
            name: b.name,
            format: 'doubles',
            champions: { team: champs[0]?.team_name ?? '', players: champs.map((w) => ({ name: w.display_name, medals: medalsOf(w.display_name) })) },
          };
    out.ticker = ticker;
  }
  // The congratulations card: this player's own award, from any tournament whose banner is still up, until they tap Nice.
  // Zip 90: a champion (either style; the medal), or a 2nd place (either style, Locked doubles too since Zip 87) only when they got credit: a
  // 2nd place with $0 has no prize to reveal, so no card. Zip 130 round 3: the Overachiever's credit is one more card (last in the stack), and
  // a player who won only that gets a card of their own.
  const overOf = (w: AwardsPre['winners'][number]): number => {
    const t = banners.find((x) => x.id === w.tournament_id);
    return t ? (overWonOf(t.award_pick)?.winners.find((x) => x.id === w.player_id)?.cents ?? 0) : 0;
  };
  const placeCredit = (w: AwardsPre['winners'][number]) => w.award === 'champion' || (w.award === 'second' && Number(w.credit_cents) > 0);
  const hasPrize = (w: AwardsPre['winners'][number]) =>
    w.player_id === playerId && !w.seen_at && (placeCredit(w) || overOf(w) > 0) && banners.some((x) => x.id === w.tournament_id);
  const mine = a.winners.find(hasPrize);
  if (mine) {
    const t = banners.find((x) => x.id === mine.tournament_id)!;
    const cents = placeCredit(mine) ? Number(mine.credit_cents) || 0 : 0;
    const over = overOf(mine);
    const money = cents > 0 ? `${formatPrice(cents)} credit toward your next game` : '';
    const award: CongratsView['award'] = mine.award === 'champion' ? 'champion' : mine.award === 'second' && cents > 0 ? 'second' : 'over';
    const champion = award === 'champion';
    const format: TournamentFormat = t.format === 'americano' ? 'americano' : 'doubles';
    const partner =
      champion && format === 'doubles' ? a.winners.find((w) => w.tournament_id === t.id && w.award === 'champion' && w.player_id !== playerId)?.display_name : undefined;
    out.congrats = {
      ...(champion
        ? { key: `won:${t.id}`, tournamentId: t.id, title: `You won ${t.name}`, sub: money ? `${money}, plus a medal next to your name.` : 'A medal next to your name.' }
        : award === 'second'
          ? { key: `second:${t.id}`, tournamentId: t.id, title: `Second place, ${t.name}`, sub: money ? `${money}.` : '' }
          : { key: `over:${t.id}`, tournamentId: t.id, title: `Overachiever, ${t.name}`, sub: `${formatPrice(over)} credit toward your next game.` }),
      award,
      format,
      tournament: t.name,
      ...(partner ? { partner } : {}),
      creditCents: cents,
      medal: champion,
      medalCounted: champion && Number(mine.medal) === 1 && t.visibility === 'all',
      ...(over > 0 ? { overCents: over } : {}),
    };
    // Another unclaimed prize of this player (a second tournament whose banner is still up): its card comes after this one's Nice, so the
    // header keeps its credit and medal back too.
    const later = a.winners.filter((w) => w !== mine && hasPrize(w));
    const laterCredit = later.reduce((sum, w) => sum + (placeCredit(w) ? Number(w.credit_cents) || 0 : 0) + overOf(w), 0);
    const laterMedals = later.filter((w) => w.award === 'champion' && Number(w.medal) === 1 && banners.find((x) => x.id === w.tournament_id)?.visibility === 'all').length;
    if (laterCredit > 0) out.congrats.laterCreditCents = laterCredit;
    if (laterMedals > 0) out.congrats.laterMedals = laterMedals;
  }
  if (Object.keys(medals).length) out.medals = medals;
  return Object.keys(out).length ? out : null;
}

/** POST /api/tournament/award-seen { tournamentId }: Nice on the congratulations card (once; the card does not come back). */
export async function awardSeen(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  if (who.viewAsName && !ctx.env.SANDBOX) throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const view = await playerAwardsFor(ctx, who.group, who.playerId, !!who.viewAsName);
  const id = v.id(body.tournamentId, 'tournamentId');
  if (!view?.congrats || view.congrats.tournamentId !== id) return { ok: true, changed: false };
  const res = await ctx.db.prepare('UPDATE tournament_results SET seen_at = ? WHERE tournament_id = ? AND player_id = ? AND seen_at IS NULL').bind(ctx.nowIso, id, who.playerId).run();
  if ((res.meta?.changes ?? 0) > 0) {
    const t = await ctx.db.prepare('SELECT name FROM tournaments WHERE id = ?').bind(id).first<{ name: string }>();
    await logPlayer(ctx, who.group, who.playerId, 'tournament_award_seen', { tournament: t?.name ?? 'tournament' });
  }
  return { ok: true, changed: (res.meta?.changes ?? 0) > 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's records: History > Tournaments, and the Players sheet's TOURNAMENTS card
// ---------------------------------------------------------------------------------------------------------------------

/** Hidden tournaments (Zip 59) stay out of the records too. */
export const NOT_HIDDEN = `NOT EXISTS (SELECT 1 FROM task_log h WHERE h.session_id IS NULL AND h.task = 'tournament_hidden:' || t.id AND h.kind IN ('mark', 'sent') AND h.kind = 'mark')`;

/** GET /api/admin/tournament-history: finished tournaments (newest first) and wins by player. */
export async function tournamentHistory(ctx: Ctx): Promise<TournamentHistoryView> {
  // Zip 183: the finished Pickup tourneys ride in the same trip (only while that switch is on: the read itself asks). With Tournaments off, only
  // they are listed.
  const group = await organizerOn(ctx).catch(async (e) => {
    if (!(e instanceof HttpError) || e.code !== 'tournaments_off' || !(await quickFlags(ctx, (await requireAdmin(ctx)).id)).on) throw e;
    return null;
  });
  if (!group) {
    const q = quickHistoryRead(ctx, (await requireAdmin(ctx)).id);
    const rows = await ctx.db.prepare(q.sql).bind(...q.values).all().then((r) => r.results as unknown[]).catch(() => []);
    return { tournaments: [], wins: [], planned: false, quick: quickHistoryFrom(rows) };
  }
  const plain = (extra: ReadSpec[]) => ctx.db.batch([
    ctx.db.prepare(`SELECT t.id, t.name, t.final_date, t.format, t.ended_at FROM tournaments t WHERE t.group_id = ? AND t.status = 'ended' AND ${NOT_HIDDEN} ORDER BY t.final_date DESC, t.ended_at DESC`).bind(group.id),
    ctx.db
      .prepare(
        `SELECT r.tournament_id, r.player_id, r.finish, r.medal, r.award, r.team_name, p.display_name, t.visibility, t.format, t.ended_at, t.award_pick FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id JOIN players p ON p.id = r.player_id
         WHERE t.group_id = ? AND t.status = 'ended' AND ${NOT_HIDDEN} ORDER BY r.rowid`,
      )
      .bind(group.id),
    ...extra.map((r) => ctx.db.prepare(r.sql).bind(...r.values)),
  ]);
  // A database without the quick tables: the planned ones alone.
  const [ts, rs, qs] = await plain([quickHistoryRead(ctx, group.id)]).catch(() => plain([]));
  const tours = ts.results as { id: string; name: string; final_date: string | null; format: string; ended_at: string }[];
  const rows = rs.results as {
    tournament_id: string;
    player_id: string;
    finish: number | null;
    medal: number;
    award: string | null;
    team_name: string | null;
    display_name: string;
    visibility: string;
    format: string;
    ended_at: string | null;
  }[];
  const tournaments = tours.map((t) => {
    const mine = rows.filter((r) => r.tournament_id === t.id);
    const champs = mine.filter((r) => r.award === 'champion');
    const second = mine.find((r) => r.award === 'second');
    const format: TournamentFormat = t.format === 'americano' ? 'americano' : 'doubles';
    return {
      id: t.id,
      name: t.name,
      date: t.final_date,
      format,
      players: mine.length,
      first: champs.length ? (format === 'doubles' ? { name: champs[0].team_name ?? champs.map((c) => c.display_name).join(' + '), players: champs.map((c) => c.display_name) } : { name: champs[0].display_name }) : null,
      // Zip 87: a Locked doubles 2nd place is a team (its name), as 1st place is.
      second: second ? { name: format === 'doubles' ? (second.team_name ?? second.display_name) : second.display_name } : null,
    };
  });
  const by = new Map<string, { name: string; wins: number; played: number; medals: number }>();
  for (const r of rows) {
    const x = by.get(r.player_id) ?? { name: r.display_name, wins: 0, played: 0, medals: 0 };
    x.played++;
    if (r.finish === 1) x.wins++;
    // Zip 82: the medals a player sees next to the name (shownMedal), so the wins sheet a tap opens has exactly this many rows.
    if (shownMedal(r, ctx.nowMs)) x.medals++;
    by.set(r.player_id, x);
  }
  const wins = [...by.values()].filter((x) => x.wins > 0).sort((a, b) => b.wins - a.wins || b.played - a.played || a.name.localeCompare(b.name));
  const quicks = qs ? quickHistoryFrom(qs.results as unknown[]) : [];
  return { tournaments, wins, ...(quicks.length ? { quick: quicks } : {}) };
}

/** The admin Players sheet's TOURNAMENTS card for one player (null when they have played none, or the switch is off). */
/** Zip 80: a player's finished tournaments, one read, word for word (the player summary sends it in its prefetch). */
export const playerTournamentsRead = (groupId: string, playerId: string) => ({
  sql: `SELECT t.name, t.final_date, t.format, r.finish, p2.display_name AS partner, r.medal, t.visibility, t.ended_at, t.award_pick FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id
       LEFT JOIN players p2 ON p2.id = r.partner_id
       WHERE r.player_id = ? AND t.group_id = ? AND t.status = 'ended' AND ${NOT_HIDDEN} ORDER BY t.final_date DESC, t.ended_at DESC`,
  values: [playerId, groupId] as unknown[],
});

export async function playerTournamentsFor(ctx: Ctx, groupId: string, playerId: string): Promise<PlayerTournamentsView | null> {
  if (!(await tournamentsFlags(ctx, groupId)).on) return null;
  const q = playerTournamentsRead(groupId, playerId);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<{ name: string; final_date: string | null; format: string; finish: number | null; partner: string | null; medal: number; visibility: string; ended_at: string | null }>()
    .then((r) => r.results)
    .catch(() => []);
  if (!rows.length) return null;
  return {
    played: rows.length,
    won: rows.filter((r) => r.finish === 1).length,
    runnerUp: rows.filter((r) => r.finish === 2).length,
    // Zip 82: the medals players see next to the name (tap: the wins sheet with exactly these).
    medals: rows.filter((r) => shownMedal(r, ctx.nowMs)).length,
    rows: rows.map((r) => ({
      name: r.name,
      date: r.final_date,
      finish: r.finish ? `${placeWord(r.finish)}${r.format === 'doubles' && r.partner ? ` with ${r.partner}` : ''}` : 'Played',
    })),
  };
}

/** The organizer's End card for the dashboard view (null until the Final or the last round is in). */
export function adminEndView(t: TournamentRow, format: TournamentFormat, signups: readonly SignupRow[], tickets: readonly TicketWithName[], day: DayRows, tz: string, nowMs: number, orgId: string | null, over: OverInputs = {}): AdminEndView | null {
  return endPlan(t as EndRow, format, signups, tickets, day, tz, nowMs, orgId, over)?.view ?? null;
}


/**
 * Zip 79: GET /api/admin/skills (History > Skills, organizer only): every ended tournament (not hidden) and each active player's FINALIZED level
 * at each (the organizer's level when he changed it, else their own pick, as End saved it). The screen works the rest out (shared/skills.ts).
 * Its own request, only when the tab opens: nothing on Home or the 5 second check.
 */
export async function skillsHistory(ctx: Ctx): Promise<SkillsView> {
  const group = await organizerOn(ctx);
  const [ts, rs, up] = await ctx.db.batch([
    ctx.db
      .prepare(`SELECT t.id, t.name, t.final_date FROM tournaments t WHERE t.group_id = ? AND t.status = 'ended' AND t.final_date IS NOT NULL AND ${NOT_HIDDEN} ORDER BY t.final_date, t.ended_at, t.id`)
      .bind(group.id),
    ctx.db
      .prepare(
        `SELECT r.tournament_id, r.player_id, COALESCE(r.approved_level, r.picked_level) AS level, p.display_name, p.rec_level, t.final_date
         FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id JOIN players p ON p.id = r.player_id
         WHERE t.group_id = ? AND t.status = 'ended' AND t.final_date IS NOT NULL AND p.is_active = 1 AND COALESCE(r.approved_level, r.picked_level) IS NOT NULL AND ${NOT_HIDDEN}
         ORDER BY t.final_date, t.ended_at, t.id`,
      )
      .bind(group.id),
    // Zip 152: ONE small extra statement. Rows 'u': the upcoming (open) tournament and who is signed up for it with which level: the level the
    // organizer approved, else the player's own pick (tournament_signups.approved_level / picked_level, the same rule End uses), read by
    // tournament id (about 30 rows at most). Rows 'r': the Recs of people with no finalized level (a handful at most), for the screen's
    // "No tourney history" group. The one-open-per-group index makes the open tournament at most one.
    ctx.db
      .prepare(
        `SELECT 'u' AS k, t.id AS a, t.name AS b, s.player_id AS c, COALESCE(s.approved_level, s.picked_level) AS n, t.final_date AS d
         FROM tournaments t LEFT JOIN tournament_signups s ON s.tournament_id = t.id AND s.status = 'in'
         WHERE t.group_id = ?1 AND t.status IN ('signup', 'date_picked', 'tickets', 'rescheduled')
         UNION ALL
         SELECT 'r', p.id, NULL, NULL, p.rec_level, NULL FROM players p WHERE p.group_id = ?1 AND p.is_active = 1 AND p.rec_level IS NOT NULL
         LIMIT 120`,
      )
      .bind(group.id),
  ]);
  type Extra = { k: 'u' | 'r'; a: string; b: string | null; c: string | null; n: number | null; d: string | null };
  const extra = up.results as Extra[];
  // The soonest open tournament (a missing date last), should there ever be more than one.
  const opens = extra.filter((r) => r.k === 'u').sort((x, y) => (x.d ?? '9999').localeCompare(y.d ?? '9999'));
  const upcoming = opens.length
    ? {
        id: opens[0].a,
        name: opens[0].b ?? '',
        levels: opens.filter((r) => r.a === opens[0].a && r.c && typeof r.n === 'number').map((r) => ({ playerId: r.c as string, level: r.n as number })),
      }
    : null;
  const recs: Record<string, number> = {};
  for (const r of extra) {
    const v = r.k === 'r' ? recOf(r.n) : null;
    if (v !== null) recs[r.a] = v;
  }
  const tournaments = (ts.results as { id: string; name: string; final_date: string }[]).map((t) => ({ id: t.id, name: t.name, date: t.final_date }));
  const by = new Map<string, SkillsView['players'][number]>();
  // Zip 126: each player's Rec rides this same row (players.rec_level): no new trip, no new statement.
  for (const r of rs.results as { tournament_id: string; player_id: string; level: number; display_name: string; rec_level: number | null; final_date: string }[]) {
    const p = by.get(r.player_id) ?? { id: r.player_id, name: r.display_name, rec: recOf(r.rec_level), levels: [] };
    p.levels.push({ tournamentId: r.tournament_id, date: r.final_date, level: r.level });
    by.set(r.player_id, p);
  }
  return { today: todayKey(ctx.nowMs, group.timezone), tournaments, players: [...by.values()], upcoming, recs };
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 82 (🎾82.night admin): tap a medal, the wins sheet (pictures 5 and 6)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A medal players see next to a name: a gold medal from an ended tournament everyone could see (Only me and test tournaments never count),
 * and not an Americano night whose reveal is still playing (the board shows the winner first). The same rule as awardsReads' medal counts and
 * withoutRevealing, so a sheet's rows always match the medals on screen.
 */
export const shownMedal = (r: { medal: number; visibility: string; format: string; ended_at: string | null; award_pick?: string | null }, nowMs: number): boolean =>
  // Zip 130 round 3: a night with an Overachiever holds until its secondary reveal is over too (as withoutRevealing does).
  !!r.medal && r.visibility === 'all' && !(r.format === 'americano' && revealHolding(r.ended_at, nowMs, hasOverWinner(r.award_pick)));

/** One player's medals, newest first: one small read, only on the tap (nothing on any page load). */
export async function winsOf(ctx: Ctx, groupId: string, name: string): Promise<WinsView> {
  const { results } = await ctx.db
    .prepare(
      `SELECT t.name, t.final_date, t.format, t.visibility, t.ended_at, t.award_pick, r.medal, p2.display_name AS partner
       FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id JOIN players p ON p.id = r.player_id LEFT JOIN players p2 ON p2.id = r.partner_id
       WHERE p.group_id = ? AND p.display_name = ? AND t.group_id = ? AND t.status = 'ended' AND t.visibility = 'all' AND r.medal = 1
       ORDER BY t.final_date DESC, t.ended_at DESC, t.id`,
    )
    .bind(groupId, name, groupId)
    .all<{ name: string; final_date: string | null; format: string; visibility: string; ended_at: string | null; medal: number; partner: string | null }>()
    .catch(() => ({ results: [] as never[] }));
  return {
    name,
    wins: results
      .filter((r) => shownMedal(r, ctx.nowMs))
      .map((r) => {
        const format: TournamentFormat = r.format === 'americano' ? 'americano' : 'doubles';
        return { tournament: r.name, date: r.final_date, format, ...(format === 'doubles' && r.partner ? { partner: r.partner } : {}) };
      }),
  };
}

const nameParam = (ctx: Ctx): string => {
  const name = (ctx.url.searchParams.get('name') ?? '').trim();
  if (!name || name.length > 80) throw new HttpError(400, 'invalid_name', 'Pick a name.');
  return name;
};

/** GET /api/tournament/wins?name=Vic: a player's tap on a medal (only while Tournaments is on for this phone, as the medals). */
export async function playerWins(ctx: Ctx, who: TournamentActor): Promise<WinsView> {
  const name = nameParam(ctx);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  if (!(await tournamentsFlags(ctx, who.group.id)).on) return { name, wins: [] };
  return winsOf(ctx, who.group.id, name);
}

/** GET /api/admin/tournament-wins?name=Vic: the organizer's tap on a medal (History, Players). The same rows players get. */
export async function adminWins(ctx: Ctx): Promise<WinsView> {
  const group = await organizerOn(ctx);
  return winsOf(ctx, group.id, nameParam(ctx));
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 83 (🎾83.champions): the Champions wall (pictures 1 to 3)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Every gold medal players see, newest tournament first, the winners in the order End saved them: ONE small read, only on the cup's tap
 * (nothing on any page load). Only medals the viewer sees (shownMedal): Everyone tournaments, never Only me or test ones, and an Americano
 * night only once its reveal is over. The same rows as the medal counts and the wins sheet, so the three always agree.
 */
export async function championsOf(ctx: Ctx, groupId: string, holdReveal = true): Promise<ChampionsView> {
  const { results } = await ctx.db
    .prepare(
      `SELECT t.id AS tournament_id, t.name, t.final_date, t.format, t.visibility, t.ended_at, t.award_pick, r.medal, r.team_name, p.display_name
       FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id JOIN players p ON p.id = r.player_id
       WHERE t.group_id = ? AND p.group_id = ? AND t.status = 'ended' AND t.visibility = 'all' AND r.medal = 1
       ORDER BY t.final_date DESC, t.ended_at DESC, t.id, r.rowid`,
    )
    .bind(groupId, groupId)
    // Review: no catch: a failed read is an error the sheet shows ("Could not load", Try again), never an empty wall.
    .all<ChampionRow & { visibility: string; ended_at: string | null; medal: number }>();
  return championsFrom(results.filter((r) => (holdReveal ? shownMedal(r, ctx.nowMs) : r.medal === 1 && r.visibility === 'all')));
}

/** GET /api/tournament/champions: a player's tap on the cup (only while Tournaments is on for this phone, as the medals and the cup). */
export async function playerChampions(ctx: Ctx, who: TournamentActor): Promise<ChampionsView> {
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  if (!(await tournamentsFlags(ctx, who.group.id)).on) return { tournaments: [] };
  return championsOf(ctx, who.group.id);
}

/**
 * GET /api/admin/champions: the organizer's tap on the cup. The same rows players get, except that an Americano night joins at once (review:
 * the organizer tapped Reveal standings and saw the standings first, so there is nothing to spoil; and the organizer's Home has no check that
 * would bring the cup in when the hold ends).
 */
export async function adminChampions(ctx: Ctx): Promise<ChampionsView> {
  const group = await organizerOn(ctx);
  return championsOf(ctx, group.id, false);
}

// Zip 117: championsAny / championsAnyRead (the organizer's header cup, Zip 83) are gone with the cup; players' cups read their own view.

/**
 * Zip 85 (🎾84 dry run): the organizer's tournament tickets still to settle after a Didn't pay on the night: owed (OWED_MARK, Mark paid on
 * Money) and an I paid sent on one, or any I paid on an ended tournament (End refuses while one waits, so those come from an owed ticket),
 * waiting for Paid or Didn't pay. One small read riding the dashboard's shared trip ("Fewer database trips" on, as on live).
 */
export const ticketsOwedRead = (groupId: string): ReadSpec => ({
  sql: `SELECT k.tournament_id AS id, t.name, t.final_date, k.player_id, p.display_name, k.claim_cents, k.claim_at FROM tournament_tickets k
        JOIN tournaments t ON t.id = k.tournament_id JOIN players p ON p.id = k.player_id
        WHERE t.group_id = ? AND k.claim_cents > 0 AND (k.claim_at LIKE 'owed%' OR t.status = 'ended') ORDER BY t.final_date DESC, p.display_name, p.id`,
  values: [groupId],
});

export async function ticketsOwedAdmin(ctx: Ctx, groupId: string): Promise<AdminOwedTicket[]> {
  const q = ticketsOwedRead(groupId);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<{ id: string; name: string; final_date: string | null; player_id: string; display_name: string; claim_cents: number; claim_at: string | null }>()
    .then((r) => r.results)
    .catch(() => []);
  return rows.map((r) => ({
    tournamentId: r.id,
    name: r.name,
    date: r.final_date,
    playerId: r.player_id,
    playerName: r.display_name,
    cents: Number(r.claim_cents) || 0,
    waiting: r.claim_at !== OWED_MARK,
    claimAt: r.claim_at,
  }));
}
