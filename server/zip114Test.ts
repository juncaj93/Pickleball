// Zip 114 (🎾114.downgrade), PREVIEW ONLY: the Tournament test page's stages for "Downgrade to normal night" (src/pages/admin/TournamentTest.tsx
// THIS_ZIP). Each builds a tournament with $18 tickets on the preview's own names, on a day with no game (so the downgrade is not stopped by a
// regular game that day), and the later ones run the real downgrade (server/tournamentDowngrade.ts runDowngrade, the very code the confirm's
// tap runs) so the tester starts right after it.
//
//   zip114_five        5 locked in and paid $18 (Vic and Wren with credit, Rowan, Parker and Quinn by Venmo), the night 8 days out. Start here:
//                      the gear > Plans changed? > Downgrade to normal night > the confirm > Downgrade. Then /?as=Vic: the notice, $4 credit.
//   zip114_unpaid      the same, but Quinn signed up and never paid (owes $14 after), Reese signed up with $20 credit and no ticket ($14 from it).
//   zip114_drop_early  already downgraded, the game 3 days out (before 10:00 PM the night before): /?as=Vic, Drop out: the whole $18 is back as credit.
//   zip114_drop_late   already downgraded, the game 3 hours from now (after 10:00 PM the night before), 4 in: /?as=Wren, Drop out leaves 3: the regular
//                      late rule keeps $14 on the game (Late drops owe $14 is on, as on live); Wren keeps the $4.
//   zip114_played      already downgraded, the game ended an hour ago, 5 in: Home's Finalize (everyone played): $11 each, $3 more back each.
//   zip114_started     a night that has started (106's started night): the gear (Settings > Schedule > the tournament) has no Downgrade.
//
// The stages' games, seats and credit go again at the next stage (downgradeLeftovers, in the page's reset), so the fake books stay whole.
import type { Ctx } from './context';
import type { D1Database, D1PreparedStatement } from './db';
import { newId } from './crypto';
import { type GroupRow, organizerIdOf } from './repo';
import { todayKey, type TournamentRow } from './tournament';
import { planOf, runDowngrade } from './tournamentDowngrade';
import { DOWNGRADE_TASK } from '../shared/tournamentDowngrade';
import { defaultPayBy, startMsOf, tourReason } from '../shared/tournamentTickets';
import { NIGHT_START_MINUTES } from '../shared/tournament';
import { gameDayKey } from '../shared/tournamentClash';
import { localParts } from '../shared/time';

export const ZIP114_STAGES = ['zip114_five', 'zip114_unpaid', 'zip114_drop_early', 'zip114_drop_late', 'zip114_played', 'zip114_started'] as const;
export type Zip114Stage = (typeof ZIP114_STAGES)[number];
export const isZip114Stage = (s: string): s is Zip114Stage => (ZIP114_STAGES as readonly string[]).includes(s);

/** Same test credit reason as the other ticket stages (the page's reset takes it away again). */
const TEST_CREDIT = 'adjusted:Ticket stage credit';
const TICKET = 1800;

/**
 * The games the downgrade stages made, with their seats, credit and History lines, and the markers: gone before the next stage (the fake
 * database only; the page's reset runs this). The ids come from the markers, so nothing else is ever touched.
 */
export function downgradeLeftovers(db: D1Database, groupId: string): D1PreparedStatement[] {
  const made = `(SELECT json_extract(detail, '$.s') FROM task_log WHERE group_id = ?1 AND kind = 'mark' AND task LIKE '${DOWNGRADE_TASK}%')`;
  return [
    db.prepare(`DELETE FROM refund_requests WHERE group_id = ?1 AND ledger_id IN (SELECT id FROM credit_ledger WHERE session_id IN ${made})`).bind(groupId),
    db.prepare(`DELETE FROM credit_ledger WHERE group_id = ?1 AND session_id IN ${made}`).bind(groupId),
    db.prepare(`DELETE FROM session_players WHERE session_id IN ${made}`).bind(groupId),
    db.prepare(`DELETE FROM admin_audit_log WHERE group_id = ?1 AND session_id IN ${made}`).bind(groupId),
    db.prepare(`DELETE FROM task_log WHERE group_id = ?1 AND session_id IN ${made}`).bind(groupId),
    db.prepare(`DELETE FROM sessions WHERE group_id = ?1 AND id IN ${made}`).bind(groupId),
    db.prepare(`DELETE FROM task_log WHERE group_id = ?1 AND kind = 'mark' AND task LIKE '${DOWNGRADE_TASK}%'`).bind(groupId),
  ];
}

/** The first day `from` days out or later (Eastern) with no game at all, so a regular game that day never stops the downgrade. */
async function freeDay(ctx: Ctx, group: GroupRow, from: number): Promise<string> {
  const { results } = await ctx.db
    .prepare('SELECT starts_at FROM sessions WHERE group_id = ? AND starts_at > ?')
    .bind(group.id, new Date(ctx.nowMs - 86_400_000).toISOString())
    .all<{ starts_at: string }>();
  const busy = new Set(results.map((r) => gameDayKey(r.starts_at, group.timezone)));
  for (let i = from; i < from + 60; i++) {
    const key = todayKey(ctx.nowMs + i * 86_400_000, group.timezone);
    if (!busy.has(key)) return key;
  }
  return todayKey(ctx.nowMs + from * 86_400_000, group.timezone);
}

type Pay = 'credit' | 'cash' | 'none';

/** A $18 tournament ("Winter Classic") on `date` at `start` (minutes after midnight, Eastern), tickets open, with these names and payments. */
async function build(ctx: Ctx, group: GroupRow, date: string, start: number, cast: { name: string; pay: Pay }[], extraCredit: Record<string, number> = {}) {
  const { results: players } = await ctx.db
    .prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1')
    .bind(group.id)
    .all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const id = newId();
  const t0 = ctx.nowMs - 3 * 86_400_000;
  const at = (minutes: number) => new Date(t0 + minutes * 60_000).toISOString();
  const minutes = Math.min(150, 24 * 60 - start);
  const startMs = startMsOf(date, start, group.timezone);
  // Pay by: the usual default, but never after the start (a night 3 hours out has passed it: tickets are closed, as on the real night).
  const payBy = new Date(Math.min(Date.parse(defaultPayBy(date, NIGHT_START_MINUTES, group.timezone, ctx.nowMs)), startMs - 3_600_000)).toISOString();
  const statements: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, final_date,
           status, visibility, created_at, updated_at, date_picked_at, shown_at, format, second_credit_cents, pay_by, format_source)
         VALUES (?, ?, 'Winter Classic', 10, 2, ?, ?, ${TICKET}, 1400, ?, ?, 'tickets', 'all', ?, ?, ?, ?, 'doubles', 0, ?, NULL)`,
      )
      .bind(id, group.id, minutes, start, JSON.stringify([date]), date, at(0), ctx.nowIso, at(5), at(1), payBy),
  ];
  const organizerId = await organizerIdOf(ctx.db, group);
  let n = 0;
  for (const c of cast) {
    const pid = idOf.get(c.name);
    if (!pid) continue;
    n++;
    statements.push(
      ctx.db
        .prepare(
          `INSERT INTO tournament_signups (id, tournament_id, player_id, status, picked_level, approved_level, dates, joined_at, created_at, updated_at)
           VALUES (?, ?, ?, 'in', 320, NULL, ?, ?, ?, ?)`,
        )
        .bind(newId(), id, pid, JSON.stringify([date]), at(10 + n * 7), at(10 + n * 7), at(10 + n * 7)),
      ctx.db
        .prepare("INSERT INTO tournament_level_history (id, tournament_id, player_id, level, set_by, created_at) VALUES (?, ?, ?, 320, 'player', ?)")
        .bind(newId(), id, pid, at(10 + n * 7)),
    );
    if (c.pay === 'none' || pid === organizerId) continue;
    const paidAt = at(200 + n * 11);
    if (c.pay === 'credit') {
      statements.push(
        ctx.db
          .prepare(
            "INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) VALUES (?, ?, ?, 'kept', ?, 0, NULL, ?, ?)",
          )
          .bind(newId(), group.id, pid, TICKET, at(150), TEST_CREDIT),
        ctx.db
          .prepare(
            "INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) VALUES (?, ?, ?, 'used', ?, 0, NULL, ?, ?)",
          )
          .bind(newId(), group.id, pid, TICKET, paidAt, tourReason(id)),
      );
    }
    statements.push(
      ctx.db
        .prepare(
          `INSERT INTO tournament_tickets (id, tournament_id, player_id, place, place_at, price_cents, credit_cents, paid_cents, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, 'spot', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId(), id, pid, paidAt, TICKET, c.pay === 'credit' ? TICKET : 0, c.pay === 'cash' ? TICKET : 0, paidAt, paidAt, paidAt),
    );
  }
  for (const [name, cents] of Object.entries(extraCredit)) {
    const pid = idOf.get(name);
    if (pid)
      statements.push(
        ctx.db
          .prepare(
            "INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) VALUES (?, ?, ?, 'kept', ?, 0, NULL, ?, ?)",
          )
          .bind(newId(), group.id, pid, cents, at(160), TEST_CREDIT),
      );
  }
  await ctx.db.batch(statements);
  const t = await ctx.db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first<TournamentRow>();
  return t!;
}

const FIVE: { name: string; pay: Pay }[] = [
  { name: 'Vic', pay: 'credit' },
  { name: 'Wren', pay: 'credit' },
  { name: 'Rowan', pay: 'cash' },
  { name: 'Parker', pay: 'cash' },
  { name: 'Quinn', pay: 'cash' },
];

export async function zip114Stage(ctx: Ctx, group: GroupRow, stage: Zip114Stage, startedStage: () => Promise<unknown>) {
  if (stage === 'zip114_started') return { ...((await startedStage()) as Record<string, unknown>), stage };
  const tz = group.timezone;
  const evening = 19 * 60 + 30;
  if (stage === 'zip114_five' || stage === 'zip114_unpaid') {
    const date = await freeDay(ctx, group, 8);
    const cast = stage === 'zip114_five' ? FIVE : [...FIVE.slice(0, 4), { name: 'Quinn', pay: 'none' as Pay }, { name: 'Reese', pay: 'none' as Pay }];
    const t = await build(ctx, group, date, evening, cast, stage === 'zip114_unpaid' ? { Reese: 2000 } : {});
    return { ok: true, id: t.id, date, stage };
  }
  // The later stages: built, then downgraded by the real code (venue hours not checked: the late stage's game may sit at any hour).
  let date: string;
  let start: number;
  let cast = FIVE;
  if (stage === 'zip114_drop_early') {
    date = await freeDay(ctx, group, 3);
    start = evening;
  } else {
    // 3 hours from now (drop_late), or 3 hours ago shifted back after the downgrade (played): today or tomorrow, on the 5 minutes, never on
    // the very minute a game already starts (the database keeps one game per start time).
    let ms = Math.ceil((ctx.nowMs + 3 * 3_600_000) / 300_000) * 300_000;
    while (
      await ctx.db
        .prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND (starts_at = ? OR planned_starts_at = ?)')
        .bind(group.id, new Date(ms).toISOString(), new Date(ms).toISOString())
        .first()
    )
      ms += 300_000;
    const p = localParts(ms, tz);
    date = todayKey(ms, tz);
    start = p.hour * 60 + p.minute;
    if (stage === 'zip114_drop_late') cast = FIVE.slice(0, 4);
  }
  const t = await build(ctx, group, date, start, cast);
  const plan = await planOf(ctx, group, t, { venue: false, sameDay: false });
  // A regular game that day on the fake database would stop it: say so on the page instead of building half a stage.
  if (plan.blockers.length) return { ok: false, id: t.id, stage, blockers: plan.blockers };
  const done = await runDowngrade(ctx, group, t, plan);
  if (stage === 'zip114_played') {
    // The night is over: the game moved back so it ended an hour ago (the fake database only), ready for Finalize.
    const end = ctx.nowMs - 3_600_000;
    const len = Date.parse(plan.endsAt) - Date.parse(plan.startsAt);
    const startsAt = new Date(end - len).toISOString();
    await ctx.db
      .prepare('UPDATE sessions SET starts_at = ?1, planned_starts_at = NULL, ends_at = ?2, cancellation_deadline_at = ?3 WHERE id = ?4')
      .bind(startsAt, new Date(end).toISOString(), new Date(Date.parse(startsAt) - 12 * 3_600_000).toISOString(), done.sessionId)
      .run();
  }
  return { ok: true, id: t.id, date, stage, sessionId: done.sessionId };
}
