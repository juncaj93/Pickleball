// Zip 130 (🎾130.overachiever): the Overachiever award, a hidden prize for the player who beats what their rating predicts. Organizer and server
// only (the player download never imports it: players get the winner's line from the server, and only after the reveal).
//
// The math (Alex, final):
//   1. A player's rating is their level for that tournament (the level that counts: the organizer's when set, else their own pick; the same value
//      the team balancing reads, server/americanoDay.ts levelsOf), in hundredths (300 = 3.0). A player with no level counts as the median of the
//      rated players; nobody rated: everyone the same.
//   2. A team's rating is the average of its two partners'.
//   3. Expected margin = 24 x (team rating gap), but never more than 5 points either way: the higher rated team is expected to win by that many
//      points, and a bigger gap does not raise it past 5. Fixed at 24 with a limit of 5 (Zip 156, from Alex), never re-fitted.
//   4. A team's surplus for a game = actual margin minus expected margin (from that team's side; the other team gets the negative), capped at
//      +/-8 points for scoring.
//   5. Partners split it 50/50 on equal ratings; otherwise the LOWER rated partner gets 70% and the higher 30% (wins and losses alike).
//   6. A player's score is the AVERAGE of their shares over the games they played with a final score. Sit-outs add nothing.
//   7. Winner: the highest score; then the higher total of points scored in the night; then the LOWER rated player; still tied: they share.
//
// Exact arithmetic: with team sums in hundredths (sumA = levelA1 + levelA2), the unlimited expected margin is 3 x (sumA - sumB) / 25 points
// (24 per 1.0 of gap), limited to +/-5, so 25 x surplus is a whole number and a share (x 0.7, 0.5 or 0.3) is a whole number of 1/250 points. Scores are compared by cross multiplying (no rounding), so a
// tie is a real tie.

/**
 * The switch (Settings > Feature switches > "Overachiever award", ships OFF): off, nothing anywhere (no default, no row, no money, End pays
 * nothing new; an award End already recorded still shows in History). The private link (/admin?overachiever=on) shows the Prizes row and the
 * Standings list on that organizer phone only; money and End follow the Settings row alone.
 */
export const OVERACHIEVER = { task: 'overachiever_on', header: 'X-Overachiever', link: 'overachiever', name: 'Overachiever award' } as const;

/** Points of margin expected per 1.0 of team rating gap. */
export const EXPECT_PER_LEVEL = 24;
/** The expected margin never counts for more than this many points either way, however big the rating gap (Zip 156). */
export const EXPECT_LIMIT = 5;
/** A game's surplus counts at most this many points either way. */
export const SURPLUS_CAP = 8;
/** Americano starts with a $7 award; Locked doubles and Pick your partner start with none (off). */
export const OVER_DEFAULT_CENTS = 700;

/** One game with a final score: the two sides' players and their points. */
export interface OverGame {
  a: readonly string[];
  b: readonly string[];
  scoreA: number;
  scoreB: number;
}

/** One player's line: games played (with a final score), the share total in 1/250 points, the points their side scored, the rating used. */
export interface OverRow {
  id: string;
  games: number;
  units: number;
  points: number;
  level: number;
}

/** 1 point = 250 units. */
export const UNITS = 250;

/** The average points above expected per game (a number, for words). 0 games: 0. */
export const avgOf = (r: Pick<OverRow, 'units' | 'games'>): number => (r.games ? r.units / UNITS / r.games : 0);

/** "+4.2", "−1.3", "0.0" (one decimal, a real minus sign). */
export function avgWords(avg: number): string {
  const v = Math.round(avg * 10) / 10;
  if (v === 0) return '0.0';
  return v > 0 ? `+${v.toFixed(1)}` : `−${(-v).toFixed(1)}`;
}

/** The reason line under the award: "Beat expectations by 4.2 points per game." */
export function reasonWords(avg: number): string {
  const v = Math.round(avg * 10) / 10;
  if (v > 0) return `Beat expectations by ${v.toFixed(1)} points per game.`;
  if (v === 0) return 'Matched expectations.';
  return 'Came closest to expectations.';
}

/** The median of the rated levels (rounded to a whole hundredth), or 300 when nobody is rated. */
function medianOf(levels: number[]): number {
  if (!levels.length) return 300;
  const s = [...levels].sort((x, y) => x - y);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

const okLevel = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const okScore = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

/**
 * A team's surplus for a game in 1/25 points, capped. `sumUs` and `sumThem`: the two partners' levels added (hundredths); `margin`: our points
 * minus theirs. Expected margin (points) = clamp(24 x (sumUs - sumThem) / 200, -5, +5) = clamp(3 x (sumUs - sumThem) / 25, -5, +5).
 */
export function surplus25(sumUs: number, sumThem: number, margin: number): number {
  // Whole numbers only while EXPECT_PER_LEVEL is a multiple of 8 (its fixed value is 24: "fixed at 24 with a limit of 5"); a test pins it.
  const lim = EXPECT_LIMIT * 25;
  const expected = Math.max(-lim, Math.min(lim, (EXPECT_PER_LEVEL / 8) * (sumUs - sumThem)));
  const raw = 25 * margin - expected;
  const cap = SURPLUS_CAP * 25;
  return Math.max(-cap, Math.min(cap, raw));
}

/** Each partner's share of the team surplus (in 1/250 points): equal 50/50, else the lower rated 70% and the higher 30%. */
export function shares250(levelX: number, levelY: number, s25: number): [number, number] {
  if (levelX === levelY) return [5 * s25, 5 * s25];
  return levelX < levelY ? [7 * s25, 3 * s25] : [3 * s25, 7 * s25];
}

/**
 * Every player's line, best first. `games`: the games with a final score (anything else is skipped here too). `levels`: each player's level in
 * hundredths (null or missing: the median of the rated players). `players`: everyone to list, also with no game yet (they come last). Ties in the
 * order keep `players` order.
 */
export function overTable(games: readonly OverGame[], levels: ReadonlyMap<string, number | null | undefined>, players: readonly string[] = []): OverRow[] {
  const rated = [...levels.values()].filter(okLevel);
  const median = medianOf(rated);
  const levelOf = (id: string) => {
    const l = levels.get(id);
    return okLevel(l) ? l : median;
  };
  const rows = new Map<string, OverRow>();
  const row = (id: string) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { id, games: 0, units: 0, points: 0, level: levelOf(id) }));
    return r;
  };
  for (const id of players) row(id);
  for (const g of games) {
    if (g.a.length !== 2 || g.b.length !== 2 || !okScore(g.scoreA) || !okScore(g.scoreB) || g.scoreA === g.scoreB) continue;
    const sumA = levelOf(g.a[0]) + levelOf(g.a[1]);
    const sumB = levelOf(g.b[0]) + levelOf(g.b[1]);
    const sA = surplus25(sumA, sumB, g.scoreA - g.scoreB);
    for (const [side, s25, pts] of [
      [g.a, sA, g.scoreA],
      [g.b, -sA, g.scoreB],
    ] as const) {
      const [x, y] = shares250(levelOf(side[0]), levelOf(side[1]), s25);
      for (const [id, share] of [
        [side[0], x],
        [side[1], y],
      ] as const) {
        const r = row(id);
        r.games++;
        r.units += share;
        r.points += pts;
      }
    }
  }
  const order = [...players, ...[...rows.keys()].filter((id) => !players.includes(id))];
  return order.map((id) => rows.get(id)!).sort(compareRows);
}

/** Best first: played before not played; the higher average (exact); the more points scored; the LOWER rated. 0 when tied on all three. */
export function compareRows(x: OverRow, y: OverRow): number {
  if (!x.games || !y.games) return (y.games ? 1 : 0) - (x.games ? 1 : 0);
  const byAvg = y.units * x.games - x.units * y.games;
  if (byAvg !== 0) return byAvg;
  if (y.points !== x.points) return y.points - x.points;
  return x.level - y.level;
}

/**
 * The winners: every player tied with the top row on all the tie rules (usually one). None before any game has a score. `skip`: the organizer
 * (Alex, round 2: when he is on top he is skipped and the next player wins). `left`: Zip 195, Americano players who left early (never suggested).
 */
export function overWinners(table: readonly OverRow[], skip?: string | null, left?: ReadonlySet<string>): OverRow[] {
  const rows = table.filter((r) => r.id !== skip && !left?.has(r.id));
  const top = rows[0];
  if (!top || !top.games) return [];
  return rows.filter((r) => r.games > 0 && compareRows(r, top) === 0);
}

/** A shared prize, split in whole cents (the first names get the odd cents). */
export function splitCents(cents: number, n: number): number[] {
  if (n <= 0) return [];
  const each = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => each + (i < cents - each * n ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------------------------------
// The amount and the record End keeps: no migration. Both live in the tournament's award settings JSON (tournaments.award_pick), next to the
// prize boxes: {"prizes": {..., "over": 700}} (the amount Alex saved; missing = the style's default) and {"overWon": {...}} (written by End).
// ---------------------------------------------------------------------------------------------------------------------

function json(awardPick: string | null | undefined): Record<string, unknown> | null {
  if (!awardPick) return null;
  try {
    const v = JSON.parse(awardPick);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const okCents = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 20_000 && x % 100 === 0;

/** The amount Alex saved (cents; 0 = off), or null when he never set it (the style's default applies). */
export function overSavedOf(awardPick: string | null | undefined): number | null {
  const p = json(awardPick)?.prizes;
  const o = p && typeof p === 'object' ? (p as Record<string, unknown>).over : undefined;
  return okCents(o) ? o : null;
}

/** The award in force: the saved amount, else $7 on an Americano night (Pick your partner and Locked doubles: none). 0 = off. */
export const overCentsFor = (saved: number | null | undefined, style: 'doubles' | 'americano', partner = false): number =>
  typeof saved === 'number' ? saved : style === 'americano' && !partner ? OVER_DEFAULT_CENTS : 0;

/** award_pick with the amount written in (everything else kept). */
export function withOver(awardPick: string | null | undefined, cents: number): string {
  const v = json(awardPick) ?? {};
  const p = v.prizes && typeof v.prizes === 'object' && !Array.isArray(v.prizes) ? (v.prizes as Record<string, unknown>) : {};
  return JSON.stringify({ ...v, prizes: { ...p, over: cents } });
}

/** What End recorded: the amount, each winner (name and credit; the organizer's is 0) and their average. */
export interface OverWon {
  cents: number;
  avg: number;
  games: number;
  /** Each winner's own average above expected, one decimal (Zip 130 round 4; missing on older records: `avg` then, the same number). */
  winners: { id: string; name: string; cents: number; avg?: number }[];
}

/** The Overachiever's number as players see it: one decimal, always with a sign ("+3.4"). */
export const overAvgWords = (avg: number) => `${avg >= 0 ? '+' : '−'}${Math.abs(avg).toFixed(1)}`;

export function overWonOf(awardPick: string | null | undefined): OverWon | null {
  const w = json(awardPick)?.overWon as OverWon | undefined;
  if (!w || typeof w !== 'object' || !okCents(w.cents) || !Array.isArray(w.winners) || !w.winners.length) return null;
  const winners = w.winners
    .filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string' && Number.isInteger(x.cents))
    .map((x) => (typeof x.avg === 'number' && Number.isFinite(x.avg) ? x : { id: x.id, name: x.name, cents: x.cents }));
  return winners.length ? { cents: w.cents, avg: Number(w.avg) || 0, games: Number(w.games) || 0, winners } : null;
}

/**
 * Round 2 (Finalize): the organizer's own choice in Edit awards, a player's id or 'none' (nobody gets it). Null: not changed (the computed
 * winner). It is what End pays and records.
 */
export function overPickOf(awardPick: string | null | undefined): string | null {
  const p = json(awardPick)?.overPick;
  return typeof p === 'string' && p ? p : null;
}

/** award_pick with the organizer's choice written in (null takes it out: the computed winner again). */
export function withOverPick(awardPick: string | null | undefined, pick: string | null): string {
  const { overPick: _drop, ...rest } = json(awardPick) ?? {};
  void _drop;
  return JSON.stringify(pick ? { ...rest, overPick: pick } : rest);
}

/**
 * Round 2 (Alex: "a player who swapped in only gets credit for the games they played"): Locked doubles' Player left > Swap in changes the team
 * row in place, so each swap is written down here (the seat, who left, who came in, when). A game with a result from before the swap counts for
 * the player who left, not the one who came in.
 */
export interface OverSwap {
  seat: number;
  out: string;
  in: string;
  at: string;
  /** The team's games already on a court or done at the swap (they count for the player who left). Older swaps: by time. */
  before?: number[];
}

export function overSwapsOf(awardPick: string | null | undefined): OverSwap[] {
  const list = json(awardPick)?.overSwaps;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (x): x is OverSwap =>
      !!x &&
      typeof x === 'object' &&
      Number.isInteger(x.seat) &&
      typeof x.out === 'string' &&
      typeof x.in === 'string' &&
      typeof x.at === 'string' &&
      (x.before === undefined || (Array.isArray(x.before) && x.before.every((n: unknown) => Number.isInteger(n)))),
  );
}

export function withOverSwap(awardPick: string | null | undefined, swap: OverSwap): string {
  const v = json(awardPick) ?? {};
  return JSON.stringify({ ...v, overSwaps: [...overSwapsOf(awardPick), swap] });
}

/** Who really played a game for a team: the team's players now, with every swap made after the game undone (latest first). */
export function playedBy(seat: number, now: readonly string[], gameAt: string, swaps: readonly OverSwap[], gameNum?: number): string[] {
  let ids = [...now];
  for (const s of [...swaps].sort((x, y) => y.at.localeCompare(x.at))) {
    if (s.seat !== seat) continue;
    // After the swap: the game was not yet on a court (or, an older swap, it got its first answer after it).
    const after = Array.isArray(s.before) && gameNum !== undefined ? !s.before.includes(gameNum) : s.at <= gameAt;
    if (after) continue;
    ids = ids.map((id) => (id === s.in ? s.out : id));
  }
  return ids;
}

export function withOverWon(awardPick: string | null | undefined, won: OverWon): string {
  return JSON.stringify({ ...(json(awardPick) ?? {}), overWon: won });
}

/** "Vic" / "Vic and Wren" / "Vic, Wren and Zoe". */
export function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
