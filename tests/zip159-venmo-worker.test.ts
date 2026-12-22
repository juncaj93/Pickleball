// Zip 159 (🎾159.venmo): the Venmo mail Worker (worker-mail/venmoMail.ts) end to end, with the FAKE signed emails of
// tests/fixtures/venmo/mails.json. DNS and the site are fakes here: the "DNS" answers only the test key, and the "site" records each POST.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker, { DNS_URL, handleVenmoEmail } from '../worker-mail/venmoMail';

const FX = JSON.parse(readFileSync(new URL('./fixtures/venmo/mails.json', import.meta.url), 'utf8')) as {
  selector: string;
  signTimeMs: number;
  publicKey: string;
  mails: Record<string, string>;
};
const NOW = FX.signTimeMs + 60_000;
const ENVELOPE = 'alexjuncaj+caf_=venmo-test=juncaj.net@gmail.com';
const ENV = { SITE_URL: 'https://club.example', VENMO_MAIL_SECRET: 'fake-secret-for-the-worker-tests-0123456789' };
const message = (text: string, from = ENVELOPE) => {
  const bytes = new TextEncoder().encode(text);
  return { from, raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength };
};

function fakeNet(opts: { dns?: 'ok' | 'down'; site?: number[] } = {}) {
  const posts: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const dnsAsked: string[] = [];
  const siteAnswers = [...(opts.site ?? [200])];
  const doFetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(DNS_URL)) {
      const name = new URL(url).searchParams.get('name')!;
      dnsAsked.push(name);
      if (opts.dns === 'down') throw new Error('offline');
      const Answer = name === `${FX.selector}._domainkey.venmo.com` ? [{ name, type: 16, data: `"v=DKIM1; k=rsa; " "p=${FX.publicKey}"` }] : undefined;
      return new Response(JSON.stringify({ Status: 0, Answer }), { status: 200 });
    }
    expect(url).toBe('https://club.example/api/cron/venmo-email');
    posts.push({ headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) });
    return new Response('{}', { status: siteAnswers.shift() ?? 200 });
  }) as typeof fetch;
  return { doFetch, posts, dnsAsked, wait: async () => {} };
}

describe('the Venmo mail Worker', () => {
  it('a genuine, signed "paid you" email: its few facts go to the site with the secret', async () => {
    const net = fakeNet();
    expect(await handleVenmoEmail(message(FX.mails.game), ENV, { ...net, nowMs: NOW })).toBe('payment');
    expect(net.dnsAsked).toEqual([`${FX.selector}._domainkey.venmo.com`]);
    expect(net.posts).toHaveLength(1);
    expect(net.posts[0].headers['X-Venmo-Secret']).toBe(ENV.VENMO_MAIL_SECRET);
    expect(Object.keys(net.posts[0].body).sort()).toEqual(['amountCents', 'kind', 'note', 'paidAtMs', 'payer', 'txnId']);
    expect(net.posts[0].body).toMatchObject({ kind: 'payment', amountCents: 1400 });
  });
  it('"You paid", a payment to someone else, a changed email: only the ID, the amount and a short why, as rejected', async () => {
    for (const [name, text, why] of [
      ['youPaid', FX.mails.youPaid, 'not_to_you'],
      ['otherRecipient', FX.mails.otherRecipient, 'not_to_you'],
      ['tampered', FX.mails.game.replace(/\$14\.00/g, '$41.00'), 'unverified'],
    ]) {
      const net = fakeNet();
      const did = await handleVenmoEmail(message(text), ENV, { ...net, nowMs: NOW });
      expect(did, name).toBe('rejected');
      expect(Object.keys(net.posts[0].body).sort(), name).toEqual(['amountCents', 'kind', 'txnId', 'why']);
      expect(net.posts[0].body.why, name).toBe(why);
    }
  });
  it('a forged email (right words, wrong signer), a stale replay, DNS down: rejected, never a payment', async () => {
    const forged = FX.mails.game.replace(/d=venmo\.com/, 'd=venmo-payments.com');
    expect(await handleVenmoEmail(message(forged), ENV, { ...fakeNet(), nowMs: NOW })).toBe('rejected');
    expect(await handleVenmoEmail(message(FX.mails.game), ENV, { ...fakeNet(), nowMs: NOW + 8 * 86_400_000 })).toBe('rejected');
    expect(await handleVenmoEmail(message(FX.mails.game), ENV, { ...fakeNet({ dns: 'down' }), nowMs: NOW })).toBe('rejected');
  });
  it('not forwarded by Alex: rejected', async () => {
    expect(await handleVenmoEmail(message(FX.mails.game.replace(/X-Forwarded-For:[^\r\n]*\r?\n/i, ''), 'someone@example.com'), ENV, { ...fakeNet(), nowMs: NOW })).toBe('rejected');
  });
  it('anything that is not Venmo-looking, or too big, or with no secret set: dropped, nothing sent', async () => {
    const net = fakeNet();
    expect(await handleVenmoEmail(message('From: a@b.example\r\nSubject: hi\r\n\r\nhello'), ENV, { ...net, nowMs: NOW })).toBe('dropped');
    expect(await handleVenmoEmail({ ...message(FX.mails.game), rawSize: 500 * 1024 }, ENV, { ...net, nowMs: NOW })).toBe('dropped');
    expect(await handleVenmoEmail(message(FX.mails.game), { ...ENV, VENMO_MAIL_SECRET: '' }, { ...net, nowMs: NOW })).toBe('dropped');
    expect(net.posts).toEqual([]);
    expect(net.dnsAsked).toEqual([]);
  });
  it("Gmail's forwarding confirmation: its code goes to the site (one Telegram there)", async () => {
    const net = fakeNet();
    const google = ['From: Gmail Team <forwarding-noreply@google.com>', 'Subject: (#123456789) Gmail Forwarding Confirmation - Receive Mail from alexjuncaj@gmail.com', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', 'alexjuncaj@gmail.com has requested to forward mail.'].join('\r\n');
    expect(await handleVenmoEmail(message(google, 'forwarding-noreply@google.com'), ENV, { ...net, nowMs: NOW })).toBe('confirmation');
    expect(net.posts[0].body).toMatchObject({ kind: 'gmail_text', code: '123456789' });
  });
  it("a forwarding confirmation for the waitlist account (juncaj93) is not this Worker's: dropped", async () => {
    const net = fakeNet();
    const other = ['From: Gmail Team <forwarding-noreply@google.com>', 'Subject: (#123456789) Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', 'juncaj93@gmail.com has requested to forward mail.'].join('\r\n');
    expect(await handleVenmoEmail(message(other, 'forwarding-noreply@google.com'), ENV, { ...net, nowMs: NOW })).toBe('dropped');
    expect(net.posts).toEqual([]);
  });
  it('the site down: tried 3 times, then left (Alex marks by hand as today)', async () => {
    const net = fakeNet({ site: [503, 503, 503] });
    expect(await handleVenmoEmail(message(FX.mails.game), ENV, { ...net, nowMs: NOW })).toBe('payment');
    expect(net.posts).toHaveLength(3);
  });
  it('never loads a mail parser; email() never throws', async () => {
    const src = readFileSync(new URL('../worker-mail/venmoMail.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/postal-mime|mailparser/);
    await expect(worker.email({ from: 'x', raw: new ReadableStream({ start: (c) => c.error(new Error('broken')) }), rawSize: 10 }, ENV)).resolves.toBeUndefined();
  });
});
