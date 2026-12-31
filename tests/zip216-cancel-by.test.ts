import { describe, expect, it } from 'vitest';
import { cancelByNeeded } from '../shared/newHome';

describe('Zip 216: admin Home hides "Cancel court by" once enough people are in', () => {
  it('1 court: shows at 4 or fewer, hidden at 5 or more', () => {
    expect([0, 1, 4].map((n) => cancelByNeeded(n, 1))).toEqual([true, true, true]);
    expect([5, 6, 12].map((n) => cancelByNeeded(n, 1))).toEqual([false, false, false]);
  });
  it('2 courts: shows at 8 or fewer, hidden at 9 or more', () => {
    expect([4, 5, 8].map((n) => cancelByNeeded(n, 2))).toEqual([true, true, true]);
    expect([9, 12].map((n) => cancelByNeeded(n, 2))).toEqual([false, false]);
  });
});
