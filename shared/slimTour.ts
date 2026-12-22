// Zip 162 (🎾162.slim-card): the slim tournament row at the top of a player's Home. While the tournament is MORE THAN 7 DAYS away, the big
// ticket card (src/tournament/TournamentHome.tsx TicketCard) is replaced by ONE row: the name, "Tue, Jan 19 · 7:30 PM" and the big card's own
// main button. Inside the last 7 days, on the night and for results, the big card as before. One pure rule so the unit tests can read it.
//
// The button per state (the big card's main button, never a new one; no price on it, the Pay sheet carries the numbers):
//   not signed up, sign-up open             Sign up        the Sign up sheet
//   Pick your partner, no partner yet       Find a partner the Find a partner sheet
//   signed up, a spot to lock               Lock in        Lock my spot (credit first, then the Pay sheet)
//   every spot taken, not in line           Join standby   Join standby
//   on standby, not paid                    Hold my spot   Hold my spot
//   locked in                               Who's in       the Who's in sheet
//   signed up, tickets not open yet         Who's in       the Who's in sheet (the big card's gray "See who's signed up")
// No clear main button (waiting on a partner, sign-up closed or no date left, spot held, tickets closed, canceled, rescheduled, no date
// picked yet): null, the big card stays.
import { dayLong, type PlayerTournamentView, startLabel } from './tournament';
import { ticketStateOf } from './tournamentNudge';
import { startMsOf } from './tournamentTickets';

export type SlimAction = 'signup' | 'find' | 'lock' | 'join' | 'hold' | 'who';

export const SLIM_LABEL: Record<SlimAction, string> = {
  signup: 'Sign up',
  find: 'Find a partner',
  lock: 'Lock in',
  join: 'Join standby',
  hold: 'Hold my spot',
  who: 'Who’s in',
};

/** Zip 169: `verifying`: their I paid is being verified, so the row shows "Verifying payment" in the place of its button (`until`: the "Didn't pay?" link's last moment, ISO). */
export type SlimTour = { action: SlimAction; label: string; when: string; verifying?: { until: string | null } };

/** Zip 169: the verifying look of the slim row and the list row, from the player's own ticket. */
const verifyingOf = (t: PlayerTournamentView): SlimTour['verifying'] => (t.me && t.tickets?.mine?.verifying ? { until: t.tickets.mine.takeBackUntil ?? null } : undefined);

/** More than this before the start: the slim row. */
export const SLIM_AHEAD_MS = 7 * 86_400_000;

/** Zip 163: this far or more before the start, the tournament ALSO has a game-card row in the player's games list (mocks A and B). */
export const LIST_AHEAD_MS = 14 * 86_400_000;

/** The big card's main button for this state, or null when it has none the slim row can carry. */
export function slimActionOf(t: PlayerTournamentView): SlimAction | null {
  if (t.status !== 'date_picked' && t.status !== 'tickets') return null;
  const k = t.tickets ?? null;
  if (!t.me) {
    if (t.openDates.length === 0) return null;
    if (t.status === 'tickets' && k?.closed) return null;
    return 'signup';
  }
  const s = ticketStateOf(t);
  // Pick your partner on the list with no partner yet (the big card's partner row; same condition).
  const pState = t.partner && !t.partner.locked ? t.partner.state : null;
  if ((pState === 'open' || pState === 'asked') && (!s || s === 'in') && !(k && k.closed && s !== 'in')) return pState === 'open' ? 'find' : null;
  if (s && k) {
    if (s === 'lock') return 'lock';
    if (s === 'full') return 'join';
    if (s === 'in') return 'who';
    if (s === 'line') {
      const held = k.saved ? k.saved.held : !!k.mine && k.mine.creditCents + k.mine.paidCents + k.mine.claimCents >= k.priceCents;
      const hold = !held && !k.closed && !(k.mine && k.mine.claimCents > 0);
      return hold ? 'hold' : null;
    }
    return null;
  }
  // On the list before tickets open: the big card's main button is the gray Who's in ("See who's signed up").
  return t.status === 'date_picked' || !k ? 'who' : null;
}

/** The slim row for this player now, or null for the big card. */
export function slimTourOf(t: PlayerTournamentView, nowMs: number, tz: string): SlimTour | null {
  if (t.day?.today || t.reveal || t.results) return null;
  if (!t.finalDate || startMsOf(t.finalDate, t.start, tz) - nowMs <= SLIM_AHEAD_MS) return null;
  const action = slimActionOf(t);
  if (!action) return null;
  return { action, label: SLIM_LABEL[action], when: `${dayLong(t.finalDate!)} · ${startLabel(t.start)}`, ...(verifyingOf(t) ? { verifying: verifyingOf(t) } : {}) };
}

/**
 * Zip 163 (mocks A and B): the tournament's row in the player's games list, on its date, while it is 14 or more days away. Only with the
 * pinned slim row (same button, same action); never canceled or finished (the slim row already rules those out). 8 to 13 days: the slim row
 * only; within 7 days: the big card only. `at`: the start as an ISO time, for its place in the list.
 */
export function listTourOf(t: PlayerTournamentView, nowMs: number, tz: string): (SlimTour & { at: string }) | null {
  if (!t.finalDate || t.status === 'canceled' || t.status === 'ended' || t.results) return null;
  const startMs = startMsOf(t.finalDate, t.start, tz);
  if (startMs - nowMs < LIST_AHEAD_MS) return null;
  const slim = slimTourOf(t, nowMs, tz);
  return slim ? { ...slim, at: new Date(startMs).toISOString() } : null;
}
