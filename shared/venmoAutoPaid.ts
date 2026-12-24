// Zip 159 (🎾159.venmo): "Venmo auto-paid", the parts the server and the Settings screen share: the switch's name, its kill switch, and the
// one status line under the Settings row ("Tue 10:31 AM · Ryan $14.00 Tue Dec 15: marked paid"). No legend, no explanation (Alex).
// Zip 175 (🎾175.venmo): the line says why an email was ignored, and the words of the Home card for a payment the site could not match.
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

/** Zip 175: why an email was ignored (venmo_seen.reason), and the words in the brackets. Never a name or a note. */
export const REASON_WORDS = {
  same_name: 'two players share the name',
  not_in_group: 'not in the group',
  organizer: 'the note names you',
  no_game: 'no game that day',
  not_in_game: 'not in that game',
  two_games: 'two games that day',
  late_fee: 'late drop',
  extra_time: 'has extra time too',
  no_tournament: 'no tournament by that name',
  not_in_tournament: 'not in that tournament',
  tickets_closed: 'tickets are closed',
  amount: 'amount did not match',
  many: 'could be more than one thing',
  too_many: 'more than two games',
  part_paid: 'one game is already paid',
  no_extra: 'no extra time owed',
  already_paid: 'already paid',
  note: 'note not readable',
  changed: 'it changed at that moment',
  error: 'something went wrong',
  unknown_email: 'new kind of Venmo email',
  not_to_you: 'not a payment to you',
  unverified: 'could not verify the email',
} as const;
export type VenmoReason = keyof typeof REASON_WORDS;

/** The two endings that need nothing from Alex: no card (Zip 182: 'already_paid' only when it is the payment already counted, server/venmoSecond.ts). */
export const quietReason = (r: VenmoReason): boolean => r === 'already_paid' || r === 'not_to_you';

export interface VenmoLast {
  at: string;
  result: VenmoResult;
  amountCents: number | null;
  /** Zip 175: why it was ignored; null on a match and on rows from before Zip 175. */
  reason?: string | null;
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
 *   "Tue 10:31 AM · $6.50: ignored (amount did not match)"
 *   "No Venmo email yet"
 */
export function venmoStatusLine(last: VenmoLast | null, tz: string): string {
  if (!last) return 'No Venmo email yet';
  const when = `${formatShortDate(last.at, tz).split(',')[0]} ${formatTime(last.at, tz)}`;
  const amount = last.amountCents !== null ? formatCents(last.amountCents) : '';
  const matched = last.result === 'marked_paid' || last.result === 'would_mark';
  const what = matched && last.player ? [last.player, amount, last.gameStartsAt ? formatShortDate(last.gameStartsAt, tz).replace(/,/g, '') : last.tournament].filter(Boolean).join(' ') : amount;
  const why = !matched && last.reason ? REASON_WORDS[last.reason as VenmoReason] : undefined;
  return `${when} · ${what ? `${what}: ` : ''}${RESULT_WORDS[last.result]}${why ? ` (${why})` : ''}`;
}

// ---------- the card on admin Home (Zip 175) ----------

/** A card nobody answered goes after this long. */
export const CARD_DAYS = 14;

/** One payment the site could not match, as admin Home gets it. Organizer only, never sent to a player. */
export interface VenmoCard {
  id: string;
  cents: number;
  /** The payer's Venmo name; null on an unknown email. */
  payer: string | null;
  /** The game's date or the tournament from the note, an unknown email's subject, or ''. */
  sub: string;
  /**
   * 'paid': the note names one player and one game (or ticket), so the first button is Mark paid. 'pick': it is Pick who.
   * 'again' (Zip 182): a second payment for a spot already paid. Only an X: nothing on it marks, credits or changes any money.
   */
  action: 'paid' | 'pick' | 'again';
  /** The player's name (only with 'paid'). */
  name?: string;
  /** Pick who opens this game's Players sheet; missing: the Money tab. */
  sessionId?: string;
  /** Who and what the note names, so the Check card for the same I paid steps aside. */
  playerId?: string;
  tournamentId?: string;
}

/** "$28.00 from Ryan Smith"; an unknown email has no name to show. */
export const venmoCardTitle = (c: Pick<VenmoCard, 'cents' | 'payer'>): string => `${formatCents(c.cents)} from ${c.payer ?? 'Venmo'}`;

// ---------- which seats an amount pays (Zip 175) ----------

/**
 * One payment, one player and their guests in one game: what the player's own share still owes, what each guest's share still owes, and the
 * amount paid. 'all': it pays everything the pair (or more) owes. 'own': it pays only the player's own share. null: anything else (some guests
 * but not all, a wrong amount), so nothing is guessed.
 */
export function seatsPaidBy(amountCents: number, ownCents: number, guestCents: readonly number[]): 'all' | 'own' | { host: boolean; guests: number[] } | null {
  const all = ownCents + guestCents.reduce((a, b) => a + b, 0);
  if (amountCents <= 0) return null;
  if (amountCents === all) return 'all';
  if (ownCents > 0 && amountCents === ownCents) return 'own';
  // Zip 179: some of the shares, only when exactly one set of people adds up to it (two guests at $14 each and one $14: nobody can say whose).
  const owing = [ownCents, ...guestCents].map((cents, i) => ({ cents, i: i - 1 })).filter((x) => x.cents > 0);
  const hits: number[][] = [];
  for (let set = 1; set < 1 << owing.length; set++) {
    const picked = owing.filter((_, k) => set & (1 << k));
    if (picked.reduce((sum, x) => sum + x.cents, 0) === amountCents) hits.push(picked.map((x) => x.i));
  }
  return hits.length === 1 ? { host: hits[0].includes(-1), guests: hits[0].filter((i) => i >= 0) } : null;
}
