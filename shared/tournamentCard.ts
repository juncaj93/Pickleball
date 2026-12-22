// Zip 86 (🎾86.clean admin): the organizer's tournament card on Home, the pure parts (src/pages/admin/Tournament.tsx draws them): the 4 steps,
// the gray status line under the name, the prize words, and the Money sheet's numbers. Its own file so the unit tests read the very numbers
// the screen shows. Organizer only (the player download never imports it).
import { type AdminTournamentView, COURT_CENTS_PER_HOUR, formatName, MAX_SPOTS, shortClock, styleAtClose, suggestedPlan } from './tournament';
import { AMERICANO_MIN_GAMES, MIN_PLAYERS, nightPlan, type NightPlan } from './tournamentPlan';
import { partnerPlan } from './partnerSchedule';
import { suggestionWords, tierCostCents, topTier } from './tournamentMoney';
import { payByLabel } from './tournamentTickets';
import { boxCostCents, boxWords, prizesOfRow, type StylePrizes } from './tournamentPrizes';
import { localParts } from './time';
import { formatPrice } from './money';

/** The 3 steps, in order (Zip 146: "Done" is no step; a finished tournament shows all three done). */
export const STEPS = ['Sign up', 'Payments', 'Game night'] as const;

/**
 * Where the tournament is: 0 Sign up, 1 Payments (tickets open, before game day), 2 Game night, 3 Done; null when canceled. Zip 87 (pictures 7 and
 * 8): Game night starts on the tournament's day (`gameDay`), before the night itself.
 */
export function stepOf(t: Pick<AdminTournamentView, 'status' | 'closed' | 'over'>, gameDay = false): 0 | 1 | 2 | 3 | null {
  if (t.status === 'canceled') return null;
  if (t.status === 'ended' || t.over) return 3;
  if (t.status !== 'tickets') return 0;
  return t.closed || gameDay ? 2 : 1;
}

/** 'YYYY-MM-DD' of a moment, Eastern. */
export const dayKeyOf = (ms: number, tz: string): string => {
  const p = localParts(ms, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

/** Zip 87: it is the tournament's day (tickets open, the date finalized). */
export const isGameDay = (t: Pick<AdminTournamentView, 'status' | 'finalDate'>, nowIso: string, tz: string): boolean =>
  t.status === 'tickets' && !!t.finalDate && t.finalDate === dayKeyOf(Date.parse(nowIso), tz);

/** "Mon 7 PM" (no ":00"). */
export const clockShort = (s: string): string => s.replace(/:00(?=\s?[AP]M)/g, '');

/** The locked-in number every organizer row uses (the server's count). */
const lockedNumOf = (t: AdminTournamentView): number => t.lockedIn ?? (t.tickets ?? []).filter((k) => k.place === 'spot' && !k.out).length;

/**
 * The gray line under the name: "Payments · pay by Mon 7 PM" ("pay by today 7 PM" on the day), "Payments · Pay by passed", "Payments · all
 * paid" (Zip 87: nobody left to pay), "Sign up · open", "Game night · 7:30 PM", "Done", "Canceled". `due`: how many still have to pay
 * (dueOf); left out, as before Zip 87.
 */
export function statusWords(t: AdminTournamentView, nowIso: string, tz: string, due?: number): string {
  const step = stepOf(t, isGameDay(t, nowIso, tz));
  if (step === null) return 'Canceled';
  if (step === 3) return 'Done';
  if (step === 2) return t.startSet ? `Game night · ${shortClock(t.start)}` : 'Game night';
  if (step === 1) {
    // Review fix: nobody left to remind because every spot is taken is not "all paid".
    if (due === 0 && (t.tickets ?? []).filter((k) => k.place === 'spot' && !k.out).length >= MAX_SPOTS) return 'Payments · every spot taken';
    if (due === 0) return 'Payments · all paid';
    if (t.payBy && Date.parse(nowIso) < Date.parse(t.payBy)) {
      const today = dayKeyOf(Date.parse(t.payBy), tz) === dayKeyOf(Date.parse(nowIso), tz);
      return `Payments · pay by ${clockShort(today ? `today ${payByLabel(t.payBy, tz).split(' ').slice(1).join(' ')}` : payByLabel(t.payBy, tz, t.finalDate))}`;
    }
    if (t.payBy && due !== undefined) return 'Payments · Pay by passed';
    return `Payments · ${lockedNumOf(t)} locked in`;
  }
  if (t.status === 'rescheduled') return 'Sign up · rescheduled';
  // Zip 115 (ADMIN 1): Pick your partner's sign up step.
  if (t.pickPartner && t.status === 'signup') return 'Sign up · pairs forming';
  if (t.status === 'date_picked') return 'Sign up · date picked';
  // Zip 142: sign-ups have no deadline, so no close day here. Zip 146: the line carries the style and the price ("Sign up · Americano · $18"), no "open".
  return `Sign up · ${styleShort(t)} · ${formatPrice(t.priceNowCents ?? t.ticketCents)}`;
}

/** "$14 each to the winners" (Locked doubles), "1st $14 · 2nd $7" (Americano, or the vote), or null when no prize is set. */
export function prizeWords(t: Pick<AdminTournamentView, 'format' | 'formatPending' | 'championCreditCents' | 'secondCreditCents'>): string | null {
  return prizeWordsFor(t.format === 'doubles' && !t.formatPending ? 'doubles' : 'americano', t.championCreditCents, t.secondCreditCents);
}

/** The prize words for the style the money line prices by (Locked doubles never counts a 2nd place: Zip 83). */
export function prizeWordsFor(style: 'doubles' | 'americano', championCents: number, secondCents: number): string | null {
  if (style === 'doubles') return championCents > 0 ? `${formatPrice(championCents)} each to the winners` : null;
  if (championCents <= 0 && secondCents <= 0) return null;
  return secondCents > 0 ? `1st ${formatPrice(championCents)} · 2nd ${formatPrice(secondCents)}` : `1st ${formatPrice(championCents)}`;
}

/** The style words on the When block ("Locked doubles", "Players vote"). */
export const styleShort = (t: Pick<AdminTournamentView, 'format' | 'formatPending' | 'pickPartner'>): string =>
  t.pickPartner ? 'Pick your partner' : t.formatPending ? 'Players vote' : formatName(t.format);

export interface MoneySheet {
  /** RIGHT NOW: tickets paid (players with a spot and a price, the organizer's $0 seat not one), their money, the courts, the prizes set (null:
   *  none set), and So far (paid - courts - prizes). */
  paidCount: number;
  paidCents: number;
  courtCents: number;
  prizesNowCents: number | null;
  soFarCents: number;
  /** IF ALL N PAY: N (the Plan's expected players), the tickets (N - 1: the organizer plays free), whether the organizer has a free seat. */
  expected: number;
  ticketsAllCents: number;
  freeSeat: boolean;
  /** The prizes counted: the ones set, else the style's full tier (suggested, not set yet). */
  prizeAllCents: number;
  prizeAllWords: string;
  prizeSuggested: boolean;
  /** You keep: tickets - courts - those prizes. */
  keepCents: number;
  /** The Money button's line ("+$42 if all pay"): THE money line (prizes as set), what Totals' Projected card counts for the open tournament. */
  buttonCents: number;
}

/**
 * Zip 86 (picture 7): the Money sheet, from the server's money line (shared/tournamentMoney.ts planMoney) and cost only, so it matches the Time
 * box, the Plan box, Finalize, the card and Totals to the cent. Null when the server sent no money line.
 */
export function moneySheet(t: AdminTournamentView): MoneySheet | null {
  const m = t.money;
  const c = t.cost;
  if (!m || !c) return null;
  const style = m.style ?? t.format;
  // Zip 130: the money line's prizes include the Overachiever award (its own line in the words); the boxes alone decide "set".
  const over = m.overCents ?? 0;
  const allSet = m.ticketsCents - m.courtCents - m.youCents;
  const setCents = allSet - over;
  // Review fix: the words follow the style the money line prices by, so they always name the amount counted. Zip 87: from that style's box;
  // a saved box at $0 is set too ("Medals only").
  const prizes = prizesOf(t);
  const box = prizes[style];
  const set = prizes.saved || setCents > 0;
  const overWords = over > 0 ? ` · Overachiever ${formatPrice(over)}` : '';
  const words = boxWords(style, box, formatPrice) + overWords;
  const full = topTier(style);
  const fullCents = tierCostCents(full, style);
  const prizeAllCents = (set ? setCents : fullCents) + over;
  return {
    paidCount: c.paidNow,
    // Zip 94: what those tickets really cost (some early); without an early bird exactly the count times the price, as before.
    paidCents: c.paidNowCents ?? c.paidNow * t.ticketCents,
    courtCents: m.courtCents,
    prizesNowCents: set ? allSet : over > 0 ? over : null,
    soFarCents: -c.nowCents,
    expected: t.expected ?? t.size,
    ticketsAllCents: m.ticketsCents,
    freeSeat: (t.tickets ?? []).some((k) => k.organizer && !k.out),
    prizeAllCents,
    prizeAllWords: set ? words : suggestionWords(full, style).replace(/^Suggested: /, '') + overWords,
    prizeSuggested: !set,
    keepCents: m.ticketsCents - m.courtCents - prizeAllCents,
    buttonCents: m.youCents,
  };
}

/**
 * Zip 107 (Alex approved the words): EVERYONE expected has paid. The tickets paid (moneySheet's paidCount, the organizer's free seat never
 * one) reach the tickets expected (moneySheet's expected less the organizer's free seat), and nobody on the list who can make the date is
 * still without a paid spot (the organizer and the standby line aside). Then "Right now" and "If all N pay" are the same numbers: the Money
 * button says "+$14 · all paid" and the sheet shows one block. Someone unpaid, or a new player who joins and has not paid: false again on the
 * next refresh. Drawn from what the card already has (no server call).
 */
export function moneyAllPaid(t: AdminTournamentView): boolean {
  const ms = moneySheet(t);
  if (!ms || t.status === 'canceled') return false;
  const want = Math.max(0, ms.expected - 1);
  if (want === 0 || ms.paidCount < want) return false;
  // Review fix: the one block's You keep must be the button's amount to the cent (an organizer who backed out, or none found, would count one
  // ticket more in Right now than in If all pay): otherwise the two blocks stay.
  if (ms.soFarCents !== ms.buttonCents) return false;
  const byId = new Map((t.tickets ?? []).map((k) => [k.playerId, k]));
  const going = t.finalDate ? t.signups.filter((s) => s.dates.includes(t.finalDate!)) : t.signups;
  return going.every((s) => {
    const k = byId.get(s.playerId);
    if (k?.organizer || k?.place === 'line') return true;
    return !!k && k.place === 'spot' && !k.out;
  });
}

/** Zip 107: the Money button's second line: "+$14 if all pay", or "+$14 · all paid" once everyone expected has paid (the same amount). */
export function moneyButtonWords(you: number, allPaid: boolean): string {
  const amount = you >= 0 ? `+${formatPrice(you)}` : `−${formatPrice(-you)}`;
  return allPaid ? `${amount} · all paid` : `${amount} if all pay`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip 87 (🎾87.card polish, pictures 1 and 3 to 8): the card's count, its four buttons over time, and the prize boxes.
// ---------------------------------------------------------------------------------------------------------------------

/** The prize boxes the view carries (an older server: from the columns, as before). */
export const prizesOf = (t: Pick<AdminTournamentView, 'prizes' | 'championCreditCents' | 'secondCreditCents'>): StylePrizes =>
  t.prizes ?? prizesOfRow({ champion_credit_cents: t.championCreditCents, second_credit_cents: t.secondCreditCents });

/** The style the plan prices by now (the box on top of the Prizes sheet, "Plan now"). */
export const plannedStyle = (t: Pick<AdminTournamentView, 'format' | 'money'>): 'doubles' | 'americano' => t.money?.style ?? t.format;

/**
 * Zip 87 (section 4): "6 of 10 locked in". The 10 is every player locked in, plus everyone else on the list who is not on standby (the organizer
 * too). Zip 169: that includes the people who never picked the final date ("Didn't pick Jan 19"), so 6 locked in, 3 counted and 2 who did not
 * pick read "6 of 11". The 6 is the server's locked-in count, as before. Before a date is picked: everyone on the list.
 */
export function ticketCount(t: Pick<AdminTournamentView, 'finalDate' | 'signups' | 'tickets' | 'lockedIn'>): { locked: number; total: number } {
  const tickets = (t.tickets ?? []).filter((k) => !k.out);
  const gold = new Set(
    tickets.filter((k) => k.place === 'spot' || (k.place !== 'line' && k.claimCents > 0 && k.creditCents + k.paidCents + k.claimCents >= k.priceCents)).map((k) => k.playerId),
  );
  const line = new Set(tickets.filter((k) => k.place === 'line').map((k) => k.playerId));
  // Zip 169 (Alex): the total also counts the people under "Didn't pick <date>" (on the list, never picked the final date). Only the total: the
  // locked-in count, the unpaid count, Remind and who gets texted stay as they were (dueOf and ticketGroups still keep them out).
  const rest = t.signups.filter((s) => !gold.has(s.playerId) && !line.has(s.playerId)).length;
  const locked = t.lockedIn ?? gold.size;
  return { locked, total: Math.max(locked, gold.size + rest) };
}

/** "6 of 10 locked in" or, once everyone who can make it is in, "All 10 locked in". */
export const ticketWords = (c: { locked: number; total: number }): string => (c.total > 0 && c.locked >= c.total ? `All ${c.total} locked in` : `${c.locked} of ${c.total} locked in`);

/**
 * Zip 170: the Players list's two "no ticket" groups, so the list and the card's numbers agree. Everyone on the list with no ticket yet is in
 * one of them: `noTicket` picked the final date (they are the card's unpaid, expected and remindable, dueOf) and `noDate` is on the list but never
 * picked it (own group "Didn't pick Jan 19", tag "No response", not counted anywhere). Before a date is picked everyone is `noTicket`.
 */
export function ticketGroups(t: Pick<AdminTournamentView, 'finalDate' | 'signups' | 'tickets'>): { noTicket: AdminTournamentView['signups']; noDate: AdminTournamentView['signups'] } {
  // Only the people the list shows elsewhere (a spot, the line, an I paid waiting): credit already on a ticket with nothing waiting is still unpaid.
  const has = new Set((t.tickets ?? []).filter((k) => !k.out && (k.place !== 'none' || k.claimCents > 0)).map((k) => k.playerId));
  const rest = t.signups.filter((s) => !has.has(s.playerId));
  if (!t.finalDate) return { noTicket: rest, noDate: [] };
  return { noTicket: rest.filter((s) => s.dates.includes(t.finalDate!)), noDate: rest.filter((s) => !s.dates.includes(t.finalDate!)) };
}

/**
 * Zip 87: who still has to pay: on the list, able to make the date, no spot, nothing paid in full, no I paid waiting, never the organizer; while
 * a spot can still be bought (tickets open, the night not started, a spot open). Before Pay by it is Zip 63's list (unpaidOf); after Pay by the
 * same people are past due.
 */
export function dueOf(t: AdminTournamentView): AdminTournamentView['signups'] {
  // No Pay by (a row from before tickets had one): nobody to remind (Remind says "No pay by set"), as before.
  if (t.status !== 'tickets' || !t.finalDate || !t.payBy || t.closed) return [];
  const tickets = t.tickets ?? [];
  if (tickets.filter((k) => k.place === 'spot' && !k.out).length >= MAX_SPOTS) return [];
  const byId = new Map(tickets.map((k) => [k.playerId, k]));
  return t.signups.filter((s) => {
    const k = byId.get(s.playerId);
    if (k?.organizer) return false;
    if (!s.dates.includes(t.finalDate!)) return false;
    return !k || (k.place !== 'spot' && k.creditCents + k.paidCents < k.priceCents && k.claimCents === 0);
  });
}

/** How a big button looks: solid green, soft green tint, amber tint, red tint, plain, or quiet (no fill, gray words, does nothing). */
export type ButtonTone = 'solid' | 'soft' | 'amber' | 'red' | 'plain' | 'quiet';
/** The second line's color (never bold, Zip 87). */
export type SubTone = 'green' | 'amber' | 'red' | 'gray' | 'white';

export interface CardButton {
  /** Zip 115: Pick your partner's card has Pairs in Players' place, Text group in Remind's, and on game day Teams and Courts. */
  key: 'tickets' | 'remind' | 'teams' | 'rounds' | 'prizes' | 'money' | 'pairs' | 'textgroup' | 'courts';
  title: string;
  sub: string;
  tone: ButtonTone;
  subTone: SubTone;
}

/**
 * Zip 87 (pictures 3 to 8): the four buttons during Payments and on game day before the night, by time:
 * Tickets: soft green "6 of 10 locked in" until everyone who can make it is in, then solid "All 10 locked in".
 * Remind: plain, amber words "4 haven't paid"; on the Pay by day an amber tint "2 left · due 7 PM"; after Pay by with someone unpaid a red tint
 *   "1 past due"; nobody to remind: quiet ("Everyone paid", "Every spot taken", "No pay by set"). On game day the spot is Teams (Locked doubles)
 *   or Rounds (Americano: always soft green "6 rounds ready", nothing to do). Locked doubles: amber "Draft before 7:30" until published, then
 *   soft green "5 teams set".
 * Prizes: plain "Not set yet"; on game day amber "Set before tonight"; once set soft green ("$14 each to winners"), never solid.
 * Money: plain; the line green at 0 or more ("+$42 if all pay"), red below ("−$6 if all pay"); on game day with prizes set "You keep +$14".
 */
export function cardButtons(t: AdminTournamentView, nowIso: string, tz: string, pairs?: string): CardButton[] {
  const now = Date.parse(nowIso);
  const gameDay = isGameDay(t, nowIso, tz);
  const count = ticketCount(t);
  const all = count.total > 0 && count.locked >= count.total;
  // Zip 92 (DESIGN: one green button per card): while the card shows the solid green Start now, "All 8 locked in" takes its soft style.
  const solid = all && !t.startNow;
  // Zip 170 (Alex): green only when EVERYONE is locked in; otherwise the plain button with the gray second line (like Prizes "Not set yet").
  const out: CardButton[] = [
    {
      key: 'tickets',
      title: 'Players',
      sub: ticketWords(count),
      tone: !all ? 'plain' : solid ? 'solid' : 'soft',
      subTone: !all ? 'gray' : solid ? 'white' : 'green',
    },
  ];
  const start = shortClock(t.start).replace(/ [AP]M$/, '');
  // Zip 115 (ADMIN 1 and 5): Pick your partner. Before game day: Pairs ("4 pairs · 2 waiting · 1 looking", the line `pairs` the card counts)
  // and Text group (Messages with everyone's number and the invite). Game day: Teams ("Lock before 7:30" until the pairs are locked, then
  // "4 teams · locked") and Courts (the venue's numbers: "15 and 16", amber "Set courts" until set).
  if (t.pickPartner) {
    out.length = 0;
    if (gameDay) {
      const d = t.day;
      const done = !!d && d.phase === 'published';
      out.push(done ? { key: 'teams', title: 'Teams', sub: `${d!.teams.length} teams · locked`, tone: 'soft', subTone: 'green' } : { key: 'teams', title: 'Teams', sub: `Lock before ${start}`, tone: 'amber', subTone: 'amber' });
      const nums = d?.courtNumbers ?? null;
      out.push(nums && nums.length ? { key: 'courts', title: 'Courts', sub: nums.join(' and '), tone: 'plain', subTone: 'amber' } : { key: 'courts', title: 'Courts', sub: 'Set courts', tone: 'amber', subTone: 'amber' });
    } else {
      out.push({ key: 'pairs', title: 'Pairs', sub: pairs ?? '', tone: 'soft', subTone: 'green' });
      out.push({ key: 'textgroup', title: 'Text group', sub: 'Invite everyone', tone: 'plain', subTone: 'amber' });
    }
  }
  if (gameDay && !t.pickPartner) {
    if (t.format === 'americano') {
      // Alex (round 2): Americano has no draft; the rounds are made by the site, so there is nothing to do: always soft, the real count.
      const n = t.rounds?.plan.rounds;
      out.push({ key: 'rounds', title: 'Rounds', sub: n ? `${n} rounds ready` : 'Rounds ready', tone: 'soft', subTone: 'green' });
    } else {
      const d = t.day;
      const done = !!d && d.phase === 'published';
      out.push(done ? { key: 'teams', title: 'Teams', sub: `${d!.teams.length} teams set`, tone: 'soft', subTone: 'green' } : { key: 'teams', title: 'Teams', sub: `Draft before ${start}`, tone: 'amber', subTone: 'amber' });
    }
  } else if (!t.pickPartner) {
    const due = dueOf(t).length;
    const passed = !!t.payBy && now >= Date.parse(t.payBy);
    if (due === 0) {
      const why = !t.payBy ? 'No pay by set' : (t.tickets ?? []).filter((k) => k.place === 'spot' && !k.out).length >= MAX_SPOTS ? 'Every spot taken' : 'Everyone paid';
      out.push({ key: 'remind', title: 'Remind', sub: why, tone: 'quiet', subTone: 'gray' });
    } else if (passed) {
      out.push({ key: 'remind', title: 'Remind', sub: `${due} past due`, tone: 'red', subTone: 'red' });
    } else if (t.payBy && dayKeyOf(Date.parse(t.payBy), tz) === dayKeyOf(now, tz)) {
      out.push({ key: 'remind', title: 'Remind', sub: `${due} left · due ${clockShort(payByLabel(t.payBy, tz).split(' ').slice(1).join(' '))}`, tone: 'amber', subTone: 'amber' });
    } else {
      out.push({ key: 'remind', title: 'Remind', sub: `${due} ${due === 1 ? 'hasn’t' : 'haven’t'} paid`, tone: 'plain', subTone: 'amber' });
    }
  }
  const prizes = prizesOf(t);
  const style = plannedStyle(t);
  const box = prizes[style];
  const set = prizes.saved || boxCostCents(style, box) > 0;
  out.push(
    set
      ? { key: 'prizes', title: 'Prizes', sub: boxWords(style, box, formatPrice), tone: 'soft', subTone: 'green' }
      : gameDay
        ? { key: 'prizes', title: 'Prizes', sub: 'Set before tonight', tone: 'amber', subTone: 'amber' }
        : { key: 'prizes', title: 'Prizes', sub: 'Not set yet', tone: 'plain', subTone: 'gray' },
  );
  if (t.money) {
    const you = t.money.youCents;
    const amount = you >= 0 ? `+${formatPrice(you)}` : `−${formatPrice(-you)}`;
    // Zip 107: everyone expected paid: "+$14 · all paid" (the same amount). Game day with prizes set keeps "You keep +$14".
    out.push({ key: 'money', title: 'Money', sub: gameDay && set ? `You keep ${amount}` : moneyButtonWords(you, moneyAllPaid(t)), tone: 'plain', subTone: you >= 0 ? 'green' : 'red' });
  }
  return out;
}

/** The pill on the card's head: amber "4 unpaid" while anyone still has to pay (also past Pay by), else green "10 locked in". */
export function pillOf(t: AdminTournamentView): { words: string; unpaid: boolean } {
  const due = t.status === 'tickets' ? dueOf(t).length : 0;
  return due > 0 ? { words: `${due} unpaid`, unpaid: true } : { words: `${lockedNumOf(t)} locked in`, unpaid: false };
}

/**
 * Zip 118 (Alex: courts are booked ahead, about $24 a half hour for 2 courts, so say early how long the night really needs): THE END TIME FROM
 * THE PLAYER COUNT. The shortest booking (30 minute steps, 1.5 to 4 hours) in which the plan (shared/tournamentPlan.ts: 16 minute rounds to 11,
 * the 10 minute warm-up, 20 minutes kept free) gives everyone a full night: games to 11 and the fairness rule's minimum of regular games
 * (Locked doubles 3, Americano 4), in the style the count plays. Bonus rounds on a fast night are upside on top. Words:
 *   "8 players fit in 2 hours, ends 9:30 PM. Saves about $24."     less court time is enough
 *   "10 players fit in 2.5 hours, ends 10 PM."                      the booking is right
 *   "14 players need 3 hours, 7 to 10 PM. About $24 more."          more court time (the end moves later up to 10 PM, then the start earlier)
 * A suggestion only: the organizer changes the time himself (nothing is booked, moved or charged). Null below 6 players or with nothing that
 * gives a full night within an hour and a half more. No server call.
 */
export function endTimeLine(o: { n: number; courts: number; start: number; minutes: number; format: 'doubles' | 'americano'; partner?: boolean }): { text: string; start: number; minutes: number } | null {
  const { n } = o;
  if (n < MIN_PLAYERS) return null;
  const style = styleAtClose(o.format, n, !!o.partner);
  const full = (minutes: number) => {
    // Zip 115: Pick your partner plans its pairs with its spare time rule (the regular games count the repeats).
    const plan = o.partner ? partnerPlan(n - (n % 2), o.courts, minutes) : nightPlan(n, o.courts, minutes, style);
    const each = gamesEachOf(plan, n);
    const min = plan.style === 'americano' ? AMERICANO_MIN_GAMES : 3;
    return plan.fits && plan.gameTo === 11 && each >= min;
  };
  const hours = (m: number) => `${m % 60 === 0 ? m / 60 : (m / 60).toFixed(1)} ${m === 60 ? 'hour' : 'hours'}`;
  const clock = (m: number) => shortClock(((m % 1440) + 1440) % 1440).replace(':00 ', ' ');
  const money = (m: number) => formatPrice(Math.round((o.courts * m * COURT_CENTS_PER_HOUR) / 60));
  const who = `${n} players`;
  if (full(o.minutes)) {
    let least = o.minutes;
    while (least - 30 >= 90 && full(least - 30)) least -= 30;
    if (least < o.minutes) return { text: `${who} fit in ${hours(least)}, ends ${clock(o.start + least)}. Saves about ${money(o.minutes - least)}.`, start: o.start, minutes: least };
    return { text: `${who} fit in ${hours(o.minutes)}, ends ${clock(o.start + o.minutes)}.`, start: o.start, minutes: o.minutes };
  }
  const end = o.start + o.minutes;
  for (let add = 30; add <= 90 && o.minutes + add <= 240; add += 30) {
    if (!full(o.minutes + add)) continue;
    // The venue closes at 10 PM most nights: the end moves later up to 10 PM, the rest of the time goes before the start (review).
    const toEnd = Math.max(0, Math.min(add, 22 * 60 - end));
    const from = o.start - (add - toEnd);
    return { text: `${who} need ${hours(o.minutes + add)}, ${clock(from).replace(/ [AP]M$/, '')} to ${clock(end + toEnd)}. About ${money(add)} more.`, start: from, minutes: o.minutes + add };
  }
  return null;
}

/**
 * Zip 92 (Alex): THE COURT TIME LINE on the organizer's tournament card before the night, one quiet gray line that follows the count locked in.
 * Zip 170 (Alex): one short line from the site's own recommended plan for that count (suggestedPlan: courts and hours; nightPlan: games each),
 * with no money: "6 players · 1 court · 2.5 hr · 4 games each". Americano: the games each player gets; Locked doubles: the games each team plays
 * (the same number endTimeLine uses). Null below 6 locked in. A suggestion only: nothing is booked or changed.
 */
export function courtTimeLine(t: Pick<AdminTournamentView, 'finalDate' | 'signups' | 'tickets' | 'lockedIn' | 'courts' | 'start' | 'minutes' | 'format' | 'pickPartner'>): string | null {
  if (!t.finalDate) return null;
  const n = ticketCount(t).locked;
  if (n < MIN_PLAYERS) return null;
  const { courts, minutes } = suggestedPlan(n);
  const style = styleAtClose(t.format === 'americano' ? 'americano' : 'doubles', n, !!t.pickPartner);
  const plan = t.pickPartner ? partnerPlan(n - (n % 2), courts, minutes) : nightPlan(n, courts, minutes, style);
  const each = gamesEachOf(plan, n);
  if (each < 1) return null;
  const hr = minutes % 60 === 0 ? String(minutes / 60) : (minutes / 60).toFixed(1);
  return `${n} players · ${courts} ${courts === 1 ? 'court' : 'courts'} · ${hr} hr · ${each} games each`;
}

/** Games each player (Americano) or each team (Locked doubles) gets in a plan: the number endTimeLine's fairness rule uses. */
function gamesEachOf(plan: NightPlan, n: number): number {
  return plan.style === 'americano' ? Math.floor((plan.rounds * (plan.onCourt ?? 4)) / Math.min(n, MAX_SPOTS)) : regularGames(plan);
}

/** Locked doubles: the fewest regular games a team gets (round robin: every other team; pools: the smaller pool's other teams). */
function regularGames(plan: NightPlan): number {
  const s = plan.doubles;
  if (!s) return 0;
  if (s.shape !== 'pools') return s.teams - 1;
  return Math.floor(s.teams / 2) - 1;
}
