// Zip 194 (the audit): a Pickup tourney from start to results for every head count from 6 to 12, on 1 and 2 courts, in every style that takes the
// count, on the real server code. Also with somebody running late, and with somebody leaving in the middle (Americano).
// Checked: nobody is on two courts at once, everyone plays a fair number of games, the standings add up by hand, and the game itself, the money
// and the planned tournament never change.
import { describe, expect, it } from 'vitest';
import { quickProblem } from '../shared/quickTourney';
import { books } from './zip58-world';
import { admin, begin, cardOf, quickOf, quickWorld, theRest } from './zip183-world';

const PEOPLE = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules'];
const MIN = 60_000;
type Kind = 'plain' | 'late' | 'leaves';
const cases: [string, number, 1 | 2, Kind][] = [];
for (let n = 6; n <= 12; n++)
  for (const courts of [1, 2] as const) {
    if (courts === 2 && n < 8) continue;
    for (const f of ['americano', 'doubles', 'partner'] as const) if (!quickProblem(f, n, 120)) cases.push([f, n, courts, 'plain']);
    cases.push(['americano', n, courts, 'late'], ['americano', n, courts, 'leaves']);
  }

describe('Zip 194: a Pickup tourney with 6 to 12 players', () => {
  it.each(cases)('%s, %i players, %i court(s), %s', async (format, n, courts, kind) => {
    // Two of them are guests: Blair's.
    const ctx = await quickWorld({ names: PEOPLE.slice(0, n - 2), guests: { Blair: ['Sam', 'Billy'] }, courts });
    const { app } = ctx;
    const rest = theRest(ctx);
    const r = await begin(ctx, format);
    expect(r.status, r.text).toBe(200);
    const id = r.data.id as string;
    const tap = (b: Record<string, unknown>) => admin(ctx, id, 'games', b);
    const view = async () => {
      const t = (await quickOf(ctx)).tour;
      return { t, v: t.rounds ?? t.day };
    };
    const started = app.now;
    const plays = new Map<string, number>();
    let gone: string | null = null;
    let late: string | null = null;
    let here = true;
    if (kind === 'late') {
      const { v } = await view();
      const sits = v.players.filter((p: any) => !v.games.some((g: any) => g.status === 'playing' && [...g.a.ids, ...g.b.ids].includes(p.id)));
      late = (sits[0] ?? v.players[0]).id;
      const x = await tap({ action: 'late', unit: late });
      if (x.status === 200) here = false;
      else late = null;
    }
    let count = 0;
    for (let step = 0; ; step++) {
      expect(step, 'the night ends').toBeLessThan(200);
      if (!here && app.now > started + 20 * MIN) (expect((await tap({ action: 'here', unit: late })).status).toBe(200), (here = true));
      const { v } = await view();
      if (v.timeCheck && format === 'americano') {
        const x = await tap({ action: 'apply', fromRound: v.timeCheck.fromRound, to: v.timeCheck.to });
        expect(x.status, x.text).toBe(200);
        continue;
      }
      if (kind === 'leaves' && !gone && count >= 3) {
        const free = v.players.find((p: any) => p.name !== 'Alex' && !v.games.some((g: any) => g.status === 'playing' && [...g.a.ids, ...g.b.ids].includes(p.id)));
        if (free) {
          for (const action of ['late', 'notComing']) {
            const x = await tap({ action, unit: free.id });
            expect(x.status, x.text).toBe(200);
          }
          gone = free.id;
          continue;
        }
      }
      if (format === 'americano') {
        const live = v.courtsNow.filter((c: any) => c.num !== null).map((c: any) => v.games.find((g: any) => g.num === c.num));
        if (!live.length) {
          if (v.breakNow) app.now = Date.parse(v.breakNow.until) + 1000;
          else if (v.games.every((g: any) => g.status === 'done' || g.status === 'skipped')) break;
          else app.now += 5 * MIN;
          continue;
        }
        expect(live.length).toBeLessThanOrEqual(courts);
        const on = live.flatMap((g: any) => [...g.a.ids, ...g.b.ids]);
        expect(new Set(on).size, 'one place at a time').toBe(on.length);
        if (gone) expect(on).not.toContain(gone);
        if (!here) expect(on).not.toContain(late);
        const g = live[0];
        app.now += (12 / live.length) * MIN;
        const x = await tap({ action: 'score', num: g.num, a: g.playTo, b: (g.num * 3) % g.playTo, seen: g.stamp ?? '' });
        if (x.status === 409 && x.data.error === 'not_yet') {
          app.now += 5 * MIN;
          continue;
        }
        expect(x.status, x.text).toBe(200);
        for (const p of [...g.a.ids, ...g.b.ids]) plays.set(p, (plays.get(p) ?? 0) + 1);
      } else {
        const g = v.games.filter((x: any) => x.scoreA === null && !x.skipped && !x.winner && x.a !== null && x.b !== null).sort((a: any, b: any) => a.num - b.num)[0];
        if (!g) break;
        app.now += 6 * MIN;
        const x = await tap({ action: 'result', num: g.num, winner: 'a', a: g.playTo, b: g.num % 5, seen: g.stamp ?? '' });
        if (x.status === 409 && x.data.error === 'not_yet') continue;
        expect(x.status, `${g.num}: ${x.text}`).toBe(200);
      }
      count++;
    }
    const { t, v } = await view();
    if (format === 'americano') {
      const stay = v.players.map((p: any) => p.id).filter((p: string) => p !== gone && p !== late).map((p: string) => plays.get(p) ?? 0);
      expect(Math.min(...stay), 'everyone plays').toBeGreaterThan(0);
      if (kind === 'plain') expect(Math.max(...stay) - Math.min(...stay), `games each: ${stay}`).toBeLessThanOrEqual(1);
      if (process.env.MODEL_LOG) console.log(format, n, courts, kind, 'games', count, 'each', Math.min(...stay), 'to', Math.max(...stay), 'minutes', Math.round((app.now - started) / MIN));
      // By hand: points for.
      const pts = new Map<string, number>();
      for (const g of v.games.filter((g: any) => g.status === 'done')) for (const [ids, s] of [[g.a.ids, g.scoreA], [g.b.ids, g.scoreB]] as [string[], number][]) for (const p of ids) pts.set(p, (pts.get(p) ?? 0) + s);
      const shown = v.standings.reduce((s: number, x: any) => s + x.points, 0);
      expect(shown, 'the points on the board').toBe([...pts.values()].reduce((s, x) => s + x, 0));
    }
    const e = await ctx.organizer.call('POST', `/api/admin/quick-tourney/${id}/end`, { seen: t.end.seen });
    expect(e.status, e.text).toBe(200);
    const done = await cardOf(ctx, 'Casey');
    expect(done.results.rows.length).toBe(format === 'americano' ? n : n / 2);
    expect(theRest(ctx) === rest, 'the game, the money and the planned tournament').toBe(true);
    books(ctx);
  }, 120_000);
});
