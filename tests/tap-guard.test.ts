// Zip 35 Part B: the fast-tap guard's rule (shared/tapGuard.ts).
import { describe, expect, it } from 'vitest';
import { dropThisTap, type TapFacts } from '../shared/tapGuard';

const base: TapFacts = { hasPrev: true, same: false, close: true, prevGoneOrMoved: false, textField: false };
const on = (o: Partial<TapFacts> = {}) => dropThisTap({ ...base, ...o });

describe('the rule', () => {
  it('the same button twice, fast: the second is dropped', () => {
    expect(on({ same: true })).toBe(true);
  });
  it('two buttons side by side, both still in place: both work (Hide from list, then Hide it)', () => {
    expect(on({ same: false, prevGoneOrMoved: false })).toBe(false);
  });
  it('another button tapped within 0.2 s, even though the first one stayed put (a sheet opened under the finger): dropped; after 0.2 s it goes through', () => {
    expect(on({ same: false, prevGoneOrMoved: false, quick: true })).toBe(true);
    expect(on({ same: false, prevGoneOrMoved: false, quick: false })).toBe(false);
  });
  it('another button after the first one was replaced or slid away (a double tap on I paid or Mark paid): dropped', () => {
    expect(on({ same: false, prevGoneOrMoved: true })).toBe(true);
  });
  it('a tap after the window (slow, or far away) is never dropped', () => {
    expect(on({ same: true, close: false })).toBe(false);
    expect(on({ same: false, close: false, prevGoneOrMoved: true })).toBe(false);
  });
  it('the first tap is never dropped', () => {
    expect(on({ hasPrev: false, same: true })).toBe(false);
  });
  it('a text box is never a tap to drop (double-clicking a word)', () => {
    expect(on({ same: true, textField: true })).toBe(false);
  });
  it('a label and the switch the browser clicks for it are ONE tap: never dropped as a repeat', () => {
    expect(on({ same: false, pair: true, prevGoneOrMoved: true })).toBe(false);
    expect(on({ same: true, pair: true })).toBe(false);
  });
});
