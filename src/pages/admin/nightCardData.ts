// Zip 88 (🎾88.rolling courts), pictures 1 to 3: the organizer's ONE night card, worked out from the day views the dashboard already sends (no
// browser code here, so the unit tests load it). Both styles give the same model: the round bars, one box per court, the "1 of 2 in" pill and
// who sits now.
//   Bars: done green; the lowest round still being played outlined green; a later round already started early purple (rolling courts).
//   Locked doubles: its pool rounds, then a wider FINAL bar (groups nights: SEMIS then FINAL).
//   Boxes: the game on each court now (Playing), or, while a court waits, the last game it finished (Done). The round pill (RD3 green, RD4
//   purple when it started early; Final / 3rd place / Semifinal / Game A in the green style) and the target (Play to 11 quiet, anything else
//   a yellow pill).
import type { AdminDayGame, AdminDayView, AdminRoundsView, CourtNow, LateView } from '../../../shared/tournament';
import { startMsOf } from '../../../shared/tournamentTickets';

export type BarState = 'done' | 'now' | 'early' | 'later';

export interface NightBar {
  key: string;
  /** "RD1", "SEMIS", "FINAL". */
  label: string;
  state: BarState;
  /** The schedule rounds it holds (a tap opens the first one in All rounds). */
  rounds: number[];
  /** The FINAL bar on a Locked doubles night without groups is wider. */
  wide?: true;
}

export interface NightBox {
  num: number;
  court: number;
  /** "Court 1", or the venue's "Court 9". */
  where: string;
  playTo: number;
  pill: { text: string; tone: 'green' | 'purple' };
  /** Zip 119: 'waiting': a free court's game held for a late team or player (gray, "Starts when they arrive"). */
  status: 'playing' | 'done' | 'waiting';
  a: string;
  b: string;
  scoreA: number | null;
  scoreB: number | null;
  winner: 'a' | 'b' | null;
  /** Zip 89: a best of 3 Final's box: each game's score so far, side a first ("G1 11–7 · G2 9–11"). */
  series?: string;
}

export interface NightModel {
  kind: 'americano' | 'doubles';
  /** "Americano · 10 players". */
  style: string;
  bars: NightBar[];
  boxes: NightBox[];
  /** Scores in among the games shown on the courts now ("1 of 2 in"). */
  inCount: number;
  sitting: string[];
  /** Zip 119: each team (or player) running late now ("Parker + Quinn", the 15 minute nudge), and who can be marked. */
  late: { unit: string; label: string; nudge?: string }[];
  lateChoices: { unit: string; label: string }[];
  /** Every game of the night is in (the boxes give way to Reveal standings / End tournament). */
  allIn: boolean;
}

/** The night is on (or about to be): from 30 minutes before the real start (the organizer's night screens, the week row hides). */
export function nightOnAt(t: { finalDate: string | null; startSet?: boolean; start: number; startedEarly?: string }, nowIso: string, tz: string): boolean {
  if (!t.finalDate || !t.startSet) return false;
  // Zip 88: Start now was tapped: the night is on from that moment.
  if (t.startedEarly && Date.parse(nowIso) >= Date.parse(t.startedEarly)) return true;
  return Date.parse(nowIso) >= startMsOf(t.finalDate, t.start, tz) - 30 * 60_000;
}

/** The bars' states from each bar's games: [done, any started]. The first bar not done is "now"; a later one with a started game is "early". */
function barStates(groups: { done: boolean; started: boolean }[]): BarState[] {
  const now = groups.findIndex((g) => !g.done);
  return groups.map((g, i) => (g.done ? 'done' : i === now ? 'now' : g.started ? 'early' : 'later'));
}

/** Pictures 1 to 3: a two-word name as "Christopher V." on the card (first name and the last name's initial), so a box never breaks a word. */
export const cardName = (name: string): string => {
  const parts = name.trim().split(/\s+/);
  return parts.length < 2 ? name.trim() : `${parts[0]}\u00a0${parts[parts.length - 1][0]}.`;
};
const pairOf = (names: readonly string[]) => names.map(cardName).join(' + ');

const players = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`;
const whereOf = (court: number, numbers: number[] | null) => `Court ${numbers?.[court - 1] ?? court}`;
/** The box for each court: the game on it now, else (Zip 119) the held game waiting for a late team, else the last game it finished. */
const shownOn = (courts: CourtNow[] | undefined) =>
  (courts ?? [])
    .map((c) => ({ court: c.court, num: c.num ?? c.waiting ?? c.last, playing: c.num !== null, waiting: c.num === null && c.waiting != null }))
    .filter((c): c is { court: number; num: number; playing: boolean; waiting: boolean } => c.num !== null);
/** Zip 119: Running late as the card shows it (names as on the boxes: "Christopher V."). */
const lateOf = (late: LateView | undefined) => ({
  late: (late?.now ?? []).map((x) => ({ unit: x.unit, label: pairOf(x.players), ...(x.nudge ? { nudge: x.nudge } : {}) })),
  lateChoices: (late?.choices ?? []).map((x) => ({ unit: x.unit, label: pairOf(x.players) })),
});

export function americanoNightModel(r: AdminRoundsView): NightModel {
  const rounds = [...new Set(r.games.map((g) => g.round))].sort((a, b) => a - b);
  const isIn = (s: string) => s === 'done' || s === 'skipped';
  const states = barStates(rounds.map((n) => {
    const list = r.games.filter((g) => g.round === n);
    return { done: list.every((g) => isIn(g.status)), started: list.some((g) => g.status === 'playing' || g.status === 'done') };
  }));
  const bars: NightBar[] = rounds.map((n, i) => ({ key: `r${n}`, label: `RD${n}`, state: states[i], rounds: [n] }));
  const nowRound = rounds[states.indexOf('now')] ?? Infinity;
  const boxes: NightBox[] = shownOn(r.courtsNow).map(({ court, num, waiting }) => {
    const g = r.games.find((x) => x.num === num)!;
    const scored = g.scoreA !== null && g.scoreB !== null;
    return {
      num,
      court,
      where: whereOf(court, r.courtNumbers),
      playTo: g.playTo,
      pill: { text: `RD${g.round}`, tone: g.round > nowRound ? 'purple' : 'green' },
      // A score cleared on a waiting court's last game: it needs one (Score), it is not in.
      status: waiting ? 'waiting' : !isIn(g.status) ? 'playing' : 'done',
      a: pairOf(g.a.names),
      b: pairOf(g.b.names),
      scoreA: g.scoreA,
      scoreB: g.scoreB,
      winner: scored ? (g.scoreA! > g.scoreB! ? 'a' : 'b') : null,
    };
  });
  return {
    kind: 'americano',
    style: `Americano · ${players(r.players.filter((p) => !p.left).length)}`,
    bars,
    boxes,
    inCount: boxes.filter((b) => b.status === 'done').length,
    // Zip 119 (picture 3): the players of a game that waits for a late player are waiting, not sitting.
    sitting: notWaiting(r.sittingNow, r.courtsNow, (num) => {
      const g = r.games.find((x) => x.num === num);
      return g ? [...g.a.names, ...g.b.names] : [];
    }),
    ...lateOf(r.late),
    allIn: r.games.length > 0 && r.games.every((g) => isIn(g.status)),
  };
}

/** The names sitting now, on the card, less the players of a game that waits on a court (Zip 119: they are waiting for a late player). */
function notWaiting(sitting: readonly string[] | undefined, courts: readonly { waiting?: number }[] | undefined, playersOf: (num: number) => readonly string[] | undefined): string[] {
  const held = new Set((courts ?? []).flatMap((c) => (c.waiting != null ? (playersOf(c.waiting) ?? []) : [])));
  return (sitting ?? []).filter((n) => !held.has(n)).map(cardName);
}

const PLAYOFF_PILL: Record<string, string> = { semi: 'Semifinal', final: 'Final', third: '3rd place' };

export function doublesNightModel(d: AdminDayView, partner = false): NightModel {
  const done = (g: AdminDayGame) => !!g.winner || g.skipped;
  const pool = d.games.filter((g) => g.stage === 'pool');
  const rounds = [...new Set(pool.map((g) => g.round))].sort((a, b) => a - b);
  const semis = d.games.filter((g) => g.stage === 'semi');
  const finals = d.games.filter((g) => g.stage === 'final' || g.stage === 'third');
  const ties = d.games.filter((g) => g.stage === 'tie');
  // A tie's Game A / B belongs to the first playoff bar (it decides who plays there).
  const groups: { key: string; label: string; games: AdminDayGame[]; wide?: true }[] = [
    ...rounds.map((n) => ({ key: `r${n}`, label: `RD${n}`, games: pool.filter((g) => g.round === n) })),
    ...(semis.length ? [{ key: 'semi', label: 'SEMIS', games: [...ties, ...semis] }] : []),
    ...(finals.length ? [{ key: 'final', label: 'FINAL', games: semis.length ? finals : [...ties, ...finals], ...(semis.length ? {} : { wide: true as const }) }] : []),
  ];
  const states = barStates(groups.map((x) => ({ done: x.games.every(done), started: x.games.some((g) => !!g.started || !!g.winner) })));
  const bars: NightBar[] = groups.map((x, i) => ({ key: x.key, label: x.label, state: states[i], rounds: [...new Set(x.games.map((g) => g.round))].sort((a, b) => a - b), ...(x.wide ? { wide: true as const } : {}) }));
  const nowIndex = states.indexOf('now');
  const boxes: NightBox[] = shownOn(d.courtsNow).map(({ court, num, waiting }) => {
    const g = d.games.find((x) => x.num === num)!;
    const barIndex = groups.findIndex((x) => x.games.includes(g));
    const text = g.tieLabel ?? (g.stage === 'pool' ? `RD${g.round}` : g.finalGame ? `Final · G${g.finalGame}` : (PLAYOFF_PILL[g.stage] ?? 'Playoff'));
    // Zip 89: a best of 3 Final shows every game's score so far in its box.
    const series = g.finalGame
      ? d.games
          .filter((x) => x.finalGame)
          .sort((x, y) => x.finalGame! - y.finalGame!)
          .map((x) => `G${x.finalGame} ${x.scoreA !== null && x.scoreB !== null ? `${x.scoreA}–${x.scoreB}` : '–'}`)
          .join(' · ')
      : undefined;
    return {
      num,
      court,
      where: whereOf(court, d.courtNumbers),
      playTo: g.playTo,
      pill: { text, tone: g.stage === 'pool' && nowIndex >= 0 && barIndex > nowIndex ? 'purple' : 'green' },
      status: waiting ? 'waiting' : !done(g) ? 'playing' : 'done',
      a: (g.a?.players.length ? pairOf(g.a.players) : g.a?.name) || g.waitA || 'Not decided',
      b: (g.b?.players.length ? pairOf(g.b.players) : g.b?.name) || g.waitB || 'Not decided',
      scoreA: g.skipped ? null : g.scoreA,
      scoreB: g.skipped ? null : g.scoreB,
      winner: g.skipped ? null : g.winner,
      ...(series ? { series } : {}),
    };
  });
  const teams = d.teams.filter((x) => !x.out).length;
  return {
    kind: 'doubles',
    // Zip 115: Pick your partner names its own style.
    style: `${partner ? 'Pick your partner' : 'Locked doubles'} · ${players(teams * 2)}`,
    bars,
    boxes,
    inCount: boxes.filter((b) => b.status === 'done').length,
    sitting: notWaiting(d.sittingNow, d.courtsNow, (num) => {
      const g = d.games.find((x) => x.num === num);
      return [...(g?.a?.players ?? []), ...(g?.b?.players ?? [])];
    }),
    ...lateOf(d.late),
    allIn: d.games.length > 0 && d.games.every(done),
  };
}
