// Zip 215 "New admin Home": the week cards with their buttons on a gray row under the open game, and the gear's menu as a sheet of tiles.
// Looks only: which games, taps and menu items there are does not change. Off = the Zip 197 cards and the old pop-up menu, exactly.

export const NEW_HOME = { task: 'new_home_on' } as const;

/** The phone-only test switch: the page sends this header when the phone opened /admin?newhome=on. */
export const NEW_HOME_HEADER = 'X-New-Home';

/** The kill switch (a variable nobody sets today: missing = allowed). Who gets it is Settings' call. */
export function newHomeAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** A cancel reason is at most this many letters (server/validate.ts cancelReason cuts to it; the boxes stop at it). */
export const CANCEL_NOTE_MAX = 40;
