// Zip 172 (🎾172.two-courts), PREVIEW ONLY: the "172" stage of the Tournament test page (server/tournamentTest.ts calls it; the same
// preview-only route, nothing on live). The fake database only, the same small set of fake names. One tap puts two games on it:
//   1 (TONIGHT, or tomorrow 7:00 PM when it is already late)  booked, 2 courts, Courts 15+16, 8 in: Alex, Vic, Wren, Zoe, Quinn, Rowan,
//     Parker, Reese (Parker and Rowan paid). View as Vic, Drop out: 8 to 7, and admin Home shows the Telegram it would send (never sent).
//   2 (in 2 days, 7:00 PM)  booked, 2 courts, no court numbers yet, 5 in: Alex, Sage, Christopher Vanderberg, Wren, Zoe. The cards say
//     "2 courts"; View as Vic: no "If 6 play" note (2 courts: nothing comes back until the 9th).
// Fixed ids, so a second tap puts the same two games back as they were (and clears the last "would send" texts).
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { dayParts } from '../shared/tournament';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { todayKey } from './tournament';
import { SECOND_COURT_WOULD_TASK } from './alerts';

export const ZIP172_STAGES = ['zip172_start'] as const;
export type Zip172Stage = (typeof ZIP172_STAGES)[number];
export const isZip172Stage = (s: unknown): s is Zip172Stage => typeof s === 'string' && (ZIP172_STAGES as readonly string[]).includes(s);

export const ZIP172_IDS = {
  eight: '00000172-0000-4000-8000-000000000001',
  five: '00000172-0000-4000-8000-000000000002',
} as const;
const EIGHT = ['Vic', 'Wren', 'Zoe', 'Quinn', 'Rowan', 'Parker', 'Reese'];
const FIVE = ['Sage', 'Christopher Vanderberg', 'Wren', 'Zoe'];

export async function zip172Stage(ctx: Ctx, group: GroupRow, stage: Zip172Stage) {
  const tz = group.timezone;
  const today = dayParts(todayKey(ctx.nowMs, tz));
  const at = (add: number, minute: number) => new Date(zonedTimeToUtc(today.year, today.month, today.day + add, Math.floor(minute / 60), minute % 60, tz)).toISOString();
  // Game 1 tonight: the next half hour at least 90 minutes away (so Drop out still alerts), by 8:00 PM; later than that, tomorrow at 7:00 PM.
  const now = localParts(ctx.nowMs, tz);
  const soon = Math.ceil((now.hour * 60 + now.minute + 90) / 30) * 30;
  const first = soon <= 20 * 60 ? at(0, Math.max(soon, 17 * 60)) : at(1, 19 * 60);
  const names = [...new Set([...EIGHT, ...FIVE])];
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${names.map(() => '?').join(', ')})`)
    .bind(group.id, ...names)
    .all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const admin = await import('./admin');
  const on = (sid: string) => ({ ...ctx, params: { id: sid } }) as Ctx;
  const skipped: string[] = [];
  const tryIt = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      skipped.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // A start no other game of the group has (one game per start time): 15 minutes later until it is free.
  const free = async (iso: string, self: string) => {
    let ms = Date.parse(iso);
    for (let i = 0; i < 16; i++) {
      const taken = await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND planned_starts_at = ? AND id <> ?').bind(group.id, new Date(ms).toISOString(), self).first();
      if (!taken) break;
      ms += 15 * 60_000;
    }
    return new Date(ms).toISOString();
  };
  await ctx.db.prepare('DELETE FROM task_log WHERE group_id = ? AND task = ?').bind(group.id, SECOND_COURT_WOULD_TASK).run();
  await ctx.db.prepare("DELETE FROM rate_events WHERE kind = 'court2_down' AND client_key IN (?, ?)").bind(ZIP172_IDS.eight, ZIP172_IDS.five).run();
  const slots = [
    { id: ZIP172_IDS.eight, what: 'eight', start: first, court: 15, court2: 16, people: EIGHT, paid: ['Parker', 'Rowan'] },
    { id: ZIP172_IDS.five, what: 'five', start: at(2, 19 * 60), court: null, court2: null, people: FIVE, paid: [] as string[] },
  ];
  for (const slot of slots) {
    const startsAt = await free(slot.start, slot.id);
    const endsAt = new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString();
    const deadline = new Date(Date.parse(startsAt) - 12 * 3_600_000).toISOString();
    const had = await ctx.db.prepare('SELECT id FROM sessions WHERE id = ?').bind(slot.id).first<{ id: string }>();
    if (had) {
      await ctx.db.batch([
        // A fresh start (fake database only): this game's credit rows, seats, marks and court state from the last tap go first.
        ctx.db.prepare('DELETE FROM credit_ledger WHERE session_id = ?').bind(slot.id),
        ctx.db.prepare('DELETE FROM session_players WHERE session_id = ?').bind(slot.id),
        ctx.db.prepare('DELETE FROM task_log WHERE session_id = ?').bind(slot.id),
        ctx.db
          .prepare(
            "UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ?, cancellation_deadline_at = ?, status = 'planned', canceled_at = NULL, canceled_by = NULL, cancel_reason = NULL, finalized_at = NULL, final_price_cents = NULL, final_played_count = NULL, booking_status = 'needs_booking', court = NULL, court2 = NULL, courts = 1, updated_at = ? WHERE id = ?",
          )
          .bind(startsAt, endsAt, startsAt, deadline, ctx.nowIso, slot.id),
      ]);
    } else {
      await ctx.db
        .prepare(
          `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, NULL, 0, ?, ?)`,
        )
        .bind(slot.id, group.id, startsAt, endsAt, startsAt, deadline, ctx.nowIso, ctx.nowIso)
        .run();
    }
    await ctx.db.prepare('UPDATE sessions SET courts = 2, court = ?, court2 = ? WHERE id = ?').bind(slot.court, slot.court2, slot.id).run();
    await tryIt(`${slot.what} booked`, () => admin.setCourtStatus(on(slot.id), { status: 'booked' }));
    await tryIt(`${slot.what} Alex in`, () => admin.organizerInOut(on(slot.id), { in: true }));
    for (const name of slot.people) {
      const pid = idOf.get(name);
      if (!pid) continue;
      await tryIt(`${slot.what} ${name}`, () => admin.editRoster(on(slot.id), { playerId: pid, action: 'confirm' }));
      if (slot.paid.includes(name)) await tryIt(`${slot.what} ${name} paid`, () => admin.setPayment(on(slot.id), { playerId: pid, paid: true }));
    }
  }
  return { ok: true, stage, ids: ZIP172_IDS, skipped };
}
