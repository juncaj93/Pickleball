// Zip 195 (part C): when a player leaves an Americano night, their games still to play are off, and the others in those games lose a game too.
// So the organizer is offered rounds to add (the same "Add a round" as on a fast night; nothing is added by itself), one after the other, until
// the games lost are made up and everyone left has played about the same, or the court time is used up. Pure: server/americanoDay.ts calls it.
import type { GameTo } from './tournamentPlan';
import { PACE_FLOOR } from './smartPacing';
import { END_BUFFER, ROUND_MINUTES } from './tournamentPlan';

/** One game of the night as this file sees it. */
export interface LeftGame {
  players: readonly string[];
  playTo: number;
  /** Off because somebody left. */
  off: boolean;
  /** It has a score. */
  done: boolean;
  /** Minutes it has been on a court so far (null: not on one). */
  onCourt: number | null;
  /** Minutes it took, once scored (null: not known). */
  took: number | null;
  /** Added after somebody left. */
  added: boolean;
}

/** Another round is worth it: a game lost is not made up yet, or the round makes the numbers of games more even. */
export function leftWants(games: readonly LeftGame[], still: readonly string[], places: number): boolean {
  if (still.length < 4) return false;
  const lost = games.filter((g) => g.off).length;
  if (!lost) return false;
  if (lost > games.filter((g) => g.added && !g.off).length) return true;
  const each = still.map((id) => games.filter((g) => !g.off && g.players.includes(id)).length);
  const max = Math.max(...each);
  const behind = each.filter((n) => n < max).length;
  return max - Math.min(...each) >= 2 || (behind > 0 && behind >= places);
}

const table = (playTo: number) => ROUND_MINUTES[playTo as GameTo] ?? ROUND_MINUTES[11];

/** Minutes from now until the last game is over: each court takes the first game in order whose four players are free. */
export function leftMinutes(games: readonly LeftGame[], extra: readonly { players: readonly string[]; playTo: number }[], courts: number): number {
  const over = games.filter((g) => g.done && !g.off && g.took !== null);
  // No game counts as faster than the fastest night (a first game played without the warm-up would).
  const floor = PACE_FLOOR / ROUND_MINUTES[11];
  const scale = over.length ? over.reduce((s, g) => s + Math.max(g.took!, table(g.playTo) * floor), 0) / over.reduce((s, g) => s + table(g.playTo), 0) : 1;
  const open = games.filter((g) => !g.done && !g.off);
  const on = open.filter((g) => g.onCourt !== null);
  const wait = [
    ...open.filter((g) => g.onCourt === null).map((g) => ({ players: g.players, minutes: table(g.playTo) * scale })),
    // An added game counts at the table's time at least, like every added round (shared/smartPacing.ts).
    ...extra.map((g) => ({ players: g.players, minutes: table(g.playTo) * Math.max(1, scale) })),
  ];
  const court = Array.from({ length: Math.max(1, courts) }, (_, i) => (on[i] ? Math.max(0, table(on[i].playTo) * scale - on[i].onCourt!) : 0));
  const free = new Map<string, number>();
  on.forEach((g, i) => g.players.forEach((p) => free.set(p, court[i] ?? 0)));
  while (wait.length) {
    // The game that can start first (the earlier one in the night's order on a tie), never before an earlier game of one of its players.
    const c = court.indexOf(Math.min(...court));
    let best = 0;
    let at = Infinity;
    const seen = new Set<string>();
    wait.forEach((g, i) => {
      const start = g.players.some((p) => seen.has(p)) ? Infinity : Math.max(court[c], ...g.players.map((p) => free.get(p) ?? 0));
      g.players.forEach((p) => seen.add(p));
      if (start < at) [best, at] = [i, start];
    });
    const [g] = wait.splice(best, 1);
    court[c] = at + g.minutes;
    for (const p of g.players) free.set(p, court[c]);
  }
  return Math.max(...court);
}

/** The night still ends in time with it: the end the plan aims at. */
export const leftFits = (nowMin: number, minutes: number, endMin: number): boolean => nowMin + minutes <= endMin - END_BUFFER;
