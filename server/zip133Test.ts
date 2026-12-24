// Zip 133 (🎾133.guest), PREVIEW ONLY: the "133" stage of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only
// route, nothing on live). One tap puts three regular games on the fake database, each booked, Alex in, Parker, Rowan, Sage and Wren in and
// paid $14 (real calls: Give spot, Mark paid, Add a guest), Guest spot on:
//   1 (TOMORROW 5:00 PM)  no guest yet: Players > Alex's three dots > Add a guest. 5 in, then 6 in with "Alex + Sam (guest)". Remove guest.
//   2 (earlier today)     Alex's guest Sam already in, the game over, not finalized: Finalize > Everyone played: 6 played, $9 each.
//   3 (earlier today)     the same game with no guest: Finalize: 5 played, $11 each, exactly as always.
// Games 2 and 3 are built as tomorrow's games through the real calls (a game that started refuses a new guest), then only their times are
// moved back by hand (the fake clock cannot run ahead). Fixed ids, so a second tap puts the same three games back as they were.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { setGuestSpotForAll } from './guestSpot';
import { dayParts } from '../shared/tournament';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { todayKey } from './tournament';

export const ZIP133_STAGES = ['zip133_org_guest'] as const;
export type Zip133Stage = (typeof ZIP133_STAGES)[number];
export const isZip133Stage = (s: unknown): s is Zip133Stage => typeof s === 'string' && (ZIP133_STAGES as readonly string[]).includes(s);

export const ZIP133_IDS = {
  open: '00000133-0000-4000-8000-000000000001',
  overGuest: '00000133-0000-4000-8000-000000000002',
  overPlain: '00000133-0000-4000-8000-000000000003',
} as const;
const OTHERS = ['Parker', 'Rowan', 'Sage', 'Wren'];

export async function zip133Stage(ctx: Ctx, group: GroupRow, stage: Zip133Stage) {
  await setGuestSpotForAll(ctx.db, group.id, true, ctx.nowIso);
  const tz = group.timezone;
  const today = dayParts(todayKey(ctx.nowMs, tz));
  const at = (add: number, minute: number) =>
    new Date(zonedTimeToUtc(today.year, today.month, today.day + add, Math.floor(minute / 60), minute % 60, tz)).toISOString();
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${OTHERS.map(() => '?').join(', ')})`)
    .bind(group.id, ...OTHERS)
    .all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const admin = await import('./admin');
  const guest = await import('./guestActions');
  const on = (sid: string) => ({ ...ctx, params: { id: sid } }) as Ctx;
  const skipped: string[] = [];
  const tryIt = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      skipped.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // Every game starts as tomorrow at 5:00 PM, 2:00 PM and 11:00 AM (inside Sunday's hours too; one at a time, so a slot never overlaps another), then 2 and 3 move back.
  const slots = [
    { id: ZIP133_IDS.open, what: 'open', start: 17 * 60, guest: false },
    { id: ZIP133_IDS.overGuest, what: 'over with guest', start: 14 * 60, guest: true },
    { id: ZIP133_IDS.overPlain, what: 'over, no guest', start: 11 * 60, guest: false },
  ];
  // A start no other game of the group has (one game per start time): 15 minutes later until it is free.
  const free = async (iso: string, self: string) => {
    let ms = Date.parse(iso);
    for (let i = 0; i < 16; i++) {
      const taken = await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ?1 AND (planned_starts_at = ?2 OR starts_at = ?2) AND id <> ?3').bind(group.id, new Date(ms).toISOString(), self).first();
      if (!taken) break;
      ms += 15 * 60_000;
    }
    return new Date(ms).toISOString();
  };
  for (const slot of slots) {
    const startsAt = await free(at(1, slot.start), slot.id);
    const endsAt = new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString();
    const deadline = new Date(Date.parse(startsAt) - 12 * 3_600_000).toISOString();
    const had = await ctx.db.prepare('SELECT id FROM sessions WHERE id = ?').bind(slot.id).first<{ id: string }>();
    if (had) {
      await ctx.db.batch([
        // A fresh start (fake database only): this game's credit rows, seats, Finalize, extra time and court state from the last tap go first.
        ctx.db.prepare('DELETE FROM credit_ledger WHERE session_id = ?').bind(slot.id),
        ctx.db.prepare('DELETE FROM session_players WHERE session_id = ?').bind(slot.id),
        ctx.db.prepare('DELETE FROM task_log WHERE session_id = ?').bind(slot.id),
        ctx.db
          .prepare(
            "UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ?, cancellation_deadline_at = ?, status = 'planned', canceled_at = NULL, canceled_by = NULL, cancel_reason = NULL, finalized_at = NULL, final_price_cents = NULL, final_played_count = NULL, extra_minutes = NULL, extra_cost_cents = NULL, booking_status = 'needs_booking', court = NULL, updated_at = ? WHERE id = ?",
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
    await tryIt(`${slot.what} booked`, () => admin.setCourtStatus(on(slot.id), { status: 'booked' }));
    await tryIt(`${slot.what} Alex in`, () => admin.organizerInOut(on(slot.id), { in: true }));
    for (const name of OTHERS) {
      const pid = idOf.get(name);
      if (!pid) continue;
      await tryIt(`${slot.what} ${name}`, () => admin.editRoster(on(slot.id), { playerId: pid, action: 'confirm' }));
      await tryIt(`${slot.what} ${name} paid`, () => admin.setPayment(on(slot.id), { playerId: pid, paid: true }));
    }
    const orgId = group.organizer_player_id;
    if (slot.guest && orgId) await tryIt(`${slot.what} Sam`, () => guest.addGuest(on(slot.id), { playerId: orgId, name: 'Sam' }));
  }
  // Games 2 and 3 already played: they ended an hour ago (2 hours each, the guest game first, so its card is first), so Finalize ("Did you guys play?") shows now.
  const now = localParts(ctx.nowMs, tz);
  const nowMin = now.hour * 60 + now.minute;
  const endA = Math.floor((nowMin - 60) / 30) * 30;
  for (const [id, end] of [
    [ZIP133_IDS.overGuest, endA - 30],
    [ZIP133_IDS.overPlain, endA],
  ] as const) {
    const startsAt = await free(new Date(Date.parse(at(0, end)) - 2 * 3_600_000).toISOString(), id);
    const endsAt = new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString();
    const deadline = new Date(Date.parse(startsAt) - 12 * 3_600_000).toISOString();
    await ctx.db
      .prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ?, cancellation_deadline_at = ?, updated_at = ? WHERE id = ?')
      .bind(startsAt, endsAt, startsAt, deadline, ctx.nowIso, id)
      .run();
  }
  return { ok: true, stage, ids: ZIP133_IDS, skipped };
}
