// Zip 169 (extra): a Sign up after the final date is picked always stores the final date, whatever the phone sent. Fake names only.
//  - A phone that sends the picked date, an old date, or no dates at all: the sign-up lands with the final date, so the admin card counts them.
//  - Someone who signed up BEFORE the date was picked and never tapped again keeps exactly what they had (they stay in "Didn't pick").
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { dueOf, ticketGroups } from '../shared/tournamentCard';

const DATE = '2026-11-12';
const BASE = { name: 'The Cold Open', dates: ['2026-11-05', DATE, '2026-11-19'], ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'americano' };

async function world() {
  const g = await setupGroup();
  await g.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  for (const [i, name] of ['Gale', 'Harper', 'Indy'].entries()) expect((await g.organizer.call('POST', '/api/admin/players', { name, phone: `(313) 555-05${i}0` })).status).toBe(200);
  expect((await g.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  const created = await g.organizer.call('POST', '/api/admin/tournament', BASE);
  expect(created.status, created.text).toBe(200);
  const tid = created.data.id as string;
  const ids = Object.fromEntries(((await g.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]).map((p) => [p.name, p.id]));
  const signUp = async (name: string, body: Record<string, unknown>) => (await playerPhone(g, name)).call('POST', '/api/tournament/signup', { tournamentId: tid, level: 300, ...body });
  const dates = (name: string) => JSON.parse((g.app.db.raw.prepare('SELECT dates FROM tournament_signups WHERE tournament_id = ? AND player_id = ?').get(tid, ids[name]) as { dates: string }).dates) as string[];
  return { g, tid, ids, signUp, dates };
}

describe('a sign-up after the date is picked stores the final date', () => {
  it('whatever the phone sent: the picked date, an old date, or nothing', async () => {
    const w = await world();
    expect((await w.signUp('Blair', { dates: ['2026-11-05'] })).status).toBe(200);
    const fin = await w.g.organizer.call('PUT', `/api/admin/tournament/${w.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: 150, courts: 2 });
    expect(fin.status, fin.text).toBe(200);
    // Sent the picked date, as the sheet does.
    expect((await w.signUp('Casey', { dates: [DATE] })).status).toBe(200);
    // Sent an old date (a sheet that was open before the pick).
    const stale = await w.signUp('Devon', { dates: ['2026-11-05', '2026-11-19'] });
    expect(stale.status, stale.text).toBe(200);
    // Sent no dates at all.
    const none = await w.signUp('Emery', {});
    expect(none.status, none.text).toBe(200);
    for (const n of ['Casey', 'Devon', 'Emery']) expect(w.dates(n), n).toEqual([DATE]);
    // Blair signed up before the pick and never tapped again: untouched.
    expect(w.dates('Blair')).toEqual(['2026-11-05']);
    // The admin card counts the three late ones (expected, unpaid) and keeps Blair under "Didn't pick".
    const t = (await w.g.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    const groups = ticketGroups(t);
    expect(groups.noTicket.map((s) => s.name).sort()).toEqual(['Casey', 'Devon', 'Emery']);
    expect(groups.noDate.map((s) => s.name)).toEqual(['Blair']);
    expect(dueOf(t).map((s) => s.name).sort()).toEqual(['Casey', 'Devon', 'Emery']);
  });

  it('a second tap of Sign up after the pick changes nothing and a backed-out player who comes back gets the date too', async () => {
    const w = await world();
    expect((await w.signUp('Casey', { dates: ['2026-11-05'] })).status).toBe(200);
    expect((await w.g.organizer.call('PUT', `/api/admin/tournament/${w.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: 150, courts: 2 })).status).toBe(200);
    expect((await (await playerPhone(w.g, 'Casey')).call('POST', '/api/tournament/back-out', { tournamentId: w.tid })).status).toBe(200);
    expect((await w.signUp('Casey', { dates: ['2026-11-05'] })).status).toBe(200);
    expect(w.dates('Casey')).toEqual([DATE]);
    expect((await w.signUp('Casey', { dates: [DATE] })).status).toBe(200);
    expect(w.dates('Casey')).toEqual([DATE]);
  });

  it('before a date is picked a sign-up still stores exactly what was sent, and a date that is not offered is still refused', async () => {
    const w = await world();
    expect((await w.signUp('Casey', { dates: ['2026-11-05', '2026-11-19'] })).status).toBe(200);
    expect(w.dates('Casey')).toEqual(['2026-11-05', '2026-11-19']);
    expect((await w.signUp('Devon', { dates: ['2026-11-06'] })).status).toBe(409);
    expect((await w.signUp('Emery', {})).status).toBe(400);
  });
});
