// Zip 122: Google's "Gmail Forwarding Confirmation" email, read the LIGHT way. The full mail parser costs about 7 to 8 ms of the free
// plan's 10 ms CPU on a cold start (seen on the live Worker), so for this one message type nothing is parsed in full: only the first
// 30 KB of the raw message is looked at, its headers and the one text part are decoded by hand, and Alex reads the code and the confirm
// link himself in the Telegram (the subject, plus the first 600 characters of the text). The code is NOT hunted for in the body.
// Pure functions: no packages, no clock, no network. Nothing here is stored; the Worker sends the result on and forgets it.
import { cut, collect, decodeWords, latin1, split, tidy, clean } from './lightMime';
import { ALLOWED_GMAIL, bareAddress, GOOGLE_FORWARDING_SENDER, htmlToLines } from './waitlistEmail';

/** How much of the raw message is read. */
export const LIGHT_READ_BYTES = 30 * 1024;
/** How much of the text goes into the Telegram. */
export const BODY_CHARS = 600;
export const SUBJECT_CHARS = 300;

export interface GoogleConfirmation {
  /** The subject line, as written (control characters removed). */
  subject: string;
  /** The first 600 characters of the plain text (the HTML with its tags stripped when there is no text part). */
  body: string;
  /** Digits from a "(#123456789)" in the subject, or null. */
  code: string | null;
}

/** Is it from Google's forwarding sender, and about Alex's own account? Cheap, decided on the headers (and the subject) alone first. */
function fromGoogle(envelopeFrom: string, fromHeader: string): boolean {
  return bareAddress(envelopeFrom) === GOOGLE_FORWARDING_SENDER || bareAddress(fromHeader) === GOOGLE_FORWARDING_SENDER;
}

/**
 * Google's forwarding confirmation, read from the first 30 KB of the raw message, or null (not that message: anything else goes on to the
 * normal reading). The envelope sender or the From header must be forwarding-noreply@google.com, the subject must hold "Gmail
 * Forwarding Confirmation" (Google writes "(#123456789) Gmail Forwarding Confirmation - Receive Mail from ..."), and Alex's own address
 * must be in it as a whole word (another account forwarding here is not his).
 */
/**
 * `account` is the Gmail that must be named in it: the waitlist Worker's juncaj93@gmail.com by default; the Venmo mail Worker (Zip 159)
 * passes alexjuncaj@gmail.com, the account Venmo emails arrive at.
 */
export function readGoogleConfirmation(envelopeFrom: string, raw: Uint8Array, account: string = ALLOWED_GMAIL): GoogleConfirmation | null {
  const text = latin1(raw.subarray(0, LIGHT_READ_BYTES));
  // Cheap first look (one pass, nothing split yet): a message that never names Google's sender is not this one.
  if (bareAddress(envelopeFrom) !== GOOGLE_FORWARDING_SENDER && !/forwarding-noreply@google\.com/i.test(text)) return null;
  const top = split(text);
  if (!fromGoogle(envelopeFrom, decodeWords(top.headers.get('from')))) return null;
  const subject = clean(decodeWords(top.headers.get('subject'))).trim();
  if (!/gmail\s+forwarding\s+confirmation/i.test(subject)) return null;
  const found = { plain: '', html: '' };
  collect(top.headers, top.body, 0, found);
  const body = tidy(found.plain || (found.html ? htmlToLines(found.html).join('\n') : ''));
  const named = new RegExp(`(^|[^a-z0-9._+-])${account.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9._-])`, 'i');
  if (!named.test(`${subject}\n${body}`)) return null;
  const code = /\(#\s*(\d{4,10})\s*\)/.exec(subject)?.[1] ?? null;
  return { subject: cut(subject, SUBJECT_CHARS), body: cut(body, BODY_CHARS), code };
}

/** The Telegram's words: the code line first when the subject had one, then the subject, then the start of the text. */
export function googleConfirmationMessage(c: GoogleConfirmation): string {
  return [c.code ? `Gmail forwarding code: ${c.code}` : null, c.subject, c.body ? `\n${c.body}` : null].filter((x) => x !== null).join('\n');
}

/** What the site accepts from the Worker for this message (anything off shape is refused), tidied again on the way in. */
export function verifyGoogleConfirmation(body: Record<string, unknown>): GoogleConfirmation | null {
  if (typeof body.subject !== 'string' || typeof body.body !== 'string') return null;
  if (body.code !== null && !(typeof body.code === 'string' && /^\d{4,10}$/.test(body.code))) return null;
  const subject = cut(clean(body.subject).replace(/\s+/g, ' ').trim(), SUBJECT_CHARS);
  if (!subject) return null;
  return { subject, body: cut(tidy(body.body), BODY_CHARS), code: body.code as string | null };
}
