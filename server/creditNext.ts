// Zip 208 "Credit to next game" (shared/creditNext.ts): credit a player gets goes, by itself, onto the soonest unpaid game they are already in.
//
// THE ONE SHARED STEP. Nothing below knows about drops, cancels, Finalize, prizes or cash outs. Every request's database is wrapped once
// (placingCtx, server/app.ts), and any batch that can raise a player's credit gets three more statements at its end (nextGameStatements). They run
// in the SAME all-or-nothing batch as the money coming back, so both happen or neither, and a new way of giving credit is covered the day it is
// written.
//
// THE RULES (Alex), all worked out inside the database at that moment:
//  - Only what is NEW. Per player: what this request added to what they can spend (NEW_CENTS), never more than they can spend now (the pot minus
//    a cash out they asked for). Credit that was already sitting there is never touched, so turning the switch on moves nothing, and a second tap or
//    a retry finds nothing new.
//  - Onto the soonest game first, up to what it still owes; the rest goes to the next one; what no game needs stays in the pot. A game that already
//    has part credit on it is topped up (every read sums all of a seat's credit rows, as a second "Use credit" always did).
//  - Only a confirmed, unpaid seat in a game that is not canceled, finalized or over. An "I paid" waiting is a 'paid' seat, so it never matches. Never the
//    organizer. Never a tournament ticket.
//  - A game the player tapped Undo on keeps that choice (while they stay in it), and the Undo itself moves nothing: that credit stays free.
//  - Credit the organizer takes off a game (Unmark) never goes back on it, nor on another game it was already taken off, so taking credit off always
//    ends.
//  - The whole price covered: the seat is marked paid, as at "I'm in". One History line per game, as at "I'm in".
//
// A placed row is a plain 'used' row with reason 'placed', so Undo, Unmark, a drop and a cancel treat it like any other credit on a seat.
//
// TAKING IT BACK (takeBackPlacedStatements). Reopen and Unmark take back credit a game gave, which must still be in the pot. Once this step moved it on,
// it would never be. So they first pull back as much PLACED credit as they are short of (the latest game first), in the same batch. Credit the player used
// themselves, or cashed out, still stops them, as before.
import { GAME_LENGTHS, NORMAL_MINUTES } from '../shared/gameLength';
import { BOOKING_HOURS, bookingHoursAllowed } from '../shared/bookingHoursSwitch';
import { CREDIT_NEXT_GAME, creditNextGameAllowed } from '../shared/creditNext';
import { DEFAULT_SETTINGS, SETTING_LIMITS } from '../shared/settings';
import { zip9Allowed } from '../shared/zip9';
import { requireAdmin } from './auth';
import type { Ctx } from './context';
import { POT, RESERVED, SEAT_CASH, SEAT_USED, USABLE } from './credit';
import { newId } from './crypto';
import type { D1Database, D1PreparedStatement, D1Result } from './db';
import { SEAT_UNITS } from './guestSql';
import { audit, PRICE_LOCK_TASK } from './repo';
import { SWITCH_READ } from './speed';
import * as v from './validate';
import { SHORT_GAMES_TASK } from './zip9';

/** A time or id this server made, put straight into SQL text; refused if it could break out of quotes. */
function sqlText(value: string): string {
  if (!/^[0-9A-Za-z:.\-]*$/.test(value)) throw new Error('unsafe sql text');
  return `'${value}'`;
}

/** SQL for an id made in the statement: the first 24 characters of one fresh random id, then the row's number (`n`). Reads like any other id. */
const rowId = (n: string, start = newId().slice(0, 24)) => `'${start}' || printf('%012x', ${n})`;

// ---------- the switch ----------

/** The Settings row (server/speed.ts answers it from its one read of every switch row). */
export async function creditNextGameForAll(db: D1Database, groupId: string): Promise<boolean> {
  return !!(await db.prepare(SWITCH_READ).bind(groupId, CREDIT_NEXT_GAME.task).first().catch(() => null));
}

/** PUT /api/admin/credit-next-game-switch { on }: Settings > Feature switches > "Credit to next game". MOVES CREDIT from then on, never credit already there. */
export async function setCreditNextGameSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, CREDIT_NEXT_GAME.task),
    ...(on ? [ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, CREDIT_NEXT_GAME.task, ctx.nowIso)] : []),
  ]);
  await audit(ctx.db, group.id, null, on ? 'credit_next_game_on' : 'credit_next_game_off', {}, ctx.nowIso);
  return { ok: true, on };
}

// ---------- the step's SQL ----------

export interface PlaceOptions {
  nowIso: string;
  /** The kill switches of the two length rows (their Settings rows are read in the SQL). */
  shortGames: boolean;
  longGames: boolean;
  /** False on a database from before Guest spot (migration 0021). */
  guests: boolean;
  /** SQL that must hold too (a Reopen: only once this batch reopened the game). */
  onlyIf?: string;
}

const rowOn = (group: string, task: string) =>
  `EXISTS (SELECT 1 FROM task_log t WHERE t.group_id = ${group} AND t.session_id IS NULL AND t.task = '${task}' AND t.kind = 'mark')`;

/** The groups with the switch on: who the organizer is (server/repo.ts organizerIdOf) and what decides a price. None: nothing below reads anything. */
const GROUPS = (o: PlaceOptions): string => {
  const [min, max] = SETTING_LIMITS.pricePerPlayerCents;
  const price = `json_extract(g.settings_json, '$.pricePerPlayerCents')`;
  return `gg AS MATERIALIZED (
    SELECT g.id AS gid,
      COALESCE((SELECT p.id FROM players p WHERE p.id = g.organizer_player_id AND p.group_id = g.id),
        (SELECT p.id FROM players p WHERE p.group_id = g.id AND trim(COALESCE(g.organizer_name, '')) <> '' AND lower(trim(p.display_name)) = lower(trim(g.organizer_name)) LIMIT 1), '') AS org,
      CASE WHEN json_valid(g.settings_json) AND typeof(${price}) IN ('integer', 'real')
        THEN CAST(ROUND(MIN(${max}, MAX(${min}, ROUND(${price}))) / 100.0) * 100 AS INTEGER) ELSE ${DEFAULT_SETTINGS.pricePerPlayerCents} END AS normal,
      ${o.shortGames ? rowOn('g.id', SHORT_GAMES_TASK) : '0'} AS short_on,
      ${o.longGames ? rowOn('g.id', BOOKING_HOURS.task) : '0'} AS long_on
    FROM groups g WHERE ${rowOn('g.id', CREDIT_NEXT_GAME.task)}${o.onlyIf ? ` AND (${o.onlyIf})` : ''})`;
};

/** A game's up-front price per seat, as server/repo.ts flatOf works it out for everyone (tests compare the two). */
const FLAT = `CASE CAST(ROUND((julianday(s.ends_at) - julianday(s.starts_at)) * 1440) AS INTEGER) ${GAME_LENGTHS.filter((r) => r.minutes !== NORMAL_MINUTES)
  .map((r) => `WHEN ${r.minutes} THEN CASE WHEN gg.${r.group}_on THEN ${r.prices[4]} ELSE gg.normal END`)
  .join(' ')} ELSE gg.normal END`;

const PRICE = (o: PlaceOptions, sp: string) => `(${FLAT})${o.guests ? ` * ${SEAT_UNITS(sp)}` : ''}`;

/** This request took credit off a game of this player with Unmark. */
const UNMARKED_NOW = (player: string, now: string) =>
  `EXISTS (SELECT 1 FROM credit_ledger e WHERE e.player_id = ${player} AND e.kind = 'used' AND e.ended_reason = 'unmarked' AND e.ended_at >= ${now} AND e.created_at < ${now} AND COALESCE(e.reason, '') NOT IN ('cash', 'pulled'))`;

/**
 * What this request added to a player's spendable credit so far: rows it made or ended (anything stamped from `now` on), so what it already placed is
 * taken off by itself. The player's own Undo is left out (they want that credit free). A cash out taken back or put off adds what it held; a "Mark
 * refunded" taken back adds nothing while the cash out it answered is waiting again.
 */
const NEW_CENTS = (player: string, now: string) =>
  `((SELECT COALESCE(SUM(CASE l.kind
        WHEN 'kept' THEN l.amount_cents * ((l.created_at >= ${now} AND l.ended_at IS NULL) - (l.created_at < ${now} AND COALESCE(l.ended_at, '') >= ${now}))
        WHEN 'used' THEN l.amount_cents * ((l.created_at < ${now} AND COALESCE(l.ended_at, '') >= ${now} AND (COALESCE(l.ended_reason, '') <> 'undone' OR COALESCE(l.reason, '') = 'cash')) - (l.created_at >= ${now} AND l.ended_at IS NULL))
        ELSE (l.amount_cents - l.five_cents) * ((l.created_at < ${now} AND COALESCE(l.ended_at, '') >= ${now}
          AND NOT EXISTS (SELECT 1 FROM refund_requests q WHERE q.player_id = l.player_id AND q.status = 'pending' AND q.amount_cents = l.amount_cents AND q.created_at <= l.created_at))
          - (l.created_at >= ${now} AND l.ended_at IS NULL)) END), 0)
      FROM credit_ledger l WHERE l.player_id = ${player})
    + (SELECT COALESCE(SUM(r.amount_cents), 0) FROM refund_requests r WHERE r.player_id = ${player} AND r.status IN ('canceled', 'declined') AND r.resolved_at >= ${now} AND r.created_at < ${now}))`;

/** The three statements: the credit goes on, a covered seat is paid, one History line per game. Nothing new, no game, or the switch off: they change nothing. */
export function nextGameStatements(db: D1Database, o: PlaceOptions): D1PreparedStatement[] {
  const now = sqlText(o.nowIso);
  // Every row of this batch's step starts with the same 24 characters (rowId), so the two statements after it find exactly those rows by their key.
  const batchId = newId().slice(0, 24);
  const mine = (l: string) => `${l}.id >= '${batchId}' AND ${l}.id < '${batchId}g'`;
  const seatCovered = `${SEAT_USED('sp')} + ${SEAT_CASH('sp')}`;
  return [
    db.prepare(
      `WITH ${GROUPS(o)},
       seat AS MATERIALIZED (
         SELECT gg.gid, sp.session_id, sp.player_id, s.starts_at, sp.confirmed_at, ${PRICE(o, 'sp')} - (${seatCovered}) AS owed
         FROM gg JOIN sessions s ON s.group_id = gg.gid JOIN session_players sp ON sp.session_id = s.id
         WHERE s.ends_at > ${now} AND s.status <> 'canceled' AND s.finalized_at IS NULL
           AND sp.status = 'confirmed' AND sp.payment_status = 'unpaid' AND sp.self_paid_at IS NULL AND sp.player_id <> gg.org
           AND NOT EXISTS (SELECT 1 FROM task_log t WHERE t.session_id = s.id AND t.task = '${PRICE_LOCK_TASK}')),
       who AS MATERIALIZED (SELECT DISTINCT player_id FROM seat),
       fresh AS MATERIALIZED (SELECT player_id, ${NEW_CENTS('who.player_id', now)} AS cents FROM who),
       has AS MATERIALIZED (
         SELECT player_id, MIN(cents, ${USABLE('fresh.player_id')}) AS cents, ${UNMARKED_NOW('fresh.player_id', now)} AS unmarked FROM fresh WHERE cents > 0),
       line AS (
         SELECT seat.gid, seat.session_id, seat.player_id, seat.starts_at, seat.owed, has.cents,
           COALESCE(SUM(seat.owed) OVER (PARTITION BY seat.player_id ORDER BY seat.starts_at, seat.session_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS filled
         FROM has JOIN seat ON seat.player_id = has.player_id
         WHERE has.cents > 0 AND seat.owed > 0
           AND NOT EXISTS (SELECT 1 FROM credit_ledger b WHERE b.session_id = seat.session_id AND b.player_id = seat.player_id AND b.kind = 'used' AND COALESCE(b.reason, '') NOT IN ('cash', 'pulled')
             AND b.ended_at >= COALESCE(seat.confirmed_at, '') AND (b.ended_reason = 'undone' OR (b.ended_reason = 'unmarked' AND has.unmarked))))
       INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
       SELECT ${rowId('ROW_NUMBER() OVER (ORDER BY player_id, starts_at, session_id)', batchId)}, gid, player_id, 'used', MIN(owed, cents - filled), session_id, ${now}, 'placed' FROM line WHERE cents > filled`,
    ),
    db.prepare(
      `WITH ${GROUPS(o)}
       UPDATE session_players SET payment_status = 'paid', paid_at = ${now}, payment_amount_cents = ${SEAT_USED('session_players')} + ${SEAT_CASH('session_players')}, self_paid_at = NULL,
         payment_updated_at = ${now}, updated_at = ${now}
       WHERE status = 'confirmed' AND payment_status = 'unpaid' AND id IN (
         SELECT sp.id FROM credit_ledger l JOIN session_players sp ON sp.session_id = l.session_id AND sp.player_id = l.player_id
           JOIN sessions s ON s.id = l.session_id JOIN gg ON gg.gid = s.group_id
         WHERE ${mine('l')} AND (${seatCovered}) >= ${PRICE(o, 'sp')})`,
    ),
    db.prepare(
      `INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at)
       SELECT ${rowId('ROW_NUMBER() OVER (ORDER BY p.display_name, l.id)')}, l.group_id, l.session_id, p.display_name, 'credit_used',
         json_object('player', p.display_name, 'amountCents', l.amount_cents, 'paidInFull', json(CASE WHEN sp.payment_status = 'paid' THEN 'true' ELSE 'false' END), 'auto', json('true'), 'placed', json('true')), ${now}
       FROM credit_ledger l JOIN players p ON p.id = l.player_id JOIN session_players sp ON sp.session_id = l.session_id AND sp.player_id = l.player_id
         JOIN sessions s ON s.id = l.session_id
       WHERE ${mine('l')} ORDER BY p.display_name, s.starts_at`,
    ),
  ];
}

// ---------- the database it rides on ----------

/** Can this statement raise what a player can spend? (Credit only used, or paid out, never can.) A yes costs three small statements, never a wrong move. */
export function raisesCredit(sql: string): boolean {
  if (/\bUPDATE\s+credit_ledger\b/i.test(sql)) return true;
  if (/\bINTO\s+credit_ledger\b/i.test(sql)) return !/,\s*'(?:used|refunded)'\s*,/.test(sql);
  return /\bUPDATE\s+refund_requests\b/i.test(sql) && /'(?:canceled|declined)'/.test(sql);
}

/** On the request (ctx.placing): while `held` is above 0 the step waits, for a request that moves credit in two batches (holdPlacing). */
export interface Placing {
  held: number;
  /** SQL that must hold for the step to do anything (placingOnlyIf). */
  onlyIf?: string;
}

/** Databases from before Guest spot (they have no guest columns): found out once, by the one batch that failed for it. */
const noGuests = new WeakSet<object>();

class PlacingStatement implements D1PreparedStatement {
  constructor(
    readonly inner: D1PreparedStatement,
    readonly sql: string,
    private readonly together: (list: PlacingStatement[]) => Promise<D1Result[]> | null,
  ) {}
  bind(...values: unknown[]): D1PreparedStatement {
    return new PlacingStatement(this.inner.bind(...values), this.sql, this.together);
  }
  first<T = Record<string, unknown>>(): Promise<T | null> {
    return this.inner.first<T>();
  }
  all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.inner.all<T>();
  }
  run(): Promise<D1Result> {
    const both = this.together([this]);
    return both ? both.then((r) => r[0]) : this.inner.run();
  }
}

/** The request with the step on its database. A look-only database (Pretend it's, the read-only PIN) and the kill switch: the request as it was. */
export function placingCtx(ctx: Ctx): Ctx {
  if (!creditNextGameAllowed(ctx.env.CREDIT_NEXT_GAME) || (ctx.db as { pretend?: boolean }).pretend) return ctx;
  const inner = ctx.db;
  const placing: Placing = { held: 0 };
  const extra = (guests: boolean) =>
    nextGameStatements(inner, { nowIso: ctx.nowIso, shortGames: zip9Allowed(ctx.env.SHORT_GAMES), longGames: bookingHoursAllowed(ctx.env.BOOKING_HOURS), guests, onlyIf: placing.onlyIf });
  /** The batch with the step at its end, answered as the caller asked it; null when nothing in it can raise credit. */
  const together = (list: D1PreparedStatement[]): Promise<D1Result[]> | null => {
    if (placing.held > 0 || !list.some((s) => s instanceof PlacingStatement && raisesCredit(s.sql))) return null;
    const plain = list.map((s) => (s instanceof PlacingStatement ? s.inner : s));
    const send = (guests: boolean) => inner.batch([...plain, ...extra(guests)]).then((r) => r.slice(0, plain.length));
    if (noGuests.has(inner)) return send(false);
    return send(true).catch((err: unknown) => {
      // All or nothing: the failed batch wrote nothing, so asking again without the guest columns is the same tap.
      if (!(err instanceof Error && /no such column: sp\.guest/i.test(err.message))) throw err;
      noGuests.add(inner);
      return send(false);
    });
  };
  const db: D1Database = {
    prepare: (sql) => new PlacingStatement(inner.prepare(sql), sql, together),
    batch: (list) => together(list) ?? inner.batch(list.map((s) => (s instanceof PlacingStatement ? s.inner : s))),
  };
  return { ...ctx, db, env: { ...ctx.env, DB: db }, placing };
}

/** Runs `work` with the step waiting: its credit is needed by the batch that follows, which then places whatever is left of it. */
export async function holdPlacing<T>(ctx: Ctx, work: () => Promise<T>): Promise<T> {
  if (!ctx.placing) return work();
  ctx.placing.held++;
  try {
    return await work();
  } finally {
    ctx.placing.held--;
  }
}

/** Runs one batch whose step may only place credit while `sql` holds (a batch that can find nothing to do, with credit before it already back). */
export async function placingOnlyIf<T>(ctx: Ctx, sql: string, work: () => Promise<T>): Promise<T> {
  if (!ctx.placing) return work();
  ctx.placing.onlyIf = sql;
  try {
    return await work();
  } finally {
    delete ctx.placing.onlyIf;
  }
}

// ---------- taking it back ----------

/**
 * SQL over a live 'used' ledger alias: credit this step put on a seat in a game still to come (never one with an "I paid" waiting for an answer). A game
 * that is over keeps it: the redo could not put it back there, and a player who had settled that game would owe on it again.
 */
const PLACED = (u: string, nowIso: string) =>
  `${u}.reason = 'placed' AND ${u}.kind = 'used' AND ${u}.ended_at IS NULL AND EXISTS (SELECT 1 FROM sessions os JOIN session_players op ON op.session_id = os.id
     WHERE os.id = ${u}.session_id AND op.player_id = ${u}.player_id AND os.status <> 'canceled' AND os.finalized_at IS NULL AND os.ends_at > ${sqlText(nowIso)} AND op.status = 'confirmed'
       AND op.refunded_at IS NULL AND op.self_paid_at IS NULL AND op.payment_status IN ('paid', 'unpaid'))`;

/** SQL inside a SUM over a player's live ledger rows (`x`): what takeBackPlacedStatements could pull back. No extra row is read for it. */
export const PLACED_PART = (x: string, nowIso: string) => `CASE WHEN ${PLACED(x, nowIso)} THEN ${x}.amount_cents ELSE 0 END`;

/** SQL: how much placed credit a player has that takeBackPlacedStatements could pull back. */
export const PLACED_CENTS = (player: string, nowIso: string) => `(SELECT COALESCE(SUM(pu.amount_cents), 0) FROM credit_ledger pu WHERE pu.player_id = ${player} AND ${PLACED('pu', nowIso)})`;

/**
 * Before a Reopen or an Unmark takes credit back out of the pot: for each player short of what it needs (`needs`: SQL giving player_id, cents), placed
 * credit comes off their open games, the latest game first, just enough whole entries to cover it. All or nothing: a player who could not be covered
 * (they used it themselves or cashed it out) means nothing is pulled for anyone, and the caller refuses as before. Only while `guard` holds,. The very
 * seat being unmarked (`own`) comes last, and only its entry ends: the Unmark itself does the rest of that seat. The seat owes that much again; cash paid on it is held against
 * it (a 'cash' pair, as a Reopen does), each with the History line the organizer's own Unmark writes. The entries end with reason 'pulled', so the game
 * can get credit again (an entry the organizer took off it cannot). Statements for the FRONT of the caller's batch.
 */
export function takeBackPlacedStatements(db: D1Database, o: { nowIso: string; needs: string; guard: string; own?: { sessionId: string; /** Its credit comes back with this Unmark, so it must not go straight back on. */ returns: boolean } }): D1PreparedStatement[] {
  const now = sqlText(o.nowIso);
  const own = (u: string) => (o.own ? `${u}.session_id = ${sqlText(o.own.sessionId)}` : '0');
  const pick = `need AS MATERIALIZED (SELECT n.player_id AS player_id, n.cents - (${POT('n.player_id')} - ${RESERVED('n.player_id')}) AS cents FROM (${o.needs}) n),
    lined AS MATERIALIZED (
      SELECT u.id, u.group_id, u.session_id, u.player_id, u.amount_cents, need.cents AS short,
        SUM(u.amount_cents) OVER (PARTITION BY u.player_id ORDER BY ${own('u')}, s.starts_at DESC, u.rowid DESC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS so_far
      FROM need JOIN credit_ledger u ON u.player_id = need.player_id JOIN sessions s ON s.id = u.session_id
      WHERE need.cents > 0 AND CASE WHEN ${own('u')} THEN u.reason = 'placed' AND u.kind = 'used' AND u.ended_at IS NULL ELSE ${PLACED('u', o.nowIso)} END),
    pick AS MATERIALIZED (SELECT * FROM lined WHERE so_far - amount_cents < short
      AND NOT EXISTS (SELECT 1 FROM need x WHERE x.cents > (SELECT COALESCE(SUM(y.amount_cents), 0) FROM lined y WHERE y.player_id = x.player_id) AND x.cents > 0)),
    seats AS MATERIALIZED (SELECT group_id, session_id, player_id, SUM(amount_cents) AS cents, ROW_NUMBER() OVER (ORDER BY player_id, session_id) AS n FROM pick WHERE NOT ${own('pick')} GROUP BY group_id, session_id, player_id)`;
  const cash = `(COALESCE(sp.payment_amount_cents, 0) - ${SEAT_USED('sp')} - ${SEAT_CASH('sp')})`;
  return [
    db.prepare(
      `WITH ${pick}
       INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at)
       SELECT ${rowId('seats.n')}, seats.group_id, seats.session_id, 'organizer', 'marked_unpaid', json_object('player', p.display_name, 'creditReturnedCents', seats.cents), ${now}
       FROM seats JOIN players p ON p.id = seats.player_id WHERE ${o.guard}`,
    ),
    // The pair in ONE statement: `pick` reads the pot, which half a pair would change.
    db.prepare(
      `WITH ${pick}
       INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason)
       SELECT ${rowId('seats.n * 2 + k.n')}, seats.group_id, seats.player_id, k.kind, ${cash}, seats.session_id, ${now}, 'cash'
       FROM seats JOIN session_players sp ON sp.session_id = seats.session_id AND sp.player_id = seats.player_id JOIN (SELECT 'kept' AS kind, 0 AS n UNION ALL SELECT 'used', 1) k
       WHERE sp.payment_status = 'paid' AND ${cash} > 0 AND ${o.guard}`,
    ),
    db.prepare(
      `WITH ${pick}
       UPDATE session_players SET payment_status = 'unpaid', paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ${now}, updated_at = ${now}
       WHERE payment_status = 'paid' AND EXISTS (SELECT 1 FROM seats WHERE seats.session_id = session_players.session_id AND seats.player_id = session_players.player_id) AND ${o.guard}`,
    ),
    db.prepare(`WITH ${pick} UPDATE credit_ledger SET ended_at = ${now}, ended_reason = 'unmarked', reason = ${o.own?.returns ? `CASE WHEN ${own('credit_ledger')} THEN reason ELSE 'pulled' END` : `'pulled'`} WHERE id IN (SELECT id FROM pick) AND ended_at IS NULL AND ${o.guard}`),
  ];
}
