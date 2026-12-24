// Zip 188 "Auto finalize" (shared/autoFinalize.ts has the rule): the Settings switch, the line on the Finalize card, the clock's one job, and the
// card after it when credit went back.
//
// THE MONEY IS NOT HERE. The clock calls server/finalize.ts applyFinalize, the very function behind "Everyone played", with the same flags a tap
// uses: same price, credit, guests, late fees and History. What is added is only a stricter guard inside the same all-or-nothing batch (the
// switch still on, nobody editing, never reopened), so a tap, a payment or a switch flipped at that very moment always wins.
//
// No migration: the switch is one task_log row (its time is when it went on, so an older game is never touched), and each game has at most two small
// marks there (AUTO_DONE_TASK, AUTO_HOLD_TASK). No private test link: the clock does the work, not a phone.
import type { Ctx } from './context';
import type { D1PreparedStatement } from './db';
import { newId } from './crypto';
import { HttpError } from './http';
import * as v from './validate';
import { requireAdmin } from './auth';
import { audit, getSession, type GroupRow, organizerIdOf, PRICE_LOCK_TASK, type RosterRow, type SessionRow, visibleFrom } from './repo';
import { applyFinalize, sqlText } from './finalize';
import { cheaperFixFor } from './cheaperFix';
import { extendedTimeFor } from './extension';
import { lateFeesFor } from './lateFees';
import { withShortGames } from './zip9';
import type { HouseCard } from '../shared/api';
import { AUTO_DONE_TASK, AUTO_FINALIZE, AUTO_HOLD_MS, AUTO_HOLD_TASK, AUTO_LOOK_BACK_MS, AUTO_MIN_IN, autoFinalizeAllowed, autoNoonMs, type AutoMarks, type AutoSeat, autoState, headsIn, unconfirmedSeats } from '../shared/autoFinalize';
import { type CreditRow } from '../shared/credit';
import { formatPrice } from '../shared/money';
import { formatShortDate, formatWeekdayShort } from '../shared/time';

export interface MarkRow {
  session_id: string | null;
  task: string;
  at: string;
}

// ---------- the switch ----------

/** PUT /api/admin/auto-finalize-switch { on }. On while already on keeps the time it went on. */
export async function setAutoFinalizeSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  const row = "group_id = ?1 AND session_id IS NULL AND task = ?2 AND kind = 'mark'";
  const r = on
    ? await ctx.db
        .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT ?3, ?1, NULL, ?2, 'mark', ?4 WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE ${row})`)
        .bind(group.id, AUTO_FINALIZE.task, newId(), ctx.nowIso)
        .run()
    : await ctx.db.prepare(`DELETE FROM task_log WHERE ${row}`).bind(group.id, AUTO_FINALIZE.task).run();
  if (r.meta.changes > 0) await audit(ctx.db, group.id, null, on ? 'auto_finalize_on' : 'auto_finalize_off', {}, ctx.nowIso);
  return { ok: true };
}

// ---------- what a game's rows say ----------

/** A game's own marks, from any list of task_log rows. */
export function autoMarksOf(sessionId: string, rows: readonly MarkRow[], finalizedBefore = false): AutoMarks {
  const at = (task: string) => rows.find((r) => r.session_id === sessionId && r.task === task)?.at ?? null;
  return { finalizedBefore: finalizedBefore || !!at(PRICE_LOCK_TASK) || !!at(AUTO_DONE_TASK), playedAt: at('played'), heldAt: at(AUTO_HOLD_TASK) };
}

/** The reasons a finalize gives credit back for (server/finalize.ts). */
const BACK: ReadonlySet<string> = new Set(['finalized', 'not_played', 'dropped']);

const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * The one line on the Finalize card ("Finalizes itself Wed at noon"), or null: the card is exactly as it was. An I paid waiting on a seat that is
 * in is already on the card in amber; one on a seat that left is not, so this names it.
 */
export function autoLine(o: { session: SessionRow; roster: RosterRow[]; marks: readonly MarkRow[]; organizerId: string | null; onSince: string | null; nowMs: number; tz: string }): { text: string; amber?: true } | null {
  const s = autoState(o.session, o.roster, autoMarksOf(o.session.id, o.marks, !!o.session.price_lock), o.organizerId, o.onSince, o.nowMs, o.tz);
  if (s.is === 'no') return null;
  if (s.is === 'claims') {
    const left = o.roster.filter((r) => r.status !== 'confirmed' && s.players.includes(r.player_id)).map((r) => r.display_name);
    return left.length ? { text: `${listOf(left)} tapped I paid and dropped out. Confirm it first.`, amber: true } : null;
  }
  return { text: s.is === 'wait' && s.noonMs > o.nowMs ? `Finalizes itself ${formatWeekdayShort(new Date(s.noonMs).toISOString(), o.tz)} at noon` : 'Finalizes itself soon' };
}

/** After the clock finalized a game: what it did, only when credit went back to someone. Gone with the credit (a Reopen), or after its X. */
export function autoDoneCard(o: { session: SessionRow; marks: readonly MarkRow[]; ledger: readonly CreditRow[]; nameOf: (playerId: string) => string; tz: string }): HouseCard | null {
  const s = o.session;
  if (!s.finalized_at || s.status === 'canceled' || !o.marks.some((m) => m.session_id === s.id && m.task === AUTO_DONE_TASK && m.at === s.finalized_at)) return null;
  const cents = new Map<string, number>();
  // Only credit that really went back: a 'cash' row is bookkeeping for a seat that still owes (kept and used in one go, nothing in the pot).
  for (const e of o.ledger) if (e.kind === 'kept' && BACK.has(e.reason ?? '') && e.sessionId === s.id && e.createdAt === s.finalized_at && !e.endedAt && e.cents > 0) cents.set(e.playerId, (cents.get(e.playerId) ?? 0) + e.cents);
  if (cents.size === 0) return null;
  const each = new Set(cents.values());
  const same = each.size === 1 ? [...each][0] : null;
  const who = [...cents].map(([id, c]) => ({ name: o.nameOf(id), c })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    key: `autofinal:${s.id}`,
    sig: s.finalized_at,
    tone: 'green',
    title: `${formatShortDate(s.starts_at, o.tz)} was finalized`,
    lines: [
      `${s.final_played_count} played · ${formatPrice(s.final_price_cents ?? 0)} each · ${same === null ? 'credit back' : `${formatPrice(same)} credit back${who.length > 1 ? ' each' : ''}`}`,
      who.map((w) => (same === null ? `${w.name} ${formatPrice(w.c)}` : w.name)).join(', '),
    ],
  };
}

// ---------- Edit players open ----------

/** POST /api/admin/sessions/:id/finalize-hold: Edit players was opened, so noon waits for it (AUTO_HOLD_MS). No money, no History line. */
export async function holdAutoFinalize(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  if (session.finalized_at || session.status === 'canceled') return { ok: true };
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(session.id, AUTO_HOLD_TASK),
    ctx.db.prepare("INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, ?, ?, 'mark', ?)").bind(newId(), group.id, session.id, AUTO_HOLD_TASK, ctx.nowIso),
  ]);
  return { ok: true };
}

// ---------- the clock ----------

/** What makes applyFinalize the clock's: checks on the rows it just read, a guard inside its claim, and the mark written with it. */
export interface AutoRun {
  check(roster: RosterRow[], organizerId: string | null): void;
  /** SQL, inside `UPDATE sessions ... WHERE`. */
  guard: string;
  mark(claimed: string): D1PreparedStatement;
}

function autoRun(ctx: Ctx, group: GroupRow, session: SessionRow, players: Set<string>): AutoRun {
  const mine = `t.session_id = ${sqlText(session.id)} AND t.kind = 'mark'`;
  return {
    check(roster, organizerId) {
      const now = roster.filter((r) => r.status === 'confirmed').map((r) => r.player_id);
      if (now.length !== players.size || now.some((id) => !players.has(id)) || headsIn(roster) < AUTO_MIN_IN || unconfirmedSeats(roster, organizerId).length) throw new HttpError(409, 'changed', 'Someone just changed this game.');
    },
    // `updated_at`: the courts, the time or the booking changed since the price was worked out.
    guard: `sessions.updated_at = ${sqlText(session.updated_at)} AND EXISTS (SELECT 1 FROM task_log t WHERE t.group_id = ${sqlText(group.id)} AND t.session_id IS NULL AND t.task = '${AUTO_FINALIZE.task}' AND t.kind = 'mark' AND t.at < sessions.ends_at)
      AND NOT EXISTS (SELECT 1 FROM task_log t WHERE ${mine} AND (t.task IN ('${PRICE_LOCK_TASK}', '${AUTO_DONE_TASK}') OR (t.task = '${AUTO_HOLD_TASK}' AND t.at > ${sqlText(new Date(ctx.nowMs - AUTO_HOLD_MS).toISOString())})))
      AND (sessions.booking_status = 'booked' OR EXISTS (SELECT 1 FROM task_log t WHERE ${mine} AND t.task = 'played'))`,
    mark: (claimed) =>
      ctx.db
        .prepare(`INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) SELECT ?1, ?2, ?3, '${AUTO_DONE_TASK}', 'mark', ?4 WHERE ${claimed}`)
        .bind(newId(), group.id, session.id, ctx.nowIso),
  };
}

/**
 * The 5 minute clock's job, from the games its tick already read. No game past its noon and still open: nothing is asked. At most ONE game is
 * finalized per tick (a finalize asks the database about 25 times, and a tick has 50): two games in one night go at 12:00 and 12:05.
 * True: it finalized one.
 */
export async function autoFinalizeTick(ctx: Ctx, group: GroupRow, sessions: readonly SessionRow[]): Promise<boolean> {
  if (!autoFinalizeAllowed(ctx.env.AUTO_FINALIZE)) return false;
  const tz = group.timezone;
  const from = visibleFrom(group);
  const waiting = sessions.filter(
    (s) => s.status !== 'canceled' && !s.finalized_at && ctx.nowMs >= Date.parse(s.ends_at) && ctx.nowMs - Date.parse(s.ends_at) < AUTO_LOOK_BACK_MS && (s.starts_at >= from || Number(s.shown_early) === 1) && ctx.nowMs >= autoNoonMs(s.starts_at, tz),
  );
  if (waiting.length === 0) return false;
  const ids = waiting.map((s) => s.id);
  const list = ids.map(() => '?').join(',');
  const [on, marks, seats] = await ctx.db.batch([
    ctx.db.prepare("SELECT at FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1").bind(group.id, AUTO_FINALIZE.task),
    ctx.db.prepare(`SELECT session_id, task, at FROM task_log WHERE session_id IN (${list}) AND kind = 'mark'`).bind(...ids),
    ctx.db.prepare(`SELECT * FROM session_players WHERE session_id IN (${list})`).bind(...ids),
  ]);
  const onSince = (on.results[0] as { at: string } | undefined)?.at ?? null;
  if (!onSince) return false;
  const organizerId = await organizerIdOf(ctx.db, group);
  const markRows = marks.results as unknown as MarkRow[];
  const seatsOf = (id: string) => (seats.results as unknown as (AutoSeat & { session_id: string })[]).filter((r) => r.session_id === id);
  const allDue = waiting.filter((s) => autoState(s, seatsOf(s.id), autoMarksOf(s.id, markRows), organizerId, onSince, ctx.nowMs, tz).is === 'due');
  // A different one first each tick, so a game that cannot be saved never holds up the others.
  const due = allDue[Math.floor(ctx.nowMs / (5 * 60_000)) % allDue.length];
  if (!due) return false;
  // From here on, "Everyone played" step by step (server/finalize.ts finalizeSession): the game read fresh, today's price rules, the same flags.
  const session = await getSession(ctx.db, group.id, due.id);
  if (!session || session.finalized_at || session.status === 'canceled') return false;
  const priced = await withShortGames(ctx, { ...group });
  const lateFees = await lateFeesFor(ctx, group.id);
  const extra = (await extendedTimeFor(ctx, group.id)) ? 0 : null;
  const played = new Set(seatsOf(session.id).filter((r) => r.status === 'confirmed').map((r) => r.player_id));
  try {
    await applyFinalize(ctx, priced, session, played, lateFees, extra, lateFees && (await cheaperFixFor(ctx, group.id, true)), new Set(), autoRun(ctx, group, session, played));
  } catch (err) {
    // Someone tapped, paid or edited at this very moment: nothing was written, and the next tick looks again.
    if (err instanceof HttpError && err.status === 409) return false;
    throw err;
  }
  return true;
}
