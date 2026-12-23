// Which text suggestion cards get an X. Where an X is kept (Zip 182: on the site, for all of the organizer's devices): alertDismiss.ts. Cards that
// need a decision or a money action never get an X.
import type { SuggestionKind } from './suggestions';

/**
 * Text suggestion cards that get an X: texts worth sending, nothing that costs money to ignore. A
 * payment reminder has no X (an unpaid seat is money); it goes when the seat is paid.
 */
export const DISMISSIBLE: ReadonlySet<SuggestionKind> = new Set(['need', 'checkin', 'final']);
