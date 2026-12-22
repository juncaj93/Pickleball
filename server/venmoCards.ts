// Zip 175 (🎾175.venmo): the backstop card on admin Home. A real Venmo payment to Alex that the site could not match by itself is kept in
// venmo_held (migration 0038) and shown as ONE quiet card: "$28.00 from Ryan Smith", the game's date from the note, and two buttons. "Mark
// paid" (the note names one player and one game or ticket) does what the organizer's own Mark paid does; "Pick who" opens that game's Players
// sheet; "Ignore" drops it. The row is deleted on either button, when the seat is marked paid by anyone, or after 14 days.
//
// Speed: the rows ride the ONE small read admin Home already makes for Zip 160 (venmoHomeRead), and everything else comes from rows Home has
// loaded: no new read and no new trip. Organizer only: nothing here is in any player answer.
import type { Ctx } from './context';
import { requireAdmin } from './auth';
import { applyPayment, setPaymentFor } from './admin';
import { moneyPicture } from './credit';
import { setGuestShareFor } from './guestActions';
import { HttpError } from './http';
import { getSession, loadRoster, settingsOf, sharesFor, type GroupRow, type PlayerRow, type ReadSpec, type RosterRow, type SessionRow } from './repo';
import { ticketActionFor, ticketAnswerNow } from './tournamentTickets';
import { ticketOf, type TicketRow } from './tournamentMoney';
import { TOURNAMENT_COLS, type TournamentRow } from './tournament';
import * as v from './validate';
import { moneySeen, seatCredit, type CreditRow, type SeatCredit } from '../shared/credit';
import { guestIn, seatUnits, sharesPaid } from '../shared/guestSpot';
import { lateFeeKind } from '../shared/lateFees';
import type { VenmoSeenClaim } from '../shared/payCheck';
import { formatShortDate } from '../shared/time';
import type { AdminTournamentView } from '../shared/tournament';
import { CARD_DAYS, seatsPaidBy, type VenmoCard } from '../shared/venmoAutoPaid';
import { readSiteNote } from '../shared/venmoMail';

const DAY_MS = 86_400_000;
/** "Would mark paid" rows are looked at this far back (Zip 160). */
const SEEN_DAYS = 30;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface HeldRow {
  id: string;
  group_id: string;
  amount_cents: number;
  payer: string | null;
  note: string | null;
  subject: string | null;
  received_at: string;
  player_id: string | null;
  session_id: string | null;
  tournament_id: string | null;
}

/** Admin Home's one Venmo read: Zip 160's "would mark paid" rows, and (Zip 175) the payments waiting for Alex, in the same statement. */
export const venmoHomeRead = (groupId: string, nowMs: number): ReadSpec => ({
  sql: `SELECT 'seen' AS what, player_id, session_id, tournament_id, amount_cents, NULL AS id, NULL AS payer, NULL AS note, NULL AS subject, received_at
        FROM venmo_seen WHERE group_id = ?1 AND result = 'would_mark' AND received_at > ?2
        UNION ALL
        SELECT 'held', player_id, session_id, tournament_id, amount_cents, id, payer, note, subject, received_at FROM venmo_held WHERE group_id = ?1`,
  values: [groupId, new Date(nowMs - SEEN_DAYS * DAY_MS).toISOString()],
});

export async function venmoHome(ctx: Ctx, groupId: string): Promise<{ seen: VenmoSeenClaim[]; held: HeldRow[] }> {
  const q = venmoHomeRead(groupId, ctx.nowMs);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<HeldRow & { what: 'seen' | 'held' }>()
    .then((r) => r.results ?? [])
    .catch(() => []);
  return {
    seen: rows.filter((r) => r.what === 'seen' && !!r.player_id).map((r) => ({ playerId: r.player_id!, sessionId: r.session_id, tournamentId: r.tournament_id, amountCents: r.amount_cents === null ? null : Number(r.amount_cents) })),
    held: rows.filter((r) => r.what === 'held').map((r) => ({ ...r, group_id: groupId, amount_cents: Number(r.amount_cents) })),
  };
}

// ---------- one seat's money ----------

export interface SeatMoney {
  row: RosterRow;
  /** Its money exactly as read (Mark paid refuses a seat that changed since). */
  seen: string;
  /** What the seat still owes in all: the price now (flat, or the final price after Finalize) minus credit used and cash already on it. */
  owedCents: number;
  /** An I paid still waiting for Alex: what they said they sent. Null: none waiting. */
  claimedCents: number | null;
  /** Paid, and not just by the player's own tap. */
  paid: boolean;
  /** The player's own share of what is owed, and each guest's (the site allows one guest per player per game). */
  ownCents: number;
  guestCents: number[];
}

/** The same sums as Mark paid (server/admin.ts applyPayment) and the Pay screen (server/owed.ts owedOf). Null: the seat has no price. */
export function seatMoney(session: SessionRow, roster: RosterRow[], group: GroupRow, ledger: CreditRow[], playerId: string): SeatMoney | null {
  const row = roster.find((r) => r.player_id === playerId);
  const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
  if (!row || price === undefined) return null;
  const seat = seatCredit(ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
  const onSeat = seat.usedCents + seat.cashCents;
  const owedCents = Math.max(0, price - onSeat);
  const pair = guestIn(row) && seatUnits(row) === 2 ? sharesPaid(onSeat, price, row.guest_first === 1) : null;
  return {
    row,
    seen: moneySeen({
      paymentStatus: row.payment_status,
      paymentAmountCents: row.payment_amount_cents,
      refunded: !!row.refunded_at,
      selfPaid: !!row.self_paid_at,
      creditCents: seat.usedCents,
      cashCents: seat.cashCents,
      priceCents: price,
      finalizedAt: session.finalized_at ?? null,
    }),
    owedCents,
    claimedCents: row.payment_status === 'paid' && row.self_paid_at && !row.refunded_at ? (row.payment_amount_cents ?? 0) - onSeat : null,
    paid: row.payment_status === 'paid' && !row.self_paid_at,
    ownCents: pair ? pair.hostOwesCents : owedCents,
    guestCents: pair ? [pair.guestOwesCents] : [],
  };
}

/** Mark exactly the seats this amount pays: everything the player and their guests owe, or only the player's own share. */
export async function markSeats(ctx: Ctx, group: GroupRow, session: SessionRow, m: SeatMoney, which: 'all' | 'own', extra?: Record<string, unknown>): Promise<boolean> {
  const playerId = m.row.player_id;
  const out =
    which === 'own'
      ? await setGuestShareFor(ctx, group, session, { playerId, who: 'host', paid: true }, extra)
      : await setPaymentFor(ctx, group, session, { playerId, paid: true, ...(m.claimedCents === null ? { cents: m.owedCents } : {}), seen: m.seen }, extra);
  return (out as { changed?: boolean }).changed !== false;
}

// ---------- the cards ----------

const firstName = (s: string) => s.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
export const ticketPaid = (k: { priceCents: number; creditCents: number; paidCents: number; claimCents: number }) => k.claimCents === 0 && k.creditCents + k.paidCents >= k.priceCents && k.creditCents + k.paidCents > 0;

/** Was this seat marked paid since the email came (by Alex, or by another email)? A pair with one share marked counts too. */
function seatDone(row: RosterRow, seat: Pick<SeatCredit, 'cashCents'>, receivedAt: string): boolean {
  if (row.payment_status === 'paid') return !row.self_paid_at;
  return guestIn(row) && seat.cashCents > 0 && (row.payment_updated_at ?? '') > receivedAt;
}
const seatOfRow = (ledger: CreditRow[], sessionId: string, r: RosterRow) => seatCredit(ledger, sessionId, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });

/** The line under the card's title: an unknown email's own subject, else "Tue, Dec 22" or the tournament's name from the note, else nothing. */
export function venmoCardSub(note: string | null, subject: string | null): string {
  if (subject) return subject;
  const n = note ? readSiteNote(note) : null;
  if (n?.kind === 'game') return `${n.weekday}, ${MONTHS[n.month - 1]} ${n.day}`;
  if (n?.kind === 'ticket') return n.tournament;
  return '';
}

/** The cards to show, newest first, and the rows that are finished (answered by a mark somewhere else, or 14 days old) to delete. */
export function venmoCardsOf(input: {
  held: HeldRow[];
  sessions: SessionRow[];
  rosters: Map<string, RosterRow[]>;
  ledger: CreditRow[];
  players: PlayerRow[];
  tour: AdminTournamentView | null;
  tz: string;
  nowMs: number;
}): { cards: VenmoCard[]; gone: string[] } {
  const cards: VenmoCard[] = [];
  const gone: string[] = [];
  const nameOf = new Map(input.players.map((p) => [p.id, p.display_name]));
  for (const h of [...input.held].sort((a, b) => b.received_at.localeCompare(a.received_at))) {
    const sub = venmoCardSub(h.note, h.subject);
    const note = h.note ? readSiteNote(h.note) : null;
    const session = h.session_id ? input.sessions.find((s) => s.id === h.session_id) : undefined;
    const row = session && h.player_id ? (input.rosters.get(session.id) ?? []).find((r) => r.player_id === h.player_id) : undefined;
    const ticket = h.tournament_id && h.player_id && input.tour?.id === h.tournament_id ? input.tour.tickets?.find((k) => k.playerId === h.player_id) : undefined;
    // Not sure who or which game: anyone of that first name marked paid in a game that day since the email came is the answer.
    const pickedSince =
      !h.player_id &&
      note?.kind === 'game' &&
      input.sessions.some(
        (s) =>
          formatShortDate(s.starts_at, input.tz) === venmoCardSub(h.note, null) &&
          (input.rosters.get(s.id) ?? []).some((r) => firstName(r.display_name) === firstName(note.name) && (r.payment_updated_at ?? '') > h.received_at && seatDone(r, seatOfRow(input.ledger, s.id, r), h.received_at)),
      );
    if (
      input.nowMs - Date.parse(h.received_at) > CARD_DAYS * DAY_MS ||
      (row && session && seatDone(row, seatOfRow(input.ledger, session.id, row), h.received_at)) ||
      (ticket && ticketPaid(ticket)) ||
      pickedSince
    ) {
      gone.push(h.id);
      continue;
    }
    const canMark = !!h.player_id && (h.tournament_id ? true : !!row && !!session && ((row.status === 'confirmed' && session.status !== 'canceled') || !!lateFeeKind(row, session)));
    cards.push({
      id: h.id,
      cents: h.amount_cents,
      payer: h.payer,
      sub,
      action: canMark ? 'paid' : 'pick',
      ...(canMark ? { name: nameOf.get(h.player_id!) ?? '' } : {}),
      ...(session && session.status !== 'canceled' ? { sessionId: session.id } : {}),
      ...(h.player_id ? { playerId: h.player_id } : {}),
      ...(h.tournament_id ? { tournamentId: h.tournament_id } : {}),
    });
  }
  return { cards, gone };
}

export async function dropHeld(ctx: Ctx, groupId: string, ids: string[]): Promise<void> {
  if (ids.length) await ctx.db.batch(ids.map((id) => ctx.db.prepare('DELETE FROM venmo_held WHERE id = ? AND group_id = ?').bind(id, groupId)));
}

/**
 * POST /api/admin/venmo-card/:id { action: 'paid' | 'pick' | 'ignore' }. Whatever the button, the row is deleted first, so a double tap (or a
 * second phone) can never pay two shares; a Mark paid that is refused puts it back, so the payment is not lost.
 */
export async function venmoCardTap(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'card');
  const action = v.oneOf(body.action, 'action', ['paid', 'pick', 'ignore'] as const);
  const held = await ctx.db.prepare('SELECT * FROM venmo_held WHERE id = ? AND group_id = ?').bind(id, group.id).first<HeldRow>();
  const taken = held ? await ctx.db.prepare('DELETE FROM venmo_held WHERE id = ? AND group_id = ?').bind(id, group.id).run() : null;
  if (!held || (taken?.meta?.changes ?? 0) !== 1) return { ok: true, changed: false };
  if (action !== 'paid') return { ok: true, changed: true };
  try {
    return { ok: true, changed: await markHeld(ctx, group, held) };
  } catch (err) {
    await ctx.db
      .prepare('INSERT OR IGNORE INTO venmo_held (id, group_id, amount_cents, payer, note, subject, received_at, player_id, session_id, tournament_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(held.id, group.id, held.amount_cents, held.payer, held.note, held.subject, held.received_at, held.player_id, held.session_id, held.tournament_id)
      .run();
    throw err;
  }
}

/** The card's Mark paid, as the organizer: the seats the amount pays, else the seat as his own Mark paid takes it. False: already paid. */
async function markHeld(ctx: Ctx, group: GroupRow, h: HeldRow): Promise<boolean> {
  if (!h.player_id) throw new HttpError(409, 'pick_who', 'Pick who paid.');
  if (h.tournament_id) {
    const t = await ctx.db.prepare(`SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE id = ? AND group_id = ?`).bind(h.tournament_id, group.id).first<TournamentRow>();
    const answer = t ? await ticketAnswerNow(ctx, group, t, h.player_id) : null;
    if (t && answer) return ((await ticketActionFor(ctx, group, t.id, { playerId: h.player_id, action: answer.action, cents: answer.cents })) as { changed?: boolean }).changed !== false;
    const k: TicketRow | null = t ? await ticketOf(ctx.db, t.id, h.player_id) : null;
    if (k && ticketPaid({ priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents })) return false;
    throw new HttpError(409, 'tickets_closed', 'That ticket can’t be marked paid now. Look again.');
  }
  const session = h.session_id ? await getSession(ctx.db, group.id, h.session_id) : null;
  if (!session) throw new HttpError(409, 'pick_who', 'Pick who paid.');
  const read = async () => {
    const roster = await loadRoster(ctx.db, session.id);
    const ledger = (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger;
    return { m: seatMoney(session, roster, group, ledger, h.player_id!), ledger };
  };
  let { m, ledger } = await read();
  if (!m) throw new HttpError(409, 'not_in_session', 'That player is not in this game. Look again.');
  if (seatDone(m.row, seatOfRow(ledger, session.id, m.row), h.received_at)) return false;
  if ((m.row.status !== 'confirmed' || session.status === 'canceled') && !lateFeeKind(m.row, session))
    throw new HttpError(409, 'not_confirmed', session.status === 'canceled' ? 'This game was canceled.' : `${m.row.display_name} is not in this game any more. Look again.`);
  if (m.claimedCents !== null) {
    const which = m.claimedCents === h.amount_cents ? null : seatsPaidBy(h.amount_cents, m.ownCents, m.guestCents);
    // What came is what they said they sent, or fits nothing: his own Paid on the I paid, as on the Check card.
    if (!which) return markSeats(ctx, group, session, m, 'all');
    // They said one amount and sent another that does pay seats (tapped I paid for $28, sent $14): the I paid comes off, then those seats.
    await applyPayment(ctx, group, session, h.player_id, false, null, undefined, null, m.seen);
    ({ m, ledger } = await read());
    if (!m) throw new HttpError(409, 'changed', 'This just changed. Look again.');
  }
  if (m.owedCents <= 0) return false;
  return markSeats(ctx, group, session, m, seatsPaidBy(h.amount_cents, m.ownCents, m.guestCents) ?? 'all');
}
