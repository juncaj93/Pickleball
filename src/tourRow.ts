// Zip 163: where the tournament's row goes in the player's games list (src/pages/PlayerHome.tsx). Its own file so the unit tests can check it
// without the whole player screen. (Zip 161's rule, brought back with the row.)
import type { PlayerSessionView } from '../shared/api';

/** Zip 161 (Alex): the game rows with the tournament's row put in by time (before the first game that starts after it, else last). While
 *  More games is folded (some games are not showing), the row shows only when a showing game starts after it; a tournament past the last
 *  showing game waits for More games, then sits in date order. */
export function withTourRow<R extends { s: PlayerSessionView; leaving: boolean }, T extends { at: string }>(
  rows: R[],
  tour: T | null,
  folded = false,
): (({ tour: null; gi: number } & R) | { tour: T })[] {
  const out: (({ tour: null; gi: number } & R) | { tour: T })[] = rows.map((r, gi) => ({ ...r, tour: null, gi }));
  if (!tour) return out;
  const i = rows.findIndex((r) => Date.parse(r.s.startsAt) > Date.parse(tour.at));
  if (folded && i < 0) return out;
  out.splice(i < 0 ? out.length : i, 0, { tour });
  return out;
}
