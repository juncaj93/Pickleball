// Zip 121b layout polish (Alex, Dec 3): the words and colors of the court status badge on the date tile and of the open card's court
// button, while the CourtReserve sync is on (src/pages/admin/CourtReserveCards.tsx TileBadge, src/pages/admin/CardR2.tsx). Pure, so the
// unit tests can check them (tests/zip121b-layout.test.ts).
import { localParts } from '../shared/time';

/** The three court states the badge shows. */
export type BadgeKind = 'booked' | 'needs' | 'later';

/**
 * The badge's tone, the same as the button beside it:
 *  - booked: green check (the Court button's green),
 *  - needs (inside the 14 day booking window, no court yet): blue hourglass (the Book button's blue; yellow is retired here),
 *  - later (booking not open yet): gray hourglass (the faded "Opens 12/8" button's gray).
 */
export function badgeTone(kind: BadgeKind): 'ok' | 'info' | 'muted' {
  return kind === 'booked' ? 'ok' : kind === 'needs' ? 'info' : 'muted';
}

/** "Opens 12/8": the day booking opens, month/day with a slash (Eastern, the group's zone). */
export function opensShort(iso: string, tz: string): string {
  const p = localParts(Date.parse(iso), tz);
  return `Opens ${p.month}/${p.day}`;
}

/** Zip 197: "12/8", under the court drawing on Home's court button while booking is not open yet. */
export const opensDate = (iso: string, tz: string): string => opensShort(iso, tz).slice(6);

/** The game's length under the time, short: "1 HR", "1.5 HR", "2 HR", "2.5 HR" (an odd length keeps its minutes: "1 HR 40 MIN"). */
export function shortLength(minutes: number): string {
  if (!(minutes > 0)) return '';
  if (minutes % 30 === 0) return `${minutes / 60} HR`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} HR ${m} MIN` : `${m} MIN`;
}

/** Zip 197: Home's money button, "3/4" beside the "$" (the word "paid" lives in the screen-reader label only). */
export const paidSlash = (paid: number, inCount: number): string => `${paid}/${inCount}`;

/** The paid pill's words on a History game: "3 of 4" (the word "paid" lives in the screen-reader label only). */
export const paidShort = (paid: number, inCount: number): string => `${paid} of ${inCount}`;

/**
 * From one ball's left edge to the next, in px (15 px balls). 4 or fewer: side by side, 9 px apart (24). 5 or more: one stack,
 * min(13, 65 / (n - 1)), so the row is never wider than 80 px. On a narrow phone home-week.css draws them closer still.
 */
export const ballStep = (n: number): number => (n <= 4 ? 24 : Math.min(13, 65 / (n - 1)));
