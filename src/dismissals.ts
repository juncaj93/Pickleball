// Zip 178: alerts closed with an X or Dismiss stay closed on every phone. The site keeps the list per player (it comes with the games answer);
// the phone's own memory is still kept as a fallback for when the site cannot be reached, and what it holds is sent up once.
import { useSyncExternalStore } from 'react';
import { api, demoOn, pretendMs, storageGet, storageSet, viewingAs } from './lib';

const PATH = '/api/me/alerts-dismiss';
/** Phone memories from before this shipped (and still written as the fallback): the storage key and the family it becomes on the site. */
const PHONE_LISTS = [
  ['pb_adjust_seen', 'adjust'],
  ['pb_format_alert_seen', 'format'],
  ['pb_after_game_seen', 'after'],
  ['pb_fee_notices_seen', 'fee'],
  ['pb_partner_seen', 'partner'],
  ['pb_tour_day_seen', 'day'],
] as const;
/** Keys this phone already knows are on the site, so they are never sent again (or under another name picked later). */
const SENT_KEY = 'pb_dismiss_sent';
const RETRY_MS = [2_000, 8_000];

let playerId = '';
let onSite = new Set<string>();
const thisVisit = new Set<string>();
let version = 0;
const listeners = new Set<() => void>();

function list(key: string): string[] {
  try {
    const v = JSON.parse(storageGet(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function markSent(keys: string[]) {
  if (keys.length) storageSet(SENT_KEY, JSON.stringify([...new Set([...list(SENT_KEY), ...keys])].slice(-600)));
}

/** The site's list for the player on screen. Called while drawing, so the cards below read it in the same pass. */
export function setSiteDismissals(id: string, keys: readonly string[] | undefined) {
  playerId = id;
  onSite = new Set(keys);
}

export const isDismissed = (key: string): boolean => onSite.has(key) || thisVisit.has(`${playerId}|${key}`);

/** The phone's own memory counts only on that player's own page: never in View as (another player's page on the organizer's phone). */
export const phoneMemory = (stored: string[]): string[] => (viewingAs() ? [] : stored);

/** Keep the phone's fallback memory: only on the player's own page, never for a demo tap. */
export function rememberOnPhone(storageKey: string, value: string) {
  if (!demoOn()) storageSet(storageKey, value);
}

export function useDismissals() {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}

/**
 * In "View as" every tap goes to the throwaway demo copy. An X is the one thing Alex wants on the real site too, under the player being
 * viewed (the server checks the organizer's sign-in). Never while pretending it's another time.
 */
export async function alsoForViewedPlayer(path: string, body: unknown): Promise<void> {
  const as = viewingAs();
  if (!as || pretendMs() !== null) return;
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-View-As': as },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    keepalive: true,
  });
  if (!res.ok) throw new Error(`not saved (${res.status})`);
}

async function save(keys: string[]) {
  const who = playerId;
  const as = viewingAs();
  const demo = demoOn();
  // The demo copy too (so the card stays gone while Alex looks around in it).
  if (demo) api('POST', PATH, { keys }).catch(() => {});
  if (pretendMs() !== null) return;
  for (let attempt = 0; ; attempt++) {
    try {
      if (as) await alsoForViewedPlayer(PATH, { keys });
      else {
        await api('POST', PATH, { keys }, { keepalive: true });
        markSent(keys);
      }
      return;
    } catch {
      // It keeps failing: the phone's own memory (already written) holds it, and the next visit sends it again.
      if (attempt >= RETRY_MS.length) return;
      await new Promise((r) => setTimeout(r, RETRY_MS[attempt]));
      // Another name picked, or View as started or ended meanwhile: never save it under somebody else.
      if (playerId !== who || viewingAs() !== as) return;
    }
  }
}

/** The X: the card goes at once; the save happens behind it. */
export function dismissOnSite(keys: string[]) {
  for (const k of keys) thisVisit.add(`${playerId}|${k}`);
  version++;
  listeners.forEach((l) => l());
  void save(keys);
}

/** On the player's own page: send up what this phone remembers and the site does not have yet (old dismissals, or a save that failed). */
export function sendPhoneMemory() {
  if (demoOn() || !playerId) return;
  const sent = new Set(list(SENT_KEY));
  const phone = PHONE_LISTS.flatMap(([key, family]) =>
    list(key)
      // The wheel's "already played" note is not an X.
      .filter((x) => !x.startsWith('spin:'))
      .map((x) => `${family}:${x}`),
  ).filter((k) => !sent.has(k) && k.length <= 200);
  markSent(phone.filter((k) => onSite.has(k)));
  const missing = phone.filter((k) => !onSite.has(k)).slice(0, 400);
  if (missing.length) void save(missing);
}
