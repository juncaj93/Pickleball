// Zip 122: the clock Worker's email handler. Cloudflare Email Routing hands every message sent to the one private address (waitlist@juncaj.net)
// to email() in worker/cron.ts, which calls handleEmail() here. It reads the message with a real MIME parser (postal-mime: multipart,
// quoted-printable, base64, charsets), decides with shared/waitlistEmail.ts whether it is one of the two kinds it knows, and POSTs ONLY the
// few facts (date, time, court, the Reserve Now address; or the Gmail code and confirm address) to the site with the clock's X-Cron-Secret,
// exactly like the tick. The site sends the Telegram. Everything else is dropped silently: no bounce, no log of its words, nothing stored.
// No new secret: SITE_URL and CRON_SECRET are the clock's own.
import { readGoogleConfirmation, type GoogleConfirmation } from '../shared/googleConfirm';
import { classifyMail, type MailFacts, type Parsed } from '../shared/waitlistEmail';

/** The parts of Cloudflare's ForwardableEmailMessage this Worker uses. */
export interface IncomingEmail {
  /** The SMTP envelope sender. */
  readonly from: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
}

export interface MailEnv {
  SITE_URL: string;
  CRON_SECRET: string;
}

/** Messages bigger than this are dropped unread (a waitlist email is a few KB). */
export const MAX_RAW_BYTES = 512 * 1024;

/** The slice of postal-mime's result that is read. */
export interface ParsedMime {
  subject?: string;
  date?: string;
  from?: { address?: string };
  html?: string;
  text?: string;
  headers: { key: string; value: string }[];
}

export type MimeParser = (raw: ArrayBuffer) => Promise<ParsedMime>;

/** The real parser, loaded only when a message arrives (the 5-minute tick never pays for it). */
export const postalMimeParser: MimeParser = async (raw) => {
  const { default: PostalMime } = await import('postal-mime');
  return (await PostalMime.parse(raw)) as unknown as ParsedMime;
};

/** Read the whole stream, giving up (null) past the size limit. */
async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<ArrayBuffer | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer;
}

/** What the classifier needs, out of the parser's result and the envelope. */
export function factsOf(envelopeFrom: string, mime: ParsedMime): MailFacts {
  const forwarded = mime.headers.filter((h) => h.key.toLowerCase() === 'x-forwarded-for').map((h) => h.value);
  const when = mime.date ? Date.parse(mime.date) : NaN;
  return {
    envelopeFrom: envelopeFrom ?? '',
    fromAddress: (mime.from?.address ?? '').toLowerCase(),
    forwardedHeaders: forwarded,
    subject: mime.subject ?? '',
    html: mime.html ?? '',
    text: mime.text ?? '',
    dateMs: Number.isFinite(when) ? when : null,
  };
}

/** The body the site gets: only the parsed facts. */
export function bodyOf(parsed: Parsed): Record<string, unknown> {
  if (parsed.kind === 'slot') {
    const { weekday, month, day, hour, minute, court, link, emailDateMs } = parsed.slot;
    return { kind: 'slot', weekday, month, day, hour, minute, court, link, emailDateMs };
  }
  return { kind: 'unreadable' };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Waits (ms) before the 2nd and 3rd try. */
const RETRY_WAITS = [2000, 5000];

/**
 * Tell the site. Up to 3 tries, a few seconds apart, when the site does not answer, errors, or says it could not send (5xx):
 * CourtReserve sends one email per opening, so a lost Telegram is not made up by a later one. Never throws; a dropped email is only a
 * log line with the status and none of its words.
 */
export async function tellSite(env: MailEnv, parsed: Parsed | GoogleConfirmation, doFetch: typeof fetch = fetch, wait: (ms: number) => Promise<void> = sleep): Promise<number> {
  const url = `${env.SITE_URL.replace(/\/$/, '')}/api/cron/waitlist-email`;
  let status = 0;
  for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
    if (attempt > 0) await wait(RETRY_WAITS[attempt - 1]);
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Cron-Secret': env.CRON_SECRET ?? '' },
        body: JSON.stringify('subject' in parsed ? { kind: 'gmail_text', subject: parsed.subject, body: parsed.body, code: parsed.code } : bodyOf(parsed)),
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      if (status < 500) break;
    } catch {
      status = 0;
    }
  }
  if (status !== 200) console.log(`waitlist email: site answered ${status}`);
  return status;
}

/** One incoming message: read it, and if it is one of the two kinds, tell the site. Returns what it did, for the tests. */
export async function handleEmail(message: IncomingEmail, env: MailEnv, parse: MimeParser = postalMimeParser, doFetch: typeof fetch = fetch, wait?: (ms: number) => Promise<void>): Promise<'sent' | 'dropped'> {
  try {
    if (!env.SITE_URL || !env.CRON_SECRET || message.rawSize > MAX_RAW_BYTES) return 'dropped';
    const raw = await readAll(message.raw, MAX_RAW_BYTES);
    if (!raw) return 'dropped';
    // Google's forwarding confirmation is read the light way (first 30 KB, no mail parser: it would use up the free CPU limit).
    const confirmation = readGoogleConfirmation(message.from ?? '', new Uint8Array(raw));
    if (confirmation) {
      await tellSite(env, confirmation, doFetch, wait);
      return 'sent';
    }
    const parsed = classifyMail(factsOf(message.from, await parse(raw)));
    if (!parsed) return 'dropped';
    await tellSite(env, parsed, doFetch, wait);
    return 'sent';
  } catch {
    // An unreadable message is dropped like any other: no bounce, nothing said.
    return 'dropped';
  }
}
