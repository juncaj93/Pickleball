import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { REVEAL_HOLD_MS, REVEAL_OVER_HOLD_MS } from '../shared/reveal';
import type { TournamentDetailView } from '../shared/tournamentHistory';

// Zip 130 (🎾130.overachiever): the Overachiever award on the real server code, with the preview's own stages and fixed names.
//   - Off (the switch ships OFF): nothing anywhere, End pays exactly what it paid before.
//   - On: the organizer's list under the Standings (every player, best first, the top marked, never the organizer), the End card row and
//     list, $7 paid as credit once at End. Round 2: no amount box on the night; Edit awards (Finalize) changes the amount and the winner (any
//     player, or nobody) and that is what End pays.
//   - Players never get any of it before the reveal: not during the night, not on the End card; with the board only for players in the night.
//   - $0 is off; Locked doubles and Pick your partner start with none and work once an amount is set; History shows the winner.
//   - Round 2: a player swapped in on Locked doubles only gets the games played after the swap.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
/** Thursday Nov 12, 9:00 PM Eastern (the stages' nights started earlier tonight). */
const NIGHT = Date.parse('2026-11-13T02:00:00.000Z');
/** Anything a player could read the award from. */
const LEAK = /overachiev|beat expectations|expectations/i;
/** What a player gets (round 4): the name, YOU on their own, and each winner's number (checked exactly in the round 4 test). */
const lineOf = (name: string, me: boolean) => ({ names: name, ...(me ? { mine: true } : {}), people: [{ name, avg: expect.any(Number), ...(me ? { mine: true } : {}) }] });

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  // Kai: a player of the group who is not in the tournament.
  await ctx.organizer.call('POST', '/api/admin/players', { name: 'Kai' });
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
  // The Prizes sheet's save (the boxes as they are, the Overachiever amount changed).
  const prizes = async (over: number) => {
    const t = await tour();
    return ctx.organizer.call('PUT', `/api/admin/tournament/${t.id}`, {
      name: t.name,
      dates: t.offeredDates,
      ticketCents: t.ticketCents,
      creditCents: t.prizes[t.format].first,
      visibility: t.visibility,
      prizes: { doubles: t.prizes.doubles, americano: t.prizes.americano, over },
    });
  };
  // Edit awards' Save (Finalize): the picks and boxes as they are, with the amount and the Overachiever winner given.
  const awards = async (o: { over?: number; overPick?: string }) => {
    const t = await tour();
    const e = t.end;
    return ctx.organizer.call('POST', `/api/admin/tournament/${t.id}/awards`, {
      action: 'save',
      first: e.first.key,
      ...(e.second ? { second: e.second.key } : {}),
      championCents: e.championCents,
      secondCents: e.secondCents,
      prizes: { doubles: t.prizes.doubles, americano: t.prizes.americano, ...(o.over !== undefined ? { over: o.over } : {}) },
      weeks: e.weeks,
      ...(o.overPick !== undefined ? { overPick: o.overPick } : {}),
    });
  };
  return { ctx, c, stage, tour, group, sw, raw, overCredit, prizes, awards };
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
  it('the list under the Standings: every player, best first, the top marked (never the organizer), $7 by default on Americano; it moves as scores come in', async () => {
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
    // The organizer is skipped: never marked (the next player is).
    expect(oa.rows.find((r: { name: string }) => r.name === 'Alex')?.top).toBeUndefined();
    expect(oa.rows.find((r: { name: string; top?: true }) => r.name !== 'Alex')?.top).toBe(true);
    const avgs = oa.rows.filter((r: { games: number }) => r.games > 0).map((r: { avg: number }) => r.avg);
    expect([...avgs].sort((a, b) => b - a)).toEqual(avgs);
    const midGames = oa.rows.reduce((s: number, r: { games: number }) => s + r.games, 0);
    await w.stage('zip130_end');
    const t2 = await w.tour();
    expect(t2.overachiever.rows.reduce((s: number, r: { games: number }) => s + r.games, 0)).toBeGreaterThan(midGames);
    // The End card names the leader and the amount.
    expect(t2.end.over).toMatchObject({ names: t2.overachiever.rows.find((r: { top?: true }) => r.top).name, cents: 700 });
    expect(t2.end.over.rows.length).toBe(NAMES.length);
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
    // The board's time (the hold): a player who was not in the night gets nothing at all; a player in it gets the line only WITH the board
    // (round 2: it shows when the board finishes, not 10 seconds after it), and the board is the reveal (its clock, the tap).
    expect(JSON.stringify(await w.group('Kai'))).not.toMatch(LEAK);
    for (const n of NAMES.slice(1)) {
      const t = (await w.group(n)).tournament;
      expect(t.reveal?.tapMs, n).toBe(tapMs);
      // Round 3: the name only (the secondary reveal), never money.
      expect(t.results.over, n).toEqual(lineOf(winner, n === winner));
    }
    expect(w.overCredit(night.id)).toEqual([{ name: winner, cents: 700 }]);
    // The board's hold ends: a player who was not in the night gets the board, but not the Overachiever until its moment is over too.
    w.ctx.app.now = tapMs + REVEAL_HOLD_MS;
    expect((await w.group('Kai')).tournament?.results?.over).toBeUndefined();
    w.ctx.app.now = tapMs + REVEAL_OVER_HOLD_MS;
    expect((await w.group('Kai')).tournament?.results?.over).toEqual(lineOf(winner, false));
    const g = await w.group('Parker');
    // No other score: no averages, no table, no money.
    expect(g.tournament.results.over).toEqual(lineOf(winner, winner === 'Parker'));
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

  it('Locked doubles and Pick your partner: nothing until an amount is set in Prizes, then the list works; the night endpoint is gone', async () => {
    for (const s of ['zip130_doubles', 'zip130_partner']) {
      const w = await previewWorld();
      await w.sw(true);
      const made = await w.stage(s);
      const t = await w.tour();
      // Off: no list under the Standings at all.
      expect(t.overachiever, s).toBeUndefined();
      expect(t.overSaved ?? null, s).toBeNull();
      // Round 2: the night card's own amount box (and its endpoint) is gone; only Prizes and Edit awards set it.
      expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/overachiever`, { cents: 500 })).status, s).toBe(404);
      expect((await w.prizes(500)).status, s).toBe(200);
      const t2 = await w.tour();
      expect(t2.overSaved, s).toBe(500);
      expect(t2.overachiever?.cents, s).toBe(500);
      expect(t2.overachiever.rows.length, s).toBeGreaterThan(0);
      for (const n of ['Vic', 'Wren', 'Rowan']) expect(JSON.stringify(await w.group(n)), `${s} ${n}`).not.toMatch(LEAK);
      // Cleared: off again.
      expect((await w.prizes(0)).status).toBe(200);
      expect((await w.tour()).overachiever, s).toBeUndefined();
    }
  });

  it('Finalize: the amount and the winner change in Edit awards (any player, or nobody, never the organizer); End pays exactly that', async () => {
    const w = await previewWorld();
    await w.sw(true);
    const made = await w.stage('zip130_end');
    const t = await w.tour();
    expect(t.overSaved ?? null).toBeNull();
    const end = t.end;
    const computed = end.over.winners as string[];
    expect(computed.length).toBeGreaterThanOrEqual(1);
    expect(end.over.picked).toBeUndefined();
    // The amount.
    expect((await w.awards({ over: 900 })).status).toBe(200);
    expect((await w.tour()).end.over.cents).toBe(900);
    // The organizer cannot be picked; a made-up key cannot either.
    const alex = end.over.rows.find((r: { name: string }) => r.name === 'Alex');
    expect(alex.org).toBe(true);
    expect((await w.awards({ overPick: alex.key })).text).toMatch(/invalid_pick|Pick the Overachiever again/);
    expect((await w.awards({ overPick: 'nobody-at-all' })).text).toMatch(/invalid_pick|Pick the Overachiever again/);
    // Any other player: the last of the list (furthest from the top).
    const last = end.over.rows.filter((r: { org?: true }) => !r.org).at(-1);
    expect((await w.awards({ overPick: last.key })).status).toBe(200);
    let e = (await w.tour()).end;
    expect(e.over).toMatchObject({ names: last.name, picked: last.key, winners: [last.key], cents: 900 });
    // Nobody.
    expect((await w.awards({ overPick: 'none' })).status).toBe(200);
    e = (await w.tour()).end;
    expect(e.over).toMatchObject({ names: '', picked: 'none', winners: [] });
    // null: back to the computed winner.
    expect((await w.awards({ overPick: null as unknown as string })).status).toBe(200);
    e = (await w.tour()).end;
    expect(e.over.picked).toBeUndefined();
    expect(e.over.winners).toEqual(computed);
    // Back to a player, then Reveal: End pays exactly Alex's choice.
    expect((await w.awards({ overPick: last.key, over: 700 })).status).toBe(200);
    e = (await w.tour()).end;
    expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/awards`, { action: 'end', seen: e.seen })).status).toBe(200);
    expect(w.overCredit(made.id)).toEqual(last.name === 'Alex' ? [] : [{ name: last.name, cents: 700 }]);
    w.ctx.app.now += REVEAL_OVER_HOLD_MS;
    // Round 4: the pick's number shows only when above 0.
    const seen = (await w.group('Kai')).tournament.results.over;
    // Round 5: a pick at 0 or below is still revealed by name, without the number.
    expect(seen).toEqual({ names: last.name, people: [{ name: last.name, ...(last.avg > 0 ? { avg: last.avg } : {}) }] });
  });

  it('Finalize: Nobody pays nothing and shows no line', async () => {
    const w = await previewWorld();
    await w.sw(true);
    const made = await w.stage('zip130_end');
    expect((await w.awards({ overPick: 'none' })).status).toBe(200);
    const e = (await w.tour()).end;
    expect((await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/awards`, { action: 'end', seen: e.seen })).status).toBe(200);
    expect(w.overCredit(made.id)).toEqual([]);
    w.ctx.app.now += REVEAL_HOLD_MS;
    for (const n of ['Kai', 'Parker', 'Vic']) expect(JSON.stringify((await w.group(n)).tournament ?? {}), n).not.toMatch(LEAK);
  });

  it('Locked doubles: a player swapped in gets only the games played after the swap; the games before count for the player who left', async () => {
    const w = await previewWorld();
    await w.sw(true);
    const made = await w.stage('zip130_doubles');
    expect((await w.prizes(500)).status).toBe(200);
    const raw = w.raw;
    // Kai is locked in but on no team (a copy of a team player's sign-up and ticket): the Swap in list offers him.
    // The team: one that already played.
    type G = { num: number; a: { seat: number } | null; b: { seat: number } | null; winner: string | null; skipped: boolean; scoreA: number | null; scoreB: number | null; started?: boolean };
    const games0 = (await w.tour()).day.games as G[];
    const seat = games0.find((x) => x.winner && x.a)!.a!.seat;
    const one = raw.prepare('SELECT player_a FROM tournament_teams WHERE tournament_id = ? AND seat = ?').get(made.id, seat) as { player_a: string };
    for (const table of ['tournament_signups', 'tournament_tickets']) {
      const row = raw.prepare(`SELECT * FROM ${table} WHERE tournament_id = ? AND player_id = ?`).get(made.id, one.player_a) as Record<string, unknown> | undefined;
      if (!row) continue;
      const copy: Record<string, unknown> = { ...row, id: `kai-${table}`, player_id: w.c.byName.Kai };
      const cols = Object.keys(copy);
      raw.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((k) => copy[k] as never));
    }
    const before = (await w.tour()).overachiever.rows as { name: string; games: number }[];
    const leaving = raw.prepare('SELECT display_name AS name FROM players WHERE id = ?').get(one.player_a) as { name: string };
    const left = before.find((r) => r.name === leaving.name)!;
    expect(left.games).toBeGreaterThan(0);
    expect(before.find((r) => r.name === 'Kai')).toBeUndefined();
    w.ctx.app.now += 60_000;
    const r = await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/games`, { action: 'left', playerId: one.player_a, swapIn: w.c.byName.Kai });
    expect(r.status, r.text).toBe(200);
    const after = (await w.tour()).overachiever.rows as { name: string; games: number; avg: number }[];
    // The player who left keeps the games played; Kai has none yet (none were played since the swap).
    expect(after.find((x) => x.name === leaving.name)).toMatchObject({ games: left.games });
    expect(after.find((x) => x.name === 'Kai')).toMatchObject({ games: 0 });
    // Games scored after the swap: once one of that team's is scored, it counts for Kai, not for the player who left.
    for (let i = 0; i < 8; i++) {
      w.ctx.app.now += 60_000;
      const g = ((await w.tour()).day.games as G[]).find((x) => x.started && !x.winner && !x.skipped && x.a && x.b);
      if (!g) break;
      const set = await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/games`, { action: 'result', num: g.num, a: 11, b: 5, seen: { winner: g.winner, scoreA: g.scoreA, scoreB: g.scoreB } });
      expect(set.status, set.text).toBe(200);
      if (g.a!.seat === seat || g.b!.seat === seat) break;
    }
    const later = (await w.tour()).overachiever.rows as { name: string; games: number }[];
    expect(later.find((x) => x.name === 'Kai')).toMatchObject({ games: 1 });
    expect(later.find((x) => x.name === leaving.name)).toMatchObject({ games: left.games });
    // The swap is written down with the team's games already on a court or done.
    const sw = JSON.parse((raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string }).award_pick).overSwaps;
    expect(sw).toHaveLength(1);
    expect(sw[0]).toMatchObject({ seat, out: one.player_a, in: w.c.byName.Kai });
    expect(sw[0].before.length).toBeGreaterThan(0);
  });

  it('switch off: a swap writes nothing for the award', async () => {
    const w = await previewWorld();
    const made = await w.stage('zip130_doubles');
    const raw = w.raw;
    const one = raw.prepare('SELECT player_a FROM tournament_teams WHERE tournament_id = ? ORDER BY seat LIMIT 1').get(made.id) as { player_a: string };
    for (const table of ['tournament_signups', 'tournament_tickets']) {
      const row = raw.prepare(`SELECT * FROM ${table} WHERE tournament_id = ? AND player_id = ?`).get(made.id, one.player_a) as Record<string, unknown> | undefined;
      if (!row) continue;
      const copy: Record<string, unknown> = { ...row, id: `kai-${table}`, player_id: w.c.byName.Kai };
      const cols = Object.keys(copy);
      raw.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((k) => copy[k] as never));
    }
    const before = (raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string | null }).award_pick;
    const r = await w.ctx.organizer.call('POST', `/api/admin/tournament/${made.id}/games`, { action: 'left', playerId: one.player_a, swapIn: w.c.byName.Kai });
    expect(r.status, r.text).toBe(200);
    expect((raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string | null }).award_pick).toBe(before);
  });
});

describe('zip 130 with zip 123: the prizes-over-money alert counts the Overachiever award', () => {
  it('prizes that just fit the ticket money; the $7 award tips it over: the alert shows, with the award in the prize number', async () => {
    const w = await previewWorld();
    await w.sw(true);
    await w.stage('zip123_prizes');
    const t = await w.tour();
    expect(t.prizesOver, 'the 123 stage itself').toBeTruthy();
    const tickets = t.prizesOver.ticketsCents as number;
    const per = t.format === 'doubles' ? 2 : 1;
    // 1st place as high as it can go without passing the ticket money (both styles), 2nd none, the award $0: no alert.
    const fit = (n: number) => Math.floor(tickets / n / 100) * 100;
    const first = fit(per);
    const put = (over: number) =>
      w.ctx.organizer.call('PUT', `/api/admin/tournament/${t.id}`, {
        name: t.name,
        dates: t.offeredDates,
        ticketCents: t.ticketCents,
        creditCents: first,
        visibility: t.visibility,
        prizes: { doubles: { first: fit(2), second: 0 }, americano: { first: fit(1), second: 0 }, over },
      });
    expect((await put(0)).status).toBe(200);
    const a = await w.tour();
    expect(per * first).toBeLessThanOrEqual(tickets);
    expect(a.prizesOver, `${per * first} vs ${tickets}`).toBeUndefined();
    // The $7 award on: over the ticket money.
    expect((await put(700)).status).toBe(200);
    const b = await w.tour();
    expect(per * first + 700).toBeGreaterThan(tickets);
    expect(b.prizesOver).toEqual({ prizeCents: per * first + 700, ticketsCents: tickets });
    // The switch off: the award is not paid, so it does not count.
    await w.sw(false);
    expect((await w.tour()).prizesOver).toBeUndefined();
  });
});

describe('zip 130 round 3: the secondary reveal and the winner’s prize card', () => {
  const NO_MONEY = /\$|cents|amount/i;
  const cases = [
    ['zip130_sr_only', 'over', ['over']],
    ['zip130_sr_first', 'champion', ['medal', 'credit', 'over']],
    ['zip130_sr_second', 'second', ['credit', 'over']],
  ] as const;
  for (const [stage, award, kinds] of cases) {
    it(`${stage}: everyone in the night gets the name with the board (no money); the winner’s cards (${kinds.join(', ')}) come after the moment`, async () => {
      const w = await previewWorld();
      await w.sw(true);
      const made = (await w.stage(stage)) as { id: string; tapMs: number; who: { over: string; nobody: string } };
      const { over, nobody } = made.who;
      expect(over).toBeTruthy();
      expect(nobody).toBeTruthy();
      expect(over).not.toBe('Alex');
      expect(nobody).not.toBe(over);
      // End paid exactly the Finalize choice, and the winner holds the place the case says (the organizer is never 1st or 2nd here).
      expect(w.overCredit(made.id)).toEqual([{ name: over, cents: 700 }]);
      const finish = (name: string) =>
        (w.raw.prepare('SELECT r.finish FROM tournament_results r JOIN players p ON p.id = r.player_id WHERE r.tournament_id = ? AND p.display_name = ?').get(made.id, name) as { finish: number }).finish;
      expect(award === 'over' ? finish(over) >= 3 : finish(over)).toBe(award === 'over' ? true : award === 'champion' ? 1 : 2);
      expect(finish('Alex')).toBeGreaterThan(2);
      const tap = made.tapMs;
      // The board plays: the name with it for everyone in the night (theirs to draw at the moment), never money, nothing for Kai.
      w.ctx.app.now = tap + 1000;
      for (const n of NAMES.slice(1)) {
        const g = await w.group(n);
        expect(g.tournament.results.over, n).toEqual(lineOf(over, n === over));
        expect(JSON.stringify(g.tournament.results.over), n).not.toMatch(NO_MONEY);
        expect(g.tourAwards?.congrats, n).toBeUndefined();
      }
      expect(JSON.stringify(await w.group('Kai'))).not.toMatch(LEAK);
      // The board's hold is over but the Overachiever's moment is not: still no card, and the award credit still held on the winner's screen.
      w.ctx.app.now = tap + REVEAL_HOLD_MS + 500;
      const mid = await w.group(over);
      expect(mid.tourAwards?.congrats).toBeUndefined();
      expect(mid.credit.history.some((h: { tourWhy?: string }) => h.tourWhy === 'overachiever')).toBe(false);
      expect((await w.group('Kai')).tournament?.results?.over).toBeUndefined();
      // After it: the winner's face-down cards, the Overachiever's last; nobody else gets an Overachiever card or its amount.
      w.ctx.app.now = tap + REVEAL_OVER_HOLD_MS;
      const g = await w.group(over);
      const c = g.tourAwards.congrats;
      expect(c).toMatchObject({ award, overCents: 700, tournamentId: made.id });
      expect([...(c.medal ? ['medal'] : []), ...(c.creditCents > 0 ? ['credit'] : []), ...(c.overCents > 0 ? ['over'] : [])]).toEqual(kinds);
      expect(g.credit.history.some((h: { tourWhy?: string; cents: number }) => h.tourWhy === 'overachiever' && h.cents === 700)).toBe(true);
      for (const n of NAMES.slice(1).filter((x) => x !== over)) {
        const o = await w.group(n);
        expect(o.tourAwards?.congrats?.overCents, n).toBeUndefined();
        expect(JSON.stringify(o.tournament.results.over), n).not.toMatch(NO_MONEY);
      }
      expect((await w.group(nobody)).tourAwards?.congrats).toBeUndefined();
      expect((await w.group('Kai')).tournament?.results?.over).toEqual(lineOf(over, false));
      // Nice: the card is gone for good.
      const phone = await playerPhone(w.c, over);
      expect((await phone.call('POST', '/api/tournament/award-seen', { tournamentId: made.id })).status).toBe(200);
      expect((await w.group(over)).tourAwards?.congrats).toBeUndefined();
    });
  }

  it('Nobody, $0 or the switch off: no moment (no name with the board) and no card', async () => {
    const w = await previewWorld();
    await w.sw(false);
    // The sr stages turn the switch back on (a re-seed from another channel drops its row), so the off case runs on the revealed stage.
    const made = await w.stage('zip130_revealed');
    expect(w.overCredit(made.id)).toEqual([]);
    for (const n of ['Parker', 'Vic', 'Wren']) expect((await w.group(n)).tournament.results.over, n).toBeUndefined();
    for (const n of NAMES.slice(1)) expect((await w.group(n)).tourAwards?.congrats?.overCents, n).toBeUndefined();
  });

  it('a secondary reveal stage turns the award switch on when a re-seed dropped it, and pays the award', async () => {
    const w = await previewWorld();
    await w.sw(false);
    const made = (await w.stage('zip130_sr_only')) as { id: string; tapMs: number };
    expect((await w.ctx.organizer.call('GET', '/api/admin/dashboard')).data.overachieverForAll).toBe(true);
    expect(w.overCredit(made.id).length).toBeGreaterThan(0);
  });
});

describe('zip 130 round 4: the winner’s points above expected follow the name’s rules', () => {
  it('the number comes only with the name, is the recorded one-decimal average, nothing outside the night until the hold ends, nothing at 0 or below', async () => {
    const w = await previewWorld();
    const made = (await w.stage('zip130_sr_only')) as { id: string; tapMs: number; who: { over: string } };
    const over = made.who.over;
    const rec = JSON.parse((w.raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string }).award_pick).overWon;
    const avg = rec.winners[0].avg as number;
    // The exact number the award is scored on: End's own average for the winner, one decimal, above zero.
    expect(rec.winners[0].name).toBe(over);
    expect(avg).toBeGreaterThan(0);
    expect(Math.round(avg * 10)).toBe(avg * 10);
    expect(avg).toBe(rec.avg);
    w.ctx.app.now = made.tapMs + 1000;
    for (const n of NAMES.slice(1)) {
      const o = (await w.group(n)).tournament.results.over;
      expect(o, n).toEqual({ names: over, ...(n === over ? { mine: true } : {}), people: [{ name: over, avg, ...(n === over ? { mine: true } : {}) }] });
      expect(JSON.stringify(o), n).not.toMatch(/\$|cents|amount/i);
    }
    // Outside the night: nothing (no name, no number) through the board's hold and the moment; both together once the hold ends.
    for (const at of [made.tapMs + 1000, made.tapMs + REVEAL_HOLD_MS + 500]) {
      w.ctx.app.now = at;
      const kai = JSON.stringify(await w.group('Kai'));
      expect(kai).not.toMatch(LEAK);
      expect(kai).not.toContain('"people"');
      expect(kai).not.toContain(`"avg":${avg}`);
    }
    w.ctx.app.now = made.tapMs + REVEAL_OVER_HOLD_MS;
    expect((await w.group('Kai')).tournament.results.over).toEqual({ names: over, people: [{ name: over, avg }] });
    // Round 5 (Alex): 0 or below (a Finalize pick): the name still shows for everyone, only the number is left out (never a negative on a phone).
    for (const bad of [0, -0.4, 0.04]) {
      const pick = JSON.parse((w.raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string }).award_pick);
      pick.overWon.winners[0].avg = bad;
      w.raw.prepare('UPDATE tournaments SET award_pick = ? WHERE id = ?').run(JSON.stringify(pick), made.id);
      for (const n of [over, 'Kai', NAMES[1]]) {
        const o = (await w.group(n)).tournament.results.over;
        expect(o, `${bad} ${n}`).toEqual({ names: over, ...(n === over ? { mine: true } : {}), people: [{ name: over, ...(n === over ? { mine: true } : {}) }] });
        expect(JSON.stringify(o)).not.toMatch(/avg|-\d/);
      }
    }
    expect(w.overCredit(made.id)).toEqual([{ name: over, cents: 700 }]);
  });
});

describe('zip 130 round 5: a Finalize pick at 0 or below is revealed by name, without the pill', () => {
  it('zip130_sr_nonum: the name for everyone in the night (no number), the card and the $7 after the moment, nothing outside the night until the hold ends', async () => {
    const w = await previewWorld();
    const made = (await w.stage('zip130_sr_nonum')) as { id: string; tapMs: number; who: { over: string } };
    const over = made.who.over;
    expect(over).toBeTruthy();
    const rec = JSON.parse((w.raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string }).award_pick).overWon;
    expect(rec.winners[0].avg).toBeLessThanOrEqual(0);
    expect(w.overCredit(made.id)).toEqual([{ name: over, cents: 700 }]);
    w.ctx.app.now = made.tapMs + 1000;
    for (const n of NAMES.slice(1)) {
      const o = (await w.group(n)).tournament.results.over;
      expect(o, n).toEqual({ names: over, ...(n === over ? { mine: true } : {}), people: [{ name: over, ...(n === over ? { mine: true } : {}) }] });
      expect(JSON.stringify(o), n).not.toMatch(/avg|\$|cents|amount/i);
    }
    for (const at of [made.tapMs + 1000, made.tapMs + REVEAL_HOLD_MS + 500]) {
      w.ctx.app.now = at;
      expect(JSON.stringify(await w.group('Kai'))).not.toMatch(LEAK);
    }
    w.ctx.app.now = made.tapMs + REVEAL_OVER_HOLD_MS;
    expect((await w.group('Kai')).tournament.results.over).toEqual({ names: over, people: [{ name: over }] });
    expect((await w.group(over)).tourAwards.congrats).toMatchObject({ overCents: 700 });
  });

  it('a shared award: every winner gets a row; the pill only for a number above 0', async () => {
    const w = await previewWorld();
    const made = (await w.stage('zip130_sr_only')) as { id: string; tapMs: number; who: { over: string; nobody: string } };
    const pick = JSON.parse((w.raw.prepare('SELECT award_pick FROM tournaments WHERE id = ?').get(made.id) as { award_pick: string }).award_pick);
    const ids = w.raw.prepare('SELECT id, display_name FROM players WHERE display_name IN (?, ?)').all(made.who.over, made.who.nobody) as { id: string; display_name: string }[];
    const id = (n: string) => ids.find((x) => x.display_name === n)!.id;
    pick.overWon.winners = [
      { id: id(made.who.over), name: made.who.over, cents: 350, avg: 1.2 },
      { id: id(made.who.nobody), name: made.who.nobody, cents: 350, avg: -0.3 },
    ];
    w.raw.prepare('UPDATE tournaments SET award_pick = ? WHERE id = ?').run(JSON.stringify(pick), made.id);
    w.ctx.app.now = made.tapMs + 1000;
    expect((await w.group(made.who.nobody)).tournament.results.over.people).toEqual([{ name: made.who.over, avg: 1.2 }, { name: made.who.nobody, mine: true }]);
  });
});

