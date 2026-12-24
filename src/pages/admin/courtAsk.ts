import type { AdminDashboard, AdminSessionView } from '../../../shared/api';

/**
 * Zip 131 round 4 (Alex): with CourtReserve sync on and a calendar read in hand, the calendar answers "Is the court booked for the new time?".
 * It has the new time when the game shows Booked and no "Time does not match" card names it (that card means the booking is at another time).
 */
export function calendarHasNewTime(d: AdminDashboard, s: Pick<AdminSessionView, 'id' | 'bookingStatus'>): boolean | null {
  if (d.courtReserve?.read !== true) return null;
  return s.bookingStatus === 'booked' && !(d.courtReserve.cards ?? []).some((c) => c.kind === 'mismatch' && c.id === s.id) && !d.courtReserve.offTime?.includes(s.id);
}
