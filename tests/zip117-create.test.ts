import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { CREATE_EARLY_CENTS, CREATE_REGULAR_CENTS, defaultEarlyUntil, earlyCreateProblem, earlyDays, earlyLimitMs, limitWordsOf } from '../shared/earlyCreate';
import { DEFAULT_TICKET_CENTS } from '../shared/tournament';

// Zip 117 (🎾117.create tourney): Early price, Regular price and Early until on Create tournament (with Early bird pricing on). The rule is
// Zip 94's and does not change: what Create saves is exactly the row the old way (Create, then the gear sheet's Early price) saves, so every
// later step (lock in, Mark paid, drop out, Money, Prizes, the downgrade) reads it as before. Exact dollars, both integrity files at 0.
// The clock starts Monday Oct 26, 2026, 12 PM Eastern (tests/harness.ts). The tournament is Thu Nov 12; Pay by (once the date is picked) is
// Wed Nov 11, 7:00 PM EST; Create's default early end is 3 days before it, Sun Nov 8, 7:00 PM EST.

const TZ = 'America/Detroit';
const NOW = Date.parse('2026-10-26T16:00:00.000Z');
const DATE = '2026-11-12';
const BASE = { name: 'Winter Classic', dates: [DATE], ticketCents: 2000, creditCents: 0, secondCreditCents: 0, visibility: 'all', format: 'vote' };
const UNTIL = '2026-11-09T00:00:00.000Z'; // Sun Nov 8, 7:00 PM EST (the default)
const UNTIL_MS = Date.parse(UNTIL);
const PAY_BY = '2026-11-12T00:00:00.000Z'; // Wed Nov 11, 7:00 PM EST
const NAMES = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
const OLD_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks.sql'), 'utf8');
const TOUR_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks-tournament.sql'), 'utf8');

type Base = Awaited<ReturnType<typeof setupGroup>>;
type Ctx = Base & { tid: string };

async function group(opts: { switchOn?: boolean } = {}): Promise<Base> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  expect((await base.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
  if (opts.switchOn !== false) expect((await base.organizer.call('PUT', '/api/admin/early-bird-switch', { on: true })).status).toBe(200);
  return base;
}
const create = (base: Base, body: Record<string, unknown>, headers: Record<string, string> = {}) => base.organizer.call('POST', '/api/admin/tournament', body, headers);
const rows = (base: Base) => base.app.db.raw.prepare('SELECT * FROM tournaments').all() as Record<string, unknown>[];
const ticket = (ctx: Ctx, name: string) =>
  ctx.app.db.raw.prepare('SELECT place, price_cents, credit_cents, paid_cents, claim_cents FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(ctx.tid, ctx.byName[name]) as Record<string, number | string>;
const pot = (ctx: Base, name: string): number =>
  Number(
    (
      ctx.app.db.raw
        .prepare(
          `SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c
           FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL`,
        )
        .get(ctx.byName[name]) as { c: number }
    ).c,
  );
const give = async (ctx: Base, name: string, cents: number) => {
  const r = await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: pot(ctx, name) });
  expect(r.status, r.text).toBe(200);
};
const lock = async (ctx: Ctx, name: string, priceCents: number) => (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents });
const dash = async (ctx: Base) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
function books(ctx: Base) {
  for (const sql of [OLD_SQL, TOUR_SQL]) {
    const r = ctx.app.db.raw.prepare(sql).get() as Record<string, number>;
    for (const [k, n] of Object.entries(r)) if (!k.startsWith('info_')) expect(Number(n), `${k} must be 0`).toBe(0);
  }
}

/** Create with the early rows (the defaults: $18, $20, Sun Nov 8 7 PM), sign up five, pick Thu Nov 12 (Pay by Wed Nov 11, 7 PM). */
async function world(): Promise<Ctx> {
  const base = await group();
  const made = await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL });
  expect(made.status, made.text).toBe(200);
  const ctx: Ctx = { ...base, tid: made.data.id };
  for (const name of NAMES) {
    const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates: [DATE] });
    expect(r.status, r.text).toBe(200);
  }
  const d = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE });
  expect(d.status, d.text).toBe(200);
  books(ctx);
  return ctx;
}

describe('the starting numbers and the limit (shared/earlyCreate.ts)', () => {
  it('$18 early and $20 regular with the switch on; the old $16 start stays for the switch off', () => {
    expect([CREATE_EARLY_CENTS, CREATE_REGULAR_CENTS, DEFAULT_TICKET_CENTS]).toEqual([1800, 2000, 1600]);
  });
  it('the limit is the Pay by the EARLIEST date would get (the night before, 7 PM); the default ends 3 days before it, 7 PM', () => {
    expect(new Date(earlyLimitMs([DATE], TZ, NOW)).toISOString()).toBe(PAY_BY);
    expect(defaultEarlyUntil([DATE], TZ, NOW)).toBe(UNTIL);
    // Three dates: Thu Nov 5 is the earliest; its Pay by is Wed Nov 4, 7 PM EST; the default Sun Nov 1, 7 PM EST (the day the clocks go back).
    const three = ['2026-11-19', '2026-11-05', DATE];
    expect(new Date(earlyLimitMs(three, TZ, NOW)).toISOString()).toBe('2026-11-05T00:00:00.000Z');
    expect(defaultEarlyUntil(three, TZ, NOW)).toBe('2026-11-02T00:00:00.000Z');
    // A date 3 days out (Thu Oct 29): Pay by Wed Oct 28 7 PM EDT; 3 days before has passed, so 2 days before: today, Mon Oct 26 7 PM EDT.
    expect(defaultEarlyUntil(['2026-10-29'], TZ, NOW)).toBe('2026-10-26T23:00:00.000Z');
    // Tomorrow: no room for an early price; no date: nothing.
    expect(defaultEarlyUntil(['2026-10-27'], TZ, NOW)).toBeNull();
    expect(defaultEarlyUntil([], TZ, NOW)).toBeNull();
    expect(earlyLimitMs([], TZ, NOW)).toBe(Infinity);
  });
  it('the day picker: today through the Pay by day', () => {
    const days = earlyDays([DATE], TZ, NOW);
    expect(days[0]).toBe('2026-10-26');
    expect(days[days.length - 1]).toBe('2026-11-11');
    expect(days).toHaveLength(17);
    expect(earlyDays([], TZ, NOW)).toEqual([]);
  });
  it('the words: the gear sheet’s rules, the same on the phone and the server', () => {
    const limit = earlyLimitMs([DATE], TZ, NOW);
    const words = limitWordsOf(limit, TZ);
    expect(words).toBe('Wed, Nov 11, 7:00 PM');
    const check = (earlyCents: number, untilIso: string | null, regular = 2000) => earlyCreateProblem({ earlyCents, untilIso }, regular, NOW, limit, words);
    expect(check(1800, UNTIL)).toBeNull();
    expect(check(1900, PAY_BY.replace('00:00:00', '23:59:00').replace('11-12', '11-11'))).toBeNull();
    expect(check(2000, UNTIL)).toBe('The early price must be lower than the regular price.');
    expect(check(2100, UNTIL)).toBe('The early price must be lower than the regular price.');
    expect(check(1800, UNTIL, 1800)).toBe('The early price must be lower than the regular price.');
    expect(check(0, UNTIL)).toBe('The early price must be lower than the regular price.');
    expect(check(1850, UNTIL)).toBe('Type the early price in whole dollars.');
    expect(check(1800, null)).toBe('Pick the day the early price ends.');
    expect(check(1800, '2026-10-26T15:00:00.000Z')).toBe('Pick an early price end that has not passed.');
    expect(check(1800, PAY_BY)).toBe('The early price must end before Pay by (Wed, Nov 11, 7:00 PM).');
    expect(check(1800, '2026-11-12T01:00:00.000Z')).toBe('The early price must end before Pay by (Wed, Nov 11, 7:00 PM).');
  });
});

describe('Create tournament with Early bird pricing on', () => {
  it('saves $18 early, $20 regular and the end in the one Create; exactly the row the old way (Create, then the gear) saves', async () => {
    const base = await group();
    const made = await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL });
    expect(made.status, made.text).toBe(200);
    const t = await dash(base);
    expect(t.ticketCents).toBe(2000);
    expect(t.early).toEqual({ cents: 1800, until: UNTIL, locked: false, on: true });
    expect(t.priceNowCents).toBe(1800);
    const [row] = rows(base);
    expect(row).toMatchObject({ ticket_cents: 2000, early_cents: 1800, early_until: UNTIL, status: 'signup', pay_by: null });
    // The old way, on a second group at the same moment: Create at $20, then the gear sheet's Early price.
    const old = await group();
    const o = await create(old, BASE);
    expect((await old.organizer.call('PUT', `/api/admin/tournament/${o.data.id}/early`, { earlyCents: 1800, until: UNTIL })).status).toBe(200);
    const [oldRow] = rows(old);
    const skip = new Set(['id', 'group_id', 'created_at', 'updated_at', 'shown_at']);
    const same = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !skip.has(k)));
    expect(same(row)).toEqual(same(oldRow));
    // History: the same one line as before ("Alex opened sign-up for ..."); the early price rides its details.
    const hist = (await base.organizer.call('GET', '/api/admin/activity')).data.entries as { action: string; text?: string }[];
    expect(hist.filter((h) => h.action === 'tournament_created')).toHaveLength(1);
    expect(hist.filter((h) => h.action.startsWith('tournament_early'))).toHaveLength(0);
    books(base);
  });

  it('a bad entry is refused with a clear message and nothing is saved', async () => {
    const base = await group();
    const bad = async (body: Record<string, unknown>, message: string) => {
      const r = await create(base, { ...BASE, ...body });
      expect(r.status, r.text).toBe(400);
      expect(r.data.message).toBe(message);
      expect(rows(base)).toHaveLength(0);
    };
    await bad({ earlyCents: 2000, earlyUntil: UNTIL }, 'The early price must be lower than the regular price.');
    await bad({ earlyCents: 2200, earlyUntil: UNTIL }, 'The early price must be lower than the regular price.');
    await bad({ earlyCents: 1850, earlyUntil: UNTIL }, 'Type the early price in whole dollars.');
    await bad({ earlyCents: 1800, earlyUntil: PAY_BY }, 'The early price must end before Pay by (Wed, Nov 11, 7:00 PM).');
    await bad({ earlyCents: 1800, earlyUntil: '2026-11-13T00:00:00.000Z' }, 'The early price must end before Pay by (Wed, Nov 11, 7:00 PM).');
    await bad({ earlyCents: 1800, earlyUntil: '2026-10-25T23:00:00.000Z' }, 'Pick an early price end that has not passed.');
    await bad({ earlyCents: 1800 }, 'Pick the day the early price ends.');
    await bad({ earlyUntil: UNTIL }, 'Type an early price, or clear the day.');
    // Three dates: the earliest (Thu Nov 5) sets the limit, Wed Nov 4, 7 PM.
    await bad({ dates: ['2026-11-05', DATE], earlyCents: 1800, earlyUntil: UNTIL }, 'The early price must end before Pay by (Wed, Nov 4, 7:00 PM).');
    expect((await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL })).status).toBe(200);
    expect(rows(base)).toHaveLength(1);
  });

  it('the Early price emptied: a plain $20 tournament, no early bird (as before)', async () => {
    const base = await group();
    expect((await create(base, { ...BASE, earlyCents: null, earlyUntil: null })).status).toBe(200);
    expect(rows(base)[0]).toMatchObject({ ticket_cents: 2000, early_cents: null, early_until: null });
    expect((await dash(base)).priceNowCents).toBeUndefined();
  });
});

describe('Create tournament with Early bird pricing off: exactly as before', () => {
  it('no early fields: the row as before ($16, nothing early); early fields are refused and nothing is saved', async () => {
    const base = await group({ switchOn: false });
    const refused = await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL });
    expect(refused.status).toBe(409);
    expect(refused.data.message).toBe('Early bird pricing is off. Look again.');
    expect(rows(base)).toHaveLength(0);
    expect((await create(base, { ...BASE, ticketCents: 1600 })).status).toBe(200);
    expect(rows(base)[0]).toMatchObject({ ticket_cents: 1600, early_cents: null, early_until: null });
    expect((await dash(base)).early).toBeUndefined();
  });
  it('the kill switch (EARLY_BIRD=off): the dashboard says so (Create shows no early rows) and the server refuses early fields', async () => {
    const base = await group();
    expect((await base.organizer.call('GET', '/api/admin/dashboard')).data.earlyBirdKilled).toBeUndefined();
    base.app.env.EARLY_BIRD = 'off';
    expect((await base.organizer.call('GET', '/api/admin/dashboard')).data.earlyBirdKilled).toBe(true);
    expect((await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL })).data.message).toBe('Early bird pricing is off. Look again.');
    expect(rows(base)).toHaveLength(0);
  });
  it('this phone’s private link (?earlybird=on, X-Early-Bird) shows the rows and saves them, as the gear sheet; prices wait for the switch', async () => {
    const base = await group({ switchOn: false });
    const made = await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL }, { 'X-Early-Bird': 'on' });
    expect(made.status, made.text).toBe(200);
    expect(rows(base)[0]).toMatchObject({ ticket_cents: 2000, early_cents: 1800, early_until: UNTIL });
    // Off for everyone: nobody pays the early price yet (the gear's rule).
    expect((await dash(base)).priceNowCents).toBeUndefined();
  });
});

describe('after Create: every later step reads the prices as before (exact dollars)', () => {
  it('edited later in the gear (sign-up, as today): Early price $17, a new end, Regular price $22; the date pick keeps the end before Pay by', async () => {
    const base = await group();
    const made = await create(base, { ...BASE, earlyCents: 1800, earlyUntil: UNTIL });
    const ctx: Ctx = { ...base, tid: made.data.id };
    const e = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/early`, { earlyCents: 1700, until: '2026-11-10T00:00:00.000Z' });
    expect(e.status, e.text).toBe(200);
    const s = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}`, { ...BASE, ticketCents: 2200 });
    expect(s.status, s.text).toBe(200);
    // The regular price can't go down to the early price.
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}`, { ...BASE, ticketCents: 1700 })).data.message).toBe('The ticket price must stay above the early price ($17).');
    for (const name of NAMES) expect((await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates: [DATE] })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    const t = await dash(ctx);
    expect(t.payBy).toBe(PAY_BY);
    expect(t.ticketCents).toBe(2200);
    expect(t.early).toMatchObject({ cents: 1700, until: '2026-11-10T00:00:00.000Z', locked: false });
    expect(t.priceNowCents).toBe(1700);
    // Once tickets are open on Everyone the regular price stays (as before); the early price is still free until someone locks in.
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}`, { ...BASE, ticketCents: 2400 })).data.message).toBe('Tickets have been sold. The price stays $22.');
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/early`, { earlyCents: 1800, until: UNTIL })).status).toBe(200);
    books(ctx);
  });

  it('lock in before the end pays $18, after it $20; each keeps its own; the money line counts each at its real price', async () => {
    const ctx = await world();
    for (const n of ['Blair', 'Casey']) {
      await give(ctx, n, 1800);
      expect((await lock(ctx, n, 2000)).status).toBe(409); // a stale $20 screen: look again
      const r = await lock(ctx, n, 1800);
      expect(r.data).toMatchObject({ result: 'locked', creditUsedCents: 1800 });
    }
    expect(ticket(ctx, 'Blair')).toMatchObject({ place: 'spot', price_cents: 1800, credit_cents: 1800 });
    ctx.app.now = UNTIL_MS + 60_000;
    await give(ctx, 'Devon', 2000);
    expect((await lock(ctx, 'Devon', 1800)).status).toBe(409);
    expect((await lock(ctx, 'Devon', 2000)).data).toMatchObject({ result: 'locked', creditUsedCents: 2000 });
    expect(ticket(ctx, 'Devon')).toMatchObject({ place: 'spot', price_cents: 2000, credit_cents: 2000 });
    expect(ticket(ctx, 'Blair')).toMatchObject({ price_cents: 1800 });
    // Alex's Mark paid after the end: $20.
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName.Emery, action: 'mark_paid', cents: 1800 })).status).toBe(409);
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName.Emery, action: 'mark_paid', cents: 2000 })).status).toBe(200);
    // 10 expected (Alex free): 9 tickets at $20 now, minus $2 for each of the two $18 tickets = $176. Paid now: $18 + $18 + $20 + $20 = $76.
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/plan`, { expected: 10, courts: 2 })).status).toBe(200);
    const t = await dash(ctx);
    expect(t.priceNowCents).toBeUndefined();
    expect(t.money.ticketsCents).toBe(17600);
    expect(t.cost.paidNowCents).toBe(7600);
    books(ctx);
  });

  it('drop out gives back exactly what each paid; the downgrade gives $4 back on an $18 ticket and $6 on a $20 one', async () => {
    const ctx = await world();
    for (const n of ['Blair', 'Casey']) {
      await give(ctx, n, 1800);
      expect((await lock(ctx, n, 1800)).data.result).toBe('locked');
    }
    ctx.app.now = UNTIL_MS + 60_000;
    await give(ctx, 'Devon', 2000);
    expect((await lock(ctx, 'Devon', 2000)).data.result).toBe('locked');
    // Casey drops out before Pay by: the $18 back as credit.
    expect((await (await playerPhone(ctx, 'Casey')).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid })).status).toBe(200);
    expect(pot(ctx, 'Casey')).toBe(1800);
    books(ctx);
    // Downgrade (🎾114): cancel the regular Thursday game that day first, then the confirm and the tap.
    const games = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.sessions as { id: string; startsAt: string; status: string }[];
    for (const g of games.filter((x) => (x.startsAt.startsWith('2026-11-13') || x.startsAt.startsWith(DATE)) && x.status !== 'canceled')) {
      expect((await ctx.organizer.call('POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true })).status).toBe(200);
    }
    const q = await ctx.organizer.call('GET', `/api/admin/tournament/${ctx.tid}/downgrade`);
    expect(q.status, q.text).toBe(200);
    expect(q.data.blockers).toEqual([]);
    const r = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: q.data.quote });
    expect(r.status, r.text).toBe(200);
    // The game is $14: Blair keeps $4 of the $18, Devon $6 of the $20.
    expect(pot(ctx, 'Blair')).toBe(400);
    expect(pot(ctx, 'Devon')).toBe(600);
    books(ctx);
  });
});
