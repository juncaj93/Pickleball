// Zip 12, "Show last screen at once" (SPEED_LAST_SCREEN, server/speed.ts). A returning player's phone draws the last screen it saw
// at once (games, court status, balls, names), tagged "as of 2:14 PM", with every button held, then swaps in the fresh answer.
//
// What is kept on the phone (localStorage, this browser only): what that player already SEES on Home (the tables of fields below). Games
// still to come, who is in, guests, courts, the tournament banner, medals, alerts that are only words. NEVER money of any kind (no price,
// no "$14 due", no credit, no cash out; the one status kept is the player's own ticket words, "Locked in" or "Spot held"), no phone numbers, no Venmo names, nobody else's payments, nothing organizer-only,
// and nothing for the admin screen. The organizer's View as, the demo and Pretend never read or write it.
//
// It is thrown away when: the server's answer no longer says lastScreen (switched off), the player changes name ("not you?") or the
// phone has no name, it is older than 3 hours (then the normal loading shimmer shows), the app version changed, it belongs to another address (/ vs a /g/ link), or
// anything about it cannot be read. Every read and write is inside try/catch: if storage fails, the site works exactly as today.

import type { GroupView, PlayerSessionView } from '../shared/api';
import type { PlayerTicketsView, PlayerTournamentView, TourAwardsView } from '../shared/tournament';
import { ticketStateOf } from '../shared/tournamentNudge';
import { LAST_SCREEN_MAX_AGE_MS } from '../shared/speed';
import { formatShortDate, formatTime, formatWeekday, localParts } from '../shared/time';
import { startMsOf } from '../shared/tournamentTickets';

/** "as of 2:14 PM" (Eastern, 12-hour); a copy from an earlier day says the day too: "as of Fri 2:14 PM". */
export function asOfText(savedAt: number, tz: string, nowMs = Date.now()): string {
  const iso = new Date(savedAt).toISOString();
  const same = formatShortDate(iso, tz) === formatShortDate(new Date(nowMs).toISOString(), tz);
  return `as of ${same ? '' : `${formatWeekday(iso, tz).slice(0, 3)} `}${formatTime(iso, tz)}`;
}

export const LAST_SCREEN_KEY = 'pb_last_screen';

/** What sits in storage. `view` is a GroupView with every money and private field emptied (see sanitize). */
export interface SavedScreen {
  build: string;
  /** The address it belongs to: 'plain' (the site address) or the /g/ key. */
  page: string;
  meId: string;
  savedAt: number;
  view: GroupView;
  /** How many medals the header shows by the name. */
  medals?: number;
  /**
   * Sizes only, so the saved copy takes the same room as the screen it copies and nothing slides when the fresh one lands: the page width they
   * were measured at, the height of everything above the games list (the Pay card, notices), and each card's height. Never what is in them.
   */
  layout?: SavedLayout;
}

export interface SavedLayout {
  width: number;
  lead: number;
  /** The live list in order: each section line (by its tier), each card (by game id, with its height), and the tournament's row. */
  items: ({ kind: 'line'; tier: string } | { kind: 'card'; id: string; h: number; /** Where the card's words start, from its top. */ c?: number; /** The height of the card's money row (room only). */ m?: number; /** Zip 195: how far in "Remove guest" starts on that row. */ g?: number } | { kind: 'tour'; h: number })[];
  /** Each thing above the list: where it starts and how tall it is. 'hold' is room only (money, one-time cards). */
  above?: { kind: AboveKind; top: number; h: number }[];
  /** Zip 192: one block above the list holds two cards (an alert or the pay countdown in the tournament block, two time changes). */
  many?: boolean;
  /** The pay countdown card inside the tournament block: room only. */
  countdown?: number;
  /** The width of the credit chip in the header: room only. */
  chip?: number;
}
export type AboveKind = 'quick' | 'tour' | 'time' | 'future' | 'hold';
const ABOVE: [AboveKind, string][] = [['quick', '.tc-wrap[data-quick]'], ['tour', '.tc-wrap'], ['time', '.ts-bars'], ['future', '[data-future-toggle]']];

const round = (n: number) => Math.round(n * 100) / 100;

/** Reads the sizes of the live player screen as it is drawn now (null when it is not on screen). */
export function measureLayout(): SavedLayout | null {
  try {
    const main = document.querySelector('main.page');
    const list = main?.querySelector('.schedule:not([data-saved-copy])');
    const future = main?.querySelector('[data-future-toggle]');
    if (!main || (!list && !future)) return null;
    const top = main.getBoundingClientRect().top + parseFloat(getComputedStyle(main).paddingTop || '0');
    const items: SavedLayout['items'] = [];
    Array.from(list?.children ?? []).forEach((el) => {
      const e = el as HTMLElement;
      if (e.matches('.week-break:not(.filter-only)')) {
        const tier = /tier-(this|next|later)/.exec(e.className)?.[1];
        if (tier) items.push({ kind: 'line', tier });
      } else if (e.matches('article.sched[id^="row-"]:not(.leaving)')) {
        const box = e.getBoundingClientRect();
        const first = e.querySelector('.sched-body')?.firstElementChild;
        const c = first ? round(first.getBoundingClientRect().top - box.top) : undefined;
        const row = e.querySelector('.sched-money:not(:has([data-join], [data-full]))');
        const m = row?.getBoundingClientRect().height;
        const link = m ? row!.querySelector('[data-remove-guest]') : null;
        const g = link ? round(link.getBoundingClientRect().left - row!.getBoundingClientRect().left) : 0;
        items.push({ kind: 'card', id: e.id.slice(4), h: round(box.height), ...(c !== undefined ? { c } : {}), ...(m ? { m: round(m) } : {}), ...(g > 0 ? { g } : {}) });
      } else if (e.matches('article.tl-row')) items.push({ kind: 'tour', h: round(e.getBoundingClientRect().height) });
    });
    const above: NonNullable<SavedLayout['above']> = [];
    for (const el of Array.from(main.children)) {
      if (el === list) break;
      const box = el.getBoundingClientRect();
      if (el.matches('.schedule, .m-ptr, .sr-only') || box.height <= 0 || getComputedStyle(el).position === 'fixed') continue;
      above.push({ kind: ABOVE.find(([, sel]) => el.matches(sel))?.[0] ?? 'hold', top: round(box.top - top), h: round(box.height) });
    }
    const countdown = main.querySelector('[data-pay-countdown]')?.getBoundingClientRect().height;
    const chip = document.querySelector('.topbar.ph-head [data-credit-chip]')?.getBoundingClientRect().width;
    return {
      width: window.innerWidth,
      lead: list ? Math.max(0, round(list.getBoundingClientRect().top - top)) : 0,
      items,
      above,
      ...(main.querySelector(':scope > .tc-wrap > :not(dialog) ~ :not(dialog), :scope > .ts-bars > .ac ~ .ac') ? { many: true } : {}),
      ...(countdown ? { countdown: round(countdown) } : {}),
      ...(chip ? { chip: round(chip) } : {}),
    };
  } catch {
    return null;
  }
}

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
const browserStore = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
const build = () => (typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'test');

/** A game the saved copy may show: not over at `nowMs`. A canceled game still has its card (words only), so it is kept too. */
export function keepGame(s: PlayerSessionView, nowMs: number): boolean {
  return !s.past && Date.parse(s.endsAt) > nowMs;
}

// ---- What the saved copy keeps. EVERY field the player's Home gets is listed here (tests/zip180-saved-fields.test.ts fails otherwise). ----
// A new field? Add it below: KEEP if the screen draws it (then draw it in the saved copy too), or out('why') to leave it off the phone.
// Never keep money (a price, owed, paid, credit), a phone number, a Venmo name or anything organizer-only.
export const KEEP = 'keep';
export type Rule = typeof KEEP | { out: string };
const out = (why: string): Rule => ({ out: why });
export type Fields<T> = { [K in keyof T]-?: Rule };
const MONEY = out('money');
const TAP = out('only changes what a tap does, and nothing can be tapped in the copy');
const OLD = out('old field, always empty, read only by a page opened before a deploy');
const NOT_DRAWN = out('not drawn on Home');

type Session = PlayerSessionView;
type Mine = NonNullable<Session['mine']>;
type Tickets = PlayerTicketsView;

export const GROUP_VIEW_FIELDS: Fields<GroupView> = {
  group: KEEP, players: KEEP, me: KEEP, viewingAs: KEEP, dismissed: KEEP, timeShift: KEEP,
  motion: out('the copy stands still'),
  payAlways: MONEY, payNote: MONEY, paySheet: MONEY, lateFees: MONEY, shortGames: MONEY,
  playerFix1: KEEP, instantTaps: TAP, tapGuardFix: TAP, guestSpot: KEEP, homeCollapse: KEEP, tonightGlow: KEEP, colorCleanup: KEEP,
  playerCardsSimple: KEEP, cardTimeButtons: KEEP, alertCards: KEEP, directLoad: TAP, lastScreen: KEEP, seatDots: KEEP,
  christmasSkin: out('the phone already remembers the holiday look (public/theme-2.js)'),
  christmasSkinMe: out('the phone already remembers the holiday look (public/theme-2.js)'),
  homeScreenTip: out('a one-time tip the phone decides about after the load'),
  goToAdmin: KEEP, autoIn: KEEP, previewCalm: KEEP, unpaidNudge: MONEY, gameDayCard: KEEP, gameDayTest: KEEP,
  afterGameCard: MONEY, afterGame: MONEY, extension: MONEY, preview: out('preview links only'), feeNotices: MONEY, moneyNotes: MONEY,
  ticketsOwed: MONEY, tournament: KEEP, quickTourney: KEEP, tourAwards: KEEP, now: KEEP, sessions: KEEP, owed: MONEY, payDue: MONEY, credit: MONEY,
  version: out('the copy is never compared with the server'),
};
export const GROUP_FIELDS: Fields<GroupView['group']> = {
  name: KEEP, timezone: KEEP, venmoUrl: out('Venmo name'), organizerName: KEEP, zelleNumber: out('phone number'), priceCents: MONEY, maxPlayers: KEEP, usualMinutes: KEEP,
};
export const ME_FIELDS: Fields<NonNullable<GroupView['me']>> = { id: KEEP, name: KEEP, paysAnotherWay: MONEY };
export const SESSION_FIELDS: Fields<Session> = {
  id: KEEP, startsAt: KEEP, endsAt: KEEP, canceled: KEEP, cancelReason: KEEP, court: KEEP, court2: KEEP, courts: KEEP, started: KEEP,
  bookingStatus: KEEP, venueName: KEEP, confirmed: KEEP, openSpots: KEEP, countText: KEEP, atLimit: KEEP, waitlist: OLD, full: OLD, joinAs: OLD,
  holiday: KEEP, courtState: KEEP, extra: KEEP, note: KEEP, bookingOpen: KEEP, bookingOpensAt: KEEP, past: KEEP, finalized: MONEY,
  canceledCreditCents: MONEY, shortGame: MONEY, confirmationOpen: KEEP, dropCutoffAt: KEEP, mine: KEEP, timeAsk: KEEP,
};
export const CONFIRMED_FIELDS: Fields<Session['confirmed'][number]> = { name: KEEP, attendanceConfirmed: KEEP, guestOf: KEEP };
export const MINE_FIELDS: Fields<Mine> = {
  status: KEEP, attendanceConfirmed: KEEP, waitlistPosition: OLD, promotion: OLD, shareCents: MONEY, paymentStatus: MONEY, selfPaid: MONEY,
  takeBackUntil: MONEY, verifying: MONEY, signupAt: KEEP, oweCents: MONEY, claimCents: MONEY, dropCreditCents: MONEY, dropCashCents: MONEY,
  dropClaimCents: MONEY, standby: KEEP, creditCents: MONEY, paidEarlierCents: MONEY, paidWithCredit: MONEY, useCreditCents: MONEY,
  lateDrop: MONEY, guest: KEEP, guests: KEEP, guestOwed: MONEY, guestsOwed: MONEY, lateFee: MONEY, creditBackCents: MONEY,
  // Zip 204: the note says money and follows whether they paid; like Pay it is not drawn in the copy (its room is held with the money row).
  deadline: MONEY,
};
export const GUEST_FIELDS: Fields<NonNullable<Mine['guests']>[number]> = { name: KEEP, status: KEEP, shareCents: MONEY };
export const AWARDS_FIELDS: Fields<TourAwardsView> = { ticker: KEEP, congrats: out('the prize card: money and a surprise'), medals: KEEP };
export const TOURNAMENT_FIELDS: Fields<PlayerTournamentView> = {
  id: KEEP, name: KEEP, quick: KEEP, format: KEEP, status: KEEP, start: KEEP, minutes: KEEP, openDates: KEEP, finalDate: KEEP, names: KEEP, going: KEEP, me: KEEP,
  formatTbd: KEEP, startSet: KEEP, styleTbd: KEEP, timeNote: KEEP, formatAlert: KEEP,
  lockedLevel: NOT_DRAWN, onlyMe: KEEP, tickets: KEEP, canceled: MONEY, downgrade: out('its words say what came back as money'),
  downgraded: KEEP, day: KEEP, reveal: out('an animation that plays once, not something to replay from a copy'), results: KEEP,
  levelCounts: NOT_DRAWN, previousLevel: NOT_DRAWN, recommendedLevel: NOT_DRAWN, partner: KEEP, savedCanceledMoney: KEEP,
};
export const TICKETS_FIELDS: Fields<Tickets> = {
  size: KEEP, full: KEEP, priceCents: MONEY, early: MONEY, payBy: KEEP, closed: KEEP, started: KEEP, dropClosed: KEEP, dropKeeps: MONEY,
  freed: KEEP, locked: KEEP, line: KEEP, mine: KEEP, saved: KEEP,
};
export const TICKET_MINE_FIELDS: Fields<NonNullable<Tickets['mine']>> = {
  place: KEEP, creditCents: MONEY, paidCents: MONEY, claimCents: MONEY, owedCents: MONEY, takeBackUntil: MONEY, verifying: MONEY,
};

/** Only the fields marked KEEP. */
function pick<T extends object>(from: T, rules: Fields<T>): Partial<T> {
  const to: Partial<T> = {};
  for (const k of Object.keys(rules) as (keyof T)[]) if (rules[k] === KEEP && from[k] !== undefined) to[k] = from[k];
  return to;
}

/** The card's own fields. Your seat keeps only in / waiting / out and your guests' names; every amount the card code reads is zero. */
function sanitizeGame(s: PlayerSessionView, nowMs: number): PlayerSessionView {
  const guest = (x: NonNullable<Mine['guest']>) => ({ ...pick(x, GUEST_FIELDS), shareCents: 0 }) as NonNullable<Mine['guest']>;
  const m = s.mine;
  return {
    ...(pick(s, SESSION_FIELDS) as PlayerSessionView),
    started: nowMs >= Date.parse(s.startsAt),
    confirmed: s.confirmed.map((p) => pick(p, CONFIRMED_FIELDS) as Session['confirmed'][number]),
    past: false,
    finalized: null,
    mine: m
      ? {
          ...(pick(m, MINE_FIELDS) as Mine),
          ...(m.guest ? { guest: guest(m.guest) } : {}),
          ...(m.guests ? { guests: m.guests.map(guest) } : {}),
          shareCents: null,
          paymentStatus: 'not_applicable',
          selfPaid: false,
          oweCents: 0,
          dropCreditCents: 0,
          dropCashCents: 0,
          dropClaimCents: 0,
          creditCents: 0,
          paidEarlierCents: 0,
          paidWithCredit: false,
          useCreditCents: 0,
          lateFee: null,
          creditBackCents: 0,
        }
      : null,
  };
}

/** The tournament card, banner and night view. The ticket's money becomes `saved`: only where they stand, so the card draws the same state. */
function sanitizeTournament(t: PlayerTournamentView): PlayerTournamentView {
  const k = t.tickets;
  const copy = pick(t, TOURNAMENT_FIELDS) as PlayerTournamentView;
  if (t.me) copy.me = { level: 0, dates: t.me.dates };
  if (t.downgrade) copy.downgraded = true;
  if (t.canceled && t.canceled.backCents + t.canceled.claimCents > 0) copy.savedCanceledMoney = true;
  // A tie wheel that was just spun would replay (and be marked as seen) from the copy.
  if (t.day && t.day.kind !== 'americano' && t.day.tie) copy.day = { ...t.day, tie: { ...t.day.tie, spunAt: undefined } };
  if (k) {
    const m = k.mine;
    const held = !!m && m.creditCents + m.paidCents + m.claimCents >= k.priceCents;
    copy.tickets = {
      ...(pick(k, TICKETS_FIELDS) as Tickets),
      priceCents: 0,
      mine: m ? { ...(pick(m, TICKET_MINE_FIELDS) as NonNullable<Tickets['mine']>), creditCents: 0, paidCents: 0, claimCents: 0, owedCents: 0 } : null,
      saved: { state: ticketStateOf(t), held, early: !!k.early },
    };
  }
  return copy;
}

/**
 * The copy that may be kept: a GroupView with ONLY what Home draws (the tables above). Money is emptied or zero (price 0, nothing owed,
 * no credit).
 */
export function sanitize(v: GroupView, nowMs: number): GroupView {
  const awards = v.tourAwards ? (pick(v.tourAwards, AWARDS_FIELDS) as TourAwardsView) : undefined;
  return {
    ...(pick(v, GROUP_VIEW_FIELDS) as GroupView),
    group: { ...(pick(v.group, GROUP_FIELDS) as GroupView['group']), venmoUrl: null, priceCents: 0 },
    me: v.me ? (pick(v.me, ME_FIELDS) as NonNullable<GroupView['me']>) : null,
    viewingAs: false,
    // Only the closed alerts the copy draws: a credit alert's key carries the cents, so it never goes on the phone.
    ...(v.dismissed ? { dismissed: v.dismissed.filter((k) => /^(format|partner|day):/.test(k)) } : {}),
    ...(v.tournament ? { tournament: sanitizeTournament(v.tournament) } : {}),
    ...(v.quickTourney ? { quickTourney: sanitizeTournament(v.quickTourney) } : {}),
    ...(awards ? { tourAwards: awards } : {}),
    lastScreen: true,
    now: new Date(nowMs).toISOString(),
    sessions: v.sessions.filter((s) => keepGame(s, nowMs)).map((s) => sanitizeGame(s, nowMs)),
    owed: [],
    payDue: [],
    credit: { balanceCents: 0, usableCents: 0, pending: null, history: [] },
    version: '',
  };
}

/** The medals by the name in the header: a prize card not yet opened keeps its medal hidden there, on the copy too. */
function headMedals(v: GroupView): number {
  const c = v.tourAwards?.congrats;
  const all = v.me ? (v.tourAwards?.medals?.[v.me.name] ?? 0) : 0;
  return Math.max(0, all - (c?.laterMedals ?? 0) - (c?.medalCounted ? 1 : 0));
}

/** Keep this answer for next time, if the server said so; otherwise throw away any old copy. Never for View as or the demo. */
export function saveLastScreen(page: string, v: GroupView, nowMs = Date.now(), store: Store | null = browserStore(), layout: SavedLayout | null = null): void {
  if (!store) return;
  try {
    if (v.lastScreen !== true || !v.me || v.viewingAs) {
      store.removeItem(LAST_SCREEN_KEY);
      return;
    }
    const saved: SavedScreen = { build: build(), page, meId: v.me.id, savedAt: nowMs, view: sanitize(v, nowMs), medals: headMedals(v), ...(layout ? { layout } : {}) };
    store.setItem(LAST_SCREEN_KEY, JSON.stringify(saved));
  } catch {
    try {
      store.removeItem(LAST_SCREEN_KEY);
    } catch {
      /* storage not usable: nothing kept */
    }
  }
}

export function clearLastScreen(store: Store | null = browserStore()): void {
  try {
    store?.removeItem(LAST_SCREEN_KEY);
  } catch {
    /* nothing to do */
  }
}

/** Its day is over (and an hour after its end, for a game that runs past midnight). */
function quickOver(t: PlayerTournamentView, tz: string, nowMs: number): boolean {
  if (!t.finalDate) return false;
  const p = localParts(nowMs, tz);
  const today = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  return today > t.finalDate && nowMs >= startMsOf(t.finalDate, t.start, tz) + ((t.minutes ?? 0) + 60) * 60_000;
}

/**
 * The saved copy for this address, ready to draw (games that have ended since are left out, the clock is now), or null. Anything
 * old, from another build or address, or unreadable is thrown away.
 */
export function readLastScreen(page: string, nowMs = Date.now(), store: Store | null = browserStore()): SavedScreen | null {
  if (!store) return null;
  try {
    const text = store.getItem(LAST_SCREEN_KEY);
    if (!text) return null;
    const saved = JSON.parse(text) as SavedScreen;
    const fresh = saved && saved.build === build() && typeof saved.savedAt === 'number' && nowMs - saved.savedAt < LAST_SCREEN_MAX_AGE_MS && saved.savedAt <= nowMs + 60_000;
    if (!fresh || !saved.view || !saved.view.me || saved.view.me.id !== saved.meId || !Array.isArray(saved.view.sessions)) {
      store.removeItem(LAST_SCREEN_KEY);
      return null;
    }
    if (saved.page !== page) return null;
    const sessions = saved.view.sessions.filter((s) => keepGame(s, nowMs)).map((s) => ({ ...s, started: nowMs >= Date.parse(s.startsAt) }));
    // Size notes that are not exactly what this code writes are left out (the copy is then drawn without them).
    const items = saved.layout?.items;
    const goodLayout =
      !!saved.layout &&
      typeof saved.layout.width === 'number' &&
      typeof saved.layout.lead === 'number' &&
      Array.isArray(items) &&
      items.every(
        (it) =>
          !!it &&
          typeof it === 'object' &&
          ((it.kind === 'line' && (it.tier === 'this' || it.tier === 'next' || it.tier === 'later')) ||
            (it.kind === 'tour' && typeof it.h === 'number') ||
            (it.kind === 'card' && typeof it.id === 'string' && typeof it.h === 'number' && (it.c === undefined || typeof it.c === 'number') && (it.m === undefined || typeof it.m === 'number'))),
      ) &&
      (saved.layout.above === undefined || (Array.isArray(saved.layout.above) && saved.layout.above.every((a) => !!a && typeof a.top === 'number' && typeof a.h === 'number' && typeof a.kind === 'string')));
    const { layout: _layout, ...rest } = saved;
    // Zip 183: last night's Pickup tourney leaves the copy when the site drops it (server/quick.ts onItsDay), and the sizes measured with it.
    const { quickTourney: quick, ...others } = saved.view;
    const gone = !!quick && quickOver(quick, saved.view.group?.timezone ?? 'America/New_York', nowMs);
    return { ...rest, ...(goodLayout && !gone ? { layout: saved.layout } : {}), view: { ...(gone ? (others as GroupView) : saved.view), now: new Date(nowMs).toISOString(), sessions } };
  } catch {
    clearLastScreen(store);
    return null;
  }
}
