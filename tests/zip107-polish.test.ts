import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardButtons, moneyAllPaid, moneyButtonWords, moneySheet } from '../shared/tournamentCard';
import { laterWeekLine, weekStart, weekTier } from '../shared/time';
import type { AdminTournamentView } from '../shared/tournament';

// Zip 107 (🎾107.polish):
//   1. a thin line between two weeks inside LATER on the player's Home (picture 1, option A), never in THIS WEEK or NEXT WEEK, never at the ends;
//   2. the organizer's Money button says "+$42 · all paid" once everyone expected has paid, and the Money sheet shows one block then.

const tz = 'America/Detroit';
// Sun Nov 29, 2026, 6 PM Eastern. This week ends tonight; next week is Mon Nov 30 to Sun Dec 6; LATER starts Mon Dec 7.
const NOW = Date.parse('2026-11-29T23:00:00.000Z');
const at = (day: string, hour = 20) => new Date(Date.parse(`${day}T00:00:00.000Z`) + (hour + 5) * 3_600_000).toISOString();

describe('zip 107: week lines inside LATER (the rule)', () => {
  it('a line only between two LATER rows in different Monday-to-Sunday weeks', () => {
    // Sun Dec 13 and Tue Dec 15 (the picture): different weeks.
    expect(laterWeekLine(at('2026-12-13'), at('2026-12-15'), NOW, tz)).toBe(true);
    // Tue Dec 8 and Sun Dec 13: the same week (Monday weeks), no line.
    expect(laterWeekLine(at('2026-12-08'), at('2026-12-13'), NOW, tz)).toBe(false);
    // Mon Dec 7 7:30 PM (the tournament's slim row) and Tue Dec 8: the same week.
    expect(laterWeekLine(at('2026-12-07', 19), at('2026-12-08'), NOW, tz)).toBe(false);
    // Sun Dec 20 late and Mon Dec 21 early: the week changes at Monday midnight, Eastern.
    expect(laterWeekLine(at('2026-12-20', 23), at('2026-12-21', 0), NOW, tz)).toBe(true);
    // A week with one game between two others: a line on each side of it.
    expect(laterWeekLine(at('2026-12-10'), at('2026-12-17'), NOW, tz)).toBe(true);
    expect(laterWeekLine(at('2026-12-17'), at('2026-12-22'), NOW, tz)).toBe(true);
  });

  it('never in THIS WEEK or NEXT WEEK, never above the first LATER row (NEXT WEEK to LATER is the LATER heading, not a line)', () => {
    expect(weekTier(at('2026-12-03'), NOW, tz)).toBe('next');
    expect(weekTier(at('2026-12-08'), NOW, tz)).toBe('later');
    expect(laterWeekLine(at('2026-12-03'), at('2026-12-08'), NOW, tz)).toBe(false);
    expect(laterWeekLine(at('2026-11-29', 19), at('2026-12-01'), NOW, tz)).toBe(false);
    expect(laterWeekLine(at('2026-12-01'), at('2026-12-03'), NOW, tz)).toBe(false);
    // The first row of the list has nothing above it.
    expect(laterWeekLine(null, at('2026-12-08'), NOW, tz)).toBe(false);
    expect(laterWeekLine(undefined, at('2026-12-08'), NOW, tz)).toBe(false);
  });

  it('follows the rows that show: with My games only the shown rows are compared (lines never double up)', () => {
    const all = ['2026-12-08', '2026-12-10', '2026-12-15', '2026-12-17', '2026-12-22', '2026-12-29'].map((d) => at(d));
    const lines = (rows: string[]) => rows.map((r, i) => (i > 0 && laterWeekLine(rows[i - 1], r, NOW, tz) ? 1 : 0)).reduce<number>((a, b) => a + b, 0);
    // 4 weeks: 3 lines.
    expect(lines(all)).toBe(3);
    // Mine only (Dec 8, Dec 22): 1 line between them, not 3.
    expect(lines([all[0], all[4]])).toBe(1);
    // A lone LATER row: no line at all.
    expect(lines([all[2]])).toBe(0);
    // The weeks are shared/time.ts weekStart (the same as THIS WEEK / NEXT WEEK).
    expect(weekStart(all[0], tz)).toBe(weekStart(all[1], tz));
  });

  it('the player screen draws it as decoration (separator, hidden from screen readers, never tapped), in the site line color', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/PlayerHome.tsx'), 'utf8');
    expect(src).toMatch(/className="week-line" role="separator" aria-hidden="true"/);
    // Both the live list and the saved copy (the screen shown while it loads) draw it. (Zip 162: the tournament row's own line went with the row.)
    expect(src.match(/<WeekLine \/>/g)?.length).toBeGreaterThanOrEqual(3);
    const css = readFileSync(join(process.cwd(), 'src/player-cards.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.schedule > \.week-line \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/height: 1px/);
    expect(rule).toMatch(/margin: 8px 14px/);
    expect(rule).toMatch(/background: var\(--pc-line, var\(--line\)\)/);
    expect(rule).toMatch(/pointer-events: none/);
  });
});

describe('zip 107: Money says "all paid"', () => {
  const spot = (id: string, extra: Partial<NonNullable<AdminTournamentView['tickets']>[number]> = {}) => ({
    playerId: id,
    name: id,
    place: 'spot' as const,
    placeAt: '2026-11-20T00:00:00.000Z',
    priceCents: 1800,
    creditCents: 0,
    paidCents: 1800,
    claimCents: 0,
    claimAt: null,
    out: false,
    organizer: false,
    ...extra,
  });
  const signup = (id: string, dates = ['2026-12-01']) => ({ playerId: id, name: id, pickedLevel: 300, level: 300, reviewed: false, dates, at: '2026-11-20T00:00:00.000Z' });
  const ten = ['Alex', 'P', 'R', 'S', 'C', 'W', 'V', 'Z', 'Q', 'E'];
  /** The Cold Open as the server sends it: $18 tickets, 2 courts, 2.5 hours ($120), 10 expected, Alex free; `paid` hold a paid spot. */
  function view(paid: string[], o: Partial<AdminTournamentView> = {}, listed: string[] = ten): AdminTournamentView {
    const tickets = paid.map((id) => spot(id, id === 'Alex' ? { priceCents: 0, paidCents: 0, organizer: true } : {}));
    const paidNow = tickets.filter((k) => !k.organizer).length;
    return {
      id: 't',
      name: 'The Cold Open',
      format: 'doubles',
      formatLocked: false,
      status: 'tickets',
      visibility: 'all',
      size: 8,
      courts: 2,
      minutes: 150,
      start: 19 * 60 + 30,
      startSet: true,
      ticketCents: 1800,
      championCreditCents: 0,
      secondCreditCents: 0,
      offeredDates: ['2026-12-01'],
      finalDate: '2026-12-01',
      createdAt: '2026-11-20T00:00:00.000Z',
      signups: [...listed.map((x) => signup(x)), signup('Off', ['2026-12-03'])],
      backedOut: [],
      payBy: '2026-12-01T00:00:00.000Z',
      closed: false,
      over: false,
      tickets,
      lockedIn: tickets.length,
      spots: 8,
      expected: 10,
      money: { courtCents: 12000, ticketsCents: 16200, youCents: 4200, style: 'doubles' },
      cost: { courtCents: 12000, ifFillsCents: -4200, nowCents: 12000 - paidNow * 1800, paidNow },
      ...o,
    } as AdminTournamentView;
  }
  const money = (t: AdminTournamentView, now = '2026-11-29T17:00:00.000Z') => cardButtons(t, now, tz).find((b) => b.key === 'money')!;

  it('all paid: 9 tickets paid (Alex free, not counted) = the 9 expected; "+$42 · all paid" in green, the same amount', () => {
    const t = view(ten);
    expect(moneyAllPaid(t)).toBe(true);
    expect(money(t)).toMatchObject({ sub: '+$42 · all paid', subTone: 'green' });
    // The sheet's numbers: Right now equals If all 10 pay, so one block is enough.
    const ms = moneySheet(t)!;
    expect(ms.paidCount).toBe(9);
    expect(ms.paidCents).toBe(ms.ticketsAllCents);
    expect(ms.soFarCents).toBe(ms.buttonCents);
    expect(ms.soFarCents).toBe(4200);
  });

  it('one unpaid: "+$42 if all pay" exactly as before', () => {
    const t = view(ten.filter((x) => x !== 'E'));
    expect(moneyAllPaid(t)).toBe(false);
    expect(money(t)).toMatchObject({ sub: '+$42 if all pay', subTone: 'green' });
  });

  it('an 11th joins and has not paid: back to "+$42 if all pay" on the next refresh (even with 10 still expected)', () => {
    const t = view(ten, {}, [...ten, 'Indy']);
    expect(moneySheet(t)!.paidCount).toBe(9);
    expect(moneyAllPaid(t)).toBe(false);
    expect(money(t).sub).toBe('+$42 if all pay');
    // Once the 11th pays (11 expected now, 10 tickets): all paid again.
    const paid = view([...ten, 'Indy'], { expected: 11, money: { courtCents: 12000, ticketsCents: 18000, youCents: 6000, style: 'americano' } }, [...ten, 'Indy']);
    expect(moneyAllPaid(paid)).toBe(true);
    expect(money(paid).sub).toBe('+$60 · all paid');
  });

  it('the organizer and the standby line are not waited for; a player who cannot make the date is not expected', () => {
    // Alex on the list with no ticket yet: still all paid (the free seat is never one to pay).
    const t = view(ten.filter((x) => x !== 'Alex'), { tickets: [...ten.filter((x) => x !== 'Alex').map((id) => spot(id)), spot('Alex', { priceCents: 0, paidCents: 0, organizer: true, place: 'none' })] });
    expect(moneyAllPaid(t)).toBe(true);
    // A standby player (the line) does not hold it back.
    const line = view(ten, { tickets: [...view(ten).tickets!, spot('Indy', { place: 'line', paidCents: 0 })] }, [...ten, 'Indy']);
    expect(moneyAllPaid(line)).toBe(true);
    // An I paid still waiting for the organizer is not paid yet.
    const claim = view(ten.filter((x) => x !== 'E'), { tickets: [...view(ten.filter((x) => x !== 'E')).tickets!, spot('E', { place: 'none', paidCents: 0, claimCents: 1800 })] });
    expect(moneyAllPaid(claim)).toBe(false);
  });

  it('fewer paid than expected (the Plan expects 12): not all paid, even with everyone on the list paid', () => {
    const t = view(ten, { expected: 12, money: { courtCents: 12000, ticketsCents: 19800, youCents: 7800, style: 'doubles' } });
    expect(moneyAllPaid(t)).toBe(false);
    expect(money(t).sub).toBe('+$78 if all pay');
  });

  it('below 0 keeps its red minus sign; a canceled night or no money line is never "all paid"; game day with prizes set keeps "You keep"', () => {
    const minus = view(ten, { money: { courtCents: 18000, ticketsCents: 16200, youCents: -1800, style: 'doubles' }, cost: { courtCents: 18000, ifFillsCents: 1800, nowCents: 1800, paidNow: 9 } });
    expect(money(minus)).toMatchObject({ sub: '−$18 · all paid', subTone: 'red' });
    expect(moneyAllPaid(view(ten, { status: 'canceled' }))).toBe(false);
    expect(moneyAllPaid(view(ten, { cost: undefined }))).toBe(false);
    const set = view(ten, {
      prizes: { doubles: { first: 1400, second: 0 }, americano: { first: 1400, second: 700 }, saved: true },
      money: { courtCents: 12000, ticketsCents: 16200, youCents: 1400, style: 'doubles' },
      day: { phase: 'published', teams: [1, 2, 3, 4, 5].map((seat) => ({ seat })) } as unknown as AdminTournamentView['day'],
    });
    expect(money(set, '2026-12-01T15:00:00.000Z').sub).toBe('You keep +$14');
    // Game day with prizes not set: the all paid words.
    expect(money(view(ten), '2026-12-01T15:00:00.000Z').sub).toBe('+$42 · all paid');
  });

  it('review fix: the organizer backed out (10 others paid): Right now counts one ticket more than If all pay, so not "all paid"', () => {
    const others = [...ten.filter((x) => x !== 'Alex'), 'Indy'];
    const t = view(others, { tickets: [...others.map((id) => spot(id)), spot('Alex', { priceCents: 0, paidCents: 0, organizer: true, out: true })] }, [...others]);
    expect(moneySheet(t)!.soFarCents).not.toBe(moneySheet(t)!.buttonCents);
    expect(moneyAllPaid(t)).toBe(false);
    expect(money(t).sub).toBe('+$42 if all pay');
  });

  it('the words', () => {
    expect(moneyButtonWords(1400, true)).toBe('+$14 · all paid');
    expect(moneyButtonWords(1400, false)).toBe('+$14 if all pay');
    expect(moneyButtonWords(0, true)).toBe('+$0 · all paid');
  });

  it('the Money sheet: one block "All 10 paid" with the tickets paid, courts, prizes ("Not set" stays) and You keep; both blocks otherwise', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/admin/Tournament.tsx'), 'utf8');
    const body = src.slice(src.indexOf('function MoneyBody'), src.indexOf('/** "2.5 hrs"'));
    const one = body.slice(body.indexOf('if (moneyAllPaid(t))'), body.indexOf('<h3 className="tm86-mhead">Right now</h3>'));
    expect(one).toMatch(/All \{ms\.expected\} paid/);
    expect(one).toMatch(/data-tm86-paid/);
    expect(one).toMatch(/data-tm86-courts-now/);
    expect(one).toMatch(/words="Not set"/);
    expect(one).toMatch(/You keep/);
    expect(one).not.toMatch(/>If all/);
    expect(body).toMatch(/If all \{ms\.expected\} pay/);
    // The card's Money button uses the same words.
    expect(src).toMatch(/sub=\{moneyButtonWords\(m\.youCents, moneyAllPaid\(t\)\)\}/);
  });
});
