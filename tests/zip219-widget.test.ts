// Zip 219 (🎾219.widget): the public feed Alex's iPhone widget reads (server/widgetFeed.ts, shared/widgetFeed.ts). Anyone can read it, so the
// first thing checked is what is NOT in it. Then: which games, which news, "new" (History opened on any device, 24 hours), the switch, and that
// it never writes. Made-up names only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Counted, countingDb } from '../dev/countingDb';
import { HISTORY_OPENED, WIDGET_FEED_OFF, widgetItems, widgetNames } from '../shared/widgetFeed';
import { world as mailWorld } from './zip175-world';
import { addGuest, admin, call, dash, drop, game, HOUR, join, markPaid, orgIn, selfPaid, type W, world } from './zip49-world';

const FEED = '/api/widget';
const raw = (w: W) => (w.app.db as any).raw;
const iso = (ms: number) => new Date(ms).toISOString();
/** A widget: no cookie, no key, nothing. */
const ask = async (w: W, path = FEED) => {
  const r = await w.app.client().call('GET', path);
  expect(r.status, r.text).toBe(200);
  return r.data;
};
const news = async (w: W) => ((await ask(w)).activity as { name: string; did: string }[]).map((a) => `${a.name} ${a.did}`);
const later = (w: W, ms = 61_000) => w.app.advance(ms);
const openHistory = async (w: W, path = '/api/admin/activity', c = w.organizer, headers: Record<string, string> = {}) => {
  const r = await c.call('GET', path, undefined, headers);
  expect(r.status, r.text).toBe(200);
  await w.app.settle();
};
const openedRows = (w: W) => raw(w).prepare('SELECT at, kind, session_id FROM task_log WHERE task = ?').all(HISTORY_OPENED).map((r: object) => ({ ...r }));
/** Every row of every table. */
const everything = (w: W) =>
  JSON.stringify(
    (raw(w).prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => [t.name, raw(w).prepare(`SELECT * FROM "${t.name}"`).all()]),
  );
let n = 0;
/** A History line written straight into the log (for lines other parts of the site write). */
const line = (w: W, sid: string | null, actor: string, action: string, details: unknown, when = w.app.now) =>
  raw(w)
    .prepare('INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) SELECT ?, id, ?, ?, ?, ?, ? FROM groups')
    .run(`z219-${n++}`, sid, actor, action, JSON.stringify(details), iso(when));

afterEach(() => vi.unstubAllGlobals());

describe('what anyone can read', () => {
  it('exactly these fields, and nothing private anywhere in the answer', async () => {
    const w = await world({ guests: true });
    for (const [name, phone] of [['Ryan Secretly', '(313) 555-0777'], ['Ryan Hidden', '(313) 555-0778'], ['Morgan Private', '(313) 555-0779']]) {
      w.byName[name] = (await admin(w, 'POST', '/api/admin/players', { name, phone })).data.id;
    }
    await admin(w, 'PUT', '/api/admin/group', { venueName: 'Club Nowhere', venueAddress: '1 Fake Street', zelleNumber: '313-555-0999' });
    const g = await game(w);
    raw(w).prepare("UPDATE sessions SET booking_status = 'booked', court = 13, note = 'The OGs' WHERE id = ?").run(g.id);
    await orgIn(w, g.id);
    await join(w, g.id, ['Ryan Secretly', 'Ryan Hidden']);
    later(w);
    await join(w, g.id, ['Morgan Private']);
    expect((await addGuest(w, g.id, 'Morgan Private', 'Sam Surname')).status).toBe(200);
    later(w);
    await selfPaid(w, g.id, 'Morgan Private');

    const r = await w.app.client().call('GET', FEED);
    expect(r.status).toBe(200);
    const feed = r.data;
    expect(Object.keys(feed).sort()).toEqual(['activity', 'games', 'on']);
    for (const x of feed.games) expect(Object.keys(x).sort()).toEqual(['circles', 'date', 'names', 'start']);
    for (const x of feed.activity) expect(Object.keys(x).sort()).toEqual(['date', 'did', 'name']);
    expect(feed.games[0]).toEqual({ date: '2026-10-27', start: '8:00 PM', names: ['Alex', 'Ryan S.', 'Ryan H.', 'Morgan', 'Sam (guest)'], circles: 5 });
    expect(feed.activity).toEqual([{ name: 'Morgan', did: 'paid', date: '2026-10-27' }, { name: 'Morgan', did: 'joined', date: '2026-10-27' }]);
    for (const secret of ['Secretly', 'Hidden', 'Private', 'Surname', '555', '$', '14', 'cents', 'venmo', 'organizer', 'Club', 'Fake Street', '13', 'OGs', 'court', g.id, w.groupKey, ...Object.values(w.byName)]) {
      expect(r.text.toLowerCase(), secret).not.toContain(secret.toLowerCase());
    }
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(r.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('GET only', async () => {
    const w = await world();
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) expect((await w.app.client().call(m, FEED, m === 'DELETE' ? undefined : {})).status, m).toBe(405);
  });

  it('first names; a shared first name gets one letter, never more; the same person twice is not a clash', () => {
    const name = widgetNames(['Ryan Secretly', 'Ryan Hidden', 'Morgan Private', 'morgan  private', 'Kit', 'Kit (2)', 'Lee']);
    expect(['Ryan Secretly', 'ryan hidden', 'Morgan Private', 'Kit', 'Kit (2)', 'Lee', 'New Person', 'Surname, Jane'].map(name)).toEqual(['Ryan S.', 'ryan H.', 'Morgan', 'Kit', 'Kit', 'Lee', 'New', 'Jane']);
  });
});

describe('the games', () => {
  it('the next 2, soonest first, at least 4 circles; the same people in the same order as the player page', async () => {
    const w = await world();
    const [a, b] = [await game(w, 0), await game(w, 1)];
    await join(w, a.id, ['Casey', 'Blair', 'Devon', 'Emery', 'Frankie', 'Gale']);
    await join(w, b.id, ['Blair']);
    const feed = await ask(w);
    expect(feed.games.map((g: any) => [g.date, g.names, g.circles])).toEqual([
      ['2026-10-27', ['Casey', 'Blair', 'Devon', 'Emery', 'Frankie', 'Gale'], 6],
      ['2026-10-29', ['Blair'], 4],
    ]);
    // Until it ends, a game that started is still the next one, as on the player page; then it goes.
    w.app.now = a.end - 1000;
    expect((await ask(w)).games[0].date).toBe('2026-10-27');
    w.app.now = a.end + 1000;
    expect((await ask(w)).games[0].date).toBe('2026-10-29');
  });

  it('a canceled game and a hidden game are left out, and so is news about them; a hidden game someone joined is back, as on the player page', async () => {
    const w = await world();
    expect((await admin(w, 'PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    const [a, b, c] = [await game(w, 0), await game(w, 1), await game(w, 2)];
    await join(w, a.id, ['Blair']);
    later(w);
    await join(w, c.id, ['Casey']);
    expect(await news(w)).toEqual(['Casey joined', 'Blair joined']);
    expect((await admin(w, 'POST', `/api/admin/sessions/${a.id}/decision`, { decision: 'cancel', confirm: true, reason: 'Snow' })).status).toBe(200);
    expect((await admin(w, 'POST', `/api/admin/sessions/${b.id}/hide-from-list`, { hidden: true })).status).toBe(200);
    const day = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
    let feed = await ask(w);
    expect(feed.games[0].date).toBe(day(c.start));
    expect(feed.games).toHaveLength(2);
    expect(feed.activity).toEqual([{ name: 'Casey', did: 'joined', date: day(c.start) }]);
    line(w, b.id, 'Devon', 'player_withdraw', { player: 'Devon', result: 'withdrawn' });
    expect(await news(w)).toEqual(['Casey joined']);
    await join(w, b.id, ['Emery']);
    feed = await ask(w);
    expect(feed.games.map((g: any) => g.date)).toEqual([day(b.start), day(c.start)]);
    const page = (await call(w, 'Blair', 'GET', '/api/group')).data.sessions.filter((s: any) => !s.canceled).slice(0, 2);
    expect(feed.games.map((g: any) => g.date)).toEqual(page.map((s: any) => day(Date.parse(s.startsAt))));
  });

  it('no games at all is an empty list, and a site with no group answers quietly', async () => {
    const w = await world();
    raw(w).exec("UPDATE sessions SET status = 'canceled'");
    expect(await ask(w)).toEqual({ on: true, games: [], activity: [] });
    raw(w).exec('PRAGMA foreign_keys = OFF; DELETE FROM groups');
    expect(await ask(w)).toEqual({ on: false, games: [], activity: [] });
  });
});

describe('the news', () => {
  it('the 2 newest of joined, dropped and paid, newest first', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair', 'Casey']);
    later(w);
    await selfPaid(w, g.id, 'Blair');
    later(w);
    await drop(w, g.id, 'Casey');
    expect((await ask(w)).activity).toEqual([{ name: 'Casey', did: 'dropped', date: '2026-10-27' }, { name: 'Blair', did: 'paid', date: '2026-10-27' }]);
  });

  it('never anything Alex did: his own in and out, Mark paid, putting someone in or out, acting as a player', async () => {
    const w = await world();
    const g = await game(w);
    await orgIn(w, g.id);
    await orgIn(w, g.id, false);
    for (const action of ['confirm', 'withdraw', 'confirm']) {
      await admin(w, 'POST', `/api/admin/sessions/${g.id}/roster`, { playerId: w.byName.Blair, action });
      later(w);
    }
    await markPaid(w, g.id, 'Blair');
    line(w, g.id, 'organizer as Casey', 'player_join', { player: 'Casey', result: 'confirmed' });
    line(w, g.id, 'organizer as Casey', 'player_self_paid', { player: 'Casey' });
    line(w, g.id, 'Casey', 'player_join', { player: 'Casey', result: 'confirmed', organizer: true });
    // His own name on the player page (no mark on the line) is still him.
    line(w, g.id, 'Alex', 'player_join', { player: 'Alex', result: 'confirmed' });
    expect(await news(w)).toEqual([]);
    // Also while the site knows him only by the name in Settings.
    raw(w).exec('UPDATE groups SET organizer_player_id = NULL');
    expect(await news(w)).toEqual([]);
  });

  it('only real spots, only games: a waitlist, a no, a tournament, credit and a broken line say nothing', async () => {
    const w = await world();
    const g = await game(w);
    line(w, g.id, 'Blair', 'player_join', { player: 'Blair', result: 'waitlisted' });
    line(w, g.id, 'Blair', 'player_decline', { player: 'Blair' });
    line(w, g.id, 'Blair', 'credit_used', { player: 'Blair', amountCents: 1400 });
    line(w, g.id, 'Blair', 'player_withdraw', {});
    line(w, null, 'Blair', 'tournament_signup', { player: 'Blair' });
    line(w, null, 'Blair', 'player_join', { player: 'Blair', result: 'confirmed' });
    raw(w).prepare("INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) SELECT 'z219-bad', id, ?, 'Blair', 'player_withdraw', 'not json', ? FROM groups").run(g.id, iso(w.app.now));
    expect(await news(w)).toEqual([]);
  });

  it('a double tap counts once, as in the History badge; the same thing 2 minutes apart counts twice', async () => {
    const w = await world();
    const g = await game(w);
    const t = w.app.now;
    line(w, g.id, 'Blair', 'player_withdraw', { player: 'Blair' }, t);
    line(w, g.id, 'Blair', 'player_withdraw', { player: 'Blair' }, t + 30_000);
    w.app.now = t + 40_000;
    expect(await news(w)).toEqual(['Blair dropped']);
    line(w, g.id, 'Blair', 'player_withdraw', { player: 'Blair' }, t + 180_000);
    w.app.now = t + 200_000;
    expect(await news(w)).toEqual(['Blair dropped', 'Blair dropped']);
  });

  it('a Venmo email that confirms an I paid is not a second item; one for a player who never tapped is "paid"', async () => {
    const w = await world();
    const g = await game(w);
    line(w, g.id, 'Blair', 'player_self_paid', { player: 'Blair' });
    later(w);
    line(w, g.id, 'organizer', 'marked_paid', { player: 'Blair', confirmed: true, venmo: true });
    expect(await news(w)).toEqual(['Blair paid']);
    later(w);
    line(w, g.id, 'organizer', 'marked_paid', { player: 'Casey', amountCents: 1400, venmo: true, venmoId: 'x' });
    line(w, g.id, 'organizer', 'marked_paid', { player: 'Devon', amountCents: 1400, venmoId: 'y' });
    expect(await news(w)).toEqual(['Casey paid', 'Blair paid']);
  });

  it('real Venmo emails on a seat with a guest: the host, once, and no letter of his surname', async () => {
    const host = 'Rowan Secretname';
    const start = async () => {
      const w = await mailWorld({ players: [host] });
      const id = w.games[0].id;
      await w.join(id, host);
      w.app.advance(61_000);
      const feed = async () => (await w.app.client().call('GET', FEED)).data;
      const mail = async (amount: string) => {
        w.app.advance(61_000);
        expect((await w.send({ from: host, amount, who: host })).result).toBe('marked_paid');
        w.app.advance(61_000);
      };
      const news = async () => ((await feed()).activity as { name: string; did: string }[]).map((a) => `${a.name} ${a.did}`);
      return { w, id, feed, mail, news };
    };
    // I paid, then a guest, then one email for both: still one "paid".
    const a = await start();
    await a.w.iPaid(a.id, host);
    await a.w.guest(a.id, host, 'Cam');
    await a.mail('$28.00');
    expect(await a.news()).toEqual(['Rowan paid', 'Rowan joined']);
    expect((await a.feed()).games[0].names).toEqual(['Rowan', 'Cam (guest)']);
    // The same with the I paid already seen in History: the email that confirms it is not news again.
    const b = await start();
    await b.w.iPaid(b.id, host);
    b.w.app.advance(61_000);
    await b.w.organizer.call('GET', '/api/admin/activity');
    await b.w.app.settle();
    await b.w.guest(b.id, host, 'Cam');
    await b.mail('$28.00');
    expect(await b.news()).toEqual([]);
    // Never tapped I paid: the email is the news, in the host's name, and Alex's Unmark takes it back.
    const c = await start();
    await c.w.markPaid(c.id, host);
    await c.w.guest(c.id, host, 'Cam');
    await c.mail('$14.00');
    expect(await c.news()).toEqual(['Rowan paid', 'Rowan joined']);
    expect((await c.w.organizer.call('POST', `/api/admin/sessions/${c.id}/payment`, { playerId: c.w.byName[host], paid: false })).status).toBe(200);
    expect(await c.news()).toEqual(['Rowan joined']);
  });

  it('a payment taken back since is not news; paid again is, once', () => {
    const l = (action: string, who = 'Blair', details = {}) => ({ game: 'g', who, action, details });
    const did = (...x: ReturnType<typeof l>[]) => widgetItems(x).map((i) => `${i.line.who} ${i.did}`);
    for (const undo of ['player_self_unpaid', 'marked_unpaid', 'payment_claim_cleared']) expect(did(l(undo), l('player_self_paid'), l('player_self_paid', 'Casey'))).toEqual(['Casey paid']);
    expect(did(l('player_self_paid'), l('marked_unpaid'), l('player_self_paid'))).toEqual(['Blair paid']);
  });

  it('Alex taking a payment back clears it from the feed, on the real buttons', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    later(w);
    await selfPaid(w, g.id, 'Blair');
    expect(await news(w)).toEqual(['Blair paid', 'Blair joined']);
    later(w);
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: w.byName.Blair, paid: false })).status).toBe(200);
    expect(await news(w)).toEqual(['Blair joined']);
  });
});

describe('"new": since History was last opened, and under 24 hours old', () => {
  it('24 hours', async () => {
    const w = await world();
    const g = await game(w, 1);
    await join(w, g.id, ['Blair']);
    later(w, 24 * HOUR - 1);
    expect(await news(w)).toEqual(['Blair joined']);
    later(w, 1);
    expect(await news(w)).toEqual([]);
  });

  it('opening History on any device clears it for the widget; what comes after is new again; the newest time wins', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    later(w);
    const laptop = w.app.client();
    expect((await laptop.call('POST', '/api/admin/login', { pin: '246810' })).status).toBe(200);
    await openHistory(w, '/api/admin/activity', laptop);
    expect(openedRows(w)).toEqual([{ at: iso(w.app.now), kind: 'mark', session_id: null }]);
    expect(await news(w)).toEqual([]);
    later(w);
    await join(w, g.id, ['Casey']);
    expect(await news(w)).toEqual(['Casey joined']);
    later(w);
    await openHistory(w);
    const newest = iso(w.app.now);
    expect(openedRows(w)).toHaveLength(1);
    w.app.advance(-90_000);
    await openHistory(w, '/api/admin/activity', laptop);
    expect(openedRows(w)).toEqual([{ at: newest, kind: 'mark', session_id: null }]);
  });

  it('only a real open counts: not Older, not one player’s lines, not Home, not Pretend, not the read-only PIN, not signed out', async () => {
    const w = await world();
    w.app.env.ORGANIZER_READONLY_PIN = '58302917';
    const viewer = w.app.client();
    expect((await viewer.call('POST', '/api/admin/login', { pin: '58302917' })).status).toBe(200);
    await openHistory(w, `/api/admin/activity?before=${encodeURIComponent(iso(w.app.now))}`);
    await openHistory(w, `/api/admin/activity?player=${w.byName.Blair}`);
    await openHistory(w, '/api/admin/dashboard');
    await openHistory(w, '/api/admin/activity', w.organizer, { 'X-Pretend-Now': iso(w.app.now + 99 * HOUR) });
    await openHistory(w, '/api/admin/activity', viewer);
    expect((await w.app.client().call('GET', '/api/admin/activity')).status).toBe(401);
    await w.app.settle();
    expect(openedRows(w)).toEqual([]);
    // And the feed itself is the same for a phone that carries any sign-in.
    expect((await viewer.call('GET', FEED)).data).toEqual(await ask(w));
  });

  it('a visit to History is not a change: no open admin or player screen reloads for it, and the badge stays as it was', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    await openHistory(w);
    later(w);
    const seen = encodeURIComponent(iso(w.app.now - 120_000));
    const look = async () => [
      (await admin(w, 'GET', '/api/admin/version')).text,
      (await call(w, 'Blair', 'GET', '/api/group/version')).text,
      (await admin(w, 'GET', `/api/admin/dashboard?seen=${seen}`)).data.historyNew,
    ];
    await look();
    const before = await look();
    await openHistory(w);
    expect(await look()).toEqual(before);
    expect(before[2]).toBe(1);
  });
});

describe('the switch', () => {
  it('on by default; off says nothing at all; on again brings it back; only the signed-in organizer', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    expect((await dash(w)).widgetFeedOff).toBeUndefined();
    expect((await call(w, 'Blair', 'PUT', '/api/admin/widget-feed-switch', { on: false })).status).toBe(401);
    expect((await admin(w, 'PUT', '/api/admin/widget-feed-switch', { on: 'no' })).status).toBe(400);
    expect((await admin(w, 'PUT', '/api/admin/widget-feed-switch', { on: false })).data).toEqual({ ok: true, on: false });
    expect(await ask(w)).toEqual({ on: false, games: [], activity: [] });
    expect((await dash(w)).widgetFeedOff).toBe(true);
    expect(raw(w).prepare('SELECT COUNT(*) AS n FROM task_log WHERE task = ?').get(WIDGET_FEED_OFF).n).toBe(1);
    expect((await admin(w, 'PUT', '/api/admin/widget-feed-switch', { on: true })).status).toBe(200);
    expect((await ask(w)).games[0].names).toEqual(['Blair']);
    expect((await dash(w)).widgetFeedOff).toBeUndefined();
    const said = raw(w).prepare("SELECT action FROM admin_audit_log WHERE action LIKE 'widget%' ORDER BY rowid").all().map((r: any) => r.action);
    expect(said).toEqual(['widget_feed_off', 'widget_feed_on']);
  });
});

describe('it changes nothing and costs next to nothing', () => {
  it('not one row changes, however often and whoever asks', async () => {
    const w = await world({ guests: true });
    const g = await game(w);
    await join(w, g.id, ['Blair', 'Casey']);
    await dash(w);
    await w.app.settle();
    const before = everything(w);
    for (const path of [FEED, `${FEED}?x=1`, `${FEED}?seen=2020-01-01`]) await ask(w, path);
    await admin(w, 'GET', FEED);
    await call(w, 'Blair', 'GET', FEED);
    await w.app.settle();
    expect(everything(w)).toBe(before);
  });

  it('2 database trips, 1 while it is off, reads only; the History list is read before its visit is saved', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    w.app.env.DB = countingDb(w.app.db, c);
    await ask(w);
    expect([c.trips, c.statements]).toEqual([2, 6]);
    await admin(w, 'PUT', '/api/admin/widget-feed-switch', { on: false });
    c.trips = 0;
    await ask(w);
    expect(c.trips).toBe(1);
    // (How many trips History and admin Home may take: tests/zip143-speed-guard.test.ts.)
    c.seq = [];
    await openHistory(w);
    const list = c.seq.findIndex((q) => q.includes('FROM admin_audit_log a LEFT JOIN'));
    expect([list > 0, c.seq.length - 1 > list, c.seq.at(-1)], c.seq.join('\n')).toEqual([true, true, 'BATCH(2)']);
    expect(openedRows(w)).toHaveLength(1);
  });

  it('Cloudflare keeps one answer for every address; opening History and the switch drop it', async () => {
    const w = await world();
    const g = await game(w);
    await join(w, g.id, ['Blair']);
    const kept = new Map<string, Response>();
    const cache = {
      match: async (k: string) => kept.get(k)?.clone(),
      put: async (k: string, r: Response) => void kept.set(k, r),
      delete: async (k: string) => kept.delete(k),
    };
    vi.stubGlobal('caches', { default: cache });
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    w.app.env.DB = countingDb(w.app.db, c);
    await ask(w);
    await w.app.settle();
    expect(c.trips).toBe(2);
    expect(await ask(w, `${FEED}?again=${Math.random()}`)).toMatchObject({ on: true, activity: [{ name: 'Blair' }] });
    expect(c.trips).toBe(2);
    expect([...kept.keys()]).toEqual(['https://club.example/api/widget']);
    await openHistory(w);
    expect(await news(w)).toEqual([]);
    await w.app.settle();
    expect(kept.size).toBe(1);
    await admin(w, 'PUT', '/api/admin/widget-feed-switch', { on: false });
    expect(await ask(w)).toEqual({ on: false, games: [], activity: [] });
  });
});
