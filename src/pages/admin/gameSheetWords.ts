// The words on Zip 215's game menu sheet (GameSheet.tsx). No React here, so tests can use it.
import { formatShortDate, formatTime, isTodayWord, playerDay } from '../../../shared/time';

/** "Tonight, 8:00 PM" (or "Today, 1:00 PM") on the game's own day, else "Thu Jan 7, 8:00 PM". */
export function sheetTitle(startsAt: string, tz: string, nowMs: number): string {
  const time = formatTime(startsAt, tz);
  const { word } = playerDay(startsAt, tz, nowMs);
  if (isTodayWord(word)) return `${word === 'tonight' ? 'Tonight' : 'Today'}, ${time}`;
  return `${formatShortDate(startsAt, tz).replace(',', '')}, ${time}`;
}

/** "Missing Reese’s phone #", or "Missing 2 phone #s". Nobody missing: no line. */
export function missingLine(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return names.length === 1 ? `Missing ${names[0]}’s phone #` : `Missing ${names.length} phone #s`;
}
