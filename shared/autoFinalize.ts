// Zip 188 "Auto finalize": a game nobody touched finalizes itself at 12:00 noon Eastern the day after it, exactly like "Everyone played".
// One rule for both sides that ask (the clock that does it, server/autoFinalize.ts, and the line on the Finalize card), so the card never
// promises what the clock will not do. Off, or for a game that ended before the switch went on: nothing, everywhere.
import { guestsInOf, type GuestCols } from './guestSpot';
import { dayAt } from './tasks';

/** The Settings row's task and the kill switch (missing means allowed, so no Cloudflare variable is needed). */
export const AUTO_FINALIZE = { task: 'auto_finalize_on', env: 'AUTO_FINALIZE', name: 'Auto finalize' } as const;
export const autoFinalizeAllowed = (flag: string | undefined | null): boolean => (flag ?? 'on').trim().toLowerCase() !== 'off';

/** On the game's own task_log row: this finalize was the clock's (its time is the game's finalized_at). */
export const AUTO_DONE_TASK = 'auto_finalized';
/** On the game's own task_log row: Edit players was opened at this time, so the clock waits. */
export const AUTO_HOLD_TASK = 'auto_finalize_hold';

/** Fewer than this many in: Alex chooses Cancel or Finalize anyway. */
export const AUTO_MIN_IN = 4;
/** Edit players open: the clock waits this long, then goes on (a phone left on the sheet never blocks a game for good). */
export const AUTO_HOLD_MS = 30 * 60_000;
/** Something about the game changed after noon (a payment confirmed, a player added): a moment for the rest of that edit. */
export const AUTO_SETTLE_MS = 15 * 60_000;
/** The clock looks back this far. A game still waiting after that is Alex's to finalize. */
export const AUTO_LOOK_BACK_MS = 8 * 86_400_000;

/** 12:00 noon on the wall clock, the day after the date the game STARTED on (a game past midnight still belongs to its own night). */
export const autoNoonMs = (startsAt: string, tz: string): number => dayAt(startsAt, tz, 1, 12);

export interface AutoGame {
  starts_at: string;
  ends_at: string;
  status: string;
  booking_status: string;
  finalized_at: string | null;
  updated_at: string;
}
export interface AutoSeat extends GuestCols {
  player_id: string;
  status: string;
  payment_status: string;
  self_paid_at: string | null;
  refunded_at: string | null;
  updated_at?: string;
}
export interface AutoMarks {
  /** The game was finalized before (its price lock is there), so someone reopened it: it is Alex's now. */
  finalizedBefore: boolean;
  /** "Yes, we played" was tapped, at this time. */
  playedAt: string | null;
  /** Edit players was opened, at this time. */
  heldAt: string | null;
}

export type AutoState =
  /** Not a game that finalizes itself (or not any more). */
  | { is: 'no' }
  /** An I paid waits for Alex: these players' ids. */
  | { is: 'claims'; players: string[] }
  /** It will, at this time (in the past: only a moment left to wait). */
  | { is: 'wait'; noonMs: number }
  | { is: 'due' };

/** An "I paid" Alex has not confirmed, on any seat of the game (one that dropped out too). His own seat never pays. */
export const unconfirmedSeats = <T extends AutoSeat>(seats: T[], organizerId: string | null): T[] =>
  seats.filter((r) => r.player_id !== organizerId && r.payment_status === 'paid' && !r.refunded_at && !!r.self_paid_at);

/** Everyone in, guests and Alex counted: the number the Finalize card shows. */
export const headsIn = (seats: AutoSeat[]): number => seats.reduce((n, r) => (r.status === 'confirmed' ? n + 1 + guestsInOf(r).length : n), 0);

const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/** `onSince`: when the switch went on, or null while it is off. */
export function autoState(g: AutoGame, seats: AutoSeat[], marks: AutoMarks, organizerId: string | null, onSince: string | null, nowMs: number, tz: string): AutoState {
  const no: AutoState = { is: 'no' };
  const ended = Date.parse(g.ends_at);
  if (!onSince || g.status === 'canceled' || g.finalized_at || nowMs < ended || marks.finalizedBefore) return no;
  // No backfill: only games that end after the switch went on.
  if (!(ended > Date.parse(onSince)) || nowMs - ended >= AUTO_LOOK_BACK_MS) return no;
  // A game that was never booked is asked "Did you guys play?" first.
  if (g.booking_status !== 'booked' && !marks.playedAt) return no;
  if (headsIn(seats) < AUTO_MIN_IN) return no;
  const claims = unconfirmedSeats(seats, organizerId);
  if (claims.length) return { is: 'claims', players: claims.map((r) => r.player_id) };
  const noonMs = autoNoonMs(g.starts_at, tz);
  if (nowMs < noonMs || nowMs - ms(marks.heldAt) < AUTO_HOLD_MS) return { is: 'wait', noonMs };
  const touched = Math.max(ms(g.updated_at), ms(marks.playedAt), ...seats.map((r) => ms(r.updated_at)));
  return nowMs - touched < AUTO_SETTLE_MS ? { is: 'wait', noonMs } : { is: 'due' };
}
