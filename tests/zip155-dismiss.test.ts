import { describe, expect, it } from 'vitest';
import { confirmAlertKey, confirmAlertSig, isAlertDismissed, owedAlertKey, owedAlertSig, parseDismissals } from '../src/pages/admin/alertDismissCore';
import { todoClosed } from '../src/pages/admin/todo';

// Zip 155: the X on admin Home alert cards. The rule: gone until the situation (its signature) changes.
describe('zip 155: alert signatures', () => {
  const A = '2026-11-10T00:30:00.000Z';
  it('the same people and time: still dismissed; one more person, or a moved game: back', () => {
    const d = { [owedAlertKey('g1')]: owedAlertSig(A, ['p2', 'p1']) };
    expect(isAlertDismissed(d, owedAlertKey('g1'), owedAlertSig(A, ['p1', 'p2']))).toBe(true);
    expect(isAlertDismissed(d, owedAlertKey('g1'), owedAlertSig(A, ['p1', 'p2', 'p3']))).toBe(false);
    expect(isAlertDismissed(d, owedAlertKey('g1'), owedAlertSig(A, ['p1']))).toBe(false);
    expect(isAlertDismissed(d, owedAlertKey('g1'), owedAlertSig('2026-11-10T01:00:00.000Z', ['p1', 'p2']))).toBe(false);
    expect(isAlertDismissed(d, owedAlertKey('g2'), owedAlertSig(A, ['p1', 'p2']))).toBe(false);
  });
  it('the confirm line: a different time change or different people waiting shows it again', () => {
    const d = { [confirmAlertKey('g1')]: confirmAlertSig(A, ['p1']) };
    expect(isAlertDismissed(d, confirmAlertKey('g1'), confirmAlertSig(A, ['p1']))).toBe(true);
    expect(isAlertDismissed(d, confirmAlertKey('g1'), confirmAlertSig('2026-11-10T01:00:00.000Z', ['p1']))).toBe(false);
    expect(isAlertDismissed(d, confirmAlertKey('g1'), confirmAlertSig(A, ['p1', 'p2']))).toBe(false);
    // The money card and the confirm line never share a key.
    expect(isAlertDismissed(d, owedAlertKey('g1'), confirmAlertSig(A, ['p1']))).toBe(false);
  });
  it('bad storage reads as nothing dismissed', () => {
    expect(parseDismissals(null)).toEqual({});
    expect(parseDismissals('{nope')).toEqual({});
    expect(parseDismissals('[1,2]')).toEqual({});
    expect(parseDismissals('{"a":"x","b":3}')).toEqual({ a: 'x' });
  });
  it('the red number: a game is only out of it when every game in the item is dismissed in its current situation', () => {
    const closed = (list: unknown[], d: Record<string, string>) => todoClosed({ kind: 'owed', rows: list } as never, d);
    const rows = [
      { session: { id: 'g1', startsAt: A }, playerId: 'p1' },
      { session: { id: 'g1', startsAt: A }, playerId: 'p2' },
      { session: { id: 'g2', startsAt: A }, playerId: 'p3' },
    ];
    const g1 = { [owedAlertKey('g1')]: owedAlertSig(A, ['p1', 'p2']) };
    expect(closed(rows, g1)).toBe(false);
    expect(closed(rows, { ...g1, [owedAlertKey('g2')]: owedAlertSig(A, ['p3']) })).toBe(true);
    expect(closed(rows, { ...g1, [owedAlertKey('g2')]: owedAlertSig(A, ['p3', 'p4']) })).toBe(false);
    expect(closed([], {})).toBe(false);
  });
});
