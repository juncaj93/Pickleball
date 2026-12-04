import { describe, expect, it } from 'vitest';
import { isUsualDay } from '../shared/schedule';
import { zonedTimeToUtc } from '../shared/time';

const TZ = 'America/Detroit';
const at = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(zonedTimeToUtc(y, m, d, h, min, TZ)).toISOString();
};

describe('Zip 124: usual days (the day word turns blue on any other day)', () => {
  it('Tuesday and Thursday are usual', () => {
    expect(isUsualDay(at('2026-12-08', '19:30'), TZ)).toBe(true); // Tue
    expect(isUsualDay(at('2026-12-10', '20:00'), TZ)).toBe(true); // Thu
  });
  it('Mon, Wed, Fri, Sat, Sun are not', () => {
    for (const d of ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13']) expect(isUsualDay(at(d, '12:00'), TZ)).toBe(false);
  });
  it('uses the group time zone, not UTC: Saturday 9 PM Eastern is already Sunday in UTC', () => {
    const iso = at('2026-12-12', '21:00');
    expect(iso.startsWith('2026-12-13')).toBe(true);
    expect(isUsualDay(iso, TZ)).toBe(false);
  });
  it('a Tuesday 9 PM Eastern game is still Tuesday (Wednesday in UTC)', () => {
    const iso = at('2026-12-08', '21:00');
    expect(iso.startsWith('2026-12-09')).toBe(true);
    expect(isUsualDay(iso, TZ)).toBe(true);
  });
  it('the November clock change week (Sun Nov 1, 2026) keeps the right weekday', () => {
    expect(isUsualDay(at('2026-10-31', '12:00'), TZ)).toBe(false); // Sat, still daylight time
    expect(isUsualDay(at('2026-11-01', '10:00'), TZ)).toBe(false); // Sun, standard time
    expect(isUsualDay(at('2026-11-03', '19:00'), TZ)).toBe(true); // Tue
    expect(isUsualDay(at('2026-11-05', '19:00'), TZ)).toBe(true); // Thu
  });
});
