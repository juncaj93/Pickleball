import type { AdminDashboard, AdminGuest, AdminRosterEntry, AdminSessionView } from '../../../shared/api';
import { namesAnd } from '../../../shared/guestSpot';
import { localParts } from '../../../shared/time';

/** Who still owes on this game: the same players the old "Payment reminder" button was for. */
export const unpaidRows = (s: AdminSessionView) =>
  // An open late fee (shared/lateFees.ts) owes too, also on a seat that left or a game canceled late.
  s.roster.filter((r) => !r.isOrganizer && (r.status === 'confirmed' || r.paymentStatus === 'paid' || !!r.lateFee) && r.paymentStatus === 'unpaid' && r.owesCents > 0);

/**
 * Zip 131 round 4 (Alex): out of the game, and the only thing owed is an open LATE DROP fee ("owes $11 unless someone takes the spot"). The
 * Late drop card is the one place on Home that shows it, and Remind never nudges them while a sub is looked for. Mark paid stays on the Money
 * page's roster row (unpaidRows still lists them), and Clear on the Late drop card is unchanged. Display only: no total changes.
 */
export const openLateDropOnly = (r: AdminRosterEntry): boolean => r.status !== 'confirmed' && r.lateFee?.kind === 'late_drop' && r.paymentStatus === 'unpaid';

/**
 * Zip 179: what a player still owes on this game, their guests too. The row's own number, except while an I paid is waiting: then what a guest
 * added after it still owes on top.
 */
export const owesNow = (r: AdminRosterEntry): number =>
  r.paymentStatus === 'paid' && r.selfPaid && r.status === 'confirmed' && r.hostShare ? r.hostShare.owesCents + (r.guests ?? []).reduce((sum, g) => sum + (g.owesCents ?? 0), 0) : r.owesCents;
/** The row with that total on it (what the one Request, Remind and the text ask for). */
export const withOwes = (r: AdminRosterEntry): AdminRosterEntry => (owesNow(r) === r.owesCents ? r : { ...r, owesCents: owesNow(r) });
const claimShort = (r: AdminRosterEntry): boolean => !r.isOrganizer && r.paymentStatus === 'paid' && owesNow(r) > 0;

/** Everyone who owes on this game: unpaidRows and claimShort, each with all they owe. */
export const owingRows = (s: AdminSessionView) => s.roster.filter((r) => claimShort(r) || unpaidRows(s).includes(r)).map(withOwes);

/** Who a Remind is for, one row per player (a player pays for their guests): unpaidRows without an open late drop, and claimShort. */
export const remindRows = (s: AdminSessionView) => owingRows(s).filter((r) => !openLateDropOnly(r));

/** What is still owed on a game, in cents: the people in unpaidRows (and claimShort), added up. */
export const owedCentsOf = (s: AdminSessionView) => owingRows(s).reduce((sum, r) => sum + r.owesCents, 0);

/** Zip 179: the name a Venmo request's note carries: the player's when guests are on their tab, so auto-paid can mark every seat it pays. */
export const requestName = (r: { name: string; guests?: AdminGuest[] }): string | null => (r.guests?.length ? r.name : null);

/** The guests on a seat who are in (up to 3, Zip 179). */
export const guestsInRow = (r: AdminRosterEntry): AdminGuest[] => (r.guests ?? []).filter((g) => g.status === 'confirmed');

/** Zip 176: the guests on this seat who have their own share (on the price), or null when nobody does: then the seat is one row. */
export const sharesOf = (r: AdminRosterEntry) =>
  r.status === 'confirmed' && !r.lateFee && r.hostShare && (r.guests ?? []).some((g) => g.shareCents !== undefined) ? { host: r.hostShare, guests: (r.guests ?? []).filter((g) => g.shareCents !== undefined) } : null;

/**
 * Zip 176: one person on the Money page. `who` is set only for the people of a host with guests; `name` is the guest's on a guest row
 * (`guestNo`, Zip 179: which of the host's guests, from 0).
 */
export type MoneyPerson = AdminRosterEntry & { who?: 'host' | 'guest'; hostName?: string; guestNo?: number };

/** A row's own key: the host's id, "id:guest" for the first guest, "id:guest2" and "id:guest3" for the next. */
export const personKey = (r: MoneyPerson): string => (r.who === 'guest' ? `${r.playerId}:guest${r.guestNo ? r.guestNo + 1 : ''}` : r.playerId);

/**
 * Zip 176: a host and each guest as their own rows (the money is still one record on the host's seat): each row's paid mark and amount is that
 * person's share. Everyone else comes back untouched.
 */
export function peopleOf(r: AdminRosterEntry): MoneyPerson[] {
  const p = sharesOf(r);
  if (!p) return [r];
  const seatPaid = r.paymentStatus === 'paid';
  const host: MoneyPerson = {
    ...r,
    who: 'host',
    paymentStatus: p.host.paid ? 'paid' : 'unpaid',
    owesCents: p.host.owesCents,
    paymentAmountCents: seatPaid ? r.paymentAmountCents : p.host.paid ? p.host.shareCents : null,
  };
  return [
    host,
    ...p.guests.map(
      (g, i): MoneyPerson => ({
        ...r,
        who: 'guest',
        name: g.name,
        hostName: r.name,
        guestNo: i,
        paymentStatus: g.paid ? 'paid' : 'unpaid',
        owesCents: g.owesCents ?? 0,
        creditCents: 0,
        extCents: undefined,
        selfPaid: false,
        paymentAmountCents: g.paid ? (g.shareCents ?? null) : null,
      }),
    ),
  ];
}

/**
 * Taking a host's Paid off: does the whole seat come off with it, guests too? Only when part of it was paid with credit, or the game is
 * finalized (its credit back belongs to the whole payment). A guest added after Finalize (Zip 179) has settled that already: one by one again.
 */
export const undoTakesAll = (s: AdminSessionView, r: AdminRosterEntry): boolean => r.paymentStatus === 'paid' && (r.creditCents > 0 || (!!s.finalized && !(r.guests ?? []).some((g) => g.after)));

/** "Rowan and guest Sam", "Rowan and guests Sam and Kit": what a whole-seat undo says. */
export function seatNames(r: AdminRosterEntry): string {
  const names = (sharesOf(r)?.guests ?? []).map((g) => g.name);
  return names.length ? `${r.name} and guest${names.length > 1 ? 's' : ''} ${namesAnd(names)}` : r.name;
}

export type MoneyGameKind = 'money' | 'waiting' | 'closed';

/**
 * The games on the Money list, round 2 (ADMIN_R2): ONE list in date order, no group headers. Games from now on come first, soonest first;
 * games already started follow, most recent first (the order the new Money tab already uses). Three kinds of line:
 *   money   a game with a court to pay for (the same games the old tab lists): opens to who paid and the court row.
 *   waiting a coming game with no court yet: gray, "waiting on court", nothing to open.
 *   closed  a canceled game: faded, "Closed".
 * Display only: which game shows here never changes a total, a button or a rule.
 */
export function moneyGames(sessions: AdminSessionView[], nowMs: number): { s: AdminSessionView; kind: MoneyGameKind }[] {
  const out: { s: AdminSessionView; kind: MoneyGameKind }[] = [];
  for (const s of sessions) {
    // A canceled game still holding late fees (canceled late, fee not waived, or a late drop) opens like any game with money.
    if (s.state.flags.canceled) out.push({ s, kind: s.roster.some((r) => r.lateFee) ? 'money' : 'closed' });
    else if (s.court !== null) out.push({ s, kind: 'money' });
    else if (Date.parse(s.endsAt) > nowMs) out.push({ s, kind: 'waiting' });
  }
  const upcoming = out.filter((g) => Date.parse(g.s.startsAt) > nowMs);
  const started = out.filter((g) => Date.parse(g.s.startsAt) <= nowMs).reverse();
  return [...upcoming, ...started];
}

/**
 * Zip 29: the Home money card ("Who hasn't paid", one card per game). It replaced the second card ("Mark paid tonight" / "Who owes you"), so it
 * lists every game and every player either card listed:
 *  - the old "Who hasn't paid" games: a game on or before today (also one canceled late with the fee kept), people from unpaidRows;
 *  - the old "Mark paid" games: a game that is not canceled from its check-in time on (so a COMING game too), its confirmed players who owe.
 * Every row the second card had is a row unpaidRows gives (confirmed, unpaid, owes more than $0), so per game the old "Who hasn't paid"
 * rows are the whole list. Games the organizer hid from the list are left out, as in both old cards.
 */
export function owedHomeGames(d: AdminDashboard): { s: AdminSessionView; rows: AdminRosterEntry[] }[] {
  const tz = d.group.timezone;
  const nowMs = Date.parse(d.now);
  const dayNum = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const today = dayNum(nowMs);
  const checkInMs = d.group.settings.checkInHours * 3600_000;
  return d.sessions
    .filter((s) => s.hiddenFromList !== true && (dayNum(Date.parse(s.startsAt)) <= today || (!s.state.flags.canceled && nowMs >= Date.parse(s.startsAt) - checkInMs)))
    // A game that is still ahead (a later day) lists only the players who are in it, as the old second card did: somebody who dropped late from a coming game
    // and owes the fee was on neither old card until game day, and the merged card shows no one the old cards did not.
    // Zip 131 round 4: an open late drop shows on the Late drop card only (openLateDropOnly).
    .map((s) => ({ s, rows: remindRows(s).filter((r) => dayNum(Date.parse(s.startsAt)) <= today || r.status === 'confirmed') }))
    .filter((g) => g.rows.length > 0)
    .sort((a, b) => a.s.startsAt.localeCompare(b.s.startsAt));
}
