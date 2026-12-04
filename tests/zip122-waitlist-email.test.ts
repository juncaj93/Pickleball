// Zip 122 (🎾122.waitlist email): a CourtReserve waitlist email, forwarded from Alex's Gmail to the clock Worker, becomes one Telegram.
// The email is the sample from sample/ (Wed, Dec 2nd / 7:30 PM / Court #8 - Pickleball). Nothing here sends a real message or touches the network:
// Telegram is a stand-in, the Worker's fetch is a stand-in, and the MIME parser is a stand-in except in the one block that needs the real package.
import { describe, expect, it } from 'vitest';
import { classifyMail, slotMessage, slotYear, UNREADABLE_MESSAGE, type MailFacts } from '../shared/waitlistEmail';
import { bodyOf, handleEmail, MAX_RAW_BYTES, readFirst, tellSite } from '../worker/waitlistMail';
import { readWaitlistMail, WAITLIST_READ_BYTES } from '../shared/lightWaitlist';
import worker from '../worker/cron';
import { BODY_CHARS, googleConfirmationMessage, LIGHT_READ_BYTES, readGoogleConfirmation, verifyGoogleConfirmation } from '../shared/googleConfirm';
import { localParts } from '../shared/time';
import { PIN, sentText, setupGroup, TestApp } from './harness';
import { readFileSync } from 'node:fs';

const SECRET = 'cron-secret-for-tests-0123456789abcdef';
const SITE = 'https://club.example';
const RESERVE = 'https://app.courtreserve.com/Online/Reservations/Bookings/13765?sId=19442&start=2026-12-02T19:30';
const REMOVE = 'https://app.courtreserve.com/Online/Waitlist/Remove/abc123token';
const PREFS = 'https://app.courtreserve.com/Online/Notifications/Preferences/zzz';
// Wed Nov 18, 2026, 12:29 PM Eastern: when the sample email arrived (the sample's date is the next-but-one Wednesday, Dec 2).
const NOV_18 = Date.parse('2026-11-18T17:29:00Z');
const DEC_2_NOON = Date.parse('2026-12-02T17:00:00Z');

/** The sample email's HTML, built like the screenshots: logo, "Spaces are Available", Details, Reserve Now, the note, Remove, the footer. */
const HTML = `<!DOCTYPE html><html><head><title>Waitlist</title><style>a{color:blue}</style></head><body>
<table><tr><td><img src="https://example.com/logo.png" alt="Northville Pickleball Club"></td></tr>
<tr><td><h1>Spaces are Available</h1><p>Reservation slots are currently available</p></td></tr>
<tr><td><h3>Details</h3><hr>
<p>Wed, Dec 2nd<br><u>7:30 PM</u><br>Court #8 - Pickleball</p>
<p><a href="${RESERVE.replace(/&/g, '&amp;')}" target="_blank">Reserve Now</a></p>
<p><b>NOTE:</b> This email doesn&rsquo;t guarantee your Reservation. Please complete click RESERVE NOW to confirm your booking.</p>
<p><a href="${REMOVE}">Remove from Waitlist</a></p></td></tr>
<tr><td style="background:#4a72b8"><h2>Northville Pickleball Club</h2><p>&copy; 2026 All Rights Reserved</p><a href="${PREFS}">Notification Preferences</a></td></tr></table></body></html>`;

const TEXT = `Spaces are Available
Reservation slots are currently available

Details
Wed, Dec 2nd
7:30 PM
Court #8 - Pickleball

Reserve Now: ${RESERVE}

NOTE: This email doesn't guarantee your Reservation. Please complete click RESERVE NOW to confirm your booking.

Remove from Waitlist: ${REMOVE}

Notification Preferences: ${PREFS}`;

const SUBJECT = 'Waitlist Notification - Reservation Slot Available!';

/** What Gmail's forward looks like to the Worker: the envelope sender is his Gmail with a +caf_ tag, and Gmail's X-Forwarded-For header. */
const mail = (over: Partial<MailFacts> = {}): MailFacts => ({
  envelopeFrom: 'juncaj93+caf_=waitlist=juncaj.net@gmail.com',
  fromAddress: 'noreply@courtreserve.com',
  forwardedHeaders: ['juncaj93@gmail.com waitlist@juncaj.net'],
  subject: SUBJECT,
  html: HTML,
  text: TEXT,
  dateMs: NOV_18,
  ...over,
});


describe('reading the waitlist email', () => {
  it('HTML: date, time, court and the Reserve Now link (the sample)', () => {
    const r = classifyMail(mail());
    expect(r).toEqual({
      kind: 'slot',
      slot: { weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: RESERVE, emailDateMs: NOV_18 },
    });
  });
  it('the Remove from Waitlist and Notification Preferences links are never in the result, even listed first', () => {
    const swapped = HTML.replace(/<p><a href="[^"]*" target="_blank">Reserve Now<\/a><\/p>/, '').replace('<h3>Details</h3>', `<h3>Details</h3><a href="${REMOVE}">Remove from Waitlist</a>`) + `<a href="${RESERVE.replace(/&/g, '&amp;')}">Reserve Now</a>`;
    for (const m of [mail(), mail({ html: swapped })]) {
      const json = JSON.stringify(classifyMail(m));
      expect(json).not.toContain('abc123token');
      expect(json).not.toContain('Preferences');
    }
    expect(JSON.stringify(classifyMail(mail({ html: swapped })))).toContain('13765');
  });
  it('plain-text fallback (no HTML part) gives the same slot', () => {
    expect(classifyMail(mail({ html: '' }))).toEqual(classifyMail(mail()));
    const noRemove = JSON.stringify(classifyMail(mail({ html: '' })));
    expect(noRemove).not.toContain('abc123token');
  });
  it('plain text with the address on the next line, or in angle brackets', () => {
    const next = TEXT.replace(`Reserve Now: ${RESERVE}`, `Reserve Now\n${RESERVE}`);
    const angle = TEXT.replace(`Reserve Now: ${RESERVE}`, `Reserve Now <${RESERVE}>`);
    for (const text of [next, angle]) expect(classifyMail(mail({ html: '', text }))).toMatchObject({ kind: 'slot', slot: { link: RESERVE } });
  });
  it('quoted-printable text that was already decoded by the parser reads the same (soft breaks gone, =3D back to =)', () => {
    const qp = HTML.replace(/https:\/\/app\.courtreserve\.com\/Online\/Reservations/, 'https://app.courtreserve.com/Online/Reservations');
    expect(classifyMail(mail({ html: qp }))).toMatchObject({ kind: 'slot', slot: { court: 'Court #8' } });
  });
  it('a different court, a morning time and a 12:00 PM', () => {
    const swap = (from: string, to: string) => mail({ html: HTML.replace(from, to), text: '' });
    expect(classifyMail(swap('Court #8 - Pickleball', 'Court #12 - Pickleball'))).toMatchObject({ slot: { court: 'Court #12' } });
    expect(classifyMail(swap('7:30 PM', '9:00 AM'))).toMatchObject({ slot: { hour: 9, minute: 0 } });
    expect(classifyMail(swap('7:30 PM', '12:00 PM'))).toMatchObject({ slot: { hour: 12 } });
    expect(classifyMail(swap('7:30 PM', '12:15 AM'))).toMatchObject({ slot: { hour: 0, minute: 15 } });
    expect(classifyMail(mail({ html: HTML.replace('Wed, Dec 2nd', 'Thu, Dec 3rd'), text: '' }))).toMatchObject({ slot: { weekday: 'Thu', day: 3 } });
  });
  it('wrong sender is dropped: no Gmail forward marks at all, another Gmail account, a look-alike', () => {
    expect(classifyMail(mail({ envelopeFrom: 'someone@evil.example', forwardedHeaders: [] }))).toBeNull();
    expect(classifyMail(mail({ envelopeFrom: 'other93@gmail.com', forwardedHeaders: ['other93@gmail.com waitlist@juncaj.net'] }))).toBeNull();
    expect(classifyMail(mail({ envelopeFrom: 'juncaj93@gmail.com.evil.example', forwardedHeaders: [] }))).toBeNull();
    expect(classifyMail(mail({ envelopeFrom: 'xjuncaj93@gmail.com', forwardedHeaders: [] }))).toBeNull();
  });
  it('his Gmail is accepted by the envelope sender alone or by the X-Forwarded-For header alone', () => {
    expect(classifyMail(mail({ forwardedHeaders: [] }))).toMatchObject({ kind: 'slot' });
    expect(classifyMail(mail({ envelopeFrom: 'bounces@somewhere.example' }))).toMatchObject({ kind: 'slot' });
  });
  it('wrong subject is dropped; a right subject on a body that is not the waitlist email is dropped', () => {
    expect(classifyMail(mail({ subject: 'Your receipt' }))).toBeNull();
    expect(classifyMail(mail({ subject: 'Fwd: lunch' }))).toBeNull();
    expect(classifyMail(mail({ html: '<p>Hello there</p>', text: 'Hello there, nothing to see' }))).toBeNull();
  });
  it('a waitlist email whose fields cannot be read is "unreadable"', () => {
    expect(classifyMail(mail({ html: HTML.replace('7:30 PM', 'evening'), text: '' }))).toEqual({ kind: 'unreadable' });
    expect(classifyMail(mail({ html: HTML.replace('Court #8 - Pickleball', 'TBD'), text: '' }))).toEqual({ kind: 'unreadable' });
    expect(classifyMail(mail({ html: HTML.replace('Wed, Dec 2nd', 'soon'), text: '' }))).toEqual({ kind: 'unreadable' });
  });
  it('a Reserve Now link that is not on CourtReserve (a tracking redirect, not https, a look-alike) is never passed on: the slot still goes, with no link', () => {
    for (const evil of ['https://evil.example/book', 'https://click.tracker.example/redirect?u=abc', 'https://courtreserve.com.evil.example/x', 'http://app.courtreserve.com/x', 'https://notcourtreserve.com/x', 'https://user:pw@app.courtreserve.com/x', 'javascript:alert(1)']) {
      const r = classifyMail(mail({ html: HTML.replace(RESERVE.replace(/&/g, '&amp;'), evil), text: '' }));
      expect(r).toEqual({ kind: 'slot', slot: { weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: null, emailDateMs: NOV_18 } });
      expect(JSON.stringify(r)).not.toContain('evil');
      expect(JSON.stringify(r)).not.toContain('tracker');
    }
    // No Reserve Now link at all: the same.
    const none = classifyMail(mail({ html: HTML.replace('Reserve Now</a>', 'Click here</a>').replace('RESERVE NOW', 'the button'), text: '' }));
    expect(none).toMatchObject({ kind: 'slot', slot: { court: 'Court #8', link: null } });
  });
  it('the court is only "Court #" and a number: a time range on the same line works, a footer "CourtReserve" line is never the court', () => {
    const range = HTML.replace('<u>7:30 PM</u><br>Court #8 - Pickleball', '<u>7:30 PM</u> - 9:30 PM Court #8 - Pickleball');
    expect(classifyMail(mail({ html: range, text: '' }))).toMatchObject({ kind: 'slot', slot: { hour: 19, minute: 30, court: 'Court #8' } });
    const noCourt = HTML.replace('Court #8 - Pickleball', 'Pickleball<br>CourtReserve Northville Pickleball Club');
    expect(classifyMail(mail({ html: noCourt, text: '' }))).toEqual({ kind: 'unreadable' });
  });
  it('a hostile huge or tag-flooded body is dropped at once, or read fast right under the limits', () => {
    const t0 = Date.now();
    // Over the limits: dropped before any reading.
    for (const bomb of ['<'.repeat(45_000), '<a>'.repeat(30_000), '<head '.repeat(15_000), '<!--'.repeat(20_000)]) {
      expect(classifyMail(mail({ html: bomb + HTML }))).toBeNull();
    }
    expect(classifyMail(mail({ html: HTML + ' '.repeat(100_001) }))).toBeNull();
    expect(Date.now() - t0).toBeLessThan(500);
    // Right under the tag limit, the worst shapes are still quick.
    const t1 = Date.now();
    for (const bomb of ['<'.repeat(1400), '<a>'.repeat(1400), '<head '.repeat(1400), '<!--'.repeat(1400)]) classifyMail(mail({ html: bomb + HTML, text: '' }));
    expect(Date.now() - t1).toBeLessThan(1500);
  });
  it('the year comes from the weekday: Wed Dec 2 is 2026; a date right after New Year can be last year', () => {
    const y = (slot: { weekday: string; month: number; day: number }, at: number) => slotYear(slot, at, 'America/Detroit', (ms, z) => localParts(ms, z).year);
    expect(y({ weekday: 'Wed', month: 12, day: 2 }, NOV_18)).toBe(2026);
    expect(y({ weekday: 'Wed', month: 12, day: 30 }, Date.parse('2026-12-28T15:00:00Z'))).toBe(2026);
    expect(y({ weekday: 'Sat', month: 1, day: 2 }, Date.parse('2026-12-28T15:00:00Z'))).toBe(2027);
    expect(y({ weekday: 'Thu', month: 12, day: 31 }, Date.parse('2027-01-01T15:00:00Z'))).toBe(2026);
    expect(y({ weekday: 'Mon', month: 12, day: 2 }, NOV_18)).toBeNull();
  });
  it('the words', () => {
    expect(slotMessage({ weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8' }, 'https://x.test/b')).toBe('Court opened: Wed Dec 2, 7:30 PM, Court #8. Book now: https://x.test/b');
    expect(slotMessage({ weekday: 'Thu', month: 1, day: 7, hour: 0, minute: 5, court: 'Court #1' }, 'L')).toBe('Court opened: Thu Jan 7, 12:05 AM, Court #1. Book now: L');
  });
});

// ---------- Google's forwarding confirmation (the light reader) ----------

const G_LINK = 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef';
const G_TEXT = `juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.\r\n\r\nTo allow juncaj93@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:\r\n\r\n${G_LINK}\r\n\r\nIf you click the link and it appears to be broken, please copy and paste it into a new browser window. If you aren't able to access the link, you can send the following confirmation code to juncaj93@gmail.com:\r\n\r\n987654321\r\n\r\nThanks for using Gmail!\r\n`;
const G_HTML = `<p>juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.</p><p><a href="${G_LINK}">${G_LINK}</a></p><p>confirmation code: 987654321</p>`;
const G_SUBJECT = '(#987654321) Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com';
const G_HEAD = (subject = G_SUBJECT) => ['From: Gmail Team <forwarding-noreply@google.com>', 'To: waitlist@juncaj.net', `Subject: ${subject}`, 'MIME-Version: 1.0'];
/** A fake copy of the email: plain and HTML parts, quoted-printable. */
const gAlternative = (text = G_TEXT, html = G_HTML, subject = G_SUBJECT) =>
  [...G_HEAD(subject), 'Content-Type: multipart/alternative; boundary="G1"', '', '--G1', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '', qp(text), '--G1', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '', qp(html), '--G1--', ''].join('\r\n');
const bytesOf = (raw: string) => new TextEncoder().encode(raw);
const GOOGLE_POST = { kind: 'gmail_text', subject: G_SUBJECT, body: 'Hello', code: null };

describe("Google's forwarding confirmation: the light reader", () => {
  it('the subject, the first 600 characters of the text, and the code from "(#...)" on its own first line', () => {
    const r = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative()))!;
    expect(r.subject).toBe(G_SUBJECT);
    expect(r.code).toBe('987654321');
    expect(r.body.startsWith('juncaj93@gmail.com has requested to automatically forward mail')).toBe(true);
    expect(r.body).toContain(G_LINK);
    expect(r.body.length).toBeLessThanOrEqual(BODY_CHARS);
    const text = googleConfirmationMessage(r);
    expect(text.split('\n')[0]).toBe('Gmail forwarding code: 987654321');
    expect(text.split('\n')[1]).toBe(G_SUBJECT);
  });
  it('no number in the subject: no code line, the subject comes first', () => {
    const r = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative(G_TEXT, G_HTML, 'Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com')))!;
    expect(r.code).toBeNull();
    expect(googleConfirmationMessage(r).startsWith('Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com\n')).toBe(true);
    expect(googleConfirmationMessage(r)).not.toContain('Gmail forwarding code');
  });
  it('cut at 600 characters of text, never more, even from a long body', () => {
    const long = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative(`juncaj93@gmail.com ${'word '.repeat(2000)}`)))!;
    expect(long.body).toHaveLength(BODY_CHARS);
    const emoji = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative(`juncaj93@gmail.com ${'x'.repeat(BODY_CHARS - 20)}${'😀'.repeat(30)}`)))!;
    expect(emoji.body).not.toMatch(/[\ud800-\udbff]$/);
  });
  it('no text part: the HTML with its tags stripped; base64 and a bounce-style envelope sender work too', () => {
    const raw = [...G_HEAD(), 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(G_HTML), ''].join('\r\n');
    const r = readGoogleConfirmation('3abc-xyz@gaia.bounces.google.com', bytesOf(raw))!;
    expect(r.body).not.toContain('<');
    expect(r.body).toContain('has requested to automatically forward mail');
    expect(r.body).toContain(G_LINK);
  });
  it('an encoded subject (base64 words) is decoded', () => {
    const word = `=?UTF-8?B?${Buffer.from(G_SUBJECT).toString('base64')}?=`;
    expect(readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative(G_TEXT, G_HTML, word)))!.subject).toBe(G_SUBJECT);
  });
  it('reads at most the first 30 KB: a huge message is not read past that, and still works', () => {
    const padded = gAlternative(`juncaj93@gmail.com has requested to forward.\r\n\r\n${G_LINK}\r\n`, G_HTML) + 'x'.repeat(5_000_000);
    const t0 = Date.now();
    const r = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(padded))!;
    expect(Date.now() - t0).toBeLessThan(200);
    expect(r.code).toBe('987654321');
    // Text that only starts after 30 KB is never seen.
    const late = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative(`${'a '.repeat(LIGHT_READ_BYTES)}juncaj93@gmail.com`)));
    expect(late!.body).not.toContain('juncaj93');
    expect(late!.body.length).toBeLessThanOrEqual(BODY_CHARS);
  });
  it('only Google\'s forwarding confirmation about his own account: everything else goes on to the normal reading', () => {
    const g = 'forwarding-noreply@google.com';
    expect(readGoogleConfirmation('spam@evil.example', bytesOf(gAlternative().replace('forwarding-noreply@google.com', 'x@evil.example')))).toBeNull();
    expect(readGoogleConfirmation(g, bytesOf(gAlternative(G_TEXT, G_HTML, 'Security alert')))).toBeNull();
    const other = gAlternative(G_TEXT.replace(/juncaj93@gmail.com/g, 'ajuncaj93@gmail.com'), G_HTML.replace(/juncaj93@gmail.com/g, 'ajuncaj93@gmail.com'), G_SUBJECT.replace('juncaj93', 'ajuncaj93'));
    expect(readGoogleConfirmation(g, bytesOf(other))).toBeNull();
    // A waitlist email never reads as one.
    expect(readGoogleConfirmation('juncaj93+caf_=waitlist=juncaj.net@gmail.com', bytesOf(alternative(qp, 'quoted-printable')))).toBeNull();
    expect(readGoogleConfirmation(g, bytesOf('\u0000\u0001 garbage'))).toBeNull();
  });
  it('the Worker posts only subject, body and code', async () => {
    const site = fakeSite();
    const bytes = bytesOf(gAlternative());
    const message = { from: '3abc-xyz@gaia.bounces.google.com', raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength };
    expect(await handleEmail(message, { SITE_URL: SITE, CRON_SECRET: SECRET }, site.doFetch)).toBe('sent');
    expect(site.calls).toHaveLength(1);
    const sent = JSON.parse(site.calls[0].body);
    expect(Object.keys(sent).sort()).toEqual(['body', 'code', 'kind', 'subject']);
    expect(sent).toMatchObject({ kind: 'gmail_text', subject: G_SUBJECT, code: '987654321' });
    expect(sent.body.length).toBeLessThanOrEqual(BODY_CHARS);
    expect(site.calls[0].headers.get('X-Cron-Secret')).toBe(SECRET);
  });
  it('the site accepts only well-formed facts: no subject, or an odd code, is refused', () => {
    expect(verifyGoogleConfirmation({ kind: 'gmail_text', subject: 'S', body: 'b', code: null })).toEqual({ subject: 'S', body: 'b', code: null });
    expect(verifyGoogleConfirmation({ kind: 'gmail_text', subject: '', body: 'b', code: null })).toBeNull();
    expect(verifyGoogleConfirmation({ kind: 'gmail_text', subject: 'S', body: 'b', code: 'abc' })).toBeNull();
    expect(verifyGoogleConfirmation({ kind: 'gmail_text', subject: 'S', body: 'x'.repeat(5000), code: '12345' })!.body).toHaveLength(BODY_CHARS);
  });
});

// ---------- the site's side ----------

async function world(opts: { telegram?: (n: number) => Response; connected?: boolean } = {}) {
  const app = new TestApp();
  app.now = NOV_18;
  const messages: { text: string; entities?: { type: string; offset: number; length: number; url: string }[]; reply_markup?: unknown }[] = [];
  let calls = 0;
  app.env = {
    ...app.env,
    SITE_URL: SITE,
    CRON_SECRET: SECRET,
    ...(opts.connected === false ? {} : { TELEGRAM_BOT_TOKEN: '123456:FAKE-test-token-never-real', TELEGRAM_CHAT_ID: '9988776655' }),
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      calls++;
      const res = opts.telegram?.(calls);
      if (res) return res;
      messages.push(JSON.parse(String(init.body)));
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch,
  };
  const g = await setupGroup(app);
  const post = async (body: unknown, secret: string | null = SECRET) => {
    const r = await g.organizer.call('POST', '/api/cron/waitlist-email', body, secret === null ? {} : { 'X-Cron-Secret': secret });
    await app.settle();
    return r;
  };
  const slot = (over: Record<string, unknown> = {}) => ({ kind: 'slot', weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: RESERVE, emailDateMs: NOV_18, ...over });
  return { app, g, messages, post, slot };
}

describe('the site endpoint /api/cron/waitlist-email', () => {
  it('wrong or missing secret: 401 and nothing else, no Telegram, nothing stored', async () => {
    const w = await world();
    const rows = async () => (await w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task LIKE 'waitlist%'").first<{ n: number }>())!.n;
    for (const secret of [null, '', 'wrong', SECRET.slice(0, -1), SECRET + 'x']) {
      const r = await w.post(w.slot(), secret);
      expect(r.status).toBe(401);
      expect(JSON.stringify(r.data)).not.toContain('courtreserve');
    }
    expect(w.messages).toHaveLength(0);
    expect(await rows()).toBe(0);
  });
  it('a slot sends one Telegram in the words asked for, "Book now" as the tappable link', async () => {
    const w = await world();
    const r = await w.post(w.slot());
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    const m = w.messages[0];
    expect(m.text).toBe('Court opened: Wed Dec 2, 7:30 PM, Court #8. Book now');
    expect(m.entities).toEqual([{ type: 'text_link', offset: m.text.indexOf('Book now'), length: 'Book now'.length, url: RESERVE }]);
    expect(sentText(m)).toBe(`Court opened: Wed Dec 2, 7:30 PM, Court #8. Book now: ${RESERVE}`);
    // Nothing from the email's other links.
    expect(JSON.stringify(m)).not.toContain('abc123token');
    expect(JSON.stringify(m)).not.toContain('Preferences');
  });
  it('a Reserve Now link off CourtReserve (a redirect) is never sent: the Telegram has the date, time and court, and the site\'s own booking link', async () => {
    const { COURTRESERVE_BOOKING_URL } = await import('../shared/settings');
    for (const link of ['https://click.tracker.example/redirect?u=abc', 'https://courtreserve.com.evil.example/x', 'http://app.courtreserve.com/x', null, undefined]) {
      const w = await world();
      const r = await w.post(w.slot({ link }));
      expect(r.data).toEqual({ ok: true, sent: true });
      const m = w.messages[0];
      expect(m.text).toBe('Court opened: Wed Dec 2, 7:30 PM, Court #8. Book now');
      expect(m.entities).toEqual([{ type: 'text_link', offset: m.text.indexOf('Book now'), length: 'Book now'.length, url: COURTRESERVE_BOOKING_URL }]);
      expect(JSON.stringify(m)).not.toContain('tracker');
      expect(JSON.stringify(m)).not.toContain('evil');
      const kept = JSON.stringify((await w.app.db.prepare('SELECT * FROM task_log').all()).results);
      expect(kept).not.toContain('tracker');
      expect(kept).not.toContain('evil');
    }
  });
  it('only a hash, the plain date, time and court are kept: never the link', async () => {
    const w = await world();
    await w.post(w.slot());
    const rows = (await w.app.db.prepare("SELECT * FROM task_log WHERE task LIKE 'waitlist%'").all<Record<string, unknown>>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0].session_id).toBeNull();
    expect(rows[0].kind).toBe('mark');
    expect(String(rows[0].task)).toMatch(/^waitlist_slot:[0-9a-f]{24}$/);
    expect(rows[0].detail).toBe('2026-12-02 19:30 court #8');
    expect(JSON.stringify(rows)).not.toContain('courtreserve');
    const all = JSON.stringify((await w.app.db.prepare('SELECT * FROM task_log').all()).results);
    expect(all).not.toContain('13765');
  });
  it('the same slot twice within 6 hours sends once; 6 hours later (still ahead) it goes again; another court is its own slot', async () => {
    const w = await world();
    await w.post(w.slot());
    const second = await w.post(w.slot());
    expect(second.data).toEqual({ ok: true, sent: false, skipped: 'duplicate' });
    w.app.advance(5 * 3600_000 + 59 * 60_000);
    expect((await w.post(w.slot())).data).toMatchObject({ sent: false, skipped: 'duplicate' });
    expect((await w.post(w.slot({ court: 'Court #9' }))).data).toMatchObject({ sent: true });
    expect((await w.post(w.slot({ hour: 20 }))).data).toMatchObject({ sent: true });
    w.app.advance(2 * 60_000);
    expect((await w.post(w.slot())).data).toMatchObject({ sent: true });
    expect(w.messages).toHaveLength(4);
  });
  it('two at the same moment still send once', async () => {
    const w = await world();
    const both = await Promise.all([w.post(w.slot()), w.post(w.slot())]);
    expect(both.filter((r) => r.data.sent === true)).toHaveLength(1);
    expect(w.messages).toHaveLength(1);
  });
  it('a slot that has already started sends nothing, and keeps nothing', async () => {
    const w = await world();
    w.app.now = DEC_2_NOON + 8 * 3600_000; // 8 PM Eastern, after the 7:30 slot
    const r = await w.post(w.slot({ emailDateMs: DEC_2_NOON }));
    expect(r.data).toEqual({ ok: true, sent: false, skipped: 'past' });
    expect(w.messages).toHaveLength(0);
    expect((await w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task LIKE 'waitlist%'").first<{ n: number }>())!.n).toBe(0);
    // A slot an hour from now is fine.
    w.app.now = DEC_2_NOON + 6.5 * 3600_000; // 6:30 PM Eastern
    expect((await w.post(w.slot({ emailDateMs: DEC_2_NOON }))).data).toMatchObject({ sent: true });
  });
  it('a date no year fits (Monday Dec 2) is told as unreadable, never silence', async () => {
    const w = await world();
    expect((await w.post(w.slot({ weekday: 'Mon' }))).data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    expect(w.messages[0].text).toBe(UNREADABLE_MESSAGE);
  });
  it('an email date far from now (a wrong clock) is ignored: today picks the year', async () => {
    const w = await world();
    expect((await w.post(w.slot({ emailDateMs: Date.parse('2024-03-01T12:00:00Z') }))).data).toEqual({ ok: true, sent: true });
    expect(w.messages[0].text).toContain('Court opened: Wed Dec 2, 7:30 PM');
    const w2 = await world();
    expect((await w2.post(w2.slot({ emailDateMs: null }))).data).toEqual({ ok: true, sent: true });
  });
  it('unreadable: one short Telegram, no link; a second within the hour is not sent', async () => {
    const w = await world();
    expect((await w.post({ kind: 'unreadable' })).data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    expect(w.messages[0].text).toBe(UNREADABLE_MESSAGE);
    expect(w.messages[0].entities).toBeUndefined();
    expect((await w.post({ kind: 'unreadable' })).data).toMatchObject({ sent: false, skipped: 'duplicate' });
    w.app.advance(61 * 60_000);
    expect((await w.post({ kind: 'unreadable' })).data).toMatchObject({ sent: true });
  });
  it('a Google forwarding confirmation: one Telegram with the code line, the subject and the text; every https link tappable; nothing kept', async () => {
    const w = await world();
    const c = readGoogleConfirmation('forwarding-noreply@google.com', bytesOf(gAlternative()))!;
    const body = { kind: 'gmail_text', subject: c.subject, body: c.body, code: c.code };
    expect((await w.post(body)).data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    const m = w.messages[0];
    expect(m.text.split('\n')[0]).toBe('Gmail forwarding code: 987654321');
    expect(m.text).toContain(G_SUBJECT);
    expect(m.text).toContain(G_LINK);
    expect(m.entities).toEqual([{ type: 'url', offset: m.text.indexOf(G_LINK), length: G_LINK.length }]);
    // Nothing from the email is kept anywhere.
    const all = JSON.stringify((await w.app.db.prepare('SELECT * FROM task_log').all()).results) + JSON.stringify((await w.app.db.prepare('SELECT * FROM rate_events').all()).results);
    for (const s of ['987654321', 'mail-settings', 'has requested']) expect(all).not.toContain(s);
    // A wrong or missing secret is a 401 and nothing is sent.
    expect((await w.post(body, 'wrong')).status).toBe(401);
    expect(w.messages).toHaveLength(1);
  });
  it('a Google confirmation without a number or a link is just the subject and text, plain', async () => {
    const w = await world();
    expect((await w.post({ kind: 'gmail_text', subject: 'Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', body: 'Please confirm.', code: null })).data).toEqual({ ok: true, sent: true });
    expect(w.messages[0].text).toBe('Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com\n\nPlease confirm.');
    expect(w.messages[0].entities).toBeUndefined();
  });
  it('Google confirmations obey the same caps: this endpoint stops after its hourly places', async () => {
    const w = await world();
    for (let i = 0; i < 10; i++) expect((await w.post(GOOGLE_POST)).data).toEqual({ ok: true, sent: true });
    expect((await w.post(GOOGLE_POST)).data).toMatchObject({ sent: false, skipped: 'limit' });
  });
  it('the main "Telegram alerts to me" switch off: nothing is sent, for every kind, and nothing is kept', async () => {
    const w = await world();
    expect((await w.g.organizer.call('PUT', '/api/admin/alerts', { enabled: false })).status).toBe(200);
    for (const body of [w.slot(), { kind: 'unreadable' }, GOOGLE_POST]) {
      expect((await w.post(body)).data).toEqual({ ok: true, sent: false, skipped: 'alerts_off' });
    }
    expect(w.messages).toHaveLength(0);
    expect((await w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task LIKE 'waitlist%'").first<{ n: number }>())!.n).toBe(0);
    // Back on: the same slot goes (it was never marked as sent).
    await w.g.organizer.call('PUT', '/api/admin/alerts', { enabled: true });
    expect((await w.post(w.slot())).data).toMatchObject({ sent: true });
  });
  it('not connected, the demo and Pretend send nothing', async () => {
    const off = await world({ connected: false });
    expect((await off.post(off.slot())).data).toEqual({ ok: true, sent: false, skipped: 'not_connected' });
    const demo = await world();
    demo.app.env.SANDBOX = true;
    expect((await demo.post(demo.slot())).data).toEqual({ ok: true, sent: false, skipped: 'demo' });
    expect(demo.messages).toHaveLength(0);
    // Pretend (a look-only copy of the database): the wrapper is what isPretend() sees.
    const { readOnly } = await import('../server/pretend');
    const pre = await world();
    pre.app.env = { ...pre.app.env, DB: readOnly(pre.app.env.DB) };
    expect((await pre.g.organizer.call('POST', '/api/cron/waitlist-email', pre.slot(), { 'X-Cron-Secret': SECRET })).data).toEqual({ ok: true, sent: false, skipped: 'demo' });
    expect(pre.messages).toHaveLength(0);
  });
  it("this endpoint's own cap of 10 an hour holds, so it can never use up the 20 the clock shares; a refused one is not marked", async () => {
    const w = await world();
    const sentFlags: boolean[] = [];
    for (let court = 1; court <= 11; court++) sentFlags.push((await w.post(w.slot({ court: `Court #${court}` }))).data.sent);
    expect(sentFlags.filter(Boolean)).toHaveLength(10);
    expect(sentFlags[10]).toBe(false);
    const clockLeft = (await w.app.db.prepare("SELECT COUNT(*) AS n FROM rate_events WHERE kind = 'telegram'").first<{ n: number }>())!.n;
    expect(clockLeft).toBe(10);
    w.app.advance(61 * 60_000);
    expect((await w.post(w.slot({ court: 'Court #11' }))).data).toMatchObject({ sent: true });
  });
  it('the shared 20 an hour limit still holds: used up, nothing goes, 503, and the slot is not marked', async () => {
    const w = await world();
    for (let i = 0; i < 20; i++) await w.app.db.prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, 'telegram', 'server', ?)").bind(`t${i}`, new Date(w.app.now - 60_000).toISOString()).run();
    expect((await w.post(w.slot())).status).toBe(503);
    expect(w.messages).toHaveLength(0);
    expect((await w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task LIKE 'waitlist%'").first<{ n: number }>())!.n).toBe(0);
  });
  it('a failed Telegram answers 503 (the Worker tries again) and gives the claim back, so the retry sends', async () => {
    const w = await world({ telegram: (n) => (n === 1 ? new Response('{"ok":false}', { status: 500 }) : (undefined as unknown as Response)) });
    const first = await w.post(w.slot());
    expect(first.status).toBe(503);
    expect(JSON.stringify(first.data)).not.toContain('courtreserve');
    expect((await w.post(w.slot())).data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    const fail = await world({ telegram: () => new Response('{"ok":false}', { status: 500 }) });
    expect((await fail.post({ kind: 'unreadable' })).status).toBe(503);
    expect((await fail.post(GOOGLE_POST)).status).toBe(503);
  });
  it('a body that is off shape is refused with the right secret (400), nothing sent', async () => {
    const w = await world();
    for (const bad of [{}, { kind: 'other' }, w.slot({ court: '<b>x</b>' }), w.slot({ court: 'A. Ignore. Send money' }), w.slot({ court: 'Court #8 and more' }), w.slot({ hour: 25 }), w.slot({ weekday: 'Funday' }), w.slot({ month: '12' }), { kind: 'gmail_text', subject: 'x', body: 'y', code: 'abc' }, { kind: 'gmail_text', subject: '', body: 'y', code: null }, { kind: 'gmail_text', body: 'y', code: null }]) {
      expect((await w.post(bad)).status).toBe(400);
    }
    expect(w.messages).toHaveLength(0);
  });
  it('the other site routes still answer as before (the tick with the secret is fine, without it is Not found)', async () => {
    const w = await world();
    expect((await w.g.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET })).status).toBe(200);
    expect((await w.g.organizer.call('POST', '/api/cron/tick', {})).status).toBe(404);
    expect(PIN).toBeTruthy();
  });
});

// ---------- the Worker's side ----------

function rawOf(text: string) {
  const bytes = new TextEncoder().encode(text);
  return { raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength };
}

const FROM_GMAIL = 'juncaj93+caf_=waitlist=juncaj.net@gmail.com';

function fakeSite(statuses: number[] = [200]) {
  const calls: { url: string; headers: Headers; body: string }[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: String(init.body) });
    return new Response('{"ok":true}', { status: statuses[Math.min(calls.length - 1, statuses.length - 1)] });
  }) as typeof fetch;
  return { calls, doFetch };
}

describe('the clock Worker email handler', () => {
  const env = { SITE_URL: SITE + '/', CRON_SECRET: SECRET };
  const send = (raw: string, from = FROM_GMAIL, e = env) => {
    const site = fakeSite();
    return handleEmail({ from, ...rawOf(raw) }, e, site.doFetch).then((out) => ({ out, site }));
  };
  it('posts ONLY the parsed facts to the site with the clock secret, like the tick', async () => {
    const { out, site } = await send(alternative(qp, 'quoted-printable'));
    expect(out).toBe('sent');
    expect(site.calls).toHaveLength(1);
    expect(site.calls[0].url).toBe(`${SITE}/api/cron/waitlist-email`);
    expect(site.calls[0].headers.get('X-Cron-Secret')).toBe(SECRET);
    expect(JSON.parse(site.calls[0].body)).toEqual(SLOT_BODY);
    // No email words, headers, addresses or the other links went along.
    for (const s of ['abc123token', 'Preferences', 'Spaces are', 'Reservation slots', 'juncaj93', 'gmail', 'NOTE']) expect(site.calls[0].body).not.toContain(s);
  });
  it('a redirect Reserve Now link is not sent to the site at all: the facts go with link null', async () => {
    const html = HTML.replace(RESERVE.replace(/&/g, '&amp;'), 'https://click.tracker.example/r?u=abc');
    const { site } = await send(altWith(html, null));
    expect(JSON.parse(site.calls[0].body)).toEqual({ ...SLOT_BODY, link: null });
    expect(site.calls[0].body).not.toContain('tracker');
  });
  it('drops everything else without calling the site: wrong sender, wrong subject, too big, garbage, no site settings', async () => {
    const fwd = alternative(qp, 'quoted-printable');
    const noMarks = fwd.replace(/X-Forwarded-For:[^\r]*\r\n/, '');
    const calls: number[] = [];
    for (const [raw, from] of [
      [noMarks, 'spam@evil.example'],
      [fwd.replace(`Subject: ${SUBJECT}`, 'Subject: Lunch?'), FROM_GMAIL],
      ['\u0000\u0001 not a mail at all', FROM_GMAIL],
      ['', FROM_GMAIL],
    ]) {
      const { out, site } = await send(raw, from);
      expect(out).toBe('dropped');
      calls.push(site.calls.length);
    }
    const site = fakeSite();
    const big = rawOf(fwd);
    expect(await handleEmail({ from: FROM_GMAIL, raw: big.raw, rawSize: MAX_RAW_BYTES + 1 }, env, site.doFetch)).toBe('dropped');
    expect(await handleEmail({ from: FROM_GMAIL, ...rawOf(fwd) }, { SITE_URL: '', CRON_SECRET: SECRET }, site.doFetch)).toBe('dropped');
    expect(calls.concat(site.calls.length)).toEqual([0, 0, 0, 0, 0]);
  });
  it('an unreadable waitlist email is told as "unreadable" with nothing from it', async () => {
    const { site } = await send(altWith(HTML.replace('7:30 PM', 'later'), null));
    expect(site.calls[0].body).toBe('{"kind":"unreadable"}');
  });
  it('up to 3 tries, seconds apart, when the site does not answer, errors or could not send; none for a 401', async () => {
    const parsed = classifyMail(mail())!;
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const flaky = fakeSite([503, 200]);
    expect(await tellSite(env, parsed, flaky.doFetch, wait)).toBe(200);
    expect(flaky.calls).toHaveLength(2);
    expect(waits).toEqual([2000]);
    waits.length = 0;
    const down = fakeSite([500, 502, 503]);
    expect(await tellSite(env, parsed, down.doFetch, wait)).toBe(503);
    expect(down.calls).toHaveLength(3);
    expect(waits).toEqual([2000, 5000]);
    const nope = fakeSite([401]);
    expect(await tellSite(env, parsed, nope.doFetch, wait)).toBe(401);
    expect(nope.calls).toHaveLength(1);
    const thrown = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
    expect(await tellSite(env, parsed, thrown, wait)).toBe(0);
  });
  it('the email date and the forward header come from the headers (every X-Forwarded-For, the date as written)', () => {
    const raw = alternative(qp, 'quoted-printable').replace('X-Forwarded-For:', 'X-Forwarded-For: someone@else.example x\r\nX-Forwarded-For:');
    const r = readWaitlistMail('bounce@elsewhere.example', new TextEncoder().encode(raw));
    expect(r).toMatchObject({ kind: 'slot', slot: { emailDateMs: NOV_18, court: 'Court #8' } });
    expect(bodyOf({ kind: 'unreadable' })).toEqual({ kind: 'unreadable' });
  });
  it('the Worker still has its tick: the same single 5-minute cron, the scheduled() handler, and now an email() handler', () => {
    const toml = readFileSync('worker/wrangler.toml', 'utf8');
    expect(toml).toContain('crons = ["*/5 * * * *"]');
    expect(typeof worker.scheduled).toBe('function');
    expect(typeof worker.email).toBe('function');
    expect(typeof worker.fetch).toBe('function');
  });
});

// ---------- the light reader on raw forwarded messages built from the sample email ----------

/** Quoted-printable like a mail server writes it: =XX for non-ASCII and "=", lines cut at 76 with a soft break ("=" at the end). */
function qp(text: string): string {
  const bytes = new TextEncoder().encode(text.replace(/\r?\n/g, '\r\n'));
  let out = '';
  let line = '';
  const flush = (hard: boolean) => {
    out += line + (hard ? '\r\n' : '=\r\n');
    line = '';
  };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13 && bytes[i + 1] === 10) {
      flush(true);
      i++;
      continue;
    }
    const piece = (b >= 33 && b <= 126 && b !== 61) || b === 32 ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`;
    if (line.length + piece.length > 75) flush(false);
    line += piece;
  }
  return out + line;
}

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');

/** The headers Gmail's forward carries: his Gmail as the forwarder, the original sender and date kept. */
const FORWARD_HEADERS = [
  'Delivered-To: waitlist@juncaj.net',
  'X-Forwarded-For: juncaj93@gmail.com waitlist@juncaj.net',
  'From: The Northville Pickleball Club <noreply@courtreserve.com>',
  'To: juncaj93@gmail.com',
  'Reply-To: hello@northvillepickleball.net',
  `Subject: ${SUBJECT}`,
  'Date: Wed, 18 Nov 2026 12:29:00 -0500',
  'Message-ID: <abc@courtreserve.test>',
  'MIME-Version: 1.0',
].join('\r\n');

/** The forwarded message: Gmail's headers, then a multipart/alternative with the given HTML and plain parts (null leaves one out). */
const altWith = (html: string | null, text: string | null, enc: (s: string) => string = qp, label = 'quoted-printable') =>
  `${FORWARD_HEADERS}\r\nContent-Type: multipart/alternative; boundary="BOUND1"\r\n\r\n` +
  (text === null ? '' : `--BOUND1\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: ${label}\r\n\r\n${enc(text)}\r\n`) +
  (html === null ? '' : `--BOUND1\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: ${label}\r\n\r\n${enc(html)}\r\n`) +
  '--BOUND1--\r\n';
const alternative = (enc: (s: string) => string, label: string) => altWith(HTML, TEXT, enc, label);

const mixed = (inner: string) => {
  const [headers, ...body] = inner.split('\r\n\r\n');
  const kept = headers.split('\r\n').filter((h) => !/^Content-Type/i.test(h));
  const ct = /Content-Type:[^\r]*/i.exec(headers)![0];
  return `${kept.join('\r\n')}\r\nContent-Type: multipart/mixed; boundary="OUTER"\r\n\r\n--OUTER\r\n${ct}\r\n\r\n${body.join('\r\n\r\n')}\r\n--OUTER\r\nContent-Type: text/plain\r\n\r\nsent from a phone\r\n--OUTER--\r\n`;
};

async function through(raw: string, from = FROM_GMAIL) {
  const site = fakeSite();
  const out = await handleEmail({ from, ...rawOf(raw) }, { SITE_URL: SITE, CRON_SECRET: SECRET }, site.doFetch);
  return { out, calls: site.calls };
}

const SLOT_BODY = { kind: 'slot', weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: RESERVE, emailDateMs: NOV_18 };

describe('the light waitlist reader on raw messages', () => {
  it('multipart/alternative, quoted-printable (soft line breaks, =3D in the link, curly apostrophes)', async () => {
    const raw = alternative(qp, 'quoted-printable');
    // The fixture really is quoted-printable: the link carries "=3D"-style escapes and soft breaks.
    expect(raw).toContain('=3D');
    expect(raw).toMatch(/=\r\n/);
    const r = await through(raw);
    expect(r.out).toBe('sent');
    expect(JSON.parse(r.calls[0].body)).toEqual(SLOT_BODY);
    expect(r.calls[0].body).not.toContain('abc123token');
  });
  it('multipart/alternative, base64', async () => {
    const r = await through(alternative(b64, 'base64'));
    expect(JSON.parse(r.calls[0].body)).toEqual(SLOT_BODY);
  });
  it('multipart/mixed wrapping the alternative (a phone note attached), quoted-printable', async () => {
    const r = await through(mixed(alternative(qp, 'quoted-printable')));
    expect(JSON.parse(r.calls[0].body)).toEqual(SLOT_BODY);
  });
  it('HTML only (no plain part), quoted-printable', async () => {
    const raw = `${FORWARD_HEADERS}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qp(HTML)}\r\n`;
    expect(JSON.parse((await through(raw)).calls[0].body)).toEqual(SLOT_BODY);
  });
  it('plain text only (the fallback), 7bit', async () => {
    const raw = `${FORWARD_HEADERS}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${TEXT.replace(/\n/g, '\r\n')}\r\n`;
    expect(JSON.parse((await through(raw)).calls[0].body)).toEqual(SLOT_BODY);
  });
  it('the sender check works on real headers: the X-Forwarded-For header alone, the envelope alone, and neither (dropped)', async () => {
    const raw = alternative(qp, 'quoted-printable');
    expect((await through(raw, 'bounce@elsewhere.example')).out).toBe('sent');
    const noHeader = raw.replace(/X-Forwarded-For:[^\r]*\r\n/, '');
    expect((await through(noHeader, FROM_GMAIL)).out).toBe('sent');
    const neither = await through(noHeader, 'bounce@elsewhere.example');
    expect(neither.out).toBe('dropped');
    expect(neither.calls).toHaveLength(0);
  });
  it('a wrong subject, or no waitlist words, is dropped here too', async () => {
    expect((await through(alternative(qp, 'quoted-printable').replace(`Subject: ${SUBJECT}`, 'Subject: Weekly newsletter'))).calls).toHaveLength(0);
  });
  it('an unreadable waitlist email is told as unreadable', async () => {
    const r = await through(alternative((s) => qp(s.replace('7:30 PM', 'later')), 'quoted-printable'));
    expect(r.calls[0].body).toBe('{"kind":"unreadable"}');
  });
  it('garbage bytes are dropped, not thrown', async () => {
    const r = await through('\u0000\u0001 not a mail at all');
    expect(r.out).toBe('dropped');
    expect(r.calls).toHaveLength(0);
  });
  it('the light reader and the full mail parser (postal-mime) agree on every fixture shape', async () => {
    const { default: PostalMime } = await import('postal-mime');
    const shapes = [alternative(qp, 'quoted-printable'), alternative(b64, 'base64'), mixed(alternative(qp, 'quoted-printable')), `${FORWARD_HEADERS}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qp(HTML)}\r\n`, `${FORWARD_HEADERS}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${TEXT.replace(/\n/g, '\r\n')}\r\n`];
    for (const raw of shapes) {
      const bytes = new TextEncoder().encode(raw);
      const mime = (await PostalMime.parse(bytes)) as unknown as { subject?: string; date?: string; html?: string; text?: string; headers: { key: string; value: string }[] };
      const full = classifyMail({ envelopeFrom: FROM_GMAIL, fromAddress: '', forwardedHeaders: mime.headers.filter((h) => h.key.toLowerCase() === 'x-forwarded-for').map((h) => h.value), subject: mime.subject ?? '', html: mime.html ?? '', text: mime.text ?? '', dateMs: Date.parse(mime.date ?? '') });
      expect(readWaitlistMail(FROM_GMAIL, bytes)).toEqual(full);
      expect(full).toMatchObject({ kind: 'slot' });
    }
  });
  it('reads at most the first 40 KB: a 200 KB message is read only that far (the rest of the stream is never pulled) and still gives the slot', async () => {
    const big = altWith(`${HTML}<!-- ${'filler '.repeat(30_000)} -->`, TEXT);
    expect(big.length).toBeGreaterThan(200_000);
    const bytes = new TextEncoder().encode(big);
    let pulled = 0;
    let at = 0;
    const raw = new ReadableStream<Uint8Array>({
      pull(c) {
        if (at >= bytes.length) return c.close();
        const chunk = bytes.subarray(at, at + 16_384);
        at += chunk.length;
        pulled += chunk.length;
        c.enqueue(chunk);
      },
    });
    const site = fakeSite();
    expect(await handleEmail({ from: FROM_GMAIL, raw, rawSize: bytes.byteLength }, { SITE_URL: SITE, CRON_SECRET: SECRET }, site.doFetch)).toBe('sent');
    expect(JSON.parse(site.calls[0].body)).toEqual(SLOT_BODY);
    expect(pulled).toBeLessThanOrEqual(WAITLIST_READ_BYTES + 16_384 + 16_384);
    expect(pulled).toBeLessThan(bytes.length / 3);
  });
  it('an HTML part that only starts after 40 KB is never seen: the "could not read it" Telegram goes, not silence', async () => {
    const lateHtml = `${FORWARD_HEADERS}\r\nContent-Type: multipart/alternative; boundary="BOUND1"\r\n\r\n--BOUND1\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${'nothing to see here\r\n'.repeat(3000)}\r\n--BOUND1\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qp(HTML)}\r\n--BOUND1--\r\n`;
    expect(lateHtml.indexOf('<html')).toBeGreaterThan(WAITLIST_READ_BYTES);
    const r = await through(lateHtml);
    expect(r.out).toBe('sent');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].body).toBe('{"kind":"unreadable"}');
  });
  it('the slot is early and the Reserve Now link is after 40 KB: the slot goes with link null (the site uses its own booking link)', async () => {
    const html = HTML.replace('<p><a href=', `<p>${'x '.repeat(25_000)}</p><p><a href=`);
    const r = await through(altWith(html, null));
    expect(JSON.parse(r.calls[0].body)).toEqual({ ...SLOT_BODY, link: null });
  });
  it('a message cut in the middle of a quoted-printable or base64 part still reads the part it has', async () => {
    const pad = '<!-- ' + 'z'.repeat(60_000) + ' -->';
    for (const [enc, label] of [[qp, 'quoted-printable'], [b64, 'base64']] as const) {
      const r = await through(altWith(HTML + pad, null, enc, label));
      expect(JSON.parse(r.calls[0].body)).toEqual(SLOT_BODY);
    }
  });
  it('a "Waitlist Notification" email from his Gmail that has none of the waitlist words is told as unreadable, never dropped; other subjects still are', async () => {
    const r = await through(altWith('<p>Something else entirely</p>', 'Something else entirely'));
    expect(r.calls[0].body).toBe('{"kind":"unreadable"}');
    expect((await through(altWith('<p>Something else</p>', null).replace(`Subject: ${SUBJECT}`, 'Subject: Weekly newsletter'))).calls).toHaveLength(0);
    // Not forwarded by him: still dropped, whatever it says.
    const stranger = altWith(HTML, TEXT).replace(/X-Forwarded-For:[^\r]*\r\n/, '');
    expect((await through(stranger, 'bounce@elsewhere.example')).calls).toHaveLength(0);
  });
  it('the Remove from Waitlist and Notification Preferences links are never sent, whatever order the links are in', async () => {
    const html = HTML.replace('<p><a href=', `<p><a href="${REMOVE}">Remove from Waitlist</a></p><p><a href="${PREFS}">Notification Preferences</a></p><p><a href=`);
    const r = await through(altWith(html, null));
    expect(JSON.parse(r.calls[0].body)).toEqual(SLOT_BODY);
    expect(r.calls[0].body).not.toContain('abc123token');
    expect(r.calls[0].body).not.toContain('zzz');
  });
  it('a tag-heavy email under the limit (about 1800 tags) still reads; one over the limit is told as unreadable, quickly, never silence', async () => {
    const heavy = HTML.replace('</table>', `${'<tr><td><span>x</span></td></tr>'.repeat(300)}</table>`);
    expect(JSON.parse((await through(altWith(heavy, null))).calls[0].body)).toEqual(SLOT_BODY);
    const t0 = Date.now();
    for (const bomb of ['<'.repeat(5000), '<a>'.repeat(5000), '<head '.repeat(5000), '<!--'.repeat(5000)]) {
      const r = await through(altWith(bomb + HTML, null));
      expect(r.calls[0].body).toBe('{"kind":"unreadable"}');
    }
    expect(Date.now() - t0).toBeLessThan(1500);
  });
  it('readFirst: gives the first bytes across chunks, stops reading at the limit, and handles a short stream', async () => {
    const stream = (parts: number[]) => {
      let i = 0;
      let cancelled = false;
      const st = new ReadableStream<Uint8Array>({ pull(c) { if (i >= parts.length) return c.close(); c.enqueue(new Uint8Array(parts[i++]).fill(65)); }, cancel() { cancelled = true; } });
      return { st, cancelled: () => cancelled, pulls: () => i };
    };
    const a = stream([10, 10, 10, 10]);
    expect((await readFirst(a.st, 25)).byteLength).toBe(25);
    expect(a.cancelled()).toBe(true);
    expect(a.pulls()).toBe(3);
    const b = stream([4, 3]);
    expect((await readFirst(b.st, 100)).byteLength).toBe(7);
    expect((await readFirst(stream([]).st, 100)).byteLength).toBe(0);
  });
});
