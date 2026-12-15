// Zip 155: the X on admin Home alert cards: where a dismissal is kept (this phone's browser storage only: no server, no database, wrapped in
// try/catch so the page works without it). The rules are in alertDismissCore.ts.
import { useSyncExternalStore } from 'react';
import { storageGet, storageSet } from '../../lib';
import { type AlertDismissals, parseDismissals } from './alertDismissCore';

export const ALERT_DISMISS_KEY = 'pb_home_alert_dismissed';
/** Most dismissals kept (the oldest drop off): a handful of games at a time is all there ever is. */
const KEEP = 40;

let current: AlertDismissals | null = null;
const listeners = new Set<() => void>();
const read = (): AlertDismissals => (current ??= parseDismissals(storageGet(ALERT_DISMISS_KEY)));
const write = (next: AlertDismissals) => {
  const keys = Object.keys(next);
  const kept = keys.length > KEEP ? Object.fromEntries(keys.slice(keys.length - KEEP).map((k) => [k, next[k]])) : next;
  current = kept;
  storageSet(ALERT_DISMISS_KEY, JSON.stringify(kept)); // wrapped in try/catch: without storage the alert stays hidden for this visit only
  listeners.forEach((l) => l());
};

/** Hide this alert in this situation. Returns the way back (Undo). */
export function dismissAlert(key: string, sig: string): () => void {
  const before = read();
  const { [key]: _old, ...rest } = before;
  void _old;
  write({ ...rest, [key]: sig });
  return () => {
    const now = { ...read() };
    if (now[key] === sig) delete now[key];
    write(now);
  };
}

/** The dismissals on this phone; a card or the Home badge re-reads when one changes. */
export function useAlertDismissals(): AlertDismissals {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    read,
    read,
  );
}

/** Test hook: forget the in-memory copy so the next read goes back to storage (a page reload does the same). */
export function resetAlertDismissalsForTests() {
  current = null;
}

