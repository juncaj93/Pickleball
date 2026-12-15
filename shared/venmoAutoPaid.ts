// Zip 159 (🎾159.venmo): "Venmo auto-paid", the parts the server and the Settings screen share: the switch's name, its kill switch, and the
// one status line under the Settings row ("Tue 10:31 AM · Ryan $14.00 Tue Dec 15: marked paid"). No legend, no explanation (Alex).
import { formatCents } from './money';
import { formatShortDate, formatTime } from './time';

/** The Settings row's task_log mark (kind 'mark', no game), like every switch. */
export const VENMO_AUTO_PAID_TASK = 'venmo_auto_paid_on';

/** The VENMO_AUTO_PAID kill switch (a wrangler.toml var): allowed unless it says "off". Who gets it is Settings' call. */
export function venmoAutoPaidAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** What happened to one email (venmo_seen.result). */
export type VenmoResult = 'marked_paid' | 'would_mark' | 'no_match' | 'rejected';

export interface VenmoLast {
  at: string;
  result: VenmoResult;
  amountCents: number | null;
  /** Only on a match. */
  player: string | null;
  gameStartsAt: string | null;
  tournament: string | null;
}

const RESULT_WORDS: Record<VenmoResult, string> = { marked_paid: 'marked paid', would_mark: 'would mark paid', no_match: 'ignored', rejected: 'ignored' };

/**
 * The one line: when the newest Venmo email was read, and what happened.
 *   "Tue 10:31 AM · Ryan $14.00 Tue Dec 15: marked paid"
 *   "Tue 10:31 AM · Peter $18.00 The Cold Open: would mark paid"
 *   "Tue 10:31 AM · $6.50: ignored"
 *   "No Venmo email yet"
 */
export function venmoStatusLine(last: VenmoLast | null, tz: string): string {
  if (!last) return 'No Venmo email yet';
  const when = `${formatShortDate(last.at, tz).split(',')[0]} ${formatTime(last.at, tz)}`;
  const amount = last.amountCents !== null ? formatCents(last.amountCents) : '';
  const matched = last.result === 'marked_paid' || last.result === 'would_mark';
  const what = matched && last.player ? [last.player, amount, last.gameStartsAt ? formatShortDate(last.gameStartsAt, tz).replace(/,/g, '') : last.tournament].filter(Boolean).join(' ') : amount;
  return `${when} · ${what ? `${what}: ` : ''}${RESULT_WORDS[last.result]}`;
}
