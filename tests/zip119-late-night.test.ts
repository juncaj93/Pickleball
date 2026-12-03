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
  return {
    t,
    v,
    games: v.games as any[],
    courts: (v.courtsNow ?? []) as {
      court: number;
      num: number | null;
      last: number | null;
      waiting?: number;
    }[],
  };
}
const tap = (ctx: World, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, body);
async function score(ctx: World, name: string, num: number, mine: number, theirs: number) {
  const phone = await playerPhone(ctx, name);
  const t = (await phone.call('GET', '/api/group')).data.tournament;
  const key = t?.day?.rounds?.find((r: any) => r.num === num)?.key;
  return phone.call('POST', '/api/tournament/game', {
    tournamentId: ctx.tid,
    num,
    action: 'score',
    mine,
    theirs,
    ...(key ? { key } : {}),
  });
}

/**
 * Plays the night from now: every game on a court ends after its length and is scored by a player in it. `at(step)` runs before each step (marks
 * taps there). Returns the order games went on. At every step: nobody on two courts, no held game on a court.
 */
async function playOn(
  ctx: World,
  opts: {
    at?: (step: number, n: Awaited<ReturnType<typeof night>>) => Promise<void>;
    len?: (court: number) => number;
  } = {},
) {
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
      const body =
        tie.mode === 'wheel'
          ? { action: 'spin', key: tie.key }
          : {
              action: 'pick',
              key: tie.key,
              seat: tie.teams.find((x: any) => !tie.picks.includes(x.seat)).seat,
              picks: tie.picks,
            };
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
      expect(
        games.some((g) => g.held),
        `step ${step}: a court waits only for a late team`,
      ).toBe(true);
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
    expect(lateCard.day.lateCard).toMatchObject({
      me: true,
      kicker: 'Round 1 · Running late',
      title: 'Your game waits for you',
    });
    expect(lateCard.day.lateCard.sub).toMatch(/^Next: vs .+\.$/);
    const oppCard = await card(ctx, opp.players[0].name);
    expect(oppCard.day.lateCard).toBeUndefined();
    const oppRows = oppCard.day.games as any[];
    expect(oppRows.find((g) => g.num === r1c2.num)).toMatchObject({
      late: true,
      state: 'later',
    });
    expect(oppRows.find((g) => g.num === c2.num)).toMatchObject({
      state: 'next',
      onNow: true,
    });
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
    const pins = (
      ctx.app.db.raw.prepare("SELECT num, claim_at FROM tournament_games WHERE tournament_id = ? AND claim_at LIKE 'on:%'").all(ctx.tid) as {
        num: number;
        claim_at: string;
      }[]
    )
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
      expect(n.games.find((g) => g.num === firstGame.num)).toMatchObject({
        held: true,
        status: 'later',
      });
      const mine = await card(ctx, lateName);
      expect(mine.day.lateCard).toMatchObject({
        me: true,
        kicker: 'Round 1 · Running late',
        title: 'Your game waits for you',
      });
      const partner = firstGame.a.names[1];
      const pCard = await card(ctx, partner);
      if (!pCard.day.rounds.some((x: any) => x.onNow))
        expect(pCard.day.lateCard).toMatchObject({
          me: false,
          title: `Waiting on ${lateName}`,
        });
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

describe('zip 119: Might be late (before the night)', () => {
  const pairsOf = (gs: any[]) =>
    gs
      .filter((g) => g.stage === 'pool')
      .map((g) => [g.a.seat, g.b.seat].sort().join('v'))
      .sort();
  const sitterOf = (gs: any[], round: number) =>
    [1, 2, 3, 4, 5].find((s) => !gs.some((g) => g.stage === 'pool' && g.round === round && (g.a.seat === s || g.b.seat === s)));

  it('5 teams: the tagged team sits Round 1, a second tag sits Round 2, who plays whom never changes, untag puts it back', async () => {
    const ctx = await world(10, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS - 3 * 3_600_000;
    let d = (await adminTour(ctx)).day;
    const planned = pairsOf(d.games);
    expect(d.maybe).toEqual({ can: true, tagged: [] });
    expect(sitterOf(d.games, 1)).toBe(5);
    const tsg = d.teams.find((x: any) => x.seat === 2);
    const kc = d.teams.find((x: any) => x.seat === 3);
    {
      const rr = await tap(ctx, { action: 'maybe', unit: tsg.id });
      expect(rr.status, rr.text).toBe(200);
    }
    d = (await adminTour(ctx)).day;
    expect(d.maybe.tagged).toEqual([{ unit: tsg.id, words: 'sits first' }]);
    expect(sitterOf(d.games, 1)).toBe(2);
    expect(pairsOf(d.games)).toEqual(planned);
    expect(d.games.map((g: any) => g.num)).toEqual([...d.games.map((g: any) => g.num)].sort((a: number, b: number) => a - b));
    expect((await tap(ctx, { action: 'maybe', unit: kc.id })).status).toBe(200);
    d = (await adminTour(ctx)).day;
    expect(d.maybe.tagged).toEqual([
      { unit: tsg.id, words: 'sits first' },
      { unit: kc.id, words: 'sits Round 2' },
    ]);
    expect([sitterOf(d.games, 1), sitterOf(d.games, 2)]).toEqual([2, 3]);
    expect(pairsOf(d.games)).toEqual(planned);
    // The players' cards follow (Third Shot Gang's Round 1 is a Break).
    const c = await card(ctx, tsg.players[0].name);
    expect(c.day.breaks?.[0]?.round).toBe(1);
    // Untag both: the planned order again.
    await tap(ctx, { action: 'maybe', unit: tsg.id });
    await tap(ctx, { action: 'maybe', unit: kc.id });
    d = (await adminTour(ctx)).day;
    expect([1, 2, 3, 4, 5].map((r) => sitterOf(d.games, r))).toEqual([5, 4, 3, 2, 1]);
    // Once the night starts: no chips, and a tap is refused.
    await tap(ctx, { action: 'maybe', unit: tsg.id });
    ctx.app.now = START_MS + 60_000;
    d = (await adminTour(ctx)).day;
    expect(d.maybe).toBeUndefined();
    expect(sitterOf(d.games, 1)).toBe(2);
    expect((await tap(ctx, { action: 'maybe', unit: kc.id })).status).toBe(409);
    // The night plays through with the tagged order.
    await playOn(ctx);
    books(ctx);
  }, 120_000);

  it('4 teams: every team plays every round, no chip', async () => {
    const ctx = await world(8, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS - 3 * 3_600_000;
    const d = (await adminTour(ctx)).day;
    expect(d.maybe).toBeUndefined();
    expect((await tap(ctx, { action: 'maybe', unit: d.teams[0].id })).status).toBe(409);
  }, 60_000);

  for (const size of [9, 10]) {
    it(`Americano ${size} players: the tagged player sits first, partners and opponents unchanged`, async () => {
      const ctx = await world(size, { format: 'americano' });
      ctx.app.now = START_MS - 3 * 3_600_000;
      let r = (await adminTour(ctx)).rounds;
      expect(r.maybe).toEqual({ can: true, tagged: [] });
      const key = (g: any) => [g.a.ids.slice().sort().join('+'), g.b.ids.slice().sort().join('+')].sort().join('|');
      const planned = r.games.map(key).sort();
      const sitsOf = (rr: any) => new Map(rr.sits.map((s: any) => [s.round, s.names]));
      // A player who does not sit Round 1 now. Some players' first sit cannot move without breaking a rule of the night's order (about 1 in
      // 4 at 10 players, the night is random): their chip says "no sit to give" and nothing moves; untag and try the next one.
      const first = sitsOf(r).get(1) as string[];
      const sitsBefore = JSON.stringify(r.sits);
      let p: any = null;
      for (const x of r.players.filter((y: any) => !first.includes(y.name))) {
        expect((await tap(ctx, { action: 'maybe', unit: x.id })).status).toBe(200);
        r = (await adminTour(ctx)).rounds;
        if (r.maybe.tagged[0].words === 'sits first') {
          p = x;
          break;
        }
        expect(r.maybe.tagged).toEqual([{ unit: x.id, words: 'no sit to give' }]);
        expect(JSON.stringify(r.sits)).toBe(sitsBefore);
        expect((await tap(ctx, { action: 'maybe', unit: x.id })).status).toBe(200);
      }
      expect(p).not.toBeNull();
      expect(r.maybe.tagged).toEqual([{ unit: p.id, words: 'sits first' }]);
      expect((sitsOf(r).get(1) as string[]).includes(p.name)).toBe(true);
      expect(r.games.map(key).sort()).toEqual(planned);
      // Nobody sits more rounds in a row than the plan allows (2).
      const rounds = [...sitsOf(r).entries()].sort((a: any, b: any) => a[0] - b[0]).map((x: any) => x[1] as string[]);
      for (const name of r.players.map((x: any) => x.name)) {
        let run = 0;
        for (const s of rounds) {
          run = s.includes(name) ? run + 1 : 0;
          expect(run).toBeLessThanOrEqual(2);
        }
      }
      // The night is played in that order; rows are written as shown.
      ctx.app.now = START_MS + 60_000;
      expect((await adminTour(ctx)).rounds.maybe).toBeUndefined();
      await playOn(ctx);
      const after = (await adminTour(ctx)).rounds;
      expect((sitsOf(after).get(1) as string[]).includes(p.name)).toBe(true);
      books(ctx);
    }, 120_000);
  }
});

describe('zip 119 review: two taps at once', () => {
  it('two Might be late taps on the same team at the same moment: one wins, the rows keep their numbers 1 to 12', async () => {
    const ctx = await world(10, { format: 'doubles' });
    await draftAndPublish(ctx);
    ctx.app.now = START_MS - 3 * 3_600_000;
    const d0 = (await adminTour(ctx)).day;
    const tsg = d0.teams.find((x: any) => x.seat === 2);
    const db = (ctx.app as any).db;
    const orig = db.batch.bind(db);
    let release: (() => void) | null = null;
    let n = 0;
    // Hold the first tap's batch until the second tap's batch has run: both read the same (untagged) night.
    db.batch = async (stmts: any[]) => {
      const isMaybe = stmts.length > 1 && JSON.stringify(stmts.map((s: any) => s.sql ?? s.query ?? s.statement ?? '')).includes('100000');
      if (isMaybe) {
        n++;
        if (n === 1) await new Promise<void>((r) => (release = r));
        else if (release) {
          const res = await orig(stmts);
          (release as () => void)();
          return res;
        }
      }
      return orig(stmts);
    };
    const [a, b] = await Promise.all([tap(ctx, { action: 'maybe', unit: tsg.id }), tap(ctx, { action: 'maybe', unit: tsg.id })]);
    db.batch = orig;
    expect(n).toBe(2);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const nums = (db.raw.prepare('SELECT num FROM tournament_games WHERE tournament_id = ? ORDER BY num').all(ctx.tid) as { num: number }[]).map((x) => x.num);
    expect(nums).toEqual(Array.from({ length: nums.length }, (_, i) => i + 1));
    const d = (await adminTour(ctx)).day;
    expect(d.maybe.tagged.map((x: any) => x.words)).toEqual(['sits first']);
    expect(d.games.filter((g: any) => g.stage === 'pool' && g.round === 1).flatMap((g: any) => [g.a?.name, g.b?.name])).not.toContain(tsg.name);
  });
});

describe('zip 119 review: Americano Not coming before Player left opens', () => {
  it('marked 20 minutes before the start: Not coming says when it opens and changes nothing; 15 minutes before, it works', async () => {
    const ctx = await world(10, { format: 'americano' });
    ctx.app.now = START_MS - 20 * MIN;
    const who = (await night(ctx)).v.late.choices[0].unit;
    expect((await tap(ctx, { action: 'late', unit: who })).status).toBe(200);
    const early = await tap(ctx, { action: 'notComing', unit: who });
    expect(early.status).toBe(409);
    expect(early.text).toContain('Not coming opens 15 minutes before the start');
    expect((await night(ctx)).v.late.now.map((x: any) => x.unit)).toEqual([who]);
    ctx.app.now = START_MS - 14 * MIN;
    expect((await tap(ctx, { action: 'notComing', unit: who })).status).toBe(200);
    expect((await night(ctx)).v.late.now).toEqual([]);
  });
});

describe('zip 119: past the end time with a team still late', () => {
  for (const format of ['doubles', 'americano'] as const) {
    it(`${format}: the amber line stays (They are here, Not coming work); nobody new can be marked`, async () => {
      const ctx = await world(10, { format });
      if (format === 'doubles') await draftAndPublish(ctx);
      ctx.app.now = START_MS + MIN;
      const n = await night(ctx);
      const [first, second] = n.v.late.choices.map((x: any) => x.unit);
      expect((await tap(ctx, { action: 'late', unit: first })).status).toBe(200);
      ctx.app.now = START_MS + 5 * 60 * MIN;
      const after = await night(ctx);
      expect(after.v.over).toBe(true);
      expect(after.v.late.now.map((x: any) => x.unit)).toEqual([first]);
      expect(after.v.late.choices).toEqual([]);
      const again = await tap(ctx, { action: 'late', unit: second });
      expect(again.status).toBe(409);
      expect(again.text).toContain('The night is over');
      expect((await tap(ctx, { action: 'here', unit: first })).status).toBe(200);
      expect((await night(ctx)).v.late).toBeUndefined();
      books(ctx);
    }, 60_000);
  }
});
