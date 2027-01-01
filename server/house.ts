// Zip 185 (🎾185.autopilot): the site looks after itself. Two things the 5 minute clock does once a day at 9 AM Eastern (every other tick reads
// nothing for them), and the Home cards that come of it:
//   1. "Something looks off", once a week: the money checks run before and after every deploy (scripts/integrity-checks*.sql, the same questions)
//      and past games nobody finalized. All fine: no card, nothing said. While something is wrong it looks again every day, so the card goes by
//      itself once it is fixed. Never a Telegram. It only reads; the answer is one task_log row (LOOK_TASK).
//   2. "Alerts still work": no Telegram went out for 14 days, so one short one does. Never with the alerts (or Smart alerts) off.
// And, with no clock at all: "Monthly backup", from the 1st until it is downloaded or closed (Alex's X: alert_dismissals, like every Home card).
// Zip 217: once the backup has saved itself to Alex's Drive (server/driveBackup.ts, DRIVE_TASK), only from the 3rd, and only if this month is missing.
import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import { ALERTS_TASK, type AlertRow, connected, deliver, prefsOf } from './alerts';
import { INTEGRITY_SQL } from './integritySql';
import { type GroupRow, type SessionRow, visibleFrom } from './repo';
import { HIDDEN_GAME_TASK } from './moneyRework';
import type { HouseCard } from '../shared/api';
import { formatShortDate, localParts } from '../shared/time';

const DAY_MS = 86_400_000;
/** The clock's look: the first 15 minutes of this hour (three ticks, so one missed tick skips nothing). */
const LOOK_HOUR = 9;
const LOOK_MINUTES = 15;
/** A little under 7 days and 1 day, so a tick a few minutes early or late never skips a whole turn. */
const WEEK_MS = 7 * DAY_MS - 6 * 3600_000;
const AGAIN_MS = DAY_MS - 6 * 3600_000;
/** A game is "never finalized" two days after it ended (its own Finalize card is on Home from the last ball on). */
const FINALIZE_DAYS = 2;
const QUIET_DAYS = 14;

export const LOOK_TASK = 'house_look';
/** Zip 217: the last month saved to Alex's Drive ("2027-01" in `detail`). No row: Drive was never set up. */
export const DRIVE_TASK = 'drive_backup';
export const ALERTS_TEXT = 'Alerts still work.';

/** What the last look found. `failed`: it could not be made. Names of checks and game ids only. */
export interface Look {
  checks: string[];
  games: { id: string; at: string }[];
  failed?: true;
}
const fine = (l: Look) => !l.failed && l.checks.length === 0 && l.games.length === 0;

export function readLook(detail: string | null | undefined): Look | null {
  try {
    const v = JSON.parse(detail ?? '') as Look;
    return Array.isArray(v.checks) && Array.isArray(v.games) ? v : null;
  } catch {
    return null;
  }
}

/** In plain words, one line per check (tests/zip185-house.test.ts: every check of the three files has one). */
export const CHECK_WORDS: Record<string, string> = {
  seat_without_game: 'A spot belongs to a game that no longer exists.',
  seat_without_player: 'A spot belongs to a player who no longer exists.',
  duplicate_seat: 'A player is in the same game twice.',
  credit_row_without_player: 'Credit belongs to a player who no longer exists.',
  credit_row_without_game: 'Credit belongs to a game that no longer exists.',
  cash_out_without_player: 'A cash out belongs to a player who no longer exists.',
  pot_below_zero: 'A player’s credit is below $0.',
  pending_cash_out_over_pot: 'A cash out is more than the player’s credit.',
  credit_used_on_canceled_game: 'Credit is still used on a canceled game.',
  credit_used_on_left_seat: 'Credit is still used on a spot the player left.',
  credit_on_seat_over_14: 'A spot has more credit on it than a game costs.',
  more_in_than_max: 'A game has more than 12 players.',
  paid_seat_without_amount: 'A payment has no amount.',
  cash_still_on_canceled_game: 'Money is still on a canceled game.',
  finalized_without_price: 'A finalized game has no final price.',
  two_games_same_start: 'Two games start at the same time.',
  game_ends_before_start: 'A game ends before it starts.',
  alert_log_without_game: 'An alert belongs to a game that no longer exists.',
  alert_sent_twice: 'The same alert went out twice.',
  credit_back_twice: 'Credit came back twice for the same spot.',
  ext_credit_not_ledger: 'Credit used on extra court time does not add up.',
  ext_ledger_without_share: 'Credit was used on extra court time nobody owes.',
  ext_over_share: 'Extra court time has more paid than owed.',
  ext_applied_below_zero: 'Extra court time has less than $0 paid.',
  ext_on_organizer: 'You are charged for extra court time.',
  ext_shares_over_cost: 'Extra court time charges more than the court cost.',
  ext_share_not_played: 'Someone who did not play is charged for extra court time.',
  tour_credit_not_ledger: 'Credit used on a tournament ticket does not add up.',
  tour_ledger_without_ticket: 'Credit was used on a tournament ticket that does not exist.',
  tour_over_price: 'A tournament ticket has more paid than it costs.',
  tour_spot_unpaid: 'A tournament spot is locked in but not paid.',
  tour_spots_over_cap: 'A tournament has more than 16 spots taken.',
  tour_money_on_canceled: 'Money is still on a canceled tournament.',
  tour_money_on_left: 'Money is still on the ticket of a player who left the tournament.',
  tour_kept_wrong_stage: 'A tournament kept a ticket’s money too early.',
  tour_place_left: 'A player who left a tournament still has a spot.',
  tour_organizer_paid: 'You are charged for a tournament ticket.',
  tour_paid_line_with_open_spot: 'A paid player is waiting while a tournament spot is open.',
  tour_credit_back_twice: 'Credit came back twice for the same tournament ticket.',
};

/** The look itself: four reads in one trip. */
export async function look(ctx: Ctx, group: GroupRow): Promise<Look> {
  const res = await ctx.db.batch([
    ...INTEGRITY_SQL.map((sql) => ctx.db.prepare(sql)),
    ctx.db
      .prepare(
        `SELECT s.id, s.starts_at AS at FROM sessions s WHERE s.group_id = ?1 AND s.status <> 'canceled' AND s.finalized_at IS NULL AND s.ends_at < ?2
           AND (s.starts_at >= ?3 OR s.shown_early = 1)
           AND EXISTS (SELECT 1 FROM session_players p WHERE p.session_id = s.id AND p.player_id <> ?4 AND (p.status = 'confirmed' OR (p.payment_status = 'paid' AND p.refunded_at IS NULL)))
           AND NOT EXISTS (SELECT 1 FROM task_log t WHERE t.session_id = s.id AND t.task = '${HIDDEN_GAME_TASK}' AND t.kind = 'mark')
         ORDER BY s.starts_at LIMIT 10`,
      )
      .bind(group.id, new Date(ctx.nowMs - FINALIZE_DAYS * DAY_MS).toISOString(), visibleFrom(group), group.organizer_player_id ?? ''),
  ]);
  const checks = res.slice(0, INTEGRITY_SQL.length).flatMap((r) => {
    // Each file answers with exactly one row. No row is "could not be made", never "all fine".
    if (!r.results[0]) throw new Error('no answer');
    return Object.entries(r.results[0] as Record<string, number>).filter(([k, n]) => !k.startsWith('info_') && Number(n) > 0).map(([k]) => k);
  });
  return { checks, games: res[INTEGRITY_SQL.length].results as unknown as Look['games'] };
}

/** One row for a task (no game), written over. */
export const writeRow = (db: D1Database, groupId: string, task: string, detail: string | null, at: string) =>
  db.batch([
    db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, task),
    db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), groupId, task, detail, at),
  ]);

/** After the clock's own work (server/tasks.ts cronTick). Never throws. */
export async function houseTick(ctx: Ctx): Promise<void> {
  try {
    const [groups, alerts, off, rows] = await (async () => {
      // The hour first, from the group's time zone alone (one place, Eastern): every other tick stops here with nothing read.
      if (!lookNow(ctx.nowMs, 'America/Detroit')) return [];
      const g = '(SELECT id FROM groups ORDER BY created_at LIMIT 1)';
      return ctx.db.batch([
        ctx.db.prepare('SELECT * FROM groups ORDER BY created_at LIMIT 1'),
        ctx.db.prepare(`SELECT * FROM organizer_alerts WHERE group_id = ${g}`),
        ctx.db.prepare(`SELECT 1 AS x FROM task_log WHERE group_id = ${g} AND kind = 'off' LIMIT 1`),
        ctx.db.prepare(`SELECT task, detail, at FROM task_log WHERE group_id = ${g} AND session_id IS NULL AND kind = 'mark' AND task IN ('${LOOK_TASK}', '${ALERTS_TASK}')`),
      ]);
    })();
    const group = groups?.results[0] as unknown as GroupRow | undefined;
    if (!group) return;
    const row = (task: string) => (rows!.results as unknown as { task: string; detail: string | null; at: string }[]).find((r) => r.task === task);
    await weekly(ctx, group, row(LOOK_TASK)).catch(() => {});
    if (off!.results.length === 0) await alertsStillWork(ctx, group.id, (alerts!.results[0] as unknown as AlertRow | undefined) ?? null, row(ALERTS_TASK));
  } catch {
    // Tomorrow is another look.
  }
}
export function lookNow(nowMs: number, tz: string): boolean {
  const p = localParts(nowMs, tz);
  return p.hour === LOOK_HOUR && p.minute < LOOK_MINUTES;
}

async function weekly(ctx: Ctx, group: GroupRow, last: { detail: string | null; at: string } | undefined): Promise<void> {
  const was = readLook(last?.detail);
  const age = last ? ctx.nowMs - Date.parse(last.at) : Infinity;
  if (age < (was && fine(was) ? WEEK_MS : AGAIN_MS)) return;
  const now = await look(ctx, group).catch((): Look => ({ checks: [], games: [], failed: true }));
  await writeRow(ctx.db, group.id, LOOK_TASK, JSON.stringify(now), ctx.nowIso);
}

/** `mark`: the last Telegram known to have gone out (organizer_alerts keeps only the last try; server/alerts.ts recordResult moves this on before a failure hides a success), and in `detail` the last try of this one. */
async function alertsStillWork(ctx: Ctx, groupId: string, row: AlertRow | null, mark: { detail: string | null; at: string } | undefined): Promise<void> {
  if (!connected(ctx.env) || !prefsOf(row).enabled) return;
  const good = row?.last_ok ? row.last_at : null;
  if (!mark || (good && good > mark.at)) {
    // Nothing known yet: the 14 days start with the last try, or now.
    mark = { detail: null, at: good ?? row?.last_at ?? ctx.nowIso };
    await writeRow(ctx.db, groupId, ALERTS_TASK, null, mark.at);
  }
  if (ctx.nowMs - Date.parse(mark.at) < QUIET_DAYS * DAY_MS || ctx.nowMs - Date.parse(mark.detail ?? '1970-01-01') < AGAIN_MS) return;
  // Written before it goes, so two ticks never send two.
  const claimed = await ctx.db
    .prepare("UPDATE task_log SET detail = ?3 WHERE group_id = ?1 AND session_id IS NULL AND task = ?2 AND kind = 'mark' AND detail IS ?4")
    .bind(groupId, ALERTS_TASK, ctx.nowIso, mark.detail)
    .run();
  if (claimed.meta.changes) await deliver(ctx, groupId, ALERTS_TEXT);
}

// ---------- the cards ----------

/** From this month on (the backup card starts with a 1st, never in the middle of the month it was built in). */
const FIRST_BACKUP_MONTH = '2027-01';
/** With Drive set up, the card waits until this day of the month: the script has had two or three daily tries by then. */
const DRIVE_MISSED_DAY = 3;

/** "2027-01", on the group's own clock. */
export function monthOf(nowMs: number, tz: string): string {
  const p = localParts(nowMs, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

/** `detail`: the look's row, and `drive`: the last month saved to Drive, both read with Home's one small read (server/venmoCards.ts venmoHomeRead). `sessions`: Home's own, so a game finalized since is not named. */
export function houseCards(o: { nowMs: number; tz: string; detail: string | null; drive: string | null; sessions: readonly Pick<SessionRow, 'id' | 'status' | 'finalized_at'>[]; viewOnly: boolean }): HouseCard[] {
  const out: HouseCard[] = [];
  const l = readLook(o.detail);
  if (l) {
    const done = new Set(o.sessions.filter((s) => s.finalized_at || s.status === 'canceled').map((s) => s.id));
    const games = l.games.filter((g) => !done.has(g.id));
    const lines = [
      ...(l.failed ? ['The weekly money check could not run.'] : []),
      ...l.checks.map((c) => CHECK_WORDS[c] ?? 'A money check does not add up.'),
      ...games.map((g) => `${formatShortDate(g.at, o.tz)} was never finalized.`),
    ];
    if (lines.length) out.push({ key: 'house:look', sig: [l.failed ? 'failed' : '', ...l.checks, ...games.map((g) => g.id)].join('|'), tone: 'amber', title: 'Something looks off', lines: [...new Set(lines)] });
  }
  const month = monthOf(o.nowMs, o.tz);
  const needed = o.drive === null || (o.drive < month && localParts(o.nowMs, o.tz).day >= DRIVE_MISSED_DAY);
  if (!o.viewOnly && month >= FIRST_BACKUP_MONTH && needed) out.push({ key: 'house:backup', sig: month, tone: 'blue', title: 'Monthly backup', lines: [], file: '/api/admin/backup', button: 'Download' });
  return out;
}
