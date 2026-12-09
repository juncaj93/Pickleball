// Zip 7 (Nov 2026): three display-only switches, each shipping OFF.
//  - TONIGHT_GLOW: the date tile on player cards and admin Home says TONIGHT (solid green band, the date badge glows) or TOMORROW (soft green band).
//  - COLOR_CLEANUP: one color system (green in/paid, amber owes, blue links and credit, purple texting only, gray neutral, red cancel/errors).
//  - PLAYER_CARDS_SIMPLE: player cards drop the court status words and dot; the calendar icon sits only next to "You're in".
// Nothing saved, charged or sent depends on any of them.

import { isTodayWord, playerDay } from './time';

/** The phone-only test switches: the page sends these headers when the phone opened the site with ?tonightglow=on, ?colorcleanup=on or ?playercards=on. */
export const TONIGHT_GLOW_HEADER = 'X-Tonight-Glow';
export const COLOR_CLEANUP_HEADER = 'X-Color-Cleanup';
export const PLAYER_CARDS_HEADER = 'X-Player-Cards';

/** A wrangler.toml kill switch: allowed unless it says "off". Who gets it is Settings' call. */
export function zip7Allowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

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
 * Two or more days out, canceled or started: none (the weekday shows). The organizer's tiles keep tileDay above (TOMORROW / TOM).
 */
export function playerTileDay(startsAtIso: string, tz: string, nowMs: number, open: boolean): TileDay {
  return tileDay(startsAtIso, tz, nowMs, open);
}
