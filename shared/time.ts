// Time zone helpers built on Intl, so no date library is needed.
// Everything is stored in UTC and shown in the group's time zone with a
// 12-hour clock.

export const DEFAULT_TIMEZONE = 'America/Detroit';

// US zones offered in settings. UTC is deliberately not offered.
export const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: 'America/Detroit', label: 'Eastern (Detroit)' },
  { value: 'America/New_York', label: 'Eastern (New York)' },
  { value: 'America/Chicago', label: 'Central' },
  { value: 'America/Denver', label: 'Mountain' },
  { value: 'America/Phoenix', label: 'Mountain (Arizona, no DST)' },
  { value: 'America/Los_Angeles', label: 'Pacific' },
  { value: 'America/Anchorage', label: 'Alaska' },
  { value: 'Pacific/Honolulu', label: 'Hawaii' },
];

export function isValidTimezone(tz: string): boolean {
  return TIMEZONE_OPTIONS.some((o) => o.value === tz);
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    partsFormatters.set(tz, f);
  }
  return f;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

// The same few instants (a game's start, end, deadline) are looked up many
// times per task list, and each lookup is slow, so answers are remembered.
// Same instant and zone, same answer; callers get a copy.
const partsMemo = new Map<string, LocalParts>();
const PARTS_MEMO_MAX = 5000;

export function localParts(utcMs: number, tz: string): LocalParts {
  const key = `${tz}|${utcMs}`;
  let p = partsMemo.get(key);
  if (!p) {
    if (partsMemo.size >= PARTS_MEMO_MAX) partsMemo.clear();
    p = readParts(utcMs, tz);
    partsMemo.set(key, p);
  }
  return { ...p };
}

function readParts(utcMs: number, tz: string): LocalParts {
  const parts = partsFormatter(tz).formatToParts(new Date(utcMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAYS.indexOf(get('weekday')),
  };
}

function offsetMs(utcMs: number, tz: string): number {
  const p = localParts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Convert a wall-clock time in `tz` to a UTC timestamp (ms). DST-aware. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = offsetMs(guess, tz);
  let result = guess - first;
  const second = offsetMs(result, tz);
  if (second !== first) result = guess - second;
  return result;
}

// Building a formatter is slow and the same few are used over and over
// (the 5-minute alert tick has a 10 ms CPU budget), so each is made once.
const formatters = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string, opts: Intl.DateTimeFormatOptions) {
  const key = `${tz}|${JSON.stringify(opts)}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: true, ...opts });
    formatters.set(key, f);
  }
  return f;
}

/** "Tuesday" */
export function formatWeekday(iso: string, tz: string): string {
  return fmt(tz, { weekday: 'long' }).format(new Date(iso));
}

/** "Tue" */
export function formatWeekdayShort(iso: string, tz: string): string {
  return fmt(tz, { weekday: 'short' }).format(new Date(iso));
}

/** "Tue, Oct 28" */
export function formatShortDate(iso: string, tz: string): string {
  return fmt(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso));
}

/** "Oct 28" */
export function formatMonthDay(iso: string, tz: string): string {
  return fmt(tz, { month: 'short', day: 'numeric' }).format(new Date(iso));
}

/** "8:00 PM" */
export function formatTime(iso: string, tz: string): string {
  return fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** "EDT" or "EST" */
export function zoneAbbreviation(iso: string, tz: string): string {
  const parts = fmt(tz, { hour: 'numeric', timeZoneName: 'short' }).formatToParts(new Date(iso));
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/**
 * "8:00 to 10:00 PM". No EST/EDT: everyone is in Michigan, and Settings
 * says the times are Eastern.
 */
export function formatTimeRange(startIso: string, endIso: string, tz: string): string {
  const start = formatTime(startIso, tz);
  const end = formatTime(endIso, tz);
  const left = start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start;
  return `${left} to ${end}`;
}

/** How long a regular game runs when nothing says otherwise (8 to 10 PM): 2 hours. The group's own usual length comes from Settings. */
export const USUAL_GAME_MINUTES = 120;

/**
 * The time on a game card. Just the start ("8:00 PM", "7:30 PM", "10:30 AM"; Zip 197: always the minutes) when
 * the game runs the usual length, so it always fits under the date tile. When
 * the game is a different length, `end` is set too ("9:30 PM") so nobody is
 * misled about when it finishes; the card then shows it on a second short line.
 */
export function cardTime(startIso: string, endIso: string, tz: string, usualMinutes: number = USUAL_GAME_MINUTES): { start: string; end: string | null } {
  const hm = (iso: string) => formatTime(iso, tz).replace(/[\u202f\u00a0]/g, ' ');
  const minutes = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000);
  return { start: hm(startIso), end: minutes === usualMinutes ? null : hm(endIso) };
}

/** "Tue, Oct 28, 8:00 AM" */
export function formatDateTime(iso: string, tz: string): string {
  return `${formatShortDate(iso, tz)}, ${formatTime(iso, tz)}`;
}

/** Value for <input type="datetime-local"> in the group's zone: "2026-10-28T08:00" */
export function toLocalInputValue(iso: string, tz: string): string {
  const p = localParts(Date.parse(iso), tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Parse a datetime-local value as wall-clock time in the group's zone. */
export function fromLocalInputValue(value: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const ms = zonedTimeToUtc(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), tz);
  return new Date(ms).toISOString();
}

/** "2 days 4 hr", "5 hr 20 min", "12 min" for a positive duration. */
export function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days} day${days === 1 ? '' : 's'} ${hours} hr` : `${days} day${days === 1 ? '' : 's'}`;
  if (hours > 0) return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
  return `${mins} min`;
}

/** "in 5 hr 20 min" or "2 hr ago" */
export function formatRelative(targetIso: string, nowMs: number): string {
  const diff = Date.parse(targetIso) - nowMs;
  return diff >= 0 ? `in ${formatDuration(diff)}` : `${formatDuration(-diff)} ago`;
}

const DAY_MS = 24 * 3600_000;

/** Days since 1970 of the Monday that starts this date's week, in the group's time zone. */
export function weekStart(iso: string | number, tz: string): number {
  const p = localParts(typeof iso === 'number' ? iso : Date.parse(iso), tz);
  return Date.UTC(p.year, p.month - 1, p.day) / DAY_MS - ((p.weekday + 6) % 7);
}

/**
 * How muted a session's card looks: 0 for this week and next week (and the
 * past), then 1, 2, 3 for each later week. Done with lighter colors, never
 * by fading text.
 */
export function weekFade(iso: string, nowMs: number, tz: string): 0 | 1 | 2 | 3 {
  const weeks = (weekStart(iso, tz) - weekStart(nowMs, tz)) / 7;
  return weeks <= 1 ? 0 : (Math.min(weeks - 1, 3) as 1 | 2 | 3);
}

/** "This week", "Next week", "Last week", or "Week of Nov 9". */
export function weekLabel(iso: string, nowMs: number, tz: string): string {
  const diff = weekStart(iso, tz) - weekStart(nowMs, tz);
  if (diff === 0) return 'This week';
  if (diff === 7) return 'Next week';
  if (diff === -7) return 'Last week';
  const monday = new Date(weekStart(iso, tz) * DAY_MS);
  return `Week of ${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** The three looks on the player screen: this week, next week, everything later. */
export type WeekTier = 'this' | 'next' | 'later';

/**
 * THIS WEEK / NEXT WEEK / LATER on the player screen. Weeks start on Monday (Alex, Nov 27, 2026), the same weeks as the organizer
 * screens (weekStart): on a Sunday the coming Tuesday is next week. (The day words in texts keep their own rules.)
 */
export function weekTier(iso: string, nowMs: number, tz: string): WeekTier {
  const diff = weekStart(iso, tz) - weekStart(nowMs, tz);
  if (diff <= 0) return 'this';
  if (diff === 7) return 'next';
  return 'later';
}

/**
 * Zip 107 (picture 1, option A): a thin line between two rows of the LATER list whose Monday-to-Sunday weeks differ (the same weeks as
 * weekTier). Only between two LATER rows, so never above the first LATER row or below the last; THIS WEEK and NEXT WEEK never get one.
 */
export function laterWeekLine(prevAt: string | null | undefined, at: string, nowMs: number, tz: string): boolean {
  if (!prevAt) return false;
  if (weekTier(prevAt, nowMs, tz) !== 'later' || weekTier(at, nowMs, tz) !== 'later') return false;
  return weekStart(prevAt, tz) !== weekStart(at, tz);
}

/** "2nd", "3rd", "11th". */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** The organizer is reminded to book a newly opened court from this hour (7:00 AM local) on the day it opens. */
export const BOOKING_PROMPT_HOUR = 7;

/**
 * When a session opens to book: 12:00 AM local on the calendar day that is
 * `leadDays` days before the game. Counted by date, not by hours, so a Tue
 * game is open all day on the Tue two weeks before, across clock changes.
 */
export function bookingOpensMs(startsAt: string, leadDays: number, tz: string, hour = 0): number {
  const p = localParts(Date.parse(startsAt), tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day - leadDays));
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, 0, tz);
}

/** Zip 103: a game starting at this Eastern hour or later is an evening game ("tonight"); earlier is "today". The one rule for every regular game. */
export const EVENING_HOUR = 17;

/** True for a game that starts at 5:00 PM (EVENING_HOUR) or later in the group's zone. */
export function isEveningGame(iso: string, tz: string): boolean {
  return localParts(Date.parse(iso), tz).hour >= EVENING_HOUR;
}

/** How a game on today's date is named: "tonight" from 5:00 PM on, "today" before. */
export function sameDayWord(iso: string, tz: string): 'tonight' | 'today' {
  return isEveningGame(iso, tz) ? 'tonight' : 'today';
}

/** The same word in capitals for a date tile band: "TONIGHT" or "TODAY". */
export function sameDayTag(iso: string, tz: string): 'TONIGHT' | 'TODAY' {
  return isEveningGame(iso, tz) ? 'TONIGHT' : 'TODAY';
}

export interface PlayerDay {
  /** "tonight" (or "today" for a game before 5 PM), "tomorrow", "this Thursday", "next Tuesday", or "Thu, Nov 12". */
  word: string;
  /** A date (not a day word): reads "on Thu, Nov 12". */
  isDate: boolean;
}

/** Today's game, by the one Zip 103 rule: "tonight" from 5:00 PM, "today" before. */
function todayDay(iso: string, tz: string): PlayerDay {
  const word = sameDayWord(iso, tz);
  return { word, isDate: false };
}

/** A playerDay / suggestDay word that means the game is on today's date. */
export const isTodayWord = (word: string): boolean => word === 'tonight' || word === 'today';

/**
 * How a player-facing sentence names an upcoming game, by calendar days in the
 * group's zone and the same Monday to Sunday weeks as "This week" and "Next
 * week": today "tonight" (or "today" before 5 PM), the next day "tomorrow", later this week "this
 * Thursday", next week "next Tuesday", after that the date.
 */
export function playerDay(iso: string, tz: string, nowMs: number): PlayerDay {
  const g = localParts(Date.parse(iso), tz);
  const n = localParts(nowMs, tz);
  const num = (p: { year: number; month: number; day: number }) => Date.UTC(p.year, p.month - 1, p.day) / DAY_MS;
  const gap = num(g) - num(n);
  if (gap === 0) return todayDay(iso, tz);
  if (gap === 1) return { word: 'tomorrow', isDate: false };
  const weeks = gap > 1 ? (weekStart(iso, tz) - weekStart(nowMs, tz)) / 7 : NaN;
  const weekday = formatWeekday(iso, tz);
  if (weeks === 0) return { word: `this ${weekday}`, isDate: false };
  if (weeks === 1) return { word: `next ${weekday}`, isDate: false };
  return { word: formatShortDate(iso, tz), isDate: true };
}

/**
 * How the "Want in?" popup names the game's day, by Eastern calendar days away:
 * tonight, tomorrow, 2 to 6 days: the weekday alone ("Thursday"), 7 to 13 days:
 * "next Thursday", after that the date.
 */
export function suggestDay(iso: string, tz: string, nowMs: number): PlayerDay {
  const g = localParts(Date.parse(iso), tz);
  const n = localParts(nowMs, tz);
  const num = (p: { year: number; month: number; day: number }) => Date.UTC(p.year, p.month - 1, p.day) / DAY_MS;
  const gap = Math.round(num(g) - num(n));
  const weekday = formatWeekday(iso, tz);
  if (gap === 0) return todayDay(iso, tz);
  if (gap === 1) return { word: 'tomorrow', isDate: false };
  if (gap >= 2 && gap <= 6) return { word: weekday, isDate: false };
  if (gap >= 7 && gap <= 13) return { word: `next ${weekday}`, isDate: false };
  return { word: formatShortDate(iso, tz), isDate: true };
}

/**
 * Zip 92 (a live bug on Alex's phone: "Nex 8 PM needs 3 more"): the alert card's short day, "Tonight", "Tomorrow", else the game's own weekday,
 * short ("Wed"), from the game's date. Never a cut-down word: the alert used to take the first 3 letters of suggestDay's word, which for a game
 * next week is "next Wednesday".
 */
export function shortDayWord(iso: string, tz: string, nowMs: number): string {
  const word = suggestDay(iso, tz, nowMs).word;
  if (word === 'tonight') return 'Tonight';
  if (word === 'today') return 'Today';
  if (word === 'tomorrow') return 'Tomorrow';
  return formatWeekdayShort(iso, tz);
}

/** "Want in tonight?" ("Want in today?" before 5 PM), "Want in Thursday?", "Want in next Tuesday?", "Want in on Thu, Nov 19?" */
export function wantInTitle(iso: string, tz: string, nowMs: number): string {
  const d = suggestDay(iso, tz, nowMs);
  return `Want in ${d.isDate ? 'on ' : ''}${d.word}?`;
}

/**
 * Zip 141: the alert card's title after the game's day and time ("Sat 12 PM needs 3 more", "Thu 7 PM has 5 in"). `inCount` is everyone in
 * (shared/autoIn.ts inHeads: the organizer's own seat counts), so a game with a name in it never reads "needs 4 more".
 */
export function needsCardWords(inCount: number): string {
  return inCount < 4 ? `needs ${4 - Math.max(0, inCount)} more` : `has ${inCount} in`;
}

/** The second line of the "Want in?" popup, by how many are in. Empty for 0 in. At the database's 12 (`limit`) only the count. */
export function wantInSubline(confirmedCount: number, limit: number): string {
  if (confirmedCount <= 0) return '';
  if (confirmedCount < 4) return `Needs ${4 - confirmedCount} more to play`;
  if (confirmedCount >= limit) return `${confirmedCount} are in.`;
  return `${confirmedCount} are in. You’d make it ${confirmedCount + 1}.`;
}

// ---------- Cancel-by (organizer screens) ----------

/** The cancel-by time is always this many hours before the start. Nobody types or saves it. */
export const CANCEL_BY_HOURS = 12;

/** Exactly 12 hours before the start, worked out from the start every time it is shown. */
export function cancelByIso(startsAtIso: string): string {
  return new Date(Date.parse(startsAtIso) - CANCEL_BY_HOURS * 3_600_000).toISOString();
}

/** A cancel-by time before this hour of the morning is also said all the day before (Zip 207 fixes). */
export const CANCEL_BY_EARLY_HOUR = 7;

/**
 * Is it a day to say "Cancel court by" on admin Home? The deadline's own day, until it passes. A deadline before 7:00 AM (a 2:00 PM game: 2:00 AM)
 * would only show while everyone sleeps, so it is said all the day before too (Zip 207 fixes).
 */
export function cancelByShows(startsAtIso: string, nowMs: number, tz: string): boolean {
  const at = Date.parse(cancelByIso(startsAtIso));
  if (nowMs >= at) return false;
  const p = localParts(at, tz);
  const now = localParts(nowMs, tz);
  const ahead = Math.round((Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(now.year, now.month - 1, now.day)) / 86_400_000);
  return ahead === 0 || (ahead === 1 && p.hour < CANCEL_BY_EARLY_HOUR);
}

/** "Tue 8:00 AM": when to cancel the court by. */
export function cancelByShort(startsAtIso: string, tz: string): string {
  const at = cancelByIso(startsAtIso);
  return `${fmt(tz, { weekday: 'short' }).format(new Date(at))} ${formatTime(at, tz)}`;
}

/** A cancel-by time at or after this hour is "tonight", and from this hour on a small-hours one tomorrow is "tonight" too (Zip 210). */
export const CANCEL_BY_EVENING_HOUR = 17;

/**
 * "today 11:00 AM", "tonight 10:00 PM", "tomorrow 2:00 AM", "Thu 7:30 AM", "Jan 8 7:00 AM": the cancel-by time as said to the organizer while it
 * is still ahead (Zip 210). Once it has passed it is the weekday and the time, as cancelByShort: "tonight" would be wrong for a time gone by.
 */
export function cancelByWords(startsAtIso: string, nowMs: number, tz: string): string {
  const atIso = cancelByIso(startsAtIso);
  const at = Date.parse(atIso);
  const clock = formatTime(atIso, tz).replace(/[\u202f\u00a0]/g, ' ');
  const weekday = () => fmt(tz, { weekday: 'short' }).format(new Date(at));
  if (nowMs >= at) return `${weekday()} ${clock}`;
  const p = localParts(at, tz);
  const now = localParts(nowMs, tz);
  const ahead = Math.round((Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(now.year, now.month - 1, now.day)) / 86_400_000);
  const early = p.hour < CANCEL_BY_EARLY_HOUR;
  if (ahead <= 0) return `${early || p.hour >= CANCEL_BY_EVENING_HOUR ? 'tonight' : 'today'} ${clock}`;
  if (ahead === 1) return `${early && now.hour >= CANCEL_BY_EVENING_HOUR ? 'tonight' : 'tomorrow'} ${clock}`;
  return `${ahead < 7 ? weekday() : formatMonthDay(atIso, tz)} ${clock}`;
}

/**
 * The red line on a game card: "Cancel by 8:00 AM today". Only in the last 24
 * hours before the cancel-by time; before that (and after it passes) the card
 * says nothing.
 */
export function cancelByCardLine(startsAtIso: string, nowMs: number, tz: string): string | null {
  const at = Date.parse(cancelByIso(startsAtIso));
  if (nowMs >= at || nowMs < at - 24 * 3_600_000) return null;
  const day = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const ahead = Math.round((day(at) - day(nowMs)) / 86_400_000);
  const word = ahead <= 0 ? 'today' : ahead === 1 ? 'tomorrow' : fmt(tz, { weekday: 'long' }).format(new Date(at));
  return `Cancel by ${formatTime(cancelByIso(startsAtIso), tz)} ${word}`;
}
