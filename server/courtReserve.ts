// Zip 121 (🎾121.courtreserve): COURTRESERVE_SYNC, the server side of shared/courtReserve.ts. Ships OFF (Settings > Feature switches).
//  - The 5 minute clock (server/tasks.ts cronTick) reads Alex's CourtReserve calendar on every tick while the switch is on, BEFORE the old
//    booking alerts, so they read Booked from the calendar. Opening admin Home reads it too when the last read is older than 10 minutes (after
//    the answer is sent, so Home is never slower).
//  - The calendar link is the Cloudflare secret COURTRESERVE_FEED_URL. It is read here only, never logged, stored, sent or shown. A preview
//    (PREVIEW_CALM = "on", which only [env.preview.vars] has; no new Cloudflare variable, Zip 45's rule) never reads it: it reads the fake feed the test stages saved, and each Telegram is
//    a visible "would send" on Home instead of a message.
//  - Everything kept lives in task_log (no new table): the last good copy, the per-game marks, the Telegram claims (shared/courtReserve.ts).
//  - A broken or empty read keeps the last good copy and every status as it was. Zip 138: ONE Telegram, only once reads have failed for an hour in a row
//    (a shorter blip sends nothing, and no "back" either), then quiet until a read works again.
//    Zip 134: the read that works again sends ONE "CourtReserve calendar is back." only when that Telegram actually went out.
//  - Never cancels or deletes a game; never changes money, seats, tickets, scores or tournament data. It sets a game's court status
//    and court (as Edit game does), and creates a missing game (as Add game does) with Alex in (as his own In does).
//  - Zip 193: a game at another time than its booking moves to the booking's start by itself, once per booking time (fixTimes below).
import { holidayFor } from '../shared/holidays';
import {
  BACK_DUE_TASK,
  BACK_TASK,
  BACK_TEXT,
  BROKEN_TASK,
  BROKEN_TEXT,
  brokenLongEnough,
  calendarBookedGames,
  COURTRESERVE_SYNC,
  CR_FAKE_TASK,
  CR_FEED_TASK,
  CR_FIXED,
  CR_GONE,
  CR_HOLD,
  CR_KEEP,
  CR_LONG_PREFIX,
  CR_REMIND,
  CR_SEEN,
  CR_VERSION_PREFIX,
  courtIssues,
  courtReserveSyncAllowed,
  crAlerts,
  type CrAlert,
  type CrEvent,
  type CrGame,
  type CrInput,
  type CrIssue,
  type CrTour,
  dayKey,
  DOWN_SINCE_TASK,
  type FeedCopy,
  feedVersion,
  fixedTimes,
  issueWords,
  marksFrom,
  MAX_ALERTS_PER_POLL,
  NO_MARKS,
  overlaps,
  parseFeed,
  PAUSE_RESTARTS_STREAK_MS,
  readCopy,
  STALE_AFTER_MS,
  syncPlan,
} from '../shared/courtReserve';
import { COURTRESERVE_CANCEL_URL, DEFAULT_VENUE_NAME } from '../shared/settings';
import { FINAL_CALL_TASK } from '../shared/finalCall';
import type { CourtReserveView } from '../shared/api';
import { type AlertRow, connected, deliver, PAUSED_PREFIX, prefsOf, TIMEOUT_ERROR } from './alerts';
import type { Ctx } from './context';
import { newId } from './crypto';
import type { D1Database, D1PreparedStatement } from './db';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { audit, defaultDeadline, getSession, type GroupRow, organizerIdOf, type SessionRow, settingsOf, visibleFrom } from './repo';
import { moveGame, priceChanges } from './moveGame';
import { joinSession } from './roster';
import { hasGuestColumns, SEAT_HEADS } from './guestSpot';
import { viewOnlyCookie } from './viewOnly';
import * as v from './validate';
import type { GameOutbox } from './alertsCleanup';

/** The one switch question every feature switch asks, word for word (server/speed.ts answers it from one read when it can). */
const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";

async function forAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, COURTRESERVE_SYNC.task).first().catch(() => null);
  return !!row;
}

/** The Settings row alone. */
export const courtReserveForAll = (db: D1Database, groupId: string) => forAll(db, groupId);

export async function setCourtReserveForAll(db: D1Database, groupId: string, on: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, COURTRESERVE_SYNC.task).run();
  // Zip 138: a streak of failed reads never carries across a time the sync was off.
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, DOWN_SINCE_TASK).run();
  if (on) {
    await db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, COURTRESERVE_SYNC.task, nowIso).run();
  }
}

/**
 * Preview only: PREVIEW_CALM is "on" (only [env.preview.vars] has it; the live site never does). Then the sync (on by the preview's own
 * Settings row, like live) reads ONLY the fake calendar the 121 test stages saved (none saved: it reads nothing), and every Telegram is a
 * visible "would send" on Home, never sent. No new Cloudflare variable (Zip 45's rule).
 */
export function courtReservePreview(ctx: Pick<Ctx, 'env'>): boolean {
  return (ctx.env.PREVIEW_CALM ?? '').trim().toLowerCase() === 'on';
}

/** On: the kill switch allows it and the Settings row is on (the preview too: its own Settings row, in its own database). */
export async function courtReserveOn(ctx: Ctx, groupId: string): Promise<boolean> {
  if (!courtReserveSyncAllowed(ctx.env.COURTRESERVE_SYNC)) return false;
  return forAll(ctx.db, groupId);
}

/** Settings: the row and whether it can be switched (the kill switch). */
export async function courtReserveFlags(ctx: Ctx, groupId: string): Promise<{ on: boolean; forAll: boolean; allowed: boolean }> {
  const allowed = courtReserveSyncAllowed(ctx.env.COURTRESERVE_SYNC);
  // The kill switch off: the row is not even asked (no trip: exactly main's).
  if (!allowed) return { on: false, forAll: false, allowed };
  const all = await forAll(ctx.db, groupId);
  return { on: all, forAll: all, allowed };
}

// ---------- What the calendar rules read from the database: ONE trip ----------

/** The look-back for games: an hour before now (a game that just started still counts for the day). */
const fromIso = (nowMs: number) => new Date(nowMs - 3600_000).toISOString();

/**
 * Every CourtReserve row the rules need, word for word (the dashboard sends it in its shared trip): the group's own rows (the copy, the
 * version, the switch-like marks and claims), the marks and claims of games still ahead, and any failed tries. Three parts, each on an
 * index that already exists (idx_task_log_switch_rows, task_log_once, task_log_group), so the rows read stay small however long the log grows.
 */
export const crRowsRead = (groupId: string, nowMs: number) => ({
  // Zip 148: the group's own rows are found by name (index idx_task_log_group_names, migration 0034) instead of reading every switch row, then put in the order
  // the old read returned them (kind, time, rowid), so the answer is the same list in the same order.
  sql: `SELECT session_id, task, kind, detail, at FROM (SELECT session_id, task, kind, detail, at, rowid AS rid FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task >= 'cr_' AND task < 'cr\`' ORDER BY kind, at, rid)
    UNION ALL SELECT session_id, task, kind, detail, at FROM task_log WHERE session_id IN (SELECT id FROM sessions WHERE group_id = ?1 AND starts_at > ?2)
      AND task >= 'cr_' AND task < 'cr\`' AND kind IN ('mark', 'sent')
    UNION ALL SELECT session_id, task, kind, detail, at FROM task_log WHERE group_id = ?1 AND kind = 'failed' AND session_id IS NOT NULL AND task >= 'cr_' AND task < 'cr\`'`,
  values: [groupId, fromIso(nowMs)] as unknown[],
});

type CrRow = { session_id: string | null; task: string; kind: string; detail: string | null; at: string };

/** The rows above, for Home (answered from the dashboard's shared trip when "Fewer database trips" is on). */
export async function crRowsFor(db: D1Database, groupId: string, nowMs: number): Promise<CrRow[]> {
  const q = crRowsRead(groupId, nowMs);
  const { results } = await db.prepare(q.sql).bind(...q.values).all<CrRow>();
  return results;
}

interface Loaded {
  rows: CrRow[];
  sessions: SessionRow[];
  counts: Map<string, number>;
  tours: CrTour[];
}

/** Games still ahead (and canceled ones: rule 9), their people in, the tournament nights with a date, and every CourtReserve row. */
async function load(ctx: Ctx, group: GroupRow): Promise<Loaded> {
  const from = fromIso(ctx.nowMs);
  const heads = (await hasGuestColumns(ctx.db)) ? `SUM(${SEAT_HEADS('sp')})` : 'COUNT(*)';
  const q = crRowsRead(group.id, ctx.nowMs);
  const [rows, sessions, counts, tours] = await ctx.db.batch([
    ctx.db.prepare(q.sql).bind(...q.values),
    ctx.db.prepare('SELECT * FROM sessions WHERE group_id = ? AND starts_at > ? ORDER BY starts_at').bind(group.id, from),
    ctx.db
      .prepare(
        // Zip 141: everyone actually in counts, the organizer too (the same head count as every card; the only-me rule is money only now).
        `SELECT sp.session_id, ${heads} AS n
         FROM session_players sp JOIN sessions s ON s.id = sp.session_id
         WHERE s.group_id = ? AND s.starts_at > ? AND sp.status = 'confirmed' GROUP BY sp.session_id`,
      )
      .bind(group.id, from),
    ctx.db
      // Zip 161: any tournament with a final date that is not canceled or ended is a tournament night, sign-up status included.
      .prepare("SELECT id, name, final_date, start_minutes, minutes FROM tournaments WHERE group_id = ? AND final_date IS NOT NULL AND status NOT IN ('canceled', 'ended')")
      .bind(group.id),
  ]);
  return {
    rows: rows.results as unknown as CrRow[],
    sessions: sessions.results as unknown as SessionRow[],
    counts: new Map((counts.results as { session_id: string; n: number }[]).map((r) => [r.session_id, Number(r.n)])),
    tours: (tours.results as { id: string; name: string; final_date: string; start_minutes: number; minutes: number }[]).map((t) => ({
      id: t.id,
      name: t.name,
      date: t.final_date,
      planEndMin: Number(t.start_minutes) + Number(t.minutes),
    })),
  };
}

const gameOf = (s: SessionRow, counts: ReadonlyMap<string, number>): CrGame => ({
  id: s.id,
  startsAt: s.starts_at,
  endsAt: s.ends_at,
  canceled: s.status === 'canceled',
  canceledAt: s.canceled_at,
  cancelBy: s.cancellation_deadline_at,
  booked: s.booking_status === 'booked',
  court: typeof s.court === 'number' ? s.court : null,
  ...(s.courts === 2 ? { courts: 2, court2: typeof s.court2 === 'number' ? s.court2 : null } : {}),
  inCount: counts.get(s.id) ?? 0,
  finalized: !!s.finalized_at,
});

const copyOf = (rows: readonly CrRow[]): { copy: FeedCopy | null; at: string | null } => {
  const r = rows.find((x) => x.session_id === null && x.task === CR_FEED_TASK && x.kind === 'mark');
  return { copy: readCopy(r?.detail), at: r?.at ?? null };
};

// ---------- Reading the feed ----------

const FEED_TIMEOUT_MS = 8000;

/** The feed's text, or null when it could not be read. A preview reads only the fake feed the test stages saved (null: none saved). */
async function feedText(ctx: Ctx, rows: readonly CrRow[]): Promise<{ text: string } | { error: true } | { none: true }> {
  if (courtReservePreview(ctx)) {
    const fake = rows.find((r) => r.session_id === null && r.task === CR_FAKE_TASK && r.kind === 'mark');
    return fake ? { text: fake.detail ?? '' } : { none: true };
  }
  const url = (ctx.env.COURTRESERVE_FEED_URL ?? '').trim();
  if (!url) return { none: true };
  try {
    const doFetch = ctx.env.COURTRESERVE_FETCH ?? fetch;
    const res = await doFetch(url, { headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
    if (!res.ok) return { error: true };
    return { text: await res.text() };
  } catch {
    // Never the error's words: they could hold the address.
    return { error: true };
  }
}

// ---------- The poll ----------

export interface PollResult {
  read: 'ok' | 'broken' | 'none' | 'off';
  created: number;
  booked: number;
  unbooked: number;
  sent: number;
  /** Games whose court status this read changed, and to what (the clock's old alerts then read the new status). */
  status: Map<string, 'booked' | 'needs_booking'>;
  /** Zip 193: games this read moved to their booking's start: the row's new times. */
  moved: Map<string, Pick<SessionRow, 'starts_at' | 'ends_at' | 'cancellation_deadline_at' | 'admin_decision' | 'decision_at'>>;
  /** Zip 123: the bookings this read went by (the good read, else the last good copy), so the clock can keep booking pings quiet. */
  events?: readonly CrEvent[];
  /** Zip 212: the games those bookings still hold a court for, canceled games too (the clock's final call). */
  onCalendar?: ReadonlySet<string>;
}

const EMPTY = (read: PollResult['read']): PollResult => ({ read, created: 0, booked: 0, unbooked: 0, sent: 0, status: new Map(), moved: new Map() });

/** Who may get the Telegrams now: the clock passes its own answer; a Home read works it out (never from the demo, Pretend or view only). */
export type AlertGate = boolean | 'check';

/**
 * Read the calendar and apply it. Never throws (a failure is a quiet "broken" for this read only). `alerts`: may this read send Telegrams.
 */
export async function pollCourtReserve(ctx: Ctx, group: GroupRow, alerts: AlertGate, outbox: GameOutbox | null = null): Promise<PollResult> {
  try {
    return await pollInner(ctx, group, alerts, outbox);
  } catch {
    return EMPTY('broken');
  }
}

async function pollInner(ctx: Ctx, group: GroupRow, alerts: AlertGate, outbox: GameOutbox | null): Promise<PollResult> {
  if (ctx.env.SANDBOX || isPretend(ctx.db) || viewOnlyCookie(ctx)) return EMPTY('off');
  const loaded = await load(ctx, group);
  const got = await feedText(ctx, loaded.rows);
  if ('none' in got) return EMPTY('none');
  const { copy, at: lastTryAt } = copyOf(loaded.rows);
  const read = 'text' in got ? parseFeed(got.text, group.timezone) : null;
  const sendOk = await gate(ctx, group, alerts);
  if (!read || !read.ok) {
    // Broken, empty or not a calendar: keep the last good copy and every status; one Telegram until it reads again.
    await writeCopy(ctx, group, copy ?? { v: 1, events: [], goodAt: null }, false);
    // Zip 138: the Telegram waits until this streak of failed reads is an hour old. The first failed read leaves the streak's start (kept in
    // task_log, so a restart or redeploy never forgets it); a read that works removes it below. Two reads at once keep the earlier one.
    const found = loaded.rows.find((r) => r.session_id === null && r.task === DOWN_SINCE_TASK && r.kind === 'mark');
    // Reads that stopped for hours (the sync paused, the clock down) end the old streak: this failed read starts a new hour.
    const paused = !!found && !!lastTryAt && ctx.nowMs - Date.parse(lastTryAt) > PAUSE_RESTARTS_STREAK_MS;
    const down = paused ? undefined : found;
    if (!down) {
      await ctx.db.batch([
        ...(paused ? [ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, DOWN_SINCE_TASK)] : []),
        ctx.db
          .prepare(
            `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?1, ?2, NULL, ?3, 'mark', NULL, ?4
             WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ?2 AND session_id IS NULL AND task = ?3 AND kind = 'mark')`,
          )
          .bind(newId(), group.id, DOWN_SINCE_TASK, ctx.nowIso),
      ]);
    }
    const since = down ? Date.parse(down.at) : ctx.nowMs;
    const sent = sendOk && brokenLongEnough(ctx.nowMs, since) ? await send(ctx, group, [{ sessionId: null, task: BROKEN_TASK, text: BROKEN_TEXT }], loaded.rows) : 0;
    const held = copy && calendarBookedGames({ nowMs: ctx.nowMs, tz: group.timezone, events: copy.events, games: loaded.sessions.map((s) => gameOf(s, loaded.counts)), tours: loaded.tours, marks: NO_MARKS });
    return { ...EMPTY('broken'), sent, ...(copy ? { events: copy.events, onCalendar: held! } : {}) };
  }
  // Zip 138: it reads, so the streak of failed reads (if any) is over; the next failure starts a new hour.
  if (loaded.rows.some((r) => r.session_id === null && r.task === DOWN_SINCE_TASK && r.kind === 'mark')) {
    await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, DOWN_SINCE_TASK).run();
  }
  // It reads again: the broken Telegram may go again next time.
  // Zip 134: when the can't-read Telegram went out, this same step makes the "calendar is back" one due (alerts allowed now; else nothing).
  let backRows: readonly CrRow[] = loaded.rows;
  let backDue = loaded.rows.some((r) => r.session_id === null && r.task === BACK_DUE_TASK && r.kind === 'mark');
  if (loaded.rows.some((r) => r.session_id === null && r.task === BROKEN_TASK && r.kind === 'sent')) {
    const brokenSent = "EXISTS (SELECT 1 FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = ?2 AND kind = 'sent')";
    const ops = sendOk
      ? [
          // Only while the claim is still there, so two reads at once make it due once: the last outage's "back" claim and tries go first.
          ctx.db.prepare(`DELETE FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = ?3 AND kind IN ('sent', 'failed') AND ${brokenSent}`).bind(group.id, BROKEN_TASK, BACK_TASK),
          ctx.db
            .prepare(
              `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT ?4, ?1, NULL, ?3, 'mark', NULL, ?5
               WHERE ${brokenSent} AND NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = ?3 AND kind = 'mark')`,
            )
            .bind(group.id, BROKEN_TASK, BACK_DUE_TASK, newId(), ctx.nowIso),
        ]
      : [];
    const done = await ctx.db.batch([...ops, ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind IN ('sent', 'failed')").bind(group.id, BROKEN_TASK)]);
    if (sendOk && (done[done.length - 1].meta?.changes ?? 0) > 0) {
      // This read cleared the claim: the last outage's "back" rows are gone, so they no longer hold this one back.
      backDue = true;
      backRows = loaded.rows.filter((r) => !(r.session_id === null && r.task === BACK_TASK));
    }
  }
  if (backDue && !sendOk) {
    // The alerts are off (or Telegram is not set up): nothing is sent, and nothing old goes out later.
    await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, BACK_DUE_TASK).run();
    backDue = false;
  }
  const changedCopy = !copy || feedVersion(copy.events) !== feedVersion(read.events);
  await writeCopy(ctx, group, { v: 1, events: read.events, goodAt: ctx.nowIso }, changedCopy);

  const marks = marksFrom(loaded.rows.filter((r) => r.kind === 'mark'));
  const games = loaded.sessions.map((s) => gameOf(s, loaded.counts));
  const finalCalled = new Set(loaded.rows.filter((r) => r.kind === 'sent' && r.task === FINAL_CALL_TASK).map((r) => r.session_id ?? ''));
  const input: CrInput = { nowMs: ctx.nowMs, tz: group.timezone, events: read.events, games, tours: loaded.tours, marks, bookingLeadDays: settingsOf(group).bookingLeadDays, finalCalled };
  const plan = syncPlan(input);
  const result: PollResult = { read: 'ok', created: 0, booked: 0, unbooked: 0, sent: 0, status: new Map(), moved: new Map(), events: read.events };
  const byId = new Map(loaded.sessions.map((s) => [s.id, s]));
  const markOps: ReturnType<D1Database['prepare']>[] = [];
  const delMark = (id: string, task: string) => ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(id, task);
  const addMark = (id: string, task: string, detail: string | null) =>
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'mark', ?, ?)").bind(newId(), group.id, id, task, detail, ctx.nowIso);

  for (const b of plan.book) {
    const s = byId.get(b.id);
    if (!s) continue;
    // Only while the row is still as this read found it: not Booked yet, or still on another court.
    // Zip 172: the courts count changes the price and the court cost, so only while the game's money is open (not finalized, no price lock).
    const two = b.courts === 1 || b.courts === 2;
    const parts = [
      ...(!b.wasBooked ? ["booking_status <> 'booked'"] : []),
      ...(b.court !== null ? ['court IS NOT ?'] : []),
      ...(two ? ['(MONEY_OPEN AND COALESCE(courts, 1) IS NOT ?)', 'court2 IS NOT ?'] : []),
    ];
    const moneyOpen = `finalized_at IS NULL AND NOT EXISTS (SELECT 1 FROM task_log pl WHERE pl.session_id = sessions.id AND pl.task = 'price_lock' AND pl.kind = 'mark')`;
    const still = parts.length ? `(${parts.join(' OR ').replace('MONEY_OPEN', moneyOpen)})` : '1';
    const stillValues = [...(b.court !== null ? [b.court] : []), ...(two ? [b.courts, b.court2 ?? null] : [])];
    const courtsSet = two ? `courts = CASE WHEN ${moneyOpen} THEN ? ELSE courts END, court2 = ?,` : '';
    const r = await ctx.db
      .prepare(
        `UPDATE sessions SET booking_status = 'booked', status = 'booked', venue_name = COALESCE(venue_name, ?),
           cancellation_deadline_at = COALESCE(cancellation_deadline_at, ?),
           court_state = CASE WHEN court_state = 'waitlist' THEN NULL ELSE court_state END,
           ${b.court !== null ? 'court = ?,' : ''} ${courtsSet} updated_at = ?
         WHERE id = ? AND status <> 'canceled' AND ${still}`,
      )
      .bind(
        group.venue_name || DEFAULT_VENUE_NAME,
        defaultDeadline(s.starts_at, settingsOf(group)),
        ...(b.court !== null ? [b.court] : []),
        ...(two ? [b.courts, b.court2 ?? null] : []),
        ctx.nowIso,
        s.id,
        ...stillValues,
      )
      .run();
    // Another read (the clock and a Home read at once) got there first: nothing changes, nothing is written to History twice.
    if (r.meta.changes !== 1) continue;
    if (!b.wasBooked) {
      result.booked++;
      result.status.set(s.id, 'booked');
      await audit(ctx.db, group.id, s.id, 'court_booked', { promoted: 0, source: 'courtreserve' }, ctx.nowIso);
      // The same "booked at" the switch saves, so alerts whose time already passed stay quiet (shared/tasks.ts alertIf).
      markOps.push(delMark(s.id, 'court_booked'), addMark(s.id, 'court_booked', null));
    }
    if (b.court !== null && !two) await audit(ctx.db, group.id, s.id, 'session_court_changed', { from: b.courtFrom ?? s.court ?? null, to: b.court, source: 'courtreserve' }, ctx.nowIso);
    if (two) await audit(ctx.db, group.id, s.id, 'session_courts_changed', { fromCourts: s.courts === 2 ? 2 : 1, courts: b.courts, court: b.court ?? s.court ?? null, court2: b.court2 ?? null, source: 'courtreserve' }, ctx.nowIso);
  }
  for (const u of plan.unbook) {
    const s = byId.get(u.id);
    if (!s) continue;
    if (s.booking_status === 'booked') {
      const r = await ctx.db
        .prepare(
          `UPDATE sessions SET booking_status = 'needs_booking', status = 'planned',
             court_state = CASE WHEN court_state IN ('waitlist', 'opened') THEN NULL ELSE court_state END, updated_at = ?
           WHERE id = ? AND status <> 'canceled' AND booking_status = 'booked'`,
        )
        .bind(ctx.nowIso, s.id)
        .run();
      if (r.meta.changes === 1) {
        result.unbooked++;
        result.status.set(s.id, 'needs_booking');
        await audit(ctx.db, group.id, s.id, 'court_not_booked', { source: 'courtreserve' }, ctx.nowIso);
        markOps.push(delMark(s.id, 'court_booked'));
      }
    }
    markOps.push(delMark(s.id, CR_SEEN));
    if (u.gone) markOps.push(delMark(s.id, CR_GONE), delMark(s.id, CR_KEEP), addMark(s.id, CR_GONE, null));
  }
  for (const x of plan.seen) markOps.push(delMark(x.id, CR_SEEN), addMark(x.id, CR_SEEN, x.uid));
  for (const id of plan.dropHold) markOps.push(delMark(id, CR_HOLD));
  for (const id of plan.forget) markOps.push(delMark(id, CR_SEEN));
  for (const x of plan.matched) markOps.push(delMark(x.id, CR_FIXED), addMark(x.id, CR_FIXED, `${x.start}|`));
  for (const id of plan.back) {
    markOps.push(delMark(id, CR_GONE), ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind IN ('sent', 'failed')").bind(id, CR_GONE));
  }
  if (markOps.length) await ctx.db.batch(markOps);
  for (const c of plan.create) if (await createGame(ctx, group, c)) result.created++;

  // Zip 185: a holiday game's "hours confirmed?" answers itself once the calendar shows a court that day (the venue takes bookings, so it is
  // open). Only ever confirmed here: a booking that goes away takes nothing back. Once Alex undid it by hand, only he confirms it again.
  const bookedOn = new Set(read.events.map((e) => dayKey(Date.parse(e.start), group.timezone)));
  for (const s of loaded.sessions) {
    if (s.holiday_hours_ok_at || s.status === 'canceled' || !holidayFor(s.starts_at, group.timezone) || !bookedOn.has(dayKey(Date.parse(s.starts_at), group.timezone))) continue;
    const r = await ctx.db.prepare("UPDATE sessions SET holiday_hours_ok_at = ?1, updated_at = ?1 WHERE id = ?2 AND holiday_hours_ok_at IS NULL AND NOT EXISTS (SELECT 1 FROM admin_audit_log a WHERE a.group_id = ?3 AND a.action = 'holiday_hours_unconfirmed' AND a.session_id = ?2)").bind(ctx.nowIso, s.id, group.id).run();
    if (r.meta.changes === 1) await audit(ctx.db, group.id, s.id, 'holiday_hours_confirmed', { source: 'courtreserve' }, ctx.nowIso);
  }

  // Zip 134: "calendar is back", first. The same claim and tries as the can't-read one (a claim already sent, or 3 failed tries, holds it back).
  // Done once it went (or may have: a slow answer keeps its claim) or its 3 tries are used: the mark goes, so a failed try the clock prunes
  // after 30 days can never bring it back with no outage (Zip 134 review).
  const backFailed = backRows.filter((r) => r.session_id === null && r.task === BACK_TASK && r.kind === 'failed').length;
  const backHeld = backRows.some((r) => r.session_id === null && r.task === BACK_TASK && r.kind === 'sent') || backFailed >= 3;
  const dropDue = () => ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, BACK_DUE_TASK).run();
  if (backDue && sendOk && backHeld) await dropDue();
  else if (backDue && sendOk) {
    const n = await send(ctx, group, [{ sessionId: null, task: BACK_TASK, text: BACK_TEXT }], backRows);
    result.sent += n;
    if (n > 0) await dropDue();
  }

  // The games as they are now (this read's changes applied): what still does not match is fixed, then the Telegrams.
  const now = () => {
    const nowGames = games.map((g) => {
      const st = result.status.get(g.id);
      const m = result.moved.get(g.id);
      return st || m ? { ...g, ...(st ? { booked: st === 'booked' } : {}), ...(m ? { startsAt: m.starts_at, endsAt: m.ends_at } : {}) } : g;
    });
    const nowMarks = marksFrom(
      loaded.rows
        .filter((r) => r.kind === 'mark' && !(r.task === CR_GONE && plan.back.includes(r.session_id ?? '')))
        .concat(plan.unbook.filter((u) => u.gone).map((u) => ({ session_id: u.id, task: CR_GONE, kind: 'mark', detail: null, at: ctx.nowIso }))),
    );
    return { ...input, games: nowGames, marks: { ...nowMarks, keep: new Map([...nowMarks.keep].filter(([id]) => !plan.unbook.some((u) => u.gone && u.id === id))) } } satisfies CrInput;
  };
  await fixTimes(ctx, group, courtIssues(now()), byId, result);
  result.onCalendar = calendarBookedGames(now());
  if (sendOk) {
    const at = now();
    const list = crAlerts(at, plan, courtIssues(at), { bookings: COURTRESERVE_CANCEL_URL });
    // Zip 123: a game's own Telegram (Court changed, Court is gone, still booked) waits in the clock's outbox, to go with that game's others.
    const startOf = new Map(at.games.map((g) => [g.id, g.startsAt]));
    result.sent += await send(ctx, group, list, loaded.rows.filter((r) => !(r.task === CR_GONE && plan.back.includes(r.session_id ?? ''))), outbox, startOf);
  }
  return result;
}

/**
 * Zip 193: each game whose time does not match its booking moves to the booking's start (the same length), as "Fix time" does, so the players
 * are asked to confirm. Once per booking time (the CR_FIXED mark), and never over a time Alex gave the game himself. Never a game that started, is canceled or finalized, another day, or a
 * move that changes the price. A refused move (the venue hours, another game at that time) leaves the "Time does not match" card.
 */
async function fixTimes(ctx: Ctx, group: GroupRow, issues: readonly CrIssue[], byId: ReadonlyMap<string, SessionRow>, result: PollResult): Promise<void> {
  for (const x of issues) {
    if (x.kind !== 'mismatch' || x.byHand) continue;
    const s = byId.get(x.id);
    const startsAt = x.crStart;
    const start = Date.parse(startsAt);
    if (!s || s.finalized_at || s.status === 'canceled' || Date.parse(s.starts_at) <= ctx.nowMs || start <= ctx.nowMs) continue;
    if (dayKey(start, group.timezone) !== dayKey(Date.parse(s.starts_at), group.timezone)) continue;
    const endsAt = new Date(start + Date.parse(s.ends_at) - Date.parse(s.starts_at)).toISOString();
    if (priceChanges(group, s, startsAt, endsAt)) continue;
    try {
      if (!(await moveGame(ctx, group, s, startsAt, endsAt, { source: 'courtreserve' }))) continue;
    } catch (err) {
      if (err instanceof HttpError) continue;
      throw err;
    }
    await ctx.db.batch([
      ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(s.id, CR_FIXED),
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'mark', ?, ?)").bind(newId(), group.id, s.id, CR_FIXED, `${startsAt}|${s.starts_at}`, ctx.nowIso),
    ]);
    result.moved.set(s.id, { starts_at: startsAt, ends_at: endsAt, cancellation_deadline_at: defaultDeadline(startsAt, settingsOf(group)), admin_decision: null, decision_at: null });
  }
}

/** The copy and the "last read" time. The version row (the screen's 5 second check sees its name) changes only with the bookings. */
async function writeCopy(ctx: Ctx, group: GroupRow, copy: FeedCopy, changed: boolean): Promise<void> {
  const stmts = [
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, CR_FEED_TASK),
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, CR_FEED_TASK, JSON.stringify(copy), ctx.nowIso),
  ];
  if (changed) {
    stmts.push(
      ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task LIKE 'cr\\_v:%' ESCAPE '\\' AND kind = 'mark'").bind(group.id),
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, `${CR_VERSION_PREFIX}${feedVersion(copy.events)}`, ctx.nowIso),
    );
  }
  await ctx.db.batch(stmts);
}

/** Rule 1: the missing game, as Add game makes it (the default cancel-by, shown early before the first date), Booked, its court, Alex in. */
async function createGame(ctx: Ctx, group: GroupRow, c: { startsAt: string; endsAt: string; court: number | null; uid: string; courts?: 1 | 2; court2?: number | null }): Promise<boolean> {
  if (Date.parse(c.startsAt) <= ctx.nowMs) return false;
  const id = newId();
  const settings = settingsOf(group);
  const early = c.startsAt < visibleFrom(group) ? 1 : 0;
  const plannedTaken = await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND planned_starts_at = ?').bind(group.id, c.startsAt).first();
  // Never a game whose time overlaps one already there that day, live or canceled (checked again here, at the moment of writing), and never at
  // a time already taken (UNIQUE group + start).
  const startMs = Date.parse(c.startsAt);
  const endMs = Date.parse(c.endsAt);
  const myEnd = Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + 7_200_000;
  const { results: near } = await ctx.db
    .prepare('SELECT starts_at, ends_at FROM sessions WHERE group_id = ? AND starts_at > ? AND starts_at < ?')
    .bind(group.id, new Date(startMs - 86_400_000).toISOString(), new Date(startMs + 86_400_000).toISOString())
    .all<{ starts_at: string; ends_at: string | null }>();
  const day = dayKey(startMs, group.timezone);
  const clash = near.some((r) => {
    if (dayKey(Date.parse(r.starts_at), group.timezone) !== day) return false;
    const rs = Date.parse(r.starts_at);
    const re = r.ends_at ? Date.parse(r.ends_at) : NaN;
    return overlaps(startMs, myEnd, rs, Number.isFinite(re) && re > rs ? re : rs + 7_200_000);
  });
  if (clash) return false;
  try {
    await ctx.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, shown_early, status, booking_status, venue_name, created_at, updated_at${c.court !== null ? ', court' : ''}${c.courts === 2 ? ', courts, court2' : ''})
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'booked', 'booked', ?, ?, ?${c.court !== null ? ', ?' : ''}${c.courts === 2 ? ', 2, ?' : ''})`,
      )
      .bind(id, group.id, c.startsAt, c.endsAt, plannedTaken ? null : c.startsAt, defaultDeadline(c.startsAt, settings), early, group.venue_name || DEFAULT_VENUE_NAME, ctx.nowIso, ctx.nowIso, ...(c.court !== null ? [c.court] : []), ...(c.courts === 2 ? [c.court2 ?? null] : []))
      .run();
  } catch {
    return false; // the time is taken (UNIQUE): a game is already there
  }
  await audit(ctx.db, group.id, id, 'session_added', { startsAt: c.startsAt, ...(c.court !== null ? { court: c.court } : {}), ...(c.courts === 2 ? { courts: 2, court2: c.court2 ?? null } : {}), source: 'courtreserve' }, ctx.nowIso);
  await ctx.db
    .batch([
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, ?, 'court_booked', 'mark', ?)").bind(newId(), group.id, id, ctx.nowIso),
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'mark', ?, ?)").bind(newId(), group.id, id, CR_SEEN, c.uid, ctx.nowIso),
    ])
    .catch(() => {});
  // Alex is in, as his own In does (the organizer never pays the group).
  const me = await organizerIdOf(ctx.db, group).catch(() => null);
  const session = me ? await getSession(ctx.db, group.id, id) : null;
  if (me && session) {
    try {
      const res = await joinSession(ctx.db, session, me, ctx.nowMs, 'auto', settings);
      const name = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(me).first<{ display_name: string }>();
      if (res.result !== 'already_confirmed') await audit(ctx.db, group.id, id, 'player_join', { player: name?.display_name ?? 'Organizer', result: res.result, organizer: true, source: 'courtreserve' }, ctx.nowIso, name?.display_name ?? 'organizer');
    } catch {
      // The game stands without the seat; Alex can tap In.
    }
  }
  return true;
}

/** May this read send: the clock says so itself; a Home read checks Telegram is set up and the alert switches are on. */
async function gate(ctx: Ctx, group: GroupRow, alerts: AlertGate): Promise<boolean> {
  if (courtReservePreview(ctx)) return alerts !== false;
  if (alerts !== 'check') return alerts;
  if (!connected(ctx.env)) return false;
  const [row, off] = await ctx.db.batch([
    ctx.db.prepare('SELECT * FROM organizer_alerts WHERE group_id = ?').bind(group.id),
    ctx.db.prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND kind = 'off' LIMIT 1").bind(group.id),
  ]);
  return prefsOf((row.results[0] as unknown as AlertRow | undefined) ?? null).enabled && off.results.length === 0;
}

const RETRY_AFTER_MS = 15 * 60_000;
const MAX_TRIES = 3;

/**
 * Claim, then send, each alert at most once (the same rule as the clock's alerts: the claim row is written first; a game's claim is unique
 * in task_log, a group one is written only while none exists). A preview writes the claim with the words and sends nothing (Home shows it).
 */
async function send(ctx: Ctx, group: GroupRow, list: readonly CrAlert[], rows: readonly CrRow[], outbox: GameOutbox | null = null, startOf: ReadonlyMap<string, string> = new Map()): Promise<number> {
  const sentKeys = new Set(rows.filter((r) => r.kind === 'sent').map((r) => `${r.session_id ?? ''}|${r.task}`));
  const tries = new Map<string, { n: number; last: number }>();
  for (const r of rows.filter((x) => x.kind === 'failed')) {
    const k = `${r.session_id ?? ''}|${r.task}`;
    const t = tries.get(k) ?? { n: 0, last: 0 };
    tries.set(k, { n: t.n + 1, last: Math.max(t.last, Date.parse(r.at)) });
  }
  const preview = courtReservePreview(ctx);
  let sent = 0;
  for (const a of list.filter((x) => !sentKeys.has(`${x.sessionId ?? ''}|${x.task}`)).slice(0, MAX_ALERTS_PER_POLL)) {
    const t = tries.get(`${a.sessionId ?? ''}|${a.task}`);
    if (t && (t.n >= MAX_TRIES || ctx.nowMs - t.last < RETRY_AFTER_MS)) continue;
    const claimId = newId();
    const claim = a.sessionId
      ? await ctx.db
          .prepare(
            // Only while the game exists (a canceled one is fine: rule 9 is about canceled games).
            `INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, detail, at)
             SELECT ?1, ?2, ?3, ?4, 'sent', ?5, ?6 WHERE EXISTS (SELECT 1 FROM sessions WHERE id = ?3 AND finalized_at IS NULL)`,
          )
          .bind(claimId, group.id, a.sessionId, a.task, preview ? a.text : null, ctx.nowIso)
          .run()
      : await ctx.db
          .prepare(
            `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at)
             SELECT ?1, ?2, NULL, ?3, 'sent', ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ?2 AND session_id IS NULL AND task = ?3 AND kind = 'sent')`,
          )
          .bind(claimId, group.id, a.task, preview ? a.text : null, ctx.nowIso)
          .run();
    if (!claim.meta.changes) continue;
    if (preview) {
      sent++;
      continue;
    }
    const startsAt = a.sessionId ? startOf.get(a.sessionId) : undefined;
    if (outbox && a.sessionId && startsAt) {
      outbox.add({ sessionId: a.sessionId, startsAt, text: a.text, claimId, task: a.task });
      continue;
    }
    const result = await deliver(ctx, group.id, a.text);
    if (result.ok) {
      sent++;
      continue;
    }
    if (result.error.startsWith(PAUSED_PREFIX)) {
      // The hour's 20 are used up: not Telegram's fault, not a try. The next read tries again.
      await ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(claimId).run();
      break;
    }
    const logFailure = ctx.db
      .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'failed', ?, ?)")
      .bind(newId(), group.id, a.sessionId, a.task, result.error.slice(0, 200), ctx.nowIso);
    // Too slow to answer: it may have arrived, so the claim stays (a missed alert beats a double one).
    if (result.error === TIMEOUT_ERROR) await logFailure.run();
    else await ctx.db.batch([ctx.db.prepare('DELETE FROM task_log WHERE id = ?').bind(claimId), logFailure]);
    break;
  }
  return sent;
}

// ---------- Home ----------

/**
 * Home's part, from rows already read in the dashboard's shared trip (no trip of its own). When the last read is older than 10 minutes (or
 * there is none), a fresh read starts AFTER the answer is sent: its changes reach the open screen with the next 5 second check.
 */
export function courtReserveHome(
  ctx: Ctx,
  group: GroupRow,
  rows: readonly CrRow[],
  sessions: readonly SessionRow[],
  counts: ReadonlyMap<string, number>,
  tourEnd: CrTour | null,
): CourtReserveView {
  const { copy, at } = copyOf(rows);
  const stale = !at || ctx.nowMs - Date.parse(at) > STALE_AFTER_MS;
  // Nothing to read (a preview with no fake calendar saved, or no feed link set): no read starts, so Home costs no trip at all.
  const feed = courtReservePreview(ctx) ? rows.some((r) => r.session_id === null && r.task === CR_FAKE_TASK && r.kind === 'mark') : !!(ctx.env.COURTRESERVE_FEED_URL ?? '').trim();
  if (stale && feed && !ctx.env.SANDBOX && !isPretend(ctx.db) && !viewOnlyCookie(ctx)) {
    ctx.waitUntil(pollCourtReserve(ctx, group, 'check'));
  }
  const marks = marksFrom(rows.filter((r) => r.kind === 'mark'));
  const games = sessions.filter((s) => Date.parse(s.starts_at) > ctx.nowMs).map((s) => gameOf(s, counts));
  const issues = courtIssues({ nowMs: ctx.nowMs, tz: group.timezone, events: copy?.events ?? [], games, tours: tourEnd ? [tourEnd] : [], marks, bookingLeadDays: settingsOf(group).bookingLeadDays });
  // Zip 193: a game Alex moved on after its time was fixed: no card for that booking time.
  const quiet = (x: CrIssue) => x.kind === 'mismatch' && x.byHand === 'fixed';
  const offTime = issues.flatMap((x) => (x.kind === 'mismatch' && quiet(x) ? [x.id] : []));
  const view: CourtReserveView = { cards: issues.filter((x) => !quiet(x)).map((x) => ({ ...x, ...issueWords(x, group.timezone), key: issueKey(x) })), ...(copy ? { read: true as const } : {}) };
  const fixed = fixedTimes(games, marks, ctx.nowMs);
  if (fixed.length) view.fixed = fixed;
  if (offTime.length) view.offTime = offTime;
  if (courtReservePreview(ctx)) {
    // The visible fake: what the last reads would have sent on Telegram (newest first), never sent.
    view.wouldSend = rows
      .filter((r) => r.kind === 'sent' && !!r.detail)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 6)
      .map((r) => ({ text: r.detail!, at: r.at }));
  }
  return view;
}

export function issueKey(x: CrIssue): string {
  switch (x.kind) {
    case 'two':
    case 'two_courts':
      return `${x.kind}:${x.date}`;
    case 'long':
      return `long:${x.tourId}`;
    default:
      return `${x.kind}:${x.id}`;
  }
}

// ---------- The card taps ----------

/**
 * POST /api/admin/courtreserve/card { action, sessionId?, tournamentId?, planEndMin? }: Keep or Remind me (No court), Keep (Court is gone),
 * Got it (may run long). Each only hides a card; nothing else changes. Cancel and Fix time use the existing Cancel and Change time flows.
 */
export async function courtReserveCard(ctx: Ctx, body: Record<string, unknown>, requireAdmin: (ctx: Ctx) => Promise<GroupRow>) {
  const group = await requireAdmin(ctx);
  if (!(await courtReserveOn(ctx, group.id))) throw new HttpError(404, 'not_found', 'Not found.');
  const action = v.oneOf(body.action, 'action', ['keep', 'remind', 'got_it'] as const);
  if (action === 'got_it') {
    const tid = v.id(body.tournamentId, 'tournament');
    const end = Number(body.planEndMin);
    if (!Number.isInteger(end) || end < 0 || end > 2880) throw new HttpError(400, 'invalid', 'Pick a card.');
    const task = `${CR_LONG_PREFIX}${tid}`;
    await ctx.db.batch([
      ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, task),
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, task, String(end), ctx.nowIso),
    ]);
    return { ok: true };
  }
  const session = await getSession(ctx.db, group.id, v.id(body.sessionId, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  const task = action === 'keep' ? CR_KEEP : CR_REMIND;
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(session.id, task),
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, ?, ?, 'mark', ?)").bind(newId(), group.id, session.id, task, ctx.nowIso),
  ]);
  return { ok: true };
}

/**
 * Not booked by hand: the statements that ride in the SAME batch as the status change (no trip of their own, and no gap a read could land in).
 * While the calendar shows this game's booking (its "seen" mark), the hold keeps Alex's choice until that booking changes. They do anything
 * only while the Settings row is on (checked inside the statement); the kill switch off: none at all, the tap is exactly main's.
 * Booked by hand needs nothing here: the next read drops a hold on a Booked game (shared/courtReserve.ts syncPlan).
 */
export function crNotBookedStatements(ctx: Ctx, groupId: string, sessionId: string): D1PreparedStatement[] {
  if (!courtReserveSyncAllowed(ctx.env.COURTRESERVE_SYNC)) return [];
  return [
    ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(sessionId, CR_HOLD),
    ctx.db
      .prepare(
        `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at)
         SELECT ?, ?, ?, ?, 'mark', detail, ? FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark' AND detail IS NOT NULL
           AND EXISTS (SELECT 1 FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark')
           AND EXISTS (SELECT 1 FROM sessions WHERE id = ? AND status <> 'canceled' AND booking_status <> 'booked')
         LIMIT 1`,
      )
      .bind(newId(), groupId, sessionId, CR_HOLD, ctx.nowIso, sessionId, CR_SEEN, groupId, COURTRESERVE_SYNC.task, sessionId),
  ];
}
