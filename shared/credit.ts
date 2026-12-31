// The credit pot: money that came back to a player (they paid more than the
// final price, dropped out, the game was canceled, they did not play), kept as
// credit for any later game or paid back on request. One pot per player, whole
// dollars, no expiry.
//
// Pure functions over the ledger rows, so the server and the tests share them.

import type { CreditEntryView } from './api';
import { formatPrice } from './money';
import { formatMonthDay, formatShortDate } from './time';
import { adjustedPlayerLine, signedPrice } from './adjustCredit';

export type CreditKind = 'kept' | 'used' | 'refunded';
/**
 * Why a 'kept' entry exists (see migrations/0013). Older entries have none.
 * 'cash' marks a matched pair (+kept, -used) that holds cash someone paid
 * toward a seat whose price then went up (a reopen and a redo with fewer
 * players): the pot is unchanged, the seat owes the rest. Never shown.
 */
export type CreditReason = 'finalized' | 'not_played' | 'dropped' | 'canceled' | 'migrated' | 'request' | 'cash' | 'adjusted' | 'extension' | 'tournament' | 'final_kept' | 'placed' | 'pulled';
// 'placed' (Zip 208, server/creditNext.ts): credit that came back (or was given) and went by itself onto the player's soonest unpaid game ('used', with that
// game). The words are the ones every use has ("$3 used for Jan 1"). 'pulled': a placed
// entry a Reopen or an Unmark took back off that game (ended).
// 'final_kept' (Zip 179): what Finalize gave back, once a guest was added to that seat after Finalize. The payment itself now reads as the final
// price, so this is no longer "paid above the final price"; the words are the same. server/guestActions.ts makes it and turns it back.
// 'tournament' (Zip 56, shared/tournamentTickets.ts): credit used on a tournament ticket ('used', column "tour:<tournament id>"), or a ticket's
// cash back as credit ('kept', column "tour:<tournament id>:<why>", why: back, off, cancel or unused). session_id is empty, as with 'extension':
// no seat of any game ever counts them. loadLedger turns the column into reason 'tournament' plus `tourId` and `tourWhy`.
// 'extension' (Zip 31, shared/extension.ts): credit used for a share of extra court time ('used'), or put back when the share went
// down ('kept'). The ledger column holds "ext:<game id>" and session_id is empty; loadLedger turns it into reason 'extension' plus `extSessionId`.
// 'adjusted': the organizer added ('kept') or removed ('used') credit by hand, no game attached (shared/adjustCredit.ts). The ledger
// column holds "adjusted:<why>"; loadLedger turns that into reason 'adjusted' plus `note`.

/**
 * "Were you charged for this court?" is asked when canceling a game this many
 * hours or fewer before it starts (and not after it has started).
 */
export const CHARGE_ASK_HOURS = 12;

export interface CreditRow {
  id: string;
  playerId: string;
  kind: CreditKind;
  cents: number;
  /** Always 0 now (an older model kept a separate $5 credit); still counted so old rows read the same. */
  fiveCents: number;
  /** The game it came from (kept) or went to (used). */
  sessionId: string | null;
  createdAt: string;
  /** Undone, or went back to the player. An ended row no longer counts. */
  endedAt: string | null;
  /** Why it ended: 'dropped' or 'canceled' mean credit used on a seat went back to the player. */
  endedReason?: string | null;
  reason?: CreditReason | null;
  playedCount?: number | null;
  /** The organizer's reason for an adjustment (reason 'adjusted'). */
  note?: string;
  /** Zip 31: the game whose extra time this credit paid for or came back from (reason 'extension'). Never a seat's own credit. */
  extSessionId?: string;
  /** Zip 56: the tournament whose ticket this credit paid for or came back from (reason 'tournament'), and why cash came back. */
  tourId?: string;
  tourWhy?: TourWhy | null;
}

/** Zip 56: why a ticket's cash came back as credit: they backed out, the organizer took them off, it was canceled, or it never got a spot. */
export type TourWhy = 'back' | 'off' | 'cancel' | 'unused' | 'champion' | 'second' | 'overachiever';

/**
 * Zip 74: a tournament's name after "of", "from", "for": "the Winter Classic", but "The Cold Open" as it is (never "the The Cold Open").
 */
export const theName = (name: string): string => (/^the\s/i.test(name.trim()) ? name : `the ${name}`);

/** Zip 56: a ticket's money in the player's words: "the Winter Classic" and why it came back. */
function tourText(e: Pick<CreditEntryView, 'kind' | 'cents' | 'tournamentName' | 'tourWhy' | 'tourCanceled'>, money: string): string {
  const name = e.tournamentName ? theName(e.tournamentName) : 'a tournament';
  if (e.kind === 'used') return `${money} used for ${name}`;
  // Zip 58: an award ("$14 Tournament champion, The Cold Open").
  // Zip 130: "$7 Overachiever award, The Cold Open".
  if (e.tourWhy === 'overachiever') return `${money} Overachiever award${e.tournamentName ? `, ${e.tournamentName}` : ''}`;
  if (e.tourWhy === 'champion' || e.tourWhy === 'second') return `${money} Tournament ${e.tourWhy === 'champion' ? 'champion' : '2nd place'}${e.tournamentName ? `, ${e.tournamentName}` : ''}`;
  const why = e.tourWhy === 'back' ? 'you dropped out' : e.tourWhy === 'off' ? 'taken off the list' : e.tourWhy === 'cancel' ? 'canceled' : 'no spot opened';
  return `${money} back from ${name} (${why})`;
}

/** Zip 56: credit used on a ticket that went back to the pot, in the player's words. */
function tourEndText(e: Pick<CreditEntryView, 'cents' | 'endedReason' | 'tournamentName' | 'tourCanceled'>): string {
  const name = e.tournamentName ? theName(e.tournamentName) : 'a tournament';
  const why = e.endedReason === 'dropped' ? 'off the list' : e.tourCanceled ? 'canceled' : 'no spot opened';
  return `${formatPrice(e.cents)} returned from ${name} (${why})`;
}

// Rows arrive in the order they were made (created_at, then insertion order), and sorts keep that order for ties.
const live = (rows: CreditRow[]) => rows.filter((r) => !r.endedAt);

/** What a row adds to (+) or takes from (-) the pot. */
export function potEffect(r: Pick<CreditRow, 'kind' | 'cents' | 'fiveCents'>): number {
  if (r.kind === 'kept') return r.cents;
  if (r.kind === 'used') return -r.cents;
  return -(r.cents - r.fiveCents);
}

/** A player's pot: kept, minus used, minus paid back. Never below $0. */
export function potBalance(rows: CreditRow[], playerId: string): number {
  return Math.max(
    0,
    live(rows)
      .filter((r) => r.playerId === playerId)
      .reduce((sum, r) => sum + potEffect(r), 0),
  );
}

/**
 * What a player can spend or be refunded right now: the pot minus any refund
 * request still waiting on the organizer (that amount is reserved).
 */
export function usableCredit(potCents: number, reservedCents: number): number {
  return Math.max(0, potCents - Math.max(0, reservedCents));
}

/**
 * A player's pot right after one entry was written, as it stood then: every entry of theirs up to and including it (in the order they were
 * written) that had not already ended by that moment. Never below $0. "Credit +$5, $19 now" on an adjustment.
 */
export function balanceAfterEntry(rows: CreditRow[], entryId: string): number {
  const i = rows.findIndex((r) => r.id === entryId);
  if (i < 0) return 0;
  const at = rows[i].createdAt;
  const sum = rows
    .slice(0, i + 1)
    .filter((r) => r.playerId === rows[i].playerId && !(r.endedAt && r.endedAt <= at))
    .reduce((acc, r) => acc + potEffect(r), 0);
  return Math.max(0, sum);
}

/** Everyone's pot, players with $0 left out. */
export function potBalances(rows: CreditRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of new Set(rows.map((r) => r.playerId))) {
    const b = potBalance(rows, id);
    if (b > 0) out.set(id, b);
  }
  return out;
}

export const seatKey = (sessionId: string, playerId: string) => `${sessionId}:${playerId}`;

/** The entries a person reads: the cash pairs are bookkeeping, not history. */
export function visibleEntries<T extends Pick<CreditRow, 'reason'>>(rows: T[]): T[] {
  return rows.filter((r) => r.reason !== 'cash');
}

/** What a seat's payment looks like right now, for `seatCredit`. */
export interface SeatLike {
  paymentStatus: string;
  paidAt: string | null;
  refundedAt: string | null;
}

/** The credit pot's part of one seat. */
export interface SeatCredit {
  /** Credit from the pot used on this seat. */
  usedCents: number;
  /** Cash paid toward this seat before its price went up (counts like credit used, but is not credit). */
  cashCents: number;
  /** Money that came back from this seat as credit, and why. */
  backCents: number;
  backReason: CreditReason | null;
  /** Of `backCents`, what finalizing gave back (paid above the final price, or did not play). */
  finalizedBackCents: number;
  /**
   * Zip 49: credit that came back from this seat's CURRENT payment while it stays paid (a $28 I paid confirmed on a late drop that owes $14:
   * "$14 back"). Not part of `backCents` (which, for a paid seat, counts only what finalizing gave back), so nothing older changes.
   */
  trimBackCents?: number;
}

export const NO_SEAT_CREDIT: SeatCredit = { usedCents: 0, cashCents: 0, backCents: 0, backReason: null, finalizedBackCents: 0, trimBackCents: 0 };

/**
 * One seat's live ledger rows, read the way the screens need them. Money
 * that came back counts against the payment it came from: a seat that is
 * paid again (after a drop and a return, or a cancel and a reopen) only
 * counts what came back from its current payment, which can only be the
 * part above the final price (everything else settles the seat first); a
 * settled or unpaid seat counts them all ("Your $28 is now credit"). Money that came back, went on the seat again and came back again is
 * the same money (Zip 213 follow-up): once credit has been on a seat, the amount is the one the player's card says (canceledCreditCents),
 * or, when none of it is credit any more, what was cashed out or taken off.
 */
export function seatCredit(rows: CreditRow[], sessionId: string, playerId: string, seat: SeatLike): SeatCredit {
  const all = rows.filter((r) => r.sessionId === sessionId && r.playerId === playerId);
  const mine = all.filter((r) => !r.endedAt);
  const used = mine.filter((r) => r.kind === 'used' && r.reason !== 'cash').reduce((sum, r) => sum + r.cents, 0);
  const cash = mine.filter((r) => r.kind === 'used' && r.reason === 'cash').reduce((sum, r) => sum + r.cents, 0);
  const current = seat.paymentStatus === 'paid' && !seat.refundedAt;
  const backs = mine.filter((r) => r.kind === 'kept' && r.reason !== 'cash' && r.reason !== 'final_kept' && (!current || r.reason === 'finalized'));
  // Credit used on the seat that went back to the player (they dropped out, or the game was canceled) came back too.
  // A return no longer counts once that credit went on the seat again (a rejoin used it): after drop, rejoin and
  // drop it is the same money, so it counts once. Rows are in the order they were written, so ties in time are safe.
  const isReturn = (r: CreditRow) => r.kind === 'used' && r.reason !== 'cash' && (r.endedReason === 'dropped' || r.endedReason === 'canceled') && !!r.endedAt;
  const returned = current
    ? []
    : all.filter((r, i) => isReturn(r) && !all.some((x, j) => j > i && x.kind === 'used' && x.reason !== 'cash' && x.createdAt >= r.endedAt!));
  const backReason = backs[0]?.reason ?? (returned[0]?.endedReason as CreditReason | undefined) ?? null;
  // The replay is only needed once credit has been on this seat: without that, nothing can be counted twice.
  const replay = !current && all.some((r) => r.kind === 'used' && r.reason !== 'cash');
  let replayed: number | undefined;
  const cameBack = () => {
    if (replayed === undefined) {
      // This game's 'final_kept' stays in the pot (a cash out may have used it) but is not counted as the seat's, as before.
      const r = replayCredit(rows.map((x) => (x.reason === 'final_kept' && x.sessionId === sessionId ? { ...x, sessionId: null } : x)), playerId, sessionId);
      replayed = r.now || r.gone;
    }
    return replayed;
  };
  return {
    usedCents: used,
    cashCents: cash,
    get backCents() {
      return replay ? cameBack() : backs.reduce((sum, r) => sum + r.cents, 0) + returned.reduce((sum, r) => sum + r.cents, 0);
    },
    backReason,
    finalizedBackCents: backs.filter((r) => r.reason === 'finalized' || r.reason === 'not_played').reduce((sum, r) => sum + r.cents, 0),
    trimBackCents: current && seat.paidAt ? mine.filter((r) => r.kind === 'kept' && r.reason === 'dropped' && r.createdAt >= seat.paidAt!).reduce((sum, r) => sum + r.cents, 0) : 0,
  };
}

/**
 * Zip 213 ("Your $14 is now credit."): how much of this player's money on one canceled game is credit now. Read from their own credit entries,
 * never worked out from the price.
 *
 * It replays ALL of the player's entries in time order (money moves between games, so one game's entries are not enough) and follows the
 * dollars that came back from this game: cash that became a credit entry for it, and credit used on it that went back to the pot. Spending
 * takes the oldest credit first. What counts at the end: those dollars still in the pot, or spent on something else since. What they cashed
 * out, or the organizer took off by hand, or that is still on this game, does not count. Money that stayed (a late fee, an I paid nobody
 * confirmed) made no entry, so it is never counted.
 */
export function canceledCreditCents(rows: CreditRow[], playerId: string, sessionId: string): number {
  return replayCredit(rows, playerId, sessionId).now;
}

/** The replay above. `now`: the amount the card says. `gone`: of this game's dollars, what was cashed out or taken off by hand since. */
function replayCredit(rows: CreditRow[], playerId: string, sessionId: string): { now: number; gone: number } {
  // `age` is the order the entries were written, so a lower age is older money. `here` came back from this game; `other` did not.
  interface Money {
    here: number;
    other: number;
  }
  // The cash pairs are bookkeeping that nets to nothing.
  const mine = rows.filter((r) => r.playerId === playerId && r.reason !== 'cash');
  const events = mine
    .flatMap((row, age) => {
      const adds = row.kind === 'kept';
      // At one moment: a use goes back, money comes in, money is taken back, money is spent; an entry made and ended at once ends last.
      const start = { at: row.createdAt, order: adds ? 1 : 3, age, row, ends: false };
      if (!row.endedAt) return [start];
      return [start, { at: row.endedAt, order: row.endedAt === row.createdAt ? 4 : adds ? 2 : 0, age, row, ends: true }];
    })
    .sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order || a.age - b.age);
  const pot = new Map<number, Money>();
  // What each use or cash out is holding, by age of the money. `short`: spent money that was since taken back, until other money covers it.
  const held = new Map<number, { row: CreditRow; parts: Map<number, Money>; short: number }>();
  const put = (into: Map<number, Money>, age: number, here: number, other: number) => {
    const m = into.get(age) ?? { here: 0, other: 0 };
    into.set(age, { here: m.here + here, other: m.other + other });
  };
  // A split or a trim (a guest taken off) ends the credit on this game and writes a smaller entry in the same moment: that part never left.
  const onThisGame = (r: CreditRow) => r.kind === 'used' && r.sessionId === sessionId;
  const rewritten = new Set(mine.filter(onThisGame).map((r) => r.createdAt));
  // The old entry's money, on its way to the new one.
  const staying = new Map<number, Money>();
  /** Moves a holder's missing money out of `source`, in the given order. */
  const fill = (h: { parts: Map<number, Money>; short: number }, source: Map<number, Money>, order: [number, keyof Money][]) => {
    for (const [a, side] of order) {
      const cents = Math.min(h.short, source.get(a)![side]);
      if (cents <= 0) continue;
      h.short -= cents;
      put(source, a, side === 'here' ? -cents : 0, side === 'here' ? 0 : -cents);
      put(h.parts, a, side === 'here' ? cents : 0, side === 'here' ? 0 : cents);
    }
  };
  const byAge = (m: Map<number, Money>) => [...m.keys()].sort((a, b) => a - b);
  const oldestFirst = (m: Map<number, Money>) => byAge(m).flatMap((a): [number, keyof Money][] => [[a, 'other'], [a, 'here']]);
  const cover = () => {
    for (const h of held.values()) {
      if (h.short <= 0) continue;
      // Credit going (back) onto this game is this game's own dollars first. All other spending takes the oldest money first.
      const ages = byAge(pot);
      fill(h, pot, onThisGame(h.row) ? [...ages.map((a): [number, keyof Money] => [a, 'here']), ...ages.map((a): [number, keyof Money] => [a, 'other'])] : oldestFirst(pot));
    }
  };
  events.forEach(({ at, age, row, ends }, i) => {
    if (row.kind === 'kept') {
      if (!ends) put(pot, age, row.sessionId === sessionId ? row.cents : 0, row.sessionId === sessionId ? 0 : row.cents);
      else {
        // Taken back (a Reopen, an Unmark): whoever spent it now holds other money instead.
        pot.delete(age);
        for (const h of held.values()) {
          const m = h.parts.get(age);
          if (!m) continue;
          h.short += m.here + m.other;
          h.parts.delete(age);
        }
      }
    } else if (!ends) {
      const h = { row, parts: new Map<number, Money>(), short: row.kind === 'used' ? row.cents : row.cents - row.fiveCents };
      held.set(age, h);
      if (onThisGame(row)) fill(h, staying, oldestFirst(staying));
    } else {
      // Credit used on this game that left with the seat came back from this game. Any other ending just puts the money where it was.
      const cameBack = onThisGame(row) && (row.endedReason === 'dropped' || row.endedReason === 'canceled');
      for (const [from, m] of held.get(age)?.parts ?? []) {
        if (cameBack && rewritten.has(at)) put(staying, from, m.here, m.other);
        else put(pot, from, cameBack ? m.here + m.other : m.here, cameBack ? 0 : m.other);
      }
      held.delete(age);
    }
    // What the new entry did not take over did come back.
    if (events[i + 1]?.at !== at) {
      for (const [from, m] of staying) put(pot, from, m.here + m.other, 0);
      staying.clear();
    }
    cover();
  });
  let now = 0;
  let gone = 0;
  for (const m of pot.values()) now += m.here;
  for (const { row, parts } of held.values()) {
    // Still on this game: not back.
    if (row.kind === 'used' && row.sessionId === sessionId) continue;
    const here = [...parts.values()].reduce((sum, m) => sum + m.here, 0);
    if (row.kind !== 'used' || row.reason === 'adjusted') gone += here;
    else now += here;
  }
  return { now, gone };
}

/** Credit spent on each unpaid or paid seat, keyed `${sessionId}:${playerId}`. */
export function usedBySeat(rows: CreditRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of live(rows)) {
    if (r.kind !== 'used' || !r.sessionId) continue;
    const k = seatKey(r.sessionId, r.playerId);
    out.set(k, (out.get(k) ?? 0) + r.cents);
  }
  return out;
}

/** The live "kept" row for each seat. */
export function keptBySeat(rows: CreditRow[]): Map<string, CreditRow> {
  const out = new Map<string, CreditRow>();
  for (const r of live(rows)) if (r.kind === 'kept' && r.sessionId) out.set(seatKey(r.sessionId, r.playerId), r);
  return out;
}

/**
 * What is still owed from each "kept" row, oldest first: whatever was spent or
 * paid back came off the oldest credit first. This is how the pot is split
 * across months for the monthly page.
 */
export function keptRemaining(rows: CreditRow[]): Map<string, number> {
  const out = new Map<string, number>();
  const byPlayer = new Map<string, CreditRow[]>();
  for (const r of live(rows)) byPlayer.set(r.playerId, [...(byPlayer.get(r.playerId) ?? []), r]);
  for (const list of byPlayer.values()) {
    let taken = list.filter((r) => r.kind !== 'kept').reduce((sum, r) => sum - potEffect(r), 0);
    const kept = list.filter((r) => r.kind === 'kept').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const k of kept) {
      const eat = Math.min(k.cents, Math.max(0, taken));
      taken -= eat;
      out.set(k.id, k.cents - eat);
    }
  }
  return out;
}

// ---------- What a player reads about their credit ----------
// Short and exact. "left" always means credit left; "left to pay" is what they still owe.

/** The pop-up after a player taps Use credit. */
export function creditUsedMessage(usedCents: number, potBeforeCents: number, owedBeforeCents: number): string {
  const leftCredit = potBeforeCents - usedCents;
  const leftToPay = owedBeforeCents - usedCents;
  if (leftToPay > 0) return `Used ${formatPrice(usedCents)} credit. ${formatPrice(leftToPay)} left to pay.`;
  return leftCredit > 0
    ? `Used ${formatPrice(usedCents)} of your ${formatPrice(potBeforeCents)} credit. ${formatPrice(leftCredit)} left.`
    : 'Paid with credit. No credit left.';
}

/** The small gray line beside the Use credit button, before they tap it. */
export function creditHintText(useCents: number, potCents: number, oweCents: number): string {
  if (useCents >= oweCents) return useCents === potCents ? `Uses your ${formatPrice(potCents)} credit` : `Uses ${formatPrice(useCents)} of your ${formatPrice(potCents)} credit`;
  return `Uses your ${formatPrice(useCents)} credit. ${formatPrice(oweCents - useCents)} left to pay`;
}

/** The line under a game they still owe for after some credit came off it. */
export function creditOweText(oweCents: number, creditCents: number): string {
  return `${formatPrice(oweCents)} left to pay. ${formatPrice(creditCents)} credit used.`;
}

/**
 * One line of credit history, the same for the player's sheet and the
 * organizer: "+$5 Thu, Oct 29 (6 played)", "-$14 used for Tue, Nov 3",
 * "+$14 canceled Thu, Nov 5", "-$14 refunded" (a player's sheet: "-$14 cashed out").
 */
export function creditEntryText(
  e: Pick<CreditEntryView, 'kind' | 'cents' | 'sessionStartsAt' | 'reason' | 'playedCount'> & Partial<Pick<CreditEntryView, 'tournamentName' | 'tourWhy' | 'tourCanceled'>>,
  tz: string,
  forPlayer = false,
): string {
  const money = formatPrice(e.cents);
  if (e.reason === 'adjusted') return `${signedPrice(e.kind === 'kept' ? e.cents : -e.cents)} adjusted by organizer`;
  const day = e.sessionStartsAt ? formatShortDate(e.sessionStartsAt, tz) : null;
  // Zip 31: extra court time ("-$3 used for extra time Thu, Nov 12", "+$1 extra time changed Thu, Nov 12").
  if (e.reason === 'extension') return e.kind === 'used' ? `-${money} used for extra time${day ? ` ${day}` : ''}` : `+${money} extra time changed${day ? ` ${day}` : ''}`;
  // Zip 56: a tournament ticket ("-$16 used for the Winter Classic", "+$16 back from the Winter Classic (canceled)").
  if (e.reason === 'tournament') return `${e.kind === 'used' ? '-' : '+'}${tourText(e, money)}`;
  if (e.kind === 'used') return `-${money} used${day ? ` for ${day}` : ''}`;
  // The organizer's screens say refunded; the player's own sheet says cashed out.
  if (e.kind === 'refunded') return `-${money} ${forPlayer ? 'cashed out' : 'refunded'}`;
  switch (e.reason) {
    case 'finalized':
    case 'final_kept':
      return `+${money}${day ? ` ${day}` : ''}${e.playedCount ? ` (${e.playedCount} played)` : ''}`;
    case 'not_played':
      return `+${money}${day ? ` ${day}` : ''} (did not play)`;
    case 'dropped':
      return `+${money} dropped out${day ? ` of ${day}` : ''}`;
    case 'canceled':
      return `+${money} canceled${day ? ` ${day}` : ''}`;
    default:
      return `+${money} kept${day ? ` from ${day}` : ''}`;
  }
}

/**
 * The Finalize card's warning when someone tapped "I paid" and the organizer
 * has not confirmed it: finalizing counts it as paid (credit back included).
 * "Mitchel tapped I paid, not confirmed yet. Confirm or finalize anyway."
 */
export function unconfirmedPaidWarning(names: string[]): string | null {
  if (names.length === 0) return null;
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${who} tapped I paid, not confirmed yet. Confirm or finalize anyway.`;
}

/** Why Reopen waits: a pending refund request is holding credit this game gave back. */
export const reopenRequestedReason = (names: string[]) =>
  `Can’t reopen: ${names.join(' and ')} asked for this credit back. Answer the cash out request on Home first.`;

// ---------- What a player reads when their money moves (Oct 31, 2026) ----------
// Nothing happens to a player's money without the screen saying so in plain words.

/**
 * The drop-out banner: "You dropped out. $14 credit returned." when the seat
 * was paid with credit, "You dropped out. $14 back as credit." when cash they
 * paid becomes credit (or part of each), plain "You dropped out." when
 * nothing was paid. `creditCents` and `cashCents` are what the seat holds now.
 */
export function droppedText(creditCents: number, cashCents: number, lead = 'You dropped out.', claimCents = 0, organizerName: string | null = null): string {
  // An "I paid" the organizer has not confirmed: it becomes credit once they do.
  if (claimCents > 0) return `${lead} Your ${formatPrice(claimCents)} comes back as credit once ${organizerName ?? 'the organizer'} confirms your payment.`;
  const total = creditCents + cashCents;
  if (total <= 0) return lead;
  return cashCents > 0 ? `${lead} ${formatPrice(total)} back as credit.` : `${lead} ${formatPrice(total)} credit returned.`;
}

/**
 * Zip 76: the Drop out dialog's money line, in the toast's words: " $14 comes back as credit." (a leading space, or '' when nothing comes
 * back). An I paid not confirmed yet: " Your $14 comes back as credit once Alex confirms your payment."
 */
export function dropMoneyLine(creditCents: number, cashCents: number, claimCents = 0, organizerName: string | null = null): string {
  if (claimCents > 0) return ` Your ${formatPrice(claimCents)} comes back as credit once ${organizerName ?? 'the organizer'} confirms your payment.`;
  const total = creditCents + cashCents;
  return total > 0 ? ` ${formatPrice(total)} comes back as credit.` : '';
}

/**
 * The sign-up banner when credit went on the game at once: "You're in. $14
 * credit used." Part cover: "You're in. $3 credit used, $11 due." The amount
 * due is left out where the card shows no "$ due" (a court not booked while
 * "Ask for payment on every game" is off); `courtBooked` says it shows.
 */
export function joinedCreditText(lead: string, creditCents: number, priceCents: number, courtBooked: boolean): string {
  if (creditCents <= 0) return lead;
  const due = priceCents - creditCents;
  const sep = /[.!]$/.test(lead) ? '' : '.';
  return due > 0 && courtBooked
    ? `${lead}${sep} ${formatPrice(creditCents)} credit used, ${formatPrice(due)} due.`
    : `${lead}${sep} ${formatPrice(creditCents)} credit used.`;
}

/** One change to a player's credit, for their credit sheet. */
export interface CreditChange {
  key: string;
  at: string;
  text: string;
}

/**
 * The last changes to a player's credit in plain words, newest first:
 * "Oct 31: $14 used for Nov 10", "Oct 31: $14 returned from Nov 5 (you
 * dropped)", "Nov 3: $5 back from Nov 3 (6 played)", "Nov 4: $14 cashed out".
 * Built only from their own credit entries, the ones that ended too (a use
 * that went back is two changes: the use, then the return).
 */
export function creditChanges(history: CreditEntryView[], tz: string, organizerName: string | null, limit = 10): CreditChange[] {
  const day = (iso: string) => formatMonthDay(iso, tz);
  const out: (CreditChange & { order: number })[] = [];
  history.forEach((e, i) => {
    if (e.reason === 'cash') return;
    const money = formatPrice(e.cents);
    const game = e.sessionStartsAt ? day(e.sessionStartsAt) : null;
    const from = game ? ` from ${game}` : '';
    let text: string;
    if (e.reason === 'adjusted') text = `${adjustedPlayerLine(e.kind === 'kept' ? e.cents : -e.cents, organizerName).replace(/^Credit/, 'credit')}${e.note ? `. ${e.note}` : ''}`;
    // Zip 31: "Nov 12: $3 used for extra time on Nov 12", "Nov 13: $1 back from Nov 12 (extra time changed)".
    else if (e.reason === 'extension') text = e.kind === 'used' ? `${money} used for extra time${game ? ` on ${game}` : ''}` : `${money} back${from} (extra time changed)`;
    // Zip 56: "Dec 1: $16 used for the Winter Classic", "Dec 3: $16 back from the Winter Classic (you dropped out)".
    else if (e.reason === 'tournament') text = tourText(e, money);
    else if (e.kind === 'used') text = `${money} used${game ? ` for ${game}` : ''}`;
    else if (e.kind === 'refunded') text = `${money} cashed out`;
    else if (e.reason === 'finalized' || e.reason === 'final_kept') text = `${money} back${from}${e.playedCount ? ` (${e.playedCount} played)` : ''}`;
    else if (e.reason === 'not_played') text = `${money} back${from} (did not play)`;
    else if (e.lateFee === 'sub') text = `someone took your spot. ${money} back as credit.`;
    else if (e.lateFee === 'cleared') text = `${money} back${from} (late fee cleared)`;
    else if (e.reason === 'dropped') text = `${money} back${from} (you dropped)`;
    else if (e.reason === 'canceled') text = `${money} back${from} (canceled)`;
    else text = `${money} kept${from}`;
    // "Tue, Nov 3: someone took your spot. $14 back as credit." (the game's day: the spot was in that game).
    const lead = e.kind === 'kept' && e.lateFee === 'sub' && e.sessionStartsAt ? formatShortDate(e.sessionStartsAt, tz) : day(e.at);
    out.push({ key: `${e.id}:start`, at: e.at, text: `${lead}: ${text}`, order: i * 2 });
    if (!e.endedAt) return;
    let end: string;
    if (e.reason === 'adjusted') end = `${signedPrice(e.kind === 'kept' ? -e.cents : e.cents)} taken back (adjustment undone)`;
    // Zip 56: "Dec 3: $16 returned from the Winter Classic (off the list)".
    else if (e.reason === 'tournament' && e.kind === 'used') end = tourEndText(e);
    else if (e.kind === 'used') {
      const why =
        e.endedReason === 'dropped'
          ? 'you dropped'
          : e.endedReason === 'canceled'
            ? 'canceled'
            : e.endedReason === 'undone'
              ? 'you took it back'
              : `${organizerName ?? 'the organizer'} took it off`;
      end = e.lateFee === 'sub' ? `someone took your spot. ${money} back as credit.` : e.lateFee === 'cleared' ? `${money} returned${from} (late fee cleared)` : `${money} returned${from} (${why})`;
    } else if (e.kind === 'refunded') end = `${money} back (cash out undone)`;
    else end = `${money} taken back${from} (game changed)`;
    const endLead = e.kind === 'used' && e.lateFee === 'sub' && e.sessionStartsAt ? formatShortDate(e.sessionStartsAt, tz) : day(e.endedAt);
    out.push({ key: `${e.id}:end`, at: e.endedAt, text: `${endLead}: ${end}`, order: i * 2 + 1 });
  });
  return out
    .sort((a, b) => b.at.localeCompare(a.at) || b.order - a.order)
    .slice(0, limit)
    .map(({ key, at, text }) => ({ key, at, text }));
}

/**
 * An unconfirmed "I paid" on a seat that left the game (dropped, removed) or
 * a game that was canceled: a claim, not money. It never turns into credit by
 * itself; the organizer confirms it (then it becomes credit) or clears it
 * (Alex, Oct 31). Counted as held until then, never as collected.
 */
export function isPaymentClaim(
  seat: { status: string; paymentStatus: string; selfPaid: boolean; refundedAt: string | null; isOrganizer?: boolean; played?: boolean | null },
  canceled: boolean,
): boolean {
  // A seat that left, a canceled game, or marked "did not play" at Finalize (Alex, Oct 31: only confirmed money becomes credit).
  return !seat.isOrganizer && seat.paymentStatus === 'paid' && !seat.refundedAt && seat.selfPaid && (seat.status !== 'confirmed' || canceled || seat.played === false);
}

/** The organizer's note for a claim: "Ryan tapped I paid ($14), not confirmed. Dropped out of Tue, Nov 3." */
export function paymentClaimText(name: string, cents: number, why: 'dropped' | 'canceled' | 'not_played', startsAt: string, tz: string): string {
  const day = formatShortDate(startsAt, tz);
  const what = why === 'canceled' ? `${day} was canceled.` : why === 'not_played' ? `Did not play ${day}.` : `Dropped out of ${day}.`;
  return `${name} tapped I paid (${formatPrice(cents)}), not confirmed. ${what}`;
}

/**
 * A short summary of a seat's money as a screen shows it. The organizer's Mark paid and Unmark send it back,
 * and the server refuses the tap when the seat changed since (a stale screen, a second device, a retry of a
 * tap that already went in), so a tap never acts on money the organizer did not see.
 */
export function moneySeen(seat: {
  paymentStatus: string;
  paymentAmountCents: number | null;
  refunded: boolean;
  selfPaid: boolean;
  creditCents: number;
  cashCents: number;
  /** The seat's price as shown (null: none), and the game's finalize (null: not finalized): a Finalize or redo changes them. */
  priceCents: number | null;
  finalizedAt: string | null;
}): string {
  return [seat.paymentStatus, seat.paymentAmountCents ?? '', seat.refunded ? 'settled' : '', seat.selfPaid ? 'self' : '', seat.creditCents, seat.cashCents, seat.priceCents ?? '', seat.finalizedAt ?? ''].join('|');
}
