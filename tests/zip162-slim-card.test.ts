// Zip 162 (🎾162.slim-card): the slim tournament row's rule (shared/slimTour.ts) and the ticket Pay sheet's block (shared/tournamentTickets.ts
// paySheetLines), on the server's own answers. The clock starts Mon Oct 26, 2026, 12 PM Eastern; the tournament is Thu Nov 12, 7:30 PM (17 days
// away); the ticket is $16, the early price $14 until Fri Oct 30, 7:00 PM EDT (the same world as tests/zip160-ticket-credit.test.ts).
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { SLIM_LABEL, slimActionOf, slimTourOf } from '../shared/slimTour';
import { paySheetLines } from '../shared/tournamentTickets';
import type { PlayerTournamentView } from '../shared/tournament';

const TZ = 'America/Detroit';
const DATE = '2026-11-12';
const UNTIL = '2026-10-30T23:00:00.000Z';
type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  for (const sw of ['tournaments-switch', 'adjust-credit-switch', 'early-bird-switch']) expect((await base.organizer.call('PUT', `/api/admin/${sw}`, { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', { name: 'The Americano Classic', dates: ['2026-11-05', DATE], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
  expect(created.status, created.text).toBe(200);
  const ctx: Ctx = { ...base, byName, tid: created.data.id };
  for (const name of ['Blair', 'Casey', 'Devon', 'Emery']) {
    const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 300, dates: [DATE] });
    expect(r.status, r.text).toBe(200);
  }
  expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
  const e = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/early`, { earlyCents: 1400, until: UNTIL });
  expect(e.status, e.text).toBe(200);
  return ctx;
}

const tourOf = async (ctx: Ctx, name: string): Promise<PlayerTournamentView> => (await (await playerPhone(ctx, name)).call('GET', '/api/group')).data.tournament;
const lock = async (ctx: Ctx, name: string, priceCents: number) => (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents });
const pot = (ctx: Ctx, name: string): number =>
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
async function give(ctx: Ctx, name: string, cents: number) {
  const r = await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: pot(ctx, name) });
  expect(r.status, r.text).toBe(200);
}

describe('the slim row: the right button per state, more than 7 days away', () => {
  it('not signed up: Sign up; signed up with a spot: Lock in (no price); locked in: Who’s in', async () => {
    const ctx = await world();
    const frankie = slimTourOf(await tourOf(ctx, 'Frankie'), ctx.app.now, TZ);
    expect(frankie).toEqual({ action: 'signup', label: 'Sign up', when: 'Thu, Nov 12 · 7:30 PM' });
    expect(slimTourOf(await tourOf(ctx, 'Blair'), ctx.app.now, TZ)?.label).toBe('Lock in');
    expect((await lock(ctx, 'Blair', 1400)).data).toMatchObject({ result: 'due', dueCents: 1400 });
    // An I paid counts as locked in (the trust rule): Who's in.
    const paid = await (await playerPhone(ctx, 'Blair')).call('POST', '/api/tournament/paid', { tournamentId: ctx.tid, cents: 1400 });
    expect(paid.status, paid.text).toBe(200);
    expect(slimTourOf(await tourOf(ctx, 'Blair'), ctx.app.now, TZ)?.action).toBe('who');
    expect(SLIM_LABEL.who).toBe('Who’s in');
  });
  it('credit covering the whole ticket: still Lock in (it locks at once, no Pay sheet)', async () => {
    const ctx = await world();
    await give(ctx, 'Devon', 2000);
    expect(slimTourOf(await tourOf(ctx, 'Devon'), ctx.app.now, TZ)?.label).toBe('Lock in');
    expect((await lock(ctx, 'Devon', 1400)).data).toMatchObject({ result: 'locked', dueCents: 0 });
    expect(slimTourOf(await tourOf(ctx, 'Devon'), ctx.app.now, TZ)?.action).toBe('who');
  });
  it('inside the last 7 days the big card comes back (exactly 7 days before is the big card)', async () => {
    const ctx = await world();
    const t = await tourOf(ctx, 'Frankie');
    const start = Date.parse('2026-11-13T00:30:00.000Z'); // Thu Nov 12, 7:30 PM EST
    expect(slimTourOf(t, start - 7 * 86_400_000 - 60_000, TZ)?.action).toBe('signup');
    expect(slimTourOf(t, start - 7 * 86_400_000, TZ)).toBeNull();
    expect(slimTourOf(t, start - 86_400_000, TZ)).toBeNull();
    expect(slimTourOf(t, start + 60_000, TZ)).toBeNull();
  });
});

describe('the slim row: states built by hand (shared/slimTour.ts slimActionOf)', () => {
  const base: PlayerTournamentView = {
    id: 't',
    name: 'The Americano Classic',
    format: 'americano',
    status: 'tickets',
    start: 19 * 60 + 30,
    minutes: 150,
    openDates: [DATE],
    finalDate: DATE,
    names: [],
    me: { level: 300, dates: [DATE] },
  } as unknown as PlayerTournamentView;
  const tix = (over: Record<string, unknown> = {}, mine: Record<string, unknown> | null = null) => ({
    size: 8,
    full: false,
    priceCents: 1600,
    payBy: '2026-11-10T00:00:00.000Z',
    closed: false,
    started: false,
    freed: 0,
    locked: [],
    line: [],
    mine: mine ? { place: 'spot', creditCents: 0, paidCents: 0, claimCents: 0, owedCents: 0, ...mine } : null,
    ...over,
  });
  const at = (over: Partial<PlayerTournamentView> & Record<string, unknown>) => slimActionOf({ ...base, ...over } as PlayerTournamentView);
  it('the big card’s main button, never a new one', () => {
    expect(at({ me: null, tickets: tix() as never })).toBe('signup');
    expect(at({ tickets: tix() as never })).toBe('lock');
    expect(at({ tickets: tix({ full: true }) as never })).toBe('join');
    expect(at({ tickets: tix({}, { place: 'spot' }) as never })).toBe('who');
    expect(at({ tickets: tix({ full: true }, { place: 'line', owedCents: 1600 }) as never })).toBe('hold');
    // Before tickets open: the big card's gray Who's in.
    expect(at({ status: 'date_picked' as never, tickets: undefined })).toBe('who');
    // Pick your partner with no partner yet: Find a partner.
    expect(at({ partner: { state: 'open', locked: false } as never })).toBe('find');
  });
  it('no clear main button: the big card stays (null)', () => {
    expect(at({ me: null, tickets: tix({ closed: true }) as never })).toBeNull(); // sign-up closed
    expect(at({ me: null, openDates: [] })).toBeNull(); // the date has passed
    expect(at({ partner: { state: 'asked', locked: false } as never })).toBeNull(); // Waiting on a partner
    expect(at({ tickets: tix({ full: true }, { place: 'line', creditCents: 1600 }) as never })).toBeNull(); // spot held
    expect(at({ tickets: tix({ closed: true }) as never })).toBeNull(); // tickets closed
    expect(at({ status: 'canceled' as never })).toBeNull();
    expect(at({ status: 'rescheduled' as never })).toBeNull();
    expect(slimTourOf({ ...base, finalDate: null } as PlayerTournamentView, Date.parse('2026-10-26T16:00:00Z'), TZ)).toBeNull(); // no date picked
  });
});

describe('the Pay sheet block (paySheetLines), mocks 3 and 4', () => {
  it('no credit, early: "$14" and "Saving $2 with early bird · ends in 4 days", no credit line', async () => {
    const ctx = await world();
    expect((await lock(ctx, 'Blair', 1400)).data).toMatchObject({ result: 'due', dueCents: 1400 });
    const k = (await tourOf(ctx, 'Blair')).tickets!;
    expect(paySheetLines(k, ctx.app.now, TZ)).toEqual({ priceCents: 1400, early: 'Saving $2 with early bird · ends in 4 days', creditCents: 0 });
  });
  it('part credit, early: the title is after credit ($9); "$14", the early line and "Credit −$5"', async () => {
    const ctx = await world();
    await give(ctx, 'Casey', 500);
    expect((await lock(ctx, 'Casey', 1400)).data).toMatchObject({ result: 'due', dueCents: 900, creditUsedCents: 500 });
    const k = (await tourOf(ctx, 'Casey')).tickets!;
    const lines = paySheetLines(k, ctx.app.now, TZ);
    expect(lines).toEqual({ priceCents: 1400, early: 'Saving $2 with early bird · ends in 4 days', creditCents: 500 });
    expect(lines.priceCents - lines.creditCents).toBe(900);
  });
  it('after the deadline: the regular price and no early line', async () => {
    const ctx = await world();
    await give(ctx, 'Emery', 500);
    ctx.app.now = Date.parse(UNTIL) + 3 * 3600_000;
    expect((await lock(ctx, 'Emery', 1600)).data).toMatchObject({ result: 'due', dueCents: 1100 });
    const k = (await tourOf(ctx, 'Emery')).tickets!;
    expect(paySheetLines(k, ctx.app.now, TZ)).toEqual({ priceCents: 1600, early: null, creditCents: 500 });
  });
  it('1 day left: "ends tomorrow"; the last day: "ends today"; the deadline itself: none', () => {
    const k = { priceCents: 1400, early: { regularCents: 1600, earlyCents: 1400, until: UNTIL }, mine: null };
    expect(paySheetLines(k, Date.parse('2026-10-29T16:00:00Z'), TZ).early).toBe('Saving $2 with early bird · ends tomorrow');
    // Late the day before (11:30 PM) is still "tomorrow"; just after midnight it is "today".
    expect(paySheetLines(k, Date.parse('2026-10-30T03:30:00Z'), TZ).early).toBe('Saving $2 with early bird · ends tomorrow');
    expect(paySheetLines(k, Date.parse('2026-10-30T04:01:00Z'), TZ).early).toBe('Saving $2 with early bird · ends today');
    expect(paySheetLines(k, Date.parse('2026-10-30T22:59:00Z'), TZ).early).toBe('Saving $2 with early bird · ends today');
    expect(paySheetLines(k, Date.parse(UNTIL), TZ).early).toBeNull();
    // A deadline at exactly midnight Eastern ends the day before (Sat 12:00 AM = the end of Friday).
    const midnight = { ...k, early: { ...k.early, until: '2026-10-31T04:00:00.000Z' } };
    expect(paySheetLines(midnight, Date.parse('2026-10-30T16:00:00Z'), TZ).early).toBe('Saving $2 with early bird · ends today');
    // A ticket at the regular price (the early price no longer applies to it): no line.
    expect(paySheetLines({ ...k, priceCents: 1600 }, Date.parse('2026-10-29T16:00:00Z'), TZ).early).toBeNull();
  });
});
