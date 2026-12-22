// Zip 179: how SQL counts the guests packed into session_players.guest_name (shared/guestSpot.ts says how they are written). `x` is an alias.
// Kept on its own so credit.ts, lateFees.ts and guestSpot.ts can all use it. One guest, stored the old way, counts exactly as it always did.

const marks = (x: string, mark: string) => `(LENGTH(${x}.guest_name) - LENGTH(REPLACE(${x}.guest_name, '${mark}', '')))`;
const lines = (x: string) => `(1 + LENGTH(${x}.guest_name) - LENGTH(REPLACE(${x}.guest_name, CHAR(10), '')))`;

/** Guests in on this seat (its host's own status is the caller's business). */
export const GUESTS_IN = (x: string) => `(CASE WHEN ${x}.guest_name IS NOT NULL AND ${x}.guest_status = 'confirmed' THEN ${lines(x)} - ${marks(x, '!')} - ${marks(x, '~')} ELSE 0 END)`;

/** Guest spots of this seat still owed (removed late, or left late with the host). */
export const GUESTS_OWED = (x: string) =>
  `(CASE WHEN ${x}.guest_name IS NULL THEN 0 WHEN ${x}.guest_status = 'late' THEN ${lines(x)} - ${marks(x, '~')} WHEN ${x}.guest_status = 'confirmed' THEN ${marks(x, '!')} ELSE 0 END)`;

/** How many shares a seat that is in pays for: shared/guestSpot.ts seatUnits. */
export const SEAT_UNITS = (x: string) =>
  `(1 + CASE WHEN ${x}.guest_name IS NULL OR COALESCE(${x}.guest_played, 1) = 0 THEN 0 ELSE ${GUESTS_IN(x)} + CASE WHEN ${x}.status = 'confirmed' THEN ${GUESTS_OWED(x)} ELSE 0 END - CASE WHEN ${x}.guest_status IN ('confirmed', 'late') THEN ${marks(x, '#')} ELSE 0 END END)`;

/** A sub took one of this seat's owed spots at `now` (roster.ts guestHalfClear): the whole late mark of a single guest, or a `~` on one of several. */
export const GUEST_JUST_CLEARED = (x: string, now: string) =>
  `(${x}.guest_name IS NOT NULL AND ((${x}.guest_status IS NULL AND ${x}.guest_at = ${now}) OR (${x}.guest_status IS NOT NULL AND INSTR(${x}.guest_name, '~') > 0 AND ${x}.updated_at = ${now})))`;

/** A packed guest_name as SQL text. Only what a guest name can hold (shared/guestSpot.ts cleanGuestName) and the marks; anything else is refused. */
export function guestSqlText(value: string | null): string {
  if (value === null) return 'NULL';
  if (!/^[\p{L}\p{M} '’.\-\n!#$+~]+$/u.test(value)) throw new Error('unsafe guest name');
  return `'${value.replace(/'/g, "''")}'`;
}
