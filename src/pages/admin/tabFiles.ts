// Zip 144 (🎾144.speed2): the organizer's Players, Money, History and Settings tabs are each their own file, fetched the first time the
// tab is opened, or quietly one after another once Home is drawn and the phone is idle. So the first open of /admin downloads only what
// Home needs. A tap on a tab whose file is not here yet keeps the current tab on screen until it lands (never an empty page); a file that
// fails to arrive shows the usual "Try again" in the tab (src/pages/Admin.tsx TabSlot).
// Their style rules are NOT split off: every tab's style file is still imported by src/pages/Admin.tsx, so the organizer style file and its
// order are exactly as before (Zip 144 compared the built file byte for byte with main's; tests/zip48-split.test.ts keeps the order rule for rule).
import type { ComponentType } from 'react';
import type { AdminCtx } from '../Admin';

export type LazyTab = 'players' | 'money' | 'history' | 'settings';
export type TabComponent = ComponentType<{ ctx: AdminCtx }>;

const FILES: Record<LazyTab, () => Promise<TabComponent>> = {
  players: () => import('./PlayersTab').then((m) => m.PlayersTab),
  money: () => import('./MoneyTab').then((m) => m.MoneyTab),
  history: () => import('./HistoryTab').then((m) => m.HistoryTab),
  settings: () => import('./SettingsTab').then((m) => m.SettingsTab),
};

/** The order the tabs are fetched in when the phone is idle: the bar's own order. */
export const PRELOAD_ORDER: LazyTab[] = ['players', 'money', 'history', 'settings'];

const got: Partial<Record<LazyTab, TabComponent>> = {};
const pending: Partial<Record<LazyTab, Promise<TabComponent>>> = {};

/** The tab's screen if its file is already here (drawn at once), else null. */
export const tabCode = (id: LazyTab): TabComponent | null => got[id] ?? null;

/** Brings in the tab's file. Calls share one fetch; a failed fetch is forgotten, so the next call tries again. */
export function loadTab(id: LazyTab): Promise<TabComponent> {
  const have = got[id];
  if (have) return Promise.resolve(have);
  let p = pending[id];
  if (!p) {
    p = FILES[id]().then(
      (c) => {
        got[id] = c;
        return c;
      },
      (err: unknown) => {
        delete pending[id];
        throw err;
      },
    );
    pending[id] = p;
  }
  return p;
}

let preloadAsked = false;
/** Once per page: after Home is drawn, when the phone is idle, fetch every tab's file, one after another, and what `then` asks for. Never on Data Saver. */
export function preloadTabsWhenIdle(then: () => Promise<unknown>): void {
  if (preloadAsked) return;
  preloadAsked = true;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;
  const idle = (fn: () => void) => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 2000 });
    else setTimeout(fn, 300);
  };
  idle(async () => {
    for (const id of PRELOAD_ORDER) {
      try {
        await loadTab(id);
      } catch {
        // Nothing shows: a tap on the tab tries again.
      }
    }
    // Zip 185: the Edit game form (onTap.tsx), so the first tap on Edit finds it here.
    await then().catch(() => undefined);
  });
}
