// Zip 177 (🎾177.lists-money): History > Activity for one player, the one-list Skills sort, and "per game" counting each tournament as 1 game.
import { describe, expect, it } from 'vitest';
import type { ActivityEntry, MonthlyMoney, MonthTournament } from '../shared/api';
import { activityText } from '../shared/activity';
import { type LevelRow, sortRows } from '../shared/skills';
import { monthRowOf, perGameDollars, projectedCard, runningTotalOf, soFarCard } from '../shared/totalsRefresh';
import { firstSession, playerPhone, setupGroup } from './harness';

type Rework = NonNullable<MonthlyMoney['rework']>;

const tour = (resultCents: number): MonthTournament => ({ id: 't', name: 'The Cold Open', date: '2026-12-01', ticketsCents: 0, paid: 0, courtCents: 9600, courts: 2, minutes: 150, prizeCents: 0, resultCents });
/** A month's answer: $30 membership, the games' court costs (a 2-court game is $96 and ONE game), what the players paid, and tournaments. */
function month(courts: number[], players: number, tours: MonthTournament[] = []): Rework {
  const court = courts.reduce((a, c) => a + c, 0);
  const projected = { courtCount: courts.length, addedCourts: 0, courtCostCents: court, membershipCents: 3000, totalCents: court + 3000, playersPayCents: players, yourCostCents: 0, yourCostCourtCents: 0, yourCostMembershipCents: 3000 };
  return { courtSessions: courts.length, courtCostCents: court, membershipCents: 3000, owedToVenueCents: court + 3000, collectedCents: players, yourCostCents: 0, yourCostCourtCents: 0, yourCostMembershipCents: 3000, projected, ...(tours.length ? { tournaments: tours } : {}) };
}

describe('Zip 177: per game counts a tournament as 1 game, with its result in the cost', () => {
  // A 1-court game ($48), a 2-court game ($96), players paid $140, and a tournament that cost $14: 3000 + 14400 - 14000 + 1400 = $48 over 3.
  const m = month([4800, 9600], 14000, [tour(-1400)]);

  it('the month card: $48 over 3 games = $16 (it was $17 over 2, the games only)', () => {
    const c = soFarCard(m);
    expect(c).toMatchObject({ games: 2, courtCents: 14400, netCents: 4800 });
    expect(perGameDollars(c)).toBe(16);
    expect(perGameDollars(projectedCard(m))).toBe(perGameDollars({ ...projectedCard(m), games: 2 }));
    expect(monthRowOf('2026-12', m)).toMatchObject({ games: 2, tournaments: 1, netCents: 4800, perCourt: 16 });
  });
  it('the running total: the same rule across months', () => {
    const t = runningTotalOf([soFarCard(month([4800], 2800)), soFarCard(m)]);
    // Month one: 3000 + 4800 - 2800 = 5000. With month two: 9800 over 3 games + 1 tournament.
    expect(t).toMatchObject({ games: 3, tournaments: 1, outOfPocketCents: 9800, perGame: 25 });
  });
  it('about $151 over 14 games reads $11', () => {
    const big = month(Array(13).fill(4800), 13 * 4800 + 3000 - 13700, [tour(-1400)]);
    expect(runningTotalOf([soFarCard(big)])).toMatchObject({ outOfPocketCents: 15100, perGame: 11 });
  });
  it('a month with only a tournament has a per game number; with nothing it has none', () => {
    expect(perGameDollars(soFarCard(month([], 0, [tour(-1400)])))).toBe(44);
    expect(perGameDollars(soFarCard(month([], 0)))).toBeNull();
  });
});

describe('Zip 177: Skills is one list, sorted by games played', () => {
  const row = (name: string, gp: number, current: number): LevelRow => ({ id: name, name, gp, next: null, nextTone: 'same', cells: [], current, change: 0, rec: null, recTone: 'none' });
  it('most first, A to Z on a tie, with or without a tournament', () => {
    const rows = [row('Vic', 3, 350), row('Ann', 9, 0), row('Bo', 3, 0), row('Cal', 12, 300)];
    expect(sortRows(rows, 'gp').map((r) => r.name)).toEqual(['Cal', 'Ann', 'Bo', 'Vic']);
    expect(sortRows(rows, 'level').map((r) => r.name)).toEqual(['Vic', 'Cal', 'Ann', 'Bo']);
  });
});

describe('Zip 177: History > Activity for one player', () => {
  const get = async (ctx: Awaited<ReturnType<typeof setupGroup>>, query: string): Promise<{ entries: ActivityEntry[]; more: boolean }> => (await ctx.organizer.call('GET', `/api/admin/activity${query}`)).data;

  it('their own taps plus things done for them, across all of History, and nobody else’s', async () => {
    const ctx = await setupGroup();
    const s = await firstSession(ctx);
    const blair = await playerPhone(ctx, 'Blair');
    await blair.call('POST', `/api/sessions/${s.id}/join`, {});
    ctx.app.advance(60_000);
    await (await playerPhone(ctx, 'Devon')).call('POST', `/api/sessions/${s.id}/join`, {});
    ctx.app.advance(60_000);
    await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: ctx.byName.Blair, paid: true });
    ctx.app.advance(60_000);
    await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/booked`, {});
    // Older than one page: 90 lines about someone else sit on top.
    const groupId = (ctx.app.db.raw.prepare('SELECT id FROM groups').get() as { id: string }).id;
    const add = ctx.app.db.raw.prepare("INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) VALUES (?, ?, NULL, 'organizer', 'player_updated', ?, ?)");
    for (let i = 0; i < 90; i++) add.run(`x${i}`, groupId, JSON.stringify({ name: 'Devon' }), new Date(ctx.app.now + 1000 + i).toISOString());

    const all = await get(ctx, '');
    expect(all.entries.some((e) => e.actorLabel === 'Blair')).toBe(false);
    const mine = await get(ctx, `?player=${ctx.byName.Blair}`);
    const words = mine.entries.map((e) => activityText(e, 'America/Detroit', 'Robin'));
    expect(words).toHaveLength(2);
    expect(words[0]).toMatch(/^Robin marked Blair paid for /);
    expect(words[1]).toMatch(/^Blair said I’m in for /);
    expect(mine.more).toBe(false);
    // Show older keeps the filter.
    const older = await get(ctx, `?player=${ctx.byName.Blair}&before=${encodeURIComponent(mine.entries[0].createdAt)}`);
    expect(older.entries.map((e) => e.id)).toEqual([mine.entries[1].id]);
    // A long filtered list pages.
    const devon = await get(ctx, `?player=${ctx.byName.Devon}`);
    expect(devon.entries).toHaveLength(80);
    expect(devon.more).toBe(true);
    // Team lines and a taken spot name the player too; a longer name that only contains it does not match.
    const at = (i: number) => new Date(ctx.app.now + 5000 + i).toISOString();
    add.run('t1', groupId, JSON.stringify({ players: 'Devon and Blair' }), at(1));
    add.run('t2', groupId, JSON.stringify({ paired: 'Casey and Devon; Alex and Blair' }), at(2));
    add.run('t3', groupId, JSON.stringify({ winnerPlayers: 'Blair + Devon' }), at(3));
    add.run('t4', groupId, JSON.stringify({ sub: 'Blair' }), at(4));
    add.run('t5', groupId, JSON.stringify({ players: 'Blairson and Devon' }), at(5));
    expect((await get(ctx, `?player=${ctx.byName.Blair}`)).entries.map((e) => e.id).slice(0, 4)).toEqual(['t4', 't3', 't2', 't1']);
    // An unknown id shows nothing.
    expect((await get(ctx, '?player=nope')).entries).toEqual([]);
  });
});
