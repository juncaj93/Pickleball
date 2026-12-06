// Zip 90 (🎾90.prize reveal): the prize card's words and cards (pictures 1 to 6), shared by the card (src/TourAwards.tsx) and its tests.
import type { CongratsView } from './tournament';

/** Which header piece a prize card lands on. */
export type PrizeKind = 'medal' | 'credit' | 'over';
/** Where that piece stands on this phone: 'masked' (held back), 'arriving' (the header makes room for it, still hidden), 'landed'. */
export type PrizePhase = 'masked' | 'arriving' | 'landed';

/** The lime caps line and the one-line title. */
export function prizeWords(c: CongratsView): { kicker: string; title: string } {
  // Zip 130 round 3: the Overachiever only (no 1st or 2nd place prize).
  if (c.award === 'over') return { kicker: `${c.tournament} overachiever`, title: 'Congrats, Overachiever!' };
  if (c.award === 'second') return { kicker: `${c.tournament} runner-up`, title: 'Congrats on 2nd place!' };
  if (c.format === 'doubles') return { kicker: `${c.tournament} champions`, title: c.partner ? `Congrats, you and ${c.partner} won!` : 'Congrats, you won!' };
  return { kicker: `${c.tournament} champion`, title: 'Congrats, you won!' };
}

/** The prize cards: the gold medal (1st place only), then the credit (only when the award has credit), then the Overachiever's credit (Zip 130
 *  round 3: one more card in the same stack, "prize 3 of 3"). */
export const prizeKinds = (c: CongratsView): PrizeKind[] => [
  ...(c.medal ? (['medal'] as const) : []),
  ...(c.creditCents > 0 ? (['credit'] as const) : []),
  ...((c.overCents ?? 0) > 0 ? (['over'] as const) : []),
];
