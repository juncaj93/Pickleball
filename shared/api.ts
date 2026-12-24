import type { LateFeeKind } from './lateFees';
import type { ActingRow } from './actingForOthers';
import type { AdminTournamentView, PlayerTournamentView, PlayerTournamentsView, TourAwardsView } from './tournament';
// Shapes of the JSON the API returns. Shared by server and browser.
import type { CreditReason } from './credit';
import type { GroupSettings } from './settings';
import type { VenueHoursConfig } from './bookingHours';
import type { AdminDecision, BookingStatus, SessionRecordStatus, SessionState } from './status';

export type RosterStatus = 'confirmed' | 'waitlisted' | 'withdrawn' | 'declined';
export type PaymentStatus = 'unpaid' | 'paid' | 'not_applicable';

/** A game priced from its own row of the game-length table (shared/gameLength.ts), with "Short games" on. */
export interface ShortGameInfo {
  minutes: number;
  /** The flat price everyone pays up front ($11 for 1.5 hours). */
  flatCents: number;
  /** The court cost when the booking has none entered ($36 for 1.5 hours). */
  courtCents: number;
}

export interface PlayerSessionView {
  id: string;
  startsAt: string;
  endsAt: string;
  canceled: boolean;
  /** Why the organizer canceled (up to 40 characters), or null. Only set for a canceled game. */
  cancelReason: string | null;
  /** Zip 14 "Game day card" (server/gameDay.ts): the court, 1 to 16. Only while the switch is on for this screen AND a court is set; missing otherwise. */
  court?: number;
  /** Zip 172: the second court of a 2-court game (1 to 16). Only with `court` (same switch) and only once both are set; missing otherwise. */
  court2?: number;
  /** Zip 172: 2 for a 2-court game (it seats 8: the price rule and the quiet "2 courts" label). Missing: 1 court (never shown). */
  courts?: 2;
  started: boolean;
  bookingStatus: BookingStatus;
  venueName: string | null;
  /** Zip 42 "Guest spot": a guest is its own entry right after its host, with `guestOf` (the host's name). No guest: exactly as before. */
  confirmed: { name: string; attendanceConfirmed: boolean; guestOf?: string }[];
  /** Spots left before the game is full. */
  openSpots: number;
  /** "5 in" (no cap since Zip 113, so never "full") */
  countText: string;
  /** Zip 76: the game holds the most it can (12, the database's limit): the card says "Full", no I'm in. */
  atLimit?: boolean;
  /** @deprecated Zip 113: always [], false and 'in', only for a page still open across the deploy (server/views.ts LEGACY_SESSION_FIELDS). */
  waitlist?: [];
  full?: false;
  joinAs?: 'in';
  /** US holiday on this date, e.g. "Thanksgiving". */
  holiday: string | null;
  courtState: 'opened' | 'not_opened' | null;
  /** A one-off game the organizer added, with its optional note. */
  extra: boolean;
  note: string | null;
  /** Inside the booking window (14 days by default), and when it opens. */
  bookingOpen: boolean;
  bookingOpensAt: string;
  /** Already played; only listed because this player still owes for it. */
  past: boolean;
  /** The organizer finalized who played: the final price each. */
  finalized: { playedCount: number; priceCents: number } | null;
  /** Only for a game priced from its own game-length row ("Short games" on, a 1.5 hour game; shared/gameLength.ts). Missing: a normal game at group.priceCents. */
  shortGame?: ShortGameInfo;
  confirmationOpen: boolean;
  /** The cancellation deadline. The page sends a drop at once when it is this close, so the 5-second Undo wait never changes how the drop counts. */
  dropCutoffAt: string;
  mine: null | {
    status: RosterStatus;
    attendanceConfirmed: boolean;
    /** @deprecated Zip 113: always null (an old page reads them). */
    waitlistPosition?: null;
    promotion?: null;
    /** Their price for this session ($14 until finalized, then the final price; null when nothing is owed). */
    shareCents: number | null;
    paymentStatus: PaymentStatus;
    /** They tapped "I paid" themselves. */
    selfPaid: boolean;
    /**
     * Zip 167: only while their own I paid is still unconfirmed and 5 minutes have not passed since the tap (and not for "Pays another way"):
     * the time their quiet "Didn't pay" link goes away. Missing: no link.
     */
    takeBackUntil?: string;
    /** Zip 169: their own I paid is unconfirmed (not "Pays another way"): the card says "Verifying payment" (the link only while `takeBackUntil` is set). */
    verifying?: true;
    /** When this sign-up started. A fresh "I'm in" after "I'm out" gets a new one. */
    signupAt: string;
    /** What they still owe for this session, after credit used on it (0 when paid). */
    oweCents: number;
    /**
     * Zip 49 (F-4): only on a seat whose own I paid (not confirmed yet) is LESS than the seat costs now (a host tapped I paid $14, then their
     * guest moved in): what they marked paid. `oweCents` is then the rest ("Paid $14 · $14 due").
     */
    claimCents?: number;
    /** Credit from their pot already used on this session. */
    /** What Drop out would give back right now: credit used on this seat (back to the pot) and cash paid toward it (becomes credit). */
    dropCreditCents: number;
    dropCashCents: number;
    /** An unconfirmed "I paid" a drop would leave for the organizer to confirm (it becomes credit only then). */
    dropClaimCents: number;
    /** Set by the player screen only (src/courtDisplay.ts): on standby for a court the venue has not given yet. */
    standby?: boolean;
    creditCents: number;
    /** Cash they paid toward this session before its price went up (a redo with fewer players). */
    paidEarlierCents: number;
    /** Paid in full with credit from their pot: shows "Paid with credit". */
    paidWithCredit: boolean;
    /** What "Use credit" would take off this session now: the smaller of their usable credit and what they owe. 0 hides the button. */
    useCreditCents: number;
    /**
     * LATE_FEES (shared/lateFees.ts): past the drop cutoff (10:00 PM the night before; the field kept its old name for pages already open) with the switch on for this screen.
     * `owes`: dropping now would leave the game short, so their $14 stays (or is owed) unless someone takes the spot.
     * `paid`: money is on the seat ("Your $14 stays on this game"). Missing: the drop works exactly as before.
     */
    /**
     * Zip 42 round 3, only for a host with a guest: `guestSpots`, how many spots dropping out now would leave the game short (0 to 2: the
     * dialog's wording); `removeOwes`, removing the guest alone would leave the game below 4 (the guest's share stays owed).
     */
    lateDrop?: { cancelByAt: string; owes: boolean; paid: boolean; feeCents: number; guestSpots?: number; removeOwes?: boolean; pairBackCents?: number };
    /** Zip 42 "Guest spot": this player's guest for this game (in or waiting) and one person's share. Missing: no guest. */
    guest?: { name: string; status: 'confirmed'; shareCents: number };
    /** Zip 179: every guest of theirs who is in (up to 3); `guest` above is the first, for a page opened before this. */
    guests?: { name: string; status: 'confirmed'; shareCents: number }[];
    /** Zip 42 round 3: a guest removed late whose spot is still owed on this seat until someone takes it. */
    guestOwed?: { name: string; cents: number; paid: boolean };
    /** Zip 179: every such spot. */
    guestsOwed?: { name: string; cents: number; paid: boolean }[];
    /** An open late fee on this seat (e.g. a game canceled late that the venue charged): what kind, and what is still owed. */
    /** priceCents: only for a late cancel with the fee split (LATE_FEE_SPLIT), what this seat's share is. */
    lateFee?: { kind: LateFeeKind; oweCents: number; priceCents?: number } | null;
    /** Money from this session that came back to them as credit (they dropped out, it was canceled, they did not play, or they paid more than the final price). 0 once they have no credit left. */
    creditBackCents: number;
  };
  /**
   * "Time may shift": the organizer moved this game's start after this player (who is in) agreed to a time.
   * `wasStartsAt` is the time they last agreed to. Null when there is nothing to ask (or TIME_SHIFT is off).
   */
  timeAsk: { wasStartsAt: string } | null;
}

/** One line of a player's credit history. */
export interface CreditEntryView {
  id: string;
  /** kept: money came back as credit. used: spent on a game. refunded: paid back by Venmo. */
  kind: 'kept' | 'used' | 'refunded';
  cents: number;
  sessionId: string | null;
  sessionStartsAt: string | null;
  at: string;
  /** Undone, or went back to the player. It no longer counts. */
  endedAt: string | null;
  endedReason: 'undone' | 'unmarked' | 'dropped' | 'canceled' | null;
  reason: CreditReason | null;
  playedCount: number | null;
  /** This money came back because a late fee was cleared: 'sub' (someone took their spot) or 'cleared' (the organizer cleared it). */
  lateFee?: 'sub' | 'cleared' | null;
  /** An organizer adjustment (reason 'adjusted'): why, and the pot right after it (admin screens). */
  note?: string;
  balanceAfterCents?: number;
  /** Zip 56, a tournament ticket (reason 'tournament'): the tournament's name, why its cash came back, and whether it was canceled. Missing on every other entry. */
  tournamentName?: string;
  tourWhy?: 'back' | 'off' | 'cancel' | 'unused' | 'champion' | 'second' | 'overachiever' | null;
  tourCanceled?: true;
}

/** A player's own credit (never anyone else's). */
export interface CreditView {
  /** The pot. */
  balanceCents: number;
  /** The pot minus a pending refund request: what "Use credit" can spend. */
  usableCents: number;
  /** A refund request waiting on the organizer. */
  pending: { id: string; cents: number; at: string } | null;
  /** Live entries, newest first. */
  history: CreditEntryView[];
}

/** Zip 16 (shared/afterGame.ts): one credit record Finalize wrote for this player (credit_ledger kind 'kept', reason 'finalized'). */
export interface AfterGameCredit {
  /** The ledger row's id. */
  id: string;
  sessionId: string;
  startsAt: string;
  /** The row's amount, as written, to the cent. */
  cents: number;
  /** The game's stored final price (sessions.final_price_cents), or null if it is not known. */
  finalPriceCents: number | null;
  playedCount: number | null;
  /** When the credit was given. */
  at: string;
  /**
   * Zip 182: the money of a player AND their guests came back. Each person's part, the player first (`name` null), always adding up to `cents`;
   * parts all null: who it was for is known, how it splits is not. Missing: no guest's money in it.
   */
  people?: { name: string | null; cents: number | null }[];
}

export interface GroupView {
  group: { name: string; timezone: string; venmoUrl: string | null; organizerName: string | null; /** Apple Pay / Zelle number for the Pay sheet; "" = none to show; missing = none (Zip 50: no built-in number). */ zelleNumber?: string; priceCents: number; maxPlayers: number; usualMinutes: number };
  players: { id: string; name: string }[];
  /** `paysAnotherWay` (Zip 166): this player is marked "Pays another way" (Zip 160); only sent when true. Their game cards keep I paid. */
  me: { id: string; name: string; paysAnotherWay?: boolean } | null;
  /** True when the organizer is looking through this player's eyes. */
  viewingAs: boolean;
  /** Zip 178: keys of the alerts this player closed with an X or Dismiss, on any phone (only while there are any). */
  dismissed?: string[];
  /** The moved-game notice is on for this screen (server/timeShift.ts). The court look does not depend on it. */
  timeShift?: boolean;
  /** The MOTION switch (server/motion.ts): the player screens animate. Visual only; false or missing means the screen looks exactly as it did. */
  motion?: boolean;
  /** "Ask for payment on every game" is on for this screen (server/payAlways.ts): Pay shows on games with no court booked too. False or missing: hidden there, as before. */
  payAlways?: boolean;
  /** "No Venmo? Pay Alex directly" is on for this screen (server/payNote.ts). False or missing: Pay behaves exactly as before. */
  payNote?: boolean;
  /** "Player screen small fixes, round 1" is on for this screen (server/playerFix1.ts): Pay and I paid on tonight's card, a roomier TONIGHT tag. False or missing: the screen looks exactly as before. */
  playerFix1?: boolean;
  /** "Pay sheet" is on for this screen (server/paySheet.ts): Pay opens a small sheet. False or missing: Pay behaves exactly as before. */
  paySheet?: boolean;
  /** "Instant taps" is on for this screen (server/instantTaps.ts): taps draw at once and save in the background. Missing: every tap works exactly as before. */
  instantTaps?: boolean;
  /** Zip 35 "Tap guard fix" is on for this screen (server/tapGuardFix.ts). Missing: the fast-tap guard is exactly as before. */
  tapGuardFix?: boolean;
  /** Zip 42 "Guest spot" is on for this screen (server/guestSpot.ts): a host sees "Remove guest" on their card. Missing: no guest buttons. */
  guestSpot?: boolean;
  /** "Home collapse" is on for this screen (server/homeCollapse.ts): Home shows this week and next week, later games behind one button. Missing: Home is exactly as before. */
  homeCollapse?: boolean;
  /** "Tonight glow" is on for this screen (server/zip7.ts): TONIGHT / TOMORROW tags and the badge glow. Missing: tiles are exactly as before. */
  tonightGlow?: boolean;
  /** "Color cleanup" is on for this screen (server/zip7.ts): the one color system. Missing: colors are exactly as before. */
  colorCleanup?: boolean;
  /** "Simpler player cards" is on for this screen (server/zip7.ts): no court status words or dot on player cards. Missing: cards are exactly as before. */
  playerCardsSimple?: boolean;
  /** "Short games" is on for this screen (server/zip9.ts): a 1.5 hour game carries its own price (`shortGame` on the game) and the calendar uses the real end. Missing: exactly as before. */
  shortGames?: boolean;
  /** "Card time and buttons" is on for this screen (server/zip9.ts): the time line under the date tile and the joined Calendar | Directions button. Missing: cards are exactly as before. */
  cardTimeButtons?: boolean;
  /** "Alert cards" is on for this screen (server/zip11.ts): one action-card look for every alert. Missing: exactly as before. */
  alertCards?: boolean;
  /** Zip 12 "Load games at once" (server/speed.ts): the plain site address asks for this answer together with its set-up check next time. Missing: as before. */
  directLoad?: boolean;
  /** Zip 12 "Show last screen at once" (server/speed.ts): this phone keeps a copy of what it shows (src/lastScreen.ts). Missing: nothing is kept, and an old copy is thrown away. */
  lastScreen?: boolean;
  /** "Seat dots" is on for this screen (server/seatDots.ts): every empty seat a dashed ring. Missing: exactly as before. */
  seatDots?: boolean;
  /** Zip 38 "Christmas skin", Everyone (shared/christmasSkin.ts): inside the window: the Christmas logo, the bubbles and the theme tap for every player. Missing: exactly as before. */
  christmasSkin?: true;
  /** Zip 38 "Christmas skin", Just me: only the organizer's own player gets this (the normal logo becomes the tap, the theme choice is kept on the server). Missing: exactly as before. */
  christmasSkinMe?: { on: boolean };
  /** Zip 37 "Home Screen tip" (shared/homeScreenTip.ts): this phone may show the Add to Home Screen card (the phone decides when). Missing: exactly as before. */
  homeScreenTip?: true;
  /**
   * Swap to Alex (Zip 13): this phone is signed in as the organizer (real PIN), the switch is on, and the page shows the organizer's own
   * name (Zip 18): the title "Alex" + swap icon goes to Admin. Missing for everyone else, and always in View as.
   */
  goToAdmin?: true;
  /**
   * Zip 121 auto-in (COURTRESERVE_SYNC on): only on the organizer's own player answer. He is in every game by himself, so his cards draw no
   * I'm in, Drop out or "You're in" (his one way out is the gear's "Out, keep court" on the organizer's Home). Absent for every other player.
   */
  autoIn?: true;
  /** Zip 14 "Game day card" is on for this screen (server/gameDay.ts): the game day card, court numbers on the games. Missing: exactly as before. */
  /** Preview only (shared/previewCalm.ts): hide the alert cards (?alerts=all shows them). Never on live. */
  previewCalm?: true;
  /** Zip 17, Unpaid nudge (shared/unpaidNudge.ts): only while on for this phone. The count comes from `owed`. */
  unpaidNudge?: { limit: number };
  gameDayCard?: true;
  /** Zip 14, PREVIEW ONLY (GAME_DAY_TEST): this phone asked to see the next game's date as today. Never on live. */
  gameDayTest?: true;
  /** Zip 16 "After-game cards" is on for this screen (server/afterGame.ts). Missing: exactly as before (no card, owe card as before). */
  afterGameCard?: true;
  /** Zip 16, only while on: this player's own credit back from Finalize in the last 7 days (the real ledger rows). */
  afterGame?: AfterGameCredit[];
  /**
   * Zip 31 "Extended time" (shared/extension.ts), only while on for this phone (off: not there, so the answer is exactly main's). Their
   * own shares of extra court time: what is owed in all, the game it rides on ("$17 due", the soonest coming game where they owe and Pay
   * shows; none: the alert only), and the shares for the alerts.
   */
  extension?: { owedCents: number; nextSessionId: string | null; shares: import('./extension').ExtShareView[] };
  /** Preview only (PREVIEW_CALM is set, previews only): the site is a preview, so ?as=Name may pick that name on this phone. Never on live. */
  preview?: true;
  /** "Late drops owe $14" is on for this screen (server/lateFees.ts). False or missing: drops work exactly as before. */
  lateFees?: boolean;
  /**
   * This player's own late fees that were cleared in the last 60 days (never anyone else's), for a notice they dismiss
   * on this phone: 'sub' someone took their spot, 'cleared' the organizer cleared it (or the game was canceled).
   * `creditCents`: what came back to them as credit (0 when they had not paid).
   */
  feeNotices?: {
    id: string;
    startsAt: string;
    why: 'sub' | 'cleared';
    creditCents: number;
    /** What the debt was when it is not group.priceCents: a 1.5 hour game with "Short games" on, a pair's $28, a split $11 (Zip 49). Missing: group.priceCents. */
    feeCents?: number;
    /** Zip 49: a sub took only this guest's spot (the host's own share may still be owed). */
    guest?: string;
  }[];
  /** Zip 51b "Money change note" (shared/moneyNote.ts): this player's notes still to show, oldest first. Only while on and only when there is one. */
  moneyNotes?: { id: string; kind: 'sub' | 'sub_one' | 'moved' | 'back_in'; text: string }[];
  /** Zip 85: tournament tickets this player owes after the organizer said Didn't pay on the night: one You owe card each (Pay, I paid). */
  ticketsOwed?: import('./tournament').OwedTicketView[];
  /** Zip 55 "Tournaments" (server/tournament.ts): the pinned ticket card. Only while the switch is on and the tournament is visible to this player
   *  (Everyone, or Only me on the organizer's own signed-in phone). Missing otherwise: a player gets nothing about an Only me tournament. */
  tournament?: PlayerTournamentView;
  /** Zip 183 (server/quick.ts): the Pickup tourney this player is in, from 30 minutes before it starts until the night is over. Left out: none. */
  quickTourney?: PlayerTournamentView;
  /** Zip 58: after a tournament ends: the winners ticker, the one-time congratulations card, and medals by name. Only while the switch is on and
   *  there is something to show (left out otherwise: the answer is exactly as before). */
  tourAwards?: TourAwardsView;
  now: string;
  sessions: PlayerSessionView[];
  /** Confirmed, unpaid sessions. `reminder` only once the session ended more than 24 hours ago. */
  owed: {
    sessionId: string;
    startsAt: string;
    endsAt: string;
    /** What they actually owe, after credit used on it. */
    amountCents: number;
    creditCents: number;
    /** The session was finalized at this price (owes the remainder, not the flat price). */
    finalized: boolean;
    reminder: boolean;
    /** When this sign-up started (see `mine.signupAt`). */
    signupAt: string;
    /** An open late fee (shared/lateFees.ts): "(late drop)", "(canceled late)" or "(did not play)" after the date. */
    lateFee?: LateFeeKind;
    /**
     * Zip 16 "After-game cards" (shared/afterGame.ts), only while on: this seat was paid at a lower price before Finalize (its cash is
     * held on the seat) and now owes the rest. The game's stored final price and how many played. Missing: exactly as before.
     */
    more?: { finalPriceCents: number; playedCount: number | null };
  }[];
  /**
   * What to pay now, for the card at the top of the screen: owed sessions
   * whose game day has reached 8:00 AM. Nothing before that.
   */
  payDue: GroupView['owed'];
  /** Their credit. Only their own. */
  credit: CreditView;
  /** The "did anything change?" code this data was read at (see server/stamp.ts). */
  version: string;
}

export interface AdminRosterEntry {
  playerId: string;
  name: string;
  phone: string | null;
  status: RosterStatus;
  claimedAt: string;
  confirmedAt: string | null;
  attendanceConfirmedAt: string | null;
  paymentStatus: PaymentStatus;
  /** The player marked it paid themselves; the organizer sees a "self-marked" tag. */
  selfPaid: boolean;
  paidAt: string | null;
  /** What they paid (cash plus credit used), as recorded when marked paid. */
  paymentAmountCents: number | null;
  /** Their price now: $14 until finalized, the final price if they played, null when nothing is owed. */
  shareCents: number | null;
  /** What they still owe right now (0 when paid or nothing owed). */
  owesCents: number;
  /** Zip 49: credit that came back from this seat's current payment while it stays paid (a late drop's "$14 back"). Missing: none. */
  trimBackCents?: number;
  /**
   * Zip 31 "Extended time", only while on: extra time owed that rides on THIS game (the player's "$17 due"); the row shows owesCents + this,
   * "incl. $3 extension", and its Mark paid takes both (sent as extCents). Not there: no extra time on this seat.
   */
  extCents?: number;
  /** @deprecated Zip 113: always null (an old organizer page reads them). */
  waitlistPosition?: null;
  promotionReason?: null;
  promotionNotifiedAt?: null;
  promotedAt: string | null;
  refundedAt: string | null;
  /** Dropped out after the day-before check-in opened. */
  lateDropAt: string | null;
  lateDropDoneAt: string | null;
  /** Credit from their pot used on this seat. */
  creditCents: number;
  /** Cash paid toward this seat before its price went up. */
  paidEarlierCents: number;
  /** Money from this seat that went back to them as credit, and why. */
  creditBackCents: number;
  creditBackReason: CreditReason | null;
  /** The seat's money as this screen shows it (shared/credit.ts moneySeen): sent back with Mark paid / Unmark. */
  moneySeen: string;
  /** What Remove would give back now: credit back to the pot, cash that becomes credit, an unconfirmed I paid that waits. */
  dropCreditCents: number;
  dropCashCents: number;
  dropClaimCents: number;
  /** Set once the game is finalized: did they play. */
  played: boolean | null;
  /** An open late fee on this seat (shared/lateFees.ts), paid or not. Null for everyone else. */
  lateFee?: { kind: LateFeeKind; paid: boolean; oweCents: number } | null;
  /**
   * This is the organizer. They pay the venue, not the other players, so
   * there is no share or credit here, and their paid mark means "Court paid".
   */
  isOrganizer: boolean;
  /** Zip 179: every guest on this seat (in, or a spot still owed), in the order added, up to 3. Missing: no guest. */
  guests?: AdminGuest[];
  /** Zip 179: the host's own share, while a guest is in and the seat has a price: each person has their own paid line. */
  hostShare?: { shareCents: number; paid: boolean; owesCents: number };
  /** Zip 179: how many people's shares the seat's price is for. Only with a guest on the seat. */
  units?: number;
  /** Zip 42 "Guest spot": the first guest, for an organizer page opened before Zip 179. The screens read `guests`. */
  guest?: {
    name: string;
    status: 'confirmed' | 'late';
    /** Round 2: one person's share ($14), whether the guest's share is paid, whether the host's own share is paid. Only for a guest who is in. */
    shareCents?: number;
    paid?: boolean;
    hostPaid?: boolean;
    /** What each person's part of the seat still owes (they add up to what the seat owes): the rows show and request exactly these. */
    hostOwesCents?: number;
    guestOwesCents?: number;
    /** The guest played (after Finalize; false: did not). */
    played?: boolean | null;
    /** Zip 49: how many people's shares the seat's price is for (2 with the guest on it, 1 once the guest's share came off). */
    units?: number;
  };
}

/** One guest on a host's seat. The money fields: only while a guest is in and the seat has a price. */
export interface AdminGuest {
  name: string;
  status: 'confirmed' | 'late';
  /** One person's share, whether this guest's is paid, and what is left of it. */
  shareCents?: number;
  paid?: boolean;
  owesCents?: number;
  /** After Finalize: did they play. */
  played?: boolean;
  /** Added after Finalize (it can come off again without a Reopen). */
  after?: true;
}

/** Organizer only: the court row on a session's Who paid list. Never sent to players. */
export interface CourtDue {
  /** The full court cost for the session (the booking's cost, else the typical cost). */
  costCents: number;
  typicalCost: boolean;
  /** What the other players owe (or paid) for this session under the usual rules. */
  playersCoverCents: number;
  /** Court cost minus what players cover, never below $0. */
  yourShareCents: number;
  /** Players cover the whole court or more. */
  covered: boolean;
  /** The organizer paid the venue. */
  paid: boolean;
  paidAt: string | null;
}

export interface EligibleSubstitute {
  playerId: string;
  name: string;
  phone: string | null;
  source: 'regular' | 'substitute';
}

export interface AdminSessionView {
  id: string;
  startsAt: string;
  endsAt: string;
  /** Zip 14: the court number, 1 to 16, only while "Game day card" is on for this screen and a court is set (missing otherwise).
   *  (Not `court`: that is the court cost, below.) */
  courtNum?: number;
  /** Zip 172: the second court of a 2-court game (1 to 16), same switch as courtNum; missing when not set. */
  courtNum2?: number;
  /** Zip 172: 2 for a 2-court game (price and court cost for two courts). Missing: 1 court. */
  courts?: 2;
  status: SessionRecordStatus;
  bookingStatus: BookingStatus;
  venueName: string | null;
  venueBookingUrl: string | null;
  reservationReference: string | null;
  cancellationDeadlineAt: string | null;
  adminDecision: AdminDecision;
  decisionAt: string | null;
  canceledAt: string | null;
  canceledBy: string | null;
  /** Canceled late with the fee split (LATE_FEE_SPLIT): how many were in and what each person in owes. Null otherwise. */
  feeSplit?: { count: number; priceCents: number } | null;
  /** Only for a game priced from its own game-length row ("Short games" on, a 1.5 hour game). Missing: a normal game at Settings > Money. */
  shortGame?: ShortGameInfo;
  /** Why the organizer canceled (up to 40 characters), or null. */
  cancelReason: string | null;
  state: SessionState;
  roster: AdminRosterEntry[];
  /** Everyone in, the organizer's own seat and guests included (Zip 141: shared/autoIn.ts inHeads). */
  confirmedCount: number;
  /** Zip 141: auto-in is on and the organizer's own seat is the only one in. MONEY ONLY (no "Did you guys play?" ask, no Finalize, Hide from
   *  list allowed); every count still counts him. Absent otherwise. */
  soloOrganizer?: true;
  /** @deprecated Zip 113: always 0 (an old organizer page reads it). */
  waitlistCount?: 0;
  /** Other players only; the organizer is never counted. */
  paidCount: number;
  payableCount: number;
  /** The organizer's court row. Null when there is no court to pay for (canceled, or nobody in and not booked). */
  court: CourtDue | null;
  /** Organizer's private record of the court cost. Never sent to players. */
  courtCostCents: number | null;
  /** A canceled game the venue still charged for (answered Yes to "Were you charged?"): that amount counts as its court cost. */
  chargedCents: number | null;
  courtState: 'opened' | 'not_opened' | null;
  /** Moved from its usual time (rescheduled). */
  moved: boolean;
  /** The usual time it was moved from, when moved. */
  plannedStartsAt: string | null;
  /** A one-off game the organizer added, with its optional note. */
  extra: boolean;
  note: string | null;
  /** Zip 184: a past game still waiting on money or an answer (owed, unconfirmed, not finalized): History lists it however old. */
  pastOpen?: true;
  /** Zip 184: a past game with nobody in (only the organizer counts as nobody) and no money on it: History leaves it out. */
  emptyGame?: true;
  /** A canceled game the organizer removed from the player screen (server/hideGame.ts). Still shown on organizer screens. */
  hiddenFromPlayers?: boolean;
  /** "Money page rework": the organizer hid this game from their own Home and Money lists and from Totals (server/moneyRework.ts). */
  hiddenFromList?: boolean;
  /** Screen only, never sent by the server: a Finalize tap on this game is still saving (instant taps), so Money files it as finalized. */
  finalizing?: boolean;
  /** When the booking window opens (14 days before play by default). */
  bookingOpensAt: string;
  shownEarly: boolean;
  holiday: string | null;
  /** Organizer confirmed the venue keeps normal hours that day. */
  holidayHoursOk: boolean;
  /** Day-before and last-call cards are inside their windows (and not marked Done). */
  cards: { dayBefore: boolean; lastCall: boolean };
  /** The organizer finalized who played. `creditBackCents` is what finalizing gave back (not credit from drops before the game). */
  finalized: { at: string; playedCount: number; priceCents: number; creditBackCents: number; flatCents: number } | null;
  /** Over, not canceled, not finalized, and someone was in: shows the Finalize card. */
  needsFinalize: boolean;
  /** Zip 188 "Auto finalize" (server/autoFinalize.ts): an I paid waiting on a seat that dropped out, named on the Finalize card. Missing: nothing to say. */
  autoFinal?: string;
  /** Reopen is blocked because some credit from this game was already used or refunded: who. */
  reopenBlockedBy: string[];
  /** Reopen waits because a pending refund request is holding credit from this game: who. */
  reopenRequestedBy: string[];
  eligibleSubstitutes: EligibleSubstitute[];
  /**
   * "Time may shift": the start time changed after someone in agreed to one. Everyone in counts (the organizer as
   * confirmed); `waiting` is who has not said Still in to the current time yet. Null otherwise, or with TIME_SHIFT off.
   */
  timeCheck: { confirmedCount: number; inCount: number; waiting: { playerId: string; name: string; phone: string | null; wasStartsAt: string }[] } | null;
}

export interface AdminPlayer {
  id: string;
  name: string;
  phone: string | null;
  isRegular: boolean;
  isActive: boolean;
  canReceiveSubstituteInvites: boolean;
  sortOrder: number;
  /** Added their own name and the organizer hasn't reviewed them yet. */
  isNew: boolean;
  /** Organizer only: saved Venmo username (or "id:123") for refunds. Never sent to players. */
  venmo: string | null;
  /** Zip 160: "Pays another way" (Apple Pay, Zelle, cash): their I paid's Check card on Home shows at once. */
  paysAnotherWay?: boolean;
  /** Organizer only: how many times they dropped out late. */
  lateDrops: number;
  /** Organizer only: sessions they've played, ever. */
  played: number;
  /** Admin screens round 2 only: the organizer hid this name from the Players list and pickers (nothing else about them changed). */
  adminHidden?: boolean;
  /** Admin screens round 3 only: money they have paid for games they played, ever, in cents (the Players page "$108 spent"). */
  spentCents?: number;
  /** Players redo (Zip 13) only: games played this month (the same rule as `played`), for the one-line rows. */
  monthPlayed?: number;
}

/** Players redo (Zip 13): a player's details sheet, month and All time (GET /api/admin/players/:id/summary). Organizer only. */
export interface PlayerSummary {
  month: { label: string; played: number; spentCents: number };
  allTime: { played: number; spentCents: number };
  /** This is the organizer: Spent is Money Totals "Your cost so far" (membership + court - what players paid). */
  organizer: boolean;
  /** Zip 58 (picture 47): the TOURNAMENTS card (only while the switch is on and the player finished at least one tournament). */
  tournaments?: PlayerTournamentsView;
}

/** One line in History > Activity. */
export interface ActivityEntry {
  id: string;
  /** Who did it: a player's name, "organizer", or "organizer as Name". */
  actorLabel: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
  /** The session it was about, if any. */
  sessionStartsAt: string | null;
  /** Zip 30 "Acting for others" (only while on): where a tap made for someone else came from, "from Mitchel's phone" or "from a new phone". */
  from?: string;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  /** More, older entries exist (ask with ?before=<oldest createdAt>). */
  more: boolean;
}

export interface AuditEntry {
  id: string;
  sessionId: string | null;
  actorLabel: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

/** A player's refund request, for the organizer's Home card. */
export interface RefundRequestView {
  id: string;
  playerId: string;
  name: string;
  cents: number;
  createdAt: string;
  /** Organizer only: the player's saved Venmo, so the Refund button is addressed. */
  venmo: string | null;
  /** Zip 190: marked "Pays another way" (only sent when true): the card shows no Venmo button. */
  paysAnotherWay?: boolean;
}

/** Zip 121: Home's CourtReserve part (server/courtReserve.ts courtReserveHome). */
export interface CourtReserveView {
  cards: (import('./courtReserve').CrIssue & { title: string; sub: string; key: string })[];
  /** Zip 193: the times the read fixed by itself (the green cards). Missing: none. */
  fixed?: import('./courtReserve').CrFixed[];
  /** Zip 193: games at another time than their booking on purpose (no card): the calendar does not have their time. */
  offTime?: string[];
  /** Preview only: what the reads would have sent on Telegram (never sent). */
  wouldSend?: { text: string; at: string }[];
  /** Zip 131 round 4: the site holds a good copy of the calendar (a read went through), so it can answer "Is the court booked for the new time?". */
  read?: true;
}

/** Zip 185: one of the site's own Home cards. `sig`: its situation, for the X (alertDismissCore.ts). `file`: a download, with its button's word. */
export interface HouseCard {
  key: string;
  sig: string;
  tone: 'amber' | 'blue' | 'green';
  title: string;
  lines: string[];
  file?: string;
  button?: string;
}

export interface AdminDashboard {
  /** Signed in with the read-only organizer PIN (server/viewOnly.ts): every save is refused. Missing for the real PIN. */
  viewOnly?: true;
  /** The MOTION_ADMIN switch (server/motion.ts): the organizer screens animate. Visual only; false or missing means they look exactly as before. */
  motion?: boolean;
  /** The "did anything change?" stamp this load was drawn from (see /api/admin/version). */
  version: string;
  /** The moved-game notice is on for this screen: Confirmed x of y, Waiting on, the Edit game note (server/timeShift.ts). */
  timeShift?: boolean;
  /** Settings > "Moved-game notice for everyone" is on. */
  timeShiftForAll?: boolean;
  /** Settings > "Ask for payment on every game" is on (for everyone). */
  payAlwaysForAll?: boolean;
  /** The new organizer layout (History, Money, Home v2) is on for this screen (server/adminV2.ts). False or missing: the screens look exactly as before. */
  adminV2?: boolean;
  /** Settings > Feature switches > "New admin layout" is on (for everyone). */
  adminV2ForAll?: boolean;
  /** "Admin screens, round 2" (Home cards, Money, Players, History, header) is on for this screen (server/adminR2.ts). False or missing: the screens look exactly as before. */
  adminR2?: boolean;
  /** Settings > Feature switches > "Admin screens, round 2" is on (for everyone). */
  adminR2ForAll?: boolean;
  /** "Admin screens, round 3" (Edit game, Add game, Settings clean-up, Players layout) is on for this screen (server/adminR3.ts); it also needs round 2 on. False or missing: the screens look exactly as before. */
  adminR3?: boolean;
  /** Settings > Feature switches > "Admin screens, round 3" is on (for everyone). */
  adminR3ForAll?: boolean;
  /** "Late drops owe $14" is on for this screen (server/lateFees.ts): the cancel question asks "Did the venue waive the fee?". */
  lateFees?: boolean;
  /** Settings > Feature switches > "Late drops owe $14" is on (for everyone). */
  lateFeesForAll?: boolean;
  /** "Texts and alerts, round 2" is on for this screen (server/textsR2.ts): the new wording of the prefilled texts, no recipients on the check-in, the cancel sheet answering No. False or missing: everything reads and works as before. */
  textsR2?: boolean;
  /** Settings > Feature switches > "Texts and alerts, round 2" is on (for everyone). */
  textsR2ForAll?: boolean;
  /** Zip 123 "Alerts cleanup" (shared/alertsCleanup.ts) is on: the Settings row, the cancel card from the early warning, the tournament done and prizes cards. Missing: off. */
  alertsCleanup?: boolean;
  /** "Late-cancel fee split" for this screen (server/lateFeeSplit.ts; the switch alone: it also needs lateFees). Missing: off. */
  lateFeeSplit?: boolean;
  /** "Late-cancel fee split" is on for everyone (Settings > Feature switches). */
  lateFeeSplitForAll?: boolean;
  /** "Money page rework" is on for this screen (server/moneyRework.ts). False or missing: every screen looks and works exactly as before. */
  moneyRework?: boolean;
  /** Settings > Feature switches > "Money page rework" is on (for everyone). */
  moneyReworkForAll?: boolean;
  /** "Instant taps" is on for this screen (server/instantTaps.ts). Missing: every tap works exactly as before. */
  instantTaps?: boolean;
  /** Settings > Feature switches > "Instant taps" is on (for everyone). */
  instantTapsForAll?: boolean;
  /** "Adjust credit" is on for this screen (server/adjustCredit.ts). Missing: the Players sheet has no Adjust credit row. */
  adjustCredit?: boolean;
  /** Settings > Feature switches > "Adjust credit" is on (for everyone). */
  adjustCreditForAll?: boolean;
  /** Settings > Feature switches > "Home collapse" is on (for everyone). */
  homeCollapseForAll?: boolean;
  /** "Last call texts" is on for this screen (server/lastCall.ts): the Check-in and Need players words follow Alex's last call rules. Missing: the words are exactly as before. */
  lastCallTexts?: boolean;
  /** Settings > Feature switches > "Last call texts" is on (for everyone). */
  lastCallTextsForAll?: boolean;
  /** Zip 35 "Tap guard fix" is on for this screen (server/tapGuardFix.ts): the page ignores only a repeat tap on the same button, or a tap on another button when the first one went away. Missing: the guard is exactly as before. */
  tapGuardFix?: boolean;
  /** The Settings > Feature switches row for the Tap guard fix: on for every phone, player and organizer. */
  tapGuardFixForAll?: boolean;
  /** Zip 51b "Money change note" Settings row (server/moneyNote.ts). Missing: off. */
  moneyNoteForAll?: boolean;
  /** Zip 42 "Guest spot" is on for this screen (server/guestSpot.ts): "Add a guest" on the Players sheet. Missing: no guest buttons. */
  guestSpot?: boolean;
  /** The Settings > Feature switches row for Guest spot: on for every phone. */
  guestSpotForAll?: boolean;
  /** Zip 34 "Check-in pay line" is on for this screen (server/checkInPay.ts): the Check-in text carries a soft pay line while somebody signed up still owes. Missing: the words are exactly as before. */
  checkInPay?: boolean;
  /** The Settings > Feature switches row for the Check-in pay line: on for every organizer phone and the texted Telegram link. */
  checkInPayForAll?: boolean;
  /** "Tonight glow" is on for this screen / Settings > Feature switches > "Tonight glow" is on (for everyone). */
  tonightGlow?: boolean;
  tonightGlowForAll?: boolean;
  /** "Color cleanup" is on for this screen / Settings row is on (for everyone). */
  colorCleanup?: boolean;
  colorCleanupForAll?: boolean;
  /** "Simpler player cards" is on for this screen / Settings row is on (for everyone). */
  playerCardsSimple?: boolean;
  playerCardsSimpleForAll?: boolean;
  /** "Short games" is on for this screen (server/zip9.ts): 1.5 hour games are priced from their row, the heads-up and tag show. Missing: exactly as before. */
  shortGames?: boolean;
  /** Settings > Feature switches > "Short games" is on (for everyone). */
  shortGamesForAll?: boolean;
  /** Zip 24: the 2.5 and 3 hour length rows are priced (the Booking hours row is on for everyone), only while true. */
  longGames?: boolean;
  /** "Card time and buttons" is on for this screen / Settings row is on (for everyone). Player cards only. */
  cardTimeButtons?: boolean;
  cardTimeButtonsForAll?: boolean;

  /** "Alert cards" is on for this screen (server/zip11.ts) / Settings row is on (for everyone). Display only. */
  alertCards?: boolean;
  alertCardsForAll?: boolean;
  /** Zip 12: Settings > Feature switches > "Fewer database trips", "Load games at once", "Show last screen at once" (for everyone). */
  speedFewerQueriesForAll?: boolean;
  speedDirectLoadForAll?: boolean;
  speedLastScreenForAll?: boolean;
  /** Zip 12 step C "Instant admin" is on for this organizer phone (server/speed.ts): it keeps a copy of this answer (src/lastAdmin.ts). Missing: nothing kept, an old copy thrown away. */
  lastScreenAdmin?: boolean;
  /** Settings > Feature switches > "Instant admin" is on (for everyone). */
  speedLastScreenAdminForAll?: boolean;
  /** "Seat dots" is on for this screen / Settings row is on (for everyone). Display only. */
  seatDots?: boolean;
  seatDotsForAll?: boolean;
  /** Zip 13 (shared/zip13.ts), each only while on (off: the answer is exactly as before). The Players redo, its Settings row. */
  playersRedo?: true;
  playersRedoForAll?: true;
  /** With the Players redo on: the month the list counts "played" for ("NOV 2026"). */
  playersRedoMonth?: string;
  /** Swap to Alex: the title swap and Go to Admin, and its Settings row. */
  swapButton?: true;
  swapButtonForAll?: true;
  /** Undo on admin toasts (5 seconds, the save waits), and its Settings row. */
  adminUndo?: true;
  adminUndoForAll?: true;
  /** Zip 14 "Game day card" (shared/gameDay.ts), only while on (off: the answer is exactly as before): the Court row and map on Add game and
   *  Edit game, and the game's court on each AdminSessionView; and its Settings row. */
  gameDayCard?: true;
  gameDayCardForAll?: true;
  /** Zip 16 "After-game cards" (shared/afterGame.ts): its Settings row. */
  afterGameCardForAll?: true;
  /** Zip 38 "Christmas skin" (shared/christmasSkin.ts): its Settings row (Just me or Everyone), only while not off. */
  christmasSkinMode?: 'me' | 'all';
  /** Zip 55 "Tournaments": the switch is on for this phone (Create tournament in Settings > Schedule, the Home card). Missing: off. */
  tournaments?: true;
  /** Zip 55: the open tournament (signing up, or the date picked), only while the switch is on. Missing: none open, or off. */
  tournament?: AdminTournamentView;
  /** Zip 59: canceled tournaments the organizer hid (Settings > Advanced > Hidden tournaments, each with Restore). Only while Tournaments is on. */
  hiddenTournaments?: { id: string; name: string; finalDate: string | null; canceledAt: string | null }[];
  /** Zip 85: tournament tickets owed after a Didn't pay on the night, and an I paid waiting on one (Money's Tournament tickets card). */
  ticketsOwed?: import('./tournament').AdminOwedTicket[];
  /** Zip 95 (🎾95.level check): after a tournament ends, the players who played above their level, still to answer (the card at the top of Home). */
  levelCheck?: import('./levelCheck').AdminLevelCheck;
  /**
   * Zip 108 (🎾108.badges): Activity entries by anyone but the organizer since the last-seen time this phone sent (`?seen=`), 0 to 10 (10 =
   * "9+"), and that time back. Both missing when the call sent none (the phone's first open, or any other caller).
   */
  historyNew?: number;
  historySeen?: string;
  /** Zip 55: the Settings > Feature switches row is on (for everyone). Missing: off. */
  tournamentsForAll?: true;
  /** Zip 183 (server/quick.ts): Pickup tourney is on for this phone (the gear row on a game card), and the Settings row is on for everyone. */
  quickTourney?: true;
  quickTourneyForAll?: true;
  /** Zip 183: the Pickup tourneys being set up or played now (left out: none). */
  quick?: import('./quickTourney').AdminQuickView[];
  /** Zip 94: Settings > Feature switches > Early bird pricing is on for everyone (server/earlyBird.ts). */
  earlyBirdForAll?: true;
  /** Zip 130: Settings > Feature switches > Overachiever award is on for everyone. */
  overachieverForAll?: true;
  /** Zip 117: the EARLY_BIRD kill switch says off (Create shows no early rows; the server refuses them anyway). */
  earlyBirdKilled?: true;
  /** Zip 55, PREVIEW ONLY: this is a preview where the Tournament test page works (PREVIEW_CALM is set). Never on live. */
  tournamentTest?: true;
  /** Zip 37 "Home Screen tip" and "Game day text" (shared/homeScreenTip.ts, shared/gameDayText.ts): their Settings rows, only while on. */
  homeScreenTipForAll?: true;
  gameDayTextForAll?: true;
  /** Zip 23 "Totals refresh" (shared/totalsRefresh.ts), only while on (off: the answer is exactly as before): the new Money > Totals look; and its Settings row. */
  totalsRefresh?: true;
  totalsRefreshForAll?: true;
  /**
   * Zip 43 "Venue charge alert" (shared/venueAlert.ts), only while on (off: the answer is exactly as before): the amber "should have charged you" cards due
   * right now (oldest first, none marked paid), the two charge days for Settings > Money, and the Settings row's own flag.
   */
  venueAlert?: true;
  venueAlerts?: import('./venueAlert').VenueAlert[];
  venueDays?: import('./venueAlert').VenueDays;
  venueAlertForAll?: true;
  /** Zip 27 "Spent matches Totals" (shared/spentTotals.ts), only while on (off: the answer is exactly as before): Players "Spent" counted the way Totals counts; and its Settings row. */
  spentTotals?: true;
  spentTotalsForAll?: true;
  /** Zip 39 "Made cheaper after paying" (shared/cheaperFix.ts): its Settings row (the screens never read it; it changes only money moves). */
  cheaperFixForAll?: true;
  /** Zip 32 "Players sheet redo" (shared/playersSheetRedo.ts), only while on (off: the answer is exactly as before): the new Players sheet look; and its Settings row. */
  playersSheetRedo?: true;
  playersSheetRedoForAll?: true;
  /** Zip 30 "Acting for others" (shared/actingForOthers.ts), only while on (off: the answer is exactly as before): the Home card's rows (taps made for someone else, last 7 days, newest first); and its Settings row. */
  actingOthers?: ActingRow[];
  actingOthersForAll?: true;
  /** Zip 24 "Booking hours" (shared/bookingHours.ts), only while on (off: the answer is exactly as before): the tap-to-pick times on Add game and Edit game, the hours rule, and the Settings row. */
  bookingHours?: true;
  bookingHoursForAll?: true;
  /** Zip 15 "Second Chance" (shared/secondChance.ts), only while on (off: the answer is exactly as before): the Home cards, the Request
   *  buttons and the Edit sheet wording; and its Settings row. */
  secondChance?: {
    /** "Now" for these features (the real clock; a preview phone with ?noontest=on: noon on game day). */
    now: string;
    cards: import('./secondChance').ScCard[];
    /** Preview only: the Telegrams are a visible fake, shown on Home. */
    preview?: true;
    fakeTelegrams?: { at: string; sessionId: string; text: string }[];
    pretendNoon?: true;
  };
  secondChanceForAll?: true;
  /**
   * Zip 121 "CourtReserve sync" (shared/courtReserve.ts), only while on (off: the answer is exactly as before): the court alert cards due now,
   * and on a preview the visible fake of the Telegrams it would have sent. And its Settings row's flag.
   */
  courtReserve?: CourtReserveView;
  courtReserveForAll?: true;
  /** Zip 17: Settings > Feature switches > "Unpaid nudge" is on for everyone. */
  unpaidNudgeForAll?: true;
  /** Zip 31 "Extended time" (shared/extension.ts): the Settings row; the flag for this phone; and while on, every share still owed or waiting for a confirm. */
  extendedTimeForAll?: true;
  extendedTime?: true;
  extensionOwed?: { sessionId: string; startsAt: string; minutes: number; playerId: string; name: string; shareCents: number; owedCents: number; claimCents: number }[];
  /** Zip 21, Settings > Feature switches > "Error alerts" (shared/errorAlerts.ts): only while on. */
  errorAlertsForAll?: true;
  /** Preview only (shared/previewCalm.ts): admin Home shows only this zip's cards (?alerts=all shows every one). Never on live. */
  previewCalm?: true;
  /** Zip 172, preview only: the "down to 7" Telegrams a 2-court game would have sent (newest first, never sent). Never on live. */
  court2WouldSend?: { text: string; at: string }[];
  /** "Venmo request" is on for this screen (server/venmoRequest.ts). Missing: no request links anywhere. */
  venmoRequest?: boolean;
  /** Settings > Feature switches > "Venmo request" is on (for everyone). */
  venmoRequestForAll?: boolean;
  /** Zip 159: Settings > Feature switches > "Venmo auto-paid" is on (server/venmoAutoPaid.ts). */
  venmoAutoPaidForAll?: boolean;
  /** Settings > Feature switches > "Animations, players": the effective state for everyone (wrangler.toml MOTION, changed by the row). */
  motionPlayersForAll?: boolean;
  /** Settings > Feature switches > "Animations, organizer": the effective state for everyone (wrangler.toml MOTION_ADMIN, changed by the row). */
  motionAdminForAll?: boolean;
  /** Settings > Feature switches > "No Venmo? note" is on (for everyone). */
  payNoteForAll?: boolean;
  /** Settings > Feature switches > "Player screen fixes" is on (for everyone). */
  playerFix1ForAll?: boolean;
  /** Settings > Feature switches > "Pay sheet" is on (for everyone). */
  paySheetForAll?: boolean;
  group: {
    name: string;
    timezone: string;
    venmoUrl: string | null;
    organizerName: string | null;
    venueName: string | null;
    venueAddress: string | null;
    /** Settings > Money: the Apple Pay / Zelle number on the Pay sheet ("" = none shown). */
    zelleNumber?: string;
    firstSessionDate: string | null;
    settings: GroupSettings;
    /** What to send players: the plain site address when open, else the private link. */
    playerLink: string;
    /** The long private link; always works. */
    privateLink: string;
    openAccess: boolean;
    hasGroupWord: boolean;
    /** Zip 81: the venue hours (normal week, special entries), only while Booking hours is on. */
    venueHours?: VenueHoursConfig;
  };
  players: AdminPlayer[];
  /** The organizer's own player: first in the View as list. */
  organizerPlayerId?: string | null;
  sessions: AdminSessionView[];
  audit: AuditEntry[];
  /** Upcoming sessions hidden by the first session date, which the organizer can show. */
  hiddenSessions: { id: string; startsAt: string; endsAt: string }[];
  /** "Money page rework" only: the games the organizer hid from their own lists (Settings > Advanced > Hidden games, each with Restore). */
  hiddenGames?: { id: string; startsAt: string; label: string }[];
  /** "Money page rework" only: how many games Money lists in each month ("2026-11": 12), every month back to the first game. */
  gameMonthCounts?: Record<string, number>;
  /** Zip 184 (shared/history.ts): `since` = games ended after it are all here; `cutoff` = History lists back to it; `more` = older ones exist. */
  history?: { since: string; cutoff: string; more: boolean };
  /**
   * The credit pot per player who has any history: `balanceCents` is the pot, `reservedCents` is held
   * for a pending refund request, `refundCents` is what "Refund credit balance" pays back now, and every entry, oldest first.
   */
  creditLedger: { playerId: string; balanceCents: number; reservedCents: number; refundCents: number; entries: CreditEntryView[] }[];
  /** Refund requests waiting on the organizer, oldest first. */
  refundRequests: RefundRequestView[];
  /** Zip 160: every I paid still waiting with no Venmo email seen for it (shared/payCheck.ts); the page shows the due ones as Check cards. */
  payChecks?: import('./payCheck').PayCheck[];
  /** Zip 175: Venmo payments the site could not match, one card each (shared/venmoAutoPaid.ts). Missing: none, or Venmo auto-paid is off. */
  venmoCards?: import('./venmoAutoPaid').VenmoCard[];
  /** Zip 185: the site's own cards (server/house.ts): "Something looks off", "Monthly backup". Missing: none. */
  house?: HouseCard[];
  /** Zip 188 (server/autoFinalize.ts): games the clock finalized by itself where credit went back. Missing: none. */
  autoDone?: HouseCard[];
  /** Zip 188 "Auto finalize": its Settings row, only while on. */
  autoFinalizeForAll?: true;
  /** Zip 182: the Home cards closed with an X on any of the organizer's devices, "card#situation" (server/dismissals.ts). */
  alertsClosed?: string[];
  /** Unconfirmed "I paid" on a seat that left or a canceled game: the organizer decides (shared/credit.ts isPaymentClaim). */
  paymentClaims: { sessionId: string; startsAt: string; playerId: string; name: string; cents: number; why: 'dropped' | 'canceled' | 'not_played' }[];
  /** The organizer's own player record, once they have one (their name from Settings). */
  me: { id: string; name: string } | null;
  /** "Do this now" taps saved on the server, as "sessionId:mark". */
  taskMarks: string[];
  /** When each court was marked booked on the site, by session id (games booked before Nov 2026 have none). */
  courtBookedAt: Record<string, string>;
  /** Settings > Alerts: the switches and whether Telegram is set up. Never the token or chat ID. */
  alerts: {
    enabled: boolean;
    drop36: boolean;
    belowMin: boolean;
    refundRequests: boolean;
    /** Settings > Alerts > Smart alerts: the "Do this now" Telegram messages. */
    smartAlerts: boolean;
    connected: boolean;
    lastAt: string | null;
    lastOk: boolean | null;
    lastError: string | null;
  };
  now: string;
}

/** The organizer's private monthly money page. Never sent to players. */
/** Zip 76: one ended tournament on Money > Totals (all cents). */
export interface MonthTournament {
  id: string;
  name: string;
  /** "YYYY-MM-DD", the night. */
  date: string;
  ticketsCents: number;
  /** Tickets with money on them (the organizer's $0 seat is never one). */
  paid: number;
  courtCents: number;
  courts: number;
  minutes: number;
  prizeCents: number;
  /** ticketsCents - courtCents - prizeCents. */
  resultCents: number;
  /** Zip 116: the ticket price, for "9 x $18" on Money > Totals. */
  ticketCents?: number;
}

export interface MonthlyMoney {
  /** "2026-11" */
  month: string;
  /** "November 2026" */
  label: string;
  /** What the other players paid and the group kept, for finalized games this month. The organizer's own payment to the venue is never in here. */
  collectedCents: number;
  /** The full court cost of every session played. */
  courtCostCents: number;
  /** Credit still owed to players from this month's games (money that came back as credit and is not yet used or refunded). */
  creditsOwedCents: number;
  /** Paid by other players for games not finalized yet. Not in Collected until finalized. */
  heldCents: number;
  /** Collected minus court costs. Credit owed is money that was never collected, so it is not taken off. */
  netCents: number;
  /** Players paid more than the courts cost: the amount toward the membership. */
  surplusCents: number;
  /** Players paid less than the courts cost: what the organizer covered. */
  coveredCents: number;
  membershipCents: number;
  /** "Surplus: $14 toward the $30 membership" or "You covered $8 of the court costs" */
  bottomLine: string;
  sessions: {
    id: string;
    startsAt: string;
    endsAt: string;
    /**
     * played: finalized and counted. not_finalized: over, money still held. canceled / upcoming / not_played:
     * shown but not counted (a canceled game the venue charged for still counts its court cost).
     */
    state: 'played' | 'not_finalized' | 'canceled' | 'upcoming' | 'not_played';
    /** A canceled game the venue still charged for. */
    charged: boolean;
    collectedCents: number;
    courtCostCents: number;
    /** No cost entered on the session, so the typical cost was used. */
    typicalCost: boolean;
    /** Once finalized: how many played and the final price each. */
    playedCount: number | null;
    priceCents: number | null;
    /** Zip 31 "Extended time": a played game with extra time (already inside collectedCents and courtCostCents). */
    extraMinutes?: number;
    extraCostCents?: number;
    extraCollectedCents?: number;
  }[];
  /**
   * "Money page rework" only (server/money.ts): the two cards on the Totals tab. "So far" counts a game only once it is finalized, plus
   * canceled games the venue charged (`courtSessions` is that many courts); "projected" adds the booked games still coming up (and played games
   * not finalized yet), guessing 3 paying players a court for those; a settled game counts what So far collected. Your cost is what is left after the
   * players' share, never below $0, split into the court part and the membership part.
   */
  rework?: {
    courtSessions: number;
    courtCostCents: number;
    membershipCents: number;
    owedToVenueCents: number;
    collectedCents: number;
    yourCostCents: number;
    yourCostCourtCents: number;
    yourCostMembershipCents: number;
    projected: {
      courtCount: number;
      addedCourts: number;
      courtCostCents: number;
      membershipCents: number;
      totalCents: number;
      playersPayCents: number;
      /**
       * Zip 149: the part of courtCount, courtCostCents and playersPayCents that belongs to games not started yet. The Totals page counts
       * 70% of these on the Projected card. Missing from an older answer: nothing is scaled.
       */
      upcoming?: { games: number; courtCostCents: number; playersPayCents: number };
      yourCostCents: number;
      yourCostCourtCents: number;
      yourCostMembershipCents: number;
    };
    /**
     * Zip 76: each tournament whose night is in this month and that was ENDED (prizes final), while Tournaments is on for this phone. Its
     * result for the organizer: tickets in (credit and confirmed cash still on the tickets) minus the courts (the court rate x courts x the
     * final hours) minus the prize credit given out. Above 0 the organizer made money. Replaces Zip 56's "Tournament tickets" line.
     */
    tournaments?: MonthTournament[];
    /**
     * Zip 76: credit the organizer added by hand (Adjust credit) this month, minus credit taken away by hand, in cents. It is a cost in the
     * month it is given, so the credit spent later as "Players paid" balances. Missing when 0.
     */
    handCreditCents?: number;
    /**
     * Zip 116: every venue charge of the month (its membership, and the court charge for each of its game days and tournament nights) is marked
     * paid on the Venue charge alert's cards: Totals says "Paid to the venue". Missing when not (or the alert is off).
     */
    venuePaid?: true;
  };
}
