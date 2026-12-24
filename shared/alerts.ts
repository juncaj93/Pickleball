// Telegram alerts to the organizer: which roster changes are worth a
// message, and the message itself. Names and the game time only: never a
// phone number, a Venmo name, or money (except the amount of a refund request).
import { formatPrice } from './money';
import { MIN_PLAYERS } from './spots';
import { alertGame } from './textsR2';
import { formatShortDate, formatTime } from './time';

/** The organizer's switches. All on unless turned off in Settings > Alerts. */
export interface AlertPrefs {
  enabled: boolean;
  /** Anyone dropping out within 36 hours of the start. */
  drop36: boolean;
  /** A game falls below 4. */
  belowMin: boolean;
  /** A player asks for a refund of their credit. */
  refundRequests: boolean;
}

export const DEFAULT_ALERT_PREFS: AlertPrefs = { enabled: true, drop36: true, belowMin: true, refundRequests: true };

export const DROP_WINDOW_MS = 36 * 3600_000;

export interface AlertPerson {
  playerId: string;
  name: string;
}

export interface AlertInput {
  /** The player whose tap this was. */
  actor: AlertPerson;
  /** Confirmed players, in order, just before and just after the tap. */
  before: AlertPerson[];
  after: AlertPerson[];
  startsAt: string;
  /** The game's cancellation deadline (its own, or 12 hours before); with late fees on, the late drop cutoff (10:00 PM the night before). */
  deadlineMs: number;
  nowMs: number;
  timezone: string;
  prefs: AlertPrefs;
  /**
   * TEXTS_R2 is on: the game is named "tomorrow's 8:00 PM game" / "tonight's game" instead of the date, and a drop that
   * created a debt adds "[Name] owes $14". Off or missing: the words are exactly what they always were.
   */
  textsR2?: boolean;
  /** TEXTS_R2 only: what the person who dropped now owes (late fees on and the drop created the debt), in cents. */
  dropperOwesCents?: number | null;
}

/** "Thu Nov 5, 8:00 PM" */
export function alertWhen(iso: string, tz: string): string {
  return `${alertDay(iso, tz)}, ${formatTime(iso, tz)}`;
}

/** "Thu Nov 5" */
export function alertDay(iso: string, tz: string): string {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).formatToParts(new Date(iso));
  const part = (t: string) => day.find((p) => p.type === t)?.value ?? '';
  return `${part('weekday')} ${part('month')} ${part('day')}`;
}

/** "45 min", "1 hr", "9 hrs", "3 days" */
export function alertLead(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 48) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
  return `${Math.floor(hrs / 24)} days`;
}


/**
 * The one message for this tap, or null when nothing is worth a ping.
 * Several reasons at once (a late drop that also leaves 3) make one message.
 */
export function alertMessage(a: AlertInput): string | null {
  if (!a.prefs.enabled) return null;
  const start = Date.parse(a.startsAt);
  const left = start - a.nowMs;
  if (left <= 0) return null;
  const was = new Set(a.before.map((p) => p.playerId));
  const now = new Set(a.after.map((p) => p.playerId));
  const dropped = was.has(a.actor.playerId) && !now.has(a.actor.playerId);
  const b = a.before.length;
  const n = a.after.length;

  const dropSoon = a.prefs.drop36 && dropped && left <= DROP_WINDOW_MS;
  const short = a.prefs.belowMin && b >= MIN_PLAYERS && n < MIN_PLAYERS;
  if (!dropSoon && !short) return null;

  const when = a.textsR2 === true ? alertGame(a.startsAt, a.timezone, a.nowMs, formatTime(a.startsAt, a.timezone)) : alertWhen(a.startsAt, a.timezone);

  const lines: string[] = [];
  if (dropped) {
    const late = a.nowMs >= a.deadlineMs ? 'Late drop: ' : '';
    lines.push(`${late}${a.actor.name} dropped out of ${when} (${alertLead(left)} before).`);

    lines.push(n < MIN_PLAYERS ? `${n} in now, under ${MIN_PLAYERS}.` : `${n} in now.`);
    if (a.textsR2 === true && a.dropperOwesCents && a.dropperOwesCents > 0) lines.push(`${a.actor.name} owes ${formatPrice(a.dropperOwesCents)}.`);
  }
  return lines.length ? lines.join(' ') : null;
}

/** "Cash out: Mitchel wants $14 back." (the only alert that names an amount) */
export function refundRequestMessage(name: string, cents: number): string {
  // First name and amount only ("Ryan S." is "Ryan").
  const first = name.trim().split(/\s+/)[0] || 'A player';
  return `Cash out: ${first} wants $${Math.floor(cents / 100)} back.`;
}

/**
 * A player put their pending cash out toward a game instead (the "Use it"
 * prompt at sign-up). First name, amounts and the day only:
 * "Mitchel withdrew the $10 cash out request (using it for Thu Nov 5)", or for
 * part of it "Mitchel withdrew $4 of the $10 cash out request (using it for Thu Nov 5)".
 */
export function cashOutUsedMessage(name: string, usedCents: number, requestCents: number, startsAt: string, tz: string): string {
  const first = name.trim().split(/\s+/)[0] || 'A player';
  const day = new Date(startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }).replace(/,/g, '');
  const dollars = (c: number) => `$${Math.floor(c / 100)}`;
  const what = usedCents >= requestCents ? `the ${dollars(requestCents)}` : `${dollars(usedCents)} of the ${dollars(requestCents)}`;
  return `${first} withdrew ${what} cash out request (using it for ${day})`;
}

// ---------- Zip 172: a 2-court game drops under 8 ----------

/** A 2-court game seats 8 (4 a court). */
export const TWO_COURT_SEATS = 8;

/**
 * Zip 172: does this tap take a 2-court game from 8 or more in down to 7 or fewer? Counts are everyone in, guests and the organizer's own
 * seat included (the "N in" number). A game that was never at 8 never crosses, so it never sends; climbing back to 8 and dropping again
 * crosses again.
 */
export function secondCourtDown(courts: number | null | undefined, before: number, after: number): boolean {
  return courts === 2 && before >= TWO_COURT_SEATS && after < TWO_COURT_SEATS;
}

/** "Tue, Dec 22 is down to 7. Cancel the second court and tell the group." (no names, no links, no money). */
export function secondCourtDownMessage(startsAt: string, inCount: number, tz: string): string {
  return `${formatShortDate(startsAt, tz)} is down to ${inCount}. Cancel the second court and tell the group.`;
}

/** Zip 172: the extra line on the night-before Telegram for a 2-court game under 8. */
export const SECOND_COURT_NIGHT_LINE = 'Still under 8. Cancel the second court?';
