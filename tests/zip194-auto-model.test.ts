// Zip 194 (🎾194.audit): auto finalize against "Everyone played" on random games, with every money switch live has on. The same random evening
// (guests, 1 or 2 courts, credit, late drops, subs, part payments) is played in two fake groups; at noon the next day one is finalized by the
// clock and the other by Alex's tap. Every seat, credit row, price and History line has to be the same, and no dollar made or lost.
// More games: AUTO_SEEDS=300 npx vitest run tests/zip194-auto-model.test.ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { world } from './zip175-world';

const SECRET = 'a-made-up-clock-secret-for-the-tests-only';
const HOUR = 3600_000;
const NOON = Date.parse('2026-10-28T16:00:00Z');
const START = Date.parse('2026-10-28T00:00:00Z');
const NAMES = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper'];
const GUESTS = ['Sam', 'Kit', 'Lee'];
const LIVE = ['late-fee-split', 'cheaper-fix-switch', 'money-rework', 'totals-refresh-switch', 'spent-totals-switch', 'players-redo-switch', 'extended-time-switch'];
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

async function evening(seed: number, by: 'clock' | 'tap') {
  const rand = rng(seed);
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(rand() * l.length)];
  const w = await world({ players: ['Gale', 'Harper'] });
  const { app, organizer, byName } = w;
  app.env.CRON_SECRET = SECRET;
  const db = app.db.raw;
  const put = async (path: string, body: unknown = { on: true }) => {
    const r = await organizer.call('PUT', `/api/admin/${path}`, body);
    expect(r.status, `${path}: ${r.text}`).toBe(200);
  };
  await put('late-fees');
  for (const s of LIVE) await put(s);
  await put('auto-finalize-switch', { on: by === 'clock' });
  const id = w.games[0].id;
  const post = (path: string, body: unknown) => organizer.call('POST', `/api/admin/sessions/${id}/${path}`, body);
  expect((await post('court-status', { status: 'booked' })).status).toBe(200);
  const cash: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const seat = (n: string) => db.prepare('SELECT * FROM session_players WHERE session_id = ? AND player_id = ?').get(id, byName[n]) as Record<string, any> | undefined;
  const row = async (n: string) => (await w.dash()).sessions.find((s: any) => s.id === id)?.roster.find((r: any) => r.name === n);
  const log: string[] = [];
  let courts = 1;
  const steps = 14 + Math.floor(rand() * 26);
  for (let i = 0; i < steps; i++) {
    // From 30 hours before to the start: the late drop clock (10 PM the night before) passes on the way.
    app.now = START - 30 * HOUR + Math.floor((29.5 * HOUR * i) / steps);
    const n = pick(NAMES);
    const inn = seat(n)?.status === 'confirmed';
    const roll = rand();
    let r: { status: number; text: string } | null = null;
    if (roll < 0.36 && !inn) (log.push(`${n} in`), (r = await (await w.phone(n)).call('POST', `/api/sessions/${id}/join`, {})));
    else if (roll < 0.5 && inn) {
      const g = pick(GUESTS);
      log.push(`${n}+${g}`);
      r = await post('guest', { playerId: byName[n], name: g });
      if (r.status === 400) r = null; // the same guest twice
    } else if (roll < 0.76 && inn) {
      const owes = (await row(n)).owesCents;
      if (!(owes > 0)) continue;
      log.push(`${n} paid ${owes}`);
      r = await post('payment', { playerId: byName[n], paid: true });
      if (r.status === 200) cash[n] += owes;
    } else if (roll < 0.86 && inn) (log.push(`${n} out`), (r = await (await w.phone(n)).call('POST', `/api/sessions/${id}/withdraw`, {})));
    else if (roll < 0.92) {
      const cents = pick([300, 500, 1400, 2000]);
      log.push(`${n} credit ${cents}`);
      await w.credit(n, cents);
      cash[n] += cents;
    } else if (roll < 0.95) (log.push('Alex'), (r = await post('me', { in: rand() < 0.8 })));
    else if (roll > 0.97) {
      courts = 3 - courts;
      log.push(`${courts} courts`);
      r = await organizer.call('PUT', `/api/admin/sessions/${id}/courts`, { courts, fromCourts: 3 - courts });
    }
    if (r && r.status !== 200) expect([409], `seed ${seed} ${log.join(' | ')}: ${r.text}`).toContain(r.status);
  }
  const heads = (await w.dash()).sessions.find((s: any) => s.id === id).confirmedCount as number;
  app.now = NOON;
  if (by === 'clock') {
    const r = await app.client().call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    expect(r.status, r.text).toBe(200);
    await app.settle();
  } else if (heads >= 4) {
    const r = await post('finalize', { everyone: true });
    expect(r.status, `seed ${seed} ${log.join(' | ')}: ${r.text}`).toBe(200);
  }
  const who = new Map(Object.entries(byName).map(([n, i]) => [i, n]));
  const drop = ({ id: _i, session_id: _s, claim_seq: _c, confirm_seq: _q, guest_seq: _g, player_id, ...r }: any) => ({ ...r, player: who.get(player_id) });
  const seats = (db.prepare('SELECT * FROM session_players WHERE session_id = ?').all(id) as any[]).map(drop).sort((a, b) => a.player.localeCompare(b.player));
  const money = (db.prepare('SELECT * FROM credit_ledger').all() as any[]).map((r) => [who.get(r.player_id), r.kind, r.amount_cents, r.reason, r.played_count, r.created_at, r.ended_at, r.session_id === id].join()).sort();
  const g = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, any>;
  const history = (await organizer.call('GET', '/api/admin/activity')).data.entries.filter((e: any) => e.createdAt === new Date(NOON).toISOString()).map((e: any) => [e.action, e.details.player ?? '', e.details.amountCents ?? '', e.details.played ?? ''].join()).sort();
  const books = db.prepare(readFileSync('scripts/integrity-checks.sql', 'utf8')).get() as Record<string, number>;
  for (const [k, v] of Object.entries(books)) if (!k.startsWith('info_')) expect(Number(v), `seed ${seed} ${by} ${k}: ${log.join(' | ')}`).toBe(0);
  // Each person's money in is still their money on the game plus their credit.
  for (const n of NAMES) {
    const x = await row(n);
    const on = !x || x.refundedAt ? 0 : x.paymentStatus === 'paid' ? x.paymentAmountCents - x.creditBackCents : x.creditCents + x.paidEarlierCents;
    expect(w.pot(n) + on, `seed ${seed} ${by} ${n}: ${log.join(' | ')}`).toBe(cash[n]);
  }
  // The price, by hand: 4 seats a court share $14 each, whole dollars.
  if (heads >= 4) expect([g.final_played_count, g.final_price_cents], `seed ${seed} ${log.join(' | ')}`).toEqual([heads, Math.min(1400, Math.floor((g.courts * 56) / heads) * 100)]);
  else expect(g.finalized_at, `seed ${seed}: fewer than 4 never finalize by themselves`).toBeNull();
  return { heads, log, same: JSON.stringify({ seats, money, history, game: [g.finalized_at, g.final_price_cents, g.final_played_count, g.courts, g.status] }, null, 1) };
}

describe('auto finalize = "Everyone played", on random games', () => {
  const seeds = Number(process.env.AUTO_SEEDS ?? 12);
  const from = Number(process.env.AUTO_FROM ?? 1);
  for (let s = from; s < from + seeds; s++)
    it(`game ${s}`, async () => {
      const a = await evening(s, 'clock');
      const b = await evening(s, 'tap');
      expect(a.log).toEqual(b.log);
      expect(a.same, a.log.join(' | ')).toBe(b.same);
      if (process.env.MODEL_LOG) console.log(`HEADS ${a.heads}`);
    }, 60_000);
});
