// Zip 114 (🎾114.downgrade, Alex): "Downgrade to normal night". A tournament that is not filling becomes a regular game at any time before it
// starts. Everyone signed up stays in (as a regular game's seats), their ticket money comes back as credit (the tournament's own Cancel rule)
// and the regular game takes its price from that credit at once (the site's own "credit is used at I'm in" rule). So each paid player keeps
// exactly the difference between the ticket and the regular price as credit, and every later move (drop out, the 12 hour window, Finalize's
// cost split) is the regular game's own rule, untouched. The rules here are pure (no database), so the unit tests check them to the cent.
//
// No migration: the tournament is 'canceled' (its existing status) and one task_log row marks it as downgraded (task
// 'tournament_downgrade:<id>', kind 'mark', no game), with the new game's id, start and price in `detail`.
import { formatPrice } from './money';
import { formatShortDate, formatTime } from './time';

export const DOWNGRADE_TASK = 'tournament_downgrade:';

/** What the marker row keeps (JSON in task_log.detail): the new game, its start, its price. */
export interface DowngradeMark {
  /** The regular game's id. */
  s: string;
  /** Its start (UTC ISO). */
  at: string;
  /** Its up-front price in cents (what each seat costs). */
  p: number;
}

export function readDowngradeMark(detail: string | null | undefined): DowngradeMark | null {
  if (!detail) return null;
  try {
    const m = JSON.parse(detail) as Partial<DowngradeMark>;
    return typeof m.s === 'string' && typeof m.at === 'string' && typeof m.p === 'number' ? { s: m.s, at: m.at, p: m.p } : null;
  } catch {
    return null;
  }
}

/** One person on the list as the downgrade reads them. */
export interface DowngradeInput {
  playerId: string;
  name: string;
  /** The organizer's own seat (free at a tournament, never pays the group, never uses credit). */
  organizer: boolean;
  /** Money on their ticket now (credit used on it plus cash the organizer confirmed). */
  ticketCents: number;
  /** Credit they could spend right now, before the downgrade (the pot minus a cash out request). */
  usableCents: number;
}

/** What the downgrade does to one person's money (all in cents). */
export interface DowngradeRow {
  playerId: string;
  name: string;
  organizer: boolean;
  /** What they had paid for the ticket (comes back as credit first). */
  paidCents: number;
  /** Credit the regular game takes at once (the price, or what they have). */
  usedCents: number;
  /** Credit they keep from the ticket: paid minus what the game took (never below 0). */
  backCents: number;
  /** Still owed on the regular game (0 when the credit covers it). */
  oweCents: number;
}

/**
 * One person's money. The ticket's money becomes credit, then the regular game takes min(price, credit) from the pot, as I'm in does
 * (server/credit.ts autoCreditStatements). The organizer gets nothing back (a $0 ticket) and never uses credit.
 */
export function downgradeRow(i: DowngradeInput, priceCents: number): DowngradeRow {
  const paid = Math.max(0, Math.trunc(i.ticketCents));
  if (i.organizer)
    return {
      playerId: i.playerId,
      name: i.name,
      organizer: true,
      paidCents: paid,
      usedCents: 0,
      backCents: paid,
      oweCents: 0,
    };
  const price = Math.max(0, Math.trunc(priceCents));
  const after = Math.max(0, Math.trunc(i.usableCents)) + paid;
  const used = Math.min(price, after);
  return {
    playerId: i.playerId,
    name: i.name,
    organizer: false,
    paidCents: paid,
    usedCents: used,
    backCents: Math.max(0, paid - used),
    oweCents: price - used,
  };
}

/** Everyone's rows, in the order given (the list's order: spots, standby, then the rest). */
export function downgradePlan(people: readonly DowngradeInput[], priceCents: number): DowngradeRow[] {
  return people.map((p) => downgradeRow(p, priceCents));
}

/**
 * The confirm's quote: a short text that changes whenever anything the confirm showed changes (who, what they paid, what the game takes, the
 * price). The server works it out again on the tap and refuses when it differs ("This just changed. Look again.").
 */
export function downgradeQuote(rows: readonly DowngradeRow[], priceCents: number, startsAt: string): string {
  return [startsAt, priceCents, ...rows.map((r) => `${r.playerId}:${r.paidCents}:${r.usedCents}`)].join('|');
}

/** One row's money in the confirm's plain words: "Paid $18 · $4 back", "Not paid · owes $14", "Not paid · $14 from credit". */
export function rowMoneyWords(r: DowngradeRow): string {
  if (r.organizer) return 'Free, as always';
  if (r.paidCents > 0) {
    if (r.oweCents > 0) return `Paid ${formatPrice(r.paidCents)} · owes ${formatPrice(r.oweCents)}`;
    return r.backCents > 0 ? `Paid ${formatPrice(r.paidCents)} · ${formatPrice(r.backCents)} back` : `Paid ${formatPrice(r.paidCents)}`;
  }
  if (r.usedCents > 0)
    return r.oweCents > 0
      ? `Not paid · ${formatPrice(r.usedCents)} from credit, owes ${formatPrice(r.oweCents)}`
      : `Not paid · ${formatPrice(r.usedCents)} from credit`;
  return `Not paid · owes ${formatPrice(r.oweCents)}`;
}

/** The game's length: the usual regular game (Settings > Schedule), never longer than the tournament's own night. */
export function downgradeMinutes(tournamentMinutes: number, usualMinutes: number): number {
  const usual = Number.isFinite(usualMinutes) && usualMinutes > 0 ? usualMinutes : 120;
  return Math.max(30, Math.min(tournamentMinutes, usual));
}

/**
 * The notice everyone still in the game sees on Home (the site's blue alert card, dismissed per phone):
 * "The Cold Open is now a regular game" / "Tue, Dec 15 at 7:30 PM. You’re still in. $4 is back as credit."
 * `backCents`: what came back from their ticket; `priceCents`: the game's price (what the credit paid).
 */
export function downgradeNotice(name: string, startsAt: string, tz: string, backCents: number, priceCents: number): { title: string; sub: string } {
  const when = `${formatShortDate(startsAt, tz)} at ${formatTime(startsAt, tz)}`;
  const back = Math.max(0, backCents - priceCents);
  return {
    title: `${name} is now a regular game`,
    sub: `${when}. You’re still in.${back > 0 ? ` ${formatPrice(back)} is back as credit.` : ''}`,
  };
}
