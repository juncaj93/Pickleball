import { describe, expect, it } from 'vitest';
import { playerPhone } from './harness';
import { adminTour, books, card, draftAndPublish, START_MS, type World, world } from './zip58-world';

// Zip 119 (🎾119.late arrivals): Running late, They're here and Not coming on the REAL server. A team (or an Americano player) is marked late:
// its games wait, everyone else keeps playing, nobody is ever on two courts; on They're here its held game goes first when a court frees; Not
// coming is Player left. The phones show the late card, the opponent's "Waiting on" card and the Late tag. Every game is played once, the
// marks survive a refresh (the same answer twice), and the books read zero (no money moves).

const sides = (g: any): string[] => [...(g.a?.players ?? g.a?.names ?? []), ...(g.b?.players ?? g.b?.names ?? [])];
const MIN = 60_000;

async function night(ctx: World) {
  const t = await adminTour(ctx);
  const v = t.format === 'americano' ? t.rounds : t.day;
  return { t, v, games: v.games as any[], courts: (v.courtsNow ?? []) as { court: number; num: number | null; last: number | null; waiting?: number }[] };
}
const tap = (ctx: World, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, body);
async function score(ctx: World, name: string, num: number, mine: number, theirs: number) {
  const phone = await playerPhone(ctx, name);
  const t = (await phone.call('GET', '/api/group')).data.tournament;
  const key = t?.day?.rounds?.find((r: any) => r.num === num)?.key;
  return phone.call('POST', '/api/tournament/game', { tournamentId: ctx.tid, num, action: 'score', mine, theirs, ...(key ? { key } : {}) });
}

/**
 * Plays the night from now: every game on a court ends after its length and is scored by a player in it. `at(step)` runs before each step (marks
 * taps there). Returns the order games went on. At every step: nobody on two courts, no held game on a court.
 */
async function playOn(ctx: World, opts: { at?: (step: number, n: Awaited<ReturnType<typeof night>>) => Promise<void>; len?: (court: number) => number } = {}) {
  const ends = new Map<number, number>();
  const order: number[] = [];
  for (let step = 0; step < 150; step++) {
    let n = await night(ctx);
    if (opts.at) {
      await opts.at(step, n);
      n = await night(ctx);
    }
    const { t, v, games, courts } = n;
    if (t.end && courts.every((c) => c.num === null)) break;
    const tie = (v.ties ?? []).find((x: any) => (x.mode === 'wheel' && !x.bye) || (x.mode === 'pick' && x.needPicks > 0));
    if (tie) {
      const body = tie.mode === 'wheel' ? { action: 'spin', key: tie.key } : { action: 'pick', key: tie.key, seat: tie.teams.find((x: any) => !tie.picks.includes(x.seat)).seat, picks: tie.picks };
      expect((await tap(ctx, body)).status).toBe(200);
      continue;
    }
    const live = courts.filter((c) => c.num !== null).map((c) => ({ court: c.court, g: games.find((x) => x.num === c.num) }));
    if (!live.length && v.breakNow) {
      ctx.app.now = Date.parse(v.breakNow.until) + 1000;
      continue;
    }
    if (!live.length) {
      // Only held games are left: the clock runs on (the organizer taps They're here or Not coming in `at`).
      expect(games.some((g) => g.held), `step ${step}: a court waits only for a late team`).toBe(true);
      ctx.app.now += 5 * MIN;
      continue;
    }
    const on = live.flatMap(({ g }) => sides(g));
    expect(new Set(on).size, `step ${step}: double-booked ${on}`).toBe(on.length);
    for (const { g } of live) expect(g.held, `step ${step}: held game ${g.num} on a court`).toBeFalsy();
    for (const { court, g } of live) {
      if (ends.has(g.num)) continue;
      ends.set(g.num, ctx.app.now + (opts.len?.(court) ?? (court === 1 ? 11 : 16)) * MIN);
      order.push(g.num);
    }
    ctx.app.now = Math.max(ctx.app.now, Math.min(...live.map(({ g }) => ends.get(g.num)!)));
    for (const { g } of live) {
      if (ends.get(g.num)! > ctx.app.now) continue;
      const to = g.playTo ?? 11;
      const r = await score(ctx, sides(g)[0], g.num, to, Math.min(5, to - 2));
      expect(r.status, r.text).toBe(200);
    }
  }
  const { t, games } = await night(ctx);
  expect(t.end, 'every game in: the End card').toBeTruthy();
  for (const g of games) expect(g.status === 'done' || g.status === 'skipped' || !!g.winner || g.skipped, `game ${g.num}`).toBe(true);
  expect(new Set(order).size).toBe(order.length);
  return order;
}

describe('zip 119: Locked doubles, 5 teams on 2 courts (the Cold Open example)', () => {
  it('a late team: its game waits, the other court plays on, the phones say so, They are here puts it first, every game once', async () => {
    const ctx = await world(10, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS + MIN;
    let n = await night(ctx);
    const teams = n.v.teams as any[];
    expect(n.v.late.choices.length).toBe(5);
    // Round 1 on Court 2 (seats 2 and 3): seat 2 is late.
    const r1c2 = n.games.find((g) => g.round === 1 && g.started && g.court === 2)!;
    const lateSeat = r1c2.a.seat;
    const late = teams.find((x) => x.seat === lateSeat);
    const opp = teams.find((x) => x.seat === r1c2.b.seat);
    const sitter = teams.find((x) => !n.games.some((g) => g.round === 1 && (g.a.seat === x.seat || g.b.seat === x.seat)));
    // Running late: before the mark the team's game is on Court 2.
    let r = await tap(ctx, { action: 'late', unit: late.id });
    expect(r.status, r.text).toBe(200);
    // A second tap changes nothing.
    expect((await tap(ctx, { action: 'late', unit: late.id })).data.already).toBe(true);
    n = await night(ctx);
    expect(n.v.late.now.map((x: any) => x.unit)).toEqual([late.id]);
    expect(n.v.late.now[0].players).toEqual(late.players.map((p: any) => p.name));
    expect(n.v.late.choices.some((x: any) => x.unit === late.id)).toBe(false);
    const held = n.games.find((g) => g.num === r1c2.num)!;
    expect(held.held).toBe(true);
    expect(held.started).toBe(false);
    // Court 2 plays on: the opponent and the team that sat Round 1 (Kitchen Crew vs Dink Dynasty in the example).
    const c2 = n.games.find((g) => g.num === n.courts[1].num)!;
    expect([c2.a.seat, c2.b.seat].sort()).toEqual([opp.seat, sitter.seat].sort());
    // The phones: the late team's card; the opponent plays on (no waiting card), its held row tagged Late and not current.
    const lateCard = await card(ctx, late.players[0].name);
    expect(lateCard.day.lateCard).toMatchObject({ me: true, kicker: 'Round 1 · Running late', title: 'Your game waits for you' });
    expect(lateCard.day.lateCard.sub).toMatch(/^Next: vs .+\.$/);
    const oppCard = await card(ctx, opp.players[0].name);
    expect(oppCard.day.lateCard).toBeUndefined();
    const oppRows = oppCard.day.games as any[];
    expect(oppRows.find((g) => g.num === r1c2.num)).toMatchObject({ late: true, state: 'later' });
    expect(oppRows.find((g) => g.num === c2.num)).toMatchObject({ state: 'next', onNow: true });
    // The same answer on a refresh and on another phone.
    expect(await card(ctx, late.players[1].name).then((c) => c.day.lateCard)).toEqual(lateCard.day.lateCard);
    expect((await night(ctx)).courts).toEqual(n.courts);
    // 15 minutes on: the nudge.
    ctx.app.now += 14 * MIN;
    expect((await night(ctx)).v.late.now[0].nudge).toBeUndefined();
    ctx.app.now += MIN;
    expect((await night(ctx)).v.late.now[0].nudge).toBe('Still waiting. 15 min.');
    // Play on; They're here 20 minutes in: the held game goes on the next free court, before any game of a later round that waits.
    let hereAt = 0;
    const order = await playOn(ctx, {
      at: async (step) => {
        if (!hereAt && ctx.app.now >= START_MS + 21 * MIN) {
          expect((await tap(ctx, { action: 'here', unit: late.id })).status).toBe(200);
          hereAt = ctx.app.now;
          const after = await night(ctx);
          expect(after.v.late.now).toEqual([]);
          expect(step).toBeGreaterThan(0);
        }
      },
    });
    const firstAfter = order.findIndex((num) => num === r1c2.num);
    expect(firstAfter, 'the held game was played').toBeGreaterThan(0);
    // It went on at the first court that freed after They're here (no other game started in between).
    const after = await night(ctx);
    const heldGame = after.games.find((g) => g.num === r1c2.num)!;
    expect(heldGame.winner).toBeTruthy();
    // Jump to the front: of the games that went on a court after They're here, the held game went first.
    const pins = (ctx.app.db.raw.prepare("SELECT num, claim_at FROM tournament_games WHERE tournament_id = ? AND claim_at LIKE 'on:%'").all(ctx.tid) as { num: number; claim_at: string }[])
      .map((x) => ({ num: x.num, at: Date.parse(x.claim_at.slice(3)) }))
      .filter((x) => x.at >= hereAt)
      .sort((a, b) => a.at - b.at || a.num - b.num);
    expect(pins[0].num).toBe(r1c2.num);
    expect(hereAt).toBeGreaterThan(0);
    books(ctx);
  }, 120_000);

  it('Not coming is Player left: the team sits out, its games are off, the night ends', async () => {
    const ctx = await world(10, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS + MIN;
    const n = await night(ctx);
    const late = (n.v.teams as any[]).find((x) => x.seat === 2);
    expect((await tap(ctx, { action: 'late', unit: late.id })).status).toBe(200);
    // They're here / Not coming need a late mark; a bad unit is refused.
    expect((await tap(ctx, { action: 'here', unit: (n.v.teams as any[])[0].id })).status).toBe(409);
    ctx.app.now += 10 * MIN;
    const r = await tap(ctx, { action: 'notComing', unit: late.id });
    expect(r.status, r.text).toBe(200);
    const after = await night(ctx);
    expect(after.v.late.now).toEqual([]);
    expect((after.v.teams as any[]).find((x) => x.id === late.id).out).toBe(true);
    const theirs = after.games.filter((g) => g.stage === 'pool' && (g.a?.seat === 2 || g.b?.seat === 2));
    expect(theirs.every((g) => g.skipped)).toBe(true);
    await playOn(ctx);
    books(ctx);
  }, 120_000);

  it('only the organizer marks; nothing before the night card shows', async () => {
    const ctx = await world(10, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS - 40 * MIN;
    const team = (await night(ctx)).v.teams[0];
    const early = await tap(ctx, { action: 'late', unit: team.id });
    expect(early.status).toBe(409);
    ctx.app.now = START_MS - 20 * MIN;
    expect((await tap(ctx, { action: 'late', unit: team.id })).status).toBe(200);
    // A player's phone cannot reach the organizer's taps.
    const phone = await playerPhone(ctx, team.players[1].name);
    const r = await phone.call('POST', `/api/admin/tournament/${ctx.tid}/games`, { action: 'here', unit: team.id });
    expect([401, 403]).toContain(r.status);
    // Nothing is ever marked automatically: the night plays on with the mark open until a tap closes it.
    ctx.app.now = START_MS + 60 * MIN;
    expect((await night(ctx)).v.late.now.length).toBe(1);
  }, 60_000);
});

describe('zip 119: Americano with a late player', () => {
  for (const size of [8, 10]) {
    it(`${size} players: the late player's games wait, partners unchanged, They're here, every game once`, async () => {
      const ctx = await world(size, { format: 'americano' });
      ctx.app.now = START_MS + MIN;
      const before = await night(ctx);
      const pairs = (g: any) => [g.a.ids.join('+'), g.b.ids.join('+')].sort().join('|');
      const planned = new Map(before.games.map((g) => [g.num, pairs(g)]));
      const firstGame = before.games.find((g) => g.status === 'playing')!;
      const lateId = firstGame.a.ids[0];
      const lateName = firstGame.a.names[0];
      expect((await tap(ctx, { action: 'late', unit: lateId })).status).toBe(200);
      const n = await night(ctx);
      expect(n.v.late.now).toMatchObject([{ unit: lateId, players: [lateName] }]);
      expect(n.games.find((g) => g.num === firstGame.num)).toMatchObject({ held: true, status: 'later' });
      const mine = await card(ctx, lateName);
      expect(mine.day.lateCard).toMatchObject({ me: true, kicker: 'Round 1 · Running late', title: 'Your game waits for you' });
      const partner = firstGame.a.names[1];
      const pCard = await card(ctx, partner);
      if (!pCard.day.rounds.some((x: any) => x.onNow)) expect(pCard.day.lateCard).toMatchObject({ me: false, title: `Waiting on ${lateName}` });
      expect(pCard.day.rounds.find((x: any) => x.num === firstGame.num).late).toBe(true);
      let here = false;
      await playOn(ctx, {
        at: async () => {
          if (!here && ctx.app.now >= START_MS + 18 * MIN) {
            expect((await tap(ctx, { action: 'here', unit: lateId })).status).toBe(200);
            here = true;
          }
        },
      });
      // Who plays whom never changed.
      const after = await night(ctx);
      for (const g of after.games) if (planned.has(g.num)) expect(pairs(g)).toBe(planned.get(g.num));
      books(ctx);
    }, 120_000);
  }
});
