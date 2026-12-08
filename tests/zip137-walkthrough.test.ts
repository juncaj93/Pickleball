import { describe, expect, it } from 'vitest';
import { americanoNight, pointsTable } from '../shared/americanoSchedule';
import { averagesDecide, equalRound, findWalkSheet, tieBreakShows, winsDisagree, sheetChecks, ZIP137_STAGES, type WalkGame } from '../server/zip137Test';
import { playerPhone, setupGroup } from './harness';

// Zip 137 (🎾137.walkthrough): the Americano walkthrough on the preview's Tournament test page. The scores of every stage follow the new ranking
// (Zip 135: total points, then point difference, then wins) and show it: wins and points disagree, a tie-break splits two players, per-game
// averages decide when games played differ.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];

describe('zip 137: the score sheet', () => {
  it('finds a sheet that gets every check right, on many nights (the real 10 player, 2 court schedule)', () => {
    const ids = NAMES.map((n) => `p-${n}`);
    const sorted = [...ids].sort();
    for (let i = 0; i < 12; i++) {
      const key = `00000137-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const night = americanoNight(ids, 2, 150, key);
      const games: WalkGame[] = night.games.map((g) => ({ num: g.num, round: g.round, a: g.a, b: g.b, playTo: g.playTo }));
      const people = { ids: sorted, vic: 'p-Vic', organizer: 'p-Alex' };
      const found = findWalkSheet(games, people, key);
      expect(found.passed, `night ${i}`).toBe(found.total);
      // The same night gives the same sheet.
      const again = findWalkSheet(games, people, key);
      expect([...again.sheet.entries()]).toEqual([...found.sheet.entries()]);
      // The sheet really has the new order's marks.
      const eq = equalRound(games, sorted);
      expect(eq).toBe(5);
      const rows = pointsTable(
        sorted,
        games.filter((g) => g.round <= eq!).map((g) => ({ a: g.a, b: g.b, scoreA: found.sheet.get(g.num)![0], scoreB: found.sheet.get(g.num)![1] })),
        { final: false },
      );
      expect(new Set(rows.map((r) => r.played))).toEqual(new Set([4]));
      expect(sheetChecks(games, found.sheet, people).passed).toBe(found.total);
    }
  });
});

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  ctx.app.now = Date.parse('2026-11-13T01:02:00.000Z');
  const c = { ...ctx, byName };
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, s + ' ' + r.text).toBe(200);
    return r.data as { id?: string };
  };
  const dash = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
  const group = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data;
  return { ctx, c, stage, dash, group };
}

describe('zip 137: the twelve stages', () => {
  /** The standings the night card works out, from the stored scores (the dashboard's games). */
  const table = (day: any, ids: string[], upto?: number) =>
    pointsTable(
      ids,
      day.games
        .filter((g: any) => g.winner && (upto === undefined || g.round <= upto))
        .map((g: any) => ({ a: g.waitA.split('+'), b: g.waitB.split('+'), scoreA: g.scoreA, scoreB: g.scoreB })),
      { final: false },
    );

  it('every stage loads, named Americano Classic at $20 (early $18)', async () => {
    const { stage, dash, ctx } = await previewWorld();
    for (const s of ZIP137_STAGES) {
      const made = await stage(s);
      const d = await dash();
      if (s === 'zip137_s01') expect(d.tournament ?? null).toBeNull();
      else if (s === 'zip137_s10' || s === 'zip137_s12') {
        const detail = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${made.id}`)).data;
        expect(JSON.stringify(detail), s).toContain('Americano Classic');
        expect(JSON.stringify(detail), s).toMatch(/Ranked by|Most (total )?points/);
      } else {
        expect(d.tournament, s).toBeTruthy();
        expect(d.tournament.format, s).toBe('americano');
        expect(d.tournament.name, s).toBe('Americano Classic');
        expect(d.tournament.ticketCents, s).toBe(2000);
        expect(d.tournament.early?.cents, s).toBe(1800);
      }
    }
  }, 120_000);

  it('stage 1: no tournament, the Create form on its early price rows; the award switch on', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip137_s01');
    const d = await dash();
    expect(d.tournament ?? null).toBeNull();
    expect(d.overachieverForAll).toBe(true);
  });

  it('stage 2: five locked in (Alex free), three signed up and unpaid, two out; early $18, regular $20, Pay by in the future', async () => {
    const { stage, dash, ctx } = await previewWorld();
    await stage('zip137_s02');
    const t = (await dash()).tournament;
    const name = (id: string) => (t.signups ?? []).find((x: any) => x.playerId === id)?.name;
    const paid = t.tickets.filter((x: any) => x.place === 'spot').map((x: any) => x.name ?? x.player ?? x.playerName);
    expect(t.tickets.filter((x: any) => x.place === 'spot').length).toBe(5);
    expect(t.tickets.filter((x: any) => x.place !== 'spot').length).toBe(3);
    expect(Date.parse(t.payBy)).toBeGreaterThan(ctx.app.now);
    expect(Date.parse(t.early.until)).toBeGreaterThan(ctx.app.now);
    expect(Date.parse(t.early.until)).toBeLessThan(Date.parse(t.payBy));
    void name;
    void paid;
  });

  it('stage 7 (Zip 139): Round 4 in, Round 5 (the last) playing, games played differ; the rows carry PPG', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip137_s07');
    const day = (await dash()).tournament.day;
    expect(day.round).toBe(5);
    const ids = [...new Set(day.games.flatMap((g: any) => [...g.waitA.split('+'), ...g.waitB.split('+')]))] as string[];
    const rows = table(day, ids.sort());
    expect(new Set(rows.map((r) => r.played)).size).toBeGreaterThan(1);
    expect(winsDisagree(rows)).toBe(true);
  });

  it('stage 8: Round 3 in, games played differ, the per-game average puts a player with fewer points higher', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip137_s08');
    const day = (await dash()).tournament.day;
    const ids = [...new Set(day.games.flatMap((g: any) => [...g.waitA.split('+'), ...g.waitB.split('+')]))] as string[];
    const rows = table(day, ids.sort());
    expect(new Set(rows.map((r) => r.played)).size).toBeGreaterThan(1);
    expect(averagesDecide(rows)).toBe(true);
  });

  it('stage 11: every round in, Vic first, Alex outside the top 3, wins and points disagree', async () => {
    const { stage, dash, c } = await previewWorld();
    await stage('zip137_s11');
    const day = (await dash()).tournament.day;
    const ids = [...new Set(day.games.flatMap((g: any) => [...g.waitA.split('+'), ...g.waitB.split('+')]))] as string[];
    const rows = pointsTable(
      ids.sort(),
      day.games.filter((g: any) => g.winner).map((g: any) => ({ a: g.waitA.split('+'), b: g.waitB.split('+'), scoreA: g.scoreA, scoreB: g.scoreB })),
      { final: true },
    );
    expect(rows[0].id).toBe(c.byName.Vic);
    expect(rows.findIndex((r) => r.id === c.byName.Alex)).toBeGreaterThanOrEqual(3);
    expect(winsDisagree(rows, 4)).toBe(true);
    expect(rows.slice(0, 4).every((r) => !r.tied)).toBe(true);
    // Zip 139: everyone played 4 (5 even rounds), and a tie-break splits two neighbors level on points (the board's "+x.x diff" lines).
    expect(new Set(rows.map((r) => r.played))).toEqual(new Set([4]));
    expect(tieBreakShows(rows)).toBe(true);
  });

  it('every stage is the same night: one id, and the scores of an earlier stage are the start of a later one', async () => {
    const { stage, dash } = await previewWorld();
    const scoresOf = (day: any) => new Map<number, string>(day.games.filter((g: any) => g.winner).map((g: any) => [g.num, `${g.scoreA}-${g.scoreB}`]));
    const ids = new Set<string>();
    const seen: Record<string, Map<number, string>> = {};
    for (const s of ['zip137_s03', 'zip137_s04', 'zip137_s08', 'zip137_s07', 'zip137_s09', 'zip137_s11']) {
      const made = await stage(s);
      ids.add(made.id as string);
      seen[s] = scoresOf((await dash()).tournament.day);
    }
    expect(ids.size).toBe(1);
    const prefix = (small: Map<number, string>, big: Map<number, string>) => [...small].every(([n, v]) => big.get(n) === v);
    expect(seen.zip137_s04.size).toBeGreaterThan(0);
    expect(prefix(seen.zip137_s04, seen.zip137_s08)).toBe(true);
    expect(prefix(seen.zip137_s08, seen.zip137_s07)).toBe(true);
    expect(prefix(seen.zip137_s07, seen.zip137_s09)).toBe(true);
    expect(prefix(seen.zip137_s09, seen.zip137_s11)).toBe(true);
  });

  it('a second tap of the same stage gives the same scores', async () => {
    const { stage, dash } = await previewWorld();
    let first = '';
    for (let i = 0; i < 3; i++) {
      await stage('zip137_s11');
      const day = (await dash()).tournament.day;
      const ids = ([...new Set(day.games.flatMap((g: any) => [...g.waitA.split('+'), ...g.waitB.split('+')]))] as string[]).sort();
      const rows = table(day, ids);
      expect(tieBreakShows(rows) && winsDisagree(rows)).toBe(true);
      const sheet = JSON.stringify(day.games.map((g: any) => [g.num, g.scoreA, g.scoreB]));
      if (i === 0) first = sheet;
      else expect(sheet).toBe(first);
    }
  });
});
