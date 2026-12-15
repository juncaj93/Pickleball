import { describe, expect, it } from 'vitest';
import { recShown } from '../shared/levelCheck';

// Zip 155: the RECOMMENDED tag on Sign up step 1.
describe('zip 155: recShown', () => {
  it('no history + Rec set: shows', () => expect(recShown(350, null)).toBe(true));
  it('no history + no Rec: nothing', () => {
    expect(recShown(null, null)).toBe(false);
    expect(recShown(undefined, undefined)).toBe(false);
  });
  it('history + same Rec: nothing', () => expect(recShown(300, 300)).toBe(false));
  it('history + same Rec after an old 3.2 snaps to 3.0: nothing', () => expect(recShown(300, 320)).toBe(false));
  it('history + different Rec (higher or lower): shows', () => {
    expect(recShown(350, 300)).toBe(true);
    expect(recShown(250, 300)).toBe(true);
  });
});
