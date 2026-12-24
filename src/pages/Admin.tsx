import { calmStageGame } from '../../shared/previewCalm';
import { ActingOthersCard } from './admin/ActingOthers';
import { InstantContext, useInstant, useInstantRoot, useInstantTracker } from '../InstantTaps';
import { type ActOptions, opTap, useAction } from './admin/action';
import { type CSSProperties, Fragment, type FormEvent, lazy, type ReactElement, type ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AdminDashboard, AdminSessionView } from '../../shared/api';
import { SuggestionCards } from './admin/SuggestionCards';
import { courtCards } from './admin/doNow';
import { CourtReserveCards } from './admin/CourtReserveCards';
import { PrizesOverCard, SpotTextSheet, TourDoneCard } from './admin/AlertsCleanupCards';
import { formatPrice } from '../../shared/money';
import { formatDateTime, formatShortDate, formatTimeRange, fromLocalInputValue, isEveningGame, localParts, weekLabel, weekStart, zonedTimeToUtc } from '../../shared/time';
import { dayParts, planRange } from '../../shared/tournament';
import { TourWeekRow } from '../TourWeekRow';
import { nightOnAt } from './admin/nightCardData';
import { api, ApiError, demoOn, navigate, storageGet, storageSet, useDemoVersion, useLoad, useNow, usePretend, useRefreshOnReturn } from '../lib';
import { markFirstTab, onTabBack, pushTab } from '../backStack';
import { fadeChanges, LAST_ADMIN_HOLD_MS, markMoney, readLastAdmin, saveLastAdmin, signedInLastAdmin, signedOutLastAdmin } from '../lastAdmin';
import { asOfText } from '../lastScreen';
import { afterHolds } from '../undoHold';
import '../admin-held.css';
import { useLiveUpdates } from '../live';
import { DemoBar, PretendPicker } from './admin/Pretend';
import { ModeButton, TopBar } from '../Shell';
import { CourtReserveLink, DollarIcon, Empty, ErrorState, GearIcon, HistoryIcon, HomeIcon, Notice, PeopleIcon, Sheet, useToast } from '../ui';
import { useZip7Root } from '../zip7';
import { setSiteName } from '../siteName';
import { AcIcon, AcTitle, AlertCard } from '../AlertCard';
import { useAdminMotion, useDetailsEase, useMotion, useSwitchStretch } from '../motion';
import { PlayerHome } from './PlayerHome';
import { AdminLoadingScreen } from './AdminLoading';
import { markOrganizerPhone } from '../organizerPhone';
import { COURTRESERVE_BOOKING_URL, minutesToHHMM } from '../../shared/settings';
import { checkBookingTimes, isPickerLength } from '../../shared/bookingHours';
import { PICKER_MINUTES } from '../../shared/gameLength';
import { GameTimeCard, startForDate } from './admin/TimePicker';
import { CourtsChoice } from './admin/CourtsChoice';
import { olderTaps } from './admin/olderGames';
import { type SheetKind, SessionCard, SessionSheets } from './admin/Sessions';
import { QuickHomeCards } from './admin/QuickTourney';
import { buildTodo, homeBadgeCount, lateDrops, type TodoItem } from './admin/todo';
import { isLongName, namesInOrder } from '../../shared/nameOrder';
import { dismissAlert, setClosedAlerts, useAlertDismissals } from './admin/alertDismiss';
import { isAlertDismissed } from './admin/alertDismissCore';
import { FinalizeCard, PayCheckCard, PaymentClaimCard, RefundRequestCard, VenmoCardCard } from './admin/HomeCards';
import { VenueAlertCards } from './admin/VenueAlert';
import { VenueConflictCards } from './admin/VenueHours';
import { TournamentHomeCard } from './admin/Tournament';
import { ticketCount, ticketWords } from '../../shared/tournamentCard';
import { preloadTournamentHome } from '../TournamentSlot';

/** Zip 55, PREVIEW BUILDS ONLY: the Tournament test row on a calm preview's Home. Null in every live build (vite.config.ts `__PREVIEW_BUILD__`). */
const TournamentTestRow = __PREVIEW_BUILD__ ? lazy(() => import('./admin/TournamentTest')) : null;
import { DoNowCard, useServerNow } from './admin/DoNowCard';
import { LevelCheckCard } from './admin/LevelCheck';
import { OwedVenmoCards } from './admin/VenmoRequest';
import { ExtensionOwedCard } from './admin/ExtendedTime';
import { RequestButton, SecondChanceHome, UnpaidTextSheet } from './admin/SecondChance';
import { MarkPaidRows, type MpRow, sharedDate } from './admin/MarkPaidRows';
// Zip 144: Players, Money, History and Settings load their code when opened (src/pages/admin/tabFiles.ts).
import { EditGameForm } from './admin/onTap';
import { type LazyTab, loadTab, preloadTabsWhenIdle, tabCode } from './admin/tabFiles';
import { siteAnswers } from '../adminRecover';
import { noSheetOpen, reloadForNewFiles } from '../staleFile';
// Their style files, at the place the tabs' imports reached them before (Players, then Settings, then Money; History after Home's games).
import '../players-redo.css';
import './admin/tournament-detail.css';
import './admin/tournament-history.css';
import '../adjust-credit.css';
import '../venue-alert.css';
import '../totals-refresh.css';
import { HomeGame, useOpenGames } from './admin/HomeV2';
import { HISTORY_SEEN_KEY } from './admin/historySeen';
import './admin/skills-history.css';
import { cleanSeen, HISTORY_SEEN_PARAM, historyBadgeSpoken, historyBadgeText } from '../../shared/historyBadge';
import { ClearChoices, FindSubLink } from './admin/LateFees';
import { boxMinutes, ShortGameHeadsUp } from './admin/ShortGame';
import { CourtRow } from '../GameDay';

type Tab = 'home' | 'players' | 'money' | 'history' | 'settings';

export interface AdminCtx {
  d: AdminDashboard;
  reload: () => Promise<void>;
  open: (kind: SheetKind, sessionId: string) => void;
}

export function AdminApp() {
  const pretend = usePretend();
  const demo = useDemoVersion();
  // Instant taps (INSTANT_TAPS): a poll that set off before a save never draws over it, and taps still saving are drawn in. Off: as before.
  const tracker = useInstantTracker();
  // Zip 108: the call carries this phone's History last-seen time, so the History badge's count rides it (no request of its own).
  const load = useLoad(() => api<AdminDashboard>('GET', dashboardPath()), [pretend, demo], tracker);
  const instant = useInstantRoot(load.data?.instantTaps === true, load.data, load.reload, tracker, load.data?.tapGuardFix === true);
  useRefreshOnReturn(load.refresh);
  // Zip 12 step C, "Instant admin" (src/lastAdmin.ts): this phone's copy of its last dashboard, drawn at once with every action held and money
  // dimmed until the first fresh answer. Read once per page open; never in Pretend or the demo.
  const [saved] = useState(() => (!pretend && !demoOn() ? readLastAdmin() : null));
  const [savedShown, setSavedShown] = useState(false);
  // A copy waits at most LAST_ADMIN_HOLD_MS for the fresh answer (a stalled link, a session revoked elsewhere); then the usual loading shows.
  const [holdOver, setHoldOver] = useState(false);
  useEffect(() => {
    if (!saved) return undefined;
    const t = setTimeout(() => setHoldOver(true), LAST_ADMIN_HOLD_MS);
    return () => clearTimeout(t);
  }, [saved]);
  const holding = !load.data && !load.error && !!saved && !holdOver;
  useEffect(() => {
    if (holding) setSavedShown(true);
  }, [holding]);
  useEffect(() => {
    if (load.data) saveLastAdmin(load.data, { pretend: !!pretend, demo: demoOn() });
    // Zip 48: this phone opens the organizer screens, so its player screens fetch the organizer file quietly ahead (src/adminChunk.ts).
    if (load.data) markOrganizerPhone(true);
  }, [load.data, pretend]);
  useEffect(() => {
    if (load.error?.status === 401) signedOutLastAdmin();
  }, [load.error]);
  // Zip 62: a tournament on the organizer's Home means View as will draw a player's ticket card: its file starts now, so the card is drawn
  // with the rest of that player's Home (src/TournamentSlot.tsx). Switched off, or no tournament: nothing is fetched.
  const hasTournament = !!load.data?.tournament || !!load.data?.quick?.length;
  useEffect(() => {
    if (hasTournament) preloadTournamentHome();
  }, [hasTournament]);
  const shownView = instant.view ?? load.data ?? null;
  if (holding || (savedShown && shownView)) {
    // One wrapper for the whole page life once the copy was shown, so the fresh answer updates the same screen in place (nothing remounts).
    return (
      <HeldAdmin held={holding} savedAt={saved!.savedAt} tz={(shownView ?? saved!.view).group.timezone}>
        <InstantContext.Provider value={instant.store}>
          <Dashboard d={shownView ?? saved!.view} reload={load.reload} quiet={load.quiet} live={!pretend && !holding} />
        </InstantContext.Provider>
      </HeldAdmin>
    );
  }
  if (load.loading && !load.data && !load.error) {
    return <AdminLoadingScreen />;
  }
  if (load.error?.status === 401)
    return (
      <Login
        onDone={async () => {
          signedInLastAdmin();
          await load.reload();
        }}
      />
    );
  if (load.error && !load.data) {
    return (
      <>
        <TopBar eyebrow="Organizer" title="Dashboard" />
        <main className="page">
          <ErrorState error={load.error} onRetry={load.reload} />
        </main>
      </>
    );
  }
  return (
    <InstantContext.Provider value={instant.store}>
      <Dashboard d={instant.view!} reload={load.reload} quiet={load.quiet} live={!pretend} />
    </InstantContext.Provider>
  );
}

/**
 * Zip 12 step C, the organizer's saved copy while it is held: an inert wrapper (nothing can be tapped, typed or focused), money dimmed (each
 * element showing a $ amount is marked once drawn), and a small "as of 2:14 PM" under the header. When the fresh answer lands the wrapper stays
 * (so the same screen updates in place) but lets go: money brightens softly, and only the parts whose words changed fade in.
 */
function HeldAdmin({ held, savedAt, tz, children }: { held: boolean; savedAt: number; tz: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The pill floats just above the tab bar (it covers no card words there), out of the page's flow.
  const [bottom, setBottom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!held || !root) return;
    markMoney(root);
    const bar = root.querySelector('.tabbar');
    setBottom(bar ? Math.round(window.innerHeight - bar.getBoundingClientRect().top) + 8 : 96);
  }, [held]);
  // Watching starts while the copy is held (the fresh answer is drawn in the same step that lets go), and stops 1.5 s after it lands.
  const stopWatching = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (held && root && !stopWatching.current) stopWatching.current = fadeChanges(root, 60_000);
    if (!held && stopWatching.current) {
      const stop = stopWatching.current;
      const t = setTimeout(() => {
        stop();
        stopWatching.current = null;
      }, 1500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [held]);
  useEffect(
    () => () => {
      stopWatching.current?.();
      stopWatching.current = null;
    },
    [],
  );
  return (
    <div ref={ref} className="admin-held" data-held-admin={held ? '' : undefined} inert={held} aria-busy={held || undefined}>
      {held && (
        <>
          <p className="sr-only" role="status">
            Your last organizer screen, {asOfText(savedAt, tz)}. Updating.
          </p>
          <span className="admin-asof" data-admin-asof aria-hidden="true" style={bottom !== null ? { bottom } : undefined}>
            {asOfText(savedAt, tz)}
          </span>
        </>
      )}
      {children}
    </div>
  );
}

function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/api/admin/login', { pin });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed.');
      setPin('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <TopBar eyebrow="Organizer" title="Sign in" />
      <main className="page">
        <form className="card stack" onSubmit={submit}>
          <label className="field">
            Organizer PIN
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              maxLength={12}
              autoFocus
              required
            />
          </label>
          {error && <Notice tone="danger">{error}</Notice>}
          <button className="btn" type="submit" disabled={busy || pin.length < 6}>
            {busy ? 'Checking…' : 'Sign in'}
          </button>
        </form>
      </main>
    </>
  );
}

/**
 * Zip 108: GET /api/admin/dashboard, with `?seen=` (when History was last left on this phone) once the phone has one. Zip 184: `older=N`
 * once "Older" was tapped on a list of past games.
 */
function dashboardPath(): string {
  const seen = cleanSeen(storageGet(HISTORY_SEEN_KEY));
  const ask = [seen ? `${HISTORY_SEEN_PARAM}=${encodeURIComponent(seen)}` : '', olderTaps() ? `older=${olderTaps()}` : ''].filter(Boolean).join('&');
  return ask ? `/api/admin/dashboard?${ask}` : '/api/admin/dashboard';
}

/**
 * Zip 108 (🎾108.badges): the green number on the History tab, the Activity entries by anyone but the organizer since this phone last left
 * History (the NEW group's own "last seen"). Only with the History that keeps that time (ADMIN_V2 or MONEY_REWORK, both on live). Opening
 * History hides it at once; it stays hidden until a dashboard arrives that was counted from the time History saved on the way out (or from the
 * same time, when the visit saved nothing). No last-seen time yet on this phone: it starts now, so nothing older is ever counted.
 */
function useHistoryBadge(d: AdminDashboard, tab: Tab): number {
  const on = d.adminV2 === true || d.moneyRework === true;
  useEffect(() => {
    if (on && !cleanSeen(storageGet(HISTORY_SEEN_KEY))) storageSet(HISTORY_SEEN_KEY, cleanSeen(d.now) ?? new Date().toISOString());
  }, [on, d.now]);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (tab === 'history') setHeld(true);
  }, [tab]);
  const fresh = !!d.historySeen && cleanSeen(storageGet(HISTORY_SEEN_KEY)) === d.historySeen;
  useEffect(() => {
    if (held && tab !== 'history' && fresh) setHeld(false);
    // Only a new answer can lift the hold (leaving History alone must not: its saved time is written just after this screen draws).
  }, [d]);
  if (!on || tab === 'history' || held || !fresh) return 0;
  return d.historyNew ?? 0;
}

const TABS: { id: Tab; label: string; Icon: () => ReactElement }[] = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'players', label: 'Players', Icon: PeopleIcon },
  { id: 'money', label: 'Money', Icon: DollarIcon },
  { id: 'history', label: 'History', Icon: HistoryIcon },
  { id: 'settings', label: 'Settings', Icon: GearIcon },
];

/**
 * Zip 144: one of the tabs whose code loads when opened (src/pages/admin/tabFiles.ts). Its code is normally here already (fetched while the
 * phone was idle, or before the tab was switched to), so it draws at once, exactly as before. Only when the fetch failed does it show the
 * usual error with Try again, which fetches it again.
 */
function TabSlot({ id, ctx }: { id: LazyTab; ctx: AdminCtx }) {
  const [, setGot] = useState(0);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const Code = tabCode(id);
  useEffect(() => {
    // Not again after a failure (that would retry for ever behind the error): Try again clears `failed`, which fetches once more.
    if (Code || failed) return undefined;
    let live = true;
    loadTab(id).then(
      () => live && setGot((n) => n + 1),
      // Zip 181: gone after a deploy: the page reloads once by itself (src/staleFile.ts), never after leaving the tab or with a sheet open; else it says so.
      () =>
        void reloadForNewFiles(false, () => live && noSheetOpen()).then(
          (r) => live && r !== 'reloading' && setFailed(new ApiError(0, 'tab_load_failed', "This tab didn't load. Check your signal and try again.")),
        ),
    );
    return () => {
      live = false;
    };
  }, [Code, id, failed]);
  if (Code) return <Code ctx={ctx} />;
  // Try again: the site answers, so the file name is stale (a deploy since this page opened): reload the page once, as src/adminChunk.ts
  // does for the organizer file. No signal: just try the fetch again.
  if (failed) return <ErrorState error={failed} onRetry={() => void siteAnswers().then((up) => (up ? window.location.reload() : setFailed(null)))} />;
  return null;
}

function Dashboard({ d, reload, quiet, live }: { d: AdminDashboard; reload: () => Promise<void>; quiet: () => Promise<boolean>; live: boolean }) {
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<{ kind: SheetKind; sessionId: string } | null>(null);
  const [viewing, setViewing] = useState<{ id: string; name: string } | null>(null);
  const [pickViewAs, setPickViewAs] = useState(false);
  // Motion (the MOTION_ADMIN switch). Visual only; with it off none of this does anything. The player demo (View as)
  // looks after its own motion, so the organizer's steps back while it is showing.
  useAdminMotion(d.motion === true, !viewing);
  useZip7Root(d, !viewing);
  // The browser tab follows the group name from Settings (Zip 29).
  useEffect(() => setSiteName(d.group.name), [d.group.name]);
  const motion = useMotion();
  useSwitchStretch(motion);
  useDetailsEase(motion);
  const ctx: AdminCtx = { d, reload, open: (kind, sessionId) => setSheet({ kind, sessionId }) };
  // "Admin screens, round 2" (ADMIN_R2): Light/Dark button left of View as, "Admin" under ORGANIZER, no "Updated just now".
  const r2 = d.adminR2 === true;
  // Swap to Alex (SWAP_BUTTON, Zip 13). Off: the header and the View as page exactly as before.
  const swap = d.swapButton === true;
  // Your own player page, the way a player opens it (the group's link): who it shows is this phone's own pick, as always. Nothing signs in or out.
  const goToMyPage = () => {
    // A save still held for its Undo goes first, as the organizer (its toast does not follow you to the player page).
    afterHolds(() => {
      window.scrollTo(0, 0);
      navigate(new URL(d.group.privateLink).pathname);
    });
  };
  // Zip 155: alerts the organizer closed (and nothing new since) are not in the red number. Zip 182: closed on any of his devices.
  setClosedAlerts(d);
  const dismissedAlerts = useAlertDismissals();
  // Zip 160: the same moving clock as Home, so a Check card due at 5 minutes counts here at the same moment.
  const badgeNow = useServerNow(d.now);
  const todoCount = homeBadgeCount(d, dismissedAlerts, badgeNow);
  const historyCount = useHistoryBadge(d, tab);
  const historyText = historyBadgeText(historyCount);
  // The organizer screens keep themselves fresh like the player side: one tiny "did anything change?" check every
  // few seconds, the full load only when it did, and never while a sheet or pop-up is open or something is being typed.
  // Settings is left out (it holds fields being edited); coming back to the tab refreshes it the usual way.
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const onChecked = useCallback(() => setCheckedAt(Date.now()), []);
  useLiveUpdates({ enabled: live && !viewing && tab !== 'settings', version: d.version, reload: quiet, path: '/api/admin/version', onChecked });
  // Each tab keeps its own scroll spot. Tapping the tab you're on starts it
  // fresh instead: closed panels and sheets, back at the top. The data and
  // Settings (with anything typed there) are kept.
  const scrollOf = useRef<Partial<Record<Tab, number>>>({});
  const [fresh, setFresh] = useState(0);
  const restoreTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (restoreTo.current === null) return;
    window.scrollTo(0, restoreTo.current);
    restoreTo.current = null;
  }, [tab]);
  // Zip 77 (the 🎾75 audit): Back after a tab switch returns to the last tab (src/backStack.ts), with its scroll spot, instead of leaving the site.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    markFirstTab(tabRef.current);
    return onTabBack((back) => {
      const id = TABS.find((x) => x.id === back)?.id;
      if (!id || id === tabRef.current) return;
      const go = () => {
        if (wanted.current !== id || id === tabRef.current) return;
        scrollOf.current[tabRef.current] = window.scrollY;
        restoreTo.current = scrollOf.current[id] ?? 0;
        setTab(id);
      };
      wanted.current = id;
      if (id === 'home' || tabCode(id)) go();
      else loadTab(id).then(go, go);
    });
  }, []);
  // Zip 144: a tab whose code is not here yet stays behind the current one until it lands (the last tab tapped wins).
  const wanted = useRef<Tab>(tab);
  useEffect(() => {
    preloadTabsWhenIdle(EditGameForm.load);
  }, []);
  function pickTab(id: Tab) {
    wanted.current = id;
    if (id === 'home' || id === tab || tabCode(id)) return showTab(id);
    // Only the last tap acts, and only if that tab is not already showing (two taps while loading switch once: one Back step, not two).
    // A failed fetch still switches: the tab shows Try again.
    const go = () => {
      if (wanted.current === id && tabRef.current !== id) showTab(id);
    };
    loadTab(id).then(go, go);
  }
  /** Read from tabRef, not this render's `tab`, so a switch that waited for its file saves the scroll spot of the tab really showing. */
  function showTab(id: Tab) {
    const tab = tabRef.current;
    if (id === tab) {
      setSheet(null);
      if (id !== 'settings') setFresh((n) => n + 1);
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
      return;
    }
    scrollOf.current[tab] = window.scrollY;
    restoreTo.current = scrollOf.current[id] ?? 0;
    setTab(id);
    pushTab(id);
  }

  if (viewing) {
    return (
      <>
        <PlayerHome
          topBar={<DemoBar tz={d.group.timezone} />}
          groupKey={null}
          viewAs={viewing}
          onViewAs={setViewing}
          onExit={() => {
            setViewing(null);
            window.scrollTo(0, 0);
            void reload();
          }}
        />
      </>
    );
  }

  return (
    <>
      <DemoBar tz={d.group.timezone} />
      <TopBar
        // Swap to Alex (SWAP_BUTTON, Zip 13): no ORGANIZER label; "Admin" and a small swap icon are one button to your own player page.
        eyebrow={swap ? '' : 'Organizer'}
        title={r2 || swap ? 'Admin' : d.group.name}
        onTitle={swap ? { onClick: goToMyPage, label: 'Admin. Switch to your player page' } : undefined}
        // Signed in with the read-only PIN (server/viewOnly.ts): a small label, and every save is refused by the server.
        titleExtra={d.viewOnly ? <span className="view-only-pill" data-view-only>View only</span> : undefined}
        action={
          r2 ? (
            // Round 2: View as… first, then the Light/Dark button, so the button sits right next to the calendar tile. Zip 117 (Alex): no cup
            // here any more (Zip 83 put it left of light/dark); players keep theirs, and so does View as (it is the player's own page).
            <span className="r2-hdr-actions">
              <button className="topbar-btn" onClick={() => setPickViewAs(true)}>
                {swap ? 'View as' : 'View as…'}
              </button>
              <ModeButton />
            </span>
          ) : (
            <button className="topbar-btn" onClick={() => setPickViewAs(true)}>
              {swap ? 'View as' : 'View as…'}
            </button>
          )
        }
      />
      {tab !== 'settings' && !r2 && <UpdatedLine at={checkedAt} />}
      <main className={`page has-tabs stack-lg${tab === 'settings' ? '' : ' admin-page'}`}>
        {tab === 'home' && <HomeTab key={fresh} ctx={ctx} onHistory={() => pickTab('history')} onMoney={() => pickTab('money')} />}
        {tab === 'players' && <TabSlot key={fresh} id="players" ctx={ctx} />}
        {tab === 'money' && <TabSlot key={fresh} id="money" ctx={ctx} />}
        {/* The new History keeps its NEW group when you tap the History tab again (that is not leaving the tab). */}
        {tab === 'history' && <TabSlot key={d.adminV2 === true ? 'v2' : fresh} id="history" ctx={ctx} />}
        {tab === 'settings' && <TabSlot id="settings" ctx={ctx} />}
      </main>
      <nav className="tabbar" aria-label="Organizer sections">
        <ul>
          {/* The highlight glides to the tapped tab (motion only; it sits over the cells, not in them). */}
          {motion && <li className="tab-glide" aria-hidden="true" style={{ '--i': TABS.findIndex((t) => t.id === tab) } as CSSProperties} />}
          {TABS.map(({ id, label, Icon }) => (
            <li key={id}>
              <button
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => pickTab(id)}
              >
                {/* Zip 108: the icon's own box, so a badge sits on the icon's top right (partly above the bar) at every text size. The number
                    is drawn there; screen readers hear it after the tab's name ("Home, 5 need attention", "History, 3 new in History"). */}
                <span className="tab-ico">
                  <Icon />
                  {id === 'home' && todoCount > 0 && (
                    <span className="badge" data-tab-badge="home" aria-hidden="true">
                      {todoCount}
                    </span>
                  )}
                  {id === 'history' && historyText && (
                    <span className="badge badge-new" data-tab-badge="history" aria-hidden="true">
                      {historyText}
                    </span>
                  )}
                </span>
                {label}
                {id === 'home' && todoCount > 0 && <span className="sr-only"> {todoCount} need attention</span>}
                {id === 'history' && historyText && <span className="sr-only"> {historyBadgeSpoken(historyCount)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <SessionSheets ctx={ctx} sheet={sheet} onClose={() => setSheet(null)} />
      <Sheet open={pickViewAs} title="View as…" onClose={() => setPickViewAs(false)}>
        <div className="stack">
          <p className="small muted">Demo: taps work, nothing is saved.</p>
          <div className="name-grid names-3">
            {namesInOrder(d.players.filter((p) => p.isActive && !p.adminHidden), d.organizerPlayerId ?? null)
              .map((p) => (
                <button
                  key={p.id}
                  className={`btn secondary${isLongName(p.name) ? ' name-long' : ''}`}
                  onClick={() => {
                    setPickViewAs(false);
                    const go = () => {
                      setViewing({ id: p.id, name: p.name });
                      window.scrollTo(0, 0);
                    };
                    // Undo on admin toasts: every save still held for its Undo is sent (as the organizer) and answered first, then View
                    // as opens. Nothing held: at once, as before.
                    afterHolds(go);
                  }}
                >
                  {p.name}
                </button>
              ))}
          </div>
          <PretendPicker d={d} onPicked={() => setPickViewAs(false)} />
        </div>
      </Sheet>
    </>
  );
}

/** "Updated just now": a tiny quiet note near the top. Hidden by the page's CSS while a sheet is open. */
function UpdatedLine({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const mins = Math.floor((now - at) / 60_000);
  return (
    <p className="updated-line" data-updated>
      {mins < 1 ? 'Updated just now' : `Updated ${mins} min ago`}
    </p>
  );
}

/** The site's own cards, as the server words them. Downloading closes one the way its X does (every device, until its next situation). */
function HouseCards({ cards }: { cards: AdminDashboard['house'] }) {
  const closed = useAlertDismissals();
  return cards?.map((c) => {
    const x = () => void dismissAlert(c.key, c.sig);
    return (
      !isAlertDismissed(closed, c.key, c.sig) && (
        <AlertCard
          key={c.key}
          tone={c.tone}
          icon={c.tone === 'green' ? 'ok' : 'info'}
          title={c.title}
          sub={c.lines.length > 0 && c.lines.map((l) => <div key={l}>{l}</div>)}
          action={c.file && <a className="ac-btn" href={c.file} download onClick={x}>{c.button}</a>}
          onX={x}
          xLabel={c.title}
        />
      )
    );
  });
}

// ---------- Needs attention ----------

function HomeTab({ ctx, onHistory, onMoney }: { ctx: AdminCtx; onHistory?: () => void; onMoney?: () => void }) {
  const nowMs = useServerNow(ctx.d.now);
  // Zip 160: the moving clock, so a Check card shows 5 minutes after the tap without a new load.
  const items = buildTodo(ctx.d, nowMs);
  // Order: refund requests, then "Do this now", then games to finalize, then the text cards, then the rest.
  // Money that waits on the organizer's answer: cash-out requests and unconfirmed I paid on seats that left.
  // Zip 160: the Check cards ("Check Ryan's $14") join them, after the cash outs and older claims, newest first.
  const refunds: TodoItem[] = items.filter((i) => i.kind === 'refund_request' || i.kind === 'payment_claim' || i.kind === 'venmo_card' || i.kind === 'pay_check');
  // A game still asked "Did you guys play?" has only that card; its Finalize card comes after "Yes, we played".
  // The same moving clock as the Do this now card, so the two always agree (also past midnight with no reload).
  const asking = new Set(courtCards(ctx.d, nowMs, `${window.location.origin}/admin`).filter((c) => c.kind === 'played').map((c) => c.session.id));
  const first: TodoItem[] = items.filter((i) => i.kind === 'finalize' && !asking.has(i.session.id));
  // Zip 29: with "Venmo request" on, the "Who hasn't paid" card (Mark paid, Request or Text and Remind on every row) is the one money card; the second
  // card ("Mark paid tonight" / "Who owes you") is gone. With it off the second card is drawn exactly as before (the first one does not exist then).
  const oneMoneyCard = ctx.d.venmoRequest === true;
  const rest = items.filter((i) => i.kind !== 'finalize' && !refunds.includes(i) && !(oneMoneyCard && (i.kind === 'tonight' || i.kind === 'owed')));
  const key = (item: TodoItem) =>
    item.kind + ('session' in item ? item.session.id : 'request' in item ? item.request.id : 'claim' in item ? `${item.claim.sessionId}:${item.claim.playerId}` : 'check' in item ? item.check.key : 'card' in item ? item.card.id : '');
  // Preview only (shared/previewCalm.ts): just this zip's cards (Zip 35: Second Chance) and the games list; no money piles ("who hasn't paid",
  // Mark paid, Request, Remind), no Finalize cards. ?alerts=all shows every card.
  if (ctx.d.previewCalm === true) {
    return (
      <>
        {/* Zip 123 "Alerts cleanup" (only while on): every score is in, and prizes over the ticket money, at the very top. */}
        <TourDoneCard ctx={ctx} />
        <PrizesOverCard ctx={ctx} />
        <SpotTextSheet ctx={ctx} />
        {/* Zip 172, preview only: what a 2-court game dropping under 8 would send on Telegram (never sent). */}
        {ctx.d.court2WouldSend && ctx.d.court2WouldSend.length > 0 && (
          <div className="cr-would" data-court2-would>
            <p className="cr-would-title">Telegram (preview, not sent)</p>
            <ul>
              {ctx.d.court2WouldSend.map((x) => (
                <li key={`${x.at}${x.text}`}>{x.text}</li>
              ))}
            </ul>
          </div>
        )}
        {/* Zip 121 "CourtReserve sync" (only while on): the court cards, at the very top (this zip's cards). */}
        <CourtReserveCards ctx={ctx} />
        {/* Zip 95: after a tournament ends, who played above their level (this zip's card), at the very top. */}
        <LevelCheckCard ctx={ctx} />
        {/* Zip 81: a game or the tournament outside its date's venue hours (this zip's card). */}
        <VenueConflictCards ctx={ctx} />
        {/* Zip 55, preview builds only: the Tournament test page, one tap from the preview link. */}
        {TournamentTestRow && ctx.d.tournamentTest === true && (
          <Suspense fallback={null}>
            <TournamentTestRow ctx={ctx} home />
          </Suspense>
        )}
        {/* Zip 55 "Tournaments" (only while on): the open tournament, first on Home (it is that zip's card). */}
        <QuickHomeCards ctx={ctx} />
        <TournamentHomeCard ctx={ctx} />
        {/* Zip 160: the Check cards ("Check Ryan's $14") are this zip's cards, so the calm preview shows them too. */}
        {refunds.some((i) => i.kind === 'pay_check' || i.kind === 'venmo_card') && (
          <section className="stack" aria-label="Check payments">
            {refunds
              .filter((i) => i.kind === 'pay_check' || i.kind === 'venmo_card')
              .map((item) => (
                <TodoCard key={key(item)} ctx={ctx} item={item} onMoney={onMoney} />
              ))}
          </section>
        )}
        <HouseCards cards={ctx.d.house} />
        <VenueAlertCards ctx={ctx} />
        <ActingOthersCard ctx={ctx} onHistory={onHistory} />
        <SecondChanceHome ctx={ctx} />
        <UnpaidTextSheet ctx={ctx} />
        {/* Zip 133: "Did you guys play?" and Finalize for the 133 stage's games only (shared/previewCalm.ts calmStageGame). */}
        {ctx.d.sessions.some((x) => calmStageGame(x.id)) && <DoNowCard ctx={{ ...ctx, d: { ...ctx.d, sessions: ctx.d.sessions.filter((x) => calmStageGame(x.id)) } }} hideBook />}
        {first.some((i) => 'session' in i && calmStageGame(i.session.id)) && (
          <section className="stack" aria-label="After the game">
            {first
              .filter((i) => 'session' in i && calmStageGame(i.session.id))
              .map((item) => (
                <TodoCard key={key(item)} ctx={ctx} item={item} />
              ))}
          </section>
        )}
        <HouseCards cards={ctx.d.autoDone} />
        <SessionsSection ctx={ctx} />
      </>
    );
  }
  return (
    <>
      {/* Zip 123 "Alerts cleanup" (only while on): the tournament is done (every score in) and prizes over the ticket money, at the very top,
          and the sheet a "moved up from the waiting list" Telegram opens. */}
      <TourDoneCard ctx={ctx} />
      <PrizesOverCard ctx={ctx} />
      <SpotTextSheet ctx={ctx} />
      {/* Zip 121 "CourtReserve sync" (only while on): Time does not match, No court booked, may run long and the other court cards, at the very top. */}
      <CourtReserveCards ctx={ctx} />
      {/* Zip 95 (🎾95.level check): after a tournament ends, who played above their level (Yes / No), at the very top (only while Tournaments is on). */}
      <LevelCheckCard ctx={ctx} />
      {/* Zip 81: a game or the finalized tournament outside its date's venue hours (only while Booking hours is on), at the very top. */}
      <VenueConflictCards ctx={ctx} />
      {/* Zip 55 "Tournaments" (only while on, and a tournament open): the level list and picking the date, two taps from Home. */}
      <QuickHomeCards ctx={ctx} />
      <TournamentHomeCard ctx={ctx} />
      {/* Zip 43, Venue charge alert (only while on): "Northville Pickleball should have charged you $192", at the very top of Home. */}
      <VenueAlertCards ctx={ctx} />
      {/* Zip 185 (server/house.ts): "Something looks off" and "Monthly backup". */}
      <HouseCards cards={ctx.d.house} />
      {/* Zip 30, Acting for others (only while on): taps made for someone else, at the very top of Home. */}
      <ActingOthersCard ctx={ctx} onHistory={onHistory} />
      {/* Zip 15, Second Chance (only while on): same-day game cards at the top of Home, and Telegram 1's "text who hasn't paid" sheet. */}
      <SecondChanceHome ctx={ctx} />
      <UnpaidTextSheet ctx={ctx} />
      {refunds.length > 0 && (
        <section className="stack" aria-label="Cash out requests">
          {refunds.map((item) => (
            <TodoCard key={key(item)} ctx={ctx} item={item} onMoney={onMoney} />
          ))}
        </section>
      )}
      <DoNowCard ctx={ctx} hideBook={ctx.d.adminV2 === true || ctx.d.adminR2 === true} />
      <OwedVenmoCards ctx={ctx} />
      {/* Zip 31 "Extended time" (only while on): shares of extra court time still owed, with the same buttons as the card above. */}
      <ExtensionOwedCard ctx={ctx} />
      {first.length > 0 && (
        <section className="stack" aria-label="After the game">
          {first.map((item) => (
            <TodoCard key={key(item)} ctx={ctx} item={item} />
          ))}
        </section>
      )}
      {/* Zip 188: a game that finalized itself and gave credit back, where its Finalize card was. */}
      <HouseCards cards={ctx.d.autoDone} />
      <SuggestionCards ctx={ctx} />
      {rest.length > 0 && (
        <section className="stack" aria-labelledby="todo-title">
          <h2 id="todo-title" className="section-title">
            Needs attention
          </h2>
          {rest.map((item) => (
            <TodoCard key={key(item)} ctx={ctx} item={item} />
          ))}
        </section>
      )}

      <SessionsSection ctx={ctx} />
      <HiddenSessions ctx={ctx} />
    </>
  );
}


function when(s: AdminSessionView, tz: string) {
  return `${formatShortDate(s.startsAt, tz)} · ${formatTimeRange(s.startsAt, s.endsAt, tz)}`;
}

function TodoCard({ ctx, item, onMoney }: { ctx: AdminCtx; item: TodoItem; onMoney?: () => void }) {
  const tz = ctx.d.group.timezone;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Instant taps (INSTANT_TAPS): the shared helper (admin/action.ts). Off: exactly as before.
  const instantAct = useAction(ctx);
  const instantOn = useInstant() !== null;
  async function act(fn: () => Promise<unknown>, msg: string, opts?: ActOptions) {
    if (instantOn) return void (await instantAct.run(fn, msg, opts));
    setBusy(true);
    try {
      await fn();
      await ctx.reload();
      toast(msg);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // Zip 11, Alert cards: the list cards keep their rows and buttons inside the one card look (amber for money owed, gray for late drops).
  const cards = ctx.d.alertCards === true;
  if (item.kind === 'owed' || item.kind === 'tonight') {
    // Zip 103: "Mark paid today" when any of today's games starts before 5 PM (shared/time.ts isEveningGame), "tonight" when all are evening games.
    const label = item.kind === 'tonight' ? `Mark paid ${item.rows.every((r) => isEveningGame(r.session.startsAt, tz)) ? 'tonight' : 'today'}` : 'Who owes you';
    // Zip 15 round 2 (Alex, Nov 8; live for everyone, a pure cleanup): the compact rows (src/pages/admin/MarkPaidRows.tsx) in the alert
    // card look (on live). The same rows, the same Mark paid tap (Undo, instant taps); the shared date once in the header.
    if (cards) {
      const rows: MpRow[] = item.rows.map((r) => ({ key: `${r.session.id}-${r.playerId}`, playerId: r.playerId, name: r.name, cents: r.cents, session: r.session }));
      const date = sharedDate(rows, tz);
      return (
        <article className="ac ac-amber mp-card" aria-label={label} data-alert-card="amber" data-mp-card>
          <div className="mp-head">
            <AcIcon name="owe" />
            <AcTitle as="h3">{label}</AcTitle>
            {date && <span className="mp-date">{date}</span>}
          </div>
          <MarkPaidRows
            ctx={ctx}
            rows={rows}
            showDates={!date}
            disabled={busy}
            onMark={(m) => {
              const r = item.rows.find((x) => x.session.id === m.session.id && x.playerId === m.playerId)!;
              void act(() => api('POST', `/api/admin/sessions/${r.session.id}/payment`, { playerId: r.playerId, paid: true, seen: r.seen, cents: r.cents }), `${r.name} marked paid`, opTap({ kind: 'paid', sessionId: r.session.id, playerId: r.playerId }, 'Mark paid', ctx.d.adminUndo === true));
            }}
          />
        </article>
      );
    }
    return (
      <article className={cards ? 'ac ac-amber' : `card stack${item.kind === 'tonight' ? ' tonight' : ''}`} aria-label={label} {...(cards ? { 'data-alert-card': 'amber' } : {})}>
        {cards ? (
          <div className="ac-row">
            <AcIcon name="owe" />
            <AcTitle as="h3">{label}</AcTitle>
          </div>
        ) : (
          <h3>{label}</h3>
        )}
        <ul className={cards ? 'rows ac-body' : 'rows'}>
          {item.rows.map((r) => (
            <li key={`${r.session.id}-${r.playerId}`}>
              <span className="who">
                <strong>{r.name}</strong>
                <span className="small muted">
                  {formatShortDate(r.session.startsAt, tz)} · {formatPrice(r.cents)}
                </span>
              </span>
              <button
                className={cards ? 'ac-btn ac-out' : 'btn small secondary'}
                disabled={busy}
                aria-label={`Mark ${r.name} paid for ${formatShortDate(r.session.startsAt, tz)}`}
                onClick={() =>
                  act(() => api('POST', `/api/admin/sessions/${r.session.id}/payment`, { playerId: r.playerId, paid: true, seen: r.seen, cents: r.cents }), `${r.name} marked paid`, opTap({ kind: 'paid', sessionId: r.session.id, playerId: r.playerId }, 'Mark paid', ctx.d.adminUndo === true))
                }
              >
                Mark paid
              </button>
              {/* Zip 15, Second Chance (only while on): Request (Venmo) or Text, one person at a time. */}
              <RequestButton ctx={ctx} s={r.session} playerId={r.playerId} name={r.name} owesCents={r.cents} />
            </li>
          ))}
        </ul>
      </article>
    );
  }

  if (item.kind === 'refund_request') return <RefundRequestCard ctx={ctx} r={item.request} />;
  if (item.kind === 'payment_claim') return <PaymentClaimCard ctx={ctx} c={item.claim} />;
  if (item.kind === 'venmo_card') return <VenmoCardCard ctx={ctx} c={item.card} onMoney={onMoney} />;
  if (item.kind === 'pay_check') return <PayCheckCard ctx={ctx} c={item.check} />;
  if (item.kind === 'finalize') return <FinalizeCard ctx={ctx} s={item.session} />;

  const s = item.session;
  const title = 'Late drop';
  // Late fees (shared/lateFees.ts rule 8): "Find a sub" and Clear replace Done while the switch is on, or while any of
  // these late drops still owes (a debt made while it was on stays until it is cleared or paid).
  const feeMode = ctx.d.lateFees === true || lateDrops(s).some((r) => r.lateFee);
  return (
    <article className={cards ? 'ac ac-gray' : 'card stack'} aria-label={`${title}: ${formatShortDate(s.startsAt, tz)}`} {...(cards ? { 'data-alert-card': 'gray' } : {})}>
      {cards ? (
        <div className="ac-row">
          <AcIcon name="info" />
          <div className="ac-text">
            <AcTitle as="h3">{title}</AcTitle>
            <div className="ac-sub">{when(s, tz)}</div>
          </div>
        </div>
      ) : (
        <div>
          <h3>{title}</h3>
          <div className="small muted">{when(s, tz)}</div>
        </div>
      )}
      <ul className={cards ? 'rows ac-body' : 'rows'}>
        {lateDrops(s).map((r) => (
          <li key={r.playerId}>
            <span className="who">
              <span>
                <span className="late-tag">Late drop</span> <strong>{r.name}</strong>
              </span>
              <span className="small muted">
                dropped {formatDateTime(r.lateDropAt!, tz)}
                {r.lateFee
                  ? r.lateFee.paid
                    ? ` · their ${formatPrice(r.paymentAmountCents ?? 0)} stays on the game unless someone takes the spot`
                    : ` · ${r.isOrganizer ? 'you owe' : 'owes'} ${formatPrice(r.lateFee.oweCents)} unless someone takes the spot`
                  : r.creditBackCents > 0
                    ? ` · ${formatPrice(r.creditBackCents)} is their credit now`
                    : ''}
              </span>
            </span>
            {feeMode && <ClearChoices ctx={ctx} s={s} r={r} />}
          </li>
        ))}
      </ul>
      {feeMode ? (
        <div className="inline-links">
          <FindSubLink ctx={ctx} s={s} />
        </div>
      ) : (
      <button
        className={cards ? 'ac-btn ac-out ac-done' : 'btn small ghost'}
        disabled={busy}
        onClick={() =>
          act(async () => {
            for (const r of lateDrops(s)) await api('POST', `/api/admin/sessions/${s.id}/late-drop-done`, { playerId: r.playerId });
          }, 'Done')
        }
      >
        Done
      </button>
      )}
    </article>
  );
}

/** Sessions before the first session date, with "Show this session". */
function HiddenSessions({ ctx }: { ctx: AdminCtx }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const tz = ctx.d.group.timezone;
  if (ctx.d.hiddenSessions.length === 0) return null;
  return (
    <section className="card stack" aria-labelledby="hidden-title">
      <h2 id="hidden-title" className="section-title" style={{ margin: 0 }}>
        Before your first session date
      </h2>
      <ul className="rows">
        {ctx.d.hiddenSessions.map((h) => (
          <li key={h.id}>
            <span className="who">
              <strong>{formatShortDate(h.startsAt, tz)}</strong>
              <span className="small muted">{formatTimeRange(h.startsAt, h.endsAt, tz)}</span>
            </span>
            <button
              className="btn small secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api('POST', `/api/admin/sessions/${h.id}/show`, { shown: true });
                  await ctx.reload();
                  toast(`${formatShortDate(h.startsAt, tz)} is showing`);
                } catch (err) {
                  toast(err instanceof ApiError ? err.message : "Couldn’t show it.", 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Show this game
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Zip 86: when a tournament night starts ("2026-12-01" at 7:30 PM Eastern), as an ISO time. */
function tourStartIso(day: string, start: number, tz: string): string {
  const p = dayParts(day);
  return new Date(zonedTimeToUtc(p.year, p.month, p.day, Math.floor(start / 60), start % 60, tz)).toISOString();
}

function SessionsSection({ ctx }: { ctx: AdminCtx }) {
  const nowMs = useNow();
  // The new layout (ADMIN_V2): the top 2 games open as full cards, the rest as short rows (tap to open or fold).
  const v2 = ctx.d.adminV2 === true;
  // Round 2 (ADMIN_R2) also puts the Book button on the game's own card, so it needs the same list.
  const r2 = ctx.d.adminR2 === true;
  const serverNow = useServerNow(ctx.d.now);
  const courtNeeded = v2 || r2 ? new Set(courtCards(ctx.d, serverNow, `${window.location.origin}/admin`).filter((c) => c.kind === 'book').map((c) => c.session.id)) : null;
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const pills = (
    <>
      <button className="btn pill add-pill" onClick={() => setAdding(true)}>
        + Add
      </button>
      <CourtReserveLink href={COURTRESERVE_BOOKING_URL} pill>
        {r2 ? 'Book' : 'Book a court'}
      </CourtReserveLink>
    </>
  );
  // Home is upcoming only; played sessions live under History.
  // (Money page rework: a game the organizer hid from the list is not here. `hiddenFromList` only exists while that switch is on.)
  // Zip 86 (picture 9): the tournament's night in the week list (a slim dark row, no button: the big card is at the top), and the regular game
  // canceled for it that day is not listed. Only while its date is final (tickets open) and the night is not over.
  const tour0 = ctx.d.tournaments === true && ctx.d.tournament?.status === 'tickets' && ctx.d.tournament.finalDate && !ctx.d.tournament.over ? ctx.d.tournament : null;
  // Zip 88: on the night itself the row hides (the night card at the top is enough).
  // Zip 161: the canceled regular game on the night is no longer dropped here (that left it on every player screen with no way to reach its
  // menu): the server marks it hidden from this list AND from players together (server/zip161.ts), so Settings > Hidden games can restore it.
  const tour = tour0 && !nightOnAt(tour0, ctx.d.now, ctx.d.group.timezone) ? tour0 : null;
  const list = ctx.d.sessions.filter((s) => Date.parse(s.endsAt) > nowMs && s.hiddenFromList !== true);
  // Round 2: only THIS WEEK's games start open and every later week starts folded (a tap flips one). With nothing left this week, the first
  // game opens so the screen is never all folded. (Without round 2: the top 2, as the new layout always did.)
  // Zip 86: this week's games are full cards, next week and later slim rows, always (no more "the first game opens" when this week is empty).
  const thisWeek = new Set(list.filter((s) => weekLabel(s.startsAt, nowMs, ctx.d.group.timezone) === 'This week').map((s) => s.id));
  const games = useOpenGames(r2 ? (id) => thisWeek.has(id) : undefined);
  // (New layout: a game that needs its court booked is always listed, so its alert is never lost behind "Show all".)
  const shown = all ? list : list.filter((s, i) => i < 6 || courtNeeded?.has(s.id));
  const tz = ctx.d.group.timezone;
  // Zip 86: where the tournament row goes: before the first listed game after its start (or last, when no later game is listed).
  const tourAt = tour ? tourStartIso(tour.finalDate!, tour.start, tz) : null;
  const tourIndex = tourAt ? (() => {
    const i = shown.findIndex((s) => Date.parse(s.startsAt) > Date.parse(tourAt));
    return i < 0 ? (shown.length === list.length ? shown.length : -1) : i;
  })() : -1;
  const tourRow =
    tour && tourAt ? (
      <TourWeekRow
        day={tour.finalDate!}
        name={tour.name}
        // Zip 87: of everyone who can make the date (the organizer too), the balls players see.
        sub={`${planRange(tour.start, tour.minutes)} · ${ticketWords(ticketCount(tour))}`}
        data="admin"
      />
    ) : null;
  // Zip 86: one list of the games and the tournament's row, in time order (the week lines follow it).
  type Item = { kind: 'game'; s: (typeof shown)[number]; i: number } | { kind: 'tour'; at: string };
  const items: Item[] = shown.map((s, i) => ({ kind: 'game' as const, s, i }));
  if (tourAt && tourIndex >= 0) items.splice(tourIndex, 0, { kind: 'tour', at: tourAt });
  const atOf = (it: Item) => (it.kind === 'tour' ? it.at : it.s.startsAt);

  return (
    <section className="stack" aria-labelledby="sessions-title">
      <h2 id="sessions-title" className="sr-only">
        Games
      </h2>
      {list.length === 0 && (
        <div className="week-break">
          <h3>Upcoming</h3>
          {pills}
        </div>
      )}
      {list.length === 0 && <Empty>No upcoming sessions.</Empty>}
      {items.map((it, i) => (
        <Fragment key={it.kind === 'tour' ? 'tour' : it.s.id}>
          {(i === 0 || weekStart(atOf(it), tz) !== weekStart(atOf(items[i - 1]), tz)) && (
            <div className="week-break">
              <h3>{weekLabel(atOf(it), nowMs, tz)}</h3>
              {/* "+ Add game" and "Book a court" (round 2: "Book") ride on the first divider line, adding no height. */}
              {i === 0 && pills}
            </div>
          )}
          {it.kind === 'tour' ? (
            tourRow
          ) : v2 || r2 ? (
            <HomeGame ctx={ctx} s={it.s} open={games.isOpen(it.s.id, it.i)} fx={games.justToggled === it.s.id} needsCourt={courtNeeded!.has(it.s.id)} onToggle={() => games.toggle(it.s.id, it.i)} />
          ) : (
            <SessionCard ctx={ctx} s={it.s} courtNeed={undefined} />
          )}
        </Fragment>
      ))}
      {list.length > shown.length && (
        <button className="btn ghost block" onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      )}
      <Sheet open={adding} title="Add a game" onClose={() => setAdding(false)}>
        {adding && <AddGameForm ctx={ctx} onDone={() => setAdding(false)} />}
      </Sheet>
    </section>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The next Sat, Sun and Wed (today counts), soonest first, as "YYYY-MM-DD" with a "Sat Nov 14" label. */
function quickDates(nowMs: number, tz: string): { iso: string; label: string }[] {
  const t = localParts(nowMs, tz);
  return [6, 0, 3].map((dow) => {
    const ahead = (dow - t.weekday + 7) % 7;
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day + ahead, 12));
    const iso = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    const label = `${WEEKDAY_SHORT[dow]} ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
    return { iso, label };
  }).sort((a, b) => a.iso.localeCompare(b.iso));
}

/**
 * A time box in 30-minute steps (6:00 AM, 6:30 AM, ... 11:30 PM), shown on the 12-hour clock. The value is the same "HH:MM"
 * the plain time box gave. A time that is not on a half hour (a usual time of 7:15 PM from Settings) is kept as its own
 * choice so opening this form never quietly changes it.
 */
function HalfHourSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const slots: string[] = [];
  for (let m = 6 * 60; m <= 23 * 60 + 30; m += 30) slots.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
  if (/^\d{2}:\d{2}$/.test(value) && !slots.includes(value)) slots.push(value);
  slots.sort();
  const show = (hhmm: string) => {
    const h = Number(hhmm.slice(0, 2));
    return `${h % 12 === 0 ? 12 : h % 12}:${hhmm.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
  };
  return (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} required>
      {slots.map((t) => (
        <option key={t} value={t}>
          {show(t)}
        </option>
      ))}
    </select>
  );
}

/** "+ Add game": a one-off game on any date. Same rules as every session after that. */
function AddGameForm({ ctx, onDone }: { ctx: AdminCtx; onDone: () => void }) {
  const tz = ctx.d.group.timezone;
  // Admin screens, round 3 (ADMIN_R3): start and end in 30-minute steps, and a calendar date picker only (no suggested-day chips).
  const r3 = ctx.d.adminR3 === true;
  const toast = useToast();
  const chips = quickDates(Date.parse(ctx.d.now), tz);
  const [date, setDate] = useState(chips[0].iso);
  // The usual game time from Settings > Schedule; editable here for this one game.
  // Zip 24 (BOOKING_HOURS): the tap-to-pick times. The length starts at the usual game's length when the picker offers it (else 2 hours),
  // and the start is moved into the day's hours if the usual start does not fit that day. Off: the boxes below, exactly as before.
  const picker = ctx.d.bookingHours === true;
  const usualLen = ctx.d.group.settings.defaultEndMinutes - ctx.d.group.settings.defaultStartMinutes;
  const [len, setLen] = useState(() => (isPickerLength(usualLen) ? usualLen : (PICKER_MINUTES[PICKER_MINUTES.length - 1] as number)));
  const [start, setStart] = useState(() => {
    const usual = minutesToHHMM(ctx.d.group.settings.defaultStartMinutes);
    return picker ? startForDate(chips[0].iso, usual, isPickerLength(usualLen) ? usualLen : (PICKER_MINUTES[PICKER_MINUTES.length - 1] as number), ctx.d.group.venueHours) : usual;
  });
  const [end, setEnd] = useState(() => minutesToHHMM(ctx.d.group.settings.defaultEndMinutes));
  const [note, setNote] = useState('');
  const pickDate = (v: string) => {
    setDate(v);
    if (picker) setStart((cur) => startForDate(v, cur, len, ctx.d.group.venueHours));
  };
  // Zip 14 (GAME_DAY_CARD): the court, picked on the court map. Off: no row, and nothing is sent.
  const courtOn = ctx.d.gameDayCard === true;
  const [court, setCourt] = useState<number | null>(null);
  // Zip 172: Courts 1 | 2, as on Edit game. A 2-court game picks two courts.
  const [courts, setCourts] = useState<1 | 2>(1);
  const [court2, setCourt2] = useState<number | null>(null);
  const pickCourt = (c: number | null, c2: number | null = null) => {
    setCourt(c);
    if (courts === 2) setCourt2(c2);
  };
  const pickCourts = (n: 1 | 2) => setCourts(n);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const startsAt = fromLocalInputValue(`${date}T${start}`, tz);
    const endsAt = picker ? (startsAt ? new Date(Date.parse(startsAt) + len * 60_000).toISOString() : null) : fromLocalInputValue(`${date}T${end}`, tz);
    if (!startsAt || !endsAt) return setError('Pick a date, start time, and end time.');
    if (picker) {
      const r = checkBookingTimes(startsAt, endsAt, tz, ctx.d.group.venueHours);
      if (!r.ok) return setError(r.message);
    }
    if (Date.parse(endsAt) <= Date.parse(startsAt)) return setError('The end time must be after the start time.');
    setBusy(true);
    try {
      await api('POST', '/api/admin/sessions', {
        startsAt,
        endsAt,
        note: note.trim() || null,
        ...(courtOn && court !== null ? { court } : {}),
        ...(courts === 2 ? { courts: 2, ...(courtOn && court2 !== null ? { court2 } : {}) } : {}),
      });
      await ctx.reload();
      toast('Game added');
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the game.');
    } finally {
      setBusy(false);
    }
  }
  if (picker) {
    return (
      <form className="stack add-game bh-form" onSubmit={add} data-bh-form="add">
        <GameTimeCard
          ctx={ctx}
          date={date}
          onDate={pickDate}
          start={start}
          onStart={setStart}
          lengthMin={len}
          onLength={setLen}
          court={courtOn ? { value: court, value2: court2, two: courts === 2, onChange: pickCourt } : null}
          dateAttr="data-add-date"
          bottom={<CourtsChoice value={courts} onPick={pickCourts} />}
        />
        <label className="bh-card bh-note">
          <span className="bh-lab">Note (optional)</span>
          <input className="bh-box" type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder={courtOn ? 'Bring water' : 'Court 3, bring water'} />
        </label>
        {error && <Notice tone="danger">{error}</Notice>}
        {/* One row, pinned at the bottom of the sheet: a blue CourtReserve button and Add game, equal halves. Here it books a NEW court
            (the same link as the "Book" button on Home); Edit game keeps "Change court" and the bookings list. */}
        <div className="bh-actions" data-bh-actions>
          <CourtReserveLink href={COURTRESERVE_BOOKING_URL}>Book court</CourtReserveLink>
          <button className="btn big" type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add game'}
          </button>
        </div>
      </form>
    );
  }
  return (
    <form className="stack add-game" onSubmit={add}>
      {r3 ? (
        <label className="field">
          Date
          <input type="date" data-add-date value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
      ) : (
        <div className="field">
          <span id="add-date-label">Date</span>
          <div className="chips" role="group" aria-labelledby="add-date-label">
            {chips.map((c) => (
              <button type="button" key={c.iso} className="chip-btn" aria-pressed={date === c.iso} onClick={() => setDate(c.iso)}>
                {c.label}
              </button>
            ))}
          </div>
          <input type="date" aria-label="Pick a date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
      )}
      <div className="time-pair">
        <label className="field">
          Start
          {r3 ? (
            <HalfHourSelect value={start} onChange={setStart} label="Start time" />
          ) : (
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
          )}
        </label>
        <label className="field">
          End
          {r3 ? (
            <HalfHourSelect value={end} onChange={setEnd} label="End time" />
          ) : (
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
          )}
        </label>
      </div>
      <ShortGameHeadsUp ctx={ctx} minutes={boxMinutes(start, end)} />
      <CourtsChoice value={courts} onPick={pickCourts} />
      {courtOn && <CourtRow value={court} value2={court2} two={courts === 2} onChange={pickCourt} />}
      <label className="field">
        Note (optional)
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder={courtOn ? 'Bring water' : 'Court 3, bring water'} />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <button className="btn block big" type="submit" disabled={busy}>
        {busy ? 'Adding…' : 'Add game'}
      </button>
    </form>
  );
}
