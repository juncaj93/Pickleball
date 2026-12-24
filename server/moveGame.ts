// Zip 193: the one way a game's time is moved, taken out of server/admin.ts reschedule word for word so the calendar read
// (server/courtReserve.ts "Time fixed") moves a game exactly as "Fix time" and Edit game do: the same hours rule, the same cancel-by, the same
// "everyone in is asked to confirm" and the same refusal when another game holds that time.
import { enforceBookingHours } from './bookingHours';
import type { Ctx } from './context';
import { repriceStatements } from './credit';
import { hasGuestColumns } from './guestSpot';
import { HttpError } from './http';
import { audit, defaultDeadline, flatOf, type GroupRow, type SessionRow, settingsOf } from './repo';

/** Does this start and end change the flat price of the game? */
export const priceChanges = (group: GroupRow, session: SessionRow, startsAt: string, endsAt: string): boolean =>
  flatOf({ ...session, starts_at: startsAt, ends_at: endsAt }, settingsOf(group)) !== flatOf(session, settingsOf(group));

/**
 * Move the game. `restoring`: a time the game already had, so the hours rule is not asked. `source` (the calendar read): the game moves only
 * while it is still as the read found it (same time, not canceled, not finalized); the source goes in the History line. True: it moved.
 */
export async function moveGame(ctx: Ctx, group: GroupRow, session: SessionRow, startsAt: string, endsAt: string, o: { restoring?: boolean; source?: string } = {}): Promise<boolean> {
  // Zip 24 "Booking hours": only a CHANGED start or end is looked at (an existing game outside the hours is never blocked for other edits).
  if (!o.restoring) await enforceBookingHours(ctx, group.id, group.timezone, startsAt, endsAt, group.settings_json);
  const still = o.source ? " AND starts_at = ? AND ends_at = ? AND status <> 'canceled' AND finalized_at IS NULL" : '';
  const stillValues = o.source ? [session.starts_at, session.ends_at] : [];
  const move = ctx.db
    .prepare(
      `UPDATE sessions SET starts_at = ?, ends_at = ?, cancellation_deadline_at = ?, admin_decision = NULL, decision_at = NULL, updated_at = ?
       WHERE id = ?${still}`,
    )
    .bind(startsAt, endsAt, defaultDeadline(startsAt, settingsOf(group)), ctx.nowIso, session.id, ...stillValues);
  // "Short games" on (shared/gameLength.ts): a new length can change the flat price (2 hours $14 <-> 1.5 hours $11). The seats are
  // then repriced in the same batch as the move, the way Reopen does it: a seat paid with credit that is now short owes the rest, an
  // unpaid seat whose credit now covers it is paid, and anything paid above the new price comes back as credit at Finalize.
  // Off (or the same price): nothing is added, exactly as before.
  const newFlat = flatOf({ starts_at: startsAt, ends_at: endsAt }, settingsOf(group));
  const reprice = newFlat !== flatOf(session, settingsOf(group)) ? repriceStatements(ctx.db, session.id, newFlat, ctx.nowIso, await hasGuestColumns(ctx.db)) : [];
  let moved = true;
  try {
    if (startsAt !== session.starts_at) {
      // "Time may shift": everyone in (or on the real waitlist) who had agreed to the old start time, by joining at
      // it, keeps that as the time they agreed to, in the same step as the move. Anyone who already said Still in
      // to some time keeps that answer: a change back to it asks them nothing. Never touches money or a seat.
      const done = await ctx.db.batch([
        ctx.db
          .prepare(
            `UPDATE session_players SET time_confirmed = ? WHERE session_id = ? AND time_confirmed IS NULL AND status IN ('confirmed', 'waitlisted')${o.source ? ` AND EXISTS (SELECT 1 FROM sessions WHERE id = session_players.session_id${still})` : ''}`,
          )
          .bind(session.starts_at, session.id, ...stillValues),
        move,
        ...reprice,
      ]);
      moved = done[1].meta.changes === 1;
    } else if (reprice.length) {
      await ctx.db.batch([move, ...reprice]);
    } else {
      await move.run();
    }
  } catch (err) {
    if (err instanceof Error && /UNIQUE/i.test(err.message)) throw new HttpError(409, 'time_taken', "There’s already a session at that time.");
    throw err;
  }
  if (moved) await audit(ctx.db, group.id, session.id, 'session_rescheduled', { from: session.starts_at, to: startsAt, ...(o.source ? { source: o.source } : {}) }, ctx.nowIso);
  return moved;
}
