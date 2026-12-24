// Zip 188 (🎾188.autofinal): a game nobody touched finalizes itself at noon the next day (shared/autoFinalize.ts, server/autoFinalize.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { AUTO_DONE_TASK, AUTO_HOLD_TASK, autoNoonMs } from '../shared/autoFinalize';
import { visibleTasks } from '../src/pages/admin/doNow';
import { buildTodo, homeBadgeCount } from '../src/pages/admin/todo';
import { ZIP188_GAME } from '../server/zip188Test';
import { world } from './zip175-world';

const SECRET = 'a-made-up-clock-secret-for-the-tests-only';
const TZ = 'America/New_York';
const MIN = 60_000;
const HOUR = 60 * MIN;
const ms = (s: string) => Date.parse(s);
const FOUR = ['Blair', 'Casey', 'Devon'];

type W = Awaited<ReturnType<typeof ready>>;
async function ready(opts: { on?: boolean; env?: Record<string, unknown> } = {}) {
  const w = await world({ env: opts.env });
  w.app.env.CRON_SECRET = SECRET;
  const db = w.app.db.raw;
  const flip = async (on: boolean) => expect((await w.organizer.call('PUT', '/api/admin/auto-finalize-switch', { on })).status).toBe(200);
  if (opts.on !== false) await flip(true);
  const out = {
    ...w,
    flip,
    db,
    tick: async (at?: number) => {
      if (at !== undefined) w.app.now = at;
      const r = await w.app.client().call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
      expect(r.status, r.text).toBe(200);
      await w.app.settle();
      return r.data as { skipped?: string };
    },
    game: (id: string) => db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, any>,
    book: async (id: string) => expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/court-status`, { status: 'booked' })).status).toBe(200),
    /** Alex himself in. */
    me: async (id: string) => expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: w.byName.Alex, action: 'confirm' })).status).toBe(200),
    move: (id: string, startsAt: string, endsAt: string) => void db.prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ? WHERE id = ?').run(startsAt, endsAt, startsAt, id),
    mark: (id: string, task: string) => (db.prepare("SELECT at FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").get(id, task) as { at: string } | undefined)?.at,
    view: async (id: string) => (await w.dash()).sessions.find((s: any) => s.id === id),
    history: async () => ((await w.organizer.call('GET', '/api/admin/activity')).data.entries as any[]),
    books: () => {
      const r = db.prepare(readFileSync('scripts/integrity-checks.sql', 'utf8')).get() as Record<string, number>;
      for (const [k, n] of Object.entries(r)) if (!k.startsWith('info_')) expect(Number(n), k).toBe(0);
    },
  };
  return out;
}
/** Game 0 (Tue Oct 27, 8 to 10 PM Eastern): booked, Alex and `names` in and paid. Noon after it is Wed Oct 28, 16:00Z. */
async function five(w: W, names = ['Blair', 'Casey', 'Devon', 'Emery']) {
  const id = w.games[0].id;
  await w.book(id);
  await w.me(id);
  await w.join(id, ...names);
  for (const n of names) await w.markPaid(id, n);
  return id;
}
const NOON = ms('2026-10-28T16:00:00Z');

describe('noon on the wall clock', () => {
  it('is the day after the date the game started on, through both clock changes and past midnight', () => {
    expect(autoNoonMs('2026-10-28T00:00:00Z', TZ)).toBe(NOON);
    // Sat Oct 31, 8 PM EDT: Sunday's noon is already EST. Sat Mar 13, 8 PM EST: Sunday's noon is EDT.
    expect(autoNoonMs('2026-11-01T00:00:00Z', TZ)).toBe(ms('2026-11-01T17:00:00Z'));
    expect(autoNoonMs('2027-03-14T01:00:00Z', TZ)).toBe(ms('2027-03-14T16:00:00Z'));
    // 10:30 PM to 12:30 AM is still Tuesday's game.
    expect(autoNoonMs('2026-10-28T02:30:00Z', TZ)).toBe(NOON);
  });
});

describe('the clock', () => {
  it('finalizes at noon the next day, not a minute before, once, and says so in History', async () => {
    const w = await ready();
    const id = await five(w);
    for (const t of [ms('2026-10-28T02:05:00Z'), ms('2026-10-28T12:00:00Z'), NOON - 1]) {
      await w.tick(t);
      expect(w.game(id).finalized_at).toBeNull();
    }
    expect((await w.tick(NOON)).skipped).toBe('auto_finalized');
    const g = w.game(id);
    expect([g.finalized_at, g.final_price_cents, g.final_played_count]).toEqual(['2026-10-28T16:00:00.000Z', 1100, 5]);
    expect(w.mark(id, AUTO_DONE_TASK)).toBe(g.finalized_at);
    for (const n of ['Blair', 'Casey', 'Devon', 'Emery']) expect(w.pot(n)).toBe(300);
    // Again and again: nothing more.
    const rows = () => JSON.stringify([w.db.prepare('SELECT * FROM credit_ledger ORDER BY id').all(), w.game(id)]);
    const before = rows();
    for (const m of [0, 5, 60]) await w.tick(NOON + m * MIN);
    expect(rows()).toBe(before);
    const line = (await w.history()).find((e) => e.action === 'session_finalized');
    expect(line.details.auto).toBe(true);
    expect(activityText(line, TZ, 'Alex')).toBe('Tue, Oct 27 finalized automatically: 5 played, $11 each');
    w.books();
  });

  it('leaves every row exactly as "Everyone played" does: guests, a late drop, credit used, an unpaid seat', async () => {
    const build = async (auto: boolean) => {
      const w = await ready({ on: auto });
      expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
      const id = w.games[0].id;
      await w.book(id);
      await w.me(id);
      await w.credit('Casey', 1400);
      await w.join(id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
      await w.guest(id, 'Blair', 'Kit');
      await w.markPaid(id, 'Blair');
      await w.markPaid(id, 'Devon');
      w.app.now = ms('2026-10-27T22:00:00Z');
      expect((await (await w.phone('Frankie')).call('POST', `/api/sessions/${id}/withdraw`, {})).status).toBe(200);
      if (auto) await w.tick(NOON);
      else {
        w.app.now = NOON;
        expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/finalize`, { everyone: true })).status).toBe(200);
      }
      const who = new Map(Object.entries(w.byName).map(([n, i]) => [i, n]));
      const seats = (w.db.prepare('SELECT * FROM session_players WHERE session_id = ?').all(id) as any[]).map(({ id: _i, session_id: _s, player_id, claim_seq: _c, confirm_seq: _q, ...r }) => ({ ...r, player: who.get(player_id) })).sort((a, b) => a.player!.localeCompare(b.player!));
      const money = (w.db.prepare('SELECT * FROM credit_ledger WHERE session_id = ?').all(id) as any[]).map((r) => [who.get(r.player_id), r.kind, r.amount_cents, r.reason, r.played_count, r.created_at, r.ended_at]).sort();
      const { id: _g, group_id: _h, ...game } = w.game(id);
      const log = (await w.history()).filter((e) => e.createdAt === '2026-10-28T16:00:00.000Z').map((e) => [e.action, e.actorLabel, e.details.player ?? null, e.details.amountCents ?? null, e.details.played ?? null]).sort();
      const lock = w.db.prepare("SELECT detail FROM task_log WHERE session_id = ? AND task = 'price_lock'").get(id);
      w.books();
      return JSON.stringify({ seats, money, game, log, lock }, null, 1);
    };
    const [byClock, byTap] = [await build(true), await build(false)];
    expect(byClock).toBe(byTap);
    expect(JSON.parse(byTap).game.final_played_count).toBe(6);
  });

  it.each([
    ['fall back (Sat Oct 31)', '2026-11-01T00:00:00.000Z', '2026-11-01T02:00:00.000Z', '2026-11-01T17:00:00Z'],
    ['spring forward (Sat Mar 13)', '2027-03-14T01:00:00.000Z', '2027-03-14T03:00:00.000Z', '2027-03-14T16:00:00Z'],
    ['a late game, past midnight', '2026-10-28T02:30:00.000Z', '2026-10-28T04:30:00.000Z', '2026-10-28T16:00:00Z'],
  ])('%s', async (_name, starts, ends, noon) => {
    const w = await ready();
    const id = await five(w);
    w.move(id, starts, ends);
    await w.tick(ms(noon) - MIN);
    expect(w.game(id).finalized_at).toBeNull();
    await w.tick(ms(noon));
    expect(w.game(id).finalized_at).toBe(new Date(ms(noon)).toISOString());
  });

  it('two games one night: both, one per tick', async () => {
    const w = await ready();
    const a = await five(w);
    const b = w.games[1].id;
    w.move(b, '2026-10-27T21:00:00.000Z', '2026-10-27T23:00:00.000Z');
    await w.book(b);
    await w.me(b);
    await w.join(b, ...FOUR);
    await w.tick(NOON);
    expect([w.game(b).finalized_at !== null, w.game(a).finalized_at !== null]).toEqual([true, false]);
    await w.tick(NOON + 5 * MIN);
    expect(w.game(a).finalized_at).not.toBeNull();
    w.books();
  });

  it('two ticks and a tap at the same moment: once', async () => {
    const w = await ready();
    const id = await five(w);
    w.app.now = NOON;
    const t = () => w.app.client().call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    const r = await Promise.all([t(), w.organizer.call('POST', `/api/admin/sessions/${id}/finalize`, { everyone: true }), t()]);
    expect(r[0].status).toBe(200);
    expect(r[2].status).toBe(200);
    expect(w.pot('Blair')).toBe(300);
    expect((w.db.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE session_id = ? AND kind = 'kept'").get(id) as any).n).toBe(4);
    expect((await w.history()).filter((e) => e.action === 'session_finalized')).toHaveLength(1);
    w.books();
  });

  it('works with Telegram off and with Smart alerts off', async () => {
    const w = await ready({ env: { TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_CHAT_ID: undefined } });
    const id = await five(w);
    await w.tick(NOON);
    expect(w.game(id).finalized_at).not.toBeNull();
  });
});

describe('never by itself', () => {
  const stays = async (w: W, id: string, at = NOON) => {
    const before = JSON.stringify(w.db.prepare('SELECT * FROM session_players WHERE session_id = ?').all(id));
    await w.tick(at);
    await w.tick(at + 3 * HOUR);
    expect(w.game(id).finalized_at).toBeNull();
    expect(JSON.stringify(w.db.prepare('SELECT * FROM session_players WHERE session_id = ?').all(id))).toBe(before);
  };

  it('the switch off, or its kill switch', async () => {
    const off = await ready({ on: false });
    const a = await five(off);
    await stays(off, a);
    expect((await off.view(a)).autoFinal).toBeUndefined();
    const killed = await ready({ env: { AUTO_FINALIZE: 'off' } });
    const b = await five(killed);
    await stays(killed, b);
    expect((await killed.view(b)).autoFinal).toBeUndefined();
  });

  it('no backfill: a game that ended before the switch went on; off and on again starts over; on twice does not', async () => {
    const w = await ready({ on: false });
    const id = await five(w);
    w.app.now = ms('2026-10-28T03:00:00Z');
    await w.flip(true);
    await stays(w, id);
    expect((await w.view(id)).autoFinal).toBeUndefined();

    const x = await ready();
    const g = await five(x);
    const since = () => (x.db.prepare("SELECT at FROM task_log WHERE session_id IS NULL AND task = 'auto_finalize_on'").all() as any[]).map((r) => r.at);
    const first = since();
    x.app.now = ms('2026-10-28T03:00:00Z');
    await x.flip(true);
    expect(since()).toEqual(first);
    await x.flip(false);
    await x.flip(true);
    expect(since()).toEqual(['2026-10-28T03:00:00.000Z']);
    await stays(x, g);
  });

  it('fewer than 4 in: Alex chooses, and the card has no noon line; guests and Alex count', async () => {
    const w = await ready();
    const id = await five(w, ['Blair', 'Casey']);
    w.app.now = ms('2026-10-28T03:00:00Z');
    expect((await w.view(id)).autoFinal).toBeUndefined();
    await stays(w, id);

    const x = await ready();
    const g = await five(x, ['Blair', 'Casey']);
    await x.guest(g, 'Blair', 'Kit');
    await x.markPaid(g, 'Blair');
    await x.tick(NOON);
    expect(x.game(g).final_played_count).toBe(4);
  });

  it('an I paid waiting: the card names them, and once it is confirmed the game finalizes a moment later', async () => {
    const w = await ready();
    const id = await five(w, FOUR);
    await w.join(id, 'Emery');
    await w.iPaid(id, 'Emery');
    w.app.now = ms('2026-10-28T03:00:00Z');
    expect((await w.view(id)).autoFinal).toBeUndefined(); // the amber "Emery tapped I paid" line is already on the card
    await stays(w, id);
    w.app.now = NOON + 4 * HOUR;
    await w.markPaid(id, 'Emery');
    expect((await w.view(id)).autoFinal.text).toBe('Finalizes itself soon');
    await w.tick(NOON + 4 * HOUR + 5 * MIN); // still a moment for the rest of the edit
    expect(w.game(id).finalized_at).toBeNull();
    await w.tick(NOON + 4 * HOUR + 15 * MIN);
    expect(w.game(id).finalized_at).not.toBeNull();
    w.books();
  });

  it('an I paid on a seat that dropped out waits too, and the card says whose', async () => {
    const w = await ready();
    const id = await five(w);
    await w.join(id, 'Frankie');
    await w.iPaid(id, 'Frankie');
    await (await w.phone('Frankie')).call('POST', `/api/sessions/${id}/withdraw`, {});
    w.app.now = ms('2026-10-28T03:00:00Z');
    expect(w.seat(id, 'Frankie').self_paid_at).not.toBeNull();
    expect((await w.view(id)).autoFinal).toEqual({ text: 'Frankie tapped I paid and dropped out. Confirm it first.', amber: true });
    await stays(w, id);
  });

  it('a canceled game', async () => {
    const w = await ready();
    const id = await five(w);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/decision`, { decision: 'cancel', confirm: true })).status).toBe(200);
    await stays(w, id);
  });

  it('a game Alex finalized, or finalized and reopened (by hand or after the clock): it is his', async () => {
    const w = await ready();
    const id = await five(w);
    w.app.now = ms('2026-10-28T03:00:00Z');
    const post = (p: string, b = {}) => w.organizer.call('POST', `/api/admin/sessions/${id}/${p}`, b);
    expect((await post('finalize', { everyone: true })).status).toBe(200);
    await w.tick(NOON);
    expect(w.game(id).finalized_at).toBe('2026-10-28T03:00:00.000Z');
    expect((await w.dash()).autoDone).toBeUndefined();
    expect((await post('reopen')).status).toBe(200);
    expect((await w.view(id)).autoFinal).toBeUndefined();
    await stays(w, id, NOON + HOUR);

    const x = await ready();
    const g = await five(x);
    await x.tick(NOON);
    expect((await x.dash()).autoDone).toHaveLength(1);
    expect((await x.organizer.call('POST', `/api/admin/sessions/${g}/reopen`, {})).status).toBe(200);
    expect(x.pot('Blair')).toBe(0);
    expect((await x.dash()).autoDone).toBeUndefined();
    await stays(x, g, NOON + HOUR);
    expect((await x.organizer.call('POST', `/api/admin/sessions/${g}/finalize`, { everyone: true })).status).toBe(200);
    expect((await x.dash()).autoDone).toBeUndefined(); // by hand now: no card
    x.books();
  });

  it('a game never booked waits for "Did you guys play?"', async () => {
    const w = await ready();
    const id = w.games[0].id;
    await w.me(id);
    await w.join(id, ...FOUR);
    w.app.now = ms('2026-10-28T03:00:00Z');
    expect((await w.view(id)).autoFinal).toBeUndefined();
    await stays(w, id);
    w.app.now = NOON + 4 * HOUR;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/task-mark`, { mark: 'played' })).status).toBe(200);
    await w.tick(NOON + 4 * HOUR + 20 * MIN);
    expect(w.game(id).finalized_at).not.toBeNull();
  });
});

describe('Edit players open while noon passes', () => {
  it('waits for it; Confirm wins; left open, it goes on after half an hour and a late Confirm changes nothing', async () => {
    const w = await ready();
    const id = await five(w);
    const hold = () => w.organizer.call('POST', `/api/admin/sessions/${id}/finalize-hold`, {});
    w.app.now = NOON - 2 * MIN;
    expect((await hold()).status).toBe(200);
    expect((await w.dash()).taskMarks.filter((m: string) => m.startsWith(id))).toEqual([]);
    await w.tick(NOON);
    await w.tick(NOON + 25 * MIN);
    expect(w.game(id).finalized_at).toBeNull();
    // Confirm: 4 played (Emery did not).
    const played = ['Alex', 'Blair', 'Casey', 'Devon'].map((n) => w.byName[n]);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/finalize`, { played, extraMinutes: 0 })).status).toBe(200);
    await w.tick(NOON + 40 * MIN);
    expect(w.game(id).final_played_count).toBe(4);
    expect(w.mark(id, AUTO_DONE_TASK)).toBeUndefined();

    const x = await ready();
    const g = await five(x);
    x.app.now = NOON - 2 * MIN;
    await x.organizer.call('POST', `/api/admin/sessions/${g}/finalize-hold`, {});
    await x.tick(NOON + 30 * MIN);
    expect(x.game(g).final_played_count).toBe(5);
    const late = await x.organizer.call('POST', `/api/admin/sessions/${g}/finalize`, { played: [x.byName.Alex] });
    expect([late.status, late.data.error]).toEqual([409, 'already_finalized']);
    expect(x.game(g).final_played_count).toBe(5);
    x.books();
  });

  it('a hold, the switch off or a payment landing between the look and the save: nothing is written', async () => {
    for (const land of ['hold', 'off', 'paid', 'reopened'] as const) {
      const w = await ready();
      const id = await five(w, FOUR);
      await w.join(id, 'Emery');
      const db = w.app.db as any;
      const orig = db.batch.bind(db);
      let armed = true;
      db.batch = async (st: any[]) => {
        // The finalize's own batch is the long one: slip the change in right before it.
        if (armed && st.length > 8 && w.app.now === NOON) {
          armed = false;
          if (land === 'hold') w.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'h', group_id, id, ?, 'mark', ? FROM sessions WHERE id = ?").run(AUTO_HOLD_TASK, new Date(NOON).toISOString(), id);
          if (land === 'off') w.db.prepare("DELETE FROM task_log WHERE task = 'auto_finalize_on'").run();
          if (land === 'paid') w.db.prepare("UPDATE session_players SET payment_status = 'paid', payment_amount_cents = 1400, self_paid_at = ? WHERE session_id = ? AND player_id = ?").run(new Date(NOON).toISOString(), id, w.byName.Emery);
          if (land === 'reopened') w.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT 'p', group_id, id, 'price_lock', 'mark', '{}', ? FROM sessions WHERE id = ?").run(new Date(NOON).toISOString(), id);
        }
        return orig(st);
      };
      await w.tick(NOON);
      expect(armed, land).toBe(false);
      expect(w.game(id).finalized_at, land).toBeNull();
      expect(w.pot('Blair'), land).toBe(0);
      expect(w.mark(id, AUTO_DONE_TASK), land).toBeUndefined();
    }
  });
});

// A fresh reviewer's four (Dec 24).
describe('from the review', () => {
  it('paid less than the final price: the seat still owes, and no card says credit went back', async () => {
    const w = await ready();
    const id = await five(w, FOUR);
    expect((await w.organizer.call('PUT', '/api/admin/group', { settings: { pricePerPlayerCents: 1600 } })).status).toBe(200);
    await w.tick(NOON + 20 * MIN);
    expect([w.game(id).final_price_cents, w.pot('Blair')]).toEqual([1600, 0]);
    expect((await w.dash()).autoDone).toBeUndefined();
    w.books();
  });

  it('a second court added at the very moment it saves: the right price, one tick later', async () => {
    const w = await ready();
    const id = await five(w);
    const db = w.app.db as any;
    const orig = db.batch.bind(db);
    let armed = true;
    db.batch = async (st: any[]) => {
      if (armed && st.length > 8 && w.app.now === NOON) {
        armed = false;
        expect((await w.organizer.call('PUT', `/api/admin/sessions/${id}/courts`, { courts: 2 })).status).toBe(200);
      }
      return orig(st);
    };
    await w.tick(NOON);
    expect([armed, w.game(id).finalized_at, w.pot('Blair')]).toEqual([false, null, 0]);
    await w.tick(NOON + 15 * MIN);
    expect([w.game(id).courts, w.game(id).final_price_cents, w.pot('Blair')]).toEqual([2, 1400, 0]);
    w.books();
  });

  it('a guest added at 11:59 gives a moment for the rest of the edit', async () => {
    const w = await ready();
    const id = await five(w);
    w.app.now = NOON - MIN;
    await w.guest(id, 'Blair', 'Kit');
    await w.tick(NOON);
    await w.tick(NOON + 10 * MIN);
    expect(w.game(id).finalized_at).toBeNull();
    await w.tick(NOON + 15 * MIN);
    expect(w.game(id).final_played_count).toBe(6);
  });

  it('a game that cannot be saved never holds up the other one', async () => {
    const w = await ready();
    const a = await five(w);
    const b = w.games[1].id;
    w.move(b, '2026-10-27T21:00:00.000Z', '2026-10-27T23:00:00.000Z');
    await w.book(b);
    await w.me(b);
    await w.join(b, ...FOUR);
    // Any finalize of b breaks (the claim writes finalized_at).
    w.db.exec(`CREATE TRIGGER broken BEFORE UPDATE OF finalized_at ON sessions WHEN NEW.id = '${b}' AND NEW.finalized_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'broken'); END`);
    for (const m of [0, 5]) await w.tick(NOON + m * MIN);
    expect([w.game(a).finalized_at !== null, w.game(b).finalized_at]).toEqual([true, null]);
  });
});

describe('admin Home', () => {
  it('the noon line, then the card with who got credit; the X closes it everywhere', async () => {
    const w = await ready();
    const id = await five(w);
    w.app.now = ms('2026-10-28T02:01:00Z');
    expect((await w.view(id)).autoFinal).toEqual({ text: 'Finalizes itself Wed at noon' });
    await w.tick(NOON);
    const d = await w.dash();
    expect(d.autoFinalizeForAll).toBe(true);
    expect(d.autoDone).toEqual([{ key: `autofinal:${id}`, sig: '2026-10-28T16:00:00.000Z', tone: 'green', title: 'Tue, Oct 27 was finalized', lines: ['5 played · $11 each · $3 credit back each', 'Blair, Casey, Devon, Emery'] }]);
    expect((await w.view(id)).autoFinal).toBeUndefined();
    expect((await w.organizer.call('POST', '/api/admin/alerts-dismiss', { close: [{ key: `autofinal:${id}`, token: '2026-10-28T16:00:00.000Z' }] })).status).toBe(200);
    const after = await w.dash();
    expect(after.alertsClosed).toContain(`autofinal:${id}#2026-10-28T16:00:00.000Z`);
    expect(w.pot('Blair')).toBe(300); // the X only hides it
  });

  it('different amounts go by name, and one person has no "each"', async () => {
    const w = await ready();
    const id = await five(w);
    await w.guest(id, 'Blair', 'Kit');
    await w.markPaid(id, 'Blair');
    await w.tick(NOON);
    expect((await w.dash()).autoDone[0].lines).toEqual(['6 played · $9 each · credit back', 'Blair $10, Casey $5, Devon $5, Emery $5']);

    const x = await ready();
    const g = x.games[0].id;
    await x.book(g);
    await x.me(g);
    await x.join(g, 'Blair', 'Casey', 'Devon', 'Emery');
    await x.markPaid(g, 'Blair');
    await x.tick(NOON);
    expect((await x.dash()).autoDone[0].lines).toEqual(['5 played · $11 each · $3 credit back', 'Blair']);
  });

  it('no credit moved: no card', async () => {
    const w = await ready();
    const id = await five(w, FOUR); // 4 played: $14 each, nothing back
    await w.tick(NOON);
    expect(w.game(id).final_played_count).toBe(4);
    expect((await w.dash()).autoDone).toBeUndefined();
  });

  it('one card per game: no "finalize who played" at 10:30 PM, and the badge counts the Finalize card once', async () => {
    for (const on of [true, false]) {
      const w = await ready({ on });
      const id = await five(w);
      w.app.now = ms('2026-10-28T02:01:00Z');
      const early = await w.dash();
      w.app.now = ms('2026-10-28T03:00:00Z');
      const d = await w.dash();
      expect(visibleTasks(d, w.app.now, 'https://x/admin').filter((t) => t.sessionId === id)).toEqual([]);
      expect(buildTodo(d, w.app.now).filter((i) => i.kind === 'finalize')).toHaveLength(1);
      expect(homeBadgeCount(d, {}, w.app.now)).toBe(homeBadgeCount(early, {}, ms('2026-10-28T02:01:00Z')));
      const badge = homeBadgeCount(d, {}, w.app.now);
      if (!on) continue;
      await w.tick(NOON);
      expect(homeBadgeCount(await w.dash(), {}, w.app.now)).toBe(badge - 1); // the after card is news, not a to-do
    }
  });
});

describe('the cost', () => {
  it('a normal tick asks nothing more, and a finalizing tick stays under 50 database calls with 8 in', async () => {
    const w = await ready();
    const id = await five(w);
    for (const n of ['Gale', 'Harper']) await w.addPlayer(n);
    await w.join(id, 'Frankie', 'Gale', 'Harper');
    const db = w.app.db as any;
    let calls = 0;
    const count = (st: any): any =>
      new Proxy(st, {
        get: (t, k) => {
          if (k === 'bind') return (...a: unknown[]) => count(t.bind(...a));
          if (k === 'first' || k === 'all' || k === 'run') return (...a: unknown[]) => (calls++, t[k](...a));
          if (k === '__raw') return t;
          const x = t[k];
          return typeof x === 'function' ? x.bind(t) : x;
        },
      });
    const prepare = db.prepare.bind(db);
    const batch = db.batch.bind(db);
    db.prepare = (sql: string) => count(prepare(sql));
    db.batch = (st: any[]) => (calls++, batch(st.map((x) => x.__raw ?? x)));
    const cost = async (at: number) => {
      calls = 0;
      await w.tick(at);
      return calls;
    };
    const quiet = await cost(ms('2026-10-28T14:00:00Z'));
    await w.flip(false);
    expect(await cost(ms('2026-10-28T14:05:00Z'))).toBe(quiet);
    await w.flip(true);
    w.db.prepare("UPDATE task_log SET at = '2026-10-26T16:00:00.000Z' WHERE task = 'auto_finalize_on'").run();
    const busy = await cost(NOON);
    expect(w.game(id).final_played_count).toBe(8);
    console.log('calls in a finalizing tick', busy);
    expect(busy).toBeLessThan(45);
  });

  it('a failure is not hidden and never stops the alerts', async () => {
    const w = await ready();
    const id = await five(w);
    const db = w.app.db as any;
    const batch = db.batch.bind(db);
    db.batch = (st: any[]) => (st.length > 8 ? Promise.reject(new Error('D1 down')) : batch(st));
    const r = await w.tick(NOON);
    expect(r.skipped).not.toBe('auto_finalized');
    db.batch = batch;
    expect(w.game(id).finalized_at).toBeNull();
    await w.tick(NOON + 5 * MIN);
    expect(w.game(id).finalized_at).not.toBeNull();
  });
});

describe('the preview steps (server/zip188Test.ts)', () => {
  it('each step from a link, twice, and nothing on live', async () => {
    const w = await ready({ on: false });
    for (const n of ['Parker', 'Rowan', 'Sage', 'Quinn']) await w.addPlayer(n);
    const step = (stage: string) => w.organizer.call('POST', '/api/admin/tournament-test', { stage });
    expect((await step('zip188_a')).status).toBe(404);
    w.app.env.PREVIEW_CALM = 'on';
    const mine = async () => {
      const d = await w.dash();
      return { line: d.sessions.find((s: any) => s.id === ZIP188_GAME)?.autoFinal?.text ?? null, done: d.autoDone?.[0]?.lines ?? null };
    };
    for (let i = 0; i < 2; i++) {
      expect((await step('zip188_a')).status).toBe(200);
      expect(await mine()).toEqual({ line: 'Finalizes itself Tue at noon', done: null });
      const b = await step('zip188_b');
      expect(b.data.ran, b.text).toBe(true);
      expect(await mine()).toEqual({ line: null, done: ['5 played · $11 each · $3 credit back each', 'Parker, Quinn, Rowan, Sage'] });
      expect((await step('zip188_c')).status).toBe(200);
      expect(await mine()).toEqual({ line: null, done: null });
      await w.markPaid(ZIP188_GAME, 'Parker');
      expect((await mine()).line).toBe('Finalizes itself Tue at noon');
      w.books();
    }
  });
});
