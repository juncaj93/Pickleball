import { describe, expect, it, vi } from 'vitest';
import { PIN, setupGroup } from './harness';
import { comparePlayers, sortPlayers, type ListSortInput } from '../shared/playersList';
import { levelsTable, type SkillsView } from '../shared/skills';

// Zip 152 (🎾152.lists): the admin Players order and the History > Skills sort, on the pure functions the screens use.

const p = (name: string, over: Partial<ListSortInput> = {}): ListSortInput => ({ name, nextDay: null, nextMs: null, games: 0, chip: null, ...over });
const order = (xs: ListSortInput[]) => sortPlayers(xs, (x) => x).map((x) => x.name);

describe('Players order', () => {
  it('people in a game come first, the soonest game first', () => {
    expect(order([p('Zed'), p('Bo', { nextDay: '2026-12-15', games: 1 }), p('Al', { nextDay: '2026-12-12', games: 1 })])).toEqual(['Al', 'Bo', 'Zed']);
  });
  it('on one day, more upcoming games first, then money, then A to Z', () => {
    const day = '2026-12-15';
    expect(
      order([
        p('Cy', { nextDay: day, games: 1 }),
        p('Di', { nextDay: day, games: 2 }),
        p('Ed', { nextDay: day, games: 1, chip: { kind: 'credit', cents: 900 } }),
        p('Fay', { nextDay: day, games: 1, chip: { kind: 'held', cents: 100 } }),
        p('Gus', { nextDay: day, games: 1, chip: { kind: 'owes', cents: 500 } }),
        p('Hal', { nextDay: day, games: 1, chip: { kind: 'owes', cents: 1400 } }),
        p('Abe', { nextDay: day, games: 1 }),
      ]),
    ).toEqual(['Di', 'Hal', 'Gus', 'Fay', 'Ed', 'Abe', 'Cy']);
  });
  it('people with no game come after; money chips before none, then A to Z', () => {
    expect(
      order([
        p('Ann'),
        p('Bea', { chip: { kind: 'credit', cents: 300 } }),
        p('Cal', { chip: { kind: 'owes', cents: 100 } }),
        p('Dee', { chip: { kind: 'credit', cents: 1900 } }),
        p('Eli', { nextDay: '2026-12-19', games: 1 }),
      ]),
    ).toEqual(['Eli', 'Cal', 'Dee', 'Bea', 'Ann']);
  });
  it('is stable and does not change the input', () => {
    const xs = [p('B'), p('A')];
    order(xs);
    expect(xs.map((x) => x.name)).toEqual(['B', 'A']);
    expect(comparePlayers(p('A'), p('A'))).toBe(0);
  });
});

const view = (): SkillsView => ({
  today: '2026-12-11',
  tournaments: [{ id: 't1', name: 'One', date: '2026-10-01' }, { id: 't2', name: 'Two', date: '2026-11-01' }],
  players: [
    { id: 'a', name: 'Alec', levels: [{ tournamentId: 't1', date: '2026-10-01', level: 300 }, { tournamentId: 't2', date: '2026-11-01', level: 350 }] },
    { id: 'b', name: 'Bo', levels: [{ tournamentId: 't2', date: '2026-11-01', level: 350 }] },
    { id: 'c', name: 'Cy', levels: [{ tournamentId: 't1', date: '2026-10-01', level: 300 }, { tournamentId: 't2', date: '2026-11-01', level: 300 }] },
  ],
  upcoming: { id: 'u', name: 'Next', levels: [{ playerId: 'a', level: 400 }, { playerId: 'c', level: 250 }, { playerId: 'b', level: 350 }] },
});
const gp = (id: string) => ({ a: 5, b: 40, c: 12 })[id] ?? 0;

describe('Skills sort and NEXT', () => {
  it('GP sorts games played, high to low, then name', () => {
    expect(levelsTable(view(), 'gp', gp).rows.map((r) => r.name)).toEqual(['Bo', 'Cy', 'Alec']);
  });
  it('level column: level high to low, then most improved, then name (the default)', () => {
    expect(levelsTable(view(), 'level', gp).rows.map((r) => r.name)).toEqual(['Alec', 'Bo', 'Cy']);
  });
  it('CHG sorts most improved first; PLAYER sorts A to Z', () => {
    expect(levelsTable(view(), 'improved', gp).rows[0].name).toBe('Alec');
    expect(levelsTable(view(), 'name', gp).rows.map((r) => r.name)).toEqual(['Alec', 'Bo', 'Cy']);
  });
  it('rows carry GP and the NEXT level with its tone against the latest level', () => {
    const rows = levelsTable(view(), 'name', gp).rows;
    expect(rows.map((r) => [r.gp, r.next, r.nextTone])).toEqual([[5, 400, 'up'], [40, 350, 'same'], [12, 250, 'down']]);
  });
  it('nobody signed up: next is null; no tournament open: every next is null', () => {
    const v = view();
    v.upcoming = { id: 'u', name: 'Next', levels: [] };
    expect(levelsTable(v, 'name', gp).rows.every((r) => r.next === null)).toBe(true);
    v.upcoming = null;
    expect(levelsTable(v, 'name', gp).rows.every((r) => r.next === null)).toBe(true);
  });
});

// The server side: GET /api/admin/skills carries the open tournament and each signed-up player's level (the approved level, else the pick).
vi.setConfig({ testTimeout: 300_000 });
describe('Skills read: the upcoming tournament', () => {
  it('no tournament open: upcoming is null; open: its id, name and the signed-up levels', async () => {
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of ['Alex', 'Vic', 'Wren', 'Kai']) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    const ids: Record<string, string> = {};
    for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) ids[p.name] = p.id;
    ctx.app.now = Date.parse('2026-12-02T15:00:00.000Z');
    expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: PIN })).status).toBe(200);
    expect((await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip79_skills' })).status).toBe(200);
    const none = await ctx.organizer.call('GET', '/api/admin/skills');
    expect(none.status, none.text).toBe(200);
    expect(none.data.upcoming).toBeNull();
    const st = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip126_signup' });
    expect(st.status, st.text).toBe(200);
    const raw = (ctx.app.db as any).raw;
    const t = raw.prepare("SELECT id, name FROM tournaments WHERE status IN ('signup','date_picked','tickets','rescheduled')").get() as { id: string; name: string };
    const put = (player: string, status: string, picked: number, approved: number | null) =>
      raw
        .prepare('INSERT OR REPLACE INTO tournament_signups (id, tournament_id, player_id, status, picked_level, approved_level, dates, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(`s-${player}`, t.id, ids[player], status, picked, approved, '[]', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    put('Vic', 'in', 350, null);
    put('Wren', 'in', 300, 350);
    put('Kai', 'out', 300, null);
    const got = await ctx.organizer.call('GET', '/api/admin/skills');
    expect(got.status, got.text).toBe(200);
    expect(got.data.upcoming.id).toBe(t.id);
    expect(got.data.upcoming.name).toBe(t.name);
    const lv = Object.fromEntries((got.data.upcoming.levels as { playerId: string; level: number }[]).map((l) => [l.playerId, l.level]));
    expect(lv[ids.Vic]).toBe(350);
    expect(lv[ids.Wren]).toBe(350);
    expect(lv[ids.Kai]).toBeUndefined();
  });
});
