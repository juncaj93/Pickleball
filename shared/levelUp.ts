// Zip 79 (🎾79.results skills): the level up's numbers (src/tournament/LevelUp.tsx draws it). Pure, so the tests check them.
import { levelLabel, levelShort } from './tournament';

/** The count starts this long after the card comes in. */
export const COUNT_FROM_MS = 400;
/** The count runs this long (the last tick lands at COUNT_FROM_MS + COUNT_MS: the mock's T = 1.8 s). */
export const COUNT_MS = 1400;
/** The whole thing, from the tap on Next. */
export const LEVEL_UP_MS = 3000;
/** Reduced motion: the final card stays this long. */
export const LEVEL_UP_CALM_MS = 1000;
/** At most this many ticks before the last (a big jump skips steps). */
const MOST_TICKS = 6;

/**
 * The numbers the count shows, from the previous level to the new one in 0.1 steps ("3.0", "3.1", ... "3.4"; the last one is the new level's
 * own label: 3.0 to 3.5 counts 3.0, 3.1, 3.2, 3.3, 3.4, 3.5). A jump of more than MOST_TICKS steps keeps the first, the last and evenly spread steps between.
 */
export function countSteps(from: number, to: number): string[] {
  const a = Math.round(Number(levelShort(from)) * 10);
  const b = Math.round(Number(levelShort(to)) * 10);
  const all: number[] = [];
  for (let x = a; x <= b; x++) all.push(x);
  if (all.length < 2) return [levelLabel(to)];
  let keep = all;
  if (all.length > MOST_TICKS + 1) {
    keep = Array.from({ length: MOST_TICKS + 1 }, (_, i) => all[Math.round((i * (all.length - 1)) / MOST_TICKS)]);
  }
  return keep.map((x, i) => (i === keep.length - 1 ? levelLabel(to) : (x / 10).toFixed(1)));
}

/** When each tick lands (ms after the overlay starts): the gaps shrink, so the ticks speed up; the last lands at COUNT_FROM_MS + COUNT_MS. */
export function tickTimes(n: number): number[] {
  if (n <= 0) return [];
  const w = Array.from({ length: n }, (_, i) => n - i + 1);
  const sum = w.reduce((s, x) => s + x, 0);
  let at = COUNT_FROM_MS;
  return w.map((x) => (at += (COUNT_MS * x) / sum));
}


/**
 * Zip 127 (Alex, Dec 4; replaces Zip 126's "the previous level stays picked"): the level the Sign up sheet opens on.
 *   - Locked (a level picked once for this tournament): that level (the level step is skipped anyway).
 *   - A Rec that DIFFERS from the previous level (higher or lower): the Rec is preselected. The previous level keeps its gray PREVIOUS pill and
 *     one tap switches back.
 *   - No Rec, a Rec equal to the previous level, or no previous level (a first-timer): the previous level, or nothing.
 * `recommended` is the Rec the server sent (it only sends one that differs); the sheet checks it again.
 */
export function signupStartLevel(locked: number | null, previous: number | null, recommended: number | null): number | null {
  if (locked !== null) return locked;
  if (previous !== null && recommended !== null && recommended !== previous) return recommended;
  return previous;
}

/**
 * Zip 79 / Zip 127: Next on step 1 plays the level up when the level picked is HIGHER than the previous one, once per level reached in this
 * sheet (Back and Next again on the same level does not play it again; a higher one still does). The same moment whether the player tapped
 * the level or the sheet opened on it (a higher Rec). Tapping back to Previous, or a lower level: none.
 */
export function levelUpOnNext(previous: number | null, level: number | null, celebrated: number | null): { from: number; to: number } | null {
  if (previous === null || level === null || level <= previous) return null;
  if (celebrated !== null && level <= celebrated) return null;
  return { from: previous, to: level };
}
