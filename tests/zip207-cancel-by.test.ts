import { describe, expect, it } from 'vitest';
import { cancelByShows, zonedTimeToUtc } from '../shared/time';

// Zip 207 fixes (Alex, Dec 29, 2026): "Cancel court by" on admin Home shows on the deadline's own day; a deadline before 7:00 AM shows all the day before too.
const TZ = 'America/Detroit';
const at = (d: number, h: number, m = 0, mo = 12, y = 2026) => zonedTimeToUtc(y, mo, d, h, m, TZ);
const iso = (ms: number) => new Date(ms).toISOString();
const shows = (start: number, now: number) => cancelByShows(iso(start), now, TZ);

describe('Zip 207 fixes: the days "Cancel court by" shows', () => {
  it('a 2:00 PM game (cancel by 2:00 AM): all the day before, then until it passes', () => {
    const start = at(31, 14);
    expect(shows(start, at(29, 23, 59))).toBe(false);
    expect(shows(start, at(30, 0))).toBe(true);
    expect(shows(start, at(30, 12))).toBe(true);
    expect(shows(start, at(30, 23, 59))).toBe(true);
    expect(shows(start, at(31, 1, 59))).toBe(true);
    expect(shows(start, at(31, 2))).toBe(false);
  });
  it('an evening game stays as it was: only its own day', () => {
    for (const [h, m] of [[19, 0], [19, 30], [20, 0]]) {
      const start = at(31, h, m);
      expect(shows(start, at(30, 0))).toBe(false);
      expect(shows(start, at(30, 23, 59))).toBe(false);
      expect(shows(start, at(31, 0))).toBe(true);
      expect(shows(start, at(31, h - 12, m) - 1)).toBe(true);
      expect(shows(start, at(31, h - 12, m))).toBe(false);
    }
  });
  it('the edge: 6:59 PM (6:59 AM) shows the day before, 7:00 PM (7:00 AM) does not; noon (midnight) does', () => {
    expect(shows(at(31, 18, 59), at(30, 9))).toBe(true);
    expect(shows(at(31, 19), at(30, 9))).toBe(false);
    expect(shows(at(31, 12), at(30, 9))).toBe(true);
    expect(shows(at(31, 12), at(31, 0))).toBe(false);
  });
  it('a morning game is as before: its deadline falls the evening before, on that day only', () => {
    const start = at(31, 9);
    expect(shows(start, at(29, 23))).toBe(false);
    expect(shows(start, at(30, 8))).toBe(true);
    expect(shows(start, at(30, 21))).toBe(false);
  });
  it('across a clock change and the new year', () => {
    // Sun Mar 14, 2027, 2:00 PM: twelve real hours before is 1:00 AM.
    expect(shows(at(14, 14, 0, 3, 2027), at(13, 10, 0, 3, 2027))).toBe(true);
    expect(shows(at(14, 14, 0, 3, 2027), at(12, 10, 0, 3, 2027))).toBe(false);
    expect(shows(at(1, 13, 0, 1, 2027), at(31, 10))).toBe(true);
  });
});
