import { describe, expect, it } from 'vitest';
import { cancelByWords, zonedTimeToUtc } from '../shared/time';

// Zip 210 (Alex, Dec 30, 2026): the cancel-by time says today, tonight or tomorrow.
const TZ = 'America/Detroit';
const at = (d: number, h: number, m = 0, mo = 12, y = 2026) => zonedTimeToUtc(y, mo, d, h, m, TZ);
/** The words for a game whose cancel-by time is `cutoff` (12 hours before its start), seen at `now`. */
const words = (cutoff: number, now: number) => cancelByWords(new Date(cutoff + 12 * 3_600_000).toISOString(), now, TZ);

describe('Zip 210: the words for a cancel-by time', () => {
  it('later today: "today" before 5:00 PM, "tonight" from 5:00 PM on', () => {
    expect(words(at(30, 11), at(30, 9))).toBe('today 11:00 AM');
    expect(words(at(30, 16, 59), at(30, 9))).toBe('today 4:59 PM');
    expect(words(at(30, 17), at(30, 9))).toBe('tonight 5:00 PM');
    expect(words(at(30, 22), at(30, 9))).toBe('tonight 10:00 PM');
  });
  it('before 7:00 AM tomorrow: "tomorrow" before 5:00 PM now, "tonight" from 5:00 PM', () => {
    expect(words(at(31, 2), at(30, 10, 46))).toBe('tomorrow 2:00 AM');
    expect(words(at(31, 2), at(30, 16, 59))).toBe('tomorrow 2:00 AM');
    expect(words(at(31, 2), at(30, 17))).toBe('tonight 2:00 AM');
    expect(words(at(31, 2), at(30, 23, 59))).toBe('tonight 2:00 AM');
  });
  it('past midnight, still ahead: "tonight"', () => {
    expect(words(at(31, 2), at(31, 0, 30))).toBe('tonight 2:00 AM');
  });
  it('any other time tomorrow', () => {
    expect(words(at(31, 7), at(30, 18))).toBe('tomorrow 7:00 AM');
    expect(words(at(31, 7, 30), at(30, 9))).toBe('tomorrow 7:30 AM');
    expect(words(at(31, 22), at(30, 18))).toBe('tomorrow 10:00 PM');
  });
  it('further away: the weekday, or the date from a week out', () => {
    expect(words(at(31, 7, 30), at(29, 9))).toBe('Thu 7:30 AM');
    expect(words(at(6, 7, 30, 1, 2027), at(30, 9))).toBe('Jan 6 7:30 AM');
  });
  it('once passed: the weekday, never "tonight"', () => {
    expect(words(at(31, 2), at(31, 2))).toBe('Thu 2:00 AM');
  });
  it('across the clock changes', () => {
    expect(words(at(14, 3, 30, 3, 2027), at(13, 16, 59, 3, 2027))).toBe('tomorrow 3:30 AM');
    expect(words(at(14, 3, 30, 3, 2027), at(13, 17, 0, 3, 2027))).toBe('tonight 3:30 AM');
    expect(words(at(14, 3, 30, 3, 2027), at(14, 0, 30, 3, 2027))).toBe('tonight 3:30 AM');
    expect(words(at(7, 2, 0, 11, 2027), at(6, 12, 0, 11, 2027))).toBe('tomorrow 2:00 AM');
    expect(words(at(7, 2, 0, 11, 2027), at(7, 0, 30, 11, 2027))).toBe('tonight 2:00 AM');
  });
});
