// Zip 188 (🎾188.autofinal), PREVIEW ONLY: the "188" steps of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only
// route, nothing on live). One game on the fake database: booked, Alex in, Parker, Rowan, Sage and Quinn in and paid $14 (real calls), Auto
// finalize on. A preview has no clock, so step b IS the clock: it runs the very job the clock runs, on a game whose noon has passed.
//   a  the game ended an hour ago: "Finalizes itself <tomorrow> at noon"
//   b  the same game two days ago, untouched: finalized by the clock's own code, $3 back each, the card with the X
//   c  the game ended an hour ago and Parker's I paid is not confirmed: who to confirm, no noon line. Mark paid: the noon line is back
// A fixed id, so a second tap starts it over. No other game is touched.
import type { Ctx } from './context';
import type { GroupRow, SessionRow } from './repo';
import { autoFinalizeTick } from './autoFinalize';
import { newId } from './crypto';
import { AUTO_FINALIZE } from '../shared/autoFinalize';

export const ZIP188_STAGES = ['zip188_a', 'zip188_b', 'zip188_c'] as const;
export type Zip188Stage = (typeof ZIP188_STAGES)[number];
export const isZip188Stage = (s: unknown): s is Zip188Stage => typeof s === 'string' && (ZIP188_STAGES as readonly string[]).includes(s);
export const ZIP188_GAME = '00000188-0000-4000-8000-000000000001';
const OTHERS = ['Parker', 'Rowan', 'Sage', 'Quinn'];
const HOUR = 3_600_000;

export async function zip188Stage(ctx: Ctx, group: GroupRow, stage: Zip188Stage) {
  const id = ZIP188_GAME;
  const iso = (ms: number) => new Date(ms).toISOString();
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${OTHERS.map(() => '?').join(', ')})`)
    .bind(group.id, ...OTHERS)
    .all<{ id: string; display_name: string }>();
  const admin = await import('./admin');
  const on = { ...ctx, params: { id } } as Ctx;
  // Made as tomorrow's game (a game that started refuses new players), then only its times move back.
  const half = Math.floor(ctx.nowMs / (30 * 60_000)) * 30 * 60_000;
  // One game per start time in a group: 15 minutes earlier until it is free.
  const free = async (ms: number) => {
    const { results } = await ctx.db.prepare('SELECT starts_at FROM sessions WHERE group_id = ? AND id <> ?').bind(group.id, id).all<{ starts_at: string }>();
    const taken = new Set(results.map((r) => Date.parse(r.starts_at)));
    while (taken.has(ms)) ms -= 15 * 60_000;
    return ms;
  };
  const start = await free(half + 24 * HOUR);
  await ctx.db.batch([
    // A fresh start (fake database only): this one game, its seats, its credit and its X.
    ...['credit_ledger', 'session_players', 'task_log'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE session_id = ?`).bind(id)),
    ctx.db.prepare('DELETE FROM sessions WHERE id = ?').bind(id),
    ctx.db.prepare("DELETE FROM alert_dismissals WHERE group_id = ? AND alert_key LIKE 'autofinal:%'").bind(group.id),
    ctx.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, NULL, ?5, 1, NULL, 1, ?6, ?6)`,
      )
      .bind(id, group.id, iso(start), iso(start + 2 * HOUR), iso(start - 12 * HOUR), ctx.nowIso),
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, AUTO_FINALIZE.task),
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, AUTO_FINALIZE.task, iso(ctx.nowMs - 10 * 24 * HOUR)),
  ]);
  await admin.setCourtStatus(on, { status: 'booked' });
  await admin.organizerInOut(on, { in: true });
  for (const p of players) {
    await admin.editRoster(on, { playerId: p.id, action: 'confirm' });
    if (stage !== 'zip188_c' || p.display_name !== 'Parker') await admin.setPayment(on, { playerId: p.id, paid: true });
  }
  const ends = (await free(half - 3 * HOUR - (stage === 'zip188_b' ? 48 * HOUR : 0))) + 2 * HOUR;
  await ctx.db.batch([
    ctx.db.prepare('UPDATE sessions SET starts_at = ?1, ends_at = ?2, cancellation_deadline_at = ?3, updated_at = ?2 WHERE id = ?4').bind(iso(ends - 2 * HOUR), iso(ends), iso(ends - 14 * HOUR), id),
    ctx.db.prepare('UPDATE session_players SET updated_at = ? WHERE session_id = ?').bind(iso(ends), id),
    ...(stage === 'zip188_c'
      ? [ctx.db.prepare("UPDATE session_players SET payment_status = 'paid', payment_amount_cents = 1400, paid_at = ?1, self_paid_at = ?1 WHERE session_id = ?2 AND player_id = ?3").bind(iso(ends), id, players.find((p) => p.display_name === 'Parker')?.id ?? '')]
      : []),
  ]);
  const game = await ctx.db.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first<SessionRow>();
  const ran = stage === 'zip188_b' && !!game && (await autoFinalizeTick(ctx, group, [game]));
  return { ok: true, stage, ran };
}
