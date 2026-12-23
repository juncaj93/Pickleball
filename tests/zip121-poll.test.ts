// Zip 121 (🎾121.courtreserve): the 5 minute clock reading the CourtReserve calendar, end to end through /api/cron/tick and Home, with a fake
// calendar and a fake Telegram. Never the real link: COURTRESERVE_FEED_URL here is a made-up address the fake fetch answers.
import { describe, expect, it } from 'vitest';
import { DAY, HOUR, playerPhone, sentText, setupGroup, TestApp } from './harness';
import { BACK_TEXT, BROKEN_TEXT, COURTRESERVE_SYNC } from '../shared/courtReserve';

const SECRET = 'zip121-cron-secret-0123456789abcdef0123456789';
const FAKE_URL = 'https://calendar.example.test/fake.ics';
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
let seq = 1;
const ev = (start: string, end: string, court: string, uid = `CR_13765@${seq++}`) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'LOCATION:Northville Pickleball Club', `DESCRIPTION:${court}`, `UID:${uid}`, 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ical.net//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');

// Tue Oct 27, 8:00 to 10:00 PM Eastern (the group's usual Tuesday game).
const TUE = '2026-10-28T00:00:00.000Z';
const TUE_END = '2026-10-28T02:00:00.000Z';
// Wed Oct 28, 7:00 to 9:00 PM Eastern: no game that day.
const WED = '2026-10-28T23:00:00.000Z';
const WED_END = '2026-10-29T01:00:00.000Z';

type Feed = { status: number; body: string } | 'throw';

async function world(o: { telegram?: boolean; env?: Record<string, unknown>; switchOn?: boolean } = {}) {
  const app = new TestApp();
  const sent: string[] = [];
  const feed: { now: Feed; reads: number; urls: string[] } = { now: { status: 200, body: cal() }, reads: 0, urls: [] };
  Object.assign(app.env, {
    CRON_SECRET: SECRET,
    COURTRESERVE_FEED_URL: FAKE_URL,
    COURTRESERVE_FETCH: (async (url: string) => {
      feed.reads++;
      feed.urls.push(url);
      if (feed.now === 'throw') throw new Error(`fetch failed for ${url}`);
      return new Response(feed.now.body, { status: feed.now.status });
    }) as typeof fetch,
    ...(o.telegram === false
      ? {}
      : {
          TELEGRAM_BOT_TOKEN: 'bot-token',
          TELEGRAM_CHAT_ID: '12345',
          TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
            sent.push(sentText(JSON.parse(String(init.body))));
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }) as typeof fetch,
        }),
    ...o.env,
  });
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  if (o.switchOn !== false) expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
  const tick = async () => {
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    await app.settle();
    expect(r.status).toBe(200);
    return r.data;
  };
  const game = (startsAt: string) => app.db.prepare('SELECT * FROM sessions WHERE starts_at = ?').bind(startsAt).first<any>();
  const games = async () => (await app.db.prepare('SELECT starts_at, booking_status, court, status FROM sessions ORDER BY starts_at').all<any>()).results;
  const crSent = () => sent.filter((t) => /CourtReserve|Court changed|Two bookings|courts booked|Court is gone|still booked/i.test(t));
  return { ...w, sent, feed, tick, game, games, crSent };
}

describe('Zip 121: the clock reads the calendar', () => {
  it('switch off: the clock never reads the calendar and Home has no CourtReserve part', async () => {
    const w = await world({ switchOn: false });
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) };
    await w.tick();
    expect(w.feed.reads).toBe(0);
    expect((await w.game(TUE)).booking_status).toBe('needs_booking');
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.courtReserve).toBeUndefined();
    expect(d.courtReserveForAll).toBeUndefined();
  });

  it('kill switch off (COURTRESERVE_SYNC=off): nothing reads even with the Settings row on', async () => {
    const w = await world({ env: { COURTRESERVE_SYNC: 'off' } });
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) };
    await w.tick();
    expect(w.feed.reads).toBe(0);
    expect((await w.organizer.call('GET', '/api/admin/dashboard')).data.courtReserve).toBeUndefined();
  });

  it('the clock: kill switch off asks exactly what main asks; allowed, one more question in the SAME first trip and no other trip while the row is off', async () => {
    const count = async (env: Record<string, unknown>) => {
      const w = await world({ switchOn: false, env });
      const batches: number[] = [];
      let singles = 0;
      const db = w.app.env.DB as any;
      w.app.env.DB = new Proxy(db, {
        get(t, k) {
          if (k === 'batch') return (list: any[]) => (batches.push(list.length), t.batch(list));
          if (k === 'prepare') return (sql: string) => (singles++, t.prepare(sql));
          return Reflect.get(t, k);
        },
      });
      await w.tick();
      expect(w.feed.reads).toBe(0);
      return { first: batches[0], batches: batches.length, prepares: singles };
    };
    const main = await count({ COURTRESERVE_SYNC: 'off' });
    const allowed = await count({});
    expect(allowed.first).toBe(main.first + 1);
    expect(allowed.batches).toBe(main.batches);
    expect(allowed.prepares).toBe(main.prepares + 1);
  });

  it('a booking marks the game Booked with its court, quietly (more than 24 hours away)', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) };
    await w.tick();
    const g = await w.game(TUE);
    expect(g.booking_status).toBe('booked');
    expect(g.court).toBe(4);
    expect(w.sent).toEqual([]);
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.courtReserve).toBeDefined();
    expect(d.courtReserveForAll).toBe(true);
  });

  it('a missing game is created once: Booked, its court, Alex in, no Telegram; never a duplicate on the next reads', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(WED, WED_END, 'Court #15 - JPMorgan Chase')) };
    await w.tick();
    await w.tick();
    w.app.advance(10 * 60_000);
    await w.tick();
    const rows = (await w.app.db.prepare('SELECT * FROM sessions WHERE starts_at = ?').bind(WED).all<any>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0].booking_status).toBe('booked');
    expect(rows[0].court).toBe(15);
    expect(rows[0].ends_at).toBe(WED_END);
    const alex = await w.app.db.prepare("SELECT status FROM session_players WHERE session_id = ? AND player_id = ?").bind(rows[0].id, w.byName.Alex).first<any>();
    expect(alex?.status).toBe('confirmed');
    expect(w.sent).toEqual([]);
  });

  it('two courts on a regular night (Zip 172): the game is made with 2 courts 15+16, no Telegram; one court again sets 1 court', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(WED, WED_END, 'Court #15, Court #16')) };
    for (let i = 0; i < 3; i++) {
      await w.tick();
      w.app.advance(5 * 60_000);
    }
    expect(await w.game(WED)).toMatchObject({ court: 15, courts: 2, court2: 16 });
    expect(w.crSent()).toEqual([]);
    expect((await w.game(WED)).max_players).toBe((await w.game(TUE)).max_players);
    w.feed.now = { status: 200, body: cal(ev(WED, WED_END, 'Court #15')) };
    await w.tick();
    expect(await w.game(WED)).toMatchObject({ court: 15, courts: 1 });
    expect(w.crSent()).toEqual([]);
  });

  it('a second court added to a booked game (Zip 172): 2 courts, no "Court changed", once', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #16 - JPMorgan Chase', 'CR_13765@901')) };
    await w.tick();
    w.app.now = Date.parse('2026-10-27T13:00:00Z');
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #15, Court #16 - JPMorgan Chase', 'CR_13765@901')) };
    await w.tick();
    await w.tick();
    expect(await w.game(TUE)).toMatchObject({ court: 15, courts: 2, court2: 16 });
    expect(w.crSent()).toEqual([]);
    const lines = w.app.db.raw.prepare("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action = 'session_courts_changed'").get() as { n: number };
    expect(lines.n).toBe(1);
  });

  it('never creates a game in the past', async () => {
    const w = await world();
    const past = new Date(w.app.now - 3 * HOUR).toISOString();
    const pastEnd = new Date(w.app.now - HOUR).toISOString();
    w.feed.now = { status: 200, body: cal(ev(past, pastEnd, 'Court #2')) };
    await w.tick();
    expect(await w.game(past)).toBeNull();
  });

  for (const [name, f] of [
    ['an error answer', { status: 500, body: 'oops' }],
    ['an empty answer', { status: 200, body: '' }],
    ['not a calendar', { status: 200, body: '<html>Sign in</html>' }],
    ['no connection', 'throw'],
  ] as [string, Feed][]) {
    it(`broken feed (${name}): no game changes, the last good copy stays, ONE Telegram (after an hour) until it reads again`, async () => {
      const w = await world();
      w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) };
      await w.tick();
      const before = await w.games();
      w.feed.now = f;
      // Zip 138: nothing for the first hour of failed reads (12 reads, 5 minutes apart), then ONE Telegram, then quiet.
      for (let i = 0; i < 12; i++) {
        w.app.advance(5 * 60_000);
        await w.tick();
      }
      expect(w.crSent()).toEqual([]);
      for (let i = 0; i < 4; i++) {
        w.app.advance(5 * 60_000);
        await w.tick();
      }
      expect(await w.games()).toEqual(before);
      expect(w.crSent()).toEqual([BROKEN_TEXT]);
      // Never the address, never the error's words.
      expect(w.sent.join('\n')).not.toContain(FAKE_URL);
      // Home still has its copy (the Tue game is still booked, no "gone" card).
      const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
      expect(d.courtReserve.cards.filter((c: any) => c.kind === 'gone')).toEqual([]);
      // It reads again: one "calendar is back" (Zip 134). Broken again later: one more Telegram.
      w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) };
      w.app.advance(5 * 60_000);
      await w.tick();
      w.feed.now = f;
      for (let i = 0; i < 13; i++) {
        w.app.advance(5 * 60_000);
        await w.tick();
      }
      expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT, BROKEN_TEXT]);
    });
  }

  it('a broken first read (never read before) changes nothing either', async () => {
    const w = await world();
    const before = await w.games();
    w.feed.now = { status: 200, body: '' };
    await w.tick();
    expect(await w.games()).toEqual(before);
    expect(w.crSent()).toEqual([]);
    w.app.advance(HOUR);
    await w.tick();
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('court changed within 24 hours: one Telegram, never twice', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase', 'CR_13765@900')) };
    await w.tick();
    w.app.now = Date.parse('2026-10-27T13:00:00Z'); // Tue 9:00 AM
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #6 - JPMorgan Chase', 'CR_13765@900')) };
    await w.tick();
    await w.tick();
    expect((await w.game(TUE)).court).toBe(6);
    expect(w.crSent()).toEqual([expect.stringMatching(/^Court changed: Court 4 to Court 6/)]);
    expect(w.crSent()[0]).toContain('8:00 PM');
  });

  it('two bookings the same day that overlap: no second game, one Telegram with a Cancel link', async () => {
    const w = await world();
    const late = '2026-10-28T01:00:00.000Z'; // Tue 9:00 PM, while the 8:00 to 10:00 PM booking is still on
    const lateEnd = '2026-10-28T03:00:00.000Z';
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4'), ev(late, lateEnd, 'Court #5')) };
    await w.tick();
    await w.tick();
    expect(await w.game(late)).toBeNull();
    expect(w.crSent()).toHaveLength(1);
    expect(w.crSent()[0]).toMatch(/^Two bookings Tue Oct 27: 8:00 PM and 9:00 PM/);
  });

  it('Zip 165: two bookings the same day at different times: the extra one becomes a game, no Telegram, nothing again on the next reads', async () => {
    const w = await world();
    const before = (await w.games()).length;
    const early = '2026-10-27T20:00:00.000Z'; // Tue 4:00 PM
    const earlyEnd = '2026-10-27T22:00:00.000Z';
    w.feed.now = { status: 200, body: cal(ev(early, earlyEnd, 'Court #5'), ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    await w.tick();
    w.app.advance(10 * 60_000);
    await w.tick();
    expect((await w.game(early))?.court).toBe(5);
    expect((await w.game(TUE))?.court).toBe(4);
    expect((await w.games()).length).toBe(before + 1);
    expect(w.crSent()).toEqual([]);
  });

  it('Zip 165: the 7:00 PM game is there already and a 4:00 PM booking appears: it becomes its own game with Alex in', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    const before = (await w.games()).length;
    const early = '2026-10-27T20:00:00.000Z';
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4', 'CR_13765@keep'), ev(early, '2026-10-27T22:00:00.000Z', 'Court #5')) };
    w.app.advance(10 * 60_000);
    await w.tick();
    const g = await w.game(early);
    expect(g?.court).toBe(5);
    expect((await w.games()).length).toBe(before + 1);
    const alex = await w.app.db.prepare('SELECT status FROM session_players WHERE session_id = ? AND player_id = ?').bind(g.id, w.byName.Alex).first<any>();
    expect(alex?.status).toBe('confirmed');
    expect(w.crSent()).toEqual([]);
  });

  it('Telegram not set up: the calendar is still applied, nothing is sent', async () => {
    const w = await world({ telegram: false });
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    expect((await w.game(TUE)).booking_status).toBe('booked');
    w.feed.now = { status: 500, body: '' };
    await w.tick();
    expect(w.sent).toEqual([]);
  });

  it('20 an hour: a full hour holds the Telegram back (not lost), it goes once the hour frees up', async () => {
    const w = await world();
    const at = new Date(w.app.now).toISOString();
    for (let i = 0; i < 20; i++) await w.app.db.prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, 'telegram', 'server', ?)").bind(`full-${i}`, at).run();
    w.feed.now = { status: 500, body: '' };
    await w.tick();
    expect(w.crSent()).toEqual([]);
    w.app.advance(HOUR + 60_000);
    await w.tick();
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('the demo never reads or sends', async () => {
    const w = await world({ env: { SANDBOX: 'on' } });
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    expect(r.data.skipped).toBe('demo');
    expect(w.feed.reads).toBe(0);
    expect(w.sent).toEqual([]);
  });

  it('Not booked by hand holds against the same booking; a changed booking books it again', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4', 'CR_13765@700')) };
    await w.tick();
    const id = (await w.game(TUE)).id;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/court-status`, { status: 'not_booked' })).status).toBe(200);
    await w.tick();
    expect((await w.game(TUE)).booking_status).toBe('needs_booking');
    // No "gone" card for a hold.
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.courtReserve.cards.filter((c: any) => c.kind === 'gone')).toEqual([]);
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #7', 'CR_13765@701')) };
    await w.tick();
    expect((await w.game(TUE)).booking_status).toBe('booked');
    expect((await w.game(TUE)).court).toBe(7);
  });

  it('the court taps: Booked and Not booked take the same database trips as main with the row off (the hold rides in the same trip)', async () => {
    const taps = async (env: Record<string, unknown>, rowOn: boolean) => {
      const w = await world({ env, switchOn: rowOn });
      const id = (await w.game(TUE)).id;
      let n = 0;
      const db = w.app.env.DB as any;
      w.app.env.DB = new Proxy(db, {
        get(t, k) {
          if (k === 'batch') return (list: any[]) => (n++, t.batch(list));
          if (k === 'prepare') {
            const wrap = (x: any): any => new Proxy(x, { get: (o, m) => (m === 'bind' ? (...v: unknown[]) => wrap(o.bind(...v)) : m === 'first' || m === 'all' || m === 'run' ? (...a: unknown[]) => (n++, o[m](...a)) : Reflect.get(o, m)) });
            return (sql: string) => wrap(t.prepare(sql));
          }
          return Reflect.get(t, k);
        },
      });
      const out: number[] = [];
      for (const status of ['booked', 'not_booked']) {
        n = 0;
        expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/court-status`, { status })).status).toBe(200);
        await w.app.settle();
        out.push(n);
      }
      return out;
    };
    const main = await taps({ COURTRESERVE_SYNC: 'off' }, false);
    expect(await taps({}, false)).toEqual(main);
    expect(await taps({}, true)).toEqual(main);
  });

  it('two reads at once (the clock and a Home read): the game is booked once, one History line', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await Promise.all([w.tick(), w.tick(), w.tick()]);
    expect((await w.game(TUE)).booking_status).toBe('booked');
    const id = (await w.game(TUE)).id;
    const lines = await w.app.db.prepare("SELECT action FROM admin_audit_log WHERE session_id = ? AND action IN ('court_booked', 'session_court_changed')").bind(id).all<any>();
    const actions = lines.results.map((r: any) => r.action);
    expect(actions.filter((a: string) => a === 'court_booked')).toHaveLength(1);
    expect(new Set(actions).size).toBe(actions.length);
  });

  it('a booking that vanishes with players in: Not booked, one Telegram, a card; never canceled', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    const id = (await w.game(TUE)).id;
    await w.organizer.call('POST', `/api/admin/sessions/${id}/me`, { in: true });
    // A real player in too (Zip 141: the organizer alone counts as in as well: see the next test).
    expect((await (await playerPhone(w, 'Blair')).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
    w.feed.now = { status: 200, body: cal(ev(WED, WED_END, 'Court #2')) };
    await w.tick();
    await w.tick();
    const g = await w.game(TUE);
    expect(g.status).not.toBe('canceled');
    expect(g.booking_status).toBe('needs_booking');
    expect(w.crSent().filter((t) => t.startsWith('Court is gone'))).toHaveLength(1);
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.courtReserve.cards.map((c: any) => c.kind)).toContain('gone');
  });

  it('Zip 141 (was Zip 121b only-me): a booking that vanishes with ONLY the organizer in: he is in, so it is "Court is gone" like any game', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    const id = (await w.game(TUE)).id;
    await w.organizer.call('POST', `/api/admin/sessions/${id}/me`, { in: true });
    w.feed.now = { status: 200, body: cal(ev(WED, WED_END, 'Court #2')) };
    await w.tick();
    await w.tick();
    const g = await w.game(TUE);
    expect(g.status).not.toBe('canceled');
    expect(g.booking_status).toBe('needs_booking');
    expect(w.crSent().filter((t) => t.startsWith('Court is gone'))).toHaveLength(1);
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.courtReserve.cards.map((c: any) => c.kind)).toContain('gone');
  });

  it('Home: on asks the same number of database trips as off (its one read rides the shared trip); no calendar to read starts no read', async () => {
    const trips = async (env: Record<string, unknown>) => {
      const w = await world({ env: { ...env, COURTRESERVE_FEED_URL: '' } });
      // Fewer database trips on, as on live.
      expect((await w.organizer.call('PUT', '/api/admin/speed-fewer-queries-switch', { on: true })).status).toBe(200);
      await w.organizer.call('GET', '/api/admin/dashboard');
      await w.app.settle();
      let n = 0;
      const db = w.app.env.DB as any;
      w.app.env.DB = new Proxy(db, {
        get(t, k) {
          if (k === 'batch') return (list: any[]) => (n++, t.batch(list));
          if (k === 'prepare')
            return (sql: string) => {
              const s = t.prepare(sql);
              const wrap = (x: any): any => new Proxy(x, { get: (o, m) => (m === 'bind' ? (...v: unknown[]) => wrap(o.bind(...v)) : m === 'first' || m === 'all' || m === 'run' ? (...a: unknown[]) => (n++, o[m](...a)) : Reflect.get(o, m)) });
              return wrap(s);
            };
          return Reflect.get(t, k);
        },
      });
      const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
      await w.app.settle();
      return { n, cr: d.courtReserve !== undefined, reads: w.feed.reads };
    };
    const off = await trips({ COURTRESERVE_SYNC: 'off' });
    const on = await trips({});
    expect(off.cr).toBe(false);
    expect(on.cr).toBe(true);
    expect(on.n).toBe(off.n);
    expect(on.reads).toBe(0);
  });

  it('Home starts a fresh read only when the last one is over 10 minutes old', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    const n = w.feed.reads;
    await w.organizer.call('GET', '/api/admin/dashboard');
    await w.app.settle();
    expect(w.feed.reads).toBe(n);
    w.app.advance(11 * 60_000);
    await w.organizer.call('GET', '/api/admin/dashboard');
    await w.app.settle();
    expect(w.feed.reads).toBe(n + 1);
  });

  it('the old booking Telegrams stay quiet for a game the calendar booked (and, as a control, fire without the sync)', async () => {
    const walk = async (w: Awaited<ReturnType<typeof world>>) => {
      // Thu Nov 12, 8:00 PM (EST): already on the calendar.
      w.feed.now = { status: 200, body: cal(ev('2026-11-13T01:00:00.000Z', '2026-11-13T03:00:00.000Z', 'Court #4')) };
      // Monday noon to Thursday Oct 29 noon: the old "Booking for Thu Nov 12 opens" and its reminder would go for an unbooked game.
      for (let t = w.app.now; t < Date.parse('2026-10-29T16:00:00.000Z'); t += 30 * 60_000) {
        w.app.now = t;
        await w.tick();
      }
      return w.sent.filter((s) => /Thu Nov 12/.test(s));
    };
    expect(await walk(await world({ switchOn: false }))).not.toEqual([]);
    expect(await walk(await world())).toEqual([]);
  });

  it('preview: reads only the fake calendar saved in the database (never the link), and sends nothing', async () => {
    const w = await world({ env: { PREVIEW_CALM: 'on' }, switchOn: false });
    const home = async () => {
      const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
      await w.app.settle();
      return d;
    };
    // The preview follows its own Settings row, like live: off, Home is main's (no CourtReserve part, nothing read).
    expect((await home()).courtReserve).toBeUndefined();
    expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
    // No fake saved yet: nothing read at all.
    expect((await home()).courtReserve).toBeDefined();
    expect(w.feed.reads).toBe(0);
    await w.app.db
      .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES ('fake1', (SELECT id FROM groups), NULL, 'cr_fake_feed', 'mark', ?, ?)")
      .bind(cal(ev(TUE, TUE_END, 'Court #3')), new Date(w.app.now).toISOString())
      .run();
    await home();
    expect(w.feed.reads).toBe(0);
    expect((await w.game(TUE)).booking_status).toBe('booked');
    // Broken fake: the Telegram is a visible fake on Home, never sent.
    await w.app.db.prepare("UPDATE task_log SET detail = '' WHERE id = 'fake1'").run();
    w.app.advance(11 * 60_000);
    await home();
    expect(w.sent).toEqual([]);
    expect(w.feed.reads).toBe(0);
    // Zip 138: the would-send waits for an hour of failed reads too.
    expect((await home()).courtReserve.wouldSend ?? []).toEqual([]);
    w.app.advance(61 * 60_000);
    await home();
    const d = await home();
    expect(d.courtReserve.wouldSend.map((x: any) => x.text)).toContain(BROKEN_TEXT);
  });

  it('the switch is a Settings row that ships off', () => {
    expect(COURTRESERVE_SYNC.task).toBe('courtreserve_sync_on');
  });

  it('the feed is only read server side: no page or answer ever holds the address', async () => {
    const w = await world();
    w.feed.now = { status: 200, body: cal(ev(TUE, TUE_END, 'Court #4')) };
    await w.tick();
    const d = await w.organizer.call('GET', '/api/admin/dashboard');
    expect(d.text).not.toContain(FAKE_URL);
    const logs = (await w.app.db.prepare('SELECT detail FROM task_log WHERE detail IS NOT NULL').all<any>()).results;
    expect(JSON.stringify(logs)).not.toContain(FAKE_URL);
    expect(w.feed.urls.every((u) => u === FAKE_URL)).toBe(true);
    void DAY;
  });
});

// Zip 134 (🎾134.calendar-back): ONE "CourtReserve calendar is back." when a read works again, only after the can't-read Telegram went out.
describe('Zip 134: calendar is back', () => {
  const good = () => ({ status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) });
  const bad = () => ({ status: 500, body: 'oops' });
  const step = async (w: Awaited<ReturnType<typeof world>>, f: Feed, minutes = 5) => {
    w.feed.now = f;
    w.app.advance(minutes * 60_000);
    await w.tick();
  };

  // Zip 138: the can't-read goes after an hour of failed reads (the first one starts the hour), so an outage is two steps here.
  const outage = async (w: Awaited<ReturnType<typeof world>>) => {
    await step(w, bad());
    await step(w, bad(), 60);
  };

  it('fails then works: one can’t-read, then one back, in that order, never again on later good reads', async () => {
    const w = await world();
    await step(w, good());
    await outage(w);
    for (let i = 0; i < 3; i++) await step(w, good());
    // A Home read after the clock's: nothing more.
    await w.organizer.call('GET', '/api/admin/dashboard');
    w.app.advance(11 * 60_000);
    await w.organizer.call('GET', '/api/admin/dashboard');
    await w.app.settle();
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT]);
    // The same Open site button as every alert; never the feed address.
    expect(w.sent.join('\n')).not.toContain(FAKE_URL);
  });

  it('works with no earlier alert: no back message', async () => {
    const w = await world();
    for (let i = 0; i < 4; i++) await step(w, good());
    expect(w.crSent()).toEqual([]);
  });

  it('a blip that never sent the can’t-read alert (alerts off then) gets no back message', async () => {
    const w = await world();
    await step(w, good());
    expect((await w.organizer.call('PUT', '/api/admin/alerts', { enabled: false })).status).toBe(200);
    await outage(w);
    expect((await w.organizer.call('PUT', '/api/admin/alerts', { enabled: true })).status).toBe(200);
    await step(w, good());
    await step(w, good());
    expect(w.crSent()).toEqual([]);
  });

  it('two outages: two pairs', async () => {
    const w = await world();
    await step(w, good());
    await outage(w);
    await step(w, good());
    await step(w, good());
    await outage(w);
    await step(w, good());
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT, BROKEN_TEXT, BACK_TEXT]);
  });

  it('the back send fails: tried again 15 minutes later, at most 3 tries, then quiet', async () => {
    const w = await world();
    await step(w, good());
    await outage(w);
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
    let tries = 0;
    const ok = w.app.env.TELEGRAM_FETCH;
    w.app.env.TELEGRAM_FETCH = (async () => (tries++, new Response(JSON.stringify({ ok: false, description: 'down' }), { status: 500 }))) as typeof fetch;
    await step(w, good());
    expect(tries).toBe(1);
    await step(w, good()); // 5 minutes later: too soon
    expect(tries).toBe(1);
    await step(w, good(), 15); // try 2 fails
    expect(tries).toBe(2);
    w.app.env.TELEGRAM_FETCH = ok;
    await step(w, good(), 15); // try 3 works
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT]);
    await step(w, good(), 15);
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT]);

    // Three failures: it stops trying, and the next outage still gets its own pair.
    await outage(w);
    tries = 0;
    w.app.env.TELEGRAM_FETCH = (async () => (tries++, new Response('{}', { status: 500 }))) as typeof fetch;
    for (let i = 0; i < 5; i++) await step(w, good(), 15);
    expect(tries).toBe(3);
    w.app.env.TELEGRAM_FETCH = ok;
    await step(w, good(), 15);
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT, BROKEN_TEXT]);
    await outage(w);
    await step(w, good());
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT, BROKEN_TEXT, BROKEN_TEXT, BACK_TEXT]);
  });

  it('review: after 3 failed tries, the clock pruning those tries 30 days later never brings it back with no outage', async () => {
    const w = await world();
    await step(w, good());
    await outage(w);
    const ok = w.app.env.TELEGRAM_FETCH;
    w.app.env.TELEGRAM_FETCH = (async () => new Response('{}', { status: 500 })) as typeof fetch;
    for (let i = 0; i < 5; i++) await step(w, good(), 15);
    w.app.env.TELEGRAM_FETCH = ok;
    const due = () => w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task = 'cr_back_due'").first<any>();
    expect((await due()).n).toBe(0);
    // What the 30 day prune does: the failed tries are gone.
    await w.app.db.prepare("DELETE FROM task_log WHERE task = 'cr_back' AND kind = 'failed'").run();
    for (let i = 0; i < 3; i++) await step(w, good());
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('a sent back message leaves no mark behind', async () => {
    const w = await world();
    await step(w, good());
    await outage(w);
    await step(w, good());
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT]);
    expect((await w.app.db.prepare("SELECT COUNT(*) AS n FROM task_log WHERE task = 'cr_back_due'").first<any>()).n).toBe(0);
  });

  for (const [name, body] of [
    ['Telegram alerts off', { enabled: false }],
    ['Smart alerts off', { smartAlerts: false }],
  ] as [string, Record<string, boolean>][]) {
    it(`${name} when it reads again: nothing is sent, and nothing old goes out once they are back on`, async () => {
      const w = await world();
      await step(w, good());
      await outage(w);
      expect(w.crSent()).toEqual([BROKEN_TEXT]);
      expect((await w.organizer.call('PUT', '/api/admin/alerts', body)).status).toBe(200);
      await step(w, good());
      await step(w, good());
      const back = Object.fromEntries(Object.keys(body).map((k) => [k, true]));
      expect((await w.organizer.call('PUT', '/api/admin/alerts', back)).status).toBe(200);
      await step(w, good());
      await step(w, good(), 20);
      expect(w.crSent()).toEqual([BROKEN_TEXT]);
    });
  }

  it('the preview shows it in the dashed box and sends nothing', async () => {
    const w = await world({ env: { PREVIEW_CALM: 'on' } });
    const home = async () => {
      const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
      await w.app.settle();
      return d;
    };
    const setFake = (body: string) =>
      w.app.db
        .prepare("INSERT OR REPLACE INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES ('fake1', (SELECT id FROM groups), NULL, 'cr_fake_feed', 'mark', ?, ?)")
        .bind(body, new Date(w.app.now).toISOString())
        .run();
    await setFake(cal(ev(TUE, TUE_END, 'Court #3')));
    await w.tick();
    await setFake('');
    w.app.advance(5 * 60_000);
    await w.tick();
    w.app.advance(60 * 60_000); // Zip 138: the can't-read waits an hour
    await w.tick();
    await setFake(cal(ev(TUE, TUE_END, 'Court #3')));
    w.app.advance(5 * 60_000);
    await w.tick();
    const d = await home();
    expect(d.courtReserve.wouldSend.map((x: any) => x.text)).toContain(BACK_TEXT);
    expect(w.sent).toEqual([]);
    expect(w.feed.reads).toBe(0);
  });

  it('the words: no em dash', () => {
    expect(BACK_TEXT).toBe('CourtReserve calendar is back. Court statuses are up to date.');
    expect(BACK_TEXT).not.toContain('—');
  });
});

// Zip 138 (🎾138.calendar-hour): the can't-read Telegram only after the calendar has been unreadable for an hour in a row. The streak's start
// is kept in the database (a task_log mark, no new column), so a restart or redeploy never forgets it. The site's fake clock does the waiting.
describe('Zip 138: the can’t-read Telegram waits an hour', () => {
  const good = (): Feed => ({ status: 200, body: cal(ev(TUE, TUE_END, 'Court #4 - JPMorgan Chase')) });
  const bad = (): Feed => ({ status: 500, body: 'oops' });
  const step = async (w: Awaited<ReturnType<typeof world>>, f: Feed, minutes = 5) => {
    w.feed.now = f;
    w.app.advance(minutes * 60_000);
    await w.tick();
  };
  const streakRows = (w: Awaited<ReturnType<typeof world>>) => w.app.db.prepare("SELECT at FROM task_log WHERE task = 'cr_down'").all<{ at: string }>().then((r) => r.results);

  it('1. failing for under an hour: no can’t-read, and no "back" when it recovers', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad()); // first failed read: the streak starts here
    for (let i = 0; i < 10; i++) await step(w, bad()); // 55 minutes in
    await step(w, bad(), 4); // 59 minutes in
    expect(w.crSent()).toEqual([]);
    await step(w, good());
    await step(w, good());
    expect(w.crSent()).toEqual([]);
  });

  it('2. an hour exactly (first failed read to now): one can’t-read, with today’s words', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad(), 59);
    expect(w.crSent()).toEqual([]);
    await step(w, bad(), 1); // 60 minutes after the first failed read
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
    expect(BROKEN_TEXT).toBe('CourtReserve calendar can’t be read. Court statuses stay as they were until it works again.');
  });

  it('3. a long outage (a whole day): still ONE can’t-read, not one per read', async () => {
    const w = await world();
    await step(w, good());
    for (let i = 0; i < 24 * 12; i++) await step(w, bad());
    // (The site's own booking reminders, which a day of fake clock brings, are other Telegrams.)
    expect(w.sent.filter((t) => t === BROKEN_TEXT)).toEqual([BROKEN_TEXT]);
  });

  it('4. recovery after the can’t-read went out: one "back"', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad(), 70);
    await step(w, good());
    await step(w, good());
    expect(w.crSent()).toEqual([BROKEN_TEXT, BACK_TEXT]);
  });

  it('5. recovery after a blip: nothing at all (no can’t-read, no back)', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad());
    await step(w, good());
    await step(w, good());
    expect(w.crSent()).toEqual([]);
    expect(await streakRows(w)).toEqual([]);
  });

  it('6. two blips with a good read between: the hour starts over (55 + 55 minutes is not an outage)', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad(), 50); // 50 minutes in
    expect(await streakRows(w)).toHaveLength(1);
    await step(w, good());
    expect(await streakRows(w)).toEqual([]);
    await step(w, bad());
    await step(w, bad(), 50); // 50 minutes into the second streak, 110 since the first failure
    expect(w.crSent()).toEqual([]);
    await step(w, bad(), 10);
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('7. a restart or redeploy in the middle of a streak: the start time is still remembered', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    const [{ at: began }] = await streakRows(w);
    expect(Date.parse(began)).toBe(w.app.now);
    await step(w, bad(), 30);
    // A restart or redeploy: the server holds nothing in memory, so a new copy of the environment over the same database is the same thing.
    w.app.env = { ...w.app.env };
    await step(w, bad(), 29);
    expect(w.crSent()).toEqual([]);
    expect(await streakRows(w)).toEqual([{ at: began }]); // not moved by later failed reads
    await step(w, bad(), 1);
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('the alerts being off for the first hour: nothing is queued, and the streak keeps its start (it goes once alerts are on and the hour is up)', async () => {
    const w = await world();
    await step(w, good());
    expect((await w.organizer.call('PUT', '/api/admin/alerts', { enabled: false })).status).toBe(200);
    await step(w, bad());
    await step(w, bad(), 70);
    expect(w.crSent()).toEqual([]);
    expect((await w.organizer.call('PUT', '/api/admin/alerts', { enabled: true })).status).toBe(200);
    await step(w, bad());
    expect(w.crSent()).toEqual([BROKEN_TEXT]);
  });

  it('reads that stopped for over 3 hours mid-streak: the old start is dropped, the next failed read starts a new hour (no instant alert)', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad(), 20);
    expect(w.crSent()).toEqual([]);
    // Nothing is read for 4 hours (the sync paused, the clock down), then it is still failing.
    w.app.advance(4 * 60 * 60_000);
    await step(w, bad(), 0);
    expect(w.sent.filter((t) => t === BROKEN_TEXT)).toEqual([]);
    expect(await streakRows(w)).toHaveLength(1);
    expect(Date.parse((await streakRows(w))[0].at)).toBe(w.app.now);
    await step(w, bad(), 59);
    expect(w.sent.filter((t) => t === BROKEN_TEXT)).toEqual([]);
    await step(w, bad(), 1);
    expect(w.sent.filter((t) => t === BROKEN_TEXT)).toEqual([BROKEN_TEXT]);
  });

  it('a 2 hour gap between reads (under the 3 hour pause limit) still counts as one continuous streak, so it alerts', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    await step(w, bad(), 120);
    expect(w.sent.filter((t) => t === BROKEN_TEXT)).toEqual([BROKEN_TEXT]);
  });

  it('turning the sync off clears a streak, so it never carries across', async () => {
    const w = await world();
    await step(w, good());
    await step(w, bad());
    expect(await streakRows(w)).toHaveLength(1);
    expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: false })).status).toBe(200);
    expect(await streakRows(w)).toEqual([]);
  });
});

describe('Zip 185: a holiday game confirms its own venue hours', () => {
  it('once a court shows on CourtReserve that day, at any time; other days and canceled games stay as they are; one History line', async () => {
    const w = await world();
    // Thanksgiving, Thu Nov 26, 2026: a game at 9 AM and one at 6 PM; Christmas Eve with no court.
    w.app.now = Date.parse('2026-11-20T17:00:00Z');
    const nine = '2026-11-26T14:00:00.000Z';
    const six = '2026-11-26T23:00:00.000Z';
    const eve = '2026-12-24T14:00:00.000Z';
    for (const startsAt of [nine, six, eve]) {
      const r = await w.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt: new Date(Date.parse(startsAt) + 2 * HOUR).toISOString() });
      expect(r.status, r.text).toBe(200);
    }
    await w.tick();
    expect((await w.game(nine)).holiday_hours_ok_at).toBeNull();
    w.feed.now = { status: 200, body: cal(ev(nine, '2026-11-26T16:00:00.000Z', 'Court #4 - JPMorgan Chase')) };
    await w.tick();
    expect((await w.game(nine)).holiday_hours_ok_at).toBeTruthy();
    expect((await w.game(six)).holiday_hours_ok_at).toBeTruthy();
    expect((await w.game(eve)).holiday_hours_ok_at).toBeNull();
    await w.tick();
    const lines = (await w.app.db.prepare("SELECT details_json FROM admin_audit_log WHERE action = 'holiday_hours_confirmed'").all<any>()).results;
    // Three games that day: these two and the usual Thursday 8 PM. Once each.
    expect(lines.map((l: any) => JSON.parse(l.details_json).source)).toEqual(['courtreserve', 'courtreserve', 'courtreserve']);
    // Undone by hand: it stays undone.
    const id = (await w.game(six)).id;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/holiday-hours`, { ok: false })).status).toBe(200);
    await w.tick();
    expect((await w.game(six)).holiday_hours_ok_at).toBeNull();
  });
});
