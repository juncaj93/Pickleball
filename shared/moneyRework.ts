// "Money page rework" (MONEY_REWORK, Nov 2026): the organizer's Money page (Games and Totals), "Hide from list" with Settings >
// Advanced > Hidden games, Edit charge on a canceled game, the cancel sheet's "Were you charged?" default, the tidied Feature
// switches page and the quieter History page. Admin only: no player sees any change, no seat, payment or credit is touched.
// With it off, every one of these screens looks and works exactly as it did before.

/** The phone-only test switch: the page sends this header when the phone opened /admin?moneyrework=on. */
export const MONEY_REWORK_HEADER = 'X-Money-Rework';

/** The MONEY_REWORK kill switch (a wrangler.toml var): allowed unless it says "off". Who sees it is Settings' call. */
export function moneyReworkAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

// ---------- Money is never hidden from Money ----------
// "Hide from list" works two ways:
//  - a game with NO money in it (a test game, a canceled game nobody paid for) leaves Home, Money and Totals;
//  - Zip 214: a CANCELED game with money in it and nothing still open (canceledMoneyOpen) leaves Home only. Money and Totals keep it.
// Any other game with money in it cannot be hidden. Either way the game also leaves every player screen.

export const HAS_MONEY_MESSAGE = 'This game has money in it, so it stays in Money.';

export interface MoneyFacts {
  canceled: boolean;
  /** The court is booked. */
  booked: boolean;
  /** People confirmed in (anyone in owes, and the court is the organizer's to pay). */
  confirmed: number;
  finalized: boolean;
  /** What the venue charged for a canceled game (after any Edit charge), in cents. */
  chargedCents: number;
  /** Credit entries that came from this game (credit used on it, or given back from it), including ones since spent. */
  creditEntries: number;
  /** One per seat: anything paid (even if it came back as credit), or an open late fee. */
  seats: { paid: boolean; paidCents: number; lateFee: boolean }[];
}

/** Does this game have any money in it? If so it stays in Money and Totals, hidden or not. */
export function gameHasMoney(f: MoneyFacts): boolean {
  if (f.finalized || f.chargedCents > 0 || f.creditEntries > 0) return true;
  // A game that is on, with a court booked or anyone in, has a court to pay for and people who owe.
  if (!f.canceled && (f.booked || f.confirmed > 0)) return true;
  return f.seats.some((s) => s.paid || s.paidCents > 0 || s.lateFee);
}

// ---------- Zip 214: is anything about a canceled game's money still open? ----------

export type OpenMoney = 'owes' | 'claim' | 'held';

/** The one line under a grayed "Hide from list", and what the server says when it refuses. */
export const OPEN_MONEY_LINE: Record<OpenMoney, string> = {
  owes: 'Someone still owes for this game',
  claim: 'An I paid on this game is not confirmed yet',
  held: 'A payment on this game is not back as credit yet',
};

export interface OpenSeat {
  organizer: boolean;
  /** Marked paid, and that money has not been handed back. */
  paid: boolean;
  selfPaid: boolean;
  /** An open late fee (shared/lateFees.ts): still owed, or paid and kept. */
  lateFee: 'owed' | 'paid' | null;
  /** Credit, or cash paid earlier, still sitting on the seat. */
  heldCents: number;
}

/**
 * For a CANCELED game: what is still open, or null when every dollar is settled (handed back as credit, or a charge or late fee that
 * was paid and stays). The organizer's own seat means "court paid", so only a late fee on it counts.
 */
export function canceledMoneyOpen(seats: OpenSeat[]): OpenMoney | null {
  if (seats.some((s) => s.lateFee === 'owed')) return 'owes';
  const open = seats.filter((s) => !s.organizer && !s.lateFee);
  if (open.some((s) => s.paid && s.selfPaid)) return 'claim';
  return open.some((s) => s.paid || s.heldCents > 0) ? 'held' : null;
}

/** The projected Totals card assumes this many players pay the usual price (3 x $14) for every court not settled yet (Zip 180: settled games count real money). */
export const PROJECTED_PLAYERS_PER_COURT = 3;

/**
 * Zip 172: the paying players a game is projected at. One court: PROJECTED_PLAYERS_PER_COURT (4 seats, the organizer plays free). Two courts:
 * 8 seats, so 7 paying (the organizer still plays free). Still ONE game for every per-game number.
 */
export function projectedPayers(courts: number | null | undefined): number {
  return courts === 2 ? PROJECTED_PLAYERS_PER_COURT + 4 : PROJECTED_PLAYERS_PER_COURT;
}

/**
 * Zip 13 (Alex, Nov 7): the venue membership is paid every month from October 2026 on, games or not. From this month on, Money > Totals counts
 * the $30 in "so far" for every month up to this one and in Projected for every month, even one with no game. Earlier months: as before (only
 * a month with a game the venue is owed for, or this month).
 */
export const MEMBERSHIP_FROM = { year: 2026, month: 10 };
export const membershipMonth = (year: number, month: number) => year > MEMBERSHIP_FROM.year || (year === MEMBERSHIP_FROM.year && month >= MEMBERSHIP_FROM.month);
