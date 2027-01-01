// Zip 185 (🎾185.autopilot): the site looks after itself (server/house.ts): the weekly look, "Alerts still work", the monthly backup card.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALERTS_TASK } from '../server/alerts';
import { CHECK_WORDS, houseCards, LOOK_TASK, lookNow } from '../server/house';
import { INTEGRITY_SQL } from '../server/integritySql';
import { integrityTs } from '../scripts/make-integrity-ts.mjs';
import { type World, world } from './zip175-world';

const SECRET = 'a-made-up-clock-secret-for-the-tests-only';
const DAY = 86_400_000;
const at = (s: string) => Date.parse(s);
/** 9:02 AM Eastern on a winter day (EST, UTC-5). */
const NINE = (d: string) => at(`${d}T14:02:00Z`);

async function ready(): Promise<World & { tick: () => Promise<void>; row: (t: string) => { detail: string | null; at: string } | undefined; home: () => Promise<any> }> {
  const w = await world();
  w.app.env.CRON_SECRET = SECRET;
  w.telegrams.length = 0;
  return Object.assign(w, {
    tick: async () => {
      const r = await w.app.client().call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
      expect(r.status, r.text).toBe(200);
      await w.app.settle();
    },
    row: (t: string) => w.app.db.raw.prepare('SELECT detail, at FROM task_log WHERE session_id IS NULL AND task = ?').get(t) as { detail: string | null; at: string } | undefined,
    home: async () => (await w.organizer.call('GET', '/api/admin/dashboard')).data,
  });
}

describe('the questions', () => {
  it('are the very ones asked before and after a deploy, each with plain words', async () => {
    expect(readFileSync('server/integritySql.ts', 'utf8')).toBe(integrityTs());
    const w = await world();
    const names = INTEGRITY_SQL.flatMap((sql) => Object.keys(w.app.db.raw.prepare(sql).get() as object)).filter((k) => !k.startsWith('info_'));
    expect(names.length).toBeGreaterThan(35);
    expect(Object.keys(CHECK_WORDS).sort()).toEqual([...names].sort());
    for (const words of Object.values(CHECK_WORDS)) expect(words).toMatch(/^[A-Z][^_—]+\.$/);
  });
  it('only at 9 AM Eastern, summer and winter', () => {
    const tz = 'America/Detroit';
    expect(lookNow(at('2026-12-28T14:02:00Z'), tz)).toBe(true);
    expect(lookNow(at('2026-07-06T13:14:00Z'), tz)).toBe(true);
    for (const no of ['2026-12-28T14:15:00Z', '2026-12-28T13:59:00Z', '2026-07-06T14:02:00Z']) expect(lookNow(at(no), tz), no).toBe(false);
  });
});

describe('the weekly look', () => {
  it('all fine: one row, no card, no Telegram, and not again for a week', async () => {
    const w = await ready();
    w.app.now = NINE('2026-11-02') - 3600_000;
    await w.tick();
    expect(w.row(LOOK_TASK)).toBeUndefined();
    w.app.now = NINE('2026-11-02');
    await w.tick();
    const first = w.row(LOOK_TASK)!;
    expect(JSON.parse(first.detail!)).toEqual({ checks: [], games: [] });
    expect((await w.home()).house).toBeUndefined();
    w.app.now += DAY;
    await w.tick();
    expect(w.row(LOOK_TASK)!.at).toBe(first.at);
    expect(w.telegrams).toEqual([]);
  });
  it('a past game never finalized: named, gone from the card at once when finalized, and the look clears itself the next day', async () => {
    const w = await ready();
    const g = w.games[0];
    await w.join(g.id, 'Blair', 'Casey');
    w.app.now = NINE('2026-11-06');
    while (w.app.now < at(g.startsAt) + 3 * DAY) w.app.now += DAY;
    await w.tick();
    const card = (await w.home()).house[0];
    expect(card).toMatchObject({ key: 'house:look', title: 'Something looks off', tone: 'amber' });
    expect(card.lines).toHaveLength(1);
    expect(card.lines[0]).toMatch(/^\w{3}, \w{3} \d+ was never finalized\.$/);
    expect(w.telegrams.filter((t: any) => /looks off/i.test(t.text))).toEqual([]);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true })).status).toBe(200);
    expect((await w.home()).house).toBeUndefined();
    w.app.now += DAY;
    await w.tick();
    expect(JSON.parse(w.row(LOOK_TASK)!.detail!)).toEqual({ checks: [], games: [] });
  });
  it('money that does not add up: plain words, no names, and the X stays until something else is wrong', async () => {
    const w = await ready();
    w.app.db.raw.prepare("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at) SELECT 'x', id, ?, 'used', 500, 0, '2026-10-20' FROM groups").run(w.byName.Blair);
    w.app.now = NINE('2026-11-02');
    await w.tick();
    const card = (await w.home()).house[0];
    expect(card.lines).toEqual(['A player’s credit is below $0.']);
    expect(JSON.stringify(w.row(LOOK_TASK))).not.toMatch(/Blair/);
    w.app.now += DAY;
    await w.tick();
    expect((await w.home()).house[0].sig).toBe(card.sig);
  });
  it('a look that cannot be made says so', async () => {
    const w = await ready();
    w.app.db.raw.exec('ALTER TABLE refund_requests RENAME TO x_gone');
    w.app.now = NINE('2026-11-02');
    await w.tick();
    expect(JSON.parse(w.row(LOOK_TASK)!.detail!)).toMatchObject({ failed: true });
    expect(houseCards({ nowMs: w.app.now, tz: 'America/Detroit', detail: w.row(LOOK_TASK)!.detail, drive: null, sessions: [], viewOnly: false })[0].lines).toEqual(['The weekly money check could not run.']);
  });
});

describe('"Alerts still work"', () => {
  const sent = (w: World) => w.telegrams.map((t: any) => String(t.text)).filter((t) => t.startsWith('Alerts still work'));
  const last = (w: World, atIso: string, ok: 0 | 1) => {
    w.app.db.raw.prepare('UPDATE organizer_alerts SET last_at = ?, last_ok = ?').run(atIso, ok);
    if (!w.app.db.raw.prepare('SELECT 1 FROM organizer_alerts').get()) w.app.db.raw.prepare('INSERT INTO organizer_alerts (group_id, last_at, last_ok) SELECT id, ?, ? FROM groups').run(atIso, ok);
  };
  it('one after 14 days with none, then quiet for 14 more', async () => {
    const w = await ready();
    last(w, '2026-11-02T15:00:00.000Z', 1);
    for (let d = 3; d <= 15; d++) {
      w.app.now = NINE(`2026-11-${String(d).padStart(2, '0')}`);
      last(w, '2026-11-02T15:00:00.000Z', 1);
      await w.tick();
    }
    expect(sent(w)).toEqual([]);
    w.app.now = NINE('2026-11-17');
    last(w, '2026-11-02T15:00:00.000Z', 1);
    await w.tick();
    w.app.now += 5 * 60_000;
    await w.tick();
    expect(sent(w)).toHaveLength(1);
    w.app.now = NINE('2026-11-19');
    await w.tick();
    expect(sent(w)).toHaveLength(1);
  });
  it('only a Telegram that went out counts: failed tries do not', async () => {
    const w = await ready();
    last(w, '2026-11-02T15:00:00.000Z', 1);
    w.app.now = NINE('2026-11-03');
    await w.tick();
    expect(w.row(ALERTS_TASK)!.at).toBe('2026-11-02T15:00:00.000Z');
    last(w, '2026-11-16T15:00:00.000Z', 0);
    w.app.now = NINE('2026-11-17');
    await w.tick();
    expect(sent(w)).toHaveLength(1);
  });
  it('a success, then a failure before the next 9 AM: the success still counts', async () => {
    const w = await ready();
    last(w, '2026-11-02T15:00:00.000Z', 1);
    w.app.now = NINE('2026-11-03');
    await w.tick();
    last(w, '2026-11-15T15:00:00.000Z', 1);
    w.app.now = at('2026-11-16T20:00:00Z');
    const fetchNow = w.app.env.TELEGRAM_FETCH;
    w.app.env.TELEGRAM_FETCH = (async () => new Response('{"ok":false}', { status: 500 })) as any;
    await w.organizer.call('POST', '/api/admin/alerts/test', {});
    w.app.env.TELEGRAM_FETCH = fetchNow;
    expect(w.row(ALERTS_TASK)!.at).toBe('2026-11-15T15:00:00.000Z');
    w.app.now = NINE('2026-11-18');
    await w.tick();
    expect(sent(w)).toEqual([]);
  });
  it('the alerts off, or Smart alerts off: nothing', async () => {
    for (const off of [{ enabled: false }, { smartAlerts: false }]) {
      const w = await ready();
      expect((await w.organizer.call('PUT', '/api/admin/alerts', off)).status).toBe(200);
      last(w, '2026-10-01T15:00:00.000Z', 1);
      w.app.now = NINE('2026-11-17');
      await w.tick();
      expect(sent(w)).toEqual([]);
    }
  });
});

describe('"Monthly backup"', () => {
  const cards = (now: string, viewOnly = false) => houseCards({ nowMs: at(now), tz: 'America/Detroit', detail: null, drive: null, sessions: [], viewOnly });
  it('from the 1st, a new situation each month, never for the read-only PIN', () => {
    expect(cards('2027-01-01T04:59:00Z')).toEqual([]);
    expect(cards('2027-01-01T05:00:00Z')).toEqual([{ key: 'house:backup', sig: '2027-01', tone: 'blue', title: 'Monthly backup', lines: [], file: '/api/admin/backup', button: 'Download' }]);
    expect(cards('2027-01-31T12:00:00Z')[0].sig).toBe('2027-01');
    expect(cards('2027-02-01T05:00:00Z')[0].sig).toBe('2027-02');
    expect(cards('2027-01-05T12:00:00Z', true)).toEqual([]);
  });
});
