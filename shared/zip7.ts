// Zip 7 (Nov 2026): the TONIGHT and TMRW tags on the date tiles (player cards and admin Home).

import { isTodayWord, playerDay } from './time';

/** 'tonight' is the game-day state (glow, band color); the band's word is TONIGHT or TODAY by the start time (Zip 103, shared/time.ts sameDayTag). */
export type TileDay = 'tonight' | 'tomorrow' | null;

/**
 * Which tag a date tile wears: "tonight" when the game is on today's calendar date, "tomorrow" on the next date, else none.
 * Dates are read in the group's time zone (Eastern), so 11:59 PM and 12:01 AM land on the right side and the daylight saving
 * change days do not skew it. A canceled or already started game wears none (the caller passes `open`).
 */
export function tileDay(startsAtIso: string, tz: string, nowMs: number, open: boolean): TileDay {
  if (!open) return null;
  const word = playerDay(startsAtIso, tz, nowMs).word;
  return isTodayWord(word) ? 'tonight' : word === 'tomorrow' ? 'tomorrow' : null;
}

/**
 * Zip 145 (Alex): the PLAYER date tile's tag. A game today wears TONIGHT (or TODAY before 5 PM), a game tomorrow wears the soft green band
 * with the short word TMRW (short enough to clear the green check badge; Zip 111 had removed TOMORROW because the badge cut it off).
 * Two or more days out, canceled or started: none (the weekday shows). The organizer's tiles say the same word (Zip 184).
 */
export function playerTileDay(startsAtIso: string, tz: string, nowMs: number, open: boolean): TileDay {
  return tileDay(startsAtIso, tz, nowMs, open);
}
