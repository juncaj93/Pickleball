// Zip 149 (🎾149.money): Money > Totals cleanup. Fake numbers only.
//  - Owed to venue = court costs + tournament courts (no membership); Players paid is ONE number (games + tickets - prizes); Membership has its own row.
//  - The total is the same as before the re-arrangement.
//  - Projected counts 70% of the games not started yet (court costs and what players pay both scale); So far and played games never do.
//  - "charged Jan 1" / "charged Dec 26" words.
import { describe, expect, it } from 'vitest';
import type { MonthlyMoney } from '../shared/api';
import { chargedWords, PROJECTED_COMING_SHARE, projectedCard, soFarCard } from '../shared/totalsRefresh';

type Rework = NonNullable<MonthlyMoney['rework']>;

const COLD = { id: 't1', name: 'The Cold Open', date: '2026-12-01', resultCents: 1400, courts: 2, minutes: 150, courtCents: 12000, paid: 9, ticketsCents: 16200, ticketCents: 1800, prizeCents: 2800 } as unknown as NonNullable<Rework['tournaments']>[number];
// Alex's picture: 2 games played ($96 courts, players paid $87), membership $30, The Cold Open ($120 courts, $162 tickets, $28 prizes).
const base = (upcoming: Rework['projected']['upcoming'], extra: Partial<Rework> = {}): Rework =>
  ({
    courtSessions: 2,
    courtCostCents: 9600,
    membershipCents: 3000,
    owedToVenueCents: 12600,
    collectedCents: 8700,
    yourCostCents: 0,
    yourCostCourtCents: 0,
    yourCostMembershipCents: 0,
    projected: {
      courtCount: 2 + (upcoming?.games ?? 0),
      addedCourts: upcoming?.games ?? 0,
      courtCostCents: 9600 + (upcoming?.courtCostCents ?? 0),
      membershipCents: 3000,
      totalCents: 12600 + (upcoming?.courtCostCents ?? 0),
      playersPayCents: 8700 + (upcoming?.playersPayCents ?? 0),
      upcoming,
      yourCostCents: 0,
      yourCostCourtCents: 0,
      yourCostMembershipCents: 0,
    },
    tournaments: [COLD],
    ...extra,
  }) as Rework;

describe('Zip 149: the rows', () => {
  it("Alex's picture: $96 + $120 = $216 owed; players paid $87 + ($162 - $28) = $221; membership $30; total $25", () => {
    const c = soFarCard(base(undefined));
    expect(c.courtCents).toBe(9600);
    expect(c.venueCents).toBe(21600);
    expect(c.playersAllCents).toBe(22100);
    expect(c.membershipCents).toBe(3000);
    expect(c.netCents).toBe(2500);
    expect(c.venueCents + c.membershipCents - c.playersAllCents).toBe(c.netCents);
  });
  it('credit added by hand still counts in the total, and the total equals the old arrangement (owed - players + hand - tournament results)', () => {
    const c = soFarCard(base(undefined, { handCreditCents: 500 }));
    const old = c.owedCents - c.playersCents + c.handCreditCents - c.tournaments.reduce((a, t) => a + t.resultCents, 0);
    expect(c.netCents).toBe(old);
    expect(c.venueCents + c.membershipCents - c.playersAllCents + c.handCreditCents).toBe(c.netCents);
  });
  it('a month with no tournament: Players paid is just the games', () => {
    const c = soFarCard(base(undefined, { tournaments: undefined }));
    expect(c.playersAllCents).toBe(c.playersCents);
    expect(c.venueCents).toBe(c.courtCents);
  });
});

describe('Zip 149: Projected counts 70% of the games not started yet', () => {
  it('the share is one named number, 70%', () => {
    expect(PROJECTED_COMING_SHARE).toBe(0.7);
  });
  it("the brief's example: 2 played + 11 still planned at $48 and 3 x $14: ~10 games, courts about $466, players about $407, nothing else moves", () => {
    const t = base({ games: 11, courtCostCents: 11 * 4800, playersPayCents: 11 * 4200 });
    const p = projectedCard(t);
    expect(p.games).toBe(2 + 8); // 11 x 70% = 7.7, rounded to the nearest whole game
    expect(p.courtCents).toBe(9600 + 37000); // 369.60 to whole dollars
    expect(p.playersCents).toBe(8700 + 32300); // 323.40 to whole dollars
    expect(p.membershipCents).toBe(3000);
    expect(p.tournaments).toHaveLength(1);
    expect(p.projectedGames).toBe(true);
  });
  it('So far never scales, whatever is still planned', () => {
    const t = base({ games: 11, courtCostCents: 52800, playersPayCents: 46200 });
    const s = soFarCard(t);
    expect([s.games, s.courtCents, s.playersCents]).toEqual([2, 9600, 8700]);
  });
  it('nothing still to come (a past month): Projected equals the server numbers', () => {
    const t = base({ games: 0, courtCostCents: 0, playersPayCents: 0 });
    const p = projectedCard(t);
    expect([p.games, p.courtCents, p.playersCents]).toEqual([2, 9600, 8700]);
  });
  it('games already over but not finalized are not "still to come": they count fully', () => {
    // 3 courts on the server's projected side (2 played + 1 over but not finalized), none upcoming.
    const t = base({ games: 0, courtCostCents: 0, playersPayCents: 0 });
    t.projected.courtCount = 3;
    t.projected.courtCostCents = 14400;
    t.projected.playersPayCents = 12900;
    const p = projectedCard(t);
    expect([p.games, p.courtCents, p.playersCents]).toEqual([3, 14400, 12900]);
  });
  it('an older answer without the new field is not scaled', () => {
    const t = base(undefined);
    expect(projectedCard(t).courtCents).toBe(t.projected.courtCostCents);
  });
  it('1 game left counts as 1, 2 as 1, 3 as 2', () => {
    const games = (n: number) => projectedCard(base({ games: n, courtCostCents: n * 4800, playersPayCents: n * 4200 })).games - 2;
    expect([games(1), games(2), games(3)]).toEqual([1, 1, 2]);
  });
});

describe('Zip 149: the "charged" words', () => {
  const live = { membershipDay: 26, courtDay: 1 };
  it('court costs are charged on the 1st of the NEXT month, membership on the 26th of the viewed month', () => {
    expect(chargedWords(live, '2026-12')).toEqual({ court: 'Jan 1', membership: 'Dec 26' });
    expect(chargedWords(live, '2026-11')).toEqual({ court: 'Dec 1', membership: 'Nov 26' });
  });
  it('with the charge-day settings missing: the 1st and the 26th', () => {
    expect(chargedWords(undefined, '2026-12')).toEqual({ court: 'Jan 1', membership: 'Dec 26' });
  });
  it('other court days follow the setting (Last day = the month\'s last day)', () => {
    expect(chargedWords({ membershipDay: 26, courtDay: 0 }, '2026-11').court).toBe('Nov 30');
    expect(chargedWords({ membershipDay: 31, courtDay: 15 }, '2026-02')).toEqual({ court: 'Feb 15', membership: 'Feb 28' });
  });
});
