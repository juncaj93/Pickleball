// Zip 123 (🎾123.alerts cleanup): ALERTS_CLEANUP, the server side. The rules are in shared/alertsCleanup.ts. Ships OFF: with the Settings row
// off nothing here sends or changes anything, and every Telegram is main's.
//
// The switch is ONE task_log row (task 'alerts_cleanup_on', no game), like every other feature switch: no new table or column. The clock reads
// it in the batch it already makes (server/tasks.ts), the screens through the switch read server/speed.ts answers (no new trip).
import { ALERTS_CLEANUP, alertsCleanupAllowed, byGame, mergedText, promotedMessage, readSpotParam, spotParam } from '../shared/alertsCleanup';
import { CR_FEED_TASK, dayKey, readCopy } from '../shared/courtReserve';
import { deliver, PAUSED_PREFIX, TIMEOUT_ERROR, connected, prefsOf, type AlertRow } from './alerts';
import type { Ctx } from './context';
import { newId } from './crypto';
import type { D1Database } from './db';
import { isPretend } from './pretend';
import type { GroupRow } from './repo';
import { startMsOf } from '../shared/tournamentTickets';
import { courtReserveOn } from './courtReserve';

/** The one switch question every feature switch asks, word for word (server/speed.ts answers it from one read when it can). */
const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";

/** The Settings row alone. */
export async function alertsCleanupForAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, ALERTS_CLEANUP.task).first().catch(() => null);
  return !!row;
}

export async function setAlertsCleanupForAll(db: D1Database, groupId: string, on: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, ALERTS_CLEANUP.task).run();
  if (on) {
    await db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, ALERTS_CLEANUP.task, nowIso).run();
  }
}

/** On: the kill switch allows it and the Settings row is on. (No private per-phone link: the Telegrams follow the clock, never a phone.) */
export async function alertsCleanupOn(ctx: Pick<Ctx, 'env' | 'db'>, groupId: string): Promise<boolean> {
  if (!alertsCleanupAllowed(ctx.env.ALERTS_CLEANUP)) return false;
  return alertsCleanupForAll(ctx.db, groupId);
}

/** The clock's own read of the row, word for word, for its one batch (`theGroup` is the SQL that finds the group). */
export const cleanupTickSql = (theGroup: string) =>
  `SELECT 1 AS x FROM task_log WHERE group_id = ${theGroup} AND session_id IS NULL AND task = '${ALERTS_CLEANUP.task}' AND kind = 'mark' LIMIT 1`;

// ---------- Item 1: does the calendar show a booking for this game? ----------
/** The Eastern dates the calendar (the last good copy) shows a booking on. */
export function bookedDays(events: readonly { start: string }[], tz: string): Set<string> {
  return new Set(events.map((e) => dayKey(Date.parse(e.start), tz)));
}

/**
 * A tap's own check (Second Chance's "Book it now" after a tap): the last good copy of the calendar shows a booking on this game's date. Only
 * while the CourtReserve sync is on (off: its old copy says nothing). Never throws: a failed read is "no".
 */
export async function calendarShowsDay(ctx: Ctx, groupId: string, startsAt: string, tz: string): Promise<boolean> {
  try {
    if (!(await courtReserveOn(ctx, groupId))) return false;
    const row = await ctx.db
      .prepare("SELECT detail FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
      .bind(groupId, CR_FEED_TASK)
      .first<{ detail: string | null }>();
    const copy = readCopy(row?.detail);
    return !!copy && bookedDays(copy.events, tz).has(dayKey(Date.parse(startsAt), tz));
  } catch {
    return false;
  }
}

// ---------- Item 7: one message per game per clock run ----------
export type SendResult = { ok: true } | { ok: false; error: string };

/** One game ping already claimed in task_log (its 'sent' row is `claimId`), waiting to go out with the game's other pings. */
export interface HeldPing {
  sessionId: string;
  startsAt: string;
  text: string;
  claimId: string;
  /** The task name its claim and a failure are written under. */
  task: string;
}

/** What "not tried this run" looks like to a claim: like the hour's limit, it gives the claim back and is not a try. */
// A function, not a constant: server/alerts.ts and this file import each other, so nothing of theirs is read while the files load.
const notTried = (): SendResult => ({ ok: false, error: `${PAUSED_PREFIX} not tried this run.` });

/**
 * After a send: the same rules every clock alert follows. Sent: the claim stays. The hour's limit (or not tried): the claim goes back, not a
 * try. Telegram too slow to answer: it may have arrived, so the claim stays and a failure is written. Any other failure: the claim goes back
 * and a failure is written (a try).
 */
export async function settleClaim(db: D1Database, groupId: string, p: Pick<HeldPing, 'claimId' | 'sessionId' | 'task'>, r: SendResult, nowIso: string): Promise<'sent' | 'paused' | 'failed'> {
  if (r.ok) return 'sent';
  if (r.error.startsWith(PAUSED_PREFIX)) {
    await db.prepare('DELETE FROM task_log WHERE id = ?').bind(p.claimId).run();
    return 'paused';
  }
  const logFailure = db
    .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, ?, ?, 'failed', ?, ?)")
    .bind(newId(), groupId, p.sessionId, p.task, r.error.slice(0, 200), nowIso);
  if (r.error === TIMEOUT_ERROR) await logFailure.run();
  else await db.batch([db.prepare('DELETE FROM task_log WHERE id = ?').bind(p.claimId), logFailure]);
  return 'failed';
}

/**
 * The clock run's outbox (only while the switch is on). Each source (the CourtReserve read, Second Chance, the game day text, the clock's own
 * alerts) claims its ping as always, then hands it here instead of sending it. `flush` sends ONE message per game: the game's pings due on this
 * run, merged (shared/alertsCleanup.ts mergedText). Every claim stays its own row, so each ping still goes at most once; the merged message
 * takes ONE of the hour's 20; a failed send settles every claim in it the same way (a later run tries them again, merged again).
 */
export class GameOutbox {
  private held: HeldPing[] = [];

  add(p: HeldPing): void {
    this.held.push(p);
  }

  get size(): number {
    return this.held.length;
  }

  /** Send what is held, one message per game, in the order the games first came in. Stops at the first failure (the rest wait). */
  async flush(ctx: Ctx, groupId: string, tz: string, budgetMs = 12_000): Promise<{ sent: number; failed: number }> {
    const groups = byGame(this.held);
    this.held = [];
    let sent = 0;
    let failed = 0;
    let stop = false;
    const began = Date.now();
    for (const g of groups) {
      if (!stop && Date.now() - began > budgetMs) stop = true;
      const r: SendResult = stop ? notTried() : await deliver(ctx, groupId, mergedText(g, tz));
      let any: 'sent' | 'paused' | 'failed' = 'sent';
      for (const p of g) any = await settleClaim(ctx.db, groupId, p, r, ctx.nowIso).catch(() => 'failed' as const);
      if (stop) continue;
      if (any === 'sent') sent++;
      else {
        if (any === 'failed') failed++;
        // One failure (or the hour's limit) is enough for this run; the rest give their claims back for the next one.
        stop = true;
      }
    }
    return { sent, failed };
  }
}

// ---------- Item 6: moved up from a tournament's waiting list ----------
/** The players in line before a change, or null when nothing can follow (switch off, demo, Pretend, nobody in line). */
export interface LinePeek {
  groupId: string;
  tournamentId: string;
  inLine: Set<string>;
}

/**
 * Call just before a change that can fill a spot (hooked: a back out, and the organizer's take off, confirm, reject and mark paid. Not hooked: re-picking a date after a reschedule, the player's own lock or hold). One small read
 * of who is in line, only while the switch is on. Never throws.
 */
export async function peekLine(ctx: Ctx, groupId: string, tournamentId: string): Promise<LinePeek | null> {
  try {
    if (ctx.env.SANDBOX || isPretend(ctx.db)) return null;
    if (!(await alertsCleanupOn(ctx, groupId))) return null;
    const { results } = await ctx.db
      .prepare("SELECT player_id FROM tournament_tickets WHERE tournament_id = ? AND place = 'line'")
      .bind(tournamentId)
      .all<{ player_id: string }>();
    return results.length ? { groupId, tournamentId, inLine: new Set(results.map((r) => r.player_id)) } : null;
  } catch {
    return null;
  }
}

const siteOf = (ctx: Ctx) => (ctx.env.SITE_URL || ctx.url.origin).replace(/\/$/, '');

/**
 * Call right after the change. Anyone who was in line and now holds a spot (and is not the person whose own tap it was) gets ONE Telegram to
 * Alex with a ready text, but only when a phone number is saved for them; the number never leaves the database here (the Telegram links the
 * organizer's own page, which opens Messages). Once per move up (claimed in task_log). Never throws, never fails the tap.
 */
export async function tellPromoted(ctx: Ctx, group: GroupRow, peek: LinePeek | null, actorId: string | null = null): Promise<void> {
  if (!peek) return;
  try {
    if (!connected(ctx.env)) return;
    // The preview never sends this one (its stages take players off for real; the fake world has no one to text).
    if ((ctx.env.PREVIEW_CALM ?? '').trim().toLowerCase() === 'on') return;
    const { results } = await ctx.db
      .prepare(
        `SELECT k.player_id, k.place_at, p.display_name, (p.phone_number IS NOT NULL AND TRIM(p.phone_number) <> '') AS has_phone,
                t.name AS tour_name, t.final_date, t.start_minutes, t.status
           FROM tournament_tickets k JOIN players p ON p.id = k.player_id JOIN tournaments t ON t.id = k.tournament_id
          WHERE k.tournament_id = ? AND k.place = 'spot'`,
      )
      .bind(peek.tournamentId)
      .all<{ player_id: string; place_at: string | null; display_name: string; has_phone: number; tour_name: string; final_date: string | null; start_minutes: number | null; status: string }>();
    const moved = results.filter((r) => peek.inLine.has(r.player_id) && r.player_id !== actorId && Number(r.has_phone) === 1 && r.final_date);
    if (moved.length === 0) return;
    const prefs = prefsOf(await ctx.db.prepare('SELECT * FROM organizer_alerts WHERE group_id = ?').bind(group.id).first<AlertRow>());
    if (!prefs.enabled) return;
    if (await ctx.db.prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND kind = 'off' LIMIT 1").bind(group.id).first()) return;
    for (const r of moved) {
      // Once per move up: the claim names the tournament, the player and the moment the spot was taken (two requests at once claim the same).
      const task = `promo:${peek.tournamentId}:${r.player_id}:${r.place_at ?? ''}`;
      const claim = await ctx.db
        .prepare(
          `INSERT INTO task_log (id, group_id, session_id, task, kind, at)
           SELECT ?1, ?2, NULL, ?3, 'sent', ?4 WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ?2 AND session_id IS NULL AND task = ?3 AND kind = 'sent')`,
        )
        .bind(newId(), group.id, task, ctx.nowIso)
        .run();
      if (!claim.meta.changes) continue;
      const startsAt = new Date(startMsOf(r.final_date!, r.start_minutes ?? 19 * 60 + 30, group.timezone)).toISOString();
      const link = `${siteOf(ctx)}/admin?spot=${spotParam(peek.tournamentId, r.player_id)}`;
      const text = promotedMessage(r.display_name, r.tour_name, startsAt, group.timezone, link);
      // The organizer's own hourly limit (20), not the player-caused one: only a PAID player in line can cause it, and nothing else would ever
      // tell Alex (the player is no longer in line, so no later tap catches it). Its one link made tappable (names never turn into links).
      // Not sent (the hour is full, or Telegram failed): the claim gives way to a 'failed' row, so History of the log says so plainly.
      ctx.waitUntil(
        deliver(ctx, group.id, text, false, link, false, true).then(async (r) => {
          if (r.ok) return;
          await ctx.db.batch([
            ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'sent'").bind(group.id, task),
            ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'failed', ?, ?)").bind(newId(), group.id, task, r.error.slice(0, 200), ctx.nowIso),
          ]);
        }).catch(() => undefined),
      );
    }
  } catch {
    // Never worth failing a tap over.
  }
}

/** The sheet's own check: /admin?spot=<tournament>.<player> (re-exported for the server's link rules). */
export { readSpotParam };
