// Zip 116 (🎾116.venue money): tournament money in the monthly total, "Paid to the venue".
//  - Alex: the venue bills once a month; The Cold Open (Tue Dec 1) is charged on Jan 1 with all of December's games. A court charge on a day of the
//    month bills the games BEFORE it (the 1st bills the month before); a charge on the month's last day bills its own month (as always).
//    Before, a charge day billed itself too, so with the day moved to the 1st (live, Nov 30) the Dec 1 card held The Cold Open alone ($120).
//  - Money > Totals: a tournament's courts are part of the venue line, its tickets sit under Players paid, its prizes below; the total is the
//    same number as before.
//  - "Paid to the venue" when every charge of the month is marked paid on the venue cards.
// Exact dollars throughout. Fake data only.
import { describe, expect, it } from 'vitest';
import type { MonthlyMoney, MonthTournament } from '../shared/api';
import { courtCentsOf } from '../shared/tournament';
import { perCourtDollars, projectedCard, soFarCard, ticketsSubOf } from '../shared/totalsRefresh';
import { addDays, billsThrough, dueAlerts, type VenueGame, type VenueInput } from '../shared/venueAlert';
import { venueMonthPaid } from '../shared/venueMonthPaid';
import { zonedTimeToUtc } from '../shared/time';
import { PIN } from './harness';
import { adminTour, awards, draftAndPublish, START_MS, world, type World } from './zip58-world';

const TZ = 'America/Detroit';
const et = (y: number, m: number, d: number, h = 12, min = 0) => zonedTimeToUtc(y, m, d, h, min, TZ);

// ---------------------------------------------------------------- the live situation, on fake numbers ----------------------------------------------------------------

/** Live (read Wed Dec 2, read only): the switch on Nov 14, the court day moved from Last day to the 1st on Mon Nov 30 at 8:15 PM, November's
 *  membership and its Nov 30 court card ($384) marked paid; the Nov 30 row is an older row (no "to"). */
const MOVED = 1796087742305; // Tue Dec 1 01:15:42 UTC = Mon Nov 30, 8:15 PM Eastern
const LIVE: Omit<VenueInput, 'games' | 'nowMs'> = {
  days: { membershipDay: 26, courtDay: 1 },
  daysFrom: MOVED,
  history: [{ membershipDay: 26, courtDay: 0, from: 0, until: MOVED }],
  membershipCents: 3000,
  tz: TZ,
  onAtMs: Date.parse('2026-11-14T06:22:51.868Z'),
  paid: new Set(['membership:2026-11', 'court:2026-11']),
  courtPaidThrough: '2026-11-30',
  courtPaidDates: ['2026-11-30'],
  venueName: 'The Northville Pickleball Club',
};
const game = (date: string, h = 19, cents = 4800, extra: Partial<VenueGame> = {}): VenueGame => {
  const [y, m, d] = date.split('-').map(Number);
  return { startsAt: new Date(et(y, m, d, h)).toISOString(), booked: true, canceled: false, costCents: cents, ...extra };
};
const tueThu = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd === 2 || wd === 4) out.push(d);
  }
  return out;
};
const NOV = tueThu('2026-11-01', '2026-11-30'); // 8 games: 3, 5, 10, 12, 17, 19, 24, 26
const DEC = tueThu('2026-12-03', '2026-12-31'); // 9 games: 3, 8, 10, 15, 17, 22, 24, 29, 31 (Dec 1 is The Cold Open)
// The Cold Open: Tue Dec 1, 7:30 to 10 PM, 2 courts: 2 x 2.5 hrs x $24 = $120, priced as Money prices it.
const COLD_OPEN_COURTS = courtCentsOf({ courts: 2, minutes: 150 });
const GAMES: VenueGame[] = [
  ...NOV.map((d) => game(d)),
  game('2026-12-01', 19, 4800, { canceled: true }), // the regular game that night, canceled
  { ...game('2026-12-01', 19), startsAt: new Date(et(2026, 12, 1, 19, 30)).toISOString(), costCents: COLD_OPEN_COURTS, tournament: { name: 'The Cold Open', courts: 2 } },
  ...DEC.map((d) => game(d)),
];
const at = (y: number, m: number, d: number, h = 12) => et(y, m, d, h);

describe('Zip 116: the Home alert after a tournament (shared/venueAlert.ts)', () => {
  it('the court charge: 2 courts x 2.5 hrs = $120; November had 8 games x $48 = $384 (the live Nov 30 card)', () => {
    expect(COLD_OPEN_COURTS).toBe(12000);
    expect(NOV).toHaveLength(8);
    expect(NOV.length * 4800).toBe(38400);
  });

  it('a charge on the 1st bills the month before; every other day bills through its own day (as on main)', () => {
    expect(billsThrough('2027-01-01')).toBe('2026-12-31');
    expect(billsThrough('2026-12-01')).toBe('2026-11-30');
    expect(billsThrough('2026-11-30')).toBe('2026-11-30');
    expect(billsThrough('2027-02-28')).toBe('2027-02-28');
    // Every other day bills through its own day, as on main.
    expect(billsThrough('2028-02-28')).toBe('2028-02-28');
    expect(billsThrough('2026-11-15')).toBe('2026-11-15');
    expect(billsThrough('2026-11-02')).toBe('2026-11-02');
  });

  it('Wed Dec 2, the day after The Cold Open: no Home card (before Zip 116: "The Cold Open (2 courts) = $120" with Mark paid)', () => {
    for (const h of [0, 12, 23]) expect(dueAlerts({ ...LIVE, games: GAMES, nowMs: at(2026, 12, 2, h) })).toEqual([]);
    // Tue Dec 1 itself, before and after the night: nothing either.
    expect(dueAlerts({ ...LIVE, games: GAMES, nowMs: at(2026, 12, 1, 9) })).toEqual([]);
    expect(dueAlerts({ ...LIVE, games: GAMES, nowMs: at(2026, 12, 1, 23) })).toEqual([]);
  });

  it('Fri Jan 1: one card for December, its 9 games and The Cold Open: $432 + $120 = $552 (December membership marked paid)', () => {
    const paid = new Set([...LIVE.paid, 'membership:2026-12']);
    const cards = dueAlerts({ ...LIVE, paid, games: GAMES, nowMs: at(2027, 1, 1, 9) });
    expect(cards).toEqual([
      {
        keys: ['court:2027-01'],
        date: '2027-01-01',
        kinds: ['court'],
        cents: 55200,
        title: 'The Northville Pickleball Club should have charged you $552',
        line: '9 games x $48 + The Cold Open (2 courts) = $552',
        period: { from: '2026-12-01', to: '2026-12-31' },
      },
    ]);
  });

  it('nothing is billed twice: had the $120 Dec 1 card been marked paid before Zip 116 (an older row), Jan 1 bills Dec 2 to 31 only ($432)', () => {
    const paid = new Set([...LIVE.paid, 'membership:2026-12', 'court:2026-12']);
    const cards = dueAlerts({ ...LIVE, paid, courtPaidDates: ['2026-11-30', '2026-12-01'], courtPaidThrough: '2026-12-01', games: GAMES, nowMs: at(2027, 1, 1, 9) });
    expect(cards).toMatchObject([{ keys: ['court:2027-01'], cents: 43200, line: '9 games x $48 = $432', period: { from: '2026-12-02', to: '2026-12-31' } }]);
  });

  it('a month of only regular games is unchanged: "Last day" bills its own month exactly as before', () => {
    const last = { ...LIVE, days: { membershipDay: 26, courtDay: 0 }, daysFrom: 0, history: [], paid: new Set<string>(), courtPaidDates: [], courtPaidThrough: null, membershipCents: 0 };
    const cards = dueAlerts({ ...last, onAtMs: at(2026, 11, 1, 0), games: NOV.map((d) => game(d)), nowMs: at(2026, 11, 30, 9) });
    expect(cards).toMatchObject([{ keys: ['court:2026-11'], cents: 38400, line: '8 games x $48 = $384', period: { from: '2026-11-01', to: '2026-11-30' } }]);
  });

  it('a canceled tournament is never a court charge (the server never sends one): Jan 1 is the 9 games, $432', () => {
    const noTour = GAMES.filter((g) => !g.tournament);
    const paid = new Set([...LIVE.paid, 'membership:2026-12']);
    expect(dueAlerts({ ...LIVE, paid, games: noTour, nowMs: at(2027, 1, 1, 9) })).toMatchObject([{ cents: 43200, line: '9 games x $48 = $432' }]);
  });
});

describe('Zip 116: only a charge on the 1st changed; every other day bills as on main (Alex, Dec 2)', () => {
  const base = { membershipCents: 0, tz: TZ, venueName: null, history: [], daysFrom: 0 };
  const d1 = { membershipDay: 26, courtDay: 1 };
  const d15 = { membershipDay: 26, courtDay: 15 };
  it('day 1 (new rule): the Jan 1 card bills Dec 1 to 31: a game on Dec 1 ($48), Dec 15 ($48) and Dec 31 ($48) = $144; the Jan 1 game waits for Feb 1', () => {
    const games = ['2026-11-30', '2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01'].map((d) => game(d));
    const cards = dueAlerts({ ...base, days: d1, onAtMs: at(2026, 12, 1, 0), paid: new Set(['court:2026-12']), courtPaidDates: ['2026-12-01'], courtPaidTo: new Map([['2026-12-01', '2026-11-30']]), games, nowMs: at(2027, 1, 1, 21) });
    expect(cards).toEqual([{ keys: ['court:2027-01'], date: '2027-01-01', kinds: ['court'], cents: 14400, title: 'Northville Pickleball Club should have charged you $144', line: '3 games x $48 = $144', period: { from: '2026-12-01', to: '2026-12-31' } }]);
    const feb = dueAlerts({ ...base, days: d1, onAtMs: at(2026, 12, 1, 0), paid: new Set(['court:2026-12', 'court:2027-01']), courtPaidDates: ['2026-12-01', '2027-01-01'], courtPaidTo: new Map([['2026-12-01', '2026-11-30'], ['2027-01-01', '2026-12-31']]), games, nowMs: at(2027, 2, 1, 9) });
    expect(feb).toMatchObject([{ keys: ['court:2027-02'], cents: 4800, line: '1 game x $48 = $48', period: { from: '2027-01-01', to: '2027-01-31' } }]);
  });
  it('day 15 (as on main): the Nov 15 card bills Oct 16 to Nov 15, its own day included: Oct 16, Nov 12 and Nov 15 = $144; Oct 15 was on the Oct 15 card', () => {
    const games = ['2026-10-15', '2026-10-16', '2026-11-12', '2026-11-15', '2026-11-16'].map((d) => game(d));
    const oct = dueAlerts({ ...base, days: d15, onAtMs: at(2026, 10, 1, 0), paid: new Set<string>(), courtPaidDates: [], games, nowMs: at(2026, 10, 15, 21) });
    expect(oct).toMatchObject([{ keys: ['court:2026-10'], cents: 4800, line: '1 game x $48 = $48', period: { from: '2026-09-16', to: '2026-10-15' } }]);
    const nov = dueAlerts({ ...base, days: d15, onAtMs: at(2026, 10, 1, 0), paid: new Set(['court:2026-10']), courtPaidDates: ['2026-10-15'], courtPaidTo: new Map([['2026-10-15', '2026-10-15']]), games, nowMs: at(2026, 11, 15, 21) });
    expect(nov).toEqual([{ keys: ['court:2026-11'], date: '2026-11-15', kinds: ['court'], cents: 14400, title: 'Northville Pickleball Club should have charged you $144', line: '3 games x $48 = $144', period: { from: '2026-10-16', to: '2026-11-15' } }]);
    // The same card with an older row (no "to"), as main writes it: the same $144.
    expect(dueAlerts({ ...base, days: d15, onAtMs: at(2026, 10, 1, 0), paid: new Set(['court:2026-10']), courtPaidDates: ['2026-10-15'], games, nowMs: at(2026, 11, 15, 21) })).toMatchObject([{ cents: 14400 }]);
  });
  it('day 28 in a non-leap February and Last day (as on main): each bills its own day', () => {
    const games = ['2027-01-29', '2027-02-27', '2027-02-28'].map((d) => game(d));
    const d28 = dueAlerts({ ...base, days: { membershipDay: 26, courtDay: 28 }, onAtMs: at(2027, 1, 1, 0), paid: new Set(['court:2027-01']), courtPaidDates: ['2027-01-28'], games, nowMs: at(2027, 2, 28, 21) });
    expect(d28).toMatchObject([{ keys: ['court:2027-02'], cents: 14400, period: { from: '2027-01-29', to: '2027-02-28' } }]);
    const last = dueAlerts({ ...base, days: { membershipDay: 26, courtDay: 0 }, onAtMs: at(2027, 1, 1, 0), paid: new Set(['court:2027-01']), courtPaidDates: ['2027-01-31'], games, nowMs: at(2027, 2, 28, 21) });
    expect(last).toMatchObject([{ cents: 9600, line: '2 games x $48 = $96', period: { from: '2027-02-01', to: '2027-02-28' } }]);
  });
  it('a move from the 15th to the 1st: Nov 15 paid ($96), then Dec 1 bills Nov 16 to 30 ($96), Jan 1 bills December ($48)', () => {
    const MOVE = at(2026, 11, 20, 9);
    const moved = { ...base, days: d1, daysFrom: MOVE, history: [{ ...d15, from: 0, until: MOVE }], onAtMs: at(2026, 10, 1, 0) };
    const games = ['2026-11-12', '2026-11-15', '2026-11-17', '2026-11-26', '2026-12-01'].map((d) => game(d));
    const dec = dueAlerts({ ...moved, paid: new Set(['court:2026-10', 'court:2026-11']), courtPaidDates: ['2026-10-15', '2026-11-15'], courtPaidTo: new Map([['2026-10-15', '2026-10-15'], ['2026-11-15', '2026-11-15']]), games, nowMs: at(2026, 12, 1, 9) });
    expect(dec).toMatchObject([{ keys: ['court:2026-12'], cents: 9600, line: '2 games x $48 = $96', period: { from: '2026-11-16', to: '2026-11-30' } }]);
    const jan = dueAlerts({ ...moved, paid: new Set(['court:2026-10', 'court:2026-11', 'court:2026-12']), courtPaidDates: ['2026-10-15', '2026-11-15', '2026-12-01'], courtPaidTo: new Map([['2026-10-15', '2026-10-15'], ['2026-11-15', '2026-11-15'], ['2026-12-01', '2026-11-30']]), games, nowMs: at(2027, 1, 1, 9) });
    expect(jan).toMatchObject([{ keys: ['court:2027-01'], cents: 4800, line: '1 game x $48 = $48', period: { from: '2026-12-01', to: '2026-12-31' } }]);
  });
  it('a card on the 1st left unpaid while a later card was marked paid before Zip 116 (older row): it keeps its own day, nothing lost', () => {
    const games = ['2026-11-12', '2026-12-01', '2026-12-10'].map((d) => game(d));
    // Jan 1 paid with an older row: it billed Dec 2 to Jan 1 under main's rule, so the unpaid Dec 1 card must still hold Dec 1.
    const cards = dueAlerts({ ...base, days: d1, onAtMs: at(2026, 11, 1, 0), paid: new Set(['court:2026-11', 'court:2027-01']), courtPaidDates: ['2026-11-01', '2027-01-01'], games, nowMs: at(2027, 1, 5, 9) });
    expect(cards).toMatchObject([{ keys: ['court:2026-12'], cents: 9600, line: '2 games x $48 = $96', period: { from: '2026-11-02', to: '2026-12-01' } }]);
  });
  it('every game is on exactly one card through moves between the 1st, the 15th, Last day and the 28th (games on the 1st too), each card paid the day it shows', () => {
    const games: VenueGame[] = [];
    let n = 0;
    for (let d = '2026-10-01'; d <= '2027-06-30'; d = addDays(d, 1)) {
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (wd === 2 || wd === 4 || d.endsWith('-01')) games.push(game(d, 19, 4000 + ++n));
    }
    const moves: [string, number][] = [['2026-11-16', 1], ['2027-01-10', 15], ['2027-02-20', 1], ['2027-03-05', 0], ['2027-04-02', 1], ['2027-05-03', 28]];
    let days = { membershipDay: 26, courtDay: 1 };
    let daysFrom = 0;
    const history: { membershipDay: number; courtDay: number; from: number; until: number }[] = [];
    const paid = new Set<string>();
    const paidDates: string[] = [];
    const paidTo = new Map<string, string>();
    const paidFrom = new Map<string, string>();
    const billed: string[] = [];
    let lastTo = '';
    for (let d = '2026-10-01'; d <= '2027-06-30'; d = addDays(d, 1)) {
      const [y, m, dd] = d.split('-').map(Number);
      const mv = moves.find((x) => x[0] === d);
      if (mv) {
        history.push({ ...days, from: daysFrom, until: et(y, m, dd, 9) });
        days = { ...days, courtDay: mv[1] };
        daysFrom = et(y, m, dd, 9);
      }
      for (const c of dueAlerts({ ...base, days, daysFrom, history, onAtMs: et(2026, 10, 1, 0), paid, courtPaidDates: paidDates, courtPaidTo: paidTo, courtPaidFrom: paidFrom, games, nowMs: et(y, m, dd, 23) })) {
        for (const k of c.keys) paid.add(k);
        paidDates.push(c.date);
        // As markVenuePaid saves it: the card's days.
        paidTo.set(c.date, c.period!.to);
        paidFrom.set(c.date, c.period!.from);
        lastTo = c.period!.to;
        for (const g of games) {
          const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(g.startsAt));
          if (day >= c.period!.from && day <= c.period!.to) billed.push(day);
        }
      }
    }
    const want = games.map((g) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(g.startsAt))).filter((d) => d <= lastTo);
    expect(billed.sort()).toEqual(want.sort());
    expect(new Set(billed).size).toBe(billed.length);
  });
});

describe('Zip 116: "Paid to the venue" (shared/venueAlert.ts venueMonthPaid)', () => {
  const decDays = ['2026-12-01', ...DEC];
  it('November: membership and the Nov 30 card marked paid: paid', () => {
    expect(venueMonthPaid(LIVE, '2026-11', NOV, true)).toBe(true);
  });
  it('November without its membership marked: not paid; October (before the alert existed, nothing marked): not paid', () => {
    expect(venueMonthPaid({ ...LIVE, paid: new Set(['court:2026-11']) }, '2026-11', NOV, true)).toBe(false);
    expect(venueMonthPaid(LIVE, '2026-10', ['2026-10-27', '2026-10-29'], true)).toBe(false);
  });
  it('December: owed until the Jan 1 card and the December membership are marked paid, then paid (The Cold Open night included)', () => {
    expect(venueMonthPaid(LIVE, '2026-12', decDays, true)).toBe(false);
    const memberOnly = { ...LIVE, paid: new Set([...LIVE.paid, 'membership:2026-12']) };
    expect(venueMonthPaid(memberOnly, '2026-12', decDays, true)).toBe(false);
    // Mark paid on Jan 1 keeps the card's days on its row (server/venueAlert.ts markVenuePaid): to Dec 31.
    const both = {
      ...LIVE,
      paid: new Set([...LIVE.paid, 'membership:2026-12', 'court:2027-01']),
      courtPaidDates: ['2026-11-30', '2027-01-01'],
      courtPaidThrough: '2027-01-01',
      courtPaidTo: new Map([['2027-01-01', '2026-12-31']]),
    };
    expect(venueMonthPaid(both, '2026-12', decDays, true)).toBe(true);
    // A game day the paid charges never covered keeps it owed (a game on Jan 1 is billed on Feb 1).
    expect(venueMonthPaid(both, '2027-01', ['2027-01-01'], false)).toBe(false);
  });
  it('a month with nothing to pay is never "paid"', () => {
    expect(venueMonthPaid(LIVE, '2026-11', [], false)).toBe(false);
  });
});

// ---------------------------------------------------------------- Money > Totals, the Cold Open shape ----------------------------------------------------------------

type Rework = NonNullable<MonthlyMoney['rework']>;
/** The Cold Open's shape: 10 players (the organizer free), 9 paid x $18 = $162, 2 courts x 2.5 hrs = $120, prizes $14 x 2 = $28. */
const COLD: MonthTournament = { id: 't1', name: 'The Cold Open', date: '2026-12-01', ticketsCents: 16200, paid: 9, courtCents: 12000, courts: 2, minutes: 150, prizeCents: 2800, resultCents: 16200 - 12000 - 2800, ticketCents: 1800 };
/** December: membership $30, 6 regular games at $48, 3 players paying $14 on each ($252). */
function decMonth(extra: Partial<Rework> = {}): Rework {
  return {
    courtSessions: 6,
    courtCostCents: 28800,
    membershipCents: 3000,
    owedToVenueCents: 31800,
    collectedCents: 25200,
    yourCostCents: 6600,
    yourCostCourtCents: 3600,
    yourCostMembershipCents: 3000,
    projected: { courtCount: 6, addedCourts: 0, courtCostCents: 28800, membershipCents: 3000, totalCents: 31800, playersPayCents: 25200, yourCostCents: 6600, yourCostCourtCents: 3600, yourCostMembershipCents: 3000 },
    tournaments: [COLD],
    ...extra,
  };
}

describe('Zip 116: the month on Money > Totals (shared/totalsRefresh.ts)', () => {
  it('Zip 149: the venue line counts the courts like games and no longer holds the membership: $288 + $120 = $408 owed; players paid $252 + ($162 tickets - $28 prizes) = $386 in one number', () => {
    const c = soFarCard(decMonth());
    expect(c.venueCents).toBe(28800 + 12000);
    expect(c.playersAllCents).toBe(25200 + 16200 - 2800);
    expect(c.venuePaid).toBe(false);
    expect(c.playersCents).toBe(25200);
    expect(c.tournaments).toEqual([{ id: 't1', name: 'The Cold Open', resultCents: 1400, detail: { ticketsCents: 16200, ticketsSub: '9 x $18', courtCents: 12000, courtsSub: '2 courts · 2.5 hrs', prizeCents: 2800 } }]);
  });
  it('The Cold Open numbers do not change: the month is $52 ($66 for the games less the tournament\'s +$14), $11/court for the games', () => {
    const c = soFarCard(decMonth());
    // Owed $408 + membership $30 - players paid (one number, $386) = $52, the same as Zip 76's $66 - $14.
    expect(c.venueCents + c.membershipCents - c.playersAllCents).toBe(5200);
    expect(c.netCents).toBe(5200);
    expect(c.regularNetCents).toBe(6600);
    expect(perCourtDollars(c.regularNetCents, c.games)).toBe(11);
    expect(projectedCard(decMonth()).netCents).toBe(5200);
  });
  it('"Paid to the venue" once the server says every charge of the month is marked paid; the amounts stay', () => {
    const c = soFarCard(decMonth({ venuePaid: true }));
    expect(c.venuePaid).toBe(true);
    expect(c.venueCents).toBe(40800);
    expect(c.netCents).toBe(5200);
    expect(projectedCard(decMonth({ venuePaid: true })).venuePaid).toBe(true);
  });
  it('a month with only regular games: the venue line is the court costs (Zip 149: the membership has its own row)', () => {
    const c = soFarCard(decMonth({ tournaments: undefined }));
    expect(c.venueCents).toBe(c.owedCents - c.membershipCents);
    expect(c.venueCents).toBe(28800);
    expect(c.playersAllCents).toBe(c.playersCents);
    expect(c.netCents).toBe(6600);
  });
  it('tickets read "9 x $18" when every paid ticket paid the price, else "9 paid" (an early price)', () => {
    expect(ticketsSubOf({ paid: 9, ticketsCents: 16200, ticketCents: 1800 })).toBe('9 x $18');
    expect(ticketsSubOf({ paid: 9, ticketsCents: 15800, ticketCents: 1800 })).toBe('9 paid');
    expect(ticketsSubOf({ paid: 0, ticketsCents: 0, ticketCents: 1800 })).toBe('0 paid');
    expect(ticketsSubOf({ paid: 9, ticketsCents: 16200 })).toBe('9 paid');
  });
});

// ---------------------------------------------------------------- on the real server ----------------------------------------------------------------

const raw = (ctx: World) => ctx.app.db.raw;
const fix = (ctx: World, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, body);
const dashboard = async (ctx: World) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
const money = async (ctx: World, m: string) => (await ctx.organizer.call('GET', `/api/admin/money?month=${m}`)).data as MonthlyMoney;
async function jump(ctx: World, ms: number) {
  ctx.app.now = ms;
  expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: PIN })).status).toBe(200);
  await dashboard(ctx);
}
async function playAll(ctx: World) {
  for (let guard = 0; guard < 40; guard++) {
    const d = (await adminTour(ctx)).day;
    const open = d.games.filter((g: any) => !g.winner && !g.skipped && g.a && g.b);
    if (!open.length) return;
    const round = Math.min(...open.map((g: any) => g.round));
    for (const g of open.filter((x: any) => x.round === round)) expect((await fix(ctx, { action: 'result', num: g.num, a: 11, b: 11 - 2 - (g.a.seat % 5) })).status).toBe(200);
  }
  throw new Error('the night never ended');
}
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
/** Books every regular game on these Eastern dates straight in the database. */
function book(ctx: World, from: string, to: string): string[] {
  const rows = raw(ctx).prepare('SELECT id, starts_at FROM sessions').all() as { id: string; starts_at: string }[];
  const out: string[] = [];
  for (const r of rows) {
    const d = dayOf(r.starts_at);
    if (d >= from && d <= to) {
      raw(ctx).prepare("UPDATE sessions SET booking_status = 'booked' WHERE id = ?").run(r.id);
      out.push(d);
    }
  }
  return out.sort();
}

/** The world's Cold Open (Thu Nov 12, 10 players, $16, 2 courts, 7:30 to 10 PM), played and ended. */
async function endedWorld(courtDay: number) {
  const ctx = await world(10);
  expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
  expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
  expect((await ctx.organizer.call('PUT', '/api/admin/group', { venueDays: { membershipDay: 26, courtDay } })).status).toBe(200);
  await draftAndPublish(ctx);
  ctx.app.now = START_MS + 60_000;
  await playAll(ctx);
  const end = (await adminTour(ctx)).end;
  expect((await awards(ctx, { action: 'end', seen: end.seen })).status).toBe(200);
  return ctx;
}
const markPaid = async (ctx: World, card: { keys: string[]; cents: number }) => expect((await ctx.organizer.call('POST', '/api/admin/venue-alert/paid', { keys: card.keys, cents: card.cents })).status).toBe(200);
const gamesLine = (n: number, total: number) => `${n} ${n === 1 ? 'game' : 'games'} x $48 + The Cold Open (2 courts) = $${total / 100}`;

describe('Zip 116 on the real server', () => {
  it('courts charged on the 1st, the night on Tue Dec 1: no card after it; Jan 1 bills December with the night; Mark paid keeps its days; "Paid to the venue"', async () => {
    const ctx = await endedWorld(1);
    // The night as the real one: Tue Dec 1 (the rows the alert and Money read).
    raw(ctx).prepare('UPDATE tournaments SET final_date = ?, offered_dates = ? WHERE id = ?').run('2026-12-01', JSON.stringify(['2026-12-01']), ctx.tid);
    await jump(ctx, et(2026, 11, 26, 12));
    const mem = (await dashboard(ctx)).venueAlerts;
    expect(mem).toMatchObject([{ keys: ['membership:2026-11'], cents: 3000 }]);
    await markPaid(ctx, mem[0]);
    // (1) Dec 1 after the night and Dec 2: no venue card (main showed "The Cold Open (2 courts) = $120" here).
    await jump(ctx, et(2026, 12, 1, 23));
    expect((await dashboard(ctx)).venueAlerts).toEqual([]);
    await jump(ctx, et(2026, 12, 2, 12));
    expect((await dashboard(ctx)).venueAlerts).toEqual([]);
    const booked = book(ctx, '2026-12-02', '2026-12-31');
    expect(booked.length).toBeGreaterThan(0);
    let dec = (await money(ctx, '2026-12')).rework!;
    expect(dec.tournaments).toMatchObject([{ name: 'The Cold Open', ticketsCents: 16000, paid: 10, courtCents: 12000, ticketCents: 1600 }]);
    expect(soFarCard(dec).venueCents).toBe(12000); // Zip 149: no membership in the venue line
    await jump(ctx, et(2026, 12, 26, 12));
    await markPaid(ctx, (await dashboard(ctx)).venueAlerts[0]);
    expect((await money(ctx, '2026-12')).rework!.venuePaid).toBeUndefined();
    // (2) Jan 1: December's games and The Cold Open on one card.
    await jump(ctx, et(2027, 1, 1, 9));
    const total = booked.length * 4800 + 12000;
    const cards = (await dashboard(ctx)).venueAlerts;
    expect(cards).toMatchObject([{ keys: ['court:2027-01'], date: '2027-01-01', cents: total, line: gamesLine(booked.length, total) }]);
    await markPaid(ctx, cards[0]);
    const row = raw(ctx).prepare("SELECT detail FROM task_log WHERE task = 'venue_paid:court:2027-01'").get() as { detail: string };
    expect(JSON.parse(row.detail)).toEqual({ cents: total, date: '2027-01-01', from: '2026-12-01', to: '2026-12-31' });
    // (3) "Paid to the venue" for December; the total is the same number either way.
    dec = (await money(ctx, '2026-12')).rework!;
    expect(dec.venuePaid).toBe(true);
    expect(soFarCard(dec).venuePaid).toBe(true);
    expect(soFarCard(dec).netCents).toBe(soFarCard({ ...dec, venuePaid: undefined }).netCents);
    expect((await dashboard(ctx)).venueAlerts).toEqual([]);
    // The venue switch off: nothing says paid.
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: false })).status).toBe(200);
    expect((await money(ctx, '2026-12')).rework!.venuePaid).toBeUndefined();
  });

  it('courts charged on the 12th, the night on Thu Nov 12 (as on main): the Nov 12 card takes the night ($120); Dec 12 bills Nov 13 to Dec 12', async () => {
    const ctx = await endedWorld(12);
    // Main's rule for every day but the 1st: the charge day's own games, the night once it has started.
    expect((await dashboard(ctx)).venueAlerts).toMatchObject([{ keys: ['court:2026-11'], date: '2026-11-12', cents: 12000, line: 'The Cold Open (2 courts) = $120', title: 'Northville Pickleball Club should have charged you $120' }]);
    await markPaid(ctx, { keys: ['court:2026-11'], cents: 12000 });
    const booked = book(ctx, '2026-11-13', '2026-12-12');
    await jump(ctx, et(2026, 11, 26, 12));
    await markPaid(ctx, (await dashboard(ctx)).venueAlerts[0]);
    expect((await money(ctx, '2026-11')).rework!.venuePaid).toBeUndefined();
    await jump(ctx, et(2026, 12, 12, 9));
    const cards = (await dashboard(ctx)).venueAlerts;
    expect(cards).toMatchObject([{ keys: ['court:2026-12'], cents: booked.length * 4800, line: `${booked.length} games x $48 = $${booked.length * 48}` }]);
    await markPaid(ctx, cards[0]);
    const row = raw(ctx).prepare("SELECT detail FROM task_log WHERE task = 'venue_paid:court:2026-12'").get() as { detail: string };
    expect(JSON.parse(row.detail)).toEqual({ cents: booked.length * 4800, date: '2026-12-12', from: '2026-11-13', to: '2026-12-12' });
    expect((await money(ctx, '2026-11')).rework!.venuePaid).toBe(true);
  });

  it('Zip 131: a tournament night counts like a booked game: on its own charge day from 12:00 AM (not only once it starts), on the same card as the games', async () => {
    const ctx = await world(10);
    expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/group', { venueDays: { membershipDay: 26, courtDay: 12 } })).status).toBe(200);
    // Thu Nov 12, 9 AM: the night is at 7:30 PM. A regular game booked that evening is already on the card, and so is the night.
    const booked = book(ctx, '2026-11-12', '2026-11-12');
    await jump(ctx, et(2026, 11, 12, 9));
    const total = booked.length * 4800 + 12000;
    const morning = (await dashboard(ctx)).venueAlerts.filter((a: any) => a.keys.includes('court:2026-11'));
    expect(morning).toMatchObject([{ date: '2026-11-12', cents: total, line: booked.length ? gamesLine(booked.length, total) : 'The Cold Open (2 courts) = $120' }]);
    // After the night: the same one card, the same amount (nothing new shows up when the night ends).
    await jump(ctx, et(2026, 11, 12, 23));
    expect((await dashboard(ctx)).venueAlerts.filter((a: any) => a.keys.includes('court:2026-11'))).toMatchObject([{ cents: total }]);
  });

  it('Zip 131: courts charged on the 1st, the night on Tue Dec 1: no card at any hour of Dec 1 (it waits for Jan 1 with the month)', async () => {
    const ctx = await world(10);
    expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/group', { venueDays: { membershipDay: 26, courtDay: 1 } })).status).toBe(200);
    raw(ctx).prepare('UPDATE tournaments SET final_date = ?, offered_dates = ? WHERE id = ?').run('2026-12-01', JSON.stringify(['2026-12-01']), ctx.tid);
    for (const h of [0, 9, 21, 23]) {
      await jump(ctx, et(2026, 12, 1, h, h === 0 ? 5 : 0));
      expect((await dashboard(ctx)).venueAlerts.filter((a: any) => a.kinds.includes('court') && a.line.includes('Cold Open'))).toEqual([]);
    }
  });

  it('(5) a canceled tournament counts nothing: no tournament on Totals, no court charge on the venue card', async () => {
    const ctx = await world(10);
    expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/group', { venueDays: { membershipDay: 26, courtDay: 12 } })).status).toBe(200);
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/cancel`, {})).status).toBe(200);
    const booked = book(ctx, '2026-11-13', '2026-12-11');
    await jump(ctx, et(2026, 12, 12, 9));
    const cards = (await dashboard(ctx)).venueAlerts.filter((a: any) => a.keys.includes('court:2026-12'));
    expect(cards).toMatchObject([{ cents: booked.length * 4800, line: `${booked.length} ${booked.length === 1 ? 'game' : 'games'} x $48 = $${(booked.length * 48).toString()}` }]);
    expect((await money(ctx, '2026-11')).rework!.tournaments).toBeUndefined();
  });
});
