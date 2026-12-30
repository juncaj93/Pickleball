// "Do this now": the organizer's open tasks, most urgent first. One pure
// function feeds both the card at the top of Home and the Telegram alerts,
// so the two can never disagree. Times are worked out in the group's time
// zone on the wall clock (never plain 24-hour math), so the November clock
// change is safe. No phone numbers, Venmo names or money ever go in here.
//
// Courts: CourtReserve opens each date 14 days ahead at 7:00 AM, and courts
// also open up later when people cancel. A game counts as having a court
// only once it is marked "court booked" (I booked it). Until then it gets no
// last call and no cancel warnings: only booking reminders.
import { MIN_PLAYERS } from './spots';
import { formatTime, formatWeekday, localParts, sameDayWord, zonedTimeToUtc } from './time';
import { textDay } from './messages';
import { dayLabelR2 } from './textsR2';
import { CANCEL_EARLY_BEFORE_DEADLINE_MIN, cancelStepText } from './alertsCleanup';
import { FINAL_CALL_BEFORE_CANCEL_BY_MIN, FINAL_CALL_HOUR, FINAL_CALL_NEAR_MS, FINAL_CALL_TASK, finalCallMs, finalCallText } from './finalCall';
import { SECOND_COURT_NIGHT_LINE, TWO_COURT_SEATS } from './alerts';

/** What the task brain needs to know about one game. Nothing private. */
export interface TaskSession {
  id: string;
  startsAt: string;
  endsAt: string;
  canceled: boolean;
  canceledAt: string | null;
  confirmedCount: number;
  /** The court is marked booked ("I booked it"). */
  booked: boolean;
  /** When it was marked booked, if the site saw the tap (null: booked before this was tracked, or not booked). */
  bookedAt: string | null;
  /** The game's own cancellation deadline (null: the default hours before play). */
  cancellationDeadlineAt: string | null;
  finalized: boolean;
  holiday: string | null;
  /** Zip 172: 2 for a 2-court game (seats 8). Missing: 1 court, every task exactly as before. */
  courts?: 2;
}

/** Taps the organizer made on the card, saved on the server. */
/** 'played': "Yes, we played" on the card for a past game whose court was never marked booked. Changes no money. */
export type MarkName = 'night_text' | 'court_canceled' | 'canceled_text' | 'postgame_text' | 'played';
export const MARK_NAMES: MarkName[] = ['night_text', 'court_canceled', 'canceled_text', 'postgame_text', 'played'];

/** Marks as "sessionId:mark". */
export type Marks = ReadonlySet<string>;
export const markKey = (sessionId: string, mark: MarkName) => `${sessionId}:${mark}`;

export type TaskAction =
  | { type: 'text'; text: 'need' | 'checkin' | 'canceled' | 'final'; mark: MarkName }
  | { type: 'link'; href: string }
  | { type: 'mark'; mark: MarkName }
  | { type: 'cancel' }
  | { type: 'finalize' };

export interface TaskButton {
  id: string;
  label: string;
  action: TaskAction;
}

/** One line of a checklist card. Not enabled: waits for the step before it. */
export interface TaskStep {
  id: string;
  label: string;
  done: boolean;
  enabled: boolean;
  buttons: TaskButton[];
}

/** 'cancel_early' (Zip 123, ALERTS_CLEANUP only): the cancel warning 24 hours before cancel-by. 'cr_final' (Zip 212): the final call (shared/finalCall.ts). */
export type AlertId = 'night' | 'cancel_early' | 'cancel' | 'cancel_followup' | typeof FINAL_CALL_TASK | 'book' | 'book_followup' | 'nocourt' | 'finalize';

export interface TaskAlert {
  /** "sessionId:alertId": sent at most once. */
  key: string;
  id: AlertId;
  dueMs: number;
  text: string;
  /** Zip 212: a final call for a game canceled on the site (its claim is only written while it is still canceled). */
  canceledGame?: true;
}

export type TaskKind = 'cancel' | 'book' | 'nocourt' | 'night' | 'finalize' | 'nocourt_later';

export interface Task {
  /** "kind:sessionId" */
  id: string;
  kind: TaskKind;
  sessionId: string;
  startsAt: string;
  /** The words on the card, the same words the Telegram message starts with. */
  text: string;
  /** One-step tasks: the buttons. */
  buttons: TaskButton[];
  /** Checklist tasks: the steps, in order. */
  steps: TaskStep[];
  /** Telegram messages this task could send now, if their time has come. */
  alerts: TaskAlert[];
}

export interface TaskLinks {
  admin: string;
  book: string;
  cancel: string;
  /** The direct text link for the night-before text, when there is one. */
  go?: (sessionId: string) => string | null;
}

export interface TaskOptions {
  tz: string;
  bookingLeadDays: number;
  defaultDeadlineHours: number;
  links: TaskLinks;
  /**
   * Zip 123 ALERTS_CLEANUP is on (shared/alertsCleanup.ts): the cancel warning comes in steps (early 24 hours before cancel-by, the last call
   * 10 hours before, the follow-up 30 minutes after) with the game's day and time in plain words, and "no court yet" and "finalize who played"
   * send no Telegram (their cards stay). Off or missing: every alert is exactly what it always was.
   */
  cleanup?: boolean;
  /**
   * Zip 212: the games the CourtReserve calendar shows a court for (shared/courtReserve.ts calendarBookedGames). Missing or null: no
   * calendar (the sync is off, or it was never read), so the site's own court status and the "Court canceled" tap say.
   */
  onCalendar?: ReadonlySet<string> | null;
}

/** A missed tick still sends an alert that came due within this long. */
export const CATCH_UP_MS = 60 * 60_000;

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

// ---------- When things happen ----------
// Every game time comes from the game's own start, end and cancellation
// deadline (default 12 hours before play, editable per booking). Nothing
// assumes an 8:00 PM or 7:00 PM game. "Before" is counted on the wall clock
// in the group's time zone, so a game the day after a clock change still
// gets its last call at the same clock time (6:00 PM for a 7:00 PM game).

/** Night-before last call (card and alert): this long before the start. 7:00 PM game: 6:00 PM the day before. Booked games only. */
export const NIGHT_LAST_CALL_BEFORE_START_MIN = 25 * 60;
/** Cancel warning when under 4: this long before the cancellation deadline. 7:00 AM deadline: 9:00 PM the night before. Booked games only. */
export const CANCEL_WARNING_BEFORE_DEADLINE_MIN = 10 * 60;
/** The cancel follow-up ("court canceled? Now cancel the session"): this long after the cancel warning. */
export const CANCEL_FOLLOWUP_AFTER_WARNING_MIN = 30;
/** Finalize reminder: never sooner than this long after the game ends. */
export const FINALIZE_AFTER_END_MIN = 5;
/**
 * Finalize reminder (alert and "Do this now" card): 10:30 PM on game night, wall clock in the group's time zone (Eastern),
 * so it is 10:30 PM before and after a clock change. A game still going at 10:30 PM gets it 5 minutes after it ends. Zip 8
 * (it used to be 5 minutes after the end: 10:05 PM for an 8:00 to 10:00 PM game).
 */
export const FINALIZE_REMINDER_TIME = { hour: 22, minute: 30 };

/** When the finalize reminder is due for a game. */
export function finalizeDueMs(s: Pick<TaskSession, 'startsAt' | 'endsAt'>, tz: string): number {
  const atNight = dayAt(s.startsAt, tz, 0, FINALIZE_REMINDER_TIME.hour, FINALIZE_REMINDER_TIME.minute);
  return Math.max(atNight, Date.parse(s.endsAt) + FINALIZE_AFTER_END_MIN * MIN_MS);
}
/** CourtReserve opens each date at this clock time, `bookingLeadDays` (14) days ahead. */
export const COURT_OPENS_TIME = { hour: 7, minute: 0 };
/** The booking heads-up: this long before the court opens (6:45 AM). Only for the game exactly 14 days out. */
export const BOOKING_HEADS_UP_BEFORE_OPEN_MIN = 15;
/** The one booking follow-up: this long after the court opens (7:30 AM), if still not booked. */
export const BOOKING_FOLLOWUP_AFTER_OPEN_MIN = 30;
/** Morning-of check for a game with 4 or more in and no court: this long after the cancellation deadline (7:15 AM for a 7:00 PM game). */
export const NO_COURT_CHECK_AFTER_DEADLINE_MIN = 15;
/** TEXTS_R2: the booking heads-up goes this long before the court opens (6:55 AM; the clock ticks every 5 minutes, so an exact 6:58 is not possible). */
export const BOOKING_HEADS_UP_BEFORE_OPEN_MIN_R2 = 5;
/** TEXTS_R2: "no court yet" goes this long BEFORE the cancellation deadline, but never earlier than the time below on that day. */
export const NO_COURT_BEFORE_DEADLINE_MIN_R2 = 30;
export const NO_COURT_NOT_BEFORE_R2 = { hour: 7, minute: 0 };
/** "Has no court yet" items for games without a court: at most this many, soonest first. */
export const NO_COURT_SHOWN = 2;

/** The same wall-clock time shifted by `minutes` (negative: earlier), in the group's time zone. */
export function wallShift(ms: number, tz: string, minutes: number): number {
  const p = localParts(ms, tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) + minutes * MIN_MS);
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), tz);
}

/** A wall-clock time on the calendar day `offset` days from the game's date. */
export function dayAt(startsAt: string, tz: string, offset: number, hour: number, minute = 0): number {
  const p = localParts(Date.parse(startsAt), tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + offset));
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, minute, tz);
}

/** When the night-before card opens and its alert is due. */
export function nightLastCallMs(startsAt: string, tz: string): number {
  return wallShift(Date.parse(startsAt), tz, -NIGHT_LAST_CALL_BEFORE_START_MIN);
}

/** The cancellation deadline: the game's own, or the default hours before play. */
export function deadlineMsOf(s: Pick<TaskSession, 'startsAt' | 'cancellationDeadlineAt'>, defaultDeadlineHours: number): number {
  return s.cancellationDeadlineAt ? Date.parse(s.cancellationDeadlineAt) : Date.parse(s.startsAt) - defaultDeadlineHours * HOUR_MS;
}

/** All of a game's task times, for the card, the alerts and the tests. */
export function taskTimes(s: Pick<TaskSession, 'startsAt' | 'endsAt' | 'cancellationDeadlineAt'>, o: Pick<TaskOptions, 'tz' | 'defaultDeadlineHours' | 'bookingLeadDays'>) {
  const deadline = deadlineMsOf(s, o.defaultDeadlineHours);
  const cancelWarning = wallShift(deadline, o.tz, -CANCEL_WARNING_BEFORE_DEADLINE_MIN);
  // Zip 123 (ALERTS_CLEANUP): the early cancel warning, 24 hours before the game's own cancel-by on the wall clock.
  const cancelEarly = wallShift(deadline, o.tz, -CANCEL_EARLY_BEFORE_DEADLINE_MIN);
  const courtOpens = dayAt(s.startsAt, o.tz, -o.bookingLeadDays, COURT_OPENS_TIME.hour, COURT_OPENS_TIME.minute);
  return {
    nightLastCall: nightLastCallMs(s.startsAt, o.tz),
    deadline,
    cancelWarning,
    cancelEarly,
    cancelFollowup: cancelWarning + CANCEL_FOLLOWUP_AFTER_WARNING_MIN * MIN_MS,
    noCourtCheck: noCourtCheckR2(deadline, o.tz),
    finalize: finalizeDueMs(s, o.tz),
    courtOpens,
    bookingHeadsUp: courtOpens - BOOKING_HEADS_UP_BEFORE_OPEN_MIN_R2 * MIN_MS,
    bookingFollowup: courtOpens + BOOKING_FOLLOWUP_AFTER_OPEN_MIN * MIN_MS,
    /** The end of the day the court opens: the booking-day card shows until then. */
    bookingDayEnds: dayAt(s.startsAt, o.tz, -o.bookingLeadDays + 1, 0, 0),
  };
}

/**
 * TEXTS_R2: 30 minutes before the cancellation deadline, but never earlier than 7:00 AM (on the day that moment falls on).
 * An 8:00 AM deadline gives 7:30 AM; a 7:00 AM deadline (or earlier) gives 7:00 AM.
 */
export function noCourtCheckR2(deadlineMs: number, tz: string): number {
  const before = wallShift(deadlineMs, tz, -NO_COURT_BEFORE_DEADLINE_MIN_R2);
  const p = localParts(before, tz);
  const floor = zonedTimeToUtc(p.year, p.month, p.day, NO_COURT_NOT_BEFORE_R2.hour, NO_COURT_NOT_BEFORE_R2.minute, tz);
  return Math.max(before, floor);
}

function sameDay(aMs: number, bMs: number, tz: string): boolean {
  const a = localParts(aMs, tz);
  const b = localParts(bMs, tz);
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** "Tonight" on game day (from 5:00 PM games; "Today" for earlier ones), else "Tuesday". */
export function dayLabel(startsAt: string, nowMs: number, tz: string): string {
  const start = Date.parse(startsAt);
  if (sameDay(start, nowMs, tz)) return sameDayWord(startsAt, tz) === 'tonight' ? 'Tonight' : 'Today';
  return formatWeekday(startsAt, tz);
}

/** The word that starts an alert and its card: "Tomorrow". */
function labelFor(startsAt: string, nowMs: number, o: Pick<TaskOptions, 'tz'>): string {
  return dayLabelR2(startsAt, o.tz, nowMs);
}

const players = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`;

/** "3 players in, need a 4th." / "5 players in." */
export function countLine(n: number): string {
  if (n >= MIN_PLAYERS) return `${players(n)} in.`;
  if (n === MIN_PLAYERS - 1) return `${players(n)} in, need a 4th.`;
  if (n === 0) return `No one in yet, need ${MIN_PLAYERS}.`;
  return `${players(n)} in, need ${MIN_PLAYERS - n} more.`;
}

/** "only 3 players in." / "no one in." */
function shortLine(n: number): string {
  return n === 0 ? 'no one in.' : `only ${players(n)} in.`;
}

const timeOf = (ms: number, tz: string) => formatTime(new Date(ms).toISOString(), tz);

/**
 * An alert for a booked game is only due after the court was marked booked:
 * tapping I booked it late never sends alerts whose time already passed.
 */
function alertIf(list: TaskAlert[], s: TaskSession, id: AlertId, dueMs: number, text: string, afterBooking = false) {
  if (afterBooking && s.bookedAt && dueMs < Date.parse(s.bookedAt)) return;
  list.push({ key: `${s.id}:${id}`, id, dueMs, text });
}

interface Built extends Task {
  rank: number;
}

// Not drawn on Home any more (the court card replaced these task buttons; the golden file never held buttons).
// Zip 11: the old "I booked it" button is gone (nothing drew it); the organizer sets the game's court switch to Booked.
const bookLink = (o: TaskOptions): TaskButton => ({ id: 'book-link', label: 'Book on CourtReserve', action: { type: 'link', href: o.links.book } });

/** "tonight", "today", "tomorrow" or "Thursday". */
function whenWord(startsAt: string, nowMs: number, tz: string): string {
  const start = Date.parse(startsAt);
  if (sameDay(start, nowMs, tz)) return sameDayWord(startsAt, tz);
  if (sameDay(start, wallShift(nowMs, tz, 24 * 60), tz)) return 'tomorrow';
  return formatWeekday(startsAt, tz);
}

/**
 * The night-before text card and its alert, booked games only: from the last
 * call (25 hours before the start) until the game starts. When the court was
 * booked after the last call already passed, a one-time "Court booked for
 * tonight" card instead (no Telegram).
 */
function nightTask(s: TaskSession, nowMs: number, marks: Marks, o: TaskOptions): Built | null {
  const start = Date.parse(s.startsAt);
  const opens = nightLastCallMs(s.startsAt, o.tz);
  if (!s.booked || s.canceled || nowMs >= start || nowMs < opens) return null;
  if (marks.has(markKey(s.id, 'night_text'))) return null;
  const base = { id: `night:${s.id}`, kind: 'night' as const, sessionId: s.id, startsAt: s.startsAt, steps: [], rank: 3 };
  if (s.bookedAt && Date.parse(s.bookedAt) >= opens) {
    return {
      ...base,
      text: `Court booked for ${whenWord(s.startsAt, nowMs, o.tz)}. Text the group the game is on.`,
      buttons: [{ id: 'text', label: 'Text the group', action: { type: 'text', text: 'checkin', mark: 'night_text' } }],
      alerts: [],
    };
  }
  const n = s.confirmedCount;
  const under = n < MIN_PLAYERS;
  const text = `${labelFor(s.startsAt, nowMs, o)}: ${countLine(n)}`;
  const label = under ? 'Text the group' : 'Text the group to confirm';
  const alerts: TaskAlert[] = [];
  const link = o.links.go?.(s.id) ?? o.links.admin;
  // Zip 172: a 2-court game with fewer than 8 in gets one more line on the same Telegram (nothing extra at 8 or more, or with 1 court).
  const secondCourt = s.courts === 2 && n < TWO_COURT_SEATS ? `\n${SECOND_COURT_NIGHT_LINE}` : '';
  alertIf(alerts, s, 'night', opens, `${text} ${label}: ${link}${secondCourt}`, true);
  return { ...base, text, buttons: [{ id: 'text', label, action: { type: 'text', text: under ? 'need' : 'checkin', mark: 'night_text' } }], alerts };
}

// ---------- Zip 212: the final call ----------

/**
 * Is the court still booked? The calendar wins: while it shows the booking, a "Court canceled" tap does not count. With no calendar, the
 * site's Booked minus that tap. A canceled game keeps its old Booked on the site, so for one only the calendar says.
 */
export function courtStillBooked(s: TaskSession, marks: Marks, o: Pick<TaskOptions, 'onCalendar'>): boolean {
  if (o.onCalendar?.has(s.id)) return true;
  if (s.canceled) return false;
  return s.booked && !marks.has(markKey(s.id, 'court_canceled'));
}

/** When this game's final call is due, or null when it gets none. Under 4, or canceled on the site: with the court still booked. */
export function finalCallDue(s: TaskSession, marks: Marks, o: TaskOptions): number | null {
  if (s.finalized || (!s.canceled && s.confirmedCount >= MIN_PLAYERS) || !courtStillBooked(s, marks, o)) return null;
  const due = finalCallMs(deadlineMsOf(s, o.defaultDeadlineHours), o.tz);
  // Canceled after the final-call time: the calendar's own "still booked" ping covers it.
  if (s.canceled && s.canceledAt && Date.parse(s.canceledAt) >= due) return null;
  // Booked after the final-call time: nothing late, as with every alert.
  if (s.bookedAt && due < Date.parse(s.bookedAt)) return null;
  return due;
}

/** The final calls that could go now (not part of any Home card). Only before cancel-by and the start. */
export function finalCallAlerts(nowMs: number, sessions: readonly TaskSession[], marks: Marks, o: TaskOptions): TaskAlert[] {
  return sessions.flatMap((s) => {
    const due = finalCallDue(s, marks, o);
    const deadline = deadlineMsOf(s, o.defaultDeadlineHours);
    if (due === null || nowMs < due || nowMs >= deadline || nowMs >= Date.parse(s.startsAt)) return [];
    const text = finalCallText({ startsAt: s.startsAt, inCount: s.confirmedCount, canceled: s.canceled, deadlineMs: deadline, nowMs, tz: o.tz, cancelUrl: o.links.cancel });
    return [{ key: `${s.id}:${FINAL_CALL_TASK}`, id: FINAL_CALL_TASK, dueMs: due, text, ...(s.canceled ? { canceledGame: true as const } : {}) }];
  });
}

/**
 * Booked games under 4, from the cancel warning (10 hours before the
 * deadline): the three-step cancel checklist (cancel the court, cancel the
 * session, text everyone), until the game starts or every step is done. A
 * game canceled during this time keeps its card until the canceled text is sent.
 */
function cancelTask(s: TaskSession, nowMs: number, marks: Marks, o: TaskOptions): Built | null {
  const start = Date.parse(s.startsAt);
  const times = taskTimes(s, o);
  // Zip 123 (ALERTS_CLEANUP): the card opens with the early warning, so the card and its first Telegram agree.
  const opens = o.cleanup === true ? times.cancelEarly : times.cancelWarning;
  if (nowMs >= start || nowMs < opens) return null;
  const courtDone = marks.has(markKey(s.id, 'court_canceled'));
  const textDone = marks.has(markKey(s.id, 'canceled_text'));
  const n = s.confirmedCount;
  if (s.canceled) {
    const startedHere = courtDone || (s.canceledAt !== null && Date.parse(s.canceledAt) >= opens);
    if (!startedHere || textDone) return null;
  } else if (!s.booked || n >= MIN_PLAYERS) {
    return null;
  }
  const day = labelFor(s.startsAt, nowMs, o);
  const deadline = times.deadline;
  const gameDay = sameDay(start, nowMs, o.tz);
  const beforeDeadline = nowMs < deadline;
  const lead = `${day}: ${shortLine(n)}`;
  // On game day, before the deadline, the card names it: "Cancel court before 7:00 AM."
  const text = !s.canceled && gameDay && beforeDeadline && !courtDone ? `${lead} Cancel court before ${timeOf(deadline, o.tz)}.` : lead;
  const steps: TaskStep[] = [
    {
      id: 'court',
      label: 'Cancel court',
      done: courtDone,
      enabled: true,
      buttons: [
        { id: 'court-link', label: 'Cancel court', action: { type: 'link', href: o.links.cancel } },
        { id: 'court-done', label: 'Court canceled', action: { type: 'mark', mark: 'court_canceled' } },
      ],
    },
    { id: 'session', label: 'Cancel game', done: s.canceled, enabled: true, buttons: [{ id: 'cancel', label: 'Cancel game', action: { type: 'cancel' } }] },
    {
      id: 'text',
      label: "Text everyone it’s canceled",
      done: textDone,
      enabled: s.canceled,
      buttons: [{ id: 'canceled-text', label: "Text everyone it’s canceled", action: { type: 'text', text: 'canceled', mark: 'canceled_text' } }],
    },
  ];
  const alerts: TaskAlert[] = [];
  // Zip 212: the final call takes the place of a follow-up due within 30 minutes of it, and of a last call due at the same time.
  const final = finalCallDue(s, marks, o);
  const followupCovered = final !== null && Math.abs(times.cancelFollowup - final) <= FINAL_CALL_NEAR_MS;
  const lastCovered = final !== null && Math.abs(times.cancelWarning - final) < 5 * MIN_MS;
  if (!s.canceled && o.cleanup === true) {
    // Zip 123: early, last call, then the follow-up, each in plain words with the game's day and time and its own cancel-by.
    const links = { cancel: o.links.cancel, admin: o.links.admin };
    if (!courtDone) {
      alertIf(alerts, s, 'cancel_early', times.cancelEarly, cancelStepText('early', s.startsAt, n, deadline, o.tz, links), true);
      if (!lastCovered) alertIf(alerts, s, 'cancel', times.cancelWarning, cancelStepText('last', s.startsAt, n, deadline, o.tz, links), true);
    }
    if (!followupCovered) alertIf(alerts, s, 'cancel_followup', times.cancelFollowup, cancelStepText('followup', s.startsAt, n, deadline, o.tz, links), true);
  } else if (!s.canceled) {
    if (!courtDone && !lastCovered) alertIf(alerts, s, 'cancel', opens, `${lead} Cancel court: ${o.links.cancel}`, true);
    if (!followupCovered) alertIf(alerts, s, 'cancel_followup', times.cancelFollowup, `${day}: court canceled? Now cancel the game and text everyone: ${o.links.admin}`, true);
    // The game-day check (6:15 / 7:15 AM) is gone (TEXTS_R2, then deleted for good in Zip 11): the cancel warning the night before and its follow-up are enough.
  }
  return { id: `cancel:${s.id}`, kind: 'cancel', sessionId: s.id, startsAt: s.startsAt, text, buttons: [], steps, alerts, rank: 0 };
}

/**
 * Booking day: the game exactly 14 days out, from the heads-up (6:45 AM)
 * to the end of that day, while not booked. "Thu Nov 26 opens at 7:00 AM
 * (Thanksgiving)." Telegram at 6:45 AM, and once more at 7:30 AM.
 */
function bookTask(s: TaskSession, nowMs: number, o: TaskOptions): Built | null {
  if (s.canceled || s.booked || nowMs >= Date.parse(s.startsAt)) return null;
  const t = taskTimes(s, o);
  if (nowMs < t.bookingHeadsUp || nowMs >= t.bookingDayEnds) return null;
  const date = textDay(s.startsAt, o.tz);
  const holiday = s.holiday ? ` (${s.holiday})` : '';
  const opensAt = timeOf(t.courtOpens, o.tz);
  const text = `Booking for ${date} ${nowMs < t.courtOpens ? 'opens' : 'opened'} at ${opensAt}${holiday}.`;
  // Zip 131: only the Book link. The CourtReserve sync fills the court in once it is booked, so there is nothing to set by hand (this ping only
  // goes while the calendar shows the game NOT booked).
  const tail = `Book: ${o.links.book}`;
  const alerts: TaskAlert[] = [];
  alertIf(alerts, s, 'book', t.bookingHeadsUp, `Booking for ${date} opens at ${opensAt}${holiday}. ${tail}`);
  // Zip 86: no court Waitlist, so the reminder goes for every game still not booked.
  alertIf(alerts, s, 'book_followup', t.bookingFollowup, `Reminder: Booking for ${date} opened at ${opensAt}${holiday}. ${tail}`);
  return { id: `book:${s.id}`, kind: 'book', sessionId: s.id, startsAt: s.startsAt, text, buttons: [bookLink(o)], steps: [], alerts, rank: 1 };
}

/**
 * Morning of: a game with 4 or more in and no court, starting within 24
 * hours, from 15 minutes after its cancellation deadline (when courts others
 * gave up show up) until it starts. "Tonight: 5 in, no court yet."
 */
function noCourtTask(s: TaskSession, nowMs: number, o: TaskOptions): Built | null {
  const start = Date.parse(s.startsAt);
  if (s.canceled || s.booked || s.confirmedCount < MIN_PLAYERS || nowMs >= start) return null;
  const due = taskTimes(s, o).noCourtCheck;
  if (nowMs < due || start - nowMs > 24 * HOUR_MS) return null;
  const text = `${labelFor(s.startsAt, nowMs, o)}: ${s.confirmedCount} in, no court yet. Check CourtReserve for an opening.`;
  const alerts: TaskAlert[] = [];
  // The alert exists when the old rule (15 minutes after the deadline) falls inside the 24 hours before the start, as it always did.
  // TEXTS_R2 sends it at its own earlier time, but never before that 24-hour window opens (a 24-hour cancel-by still gets its alert).
  const oldDue = taskTimes(s, o).deadline + NO_COURT_CHECK_AFTER_DEADLINE_MIN * MIN_MS;
  // Zip 123 (ALERTS_CLEANUP): no Telegram any more; the card stays.
  if (o.cleanup !== true && start - oldDue <= 24 * HOUR_MS) alertIf(alerts, s, 'nocourt', Math.max(due, start - 24 * HOUR_MS), `${text.replace(/\.$/, '')}: ${o.links.book}`);
  return { id: `nocourt:${s.id}`, kind: 'nocourt', sessionId: s.id, startsAt: s.startsAt, text, buttons: [bookLink(o)], steps: [], alerts, rank: 2 };
}

/** After a game that was played (4 or more, not canceled): "Finalize who played", from 10:30 PM game night (finalizeDueMs) until it is finalized. */
function finalizeTask(s: TaskSession, nowMs: number, o: TaskOptions): Built | null {
  if (s.canceled || s.finalized || s.confirmedCount < MIN_PLAYERS) return null;
  const due = taskTimes(s, o).finalize;
  if (nowMs < due) return null;
  const text = `${labelFor(s.startsAt, nowMs, o)}: finalize who played.`;
  const alerts: TaskAlert[] = [];
  // Zip 123 (ALERTS_CLEANUP): no Telegram any more; the card stays.
  if (o.cleanup !== true) alertIf(alerts, s, 'finalize', due, `${text.replace(/\.$/, '')}: ${o.links.admin}`);
  return {
    id: `finalize:${s.id}`,
    kind: 'finalize',
    sessionId: s.id,
    startsAt: s.startsAt,
    text,
    buttons: [{ id: 'finalize', label: 'Finalize who played', action: { type: 'finalize' } }],
    steps: [],
    alerts,
    rank: 4,
  };
}

/**
 * Every open task right now, most urgent first: cancel checklists, the court
 * that opens today, a game soon with players and no court, night-before
 * texts, games to finalize, then "has no court yet" for the next 2 games
 * without a court (soonest game first within each). Refund requests are not
 * here: they keep their own card and alert.
 */
export function nextTasks(nowMs: number, sessions: TaskSession[], marks: Marks, o: TaskOptions): Task[] {
  const out: Built[] = [];
  for (const s of sessions) {
    for (const t of [cancelTask(s, nowMs, marks, o), bookTask(s, nowMs, o), noCourtTask(s, nowMs, o), nightTask(s, nowMs, marks, o), finalizeTask(s, nowMs, o)]) {
      if (t) out.push(t);
    }
  }
  // The next games without a court whose date already opened to book: at most NO_COURT_SHOWN,
  // counting one that already has its booking-day or morning-of card.
  const noCourt = sessions
    .filter((s) => !s.canceled && !s.booked && Date.parse(s.startsAt) > nowMs && nowMs >= taskTimes(s, o).courtOpens)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, NO_COURT_SHOWN);
  for (const s of noCourt) {
    if (out.some((t) => t.sessionId === s.id && (t.kind === 'book' || t.kind === 'nocourt'))) continue;
    out.push({
      id: `nocourt_later:${s.id}`,
      kind: 'nocourt_later',
      sessionId: s.id,
      startsAt: s.startsAt,
      text: `${textDay(s.startsAt, o.tz)} has no court yet.`,
      buttons: [],
      steps: [],
      alerts: [],
      rank: 5,
    });
  }
  return out.sort((a, b) => a.rank - b.rank || Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(({ rank: _rank, ...t }) => t);
}

// ---------- The tick's quick check ----------
// The 5-minute tick has a 10 ms CPU budget, and building the task list (time
// zone math and wording) is most of it. Most ticks nothing is due, so the
// tick first asks, with plain arithmetic, whether a game could have an alert
// due right now, and only builds tasks for the games that could. A game's
// alerts depend only on that game, so this never changes what is sent: it
// only skips games that can't send. Each check below mirrors one alert in
// the tasks above, padded by ALERT_PAD_MS, more than the 1 hour a clock
// change can move a wall-clock time. tests/tick-fast.test.ts sweeps a year
// of ticks to prove nothing is ever skipped; change it with the rules.

/** The UTC offsets (hours) each offered time zone can have. A zone not listed is never skipped. */
const ZONE_OFFSETS_H: Record<string, number[]> = {
  'America/Detroit': [-5, -4],
  'America/New_York': [-5, -4],
  'America/Chicago': [-6, -5],
  'America/Denver': [-7, -6],
  'America/Phoenix': [-7],
  'America/Los_Angeles': [-8, -7],
  'America/Anchorage': [-9, -8],
  'Pacific/Honolulu': [-10],
};
const ALERT_PAD_MS = 90 * MIN_MS;

/**
 * Could this game have an alert due on a tick at `nowMs`? False only when
 * none of its alerts can be. `confirmedCount` null: not known yet (then the
 * player-count rules don't rule anything out).
 */
export function mayAlertSoon(
  s: Pick<TaskSession, 'startsAt' | 'endsAt' | 'canceled' | 'booked' | 'finalized' | 'cancellationDeadlineAt'>,
  confirmedCount: number | null,
  nowMs: number,
  o: Pick<TaskOptions, 'tz' | 'bookingLeadDays' | 'defaultDeadlineHours' | 'cleanup'>,
): boolean {
  const offsets = ZONE_OFFSETS_H[o.tz];
  if (!offsets) return true;
  const near = (dueMs: number) => dueMs - ALERT_PAD_MS <= nowMs && nowMs < dueMs + ALERT_PAD_MS + CATCH_UP_MS;
  // Zip 212, the final call (finalCallMs, worked out with each offset): the only alert a canceled game has, and one a game gets whether the
  // site or only the calendar shows its court.
  if (!s.finalized && nowMs < Date.parse(s.startsAt) && (s.canceled || confirmedCount === null || confirmedCount < MIN_PLAYERS)) {
    const cancelBy = deadlineMsOf(s, o.defaultDeadlineHours);
    for (const h of offsets) {
      const local = new Date(cancelBy + h * HOUR_MS);
      const eveningBefore = local.getUTCHours() * 60 + local.getUTCMinutes() <= 12 * 60;
      const ten = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - (eveningBefore ? 1 : 0), FINAL_CALL_HOUR) - h * HOUR_MS;
      if (near(Math.min(ten, cancelBy - FINAL_CALL_BEFORE_CANCEL_BY_MIN * MIN_MS))) return true;
    }
  }
  if (s.canceled) return false; // every other alert is for a game still on
  const enough = confirmedCount === null || confirmedCount >= MIN_PLAYERS;
  const short = confirmedCount === null || confirmedCount < MIN_PLAYERS;
  const start = Date.parse(s.startsAt);
  // Finalize (the only alert after the start): 10:30 PM on the game's date, worked out with each offset the zone can have,
  // or 5 minutes after the end when that is later (finalizeDueMs).
  const cleanup = o.cleanup === true;
  // Zip 123 (ALERTS_CLEANUP): finalize sends no Telegram, so nothing after the start can be due.
  if (!cleanup && !s.finalized && enough) {
    const endPlus = Date.parse(s.endsAt) + FINALIZE_AFTER_END_MIN * MIN_MS;
    for (const h of offsets) {
      const local = new Date(start + h * HOUR_MS);
      const atNight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), FINALIZE_REMINDER_TIME.hour, FINALIZE_REMINDER_TIME.minute) - h * HOUR_MS;
      if (near(Math.max(atNight, endPlus))) return true;
    }
  }
  if (nowMs >= start) return false;
  const deadline = deadlineMsOf(s, o.defaultDeadlineHours);
  if (s.booked) {
    if (near(start - NIGHT_LAST_CALL_BEFORE_START_MIN * MIN_MS)) return true;
    if (short) {
      const warning = deadline - CANCEL_WARNING_BEFORE_DEADLINE_MIN * MIN_MS;
      if (near(warning) || near(warning + CANCEL_FOLLOWUP_AFTER_WARNING_MIN * MIN_MS)) return true;
      if (cleanup && near(deadline - CANCEL_EARLY_BEFORE_DEADLINE_MIN * MIN_MS)) return true;
    }
    return false;
  }
  // Zip 123 (ALERTS_CLEANUP): "no court yet" sends no Telegram, so only the booking day is left below.
  if (!cleanup && enough && near(deadline + NO_COURT_CHECK_AFTER_DEADLINE_MIN * MIN_MS)) return true;
  if (!cleanup && enough) {
    // TEXTS_R2: "no court yet" is due 30 minutes before the deadline, or at 7:00 AM on that day if that is later.
    const before = deadline - NO_COURT_BEFORE_DEADLINE_MIN_R2 * MIN_MS;
    if (near(before) || near(start - 24 * HOUR_MS)) return true;
    for (const h of offsets) {
      const local = new Date(before + h * HOUR_MS);
      const floor = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), NO_COURT_NOT_BEFORE_R2.hour, NO_COURT_NOT_BEFORE_R2.minute) - h * HOUR_MS;
      if (near(floor)) return true;
    }
  }
  // Booking day: the court opens on the game's date minus the lead days, at the opening time, worked out with each offset the zone can have.
  for (const h of offsets) {
    const local = new Date(start + h * HOUR_MS);
    const opens = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - o.bookingLeadDays, COURT_OPENS_TIME.hour, COURT_OPENS_TIME.minute) - h * HOUR_MS;
    if (near(opens - BOOKING_HEADS_UP_BEFORE_OPEN_MIN * MIN_MS) || near(opens + BOOKING_FOLLOWUP_AFTER_OPEN_MIN * MIN_MS)) return true;
  }
  return false;
}

/**
 * The alerts to send on this tick: due within the catch-up window and not sent yet. Zip 212 (Alex): once a game has had its final call, or
 * is getting it on this tick, no "Last call" or follow-up goes after it.
 */
export function dueAlerts(tasks: readonly Pick<Task, 'alerts'>[], nowMs: number, sent: ReadonlySet<string>): TaskAlert[] {
  const due = tasks.flatMap((t) => t.alerts).filter((a) => a.dueMs <= nowMs && nowMs < a.dueMs + CATCH_UP_MS && !sent.has(a.key));
  const going = new Set(due.filter((a) => a.id === FINAL_CALL_TASK).map((a) => a.key));
  return due.filter((a) => {
    if (a.id !== 'cancel' && a.id !== 'cancel_followup') return true;
    const final = `${a.key.slice(0, a.key.lastIndexOf(':'))}:${FINAL_CALL_TASK}`;
    return !sent.has(final) && !going.has(final);
  });
}
