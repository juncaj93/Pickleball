// Zip 127 (🎾127.five levels): the ONE rewrite Alex asked for when the seven levels became five. Pure: the script (scripts/zip127-rewrite.ts)
// reads the rows, this plans the changes and writes the SQL, and the tests run the same functions on a real database.
//
// What changes (and nothing else; no money, no who-is-in, no scores, no results other than the level):
//   1. THE SNAPSHOT: each player's LATEST finalized level (tournament_results, the row History > Skills shows last and Sign up starts on). The
//      players Alex named get his level; everyone else snaps to the nearest of the five (a tie goes up). Written as the organizer's level
//      (approved_level), so their own old pick stays on record. Older tournaments are never touched.
//   2. OPEN SIGN-UPS (a tournament not ended and not canceled): the level picked (picked_level) and the organizer's level (approved_level, when
//      set): Alex's list, else the nearest of the five. Also the player's FIRST pick in that tournament's level history (tournament_level_history,
//      set_by 'player'): a sign-up after a back out reads that row, not the sign-up's, so it gets the same level (review: else a re-sign-up would
//      put back the old pick, snapped, over Alex's level).
//   3. RECS (players.rec_level): any value not on the five snaps to the nearest (migration 0033 already did this; here only for safety). Alex's
//      list is NOT used for a Rec: a Rec is a recommendation for NEXT time (Armen's 3.4 Rec becomes 3.5, the level Alex wants to recommend him).
// Run twice, it changes nothing the second time. Names are matched exactly (trimmed); the report prints names and levels only.
import { isLevel, levelShort, snapLevel } from './tournament';

/** Alex's list (Dec 4, 2026): the December snapshot's new levels, by name. */
export const ZIP127_LIST: Readonly<Record<string, number>> = {
  Alex: 350,
  Alec: 350,
  Mitchel: 350,
  Peter: 350,
  Ryan: 350,
  Julian: 350,
  Brandon: 300,
  Nathan: 300,
  Armen: 300,
  Joe: 250,
};

/** One player's latest finalized level (the snapshot row). */
export interface SnapshotRow {
  resultId: string;
  name: string;
  tournament: string;
  date: string;
  picked: number | null;
  approved: number | null;
}
/** One sign-up of a tournament still open. */
export interface SignupLevelRow {
  signupId: string;
  name: string;
  tournament: string;
  picked: number;
  approved: number | null;
  /** The player's first pick in this tournament's level history (what a sign-up after a back out reads), or null. */
  firstId?: string | null;
  first?: number | null;
}
export interface RecRow {
  playerId: string;
  name: string;
  rec: number;
}

export interface RewriteChange {
  kind: 'snapshot' | 'signup' | 'rec';
  name: string;
  /** The tournament (snapshot, sign-up) or '' (Rec). */
  where: string;
  old: number;
  new: number;
  /** true: Alex's list; false: the nearest of the five. */
  listed: boolean;
}

export interface RewritePlan {
  changes: RewriteChange[];
  sql: string[];
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const target = (name: string, old: number, list: Readonly<Record<string, number>>): { level: number; listed: boolean } => {
  const n = list[name.trim()];
  return typeof n === 'number' && isLevel(n) ? { level: n, listed: true } : { level: snapLevel(old), listed: false };
};

/** The changes and their SQL (each UPDATE guarded by the value it read, so a row that moved since is left alone). */
export function rewritePlan(
  snapshot: readonly SnapshotRow[],
  signups: readonly SignupLevelRow[],
  recs: readonly RecRow[],
  list: Readonly<Record<string, number>> = ZIP127_LIST,
): RewritePlan {
  const changes: RewriteChange[] = [];
  const sql: string[] = [];
  for (const r of snapshot) {
    const old = r.approved ?? r.picked;
    if (old === null) continue;
    const t = target(r.name, old, list);
    if (t.level === old) continue;
    changes.push({ kind: 'snapshot', name: r.name, where: `${r.tournament} (${r.date})`, old, new: t.level, listed: t.listed });
    sql.push(
      `UPDATE tournament_results SET approved_level = ${t.level} WHERE id = ${q(r.resultId)} AND COALESCE(approved_level, picked_level) = ${old};`,
    );
  }
  for (const s of signups) {
    const tp = target(s.name, s.picked, list);
    const ta = s.approved === null ? null : target(s.name, s.approved, list);
    const pickMoves = tp.level !== s.picked;
    const approvedMoves = ta !== null && ta.level !== s.approved;
    // The first pick follows the sign-up's new level when Alex listed the name; otherwise its own nearest (what a re-sign-up already snaps to).
    const hasFirst = typeof s.first === 'number' && !!s.firstId;
    const firstTo = hasFirst ? (tp.listed ? tp.level : snapLevel(s.first!)) : null;
    const firstMoves = hasFirst && firstTo !== s.first;
    if (firstMoves)
      sql.push(`UPDATE tournament_level_history SET level = ${firstTo} WHERE id = ${q(s.firstId!)} AND set_by = 'player' AND level = ${s.first};`);
    if (!pickMoves && !approvedMoves) {
      if (firstMoves) changes.push({ kind: 'signup', name: s.name, where: `${s.tournament}, first pick`, old: s.first!, new: firstTo!, listed: tp.listed });
      continue;
    }
    const old = s.approved ?? s.picked;
    const now = ta?.level ?? tp.level;
    changes.push({ kind: 'signup', name: s.name, where: s.tournament, old, new: now, listed: (ta ?? tp).listed });
    const sets = [pickMoves ? `picked_level = ${tp.level}` : '', approvedMoves ? `approved_level = ${ta!.level}` : ''].filter(Boolean).join(', ');
    sql.push(
      `UPDATE tournament_signups SET ${sets} WHERE id = ${q(s.signupId)} AND picked_level = ${s.picked} AND approved_level IS ${s.approved === null ? 'NULL' : s.approved};`,
    );
  }
  for (const r of recs) {
    if (isLevel(r.rec)) continue;
    const n = snapLevel(r.rec);
    changes.push({ kind: 'rec', name: r.name, where: '', old: r.rec, new: n, listed: false });
    sql.push(`UPDATE players SET rec_level = ${n} WHERE id = ${q(r.playerId)} AND rec_level = ${r.rec};`);
  }
  return { changes, sql };
}

/** Names on Alex's list that the database does not have (a typo, or someone not active): the report says so. */
export function missingNames(names: readonly string[], list: Readonly<Record<string, number>> = ZIP127_LIST): string[] {
  const have = new Set(names.map((n) => n.trim()));
  return Object.keys(list).filter((n) => !have.has(n));
}

/** The before and after list for the report: "Julian, 3.2, 3.5 (list)". */
export const changeLine = (c: RewriteChange): string =>
  `${c.kind === 'snapshot' ? '' : c.kind === 'signup' ? `[sign-up ${c.where}] ` : '[Rec] '}${c.name}, ${levelShort(c.old)}, ${levelShort(c.new)}${c.listed ? '' : ' (nearest)'}`;

// The reads (one group). SNAPSHOT: each active player's latest ended tournament with a level, not hidden (History > Skills' own rule).
export const SNAPSHOT_SQL = (groupId: string) => `SELECT r.id AS resultId, p.display_name AS name, t.name AS tournament, t.final_date AS date,
       r.picked_level AS picked, r.approved_level AS approved
  FROM players p JOIN tournament_results r ON r.id = (
    SELECT r1.id FROM tournament_results r1 JOIN tournaments t1 ON t1.id = r1.tournament_id
     WHERE r1.player_id = p.id AND t1.group_id = p.group_id AND t1.status = 'ended' AND t1.final_date IS NOT NULL
       AND COALESCE(r1.approved_level, r1.picked_level) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM task_log h WHERE h.session_id IS NULL AND h.task = 'tournament_hidden:' || t1.id AND h.kind IN ('mark', 'sent') AND h.kind = 'mark')
     ORDER BY t1.final_date DESC, t1.ended_at DESC, t1.id DESC LIMIT 1)
  JOIN tournaments t ON t.id = r.tournament_id
 WHERE p.group_id = ${q(groupId)} AND p.is_active = 1
 ORDER BY p.display_name`;
export const SIGNUPS_SQL = (groupId: string) => `SELECT s.id AS signupId, p.display_name AS name, t.name AS tournament, s.picked_level AS picked, s.approved_level AS approved,
       h.id AS firstId, h.level AS first
  FROM tournament_signups s JOIN tournaments t ON t.id = s.tournament_id JOIN players p ON p.id = s.player_id
  LEFT JOIN tournament_level_history h ON h.id = (SELECT h1.id FROM tournament_level_history h1 WHERE h1.tournament_id = s.tournament_id
       AND h1.player_id = s.player_id AND h1.set_by = 'player' ORDER BY h1.created_at, h1.rowid LIMIT 1)
 WHERE t.group_id = ${q(groupId)} AND t.status NOT IN ('ended', 'canceled')
 ORDER BY t.name, p.display_name`;
export const RECS_SQL = (groupId: string) =>
  `SELECT id AS playerId, display_name AS name, rec_level AS rec FROM players WHERE group_id = ${q(groupId)} AND rec_level IS NOT NULL ORDER BY display_name`;
export const PLAYER_NAMES_SQL = (groupId: string) => `SELECT display_name AS name FROM players WHERE group_id = ${q(groupId)} AND is_active = 1 ORDER BY display_name`;
