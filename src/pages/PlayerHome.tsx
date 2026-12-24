import { actingWhoChanged, InstantContext, markPressed, useInstant, useInstantRoot, useInstantTracker } from '../InstantTaps';
import { iPaidPatch } from '../playerPatches';
import type { ClaimVia } from '../../shared/payCheck';
import { createContext, Fragment, lazy, type ReactNode, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SITE_NAME } from '../../shared/settings';
import { setSiteName } from '../siteName';
import type { GroupView, PlayerSessionView } from '../../shared/api';
import { formatPrice, venmoNote, venmoPayUrl } from '../../shared/money';
import { NO_VENMO_STAY_MS, noVenmoMessage, watchVenmoLaunch } from '../venmoFallback';
import { creditBackNote } from '../../shared/pricing';
import { moneyNoteParts } from '../../shared/moneyNote';
import { zonedTimeToUtc } from '../../shared/time';
import { isUsualDay } from '../../shared/schedule';
import { listTourOf } from '../../shared/slimTour';
import { startLabel } from '../../shared/tournament';
import { TourListRow } from '../TourListRow';
import { withTourRow } from '../tourRow';
import { DEFAULT_TIMEZONE, isTodayWord, sameDayTag, sameDayWord, playerDay, suggestDay, formatMonthDay, formatShortDate, cardTime, formatTimeRange, formatWeekday, localParts, weekTier, laterWeekLine, type WeekTier } from '../../shared/time';
import { creditHintText, creditUsedMessage, droppedText, dropMoneyLine, joinedCreditText } from '../../shared/credit';
import { adjustedPlayerLine, latestAdjustment, signedPrice } from '../../shared/adjustCredit';
import { feeClearedNotice, lateCutoffWords, lateDropDialogText, lateDropToast, lateFeeLabel } from '../../shared/lateFees';
import { DROP_CHANGED, dropQuote } from '../../shared/dropQuote';
import { failureWords } from '../instant';
import { guestLine, hostDropText, removeGuestText } from '../../shared/guestSpot';
import '../guest-spot.css';
import { MIN_PLAYERS } from '../../shared/spots';
import { CashOutPrompt } from './CashOutPrompt';
import { CreditChip, rememberCredit, seenCredit } from './CreditChip';
import { api, ApiError, isDemo, demoOn, setGroupKey, setViewAs, storageGet, storageSet, useLoad, usePretend, setPretend, useRefreshOnReturn, copyText, openVenmo, holdRefreshLink, venmoHandsOffToApp, useDemoVersion, viewingAs } from '../lib';
import { holdLive } from '../busy';
import { cashOutSeen, celebratedIds, planCashOut, planCelebration, rememberCashOuts, rememberCelebrated, tapCelebrates } from '../celebrate';
import { flushHold, holdPending, noteStillApplies, pendingDropAction, type PendingDropNote, settleHolds, startHold, undoHold, UNDO_MS } from '../hold';
import { useLiveUpdates } from '../live';
import { addNote, forgetGame, readNotes, removeNote, sameNote } from '../dropNotes';
import { courtDisplay, isNoCourt } from '../courtDisplay';
import { applyOverlay, canJoinInstantly, type Overlay } from '../optimistic';
import { ModeButton, TopBar } from '../Shell';
import { BANNER_TIMING, ConfirmDialog, Empty, ErrorState, FilterIcon, NamesLine, Notice, Pickleball, ScheduleSkeleton, Sheet, SpotDots, Spinner, useToast } from '../ui';
import { useZip7Root } from '../zip7';
import { alsoForViewedPlayer, dismissOnSite, isDismissed, phoneMemory, rememberOnPhone, sendPhoneMemory, setSiteDismissals, useDismissals } from '../dismissals';
import { AcIcon, type AcIconName, type AcTone, AcX, AlertCard } from '../AlertCard';
import { extAlerts, inclNote } from '../../shared/extension';
import '../extended-time.css';
import { afterGameCard, oweMoreText } from '../../shared/afterGame';
import { playerTileDay, type TileDay } from '../../shared/zip7';
import { isLongName } from '../../shared/nameOrder';
import { canMove, rememberedMotion, rememberMotion, RollText, setMotion, useJustChanged, useLingering, useMotion, usePullToRefresh, useStatusMorph } from '../motion';
import { courtStatus } from '../../shared/court';
import { OrganizerLink } from './SiteHome';
import '../credit-player.css';
import '../player-cards.css';
import '../player-rhythm86.css';
import '../motion.css';
import { BLOCKED_CODE, blockSheet, NUDGE_TOAST_MS, nudgeState, nudgeToast, oweLine, oweTitle, type NudgeState } from '../../shared/unpaidNudge';
import { registerCant, TileBorders, TimeBars, tsClass, tsKind, tsTime, useCourtFlip, type TsKind } from '../timeShift';
import { gameCreditBackNote, gameMinutes, lengthWords, viewFlat, viewPrice } from '../../shared/gameLength';
import { ExitButton } from '../ExitButton';
import { HomeScreenTip } from '../homeScreenTip';
import { rememberTournament, TournamentSlot } from '../TournamentSlot';
import { DEMO_PAY_TOAST, PaySheet } from '../PaySheet';
import { TakeBackLink, Verifying } from '../TakeBack';
import { serverNow } from '../serverClock';
import { SkinLogo } from '../skin/SkinLogo';
import { useSkin, useSkinOn } from '../skin/store';
import { THEME } from '../skin/theme';
import { useSkinRoot } from '../skin/useSkinRoot';
import { GameDayButtons, isGameDayCard } from '../GameDay';
import { type AboveKind, asOfText, clearLastScreen, measureLayout, readLastScreen, saveLastScreen, type SavedScreen } from '../lastScreen';
import { navigate, rememberDirectLoad, takeEarly } from '../lib';
import { isOrganizerPhone, preloadAdminSoon } from '../adminChunk';
import { Medals, MedalsContext } from '../Medals';
import { WinsProvider } from '../WinsSheet';
import { CupButton } from '../Champions';
import { orNothing } from '../staleFile';
import { hasChampions } from '../../shared/champions';
import { REVEAL_OVER_HOLD_MS } from '../../shared/reveal';
// Zip 58: the ticker and the congratulations card are their own small file, fetched only when a tournament has winners to show.
const TourAwards = lazy(orNothing(() => import('../TourAwards')));
// Zip 190: the credit button's pop-up, its own small file, fetched as soon as the button shows so a tap answers at once.
const loadCreditPop = () => import('./CreditPop');
const CreditPop = lazy(orNothing(loadCreditPop));
import type { PrizeKind, PrizePhase } from '../../shared/prizeReveal';
import type { PlayerTournamentView } from '../../shared/tournament';

/** Zip 90: every prize card's header piece, held back (Zip 130 round 3: the Overachiever's credit too). */
const PRIZES_MASKED: Record<PrizeKind, PrizePhase> = { medal: 'masked', credit: 'masked', over: 'masked' };

/** The flat price of one game on this screen: a 1.5 hour game's own when the server priced it so ("Short games"), else the group's. */
function flatOfGame(g: GroupView | null | undefined, sessionId: string): number {
  if (!g) return 0;
  return viewFlat(g.sessions.find((x) => x.id === sessionId) ?? {}, g.group.priceCents);
}

const SHOW_FIRST = 6;

const FILTER_KEY = 'pb_games_filter';
type GameFilter = 'all' | 'mine';
/** In the game. */
const isMineGame = (s: PlayerSessionView) => !!s.mine && s.mine.status === 'confirmed';
const NOTICE_GAP_MS = 2400;
/**
 * Finish the left-over drop notes that are due. Per note: younger than the hold, another tab may still be holding it
 * (its Undo must work), so wait; older than 2 minutes, too late to be sure, so forget. Otherwise it is sent, but only
 * for the same name and the same seat as the server has it now (never for another name on this phone, or a seat
 * taken again since); a note that changed during a wait is left for the next look. `ok` says whether to go on (the
 * page is still open and not in a demo); `done` hears every game whose note was settled. Answers when to look again.
 */
/** A call that hangs (a stale connection on flaky mobile data) counts as no signal after this, so it never blocks later checks. */
const NOTE_CALL_LIMIT_MS = 12_000;
function limited<T>(p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new ApiError(0, 'offline', 'No signal')), NOTE_CALL_LIMIT_MS);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
/** Zip 51 (F-16): the server's "the Drop out money changed, look again" answer (nothing was dropped). */
const isDropChanged = (err: unknown) => err instanceof ApiError && err.code === DROP_CHANGED;

async function finishNotes(ok: () => boolean, done: (sessionId: string) => void = () => {}, changed: (sessionId: string) => void = () => {}): Promise<number | null> {
  let again: number | null = null;
  const soon = (ms: number) => {
    again = again === null ? ms : Math.min(again, ms);
  };
  let fresh: GroupView | null | undefined;
  for (const note of readNotes()) {
    if (!ok()) return null;
    const due = pendingDropAction(note, Date.now(), () => true, holdPending);
    if (due.do === 'wait') soon(due.ms);
    if (due.do === 'forget') {
      removeNote(note);
      if (note.sessionId) done(note.sessionId);
    }
    if (due.do !== 'send') continue;
    // Whether they are still in comes from the server as it is now (the screen's copy hides a seat whose drop it is drawing).
    if (fresh === undefined) fresh = await limited(api<GroupView>('GET', '/api/group')).catch(() => null);
    if (!ok()) return null;
    if (!fresh) {
      soon(15_000); // no signal: keep the note and look again
      continue;
    }
    if (!readNotes().some((x) => sameNote(x, note))) continue; // changed during the wait
    if (!noteStillApplies(note, fresh)) {
      removeNote(note);
      done(due.sessionId);
      continue;
    }
    try {
      // If this times out but lands anyway, the next look finds them out and simply forgets the note.
      // Zip 51 (F-16): with the quote the dialog showed; if the money changed since, the server drops nothing and the note ends here.
      await limited(api('POST', `/api/sessions/${due.sessionId}/withdraw`, note.quote ? { quote: note.quote } : {}));
      removeNote(note);
      done(due.sessionId);
    } catch (err) {
      // Refused (game started, already out...): nothing left to send. No signal: the note stays for later.
      if (err instanceof ApiError && err.code !== 'offline') {
        removeNote(note);
        done(due.sessionId);
        // Zip 51 (F-16, reviewer): the money changed since the tap, so nothing was dropped: the player is told (they saw "You dropped out").
        if (isDropChanged(err)) changed(due.sessionId);
      } else soon(15_000);
    }
    fresh = undefined; // the server changed: ask again for the next note
  }
  return again;
}

/**
 * Before I'm in on a game: a drop held on this phone (or left over from a page that closed before sending it)
 * goes to the server FIRST, and the join waits for it. The credit that drop gives back is then there for the
 * new seat (it goes on at I'm in), instead of the new seat owing money while that credit sits unused.
 */
async function sendDropsBeforeJoin(joiningId: string) {
  await settleHolds();
  // View as (a demo copy) never reads, sends or clears the phone's real drop notes: they belong to the live site.
  if (demoOn()) return;
  // I'm in on the very game a note is about: they want in, so that old drop must never be sent after this.
  forgetGame(joiningId);
  await finishNotes(() => !demoOn());
}
const CELEBRATE_MS = 1600;
const FADE_OUT_MS = 220;
const BANNER_FADE_MS = BANNER_TIMING.fadeIn;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Cards that disappear (a filter switch, a game that ends) fade out instead of
 * vanishing: the old card stays in place for a moment, marked as leaving.
 */
function useFadeOut(items: PlayerSessionView[]): { s: PlayerSessionView; leaving: boolean }[] {
  const [ghosts, setGhosts] = useState<{ s: PlayerSessionView; after: string | null; at: number }[]>([]);
  const prev = useRef<PlayerSessionView[]>(items);
  useEffect(() => {
    const was = prev.current;
    prev.current = items;
    if (reducedMotion()) return;
    const now = new Set(items.map((i) => i.id));
    const gone = was.map((s, at) => ({ s, at, after: at > 0 ? was[at - 1].id : null })).filter((x) => !now.has(x.s.id));
    if (gone.length === 0) return;
    setGhosts((g) => [...g, ...gone]);
    const ids = new Set(gone.map((x) => x.s.id));
    setTimeout(() => setGhosts((g) => g.filter((x) => !ids.has(x.s.id))), FADE_OUT_MS);
  }, [items]);
  const out = items.map((s) => ({ s, leaving: false }));
  const live = new Set(items.map((i) => i.id));
  for (const gh of [...ghosts].sort((a, b) => a.at - b.at)) {
    if (live.has(gh.s.id)) continue;
    let at = gh.after === null ? 0 : out.findIndex((r) => r.s.id === gh.after) + 1;
    if (at === 0 && gh.after !== null) at = out.length;
    out.splice(at, 0, { s: gh.s, leaving: true });
  }
  return out;
}

const TIER_LABEL: Record<WeekTier, string> = { this: 'This week', next: 'Next week', later: 'Later' };
/** Zip 107: the quiet line between two weeks inside LATER. No words; decoration only (never read out, never tapped). */
function WeekLine() {
  return <div className="week-line" role="separator" aria-hidden="true" data-week-line />;
}

type JoinResponse = {
  result: 'confirmed' | 'already_confirmed';
  /** Credit used on the seat at once (only when some was). */
  creditCents?: number;
  paidWithCredit?: boolean;
  /** A pending cash out that could cover the rest: "Use the $10 you asked to cash out for this game?" */
  cashOutOffer?: { cents: number; requestCents: number } | null;
};


/**
 * What the banner says after I'm in. With no court booked everyone who taps I'm in is simply in.
 * Credit that went on the game at once is said too: "You're in. $14 credit used." or, part cover on a
 * booked court, "You're in. $3 credit used, $11 due." (`priceCents` is the flat price.)
 */
export function joinedText(d: JoinResponse, noCourt = false, priceCents = 0, showDue = !noCourt): string {
  // `showDue`: the card shows "$ due" for this game (a booked court, or "Ask for payment on every game" is on).
  return joinedCreditText("You’re in", d.result === 'confirmed' ? (d.creditCents ?? 0) : 0, priceCents, showDue);
}

/**
 * The player's one screen. Also used by the organizer's "View as...", where
 * every request carries the chosen player and it's look-only: taps say
 * "Demo only" and nothing is saved.
 */
/** Zip 58: no medals (the same object every draw, so nothing redraws for it). */
const NO_MEDALS: Readonly<Record<string, number>> = {};

/** Zip 181: the card look while View as loads (always the same object, so nothing is set up twice). */
const VIEW_AS_LOADING = { alertCards: true };

export function PlayerHome({
  groupKey,
  viewAs,
  onExit,
  onViewAs,
  plain,
  onLinkOnly,
  onWordNeeded,
  topBar,
}: {
  groupKey: string | null;
  /** "View as...": the organizer's "Pretending it's..." bar, kept with the View as bar at the top. */
  topBar?: ReactNode;
  viewAs?: { id: string; name: string };
  onExit?: () => void;
  /** "View as...": "not you?" picked a different player to view as. Nothing is saved. */
  onViewAs?: (p: { id: string; name: string }) => void;
  /** Opened at the plain site address (no private link). */
  plain?: boolean;
  /** The organizer switched to link-only while this page was open. */
  onLinkOnly?: () => void;
  /** A group word is now needed on this phone. */
  onWordNeeded?: () => void;
}) {
  setGroupKey(viewAs ? null : groupKey);
  setViewAs(viewAs?.id ?? null);
  // Set again on mount (before the load below runs) and cleared on the way out.
  useEffect(() => {
    setViewAs(viewAs?.id ?? null);
    return () => setViewAs(null);
  }, [viewAs?.id]);
  const pretend = usePretend();
  // Pretend time is for the organizer's screens; the plain player page always runs on real time.
  useEffect(() => {
    if (!viewAs) setPretend(null);
  }, [viewAs]);
  const demo = useDemoVersion();
  // Instant taps (INSTANT_TAPS): a poll that set off before a save never draws over it, and certain taps still saving are drawn in.
  const tracker = useInstantTracker();
  // "Load games at once" (SPEED_DIRECT_LOAD, src/lib.ts): on the plain address the first answer may already be on its way.
  // An early answer that is an error (no name, a group word needed, the link changed...) is never used: the page asks again, as today.
  const load = useLoad(
    () => (plain && !viewAs ? takeEarly<GroupView>('group')?.catch(() => api<GroupView>('GET', '/api/group')) : null) ?? api<GroupView>('GET', '/api/group'),
    [groupKey, viewAs?.id, pretend, demo],
    tracker,
  );
  const instant = useInstantRoot(load.data?.instantTaps === true, load.data, load.reload, tracker, load.data?.tapGuardFix === true);
  // Zip 51, preview only (?holdrefresh=on, src/lib.ts): no reload when the page comes back either, so the open dialog really stays old.
  const holdRefreshRef = useRef(false);
  const refreshOnReturn = useCallback(async () => {
    if (!holdRefreshRef.current) await load.refresh();
  }, [load.refresh]);
  useRefreshOnReturn(refreshOnReturn);
  const [switching, setSwitching] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // Zip 57 (Alex's PM): during a tournament's live window the week's game cards fold into "Show future games" (folded until it ends).
  const [futureOpen, setFutureOpen] = useState(false);
  // "Home collapse" (HOME_COLLAPSE): the later games' one button. Closed on every page load, never remembered.
  const [laterOpen, setLaterOpen] = useState(false);
  // Show fewer tapped on a list that a shared link opened: the link's game no longer holds it open.
  const [laterFolded, setLaterFolded] = useState(false);
  // Zip 190: the credit pop-up, under the button that was tapped.
  const [creditPop, setCreditPop] = useState<{ anchor: HTMLElement; byKeyboard: boolean } | null>(null);
  // A shared link like ?s=<session id> opens with that session highlighted.
  const [focusId] = useState(() => new URLSearchParams(window.location.search).get('s'));
  const scrolled = useRef(false);
  // The credit the last screen showed, so a chip that appears later can count up from it.
  const lastBalance = useRef<{ playerId: string; cents: number } | null>(null);
  // Zip 90 (the prize reveal): where each prize card's medal and credit stand on this phone ('masked' until its card is flipped). Kept here so
  // the header can hold them back; a new visit starts masked again (nothing is saved until Nice).
  const [prize, setPrize] = useState<{ key: string } & Record<PrizeKind, PrizePhase>>({ key: '', ...PRIZES_MASKED });

  useEffect(() => {
    if (load.data && groupKey && !viewAs) storageSet('pb_group_key', groupKey);
  }, [load.data, groupKey, viewAs]);

  // Zip 178: the site's list of closed alerts for the name on screen, and (on the player's own phone) what this phone still has to send up.
  useEffect(() => {
    if (load.data?.me && !viewAs && !pretend) sendPhoneMemory();
  }, [load.data?.me?.id, viewAs, pretend]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Zip 12 speed switches (server/speed.ts). Never in View as, the demo or Pretend. ----
  const ownPhone = !viewAs && !demoOn() && !pretend;
  const savedPage = groupKey ?? 'plain';
  // "Show last screen at once": the copy this phone kept last time (no money in it), drawn with every button held until the
  // first fresh answer lands (src/lastScreen.ts). Read once per page open.
  const [saved] = useState<SavedScreen | null>(() => (ownPhone ? readLastScreen(savedPage) : null));
  const known = load.data ?? saved?.view;
  setSiteDismissals(known?.me?.id ?? '', known?.dismissed);
  // When the answer on screen arrived (the copy's "as of" time), and the answer itself, for the save made when the page is left.
  const fresh = useRef<{ at: number; data: GroupView } | null>(null);
  useEffect(() => {
    if (!load.data || !ownPhone) return;
    fresh.current = { at: Date.now(), data: load.data };
    // Each fresh answer says whether the switches are on; the phone follows it (off: the copy and the memory are dropped).
    rememberDirectLoad(load.data.directLoad === true);
    // Zip 62: whether this answer had a tournament card, so the next page open starts the card's file at once (src/TournamentSlot.tsx).
    rememberTournament(!!load.data.tournament || !!load.data.quickTourney);
    // The sizes are read after the screen is drawn (an effect runs after the draw).
    saveLastScreen(savedPage, load.data, Date.now(), undefined, measureLayout());
  }, [load.data, ownPhone, savedPage]);
  // Leaving the page (another app, the phone locked, closed): the copy keeps the screen's sizes as they are at that moment.
  useEffect(() => {
    if (!ownPhone) return undefined;
    const keep = () => {
      if (document.visibilityState === 'hidden' && fresh.current && !switchingRef.current) saveLastScreen(savedPage, fresh.current.data, fresh.current.at, undefined, measureLayout());
    };
    document.addEventListener('visibilitychange', keep);
    window.addEventListener('pagehide', keep);
    return () => {
      document.removeEventListener('visibilitychange', keep);
      window.removeEventListener('pagehide', keep);
    };
  }, [ownPhone, savedPage]);
  // This address now answers "link not working", "group word needed" or "link only": the copy must not show again.
  useEffect(() => {
    if (load.error && (load.error.status === 403 || load.error.status === 404)) {
      clearLastScreen();
      // And never saved again from the answer still in memory (leaving the page would otherwise bring the copy back).
      fresh.current = null;
    }
  }, [load.error]);
  // "not you?": a copy kept for this name must never show for another.
  const switchingRef = useRef(false);
  switchingRef.current = switching;
  useEffect(() => {
    if (switching) clearLastScreen();
  }, [switching]);

  const g = instant.view;
  const groupNameNow = g?.group.name;
  // The browser tab and the header fallback follow the group name from Settings (Zip 29).
  useEffect(() => {
    if (groupNameNow) setSiteName(groupNameNow);
  }, [groupNameNow]);
  const toast = useToast();

  // ---- Motion (the MOTION switch). Visual only; with it off none of this does anything. ----
  // <html data-motion> follows the server's answer; until the first answer, what this phone heard last time
  // (so the loading skeleton already behaves). Cleared when this screen goes away (the organizer's screens never animate).
  useLayoutEffect(() => {
    setMotion(g ? g.motion === true : rememberedMotion());
  }, [g, g?.motion]);
  useEffect(() => {
    if (g) rememberMotion(g.motion === true);
  }, [g, g?.motion]);
  useLayoutEffect(() => () => setMotion(false), []);
  // Zip 7 switches (Tonight glow, Color cleanup, Simpler player cards): <html> attributes, only while their answer is yes.
  // Zip 181: View as draws its Viewing as card from the first moment (below), so the card's styles are on while the page loads too.
  useZip7Root(g ?? (viewAs ? VIEW_AS_LOADING : null));
  // Zip 38 "Christmas skin": what the server said. Only this Home screen sets it, and it puts everything back on the way out, so no admin screen
  // carries the theme. Zip 102: until the first answer (null) the skin keeps what this phone started from (public/theme-2.js, the first paint);
  // an error with nothing on screen draws plain but is not written down (an error is not the server's answer, so the next open still starts dressed).
  // (The saved last screen never carried the skin flag: src/lastScreen.ts sanitize leaves it out.)
  const skinMode = g ? (g.christmasSkin ? 'all' : g.christmasSkinMe ? 'me' : 'off') : load.error ? 'off' : null;
  useSkinRoot(skinMode, !!viewAs, !!g?.christmasSkinMe?.on, ownPhone && !!g);
  const skin = useSkin();
  // Preview only (g.preview exists only where PREVIEW_CALM is set, never on live): ?as=Harper opens the page as that fake player, the same
  // as picking the name on Who are you?. On live the server never says preview, so the link does nothing.
  const asTried = useRef(false);
  useEffect(() => {
    if (!g || g.preview !== true || viewAs || asTried.current) return;
    const want = new URLSearchParams(window.location.search).get('as')?.trim().toLowerCase();
    if (!want) return;
    asTried.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete('as');
    window.history.replaceState(window.history.state, '', url.toString());
    const p = g.players.find((x) => x.name.toLowerCase() === want) ?? g.players.find((x) => x.name.toLowerCase().split(/\s+/)[0] === want);
    if (!p || g.me?.id === p.id) return;
    void api('POST', '/api/me', { playerId: p.id })
      .then(() => load.quiet())
      .catch(() => {});
  }, [g, viewAs, load]);
  const motion = useMotion();
  // The first-load cascade plays once per page open (not on refreshes, filter taps or name switches). `live` turns on
  // when it is over: anything that appears from then on is a real change.
  const firstData = useRef(true);
  const [cascade, setCascade] = useState(false);
  const [live, setLive] = useState(false);
  const cascadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    if (!g || !firstData.current) return;
    firstData.current = false;
    // The saved screen was already showing: the fresh one simply takes its place, without the first-load cascade.
    if (!canMove() || savedShownRef.current) {
      setLive(true);
      return;
    }
    setCascade(true);
    // Not cancelled by the next refresh: the cascade ends on its own, once.
    cascadeTimer.current = setTimeout(() => {
      setCascade(false);
      setLive(true);
    }, 900);
  }, [g]);
  useEffect(() => () => clearTimeout(cascadeTimer.current), []);
  const savedShownRef = useRef(false);
  const swapRef = useRef<Map<string, PlayerSessionView> | null | undefined>(undefined);
  const [swapOver, setSwapOver] = useState(false);
  const hasData = !!g;
  useEffect(() => {
    if (!hasData || !savedShownRef.current) return undefined;
    const t = setTimeout(() => setSwapOver(true), 2500);
    return () => clearTimeout(t);
  }, [hasData]);
  const ptrBall = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  // Taps still waiting on the server are drawn at once (I'm in, and a held Drop out).
  const [overlay, setOverlayState] = useState<Overlay>({});
  const setOverlay = useCallback((id: string, kind: 'join' | 'drop' | null) => {
    setOverlayState((o) => {
      if (kind === null) {
        if (!(id in o)) return o;
        const { [id]: _gone, ...rest } = o;
        return rest;
      }
      return { ...o, [id]: kind };
    });
  }, []);
  // Games with no court booked are drawn like normal games (src/courtDisplay.ts), after the taps still waiting on the server.
  const view = useMemo(() => (g ? courtDisplay(applyOverlay(g, overlay)) : null), [g, overlay]);

  // All games / My games, remembered on this phone (not in the organizer's "View as...").
  const [filter, setFilterState] = useState<GameFilter>(() => (!viewAs && storageGet(FILTER_KEY) === 'mine' ? 'mine' : 'all'));
  const setFilter = (f: GameFilter) => {
    setFilterState(f);
    if (!viewAs) storageSet(FILTER_KEY, f);
  };

  // The page keeps itself fresh: a tiny "did anything change?" check, the full list only when it did.
  // Zip 51, preview only: ?holdrefresh=on pauses it on this phone (g.preview is never sent on live, so live is unchanged).
  const holdRefresh = g?.preview === true && holdRefreshLink();
  holdRefreshRef.current = holdRefresh;
  // Zip 77: while the Americano night's "Final standings coming soon" card shows (every game in, not revealed yet, on that night), Home checks
  // every 2 seconds whatever the phone is doing, so every phone starts the reveal together. Only then; the usual rhythm otherwise.
  // Zip 183: a Pickup tourney's night is followed the same way (either card).
  const waitingReveal = [g?.tournament, g?.quickTourney].some((x) => x?.day?.kind === 'americano' && x.day.waiting === true);
  // Zip 85 (🎾84 dry run): a phone left on but untouched on a tournament night still follows it: while the night runs (and an Americano
  // reveal plays and holds the winner back, plus a minute), Home keeps its 5 second check instead of stopping after 10 quiet minutes, so the
  // reveal starts on time and the cup and the ticker arrive after. A hidden tab or a dark screen still checks nothing. The 2 second check stays
  // only on the waiting card. Locked doubles: until End tournament (the results row then brings the cup and the ticker at once).
  // Review: from the start of the tournament's DATE (a phone laid down before the night starts never sees "started" otherwise), for a player
  // in the night (the night's view, or a spot), until an hour after the night's planned end; an Americano reveal holds it until 3 minutes
  // after its hold (a phone clock a little fast still sees the cup and the ticker); ended (Locked doubles): the usual rhythm.
  const tourNow = g?.tournament;
  const quickNow = g?.quickTourney;
  const nightUntil = useMemo(() => {
    if (!g) return null;
    const untilOf = (x: PlayerTournamentView | undefined): number | null => {
      if (!x) return null;
      if (x.reveal) return x.reveal.tapMs + REVEAL_OVER_HOLD_MS + 3 * 60_000;
      if (x.results || x.status === 'canceled' || x.status === 'ended' || !x.finalDate) return null;
      if (!x.day && x.tickets?.mine?.place !== 'spot') return null;
      const [y, m, d] = x.finalDate.split('-').map(Number);
      const dayStart = zonedTimeToUtc(y, m, d, 0, 0, g.group.timezone || DEFAULT_TIMEZONE);
      const until = dayStart + (x.start + x.minutes + 60) * 60_000;
      const now = Date.parse(g.now);
      return now >= dayStart && now < until ? until : null;
    };
    const both = [untilOf(tourNow), untilOf(quickNow)].filter((x): x is number => x !== null);
    return both.length ? Math.max(...both) : null;
  }, [tourNow, quickNow, g]);
  useLiveUpdates({
    enabled: !!g && !!g.me && !switching && !viewAs && !pretend && !holdRefresh,
    version: g?.version ?? null,
    reload: load.quiet,
    fastMs: waitingReveal ? 2000 : null,
    nightUntil,
  });

  // One-time moments: a game I'm in reached 4, and a cash out the organizer sent.
  const celebrated = useRef<Set<string> | null>(null);
  if (!celebrated.current) celebrated.current = celebratedIds();
  const [celebrating, setCelebrating] = useState<Set<string>>(new Set());
  /** The 8 little balls pop out of this game's card once. */
  const burst = useCallback((id: string) => {
    if (!canMove()) return;
    const ids = new Set([id]);
    setCelebrating(ids);
    setTimeout(() => setCelebrating((cur) => (cur === ids ? new Set() : cur)), CELEBRATE_MS);
  }, []);
  const markCelebrated = useCallback((id: string) => {
    celebrated.current!.add(id);
    rememberCelebrated(celebrated.current!);
  }, []);
  useEffect(() => {
    if (!g || !g.me || switching || viewAs) return;
    const plan = planCelebration(g.sessions, celebrated.current!);
    celebrated.current = plan.next;
    rememberCelebrated(plan.next, new Set(g.sessions.map((x) => x.id)));
    const cash = planCashOut(g.credit.history, cashOutSeen(), Date.parse(g.now));
    if (cash.show) rememberCashOuts(cash.next);
    const notices: { msg: string; ball?: boolean; ok?: boolean }[] = [];
    if (cash.show) notices.push({ msg: `${upFirst(firstNameOf(g.group.organizerName))} sent your ${formatPrice(cash.show.cents)}`, ...(g.alertCards === true ? { ok: true } : {}) });
    // Zip 134: no "Game on!" here any more (page load, refresh, live update): planCelebration only marks games at 4 as seen.
    // Zip 11, Alert cards: "Alex sent your $10" carries an OK (it only closes the banner, which still goes by itself).
    const optsOf = (n: { ball?: boolean; ok?: boolean }) => (n.ok ? { ball: n.ball, action: { label: 'OK', onClick: () => {} } } : { ball: n.ball });
    // Not cleaned up on purpose: the memory above is already saved, so a repeat of this effect must not cancel them.
    notices.forEach((n, i) => (i === 0 ? toast(n.msg, 'ok', optsOf(n)) : setTimeout(() => toast(n.msg, 'ok', optsOf(n)), i * NOTICE_GAP_MS)));
  }, [g, switching, viewAs, toast]);
  // Zip 17, Unpaid nudge (shared/unpaidNudge.ts): null when off (every line below then does exactly what it did). Counted from the
  // screen's own owed money, the same numbers as the owe card; the server refuses a sign-up at the limit by itself too.
  const nudge = useMemo(() => (view && view.unpaidNudge && view.me ? nudgeState(view.owed, Date.parse(view.now), view.unpaidNudge.limit) : null), [view]);
  const nudgeRef = useRef(nudge);
  nudgeRef.current = nudge;
  const [nudgePay, setNudgePay] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const blockFallback = useRef<string | null>(null);
  const nudgeApi = useMemo<NudgeApi | null>(
    () =>
      nudge
        ? {
            state: nudge,
            openBlock: (fallback) => {
              blockFallback.current = fallback ?? null;
              setBlockOpen(true);
            },
          }
        : null,
    [nudge],
  );
  // A refusal from the server that the screen did not see coming (an older screen): once fresh data says blocked the sheet shows; if
  // it still does not, the server's own words show as a toast instead.
  useEffect(() => {
    if (!blockOpen || nudge?.blocked) return;
    setBlockOpen(false);
    if (blockFallback.current) toast(blockFallback.current, 'error');
    blockFallback.current = null;
  }, [blockOpen, nudge, toast]);
  // "Use the $10 you asked to cash out for this game?" after I'm in, only when it matters (the server decides).
  const [cashOut, setCashOut] = useState<{ sessionId: string; cents: number; requestCents?: number } | null>(null);
  /** My own tap on I'm in / Yes: "Game on!" when it completed the 4th player, else "You're in". */
  const joinToast = useCallback(
    (sessionId: string, before: number, res: JoinResponse, noCourt = false) => {
      const offer = res.cashOutOffer && res.cashOutOffer.cents > 0 ? res.cashOutOffer : null;
      // "$11 due" is said only where the card shows it: a booked court, or "Ask for payment on every game" is on.
      const showDue = !noCourt || !!g?.payAlways;
      // Zip 17, Unpaid nudge: in, with 1 or 2 unpaid games before this one: the longer "Please pay" toast takes the banner's place.
      const owes = nudgeRef.current;
      const nudgeNow = !offer && res.result === 'confirmed' && !!owes && owes.count > 0 && !owes.blocked;
      if (res.result === 'confirmed' && before + 1 >= MIN_PLAYERS) {
        // Zip 134: only MY tap that made the 4th celebrates, once per game on this phone, never in View as.
        const mine = tapCelebrates({ id: sessionId, before, result: res.result, viewAs: !!viewAs, celebrated: celebrated.current! });
        // I was there for it, so the card does not celebrate again later.
        markCelebrated(sessionId);
        if (mine && !offer) {
          burst(sessionId);
          if (!nudgeNow) return toast(joinedCreditText('Game on!', res.creditCents ?? 0, flatOfGame(g, sessionId), showDue), 'ok', { ball: true });
        }
      }
      // The cash-out question sits where the banner would; the card already says "You're in".
      if (offer) return setCashOut({ sessionId, cents: offer.cents, requestCents: offer.requestCents });
      if (nudgeNow) {
        const t = nudgeToast(owes!.count, owes!.cents);
        return toast(t.title, 'ok', { sub: t.sub, nudge: true, stayMs: NUDGE_TOAST_MS, action: { label: 'Pay', onClick: () => setNudgePay(true) } });
      }
      toast(joinedText(res, noCourt, flatOfGame(g, sessionId), showDue));
    },
    [toast, markCelebrated, burst, g, g?.payAlways, viewAs],
  );

  // A drop that was held for Undo when the page closed (or lost signal): finish it. A note younger than the hold
  // may belong to another tab still holding it, so this page looks again once it is old enough, instead of
  // leaving it for a later visit (where it could have run out).
  useEffect(() => {
    if (!g || !g.me || switching || viewAs || demoOn()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One look at a time, and none after this page (or this name) is gone or a demo started.
    let alive = true;
    let running = false;
    let rerun = false;
    const ok = () => alive && !demoOn();
    const look = async () => {
      if (!ok()) return;
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      clearTimeout(timer);
      try {
        const settled: string[] = [];
        const next = await finishNotes(
          ok,
          (id) => settled.push(id),
          () => toast("Your drop out wasn’t sent: the money changed. You’re still in. Look again.", 'error'),
        );
        if (!ok()) return;
        // The screen stops drawing those drops (and their credit); the real data shows.
        for (const id of settled) setOverlay(id, null);
        if (settled.length) await load.quiet();
        if (next !== null && ok()) timer = setTimeout(() => void look(), next);
      } finally {
        running = false;
        if (rerun && ok()) {
          rerun = false;
          void look();
        }
      }
    };
    void look();
    // Back to the page (after a send that failed while it was hidden): finish the drop then.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void look();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g?.me?.id]);
  // Leaving the screen sends a held drop right away.
  useEffect(() => () => flushHold(true), []);

  // The header chip and the credit sheet read the screen's data, so a held drop's credit shows with its banner.
  const credit = view?.credit ?? g?.credit;
  const choosing = !!g && (switching || (!viewAs && !g.me));
  // Zip 90: this player's unclaimed prize card. Until its card is flipped, the header shows the medals without its medal and the credit
  // without its credit (on this phone only, only on screen: no amount or count changes anywhere). With no credit left that way, no chip.
  // The phases are keyed by the player too (a "not you?" or View as switch to the partner, whose card has the same key, starts masked), and
  // the card puts them back to masked each time it appears (its own face-down state starts over then too). Other unclaimed prizes (a second
  // tournament's, whose card comes after this one's Nice) stay held back the whole time.
  const prizeCard = g && !choosing ? (view?.tourAwards?.congrats ?? null) : null;
  const prizeKey = prizeCard ? `${g?.me?.id ?? viewAs?.name ?? ''}:${prizeCard.key}` : '';
  const pz = prizeCard && prize.key === prizeKey ? prize : { key: prizeKey, ...PRIZES_MASKED };
  const setPrizePhase = useCallback((key: string, k: PrizeKind, p: PrizePhase) => setPrize((x) => ({ ...(x.key === key ? x : { key, ...PRIZES_MASKED }), [k]: p })), []);
  const realBalance = credit?.balanceCents ?? 0;
  const laterCredit = prizeCard?.laterCreditCents ?? 0;
  // Zip 130 round 3: two cards may land on the chip (the place's credit, then the Overachiever's): each is held back until its own lands.
  const cardCents = (k: 'credit' | 'over') => (!prizeCard ? 0 : k === 'credit' ? prizeCard.creditCents : (prizeCard.overCents ?? 0));
  const heldCredit = (['credit', 'over'] as const).reduce((sum, k) => sum + (pz[k] !== 'landed' ? cardCents(k) : 0), 0);
  const creditHeld = heldCredit > 0;
  const heldBalance = prizeCard ? Math.max(0, realBalance - laterCredit - heldCredit) : realBalance;
  // What the chip shows once this card's credit has landed (the real balance, less any later card's).
  const landedBalance = Math.max(0, realBalance - laterCredit);
  // The card flying in now, and what the chip says once it lands.
  const arriving = (['credit', 'over'] as const).find((k) => pz[k] === 'arriving' && cardCents(k) > 0);
  const afterArriving = heldBalance + (arriving ? cardCents(arriving) : 0);
  // The chip as it was before the prize (or a cash out waiting); while the credit flies in, a new chip opens for it (closed until it lands).
  const chipBefore = heldBalance > 0 || !!credit?.pending;
  const creditSlot = !!arriving && !chipBefore && afterArriving > 0;
  const myMedals = g?.me ? (g.tourAwards?.medals?.[g.me.name] ?? 0) : 0;
  const laterMedals = Math.min(myMedals, prizeCard?.laterMedals ?? 0);
  const medalHeld = !!prizeCard?.medalCounted && pz.medal !== 'landed' && myMedals - laterMedals >= 1;
  const medalSlot = medalHeld && pz.medal === 'arriving' && myMedals - laterMedals === 1;
  const topMedals = myMedals - laterMedals - (medalHeld && !medalSlot ? 1 : 0);
  const balance = g && (switching || (!viewAs && !g.me)) ? null : credit ? heldBalance : null;
  // Zip 190: what this phone last showed this player is kept (never in View as), so credit that went up since the last visit pops.
  const creditOwner = g?.me?.id ?? null;
  useEffect(() => {
    if (balance === null || !creditOwner) return;
    lastBalance.current = { playerId: creditOwner, cents: balance };
    if (!viewAs) rememberCredit(creditOwner, balance);
  }, [balance, creditOwner, viewAs]);
  // Scroll to a shared session once the schedule shows (after picking a name).
  const focusIndex = g && focusId ? g.sessions.findIndex((s) => s.id === focusId) : -1;
  // The credit button shows while there is credit (or a cash out waiting); it fades out at $0.
  const chipOn = !!g && !!credit && !choosing && (chipBefore || creditSlot || (!!prizeCard && !creditHeld && landedBalance > 0) || (!prizeCard && realBalance > 0));
  useEffect(() => {
    // A failed early fetch is asked for again by the tap.
    if (chipOn) loadCreditPop().catch(() => {});
  }, [chipOn]);
  // The button is gone (the credit is spent): so is its pop-up.
  useEffect(() => {
    if (!chipOn) setCreditPop(null);
  }, [chipOn]);
  // The chip's numbers as the header shows them (a chip fading out shows what it showed, never the held-back credit).
  const chipCredit = credit && prizeCard ? { ...credit, balanceCents: creditHeld ? heldBalance : landedBalance } : credit;
  // The amount the button says now (it counts up when this goes up). A button that opens for the prize already says the new total.
  const chipHold = prizeCard ? (creditSlot ? afterArriving : creditHeld ? heldBalance : landedBalance) : undefined;
  const chipShown = useLingering(chipOn ? chipCredit : null, 220);
  usePullToRefresh({ enabled: motion && canMove() && !!g && !choosing, onRefresh: load.quiet, ball: ptrBall, shift: mainRef });
  const mineOnly = filter === 'mine';
  const filtered = view ? (mineOnly ? view.sessions.filter(isMineGame) : view.sessions) : [];
  // "Home collapse" (HOME_COLLAPSE): THIS WEEK and NEXT WEEK as they are; every later game behind one button. A game opened from a shared
  // link that is a later game opens the fold so the link still lands on it.
  const recentAdjustment = view && g ? latestAdjustment(view.credit.history, Date.parse(g.now)) : null;
  const collapse = g?.homeCollapse === true;
  const isLater = (s: PlayerSessionView) => weekTier(s.startsAt, Date.parse(g!.now), g!.group.timezone) === 'later';
  const laterGames = collapse && g ? filtered.filter(isLater) : [];
  const laterShown = laterOpen || (!laterFolded && focusIndex >= 0 && laterGames.some((s) => s.id === focusId));
  const shownSessions = collapse
    ? filtered.filter((s) => !isLater(s) || laterShown)
    : showAll || focusIndex >= SHOW_FIRST
      ? filtered
      : filtered.slice(0, SHOW_FIRST);
  const rows = useFadeOut(shownSessions);
  useEffect(() => {
    if (!g || choosing || focusIndex < 0 || scrolled.current) return;
    scrolled.current = true;
    requestAnimationFrame(() => document.getElementById(`row-${focusId}`)?.scrollIntoView({ block: 'center' }));
  }, [g, choosing, focusIndex, focusId]);
  useEffect(() => {
    if (!plain || !load.error) return;
    if (load.error.status === 404) onLinkOnly?.();
    if (load.error.status === 403) onWordNeeded?.();
  }, [plain, load.error, onLinkOnly, onWordNeeded]);
  // Zip 48 (speed split): on the organizer's own phone (it opened /admin with a PIN before, or the server says this is the organizer's own
  // name), fetch the organizer file quietly a few seconds after this screen is up, so Admin opens at once. Never in View as, never for a player.
  const [organizerPhone] = useState(isOrganizerPhone);
  const organizerHere = !viewAs && !!g && (g.goToAdmin === true || organizerPhone);
  useEffect(() => {
    if (organizerHere) preloadAdminSoon();
  }, [organizerHere]);
  if (plain && (load.error?.status === 404 || load.error?.status === 403)) return <Spinner />;
  if (load.error?.status === 404 && !viewAs) {
    return (
      <>
        <TopBar eyebrow="" title="Link not working" />
        <main className="page">
          <Notice tone="danger" title="This group link isn’t valid">
            It may have been replaced with a new one. Ask the organizer for the current link.
          </Notice>
        </main>
      </>
    );
  }

  const pickName = !!g && (switching || (!viewAs && !g.me));
  const tz = g?.group.timezone ?? DEFAULT_TIMEZONE;
  // The saved copy shows only until the first fresh answer (or while that first answer failed: then with its error under it).
  const showSaved = !g && !!saved && saved.view.sessions.length > 0;
  if (showSaved) savedShownRef.current = true;
  // The first fresh screen after the saved copy: each card is told how the copy drew it, so only what changed fades in (for 2.5 seconds).
  if (g && swapRef.current === undefined) swapRef.current = savedShownRef.current && saved ? new Map(saved.view.sessions.map((s) => [s.id, s])) : null;
  const swapFrom = swapOver ? null : (swapRef.current ?? null);
  const showChip = chipOn;
  const chipStart = !creditOwner ? null : lastBalance.current?.playerId === creditOwner ? lastBalance.current.cents : viewAs ? null : seenCredit(creditOwner);


  return (
    <InstantContext.Provider value={instant.store}>
      {/* Zip 82: tap a medal (the name at the top, names on game cards): the name's wins, loaded only on the tap. */}
      <WinsProvider path="/api/tournament/wins" me={g?.me?.name ?? null}>
      {/* "View as...": a small bar of its own above the player's real screen. */}
      {/* Zip 181: the gray card also while the page loads (the switch is on for everyone), so Viewing as never changes its look and height. */}
      {viewAs && (!g || g.alertCards) && (
        <div className="demo-bars">
          {topBar}
          {/* Zip 11, Alert cards: the same bar, drawn as a gray card with Exit on the right. */}
          <div className="viewas-banner ac-viewas" role="region" aria-label="Viewing as a player">
            <AlertCard
              as="div"
              tone="gray"
              icon="person"
              title={
                <>
                  Viewing as <strong>{viewAs.name}</strong>
                </>
              }
              action={
                <button type="button" className="ac-btn ac-out" onClick={onExit}>
                  Exit
                </button>
              }
            />
          </div>
        </div>
      )}
      {viewAs && g && !g.alertCards && (
        <div className="demo-bars">
          {topBar}
          <div className="viewas-banner" role="region" aria-label="Viewing as a player">
            <span>
              Viewing as <strong>{viewAs.name}</strong>
            </span>
            <button className="btn small" onClick={onExit}>
              Exit
            </button>
          </div>
        </div>
      )}
      {showSaved ? (
      <SavedTop saved={saved!} skinLogo={skin.mode !== 'off' ? <SkinLogo /> : undefined} />
      ) : (
      <>
      <TopBar
        skinLogo={skin.mode !== 'off' ? <SkinLogo /> : undefined}
        // Zip 18: no small group-name label over the name (for everyone); the name sits centered against the logo tile.
        eyebrow=""
        // Swap to Alex (Zip 18): on the organizer's own player page (the server says so only for a phone signed in as the organizer
        // showing the organizer's own name), "Alex" + the gray swap icon is one button to Admin. Never in View as, never for a player.
        onTitle={g?.goToAdmin === true && !viewAs && !pickName ? { onClick: () => navigate('/admin'), label: `${g.me?.name ?? 'You'}. Go to Admin` } : undefined}
        title={!g ? SITE_NAME : pickName ? 'Who are you?' : (g.me?.name ?? viewAs?.name ?? SITE_NAME)}
        // Zip 58: a tournament winner's medals right after their name at the top, like an emoji typed after it. Zip 82: a tap opens the wins,
        // except on the organizer's own phone where the name itself is the Go to Admin button (a button never sits inside a button).
        // Zip 90: while a prize card is unclaimed, its medal is held back (medalSlot: closed, opening as the medal flies in).
        titleBadge={
          g?.me && !pickName && topMedals > 0 ? (
            medalSlot ? (
              <span className="rv-slot" data-rv-slot="medal">
                <Medals n={1} size="top" />
              </span>
            ) : (
              <Medals n={topMedals} size="top" name={g.goToAdmin === true && !viewAs ? undefined : g.me.name} />
            )
          ) : undefined
        }
        playerHead
        titleExtra={
          g?.me && !pickName ? (
            <>
              <button className="not-you" aria-label="Not you?" onClick={() => setSwitching(true)}>
                not you?
              </button>
            </>
          ) : undefined
        }
        // Zip 83: the gold cup left of light/dark, only when someone has a medal players see (the medal counts already on screen; before the
        // first answer, the saved copy's, so nothing moves). A tap opens the Champions wall.
        tools={
          <>
            {!pickName && hasChampions(g?.tourAwards?.medals) && <CupButton path="/api/tournament/champions" />}
            <ModeButton preview={!!viewAs} />
          </>
        }
        chip={
          showChip ? (
            // Zip 90: one steady wrapper (it draws nothing), so the chip is the same element from held back to landed and its number rolls up.
            <span className={creditSlot ? 'rv-chip rv-slot' : 'rv-chip'} data-rv-slot={creditSlot ? 'credit' : undefined}>
              <CreditChip
                credit={chipCredit!}
                startFrom={chipStart}
                hold={chipHold}
                open={!!creditPop}
                onOpen={(anchor, byKeyboard) => setCreditPop({ anchor, byKeyboard })}
              />
            </span>
          ) : chipShown.value ? (
            <CreditChip credit={chipShown.value} leave={chipShown.leaving} onOpen={() => {}} />
          ) : undefined
        }
      />
      {/* Zip 58: the slim winners ticker, the whole width of the screen, for the banner length after a tournament ends. */}
      {g && !pickName && g.tourAwards?.ticker && (
        <Suspense fallback={null}>
          <TourAwards t={g.tourAwards.ticker} />
        </Suspense>
      )}
      </>
      )}
      <main ref={mainRef} className={`page stack-lg${cascade ? ' m-cascade' : ''}`} data-sw-main={swapFrom ? '' : undefined}>
        <MedalsContext.Provider value={g?.tourAwards?.medals ?? NO_MEDALS}>
        <NudgeContext.Provider value={nudgeApi}>
        {/* Pull to refresh: the ball that shows in the gap the list leaves (motion only). */}
        {motion && (
          <div ref={ptrBall} className="m-ptr" aria-hidden="true">
            <Pickleball />
          </div>
        )}
        {showSaved && <SavedScreenView saved={saved!} />}
        {holdRefresh && (
          <p className="preview-hold-tag" role="note" data-hold-refresh>
            Preview: live refresh paused on this phone. <span className="nowrap">?holdrefresh=off</span> ends it.
          </p>
        )}
        {/* Zip 37 "Home Screen tip" (only while on for this phone; iPhone Safari, second visit): the card above everything, THIS WEEK included. Always mounted so it sees whether a name was already picked when the page opened. */}
        <HomeScreenTip g={g} blocked={!ownPhone || pickName} />
        {load.loading && !g && !load.error && !showSaved && <ScheduleSkeleton />}
        {load.error && load.error.status !== 404 && (!g || !!viewAs) && <ErrorState error={load.error} onRetry={load.reload} />}

        {g && pickName && (
          <NamePicker
            g={g}
            demo={
              viewAs
                ? (p) => {
                    // Only changes who the organizer is viewing as; nothing is saved anywhere.
                    setSwitching(false);
                    onViewAs?.(p);
                    window.scrollTo(0, 0);
                  }
                : undefined
            }
            onPicked={async () => {
              // Stay on the name list until the new name's own data has arrived: for a moment the page still holds the
              // old name's credit and buttons, and a tap there would act as the new name.
              if (!(await load.quiet())) throw new Error('games did not load');
              setSwitching(false);
            }}
            onCancel={g.me ? () => setSwitching(false) : undefined}
          />
        )}

        {g && !pickName && (
          <>
            {/* Zip 51b "Money change note" (server/moneyNote.ts): first on the screen, and shown on a calm preview too (it is that zip's card). */}
            {view!.moneyNotes && view!.moneyNotes.length > 0 && <MoneyNotes notes={view!.moneyNotes} />}
            {/* Zip 58: the one-time congratulations card for a tournament's winners (and Americano's runner-up), until Nice. Zip 90: the prize reveal. */}
            {view!.tourAwards?.congrats && (
              <Suspense fallback={null}>
                <TourAwards
                  key={prizeKey}
                  c={view!.tourAwards.congrats}
                  onChanged={load.reload}
                  onPhase={(k: PrizeKind, p: PrizePhase) => setPrizePhase(prizeKey, k, p)}
                />
              </Suspense>
            )}
            {/* Zip 55 "Tournaments": the pinned ticket card (and the Only me strip), only when the server sent one for this phone. Shown on a calm preview too (it is that zip's card). */}
            {/* Zip 160: the only date alert: the organizer moved it ("The Cold Open moved to Wed Jan 20"), X to close, per player. A new tournament or its first date: none (Zip 60's "is scheduled for" is gone). */}
            {/* Zip 63: the pay countdown comes first (the brief: at the top of Home), so the slot draws this alert right under it. */}
            {/* Zip 183: a Pickup tourney this player is in (made from tonight's game): the same night card, first. The games stay listed under it. */}
            {view!.quickTourney && (
              <TournamentSlot
                key="quick"
                t={view!.quickTourney}
                onChanged={load.reload}
                pay={{ group: g.group, meName: g.me?.name ?? null, meId: g.me?.id ?? null }}
                notice={tournamentNotice(view!.quickTourney)}
              />
            )}
            {view!.tournament && (
              <TournamentSlot
                t={view!.tournament}
                onChanged={load.reload}
                pay={{ group: g.group, meName: g.me?.name ?? null, meId: g.me?.id ?? null, roster: g.players, usableCents: g.credit.usableCents, paysAnotherWay: g.me?.paysAnotherWay === true }}
                notice={tournamentNotice(view!.tournament)}
              />
            )}
            {/* Preview only (shared/previewCalm.ts): the alert cards stay hidden unless the phone opened ?alerts=all. */}
            {g.previewCalm !== true && (
            <>
            <TimeBars
              view={view!}
              onChanged={load.reload}
              onShowAll={() => {
                // Can't make it on a game further down than the list shows: show it, then its drop question opens.
                setShowAll(true);
                setLaterOpen(true);
                setLaterFolded(false);
                setFilter('all');
              }}
            />
            <FeeNotices g={view!} />
            {/* Zip 31 "Extended time" (only while on): "You owe $3 for the extra 30 min..." and the credit-used alerts. */}
            {g.extension && <ExtensionAlerts g={view!} onChanged={load.reload} />}
            {view!.payDue.length > 0 && <PayCard g={view!} onChanged={load.reload} enter={live} />}
            {/* Zip 85: a tournament ticket marked Didn't pay after the night: the same amber You owe card, Pay (the same Pay sheet) and I paid. */}
            {view!.ticketsOwed?.map((o) => <TicketOweCard key={o.tournamentId} g={view!} o={o} onChanged={load.reload} />)}
            {/* Zip 16 (AFTER_GAME_CARD): "$5 back to your credit" after Finalize, once, until closed or 7 days old. */}
            {g.afterGameCard === true && <AfterGameCard g={view!} />}
            {/* The organizer's hand adjustment to this player's credit (recent ones): always told, even with no pay card and no credit chip (credit taken to $0). */}
            {view!.payDue.length === 0 && recentAdjustment && g.alertCards === true && <AdjustedCard adj={recentAdjustment} />}
            {view!.payDue.length === 0 && recentAdjustment && g.alertCards !== true && (
              <p className="credit-adjusted" data-adjust-note data-adjust-home>
                <b>{adjustedPlayerLine(recentAdjustment.deltaCents, g.group.organizerName)}</b>
                {recentAdjustment.note && <span>{recentAdjustment.note}</span>}
              </p>
            )}
            </>
            )}
            {/* Preview only (calm): just the cards the zips being built change: the owe card (Unpaid nudge on, or it owes more after Finalize) and the after-game card. */}
            {g.previewCalm === true && view!.payDue.length > 0 && (nudge || (g.afterGameCard === true && view!.payDue.every((o) => !!o.more))) && <PayCard g={view!} onChanged={load.reload} enter={live} />}
            {g.previewCalm === true && view!.ticketsOwed?.map((o) => <TicketOweCard key={o.tournamentId} g={view!} o={o} onChanged={load.reload} />)}
            {g.previewCalm === true && g.afterGameCard === true && <AfterGameCard g={view!} />}
            {g.previewCalm === true && g.extension && <ExtensionAlerts g={view!} onChanged={load.reload} />}
            {/* Zip 57: the tournament's live window: the week's game cards fold into one button, opened and folded in place. */}
            {view!.tournament?.day?.today === true && (
              <button type="button" className="btn ghost block" data-future-toggle aria-expanded={futureOpen} onClick={() => setFutureOpen((v) => !v)}>
                {futureOpen ? 'Hide future games' : 'Show future games'}
              </button>
            )}
            {(view!.tournament?.day?.today !== true || futureOpen) && (
            <>
            {g.sessions.length === 0 && <Empty>No upcoming sessions yet.</Empty>}
            <div className={`schedule${g.playerFix1 ? ' pf1' : ''}`}>
              {/* Nothing to list (My games with no games): the switch still has a line of its own. */}
              {g.sessions.length > 0 && rows.length === 0 && (
                <div className="week-break tier-next filter-only">
                  <GameFilterToggle filter={filter} onChange={setFilter} />
                </div>
              )}
              {g.sessions.length > 0 && mineOnly && filtered.length === 0 && (
                <div className="card empty-mine" role="status">
                  <p>You’re not in any games yet</p>
                  <button className="link-btn quiet-link" onClick={() => setFilter('all')}>
                    See all games
                  </button>
                </div>
              )}
              {/* Zip 163 (mocks A and B): 14 or more days before the tournament, its game-card row sits in the list on its date (with the pinned
                  slim row at the top). Zip 161's rule while More games is folded; My games: only when they are on its list. */}
              {withTourRow(rows, !__E2E_BIG_TOUR__ && view!.tournament && !(mineOnly && !view!.tournament.me) ? listTourOf(view!.tournament, Date.parse(g.now), tz) : null, shownSessions.length < filtered.length).map((it, i, all) => {
                const at = it.tour ? it.tour.at : it.s.startsAt;
                const tier = weekTier(at, Date.parse(g.now), tz);
                const prevIt = i > 0 ? all[i - 1] : null;
                const prevAt = prevIt ? (prevIt.tour ? prevIt.tour.at : prevIt.s.startsAt) : null;
                const prev = prevAt ? weekTier(prevAt, Date.parse(g.now), tz) : null;
                // One header per tier: THIS WEEK, NEXT WEEK, LATER (every week after next shares one).
                const header = prev !== tier ? TIER_LABEL[tier] : null;
                // Zip 107: inside LATER, a thin line where the week changes (the tournament's row counts as a row of its own week).
                const line = prevAt ? laterWeekLine(prevAt, at, Date.parse(g.now), tz) : false;
                if (it.tour) {
                  const tv = view!.tournament!;
                  return (
                    <Fragment key="tour-row">
                      {line && <WeekLine />}
                      {header && (
                        <div className={`week-break tier-${tier}`}>
                          <h3>{header}</h3>
                          {i === 0 && <GameFilterToggle filter={filter} onChange={setFilter} />}
                        </div>
                      )}
                      <TourListRow day={tv.finalDate!} name={tv.name} time={startLabel(tv.start)} length={lengthWords(tv.minutes)} action={it.tour.action} label={it.tour.label} tier={tier} verifying={it.tour.verifying} />
                    </Fragment>
                  );
                }
                const gi = it.gi;
                const { s, leaving } = it;
                return (
                  <Fragment key={s.id}>
                    {line && <WeekLine />}
                    {header && (
                      <div className={`week-break tier-${tier}`}>
                        <h3>{header}</h3>
                        {/* The switch sits at the right end of the first line, as part of it. */}
                        {i === 0 && <GameFilterToggle filter={filter} onChange={setFilter} />}
                      </div>
                    )}
                    <ScheduleRow
                      s={s}
                      g={view!}
                      tier={tier}
                      highlight={s.id === focusId}
                      onChanged={load.reload}
                      setOverlay={setOverlay}
                      joinToast={joinToast}
                      celebrating={celebrating.has(s.id)}
                      prev={swapFrom ? (swapFrom.get(s.id) ?? null) : undefined}
                      leaving={leaving}
                      top={gi === 0}
                    />
                  </Fragment>
                );
              })}
            </div>
            {collapse
              ? laterGames.length > 0 && (
                  <button
                    className="btn ghost block"
                    data-later-toggle
                    aria-expanded={laterShown}
                    onClick={(e) => {
                      const btn = e.currentTarget;
                      setLaterOpen(!laterShown);
                      setLaterFolded(laterShown);
                      // Folding a long list leaves the button where the list was: bring it back into view.
                      if (laterShown) requestAnimationFrame(() => btn.scrollIntoView({ block: 'nearest' }));
                    }}
                  >
                    {laterShown ? 'Show fewer' : 'More games'}
                  </button>
                )
              : filtered.length > SHOW_FIRST && (
                  <button className="btn ghost block" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? 'Show fewer' : `More games (${filtered.length - SHOW_FIRST})`}
                  </button>
                )}
            </>
            )}
            {/* The end of the page: just a thin line and a little space. */}
            <div className="page-end" aria-hidden="true" />
            {/* Zip 18: the "Go to Admin" pill that was here is gone; the title (Alex + swap icon) at the top replaces it. */}
          </>
        )}
        {/* Organizer sign-in only on "Who are you?", never under the schedule. */}
        {plain && !viewAs && pickName && <OrganizerLink />}
        </NudgeContext.Provider>
        </MedalsContext.Provider>
      </main>
      {cashOut && (
        <CashOutPrompt
          key={cashOut.sessionId}
          sessionId={cashOut.sessionId}
          cents={cashOut.cents}
          onClose={() => setCashOut(null)}
          onChanged={load.reload}
          {...(g?.alertCards === true ? { card: { requestCents: cashOut.requestCents ?? cashOut.cents, organizer: firstNameOf(g.group.organizerName) } } : {})}
        />
      )}
      {/* Zip 17, Unpaid nudge: the sheet at the limit, and the Pay sheet for the unpaid games (the toast's Pay and "Pay $42"). */}
      {nudge && nudge.count > 0 && view && (
        <>
          <BlockSheet
            open={blockOpen && nudge.blocked}
            state={nudge}
            onClose={() => setBlockOpen(false)}
            onPay={() => {
              setBlockOpen(false);
              setNudgePay(true);
            }}
          />
          <NudgePay key={nudge.games.map((o) => o.sessionId).join('_')} g={view} games={nudge.games} open={nudgePay} onClose={() => setNudgePay(false)} onChanged={load.reload} />
        </>
      )}
      {g && credit && creditPop && showChip && (
        <Suspense fallback={null}>
          <CreditPop
            anchor={creditPop.anchor}
            byKeyboard={creditPop.byKeyboard}
            credit={credit}
            shownCents={chipHold ?? chipCredit!.balanceCents}
            organizerName={firstNameOf(g.group.organizerName)}
            onClose={() => setCreditPop(null)}
            onChanged={load.reload}
          />
        </Suspense>
      )}
      </WinsProvider>
    </InstantContext.Provider>
  );
}

/** "All games" / "My games": a quiet switch at the right end of the first section line. */
function GameFilterToggle({ filter, onChange }: { filter: GameFilter; onChange: (f: GameFilter) => void }) {
  const mine = filter === 'mine';
  return (
    <button
      type="button"
      className="filter-toggle"
      data-filter={filter}
      aria-label={`Showing ${mine ? 'my games' : 'all games'}. Switch to ${mine ? 'all games' : 'my games'}`}
      onClick={() => onChange(mine ? 'all' : 'mine')}
    >
      <FilterIcon />
      <span aria-hidden="true">{mine ? 'My games' : 'All games'}</span>
    </button>
  );
}

const NOT_LOADED = 'Your name is saved, but your games did not load. Reload this page.';

function NamePicker({
  g,
  onPicked,
  onCancel,
  demo,
}: {
  g: GroupView;
  onPicked: () => void | Promise<void>;
  onCancel?: () => void;
  /** "View as...": picking a name only switches the view. */
  demo?: (p: { id: string; name: string }) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // True after a pick whose games did not load: the old screen must not come back (Cancel reloads instead).
  const [stale, setStale] = useState(false);
  async function pick(playerId: string) {
    if (busy) return;
    setBusy(true);
    // A drop still waiting for Undo belongs to the name that tapped it: send it before the phone switches names.
    await settleHolds();
    // Instant taps: a save still waiting in line belongs to the old name too; it is not sent as the new one.
    actingWhoChanged();
    setBusy(false);
    if (demo) {
      const p = g.players.find((x) => x.id === playerId);
      if (p) demo({ id: p.id, name: p.name });
      return;
    }
    setBusy(true);
    try {
      await api('POST', '/api/me', { playerId });
      try {
        await onPicked();
      } catch {
        // The name is saved on this phone, but the games did not load: stay here so nobody acts on the old screen.
        // (Cancel now reloads the page: going back to the old screen would show another name's games.)
        setAdding(false);
        setStale(true);
        setError(NOT_LOADED);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your name.');
    } finally {
      setBusy(false);
    }
  }
  if (adding) return <AddMyName onPick={pick} onDone={() =>
        void Promise.resolve(onPicked()).catch(() => {
          setAdding(false);
          setStale(true);
          setError(NOT_LOADED);
        })
      } onBack={() => setAdding(false)} />;
  return (
    <section className="stack" aria-label="Pick your name">
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="name-grid names-3">
        {g.players.map((p) => (
          <button key={p.id} className={`btn ${g.me?.id === p.id ? '' : 'secondary'}${isLongName(p.name) ? ' name-long' : ''}`} disabled={busy} onClick={() => pick(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      <button className="btn ghost block" onClick={() => (demo ? toast('Demo: adding a name is off while viewing as a player.') : setAdding(true))}>
        Add my name
      </button>
      {onCancel && (
        <button className="btn ghost" disabled={busy} onClick={() => (stale ? window.location.reload() : onCancel())}>
          Cancel
        </button>
      )}
    </section>
  );
}

type AddStep = { step: 'name' } | { step: 'is_this_you'; matches: { id: string; name: string }[] };

/** Not on the list: type a name, check it isn't a duplicate, then on to the Welcome. */
function AddMyName({ onPick, onDone, onBack }: { onPick: (id: string) => Promise<void>; onDone: () => void; onBack: () => void }) {
  const [name, setName] = useState('');
  const [state, setState] = useState<AddStep>({ step: 'name' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(confirmNew: boolean) {
    setBusy(true);
    setError(null);
    try {
      // Adding a name switches this phone to it: a drop still waiting for Undo goes first, as the name that tapped it.
      await settleHolds();
      const res = await api<{ result: 'added' | 'looks_like'; matches?: { id: string; name: string }[] }>('POST', '/api/players/self', {
        name,
        confirmNew,
      });
      if (res.result === 'looks_like') setState({ step: 'is_this_you', matches: res.matches ?? [] });
      else onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add your name.');
      setState({ step: 'name' });
    } finally {
      setBusy(false);
    }
  }

  if (state.step === 'is_this_you') {
    return (
      <section className="stack" aria-label="Is this you?">
        <h2>Is this you?</h2>
        <div className="name-grid names-3">
          {state.matches.map((m) => (
            <button key={m.id} className={`btn secondary${isLongName(m.name) ? ' name-long' : ''}`} disabled={busy} onClick={() => onPick(m.id)}>
              {m.name}
            </button>
          ))}
        </div>
        <button className="btn block" disabled={busy} onClick={() => submit(true)}>
          No, I’m new
        </button>
        {/* Zip 76: back to the name box with the typed name kept, so a typo can be fixed. */}
        <button className="btn ghost block" type="button" disabled={busy} data-is-this-you-back onClick={() => setState({ step: 'name' })}>
          Back
        </button>
      </section>
    );
  }

  return (
    <form
      className="stack"
      aria-label="Add my name"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void submit(false);
      }}
    >
      <label className="field">
        Your name
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" autoFocus required />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <button className="btn block" type="submit" disabled={busy || !name.trim()}>
        Continue
      </button>
      <button className="btn ghost block" type="button" onClick={onBack}>
        Back
      </button>
    </form>
  );
}

/** "Alex" from the organizer's saved name (the first word), or "the organizer". */
function firstNameOf(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'the organizer';
}

/** "The organizer" at the start of a sentence (a name stays as it is). */
const upFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Hand adjustments to this player's credit closed with the X (Zip 11, Alert cards). Saved on the site (Zip 178, src/dismissals.ts). */
const ADJUST_SEEN_KEY = 'pb_adjust_seen';
function readAdjustSeen(): string[] {
  try {
    const v = JSON.parse(storageGet(ADJUST_SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Zip 11, Alert cards: "Credit adjusted: +$5" with Alex's reason under it, in blue (credit), and a small X. The X hides this one
 * adjustment on this phone (a newer one shows again); without the switch the line shows as before, with no X.
 */
function AdjustedCard({ adj }: { adj: { deltaCents: number; note: string; at: string } }) {
  const key = `${adj.at}:${adj.deltaCents}`;
  const [seen, setSeen] = useState<string[]>(readAdjustSeen);
  useDismissals();
  if (isDismissed(`adjust:${key}`) || phoneMemory(seen).includes(key)) return null;
  return (
    <AlertCard
      tone="blue"
      icon="credit"
      title={`Credit adjusted: ${signedPrice(adj.deltaCents)}`}
      sub={adj.note || undefined}
      data={{ 'data-adjust-note': true, 'data-adjust-home': true }}
      onX={() => {
        const next = [...readAdjustSeen().filter((x) => x !== key), key].slice(-50);
        rememberOnPhone(ADJUST_SEEN_KEY, JSON.stringify(next));
        setSeen(next);
        dismissOnSite([`adjust:${key}`]);
      }}
      xLabel="Credit adjusted"
    />
  );
}

/** Zip 60: the format alerts this phone dismissed. The key holds the tournament, the date pick and the player, so a re-pick shows a fresh one. */
const FORMAT_ALERT_SEEN_KEY = 'pb_format_alert_seen';
function readFormatAlertSeen(): string[] {
  try {
    const v = JSON.parse(storageGet(FORMAT_ALERT_SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
/** The alert card with the tournament's name and date, and the format (who decided it) under it. The X hides it for good on this phone. */
function FormatAlertCard({
  a,
  label = 'Tournament scheduled',
  data = 'data-format-alert',
  tone = 'blue',
  icon = 'court',
  filled = false,
}: {
  a: { key: string; title: string; sub?: string };
  label?: string;
  data?: string;
  /** Zip 74: the game night alerts' own color and badge (shorter games amber with a stopwatch; the Final blue with a trophy). */
  tone?: AcTone;
  icon?: AcIconName;
  /** Zip 74: the whole card in its tone (the shorter games alert). */
  filled?: boolean;
}) {
  const [seen, setSeen] = useState<string[]>(readFormatAlertSeen);
  useDismissals();
  if (isDismissed(`format:${a.key}`) || phoneMemory(seen).includes(a.key)) return null;
  return (
    <AlertCard
      as="section"
      tone={tone}
      icon={icon}
      className={filled ? 'ac-filled' : ''}
      label={label}
      title={a.title}
      sub={a.sub || undefined}
      data={{ [data]: true }}
      xLabel={a.title}
      onX={() => {
        const mine = [a.key];
        const next = [...readFormatAlertSeen().filter((x) => !mine.includes(x)), ...mine].slice(-50);
        rememberOnPhone(FORMAT_ALERT_SEEN_KEY, JSON.stringify(next));
        setSeen(next);
        dismissOnSite([`format:${a.key}`]);
      }}
    />
  );
}

/** Credit records whose after-game card this phone closed with the X (Zip 16). Remembered on this phone only. */
const AFTER_GAME_SEEN_KEY = 'pb_after_game_seen';
function readAfterGameSeen(): string[] {
  try {
    const v = JSON.parse(storageGet(AFTER_GAME_SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Zip 16, "After-game cards" (shared/afterGame.ts): "$5 back to your credit" / "Tue, Nov 3: final price $9 (6 played)", blue, with an X.
 * The amount is the sum of the credit records Finalize wrote (sent as they are by the server), never worked out again here. Two or more
 * games: one card. The X hides those records on this phone (a newer one shows again); 7 days after the credit it goes by itself.
 * Closing it changes no money.
 */
function AfterGameCard({ g }: { g: GroupView }) {
  const tz = g.group.timezone;
  const [seen, setSeen] = useState<string[]>(readAfterGameSeen);
  useDismissals();
  const closed = [...phoneMemory(seen), ...(g.afterGame ?? []).map((c) => c.id).filter((id) => isDismissed(`after:${id}`))];
  const card = afterGameCard(g.afterGame, closed, Date.parse(g.now), (iso) => formatShortDate(iso, tz), formatPrice);
  if (!card) return null;
  const close = () => {
    const next = [...readAfterGameSeen().filter((x) => !card.ids.includes(x)), ...card.ids].slice(-50);
    rememberOnPhone(AFTER_GAME_SEEN_KEY, JSON.stringify(next));
    setSeen(next);
    dismissOnSite(card.ids.map((id) => `after:${id}`));
  };
  const data = { 'data-after-game': true, 'data-after-game-cents': String(card.cents) };
  if (g.alertCards === true) {
    return <AlertCard as="section" tone="blue" icon="credit" label="Credit back" title={card.title} sub={card.sub} data={data} onX={close} xLabel={card.title} />;
  }
  return (
    <div className="fee-notice" {...data}>
      <Notice tone="ok">
        <span className="fee-notice-row">
          <span>
            <b>{card.title}</b> · {card.sub}
          </span>
          <button type="button" className="btn small ghost" aria-label={`Dismiss: ${card.title}`} data-dismiss onClick={close}>
            Dismiss
          </button>
        </span>
      </Notice>
    </div>
  );
}

/** The ids of cleared-debt notices this phone dismissed (shared/lateFees.ts feeClearedNotice). */
const FEE_SEEN_KEY = 'pb_fee_notices_seen';
function readFeeSeen(): string[] {
  try {
    const v = JSON.parse(storageGet(FEE_SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Zip 51b "Money change note": one card per note ("Rowan took your spot" over "Your $14 is cleared"), until its X is tapped. Zip 192: blue
 * with a check, and a small X where the "Got it" button was (the same save). The card leaves at once; if the save fails it comes back.
 */
function MoneyNotes({ notes }: { notes: NonNullable<GroupView['moneyNotes']> }) {
  const [gone, setGone] = useState<string[]>([]);
  const list = notes.filter((n) => !gone.includes(n.id));
  if (list.length === 0) return null;
  const gotIt = (id: string) => {
    setGone((g) => [...g, id]);
    api('POST', '/api/money-note/seen', { id })
      .then(() => alsoForViewedPlayer('/api/money-note/seen', { id }))
      .catch(() => setGone((g) => g.filter((x) => x !== id)));
  };
  return (
    <>
      {list.map((n) => {
        const { title, sub } = moneyNoteParts(n.text);
        return <AlertCard key={n.id} tone="blue" icon="ok" title={title} sub={sub} label={n.text} xLabel={n.text} onX={() => gotIt(n.id)} data={{ 'data-money-note': n.kind }} />;
      })}
    </>
  );
}

/**
 * "Good news: someone took your spot for Tue, Nov 3. You no longer owe $14." One notice per cleared late fee of THIS
 * player, in the usual banner look, shown each time the site opens until they close it (remembered on this phone).
 */
function FeeNotices({ g }: { g: GroupView }) {
  const [seen, setSeen] = useState<string[]>(readFeeSeen);
  const tz = g.group.timezone;
  useDismissals();
  const list = (g.feeNotices ?? []).filter((n) => !isDismissed(`fee:${n.id}`) && !phoneMemory(seen).includes(n.id));
  if (list.length === 0) return null;
  const dismiss = (id: string) => {
    const next = [...readFeeSeen().filter((x) => x !== id), id].slice(-50);
    rememberOnPhone(FEE_SEEN_KEY, JSON.stringify(next));
    setSeen(next);
    dismissOnSite([`fee:${id}`]);
  };
  // Zip 11, Alert cards: "You no longer owe $14" with "Someone took your Tue, Nov 3 spot" under it, and a small X (Zip 192; same memory).
  if (g.alertCards === true) {
    return (
      <>
        {list.map((n) => {
          const day = formatShortDate(n.startsAt, tz);
          const fee = formatPrice(n.feeCents ?? g.group.priceCents);
          const credit = n.creditCents > 0 ? formatPrice(n.creditCents) : null;
          return (
            <AlertCard
              key={n.id}
              tone="blue"
              icon="ok"
              title={credit ? `Your ${credit} is back as credit` : n.guest ? `You no longer owe ${fee} for ${n.guest}` : `You no longer owe ${fee}`}
              // The date never splits across lines, and "spot" stays with it (non-breaking spaces; the same words). Zip 49: a sub who took only
              // the guest's spot says so ("Someone took Sam's Tue, Nov 3 spot").
              sub={n.why === 'sub' ? `Someone took ${n.guest ? `${n.guest}’s` : 'your'} ${day.replace(/ /g, '\u00a0')}\u00a0spot` : `For ${day.replace(/ /g, '\u00a0')}`}
              data={{ 'data-fee-notice': n.why }}
              onX={() => dismiss(n.id)}
            />
          );
        })}
      </>
    );
  }
  return (
    <>
      {list.map((n) => (
        <div key={n.id} className="fee-notice" data-fee-notice={n.why}>
          <Notice tone="ok">
            <span className="fee-notice-row">
              <span>{feeClearedNotice(n.why, formatShortDate(n.startsAt, tz), formatPrice(n.feeCents ?? g.group.priceCents), n.creditCents > 0 ? formatPrice(n.creditCents) : null, n.guest ?? null)}</span>
              <button type="button" className="btn small ghost" onClick={() => dismiss(n.id)}>
                Dismiss
              </button>
            </span>
          </Notice>
        </div>
      ))}
    </>
  );
}

/** View as / Pretend (the demo copy): what Pay and I paid say, since nothing is sent or saved (Zip 31; real phones never see these). */
const DEMO_PAID_TOAST = 'Demo, nothing saved. Marked paid on the copy.';

/**
 * "I paid" / "Didn't pay?": the player marks their own payment, for one session or several. "I paid" sends the
 * amount the screen showed for each game, so a price that changed in the meantime is refused, not recorded.
 */
function usePaid(owed: { sessionId: string; cents: number; extCents?: number }[], onChanged: () => Promise<void>, guard = false) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ids = owed.map((o) => o.sessionId);
  // `guard` is PLAYER_FIX1: only then can the same game have buttons in two places, so only then do they take turns.
  const blocked = useMoneyInFlight(guard ? ids : []);
  const instant = useInstant<GroupView>();
  // Zip 160: `via` is an I paid sent by Open Venmo or Copy Venmo on the Pay sheet: the same save, told how it was sent (History), sent with
  // keepalive (the phone may be handing over to the Venmo app), and quiet (no "Marked paid": the card already reads Paid; Copy has its own toast).
  async function set(paid: boolean, via?: ClaimVia) {
    if (guard && ids.some((id) => inFlight.has(id))) return;
    const bodyOf = (o: (typeof owed)[number]) =>
      paid ? { paid, cents: o.cents, ...(o.extCents ? { extCents: o.extCents } : {}), ...(via ? { via } : {}) } : { paid };
    const opts = via ? { keepalive: true } : {};
    if (instant) {
      // Instant taps (INSTANT_TAPS): "I paid" is certain, so the card reads Paid at once and the Pay card goes; a failed save puts it
      // back. "Didn't pay?" leaves the amount to the server: the button shows it is working until the answer.
      const done = guard ? moneyStarted(ids) : () => {};
      // One tap can cover several games (the "Tonight: you owe" card): if some went through and then one failed, say so plainly.
      let went = 0;
      await instant.run({
        key: `paid:${ids.join(',')}`,
        patch: paid ? iPaidPatch(ids, serverNow()) : null,
        save: async () => {
          for (const o of owed) {
            // Zip 31: the extra time riding on this game ("$17 due") is paid with it (extCents); none: exactly the old body.
            await api('POST', `/api/sessions/${o.sessionId}/paid`, bodyOf(o), opts);
            went++;
          }
        },
        saved: paid ? (demoOn() ? DEMO_PAID_TOAST : via ? null : 'Marked paid') : null,
        what: paid ? 'I paid' : "Didn’t pay",
        failText: () => (went > 0 ? `Saved for ${went} of ${owed.length} games; the rest didn’t save. Tap again.` : null),
      });
      done();
      return;
    }
    const done = guard ? moneyStarted(ids) : () => {};
    setBusy(true);
    const release = holdLive();
    try {
      for (const o of owed) await api('POST', `/api/sessions/${o.sessionId}/paid`, bodyOf(o), opts);
      if (paid && (!via || demoOn())) toast(demoOn() ? DEMO_PAID_TOAST : 'Marked paid');
      await onChanged();
    } catch (err) {
      if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      await onChanged();
    } finally {
      setBusy(false);
      done();
      release();
    }
  }
  // `busy` is this button's own "Saving…"; `blocked` only disables (the other card is saving this game).
  return { busy, blocked, set };
}

/**
 * Players with credit don't see "I paid" until they tap Pay (Venmo opened).
 * Remembered on this phone, per game.
 */
/**
 * After Pay is tapped on a phone, wait about 2 seconds: if the Venmo app did not take over the screen, say so with a
 * small note ("No Venmo? Pay Alex directly"). The Pay button and its link are not touched. See src/venmoFallback.ts.
 */
function useNoVenmoNote(organizerName: string | null, enabled: boolean) {
  const toast = useToast();
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (pay: { url: string | null; appUrl: string | null }) => {
    // Off (Settings > Feature switches): Pay behaves exactly as it always did.
    if (!enabled || !venmoHandsOffToApp(pay)) return;
    stop.current?.();
    stop.current = watchVenmoLaunch(() => toast(noVenmoMessage(organizerName), 'ok', { stayMs: NO_VENMO_STAY_MS }));
  };
}

/**
 * Zip 31, "Extended time" (shared/extension.ts extAlerts): the alerts at the top of the player's screen, text only (no title line).
 *  - amber, coin $ badge: "You owe **$3** for the extra 30 min we added to yesterday's game. It'll be added to your next game." with a small
 *    underlined "Pay now instead" (the Pay sheet for just that amount; its I paid waits for the organizer like every I paid);
 *  - blue (the credit color, like the other credit alerts): "Your **$3** credit was used for ..." (or part of it, and what is still owed).
 * The X closes it for good on every phone (saved on the server; it cancels no debt). A new or changed share brings it back.
 */
function ExtensionAlerts({ g, onChanged }: { g: GroupView; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const tz = g.group.timezone;
  const [closed, setClosed] = useState<string[]>([]);
  const [sheet, setSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const ext = g.extension;
  if (!ext) return null;
  const alerts = extAlerts(
    ext.shares.map((x) => (closed.includes(x.sessionId) ? { ...x, seen: true } : x)),
    Date.parse(g.now),
    tz,
  );
  const owed = ext.owedCents;
  const pay = venmoPayUrl(g.group.venmoUrl, owed, `Pickleball extra court time${g.me?.name ? ` - ${g.me.name}` : ''}`);
  const close = async (ids: string[]) => {
    setClosed((c) => [...c, ...ids]);
    try {
      await api('POST', '/api/me/extension-seen', { sessionIds: ids });
      await alsoForViewedPlayer('/api/me/extension-seen', { sessionIds: ids });
    } catch (err) {
      if (isDemo(err)) return;
      // It simply shows again next time.
    }
  };
  // Zip 160: Open Venmo and Copy Venmo on this sheet are the same I paid (`via`: the sheet closes at once, the save survives the hand over to
  // Venmo, and the copy toast is not covered).
  const paidNow = async (via?: ClaimVia) => {
    setSaving(true);
    const release = holdLive();
    if (via) setSheet(false);
    try {
      await api('POST', '/api/me/extension-paid', { cents: owed }, via ? { keepalive: true } : {});
      setSheet(false);
      if (!via) toast('Marked paid');
      await onChanged();
    } catch (err) {
      if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      await onChanged();
    } finally {
      setSaving(false);
      release();
    }
  };
  if (alerts.length === 0) return null;
  return (
    <>
      {alerts.map((a) => (
        <article
          key={`${a.kind}:${a.sessionIds.join(',')}`}
          className={`ac ${a.kind === 'owe' ? 'ac-amber' : 'ac-blue'} xt-alert`}
          data-alert-card={a.kind === 'owe' ? 'amber' : 'blue'}
          data-ext-alert={a.kind}
          aria-label={a.kind === 'owe' ? 'Extra time owed' : 'Credit used for extra time'}
        >
          <div className="ac-row">
            <AcIcon name={a.kind === 'owe' ? 'owe' : 'credit'} />
            <div className="ac-text">
              {/* The money card's own text line and link (src/alert-cards.css .ac-sub, .ac-link): one style for every alert; bold only on the amount. */}
              <p className="ac-sub xt-alert-text">
                {a.text.before}
                <b>{a.text.amount}</b>
                {a.text.after}
              </p>
              {a.kind === 'owe' && owed > 0 && pay.url && (
                <div className="ac-links">
                  <button type="button" className="ac-link" data-ext-paynow onClick={() => setSheet(true)}>
                    Pay now instead
                  </button>
                </div>
              )}
            </div>
            <AcX label={a.kind === 'owe' ? 'Extra time owed' : 'Credit used for extra time'} onX={() => void close(a.sessionIds)} />
          </div>
        </article>
      ))}
      {pay.url && owed > 0 && (
        <PaySheet g={g} open={sheet} onClose={() => setSheet(false)} cents={owed} pay={pay} onTapPay={() => {}} busy={saving} saving={saving} onPaid={() => void paidNow()} onClaim={(via) => void paidNow(via)} />
      )}
    </>
  );
}

/** Zip 17, Unpaid nudge: what the game cards and the Want in card read (null: the switch is off, and they do exactly what they did). */
interface NudgeApi {
  state: NudgeState<GroupView['owed'][number]>;
  /** The "You owe $42" sheet. `fallback`: the server's words, shown as a toast if fresh data does not say blocked. */
  openBlock: (fallback?: string) => void;
}
const NudgeContext = createContext<NudgeApi | null>(null);
const useNudge = () => useContext(NudgeContext);

/**
 * I'm in. With the Unpaid nudge on and this screen already showing the balance paid (an I paid whose saves are still on their way), a
 * refusal at the limit is waited out once (1.5 seconds) before it counts. Off (`retry` false): exactly one request, as before.
 */
async function nudgeJoin(sessionId: string, retry: boolean): Promise<JoinResponse> {
  try {
    return await api<JoinResponse>('POST', `/api/sessions/${sessionId}/join`, {});
  } catch (err) {
    if (!retry || !(err instanceof ApiError) || err.code !== BLOCKED_CODE) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    return api<JoinResponse>('POST', `/api/sessions/${sessionId}/join`, {});
  }
}

/** At the limit: "You owe $42" / "For your last 3 games. Once it's paid, you can sign up again." / Pay $42 / Not now (the site's own sheet). */
function BlockSheet({ open, state, onClose, onPay }: { open: boolean; state: NudgeState; onClose: () => void; onPay: () => void }) {
  const t = blockSheet(state.count, state.cents);
  return (
    <Sheet open={open} title={t.title} onClose={onClose} className="nudge-block" hideClose>
      <div className="nudge-sheet" data-nudge-sheet>
        <p className="nudge-line">{t.line}</p>
        <button type="button" className="btn big block nudge-pay" data-nudge-pay onClick={onPay}>
          {t.pay}
        </button>
        <button type="button" className="btn block nudge-later" data-nudge-later onClick={onClose}>
          Not now
        </button>
      </div>
    </Sheet>
  );
}

/**
 * The Pay sheet (the site's own, PAY_SHEET) for just the unpaid games: the toast's Pay and the block sheet's "Pay $42". The same Venmo
 * link, note and I paid as the owe card's Pay, with the amounts the owe card shows for those games. I paid marks those games paid
 * (waiting for the organizer, like every I paid), so a blocked player can sign up again at once.
 */
function NudgePay({ g, games, open, onClose, onChanged }: { g: GroupView; games: GroupView['owed']; open: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const tz = g.group.timezone;
  const total = games.reduce((sum, o) => sum + o.amountCents, 0);
  const note = venmoNote(
    games.map((o) => o.startsAt),
    tz,
    g.me?.name,
  );
  const pay = venmoPayUrl(g.group.venmoUrl, total, note);
  const paid = usePaid(games.map((o) => ({ sessionId: o.sessionId, cents: o.amountCents })), onChanged, !!g.playerFix1);
  const payTap = usePayTapped(games.map((o) => o.sessionId).join('_'), g.playerFix1 ? games.map((o) => o.sessionId) : []);
  // The owe card's own rule: the Pay sheet only while it is on and a Venmo link is saved. Otherwise Pay brings the owe card into view
  // (its own Pay or I paid), so the Settings Apple Pay / Zelle number and a missing Venmo link are never guessed here.
  const sheetOn = !!g.paySheet && !!pay.url;
  useEffect(() => {
    if (!open || sheetOn) return;
    onClose();
    document.querySelector('[data-pay-card]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [open, sheetOn, onClose]);
  if (!sheetOn) return null;
  return (
    <PaySheet
      g={g}
      open={open}
      onClose={onClose}
      cents={total}
      pay={pay}
      onTapPay={payTap.mark}
      busy={paid.busy || paid.blocked}
      saving={paid.busy}
      onPaid={() => {
        onClose();
        void paid.set(true);
      }}
      onClaim={(via) => {
        onClose();
        void paid.set(true, via);
      }}
    />
  );
}

function usePayTapped(key: string, alsoKeys: string[] = []) {
  const storeKey = `pb_pay_tapped_${key}`;
  const read = () => {
    try {
      return localStorage.getItem(storeKey) === '1' || tappedThisVisit.has(storeKey);
    } catch {
      return tappedThisVisit.has(storeKey);
    }
  };
  const [tapped, setTapped] = useState(read);
  useEffect(() => setTapped(read()), [storeKey]);
  // Two Pay buttons for the same game (the card at the top and the game card) stay in step: a tap on one is seen by the other.
  useEffect(() => {
    const onTap = () => setTapped(read());
    window.addEventListener(PAY_TAPPED_EVENT, onTap);
    return () => window.removeEventListener(PAY_TAPPED_EVENT, onTap);
  }, [storeKey]);
  function mark() {
    for (const k of [storeKey, ...alsoKeys.map((id) => `pb_pay_tapped_${id}`)]) {
      tappedThisVisit.add(k);
      try {
        localStorage.setItem(k, '1');
      } catch {
        /* the button simply shows for this visit */
      }
    }
    setTapped(true);
    window.dispatchEvent(new Event(PAY_TAPPED_EVENT));
  }
  return { tapped, mark };
}

const PAY_TAPPED_EVENT = 'pb-pay-tapped';
/** Taps made in this visit, for a phone that will not keep localStorage. */
const tappedThisVisit = new Set<string>();

/**
 * Games whose money tap (I paid, Didn't pay?, Use credit, Undo) is being saved right now. The same game can have its
 * buttons in two places (the card at the top and the game card, PLAYER_FIX1), so the other place waits instead of
 * sending a second request. Only games with buttons in two places are ever affected.
 */
const inFlight = new Map<string, number>();
const inFlightWatchers = new Set<() => void>();
let inFlightVersion = 0;
function moneyStarted(ids: string[]): () => void {
  const touch = () => {
    inFlightVersion++;
    inFlightWatchers.forEach((w) => w());
  };
  for (const id of ids) inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
  touch();
  return () => {
    for (const id of ids) {
      const n = (inFlight.get(id) ?? 1) - 1;
      if (n <= 0) inFlight.delete(id);
      else inFlight.set(id, n);
    }
    touch();
  };
}
function useMoneyInFlight(ids: string[]): boolean {
  useSyncExternalStore(
    (cb) => {
      inFlightWatchers.add(cb);
      return () => void inFlightWatchers.delete(cb);
    },
    () => inFlightVersion,
    () => 0,
  );
  return ids.some((id) => inFlight.has(id));
}

/**
 * "Use credit": takes the player's credit off the games they owe for, only
 * when they tap. One call per game, earliest first; it stops when a call fails
 * or the credit is used up.
 */
function useCredit(onChanged: () => Promise<void>, gameIds: string[] = [], guard = false) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const blocked = useMoneyInFlight(guard ? gameIds : []);
  const instant = useInstant();
  // Set at once (state waits for a redraw), so a quick second tap is ignored instead of flashing an error.
  const working = useRef(false);
  async function use(sessionIds: string[], owedCents: number, potCents: number) {
    if (working.current || (guard && sessionIds.some((id) => inFlight.has(id)))) return;
    working.current = true;
    const done = guard ? moneyStarted(sessionIds) : () => {};
    setBusy(true);
    const release = holdLive();
    // Instant taps (INSTANT_TAPS): the server decides how much credit goes where, so the tapped button shows it is working.
    const unmark = instant ? markPressed() : () => {};
    let used = 0;
    try {
      // A drop still waiting for Undo goes first, so the credit it gives back is there to use.
      await settleHolds();
      let left = potCents;
      let potBefore = 0;
      let owedBefore = 0;
      for (const id of sessionIds) {
        if (left <= 0) break;
        const res = await api<{ ok: boolean; usedCents: number; paid: boolean; potBeforeCents: number; owedBeforeCents: number }>('POST', `/api/sessions/${id}/use-credit`, {});
        if (potBefore === 0) potBefore = res.potBeforeCents;
        owedBefore += res.owedBeforeCents;
        used += res.usedCents;
        left -= res.usedCents;
      }
      // Games the credit never reached still count as owed.
      owedBefore = Math.max(owedBefore, owedCents);
      unmark();
      if (used > 0) toast(creditUsedMessage(used, potBefore, owedBefore));
      else toast('No credit to use right now.');
      await onChanged();
    } catch (err) {
      if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      await onChanged();
    } finally {
      unmark();
      working.current = false;
      setBusy(false);
      done();
      release();
    }
  }
  /** "Undo" under "Paid with credit": the credit goes back, the game is owed again. */
  async function undo(sessionId: string) {
    if (working.current || (guard && inFlight.has(sessionId))) return;
    working.current = true;
    const done = guard ? moneyStarted([sessionId]) : () => {};
    setBusy(true);
    const release = holdLive();
    const unmark = instant ? markPressed() : () => {};
    try {
      await api('POST', `/api/sessions/${sessionId}/undo-credit`, {});
      unmark();
      toast('Credit put back');
      await onChanged();
    } catch (err) {
      if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      await onChanged();
    } finally {
      unmark();
      working.current = false;
      setBusy(false);
      done();
      release();
    }
  }
  return { busy, blocked, use, undo };
}

/**
 * Game day's payment card, at the very top: from 8:00 AM on game day until
 * the organizer marks it paid. Several unpaid sessions combine into one total
 * with one Venmo button. The button fills in the amount and a note like
 * "Pickleball Tue Nov 3 - Ryan" when Venmo allows it; otherwise the note shows
 * with Copy. Opening Venmo never marks anyone paid.
 */
/**
 * Zip 85 (🎾84 dry run, Alex approved): a tournament ticket the organizer marked Didn't pay after the night started. They played, so they owe it
 * like any unpaid game: the same amber You owe card ("You owe $18" / "For The Cold Open, Tue, Dec 1"), Pay opening the same Pay sheet (the
 * ticket's Venmo note), and I paid, which waits for the organizer like every I paid (the card goes until they answer). Its own card, so it stays
 * after the tournament card has gone from Home.
 */
function TicketOweCard({ g, o, onChanged }: { g: GroupView; o: NonNullable<GroupView['ticketsOwed']>[number]; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const tz = g.group.timezone || DEFAULT_TIMEZONE;
  const day = o.date ? formatShortDate(`${o.date}T17:00:00Z`, tz) : null;
  const pay = venmoPayUrl(g.group.venmoUrl, o.cents, `${o.name} ticket${g.me?.name ? ` - ${g.me.name}` : ''}`);
  // Zip 160: also sent by Open Venmo or Copy Venmo on the Pay sheet (`via`, History says how). No waiting words: "Marked paid", or nothing
  // when the tap opened Venmo or copied the handle (that has its own toast).
  async function paid(via?: ClaimVia) {
    setSheet(false);
    if (demoOn()) {
      toast(DEMO_PAY_TOAST);
      return;
    }
    setBusy(true);
    try {
      await api('POST', '/api/tournament/owed-paid', { tournamentId: o.tournamentId, cents: o.cents, ...(via ? { via } : {}) }, via ? { keepalive: true } : {});
      if (!via) toast('Marked paid');
      await onChanged();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not save. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <AlertCard
        as="section"
        tone="amber"
        icon="owe"
        label="Payment"
        titleAs="h2"
        data={{ 'data-ticket-owe': o.tournamentId }}
        title={oweTitle(o.cents)}
        sub={`For ${o.name}${day ? `, ${day}` : ''}`}
        links={
          // Zip 166: with a Venmo link there is no I paid here (the Pay sheet has its own); "Pays another way" players keep it.
          !pay.url || g.me?.paysAnotherWay === true ? (
            <button type="button" className="ac-link" data-ticket-owe-paid disabled={busy} onClick={() => void paid()}>
              {busy ? 'Saving…' : 'I paid'}
            </button>
          ) : undefined
        }
        action={
          pay.url ? (
            <button type="button" className="ac-btn" aria-label={`Pay ${formatPrice(o.cents)} with Venmo`} data-ticket-owe-pay disabled={busy} onClick={() => setSheet(true)}>
              Pay
            </button>
          ) : undefined
        }
      />
      <PaySheet g={g} open={sheet} onClose={() => setSheet(false)} cents={o.cents} pay={pay} onTapPay={() => undefined} onPaid={() => void paid()} onClaim={(via) => void paid(via)} busy={busy} saving={busy} />
    </>
  );
}

function PayCard({ g, onChanged, enter: enterNow }: { g: GroupView; onChanged: () => Promise<void>; enter?: boolean }) {
  // Only a card that appears after the page has settled enters; a later refresh never replays it.
  const enter = useRef(enterNow).current;
  const toast = useToast();
  const tz = g.group.timezone;
  const due = g.payDue;
  const total = due.reduce((sum, o) => sum + o.amountCents, 0);
  const note = venmoNote(
    due.map((o) => o.startsAt),
    tz,
    g.me?.name,
  );
  const pay = venmoPayUrl(g.group.venmoUrl, total, note);
  const paid = usePaid(due.map((o) => ({ sessionId: o.sessionId, cents: o.amountCents })), onChanged, !!g.playerFix1);
  const credit = useCredit(onChanged, due.map((o) => o.sessionId), !!g.playerFix1);
  // PLAYER_FIX1 on: tonight's game card has its own Pay too, so a tap here also counts for each game's own card.
  const payTap = usePayTapped(due.map((o) => o.sessionId).join('_'), g.playerFix1 ? due.map((o) => o.sessionId) : []);
  const watchNoVenmo = useNoVenmoNote(g.group.organizerName, !!g.payNote);
  // PAY_SHEET: Pay opens a small sheet instead of jumping straight into the Venmo app.
  const [sheet, setSheet] = useState(false);
  const sheetOn = !!g.paySheet && !!pay.url;
  // Spend the pot on the earliest game first; each game takes the smaller of what is left and what it costs.
  const dueByDate = [...due].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  let potLeft = g.credit.usableCents;
  let covered = 0;
  for (const o of dueByDate) {
    const take = Math.max(Math.min(potLeft, o.amountCents), 0);
    covered += take;
    potLeft -= take;
  }
  const showCredit = g.credit.usableCents > 0 && covered > 0;
  // Whenever there is credit to use, "Use credit" is the filled button and Pay is its outline twin (same as on the cards).
  const creditCovers = showCredit;
  const busy = paid.busy || credit.busy || paid.blocked || credit.blocked;
  const creditBtn = showCredit && (
    <button
      className={`btn block ${creditCovers ? 'big' : 'secondary'}`}
      data-use-credit
      disabled={busy}
      onClick={() => credit.use(dueByDate.map((o) => o.sessionId), total, g.credit.usableCents)}
    >
      {credit.busy ? 'Saving…' : 'Use credit'}
    </button>
  );
  const todayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz });
  const tonight = due.length === 1 && todayKey(due[0].startsAt) === todayKey(g.now);
  // A late fee says why: "You owe $14 for Tue, Nov 3 (late drop)" (shared/lateFees.ts rule 7).
  const why = (o: (typeof due)[number]) => (o.lateFee ? ` (${lateFeeLabel(o.lateFee)})` : '');
  // Zip 17, Unpaid nudge: "You owe $28" / "$14 each: Nov 3 and Nov 5" (one line). Off: the words below, exactly as before.
  const nudgeWords = !!g.unpaidNudge;
  const iPaidOnCard = showCredit ? payTap.tapped : g.me?.paysAnotherWay === true;
  const nudgeLine = nudgeWords ? `${oweLine(due, tz)}${due.length === 1 ? why(due[0]) : ''}` : '';
  const title = nudgeWords
    ? oweTitle(total)
    : due.length > 1
      ? `You owe ${formatPrice(total)} total`
      : tonight && !due[0].lateFee
        ? `${sameDayWord(due[0].startsAt, tz) === 'tonight' ? 'Tonight' : 'Today'}: you owe ${formatPrice(total)}`
        : `You owe ${formatPrice(total)} for ${formatShortDate(due[0].startsAt, tz)}${why(due[0])}`;
  const detail = (o: (typeof due)[number]) =>
    [o.finalized && !o.lateFee ? 'final price' : null, o.creditCents > 0 ? `after your ${formatPrice(o.creditCents)} credit` : null].filter(Boolean).join(', ');
  // (On this card the amounts are already after any credit; each game's own line says what is left.)
  // The organizer's latest hand adjustment to their credit (recent ones only), with the reason.
  const adjustNote = latestAdjustment(g.credit.history, Date.parse(g.now));
  const who = firstNameOf(g.group.organizerName);
  // Zip 11, Alert cards: the same card as one amber action card. The same buttons with the same rules: Pay on the right (the Pay
  // sheet or Venmo, exactly as below), and I paid / Use credit as links under the title whenever the card below would show them.
  if (g.alertCards === true) {
    // Zip 166: with a Venmo link, no I paid on this card (the Pay sheet has its own), unless the player is marked "Pays another way" or this is a Use credit state (unchanged).
    const iPaidLink = (!pay.url || iPaidOnCard) && (
      <button type="button" className="ac-link" data-i-paid disabled={busy} onClick={() => paid.set(true)}>
        {paid.busy ? 'Saving…' : 'I paid'}
      </button>
    );
    const creditLink = showCredit && (
      <button type="button" className="ac-link" data-use-credit disabled={busy} onClick={() => credit.use(dueByDate.map((o) => o.sessionId), total, g.credit.usableCents)}>
        {credit.busy ? 'Saving…' : 'Use credit'}
      </button>
    );
    const several = due.length > 1;
    const lateList = several && due.some((o) => o.lateFee || detail(o));
    // Zip 16 (AFTER_GAME_CARD): one game that owes more after Finalize reads "You owe $2 more" / "Tue, Nov 3: final price $11 (5 played)".
    const more = !several ? oweMoreText(due[0], (iso) => formatShortDate(iso, tz), formatPrice) : null;
    return (
      <AlertCard
        as="section"
        tone="amber"
        icon="owe"
        className={enter ? 'm-enter' : ''}
        label="Payment"
        titleAs="h2"
        data={{ 'data-pay-card': true }}
        title={<RollText text={more ? more.title : title} />}
        sub={
          more ? (
            more.sub
          ) : nudgeWords ? (
            <span className="nudge-owe-line" data-nudge-line>
              {nudgeLine}
            </span>
          ) : several ? (
            <>
              {due.length} games
              {lateList && (
                <span className="ac-sub-list">
                  {' · '}
                  {due.map((o) => `${formatShortDate(o.startsAt, tz)}${why(o)} ${formatPrice(o.amountCents)}`).join(', ')}
                </span>
              )}
            </>
          ) : detail(due[0]) ? (
            `${formatPrice(due[0].amountCents)}, ${detail(due[0])}`
          ) : undefined
        }
        links={
          pay.url ? (
            iPaidLink || creditLink ? (
              <>
                {iPaidLink}
                {creditLink}
              </>
            ) : undefined
          ) : creditLink || undefined
        }
        action={
          pay.url ? (
            <a
              className="ac-btn"
              href={pay.url}
              data-app-href={pay.appUrl ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Pay ${formatPrice(total)} with Venmo`}
              data-pay
              onClick={(e) => {
                if (sheetOn) {
                  e.preventDefault();
                  setSheet(true);
                  return;
                }
                payTap.mark();
                watchNoVenmo(pay);
                openVenmo(e, pay);
              }}
            >
              Pay
            </a>
          ) : (
            <button type="button" className="ac-btn" data-i-paid disabled={busy} onClick={() => paid.set(true)}>
              {paid.busy ? 'Saving…' : 'I paid'}
            </button>
          )
        }
      >
        {adjustNote && (
          <p className="ac-sub ac-extra" data-adjust-note>
            <b>Credit adjusted: {signedPrice(adjustNote.deltaCents)}</b>
            {adjustNote.note && <span> · {adjustNote.note}</span>}
          </p>
        )}
        {!pay.url && <p className="ac-sub ac-extra">Pay {who} however you usually do.</p>}
        {pay.url && !pay.prefilled && (
          <div className="ac-sub ac-extra ac-note-row">
            <span>
              Send {formatPrice(total)} with the note <strong>{note}</strong>
            </span>
            <button type="button" className="ac-link" onClick={async () => ((await copyText(note)) ? toast('Note copied') : toast("Couldn’t copy the note.", 'error'))}>
              Copy note
            </button>
          </div>
        )}
        {sheetOn && (
          <PaySheet
            g={g}
            open={sheet}
            onClose={() => setSheet(false)}
            cents={total}
            pay={pay}
            onTapPay={payTap.mark}
            busy={busy}
            saving={paid.busy}
            onPaid={() => {
              setSheet(false);
              void paid.set(true);
            }}
            onClaim={(via) => {
              setSheet(false);
              void paid.set(true, via);
            }}
          />
        )}
      </AlertCard>
    );
  }
  return (
    <section className={`card pay-card${enter ? ' m-enter' : ''}`} aria-label="Payment">
      <h2>
        <RollText text={title} />
      </h2>
      {nudgeWords ? (
        <p className="small nudge-owe-line" data-nudge-line>
          {nudgeLine}
        </p>
      ) : due.length > 1 ? (
        <ul className="pay-list">
          {due.map((o) => (
            <li key={o.sessionId}>
              {formatShortDate(o.startsAt, tz)}
              {why(o)}: <RollText text={formatPrice(o.amountCents)} />
              {detail(o) && <span className="muted"> ({detail(o)})</span>}
            </li>
          ))}
        </ul>
      ) : (
        detail(due[0]) && (
          <p className="small">
            {formatPrice(due[0].amountCents)}, {detail(due[0])}
          </p>
        )
      )}
      {adjustNote && (
        <p className="small pay-adjusted" data-adjust-note>
          <b>{adjustedPlayerLine(adjustNote.deltaCents, g.group.organizerName)}</b>
          {adjustNote.note && <span>{adjustNote.note}</span>}
        </p>
      )}
      {/* Pay, and a quiet "I paid" right with it for anyone who paid another way (Apple Cash, cash). */}
      {pay.url ? (
        <>
          {creditCovers && creditBtn}
          <a
            className={`btn block ${creditCovers ? 'secondary' : 'big'}`}
            href={pay.url}
            data-app-href={pay.appUrl ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Pay ${formatPrice(total)} with Venmo`}
            onClick={(e) => {
              if (sheetOn) {
                e.preventDefault();
                setSheet(true);
                return;
              }
              payTap.mark();
              watchNoVenmo(pay);
              openVenmo(e, pay);
            }}
          >
            Pay with Venmo
          </a>
          {!creditCovers && creditBtn}
          {iPaidOnCard && (
            <button className="btn block secondary" disabled={busy} onClick={() => paid.set(true)}>
              {paid.busy ? 'Saving…' : 'I paid'}
            </button>
          )}
        </>
      ) : (
        <>
          {creditCovers && creditBtn}
          <button className={`btn block ${creditCovers ? 'secondary' : 'big'}`} disabled={busy} onClick={() => paid.set(true)}>
            {paid.busy ? 'Saving…' : 'I paid'}
          </button>
          {!creditCovers && creditBtn}
        </>
      )}
      {sheetOn && (
        <PaySheet
          g={g}
          open={sheet}
          onClose={() => setSheet(false)}
          cents={total}
          pay={pay}
          onTapPay={payTap.mark}
          busy={busy}
          saving={paid.busy}
          onPaid={() => {
            setSheet(false);
            void paid.set(true);
          }}
          onClaim={(via) => {
            setSheet(false);
            void paid.set(true, via);
          }}
        />
      )}
      {!pay.url && <p className="small muted">Pay {who} however you usually do.</p>}
      {pay.url && !pay.prefilled && (
        <div className="venmo-note">
          <span className="small">
            Send {formatPrice(total)} with the note <strong>{note}</strong>
          </span>
          <button className="btn small secondary" onClick={async () => ((await copyText(note)) ? toast('Note copied') : toast("Couldn’t copy the note.", 'error'))}>
            Copy note
          </button>
        </div>
      )}
    </section>
  );
}

/** The organizer's small plain holiday note ("Election Day \u00b7 check hours"). Players no longer see holidays. */
export function HolidayPill({ name, venueNote, confirmed }: { name: string; venueNote?: boolean; confirmed?: boolean }) {
  return (
    <span className="holiday">
      {name}
      {venueNote && !confirmed ? ' · check hours' : ''}
    </span>
  );
}

/**
 * TONIGHT_GLOW on: the banner across the top of a date tile. A game tomorrow says TMRW on player and organizer tiles alike (Zip 184).
 * Zip 103: on game day the word is TONIGHT for a game from 5:00 PM, TODAY before (`today`, shared/time.ts sameDayTag); same band, same glow.
 */
function DayBanner({ day, today = 'TONIGHT' }: { day: 'tonight' | 'tomorrow'; today?: 'TONIGHT' | 'TODAY' }) {
  return <span className={`tonight-tag day-tag ${day}`}>{day === 'tonight' ? today : 'TMRW'}</span>;
}

const TILE_DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/**
 * "TUE / 3 / NOV" tile for the left of a schedule row, like a paper
 * calendar: red weekday, big dark day, small gray month. `mine` adds a small
 * green check in the corner (you're in).
 */
export function DateTile({ iso, tz, mine, ts = '', day, alwaysTonight }: { iso: string; tz: string; mine?: boolean; ts?: string; day?: TileDay; alwaysTonight?: boolean }) {
  const p = localParts(Date.parse(iso), tz);
  const month = formatMonthDay(iso, tz).split(' ')[0].toUpperCase();
  // Zip 124: the day word is blue on any day but Tuesday and Thursday. A tournament tile (alwaysTonight) keeps its look.
  const offDay = !alwaysTonight && !isUsualDay(iso, tz);
  return (
    <div className={`tile${mine ? ' mine' : ''}${ts}${day ? ` day-${day}` : ''}`} aria-hidden="true">
      {ts && <TileBorders />}
      {/* TONIGHT_GLOW on: `day` is set on game day and the day before; otherwise (and always with the switch off) the weekday. */}
      {/* Zip 103: TODAY for a game before 5 PM. A tournament tile (alwaysTonight) keeps its words exactly as before. */}
      {day ? <DayBanner day={day} today={alwaysTonight ? 'TONIGHT' : sameDayTag(iso, tz)} /> : <span className={`dow${offDay ? ' dow-off' : ''}`}>{TILE_DOW[p.weekday]}</span>}
      <span className="day">{p.day}</span>
      <span className="mon">{month}</span>
      {mine && (
        <span className="tile-check">
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="m3.2 6.2 1.9 1.9 3.8-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
    </div>
  );
}

const CHECK = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The player card's date tile. Normal: weekday, big day, month. Tonight: a
 * blue TONIGHT strip where the weekday would be. Every tile has the same fill and one plain outline (by row, src/player-cards.css).
 * A check badge on the corner when you're in.
 */
function PlayerTile({ iso, tz, mine, tonight, ts = '', day }: { iso: string; tz: string; mine: boolean; tonight: boolean; ts?: string; day?: TileDay }) {
  const p = localParts(Date.parse(iso), tz);
  const month = formatMonthDay(iso, tz).split(' ')[0].toUpperCase();
  const dowClass = isUsualDay(iso, tz) ? 'dow' : 'dow dow-off'; // Zip 124: blue day word off Tuesday and Thursday
  // TONIGHT_GLOW on: `day` is given (tonight, tomorrow or null; Zip 145: tomorrow says TMRW) and decides the tag; off, `day` is undefined and the old blue TONIGHT strip is drawn.
  const tag =
    day !== undefined ? (
      day ? (
        <DayBanner day={day} today={sameDayTag(iso, tz)} />
      ) : (
        <span className={dowClass}>{TILE_DOW[p.weekday]}</span>
      )
    ) : tonight ? (
      <span className="tonight-tag">{sameDayTag(iso, tz)}</span>
    ) : (
      <span className={dowClass}>{TILE_DOW[p.weekday]}</span>
    );
  return (
    <div className="tile-wrap" aria-hidden="true">
      <div className={`tile ptile${mine ? ' mine' : ''}${ts}${day ? ` day-${day}` : ''}`}>
        {tag}
        {/* Zip 29: no weekday under the TONIGHT band any more (TONIGHT, 10, NOV), as in the approved mock. */}
        <span className="day">{p.day}</span>
        <span className="mon">{month}</span>
      </div>
      {mine && <span className="tile-check">{CHECK}</span>}
    </div>
  );
}

/** A comment of this many characters or fewer is a pill; a longer one is a soft box. */
const NOTE_PILL_MAX = 18;
const noteLook = (text: string) => (text.trim().length <= NOTE_PILL_MAX ? 'note-pill' : 'note-box');

/**
 * What this player owes on a card, in the compact look. At most two lines
 * after the names: the money line (an amber chip with its button beside it, or
 * the green "Paid" pill with the quiet links on the same line) and one line of
 * small links ("I paid", "Drop out"). `drop` is the "Drop out" link. On game
 * day after 8:00 AM the card at the top takes over the buttons and this shows
 * only the chip, unless PLAYER_FIX1 is on: then tonight's card has the same Pay and
 * "I paid" as every later card, and the top card keeps its own. In the flat LATER
 * rows the money line is the right column.
 */
function RowPay({
  g,
  s,
  onTop,
  onChanged,
  drop,
}: {
  g: GroupView;
  s: PlayerSessionView;
  onTop: boolean;
  onChanged: () => Promise<void>;
  drop: ReactNode;
}) {
  const mine = s.mine!;
  // Zip 31 "Extended time": the extra time owed rides on this game when it is the one the server picked ("$17 due", "incl. $3 extension").
  const extCents = g.extension && g.extension.nextSessionId === s.id && mine.paymentStatus !== 'paid' && mine.oweCents > 0 ? g.extension.owedCents : 0;
  const dueCents = mine.oweCents + extCents;
  const paid = usePaid([{ sessionId: s.id, cents: mine.oweCents, ...(extCents > 0 ? { extCents } : {}) }], onChanged, !!g.playerFix1);
  const credit = useCredit(onChanged, [s.id], !!g.playerFix1);
  const payTap = usePayTapped(s.id);
  const watchNoVenmo = useNoVenmoNote(g.group.organizerName, !!g.payNote);
  const rowToast = useToast();
  const busy = paid.busy || credit.busy || paid.blocked || credit.blocked;
  // PAY_SHEET: Pay opens a small sheet instead of jumping straight into the Venmo app.
  const [sheet, setSheet] = useState(false);
  // PLAYER_FIX1 off: the card at the top takes over the buttons on game day, as always.
  const chipOnly = onTop && !g.playerFix1;
  // Zip 179 (Alex): paid, then a guest was added: the card keeps saying what is paid and Pay comes back for the rest.
  const claimShort = mine.paymentStatus === 'paid' && mine.claimCents !== undefined && mine.oweCents > 0;
  if (mine.paymentStatus === 'paid' && !claimShort) {
    // Zip 169: an unconfirmed I paid reads "Verifying payment" (Didn't pay? for 5 minutes, then just the words until a Venmo email matches or
    // Alex answers); once confirmed the chip says "Paid" (no amount, Alex: Zip 169). "Paid with credit" is as it was.
    const verifying = mine.verifying === true && !mine.paidWithCredit;
    return (
      <div className={`sched-money stacked${verifying ? ' vf-money' : ''}`}>
        {verifying ? (
          <Verifying right={<TakeBackLink until={mine.takeBackUntil} disabled={paid.busy || paid.blocked || credit.busy || credit.blocked} onTap={() => void paid.set(false)} />} />
        ) : (
          <span className="pchip chip-ok paid-tag" data-paid>
            <RollText text={mine.paidWithCredit ? 'Paid with credit' : 'Paid'} />
          </span>
        )}
        <span className="inline-links">
          {/* Credit use can be taken back; only their own "I paid" can be undone here, the organizer's stays. */}
          {mine.paidWithCredit && (
            <button className="link-btn quiet-link" data-undo-credit disabled={credit.busy || credit.blocked || paid.blocked} onClick={() => credit.undo(s.id)}>
              Undo
            </button>
          )}
          {drop}
        </span>
      </div>
    );
  }
  const left = mine.creditCents > 0;
  // Credit already on the seat (used at sign-up, or with Use credit): its own small chip, even before a court is booked.
  const creditChip = left && (
    <span className="pchip chip-credit-used" data-credit-used>
      <RollText text={`Credit ${formatPrice(mine.creditCents)} used`} />
    </span>
  );
  const paidCents = claimShort ? (mine.claimCents ?? 0) : mine.guests?.length ? mine.paidEarlierCents : 0;
  const paidChip = paidCents > 0 && (
    <span className={`pchip ${claimShort ? 'chip-warn' : 'chip-ok paid-tag'}`} data-part-paid={claimShort ? 'verifying' : 'paid'}>
      {claimShort ? `Verifying ${formatPrice(paidCents)}` : `Paid ${formatPrice(paidCents)}`}
    </span>
  );
  if (mine.oweCents <= 0) {
    // Nothing due on the card (paid by other means, or no court booked yet with "Ask for payment on every game" off):
    // no Pay, but credit they can use is always offered ("Use $14 credit").
    const useNow = mine.useCreditCents > 0 && (
      <button className="btn pay-btn" data-use-credit disabled={busy} onClick={() => credit.use([s.id], mine.useCreditCents, mine.useCreditCents)}>
        <RollText text={`Use ${formatPrice(mine.useCreditCents)} credit`} />
      </button>
    );
    return (
      <div className="sched-money stacked">
        {creditChip}
        {useNow}
        <span className="inline-links">{drop}</span>
      </div>
    );
  }
  // With credit to use, "Use credit" is the filled button and Pay is its outline twin (covers all or part).
  const showCredit = mine.useCreditCents > 0;
  const chip = (
    <span className="pchip chip-warn" data-owe>
      <RollText text={`${formatPrice(dueCents)} due`} />
      {showCredit && !left && (
        <span className="chip-credit">
          {' · '}
          <RollText text={`${formatPrice(g.credit.usableCents)} credit`} />
        </span>
      )}
    </span>
  );
  if (chipOnly) {
    return (
      <div className="sched-money stacked">
        {left ? (
          <span className="chip-pair">
            {creditChip}
            {chip}
          </span>
        ) : (
          chip
        )}
        <span className="inline-links">{drop}</span>
      </div>
    );
  }
  const pay = venmoPayUrl(g.group.venmoUrl, dueCents, venmoNote(s.startsAt, g.group.timezone, g.me?.name) + (extCents > 0 ? ' + extra time' : ''));
  const filled = 'btn pay-btn';
  const outline = 'btn pay-btn outline';
  const creditBtn = showCredit && (
    <button className={filled} data-use-credit disabled={busy} onClick={() => credit.use([s.id], mine.oweCents, mine.useCreditCents)}>
      Use credit
    </button>
  );
  const creditHint = showCredit && !left ? <span className="credit-hint sr-only">{creditHintText(mine.useCreditCents, g.credit.usableCents, mine.oweCents)}</span> : null;
  const payLabel = `Pay ${formatPrice(dueCents)}`;
  // Zip 166 (the clean money row): a Venmo payer who is not in a Use credit state has no amber "$14 due" chip (Pay says the amount), the
  // blue "Credit $5 used" pill sits to the right of Pay, and there is no I paid on the card (the Pay sheet has its own). Only a player marked
  // "Pays another way" (Zip 160) keeps a quiet I paid, on the Pay row when it fits.
  const cleanRow = !!pay.url && !showCredit;
  const another = g.me?.paysAnotherWay === true;
  // Always pay first when credit does not cover it; "I paid" stays for anyone who paid another way.
  const payBtn = pay.url ? (
    <a
      className={showCredit ? outline : `${filled} pay-blue`}
      href={pay.url}
      data-app-href={pay.appUrl ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Pay ${formatPrice(dueCents)} with Venmo`}
      onClick={(e) => {
        if (g.paySheet) {
          e.preventDefault();
          setSheet(true);
          return;
        }
        if (demoOn()) {
          // The demo copy: Venmo never opens; say so and mark it paid on the copy (nothing saved).
          e.preventDefault();
          rowToast(DEMO_PAY_TOAST);
          void paid.set(true);
          return;
        }
        payTap.mark();
        watchNoVenmo(pay);
        openVenmo(e, pay);
      }}
    >
      {left || cleanRow ? <RollText text={payLabel} /> : 'Pay'}
    </a>
  ) : (
    <button className={showCredit ? outline : filled} disabled={busy} onClick={() => paid.set(true)}>
      I paid
    </button>
  );
  const iPaid = pay.url && (cleanRow ? another : !showCredit || payTap.tapped) && (
    <button className="link-btn quiet-link" disabled={busy} onClick={() => paid.set(true)}>
      I paid
    </button>
  );
  return (
    <>
      {g.paySheet && pay.url && (
        <PaySheet
          g={g}
          open={sheet}
          onClose={() => setSheet(false)}
          cents={dueCents}
          pay={pay}
          onTapPay={payTap.mark}
          busy={busy}
          saving={paid.busy}
          onPaid={() => {
            setSheet(false);
            void paid.set(true);
          }}
          onClaim={(via) => {
            setSheet(false);
            void paid.set(true, via);
          }}
        />
      )}
      <div className={`sched-money pay-line${cleanRow ? ' pay-clean' : ''}`} data-pay-row={cleanRow ? 'clean' : undefined}>
        {!cleanRow && paidChip}
        {!cleanRow && creditChip}
        {!cleanRow && chip}
        {creditHint}
        <span className="sched-btns">
          {showCredit && creditBtn}
          {payBtn}
        </span>
        {cleanRow && paidChip}
        {cleanRow && creditChip}
        {cleanRow && iPaid}
      </div>
      <div className={`sched-links inline-links${extCents > 0 ? ' xt-incl-row' : ''}`}>
        {!cleanRow && iPaid}
        {claimShort && <TakeBackLink until={mine.takeBackUntil} disabled={busy} onTap={() => void paid.set(false)} />}
        {drop}
        {extCents > 0 && (
          <span className="xt-incl" data-ext-incl>
            {inclNote(extCents)}
          </span>
        )}
      </div>
    </>
  );
}

/** "Game on": 8 small pickleballs pop out of the card once (about 400 ms). Decoration only; it never takes a tap. */
function Burst() {
  const skinOn = useSkinOn();
  return (
    <span className="m-burst" aria-hidden="true">
      {Array.from({ length: 8 }, (_, k) => {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        return (
          <span key={k} style={{ display: 'contents', ['--k' as string]: k, ['--dx' as string]: `${Math.round(Math.cos(a) * 74)}px`, ['--dy' as string]: `${Math.round(Math.sin(a) * 46)}px` }}>
            {skinOn ? <THEME.Badge index={k} /> : <Pickleball />}
          </span>
        );
      })}
    </span>
  );
}

/**
 * One session in the schedule. Three looks by tier: THIS WEEK (big tile,
 * green outline, soft shadow), NEXT WEEK (smaller, thin outline) and LATER
 * (a flat two-column row). The tile carries the weekday (or TONIGHT), date,
 * and a check when you're in; the short time sits under it. No green tint for
 * joined. The calendar icon sits at the right end of the status line.
 */
/**
 * "Card cleanup" (Zip 10): the card's content block is vertically centered to the date tile (the tile only, not the time under it).
 * The tile's height goes on the card as --cl-tile-h; the body is at least that tall and centers what it holds, so content taller than
 * the tile simply starts at the top of the tile. Follows the tile when it changes size (larger text, a rotated phone).
 */
function useTileCenter(ref: { current: HTMLElement | null }, on: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    const tile = el.querySelector<HTMLElement>('.sched-tilecol .tile-wrap');
    if (!tile) return undefined;
    // offsetHeight: the laid-out height, never a size caught in the middle of an entry animation (a transform).
    const set = () => el.style.setProperty('--cl-tile-h', `${tile.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return () => el.style.removeProperty('--cl-tile-h');
    const ro = new ResizeObserver(set);
    ro.observe(tile);
    return () => {
      ro.disconnect();
      el.style.removeProperty('--cl-tile-h');
    };
  }, [ref, on]);
}

export function ScheduleRow({
  s,
  g,
  tier,
  onChanged,
  highlight,
  setOverlay,
  joinToast,
  celebrating,
  leaving,
  held,
  minHeight,
  contentTop,
  moneyRoom,
  prev,
  top,
}: {
  s: PlayerSessionView;
  g: GroupView;
  tier: WeekTier;
  /** Zip 12, the saved copy of the last screen: drawn only, with no button, link or money line at all (src/lastScreen.ts). */
  held?: boolean;
  /** Zip 12, the saved copy: the height this card had on the live screen it copies (so nothing slides at the swap). */
  minHeight?: number;
  /** Zip 12, the saved copy: where this card's words started on the live screen (from the card's top), so they do not move at the swap. */
  contentTop?: number;
  /** Zip 180, the saved copy: the height of the money row on the live card. Held empty, so the balls and names do not move at the swap. */
  moneyRoom?: number;
  /**
   * Zip 12, the first fresh screen after the saved copy: this card as the copy showed it (null: the copy did not have it). Only what
   * changed fades in (the balls and names, the status, a whole new card, and the buttons and money lines the copy never draws).
   */
  prev?: PlayerSessionView | null;
  onChanged: () => Promise<void>;
  /** Opened from a shared link to this session. */
  highlight?: boolean;
  /** Draw a tap at once (I'm in, a held Drop out) until the server answers, or take it back off. */
  setOverlay: (id: string, kind: 'join' | 'drop' | null) => void;
  joinToast: (sessionId: string, before: number, res: JoinResponse, noCourt?: boolean) => void;
  /** The pickleballs ripple once: this game just reached 4 and this device had not seen it. */
  celebrating?: boolean;
  /** Fading out of the list. */
  leaving?: boolean;
  /** Zip 38, Christmas skin: the first game listed (the snow cap sits on it, its ornaments jingle when the theme is turned on). */
  top?: boolean;
}) {
  const skinOn = useSkinOn();
  const tz = g.group.timezone;
  const toast = useToast();
  const instantTaps = useInstant<GroupView>();
  // Zip 17, Unpaid nudge (null when off): at the limit I'm in looks dimmed and opens the "You owe" sheet instead of signing up.
  const nudge = useNudge();
  const nudgeBlocked = !held && !!nudge?.state.blocked;
  const [busy, setBusy] = useState(false);
  // Set at once (state waits for a redraw), so a quick second tap is ignored instead of flashing an error.
  const working = useRef(false);
  const [askOut, setAskOut] = useState(false);
  // Zip 51 (F-16): the server said the Drop out money changed since the dialog was drawn: the dialog opens again with the real words.
  const [dropChanged, setDropChanged] = useState(false);
  // Zip 42 "Guest spot": the host's "Remove guest" confirm.
  // Zip 179: which guest it is about; with 2 or 3 guests a small list comes first (`pickGuest`).
  const [askGuest, setAskGuest] = useState<string | null>(null);
  const [pickGuest, setPickGuest] = useState(false);
  // Opened from the "time changed" notice's Can't make it: the same drop flow, in that notice's words.
  const [fromNotice, setFromNotice] = useState(false);
  const mine = s.mine;
  const inSession = mine?.status === 'confirmed';
  const open = !s.canceled && !s.started;
  const nowMs = Date.parse(g.now);
  const motion = useMotion();
  // Motion: the status control eases from the I'm in button into the chip (and back), and what just changed pops.
  const rowRef = useRef<HTMLElement>(null);
  useStatusMorph(rowRef);

  async function run(path: string, label: (data: any) => string, patch?: (v: GroupView) => GroupView, body: Record<string, unknown> = {}) {
    if (working.current) return;
    if (instantTaps) {
      // Instant taps (INSTANT_TAPS): a drop sent now is the server's call (late fees, credit), so the tapped button shows it is
      // working. A failed save puts the screen back with a plain toast.
      working.current = true;
      setAskOut(false);
      const release = holdLive();
      const what = path === 'withdraw' ? 'Drop out' : undefined;
      // Zip 51 (F-16): a drop whose money changed is not an error: the dialog comes back with the real words (no toast for it).
      const res = await instantTaps.run({ key: `seat:${s.id}`, patch: patch ?? null, save: () => api<any>('POST', `/api/sessions/${s.id}/${path}`, body), saved: label, what, quietFail: path === 'withdraw' });
      working.current = false;
      release();
      if (res.status === 'failed' && path === 'withdraw') {
        if (isDropChanged(res.error)) await askAgain();
        else if (isDemo(res.error)) toast((res.error as Error).message);
        else toast(failureWords(res.error, what), 'error');
      }
      return;
    }
    working.current = true;
    setBusy(true);
    const release = holdLive();
    let again = false;
    try {
      toast(label(await api<any>('POST', `/api/sessions/${s.id}/${path}`, body)));
      await onChanged();
    } catch (err) {
      if (path === 'withdraw' && isDropChanged(err)) again = true;
      else if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      if (!again) await onChanged();
    } finally {
      working.current = false;
      setBusy(false);
      setAskOut(false);
      release();
    }
    if (again) await askAgain();
  }

  // Zip 51 (F-16): a dialog asked again for a seat that is gone by then (someone else's tap took it out) closes for good.
  useEffect(() => {
    if (askOut && !inSession) {
      setAskOut(false);
      setDropChanged(false);
    }
  }, [askOut, inSession]);

  /**
   * Zip 51 (F-16): Drop out tapped in the dialog. The screen holds its live updates while a sheet is open, so the dialog can be old: one quick
   * look at the server first. Different money: the dialog stays open with the real words ("This just changed."), nothing is sent. The same: the
   * drop goes ahead with its quote, and the server checks once more when it is sent. No signal: it goes ahead (the server still checks).
   */
  async function confirmDrop(lead?: string) {
    if (working.current) return;
    const shown = dropQuote(mine);
    let changed = false;
    if (shown) {
      working.current = true;
      setBusy(true);
      try {
        const fresh = await api<GroupView>('GET', '/api/group');
        changed = dropQuote(fresh.sessions.find((x) => x.id === s.id)?.mine ?? null) !== shown;
      } catch {
        /* no signal: the server checks the quote when the drop is sent */
      } finally {
        working.current = false;
        setBusy(false);
      }
    }
    if (changed) return askAgain();
    setFromNotice(false);
    dropOut(lead);
  }

  /** Zip 51 (F-16): the server refused a drop because its money changed: load the real numbers, then open the dialog again with them. */
  async function askAgain() {
    await onChanged();
    setDropChanged(true);
    setAskOut(true);
  }

  /** Undo tapped after the drop had already been sent (page hid, or the last instant): say so, never pretend. */
  const tooLateToast = (undone: boolean) => {
    if (!undone) toast("Too late, you’re already out. Tap I’m in to rejoin.", 'error');
  };

  /** I'm in: the card fills at once; if the server says no, it goes back and the banner says why. */
  async function join() {
    if (working.current) return;
    // Tapping I'm in while a drop is still waiting for Undo just takes the drop back.
    if (undoHold(s.id)) {
      toast("You’re back in");
      return;
    }
    if (nudge?.state.blocked) return nudge.openBlock();
    const before = s.confirmed.length;
    const instant = canJoinInstantly(s);
    working.current = true;
    setBusy(true);
    const release = holdLive();
    if (instant) setOverlay(s.id, 'join');
    // Instant taps (INSTANT_TAPS): a full game or the waitlist is the server's call, so the button shows it is working.
    const unmark = !instant && instantTaps ? markPressed() : () => {};
    try {
      await sendDropsBeforeJoin(s.id);
      joinToast(s.id, before, await nudgeJoin(s.id, !!nudge && !nudge.state.blocked), isNoCourt(s));
      await onChanged();
    } catch (err) {
      setOverlay(s.id, null);
      // Zip 17: the server refused at the limit (this screen was older): the sheet once the fresh data shows it, else its words.
      if (nudge && err instanceof ApiError && err.code === BLOCKED_CODE) {
        await onChanged();
        nudge.openBlock(err.message);
        return;
      }
      if (isDemo(err)) toast(err.message);
      else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
      await onChanged();
    } finally {
      unmark();
      setOverlay(s.id, null);
      working.current = false;
      setBusy(false);
      release();
    }
  }

  /**
   * Drop out: the card shows it at once, but nothing is sent for 5 seconds so Undo can take it back
   * (money is involved, so a finished drop is never reversed). Closing the page sends it right away.
   */
  function dropOut(lead?: string) {
    setAskOut(false);
    setDropChanged(false);
    if (working.current) return;
    // Zip 51 (F-16): the money this dialog showed. The server drops only at exactly this; anything else comes back as "look again".
    const quote = dropQuote(mine);
    const body = quote ? { quote } : {};
    // Too close to the start, or to the late-drop deadline, to wait: send it now, like before, so the 5 seconds never change how it counts.
    const soon = Date.now() + UNDO_MS + 3_000;
    const deadline = Date.parse(s.dropCutoffAt);
    if (Date.parse(s.startsAt) - Date.now() < 10_000 || (deadline > Date.now() - 1_000 && deadline < soon)) {
      void run(
        'withdraw',
        (d) => (d?.lateFee ? lateDropToast(formatPrice(d.lateFee.cents), d.lateFee.paid) : droppedText(d?.creditReturnedCents ?? 0, d?.creditBackCents ?? 0, "You’re out.")),
        undefined,
        body,
      );
      return;
    }
    const id = s.id;
    setOverlay(id, 'drop');
    // Tapped in the organizer's View as (a demo copy): nothing about it is written to, or cleared from, the phone's
    // real drop note, and if the demo has ended or moved to another player by the time it is sent (Exit within the
    // 5 seconds), there is nothing to send: it must never reach the live site as a real drop.
    const inDemo = demoOn();
    const viewedAt = viewingAs();
    const myNote: PendingDropNote = { sessionId: id, at: Date.now(), playerId: g.me?.id, signupAt: mine?.signupAt, ...(quote ? { quote } : {}) };
    const forget = () => {
      if (!inDemo) removeNote(myNote);
    };
    if (!inDemo) addNote(myNote);
    // Sent because the page was going away (closed, hidden, switched app): a failure then is most likely no
    // signal while leaving, so the note stays and the drop is finished on return or the next open.
    let leavingSend = false;
    startHold(id, {
      send: async (leaving) => {
        leavingSend = leaving;
        if (inDemo && (!demoOn() || viewingAs() !== viewedAt)) return;
        // keepalive on every real drop: a second Drop out sends this one at once, and the page may close right after.
        await api('POST', `/api/sessions/${id}/withdraw`, body, { keepalive: !inDemo });
      },
      settled: async (err) => {
        if (err && leavingSend && err instanceof ApiError && err.code === 'offline') return;
        forget();
        if (err && isDropChanged(err)) {
          // Zip 51 (F-16): nothing was dropped; the dialog opens again with the real money.
          setOverlay(id, null);
          await askAgain();
          return;
        }
        if (err) {
          setOverlay(id, null);
          if (isDemo(err)) toast(err.message);
          else toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
        }
        await onChanged();
        setOverlay(id, null);
      },
      undone: () => {
        forget();
        setOverlay(id, null);
      },
    });
    // Says what happens to their money: "You dropped out. $14 credit returned." (nothing is sent until Undo runs out).
    // Late fees on and the game would go short: "You're out. You owe $14 unless someone takes your spot." (shared/lateFees.ts).
    const lateOwes = mine?.lateDrop?.owes ? mine.lateDrop : null;
    toast(lateOwes ? lateDropToast(formatPrice(lateOwes.feeCents), lateOwes.paid) : droppedText(mine?.dropCreditCents ?? 0, mine?.dropCashCents ?? 0, lead, mine?.dropClaimCents ?? 0, firstNameOf(g.group.organizerName)), 'ok', { stayMs: UNDO_MS - BANNER_FADE_MS, action: { label: 'Undo', onClick: () => tooLateToast(undoHold(id)) } });
  }

  const court = courtStatus(s, tz);
  // The court on the tile's border and the time under it (always on; only the moved-game notice has a switch).
  const ts: TsKind | null = tsKind(court.kind);
  const flip = useCourtFlip(s.id, ts);
  const asking = !held && !!s.timeAsk && g.timeShift !== false && inSession && open;
  useEffect(() => {
    if (!asking) return undefined;
    return registerCant(s.id, () => {
      setFromNotice(true);
      setAskOut(true);
    });
  }, [asking, s.id]);

  // Zip 42 "Guest spot": guestLine gives the same names when there is no guest.
  const line = guestLine(s.confirmed);
  const names = line.names;
  const everyone = g.players.map((p) => p.name);
  const onTop = g.payDue.some((o) => o.sessionId === s.id);
  const isIn = inSession && !s.canceled;
  // Zip 121 auto-in (only on the organizer's own answer, while the CourtReserve sync is on): he is in every game by himself, so no I'm in
  // or Drop out here (Zip 121b, Alex Dec 4: "You're in" stays, as before) (his one way out is the gear's "I'm out, keep game" on his Home).
  const autoIn = g.autoIn === true;
  // Both only after a real change (never on the first draw of the page): you just got in / the money line changed.
  const justJoined = useJustChanged(isIn, 700);
  // Coarse on purpose (yes or no, not the amounts), so a changed amount alone never re-pops the buttons.
  const moneyKey = `${isIn ? 1 : 0}|${(mine?.oweCents ?? 0) > 0 ? 1 : 0}|${(mine?.creditCents ?? 0) > 0 ? 1 : 0}`;
  const moneyFresh = useJustChanged(moneyKey, 700);
  const paidFresh = useJustChanged(mine?.paymentStatus === 'paid', 700);
  const tonight = open && isTodayWord(playerDay(s.startsAt, tz, nowMs).word);
  // Zip 14, GAME_DAY_CARD (src/GameDay.tsx): today's game (or, on a preview with ?gamedaytest=on, the next game's date) is the game day card.
  // Off: false, and every line below draws exactly what it did.
  // Until the game ends, not only until it starts (Court stays up for late arrivals).
  const gameDay = isGameDayCard(g, s, !s.canceled && isTodayWord(playerDay(s.startsAt, tz, nowMs).word));
  // Zip 7 switches. TONIGHT_GLOW: the tile wears TONIGHT (or TODAY) on game day (Eastern calendar days); Zip 111: a game tomorrow wears the soft
  // green band with TMRW (Zip 145, playerTileDay). PLAYER_CARDS_SIMPLE: no court words or dot.
  const dayTag: TileDay | undefined = g.tonightGlow === true ? (gameDay ? 'tonight' : playerTileDay(s.startsAt, tz, nowMs, open && !s.canceled)) : undefined;
  const simple = g.playerCardsSimple === true;
  // Zip 9, CARD_TIME_BUTTONS: the start and the length under the tile, and one joined Calendar | Directions button instead of the icon.
  const cardButtons = g.cardTimeButtons === true;
  // Zip 10's card look (the only look since Zip 113): no count text (only the circles, one row), the people icon before the names, the
  // content centered to the date tile, a filled I'm in; a LATER game is a smaller tinted card with the same slots.
  useTileCenter(rowRef, true);
  // Zip 12, the saved copy: the words start where they started on the live card (the live card's buttons can make the words sit higher
  // than a card without them, which Card cleanup centers). Top-aligned, then moved down by what is missing.
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const card = rowRef.current;
    if (!held || contentTop === undefined || !body || !card) return;
    const first = body.firstElementChild as HTMLElement | null;
    if (!first) return;
    body.style.justifyContent = 'flex-start';
    body.style.paddingTop = '';
    const now = first.getBoundingClientRect().top - card.getBoundingClientRect().top;
    const delta = contentTop - now;
    if (Math.abs(delta) > 0.5) body.style.paddingTop = `${parseFloat(getComputedStyle(body).paddingTop || '0') + delta}px`;
  }, [held, contentTop]);
  // Zip 166: the Drop out link is the round exit button at the right end of the "You're in" line (see ExitButton). The joined calendar |
  // directions button and the calendar icon are no longer drawn on upcoming cards (the game day card keeps Court and Directions).
  // PLAYER_CARDS_SIMPLE: the spots count is always there.
  const showCount = !s.canceled;
  // Zip 42 "Guest spot": the host's own guest. "Remove guest" sits right before Drop out while the switch is on for this screen.
  // Only the organizer adds guests (Alex, Dec 22).
  const myGuests = mine?.guests ?? [];
  const myGuest = myGuests[0] ?? null;
  const askedGuest = myGuests.find((x) => x.name === askGuest) ?? null;
  const guestLinks = isIn && open && g.guestSpot === true;
  const canDrop = isIn && open && !autoIn;
  // Zip 166: only "Remove guest" stays in the card's links row; Drop out is the exit button.
  const dropLink = guestLinks && myGuest && (
    <button className="link-btn quiet-link remove-guest-link" data-remove-guest disabled={busy} aria-busy={busy} onClick={() => (myGuests.length > 1 ? setPickGuest(true) : setAskGuest(myGuest.name))}>
      Remove guest
    </button>
  );
  // Zip 166: the words in the Drop out popup, the same words the old centered dialog had (only the container changed). With nothing at stake
  // (no money line, no guest, no late fee) the popup has no sentence at all: just the title, the X and Yes. After "This just changed." the
  // old words follow in full, as the old dialog said them.
  const dropMoney = mine ? dropMoneyLine(mine.dropCreditCents, mine.dropCashCents, mine.dropClaimCents ?? 0, firstNameOf(g.group.organizerName)) : '';
  const late = mine?.lateDrop;
  const cutoff = late ? lateCutoffWords(late.cancelByAt, tz) : '';
  const dropText: string = myGuest
              ? // Zip 42: the guest drops out too. "You still owe $28 if no one takes your 2 spots" only for a late drop (mocks 4 and 5).
                // Round 3: the wording follows how many spots the game would be short (2, 1 or none).
                hostDropText(
                  myGuests.map((x) => x.name),
                  late && myGuest.status === 'confirmed'
                    ? { cutoff, spots: late.owes ? (late.guestSpots ?? myGuests.length + 1) : 0, owesCents: late.feeCents, paid: late.paid, backCents: late.pairBackCents ?? 0 }
                    : null,
                  formatPrice,
                  mine && !(late?.owes) ? dropMoneyLine(mine.dropCreditCents, mine.dropCashCents, mine.dropClaimCents ?? 0, firstNameOf(g.group.organizerName)) : '',
                )
            : late
              ? // Past 10:00 PM the night before with late fees on: what this drop costs (shared/lateFees.ts rule 9).
                lateDropDialogText(
                  cutoff,
                  late.owes,
                  formatPrice(late.feeCents),
                  mine.dropCreditCents + mine.dropCashCents > 0 ? `your ${formatPrice(mine.dropCreditCents + mine.dropCashCents)} comes back as credit` : null,
                  late.paid,
                )
              : // Zip 76: what happens to money already paid, in the toast's words.
                `Your spot opens up for someone else.${dropMoney}`;
  const plainDrop = !myGuest && !late && !dropMoney.trim();
  const dropBody: ReactNode =
    dropChanged || !plainDrop ? (
      <>
        {/* Zip 51 (F-16): opened again because the money changed after the popup was first drawn: the words below are the real ones now. */}
        {dropChanged && <strong className="drop-changed" data-drop-changed>This just changed. </strong>}
        {dropText}
      </>
    ) : null;
  const dropYes = () => {
    // From the notice the banner never says "dropped out": "You're out. $14 credit returned." (same money words).
    const lead = fromNotice ? "You’re out." : undefined;
    void confirmDrop(lead);
  };
  const dropClose = () => {
    setFromNotice(false);
    setAskOut(false);
    setDropChanged(false);
  };
  const exitBtn = canDrop && <ExitButton open={askOut && inSession && !fromNotice} busy={busy} body={dropBody} onOpen={() => setAskOut(true)} onClose={dropClose} onYes={dropYes} />;
  const payShows = !held && isIn && !!mine && (mine.paymentStatus === 'paid' || mine.oweCents > 0 || mine.creditCents > 0 || mine.useCreditCents > 0 || onTop);

  // The gray "If 6 play, you get $5 back as credit." for someone who would be 5th or later (not joined, room left). It sits under the button.
  const notIn = open && !inSession;
  // (The money note is never on the saved copy: its card keeps its height.)
  const note = !held && notIn && !s.atLimit ? s.shortGame || s.courts === 2
        ? gameCreditBackNote(viewPrice(s, { pricePerPlayerCents: g.group.priceCents, typicalCourtCostCents: 0 }), s.confirmed.length, g.group.maxPlayers, formatPrice)
        : creditBackNote(g.group.priceCents, s.confirmed.length, g.group.maxPlayers, formatPrice)
      : null;

  // The status line: "You're in · Court booked", the court word with a dot, or Canceled (with the organizer's reason).
  const courtWord = <span>{court.playerText}</span>;
  let status: ReactNode;
  // A canceled game's reason is shown like a comment: a pill when the reason is short, a soft box when it is long (same words as before).
  const reasonShown = s.canceled && s.courtState !== 'not_opened' && !!s.cancelReason;
  if (s.canceled) status = <span className={`st-canceled${reasonShown ? ` ${noteLook(s.cancelReason!)}` : ''}`}>{s.courtState === 'not_opened' ? court.playerText : s.cancelReason ? `Canceled - ${s.cancelReason}` : 'Canceled'}</span>;
  else if (isIn && simple)
    // PLAYER_CARDS_SIMPLE: "You're in" and the calendar icon, nothing about the court (Zip 121b: also on the organizer's auto-in games).
    status = (
      <>
        <span className="st-lead">
          <strong className="st-in">You’re in</strong>
        </span>
        <span className="st-tail">{exitBtn}</span>
      </>
    );
  else if (simple) status = null;
  else if (isIn)
    status = (
      <>
        <span className="st-lead">
          <strong className="st-in">You’re in</strong>
          <span className="st-sep">·</span>
        </span>
        <span className="st-tail">
          <span className="court-status">{courtWord}</span>
          {exitBtn}
        </span>
      </>
    );
  else
    status = (
      <span className="court-status">
        <span className="court-dot" aria-hidden="true" />
        {courtWord}
      </span>
    );

  // Zip 76: a game at the most it can hold (12, no waitlist) says Full; the I'm in it replaces would always be refused.
  const joinBtn = autoIn ? null : notIn && s.atLimit ? (
    <button className="btn sched-btn outline" data-full disabled>
      Full
    </button>
  ) : notIn && (
    <button
      className={`btn sched-btn join-btn${nudgeBlocked ? ' nudge-dim' : ''}`}
      data-join
      data-nudge-blocked={nudgeBlocked ? '' : undefined}
      aria-haspopup={nudgeBlocked ? 'dialog' : undefined}
      disabled={busy}
      aria-busy={busy}
      onClick={join}
    >
      {/* Zip 169: the compact green button has a person-plus icon at the left (22 px, 6 px gap; padding 0 16px 0 10px in CSS .join-btn). */}
      <svg className="join-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <circle cx="9.5" cy="8" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
        <path d="M3.4 19.2c.5-3.3 3-5.2 6.1-5.2s5.6 1.9 6.1 5.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M19 6.2v5.4M16.3 8.9h5.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
      {busy ? 'Saving…' : "I’m in"}
    </button>
  );
  const noteEl = note && (
    <p className="credit-note" data-credit-note>
      {note}
    </p>
  );

  return (
    <article
      ref={rowRef}
      id={`row-${s.id}`}
      className={`sched ${tier === 'later' ? 'tier-next cl-later' : `tier-${tier}`}${top && skinOn ? ' xs-top' : ''} cl${gameDay ? ' gd' : ''}${s.canceled ? ' off' : ''}${highlight ? ' highlight' : ''}${leaving ? ' leaving' : ''}${asking ? ' ts-asking' : ''}${moneyFresh ? ' m-fresh' : ''}${justJoined ? ' m-joined' : ''}${paidFresh ? ' m-paid' : ''}`}
      aria-hidden={leaving ? true : undefined}
      data-tier={tier}
      data-held={held ? 'yes' : undefined}
      style={minHeight ? { minHeight } : undefined}
      {...swapMarks(prev, s, names)}
      data-mine={isIn ? 'in' : undefined}
      data-extra={s.extra ? 'yes' : undefined}
      data-autoin={autoIn && !s.canceled && !gameDay ? 'yes' : undefined}
      data-game-day={gameDay ? (s.court ?? 'tbd') : undefined}
      aria-labelledby={`s-${s.id}`}
    >
      <div className="sched-tilecol">
        <PlayerTile iso={s.startsAt} tz={tz} mine={isIn} tonight={(tonight || gameDay) && !s.canceled} ts={s.extra ? '' : tsClass(ts, flip)} day={dayTag} />
        <div className="sched-when-col">
        {(() => {
          // Only the start ("7:30 PM") so it always fits under the tile. A game of another length also shows
          // where it ends, on a second short line, so nobody is misled.
          const t = cardTime(s.startsAt, s.endsAt, tz, g.group.usualMinutes);
          // CARD_TIME_BUTTONS: the start, and under it a smaller gray line with the length ("2 hours", "1.5 hours"), on every card.
          // The game day card always has both lines ("7:30 PM", "2 hours"), as in the approved mock.
          if (cardButtons || gameDay) {
            const length = lengthWords(gameMinutes(s.startsAt, s.endsAt));
            return (
              <div className={`sched-time z9-time${tsClass(ts, flip)}`} data-sched-time data-ts={ts ?? undefined}>
                <span aria-hidden="true">{tsTime(t.start, ts)}</span>
                {length && (
                  <span className="z9-length" aria-hidden="true" data-length>
                    {length}
                  </span>
                )}
                {/* Zip 172: a 2-court game says so, quietly, under the length (never "1 court"). */}
                {s.courts === 2 && (
                  <span className="z9-length" aria-hidden="true" data-courts-label>
                    2 courts
                  </span>
                )}
              </div>
            );
          }
          return (
            <div className={`sched-time${t.end ? ' range' : ''}${tsClass(ts, flip)}`} data-sched-time data-ts={ts ?? undefined}>
              <span aria-hidden="true">{tsTime(t.start, ts)}</span>
              {t.end && <span aria-hidden="true">{'\u2013'}{t.end}</span>}
              {s.courts === 2 && (
                <span className="z9-length" aria-hidden="true" data-courts-label>
                  2 courts
                </span>
              )}
            </div>
          );
        })()}
        </div>
      </div>
      <h2 id={`s-${s.id}`} className="sr-only">
        {formatWeekday(s.startsAt, tz)}, {formatMonthDay(s.startsAt, tz)}, {formatTimeRange(s.startsAt, s.endsAt, tz)}
        {s.courts === 2 ? ', 2 courts' : ''}
        {isIn ? ". You’re in" : ''}
      </h2>
      <div className="sched-body" ref={bodyRef}>
        {status !== null && (
          <div className="sched-head">
            <div className={`sched-status court-${court.kind}${cardButtons && isIn && open ? ' z9-status' : ''}`} data-court={court.kind}>
              {status}
            </div>
          </div>
        )}
        {gameDay && <GameDayButtons court={s.court ?? null} court2={s.court2 ?? null} organizerName={g.group.organizerName} dayLabel={formatShortDate(s.startsAt, tz)} held={held} />}
        <div className="sched-main">
          {showCount && (
            // The circles alone (past 4 they keep coming on the same row), the count is read out.
            <div className="in-line cl-balls">
              <SpotDots names={names} me={g.me?.name} celebrate={celebrating && !gameDay} oneRow first={top} />
            </div>
          )}
          {showCount && <NamesLine names={names} me={g.me?.name} everyone={everyone} icon {...(line.guestAt ? { guestAt: line.guestAt } : {})} />}
          {/* Zip 42 round 3: a guest removed late whose spot is still owed. */}
          {isIn &&
            mine?.guestsOwed?.map((o) => (
              <p className="sched-sub" data-guest-owed key={o.name}>
                {o.paid ? `${o.name}’s spot: your ${formatPrice(o.cents)} stays on this game unless someone takes it.` : `${o.name}’s spot: ${formatPrice(o.cents)} owed unless someone takes it.`}
              </p>
            ))}
          {/* Only for someone who was in the game: nobody else paid for it. */}
          {s.canceled && inSession && mine.lateFee?.kind === 'canceled_late' ? (
            <p className="sched-sub" data-late-fee>
              Canceled late. {mine.lateFee.oweCents > 0 ? `You still owe ${formatPrice(mine.lateFee.oweCents)}.` : `Your ${formatPrice(mine.lateFee.priceCents ?? viewFlat(s, g.group.priceCents))} stays on this game.`}
            </p>
          ) : (
            s.canceled && inSession && mine.paymentStatus !== 'not_applicable' && <p className="sched-sub">If you paid, it’s now your credit.</p>
          )}

          {s.extra && <span className="sr-only">Extra game</span>}
          {s.note && (s.note.trim().length <= NOTE_PILL_MAX ? <span className="game-note note-pill">{s.note.trim()}</span> : <p className="game-note note-box">{s.note}</p>)}
        </div>

        {payShows && <RowPay g={g} s={s} onTop={onTop} onChanged={onChanged} drop={dropLink} />}
        {held && moneyRoom ? (
          <>
            <div className="sched-money stacked" data-saved-money style={{ height: moneyRoom }}>
              {dropLink && moneyRoom < 40 && <span className="inline-links">{dropLink}</span>}
            </div>
            {/* Zip 194: room for a Pay button (44 px): "Remove guest" goes under it, as on the loaded page. */}
            {dropLink && moneyRoom >= 40 && <div className="sched-links inline-links">{dropLink}</div>}
          </>
        ) : null}
        {isIn && !payShows && dropLink && !(held && moneyRoom) && (
          <div className="sched-money stacked">
            <span className="inline-links">{dropLink}</span>
          </div>
        )}
        {joinBtn && <div className="sched-money">{joinBtn}</div>}
        {noteEl}
      </div>

      {celebrating && motion && !gameDay && <Burst />}
      {/* Zip 166: the old centered dialog stays only where there is no exit button to anchor a popup to (a card without Drop out) and for the time-changed notice's Can't make it, whose card may be off screen. */}
      {(!canDrop || fromNotice) && (
        <ConfirmDialog
          open={askOut && inSession}
          title={`Out for ${suggestDay(s.startsAt, tz, nowMs).word}?`}
          {...(myGuest ? { cancelLabel: 'Stay in' } : {})}
          body={
            <>
              {dropChanged && (
                <strong className="drop-changed" data-drop-changed>
                  This just changed.{' '}
                </strong>
              )}
              {dropText}
            </>
          }
          confirmLabel={fromNotice ? "Can’t make it" : myGuests.length > 1 ? `Drop out all ${myGuests.length + 1}` : myGuest ? 'Drop out both' : 'Drop out'}
          danger
          busy={busy}
          onConfirm={dropYes}
          onCancel={dropClose}
        />
      )}
      {askedGuest && (
        <ConfirmDialog
          open
          title={`Remove ${askedGuest.name}?`}
          cancelLabel={`Keep ${askedGuest.name}`}
          body={removeGuestText(
            askedGuest.name,
            askedGuest.shareCents,
            mine?.paymentStatus === 'paid',
            formatPrice,
            mine?.lateDrop?.removeOwes ? { cutoff } : null,
          )}
          confirmLabel={`Remove ${askedGuest.name}`}
          danger
          busy={busy}
          onConfirm={() => {
            setAskGuest(null);
            void run(
              'remove-guest',
              (d) =>
              d?.lateOwesCents > 0
                ? `${askedGuest.name} is off. ${formatPrice(d.lateOwesCents)} still owed unless someone takes the spot.`
                : d?.creditBackCents > 0
                  ? `${askedGuest.name} is off. ${formatPrice(d.creditBackCents)} back as credit.`
                  : `${askedGuest.name} is off your tab.`,
              undefined,
              { guest: askedGuest.name },
            );
          }}
          onCancel={() => setAskGuest(null)}
        />
      )}
      {guestLinks && myGuests.length > 1 && (
        <Sheet open={pickGuest} title="Remove which guest?" onClose={() => setPickGuest(false)}>
          <ul className="list" data-guest-pick>
            {myGuests.map((x) => (
              <li key={x.name} className="spread guest-pick-row">
                <strong>{x.name}</strong>
                <button
                  type="button"
                  className="btn small danger"
                  aria-label={`Remove ${x.name}`}
                  onClick={() => {
                    setPickGuest(false);
                    setAskGuest(x.name);
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </article>
  );
}

/** Zip 12: which parts of a fresh card differ from how the saved copy drew it (data attributes; src/player-cards.css fades those in). */
function swapMarks(prev: PlayerSessionView | null | undefined, s: PlayerSessionView, names: string[]): Record<string, string> {
  if (prev === undefined) return {};
  if (prev === null) return { 'data-sw': '', 'data-sw-card': '' };
  const out: Record<string, string> = { 'data-sw': '' };
  if (prev.confirmed.map((p) => p.name).join('\u0001') !== names.join('\u0001') || prev.countText !== s.countText) out['data-sw-balls'] = '';
  if ((prev.mine?.status ?? null) !== (s.mine?.status ?? null) || prev.bookingStatus !== s.bookingStatus || prev.courtState !== s.courtState || prev.canceled !== s.canceled) out['data-sw-status'] = '';
  return out;
}

const noop = () => {};
const noopAsync = async () => {};

/** Zip 74 and 70: the alerts that sit with the tournament card (words only; the saved copy draws them too). */
function tournamentNotice(t: PlayerTournamentView): ReactNode {
  type Al = { key: string; title: string; sub: string };
  const td = t.day as { shortAlert?: Al; finalAlert?: Al } | undefined;
  if (!(t.formatAlert || t.timeNote || t.downgrade || td?.finalAlert || td?.shortAlert)) return undefined;
  return (
    <>
      {/* Zip 74 (pictures pair-3 and pair-5): game night first: the Final alert for the 4 players in it (blue, a trophy), then shorter games
          (amber, filled). Each dismissed per phone; a new shortening (to 7) is a new alert. */}
      {td?.finalAlert && <FormatAlertCard a={td.finalAlert} label="You’re in the Final" data="data-final-alert" icon="trophy" />}
      {td?.shortAlert && <FormatAlertCard a={td.shortAlert} label="Shorter games" data="data-short-alert" tone="amber" icon="clock" filled />}
      {/* Zip 114: the tournament became a regular game: one notice for everyone still in it, dismissed per phone. */}
      {t.downgrade && <FormatAlertCard a={t.downgrade} label="Regular game" data="data-downgrade-note" />}
      {/* Zip 70 (picture 6): the organizer moved the start or the end, dismissed per player. */}
      {t.timeNote && <FormatAlertCard a={t.timeNote} label="Time changed" data="data-time-note" />}
      {t.formatAlert && <FormatAlertCard a={t.formatAlert} label="Tournament moved" />}
    </>
  );
}

/** The saved copy's header and winners ticker: the same as the live ones (name, medals, "not you?", trophy), every button held. */
export function SavedTop({ saved, skinLogo }: { saved: SavedScreen; skinLogo?: ReactNode }) {
  const v = saved.view;
  const me = v.me!.name;
  const chip = saved.layout && typeof window !== 'undefined' && saved.layout.width === window.innerWidth ? saved.layout.chip : undefined;
  return (
    <>
      <TopBar
        skinLogo={skinLogo}
        eyebrow=""
        title={me}
        onTitle={v.goToAdmin === true ? { onClick: noop, label: `${me}. Go to Admin` } : undefined}
        titleBadge={saved.medals ? <Medals n={saved.medals} size="top" /> : undefined}
        playerHead
        titleExtra={
          <button type="button" className="not-you" aria-label="Not you?" aria-disabled="true">
            not you?
          </button>
        }
        tools={
          <>
            {hasChampions(v.tourAwards?.medals) && <CupButton path="/api/tournament/champions" held />}
            <ModeButton preview={false} />
          </>
        }
        chip={chip ? <span aria-hidden="true" data-saved-chip style={{ display: 'inline-block', width: chip }} /> : undefined}
      />
      {v.tourAwards?.ticker && (
        <Suspense fallback={null}>
          <TourAwards t={v.tourAwards.ticker} />
        </Suspense>
      )}
    </>
  );
}

/**
 * Zip 12, "Show last screen at once" (src/lastScreen.ts): the saved copy, drawn with the same cards as the live screen while the
 * fresh answer is on its way. Its buttons are drawn but nothing can be tapped (`inert`); money lines and buttons are not drawn, their room
 * is held. The small gray "as of 2:14 PM" sits where the All games button sits on the live screen, so it takes no room of its own. When the
 * copy kept the sizes of the screen it came from (the same page width), each card and everything above the list keeps its place.
 */
export function SavedScreenView({ saved }: { saved: SavedScreen }) {
  const v = courtDisplay(saved.view);
  // The same <html> markers the live screen sets (Card cleanup, Tonight glow, Color cleanup, Simpler cards), so the cards look the same.
  useZip7Root(saved.view);
  setSiteDismissals(v.me?.id ?? '', v.dismissed);
  const tz = v.group.timezone;
  const nowMs = Date.parse(v.now);
  const mineOnly = storageGet(FILTER_KEY) === 'mine';
  const filtered = mineOnly ? v.sessions.filter(isMineGame) : v.sessions;
  const later = (s: PlayerSessionView) => weekTier(s.startsAt, nowMs, tz) === 'later';
  const shown = v.homeCollapse ? filtered.filter((s) => !later(s)) : filtered.slice(0, SHOW_FIRST);
  const layout = saved.layout && typeof window !== 'undefined' && saved.layout.width === window.innerWidth && Array.isArray(saved.layout.items) ? saved.layout : null;
  const t = v.tournament;
  const folded = t?.day?.today === true;
  const tourRow = !__E2E_BIG_TOUR__ && t && !(mineOnly && !t.me) ? listTourOf(t, nowMs, tz) : null;
  const rows = withTourRow(shown.map((s) => ({ s, leaving: false })), tourRow, shown.length < filtered.length);
  const asOf = asOfText(saved.savedAt, tz);
  const byId = new Map(filtered.map((s) => [s.id, s]));
  const row = (s: PlayerSessionView, tier: WeekTier, top: boolean, h?: number, c?: number, m?: number) => (
    <ScheduleRow key={s.id} s={s} g={v} tier={tier} held top={top} minHeight={h} contentTop={c} moneyRoom={m} onChanged={noopAsync} setOverlay={noop} joinToast={noop} />
  );
  const tag = (
    <span className="saved-asof" data-saved-asof>
      {asOf}
    </span>
  );
  const tour = (tier: WeekTier, h?: number) =>
    tourRow && (
      <div key="tour-row" style={h ? { minHeight: h, display: 'grid' } : { display: 'contents' }}>
        <TourListRow day={t!.finalDate!} name={t!.name} time={startLabel(t!.start)} length={lengthWords(t!.minutes)} action={tourRow.action} label={tourRow.label} tier={tier} />
      </div>
    );
  let body: ReactNode;
  if (layout) {
    // The live list as it was, piece for piece: a game the copy may not show (ended since) keeps its room as a soft shimmer.
    // As a fresh page load draws it, though: Home collapse folds the later games again, and otherwise only the first 6 cards show.
    let cardsSeen = 0;
    let inLater = false;
    const items = layout.items.filter((it) => {
      if (it.kind === 'line') inLater = it.tier === 'later';
      if (v.homeCollapse && inLater) return false;
      if (it.kind === 'card' && !v.homeCollapse && ++cardsSeen > SHOW_FIRST) return false;
      return !(it.kind === 'line' && !v.homeCollapse && cardsSeen >= SHOW_FIRST);
    });
    let tagged = false;
    let topGiven = false;
    let tier: WeekTier = 'this';
    // Zip 107: the same thin week lines inside LATER as the live list.
    let prevAt: string | null = null;
    body = items.map((it, i) => {
      if (it.kind === 'line') {
        prevAt = null;
        tier = it.tier as WeekTier;
        const first = !tagged;
        tagged = true;
        return (
          <div key={`line-${i}`} className={`week-break tier-${it.tier}`}>
            <h3>{TIER_LABEL[it.tier as WeekTier]}</h3>
            {first && tag}
          </div>
        );
      }
      const at = it.kind === 'tour' ? tourRow?.at : byId.get(it.id)?.startsAt;
      if (!at) return <div key={`gap-${i}`} className="saved-hold skel" data-saved-gap aria-hidden="true" style={{ height: it.h }} />;
      const line = laterWeekLine(prevAt, at, nowMs, tz);
      prevAt = at;
      const top = it.kind === 'card' && !topGiven;
      if (top) topGiven = true;
      return (
        <Fragment key={it.kind === 'card' ? it.id : 'tour'}>
          {line && <WeekLine />}
          {it.kind === 'card' ? row(byId.get(it.id)!, tier, top, it.h, it.c, it.m) : tour(tier, it.h)}
        </Fragment>
      );
    });
  } else {
    const atOf = (it: (typeof rows)[number]) => (it.tour ? it.tour.at : it.s.startsAt);
    body = rows.map((it, i) => {
      const at = atOf(it);
      const tier = weekTier(at, nowMs, tz);
      const prevAt = i > 0 ? atOf(rows[i - 1]) : null;
      const header = !prevAt || weekTier(prevAt, nowMs, tz) !== tier ? TIER_LABEL[tier] : null;
      return (
        <Fragment key={it.tour ? 'tour' : it.s.id}>
          {prevAt && laterWeekLine(prevAt, at, nowMs, tz) && <WeekLine />}
          {header && (
            <div className={`week-break tier-${tier}`}>
              <h3>{header}</h3>
              {i === 0 && tag}
            </div>
          )}
          {it.tour ? tour(tier) : row(it.s, tier, it.gi === 0)}
        </Fragment>
      );
    });
  }

  const piece = (kind: AboveKind): ReactNode => {
    if (kind === 'quick' && v.quickTourney)
      return (
        <TournamentSlot
          key="quick"
          t={v.quickTourney}
          onChanged={noopAsync}
          notice={tournamentNotice(v.quickTourney)}
          pay={{ group: v.group, meName: v.me?.name ?? null, meId: v.me?.id ?? null }}
        />
      );
    if (kind === 'tour' && t)
      return (
        <TournamentSlot
          t={t}
          onChanged={noopAsync}
          notice={tournamentNotice(t)}
          countdownRoom={layout?.countdown}
          pay={{ group: v.group, meName: v.me?.name ?? null, meId: v.me?.id ?? null, roster: v.players, usableCents: 0 }}
        />
      );
    if (kind === 'time' && v.previewCalm !== true) return <TimeBars view={v} onChanged={noopAsync} onShowAll={noop} />;
    if (kind === 'future' && folded)
      return (
        <button type="button" className="btn ghost block" data-future-toggle aria-expanded={false}>
          Show future games
        </button>
      );
    return null;
  };
  // Above the list. With sizes: every piece at the same place and height (the box ends where the last one did; the page's own space follows,
  // as on the live screen). Without: in order.
  const above = layout?.above;
  const boxHeight = above ? Math.max(0, ...above.map((a) => a.top + a.h)) : 0;
  // Zip 192: how many cards the box stands for (1, or 2 and up), so the first heading sits where it will on the live page.
  const boxed = above ? above.filter((a) => a.kind !== 'future').length : 0;
  const cards = boxed > 1 || (boxed === 1 && layout?.many) ? 2 : boxed;
  return (
    <MedalsContext.Provider value={v.tourAwards?.medals ?? NO_MEDALS}>
      <p className="sr-only" role="status">
        Your last screen, {asOf}. Updating.
      </p>
      {above ? (
        boxHeight > 0 && (
          <div data-saved-lead data-cards={cards || undefined} inert style={{ position: 'relative', height: boxHeight }}>
            {above.map((a, i) => (
              <div key={i} data-saved-above={a.kind} style={{ position: 'absolute', left: 0, right: 0, top: a.top, ...(a.kind === 'hold' ? { height: a.h } : { minHeight: a.h }) }}>
                {a.kind === 'hold' ? <div className="saved-hold skel" aria-hidden="true" style={{ height: a.h }} /> : piece(a.kind)}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="stack-lg" data-saved-above inert style={{ display: 'contents' }}>
          {piece('quick')}
          {piece('tour')}
          {piece('time')}
          {piece('future')}
        </div>
      )}
      {/* No wrapper here: the page's spacing rules look at its direct children, so each piece is held by itself. */}
      {!folded && (
        <>
          {mineOnly && filtered.length === 0 && v.sessions.length > 0 && (
            <div className="card empty-mine" inert>
              <p>You’re not in any games yet</p>
              <button type="button" className="link-btn quiet-link">
                See all games
              </button>
            </div>
          )}
          <div className={`schedule saved-copy${v.playerFix1 ? ' pf1' : ''}`} data-saved-copy inert aria-busy="true">
            {rows.length === 0 && <div className="week-break tier-next filter-only">{tag}</div>}
            {body}
          </div>
          {(v.homeCollapse ? filtered.some(later) : filtered.length > SHOW_FIRST) && (
            <button type="button" className="btn ghost block" inert data-later-toggle={v.homeCollapse ? '' : undefined} aria-expanded={false}>
              {v.homeCollapse ? 'More games' : `More games (${filtered.length - SHOW_FIRST})`}
            </button>
          )}
          <div className="page-end" aria-hidden="true" />
        </>
      )}
    </MedalsContext.Provider>
  );
}
