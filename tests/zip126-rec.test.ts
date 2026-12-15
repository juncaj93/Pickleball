// Zip 126 (🎾126.rec column), on the real server code with the preview's own stages and fixed names:
//   1. the rules: Rec's look on Skills (none, same, differs) and the player's tag (only when Rec differs from the latest level);
//   2. Rec save and clear (POST /api/admin/rec): organizer only, a level or null, one Activity line, the Skills read carries it;
//   3. the Level check card's Save writes Rec (No never does; a second tap never overwrites it);
//   4. migration 0032: what Alex already saved on the Level check card comes into Rec when it is still unused, never a No, never a used one;
//   5. the player's sign-up: RECOMMENDED only when Rec differs (higher OR lower), the previous level still picked, never while locked in;
//   6. Alex's speed rule: History > Skills makes the same trips and statements as before (Rec rides the existing read).
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PIN, playerPhone, setupGroup } from './harness';
import { activityText } from '../shared/activity';
import type { ActivityEntry } from '../shared/api';
import { recDiffers } from '../shared/levelCheck';
import { levelsTable, recToneOf, type SkillsView } from '../shared/skills';
import { previousFrom } from '../server/tournament';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { previewPin } from '../scripts/seed-preview-world';

vi.setConfig({ testTimeout: 300_000 });

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
/** Wed Dec 2, 2026, 10:00 AM Eastern. */
const MORNING = Date.parse('2026-12-02T15:00:00.000Z');

async function previewWorld(extra: string[] = []) {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of [...NAMES, ...extra]) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  ctx.app.now = MORNING;
  // Five weeks after setup: the organizer signs in again.
  expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: PIN })).status).toBe(200);
  const c = { ...ctx, byName };
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data.id as string;
  };
  const skills = async () => {
    const r = await ctx.organizer.call('GET', '/api/admin/skills');
    expect(r.status, r.text).toBe(200);
    return r.data as SkillsView;
  };
  const rec = (name: string, level: number | null) => ctx.organizer.call('POST', '/api/admin/rec', { playerId: byName[name], level });
  const recOfName = (name: string) => ((ctx.app.db as any).raw.prepare('SELECT rec_level FROM players WHERE id = ?').get(byName[name]) as { rec_level: number | null }).rec_level;
  const tour = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data.tournament;
  const sql = (q: string, ...args: unknown[]) => (ctx.app.db as any).raw.prepare(q).run(...args);
  const all = (q: string, ...args: unknown[]) => (ctx.app.db as any).raw.prepare(q).all(...args);
  return { ctx, c, byName, stage, skills, rec, recOfName, tour, sql, all };
}

describe('zip 126: the rules', () => {
  it('Rec on Skills: a dash when empty, plain when it is the latest level, blue when it differs (higher or lower)', () => {
    expect(recToneOf(null, 300)).toBe('none');
    expect(recToneOf(undefined, 300)).toBe('none');
    expect(recToneOf(300, 300)).toBe('same');
    // Zip 127: the five levels.
    expect(recToneOf(350, 300)).toBe('differs');
    expect(recToneOf(250, 300)).toBe('differs');
    expect(recDiffers(350, 300)).toBe(true);
    expect(recDiffers(250, 300)).toBe(true);
    expect(recDiffers(300, 300)).toBe(false);
    expect(recDiffers(null, 300)).toBe(false);
    expect(recDiffers(350, null)).toBe(false);
  });

  it('the player: the tag only when Rec differs from the previous level, never while locked in for a later one', () => {
    expect(previousFrom({ level: 300, rec: 350 })).toEqual({ previousLevel: 300, recommendedLevel: 350 });
    expect(previousFrom({ level: 300, rec: 250 })).toEqual({ previousLevel: 300, recommendedLevel: 250 });
    expect(previousFrom({ level: 300, rec: 300 })).toEqual({ previousLevel: 300, recommendedLevel: null });
    expect(previousFrom({ level: 300, rec: null })).toEqual({ previousLevel: 300, recommendedLevel: null });
    expect(previousFrom({ level: 300, rec: 350, since: 1 })).toEqual({ previousLevel: 300, recommendedLevel: null });
    // Not a level (a hand-edited row, or an old one): nothing.
    expect(previousFrom({ level: 300, rec: 333 })).toEqual({ previousLevel: 300, recommendedLevel: null });
    expect(previousFrom({ level: 300, rec: 320 })).toEqual({ previousLevel: 300, recommendedLevel: null });
    // Zip 155: a player with no previous level but a Rec set shows it; no Rec and no level: nothing.
    expect(previousFrom({ level: null, rec: 350 })).toEqual({ previousLevel: null, recommendedLevel: 350 });
    expect(previousFrom({ level: null, rec: null })).toEqual({ previousLevel: null, recommendedLevel: null });
    expect(previousFrom({ level: null, rec: 333 })).toEqual({ previousLevel: null, recommendedLevel: null });
    expect(previousFrom(undefined)).toEqual({ previousLevel: null, recommendedLevel: null });
  });

  it('the table: every tournament of the last 12 months, one black latest cell per row, Rec and its tone per row', () => {
    const v: SkillsView = {
      today: '2026-12-04',
      tournaments: [
        { id: 'old', name: 'Old', date: '2025-11-01' },
        { id: 'a', name: 'A', date: '2026-03-01' },
        { id: 'b', name: 'B', date: '2026-06-01' },
        { id: 'c', name: 'C', date: '2026-11-20' },
      ],
      players: [
        { id: 'v', name: 'Vic', rec: 300, levels: [{ tournamentId: 'a', date: '2026-03-01', level: 275 }, { tournamentId: 'c', date: '2026-11-20', level: 300 }] },
        { id: 's', name: 'Sage', rec: 400, levels: [{ tournamentId: 'b', date: '2026-06-01', level: 340 }] },
        { id: 'z', name: 'Zoe', levels: [{ tournamentId: 'old', date: '2025-11-01', level: 300 }, { tournamentId: 'a', date: '2026-03-01', level: 275 }] },
      ],
    };
    const t = levelsTable(v, 'name');
    expect(t.columns.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    const row = (n: string) => t.rows.find((r) => r.name === n)!;
    expect(row('Vic').cells.map((c) => c.latest)).toEqual([false, false, true]);
    expect(row('Vic').recTone).toBe('same');
    // Sage skipped the newest: her latest level (black) sits in an older column; Rec compares with it.
    expect(row('Sage').cells.map((c) => c.latest)).toEqual([false, true, false]);
    expect(row('Sage').current).toBe(340);
    expect(row('Sage').recTone).toBe('differs');
    expect(row('Zoe').rec).toBeNull();
    expect(row('Zoe').recTone).toBe('none');
  });
});

describe('zip 126: Rec save and clear', () => {
  it('organizer only; a level or null; one Activity line each; the Skills read carries it; nothing else changes', async () => {
    const w = await previewWorld();
    await w.stage('zip79_skills');
    const before = await w.skills();
    expect(before.players.every((p) => p.rec === null)).toBe(true);
    const levelsBefore = JSON.stringify(w.all('SELECT * FROM tournament_results ORDER BY id'));

    // Zip 127: Sage's latest 3.4 counts as 3.5, so a 4.0 Rec differs.
    const set = await w.rec('Sage', 400);
    expect(set.status, set.text).toBe(200);
    expect(set.data).toMatchObject({ ok: true, rec: 400, changed: true });
    expect(w.recOfName('Sage')).toBe(400);
    const v = await w.skills();
    expect(v.players.find((p) => p.name === 'Sage')!.rec).toBe(400);
    expect(levelsTable(v, 'level').rows.find((r) => r.name === 'Sage')!.recTone).toBe('differs');

    // The same value again writes nothing (no second Activity line).
    expect((await w.rec('Sage', 400)).data).toMatchObject({ changed: false });
    // A Rec equal to the latest level: plain.
    expect((await w.rec('Vic', 300)).status).toBe(200);
    expect(levelsTable(await w.skills(), 'level').rows.find((r) => r.name === 'Vic')!.recTone).toBe('same');

    // Clear.
    const cleared = await w.rec('Sage', null);
    expect(cleared.status, cleared.text).toBe(200);
    expect(cleared.data).toMatchObject({ rec: null, changed: true });
    expect(w.recOfName('Sage')).toBeNull();

    // Refused: not a level, a missing level, another group's or unknown player, a player's phone.
    expect((await w.rec('Sage', 333)).status).toBe(400);
    expect((await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: w.byName.Sage })).status).toBe(400);
    expect((await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: 'nobody', level: 300 })).status).toBe(400);
    expect((await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: w.byName.Sage.replace(/.$/, (x) => (x === '0' ? '1' : '0')), level: 300 })).status).toBe(404);
    const vic = await playerPhone(w.c, 'Vic');
    expect([401, 403]).toContain((await vic.call('POST', '/api/admin/rec', { playerId: w.byName.Sage, level: 320 })).status);
    expect(w.recOfName('Sage')).toBeNull();

    // Activity: one line per change, the organizer's words.
    const lines = ((await w.ctx.organizer.call('GET', '/api/admin/activity')).data.entries as ActivityEntry[])
      .filter((e) => e.action === 'player_rec')
      .map((e) => activityText(e, 'America/Detroit', 'Alex'));
    expect(lines).toEqual(['Alex cleared Sage’s Rec', 'Alex set Vic’s Rec to 3.0', 'Alex set Sage’s Rec to 4.0']);

    // No level, result, money or sign-up moved.
    expect(JSON.stringify(w.all('SELECT * FROM tournament_results ORDER BY id'))).toBe(levelsBefore);
  });
});

describe('zip 126: the Level check card writes Rec', () => {
  it('Save writes the level into Rec; No leaves Rec alone; a second tap never overwrites it', async () => {
    const w = await previewWorld();
    const id = await w.stage('zip95_check');
    // Wren already has a Rec from earlier: No keeps it.
    w.sql('UPDATE players SET rec_level = 350 WHERE id = ?', w.byName.Wren);
    const yes = await w.ctx.organizer.call('POST', '/api/admin/level-check', { tournamentId: id, playerId: w.byName.Vic, level: 350 });
    expect(yes.status, yes.text).toBe(200);
    expect(w.recOfName('Vic')).toBe(350);
    const no = await w.ctx.organizer.call('POST', '/api/admin/level-check', { tournamentId: id, playerId: w.byName.Wren, level: null });
    expect(no.status, no.text).toBe(200);
    expect(w.recOfName('Wren')).toBe(350);
    // A second phone's Save for Vic: refused, Rec untouched.
    const again = await w.ctx.organizer.call('POST', '/api/admin/level-check', { tournamentId: id, playerId: w.byName.Vic, level: 400 });
    expect(again.status).toBe(409);
    expect(w.recOfName('Vic')).toBe(350);
    // The Skills table shows it (Vic's latest is The Cold Open's 3.0: blue).
    const row = levelsTable(await w.skills(), 'level').rows.find((r) => r.name === 'Vic')!;
    expect(row.rec).toBe(350);
    expect(row.recTone).toBe('differs');
  });
});

/** Migration 0032's copy step (the UPDATE), run again on a database that already has the column. */
const COPY = (() => {
  const text = readFileSync('migrations/0032_rec_level.sql', 'utf8').replace(/--.*$/gm, '');
  const m = /UPDATE players SET rec_level = [\s\S]*?WHERE rec_level IS NULL;/.exec(text);
  if (!m) throw new Error('0032 has no copy step');
  return m[0];
})();

describe('zip 126: migration 0032', () => {
  it('applies on top of 0031 (one nullable column, nothing else moves)', () => {
    const db = createNodeD1(':memory:');
    const cols = (db.raw.prepare('PRAGMA table_info(players)').all() as { name: string; notnull: number; dflt_value: unknown }[]).filter((c) => c.name === 'rec_level');
    expect(cols).toEqual([expect.objectContaining({ name: 'rec_level', notnull: 0, dflt_value: null })]);
    expect(() => db.raw.prepare("UPDATE players SET rec_level = 333 WHERE id = 'x'").run()).not.toThrow();
  });

  it('copies an unused saved level (never a No, never a used one, never an older tournament’s)', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip95_signup');
    // As live is today before 0032: the answers exist, Rec is empty.
    w.sql('UPDATE players SET rec_level = NULL');
    w.sql(COPY);
    expect(w.recOfName('Vic')).toBe(350);
    expect(w.recOfName('Wren')).toBeNull();
    expect(w.all('SELECT COUNT(*) AS n FROM players WHERE rec_level IS NOT NULL')[0].n).toBe(1);
    // Running it again changes nothing.
    w.sql(COPY);
    expect(w.recOfName('Vic')).toBe(350);
    // Used: Vic locked in (a spot) for Winter Classic, created after The Cold Open ended: not copied.
    w.sql('UPDATE players SET rec_level = NULL');
    w.sql(
      `INSERT OR REPLACE INTO tournament_signups (id, tournament_id, player_id, picked_level, dates, status, joined_at, created_at, updated_at)
       VALUES ('z126s', ?, ?, 320, '[]', 'in', ?, ?, ?)`,
      winter, w.byName.Vic, new Date(MORNING).toISOString(), new Date(MORNING).toISOString(), new Date(MORNING).toISOString(),
    );
    w.sql(
      `INSERT INTO tournament_tickets (id, tournament_id, player_id, place, place_at, price_cents, credit_cents, paid_cents, claim_cents, claim_at, created_at, updated_at)
       VALUES ('z126k', ?, ?, 'spot', ?, 1600, 0, 1600, 0, NULL, ?, ?)`,
      winter, w.byName.Vic, new Date(MORNING).toISOString(), new Date(MORNING).toISOString(), new Date(MORNING).toISOString(),
    );
    w.sql(COPY);
    expect(w.recOfName('Vic')).toBeNull();
  });
});

describe('zip 126: the player’s next sign-up', () => {
  it('RECOMMENDED only when Rec differs from the latest level: higher, lower, same, none; previous level still picked', async () => {
    const w = await previewWorld(['Kai']);
    await w.stage('zip126_signup');
    const vic = await w.tour('Vic');
    expect(vic.status).toBe('signup');
    expect(vic.previousLevel).toBe(300);
    expect(vic.recommendedLevel).toBe(350);
    // Same as the latest level: nothing.
    w.sql('UPDATE players SET rec_level = 300 WHERE id = ?', w.byName.Vic);
    expect((await w.tour('Vic')).recommendedLevel).toBeUndefined();
    // Lower: the tag on the lower level (Zip 127: the sheet opens on it); the previous level still sent for the PREVIOUS pill.
    w.sql('UPDATE players SET rec_level = 250 WHERE id = ?', w.byName.Vic);
    const lower = await w.tour('Vic');
    expect(lower.previousLevel).toBe(300);
    expect(lower.recommendedLevel).toBe(250);
    // None.
    w.sql('UPDATE players SET rec_level = NULL WHERE id = ?', w.byName.Vic);
    expect((await w.tour('Vic')).recommendedLevel).toBeUndefined();
    // The stage's others (off the list, so they see the level step): Parker's Rec is his level (nothing); Rowan's is lower (the tag on 3.0,
    // 3.5 still the previous level); Zip 155: a first-timer (Kai) with no Rec gets none, and with a Rec set gets the tag too.
    const parker = await w.tour('Parker');
    expect(parker.previousLevel).toBe(350);
    expect(parker.recommendedLevel).toBeUndefined();
    const rowan = await w.tour('Rowan');
    expect(rowan.previousLevel).toBe(350);
    expect(rowan.recommendedLevel).toBe(300);
    expect((await w.tour('Kai')).recommendedLevel).toBeUndefined();
    expect((await w.tour('Kai')).previousLevel).toBeUndefined();
    w.sql('UPDATE players SET rec_level = 350 WHERE id = ?', w.byName.Kai);
    const kai = await w.tour('Kai');
    expect(kai.recommendedLevel).toBe(350);
    expect(kai.previousLevel).toBeUndefined();
    // Nobody's Rec reaches anyone else's screen.
    w.sql('UPDATE players SET rec_level = 350 WHERE id = ?', w.byName.Sage);
    expect(JSON.stringify(await w.tour('Vic'))).not.toMatch(/rec_level|"rec"/);
  });

  it('a Rec saved on Skills reaches the sign-up; locked in for a later tournament: nothing (Zip 95’s rule)', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip126_signup');
    expect((await w.rec('Vic', 400)).status).toBe(200);
    expect((await w.tour('Vic')).recommendedLevel).toBe(400);
    // Vic signs up (picking 4.0) and pays: on Winter Classic's list, no level step, so nothing is sent.
    const vic = await playerPhone(w.c, 'Vic');
    const t = (await vic.call('GET', '/api/group')).data.tournament;
    const up = await vic.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 400, dates: [t.openDates[0]] });
    expect(up.status, up.text).toBe(200);
    expect((await w.tour('Vic')).recommendedLevel).toBeUndefined();
    // Rec itself is never changed by a sign-up.
    expect(w.recOfName('Vic')).toBe(400);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Alex's speed rule: History > Skills (its own request) makes the same trips and statements; admin Home is checked by zip95's own test.
// ---------------------------------------------------------------------------------------------------------------------
const AT = Date.parse('2026-11-18T18:30:00.000Z');
describe('zip 126: History > Skills trips', () => {
  it('Rec rides the Skills read: 2 trips, 4 statements (as before Zip 126)', async () => {
    const { sql } = await buildSmallPreview(AT, { calm: true, zip55: true, zip60: true });
    const raw = createNodeD1(':memory:');
    raw.raw.exec(sql);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    const env: any = { DB: countingDb(raw, c), PREVIEW_CALM: 'on' };
    const call = async (method: string, path: string, cookie = '', body?: unknown) => {
      const h = new Headers();
      if (cookie) h.set('Cookie', cookie);
      if (body !== undefined) h.set('Content-Type', 'application/json');
      h.set('Origin', 'https://preview.example');
      c.trips = 0;
      c.statements = 0;
      const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, AT, () => {});
      return { status: res.status, text: await res.text(), trips: c.trips, statements: c.statements, cookie: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
    };
    const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookie;
    expect((await call('POST', '/api/admin/tournament-test', admin, { stage: 'zip126_eight' })).status).toBe(200);
    const r = await call('GET', '/api/admin/skills', admin);
    expect(r.status, r.text).toBe(200);
    expect(JSON.parse(r.text).players.some((p: { rec: number | null }) => p.rec !== null)).toBe(true);
    expect({ trips: r.trips, statements: r.statements }).toEqual(SKILLS_LOAD);
  });
});
/** Measured on main before Zip 126 (Fri Dec 4, the same preview world, zip79_skills, all_locked and zip95_check): 2 trips, 4 statements. */
// Zip 152: one more statement (the open tournament's signups and the no-history Recs), in the same trip: 2 trips, 5 statements.
const SKILLS_LOAD = { trips: 2, statements: 5 };
