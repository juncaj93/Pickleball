// The tournament's slim row in the player's week list (src/pages/PlayerHome.tsx): where it goes. Its own file (Zip 161) so the unit tests
// can check it without the whole player screen.
import type { PlayerSessionView } from '../shared/api';
/** The row's button (src/TourWeekRow.tsx TourRowAction, the same three). */
type TourRowAction = 'signup' | 'lock' | 'who';

export type TourRowItem = { at: string; day: string; name: string; sub: string; action: TourRowAction | null };

/** Zip 86: the game rows with the tournament's row put in by time (before the first game that starts after it, else last).
 *  Zip 99 (Alex): when the row would be the FIRST card in the list and the big tournament card is showing above it, the row is left out (the
 *  big card already says it). Its week heading then goes with it unless a game under it keeps it (the headings follow the cards listed).
 *  Zip 161 (Alex): while More games is folded (some games are not showing), the row shows only when a showing game starts after it; a
 *  tournament past the last showing game waits for More games, then sits in date order. */
export function withTourRow<R extends { s: PlayerSessionView; leaving: boolean }>(rows: R[], tour: TourRowItem | null, bigCard: boolean, folded = false): (({ tour: null; gi: number } & R) | { tour: TourRowItem })[] {
  const out: (({ tour: null; gi: number } & R) | { tour: TourRowItem })[] = rows.map((r, gi) => ({ ...r, tour: null, gi }));
  if (!tour) return out;
  const i = rows.findIndex((r) => Date.parse(r.s.startsAt) > Date.parse(tour.at));
  if (folded && i < 0) return out;
  if (bigCard && (i === 0 || rows.length === 0)) return out;
  out.splice(i < 0 ? out.length : i, 0, { tour });
  return out;
}
