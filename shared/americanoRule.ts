// Zip 135 (🎾135.points, Alex Dec 6): the Americano ranking in plain words, one place for every screen that spells it out (the organizer's
// Standings sheet on the night, the End card, History). The order itself is shared/americanoSchedule.ts pointsTable; these words follow it.
// Small on purpose: the organizer's screens import it without pulling in the schedule.

/**
 * The rule in words. Zip 139 (Alex, Dec 8): one sentence whatever the game counts, because every Americano board now shows points per game
 * (shared/ppg.ts): "Ranked by points per game. Tiebreakers: point differential, then win percentage." The order itself is unchanged (Zip 135). `uneven`
 * (players played different numbers of games) is kept for the callers; it no longer changes the words.
 */
export const AMERICANO_RULE_WORDS = 'Ranked by points per game. Tiebreakers: point differential, then win percentage.';
export function americanoRuleWords(_uneven?: boolean): string {
  return AMERICANO_RULE_WORDS;
}

/** Players level on every rule at the end of the night (the organizer's Tied card). */
export const AMERICANO_TIED_WORDS = 'Same points per game, point differential and win percentage. Settle it on the court.';

/** Game counts differ between the rows ("2-1" and "1-1"), from the W-L the standings show. */
export function recordsUneven(records: readonly string[]): boolean {
  const counts = records.map((r) => r.split('-').reduce((s, x) => s + (Number(x) || 0), 0));
  return new Set(counts).size > 1;
}
