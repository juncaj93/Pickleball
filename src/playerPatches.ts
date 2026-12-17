// Instant taps (INSTANT_TAPS) on the PLAYER screen: what a tap whose result is certain will look like, drawn at once over the data the
// screen already has (src/instant.ts drops it again once the server's own data is on screen, or at once if the save failed). Only taps
// whose outcome is known before the server answers are here: no money amount is guessed. Where the server decides (I'm in on a full
// game, Use credit, a late drop), nothing is drawn ahead and the tapped button shows it is working instead.

import type { GroupView } from '../shared/api';
import { takeBackUntil } from '../shared/payCheck';

/** "I paid": the seat reads "Paid" (self-marked, waiting for the organizer), and the Pay card for that game goes away. */
export function iPaidPatch(sessionIds: string[], nowMs: number = Date.now()): (g: GroupView) => GroupView {
  const ids = new Set(sessionIds);
  // Zip 169: an I paid from a Venmo payer reads "Verifying payment" with its 5 minute "Didn't pay?" at once (the server sends the same; "Pays
  // another way" has neither, as before).
  const until = takeBackUntil(new Date(nowMs).toISOString());
  return (g) => ({
    ...g,
    sessions: g.sessions.map((s) =>
      ids.has(s.id) && s.mine
        ? { ...s, mine: { ...s.mine, paymentStatus: 'paid', selfPaid: true, oweCents: 0, ...(g.me?.paysAnotherWay === true || s.mine.paidWithCredit || !until ? {} : { verifying: true as const, takeBackUntil: until }) } }
        : s,
    ),
    payDue: g.payDue.filter((o) => !ids.has(o.sessionId)),
    owed: g.owed.filter((o) => !ids.has(o.sessionId)),
  });
}
