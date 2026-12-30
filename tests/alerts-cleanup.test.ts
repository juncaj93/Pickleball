import { describe, expect, it } from 'vitest';
import {
  cancelStepText,
  dropWorthPing,
  mergedText,
  prizesOver,
  prizesOverWords,
  promotedMessage,
  readSpotParam,
  spotOpenedText,
  spotParam,
  tourDoneWords,
} from '../shared/alertsCleanup';
import { COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL } from '../shared/settings';
import { dayAt, dueAlerts, finalCallAlerts, markKey, mayAlertSoon, nextTasks, type TaskOptions, type TaskSession } from '../shared/tasks';
import { HOUR, playerPhone, setupGroup, TestApp, withoutIds } from './harness';
import { draftAndPublish, START_MS, world as nightWorld } from './zip58-world';

// Zip 123 (🎾123.alerts cleanup): fewer, smarter Telegrams. Telegram is always a fake here: no test ever sends a real message.

const TZ = 'America/Detroit';
const ADMIN = 'https://pickleball.juncaj.net/admin';
const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);
const BASE_OPTS: TaskOptions = { tz: TZ, bookingLeadDays: 14, defaultDeadlineHours: 12, links: { admin: ADMIN, book: COURTRESERVE_BOOKING_URL, cancel: COURTRESERVE_CANCEL_URL } };
const ON: TaskOptions = { ...BASE_OPTS, cleanup: true };

function game(date: string, hour: number, minute: number, over: Partial<TaskSession> = {}): TaskSession {
  const [y, m, d] = date.split('-').map(Number);
  const start = dayAt(new Date(Date.UTC(y, m - 1, d, 17)).toISOString(), TZ, 0, hour, minute);
  return {
    id: `s-${date}-${hour}`,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 2 * HOUR).toISOString(),
    canceled: false,
    canceledAt: null,
    confirmedCount: 3,
    booked: true,
    bookedAt: null,
    cancellationDeadlineAt: new Date(start - 12 * HOUR).toISOString(),
    finalized: false,
    holiday: null,
    ...over,
  };
}

/** The Telegrams the clock would send at `iso` (what is due and not sent yet). */
function dueAt(iso: string, sessions: TaskSession[], o: TaskOptions = ON, marks: string[] = [], sent: string[] = []) {
  const now = at(iso);
  return dueAlerts(nextTasks(now, sessions, new Set(marks), o), now, new Set(sent)).map((a) => ({ id: a.id as string, text: a.text }));
}

describe('item 4: the cancel warning in three steps, from the game\'s own cancel-by', () => {
  // Tue Dec 8, 7:30 PM: cancel-by Tue 7:30 AM (12 hours before). Early Mon 7:30 AM, last call Mon 9:30 PM, follow-up Mon 10:00 PM.
  const tue730 = game('2026-12-08', 19, 30);
  const early = `Tue Dec 8, 7:30 PM: only 3 in. Cancel by Tue 7:30 AM to avoid the fee. Cancel court: ${COURTRESERVE_CANCEL_URL}`;

  it('7:30 PM game: early 24 hours before cancel-by, last call 10 hours before, the final call in place of the follow-up', () => {
    expect(dueAt('2026-12-07T12:29:00Z', [tue730]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
    expect(dueAt('2026-12-07T12:30:00Z', [tue730])).toEqual([{ id: 'cancel_early', text: early }]); // Mon 7:30 AM EST
    expect(dueAt('2026-12-08T02:30:00Z', [tue730]).filter((a) => a.id.startsWith('cancel'))).toEqual([{ id: 'cancel', text: `Last call. ${early}` }]); // Mon 9:30 PM
    // Zip 212: the follow-up would be due at 10:00 PM, when the final call goes: only the final call is sent.
    expect(dueAt('2026-12-08T03:00:00Z', [tue730], ON, [], [`${tue730.id}:cancel`]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
    expect(finalCallAlerts(at('2026-12-08T03:00:00Z'), [tue730], new Set(), ON).map((a) => a.text)).toEqual([
      `Final call. Tue Dec 8, 7:30 PM: only 3 in, court still booked. No 4th? Cancel by 7:30 AM tomorrow. Cancel court: ${COURTRESERVE_CANCEL_URL}`,
    ]);
  });

  it('10:00 AM game: cancel-by the night before (Mon 10:00 PM): early Sun 10:00 PM, last call Mon noon, follow-up Mon 12:30 PM', () => {
    const tue10 = game('2026-12-08', 10, 0, { confirmedCount: 2 });
    const words = `Tue Dec 8, 10:00 AM: only 2 in. Cancel by Mon 10:00 PM to avoid the fee. Cancel court: ${COURTRESERVE_CANCEL_URL}`;
    expect(dueAt('2026-12-07T03:00:00Z', [tue10])).toEqual([{ id: 'cancel_early', text: words }]); // Sun 10:00 PM
    expect(dueAt('2026-12-07T17:00:00Z', [tue10]).filter((a) => a.id.startsWith('cancel'))).toEqual([{ id: 'cancel', text: `Last call. ${words}` }]);
    expect(dueAt('2026-12-07T17:30:00Z', [tue10], ON, [], [`${tue10.id}:cancel`]).filter((a) => a.id.startsWith('cancel'))).toEqual([
      { id: 'cancel_followup', text: `Tue Dec 8, 10:00 AM: still only 2 in. Court canceled? Now cancel the game and text everyone: ${ADMIN}` },
    ]);
  });

  it('the game\'s own cancel-by (a time saved on the booking) moves every step with it', () => {
    const own = game('2026-12-08', 19, 30, { cancellationDeadlineAt: '2026-12-08T14:00:00Z' }); // Tue 9:00 AM
    expect(dueAt('2026-12-07T14:00:00Z', [own])[0].text).toContain('Cancel by Tue 9:00 AM to avoid the fee.');
    expect(dueAt('2026-12-08T04:00:00Z', [own]).map((a) => a.id)).toContain('cancel');
  });

  it('silent once canceled, back to 4 or more, the court marked canceled (no early or last), past the start, or never booked', () => {
    const canceled = { ...tue730, canceled: true, canceledAt: '2026-12-07T20:00:00Z' };
    for (const iso of ['2026-12-08T02:30:00Z', '2026-12-08T03:00:00Z']) {
      expect(dueAt(iso, [canceled]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
      expect(dueAt(iso, [{ ...tue730, confirmedCount: 4 }]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
      expect(dueAt(iso, [{ ...tue730, booked: false }]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
    }
    expect(dueAt('2026-12-08T02:30:00Z', [tue730], ON, [markKey(tue730.id, 'court_canceled')]).filter((a) => a.id.startsWith('cancel'))).toEqual([]);
    // The follow-up still asks (court canceled, game not canceled yet): that is its job.
    expect(dueAt('2026-12-08T03:00:00Z', [tue730], ON, [markKey(tue730.id, 'court_canceled')]).map((a) => a.id)).toEqual(['cancel_followup']);
    expect(dueAt('2026-12-09T01:00:00Z', [tue730])).toEqual([]);
    // Each step once: already sent, never again.
    expect(dueAt('2026-12-07T12:30:00Z', [tue730], ON, [], [`${tue730.id}:cancel_early`])).toEqual([]);
  });

  it('the switch off: exactly the old single warning and follow-up', () => {
    const off = dueAt('2026-12-08T02:30:00Z', [tue730], BASE_OPTS).filter((a) => a.id.startsWith('cancel'));
    expect(off).toEqual([{ id: 'cancel', text: `Tomorrow: only 3 players in. Cancel court: ${COURTRESERVE_CANCEL_URL}` }]);
    expect(dueAt('2026-12-07T12:30:00Z', [tue730], BASE_OPTS)).toEqual([]);
  });

  it('the clock\'s quick check wakes for the early step only with the switch on', () => {
    const s = { ...tue730 };
    expect(mayAlertSoon(s, 3, at('2026-12-07T12:31:00Z'), ON)).toBe(true);
    expect(mayAlertSoon(s, 3, at('2026-12-07T12:31:00Z'), BASE_OPTS)).toBe(false);
    expect(mayAlertSoon(s, 4, at('2026-12-07T12:31:00Z'), ON)).toBe(false);
  });

  it('the words: plain, no em dashes, Eastern 12-hour', () => {
    const t = cancelStepText('early', tue730.startsAt, 1, at('2026-12-08T12:30:00Z'), TZ, { cancel: 'C', admin: 'A' });
    expect(t).toBe('Tue Dec 8, 7:30 PM: only 1 in. Cancel by Tue 7:30 AM to avoid the fee. Cancel court: C');
    expect(cancelStepText('early', tue730.startsAt, 0, at('2026-12-08T12:30:00Z'), TZ, { cancel: 'C', admin: 'A' })).toContain('no one in');
    expect(t).not.toMatch(/—/);
  });
});

describe('items 2 and 5: no "no court yet" and no "finalize" Telegram (their Home cards stay)', () => {
  it('no court yet: the card is there, no alert', () => {
    const open = game('2026-12-08', 19, 30, { booked: false, confirmedCount: 4 });
    for (const iso of ['2026-12-08T13:00:00Z', '2026-12-08T12:00:00Z', '2026-12-07T19:30:00Z']) {
      const on = nextTasks(at(iso), [open], new Set(), ON);
      expect(on.flatMap((t) => t.alerts).filter((a) => a.id === 'nocourt')).toEqual([]);
    }
    const off = nextTasks(at('2026-12-08T13:00:00Z'), [open], new Set(), BASE_OPTS);
    expect(off.flatMap((t) => t.alerts).map((a) => a.id)).toContain('nocourt');
    expect(nextTasks(at('2026-12-08T13:00:00Z'), [open], new Set(), ON).map((t) => t.kind)).toEqual(off.map((t) => t.kind));
  });

  it('finalize: the card is there, no alert; the quick check never wakes after the start', () => {
    const played = game('2026-12-08', 19, 30, { confirmedCount: 4 });
    const iso = '2026-12-09T03:30:00Z'; // 10:30 PM
    const on = nextTasks(at(iso), [played], new Set(), ON);
    const off = nextTasks(at(iso), [played], new Set(), BASE_OPTS);
    expect(on.map((t) => t.kind)).toContain('finalize');
    expect(on.flatMap((t) => t.alerts).filter((a) => a.id === 'finalize')).toEqual([]);
    expect(off.flatMap((t) => t.alerts).map((a) => a.id)).toContain('finalize');
    expect(mayAlertSoon(played, 4, at(iso), ON)).toBe(false);
    expect(mayAlertSoon(played, 4, at(iso), BASE_OPTS)).toBe(true);
  });
});

describe('item 7: one message per game per clock run', () => {
  it('two pings for one game: the day and time once, then each on its own line; one ping is unchanged', () => {
    const s = game('2026-12-08', 19, 30).startsAt;
    expect(mergedText([{ startsAt: s, text: 'A' }], TZ)).toBe('A');
    expect(mergedText([{ startsAt: s, text: 'A: x' }, { startsAt: s, text: 'B' }], TZ)).toBe('Tue Dec 8, 7:30 PM, 2 things open:\nA: x\nB');
  });
});

describe('item 3: the drop rule', () => {
  it('pings only under 4', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(dropWorthPing)).toEqual([true, true, true, true, false, false, false]);
  });
});

describe('items 6, 8 and 9: the words', () => {
  it('the ready text and the Telegram, with no phone in either', () => {
    const start = '2026-12-11T00:30:00.000Z'; // Thu Dec 10, 7:30 PM EST
    expect(spotOpenedText('Rowan S.', 'The Cold Open', start, TZ)).toBe('Hi Rowan, a spot opened for The Cold Open on Thu Dec 10 at 7:30 PM, you’re in');
    const link = `${ADMIN}?spot=${spotParam('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')}`;
    expect(promotedMessage('Rowan', 'The Cold Open', start, TZ, link)).toBe(
      `The Cold Open: Rowan moved up from the waiting list into a spot.\nText to send: Hi Rowan, a spot opened for The Cold Open on Thu Dec 10 at 7:30 PM, you’re in\nOpen it in Messages: ${link}`,
    );
    expect(readSpotParam('11111111-1111-4111-8111-111111111111.22222222-2222-4222-8222-222222222222')).toEqual({
      tournamentId: '11111111-1111-4111-8111-111111111111',
      playerId: '22222222-2222-4222-8222-222222222222',
    });
    expect(readSpotParam('x.y')).toBeNull();
    expect(readSpotParam('(313) 555-0100')).toBeNull();
  });

  it('the two cards\' words', () => {
    expect(tourDoneWords('The Cold Open')).toEqual({ title: 'Cold Open', sub: 'Finalize winners and prizes' });
    expect(prizesOver({ prizeCents: 6000, ticketsCents: 4800, refunded: true })).toBe(true);
    expect(prizesOver({ prizeCents: 6000, ticketsCents: 4800, refunded: false })).toBe(false);
    expect(prizesOver({ prizeCents: 4800, ticketsCents: 4800, refunded: true })).toBe(false);
    expect(prizesOver({ prizeCents: 0, ticketsCents: 0, refunded: true })).toBe(false);
    expect(prizesOverWords(6000, 4850)).toEqual({ title: 'Prizes > tickets', lines: ['Prizes = $60', 'Tickets = $48.50'] });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The real server: a fake Telegram that records every message.
// ---------------------------------------------------------------------------------------------------------------------

const CRON = 'c'.repeat(40);
function telegramEnv(app: TestApp, sent: string[]) {
  app.env = {
    ...app.env,
    SITE_URL: 'https://pickleball.juncaj.net',
    CRON_SECRET: CRON,
    TELEGRAM_BOT_TOKEN: '123456:FAKE-test-token-never-real',
    TELEGRAM_CHAT_ID: '9988776655',
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).text);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  };
}
type Ctx = Awaited<ReturnType<typeof setupGroup>>;
async function connected(on = true) {
  const app = new TestApp();
  const sent: string[] = [];
  telegramEnv(app, sent);
  const ctx = await setupGroup(app);
  if (on) expect((await ctx.organizer.call('PUT', '/api/admin/alerts-cleanup-switch', { on: true })).status).toBe(200);
  const texts = async () => (await app.settle(), [...sent]);
  const clear = async () => (await app.settle(), (sent.length = 0));
  return { ctx, sent, texts, clear };
}
async function sessionOn(ctx: Ctx, date: string) {
  const d = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
  return d.sessions.find((x: any) => new Date(x.startsAt).toLocaleDateString('en-CA', { timeZone: TZ }) === date);
}
async function join(ctx: Ctx, id: string, names: string[]) {
  for (const n of names) expect((await (await playerPhone(ctx, n)).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
}
const out = async (ctx: Ctx, id: string, name: string) => (await playerPhone(ctx, name)).call('POST', `/api/sessions/${id}/withdraw`, {});
const tick = (ctx: Ctx) => ctx.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': CRON });

describe('item 3 on the real server: a drop pings only when it leaves the game under 4', () => {
  it('switch on: 5 to 4 says nothing, 4 to 3 pings; switch off: 5 to 4 pings as before', async () => {
    const { ctx, texts, clear } = await connected();
    const s = await sessionOn(ctx, '2026-10-29'); // Thu 8:00 PM
    await join(ctx, s.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery']);
    await clear();
    ctx.app.now = Date.parse(s.startsAt) - 30 * HOUR;
    await out(ctx, s.id, 'Emery'); // 5 to 4
    expect(await texts()).toEqual([]);
    await out(ctx, s.id, 'Devon'); // 4 to 3
    expect(await texts()).toEqual(['Devon dropped out of tomorrow’s 8:00 PM game (30 hrs before). 3 in now, under 4.']);

    const off = await connected(false);
    const s2 = await sessionOn(off.ctx, '2026-10-29');
    await join(off.ctx, s2.id, ['Alex', 'Blair', 'Casey', 'Devon', 'Emery']);
    await off.clear();
    off.ctx.app.now = Date.parse(s2.startsAt) - 30 * HOUR;
    await out(off.ctx, s2.id, 'Emery');
    expect(await off.texts()).toEqual(['Emery dropped out of tomorrow’s 8:00 PM game (30 hrs before). 4 in now.']);
  });
});

describe('item 7 on the real server: two pings for the same game on one clock run are ONE Telegram; dedupe and the hour cap still hold', () => {
  it('the night-before check and the last call land together: one message, both lines; the next run sends nothing', async () => {
    const { ctx, texts, clear } = await connected();
    const s = await sessionOn(ctx, '2026-10-29'); // Thu 8:00 PM EDT (Oct 30 00:00Z)
    await join(ctx, s.id, ['Blair', 'Casey', 'Devon']);
    const start = Date.parse(s.startsAt);
    // Cancel-by 15 hours before: its last call (10 hours before that) is due at the same moment as the night-before check (25 hours before).
    const r = await ctx.organizer.call('PUT', `/api/admin/sessions/${s.id}/booking`, { bookingStatus: 'booked', cancellationDeadlineAt: new Date(start - 15 * HOUR).toISOString() });
    expect(r.status, r.text).toBe(200);
    await clear();
    ctx.app.now = start - 25 * HOUR + MIN;
    expect((await tick(ctx)).status).toBe(200);
    const got = await texts();
    expect(got).toHaveLength(1);
    const lines = got[0].split('\n');
    expect(lines[0]).toBe('Thu Oct 29, 8:00 PM, 2 things open:');
    expect(got[0]).toContain('Last call. Thu Oct 29, 8:00 PM: only 3 in. Cancel by Thu 5:00 AM to avoid the fee.');
    expect(got[0]).toMatch(/3 players in, need a 4th/);
    const rows = ctx.app.db.raw.prepare("SELECT task, kind FROM task_log WHERE session_id = ? AND kind = 'sent' ORDER BY task").all(s.id) as { task: string; kind: string }[];
    expect(rows.map((x) => x.task)).toEqual(expect.arrayContaining(['cancel', 'night']));
    await clear();
    ctx.app.now += 5 * MIN;
    await tick(ctx);
    expect(await texts()).toEqual([]);
  });

  it('two different games due on the same run stay two messages', async () => {
    const { ctx, texts, clear } = await connected();
    const tue = await sessionOn(ctx, '2026-10-27'); // Tue 8:00 PM: cancel-by Tue 8:00 AM, last call Mon 10:00 PM
    const thu = await sessionOn(ctx, '2026-10-29');
    for (const s of [tue, thu]) await join(ctx, s.id, ['Blair', 'Casey', 'Devon']);
    await ctx.organizer.call('PUT', `/api/admin/sessions/${tue.id}/booking`, { bookingStatus: 'booked' });
    // Thu's cancel-by Tue 10:00 PM: its early step (24 hours before) is Mon 10:00 PM too.
    await ctx.organizer.call('PUT', `/api/admin/sessions/${thu.id}/booking`, { bookingStatus: 'booked', cancellationDeadlineAt: '2026-10-28T02:00:00.000Z' });
    await clear();
    ctx.app.now = Date.parse('2026-10-27T02:00:00.000Z') + MIN; // Mon 10:01 PM
    await tick(ctx);
    const got = await texts();
    expect(got).toHaveLength(2);
    // Zip 212: the Tue 8:00 PM game's 10:00 PM ping is the final call (it was the last call).
    expect(got.some((t) => t.startsWith('Final call. Tue Oct 27, 8:00 PM: only 3 in, court still booked. No 4th? Cancel by 8:00 AM tomorrow.'))).toBe(true);
    expect(got.some((t) => t.startsWith('Thu Oct 29, 8:00 PM: only 3 in. Cancel by Tue 10:00 PM'))).toBe(true);
    expect(got.every((t) => !t.includes('things open'))).toBe(true);
  });
});

describe('item 10: Not coming (Player left on the night) sends no drop Telegram and charges no late fee', () => {
  it('a late team marked Not coming: no Telegram, no credit or late-fee row, the books read zero', async () => {
    const ctx = await nightWorld(10, { format: 'doubles' });
    const sent: string[] = [];
    telegramEnv(ctx.app, sent);
    expect((await ctx.organizer.call('PUT', '/api/admin/alerts-cleanup-switch', { on: true })).status).toBe(200);
    await draftAndPublish(ctx);
    await ctx.app.settle();
    sent.length = 0;
    const ledger = () => Number((ctx.app.db.raw.prepare('SELECT COUNT(*) AS n FROM credit_ledger').get() as { n: number }).n);
    const lateDrops = () => Number((ctx.app.db.raw.prepare('SELECT COUNT(*) AS n FROM session_players WHERE late_drop_at IS NOT NULL').get() as { n: number }).n);
    const before = { ledger: ledger(), late: lateDrops() };
    ctx.app.now = START_MS + MIN;
    const tap = (body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, body);
    const t = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    const late = (t.day.teams as any[]).find((x) => x.seat === 2);
    expect((await tap({ action: 'late', unit: late.id })).status).toBe(200);
    ctx.app.now += 10 * MIN;
    const r = await tap({ action: 'notComing', unit: late.id });
    expect(r.status, r.text).toBe(200);
    await ctx.app.settle();
    expect(sent).toEqual([]);
    expect({ ledger: ledger(), late: lateDrops() }).toEqual(before);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Item 1: booking pings stay quiet while the CourtReserve calendar shows the game booked.
// ---------------------------------------------------------------------------------------------------------------------
const FAKE_FEED = 'https://calendar.example.test/fake.ics';
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const ev = (start: string, end: string, uid: string) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'LOCATION:Northville Pickleball Club', 'DESCRIPTION:Court #4', `UID:${uid}`, 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ical.net//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');

describe('item 1: booking pings are silent whenever the calendar shows the game booked', () => {
  async function calendarWorld(on: boolean) {
    const app = new TestApp();
    const sent: string[] = [];
    telegramEnv(app, sent);
    // Tue Nov 10, 8:00 to 10:00 PM Eastern: the game exactly 14 days after Tue Oct 27 (its booking day).
    const NOV10 = '2026-11-11T01:00:00.000Z';
    Object.assign(app.env, {
      COURTRESERVE_FEED_URL: FAKE_FEED,
      COURTRESERVE_FETCH: (async () => new Response(cal(ev(NOV10, '2026-11-11T03:00:00.000Z', 'CR_13765@900')), { status: 200 })) as typeof fetch,
    });
    const ctx = await setupGroup(app);
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    expect((await ctx.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
    if (on) expect((await ctx.organizer.call('PUT', '/api/admin/alerts-cleanup-switch', { on: true })).status).toBe(200);
    await tick(ctx);
    const row = app.db.raw.prepare('SELECT id, booking_status FROM sessions WHERE starts_at = ?').get(NOV10) as { id: string; booking_status: string } | undefined;
    expect(row?.booking_status).toBe('booked');
    // Alex sets it to Not booked by hand while the calendar still shows the booking (the hold): the gap this item closes.
    expect((await ctx.organizer.call('POST', `/api/admin/sessions/${row!.id}/court-status`, { status: 'not_booked' })).status).toBe(200);
    await tick(ctx);
    expect((app.db.raw.prepare('SELECT booking_status FROM sessions WHERE id = ?').get(row!.id) as { booking_status: string }).booking_status).toBe('needs_booking');
    await app.settle();
    sent.length = 0;
    return { ctx, sent, app };
  }

  it('switch on: no heads-up and no reminder on booking day for a game the calendar shows booked', async () => {
    const { ctx, sent, app } = await calendarWorld(true);
    for (const iso of ['2026-10-27T10:56:00.000Z', '2026-10-27T11:31:00.000Z']) {
      ctx.app.now = Date.parse(iso); // Tue 6:46 AM, then 7:31 AM
      await tick(ctx);
    }
    await app.settle();
    expect(sent.filter((t) => /Booking for Tue Nov 10/.test(t))).toEqual([]);
  });

  it('switch off: the same day sends the heads-up as before', async () => {
    const { ctx, sent, app } = await calendarWorld(false);
    ctx.app.now = Date.parse('2026-10-27T10:56:00.000Z');
    await tick(ctx);
    await app.settle();
    expect(sent.filter((t) => /Booking for Tue Nov 10/.test(t))).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Items 6 and 9 on the real server: the tournament line and a refund.
// ---------------------------------------------------------------------------------------------------------------------
const T_DATE = '2026-11-12';
const T_MORE = ['Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Kai', 'Lee', 'Lane', 'Morgan', 'Jordan', 'Avery', 'Rory', 'Shay', 'Toni', 'Uma'];
const SIXTEEN = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Kai', 'Lee', 'Rory', 'Shay', 'Toni', 'Uma'];
type TCtx = Ctx & { tid: string };

async function tourWorld(o: { on?: boolean; signUp: string[]; creditCents?: number }) {
  const app = new TestApp();
  const sent: string[] = [];
  telegramEnv(app, sent);
  const base = await setupGroup(app);
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  for (const [i, name] of T_MORE.entries()) expect((await base.organizer.call('POST', '/api/admin/players', { name, phone: `(313) 555-02${String(i).padStart(2, '0')}` })).status).toBe(200);
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  expect((await base.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
  if (o.on !== false) expect((await base.organizer.call('PUT', '/api/admin/alerts-cleanup-switch', { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', {
    name: 'The Cold Open',
    dates: ['2026-11-03', '2026-11-05', '2026-11-10', T_DATE, '2026-11-17'],
    ticketCents: 1600,
    creditCents: o.creditCents ?? 1400,
    visibility: 'all',
  });
  expect(created.status, created.text).toBe(200);
  const ctx: TCtx = { ...base, byName, players, tid: created.data.id };
  for (const name of o.signUp) {
    const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates: [T_DATE] });
    expect(r.status, r.text).toBe(200);
  }
  expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: T_DATE })).status).toBe(200);
  await app.settle();
  sent.length = 0;
  return { ctx, sent, app };
}
const tLock = async (ctx: TCtx, name: string, intent: 'lock' | 'hold' = 'lock') =>
  (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent, priceCents: 1600 });
const tAnswer = (ctx: TCtx, name: string, action: 'confirm' | 'take_off') => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName[name], action });
async function tPay(ctx: TCtx, name: string) {
  const r = await tLock(ctx, name);
  expect(r.status, r.text).toBe(200);
  if (r.data.dueCents > 0) {
    expect((await (await playerPhone(ctx, name)).call('POST', '/api/tournament/paid', { tournamentId: ctx.tid, cents: r.data.dueCents })).status).toBe(200);
    expect((await tAnswer(ctx, name, 'confirm')).status).toBe(200);
  }
}
function tPot(ctx: TCtx, name: string): number {
  const row = ctx.app.db.raw
    .prepare(`SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL`)
    .get(ctx.byName[name]) as { c: number };
  return Number(row.c);
}
async function tCredit(ctx: TCtx, name: string, cents: number) {
  const r = await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: tPot(ctx, name) });
  expect(r.status, r.text).toBe(200);
}
const tBackOut = async (ctx: TCtx, name: string) => (await playerPhone(ctx, name)).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid });
const tDash = async (ctx: TCtx) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;

describe('item 6: a paid player moves up from the tournament line: ONE Telegram with the text to send, never a phone number', () => {
  async function fullWithMorganInLine(on: boolean) {
    const w = await tourWorld({ on, signUp: [...SIXTEEN, 'Morgan'] });
    for (const n of SIXTEEN) await tPay(w.ctx, n);
    await tCredit(w.ctx, 'Morgan', 1600);
    expect((await (await playerPhone(w.ctx, 'Morgan')).call('POST', '/api/tournament/waitlist', { tournamentId: w.ctx.tid })).data.result).toBe('waitlist');
    expect((await tLock(w.ctx, 'Morgan', 'hold')).data).toMatchObject({ result: 'held', place: 'line' });
    await w.app.settle();
    w.sent.length = 0;
    return w;
  }

  it('Blair backs out: Morgan (paid, first in line) gets the spot and Alex gets the ready-to-paste text with a link to Messages', async () => {
    const { ctx, sent, app } = await fullWithMorganInLine(true);
    ctx.app.advance(60_000);
    expect((await tBackOut(ctx, 'Blair')).status).toBe(200);
    await app.settle();
    expect(sent).toHaveLength(1);
    const [head, ready, open] = sent[0].split('\n');
    expect(head).toBe('The Cold Open: Morgan moved up from the waiting list into a spot.');
    expect(ready).toBe('Text to send: Hi Morgan, a spot opened for The Cold Open on Thu Nov 12 at 7:30 PM, you’re in');
    expect(open).toMatch(/^Open it in Messages$/);
    // The link sits on the words (a Telegram link), and it is the organizer's own page with the two ids, nothing else.
    expect(withoutIds(sent[0])).not.toMatch(/555|313/);
    // Each move up is told once: the same back-out answered again sends nothing more.
    await tBackOut(ctx, 'Blair');
    await app.settle();
    expect(sent).toHaveLength(1);
  }, 120_000);

  it('switch off: the same move sends nothing', async () => {
    const { ctx, sent, app } = await fullWithMorganInLine(false);
    ctx.app.advance(60_000);
    expect((await tBackOut(ctx, 'Blair')).status).toBe(200);
    await app.settle();
    expect(sent).toEqual([]);
  }, 120_000);
});

describe('item 9: after a refund, prizes over the ticket money show on the organizer\'s view (a card only, nothing moves)', () => {
  it('8 paid at $16, champion prize $50 each ($100): fine at Tickets $112; one backs out (refund as credit), Tickets $96, and the card shows', async () => {
    // Alex (Dec 5): the card says the same kind of number as the Prizes sheet: the tickets expected (never under 6 players, or the saved Expect).
    const eight = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy'];
    const { ctx } = await tourWorld({ signUp: eight, creditCents: 5000 });
    for (const n of eight) await tPay(ctx, n);
    const before = (await tDash(ctx)).tournament;
    expect(before.money.ticketsCents).toBe(11200);
    expect(before.prizesOver).toBeUndefined();
    const potBefore = tPot(ctx, 'Indy');
    ctx.app.advance(60_000);
    expect((await tBackOut(ctx, 'Indy')).status).toBe(200);
    const after = (await tDash(ctx)).tournament;
    expect(after.closed).toBe(false);
    expect(after.money.ticketsCents).toBe(9600);
    expect(after.prizesOver).toEqual({ prizeCents: 10000, ticketsCents: 9600 });
    // A warning only: the refund is the back-out's own credit, nothing else moved.
    expect(tPot(ctx, 'Indy') - potBefore).toBe(1600);
  }, 120_000);

  it('4 paid: the expected tickets stay at 6 players ($80), so a back-out with $60 of prizes shows no card', async () => {
    const four = ['Blair', 'Casey', 'Devon', 'Emery'];
    const { ctx } = await tourWorld({ signUp: four, creditCents: 3000 });
    for (const n of four) await tPay(ctx, n);
    ctx.app.advance(60_000);
    await tBackOut(ctx, 'Emery');
    const after = (await tDash(ctx)).tournament;
    expect(after.money.ticketsCents).toBe(8000);
    expect(after.prizesOver).toBeUndefined();
  }, 120_000);

  it('switch off: never on the view', async () => {
    const four = ['Blair', 'Casey', 'Devon', 'Emery'];
    const { ctx } = await tourWorld({ on: false, signUp: four, creditCents: 3000 });
    for (const n of four) await tPay(ctx, n);
    ctx.app.advance(60_000);
    await tBackOut(ctx, 'Emery');
    expect((await tDash(ctx)).tournament.prizesOver).toBeUndefined();
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// The preview's "123" stages (Tournament test page), with the preview's fixed names only.
// ---------------------------------------------------------------------------------------------------------------------
describe('zip 123: the preview stages open on the two new cards', () => {
  const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
  async function previewWorld() {
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    const stage = async (s: string) => {
      const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
      expect(r.status, r.text).toBe(200);
    };
    const dash = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
    return { stage, dash };
  }
  it('zip123_done: switch on, every score in, not ended', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip123_done');
    const d = await dash();
    expect(d.alertsCleanup).toBe(true);
    expect(d.tournament.end).toBeTruthy();
    expect(d.tournament.status).not.toBe('ended');
  }, 120_000);
  it('zip123_prizes: switch on, prizes over the ticket money after a real take off', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip123_prizes');
    const d = await dash();
    expect(d.alertsCleanup).toBe(true);
    expect(d.tournament.prizesOver).toBeDefined();
    expect(d.tournament.prizesOver.ticketsCents).toBe(d.tournament.money.ticketsCents);
    expect(d.tournament.prizesOver.prizeCents).toBeGreaterThan(d.tournament.prizesOver.ticketsCents);
  }, 120_000);
});
