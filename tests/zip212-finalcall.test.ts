// Zip 212 (🎾212.finalcall): one last Telegram to cancel the court, the evening Alex can still act. The rules, then the real server with a
// fake calendar and a fake Telegram. Made-up names only; nothing is ever sent.
import { describe, expect, it } from 'vitest';
import { calendarBookedGames, crAlerts, courtIssues, NO_MARKS, syncPlan, type CrEvent, type CrGame, type CrInput } from '../shared/courtReserve';
import { cancelByWhenRead, finalCallText } from '../shared/finalCall';
import { COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL } from '../shared/settings';
import { dayAt, dueAlerts, finalCallAlerts, finalCallDue, markKey, mayAlertSoon, nextTasks, type TaskOptions, type TaskSession } from '../shared/tasks';
import { formatDateTime, TIMEZONE_OPTIONS } from '../shared/time';
import { HOUR, playerPhone, sentText, setupGroup, TestApp } from './harness';

const TZ = 'America/Detroit';
const ADMIN = 'https://pickleball.juncaj.net/admin';
const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);
const OPTS: TaskOptions = { tz: TZ, bookingLeadDays: 14, defaultDeadlineHours: 12, links: { admin: ADMIN, book: COURTRESERVE_BOOKING_URL, cancel: COURTRESERVE_CANCEL_URL } };
const ON: TaskOptions = { ...OPTS, cleanup: true };
const NONE = new Set<string>();

/** A booked game, 3 in, on a date like "2026-12-31" at an Eastern clock time. */
function game(date: string, hour: number, minute = 0, over: Partial<TaskSession> = {}): TaskSession {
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
/** "Wed, Dec 30, 10:00 PM" for when a game's final call is due. */
const due = (s: TaskSession, marks = NONE, o = ON) => {
  const ms = finalCallDue(s, marks, o);
  return ms === null ? null : formatDateTime(new Date(ms).toISOString(), TZ).replace(/[  ]/g, ' ');
};
/** Every Telegram the clock would send for these games, every 5 minutes, as "<when> <id>". */
function sweep(sessions: TaskSession[], from: string, to: string, o: TaskOptions = ON, marks: ReadonlySet<string> = NONE) {
  const sent = new Set<string>();
  const log: string[] = [];
  for (let t = at(from); t < at(to); t += 5 * MIN) {
    for (const a of dueAlerts([{ alerts: finalCallAlerts(t, sessions, marks, o) }, ...nextTasks(t, sessions, marks, o)], t, sent)) {
      sent.add(a.key);
      log.push(`${formatDateTime(new Date(t).toISOString(), TZ).replace(/[  ]/g, ' ')} ${a.id}`);
    }
  }
  return log;
}

describe('when the final call is due: 10:00 PM, or 2 hours before cancel-by, whichever comes first', () => {
  it.each([
    ['2:00 PM', 14, 0, 'Wed, Dec 30, 10:00 PM'],
    ['7:30 PM', 19, 30, 'Wed, Dec 30, 10:00 PM'],
    ['9:00 AM', 9, 0, 'Wed, Dec 30, 7:00 PM'],
    ['10:00 AM', 10, 0, 'Wed, Dec 30, 8:00 PM'],
    ['11:00 AM', 11, 0, 'Wed, Dec 30, 9:00 PM'],
    ['12:00 PM', 12, 0, 'Wed, Dec 30, 10:00 PM'],
  ])('a %s game on Thu Dec 31', (_name, h, m, want) => {
    expect(due(game('2026-12-31', h, m))).toBe(want);
  });

  it('a late evening cancel-by never goes after 10:00 PM, and a saved cancel-by is the one used', () => {
    expect(due(game('2026-12-31', 9, 0, { cancellationDeadlineAt: '2027-01-01T04:30:00Z' }))).toBe('Thu, Dec 31, 9:30 PM'); // 11:30 PM Thu: 2 hours before
    expect(due(game('2026-12-31', 9, 0, { cancellationDeadlineAt: '2027-01-01T05:00:00Z' }))).toBe('Thu, Dec 31, 10:00 PM'); // midnight
    expect(due(game('2026-12-31', 14, 0, { cancellationDeadlineAt: '2026-12-30T23:00:00Z' }))).toBe('Wed, Dec 30, 4:00 PM'); // 6:00 PM Wed
  });

  it('both clock change weekends: the same wall clock times', () => {
    expect(due(game('2026-11-01', 14))).toBe('Sat, Oct 31, 10:00 PM'); // fall back overnight
    expect(due(game('2026-11-01', 10))).toBe('Sat, Oct 31, 9:00 PM'); // cancel-by is 12 real hours before: 11:00 PM Sat that night
    expect(due(game('2027-03-14', 14))).toBe('Sat, Mar 13, 10:00 PM'); // spring forward
    expect(due(game('2027-03-14', 19, 30))).toBe('Sat, Mar 13, 10:00 PM');
  });
});

describe('who gets it', () => {
  const thu = game('2026-12-31', 14);
  const at10 = at('2026-12-31T03:00:00Z'); // Wed 10:00 PM

  it('the message', () => {
    expect(finalCallAlerts(at10, [thu], NONE, ON)).toEqual([
      {
        key: `${thu.id}:cr_final`,
        id: 'cr_final',
        dueMs: at10,
        text: `Final call. Thu Dec 31, 2:00 PM: only 3 in, court still booked. No 4th? Cancel by 2:00 AM tonight. Cancel court: ${COURTRESERVE_CANCEL_URL}`,
      },
    ]);
    const canceled = finalCallAlerts(at10, [{ ...thu, canceled: true, canceledAt: '2026-12-29T20:00:00Z' }], NONE, { ...ON, onCalendar: new Set([thu.id]) });
    expect(canceled[0].text).toBe(`Final call. Thu Dec 31, 2:00 PM: game canceled, court still booked. Cancel by 2:00 AM tonight. Cancel court: ${COURTRESERVE_CANCEL_URL}`);
    expect(canceled[0].canceledGame).toBe(true);
    expect(finalCallText({ startsAt: thu.startsAt, inCount: 0, canceled: false, deadlineMs: at('2026-12-31T07:00:00Z'), nowMs: at10, tz: TZ, cancelUrl: 'C' })).toContain('no one in, court still booked.');
  });

  it('tonight, today, tomorrow: by when it is read', () => {
    expect(cancelByWhenRead(at('2026-12-31T07:00:00Z'), at10, TZ)).toBe('2:00 AM tonight');
    expect(cancelByWhenRead(at('2026-12-31T12:30:00Z'), at10, TZ)).toBe('7:30 AM tomorrow');
    expect(cancelByWhenRead(at('2026-12-31T02:00:00Z'), at('2026-12-31T00:00:00Z'), TZ)).toBe('9:00 PM tonight');
    expect(cancelByWhenRead(at('2026-12-31T16:00:00Z'), at('2026-12-31T14:00:00Z'), TZ)).toBe('11:00 AM today');
    expect(cancelByWhenRead(at('2026-12-31T05:00:00Z'), at10, TZ)).toBe('12:00 AM tonight');
  });

  it('nothing once a 4th is in, finalized, never booked, or started', () => {
    for (const over of [{ confirmedCount: 4 }, { finalized: true }, { booked: false }]) expect(due({ ...thu, ...over })).toBeNull();
    expect(finalCallAlerts(at('2026-12-31T08:00:00Z'), [thu], NONE, ON)).toEqual([]); // past cancel-by
    expect(sweep([{ ...thu, confirmedCount: 4 }], '2026-12-30T17:00:00Z', '2026-12-31T19:00:00Z').filter((l) => l.endsWith('cr_final'))).toEqual([]);
  });

  it('the court: the calendar wins over the "Court canceled" tap; with no calendar the tap counts, and a canceled game gets none', () => {
    const tapped = new Set([markKey(thu.id, 'court_canceled')]);
    // Canceled in CourtReserve (the sync sets Not booked and the calendar shows nothing): nothing.
    expect(due({ ...thu, booked: false }, NONE, { ...ON, onCalendar: NONE })).toBeNull();
    // Tapped, but the calendar still shows the booking: it goes.
    expect(due(thu, tapped, { ...ON, onCalendar: new Set([thu.id]) })).toBe('Wed, Dec 30, 10:00 PM');
    // Tapped and the calendar shows nothing, or there is no calendar: nothing.
    expect(due(thu, tapped, { ...ON, onCalendar: NONE })).toBeNull();
    expect(due(thu, tapped)).toBeNull();
    // A canceled game keeps Booked on the site, so only the calendar can say its court is still booked.
    const canceled = { ...thu, canceled: true, canceledAt: '2026-12-29T20:00:00Z' };
    expect(due(canceled, NONE, { ...ON, onCalendar: NONE })).toBeNull();
    expect(due(canceled, NONE, { ...ON, onCalendar: new Set([thu.id]) })).toBe('Wed, Dec 30, 10:00 PM');
    expect(due(canceled)).toBeNull();
  });

  it('a game canceled, or a court booked, after the final-call time gets none', () => {
    expect(due({ ...thu, canceled: true, canceledAt: '2026-12-31T03:05:00Z' }, NONE, { ...ON, onCalendar: new Set([thu.id]) })).toBeNull();
    expect(due({ ...thu, bookedAt: '2026-12-31T03:05:00Z' })).toBeNull();
  });
});

describe('other cancel pings close to it: only the final call', () => {
  const cancels = (l: string) => / (cancel|cancel_early|cancel_followup|cr_final)$/.test(l);
  const run = (s: TaskSession, from = '2026-12-29T00:00:00Z', to = '2027-01-01T00:00:00Z', o = ON) => sweep([s], from, to, o).filter(cancels);

  it('7:30 PM: the follow-up is exactly 10:00 PM, so only the final call', () => {
    expect(run(game('2026-12-31', 19, 30))).toEqual(['Wed, Dec 30, 7:30 AM cancel_early', 'Wed, Dec 30, 9:30 PM cancel', 'Wed, Dec 30, 10:00 PM cr_final']);
  });

  it('8:00 PM: the last call is exactly 10:00 PM too, so only the final call (and no follow-up at 10:30)', () => {
    expect(run(game('2026-12-31', 20))).toEqual(['Wed, Dec 30, 8:00 AM cancel_early', 'Wed, Dec 30, 10:00 PM cr_final']);
  });

  it('7:00 PM: the 9:30 PM follow-up is 30 minutes before, so only the final call', () => {
    expect(run(game('2026-12-31', 19))).toEqual(['Wed, Dec 30, 7:00 AM cancel_early', 'Wed, Dec 30, 9:00 PM cancel', 'Wed, Dec 30, 10:00 PM cr_final']);
  });

  it('8:30 PM: the final call at 10:00, then no last call at 10:30 and no follow-up at 11:00', () => {
    expect(run(game('2026-12-31', 20, 30))).toEqual(['Wed, Dec 30, 8:30 AM cancel_early', 'Wed, Dec 30, 10:00 PM cr_final']);
    expect(run(game('2026-12-31', 20, 30), '2026-12-29T00:00:00Z', '2027-01-01T00:00:00Z', OPTS)).toEqual(['Wed, Dec 30, 10:00 PM cr_final']);
  });

  it('a final call that went on a drop message counts too; one that never went holds nothing back', () => {
    const s = game('2026-12-31', 20, 30);
    const at1030 = at('2026-12-31T03:30:00Z'); // Wed 10:30 PM, this game's last call
    const tasks = nextTasks(at1030, [s], NONE, ON);
    expect(dueAlerts(tasks, at1030, new Set([`${s.id}:cr_final`])).map((a) => a.id)).toEqual([]);
    expect(dueAlerts(tasks, at1030, NONE).map((a) => a.id)).toEqual(['cancel']);
  });

  it('the clock catching up, both due on one run: only the final call', () => {
    const s = game('2026-12-31', 19, 30); // last call 9:30, final call 10:00
    const t = at('2026-12-31T03:05:00Z');
    expect(dueAlerts([{ alerts: finalCallAlerts(t, [s], NONE, ON) }, ...nextTasks(t, [s], NONE, ON)], t, NONE).map((a) => a.id)).toEqual(['cr_final']);
  });

  it('morning games: their earlier pings keep their times', () => {
    expect(run(game('2026-12-31', 9))).toEqual(['Tue, Dec 29, 9:00 PM cancel_early', 'Wed, Dec 30, 11:00 AM cancel', 'Wed, Dec 30, 11:30 AM cancel_followup', 'Wed, Dec 30, 7:00 PM cr_final']);
    expect(run(game('2026-12-31', 12))).toContain('Wed, Dec 30, 2:30 PM cancel_followup');
  });

  it('with Alerts cleanup off too', () => {
    expect(run(game('2026-12-31', 19, 30), '2026-12-29T00:00:00Z', '2027-01-01T00:00:00Z', OPTS)).toEqual(['Wed, Dec 30, 9:30 PM cancel', 'Wed, Dec 30, 10:00 PM cr_final']);
  });

  it('a 4th in: nothing at all; a court canceled in the calendar: nothing at all', () => {
    expect(run(game('2026-12-31', 19, 30, { confirmedCount: 4 }))).toEqual([]);
    expect(run(game('2026-12-31', 19, 30, { booked: false }))).toEqual([]);
  });
});

describe('the clock\'s quick check never skips a final call', () => {
  it('every start time, saved cancel-by and zone, across both clock changes', { timeout: 60_000 }, () => {
    let seed = 11;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
    let checked = 0;
    for (let i = 0; i < 300; i++) {
      const tz = pick(TIMEZONE_OPTIONS).value;
      const o: TaskOptions = { ...ON, tz };
      const base = Date.parse(`${pick(['2026-11-01', '2027-03-14', '2027-11-07', '2026-12-31'])}T17:00:00Z`);
      const start = dayAt(new Date(base).toISOString(), tz, pick([0, 1]), pick([6, 9, 10, 11, 12, 13, 14, 17, 19, 20, 21, 23]), pick([0, 30]));
      const canceled = rand() < 0.3;
      const s: TaskSession = {
        ...game('2026-12-31', 14),
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + 2 * HOUR).toISOString(),
        cancellationDeadlineAt: rand() < 0.3 ? new Date(start - pick([3, 6, 24, 40]) * HOUR).toISOString() : null,
        canceled,
        booked: rand() < 0.8,
      };
      const onCalendar = new Set(rand() < 0.5 ? [s.id] : []);
      for (let now = start - 72 * HOUR; now < start; now += 5 * MIN) {
        const due = dueAlerts([{ alerts: finalCallAlerts(now, [s], NONE, { ...o, onCalendar }) }], now, NONE);
        if (due.length === 0) continue;
        checked++;
        expect({ tz, now: new Date(now).toISOString(), s, quick: mayAlertSoon(s, 3, now, o) && mayAlertSoon(s, null, now, o) }).toMatchObject({ quick: true });
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('the calendar side', () => {
  const NOW = at('2026-12-30T17:00:00Z');
  const start = '2026-12-31T19:00:00.000Z'; // Thu 2:00 PM
  const end = '2026-12-31T21:00:00.000Z';
  const ev: CrEvent = { uid: 'u1', start, end, courts: [4] };
  const g = (id: string, over: Partial<CrGame> = {}): CrGame => ({ id, startsAt: start, endsAt: end, canceled: false, booked: true, court: 4, inCount: 3, ...over });
  const input = (games: CrGame[], over: Partial<CrInput> = {}): CrInput => ({ nowMs: NOW, tz: TZ, events: [ev], games, tours: [], marks: NO_MARKS, ...over });

  it('which games still have a court', () => {
    expect([...calendarBookedGames(input([g('a')]))]).toEqual(['a']);
    expect([...calendarBookedGames(input([g('a', { canceled: true })]))]).toEqual(['a']);
    expect([...calendarBookedGames(input([g('a', { canceled: true })], { events: [] }))]).toEqual([]);
    // Another game that day has the booking: the canceled one does not.
    expect([...calendarBookedGames(input([g('live'), g('gone', { canceled: true, startsAt: '2026-12-31T20:00:00.000Z' })]))]).toEqual(['live']);
    // A tournament night's bookings are the tournament's.
    expect([...calendarBookedGames(input([g('a', { canceled: true })], { tours: [{ id: 't', name: 'T', date: '2026-12-31', planEndMin: null }] }))]).toEqual([]);
    // One booking, two canceled games: one of them.
    expect(calendarBookedGames(input([g('a', { canceled: true }), g('b', { canceled: true, startsAt: '2026-12-31T23:00:00.000Z' })])).size).toBe(1);
  });

  const pings = (i: CrInput) => crAlerts(i, syncPlan(i), courtIssues(i), { bookings: 'B' }).map((a) => a.task);
  const canceled = g('a', { canceled: true, canceledAt: '2026-12-30T16:00:00.000Z' });

  it('"canceled, court still booked" still goes hours before the final call, waits around it, and stays quiet once it went', () => {
    expect(pings(input([canceled]))).toEqual(['cr_cxl']);
    expect(pings(input([canceled], { nowMs: at('2026-12-31T02:30:00Z') }))).toEqual([]); // 9:30 PM
    expect(pings(input([canceled], { nowMs: at('2026-12-31T03:00:00Z') }))).toEqual([]);
    // Once it went, no first ping. (The 8:00 PM reminder was already sent at its own time: its claim stops a repeat.)
    expect(pings(input([canceled], { nowMs: at('2026-12-31T04:00:00Z'), finalCalled: new Set(['a']) }))).toEqual(['cr_cxl18']);
    // It never went (say a failed send): the ping goes as before.
    expect(pings(input([canceled], { nowMs: at('2026-12-31T04:00:00Z') }))).toEqual(['cr_cxl', 'cr_cxl18']);
    // Canceled after the final-call time: the ping covers it, at once.
    expect(pings(input([{ ...canceled, canceledAt: '2026-12-31T03:05:00.000Z' }], { nowMs: at('2026-12-31T03:10:00Z') }))).toEqual(['cr_cxl']); // canceled after 8:00 PM: no 18 hour repeat
  });

  it('the 18 hour reminder keeps its own time unless it is within 30 minutes of the final call', () => {
    // 2:00 PM game: the reminder is Wed 8:00 PM, 2 hours before the final call.
    expect(pings(input([canceled], { nowMs: at('2026-12-31T01:00:00Z') }))).toEqual(['cr_cxl', 'cr_cxl18']);
    // 4:00 PM game: the reminder is exactly 10:00 PM: only the final call.
    const four = { ...canceled, startsAt: '2026-12-31T21:00:00.000Z', endsAt: '2026-12-31T23:00:00.000Z' };
    const i = input([four], { nowMs: at('2026-12-31T03:00:00Z'), events: [{ ...ev, start: four.startsAt, end: four.endsAt }] });
    expect(pings(i)).toEqual([]);
    expect(pings({ ...i, nowMs: at('2026-12-31T05:00:00Z'), finalCalled: new Set(['a']) })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The real server: a fake calendar and a fake Telegram.
// ---------------------------------------------------------------------------------------------------------------------

const CRON = 'z'.repeat(40);
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const vevent = (start: string, end: string) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'DESCRIPTION:Court #4', 'UID:CR_13765@212', 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');
// Tue Oct 27, 8:00 to 10:00 PM Eastern: cancel-by Tue 8:00 AM, final call Mon 10:00 PM.
const TUE = '2026-10-28T00:00:00.000Z';
const TUE_END = '2026-10-28T02:00:00.000Z';
// A second booking the same week, so the fake calendar is never empty (an empty one is a broken read).
const THU = vevent('2026-10-30T00:00:00.000Z', '2026-10-30T02:00:00.000Z');
const TEN_PM = at('2026-10-27T02:00:00.000Z');
const BOOKED = cal(vevent(TUE, TUE_END), THU);
const NOT_BOOKED = cal(THU);
const FINAL = `Final call. Tue Oct 27, 8:00 PM: only 3 in, court still booked. No 4th? Cancel by 8:00 AM tomorrow. Cancel court: ${COURTRESERVE_CANCEL_URL}`;

async function world(names = ['Blair', 'Casey', 'Devon']) {
  const app = new TestApp();
  const sent: string[] = [];
  const feed = { body: BOOKED };
  Object.assign(app.env, {
    SITE_URL: 'https://pickleball.juncaj.net',
    CRON_SECRET: CRON,
    COURTRESERVE_FEED_URL: 'https://calendar.example.test/fake.ics',
    COURTRESERVE_FETCH: (async () => new Response(feed.body, { status: 200 })) as typeof fetch,
    TELEGRAM_BOT_TOKEN: '123456:FAKE-test-token-never-real',
    TELEGRAM_CHAT_ID: '9988776655',
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      sent.push(sentText(JSON.parse(String(init.body))));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  const w = await setupGroup(app);
  for (const path of ['/api/admin/courtreserve-switch', '/api/admin/alerts-cleanup-switch']) expect((await w.organizer.call('PUT', path, { on: true })).status).toBe(200);
  const tick = async (nowMs: number) => {
    app.now = nowMs;
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': CRON });
    await app.settle();
    expect(r.status).toBe(200);
  };
  /** What was sent since the last look. */
  const got = async () => (await app.settle(), sent.splice(0));
  // Monday noon: the clock reads the calendar (Tue and Thu get Booked), then the players join.
  await tick(app.now);
  const id = (await app.db.prepare('SELECT id FROM sessions WHERE starts_at = ?').bind(TUE).first<{ id: string }>())!.id;
  const join = async (name: string) => expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
  for (const n of names) await join(n);
  const drop = async (name: string) => expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${id}/withdraw`, {})).status).toBe(200);
  await got();
  return { ...w, app, feed, tick, got, join, drop, id };
}
const about8pm = (list: string[]) => list.filter((t) => t.includes('Oct 27') || t.includes('tomorrow’s 8:00 PM'));

describe('the real clock', () => {
  it('10:00 PM, 3 in, court booked: one message, and running again sends nothing', async () => {
    const w = await world();
    await w.tick(TEN_PM - 5 * MIN);
    expect(about8pm(await w.got())).toEqual([]);
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([FINAL]);
    await w.tick(TEN_PM);
    await w.tick(TEN_PM + 5 * MIN);
    await w.tick(TEN_PM + 30 * MIN);
    expect(about8pm(await w.got())).toEqual([]);
  });

  it('a 4th joins before 10:00 PM: nothing', async () => {
    const w = await world();
    await w.join('Emery');
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([]);
  });

  it('the court is canceled in CourtReserve before 10:00 PM: nothing', async () => {
    const w = await world();
    w.feed.body = NOT_BOOKED;
    await w.tick(TEN_PM);
    expect((await w.got()).filter((t) => t.startsWith('Final call'))).toEqual([]);
  });

  it('"Court canceled" tapped but the calendar still shows the booking: it still goes', async () => {
    const w = await world();
    w.app.now = TEN_PM - HOUR;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.id}/task-mark`, { mark: 'court_canceled' })).status).toBe(200);
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([FINAL]);
  });

  it('game canceled on the site at 9:50 PM, court still booked: one message, at 10:00 PM', async () => {
    const w = await world();
    w.app.now = TEN_PM - 10 * MIN;
    const r = await w.organizer.call('POST', `/api/admin/sessions/${w.id}/decision`, { decision: 'cancel', confirm: true, reason: null });
    expect(r.status, r.text).toBe(200);
    await w.got();
    await w.tick(TEN_PM - 5 * MIN);
    expect((await w.got()).filter((t) => t.includes('Oct 27'))).toEqual([]);
    await w.tick(TEN_PM);
    expect((await w.got()).filter((t) => t.includes('Oct 27'))).toEqual([`Final call. Tue Oct 27, 8:00 PM: game canceled, court still booked. Cancel by 8:00 AM tomorrow. Cancel court: ${COURTRESERVE_CANCEL_URL}`]);
    await w.tick(TEN_PM + 5 * MIN);
    await w.tick(TEN_PM + 90 * MIN);
    expect((await w.got()).filter((t) => t.includes('Oct 27'))).toEqual([]);
  });

  it('a drop after 10:00 PM that leaves 3: the drop message gives cancel-by and the link, and no final call follows', async () => {
    const w = await world(['Blair', 'Casey', 'Devon', 'Emery']);
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([]);
    w.app.now = TEN_PM + 20 * MIN;
    await w.drop('Emery');
    expect(await w.got()).toEqual([`Emery dropped out of tomorrow’s 8:00 PM game (21 hrs before). 3 in now, under 4. Cancel by 8:00 AM tomorrow. Cancel court: ${COURTRESERVE_CANCEL_URL}`]);
    await w.tick(TEN_PM + 25 * MIN);
    expect(about8pm(await w.got())).toEqual([]);
    // Back in and out again: once per game, so this drop is the plain message.
    w.app.now = TEN_PM + 30 * MIN;
    await w.join('Emery');
    await w.got();
    w.app.now = TEN_PM + 35 * MIN;
    await w.drop('Emery');
    const again = await w.got();
    expect(again).toHaveLength(1);
    expect(again[0]).toContain('Emery dropped out');
    expect(again[0]).not.toContain('Cancel court');
  });

  it('a drop before 10:00 PM: the drop message as before, then the final call', async () => {
    const w = await world(['Blair', 'Casey', 'Devon', 'Emery']);
    w.app.now = TEN_PM - HOUR;
    await w.drop('Emery');
    expect(await w.got()).toEqual(['Emery dropped out of tomorrow’s 8:00 PM game (23 hrs before). 3 in now, under 4.']);
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([FINAL]);
  });

  it.each([
    [1, ['Blair']],
    [2, ['Blair', 'Casey']],
    [3, ['Blair', 'Casey', 'Devon']],
  ])('%i in, he cancels the court after the final call: "Court is gone", and nothing more about this game', async (n, names) => {
    const w = await world(names);
    await w.tick(TEN_PM);
    expect(about8pm(await w.got())).toEqual([FINAL.replace('only 3 in', `only ${n} in`)]);
    w.feed.body = NOT_BOOKED;
    await w.tick(TEN_PM + 30 * MIN);
    expect(about8pm(await w.got())).toEqual([`Court is gone for Tue Oct 27, ${n} in. CourtReserve no longer shows the booking. Keep the game or cancel it on Home.`]);
    // Every half hour to past the start: no last call, no follow-up, no "cancel the game" reminder, no repeat.
    for (let t = TEN_PM + HOUR; t <= at('2026-10-28T01:00:00Z'); t += 30 * MIN) {
      await w.tick(t);
      expect(about8pm(await w.got()).filter((x) => /Cancel|cancel|Court is gone/.test(x))).toEqual([]);
    }
  });

  it('Smart alerts off: no final call, like the other cancel alerts', async () => {
    const w = await world();
    expect((await w.organizer.call('PUT', '/api/admin/alerts', { smartAlerts: false })).status).toBe(200);
    await w.tick(TEN_PM);
    expect((await w.got()).filter((t) => t.startsWith('Final call'))).toEqual([]);
  });
});
