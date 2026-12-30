// Zip 121 (🎾121.courtreserve): COURTRESERVE_SYNC ("CourtReserve sync"), ships OFF. Alex's CourtReserve bookings (his read-only calendar
// link, an iCal feed) tell the site which games have a court. Everything here is pure: the server reads the feed (server/courtReserve.ts),
// and one function decides what to change (syncPlan) and one what to show and send (courtIssues, crAlerts), so the Home cards, the
// Telegrams and the tests always agree. Times: the feed is in UTC; every comparison is done on the Eastern wall clock (the group's zone).
//
// The feed (proved in zip 120): ical.net, every time UTC ("Z"), no VTIMEZONE, no STATUS, SUMMARY "Pickleball", the court in DESCRIPTION
// ("Court #1 - JPMorgan Chase"; two courts are ONE event: "Court #15, Court #16"), UID like "CR_13765@<booking id>". Only his own bookings.
// The link itself is a secret: it is never in this file, a test, a log or a screen.
import { CANCEL_BY_HOURS, localParts, formatTime, zonedTimeToUtc } from './time';
import { FINAL_CALL_NEAR_MS, finalCallMs } from './finalCall';
import { textDay } from './messages';

export const COURTRESERVE_SYNC = { task: 'courtreserve_sync_on', env: 'COURTRESERVE_SYNC', name: 'CourtReserve sync' } as const;

/** A wrangler.toml kill switch: allowed unless it says "off". Who gets it is the Settings row's call. */
export function courtReserveSyncAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

// ---------- What is kept in task_log (no new table) ----------
/** One row for the group (no game): the last GOOD copy of the feed (detail: JSON), `at` = when it was last read (good or not). */
export const CR_FEED_TASK = 'cr_feed';
/** A tiny row whose NAME changes when the bookings change ("cr_v:<hash>"): the organizer screen's 5 second check sees it with no new read. */
export const CR_VERSION_PREFIX = 'cr_v:';
/** Preview only: the fake feed the test stages save (never the real link). */
export const CR_FAKE_TASK = 'cr_fake_feed';
/** Per game: the calendar booked it (detail: the booking's UID). Only a game the calendar booked can "lose" its booking. */
export const CR_SEEN = 'cr_seen';
/** Per game: its booking vanished while players were in (the "Court is gone" card). */
export const CR_GONE = 'cr_gone';
/** Per game: Alex set Not booked by hand while the calendar showed this booking (detail: its UID). The calendar leaves it until that changes. */
export const CR_HOLD = 'cr_hold';
/** Per game: "Keep" on the No court card (quiet until 3 days before), or on the Court is gone card. */
export const CR_KEEP = 'cr_keep';
/** Per game: "Remind me" on the No court card (`at` = when tapped). */
export const CR_REMIND = 'cr_remind';
/**
 * Zip 193, per game: the booking start this game has had (detail: "<booking start>|<the site's start before the read fixed it>"; nothing after the
 * "|" when the times already matched). One fix per booking time: while the booking still starts then, the game is never moved to it again. Alex
 * gave a fixed game another time: no card either. Alex moved a game that matched: "Time does not match", as always, and only he fixes it.
 */
export const CR_FIXED = 'cr_fixed';
/** Per tournament (no game): "Got it" on the may run long card: "cr_long:<tournament id>", detail = the plan end it was tapped for. */
export const CR_LONG_PREFIX = 'cr_long:';
/** Every task name above starts with this (one LIKE reads them all). */
export const CR_PREFIX = 'cr_';

/** At most this many games are created from the calendar in one read (the rest wait for the next read, 5 minutes later). */
export const MAX_CREATES_PER_POLL = 3;
/** At most this many Telegrams from one read (the hour's limit of 20 still applies on top). */
export const MAX_ALERTS_PER_POLL = 5;
/** Opening admin Home reads the calendar again when the last read is older than this. */
export const STALE_AFTER_MS = 10 * 60_000;
/** Court changes are told on Telegram only for a game starting within this long. */
export const COURT_CHANGE_ALERT_MS = 24 * 3600_000;
/** "Still booked" again this long before a canceled game (well before the 12 hour cancel-by). */
export const STILL_BOOKED_AGAIN_MS = 18 * 3600_000;
/** Keep / Remind me count "close" from this long before the game. */
export const CLOSE_MS = 3 * 86_400_000;
/** Remind me: back tomorrow (this long), or sooner when the game is close. */
export const REMIND_MS = 24 * 3600_000;
export const REMIND_CLOSE_MS = 3 * 3600_000;
/** Courts open this many days ahead at 7:00 AM (CourtReserve). The group's own setting wins when given. */
export const BOOKING_LEAD_DAYS = 14;

// ---------- The feed ----------
export interface CrEvent {
  uid: string;
  /** ISO, UTC. */
  start: string;
  end: string;
  /** Court numbers in the order the booking lists them (one booking can hold several). */
  courts: number[];
}

export type FeedRead = { ok: true; events: CrEvent[] } | { ok: false; why: 'empty' | 'not_ical' | 'cut' | 'unreadable' };

/** A real time zone name (TZID=America/Chicago), else null. */
function zoneOf(params: string): string | null {
  const m = /;TZID=("?)([^;:"]+)\1/i.exec(params);
  if (!m) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: m[2] });
    return m[2];
  } catch {
    return null;
  }
}

/**
 * "20261208T003000Z" (UTC) to ms. A time with TZID= is read on that zone's wall clock; a time with neither (never seen in this feed) on the
 * group's. A date with no time (an all-day event, VALUE=DATE) is not a court booking: null.
 */
function icalTime(value: string, params: string, tz: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(value.trim());
  if (!m || /;VALUE=DATE(?!-)/i.test(params)) return null;
  const [y, mo, d, h, mi, , z] = m.slice(1);
  if (z === 'Z') return Date.UTC(+y, +mo - 1, +d, +h, +mi);
  return zonedTimeToUtc(+y, +mo, +d, +h, +mi, zoneOf(params) ?? tz);
}

/** iCal text escapes: \, \; \n \\. */
function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Court numbers in a DESCRIPTION: "Court #1 - JPMorgan Chase" gives [1]; "Court #15, Court #16" gives [15, 16]. The venue suffix is dropped. */
export function courtsOf(description: string): number[] {
  const out: number[] = [];
  for (const m of description.matchAll(/court\s*#?\s*(\d{1,3})/gi)) {
    const n = Number(m[1]);
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * The feed's text to bookings. Only events titled "Pickleball" count (every booking is). Every failure below is a BROKEN read: the site keeps
 * the last good copy and changes nothing. Not a calendar at all: not_ical. Cut off (no END:VCALENDAR): cut. No event: empty. Events, but not
 * one of them a readable "Pickleball" booking (CourtReserve renamed the title, or changed how times are written): unreadable.
 */
export function parseFeed(text: string, tz = 'America/Detroit'): FeedRead {
  if (typeof text !== 'string' || !/BEGIN:VCALENDAR/i.test(text)) return { ok: false, why: 'not_ical' };
  if (!/^END:VCALENDAR\s*$/im.test(text)) return { ok: false, why: 'cut' };
  // Unfold: a line that starts with a space or a tab continues the one before it.
  const lines = text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events: CrEvent[] = [];
  let cur: Record<string, string> | null = null;
  let any = false;
  for (const line of lines) {
    if (/^BEGIN:VEVENT\s*$/i.test(line)) {
      cur = {};
      any = true;
      continue;
    }
    if (/^END:VCALENDAR\s*$/i.test(line)) break;
    if (/^END:VEVENT\s*$/i.test(line)) {
      if (cur) {
        const ev = eventOf(cur, tz);
        if (ev) events.push(ev);
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const name = head.split(';')[0].trim().toUpperCase();
    if (!(name in cur)) {
      cur[name] = line.slice(colon + 1);
      // The parameters (";TZID=America/Chicago", ";VALUE=DATE"), kept for the times.
      cur[`${name};`] = head.slice(head.split(';')[0].length);
    }
  }
  if (!any) return { ok: false, why: 'empty' };
  if (events.length === 0) return { ok: false, why: 'unreadable' };
  events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.uid.localeCompare(b.uid));
  return { ok: true, events };
}

function eventOf(raw: Record<string, string>, tz: string): CrEvent | null {
  if (unescapeText(raw.SUMMARY ?? '').trim().toLowerCase() !== 'pickleball') return null;
  const start = icalTime(raw.DTSTART ?? '', raw['DTSTART;'] ?? '', tz);
  const end = icalTime(raw.DTEND ?? '', raw['DTEND;'] ?? '', tz);
  if (start === null || end === null || end <= start) return null;
  const uid = unescapeText(raw.UID ?? '').trim() || `t${start}`;
  return { uid: uid.slice(0, 120), start: new Date(start).toISOString(), end: new Date(end).toISOString(), courts: courtsOf(unescapeText(raw.DESCRIPTION ?? '')) };
}

/** The bookings in a fixed order and a short fingerprint: the same bookings always give the same version. */
export function feedVersion(events: readonly CrEvent[]): string {
  const s = events.map((e) => `${e.uid}|${e.start}|${e.end}|${e.courts.join(',')}`).join(';');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// ---------- The site's side ----------
export interface CrGame {
  id: string;
  startsAt: string;
  endsAt: string;
  canceled: boolean;
  canceledAt?: string | null;
  /** Zip 212: the game's saved cancel-by (missing or null: 12 hours before the start). */
  cancelBy?: string | null;
  booked: boolean;
  court: number | null;
  /** Zip 172: 2 for a 2-court game (missing or 1: one court), and its second court. */
  courts?: number | null;
  court2?: number | null;
  /** People in (the organizer counts). */
  inCount: number;
  finalized?: boolean;
  /** Hidden from the lists (Money page rework): no card. */
  hiddenFromList?: boolean;
}

export interface CrTour {
  id: string;
  name: string;
  /** "YYYY-MM-DD" (Eastern). */
  date: string;
  /** The plan's end as it stands now, minutes after midnight that day (the night's own estimate once it runs); null: not known. */
  planEndMin: number | null;
}

/** The game marks (task_log rows) the rules read, by game id. */
export interface CrMarks {
  seen: ReadonlyMap<string, string>;
  gone: ReadonlySet<string>;
  hold: ReadonlyMap<string, string>;
  keep: ReadonlyMap<string, string>;
  remind: ReadonlyMap<string, string>;
  /** Got it on the may run long card: tournament id to the plan end (minutes) it was tapped for. */
  gotIt: ReadonlyMap<string, number>;
  /** Zip 193: game id to the booking start it has had, and the start before the read fixed it ('': it matched by itself). CR_FIXED. */
  fixed?: ReadonlyMap<string, { to: string; from: string }>;
}

export const NO_MARKS: CrMarks = { seen: new Map(), gone: new Set(), hold: new Map(), keep: new Map(), remind: new Map(), gotIt: new Map() };

export interface CrInput {
  nowMs: number;
  tz: string;
  events: readonly CrEvent[];
  games: readonly CrGame[];
  tours: readonly CrTour[];
  marks: CrMarks;
  bookingLeadDays?: number;
  /** Zip 212: games whose final call already went (shared/finalCall.ts). */
  finalCalled?: ReadonlySet<string>;
}

/** "2026-12-08", the Eastern date of a time. */
export function dayKey(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

const minuteOf = (ms: number, tz: string) => {
  const p = localParts(ms, tz);
  return p.hour * 60 + p.minute;
};
const validCourt = (n: number | undefined) => (n !== undefined && Number.isInteger(n) && n >= 1 && n <= 16 ? n : null);

/** Do two time spans share any time? Back to back (one ends exactly when the next starts) does not. */
export function overlaps(s1: number, e1: number, s2: number, e2: number): boolean {
  return s1 < e2 && s2 < e1;
}
/** A span's end in ms; a missing or broken end counts as a 2 hour span. */
const endOf = (start: string, end: string | null | undefined) => {
  const s = Date.parse(start);
  const e = end ? Date.parse(end) : NaN;
  return Number.isFinite(e) && e > s ? e : s + 7_200_000;
};

/** One Eastern date: the bookings and games on it, paired. */
interface Day {
  date: string;
  tour: CrTour | null;
  events: CrEvent[];
  live: CrGame[];
  canceled: CrGame[];
  /** game id to its booking: the same start, or (one game, one booking left) the booking at another time. */
  pair: Map<string, { ev: CrEvent; exact: boolean }>;
  /** Bookings no game took. */
  free: CrEvent[];
}

function daysOf(i: CrInput): Day[] {
  const days = new Map<string, Day>();
  const day = (date: string) => {
    let d = days.get(date);
    if (!d) {
      d = { date, tour: i.tours.find((t) => t.date === date) ?? null, events: [], live: [], canceled: [], pair: new Map(), free: [] };
      days.set(date, d);
    }
    return d;
  };
  // Only what is still ahead: past bookings drop off the feed fast, and a game that started is over for the calendar.
  for (const e of i.events) if (Date.parse(e.start) > i.nowMs) day(dayKey(Date.parse(e.start), i.tz)).events.push(e);
  for (const g of i.games) {
    if (Date.parse(g.startsAt) <= i.nowMs) continue;
    const d = day(dayKey(Date.parse(g.startsAt), i.tz));
    (g.canceled ? d.canceled : d.live).push(g);
  }
  for (const d of days.values()) {
    d.events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    d.live.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const left = [...d.events];
    for (const g of d.live) {
      const k = left.findIndex((e) => Date.parse(e.start) === Date.parse(g.startsAt));
      if (k >= 0) d.pair.set(g.id, { ev: left.splice(k, 1)[0], exact: true });
    }
    const unpaired = d.live.filter((g) => !d.pair.has(g.id));
    if (unpaired.length === 1 && left.length === 1) d.pair.set(unpaired[0].id, { ev: left.splice(0, 1)[0], exact: false });
    d.free = left;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- What to change (the clock, and Home when the last read is old) ----------
export interface SyncPlan {
  /** Set Booked, with this court (null: leave the court as it is). `courtFrom`: the court before, when it changes. */
  book: {
    id: string;
    uid: string;
    court: number | null;
    courtFrom: number | null;
    wasBooked: boolean;
    /** Zip 172: the booking's court count and second court (null: the booking lists no court, leave them). */
    courts?: 1 | 2 | null;
    court2?: number | null;
  }[];
  /** The calendar's own booking is gone: set Not booked (never cancel). `gone`: players are in (the card and the Telegram). */
  unbook: { id: string; gone: boolean }[];
  /** A booking with no game that day: make the game (Booked, the court, Alex in). */
  create: { startsAt: string; endsAt: string; court: number | null; uid: string; courts?: 1 | 2; court2?: number | null }[];
  /** Bookings that would have made a game but waited for the next read (more than MAX_CREATES_PER_POLL). */
  waiting: number;
  /** Marks to write or drop. */
  seen: { id: string; uid: string }[];
  dropHold: string[];
  /** The calendar's booking went away from a game Alex had already set to Not booked: only its "seen" mark goes. */
  forget: string[];
  /** The booking came back: the Court is gone card goes (and may be told again if it vanishes again). */
  back: string[];
  /** Zip 193: games whose time matches their booking for the first time (the CR_FIXED mark). */
  matched: { id: string; start: string }[];
}

/**
 * What the calendar changes now. The calendar wins, except: a game Alex set to Not booked by hand while this same booking was showing keeps
 * his choice until the booking changes (CR_HOLD); a game Booked by hand that the calendar never showed is left alone (someone else may have
 * booked it). Nothing is ever canceled or deleted here, and a broken or empty read never gets this far (the server keeps the last good copy).
 */
export function syncPlan(i: CrInput): SyncPlan {
  const out: SyncPlan = { book: [], unbook: [], create: [], waiting: 0, seen: [], dropHold: [], forget: [], back: [], matched: [] };
  for (const d of daysOf(i)) {
    // A tournament night's bookings belong to the tournament (rule 3), never to a game on that date: such a game is left exactly as it is
    // (never booked, never unbooked, its marks kept).
    for (const g of d.tour ? [] : d.live) {
      const p = d.pair.get(g.id);
      const ev = p?.ev;
      // A hold only means something while the game is Not booked: Booked by hand since then drops it (no write at the tap itself).
      const hold = g.booked ? undefined : i.marks.hold.get(g.id);
      if (g.booked && i.marks.hold.has(g.id)) out.dropHold.push(g.id);
      if (ev) {
        if (hold !== undefined && hold === ev.uid) continue;
        if (hold !== undefined) out.dropHold.push(g.id);
        // Zip 172: the calendar is the source for the courts: one booking with 2 courts (one event, "Court #15, Court #16") sets 2 courts and
        // both numbers (lowest first); a booking with 1 court sets 1 court (the second court canceled in CourtReserve flips the game back).
        const cal = courtSet(ev.courts);
        const court = cal.court;
        const courtChanges = court !== null && court !== g.court;
        const gCourts = g.courts === 2 ? 2 : 1;
        const gCourt2 = gCourts === 2 ? (g.court2 ?? null) : null;
        // A finalized game keeps its courts (its price and court cost are settled).
        const courtsChange = !g.finalized && cal.courts !== null && (cal.courts !== gCourts || cal.court2 !== gCourt2);
        // "Court changed" only when the game's court is no longer one of the booking's courts (a second court added is not a change).
        const moved = courtChanges && g.court !== null && !cal.list.includes(g.court);
        if (!g.booked || courtChanges || courtsChange)
          out.book.push({ id: g.id, uid: ev.uid, court: courtChanges ? court : null, courtFrom: moved ? g.court : null, wasBooked: g.booked, ...(courtsChange ? { courts: cal.courts, court2: cal.court2 } : {}) });
        if (i.marks.seen.get(g.id) !== ev.uid) out.seen.push({ id: g.id, uid: ev.uid });
        if (i.marks.gone.has(g.id)) out.back.push(g.id);
        if (p.exact && i.marks.fixed?.get(g.id)?.to !== ev.start) out.matched.push({ id: g.id, start: ev.start });
        continue;
      }
      // Alex already said Not booked for this booking: it going away changes nothing more (the marks just go).
      if (hold !== undefined) {
        out.dropHold.push(g.id);
        if (i.marks.seen.has(g.id)) out.forget.push(g.id);
      } else if (i.marks.seen.has(g.id)) out.unbook.push({ id: g.id, gone: g.inCount > 0 });
    }
    // Rule 1: a booking no game took makes its own game. Never on a tournament night (rule 3). Never when it overlaps a game already there
    // (live or canceled: rule 9 covers a canceled one), and of two bookings at the same time only the first (the overlap alert covers the other).
    // One game that is still unpaired (rule 5: its booking moved) is the Fix time card, never a new game.
    if (!d.tour && d.free.length > 0 && d.live.every((g) => d.pair.has(g.id))) {
      const taken = [...d.live, ...d.canceled].map((g) => ({ s: Date.parse(g.startsAt), e: endOf(g.startsAt, g.endsAt) }));
      for (const ev of d.free) {
        const s = Date.parse(ev.start);
        const e = endOf(ev.start, ev.end);
        if (taken.some((t) => overlaps(s, e, t.s, t.e))) continue;
        taken.push({ s, e });
        if (out.create.length < MAX_CREATES_PER_POLL) {
          const cal = courtSet(ev.courts);
          out.create.push({ startsAt: ev.start, endsAt: ev.end, court: cal.court, uid: ev.uid, ...(cal.courts === 2 ? { courts: 2 as const, court2: cal.court2 } : {}) });
        } else out.waiting++;
      }
    }
  }
  return out;
}

/** Zip 172: a booking's courts as the site keeps them: the valid numbers lowest first, 2 courts when it lists two or more (else 1), none listed: null. */
export function courtSet(courts: readonly number[]): { list: number[]; court: number | null; courts: 1 | 2 | null; court2: number | null } {
  const list = [...new Set(courts.map(validCourt).filter((c): c is number => c !== null))].sort((a, b) => a - b);
  if (list.length === 0) return { list, court: null, courts: null, court2: null };
  return { list, court: list[0], courts: list.length >= 2 ? 2 : 1, court2: list.length >= 2 ? list[1] : null };
}

/**
 * Zip 212: the games whose court the calendar still shows booked, canceled ones too. A live game: it has a booking that day (as paired
 * above). A canceled game: a booking no live game took, one booking per game, the closest start first; with another game live that day it
 * must overlap the canceled game's time. A tournament night's bookings are the tournament's.
 */
export function calendarBookedGames(i: CrInput): Set<string> {
  const out = new Set<string>();
  for (const d of daysOf(i)) {
    if (d.tour) continue;
    for (const id of d.pair.keys()) out.add(id);
    for (const ev of d.free) {
      const s = Date.parse(ev.start);
      const g = d.canceled
        .filter((x) => !out.has(x.id) && (d.live.length === 0 || overlaps(s, endOf(ev.start, ev.end), Date.parse(x.startsAt), endOf(x.startsAt, x.endsAt))))
        .sort((a, b) => Math.abs(Date.parse(a.startsAt) - s) - Math.abs(Date.parse(b.startsAt) - s))[0];
      if (g) out.add(g.id);
    }
  }
  return out;
}

/**
 * Zip 212: does the final call stand in for this "canceled, court still booked" ping? Only for a game canceled before the final-call time:
 * from 30 minutes before that time (it is about to go, or going) and, once it went, for the first ping and any repeat due within 30 minutes
 * of it. If it never goes, the ping goes as before once the hour's catch-up is over.
 */
function finalCallCovers(i: CrInput, g: CrGame | undefined, dueMs: number | null): boolean {
  if (!g || g.finalized) return false;
  const final = finalCallMs(g.cancelBy ? Date.parse(g.cancelBy) : Date.parse(g.startsAt) - CANCEL_BY_HOURS * 3600_000, i.tz);
  if (g.canceledAt && Date.parse(g.canceledAt) >= final) return false;
  if (i.nowMs >= final - FINAL_CALL_NEAR_MS && i.nowMs < final + 2 * FINAL_CALL_NEAR_MS) return true;
  if (!i.finalCalled?.has(g.id)) return false;
  return dueMs === null || Math.abs(dueMs - final) <= FINAL_CALL_NEAR_MS;
}

// ---------- What to show and send ----------
export type CrIssue =
  | { kind: 'mismatch'; id: string; date: string; siteStart: string; crStart: string; crEnd: string; /** Zip 193 (CR_FIXED): Alex moved it off this booking time himself, after the read fixed it (no card) or after it matched. */ byHand?: 'fixed' | 'matched' }
  | { kind: 'two'; date: string; starts: string[] }
  | { kind: 'two_courts'; date: string; id: string | null; start: string; courts: number[] }
  | { kind: 'gone'; id: string; date: string; start: string; inCount: number }
  | { kind: 'still_booked'; id: string; date: string; start: string; canceledAt: string | null }
  | { kind: 'nocourt'; id: string; date: string; start: string }
  | { kind: 'long'; tourId: string; name: string; date: string; planEndMin: number; bookedUntilMin: number };

/** Is the No court card hidden by Keep or Remind me right now? */
export function noCourtHidden(startMs: number, nowMs: number, keepAt: string | undefined, remindAt: string | undefined): boolean {
  if (keepAt !== undefined) {
    const kept = Date.parse(keepAt);
    // Keep: quiet until 3 days before the game; tapped inside those 3 days, quiet for good (the morning Telegram still goes).
    if (kept >= startMs - CLOSE_MS || nowMs < startMs - CLOSE_MS) return true;
  }
  if (remindAt !== undefined && nowMs < remindUntil(Date.parse(remindAt), startMs)) return true;
  return false;
}

/** Remind me: back tomorrow (24 hours), or at 3 days before the game if that comes first; a game already that close: back in 3 hours. */
export function remindUntil(tappedMs: number, startMs: number): number {
  if (startMs - tappedMs <= CLOSE_MS) return tappedMs + REMIND_CLOSE_MS;
  return Math.min(tappedMs + REMIND_MS, startMs - CLOSE_MS);
}

/** When courts open for a game: `lead` days before its date at 7:00 AM Eastern. */
export function courtOpensMs(startMs: number, tz: string, lead = BOOKING_LEAD_DAYS): number {
  const p = localParts(startMs, tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day - lead));
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 7, 0, tz);
}

/** Zip 193: a time the calendar read fixed by itself ("Time fixed to 8:30 PM"), while the game still has that time. */
export interface CrFixed {
  id: string;
  start: string;
  from: string;
}

export function fixedTimes(games: readonly CrGame[], marks: CrMarks, nowMs: number): CrFixed[] {
  return games
    .filter((g) => !g.canceled && Date.parse(g.startsAt) > nowMs && marks.fixed?.get(g.id)?.to === g.startsAt && !!marks.fixed.get(g.id)!.from)
    .map((g) => ({ id: g.id, start: g.startsAt, from: marks.fixed!.get(g.id)!.from }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** At most this many No court cards (soonest first), as the old "no court yet" did. */
export const NO_COURT_CARDS = 2;

/**
 * Every card the calendar asks for right now, from the last good copy of the feed and the games as they are. Called by Home (cards) and by
 * the clock (Telegrams), so they agree.
 */
export function courtIssues(i: CrInput): CrIssue[] {
  const out: CrIssue[] = [];
  const noCourt: CrIssue[] = [];
  const lead = i.bookingLeadDays ?? BOOKING_LEAD_DAYS;
  for (const d of daysOf(i)) {
    if (d.tour) {
      // Rule 11: the plan's end against the latest booked end that night (only when the calendar shows a booking for it).
      if (d.events.length > 0 && d.tour.planEndMin !== null) {
        const until = Math.max(...d.events.map((e) => endMinuteOn(e, d.date, i.tz)));
        const got = i.marks.gotIt.get(d.tour.id);
        if (d.tour.planEndMin > until && !(got !== undefined && d.tour.planEndMin <= got)) {
          out.push({ kind: 'long', tourId: d.tour.id, name: d.tour.name, date: d.date, planEndMin: d.tour.planEndMin, bookedUntilMin: until });
        }
      }
      continue;
    }
    // Rule 6: two bookings the same day that overlap in time (two courts held for the same time). Different times are fine, and back to
    // back is not an overlap. The card lists every booking that day, as before.
    if (d.events.some((a, k) => d.events.some((b, m) => m > k && overlaps(Date.parse(a.start), endOf(a.start, a.end), Date.parse(b.start), endOf(b.start, b.end))))) out.push({ kind: 'two', date: d.date, starts: d.events.map((e) => e.start) });
    // Rule 7: one booking with 3 or more courts (Zip 172: a 2-court booking is a 2-court game now, made or updated by the sync: no card, no
    // Telegram; a site game holds at most 2 courts, so 3+ still asks to cancel one).
    for (const e of d.events) {
      if (e.courts.length < 3) continue;
      const g = d.live.find((x) => d.pair.get(x.id)?.ev === e) ?? null;
      out.push({ kind: 'two_courts', date: d.date, id: g?.id ?? null, start: e.start, courts: e.courts });
    }
    for (const g of d.live) {
      const p = d.pair.get(g.id);
      // Rule 5: one game and one booking that day at different times.
      if (p && !p.exact && (g.booked || i.marks.hold.get(g.id) !== p.ev.uid)) {
        const had = i.marks.fixed?.get(g.id);
        out.push({ kind: 'mismatch', id: g.id, date: d.date, siteStart: g.startsAt, crStart: p.ev.start, crEnd: p.ev.end, ...(had?.to === p.ev.start ? { byHand: had.from ? ('fixed' as const) : ('matched' as const) } : {}) });
      }
      // Rule 8: the booking vanished with players in (the mark is written by the read that saw it go), until it comes back or Keep.
      if (!p && i.marks.gone.has(g.id) && g.inCount > 0 && !g.booked && !i.marks.keep.has(g.id) && !g.hiddenFromList) {
        out.push({ kind: 'gone', id: g.id, date: d.date, start: g.startsAt, inCount: g.inCount });
        continue;
      }
      // Rule 10: no court within the booking window (never 15+ days out: courts are not open yet), and not Booked.
      const start = Date.parse(g.startsAt);
      if (!p && !g.booked && !g.finalized && !g.hiddenFromList && i.nowMs >= courtOpensMs(start, i.tz, lead) && !noCourtHidden(start, i.nowMs, i.marks.keep.get(g.id), i.marks.remind.get(g.id))) {
        noCourt.push({ kind: 'nocourt', id: g.id, date: d.date, start: g.startsAt });
      }
    }
    // Rule 9: the game was canceled on the site, but the court is still booked that day.
    if (d.live.length === 0 && d.canceled.length > 0 && d.events.length > 0) {
      const ev = d.events[0];
      const g = [...d.canceled].sort((a, b) => Math.abs(Date.parse(a.startsAt) - Date.parse(ev.start)) - Math.abs(Date.parse(b.startsAt) - Date.parse(ev.start)))[0];
      out.push({ kind: 'still_booked', id: g.id, date: d.date, start: ev.start, canceledAt: g.canceledAt ?? null });
    }
  }
  return [...out, ...noCourt.slice(0, NO_COURT_CARDS)];
}

/** The minutes after midnight on `date` a booking ends (a booking past midnight counts as later than 24:00). */
function endMinuteOn(e: CrEvent, date: string, tz: string): number {
  const end = Date.parse(e.end);
  const dayEnd = dayKey(end, tz);
  return minuteOf(end, tz) + (dayEnd > date ? 1440 : 0);
}

// ---------- Words (Eastern, 12-hour) ----------
const clean = (s: string) => s.replace(/[  ]/g, ' ');
/** "7:00 PM" */
export const crTime = (iso: string, tz: string) => clean(formatTime(iso, tz));
/** "Tue Dec 8" */
export const crDay = (iso: string, tz: string) => clean(textDay(iso, tz));
/** "10:15 PM" from minutes after midnight. */
export function minuteClock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export interface CardWords {
  title: string;
  sub: string;
}

/** The card's words for one issue. */
export function issueWords(x: CrIssue, tz: string): CardWords {
  switch (x.kind) {
    case 'mismatch':
      return { title: 'Time does not match', sub: `${crDay(x.siteStart, tz)}: site says ${crTime(x.siteStart, tz)}, CourtReserve says ${crTime(x.crStart, tz)}` };
    case 'two':
      return { title: `Two bookings ${crDay(x.starts[0], tz)}`, sub: `${andList(x.starts.map((s) => crTime(s, tz)))}. Cancel the one you don’t need.` };
    case 'two_courts':
      return { title: `${x.courts.length} courts booked for ${crDay(x.start, tz)}`, sub: `${andList(x.courts.map((c) => `Court ${c}`))}. Cancel one?` };
    case 'gone':
      return { title: `Court is gone for ${crDay(x.start, tz)}, ${x.inCount} in`, sub: 'CourtReserve no longer shows the booking. Keep the game or cancel it.' };
    case 'still_booked':
      return { title: `Court still booked for ${crDay(x.start, tz)}`, sub: `The game is canceled on the site. Cancel ${crTime(x.start, tz)} court on CourtReserve.` };
    case 'nocourt':
      return { title: `No court booked for ${crDay(x.start, tz)}`, sub: 'You can book it on CourtReserve now' };
    case 'long':
      return { title: `${x.name} may run long`, sub: `Plan ends about ${minuteClock(x.planEndMin)}, court is booked until ${minuteClock(x.bookedUntilMin)}` };
  }
}

export interface CrAlert {
  /** The claim row: per game (sessionId set, task) or for the group (sessionId null, task holds the date). Sent at most once. */
  sessionId: string | null;
  task: string;
  text: string;
}

export interface AlertLinks {
  /** CourtReserve's own bookings page (where a court is canceled). */
  bookings: string;
}

/** "tonight", "today", "tomorrow" or "Tue Dec 8". */
function whenWords(iso: string, nowMs: number, tz: string): string {
  const day = dayKey(Date.parse(iso), tz);
  if (day === dayKey(nowMs, tz)) return localParts(Date.parse(iso), tz).hour >= 17 ? 'tonight' : 'today';
  const t = localParts(nowMs, tz);
  const next = new Date(Date.UTC(t.year, t.month - 1, t.day + 1));
  const tomorrow = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  return day === tomorrow ? 'tomorrow' : crDay(iso, tz);
}

/**
 * The Telegrams this read asks for: rule 2 (a court change within 24 hours), 6, 7, 8 and 9 (and 9's second one 18 hours before). Each has
 * its own claim, so the same one is never sent twice. A new game (rule 1), Fix time (5), No court (10) and may run long (11) send nothing.
 */
export function crAlerts(i: CrInput, plan: SyncPlan, issues: readonly CrIssue[], links: AlertLinks): CrAlert[] {
  const out: CrAlert[] = [];
  const tz = i.tz;
  const games = new Map(i.games.map((g) => [g.id, g]));
  for (const b of plan.book) {
    const g = games.get(b.id);
    if (!g || b.court === null || b.courtFrom === null || !b.wasBooked) continue;
    const start = Date.parse(g.startsAt);
    if (start - i.nowMs > COURT_CHANGE_ALERT_MS) continue;
    const when = whenWords(g.startsAt, i.nowMs, tz);
    out.push({ sessionId: g.id, task: `cr_court:${b.court}`, text: `Court changed: Court ${b.courtFrom} to Court ${b.court}, ${when} at ${crTime(g.startsAt, tz)}.` });
  }
  for (const x of issues) {
    if (x.kind === 'two') {
      out.push({ sessionId: null, task: `cr_two:${x.date}`, text: `Two bookings ${crDay(x.starts[0], tz)}: ${andList(x.starts.map((s) => crTime(s, tz)))}. Cancel one: ${links.bookings}` });
    } else if (x.kind === 'two_courts') {
      const text = `${x.courts.length} courts booked for ${crDay(x.start, tz)}. Cancel one: ${links.bookings}`;
      // Keyed by the day, never by the game: the read that creates the game sends it before the game exists, and must not send it again after.
      out.push({ sessionId: null, task: `cr_2c:${x.date}`, text });
    } else if (x.kind === 'gone') {
      out.push({ sessionId: x.id, task: CR_GONE, text: `Court is gone for ${crDay(x.start, tz)}, ${x.inCount} in. CourtReserve no longer shows the booking. Keep the game or cancel it on Home.` });
    } else if (x.kind === 'still_booked') {
      const start = Date.parse(x.start);
      const words = `${crDay(x.start, tz)} is canceled on the site, but the ${crTime(x.start, tz)} court is still booked. Your bookings: ${links.bookings}`;
      if (!finalCallCovers(i, games.get(x.id), null)) out.push({ sessionId: x.id, task: 'cr_cxl', text: words });
      // Again 18 hours before, only when the first one went before that (a late cancel gets the one message).
      const canceledAt = x.canceledAt ? Date.parse(x.canceledAt) : 0;
      const again = start - STILL_BOOKED_AGAIN_MS;
      if (i.nowMs >= again && canceledAt < again && !finalCallCovers(i, games.get(x.id), again)) out.push({ sessionId: x.id, task: 'cr_cxl18', text: `Reminder: ${words}` });
    }
  }
  return out;
}

/**
 * Zip 138 (🎾138.calendar-hour): the can't-read Telegram goes only after the calendar has been unreadable for an hour in a row. The first
 * failed read of a streak leaves a mark (task_log, no game, no new column: its time is when that streak began); any good read removes it.
 * A streak under an hour sends nothing at all (no can't-read, so no "back" either).
 */
export const DOWN_SINCE_TASK = 'cr_down';
export const BROKEN_AFTER_MS = 60 * 60_000;
/**
 * If no read at all (good or failed) was tried for this long, the reads stopped (the sync was paused or the clock was down), so a streak from
 * before the pause is not "continuous": a failed read after the pause starts a new hour. Normal reads come every 5 minutes, so a real outage never gets near this.
 */
export const PAUSE_RESTARTS_STREAK_MS = 3 * 60 * 60_000;

/** True once the calendar has been unreadable continuously from `sinceMs` for an hour or more. */
export const brokenLongEnough = (nowMs: number, sinceMs: number): boolean => Number.isFinite(sinceMs) && nowMs - sinceMs >= BROKEN_AFTER_MS;

/** The one Telegram when the calendar can't be read for an hour (then quiet until it reads again). */
export const BROKEN_TASK = 'cr_broken';
export const BROKEN_TEXT = 'CourtReserve calendar can’t be read. Court statuses stay as they were until it works again.';

/**
 * Zip 134 (🎾134.calendar-back): the one Telegram when the calendar reads again, only after the can't-read one actually went out. The good
 * read that clears the can't-read claim leaves a "due" mark (task_log, no game) in the same step; the claim BACK_TASK is sent with the same
 * claim, retry (3 tries, 15 minutes apart) and alert switches as the can't-read one. A new outage's can't-read alert makes it due once more.
 */
export const BACK_TASK = 'cr_back';
export const BACK_DUE_TASK = 'cr_back_due';
export const BACK_TEXT = 'CourtReserve calendar is back. Court statuses are up to date.';

/** The stored copy (CR_FEED_TASK detail). */
export interface FeedCopy {
  v: 1;
  events: CrEvent[];
  /** When the copy was last read fine. */
  goodAt: string | null;
}

export function readCopy(detail: string | null | undefined): FeedCopy | null {
  if (!detail) return null;
  try {
    const x = JSON.parse(detail) as FeedCopy;
    if (!x || x.v !== 1 || !Array.isArray(x.events)) return null;
    const events = x.events.filter(
      (e) => e && typeof e.uid === 'string' && typeof e.start === 'string' && typeof e.end === 'string' && Array.isArray(e.courts) && Number.isFinite(Date.parse(e.start)),
    );
    return { v: 1, events, goodAt: typeof x.goodAt === 'string' ? x.goodAt : null };
  } catch {
    return null;
  }
}

/** The marks from task_log rows (session id, task, detail, at). */
export function marksFrom(rows: readonly { session_id: string | null; task: string; detail?: string | null; at: string }[]): CrMarks {
  const seen = new Map<string, string>();
  const gone = new Set<string>();
  const hold = new Map<string, string>();
  const keep = new Map<string, string>();
  const remind = new Map<string, string>();
  const gotIt = new Map<string, number>();
  const fixed = new Map<string, { to: string; from: string }>();
  for (const r of rows) {
    if (r.session_id) {
      if (r.task === CR_SEEN) seen.set(r.session_id, r.detail ?? '');
      else if (r.task === CR_GONE) gone.add(r.session_id);
      else if (r.task === CR_HOLD) hold.set(r.session_id, r.detail ?? '');
      else if (r.task === CR_KEEP) keep.set(r.session_id, r.at);
      else if (r.task === CR_REMIND) remind.set(r.session_id, r.at);
      else if (r.task === CR_FIXED) {
        const [to, from] = (r.detail ?? '').split('|');
        if (to) fixed.set(r.session_id, { to, from: from ?? '' });
      }
    } else if (r.task.startsWith(CR_LONG_PREFIX)) {
      const n = Number(r.detail);
      if (Number.isFinite(n)) gotIt.set(r.task.slice(CR_LONG_PREFIX.length), n);
    }
  }
  return { seen, gone, hold, keep, remind, gotIt, fixed };
}

/** Minutes after midnight (Eastern) of an ISO time, for the tournament card. */
export const minuteOfIso = (iso: string, tz: string) => minuteOf(Date.parse(iso), tz);
