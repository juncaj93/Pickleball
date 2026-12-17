import { describe, expect, it } from 'vitest';
import { cardButtons, courtTimeLine, dueOf, pillOf, ticketCount, ticketGroups, ticketWords } from '../shared/tournamentCard';
import type { AdminTournamentView } from '../shared/tournament';

// Zip 170: the admin card's numbers and the Players list agree. The card counts the people who picked the final date; people on the list who
// never picked it sit in their own group ("Didn't pick Jan 19") and are not counted.

const tz = 'America/Detroit';
const now = '2027-01-14T15:00:00.000Z'; // Thu Jan 14, 10 AM Eastern
const DAY = '2027-01-19';
const signup = (id: string, dates: string[] = [DAY]) => ({ playerId: id, name: id, pickedLevel: 300, level: 300, reviewed: false, dates, at: now });
const spot = (id: string, extra: Record<string, unknown> = {}) => ({
  playerId: id, name: id, place: 'spot' as const, placeAt: now, priceCents: 1800, creditCents: 0, paidCents: 1800, claimCents: 0, claimAt: null, out: false, organizer: false, ...extra,
});
function view(locked: string[], going: string[], skipped: string[], o: Partial<AdminTournamentView> = {}): AdminTournamentView {
  const tickets = locked.map((id) => spot(id, id === 'Alex' ? { priceCents: 0, paidCents: 0, organizer: true } : {}));
  return {
    id: 't', name: 'The Americano Classic', format: 'americano', formatLocked: false, status: 'tickets', visibility: 'all', size: 8, courts: 2, minutes: 120, start: 19 * 60 + 30,
    startSet: true, ticketCents: 1800, championCreditCents: 0, secondCreditCents: 0, offeredDates: [DAY, '2027-01-21'], finalDate: DAY, createdAt: now,
    signups: [...locked.map((x) => signup(x)), ...going.map((x) => signup(x)), ...skipped.map((x) => signup(x, ['2027-01-21']))],
    backedOut: [], payBy: '2027-01-19T00:00:00.000Z', closed: false, over: false, tickets, lockedIn: tickets.length, spots: 8,
    money: { courtCents: 12000, ticketsCents: 16200, youCents: 200, style: 'americano' }, ...o,
  } as AdminTournamentView;
}
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

describe('zip 170: the card and the Players list agree', () => {
  const six = ['Alex', 'Julian', 'Joe', 'Mitchel', 'Jake', 'Ryan'];
  const t = view(six, ['Nathan', 'Peter', 'Alec'], ['Brandon', 'Armen']);

  it('the card says 6 of 9, 3 unpaid; the list splits No ticket yet (3) from Didn’t pick (2)', () => {
    // Zip 169: the 11 is 6 locked in + 3 counted + the 2 under Didn’t pick. Only the total moved; the unpaid count and Remind did not.
    expect(ticketCount(t)).toEqual({ locked: 6, total: 11 });
    expect(ticketWords(ticketCount(t))).toBe('6 of 11 locked in');
    expect(pillOf(t).words).toBe('3 unpaid');
    expect(names(dueOf(t))).toEqual(['Nathan', 'Peter', 'Alec']);
    const g = ticketGroups(t);
    expect(names(g.noTicket)).toEqual(['Nathan', 'Peter', 'Alec']);
    expect(names(g.noDate)).toEqual(['Brandon', 'Armen']);
    expect(cardButtons(t, now, tz).find((b) => b.key === 'remind')!.sub).toBe('3 haven’t paid');
    // Zip 169: the Players button reads 6 of 11 and stays plain gray (not everyone is in); the two who did not pick are still never texted.
    const players = cardButtons(t, now, tz).find((b) => b.key === 'tickets')!;
    expect([players.tone, players.subTone, players.sub]).toEqual(['plain', 'gray', '6 of 11 locked in']);
    expect(names(dueOf(t))).not.toContain('Brandon');
  });

  it('a late sign-up that stores the final date is counted, expected and remindable', () => {
    const late = view(six, ['Nathan', 'Peter', 'Alec', 'Late'], ['Brandon', 'Armen']);
    expect(ticketWords(ticketCount(late))).toBe('6 of 12 locked in');
    expect(dueOf(late)).toHaveLength(4);
    expect(names(ticketGroups(late).noTicket)).toContain('Late');
  });

  it('someone who picks the date moves from the Didn’t pick group to the counted group', () => {
    const moved = view(six, ['Nathan', 'Peter', 'Alec', 'Brandon'], ['Armen']);
    expect(ticketWords(ticketCount(moved))).toBe('6 of 11 locked in');
    expect(names(ticketGroups(moved).noDate)).toEqual(['Armen']);
    expect(names(ticketGroups(moved).noTicket)).toContain('Brandon');
  });

  it('before a date is picked everyone is "No ticket yet" (no third group)', () => {
    const early = view([], ['A', 'B'], ['C'], { finalDate: null, status: 'signup' });
    expect(ticketGroups(early).noDate).toEqual([]);
    expect(ticketGroups(early).noTicket).toHaveLength(3);
  });
});

describe('zip 170: the Players button is green only when everyone is in', () => {
  const tone = (t: AdminTournamentView) => cardButtons(t, now, tz).find((b) => b.key === 'tickets')!;
  it('6 of 9: plain with a gray second line', () => {
    const b = tone(view(['Alex', 'A', 'B', 'C', 'D', 'E'], ['X', 'Y', 'Z'], []));
    expect([b.tone, b.subTone, b.sub]).toEqual(['plain', 'gray', '6 of 9 locked in']);
  });
  it('All 9: solid, or soft while Start now is the one solid button', () => {
    const nine = ['Alex', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const b = tone(view(nine, [], []));
    expect([b.tone, b.subTone, b.sub]).toEqual(['solid', 'white', 'All 9 locked in']);
    const s = tone(view(nine, [], [], { startNow: true } as Partial<AdminTournamentView>));
    expect([s.tone, s.subTone]).toEqual(['soft', 'green']);
  });
});

describe('zip 170: the court line', () => {
  const ids = (n: number) => ['Alex', ...Array.from({ length: n - 1 }, (_, i) => `P${i}`)];
  const line = (n: number, o: Partial<AdminTournamentView> = {}) => courtTimeLine(view(ids(n), [], [], o));
  it('6 Americano: 1 court · 2.5 hr · 4 games each', () => expect(line(6)).toBe('6 players · 1 court · 2.5 hr · 4 games each'));
  it('hidden below 6', () => expect(line(5)).toBeNull());
  it('7, 8, 9 follow the site’s own suggested plan, one short line, no money', () => {
    for (const n of [7, 8, 9]) {
      const s = line(n)!;
      expect(s).toMatch(new RegExp(`^${n} players · [12] courts? · [23](\\.5)? hr · \\d+ games each$`));
      expect(s).not.toMatch(/\$/);
    }
    expect(line(8)).toContain('2 courts · 2 hr');
    expect(line(9)).toContain('2 courts · 2.5 hr');
  });
  it('counts the players locked in, not the expected', () => {
    expect(courtTimeLine(view(ids(6), ['X', 'Y', 'Z'], []))).toMatch(/^6 players/);
  });
});

// ---- the real server: every way to be on the list after the date is set stores the final date ----
import { ALL, DATE, adminTour, world } from './zip58-world';
import { playerPhone } from './harness';

describe('zip 170: sign-up paths store the final date (real server)', () => {
  it('a sign-up AFTER the date is set stores it, so the card counts them as unpaid', async () => {
    const ctx = await world(6, { format: 'americano' });
    ctx.app.now = Date.parse('2026-11-10T15:00:00.000Z'); // before Pay by
    const late = ALL[6];
    const r = await (await playerPhone(ctx, late)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 300, dates: [DATE] });
    expect(r.status, r.text).toBe(200);
    const t = await adminTour(ctx);
    expect(t.signups.find((s: { name: string }) => s.name === late).dates).toEqual([DATE]);
    expect(names(dueOf(t))).toContain(late);
    expect(ticketCount(t).total).toBe(7);
  });

  it('a sign-up after the date stores the picked date whatever the phone sent (Zip 169: no refusal, no missing date)', async () => {
    const ctx = await world(6, { format: 'americano' });
    ctx.app.now = Date.parse('2026-11-10T15:00:00.000Z');
    const r = await (await playerPhone(ctx, ALL[6])).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 300, dates: ['2026-11-19'] });
    expect(r.status, r.text).toBe(200);
    const t = await adminTour(ctx);
    expect(t.signups.find((s: { name: string }) => s.name === ALL[6]).dates).toEqual([DATE]);
    expect(names(dueOf(t))).toContain(ALL[6]);
  });

  it('Lock in from a player who never picked the date puts the date on their sign-up (the safety net, whichever screen sent the tap)', async () => {
    const ctx = await world(6, { format: 'americano' });
    ctx.app.now = Date.parse('2026-11-10T15:00:00.000Z');
    const who = ALL[6];
    const r = await (await playerPhone(ctx, who)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 300, dates: [DATE] });
    expect(r.status, r.text).toBe(200);
    // They had not picked the date: cleared straight in the database (a sign-up from before the date, or an older screen).
    ctx.app.db.raw.prepare("UPDATE tournament_signups SET dates = '[]' WHERE tournament_id = ? AND player_id = ?").run(ctx.tid, ctx.byName[who]);
    let t = await adminTour(ctx);
    expect(names(ticketGroups(t).noDate)).toEqual([who]);
    expect(names(dueOf(t))).not.toContain(who);
    const lock = await (await playerPhone(ctx, who)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1600 });
    expect(lock.status, lock.text).toBe(200);
    t = await adminTour(ctx);
    expect(t.signups.find((s: { name: string }) => s.name === who).dates).toEqual([DATE]);
    expect(ticketGroups(t).noDate).toEqual([]);
    // Their ticket is unpaid (no credit): they are counted and remindable.
    expect(names(dueOf(t))).toContain(who);
  });

  it('a refused tap (stale price) leaves the sign-up without the date: nothing is counted for a ticket that was never taken', async () => {
    const ctx = await world(6, { format: 'americano' });
    ctx.app.now = Date.parse('2026-11-10T15:00:00.000Z');
    const who = ALL[6];
    expect((await (await playerPhone(ctx, who)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 300, dates: [DATE] })).status).toBe(200);
    ctx.app.db.raw.prepare("UPDATE tournament_signups SET dates = '[]' WHERE tournament_id = ? AND player_id = ?").run(ctx.tid, ctx.byName[who]);
    const bad = await (await playerPhone(ctx, who)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1 });
    expect(bad.status).toBe(409);
    const t = await adminTour(ctx);
    expect(t.signups.find((x: { name: string }) => x.name === who).dates).toEqual([]);
    expect(names(dueOf(t))).not.toContain(who);
  });

  it('credit on a ticket with nothing waiting still shows in the list as unpaid (no one counted by the card is missing from it)', () => {
    const part = { ...spot('Part'), place: 'none' as const, paidCents: 0, creditCents: 500 };
    const t = view(['Alex', 'A', 'B', 'C', 'D', 'E'], [], [], { signups: [...view(['Alex', 'A', 'B', 'C', 'D', 'E'], ['Part'], []).signups], tickets: [...view(['Alex', 'A', 'B', 'C', 'D', 'E'], [], []).tickets!, part] });
    expect(names(ticketGroups(t).noTicket)).toContain('Part');
    expect(names(dueOf(t))).toContain('Part');
  });
});
