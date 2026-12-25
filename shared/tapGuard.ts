// Zip 35 (Nov 2026): the tap guard. Both screens (player and organizer), look and feel only: nothing saved,
// priced or sent depends on it.
//
// THE PROBLEM. The page used to stop any click that lands within 400 ms and 24 px of the click before it, on a
// DIFFERENT button (src/InstantTaps.tsx). That protects a double tap whose second half lands on whatever slid under the finger. But it also
// dropped a real, fast tap on a neighbouring button: "Hide from list" opens a sheet whose "Hide it" is 23 px away.
//
// THE RULE. The guard drops a repeat tap on the SAME button (same element), and a tap on ANOTHER button only when (a) the button
// tapped just before is gone or has moved (the screen changed under the finger: the card was replaced, the row slid, the page scrolled), or
// (b) it comes within 0.2 seconds of the last tap (nobody aims at a new button that fast: it is the second half of a double tap landing on a
// sheet that just opened under the finger). A neighbour that is still where it was and is tapped after 0.2 seconds is a deliberate tap and
// goes through.

/** Two clicks are "a double tap" when the second comes within this many milliseconds and pixels of the first. */
export const DOUBLE_TAP_MS = 400;
export const DOUBLE_TAP_PX = 24;
/** A tap on another button sooner than this after the last tap is a double tap's second half, never a deliberate tap. */
export const REFLEX_MS = 200;
/** The button tapped before has "moved" when it sits this many pixels (or more) away from where it was at that tap. */
export const MOVED_PX = 6;

/** What the guard knows about the click it is looking at and the click before it. */
export interface TapFacts {
  /** There was a click before this one. */
  hasPrev: boolean;
  /** Both clicks are on the same control. Exactly the same element. */
  same: boolean;
  /** One click is on a label and the other on the switch inside it: the browser sends the second one itself for the first, so it is ONE tap, never a repeat. */
  pair?: boolean;
  /** The second click came within DOUBLE_TAP_MS and DOUBLE_TAP_PX of the first. */
  close: boolean;
  /** This click came within REFLEX_MS of the click before it. */
  quick?: boolean;
  /** The button tapped before is no longer on the page, or sits MOVED_PX or more from where it was. */
  prevGoneOrMoved: boolean;
  /** This click is on a text box or a menu (typing and selecting: never a "tap" to drop). */
  textField: boolean;
}

/** Should this click be stopped before the page sees it? */
export function dropThisTap(f: TapFacts): boolean {
  if (!f.hasPrev || !f.close) return false;
  if (f.textField || f.pair) return false;
  if (f.same) return true; // the same button again, that fast
  return f.prevGoneOrMoved || !!f.quick; // another button: when the screen changed under the finger, or too fast to be aimed
}
