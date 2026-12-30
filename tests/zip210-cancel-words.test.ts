import { describe, expect, it } from 'vitest';
import { cancelByWords, zonedTimeToUtc } from '../shared/time';

// Zip 210 (Alex, Dec 30, 2026): inside 24 hours the cancel-by time is the time alone; further out it carries the weekday or date.
const TZ = 'America/Detroit';
const HOUR = 3_600_000;
const MIN = 60_000;
const at = (d: number, h: number, m = 0, mo = 12, y = 2026) => zonedTimeToUtc(y, mo, d, h, m, TZ);
/** The words for a game whose cancel-by time is `cutoff` (12 hours before its start), seen at `now`. */
const words = (cutoff: number, now: number) => cancelByWords(new Date(cutoff + 12 * HOUR).toISOString(), now, TZ);

describe('Zip 210: the words for a cancel-by time', () => {
  const cut = at(31, 2); // Thu Dec 31, 2:00 AM
  it('less than 24 hours away: the time alone', () => {
    expect(words(cut, cut - 24 * HOUR + MIN)).toBe('2:00 AM'); // 23 h 59 m
    expect(words(cut, cut - MIN)).toBe('2:00 AM');
    expect(words(at(30, 19), at(30, 9))).toBe('7:00 PM');
  });
  it('exactly 24 hours or more: the weekday', () => {
    expect(words(cut, cut - 24 * HOUR)).toBe('Thu 2:00 AM');
    expect(words(cut, cut - 26 * HOUR)).toBe('Thu 2:00 AM');
  });
  it('a week or more out: the date', () => {
    expect(words(at(6, 7, 30, 1, 2027), at(30, 9))).toBe('Jan 6 7:30 AM');
  });
  it('once passed: the weekday and the time', () => {
    expect(words(cut, cut)).toBe('Thu 2:00 AM');
  });
  it('clock change days count real hours', () => {
    for (const c of [at(14, 12, 0, 3, 2027), at(7, 12, 0, 11, 2027)]) {
      expect(words(c, c - 24 * HOUR + MIN)).toBe('12:00 PM');
      expect(words(c, c - 24 * HOUR)).toBe('Sun 12:00 PM');
    }
  });
});
