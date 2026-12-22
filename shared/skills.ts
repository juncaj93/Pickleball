// Zip 79 (🎾79.results skills), part 2: History > Skills (organizer only; pictures skills/04 and 05). Every player's FINALIZED level per ended
// tournament (tournament_results: the organizer's level when he changed it, else the player's own pick), and what the screens work out from it:
// Most improved (top 3, last 12 months, latest minus first, 2 or more tournaments, positive only), the Levels table (the last 3 tournament dates,
// each cell green when higher than that player's level before it, orange when lower, gray when the same; Current; Change over 12 months) and one
// player's trend (the sheet). Levels are hundredths as stored (275 = 2.7); every change is worked out on the numbers players see (3.4 - 2.7 =
// +0.7), so a 2.7 never makes a "+0.65". Pure functions, so the screen and the tests share them. Players never see any of it.
import { recDiffers } from './levelCheck';
import { LEVELS, levelShort } from './tournament';

/** GET /api/admin/skills. */
export interface SkillsView {
  /** Today, Eastern, 'YYYY-MM-DD' (the 12 months count back from here). */
  today: string;
  /** Every ended tournament (not hidden), oldest first. */
  tournaments: { id: string; name: string; date: string }[];
  /** Every active player with at least one finalized level, each level oldest first. Zip 126: `rec`, their one recommended level (null: none;
   *  missing from a server before Zip 126). */
  players: { id: string; name: string; rec?: number | null; levels: { tournamentId: string; date: string; level: number }[] }[];
  /** Zip 152: the upcoming (open) tournament and each signed-up player's level (null: no tournament is open; missing from an older server). */
  upcoming?: { id: string; name: string; levels: { playerId: string; level: number }[] } | null;
  /** Zip 152: Recs of players who have no finalized level (they are not in `players`), by player id. */
  recs?: Record<string, number>;
}

/** Zip 152: the column heading that is sorted (PLAYER, GP, the level columns, CHG). Zip 79's 'level' / 'improved' / 'name' keys keep their rules. */
export type SkillsSort = 'level' | 'improved' | 'name' | 'gp';

/** 350 -> 3.5, 400 -> 4.0; an old value keeps its number (275 -> 2.7, 360 -> 3.6, 320 -> 3.2). */
export const levelNum = (v: number): number => Number(levelShort(v));
/** A change in tenths, rounded (no 0.30000000000000004). */
const tenths = (x: number): number => Math.round(x * 10) / 10;
/** "+0.7", "−0.3", "same". */
export function changeText(d: number): string {
  if (d === 0) return 'same';
  return `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}`;
}
export type Tone = 'up' | 'down' | 'same';
export const toneOf = (d: number): Tone => (d > 0 ? 'up' : d < 0 ? 'down' : 'same');

/** The day a year before `today` ('YYYY-MM-DD'). */
export function yearBefore(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const x = new Date(Date.UTC(y - 1, m - 1, d));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`;
}
/** "12/03/26" and "12/03". */
export const dateLong = (d: string): string => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(2, 4)}`;
export const dateShort = (d: string): string => `${d.slice(5, 7)}/${d.slice(8, 10)}`;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** "AUG" for '2026-08-03'. */
export const monthCaps = (d: string): string => MONTHS[Number(d.slice(5, 7)) - 1] ?? d;
/**
 * Zip 93 (Alex): the Skills dates show the month only, in caps ("AUG"). When two of `dates` (one player's entries, or the table's columns)
 * share a month, those show the day too ("AUG 3", "AUG 24"); the others stay "AUG". Returns the label for one of those dates.
 */
export function skillsDates(dates: readonly string[]): (d: string) => string {
  // The same month of the same year (Aug 2025 and Aug 2026 are two months, each "AUG" alone).
  const count = new Map<string, number>();
  for (const d of new Set(dates)) count.set(d.slice(0, 7), (count.get(d.slice(0, 7)) ?? 0) + 1);
  return (d: string) => ((count.get(d.slice(0, 7)) ?? 0) > 1 ? `${monthCaps(d)} ${Number(d.slice(8, 10))}` : monthCaps(d));
}

type Player = SkillsView['players'][number];
const recent = (p: Player, today: string) => p.levels.filter((l) => l.date >= yearBefore(today) && l.date <= today);

/** Latest minus first over the last 12 months (0 with fewer than 2 there). */
export function change12(p: Player, today: string): number {
  const r = recent(p, today);
  if (r.length < 2) return 0;
  return tenths(levelNum(r[r.length - 1].level) - levelNum(r[0].level));
}

export interface ImprovedRow {
  id: string;
  name: string;
  from: number;
  to: number;
  change: number;
}

/** Most improved: top 3 over the last 12 months, 2 or more tournaments there, positive only (empty: the card hides). */
export function mostImproved(v: SkillsView): ImprovedRow[] {
  return v.players
    .map((p) => {
      const r = recent(p, v.today);
      if (r.length < 2) return null;
      const change = change12(p, v.today);
      return change > 0 ? { id: p.id, name: p.name, from: r[0].level, to: r[r.length - 1].level, change } : null;
    })
    .filter((x): x is ImprovedRow => x !== null)
    .sort((a, b) => b.change - a.change || levelNum(b.to) - levelNum(a.to) || a.name.localeCompare(b.name))
    .slice(0, 3);
}

export interface LevelCell {
  /** Null: did not play that one (a dash). */
  level: number | null;
  tone: Tone;
  /** Zip 126: this is the player's LATEST level (black text; every earlier cell is gray). */
  latest: boolean;
}
/** Zip 126: the Rec cell. 'none': a dash. 'same': the latest level again (plain). 'differs': higher or lower than the latest level (blue). */
export type RecTone = 'none' | 'same' | 'differs';
export interface LevelRow {
  id: string;
  name: string;
  /** Zip 152: games played, all time (the dashboard's players[].played; 0 until the screen fills it in). */
  gp: number;
  /** Zip 152: the level they signed up with for the upcoming tournament (null: not signed up, or none open) and how it compares to their latest. */
  next: number | null;
  nextTone: Tone;
  cells: LevelCell[];
  /** Their latest level (the Current column until Zip 126; still the Level sort). */
  current: number;
  change: number;
  /** Zip 126: their one recommended level (null: none). */
  rec: number | null;
  recTone: RecTone;
}

/** Zip 155: History > Skills GP = games played all time plus 1 for every finalized tournament the player played in (each tournament counted once). */
export const gpWithTournaments = (played: number, levels: { tournamentId: string }[] | undefined): number => played + new Set((levels ?? []).map((l) => l.tournamentId)).size;

/** Zip 126: the Rec cell's look (shared/levelCheck.ts recDiffers is the same rule the player's RECOMMENDED tag uses). */
export const recToneOf = (rec: number | null | undefined, latest: number): RecTone => (typeof rec !== 'number' ? 'none' : recDiffers(rec, latest) ? 'differs' : 'same');

/**
 * The Levels table, oldest column first, and one row per player who played in the last 12 months, sorted. Zip 126 (Alex): every tournament of
 * the last 12 months is a column (until Zip 126, the last 3, plus Current; Current is gone: the newest column is the latest level). The table
 * slides sideways with the Player column pinned and opens scrolled to its right edge (the newest columns and Rec first).
 */
export function levelsTable(v: SkillsView, sort: SkillsSort, gpOf?: (id: string) => number): { columns: { id: string; date: string }[]; rows: LevelRow[] } {
  const from = yearBefore(v.today);
  const columns = v.tournaments.filter((t) => t.date >= from && t.date <= v.today).map((t) => ({ id: t.id, date: t.date }));
  const nextOf = new Map((v.upcoming?.levels ?? []).map((l) => [l.playerId, l.level]));
  const rows = v.players
    .filter((p) => recent(p, v.today).length > 0)
    .map((p): LevelRow => {
      const cells = columns.map((c): LevelCell => {
        const i = p.levels.findIndex((l) => l.tournamentId === c.id);
        if (i < 0) return { level: null, tone: 'same', latest: false };
        const level = p.levels[i].level;
        const before = i > 0 ? p.levels[i - 1].level : null;
        return { level, tone: before === null ? 'same' : toneOf(tenths(levelNum(level) - levelNum(before))), latest: i === p.levels.length - 1 };
      });
      const current = p.levels[p.levels.length - 1].level;
      const rec = typeof p.rec === 'number' ? p.rec : null;
      return { id: p.id, name: p.name, gp: gpOf?.(p.id) ?? 0, next: nextOf.get(p.id) ?? null, nextTone: nextOf.has(p.id) ? toneOf(tenths(levelNum(nextOf.get(p.id) as number) - levelNum(current))) : 'same', cells, current, change: change12(p, v.today), rec, recTone: recToneOf(rec, current) };
    });
  return { columns, rows: sortRows(rows, sort) };
}

/** Sorts the Levels table's rows in place. Zip 177: the screen sorts the players with no tournament history in the same one list. */
export function sortRows(rows: LevelRow[], sort: SkillsSort): LevelRow[] {
  const byName = (a: LevelRow, b: LevelRow) => a.name.localeCompare(b.name);
  return rows.sort(
    sort === 'name'
      ? byName
      : sort === 'gp'
        ? (a, b) => b.gp - a.gp || byName(a, b)
        : sort === 'improved'
        ? (a, b) => b.change - a.change || levelNum(b.current) - levelNum(a.current) || byName(a, b)
        : (a, b) => levelNum(b.current) - levelNum(a.current) || b.change - a.change || byName(a, b),
  );
}

/** Whole months between two dates ('YYYY-MM-DD'), at least 1. */
export function monthsBetween(from: string, to: string): number {
  const days = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
  return Math.max(1, Math.round(days / 30.44));
}

export interface Trend {
  current: number;
  /** "+0.7 past 3mo" (null: one tournament in the last 12 months, nothing to compare). */
  pill: { text: string; tone: Tone } | null;
  /** The chart: the last 12 months' points, oldest first. */
  points: { date: string; level: number }[];
  /** Every tournament, newest first, with the change from the one before (none on the first). */
  list: { date: string; level: number; change: number | null }[];
}

/** One player's sheet (picture 05). */
export function trendOf(p: Player, today: string): Trend {
  const r = recent(p, today);
  const points = (r.length ? r : p.levels.slice(-1)).map((l) => ({ date: l.date, level: l.level }));
  const d = change12(p, today);
  const pill = r.length >= 2 ? { text: `${changeText(d)} past ${monthsBetween(r[0].date, r[r.length - 1].date)}mo`, tone: toneOf(d) } : null;
  const list = p.levels
    .map((l, i) => ({ date: l.date, level: l.level, change: i === 0 ? null : tenths(levelNum(l.level) - levelNum(p.levels[i - 1].level)) }))
    .reverse();
  return { current: p.levels[p.levels.length - 1].level, pill, points, list };
}

/** The chart's y axis, bottom to top: the five levels, evenly spaced ("4.0" on top; Zip 127). An old value (3.2) sits between its steps. */
export const CHART_LEVELS = LEVELS.map((l) => ({ value: l.value, label: l.label }));
/** A level's step on the y axis (0 = 2.0); a value between steps sits between them. */
export function levelStep(v: number): number {
  const i = LEVELS.findIndex((l) => l.value === v);
  if (i >= 0) return i;
  const n = levelNum(v);
  for (let k = 0; k < LEVELS.length - 1; k++) {
    const a = levelNum(LEVELS[k].value);
    const b = levelNum(LEVELS[k + 1].value);
    if (n >= a && n <= b) return k + (n - a) / (b - a);
  }
  return n < levelNum(LEVELS[0].value) ? 0 : LEVELS.length - 1;
}
