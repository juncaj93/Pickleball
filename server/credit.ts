// The credit pot's database work. Every change is one guarded batch, so two
// taps at the same moment can't spend the same credit twice, and an entry is
// never deleted: undone entries just stop counting (`ended_at`).
//
// Rules live in shared/credit.ts (pure) and in the callers (admin.ts,
// creditActions.ts, finalize.ts); this file only reads and writes.

import { type CreditKind, type CreditReason, type CreditRow, usedBySeat } from '../shared/credit';
import { adjustNoteOf } from '../shared/adjustCredit';
import { extSessionOf } from '../shared/extension';
import { RECENT_DAYS } from '../shared/history';
import { newId } from './crypto';
import type { D1Database, D1PreparedStatement } from './db';
import { revealHolding } from '../shared/reveal';
import { overWonOf } from '../shared/overachiever';
import { HttpError } from './http';
import { audit, flatOf, type GroupRow, groupByIdRead, loadRosters, loadSessions, lookbackIso, lookbackRead, organizerIdOf, type ReadSpec, type RosterRow, rostersRead, type SessionRow, sessionsRead, visibleFrom } from './repo';
import { asFewer } from './speed';
import type { GroupSettings } from '../shared/settings';
import { OPEN_FEE } from './lateFees';
import { hasGuestColumns } from './guestSpot';
import { SEAT_UNITS } from './guestSql';
import { seatUnits } from '../shared/guestSpot';
import { tourOfReason } from '../shared/tournamentTickets';

const HISTORY_MS = RECENT_DAYS * 86_400_000;

/**
 * Visible sessions from about the last month on (further back while something is
 * still open, or back to `olderThanMs` when the organizer tapped "Older"), their
 * rosters, the credit pot, credit spent per seat, and credit that came back per seat.
 */
/** The reads moneyPicture makes before it knows how far back to look (SPEED_FEWER_QUERIES sends them in one trip). */
export const moneyPictureFirstReads = (group: GroupRow, nowMs: number) => [
  { kind: 'first' as const, ...lookbackRead(group.id, nowMs, HISTORY_MS) },
  { kind: 'all' as const, ...ledgerRead(group.id) },
  { kind: 'all' as const, ...pendingRequestsRead(group.id) },
];

export async function moneyPicture(db: D1Database, group: GroupRow, nowMs: number, olderThanMs?: number) {
  const fewer = asFewer(db);
  await fewer?.prefetch(moneyPictureFirstReads(group, nowMs));
  const open = await lookbackIso(db, group.id, nowMs, HISTORY_MS);
  const asked = olderThanMs === undefined ? open : new Date(olderThanMs).toISOString();
  const since = asked < open ? asked : open;
  const from = visibleFrom(group);
  // Zip 181: the organizer Home already sent for every game and seat (Players "Spent"), and these are the later part of the same rows: taken from
  // there, so the same games are not read a second time. Everyone else: the two reads, which depend on how far back to look, in one trip.
  const laterSessions = sessionsRead(group.id, since, from);
  const laterRosters = rostersRead(group.id, since, from);
  const haveSessions = !!fewer?.narrow<SessionRow>(sessionsRead(group.id, '0000'), laterSessions, (s) => s.ends_at > since && (s.starts_at >= from || Number(s.shown_early) === 1));
  if (!haveSessions) await fewer?.prefetch([{ kind: 'all', ...laterSessions }, { kind: 'all', ...laterRosters }]);
  const sessions = await loadSessions(db, group.id, since, from);
  if (haveSessions) {
    const shown = new Set(sessions.map((s) => s.id));
    fewer!.narrow<RosterRow>(rostersRead(group.id, '0000'), laterRosters, (r) => shown.has(r.session_id));
  }
  const rosters = await loadRosters(db, group.id, since, from);
  const ledger = await loadLedger(db, group.id);
  const spent = usedBySeat(ledger);
  const reserved = await loadReserved(db, group.id);
  return { sessions, rosters, ledger, spent, reserved, since };
}

interface RawRow {
  id: string;
  player_id: string;
  kind: CreditKind;
  amount_cents: number;
  five_cents: number;
  session_id: string | null;
  created_at: string;
  ended_at: string | null;
  ended_reason: string | null;
  reason: string | null;
  played_count: number | null;
}

export type LedgerRow = CreditRow & { endedReason: string | null };

export const ledgerRead = (groupId: string): ReadSpec => ({ sql: 'SELECT * FROM credit_ledger WHERE group_id = ? ORDER BY created_at, rowid', values: [groupId] });

export async function loadLedger(db: D1Database, groupId: string): Promise<LedgerRow[]> {
  const r = ledgerRead(groupId);
  const { results } = await db
    .prepare(r.sql)
    .bind(...r.values)
    .all<RawRow>();
  return results.map((r) => loadedRow(r));
}

function loadedRow(r: RawRow): LedgerRow {
  const tour = tourOfReason(r.reason);
  return {
    id: r.id,
    playerId: r.player_id,
    kind: r.kind,
    cents: r.amount_cents,
    fiveCents: r.five_cents,
    sessionId: r.session_id,
    createdAt: r.created_at,
    endedAt: r.ended_at,
    endedReason: r.ended_reason,
    // An adjustment keeps its why in the same column ("adjusted:<why>"); everywhere else it is plain reason 'adjusted' plus a note.
    // Zip 56: a tournament ticket's ("tour:<id>" or "tour:<id>:<why>") is reason 'tournament' plus tourId and tourWhy.
    reason: adjustNoteOf(r.reason) !== null ? 'adjusted' : extSessionOf(r.reason) !== null ? 'extension' : tour ? 'tournament' : ((r.reason as CreditReason | null) ?? null),
    ...(tour ? { tourId: tour.tournamentId, tourWhy: tour.why } : {}),
    playedCount: r.played_count,
    ...(adjustNoteOf(r.reason) !== null ? { note: adjustNoteOf(r.reason) as string } : {}),
    // Zip 31: extra court time; the game is only named here, never as session_id (no seat counts it).
    ...(extSessionOf(r.reason) !== null ? { extSessionId: extSessionOf(r.reason) as string } : {}),
  };
}

/**
 * Zip 56: the names (and whether canceled) of the tournaments some ledger rows paid tickets for, for the credit history's words. ONE small read,
 * and only when such rows exist (every other answer reads nothing new).
 */
export async function tourNamesOf(
  db: D1Database,
  rows: readonly Pick<CreditRow, 'tourId'>[],
  /** `groupId` (Zip 62, only while the switch is on): read the group's tournaments with tourNamesRead, the read the screen already sent in its shared trip. */
  opts: { everyoneOnly?: boolean; groupId?: string; nowMs?: number } = {},
): Promise<Map<string, { name: string; canceled: boolean; revealing?: boolean }>> {
  const ids = [...new Set(rows.map((r) => r.tourId).filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map();
  const byGroup = opts.groupId ? tourNamesRead(opts.groupId) : null;
  const { results } = await (byGroup
    ? db.prepare(byGroup.sql).bind(...byGroup.values)
    : db.prepare(`SELECT id, name, status, visibility, format, ended_at, award_pick FROM tournaments WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids)
  )
    .all<TourNameRow>()
    .catch(() => ({ results: [] as TourNameRow[] }));
  const wanted = new Set(ids);
  // `everyoneOnly` (a player's own answer): an Only me tournament is never named (review: no tournament data to a player who may not see it).
  return new Map(
    results
      .filter((t) => wanted.has(t.id) && (!opts.everyoneOnly || t.visibility === 'all'))
      // Zip 77: an Americano night whose reveal is still playing (its award credit waits on the player's screen; shared/reveal.ts). Zip 130
      // round 3: a night with an Overachiever plays its secondary reveal too, so its award credit waits until that is over.
      .map((t) => [
        t.id,
        {
          name: t.name,
          canceled: t.status === 'canceled',
          ...(t.status === 'ended' && t.format === 'americano' && revealHolding(t.ended_at, opts.nowMs ?? Date.now(), !!overWonOf(t.award_pick)?.winners.some((w) => w.cents > 0)) ? { revealing: true } : {}),
        },
      ]),
  );
}

/** Zip 62: every tournament of the group (a handful of rows): tourNamesOf's read when the screen can send it early (SPEED_FEWER_QUERIES prefetch). */
export const tourNamesRead = (groupId: string): ReadSpec => ({ sql: 'SELECT id, name, status, visibility, format, ended_at, award_pick FROM tournaments WHERE group_id = ? ORDER BY created_at, id', values: [groupId] });

type TourNameRow = { id: string; name: string; status: string; visibility: string; format?: string; ended_at?: string | null; award_pick?: string | null };

/**
 * Zip 56: a ticket row's extra words for a CreditEntryView (nothing on any other row, so every other entry is exactly as before). The name only
 * when `names` has it (the player's own answer looks names up only while the switch is on for that phone); "canceled" only on credit a Cancel
 * gave back (review: never on a row of someone who had left the list before).
 */
export function tourFields(e: Pick<CreditRow, 'tourId' | 'tourWhy' | 'kind' | 'endedReason'>, names: Map<string, { name: string; canceled: boolean }>) {
  if (!e.tourId) return {};
  const t = names.get(e.tourId);
  const byCancel = !!t?.canceled && e.kind === 'used' && e.endedReason === 'canceled';
  return { ...(t ? { tournamentName: t.name } : {}), tourWhy: e.tourWhy ?? null, ...(byCancel ? { tourCanceled: true as const } : {}) };
}

export interface RefundRequestRow {
  id: string;
  group_id: string;
  player_id: string;
  amount_cents: number;
  status: 'pending' | 'refunded' | 'canceled' | 'declined';
  created_at: string;
  resolved_at: string | null;
  ledger_id: string | null;
}

/** Pending refund requests, oldest first. */
export const pendingRequestsRead = (groupId: string): ReadSpec => ({ sql: "SELECT * FROM refund_requests WHERE group_id = ? AND status = 'pending' ORDER BY created_at, rowid", values: [groupId] });

export async function loadPendingRequests(db: D1Database, groupId: string): Promise<RefundRequestRow[]> {
  const r = pendingRequestsRead(groupId);
  const { results } = await db
    .prepare(r.sql)
    .bind(...r.values)
    .all<RefundRequestRow>();
  return results;
}

/** Credit reserved by a pending refund request, per player. */
export async function loadReserved(db: D1Database, groupId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await loadPendingRequests(db, groupId)) out.set(r.player_id, (out.get(r.player_id) ?? 0) + r.amount_cents);
  return out;
}

/** Whether the player has a refund request waiting on the organizer. */
export async function hasPendingRequest(db: D1Database, playerId: string): Promise<boolean> {
  return !!(await db.prepare("SELECT 1 FROM refund_requests WHERE player_id = ? AND status = 'pending' LIMIT 1").bind(playerId).first());
}

/** SQL for a player's pot right now (`player` is a bound parameter like "?3"). */
export const POT = (player: string) =>
  `(SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0)
    FROM credit_ledger WHERE player_id = ${player} AND ended_at IS NULL)`;
/** SQL for what a pending refund request holds back. */
export const RESERVED = (player: string) => `(SELECT COALESCE(SUM(amount_cents), 0) FROM refund_requests WHERE player_id = ${player} AND status = 'pending')`;
/** SQL for what a player can spend or ask back right now: the pot minus a pending request. */
export const USABLE = (player: string) => `(${POT(player)} - ${RESERVED(player)})`;

/** A time or id this server made, put straight into SQL text; refused if it could break out of quotes. */
function sqlText(value: string): string {
  if (!/^[0-9A-Za-z:.\-]*$/.test(value)) throw new Error('unsafe sql text');
  return `'${value}'`;
}

// ---------- Money coming back from a seat ----------
//
// Every amount below is worked out INSIDE the database, from the rows as they
// are at that moment, and every statement only does something while there is
// still something to do. So the statements can run in the same batch as the
// change that causes them (a drop, a cancel, an unmark), a retry or a second
// tap finds nothing left and changes nothing, and a request that dies halfway
// can't leave money half-moved (a batch is all or nothing).

/** SQL for the live credit (from the pot) used on the seat of row `sp` of session_players. */
export const SEAT_USED = (sp: string) =>
  `(SELECT COALESCE(SUM(l.amount_cents), 0) FROM credit_ledger l
    WHERE l.kind = 'used' AND l.session_id = ${sp}.session_id AND l.player_id = ${sp}.player_id AND l.ended_at IS NULL AND COALESCE(l.reason, '') <> 'cash')`;
/** SQL for the live cash held against that seat (a 'cash' pair: paid earlier, before its price went up). */
export const SEAT_CASH = (sp: string) =>
  `(SELECT COALESCE(SUM(l.amount_cents), 0) FROM credit_ledger l
    WHERE l.kind = 'used' AND l.session_id = ${sp}.session_id AND l.player_id = ${sp}.player_id AND l.ended_at IS NULL AND l.reason = 'cash')`;
/** SQL for the cash in the seat's payment beyond the credit and held cash on it (0 when not paid, or settled). */
const SEAT_LEFTOVER = (sp: string) =>
  `MAX(0, (CASE WHEN ${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL THEN COALESCE(${sp}.payment_amount_cents, 0) ELSE 0 END) - ${SEAT_USED(sp)} - ${SEAT_CASH(sp)})`;
/**
 * SQL: the seat carries an "I paid" the organizer never confirmed. Only confirmed payments turn into credit
 * (Alex, Oct 31), so such a seat is a claim: on a drop or cancel nothing on it moves (not its cash, not the
 * credit on it) until the organizer answers (admin.ts answerClaim). A rejoin finds it exactly as it was.
 */
const SEAT_CLAIMED = (sp: string) => `(${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL AND ${sp}.self_paid_at IS NOT NULL)`;
/** A new random id made by SQLite itself (same shape as newId()), for rows inserted from a SELECT over several seats. */
const SQL_ID = `lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-'
  || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))`;

/**
 * Everything a seat holds goes back to the player as credit: they dropped out
 * (`reason` 'dropped') or the game was canceled ('canceled'). Credit used on
 * it goes back to their pot, and the cash they paid toward it (and cash held
 * against it) becomes one new credit entry with that reason. The organizer's
 * own court payment never becomes credit.
 *
 * `when(alias)` is the SQL condition a seat must meet, written over the
 * session_players alias given ("the seat is withdrawn", "the game is
 * canceled"), so these statements can go in the same batch as the change.
 * `playerId` limits it to one seat; without it, every seat in the game.
 */
export function seatMoneyBackStatements(
  db: D1Database,
  args: {
    groupId: string;
    sessionId: string;
    playerId: string | null;
    organizerId: string | null;
    reason: 'dropped' | 'canceled';
    nowIso: string;
    when: (sp: string) => string;
    /** The id for the new credit entry when it is one seat (so the caller can read back exactly what this batch added). */
    entryId?: string;
  },
): D1PreparedStatement[] {
  const { groupId, sessionId, playerId, organizerId, reason, nowIso, entryId } = args;
  // A claimed seat (unconfirmed I paid) is left as it is until the organizer answers. An open late fee
  // (shared/lateFees.ts) is money that stays on the game until it is cleared (a clear first marks the seat, so it is
  // no longer open): a retry, a second cancel tap or an Unmark never hands it back by accident.
  const when = (sp: string) => `(${args.when(sp)}) AND NOT ${SEAT_CLAIMED(sp)} AND NOT ${OPEN_FEE(sp)}`;
  // ?1 now, ?2 reason, ?3 session, ?4 organizer ('' for none), ?5 player (NULL for every seat), ?6 group, ?7 entry id.
  const seat = (sp: string) => `${sp}.session_id = ?3 AND (?5 IS NULL OR ${sp}.player_id = ?5)`;
  // Never the organizer, and never a court-payment row (status 'declined' and paid: only the organizer has those).
  const notOrganizer = (sp: string) => `${sp}.player_id <> ?4 AND NOT (${sp}.status = 'declined' AND ${sp}.self_paid_at IS NULL)`;
  const values = [nowIso, reason, sessionId, organizerId ?? '', playerId, groupId, entryId ?? null];
  // Each statement gets values up to the highest ?N it uses (SQLite refuses extra ones).
  const bind = (sql: string) => db.prepare(sql).bind(...values.slice(0, Math.max(...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))));
  return [
    // 1. The cash part comes back as one credit entry (read before anything below changes the seat).
    bind(
      `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT COALESCE(?7, ${SQL_ID}), ?6, sp.player_id, 'kept', ${SEAT_CASH('sp')} + ${SEAT_LEFTOVER('sp')}, sp.session_id, ?1, ?2
         FROM session_players sp
         WHERE ${seat('sp')} AND ${notOrganizer('sp')} AND ${when('sp')} AND ${SEAT_CASH('sp')} + ${SEAT_LEFTOVER('sp')} > 0`,
    ),
    // 2. The seat's payment: the cash that became credit stays recorded as what they paid, settled (it is
    //    credit now, so a rejoin owes again); a payment that was all credit is simply gone.
    bind(
      `UPDATE session_players SET
           payment_status = CASE WHEN ${SEAT_LEFTOVER('session_players')} > 0 THEN 'paid' WHEN status = 'confirmed' THEN 'unpaid' ELSE 'not_applicable' END,
           paid_at = CASE WHEN ${SEAT_LEFTOVER('session_players')} > 0 THEN paid_at ELSE NULL END,
           self_paid_at = CASE WHEN ${SEAT_LEFTOVER('session_players')} > 0 THEN self_paid_at ELSE NULL END,
           refunded_at = CASE WHEN ${SEAT_LEFTOVER('session_players')} > 0 THEN ?1 ELSE refunded_at END,
           payment_amount_cents = CASE WHEN ${SEAT_LEFTOVER('session_players')} > 0 THEN ${SEAT_LEFTOVER('session_players')} ELSE NULL END,
           payment_updated_at = ?1, updated_at = ?1
         WHERE ${seat('session_players')} AND ${notOrganizer('session_players')} AND ${when('session_players')}
           AND payment_status = 'paid' AND refunded_at IS NULL`,
    ),
    // 3. Credit used on it goes back to the pot, and held cash pairs end (their cash is in the entry above).
    bind(
      `UPDATE credit_ledger SET ended_at = ?1, ended_reason = ?2
         WHERE session_id = ?3 AND (?5 IS NULL OR player_id = ?5) AND ended_at IS NULL
           AND (kind = 'used' OR (kind = 'kept' AND reason = 'cash'))
           AND EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = credit_ledger.session_id AND sp.player_id = credit_ledger.player_id AND ${when('sp')})`,
    ),
  ];
}

/**
 * What came back to a player from a seat at `nowIso` with `reason`: credit
 * that went back to the pot, and cash that became a credit entry.
 */
export async function moneyBackAt(db: D1Database, sessionId: string, playerId: string | null, reason: string, nowIso: string): Promise<{ playerId: string; creditCents: number; cashCents: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT player_id,
         COALESCE(SUM(CASE WHEN kind = 'used' AND COALESCE(reason, '') <> 'cash' AND ended_at = ?3 AND ended_reason = ?4 THEN amount_cents END), 0) AS credit,
         COALESCE(SUM(CASE WHEN kind = 'kept' AND reason = ?4 AND created_at = ?3 THEN amount_cents END), 0) AS cash
       FROM credit_ledger WHERE session_id = ?1 AND (?2 IS NULL OR player_id = ?2) GROUP BY player_id`,
    )
    .bind(sessionId, playerId, nowIso, reason)
    .all<{ player_id: string; credit: number; cash: number }>();
  return results.filter((r) => r.credit > 0 || r.cash > 0).map((r) => ({ playerId: r.player_id, creditCents: r.credit, cashCents: r.cash }));
}

/**
 * Credit used on a game goes back to the player's pot without the seat
 * leaving: the organizer unmarked the payment ('unmarked') or the player took
 * back "Use credit" ('undone'). The payment shrinks by the credit part; when
 * nothing else was paid, the seat is simply unpaid again.
 *
 * Cash held against the seat (a 'cash' pair) is not credit: when the
 * organizer unmarks the payment it is simply gone (the payment never
 * happened); with `creditOnly` (the player's undo, or credit taken off a seat
 * that still owes) it stays.
 *
 * Statements only, worked out inside the database, so the caller can put
 * them in one batch with its own change. The credit only moves once the seat
 * is no longer paid (the first statement, or the caller's own, did that).
 */
export function returnSeatCreditStatements(
  db: D1Database,
  sessionId: string,
  playerId: string,
  nowIso: string,
  reason: 'unmarked' | 'undone',
  /** `notFinalized`: only while the game is not finalized (checked in the same statements, so a Finalize at the same moment wins cleanly). */
  /** `finalizedAsRead`: only while the game's finalize is the one read (null: not finalized). */
  opts: { creditOnly?: boolean; notFinalized?: boolean; finalizedAsRead?: string | null } = {},
): D1PreparedStatement[] {
  const withCash = reason === 'unmarked' && !opts.creditOnly;
  const asRead = opts.finalizedAsRead !== undefined ? ` AND COALESCE((SELECT finalized_at FROM sessions WHERE id = ?3), '') = ${sqlText(opts.finalizedAsRead ?? '')}` : '';
  const open = (opts.notFinalized ? ' AND (SELECT finalized_at FROM sessions WHERE id = ?3) IS NULL' : '') + asRead;
  const taken = withCash ? `(${SEAT_USED('session_players')} + ${SEAT_CASH('session_players')})` : SEAT_USED('session_players');
  const gone = `COALESCE(payment_amount_cents, 0) - ${taken} <= 0`;
  return [
    // Only a paid seat carries the credit inside its payment; an unpaid one just owes more again.
    db
      .prepare(
        `UPDATE session_players SET
           payment_status = CASE WHEN ${gone} THEN (CASE WHEN status = 'confirmed' THEN 'unpaid' ELSE 'not_applicable' END) ELSE payment_status END,
           paid_at = CASE WHEN ${gone} THEN NULL ELSE paid_at END,
           self_paid_at = CASE WHEN ${gone} THEN NULL ELSE self_paid_at END,
           payment_amount_cents = CASE WHEN ${gone} THEN NULL ELSE payment_amount_cents - ${taken} END,
           payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'paid' AND refunded_at IS NULL AND ${taken} > 0${open}`,
      )
      .bind(nowIso, reason, sessionId, playerId),
    db
      .prepare(
        `UPDATE credit_ledger SET ended_at = ?1, ended_reason = ?2
         WHERE session_id = ?3 AND player_id = ?4 AND ended_at IS NULL
           AND ${withCash ? "(kind = 'used' OR (kind = 'kept' AND reason = 'cash'))" : "kind = 'used' AND COALESCE(reason, '') <> 'cash'"}
           AND NOT EXISTS (SELECT 1 FROM session_players WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'paid')${open}`,
      )
      .bind(nowIso, reason, sessionId, playerId),
  ];
}

/** The credit (not held cash) that went back to the pot from a seat at `nowIso` with `reason`. */
export async function creditReturnedAt(db: D1Database, sessionId: string, playerId: string, reason: string, nowIso: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger
       WHERE kind = 'used' AND COALESCE(reason, '') <> 'cash' AND session_id = ? AND player_id = ? AND ended_at = ? AND ended_reason = ?`,
    )
    .bind(sessionId, playerId, nowIso, reason)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/** Runs `returnSeatCreditStatements` on its own and returns the cents that went back. */
export async function returnSeatCredit(
  db: D1Database,
  sessionId: string,
  playerId: string,
  nowIso: string,
  reason: 'unmarked' | 'undone',
  opts: { creditOnly?: boolean; notFinalized?: boolean; finalizedAsRead?: string | null } = {},
): Promise<number> {
  const before = await creditReturnedAt(db, sessionId, playerId, reason, nowIso);
  await db.batch(returnSeatCreditStatements(db, sessionId, playerId, nowIso, reason, opts));
  return (await creditReturnedAt(db, sessionId, playerId, reason, nowIso)) - before;
}

/**
 * The price of a seat can change when the game is finalized (or reopened). A
 * seat paid with credit that is now short is put back to unpaid, keeping the
 * credit already used on it, so the player sees exactly what is left to pay.
 * An unpaid seat whose used credit now covers the price is paid.
 *
 * Statements only, worked out inside the database from the game as it is
 * when they run (the flat price `flatCents` until finalized, then the final
 * price for those who played), so they can share a batch with the change.
 */
export function repriceStatements(db: D1Database, sessionId: string, flatCents: number, nowIso: string, guests = false): D1PreparedStatement[] {
  // Zip 42 "Guest spot" (`guests`: migration 0021 ran): a seat with its guest in is priced for two. Without it: main's words exactly.
  // Round 3: a host still in who owes a guest's spot removed late ('late' on a confirmed seat) pays for two as well.
  const units = (sp: string) =>
    guests
      ? ` * ${SEAT_UNITS(sp)}`
      : '';
  const price = `((SELECT CASE WHEN s.status = 'canceled' THEN NULL WHEN s.finalized_at IS NULL THEN ?3 WHEN session_players.played = 1 THEN s.final_price_cents ELSE NULL END
                  FROM sessions s WHERE s.id = session_players.session_id)${units('session_players')})`;
  const used = `(${SEAT_USED('session_players')} + ${SEAT_CASH('session_players')})`;
  // A paid seat that is now short goes back to unpaid; the cash in its payment (beyond the credit on it) is held
  // against it as a 'cash' pair first, the same way Finalize does, so it still counts and the seat owes only the rest.
  const short = (sp: string) =>
    `${sp}.session_id = ?2 AND ${sp}.status = 'confirmed' AND ${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL AND ${sp}.self_paid_at IS NULL
     AND (${SEAT_USED(sp)} + ${SEAT_CASH(sp)}) > 0
     AND (SELECT CASE WHEN s.status = 'canceled' THEN NULL WHEN s.finalized_at IS NULL THEN ?3 WHEN ${sp}.played = 1 THEN s.final_price_cents ELSE NULL END FROM sessions s WHERE s.id = ${sp}.session_id)${units(sp)} > COALESCE(${sp}.payment_amount_cents, 0)`;
  const cash = (sp: string) => `(COALESCE(${sp}.payment_amount_cents, 0) - ${SEAT_USED(sp)} - ${SEAT_CASH(sp)})`;
  const hold = (kind: 'kept' | 'used') =>
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT ${SQL_ID}, s.group_id, sp.player_id, '${kind}', ${cash('sp')}, sp.session_id, ?1, 'cash'
         FROM session_players sp JOIN sessions s ON s.id = sp.session_id
         WHERE ${short('sp')} AND ${cash('sp')} > 0`,
      )
      .bind(nowIso, sessionId, flatCents);
  return [
    hold('kept'),
    hold('used'),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'unpaid', paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?2 AND status = 'confirmed' AND payment_status = 'paid' AND self_paid_at IS NULL AND ${used} > 0
           AND ${price} IS NOT NULL AND COALESCE(payment_amount_cents, 0) < ${price}`,
      )
      .bind(nowIso, sessionId, flatCents),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = ${used}, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?2 AND status = 'confirmed' AND payment_status = 'unpaid' AND ${used} > 0
           AND ${price} IS NOT NULL AND ${used} >= ${price}`,
      )
      .bind(nowIso, sessionId, flatCents),
  ];
}

/**
 * Zip 27 (A-02): seats that now owe a fee (a late cancel with the fee kept, a late drop that left the game short) but hold a payment
 * made at a LOWER price than that fee (the game was made longer, or a switch raised its price, after they paid). Without this the seat
 * keeps reading "paid" and the difference is never asked for. Exactly what Finalize does for a played seat paid below the final price:
 * the cash in the payment (beyond credit on the seat) is held against the seat as a 'cash' pair (+kept, -used: the pot does not change),
 * and the seat goes back to unpaid, so it owes only the rest. Nothing is ever taken away, and a later Clear, sub, cancel or drop gives
 * the whole amount back the usual way.
 * `seatWhere(sp)` (SQL over the session_players alias) says which seats; ?1 is the time, ?2 the game, ?3 the fee, ?4 the one player (or ''
 * for every seat), ?5 the organizer (never touched: their seat's payment is the court payment). An unconfirmed I paid is never touched.
 * Statements only, for the caller's batch, after the change that makes the fee (they read the seats as that change left them).
 */
export function holdShortCashStatements(
  db: D1Database,
  args: { sessionId: string; feeCents: number; nowIso: string; playerId?: string | null; organizerId: string | null; seatWhere: (sp: string) => string },
): D1PreparedStatement[] {
  const { sessionId, feeCents, nowIso, playerId, organizerId, seatWhere } = args;
  const cond = (sp: string) =>
    `${sp}.session_id = ?2 AND (?4 = '' OR ${sp}.player_id = ?4) AND ${sp}.player_id <> ?5
     AND ${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL AND ${sp}.self_paid_at IS NULL AND COALESCE(${sp}.payment_amount_cents, 0) < ?3
     AND (${seatWhere(sp)})`;
  const cash = (sp: string) => `(COALESCE(${sp}.payment_amount_cents, 0) - ${SEAT_USED(sp)} - ${SEAT_CASH(sp)})`;
  const binds = [nowIso, sessionId, feeCents, playerId ?? '', organizerId ?? ''];
  const hold = (kind: 'kept' | 'used') =>
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT ${SQL_ID}, s.group_id, sp.player_id, '${kind}', ${cash('sp')}, sp.session_id, ?1, 'cash'
         FROM session_players sp JOIN sessions s ON s.id = sp.session_id
         WHERE ${cond('sp')} AND ${cash('sp')} > 0`,
      )
      .bind(...binds);
  return [
    hold('kept'),
    hold('used'),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'unpaid', paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE ${cond('session_players')}`,
      )
      .bind(...binds),
  ];
}

/** One seat's money as read for the late-cancel split (shared/lateFees.ts feeSplitPrice). */
export interface SplitSeat {
  playerId: string;
  /** Paid and not settled (a confirmed payment; an unconfirmed I paid waits for Mark paid). */
  paid: boolean;
  /** The payment on the seat (cash plus credit) when paid. */
  paymentCents: number;
  /** The live credit entries used on the seat (not the 'cash' pairs). */
  used: { id: string; cents: number }[];
  /** Live held cash on the seat (a 'cash' pair): Finalize and its Reopen make these, and so does a Reopen of a split game. */
  heldCashCents: number;
}

/**
 * The late-cancel split (LATE_FEE_SPLIT) on one seat: the seat keeps exactly `priceCents` and the rest comes back to the
 * player as credit, in the caller's batch, only while `guard` holds (the cancel this batch made, or the confirm it made).
 * Afterwards the seat is an ordinary seat paid (or owing) at the split price, so every later path (Clear, Unmark, Use credit,
 * I paid, a Reopen) works on it the way it works on any seat:
 * - the cash part of the payment comes back first, as one 'kept' entry (reason 'canceled': "$5 back from Nov 3 (canceled)"),
 *   and the payment is recorded as the split price;
 * - if the credit on the seat alone is more than the split price, those credit entries go back to the pot (ended as
 *   'canceled', the way a cancel returns them) and one new entry of exactly what still sits on the seat is used instead
 *   (a ledger entry is never edited, only ended);
 * - an unpaid seat whose credit now covers the split price is paid with it.
 * Nothing moves when the seat holds the split price or less (they owe the rest). Returns the statements and what came back.
 * Zip 39 ("Made cheaper after paying", server/cheaperFix.ts) uses the same moves to keep exactly the fee on a seat paid above it: a late cancel
 * with the fee kept (no split), and a late drop (`seatStatus` 'withdrawn', `reason` 'dropped': the seat has already left when these run).
 * Left out, both are exactly the split's ('confirmed', 'canceled').
 */
export function splitSeatStatements(
  db: D1Database,
  args: { groupId: string; sessionId: string; seat: SplitSeat; priceCents: number; nowIso: string; guard: string; seatStatus?: 'confirmed' | 'withdrawn'; reason?: 'canceled' | 'dropped'; /** Zip 179: a cash part that comes back carries this reason instead (the ended rows keep `reason`). */ keptReason?: CreditReason; playedCount?: number | null },
): { statements: D1PreparedStatement[]; cashBackCents: number; creditBackCents: number } {
  const { groupId, sessionId, seat, priceCents, nowIso, guard } = args;
  const status = args.seatStatus ?? 'confirmed';
  const why = args.reason ?? 'canceled';
  const usedCents = seat.used.reduce((s, u) => s + u.cents, 0);
  const holds = seat.paid ? seat.paymentCents : usedCents + seat.heldCashCents;
  const excess = holds - priceCents;
  const sameSeat = seat.paid
    ? `payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at IS NULL AND COALESCE(payment_amount_cents, 0) = ${Math.trunc(seat.paymentCents)}`
    : `payment_status = 'unpaid'`;
  const pay = (cents: number) =>
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', payment_amount_cents = ?1, paid_at = COALESCE(paid_at, ?2), self_paid_at = NULL, payment_updated_at = ?2, updated_at = ?2
         WHERE session_id = ?3 AND player_id = ?4 AND status = '${status}' AND ${sameSeat} AND ${guard}`,
      )
      .bind(cents, nowIso, sessionId, seat.playerId);
  if (excess <= 0) {
    // Holds the split price or less: they owe the rest. An unpaid seat whose credit is exactly the price is paid with it.
    return { statements: !seat.paid && holds > 0 && holds === priceCents ? [pay(holds)] : [], cashBackCents: 0, creditBackCents: 0 };
  }
  // Cash comes back first: the payment's own cash, then cash held against the seat (a 'cash' pair: a Reopen of a split
  // game, or of a Finalize, makes these), then credit used on it.
  const leftover = seat.paid ? Math.max(0, seat.paymentCents - usedCents - seat.heldCashCents) : 0;
  const fromLeftover = Math.min(leftover, excess);
  const fromHeld = Math.min(seat.heldCashCents, excess - fromLeftover);
  const fromCash = fromLeftover + fromHeld;
  const fromCredit = Math.min(usedCents, excess - fromCash);
  const statements: D1PreparedStatement[] = [];
  if (fromCash > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason, played_count)
           SELECT ?1, ?2, ?3, 'kept', ?4, ?5, ?6, '${args.keptReason ?? why}', ?7
           WHERE EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND status = '${status}' AND ${sameSeat}) AND ${guard}`,
        )
        .bind(newId(), groupId, seat.playerId, fromCash, sessionId, nowIso, args.playedCount ?? null),
    );
  }
  if (fromHeld > 0) {
    // The held cash pair(s) end (pot unchanged: a pair nets to nothing) and a smaller pair holds what stays on the seat.
    statements.push(
      db
        .prepare(
          `UPDATE credit_ledger SET ended_at = ?1, ended_reason = '${why}'
           WHERE session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'cash'
             AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ?2 AND player_id = ?3 AND status = '${status}' AND ${sameSeat}) AND ${guard}`,
        )
        .bind(nowIso, sessionId, seat.playerId),
    );
    const keep = seat.heldCashCents - fromHeld;
    if (keep > 0) {
      for (const kind of ['kept', 'used'] as const) {
        statements.push(
          db
            .prepare(
              `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
               SELECT ?1, ?2, ?3, '${kind}', ?4, ?5, ?6, 'cash'
               WHERE EXISTS (SELECT 1 FROM credit_ledger WHERE session_id = ?5 AND player_id = ?3 AND reason = 'cash' AND ended_at = ?6 AND ended_reason = '${why}') AND ${guard}
                 AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE session_id = ?5 AND player_id = ?3 AND reason = 'cash' AND kind = '${kind}' AND ended_at IS NULL)`,
            )
            .bind(newId(), groupId, seat.playerId, keep, sessionId, nowIso),
        );
      }
    }
  }
  if (fromCredit > 0 && seat.used.length) {
    const ids = seat.used.map((u) => sqlText(u.id)).join(', ');
    const first = sqlText(seat.used[0].id);
    statements.push(
      db
        .prepare(
          `UPDATE credit_ledger SET ended_at = ?1, ended_reason = '${why}'
           WHERE id IN (${ids}) AND ended_at IS NULL AND kind = 'used'
             AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ?2 AND player_id = ?3 AND status = '${status}' AND ${sameSeat}) AND ${guard}`,
        )
        .bind(nowIso, sessionId, seat.playerId),
    );
    const stays = usedCents - fromCredit;
    if (stays > 0) {
      statements.push(
        db
          .prepare(
            // Zip 208: what stays of credit that went on by itself is still that ('placed'), so a Reopen can take it back.
            `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
             SELECT ?1, ?2, ?3, 'used', ?4, ?5, ?6, CASE WHEN NOT EXISTS (SELECT 1 FROM credit_ledger WHERE id IN (${ids}) AND COALESCE(reason, '') <> 'placed') THEN 'placed' END
             WHERE EXISTS (SELECT 1 FROM credit_ledger WHERE id = ${first} AND ended_at = ?6 AND ended_reason = '${why}') AND ${guard}
               AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE session_id = ?5 AND player_id = ?3 AND kind = 'used' AND COALESCE(reason, '') <> 'cash' AND ended_at IS NULL)`,
          )
          .bind(newId(), groupId, seat.playerId, stays, sessionId, nowIso),
      );
    }
  }
  statements.push(pay(holds - fromCash - fromCredit));
  return { statements, cashBackCents: fromCash, creditBackCents: fromCredit };
}

/**
 * Reopening a game that was canceled with the fee split: it is a normal game at the flat price again. A seat left paid at
 * the split price is short: its cash part is held against it as a 'cash' pair (the way a Reopen after Finalize holds it),
 * the seat is unpaid again and owes only the difference (which they got back as credit and can Use). The credit on the seat
 * stays on it. Only while `guard` holds (this batch reopened the game). Unconfirmed I paid seats are left as they are.
 */
export function unsplitStatements(db: D1Database, sessionId: string, flatCents: number, nowIso: string, guard: string): D1PreparedStatement[] {
  const short = (sp: string) =>
    `${sp}.session_id = ?2 AND ${sp}.status = 'confirmed' AND ${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL AND ${sp}.self_paid_at IS NULL
     AND COALESCE(${sp}.payment_amount_cents, 0) < ?3`;
  const cash = (sp: string) => `(COALESCE(${sp}.payment_amount_cents, 0) - ${SEAT_USED(sp)} - ${SEAT_CASH(sp)})`;
  const hold = (kind: 'kept' | 'used') =>
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT ${SQL_ID}, s.group_id, sp.player_id, '${kind}', ${cash('sp')}, sp.session_id, ?1, 'cash'
         FROM session_players sp JOIN sessions s ON s.id = sp.session_id
         WHERE ${short('sp')} AND ${cash('sp')} > 0 AND ${guard}`,
      )
      .bind(nowIso, sessionId, flatCents);
  return [
    hold('kept'),
    hold('used'),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'unpaid', paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE ${short('session_players')} AND ${guard}`,
      )
      .bind(nowIso, sessionId, flatCents),
  ];
}

/**
 * Money from a seat comes back to the player as credit: a 'kept' entry with
 * its reason. With `settle`, the seat's payment is marked settled
 * (`refunded_at`), so it is no longer held and a later sign-up owes again;
 * that is for money coming back in full (did not play). Without it, only the
 * part above the final price comes back and the payment stays as what they
 * paid. `guard` is extra SQL that must hold (finalize: "this batch finalized
 * the game"). Statements only, for the caller's batch.
 */
export function creditBackStatements(
  db: D1Database,
  args: { groupId: string; sessionId: string; playerId: string; cents: number; reason: CreditReason; playedCount?: number | null; nowIso: string; settle: boolean; guard?: string },
): D1PreparedStatement[] {
  const { groupId, sessionId, playerId, cents, reason, playedCount, nowIso, settle, guard } = args;
  if (cents <= 0) return [];
  const entry = newId();
  const there = 'EXISTS (SELECT 1 FROM credit_ledger WHERE id = ?1 AND ended_at IS NULL)';
  // The seat must still carry a live payment. Settling guards itself (an unsettled seat has exactly one live
  // payment); a part-back entry (the part above the final price) must not already exist for it.
  const seatOk = settle
    ? `EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND payment_status = 'paid' AND refunded_at IS NULL)`
    : `EXISTS (SELECT 1 FROM session_players sp WHERE sp.session_id = ?5 AND sp.player_id = ?3 AND sp.payment_status = 'paid' AND sp.refunded_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM credit_ledger l WHERE l.session_id = ?5 AND l.player_id = ?3 AND l.kind = 'kept' AND l.reason = ?7 AND l.ended_at IS NULL)`;
  return [
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason, played_count)
         SELECT ?1, ?2, ?3, 'kept', ?4, ?5, ?6, ?7, ?8
         WHERE ${seatOk}${guard ? ` AND ${guard}` : ''}`,
      )
      .bind(entry, groupId, playerId, cents, sessionId, nowIso, reason, playedCount ?? null),
    ...(settle
      ? [
          db
            .prepare(`UPDATE session_players SET refunded_at = ?2, updated_at = ?2 WHERE session_id = ?3 AND player_id = ?4 AND refunded_at IS NULL AND ${there}`)
            .bind(entry, nowIso, sessionId, playerId),
        ]
      : []),
  ];
}

/**
 * Zip 49 (review): credit that came back from a seat that is STILL paid, after its payment (a trim: the guest's $14 of a $28 I paid confirmed
 * after a late drop, a host who rejoined alone, Remove guest, "Made cheaper after paying"): live 'kept' entries, reason 'dropped', made at or
 * after the seat's paid_at, while the seat is paid and not refunded. A normal drop settles the seat (refunded_at), so its entries never count.
 * Unmark takes these back with the payment (only while the pot still has them), like the 'finalized' credit below.
 */
const TRIM_BACK = (sp: string) =>
  `kind = 'kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'dropped'
   AND created_at >= (SELECT ${sp}.paid_at FROM session_players ${sp} WHERE ${sp}.session_id = ?2 AND ${sp}.player_id = ?3 AND ${sp}.payment_status = 'paid' AND ${sp}.refunded_at IS NULL)`;

/**
 * Unmark (the organizer's, or the player's own "Didn't pay?") on a paid seat: take back the credit that came back from this payment, both
 * kinds together: 'finalized' (paid above the final price) and the trim credit above. Statements only, for the caller's batch, which then
 * marks the seat unpaid only once none of it is left; check afterwards with `creditBackLeft` and `trimBackLeft` whether it was blocked.
 *
 * Zip 52: ALL OR NOTHING across both kinds. Each statement runs only while the pot (beyond a pending cash out) holds both amounts together,
 * the seat is still paid and not settled, and the game is still the finalize the caller read: exactly what the caller's "unpaid" step needs.
 * Before, each kind checked the pot on its own, so one could be taken back while the other (and so the Unmark) was refused: the seat stayed
 * paid and the credit taken was simply gone (the audit fuzz's "$5 short"). After the first statement ends its rows, the second reads
 * pot - finalized back as the pot and 0 as the finalized back, so it sees the same answer.
 */
export function undoSeatBackStatements(db: D1Database, sessionId: string, playerId: string, nowIso: string, finalizeAsRead?: string, selfOnly = false): D1PreparedStatement[] {
  const finBack = `(SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'finalized')`;
  const trimBack = `(SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE ${TRIM_BACK('tb')})`;
  // `finalizeAsRead` ("finalized_at:final price" the caller read): only while the game is still that finalize.
  const asRead = finalizeAsRead !== undefined ? ` AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?2) = ?4` : '';
  const all = `${POT('?3')} - ${RESERVED('?3')} - ${finBack} - ${trimBack} >= 0
    AND EXISTS (SELECT 1 FROM session_players ps WHERE ps.session_id = ?2 AND ps.player_id = ?3 AND ps.payment_status = 'paid' AND ps.refunded_at IS NULL${selfOnly ? ' AND ps.self_paid_at IS NOT NULL' : ''})${asRead}`;
  const values = [nowIso, sessionId, playerId, ...(finalizeAsRead !== undefined ? [finalizeAsRead] : [])];
  return [
    db
      .prepare(
        `UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'undone'
         WHERE kind = 'kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'finalized' AND ${all}`,
      )
      .bind(...values),
    db.prepare(`UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'undone' WHERE ${TRIM_BACK('tb')} AND ${all}`).bind(...values),
  ];
}

/** Zip 208 (server/creditNext.ts takeBackPlacedStatements): the credit an Unmark of this seat needs back in the pot, as SQL giving player_id, cents. */
export function seatBackNeeds(sessionId: string, playerId: string): string {
  const own = (sql: string) => sql.replaceAll('?2', sqlText(sessionId)).replaceAll('?3', sqlText(playerId));
  return own(`SELECT ?3 AS player_id, (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'finalized')
    + (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE ${TRIM_BACK('tb')}) AS cents`);
}

/** SQL: this seat still has trim credit live (see undoSeatBackStatements); ?2 session, ?3 player. */
export const TRIM_BACK_LIVE = `EXISTS (SELECT 1 FROM credit_ledger WHERE ${TRIM_BACK('tb')})`;

export async function trimBackLeft(db: D1Database, sessionId: string, playerId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE ${TRIM_BACK('tb')}`)
    .bind(null, sessionId, playerId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/** Live credit that came back from a seat for being paid above the final price. */
export async function creditBackLeft(db: D1Database, sessionId: string, playerId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE kind = 'kept' AND session_id = ? AND player_id = ? AND ended_at IS NULL AND reason = 'finalized'")
    .bind(sessionId, playerId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/**
 * "Use credit" on a game the player owes for. The credit entry goes in only
 * while the usable pot (minus any pending refund request) still covers it and
 * the seat still owes exactly what was worked out (`alreadyUsed`), so a
 * double tap spends nothing twice. When the credit covers the whole amount
 * the seat is marked paid in the same step, with `paidCents` as its payment.
 */
export async function spendCredit(
  db: D1Database,
  args: {
    groupId: string;
    sessionId: string;
    playerId: string;
    cents: number;
    alreadyUsed: number;
    /** Set when this use pays the seat in full: the seat's payment. */
    payInFull: { paidCents: number } | null;
    /** Zip 179: the guests on the seat as read (undefined: a database without them); one added or removed since means look again. */
    guests?: { name: string | null; status: string | null };
    /** The game's finalize as read (null: not finalized); a Finalize, Reopen or redo since means look again. */
    finalPriceCents: number | null;
    finalizedAt: string | null;
    nowIso: string;
  },
): Promise<boolean> {
  const { groupId, sessionId, playerId, cents, alreadyUsed, payInFull, guests, finalPriceCents, finalizedAt, nowIso } = args;
  const entry = newId();
  const there = 'EXISTS (SELECT 1 FROM credit_ledger WHERE id = ?1 AND ended_at IS NULL)';
  const out = await db.batch([
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at)
         SELECT ?1, ?2, ?3, 'used', ?4, ?5, ?6
         WHERE ${POT('?3')} - ${RESERVED('?3')} >= ?4
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?5 AND player_id = ?3 AND ended_at IS NULL) = ?7
           -- A seat that is in a game still on, or an open late fee (shared/lateFees.ts: a late drop, a no-show, a late cancel the venue charged).
           AND ((EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND status = 'confirmed' AND payment_status = 'unpaid')
                 AND (SELECT status FROM sessions WHERE id = ?5) <> 'canceled')
             OR EXISTS (SELECT 1 FROM session_players fs WHERE fs.session_id = ?5 AND fs.player_id = ?3 AND fs.payment_status = 'unpaid' AND ${OPEN_FEE('fs')}))
           ${guests ? 'AND EXISTS (SELECT 1 FROM session_players gs WHERE gs.session_id = ?5 AND gs.player_id = ?3 AND gs.guest_name IS ?9 AND gs.guest_status IS ?10)' : ''}
           AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?5) = ?8`,
      )
      .bind(entry, groupId, playerId, cents, sessionId, nowIso, alreadyUsed, `${finalizedAt ?? ''}:${finalPriceCents ?? -1}`, ...(guests ? [guests.name, guests.status] : [])),
    ...(payInFull
      ? [
          db
            .prepare(
              `UPDATE session_players SET payment_status = 'paid', paid_at = ?2, payment_amount_cents = ?5, self_paid_at = NULL,
                 payment_updated_at = ?2, updated_at = ?2
               WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'unpaid' AND ${there}`,
            )
            .bind(entry, nowIso, sessionId, playerId, payInFull.paidCents),
        ]
      : []),
  ]);
  return out[0].meta.changes === 1;
}

/**
 * Credit paid back by hand on Venmo: a 'refunded' entry for exactly `cents`.
 * For a player's request, the request is closed in the same step and the
 * amount must still be in the pot. For the organizer's own "Refund credit
 * balance", `cents` must be the whole usable balance (pot minus any pending
 * request). Opening Venmo never does this; only "Mark refunded" does.
 */
export async function refundCredit(
  db: D1Database,
  args: { groupId: string; playerId: string; cents: number; requestId: string | null; nowIso: string },
): Promise<boolean> {
  const { groupId, playerId, cents, requestId, nowIso } = args;
  const entry = newId();
  const there = 'EXISTS (SELECT 1 FROM credit_ledger WHERE id = ?1 AND ended_at IS NULL)';
  const guard = requestId
    ? `${POT('?3')} >= ?4 AND EXISTS (SELECT 1 FROM refund_requests WHERE id = ?7 AND player_id = ?3 AND status = 'pending' AND amount_cents = ?4)`
    : `${POT('?3')} - ${RESERVED('?3')} = ?4`;
  const out = await db.batch([
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at, reason)
         SELECT ?1, ?2, ?3, 'refunded', ?4, 0, ?5, ?6 WHERE ${guard}`,
      )
      // Only the request path has a ?7; SQLite refuses a value with no placeholder.
      .bind(entry, groupId, playerId, cents, nowIso, requestId ? 'request' : null, ...(requestId ? [requestId] : [])),
    ...(requestId
      ? [
          db
            .prepare(`UPDATE refund_requests SET status = 'refunded', resolved_at = ?2, ledger_id = ?1 WHERE id = ?3 AND status = 'pending' AND ${there}`)
            .bind(entry, nowIso, requestId),
        ]
      : []),
  ]);
  return out[0].meta.changes === 1;
}

/**
 * "Adjust credit" (ADJUST_CREDIT): the organizer adds ('kept') or removes ('used') credit on a player's pot by hand. One guarded insert,
 * worked out inside the database: it only goes in while the pot is still exactly `seenCents` (the screen the organizer looked at; a second
 * tap, a retry or another phone finds the pot changed and adds nothing), and a Remove only while the amount is within the pot minus what
 * a pending cash-out request holds, so the pot can never go below $0. No game is attached (session_id empty); `reasonColumn` is
 * "adjusted:<why>" (shared/adjustCredit.ts). Returns whether the entry went in.
 */
export async function adjustCreditEntry(
  db: D1Database,
  args: { groupId: string; playerId: string; kind: 'kept' | 'used'; cents: number; seenCents: number; /** The newest entry the screen showed ('' = none); null: the page did not say. */ seenLast: string | null; reasonColumn: string; nowIso: string },
): Promise<{ done: boolean; id: string }> {
  const id = newId();
  // Zip 208 "Credit to next game": credit added can go straight onto a game, and the pot is then what the screen showed before the tap. So the screen
  // also says the newest entry it knew (`seenLast`): credit that moved on by itself after that is a change it has not seen, and nothing is added. An
  // older page does not say it: there, the same amount for the same reason as one that moved on in the last 10 minutes is that tap again.
  const moved = (at: string) => `EXISTS (SELECT 1 FROM credit_ledger b WHERE b.player_id = ?3 AND b.kind = 'used' AND b.reason IN ('placed', 'pulled') AND b.created_at ${at})`;
  const unseen =
    args.seenLast !== null
      ? moved('> ?9')
      : `EXISTS (SELECT 1 FROM credit_ledger a WHERE a.player_id = ?3 AND a.ended_at IS NULL AND a.kind = 'kept' AND a.amount_cents = ?5 AND a.reason = ?7 AND a.created_at > ?9 AND ${moved('= a.created_at')})`;
  const out = await db
    .prepare(
      `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at, reason)
       SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?7
       WHERE MAX(0, ${POT('?3')}) = ?8 AND (?4 = 'kept' OR ?5 <= MAX(0, ${POT('?3')} - ${RESERVED('?3')})) AND NOT (?4 = 'kept' AND ${unseen})`,
    )
    .bind(id, args.groupId, args.playerId, args.kind, args.cents, args.nowIso, args.reasonColumn, args.seenCents, args.seenLast ?? new Date(Date.parse(args.nowIso) - 600_000).toISOString())
    .run();
  return { done: out.meta.changes === 1, id };
}

/**
 * Cash someone paid toward a seat whose price then went up (a reopen and a
 * redo with fewer players): the seat goes back to unpaid, and a matched pair
 * (+kept, -used, both reason 'cash') holds the cash against it, so the pot
 * is unchanged and the seat owes the rest. The pair goes in only while the
 * seat still holds exactly that payment (read before the seat changes), so
 * nothing is held twice and nothing is held that was never paid.
 * Statements only, for the caller's batch; `guard` as in creditBackStatements.
 */
export function holdCashStatements(
  db: D1Database,
  args: { groupId: string; sessionId: string; playerId: string; cents: number; paymentCents: number; nowIso: string; guard?: string },
): D1PreparedStatement[] {
  const { groupId, sessionId, playerId, cents, paymentCents, nowIso, guard } = args;
  // `cents` is the cash part of the payment (`paymentCents`); credit already on the seat stays where it is.
  const seatHolds = `EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND status = 'confirmed' AND payment_status = 'paid' AND refunded_at IS NULL AND payment_amount_cents = ?7)${guard ? ` AND ${guard}` : ''}`;
  const pair = (kind: 'kept' | 'used') =>
    db
      .prepare(`INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason) SELECT ?1, ?2, ?3, '${kind}', ?4, ?5, ?6, 'cash' WHERE ?4 > 0 AND ${seatHolds}`)
      .bind(newId(), groupId, playerId, cents, sessionId, nowIso, paymentCents);
  return [
    pair('kept'),
    pair('used'),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'unpaid', paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?2 AND player_id = ?3 AND status = 'confirmed' AND payment_status = 'paid' AND refunded_at IS NULL AND payment_amount_cents = ?4${guard ? ` AND ${guard}` : ''}`,
      )
      .bind(nowIso, sessionId, playerId, paymentCents),
  ];
}

/**
 * Take back "Mark refunded": that refund entry (the last one, or the one a
 * request points at) stops counting and the balance comes back. A refund
 * that answered a request puts the request back to pending (its amount is
 * reserved again).
 */
export async function undoRefund(db: D1Database, playerId: string, nowIso: string, ledgerId: string | null = null): Promise<boolean> {
  const last = ledgerId
    ? await db.prepare("SELECT id FROM credit_ledger WHERE id = ? AND kind = 'refunded' AND player_id = ? AND ended_at IS NULL").bind(ledgerId, playerId).first<{ id: string }>()
    : await db
        .prepare("SELECT id FROM credit_ledger WHERE kind = 'refunded' AND player_id = ? AND ended_at IS NULL ORDER BY created_at DESC, rowid DESC")
        .bind(playerId)
        .first<{ id: string }>();
  if (!last) return false;
  const ended = 'EXISTS (SELECT 1 FROM credit_ledger WHERE id = ?1 AND ended_at = ?2)';
  const out = await db.batch([
    db.prepare("UPDATE credit_ledger SET ended_at = ?2, ended_reason = 'undone' WHERE id = ?1 AND ended_at IS NULL").bind(last.id, nowIso),
    db
      .prepare(
        `UPDATE refund_requests SET status = 'pending', resolved_at = NULL, ledger_id = NULL
         WHERE ledger_id = ?1 AND status = 'refunded' AND ${ended}
           AND NOT EXISTS (SELECT 1 FROM refund_requests r2 WHERE r2.player_id = refund_requests.player_id AND r2.status = 'pending')`,
      )
      .bind(last.id, nowIso),
  ]);
  return out[0].meta.changes === 1;
}

// ---------- Credit used automatically at sign-up ----------

/** What auto credit needs to know about a game: who never uses credit (the organizer) and what a seat costs. */
export interface AutoCredit {
  groupId: string;
  organizerId: string | null;
  priceCents: number;
}

/**
 * Auto credit for a game, or null when a new seat there can't take any: the
 * game is canceled or already finalized (nobody signs up then anyway).
 */
export async function autoCreditFor(db: D1Database, session: SessionRow, settings: GroupSettings): Promise<AutoCredit | null> {
  if (session.status === 'canceled' || session.finalized_at) return null;
  const gr = groupByIdRead(session.group_id);
  const group = await db.prepare(gr.sql).bind(...gr.values).first<GroupRow>();
  if (!group) return null;
  // The price comes from the caller's settings (this request's "Short games" answer rides on them), not the row just read.
  return { groupId: group.id, organizerId: await organizerIdOf(db, group), priceCents: flatOf(session, settings) };
}

/**
 * The statements that use a player's credit on the seat they just got. They
 * go in the SAME batch as the statement that gives the seat, so the seat and
 * the credit happen together or not at all.
 *
 * The credit entry goes in only when, at that moment:
 * - the seat was confirmed by this very batch (confirmed at `nowIso`) and owes,
 * - no credit is on the seat yet (a double tap, a retry or a second device spends nothing twice),
 * - the game is not canceled or finalized,
 * - the player has usable credit (the pot minus a pending cash-out request).
 * It takes the smaller of the usable credit and the price, worked out in the
 * database itself, so two games tapped at once can never spend the same
 * dollars. When it covers the whole price the seat is paid in the same step.
 * The organizer never uses credit: nothing is added for them.
 */
export function autoCreditStatements(db: D1Database, auto: AutoCredit, sessionId: string, playerId: string, nowIso: string): D1PreparedStatement[] {
  if (playerId === auto.organizerId) return [];
  const entry = newId();
  const usable = `(${POT('?3')} - ${RESERVED('?3')})`;
  return [
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT ?1, ?2, ?3, 'used', MIN(?4, ${usable}), ?5, ?6, 'auto'
         WHERE ${usable} > 0 AND ?4 > 0
           AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND status = 'confirmed' AND payment_status = 'unpaid' AND confirmed_at = ?6)
           AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE kind = 'used' AND session_id = ?5 AND player_id = ?3 AND ended_at IS NULL)
           AND EXISTS (SELECT 1 FROM sessions WHERE id = ?5 AND status <> 'canceled' AND finalized_at IS NULL)`,
      )
      .bind(entry, auto.groupId, playerId, auto.priceCents, sessionId, nowIso),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', paid_at = ?2, payment_amount_cents = ?5, self_paid_at = NULL,
           payment_updated_at = ?2, updated_at = ?2
         WHERE session_id = ?3 AND player_id = ?4 AND status = 'confirmed' AND payment_status = 'unpaid'
           AND (SELECT amount_cents FROM credit_ledger WHERE id = ?1 AND ended_at IS NULL) >= ?5`,
      )
      .bind(entry, nowIso, sessionId, playerId, auto.priceCents),
  ];
}

/**
 * What auto credit did on a seat at `nowIso` (0 when nothing), and whether it
 * paid the seat. Logs it in History > Activity under the player's name.
 */
/** auditAutoCredit's read, word for word (Zip 144: I'm in sends it with the cash out offer's read, one trip). */
export const autoCreditAuditRead = (sessionId: string, playerId: string, nowIso: string): ReadSpec => ({
  sql: `SELECT COALESCE(SUM(l.amount_cents), 0) AS cents,
         (SELECT payment_status FROM session_players WHERE session_id = ?1 AND player_id = ?2) AS status,
         (SELECT display_name FROM players WHERE id = ?2) AS name
       FROM credit_ledger l WHERE l.kind = 'used' AND l.reason = 'auto' AND l.session_id = ?1 AND l.player_id = ?2 AND l.created_at = ?3 AND l.ended_at IS NULL`,
  values: [sessionId, playerId, nowIso],
});

export async function auditAutoCredit(db: D1Database, groupId: string, sessionId: string, playerId: string, nowIso: string): Promise<{ cents: number; paid: boolean }> {
  const r = autoCreditAuditRead(sessionId, playerId, nowIso);
  const row = await db
    .prepare(r.sql)
    .bind(...r.values)
    .first<{ cents: number; status: string | null; name: string | null }>();
  const cents = row?.cents ?? 0;
  if (cents <= 0) return { cents: 0, paid: false };
  const paid = row?.status === 'paid';
  const name = row?.name ?? 'A player';
  await audit(db, groupId, sessionId, 'credit_used', { player: name, amountCents: cents, paidInFull: paid, auto: true }, nowIso, name);
  return { cents, paid };
}

/**
 * The pending cash-out request a player could use on a seat that still owes
 * after their usable credit: "Use the $10 you asked to cash out for this
 * game?". Only when it matters: the seat is confirmed and unpaid, still owes,
 * and a request is pending. `cents` is the part of the request it would take.
 */
/** cashOutOffer's first read, word for word (Zip 144: I'm in sends it with auto credit's read, one trip). */
export const cashOutOfferRead = (sessionId: string, playerId: string): ReadSpec => ({
  sql: `SELECT r.id AS request_id, r.amount_cents AS request_cents,
         ${POT('?2')} - ${RESERVED('?2')} AS usable,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?1 AND player_id = ?2 AND ended_at IS NULL) AS used
       FROM refund_requests r
       WHERE r.player_id = ?2 AND r.status = 'pending'
         AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ?1 AND player_id = ?2 AND status = 'confirmed' AND payment_status = 'unpaid')`,
  values: [sessionId, playerId],
});

type OfferRow = { request_id: string; request_cents: number; usable: number; used: number };

/**
 * Zip 144: cashOutOffer's first read on its own (I'm in reads it right after the seat is taken, in the same trip as auto credit's read, and hands
 * it to cashOutOffer later). Nothing that runs in between writes what it reads (the late-drop marks and the History line only).
 */
export async function cashOutOfferRow(db: D1Database, session: SessionRow, playerId: string): Promise<OfferRow | null> {
  if (session.status === 'canceled' || session.finalized_at) return null;
  const r = cashOutOfferRead(session.id, playerId);
  return db
    .prepare(r.sql)
    .bind(...r.values)
    .first<OfferRow>();
}

export async function cashOutOffer(
  db: D1Database,
  session: SessionRow,
  playerId: string,
  settings: GroupSettings,
  /** Zip 144: the first read, already made (cashOutOfferRow); undefined: read here, as before. */
  read?: OfferRow | null,
): Promise<{ requestId: string; requestCents: number; cents: number; owedCents: number; usableCents: number } | null> {
  if (session.status === 'canceled' || session.finalized_at) return null;
  const row = read !== undefined ? read : await cashOutOfferRow(db, session, playerId);
  if (!row) return null;
  const gr = groupByIdRead(session.group_id);
  const group = await db.prepare(gr.sql).bind(...gr.values).first<GroupRow>();
  if (!group || playerId === (await organizerIdOf(db, group))) return null;
  // Zip 42 "Guest spot": a seat with its guest in owes two shares (no guest: the flat price, as before).
  const owed = flatOf(session, settings) * (await seatUnitsOf(db, session.id, playerId)) - row.used;
  const usable = Math.max(0, row.usable);
  // Usable credit already covers it: nothing to ask.
  if (owed <= 0 || usable >= owed) return null;
  const cents = Math.min(row.request_cents, owed - usable);
  if (cents <= 0) return null;
  return { requestId: row.request_id, requestCents: row.request_cents, cents, owedCents: owed, usableCents: usable };
}

/**
 * "Use it" on that prompt: the usable credit and `fromRequest` dollars of the
 * pending cash-out request go on the seat, and the request shrinks by that
 * much (or is withdrawn when all of it is used). One batch: the credit entry
 * goes in only while the pot, the request and the seat are exactly as worked
 * out, and the request changes only if the entry went in.
 */
export async function useCashOutOnSeat(
  db: D1Database,
  args: {
    groupId: string;
    sessionId: string;
    playerId: string;
    requestId: string;
    requestCents: number;
    usableCents: number;
    fromRequest: number;
    alreadyUsed: number;
    priceCents: number;
    nowIso: string;
  },
): Promise<boolean> {
  const { groupId, sessionId, playerId, requestId, requestCents, usableCents, fromRequest, alreadyUsed, priceCents, nowIso } = args;
  const cents = usableCents + fromRequest;
  if (fromRequest <= 0 || fromRequest > requestCents || alreadyUsed + cents > priceCents) return false;
  const entry = newId();
  const there = 'EXISTS (SELECT 1 FROM credit_ledger WHERE id = ?1 AND ended_at IS NULL)';
  const all = fromRequest === requestCents;
  const out = await db.batch([
    db
      .prepare(
        `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
         SELECT ?1, ?2, ?3, 'used', ?4, ?5, ?6, 'auto'
         WHERE ${POT('?3')} - ${RESERVED('?3')} = ?7
           AND EXISTS (SELECT 1 FROM refund_requests WHERE id = ?8 AND player_id = ?3 AND status = 'pending' AND amount_cents = ?9)
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?5 AND player_id = ?3 AND ended_at IS NULL) = ?10
           AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ?5 AND player_id = ?3 AND status = 'confirmed' AND payment_status = 'unpaid')
           AND EXISTS (SELECT 1 FROM sessions WHERE id = ?5 AND status <> 'canceled' AND finalized_at IS NULL)`,
      )
      .bind(entry, groupId, playerId, cents, sessionId, nowIso, usableCents, requestId, requestCents, alreadyUsed),
    db
      .prepare(
        all
          ? `UPDATE refund_requests SET status = 'canceled', resolved_at = ?2 WHERE id = ?3 AND status = 'pending' AND ${there}`
          : `UPDATE refund_requests SET amount_cents = amount_cents - ?4 WHERE id = ?3 AND status = 'pending' AND amount_cents = ?5 AND ${there}`,
      )
      .bind(entry, nowIso, requestId, ...(all ? [] : [fromRequest, requestCents])),
    db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', paid_at = ?2, payment_amount_cents = ?5, self_paid_at = NULL,
           payment_updated_at = ?2, updated_at = ?2
         WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'unpaid' AND ${there}
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?3 AND player_id = ?4 AND ended_at IS NULL) >= ?5`,
      )
      .bind(entry, nowIso, sessionId, playerId, priceCents),
  ]);
  return out[0].meta.changes === 1;
}

/** Zip 42: how many shares a seat pays for (2 with its guest in), read only once migration 0021 ran. */
export async function seatUnitsOf(db: D1Database, sessionId: string, playerId: string): Promise<number> {
  if (!(await hasGuestColumns(db))) return 1;
  const r = await db.prepare('SELECT status, guest_name, guest_status, guest_played FROM session_players WHERE session_id = ? AND player_id = ?').bind(sessionId, playerId).first<{ status: string; guest_name: string | null; guest_status: string | null; guest_played: number | null }>();
  return r ? seatUnits(r) : 1;
}

/** The pot is never negative: a guard for callers that need to refuse early with a clear message. */
export function assertCents(cents: number, what: string): void {
  if (!Number.isInteger(cents) || cents <= 0) throw new HttpError(400, 'invalid_cents', `${what} must be a whole-dollar amount above $0.`);
}
