// Zip 141 (🎾141.needs-count), PREVIEW ONLY: the "141" stages of the Tournament test page (server/tournamentTest.ts calls these; the same
// preview-only route, nothing on live). The fake database only.
//   zip141_needs   Alex's Tue Dec 8 picture. Auto-in on (the CourtReserve sync's switch) and Alex in every upcoming game (the real backfill).
//                  The next Saturday at 12 PM (fixed id) has ONLY Alex, not booked. Every game before it (tonight, Thursday) gets Parker, Rowan
//                  and Sage too and is booked, so it has 4 in and no banner, exactly like live's Thu Dec 10. View as Vic: the top banner is the Saturday game:
//                  "Sat 12 PM needs 3 more" with ONE filled ball, and the card under it shows "Alex" in (before Zip 141: "needs 4 more", empty balls).
//   zip141_levels  Part B. Zip 127's Skills world (the club's history: 0, 1, 3, 6, 0 players at 2.0 to 4.0 by their latest level; Vic 3.0 with a
//                  3.5 Rec, Alex 3.5), then "The Americano Classic" open for sign-up, Everyone, with NOBODY signed up (Alex too). Sign up, step 1
//                  shows five dashed circles (before Zip 141: 1, 3 and 6 balls from the roster). Each sign-up then adds one ball on its own level.
//   zip141_start   both, in that order (the calm preview's default).
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { autoInBackfill } from './autoIn';
import { courtReserveForAll, setCourtReserveForAll } from './courtReserve';
import { dayParts } from '../shared/tournament';
import { zonedTimeToUtc } from '../shared/time';
import { todayKey } from './tournament';

export const ZIP141_STAGES = ['zip141_start', 'zip141_needs', 'zip141_levels'] as const;
export type Zip141Stage = (typeof ZIP141_STAGES)[number];
export const isZip141Stage = (s: unknown): s is Zip141Stage => typeof s === 'string' && (ZIP141_STAGES as readonly string[]).includes(s);

export const ZIP141_SAT = '00000141-0000-4000-8000-000000000001';
/** The players who fill every game before Saturday to 4 (with Alex). Vic, the one to View as, is never put in a game here. */
const FILL = ['Parker', 'Rowan', 'Sage'];
export const ZIP141_TOURNAMENT = 'The Americano Classic';

export interface Zip141Helpers {
  /** Zip 127's "sign-up with Recs" stage (the Skills history and an open Winter Classic); returns its id. */
  levels: () => Promise<{ id?: string }>;
}

export async function zip141Stage(ctx: Ctx, group: GroupRow, stage: Zip141Stage, h: Zip141Helpers) {
  const out: Record<string, unknown> = { ok: true, stage };
  if (stage === 'zip141_needs' || stage === 'zip141_start') Object.assign(out, await needs(ctx, group));
  if (stage === 'zip141_levels' || stage === 'zip141_start') Object.assign(out, await levels(ctx, h));
  return out;
}

/** The next Saturday at 12:00 PM Eastern that is at least 2 hours away (this week's, else next week's: inside the 8 day banner window). */
function saturdayNoon(nowMs: number, tz: string): string {
  const t = dayParts(todayKey(nowMs, tz));
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day + i));
    if (d.getUTCDay() !== 6) continue;
    const ms = zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 12, 0, tz);
    if (ms - nowMs >= 2 * 3_600_000) return new Date(ms).toISOString();
  }
  throw new Error('no Saturday ahead');
}

async function needs(ctx: Ctx, group: GroupRow) {
  const tz = group.timezone;
  if (!(await courtReserveForAll(ctx.db, group.id))) await setCourtReserveForAll(ctx.db, group.id, true, ctx.nowIso);
  const startsAt = saturdayNoon(ctx.nowMs, tz);
  const endsAt = new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString();
  const deadline = new Date(Date.parse(startsAt) - 12 * 3_600_000).toISOString();
  const had = await ctx.db.prepare('SELECT id FROM sessions WHERE id = ?').bind(ZIP141_SAT).first<{ id: string }>();
  if (had) {
    // A fresh start: last tap's seats and marks go, the game back to planned and not booked.
    await ctx.db.batch([
      ctx.db.prepare('DELETE FROM credit_ledger WHERE session_id = ?').bind(ZIP141_SAT),
      ctx.db.prepare('DELETE FROM session_players WHERE session_id = ?').bind(ZIP141_SAT),
      ctx.db.prepare('DELETE FROM task_log WHERE session_id = ?').bind(ZIP141_SAT),
      ctx.db
        .prepare(
          "UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ?, cancellation_deadline_at = ?, status = 'planned', canceled_at = NULL, canceled_by = NULL, cancel_reason = NULL, finalized_at = NULL, final_price_cents = NULL, final_played_count = NULL, booking_status = 'needs_booking', court = NULL, updated_at = ? WHERE id = ?",
        )
        .bind(startsAt, endsAt, startsAt, deadline, ctx.nowIso, ZIP141_SAT),
    ]);
  } else {
    await ctx.db
      .prepare(
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NULL, 0, ?, ?)`,
      )
      .bind(ZIP141_SAT, group.id, startsAt, endsAt, startsAt, deadline, ctx.nowIso, ctx.nowIso)
      .run();
  }
  // Live: Alex is in every upcoming game by himself (auto-in). The same real backfill, then Saturday is his alone.
  await autoInBackfill(ctx, group, true);
  const admin = await import('./admin');
  const on = (sid: string) => ({ ...ctx, params: { id: sid } }) as Ctx;
  const { results: before } = await ctx.db
    .prepare("SELECT id FROM sessions WHERE group_id = ? AND status <> 'canceled' AND starts_at > ? AND starts_at < ? ORDER BY starts_at")
    .bind(group.id, ctx.nowIso, startsAt)
    .all<{ id: string }>();
  const { results: people } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${FILL.map(() => '?').join(', ')})`)
    .bind(group.id, ...FILL)
    .all<{ id: string; display_name: string }>();
  const skipped: string[] = [];
  for (const g of before) {
    for (const p of people) {
      try {
        await admin.editRoster(on(g.id), { playerId: p.id, action: 'confirm' });
      } catch (e) {
        skipped.push(`${p.display_name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Booked, as live's full games were (no "No court booked" card on the organizer's Home).
    try {
      await admin.setCourtStatus(on(g.id), { status: 'booked' });
    } catch (e) {
      skipped.push(`book ${g.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { saturday: ZIP141_SAT, saturdayAt: startsAt, filledBefore: before.length, ...(skipped.length ? { skipped } : {}) };
}

async function levels(ctx: Ctx, h: Zip141Helpers) {
  const made = await h.levels();
  if (!made.id) return { tournament: null };
  // Nobody on the list (Alex will be the first to sign up), Americano, Everyone, the name of Alex's live tournament. The history stays.
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM tournament_signups WHERE tournament_id = ?').bind(made.id),
    ctx.db.prepare('DELETE FROM tournament_level_history WHERE tournament_id = ?').bind(made.id),
    ctx.db.prepare('DELETE FROM tournament_tickets WHERE tournament_id = ?').bind(made.id),
    ctx.db.prepare("UPDATE tournaments SET name = ?, format = 'americano', second_credit_cents = 700, visibility = 'all', updated_at = ? WHERE id = ?").bind(ZIP141_TOURNAMENT, ctx.nowIso, made.id),
  ]);
  return { tournament: made.id, id: made.id };
}
