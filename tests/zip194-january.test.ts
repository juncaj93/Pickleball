// Zip 194 (🎾194.audit): the January Americano Classic (Tue Jan 19, 2027, 7:30 to 9:30 PM, $20, early $18, 1st $14, 2nd $7, Overachiever $7) played
// from sign-up to payout on the real server code, with made up names, for 6 to 12 players on 1 and 2 courts. One night per mix has: somebody who
// drops out before Pay by and gets the ticket back as credit, a late arrival who gets here, a player who leaves in the middle, and an added
// round. The winners are worked out here a second time, by hand, from the scores alone.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup, ORIGIN, PIN } from './harness';

const NAMES = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Lane', 'Morgan'];
const LEVELS = [360, 350, 340, 320, 320, 300, 275, 250, 340, 320, 300, 275, 300];
const DATE = '2027-01-19';
const START = Date.parse('2027-01-20T00:30:00.000Z');
const END = START + 120 * 60_000;
const MIN = 60_000;
const SQL = ['integrity-checks.sql', 'integrity-checks-extension.sql', 'integrity-checks-tournament.sql'].map((f) => readFileSync(join(process.cwd(), 'scripts', f), 'utf8'));

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Kind = 'plain' | 'late' | 'leaves' | 'more';

async function night(n: number, courts: 1 | 2, kind: Kind, seed: number) {
  const r = rng(seed);
  const base = await setupGroup();
  const { app, organizer } = base;
  const ok = (x: { status: number; text: string }, what: string) => expect(x.status, `${what}: ${x.text.slice(0, 300)}`).toBe(200);
  const login = async () => ok(await organizer.call('POST', '/api/admin/login', { pin: PIN }, { Origin: ORIGIN }), 'sign in');
  ok(await organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' }), 'group');
  for (const x of NAMES) await organizer.call('POST', '/api/admin/players', { name: x });
  const byName = Object.fromEntries(((await organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]).map((p) => [p.name, p.id]));
  const nameOf = new Map(Object.entries(byName).map(([k, v]) => [v as string, k]));
  const ctx = { ...base, byName };
  for (const s of ['tournaments', 'adjust-credit', 'early-bird', 'overachiever']) ok(await organizer.call('PUT', `/api/admin/${s}-switch`, { on: true }), s);
  app.now = Date.parse('2026-12-09T17:00:00.000Z');
  await login();
  const made = await organizer.call('POST', '/api/admin/tournament', { name: 'The Americano Classic', dates: ['2027-01-12', DATE, '2027-01-26'], ticketCents: 2000, creditCents: 1400, secondCreditCents: 700, visibility: 'all', format: 'americano' });
  ok(made, 'create');
  const id = made.data.id as string;
  const phone = async (x: string) => {
    if (x !== 'Alex') return playerPhone(ctx, x);
    organizer.groupKey = ctx.groupKey;
    await organizer.call('POST', '/api/me', { playerId: byName.Alex });
    return organizer;
  };
  const tour = async () => {
    let d = await organizer.call('GET', '/api/admin/dashboard');
    if (d.status === 401) (await login(), (d = await organizer.call('GET', '/api/admin/dashboard')));
    return d.data.tournament;
  };
  const tap = async (body: Record<string, unknown>) => (await tour(), organizer.call('POST', `/api/admin/tournament/${id}/games`, body));
  // One more than plays signs up and pays: they drop out before Pay by.
  const quits = NAMES[n];
  const all = [...NAMES.slice(0, n), quits];
  for (const x of all) ok(await (await phone(x)).call('POST', '/api/tournament/signup', { tournamentId: id, level: LEVELS[NAMES.indexOf(x)], dates: [DATE] }), `signup ${x}`);
  ok(await organizer.call('PUT', `/api/admin/tournament/${id}/date`, { date: DATE, start: 1170, minutes: 120, courts: 2 }), 'date');
  const until = '2027-01-01T00:00:00.000Z';
  ok(await organizer.call('PUT', `/api/admin/tournament/${id}/early`, { earlyCents: 1800, until }), 'early');
  const paid = new Map<string, number>();
  const buy = async (x: string, price: number) => {
    const p = await phone(x);
    const k = await p.call('POST', '/api/tournament/lock', { tournamentId: id, intent: 'lock', priceCents: x === 'Alex' ? 0 : price });
    ok(k, `lock ${x}`);
    if (x === 'Alex') return void paid.set(x, 0);
    expect(k.data.dueCents, `due ${x}`).toBe(price);
    ok(await p.call('POST', '/api/tournament/paid', { tournamentId: id, cents: price }), `I paid ${x}`);
    ok(await organizer.call('POST', `/api/admin/tournament/${id}/ticket`, { playerId: byName[x], action: 'confirm' }), `confirm ${x}`);
    paid.set(x, price);
  };
  // With 12 playing the extra player only gets in line (the 13th), so they buy nothing.
  const cut = 2 + Math.floor(r() * (n - 2));
  const buyers = n < 12 ? [...NAMES.slice(0, n - 1), quits] : NAMES.slice(0, n - 1);
  for (const x of buyers.slice(0, cut)) await buy(x, 1800);
  app.now = Date.parse(until) + MIN;
  await login();
  for (const x of buyers.slice(cut)) await buy(x, 2000);
  if (n < 12) {
    ok(await (await phone(quits)).call('POST', '/api/tournament/back-out', { tournamentId: id }), 'back out');
    const pot = app.db.raw.prepare("SELECT COALESCE(SUM(amount_cents),0) c FROM credit_ledger WHERE player_id = ? AND kind = 'kept' AND ended_at IS NULL").get(byName[quits]) as { c: number };
    expect(Number(pot.c), 'the ticket comes back as credit').toBe(paid.get(quits));
  }
  await buy(NAMES[n - 1], 2000);
  ok(await organizer.call('PUT', `/api/admin/tournament/${id}/plan`, { expected: n, courts }), 'plan');
  app.now = Date.parse('2027-01-19T00:05:00.000Z');
  let t = await tour();
  const tickets = [...paid].filter(([x]) => x !== quits).reduce((s, [, c]) => s + c, 0);
  expect(t.money.ticketsCents, 'tickets on the card').toBe(tickets);

  // The night.
  const names = NAMES.slice(0, n);
  const start = START;
  app.now = START - 10 * MIN;
  t = await tour();
  const late = kind === 'late' ? t.rounds.games.find((g: any) => g.round === 1).a.ids[0] : null;
  if (late) ok(await tap({ action: 'late', unit: late }), 'late');
  app.now = START + MIN;
  let here = !late;
  let left: string | null = null;
  let added = 0;
  const ends = new Map<number, number>();
  const order: number[] = [];
  const leftAt = new Set<number>();
  for (let step = 0; ; step++) {
    expect(step, 'the night ends').toBeLessThan(200);
    if (!here && app.now >= start + 20 * MIN) (ok(await tap({ action: 'here', unit: late }), 'here'), (here = true));
    t = await tour();
    const v = t.rounds;
    if (kind === 'leaves' && !left && order.length >= 3) {
      const free = v.players.map((p: any) => p.id).filter((p: string) => p !== byName.Alex && !v.games.some((g: any) => g.status === 'playing' && [...g.a.ids, ...g.b.ids].includes(p)));
      const who = free[0];
      if (who) {
        ok(await tap({ action: 'late', unit: who }), 'late (leaves)');
        ok(await tap({ action: 'notComing', unit: who }), 'not coming');
        left = who;
        for (const g of v.games) if (g.status === 'done') leftAt.add(g.num);
        continue;
      }
    }
    if (v.timeCheck) {
      ok(await tap({ action: 'apply', fromRound: v.timeCheck.fromRound, to: v.timeCheck.to }), 'time check');
      continue;
    }
    if (v.bonus && kind === 'more' && added < 1) {
      ok(await tap({ action: 'bonus', key: v.bonus.key }), 'add a round');
      added++;
      continue;
    }
    const live = v.courtsNow.filter((c: any) => c.num !== null).map((c: any) => ({ court: c.court, g: v.games.find((g: any) => g.num === c.num) }));
    if (!live.length) {
      if (v.breakNow) (app.now = Date.parse(v.breakNow.until) + 1000);
      else if (v.games.every((g: any) => g.status === 'done' || g.status === 'skipped')) break;
      else if (v.games.some((g: any) => g.held)) app.now += 5 * MIN;
      else throw new Error('nothing on a court');
      continue;
    }
    expect(live.length).toBeLessThanOrEqual(courts);
    const on = live.flatMap(({ g }: any) => [...g.a.ids, ...g.b.ids]);
    expect(new Set(on).size, 'one place at a time').toBe(on.length);
    if (left) expect(on, 'the player who left').not.toContain(left);
    if (!here) expect(on, 'the late player').not.toContain(late);
    for (const { g } of live) if (!ends.has(g.num)) (ends.set(g.num, app.now + (11 + r() * 5 + (g.round === 1 ? 8 : 0)) * MIN), order.push(g.num));
    app.now = Math.max(app.now, Math.min(...live.map(({ g }: any) => ends.get(g.num)!)));
    for (const { g } of live) {
      if (ends.get(g.num)! > app.now) continue;
      const to = g.playTo ?? 11;
      const [hi, lo] = [to, Math.floor(r() * to)];
      const who = await phone(g.a.names[0]);
      const key = (await who.call('GET', '/api/group')).data.tournament?.day?.rounds?.find((x: any) => x.num === g.num)?.key;
      const win = r() < 0.5;
      ok(await who.call('POST', '/api/tournament/game', { tournamentId: id, num: g.num, action: 'score', mine: win ? hi : lo, theirs: win ? lo : hi, ...(key ? { key } : {}) }), `score ${g.num}`);
    }
  }
  const finish = app.now;
  t = await tour();
  const done = t.rounds.games.filter((g: any) => g.status === 'done');
  expect(new Set(order).size).toBe(order.length);
  expect(done.length).toBe(order.length);
  // By hand: points for, points against, wins. A player's place counts per game when the numbers of games differ.
  const row = new Map(names.map((x) => [byName[x], { p: 0, f: 0, a: 0, w: 0, partners: new Set<string>() }]));
  for (const g of done)
    for (const [us, f, a] of [[g.a.ids, g.scoreA, g.scoreB], [g.b.ids, g.scoreB, g.scoreA]] as [string[], number, number][])
      for (const x of us) {
        const m = row.get(x)!;
        m.p++, (m.f += f), (m.a += a), (m.w += f > a ? 1 : 0), m.partners.add(us.find((y) => y !== x)!);
      }
  const counts = [...row].filter(([x]) => x !== left).map(([, m]) => m.p);
  let e = t.end;
  expect(e, 'the End card').toBeTruthy();
  const place = (x: string) => {
    const m = row.get(x)!;
    return m.p ? [m.f / m.p, (m.f - m.a) / m.p, m.w / m.p] : [-1, 0, 0];
  };
  // The board holds a player who left too, by their games so far (Zip 195: End never suggests them for a prize; Edit awards can still pick them).
  const board = t.rounds.standings.map((s: any) => byName[s.name]);
  const stayed = board.filter((x: string) => x !== left);
  for (let i = 1; i < stayed.length; i++) {
    const [x, y] = [place(stayed[i - 1]), place(stayed[i])];
    const d = x.map((q, j) => q - y[j]).find((q) => Math.abs(q) > 1e-9) ?? 0;
    expect(d, `place ${i} above place ${i + 1}`).toBeGreaterThanOrEqual(0);
  }
  // Payout.
  const seenBefore = JSON.stringify((await (await phone(names[1])).call('GET', '/api/group')).data.tournament);
  expect(seenBefore).not.toMatch(/overachiev/i);
  // Zip 195: Edit awards can still pick a player who left, for a place and for the Overachiever.
  if (left) {
    const save = (first: string, second: string, overPick: string | null) =>
      organizer.call('POST', `/api/admin/tournament/${id}/awards`, { action: 'save', first, second, championCents: 1400, secondCents: 700, weeks: 1, overPick });
    expect(e.choices.map((c: any) => c.key)).toContain(left);
    ok(await save(left, stayed[1], left), 'pick the player who left');
    e = (await tour()).end;
    expect([e.first.name, e.second.name]).toEqual([nameOf.get(left), nameOf.get(stayed[1])]);
    expect(JSON.stringify(e.over)).toContain(nameOf.get(left)!);
    ok(await save(stayed[0], stayed[1], null), 'back to the suggestion');
    e = (await tour()).end;
  }
  const endTap = () => organizer.call('POST', `/api/admin/tournament/${id}/awards`, { action: 'end', seen: e.seen });
  ok(await endTap(), 'Finalize');
  await endTap(); // a second tap pays nothing more
  const got = app.db.raw.prepare("SELECT player_id, amount_cents, reason FROM credit_ledger WHERE reason LIKE ? AND kind = 'kept' AND ended_at IS NULL").all(`tour:${id}:%`) as { player_id: string; amount_cents: number; reason: string }[];
  const prize = (w: string) => got.filter((g) => g.reason === `tour:${id}:${w}`).map((g) => [nameOf.get(g.player_id), Number(g.amount_cents)]);
  const [first, second] = [e.first.name, e.second.name];
  expect([first, second]).toEqual([nameOf.get(stayed[0]), nameOf.get(stayed[1])]);
  expect(prize('champion'), 'first').toEqual(first === 'Alex' ? [] : [[first, 1400]]);
  expect(prize('second'), 'second').toEqual(second === 'Alex' ? [] : [[second, 700]]);
  const over = prize('overachiever');
  expect(over.reduce((s, [, c]) => s + (c as number), 0), 'Overachiever').toBe(700);
  expect(over.map(([x]) => x)).not.toContain('Alex');
  if (left) expect(over.map(([x]) => x)).not.toContain(nameOf.get(left));
  for (const sql of SQL) for (const [k, x] of Object.entries(app.db.raw.prepare(sql).get() as Record<string, number>)) if (!k.startsWith('info_')) expect(Number(x), k).toBe(0);
  // Everybody's phone opens after the night.
  app.now += 60 * MIN;
  for (const x of names) ok(await (await phone(x)).call('GET', '/api/group'), `Home ${x}`);
  return { games: done.length, rounds: Math.max(...done.map((g: any) => g.round)), each: [Math.min(...counts), Math.max(...counts)], over: Math.round((finish - END) / MIN), added, left: left && nameOf.get(left) };
}

const only = process.env.JAN_N ? process.env.JAN_N.split(',').map(Number) : null;
const seeds = Number(process.env.JAN_SEEDS ?? 1);
describe('zip 194: the January Americano, sign-up to payout', () => {
  // The unit run plays a small mix; JAN_N=6,7,8,9,10,11,12 plays them all.
  const mixes: [number, 1 | 2, Kind][] = only
    ? only.flatMap((n) => ([1, 2] as const).filter((c) => c === 1 || n >= 8).flatMap((c) => (['plain', 'late', 'leaves', 'more'] as const).map((k) => [n, c, k] as [number, 1 | 2, Kind])))
    : [[6, 1, 'leaves'], [7, 1, 'late'], [8, 2, 'more'], [10, 2, 'leaves'], [11, 2, 'late'], [12, 2, 'plain']];
  for (const [n, c, k] of mixes)
    for (let s = 1; s <= seeds; s++)
      it(`${n} players, ${c} court${c === 1 ? '' : 's'}, ${k}${seeds > 1 ? `, night ${s}` : ''}`, async () => {
        const out = await night(n, c, k, n * 1000 + c * 100 + k.length * 10 + s);
        console.log(`JAN ${n}p ${c}c ${k}: ${JSON.stringify(out)}`);
        if (k === 'plain') expect(out.each[1] - out.each[0], 'games each').toBeLessThanOrEqual(1);
      }, 180_000);
});
