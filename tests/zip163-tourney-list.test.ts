vi.hoisted(() => {
  (globalThis as any).window = { addEventListener() {}, removeEventListener() {}, location: { pathname: '/', search: '', hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
});

// Zip 163 (🎾163.tourney-list): (1) the tournament's row in the player's games list (shared/slimTour.ts listTourOf, src/tourRow.ts withTourRow):
// only 14 or more days away, with the slim row's own button; (2) the ticket Pay sheet: "Pay Entry" and "Open Venmo · $13" (the link's amount);
// (3) ONE calendar-day count for the early bird's card line and the Pay sheet line (shared/earlyBird.ts earlyDaysLeft).
// The clock starts Mon Oct 26, 2026, 12 PM Eastern; the tournament is Thu Nov 12, 7:30 PM (17 days away); the ticket is $16, the early price
// $14 until Fri Oct 30, 7:00 PM EDT (the same world as tests/zip162-slim-card.test.ts).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { LIST_AHEAD_MS, listTourOf, slimTourOf } from '../shared/slimTour';
import { paySheetLines } from '../shared/tournamentTickets';
import { earlyDaysLeft, earlyEndsWords, saveLine } from '../shared/earlyBird';
import { venmoPayUrl } from '../shared/money';
import type { PlayerTournamentView } from '../shared/tournament';
import { withTourRow } from '../src/tourRow';
// The sheet is TSX and is type-checked in the app project; this test only renders it.
// @ts-ignore
import { PaySheet } from '../src/PaySheet';

const TZ = 'America/Detroit';
const DATE = '2026-11-12';
const UNTIL = '2026-10-30T23:00:00.000Z';
const START = Date.parse('2026-11-13T00:30:00.000Z'); // Thu Nov 12, 7:30 PM EST
const DAY = 86_400_000;
type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex', venmoUrl: 'https://venmo.com/u/pickleball-test' });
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

describe('1. the list row: the four stages', () => {
  it('14+ days: the list row AND the slim row; 8 to 13 days: the slim row only; within 7 days: neither (the big card)', async () => {
    const ctx = await world();
    const t = await tourOf(ctx, 'Frankie');
    // 17 days away (the world's clock): both, the same button.
    const row = listTourOf(t, ctx.app.now, TZ);
    expect(row).toEqual({ action: 'signup', label: 'Sign up', when: 'Thu, Nov 12 · 7:30 PM', at: new Date(START).toISOString() });
    expect(slimTourOf(t, ctx.app.now, TZ)?.action).toBe('signup');
    // Exactly 14 days before: still the row. A minute later (13 days 23:59): gone, the slim row stays.
    expect(listTourOf(t, START - LIST_AHEAD_MS, TZ)?.action).toBe('signup');
    expect(listTourOf(t, START - LIST_AHEAD_MS + 60_000, TZ)).toBeNull();
    expect(slimTourOf(t, START - LIST_AHEAD_MS + 60_000, TZ)?.action).toBe('signup');
    expect(listTourOf(t, START - 8 * DAY, TZ)).toBeNull();
    expect(slimTourOf(t, START - 8 * DAY, TZ)).not.toBeNull();
    // Within 7 days, the night and after: never the row (the big card), so the two never show together inside 14 days.
    for (const at of [START - 7 * DAY, START - DAY, START + 60_000]) {
      expect(listTourOf(t, at, TZ)).toBeNull();
      expect(slimTourOf(t, at, TZ)).toBeNull();
    }
  });
  it('the label per state follows the slim row: Sign up, Lock in, Who’s in', async () => {
    const ctx = await world();
    expect(listTourOf(await tourOf(ctx, 'Frankie'), ctx.app.now, TZ)?.label).toBe('Sign up');
    expect(listTourOf(await tourOf(ctx, 'Blair'), ctx.app.now, TZ)?.label).toBe('Lock in');
    await give(ctx, 'Devon', 2000);
    expect((await lock(ctx, 'Devon', 1400)).data).toMatchObject({ result: 'locked' });
    const devon = await tourOf(ctx, 'Devon');
    expect(listTourOf(devon, ctx.app.now, TZ)).toMatchObject({ action: 'who', label: 'Who’s in' });
    expect(listTourOf(devon, ctx.app.now, TZ)?.action).toBe(slimTourOf(devon, ctx.app.now, TZ)?.action);
  });
  it('never for a canceled or finished tournament, or with no date', async () => {
    const ctx = await world();
    const t = await tourOf(ctx, 'Blair');
    expect(listTourOf({ ...t, status: 'canceled' } as PlayerTournamentView, ctx.app.now, TZ)).toBeNull();
    expect(listTourOf({ ...t, status: 'ended' } as PlayerTournamentView, ctx.app.now, TZ)).toBeNull();
    expect(listTourOf({ ...t, results: {} as never }, ctx.app.now, TZ)).toBeNull();
    expect(listTourOf({ ...t, finalDate: null }, ctx.app.now, TZ)).toBeNull();
  });
});

describe('1. the list row: its place (Zip 161 rule)', () => {
  const game = (id: string, startsAt: string) => ({ s: { id, startsAt } as never, leaving: false });
  const tour = { at: '2027-01-20T00:30:00.000Z' };
  const order = (list: ReturnType<typeof withTourRow>) => list.map((x) => (x.tour ? 'tour' : (x.s as { id: string }).id));
  const shown = [game('dec21', '2026-12-22T00:30:00.000Z'), game('dec22', '2026-12-23T00:30:00.000Z')];
  const all = [...shown, game('jan5', '2027-01-06T00:30:00.000Z'), game('jan26', '2027-01-27T00:30:00.000Z')];
  it('folded: hidden when its date is after the last showing game', () => {
    expect(order(withTourRow(shown, tour, true))).toEqual(['dec21', 'dec22']);
  });
  it('opened: in date order, or last', () => {
    expect(order(withTourRow(all, tour, false))).toEqual(['dec21', 'dec22', 'jan5', 'tour', 'jan26']);
    expect(order(withTourRow(all.slice(0, 3), tour, false))).toEqual(['dec21', 'dec22', 'jan5', 'tour']);
  });
  it('folded but before the last showing game: it shows in place', () => {
    expect(order(withTourRow(shown, { at: '2026-12-22T12:00:00.000Z' }, true))).toEqual(['dec21', 'tour', 'dec22']);
  });
  it('no row: the list as it was', () => {
    expect(order(withTourRow(all, null, false))).toEqual(['dec21', 'dec22', 'jan5', 'jan26']);
  });
});

/** The ticket Pay sheet's words as the phone draws them. */
function sheetText(cents: number, block: ReturnType<typeof paySheetLines> | null, name = 'The Americano Classic') {
  const noop = () => undefined;
  const pay = venmoPayUrl('https://venmo.com/u/pickleball-test', cents, `${name} ticket - Blair`);
  const html = renderToStaticMarkup(
    createElement(PaySheet, {
      g: { group: { organizerName: 'Alex', venmoUrl: 'https://venmo.com/u/pickleball-test', zelleNumber: null } },
      open: true,
      onClose: noop,
      cents,
      pay,
      onTapPay: noop,
      onPaid: noop,
      busy: false,
      saving: false,
      ticket: block ? { name, ...block } : undefined,
    }),
  );
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return { html, text, url: pay.url! };
}
const linkCents = (url: string) => Math.round(Number(new URL(url).searchParams.get('amount')) * 100);

describe('2. the Pay Entry sheet (mock C)', () => {
  it('no credit, early: "Pay Entry", "$14", the early line, "Open Venmo · $14", the link carries $14', async () => {
    const ctx = await world();
    const r = await lock(ctx, 'Blair', 1400);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 1400 });
    const s = sheetText(r.data.dueCents, paySheetLines((await tourOf(ctx, 'Blair')).tickets!, ctx.app.now, TZ));
    expect(s.text).toContain('Pay Entry');
    expect(s.text).not.toContain('Pay Alex');
    expect(s.text).toContain('Saving $2 with early bird · ends in 4 days');
    expect(s.text).toContain('Open Venmo · $14');
    expect(linkCents(s.url)).toBe(1400);
    expect(s.text).toContain('I paid');
  });
  it('part credit: "Credit −$5" and "Open Venmo · $9" (after credit, the link amount)', async () => {
    const ctx = await world();
    await give(ctx, 'Casey', 500);
    const r = await lock(ctx, 'Casey', 1400);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 900, creditUsedCents: 500 });
    const s = sheetText(r.data.dueCents, paySheetLines((await tourOf(ctx, 'Casey')).tickets!, ctx.app.now, TZ));
    expect(s.text).toContain('Pay Entry');
    expect(s.text).toContain('Credit −$5');
    expect(s.text).toContain('Open Venmo · $9');
    expect(linkCents(s.url)).toBe(900);
  });
  it('after the deadline: "$16", no early line, "Open Venmo · $16"', async () => {
    const ctx = await world();
    ctx.app.now = Date.parse(UNTIL) + 3 * 3600_000;
    const r = await lock(ctx, 'Emery', 1600);
    expect(r.data).toMatchObject({ result: 'due', dueCents: 1600 });
    const s = sheetText(r.data.dueCents, paySheetLines((await tourOf(ctx, 'Emery')).tickets!, ctx.app.now, TZ));
    expect(s.text).toContain('Pay Entry');
    expect(s.text).not.toContain('early bird');
    expect(s.text).toContain('Open Venmo · $16');
    expect(linkCents(s.url)).toBe(1600);
  });
  it('the button amount always equals the link amount', () => {
    for (const cents of [100, 900, 1300, 1800, 2000, 2050]) {
      const s = sheetText(cents, { priceCents: 2000, early: null, creditCents: 0 });
      const btn = /Open Venmo · \$(\d+(?:\.\d\d)?)/.exec(s.text)!;
      expect(Math.round(Number(btn[1]) * 100)).toBe(linkCents(s.url));
    }
  });
  it('a game Pay sheet is unchanged: "Pay Alex $14" and plain "Open Venmo"', () => {
    const s = sheetText(1400, null);
    expect(s.text).toContain('Pay Alex $14');
    expect(s.text).not.toContain('Pay Entry');
    expect(s.text).toMatch(/Open Venmo(?! ·)/);
    expect(s.text).not.toContain('Open Venmo ·');
  });
});

describe('3. one day count for the card and the sheet', () => {
  it('the helper: calendar days to the deadline date, Eastern; midnight ends the day before', () => {
    expect(earlyDaysLeft(Date.parse(UNTIL), Date.parse('2026-10-26T16:00:00Z'), TZ)).toBe(4);
    expect(earlyDaysLeft(Date.parse(UNTIL), Date.parse('2026-10-29T16:00:00Z'), TZ)).toBe(1);
    expect(earlyDaysLeft(Date.parse(UNTIL), Date.parse('2026-10-30T04:01:00Z'), TZ)).toBe(0);
    expect(earlyDaysLeft(Date.parse('2026-10-31T04:00:00.000Z'), Date.parse('2026-10-30T16:00:00Z'), TZ)).toBe(0);
    expect([0, 1, 2, 15].map(earlyEndsWords)).toEqual(['ends today', 'ends tomorrow', 'ends in 2 days', 'ends in 15 days']);
  });
  it('the case that used to differ by one: Mon 8 PM to a Thu 7 PM deadline is 3 days on both', () => {
    const until = Date.parse('2026-10-29T23:00:00.000Z'); // Thu Oct 29, 7 PM EDT
    const now = Date.parse('2026-10-27T00:00:00.000Z'); // Mon Oct 26, 8 PM EDT (71 hours left; the old card said 2)
    expect(saveLine(200, until, now, TZ)?.text).toBe('Save $2 for 3 more days');
    const k = { priceCents: 1400, early: { regularCents: 1600, earlyCents: 1400, until: new Date(until).toISOString() }, mine: null };
    expect(paySheetLines(k, now, TZ).early).toBe('Saving $2 with early bird · ends in 3 days');
  });
  it('every hour of the 20 days before a deadline: the card’s day count equals the sheet’s (while the card counts days)', () => {
    const until = Date.parse(UNTIL);
    const k = { priceCents: 1400, early: { regularCents: 1600, earlyCents: 1400, until: UNTIL }, mine: null };
    for (let now = until - 20 * DAY; now < until; now += 3600_000) {
      const card = saveLine(200, until, now, TZ)!;
      const sheet = paySheetLines(k, now, TZ).early!;
      if (card.gold) {
        expect(until - now).toBeLessThan(DAY); // the last 24 hours count hours, as before
        continue;
      }
      const d = Number(/for (\d+) more day/.exec(card.text)![1]);
      expect(sheet).toBe(`Saving $2 with early bird · ${d === 1 ? 'ends tomorrow' : `ends in ${d} days`}`);
    }
  });
});
