// Zip 114 (🎾114.downgrade, Alex): "Downgrade to normal night", in the tournament's gear sheet next to Reschedule and Cancel.
//
// GET  /api/admin/tournament/:id/downgrade   what the confirm shows (read only, only when the sheet's button is tapped: Home loads nothing new)
// POST /api/admin/tournament/:id/downgrade   { quote }: does it, in ONE all-or-nothing batch
//
// What it does, with nothing but the site's own rules (shared/tournamentDowngrade.ts has the money rule and its words):
//   1. the tournament is canceled exactly as Cancel does it (every ticket's money back as credit: credit to the pot, cash as one credit entry);
//   2. a regular game is added on the tournament's date at its start, the usual length (Settings > Schedule), court Booked (the courts are
//      already booked for the tournament; Alex cancels the extra court himself);
//   3. everyone on the list who is coming (a spot, standby, money on a ticket, or the date ticked) gets a seat in that game, in the list's order,
//      and the game takes its price from their credit at once (I'm in's own rule, autoCreditStatements). So a paid $18 ticket on a $14 night
//      keeps $4 as credit; an unpaid one owes $14 like any game; the organizer plays free as always.
// From then on it is an ordinary game: Drop out, the 12 hour window and late fees, Finalize's cost split. Nothing new.
// One task_log row marks the tournament as downgraded (no migration): the players' notice and the organizer's Home read it in the tournament
// row's own statement (no new trip).
import { autoInGames } from './autoIn';
import type { Ctx } from './context';
import { HttpError } from './http';
import { newId } from './crypto';
import { audit, defaultDeadline, flatOf, type GroupRow, organizerIdOf, settingsOf, visibleFrom } from './repo';
import { auditAutoCredit, autoCreditStatements, USABLE } from './credit';
import { enforceBookingHours } from './bookingHours';
import { recordCourtBooked } from './tasks';
import { DEFAULT_VENUE_NAME } from '../shared/settings';
import { MAX_PLAYERS_LIMIT } from '../shared/spots';
import { downgradeOpen, OPEN_GUARD, openById, organizerOn, realTimes, signupRows, storedDays, type TournamentRow } from './tournament';
import { KEPT, loadTickets, sqlText, ticketBackStatements, type TicketWithName, tournamentCanceled } from './tournamentMoney';
import { startMsOf } from '../shared/tournamentTickets';
import { gameDayKey } from '../shared/tournamentClash';
import { formatDateTime, formatShortDate, formatTime } from '../shared/time';
import { DOWNGRADE_TASK, type DowngradeInput, downgradeMinutes, downgradePlan, downgradeQuote, type DowngradeRow } from '../shared/tournamentDowngrade';

export interface DowngradePlanView {
  name: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  rows: DowngradeRow[];
  /** Why it cannot be done right now (plain words, shown in the confirm instead of the button). Empty: it can. */
  blockers: string[];
  quote: string;
}

export interface Plan extends DowngradePlanView {
  people: { playerId: string }[];
  /** The tickets' and sign-ups' last change, as read (the batch only runs while nothing changed since). */
  /** The tickets and the list exactly as read (every row's money, place and status): the batch runs only while they are still the same. */
  ticketsPrint: string;
  signupsPrint: string;
  /** Tickets whose money comes back (Cancel's count for History): how many and how much, every ticket, not only the seated. */
  returned: { count: number; cents: number };
  organizerId: string | null;
}

/** Who stays in, in the list's order: spots (in the order taken), standby, then everyone else coming (by when they signed up). */
function coming(t: TournamentRow, signups: Awaited<ReturnType<typeof signupRows>>, tickets: TicketWithName[]) {
  const ticketOf = new Map(tickets.map((k) => [k.player_id, k]));
  const rank = (place: string | undefined) => (place === 'spot' ? 0 : place === 'line' ? 1 : 2);
  return signups
    .filter((r) => r.status === 'in' && r.is_active === 1)
    .filter((r) => {
      const k = ticketOf.get(r.player_id);
      return (
        k?.place === 'spot' ||
        k?.place === 'line' ||
        (k ? k.credit_cents + k.paid_cents + k.claim_cents > 0 : false) ||
        storedDays(r.dates).includes(t.final_date ?? '')
      );
    })
    .map((r) => ({ r, k: ticketOf.get(r.player_id) ?? null }))
    .sort((a, b) => {
      const d = rank(a.k?.place) - rank(b.k?.place);
      if (d !== 0) return d;
      const at = (x: typeof a) => (x.k && x.k.place !== 'none' ? (x.k.place_at ?? '') : x.r.joined_at);
      return at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0;
    });
}

/**
 * The tickets and the list as one text each (ids, places, amounts, statuses, in id order), worked out the same way in JS from the rows read and in
 * SQL inside the batch: any change in between (a back out, a payment, a new sign-up) makes them differ and the batch does nothing.
 */
const ticketsPrint = (rows: TicketWithName[]) =>
  [...rows]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((k) => `${k.id}:${k.place}:${k.price_cents}:${k.credit_cents}:${k.paid_cents}:${k.claim_cents}`)
    .join('.');
const signupsPrint = (rows: { id: string; status: string }[]) =>
  [...rows]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((r) => `${r.id}:${r.status}`)
    .join('.');
const TICKETS_PRINT_SQL = (tid: string) =>
  `COALESCE((SELECT group_concat(x, '.') FROM (SELECT id || ':' || place || ':' || price_cents || ':' || credit_cents || ':' || paid_cents || ':' || claim_cents AS x
     FROM tournament_tickets WHERE tournament_id = ${tid} ORDER BY id)), '')`;
const SIGNUPS_PRINT_SQL = (tid: string) =>
  `COALESCE((SELECT group_concat(x, '.') FROM (SELECT id || ':' || status AS x FROM tournament_signups WHERE tournament_id = ${tid} ORDER BY id)), '')`;
/** A print as SQL text (ids, words and numbers only; anything else could never match, so it is refused). */
const printText = (p: string) => (p === '' ? "''" : sqlText(p));

/**
 * What the downgrade would do now. The preview's test stages only (they build games at odd hours, on days the fake world already has games):
 * `opts.venue` false skips the venue hours, `opts.sameDay` false skips the "a game that day" stop (never the one game per start time).
 */
export async function planOf(ctx: Ctx, group: GroupRow, t: TournamentRow, opts: { venue?: boolean; sameDay?: boolean } = {}): Promise<Plan> {
  const tz = group.timezone;
  const settings = settingsOf(group);
  if (!downgradeOpen(t, tz, ctx.nowMs)) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  const real = realTimes(t);
  const startMs = startMsOf(t.final_date!, real.start, tz);
  const startsAt = new Date(startMs).toISOString();
  const endsAt = new Date(startMs + downgradeMinutes(real.minutes, settings.defaultEndMinutes - settings.defaultStartMinutes) * 60_000).toISOString();
  const priceCents = flatOf({ starts_at: startsAt, ends_at: endsAt }, settings);
  const [signups, tickets, organizerId] = await Promise.all([signupRows(ctx.db, t.id), loadTickets(ctx.db, t.id), organizerIdOf(ctx.db, group)]);
  const list = coming(t, signups, tickets);
  const blockers: string[] = [];
  // An I paid the organizer has not answered: only confirmed money becomes credit, so it is answered first (Players: Confirm or Didn't pay).
  const waiting = tickets.filter((k) => k.claim_cents > 0).map((k) => k.display_name);
  if (waiting.length) blockers.push(`${waiting.join(' and ')} tapped I paid, not confirmed yet. Confirm it or tap Didn't pay in Players first.`);
  // A regular game that day, or one canceled at this very time (the database keeps one game per start time).
  const lo = new Date(startMs - 36 * 3_600_000).toISOString();
  const hi = new Date(startMs + 36 * 3_600_000).toISOString();
  const { results: games } = await ctx.db
    .prepare('SELECT id, starts_at, status FROM sessions WHERE group_id = ? AND starts_at > ? AND starts_at < ? ORDER BY starts_at')
    .bind(group.id, lo, hi)
    .all<{ id: string; starts_at: string; status: string }>();
  const sameDay = games.filter((g) => gameDayKey(g.starts_at, tz) === t.final_date);
  const open = opts.sameDay === false ? undefined : sameDay.find((g) => g.status !== 'canceled');
  if (open) blockers.push(`${formatShortDate(open.starts_at, tz)} already has a game at ${formatTime(open.starts_at, tz)}. Cancel it first.`);
  if (!open && sameDay.some((g) => g.starts_at === startsAt)) blockers.push(`There’s already a canceled game at ${formatDateTime(startsAt, tz)}.`);
  // A game holds at most the site's limit (Zip 113: always the database's 12; Card cleanup is locked on).
  const cap = MAX_PLAYERS_LIMIT;
  if (list.length > cap) blockers.push(`A regular game holds ${cap}. ${list.length} are signed up.`);
  if (list.length === 0) blockers.push('Nobody is signed up for that date.');
  // The venue hours (Booking hours on): the game must fit that date's hours, like Add game.
  try {
    if (opts.venue !== false) await enforceBookingHours(ctx, group.id, tz, startsAt, endsAt, group.settings_json);
  } catch (err) {
    if (err instanceof HttpError) blockers.push(err.message);
    else throw err;
  }
  // What each one can spend now (one small read, only on the tap).
  const ids = list.map((x) => x.r.player_id);
  const usable = new Map<string, number>();
  if (ids.length) {
    const { results } = await ctx.db
      .prepare(`SELECT p.id, ${USABLE('p.id')} AS u FROM players p WHERE p.group_id = ? AND p.id IN (${ids.map(() => '?').join(', ')})`)
      .bind(group.id, ...ids)
      .all<{ id: string; u: number }>();
    for (const r of results) usable.set(r.id, Number(r.u) || 0);
  }
  const inputs: DowngradeInput[] = list.map(({ r, k }) => ({
    playerId: r.player_id,
    name: r.display_name,
    organizer: !!organizerId && r.player_id === organizerId,
    ticketCents: k ? k.credit_cents + k.paid_cents : 0,
    usableCents: usable.get(r.player_id) ?? 0,
  }));
  const rows = downgradePlan(inputs, priceCents);
  return {
    name: t.name,
    startsAt,
    endsAt,
    priceCents,
    rows,
    blockers,
    quote: downgradeQuote(rows, priceCents, startsAt),
    people: rows.map((r) => ({ playerId: r.playerId })),
    ticketsPrint: ticketsPrint(tickets),
    signupsPrint: signupsPrint(signups),
    returned: {
      count: tickets.filter((k) => k.claim_cents === 0 && k.credit_cents + k.paid_cents > 0).length,
      cents: tickets.filter((k) => k.claim_cents === 0).reduce((n, k) => n + k.credit_cents + k.paid_cents, 0),
    },
    organizerId,
  };
}

const view = (p: Plan): DowngradePlanView => ({
  name: p.name,
  startsAt: p.startsAt,
  endsAt: p.endsAt,
  priceCents: p.priceCents,
  rows: p.rows,
  blockers: p.blockers,
  quote: p.quote,
});

/** GET /api/admin/tournament/:id/downgrade: what the confirm shows. Read only. */
export async function downgradeQuoteView(ctx: Ctx): Promise<DowngradePlanView> {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  return view(await planOf(ctx, group, t));
}

/** POST /api/admin/tournament/:id/downgrade { quote }: the confirm's Downgrade. */
export async function downgradeTournament(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  const plan = await planOf(ctx, group, t);
  if (plan.blockers.length) throw new HttpError(409, 'downgrade_blocked', plan.blockers[0]);
  if (typeof body.quote !== 'string' || body.quote !== plan.quote) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  return runDowngrade(ctx, group, t, plan);
}

/** The downgrade itself, from a plan just worked out (the confirm's tap, or a preview test stage). */
export async function runDowngrade(ctx: Ctx, group: GroupRow, t: TournamentRow, plan: Plan): Promise<{ ok: true; sessionId: string; players: number }> {
  const db = ctx.db;
  const now = ctx.nowIso;
  const tid = sqlText(t.id);
  const sessionId = newId();
  const sid = sqlText(sessionId);
  // Every statement after the first runs only when the first one canceled the tournament in THIS batch (a second tap, a second phone, or a
  // change in between finds nothing to do).
  const mine = `EXISTS (SELECT 1 FROM tournaments WHERE id = ${tid} AND status = 'canceled' AND canceled_at = ${sqlText(now)})`;
  const auto = {
    groupId: group.id,
    organizerId: plan.organizerId,
    priceCents: plan.priceCents,
  };
  const early = plan.startsAt < visibleFrom(group) ? 1 : 0;
  const res = await db
    .batch([
      // 1. The tournament is canceled: still open, nothing waiting on an answer, the list and tickets exactly as the confirm read them, and no
      //    game at that time.
      db
        .prepare(
          `UPDATE tournaments SET status = 'canceled', canceled_at = ?1, updated_at = ?1
         WHERE id = ?2 ${OPEN_GUARD}
           AND NOT EXISTS (SELECT 1 FROM tournament_tickets WHERE tournament_id = ?2 AND claim_cents > 0)
           AND ${TICKETS_PRINT_SQL(tid)} = ${printText(plan.ticketsPrint)} AND ${SIGNUPS_PRINT_SQL(tid)} = ${printText(plan.signupsPrint)}
           AND NOT EXISTS (SELECT 1 FROM sessions WHERE group_id = ?3 AND starts_at = ?4)`,
        )
        .bind(now, t.id, group.id, plan.startsAt),
      // 2. Every ticket's money back as credit, exactly as Cancel does it (reason 'tour:<id>:cancel', credit rows end 'canceled').
      ...ticketBackStatements(db, {
        groupId: group.id,
        tournamentId: t.id,
        playerId: null,
        why: 'cancel',
        endedReason: 'canceled',
        nowIso: now,
        when: (x) => `(${tournamentCanceled(x)} AND ${mine})`,
      }),
      // 3. A kept late drop is off the list like any drop (Cancel's own step).
      db.prepare(`UPDATE tournament_signups SET status = 'out', updated_at = ?1 WHERE tournament_id = ?2 AND status = '${KEPT}' AND ${mine}`).bind(now, t.id),
      // 4. The regular game (Add game's own insert: an extra game that counts as that day's game), court Booked.
      db
        .prepare(
          `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, status, booking_status, venue_name, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, CASE WHEN EXISTS (SELECT 1 FROM sessions WHERE group_id = ?2 AND planned_starts_at = ?3) THEN NULL ELSE ?3 END,
           ?5, 1, NULL, ?6, 'booked', 'booked', ?7, ?8, ?8
         WHERE ${mine}`,
        )
        .bind(sessionId, group.id, plan.startsAt, plan.endsAt, defaultDeadline(plan.startsAt), early, group.venue_name || DEFAULT_VENUE_NAME, now),
      // 5. The marker: this tournament became that game (the notice and the organizer's Home read it).
      db
        .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?1, ?2, NULL, ?3, 'mark', ?4, ?5 WHERE ${mine}`)
        .bind(newId(), group.id, DOWNGRADE_TASK + t.id, JSON.stringify({ s: sessionId, at: plan.startsAt, p: plan.priceCents }), now),
      // 6. Everyone's seat, in the list's order, each with I'm in's credit step right behind it.
      ...plan.people.flatMap((p, i) => [
        db
          .prepare(
            `INSERT INTO session_players (id, session_id, player_id, status, claimed_at, claim_seq, confirmed_at, confirm_seq, payment_status, updated_at)
           SELECT ?1, ?2, ?3, 'confirmed', ?4, ?5, ?4, ?5, 'unpaid', ?4
           WHERE ${mine} AND EXISTS (SELECT 1 FROM sessions WHERE id = ${sid})
             AND EXISTS (SELECT 1 FROM tournament_signups WHERE tournament_id = ${tid} AND player_id = ?3 AND status = 'in')`,
          )
          .bind(newId(), sessionId, p.playerId, now, i + 1),
        ...autoCreditStatements(db, auto, sessionId, p.playerId, now),
      ]),
    ])
    // A game added at that very time, or the database's 12 in a game, in the same instant: the batch undid itself; nothing moved.
    .catch((err: unknown) => {
      if (err instanceof Error && /UNIQUE|session_full|session_canceled/i.test(err.message))
        throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
      throw err;
    });
  if ((res[0].meta?.changes ?? 0) !== 1) throw new HttpError(409, 'tournament_changed', 'This just changed. Look again.');
  // History > Activity, in the site's existing words: the cancel (with the money back), the game added and booked, each seat, each credit used.
  await audit(
    db,
    group.id,
    null,
    'tournament_canceled',
    {
      tournament: t.name,
      ...(plan.returned.count ? { returned: plan.returned.count, amountCents: plan.returned.cents } : {}),
      downgraded: true,
      sessionId,
    },
    now,
  );
  await audit(db, group.id, sessionId, 'session_added', { startsAt: plan.startsAt }, now);
  await recordCourtBooked(db, group.id, sessionId, true, now);
  await audit(db, group.id, sessionId, 'court_booked', { promoted: 0 }, now);
  for (const r of plan.rows) {
    await audit(db, group.id, sessionId, 'roster_confirm', { player: r.name, playerId: r.playerId }, now);
    if (!r.organizer) await auditAutoCredit(db, group.id, sessionId, r.playerId, now);
  }
  // Zip 121b auto-in (server/autoIn.ts): while the sync is on, the organizer is in the game this made too (already in: nothing changes).
  await autoInGames(ctx, group, [sessionId]);
  return { ok: true as const, sessionId, players: plan.rows.length };
}
