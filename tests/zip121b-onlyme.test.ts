// Zip 121b (Alex, Fri Dec 4): auto-in holds for EVERY game, and the only-me rule.
//  - Every path: the weekly upkeep, Add game and the calendar put him in at once (tests/zip121-autoin.test.ts); ANY game made since the switch
//    went on, by any path, is caught by the 5 minute clock; games older than the switch wait for the backfill. Hidden games are not skipped.
//  - The only-me rule (shared/autoIn.ts), MONEY ONLY since Zip 141: while on, a game with ONLY his seat in has no money: Hide from list stays,
//    no Finalize ask, the Money page calls it not played. Every COUNT counts him (Zip 141, Alex: "needs 4 more" while his name is in is
//    impossible): 1 in on every card, alert, text and Second Chance. A second person in makes it a normal game. His seat never changes.
import { describe, expect, it } from 'vitest';
import { makeGoToken } from '../server/go';
import { factsOf } from '../server/secondChance';
import { courtDisplay } from '../src/courtDisplay';
import { applyOverlay } from '../src/optimistic';
import { inHeads, onlyOrganizerIn } from '../shared/autoIn';
import { DAY, HOUR, playerPhone, sentText, setupGroup, TestApp } from './harness';

const SECRET = 'zip121b-cron-secret-0123456789abcdef0123456789';
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const ev = (start: string, end: string, court: string, uid: string) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'LOCATION:Northville Pickleball Club', `DESCRIPTION:${court}`, `UID:${uid}`, 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ical.net//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
const TUE = '2026-10-28T00:00:00.000Z';
const TUE_END = '2026-10-28T02:00:00.000Z';

async function world(o: { on?: boolean; feed?: string } = {}) {
  const app = new TestApp();
  const sent: string[] = [];
  Object.assign(app.env, {
    CRON_SECRET: SECRET,
    COURTRESERVE_FEED_URL: 'https://calendar.example.test/fake.ics',
    COURTRESERVE_FETCH: (async () => new Response(o.feed ?? cal(), { status: 200 })) as typeof fetch,
    GO_LINKS: 'on',
    TELEGRAM_BOT_TOKEN: 'bot-token',
    TELEGRAM_CHAT_ID: '12345',
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      sent.push(sentText(JSON.parse(String(init.body))));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  expect((await w.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
  // The switch goes on a minute after the games were made (as on live: the games were there long before).
  app.advance(60_000);
  if (o.on !== false) expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
  expect((await w.organizer.call('PUT', '/api/admin/alerts', { enabled: true })).status).toBe(200);
  const alex = w.byName.Alex;
  const tick = async () => {
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    await app.settle();
    expect(r.status).toBe(200);
  };
  const ahead = async () =>
    (await app.db.prepare("SELECT * FROM sessions WHERE starts_at > ? AND status <> 'canceled' ORDER BY starts_at").bind(new Date(app.now).toISOString()).all<any>()).results;
  const mine = async (sessionId: string) =>
    (await app.db.prepare('SELECT status FROM session_players WHERE session_id = ? AND player_id = ?').bind(sessionId, alex).all<any>()).results.map((r: any) => r.status);
  const dash = async () => (await w.organizer.call('GET', '/api/admin/dashboard')).data;
  const view = async (id: string) => (await dash()).sessions.find((s: any) => s.id === id);
  const meIn = (id: string) => w.organizer.call('POST', `/api/admin/sessions/${id}/me`, { in: true });
  const join = async (name: string, id: string) => expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
  const ctxOf = () => ({ db: app.db, env: app.env, nowMs: app.now, nowIso: new Date(app.now).toISOString(), req: new Request('https://x.test') }) as any;
  const group = () => app.db.prepare('SELECT * FROM groups').first<any>();
  return { ...w, app, sent, alex, tick, ahead, mine, dash, view, meIn, join, ctxOf, group };
}

describe('Zip 121b: auto-in for every game', () => {
  it('any game made since the switch went on, by ANY path, gets him within one clock tick; an older game waits for the backfill', async () => {
    const w = await world();
    const [older] = await w.ahead();
    // A game made by a path auto-in has no hook for (a raw insert, as a future path would), after the switch went on.
    w.app.advance(HOUR);
    const at = new Date(w.app.now + 3 * DAY).toISOString();
    await w.app.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, cancellation_deadline_at, status, booking_status, venue_name, created_at, updated_at)
         VALUES ('raw-path', (SELECT id FROM groups), ?1, ?2, ?3, 'planned', 'needs_booking', 'Court', ?4, ?4)`,
      )
      .bind(at, new Date(Date.parse(at) + 2 * HOUR).toISOString(), new Date(Date.parse(at) - 12 * HOUR).toISOString(), new Date(w.app.now).toISOString())
      .run();
    expect(await w.mine('raw-path')).toEqual([]);
    await w.tick();
    expect(await w.mine('raw-path')).toEqual(['confirmed']);
    await w.tick();
    expect(await w.mine('raw-path')).toEqual(['confirmed']);
    // The game that was already there when the switch went on: not by the clock (live waits for Alex's go on the backfill).
    expect(await w.mine(older.id)).toEqual([]);
  });

  it('switch off: the clock puts him in nothing', async () => {
    const w = await world({ on: false });
    await w.app.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, cancellation_deadline_at, status, booking_status, venue_name, created_at, updated_at)
         VALUES ('raw-off', (SELECT id FROM groups), ?1, ?2, ?3, 'planned', 'needs_booking', 'Court', ?4, ?4)`,
      )
      .bind(new Date(w.app.now + 3 * DAY).toISOString(), new Date(w.app.now + 3 * DAY + 2 * HOUR).toISOString(), new Date(w.app.now + 2 * DAY).toISOString(), new Date(w.app.now).toISOString())
      .run();
    await w.tick();
    expect(await w.mine('raw-off')).toEqual([]);
  });

  it('the backfill and the check line: upcoming games = games he is in (hidden games included); a second run finds nothing', async () => {
    const { autoInBackfill, autoInTally } = await import('../server/autoIn');
    const w = await world();
    const games = await w.ahead();
    await w.app.db
      .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('h1', (SELECT id FROM groups), ?, 'admin_hidden_game', 'mark', ?)")
      .bind(games[0].id, new Date(w.app.now).toISOString())
      .run();
    const before = await autoInTally(w.ctxOf(), await w.group());
    expect(before).toEqual({ upcoming: games.length, in: 0, out: 0 });
    const run = await autoInBackfill(w.ctxOf(), await w.group(), true);
    expect(run.joined).toBe(games.length);
    const after = await autoInTally(w.ctxOf(), await w.group());
    expect(after).toEqual({ upcoming: games.length, in: games.length, out: 0 });
    expect((await autoInBackfill(w.ctxOf(), await w.group(), true)).games).toBe(0);
    // The hidden one: he is in, it stays hidden (only him in: no money).
    expect((await w.view(games[0].id)).hiddenFromList).toBe(true);
  });
});

describe('Zip 121b: the only-me rule (money only since Zip 141)', () => {
  it('the rule itself: only his seat (no guest) is the money question; the count (inHeads) always counts everyone in', () => {
    const row = (player_id: string, extra: Record<string, unknown> = {}) => ({ player_id, status: 'confirmed', ...extra }) as any;
    expect(onlyOrganizerIn([row('alex')], 'alex')).toBe(true);
    expect(onlyOrganizerIn([row('alex')], null)).toBe(false);
    expect(onlyOrganizerIn([row('alex', { guest_name: 'Kai', guest_status: 'confirmed' })], 'alex')).toBe(false);
    expect(inHeads([row('alex')])).toBe(1);
    expect(inHeads([row('alex'), row('blair')])).toBe(2);
    expect(inHeads([row('alex', { guest_name: 'Kai', guest_status: 'confirmed' })])).toBe(2);
    expect(inHeads([row('alex'), { player_id: 'blair', status: 'withdrawn' } as any])).toBe(1);
    expect(inHeads([])).toBe(0);
  });

  it('admin: a game with only him counts 1 (needs 3 more) and has no money (Hide from list allowed, no Finalize ask, Money says not played); his seat unchanged', async () => {
    const w = await world();
    const [g] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    const v = await w.view(g.id);
    expect(v.confirmedCount).toBe(1);
    expect(v.soloOrganizer).toBe(true);
    expect(v.state.flags.playersNeeded).toBe(3);
    expect(v.roster.filter((r: any) => r.status === 'confirmed').map((r: any) => r.playerId)).toEqual([w.alex]);
    expect(v.state.flags.openSpots).toBeGreaterThan(0);
    // His seat: exactly as his own In (unpaid, nothing owed, no credit).
    const seat = await w.app.db.prepare('SELECT payment_status, payment_amount_cents FROM session_players WHERE session_id = ? AND player_id = ?').bind(g.id, w.alex).first<any>();
    expect(seat).toEqual({ payment_status: 'unpaid', payment_amount_cents: null });
    expect((await w.app.db.prepare('SELECT COUNT(*) AS n FROM credit_ledger').first<any>()).n).toBe(0);
    // Hide from list: allowed (no money), and it stays hidden.
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/hide-from-list`, { hidden: true })).status).toBe(200);
    expect((await w.view(g.id)).hiddenFromList).toBe(true);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/hide-from-list`, { hidden: false })).status).toBe(200);
    // After it ends: no Finalize ask; the Money page calls it not played (not "not finalized").
    w.app.now = Date.parse(g.ends_at) + HOUR;
    expect((await w.view(g.id)).needsFinalize).toBe(false);
    const month = g.starts_at.slice(0, 7);
    const m = (await w.organizer.call('GET', `/api/admin/money?month=${month}`)).data;
    expect(m.sessions.find((s: any) => s.id === g.id)?.state ?? 'not_played').toBe('not_played');
  });

  it('a second person in makes it a normal game: count 2, Hide from list refused (money), Finalize asked after it ends', async () => {
    const w = await world();
    const [g] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    await w.join('Blair', g.id);
    expect((await w.view(g.id)).confirmedCount).toBe(2);
    expect((await w.view(g.id)).soloOrganizer).toBeUndefined();
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/hide-from-list`, { hidden: true })).status).toBe(409);
    w.app.now = Date.parse(g.ends_at) + HOUR;
    expect((await w.view(g.id)).needsFinalize).toBe(true);
  });

  it('switch off: a game with only him counts 1 and asks for Finalize, exactly as main', async () => {
    const w = await world({ on: false });
    const [g] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    expect((await w.view(g.id)).confirmedCount).toBe(1);
    w.app.now = Date.parse(g.ends_at) + HOUR;
    expect((await w.view(g.id)).needsFinalize).toBe(true);
  });

  it('players: a game with only him counts 1 in (as a game with one player in), is open, and the suggestion says 1 in (needs 3 more)', async () => {
    const w = await world();
    const [g, h] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    const blair = await playerPhone(w, 'Blair');
    const view = (await blair.call('GET', '/api/group')).data;
    const solo = view.sessions.find((s: any) => s.sessionId === g.id || s.id === g.id);
    const empty = view.sessions.find((s: any) => s.sessionId === h.id || s.id === h.id);
    expect(solo.countText).not.toBe(empty.countText);
    expect(solo.soloOrganizer).toBeUndefined();
    expect(solo.atLimit).toBeUndefined();
    expect(solo.openSpots).toBeGreaterThan(0);
    expect(solo.confirmed.map((p: any) => p.name)).toEqual(['Alex']);
    if (view.suggestion?.sessionId === g.id) expect(view.suggestion.confirmedCount).toBe(1);
    // Off: the same line (the switch never changed a count since Zip 141).
    expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: false })).status).toBe(200);
    const off = (await blair.call('GET', '/api/group')).data.sessions.find((s: any) => s.sessionId === g.id || s.id === g.id);
    expect(off.countText).toBe(solo.countText);
  });

  it('Second Chance: a game with only him has 1 in and his own seat covered (the same as with the switch off)', () => {
    const row = (player_id: string, extra: Record<string, unknown> = {}) => ({ id: `row-${player_id}`, player_id, status: 'confirmed', payment_status: 'unpaid', display_name: player_id, phone_number: null, ...extra }) as any;
    expect(factsOf([row('alex')], 'alex')).toMatchObject({ inCount: 1, paidCount: 1, unpaid: [] });
    expect(factsOf([row('alex'), row('blair')], 'alex')).toMatchObject({ inCount: 2, paidCount: 1 });
  });

  it('the cancel warning: a booked game with only him gets the Telegram a booked game with ONE player in gets (not "no one in")', async () => {
    const run = async (who: 'nobody' | 'alex' | 'blair') => {
      const w = await world({ feed: cal(ev(TUE, TUE_END, 'Court #4', 'CR_13765@solo')) });
      await w.tick();
      const g = await w.app.db.prepare('SELECT * FROM sessions WHERE starts_at = ?').bind(TUE).first<any>();
      expect(g.booking_status).toBe('booked');
      if (who === 'alex') expect((await w.meIn(g.id)).status).toBe(200);
      if (who === 'blair') await w.join('Blair', g.id);
      // 10 hours before the cancel-by (12 hours before the start): the "still short, cancel?" warning.
      w.app.now = Date.parse(TUE) - 22 * HOUR + 5 * 60_000;
      const n = w.sent.length;
      await w.tick();
      // The calendar's own Telegrams aside (they start with their own words): the clock's warning, "Tuesday: no one in. Cancel court: ...".
      return w.sent.slice(n).filter((t) => !/^(CourtReserve|Court changed|Two bookings|Court is gone|Court still booked)/.test(t));
    };
    const nobody = await run('nobody');
    const alex = await run('alex');
    const blair = await run('blair');
    expect(nobody.length).toBe(1);
    expect(nobody[0]).toMatch(/no one in/);
    expect(alex).toEqual(blair);
    expect(alex[0]).toMatch(/1 player in/);
    expect(alex).not.toEqual(nobody);
  });
});

describe('Zip 121b / 141: a game with only him, everywhere a count shows', () => {
  it('Money: an unbooked game with only him has no Court row (no money card); a second person brings it back', async () => {
    const w = await world();
    const [g] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    w.app.now = Date.parse(g.ends_at) + HOUR;
    expect((await w.view(g.id)).court).toBeNull();
    w.app.now = Date.parse(g.starts_at) - DAY;
    await w.join('Blair', g.id);
    w.app.now = Date.parse(g.ends_at) + HOUR;
    expect((await w.view(g.id)).court).not.toBeNull();
  });

  it('the phone: an unbooked game with only him counts his name (1 in), the suggestion says 1 in, and a tap on I am in shows 2 in', () => {
    const game = (id: string, names: string[]) =>
      ({ id, bookingStatus: 'needs_booking', canceled: false, started: false, past: false, courtState: null, confirmed: names.map((name) => ({ name, attendanceConfirmed: false })), countText: '?', openSpots: 3, mine: null }) as any;
    const g = { group: { maxPlayers: 4 }, me: { name: 'Blair' }, credit: null, payDue: [], owed: [], suggestion: { sessionId: 'a', confirmedCount: 1 }, sessions: [game('a', ['Alex']), game('b', [])] } as any;
    const out = courtDisplay(g);
    expect(out.sessions[0].countText).not.toBe(out.sessions[1].countText);
    expect(out.suggestion!.confirmedCount).toBe(1);
    // An old server's flag (a page open across the deploy) changes nothing: one name, one head.
    const oldFlag = courtDisplay({ ...g, sessions: [{ ...game('a', ['Alex']), soloOrganizer: true }, game('b', [])] });
    expect(oldFlag.sessions[0].countText).toBe(out.sessions[0].countText);
    expect(oldFlag.suggestion!.confirmedCount).toBe(1);
    // Blair taps I'm in: drawn at once as a game of 2.
    const tapped = courtDisplay(applyOverlay(g, { a: 'join' }));
    expect(tapped.sessions[0].countText).toBe(courtDisplay({ ...g, sessions: [game('a', ['Alex', 'Blair']), game('b', [])] }).sessions[0].countText);
  });

  it('the drop Telegram: the last other player out of a game with only him left says 1 in now (his seat counts)', async () => {
    const w = await world();
    const [g] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    await w.join('Blair', g.id);
    w.app.now = Date.parse(g.starts_at) - 10 * HOUR;
    const n = w.sent.length;
    expect((await (await playerPhone(w, 'Blair')).call('POST', `/api/sessions/${g.id}/withdraw`, {})).status).toBe(200);
    await w.app.settle();
    const drop = w.sent.slice(n).find((t) => /dropped out/.test(t));
    expect(drop).toMatch(/1 in now/);
  });

  it('the night-before text link: a game with only him reads like a game with one player in (not like an empty one)', async () => {
    const w = await world();
    const [g, h, k] = await w.ahead();
    expect((await w.meIn(g.id)).status).toBe(200);
    await w.join('Blair', h.id);
    const go = async (s: any) => {
      const res = await w.app.client().call('POST', '/api/go', { token: await makeGoToken(SECRET, s.id, s.starts_at, w.app.now) });
      expect(res.status, res.text).toBe(200);
      return (res.data as { body: string }).body;
    };
    // The first line names the day; the rest is the count and the ask.
    w.app.now = Date.parse(g.starts_at) - 20 * HOUR;
    const solo = (await go(g)).split('\n').slice(1);
    w.app.now = Date.parse(h.starts_at) - 20 * HOUR;
    const one = (await go(h)).split('\n').slice(1);
    w.app.now = Date.parse(k.starts_at) - 20 * HOUR;
    const empty = (await go(k)).split('\n').slice(1);
    expect(solo).toEqual(one);
    expect(solo).not.toEqual(empty);
  });
});
