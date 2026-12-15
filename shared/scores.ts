// Zip 72 (🎾72.scores): the small words of a game's score, shared by the players' tournament card (Locked doubles and Americano) and the
// organizer's night screen. Kept tiny and on its own so neither download pulls in the schedule file for it.

/** Highest score a side can enter (a game that runs on past 11, win by 2). The server refuses more (server/americanoDay.ts readPair). */
export const MAX_SCORE = 30;

/**
 * Zip 155: Americano games only. Each side is 0 to 11 and the two scores are never both 11 (no win by 2, so a tie at 11 is not a result).
 * Locked doubles and Pick your partner keep MAX_SCORE (30). Scores already saved above 11 are never touched by these helpers.
 */
export const AMERICANO_MAX = 11;
export const AMERICANO_CAP_NOTE = 'Americano games stop at 11, no win by 2.';
/** The highest this side can go right now, given the other side's score (10 when the other side already sits at 11). */
export const americanoSideMax = (other: number): number => (other >= AMERICANO_MAX ? AMERICANO_MAX - 1 : AMERICANO_MAX);
/** Why an Americano pair of scores is refused, in plain words; null when it is fine (equal scores are refused elsewhere). */
export function americanoScoreProblem(a: number, b: number): string | null {
  if (a > AMERICANO_MAX || b > AMERICANO_MAX) return `Americano games stop at ${AMERICANO_MAX}. Pick a score from 0 to ${AMERICANO_MAX}.`;
  return null;
}

/** "11–7" (en dash, the pictures' look): mine first. */
export const scorePair = (mine: number, theirs: number): string => `${mine}–${theirs}`;

/** A done game's tag in Your games / Your rounds: "Won 11–7", "Lost 7–11", or just "Won" / "Lost" for a result with no score. */
export const resultTag = (won: boolean, score?: { mine: number; theirs: number } | null): string =>
  `${won ? 'Won' : 'Lost'}${score ? ` ${scorePair(score.mine, score.theirs)}` : ''}`;

/**
 * Zip 78: what people read for a pool (12 or more players, two groups, one per court): pool A is the "Dink group" (Court 1), pool B
 * the "Drive group" (Court 2). `short`: just "Dink" / "Drive" where space is tight. The code keeps 'A' and 'B'.
 */
export function groupName(pool: string | null | undefined, short = false): string {
  const word = pool === 'B' ? 'Drive' : 'Dink';
  return short ? word : `${word} group`;
}

/** The point difference chip in Standings: "+4 pts", "0 pts", "−4 pts" (a real minus sign). */
export const diffLabel = (diff: number): string => (diff > 0 ? `+${diff} pts` : diff < 0 ? `−${-diff} pts` : '0 pts');

/**
 * A gentle check under the score sheet (Alex: validate a sensible winning score but never block an odd one; he can fix it). Null when the
 * score looks like a normal finish: the winner reached the game's length, won by 2, and only went past it by winning by exactly 2.
 * Equal scores are the one thing the sheet blocks (a game has a winner).
 */
export function scoreHint(a: number, b: number, playTo: number): string | null {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (hi === lo) return 'A game has a winner. Fix the score.';
  if (hi < playTo) return `Games are to ${playTo}. Fine if it ended early.`;
  if (hi - lo < 2) return 'A game is won by 2. Check the score.';
  if (hi > playTo && hi - lo !== 2) return `Past ${playTo}, a game ends 2 ahead. Check the score.`;
  return null;
}
