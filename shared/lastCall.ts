// "Last call texts" (LAST_CALL_TEXTS, Zip 8): the night-before last call text says what Alex's rules ask for.
//  - 4 or more in: a text for the WHOLE group chat (no recipients) asking if everyone is still in and if anyone else is in.
//  - 3 or fewer in: a group chat text "Only 3 in. We need 1 more or we cancel the court tonight." (Zip 131 wording).
// It replaces only the words of the Check-in and Need players texts (the same texts the night-before Telegram alert's direct
// link opens), and only on top of "Texts and alerts, round 2" (TEXTS_R2), which already opens both with no recipients.
// Off: the round 2 words exactly as before. Nothing is sent by the site; it only opens Messages with the words ready.
import { byWhen, dayWordR2, needPlayersTextR2, whenR2 } from './textsR2';
import { localParts } from './time';

/** The phone-only test switch: the organizer screen sends this header when the phone opened /admin?lastcall=on. */
export const LAST_CALL_HEADER = 'X-Last-Call';

/** The LAST_CALL_TEXTS kill switch (a wrangler.toml var): allowed unless it says "off". Who gets it is Settings' call. */
export function lastCallAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

interface SessionLike {
  startsAt: string;
  endsAt?: string;
}

const lines = (body: string[], link: string) => `${body.join('\n')}\n\n${link}`;
// "tonight" for a game tomorrow or this evening, "now" for a daytime game today, "early" further out: textsR2 byWhen (Zip 103).

/** "tomorrow's game", "tonight's game", "today's game", or "the Tue Nov 17 game". */
export function whichGame(iso: string, tz: string, nowMs: number): string {
  const w = dayWordR2(iso, tz, nowMs);
  return w === 'tomorrow' || w === 'tonight' || w === 'today' ? `${w}’s game` : `the ${w} game`;
}

/** Zip 186 (Alex): the night before, with the hour: "by 10 PM tonight" (once 10 PM is past, "tonight" as before). Any other day: byWhen. */
function tellBy(iso: string, tz: string, nowMs: number): string {
  return dayWordR2(iso, tz, nowMs) === 'tomorrow' && localParts(nowMs, tz).hour < 22 ? 'by 10 PM tonight' : byWhen(iso, tz, nowMs);
}

/**
 * 4 or more in, nobody owes (Zip 131 round 2, Alex's words): "Still in? Can’t make it? Tell me by 10 PM tonight to avoid cancel fees." ("now"
 * for a daytime game today, "early" further out). Opens with no recipients (the group chat). `signedUp` is no longer in the words.
 */
export function checkInTextLastCall(s: SessionLike, tz: string, nowMs: number, _signedUp: number, link: string): string {
  return lines([`Pickleball ${whenR2(s.startsAt, tz, nowMs)}!`, `Still in? Can’t make it? Tell me ${tellBy(s.startsAt, tz, nowMs)} to avoid cancel fees.`], link);
}

/** "tonight" (a game tomorrow or this evening), "now" (a daytime game today), "soon" (further out): when the court gets canceled. */
export function cancelWhen(iso: string, tz: string, nowMs: number): 'tonight' | 'now' | 'soon' {
  const w = byWhen(iso, tz, nowMs);
  return w === 'early' ? 'soon' : w;
}

/**
 * 3 or fewer in (Zip 131, Alex's words): "Only 3 in. We need 1 more or we cancel the court tonight." Opens with no recipients (the group
 * chat). Built only through checkInBody (shared/checkInPay.ts), so the gear menu, the Home card and the Telegram link never differ.
 */
export function needPlayersTextLastCall(s: SessionLike, tz: string, nowMs: number, signedUp: number, need: number, link: string): string {
  // Zip 131 round 2: one wording with Last call texts on or off (textsR2.needPlayersTextR2).
  return needPlayersTextR2(s, tz, nowMs, signedUp, need, link);
}
