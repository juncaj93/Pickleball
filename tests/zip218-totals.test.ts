vi.hoisted(() => {
  (globalThis as any).window = { addEventListener() {}, removeEventListener() {}, location: { pathname: '/', search: '', hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
});

// Zip 218 (🎾218.totals): Money > Totals is easy to follow. Fake names and numbers only.
//  - The rows, both cards: Membership, Court costs (regular games), one row per tournament (its net), Players paid / pay (regular games), the total.
//  - The rows always add up: Membership + Court costs - Players paid - each tournament's result = the big number.
//  - Credit added or removed by hand is never a cost: not in So far, Projected, Running total, Month by month, per court or his own Spent.
//  - Average players: finalized regular games only, the headcount saved at Finalize, a whole number.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MonthlyMoney, MonthTournament } from '../shared/api';
import { averagePlayers, expectedTournament, monthRowOf, perGameDollars, projectedCard, runningTotalOf, soFarCard, type TotalsCard, tournamentWord } from '../shared/totalsRefresh';
import { firstSession, HOUR, PIN, playerPhone, setupGroup, TestApp } from './harness';
// The screen is TSX and is type-checked in the app project; this test only renders it.
// @ts-ignore
import { TotalsCardView } from '../src/pages/admin/TotalsRefresh';

type Rework = NonNullable<MonthlyMoney['rework']>;
const ended = (id: string, name: string, tickets: number, prizes: number): MonthTournament => ({ id, name, date: '2026-12-01', ticketsCents: tickets, paid: 9, courtCents: 12000, courts: 2, minutes: 150, prizeCents: prizes, resultCents: tickets - 12000 - prizes, ticketCents: 1800 });
const MADE = ended('made', 'The Cold Open', 16200, 2800); // +$14
const LOST = ended('lost', 'New Year Smash', 12600, 2800); // -$22
/** Alex's picture: membership $30, 8 games $432, players paid $401, The Cold Open made $14: $47. */
const month = (extra: Partial<Rework> = {}): Rework => ({
  courtSessions: 8,
  courtCostCents: 43200,
  membershipCents: 3000,
  owedToVenueCents: 46200,
  collectedCents: 40100,
  yourCostCents: 6100,
  yourCostCourtCents: 3100,
  yourCostMembershipCents: 3000,
  projected: { courtCount: 8, addedCourts: 0, courtCostCents: 43200, membershipCents: 3000, totalCents: 46200, playersPayCents: 40100, yourCostCents: 6100, yourCostCourtCents: 3100, yourCostMembershipCents: 3000 },
  tournaments: [MADE],
  avgPlayers: 6,
  ...extra,
});
const OPEN = { id: 'open', name: 'Winter Classic', status: 'tickets', finalDate: '2026-12-20', offeredDates: ['2026-12-20'], courts: 2, minutes: 150, money: { youCents: 1400, ticketsCents: 16200, courtCents: 12000 } };

/** Both cards drawn as the screen draws them; their rows as words (['Membership $30', ...]), each ending with the total row. */
function draw(t: Rework, tournament: typeof OPEN | null = null) {
  const one = (kind: string, title: string, paidLabel: string, c: TotalsCard) => renderToStaticMarkup(createElement(TotalsCardView as any, { kind, title, paidLabel, c }));
  const html = one('sf', 'So far', 'Players paid', soFarCard(t)) + one('pj', 'Projected', 'Players pay', projectedCard(t, expectedTournament(tournament, '2026-12')));
  const words = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const card = (kind: string) => {
    const body = html.split(`data-card="${kind}"`)[1].split('</section>')[0];
    return [...body.split('data-row=').slice(1).map((r) => words(`<i ${r.split('</dl>')[0].replace(/<div class="tr-ln[^>]*$/, '')}`)), words(body.split('</dl>').at(-1)!)];
  };
  return { html, soFar: card('so-far'), projected: card('projected') };
}
const addsUp = (c: TotalsCard) => expect(c.membershipCents + c.courtCents - c.playersCents - c.tournaments.reduce((a, t) => a + t.resultCents, 0)).toBe(c.netCents);

describe('Zip 218: the rows on the screen', () => {
  it("Alex's picture: the order, the words and $47 on both cards", () => {
    const s = draw(month());
    expect(s.soFar).toEqual(['Membership $30', 'Court costs 8 games · 6 players avg $432', 'The Cold Open −$14', 'Players paid −$401', 'So far $5/court $47']);
    expect(s.projected).toEqual(['Membership $30', 'Court costs ~8 games $432', 'The Cold Open −$14', 'Players pay −$401', 'Projected $5/court $47']);
  });
  it('nothing about the venue, charge days, hand credit or what is paid to whom is left on the cards', () => {
    expect(draw(month()).html).not.toMatch(/charged|venue|by hand|Credit you|paid to/i);
  });
  it('made money: green with a minus; lost money: red with no minus; even: $0 with no color; two tournaments, two rows', () => {
    const s = draw(month({ tournaments: [MADE, LOST] }));
    expect(s.soFar.slice(2, 4)).toEqual(['The Cold Open −$14', 'New Year Smash $22']);
    expect(s.html).toMatch(/<dd class="gr" data-tour-net="1400">−\$14<\/dd>/);
    expect(s.html).toMatch(/<dd class="rd" data-tour-net="-2200">\$22<\/dd>/);
    expect(draw(month({ tournaments: [ended('e', 'Even', 14800, 2800)] })).html).toMatch(/<dd data-tour-net="0">\$0<\/dd>/);
  });
  it('a tournament row is a closed button, with no caret', () => {
    const { html } = draw(month());
    expect(html).toMatch(/<button type="button" class="tr-tour" aria-expanded="false">The Cold Open<\/button>/);
    expect(html).not.toMatch(/<svg|data-tour-detail/);
  });
  it('an open tournament is on Projected only', () => {
    const s = draw(month({ tournaments: undefined }), OPEN);
    expect(s.soFar.join()).not.toContain('Winter Classic');
    expect(s.projected[2]).toBe('Winter Classic −$14');
  });
  it('no tournament: three rows; no finalized game yet: just the games', () => {
    expect(draw(month({ tournaments: undefined, avgPlayers: undefined })).soFar).toEqual(['Membership $30', 'Court costs 8 games $432', 'Players paid −$401', 'So far $8/court $61']);
  });
  it('an answer from before this zip (hand credit and venue marks in it) draws the same cards', () => {
    expect(draw({ ...month(), handCreditCents: 1400, venuePaid: true } as Rework).html).toBe(draw(month()).html);
  });
});

describe('Zip 218: the math adds up on every card', () => {
  it('made, lost, open, several and none; with 70% of the coming games on Projected', () => {
    const up = { games: 5, courtCostCents: 24000, playersPayCents: 21000 };
    for (const tournaments of [undefined, [MADE], [LOST], [MADE, LOST]])
      for (const upcoming of [undefined, up]) {
        const t = month({ tournaments });
        t.projected.upcoming = upcoming;
        addsUp(soFarCard(t));
        addsUp(projectedCard(t));
        addsUp(projectedCard(t, expectedTournament(OPEN, '2026-12')));
      }
    expect(soFarCard(month({ tournaments: [LOST] })).netCents).toBe(6100 + 2200);
  });
  it('tickets - courts - prizes = the last row, in the words of its kind', () => {
    for (const [x, word] of [
      [soFarCard(month()).tournaments[0], 'You made'],
      [soFarCard(month({ tournaments: [LOST] })).tournaments[0], 'You lost'],
      [expectedTournament(OPEN, '2026-12')!, 'You’d make'],
      [expectedTournament({ ...OPEN, money: { ...OPEN.money, youCents: -600 } }, '2026-12')!, 'You’d lose'],
    ] as const) {
      expect(x.detail.ticketsCents - x.detail.courtCents - x.detail.prizeCents).toBe(x.resultCents);
      expect(tournamentWord(x)).toBe(word);
    }
    expect(expectedTournament(OPEN, '2026-12')!.detail).toEqual({ ticketsCents: 16200, ticketsSub: 'if it fills', courtCents: 12000, courtsSub: '2 courts · 2.5 hrs', prizeCents: 2800 });
  });
  it('per court keeps its rule: a tournament counts as 1 game', () => {
    expect(perGameDollars(soFarCard(month()))).toBe(5); // $47 over 9
  });
});

describe('Zip 218: average players', () => {
  const g = (state: MonthlyMoney['sessions'][number]['state'], playedCount: number | null) => ({ state, playedCount });
  it('none finalized: nothing; one: itself; several: a whole number', () => {
    expect(averagePlayers([])).toBeUndefined();
    expect(averagePlayers([g('upcoming', null), g('not_finalized', null), g('not_played', null)])).toBeUndefined();
    expect(averagePlayers([g('played', 7)])).toBe(7);
    expect(averagePlayers([g('played', 5), g('played', 6), g('played', 8)])).toBe(6); // 6.33
    expect(averagePlayers([g('played', 5), g('played', 6)])).toBe(6); // 5.5 up
  });
  it('a canceled game never counts, even with a headcount saved on it (a late cancel the venue charged for)', () => {
    expect(averagePlayers([g('played', 8), g('canceled', 2)])).toBe(8);
    expect(averagePlayers([g('canceled', 5)])).toBeUndefined();
  });
});

describe('Zip 218 on the real server', () => {
  async function world() {
    const w = await setupGroup(new TestApp());
    await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    for (const s of ['money-rework', 'adjust-credit-switch', 'spent-totals-switch']) expect((await w.organizer.call('PUT', `/api/admin/${s}`, { on: true })).status).toBe(200);
    return w;
  }
  type W = Awaited<ReturnType<typeof world>>;
  const login = (w: W) => w.organizer.call('POST', '/api/admin/login', { pin: PIN });
  const money = async (w: W, m: string) => (await w.organizer.call('GET', `/api/admin/money?month=${m}`)).data as MonthlyMoney;
  const spent = async (w: W) => (await w.organizer.call('GET', `/api/admin/players/${w.byName.Alex}/summary`)).data;
  const adjust = async (w: W, name: string, direction: 'add' | 'remove', cents: number, seen: number) => {
    const r = await w.organizer.call('POST', `/api/admin/players/${w.byName[name]}/credit-adjust`, { direction, cents, reason: 'Test', seen });
    expect(r.status, r.text).toBe(200);
  };

  it('hand credit, added and taken away: every total reads the same as before it; the credit itself is untouched', async () => {
    const w = await world();
    const m = (await firstSession(w)).startsAt.slice(0, 7);
    expect(new Date(w.app.now).toISOString().slice(0, 7)).toBe(m); // the credit below is added in this very month
    const before = await money(w, m);
    const spentBefore = await spent(w);
    const all = (x: MonthlyMoney) => [soFarCard(x.rework!), projectedCard(x.rework!), runningTotalOf([soFarCard(x.rework!)]), monthRowOf(m, x.rework!), perGameDollars(projectedCard(x.rework!))];
    await adjust(w, 'Blair', 'add', 2000, 0);
    expect(all(await money(w, m))).toEqual(all(before));
    expect(await spent(w)).toEqual(spentBefore);
    await adjust(w, 'Blair', 'remove', 500, 2000);
    expect(all(await money(w, m))).toEqual(all(before));
    expect(await spent(w)).toEqual(spentBefore);
    expect((await money(w, m)).rework).toEqual(before.rework);
    const ledger = (await w.organizer.call('GET', '/api/admin/dashboard')).data.creditLedger as { playerId: string; balanceCents: number }[];
    expect(ledger.find((l) => l.playerId === w.byName.Blair)!.balanceCents).toBe(1500);
  });

  it('the average is the headcount Finalize saved, and a canceled game leaves it alone; credit spent on a game still counts as Players paid', async () => {
    const w = await world();
    const s = await firstSession(w);
    const m = s.startsAt.slice(0, 7);
    expect((await money(w, m)).rework!.avgPlayers).toBeUndefined();
    await adjust(w, 'Blair', 'add', 1400, 0);
    await w.organizer.call('POST', `/api/admin/sessions/${s.id}/booked`, {});
    for (const n of ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']) await (await playerPhone(w, n)).call('POST', `/api/sessions/${s.id}/join`, {});
    w.app.now = Date.parse(s.endsAt) + HOUR;
    await login(w);
    const f = await w.organizer.call('POST', `/api/admin/sessions/${s.id}/finalize`, { everyone: true });
    expect(f.status, f.text).toBe(200);
    const saved = (w.app.db.raw.prepare('SELECT final_played_count AS n FROM sessions WHERE id = ?').get(s.id) as { n: number }).n;
    const t = (await money(w, m)).rework!;
    expect(saved).toBeGreaterThanOrEqual(5);
    expect(t.avgPlayers).toBe(saved);
    // 5 in is $11 each: Blair's hand credit paid it, and it counts the way it always did.
    expect(t.collectedCents).toBe(Math.floor(5600 / saved / 100) * 100);
    // A canceled game with a headcount on it (a late cancel the venue charged for) is in the games, never in the average.
    const other = w.app.db.raw.prepare("SELECT id FROM sessions WHERE id <> ? AND substr(starts_at, 1, 7) = ? LIMIT 1").get(s.id, m) as { id: string };
    w.app.db.raw.prepare("UPDATE sessions SET status = 'canceled', canceled_by = 'fee_kept', final_price_cents = 1400, final_played_count = 1 WHERE id = ?").run(other.id);
    expect((await money(w, m)).rework!.avgPlayers).toBe(saved);
  });
});
