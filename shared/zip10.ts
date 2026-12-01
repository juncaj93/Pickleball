// Zip 10 (Nov 2026) "Card cleanup", on for everyone for good since Zip 113 (no switch, no kill switch, no test link):
//  - Cards (player and organizer): no "3 of 4 in" count text, only the pickleball circles on one row, then a small people icon and the
//    names. Later games (beyond next week) are a smaller tinted card with the same slots. Card content is vertically centered to the tile.
//  - No waitlist and no Max players cap: anyone can join. The one limit is the database's own: 12 in one game (a trigger from migration
//    0013; lifting it is a schema change). A 13th tap gets a plain refusal, never a waitlist. The organizer's court switch
//    "Not booked | Booked" is unrelated (Zip 86 removed the court Waitlist).

import { MAX_PLAYERS_LIMIT } from './spots';

/** The refusal a 13th tap gets (the database holds 12). Never the word "waitlist". Zip 76: the organizer's own name. */
export const dbLimitMessage = (org: string | null): string => `${MAX_PLAYERS_LIMIT} is the most one game can hold right now.${org ? ` Ask ${org}.` : ''}`;
/** The organizer's own screens (and the default before the player's route puts the name in). */
export const DB_LIMIT_MESSAGE = dbLimitMessage(null);
