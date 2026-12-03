import { describe, expect, it } from 'vitest';
import { adminTour, awards, draftAndPublish, world, type World } from './zip58-world';
import { allThree, clock, END_MS, type NightRun, playPaced } from './zip89-world';
import { nightPlan } from '../shared/tournamentPlan';

// Zip 118 (🎾118.more games): THE PROOF for 16 minute slots, repeating offers and the pace from the whole night. Whole nights on the REAL server
// (7:30 to 10 PM unless said), every game lasting the night's pace for a game to 11 (shorter games in proportion) plus 1 to 3 minutes of score
// entry; Alex accepts every offer the moment it shows and applies every Time check. Must hold every night at 12 to 20 minutes a game: never
// past the booked end; repeated offers on a fast night; a slow night asks for shorter games before the end; a late score does not stall the
// offers. Writes the table to the console (ZIP118_SIM_LOG=1 for every game).

const rows: string[] = [];
const minsLeft = (r: NightRun) => Math.round((END_MS - r.finish) / 60_000);
const offersWords = (r: NightRun) => r.offers.map((o) => `${o.kind}@R${o.afterRound}`).join(' ') || '-';
function line(what: string, r: NightRun, extra = '') {
  const each = [...r.games.values()];
  const row = `${what}: offers ${r.offers.length} (${offersWords(r)}), ${r.rounds} rounds, games each ${Math.min(...each)}-${Math.max(...each)}, last game ends ${clock(r.finish)} (${minsLeft(r)} min before 10 PM)${r.timeChecks ? `, time check ${r.checks.map((c) => `to ${c.to} from R${c.fromRound} at ${clock(c.at)}`).join('; ')}` : ''}${extra}`;
  rows.push(row);
  if (process.env.ZIP118_SIM_LOG) {
    console.log(row);
    for (const g of [...r.played].sort((a, b) => a.start - b.start || a.num - b.num)) console.log(`  ${clock(g.start)}-${clock(g.end)} ${g.label.padEnd(9)} ${g.a.join(' + ')} v ${g.b.join(' + ')} ${g.score}`);
  }
}
/** Nights that end inside the last 5 minutes at 20 minutes a game with every game the Time check may shorten already at 7 (reported to Alex). */
const tight: string[] = [];
/** Speed-change nights past the booked end (reported to Alex). */
const over: string[] = [];
/** Never past the booked end; never inside the last 5 minutes either, except the known tight shapes at 20 minutes a game (recorded). */
function hard(r: NightRun, what: string, tightOk = false) {
  expect(r.finish, `${what}: never past the booked end`).toBeLessThanOrEqual(END_MS);
  if (tightOk && minsLeft(r) < 5) tight.push(`${what}: ${minsLeft(r)} min before 10 PM`);
  else expect(minsLeft(r), `${what}: not run to the wire`).toBeGreaterThanOrEqual(5);
}
async function finishNight(ctx: World) {
  const t = await adminTour(ctx);
  expect(t.end, 'the End card').toBeTruthy();
  expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
  allThree(ctx);
}

describe('zip 118: The Cold Open shape (10 players, Locked doubles, 5 teams, 2 courts, 7:30 to 10 PM)', () => {
  it('the base plan at 16 minute slots', () => {
    const p = nightPlan(10, 2, 150, 'doubles');
    rows.push(`COLD OPEN PLAN: ${p.doubles!.poolRounds} round robin rounds to ${p.gameTo} + ${p.builtIn.semis ? 'semifinals + ' : ''}Final and 3rd place = ${p.rounds} rounds, ${p.minutesUsed} of 130 plan minutes, done ${clock(Date.parse('2026-12-08T00:30:00Z') + p.minutesUsed * 60_000)}`);
    expect([p.fits, p.gameTo, p.rounds, p.builtIn.semis, p.minutesUsed]).toEqual([true, 11, 7, true, 130]);
  });
  for (const pace of [8, 10, 11, 12, 14, 16, 20])
    it(`games take ${pace} minutes`, async () => {
      const ctx = await world(10, { format: 'doubles', minutes: 150 });
      await draftAndPublish(ctx);
      const r = await playPaced(ctx, pace, true, undefined, true, false, { stepMin: 1 });
      line(`COLD OPEN ${pace} min`, r);
      hard(r, `cold open ${pace}`);
      if (pace <= 10) {
        // Offers on a fast night (Zip 118, the safer option: each must still fit if the rest slows to 20 minutes a game): at 8 minutes a game
        // they repeat (2), at 10 one; every one an extra round robin round before the playoffs.
        expect(r.offers.length, 'offers come').toBeGreaterThanOrEqual(pace <= 8 ? 2 : 1);
        expect(new Set(r.offers.map((o) => o.afterRound)).size, 'after different rounds').toBe(r.offers.length);
        expect(r.offers.every((o) => o.kind === 'round')).toBe(true);
      }
      if (pace >= 12) expect(r.offers.length, 'no offer once the night runs about on plan').toBeLessThanOrEqual(1);
      if (pace >= 16) {
        // Slower than the 16 minute plan: the Time check asks for shorter games early, never over. A quarter slow (20): while Round 1 is played,
        // from Round 2 or 3. A little slow (16 + scoring, about 18 a round): by 8:05 PM, from Round 4 at the latest.
        expect(r.timeChecks, 'asks for shorter games').toBeGreaterThan(0);
        expect(Math.min(...r.checks.map((c) => c.fromRound))).toBeLessThanOrEqual(pace >= 20 ? 3 : 4);
        expect(r.checks[0].at, 'asked early').toBeLessThan(Date.parse('2026-12-08T01:00:00Z') + (pace >= 20 ? 0 : 5 * 60_000));
        expect(r.offers).toHaveLength(0);
      }
      await finishNight(ctx);
    }, 300_000);
});

describe('zip 118: late scores (The Cold Open shape at 10 minutes a game)', () => {
  it('one score a round typed a whole round late: the offers still come', async () => {
    const on = await world(10, { format: 'doubles', minutes: 150 });
    await draftAndPublish(on);
    const onTime = await playPaced(on, 10, true, undefined, true, false, { stepMin: 1 });
    line('LATE: on time, 10 min', onTime);
    const ctx = await world(10, { format: 'doubles', minutes: 150 });
    await draftAndPublish(ctx);
    // Two scores typed a whole round late (12 minutes): Round 1's first game and Round 3's first game.
    const r = await playPaced(ctx, 10, true, undefined, true, false, { stepMin: 1, late: (g) => (g.stage === 'pool' && (g.num === 1 || g.num === 5) ? 12 : 0) });
    line('LATE: games 1 and 5 scored a round late (12 min), 10 min games', r);
    hard(r, 'late scores');
    expect(r.offers.length, 'offers still come').toBeGreaterThanOrEqual(onTime.offers.length);
    expect(r.timeChecks, 'no Time check on a fast night').toBe(0);
    await finishNight(ctx);
  }, 300_000);
});

describe('zip 118: other sizes at 10, 12, 14, 16 and 20 minutes a game, every offer accepted', () => {
  const cases: { what: string; n: number; format: 'doubles' | 'americano'; courts?: 1 | 2; minutes?: number }[] = [
    { what: 'LD 8p (4 teams)', n: 8, format: 'doubles' },
    { what: 'LD 16p (8 teams, pools)', n: 16, format: 'doubles' },
    { what: 'AM 6p', n: 6, format: 'americano' },
    { what: 'AM 8p', n: 8, format: 'americano' },
    { what: 'AM 10p', n: 10, format: 'americano' },
    { what: 'AM 12p (6 teams voted: plays Americano)', n: 12, format: 'americano' },
    { what: 'LD 8p 1 court 3h', n: 8, format: 'doubles', courts: 1, minutes: 180 },
    { what: 'AM 8p 1 court', n: 8, format: 'americano', courts: 1 },
  ];
  for (const c of cases)
    it(c.what, async () => {
      for (const pace of [10, 12, 14, 16, 20]) {
        const ctx = await world(c.n, { format: c.format, minutes: c.minutes ?? 150, ...(c.courts ? { courts: c.courts } : {}) });
        if (c.format === 'doubles') await draftAndPublish(ctx);
        const r = await playPaced(ctx, pace, true, undefined, true, false, { stepMin: 1 });
        line(`${c.what} ${pace} min`, r);
        if (c.minutes && c.minutes !== 150) {
          // END_MS is 10 PM: a 3 hour night ends 10:30; never past its own end.
          expect(r.finish).toBeLessThanOrEqual(END_MS + (c.minutes - 150) * 60_000);
        } else hard(r, `${c.what} ${pace}`, pace === 20 && /16p|1 court/.test(c.what));
        if (pace === 10 && (c.courts ?? 2) === 2) expect(r.offers.length, 'a fast night gets offers').toBeGreaterThanOrEqual(1);
        await finishNight(ctx);
      }
    }, 600_000);
});

describe('zip 118: nights that change speed (The Cold Open shape), every offer accepted, every Time check applied', () => {
  // [what, minutes a game by round]: fast then slow (the offers were made on the fast pace), and fast round robin with slow playoffs (the live
  // estimate counts playoffs at the night's pace on a fast night: the 20 minutes kept free absorb it).
  const cases: [string, (round: number) => number][] = [
    ['10 for 3 rounds, then 14', (r) => (r <= 3 ? 10 : 14)],
    ['10 for 3 rounds, then 16', (r) => (r <= 3 ? 10 : 16)],
    ['10 for 3 rounds, then 18', (r) => (r <= 3 ? 10 : 18)],
    ['10 for 3 rounds, then 20', (r) => (r <= 3 ? 10 : 20)],
    ['12 for 2 rounds, then 18', (r) => (r <= 2 ? 12 : 18)],
    ['12 for 2 rounds, then 22', (r) => (r <= 2 ? 12 : 22)],
    ['10 round robin, playoffs 20', (r) => (r <= 7 ? 10 : 20)],
  ];
  for (const [what, pace] of cases)
    it(what, async () => {
      const ctx = await world(10, { format: 'doubles', minutes: 150 });
      await draftAndPublish(ctx);
      const r = await playPaced(ctx, pace, true, undefined, true, false, { stepMin: 1 });
      line(`CHANGES ${what}`, r);
      // Zip 118 (Alex, the safer option): every offer must still fit if the rest of the night slows to 20 minutes a game, so even 10 then 20
      // stays inside the booked end (it went 12 minutes past before).
      expect(r.finish, 'never past the booked end').toBeLessThanOrEqual(END_MS);
      if (r.finish > END_MS) over.push(`${what}: ${-minsLeft(r)} min past 10 PM`);
      await finishNight(ctx);
    }, 300_000);
});

describe('zip 118: the table', () => {
  it('prints', () => {
    console.log(`\n[zip118-sim]\n${rows.join('\n')}\n[zip118-sim] inside the last 5 minutes at 20 a game: ${tight.length}\n${tight.join('\n')}\n[zip118-sim] past the booked end: ${over.length}\n${over.join('\n')}`);
  });
});
