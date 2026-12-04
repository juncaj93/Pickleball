// Zip 122: the clock Worker's email handler. Cloudflare Email Routing hands every message sent to the one private address (waitlist@juncaj.net)
// to email() in worker/cron.ts, which calls handleEmail() here. NO mail parser is used (the free plan allows 10 ms of CPU and the parser
// alone took 7 to 8 ms): the first 40 KB of the raw message is read and decoded by hand, the light way (shared/lightMime.ts). Google's
// forwarding confirmation (shared/googleConfirm.ts) goes as its subject + first 600 characters; the CourtReserve waitlist email
// (shared/lightWaitlist.ts) goes as the few facts it holds (date, time, court, the Reserve Now address). They are POSTed to the site with the
// clock's X-Cron-Secret, exactly like the tick, and the site sends the Telegram. Everything else is dropped silently: no bounce, no log of
// its words, nothing stored. No new secret: SITE_URL and CRON_SECRET are the clock's own.
import { readGoogleConfirmation, type GoogleConfirmation } from '../shared/googleConfirm';
import { readWaitlistMail, WAITLIST_READ_BYTES } from '../shared/lightWaitlist';
import type { Parsed } from '../shared/waitlistEmail';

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

/** The first `limit` bytes of the stream, then the rest is not read at all (the stream is cancelled). */
export async function readFirst(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  if (size >= limit) await reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(size, limit));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.min(c.byteLength, out.byteLength - at));
    out.set(part, at);
    at += part.byteLength;
    if (at >= out.byteLength) break;
  }
  return out;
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

/** One incoming message: read the start of it, and if it is one of the two kinds, tell the site. Returns what it did, for the tests. */
export async function handleEmail(message: IncomingEmail, env: MailEnv, doFetch: typeof fetch = fetch, wait?: (ms: number) => Promise<void>): Promise<'sent' | 'dropped'> {
  try {
    if (!env.SITE_URL || !env.CRON_SECRET || message.rawSize > MAX_RAW_BYTES) return 'dropped';
    const raw = await readFirst(message.raw, WAITLIST_READ_BYTES);
    // Google's forwarding confirmation: the subject and the first 600 characters, nothing looked for.
    const confirmation = readGoogleConfirmation(message.from ?? '', raw);
    if (confirmation) {
      await tellSite(env, confirmation, doFetch, wait);
      return 'sent';
    }
    const parsed = readWaitlistMail(message.from ?? '', raw);
    if (!parsed) return 'dropped';
    await tellSite(env, parsed, doFetch, wait);
    return 'sent';
  } catch {
    // An unreadable message is dropped like any other: no bounce, nothing said.
    return 'dropped';
  }
}
