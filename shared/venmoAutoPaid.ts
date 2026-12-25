// Zip 159 (🎾159.venmo): "Venmo auto-paid", the parts the server and the Settings screen share: the switch's name, its kill switch, and the
// words of the Home card for a payment the site could not match (Zip 175) and of the Venmo card in Settings (Zip 186). No legend, no explanation (Alex).
import { formatCents } from './money';
import { formatShortDate } from './time';

/** The Settings row's task_log mark (kind 'mark', no game), like every switch. */
export const VENMO_AUTO_PAID_TASK = 'venmo_auto_paid_on';

/** The VENMO_AUTO_PAID kill switch (a wrangler.toml var): allowed unless it says "off". Who gets it is Settings' call. */
export function venmoAutoPaidAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** What happened to one email (venmo_seen.result). */
export type VenmoResult = 'marked_paid' | 'would_mark' | 'no_match' | 'rejected';

/** Zip 175: why a payment was not marked (venmo_seen.reason), and its words: "Not marked · note not readable". Never a name or a note. */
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
  // Zip 186
  not_player: 'not a player',
  switched_off: 'auto-paid is off',
  undone: 'mark taken off',
  // The first part of a payment for two things was marked, and this is what is left of it.
  rest: 'it changed at that moment',
} as const;
export type VenmoReason = keyof typeof REASON_WORDS;

/** The two endings that need nothing from Alex: no card (Zip 182: 'already_paid' only when it is the payment already counted, server/venmoSecond.ts). */
export const quietReason = (r: VenmoReason): boolean => r === 'already_paid' || r === 'not_to_you';

// ---------- the state of one payment (Zip 186) ----------

/** venmo_seen.reason of a payment Alex ignored: "ignored:" and the reason it had, so Undo ignore puts that back. */
export const IGNORED = 'ignored:';
/**
 * The same prefix idea for the two the site puts aside by itself (Alex, Dec 23): "quiet:" is no player's money as far as it can tell (no pickleball or
 * tournament words, and no player who owes that much): no Home card, "Ignored" in Settings, and he can still apply it. "always:" is from a sender he
 * always ignores: never a Home card, whatever it says; Undo ignore turns that off.
 */
export const QUIET = 'quiet:';
export const ALWAYS = 'always:';
/** venmo_seen.reason of a payment Alex applied himself (its result is 'marked_paid', like an automatic one). */
export const APPLIED = 'applied';
/** venmo_seen.reason of a payment whose game was marked paid somewhere else (the game, Money, Players). */
export const ELSEWHERE = 'elsewhere';
export const reasonWords = (reason: string | null | undefined): string => REASON_WORDS[(reason ?? 'changed') as VenmoReason] ?? REASON_WORDS.changed;

/** One game or ticket a payment is exactly enough for. */
export interface VenmoFit {
  playerId: string;
  name: string;
  sessionId?: string;
  /** Two games that add up to exactly the amount: the second one. One Apply marks both, or neither. */
  alsoId?: string;
  tournamentId?: string;
  /** Zip 195: the game finalized cheaper than this payment: what they owe there. The rest becomes their credit. Missing: exactly the payment. */
  owesCents?: number;
  /** "Tue, Dec 29", "Tue, Dec 29 + Thu, Dec 31" (PAIR between them), or the tournament's name. */
  label: string;
}
export const PAIR = ' + ';
/** Everything a payment could be applied to (server/venmoPicks.ts). */
export interface VenmoPick {
  fits: VenmoFit[];
  /** The player the sender (or the site's own note) is. Missing: nobody known, so "Who is it for?" comes first. */
  player?: { id: string; name: string };
  /** The likely one (its place in `fits`): shown at once with its Apply. */
  likely?: number;
  /** "Always ignore Dana": the first name, once two earlier payments of a sender who is no player were ignored. */
  always?: string;
}
/** One of the last payment reads, as the Settings card gets it. Organizer only. */
export interface VenmoRow {
  id: string;
  name: string;
  cents: number;
  at: string;
  state: 'paid' | 'open' | 'ignored';
  /** Under the name: the game or tournament, "Not marked · <why>" or "Ignored". */
  status: string;
  /** Paid by this very payment, so Change game and Not pickleball can take it off again. */
  mine?: true;
  /** Several games in one payment: their days. */
  days?: string[];
  /** A second payment for a paid spot: only Ignore. */
  only?: true;
  /** Ignored by the site, not by Alex: it can still be applied. 'always': its sender is always ignored, so that can be undone too. */
  aside?: 'quiet' | 'always';
  pick?: VenmoPick;
}

/** "Today", else "Dec 22". */
export function venmoDay(at: string, tz: string, nowMs: number): string {
  const day = (t: string | number) => formatShortDate(new Date(t).toISOString(), tz);
  return day(at) === day(nowMs) ? 'Today' : day(at).replace(/^\w+, /, '');
}
/** "$14", "$6.50". */
export const venmoAmount = (cents: number): string => formatCents(cents).replace(/\.00$/, '');

// ---------- the card on admin Home (Zip 175) ----------

/** A card nobody answered goes after this long. */
export const CARD_DAYS = 14;

/** One payment the site could not match, as admin Home gets it. Organizer only, never sent to a player. */
export interface VenmoCard {
  id: string;
  cents: number;
  /** The payer's Venmo name; null on an unknown email. */
  payer: string | null;
  /** When it came, and why the site did not mark it (Zip 186: "Dec 22 · note not readable"). */
  at: string;
  why: string;
  /** 'again' (Zip 182): a second payment for a spot already paid, "Already paid · Tue, Dec 22". Only an X: nothing on it marks, credits or changes any money. */
  action: 'pick' | 'again';
  /** Under the title of an 'again' card. */
  sub: string;
  /** Zip 186: what it can be applied to. */
  pick?: VenmoPick;
  /** Who and what the note names, so the Check card for the same I paid steps aside. */
  sessionId?: string;
  playerId?: string;
  tournamentId?: string;
}

/** "Vic Lane sent $14"; an unknown email has no name to show. */
export const venmoCardTitle = (c: Pick<VenmoCard, 'cents' | 'payer'>): string => `${c.payer ?? 'Venmo'} sent ${venmoAmount(c.cents)}`;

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
