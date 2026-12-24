// The X on admin Home cards. Zip 155 kept them on the phone; Zip 182 (🎾182.followups) keeps them on the site, so an X on one of the organizer's
// devices hides the card on all of them. The site's list comes with the dashboard (`alertsClosed`); a tap shows at once and is saved behind it. A
// tap that could not be saved (no signal) waits on the phone and goes up later. The rules are in alertDismissCore.ts, the server's part in
// server/dismissals.ts.
//
// Two cases never reach the real site's list:
//   Pretend it's...    the tap goes to the demo copy and is forgotten when the demo ends (as every demo tap);
//   the read-only PIN  the card hides on that phone only. Nothing is sent, so nothing changes for the organizer.
import { useSyncExternalStore } from 'react';
import type { AdminDashboard } from '../../../shared/api';
import { api, ApiError, demoOn, storageGet, storageSet } from '../../lib';
import { type AlertDismissals, cardKey, closedMap, isAlertDismissed, parseDismissals, tokenOf } from './alertDismissCore';

const PATH = '/api/admin/alerts-dismiss';
/** Taps no dashboard has yet (not on the site, or `saved` a moment ago). */
const WAITING_KEY = 'pb_admin_x_waiting';
/** This phone's own X's while signed in with the read-only PIN. */
const VIEW_ONLY_KEY = 'pb_admin_x_view_only';
/** Set once this phone's memory from before Zip 182 was handed over. */
const MOVED_KEY = 'pb_admin_x_moved';
const RETRY_MS = [2_000, 8_000];
const KEEP_MS = 90 * 86_400_000;

/** One tap: the card closed (or, `open`, its Undo). `saved`: on the site, but no dashboard from after that has come yet. */
interface Tap {
  key: string;
  token: string;
  at: number;
  open?: boolean;
  old?: boolean;
  saved?: string;
}

let site: AlertDismissals = {};
let taps: Tap[] | null = null;
let demoTaps: Tap[] = [];
let viewOnly = false;
let seen: AdminDashboard | null = null;
let seenDemo = false;
/** The demo just began or ended: the dashboard on screen still belongs to the other side. */
let stale = false;
let shown: AlertDismissals | null = null;
let sending = false;
const listeners = new Set<() => void>();

function readTaps(): Tap[] {
  try {
    const v = JSON.parse(storageGet(WAITING_KEY) ?? '[]') as Tap[];
    return Array.isArray(v) ? v.filter((t) => t && typeof t.key === 'string' && typeof t.token === 'string' && Date.now() - t.at < KEEP_MS) : [];
  } catch {
    return [];
  }
}
const waiting = (): Tap[] => (taps ??= readTaps());
function setTaps(next: Tap[]) {
  taps = next;
  // Saved ones too, until a newer dashboard has them: Instant admin draws the phone's older copy first after a reload (src/lastAdmin.ts).
  storageSet(WAITING_KEY, JSON.stringify(next)); // wrapped in try/catch: without storage it is kept for this visit only
}
const add = (list: Tap[], t: Tap): Tap[] => [...list.filter((x) => x.key !== t.key), t];

function current(): AlertDismissals {
  if (shown) return shown;
  const out = { ...site, ...(viewOnly ? parseDismissals(storageGet(VIEW_ONLY_KEY)) : {}) };
  for (const t of [...(viewOnly ? [] : waiting()), ...demoTaps]) {
    if (!t.open) {
      if (!(t.old && out[t.key] !== undefined)) out[t.key] = t.token;
    } else if (out[t.key] === t.token) delete out[t.key];
  }
  return (shown = out);
}
function changed() {
  shown = null;
  listeners.forEach((l) => l());
}

/** What this phone remembered before Zip 182. The Text taps on suggestion cards stay on the phone (they are not X's). */
function phoneMemory(): { key: string; token: string }[] {
  const map = (key: string) => Object.entries(parseDismissals(storageGet(key)));
  let styles: string[] = [];
  try {
    const v = JSON.parse(storageGet('pb_tour_style_seen') ?? '[]');
    styles = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    /* nothing to hand over */
  }
  const acting = storageGet('pb_acting_dismissed');
  return [
    ...map('pb_home_alert_dismissed').map(([key, sig]) => ({ key, token: sig })),
    ...map('pb_card_dismissed').map(([key, sig]) => ({ key: nightKey(key), token: sig })),
    ...styles.map((k) => ({ key: styleKey(k), token: 'seen' })),
    ...(acting ? [{ key: ACTING_KEY, token: acting }] : []),
  ].map((x) => ({ key: cardKey(x.key), token: tokenOf(x.token) }));
}

/** The dashboard on screen. Called while drawing, before the cards, so they read its list in the same pass. */
export function setClosedAlerts(d: AdminDashboard) {
  const demo = demoOn();
  if (d === seen && demo === seenDemo) return;
  stale = d === seen;
  seen = d;
  seenDemo = demo;
  shown = null;
  site = closedMap(d.alertsClosed);
  viewOnly = d.viewOnly === true;
  if (!demo) demoTaps = [];
  if (demo || viewOnly || stale || !d.alertsClosed) return;
  // A dashboard from after a save (or one that agrees with it) says it all: the tap itself is done.
  const done = (t: Tap) => !!t.saved && (d.now > t.saved || (site[t.key] === t.token) === !t.open);
  if (waiting().some(done)) setTaps(waiting().filter((t) => !done(t)));
  if (storageGet(MOVED_KEY) !== '1') {
    const old = phoneMemory().filter((x) => site[x.key] === undefined);
    setTaps(waiting().reduce(add, old.map((x) => ({ ...x, at: Date.now(), old: true })) as Tap[]).slice(-60));
    storageSet(MOVED_KEY, '1');
  }
  queueMicrotask(() => void send());
}

/** Send what waits, in order, one request at a time. It keeps failing: it stays on the phone, and the next dashboard tries again. */
async function send() {
  if (sending) return;
  sending = true;
  try {
    for (let failed = 0; ; ) {
      if (demoOn() || viewOnly) return;
      const next = waiting().filter((t) => !t.saved);
      const batch = next.filter((t) => !!t.old === !!next[0]?.old).slice(0, 15); // small: the server writes two rows' worth of statements for each
      if (!batch.length) return;
      const row = (t: Tap) => ({ key: t.key, token: t.token, agoMs: Math.max(0, Date.now() - t.at) });
      try {
        const r = await api<{ now: string }>('POST', PATH, { close: batch.filter((t) => !t.open).map(row), open: batch.filter((t) => t.open).map(row), ...(batch[0].old ? { old: true } : {}) }, { keepalive: true });
        setTaps(waiting().map((t) => (batch.includes(t) ? { ...t, saved: r.now } : t)));
        failed = 0;
      } catch (e) {
        // The site will never take these: drop them, so they do not hold up the next ones.
        if (e instanceof ApiError && e.status === 400) {
          setTaps(waiting().filter((t) => !batch.includes(t)));
          changed();
          continue;
        }
        if ((e instanceof ApiError && (e.status === 401 || e.status === 403)) || failed >= RETRY_MS.length) return;
        await new Promise((r) => setTimeout(r, RETRY_MS[failed++]));
      }
    }
  } finally {
    sending = false;
  }
}

function tap(t: Tap) {
  if (demoOn()) {
    // The demo copy: this visit's list, and the copy's own database (its next dashboard has it too).
    demoTaps = add(demoTaps, t);
    api('POST', PATH, { [t.open ? 'open' : 'close']: [{ key: t.key, token: t.token }] }).catch(() => {});
  } else if (viewOnly) {
    const { [t.key]: was, ...rest } = parseDismissals(storageGet(VIEW_ONLY_KEY));
    storageSet(VIEW_ONLY_KEY, JSON.stringify(t.open ? (was === t.token ? rest : { ...rest, ...(was ? { [t.key]: was } : {}) }) : { ...rest, [t.key]: t.token }));
  } else {
    setTaps(add(waiting(), t));
    void send();
  }
  changed();
}

/** Hide this card in this situation, everywhere. Returns the way back (Undo). */
export function dismissAlert(key: string, sig: string): () => void {
  const x = { key: cardKey(key), token: tokenOf(sig) };
  tap({ ...x, at: Date.now() });
  return () => {
    if (current()[x.key] === x.token) tap({ ...x, at: Date.now(), open: true });
  };
}

/** Forget these (their card is gone or about something else now). Never from Pretend (another time) or the read-only PIN. */
export function forgetAlerts(list: { key: string; token: string }[]) {
  if (demoOn() || viewOnly || stale || seenDemo) return;
  for (const x of list) tap({ ...x, at: Date.now(), open: true });
}

/** The closed cards; a card or the Home badge re-reads when one changes. */
export function useAlertDismissals(): AlertDismissals {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    current,
    current,
  );
}

/** After one X the next card slides up under the finger: a double tap hides one card, not two (DismissX.tsx has the same pause). */
const QUIET_MS = 700;
let lastX = 0;
/** Zip 193: the X every admin alert card gets. `x(card, situation)`: is it closed, and its X. It only hides the card: nothing else changes. */
export function useX(): (key: string, sig: string) => { gone: boolean; onX: () => void } {
  const closed = useAlertDismissals();
  return (key, sig) => ({ gone: isAlertDismissed(closed, key, sig), onX: () => hideAll([[key, sig]]) });
}
/** One X for a card that holds several alerts: each closed in its own situation, so a new one shows. */
export function hideAll(list: readonly (readonly [string, string])[]) {
  if (Date.now() - lastX < QUIET_MS) return;
  lastX = Date.now();
  for (const [key, sig] of list) dismissAlert(key, sig);
}

// ---------- the other cards with an X ----------

export const NIGHT = 'night:';
/** The night-before text card (Do this now). */
export const nightKey = (taskId: string) => `${NIGHT}${taskId}`;
export const TEXT = 'text:';
/** A text suggestion. */
export const textKey = (cardId: string) => `${TEXT}${cardId}`;
/** A tournament card (each key is already one situation). */
export const styleKey = (k: string) => `tour:${k}`;
export const ACTING_KEY = 'acting';

/** Test hook: forget the in-memory copy (a page reload does the same). */
export function resetAlertDismissalsForTests() {
  site = {};
  taps = null;
  demoTaps = [];
  viewOnly = false;
  seen = null;
  shown = null;
  lastX = 0;
}
