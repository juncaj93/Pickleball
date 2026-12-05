// Zip 123 (🎾123.alerts cleanup): ALERTS_CLEANUP ("Alerts cleanup"), ships OFF. Fewer, smarter Telegrams to Alex: only the ones that need a
// decision, each saying one clear thing. Everything here is pure (the server reads the switch and sends; the screens draw the two new cards),
// so the clock, the taps, the Home cards and the tests all read the same rules. Off: nothing here is ever called and every Telegram is
// exactly main's.
//
// What the switch changes (Alex, Dec 3 and Dec 4):
//  1. Booking pings (heads-up, reminder, "Book it now") stay quiet whenever the CourtReserve calendar shows a booking for that game.
//  2. "No court yet" is no longer a Telegram (its Home card stays).
//  3. A drop pings only when it leaves the game under 4 (the only-me rule still counts a game with only Alex as 0).
//  4. Cancel warning in steps, for a booked game under 4: EARLY (24 hours before cancel-by), LAST CALL (10 hours before), and a follow-up 30
//     minutes after the last call, only while the game is still on and still under 4.
//  5. "Finalize who played" is no longer a Telegram (its Home card stays).
//  6. A paid player moving up from a tournament's waiting list: one Telegram with a ready-to-paste text (only with a phone saved; the phone is
//     never in the Telegram: its link opens a sheet that opens Messages, the way the site always does).
//  7. Pings for the SAME game due on the same clock run go out as ONE message listing each (never two games in one message).
//  8. and 9. Two admin Home cards (no Telegram): the tournament is done (every score in), and prizes now cost more than the ticket money
//     collected after a refund.
// No new table, no new column: the switch is one task_log row, like every other switch.
import { alertWhen } from './alerts';
import { MIN_PLAYERS } from './spots';
import { formatTime, formatWeekdayShort } from './time';

export const ALERTS_CLEANUP = { task: 'alerts_cleanup_on', env: 'ALERTS_CLEANUP', name: 'Alerts cleanup' } as const;

/** A wrangler.toml kill switch: allowed unless it says "off". Who gets it is the Settings row's call. */
export function alertsCleanupAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** Narrow and no-break spaces (some Intl versions put them before AM/PM) become plain spaces, so the words copy and paste cleanly. */
export const plain = (s: string): string => s.replace(/[  ]/g, ' ');

/** "Tue Dec 8, 7:30 PM": the game's own day and time, Eastern, 12-hour. */
export const gameWhen = (startsAt: string, tz: string): string => plain(alertWhen(startsAt, tz));

/** "Tue 7:30 AM": the cancel-by moment, the weekday and the time. */
export const byWhen = (ms: number, tz: string): string => {
  const iso = new Date(ms).toISOString();
  return plain(`${formatWeekdayShort(iso, tz)} ${formatTime(iso, tz)}`);
};

/** "only 3 in" / "only 1 in" / "no one in". */
export const shortCount = (n: number): string => (n <= 0 ? 'no one in' : `only ${n} in`);

// ---------- Item 4: the cancel warning in steps ----------
/** The early warning: this long before the game's own cancel-by (24 hours). */
export const CANCEL_EARLY_BEFORE_DEADLINE_MIN = 24 * 60;

export type CancelStep = 'early' | 'last' | 'followup';

/**
 * The three cancel Telegrams. `deadlineMs` is the game's own cancel-by (start minus 12 hours since Zip 76, or the time saved on the game).
 *   early:    "Tue Dec 8, 7:30 PM: only 3 in. Cancel by Tue 7:30 AM to avoid the fee. Cancel court: <CourtReserve>"
 *   last:     "Last call. Tue Dec 8, 7:30 PM: only 3 in. Cancel by Tue 7:30 AM to avoid the fee. Cancel court: <CourtReserve>"
 *   followup: "Tue Dec 8, 7:30 PM: still only 3 in. Court canceled? Now cancel the game and text everyone: <admin>" (the admin address is
 *             plain words in Telegram; the Open site button goes there)
 */
export function cancelStepText(step: CancelStep, startsAt: string, n: number, deadlineMs: number, tz: string, links: { cancel: string; admin: string }): string {
  const when = gameWhen(startsAt, tz);
  if (step === 'followup') return `${when}: still ${shortCount(n)}. Court canceled? Now cancel the game and text everyone: ${links.admin}`;
  const body = `${when}: ${shortCount(n)}. Cancel by ${byWhen(deadlineMs, tz)} to avoid the fee. Cancel court: ${links.cancel}`;
  return step === 'last' ? `Last call. ${body}` : body;
}

// ---------- Item 3: the drop Telegram ----------
/** With the switch on, a drop pings only when it leaves fewer than 4 in (the count after the only-me rule). */
export const dropWorthPing = (inAfter: number): boolean => inAfter < MIN_PLAYERS;

// ---------- Item 7: one message per game per clock run ----------
/** One ping for a game, as each source words it (its own "words: address" links stay inside it). */
export interface GamePing {
  sessionId: string;
  startsAt: string;
  text: string;
}

/**
 * Pings for the same game that are due on the same clock run, as ONE message: the game's day and time once, then each ping on its own line
 * ("Tue Dec 8, 7:30 PM, 2 things open:\n<ping 1>\n<ping 2>"). One ping: its own words, unchanged. Each line keeps its own words, so a
 * "words: address" in it still becomes its own tappable words (server/telegram-links.ts breaks phrases at line ends).
 */
export function mergedText(pings: readonly Pick<GamePing, 'startsAt' | 'text'>[], tz: string): string {
  if (pings.length === 1) return pings[0].text;
  return `${gameWhen(pings[0].startsAt, tz)}, ${pings.length} things open:\n${pings.map((p) => p.text).join('\n')}`;
}

/** Group pings by game, keeping the order each game first came in (and each game's pings in their own order). */
export function byGame<T extends { sessionId: string }>(list: readonly T[]): T[][] {
  const out = new Map<string, T[]>();
  for (const p of list) {
    const g = out.get(p.sessionId);
    if (g) g.push(p);
    else out.set(p.sessionId, [p]);
  }
  return [...out.values()];
}

// ---------- Item 6: moved up from the waiting list ----------
/** "Rowan" from "Rowan S." (the first word, as the cash-out alert does). */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || 'there';

/** The text Alex sends the player: "Hi Rowan, a spot opened for The Cold Open on Thu Dec 10 at 6:30 PM, you're in". */
export function spotOpenedText(name: string, tourName: string, startsAt: string, tz: string): string {
  const day = plain(alertWhen(startsAt, tz)).replace(', ', ' at ');
  return `Hi ${firstName(name)}, a spot opened for ${tourName} on ${day}, you’re in`;
}

/**
 * The one Telegram: "The Cold Open: Rowan moved up from the waiting list into a spot.\nText to send: Hi Rowan, ...\nOpen it in Messages: <link>".
 * The link is the organizer's own page (sign-in needed), which opens Messages to that one player. No phone number anywhere in it.
 */
export function promotedMessage(name: string, tourName: string, startsAt: string, tz: string, link: string): string {
  return `${tourName}: ${name} moved up from the waiting list into a spot.\nText to send: ${spotOpenedText(name, tourName, startsAt, tz)}\nOpen it in Messages: ${link}`;
}

/** The sheet's address: /admin?spot=<tournament id>.<player id>. */
export const spotParam = (tournamentId: string, playerId: string): string => `${tournamentId}.${playerId}`;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const SPOT_PARAM_RE = new RegExp(`^(${UUID})\\.(${UUID})$`);
export function readSpotParam(v: string | null | undefined): { tournamentId: string; playerId: string } | null {
  const m = SPOT_PARAM_RE.exec(v ?? '');
  return m ? { tournamentId: m[1], playerId: m[2] } : null;
}

// ---------- Items 8 and 9: the two admin Home cards ----------
/** Item 8: "Every score is in": the card's words. */
export function tourDoneWords(name: string): { title: string; sub: string } {
  return { title: `${name}: every score is in`, sub: 'Finish it: who played, winners, standings and prizes.' };
}

/**
 * Item 9: prizes now cost more than the ticket money collected, after a refund. Only a warning: nothing moves and nothing changes by itself.
 * `prizeCents`: what the prizes set cost (each place, times the players paid for it); `collectedCents`: the confirmed ticket money on tickets
 * now (credit and cash, never an I paid that waits, never the organizer's $0 seat); `refunded`: someone who had paid got money back as credit
 * (backed out or taken off).
 */
export function prizesOver(o: { prizeCents: number; collectedCents: number; refunded: boolean }): boolean {
  return o.refunded && o.prizeCents > 0 && o.prizeCents > o.collectedCents;
}

export function prizesOverWords(prizeCents: number, collectedCents: number): { title: string; sub: string } {
  const d = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;
  return { title: 'Prizes are more than the ticket money', sub: `After a refund: prizes ${d(prizeCents)}, tickets paid ${d(collectedCents)}. Nothing changes until you do.` };
}
