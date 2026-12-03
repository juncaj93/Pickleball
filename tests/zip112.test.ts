import { describe, expect, it } from 'vitest';
import { gamesFor, type GameRow, playerDayView, type TeamRow } from '../server/tournamentDay';
import type { SignupRow, TournamentRow } from '../server/tournament';
import type { PlayerDayView } from '../shared/tournament';

// Zip 112 (🎾112.break rows): the player's Your rounds on a round robin night. Which round is a Break, which row is the one current (blue) row,
// the header, and the Final / 3rd place lines before and after the standings decide them. The server's view on its own (no database).

const TZ = 'America/Detroit';
const DATE = '2026-12-01';
// Tue Dec 1, 2026, 7:30 PM Eastern.
const START_MS = Date.parse('2026-12-02T00:30:00.000Z');
const MIN = 60_000;

const TEAMS: [string, string, string][] = [
  ['Net Ninjas', 'Vic', 'Wren'],
  ['Third Shot Gang', 'Parker', 'Quinn'],
  ['Kitchen Crew', 'Rowan', 'Zoe'],
  ['Dill With It', 'Sage', 'Christopher Vanderberg'],
  ['Dink Dynasty', 'Reese', 'Alex'],
];

// Zip 118: with 16 minute rounds the 5 teams' 2.5 hour plan builds in the semifinals; 2 hours 20 minutes keeps Zip 112's night (the round robin,
// then the Final and 3rd place), which these rows are about.
function night(teamCount: number, courts: 1 | 2 = 2, minutes = 140) {
  const t = {
    id: 't1',
    group_id: 'g1',
    name: 'The Cold Open',
    size: 10,
    courts,
    minutes,
    start_minutes: 19 * 60 + 30,
    ticket_cents: 1800,
    champion_credit_cents: 1400,
    offered_dates: JSON.stringify([DATE]),
    final_date: DATE,
    status: 'tickets',
    visibility: 'all',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    date_picked_at: '2026-11-01T00:00:00.000Z',
    shown_at: '2026-11-01T00:00:00.000Z',
    canceled_at: null,
    format: 'doubles',
    second_credit_cents: 0,
    pay_by: '2026-11-30T00:00:00.000Z',
    teams_at: '2026-11-29T00:00:00.000Z',
    court_numbers: '[1,2]',
    paused_at: null,
  } as unknown as TournamentRow;
  const pairs = TEAMS.slice(0, teamCount);
  const signups = pairs.flatMap(([, a, b]) => [a, b]).map((name) => ({ player_id: `p-${name}`, display_name: name }) as unknown as SignupRow);
  const teams: TeamRow[] = pairs.map(([name, a, b], i) => ({
    id: `team-${i}`,
    tournament_id: 't1',
    seat: i + 1,
    name,
    player_a: `p-${a}`,
    player_b: `p-${b}`,
    pool: null,
    out_at: null,
    changed_at: null,
    created_at: '2026-11-29T00:00:00.000Z',
    updated_at: '2026-11-29T00:00:00.000Z',
  }));
  const plan = gamesFor(t, teamCount);
  const games: GameRow[] = plan.games.map((g) => ({
    id: `g-${g.num}`,
    tournament_id: 't1',
    num: g.num,
    round: g.round,
    court: g.court,
    stage: g.stage,
    pool: g.pool,
    slot_a: g.a,
    slot_b: g.b,
    play_to: g.stage === 'pool' ? plan.playTo : 11,
    claim: null,
    claim_at: null,
    disputed_at: null,
    winner: null,
    result_at: null,
    result_by: null,
    skipped: 0,
    created_at: '2026-11-29T00:00:00.000Z',
    updated_at: '2026-11-29T00:00:00.000Z',
  }));
  return { t, signups, teams, games };
}

type Night = ReturnType<typeof night>;

/** The lower seat wins every game 11 to 7, `at` minutes after the start (the round's games a minute apart). */
function score(n: Night, num: number, at: number, win?: 'a' | 'b') {
  const g = n.games.find((x) => x.num === num)!;
  const a = Number(g.slot_a.slice(1));
  const b = Number(g.slot_b.slice(1));
  const w = win ?? (g.slot_a.startsWith('T') && a > b ? 'b' : 'a');
  g.winner = w;
  g.score_a = w === 'a' ? 11 : 7;
  g.score_b = w === 'b' ? 11 : 7;
  g.result_at = new Date(START_MS + at * MIN).toISOString();
  g.result_by = 'players';
}

/** Every pool game of rounds 1..r in (round k at 20k minutes). */
function rounds(n: Night, r: number) {
  for (const g of n.games.filter((x) => x.stage === 'pool' && x.round <= r)) score(n, g.num, g.round * 20 + g.court);
}

const view = (n: Night, player: string, nowMs: number): PlayerDayView => playerDayView(n.t, n.signups, { teams: n.teams, games: n.games }, `p-${player}`, TZ, nowMs);

/** The seat that sits each round of the 5 team round robin. */
function sitter(n: Night, round: number): number {
  const on = new Set(n.games.filter((g) => g.stage === 'pool' && g.round === round).flatMap((g) => [Number(g.slot_a.slice(1)), Number(g.slot_b.slice(1))]));
  return [1, 2, 3, 4, 5].find((s) => !on.has(s))!;
}
const nameOfSeat = (seat: number) => TEAMS[seat - 1][1];

/** The rows as the screen draws them: pool rows (games and breaks) by round, then the playoffs. */
function rowsOf(d: PlayerDayView): { label: string; state: string; brk?: true }[] {
  const pool = [...d.games.filter((g) => g.stage === 'pool').map((g) => ({ round: g.round, label: g.label, state: g.state })), ...(d.breaks ?? []).map((b) => ({ round: b.round, label: `Round ${b.round}`, state: b.state, brk: true as const }))].sort(
    (a, b) => a.round - b.round,
  );
  return [...pool.map(({ round: _r, ...x }) => x), ...d.games.filter((g) => g.stage !== 'pool').map((g) => ({ label: g.label, state: g.state }))];
}
const current = (d: PlayerDayView) => rowsOf(d).filter((r) => r.state === 'next');

describe('zip 112: 5 teams on 2 courts, the Break rows', () => {
  it('each team sits exactly one round of the 5, and that round is its Break row; game rows say Round N, never Game N or Round 6', () => {
    const n = night(5);
    const sits = [1, 2, 3, 4, 5].map((r) => sitter(n, r));
    expect(new Set(sits).size).toBe(5);
    for (let r = 1; r <= 5; r++) {
      const d = view(n, nameOfSeat(sits[r - 1]), START_MS - 2 * 86_400_000);
      expect(d.roundRows).toBe(true);
      expect(d.breaks?.map((b) => b.round)).toEqual([r]);
      expect(d.games.filter((g) => g.stage === 'pool').map((g) => g.label)).toEqual([1, 2, 3, 4, 5].filter((x) => x !== r).map((x) => `Round ${x}`));
      expect(JSON.stringify(d)).not.toMatch(/Game \d|Round 6/);
    }
  });

  it('before the night: the Final and 3rd place lines, both pending, in that order; the header waits', () => {
    const n = night(5);
    const d = view(n, 'Vic', START_MS - 2 * 86_400_000);
    const po = d.games.filter((g) => g.stage !== 'pool');
    expect(po.map((g) => [g.label, g.pending, g.opponent])).toEqual([
      ['Final', 'If you finish in the top 2', null],
      ['3rd place', 'If you finish 3rd or 4th', null],
    ]);
    expect(d.doneNight).toBeUndefined();
  });

  it('a team that sits Round 1: its Break is the one current row the moment the night starts, its first game is not', () => {
    const n = night(5);
    const s1 = nameOfSeat(sitter(n, 1));
    const d = view(n, s1, START_MS + MIN);
    expect(current(d)).toEqual([{ label: 'Round 1', state: 'next', brk: true }]);
    expect(d.games.every((g) => g.state !== 'next')).toBe(true);
    expect(d.progress).toEqual({ label: 'Round 1 of 6', done: 0, total: 6 });
    // A team that plays Round 1: its game is current, no break current.
    const other = view(n, nameOfSeat(sitter(n, 4)), START_MS + MIN);
    expect(current(other)).toEqual([{ label: 'Round 1', state: 'next' }]);
    expect(other.breaks).toEqual([{ round: 4, state: 'later' }]);
  });

  it('Round 2 now, then Round 4 now (the break current), then Round 5 now (the break over): one current row each time', () => {
    const n = night(5);
    const me = nameOfSeat(sitter(n, 4));
    rounds(n, 1);
    let d = view(n, me, START_MS + 25 * MIN);
    expect(current(d).map((r) => r.label)).toEqual(['Round 2']);
    expect(d.breaks).toEqual([{ round: 4, state: 'later' }]);
    expect(d.progress).toEqual({ label: 'Round 2 of 6', done: 1, total: 6 });
    rounds(n, 3);
    d = view(n, me, START_MS + 65 * MIN);
    expect(current(d)).toEqual([{ label: 'Round 4', state: 'next', brk: true }]);
    expect(d.progress).toEqual({ label: 'Round 4 of 6', done: 3, total: 6 });
    // The Round 5 game is later (not blue) while the break is on.
    expect(d.games.find((g) => g.round === 5)?.state).toBe('later');
    rounds(n, 4);
    d = view(n, me, START_MS + 85 * MIN);
    expect(d.breaks).toEqual([{ round: 4, state: 'done' }]);
    expect(current(d).map((r) => r.label)).toEqual(['Round 5']);
    expect(d.progress.label).toBe('Round 5 of 6');
  });

  it('rolling courts: the game after the break starts early (on a court) and the break is over at once', () => {
    const n = night(5);
    const me = sitter(n, 1);
    // Round 1: the game whose winner team plays the sitter in Round 2 ends first; that Round 2 game rolls on the free court.
    const r2 = n.games.find((g) => g.round === 2 && (g.slot_a === `T${me}` || g.slot_b === `T${me}`))!;
    const other = Number((r2.slot_a === `T${me}` ? r2.slot_b : r2.slot_a).slice(1));
    const r1 = n.games.filter((g) => g.round === 1);
    const free = r1.find((g) => g.slot_a === `T${other}` || g.slot_b === `T${other}`)!;
    score(n, free.num, 18);
    const d = view(n, nameOfSeat(me), START_MS + 19 * MIN);
    const busy = r1.find((g) => g !== free)!;
    const r2Busy = [r2.slot_a, r2.slot_b].some((s) => s === busy.slot_a || s === busy.slot_b);
    if (!r2Busy) {
      expect(d.breaks).toEqual([{ round: 1, state: 'done' }]);
      expect(current(d).map((r) => r.label)).toEqual(['Round 2']);
      expect(d.games.find((g) => g.num === r2.num)?.onNow).toBe(true);
    } else {
      expect(d.breaks).toEqual([{ round: 1, state: 'next' }]);
    }
    expect(current(d)).toHaveLength(1);
  });

  it('a team that sits the last round of the round robin gets that Break row too; waiting for the playoffs is no break', () => {
    const n = night(5);
    const me = nameOfSeat(sitter(n, 5));
    rounds(n, 4);
    let d = view(n, me, START_MS + 85 * MIN);
    expect(d.breaks).toEqual([{ round: 5, state: 'next' }]);
    expect(current(d)).toEqual([{ label: 'Round 5', state: 'next', brk: true }]);
    rounds(n, 5);
    d = view(n, me, START_MS + 105 * MIN);
    expect(d.breaks).toEqual([{ round: 5, state: 'done' }]);
    expect(d.breaks?.some((b) => b.round > 5)).toBe(false);
  });
});

describe('zip 112: the Final and 3rd place once the standings decide them', () => {
  it('the lower seat wins every game: 1st and 2nd in the Final, 3rd and 4th in 3rd place, 5th done for the night', () => {
    const n = night(5);
    rounds(n, 5);
    const at = START_MS + 105 * MIN;
    const fin = view(n, 'Vic', at);
    const po = fin.games.filter((g) => g.stage !== 'pool');
    expect(po.map((g) => [g.label, g.opponent?.name, g.state])).toEqual([['Final', 'Third Shot Gang', 'next']]);
    expect(fin.progress).toEqual({ label: 'Final', done: 5, total: 6 });
    expect(current(fin)).toHaveLength(1);
    const third = view(n, 'Rowan', at);
    expect(third.games.filter((g) => g.stage !== 'pool').map((g) => [g.label, g.opponent?.name, g.state])).toEqual([['3rd place', 'Dill With It', 'next']]);
    expect(third.progress.label).toBe('3rd place');
    const fifth = view(n, 'Reese', at);
    expect(fifth.games.filter((g) => g.stage !== 'pool')).toEqual([]);
    expect(fifth.doneNight).toBe(true);
    expect(fifth.progress.label).toBe('Done');
    expect(current(fifth)).toEqual([]);
  });

  it('while the last round is still being played: a team already sure of nothing keeps both lines; no line for a place out of reach', () => {
    const n = night(5);
    rounds(n, 4);
    // Every team still has both lines until the round robin is in.
    for (const name of ['Vic', 'Parker', 'Rowan', 'Sage', 'Reese']) {
      const d = view(n, name, START_MS + 85 * MIN);
      expect(d.games.filter((g) => !g.opponent && g.stage !== 'pool').map((g) => g.label)).toEqual(['Final', '3rd place']);
    }
  });
});

describe('zip 112 review: a tie for the Final', () => {
  it('1st place while three teams are tied for 2nd: one Final row (its own), no second "If you finish in the top 2" line', () => {
    const n = night(5);
    // Seat 1 beats everyone; 2 beats 3, 3 beats 4, 4 beats 2 (a circle, every game 11 to 7); all three beat 5.
    const beats = (x: number, y: number) => (x === 1 ? true : y === 1 ? false : x === 5 ? false : y === 5 ? true : (x === 2 && y === 3) || (x === 3 && y === 4) || (x === 4 && y === 2));
    for (const g of n.games.filter((x) => x.stage === 'pool')) {
      const a = Number(g.slot_a.slice(1));
      const b = Number(g.slot_b.slice(1));
      score(n, g.num, g.round * 20 + g.court, beats(a, b) ? 'a' : 'b');
    }
    const d = view(n, nameOfSeat(1), START_MS + 105 * MIN);
    const finals = d.games.filter((g) => g.stage === 'final');
    expect(finals).toHaveLength(1);
    expect(new Set(d.games.map((g) => `${g.stage}-${g.num}`)).size).toBe(d.games.length);
    expect(current(d).length).toBeLessThanOrEqual(1);
  });
});

describe('zip 112: other nights keep what they had', () => {
  it('4 teams on 2 courts: round labels, no Break rows, both playoff lines; the header counts rounds', () => {
    const n = night(4, 2, 120);
    const d = view(n, 'Vic', START_MS + MIN);
    expect(d.roundRows).toBe(true);
    expect(d.breaks).toBeUndefined();
    expect(d.games.filter((g) => g.stage === 'pool').map((g) => g.label)).toEqual(['Round 1', 'Round 2', 'Round 3']);
    expect(d.games.filter((g) => g.stage !== 'pool').map((g) => g.label)).toEqual(['Final', '3rd place']);
    expect(d.progress).toEqual({ label: 'Round 1 of 4', done: 0, total: 4 });
  });

  it('1 court: one game a round keeps "Game 1", "Game 2", no Break rows, no 3rd place line', () => {
    const n = night(5, 1, 180);
    const d = view(n, 'Vic', START_MS + MIN);
    expect(d.roundRows).toBeUndefined();
    expect(d.breaks).toBeUndefined();
    expect(d.games.filter((g) => g.stage === 'pool').map((g) => g.label)).toEqual(['Game 1', 'Game 2', 'Game 3', 'Game 4']);
    expect(d.games.filter((g) => g.stage !== 'pool').map((g) => g.label)).toEqual(['Final']);
    expect(d.progress.label).toBe('Game 1 of 4');
  });
});
