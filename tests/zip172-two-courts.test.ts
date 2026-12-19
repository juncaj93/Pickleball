// Zip 172 (🎾172.two-courts): a game can have 2 courts. 2 courts seat 8, so the final price is floor(8 x flat / N); the court cost counts twice;
// a 2-court game going from 8 or more in down to 7 or fewer sends ONE Telegram to Alex; the night-before Telegram adds a line under 8.
// Telegram is always a fake here: no test ever sends a real message.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { SECOND_COURT_NIGHT_LINE, secondCourtDown, secondCourtDownMessage } from '../shared/alerts';
import { courtList, courtMapLabel, courtWords } from '../shared/gameDay';
import { gameDayTextBody } from '../shared/gameDayText';
import { gameCreditBackNote, gameFinalPrice, gamePrice, viewPrice } from '../shared/gameLength';
import { creditBack, creditBackNote, finalPreview, finalPrice } from '../shared/pricing';
import { COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL } from '../shared/settings';
import { dayAt, dueAlerts, nextTasks, type TaskOptions, type TaskSession } from '../shared/tasks';
import { lockedPrice, priceLockDetail } from '../server/repo';
import { GAME_DAY_CARD } from '../shared/gameDay';
import { HOUR, setupGroup, TestApp } from './harness';

const FLAT = 14_00;
const dollars = (c: number) => `$${c / 100}`;
const SETTINGS = { pricePerPlayerCents: FLAT, typicalCourtCostCents: 48_00 };

describe('the price rule: min(flat, floor(courts x 4 x flat / N)), whole dollars', () => {
  it('1 court is exactly the old rule for 4 to 12 (and the default)', () => {
    for (let n = 4; n <= 12; n++) {
      const old = Math.min(FLAT, Math.floor(Math.floor((4 * FLAT) / n) / 100) * 100);
      expect(finalPrice(FLAT, n)).toBe(old);
      expect(finalPrice(FLAT, n, 1)).toBe(old);
    }
    expect([4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => finalPrice(FLAT, n) / 100)).toEqual([14, 11, 9, 8, 7, 6, 5, 5, 4]);
  });
  it('2 courts: 4 to 8 pay $14 (nothing back), 9 pay $12, 10 pay $11, 11 pay $10, 12 pay $9', () => {
    expect([4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => finalPrice(FLAT, n, 2) / 100)).toEqual([14, 14, 14, 14, 14, 12, 11, 10, 9]);
    expect([4, 5, 6, 7, 8].map((n) => creditBack(FLAT, n, 2))).toEqual([0, 0, 0, 0, 0]);
    expect(creditBack(FLAT, 9, 2)).toBe(2_00);
    expect(finalPreview(FLAT, 9, dollars, 2)).toBe('9 played · $12 each · $2 credit back each');
    expect(finalPreview(FLAT, 8, dollars, 2)).toBe('8 played · $14 each');
    // Under 4 ("Finalize anyway") is the flat price, as with one court.
    expect(finalPrice(FLAT, 3, 2)).toBe(FLAT);
  });
  it('"If N play, you get $X back": hidden while it would be $0 (the 5th to the 8th), shown from the 9th', () => {
    // confirmedCount is who is in now; the reader would be the next one.
    for (let inNow = 3; inNow <= 7; inNow++) expect(creditBackNote(FLAT, inNow, 12, dollars, 2)).toBeNull();
    expect(creditBackNote(FLAT, 8, 12, dollars, 2)).toBe('If 9 play, you get $2 back as credit.');
    expect(creditBackNote(FLAT, 9, 12, dollars, 2)).toBe('If 10 play, you get $3 back as credit.');
    // 1 court unchanged.
    expect(creditBackNote(FLAT, 4, 12, dollars)).toBe('If 5 play, you get $3 back as credit.');
  });
  it('through the game price (what the server and the screens use): a 2-court game of any length uses the 2-court formula', () => {
    const at = (min: number) => ({ startsAt: '2026-12-23T00:00:00.000Z', endsAt: new Date(Date.parse('2026-12-23T00:00:00.000Z') + min * 60_000).toISOString() });
    // 2 hours (Settings > Money).
    const two = gamePrice({ ...at(120), courts: 2 }, SETTINGS, true, true);
    expect(two.courts).toBe(2);
    expect([4, 8, 9, 10, 12].map((n) => gameFinalPrice(two, n) / 100)).toEqual([14, 14, 12, 11, 9]);
    // 1 court: no `courts` key at all, so the object is exactly what it was.
    expect(gamePrice({ ...at(120), courts: 1 }, SETTINGS, true, true)).toEqual(gamePrice(at(120), SETTINGS, true, true));
    expect('courts' in gamePrice(at(120), SETTINGS, true, true)).toBe(false);
    // 1.5 hours ($11 up front): its own table for 1 court, floor(88 / N) for 2 courts.
    const short1 = gamePrice(at(90), SETTINGS, true, true);
    const short2 = gamePrice({ ...at(90), courts: 2 }, SETTINGS, true, true);
    expect([4, 5, 8, 9, 10].map((n) => gameFinalPrice(short1, n) / 100)).toEqual([11, 9, 5, 4, 4]);
    expect([4, 5, 8, 9, 10, 12].map((n) => gameFinalPrice(short2, n) / 100)).toEqual([11, 11, 11, 9, 8, 7]);
    // 2.5 hours ($18) and 3 hours ($21): floor(144 / N) and floor(168 / N).
    expect([8, 9, 10, 12].map((n) => gameFinalPrice(gamePrice({ ...at(150), courts: 2 }, SETTINGS, true, true), n) / 100)).toEqual([18, 16, 14, 12]);
    expect([8, 9, 10, 12].map((n) => gameFinalPrice(gamePrice({ ...at(180), courts: 2 }, SETTINGS, true, true), n) / 100)).toEqual([21, 18, 16, 14]);
    // The screens' copy (viewPrice) reads `courts` from the view, so the note agrees with the server.
    const view = { ...at(120), courts: 2 as const };
    expect(gameCreditBackNote(viewPrice(view, SETTINGS), 7, 12, dollars)).toBeNull();
    expect(gameCreditBackNote(viewPrice(view, SETTINGS), 8, 12, dollars)).toBe('If 9 play, you get $2 back as credit.');
  });
  it('the price lock remembers 2 courts (an old lock without it is 1 court)', () => {
    const at = { starts_at: '2026-12-23T00:00:00.000Z', ends_at: '2026-12-23T02:00:00.000Z' };
    const gp = gamePrice({ startsAt: at.starts_at, endsAt: at.ends_at, courts: 2 }, SETTINGS, false);
    const detail = priceLockDetail(gp);
    expect(JSON.parse(detail)).toEqual({ m: 120, flat: 1400, court: 4800, row: null, c: 2 });
    expect(lockedPrice({ ...at, price_lock: detail })?.courts).toBe(2);
    const old = JSON.stringify({ m: 120, flat: 1400, court: 4800, row: null });
    expect(lockedPrice({ ...at, price_lock: old, courts: 2 })?.courts).toBeUndefined();
  });
});

describe('words: "Court 15+16", the map label, the game day text', () => {
  it('court list and words', () => {
    expect(courtList(16, 15)).toEqual([15, 16]);
    expect(courtList(3)).toEqual([3]);
    expect(courtList(null, 9)).toEqual([9]);
    expect(courtList(null, null)).toEqual([]);
    expect(courtWords([15, 16])).toBe('Court 15+16');
    expect(courtWords([3])).toBe('Court 3');
    expect(courtWords([])).toBeNull();
    expect(courtMapLabel([15, 16])).toBe('Court map. Your game is on Courts 15 and 16.');
    expect(courtMapLabel([16])).toBe('Court map. Your game is on Court 16.');
  });
  it('the game day text says "(Court 15+16)"; one court as before', () => {
    const base = { startsAt: '2026-12-23T00:00:00.000Z', tz: 'America/Detroit', nowMs: Date.parse('2026-12-22T20:00:00Z'), clubName: 'Club', oweCents: null, siteName: 'x' };
    expect(gameDayTextBody({ ...base, court: 15, court2: 16 }).split('\n')[0]).toBe('Pickleball tonight @ 7pm! (Court 15+16)');
    expect(gameDayTextBody({ ...base, court: 16 }).split('\n')[0]).toBe('Pickleball tonight @ 7pm! (Court 16)');
  });
  it('migration 0037 is additive: two columns, default 1 court', () => {
    const sql = readFileSync(new URL('../migrations/0037_two_courts.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').trim();
    const statements = sql.split(';').filter((x) => x.trim());
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/ALTER TABLE sessions ADD COLUMN courts INTEGER NOT NULL DEFAULT 1 CHECK \(courts IN \(1, 2\)\)/);
    expect(statements[1]).toMatch(/ALTER TABLE sessions ADD COLUMN court2 INTEGER CHECK/);
    expect(sql).not.toMatch(/UPDATE|DELETE|DROP|RENAME|INSERT/i);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The real server.
// ---------------------------------------------------------------------------------------------------------------------

const CRON = 'c'.repeat(40);
const EXTRA = ['Gray', 'Harper', 'Indy', 'Jules', 'Kai', 'Lane'];
const ON = { [GAME_DAY_CARD.header]: 'on' };

async function world(telegram = true) {
  const app = new TestApp();
  const sent: string[] = [];
  if (telegram)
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
  const ctx = await setupGroup(app);
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  for (const name of EXTRA) expect((await ctx.organizer.call('POST', '/api/admin/players', { name })).status).toBe(200);
  const players: { id: string; name: string }[] = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players;
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  const phone = async (name: string) => {
    const c = app.client();
    c.groupKey = ctx.groupKey;
    expect((await c.call('POST', '/api/me', { playerId: byName[name] })).status).toBe(200);
    return c;
  };
  const dash = async (headers: Record<string, string> = {}) => (await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, headers)).data;
  const game = async () => (await dash()).sessions.find((s: any) => Date.parse(s.startsAt) > app.now);
  const join = async (id: string, names: string[]) => {
    for (const n of names) expect((await (await phone(n)).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
  };
  const out = async (id: string, name: string) => expect((await (await phone(name)).call('POST', `/api/sessions/${id}/withdraw`, {})).status).toBe(200);
  const texts = async () => (await app.settle(), [...sent]);
  const clear = async () => (await app.settle(), (sent.length = 0));
  const setCourts = (id: string, body: Record<string, unknown>, headers: Record<string, string> = ON) => ctx.organizer.call('PUT', `/api/admin/sessions/${id}/courts`, body, headers);
  return { app, ctx, sent, phone, dash, game, join, out, texts, clear, setCourts };
}
type World = Awaited<ReturnType<typeof world>>;
const EIGHT = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gray', 'Harper', 'Indy'];
const courtsRow = (w: World, id: string) => w.app.db.raw.prepare('SELECT courts, court, court2 FROM sessions WHERE id = ?').get(id) as { courts: number; court: number | null; court2: number | null };

describe('Courts 1 | 2 on the server', () => {
  it('every game starts at 1 court; setting 2 courts and 15+16 is one History line; back to 1 clears the second court', async () => {
    const w = await world(false);
    const s = await w.game();
    expect(courtsRow(w, s.id)).toEqual({ courts: 1, court: null, court2: null });
    expect('courts' in s).toBe(false);
    expect((await w.setCourts(s.id, { courts: 2, court: 16, court2: 15 })).status).toBe(200);
    expect(courtsRow(w, s.id)).toEqual({ courts: 2, court: 15, court2: 16 });
    const d = await w.dash(ON);
    const v = d.sessions.find((x: any) => x.id === s.id);
    expect(v).toMatchObject({ courts: 2, courtNum: 15, courtNum2: 16 });
    // Players see the count and, with the Game day card on, both courts.
    const g = (await (await w.phone('Blair')).call('GET', '/api/group', undefined, ON)).data;
    expect(g.sessions.find((x: any) => x.id === s.id)).toMatchObject({ courts: 2, court: 15, court2: 16 });
    const acts = (await w.ctx.organizer.call('GET', '/api/admin/activity')).data.entries.filter((e: any) => e.action === 'session_courts_changed');
    expect(acts).toHaveLength(1);
    expect(activityText(acts[0], 'America/Detroit', 'Alex')).toMatch(/^Alex set \w{3}, \w{3} \d+ to 2 courts \(15\+16\)$/);
    // The same again changes nothing (no second line).
    expect((await w.setCourts(s.id, { courts: 2, court: 15, court2: 16 })).data.changed).toBe(false);
    expect((await w.setCourts(s.id, { courts: 1 })).status).toBe(200);
    expect(courtsRow(w, s.id)).toEqual({ courts: 1, court: 15, court2: null });
    const acts2 = (await w.ctx.organizer.call('GET', '/api/admin/activity')).data.entries.filter((e: any) => e.action === 'session_courts_changed');
    expect(activityText(acts2[0], 'America/Detroit', 'Alex')).toMatch(/to 1 court$/);
  });
  it('the count alone (Game day card off): no numbers read or changed; bad values refused; same court twice refused', async () => {
    const w = await world(false);
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 3 }, {})).status).toBe(400);
    expect((await w.setCourts(s.id, { courts: '2' }, {})).status).toBe(400);
    expect((await w.setCourts(s.id, { courts: 2, court: 4, court2: 5 }, {})).status).toBe(200);
    expect(courtsRow(w, s.id)).toEqual({ courts: 2, court: null, court2: null });
    expect((await w.setCourts(s.id, { courts: 2, court: 4, court2: 4 })).status).toBe(400);
    expect((await w.setCourts(s.id, { courts: 2, court: 17, court2: 4 })).status).toBe(400);
    // The player sees the count but no court numbers (switch off).
    const g = (await (await w.phone('Blair')).call('GET', '/api/group')).data;
    const v = g.sessions.find((x: any) => x.id === s.id);
    expect(v.courts).toBe(2);
    expect('court' in v || 'court2' in v).toBe(false);
  });
  it('2 courts, 9 played: $12 each, $2 back; the court costs $96; the count cannot change once finalized', async () => {
    const w = await world(false);
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2 }, {})).status).toBe(200);
    await w.join(s.id, [...EIGHT, 'Jules']);
    // Before the game: the court row is two courts.
    const before = (await w.dash()).sessions.find((x: any) => x.id === s.id);
    expect(before.court.costCents).toBe(96_00);
    w.app.now = Date.parse(s.endsAt) + HOUR;
    const fin = await w.ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true });
    expect(fin.status).toBe(200);
    const row = w.app.db.raw.prepare('SELECT final_price_cents, final_played_count FROM sessions WHERE id = ?').get(s.id) as Record<string, number>;
    expect(row).toEqual({ final_price_cents: 12_00, final_played_count: 9 });
    const lock = w.app.db.raw.prepare("SELECT detail FROM task_log WHERE session_id = ? AND task = 'price_lock'").get(s.id) as { detail: string };
    expect(JSON.parse(lock.detail).c).toBe(2);
    expect((await w.setCourts(s.id, { courts: 1 }, {})).status).toBe(409);
    expect(courtsRow(w, s.id).courts).toBe(2);
    // Money > the month: the played game's court cost is $96 and it is ONE game.
    const month = new Date(Date.parse(s.startsAt)).toLocaleDateString('en-CA', { timeZone: 'America/Detroit' }).slice(0, 7);
    const m = (await w.ctx.organizer.call('GET', `/api/admin/money?month=${month}`)).data;
    const g = m.sessions.find((x: any) => x.id === s.id);
    expect(g.courtCostCents).toBe(96_00);
    expect(g.priceCents).toBe(12_00);
  });
  it('review fix: finalized at 1 court, reopened, set to 2 courts: the next Finalize uses 2 courts ($11 for 10, court $96)', async () => {
    const w = await world(false);
    const s = await w.game();
    await w.join(s.id, [...EIGHT, 'Jules', 'Kai']);
    w.app.now = Date.parse(s.endsAt) + HOUR;
    expect((await w.ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true })).status).toBe(200);
    expect((w.app.db.raw.prepare('SELECT final_price_cents FROM sessions WHERE id = ?').get(s.id) as { final_price_cents: number }).final_price_cents).toBe(5_00);
    const re = await w.ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/reopen`, {});
    expect(re.status, JSON.stringify(re.data)).toBe(200);
    expect((await w.setCourts(s.id, { courts: 2, fromCourts: 1 }, {})).status).toBe(200);
    const lock = w.app.db.raw.prepare("SELECT detail FROM task_log WHERE session_id = ? AND task = 'price_lock' AND kind = 'mark'").get(s.id) as { detail: string } | undefined;
    if (lock) expect(JSON.parse(lock.detail).c).toBe(2);
    expect((await w.dash()).sessions.find((x: any) => x.id === s.id).court.costCents).toBe(96_00);
    expect((await w.ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true })).status).toBe(200);
    expect((w.app.db.raw.prepare('SELECT final_price_cents FROM sessions WHERE id = ?').get(s.id) as { final_price_cents: number }).final_price_cents).toBe(11_00);
  });
  it('review fix: a screen that saw another count is refused (a card left open never flips it back)', async () => {
    const w = await world(false);
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2, fromCourts: 1 }, {})).status).toBe(200);
    expect((await w.setCourts(s.id, { courts: 1, fromCourts: 2 }, {})).status).toBe(200);
    const stale = await w.setCourts(s.id, { courts: 2, fromCourts: 2, court: 3, court2: 4 });
    expect(stale.status).toBe(409);
    expect(courtsRow(w, s.id).courts).toBe(1);
  });
  it('Add game with Courts 2 and 16+15: saved as 2 courts 15+16; missing courts is 1 court; 3 refused', async () => {
    const w = await world(false);
    const at = new Date(w.app.now + 5 * 24 * HOUR);
    at.setUTCHours(23, 0, 0, 0);
    const startsAt = at.toISOString();
    const endsAt = new Date(at.getTime() + 2 * HOUR).toISOString();
    const r = await w.ctx.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt, courts: 2, court: 16, court2: 15 }, ON);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(courtsRow(w, r.data.id)).toEqual({ courts: 2, court: 15, court2: 16 });
    const later = new Date(at.getTime() + 24 * HOUR);
    const r1 = await w.ctx.organizer.call('POST', '/api/admin/sessions', { startsAt: later.toISOString(), endsAt: new Date(later.getTime() + 2 * HOUR).toISOString() });
    expect(courtsRow(w, r1.data.id).courts).toBe(1);
    expect((await w.ctx.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt, courts: 3 })).status).toBe(400);
  });
  it('1 court: 9 played is $6 each, court $48 (unchanged)', async () => {
    const w = await world(false);
    const s = await w.game();
    await w.join(s.id, [...EIGHT, 'Jules']);
    expect((await w.dash()).sessions.find((x: any) => x.id === s.id).court.costCents).toBe(48_00);
    w.app.now = Date.parse(s.endsAt) + HOUR;
    expect((await w.ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true })).status).toBe(200);
    expect((w.app.db.raw.prepare('SELECT final_price_cents FROM sessions WHERE id = ?').get(s.id) as { final_price_cents: number }).final_price_cents).toBe(6_00);
  });
});

describe('the Telegram when a 2-court game drops from 8 to 7', () => {
  const DOWN = /^\w{3}, \w{3} \d+ is down to 7\. Cancel the second court and tell the group\.$/;
  it('fires once at 8 to 7, not again at 7 to 6; climbing back to 8 and dropping again sends it again', async () => {
    const w = await world();
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2 }, {})).status).toBe(200);
    await w.join(s.id, EIGHT);
    await w.clear();
    // Well before the game (outside the 36-hour drop window): only this message can come.
    w.app.now = Date.parse(s.startsAt) - 60 * HOUR;
    await w.out(s.id, 'Indy'); // 8 to 7
    const t1 = await w.texts();
    expect(t1).toHaveLength(1);
    expect(t1[0]).toMatch(DOWN);
    expect(t1[0]).toBe(secondCourtDownMessage(s.startsAt, 7, 'America/Detroit'));
    await w.clear();
    await w.out(s.id, 'Harper'); // 7 to 6
    expect(await w.texts()).toEqual([]);
    await w.join(s.id, ['Harper', 'Indy']); // back to 8
    expect(await w.texts()).toEqual([]);
    w.app.advance(2 * 60_000);
    await w.out(s.id, 'Gray'); // 8 to 7 again
    const t2 = await w.texts();
    expect(t2).toHaveLength(1);
    expect(t2[0]).toMatch(DOWN);
  });
  it('a game that never reached 8 sends nothing; a 1-court game sends nothing at 8 to 7', async () => {
    const w = await world();
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2 }, {})).status).toBe(200);
    await w.join(s.id, EIGHT.slice(0, 7));
    await w.clear();
    w.app.now = Date.parse(s.startsAt) - 60 * HOUR;
    await w.out(s.id, 'Gray'); // 7 to 6
    expect(await w.texts()).toEqual([]);

    const one = await world();
    const s1 = await one.game();
    await one.join(s1.id, EIGHT);
    await one.clear();
    one.app.now = Date.parse(s1.startsAt) - 60 * HOUR;
    await one.out(s1.id, 'Indy');
    expect(await one.texts()).toEqual([]);
  });
  it('two drops in the same instant (both read 8) send it once', async () => {
    const w = await world();
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2 }, {})).status).toBe(200);
    await w.join(s.id, EIGHT);
    await w.clear();
    w.app.now = Date.parse(s.startsAt) - 60 * HOUR;
    const [a, b] = [await w.phone('Indy'), await w.phone('Harper')];
    await Promise.all([a.call('POST', `/api/sessions/${s.id}/withdraw`, {}), b.call('POST', `/api/sessions/${s.id}/withdraw`, {})]);
    const t = await w.texts();
    expect(t.filter((x) => /Cancel the second court/.test(x))).toHaveLength(1);
  });
  it('review fix: a re-crossing 15 seconds later still sends', async () => {
    const w = await world();
    const s = await w.game();
    expect((await w.setCourts(s.id, { courts: 2 }, {})).status).toBe(200);
    await w.join(s.id, EIGHT);
    await w.clear();
    w.app.now = Date.parse(s.startsAt) - 60 * HOUR;
    await w.out(s.id, 'Indy');
    w.app.advance(15_000);
    await w.join(s.id, ['Indy']);
    await w.out(s.id, 'Indy');
    expect((await w.texts()).filter((x) => /Cancel the second court/.test(x))).toHaveLength(2);
  });
  it('the rule itself', () => {
    expect(secondCourtDown(2, 8, 7)).toBe(true);
    expect(secondCourtDown(2, 9, 7)).toBe(true);
    expect(secondCourtDown(2, 7, 6)).toBe(false);
    expect(secondCourtDown(2, 8, 8)).toBe(false);
    expect(secondCourtDown(1, 8, 7)).toBe(false);
    expect(secondCourtDown(null, 8, 7)).toBe(false);
  });
});

describe('the night-before Telegram: one more line for a 2-court game under 8', () => {
  const TZ = 'America/Detroit';
  const O: TaskOptions = { tz: TZ, bookingLeadDays: 14, defaultDeadlineHours: 12, links: { admin: 'https://pickleball.juncaj.net/admin', book: COURTRESERVE_BOOKING_URL, cancel: COURTRESERVE_CANCEL_URL } };
  const start = dayAt('2026-12-22T17:00:00.000Z', TZ, 0, 19, 0);
  const g = (over: Partial<TaskSession>): TaskSession => ({
    id: 's1',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 2 * HOUR).toISOString(),
    canceled: false,
    canceledAt: null,
    confirmedCount: 5,
    booked: true,
    bookedAt: null,
    cancellationDeadlineAt: new Date(start - 12 * HOUR).toISOString(),
    finalized: false,
    holiday: null,
    ...over,
  });
  const night = (s: TaskSession) => {
    const now = start - 25 * HOUR + 60_000;
    return dueAlerts(nextTasks(now, [s], new Set(), O), now, new Set()).filter((a) => a.id === 'night').map((a) => a.text);
  };
  it('2 courts, 5 in: the usual text plus the line', () => {
    const [text] = night(g({ courts: 2 }));
    const [plain] = night(g({}));
    expect(text).toBe(`${plain}\n${SECOND_COURT_NIGHT_LINE}`);
    expect(SECOND_COURT_NIGHT_LINE).toBe('Still under 8. Cancel the second court?');
  });
  it('2 courts at 7 adds it; at 8 or more nothing extra; 1 court never', () => {
    expect(night(g({ courts: 2, confirmedCount: 7 }))[0]).toMatch(/\nStill under 8\. Cancel the second court\?$/);
    expect(night(g({ courts: 2, confirmedCount: 8 }))[0]).not.toMatch(/second court/);
    expect(night(g({ courts: 2, confirmedCount: 10 }))[0]).not.toMatch(/second court/);
    expect(night(g({ confirmedCount: 5 }))[0]).not.toMatch(/second court/);
  });
});
