import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import { onlyOrganizerIn } from '../shared/autoIn';
import { canceledMoneyOpen, gameHasMoney, MONEY_REWORK_HEADER, moneyReworkAllowed, type OpenMoney } from '../shared/moneyRework';
import { seatCredit, type CreditRow } from '../shared/credit';
import { lateFeeKind } from '../shared/lateFees';
import { guestsPayingOf } from '../shared/guestSpot';
import type { GroupSettings } from '../shared/settings';
import { sharesFor, type RosterRow, type SessionRow } from './repo';

// "Money page rework" (MONEY_REWORK): the organizer's Money page, Hide from list, Edit charge, the cancel sheet default, the tidied
// Feature switches page and History. On for a request when:
//  - the MONEY_REWORK var (wrangler.toml) is not "off" (the kill switch, needs a deploy), and
//  - the organizer switched it on in Settings > Feature switches (for every organizer phone), or this phone opened
//    /admin?moneyrework=on (it then sends the X-Money-Rework: on header: a private test switch for that phone only).
// "On for everyone" is one row in task_log (kind 'mark', task 'money_rework_on', no game): no schema change, the same way the
// other switches are stored.

export const MONEY_REWORK_TASK = 'money_rework_on';
const ALL_TASK = MONEY_REWORK_TASK;

export async function moneyReworkForAll(db: D1Database, groupId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
    .bind(groupId, ALL_TASK)
    .first()
    .catch(() => null);
  return !!row;
}

export async function setMoneyReworkForAll(db: D1Database, groupId: string, on: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, ALL_TASK).run();
  if (on) {
    await db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, ALL_TASK, nowIso).run();
  }
}

/** Does this request use the reworked Money page and its companions? */
export async function moneyReworkFor(ctx: Ctx, groupId: string): Promise<boolean> {
  if (!moneyReworkAllowed(ctx.env.MONEY_REWORK)) return false;
  if ((ctx.req.headers.get(MONEY_REWORK_HEADER) ?? '').toLowerCase() === 'on') return true;
  return moneyReworkForAll(ctx.db, groupId);
}

// ---------- Hide from list ----------
// An admin hides a game (shared/moneyRework.ts says which games, and from which of the organizer's screens). It only hides:
// the game, its seats, payments, credit and the Activity log are untouched. The player screens' mark is separate
// (server/hideGame.ts); Hide from list sets both (server/zip161.ts). One task_log row per hidden game (kind 'mark', task 'admin_hidden_game', that game's id): the same existing table
// the other hide marks use, so no schema change. The row goes away with the game. A backup restore empties task_log, which
// would only make hidden games show again, never lose money.

export const HIDDEN_GAME_TASK = 'admin_hidden_game';

/** The games the organizer hid from their own lists, as ids. */
/** adminHiddenGameIds' one read, word for word (Zip 68: the dashboard sends it in its shared trip). */
export const adminHiddenGamesRead = (groupId: string) => ({ sql: "SELECT session_id FROM task_log WHERE group_id = ? AND task = ? AND kind = 'mark' AND session_id IS NOT NULL", values: [groupId, HIDDEN_GAME_TASK] as unknown[] });

export async function adminHiddenGameIds(db: D1Database, groupId: string): Promise<Set<string>> {
  try {
    const q = adminHiddenGamesRead(groupId);
    const { results } = await db
      .prepare(q.sql)
      .bind(...q.values)
      .all<{ session_id: string }>();
    return new Set(results.map((r) => r.session_id));
  } catch {
    return new Set();
  }
}

export async function setAdminHiddenGame(db: D1Database, groupId: string, sessionId: string, hidden: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE session_id = ? AND task = ? AND kind = 'mark'").bind(sessionId, HIDDEN_GAME_TASK).run();
  if (hidden) {
    await db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, ?, ?, 'mark', ?)").bind(newId(), groupId, sessionId, HIDDEN_GAME_TASK, nowIso).run();
  }
}

/**
 * Does this game have money in it (shared/moneyRework.ts gameHasMoney)? `creditSessionIds` is every game that has a credit entry
 * (read once from the ledger), `charges` is loadCancelCharges. One answer for the hide button, the hide endpoint, the lists and Totals.
 */
export function sessionHasMoney(session: SessionRow, roster: RosterRow[], creditSessionIds: Set<string>, charges: Map<string, number>, soloId: string | null = null): boolean {
  return gameHasMoney({
    canceled: session.status === 'canceled',
    booked: session.booking_status === 'booked',
    // Zip 121b only-me rule (shared/autoIn.ts): the organizer's seat alone is nobody in. `soloId` null (auto-in off): as before.
    confirmed: onlyOrganizerIn(roster, soloId) ? 0 : roster.filter((r) => r.status === 'confirmed').length,
    finalized: !!session.finalized_at,
    chargedCents: session.status === 'canceled' ? (charges.get(session.id) ?? 0) : 0,
    creditEntries: creditSessionIds.has(session.id) ? 1 : 0,
    seats: roster.map((r) => ({ paid: r.payment_status === 'paid', paidCents: r.payment_amount_cents ?? 0, lateFee: !!lateFeeKind(r, session) })),
  });
}

/** Zip 214: what is still open on a canceled game's money (shared/moneyRework.ts canceledMoneyOpen), from its rows. */
export function sessionMoneyOpen(session: SessionRow, roster: RosterRow[], ledger: CreditRow[], organizerId: string | null, settings: GroupSettings): OpenMoney | null {
  const prices = sharesFor(session, roster, settings);
  return canceledMoneyOpen(
    roster.map((r) => {
      const organizer = r.player_id === organizerId;
      const fee = lateFeeKind(r, session, organizer);
      const paid = r.payment_status === 'paid' && !r.refunded_at;
      const seat = organizer ? null : seatCredit(ledger, session.id, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });
      // An I paid for less than a late fee seat costs now (a guest came after it): the others on the seat still owe.
      const short = paid && !!r.self_paid_at && guestsPayingOf(r).length > 0 && (r.payment_amount_cents ?? 0) < (prices.get(r.player_id) ?? 0);
      return {
        organizer,
        paid,
        selfPaid: !!r.self_paid_at,
        lateFee: fee ? (!organizer && paid && !short ? ('paid' as const) : ('owed' as const)) : null,
        heldCents: seat && !paid ? seat.usedCents + seat.cashCents : 0,
      };
    }),
  );
}
