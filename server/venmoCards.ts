// Zip 175 (🎾175.venmo): the backstop card on admin Home. A real Venmo payment to Alex that the site could not match by itself is kept in
// venmo_held (migration 0038) and shown as ONE quiet card. Zip 186 (🎾186.venmo): "Vic Lane sent $14" / "Dec 22 · note not readable", with the same
// actions as the Venmo card in Settings (server/venmoTap.ts has both). The row is deleted when it is answered in either place, when the seat is
// marked paid by anyone (the payment then counts as that game's), or after 14 days.
//
// Speed: the rows ride the ONE small read admin Home already makes for Zip 160 (venmoHomeRead), and everything else comes from rows Home has
// loaded: no new read and no new trip. Organizer only: nothing here is in any player answer.
//
// Zip 182 (🎾182.followups): a second payment for a spot already paid is a card too: "$14.00 from Ryan Smith" / "Already paid · Tue, Dec 22", with
// only an X. Which payments those are: server/venmoSecond.ts.
import type { Ctx } from './context';
import { setPaymentFor } from './admin';
import { ORGANIZER, STAMP } from './dismissals';
import { setSharesFor } from './guestActions';
import { HttpError } from './http';
import { newId } from './crypto';
import { settingsOf, sharesFor, type GroupRow, type ReadSpec, type RosterRow, type SessionRow } from './repo';
import { type Picture, pickOf } from './venmoPicks';
import { moneySeen, seatCredit, type CreditRow, type SeatCredit } from '../shared/credit';
import { guestsPayingOf, sharesPaid } from '../shared/guestSpot';
import { AUTO_FINALIZE } from '../shared/autoFinalize';
import type { VenmoSeenClaim } from '../shared/payCheck';
import { formatShortDate } from '../shared/time';
import { CARD_DAYS, ELSEWHERE, IGNORED, reasonWords, seatsPaidBy, type VenmoCard } from '../shared/venmoAutoPaid';
import { type NoteDay, readBareNote, readSiteNote } from '../shared/venmoMail';
import { senderKey } from '../shared/venmoWho';

/** server/house.ts LOOK_TASK and DRIVE_TASK, named here so the two files do not import each other. */
const LOOK_TASK = 'house_look';
const DRIVE_TASK = 'drive_backup';
const DAY_MS = 86_400_000;
export const TURN = 'tap:';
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
  /** Zip 186: why it was not marked, who this sender was taught to be, and how many earlier payments of theirs Alex ignored. */
  reason?: string | null;
  taught?: string | null;
  ignored?: number;
}

/**
 * Admin Home's one small read: Zip 160's "would mark paid" rows, (Zip 175) the payments waiting for Alex and (Zip 182) the cards he closed with an
 * X (server/dismissals.ts) and (Zip 185) the weekly look's answer (server/house.ts), (Zip 217) the last month saved to Drive, and (Zip 188) when Auto finalize went on, in the same statement.
 */
export const venmoHomeRead = (groupId: string, nowMs: number): ReadSpec => ({
  // At most FIVE lists in one query: Cloudflare refuses a sixth ("too many terms in compound SELECT"), and then every card is gone.
  sql: `SELECT CASE WHEN result = 'would_mark' THEN 'seen' ELSE 'mail' END AS what, player_id, session_id, tournament_id, amount_cents, NULL AS id, NULL AS payer, NULL AS note, NULL AS subject, received_at,
          0 AS second, NULL AS reason, 0 AS ignored
        FROM venmo_seen WHERE group_id = ?1 AND received_at > ?2 AND (result = 'would_mark' OR (result = 'marked_paid' AND player_id IS NOT NULL AND EXISTS (SELECT 1 FROM venmo_held WHERE group_id = ?1)))
        UNION ALL
        SELECT 'held', h.player_id, h.session_id, h.tournament_id, h.amount_cents, h.id, h.payer, h.note, h.subject, h.received_at, COALESCE(e.reason = 'already_paid', 0), e.reason,
          (SELECT COUNT(*) FROM venmo_seen i WHERE i.group_id = ?1 AND i.payer = h.payer AND i.reason LIKE '${IGNORED}%')
        FROM venmo_held h LEFT JOIN venmo_seen e ON e.id = h.id WHERE h.group_id = ?1
        UNION ALL
        SELECT 'taught', player_id, NULL, NULL, NULL, NULL, payer, NULL, NULL, NULL, 0, NULL, 0 FROM venmo_senders WHERE group_id = ?1 AND player_id IS NOT NULL AND EXISTS (SELECT 1 FROM venmo_held WHERE group_id = ?1)
        UNION ALL
        SELECT 'closed', NULL, NULL, NULL, NULL, alert_key, NULL, NULL, NULL, at, 0, NULL, 0 FROM alert_dismissals WHERE group_id = ?1 AND player_id = '${ORGANIZER}' AND alert_key <> '${STAMP}'
        UNION ALL
        SELECT 'house', NULL, NULL, NULL, NULL, detail, task, NULL, NULL, at, 0, NULL, 0 FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task IN ('${LOOK_TASK}', '${DRIVE_TASK}', '${AUTO_FINALIZE.task}') AND kind = 'mark'`,
  values: [groupId, new Date(nowMs - SEEN_DAYS * DAY_MS).toISOString()],
});

/** The marks payments made themselves (venmoPicks.ts Picture.byMail). */
export const mailMarks = (rows: { player_id: string | null; session_id: string | null; tournament_id: string | null }[]): Set<string> => new Set(rows.map((r) => `${r.player_id}:${r.session_id ?? r.tournament_id ?? ''}`));

/** `autoSince` (Zip 188): when Auto finalize was switched on, null while off. The 'house' rows say which of the three they are in `payer`. */
export async function venmoHome(ctx: Ctx, groupId: string): Promise<{ seen: VenmoSeenClaim[]; held: HeldRow[]; byMail: Set<string>; closed: string[]; house: string | null; drive: string | null; autoSince: string | null }> {
  const q = venmoHomeRead(groupId, ctx.nowMs);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<HeldRow & { what: 'seen' | 'held' | 'mail' | 'taught' | 'closed' | 'house' }>()
    .then((r) => r.results ?? [])
    .catch(() => []);
  const taught = new Map(rows.filter((r) => r.what === 'taught').map((r) => [r.payer, r.player_id]));
  return {
    seen: rows.filter((r) => r.what === 'seen' && !!r.player_id).map((r) => ({ playerId: r.player_id!, sessionId: r.session_id, tournamentId: r.tournament_id, amountCents: r.amount_cents === null ? null : Number(r.amount_cents) })),
    held: rows.filter((r) => r.what === 'held').map((r) => ({ ...r, group_id: groupId, amount_cents: Number(r.amount_cents), taught: taught.get(senderKey(r.payer ?? '')) ?? null, ignored: Number(r.ignored) })),
    byMail: mailMarks(rows.filter((r) => r.what === 'mail')),
    closed: rows.filter((r) => r.what === 'closed').map((r) => r.id),
    house: rows.find((r) => r.what === 'house' && r.payer === LOOK_TASK)?.id ?? null,
    drive: rows.find((r) => r.what === 'house' && r.payer === DRIVE_TASK)?.id ?? null,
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
/**
 * Zip 186: whose shares a mark is for, on its History line, so taking it off again takes off exactly those: not the guest somebody else's payment
 * paid before. Nothing when it is the whole seat, all of it.
 */
export function shareNames(m: SeatMoney, which: SeatsMarked): { venmoFor?: { host: boolean; guests: string[] } } {
  if (!m.guestNames.length) return {};
  const host = which === 'all' ? m.ownCents > 0 : which === 'own' || which.host;
  const guests = which === 'own' ? [] : which === 'all' ? m.guestNames.filter((_, i) => m.guestCents[i] > 0) : which.guests.map((i) => m.guestNames[i]);
  return host && guests.length === m.guestNames.length ? {} : { venmoFor: { host, guests } };
}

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
const seatOfRow = (ledger: CreditRow[], sessionId: string, r: RosterRow) => seatCredit(ledger, sessionId, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });

/** Which game or tournament a payment's own words name: an unknown email's own subject, else "Tue, Dec 22" or the tournament's name from the note, else nothing. */
export function venmoCardSub(note: string | null, subject: string | null): string {
  if (subject) return subject;
  const n = note ? (readSiteNote(note) ?? readBareNote(note)) : null;
  const day = (d: NoteDay) => `${d.weekday}, ${MONTHS[d.month - 1]} ${d.day}`;
  if (n?.kind === 'game') return `${day(n)}${'extra' in n && n.extra ? ' + extra time' : ''}`;
  if (n?.kind === 'games') return n.days.map((d) => `${day(d)}${d.count > 1 ? ` (${d.count} games)` : ''}`).join(' · ');
  if (n?.kind === 'extra') return 'Extra court time';
  if (n?.kind === 'ticket') return n.tournament;
  return '';
}

/**
 * Has the game or ticket this payment is for been marked paid somewhere else since it came (the game, Money, Players)? Then where, else null.
 * Not sure who or which game (two players share the name): done once EVERY player it could be is in and paid in every game of theirs that day,
 * one of them marked since the email came. Until then it may be the money of one who still owes or has not joined yet.
 */
export function doneElsewhere(h: Pick<HeldRow, 'player_id' | 'session_id' | 'tournament_id' | 'note' | 'received_at'>, p: Picture): { playerId: string; sessionId?: string; tournamentId?: string } | null {
  const tz = p.group.timezone;
  const session = h.session_id ? p.sessions.find((s) => s.id === h.session_id) : undefined;
  const row = session && h.player_id ? (p.rosters.get(session.id) ?? []).find((r) => r.player_id === h.player_id) : undefined;
  if (row && session && seatDone(row, seatOfRow(p.ledger, session.id, row), h.received_at)) return { playerId: row.player_id, sessionId: session.id };
  const ticket = h.tournament_id && h.player_id && p.tour?.id === h.tournament_id ? p.tour.tickets?.find((k) => k.playerId === h.player_id) : undefined;
  if (ticket && ticketPaid(ticket)) return { playerId: h.player_id!, tournamentId: h.tournament_id! };
  const note = h.note ? readSiteNote(h.note) : null;
  const day = !h.player_id && note?.kind === 'game' && !note.extra ? p.sessions.filter((s) => s.status !== 'canceled' && formatShortDate(s.starts_at, tz) === venmoCardSub(h.note, null)) : [];
  const people = day.length ? p.players.filter((x) => note?.kind === 'game' && firstName(x.display_name) === firstName(note.name)) : [];
  const seats = people.map((x) => day.flatMap((s) => (p.rosters.get(s.id) ?? []).filter((r) => r.player_id === x.id && r.status === 'confirmed').map((r) => ({ s, r }))));
  if (!seats.length || !seats.every((mine) => mine.length > 0 && mine.every(({ r }) => r.payment_status === 'paid' && !r.self_paid_at))) return null;
  const hit = seats.flat().find(({ s, r }) => seatDone(r, seatOfRow(p.ledger, s.id, r), h.received_at));
  return hit ? { playerId: hit.r.player_id, sessionId: hit.s.id } : null;
}

export type Gone = { id: string; at: ReturnType<typeof doneElsewhere> };

/** The cards to show, newest first, and the rows that are finished: marked paid somewhere else (`at` says where), or 14 days old. */
export function venmoCardsOf(held: HeldRow[], p: Picture, nowMs: number): { cards: VenmoCard[]; gone: Gone[] } {
  const cards: VenmoCard[] = [];
  const gone: Gone[] = [];
  const nameOf = new Map(p.players.map((x) => [x.id, x.display_name]));
  for (const h of [...held].sort((a, b) => b.received_at.localeCompare(a.received_at))) {
    const base = { id: h.id, cents: h.amount_cents, payer: h.payer, at: h.received_at, why: reasonWords(h.reason?.startsWith(TURN) ? 'changed' : h.reason) };
    const old = nowMs - Date.parse(h.received_at) > CARD_DAYS * DAY_MS;
    // Zip 182: a second payment for a paid spot. Being paid is its point, so only his X or 14 days ends it, and it never marks anything.
    if (h.second) {
      if (old) gone.push({ id: h.id, at: null });
      else {
        const who = nameOf.get(h.player_id ?? '') ?? '';
        const game = p.sessions.find((s) => s.id === h.session_id);
        const which = game ? formatShortDate(game.starts_at, p.group.timezone) : venmoCardSub(h.note, h.subject);
        cards.push({ ...base, sub: ['Already paid', firstName(who) === firstName(h.payer ?? '') ? '' : who, which].filter(Boolean).join(' · '), action: 'again' });
      }
      continue;
    }
    const at = doneElsewhere(h, p);
    if (at || old) {
      gone.push({ id: h.id, at });
      continue;
    }
    cards.push({
      ...base,
      sub: '',
      action: 'pick',
      pick: pickOf(p, h, h.taught ?? null, h.ignored ?? 0),
      ...(h.session_id && p.sessions.some((s) => s.id === h.session_id && s.status !== 'canceled') ? { sessionId: h.session_id } : {}),
      ...(h.player_id ? { playerId: h.player_id } : {}),
      ...(h.tournament_id ? { tournamentId: h.tournament_id } : {}),
    });
  }
  return { cards, gone };
}

/**
 * The finished rows leave Home. Zip 186: one whose game was marked paid somewhere else keeps where on the email's own row, so Settings shows its
 * green check (and server/venmoSecond.ts knows which money that mark was).
 */
export async function settleHeld(ctx: Ctx, groupId: string, list: Gone[]): Promise<void> {
  if (!list.length) return;
  const old = new Date(ctx.nowMs - CARD_DAYS * DAY_MS).toISOString();
  // Zip 182: never one that turned out to be a second payment since this list was made (its own 14 days still end it), nor one being tapped.
  const drop = `DELETE FROM venmo_held WHERE id = ?1 AND group_id = ?2
    AND (received_at < ?3 OR NOT EXISTS (SELECT 1 FROM venmo_seen e WHERE e.id = ?1 AND (e.reason = 'already_paid' OR e.reason LIKE '${TURN}%')))`;
  await ctx.db.batch(
    list.flatMap(({ id, at }) => [
      ...(at
        ? [
            ctx.db
              .prepare(
                `UPDATE venmo_seen SET reason = '${ELSEWHERE}', player_id = ?1, session_id = ?2, tournament_id = ?3 WHERE id = ?4 AND group_id = ?5 AND result IN ('no_match', 'would_mark')
                   AND COALESCE(reason, '') <> 'already_paid' AND COALESCE(reason, '') NOT LIKE '${TURN}%' AND COALESCE(reason, '') NOT LIKE '${IGNORED}%'`,
              )
              .bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id, groupId),
          ]
        : []),
      ctx.db.prepare(drop).bind(id, groupId, old),
    ]),
  );
}

/** What stands behind a turn: "|{…}", or nothing. */
export const planPart = (reason: string | null | undefined): string => (reason?.startsWith(TURN) && reason.includes('|') ? reason.slice(reason.indexOf('|')) : '');
/** A turn nobody has any more ("!" sorts before every date), with its plan. */
export const stoppedTurn = (plan: string): string => `${TURN}!${plan}`;
/** A Mark paid that stopped halfway gives its turn up after this long. */
const TURN_MS = 30_000;
/** What a tap's turn starts with, and (SQL) a turn that still counts, as `reason` conditions: ?floor is turnFloor(). */
export const turnFloor = (nowMs: number) => `${TURN}${new Date(nowMs - TURN_MS).toISOString()}`;

/**
 * One card's Mark paid at a time in the whole group (two phones, two cards of one pair). The turn is a mark on the email's own row, taken in one
 * statement; the one who comes second waits for it, up to 5 seconds. `work` gets the reason the row had before, and this turn's own mark. What an
 * Apply to two games wrote behind its turn (server/venmoTap.ts Plan) goes along with every turn after it, until it is settled.
 */
export async function withTurn<T>(ctx: Ctx, h: { id: string; group_id: string }, work: (reason: string | null, token: string) => Promise<T>): Promise<T> {
  let reason: string | null = null;
  let token = '';
  let plan = '';
  for (let i = 0; ; i++) {
    const before = await ctx.db.prepare('SELECT reason FROM venmo_seen WHERE id = ?').bind(h.id).first<{ reason: string | null }>();
    reason = before?.reason?.startsWith(TURN) ? 'changed' : (before?.reason ?? null);
    plan = planPart(before?.reason);
    token = `${TURN}${ctx.nowIso}:${newId()}${plan}`;
    // The reason just read is still the one there: another tap or an Ignore in between is never written over.
    const got = await ctx.db
      .prepare("UPDATE venmo_seen SET reason = ?1 WHERE id = ?2 AND reason IS ?5 AND NOT EXISTS (SELECT 1 FROM venmo_seen WHERE group_id = ?3 AND reason >= ?4 AND reason < 'tap;')")
      .bind(token, h.id, h.group_id, turnFloor(ctx.nowMs), before?.reason ?? null)
      .run();
    if ((got.meta?.changes ?? 0) === 1) break;
    if (i >= 20) throw new HttpError(409, 'changed', 'This just changed. Look again.');
    await new Promise((r) => setTimeout(r, 250));
  }
  try {
    return await work(reason, token);
  } finally {
    await ctx.db.prepare('UPDATE venmo_seen SET reason = ? WHERE id = ? AND reason = ?').bind(plan ? stoppedTurn(plan) : reason, h.id, token).run().catch(() => {});
  }
}
