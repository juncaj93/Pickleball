// Zip 12 (Nov 2026): speed fixes from the Zip 9c speed check.
//  - SPEED_FEWER_QUERIES (a Settings row): the server asks the database fewer times per screen (every feature switch in one read, the same
//    read never twice in one request). Nothing anyone sees changes: the answers are byte for byte the same (tests/speed-queries.test.ts).
//  - Load games at once, and the last screen this phone saw drawn at once with its buttons held (never money, phone numbers or anything
//    organizer-only on the player side). Both are simply how the site works since Zip 195.
// Not switched (they cannot be): built files keep for a year (public/_headers), and a smaller logo.png.

/** The phone-only test switch: the page sends this header when the phone opened the site with ?fewerqueries=on. */
export const SPEED_QUERIES_HEADER = 'X-Speed-Queries';
export const SPEED_QUERIES_LINK = 'fewerqueries';

/** A wrangler.toml kill switch: allowed unless it says "off". Who gets it is Settings' call. */
export function speedAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/**
 * The saved copy of the last screen is shown only while it is younger than this (Alex, Sat Nov 7: older than a few hours, show the normal
 * loading shimmer instead). Older copies are thrown away.
 */
export const LAST_SCREEN_MAX_AGE_MS = 3 * 3_600_000;
