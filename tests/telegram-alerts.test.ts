import { describe, expect, it } from 'vitest';
import { alertMessage, DEFAULT_ALERT_PREFS, refundRequestMessage } from '../shared/alerts';
import { MAX_ALERTS_PER_HOUR } from '../server/alerts';
import { HOUR, playerPhone, setupGroup, TestApp } from './harness';

// Telegram is always faked here: no test ever sends a real message.
const TOKEN = '123456:FAKE-test-token-never-real';
const CHAT = '9988776655';
const TZ = 'America/Detroit';

type Ctx = Awaited<ReturnType<typeof setupGroup>>;
interface Sent {
  url: string;
  body: { chat_id: string; text: string; reply_markup: { inline_keyboard: { text: string; url: string }[][] } };
}

/** A set-up group with Telegram connected to a fake that records every message. */
async function connectedGroup(fake?: (url: string, init: RequestInit) => Promise<Response>) {
  const app = new TestApp();
  const sent: Sent[] = [];
  app.env = {
    ...app.env,
    SITE_URL: 'https://pickleball.juncaj.net',
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_CHAT_ID: CHAT,
    TELEGRAM_FETCH: (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return fake ? fake(url, init) : new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  };
  const ctx = await setupGroup(app);
  // Every answer the browser gets in these tests, to check nothing secret leaks.
  const seen: string[] = [];
  for (const c of [ctx.organizer]) {
    const call = c.call.bind(c);
    c.call = async (...args: Parameters<typeof call>) => {
      const r = await call(...args);
      const h: string[] = [];
      r.headers.forEach((value, key) => h.push(`${key}: ${value}`));
      seen.push(r.text, ...h);
      return r;
    };
  }
  const texts = async () => (await app.settle(), sent.map((s) => s.body.text));
  /** Forget what was sent so far (a drop alert, for one). */
  const clear = async () => {
    await texts();
    sent.length = 0;
  };
  return { ctx, sent, seen, texts, clear };
}

async function dash(ctx: Ctx) {
  return (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
}
async function on(ctx: Ctx, date: string) {
  const s = (await dash(ctx)).sessions.find((x: any) => new Date(x.startsAt).toLocaleDateString('en-CA', { timeZone: TZ }) === date);
  if (!s) throw new Error(`no session on ${date}`);
  return s;
}
async function join(ctx: Ctx, id: string, names: string[]) {
  for (const n of names) {
    const r = await (await playerPhone(ctx, n)).call('POST', `/api/sessions/${id}/join`, {});
    if (r.status !== 200) throw new Error(r.text);
  }
}
async function out(ctx: Ctx, id: string, name: string) {
  return (await playerPhone(ctx, name)).call('POST', `/api/sessions/${id}/withdraw`, {});
}
const pay = (ctx: Ctx, id: string, name: string) => ctx.organizer.call('POST', `/api/admin/sessions/${id}/payment`, { playerId: ctx.byName[name], paid: true });

describe('alert wording', () => {
  const base = {
    actor: { playerId: 'r', name: 'Ryan' },
    startsAt: '2026-11-06T01:00:00.000Z', // Thu Nov 5, 8:00 PM Eastern
    deadlineMs: Date.parse('2026-11-05T13:00:00.000Z'),
    timezone: TZ,
    prefs: DEFAULT_ALERT_PREFS,
  };
  const p = (...n: string[]) => n.map((name) => ({ playerId: name.toLowerCase(), name }));

  it('matches the example: Late drop, the game named by its day, the count and "under 4"', () => {
    const text = alertMessage({ ...base, before: [...p('A', 'B', 'C'), base.actor], after: p('A', 'B', 'C'), nowMs: Date.parse('2026-11-05T16:00:00.000Z') });
    expect(text).toBe('Late drop: Ryan dropped out of tonight’s game (9 hrs before). 3 in now, under 4.');
  });

  it('a drop that leaves 4 or more says the count and nothing about 4 or 6', () => {
    const text = alertMessage({ ...base, before: [...p('A', 'B', 'C', 'D', 'E'), base.actor], after: p('A', 'B', 'C', 'D', 'E'), nowMs: Date.parse('2026-11-05T16:00:00.000Z') });
    expect(text).toBe('Late drop: Ryan dropped out of tonight’s game (9 hrs before). 5 in now.');
    expect(text).not.toMatch(/need|4 or 6/);
  });

  it('reaching 4 says nothing (the old "has 4 now, it\'s on" alert is gone); the 5th and 6th say nothing either', () => {
    const on = alertMessage({ ...base, before: p('A', 'B', 'C'), after: [...p('A', 'B', 'C'), base.actor], nowMs: Date.parse('2026-11-01T16:00:00.000Z') });
    expect(on).toBeNull();
    // Even a joiner whose tap goes from 3 to 4 inside the drop window, and with the "Telegram alerts to me" switch on.
    expect(alertMessage({ ...base, before: p('A', 'B', 'C'), after: [...p('A', 'B', 'C'), base.actor], nowMs: Date.parse('2026-11-05T16:00:00.000Z') })).toBeNull();
    expect(alertMessage({ ...base, before: p('A', 'B', 'C', 'D'), after: [...p('A', 'B', 'C', 'D'), base.actor], nowMs: Date.parse('2026-11-01T16:00:00.000Z') })).toBeNull();
    expect(alertMessage({ ...base, before: p('A', 'B', 'C', 'D', 'E'), after: [...p('A', 'B', 'C', 'D', 'E'), base.actor], nowMs: Date.parse('2026-11-01T16:00:00.000Z') })).toBeNull();
  });

  it('the refund request: a name and whole dollars, nothing else', () => {
    expect(refundRequestMessage('Mitchel', 1400)).toBe('Cash out: Mitchel wants $14 back.');
    expect(refundRequestMessage('Mitchel', 500)).toBe('Cash out: Mitchel wants $5 back.');
  });
});

describe('Telegram alerts', () => {
  it('drop alert: 35:59 before the start sends, 36:01 does not', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29'); // Thu 8:00 PM
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie']); // 6 in
    await clear();
    ctx.app.now = Date.parse(s.startsAt) - 36 * HOUR - 60_000;
    await out(ctx, s.id, 'Devon'); // 5 in: nothing to say this early
    expect(await texts()).toEqual([]);
    ctx.app.now = Date.parse(s.startsAt) - 36 * HOUR + 60_000;
    await out(ctx, s.id, 'Alex');
    // Zip 113: no waitlist, so never "moved up from the waitlist".
    expect(await texts()).toEqual(['Alex dropped out of tomorrow’s 8:00 PM game (35 hrs before). 4 in now.']);
  });

  it('4 to 3 alerts even days ahead; 4 to 5, 5 to 4, 6 to 5 do not', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await clear();
    await join(ctx, s.id, ['Emery']); // 4 to 5: simply in
    expect(await texts()).toEqual([]);
    await out(ctx, s.id, 'Emery'); // 5 to 4
    expect(await texts()).toEqual([]);
    await out(ctx, s.id, 'Devon'); // 4 to 3, 80 hours ahead
    expect(await texts()).toEqual(['Devon dropped out of the Thu Oct 29, 8:00 PM game (3 days before). 3 in now, under 4.']);
    await clear();
    await join(ctx, s.id, ['Devon']); // 3 to 4: no alert
    expect(await texts()).toEqual([]);
    await join(ctx, s.id, ['Emery', 'Frankie']); // 6
    await out(ctx, s.id, 'Frankie'); // 6 to 5
    await out(ctx, s.id, 'Emery'); // 5 to 4
    expect(await texts()).toEqual([]);
  });

  it('reaching 4 sends no alert, not the first time and not after a drop and a rejoin; the 5th and 6th say nothing; a drop below 4 still speaks', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey']);
    expect(await texts()).toEqual([]);
    await join(ctx, s.id, ['Devon']); // 3 to 4
    expect(await texts()).toEqual([]);
    await join(ctx, s.id, ['Emery', 'Frankie']); // 4 to 6: nothing special
    expect(await texts()).toEqual([]);
    for (const n of ['Frankie', 'Emery', 'Devon']) await out(ctx, s.id, n); // 6 to 3: only the last drop speaks
    expect(await texts()).toEqual(['Devon dropped out of the Thu Oct 29, 8:00 PM game (3 days before). 3 in now, under 4.']);
    await clear();
    await join(ctx, s.id, ['Devon']); // back to 4
    expect(await texts()).toEqual([]);
  });

  it('"Late drop:" only after the cancellation deadline, in one combined message', async () => {
    const { ctx, texts, sent, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-27'); // Tue 8:00 PM, deadline 8:00 AM
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await clear();
    ctx.app.now = Date.parse(s.startsAt) - 13 * HOUR; // before the deadline
    await out(ctx, s.id, 'Devon');
    expect(await texts()).toEqual(['Devon dropped out of tonight’s game (13 hrs before). 3 in now, under 4.']);
    await clear();
    await join(ctx, s.id, ['Devon']); // back to 4: no alert
    await clear();
    ctx.app.now = Date.parse(s.startsAt) - 9 * HOUR; // after it
    await out(ctx, s.id, 'Devon'); // a drop inside 36 hours AND 4 to 3: one message
    expect(await texts()).toEqual(['Late drop: Devon dropped out of tonight’s game (9 hrs before). 3 in now, under 4.']);
    expect(sent[0].body.chat_id).toBe(CHAT);
    expect(sent[0].body.reply_markup.inline_keyboard[0][0]).toEqual({ text: 'Open site', url: 'https://pickleball.juncaj.net/admin' });
  });

  it('a back-out by tap alerts, using the booking\'s own deadline', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-27');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await clear();
    // A 30-hour deadline on this booking: a drop 20 hours out is already late.
    const booked = await ctx.organizer.call('PUT', `/api/admin/sessions/${s.id}/booking`, {
      bookingStatus: 'booked',
      cancellationDeadlineAt: new Date(Date.parse(s.startsAt) - 30 * HOUR).toISOString(),
    });
    expect(booked.status).toBe(200);
    ctx.app.now = Date.parse(s.startsAt) - 20 * HOUR;
    const r = await (await playerPhone(ctx, 'Casey')).call('POST', `/api/sessions/${s.id}/withdraw`, {});
    expect(r.status).toBe(200);
    expect(await texts()).toEqual(['Late drop: Casey dropped out of tonight’s game (20 hrs before). 3 in now, under 4.']);
  });

  it('Zip 185: with the late fees on, late means after 10:00 PM the night before (the fee and the Telegram say the same)', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const s = await on(ctx, '2026-10-27');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery']);
    await clear();
    const out = async (name: string, at: string) => {
      ctx.app.now = Date.parse(at);
      expect((await (await playerPhone(ctx, name)).call('POST', `/api/sessions/${s.id}/withdraw`, {})).status).toBe(200);
      const t = await texts();
      await clear();
      return t;
    };
    expect((await out('Emery', '2026-10-27T01:59:00Z')).join()).not.toContain('Late drop'); // Mon 9:59 PM
    expect(await out('Devon', '2026-10-27T02:01:00Z')).toEqual(['Late drop: Devon dropped out of tomorrow’s 8:00 PM game (21 hrs before). 3 in now, under 4. Devon owes $14.']); // Mon 10:01 PM
  });

  it("never alerts on the organizer's own taps", async () => {
    const { ctx, texts } = await connectedGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Robin' });
    const s = await on(ctx, '2026-10-27');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey']);
    ctx.app.now = Date.parse(s.startsAt) - 9 * HOUR;
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/me`, { in: true })).status).toBe(200);
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/me`, { in: false })).status).toBe(200); // 4 to 3, late
    await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/me`, { in: true });
    // The organizer's own name picked on a phone counts as the organizer too.
    const me = (await dash(ctx)).me;
    const phone = ctx.app.client();
    phone.groupKey = ctx.groupKey;
    await phone.call('POST', '/api/me', { playerId: me.id });
    expect((await phone.call('POST', `/api/sessions/${s.id}/withdraw`, {})).status).toBe(200);
    // Removing a player from the roster is the organizer's tap too.
    await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/roster`, { playerId: ctx.byName.Alex, action: 'withdraw' });
    expect(await texts()).toEqual([]);
  });

  it('View as, the demo copy and Pretend it\'s... never send', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-27');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await clear();
    ctx.app.now = Date.parse(s.startsAt) - 9 * HOUR;
    const asDevon = { 'X-View-As': ctx.byName.Devon };
    expect((await ctx.organizer.call('POST', `/api/sessions/${s.id}/withdraw`, {}, asDevon)).status).toBe(403);
    const pretend = { 'X-Pretend-Now': new Date(ctx.app.now).toISOString() };
    expect((await (await playerPhone(ctx, 'Devon')).call('POST', `/api/sessions/${s.id}/withdraw`, {}, pretend)).status).toBe(401);
    expect((await ctx.organizer.call('POST', `/api/sessions/${s.id}/withdraw`, {}, { ...asDevon, ...pretend })).status).toBe(403);
    expect((await ctx.organizer.call('POST', '/api/admin/alerts/test', {}, pretend)).status).toBe(403);
    expect((await ctx.organizer.call('POST', '/api/me/refund-request', { cents: 500 }, { ...asDevon, ...pretend })).status).toBe(403);
    // The in-browser demo runs the same code with SANDBOX set: taps work there, alerts don't.
    ctx.app.env = { ...ctx.app.env, SANDBOX: true };
    expect((await ctx.organizer.call('POST', `/api/sessions/${s.id}/withdraw`, {}, asDevon)).status).toBe(200);
    expect((await out(ctx, s.id, 'Casey')).status).toBe(200);
    expect((await ctx.organizer.call('POST', '/api/admin/alerts/test', {})).status).toBe(403);
    expect(await texts()).toEqual([]);
  });

  it('canceled, past and hidden games never send', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const tue = await on(ctx, '2026-10-27');
    const thu = await on(ctx, '2026-10-29');
    await join(ctx, tue.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await join(ctx, thu.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await clear();
    await ctx.organizer.call('POST', `/api/admin/sessions/${thu.id}/decision`, { decision: 'cancel', confirm: true });
    expect((await out(ctx, thu.id, 'Devon')).status).toBe(409);
    // Hidden: the first session date moved past Tuesday.
    await ctx.organizer.call('PUT', '/api/admin/group', { firstSessionDate: '2026-10-28' });
    ctx.app.now = Date.parse(tue.startsAt) - 9 * HOUR;
    await out(ctx, tue.id, 'Devon');
    await ctx.organizer.call('PUT', '/api/admin/group', { firstSessionDate: null });
    // Past: after the start nobody can drop at all.
    ctx.app.now = Date.parse(tue.startsAt) + HOUR;
    expect((await out(ctx, tue.id, 'Casey')).status).toBe(409);
    expect(await texts()).toEqual([]);
  });

  it('follows the switches in Settings', async () => {
    const { ctx, texts, sent, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    // The old "A game reaches 4" switch is gone: an old phone that still sends it is ignored (200, nothing saved), and 3 to 4 says nothing either way.
    expect((await ctx.organizer.call('PUT', '/api/admin/alerts', { reachedMin: false })).status).toBe(200);
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']); // 3 to 4
    expect(await texts()).toEqual([]);
    expect((await ctx.organizer.call('PUT', '/api/admin/alerts', { belowMin: false })).status).toBe(200);
    await out(ctx, s.id, 'Devon'); // 4 to 3, days out: that switch is off
    expect(await texts()).toEqual([]);
    await ctx.organizer.call('PUT', '/api/admin/alerts', { reachedMin: true });
    await join(ctx, s.id, ['Devon']); // 3 to 4 again: still nothing, whatever an old phone sends
    expect(await texts()).toEqual([]);
    await clear();
    await ctx.organizer.call('PUT', '/api/admin/alerts', { belowMin: true, enabled: false });
    await out(ctx, s.id, 'Devon');
    await join(ctx, s.id, ['Devon']);
    expect(await texts()).toEqual([]);
    await ctx.organizer.call('PUT', '/api/admin/alerts', { enabled: true });
    await out(ctx, s.id, 'Devon');
    expect(await texts()).toHaveLength(1);
    const a = (await dash(ctx)).alerts;
    expect(a).toMatchObject({ enabled: true, drop36: true, belowMin: true, refundRequests: true, connected: true, lastOk: true });
    expect(a).not.toHaveProperty('reachedSix');
    expect(a).not.toHaveProperty('reachedMin');
    expect(sent).toHaveLength(1);
    expect((await ctx.organizer.call('PUT', '/api/admin/alerts', { enabled: 'yes' })).status).toBe(400);
    expect((await ctx.app.client().call('PUT', '/api/admin/alerts', { enabled: false })).status).toBe(401);
    expect((await ctx.app.client().call('POST', '/api/admin/alerts/test', {})).status).toBe(401);
  });

  it('a refund request alerts with the name and whole dollars only; off with its switch; never from the demo', async () => {
    const { ctx, texts, sent, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await pay(ctx, s.id, 'Alex');
    const alex = await playerPhone(ctx, 'Alex');
    expect((await alex.call('POST', `/api/sessions/${s.id}/withdraw`, {})).data.creditBackCents).toBe(1400); // $14 is credit now
    await clear();
    expect((await alex.call('POST', '/api/me/refund-request', { cents: 1400 })).status).toBe(200);
    expect(await texts()).toEqual(['Cash out: Alex wants $14 back. Open request']);
    expect(sent[0].body.reply_markup.inline_keyboard[0][0]).toEqual({ text: 'Open site', url: 'https://pickleball.juncaj.net/admin' });
    expect(sent[0].body.text).not.toMatch(/555|venmo|organizer/i);
    await clear();
    // Not now: the request closes; a smaller one with the switch off is quiet.
    const req = (await dash(ctx)).refundRequests;
    expect(req).toHaveLength(1);
    expect((await ctx.organizer.call('POST', `/api/admin/refund-requests/${req[0].id}`, { action: 'not_now' })).status).toBe(200);
    await ctx.organizer.call('PUT', '/api/admin/alerts', { refundRequests: false });
    expect((await alex.call('POST', '/api/me/refund-request', { cents: 500 })).status).toBe(200);
    expect(await texts()).toEqual([]);
    expect((await alex.call('POST', '/api/me/refund-request/cancel', {})).status).toBe(200);
    // The demo copy: the request works, nothing is sent.
    await ctx.organizer.call('PUT', '/api/admin/alerts', { refundRequests: true });
    ctx.app.env = { ...ctx.app.env, SANDBOX: true };
    expect((await alex.call('POST', '/api/me/refund-request', { cents: 500 })).status).toBe(200);
    expect(await texts()).toEqual([]);
  });

  it('finalizing a game and the organizer\'s money taps never send anything', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    for (const n of ['Alex', 'Blair', 'Emery']) await pay(ctx, s.id, n);
    await clear();
    ctx.app.now = Date.parse(s.endsAt) + 5 * 60_000;
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true })).status).toBe(200);
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/reopen`, {})).status).toBe(200);
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { played: [ctx.byName.Alex, ctx.byName.Blair, ctx.byName.Casey, ctx.byName.Devon] })).status).toBe(200);
    // Emery did not play: the $14 is credit. The request is the one thing that alerts; Mark refunded and undo are quiet.
    const emery = await playerPhone(ctx, 'Emery');
    expect((await emery.call('POST', '/api/me/refund-request', { cents: 1400 })).status).toBe(200);
    expect(await texts()).toEqual(['Cash out: Emery wants $14 back. Open request']);
    await clear();
    const req = (await dash(ctx)).refundRequests[0];
    expect((await ctx.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'refunded' })).status).toBe(200);
    expect((await ctx.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'undo' })).status).toBe(200);
    expect(await texts()).toEqual([]);
  });

  it('the Players-tab "Refund credit balance" never sends anything', async () => {
    const { ctx, texts, clear } = await connectedGroup();
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await pay(ctx, s.id, 'Alex');
    await out(ctx, s.id, 'Alex');
    await clear();
    expect((await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName.Alex}/credit-refund`, { refunded: true, cents: 1400 })).status).toBe(200);
    expect(await texts()).toEqual([]);
  });

  it(`stops at ${MAX_ALERTS_PER_HOUR} alerts an hour`, async () => {
    const { ctx, sent } = await connectedGroup();
    for (let i = 0; i < MAX_ALERTS_PER_HOUR; i++) expect((await ctx.organizer.call('POST', '/api/admin/alerts/test', {})).status).toBe(200);
    const over = await ctx.organizer.call('POST', '/api/admin/alerts/test', {});
    expect(over.status).toBe(502);
    expect(over.data.message).toBe('Paused: more than 20 alerts in an hour.');
    // A burst of taps can't get past it either.
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await out(ctx, s.id, 'Devon');
    await ctx.app.settle();
    expect(sent).toHaveLength(MAX_ALERTS_PER_HOUR);
    // A tap's alert stops at 15 an hour (MAX_PLAYER_ALERTS_PER_HOUR), so its pause line names 15.
    expect((await dash(ctx)).alerts).toMatchObject({ lastOk: false, lastError: 'Paused: more than 15 alerts in an hour.' });
    ctx.app.advance(HOUR + 60_000);
    expect((await ctx.organizer.call('POST', '/api/admin/alerts/test', {})).status).toBe(200);
  });

  it("a broken or slow Telegram never breaks or holds up a player's tap", async () => {
    let mode: 'throw' | 'error' | 'hang' = 'throw';
    const { ctx, sent } = await connectedGroup(async () => {
      if (mode === 'throw') throw new TypeError('network down');
      if (mode === 'error') return new Response(JSON.stringify({ ok: false, description: 'Forbidden: bot was blocked by the user' }), { status: 403 });
      return new Promise<Response>(() => {}); // never answers
    });
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']); // the 4th join sends nothing
    expect((await out(ctx, s.id, 'Devon')).status).toBe(200);
    await ctx.app.settle();
    expect((await dash(ctx)).alerts).toMatchObject({ lastOk: false, lastError: "Couldn’t reach Telegram." });
    mode = 'error';
    await join(ctx, s.id, ['Devon']);
    expect((await out(ctx, s.id, 'Devon')).status).toBe(200);
    await ctx.app.settle();
    expect((await dash(ctx)).alerts.lastError).toBe("The bot can’t message you yet. Open the bot in Telegram and tap Start.");
    const test = await ctx.organizer.call('POST', '/api/admin/alerts/test', {});
    expect(test.status).toBe(502);
    expect(test.data.message).toBe("The bot can’t message you yet. Open the bot in Telegram and tap Start.");
    // Hanging: the tap answers right away; the send is left running in the background.
    mode = 'hang';
    await join(ctx, s.id, ['Devon']);
    const res = await Promise.race([out(ctx, s.id, 'Devon'), new Promise((r) => setTimeout(() => r('held up'), 2000))]);
    expect((res as { status: number }).status).toBe(200);
    // One send per round (the drop; the 4th join sends nothing) plus the test button.
    expect(sent.length).toBe(1 + 1 + 1 + 1);
  });

  it('not connected: nothing sent, Settings says so, the test button explains', async () => {
    const app = new TestApp();
    let calls = 0;
    app.env = { ...app.env, TELEGRAM_FETCH: (async () => (calls++, new Response('{}'))) as typeof fetch };
    const ctx = await setupGroup(app);
    const s = await on(ctx, '2026-10-29');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon']);
    await out(ctx, s.id, 'Devon');
    await app.settle();
    expect(calls).toBe(0);
    expect((await dash(ctx)).alerts).toMatchObject({ connected: false, lastAt: null });
    const test = await ctx.organizer.call('POST', '/api/admin/alerts/test', {});
    expect(test.status).toBe(409);
    expect(test.data.message).toMatch(/^Not connected/);
    // A refund request is quiet too when nothing is connected.
    const alex = await playerPhone(ctx, 'Alex');
    await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: ctx.byName.Alex, paid: true });
    await alex.call('POST', `/api/sessions/${s.id}/withdraw`, {});
    expect((await alex.call('POST', '/api/me/refund-request', { cents: 1400 })).status).toBe(200);
    await app.settle();
    expect(calls).toBe(0);
  });

  it('no token or chat ID in any browser answer, and no phone numbers or money in any message', async () => {
    const { ctx, sent, seen, texts } = await connectedGroup(async () => new Response(JSON.stringify({ ok: false, description: `Unauthorized ${TOKEN}` }), { status: 401 }));
    const s = await on(ctx, '2026-10-27');
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    ctx.app.now = Date.parse(s.startsAt) - 9 * HOUR;
    await out(ctx, s.id, 'Frankie');
    await out(ctx, s.id, 'Emery');
    await out(ctx, s.id, 'Devon');
    await ctx.organizer.call('POST', '/api/admin/alerts/test', {});
    await ctx.organizer.call('GET', '/api/admin/dashboard');
    await ctx.organizer.call('GET', '/api/admin/backup');
    await ctx.organizer.call('GET', '/api/admin/export');
    const player = await playerPhone(ctx, 'Alex');
    seen.push((await player.call('GET', '/api/group')).text);
    const all = seen.join('\n');
    expect(all).not.toContain(TOKEN);
    expect(all).not.toContain('FAKE-test-token');
    expect(all).not.toContain(CHAT);
    expect((await dash(ctx)).alerts.lastError).toBe('Telegram refused the bot token. Check TELEGRAM_BOT_TOKEN on Cloudflare.');
    const messages = await texts();
    expect(messages.length).toBeGreaterThanOrEqual(4);
    for (const m of messages) {
      expect(m).not.toMatch(/\$|\d{3}\D{0,2}\d{3}\D?\d{4}|555|paid|owe|credit/i);
    }
    // Only ever the one chat.
    expect(new Set(sent.map((x) => x.body.chat_id))).toEqual(new Set([CHAT]));
  });
});
