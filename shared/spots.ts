// One court, any number from 4 up. Fewer than 4 means the game does not happen.
// Zip 113: no Max players cap and no waitlist. Everyone who taps I'm in is simply
// in, up to the database's own limit (12, MAX_PLAYERS_LIMIT).

export const MIN_PLAYERS = 4;
export const DEFAULT_MAX_PLAYERS = 10;
/** The most one game can hold (the database's trigger from migration 0013). */
export const MAX_PLAYERS_LIMIT = 12;

/** Spots someone could still take before the game is full. */
export function openSpots(confirmed: number, maxPlayers: number): number {
  return Math.max(0, maxPlayers - confirmed);
}

/** How many more are needed to reach 4. */
export function playersNeeded(confirmed: number): number {
  return Math.max(0, MIN_PLAYERS - confirmed);
}

/** The count on a session card: "3 of 4 in", "5 in", "10 in, full". */
export function countText(confirmed: number, maxPlayers: number): string {
  if (confirmed < MIN_PLAYERS) return `${confirmed} of ${MIN_PLAYERS} in`;
  if (confirmed >= maxPlayers) return `${confirmed} in, full`;
  return `${confirmed} in`;
}
