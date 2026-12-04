// Zip 121b, the only-me rule (Alex, Fri Dec 4). While auto-in is on (the CourtReserve sync's switch, server/autoIn.ts), a game where the
// organizer's own seat is the ONLY one in counts as a game with nobody in: no money (Hide from list stays, no Finalize ask, no money card),
// 0 in every player-facing number, Second Chance and the cancel warnings. The game stays open and his seat, its price and every money rule
// stay exactly as they are. A second person in (or his guest) makes it a normal game with Finalize as usual. Auto-in off: `soloId` is null
// and every count is exactly main's.
import { guestIn, headCount } from './guestSpot';

type Seat = Parameters<typeof headCount>[0][number] & { player_id: string };

/** Is the organizer's own seat (no guest) the only one in? `soloId`: the organizer's player id while auto-in is on, else null. */
export function onlyOrganizerIn(rows: readonly Seat[], soloId: string | null | undefined): boolean {
  if (!soloId) return false;
  let mine = false;
  for (const r of rows) {
    if (r.status !== 'confirmed') continue;
    if (r.player_id !== soloId || guestIn(r)) return false;
    mine = true;
  }
  return mine;
}

/** headCount, except a game with only the organizer in counts 0 (the only-me rule). */
export function realHeads(rows: readonly Seat[], soloId: string | null | undefined): number {
  return onlyOrganizerIn(rows, soloId) ? 0 : headCount(rows as Seat[]);
}
