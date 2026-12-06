// Zip 131 round 4 (Alex): a player who dropped out and whose only debt is an open LATE DROP ("owes $11 unless someone takes the spot") is left
// off the Home "N hasn't paid" card and out of every Remind; the Money roster row (unpaidRows) still lists them, so Mark paid stays there.
import { describe, expect, it } from 'vitest';
import type { AdminDashboard, AdminRosterEntry, AdminSessionView } from '../shared/api';
import { openLateDropOnly, owedHomeGames, remindRows, unpaidRows } from '../src/pages/admin/moneyList';

const row = (name: string, extra: Partial<AdminRosterEntry>): AdminRosterEntry =>
  ({ playerId: name.toLowerCase(), name, isOrganizer: false, status: 'confirmed', paymentStatus: 'unpaid', owesCents: 1400, lateFee: null, ...extra }) as unknown as AdminRosterEntry;
// Sat Dec 5, 8 PM Eastern; now 2 PM.
const NOW = '2026-12-05T19:00:00.000Z';
const game = (roster: AdminRosterEntry[]): AdminSessionView =>
  ({ id: 'g1', startsAt: '2026-12-06T01:00:00.000Z', endsAt: '2026-12-06T03:00:00.000Z', hiddenFromList: false, state: { flags: { canceled: false } }, roster }) as unknown as AdminSessionView;
const dash = (s: AdminSessionView): AdminDashboard => ({ now: NOW, group: { timezone: 'America/Detroit', settings: { checkInHours: 24 } }, sessions: [s] }) as unknown as AdminDashboard;

const peter = row('Peter', { status: 'withdrawn', owesCents: 1100, lateFee: { kind: 'late_drop', oweCents: 1100 } } as unknown as Partial<AdminRosterEntry>);
const parker = row('Parker', {});

describe('Zip 131: an open late drop is on the Late drop card only', () => {
  it('Peter ($14 less $3 credit = $11, late drop) is off the Home card and out of Remind; Parker stays', () => {
    const s = game([parker, peter]);
    expect(openLateDropOnly(peter)).toBe(true);
    expect(owedHomeGames(dash(s)).flatMap((g) => g.rows.map((r) => r.name))).toEqual(['Parker']);
    expect(remindRows(s).map((r) => r.name)).toEqual(['Parker']);
    // The Money roster row keeps him (Mark paid), owing the same $11.
    expect(unpaidRows(s).map((r) => [r.name, r.owesCents])).toEqual([['Parker', 1400], ['Peter', 1100]]);
  });

  it('only Peter owes: no Home card at all', () => {
    expect(owedHomeGames(dash(game([peter])))).toEqual([]);
  });

  it('still in the game with a late fee of another kind, or paid: not this rule', () => {
    expect(openLateDropOnly(row('Kai', { lateFee: { kind: 'late_drop', oweCents: 1400 } } as unknown as Partial<AdminRosterEntry>))).toBe(false); // still confirmed
    expect(openLateDropOnly(row('Kai', { status: 'withdrawn', lateFee: { kind: 'canceled_late', oweCents: 1400 } } as unknown as Partial<AdminRosterEntry>))).toBe(false);
    expect(openLateDropOnly(row('Kai', { status: 'withdrawn', paymentStatus: 'paid', lateFee: { kind: 'late_drop', oweCents: 0 } } as unknown as Partial<AdminRosterEntry>))).toBe(false);
  });
});

import { calendarHasNewTime } from '../src/pages/admin/courtAsk';

describe('Zip 131: the CourtReserve sync answers "Is the court booked for the new time?"', () => {
  const mismatch = { kind: 'mismatch', id: 'g1', title: '', sub: '', key: 'k' };
  const d = (cr: unknown) => ({ courtReserve: cr }) as unknown as AdminDashboard;
  it('sync off, or no calendar read yet: the question asks as before (null)', () => {
    expect(calendarHasNewTime(d(undefined), { id: 'g1', bookingStatus: 'booked' })).toBeNull();
    expect(calendarHasNewTime(d({ cards: [] }), { id: 'g1', bookingStatus: 'booked' })).toBeNull();
  });
  it('booked at the new time: answered, the question goes; booked at another time (Time does not match) or not booked: it asks', () => {
    expect(calendarHasNewTime(d({ cards: [], read: true }), { id: 'g1', bookingStatus: 'booked' })).toBe(true);
    expect(calendarHasNewTime(d({ cards: [mismatch], read: true }), { id: 'g1', bookingStatus: 'booked' })).toBe(false);
    expect(calendarHasNewTime(d({ cards: [], read: true }), { id: 'g1', bookingStatus: 'needs_booking' })).toBe(false);
    // Another game's mismatch does not count.
    expect(calendarHasNewTime(d({ cards: [{ ...mismatch, id: 'g2' }], read: true }), { id: 'g1', bookingStatus: 'booked' })).toBe(true);
  });
});
