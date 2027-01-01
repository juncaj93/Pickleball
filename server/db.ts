// The slice of Cloudflare D1's API this app uses. The production binding
// satisfies it directly; tests and local dev use a node:sqlite adapter.

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  meta: { changes: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  /** Runs all statements in one transaction; any failure rolls back all of them. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

export interface Env {
  DB: D1Database;
  /** One-time secret the organizer types into the setup page. */
  SETUP_TOKEN?: string;
  /** The public site address, e.g. https://pickleball.juncaj.net. Falls back to whatever address was used. */
  SITE_URL?: string;
  /**
   * Set only by the organizer's in-browser demo copy (src/demo/sandbox.ts),
   * never on Cloudflare: there, taps in "View as" really run, on a throwaway
   * copy of the data that lives in that browser tab.
   */
  SANDBOX?: boolean;
  /** Cloudflare secrets for the organizer's Telegram alerts. Never sent to a browser. */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  /** Shared with the cron Worker (worker/cron.ts): only a caller that knows it can run the 5-minute alert tick. */
  CRON_SECRET?: string;
  /** "on": night-before alerts link to the direct text page (/go/...). Anything else: the admin link. A wrangler.toml var. */
  GO_LINKS?: string;
  /** "Motion" (animations on the player screens): "on" for everyone; anything else is dark, except a phone with the private test switch. A wrangler.toml var. */
  MOTION?: string;
  /** "Motion" on the organizer screens: "on" switches it on; anything else is dark, except a phone with the private test switch. A wrangler.toml var. */
  MOTION_ADMIN?: string;
  /** "Ask for payment on every game": the kill switch, allowed unless "off". Who sees it: Settings, ?payalways=on, the demo (server/payAlways.ts). A wrangler.toml var. */
  PAY_ALWAYS?: string;
  /** "No Venmo? Pay Alex directly" note: the kill switch, allowed unless "off". Who sees it: Settings > Feature switches, ?paynote=on (server/payNote.ts). A wrangler.toml var. */
  PAY_NOTE?: string;
  /** Zip 204 "Deadline notes" (server/deadlineNote.ts): "off" hides the note whatever the Settings row says. Missing: allowed. No wrangler.toml line. */
  DEADLINE_NOTES?: string;
  /** Zip 215 "New admin Home" (server/newHome.ts): "off" keeps the old look whatever the Settings row says. Missing: allowed. No wrangler.toml line. */
  NEW_HOME?: string;
  /** "off" switches Zip 208's "Credit to next game" off for good (missing = allowed; the Settings row decides). */
  CREDIT_NEXT_GAME?: string;
  /** "Pay sheet" (Pay opens a small bottom sheet): the kill switch, allowed unless "off". Who sees it: Settings > Feature switches, ?paysheet=on (server/paySheet.ts). A wrangler.toml var. */
  PAY_SHEET?: string;
  /** "Late drops owe $14": the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?latefees=on (server/lateFees.ts). A wrangler.toml var. Changes money. */
  LATE_FEES?: string;
  /** "Late-cancel fee split" (a fee-kept cancel inside 12 hours with 5 or more in prices like a played game): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?latefeesplit=on (server/lateFeeSplit.ts). A wrangler.toml var. */
  LATE_FEE_SPLIT?: string;
  /** "Money page rework" (the reworked Money page, Hide from list, Edit charge, cancel sheet default, tidier Feature switches and History): the kill switch, allowed unless "off". Who sees it: Settings > Feature switches, /admin?moneyrework=on (server/moneyRework.ts). A wrangler.toml var. */
  MONEY_REWORK?: string;
  /** "Adjust credit" (the organizer adds or removes credit on a player by hand, with a reason): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?adjustcredit=on (server/adjustCredit.ts). A wrangler.toml var. */
  ADJUST_CREDIT?: string;
  /** "Venmo request" (a Venmo request link per person who owes, organizer screens): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?venmorequest=on (server/venmoRequest.ts). A wrangler.toml var. */
  VENMO_REQUEST?: string;
  /** Zip 159 "Venmo auto-paid": the kill switch, allowed unless "off" (off: Venmo emails are still recorded, nothing is ever marked). Who gets it:
   *  Settings > Feature switches (server/venmoAutoPaid.ts). A wrangler.toml var. */
  VENMO_AUTO_PAID?: string;
  /** Zip 159: shared with the Venmo mail Worker (worker-mail/): only a caller that knows it can hand the site a Venmo email's facts. A secret. */
  VENMO_MAIL_SECRET?: string;
  /** Zip 217: shared with the Google script that saves the monthly backup to Alex's Drive (scripts/drive-backup.gs). It opens the whole backup file. A secret; missing = off. */
  BACKUP_SECRET?: string;
  /** "Short games" (Zip 9, 1.5 hour games priced from shared/gameLength.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?shortgames=on (server/zip9.ts). CHANGES MONEY for 1.5 hour games. */
  SHORT_GAMES?: string;
  /** Zip 12 "Fewer database trips" (server/speed.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?fewerqueries=on. Changes how the server reads, never what it answers. */
  SPEED_FEWER_QUERIES?: string;
  /** Zip 16 "After-game cards" (shared/afterGame.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?aftergame=on. Display only. */
  AFTER_GAME_CARD?: string;
  /** Zip 23 "Totals refresh" (shared/totalsRefresh.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?totalsrefresh=on. Display only. */
  TOTALS_REFRESH?: string;
  /** Zip 43 "Venue charge alert" (shared/venueAlert.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?venuealert=on. Display only. */
  VENUE_ALERT?: string;
  /** Zip 27 "Spent matches Totals" (shared/spentTotals.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?spenttotals=on. Display only. */
  SPENT_TOTALS?: string;
  /** Zip 39 "Made cheaper after paying" (shared/cheaperFix.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?cheaperfix=on (organizer phone only). Moves money. */
  CHEAPER_FIX?: string;
  /** Zip 42 "Guest spot" (shared/guestSpot.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?guestspot=on. */
  GUEST_SPOT?: string;
  /** Zip 42, previews only (never production): the preview shows Guest spot whatever its shared database's Settings row says. */
  GUEST_SPOT_PREVIEW?: string;
  /** Zip 55 "Tournaments" (shared/tournament.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?tournaments=on. */
  TOURNAMENTS?: string;
  /** Zip 94 "Early bird pricing": kill switch only (no wrangler.toml line, Zip 45: missing = allowed; "off" forbids it). */
  EARLY_BIRD?: string;
  /** Zip 183 "Pickup tourney": kill switch only (no wrangler.toml line, Zip 45: missing = allowed; "off" forbids it). */
  QUICK_TOURNEY?: string;
  /** Zip 188 "Auto finalize" (shared/autoFinalize.ts): "off" stops it whatever the Settings row says. Missing: allowed. */
  AUTO_FINALIZE?: string;
  /** Zip 34 "Check-in pay line" (shared/checkInPay.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?checkinpay=on. Words only. */
  CHECKIN_PAY_LINE?: string;
  /** Zip 30 "Acting for others" (shared/actingForOthers.ts): the kill switch, allowed unless "off" ("off" also stops recording phone codes). Who sees it: Settings > Feature switches, /admin?actingothers=on. Organizer only, look only. */
  ACTING_FOR_OTHERS?: string;
  /** Zip 30, preview only ([env.preview.vars], never production): "on" shows Acting for others on that preview even if a re-seed dropped its Settings row. */
  ACTING_FOR_OTHERS_PREVIEW?: string;
  /** Zip 24 "Booking hours" (shared/bookingHours.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?bookinghours=on. Refuses a game outside the venue hours; no other effect. */
  BOOKING_HOURS?: string;
  /** Zip 14, PREVIEW ONLY: "on" lets a phone with ?gamedaytest=on see the next game as if it were today. Only [env.preview.vars] has it; never production. */
  GAME_DAY_TEST?: string;
  /** Zip 15 "Second Chance" (shared/secondChance.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, /admin?secondchance=on. */
  SECOND_CHANCE?: string;
  /** Zip 15, PREVIEW ONLY: "on" lets a phone with ?noontest=on pretend it is noon on game day (these features only) and makes the two Telegrams a visible fake. Only [env.preview.vars] has it; never production. */
  SECOND_CHANCE_TEST?: string;
  /** Zip 17 "Unpaid nudge" (shared/unpaidNudge.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?nudge=on. Refuses a player's own sign-up at 3 unpaid games. */
  UNPAID_NUDGE?: string;
  /** Zip 31 "Extended time" (shared/extension.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?extendedtime=on. Moves money. */
  EXTENDED_TIME?: string;
  /** Zip 31, preview only ([env.preview.vars], never [vars]): "on" shows Extended time on this preview whatever the shared fake database's row says. */
  EXTENDED_TIME_PREVIEW?: string;
  /** Zip 38 "Christmas skin" (shared/christmasSkin.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches > Christmas skin (Off, Just me, Everyone). Look only. */
  CHRISTMAS_SKIN?: string;
  /** Zip 38, preview only ([env.preview.vars], never [vars]): "on" shows the skin on this preview (inside the window) and lets ?xmasdate=YYYY-MM-DD pretend today. */
  CHRISTMAS_SKIN_PREVIEW?: string;
  /** Zip 37 "Home Screen tip" (shared/homeScreenTip.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches, ?homescreentip=on. Look only. */
  HOME_SCREEN_TIP?: string;
  /** Zip 37, preview only ([env.preview.vars], never [vars]): "on" shows the Home Screen tip on this preview whatever the shared fake database's row says. */
  HOME_SCREEN_TIP_PREVIEW?: string;
  /** Zip 37 "Game day text" (shared/gameDayText.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches (the clock's Telegram has no phone, so no private link). */
  GAME_DAY_TEXT?: string;
  /** Zip 37, preview only ([env.preview.vars], never [vars]): "on" turns Game day text on for this preview and lets /gt/preview open the next game's text page. */
  GAME_DAY_TEXT_PREVIEW?: string;
  /** Zip 21 "Error alerts" (shared/errorAlerts.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches (Alex's Telegram only). */
  ERROR_ALERTS?: string;
  /** Zip 21: the error box (worker/box.ts, a Durable Object in the Worker pickleball-error-box): what the error alerts remember. Missing = no error alerts. */
  ERROR_BOX?: import('./errorAlerts').ErrorBoxNamespace;
  /** PREVIEW ONLY (shared/previewCalm.ts): "on" shows only the zip's own cards by default (?alerts=all shows everything). Never production. */
  PREVIEW_CALM?: string;
  /**
   * The read-only organizer PIN (Cloudflare secret, never in git): signs in to every organizer screen with every save refused.
   * Missing or not 6 to 12 digits = off (server/viewOnly.ts).
   */
  ORGANIZER_READONLY_PIN?: string;
  /** Tests only: a stand-in for fetch, so no real message is ever sent. */
  TELEGRAM_FETCH?: typeof fetch;
  /** Zip 121 "CourtReserve sync" (shared/courtReserve.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches. */
  COURTRESERVE_SYNC?: string;
  /** Zip 123 "Alerts cleanup" (shared/alertsCleanup.ts): the kill switch, allowed unless "off". Who gets it: Settings > Feature switches. */
  ALERTS_CLEANUP?: string;
  /**
   * Zip 121: Alex's read-only CourtReserve calendar link (a Cloudflare secret, production and preview). Read on the server only; never
   * printed, logged, stored, sent to a phone or put in a report. A preview (PREVIEW_CALM on) never reads it.
   */
  COURTRESERVE_FEED_URL?: string;
  /** Tests only: a stand-in for fetch when the feed is read. */
  COURTRESERVE_FETCH?: typeof fetch;
}

/** True when a write was rejected by one of the schema's RAISE(ABORT, ...) triggers. */
export function isTriggerError(err: unknown, code: 'session_full' | 'session_canceled'): boolean {
  return err instanceof Error && err.message.includes(code);
}
