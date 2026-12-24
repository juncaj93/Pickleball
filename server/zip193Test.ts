// Zip 193 (🎾193.alerts), PREVIEW ONLY: the "193" steps of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only
// route, nothing on live).
//   a  the made-up calendar has a game 30 minutes earlier: the read moves it, a green "Time fixed to ..." card (Zip 121's own stage)
//   b  one game two hours from now: Alex, Parker, Rowan and Sage in, Rowan and Sage not paid, Quinn dropped late (their $14 is credit)
//   c  the next two games end after the venue closes (9 PM on those two days): Edit, Cancel, Keep. Step a puts the normal hours back.
// Step b has a fixed id, so a second tap starts it over. No other game is touched by it.
import type { Ctx } from './context';
import type { GroupRow, SessionRow } from './repo';
import { recordLateDrop, withdraw } from './roster';
import { settingsOf } from './repo';
import { HIDDEN_GAME_TASK } from './moneyRework';
import { dayKey } from '../shared/courtReserve';

export const ZIP193_STAGES = ['zip193_a', 'zip193_b', 'zip193_c'] as const;
export type Zip193Stage = (typeof ZIP193_STAGES)[number];
export const isZip193Stage = (s: unknown): s is Zip193Stage => typeof s === 'string' && (ZIP193_STAGES as readonly string[]).includes(s);
export const ZIP193_GAME = '00000193-0000-4000-8000-000000000001';
const OTHERS = ['Parker', 'Rowan', 'Sage', 'Quinn'];
const PAID = ['Parker', 'Quinn'];
const HOUR = 3_600_000;

export async function zip193Stage(ctx: Ctx, group: GroupRow, stage: Zip193Stage, other: (stage: string) => Promise<unknown>) {
  if (stage !== 'zip193_b') {
    await other('venue_none');
    // The next two weeks' games on the list (a calm preview hides the empty ones), so the step has a game to look at.
    const { results: next } = await ctx.db
      .prepare("SELECT id, starts_at FROM sessions WHERE group_id = ? AND id <> ? AND starts_at > ? AND starts_at < ? AND status <> 'canceled' ORDER BY starts_at")
      .bind(group.id, ZIP193_GAME, new Date(ctx.nowMs + HOUR).toISOString(), new Date(ctx.nowMs + 14 * 24 * HOUR).toISOString())
      .all<{ id: string; starts_at: string }>();
    if (next.length) await ctx.db.batch(next.map((g) => ctx.db.prepare('DELETE FROM task_log WHERE session_id = ? AND task = ?').bind(g.id, HIDDEN_GAME_TASK)));
    if (stage === 'zip193_a') return other('zip121_fixtime');
    const two = next.slice(0, 2);
    const specials = two.map((g) => {
      const date = dayKey(Date.parse(g.starts_at), group.timezone);
      return { id: `pv-193-${date}`, name: 'Early close', from: date, to: date, oneDay: true, day: { open: 8 * 60, close: 21 * 60 } };
    });
    const row = await ctx.db.prepare('SELECT settings_json FROM groups WHERE id = ?').bind(group.id).first<{ settings_json: string | null }>();
    const settings = { ...(JSON.parse(row?.settings_json || '{}') as Record<string, unknown>), venueHours: { specials } };
    await ctx.db.batch([
      ctx.db.prepare('UPDATE groups SET settings_json = ? WHERE id = ?').bind(JSON.stringify(settings), group.id),
      ...two.map((g) => ctx.db.prepare("DELETE FROM alert_dismissals WHERE group_id = ? AND alert_key LIKE ?").bind(group.id, `hours:%${g.id}%`)),
    ]);
    return { ok: two.length > 0, stage };
  }
  const id = ZIP193_GAME;
  const iso = (ms: number) => new Date(ms).toISOString();
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${OTHERS.map(() => '?').join(', ')})`)
    .bind(group.id, ...OTHERS)
    .all<{ id: string; display_name: string }>();
  const admin = await import('./admin');
  const on = { ...ctx, params: { id } } as Ctx;
  // One game per start time in a group: 15 minutes earlier until it is free.
  const { results: rows } = await ctx.db.prepare('SELECT starts_at FROM sessions WHERE group_id = ? AND id <> ?').bind(group.id, id).all<{ starts_at: string }>();
  const taken = new Set(rows.map((r) => Date.parse(r.starts_at)));
  let start = Math.floor(ctx.nowMs / (HOUR / 2)) * (HOUR / 2) + 2 * HOUR;
  while (taken.has(start)) start -= HOUR / 4;
  await ctx.db.batch([
    // A fresh start (fake database only): this one game, its seats, its credit and its X's.
    ...['credit_ledger', 'session_players', 'task_log'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE session_id = ?`).bind(id)),
    ctx.db.prepare('DELETE FROM sessions WHERE id = ?').bind(id),
    ctx.db.prepare('DELETE FROM alert_dismissals WHERE group_id = ? AND alert_key LIKE ?').bind(group.id, `%${id}%`),
    ctx.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, NULL, ?5, 1, NULL, 1, ?6, ?6)`,
      )
      .bind(id, group.id, iso(start), iso(start + 2 * HOUR), iso(start - 12 * HOUR), ctx.nowIso),
  ]);
  await admin.setCourtStatus(on, { status: 'booked' });
  await admin.organizerInOut(on, { in: true });
  for (const p of players) {
    await admin.editRoster(on, { playerId: p.id, action: 'confirm' });
    if (PAID.includes(p.display_name)) await admin.setPayment(on, { playerId: p.id, paid: true });
  }
  const quinn = players.find((p) => p.display_name === 'Quinn');
  const game = await ctx.db.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first<SessionRow>();
  if (quinn && game) {
    await withdraw(ctx.db, group, game, quinn.id, ctx.nowMs, { lateFees: true });
    await recordLateDrop(ctx.db, game, quinn.id, ctx.nowMs, settingsOf(group), group.timezone, true);
  }
  return { ok: !!quinn, stage, game: id };
}
