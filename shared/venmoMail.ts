// Zip 159 (🎾159.venmo): reading a Venmo "paid you" email that Alex's Gmail forwarded to the private address, and the site's own Venmo
// notes. The Worker (worker-mail/venmoMail.ts) reads the raw message with these pure functions, checks Venmo's signature (shared/dkim.ts),
// and sends the site only the facts: the Transaction ID, the amount in cents, the payer's name, the one note line written in the site's own
// format, and when it was paid. The email itself is never sent on, kept or printed.
//
// WHAT COUNTS AS A GENUINE VENMO PAYMENT TO ALEX (all of them; anything else is "rejected", and nothing is ever marked on a rejected email):
//  1. Forwarded by Alex's own Gmail (the envelope sender is his Gmail, with Gmail's +caf_ tag, or Gmail's X-Forwarded-For names him).
//  2. Exactly one From, To and Subject header (a second, added copy of one of them is how a signed email gets a forged line shown).
//  3. From is venmo@venmo.com, and To is Alex's own Gmail (a genuine Venmo email that paid SOMEONE ELSE, forwarded here, is refused).
//  4. The subject is a "paid you" payment: "<Name> paid you $14.00" or "<Name> paid $14.00 to your Venmo account. ...". Never "You paid ..."
//     (that is Alex paying someone), never a request or a charge.
//  5. Venmo's own DKIM signature (d=venmo.com or under it) checks out and covers From, To and Subject; the body hash covers the whole body.
//  6. (Zip 175) The Transaction ID in the body is the payment's ID: 19 digits on the "paid you" email, 17 capital letters and digits on the "to your
//     Venmo account" one (only digits were read before, so Justin's, Dec 20, and Brandon's, Dec 21, were refused). An email with no single
//     Transaction ID is NOT refused any more either: its ID is then made from Venmo's own signature (signatureId), so the same email forwarded twice still counts once. An email whose
//     body does not show the subject's amount is passed on as `sure: false`: never marked by itself, only shown to Alex (Settings > Venmo, and on Home by Zip 186's rule).
//  7. Paid within the last 7 days (the signature's own time, else the Date header) and not in the future.
// The amount comes from the signed subject. The note is a line of the body that is EXACTLY one of the site's notes (game or ticket); any other
// note (a cafe, a friend, a sale) is passed on as null: the words of a personal note never leave the Worker. Zip 185: only a yes or no goes with it,
// and Zip 186: `says`, whether
// the note is about a game or a tournament (noteSays).
//
// Zip 175: a genuine Venmo email (every check above but the subject) whose subject has "paid" and a dollar amount in a shape nobody has seen is
// passed on as "unknown" (never marked, shown in Settings > Venmo). Every other Venmo email ("You paid ...", transfers) stays quiet.
import { verifyDkim, type DkimKeyLookup } from './dkim';
import { clean, collect, cut, decodeWords, latin1, split, tidy } from './lightMime';
import { bareAddress, htmlToLines, textToLines } from './waitlistEmail';

export const VENMO_SENDER = 'venmo@venmo.com';
export const VENMO_DOMAIN = 'venmo.com';
/**
 * The Gmail account Venmo's emails arrive at, and that forwards them (Alex, Dec 15). NOT the waitlist account (juncaj93@gmail.com in
 * shared/waitlistEmail.ts), which this feature never uses.
 */
export const VENMO_GMAIL = 'alexjuncaj@gmail.com';

/**
 * Is this address that Gmail account? Gmail ignores dots and a "+tag" in the name part (alex.juncaj@gmail.com and the forward's envelope
 * alexjuncaj+caf_=...@gmail.com are the same mailbox), so those are allowed; nothing else is.
 */
export function isVenmoGmail(addr: string): boolean {
  const m = /^([^@+\s]+)(\+[^@\s]*)?@(gmail|googlemail)\.com$/.exec(addr.toLowerCase());
  return !!m && m[1].replace(/\./g, '') === VENMO_GMAIL.split('@')[0];
}

/** Did that Gmail forward this? The envelope sender (Gmail rewrites it on a forward) or Gmail's "X-Forwarded-For: <account> <new address>". */
export function forwardedByVenmoGmail(envelopeFrom: string, forwardedHeaders: string[]): boolean {
  if (isVenmoGmail(bareAddress(envelopeFrom))) return true;
  return forwardedHeaders.some((h) => h.split(/[\s,;]+/).some((tok) => isVenmoGmail(bareAddress(tok))));
}
/** Bigger than this, the message is refused unread (a Venmo payment email is tens of KB). */
export const VENMO_MAX_BYTES = 400 * 1024;
/** A payment older than this is refused (a re-forward of an old email). Rows are kept 120 days, so a refused one can never slip past them. */
export const MAX_AGE_MS = 7 * 86_400_000;
/** Clock slack for a time a little ahead of ours. */
const FUTURE_SLACK_MS = 15 * 60_000;
/** The largest payment the site acts on ($1,000): a game is $21 at most, a ticket a little more. */
export const MAX_CENTS = 100_000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export type VenmoPayment = {
  ok: true;
  /** Venmo's Transaction ID, or (no single one in the email) signatureId(): "sig" and 40 hex characters. */
  txnId: string;
  amountCents: number;
  /** The payer's name from the subject ("Ryan Smith"). */
  payer: string;
  /** The ONE body line in the site's own note format, or null (no such line, or more than one different one). */
  note: string | null;
  /** When it was paid (the signature's time, else the Date header). */
  paidAtMs: number;
  /** false: the body does not show the subject's amount, so nothing is marked by itself (Alex decides). */
  sure: boolean;
  /** Only with no site note: what the payer's own note says it is for (noteSays). Zip 186: all that ever leaves the Worker about a personal note. */
  says?: MailSays;
};
/** A genuine Venmo email with "paid" and an amount in its subject, in a shape the site does not know (Zip 175). Never marked by itself. */
export type VenmoUnknown = Omit<VenmoPayment, 'ok' | 'payer' | 'sure'> & { ok: 'unknown'; subject: string };
export type VenmoRejected = { ok: false; reason: string; amountCents: number | null; txnId: string | null };
export type VenmoRead = VenmoPayment | VenmoUnknown | VenmoRejected;
/** What the unsigned read gives: the ID may still be missing (it then comes from the signature). */
type Unsigned<T> = T extends { txnId: string } ? Omit<T, 'txnId'> & { txnId: string | null } : never;
export type VenmoUnsigned = Unsigned<VenmoPayment> | Unsigned<VenmoUnknown> | VenmoRejected;

/** "$1,234.56" or "1234.56" to cents; null for anything else. */
export function centsOf(text: string): number | null {
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]);
  return Number.isSafeInteger(cents) ? cents : null;
}

/** The subject of a payment TO Alex: the payer and the amount, or null (any other kind of Venmo email). */
export function paymentSubject(subject: string): { payer: string; amountCents: number } | null {
  const s = subject.replace(/\s+/g, ' ').trim();
  // Two dollar signs: somebody's Venmo name holds an amount ("Ryan paid $14.00 to your Venmo account" sending one cent). Never read as a payment.
  if (s.split('$').length !== 2) return null;
  const m = /^(.{1,80}?) paid you (\$[\d,]+\.\d{2}) ?\.?$/i.exec(s) ?? /^(.{1,80}?) paid (\$[\d,]+\.\d{2}) to your Venmo account\b/i.exec(s);
  if (!m) return null;
  const payer = m[1].trim();
  // "You paid ..." is Alex paying someone else; a payer name never holds these words.
  if (/^you\b/i.test(payer) || /\b(paid|request|charge)\b/i.test(payer)) return null;
  const amountCents = centsOf(m[2]);
  if (amountCents === null || amountCents <= 0 || amountCents > MAX_CENTS) return null;
  return { payer, amountCents };
}

/** The largest amount an unknown email's card may show ($999,999.99). */
export const MAX_SHOWN_CENTS = 99_999_999;
export const MAX_SUBJECT = 120;

/**
 * Zip 175: a subject that is not a known payment. Its amount when it says "paid" with a dollar amount and is not Alex paying ("You
 * paid ...") or a bank transfer; else null (quietly ignored). Nothing about who paid is guessed.
 */
export function unknownPaidSubject(subject: string): { amountCents: number } | null {
  const s = subject.replace(/\s+/g, ' ').trim();
  if (paymentSubject(s) || !/\bpaid\b/i.test(s) || /^you (just )?(paid|sent|completed)\b/i.test(s) || /\btransfer\b(?! it\b)/i.test(s)) return null;
  // The last amount: a payer's name comes first in Venmo's subjects, so an amount inside a name never wins.
  const m = [...s.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?!\d)/g)].pop();
  if (!m) return null;
  const amountCents = Number(m[1].replace(/,/g, '')) * 100 + (m[2] ? Number(m[2].slice(1)) : 0);
  return Number.isSafeInteger(amountCents) && amountCents > 0 && amountCents <= MAX_SHOWN_CENTS ? { amountCents } : null;
}

const quoteMarks = /^["'“”‘’«»]+|["'“”‘’«»]+$/g;
/** A note line as the site wrote it: curly apostrophes straight, spaces single, quotes around it gone. */
export function tidyNote(line: string): string {
  return line.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(quoteMarks, '').trim();
}

export interface NoteDay {
  weekday: string;
  month: number;
  day: number;
}
export type SiteNote =
  /** One game. `extra`: "+ extra time", extra court time paid together with it. */
  | (NoteDay & { kind: 'game'; name: string; extra?: true })
  /** Zip 185: several games in one payment, each day with how many of the player's games it had. */
  | { kind: 'games'; days: (NoteDay & { count: number })[]; name: string }
  /** Zip 185: extra court time by itself. */
  | { kind: 'extra'; name: string }
  | { kind: 'ticket'; tournament: string; name: string };

const DAY = '(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\\d{1,2})';
const ONE_DAY = new RegExp(`^${DAY}$`);
const DAY_GAMES = new RegExp(`^${DAY}(?: \\((\\d{1,2}) games\\))?$`);
const SAME_DAY = new RegExp(`^(\\d{1,2}) games on ${DAY}$`);

function dayOf(weekday: string, month: string, day: string): NoteDay | null {
  const d = Number(day);
  return d >= 1 && d <= 31 ? { weekday, month: MONTHS.indexOf(month as (typeof MONTHS)[number]) + 1, day: d } : null;
}

/** "Tue Nov 3", "4 games on Thu Nov 19" or "Tue Nov 17, Thu Nov 19 (3 games)" (shared/money.ts venmoNote): each day once, and its games. */
function noteDays(text: string): (NoteDay & { count: number })[] | null {
  const same = SAME_DAY.exec(text);
  const found = same
    ? [{ d: dayOf(same[2], same[3], same[4]), count: Number(same[1]) }]
    : text.split(', ').map((piece) => {
        const m = DAY_GAMES.exec(piece);
        return { d: m && dayOf(m[1], m[2], m[3]), count: m?.[4] ? Number(m[4]) : 1 };
      });
  if (found.some((x) => !x.d || x.count < 1) || (same && found[0].count < 2)) return null;
  const days = found.map((x) => ({ ...x.d!, count: x.count }));
  return new Set(days.map((d) => `${d.month}/${d.day}`)).size === days.length ? days : null;
}

/**
 * One of the site's own Venmo notes, exactly as the site writes them, or null:
 *   game    "Pickleball Tue Dec 15 - Ryan" (shared/money.ts venmoNote); Zip 185: also "... - Ryan + extra time".
 *           The same notes with no name are read apart, by readBareNote (Zip 202)
 *   games   Zip 185: "Pickleball Tue Nov 3, Thu Nov 5 - Ryan", "Pickleball 4 games on Thu Nov 19 - Ryan", "Pickleball Tue Nov 17, Thu Nov 19 (3 games) - Ryan"
 *   extra   Zip 185: "Pickleball extra court time - Ryan"
 *   ticket  "The Cold Open ticket - Peter" (src/tournament/TournamentHome.tsx and the You owe card)
 */
export function readSiteNote(line: string): SiteNote | null {
  const t = tidyNote(line);
  if (t.length > 140) return null;
  const mine = /^Pickleball (.{1,110}?) - (.{1,60})$/.exec(t);
  if (mine) {
    const extra = / \+ extra time$/.test(mine[2]);
    const name = mine[2].replace(/ \+ extra time$/, '').trim();
    if (!name || /\s\+\s|\bguest\b/i.test(name)) return null;
    if (mine[1] === 'extra court time') return !extra ? { kind: 'extra', name } : null;
    const one = ONE_DAY.exec(mine[1]);
    const day = one && dayOf(one[1], one[2], one[3]);
    if (day) return { kind: 'game', ...day, name, ...(extra ? { extra: true as const } : {}) };
    const days = !extra ? noteDays(mine[1]) : null;
    return days ? { kind: 'games', days, name } : null;
  }
  const ticket = /^(.{1,80}?) ticket - (.{1,60})$/.exec(t);
  if (ticket && !/^Pickleball\b/.test(ticket[1])) {
    const name = ticket[2].trim();
    const tournament = ticket[1].trim();
    if (!name || !tournament) return null;
    return { kind: 'ticket', tournament, name };
  }
  return null;
}

/** Zip 202: a site note with no name: the day or days it is for, or extra court time. */
export type BareNote = (NoteDay & { kind: 'game' }) | { kind: 'games'; days: (NoteDay & { count: number })[] } | { kind: 'extra' };

/**
 * Zip 202: the site's own note with no name ("Pickleball Tue Dec 29"), which the organizer's Venmo request wrote until then. Exactly that and
 * nothing around it, or null. Who paid then comes from the payer alone (server/venmoAutoPaid.ts findBare).
 */
export function readBareNote(line: string): BareNote | null {
  const t = tidyNote(line);
  const mine = t.length <= 140 ? /^Pickleball (.{1,110})$/.exec(t) : null;
  if (!mine) return null;
  if (mine[1] === 'extra court time') return { kind: 'extra' };
  const one = ONE_DAY.exec(mine[1]);
  const day = one && dayOf(one[1], one[2], one[3]);
  if (day) return { kind: 'game', ...day };
  const days = noteDays(mine[1]);
  return days ? { kind: 'games', days } : null;
}

export const weekdayName = (i: number) => WEEKDAYS[i];

function bodyParts(top: ReturnType<typeof split>): { plain: string; html: string } {
  const found = { plain: '', html: '' };
  collect(top.headers, top.body, 0, found);
  return found;
}
/** The text lines of the message's text part and HTML part (both: a layout may put the note in only one of them). */
function bodyLines(found: { plain: string; html: string }): string[] {
  const lines = [...(found.plain ? textToLines(tidy(found.plain)) : []), ...(found.html ? htmlToLines(found.html) : [])];
  return lines.map((l) => clean(l));
}

/** A line that may be the site's note with only a plain label or a quote mark in front ("Note: Pickleball Mon Dec 21 - Brandon"). */
const LABELED = /^(?:(?:note|memo|message)\s*:\s*)?["'“‘]?\s*(Pickleball (?:(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) |\d{1,2} games on |extra court time).*)$/i;
const labeled = (l: string) => (l.length <= 200 ? (LABELED.exec(l)?.[1] ?? '') : '');

/**
 * The one note in the site's format among the body's lines, or null (none, or two that differ). A line that is exactly the note wins. Zip 175
 * (Brandon, Dec 21): only when there is none, a game note after a label ("Note: ...") or cut over two lines is read too, because the "to your
 * Venmo account" email may be laid out differently. The payer's own words in front ("For Blair: Pickleball ...") are never skipped: such a note
 * is not read, so Alex gets the card.
 */
export function noteFrom(lines: string[]): string | null {
  const only = (found: string[]) => {
    const notes = new Set(found.filter((l) => l && readSiteNote(l)).map(tidyNote));
    return { some: notes.size > 0, note: notes.size === 1 ? [...notes][0] : null };
  };
  const exact = only(lines);
  if (exact.some) return exact.note;
  const starts = lines.map(labeled);
  const inside = only(starts);
  if (inside.some) return inside.note;
  return only(starts.slice(0, -1).map((l, i) => (l ? `${l} ${lines[i + 1]}` : ''))).note;
}

// ---------- the payer's own note (Zip 185, wider in Zip 186) ----------

/** What a payer's own note is for. */
export type NoteSays = 'game' | 'tournament';
/** What leaves the Worker about a note it cannot read: which kind, or that such words are there but not surely the payer's own or not for them. */
export type MailSays = NoteSays | 'unclear';
/** Zip 186 (Alex): anywhere in the note, any capitals. "pickle", "pickleball", "pickle ball", "pickles", "pball", 🎾, 🥒 or 🏓. */
const SAYS_GAME = /🥒|🏓|🎾|(?<!\p{L})(?:pickle|pball(?!\p{L}))/iu;
const SAYS_TOURNAMENT = /(?<!\p{L})(?:tournament|tourney)/iu;

/** A game, a tournament (also when both kinds of words are there), or neither. Only for the payer's own words, never Venmo's or a name. */
/** One of the site's own notes with more words around it ("For Blair: Pickleball Tue Nov 3 - Ryan"): it may be for somebody else, so Alex decides (Zip 175). */
const SITE_NOTE_IN = /\bpickleball\b.{0,80}\d.{0,20} - \S|\bpickleball extra court time\b|\bticket - \S/i;
/**
 * The money may be for somebody else: "pickleball for Cam", "Cam's pickleball". Every "for" has to be followed by something that is no person
 * ("for tonight", "for last week's game", "for playing"); any other word, and Alex decides. The names themselves never leave the Worker.
 */
const NOT_A_PERSON =
  '(?:pickle\\p{L}*|pball|tournaments?|tourneys?|tickets?|games?|courts?|spots?|entry|match|matches|doubles|singles|fun|it|that|both|two|one|to(?:night|day|morrow|nite)|yesterday|week|weekend|month|morning|afternoon|evening|night|(?:mon|tue|tues|wednes|wed|thur|thurs|thu|fri|satur|sat|sun)(?:day)?s?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\\p{L}+ing)(?!\\p{L})';
const FOR_SOMEBODY = new RegExp(`(?<!\\p{L})for\\s+(?!(?:(?:the|this|last|next|a|my|our)\\s+){0,2}${NOT_A_PERSON})\\p{L}`, 'iu');
const SOMEBODYS = new RegExp(`(?<!\\p{L})(?!(?:it|that|let|here|there|what|${NOT_A_PERSON})['’])\\p{L}+['’]s(?!\\p{L})`, 'iu');
export function noteSays(note: string): NoteSays | null {
  if (SITE_NOTE_IN.test(note) || FOR_SOMEBODY.test(note) || SOMEBODYS.test(note)) return null;
  return SAYS_TOURNAMENT.test(note) ? 'tournament' : SAYS_GAME.test(note) ? 'game' : null;
}

const saysAny = (text: string): boolean => SAYS_TOURNAMENT.test(text) || SAYS_GAME.test(text) || SITE_NOTE_IN.test(text);

/** Where the note ends in the email's text: the first of these after it. */
const AFTER_NOTE = /^(?:See transaction|Transaction (?:details|ID)|Money credited)\b/i;

/** An emoji sent as a small picture reads as its alt text. */
const picturesSaid = (html: string) => html.replace(/<img\b[^>]{0,2000}>/gi, (tag) => ` ${/\balt\s*=\s*"([^"<>]{1,80})"/i.exec(tag)?.[1] ?? ''} `);

/** The note's own element in Venmo's email. */
const NOTE_ELEMENT = /<(p|div|span|td)\b[^>]{0,200}\btransaction-note\b[^>]{0,1200}>([\s\S]{0,2000}?)<\/\1\s*>/gi;

/**
 * The payer's own note. Read from the note's own element (class "transaction-note"; a real one Alex let us read, Dec 22, has the emoji
 * there as the plain character), or from the ONE line between the amount and the transaction's details. More than that is not surely the payer's
 * words (Venmo's own text could be among them): null.
 */
function ownNote(html: string, payer: string): string | null {
  const own = [...html.matchAll(NOTE_ELEMENT)];
  if (own.length) return own.length === 1 ? htmlToLines(picturesSaid(own[0][2])).map((l) => clean(l)).join(' ') : null;
  const lines = htmlToLines(picturesSaid(html)).map((l) => clean(l).replace(/\s+/g, ' ').trim());
  const from = lines.map((l) => l.toLowerCase()).lastIndexOf(`${payer} paid you`.toLowerCase());
  const to = from < 0 ? -1 : lines.findIndex((l, i) => i > from && AFTER_NOTE.test(l));
  if (to < 0) return null;
  const said = lines.slice(from + 1, to).filter((l) => l && !/^\+?\s*\$?\s*[\d,.\s]*$/.test(l));
  return said.length === 1 ? said[0] : null;
}

/**
 * Zip 202: a note with no name counts only when it is surely the payer's WHOLE note (ownNote), never one line picked out of a longer one
 * ("Pickleball Tue Dec 29" with "for Cam" under it is a card).
 */
function bareNoteOf(parts: { html?: string | null }, payer: string): string | null {
  const own = parts.html ? ownNote(parts.html, payer) : null;
  if (own === null || !readBareNote(own)) return null;
  const note = tidyNote(own);
  // With no note element, ownNote skips lines that are only a number ("+1"), so the details must start right under the note.
  if (![...parts.html!.matchAll(NOTE_ELEMENT)].length) {
    const lines = htmlToLines(picturesSaid(parts.html!)).map((l) => clean(l).trim()).filter(Boolean);
    if (!lines.some((l, i) => tidyNote(l) === note && AFTER_NOTE.test(lines[i + 1] ?? ''))) return null;
  }
  return note;
}

/**
 * All the site ever hears of a note it cannot read. 'unclear' (Alex, Dec 23: every payment with pickleball or tournament words that is not marked is a
 * card): the words are there, but in a site note with something else around it, or in a layout where the payer's own words cannot be told apart. It
 * only ever shows a card, never marks. A line with the sender's name in it says nothing.
 */
function mailSays(parts: { html?: string | null }, lines: string[], payer: string | null): MailSays | undefined {
  const own = parts.html && payer && !lines.some(labeled) ? ownNote(parts.html, payer) : null;
  if (own !== null) return noteSays(own) ?? (saysAny(own) ? 'unclear' : undefined);
  const all = [...lines, ...(parts.html ? htmlToLines(picturesSaid(parts.html)).map((l) => clean(l)) : [])];
  return all.some((l) => saysAny(l) && !(payer && l.toLowerCase().includes(payer.toLowerCase()))) ? 'unclear' : undefined;
}

/** Does the body show this amount: "$11.00", also cut into pieces by the layout ("$" "11" "00", the small raised cents) or "$11" for even dollars. */
export function amountShown(lines: string[], cents: number): boolean {
  const dollars = String(Math.floor(cents / 100));
  const whole = `(?:${dollars}|${dollars.replace(/\B(?=(\d{3})+$)/g, ',')})`;
  const small = String(cents % 100).padStart(2, '0');
  const pieces = new RegExp(`\\$\\s*${whole}(?:\\s*\\.\\s*|\\s+)${small}(?!\\d)`);
  const even = new RegExp(`\\$\\s*${whole}(?!\\s*[.,]?\\s*\\d)`);
  const text = lines.join('\n');
  return pieces.test(text) || (cents % 100 === 0 && even.test(text));
}

/** Venmo's two kinds of Transaction ID: a long number, or (the "to your Venmo account" email) exactly 17 capital letters and digits mixed. */
const TXN_ID = /^(?:\d{6,30}|(?=[A-Z]*\d)[A-Z0-9]{17})$/;

/** The Transaction ID: exactly one distinct one after "Transaction ID", else null. */
export function txnIdFrom(lines: string[]): string | null {
  const ids = new Set<string>();
  const all = lines.join('\n');
  for (const m of all.matchAll(/Transaction\s+ID[\s:#]*([a-z0-9]{6,31})(?![\w-])/gi)) if (TXN_ID.test(m[1])) ids.add(m[1]);
  return ids.size === 1 ? [...ids][0] : null;
}

/** Is this message from Venmo at all? Cheap (headers only). Anything else is dropped without a word. */
export function looksLikeVenmo(raw: Uint8Array): boolean {
  const text = latin1(raw.subarray(0, 64 * 1024));
  if (!/venmo@venmo\.com/i.test(text)) return false;
  const top = split(text);
  return top.headers.all('from').some((f) => bareAddress(decodeWords(f)) === VENMO_SENDER);
}

/** The headers-and-body part of the checks (everything but the signature and the time). Pure. */
export function readVenmoMail(envelopeFrom: string, raw: Uint8Array): VenmoUnsigned {
  const reject = (reason: string, amountCents: number | null = null, txnId: string | null = null): VenmoRejected => ({ ok: false, reason, amountCents, txnId });
  if (raw.byteLength > VENMO_MAX_BYTES) return reject('too_big');
  const text = latin1(raw);
  const top = split(text);
  const h = top.headers;
  const forwarded = forwardedByVenmoGmail(envelopeFrom, h.all('x-forwarded-for'));
  if (h.all('from').length !== 1 || h.all('to').length !== 1 || h.all('subject').length !== 1) return reject('repeated_header');
  const subject = clean(decodeWords(h.get('subject')));
  const subjectInfo = paymentSubject(subject);
  const amount = subjectInfo?.amountCents ?? null;
  const parts = bodyParts(top);
  const lines = bodyLines(parts);
  const txnId = txnIdFrom(lines);
  if (!forwarded) return reject('not_forwarded_by_alex', amount, txnId);
  if (bareAddress(decodeWords(h.get('from'))) !== VENMO_SENDER) return reject('not_from_venmo', amount, txnId);
  const to = h.get('to').split(',').map((a) => bareAddress(decodeWords(a))).filter(Boolean);
  // Exactly that Gmail: a "+tag", dots or googlemail.com would also reach his inbox, but could be the address of someone else's Venmo account.
  if (to.length !== 1 || to[0] !== VENMO_GMAIL) return reject('not_to_alex', amount, txnId);
  const dateMs = Date.parse(h.get('date'));
  if (!subjectInfo) {
    const odd = unknownPaidSubject(subject);
    if (!odd) return reject('not_a_payment', amount, txnId);
    if (!Number.isFinite(dateMs)) return reject('no_date', odd.amountCents, txnId);
    const siteNote = noteFrom(lines);
    const words = siteNote === null ? mailSays(parts, lines, subjectName(subject)) : undefined;
    return { ok: 'unknown', txnId, amountCents: odd.amountCents, subject: cut(subject.replace(/\s+/g, ' ').trim(), MAX_SUBJECT), note: siteNote, paidAtMs: dateMs, ...(words ? { says: words } : {}) };
  }
  if (!Number.isFinite(dateMs)) return reject('no_date', amount, txnId);
  const sure = amountShown(lines, subjectInfo.amountCents);
  const note = noteFrom(lines) ?? bareNoteOf(parts, subjectInfo.payer);
  // "Pickleball" at the start of a line is a site note this could not read (two that differ, one with a guest): never surely the payer's own.
  const says = note === null ? mailSays(parts, lines, subjectInfo.payer) : undefined;
  return { ok: true, txnId, amountCents: subjectInfo.amountCents, payer: subjectInfo.payer, note, paidAtMs: dateMs, sure, ...(says ? { says } : {}) };
}

/** When the payment counts as made, and is it fresh: the signature's own time when it has one (it is signed), else the Date header. */
export function freshness(paidAtMs: number, signedAtMs: number | null, nowMs: number): { ok: boolean; atMs: number } {
  const atMs = signedAtMs ?? paidAtMs;
  return { ok: atMs <= nowMs + FUTURE_SLACK_MS && nowMs - atMs <= MAX_AGE_MS, atMs };
}

/** Every check, the signature included. The answer the Worker sends on (a payment, or a refusal with only the amount and the ID). */
export async function checkVenmoMail(envelopeFrom: string, raw: Uint8Array, nowMs: number, lookup: DkimKeyLookup): Promise<VenmoRead> {
  const read = readVenmoMail(envelopeFrom, raw);
  if (!read.ok) return read;
  const dkim = await verifyDkim(latin1(raw), VENMO_DOMAIN, lookup, nowMs, ['from', 'to', 'subject']);
  if (!dkim.ok) return { ok: false, reason: `dkim_${dkim.reason}`, amountCents: read.amountCents, txnId: read.txnId };
  // How old it is must be signed too: Venmo's own time (t=), or else a Date header the signature covers. An unsigned Date could be rewritten.
  if (dkim.timestampMs === null && !dkim.signedHeaders.includes('date')) return { ok: false, reason: 'dkim_date_unsigned', amountCents: read.amountCents, txnId: read.txnId };
  const fresh = freshness(read.paidAtMs, dkim.timestampMs, nowMs);
  if (!fresh.ok) return { ok: false, reason: 'too_old', amountCents: read.amountCents, txnId: read.txnId };
  return { ...read, txnId: read.txnId ?? (await signatureId(dkim.signature)), paidAtMs: fresh.atMs };
}

/**
 * Zip 175: the ID of a payment email that shows no single Transaction ID: a fingerprint of Venmo's own signature on it. The signature covers
 * the whole email and its time, so two payments never share one, and the same email forwarded again always has the same one.
 */
export async function signatureId(signature: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature)));
  return `sig${[...hash.subarray(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
const isPaymentId = (id: string): boolean => TXN_ID.test(id) || /^sig[0-9a-f]{40}$/.test(id);

/** The parts a payment and an unknown email share, checked. */
function verifyCommon(body: Record<string, unknown>, maxCents: number): { txnId: string; amountCents: number; note: string | null; paidAtMs: number } | null {
  const { txnId, amountCents, note, paidAtMs } = body;
  if (typeof txnId !== 'string' || !isPaymentId(txnId)) return null;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > maxCents) return null;
  if (note !== null && (typeof note !== 'string' || note.length > 140 || !(readSiteNote(note) ?? readBareNote(note)))) return null;
  if (typeof paidAtMs !== 'number' || !Number.isFinite(paidAtMs)) return null;
  return { txnId, amountCents, note: note === null ? null : tidyNote(note), paidAtMs };
}

/**
 * What the site accepts from the Worker for a payment (anything off shape is refused). `sure` missing (an older Worker): sure. `pickleball: true`
 * is how the Zip 185 Worker says "game" (the site is deployed before the Worker, so both are read).
 */
export function verifyPaymentBody(body: Record<string, unknown>): Omit<VenmoPayment, 'ok'> | null {
  const c = verifyCommon(body, MAX_CENTS);
  const { payer, sure, pickleball } = body;
  const says = body.says ?? (pickleball === true ? 'game' : undefined);
  if (!c || typeof payer !== 'string' || !payer.trim() || payer.length > 80 || (sure !== undefined && typeof sure !== 'boolean')) return null;
  if (pickleball !== undefined && pickleball !== true) return null;
  if (!saysFine(says, c.note)) return null;
  return { ...c, payer: clean(payer).replace(/\s+/g, ' ').trim(), sure: sure !== false, ...(says ? { says: says as MailSays } : {}) };
}
const saysFine = (says: unknown, note: string | null): boolean => says === undefined || ((says === 'game' || says === 'tournament' || says === 'unclear') && note === null);

/** Zip 175: what the site accepts for an unknown "paid" email. */
export function verifyUnknownBody(body: Record<string, unknown>): Omit<VenmoUnknown, 'ok'> | null {
  const c = verifyCommon(body, MAX_SHOWN_CENTS);
  const { subject, says } = body;
  if (!c || !saysFine(says, c.note) || typeof subject !== 'string' || !subject.trim() || subject.length > MAX_SUBJECT) return null;
  return { ...c, subject: clean(subject).replace(/\s+/g, ' ').trim(), ...(says ? { says: says as MailSays } : {}) };
}

/** Zip 175: why the Worker refused an email, in the two words the site needs: not a payment to Alex at all, or a check that failed. */
export type RejectWhy = 'not_to_you' | 'unverified';
export const rejectWhy = (reason: string): RejectWhy => (reason === 'not_a_payment' || reason === 'not_to_alex' ? 'not_to_you' : 'unverified');

/** What the site accepts for a refusal: only an amount, an ID and the short why, each optional. */
export function verifyRejectedBody(body: Record<string, unknown>): { txnId: string | null; amountCents: number | null; why: RejectWhy | null } | null {
  const txnId = body.txnId ?? null;
  const amountCents = body.amountCents ?? null;
  if (txnId !== null && (typeof txnId !== 'string' || !TXN_ID.test(txnId))) return null;
  if (amountCents !== null && (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_SHOWN_CENTS)) return null;
  const why = body.why === 'not_to_you' || body.why === 'unverified' ? body.why : null;
  return { txnId: txnId as string | null, amountCents: amountCents as number | null, why };
}

/** Zip 186: who paid, from the subject of an email of a kind the site does not know ("Ryan Smith paid your $14.00 request"). */
export const subjectName = (subject: string | null | undefined): string | null => /^(\S.{0,59}?) paid\b/i.exec(subject ?? '')?.[1] ?? null;
