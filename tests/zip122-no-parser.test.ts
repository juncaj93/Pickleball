// Zip 122: the clock Worker never calls the full mail parser (postal-mime used 7 to 8 ms of the free plan's 10 ms CPU on a small email).
// The package is replaced here by one that fails loudly if anything even loads or calls it.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

const mailParser = vi.hoisted(() => ({ calls: 0 }));
vi.mock('postal-mime', () => {
  mailParser.calls++;
  return { default: { parse: () => { mailParser.calls++; throw new Error('the mail parser was called'); } } };
});

import { handleEmail } from '../worker/waitlistMail';
import worker from '../worker/cron';

const SITE = 'https://club.example';
const stream = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  return { raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength };
};
const WAITLIST = [
  'X-Forwarded-For: juncaj93@gmail.com waitlist@juncaj.net',
  'From: The Northville Pickleball Club <noreply@courtreserve.com>',
  'Subject: Waitlist Notification - Reservation Slot Available!',
  'Date: Wed, 18 Nov 2026 12:29:00 -0500',
  'MIME-Version: 1.0',
  'Content-Type: text/html; charset=UTF-8',
  '',
  '<h1>Spaces are Available</h1><h3>Details</h3><p>Wed, Dec 2nd<br>7:30 PM<br>Court #8 - Pickleball</p><p><a href="https://app.courtreserve.com/Online/Reservations/Bookings/1?sId=2">Reserve Now</a></p>',
].join('\r\n');
const GOOGLE = ['From: Gmail Team <forwarding-noreply@google.com>', 'Subject: (#123456789) Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', 'juncaj93@gmail.com has requested to forward mail. https://mail-settings.google.com/mail/vf-x'].join('\r\n');

describe('the Worker never uses the mail parser', () => {
  it('a waitlist email, Google\'s confirmation, an unreadable one and junk are all handled with no parser loaded or called', async () => {
    const posted: unknown[] = [];
    const doFetch = (async (_u: string, init: RequestInit) => (posted.push(JSON.parse(String(init.body))), new Response('{}', { status: 200 }))) as unknown as typeof fetch;
    const env = { SITE_URL: SITE, CRON_SECRET: 'x' };
    const forwarded = 'juncaj93+caf_=waitlist=juncaj.net@gmail.com';
    expect(await handleEmail({ from: forwarded, ...stream(WAITLIST) }, env, doFetch)).toBe('sent');
    expect(await handleEmail({ from: forwarded, ...stream(WAITLIST.replace('7:30 PM', 'later')) }, env, doFetch)).toBe('sent');
    expect(await handleEmail({ from: 'forwarding-noreply@google.com', ...stream(GOOGLE) }, env, doFetch)).toBe('sent');
    expect(await handleEmail({ from: 'x@evil.example', ...stream('Subject: hi\r\n\r\nhello') }, env, doFetch)).toBe('dropped');
    expect(posted).toHaveLength(3);
    expect(posted[0]).toMatchObject({ kind: 'slot', court: 'Court #8', hour: 19, minute: 30 });
    expect(posted[1]).toEqual({ kind: 'unreadable' });
    expect(posted[2]).toMatchObject({ kind: 'gmail_text', code: '123456789' });
    expect(mailParser.calls).toBe(0);
  });
  it('the email() entry point of the Worker does the same', async () => {
    const real = globalThis.fetch;
    let sent = 0;
    globalThis.fetch = (async () => (sent++, new Response('{}', { status: 200 }))) as unknown as typeof fetch;
    try {
      await worker.email({ from: 'juncaj93+caf_=waitlist=juncaj.net@gmail.com', ...stream(WAITLIST) }, { SITE_URL: SITE, CRON_SECRET: 'x' } as never);
    } finally {
      globalThis.fetch = real;
    }
    expect(sent).toBe(1);
    expect(mailParser.calls).toBe(0);
  });
  it('no file the Worker is built from imports the package', () => {
    for (const dir of ['worker', 'shared']) {
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
        expect(readFileSync(`${dir}/${f}`, 'utf8'), `${dir}/${f}`).not.toMatch(/(from|import\(|require\()\s*['"]postal-mime/);
      }
    }
  });
});
