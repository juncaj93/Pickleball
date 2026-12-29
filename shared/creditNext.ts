// Zip 208 "Credit to next game" (Alex approved): the moment a player gets credit (a drop, a cancel, Finalize, a prize, credit added by hand, anything),
// it goes by itself onto the soonest unpaid game they are already in, and what is left over goes to the one after. server/creditNext.ts does it, and
// has the rules.

export const CREDIT_NEXT_GAME = { task: 'credit_next_game_on' } as const;

/** The kill switch (a variable nobody sets today: missing = allowed). Who gets it is Settings' call. */
export function creditNextGameAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}
