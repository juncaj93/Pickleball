// Zip 121b, the only-me rule (Alex, Fri Dec 4), narrowed by Zip 141 (Alex, Tue Dec 8).
//
// ONE COUNT RULE (Zip 141): everyone actually in a game counts as a head, everywhere: the organizer's own seat (also his auto-in seat), every
// player, and his guest or a player's guest (a guest was already a head, Zip 42). `inHeads` is the one count: player cards, the "needs N more"
// alert card and its balls, the admin cards, Telegram alerts (last call, follow-up, no court yet, drop, guest removed, the cancel warnings),
// the night-before text link and Second Chance all read it. Nobody ever sees "needs 4 more" while a name is in. (Zip 121b counted a game with
// only his seat as 0 in all of those, so a player saw "Sat 12 PM needs 4 more" over a card that showed "Alex" in it.)
//
// What stays of the only-me rule is MONEY ONLY, while auto-in is on (the CourtReserve sync's switch, server/autoIn.ts): a game where the
// organizer's own seat is the only one in has no money in it, so Hide from list stays allowed, it asks no "Did you guys play?" / Finalize,
// the Money page calls it not played and it has no Court row. `onlyOrganizerIn` is that question; it never changes a count. Auto-in off:
// `soloId` is null and the question is always no (exactly main's).
import { guestIn, headCount } from './guestSpot';

type Seat = Parameters<typeof headCount>[0][number] & { player_id: string };

/** Money only (Hide from list, Finalize ask, Money's played state, the Court row): is the organizer's own seat (no guest) the only one in?
 *  `soloId`: the organizer's player id while auto-in is on, else null. Never use it to change a count (Zip 141). */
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

/** Zip 141: THE count of who is in a game: every confirmed seat, the organizer's included, plus each guest in. */
export function inHeads(rows: readonly Seat[]): number {
  return headCount(rows as Seat[]);
}
