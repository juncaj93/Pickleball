import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';

// Zip 119 (🎾119.late arrivals): the preview's "119: late arrivals" stages open as the pictures draw them, with the preview's fixed names only.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  // Thursday Nov 12, 8:02 PM Eastern.
  ctx.app.now = Date.parse('2026-11-13T01:02:00.000Z');
  const c = { ...ctx, byName };
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data.id as string;
  };
  const dash = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
  const group = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data;
  return { ctx, c, stage, dash, group };
}

const onCourt = (v: any, num: number | null) => (num == null ? null : v.games.find((g: any) => g.num === num));
const names = (g: any) => [g?.a?.name, g?.b?.name].sort();

describe('zip 119: the preview stages', () => {
  it('zip119_four_late: Court 1 waits for Third Shot Gang, Court 2 plays; Parker and Vic see their cards', async () => {
    const { stage, dash, group } = await previewWorld();
    await stage('zip119_four_late');
    const d = (await dash()).tournament.day;
    expect(d.late.now.map((x: any) => x.players)).toEqual([['Parker', 'Quinn']]);
    expect(d.late.now[0].nudge).toBeUndefined();
    const c1 = d.courtsNow.find((x: any) => x.court === 1);
    const c2 = d.courtsNow.find((x: any) => x.court === 2);
    expect(c1.num).toBeNull();
    expect(names(onCourt(d, c1.waiting))).toEqual(['Net Ninjas', 'Third Shot Gang']);
    expect(names(onCourt(d, c2.num))).toEqual(['Dill With It', 'Kitchen Crew']);
    const parker = (await group('Parker')).tournament.day.lateCard;
    expect(parker).toMatchObject({ me: true, title: 'Your game waits for you' });
    const vic = (await group('Vic')).tournament.day.lateCard;
    expect(vic).toMatchObject({ me: false, title: 'Waiting on Third Shot Gang' });
    // The same answer on a refresh.
    expect((await dash()).tournament.day.courtsNow).toEqual(d.courtsNow);
  });

  it('zip119_players is the same night', async () => {
    const { stage, group } = await previewWorld();
    await stage('zip119_players');
    expect((await group('Quinn')).tournament.day.lateCard.title).toBe('Your game waits for you');
    expect((await group('Wren')).tournament.day.lateCard.title).toBe('Waiting on Third Shot Gang');
  });

  it('zip119_five: Third Shot Gang late, both courts play, nobody waits', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip119_five');
    const d = (await dash()).tournament.day;
    expect(d.late.now.map((x: any) => x.players)).toEqual([['Parker', 'Quinn']]);
    for (const c of d.courtsNow) {
      expect(c.num).not.toBeNull();
      expect(names(onCourt(d, c.num))).not.toContain('Third Shot Gang');
    }
  });

  it('zip119_nudge: "Still waiting. 15 min." on the organizer card only', async () => {
    const { stage, dash, group } = await previewWorld();
    await stage('zip119_nudge');
    const d = (await dash()).tournament.day;
    expect(d.late.now[0].nudge).toBe('Still waiting. 15 min.');
    expect(JSON.stringify((await group('Parker')).tournament)).not.toContain('Still waiting');
  });

  it('zip119_am_late: one player late, the courts play on without him', async () => {
    const { stage, dash, group } = await previewWorld();
    await stage('zip119_am_late');
    const r = (await dash()).tournament.rounds;
    expect(r.late.now.length).toBe(1);
    const late = r.late.now[0].players[0];
    for (const c of r.courtsNow) {
      const g = onCourt(r, c.num);
      if (g) expect(JSON.stringify(g)).not.toContain(late);
    }
    expect((await group(late)).tournament.day.lateCard.me).toBe(true);
  });

  it('zip119_maybe: Third Shot Gang tagged, sits Round 1; the chips are on', async () => {
    const { stage, dash } = await previewWorld();
    await stage('zip119_maybe');
    const d = (await dash()).tournament.day;
    expect(d.maybe.can).toBe(true);
    expect(d.maybe.tagged.map((x: any) => x.words)).toEqual(['sits first']);
    const r1 = d.games.filter((g: any) => g.stage === 'pool' && g.round === 1);
    expect(r1.flatMap(names)).not.toContain('Third Shot Gang');
  });
});
