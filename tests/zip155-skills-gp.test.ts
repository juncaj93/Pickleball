import { describe, expect, it } from 'vitest';
import { gpWithTournaments } from '../shared/skills';

// Zip 155: History > Skills GP = games played all time + 1 per finalized tournament played.
describe('zip 155: Skills GP counts tournaments', () => {
  it('adds one per finalized tournament, once each', () => {
    expect(gpWithTournaments(12, [{ tournamentId: 'a' }])).toBe(13);
    expect(gpWithTournaments(12, [{ tournamentId: 'a' }, { tournamentId: 'b' }, { tournamentId: 'a' }])).toBe(14);
  });
  it('no tournaments leaves the number alone', () => {
    expect(gpWithTournaments(7, [])).toBe(7);
    expect(gpWithTournaments(7, undefined)).toBe(7);
    expect(gpWithTournaments(0, undefined)).toBe(0);
  });
});
