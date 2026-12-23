// Zip 184: History (and a player's past games) starts at about the last month; "Older" brings one more month each tap. Nothing is deleted
// and no money moves: games with anything unpaid, unconfirmed or unfinished are loaded and listed however old they are
// (server/repo.ts lookbackRead), and balances come from the credit ledger, which is always read whole.

/** How many days of past games load by default: a whole month with a little to spare. */
export const RECENT_DAYS = 35;

/** How many more days each "Older" tap brings. */
export const OLDER_DAYS = 31;

const DAY_MS = 86_400_000;

/** The oldest moment shown after `older` taps of "Older". */
export const historyCutoffMs = (nowMs: number, older = 0): number => nowMs - (RECENT_DAYS + OLDER_DAYS * older) * DAY_MS;

/** Is this past game on the list: recent enough, or still waiting on money or an answer (`pastOpen`, set by the server)? */
export const onHistoryList = (s: { endsAt: string; pastOpen?: true }, cutoffMs: number): boolean => s.pastOpen === true || Date.parse(s.endsAt) > cutoffMs;
