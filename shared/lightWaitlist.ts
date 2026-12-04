// Zip 122: the CourtReserve waitlist email, read the LIGHT way (same method as Google's confirmation, shared/googleConfirm.ts). The full mail
// parser used 7 to 8 ms of the free plan's 10 ms CPU on a small email, so a bigger real one could have been dropped with no Telegram.
// Only the first 40 KB of the raw message is looked at; its headers, the text part and the HTML part are decoded by hand
// (shared/lightMime.ts). The facts are the same as before (date, time, court, the Reserve Now address) and come out of the SAME rules
// (classifyMail in shared/waitlistEmail.ts): the sender allow-list, the courtreserve.com link check, the court rule, the size caps.
// Pure functions: no packages, no clock, no network. Nothing here is stored.
import { collect, clean, decodeWords, latin1, split } from './lightMime';
import { bareAddress, classifyMail, forwardedByAlex, type MailFacts, type Parsed } from './waitlistEmail';

/** How much of the raw message is read. */
export const WAITLIST_READ_BYTES = 40 * 1024;

/**
 * The slot (or "unreadable") for a forwarded waitlist email, or null when it is not one (wrong sender, other subject, a hostile size).
 * Safety net: an email forwarded by Alex's Gmail whose subject says "Waitlist Notification" is never dropped just because the fields could
 * not be found (cut off after 40 KB, an HTML part that starts later, a layout nobody has seen, too many tags to read): it is told as "unreadable".
 */
export function readWaitlistMail(envelopeFrom: string, raw: Uint8Array): Parsed | null {
  const text = latin1(raw.subarray(0, WAITLIST_READ_BYTES));
  const top = split(text);
  const subject = clean(decodeWords(top.headers.get('subject'))).trim();
  // The cheap checks first, before any body is decoded: the subject, then Gmail's own marks.
  if (!/waitlist\s+notification/i.test(subject)) return null;
  const forwardedHeaders = top.headers.all('x-forwarded-for');
  if (!forwardedByAlex({ envelopeFrom: envelopeFrom ?? '', forwardedHeaders })) return null;
  const found = { plain: '', html: '' };
  collect(top.headers, top.body, 0, found);
  const when = Date.parse(top.headers.get('date'));
  const facts: MailFacts = {
    envelopeFrom: envelopeFrom ?? '',
    fromAddress: bareAddress(decodeWords(top.headers.get('from'))),
    forwardedHeaders,
    subject,
    html: found.html,
    text: found.plain,
    dateMs: Number.isFinite(when) ? when : null,
  };
  // classifyMail returns null for a body over the size or tag limits (it is not read at all, so a hostile one costs nothing) and for a body
  // without the waitlist words. For this subject, from his Gmail, both are told as unreadable.
  return classifyMail(facts) ?? { kind: 'unreadable' };
}
