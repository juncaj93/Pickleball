// Zip 139 (🎾139.ppg, Alex Dec 8): every Americano board shows ONE number per row, points per game ("11.0 PPG"), and no win-loss record.
// The ranking is unchanged (Zip 135, shared/americanoSchedule.ts pointsTable): points per game first (the same order as total points when
// everyone played the same number of games), then point differential per game, then win percentage (the same order as wins when game counts
// are equal).
//
// A row that a tiebreaker separated from a neighbor gets one small second line saying why: the point differential per game ("+1.2 diff") when
// the differential split them, else the wins ("3 wins"; "75% wins" when the board's game counts differ, since the rule then compares win
// percentage). Rows level on all three get no line. What counts as tied is what the screen shows: two neighbors showing the same PPG.
// When their real values differ in a later decimal, those rows show more decimals ("10.33" and "10.25") instead, so the order is always
// explained by a number on the screen. Rows nobody tied with show no extra line.
//
// Small and pure on purpose: the server builds every board's rows with it (the organizer's Standings sheet, the End card, the reveal, the
// results board, History), so the screens only draw two strings.

/** One row as the board ranks it: total points, games played, point differential (points scored minus points against), wins. */
export interface PpgSource {
  points: number;
  played: number;
  diff: number;
  wins: number;
  /** Left the night: shown at the end with no place, never compared with a neighbor. */
  out?: boolean;
}

/** What a row shows: "11.0" (the screens add "PPG") and, only when a tiebreaker split it from a neighbor, the small line. */
export interface PpgShown {
  ppg: string;
  tie?: string;
}

/** The most decimals a number grows to while two neighbors still look the same. */
const MAX_DEC = 3;

/** a/n compared with b/m as exact fractions (no rounding): 30 in 3 games equals 20 in 2. No games is 0 per game. */
const sameRate = (a: number, n: number, b: number, m: number): boolean => (n > 0 ? a : 0) * (m || 1) === (m > 0 ? b : 0) * (n || 1);
const rate = (x: number, n: number): number => (n > 0 ? x / n : 0);

/** "11.0" with `dec` decimals (never "-0.0"). */
export function fixed(x: number, dec: number): string {
  const s = x.toFixed(dec);
  return /^-0\.?0*$/.test(s) ? s.slice(1) : s;
}

/** "+1.2", "−0.5" (the site's minus sign, as "−4 pts"), "0.0". */
export function signed(x: number, dec: number): string {
  const s = fixed(Math.abs(x), dec);
  if (Number(s) === 0) return s;
  return x > 0 ? `+${s}` : `−${s}`;
}

/**
 * The shown numbers for a board, rows in the board's order. Neighbors are the rows next to each other among the rows with a place (a row that
 * left the night is skipped). Decimals grow (up to 3) while two neighbors show the same number for different real values.
 */
export function ppgLines(rows: readonly PpgSource[]): PpgShown[] {
  const placed = rows.map((r, i) => (r.out ? -1 : i)).filter((i) => i >= 0);
  const pairs: [number, number][] = [];
  for (let k = 1; k < placed.length; k++) pairs.push([placed[k - 1], placed[k]]);
  const ppg = (i: number) => rate(rows[i].points, rows[i].played);
  const dpg = (i: number) => rate(rows[i].diff, rows[i].played);
  const samePpg = (i: number, j: number) => sameRate(rows[i].points, rows[i].played, rows[j].points, rows[j].played);
  const sameDiff = (i: number, j: number) => sameRate(rows[i].diff, rows[i].played, rows[j].diff, rows[j].played);

  // Decimals: grow a pair that looks equal but is not; equal neighbors always share their decimals (so "10.33" never sits next to "10.3").
  const grow = (dec: number[], value: (i: number) => number, same: (i: number, j: number) => boolean, only: readonly [number, number][]) => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const [i, j] of only) {
        const d = Math.max(dec[i], dec[j]);
        const m = Math.min(dec[i], dec[j]);
        if (!same(i, j) && fixed(value(i), d) === fixed(value(j), d) && d < MAX_DEC) {
          dec[i] = dec[j] = d + 1;
          changed = true;
        } else if (!same(i, j) && m < d && fixed(value(i), m) === fixed(value(j), m)) {
          // Fresh review: a neighbor grown by the row on its other side ("10.80") next to one still at fewer decimals ("10.8") reads the
          // same (or out of order); the pair shares the larger count ("10.80" and "10.75").
          dec[i] = dec[j] = d;
          changed = true;
        } else if (same(i, j) && dec[i] !== dec[j]) {
          dec[i] = dec[j] = d;
          changed = true;
        }
      }
    }
  };
  const dec = rows.map(() => 1);
  grow(dec, ppg, samePpg, pairs);
  const shown = rows.map((_, i) => fixed(ppg(i), dec[i]));

  // Tied on the screen (the same PPG shown): the differential split them, else the wins did (or nothing did: the night's "Tied").
  const tied = pairs.filter(([i, j]) => shown[i] === shown[j]);
  const sameShare = (i: number, j: number) => sameRate(rows[i].wins, rows[i].played, rows[j].wins, rows[j].played);
  const byDiff = tied.filter(([i, j]) => !sameDiff(i, j));
  // Level on all three (fresh review): no line, since nothing split them (the night's "Tied" covers it at the end).
  const byWins = tied.filter(([i, j]) => sameDiff(i, j) && !sameShare(i, j));
  const ddec = rows.map(() => 1);
  grow(ddec, dpg, sameDiff, byDiff);
  const diffOn = new Set(byDiff.flat());
  const winsOn = new Set(byWins.flat());
  // "3 wins" when the pair played the same number of games, else (Alex, Zip 139) the win percentage the rule compares: "75% wins". A
  // percentage that rounds the same for two different shares gets one decimal ("66.7% wins").
  // One format for the whole board (fresh review: a row tied both ways read "3 wins" next to "75% wins"): the percentage whenever the placed
  // players' game counts differ, the plain count when everyone played the same number.
  const unevenBoard = new Set(placed.map((i) => rows[i].played)).size > 1;
  const winsShare = new Set(unevenBoard ? byWins.flat() : []);
  const pct = (i: number) => (rows[i].played > 0 ? (100 * rows[i].wins) / rows[i].played : 0);
  const pdec = rows.map(() => 0);
  grow(pdec, pct, sameShare, byWins.filter(([i, j]) => winsShare.has(i) && winsShare.has(j)));
  return rows.map((r, i) => {
    const parts: string[] = [];
    if (diffOn.has(i)) parts.push(`${signed(dpg(i), ddec[i])} diff`);
    if (winsOn.has(i)) parts.push(winsShare.has(i) ? `${fixed(pct(i), pdec[i])}% wins` : `${r.wins} ${r.wins === 1 ? 'win' : 'wins'}`);
    return parts.length ? { ppg: shown[i], tie: parts.join(' · ') } : { ppg: shown[i] };
  });
}

/** Screen readers: "11.0 points per game". */
export const ppgLabel = (ppg: string): string => `${ppg} points per game`;
