// Zip 219 (🎾219.widget): what Alex's iPhone widget may read from GET /api/widget. ANYONE with the address can read it (Alex approved that on
// Sat Jan 2, 2027), so this file is the whole list of what goes out: game dates, start times, first names and who just joined, dropped or paid.
// Never a surname, an amount, a phone number, an email, a court, a level, a Venmo name, an id or the group key. tests/zip219-widget.test.ts
// fails if a field is added.
import { MIN_PLAYERS } from './spots';

/** The Settings switch is ON by default: its one task_log row means OFF. */
export const WIDGET_FEED_OFF = 'widget_feed_off';
/** When the admin last opened History, on any phone or computer (one task_log row, its `at`). */
export const HISTORY_OPENED = 'history_opened';
/** "New" ends after this long, even when History was never opened. */
export const WIDGET_NEW_MS = 24 * 3600_000;
export const WIDGET_GAMES = 2;
export const WIDGET_ACTIVITY = 2;
/** Cloudflare keeps one answer this long, so many asks cost one read. */
export const WIDGET_CACHE_SECONDS = 60;

export type WidgetDid = 'joined' | 'dropped' | 'paid';
export interface WidgetFeed {
  /** false: switched off in Settings (then both lists are empty). */
  on: boolean;
  games: {
    /** The game's day where it is played, "2027-01-05". */
    date: string;
    /** "7:30 PM" */
    start: string;
    /** Who is in, in sign-up order. A guest reads "Sam (guest)", right after their host. */
    names: string[];
    /** Circles to draw: one per name, never fewer than 4. */
    circles: number;
  }[];
  activity: { name: string; did: WidgetDid; date: string }[];
}

export const WIDGET_OFF: WidgetFeed = { on: false, games: [], activity: [] };

/** The player page's own rule (src/ui.tsx SpotDots): a circle for each person in, never fewer than a game needs. */
export const circlesFor = (names: number): number => Math.max(MIN_PLAYERS, names);

/** The words of a name, first name first ("Smith, Jane" is Jane). */
const words = (name: string) => {
  const last = /^([^\s,]+),\s*(\S.*)$/.exec(name.trim());
  return (last ? `${last[2]} ${last[1]}` : name.trim()).split(/\s+/);
};
/** The first word of a name, and nothing else of it. */
export const firstWord = (name: string): string => words(name)[0];

/**
 * First names. Two people with the same first name get the first letter of the next word too ("Ryan S."). The site's own cards print the whole
 * name there (src/ui.tsx nameLabel), which this feed must never do.
 */
export function widgetNames(everyone: readonly string[]): (name: string) => string {
  const whole = new Map<string, Set<string>>();
  for (const n of everyone) {
    const key = firstWord(n).toLowerCase();
    whole.set(key, (whole.get(key) ?? new Set()).add(words(n).join(' ').toLowerCase()));
  }
  return (name) => {
    const [first, next] = words(name);
    const letter = (whole.get(first.toLowerCase())?.size ?? 0) > 1 ? /\p{L}/u.exec(next ?? '')?.[0] : undefined;
    return letter ? `${first} ${letter.toUpperCase()}.` : first;
  };
}

/** One History line about a game, as the feed reads it. Newest first. */
export interface WidgetLine {
  /** The game. */
  game: string;
  who: string;
  action: string;
  details: Record<string, unknown>;
}

/**
 * What a line says a player did, or null. A join counts when they got a spot. "Paid" is their own I paid, or an automatic Venmo email for
 * someone who had not tapped it; an email that only confirms an I paid is not a second item. Alex's own Mark paid is never one.
 */
export function didOf(l: Pick<WidgetLine, 'action' | 'details'>): WidgetDid | null {
  switch (l.action) {
    case 'player_join':
      return l.details.result === 'confirmed' ? 'joined' : null;
    case 'player_withdraw':
      return 'dropped';
    case 'player_self_paid':
      return 'paid';
    case 'marked_paid':
      return l.details.venmo === true && l.details.confirmed !== true ? 'paid' : null;
    default:
      return null;
  }
}

/** A payment taken back: an older "paid" for the same player and game is not true any more. */
const UNPAID = new Set(['player_self_unpaid', 'marked_unpaid', 'payment_claim_cleared']);
/** Every History action the feed reads. */
export const WIDGET_ACTIONS = ['player_join', 'player_withdraw', 'player_self_paid', 'marked_paid', ...UNPAID] as const;

/** The items to show, newest first: one "paid" per player and game, and none that was taken back since. */
export function widgetItems<L extends WidgetLine>(newestFirst: readonly L[]): { line: L; did: WidgetDid }[] {
  const payDone = new Set<string>();
  const out: { line: L; did: WidgetDid }[] = [];
  for (const line of newestFirst) {
    const key = `${line.game}|${line.who}`;
    const did = didOf(line);
    if (did === 'paid') {
      if (payDone.has(key)) continue;
      payDone.add(key);
    } else if (UNPAID.has(line.action)) payDone.add(key);
    if (did) out.push({ line, did });
  }
  return out;
}
