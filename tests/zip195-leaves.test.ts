// Zip 195, parts B and C, on the real server code: a player leaves an Americano night in the middle.
//   B  they stay on the board, are never suggested for 1st, 2nd or Overachiever, and Edit awards can still pick them.
//   C  their games are off, so the organizer is offered rounds to add (nothing is added by itself): with them everyone left plays about the same
//      number of games, and the night still ends in time. The Pickup tourney too.
import { describe, expect, it, vi } from 'vitest';
import { leftFits, type LeftGame, leftMinutes, leftWants } from '../shared/leftRounds';
import { overWinners } from '../shared/overachiever';
import { books } from './zip58-world';
import { admin, begin, cardOf, quickOf, quickWorld, theRest } from './zip183-world';

const PEOPLE = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules'];
const MIN = 60_000;

// Zip 201: who sits where (and so who leaves) follows the players' and the night's ids. Random ids made every run a different night, and the
// night with the offered rounds a different one from the night without, so this file failed about half its runs. Each night now starts from
// the same ids. SEED=1..n tries others.
function sameIds() {
  let x = (Number(process.env.SEED) || 1) * 7919;
  const hex = (n: number) => Array.from({ length: n }, () => ((x = (x * 48271) % 2147483647) % 16).toString(16)).join('');
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`);
}
/** A shorter game is a quicker one (the site's own table: 20, 16 and 13 minutes to 11, 9 and 7). */
const SHORTER: Record<number, number> = { 11: 1, 9: 0.8, 7: 0.65 };

/** A Pickup Americano of 2 hours: somebody leaves after `after` games. `take`: Alex adds every round he is offered. */
export async function night(n: number, courts: 1 | 2, take: boolean, o: { after?: number; leavers?: number; minutes?: number; onAsk?: (key: string) => void } = {}) {
  sameIds();
  const ctx = await quickWorld({ names: PEOPLE.slice(0, n - 2), guests: { Blair: ['Sam', 'Billy'] }, courts });
  const { app } = ctx;
  const rest = theRest(ctx);
  const r = await begin(ctx, 'americano');
  expect(r.status, r.text).toBe(200);
  const id = r.data.id as string;
  const tap = (b: Record<string, unknown>) => admin(ctx, id, 'games', b);
  const tourOf = async () => (await quickOf(ctx)).tour;
  const started = app.now;
  const plays = new Map<string, number>();
  const gone: string[] = [];
  let count = 0;
  let added = 0;
  let offers = 0;
  let first: any = null;
  let asks = 0;
  for (let step = 0; ; step++) {
    expect(step, 'the night ends').toBeLessThan(300);
    let t = await tourOf();
    const v = t.rounds;
    if (v.timeCheck) {
      if (added) asks++;
      o.onAsk?.(`${v.timeCheck.fromRound} to ${v.timeCheck.to}`);
      const x = await tap({ action: 'apply', fromRound: v.timeCheck.fromRound, to: v.timeCheck.to });
      expect(x.status, x.text).toBe(200);
      continue;
    }
    if (gone.length < (o.leavers ?? 1) && count >= (o.after ?? 3) + 2 * gone.length) {
      const free = v.players.find((p: any) => p.name !== 'Alex' && !gone.includes(p.id) && !v.games.some((g: any) => g.status === 'playing' && [...g.a.ids, ...g.b.ids].includes(p.id)));
      if (free) {
        for (const action of ['late', 'notComing']) {
          const x = await tap({ action, unit: free.id });
          expect(x.status, x.text).toBe(200);
        }
        gone.push(free.id);
        t = await tourOf();
        // Nothing is added by itself.
        expect(t.rounds.games.length).toBe(v.games.length);
        continue;
      }
    }
    if (v.bonus && gone.length) {
      offers++;
      first ??= v.bonus;
      if (take) {
        const was = v.games.length;
        const x = await tap({ action: 'bonus', key: v.bonus.key });
        expect(x.status, x.text).toBe(200);
        // The same tap again, late: nothing more.
        await tap({ action: 'bonus', key: v.bonus.key });
        const now = (await tourOf()).rounds;
        expect(now.games.length).toBeGreaterThan(was);
        const more = now.games.slice(was);
        expect(new Set(more.map((g: any) => g.round)).size, 'one round a tap').toBe(1);
        for (const g of more) for (const p of gone) expect([...g.a.ids, ...g.b.ids]).not.toContain(p);
        added++;
        continue;
      }
    }
    const live = v.courtsNow.filter((c: any) => c.num !== null).map((c: any) => v.games.find((g: any) => g.num === c.num));
    if (!live.length) {
      if (v.breakNow) app.now = Date.parse(v.breakNow.until) + 1000;
      else if (v.games.every((g: any) => g.status === 'done' || g.status === 'skipped')) break;
      else app.now += 5 * MIN;
      continue;
    }
    const on = live.flatMap((g: any) => [...g.a.ids, ...g.b.ids]);
    expect(new Set(on).size, 'one place at a time').toBe(on.length);
    for (const p of gone) expect(on).not.toContain(p);
    const g = live[0];
    // The first round has its warm-up.
    app.now += (((o.minutes ?? 12) * (SHORTER[g.playTo] ?? 1) + (g.round === 1 ? 10 : 0)) / live.length) * MIN;
    const x = await tap({ action: 'score', num: g.num, a: g.playTo, b: (g.num * 3) % g.playTo, seen: g.stamp ?? '' });
    if (x.status === 409 && x.data.error === 'not_yet') {
      app.now += 5 * MIN;
      continue;
    }
    expect(x.status, x.text).toBe(200);
    for (const p of [...g.a.ids, ...g.b.ids]) plays.set(p, (plays.get(p) ?? 0) + 1);
    count++;
  }
  const t = await tourOf();
  const stay = t.rounds.players.map((p: any) => p.id).filter((p: string) => !gone.includes(p)).map((p: string) => plays.get(p) ?? 0);
  const out = { ctx, id, t, tap, gone, added, asks, offers, first, rest, count, least: Math.min(...stay), most: Math.max(...stay), minutes: (app.now - started) / MIN };
  if (process.env.MODEL_LOG) console.log(`${n}p ${courts}c take=${take} left=${gone.length}: ${out.least} to ${out.most} games, ${Math.round(out.minutes)} min, ${added} added`);
  return out;
}

describe('C: a player leaves, and rounds are offered to make up for the games that are off', () => {
  const mixes: [number, 1 | 2][] = [[6, 1], [7, 1], [8, 1], [8, 2], [9, 2], [10, 2], [11, 2], [12, 2]];
  it.each(mixes)('%i players, %i court(s): with the offered rounds everyone left plays more, about as often, and it ends in time', async (n, courts) => {
    const no = await night(n, courts, false);
    const yes = await night(n, courts, true);
    // The same words and tap as every "Add a round".
    if (yes.first) expect(yes.first).toMatchObject({ kind: 'round' });
    expect(yes.least).toBeGreaterThanOrEqual(no.least);
    // (Games, not minutes: an added round can come with shorter games, so the night need not last longer.)
    if (yes.added) expect(yes.count, 'more games are played').toBeGreaterThan(no.count);
    // (The courts close at 130 minutes: it began 10 minutes early.)
    expect(yes.minutes, 'it ends in time').toBeLessThanOrEqual(130);
    expect(yes.asks, 'to 9, then to 7 at most').toBeLessThanOrEqual(2);
    // As even as the time allows.
    expect(yes.most - yes.least).toBeLessThanOrEqual(Math.max(2, no.most - no.least));
    if (n === 6) {
      expect(yes.added).toBeGreaterThan(0);
      expect(yes.least).toBeGreaterThan(no.least);
    }
    const e = await yes.ctx.organizer.call('POST', `/api/admin/quick-tourney/${yes.id}/end`, { seen: yes.t.end.seen });
    expect(e.status, e.text).toBe(200);
    expect((await cardOf(yes.ctx, 'Casey')).results.rows.length).toBe(n);
    expect(theRest(yes.ctx) === yes.rest, 'the game, the money and the planned tournament').toBe(true);
    books(yes.ctx);
  }, 120_000);

  it('after "play to 9" the same question does not come back, also with games that are off', async () => {
    // 15 minute games run late: the Time check asks, and one tap answers it.
    const seen = new Map<string, number>();
    const slow = await night(9, 2, true, { minutes: 19, onAsk: (k) => seen.set(k, (seen.get(k) ?? 0) + 1) });
    expect(slow.gone).toHaveLength(1);
    expect(seen.size).toBeGreaterThan(0);
    for (const [k, times] of seen) expect(times, k).toBe(1);
  }, 60_000);

  it('two leave: still offered, and still nobody who left plays', async () => {
    const yes = await night(10, 2, true, { leavers: 2 });
    expect(yes.gone).toHaveLength(2);
    expect(yes.most - yes.least).toBeLessThanOrEqual(3);
    expect(yes.minutes).toBeLessThanOrEqual(120);
  }, 60_000);

  it('a slow night has no time left: nothing is offered', async () => {
    const slow = await night(8, 1, true, { after: 5, minutes: 21 });
    expect(slow.added).toBe(0);
  }, 60_000);

  it('the sums: when a round is worth it, and how long it takes', () => {
    const g = (players: string[], o: Partial<LeftGame> = {}): LeftGame => ({ players, playTo: 11, off: false, done: true, onCourt: null, took: 12, added: false, ...o });
    const all = ['a', 'b', 'c', 'd', 'e'];
    expect(leftWants([g(['a', 'b', 'c', 'd'])], all, 4)).toBe(false); // nobody left: nothing is off
    const off = g(['a', 'b', 'c', 'x'], { off: true, done: false, took: null });
    expect(leftWants([g(['a', 'b', 'c', 'd']), off], all, 4)).toBe(true);
    expect(leftWants([g(['a', 'b', 'c', 'd']), off], ['a', 'b', 'c'], 4)).toBe(false); // too few to play
    // Made up, and everyone has played as often as they can: no more.
    expect(leftWants([g(['a', 'b', 'c', 'd']), off, g(['b', 'c', 'd', 'a'], { added: true })], ['a', 'b', 'c', 'd'], 4)).toBe(false);
    const one = leftMinutes([g(['a', 'b', 'c', 'd'])], [{ players: ['a', 'b', 'c', 'd'], playTo: 11 }], 1);
    const two = leftMinutes([g(['a', 'b', 'c', 'd'])], [{ players: ['a', 'b', 'c', 'd'], playTo: 11 }, { players: ['a', 'b', 'c', 'e'], playTo: 11 }], 2);
    expect(one).toBeGreaterThan(5);
    expect(two, 'the same people never play two games at once').toBeGreaterThanOrEqual(2 * one - 0.001);
    expect(leftFits(0, 60, 120)).toBe(true);
    expect(leftFits(60, 60, 120)).toBe(false);
  });
});

describe('B: a player who left early is not suggested for a prize', () => {
  it('the Overachiever: the next one down, together with the organizer skipped', () => {
    const row = (id: string, units: number) => ({ id, units, games: 4, points: 30, level: 300 }) as any;
    const table = [row('x', 50), row('y', 30), row('z', 30)];
    const won = (...a: [skip?: string | null, left?: Set<string>]) => overWinners(table, ...a).map((r) => r.id);
    expect(won()).toEqual(['x']);
    expect(won(null, new Set(['x']))).toEqual(['y', 'z']);
    expect(won('y', new Set(['x']))).toEqual(['z']);
    expect(won(null, new Set(['x', 'y', 'z']))).toEqual([]);
  });

  it('1st and 2nd go to players who stayed; the one who left is on the board, and Edit awards can still pick them', async () => {
    const r = await night(8, 2, false, { after: 7 });
    const left = r.t.rounds.players.find((p: any) => p.id === r.gone[0]);
    expect(left.left).toBe(true);
    expect(r.t.rounds.standings.map((s: any) => s.name)).toContain(left.name);
    expect(r.t.end.first.name).not.toBe(left.name);
    expect(r.t.end.second.name).not.toBe(left.name);
  }, 60_000);
});
