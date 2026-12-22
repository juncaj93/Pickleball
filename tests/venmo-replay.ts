// Zip 175 (🎾175.venmo): replay a Venmo email through the REAL path: the mail Worker's own code (worker-mail/venmoMail.ts: every check, the real
// signature check) and the site's own matcher (server/venmoAutoPaid.ts), against a fake database (tests/harness.ts TestApp). Nothing real is
// touched: the "DNS" answers with a throwaway key made here, and the "site" is the fake one. How to use it: SITE_RULES.md, "How to replay a
// Venmo email". Names are always made up.
import { canonBody } from '../shared/dkim';
import { DNS_URL, handleVenmoEmail, type Handled } from '../worker-mail/venmoMail';
import { formatShortDate } from '../shared/time';
import type { Env } from '../server/db';
import { ORIGIN, type TestApp } from './harness';

export const VENMO_SECRET = 'venmo-mail-secret-for-tests-0123456789abcdef';
const ENVELOPE = 'alexjuncaj+caf_=venmo-test=juncaj.net@gmail.com';
const SELECTOR = 'replay175';

let pair: Promise<CryptoKeyPair> | null = null;
const keys = () => (pair ??= crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>);
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const utf8 = (s: string) => new TextEncoder().encode(s);

let ids = 4200175000000000000n;
export const nextTxn = () => String(++ids);
/** The other kind, as the "to your Venmo account" email has it: 17 capital letters and digits. Made up. */
export const nextLetterTxn = () => {
  const n = String(++ids).slice(-11);
  return `52K${n.slice(0, 5)}TM${n.slice(5)}A`;
};

export interface FakeMail {
  /** The payer's Venmo name. */
  from: string;
  /** "$14.00", exactly as the subject and the body show it. */
  amount: string;
  note?: string;
  /** 'you': "<Name> paid you $14.00", a 19-digit ID. 'account' (laid out as the two real ones Alex let us read, Dec 20 and 21; an ID with letters): "<Name> paid $14.00 to your Venmo account. Leave it in Venmo ...". */
  shape?: 'you' | 'account';
  /** The whole subject, instead of `shape`. */
  subject?: string;
  /** The Transaction ID; null leaves it out of the email. */
  txn?: string | null;
  /** The amount in the body, when it should differ from the subject's. */
  bodyAmount?: string;
  /** The email's own HTML lines, instead of the usual layout (a layout nobody has seen). */
  lines?: string[];
  /** When Venmo sent and signed it. */
  atMs: number;
}

/** The real long email's structure, all on one line: its big style block, the hidden preview, the amount in pieces, the ID with letters. */
function longLayout(m: FakeMail, txn: string | null): string {
  const shown = m.bodyAmount ?? m.amount;
  const cut = /^\$([\d,]+)\.(\d\d)$/.exec(shown);
  const amount = cut ? `<div>$</div><div style="font-size:41px">${cut[1]}</div><span style="display:none">.</span><div>${cut[2]}</div>` : `<div>${shown}</div>`;
  const style = '@media screen and (max-width:596px){.card-container .profile-image img{width:60px!important;height:60px!important}}'.repeat(80);
  return (
    `<!DOCTYPE html><html lang="en"><head><title>${m.from} paid you ${shown}</title><style>${style}</style></head><body>  <span class="preheader" style="display:none!important">${m.from} paid you ${shown}</span>` +
    `<table role="presentation"><tr><td><center><table><tbody><tr><th><div class="card-container"><p class="profile-image"><img src="https://pics.example/x?width=100&amp;height=100" alt="${m.from} image"></p>` +
    `<p class="title">${m.from} paid you</p> <div class="amount-container"><div>${amount}</div></div> <p class="transaction-note secondary-text">${m.note ?? ''}</p>` +
    '<p><a href="https://venmo.com/story/4100175000000000001" target="_blank">See transaction</a></p></div><div class="transaction-detail"><h2> Money credited to your Venmo account.<br></h2><h2>Transaction details</h2><h3>Date</h3><p>Dec 21, 2026</p>' +
    (txn === null ? '' : `<h3>Transaction ID</h3><p class="transaction-value">${txn}</p>`) +
    '<h3>Sent to</h3><p class="transaction-value"> @alexjuncaj </p>   </div> </th></tr></tbody></table><p>Call <a href="tel:855-812-4430">1-855-812-4430</a>.</p><p>(NMLS ID #: 910457)</p></center></td></tr></table></body></html>'
  );
}

const encoded = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(String.fromCharCode(...utf8(s)))}?=`);

/** One fake Venmo email, signed like the real ones (d=venmo.com, relaxed/relaxed) and forwarded like Alex's Gmail does it. */
export async function fakeVenmoMail(m: FakeMail): Promise<string> {
  const subject = m.subject ?? (m.shape === 'you' ? `${m.from} paid you ${m.amount}` : `${m.from} paid ${m.amount} to your Venmo account. Leave it in Venmo or transfer it to your bank account.`);
  const long = m.shape !== 'you' && /to your Venmo account/i.test(subject);
  const txn = m.txn === undefined ? (long ? nextLetterTxn() : nextTxn()) : m.txn;
  const html = m.lines?.join('\n') ?? (long ? longLayout(m, txn) : [
    '<html><body><table>',
    `<tr><td><h2>${m.from} paid you</h2></td></tr>`,
    `<tr><td><span>+ ${m.bodyAmount ?? m.amount}</span></td></tr>`,
    `<tr><td><div>${m.note ?? ''}</div></td></tr>`,
    ...(txn === null ? [] : [`<tr><td><p>Transaction ID</p><p>${txn}</p></td></tr>`]),
    '<tr><td><p>Money credited to your Venmo account.</p></td></tr>',
    '</table></body></html>',
  ].join('\n'));
  const body = `${btoa(String.fromCharCode(...utf8(html))).replace(/.{76}/g, '$&\r\n')}\r\n`;
  const headers: [string, string][] = [
    ['From', 'Venmo <venmo@venmo.com>'],
    ['To', 'alexjuncaj@gmail.com'],
    ['Subject', encoded(subject)],
    ['Date', new Date(m.atMs).toUTCString().replace('GMT', '+0000')],
    ['Message-ID', `<${txn ?? `none-${nextTxn()}`}.fake@venmo.com>`],
    ['MIME-Version', '1.0'],
    ['Content-Type', 'text/html; charset=UTF-8'],
    ['Content-Transfer-Encoding', 'base64'],
  ];
  const relaxed = (name: string, value: string) => `${name.toLowerCase()}:${value.replace(/[ \t]+/g, ' ').trim()}`;
  const bh = b64(await crypto.subtle.digest('SHA-256', utf8(canonBody(body, 'relaxed'))));
  const tags = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=venmo.com; s=${SELECTOR}; t=${Math.floor(m.atMs / 1000)}; h=${headers.map(([n]) => n).join(':')}; bh=${bh}; b=`;
  const signed = `${headers.map(([n, v]) => `${relaxed(n, v)}\r\n`).join('')}${relaxed('DKIM-Signature', tags)}`;
  const b = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', (await keys()).privateKey, utf8(signed)));
  return [`X-Forwarded-To: venmo-test@juncaj.net`, `X-Forwarded-For: alexjuncaj@gmail.com venmo-test@juncaj.net`, `DKIM-Signature: ${tags}${b}`, ...headers.map(([n, v]) => `${n}: ${v}`), '', body].join('\r\n');
}

/** The site's own note for a game ("Pickleball Tue Dec 22 - Jake"). */
export const gameNote = (startsAt: string, name: string, tz = 'America/Detroit') => `Pickleball ${formatShortDate(startsAt, tz).replace(/,/g, '')} - ${name}`;

/** What the fake site needs to answer the Worker. */
export const replayEnv = (env: Env): Env => ({ ...env, VENMO_MAIL_SECRET: VENMO_SECRET });

export interface Replayed {
  /** What the mail Worker did with it. */
  did: Handled;
  /** The site's answer: marked_paid, no_match with a reason, rejected, duplicate ... Null: nothing was sent to the site. */
  result: string | null;
  reason: string | null;
  /** Exactly what the Worker sent the site. */
  sent: Record<string, unknown> | null;
}

/** Send one email (its raw text) through the Worker and the fake site. `realDns`: a saved REAL email, checked against Venmo's real public key. */
export async function replayVenmo(app: TestApp, raw: string, opts: { from?: string; nowMs?: number; realDns?: boolean } = {}): Promise<Replayed> {
  const key = b64((await crypto.subtle.exportKey('spki', (await keys()).publicKey)) as ArrayBuffer);
  const phone = app.client();
  let sent: Replayed['sent'] = null;
  let answer: Record<string, any> = {};
  const doFetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(DNS_URL)) {
      if (opts.realDns) return fetch(input, init);
      const name = new URL(url).searchParams.get('name');
      return new Response(JSON.stringify({ Status: 0, Answer: name === `${SELECTOR}._domainkey.venmo.com` ? [{ type: 16, data: `"v=DKIM1; k=rsa; p=${key}"` }] : undefined }));
    }
    sent = JSON.parse(String(init!.body));
    const r = await phone.call('POST', new URL(url).pathname, sent, { 'X-Venmo-Secret': (init!.headers as Record<string, string>)['X-Venmo-Secret'] });
    answer = r.data;
    return new Response('{}', { status: r.status });
  }) as typeof fetch;
  const bytes = utf8(raw);
  const did = await handleVenmoEmail(
    { from: opts.from ?? ENVELOPE, raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength },
    { SITE_URL: ORIGIN, VENMO_MAIL_SECRET: VENMO_SECRET },
    { doFetch, nowMs: opts.nowMs ?? app.now + 30_000, wait: async () => {} },
  );
  await app.settle();
  return { did, result: answer.result ?? null, reason: answer.reason ?? null, sent };
}
