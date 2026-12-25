// Zip 197 (Alex, Dec 25): admin Home's week cards, and "every time has its minutes and AM or PM", everywhere.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withMinutes } from '../shared/activity';
import { clockLabel } from '../shared/bookingHours';
import { cardTime } from '../shared/time';
import { planRange, shortClock } from '../shared/tournament';
import { ballStep, opensDate, paidSlash } from '../src/crBadge';

const TZ = 'America/Detroit';
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('Zip 197: the balls on admin Home', () => {
  // Zip 198: 15 px balls.
  it('4 or fewer stand 9 px apart; 5 or more overlap and never pass 80 px', () => {
    for (const n of [1, 2, 3, 4]) expect(ballStep(n)).toBe(24);
    for (const n of [5, 6]) expect(ballStep(n)).toBe(13);
    expect(ballStep(10)).toBeCloseTo(65 / 9);
    for (let n = 1; n <= 40; n++) expect(15 + ballStep(n) * (n - 1)).toBeLessThanOrEqual(n <= 4 ? 87 : 80.001);
  });
});

describe('Zip 197: the buttons\' words', () => {
  it('"0/6" with no letters, and the short date booking opens', () => {
    expect(paidSlash(0, 6)).toBe('0/6');
    expect(paidSlash(11, 11)).toBe('11/11');
    expect(opensDate('2026-12-08T12:00:00.000Z', TZ)).toBe('12/8');
  });
});

describe('Zip 197: every time has minutes and AM or PM', () => {
  it('the game time, the tournament time, a range, the venue hours', () => {
    expect(cardTime('2026-12-27T22:00:00Z', '2026-12-28T00:00:00Z', TZ).start).toBe('5:00 PM');
    expect(shortClock(20 * 60)).toBe('8:00 PM');
    expect(planRange(19 * 60 + 30, 150)).toBe('7:30 to 10:00 PM');
    expect(planRange(11 * 60, 120)).toBe('11:00 AM to 1:00 PM');
    expect([0, 12 * 60, 24 * 60].map(clockLabel)).toEqual(['12:00 AM', '12:00 PM', '12:00 AM']);
  });
  it('History lines saved before this read the same way', () => {
    expect(withMinutes('7:30 to 10 PM')).toBe('7:30 to 10:00 PM');
    expect(withMinutes('8 to 10 PM')).toBe('8:00 to 10:00 PM');
    expect(withMinutes('11 AM to 1 PM')).toBe('11:00 AM to 1:00 PM');
    expect(withMinutes('Mon 7 PM')).toBe('Mon 7:00 PM');
    expect(withMinutes('Tue, Dec 8, 7:00 PM')).toBe('Tue, Dec 8, 7:00 PM');
  });
  it('no code strips ":00" off a time any more', () => {
    for (const p of ['shared/time.ts', 'shared/tournament.ts', 'shared/tournamentCard.ts', 'shared/tournamentNudge.ts', 'shared/earlyBird.ts', 'shared/earlyCreate.ts', 'server/earlyBird.ts', 'shared/venueHours.ts', 'src/pages/admin/CardR2.tsx', 'src/pages/admin/HomeRow.tsx', 'src/pages/admin/Tournament.tsx']) {
      expect(read(p), p).not.toMatch(/replace\((':00'|\/:00)/);
    }
  });
});
