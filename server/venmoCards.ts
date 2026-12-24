// Zip 175 (🎾175.venmo): the backstop card on admin Home. A real Venmo payment to Alex that the site could not match by itself is kept in
// venmo_held (migration 0038) and shown as ONE quiet card: "$28.00 from Ryan Smith", the game's date from the note, and two buttons. "Mark
// paid" (the note names one player and one game or ticket) does what the organizer's own Mark paid does; "Pick who" opens that game's Players
// sheet; "Ignore" drops it. The row is deleted on either button, when the seat is marked paid by anyone, or after 14 days.
//
// Speed: the rows ride the ONE small read admin Home already makes for Zip 160 (venmoHomeRead), and everything else comes from rows Home has
// loaded: no new read and no new trip. Organizer only: nothing here is in any player answer.
//
// Zip 182 (🎾182.followups): a second payment for a spot already paid is a card too: "$14.00 from Ryan Smith" / "Already paid · Tue, Dec 22", with
// only an X. Which payments those are: server/venmoSecond.ts.
import type { Ctx } from './context';
import { requireAdmin } from './auth';
import { applyPayment, setPaymentFor } from './admin';
import { ORGANIZER, STAMP } from './dismissals';
import { moneyPicture } from './credit';
import { setSharesFor } from './guestActions';
import { HttpError } from './http';
import { newId } from './crypto';
import { getSession, loadRoster, settingsOf, sharesFor, type GroupRow, type PlayerRow, type ReadSpec, type RosterRow, type SessionRow } from './repo';
import { ticketActionFor, ticketAnswerNow } from './tournamentTickets';
import { ticketOf, type TicketRow } from './tournamentMoney';
import { TOURNAMENT_COLS, type TournamentRow } from './tournament';
import { flagSeconds } from './venmoSecond';
import * as v from './validate';
import { moneySeen, seatCredit, type CreditRow, type SeatCredit } from '../shared/credit';
import { guestsPayingOf, seatUnits, sharesPaid } from '../shared/guestSpot';
import { lateFeeKind } from '../shared/lateFees';
import { AUTO_FINALIZE } from '../shared/autoFinalize';
import type { VenmoSeenClaim } from '../shared/payCheck';
import { formatShortDate } from '../shared/time';
import type { AdminTournamentView } from '../shared/tournament';
import { CARD_DAYS, seatsPaidBy, type VenmoCard } from '../shared/venmoAutoPaid';
import { type NoteDay, readSiteNote } from '../shared/venmoMail';

/** server/house.ts LOOK_TASK, named here so the two files do not import each other. */
const LOOK_TASK = 'house_look';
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
  /** Zip 182: a second payment for a spot already paid (its email's row says 'already_paid'): only shown, never marked. */
  second?: number | boolean | null;
}

/**
 * Admin Home's one small read: Zip 160's "would mark paid" rows, (Zip 175) the payments waiting for Alex and (Zip 182) the cards he closed with an
 * X (server/dismissals.ts) and (Zip 185) the weekly look's answer (server/house.ts), and (Zip 188) when Auto finalize went on, in the same statement.
 */
export const venmoHomeRead = (groupId: string, nowMs: number): ReadSpec => ({
  sql: `SELECT 'seen' AS what, player_id, session_id, tournament_id, amount_cents, NULL AS id, NULL AS payer, NULL AS note, NULL AS subject, received_at, 0 AS second
        FROM venmo_seen WHERE group_id = ?1 AND result = 'would_mark' AND received_at > ?2
        UNION ALL
        SELECT 'held', player_id, session_id, tournament_id, amount_cents, id, payer, note, subject, received_at,
          EXISTS (SELECT 1 FROM venmo_seen e WHERE e.id = venmo_held.id AND e.reason = 'already_paid')
        FROM venmo_held WHERE group_id = ?1
        UNION ALL
        SELECT 'closed', NULL, NULL, NULL, NULL, alert_key, NULL, NULL, NULL, at, 0 FROM alert_dismissals WHERE group_id = ?1 AND player_id = '${ORGANIZER}' AND alert_key <> '${STAMP}'
        UNION ALL
        SELECT 'house', NULL, NULL, NULL, NULL, detail, task, NULL, NULL, at, 0 FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task IN ('${LOOK_TASK}', '${AUTO_FINALIZE.task}') AND kind = 'mark'`,
  values: [groupId, new Date(nowMs - SEEN_DAYS * DAY_MS).toISOString()],
});

/** `autoSince` (Zip 188): when Auto finalize was switched on, null while off. The 'house' rows say which of the two they are in `payer`. */
export async function venmoHome(ctx: Ctx, groupId: string): Promise<{ seen: VenmoSeenClaim[]; held: HeldRow[]; closed: string[]; house: string | null; autoSince: string | null }> {
  const q = venmoHomeRead(groupId, ctx.nowMs);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<HeldRow & { what: 'seen' | 'held' | 'closed' | 'house' }>()
    .then((r) => r.results ?? [])
    .catch(() => []);
  return {
    seen: rows.filter((r) => r.what === 'seen' && !!r.player_id).map((r) => ({ playerId: r.player_id!, sessionId: r.session_id, tournamentId: r.tournament_id, amountCents: r.amount_cents === null ? null : Number(r.amount_cents) })),
    held: rows.filter((r) => r.what === 'held').map((r) => ({ ...r, group_id: groupId, amount_cents: Number(r.amount_cents) })),
    closed: rows.filter((r) => r.what === 'closed').map((r) => r.id),
    house: rows.find((r) => r.what === 'house' && r.payer === LOOK_TASK)?.id ?? null,
    autoSince: rows.find((r) => r.what === 'house' && r.payer === AUTO_FINALIZE.task)?.received_at ?? null,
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
  /** The player's own share of what is owed, and each guest's (up to 3), with the guests' names in the same order. */
  ownCents: number;
  guestCents: number[];
  guestNames: string[];
  /** Zip 179: an I paid is waiting and guests came after it: what is left on top of it (what Pay and Request ask for), and whose it is. */
  rest: { cents: number; guests: number[] } | null;
}

/** Which people on a seat an amount pays (shared/venmoAutoPaid.ts seatsPaidBy). */
export type SeatsMarked = NonNullable<ReturnType<typeof seatsPaidBy>>;

/** The same sums as Mark paid (server/admin.ts applyPayment) and the Pay screen (server/owed.ts owedOf). Null: the seat has no price. */
export function seatMoney(session: SessionRow, roster: RosterRow[], group: GroupRow, ledger: CreditRow[], playerId: string): SeatMoney | null {
  const row = roster.find((r) => r.player_id === playerId);
  const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
  if (!row || price === undefined) return null;
  const seat = seatCredit(ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
  const onSeat = seat.usedCents + seat.cashCents;
  const owedCents = Math.max(0, price - onSeat);
  const guests = guestsPayingOf(row);
  const pair = guests.length ? sharesPaid(onSeat, price, guests) : null;
  const waiting = row.payment_status === 'paid' && !!row.self_paid_at && !row.refunded_at ? (row.payment_amount_cents ?? 0) : null;
  const above = waiting !== null && guests.length && waiting < price ? sharesPaid(waiting, price, guests) : null;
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
    claimedCents: waiting === null ? null : waiting - onSeat,
    paid: row.payment_status === 'paid' && !row.self_paid_at,
    ownCents: pair ? pair.hostOwesCents : owedCents,
    guestCents: pair ? pair.guests.map((g) => g.owesCents) : [],
    guestNames: guests.map((g) => g.name),
    rest: above && above.hostOwesCents === 0 ? { cents: price - waiting!, guests: above.guests.flatMap((g, i) => (g.owesCents > 0 ? [i] : [])) } : null,
  };
}

/**
 * Mark exactly the people this amount pays: everything the player and their guests owe, only the player's own share, or the ones named.
 * `extCents` (Zip 185, only with everything): extra court time paid on top of `amountCents`, marked together with the seat.
 */
export async function markSeats(ctx: Ctx, group: GroupRow, session: SessionRow, m: SeatMoney, which: SeatsMarked, amountCents: number, extra?: Record<string, unknown>, extCents = 0): Promise<boolean> {
  const playerId = m.row.player_id;
  const out =
    which !== 'all'
      ? await setSharesFor(ctx, group, session, { playerId, host: which === 'own' || which.host, guests: which === 'own' ? [] : which.guests.map((i) => m.guestNames[i]), paid: true, ...(which === 'own' ? {} : { expectCents: amountCents }) }, extra)
      : m.claimedCents !== null && m.claimedCents !== amountCents && m.guestCents.length
      ? // An I paid for less, then a guest came: this money is for all of them, the I paid's part included.
        await setSharesFor(ctx, group, session, { playerId, host: true, guests: m.guestNames, paid: true, expectCents: amountCents }, extra)
      : await setPaymentFor(ctx, group, session, { playerId, paid: true, ...(m.claimedCents === null ? { cents: m.owedCents } : {}), ...(extCents > 0 ? { extCents } : {}), seen: m.seen }, extra);
  return (out as { changed?: boolean }).changed !== false;
}

// ---------- the cards ----------

const firstName = (s: string) => s.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
export const ticketPaid = (k: { priceCents: number; creditCents: number; paidCents: number; claimCents: number }) => k.claimCents === 0 && k.creditCents + k.paidCents >= k.priceCents && k.creditCents + k.paidCents > 0;

/**
 * Is there nothing left to answer about this seat: paid in full, by a mark (Alex's or an email's) made since the email came? Not a waiting
 * I paid, not a pair with one share still owed, and not a seat the player's own credit covered (their Venmo money is then on nothing yet).
 */
function seatDone(row: RosterRow, seat: Pick<SeatCredit, 'usedCents'>, receivedAt: string): boolean {
  return row.payment_status === 'paid' && !row.self_paid_at && (row.payment_updated_at ?? '') >= receivedAt && !(seat.usedCents > 0 && seat.usedCents >= (row.payment_amount_cents ?? 0));
}
/** A pair whose one share was marked at or after the email came: maybe with this very money, so the site never marks more from this card. */
const shareSince = (row: RosterRow, seat: Pick<SeatCredit, 'cashCents'>, receivedAt: string): boolean =>
  !!row.guest_name && seat.cashCents > 0 && (row.payment_updated_at ?? '') >= receivedAt;
const seatOfRow = (ledger: CreditRow[], sessionId: string, r: RosterRow) => seatCredit(ledger, sessionId, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });

/**
 * What this card's Mark paid does right now, or null: it is not clear enough, so the card says Pick who and nothing is guessed.
 *   'confirm'  the I paid waiting is for exactly this amount: it is confirmed.
 *   'all'      the amount pays everything the seat owes (or more), or the player is alone on the seat (as Alex's own Mark paid: what it owes).
 *   'own'      a player and one guest who are both in, and the amount pays the player's share or fits nothing: only the player, never the guest.
 *   a set      Zip 179, a player with guests: the only people whose shares add up to the amount. Two or three guests and no such set: Pick who.
 */
function cardMark(session: SessionRow, m: SeatMoney | null, ledger: CreditRow[], h: Pick<HeldRow, 'received_at' | 'amount_cents'>): 'confirm' | SeatsMarked | null {
  if (!m || m.paid || shareSince(m.row, seatOfRow(ledger, session.id, m.row), h.received_at)) return null;
  const inGame = m.row.status === 'confirmed' && session.status !== 'canceled' && !lateFeeKind(m.row, session);
  if (!inGame && !lateFeeKind(m.row, session)) return null;
  if (m.claimedCents !== null && m.claimedCents === h.amount_cents) return 'confirm';
  // Zip 179: exactly what is left on top of the I paid: the guests who came after it.
  if (inGame && m.rest && m.rest.cents === h.amount_cents) return { host: false, guests: m.rest.guests };
  // A late fee with an I paid for another amount: only Alex can say.
  if (!inGame && m.claimedCents !== null) return null;
  if (m.owedCents <= 0) return null;
  if (h.amount_cents >= m.owedCents || seatUnits(m.row) === 1) return 'all';
  if (!inGame || !m.guestCents.length) return null;
  return seatsPaidBy(h.amount_cents, m.ownCents, m.guestCents) ?? (m.guestCents.length === 1 && m.ownCents > 0 ? 'own' : null);
}

/** The line under the card's title: an unknown email's own subject, else "Tue, Dec 22" or the tournament's name from the note, else nothing. */
export function venmoCardSub(note: string | null, subject: string | null): string {
  if (subject) return subject;
  const n = note ? readSiteNote(note) : null;
  const day = (d: NoteDay) => `${d.weekday}, ${MONTHS[d.month - 1]} ${d.day}`;
  if (n?.kind === 'game') return `${day(n)}${n.extra ? ' + extra time' : ''}`;
  if (n?.kind === 'games') return n.days.map((d) => `${day(d)}${d.count > 1 ? ` (${d.count} games)` : ''}`).join(' · ');
  if (n?.kind === 'extra') return 'Extra court time';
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
  group: GroupRow;
  tour: AdminTournamentView | null;
  tz: string;
  nowMs: number;
}): { cards: VenmoCard[]; gone: string[] } {
  const cards: VenmoCard[] = [];
  const gone: string[] = [];
  const nameOf = new Map(input.players.map((p) => [p.id, p.display_name]));
  for (const h of [...input.held].sort((a, b) => b.received_at.localeCompare(a.received_at))) {
    const sub = venmoCardSub(h.note, h.subject);
    // Zip 182: a second payment for a paid spot. Being paid is its point, so only his X or 14 days ends it, and it never marks anything.
    if (h.second) {
      if (input.nowMs - Date.parse(h.received_at) > CARD_DAYS * DAY_MS) gone.push(h.id);
      else {
        const who = nameOf.get(h.player_id ?? '') ?? '';
        const game = input.sessions.find((s) => s.id === h.session_id);
        const which = game ? formatShortDate(game.starts_at, input.tz) : sub;
        cards.push({ id: h.id, cents: h.amount_cents, payer: h.payer, sub: ['Already paid', firstName(who) === firstName(h.payer ?? '') ? '' : who, which].filter(Boolean).join(' · '), action: 'again' });
      }
      continue;
    }
    const note = h.note ? readSiteNote(h.note) : null;
    const session = h.session_id ? input.sessions.find((s) => s.id === h.session_id) : undefined;
    const row = session && h.player_id ? (input.rosters.get(session.id) ?? []).find((r) => r.player_id === h.player_id) : undefined;
    const ticket = h.tournament_id && h.player_id && input.tour?.id === h.tournament_id ? input.tour.tickets?.find((k) => k.playerId === h.player_id) : undefined;
    // Not sure who or which game: done once EVERY player it could be (that first name, anyone in the group) is in and paid in every game of
    // theirs that day, one of them marked since the email came. Until then it may be the money of one who still owes or has not joined yet.
    const day = !h.player_id && note?.kind === 'game' && !note.extra ? input.sessions.filter((s) => s.status !== 'canceled' && formatShortDate(s.starts_at, input.tz) === venmoCardSub(h.note, null)) : [];
    const people = day.length ? input.players.filter((p) => note?.kind === 'game' && firstName(p.display_name) === firstName(note.name)) : [];
    const seats = people.map((p) => day.flatMap((s) => (input.rosters.get(s.id) ?? []).filter((r) => r.player_id === p.id && r.status === 'confirmed').map((r) => ({ s, r }))));
    const pickedSince =
      seats.length > 0 &&
      seats.every((mine) => mine.length > 0 && mine.every(({ r }) => r.payment_status === 'paid' && !r.self_paid_at)) &&
      seats.some((mine) => mine.some(({ s, r }) => seatDone(r, seatOfRow(input.ledger, s.id, r), h.received_at)));
    if (input.nowMs - Date.parse(h.received_at) > CARD_DAYS * DAY_MS || (row && session && seatDone(row, seatOfRow(input.ledger, session.id, row), h.received_at)) || (ticket && ticketPaid(ticket)) || pickedSince) {
      gone.push(h.id);
      continue;
    }
    const canMark = !!h.player_id && (h.tournament_id ? true : !!session && !!cardMark(session, seatMoney(session, input.rosters.get(session.id) ?? [], input.group, input.ledger, h.player_id), input.ledger, h));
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
  // Zip 182: never one that turned out to be a second payment since this list was made (its own 14 days still end it).
  const old = new Date(ctx.nowMs - CARD_DAYS * DAY_MS).toISOString();
  const sql = `DELETE FROM venmo_held WHERE id = ?1 AND group_id = ?2
    AND (received_at < ?3 OR NOT EXISTS (SELECT 1 FROM venmo_seen e WHERE e.id = ?1 AND e.reason = 'already_paid'))`;
  if (ids.length) await ctx.db.batch(ids.map((id) => ctx.db.prepare(sql).bind(id, groupId, old)));
}

/** A Mark paid that stopped halfway gives its turn up after this long. */
const TURN_MS = 30_000;
const TURN = 'tap:';

/**
 * One card's Mark paid at a time in the whole group (two phones, two cards of one pair). The turn is a mark on the email's own row, taken in one
 * statement; the one who comes second waits for it, up to 5 seconds.
 */
async function withTurn<T>(ctx: Ctx, h: HeldRow, work: () => Promise<T>): Promise<T> {
  let reason: string | null = null;
  const token = `${TURN}${ctx.nowIso}:${newId()}`;
  for (let i = 0; ; i++) {
    const before = await ctx.db.prepare('SELECT reason FROM venmo_seen WHERE id = ?').bind(h.id).first<{ reason: string | null }>();
    reason = before?.reason?.startsWith(TURN) ? 'changed' : (before?.reason ?? null);
    const got = await ctx.db
      .prepare("UPDATE venmo_seen SET reason = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM venmo_seen WHERE group_id = ?3 AND reason >= ?4 AND reason < 'tap;')")
      .bind(token, h.id, h.group_id, `${TURN}${new Date(ctx.nowMs - TURN_MS).toISOString()}`)
      .run();
    if ((got.meta?.changes ?? 0) === 1) break;
    if (i >= 20) throw new HttpError(409, 'changed', 'This just changed. Look again.');
    await new Promise((r) => setTimeout(r, 250));
  }
  try {
    return await work();
  } finally {
    await ctx.db.prepare('UPDATE venmo_seen SET reason = ? WHERE id = ? AND reason = ?').bind(reason, h.id, token).run().catch(() => {});
  }
}

/**
 * POST /api/admin/venmo-card/:id { action: 'paid' | 'pick' | 'ignore' }. Mark paid marks first and deletes the row after, so nothing that breaks
 * in between loses the payment; it reads everything fresh once it is its turn, so the same card never pays twice.
 */
export async function venmoCardTap(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'card');
  const action = v.oneOf(body.action, 'action', ['paid', 'pick', 'ignore'] as const);
  const find = () => ctx.db.prepare('SELECT * FROM venmo_held WHERE id = ? AND group_id = ?').bind(id, group.id).first<HeldRow>();
  const drop = async () => ((await ctx.db.prepare('DELETE FROM venmo_held WHERE id = ? AND group_id = ?').bind(id, group.id).run()).meta?.changes ?? 0) === 1;
  const answered = () => new HttpError(409, 'answered', 'This one was already answered.');
  if (action === 'ignore') return { ok: true, changed: await drop() };
  // Zip 182: a second payment only ever goes away by its X. A tap from a page opened before it became one changes nothing.
  if (await ctx.db.prepare("SELECT 1 AS x FROM venmo_seen WHERE id = ? AND group_id = ? AND reason = 'already_paid'").bind(id, group.id).first()) throw answered();
  if (action === 'pick') return { ok: true, changed: await drop() };
  const held = await find();
  if (!held) throw answered();
  return withTurn(ctx, held, async () => {
    const now = await find();
    if (!now) throw answered();
    const changed = await markHeld(ctx, group, now);
    // Zip 182: this payment is now the one on that spot, so another one for it can be told apart (server/venmoSecond.ts).
    const at = { playerId: now.player_id!, sessionId: now.session_id ?? undefined, tournamentId: now.tournament_id ?? undefined };
    if (changed) await ctx.db.prepare('UPDATE venmo_seen SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id).run().catch(() => {});
    await drop();
    if (changed) await flagSeconds(ctx, group.id, at).catch(() => {});
    return { ok: true, changed };
  });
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
  // The money rows first, the seat after: a mark that lands in between shows on the seat (never new money on a seat that looks untouched).
  const read = async () => {
    const ledger = (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger;
    const m = seatMoney(session, await loadRoster(ctx.db, session.id), group, ledger, h.player_id!);
    return { m, ledger, todo: cardMark(session, m, ledger, h) };
  };
  let { m, ledger, todo } = await read();
  if (!m) throw new HttpError(409, 'not_in_session', 'That player is not in this game. Look again.');
  if (seatDone(m.row, seatOfRow(ledger, session.id, m.row), h.received_at)) return false;
  if (!todo) throw new HttpError(409, 'pick_who', session.status === 'canceled' ? 'This game was canceled. Look again.' : `Look at ${m.row.display_name} in the game first.`);
  if (m.claimedCents !== null && todo !== 'confirm' && m.rest?.cents !== h.amount_cents) {
    // They said one amount and another came (tapped I paid for $28 and sent $14, or for $14 before the price went down to $11): the I paid
    // comes off, and the seat is marked for what it owes now, so nobody gets credit for money that never came.
    await applyPayment(ctx, group, session, h.player_id, false, null, undefined, null, m.seen, undefined, true);
    ({ m, ledger, todo } = await read());
    if (!m || !todo || m.claimedCents !== null) throw new HttpError(409, 'changed', 'This just changed. Look again.');
  }
  if (!(await markSeats(ctx, group, session, m, todo === 'confirm' ? 'all' : todo, h.amount_cents))) throw new HttpError(409, 'changed', 'This just changed. Look again.');
  return true;
}
