import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { dateMoveWords } from '../shared/tournament';
import { monthCaps, skillsDates } from '../shared/skills';

// Zip 93 (🎾93.polish): the players' "scheduled" notice by day, the Skills dates, and the look rules the browser checks lean on
// (e2e/zip93.cjs measures the court tap areas, the banner buttons and the names in a real browser).

const DATE = '2026-11-12'; // Thu
const css = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

async function world() {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', { name: 'The Cold Open', dates: ['2026-11-10', DATE], ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'vote' });
  expect(created.status, created.text).toBe(200);
  const res = await (await playerPhone(base, 'Blair')).call('POST', '/api/tournament/signup', { tournamentId: created.data.id, level: 320, dates: [DATE], formatVote: 'locked' });
  expect(res.status, res.text).toBe(200);
  const fin = await base.organizer.call('PUT', `/api/admin/tournament/${created.data.id}/date`, { date: DATE });
  expect(fin.status, fin.text).toBe(200);
  return base;
}
const alertAt = async (ctx: Awaited<ReturnType<typeof world>>, iso: string) => {
  ctx.app.now = Date.parse(iso);
  return (await (await playerPhone(ctx, 'Blair')).call('GET', '/api/group')).data.tournament?.formatAlert ?? null;
};

describe('Zip 160: no "scheduled" or "tomorrow" notice; a moved date alerts until its day (Eastern)', () => {
  it('the words', () => {
    expect(dateMoveWords('The Cold Open', '2026-12-01')).toEqual({ title: 'The Cold Open moved to Tue Dec 1', sub: '' });
  });
  it('the first date: nothing two days out, the day before or on the day', async () => {
    const ctx = await world();
    expect(await alertAt(ctx, '2026-11-10T17:00:00.000Z')).toBeNull();
    expect(await alertAt(ctx, '2026-11-11T05:01:00.000Z')).toBeNull();
    expect(await alertAt(ctx, '2026-11-12T23:00:00.000Z')).toBeNull();
  });
  it('Reschedule to another date: "moved to" (one key), up to 11:59 PM the day before; none from midnight on the day', async () => {
    const ctx = await world();
    const id = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.id as string;
    ctx.app.now = Date.parse('2026-11-08T17:00:00.000Z');
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${id}/reschedule`, {})).status).toBe(200);
    expect(await alertAt(ctx, '2026-11-08T17:00:00.000Z')).toBeNull(); // back to picking: no date, no alert
    const fin = await ctx.organizer.call('PUT', `/api/admin/tournament/${id}/date`, { date: '2026-11-10' });
    expect(fin.status, fin.text).toBe(200);
    const a = await alertAt(ctx, '2026-11-08T18:00:00.000Z');
    expect(a).toMatchObject({ title: 'The Cold Open moved to Tue Nov 10', sub: '' });
    const late = await alertAt(ctx, '2026-11-10T04:59:00.000Z'); // Mon 11:59 PM
    expect(late.key).toBe(a.key); // closed with its X stays closed
    expect(await alertAt(ctx, '2026-11-10T05:00:30.000Z')).toBeNull(); // Tue 12:00 AM
  });
  it('only for players who knew the old date: someone who signs up after the Reschedule gets no "moved to"', async () => {
    const ctx = await world();
    const id = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.id as string;
    ctx.app.now = Date.parse('2026-11-08T17:00:00.000Z');
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${id}/reschedule`, {})).status).toBe(200);
    ctx.app.now = Date.parse('2026-11-08T17:05:00.000Z');
    const r = await (await playerPhone(ctx, 'Casey')).call('POST', '/api/tournament/signup', { tournamentId: id, level: 320, dates: ['2026-11-10'] });
    expect(r.status, r.text).toBe(200);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${id}/date`, { date: '2026-11-10' })).status).toBe(200);
    ctx.app.now = Date.parse('2026-11-08T18:00:00.000Z');
    expect((await (await playerPhone(ctx, 'Casey')).call('GET', '/api/group')).data.tournament.formatAlert).toBeUndefined();
    expect(await alertAt(ctx, '2026-11-08T18:00:00.000Z')).toMatchObject({ title: 'The Cold Open moved to Tue Nov 10' });
  });
  it('Reschedule and the SAME date again: nothing moved, no alert', async () => {
    const ctx = await world();
    const id = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.id as string;
    ctx.app.now = Date.parse('2026-11-08T17:00:00.000Z');
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${id}/reschedule`, {})).status).toBe(200);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${id}/date`, { date: DATE })).status).toBe(200);
    expect(await alertAt(ctx, '2026-11-08T18:00:00.000Z')).toBeNull();
  });
});

describe('Skills dates', () => {
  it('month only, in caps; the day too only for two in the same month', () => {
    expect(monthCaps('2026-08-03')).toBe('AUG');
    expect(monthCaps('2027-01-31')).toBe('JAN');
    const d = skillsDates(['2026-08-03', '2026-08-24', '2026-09-10', '2026-12-01']);
    expect(['2026-08-03', '2026-08-24', '2026-09-10', '2026-12-01'].map(d)).toEqual(['AUG 3', 'AUG 24', 'SEP', 'DEC']);
    expect(skillsDates(['2026-08-03'])('2026-08-03')).toBe('AUG');
    // The same date twice is one entry, not two.
    expect(skillsDates(['2026-08-03', '2026-08-03'])('2026-08-03')).toBe('AUG');
    // August of two different years: two months, the day stays off.
    expect(['2025-08-03', '2026-08-03'].map(skillsDates(['2025-08-03', '2026-08-03']))).toEqual(['AUG', 'AUG']);
  });
});

describe('the look rules', () => {
  it('the court picker: a tap area on every court in pick mode only (the players’ map has none)', () => {
    const s = css('src/gameday.css');
    expect(s).toMatch(/\.cm-pick button\.cm-cl::before \{\s*content: '';\s*position: absolute;/);
    expect(s).not.toMatch(/(^|\n)\.cm-cl::before/);
  });
  it('the Banner stays up buttons wrap instead of overlapping', () => {
    const s = css('src/pages/admin/tournament-end.css');
    expect(s).toMatch(/\.tm-awards-weeks \{\s*display: flex;\s*flex-wrap: wrap;/);
    expect(s).toMatch(/\.tm-awards-week \{\s*flex: 1 1 0;\s*min-width: max-content;/);
  });
  it('standings names: never overflow-wrap anywhere or break-word', () => {
    expect(css('src/pages/admin/standings-list.css')).not.toMatch(/overflow-wrap: anywhere/);
    expect(css('src/tournament/reveal.css')).toMatch(/\.tc-rv-name \{[^}]*overflow-wrap: normal;[^}]*text-overflow: ellipsis;/);
    expect(css('src/tournament/gameday-tour.css')).toMatch(/\.tc-gd-pname > b \{[^}]*overflow-wrap: normal;[^}]*text-overflow: ellipsis;/);
  });
  it('"adjusted by organizer": break-word, never anywhere', () => {
    expect(css('src/credit-player.css')).toMatch(/\.credit-adjusted,\s*\.pay-adjusted \{[^}]*overflow-wrap: break-word;/);
    expect(css('src/adjust-credit.css')).toMatch(/\.adj-entry \.adj-meta \{[^}]*overflow-wrap: break-word;/);
    for (const f of ['src/credit-admin.css', 'src/credit-history.css']) expect(css(f)).toMatch(/\.credit-history > li \{[^}]*overflow-wrap: break-word;/);
  });
  it('no court standby leftovers in the regular game screens', () => {
    for (const f of ['src/pages/PlayerHome.tsx', 'src/ui.tsx', 'src/pages/admin/CardR2.tsx', 'src/pages/admin/Sessions.tsx']) expect(css(f), f).not.toMatch(/standby|court_opened|venue-waitlist/i);
  });
});
