vi.hoisted(() => {
  (globalThis as any).window = { addEventListener() {}, removeEventListener() {}, location: { pathname: '/', search: '', hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { ticketPayWords, ticketWithCredit } from '../shared/tournamentTickets';
// The card is TSX and is type-checked in the app project; this test only renders it.
// @ts-ignore
import { TicketCard } from '../src/tournament/TournamentHome';

// The card's clock hook reads a store that server rendering cannot (no server snapshot); here it is the test's own clock (Date.now, set below).
vi.mock('../src/lib', async (orig) => ({ ...((await orig()) as Record<string, unknown>), useNow: () => Date.now() }));

// Zip 160 (Alex): a player with credit sees what they will actually pay on the ticket button ("Lock in · $9", "Lock in · Free"), no early
// price strike, and ONE small line under the buttons ("$14 ticket, $5 credit applied"). The Pay sheet asks exactly the button's amount (the
// server's Lock in answer). No credit: the card as before (the early strike and its line). The clock starts Mon Oct 26, 2026, 12 PM Eastern;
// the ticket is $16, the early price $14 until Fri Oct 30, 7:00 PM EDT (the same world as tests/zip94-early-bird.test.ts).

const DATE = '2026-11-12';
const UNTIL = '2026-10-30T23:00:00.000Z';
const AFTER_EARLY_MS = Date.parse(UNTIL) + 3 * 3600_000;
type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  for (const sw of ['tournaments-switch', 'adjust-credit-switch', 'early-bird-switch']) expect((await base.organizer.call('PUT', `/api/admin/${sw}`, { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: ['2026-11-05', DATE], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
  expect(created.status, created.text).toBe(200);
  const ctx: Ctx = { ...base, byName, tid: created.data.id };
  for (const name of ['Blair', 'Casey', 'Devon', 'Emery']) {
    const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates: [DATE] });
    expect(r.status, r.text).toBe(200);
  }
  expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
  const e = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/early`, { earlyCents: 1400, until: UNTIL });
  expect(e.status, e.text).toBe(200);
  return ctx;
}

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
/** What this player's phone draws: the ticket card's words, its HTML, and the server's view. */
async function seen(ctx: Ctx, name: string) {
  const g = (await (await playerPhone(ctx, name)).call('GET', '/api/group')).data;
  const noop = () => undefined;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(ctx.app.now);
  const html = renderToStaticMarkup(
    createElement(TicketCard, { t: g.tournament, org: 'Alex', busy: false, onSignUp: noop, onWho: noop, onEdit: noop, onDropOut: noop, onLock: noop, onHold: noop, onJoin: noop, usable: g.credit.usableCents }),
  );
  clock.mockRestore();
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return { html, text, t: g.tournament };
}
const lock = async (ctx: Ctx, name: string, priceCents: number) => (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents });

describe('the rule (shared/tournamentTickets.ts ticketWithCredit)', () => {
  it('$0, part and full credit; credit already on the ticket counts in the line', () => {
    const k = (priceCents: number, mine: { creditCents: number; owedCents: number } | null = null) => ({ priceCents, mine });
    expect(ticketWithCredit(k(1800), 0)).toEqual({ payCents: 1800, creditCents: 0, line: null });
    expect(ticketWithCredit(k(1800), 500)).toEqual({ payCents: 1300, creditCents: 500, line: '$18 ticket, $5 credit applied' });
    expect(ticketWithCredit(k(1800), 1800)).toEqual({ payCents: 0, creditCents: 1800, line: '$18 ticket, $18 credit applied' });
    expect(ticketWithCredit(k(1800), 5000)).toEqual({ payCents: 0, creditCents: 1800, line: '$18 ticket, $18 credit applied' });
    expect(ticketWithCredit(k(1800, { creditCents: 500, owedCents: 1300 }), 0)).toEqual({ payCents: 1300, creditCents: 500, line: '$18 ticket, $5 credit applied' });
    expect(ticketWithCredit(k(1800, { creditCents: 500, owedCents: 1300 }), 300)).toEqual({ payCents: 1000, creditCents: 800, line: '$18 ticket, $8 credit applied' });
    expect(ticketWithCredit(k(0), 900)).toEqual({ payCents: 0, creditCents: 0, line: null }); // the organizer's $0 seat
    expect(ticketPayWords(1300)).toBe('$13');
    expect(ticketPayWords(0)).toBe('Free');
  });
});

describe('the ticket card and the Pay sheet, early price', () => {
  it('no credit: "Lock in · $16 $14" with the $16 struck, the early line, no credit line (as before)', async () => {
    const ctx = await world();
    const { html, text } = await seen(ctx, 'Blair');
    expect(text).toContain('Lock in · $16 $14');
    expect(html).toContain('data-tc-was');
    expect(html).not.toContain('data-tc-credit-line');
    expect(text).not.toContain('credit applied');
    const r = await lock(ctx, 'Blair', 1400);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 1400, creditUsedCents: 0 });
  });
  it('$5 credit: "Lock in · $9", no strike, "$14 ticket, $5 credit applied"; the Pay sheet asks $9', async () => {
    const ctx = await world();
    await give(ctx, 'Casey', 500);
    const { html, text } = await seen(ctx, 'Casey');
    expect(text).toContain('Lock in · $9');
    expect(html).not.toContain('data-tc-was');
    expect(html).not.toMatch(/<s[ >]/);
    expect(text).toContain('$14 ticket, $5 credit applied');
    expect(html.match(/data-tc-credit-line/g)).toHaveLength(1);
    expect(text).not.toContain('Save $2'); // one line, never two
    // The Pay sheet opens with the server's answer: exactly the button's amount.
    const r = await lock(ctx, 'Casey', 1400);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 900, creditUsedCents: 500 });
    // After the tap the card still says $9 (the credit is now on the ticket), and the same line.
    const after = await seen(ctx, 'Casey');
    expect(after.text).toContain('Lock in · $9');
    expect(after.text).toContain('$14 ticket, $5 credit applied');
  });
  it('credit covers it all: "Lock in · Free", "$14 ticket, $14 credit applied"; Lock in locks in with no Pay sheet', async () => {
    const ctx = await world();
    await give(ctx, 'Devon', 2000);
    const { html, text } = await seen(ctx, 'Devon');
    expect(text).toContain('Lock in · Free');
    expect(html).not.toContain('data-tc-was');
    expect(text).toContain('$14 ticket, $14 credit applied');
    const r = await lock(ctx, 'Devon', 1400);
    expect(r.data).toMatchObject({ result: 'locked', dueCents: 0, creditUsedCents: 1400 });
    expect((await seen(ctx, 'Devon')).text).not.toContain('credit applied'); // locked in: no button, no line
  });
});

describe('the ticket card and the Pay sheet, regular price (after the early deadline)', () => {
  it('no credit: "Lock in · $16", no strike, no credit line', async () => {
    const ctx = await world();
    ctx.app.now = AFTER_EARLY_MS;
    const { html, text } = await seen(ctx, 'Blair');
    expect(text).toContain('Lock in · $16');
    expect(html).not.toContain('data-tc-was');
    expect(text).not.toContain('credit applied');
  });
  it('$5 credit: "Lock in · $11", "$16 ticket, $5 credit applied"; the Pay sheet asks $11', async () => {
    const ctx = await world();
    await give(ctx, 'Emery', 500);
    ctx.app.now = AFTER_EARLY_MS;
    const { text } = await seen(ctx, 'Emery');
    expect(text).toContain('Lock in · $11');
    expect(text).toContain('$16 ticket, $5 credit applied');
    const r = await lock(ctx, 'Emery', 1600);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 1100, creditUsedCents: 500 });
  });
  it('$16 credit: "Lock in · Free", "$16 ticket, $16 credit applied"', async () => {
    const ctx = await world();
    await give(ctx, 'Emery', 1600);
    ctx.app.now = AFTER_EARLY_MS;
    const { text } = await seen(ctx, 'Emery');
    expect(text).toContain('Lock in · Free');
    expect(text).toContain('$16 ticket, $16 credit applied');
    expect((await lock(ctx, 'Emery', 1600)).data).toMatchObject({ result: 'locked', dueCents: 0 });
  });
});
