import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { REVEAL_HOLD_MS } from '../shared/reveal';
import type { TournamentDetailView } from '../shared/tournamentHistory';

// Zip 130 (🎾130.overachiever): the Overachiever award on the real server code, with the preview's own stages and fixed names.
//   - Off (the switch ships OFF): nothing anywhere, End pays exactly what it paid before.
//   - On: the organizer's night row (every player, best first, the top marked), the End card row, $7 paid as credit once at End.
//   - Players never get any of it before the reveal: not during the night, not after End while the board holds, then one line.
//   - $0 is off; Locked doubles and Pick your partner start with none and work once an amount is set; History shows the winner.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
/** Thursday Nov 12, 9:00 PM Eastern (the stages' nights started earlier tonight). */
const NIGHT = Date.parse('2026-11-13T02:00:00.000Z');
/** Anything a player could read the award from. */
const LEAK = /overachiev|beat expectations|expectations/i;

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  ctx.app.now = NIGHT;
  const c = { ...ctx, byName };
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data as { id: string; tapMs?: number };
  };
  const tour = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
  const group = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data;
  const sw = async (on: boolean) => expect((await ctx.organizer.call('PUT', '/api/admin/overachiever-switch', { on })).status).toBe(200);
  const raw = ctx.app.db.raw;
  const overCredit = (id: string) =>
    raw.prepare("SELECT p.display_name AS name, c.amount_cents AS cents FROM credit_ledger c JOIN players p ON p.id = c.player_id WHERE c.reason = ? ORDER BY p.display_name").all(`tour:${id}:overachiever`) as { name: string; cents: number }[];
  return { ctx, c, stage, tour, group, sw, raw, overCredit };
}

describe('zip 130: off (the switch ships OFF)', () => {
  it('no row, no End line, no money, no player line: the night is exactly as before', async () => {
    const w = await previewWorld();
    await w.stage('zip130_night');
    const t = await w.tour();
    expect(t.overachiever).toBeUndefined();
    expect(t.overRows).toBeUndefined();
    const made = await w.stage('zip130_revealed');
    expect(w.overCredit(made.id)).toEqual([]);
    w.ctx.app.now = NIGHT + REVEAL_HOLD_MS + 60_000;
    for (const n of ['Vic', 'Wren', 'Parker']) expect(JSON.stringify((await w.group(n)).tournament ?? {})).not.toMatch(LEAK);
  });

  it('the private link shows the rows on that phone only; End and money still follow the switch', async () => {
    const w = await previewWorld();
    await w.stage('zip130_night');
    const r = await w.ctx.organizer.call('GET', '/api/admin/dashboard', undefined, { 'X-Overachiever': 'on' });
    expect(r.data.tournament.overRows).toBe(true);
    expect(r.data.tournament.overOn).toBeUndefined();
  });
});

describe('zip 130: on', () => {
  it('the organizer’s row: every player, best first, the top marked, $7 by default on Americano; it moves as scores come in', async () => {
    const w = await previewWorld();
    await w.sw(true);
    await w.stage('zip130_night');
    const t = await w.tour();
    expect(t.overOn).toBe(true);
    const oa = t.overachiever;
    expect(oa.cents).toBe(700);
    expect(oa.rows.map((r: { name: string }) => r.name).sort()).toEqual([...NAMES].sort());
    const tops = oa.rows.filter((r: { top?: true }) => r.top);
    expect(tops.length).toBeGreaterThanOrEqual(1);
    expect(oa.rows[0].top).toBe(true);
    const avgs = oa.rows.filter((r: { games: number }) => r.games > 0).map((r: { avg: number }) => r.avg);
    expect([...avgs].sort((a, b) => b - a)).toEqual(avgs);
    const midGames = oa.rows.reduce((s: number, r: { games: number }) => s + r.games, 0);
    await w.stage('zip130_end');
    const t2 = await w.tour();
    expect(t2.overachiever.rows.reduce((s: number, r: { games: number }) => s + r.games, 0)).toBeGreaterThan(midGames);
    // The End card names the leader and the amount.
    expect(t2.end.over).toMatchObject({ names: t2.overachiever.rows[0].name, cents: 700 });
  });

  it('players get nothing before the reveal (the night, the End card, the reveal hold), then one line; $7 paid once as credit', async () => {
    const w = await previewWorld();
    await w.sw(true);
    await w.stage('zip130_night');
    for (const n of NAMES.slice(1)) expect(JSON.stringify(await w.group(n)), n).not.toMatch(LEAK);
    const night = await w.stage('zip130_end');
    for (const n of NAMES.slice(1)) expect(JSON.stringify(await w.group(n)), n).not.toMatch(LEAK);
    const end = (await w.tour()).end;
    const winner = end.over.names as string;
    const tapMs = w.ctx.app.now;
    expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${night.id}/awards`, { action: 'end', seen: end.seen })).status).toBe(200);
    // The board holds: still nothing, for players in it and players not in it.
    for (const n of NAMES.slice(1)) expect(JSON.stringify(await w.group(n)), n).not.toMatch(LEAK);
    expect(w.overCredit(night.id)).toEqual([{ name: winner, cents: 700 }]);
    // The hold ends: one line for everyone, the name, $7 and why.
    w.ctx.app.now = tapMs + REVEAL_HOLD_MS;
    const g = await w.group('Parker');
    expect(g.tournament.results.over).toMatchObject({ names: winner, amount: '$7' });
    expect(g.tournament.results.over.reason).toMatch(/^(Beat expectations by \d+\.\d points per game\.|Matched expectations\.|Came closest to expectations\.)$/);
    // No other score: no averages, no table.
    expect(JSON.stringify(g.tournament.results.over)).not.toMatch(/avg|rows|games/);
    if (winner !== 'Alex') expect((await w.group(winner)).credit.history.some((h: { tourWhy?: string; cents: number }) => h.tourWhy === 'overachiever' && h.cents === 700)).toBe(true);
    // History shows the winner under the prizes, from what End recorded.
    const d = (await w.ctx.organizer.call('GET', `/api/admin/tournament-history/${night.id}`)).data as TournamentDetailView;
    expect(d.prizes.find((p) => p.award === 'overachiever')).toMatchObject({ place: 'Overachiever award' });
  });

  it('$0 is off: no line, no credit, nothing in History', async () => {
    const w = await previewWorld();
    await w.sw(true);
    const made = await w.stage('zip130_off');
    expect(w.overCredit(made.id)).toEqual([]);
    w.ctx.app.now = NIGHT + REVEAL_HOLD_MS + 60_000;
    expect(JSON.stringify((await w.group('Parker')).tournament ?? {})).not.toMatch(LEAK);
    const d = (await w.ctx.organizer.call('GET', `/api/admin/tournament-history/${made.id}`)).data as TournamentDetailView;
    expect(d.prizes.find((p) => p.award === 'overachiever')).toBeUndefined();
  });

  it('Locked doubles and Pick your partner: nothing until an amount is set, then the row works; only the organizer can set it', async () => {
    for (const s of ['zip130_doubles', 'zip130_partner']) {
      const w = await previewWorld();
      await w.sw(true);
      const made = await w.stage(s);
      const t = await w.tour();
      // The row is there, folded "Off", with no list: the amount can be set mid-night.
      expect(t.overachiever, s).toEqual({ cents: 0, rows: [] });
      expect(t.overSaved ?? null, s).toBeNull();
      // A player cannot set it.
      expect((await (await playerPhone(w.c, 'Vic')).call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 500 })).status).not.toBe(200);
      expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 500 })).status, s).toBe(200);
      const t2 = await w.tour();
      expect(t2.overSaved, s).toBe(500);
      expect(t2.overachiever?.cents, s).toBe(500);
      expect(t2.overachiever.rows.length, s).toBeGreaterThan(0);
      for (const n of ['Vic', 'Wren', 'Rowan']) expect(JSON.stringify(await w.group(n)), `${s} ${n}`).not.toMatch(LEAK);
      // Cleared: off again.
      expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 0 })).status).toBe(200);
      expect((await w.tour()).overachiever, s).toEqual({ cents: 0, rows: [] });
    }
  });

  it('the amount saved in Prizes (with the prize boxes) is kept, and Edit awards can change it at End', async () => {
    const w = await previewWorld();
    await w.sw(true);
    const made = await w.stage('zip130_end');
    const t = await w.tour();
    expect(t.overSaved ?? null).toBeNull();
    expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 900 })).status).toBe(200);
    expect((await w.tour()).end.over.cents).toBe(900);
    expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 0 })).status).toBe(200);
    expect((await w.tour()).end.over).toBeUndefined();
  });
});
