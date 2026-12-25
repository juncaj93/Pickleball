// Zip 14: the court number per game (migration 0017) on the game cards.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { COURT_ROWS, GAME_DAY_TEST, courtOrNull, tbdText } from '../shared/gameDay';
import { DAY, firstSession, HOUR, playerPhone, setupGroup, TestApp } from './harness';
import { DatabaseSync } from 'node:sqlite';

async function world(env: Record<string, string> = {}) {
  const app = new TestApp();
  Object.assign(app.env, env);
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  return w;
}
type W = Awaited<ReturnType<typeof world>>;
const dash = async (w: W, headers: Record<string, string> = {}) => (await w.organizer.call('GET', '/api/admin/dashboard', undefined, headers)).data;
const group = async (w: W, name = 'Blair', headers: Record<string, string> = {}) => (await (await playerPhone(w, name)).call('GET', '/api/group', undefined, headers)).data;
const setCourt = (w: W, id: string, court: unknown, headers: Record<string, string> = {}) => w.organizer.call('PUT', `/api/admin/sessions/${id}/court-number`, { court }, headers);
const courtOf = (w: W, id: string) => (w.app.db.raw.prepare('SELECT court FROM sessions WHERE id = ?').get(id) as { court: number | null }).court;

describe('migration 0017: one nullable court column, 1 to 16', () => {
  it('adds only sessions.court (it was the newest migration until Zip 30 added 0018 and Zip 31 0019), and existing games stay empty', () => {
    const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
    expect(files.filter((f) => f > '0017_court.sql' && f <= '0019_extended_time.sql')).toEqual(['0018_phone_tag.sql', '0019_extended_time.sql']);
    const sql = readFileSync(new URL('../migrations/0017_court.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').trim();
    // Additive only: exactly one statement, an ADD COLUMN. Nothing dropped, renamed, updated or copied.
    expect(sql.split(';').filter((x) => x.trim())).toHaveLength(1);
    expect(sql).toMatch(/^ALTER TABLE sessions ADD COLUMN court INTEGER CHECK/);
    expect(sql).not.toMatch(/UPDATE|DELETE|DROP|RENAME|INSERT/i);
  });
  it('on a database with games already in it (the live shape before 0017): every game reads NULL, notes untouched; the database refuses 0 and 17', () => {
    const db = { raw: new DatabaseSync(':memory:') };
    const all = readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
    for (const f of all.filter((f) => f < '0017')) db.raw.exec(readFileSync(`migrations/${f}`, 'utf8'));
    db.raw.exec(`INSERT INTO groups (id, name, timezone, admin_pin_hash, group_key, created_at) VALUES ('g', 'G', 'America/Detroit', 'h', 'k', 'x')`);
    db.raw.exec(`INSERT INTO sessions (id, group_id, starts_at, ends_at, note, court_number, created_at, updated_at) VALUES ('s1', 'g', '2026-11-11T00:30:00Z', '2026-11-11T02:30:00Z', 'Court 3', '7', 'x', 'x')`);
    db.raw.exec(readFileSync('migrations/0017_court.sql', 'utf8'));
    const row = db.raw.prepare('SELECT court, note, court_number FROM sessions').get() as Record<string, unknown>;
    expect(row).toEqual({ court: null, note: 'Court 3', court_number: '7' });
    expect(() => db.raw.exec("UPDATE sessions SET court = 0 WHERE id = 's1'")).toThrow();
    expect(() => db.raw.exec("UPDATE sessions SET court = 17 WHERE id = 's1'")).toThrow();
    db.raw.exec("UPDATE sessions SET court = 16 WHERE id = 's1'");
    db.raw.exec("UPDATE sessions SET court = NULL WHERE id = 's1'");
  });
  it('backward safe: the build before Zip 14 never names the column, so it works the same with it there (insert, select *, backup)', async () => {
    // The insert every old path uses lists its columns, so the new one defaults to NULL; reads are by name or SELECT *.
    const w = await world();
    const s = await firstSession(w);
    expect(courtOf(w, s.id)).toBeNull();
    const backup = (await w.organizer.call('GET', '/api/admin/backup')).data;
    expect(backup.tables.sessions[0]).toHaveProperty('court', null);
  });
});

describe('setting a court (organizer only)', () => {
  it('Edit game: sets 1 to 16, clears with null, refuses anything else; logged; players see it', async () => {
    const w = await world();
    const s = await firstSession(w);
    const r = await setCourt(w, s.id, 3);
    expect(r.status, r.text).toBe(200);
    expect(courtOf(w, s.id)).toBe(3);
    expect((await dash(w)).sessions.find((x: any) => x.id === s.id).courtNum).toBe(3);
    expect((await group(w, 'Blair')).sessions.find((x: any) => x.id === s.id).court).toBe(3);
    for (const bad of [0, 17, 2.5, '3', true, -1]) expect((await setCourt(w, s.id, bad)).status, String(bad)).toBe(400);
    expect(courtOf(w, s.id)).toBe(3);
    expect((await setCourt(w, s.id, 3)).data.changed).toBe(false);
    expect((await setCourt(w, s.id, null)).status).toBe(200);
    expect(courtOf(w, s.id)).toBeNull();
    const acts = (await w.organizer.call('GET', '/api/admin/activity')).data.entries.filter((e: any) => e.action === 'session_court_changed');
    expect(acts).toHaveLength(2);
    const texts = acts.map((a: any) => activityText(a, 'America/Detroit', 'Alex'));
    expect(texts.some((t: string) => /set the court .*to Court 3/.test(t))).toBe(true);
    expect(texts.some((t: string) => /cleared the court/.test(t))).toBe(true);
    // The note is never touched.
    expect((w.app.db.raw.prepare('SELECT note FROM sessions WHERE id = ?').get(s.id) as { note: string | null }).note).toBe(s.note ?? null);
  });
  it('Add game takes a court', async () => {
    const w = await world();
    const at = new Date(w.app.now + 3 * DAY).toISOString().slice(0, 13) + ':00:00.000Z';
    const end = new Date(Date.parse(at) + 2 * HOUR).toISOString();
    const r = await w.organizer.call('POST', '/api/admin/sessions', { startsAt: at, endsAt: end, note: null, court: 4 });
    expect(r.status, r.text).toBe(200);
    expect(courtOf(w, r.data.id)).toBe(4);
    const at2 = new Date(Date.parse(at) + DAY).toISOString();
    const r2 = await w.organizer.call('POST', '/api/admin/sessions', { startsAt: at2, endsAt: new Date(Date.parse(at2) + 2 * HOUR).toISOString(), note: null });
    expect(courtOf(w, r2.data.id)).toBeNull();
    expect((await w.organizer.call('POST', '/api/admin/sessions', { startsAt: new Date(Date.parse(at) + 2 * DAY).toISOString(), endsAt: new Date(Date.parse(at) + 2 * DAY + 2 * HOUR).toISOString(), court: 99 })).status).toBe(400);
  });
  it('a player, a phone with no sign-in and the read-only PIN can never set a court', async () => {
    const w = await world();
    w.app.env.ORGANIZER_READONLY_PIN = '86420975';
    const s = await firstSession(w);
    const blair = await playerPhone(w, 'Blair');
    expect((await blair.call('PUT', `/api/admin/sessions/${s.id}/court-number`, { court: 5 })).status).toBe(401);
    expect((await blair.call('PUT', `/api/sessions/${s.id}/court-number`, { court: 5 })).status).toBe(404);
    expect((await blair.call('POST', '/api/admin/sessions', { startsAt: '2027-01-01T00:00:00Z', endsAt: '2027-01-01T02:00:00Z', court: 5 })).status).toBe(401);
    const ro = w.app.client();
    expect((await ro.call('POST', '/api/admin/login', { pin: '86420975' })).status).toBe(200);
    const res = await ro.call('PUT', `/api/admin/sessions/${s.id}/court-number`, { court: 5 });
    expect(res.status).toBe(403);
    expect(courtOf(w, s.id)).toBeNull();
  });
});

describe('preview-only "see the next game as today" (GAME_DAY_TEST)', () => {
  it('never without GAME_DAY_TEST (live has no such var), and only for the phone that asks', async () => {
    const test = { [GAME_DAY_TEST.header]: 'on' };
    const live = await world();
    expect((await group(live, 'Blair', test)).gameDayTest).toBeUndefined();
    const prev = await world({ GAME_DAY_TEST: 'on' });
    expect((await group(prev, 'Blair', test)).gameDayTest).toBe(true);
    expect((await group(prev, 'Blair')).gameDayTest).toBeUndefined();
  });
  it('wrangler.toml: GAME_DAY_TEST only in [env.preview.vars]', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    const [live, preview] = toml.split('[env.preview.vars]');
    expect(live).not.toMatch(/^GAME_DAY_TEST/m);
    expect(preview).toMatch(/^GAME_DAY_TEST = "on"$/m);
  });
});

describe('shared helpers', () => {
  it('courts 1 to 16, the map has each once, and the pop-up uses the organizer first name', () => {
    expect([0, 1, 16, 17, 3.5, '3', null].map(courtOrNull)).toEqual([null, 1, 16, null, null, null, null]);
    expect(COURT_ROWS.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(tbdText('Alex Juncaj')).toBe('Alex will add it soon.');
    expect(tbdText('')).toBe('The organizer will add it soon.');
  });
});

describe('rollback safety of the demo copy (View as / Pretend), Zip 14 review', () => {
  it('a backup taken with sessions.court set still loads into a demo copy built WITHOUT 0017 (the column is left out), and with it the court survives', async () => {
    const { default: initSqlJs } = await import('sql.js');
    const { createSandbox } = await import('../src/demo/sandbox');
    const { ORIGIN } = await import('./harness');
    const w = await world();
    const s = await firstSession(w);
    w.app.db.raw.prepare('UPDATE sessions SET court = 5 WHERE id = ?').run(s.id);
    const backup = (await w.organizer.call('GET', '/api/admin/backup')).data;
    expect(backup.tables.sessions.find((x: any) => x.id === s.id).court).toBe(5);
    const all = readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
    const SQL = await initSqlJs();
    const old = await createSandbox(SQL, backup, all.filter((f) => f < '0017').map((f) => readFileSync(`migrations/${f}`, 'utf8')), ORIGIN);
    expect((await old.request('GET', '/api/admin/dashboard', undefined, {}, w.app.now)).status).toBe(200);
    const now = await createSandbox(SQL, backup, all.map((f) => readFileSync(`migrations/${f}`, 'utf8')), ORIGIN);
    const d = await (await now.request('GET', '/api/admin/dashboard', undefined, {}, w.app.now)).json();
    expect(d.sessions.find((x: any) => x.id === s.id).courtNum).toBe(5);
  });
});
