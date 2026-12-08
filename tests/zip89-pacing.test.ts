import { describe, expect, it } from 'vitest';
import { bonusRound, type PlayedGame } from '../shared/americanoSchedule';
import { BONUS_SPARE, PACE_FLOOR, measuredPace, paceForCheck, pacing, type PaceInput } from '../shared/smartPacing';
import { END_BUFFER, evenGames, nightPlan, ROUND_MINUTES, TIE_MINUTES } from '../shared/tournamentPlan';
import { playerPhone } from './harness';
import { adminTour, awards, card, draftAndPublish, START_MS, world } from './zip58-world';
import { allThree, call, night, playPaced, sc, score } from './zip89-world';

// Zip 89 (🎾89.smart pacing): the honest base plan, the live pace, the bonus offer and what a bonus is (both styles), on the pure rules and on the
// real server. The whole-night simulations at 12, 15, 20 and 25 minutes a game are tests/zip89-pacing-sim.test.ts.

const START = 19 * 60 + 30;
const base = (over: Partial<PaceInput> = {}): PaceInput => ({
  rounds: [1, 2, 3, 4, 5, 6].map((round) => ({ round, planned: true, done: false })),
  startMin: START,
  endMin: START + 150,
  nowMin: START,
  kind: 'round',
  started: true,
  over: false,
  paused: false,
  behind: false,
  leftOpen: false,
  ...over,
});
const doneUpTo = (k: number, each: number) => [1, 2, 3, 4, 5, 6].map((round) => ({ round, planned: true, done: round <= k, ...(round <= k ? { doneAt: START + round * each } : {}) }));

describe('zip 89: the base plan (one place for the numbers)', () => {
  it('Zip 118: 16 / 13 / 10 minutes a round (Zip 89 to 105: 20 / 16 / 13), 20 minutes kept free, a tie game 7', () => {
    expect(ROUND_MINUTES).toEqual({ 11: 16, 9: 13, 7: 10 });
    expect(END_BUFFER).toBe(20);
    expect(BONUS_SPARE).toBe(END_BUFFER);
    expect(TIE_MINUTES).toBe(7);
  });
  it('Dec 1 (10 players, 2 courts, 2.5 hours): Locked doubles 5 round robin rounds to 11 + the semifinals + Final and 3rd place; Americano 7 rounds to 11', () => {
    // Zip 118: 10 minutes of warm-up, then the rounds: Locked doubles done 9:40 PM (the semifinals built in), Americano 9:32 PM. Someone sits
    // every round: no breaks.
    const ld = nightPlan(10, 2, 150, 'doubles');
    expect([ld.doubles!.poolRounds, ld.doubles!.playoffRounds, ld.doubles!.third, ld.gameTo, ld.rounds, ld.minutesUsed, ld.fits, ld.breaks]).toEqual([5, 1, true, 11, 7, 130, true, 0]);
    const am = nightPlan(10, 2, 150, 'americano');
    // Zip 139 (even games): 10 on 2 courts level out every 5 rounds, so 5 rounds to 11 (4 games each), done 9:00 PM (was 7 rounds, 9:32 PM).
    expect([am.rounds, am.gameTo, am.minutesUsed, am.fits, am.breaks]).toEqual([5, 11, 90, true, 0]);
  });
  it('Dec 1 for 8 to 12 locked in: every plan done at least 20 minutes before 10 PM with the warm-up; breaks only when nobody sits', () => {
    // [players, style, rounds, to, breaks, minutes from 7:30 to the planned end]
    // Zip 118 (16 minute rounds).
    const want: [number, 'doubles' | 'americano', number, number, number, number][] = [
      [8, 'doubles', 5, 11, 2, 108],
      [8, 'americano', 6, 11, 2, 116],
      [9, 'americano', 7, 11, 0, 122],
      [10, 'doubles', 7, 11, 0, 130],
      [10, 'americano', 5, 11, 0, 90], // Zip 139: even games (was 7 rounds, 122)
      [11, 'americano', 7, 11, 0, 122],
      [12, 'doubles', 5, 11, 0, 98],
      [12, 'americano', 6, 11, 0, 106], // Zip 139: even games (was 7 rounds, 122)
    ];
    // Alex, "build in what fits": 8 and (Zip 118) 10 Locked doubles get their semifinals in the plan; 12 (pools) has them anyway.
    for (const n of [8, 10]) expect(nightPlan(n, 2, 150, 'doubles').builtIn).toEqual({ semis: true, bestOf3: false });
    expect(nightPlan(12, 2, 150, 'doubles').builtIn).toEqual({ semis: false, bestOf3: false });
    for (const [n, style, rounds, to, breaks, used] of want) {
      const p = nightPlan(n, 2, 150, style);
      expect([p.rounds, p.gameTo, p.breaks, p.minutesUsed], `${n} ${style}`).toEqual([rounds, to, breaks, used]);
      expect(150 - p.minutesUsed).toBeGreaterThanOrEqual(20);
    }
    // Nobody sits: 8 Americano on 2 courts and 4 teams on 2 courts; 9 or 10 on 2 courts and 6 on 1 court sit.
    expect([8, 9, 10].map((n) => nightPlan(n, 2, 150, 'americano').noSit)).toEqual([true, false, false]);
    expect(nightPlan(8, 2, 150, 'doubles').noSit).toBe(true);
    expect(nightPlan(6, 1, 150, 'americano').noSit).toBe(false);
  });
  it('Zip 118: only one size (Americano 9 on 1 court for 3 hours) plays fewer rounds or shorter games than the plan before Zip 89 (Zip 89: three)', () => {
    const shorter: string[] = [];
    const evenCut: string[] = [];
    const old = { 11: 23, 9: 19, 7: 16 } as const;
    for (const style of ['doubles', 'americano'] as const)
      for (const c of [1, 2])
        for (const m of [120, 150, 180])
          for (let n = 6; n <= 16; n++) {
            const now = nightPlan(n, c, m, style);
            // The old plan, the same rules with 23 / 19 / 16 and 10 minutes kept free.
            const budget = m - 10; // the old plan: 10 minutes kept free, no warm-up
            let was: { rounds: number; gameTo: number };
            if (now.doubles) {
              const s = now.doubles;
              const len = ([11, 9, 7] as const).find((l) => s.poolRounds * old[l] + s.playoffRounds * 23 <= budget) ?? 7;
              was = { rounds: s.poolRounds + s.playoffRounds, gameTo: len };
            } else {
              const on = now.onCourt!;
              const at = (l: 11 | 9 | 7) => Math.floor(budget / old[l]);
              const len = ([11, 9, 7] as const).find((l) => (at(l) * on) / n >= 4) ?? 7;
              was = { rounds: at(len), gameTo: len };
            }
            // Zip 139: an Americano night that gave up up to 2 rounds for even games is counted apart (evenCut).
            if (now.rounds < was.rounds || now.gameTo < was.gameTo) (now.even && !evenGames(was.rounds, now.onCourt ?? 0, n) ? evenCut : shorter).push(`${now.style} ${n} ${c} ${m}`);
          }
    // Zip 139: 9 on 1 court for 3 hours now plays 9 rounds, an even count, so it moves to the even-games list; nothing else is shorter.
    expect([...new Set(shorter)].sort()).toEqual([]);
    expect(evenCut).toContain('americano 9 1 180');
  });
});

describe('zip 89: the pace and the offer (pure)', () => {
  it('the old measure (kept for its own tests; the servers read nightPace since Zip 118): the average round from the real start, never under 12 minutes', () => {
    expect(measuredPace(doneUpTo(0, 15), START).pace).toBeNull();
    expect(measuredPace(doneUpTo(2, 15), START)).toMatchObject({ done: 2, pace: 15 });
    expect(measuredPace(doneUpTo(2, 10), START).pace).toBe(PACE_FLOOR);
    // A round to 9 counts against its own table time (13): 13 minutes for it is a 16 minute pace for a round to 11.
    expect(measuredPace([{ round: 1, planned: true, done: true, doneAt: START + 13, minutes: 13 }], START).pace).toBeCloseTo(16);
    // Rounds after a round still open do not count yet.
    const gap = [{ round: 1, planned: true, done: true, doneAt: START + 15 }, { round: 2, planned: true, done: false }, { round: 3, planned: true, done: true, doneAt: START + 30 }];
    expect(measuredPace(gap, START).done).toBe(1);
  });
  it('offers after a fast round when the rest + the bonus ends 20 + 5 minutes early; nothing when it would not (Zip 118 numbers)', () => {
    // 15 a round (16 at the table): Round 1 done at 7:45, 5 left x 15 = 75, the bonus round at the table's 16 at least: 9:16 PM.
    const fast = pacing(base({ rounds: doneUpTo(1, 15), nowMin: START + 15 }));
    expect(fast.offer).toEqual({ kind: 'round', key: 'round:1:6' });
    expect(fast.finishWithBonus).toBe(START + 106);
    // 20 a round: 20 + 5 x 20 + 20 = 140 > 125: no offer.
    expect(pacing(base({ rounds: doneUpTo(1, 20), nowMin: START + 20 })).offer).toBeNull();
    // Over 16 a round, everything at the night's speed: 7 rounds' worth must end by 125 minutes (150 - 20 kept free - 5 margin).
    const edge = (each: number) => pacing(base({ rounds: doneUpTo(1, each), nowMin: START + each })).offer;
    expect(edge(124.9 / 7)).not.toBeNull();
    expect(edge(125.1 / 7)).toBeNull();
  });
  it('Zip 118: the pace from the whole night: start to now (Round 1 at 15, nothing more by 50 minutes: 50 a round): no offer', () => {
    const late = pacing(base({ rounds: doneUpTo(1, 15), nowMin: START + 50 }));
    expect(late.pace).toBeCloseTo(50, 6);
    expect(late.offer).toBeNull();
  });
  it('never inside the last 2 planned rounds (a bonus round is never counted as planned)', () => {
    expect(pacing(base({ rounds: doneUpTo(4, 14), nowMin: START + 56 })).offer).not.toBeNull();
    expect(pacing(base({ rounds: doneUpTo(5, 14), nowMin: START + 70 })).offer).toBeNull();
    const withBonus = [...doneUpTo(5, 14), { round: 7, planned: false, done: false }, { round: 8, planned: false, done: false }];
    expect(pacing(base({ rounds: withBonus, nowMin: START + 70 })).plannedLeft).toBe(1);
    expect(pacing(base({ rounds: withBonus, nowMin: START + 70 })).offer).toBeNull();
  });
  it('no offer while paused, behind, mid Player left, not started, over, with no bonus left, or before a new round is scored after the last bonus', () => {
    const r = doneUpTo(2, 14);
    const at = { rounds: r, nowMin: START + 28 };
    expect(pacing(base(at)).offer).not.toBeNull();
    for (const over of [{ paused: true }, { behind: true }, { leftOpen: true }, { started: false }, { over: true }, { kind: null }] as Partial<PaceInput>[])
      expect(pacing(base({ ...at, ...over })).offer, JSON.stringify(over)).toBeNull();
    // A bonus added after Round 2 was in: no new offer until Round 3 is in.
    expect(pacing(base({ ...at, lastBonusAt: START + 29 })).offer).toBeNull();
    expect(pacing(base({ rounds: doneUpTo(3, 14), nowMin: START + 42, lastBonusAt: START + 29 })).offer).not.toBeNull();
  });
  it('the Time check: the night\u2019s pace with a bonus in it; the table on a night on time or ahead (Zip 118: from now); a slow night eased in over 2 rounds', () => {
    expect(paceForCheck(false, null)).toBeUndefined();
    expect(paceForCheck(false, 15)).toBe(16);
    expect(paceForCheck(true, 15)).toBe(15);
    expect(paceForCheck(false, 24, 3)).toBe(24);
    expect(paceForCheck(false, 26, 1)).toBe(21);
    expect(paceForCheck(false, 24, 2)).toBe(24);
    expect(paceForCheck(false, 55, 0)).toBeUndefined();
  });
});

describe('zip 89: the Americano bonus round (pure)', () => {
  it('nobody left: the saved pattern’s next round (fair sits, new partners); someone left: a fair round of the players still in', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `p${i}`);
    const played: PlayedGame[] = [];
    // Build 6 rounds the same way the night does, then ask for the 7th and an 8th.
    for (let r = 0; r < 8; r++) {
      const next = bonusRound(played, ids, new Set(), 2, 'tour1');
      expect(next).toHaveLength(2);
      const on = new Set(next!.flatMap((g) => [...g.a, ...g.b]));
      expect(on.size).toBe(8);
      next!.forEach((g) => played.push({ round: r + 1, court: g.court, a: g.a, b: g.b, skipped: false }));
    }
    // 8 rounds of 10 players, 8 on court: everyone sat once or twice, nobody twice before everyone once (sits differ by at most 1).
    const sits = ids.map((id) => [1, 2, 3, 4, 5, 6, 7, 8].filter((r) => !played.some((g) => g.round === r && [...g.a, ...g.b].includes(id))).length);
    expect(Math.max(...sits) - Math.min(...sits)).toBeLessThanOrEqual(1);
    // With one player gone: only the 9 still in, 8 on court, the least-sat one sits.
    const gone = new Set(['p0']);
    const after = bonusRound(played, ids, gone, 2, 'tour1')!;
    const on = after.flatMap((g) => [...g.a, ...g.b]);
    expect(on).not.toContain('p0');
    expect(new Set(on).size).toBe(8);
    // Fewer than 4 still in: no round.
    expect(bonusRound(played, ids, new Set(ids.slice(0, 7)), 2, 'tour1')).toBeNull();
  });
});

describe('zip 89: Americano on the real server (10 players, the Dec 1 night)', () => {
  it('a fast night offers Add a round after Round 1; a stale key is refused; Yes adds Round 7 at once; one bonus per scored round', async () => {
    const ctx = await world(10, { format: 'americano' });
    // 10 minutes a game (Zip 118: a 16 minute plan; at 13 the night runs about on plan): stop as soon as the offer shows.
    await playPaced(ctx, 10, false, ({ v }) => !!v.bonus);
    let { v } = await night(ctx);
    expect(v.bonus).toMatchObject({ kind: 'round' });
    // Zip 139: 10 on 2 courts plans 5 rounds (even games); a 6th leaves some with one game more, and the offer says so first.
    expect(v.plannedRounds).toBe(5);
    expect(v.bonus.games).toBe('Some players will play one game more.');
    // Players never see an offer (it is the organizer's).
    const phone = await card(ctx, 'Blair');
    expect(JSON.stringify(phone)).not.toContain('"bonus"');
    expect((await call(ctx, { action: 'bonus', key: 'round:0:7' })).status).toBe(409);
    const ok = await call(ctx, { action: 'bonus', key: v.bonus.key });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.data.round).toBe(6);
    // The same tap again (a second phone) is refused; no second offer before another round is in.
    expect((await call(ctx, { action: 'bonus', key: v.bonus.key })).status).toBe(409);
    ({ v } = await night(ctx));
    expect(v.bonus).toBeUndefined();
    expect(Math.max(...v.games.map((g: any) => g.round))).toBe(6);
    // Round 6: 8 on court, two sit; the bars and the players' phones include it.
    const r7 = v.games.filter((g: any) => g.round === 6);
    expect(r7).toHaveLength(2);
    expect(v.sits.find((s: any) => s.round === 6).names).toHaveLength(2);
    const mine = await card(ctx, r7[0].a.names[0]);
    expect(mine.day.rounds.some((r: any) => r.round === 6)).toBe(true);
    expect(mine.day.progress.total).toBe(6);
  }, 60_000);
  it('the offer goes when the window closes; paused: none; a whole night with every offer taken: books zero, the reveal credits once', async () => {
    const ctx = await world(10, { format: 'americano' });
    await playPaced(ctx, 10, false, ({ v }) => !!v.bonus);
    expect((await call(ctx, { action: 'pause' })).status).toBe(200);
    expect((await night(ctx)).v.bonus).toBeUndefined();
    expect((await call(ctx, { action: 'resume' })).status).toBe(200);
    expect((await night(ctx)).v.bonus).toBeTruthy();
    // Ignored: the next rounds go by; with 1 round left to play (after Round 6 of 7) none.
    await playPaced(ctx, 13, false, ({ v }) => v.games.filter((g: any) => g.round <= 6).every((g: any) => g.status === 'done'), false);
    expect((await night(ctx)).v.bonus).toBeUndefined();
    const run = await playPaced(ctx, 13, true, undefined, false);
    const t = await adminTour(ctx);
    const before = ctx.app.db.raw.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE reason LIKE 'tour:%'").get() as any;
    expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
    await awards(ctx, { action: 'end', seen: t.end.seen });
    const after = ctx.app.db.raw.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE reason LIKE 'tour:%'").get() as any;
    expect([after.n - before.n, after.c - before.c]).toEqual([2, 1400 + 700]);
    allThree(ctx);
    expect(run.offers).toHaveLength(0);
  }, 60_000);
});

describe('zip 89: Locked doubles on the real server', () => {
  it('10 players (5 teams, 2 hours 20, the semis do not fit the plan): Zip 118: a fast night is offered one more round robin round FIRST (the playoffs are the last offers); Yes puts it before the Final', async () => {
    const ctx = await world(10, { format: 'doubles', minutes: 140 });
    await draftAndPublish(ctx);
    await playPaced(ctx, 10, false, ({ v }) => !!v.bonus);
    let { v } = await night(ctx);
    expect(v.bonus.kind).toBe('round');
    const before = v.games.map((g: any) => `${g.num}:${g.stage}:${g.round}`);
    expect(before.slice(-2)).toEqual(['11:final:6', '12:third:6']);
    expect((await call(ctx, { action: 'bonus', key: v.bonus.key })).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.games.slice(-4).map((g: any) => `${g.num}:${g.stage}:${g.round}`)).toEqual(['11:pool:6', '12:pool:6', '13:final:7', '14:third:7']);
    allThree(ctx);
  }, 120_000);
  it('8 players on 1 court, 3 hours (no extra round on 1 court): a fast night is offered the Final best of 3, played to 1-1 and game 3', async () => {
    // Zip 118: on 2 courts one more round comes first while it fits, so the best of 3 is offered where no round can be (1 court).
    const ctx = await world(8, { format: 'doubles', minutes: 180, courts: 1 });
    await draftAndPublish(ctx);
    let { v } = await night(ctx);
    await playPaced(ctx, 10, false, ({ v }) => !!v.bonus);
    ({ v } = await night(ctx));
    expect(v.bonus.kind).toBe('bestOf3');
    expect((await call(ctx, { action: 'bonus', key: v.bonus.key })).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.bestOf3).toEqual({ wins: [0, 0], winner: null });
    // Game 3 is not part of the night until 1-1.
    expect(v.games.filter((g: any) => g.stage === 'final').map((g: any) => g.finalGame)).toEqual([1, 2]);
    // Play to the Final and score it 1-1, then game 3.
    await playPaced(ctx, 10, false, ({ v }) => v.games.some((g: any) => g.stage === 'final' && g.finalGame === 1 && g.started), false);
    ({ v } = await night(ctx));
    const g1 = v.games.find((g: any) => g.finalGame === 1);
    const g1Names = sc(g1);
    expect((await score(ctx, g1Names.a[0], g1.num, 11, 7)).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.bestOf3).toEqual({ wins: [1, 0], winner: null });
    expect((await adminTour(ctx)).end ?? null).toBeNull();
    const g2 = v.games.find((g: any) => g.finalGame === 2);
    expect(g2.started).toBe(true);
    expect((await score(ctx, g1Names.a[0], g2.num, 8, 11)).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.bestOf3).toEqual({ wins: [1, 1], winner: null });
    const g3 = v.games.find((g: any) => g.finalGame === 3);
    expect(g3.started).toBe(true);
    // The finalists' phones: "Final · Game 3", the one alert for the series.
    const phone = await card(ctx, g1Names.b[0]);
    expect(phone.day.games.map((g: any) => g.label)).toContain('Final · Game 3');
    expect(phone.day.finalAlert.title).toBe('You’re in the Final! Best of 3 games to 11.');
    expect((await score(ctx, g1Names.b[0], g3.num, 11, 9)).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.bestOf3).toEqual({ wins: [1, 2], winner: 'b' });
    // Finish the 3rd place game; End: the series winner is the champion, credit once, books zero; money unchanged by the bonus.
    await playPaced(ctx, 10, false, undefined, false);
    const t = await adminTour(ctx);
    expect(t.end).toBeTruthy();
    // The best of 3 winner is the Final's winner: 1st on the End card's standings (the board players get) and the pick for the medal and credit.
    expect(t.end.standings[0]).toMatchObject({ name: g2.b.name, medal: true });
    expect(JSON.stringify(t.end.first)).toContain(g2.b.name);
    expect(t.end.second ? JSON.stringify(t.end.second) : g2.a.name).toContain(g2.a.name);
    expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
    allThree(ctx);
  }, 120_000);
  it('8 players (4 teams) on 2.5 hours, the Dec 1 night: semifinals built in from the start; a single Final; Zip 92: the only offer is one more round robin round', async () => {
    const ctx = await world(8, { format: 'doubles', minutes: 150 });
    await draftAndPublish(ctx);
    expect((await night(ctx)).v.games.filter((g: any) => g.stage === 'semi')).toHaveLength(2);
    const run = await playPaced(ctx, 12);
    // A best of 3 needs 3 planned rounds still to play: never on 3 round robin rounds. Zip 92: one more round robin round instead (Zip 118: as
    // often as it fits).
    expect(run.offers.length).toBeGreaterThanOrEqual(1);
    expect(run.offers.every((o: any) => (o.kind ?? o) === 'round')).toBe(true);
    const { v } = await night(ctx);
    expect(v.games.filter((g: any) => g.stage === 'semi')).toHaveLength(2);
    expect(v.bestOf3).toBeUndefined();
    allThree(ctx);
  }, 60_000);
  // Zip 92: 12 and 14 play Americano now (shared/tournament.ts playsAmericano: their pools have a group of three), so the groups nights here
  // are 16 players (two groups of 4: 6 pool rounds, then the semifinals, then the Final and 3rd place).
  it('16 players (groups of 4) on 2.5 hours: never a best of 3 (it needs 3 planned rounds still to play after a round is in); Zip 118: one more game in each group instead; Zip 92: 12 and 14 play Americano', async () => {
    const ctx = await world(16, { format: 'doubles' });
    await draftAndPublish(ctx);
    const run = await playPaced(ctx, 10);
    expect(run.offers.every((o: any) => o.kind === 'round')).toBe(true);
  }, 60_000);
  // Zip 92: 16, not 14; at 16 the best of 3 Final fits from 4 hours (3.5 hours plays the pools to 11 with a single Final).
  it('16 players (groups) on 4 hours: the best of 3 Final fits the plan, so it is built in from the start (no best of 3 offer)', async () => {
    const ctx = await world(16, { format: 'doubles', minutes: 240 });
    await draftAndPublish(ctx);
    // Zip 118: it fits from 3.5 hours (Zip 92: 4).
    expect(nightPlan(16, 2, 180, 'doubles').builtIn).toEqual({ semis: false, bestOf3: false });
    expect(nightPlan(16, 2, 210, 'doubles').builtIn).toEqual({ semis: false, bestOf3: true });
    expect(nightPlan(16, 2, 240, 'doubles').builtIn).toEqual({ semis: false, bestOf3: true });
    const run = await playPaced(ctx, 12);
    expect(run.offers.every((o: any) => o.kind === 'round')).toBe(true);
    const { v, t } = await night(ctx);
    const fin = v.games.filter((g: any) => g.stage === 'final');
    // The simulation's scores: side a wins games whose number is not a multiple of 3.
    expect(fin.length).toBeGreaterThanOrEqual(2);
    expect(v.bestOf3.winner).not.toBeNull();
    if (v.bestOf3.wins.includes(0)) expect(fin).toHaveLength(2);
    expect(t.end).toBeTruthy();
    expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
    allThree(ctx);
    // A player's phone never gets the offer.
    const phone = await playerPhone(ctx, 'Blair');
    expect(JSON.stringify((await phone.call('GET', '/api/group')).data)).not.toContain('"bonus"');
    void START_MS;
  }, 60_000);
});

describe('zip 89: the preview stages (the preview’s fixed names)', () => {
  const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
  async function preview() {
    const { setupGroup } = await import('./harness');
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    // Thursday Nov 12, 8:15 PM Eastern.
    ctx.app.now = Date.parse('2026-11-13T01:15:00.000Z');
    const stage = async (s: string) => {
      const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
      expect(r.status, r.text).toBe(200);
      return r.data.id as string;
    };
    const tour = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    const games = (id: string, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${id}/games`, body);
    return { ctx, stage, tour, games };
  }
  it('Americano ahead: the offer shows; Yes adds a round after the last (Zip 139: Round 6, the plan is 5 even rounds)', async () => {
    const { stage, tour, games } = await preview();
    const id = await stage('zip89_am_ahead');
    const t = await tour();
    expect(t.rounds.bonus).toMatchObject({ kind: 'round' });
    expect(t.rounds.timeCheck ?? null).toBeNull();
    expect((await games(id, { action: 'bonus', key: t.rounds.bonus.key })).status).toBe(200);
    const rounds = (await tour()).rounds.games.map((g: any) => g.round);
    expect(Math.max(...rounds)).toBe(6);
  });
  it('Locked doubles ahead (Zip 118: one more round first, the playoffs last): Yes puts another round robin round before the FINAL', async () => {
    const { stage, tour, games } = await preview();
    const id = await stage('zip89_ld_semis');
    const t = await tour();
    expect(t.day.bonus).toMatchObject({ kind: 'round' });
    expect((await games(id, { action: 'bonus', key: t.day.bonus.key })).status).toBe(200);
    expect((await tour()).day.games.map((g: any) => g.stage)).toEqual(['pool', 'pool', 'pool', 'pool', 'pool', 'pool', 'pool', 'pool', 'final', 'third']);
  });
  it('best-of-3 Final in play: Game 1 in, Game 2 and 3rd place on the courts; 1-1 brings Game 3; 2-1 ends it', async () => {
    const { stage, tour, games } = await preview();
    const id = await stage('zip89_bo3');
    let d = (await tour()).day;
    expect(d.bestOf3).toEqual({ wins: [1, 0], winner: null });
    expect(d.bonus).toBeUndefined();
    const g2 = d.games.find((g: any) => g.finalGame === 2);
    const third = d.games.find((g: any) => g.stage === 'third');
    expect(d.courtsNow.map((c: any) => c.num).sort()).toEqual([g2.num, third.num].sort());
    const fix = (g: any, a: number, b: number) => games(id, { action: 'result', num: g.num, a, b, seen: { winner: g.winner, scoreA: g.scoreA, scoreB: g.scoreB } });
    expect((await fix(g2, 9, 11)).status).toBe(200);
    d = (await tour()).day;
    expect(d.bestOf3).toEqual({ wins: [1, 1], winner: null });
    const g3 = d.games.find((g: any) => g.finalGame === 3);
    expect(g3.started).toBe(true);
    expect((await fix(g3, 11, 4)).status).toBe(200);
    expect((await tour()).day.bestOf3).toEqual({ wins: [2, 1], winner: 'a' });
  });
});

describe('zip 89 (review): a best of 3 Final stays one series between the same two teams', () => {
  async function bo3() {
    const { setupGroup } = await import('./harness');
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese']) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    ctx.app.now = Date.parse('2026-11-13T01:15:00.000Z');
    const id = (await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip89_bo3' })).data.id as string;
    const tour = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    const games = (body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${id}/games`, body);
    const fix = (g: any, a: number, b: number) => games({ action: 'result', num: g.num, a, b, seen: { winner: g.winner, scoreA: g.scoreA, scoreB: g.scoreB } });
    return { ctx, tour, games, fix };
  }
  it('a team leaving during the series: the team still in wins the Final; End works and pays it', async () => {
    const { tour, games } = await bo3();
    const d = (await tour()).day;
    // Third Shot Gang (Parker + Quinn, the Final's side b) leave during game 2.
    const left = d.teams.find((x: any) => x.name === 'Third Shot Gang');
    const r = await games({ action: 'left', playerId: left.players[0].id });
    expect(r.status, r.text).toBe(200);
    const t = await tour();
    expect(t.end, 'the End card').toBeTruthy();
    expect(t.end.standings[0]).toMatchObject({ name: 'Net Ninjas', medal: true });
  });
  it('a semifinal fixed after Final game 1 never moves games 2 and 3 to another team', async () => {
    const { tour, fix } = await bo3();
    let d = (await tour()).day;
    const semi = d.games.find((g: any) => g.stage === 'semi' && g.court === 2);
    // Flip the 2nd vs 3rd semifinal (Kitchen Crew wins it now).
    expect((await fix(semi, 7, 11)).status).toBe(200);
    d = (await tour()).day;
    const names = (g: any) => `${g.a?.name} v ${g.b?.name}`;
    const g1 = d.games.find((g: any) => g.finalGame === 1);
    const g2 = d.games.find((g: any) => g.finalGame === 2);
    expect(names(g2)).toBe(names(g1));
    expect(names(g1)).toBe('Net Ninjas v Third Shot Gang');
  });
});

describe('zip 89 (Alex): the warm-up and breaks when nobody sits', () => {
  it('the pace never counts the warm-up or a break', () => {
    // Round 1 done 24 minutes after the start (10 of them warm-up), Round 2 14 minutes later: 14 a round, not 19.
    const r = [
      { round: 1, planned: true, done: true, doneAt: START + 24, pauseBefore: 10 },
      { round: 2, planned: true, done: true, doneAt: START + 38 },
      { round: 3, planned: true, done: true, doneAt: START + 57, pauseBefore: 5 },
    ];
    expect(measuredPace(r, START).pace).toBeCloseTo((57 - 15) / 3);
    expect(measuredPace(r, START).latest).toBeCloseTo(14);
  });
  it('8 Americano on 2 courts: the warm-up line in Round 1; a 5 minute break after Round 2 (no offer during it); Skip break starts Round 3', async () => {
    const ctx = await world(8, { format: 'americano' });
    ctx.app.now = START_MS + 60_000;
    let { v } = await night(ctx);
    expect(v.warmUp).toBe(true);
    expect((await card(ctx, 'Blair')).day.warmUp).toBe(true);
    // Rounds 1 and 2 at 13 minutes a game (Round 1 after the warm-up).
    await playPaced(ctx, 13, false, ({ v }) => v.games.filter((g: any) => g.round <= 2).every((g: any) => g.status === 'done'));
    ({ v } = await night(ctx));
    expect(v.warmUp).toBeUndefined();
    expect(v.breakNow.round).toBe(3);
    expect(Date.parse(v.breakNow.until) - ctx.app.now).toBeGreaterThan(4 * 60_000);
    expect(v.courtsNow.every((c: any) => c.num === null)).toBe(true);
    expect(v.bonus).toBeUndefined();
    const phone = (await card(ctx, 'Blair')).day;
    expect(phone.breakNow.round).toBe(3);
    // Skip break: Round 3 on both courts at once.
    expect((await call(ctx, { action: 'skipBreak' })).status).toBe(200);
    ({ v } = await night(ctx));
    expect(v.breakNow).toBeUndefined();
    expect(v.courtsNow.map((c: any) => v.games.find((g: any) => g.num === c.num)?.round)).toEqual([3, 3]);
    expect((await call(ctx, { action: 'skipBreak' })).status).toBe(409);
    // The rest of the night: the break after Round 4 ends by itself after 5 minutes; every game once; money to the cent.
    const run = await playPaced(ctx, 13, true, undefined, false);
    expect(run.breaks).toBeGreaterThanOrEqual(1);
    const t = await adminTour(ctx);
    expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
    allThree(ctx);
  }, 60_000);
  it('10 Americano on 2 courts (two sit each round): no breaks', async () => {
    const ctx = await world(10, { format: 'americano' });
    const run = await playPaced(ctx, 13, false);
    expect(run.breaks).toBe(0);
  }, 60_000);
  it('8 Locked doubles (4 teams on 2 courts): a break after Round 2, then Round 3 by itself after 5 minutes', async () => {
    const ctx = await world(8, { format: 'doubles' });
    await draftAndPublish(ctx);
    await playPaced(ctx, 13, false, ({ v }) => !!v.breakNow);
    const { v } = await night(ctx);
    expect(v.breakNow.round).toBe(3);
    ctx.app.now = Date.parse(v.breakNow.until) + 1000;
    const after = (await night(ctx)).v;
    expect(after.breakNow).toBeUndefined();
    expect(after.courtsNow.filter((c: any) => c.num !== null)).toHaveLength(2);
  }, 60_000);
});

describe('zip 89: the break stage', () => {
  it('Pacing: 5 min break: the break on, about 4 minutes left, Skip break puts Round 3 on both courts', async () => {
    const { setupGroup } = await import('./harness');
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese']) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    ctx.app.now = Date.parse('2026-11-13T01:15:00.000Z');
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: 'zip89_break' });
    expect(r.status, r.text).toBe(200);
    const d = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.day;
    expect(d.breakNow.round).toBe(3);
    const left = Date.parse(d.breakNow.until) - ctx.app.now;
    expect(left).toBeGreaterThan(3 * 60_000);
    expect(left).toBeLessThanOrEqual(4 * 60_000);
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${r.data.id}/games`, { action: 'skipBreak' })).status).toBe(200);
    const after = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.day;
    expect(after.breakNow).toBeUndefined();
    expect(after.courtsNow.map((c: any) => after.games.find((g: any) => g.num === c.num)?.round)).toEqual([3, 3]);
  });
});
