// Zip 80 (🎾80.leftovers, Alex): a regular game scheduled on the same date as a finalized tournament. The organizer's Home shows one alert card,
// (Zip 161 words) "A game is also on Tue Dec 1. Cancel it?", with Cancel game (the usual cancel flow) and the card's X. Nothing for players. Worked out
// on the organizer's phone from the dashboard it already has (the games and the tournament): no new database read, no new switch (it rides
// Tournaments, like every tournament zip since 57).
import { localParts } from './time';
import { dayLong } from './tournament';

/** The Eastern calendar day ("2026-12-01") a game starts on. */
export function gameDayKey(startsAt: string, tz: string): string {
  const p = localParts(Date.parse(startsAt), tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * The regular games that clash: not canceled, starting on the tournament's date, while the tournament's date is final (tickets open) and its
 * night has not been played yet (`todayKey` is the organizer's today, Eastern).
 */
export function clashingGames<G extends { id: string; startsAt: string; canceled: boolean }>(
  games: readonly G[],
  t: { status: string; finalDate: string | null } | null | undefined,
  tz: string,
  todayKey: string,
): G[] {
  if (!t || t.status !== 'tickets' || !t.finalDate || t.finalDate < todayKey) return [];
  return games.filter((g) => !g.canceled && gameDayKey(g.startsAt, tz) === t.finalDate);
}

/** Zip 161 (Alex): "A game is also on Tue Jan 19. Cancel it?" (two games that day: "2 games are also on ... Cancel them?"). Was Zip 80's
 *  "Tue Dec 1 has a regular game and The Cold Open." */
export function clashWords(dayKey: string, count = 1): string {
  const day = dayLong(dayKey).replace(',', '');
  return count === 1 ? `A game is also on ${day}. Cancel it?` : `${count} games are also on ${day}. Cancel them?`;
}
