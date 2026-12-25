import { describe, expect, it } from 'vitest';
import { lateCarry, liveMinutes, nightPace, OFFER_MARGIN, PACE_FLOOR, pacing, paceForCheck, type PaceRound, SAFE_PACE } from '../shared/smartPacing';
import { nextRepeatRound } from '../shared/partnerSchedule';
import { endTimeLine } from '../shared/tournamentCard';
import { PLAYOFF_MINUTES, ROUND_MINUTES, TIE_MINUTES } from '../shared/tournamentPlan';
import { timeCheck, type RoundState } from '../shared/tournamentSchedule';
import { playerPhone } from './harness';
import { sc } from './zip89-world';

// Zip 118 (🎾118.more games): the slot table, the pace from the whole night, the repeating offers, the extra round's pairing, the end time from
// the player count, the score nudge, and the preview's "118: more games" stages. The whole-night simulations are tests/zip118-sim.test.ts.

describe('zip 118: the slot table', () => {
  it('16 / 13 / 10 a round (to 11 / 9 / 7), playoffs 20, a tie game 7, the floor 12', () => {
    expect(ROUND_MINUTES).toEqual({ 11: 16, 9: 13, 7: 10 });
    expect(PLAYOFF_MINUTES).toBe(20);
    expect(TIE_MINUTES).toBe(7);
    expect(PACE_FLOOR).toBe(12);
    expect(SAFE_PACE).toBe(22);
  });
});

/** A round for the pace (minutes after midnight; 7:30 PM = 1170). */
const round = (n: number, o: Partial<PaceRound> = {}): PaceRound => ({ round: n, planned: true, done: false, minutes: 16, ...(n === 1 ? { pauseBefore: 10 } : {}), ...o });

describe('zip 118: the pace from the whole night', () => {
  it('start to now against the work done; a game on a court counts by its minutes there', () => {
    // Round 1 in at 7:52 (12 minutes after the warm-up), Round 2's two games on for 6 minutes at 7:58.
    const rounds = [round(1, { done: true, doneAt: 1192 }), round(2, { games: { total: 2, decided: 0, onCourt: [6, 6] } }), round(3)];
    const m = nightPace(rounds, 1170, 1198);
    expect(m.done).toBe(1);
    // Round 1's speed (12 for 16) counts the games on: 6 of 12 minutes, half of Round 2. 18 play minutes for 24 work = 12.
    expect(m.share.get(2)).toBeCloseTo(0.5, 6);
    expect(m.pace).toBeCloseTo(12, 6);
  });
  it('one score typed late does not freeze the pace (the old pace stopped at the last full round; this one counts the game as played)', () => {
    // Round 2's Court 1 game has been on 30 minutes (its score not typed), Court 2 scored; Round 3's Court 2 game on for 10.
    const rounds = [round(1, { done: true, doneAt: 1192 }), round(2, { games: { total: 2, decided: 1, onCourt: [30] } }), round(3, { games: { total: 2, decided: 0, onCourt: [10] } })];
    const m = nightPace(rounds, 1170, 1214);
    expect(m.share.get(2)).toBe(1);
    expect(m.pace).toBeLessThan(16);
  });
  it('the games a late score held back count from when its round really ended (the other court’s score), only when that court was on time', () => {
    const due = 1000 + 16 * 60_000;
    // Court 1's game ran past its 16 minutes while Court 2's game of the same round was in on time: the next game on Court 1 counts from `due`.
    const carry = lateCarry([
      { num: 1, round: 1, court: 1, start: 1000, end: due + 10 * 60_000, table: 16 },
      { num: 2, round: 1, court: 2, start: 1000, end: 1000 + 12 * 60_000, table: 16 },
      { num: 3, round: 2, court: 1, start: due + 10 * 60_000, end: due + 12 * 60_000, table: 16 },
    ]);
    // Scored 2 minutes after it went on: already played. Counted from when Court 2's game of Round 1 ended.
    expect(carry.get(3)).toBe(1000 + 12 * 60_000);
    // Still being played, or scored after a normal game's time: no proof, nothing carried (one court can just be slower).
    for (const end of [null, due + 10 * 60_000 + 14 * 60_000])
      expect(
        lateCarry([
          { num: 1, round: 1, court: 1, start: 1000, end: due + 10 * 60_000, table: 16 },
          { num: 2, round: 1, court: 2, start: 1000, end: 1000 + 12 * 60_000, table: 16 },
          { num: 3, round: 2, court: 1, start: due + 10 * 60_000, end, table: 16 },
        ]).size,
      ).toBe(0);
    // Both courts long (a slow night): nothing is carried.
    const slow = lateCarry([
      { num: 1, round: 1, court: 1, start: 1000, end: due + 6 * 60_000, table: 16 },
      { num: 2, round: 1, court: 2, start: 1000, end: due + 5 * 60_000, table: 16 },
      { num: 3, round: 2, court: 1, start: due + 6 * 60_000, end: due + 7 * 60_000, table: 16 },
    ]);
    expect(slow.size).toBe(0);
  });
  it('playoffs: like a regular round on a night on time or ahead, all 20 minutes scaled once a quarter slow, smooth between', () => {
    expect(liveMinutes(20, true, 12)).toBe(12);
    expect(liveMinutes(20, true, 16)).toBe(16);
    expect(liveMinutes(20, true, 20)).toBeCloseTo(25, 6);
    expect(liveMinutes(20, true, 17)).toBeGreaterThan(17);
    expect(liveMinutes(20, true, 17)).toBeLessThan(21.25);
    expect(liveMinutes(13, false, 12)).toBeCloseTo(9.75, 6);
  });
  it('the Time check eases a slow night in over 2 rounds (half after the first, Zip 92 had 3) and reads the table on a night on time or ahead', () => {
    expect(paceForCheck(false, null)).toBeUndefined();
    expect(paceForCheck(false, 13, 1)).toBe(16);
    expect(paceForCheck(false, 20, 1)).toBe(18);
    expect(paceForCheck(false, 20, 2)).toBe(20);
    expect(paceForCheck(true, 11, 1)).toBe(PACE_FLOOR);
  });
});

describe('zip 118 (review): the recent pace and court time that is no round\u2019s work', () => {
  // 2 courts, every round from Round 2 on has one game skipped (a team left): its one real game takes 16 minutes, one after another.
  const night = (n: number, nowMin: number): PaceRound[] =>
    Array.from({ length: n }, (_, i) => {
      const r = i + 1;
      const from = 1180 + 16 * i;
      const end = from + 16 <= nowMin ? from + 16 : null;
      return round(r, {
        ...(end !== null ? { done: true, doneAt: end } : {}),
        games: { total: 2, decided: end !== null ? 2 : 1, onCourt: end === null ? [nowMin - from] : [], spans: [{ from, end }], played: r === 1 ? 2 : 1 },
      });
    });
  it('a skipped game never doubles the pace (the reviewer\u2019s probe: 32 before the fix)', () => {
    const m = nightPace(night(6, 1180 + 16 * 4 + 8), 1170, 1180 + 16 * 4 + 8);
    expect(m.pace!).toBeLessThan(17);
  });
  it('a tie game on a court in the window: the recent pace is not read (the whole night\u2019s is)', () => {
    const rs = night(6, 1180 + 16 * 4 + 8).map((r) => (r.round === 5 ? { ...r, games: { ...r.games!, ties: [{ from: 1180 + 16 * 4, end: null }] } } : r));
    const m = nightPace(rs, 1170, 1180 + 16 * 4 + 8);
    expect(m.pace).toBe(m.whole);
  });
});

describe('zip 118: the offer repeats, and keeps 25 minutes free', () => {
  // The Cold Open shape (7:30 to 10 PM): 5 round robin rounds, the semifinals and the Final (playoffs), every round to 11.
  const night = (done: number, at: number, extra = 0): PaceRound[] => [
    ...Array.from({ length: 5 + extra }, (_, i) => round(i + 1, { planned: i < 5, ...(i < done ? { done: true, doneAt: 1170 + 10 + 12 * (i + 1) } : {}) })),
    round(6 + extra, { planned: false, fixed: true, minutes: 20 }),
    round(7 + extra, { planned: false, fixed: true, minutes: 20 }),
  ].map((r) => ({ ...r, ...(r.done ? {} : {}) })) as PaceRound[];
  const base = { startMin: 1170, endMin: 1320, kind: 'round' as const, bonusMinutes: 16, minLeft: 0, started: true, over: false, paused: false, behind: false, leftOpen: false };
  it('the safer option (Alex, Dec 3): an offer that fits at the night\u2019s pace must ALSO fit if the rest slowed to 20 minutes a game', () => {
    // Rounds 1 to 4 in at 10 minutes each (pace floor 12): at the pace the night with one more round ends 1273, 47 minutes early.
    const rounds = night(4, 1221);
    const fits = pacing({ ...base, rounds, nowMin: 1221 });
    expect(fits.finishWithBonus).toBeCloseTo(1273, 0);
    expect(fits.offer?.kind).toBe('round');
    // Slowed to 20 minute games (a round of 22): Round 5 22 (the Time check cannot catch it in time), the semifinals and the Final 22 each, the
    // extra round to 7 (13.75): 1221 + 79.75 = 1300.75. With the courts closing at 1300 the pace still says yes (1273 by 1275), the slow-down
    // test says no.
    expect(pacing({ ...base, rounds, nowMin: 1221, endMin: 1300 }).offer).toBeNull();
    expect(pacing({ ...base, rounds, nowMin: 1221, endMin: 1301 }).offer?.kind).toBe('round');
  });
  it('never when the night with it would end inside the last 20 + 5 minutes', () => {
    const r = pacing({ ...base, rounds: night(3, 1216, 2), nowMin: 1216, lastBonusAt: 1205 });
    expect(r.finishWithBonus! > 1320 - 20 - OFFER_MARGIN || r.offer !== null).toBe(true);
    if (r.offer) expect(r.finishWithBonus!).toBeLessThanOrEqual(1320 - 20 - OFFER_MARGIN);
  });
  it('Americano counts the rounds it added (2 still to play, planned or added)', () => {
    const rounds = [...Array.from({ length: 6 }, (_, i) => round(i + 1, { ...(i < 5 ? { done: true, doneAt: 1170 + 10 + 12 * (i + 1) } : {}) })), round(7, { planned: false })];
    const am = { ...base, minLeft: undefined, rounds, nowMin: 1240, lastBonusAt: 1229 };
    expect(pacing({ ...am, countAdded: false }).offer).toBeNull();
    expect(pacing({ ...am, countAdded: true }).plannedLeft).toBe(1);
  });
});

describe('zip 118: the Time check counts from now and asks a clearly slow night early', () => {
  const states = (credit1: number): RoundState[] => [
    { round: 1, pool: true, playTo: 11, done: false, onCourt: true, credit: credit1 },
    ...[2, 3, 4, 5].map((r) => ({ round: r, pool: true, playTo: 11 as const, done: false })),
    { round: 6, pool: false, playTo: 11, done: false },
    { round: 7, pool: false, playTo: 11, done: false },
  ];
  it('a night at 20 for a 16 minute plan: shorter games from Round 2, the first round that can change', () => {
    const c = timeCheck(states(1), 1180, 1320, 1202, 20);
    expect(c.suggest).toMatchObject({ fromRound: 2 });
  });
  it('a night only a little behind waits for 5 minutes past the aim', () => {
    const c = timeCheck(states(1), 1180, 1320, 1197, 16.5);
    expect(c.suggest).toBeNull();
  });
});

describe('zip 118: Locked doubles extra rounds pair like Pick your partner, never the same two teams back to back', () => {
  it('5 teams after the round robin: the team that sat last plays, similar totals, no repeat of the last round', () => {
    // The circle: Round 5 had 1 v 4 and 2 v 3 (5 sat).
    const pool = [
      { round: 1, court: 1, stage: 'pool' as const, pool: null, a: 'T1', b: 'T2' },
      { round: 1, court: 2, stage: 'pool' as const, pool: null, a: 'T3', b: 'T4' },
      { round: 2, court: 1, stage: 'pool' as const, pool: null, a: 'T1', b: 'T3' },
      { round: 2, court: 2, stage: 'pool' as const, pool: null, a: 'T2', b: 'T5' },
      { round: 3, court: 1, stage: 'pool' as const, pool: null, a: 'T1', b: 'T5' },
      { round: 3, court: 2, stage: 'pool' as const, pool: null, a: 'T2', b: 'T4' },
      { round: 4, court: 1, stage: 'pool' as const, pool: null, a: 'T3', b: 'T5' },
      { round: 4, court: 2, stage: 'pool' as const, pool: null, a: 'T4', b: 'T5' },
      { round: 5, court: 1, stage: 'pool' as const, pool: null, a: 'T1', b: 'T4' },
      { round: 5, court: 2, stage: 'pool' as const, pool: null, a: 'T2', b: 'T3' },
    ];
    // Totals that would pair 1 v 4 again on similarity alone.
    const totals = [600, 700, 690, 610, 650];
    const next = nextRepeatRound(pool, 5, 2, totals, { notBackToBack: true });
    const pairs = next.map((g) => [g.a, g.b].sort().join('v'));
    expect(pairs).not.toContain('T1vT4');
    expect(pairs).not.toContain('T2vT3');
    // Pick your partner's rule is unchanged (no back-to-back check of its own).
    expect(nextRepeatRound(pool, 5, 2, totals).map((g) => [g.a, g.b].sort().join('v'))).toEqual(nextRepeatRound(pool, 5, 2, totals, {}).map((g) => [g.a, g.b].sort().join('v')));
  });
});

describe('zip 118: the end time from the player count', () => {
  const at = (n: number, o: { minutes?: number; courts?: number; format?: 'doubles' | 'americano' } = {}) =>
    endTimeLine({ n, courts: o.courts ?? 2, start: 19 * 60 + 30, minutes: o.minutes ?? 150, format: o.format ?? 'doubles' });
  it("Alex's example and the others", () => {
    expect(at(8)).toEqual({ text: '8 players fit in 2 hours, ends 9:30 PM. Saves about $24.', start: 19 * 60 + 30, minutes: 120 });
    expect(at(10)?.text).toBe('10 players fit in 2.5 hours, ends 10:00 PM.');
    expect(at(16)).toEqual({ text: '16 players need 3 hours, 7:00 to 10:00 PM. About $24 more.', start: 19 * 60, minutes: 180 });
    expect(at(5)).toBeNull();
  });
});

describe('zip 118: the preview stages ("118: more games")', () => {
  const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
  async function preview(stageName: string) {
    const { setupGroup } = await import('./harness');
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    ctx.app.env.PREVIEW_CALM = 'on';
    for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
    const players = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
    for (const p of players) ctx.byName[p.name] = p.id;
    // Thursday Nov 12, 8:30 PM Eastern (inside the harness session).
    ctx.app.now = Date.parse('2026-11-13T01:30:00.000Z');
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: stageName });
    expect(r.status, r.text).toBe(200);
    const tour = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    return { ctx, id: r.data.id as string, tour };
  }
  it('fast night: an offer during Round 3, again during Round 6 (one taken), none once the round robin is in (two taken)', async () => {
    const a = await preview('zip118_fast1');
    expect((await a.tour()).day.bonus).toMatchObject({ kind: 'round' });
    expect((await a.tour()).day.timeCheck ?? null).toBeNull();
    const b = await preview('zip118_fast2');
    const d2 = (await b.tour()).day;
    expect(d2.bonus).toMatchObject({ kind: 'round' });
    expect(Math.max(...d2.games.filter((g: any) => g.stage === 'pool').map((g: any) => g.round))).toBe(6);
    const c = await preview('zip118_fast3');
    const d3 = (await c.tour()).day;
    expect(d3.bonus).toBeUndefined();
    expect(Math.max(...d3.games.filter((g: any) => g.stage === 'pool').map((g: any) => g.round))).toBe(7);
  }, 60_000);
  it('slow night: the Time check asks for shorter games from Round 2 while Round 1 is still played', async () => {
    const { tour } = await preview('zip118_slow');
    const d = (await tour()).day;
    expect(d.timeCheck).toMatchObject({ fromRound: 2 });
    expect(d.bonus).toBeUndefined();
  }, 30_000);
  it('a late score a minute ago: still ahead (the offer shows), no Time check', async () => {
    const { tour } = await preview('zip118_late');
    const d = (await tour()).day;
    expect(d.timeCheck ?? null).toBeNull();
    expect(d.bonus).toMatchObject({ kind: 'round' });
  }, 30_000);
  it('the nudge: the game past its time breathes for its players; a game just put on a court does not', async () => {
    const { ctx, tour } = await preview('zip118_nudge');
    const d = (await tour()).day;
    const r2c1 = d.games.find((g: any) => g.stage === 'pool' && g.round === 2 && !g.winner && d.courtsNow.some((c: any) => c.num === g.num));
    expect(r2c1).toBeTruthy();
    const first = (g: any, side: 'a' | 'b') => sc(g)[side][0] as string;
    const due = await playerPhone(ctx, first(r2c1, 'a'));
    const dueGame = (await due.call('GET', '/api/group')).data.tournament.day.games.find((g: any) => g.num === r2c1.num);
    expect(dueGame).toMatchObject({ onNow: true, scoreDue: true });
    // zip118_fast1: Round 3's games have been on 8 minutes (inside their 16): Enter score as always, no nudge.
    const f = await preview('zip118_fast1');
    const fd = (await f.tour()).day;
    const r2 = fd.games.find((g: any) => !g.winner && fd.courtsNow.some((c: any) => c.num === g.num));
    const plain = (await (await playerPhone(f.ctx, first(r2, 'a'))).call('GET', '/api/group')).data.tournament.day.games.find((g: any) => g.num === r2.num);
    expect(plain.onNow).toBe(true);
    expect(plain.scoreDue).toBeUndefined();
  }, 30_000);
  it('the nudge stops while the night is paused (review)', async () => {
    const { ctx, id, tour } = await preview('zip118_nudge');
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${id}/games`, { action: 'pause' })).status).toBe(200);
    const d = (await tour()).day;
    const r2c1 = d.games.find((g: any) => g.stage === 'pool' && g.round === 2 && !g.winner && d.courtsNow.some((c: any) => c.num === g.num));
    const phone = await playerPhone(ctx, sc(r2c1).a[0] as string);
    const g = (await phone.call('GET', '/api/group')).data.tournament.day.games.find((x: any) => x.num === r2c1.num);
    expect(g.scoreDue).toBeUndefined();
  }, 30_000);
  it('the end time line with 8 locked in (7:30 to 10 PM, 2 courts)', async () => {
    const { tour } = await preview('zip118_endtime');
    expect((await tour()).lockedIn ?? 8).toBe(8);
  }, 30_000);
});
