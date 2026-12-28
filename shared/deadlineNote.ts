// Zip 204 "Deadline notes": a short note beside Pay (or beside the Paid pill) on the player's own "You're in" card, so people pay, or say they're
// out, by 10:00 PM the night before. It changes nothing about who is charged: it only says what the late drop rule (shared/lateFees.ts) would do.
//
// The server says what a drop after the cutoff would leave this player owing (server/views.ts, the same sums as the Drop out popup). The words
// come from that, the clock and how many are in, here, so they follow instant taps and the calendar day without another request.

import { formatPrice } from './money';
import { lateCutoffWords } from './lateFees';
import { localParts } from './time';

export const DEADLINE_NOTES = { task: 'deadline_notes_on' } as const;

/** The phone-only test switch: the page sends this header when the phone opened the site with ?deadlinenotes=on. */
export const DEADLINE_NOTES_HEADER = 'X-Deadline-Notes';

/** The kill switch (a variable nobody sets today: missing = allowed). Who gets it is Settings' call. */
export function deadlineNotesAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** A note shows only this close to the start. */
export const NOTE_WITHIN_MS = 7 * 24 * 60 * 60 * 1000;

/** What the server says about this player's seat (never for the organizer; only with late fees on). */
export interface DeadlineInfo {
  /** 10:00 PM the night before the game. */
  cutoffAt: string;
  /** What all their seats leaving together after the cutoff would leave them owing, or keeping on the game. 0: a drop would cost nothing. */
  dropCents: number;
  /** They joined at or after the cutoff. */
  joinedLate: boolean;
}

/**
 * The note's lines, or null for no note. `heads` counts every taken seat, guests included. `paid` is the card showing the Paid pill;
 * false is the card showing Pay, and `owesCents` is then what this game still needs from them (the Pay button's amount, less any extra time).
 */
export function deadlineNote(o: { info: DeadlineInfo; startsAt: string; heads: number; paid: boolean; owesCents: number; nowMs: number; tz: string }): string[] | null {
  const { info, heads, paid, nowMs, tz } = o;
  const start = Date.parse(o.startsAt);
  if (start - nowMs > NOTE_WITHIN_MS) return null;
  const costs = info.dropCents > 0;
  if (nowMs >= Date.parse(info.cutoffAt)) {
    if (paid || heads <= 3) return null;
    // An amount only when it is the one they owe either way. A pair with 5 in owes $28 staying and $14 leaving: "please pay" (Alex's "5 or more").
    return ['Past deadline:', costs && !info.joinedLate && info.dropCents === o.owesCents ? `you still owe ${formatPrice(info.dropCents)}` : 'please pay'];
  }
  const day = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
  };
  const daysOut = day(start) - day(nowMs);
  if (daysOut >= 3) return paid ? null : ['Pay by', lateCutoffWords(info.cutoffAt, tz)];
  // "To avoid a charge" needs 3 or more in: with 1 or 2 the game is likely canceled.
  const warn = costs && heads >= 3;
  if (daysOut === 2) {
    if (warn) return paid ? ['Drop by tomorrow night', 'to avoid a charge'] : ['Pay or drop by', 'tomorrow night', 'to avoid a charge'];
    return paid ? null : ['Pay by', 'tomorrow night'];
  }
  // The night before, until 10:00 PM. 1 or 2 in: nothing (Alex will likely cancel, so nobody is pushed to pay).
  if (heads <= 2) return null;
  if (warn) return paid ? ['Drop by 10:00 PM', 'tonight to avoid', 'a charge'] : ['Pay or drop by', '10:00 PM tonight', 'to avoid a charge'];
  return paid ? null : ['Pay by', '10:00 PM tonight'];
}
