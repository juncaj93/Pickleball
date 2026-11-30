/**
 * Zip 108 (🎾108.badges): the green number on the History tab. How many Activity entries someone other than the organizer made since this
 * phone last left History (the same "last seen" History's NEW group uses, kept per phone under HISTORY_SEEN_KEY), capped so the server never
 * counts past what the badge can show.
 *
 * The phone sends its last-seen time with the dashboard call it already makes (`?seen=`); the server adds ONE capped count to the dashboard's
 * shared trip and answers `historyNew` (0 to HISTORY_BADGE_CAP) and `historySeen` (the time it counted from, so a phone can tell an answer
 * counted before it last opened History from a fresh one).
 */

/** The count stops here: 10 means "more than 9", drawn as "9+". */
export const HISTORY_BADGE_CAP = 10;

/** At most this many of the newest entries since last seen are looked at (the count stays cheap however long a phone stayed away). */
export const HISTORY_BADGE_SCAN = 200;

/** The query parameter the dashboard call carries. */
export const HISTORY_SEEN_PARAM = 'seen';

/**
 * A last-seen time from a phone, made safe for the server: a real time, written the way the activity log writes its own times (ISO, UTC, ms),
 * so a plain string comparison in SQL is a time comparison. Anything else: null (no count, no badge).
 */
export function cleanSeen(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || raw.length < 10 || raw.length > 40) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

/** What the badge says: nothing at 0, the number up to 9, "9+" past it. */
export function historyBadgeText(n: number | undefined): string | null {
  if (!n || n <= 0) return null;
  return n > 9 ? '9+' : String(n);
}

/** What a screen reader hears after the number: "3 new in History" (the number itself is read first). */
export function historyBadgeSpoken(n: number): string {
  return n > 9 ? 'More than 9 new in History' : `${n} new in History`;
}
