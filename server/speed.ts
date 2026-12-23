import type { Ctx } from './context';
import type { D1Database, D1PreparedStatement, D1Result } from './db';
import { newId } from './crypto';
import { isReadSql } from './viewOnly';
import { ZIP13_TASKS } from '../shared/zip13';
import { GAME_DAY_CARD } from '../shared/gameDay';
import { UNPAID_NUDGE } from '../shared/unpaidNudge';
import { ERROR_ALERTS } from '../shared/errorAlerts';
import { AFTER_GAME_CARD } from '../shared/afterGame';
import { TOTALS_REFRESH } from '../shared/totalsRefresh';
import { VENUE_ALERT } from '../shared/venueAlert';
import { SPENT_TOTALS } from '../shared/spentTotals';
import { ACTING_OTHERS } from '../shared/actingForOthers';
import { PLAYERS_SHEET_REDO } from '../shared/playersSheetRedo';
import { CHECKIN_PAY_LINE } from '../shared/checkInPay';
import { TAP_GUARD_FIX } from '../shared/tapGuard';
import { MONEY_NOTE } from '../shared/moneyNote';
import { GUEST_SPOT } from '../shared/guestSpot';
import { BOOKING_HOURS } from '../shared/bookingHours';
import { EXTENDED_TIME } from '../shared/extension';
import { HOME_SCREEN_TIP } from '../shared/homeScreenTip';
import { CHRISTMAS_SKIN } from '../shared/christmasSkin';
import { GAME_DAY_TEXT } from '../shared/gameDayText';
import { SECOND_CHANCE } from '../shared/secondChance';
import { TOURNAMENTS } from '../shared/tournament';
import { QUICK } from '../shared/quickTourney';
import { COURTRESERVE_SYNC } from '../shared/courtReserve';
import { ALERTS_CLEANUP } from '../shared/alertsCleanup';
import { VENMO_AUTO_PAID_TASK } from '../shared/venmoAutoPaid';
import { DIRECT_LOAD_HEADER, LAST_SCREEN_ADMIN_HEADER, LAST_SCREEN_HEADER, SPEED_QUERIES_HEADER, speedAllowed } from '../shared/speed';

// Zip 12 (shared/speed.ts): SPEED_FEWER_QUERIES, SPEED_DIRECT_LOAD and SPEED_LAST_SCREEN. Each is on for a request when:
//  - its wrangler.toml var is not "off" (the kill switch, needs a deploy), and
//  - the organizer switched it on in Settings > Feature switches (every phone), or this phone opened the site with ?fewerqueries=on /
//    ?directload=on / ?lastscreen=on (it then sends the matching header: a private test switch for that phone only).
// "On for everyone" is one row in task_log (kind 'mark', no game): no schema change, the same way the other switches are stored.
//
// SPEED_FEWER_QUERIES changes HOW the server reads, never WHAT it answers. With it on, the request's database is wrapped
// (fewerQueriesDb below):
//  1. Every feature switch question ("is the row for X on?", 20+ of them per screen, one database trip each) is answered from ONE
//     read of all the switch rows, taken the first time one is asked.
//  2. Reads that do not depend on each other are sent together in ONE trip (prefetch), each answer handed to the one call that asks
//     for it (a read the screen asks twice is listed twice and gets a copy). Nothing else is remembered.
//  3. Anything that writes (a tap that saves, upkeep that adds next week's games, a switch flipped) throws both away at once, so
//     every read after a write goes to the database again, exactly as today.
//  4. Once the answer has been sent (handleApi calls finish()), the wrapper steps aside: work left running after the answer (a
//     Telegram alert) reads the database directly, as today.

export const SPEED_FEWER_QUERIES_TASK = 'speed_fewer_queries_on';
export const SPEED_DIRECT_LOAD_TASK = 'speed_direct_load_on';
export const SPEED_LAST_SCREEN_TASK = 'speed_last_screen_on';
export const SPEED_LAST_SCREEN_ADMIN_TASK = 'speed_last_screen_admin_on';

/** The one switch question every feature switch asks, word for word (server/zip10.ts, zip9.ts, payAlways.ts, ...). */
export const SWITCH_READ = "SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1";
/** Every switch row of every group in one read (the site has one group). Same index as the question above (task_log_group). */
export const ALL_SWITCHES_READ =
  "SELECT t.group_id, t.task FROM groups g CROSS JOIN task_log t ON t.group_id = g.id AND t.kind = 'mark' WHERE t.session_id IS NULL";

const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim();
const SWITCH_READ_NORM = norm(SWITCH_READ);

type Switches = Map<string, Set<string>>;

function switchesFrom(rows: { group_id: string; task: string }[]): Switches {
  const out: Switches = new Map();
  for (const r of rows) {
    const set = out.get(r.group_id) ?? new Set<string>();
    set.add(r.task);
    out.set(r.group_id, set);
  }
  return out;
}

export interface FewerQueriesDb extends D1Database {
  /** The answer has been sent: from now on every call goes straight to the database (nothing remembered). */
  finish(): void;
  /** Zip 144: any read still waiting to ride the first trip (rideFirst) is read now, on its own. Nothing waiting: no trip. */
  readRiders(): Promise<void>;
  /**
   * Reads a screen is about to make, sent in ONE database trip (a batch of reads) and kept for the questions that follow. Only while
   * the switch is on; a read that is never asked costs nothing more than its share of the one trip. `kind` says how the code asks
   * it (first() or all()), so the kept answer is exactly what that call gets.
   */
  prefetch(reads: { kind: 'first' | 'all'; sql: string; values: unknown[] }[]): Promise<void>;
  /**
   * Zip 181: a read already waiting here (`from`, asked later by someone else) holds every row of a narrower one (`to`): keep `to`'s answer
   * as those rows, copied, and nothing is read twice. False (nothing kept: read it as before) when `from` is not waiting.
   */
  narrow<T>(from: { sql: string; values: unknown[] }, to: { sql: string; values: unknown[] }, keep: (row: T) => boolean): boolean;
  /**
   * Zip 68: true while the switch is on for this request (prefetch does something). A screen asks this before it works out flags early for
   * a prefetch list, so with the switch off nothing is asked that main does not ask.
   */
  isFast(): boolean;
  /**
   * Zip 68: `stmt.first()` (the sign-in check) and the read of every switch row in ONE trip, while the switch is on or still being decided
   * and the switch rows are not read yet. The switch rows are then used by the first switch question, exactly as if it had read them itself
   * (unless something wrote in between: then it reads them again, as before). Anything else (off, look-only, a failed batch): stmt.first().
   */
  firstWithSwitches<T = Record<string, unknown>>(stmt: D1PreparedStatement): Promise<T | null>;
  /**
   * Zip 143: firstWithSwitches with more reads in the SAME trip (a player's 5 second check: the group row, the switch rows and which player
   * this phone picked, one trip instead of three). Each extra read is SENT as `send` (it cannot know the first row yet, so it picks that row
   * with a subquery) and kept for the question the code ASKS later, word for word, which only the first row can name (`asked(row)`; null
   * keeps nothing). `keep(sent, row)` turns what was sent into that question's answer, or undefined to keep nothing (it checks the sent read
   * picked the very same row). Kept exactly like a prefetch answer: handed out once, thrown away at any write, used only while the switch is on for the
   * request. Whenever firstWithSwitches would not batch (off, look-only, switch rows already read), it is exactly firstWithSwitches.
   */
  firstWithSwitchesAnd<T = Record<string, unknown>>(stmt: D1PreparedStatement, extras: ExtraRead<T>[]): Promise<T | null>;
  /**
   * Zip 144: a read that must come before anything else the request reads or writes (the Second Chance switch a tap reads before it runs,
   * server/secondChance.ts tapWatch), sent INSIDE the request's first trip instead of a trip of its own. It rides the sign-in or group trip
   * (firstWithSwitches / firstWithSwitchesAnd); if the request's first database call is anything else, it is read on its own just before that
   * call, so it is still read before everything else, exactly as before. null when it cannot ride (off, look-only): then the caller reads it
   * itself, as before.
   */
  rideFirst<T = Record<string, unknown>>(sql: string, values: unknown[]): Promise<T | null> | null;
  /**
   * Zip 144: more reads for the player's group trip (server/auth.ts groupWithPhone), given the SQL that picks the group's id and its values (the
   * plain address or the private link). A tap names the game it is for before it knows the group: the game's row then rides that same trip.
   * Used by the next groupWithPhone of the request only (then forgotten); nothing when off.
   */
  alsoInGroupTrip(build: (idSql: string, values: unknown[]) => ExtraRead<any>): void;
  /** Zip 144: what alsoInGroupTrip queued (handed out once). */
  takeGroupTripExtras(idSql: string, values: unknown[]): ExtraRead<any>[];
  /**
   * Zip 144: the database itself, for work sent off to run beside the request (a Telegram alert: its own rate rows and its last-sent mark). Its
   * reads and writes then go straight to the database and never make the request forget the answers it read early (as if that work had run a
   * moment later, which it may always have).
   */
  direct(): D1Database;
}

/** Zip 143: one extra read for firstWithSwitchesAnd. */
export interface ExtraRead<T> {
  kind: 'first' | 'all';
  send: { sql: string; values: unknown[] };
  asked: (row: T | null) => { sql: string; values: unknown[] } | null;
  /** Optional: the answer as it was sent, turned into the answer the asked question would get, or undefined to keep nothing. */
  keep?: (sent: unknown, row: T | null) => unknown;
}

/**
 * The request's database (see the top of this file). `mode`:
 *  - 'fast': the switch is on for this request (the private test link, or tests).
 *  - 'decide': the kill switch allows it, the Settings row is not known yet. The first switch question of the request is answered
 *    from the read of all switch rows (one trip, like the one question it replaces); that read also says whether the Settings row is
 *    on. On: 'fast' from then on. Off: every later call goes straight to the database, exactly as today (no trip added).
 */
export function fewerQueriesDb(inner: D1Database, mode: 'fast' | 'decide'): FewerQueriesDb {
  let state: 'fast' | 'decide' | 'plain' = mode;
  const lookOnly = (inner as { pretend?: boolean }).pretend === true;
  let known: Switches | null = null;
  // Off for this request: the one read that decided it still answers the Zip 12 rows themselves (`speed_...`), so these new
  // switches add no trip to main's count. Forgotten at any write to task_log and once the answer is sent.
  let speedKnown: Switches | null = null;
  const speedAnswer = (values: unknown[]): { x: 1 } | null | undefined => {
    const [groupId, task] = values as [string, string];
    // (The Zip 13 rows and Zip 14's Game day card row too: they are answered by the same read, so they add no trip either.)
    if (!speedKnown || typeof task !== 'string' || !(task.startsWith('speed_') || ZIP13_TASKS.has(task) || task === GAME_DAY_CARD.task || task === SECOND_CHANCE.task || task === UNPAID_NUDGE.task || task === AFTER_GAME_CARD.task || task === ERROR_ALERTS.task || task === TOTALS_REFRESH.task || task === VENUE_ALERT.task || task === SPENT_TOTALS.task || task === BOOKING_HOURS.task || task === ACTING_OTHERS.task || task === PLAYERS_SHEET_REDO.task || task === CHECKIN_PAY_LINE.task || task === EXTENDED_TIME.task || task === TAP_GUARD_FIX.task || task === MONEY_NOTE.task || task === GUEST_SPOT.task || task === HOME_SCREEN_TIP.task || task === GAME_DAY_TEXT.task || task === CHRISTMAS_SKIN.task || task === CHRISTMAS_SKIN.meTask || task === CHRISTMAS_SKIN.meOnTask || task === TOURNAMENTS.task || task === QUICK.task || task === COURTRESERVE_SYNC.task || task === ALERTS_CLEANUP.task || task === VENMO_AUTO_PAID_TASK)) return undefined;
    return speedKnown.get(String(groupId))?.has(task) ? { x: 1 } : null;
  };
  // Answers sent early (prefetch), one per question that will ask for it: each is handed out once, as is (no copy). A read the
  // screen asks twice was listed twice, and only that second one is a copy. Anything not sent early goes to the database.
  const memo = new Map<string, unknown[]>();
  // Goes up on every write: an answer that set off before a write is never kept (or used for the switches) after it.
  let generation = 0;
  // Zip 68: the switch rows read together with the sign-in check (firstWithSwitches), waiting for the first switch question. Only good for
  // the generation it was read in (a write after it means the question reads them again, as before).
  let primed: { rows: { group_id: string; task: string }[]; generation: number } | null = null;
  // Zip 144: reads waiting to ride the request's first trip (rideFirst), and the group trip's extra reads (alsoInGroupTrip).
  let riders: { stmt: D1PreparedStatement; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
  let groupExtras: ((idSql: string, values: unknown[]) => ExtraRead<any>)[] = [];
  /** Riders still waiting when the request's first call is not a sign-in or group trip: read now, before that call (one trip, as before). */
  const flushRiders = async (): Promise<void> => {
    const list = riders;
    riders = [];
    if (list.length === 0) return;
    const res = list.length === 1 ? null : await inner.batch(list.map((r) => r.stmt)).catch(() => null);
    if (res && res.length === list.length) {
      list.forEach((r, i) => r.resolve((res[i].results ?? [])[0] ?? null));
      return;
    }
    for (const r of list) await r.stmt.first().then(r.resolve, r.reject);
  };
  const forget = () => {
    generation++;
    known = null;
    primed = null;
    memo.clear();
  };
  const keyOf = (kind: string, sql: string, values: unknown[]) => `${kind}\u0000${sql}\u0000${JSON.stringify(values)}`;
  /** The early answer for this question if one is waiting (taken: it is never handed out twice), else undefined. */
  const take = (key: string): unknown => {
    const list = memo.get(key);
    if (!list) return undefined;
    const value = list.shift();
    if (list.length === 0) memo.delete(key);
    return value;
  };
  const remembered = <T>(kind: string, sql: string, values: unknown[], load: () => Promise<T>): Promise<T> => {
    if (state !== 'fast' || memo.size === 0) return load();
    const key = keyOf(kind, sql, values);
    if (!memo.has(key)) return load();
    return Promise.resolve(take(key) as T);
  };
  const writeDone = <T>(p: Promise<T>): Promise<T> => {
    forget();
    return state === 'fast' ? p.finally(forget) : p;
  };

  class Stmt implements D1PreparedStatement {
    constructor(
      readonly inner: D1PreparedStatement,
      readonly sql: string,
      readonly read: boolean,
      readonly values: unknown[] = [],
    ) {}
    bind(...values: unknown[]): D1PreparedStatement {
      return new Stmt(this.inner.bind(...values), this.sql, this.read, values);
    }
    first<T = Record<string, unknown>>(): Promise<T | null> {
      if (riders.length) return flushRiders().then(() => this.first<T>());
      // Off for this request (or the answer was sent): the database's own call, untouched (not even an extra wait).
      if (state === 'plain') {
        this.plainWrite();
        const own = this.sql === SWITCH_READ && this.values.length === 2 ? speedAnswer(this.values) : undefined;
        return own === undefined ? this.inner.first<T>() : Promise.resolve(own as T | null);
      }
      return this.firstOn<T>();
    }
    private async firstOn<T>(): Promise<T | null> {
      if (!this.read) return writeDone(this.inner.first<T>());
      if (this.values.length === 2 && (this.sql === SWITCH_READ || norm(this.sql) === SWITCH_READ_NORM)) {
        const [groupId, task] = this.values as [string, string];
        if (!known) {
          // Zip 68: read already, in the sign-in check's trip (and nothing wrote since): the same rows, no trip.
          const early = primed && primed.generation === generation ? primed.rows : null;
          primed = null;
          const startedAt = generation;
          const rows = early
            ? { results: early }
            : await inner
                .prepare(ALL_SWITCHES_READ)
                .all<{ group_id: string; task: string }>()
                .catch(() => null);
          // A failed read (no task_log table yet), or something wrote while it was being read: ask the question itself, as today.
          if (!rows || generation !== startedAt || (state as string) === 'plain') {
            if (state === 'decide') state = 'plain';
            return this.inner.first<T>();
          }
          known = switchesFrom(rows.results);
          if (state === 'decide') state = known.get(String(groupId))?.has(SPEED_FEWER_QUERIES_TASK) ? 'fast' : 'plain';
          // Off: this one question was answered by the read that replaced it; from here on, everything as today.
          if (state === 'plain') {
            const answer = known.get(String(groupId))?.has(String(task));
            speedKnown = known;
            known = null;
            return (answer ? { x: 1 } : null) as T | null;
          }
        }
        return (known.get(String(groupId))?.has(String(task)) ? { x: 1 } : null) as T | null;
      }
      return remembered('first', this.sql, this.values, () => this.inner.first<T>());
    }
    /** Off: a write to task_log prepared before the decision still forgets the Zip 12 rows. */
    private plainWrite() {
      if (!this.read && speedKnown && this.sql.includes('task_log')) speedKnown = null;
    }
    all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      if (riders.length) return flushRiders().then(() => this.all<T>());
      if (state === 'plain') {
        this.plainWrite();
        return this.inner.all<T>();
      }
      if (!this.read) return writeDone(this.inner.all<T>());
      return remembered('all', this.sql, this.values, () => this.inner.all<T>());
    }
    run(): Promise<D1Result> {
      if (riders.length) return flushRiders().then(() => this.run());
      if (state === 'plain') this.plainWrite();
      if (state === 'plain' || this.read) return this.inner.run();
      return writeDone(this.inner.run());
    }
  }

  const db: FewerQueriesDb & { pretend?: true } = {
    prepare: (sql: string) => {
      if (state === 'plain') {
        // Off: the database's own statement, except the switch question while the Zip 12 rows are known.
        if (speedKnown) {
          if (sql === SWITCH_READ) return new Stmt(inner.prepare(sql), sql, true);
          // A write to task_log (a switch flipped) forgets them; the next question goes to the database, as today.
          if (sql.includes('task_log') && !isReadSql(sql)) speedKnown = null;
        }
        return inner.prepare(sql);
      }
      return new Stmt(inner.prepare(sql), sql, isReadSql(sql));
    },
    batch: (statements: D1PreparedStatement[]): Promise<D1Result[]> => {
      if (riders.length) return flushRiders().then(() => db.batch(statements));
      const plain = statements.map((s) => (s instanceof Stmt ? s.inner : s));
      if (state === 'plain') {
        if (speedKnown && statements.some((s) => s instanceof Stmt && !s.read && s.sql.includes('task_log'))) speedKnown = null;
        return inner.batch(plain);
      }
      const reads = statements.every((s) => s instanceof Stmt && s.read);
      if (!reads) return writeDone(inner.batch(plain));
      // A batch of reads that a prefetch already answered (the change stamp): every answer from it, no trip.
      if (state === 'fast' && memo.size > 0) {
        const keys = (statements as Stmt[]).map((s) => keyOf('all', s.sql, s.values));
        // Every statement needs its own early answer (a read listed twice in the batch needs two).
        const need = new Map<string, number>();
        for (const k of keys) need.set(k, (need.get(k) ?? 0) + 1);
        if ([...need].every(([k, n]) => (memo.get(k)?.length ?? 0) >= n)) return Promise.resolve(keys.map((k) => take(k) as D1Result));
      }
      return inner.batch(plain);
    },
    finish: () => {
      state = 'plain';
      speedKnown = null;
      forget();
      groupExtras = [];
      // A rider no call took (the request read nothing at all): read now, nothing was written before it.
      const left = riders;
      riders = [];
      for (const r of left) r.stmt.first().then(r.resolve, r.reject);
    },
    rideFirst: <T>(sql: string, values: unknown[]): Promise<T | null> | null => {
      if (state === 'plain' || lookOnly) return null;
      return new Promise<T | null>((resolve, reject) => riders.push({ stmt: inner.prepare(sql).bind(...values), resolve: resolve as (v: unknown) => void, reject }));
    },
    alsoInGroupTrip: (build) => {
      if (state !== 'plain' && !lookOnly) groupExtras.push(build);
    },
    direct: () => inner,
    takeGroupTripExtras: (idSql, values) => {
      const list = groupExtras;
      groupExtras = [];
      return list.map((b) => b(idSql, values));
    },
    isFast: () => state === 'fast' && !lookOnly,
    firstWithSwitches: async <T>(stmt: D1PreparedStatement): Promise<T | null> => {
      if (state === 'plain' || lookOnly || known || primed || !(stmt instanceof Stmt) || !stmt.read) return stmt.first<T>();
      // Zip 144: reads waiting to ride the first trip go in it too (after the two, so their places never move).
      const ride = riders;
      riders = [];
      const startedAt = generation;
      const results = await inner.batch([stmt.inner, inner.prepare(ALL_SWITCHES_READ), ...ride.map((r) => r.stmt)]).catch(() => null);
      // A failed batch (no task_log table yet): the riders and the check on their own, and the switch rows later on their own, exactly as before.
      if (!results || results.length !== 2 + ride.length) {
        riders = [...ride, ...riders];
        return stmt.first<T>();
      }
      ride.forEach((r, i) => r.resolve((results[2 + i].results ?? [])[0] ?? null));
      if (generation === startedAt && (state as string) !== 'plain') primed = { rows: (results[1].results ?? []) as { group_id: string; task: string }[], generation };
      return ((results[0].results ?? [])[0] ?? null) as T | null;
    },
    firstWithSwitchesAnd: async <T>(stmt: D1PreparedStatement, extras: ExtraRead<T>[]): Promise<T | null> => {
      if (extras.length === 0 || state === 'plain' || lookOnly || !(stmt instanceof Stmt) || !stmt.read || !extras.every((e) => isReadSql(e.send.sql))) {
        return db.firstWithSwitches<T>(stmt);
      }
      // Zip 144: the switch rows already read (and nothing written since): the extras still ride with the first read, without them.
      const sw = !known && !primed;
      const at = sw ? 2 : 1;
      const ride = riders;
      riders = [];
      const startedAt = generation;
      const results = await inner
        .batch([stmt.inner, ...(sw ? [inner.prepare(ALL_SWITCHES_READ)] : []), ...extras.map((e) => inner.prepare(e.send.sql).bind(...e.send.values)), ...ride.map((r) => r.stmt)])
        .catch(() => null);
      // A failed batch (a database without task_log yet): the riders and the first read on their own, as before.
      if (!results || results.length !== at + extras.length + ride.length) {
        riders = [...ride, ...riders];
        return stmt.first<T>();
      }
      ride.forEach((r, i) => r.resolve((results[at + extras.length + i].results ?? [])[0] ?? null));
      const row = ((results[0].results ?? [])[0] ?? null) as T | null;
      if (generation === startedAt && (state as string) !== 'plain') {
        if (sw) primed = { rows: (results[1].results ?? []) as { group_id: string; task: string }[], generation };
        extras.forEach((e, i) => {
          const ask = e.asked(row);
          if (!ask) return;
          const res = results[at + i];
          const sent = e.kind === 'first' ? (res.results[0] ?? null) : { results: res.results, meta: res.meta };
          const value = e.keep ? e.keep(sent, row) : sent;
          if (value === undefined) return;
          const key = keyOf(e.kind, ask.sql, ask.values);
          memo.set(key, [...(memo.get(key) ?? []), value]);
        });
      }
      return row;
    },
    readRiders: async () => {
      if (riders.length) await flushRiders();
    },
    narrow: (from, to, keep) => {
      const wide = state === 'fast' ? (memo.get(keyOf('all', from.sql, from.values))?.[0] as { results: any[]; meta: unknown } | undefined) : undefined;
      if (!wide) return false;
      const key = keyOf('all', to.sql, to.values);
      if (!memo.has(key)) memo.set(key, [structuredClone({ results: wide.results.filter(keep), meta: wide.meta })]);
      return true;
    },
    prefetch: async (reads) => {
      if (riders.length) await flushRiders();
      // Not on a look-only database ("Pretend it's...", the read-only PIN): their batches are not plain reads (server/pretend.ts).
      if (state !== 'fast' || lookOnly) return;
      // One entry per distinct read; `uses`: how many times the screen will ask it (listed that many times).
      const todo = new Map<string, { kind: 'first' | 'all'; sql: string; values: unknown[]; uses: number }>();
      for (const r of reads) {
        if (!isReadSql(r.sql)) continue;
        const key = keyOf(r.kind, r.sql, r.values);
        if (memo.has(key)) continue;
        const t = todo.get(key);
        if (t) t.uses++;
        else todo.set(key, { ...r, uses: 1 });
      }
      if (todo.size === 0) return;
      const list = [...todo.entries()];
      const startedAt = generation;
      const results = await inner.batch(list.map(([, r]) => inner.prepare(r.sql).bind(...r.values))).catch(() => null);
      // A failed batch, or a write meanwhile: keep nothing (each read then goes to the database on its own, as today).
      if (!results || results.length !== list.length || state !== 'fast' || generation !== startedAt) return;
      list.forEach(([key, r], i) => {
        const res = results[i];
        const value = r.kind === 'first' ? (res.results[0] ?? null) : { results: res.results, meta: res.meta };
        // The first use gets the answer itself; only a read asked again gets its own copy (so one use can never change another's).
        memo.set(key, [value, ...Array.from({ length: r.uses - 1 }, () => structuredClone(value))]);
      });
    },
  };
  // "Pretend it's..." and the read-only PIN mark their databases (server/pretend.ts isPretend): keep the mark.
  if ((inner as { pretend?: boolean }).pretend === true) db.pretend = true;
  return db;
}

/** Tests only: `globalThis.__PB_SPEED_FORCE = true` turns SPEED_FEWER_QUERIES on for every request (tests/setup-speed.ts). Never set on Cloudflare. */
const forced = () => (globalThis as { __PB_SPEED_FORCE?: boolean }).__PB_SPEED_FORCE === true;

/**
 * SPEED_FEWER_QUERIES for this request: puts the wrapped database on the context unless the kill switch says "off" (then nothing
 * changes at all). Deciding costs no extra trip (see fewerQueriesDb 'decide'). Any phone may use the private test link: it changes
 * no answer, only how many times the database is asked.
 */
export function withFewerQueries(ctx: Ctx): { ctx: Ctx; db: FewerQueriesDb | null } {
  if (!forced() && !speedAllowed(ctx.env.SPEED_FEWER_QUERIES)) return { ctx, db: null };
  const header = (ctx.req.headers.get(SPEED_QUERIES_HEADER) ?? '').toLowerCase() === 'on';
  const db = fewerQueriesDb(ctx.db, header || forced() ? 'fast' : 'decide');
  return { ctx: { ...ctx, db, env: { ...ctx.env, DB: db } }, db };
}

/** The request's SPEED_FEWER_QUERIES database, if any (for prefetch; it does nothing unless the switch is on for the request). */
export function asFewer(db: D1Database): FewerQueriesDb | null {
  const d = db as Partial<FewerQueriesDb>;
  return typeof d.prefetch === 'function' ? (db as FewerQueriesDb) : null;
}
export const fewerDb = (ctx: Ctx) => asFewer(ctx.db);

async function forAll(db: D1Database, groupId: string, task: string): Promise<boolean> {
  const row = await db.prepare(SWITCH_READ).bind(groupId, task).first().catch(() => null);
  return !!row;
}

async function setForAll(db: D1Database, groupId: string, task: string, on: boolean, nowIso: string): Promise<void> {
  await db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, task).run();
  if (on) {
    await db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, task, nowIso).run();
  }
}

async function onFor(ctx: Ctx, groupId: string, flag: string | undefined, header: string, task: string): Promise<boolean> {
  if (!speedAllowed(flag)) return false;
  if ((ctx.req.headers.get(header) ?? '').toLowerCase() === 'on') return true;
  return forAll(ctx.db, groupId, task);
}

export const fewerQueriesForAll = (db: D1Database, groupId: string) => forAll(db, groupId, SPEED_FEWER_QUERIES_TASK);
export const setFewerQueriesForAll = (db: D1Database, groupId: string, v: boolean, nowIso: string) => setForAll(db, groupId, SPEED_FEWER_QUERIES_TASK, v, nowIso);

export const directLoadForAll = (db: D1Database, groupId: string) => forAll(db, groupId, SPEED_DIRECT_LOAD_TASK);
export const setDirectLoadForAll = (db: D1Database, groupId: string, v: boolean, nowIso: string) => setForAll(db, groupId, SPEED_DIRECT_LOAD_TASK, v, nowIso);
/** SPEED_DIRECT_LOAD for this phone: the answer rides on /api/status and /api/group, and the page remembers it for its next open. */
export const directLoadFor = (ctx: Ctx, groupId: string) => onFor(ctx, groupId, ctx.env.SPEED_DIRECT_LOAD, DIRECT_LOAD_HEADER, SPEED_DIRECT_LOAD_TASK);

export const lastScreenForAll = (db: D1Database, groupId: string) => forAll(db, groupId, SPEED_LAST_SCREEN_TASK);
export const setLastScreenForAll = (db: D1Database, groupId: string, v: boolean, nowIso: string) => setForAll(db, groupId, SPEED_LAST_SCREEN_TASK, v, nowIso);
/** SPEED_LAST_SCREEN for this phone: rides on /api/group; the page saves a copy only while it says yes, and throws it away when it says no. */
export const lastScreenFor = (ctx: Ctx, groupId: string) => onFor(ctx, groupId, ctx.env.SPEED_LAST_SCREEN, LAST_SCREEN_HEADER, SPEED_LAST_SCREEN_TASK);

export const lastScreenAdminForAll = (db: D1Database, groupId: string) => forAll(db, groupId, SPEED_LAST_SCREEN_ADMIN_TASK);
export const setLastScreenAdminForAll = (db: D1Database, groupId: string, v: boolean, nowIso: string) => setForAll(db, groupId, SPEED_LAST_SCREEN_ADMIN_TASK, v, nowIso);
/**
 * Zip 12 step C, "Instant admin" (SPEED_LAST_SCREEN_ADMIN) for this organizer phone: rides on the dashboard answer. The organizer's phone keeps a
 * copy of its dashboard while it says yes (src/lastAdmin.ts) and throws it away when it says no. Never for the read-only PIN (the page checks).
 */
export const lastScreenAdminFor = (ctx: Ctx, groupId: string) => onFor(ctx, groupId, ctx.env.SPEED_LAST_SCREEN_ADMIN, LAST_SCREEN_ADMIN_HEADER, SPEED_LAST_SCREEN_ADMIN_TASK);

/** Both dashboard flags of Instant admin from one read of its row: on for this phone (kill switch, header or row) and the row itself. Off: {}. */
export async function lastScreenAdminFlags(ctx: Ctx, groupId: string): Promise<{ lastScreenAdmin?: true; speedLastScreenAdminForAll?: true }> {
  const row = await lastScreenAdminForAll(ctx.db, groupId);
  const header = (ctx.req.headers.get(LAST_SCREEN_ADMIN_HEADER) ?? '').toLowerCase() === 'on';
  const forPhone = speedAllowed(ctx.env.SPEED_LAST_SCREEN_ADMIN) && (header || row);
  return { ...(forPhone ? { lastScreenAdmin: true as const } : {}), ...(row ? { speedLastScreenAdminForAll: true as const } : {}) };
}
