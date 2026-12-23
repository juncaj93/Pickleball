// Zip 127 (🎾127.five levels), on the real server code with the preview's own stages and fixed names:
//   1. the five levels and their words; old values show as their plain number and snap to the nearest of the five (a tie goes up);
//   2. the sign-up's pickleballs: since Zip 141 the players SIGNED UP for this tournament per picked level (never the roster's history);
//   3. a level from the old list (a phone open from before) is saved snapped; Rec takes 2.0 and 4.0 (migration 0033);
//   4. the one-time rewrite (shared/levelRewrite.ts): Alex's list, else the nearest; only the latest level; idempotent; open sign-ups and Recs;
//   5. Zip 126's Rec with five levels; the level up from 3.0 to 3.5; the Level check card's choices;
//   6. team balancing with five levels (the same rules: fair seats and the draft still even out the teams);
//   7. Alex's speed rule: the player's screen makes the same trips and statements as before Zip 127.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { PIN, playerPhone, setupGroup } from './harness';
import {
  isLevel,
  LEVELS,
  signupLevelCounts,
  levelLabel,
  levelPick,
  levelShort,
  OLD_LEVELS,
  SNAP_LEVEL_SQL,
  snapLevel,
  type PlayerTournamentView,
} from '../shared/tournament';
import { levelsAbove, qualifies, recDiffers, TOP_LEVEL } from '../shared/levelCheck';
import { countSteps, levelUpOnNext, signupStartLevel } from '../shared/levelUp';
import { CHART_LEVELS, levelStep, levelsTable, recToneOf, type SkillsView } from '../shared/skills';
import { changeLine, missingNames, RECS_SQL, rewritePlan, SIGNUPS_SQL, SNAPSHOT_SQL, ZIP127_LIST } from '../shared/levelRewrite';
import { americanoNight, endsOf, teamGaps } from '../shared/americanoSchedule';
import { draftTeams, type DraftPlayer } from '../shared/tournamentSchedule';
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
  expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: PIN })).status).toBe(200);
  const c = { ...ctx, byName };
  const raw = (ctx.app.db as any).raw;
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
  const tour = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data.tournament as PlayerTournamentView;
  const sql = (q: string, ...args: unknown[]) => raw.prepare(q).run(...args);
  const all = (q: string, ...args: unknown[]) => raw.prepare(q).all(...args);
  const groupId = (raw.prepare('SELECT id FROM groups LIMIT 1').get() as { id: string }).id;
  /** Zip 141: the balls the sheet must show: this tournament's sign-ups still on the list (active players), per picked level. */
  const listCounts = (tid: string) =>
    signupLevelCounts(
      raw
        .prepare("SELECT s.picked_level FROM tournament_signups s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? AND s.status = 'in' AND p.is_active = 1")
        .all(tid) as { picked_level: number }[],
    );
  return { ctx, c, byName, stage, skills, tour, sql, all, raw, groupId, listCounts };
}

// ---------------------------------------------------------------------------------------------------------------------
describe('zip 127: the five levels', () => {
  it('2.0 2.5 3.0 3.5 4.0 with Alex’s words, stored in hundredths; no 3.6+ anywhere', () => {
    expect(LEVELS.map((l) => [l.value, l.label, l.short])).toEqual([
      [200, '2.0', '2.0'],
      [250, '2.5', '2.5'],
      [300, '3.0', '3.0'],
      [350, '3.5', '3.5'],
      [400, '4.0', '4.0'],
    ]);
    expect(LEVELS.map((l) => l.text)).toEqual([
      'Brand new. Learning rules and serving.',
      'Holds short rallies. Working on backhand/serve.',
      'Longer rallies, but learning strategy/control.',
      'Strategic hits, anticipating opponent’s shots.',
      'Plays extremely consistently and strategically.',
    ]);
    expect(JSON.stringify(LEVELS)).not.toMatch(/3\.6|dink|misses easy/i);
    expect(CHART_LEVELS.map((l) => l.label)).toEqual(['2.0', '2.5', '3.0', '3.5', '4.0']);
    expect(TOP_LEVEL).toBe(400);
  });

  it('an old value shows as its plain number, never crashes, and snaps to the nearest of the five (a tie goes up)', () => {
    expect([275, 320, 340, 360, 325, 333].map(levelLabel)).toEqual(['2.7', '3.2', '3.4', '3.6', '3.25', '3.33']);
    expect(levelShort(360)).toBe('3.6');
    const snaps: [number, number][] = [
      [100, 200], [200, 200], [224, 200], [225, 250], [250, 250], [274, 250], [275, 300], [300, 300], [320, 300],
      [325, 350], [340, 350], [350, 350], [360, 350], [374, 350], [375, 400], [400, 400], [800, 400],
    ];
    for (const [v, want] of snaps) expect(snapLevel(v), String(v)).toBe(want);
    // The SQL snap is the same rule (the counts and the rewrite use it).
    const db = createNodeD1(':memory:');
    for (const [v, want] of snaps) expect((db.raw.prepare(`SELECT ${SNAP_LEVEL_SQL(String(v))} AS x`).get() as { x: number }).x, String(v)).toBe(want);
    expect((db.raw.prepare(`SELECT ${SNAP_LEVEL_SQL('NULL')} AS x`).get() as { x: number | null }).x).toBeNull();
    // A tap's level: the five as they are, the old seven snapped, anything else refused.
    expect(LEVELS.map((l) => levelPick(l.value))).toEqual([200, 250, 300, 350, 400]);
    expect(OLD_LEVELS.map(levelPick)).toEqual([250, 300, 300, 300, 350, 350, 350]);
    expect([333, 0, -1, '300', null, undefined, 310].map(levelPick)).toEqual([null, null, null, null, null, null, null]);
    // The chart puts an old value between its two levels.
    expect(levelStep(300)).toBe(2);
    expect(levelStep(320)).toBeCloseTo(2.4);
    // 2.7 (its plain number) sits 0.2 above 2.5.
    expect(levelStep(275)).toBeCloseTo(1.4);
    expect(levelStep(360)).toBeCloseTo(3.2);
  });

  it('the level up reads right: 3.0 to 3.5, 3.5 to 4.0, 2.0 to 4.0', () => {
    expect(countSteps(300, 350)).toEqual(['3.0', '3.1', '3.2', '3.3', '3.4', '3.5']);
    expect(countSteps(350, 400)).toEqual(['3.5', '3.6', '3.7', '3.8', '3.9', '4.0']);
    const big = countSteps(200, 400);
    expect(big[0]).toBe('2.0');
    expect(big.at(-1)).toBe('4.0');
    expect(big.length).toBeLessThanOrEqual(7);
  });

  it('the Level check card: the choices above a level are the five; 4.0 is the top (never suggested higher); an old 3.6 can go to 4.0', () => {
    expect(levelsAbove(300)).toEqual([350, 400]);
    expect(levelsAbove(350)).toEqual([400]);
    expect(levelsAbove(400)).toEqual([]);
    expect(levelsAbove(360)).toEqual([400]);
    expect(levelsAbove(320)).toEqual([350, 400]);
    expect(qualifies({ played: 5, won: 5, champion: false, level: 400 })).toBe(false);
    expect(qualifies({ played: 5, won: 5, champion: false, level: 360 })).toBe(true);
  });

  it('Zip 126’s Rec: the same level as the latest shows nothing; different shows the tag; an old latest counts as its nearest', () => {
    expect(recDiffers(350, 350)).toBe(false);
    expect(recDiffers(400, 350)).toBe(true);
    expect(recDiffers(300, 350)).toBe(true);
    // Julian's old 3.2 starts the sign-up on 3.0: a 3.0 Rec is the same, a 3.5 Rec differs.
    expect(recDiffers(300, 320)).toBe(false);
    expect(recDiffers(350, 320)).toBe(true);
    expect(recToneOf(350, 340)).toBe('same');
    expect(recToneOf(400, 340)).toBe('differs');
    expect(previousFrom({ level: 320, rec: 350 })).toEqual({ previousLevel: 300, recommendedLevel: 350 });
    expect(previousFrom({ level: 340, rec: 350 })).toEqual({ previousLevel: 350, recommendedLevel: null });
    expect(previousFrom({ level: 350, rec: 400 })).toEqual({ previousLevel: 350, recommendedLevel: 400 });
    expect(previousFrom({ level: 350, rec: 200 })).toEqual({ previousLevel: 350, recommendedLevel: 200 });
  });

  it('the counts are the sign-ups per picked level, on the five levels (counts only, nothing else)', () => {
    const r = (picked_level: number | null) => ({ picked_level });
    expect(signupLevelCounts([r(300), r(350), r(350), r(250)])).toEqual({ '250': 1, '300': 1, '350': 2 });
    expect(signupLevelCounts([r(320), r(340)])).toEqual({ '300': 1, '350': 1 });
    expect(signupLevelCounts([r(null)])).toEqual({});
    expect(signupLevelCounts([])).toEqual({});
  });

  it('Zip 154: the organizer-approved level wins over the pick; no approved level falls back to the pick; snapping still applies', () => {
    expect(signupLevelCounts([{ picked_level: 300, approved_level: 350 }, { picked_level: 300, approved_level: null }, { picked_level: 300 }])).toEqual({ '300': 2, '350': 1 });
    expect(signupLevelCounts([{ picked_level: 300, approved_level: 340 }, { picked_level: 250, approved_level: 320 }])).toEqual({ '350': 1, '300': 1 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('zip 127: migration 0033', () => {
  it('swaps the Rec lock to the five levels: old Recs snap, nothing else in players moves', () => {
    const db = { raw: new DatabaseSync(':memory:') };
    const files = ['0032_rec_level.sql', '0033_rec_five_levels.sql'];
    // Every migration up to 0032, then a few Recs on the old lock, then 0033.
    const dir = new URL('../migrations/', import.meta.url);
    for (const f of readdirSync(dir).filter((x: string) => x.endsWith('.sql') && x <= files[0]).sort()) db.raw.exec(readFileSync(new URL(f, dir), 'utf8'));
    db.raw.exec("INSERT INTO groups (id, name, group_key, admin_pin_hash, created_at) VALUES ('g', 'G', 'k', 'h', '2026-01-01')");
    const recs: [string, number | null][] = [['a', 250], ['b', 275], ['c', 320], ['d', 340], ['e', 350], ['f', 360], ['g', null]];
    for (const [id, rec] of recs) db.raw.prepare("INSERT INTO players (id, group_id, display_name, created_at, rec_level) VALUES (?, 'g', ?, '2026-01-01', ?)").run(id, id.toUpperCase(), rec);
    const before = db.raw.prepare('SELECT * FROM players ORDER BY id').all() as Record<string, unknown>[];
    expect(() => db.raw.prepare("UPDATE players SET rec_level = 400 WHERE id = 'a'").run()).toThrow(/CHECK/);
    db.raw.exec(readFileSync(new URL(files[1], dir), 'utf8'));
    const after = db.raw.prepare('SELECT * FROM players ORDER BY id').all() as Record<string, unknown>[];
    expect(after.map((r) => r.rec_level)).toEqual([250, 300, 300, 350, 350, 350, null]);
    // Every other column is exactly as it was; no helper column is left.
    expect(after.map(({ rec_level: _r, ...x }) => x)).toEqual(before.map(({ rec_level: _r, ...x }) => x));
    expect(Object.keys(after[0])).toEqual(Object.keys(before[0]));
    // The new lock: the five levels and NULL only.
    for (const ok of [200, 250, 300, 350, 400, null]) db.raw.prepare("UPDATE players SET rec_level = ? WHERE id = 'a'").run(ok);
    for (const bad of [275, 320, 340, 360, 0]) expect(() => db.raw.prepare("UPDATE players SET rec_level = ? WHERE id = 'a'").run(bad)).toThrow(/CHECK/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('zip 127: a Rec that differs opens SELECTED (Alex, Dec 4)', () => {
  it('the level the sheet opens on: Rec higher, Rec lower, no Rec, Rec equal, locked, first-timer', () => {
    expect(signupStartLevel(null, 300, 350)).toBe(350); // higher: the Rec
    expect(signupStartLevel(null, 350, 300)).toBe(300); // lower: the Rec too
    expect(signupStartLevel(null, 350, null)).toBe(350); // no Rec: the previous level, as before
    expect(signupStartLevel(null, 350, 350)).toBe(350); // equal: as before
    expect(signupStartLevel(400, null, null)).toBe(400); // a level picked once: that one
    expect(signupStartLevel(null, null, null)).toBeNull(); // a first-timer picks
    expect(signupStartLevel(null, null, 350)).toBeNull(); // no previous level: a Rec alone picks nothing
    // Every pair of the five levels: a different Rec is picked, the same one changes nothing.
    for (const p of LEVELS) for (const r of LEVELS) expect(signupStartLevel(null, p.value, r.value)).toBe(r.value);
  });

  it('the level up plays on Next only for a HIGHER selection, preselected or tapped; back on Previous or lower: none', () => {
    expect(levelUpOnNext(300, 350, null)).toEqual({ from: 300, to: 350 }); // the higher Rec as it opened
    expect(levelUpOnNext(350, 400, null)).toEqual({ from: 350, to: 400 }); // to the top
    expect(levelUpOnNext(300, 300, null)).toBeNull(); // tapped back to Previous
    expect(levelUpOnNext(350, 300, null)).toBeNull(); // a lower Rec
    expect(levelUpOnNext(null, 350, null)).toBeNull(); // a first-timer
    expect(levelUpOnNext(300, null, null)).toBeNull();
    // Once per level reached in the sheet: Back and Next again on 3.5 does not replay it; going on to 4.0 does.
    expect(levelUpOnNext(300, 350, 350)).toBeNull();
    expect(levelUpOnNext(300, 400, 350)).toEqual({ from: 300, to: 400 });
    // Opened on the higher Rec, tapped back to Previous, Next: none (it is only the level picked when Next is tapped that counts).
    const opened = signupStartLevel(null, 300, 350);
    expect(levelUpOnNext(300, opened, null)).not.toBeNull();
    expect(levelUpOnNext(300, 300, null)).toBeNull();
    // The count it plays reads on the five levels: 3.0 up to 3.5, landing on 3.5.
    expect(countSteps(300, 350).at(-1)).toBe('3.5');
    expect(countSteps(350, 400).at(-1)).toBe('4.0');
  });

  it('the preview stage: Vic higher, Rowan lower, Sage equal, Parker none; the sheet opens on 3.5, 3.0, 3.5, 3.5; no money or list change', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    const before = w.all('SELECT player_id, status, picked_level, approved_level FROM tournament_signups WHERE tournament_id = ? ORDER BY player_id', winter);
    const want: [string, number, number | undefined, number, boolean][] = [
      ['Vic', 300, 350, 350, true],
      ['Rowan', 350, 300, 300, false],
      ['Sage', 350, undefined, 350, false],
      ['Parker', 350, undefined, 350, false],
    ];
    for (const [name, prev, rec, opens, up] of want) {
      const t = await w.tour(name);
      expect(t.me, name).toBeNull();
      expect(t.lockedLevel, name).toBeUndefined();
      expect(t.previousLevel, name).toBe(prev);
      expect(t.recommendedLevel ?? undefined, name).toBe(rec);
      expect(t.levelCounts, name).toEqual(w.listCounts(winter));
      const start = signupStartLevel(null, t.previousLevel ?? null, t.recommendedLevel ?? null);
      expect(start, name).toBe(opens);
      expect(levelUpOnNext(t.previousLevel ?? null, start, null) !== null, name).toBe(up);
    }
    // Reading the sheet changes nothing: the same list, nobody signed up by it.
    expect(w.all('SELECT player_id, status, picked_level, approved_level FROM tournament_signups WHERE tournament_id = ? ORDER BY player_id', winter)).toEqual(before);
    // Vic signs up on the preselected 3.5: saved as his pick; his Rec stays.
    const vic = await playerPhone(w.c, 'Vic');
    const t = (await vic.call('GET', '/api/group')).data.tournament;
    const r = await vic.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 350, dates: [t.openDates[0]] });
    expect(r.status, r.text).toBe(200);
    expect(w.all('SELECT picked_level FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Vic)).toEqual([{ picked_level: 350 }]);
    expect(w.all('SELECT rec_level FROM players WHERE id = ?', w.byName.Vic)).toEqual([{ rec_level: 350 }]);
  });
});

describe('zip 127: the sign-up’s pickleballs', () => {
  it('players SIGNED UP per picked level (Zip 141; never the roster’s 0, 1, 3, 6, 0), counts only; PREVIOUS and RECOMMENDED as before', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    const vic = await w.tour('Vic');
    expect(vic.status).toBe('signup');
    expect(vic.levelCounts).toEqual(w.listCounts(winter));
    expect(vic.levelCounts).not.toEqual({ '250': 1, '300': 3, '350': 6 });
    expect(vic.previousLevel).toBe(300);
    expect(vic.recommendedLevel).toBe(350);
    // Counts only: no names or ids ride along.
    expect(JSON.stringify(vic.levelCounts)).not.toMatch(/[A-Za-z]/);
    // Parker: previous 3.5 (his newest column), no Rec.
    const parker = await w.tour('Parker');
    expect(parker.previousLevel).toBe(350);
    expect(parker.recommendedLevel).toBeUndefined();
    // On the list (Wren): no level step, no counts.
    const wren = await w.tour('Wren');
    expect(wren.me).not.toBeNull();
    expect(wren.levelCounts).toBeUndefined();
  });

  it('Zip 141: history never adds a ball: a changed latest level, a hidden tournament or a player put away who is not on the list changes nothing', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    const was = (await w.tour('Vic')).levelCounts;
    const newest = (w.all("SELECT id FROM tournaments WHERE status = 'ended' ORDER BY final_date DESC LIMIT 1") as { id: string }[])[0].id;
    w.sql('UPDATE tournament_results SET picked_level = 200, approved_level = NULL WHERE tournament_id = ? AND player_id = ?', newest, w.byName.Zoe);
    w.sql("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('h127', ?, NULL, ?, 'mark', '2026-12-01T00:00:00Z')", w.groupId, `tournament_hidden:${newest}`);
    w.sql('UPDATE players SET is_active = 0 WHERE id = ?', w.byName.Sage);
    expect((await w.tour('Vic')).levelCounts).toEqual(was);
    // A player on the list who is put away leaves the count (the list itself skips inactive players).
    const onList = (w.all("SELECT player_id FROM tournament_signups WHERE tournament_id = ? AND status = 'in' LIMIT 1", winter) as { player_id: string }[])[0].player_id;
    w.sql('UPDATE players SET is_active = 0 WHERE id = ?', onList);
    expect((await w.tour('Vic')).levelCounts).toEqual(w.listCounts(winter));
    expect((await w.tour('Vic')).levelCounts).not.toEqual(was);
  });

  it('a level from the old list (a sheet open from before) is saved snapped; anything else is refused', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    const vic = await playerPhone(w.c, 'Vic');
    const t = (await vic.call('GET', '/api/group')).data.tournament;
    expect((await vic.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 333, dates: [t.openDates[0]] })).status).toBe(400);
    const up = await vic.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 340, dates: [t.openDates[0]] });
    expect(up.status, up.text).toBe(200);
    expect(w.all('SELECT picked_level FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Vic)).toEqual([{ picked_level: 350 }]);
    // The organizer's pencil too.
    const set = await w.ctx.organizer.call('PUT', `/api/admin/tournament/${winter}/level`, { playerId: w.byName.Vic, level: 275 });
    expect(set.status, set.text).toBe(200);
    expect(w.all('SELECT approved_level FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Vic)).toEqual([{ approved_level: 300 }]);
    expect((await w.ctx.organizer.call('PUT', `/api/admin/tournament/${winter}/level`, { playerId: w.byName.Vic, level: 400 })).status).toBe(200);
  });

  it('a first pick on the old list (in the level history) comes back as its nearest when they sign up again', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    // Wren picked 3.2 before Zip 127 (the history keeps it), then backed out; signing up again keeps her first pick, snapped.
    w.sql("UPDATE tournament_level_history SET level = 320 WHERE tournament_id = ? AND player_id = ? AND set_by = 'player'", winter, w.byName.Wren);
    w.sql("UPDATE tournament_signups SET status = 'out' WHERE tournament_id = ? AND player_id = ?", winter, w.byName.Wren);
    const back = await w.tour('Wren');
    expect(back.lockedLevel).toBe(300);
    const wren = await playerPhone(w.c, 'Wren');
    const r = await wren.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 400, dates: [back.openDates[0]] });
    expect(r.status, r.text).toBe(200);
    expect(w.all('SELECT picked_level FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Wren)).toEqual([{ picked_level: 300 }]);
  });

  it('Rec saves 2.0 and 4.0 now; an old value from a page open before is saved snapped', async () => {
    const w = await previewWorld();
    await w.stage('zip127_five');
    for (const lv of [400, 200]) {
      const r = await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: w.byName.Parker, level: lv });
      expect(r.status, r.text).toBe(200);
      expect(r.data.rec).toBe(lv);
    }
    const old = await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: w.byName.Parker, level: 340 });
    expect(old.data.rec).toBe(350);
    expect((await w.ctx.organizer.call('POST', '/api/admin/rec', { playerId: w.byName.Parker, level: 333 })).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('zip 127: the one-time rewrite', () => {
  const snap = (name: string, picked: number | null, approved: number | null = null) => ({ resultId: `r-${name}`, name, tournament: 'The Cold Open', date: '2026-12-01', picked, approved });

  it('Alex’s list first, everyone else to the nearest; only what moves; Armen’s Rec goes to 3.5, not his list level', () => {
    // Live on Fri Dec 4 (read only, names and levels only): The Cold Open's ten.
    const live = [
      snap('Alec', 350), snap('Alex', 340, 350), snap('Armen', 300), snap('Brandon', 340), snap('Joe', 275),
      snap('Julian', 320, 320), snap('Mitchel', 350), snap('Nathan', 320), snap('Peter', 360, 350), snap('Ryan', 350),
    ];
    const plan = rewritePlan(live, [], [{ playerId: 'p-armen', name: 'Armen', rec: 340 }, { playerId: 'p-julian', name: 'Julian', rec: 350 }]);
    expect(plan.changes.map(changeLine)).toEqual(['Brandon, 3.4, 3.0', 'Joe, 2.7, 2.5', 'Julian, 3.2, 3.5', 'Nathan, 3.2, 3.0', '[Rec] Armen, 3.4, 3.5 (nearest)']);
    expect(missingNames(live.map((r) => r.name))).toEqual([]);
    // Someone not on the list snaps; a tie goes up.
    const other = rewritePlan([snap('Kai', 275), snap('Lee', 340), snap('Moe', 350)], [], []);
    expect(other.changes.map(changeLine)).toEqual(['Kai, 2.7, 3.0 (nearest)', 'Lee, 3.4, 3.5 (nearest)']);
    // Open sign-ups: the list, else nearest; the organizer's level too when set.
    const s = rewritePlan([], [
      { signupId: 's1', name: 'Julian', tournament: 'Winter Classic', picked: 320, approved: null },
      { signupId: 's2', name: 'Kai', tournament: 'Winter Classic', picked: 340, approved: 320 },
      { signupId: 's3', name: 'Lee', tournament: 'Winter Classic', picked: 350, approved: null },
    ], []);
    expect(s.changes.map(changeLine)).toEqual(['[sign-up Winter Classic] Julian, 3.2, 3.5', '[sign-up Winter Classic] Kai, 3.2, 3.0 (nearest)']);
    expect(s.sql[1]).toBe("UPDATE tournament_signups SET picked_level = 350, approved_level = 300 WHERE id = 's2' AND picked_level = 340 AND approved_level IS 320;");
    expect(ZIP127_LIST).toEqual({ Alex: 350, Alec: 350, Mitchel: 350, Peter: 350, Ryan: 350, Julian: 350, Brandon: 300, Nathan: 300, Armen: 300, Joe: 250 });
  });

  it('on a database: only each player’s LATEST level, older columns untouched, open sign-ups and Recs; a second run changes nothing', async () => {
    const w = await previewWorld();
    await w.stage('zip126_signup');
    // Before: the 126 world (the old scale everywhere), Winter Classic open, Recs set by the stage (five levels after 0033).
    w.sql('UPDATE players SET rec_level = NULL');
    const read = () => ({
      snapshot: w.all(SNAPSHOT_SQL(w.groupId)),
      signups: w.all(SIGNUPS_SQL(w.groupId)),
      recs: w.all(RECS_SQL(w.groupId)),
    });
    const everything = () => w.all('SELECT r.tournament_id, r.player_id, r.picked_level, r.approved_level, r.wins, r.losses, r.points, r.finish, r.medal FROM tournament_results r ORDER BY r.id');
    const before = everything();
    const money = () => w.all('SELECT * FROM tournament_tickets ORDER BY id').concat(w.all('SELECT * FROM credit_ledger ORDER BY id'));
    const moneyBefore = money();
    const r1 = read();
    const plan = rewritePlan(r1.snapshot as never, r1.signups as never, r1.recs as never);
    expect(plan.changes.length).toBeGreaterThan(0);
    // Alex is on the list (3.4 -> 3.5); the fake names are not: each to their nearest.
    expect(plan.changes.find((c) => c.kind === 'snapshot' && c.name === 'Alex')).toMatchObject({ old: 340, new: 350, listed: true });
    expect(plan.changes.find((c) => c.kind === 'snapshot' && c.name === 'Zoe')).toMatchObject({ old: 275, new: 300, listed: false });
    for (const q of plan.sql) w.sql(q);
    // Only the latest result row of each player moved, and only its level.
    const after = everything() as Record<string, unknown>[];
    const latestIds = new Set((r1.snapshot as { resultId: string }[]).map((x) => x.resultId));
    const ids = w.all('SELECT id FROM tournament_results ORDER BY id') as { id: string }[];
    (before as Record<string, unknown>[]).forEach((b, i) => {
      const a = after[i];
      const { approved_level: _a, ...restA } = a;
      const { approved_level: _b, ...restB } = b;
      expect(restA).toEqual(restB);
      if (!latestIds.has(ids[i].id)) expect(a.approved_level).toBe(b.approved_level);
    });
    expect(money()).toEqual(moneyBefore);
    // Every latest level is on the five now; History > Skills' newest cells read them; open sign-ups too.
    const sv = await w.skills();
    for (const p of sv.players) expect(isLevel(p.levels.at(-1)!.level), p.name).toBe(true);
    expect(levelsTable(sv, 'name').rows.every((r) => isLevel(r.current))).toBe(true);
    for (const s of w.all(SIGNUPS_SQL(w.groupId)) as { picked: number; approved: number | null }[]) {
      expect(isLevel(s.picked)).toBe(true);
      if (s.approved !== null) expect(isLevel(s.approved)).toBe(true);
    }
    // Idempotent: a second look finds nothing.
    const r2 = read();
    expect(rewritePlan(r2.snapshot as never, r2.signups as never, r2.recs as never).changes).toEqual([]);
  });

  it('review: a listed player who backs out and signs up again keeps Alex’s level (the first pick in the level history moves too)', async () => {
    const w = await previewWorld();
    const winter = await w.stage('zip127_signup');
    // Wren is on Winter Classic's list; before Zip 127 she picked 3.4 (the history keeps it); Alex's list says 3.0 for her.
    w.sql("UPDATE tournament_level_history SET level = 340 WHERE tournament_id = ? AND player_id = ? AND set_by = 'player'", winter, w.byName.Wren);
    w.sql('UPDATE tournament_signups SET picked_level = 340 WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Wren);
    const list = { Wren: 300 };
    const plan = rewritePlan([], w.all(SIGNUPS_SQL(w.groupId)) as never, [], list);
    expect(plan.changes.filter((c) => c.name === 'Wren').map(changeLine)).toEqual(['[sign-up Winter Classic] Wren, 3.4, 3.0']);
    for (const q of plan.sql) w.sql(q);
    expect(rewritePlan([], w.all(SIGNUPS_SQL(w.groupId)) as never, [], list).changes).toEqual([]);
    // She backs out and signs up again: the level step is skipped on 3.0 and the list says 3.0 (not 3.5, her old 3.4 snapped).
    w.sql("UPDATE tournament_signups SET status = 'out' WHERE tournament_id = ? AND player_id = ?", winter, w.byName.Wren);
    const back = await w.tour('Wren');
    expect(back.lockedLevel).toBe(300);
    const wren = await playerPhone(w.c, 'Wren');
    const r = await wren.call('POST', '/api/tournament/signup', { tournamentId: winter, level: 400, dates: [back.openDates[0]] });
    expect(r.status, r.text).toBe(200);
    expect(w.all('SELECT picked_level FROM tournament_signups WHERE tournament_id = ? AND player_id = ?', winter, w.byName.Wren)).toEqual([{ picked_level: 300 }]);
    // Someone not listed with an old first pick: it moves to its own nearest (what a re-sign-up already snaps to), nothing else.
    w.sql("UPDATE tournament_level_history SET level = 275 WHERE tournament_id = ? AND player_id = ? AND set_by = 'player'", winter, w.byName.Quinn);
    const p2 = rewritePlan([], w.all(SIGNUPS_SQL(w.groupId)) as never, [], list);
    expect(p2.changes.map(changeLine)).toEqual(['[sign-up Winter Classic, first pick] Quinn, 2.7, 3.0 (nearest)']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('zip 127: team balancing with five levels', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i).padStart(2, '0')}`);
  it('Americano: the fair seats still beat the plain seats on every five-level field; same players, same night', () => {
    const fields = [
      [350, 350, 300, 300, 250, 350, 350, 300, 350, 350],
      [400, 350, 350, 300, 300, 250, 250, 200],
      [400, 400, 400, 400, 250, 250, 250, 250],
      [350, 300, 300, 300, 300, 300, 300],
      [400, 350, 300, 250, 200, 300],
    ];
    for (const lv of fields) {
      const who = ids(lv.length);
      const levels = new Map(who.map((id, i) => [id, lv[i]]));
      for (const courts of lv.length >= 8 ? [1, 2] : [1]) {
        const plain = teamGaps(americanoNight(who, courts, 150, 't1').games, levels);
        const fair = teamGaps(americanoNight(who, courts, 150, 't1', levels).games, levels);
        expect(fair.max, `${lv.join(',')} ${courts}c`).toBeLessThanOrEqual(plain.max);
        expect(fair.total, `${lv.join(',')} ${courts}c`).toBeLessThanOrEqual(plain.total);
        expect(JSON.stringify(americanoNight(who, courts, 150, 't1', levels))).toBe(JSON.stringify(americanoNight(who, courts, 150, 't1', levels)));
      }
    }
    // The strongest and weakest groups: at or above the 2nd highest level, only while no more than half the field (December: six at 3.5 of ten,
    // so no 'strongest' penalty; the four at 3.0 and 2.5 are the weakest).
    const dec = [350, 350, 300, 300, 250, 350, 350, 300, 350, 350];
    expect(endsOf(dec).strong.some(Boolean)).toBe(false);
    expect(endsOf(dec).weak.filter(Boolean).length).toBe(4);
  });

  it('Locked doubles: the draft pairs the strongest with the weakest, so the team totals stay close', () => {
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lv = [400, 350, 350, 300, 300, 250, 250, 200];
    const players: DraftPlayer[] = ids(8).map((id, i) => ({ id, name: id, level: lv[i] }));
    const totals = draftTeams(players, rnd).map((p) => p[0].level + p[1].level);
    expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(50);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Alex's speed rule: the counts ride the tournament row the player's screen already reads (no new trip, no new statement).
// ---------------------------------------------------------------------------------------------------------------------
const AT = Date.parse('2026-11-18T18:30:00.000Z');
describe('zip 127: the player’s screen makes no new trip or statement', () => {
  it('GET /api/group and the 5 second check, as Vic with the sign-up open', async () => {
    const { sql } = await buildSmallPreview(AT, { calm: true, zip55: true, zip60: true });
    const raw = createNodeD1(':memory:');
    raw.raw.exec(sql);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    const env: any = { DB: countingDb(raw, c), PREVIEW_CALM: 'on' };
    const call = async (method: string, path: string, cookie = '', body?: unknown, headers: Record<string, string> = {}) => {
      const h = new Headers(headers);
      if (cookie) h.set('Cookie', cookie);
      if (body !== undefined) h.set('Content-Type', 'application/json');
      h.set('Origin', 'https://preview.example');
      c.trips = 0;
      c.statements = 0;
      const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, AT, () => {});
      return { status: res.status, text: await res.text(), trips: c.trips, statements: c.statements, cookie: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
    };
    const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookie;
    // zip126_signup: the same world on main and here (main has no 127 stage), so the numbers compare.
    expect((await call('POST', '/api/admin/tournament-test', admin, { stage: 'zip126_signup' })).status).toBe(200);
    const key = (raw.raw.prepare('SELECT group_key AS k FROM groups LIMIT 1').get() as { k: string }).k;
    const vicId = (raw.raw.prepare("SELECT id FROM players WHERE display_name = 'Vic'").get() as { id: string }).id;
    const me = await call('POST', '/api/me', '', { playerId: vicId }, { 'X-Group-Key': key });
    expect(me.status, me.text).toBe(200);
    await call('GET', '/api/group', me.cookie, undefined, { 'X-Group-Key': key });
    const page = await call('GET', '/api/group', me.cookie, undefined, { 'X-Group-Key': key });
    expect(page.status, page.text).toBe(200);
    expect(Object.keys(JSON.parse(page.text).tournament.levelCounts).length).toBeGreaterThan(0);
    const check = await call('GET', '/api/group/version', me.cookie, undefined, { 'X-Group-Key': key });
    expect({ page: [page.trips, page.statements], check: [check.trips, check.statements] }).toEqual(PLAYER_LOAD);
  });
});
/** Measured on main before Zip 127 (b1a53f9, the same preview world and stage zip126_signup, as Vic): 9 trips and 44 statements, the check 4 and 26. */
// Zip 143: the group, switch rows and name share one trip and the Money change note rides the shared read (page 9 -> 6, check 4 -> 2).
// Zip 144: the page 6 -> 5 trips (the weekly upkeep read rides the stamp trip), the same 44 statements.
// Zip 183: 44 and 26 before; the Pickup tourney switch is on in the preview (its one read rides the same trip; off: none).
const PLAYER_LOAD = { page: [5, 45], check: [2, 27] };
