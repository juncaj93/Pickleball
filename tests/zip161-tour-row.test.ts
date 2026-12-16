/* Zip 161 (Alex): the tournament's slim row in the player list (src/tourRow.ts withTourRow, used by src/pages/PlayerHome.tsx).
 * Folded (More games not opened): the row shows only when a showing game starts after it. Opened: the row sits in date order. */
import { describe, expect, it } from 'vitest';
import { withTourRow, type TourRowItem } from '../src/tourRow';

const game = (id: string, startsAt: string) => ({ s: { id, startsAt } as never, leaving: false });
const tour: TourRowItem = { at: '2027-01-20T00:30:00.000Z', day: '2027-01-19', name: 'The Americano Classic', sub: '7:30 to 10 PM', action: null };
const order = (list: ReturnType<typeof withTourRow>) => list.map((x) => (x.tour ? 'tour' : (x.s as { id: string }).id));

describe('Zip 161: the tournament row and More games', () => {
  const shown = [game('dec21', '2026-12-22T00:30:00.000Z'), game('dec22', '2026-12-23T00:30:00.000Z')];
  const all = [...shown, game('jan5', '2027-01-06T00:30:00.000Z'), game('jan26', '2027-01-27T00:30:00.000Z')];

  it('folded list: a tournament after the last showing game is hidden', () => {
    expect(order(withTourRow(shown, tour, true, true))).toEqual(['dec21', 'dec22']);
    expect(order(withTourRow(shown, tour, false, true))).toEqual(['dec21', 'dec22']);
  });
  it('opened list: the row sits in date order', () => {
    expect(order(withTourRow(all, tour, true, false))).toEqual(['dec21', 'dec22', 'jan5', 'tour', 'jan26']);
  });
  it('opened list with the tournament last: it shows at the end', () => {
    expect(order(withTourRow(all.slice(0, 3), tour, true, false))).toEqual(['dec21', 'dec22', 'jan5', 'tour']);
  });
  it('folded list: a tournament inside the showing games still shows', () => {
    const early: TourRowItem = { ...tour, at: '2026-12-22T12:00:00.000Z', day: '2026-12-22' };
    expect(order(withTourRow(shown, early, true, true))).toEqual(['dec21', 'tour', 'dec22']);
  });
  it('folded list with nothing showing: no row', () => {
    expect(order(withTourRow([], tour, false, true))).toEqual([]);
  });
  it('Zip 99 still holds: the row is left out when it would be first under the big card', () => {
    expect(order(withTourRow(all, { ...tour, at: '2026-12-20T00:30:00.000Z' }, true, false))).toEqual(['dec21', 'dec22', 'jan5', 'jan26']);
  });
});
