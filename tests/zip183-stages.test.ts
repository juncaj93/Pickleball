// Zip 183 (🎾183.quick tourney): the eight preview steps (server/zip183Test.ts) work at any time of day, on the real server code.
import { describe, expect, it } from 'vitest';
import { PIN, playerPhone, setupGroup } from './harness';
import { ZIP183_STAGES } from '../server/zip183Test';

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
describe.each([
  ['an evening', '2026-12-23T01:52:00.000Z'],
  ['just after midnight', '2026-12-23T05:20:00.000Z'],
  ['a morning', '2026-12-23T14:07:00.000Z'],
])('the preview steps, %s', (_, iso) => {
  it('every step lands on its moment', async () => {
    const g = await setupGroup();
    await g.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    g.app.env.PREVIEW_CALM = 'on';
    for (const n of NAMES) await g.organizer.call('POST', '/api/admin/players', { name: n });
    g.app.now = Date.parse(iso);
    await g.organizer.call('POST', '/api/admin/login', { pin: PIN });
    const byName: Record<string, string> = {};
    const first = await g.organizer.call('GET', '/api/admin/dashboard');
    for (const p of first.data.players) byName[p.name] = p.id;
    const vic = await playerPhone({ ...g, byName }, 'Vic');
    for (const stage of ZIP183_STAGES) {
      const r = await g.organizer.call('POST', '/api/admin/tournament-test', { stage });
      expect(r.status, `${stage}: ${r.text}`).toBe(200);
      const d = (await g.organizer.call('GET', '/api/admin/dashboard')).data;
      const q = d.quick?.[0];
      const v = (await vic.call('GET', '/api/group')).data.quickTourney;
      const scored = (q?.tour.rounds ?? q?.tour.day)?.games.filter((x: any) => x.scoreA !== null).length;
      if (stage === 'zip183_s1' || stage === 'zip183_s2') expect([stage, d.sessions.find((s: any) => s.id === r.data.game).confirmedCount, q, v]).toEqual([stage, 8, undefined, undefined]);
      if (stage === 'zip183_s3' || stage === 'zip183_s3b') expect([q.pairing, v]).toEqual([true, undefined]);
      if (stage === 'zip183_s3') {
        const teams = q.tour.day.teams;
        expect(teams.map((t: any) => t.total).sort()).toEqual([600, 650, 650, 650]);
        expect(teams.flatMap((t: any) => t.players).filter((p: any) => p.name === 'Zoe' || p.name === 'Sam').map((p: any) => p.level)).toEqual([300, 300]);
      }
      if (stage === 'zip183_s4') expect([scored, v.day.started]).toEqual([0, true]);
      if (stage === 'zip183_s5') expect([scored, v.day.started]).toEqual([2, true]);
      if (stage === 'zip183_s6') expect([scored, v.day.standings.length > 0]).toEqual([4, true]);
      if (stage === 'zip183_s6b') expect([!!q.tour.end, v.day.waiting]).toEqual([true, true]);
      if (stage === 'zip183_s6c' || stage === 'zip183_s7') expect([stage, q, !!(v.reveal || v.results)]).toEqual([stage, undefined, true]);
      if (stage === 'zip183_s8') {
        expect([q, v]).toEqual([undefined, undefined]);
        expect((await g.organizer.call('GET', '/api/admin/tournament-history')).data.quick).toHaveLength(1);
      }
    }
    // Step 3c: a planned tournament's Draft teams. Its players get no ratings, totals or teams; the next step puts it away.
    expect((await g.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip183_s3c' })).status).toBe(200);
    const d = (await g.organizer.call('GET', '/api/admin/dashboard')).data;
    expect([d.quick, d.tournament.day.phase, d.tournament.day.teams.map((t: any) => t.total).sort()]).toEqual([undefined, 'draft', [610, 625, 640, 640]]);
    const mine = (await vic.call('GET', '/api/group')).data;
    delete mine.tournament.me;
    expect(JSON.stringify(mine)).not.toMatch(/"(level|total|pickedLevel|picked_level|teams)":/);
    await g.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip183_s1' });
    expect((await g.organizer.call('GET', '/api/admin/dashboard')).data.tournament).toBeFalsy();
  });
});
