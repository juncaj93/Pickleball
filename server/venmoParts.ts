// Zip 185 (🎾185.autopilot): what one Venmo payment pays, when that is more than one seat: several games, extra court time (alone or with a
// game), or a payment whose note is the payer's own words. The rule is Alex's: never mark when more than one explanation fits. Here that means:
//   several games   the note names them; every one of them must be the player's, none of it paid, and the amount exactly all they owe on them.
//   extra time      the note says so, or the game's money and the extra time together are the only way to that amount.
//   own words       (findOwn, from server/venmoAutoPaid.ts findMatch: the payer is one player and the note says pickleball and nothing else) every single thing that player
//                   could be paying is laid out, and exactly one set of them adds up to the amount.
// Reading only, but for markParts at the end, which goes through the same code as the organizer's own Mark paid on each.
import type { Ctx } from './context';
import { moneyPicture } from './credit';
import { adminExtensionPayment } from './extension';
import { flatOf, loadRoster, settingsOf, type GroupRow, type RosterRow, type SessionRow } from './repo';
import { ticketActionFor, ticketAnswerNow } from './tournamentTickets';
import { TOURNAMENT_COLS, type TournamentRow } from './tournament';
import { markSeats, shareNames, seatMoney, type SeatMoney, type SeatsMarked } from './venmoCards';
import type { CreditRow } from '../shared/credit';
import { extOwed } from '../shared/extension';
import { seatUnits } from '../shared/guestSpot';
import { lateFeeKind } from '../shared/lateFees';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { seatsPaidBy, type VenmoReason } from '../shared/venmoAutoPaid';
import { type NoteDay, type NoteSays, type SiteNote, weekdayName } from '../shared/venmoMail';

/** One thing a payment pays. `cents`: exactly what it takes of the payment. */
export type Part =
  /** `extCents`: extra court time marked together with the seat ("$17 (incl. $3 extension)"); part of `cents`. */
  | { kind: 'game'; session: SessionRow; money: SeatMoney; which: SeatsMarked; cents: number; extCents: number }
  | { kind: 'ticket'; t: TournamentRow; body: Record<string, unknown>; cents: number }
  /** One game's share of extra court time, by itself. */
  | { kind: 'extra'; session: SessionRow; cents: number };

/** All of it is for one player. */
export interface Found {
  playerId: string;
  parts: Part[];
}

/** Zip 175: no match, why, and as much as the note does say for certain (the card uses it). `playerId` only with its one game or tournament. */
export interface NotFound {
  why: VenmoReason;
  playerId?: string;
  sessionId?: string;
  tournamentId?: string;
}
export type Verdict = { found: Found } | NotFound;

/** The card's row, and the email's: the player, and the one game or tournament when it is only one. */
export function spotOf(f: Found): { playerId: string; sessionId?: string; tournamentId?: string } {
  const p = f.parts.length === 1 ? f.parts[0] : null;
  return { playerId: f.playerId, ...(p?.kind === 'game' ? { sessionId: p.session.id } : p?.kind === 'ticket' ? { tournamentId: p.t.id } : {}) };
}

/** At most this many marks from one email: each takes about 12 database calls and Cloudflare allows 50 per visit (two take 39, three 51; tests/zip185-venmo.test.ts counts them). More is a card. */
export const MAX_PARTS = 2;

// ---------- which game ----------

/** How far a note's date may be from the payment (a game paid weeks late still counts; a year off does not). */
const DATE_WINDOW_MS = 120 * 86_400_000;

/** The calendar day the note names ("Tue Dec 15"), in the year that makes it that weekday nearest the payment, or null. */
export function noteDay(note: NoteDay, tz: string, paidAtMs: number): { y: number; m: number; d: number } | null {
  const ref = localParts(paidAtMs, tz).year;
  let best: { y: number; m: number; d: number; gap: number } | null = null;
  for (const y of [ref - 1, ref, ref + 1]) {
    const at = new Date(Date.UTC(y, note.month - 1, note.day));
    if (at.getUTCMonth() !== note.month - 1 || weekdayName(at.getUTCDay()) !== note.weekday) continue;
    const gap = Math.abs(zonedTimeToUtc(y, note.month, note.day, 12, 0, tz) - paidAtMs);
    if (gap <= DATE_WINDOW_MS && (!best || gap < best.gap)) best = { y, m: note.month, d: note.day, gap };
  }
  return best ? { y: best.y, m: best.m, d: best.d } : null;
}

/** The games (not canceled) on the day a note names, earliest first. */
export async function gamesOn(ctx: Ctx, group: GroupRow, note: NoteDay, paidAtMs: number): Promise<SessionRow[]> {
  const day = noteDay(note, group.timezone, paidAtMs);
  if (!day) return [];
  const next = new Date(Date.UTC(day.y, day.m - 1, day.d + 1));
  const from = new Date(zonedTimeToUtc(day.y, day.m, day.d, 0, 0, group.timezone)).toISOString();
  const to = new Date(zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, group.timezone)).toISOString();
  return (await ctx.db.prepare("SELECT * FROM sessions WHERE group_id = ? AND starts_at >= ? AND starts_at < ? AND status <> 'canceled' ORDER BY starts_at").bind(group.id, from, to).all<SessionRow>()).results ?? [];
}

// ---------- one seat ----------

/**
 * The people on a seat this amount pays, or null.
 * An "I paid" still waiting for Alex: Mark paid confirms it. The amount must be what they said they sent (the I paid minus credit on it).
 * Otherwise what the Pay screen asks for: the price now minus credit (and cash held) on the seat. Zip 175: with a guest in, everything
 * the player and the guest owe (the guest's share is on the player's own seat), or only the player's own share.
 * Zip 179: up to 3 guests, and any set of the unpaid people that only adds up one way. An I paid for less than the seat owes now (a guest
 * was added after it): the amount can also be everything the player and the guests owe.
 */
export function whichSeats(m: SeatMoney, amountCents: number): SeatsMarked | null {
  if (m.claimedCents === null) return seatsPaidBy(amountCents, m.ownCents, m.guestCents);
  if (m.claimedCents === amountCents) return 'all';
  if (m.guestCents.length && m.claimedCents < m.owedCents && amountCents === m.owedCents) return 'all';
  // Or exactly what is left on top of the I paid (Pay and the one Request ask for that): the guests, and the I paid keeps waiting.
  return m.rest && amountCents === m.rest.cents ? { host: false, guests: m.rest.guests } : null;
}

/** What a seat takes in full: what they said they sent, or what it owes. 0: nothing to pay here. */
export const dueOf = (m: SeatMoney): number => (m.paid ? 0 : Math.max(0, m.claimedCents ?? m.owedCents));

// ---------- extra court time ----------

export interface ExtraShare {
  sessionId: string;
  /** Still owed, no I paid on it. */
  openCents: number;
  /** An I paid waiting for Alex. */
  claimCents: number;
  /** The whole share after credit, paid or not. */
  fullCents: number;
  /** The seat it was paid together with ("$17 due"), or null. */
  via: string | null;
  paidAt: string | null;
}

/** The player's shares of extra court time, any game, however old. */
export async function extraOf(ctx: Ctx, playerId: string): Promise<ExtraShare[]> {
  const { results } = await ctx.db
    .prepare('SELECT session_id, ext_cents, ext_credit_cents, ext_paid_cents, ext_claim_cents, ext_via, ext_paid_at FROM session_players WHERE player_id = ? AND (ext_cents IS NOT NULL OR ext_via IS NOT NULL)')
    .bind(playerId)
    .all<Pick<RosterRow, 'ext_cents' | 'ext_credit_cents' | 'ext_paid_cents' | 'ext_claim_cents' | 'ext_via'> & { session_id: string; ext_paid_at: string | null }>();
  return extraShares(results ?? []);
}
/** The same from seats already read. */
export const extraShares = (rows: readonly (Pick<RosterRow, 'session_id' | 'ext_cents' | 'ext_credit_cents' | 'ext_paid_cents' | 'ext_claim_cents' | 'ext_via'> & { ext_paid_at?: string | null })[]): ExtraShare[] =>
  rows.filter((r) => (r.ext_cents ?? null) !== null || (r.ext_via ?? null) !== null).map((r) => ({ sessionId: r.session_id, openCents: extOwed(r), claimCents: Number(r.ext_claim_cents ?? 0), fullCents: Math.max(0, Number(r.ext_cents ?? 0) - Number(r.ext_credit_cents ?? 0)), via: r.ext_via ?? null, paidAt: r.ext_paid_at ?? null }));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const openExtra = (shares: ExtraShare[]) => sum(shares.map((s) => s.openCents));
export const claimedVia = (shares: ExtraShare[], seatId: string) => sum(shares.filter((s) => s.via === seatId).map((s) => s.claimCents));

/**
 * A seat and extra time in one payment, or null (not that), or 'unclear'. `says`: the note itself says "+ extra time".
 * Paid together on the site, I paid tapped: the seat's I paid and the extra time's (it follows the seat). Not tapped: all the seat owes plus every
 * share still owed, which is what "$17 due" asks for.
 */
export function withExtra(m: SeatMoney, shares: ExtraShare[], amountCents: number, says: boolean): { which: SeatsMarked; extCents: number } | 'unclear' | null {
  const open = openExtra(shares);
  const follows = claimedVia(shares, m.row.id);
  const linked = shares.some((s) => s.via === m.row.id);
  if (follows > 0) return m.claimedCents !== null && !m.rest && amountCents === m.claimedCents + follows ? { which: 'all', extCents: 0 } : 'unclear';
  // Extra time once paid with this seat, and the seat unpaid again: only Alex can say.
  if (linked) return 'unclear';
  const due = dueOf(m);
  if (open > 0 && due > 0 && !m.rest && amountCents === due + open) return says || !whichSeats(m, amountCents) ? { which: 'all', extCents: open } : 'unclear';
  return says ? 'unclear' : null;
}

/**
 * Zip 195: a payment of exactly the up-front price for a game that finalized cheaper since ("$14", and it is $10 now): what is over, else 0. Only a
 * played seat nothing was said about yet: no I paid waiting, no late fee, no extra court time.
 */
export function overOn(session: SessionRow, m: SeatMoney | null, shares: ExtraShare[], group: GroupRow, cents: number): number {
  if (!m || m.paid || m.claimedCents !== null || m.owedCents <= 0 || !session.finalized_at || session.status === 'canceled') return 0;
  if (m.row.status !== 'confirmed' || m.row.played !== 1 || lateFeeKind(m.row, session)) return 0;
  if (shares.some((s) => s.via === m.row.id || (s.sessionId === session.id && s.openCents + s.claimCents > 0))) return 0;
  const cheaper = (flatOf(session, settingsOf(group)) - Number(session.final_price_cents ?? 0)) * seatUnits(m.row);
  return cheaper > 0 && cents === m.owedCents + cheaper ? cheaper : 0;
}
/** Every game of this player's it could be: only when there is exactly one is it offered (server/venmoPicks.ts), and the money moved (server/venmoTap.ts). */
export function oversOf(p: { group: GroupRow; sessions: SessionRow[]; rosters: Map<string, RosterRow[]>; ledger: CreditRow[] }, playerId: string, cents: number): { session: SessionRow; money: SeatMoney; over: number }[] {
  const shares = extraShares([...p.rosters.values()].flat().filter((r) => r.player_id === playerId));
  return p.sessions.flatMap((session) => {
    const roster = p.rosters.get(session.id) ?? [];
    const money = session.finalized_at && roster.some((r) => r.player_id === playerId) ? seatMoney(session, roster, p.group, p.ledger, playerId) : null;
    const over = overOn(session, money, shares, p.group, cents);
    return money && over ? [{ session, money, over }] : [];
  });
}

// ---------- money Alex counted by hand ----------

const HAND_ON = ['marked_paid', 'extension_marked_paid', 'extension_confirmed', 'tournament_ticket_marked_paid', 'tournament_ticket_confirmed', 'credit_adjusted'];
const HAND_OFF = ['marked_unpaid', 'extension_unmarked'];

/**
 * Alex often marks a payment before Google forwards its email. A seat marked in full says so itself, but one share of a seat with guests, or one
 * of two shares of extra time, leaves something open that the same amount would fit. So: did he count money by hand for this player, on anything
 * this match would mark, from half an hour before the payment on (History knows; a mark by an email has `venmo`)? Then only he can say.
 * `anything`: the payer's own words name no game, so any mark or credit of theirs by hand counts.
 */
export async function countedByHand(ctx: Ctx, group: GroupRow, f: Found, paidAtMs: number, anything: boolean): Promise<boolean> {
  const { results } = await ctx.db
    .prepare(
      `SELECT action, session_id, details_json, created_at, (SELECT display_name FROM players WHERE id = ?2) AS name FROM admin_audit_log
       WHERE group_id = ?1 AND action IN (${[...HAND_ON, ...HAND_OFF, 'guest_added'].map((a) => `'${a}'`).join(', ')}) AND created_at >= ?3 ORDER BY created_at`,
    )
    .bind(group.id, f.playerId, new Date(paidAtMs - JUST_PAID_MS).toISOString())
    .all<{ action: string; session_id: string | null; details_json: string | null; created_at: string; name: string }>();
  // What he counted, by where: each amount (null: not known, so it fits anything), and whether that was after the payment.
  const open = new Map<string, { cents: number | null; after: boolean }[]>();
  for (const r of results ?? []) {
    const d = JSON.parse(r.details_json || '{}') as Record<string, unknown>;
    // A mark by an email, or (Zip 186) by a payment Alex applied, is not money by hand; neither is that mark taken off again.
    if (d.venmo === true || d.venmoId || (d.playerId ? d.playerId !== f.playerId : d.player !== r.name)) continue;
    if (r.action === 'credit_adjusted' && !(Number(d.deltaCents) > 0)) continue;
    const at = r.action === 'credit_adjusted' ? 'credit' : `${r.action.startsWith('extension') ? 'extra' : r.session_id ? 'seat' : 'other'}:${r.session_id ?? ''}`;
    const list = open.get(at) ?? [];
    const cents = Number(d.deltaCents ?? d.cashCents ?? d.amountCents) || null;
    if (r.action === 'guest_added') {
      // Something new to pay after his mark, and the payment came after that: it is for the guest.
      if (Date.parse(r.created_at) <= paidAtMs) open.delete(at);
    } else if (!HAND_OFF.includes(r.action)) open.set(at, [...list, { cents, after: Date.parse(r.created_at) > paidAtMs }]);
    // Taken back since: one share, or all of it.
    else if (d.share && list.some((x) => x.cents === cents)) open.set(at, list.filter((_, i) => i !== list.findIndex((x) => x.cents === cents)));
    else open.delete(at);
  }
  const counted = [...open].filter(([, l]) => l.length > 0);
  if (anything) return counted.length > 0;
  const mine = counted.filter(([at]) => f.parts.some((p) => p.kind !== 'ticket' && (at === `seat:${p.session.id}` || ((p.kind === 'extra' || p.extCents > 0) && at.startsWith('extra:'))))).flatMap(([, l]) => l);
  if (f.parts.length > 1 && mine.length) return true;
  // One thing: when what he counted there can be this very amount, or (counted after the money came) a piece of it: $14 of a $28 payment. A share he
  // marked before the player paid exactly the rest is the usual Request, and stays a match. Credit he gave: only the very amount.
  const total = sum(f.parts.map((p) => p.cents));
  return (
    mine.some((x) => x.cents === null || (x.after && x.cents < total)) ||
    !!onlySet(mine.slice(0, MAX_THINGS).map((x) => ({ cents: x.cents! })), total) ||
    (open.get('credit') ?? []).some((x) => x.cents === total)
  );
}

// ---------- several games ----------

type Money = Awaited<ReturnType<typeof moneyPicture>>;

/** "Pickleball Tue Nov 3, Thu Nov 5 - Ryan": every game the note names, or nothing. */
export async function findGames(ctx: Ctx, group: GroupRow, note: Pick<Extract<SiteNote, { kind: 'games' }>, 'days'>, playerId: string, amountCents: number, paidAtMs: number): Promise<Verdict> {
  if (sum(note.days.map((d) => d.count)) > MAX_PARTS) return { why: 'too_many' };
  const parts: Extract<Part, { kind: 'game' }>[] = [];
  let ledger: CreditRow[] | null = null;
  const shares = await extraOf(ctx, playerId);
  let paid = 0;
  for (const day of note.days) {
    const mine: { session: SessionRow; roster: RosterRow[] }[] = [];
    const games = await gamesOn(ctx, group, day, paidAtMs);
    if (!games.length) return { why: 'no_game' };
    for (const session of games) {
      const roster = await loadRoster(ctx.db, session.id);
      const row = roster.find((r) => r.player_id === playerId);
      if (row && lateFeeKind(row, session)) return { why: 'late_fee' };
      if (row?.status === 'confirmed') mine.push({ session, roster });
    }
    // The note says how many of their games that day it was for. Another number now (one dropped, one joined since) is not that payment any more.
    if (mine.length !== day.count) return { why: mine.length ? 'amount' : 'not_in_game' };
    ledger ??= (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger;
    for (const { session, roster } of mine) {
      const money = seatMoney(session, roster, group, ledger, playerId);
      if (!money) return { why: 'changed' };
      const cents = dueOf(money);
      if (cents <= 0) paid++;
      else if (money.rest) return { why: 'amount' };
      else if (shares.some((s) => s.via === money.row.id)) return { why: 'extra_time' };
      else parts.push({ kind: 'game', session, money, which: 'all', cents, extCents: 0 });
    }
  }
  if (paid) return { why: 'part_paid' };
  return sum(parts.map((p) => p.cents)) === amountCents ? { found: { playerId, parts } } : { why: 'amount' };
}

// ---------- extra court time by itself ----------

/** "Pickleball extra court time - Ryan": every share they said they paid, or every share still owed. */
export async function findExtra(ctx: Ctx, group: GroupRow, playerId: string, amountCents: number): Promise<Verdict> {
  const shares = await extraOf(ctx, playerId);
  const claims = shares.filter((s) => s.claimCents > 0 && !s.via);
  const open = shares.filter((s) => s.openCents > 0);
  if (!claims.length && !open.length) return { why: 'no_extra' };
  const byClaim = sum(claims.map((s) => s.claimCents)) === amountCents;
  const byOpen = sum(open.map((s) => s.openCents)) === amountCents;
  // An I paid waiting and as much owed again on top: this email could be for either.
  if (byClaim === byOpen) return { why: byClaim ? 'many' : 'amount' };
  return extraParts(ctx, group, playerId, (byClaim ? claims : open).map((s) => ({ sessionId: s.sessionId, cents: byClaim ? s.claimCents : s.openCents })));
}

async function extraParts(ctx: Ctx, group: GroupRow, playerId: string, list: { sessionId: string; cents: number }[]): Promise<Verdict> {
  if (list.length > MAX_PARTS) return { why: 'too_many' };
  const parts: Part[] = [];
  for (const x of list) {
    const session = await ctx.db.prepare('SELECT * FROM sessions WHERE id = ? AND group_id = ?').bind(x.sessionId, group.id).first<SessionRow>();
    if (!session) return { why: 'changed' };
    parts.push({ kind: 'extra', session, cents: x.cents });
  }
  return { found: { playerId, parts } };
}

// ---------- the payer's own words ----------

/** One thing the player could be paying. `ok` false: it counts as an explanation, but only Alex can mark it. */
interface Thing {
  cents: number;
  ok: boolean;
  seat?: string;
  extra?: string;
}

/** The sets of things that add up to the amount: none, the one, or 'more'. */
export function onlySet<T extends { cents: number }>(things: readonly T[], amountCents: number): T[] | null | 'more' {
  let hit: T[] | null = null;
  for (let set = 1; set < 1 << things.length; set++) {
    let total = 0;
    for (let i = 0; i < things.length; i++) if (set & (1 << i)) total += things[i].cents;
    if (total !== amountCents) continue;
    if (hit) return 'more';
    hit = things.filter((_, i) => set & (1 << i));
  }
  return hit;
}
/** More open things than this are never one clear answer (and never worth the work). */
const MAX_THINGS = 10;
/** Something of theirs marked paid from this long before the payment on: that mark may be this very money. */
const JUST_PAID_MS = 30 * 60_000;

/**
 * Everything this player could be paying right now, and the one set of it this amount pays. Seats in every game (their own share and each guest's),
 * I paids waiting, extra court time, late fees; for tournament words only the tickets (Zip 186: game words never mark a tournament, and the other way
 * round). Two sets that fit, or anything of theirs marked paid just now (by hand or by
 * another email: maybe this very money; countedByHand looks too), and nothing is marked.
 */
export async function findOwn(ctx: Ctx, group: GroupRow, playerId: string, amountCents: number, paidAtMs: number, says: NoteSays): Promise<Verdict> {
  if (says === 'tournament') return findOwnTicket(ctx, group, playerId, amountCents, paidAtMs);
  const { things, seats, justPaid } = thingsOf(group, await moneyPicture(ctx.db, group, ctx.nowMs), await extraOf(ctx, playerId), playerId, paidAtMs);
  if (justPaid || things.length > MAX_THINGS) return { why: 'many' };
  const set = onlySet(things, amountCents);
  if (set === 'more') return { why: 'many' };
  if (!set) return { why: 'amount' };
  if (!set.every((x) => x.ok)) return { why: 'note' };

  const parts: Part[] = [];
  for (const [sessionId, seat] of seats) {
    const mine = set.filter((x) => x.seat === sessionId);
    if (!mine.length) continue;
    const cents = sum(mine.map((x) => x.cents));
    const which = whichSeats(seat.money, cents - (seat.money.claimedCents !== null && mine[0].cents === seat.money.claimedCents + seat.follows ? seat.follows : 0));
    if (!which) return { why: 'note' };
    parts.push({ kind: 'game', session: seat.session, money: seat.money, which, cents, extCents: 0 });
  }
  const extra = await extraParts(ctx, group, playerId, set.flatMap((x) => (x.extra ? [{ sessionId: x.extra, cents: x.cents }] : [])));
  if (!('found' in extra)) return extra;
  parts.push(...extra.found.parts);
  return parts.length <= MAX_PARTS ? { found: { playerId, parts } } : { why: 'too_many' };
}
interface Seat {
  session: SessionRow;
  money: SeatMoney;
  follows: number;
}
/** Everything this player owes in games and extra court time, each its own thing, and whether anything of theirs was marked paid just now. */
function thingsOf(group: GroupRow, money: Money, shares: ExtraShare[], playerId: string, paidAtMs: number): { things: Thing[]; seats: Map<string, Seat>; justPaid: boolean } {
  let justPaid = false;
  const recent = (iso: string | null | undefined) => !!iso && Date.parse(iso) >= paidAtMs - JUST_PAID_MS;
  const things: Thing[] = [];
  const seats = new Map<string, Seat>();
  const linked = new Set<string>();
  for (const session of money.sessions) {
    const roster = money.rosters.get(session.id) ?? [];
    const row = roster.find((r) => r.player_id === playerId);
    if (!row) continue;
    const fee = lateFeeKind(row, session);
    const m = seatMoney(session, roster, group, money.ledger, playerId);
    if (row.payment_status === 'paid' && !row.self_paid_at && recent(row.payment_updated_at)) justPaid = true;
    if (fee || row.status !== 'confirmed' || session.status === 'canceled') {
      // A late fee still owed, or an I paid on a seat they left: an explanation, never marked from here.
      const cents = fee && m ? dueOf(m) : row.payment_status === 'paid' && row.self_paid_at && !row.refunded_at ? (row.payment_amount_cents ?? 0) : 0;
      if (cents > 0) things.push({ cents, ok: false });
      continue;
    }
    if (!m || dueOf(m) <= 0) continue;
    linked.add(row.id);
    const follows = claimedVia(shares, row.id);
    const via = shares.some((s) => s.via === row.id);
    seats.set(session.id, { session, money: m, follows });
    if (m.claimedCents !== null) things.push({ cents: m.claimedCents + follows, ok: !via || follows > 0, seat: session.id });
    else for (const cents of [m.ownCents, ...m.guestCents]) if (cents > 0) things.push({ cents, ok: !via, seat: session.id });
    if (m.rest) things.push({ cents: m.rest.cents, ok: !via, seat: session.id });
  }
  for (const s of shares) {
    if (recent(s.paidAt)) justPaid = true;
    if (s.openCents > 0) things.push({ cents: s.openCents, ok: !s.claimCents, extra: s.sessionId });
    // An I paid made together with a seat is counted with that seat.
    if (s.claimCents > 0 && !(s.via && linked.has(s.via))) things.push({ cents: s.claimCents, ok: !s.via && !s.openCents, extra: s.sessionId });
  }
  return { things, seats, justPaid };
}

/** The one ticket of theirs that costs exactly this, or why not. */
async function findOwnTicket(ctx: Ctx, group: GroupRow, playerId: string, amountCents: number, paidAtMs: number): Promise<Verdict> {
  const { open, justPaid } = await ticketsOf(ctx, group, playerId, paidAtMs);
  if (justPaid) return { why: 'many' };
  // One that owes and cannot be marked now (tickets closed) could be the one.
  if (open.some((x) => 'owed' in x)) return { why: open.length > 1 ? 'many' : 'tickets_closed' };
  if (!open.length) return { why: 'not_in_tournament' };
  const hits = open.flatMap((x) => ('kind' in x && x.cents === amountCents ? [x] : []));
  return hits.length === 1 ? { found: { playerId, parts: [hits[0]] } } : { why: hits.length ? 'many' : 'amount' };
}

/** The tickets this player owes; `owed`: one that cannot be marked now (tickets closed). `justPaid`: one was paid just now, or there are too many to tell. */
async function ticketsOf(ctx: Ctx, group: GroupRow, playerId: string, paidAtMs: number): Promise<{ open: (Extract<Part, { kind: 'ticket' }> | { owed: number })[]; justPaid: boolean }> {
  const open: (Extract<Part, { kind: 'ticket' }> | { owed: number })[] = [];
  let justPaid = false;
  // A tournament still selling, or a ticket of theirs with money waiting or owed, or one paid just now.
  interface Ticket { tournament_id: string; price_cents: number; credit_cents: number; paid_cents: number; updated_at: string }
  const mineNow = 'player_id = ? AND (credit_cents + paid_cents < price_cents OR updated_at >= ?)';
  const since = new Date(paidAtMs - JUST_PAID_MS).toISOString();
  const [a, b] = await ctx.db.batch([
    ctx.db.prepare('SELECT tournament_id, price_cents, credit_cents, paid_cents, updated_at FROM tournament_tickets WHERE player_id = ?').bind(playerId),
    ctx.db
      .prepare(
        `SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE group_id = ? AND status <> 'canceled' AND (id IN (SELECT tournament_id FROM tournament_tickets WHERE ${mineNow})
           OR (status = 'tickets' AND id IN (SELECT tournament_id FROM tournament_signups WHERE player_id = ? AND status = 'in') AND id NOT IN (SELECT tournament_id FROM tournament_tickets WHERE player_id = ?)))`,
      )
      .bind(group.id, playerId, since, playerId, playerId),
  ]);
  const tickets = new Map(((a.results ?? []) as unknown as Ticket[]).map((k) => [k.tournament_id, k]));
  const tours = (b.results ?? []) as unknown as TournamentRow[];
  if (tours.length > MAX_PARTS) justPaid = true;
  for (const t of tours.slice(0, MAX_PARTS)) {
    const k = tickets.get(t.id);
    const owed = k ? k.price_cents - k.credit_cents - k.paid_cents : 0;
    if (k && owed <= 0) {
      if (k.paid_cents > 0) justPaid = true;
      continue;
    }
    const answer = await ticketAnswerNow(ctx, group, t, playerId);
    if (answer) open.push({ kind: 'ticket', t, body: { playerId, action: answer.action, cents: answer.cents }, cents: answer.cents });
    else if (owed > 0) open.push({ owed });
  }
  return { open, justPaid };
}

/**
 * Is this exactly what one of these players owes: one thing, or several added together, games and tickets alike (Alex, Dec 23: only then does a payment
 * without pickleball or tournament words get a Home card)? `paidNow`: something of theirs was marked paid just now, maybe with this very money. One share of a seat counts too while an I paid for all of it waits.
 */
export async function owesExactly(ctx: Ctx, group: GroupRow, playerIds: string[], amountCents: number, paidAtMs: number): Promise<{ owes: boolean; paidNow: boolean }> {
  let owes = false;
  let paidNow = false;
  if (!playerIds.length) return { owes, paidNow };
  const money = await moneyPicture(ctx.db, group, ctx.nowMs);
  for (const id of playerIds) {
    const { things, seats, justPaid } = thingsOf(group, money, await extraOf(ctx, id), id, paidAtMs);
    const mine = await ticketsOf(ctx, group, id, paidAtMs);
    const tickets = mine.open.map((x) => ({ cents: 'owed' in x ? x.owed : x.cents, ok: true }));
    const all = [...things, ...tickets];
    // Too many to add up: the card, so he looks.
    if (all.length > MAX_THINGS || onlySet(all, amountCents) || [...seats.values()].some((x) => [x.money.ownCents, ...x.money.guestCents].includes(amountCents)) || oversOf({ group, ...money }, id, amountCents).length === 1) owes = true;
    paidNow ||= justPaid || mine.justPaid;
  }
  return { owes, paidNow };
}

// ---------- marking ----------

/**
 * Mark one part paid, the way the organizer's own tap does. False: nothing changed (someone marked it at that very moment). Throws when what is
 * there now is not what was read. `by` goes on its History line: `venmo` (the email did it by itself) and `venmoId`, the payment (Zip 186: so
 * Change game and Not pickleball take off exactly this mark).
 */
export async function markPart(ctx: Ctx, group: GroupRow, playerId: string, p: Part, by: Record<string, unknown>): Promise<boolean> {
  if (p.kind === 'ticket') return ((await ticketActionFor(ctx, group, p.t.id, p.body, false, by)) as { changed?: boolean }).changed !== false;
  if (p.kind === 'extra') return (await adminExtensionPayment(ctx, group, p.session, { playerId, paid: true, cents: p.cents }, by)).changed !== false;
  return markSeats(ctx, group, p.session, p.money, p.which, p.cents - p.extCents, { ...by, ...shareNames(p.money, p.which) }, p.extCents);
}
