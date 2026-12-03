// Zip 117 (🎾117.create tourney): the early bird rows on Create tournament. The rule itself is shared/earlyBird.ts (Zip 94) and does not change;
// this file holds only what Create needs: the starting numbers and the latest moment the early price may end. Its own file so the player
// download (which reads shared/earlyBird.ts) stays the same size. Read by the Create form and by the server's Create (server/earlyBird.ts).
//
// Before Zip 117, Create had one field, "Each player pays", starting at $16 (DEFAULT_TICKET_CENTS, never remembered between tournaments), and
// the early price could only be added afterwards in the gear sheet. With Early bird pricing on, Create now shows Early price ($18), Regular
// price ($20) and Early until. With it off, Create is exactly as before ($16, one field).
import { dayParts, NIGHT_START_MINUTES } from './tournament';
import { defaultPayBy, PAY_BY_HOUR } from './tournamentTickets';
import { localParts, zonedTimeToUtc } from './time';

/** The starting numbers on Create with Early bird pricing on (Alex, Dec 2): $18 early, $20 regular. New tournaments only. */
export const CREATE_EARLY_CENTS = 1800;
export const CREATE_REGULAR_CENTS = 2000;

/** The default early end: this many days before Pay by, at the same 7 PM (falls back a day at a time while that has passed). */
export const CREATE_EARLY_DAYS_BEFORE_PAY_BY = 3;

/**
 * The latest an early price may end, before any date is picked: the Pay by that picking the EARLIEST date offered would set (the night before,
 * 7 PM), so no date pick can ever put Pay by at or before it. The very rule of server/earlyBird.ts earlyLatestMs before tickets open.
 * Infinity with no date.
 */
export function earlyLimitMs(days: readonly string[], tz: string, nowMs: number): number {
  return days.length ? Math.min(...days.map((d) => Date.parse(defaultPayBy(d, NIGHT_START_MINUTES, tz, nowMs)))) : Infinity;
}

/**
 * The early end Create starts with: 3 days before that Pay by, 7 PM; 2 days, then 1 day before while that has passed. Null when none of those
 * is still to come (a tournament this close has no room for an early price; the organizer can still pick a time on the day).
 */
export function defaultEarlyUntil(days: readonly string[], tz: string, nowMs: number): string | null {
  const limit = earlyLimitMs(days, tz, nowMs);
  if (!Number.isFinite(limit)) return null;
  const pay = localParts(limit, tz);
  for (let back = CREATE_EARLY_DAYS_BEFORE_PAY_BY; back >= 1; back--) {
    const d = new Date(Date.UTC(pay.year, pay.month - 1, pay.day - back));
    const ms = zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), PAY_BY_HOUR, 0, tz);
    if (ms > nowMs && ms < limit) return new Date(ms).toISOString();
  }
  return null;
}

/** The days the Early until picker offers: today through the limit's day (Eastern). */
export function earlyDays(days: readonly string[], tz: string, nowMs: number): string[] {
  const limit = earlyLimitMs(days, tz, nowMs);
  if (!Number.isFinite(limit) || limit <= nowMs) return [];
  const a = localParts(nowMs, tz);
  const b = localParts(limit, tz);
  const out: string[] = [];
  for (let ms = Date.UTC(a.year, a.month - 1, a.day); ms <= Date.UTC(b.year, b.month - 1, b.day) && out.length < 400; ms += 86_400_000) {
    const d = new Date(ms);
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

/**
 * Create's check, the same words on the phone and the server (the gear sheet's rules, Zip 94): whole dollars, lower than the regular price,
 * still to come, before Pay by. Null: fine. `limitWords` names that Pay by ("Mon, Dec 14, 7 PM").
 */
export function earlyCreateProblem(
  e: { earlyCents: number; untilIso: string | null },
  regularCents: number,
  nowMs: number,
  limitMs: number,
  limitWords: string,
): string | null {
  if (e.earlyCents % 100 !== 0) return 'Type the early price in whole dollars.';
  if (e.earlyCents <= 0 || e.earlyCents >= regularCents) return 'The early price must be lower than the regular price.';
  if (!e.untilIso) return 'Pick the day the early price ends.';
  const ms = Date.parse(e.untilIso);
  if (!Number.isFinite(ms)) return 'Pick the day the early price ends.';
  if (ms <= nowMs) return 'Pick an early price end that has not passed.';
  if (ms >= limitMs) return `The early price must end before Pay by (${limitWords}).`;
  return null;
}

/** "Mon, Dec 14, 7 PM": the limit as the error names it. */
export function limitWordsOf(limitMs: number, tz: string): string {
  if (!Number.isFinite(limitMs)) return 'the night before the tournament, 7 PM';
  const p = localParts(limitMs, tz);
  const day = dayParts(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.weekday];
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.month - 1];
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const clock = p.minute ? `${h}:${String(p.minute).padStart(2, '0')}` : `${h}`;
  return `${wd}, ${mo} ${p.day}, ${clock} ${p.hour < 12 ? 'AM' : 'PM'}`;
}
