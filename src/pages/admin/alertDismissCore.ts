// Zip 155: the pure rules of the X on admin Home alert cards (no React, no storage: tests and the Home badge use them).
// A dismissed alert stays gone on THIS phone until something new makes it a different alert. Each alert has a key (its kind and game) and a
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

export const isAlertDismissed = (d: AlertDismissals, key: string, sig: string): boolean => d[key] === sig;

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
