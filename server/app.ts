import { up } from './up';
import { setPaysAnotherWay } from './payCheck';
import * as admin from './admin';
import * as venueHours from './venueHours';
import { monthlyMoney } from './money';
import { type Ctx, makeCtx } from './context';
import type { Env } from './db';
import { HttpError, json, readJson } from './http';
import * as player from './player';
import * as guest from './guestActions';
import * as playersRedo from './playersRedo';
import * as tournament from './tournament';
import * as tickets from './tournamentTickets';
import * as earlyBird from './earlyBird';
import * as quick from './quick';
import { poolsLook, tournamentTestStage } from './tournamentTest';
import * as tournamentDay from './tournamentDay';
import * as partner from './partner';
import * as tournamentEnd from './tournamentEnd';
import * as overachiever from './overachiever';
import { tournamentHistoryDetail } from './tournamentHistory';
import * as downgrade from './tournamentDowngrade';
import { saveLevelCheck, saveRec } from './levelCheck';
import { refundCreditBalance, resolveRefundRequest } from './creditActions';
import { finalizeSession, reopenFinalize } from './finalize';
import { holdAutoFinalize, setAutoFinalizeSwitch } from './autoFinalize';
import { enterGroupWord, runSetup, setupStatus } from './setup';
import { requireAdmin } from './auth';
import { demoExtras } from './zip18';
import { PRETEND_HEADER, parsePretend, readOnly } from './pretend';
import * as alerts from './alerts';
import * as tasks from './tasks';
import * as errorAlerts from './errorAlerts';
import { cronWaitlistEmail } from './waitlistEmail';
import { organizerAlertsDismiss } from './dismissals';
import { venmoList, venmoPaid, venmoTap } from './venmoTap';
import { cronVenmoEmail, setVenmoAutoPaidSwitch } from './venmoAutoPaid';
import { goText } from './go';
import { gameDayTextPage } from './gameDayText';
import { afterTap as secondChanceAfterTap, tapWatchStart as secondChanceWatch } from './secondChance';
import { type FewerQueriesDb, withFewerQueries } from './speed';
import { isWrite, VIEW_ONLY_ALLOWED_WRITES, VIEW_ONLY_MESSAGE, viewOnlyCookie, viewOnlyDb } from './viewOnly';

type Handler = (ctx: Ctx, body: Record<string, unknown>) => Promise<unknown>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

const routes: Route[] = [];

/** Every route the API answers (method and path pattern), for tests that must cover each one, including routes added later. */
export function routeList(): { method: string; path: string }[] {
  return routes.map((r) => ({
    method: r.method,
    path: r.pattern.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\(\[\^\/\]\+\)/g, ':param').replace(/\\\//g, '/'),
  }));
}

function route(method: string, path: string, handler: Handler) {
  const keys: string[] = [];
  const pattern = new RegExp(
    '^' +
      path.replace(/:(\w+)/g, (_, k) => {
        keys.push(k);
        return '([^/]+)';
      }) +
      '$',
  );
  routes.push({ method, pattern, keys, handler });
}

// Setup
route('GET', '/api/status', (ctx) => setupStatus(ctx));
// Zip 185: for the check from outside (server/up.ts). No player data.
route('GET', '/api/up', (ctx) => up(ctx));
route('POST', '/api/setup', runSetup);
route('POST', '/api/access', enterGroupWord);

// Players (private group link)
route('GET', '/api/group', (ctx) => player.groupView(ctx));
route('GET', '/api/group/version', (ctx) => player.groupVersion(ctx));
route('POST', '/api/me', player.pickName);
// Zip 38: Just me: the organizer's own player saves their Christmas theme choice (see server/player.ts).
route('POST', '/api/christmas-skin-me', player.christmasSkinMe);
// Zip 51b (server/moneyNote.ts): "Got it" on a Money change note.
route('POST', '/api/money-note/seen', player.moneyNoteSeen);
// Zip 55 (server/tournament.ts): Tournaments, piece 1. A player's own sign-up, Edit sign-up and back out (only on a tournament they may see).
route('POST', '/api/tournament/signup', player.tournamentSignup);
route('PUT', '/api/tournament/signup', player.tournamentEdit);
route('POST', '/api/tournament/back-out', player.tournamentBackOut);
// Zip 56 (server/tournamentTickets.ts): Tournaments, piece 2. Lock my spot (or Hold my spot), I paid, Join waitlist.
route('POST', '/api/tournament/lock', player.tournamentLock);
route('POST', '/api/tournament/paid', player.tournamentPaid);
// Zip 85: I paid on the You owe card of a ticket marked Didn't pay after the night started.
route('POST', '/api/tournament/owed-paid', player.tournamentOwedPaid);
// Zip 167: Didn't pay on the ticket card (takes back an I paid for 5 minutes).
route('POST', '/api/tournament/unpaid', player.tournamentUnpaid);
route('POST', '/api/tournament/waitlist', player.tournamentWaitlist);
// Zip 57 (server/tournamentDay.ts): Tournaments, piece 3. A player's result on game night.
route('POST', '/api/tournament/game', player.tournamentGame);
route('POST', '/api/tournament/team-name', player.tournamentTeamName);
// Zip 115: Pick your partner (a player's ask, agree, the open list, the team name before the teams lock).
route('POST', '/api/tournament/partner', player.tournamentPartner);
// Zip 58 (server/tournamentDay.ts): Tournaments, piece 4. The team with the best record outside a three-way tie spins the wheel.
route('POST', '/api/tournament/spin', player.tournamentSpin);
route('POST', '/api/tournament/award-seen', player.tournamentAwardSeen);
// Zip 82 (server/tournamentEnd.ts): tap a medal, the wins sheet (one small read, only on the tap).
route('GET', '/api/tournament/wins', (ctx) => player.tournamentWins(ctx));
// Zip 83 (server/tournamentEnd.ts): the cup, the Champions wall (one small read, only on the tap).
route('GET', '/api/tournament/champions', (ctx) => player.tournamentChampions(ctx));
route('DELETE', '/api/me', (ctx) => player.forgetName(ctx));
route('POST', '/api/players/self', player.addSelf);
route('POST', '/api/sessions/:id/join', (ctx) => player.playerJoin(ctx));
route('POST', '/api/sessions/:id/withdraw', (ctx, body) => player.playerWithdraw(ctx, body));
route('POST', '/api/sessions/:id/confirm', (ctx) => player.playerConfirm(ctx));
route('POST', '/api/sessions/:id/still-in', player.playerStillIn);
route('POST', '/api/sessions/:id/paid', player.playerPaid);
route('POST', '/api/sessions/:id/use-credit', (ctx) => player.playerUseCredit(ctx));
route('POST', '/api/sessions/:id/undo-credit', (ctx) => player.playerUndoCredit(ctx));
route('POST', '/api/sessions/:id/use-cash-out', player.playerUseCashOut);
route('POST', '/api/sessions/:id/decline', (ctx) => player.playerDecline(ctx));
// Zip 42 (server/guestActions.ts): Guest spot, the host's own Remove guest.
route('POST', '/api/sessions/:id/remove-guest', (ctx, body) => player.playerRemoveGuest(ctx, body));
route('POST', '/api/me/refund-request', player.playerRequestRefund);
route('POST', '/api/me/extension-paid', player.playerExtensionPaidRoute);
route('POST', '/api/me/extension-seen', player.playerExtensionSeenRoute);
// Zip 178 (server/dismissals.ts): an X on an alert, saved for the player.
route('POST', '/api/me/alerts-dismiss', player.playerAlertsDismiss);
route('POST', '/api/me/refund-request/cancel', (ctx) => player.playerCancelRefundRequest(ctx));
route('GET', '/api/sessions/:id/calendar.ics', (ctx) => player.sessionCalendarFile(ctx));
// The old calendar subscription feed is gone: its links now get a plain "Not found".
route('GET', '/api/cal/:token', async () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }));

// Organizer
route('POST', '/api/admin/login', admin.login);
route('POST', '/api/admin/logout', (ctx) => admin.logout(ctx));
route('GET', '/api/admin/dashboard', (ctx) => admin.dashboard(ctx));
route('GET', '/api/admin/activity', (ctx) => admin.activity(ctx));
route('POST', '/api/admin/sessions', admin.addGame);
route('POST', '/api/admin/sessions/:id/me', admin.organizerInOut);
route('PUT', '/api/admin/group', admin.updateGroup);
route('POST', '/api/admin/pin', admin.changePin);
route('POST', '/api/admin/rotate-link', (ctx) => admin.rotateLink(ctx));
route('POST', '/api/admin/players', admin.createPlayer);
route('PUT', '/api/admin/players/:id', admin.updatePlayer);
route('DELETE', '/api/admin/players/:id', (ctx) => admin.removePlayer(ctx));
route('POST', '/api/admin/sessions/generate', (ctx) => admin.generateSessions(ctx));
route('PUT', '/api/admin/sessions/:id/booking', admin.updateBooking);
route('PUT', '/api/admin/sessions/:id/time', admin.reschedule);
route('POST', '/api/admin/sessions/:id/decision', admin.decide);
route('POST', '/api/admin/sessions/:id/roster', admin.editRoster);
route('POST', '/api/admin/sessions/:id/payment', admin.setPayment);
route('POST', '/api/admin/sessions/:id/claim', admin.answerClaim);
route('POST', '/api/admin/sessions/:id/extension-payment', admin.setExtensionPayment);
route('POST', '/api/admin/sessions/:id/finalize', finalizeSession);
route('POST', '/api/admin/sessions/:id/reopen', (ctx) => reopenFinalize(ctx));
route('POST', '/api/admin/sessions/:id/finalize-hold', (ctx) => holdAutoFinalize(ctx));
route('POST', '/api/admin/refund-requests/:id', resolveRefundRequest);
route('POST', '/api/admin/players/:id/credit-refund', refundCreditBalance);
route('GET', '/api/admin/money', (ctx) => monthlyMoney(ctx));
route('POST', '/api/admin/sessions/:id/late-drop-done', admin.lateDropDone);
route('POST', '/api/admin/sessions/:id/late-fee', admin.clearLateFee);
route('PUT', '/api/admin/late-fees', admin.setLateFees);
route('POST', '/api/admin/sessions/:id/booked', admin.markBooked);
route('POST', '/api/admin/sessions/:id/court-answer', admin.courtAnswer);
route('POST', '/api/admin/sessions/:id/court-status', admin.setCourtStatus);
route('GET', '/api/admin/version', (ctx) => admin.adminVersion(ctx));
route('POST', '/api/admin/sessions/:id/show', admin.showSession);
route('PUT', '/api/admin/sessions/:id/note', admin.setSessionNote);
route('PUT', '/api/admin/sessions/:id/court-number', admin.setCourtNumber);
route('PUT', '/api/admin/sessions/:id/courts', admin.setSessionCourts);
route('POST', '/api/admin/sessions/:id/hide', admin.hideFromPlayers);
route('POST', '/api/admin/sessions/:id/holiday-hours', admin.holidayHours);
route('POST', '/api/admin/sessions/:id/card-done', admin.cardDone);
route('GET', '/api/admin/export', (ctx) => admin.exportData(ctx));
route('GET', '/api/admin/backup', (ctx) => admin.backupFile(ctx));
// Zip 18: what the View as copy needs besides the backup (the switch rows and the on/off settings), read only. server/zip18.ts.
route('GET', '/api/admin/demo-extras', demoExtras);
route('PUT', '/api/admin/alerts', alerts.updateAlerts);
route('PUT', '/api/admin/time-shift', admin.setTimeShift);
route('PUT', '/api/admin/pay-always', admin.setPayAlways);
route('PUT', '/api/admin/admin-v2', admin.setAdminV2);
route('PUT', '/api/admin/admin-r2', admin.setAdminR2);
route('PUT', '/api/admin/admin-r3', admin.setAdminR3);
route('POST', '/api/admin/players/:id/admin-hide', admin.hidePlayerFromAdmin);
// Zip 160: the Players sheet's PAYMENT switch, "Pays another way".
route('PUT', '/api/admin/players/:id/pays-another-way', setPaysAnotherWay);
route('PUT', '/api/admin/pay-note', admin.setPayNote);
route('PUT', '/api/admin/player-fix1', admin.setPlayerFix1);
route('PUT', '/api/admin/texts-r2', admin.setTextsR2);
route('PUT', '/api/admin/late-fee-split', admin.setLateFeeSplit);
route('PUT', '/api/admin/money-rework', admin.setMoneyRework);
route('PUT', '/api/admin/instant-taps', admin.setInstantTaps);
route('PUT', '/api/admin/adjust-credit-switch', admin.setAdjustCreditSwitch);
route('PUT', '/api/admin/venmo-request-switch', admin.setVenmoRequestSwitch);
// Zip 159 "Venmo auto-paid": the Settings row and its one status line (read only when Settings shows the row).
route('PUT', '/api/admin/venmo-auto-paid-switch', setVenmoAutoPaidSwitch);
route('GET', '/api/admin/venmo', venmoList);
route('GET', '/api/admin/venmo/:id', venmoPaid);
// Zip 175: the Home card of a Venmo payment the site could not match (its buttons are Zip 186's: server/venmoTap.ts).
route('POST', '/api/admin/venmo-card/:id', venmoTap);
// Zip 182: an X on an admin Home card, for all of the organizer's devices.
route('POST', '/api/admin/alerts-dismiss', organizerAlertsDismiss);
route('PUT', '/api/admin/home-collapse-switch', admin.setHomeCollapseSwitch);
route('PUT', '/api/admin/last-call-switch', admin.setLastCallSwitch);
route('PUT', '/api/admin/short-games-switch', admin.setShortGamesSwitch);
route('PUT', '/api/admin/card-time-switch', admin.setCardTimeSwitch);
route('PUT', '/api/admin/alert-cards-switch', admin.setAlertCardsSwitch);
route('PUT', '/api/admin/speed-fewer-queries-switch', admin.setSpeedFewerQueriesSwitch);
route('PUT', '/api/admin/speed-direct-load-switch', admin.setSpeedDirectLoadSwitch);
route('PUT', '/api/admin/speed-last-screen-switch', admin.setSpeedLastScreenSwitch);
route('PUT', '/api/admin/speed-last-screen-admin-switch', admin.setSpeedLastScreenAdminSwitch);
route('PUT', '/api/admin/seat-dots-switch', admin.setSeatDotsSwitch);
route('PUT', '/api/admin/game-day-card-switch', admin.setGameDayCardSwitch);
route('PUT', '/api/admin/unpaid-nudge-switch', admin.setUnpaidNudgeSwitch);
route('PUT', '/api/admin/error-alerts-switch', admin.setErrorAlertsSwitch);
route('POST', '/api/admin/error-alerts/test', (ctx) => errorAlerts.errorAlertTest(ctx));
route('PUT', '/api/admin/after-game-card-switch', admin.setAfterGameCardSwitch);
// Zip 121 (server/courtReserve.ts): CourtReserve sync.
route('PUT', '/api/admin/courtreserve-switch', admin.setCourtReserveSwitch);
route('PUT', '/api/admin/alerts-cleanup-switch', admin.setAlertsCleanupSwitch);
route('POST', '/api/admin/courtreserve/card', admin.courtReserveCardTap);
// Zip 15 (server/secondChance.ts): Second Chance.
route('PUT', '/api/admin/second-chance-switch', admin.setSecondChanceSwitch);
route('PUT', '/api/admin/totals-refresh-switch', admin.setTotalsRefreshSwitch);
// Zip 43 (server/venueAlert.ts): Venue charge alert.
route('PUT', '/api/admin/venue-alert-switch', admin.setVenueAlertSwitch);
route('POST', '/api/admin/venue-alert/paid', admin.venueChargePaid);
route('PUT', '/api/admin/spent-totals-switch', admin.setSpentTotalsSwitch);
// Zip 39 (server/cheaperFix.ts): Made cheaper after paying.
route('PUT', '/api/admin/cheaper-fix-switch', admin.setCheaperFixSwitch);
route('PUT', '/api/admin/booking-hours-switch', admin.setBookingHoursSwitch);
// Zip 81: Settings > Schedule > Special venue hours (server/venueHours.ts).
route('POST', '/api/admin/venue-hours/special', venueHours.saveSpecialHours);
route('POST', '/api/admin/venue-hours/remove', venueHours.removeSpecialHours);
route('PUT', '/api/admin/venue-hours/normal', venueHours.saveNormalHours);
// Zip 35 (server/tapGuardFix.ts): Tap guard fix.
route('PUT', '/api/admin/tap-guard-switch', admin.setTapGuardFixSwitch);
// Zip 51b (server/moneyNote.ts): Money change note.
route('PUT', '/api/admin/money-note-switch', admin.setMoneyNoteSwitch);
// Zip 42 (server/guestActions.ts): Guest spot. The switch row, Add a guest, and the organizer's Remove guest.
route('PUT', '/api/admin/guest-spot-switch', guest.setGuestSpotSwitch);
route('GET', '/api/admin/players/:id/past-guests', guest.pastGuests);
route('POST', '/api/admin/sessions/:id/guest', guest.addGuest);
route('POST', '/api/admin/sessions/:id/guest/remove', guest.adminRemoveGuest);
route('POST', '/api/admin/sessions/:id/guest/share', guest.setGuestShare);
// Zip 34 (server/checkInPay.ts): Check-in pay line.
route('PUT', '/api/admin/checkin-pay-switch', admin.setCheckInPaySwitch);
// Zip 32 (server/playersSheetRedo.ts): Players sheet redo.
route('PUT', '/api/admin/players-sheet-redo-switch', admin.setPlayersSheetRedoSwitch);
// Zip 30 (server/actingForOthers.ts): Acting for others.
route('PUT', '/api/admin/acting-others-switch', admin.setActingOthersSwitch);
route('PUT', '/api/admin/extended-time-switch', admin.setExtendedTimeSwitch);
// Zip 37: Home Screen tip and Game day text.
route('PUT', '/api/admin/home-screen-tip-switch', admin.setHomeScreenTipSwitch);
route('PUT', '/api/admin/game-day-text-switch', admin.setGameDayTextSwitch);
// Zip 38: Christmas skin.
route('PUT', '/api/admin/christmas-skin-switch', admin.setChristmasSkinSwitch);
// Zip 55 (server/tournament.ts): Tournaments, piece 1. The switch row, Create, Edit, Who can see it, a player's level, pick the date, cancel.
route('PUT', '/api/admin/tournaments-switch', admin.setTournamentsSwitch);
route('POST', '/api/admin/tournament', tournament.createTournament);
route('PUT', '/api/admin/tournament/:id', tournament.updateTournament);
route('PUT', '/api/admin/tournament/:id/visibility', tournament.setTournamentVisibility);
route('POST', '/api/admin/tournament/:id/switch-back', tournament.switchBackStyle);
route('PUT', '/api/admin/tournament/:id/level', tournament.setTournamentLevel);
route('PUT', '/api/admin/tournament/:id/date', tournament.setTournamentDate);
// Zip 70: move the start or the end after Finalize (the Time box), and the Plan (expected players and courts).
route('PUT', '/api/admin/tournament/:id/time', tournament.moveTournamentTime);
route('PUT', '/api/admin/tournament/:id/plan', tournament.saveTournamentPlan);
// Zip 60: the Finalize screen's facts for one date (reads only).
route('GET', '/api/admin/tournament/:id/finalize', tournament.finalizeView);
route('POST', '/api/admin/tournament/:id/cancel', (ctx) => tournament.cancelTournament(ctx));
// Zip 114 (server/tournamentDowngrade.ts): "Downgrade to normal night": the confirm's numbers (read only, on the tap), then the downgrade.
route('GET', '/api/admin/tournament/:id/downgrade', (ctx) => downgrade.downgradeQuoteView(ctx));
route('POST', '/api/admin/tournament/:id/downgrade', downgrade.downgradeTournament);
// Zip 59: Hide (and Restore) a canceled tournament.
route('POST', '/api/admin/tournament/:id/hide', tournament.hideTournament);
// Zip 56 (server/tournamentTickets.ts): Tournaments, piece 2. Pay by, the answers on one ticket, Reschedule. (Tickets open when the date is
// picked: PUT .../date above. Alex: no Open tickets button.)
route('PUT', '/api/admin/tournament/:id/pay-by', tickets.setPayBy);
// Zip 94 (server/earlyBird.ts): Early bird pricing. The switch row and the gear sheet's Early price rows.
route('PUT', '/api/admin/early-bird-switch', earlyBird.setEarlyBirdSwitch);
route('PUT', '/api/admin/tournament/:id/early', earlyBird.setEarlyBird);
route('POST', '/api/admin/tournament/:id/ticket', (ctx, body) => tickets.adminTicket(ctx, body));
route('POST', '/api/admin/tournament/:id/reschedule', (ctx) => tickets.rescheduleTournament(ctx));
// Zip 57 (server/tournamentDay.ts): Tournaments, piece 3. Draft, swap, name and publish teams, the courts' numbers; results, Time check, Pause,
// Player left.
route('POST', '/api/admin/tournament/:id/teams', quick.orQuick(tournamentDay.teamsAction, quick.quickTeams));
// Zip 115: Pick your partner's Pairs sheet (its ratings load only when it opens) and the organizer's taps (approve, pair with someone else, a name).
route('GET', '/api/admin/tournament/:id/pairs', (ctx) => partner.adminPairs(ctx));
route('POST', '/api/admin/tournament/:id/pairs', partner.adminPairsAction);
route('POST', '/api/admin/tournament/:id/games', quick.orQuick(tournamentDay.gamesAction, quick.quickGames));
// Zip 58 (server/tournamentEnd.ts): Tournaments, piece 4. Edit awards and Confirm winners and end; History > Tournaments.
route('POST', '/api/admin/tournament/:id/awards', tournamentEnd.awardsAction);
// Zip 130 (server/overachiever.ts): Settings > Feature switches > Overachiever award.
route('PUT', '/api/admin/overachiever-switch', overachiever.setOverachieverSwitch);
route('GET', '/api/admin/tournament-history', tournamentEnd.tournamentHistory);
// Zip 125 (server/tournamentHistory.ts): one finished tournament's detail page (standings, games, prizes), only on the tap; one trip.
route('GET', '/api/admin/tournament-history/:id', tournamentHistoryDetail);
route('GET', '/api/admin/tournament-wins', tournamentEnd.adminWins);
route('GET', '/api/admin/champions', tournamentEnd.adminChampions);
// Zip 95 (server/levelCheck.ts): the Level check card's Save and No (one task_log row per answer, no migration).
route('POST', '/api/admin/level-check', saveLevelCheck);
// Zip 126 (server/levelCheck.ts): the Skills table's Rec column (one recommended level per player; set or clear).
route('POST', '/api/admin/rec', saveRec);
// Zip 79: History > Skills (every finalized level per ended tournament; its own request, only when the tab opens).
route('GET', '/api/admin/skills', tournamentEnd.skillsHistory);
// Zip 183 (server/quick.ts): Pickup tourney: the switch row, Start on the setup sheet, the end, Throw it away. (Its scores, teams and pairs use
// the tournament routes above: a Pickup tourney's id sends them to its own tables.)
route('PUT', '/api/admin/auto-finalize-switch', setAutoFinalizeSwitch);
route('PUT', '/api/admin/quick-tourney-switch', quick.setQuickSwitch);
route('POST', '/api/admin/quick-tourney', quick.startQuick);
route('POST', '/api/admin/quick-tourney/:id/end', quick.endQuick);
route('POST', '/api/admin/quick-tourney/:id/throw-away', (ctx) => quick.throwAwayQuick(ctx));
// Zip 55, PREVIEW ONLY (server/tournamentTest.ts): the Tournament test page's stage buttons. Not found wherever PREVIEW_CALM is not on (live),
// after the usual organizer sign-in check.
route('POST', '/api/admin/tournament-test', tournamentTestStage);
// Zip 57, PREVIEW ONLY: the 12 players pools look (mock 51), drawn from made-up rows; Not found on live.
route('GET', '/api/tournament/pools-look', poolsLook);
route('POST', '/api/admin/sessions/:id/second-chance', admin.secondChanceTap);
// Zip 13 (server/zip13.ts): Players redo, Swap to Alex, Undo on admin toasts.
route('PUT', '/api/admin/players-redo-switch', admin.setZip13Switch('playersRedo'));
route('PUT', '/api/admin/swap-button-switch', admin.setZip13Switch('swapButton'));
route('PUT', '/api/admin/admin-undo-switch', admin.setZip13Switch('adminUndo'));
route('GET', '/api/admin/players/:id/summary', (ctx) => playersRedo.playerSummary(ctx));
route('PUT', '/api/admin/tonight-glow-switch', admin.setTonightGlowSwitch);
route('PUT', '/api/admin/color-cleanup-switch', admin.setColorCleanupSwitch);
route('PUT', '/api/admin/player-cards-switch', admin.setPlayerCardsSwitch);
route('PUT', '/api/admin/motion-switch', admin.setMotionSwitch);
route('POST', '/api/admin/players/:id/credit-adjust', admin.adjustPlayerCredit);
route('POST', '/api/admin/sessions/:id/hide-from-list', admin.hideFromList);
route('GET', '/api/admin/month-games', admin.monthGames);
route('POST', '/api/admin/sessions/:id/charge', admin.setSessionCharge);
route('PUT', '/api/admin/pay-sheet', admin.setPaySheet);
route('POST', '/api/admin/alerts/test', (ctx) => alerts.testAlert(ctx));
route('POST', '/api/admin/alerts/smart-test', (ctx) => tasks.smartTestAlert(ctx));
route('POST', '/api/admin/sessions/:id/task-mark', tasks.taskMark);

// The direct text link from a night-before Telegram alert (signed token, no sign-in).
route('POST', '/api/go', goText);
// Zip 37 (server/gameDayText.ts): the "Text the players" page's numbers and words, by private token.
route('POST', '/api/gdt', gameDayTextPage);

// The cron Worker's 5-minute tick (secret header; anyone else gets Not found).
route('POST', '/api/cron/tick', (ctx) => tasks.cronTick(ctx));
// Zip 21: the clock Worker's own reports for the error alerts (the backup, or no answer from the site). Same secret.
route('POST', '/api/cron/report', (ctx, body) => errorAlerts.cronReport(ctx, body, tasks.cronSecretOk(ctx)));
// Zip 122: a CourtReserve waitlist email, read by the clock Worker's email handler, becomes one Telegram. Same secret; wrong or missing: 401.
route('POST', '/api/cron/waitlist-email', cronWaitlistEmail);
// Zip 159: the Venmo mail Worker (worker-mail/) hands over a Venmo email's facts, with its own secret (VENMO_MAIL_SECRET).
route('POST', '/api/cron/venmo-email', cronVenmoEmail);

export async function handleApi(req: Request, env: Env, nowMs = Date.now(), waitUntil?: (work: Promise<unknown>) => void): Promise<Response> {
  let ctx = makeCtx(req, env, nowMs, waitUntil);
  // SPEED_FEWER_QUERIES (server/speed.ts): the request's database while it is on; stepped aside once the answer is ready.
  let fewer: FewerQueriesDb | null = null;
  try {
    // "Pretend it's...": only for the signed-in organizer, and look-only.
    const pretend = req.headers.get(PRETEND_HEADER);
    if (pretend) {
      await requireAdmin(ctx);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
      const at = parsePretend(pretend);
      if (at === null) throw new HttpError(400, 'invalid_pretend', 'Pick a date and time.');
      const db = readOnly(env.DB);
      ctx = { ...makeCtx(req, { ...env, DB: db }, at, waitUntil), realNowIso: ctx.realNowIso };
    }
    // The read-only organizer PIN (server/viewOnly.ts): a phone signed in with it never writes. Every POST, PUT, PATCH and
    // DELETE is refused here, before any route runs (sign in and sign out excepted), and its reads run on a database that
    // cannot be written to, so upkeep inside a read (adding next weeks' games, alerts) does nothing either.
    if (viewOnlyCookie(ctx)) {
      if (isWrite(req.method)) {
        if (!VIEW_ONLY_ALLOWED_WRITES.has(`${req.method} ${ctx.url.pathname}`)) throw new HttpError(403, 'view_only', VIEW_ONLY_MESSAGE);
      } else {
        const db = viewOnlyDb(ctx.db);
        ctx = { ...ctx, env: { ...ctx.env, DB: db }, db };
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // Cross-site form posts can't reach state-changing routes.
      const reqOrigin = req.headers.get('Origin');
      if (reqOrigin && reqOrigin !== ctx.url.origin) throw new HttpError(403, 'bad_origin', 'Request blocked.');
    }
    const candidates = routes.filter((r) => r.pattern.test(ctx.url.pathname));
    if (candidates.length === 0) throw new HttpError(404, 'not_found', 'Not found.');
    const match = candidates.find((r) => r.method === req.method);
    if (!match) throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
    const m = match.pattern.exec(ctx.url.pathname) as RegExpExecArray;
    try {
      match.keys.forEach((k, i) => (ctx.params[k] = decodeURIComponent(m[i + 1])));
    } catch {
      // A broken %-escape in the address is just a bad address, not a server error.
      throw new HttpError(404, 'not_found', 'Not found.');
    }
    const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {};
    const speed = withFewerQueries(ctx);
    ctx = speed.ctx;
    fewer = speed.db;
    // Zip 15 (server/secondChance.ts): a tap on a game, with Second Chance on for everyone, gets its two Telegrams checked after it. The
    // switch is read here, before the tap (off: nothing happens after the tap). Only the send itself goes on after the answer.
    // Zip 144: while "Fewer database trips" is on, the switch read rides the tap's first trip (still read before anything the tap does).
    const watch = secondChanceWatch(ctx, req.method, ctx.url.pathname);
    const watchedBefore = watch.rides ? null : await watch.watched;
    const result = await match.handler(ctx, body);
    // A handler that asked the database nothing would leave the ride waiting: it is read on its own then (every tap signs in first, so today
    // the read has always gone by now and this costs no trip).
    if (watch.rides) await fewer?.readRiders();
    await secondChanceAfterTap(ctx, watch.rides ? await watch.watched : watchedBefore);
    fewer?.finish();
    if (result instanceof Response) return result;
    return json(result, 200, ctx.setCookies.map((c) => ({ 'Set-Cookie': c })));
  } catch (err) {
    fewer?.finish();
    if (err instanceof HttpError) {
      return json({ error: err.code, message: err.message }, err.status, ctx.setCookies.map((c) => ({ 'Set-Cookie': c })));
    }
    console.error('Unhandled API error', err);
    // Zip 21 "Error alerts": counted in memory only; off or not set up, nothing at all.
    errorAlerts.noteServerError(ctx, err);
    return json({ error: 'server_error', message: 'Something went wrong. Try again.' }, 500);
  }
}
