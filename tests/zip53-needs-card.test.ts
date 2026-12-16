import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';

// Zip 53: no Tuesday/Thursday preference anywhere. (Zip 164: the "needs people" card itself is gone, so its pick-a-game tests went too.)
// The clock is Monday Oct 26, 12 PM: Tuesday Oct 27 8 PM and Thursday Oct 29 7:30 PM are the first two games.

const EXTRA = ['Gale', 'Harper', 'Indy'];

async function world() {
  const ctx = await setupGroup();
  for (const name of EXTRA) ctx.byName[name] = (await ctx.organizer.call('POST', '/api/admin/players', { name })).data.id;
  const dash = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
  const upcoming = dash.sessions.filter((s: any) => Date.parse(s.startsAt) > ctx.app.now).sort((a: any, b: any) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const [tue, thu] = upcoming;
  expect(new Date(tue.startsAt).toISOString()).toBe('2026-10-28T00:00:00.000Z'); // Tue Oct 27, 8 PM EDT
  expect(new Date(thu.startsAt).toISOString()).toBe('2026-10-30T00:00:00.000Z'); // Thu Oct 29, 8 PM EDT
  return { ctx, tue, thu };
}

describe('the preference is gone from every answer and every write', () => {
  it('the organizer dashboard no longer lists usual days; the old sign-up route is gone; the stored column is untouched', async () => {
    const { ctx } = await world();
    await ctx.app.db.prepare("UPDATE players SET usual_days = '2,4' WHERE display_name = 'Gale'").run();
    const dash = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(JSON.stringify(dash)).not.toMatch(/usualDays|usual_days/);
    // An organizer save (an old screen even sends the field) changes nothing in the stored column.
    const gale = dash.players.find((p: any) => p.name === 'Gale');
    expect((await ctx.organizer.call('PUT', `/api/admin/players/${gale.id}`, { name: 'Gale', isRegular: true, isActive: true, usualDays: [4] })).status).toBe(200);
    const stored = await ctx.app.db.prepare("SELECT usual_days FROM players WHERE display_name = 'Gale'").first<{ usual_days: string }>();
    expect(stored?.usual_days).toBe('2,4');
    expect((await (await playerPhone(ctx, 'Gale')).call('PUT', '/api/me/days', { days: [2] })).status).toBe(404);
  });
});
