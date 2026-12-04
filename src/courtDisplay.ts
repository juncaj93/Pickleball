// How a game whose court is not booked looks to a player. Display only: nothing
// here is sent to the server or changes a record, an amount, credit or a refund.
//
// We expect to get a court, so until one is booked such a game works like any
// other game: "Court not booked", "I'm in" / "You're in" with Drop out, and no
// money prompts (nobody pays before a court is booked; credit used at sign-up
// still shows as "Paid with credit" or "Credit $3 used"). There is no waitlist
// (Zip 113). Once the court is booked the game shows its normal look, pay prompts
// included; booked and later changed back to not booked, they go away again.
// Someone who already paid stays paid and still sees it.
//
// "Ask for payment on every game" (PAY_ALWAYS, `g.payAlways`, server/payAlways.ts): when it is on, the money
// prompts stay on a game with no court booked too: "$14 due", Pay, I paid, part credit, exactly as on a booked
// game. Only the money is kept; the court words, counts and seats above work the same either way. A standby seat
// still owes nothing (the server never asks a seat that is not in to pay).

import type { GroupView, PlayerSessionView } from '../shared/api';
import { courtStatus } from '../shared/court';
import { countText } from '../shared/spots';

/** The court is not booked (and the game is still on): not yet, or booking not open (Zip 86: no court waitlist any more). */
export function isNoCourt(s: PlayerSessionView): boolean {
  const kind = courtStatus(s).kind;
  return kind === 'needs' || kind === 'later';
}

/** People in, as players see it: 0 when the only one in is the organizer's own auto-in seat (Zip 121b). */
const inCount = (s: PlayerSessionView) => (s.soloOrganizer ? 0 : s.confirmed.length);

/** One game, shown the normal way when its court is not booked. Other games are returned as they are. */
function plainGame(s: PlayerSessionView, maxPlayers: number, payAlways = false): PlayerSessionView {
  if (!isNoCourt(s)) return s;
  const mine = s.mine
    ? {
        ...s.mine,
        // No Pay before a court is booked. A payment that is already recorded stays and shows, and so does credit
        // already used on the seat ("Credit $3 used"). Credit they can still use stays usable (Alex, Oct 31: a
        // player with an unpaid seat and credit always has a way to use it): "Use $14 credit".
        // With "Ask for payment on every game" on, what they owe stays and shows, as on a booked game.
        ...(s.mine.paymentStatus === 'paid' || payAlways ? {} : { oweCents: 0, paidEarlierCents: 0 }),
      }
    : s.mine;
  return {
    ...s,
    // Zip 121b only-me rule: the organizer's auto-in seat alone counts as nobody in (the server sends soloOrganizer).
    countText: countText(inCount(s), Number.POSITIVE_INFINITY),
    openSpots: s.canceled || s.started ? 0 : Math.max(0, maxPlayers - s.confirmed.length),
    // The old third value must not leave a different look behind: to players it is plain Not booked.
    bookingStatus: s.bookingStatus === 'unavailable' ? 'needs_booking' : s.bookingStatus,
    mine,
  };
}

/** The player's data with every game that has no court booked drawn as a normal game (money prompts kept when `payAlways` is on). */
export function courtDisplay(g: GroupView): GroupView {
  const noCourt = new Set(g.sessions.filter(isNoCourt).map((s) => s.id));
  if (noCourt.size === 0) return g;
  const payAlways = !!g.payAlways;
  const sessions = g.sessions.map((s) => plainGame(s, g.group.maxPlayers, payAlways));
  const suggested = g.suggestion && noCourt.has(g.suggestion.sessionId) ? sessions.find((s) => s.id === g.suggestion!.sessionId) : null;
  return {
    ...g,
    sessions,
    // The game-day Pay card: kept for a game with no court booked only while "Ask for payment on every game" is on.
    payDue: payAlways ? g.payDue : g.payDue.filter((o) => !noCourt.has(o.sessionId)),
    owed: payAlways ? g.owed : g.owed.filter((o) => !noCourt.has(o.sessionId)),
    suggestion:
      g.suggestion && suggested
        ? { ...g.suggestion, confirmedCount: inCount(suggested), noCourt: true }
        : g.suggestion,
  };
}

