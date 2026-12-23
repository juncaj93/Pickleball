// Zip 183 (🎾183.quick tourney): "Pickup tourney", a fun tournament made from a normal game, on the spot, so people can track who plays who.
// The rules both sides read: the switch, who can play, which formats work for how many players, and the time it gets. The night itself
// (schedule, scores, breaks, standings) is the planned tournaments' own code (server/quick.ts feeds it).
//
// Decided by Alex: from the gear on a game card, only while 6 or more are in; at least 4 to start; guests play; no prizes, medals, money,
// Telegram or texts; the game itself never changes. A planned tournament can be open at the same time and is never touched.
import { americanoPlan, END_BUFFER, fitWords, MAX_PLAYERS, nightPlan, type NightPlan, planBudget, ROUND_MINUTES, WARM_UP } from './tournamentPlan';
import { guestOutKey } from './guestSpot';
import { partnerPlan } from './partnerSchedule';
import { type AdminTournamentView, playsAmericano } from './tournament';

/** The Settings row's task, the private test link and the kill switch (Zip 45: no Cloudflare variable needed; missing means allowed). */
export const QUICK = { task: 'quick_tourney_on', header: 'X-Quick-Tourney', link: 'pickuptourney', env: 'QUICK_TOURNEY', name: 'Pickup tourney' } as const;
export const quickAllowed = (flag: string | undefined | null): boolean => (flag ?? 'on').trim().toLowerCase() !== 'off';

/** The gear row shows from this many in (guests and Alex count). */
export const QUICK_MIN_IN = 6;
/** Start needs this many ticked. */
export const QUICK_MIN_PLAY = 4;
export const QUICK_MAX_PLAY = MAX_PLAYERS;
/** No level: the middle of the five (3.0). */
export const QUICK_MIDDLE_LEVEL = 300;
/** Start this close to the game (or during it) begins the night right away; earlier, it begins with the game. */
export const QUICK_SOON_MIN = 30;

/** Every Pickup tourney's id starts like this, so a tap on the shared night screens knows where to go (a normal id is random). */
export const QUICK_ID = '00183000-';
export const isQuickId = (id: unknown): id is string => typeof id === 'string' && id.startsWith(QUICK_ID);

export type QuickFormat = 'doubles' | 'americano' | 'partner';
export const QUICK_FORMATS: readonly { key: QuickFormat; name: string; sub: string }[] = [
  { key: 'doubles', name: 'Locked doubles', sub: 'Same partner all night' },
  { key: 'americano', name: 'Americano', sub: 'New partner every round' },
  { key: 'partner', name: 'Pick your partner', sub: 'You choose the teams' },
];

/** One person on the setup sheet: a player in the game, or a guest on someone's seat. */
export interface QuickPerson {
  /** The player's id, or "<host id>:<guest name>". */
  key: string;
  name: string;
  guest?: true;
}

/** The night's plan for a format (the planned tournaments' own plans). */
export function quickPlan(format: QuickFormat, players: number, courts: number, minutes: number): NightPlan {
  if (format === 'americano') return americanoPlan(Math.max(QUICK_MIN_PLAY, players), courts, minutes);
  return format === 'partner' ? partnerPlan(players, courts, minutes) : nightPlan(players, courts, minutes, 'doubles');
}

/** Enough time for the shortest round there is (warm-up and the buffer at the end counted, as on a planned night). */
export const QUICK_MIN_MINUTES = WARM_UP + END_BUFFER + ROUND_MINUTES[7];

/**
 * What a format needs that these players are not (null: it can take them), after "needs". The planned tournaments' own rules: Americano 4 to 16;
 * Locked doubles 8, 10 or 16 (6, 12, 14 and every odd count play Americano there); Pick your partner any even count from 6 to 16.
 */
export function quickNeeds(format: QuickFormat, players: number): string | null {
  if (format === 'americano') return null;
  if (players % 2) return 'an even number';
  if (format === 'partner') return players >= 6 ? null : '6 or more';
  return players >= 8 && !playsAmericano(players) ? null : '8, 10 or 16 players';
}

/** Why Start cannot work now, in words (null: it can). */
export function quickProblem(format: QuickFormat, players: number, minutes: number): string | null {
  if (players < QUICK_MIN_PLAY) return `Pick at least ${QUICK_MIN_PLAY} players.`;
  if (players > QUICK_MAX_PLAY) return `${QUICK_MAX_PLAY} players at most. Leave ${players - QUICK_MAX_PLAY} out.`;
  if (minutes < QUICK_MIN_MINUTES) return 'Not enough time left in this game.';
  const needs = quickNeeds(format, players);
  return needs ? `${QUICK_FORMATS.find((f) => f.key === format)!.name} needs ${needs}.` : null;
}

/** Everyone in a game by name: the players, and the guests on their seats. Two with one name: the guest's says whose guest ("Sam (Vic)"). */
export function quickPeople(seats: readonly { id: string; name: string; guests: readonly string[] }[]): QuickPerson[] {
  const names = new Map<string, number>();
  const all = seats.flatMap((s) => [{ key: s.id, name: s.name, host: '' }, ...s.guests.map((g) => ({ key: guestOutKey(s.id, g), name: g, host: s.name }))]);
  for (const p of all) names.set(p.name.toLowerCase(), (names.get(p.name.toLowerCase()) ?? 0) + 1);
  return all
    .map(({ host, ...p }) => (!host ? p : { ...p, guest: true as const, name: names.get(p.name.toLowerCase())! > 1 ? `${p.name} (${host})` : p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en-US', { sensitivity: 'base' }));
}

/** One person in a Pickup tourney: the name the night was set up with, and who that is (a player, or a guest on a player's spot). */
export interface QuickWho {
  name: string;
  player: string | null;
  host: string | null;
}

/**
 * Zip 184: who in the night is not in the game any more, matched by who they are and never by name alone (a guest and a player can share
 * one, and only the guest's carries "(Vic)" while both are in). A guest whose name someone else has says whose guest.
 */
export function quickGone(who: readonly QuickWho[], seats: readonly { id: string; name: string; guests: readonly string[] }[]): string[] {
  const low = (s: string) => s.toLowerCase();
  return who.flatMap((w) => {
    if (w.player) return seats.some((s) => s.id === w.player) ? [] : [w.name];
    const host = seats.find((s) => s.id === w.host);
    if (host?.guests.some((g) => low(w.name) === low(g) || low(w.name).startsWith(`${low(g)} (`))) return [];
    const hostName = host?.name ?? who.find((o) => o.player === w.host)?.name;
    const shared = who.some((o) => o !== w && low(o.name) === low(w.name)) || seats.some((s) => low(s.name) === low(w.name));
    return [shared && hostName ? `${w.name} (${hostName})` : w.name];
  });
}

/** A plan that will not fit the game's time well (the planned nights' own words), or null. */
export function quickTight(format: QuickFormat, players: number, courts: number, start: number, minutes: number): string | null {
  if (quickProblem(format, players, minutes)) return null;
  const plan = quickPlan(format, players, courts, minutes);
  return plan.fits && planBudget(minutes) > 0 ? null : fitWords(plan, start, format === 'partner').text;
}

/** When the night runs: from now when the game is on or close, else with the game; until the game's end. Minutes after midnight, Eastern. */
export function quickTimes(gameStart: number, gameMinutes: number, nowMin: number): { start: number; minutes: number } {
  const end = gameStart + gameMinutes;
  const start = nowMin >= gameStart - QUICK_SOON_MIN ? Math.max(0, Math.floor(nowMin)) : gameStart;
  return { start, minutes: Math.max(0, end - start) };
}

/** The organizer's Home: one Pickup tourney being set up (choosing teams) or played. */
export interface AdminQuickView {
  /** Zip 184: who each name in the night is. */
  people?: QuickWho[];
  id: string;
  sessionId: string;
  /** Pick your partner, the teams not chosen yet. */
  pairing?: true;
  /** A score is in: End early has something to show. */
  scored?: true;
  /** What the shared night screens draw (names, games, standings; the money fields are all zero and never shown). */
  tour: AdminTournamentView;
}

/** History > Tournaments: a finished Pickup tourney's row. */
export interface QuickHistoryRow {
  id: string;
  date: string | null;
  style: string;
  players: number;
  early?: true;
  first: { name: string; players?: string[] } | null;
}
