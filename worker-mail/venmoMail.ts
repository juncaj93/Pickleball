// Zip 159 (🎾159.venmo): the Venmo mail Worker. Cloudflare Email Routing hands every message sent to ONE private address (set up by Alex,
// see docs/DEPLOY.md) to email() below. Alex's Venmo Gmail (alexjuncaj@gmail.com, NOT the waitlist's juncaj93) forwards only Venmo's "paid you" emails there.
//
// What it does with a message, and nothing more:
//   1. Bigger than 400 KB: dropped unread.
//   2. Google's forwarding confirmation for the new address: its subject, code and first 600 characters go to the site, which sends Alex
//      ONE Telegram (the only Telegram this feature ever sends).
//   3. Not Venmo-looking at all: dropped silently (no bounce, nothing logged but a word, nothing stored).
//   4. Venmo-looking: every check in shared/venmoMail.ts (forwarded by alexjuncaj@gmail.com, From venmo@venmo.com, To that Gmail, a "paid you"
//      subject, a date) and Venmo's own DKIM signature (shared/dkim.ts, key from DNS). All pass: the payment's few facts go to the site
//      (Zip 175: also with no Transaction ID in it, and a genuine "paid" subject nobody has seen goes as "unknown"). Any fails: only the ID,
//      the amount and a two-word why go (as "rejected"), never the payer or the note. Zip 185: a personal note's words never go either, only
//      `pickleball`: yes, it says it is for pickleball and nothing else.
// The raw email is never stored or logged anywhere. The site decides the rest (server/venmoAutoPaid.ts).
// No mail parser (the free plan allows 10 ms of CPU; Zip 122 measured the parser alone at 7 to 8 ms).
import { readGoogleConfirmation } from '../shared/googleConfirm';
import { txtFromDnsJson, type DkimKeyLookup } from '../shared/dkim';
import { checkVenmoMail, looksLikeVenmo, rejectWhy, VENMO_GMAIL, VENMO_MAX_BYTES } from '../shared/venmoMail';
import { readFirst } from '../worker/waitlistMail';

/** The parts of Cloudflare's ForwardableEmailMessage this Worker uses. */
export interface IncomingEmail {
  /** The SMTP envelope sender. */
  readonly from: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
}

export interface VenmoMailEnv {
  SITE_URL: string;
  /** Same value as the Pages project's VENMO_MAIL_SECRET. */
  VENMO_MAIL_SECRET: string;
}

export const DNS_URL = 'https://cloudflare-dns.com/dns-query';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const RETRY_WAITS = [2000, 5000];
const DNS_WAITS = [500, 1500];

/**
 * Venmo's public key, asked of Cloudflare's own DNS over HTTPS. Any trouble is "no key" (the email is then rejected, never marked). Zip 175: a
 * lookup that failed (not one that answered "no such key") is tried up to 3 times, so one hiccup does not lose a real payment.
 */
export function dnsLookup(doFetch: typeof fetch = fetch, wait: (ms: number) => Promise<void> = sleep): DkimKeyLookup {
  return async (name: string) => {
    for (let attempt = 0; attempt <= DNS_WAITS.length; attempt++) {
      if (attempt > 0) await wait(DNS_WAITS[attempt - 1]);
      try {
        const res = await doFetch(`${DNS_URL}?name=${encodeURIComponent(name)}&type=TXT`, { headers: { Accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
        if (!res.ok) continue;
        const answer = (await res.json()) as { Status?: number };
        // 0: answered. 3: no such name. Anything else (2 = the DNS server failed) is asked again.
        if (answer.Status === undefined || answer.Status === 0 || answer.Status === 3) return txtFromDnsJson(answer);
      } catch {
        // Asked again below.
      }
    }
    return null;
  };
}

/** POST to the site, up to 3 tries when it does not answer or answers 5xx. Never throws. */
export async function tellSite(env: VenmoMailEnv, body: Record<string, unknown>, doFetch: typeof fetch = fetch, wait: (ms: number) => Promise<void> = sleep): Promise<number> {
  const url = `${env.SITE_URL.replace(/\/$/, '')}/api/cron/venmo-email`;
  let status = 0;
  for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
    if (attempt > 0) await wait(RETRY_WAITS[attempt - 1]);
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Venmo-Secret': env.VENMO_MAIL_SECRET ?? '' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      if (status < 500) break;
    } catch {
      status = 0;
    }
  }
  if (status !== 200) console.log(`venmo email: site answered ${status}`);
  return status;
}

export type Handled = 'confirmation' | 'payment' | 'unknown' | 'rejected' | 'dropped';

/** One incoming message. Returns what it did, for the tests. */
export async function handleVenmoEmail(
  message: IncomingEmail,
  env: VenmoMailEnv,
  opts: { doFetch?: typeof fetch; wait?: (ms: number) => Promise<void>; nowMs?: number } = {},
): Promise<Handled> {
  const doFetch = opts.doFetch ?? fetch;
  try {
    if (!env.SITE_URL || !env.VENMO_MAIL_SECRET || !(message.rawSize <= VENMO_MAX_BYTES)) return 'dropped';
    const raw = await readFirst(message.raw, VENMO_MAX_BYTES);
    const confirmation = readGoogleConfirmation(message.from ?? '', raw, VENMO_GMAIL);
    if (confirmation) {
      await tellSite(env, { kind: 'gmail_text', subject: confirmation.subject, body: confirmation.body, code: confirmation.code }, doFetch, opts.wait);
      return 'confirmation';
    }
    if (!looksLikeVenmo(raw)) return 'dropped';
    const r = await checkVenmoMail(message.from ?? '', raw, opts.nowMs ?? Date.now(), dnsLookup(doFetch, opts.wait));
    if (r.ok === 'unknown') {
      // Zip 175: genuine, says "paid" and an amount, but in a subject nobody has seen: the site shows it to Alex, never marks it.
      await tellSite(env, { kind: 'unknown', txnId: r.txnId, amountCents: r.amountCents, subject: r.subject, note: r.note, paidAtMs: r.paidAtMs, ...(r.says ? { says: r.says } : {}) }, doFetch, opts.wait);
      return 'unknown';
    }
    if (r.ok) {
      await tellSite(env, { kind: 'payment', txnId: r.txnId, amountCents: r.amountCents, payer: r.payer, note: r.note, paidAtMs: r.paidAtMs, ...(r.sure ? {} : { sure: false }), ...(r.says ? { says: r.says } : {}) }, doFetch, opts.wait);
      return 'payment';
    }
    // The reason code only (no names, no words from the email), so a refusal can be understood from the Worker's log.
    console.log(`venmo email: rejected (${r.reason})`);
    await tellSite(env, { kind: 'rejected', txnId: r.txnId, amountCents: r.amountCents, why: rejectWhy(r.reason) }, doFetch, opts.wait);
    return 'rejected';
  } catch {
    return 'dropped';
  }
}

export default {
  async email(message: IncomingEmail, env: VenmoMailEnv) {
    await handleVenmoEmail(message, env).catch(() => 'dropped');
  },
};
