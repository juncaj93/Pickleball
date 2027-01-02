// Zip 189: History > Activity shows one line for what one person did several times within about 10 minutes (several players added to a game,
// I'm in for several games, several switches). Screen only: the log keeps every line and nothing extra is read. Money lines (payments,
// credit, refunds, late drops) are never combined: only the actions named here are.
import { activityText } from '../../../shared/activity';
import type { ActivityEntry } from '../../../shared/api';
import { shortDay } from '../../../shared/activityShort';
import { formatMonthDay, formatShortDate } from '../../../shared/time';

export const COMBINE_MS = 10 * 60_000;

export type ActivityRow = { entry: ActivityEntry; lines?: undefined } | { entry: ActivityEntry; lines: ActivityEntry[]; text: string; sub: string };

type Kind = 'add' | 'remove' | 'in' | 'out' | 'on' | 'off';
const OPPOSITE: Record<Kind, Kind> = { add: 'remove', remove: 'add', in: 'out', out: 'in', on: 'off', off: 'on' };

interface Doing {
  kind: Kind;
  /** What makes it "the same person doing the same thing" (without the kind). */
  who: string;
  /** What differs from line to line: a player's name, a game's start, a switch's name. */
  value: string;
}

interface Group {
  kind: Kind;
  newest: ActivityEntry;
  values: Set<string>;
  lines: ActivityEntry[];
}

function doingOf(e: ActivityEntry, tz: string, organizer: string, adds: ActivityEntry[], short: boolean): Doing | null {
  const d = e.details;
  if (d.autoCreditCents !== undefined) return null;
  const player = typeof d.player === 'string' ? d.player : null;
  const result = d.result;
  const sw = /_(on|off)$/.exec(e.action);
  // "tournament_taken_off" and "tournament_early_off" are no switches: a name and money are on them, so they stay lines of their own.
  if (sw && short && e.action.startsWith('tournament_')) return null;
  if (sw) {
    const named = /“(.+)”/.exec(activityText(e, tz, organizer));
    return { kind: sw[1] as Kind, who: e.actorLabel, value: named ? named[1] : e.action.slice(0, -sw[0].length).replace(/_/g, ' ') };
  }
  if (!player || !e.sessionStartsAt) return null;
  if (e.action === 'roster_confirm' || e.action === 'roster_withdraw') {
    if (result === 'waitlisted' || result === 'standby' || result === 'already_confirmed' || result === 'not_in_session') return null;
    return { kind: e.action === 'roster_confirm' ? 'add' : 'remove', who: e.sessionStartsAt, value: player };
  }
  const m = /^(as_)?player_(join|withdraw)$/.exec(e.action);
  if (!m || result === 'waitlisted' || result === 'standby' || d.late === true || d.owes === true) return null;
  // The organizer's own I'm in, at the time they were adding players to that same game: "added Dan, Vic and himself".
  if (m[2] === 'join' && d.organizer === true && adds.some((a) => a.sessionStartsAt === e.sessionStartsAt && Math.abs(Date.parse(a.createdAt) - Date.parse(e.createdAt)) <= COMBINE_MS))
    return { kind: 'add', who: e.sessionStartsAt, value: 'himself' };
  return { kind: m[2] === 'join' ? 'in' : 'out', who: `${e.actorLabel}|${player}`, value: e.sessionStartsAt };
}

const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Zip 220 "New History": the same facts without "Alex" in front; his own I'm in beside the players he added is his name. */
function shortWords(g: Group, tz: string, organizer: string): { text: string; sub: string } {
  const { sub } = words(g, tz, organizer);
  if (g.kind === 'on' || g.kind === 'off') return { text: `Switched ${g.values.size} features ${g.kind}`, sub };
  if (g.kind === 'add' || g.kind === 'remove') {
    const all = [...g.values].reverse();
    const names = andList([...all.filter((v) => v !== 'himself'), ...(all.includes('himself') ? [organizer] : [])]);
    return { text: g.kind === 'add' ? `Added ${names}` : `Took ${names} out`, sub: `${shortDay(g.newest.sessionStartsAt!, tz)} game` };
  }
  const player = String(g.newest.details.player);
  const as = g.newest.action.startsWith('as_');
  const days = andList([...g.values].sort((a, b) => Date.parse(a) - Date.parse(b)).map((v) => formatMonthDay(v, tz)));
  return { text: `${as ? `As ${player}:` : player} ${g.kind === 'out' ? 'dropped' : as ? 'in for' : 'is in for'} ${days}`, sub };
}

function words(g: Group, tz: string, organizer: string): { text: string; sub: string } {
  // Oldest first: the order it was done in.
  const values = [...g.values].reverse();
  const game = () => `${formatShortDate(g.newest.sessionStartsAt!, tz)} game`;
  if (g.kind === 'on' || g.kind === 'off') return { text: `${organizer} switched ${values.length} features ${g.kind}`, sub: values.join(', ') };
  if (g.kind === 'add' || g.kind === 'remove') {
    const names = andList([...values.filter((v) => v !== 'himself'), ...values.filter((v) => v === 'himself')]);
    return { text: g.kind === 'add' ? `${organizer} added ${names}` : `${organizer} took ${names} out`, sub: game() };
  }
  const player = String(g.newest.details.player);
  const who = g.newest.action.startsWith('as_') ? `${organizer} (as ${player})` : player;
  const days = andList([...values].sort((a, b) => Date.parse(a) - Date.parse(b)).map((v) => formatMonthDay(v, tz)));
  return { text: g.kind === 'in' ? `${who} said I’m in for ${days}` : `${who} dropped out of ${days}`, sub: '' };
}

/** Entries newest first, as the server sends them; the rows keep that order, a combined one where its newest line was. */
export function combineActivity(entries: ActivityEntry[], tz: string, organizer: string, short = false): ActivityRow[] {
  const adds = entries.filter((e) => e.action === 'roster_confirm');
  const open = new Map<string, Group>();
  const of = new Map<ActivityEntry, Group>();
  for (const e of entries) {
    const d = doingOf(e, tz, organizer, adds, short);
    if (!d) continue;
    // Undone in between (added, then taken out): the older lines do not join the newer ones.
    const against = `${OPPOSITE[d.kind]}|${d.who}`;
    if (open.get(against)?.values.has(d.value)) open.delete(against);
    const key = `${d.kind}|${d.who}`;
    let g = open.get(key);
    if (!g || g.newest.from !== e.from || Date.parse(g.newest.createdAt) - Date.parse(e.createdAt) > COMBINE_MS || formatShortDate(g.newest.createdAt, tz) !== formatShortDate(e.createdAt, tz)) {
      g = { kind: d.kind, newest: e, values: new Set(), lines: [] };
      open.set(key, g);
    }
    g.values.add(d.value);
    g.lines.push(e);
    of.set(e, g);
  }
  const rows: ActivityRow[] = [];
  for (const e of entries) {
    const g = of.get(e);
    if (!g || g.values.size < 2) rows.push({ entry: e });
    else if (g.newest === e) rows.push({ entry: e, lines: g.lines, ...(short ? shortWords : words)(g, tz, organizer) });
  }
  return rows;
}
