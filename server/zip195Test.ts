// Zip 195 (🎾195.cleanup), PREVIEW ONLY: the "195" steps of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only
// route, nothing on live).
//   a  yesterday's game finalized cheaper with six in. Quinn never paid, and now their $14 is here by Venmo: what Quinn owes, with Apply.
//   b  a Pickup Americano near its end, and one player just left: the night card offers a round. Wren's guest Sam has not paid (Players list).
// Each step puts the other's game away: with both, Quinn owes for two games and the card (rightly) does not guess. Step b is Zip 183's game.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { finalizeSession } from './finalize';
import { adminQuickFrom, quickGames, quickRead } from './quick';
import { cronVenmoEmail, setVenmoAutoPaidSwitch } from './venmoAutoPaid';
import { clearZip183, zip183Stage } from './zip183Test';

export const ZIP195_STAGES = ['zip195_a', 'zip195_b'] as const;
export type Zip195Stage = (typeof ZIP195_STAGES)[number];
export const isZip195Stage = (s: unknown): s is Zip195Stage => typeof s === 'string' && (ZIP195_STAGES as readonly string[]).includes(s);
export const ZIP195_GAME = '00000195-0000-4000-8000-000000000001';
const OTHERS = ['Vic', 'Wren', 'Zoe', 'Rowan', 'Quinn'];
const MIN = 60_000;
const HOUR = 60 * MIN;

export async function zip195Stage(ctx: Ctx, group: GroupRow, stage: Zip195Stage) {
  if (stage === 'zip195_b') return someoneLeft(ctx, group);
  const id = ZIP195_GAME;
  const iso = (ms: number) => new Date(ms).toISOString();
  await setVenmoAutoPaidSwitch(ctx, { on: true });
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${OTHERS.map(() => '?').join(', ')})`)
    .bind(group.id, ...OTHERS)
    .all<{ id: string; display_name: string }>();
  const admin = await import('./admin');
  const on = { ...ctx, params: { id } } as Ctx;
  // One game per start time in a group: 15 minutes earlier until it is free.
  const { results: rows } = await ctx.db.prepare('SELECT starts_at FROM sessions WHERE group_id = ? AND id <> ?').bind(group.id, id).all<{ starts_at: string }>();
  const taken = new Set(rows.map((r) => Date.parse(r.starts_at)));
  const free = (ms: number) => {
    while (taken.has(ms)) ms -= HOUR / 4;
    return ms;
  };
  // Made as tomorrow's game (a game that started refuses new players), then only its times move back.
  const half = Math.floor(ctx.nowMs / (HOUR / 2)) * (HOUR / 2);
  const start = free(half + 24 * HOUR);
  await clearZip183(ctx, group);
  await clear(ctx, group);
  await ctx.db.batch([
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
    if (p.display_name !== 'Quinn') await admin.setPayment(on, { playerId: p.id, paid: true });
  }
  const began = free(half - 24 * HOUR);
  await ctx.db.prepare('UPDATE sessions SET starts_at = ?1, ends_at = ?2, cancellation_deadline_at = ?3 WHERE id = ?4').bind(iso(began), iso(began + 2 * HOUR), iso(began - 12 * HOUR), id).run();
  await finalizeSession(on, { everyone: true });
  // The door, as the mail Worker knocks (its secret exists only here, for this one call). No email ever reaches a preview.
  const secret = crypto.randomUUID();
  const at = { ...ctx, env: { ...ctx.env, VENMO_MAIL_SECRET: secret }, req: new Request(ctx.req.url, { headers: { 'X-Venmo-Secret': secret } }) } as Ctx;
  await cronVenmoEmail(at, { kind: 'payment', txnId: `4195${String(ctx.nowMs).slice(-11)}0001`, amountCents: 1400, payer: 'Quinn Fake', note: null, paidAtMs: ctx.nowMs, says: 'game' });
  return { ok: true, stage, game: id };
}

/** A fresh start (fake database only): step a's game, its seats and its credit, and Quinn's payments. */
async function clear(ctx: Ctx, group: GroupRow) {
  await ctx.db.batch([
    ...['credit_ledger', 'session_players', 'task_log'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE session_id = ?`).bind(ZIP195_GAME)),
    ctx.db.prepare('DELETE FROM sessions WHERE id = ?').bind(ZIP195_GAME),
    ...['venmo_senders', 'venmo_held', 'venmo_seen'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE group_id = ?`).bind(group.id)),
  ]);
}

/** Eight started, seven games are in, and the player on no court right now leaves. */
async function someoneLeft(ctx: Ctx, group: GroupRow) {
  await clear(ctx, group);
  const made = (await zip183Stage(ctx, group, 'zip183_s5', { ago: 57, format: 'americano', scored: 7 })) as { id: string; game: string };
  const on = { ...ctx, params: { id: made.id } } as Ctx;
  const view = async () => {
    const r = quickRead(group.id, ctx.nowMs, group.timezone);
    return adminQuickFrom((await ctx.db.prepare(r.sql).bind(...r.values).all()).results as unknown[], group.timezone, ctx.nowMs)[0].tour.rounds!;
  };
  const v = await view();
  const playing = new Set(v.games.filter((g) => g.status === 'playing').flatMap((g) => [...g.a.ids, ...g.b.ids]));
  const later = v.games.filter((g) => g.status === 'later');
  // Somebody with games still to come.
  const who = v.players.find((p) => p.id !== group.organizer_player_id && !playing.has(p.id) && later.some((g) => [...g.a.ids, ...g.b.ids].includes(p.id)));
  if (who) for (const action of ['late', 'notComing']) await quickGames(on, { action, unit: who.id });
  return { ok: !!who, stage: 'zip195_b', id: made.id, game: made.game, left: who?.name ?? null, offered: !!(await view()).bonus };
}
