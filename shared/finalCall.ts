// Zip 212 (🎾212.finalcall): one last Telegram to cancel the court. Cancel-by is often overnight, so the cancel Telegrams can all be hours
// before it. This one goes the evening Alex can still act, for a game under 4 (or canceled on the site) whose court is still booked.
// Pure: the clock (shared/tasks.ts), the calendar's "still booked" pings (shared/courtReserve.ts) and the drop Telegram (server/alerts.ts)
// all read the same time and the same words from here.
import { gameWhen, plain, shortCount } from './alertsCleanup';
import { formatTime, formatWeekdayShort, localParts, zonedTimeToUtc } from './time';

/** The claim in task_log (kind 'sent', once per game). The "cr_" name puts it in the rows the CourtReserve read already loads. */
export const FINAL_CALL_TASK = 'cr_final';
/** 10:00 PM Eastern ... */
export const FINAL_CALL_HOUR = 22;
/** ... or this long before cancel-by, whichever comes first. */
export const FINAL_CALL_BEFORE_CANCEL_BY_MIN = 120;
/** Another cancel ping this close to the final call is left out: the final call says it all. */
export const FINAL_CALL_NEAR_MS = 30 * 60_000;

/**
 * When the final call is due. A cancel-by from midnight to noon: 10:00 PM the evening before. Later in the day: 2 hours before cancel-by,
 * never after 10:00 PM. All on the wall clock, so a clock change moves nothing.
 */
export function finalCallMs(deadlineMs: number, tz: string): number {
  const p = localParts(deadlineMs, tz);
  const eveningBefore = p.hour * 60 + p.minute <= 12 * 60;
  const day = new Date(Date.UTC(p.year, p.month - 1, p.day - (eveningBefore ? 1 : 0)));
  const ten = zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), FINAL_CALL_HOUR, 0, tz);
  const b = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute - FINAL_CALL_BEFORE_CANCEL_BY_MIN));
  const before = zonedTimeToUtc(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate(), b.getUTCHours(), b.getUTCMinutes(), tz);
  return Math.min(ten, before);
}

/** "2:00 AM tonight", "7:30 AM tomorrow", "11:00 AM today": the cancel-by time by when the message is read. */
export function cancelByWhenRead(deadlineMs: number, nowMs: number, tz: string): string {
  const iso = new Date(deadlineMs).toISOString();
  const at = localParts(deadlineMs, tz);
  const now = localParts(nowMs, tz);
  const ahead = Math.round((Date.UTC(at.year, at.month - 1, at.day) - Date.UTC(now.year, now.month - 1, now.day)) / 86_400_000);
  const smallHours = at.hour < 7;
  let word: string;
  if (ahead <= 0) word = smallHours || at.hour >= 17 ? 'tonight' : 'today';
  else if (ahead === 1) word = smallHours && now.hour >= 17 ? 'tonight' : 'tomorrow';
  else word = formatWeekdayShort(iso, tz);
  return `${plain(formatTime(iso, tz))} ${word}`;
}

/** "Cancel by 2:00 AM tonight. Cancel court: <link>" (the words before the address become the tappable link). */
export function cancelByAndLink(deadlineMs: number, nowMs: number, tz: string, cancelUrl: string): string {
  return `Cancel by ${cancelByWhenRead(deadlineMs, nowMs, tz)}. Cancel court: ${cancelUrl}`;
}

/** The whole Telegram. */
export function finalCallText(o: { startsAt: string; inCount: number; canceled: boolean; deadlineMs: number; nowMs: number; tz: string; cancelUrl: string }): string {
  const what = o.canceled ? 'game canceled, court still booked.' : `${shortCount(o.inCount)}, court still booked. No 4th?`;
  return `Final call. ${gameWhen(o.startsAt, o.tz)}: ${what} ${cancelByAndLink(o.deadlineMs, o.nowMs, o.tz, o.cancelUrl)}`;
}
