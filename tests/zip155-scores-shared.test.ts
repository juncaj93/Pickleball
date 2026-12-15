import { describe, expect, it } from 'vitest';
import { americanoScoreProblem, americanoSideMax } from '../shared/scores';

// Zip 155: the screens' limits for Americano scores. Each side 0 to 11, never both 11.
describe('zip 155: Americano limits', () => {
  it('a side can reach 11, or 10 when the other side is at 11', () => {
    expect(americanoSideMax(0)).toBe(11);
    expect(americanoSideMax(10)).toBe(11);
    expect(americanoSideMax(11)).toBe(10);
    expect(americanoSideMax(15)).toBe(10); // an old score past 11 never lets the other side reach 11
  });
  it('anything above 11 is a problem, 11-10 and 0-0 shapes are not', () => {
    expect(americanoScoreProblem(12, 3)).toContain('stop at 11');
    expect(americanoScoreProblem(2, 30)).toContain('stop at 11');
    expect(americanoScoreProblem(11, 10)).toBeNull();
    expect(americanoScoreProblem(0, 11)).toBeNull();
  });
});
