// Zip 195: the feature switches that were on for everyone and are simply how the site works now. Their Settings rows, private test links
// and wrangler.toml vars are gone, and so is the old side of each screen. (No money switch is here: those keep their rows.)
//
// The answers below still say `true` for each of them, for one reason: a page that was open before Zip 195 went live (or a phone that lands on
// an older build after a rollback) still asks. Nothing in this build reads them, except directLoad and the lastScreen pair, which the phone
// keeps next to its saved copy (src/lastScreen.ts, src/lastAdmin.ts).

/** In every organizer dashboard answer. */
export const RETIRED_ADMIN = {
  timeShift: true,
  adminV2: true,
  adminR2: true,
  adminR3: true,
  textsR2: true,
  instantTaps: true,
  tapGuardFix: true,
  tonightGlow: true,
  colorCleanup: true,
  playerCardsSimple: true,
  lastCallTexts: true,
  cardTimeButtons: true,
  alertCards: true,
  seatDots: true,
  gameDayCard: true,
  playersRedo: true,
  playersSheetRedo: true,
  swapButton: true,
  adminUndo: true,
  lastScreenAdmin: true,
} as const;

/** In every player answer. */
export const RETIRED_PLAYER = {
  timeShift: true,
  playerFix1: true,
  instantTaps: true,
  tapGuardFix: true,
  homeCollapse: true,
  tonightGlow: true,
  colorCleanup: true,
  playerCardsSimple: true,
  cardTimeButtons: true,
  alertCards: true,
  seatDots: true,
  gameDayCard: true,
  directLoad: true,
  lastScreen: true,
} as const;
