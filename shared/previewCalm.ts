// Previews show only what the zip being built tests (Alex, Nov 8: "a preview shows only what that zip tests by default").
//
// PREVIEW_CALM = "on" exists ONLY in [env.preview.vars] (production never has it, so on live this does nothing at all). With it, the admin
// Home shows only the cards listed below and the player page hides its alert cards (pay card, Want in, moved game, credit notes, the
// good-news line, the cash-out question); the games themselves are all there. A phone opened once with ?alerts=all sees everything, as
// before (?alerts=calm goes back). Display only: nothing is saved or changed, every switch stays as it is.
// For the next zip: change ADMIN_CALM_SHOWS to that zip's cards.

export const PREVIEW_CALM = { header: 'X-Preview-Alerts', link: 'alerts', env: 'PREVIEW_CALM' } as const;

/** What the calm admin Home still shows (Zip 35: the Second Chance cards only; Zip 15 also showed the Mark paid card, which piled up unpaid rows). */
export const ADMIN_CALM_SHOWS = ['secondChance'] as const;
/** Zip 160: the calm admin Home also shows the Check cards ("Check Ryan's $14"), the zip's own cards (src/pages/Admin.tsx HomeTab). */

/**
 * Zip 133 (🎾133.guest): the calm Home also shows "Did you guys play?" and the Finalize card, but ONLY for the games the 133 stage made
 * (server/zip133Test.ts, ids starting with this), so the money walk-through is on Home and nothing else piles up.
 */
export const CALM_STAGE_GAMES = '00000133-';
/** Zip 141 (🎾141.needs-count): the calm player Home also shows the green "needs N more" banner, but ONLY for the 141 stage's Saturday game
 *  (server/zip141Test.ts), so Alex sees the fixed count with no ?alerts=all. Preview only (PREVIEW_CALM is never on live). */
export const calmShowsSuggestion = (id: string) => id.startsWith('00000141-');
export const calmStageGame = (id: string) => id.startsWith(CALM_STAGE_GAMES);
