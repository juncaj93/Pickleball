import { useEffect, useRef, useState } from 'react';
import { activityText, cleanActivity, doneByOthers, foldAutoCredit, highlightNew } from '../../../shared/activity';
import type { ActivityEntry, ActivityPage, AdminSessionView } from '../../../shared/api';
import { formatDateTime, formatShortDate, formatTime, formatTimeRange } from '../../../shared/time';
import { api, ApiError, storageGet, storageSet } from '../../lib';
import { Empty, ErrorState, FilterIcon, Sheet, Spinner } from '../../ui';
import type { AdminCtx } from '../Admin';
import { SessionCard } from './Sessions';
import { TournamentHistory } from './TournamentHistory';
import { SkillsHistory } from './SkillsHistory';
import { lateDropsAll } from './todo';
import { HISTORY_SEEN_KEY } from './historySeen';
import { historyCutoff, OlderButton } from './OlderButton';
import { resetOlder } from './olderGames';
import { onHistoryList } from '../../../shared/history';
import './history-filter.css';

/** The Tournaments chip: with Tournaments on, or Pickup tourney (Zip 183: its finished ones are listed there). */
const tourneyTab = (ctx: AdminCtx) => ctx.d.tournaments === true || ctx.d.quickTourney === true;

/** History: played sessions, or everything anyone did, newest first. Organizer only. */
export function HistoryTab({ ctx }: { ctx: AdminCtx }) {
  // The new layout (ADMIN_V2): Activity first, with a NEW / VIEWED divider. Off: exactly as before.
  // (The Money page rework uses the same screen: its quieter Activity list lives there.)
  if (ctx.d.adminV2 === true || ctx.d.moneyRework === true) return <HistoryTabV2 ctx={ctx} />;
  return <HistoryTabClassic ctx={ctx} />;
}

function HistoryTabClassic({ ctx }: { ctx: AdminCtx }) {
  // Admin screens, round 2 (ADMIN_R2): Activity first and the default, Sessions second.
  const r2 = ctx.d.adminR2 === true;
  const [view, setView] = useState<'sessions' | 'activity' | 'tournaments' | 'skills'>(r2 ? 'activity' : 'sessions');
  const sessionsChip = (
    <button aria-pressed={view === 'sessions'} onClick={() => setView('sessions')}>
      Games
    </button>
  );
  const activityChip = (
    <button aria-pressed={view === 'activity'} onClick={() => setView('activity')}>
      Activity
    </button>
  );
  return (
    <section className="stack history" aria-labelledby="history-title">
      <div className="history-head">
        <h2 id="history-title" className="sr-only">
          History
        </h2>
        <div className={tourneyTab(ctx) ? 'segmented tm-hist-seg' : 'segmented'} role="group" aria-label="Show">
          {r2 ? activityChip : sessionsChip}
          {r2 ? sessionsChip : activityChip}
          {/* Zip 58 (picture 46): the third chip, only while Tournaments is on. */}
          {tourneyTab(ctx) && (
            <button aria-pressed={view === 'tournaments'} onClick={() => setView('tournaments')} data-history-tournaments>
              Tournaments
            </button>
          )}
          {/* Zip 79: the fourth option, Skills (each player's levels per tournament), with Tournaments. */}
          {ctx.d.tournaments === true && (
            <button aria-pressed={view === 'skills'} onClick={() => setView('skills')} data-history-skills>
              Skills
            </button>
          )}
        </div>
      </div>
      {view === 'skills' && ctx.d.tournaments === true ? (
        <SkillsHistory ctx={ctx} />
      ) : view === 'tournaments' && tourneyTab(ctx) ? (
        <TournamentHistory ctx={ctx} />
      ) : view === 'sessions' ? (
        <PastSessions ctx={ctx} />
      ) : (
        <Activity ctx={ctx} />
      )}
    </section>
  );
}

/**
 * Admin screens, round 2 (ADMIN_R2): an entry done by someone other than the organizer is highlighted (a player's own tap, for example).
 * `data-by-other` is the highlight's hook; the words "By a player" are for screen readers, so color is not the only cue.
 */
function otherMark(ctx: AdminCtx, e: ActivityEntry): { className?: string; 'data-by-other'?: string } {
  return ctx.d.adminR2 === true && doneByOthers(e) ? { className: 'a-other', 'data-by-other': 'yes' } : {};
}
function otherNote(ctx: AdminCtx, e: ActivityEntry) {
  return ctx.d.adminR2 === true && doneByOthers(e) ? <span className="sr-only">By someone else: </span> : null;
}

/** "Finalize", "All paid", "2 unpaid", or nothing when nobody owed anything. */
function moneyStatus(s: AdminSessionView): { text: string; tone: 'ok' | 'warn' } | null {
  if (s.state.flags.canceled) return null;
  if (s.needsFinalize) return { text: 'Finalize', tone: 'warn' };
  const owing = s.roster.filter((r) => !r.isOrganizer && r.status === 'confirmed' && r.paymentStatus === 'unpaid' && r.owesCents > 0);
  if (owing.length) return { text: `${owing.length} unpaid`, tone: 'warn' };
  if (s.roster.some((r) => !r.isOrganizer && r.status === 'confirmed' && r.paymentStatus === 'paid')) return { text: 'All paid', tone: 'ok' };
  return null;
}

/** Zip 184: each date once: the day sits above the first line of that day, and every line shows only its time. */
function dayHead(items: ActivityEntry[], i: number, tz: string) {
  const day = formatShortDate(items[i].createdAt, tz);
  return i > 0 && formatShortDate(items[i - 1].createdAt, tz) === day ? null : <span className="a-day">{day}</span>;
}

function PastSessions({ ctx }: { ctx: AdminCtx }) {
  // The server's time, so the list matches what the server counts as played.
  const nowMs = Date.parse(ctx.d.now);
  const tz = ctx.d.group.timezone;
  const [openId, setOpenId] = useState<string | null>(null);
  // Zip 184: about the last month, plus anything still open; games with nobody in and no money are left out. "Older" brings a month more.
  const cutoff = historyCutoff(ctx);
  const past = ctx.d.sessions.filter((s) => Date.parse(s.endsAt) <= nowMs && s.emptyGame !== true && onHistoryList(s, cutoff)).reverse();
  const open = past.find((s) => s.id === openId) ?? null;
  useEffect(() => resetOlder, []);
  if (past.length === 0)
    return (
      <>
        <Empty>{ctx.d.history?.more === true ? 'No games in the last month.' : 'No played games yet.'}</Empty>
        <OlderButton ctx={ctx} />
      </>
    );
  return (
    <>
      <ul className="card history-list" aria-label="Past games">
        {past.map((s) => {
          // Once finalized, the people who actually played; until then everyone who was in.
          // Zip 42: "Rowan + Sam (guest)" (no guest: the names, as before).
          const played = s.roster.filter((r) => r.status === 'confirmed' && (s.finalized ? r.played !== false : true)).map((r) => [r.name, ...(r.guests ?? []).filter((g) => g.status === 'confirmed').map((g) => `${g.name} (guest)`)].join(' + '));
          const money = moneyStatus(s);
          const late = lateDropsAll(s).length;
          return (
            <li key={s.id} data-session={s.id}>
              <button className="history-row" onClick={() => setOpenId(s.id)}>
                <span className="h-top">
                  <span className="h-date">{formatShortDate(s.startsAt, tz)}</span>
                  <span className="h-time">{formatTimeRange(s.startsAt, s.endsAt, tz)}</span>
                  {money && <span className={`h-money ${money.tone}`}>{money.text}</span>}
                </span>
                <span className="h-who">
                  {s.state.flags.canceled ? (
                    <span className="h-canceled">{s.courtState === 'not_opened' ? "Court didn’t open" : s.cancelReason ? `Canceled - ${s.cancelReason}` : 'Canceled'}</span>
                  ) : (
                    <>
                      <strong>{s.finalized ? `${s.finalized.playedCount} played · $${s.finalized.priceCents / 100} each` : `${played.length} in`}</strong>
                      {played.length > 0 && <span className="h-names">{played.join(', ')}</span>}
                    </>
                  )}
                  {late > 0 && <span className="late-tag">{late === 1 ? 'Late drop' : `${late} late drops`}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <OlderButton ctx={ctx} />
      <Sheet open={!!open} title={open ? formatShortDate(open.startsAt, tz) : ''} onClose={() => setOpenId(null)}>
        {open && <SessionCard ctx={ctx} s={open} />}
      </Sheet>
    </>
  );
}

function Activity({ ctx }: { ctx: AdminCtx }) {
  const tz = ctx.d.group.timezone;
  const organizer = ctx.d.group.organizerName || 'Organizer';
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function load(before?: string) {
    setBusy(true);
    try {
      const page = await api<ActivityPage>('GET', `/api/admin/activity${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      setEntries((cur) => (before && cur ? [...cur, ...page.entries] : page.entries));
      setMore(page.more);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'error', 'Could not load the activity.'));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (error && !entries) return <ErrorState error={error} onRetry={() => load()} />;
  if (!entries) return <Spinner />;
  if (entries.length === 0) return <Empty>Nothing has happened yet.</Empty>;
  return (
    <>
      <ul className="card activity-list" aria-label="Activity">
        {foldAutoCredit(entries).map((e, i, all) => (
          <li key={e.id} {...otherMark(ctx, e)}>
            {dayHead(all, i, tz)}
            {otherNote(ctx, e)}
            <span className="a-text">{activityText(e, tz, organizer)}</span>
            <time className="a-time" dateTime={e.createdAt}>
              {formatTime(e.createdAt, tz)}
            </time>
          </li>
        ))}
      </ul>
      {more && (
        <button className="btn ghost block" disabled={busy} onClick={() => load(entries[entries.length - 1].createdAt)}>
          {busy ? 'Loading…' : 'Older'}
        </button>
      )}
    </>
  );
}

// ---------- The new layout (ADMIN_V2) ----------

// When this phone last left the History tab: src/pages/admin/historySeen.ts (Zip 144: shared with Home's badge without this file).
export { HISTORY_SEEN_KEY } from './historySeen';

/** Newest "createdAt" among entries, as milliseconds (0 when none). */
const newestMs = (entries: ActivityEntry[] | null) => (entries ?? []).reduce((m, e) => Math.max(m, Date.parse(e.createdAt) || 0), 0);

/**
 * History, new layout: two tabs, Activity (opens first) and Sessions (today's old list, unchanged). Activity splits at
 * the last visit: a NEW group (what happened since this phone last left the tab) and a VIEWED group (everything older).
 * "Last visit" is stored on this phone when the organizer leaves the tab or closes the site, never while staying on it,
 * so the NEW group stays visible for the whole visit. The very first visit on a phone has no NEW group.
 */
function HistoryTabV2({ ctx }: { ctx: AdminCtx }) {
  const [view, setView] = useState<'activity' | 'sessions' | 'tournaments' | 'skills'>('activity');
  // Fixed for this whole visit (read once, when the tab opens).
  const [baseline] = useState<string | null>(() => storageGet(HISTORY_SEEN_KEY));
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  // "Seen" means what was on the screen: the server's time when the list was asked for (from the last load of the page, so
  // never later than the list itself), or the newest row shown. Things that happen after that, even while the tab stays
  // open, are still new on the next visit.
  const clock = useRef(ctx.d.now);
  clock.current = ctx.d.now;
  const seenUpTo = useRef(0);
  async function load(before?: string) {
    setBusy(true);
    try {
      const asked = Date.parse(clock.current) || 0;
      const page = await api<ActivityPage>('GET', `/api/admin/activity${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      if (!before) seenUpTo.current = Math.max(asked, newestMs(page.entries));
      setEntries((cur) => (before && cur ? [...cur, ...page.entries] : page.entries));
      setMore(page.more);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'error', 'Could not load the activity.'));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  // The visit ends when the tab is left (this component goes away) or the site is closed or put away.
  useEffect(() => {
    const remember = () => {
      // Nothing loaded yet: leave the old mark alone, so entries never shown are not counted as viewed.
      if (seenUpTo.current > 0) storageSet(HISTORY_SEEN_KEY, new Date(seenUpTo.current).toISOString());
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') remember();
    };
    window.addEventListener('pagehide', remember);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', remember);
      document.removeEventListener('visibilitychange', hidden);
      remember();
    };
  }, []);
  return (
    <section className="stack history history-v2" aria-labelledby="history-title">
      <div className="history-head">
        <h2 id="history-title" className="sr-only">
          History
        </h2>
        <div className={tourneyTab(ctx) ? 'segmented tm-hist-seg' : 'segmented'} role="group" aria-label="Show">
          <button aria-pressed={view === 'activity'} onClick={() => setView('activity')}>
            Activity
          </button>
          {/* Zip 85: "Games" (the site's word since Zip 76), so the four tabs fit at 320 with no cut word at the edge. */}
          <button aria-pressed={view === 'sessions'} onClick={() => setView('sessions')} data-history-games>
            Games
          </button>
          {/* Zip 58 (picture 46): the third chip, only while Tournaments is on. */}
          {tourneyTab(ctx) && (
            <button aria-pressed={view === 'tournaments'} onClick={() => setView('tournaments')} data-history-tournaments>
              Tournaments
            </button>
          )}
          {/* Zip 79: the fourth option, Skills (each player's levels per tournament), with Tournaments. */}
          {ctx.d.tournaments === true && (
            <button aria-pressed={view === 'skills'} onClick={() => setView('skills')} data-history-skills>
              Skills
            </button>
          )}
        </div>
      </div>
      {view === 'skills' && ctx.d.tournaments === true ? (
        <SkillsHistory ctx={ctx} />
      ) : view === 'tournaments' && tourneyTab(ctx) ? (
        <TournamentHistory ctx={ctx} />
      ) : view === 'sessions' ? (
        <PastSessions ctx={ctx} />
      ) : (
        <ActivityV2 ctx={ctx} baseline={baseline} entries={entries} more={more} error={error} busy={busy} load={load} />
      )}
    </section>
  );
}

/**
 * Zip 177: History > Activity for one player. Picking a name asks the server for that player's lines across all of History (the unfiltered list
 * and the "last seen" mark stay as they are). Kept in the Activity view, so leaving it goes back to Everyone. Nothing is asked until a pick.
 */
function usePlayerActivity() {
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  // The newest request wins: a slow answer for an earlier name never lands on top.
  const latest = useRef(0);
  async function fetchFor(id: string, before?: string) {
    const n = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const page = await api<ActivityPage>('GET', `/api/admin/activity?player=${encodeURIComponent(id)}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
      if (n !== latest.current) return;
      setEntries((cur) => (before && cur ? [...cur, ...page.entries] : page.entries));
      setMore(page.more);
    } catch (err) {
      if (n !== latest.current) return;
      setError(err instanceof ApiError ? err : new ApiError(0, 'error', 'Could not load the activity.'));
    } finally {
      if (n === latest.current) setBusy(false);
    }
  }
  function pick(next: { id: string; name: string } | null) {
    latest.current++;
    setWho(next);
    setEntries(null);
    setMore(false);
    setError(null);
    setBusy(false);
    if (next) void fetchFor(next.id);
  }
  return { who, entries, more, error, busy, pick, load: (before?: string) => (who ? fetchFor(who.id, before) : Promise.resolve()) };
}

function ActivityV2({
  ctx,
  baseline,
  entries: allEntries,
  more: allMore,
  error: allError,
  busy: allBusy,
  load: loadAll,
}: {
  ctx: AdminCtx;
  baseline: string | null;
  entries: ActivityEntry[] | null;
  more: boolean;
  error: ApiError | null;
  busy: boolean;
  load: (before?: string) => Promise<void>;
}) {
  const tz = ctx.d.group.timezone;
  const organizer = ctx.d.group.organizerName || 'Organizer';
  const one = usePlayerActivity();
  const [picking, setPicking] = useState(false);
  if (allError && !allEntries) return <ErrorState error={allError} onRetry={() => loadAll()} />;
  if (!allEntries) return <Spinner />;
  if (allEntries.length === 0) return <Empty>Nothing has happened yet.</Empty>;
  const { entries, more, error, busy, load } = one.who ? one : { entries: allEntries, more: allMore, error: null, busy: allBusy, load: loadAll };
  // The Money page rework: no-op moves and exact duplicates are left out, names are filled in, and the green highlight is only for NEW
  // activity by someone other than the organizer. Off: every entry as before (round 2's highlight for anything by someone else).
  const rework = ctx.d.moneyRework === true;
  const rows = foldAutoCredit(rework ? cleanActivity(entries ?? []) : (entries ?? []));
  const nameOf = rework ? (id: string) => ctx.d.players.find((p) => p.id === id)?.name ?? null : undefined;
  const since = baseline ? Date.parse(baseline) : NaN;
  const fresh = Number.isFinite(since) ? rows.filter((e) => Date.parse(e.createdAt) > since) : [];
  const freshIds = new Set(fresh.map((e) => e.id));
  const old = fresh.length ? rows.filter((e) => !freshIds.has(e.id)) : rows;
  const list = (items: ActivityEntry[], label: string) => (
    <ul className="card activity-list" aria-label={label}>
      {items.map((e, i) => (
        <li key={e.id} {...(rework ? (highlightNew(e, freshIds.has(e.id)) ? { className: 'a-other', 'data-by-other': 'yes' } : {}) : otherMark(ctx, e))}>
          {dayHead(items, i, tz)}
          {rework ? (highlightNew(e, freshIds.has(e.id)) ? <span className="sr-only">New, by someone else: </span> : null) : otherNote(ctx, e)}
          <span className="a-text">{activityText(e, tz, organizer, nameOf ? { names: nameOf } : {})}</span>
          <time className="a-time" dateTime={e.createdAt}>
            {formatTime(e.createdAt, tz)}
          </time>
        </li>
      ))}
    </ul>
  );
  const filter = (
    <button type="button" className={`hist-filter${one.who ? ' on' : ''}`} onClick={() => setPicking(true)} aria-haspopup="dialog" data-history-filter>
      <FilterIcon />
      <span className="sr-only">Show activity for: </span>
      {one.who?.name ?? 'Everyone'}
    </button>
  );
  // The button lives on the VIEWED line; with only NEW lines it sits on that one, so no heading is ever empty.
  const onViewed = old.length > 0 || fresh.length === 0;
  const choose = (p: { id: string; name: string } | null) => {
    setPicking(false);
    if (p?.id !== one.who?.id) one.pick(p);
  };
  const choices = [null, ...ctx.d.players.filter((p) => !p.adminHidden).sort((a, b) => a.name.localeCompare(b.name))];
  return (
    <>
      {fresh.length > 0 && (
        <>
          <div className="week-break hist-break is-new" data-divider="new">
            <h3>
              New since {formatDateTime(baseline!, tz)} · {fresh.length}
            </h3>
            {!onViewed && filter}
          </div>
          {list(fresh, 'New activity')}
        </>
      )}
      {/* The divider labels always show: on a first visit there is no NEW group, but the list still sits under VIEWED. */}
      {onViewed && (
        <div className="week-break hist-break" data-divider="viewed">
          <h3>Viewed</h3>
          {filter}
        </div>
      )}
      {old.length > 0 && list(old, 'Viewed activity')}
      {error && !entries && <ErrorState error={error} onRetry={() => load()} />}
      {!error && !entries && <Spinner />}
      {entries && rows.length === 0 && <Empty>Nothing yet.</Empty>}
      {error && entries && <p className="muted">Could not load more. Try again.</p>}
      {more && entries && entries.length > 0 && (
        <button className="btn ghost block" disabled={busy} onClick={() => load(entries[entries.length - 1].createdAt)}>
          {busy ? 'Loading…' : 'Older'}
        </button>
      )}
      <Sheet calmFocus open={picking} title="Show activity for" onClose={() => setPicking(false)}>
        <ul className="hist-who">
          {choices.map((p) => {
            const on = (p?.id ?? null) === (one.who?.id ?? null);
            return (
              <li key={p?.id ?? 'everyone'}>
                <button type="button" aria-pressed={on} onClick={() => choose(p && { id: p.id, name: p.name })}>
                  <span>{p?.name ?? 'Everyone'}</span>
                  {on && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
