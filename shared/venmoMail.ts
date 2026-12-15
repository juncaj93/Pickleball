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
//  6. The body has exactly one Transaction ID, and the subject's amount appears in it.
//  7. Paid within the last 7 days (the signature's own time, else the Date header) and not in the future.
// The amount comes from the signed subject. The note is a line of the body that is EXACTLY one of the site's notes (game or ticket); any other
// note (a cafe, a friend, a sale) is passed on as null, so the site records "no match" and nothing else.
import { verifyDkim, type DkimKeyLookup } from './dkim';
import { clean, collect, decodeWords, latin1, split, tidy } from './lightMime';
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
  txnId: string;
  amountCents: number;
  /** The payer's name from the subject ("Ryan Smith"). */
  payer: string;
  /** The ONE body line in the site's own note format, or null (no such line, or more than one different one). */
  note: string | null;
  /** When it was paid (the signature's time, else the Date header). */
  paidAtMs: number;
};
export type VenmoRejected = { ok: false; reason: string; amountCents: number | null; txnId: string | null };
export type VenmoRead = VenmoPayment | VenmoRejected;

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
  const m = /^(.{1,80}?) paid you (\$[\d,]+\.\d{2})\.?$/.exec(s) ?? /^(.{1,80}?) paid (\$[\d,]+\.\d{2}) to your Venmo account\b/.exec(s);
  if (!m) return null;
  const payer = m[1].trim();
  // "You paid ..." is Alex paying someone else; a payer name never holds these words.
  if (/^you\b/i.test(payer) || /\b(paid|request|charge)\b/i.test(payer)) return null;
  const amountCents = centsOf(m[2]);
  if (amountCents === null || amountCents <= 0 || amountCents > MAX_CENTS) return null;
  return { payer, amountCents };
}

const quoteMarks = /^["'“”‘’«»]+|["'“”‘’«»]+$/g;
/** A note line as the site wrote it: curly apostrophes straight, spaces single, quotes around it gone. */
export function tidyNote(line: string): string {
  return line.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(quoteMarks, '').trim();
}

export type SiteNote =
  | { kind: 'game'; weekday: string; month: number; day: number; name: string }
  | { kind: 'ticket'; tournament: string; name: string };

/**
 * One of the site's own Venmo notes, exactly as the site writes them, or null:
 *   game    "Pickleball Tue Dec 15 - Ryan" (shared/money.ts venmoNote, ONE game; notes for several games, "+ extra time" and the
 *           Venmo request's note with no name are not read: they stay for Alex)
 *   ticket  "The Cold Open ticket - Peter" (src/tournament/TournamentHome.tsx and the You owe card)
 */
export function readSiteNote(line: string): SiteNote | null {
  const t = tidyNote(line);
  if (t.length > 140) return null;
  const game = /^Pickleball (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}) - (.{1,60})$/.exec(t);
  if (game) {
    const name = game[4].trim();
    const day = Number(game[3]);
    if (!name || day < 1 || day > 31 || /\s\+\s|\bguest\b/i.test(name)) return null;
    return { kind: 'game', weekday: game[1], month: MONTHS.indexOf(game[2] as (typeof MONTHS)[number]) + 1, day, name };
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

export const weekdayName = (i: number) => WEEKDAYS[i];

/** The text lines of the message's text part and HTML part (both: a layout may put the note in only one of them). */
function bodyLines(top: ReturnType<typeof split>): string[] {
  const found = { plain: '', html: '' };
  collect(top.headers, top.body, 0, found);
  const lines = [...(found.plain ? textToLines(tidy(found.plain)) : []), ...(found.html ? htmlToLines(found.html) : [])];
  return lines.map((l) => clean(l));
}

/** The one note line in the site's format among the body's lines, or null (none, or two that differ). */
export function noteFrom(lines: string[]): string | null {
  const notes = new Set<string>();
  for (const l of lines) if (readSiteNote(l)) notes.add(tidyNote(l));
  return notes.size === 1 ? [...notes][0] : null;
}

/** The Transaction ID: exactly one distinct number after "Transaction ID", else null. */
export function txnIdFrom(lines: string[]): string | null {
  const ids = new Set<string>();
  const all = lines.join('\n');
  for (const m of all.matchAll(/Transaction\s+ID[\s:#]*\n?\s*#?\s*(\d{6,30})\b/gi)) ids.add(m[1]);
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
export function readVenmoMail(envelopeFrom: string, raw: Uint8Array): VenmoRead {
  const reject = (reason: string, amountCents: number | null = null, txnId: string | null = null): VenmoRejected => ({ ok: false, reason, amountCents, txnId });
  if (raw.byteLength > VENMO_MAX_BYTES) return reject('too_big');
  const text = latin1(raw);
  const top = split(text);
  const h = top.headers;
  const forwarded = forwardedByVenmoGmail(envelopeFrom, h.all('x-forwarded-for'));
  if (h.all('from').length !== 1 || h.all('to').length !== 1 || h.all('subject').length !== 1) return reject('repeated_header');
  const subjectInfo = paymentSubject(clean(decodeWords(h.get('subject'))));
  const amount = subjectInfo?.amountCents ?? null;
  const lines = bodyLines(top);
  const txnId = txnIdFrom(lines);
  if (!forwarded) return reject('not_forwarded_by_alex', amount, txnId);
  if (bareAddress(decodeWords(h.get('from'))) !== VENMO_SENDER) return reject('not_from_venmo', amount, txnId);
  const to = h.get('to').split(',').map((a) => bareAddress(decodeWords(a))).filter(Boolean);
  // Exactly that Gmail: a "+tag", dots or googlemail.com would also reach his inbox, but could be the address of someone else's Venmo account.
  if (to.length !== 1 || to[0] !== VENMO_GMAIL) return reject('not_to_alex', amount, txnId);
  if (!subjectInfo) return reject('not_a_payment', amount, txnId);
  if (!txnId) return reject('no_transaction_id', amount, null);
  const amountText = (subjectInfo.amountCents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (!lines.some((l) => l.includes(`$${amountText}`) || l.includes(`$ ${amountText}`))) return reject('amount_not_in_body', amount, txnId);
  const dateMs = Date.parse(h.get('date'));
  if (!Number.isFinite(dateMs)) return reject('no_date', amount, txnId);
  return { ok: true, txnId, amountCents: subjectInfo.amountCents, payer: subjectInfo.payer, note: noteFrom(lines), paidAtMs: dateMs };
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
  return { ...read, paidAtMs: fresh.atMs };
}

/** What the site accepts from the Worker for a payment (anything off shape is refused). */
export function verifyPaymentBody(body: Record<string, unknown>): Omit<VenmoPayment, 'ok'> | null {
  const { txnId, amountCents, payer, note, paidAtMs } = body;
  if (typeof txnId !== 'string' || !/^\d{6,30}$/.test(txnId)) return null;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS) return null;
  if (typeof payer !== 'string' || !payer.trim() || payer.length > 80) return null;
  if (note !== null && (typeof note !== 'string' || note.length > 140 || !readSiteNote(note))) return null;
  if (typeof paidAtMs !== 'number' || !Number.isFinite(paidAtMs)) return null;
  return { txnId, amountCents, payer: clean(payer).replace(/\s+/g, ' ').trim(), note: note === null ? null : tidyNote(note), paidAtMs };
}

/** What the site accepts for a refusal: only an amount and an ID, each optional. */
export function verifyRejectedBody(body: Record<string, unknown>): { txnId: string | null; amountCents: number | null } | null {
  const txnId = body.txnId ?? null;
  const amountCents = body.amountCents ?? null;
  if (txnId !== null && (typeof txnId !== 'string' || !/^\d{6,30}$/.test(txnId))) return null;
  if (amountCents !== null && (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS)) return null;
  return { txnId: txnId as string | null, amountCents: amountCents as number | null };
}
