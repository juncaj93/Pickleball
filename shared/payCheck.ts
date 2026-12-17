// Zip 160 (🎾160.paid): "Check Ryan's $14", the organizer's one card for an I paid nobody has seen money for.
//
// A player's I paid (now also sent by Open Venmo and Copy Venmo @handle on the Pay sheet) counts as paid at once, as it always did; the
// organizer answers it later. This card is that answer's reminder: an I paid (a game seat or a tournament ticket) still waiting, with no Venmo
// email matched to it (Zip 159's matcher: with its switch on a match marks it paid, so it is no longer waiting; with the switch off its
// "would mark paid" row counts as seen), shows on admin Home 5 minutes after the tap, or at once for a player with "Pays another way" on.
// Paid and Not paid on it are the existing Mark paid / Didn't pay (games) and the ticket Paid / Didn't pay (tickets).
//
// The server sends every waiting claim (server/admin.ts dashboard, from rows it already reads plus one small read in the same trip); the page
// decides which are due with its own clock (payChecksShown), so a card appears at 5 minutes with no new load.
import { formatPrice } from './money';
import { formatShortDate } from './time';

/** A claim with no Venmo email shows this long after the tap. */
export const CHECK_AFTER_MS = 5 * 60_000;

/**
 * Zip 167: "Didn't pay" on the player's own card (they tapped I paid, backed out of Venmo without paying). It stays for the same 5 minutes the
 * Check card waits, counted from the I paid tap, then it goes by itself; from then on only Alex's Check card answers the I paid.
 */
export const TAKE_BACK_MS = CHECK_AFTER_MS;

/** When the "Didn't pay" link of an I paid tapped at `at` (ISO) goes away. Null: no usable tap time. */
export function takeBackUntil(at: string | null | undefined): string | null {
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? new Date(t + TAKE_BACK_MS).toISOString() : null;
}

/** Is the take-back still open at `nowMs`? */
export const takeBackOpen = (until: string | null | undefined, nowMs: number): boolean => {
  const t = until ? Date.parse(until) : NaN;
  return Number.isFinite(t) && nowMs < t;
};

export interface PayCheck {
  /** 'game:<session>:<player>' or 'ticket:<tournament>:<player>' (one card per claim). */
  key: string;
  kind: 'game' | 'ticket';
  playerId: string;
  /** The player's name as the site shows it. */
  name: string;
  /** What they said they sent: the I paid minus credit (and cash) already on it. */
  cents: number;
  /** When they tapped (ISO). */
  at: string;
  /** "Pays another way" is on for this player: the card shows at once and says "Tapped I paid." */
  another: boolean;
  /** Game: the game and its start. */
  sessionId?: string;
  startsAt?: string;
  /** Game: the seat's money as read (shared/credit.ts moneySeen), sent back with Paid / Not paid (a seat that changed since: look again). */
  seen?: string;
  /** Ticket: the tournament, its name and its date ("2026-12-15", or null before a date). */
  tournamentId?: string;
  tournament?: string;
  date?: string | null;
}

/** Due now: "Pays another way" at once, everyone else 5 minutes after the tap. */
export function payCheckDue(c: Pick<PayCheck, 'at' | 'another'>, nowMs: number): boolean {
  if (c.another) return true;
  const at = Date.parse(c.at);
  return Number.isFinite(at) && nowMs - at >= CHECK_AFTER_MS;
}

/** The cards to show now, newest tap first. */
export function payChecksShown(list: readonly PayCheck[] | undefined, nowMs: number): PayCheck[] {
  return (list ?? []).filter((c) => payCheckDue(c, nowMs)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));
}

/** "Check Ryan’s $14", "Check Peter’s $18 ticket". */
export function payCheckTitle(c: Pick<PayCheck, 'kind' | 'name' | 'cents'>): string {
  return `Check ${c.name}’s ${formatPrice(c.cents)}${c.kind === 'ticket' ? ' ticket' : ''}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Tue, Dec 15" for a game (its start, in the group's zone) or a ticket (its date key; the tournament's name when it has no date yet). */
export function payCheckDay(c: Pick<PayCheck, 'kind' | 'startsAt' | 'date' | 'tournament'>, tz: string): string {
  if (c.kind === 'game' && c.startsAt) return formatShortDate(c.startsAt, tz);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date ?? '');
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  }
  return c.tournament ?? '';
}

/** "Tue, Dec 15. Opened Venmo, nothing in your email yet." or, for "Pays another way", "Tue, Dec 15. Tapped I paid." */
export function payCheckSub(c: Pick<PayCheck, 'kind' | 'startsAt' | 'date' | 'tournament' | 'another'>, tz: string): string {
  const day = payCheckDay(c, tz);
  const what = c.another ? 'Tapped I paid.' : 'Opened Venmo, nothing in your email yet.';
  return day ? `${day}. ${what}` : what;
}

/** One Venmo email the matcher saw for a claim while its switch was off ("would mark paid"): it counts as seen, so no card. */
export interface VenmoSeenClaim {
  playerId: string;
  sessionId: string | null;
  tournamentId: string | null;
  amountCents: number | null;
}

/** Was this claim's payment seen in a Venmo email (same player, same game or tournament, same amount)? */
export function venmoSaw(c: Pick<PayCheck, 'kind' | 'playerId' | 'sessionId' | 'tournamentId' | 'cents'>, seen: readonly VenmoSeenClaim[]): boolean {
  return seen.some(
    (s) =>
      s.playerId === c.playerId &&
      s.amountCents === c.cents &&
      (c.kind === 'game' ? !!c.sessionId && s.sessionId === c.sessionId : !!c.tournamentId && s.tournamentId === c.tournamentId),
  );
}

/** How the player sent their I paid (History: "Ryan paid $14 (Open Venmo)"). Absent: the I paid button, as before. */
export type ClaimVia = 'venmo' | 'copy';
export const CLAIM_VIA: readonly ClaimVia[] = ['venmo', 'copy'];
export const claimViaOf = (x: unknown): ClaimVia | null => (CLAIM_VIA.includes(x as ClaimVia) ? (x as ClaimVia) : null);
export const claimViaWords = (via: ClaimVia): string => (via === 'venmo' ? 'Open Venmo' : 'Copy Venmo');
