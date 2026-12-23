import { describe, expect, it } from 'vitest';
import { DAY, firstSession, HOUR, playerPhone, setupGroup, TestApp } from './harness';
import { cleanActivity, doneByOthers } from '../shared/activity';
import type { ActivityEntry } from '../shared/api';
import { cleanSeen, HISTORY_BADGE_CAP, HISTORY_BADGE_SCAN, historyBadgeSpoken, historyBadgeText } from '../shared/historyBadge';
import { handleApi } from '../server/app';
import { historyNewRead } from '../server/historyBadge';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { buildSmallPreview } from '../scripts/preview-world-small';

// Zip 108 (🎾108.badges): the History tab's green number.
//   1. The words and the cap: nothing at 0, the number to 9, "9+" past it; the spoken line.
//   2. The count, on the real server: entries by anyone but the organizer AFTER the phone's last-seen time, the same rule as History's
//      NEW group (shared/activity.ts doneByOthers, checked row by row against the SQL); capped at 10; no last-seen time, no count.
//   3. It rides the dashboard: the same trips with and without it (one more statement in the shared trip), and the 5 second check unchanged.

type Ctx = Awaited<ReturnType<typeof setupGroup>>;
const raw = (ctx: Ctx) => (ctx.app.db as any).raw;
const iso = (ms: number) => new Date(ms).toISOString();
const dash = async (ctx: Ctx, seen?: string) => {
  const r = await ctx.organizer.call('GET', `/api/admin/dashboard${seen ? `?seen=${encodeURIComponent(seen)}` : ''}`);
  expect(r.status, r.text).toBe(200);
  return r.data;
};
let n = 0;
const addRow = (ctx: Ctx, at: number, actor: string, details: unknown, action = 'player_join') =>
  raw(ctx)
    .prepare('INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) SELECT ?, id, NULL, ?, ?, ?, ? FROM groups')
    .run(`z108-${n++}`, actor, action, typeof details === 'string' ? details : JSON.stringify(details), iso(at));

describe('zip 108: the badge words', () => {
  it('nothing at 0, the number up to 9, "9+" past it', () => {
    expect(historyBadgeText(undefined)).toBeNull();
    expect(historyBadgeText(0)).toBeNull();
    expect(historyBadgeText(1)).toBe('1');
    expect(historyBadgeText(9)).toBe('9');
    expect(historyBadgeText(10)).toBe('9+');
    expect(historyBadgeSpoken(3)).toBe('3 new in History');
    expect(historyBadgeSpoken(10)).toBe('More than 9 new in History');
  });
  it('a last-seen time is cleaned to the log’s own ISO form; anything else is no time', () => {
    expect(cleanSeen('2026-11-29T23:00:00.000Z')).toBe('2026-11-29T23:00:00.000Z');
    expect(cleanSeen('2026-11-29T18:00:00-05:00')).toBe('2026-11-29T23:00:00.000Z');
    for (const bad of [null, undefined, '', 'yesterday', 'x'.repeat(60), "2026' OR 1=1 --"]) expect(cleanSeen(bad as any)).toBeNull();
  });
});

describe('zip 108: the count on the server', () => {
  it('no last-seen time sent: no count, and the answer is exactly as before', async () => {
    const ctx = await setupGroup();
    const d = await dash(ctx);
    expect(d.historyNew).toBeUndefined();
    expect(d.historySeen).toBeUndefined();
    const bad = await dash(ctx, 'not a time');
    expect(bad.historyNew).toBeUndefined();
  });

  it('a player’s own taps after last seen count; the organizer’s own (Home, as a player, and their own I’m in) never do', async () => {
    const ctx = await setupGroup();
    const game = await firstSession(ctx);
    const seen = iso(ctx.app.now);
    expect((await dash(ctx, seen)).historyNew).toBe(0);
    ctx.app.advance(60_000);
    // Two player taps (Blair in, Casey in), from their own phones.
    for (const who of ['Blair', 'Casey']) {
      const r = await (await playerPhone(ctx, who)).call('POST', `/api/sessions/${game.id}/join`, {});
      expect(r.status, r.text).toBe(200);
    }
    // The organizer by hand on Home (Devon in), and the organizer's own I'm in (logged under their real name, marked organizer): neither counts.
    const add = await ctx.organizer.call('POST', `/api/admin/sessions/${game.id}/roster`, { playerId: ctx.byName.Devon, action: 'confirm' });
    expect(add.status, add.text).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' })).status).toBe(200);
    const me = await ctx.organizer.call('POST', `/api/admin/sessions/${game.id}/me`, { in: true });
    expect(me.status, me.text).toBe(200);
    const d = await dash(ctx, seen);
    expect(d.historySeen).toBe(seen);
    expect(d.historyNew).toBe(2);
    // Every row written since, judged by History's own rule: exactly the two player taps.
    const rows = raw(ctx).prepare('SELECT actor_label, details_json FROM admin_audit_log WHERE created_at > ?').all(seen) as any[];
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.filter((r) => doneByOthers({ actorLabel: r.actor_label, details: JSON.parse(r.details_json) })).length).toBe(2);
    // The organizer's own I'm in really was logged (under their real name, marked organizer), and did not count.
    expect(rows.some((r) => r.actor_label === 'Alex' && JSON.parse(r.details_json).organizer === true)).toBe(true);
  });

  it('the SQL is History’s rule (doneByOthers) row for row: labels, capitals, “organizer as”, the organizer flag, bad JSON', async () => {
    const ctx = await setupGroup();
    const seen = ctx.app.now;
    const cases: [string, unknown][] = [
      ['organizer', {}],
      ['organizer as Blair', { player: 'Blair' }],
      ['organizer as ', {}], // no name after "as ": the regex wants one, so it counts as someone else
      ['Organizer', {}], // a capital O: not the organizer's label
      ['Blair', { player: 'Blair' }],
      ['Alex', { player: 'Alex', organizer: true }], // the organizer's own I'm in, under their real name
      ['Alex', { player: 'Alex', organizer: 1 }], // only `true` is the organizer's mark
      ['Alex', { player: 'Alex', organizer: 'true' }],
      ['Casey', 'not json'],
      ['Casey', '[1,2]'],
      ['clock', { auto: true }],
    ];
    for (let i = 0; i < cases.length; i++) {
      const sqlCount = async () => (await dash(ctx, iso(seen + i * 1000 + 500))).historyNew;
      addRow(ctx, seen + (i + 1) * 1000, cases[i][0], cases[i][1]);
      const parsed = (() => {
        try {
          const v = JSON.parse(typeof cases[i][1] === 'string' ? (cases[i][1] as string) : JSON.stringify(cases[i][1]));
          return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
        } catch {
          return {};
        }
      })();
      const js = doneByOthers({ actorLabel: cases[i][0], details: parsed }) ? 1 : 0;
      expect(await sqlCount(), `${cases[i][0]} ${JSON.stringify(cases[i][1])}`).toBe(js);
    }
  });

  it('only entries AFTER last seen (one at exactly that time is already seen), capped at 10 ("9+")', async () => {
    const ctx = await setupGroup();
    const t = ctx.app.now + HOUR;
    addRow(ctx, t - 1000, 'Blair', { player: 'Blair' });
    addRow(ctx, t, 'Blair', { player: 'Blair' });
    expect((await dash(ctx, iso(t))).historyNew).toBe(0);
    // Each tap a different game seat (identical taps a minute apart count once; see the double-tap test).
    for (let i = 1; i <= 9; i++) addRow(ctx, t + i * 1000, 'Casey', { player: 'Casey', seat: i });
    expect((await dash(ctx, iso(t))).historyNew).toBe(9);
    addRow(ctx, t + 10_000, 'Casey', { player: 'Casey', seat: 10 });
    expect((await dash(ctx, iso(t))).historyNew).toBe(10);
    for (let i = 11; i <= 30; i++) addRow(ctx, t + i * 1000, 'Casey', { player: 'Casey', seat: i });
    expect((await dash(ctx, iso(t))).historyNew).toBe(HISTORY_BADGE_CAP);
    // A later last-seen time: only what came after it.
    expect((await dash(ctx, iso(t + 27_500))).historyNew).toBe(3);
    // Nothing yet after a time in the future (a phone's clock ahead).
    expect((await dash(ctx, iso(t + DAY))).historyNew).toBe(0);
  });

  it('a double tap counts once, as History shows it; the badge is never higher than History’s green rows', async () => {
    // [actor, action, details, seconds after the start]: each group is its own case, an hour apart from the next.
    type Row = [string, string, unknown, number];
    const cases: { rows: Row[]; same: boolean }[] = [
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Blair', 'player_join', { player: 'Blair' }, 10]], same: true }, // 1
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Blair', 'player_join', { player: 'Blair' }, 60]], same: true }, // 1, a minute exactly
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Blair', 'player_join', { player: 'Blair' }, 61]], same: true }, // 2
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 5], ['Blair', 'player_join', { player: 'Blair' }, 5]], same: true }, // 1, same moment
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Blair', 'player_withdraw', { player: 'Blair' }, 10]], same: true }, // 2
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Casey', 'player_join', { player: 'Blair' }, 10]], same: true }, // 2
      { rows: [['Blair', 'player_join', { player: 'Blair', n: 1 }, 0], ['Blair', 'player_join', { player: 'Blair', n: 2 }, 10]], same: true }, // 2
      { rows: [['organizer', 'roster_confirm', { player: 'Blair' }, 0], ['organizer', 'roster_confirm', { player: 'Blair' }, 10]], same: true }, // 0
      // A chain 40 seconds apart: History keeps the first and third (2); the badge counts 1. Lower, never higher.
      { rows: [['Blair', 'player_join', { player: 'Blair' }, 0], ['Blair', 'player_join', { player: 'Blair' }, 40], ['Blair', 'player_join', { player: 'Blair' }, 80]], same: false },
    ];
    for (const c of cases) {
      const ctx = await setupGroup();
      const t = ctx.app.now + HOUR;
      for (const [actor, action, details, sec] of c.rows) addRow(ctx, t + 1000 + sec * 1000, actor, details, action);
      const sql = (await dash(ctx, iso(t))).historyNew;
      const entries: ActivityEntry[] = raw(ctx)
        .prepare('SELECT * FROM admin_audit_log WHERE created_at > ? ORDER BY created_at DESC')
        .all(iso(t))
        .map((r: any) => ({ id: r.id, actorLabel: r.actor_label, action: r.action, details: JSON.parse(r.details_json), createdAt: r.created_at, sessionStartsAt: null }));
      const green = cleanActivity(entries).filter((e) => doneByOthers(e)).length;
      if (c.same) expect(sql, JSON.stringify(c.rows)).toBe(green);
      else expect(sql, JSON.stringify(c.rows)).toBeLessThan(green);
    }
  });

  it('cheap: it looks at the newest 200 entries since last seen at most (an organizer’s busy evening still leaves the newest player taps counted)', async () => {
    const ctx = await setupGroup();
    const t = ctx.app.now + HOUR;
    addRow(ctx, t + 1000, 'Blair', { player: 'Blair' }); // the oldest, below 200 newer organizer rows
    for (let i = 0; i < HISTORY_BADGE_SCAN; i++) addRow(ctx, t + 2000 + i, 'organizer', {}, 'court_state');
    addRow(ctx, t + 5000, 'Casey', { player: 'Casey' });
    expect((await dash(ctx, iso(t))).historyNew).toBe(1);
    // The plan of the read walks the (group_id, created_at) index.
    const plan = raw(ctx)
      .prepare(`EXPLAIN QUERY PLAN ${historyNewRead('g', '2026-01-01T00:00:00.000Z').sql}`)
      .all('g', '2026-01-01T00:00:00.000Z')
      .map((r: any) => r.detail)
      .join(' | ');
    // Both the scan and the double-tap check walk the index; nothing reads the whole log.
    // Zip 148: with migration 0034 the double-tap check (same kind of line) may walk idx_audit_group_action_time instead; either is a bounded range.
    expect(plan.match(/USING INDEX idx_audit_group(_action)?_time/g)?.length).toBe(2);
    expect(plan).toContain('USING INDEX idx_audit_group_time');
    expect(plan).not.toMatch(/SCAN admin_audit_log|SCAN b\b/);
    expect(plan).not.toMatch(/TEMP B-TREE/);
  });

  it('the read-only PIN gets the count too (a read, nothing written)', async () => {
    const app = new TestApp();
    (app.env as any).ORGANIZER_READONLY_PIN = '86420135';
    const ctx = await setupGroup(app);
    const ro = app.client();
    expect((await ro.call('POST', '/api/admin/login', { pin: '86420135' }, { Origin: 'https://club.example' })).status).toBe(200);
    addRow(ctx, app.now + 1000, 'Blair', { player: 'Blair' });
    const before = raw(ctx).prepare('SELECT COUNT(*) AS n FROM admin_audit_log').get().n;
    const r = await ro.call('GET', `/api/admin/dashboard?seen=${encodeURIComponent(iso(app.now))}`);
    expect(r.status).toBe(200);
    expect(r.data.viewOnly).toBe(true);
    expect(r.data.historyNew).toBe(1);
    expect(raw(ctx).prepare('SELECT COUNT(*) AS n FROM admin_audit_log').get().n).toBe(before);
  });
});

describe('zip 108: it rides the dashboard (ADMIN SPEED RULE)', () => {
  it('the same trips with and without the last-seen time (one more statement, in the shared trip); the 5 second check unchanged', async () => {
    const at = Date.parse('2026-11-18T18:30:00.000Z');
    const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true });
    const base = createNodeD1(':memory:');
    base.raw.exec(sql);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    const env: any = { DB: countingDb(base, c), PREVIEW_CALM: 'on' };
    const call = async (method: string, path: string, cookie = '', body?: unknown) => {
      const h = new Headers({ Origin: 'https://preview.example' });
      if (cookie) h.set('Cookie', cookie);
      if (body !== undefined) h.set('Content-Type', 'application/json');
      c.trips = 0;
      c.statements = 0;
      c.sql = [];
      const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, at, () => {});
      const text = await res.text();
      expect(res.status, text).toBe(200);
      return { res, data: JSON.parse(text), trips: c.trips, statements: c.statements };
    };
    const admin = (await call('POST', '/api/admin/login', '', { pin: '739514' })).res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    await call('GET', '/api/admin/dashboard', admin);
    const plain = await call('GET', '/api/admin/dashboard', admin);
    const seen = iso(at - DAY);
    await call('GET', `/api/admin/dashboard?seen=${encodeURIComponent(seen)}`, admin);
    const withSeen = await call('GET', `/api/admin/dashboard?seen=${encodeURIComponent(seen)}`, admin);
    expect(plain.trips).toBe(3); // Zip 181: was 4
    expect(withSeen.trips).toBe(plain.trips);
    expect(withSeen.statements).toBe(plain.statements + 1);
    expect(typeof withSeen.data.historyNew).toBe('number');
    expect(withSeen.data.historySeen).toBe(seen);
    const { historyNew: _n, historySeen: _s, ...rest } = withSeen.data;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(plain.data));
    const v = await call('GET', '/api/admin/version', admin);
    expect(v.trips).toBe(2);
    expect(v.statements).toBe(17); // Zip 183: was 16; the Pickup tourney switch is on in the preview (its one read rides the same trip; off: none)
  }, 60_000);
});
