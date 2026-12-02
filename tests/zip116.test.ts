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

  it('a charge on the 1st bills the month before; a charge on the last day bills its own month', () => {
    expect(billsThrough('2027-01-01')).toBe('2026-12-31');
    expect(billsThrough('2026-12-01')).toBe('2026-11-30');
    expect(billsThrough('2026-11-30')).toBe('2026-11-30');
    expect(billsThrough('2027-02-28')).toBe('2027-02-28');
    expect(billsThrough('2028-02-28')).toBe('2028-02-27');
    expect(billsThrough('2026-11-15')).toBe('2026-11-14');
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

describe('Zip 116: review edge cases (shared/venueAlert.ts)', () => {
  const base = { membershipCents: 0, tz: TZ, venueName: null, history: [], daysFrom: 0 };
  it('courts on the 28th: a non-leap February 28 bills through Feb 27 (only the Last day setting bills its own day)', () => {
    const d28 = { membershipDay: 26, courtDay: 28 };
    const games = ['2027-01-28', '2027-02-27', '2027-02-28'].map((d) => game(d));
    const feb = dueAlerts({ ...base, days: d28, onAtMs: at(2027, 1, 1, 0), paid: new Set(['court:2027-01']), courtPaidDates: ['2027-01-28'], courtPaidTo: new Map([['2027-01-28', '2027-01-27']]), games, nowMs: at(2027, 2, 28, 9) });
    expect(feb).toMatchObject([{ keys: ['court:2027-02'], cents: 9600, line: '2 games x $48 = $96', period: { from: '2027-01-28', to: '2027-02-27' } }]);
    // Last day in the same February bills its own day.
    const last = dueAlerts({ ...base, days: { membershipDay: 26, courtDay: 0 }, onAtMs: at(2027, 1, 1, 0), paid: new Set(['court:2027-01']), courtPaidDates: ['2027-01-31'], courtPaidTo: new Map([['2027-01-31', '2027-01-31']]), games, nowMs: at(2027, 2, 28, 9) });
    expect(last).toMatchObject([{ cents: 9600, period: { from: '2027-02-01', to: '2027-02-28' } }]);
  });
  it('cards paid out of order across the change: Nov 15 unpaid, Dec 15 paid before Zip 116 (older row): Nov 15 keeps its own day, nothing lost', () => {
    const d15 = { membershipDay: 26, courtDay: 15 };
    const games = ['2026-10-20', '2026-11-12', '2026-11-15'].map((d) => game(d));
    // The Dec 15 row (no "to") billed Nov 16 to Dec 15 under the old rule; Nov 15's card must still hold Nov 15.
    const cards = dueAlerts({ ...base, days: d15, onAtMs: at(2026, 10, 1, 0), paid: new Set(['court:2026-12', 'court:2026-10']), courtPaidDates: ['2026-10-15', '2026-12-15'], games, nowMs: at(2026, 12, 25, 9) });
    expect(cards).toMatchObject([{ keys: ['court:2026-11'], cents: 14400, line: '3 games x $48 = $144', period: { from: '2026-10-16', to: '2026-11-15' } }]);
  });
  it('"Paid to the venue" reads the days a Zip 116 row saved', () => {
    const input = { ...base, days: { membershipDay: 26, courtDay: 1 }, onAtMs: at(2026, 11, 1, 0), paid: new Set(['court:2027-01']), courtPaidDates: ['2027-01-01'], courtPaidTo: new Map([['2027-01-01', '2026-12-31']]), courtPaidFrom: new Map([['2027-01-01', '2026-12-05']]) };
    expect(venueMonthPaid(input, '2026-12', ['2026-12-08'], false)).toBe(true);
    expect(venueMonthPaid(input, '2026-12', ['2026-12-03'], false)).toBe(false);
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
  it('the venue line counts the courts like games: $30 + $288 + $120 = $438 owed; players paid $252 and tickets 9 x $18 = $162; prizes $28', () => {
    const c = soFarCard(decMonth());
    expect(c.venueCents).toBe(3000 + 28800 + 12000);
    expect(c.venuePaid).toBe(false);
    expect(c.playersCents).toBe(25200);
    expect(c.tournaments).toEqual([{ id: 't1', name: 'The Cold Open', resultCents: 1400, detail: { ticketsCents: 16200, ticketsSub: '9 x $18', courtCents: 12000, courtsSub: '2 courts · 2.5 hrs', prizeCents: 2800 } }]);
  });
  it('The Cold Open numbers do not change: the month is $52 ($66 for the games less the tournament\'s +$14), $11/court for the games', () => {
    const c = soFarCard(decMonth());
    // Owed $438 - players $252 - tickets $162 + prizes $28 = $52, the same as Zip 76's $66 - $14.
    expect(c.venueCents - c.playersCents - 16200 + 2800).toBe(5200);
    expect(c.netCents).toBe(5200);
    expect(c.regularNetCents).toBe(6600);
    expect(perCourtDollars(c.regularNetCents, c.games)).toBe(11);
    expect(projectedCard(decMonth()).netCents).toBe(5200);
  });
  it('"Paid to the venue" once the server says every charge of the month is marked paid; the amounts stay', () => {
    const c = soFarCard(decMonth({ venuePaid: true }));
    expect(c.venuePaid).toBe(true);
    expect(c.venueCents).toBe(43800);
    expect(c.netCents).toBe(5200);
    expect(projectedCard(decMonth({ venuePaid: true })).venuePaid).toBe(true);
  });
  it('a month with only regular games: the venue line is exactly Owed to venue as before', () => {
    const c = soFarCard(decMonth({ tournaments: undefined }));
    expect(c.venueCents).toBe(c.owedCents);
    expect(c.venueCents).toBe(31800);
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

describe('Zip 116 on the real server: The Cold Open on a charge day (Thu Nov 12, courts charged on the 12th)', () => {
  it('no Home card after the night; the Dec 12 card has the night like a game; Mark paid keeps its days; Totals say "Paid to the venue"', async () => {
    const ctx = await world(10);
    expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
    expect((await ctx.organizer.call('PUT', '/api/admin/group', { venueDays: { membershipDay: 26, courtDay: 12 } })).status).toBe(200);
    await draftAndPublish(ctx);
    ctx.app.now = START_MS + 60_000;
    await playAll(ctx);
    const end = (await adminTour(ctx)).end;
    expect((await awards(ctx, { action: 'end', seen: end.seen })).status).toBe(200);
    // (1) The night is over and ended: no venue card on Home that night or the next day.
    expect((await dashboard(ctx)).venueAlerts).toEqual([]);
    await jump(ctx, et(2026, 11, 13, 12));
    expect((await dashboard(ctx)).venueAlerts).toEqual([]);
    // Regular games booked from the night on: they ride the same card as the tournament.
    const booked = book(ctx, '2026-11-13', '2026-12-11');
    expect(booked.length).toBeGreaterThan(0);
    await jump(ctx, et(2026, 11, 26, 12));
    const mem = (await dashboard(ctx)).venueAlerts;
    expect(mem).toMatchObject([{ keys: ['membership:2026-11'], cents: 3000 }]);
    expect((await ctx.organizer.call('POST', '/api/admin/venue-alert/paid', { keys: mem[0].keys, cents: 3000 })).status).toBe(200);
    // Before the court card is paid: November owes.
    let nov = (await money(ctx, '2026-11')).rework!;
    expect(nov.venuePaid).toBeUndefined();
    expect(nov.tournaments).toMatchObject([{ name: 'The Cold Open', ticketsCents: 16000, paid: 10, courtCents: 12000, ticketCents: 1600 }]);
    // (2) Dec 12: the games and The Cold Open on one card.
    await jump(ctx, et(2026, 12, 12, 9));
    const cards = (await dashboard(ctx)).venueAlerts;
    const total = booked.length * 4800 + 12000;
    expect(cards).toMatchObject([{ keys: ['court:2026-12'], date: '2026-12-12', cents: total, line: `${booked.length} ${booked.length === 1 ? 'game' : 'games'} x $48 + The Cold Open (2 courts) = $${total / 100}` }]);
    expect((await ctx.organizer.call('POST', '/api/admin/venue-alert/paid', { keys: ['court:2026-12'], cents: total })).status).toBe(200);
    const row = raw(ctx).prepare("SELECT detail FROM task_log WHERE task = 'venue_paid:court:2026-12'").get() as { detail: string };
    expect(JSON.parse(row.detail)).toEqual({ cents: total, date: '2026-12-12', from: '2026-11-12', to: '2026-12-11' });
    // (3) "Paid to the venue": November (the night, its games and the membership) is paid; December still has games to come.
    nov = (await money(ctx, '2026-11')).rework!;
    expect(nov.venuePaid).toBe(true);
    expect(soFarCard(nov).venuePaid).toBe(true);
    expect((await money(ctx, '2026-12')).rework!.venuePaid).toBeUndefined();
    // The month's total is the same number with or without the label.
    expect(soFarCard(nov).netCents).toBe(soFarCard({ ...nov, venuePaid: undefined }).netCents);
    // The venue switch off: nothing is read and nothing says paid.
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: false })).status).toBe(200);
    expect((await money(ctx, '2026-11')).rework!.venuePaid).toBeUndefined();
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
