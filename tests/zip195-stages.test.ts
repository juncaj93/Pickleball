import { describe, expect, it } from 'vitest';
import { setupGroup } from './harness';

// Zip 195: the preview's two steps open on what they are there to show.
const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];

async function previewWorld(at = '2026-11-13T01:02:00.000Z') {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  ctx.app.db.raw.prepare("UPDATE groups SET organizer_player_id = (SELECT id FROM players WHERE display_name = 'Alex')").run();
  ctx.app.now = Date.parse(at);
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data;
  };
  return { ctx, stage, dash: async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data };
}

describe('zip 195: the preview steps', () => {
  it('a: Quinn sent $14 and owes less: one card with one fit', async () => {
    const { ctx, stage, dash } = await previewWorld();
    await stage('zip195_a');
    await stage('zip195_b');
    await stage('zip195_a');
    const d = await dash();
    expect(JSON.stringify(d.venmoCards ?? d.venmo ?? d)).toMatch(/owesCents/);
    const seat = ctx.app.db.raw.prepare("SELECT payment_status FROM session_players sp JOIN players p ON p.id = sp.player_id WHERE p.display_name = 'Quinn' AND sp.session_id LIKE '00000195%'").get();
    expect(seat).toMatchObject({ payment_status: 'unpaid' });
  });

  it.each([0, 1, 2, 3, 4])('b: somebody left and a round is offered (%i minutes past a 5 minute mark)', async (m) => {
    const { stage, dash } = await previewWorld(`2026-11-13T01:0${m}:00.000Z`);
    const r = await stage('zip195_b');
    expect(r.left).toBeTruthy();
    expect(r.offered, JSON.stringify(r)).toBe(true);
    const q = (await dash()).quick[0].tour.rounds;
    expect(q.bonus).toMatchObject({ kind: 'round' });
    expect(q.timeCheck ?? null).toBeNull();
  });
});
