// Zip 135 (🎾135.points, Alex Dec 6): the Americano ranking in plain words, one place for every screen that spells it out (the organizer's
// Standings sheet on the night, the End card, History). The order itself is shared/americanoSchedule.ts pointsTable; these words follow it.
// Small on purpose: the organizer's screens import it without pulling in the schedule.

/** The rule in words. `uneven`: players have played different numbers of games, so the table compares averages per game. */
export function americanoRuleWords(uneven: boolean): string {
  return uneven
    ? 'Most points per game (players played different numbers of games). Tiebreakers: point differential per game, then share of games won.'
    : 'Most total points. Tiebreakers: point differential, then wins.';
}

/** Players level on every rule at the end of the night (the organizer's Tied card). */
export const AMERICANO_TIED_WORDS = 'Same points, point differential and wins. Settle it on the court.';

/** Game counts differ between the rows ("2-1" and "1-1"), from the W-L the standings show. */
export function recordsUneven(records: readonly string[]): boolean {
  const counts = records.map((r) => r.split('-').reduce((s, x) => s + (Number(x) || 0), 0));
  return new Set(counts).size > 1;
}
