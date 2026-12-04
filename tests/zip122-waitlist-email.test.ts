// Zip 122 (🎾122.waitlist email): a CourtReserve waitlist email, forwarded from Alex's Gmail to the clock Worker, becomes one Telegram.
// The email is the sample from sample/ (Wed, Dec 2nd / 7:30 PM / Court #8 - Pickleball). Nothing here sends a real message or touches the network:
// Telegram is a stand-in, the Worker's fetch is a stand-in, and the MIME parser is a stand-in except in the one block that needs the real package.
import { describe, expect, it } from 'vitest';
import { classifyMail, codeMessage, GMAIL_UNREADABLE_MESSAGE, slotMessage, slotYear, UNREADABLE_MESSAGE, type MailFacts } from '../shared/waitlistEmail';
import { bodyOf, factsOf, handleEmail, MAX_RAW_BYTES, tellSite, type MimeParser, type ParsedMime } from '../worker/waitlistMail';
import worker from '../worker/cron';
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

const GMAIL_BODY = `juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.
Confirmation code: 123456
To allow juncaj93@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:
https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef
If you do not approve this request, click the link below to reject it:
https://mail-settings.google.com/mail/uf-%5BANGjdJB%5D-ghijkl`;
const confirmation = (over: Partial<MailFacts> = {}): MailFacts => ({
  envelopeFrom: 'forwarding-noreply@google.com',
  fromAddress: 'forwarding-noreply@google.com',
  forwardedHeaders: [],
  subject: 'Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com',
  html: '',
  text: GMAIL_BODY,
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
  it('Gmail forwarding confirmation: the code and the confirm link (never the reject link)', () => {
    const r = classifyMail(confirmation());
    expect(r).toEqual({ kind: 'gmail_code', code: '123456', link: 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef' });
    expect(JSON.stringify(r)).not.toContain('uf-');
    // The same message as HTML.
    const html = `<p>juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.</p><p>Confirmation code: 123456</p><p><a href="https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef">confirm</a></p><p><a href="https://mail-settings.google.com/mail/uf-%5BANGjdJB%5D-ghijkl">reject</a></p>`;
    expect(classifyMail(confirmation({ html, text: '' }))).toMatchObject({ kind: 'gmail_code', code: '123456' });
  });
  it("Google's real layouts: the code in the subject as \"(#123456789) Gmail Forwarding Confirmation ...\", or only in a sentence, or only as a lone number", () => {
    const link = 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef';
    const subject = '(#123456789) Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com';
    const want = { kind: 'gmail_code', code: '123456789', link };
    // The code in the subject (the body then has no "Confirmation code:" line at all).
    expect(classifyMail(confirmation({ subject, text: GMAIL_BODY.replace('Confirmation code: 123456\n', '') }))).toEqual(want);
    // Subject with the code in front and the body's own "Confirmation code: N" line.
    expect(classifyMail(confirmation({ subject, text: GMAIL_BODY.replace('123456', '123456789') }))).toEqual(want);
    // "...you can send the following confirmation code to juncaj93@gmail.com: 123456789" (the address, with digits of its own, sits between).
    const sentence = `juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.\n\nTo allow juncaj93@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:\n\n${link}\n\nIf you click the link and it appears to be broken, please copy and paste it into a new browser window. If you aren't able to access the link, you can send the following confirmation code to juncaj93@gmail.com:\n\n123456789\n\nThanks for using Gmail!\n\nThe reject link: https://mail-settings.google.com/mail/uf-%5BANGjdJB%5D-ghijkl`;
    expect(classifyMail(confirmation({ subject: 'Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', text: sentence }))).toEqual(want);
    // Only a lone number and no "code" words at all.
    expect(classifyMail(confirmation({ text: sentence.replace('confirmation code', 'number') }))).toEqual(want);
    // The same as HTML, the code in its own paragraph.
    const html = `<p>juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.</p><p><a href="${link}">Click here</a></p><p>or send the following confirmation code to juncaj93@gmail.com: <b>123456789</b></p>`;
    expect(classifyMail(confirmation({ subject, html, text: '' }))).toEqual(want);
    expect(JSON.stringify(classifyMail(confirmation({ subject, text: sentence })))).not.toContain('uf-');
  });
  it("Google's confirmation for his account whose code cannot be read is told as gmail_unreadable (never silence); two different numbers do not guess", () => {
    expect(classifyMail(confirmation({ text: GMAIL_BODY.replace('Confirmation code: 123456\n', '') }))).toEqual({ kind: 'gmail_unreadable' });
    expect(classifyMail(confirmation({ text: GMAIL_BODY.replace('Confirmation code: 123456', 'numbers 1234567 and 7654321') }))).toEqual({ kind: 'gmail_unreadable' });
    // Still nothing for another sender, another account, or a different subject.
    expect(classifyMail(confirmation({ fromAddress: 'x@evil.example', envelopeFrom: 'x@evil.example', text: 'nothing' }))).toBeNull();
    expect(classifyMail(confirmation({ subject: 'Gmail something else', text: 'nothing' }))).toBeNull();
  });
  it('only that one message type from Google\'s forwarding sender, for his own account', () => {
    expect(classifyMail(confirmation({ envelopeFrom: 'x@evil.example', fromAddress: 'x@evil.example' }))).toBeNull();
    expect(classifyMail(confirmation({ subject: 'Security alert' }))).toBeNull();
    expect(classifyMail(confirmation({ subject: 'Gmail Forwarding Confirmation - Receive Mail from someoneelse@gmail.com', text: GMAIL_BODY.replace(/juncaj93@gmail.com/g, 'someoneelse@gmail.com') }))).toBeNull();
    expect(classifyMail(confirmation({ text: 'Confirmation code: none' }))).toEqual({ kind: 'gmail_unreadable' });
    // A confirm link that is not Google's is left out, the code still goes.
    expect(classifyMail(confirmation({ text: GMAIL_BODY.replace('mail-settings.google.com', 'evil.example') }))).toEqual({ kind: 'gmail_code', code: '123456', link: null });
  });
  it('the court is only "Court #" and a number: a time range on the same line works, a footer "CourtReserve" line is never the court', () => {
    const range = HTML.replace('<u>7:30 PM</u><br>Court #8 - Pickleball', '<u>7:30 PM</u> - 9:30 PM Court #8 - Pickleball');
    expect(classifyMail(mail({ html: range, text: '' }))).toMatchObject({ kind: 'slot', slot: { hour: 19, minute: 30, court: 'Court #8' } });
    const noCourt = HTML.replace('Court #8 - Pickleball', 'Pickleball<br>CourtReserve Northville Pickleball Club');
    expect(classifyMail(mail({ html: noCourt, text: '' }))).toEqual({ kind: 'unreadable' });
  });
  it("Google's confirmation needs his address as a whole word: ajuncaj93@gmail.com is another account", () => {
    const other = confirmation({ subject: 'Gmail Forwarding Confirmation - Receive Mail from ajuncaj93@gmail.com', text: GMAIL_BODY.replace(/juncaj93@gmail.com/g, 'ajuncaj93@gmail.com') });
    expect(classifyMail(other)).toBeNull();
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
    expect(codeMessage('123456', null)).toBe('Gmail forwarding code: 123456');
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
  it('a Google confirmation whose code could not be read: one short Telegram, once an hour, nothing kept', async () => {
    const w = await world();
    expect((await w.post({ kind: 'gmail_unreadable' })).data).toEqual({ ok: true, sent: true });
    expect(w.messages).toHaveLength(1);
    expect(w.messages[0].text).toBe(GMAIL_UNREADABLE_MESSAGE);
    expect(w.messages[0].entities).toBeUndefined();
    expect((await w.post({ kind: 'gmail_unreadable' })).data).toMatchObject({ sent: false, skipped: 'duplicate' });
    w.app.advance(61 * 60_000);
    expect((await w.post({ kind: 'gmail_unreadable' })).data).toMatchObject({ sent: true });
    expect((await w.post({ kind: 'gmail_unreadable' }, 'wrong')).status).toBe(401);
  });
  it('the Gmail forwarding code: "Gmail forwarding code: 123456" with the confirm link tappable', async () => {
    const w = await world();
    const link = 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef';
    expect((await w.post({ kind: 'gmail_code', code: '123456', link })).data).toEqual({ ok: true, sent: true });
    const m = w.messages[0];
    expect(m.text).toBe('Gmail forwarding code: 123456. Confirm it');
    expect(m.entities).toEqual([{ type: 'text_link', offset: m.text.indexOf('Confirm it'), length: 'Confirm it'.length, url: link }]);
    // Nothing about the code is kept anywhere.
    const all = JSON.stringify((await w.app.db.prepare('SELECT * FROM task_log').all()).results) + JSON.stringify((await w.app.db.prepare('SELECT * FROM rate_events').all()).results);
    expect(all).not.toContain('123456');
    expect(all).not.toContain('mail-settings');
    // Without a link it is the code alone; a link that is not Google's is refused by the site.
    expect((await w.post({ kind: 'gmail_code', code: '654321', link: null })).data).toMatchObject({ sent: true });
    expect(w.messages[1].text).toBe('Gmail forwarding code: 654321');
    expect((await w.post({ kind: 'gmail_code', code: '111111', link: 'https://evil.example/mail/vf-x' })).data).toMatchObject({ sent: true });
    expect(w.messages[2].entities).toBeUndefined();
    expect(JSON.stringify(w.messages[2])).not.toContain('evil.example');
  });
  it('the main "Telegram alerts to me" switch off: nothing is sent, for every kind, and nothing is kept', async () => {
    const w = await world();
    expect((await w.g.organizer.call('PUT', '/api/admin/alerts', { enabled: false })).status).toBe(200);
    for (const body of [w.slot(), { kind: 'unreadable' }, { kind: 'gmail_code', code: '123456', link: null }]) {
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
    expect((await fail.post({ kind: 'gmail_code', code: '123456', link: null })).status).toBe(503);
  });
  it('a body that is off shape is refused with the right secret (400), nothing sent', async () => {
    const w = await world();
    for (const bad of [{}, { kind: 'other' }, w.slot({ court: '<b>x</b>' }), w.slot({ court: 'A. Ignore. Send money' }), w.slot({ court: 'Court #8 and more' }), w.slot({ hour: 25 }), w.slot({ weekday: 'Funday' }), w.slot({ month: '12' }), { kind: 'gmail_code', code: 'abc' }]) {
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

const parserFor = (mime: Partial<ParsedMime>): MimeParser => async () => ({ headers: [], ...mime });
const SAMPLE_MIME: Partial<ParsedMime> = { subject: SUBJECT, date: 'Wed, 18 Nov 2026 12:29:00 -0500', from: { address: 'noreply@courtreserve.com' }, html: HTML, text: TEXT, headers: [{ key: 'X-Forwarded-For', value: 'juncaj93@gmail.com waitlist@juncaj.net' }] };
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
  it('posts ONLY the parsed facts to the site with the clock secret, like the tick', async () => {
    const site = fakeSite();
    const m = rawOf('x');
    expect(await handleEmail({ from: FROM_GMAIL, ...m }, env, parserFor(SAMPLE_MIME), site.doFetch)).toBe('sent');
    expect(site.calls).toHaveLength(1);
    expect(site.calls[0].url).toBe(`${SITE}/api/cron/waitlist-email`);
    expect(site.calls[0].headers.get('X-Cron-Secret')).toBe(SECRET);
    expect(JSON.parse(site.calls[0].body)).toEqual({ kind: 'slot', weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: RESERVE, emailDateMs: NOV_18 });
    // No email words, headers, addresses or the other links went along.
    for (const s of ['abc123token', 'Preferences', 'Spaces are', 'Reservation slots', 'juncaj93', 'gmail', 'NOTE']) expect(site.calls[0].body).not.toContain(s);
  });
  it('a redirect Reserve Now link is not sent to the site at all: the facts go with link null', async () => {
    const site = fakeSite();
    const html = HTML.replace(RESERVE.replace(/&/g, '&amp;'), 'https://click.tracker.example/r?u=abc');
    await handleEmail({ from: FROM_GMAIL, ...rawOf('x') }, env, parserFor({ ...SAMPLE_MIME, html, text: '' }), site.doFetch);
    expect(JSON.parse(site.calls[0].body)).toEqual({ ...SLOT_BODY, link: null });
    expect(site.calls[0].body).not.toContain('tracker');
  });
  it('drops everything else without calling the site: wrong sender, wrong subject, too big, a parser that fails', async () => {
    const site = fakeSite();
    const run = (from: string, mime: Partial<ParsedMime>, size?: number, parse?: MimeParser) => {
      const m = rawOf('x');
      return handleEmail({ from, raw: m.raw, rawSize: size ?? m.rawSize }, env, parse ?? parserFor(mime), site.doFetch);
    };
    expect(await run('spam@evil.example', { ...SAMPLE_MIME, headers: [] })).toBe('dropped');
    expect(await run(FROM_GMAIL, { ...SAMPLE_MIME, subject: 'Lunch?' })).toBe('dropped');
    expect(await run(FROM_GMAIL, SAMPLE_MIME, MAX_RAW_BYTES + 1)).toBe('dropped');
    expect(await run(FROM_GMAIL, SAMPLE_MIME, undefined, async () => { throw new Error('bad mime'); })).toBe('dropped');
    expect(await handleEmail({ from: FROM_GMAIL, ...rawOf('x') }, { SITE_URL: '', CRON_SECRET: SECRET }, parserFor(SAMPLE_MIME), site.doFetch)).toBe('dropped');
    expect(site.calls).toHaveLength(0);
  });
  it('an unreadable waitlist email is told as "unreadable" with nothing from it; the Gmail confirmation goes with its code', async () => {
    const site = fakeSite();
    await handleEmail({ from: FROM_GMAIL, ...rawOf('x') }, env, parserFor({ ...SAMPLE_MIME, html: HTML.replace('7:30 PM', 'later'), text: '' }), site.doFetch);
    expect(site.calls[0].body).toBe('{"kind":"unreadable"}');
    await handleEmail({ from: 'forwarding-noreply@google.com', ...rawOf('x') }, env, parserFor({ subject: confirmation().subject, from: { address: 'forwarding-noreply@google.com' }, text: GMAIL_BODY, headers: [] }), site.doFetch);
    expect(JSON.parse(site.calls[1].body)).toEqual({ kind: 'gmail_code', code: '123456', link: 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef' });
    expect(site.calls[1].body).not.toContain('uf-');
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
  it('factsOf reads the forward header, the envelope and the email date', () => {
    const f = factsOf(FROM_GMAIL, { ...SAMPLE_MIME, headers: [{ key: 'x-forwarded-for', value: 'a b' }, { key: 'Subject', value: 'no' }] } as ParsedMime);
    expect(f.forwardedHeaders).toEqual(['a b']);
    expect(f.dateMs).toBe(NOV_18);
    expect(factsOf('', { headers: [] }).dateMs).toBeNull();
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

// ---------- the real MIME parser (postal-mime) on raw forwarded messages built from the sample email ----------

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

const alternative = (enc: (s: string) => string, label: string) =>
  `${FORWARD_HEADERS}\r\nContent-Type: multipart/alternative; boundary="BOUND1"\r\n\r\n` +
  `--BOUND1\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: ${label}\r\n\r\n${enc(TEXT)}\r\n` +
  `--BOUND1\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: ${label}\r\n\r\n${enc(HTML)}\r\n--BOUND1--\r\n`;

const mixed = (inner: string) => {
  const [headers, ...body] = inner.split('\r\n\r\n');
  const kept = headers.split('\r\n').filter((h) => !/^Content-Type/i.test(h));
  const ct = /Content-Type:[^\r]*/i.exec(headers)![0];
  return `${kept.join('\r\n')}\r\nContent-Type: multipart/mixed; boundary="OUTER"\r\n\r\n--OUTER\r\n${ct}\r\n\r\n${body.join('\r\n\r\n')}\r\n--OUTER\r\nContent-Type: text/plain\r\n\r\nsent from a phone\r\n--OUTER--\r\n`;
};

async function through(raw: string, from = FROM_GMAIL) {
  const { postalMimeParser } = await import('../worker/waitlistMail');
  const site = fakeSite();
  const bytes = new TextEncoder().encode(raw);
  const message = { from, raw: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) }), rawSize: bytes.byteLength };
  const out = await handleEmail(message, { SITE_URL: SITE, CRON_SECRET: SECRET }, postalMimeParser, site.doFetch);
  return { out, calls: site.calls };
}

const SLOT_BODY = { kind: 'slot', weekday: 'Wed', month: 12, day: 2, hour: 19, minute: 30, court: 'Court #8', link: RESERVE, emailDateMs: NOV_18 };

describe('the real parser (postal-mime) on raw messages', () => {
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
  it('a wrong subject, or no waitlist words, is dropped on the real parser too', async () => {
    expect((await through(alternative(qp, 'quoted-printable').replace(`Subject: ${SUBJECT}`, 'Subject: Weekly newsletter'))).calls).toHaveLength(0);
  });
  it("Google's forwarding confirmation as a raw message (quoted-printable HTML with the code and both links)", async () => {
    const html = `<p>juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.</p><p>Confirmation code: 123456</p><p><a href="https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef">Click the link below to confirm</a></p><p><a href="https://mail-settings.google.com/mail/uf-%5BANGjdJB%5D-ghijkl">reject</a></p>`;
    const raw = ['From: Gmail Team <forwarding-noreply@google.com>', 'To: waitlist@juncaj.net', 'Subject: Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '', qp(html), ''].join('\r\n');
    const r = await through(raw, 'forwarding-noreply@google.com');
    expect(JSON.parse(r.calls[0].body)).toEqual({ kind: 'gmail_code', code: '123456', link: 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef' });
    expect(r.calls[0].body).not.toContain('uf-');
  });
  it("Google's confirmation as Google writes it (code in the subject, plain and HTML parts, quoted-printable) through the real parser", async () => {
    const link = 'https://mail-settings.google.com/mail/vf-%5BANGjdJA%5D-abcdef';
    const text = `juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.\r\n\r\nTo allow juncaj93@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:\r\n\r\n${link}\r\n\r\nIf you aren't able to access the link, you can send the following confirmation code to juncaj93@gmail.com:\r\n\r\n123456789\r\n\r\nThanks for using Gmail!\r\n`;
    const html = `<p>juncaj93@gmail.com has requested to automatically forward mail to your email address waitlist@juncaj.net.</p><p><a href="${link}">${link}</a></p><p>confirmation code: 123456789</p>`;
    const raw = ['From: Gmail Team <forwarding-noreply@google.com>', 'To: waitlist@juncaj.net', 'Subject: (#123456789) Gmail Forwarding Confirmation - Receive Mail from juncaj93@gmail.com', 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="G1"', '', '--G1', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '', qp(text), '--G1', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '', qp(html), '--G1--', ''].join('\r\n');
    for (const envelope of ['forwarding-noreply@google.com', '3abc-xyz@gaia.bounces.google.com']) {
      const r = await through(raw, envelope);
      expect(JSON.parse(r.calls[0].body)).toEqual({ kind: 'gmail_code', code: '123456789', link });
    }
  });
  it('an unreadable waitlist email through the real parser is told as unreadable', async () => {
    const r = await through(alternative((s) => qp(s.replace('7:30 PM', 'later')), 'quoted-printable'));
    expect(r.calls[0].body).toBe('{"kind":"unreadable"}');
  });
  it('garbage bytes are dropped, not thrown', async () => {
    const r = await through('\u0000\u0001 not a mail at all');
    expect(r.out).toBe('dropped');
    expect(r.calls).toHaveLength(0);
  });
});
