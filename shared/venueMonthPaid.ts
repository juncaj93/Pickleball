// Zip 116 (🎾116.venue money): "Paid to the venue" on Money > Totals. Its own file so the player's first download never carries it (only the
// server and the in-browser demo copy read it; shared/venueAlert.ts is shared by the organizer screens and the player's main file).
import { addDays, chargeDays, coveredThrough, nextMonthOf, paidCourtDates, prevMonthOf, type Timeline, type VenueInput } from './venueAlert';

/**
 * Zip 116: is a month's venue line paid ("Paid to the venue" on Money > Totals)? Only when there is something to pay (a game day or the membership)
 * and all of it is marked paid on the venue cards: the month's membership (when the month has one) and, for EVERY game day of the month
 * (regular games and tournament nights alike), the court charge that billed it. Which charge billed a day is the same timeline the cards use
 * (venuePlan): a paid charge covers the days after the charge before it covered, through its own last day (coveredThrough). Display only.
 */
export function venueMonthPaid(input: Omit<VenueInput, 'games' | 'nowMs'>, month: string, gameDays: readonly string[], membershipOwed: boolean): boolean {
  if (gameDays.length === 0 && !membershipOwed) return false;
  if (membershipOwed && !input.paid.has(`membership:${month}`)) return false;
  if (gameDays.length === 0) return true;
  const full = { ...input, games: [], nowMs: 0 } as VenueInput;
  const paidDates = new Set(paidCourtDates(full));
  if (paidDates.size === 0) return false;
  const [y, m] = month.split('-').map(Number);
  const prev = prevMonthOf(y, m);
  // The month's games are billed by a charge in this month or the next one; the two months before bound the first period.
  const months = [prevMonthOf(prev.year, prev.month), prev, { year: y, month: m }, nextMonthOf(y, m)];
  const lastDays = new Set<string>();
  const all = [...new Set([...[...chargeDays(full, months, 'court', lastDays).values()].flat(), ...paidDates])].sort();
  const tl: Timeline = { paidDates, lastDays };
  // A row written since Zip 116 says which days it billed; an older row's start is worked out from the timeline.
  const ranges = [...paidDates].map((date) => {
    const before = all.filter((d) => d < date);
    const stored = input.courtPaidFrom?.get(date);
    return { from: stored ?? (before.length ? addDays(coveredThrough(input, tl, before[before.length - 1]), 1) : ''), to: coveredThrough(input, tl, date) };
  });
  return gameDays.every((d) => ranges.some((r) => d >= r.from && d <= r.to));
}
