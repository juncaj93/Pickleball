// Zip 34 (Nov 2026): CHECKIN_PAY_LINE ("Check-in pay line"), ships OFF. Words only.
//  - The night-before Check-in text (4 or more in) gets a soft pay nudge, but only while a signed-up player (not the organizer) still owes
//    (Zip 131, Alex's words; Zip 185: and names who, first names only, never an amount):
//        Pickleball tomorrow @ 4:30pm!
//        Still in? Pay to confirm.
//        Can't make it? Let me know.
//
//        Still owe: Cam, Vic
//
//        pickleball.juncaj.net
//    When everyone signed up has paid (or the switch is off, or Texts round 2 is off) the text is exactly what it was.
//  - ONE builder (checkInBody below) picks between the Check-in wordings and, under 4 in, the Need players wordings (Zip 131). The gear menu, the Home card (src/pages/admin/textMenu.ts)
//    and the Telegram link (server/go.ts) all call it, so the words can never differ between them.
//  - "Owes" is the money card's meaning (the owesCents the server worked out: price minus credit used, minus cash paid earlier), restricted to
//    people who are signed up and in (never the waitlist, never the organizer). No money rule, price, seat or database change.
import { checkInTextR2, whenR2 } from './textsR2';
import { checkInTextLastCall, needPlayersTextLastCall } from './lastCall';

export const CHECKIN_PAY_LINE = { task: 'checkin_pay_line_on', header: 'X-Checkin-Pay', link: 'checkinpay', env: 'CHECKIN_PAY_LINE', name: 'Check-in pay line' } as const;

/** A wrangler.toml kill switch: allowed unless it says "off". Who sees it is Settings' call. */
export function checkInPayAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** The parts of a roster row the pay line needs (an AdminRosterEntry has all of them). */
export interface PayRow {
  status: string;
  isOrganizer: boolean;
  paymentStatus: string;
  owesCents: number;
}

/**
 * Does somebody who is signed up and in still owe? Confirmed, not the organizer, unpaid, with something left to pay after credit. The same
 * people the money card's "who hasn't paid" list holds, minus anyone who is not in (a waitlisted player, a seat that left owing a late fee).
 */
export function signedUpOwe(roster: readonly PayRow[]): boolean {
  return roster.some(owes);
}
const owes = (r: PayRow) => !r.isOrganizer && r.status === 'confirmed' && r.paymentStatus === 'unpaid' && r.owesCents > 0;

/** Those people for the "Still owe" line (Zip 185): first names, in the game's order. Two in the game with one first name: their whole names. */
export function stillOwe(roster: readonly (PayRow & { name: string })[]): string[] {
  const first = (name: string) => name.trim().split(/\s+/)[0];
  return roster.filter(owes).map((r) => (roster.some((o) => o !== r && o.status === 'confirmed' && first(o.name).toLowerCase() === first(r.name).toLowerCase()) ? r.name.trim() : first(r.name)));
}

interface SessionLike {
  startsAt: string;
  endsAt: string;
}

// When to tell Alex: "tonight" for a game tomorrow or this evening, "now" for a daytime game today, "early" further out (textsR2 byWhen).

/**
 * The Check-in with the pay line (4 or more in, somebody signed up still owes). No amount. Zip 185 (Alex, replaces "no names"): who still owes. Opens with no recipients
 * (the group chat).
 */
export function checkInTextPayLine(s: SessionLike, tz: string, nowMs: number, owe: readonly string[], link: string): string {
  const body = [`Pickleball ${whenR2(s.startsAt, tz, nowMs)}!`, 'Still in? Pay to confirm.', 'Can’t make it? Let me know.'];
  return `${body.join('\n')}\n\nStill owe: ${owe.join(', ')}\n\n${link}`;
}

export interface CheckInChoice {
  s: SessionLike;
  tz: string;
  nowMs: number;
  /** Confirmed players in the game (4 or more: a Check-in; under 4: Need players). */
  signedUp: number;
  link: string;
  /** TEXTS_R2 is on for this screen (the line only exists on top of it, like Last call texts). */
  r2: boolean;
  /** LAST_CALL_TEXTS is on for this screen (only counts with r2). */
  lastCall: boolean;
  /** CHECKIN_PAY_LINE is on for this screen (only counts with r2). */
  payLine: boolean;
  /** Who signed up (not the organizer) still owes: stillOwe. Nobody: no pay line. */
  owe: readonly string[];
}

/** THE Check-in text (and, under 4 in, THE Need players text). Every place that builds them calls this, so the words can never differ. */
export function checkInBody(c: CheckInChoice): string {
  if (c.signedUp < 4) {
    const need = 4 - c.signedUp;
    // Zip 131 round 2 (Alex): one Need players wording whichever switches are on.
    return needPlayersTextLastCall(c.s, c.tz, c.nowMs, c.signedUp, need, c.link);
  }
  if (c.r2 && c.payLine && c.owe.length) return checkInTextPayLine(c.s, c.tz, c.nowMs, c.owe, c.link);
  if (c.r2) return c.lastCall ? checkInTextLastCall(c.s, c.tz, c.nowMs, c.signedUp, c.link) : checkInTextR2(c.s, c.tz, c.nowMs, c.signedUp, c.link);
  return checkInTextPlain(c.s, c.tz, c.nowMs, c.link);
}

/**
 * Zip 131 round 2 (Alex): the plain Check-in (Texts round 2 off) opens with the same first line as the others. It replaces the old one-line
 * shared/messages.ts checkInMessage on every screen (that one stays only for the day-word tests).
 */
export function checkInTextPlain(s: SessionLike, tz: string, nowMs: number, link: string): string {
  return `${[`Pickleball ${whenR2(s.startsAt, tz, nowMs)}!`, 'Can’t make it? Let me know.'].join('\n')}\n\n${link}`;
}
