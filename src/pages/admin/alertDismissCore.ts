// Zip 155: the pure rules of the X on admin Home alert cards (no React, no storage: tests and the Home badge use them).
// A dismissed alert stays gone (Zip 182: on every device of the organizer's) until something new makes it a different alert. Each alert has a key (its kind and game) and a
// signature (the people or the time it is about); a dismissal stores the signature it was dismissed in, and the card shows again whenever the
// signature differs. Cards that put money or a game at risk right now never get an X.
/** Alert key to the signature it was dismissed in. */
export type AlertDismissals = Record<string, string>;

/** "Tue game: who hasn't paid": the game. */
export const owedAlertKey = (sessionId: string): string => `owed:${sessionId}`;
/** The people who haven't paid, and the game's start: a second person stopping paying, or a moved game, is a different alert. */
export const owedAlertSig = (startsAt: string, playerIds: string[]): string => `${startsAt}|${[...playerIds].sort().join(',')}`;
/** "3 of 4 confirmed, Text Matt" on a game's card. */
export const confirmAlertKey = (sessionId: string): string => `confirm:${sessionId}`;
/** The game's start (a different time change) and who is still waiting to confirm. */
export const confirmAlertSig = (startsAt: string, waitingIds: string[]): string => `${startsAt}|${[...waitingIds].sort().join(',')}`;

export function isAlertDismissed(d: AlertDismissals, key: string, sig: string): boolean {
  const was = d[cardKey(key)];
  return was !== undefined && (was === sig || was === tokenOf(sig));
}

// ---------- Zip 182: as the site keeps them (server/dismissals.ts): "card#token" ----------

/** A short stand-in for a long text (64 bits): the site never needs the words, only whether they changed. (No 10 digit number in here: the
 *  privacy test reads one as a phone number.) */
function hash(text: string): string {
  let a = 7;
  let b = 13;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 374761393);
    b = Math.imul(b ^ c, 668265263);
    a ^= a >>> 15;
    b ^= b >>> 13;
  }
  a = Math.imul(a ^ (b >>> 16), 668265263);
  b = Math.imul(b ^ (a >>> 13), 374761393);
  return ((a ^ (a >>> 16)) >>> 0).toString(36) + ((b ^ (b >>> 15)) >>> 0).toString(36);
}
/** A card's situation as the site keeps it. A time stays readable ("Acting for others" compares it). */
export const tokenOf = (sig: string): string => (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(sig) ? sig : `h${hash(sig)}`);
/** A card's name as the site keeps it (a tournament card names every game it is about: shortened). */
export const cardKey = (key: string): string => (/^[^#*]{1,120}$/.test(key) ? key : `${key.replace(/[#*]/g, ' ').slice(0, 60)}~${hash(key)}`);

/** The site's list ("card#token") as a map. */
export function closedMap(list: readonly string[] | undefined): AlertDismissals {
  const out: AlertDismissals = {};
  for (const x of list ?? []) {
    const i = x.indexOf('#');
    if (i > 0) out[x.slice(0, i)] = x.slice(i + 1);
  }
  return out;
}

/** The closed cards of one kind (keys starting with `prefix`) that are gone now or about something else: forgotten, so the card can come back. */
export function outdated(d: AlertDismissals, prefix: string, cards: { key: string; token: string }[]): { key: string; token: string }[] {
  const live = new Map(cards.map((c) => [cardKey(c.key), c.token]));
  return Object.entries(d)
    .filter(([key]) => key.startsWith(prefix) && !(live.has(key) && isAlertDismissed(d, key, live.get(key)!)))
    .map(([key, token]) => ({ key, token }));
}

export function parseDismissals(raw: string | null): AlertDismissals {
  try {
    const v = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, s]) => typeof s === 'string')) as AlertDismissals;
  } catch {
    return {};
  }
}

/** For the Home tab's red number: the money cards (who hasn't paid), per game, that this phone dismissed in their current situation. */
export function owedGroupsDismissed(rows: { session: { id: string; startsAt: string }; playerId: string }[], dismissed: AlertDismissals): boolean {
  const byGame = new Map<string, { startsAt: string; ids: string[] }>();
  for (const r of rows) {
    const g = byGame.get(r.session.id) ?? { startsAt: r.session.startsAt, ids: [] };
    g.ids.push(r.playerId);
    byGame.set(r.session.id, g);
  }
  if (byGame.size === 0) return false;
  return [...byGame].every(([id, g]) => isAlertDismissed(dismissed, owedAlertKey(id), owedAlertSig(g.startsAt, g.ids)));
}
