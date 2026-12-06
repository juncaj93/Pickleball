// Small per-device memories for one-time moments. Every read and write is
// wrapped, so with storage blocked the page still works (the memory then lasts
// until the page is closed).

import type { CreditEntryView, PlayerSessionView } from '../shared/api';
import { MIN_PLAYERS } from '../shared/spots';

const CELEBRATED = 'pb_celebrated';
const CASHOUT_SEEN = 'pb_cashout_seen';
/** A cash out older than this is not news. */
const CASHOUT_FRESH_MS = 14 * 86_400_000;

const memory = new Map<string, string[]>();

function read(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) return v.filter((x) => typeof x === 'string');
    }
  } catch {
    /* blocked or broken: use the in-page memory */
  }
  return memory.get(key) ?? [];
}

function write(key: string, ids: string[]) {
  memory.set(key, ids);
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* blocked: the in-page memory still stops repeats until the page closes */
  }
}

export const celebratedIds = () => new Set(read(CELEBRATED));

export function rememberCelebrated(ids: Set<string>, keep?: Set<string>) {
  // Only games still on the schedule need remembering.
  write(CELEBRATED, [...ids].filter((id) => !keep || keep.has(id)));
}

/**
 * Zip 134 (Alex, Dec 6): "Game on!" and the ball burst belong ONLY to the one person whose own I'm in tap took the game from 3 to 4, on
 * their own phone, right then. Page loads, refreshes and live updates never celebrate: they only remember every game at 4 or more as
 * seen, so it can never celebrate later on this phone. The memory never forgets a game while it is on the schedule (a game that fell
 * back to 3 and is filled again does not celebrate twice). `now` is always empty; it stays for the callers' shape.
 */
export function planCelebration(sessions: PlayerSessionView[], celebrated: Set<string>): { now: PlayerSessionView[]; next: Set<string> } {
  const next = new Set(celebrated);
  for (const s of sessions) {
    if (s.canceled) continue;
    if (s.confirmed.length >= MIN_PLAYERS) next.add(s.id);
  }
  return { now: [], next };
}

/** My own I'm in tap: it celebrates when it made the 4th (3 in before it, now in), never in View as, never for a game already seen at 4. */
export function tapCelebrates(o: { id: string; before: number; result: string; viewAs: boolean; celebrated: Set<string> }): boolean {
  return !o.viewAs && o.result === 'confirmed' && o.before + 1 === MIN_PLAYERS && !o.celebrated.has(o.id);
}

export const cashOutSeen = () => new Set(read(CASHOUT_SEEN));

/** Cash outs the organizer marked sent that this device has not announced yet (newest last). */
export function planCashOut(history: CreditEntryView[], seen: Set<string>, nowMs: number): { show: CreditEntryView | null; next: Set<string> } {
  const fresh = history
    .filter((e) => e.kind === 'refunded' && !e.endedAt && !seen.has(e.id) && nowMs - Date.parse(e.at) < CASHOUT_FRESH_MS)
    .sort((a, b) => a.at.localeCompare(b.at));
  const next = new Set(seen);
  for (const e of fresh) next.add(e.id);
  return { show: fresh.length ? fresh[fresh.length - 1] : null, next };
}

export function rememberCashOuts(ids: Set<string>) {
  write(CASHOUT_SEEN, [...ids].slice(-40));
}
