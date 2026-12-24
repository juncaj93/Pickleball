import { payChecksOf } from './payCheck';
import { venmoAutoPaidOn } from './venmoAutoPaid';
import { houseCards } from './house';
import { planPart, settleHeld, turnFloor, venmoCardsOf, venmoHome, venmoHomeRead } from './venmoCards';
import { byPayment, handMarked, handUnmarked } from './venmoHand';
import { takeBackOpen, takeBackUntil } from '../shared/payCheck';
import { readOnlyPin, viewOnlyCookie } from './viewOnly';
import { lastCallFor, lastCallForAll, setLastCallForAll } from './lastCall';
import { backupObject } from './backupData';
import { alertRowRead, alertsView, secondCourtWouldSend } from './alerts';
import type { ActivityPage, AdminDashboard, AdminSessionView, AuditEntry } from '../shared/api';
import { formatCents, formatPrice } from '../shared/money';
import { usableFor } from './creditActions';
import { DEFAULT_VENUE_NAME, normalizeSettings, zelleNumberOf } from '../shared/settings';
import { MONEY_STATE, reopenBlockers, reopenBlockersRead, sqlText } from './finalize';
import { directLoadForAll, fewerDb, SWITCH_READ, fewerQueriesForAll, lastScreenAdminFlags, lastScreenForAll, setDirectLoadForAll, setFewerQueriesForAll, setLastScreenAdminForAll, setLastScreenForAll } from './speed';
import { pendingRequestViews, requestPlayersRead } from './creditActions';
import { formatDateTime, formatShortDate, formatTimeRange, localParts, zonedTimeToUtc } from '../shared/time';
import { earlyBirdForAll } from './earlyBird';
import { quickFlags } from './quick';
import { overachieverForAll } from './overachiever';
import { earlyBirdAllowed } from '../shared/earlyBird';
import { adminLogin, adminLogout, checkCurrentPinCounted, hashGroupWord, markKnownOrganizerPhone, requireAdmin, revokeAdminSessions, startAdminSession } from './auth';
import { ADMIN_COOKIE, clearCookie, type Ctx } from './context';
import { hashPin, newId, randomToken } from './crypto';
import { motionAdminFor, motionForAll, motionSettingRead, setMotionForAll } from './motion';
import { adjustCreditFor, adjustCreditForAll, setAdjustCreditForAll } from './adjustCredit';
import { homeCollapseForAll, setHomeCollapseForAll } from './homeCollapse';
import { colorCleanupFor, colorCleanupForAll, playerCardsFor, playerCardsForAll, setColorCleanupForAll, setPlayerCardsForAll, setTonightGlowForAll, tonightGlowFor, tonightGlowForAll } from './zip7';
import { setVenmoRequestForAll, venmoRequestFor, venmoRequestForAll } from './venmoRequest';
import { VENMO_AUTO_PAID_TASK } from '../shared/venmoAutoPaid';
import { adjustReasonColumn, cleanReason, planAdjust, signedPrice } from '../shared/adjustCredit';
import { setTimeShiftForAll, timeShiftFor, timeShiftForAll } from './timeShift';
import { setPayAlwaysForAll, payAlwaysForAll } from './payAlways';
import { adminV2For, adminV2ForAll, setAdminV2ForAll } from './adminV2';
import { adminHiddenPlayerIds, adminHiddenPlayersRead, adminR2For, adminR2ForAll, setAdminHiddenPlayer, setAdminR2ForAll } from './adminR2';
import { adminR2Allowed } from '../shared/adminR2';
import { adminR3For, adminR3ForAll, setAdminR3ForAll, spentByPlayer } from './adminR3';
import { payNoteForAll, setPayNoteForAll } from './payNote';
import { playerFix1ForAll, setPlayerFix1ForAll } from './playerFix1';
import { setTextsR2ForAll, textsR2For, textsR2ForAll } from './textsR2';
import { paySheetForAll, setPaySheetForAll } from './paySheet';
import { finishLateDropClear, lateFeesFor, lateFeesForAll, OPEN_FEE, OPEN_LATE_DROP, setLateFeesForAll } from './lateFees';
import { FEE_KEPT, feeSplitOf, feeSplitPrice, lateFeeKind, lateFeePriceCents, type LateFeeClearWhy } from '../shared/lateFees';
import { lateFeeSplitFor, lateFeeSplitForAll, lateFeeSplitSwitch, setLateFeeSplitForAll } from './lateFeeSplit';
import { hiddenGameIds, hiddenGameIdsRead, setHiddenFromPlayers } from './hideGame';
import { instantTapsFor, instantTapsForAll, setInstantTapsForAll } from './instantTaps';
import { hideCanceledEverywhere, hideCanceledOnTourNight } from './zip161';
import { adminHiddenGameIds, adminHiddenGamesRead, moneyReworkFor, moneyReworkForAll, sessionHasMoney, setAdminHiddenGame, setMoneyReworkForAll } from './moneyRework';
import { HAS_MONEY_MESSAGE } from '../shared/moneyRework';
import { HttpError } from './http';
import type { D1Database, D1PreparedStatement } from './db';
import {
  audit,
  courtCostOf,
  defaultDeadline,
  ensureSessions,
  getPlayers,
  getSession,
  type GroupRow,
  loadRoster,
  rosterRead,
  organizerIdRead,
  playersRead,
  type ReadSpec,
  sessionStartsRead,
  olderLeftRead,
  loadRosters,
  loadSessions,
  type RosterRow,
  type SessionRow,
  settingsOf,
  sharesFor,
  loadCancelCharges,
  loadHiddenSessions,
  organizerIdOf,
  visibleFrom,
} from './repo';
import { type CreditEntryView } from '../shared/api';
import { balanceAfterEntry, CHARGE_ASK_HOURS, theName, isPaymentClaim, moneySeen, potBalance, seatCredit, usableCredit, visibleEntries } from '../shared/credit';
import { adjustCreditEntry, holdShortCashStatements, creditBackLeft, loadLedger, creditBackStatements, repriceStatements, splitSeatStatements, type SplitSeat, unsplitStatements, creditReturnedAt, hasPendingRequest, moneyBackAt, moneyPicture, returnSeatCredit, returnSeatCreditStatements, seatMoneyBackStatements, undoSeatBackStatements, TRIM_BACK_LIVE, trimBackLeft, moneyPictureFirstReads, pendingRequestsRead, tourFields, tourNamesOf, tourNamesRead, ledgerRead } from './credit';
import { auditLateFeeOwed, clearLateDrop, confirmAttendance, joinSession, recordLateDrop, setCourtPaid, withdraw } from './roster';
import { adminPlayerView, adminSessionView } from './views';
import { onlyOrganizerIn } from '../shared/autoIn';
import { historyCutoffMs } from '../shared/history';
import * as v from './validate';
import { loadMarks, marksRead, recordCourtBooked, resetTasksForNewDay, smartAlertsOffRead } from './tasks';
import { adminChangeStamp, adminChangeStampAndTour, adminStampTripReads } from './stamp';
import { courtSwitchOf, shownCourt } from '../shared/court';
import { everyoneSettingsOf, flatOf, lockFinalizedGames, lockedPrice, PRICE_LOCK_TASK, priceLockCol, priceLockDetail, priceOf, specialFlatOf } from './repo';
import { cancelChargesRead, hiddenSessionsRead, plannedStartsRead, rostersRead, sessionsRead } from './repo';
import { monthSessionsRead } from './money';
import { cardTimeFor, cardTimeForAll, setCardTimeForAll, setShortGamesForAll, shortGamesForAll } from './zip9';
import { zip9Allowed } from '../shared/zip9';
import { gameMinutes, isShortGame, LONG_MINUTES } from '../shared/gameLength';
import { bookingHoursAllowed, venueHoursOf } from '../shared/bookingHours';
import { alertCardsFor, alertCardsForAll, setAlertCardsForAll } from './zip11';
import { seatDotsFor, seatDotsForAll, setSeatDotsForAll } from './seatDots';
import { gameDayCardFlags, gameDayCardFor, setGameDayCardForAll } from './gameDay';
import { setUnpaidNudgeForAll, unpaidNudgeForAll } from './unpaidNudge';
import { extRideOn } from './player';
import { adminExtensionPayment, markSharesWithSeat, undoSharesWithSeat, extendedTimeFor, extendedTimeForAll, extRowsOf, followSeat, hasViaShares, setExtendedTimeForAll, unmarkBlockedBy } from './extension';
import { errorAlertsForAll, switchErrorAlerts } from './errorAlerts';
import { afterGameCardForAll, setAfterGameCardForAll } from './afterGame';
import { homeScreenTipForAll, setHomeScreenTipForAll } from './homeScreenTip';
import { christmasSkinMode, markPreviewOff, setChristmasSkinMode } from './christmasSkin';
import { parseMode } from '../shared/christmasSkin';
import { gameDayTextForAll, setGameDayTextForAll } from './gameDayText';
import { setTotalsRefreshForAll, totalsRefreshFlags } from './totalsRefresh';
import { markVenuePaid, setVenueAlertForAll, venueAlertFlags, venueAlertReads, venueAlertsNow } from './venueAlert';
import { venueDaysChangedAt, venueDaysHistoryOf, venueDaysOf, normalizeVenueDays, MEMBERSHIP_DAY_MAX, COURT_DAY_MAX, COURT_LAST_DAY, VENUE_HISTORY_MAX, type VenueDaysSpan } from '../shared/venueAlert';
import { setSpentTotalsForAll, spentTotalsFlags } from './spentTotals';
import { cheaperFixFlags, cheaperFixFor, setCheaperFixForAll } from './cheaperFix';
import { actingOthersFlags, actingOthersPicture, setActingOthersForAll, taggedLinesRead } from './actingForOthers';
import { playersSheetRedoFlags, setPlayersSheetRedoForAll } from './playersSheetRedo';
import { checkInPayFlags, setCheckInPayForAll } from './checkInPay';
import { setTapGuardFixForAll, tapGuardFixFlags } from './tapGuardFix';
import { moneyNoteForAll, recordBackIn, setMoneyNoteForAll } from './moneyNote';
import { guestSpotFlags, hasGuestColumns, trimGuestShares } from './guestSpot';
import { removeGuestCore } from './guestActions';
import { guestIn, guestsLateOf, headCount, seatUnits } from '../shared/guestSpot';
import { phoneTagOf } from './phoneTag';
import { adminTournamentFor, hiddenTournamentsRead, hiddenTournamentsView, setTournamentsForAll, tournamentsFlags } from './tournament';
import { ticketsOwedAdmin, ticketsOwedRead } from './tournamentEnd';
import { levelCheckAdmin, levelCheckRead } from './levelCheck';
import { fromNote } from '../shared/actingForOthers';
import { bookingHoursFlags, bookingHoursForAll, enforceBookingHours, enforceUsualTime, setBookingHoursForAll } from './bookingHours';
import { autoInGames, autoInNew, soloIdFor } from './autoIn';
import { alertsCleanupOn, setAlertsCleanupForAll } from './alertsCleanup';
import { courtReserveCard, courtReserveFlags, courtReserveHome, courtReserveOn, crNotBookedStatements, crRowsFor, crRowsRead, setCourtReserveForAll } from './courtReserve';
import { previewCalmFor, previewSiteFor, secondChanceAction, secondChanceFlags, secondChanceMarksRead, secondChanceView, setSecondChanceForAll } from './secondChance';
import { courtOrNull } from '../shared/gameDay';
import { setZip13ForAll, zip13Flags } from './zip13';
import { monthPlayedCounts, monthPlayedRead, playedCountsRead, tallyPlayed } from './playersRedo';
import type { Zip13Switch } from '../shared/zip13';
import { DB_LIMIT_MESSAGE } from '../shared/zip10';
import { type AdminTournamentView, NIGHT_START_MINUTES } from '../shared/tournament';
import { startMsOf } from '../shared/tournamentTickets';
import { historyNewCount, historyNewRead, seenParam } from './historyBadge';
import { autoDoneCard, autoLine } from './autoFinalize';
import { autoFinalizeAllowed } from '../shared/autoFinalize';

export async function login(ctx: Ctx, body: Record<string, unknown>) {
  if (typeof body.pin !== 'string' || body.pin.length > 20) throw new HttpError(401, 'wrong_pin', 'That PIN is not right.');
  await adminLogin(ctx, body.pin);
  return { ok: true };
}

export async function logout(ctx: Ctx) {
  await adminLogout(ctx);
  clearCookie(ctx, ADMIN_COOKIE);
  return { ok: true };
}

/** GET /api/admin/version: the tiny "did anything change?" answer an open organizer screen asks every few seconds. */
export async function adminVersion(ctx: Ctx): Promise<Response> {
  const group = await requireAdmin(ctx);
  return new Response(JSON.stringify({ v: await adminChangeStamp(ctx, group) }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const recentAuditRead = (groupId: string): ReadSpec => ({ sql: 'SELECT * FROM admin_audit_log WHERE group_id = ? ORDER BY created_at DESC LIMIT 60', values: [groupId] });
// Zip 148: CROSS JOIN makes the database start from the few late-drop seats (a small index, migration 0034) and look each one's game up, instead of
// reading every game and every seat to find them. Same rows, same order (by player), same counts.
const lateDropsRead = (groupId: string): ReadSpec => ({
  sql: `SELECT sp.player_id AS id, COUNT(*) AS n FROM session_players sp CROSS JOIN sessions s ON s.id = sp.session_id
       WHERE s.group_id = ? AND sp.late_drop_at IS NOT NULL GROUP BY sp.player_id`,
  values: [groupId],
});

/**
 * Zip 68 (🎾68.speed): every read the dashboard makes that depends only on the group, the clock and the switch rows, word for word, so ONE trip
 * answers them all. Only while "Fewer database trips" is on for this request (`fewer.isFast()`): the flags asked here are then answered from
 * the switch rows already read (no trip), and with it off nothing here runs, so the trips are exactly main's. A read listed here that the
 * screen does not ask costs only its share of the one trip; one the screen asks that is not listed (or after a write) goes to the database
 * on its own, as before. The answers are the database's own, so the screen is byte for byte the same either way.
 */
async function dashboardReads(ctx: Ctx, group: GroupRow, tourOn: boolean): Promise<{ kind: 'first' | 'all'; sql: string; values: unknown[] }[]> {
  const all = (r: ReadSpec) => ({ kind: 'all' as const, ...r });
  const first = (r: ReadSpec) => ({ kind: 'first' as const, ...r });
  const adminR2 = await adminR2For(ctx, group.id);
  const adminR3 = await adminR3For(ctx, group.id);
  const moneyRework = await moneyReworkFor(ctx, group.id);
  const venue = await venueAlertFlags(ctx, group.id);
  const acting = await actingOthersFlags(ctx, group.id);
  const guests = (await guestSpotFlags(ctx, group.id)).on;
  const redo = await zip13Flags(ctx, group.id, 'playersRedo');
  const saved = organizerPlayerRead(group);
  const cr = await courtReserveFlags(ctx, group.id);
  return [
    { kind: 'all', ...playersRead(group.id) },
    ...moneyPictureFirstReads(group, ctx.nowMs),
    ...(group.organizer_player_id ? [{ kind: 'first' as const, ...organizerIdRead(group) }] : []),
    { kind: 'all', ...hiddenGameIdsRead(group.id) },
    { kind: 'all', ...sessionStartsRead(group.id) },
    { kind: 'all', ...recentAuditRead(group.id) },
    { kind: 'all', ...lateDropsRead(group.id) },
    { kind: 'all', ...playedCountsRead(group.id, ctx.nowIso, guests) },
    first(olderLeftOf(ctx, group)),
    // Asked again further down: the cash out requests, and the motion rows (organizer twice, player twice).
    { kind: 'all', ...pendingRequestsRead(group.id) },
    { kind: 'first', ...motionSettingRead(group.id, 'admin') },
    { kind: 'first', ...motionSettingRead(group.id, 'admin') },
    { kind: 'first', ...motionSettingRead(group.id, 'player') },
    { kind: 'first', ...motionSettingRead(group.id, 'player') },
    ...(tourOn ? [{ kind: 'all' as const, ...hiddenTournamentsRead(group) }, { kind: 'all' as const, ...tourNamesRead(group.id) }, { kind: 'all' as const, ...ticketsOwedRead(group.id) }, { kind: 'all' as const, ...levelCheckRead(group.id, ctx.nowMs) }] : []),
    // Zip 108: the History tab's green number, only when the phone sent its last-seen time.
    ...historyNewReads(ctx, group.id),
    // Zip 160: the Venmo emails seen for an I paid while Venmo auto-paid is off (the Check cards), in this same trip.
    all(venmoHomeRead(group.id, ctx.nowMs)),
    // Zip 68: the rest of the screen's reads, in the order the screen asks them.
    ...(adminR2 ? [all(adminHiddenPlayersRead(group.id))] : []),
    // Players "Spent" (round 3): every game, every seat, and the credit pot a second time (the money picture asks it first).
    // Without the older list, only the games the screen shows: asked up front, so it takes no trip of its own (unless something older is still open).
    ...(adminR3 && !redo.on
      ? [all(sessionsRead(group.id, '0000')), all(rostersRead(group.id, '0000')), all(ledgerRead(group.id))]
      : [all(sessionsRead(group.id, new Date(gamesFromMs(ctx, group)).toISOString(), visibleFrom(group))), all(rostersRead(group.id, new Date(gamesFromMs(ctx, group)).toISOString(), visibleFrom(group)))]),
    all(cancelChargesRead(group.id)),
    ...(moneyRework ? [all(adminHiddenGamesRead(group.id))] : []),
    ...(venue.on ? venueAlertReads(group.id, venue.forAll) : []),
    ...(acting.on ? [all(taggedLinesRead(group.id, ctx.nowMs))] : []),
    ...(redo.on ? [all(monthPlayedRead(group, ctx.nowMs, ctx.nowIso, guests))] : []),
    // Zip 121 "CourtReserve sync": the calendar's copy and marks (one read, only while on).
    ...(cr.on ? [all(crRowsRead(group.id, ctx.nowMs))] : []),
    all(hiddenSessionsRead(group, ctx.nowMs)),
    // The cash out cards' names (only asked when a request is pending).
    all(requestPlayersRead(group.id)),
    ...(saved ? [first(saved)] : []),
    // No saved organizer player: organizerIdOf and organizerPlayer each find them by the name in Settings, over every player.
    ...(!group.organizer_player_id && (group.organizer_name ?? '').trim() ? [all(playersRead(group.id)), all(playersRead(group.id))] : []),
    all(marksRead(group.id, ctx.nowMs)),
    first(alertRowRead(group.id)),
    first(smartAlertsOffRead(group.id)),
    ...(moneyRework ? [all(allGamesNewestFirstRead(group.id)), all(gameMonthCountsRead(group.id))] : []),
  ];
}

/** Zip 184: how many times "Older" was tapped (?older=N). */
const olderTapsOf = (ctx: Ctx) => Math.min(60, Math.max(0, Math.trunc(Number(ctx.url.searchParams.get('older') ?? 0)) || 0));
const olderLeftOf = (ctx: Ctx, group: GroupRow, cutoffMs = historyCutoffMs(ctx.nowMs, olderTapsOf(ctx))) => olderLeftRead(group.id, visibleFrom(group), new Date(cutoffMs).toISOString());
const firstOf = (db: Ctx['db'], r: ReadSpec) => db.prepare(r.sql).bind(...r.values).first();
/** Midnight on the 1st of last month, in the group's own time. */
function lastMonthStartMs(nowMs: number, tz: string): number {
  const p = localParts(nowMs, tz);
  return zonedTimeToUtc(p.month === 1 ? p.year - 1 : p.year, p.month === 1 ? 12 : p.month - 1, 1, 0, 0, tz);
}

/** Zip 184: how far back the dashboard's games go at least: the start of last month, or further for "Older". */
const gamesFromMs = (ctx: Ctx, group: GroupRow) => Math.min(lastMonthStartMs(ctx.nowMs, group.timezone), historyCutoffMs(ctx.nowMs, olderTapsOf(ctx)));

/** Zip 108: the History badge's one read, as a shared-trip entry (none when the phone sent no last-seen time). */
function historyNewReads(ctx: Ctx, groupId: string): { kind: 'first'; sql: string; values: unknown[] }[] {
  const seen = seenParam(ctx);
  return seen ? [{ kind: 'first', ...historyNewRead(groupId, seen) }] : [];
}

/** Zip 121: the tournament night's planned end, for "may run long" (the day's own finish once teams are set, else the plan's). */
function crTourOf(t: AdminTournamentView | null): { id: string; name: string; date: string; planEndMin: number } | null {
  // Zip 161: the same rule as the sync (server/courtReserve.ts load): any dated tournament not canceled or ended.
  if (!t || !t.finalDate || t.status === 'canceled' || t.status === 'ended') return null;
  const end = t.day?.finishMin ?? t.rounds?.finishMin ?? t.start + t.minutes;
  return { id: t.id, name: t.name, date: t.finalDate, planEndMin: end };
}

export async function dashboard(ctx: Ctx): Promise<AdminDashboard> {
  const group = await requireAdmin(ctx);
  // Zip 55 "Tournaments" (server/tournament.ts): Create tournament, the Home card and the level list, only while on (off: this answer is exactly main's
  // and the tournament tables are never read). Zip 62: asked here (the switch rows are already read: no trip) so the Hidden tournaments list
  // can join the shared trip just below.
  const tour = await tournamentsFlags(ctx, group.id);
  // Zip 68: with "Fewer database trips" on, the fingerprint's reads, the upkeep's read (next weeks' games) and every read of the screen below
  // that does not wait on another, in ONE trip (dashboardReads). The fingerprint's batch and ensureSessions are then answered from it. If
  // the upkeep writes (a new week's games), everything kept is forgotten and the prefetch below reads the screen's reads again.
  const fewer = fewerDb(ctx);
  const screenReads = fewer?.isFast() ? await dashboardReads(ctx, group, tour.on) : null;
  if (fewer && screenReads) {
    const upkeep = plannedStartsRead(group, ctx.nowMs);
    await fewer.prefetch([...(await adminStampTripReads(ctx, group)), ...(upkeep ? [{ kind: 'all' as const, ...upkeep }] : []), ...screenReads]);
  }
  // Taken before the data is read, so a change in between shows up as a newer stamp on the next check.
  // Zip 62: it also brings the tournament view it built (its reads rode in the stamp's own trip), so the view is not read and built twice.
  const { stamp: version, tour: stampTour, quick: stampQuick } = await adminChangeStampAndTour(ctx, group);
  // Zip 121 auto-in: only when the upkeep makes a game (server/autoIn.ts; nothing is asked otherwise).
  await ensureSessions(ctx.db, group, ctx.nowMs, autoInNew(ctx, group));
  // SPEED_FEWER_QUERIES (server/speed.ts): the reads below that do not depend on each other, in ONE trip (nothing when it is off). Zip 68:
  // already sent above, so this sends nothing (unless the upkeep wrote in between).
  const guests = (await guestSpotFlags(ctx, group.id)).on;
  await fewerDb(ctx)?.prefetch(screenReads ?? [
    { kind: 'all', ...playersRead(group.id) },
    ...moneyPictureFirstReads(group, ctx.nowMs),
    ...(group.organizer_player_id ? [{ kind: 'first' as const, ...organizerIdRead(group) }] : []),
    { kind: 'all', ...hiddenGameIdsRead(group.id) },
    { kind: 'all', ...sessionStartsRead(group.id) },
    { kind: 'all', ...recentAuditRead(group.id) },
    { kind: 'all', ...lateDropsRead(group.id) },
    { kind: 'all', ...playedCountsRead(group.id, ctx.nowIso, guests) },
    { kind: 'first', ...olderLeftOf(ctx, group) },
    // Asked again further down: the cash out requests, and the motion rows (organizer once, player twice).
    { kind: 'all', ...pendingRequestsRead(group.id) },
    { kind: 'first', ...motionSettingRead(group.id, 'admin') },
    { kind: 'first', ...motionSettingRead(group.id, 'player') },
    { kind: 'first', ...motionSettingRead(group.id, 'player') },
    // Zip 62: Settings > Advanced > Hidden tournaments, and the tournament names ticket credit entries show (both only while on).
    // Zip 117: no cup in the organizer's header, so no "is there a champion" read here any more (Zip 83 asked it in this trip).
    ...(tour.on ? [{ kind: 'all' as const, ...hiddenTournamentsRead(group) }, { kind: 'all' as const, ...tourNamesRead(group.id) }, { kind: 'all' as const, ...ticketsOwedRead(group.id) }, { kind: 'all' as const, ...levelCheckRead(group.id, ctx.nowMs) }] : []),
    // Zip 108: the History tab's green number (only with the phone's last-seen time), in this same trip.
    ...historyNewReads(ctx, group.id),
    // Zip 160: the Venmo emails seen for an I paid while Venmo auto-paid is off (the Check cards).
    { kind: 'all', ...venmoHomeRead(group.id, ctx.nowMs) },
  ]);
  const settings = settingsOf(group);
  const players = await getPlayers(ctx.db, group.id);
  // Zip 184: about the last month of past games, plus one more month for each tap of "Older" (?older=N).
  const older = olderTapsOf(ctx);
  const cutoffMs = historyCutoffMs(ctx.nowMs, older);
  // Money opens this month and last month from this answer, so it always reaches the start of last month.
  const { sessions, rosters, ledger, reserved, since } = await moneyPictureOf(ctx, group, gamesFromMs(ctx, group));
  const organizerId = await organizerIdOf(ctx.db, group);
  // Zip 121b only-me rule (shared/autoIn.ts): while auto-in is on (the sync's switch), a game with only the organizer in counts as nobody in.
  const cr = await courtReserveFlags(ctx, group.id);
  const soloId = cr.on ? organizerId : null;
  const timeShift = await timeShiftFor(ctx, group.id);
  // "Admin screens, round 2": on for this screen, and the names the organizer hid from the Players list and pickers (only read when on).
  const adminR2 = await adminR2For(ctx, group.id);
  const hiddenByOrganizer = adminR2 ? await adminHiddenPlayerIds(ctx.db, group.id) : new Set<string>();
  // "Admin screens, round 3": on for this screen. Only then is each player's "spent" worked out (read only, for the Players page).
  const adminR3 = await adminR3For(ctx, group.id);
  // Zip 27 "Spent matches Totals" (server/spentTotals.ts): Players "Spent" counted the way Totals counts, only while on (off: this answer is exactly main's).
  const spentMatch = await spentTotalsFlags(ctx, group.id);
  // Zip 39 "Made cheaper after paying" (server/cheaperFix.ts): only its Settings row shows here (off: this answer is exactly main's).
  const cheaper = await cheaperFixFlags(ctx, group.id);
  // Zip 13 (server/zip13.ts): each flag only while on, so with all three off this answer is exactly main's.
  const redo = await zip13Flags(ctx, group.id, 'playersRedo');
  // Zip 184: the Players redo gets "Spent" from each player's own summary, so the all-time reads below are only for the older list.
  const listSpent = adminR3 && !redo.on;
  const spent = listSpent ? await spentByPlayer(ctx.db, group.id, organizerId, undefined, spentMatch.on).catch(() => new Map<string, number>()) : new Map<string, number>();
  // Each seat's part of the credit pot: credit used on it, cash paid toward it earlier, and what came back from it.
  const potFor = (sessionId: string) => (r: RosterRow) =>
    seatCredit(ledger, sessionId, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });
  const charges = await loadCancelCharges(ctx.db, group.id);
  const hiddenIds = await hiddenGameIds(ctx.db, group.id);
  // "Money page rework": on for this screen, and the games the organizer hid from their own lists (only read when on).
  const moneyRework = await moneyReworkFor(ctx, group.id);
  // Money is never hidden: a game marked hidden that has money in it (before or since) stays in the lists and Totals.
  const creditSessionIds = new Set(ledger.map((e) => e.sessionId).filter((x): x is string => !!x));
  const markedHidden = moneyRework ? await adminHiddenGameIds(ctx.db, group.id) : new Set<string>();
  const listHidden = new Set(
    [...markedHidden].filter((id) => {
      const row = sessions.find((s) => s.id === id);
      return row ? !sessionHasMoney(row, rosters.get(id) ?? [], creditSessionIds, charges, soloId) : true;
    }),
  );
  const starts = sessionStartsRead(group.id);
  const startsOf = new Map((await ctx.db.prepare(starts.sql).bind(...starts.values).all<{ id: string; starts_at: string }>()).results.map((r) => [r.id, r.starts_at]));
  // Zip 56: tournament tickets' entries name their tournament (one small read, only when such entries exist; Zip 62: while on, the read
  // already sent in the shared trip above).
  const tourNames = await tourNamesOf(ctx.db, ledger, tour.on ? { groupId: group.id } : {});
  const creditLedger = [...new Set(ledger.map((e) => e.playerId))]
    .map((playerId) => {
      const balanceCents = potBalance(ledger, playerId);
      const reservedCents = reserved.get(playerId) ?? 0;
      return {
        playerId,
        balanceCents,
        reservedCents,
        refundCents: usableCredit(balanceCents, reservedCents),
        entries: visibleEntries(ledger)
          .filter((e) => e.playerId === playerId)
          .map(
            (e): CreditEntryView => ({
              id: e.id,
              kind: e.kind,
              cents: e.cents,
              sessionId: e.sessionId,
              sessionStartsAt: e.sessionId ? (startsOf.get(e.sessionId) ?? null) : e.extSessionId ? (startsOf.get(e.extSessionId) ?? null) : null,
              at: e.createdAt,
              endedAt: e.endedAt,
              endedReason: e.endedReason as CreditEntryView['endedReason'],
              reason: e.reason ?? null,
              playedCount: e.playedCount ?? null,
              ...(e.reason === 'adjusted' ? { note: e.note ?? '', balanceAfterCents: balanceAfterEntry(ledger, e.id) } : {}),
              ...tourFields(e, tourNames),
            }),
          ),
      };
    })
    .filter((p) => p.playerId !== organizerId);
  const blockers = new Map<string, { spent: string[]; requested: string[] }>();
  // SPEED_FEWER_QUERIES (server/speed.ts): one trip for every finalized game's check instead of one each (nothing when it is off).
  // Zip 68: in the same trip, each hidden game's players (Settings > Advanced > Hidden games, one read per game further down) and the Second
  // Chance marks of the games near now (only while those are on; the flags are answered from the switch rows, no trip).
  const laterReads = fewerDb(ctx)?.isFast()
    ? [
        ...(moneyRework ? [...markedHidden].map((id) => ({ kind: 'all' as const, ...rosterRead(id) })) : []),
        ...((await secondChanceFlags(ctx, group.id)).on ? [secondChanceMarksRead(ctx, group.id, sessions)].filter((r): r is ReadSpec => r !== null).map((r) => ({ kind: 'all' as const, ...r })) : []),
      ]
    : [];
  await fewerDb(ctx)?.prefetch([...sessions.filter((s) => s.finalized_at).map((s) => ({ kind: 'all' as const, ...reopenBlockersRead(s.id) })), ...laterReads]);
  for (const s of sessions) if (s.finalized_at) blockers.set(s.id, await reopenBlockers(ctx, s.id));
  const recent = recentAuditRead(group.id);
  const { results: auditRows } = await ctx.db
    .prepare(recent.sql)
    .bind(...recent.values)
    .all<{ id: string; session_id: string | null; actor_label: string; action: string; details_json: string; created_at: string }>();
  const auditEntries: AuditEntry[] = auditRows.map((a) => ({
    id: a.id,
    sessionId: a.session_id,
    actorLabel: a.actor_label,
    action: a.action,
    details: safeParse(a.details_json),
    createdAt: a.created_at,
  }));
  // Late drops per person, ever. Organizer only.
  const late = lateDropsRead(group.id);
  const lateRows = await ctx.db
    .prepare(late.sql)
    .bind(...late.values)
    .all<{ id: string; n: number }>();
  const lateDrops = new Map(lateRows.results.map((r) => [r.id, Number(r.n)]));
  // Sessions each person has played, ever: in, not canceled, over, and not marked "did not play" at finalize.
  const playedQ = playedCountsRead(group.id, ctx.nowIso, guests);
  const playedRows = await ctx.db
    .prepare(playedQ.sql)
    .bind(...playedQ.values)
    .all<{ id: string; guest: string | null; games: string }>();
  const played = tallyPlayed(playedRows.results);
  // Zip 23 "Totals refresh" (server/totalsRefresh.ts): the new Totals look, only while on (off: this answer is exactly main's).
  const totals = await totalsRefreshFlags(ctx, group.id);
  // Zip 43 "Venue charge alert" (server/venueAlert.ts): the amber "should have charged you" cards at the top of Home and the two charge days in
  // Settings > Money, only while on (off: this answer is exactly main's and nothing more is read).
  const venue = await venueAlertFlags(ctx, group.id);
  const venueNow = venue.on ? await venueAlertsNow(ctx, group, venue.forAll) : null;
  // Zip 32 "Players sheet redo" (server/playersSheetRedo.ts): the new Players sheet look, only while on (off: this answer is exactly main's).
  const playersSheet = await playersSheetRedoFlags(ctx, group.id);
  // Zip 34 "Check-in pay line" (server/checkInPay.ts): a pay line in the Check-in text, only while on (off: this answer is exactly main's).
  const checkInPay = await checkInPayFlags(ctx, group.id);
  // Zip 35 "Tap guard fix" (server/tapGuardFix.ts): which fast tap the page ignores, only while on (off: this answer is exactly main's).
  const tapGuard = await tapGuardFixFlags(ctx, group.id);
  // Zip 51b "Money change note" (server/moneyNote.ts): the Settings row only (off: this answer is exactly main's).
  const moneyNoteRow = await moneyNoteForAll(ctx.db, group.id);
  // Zip 42 "Guest spot" (server/guestSpot.ts): Add a guest on the Players sheet, only while on (off: this answer is exactly main's).
  const guestSpot = await guestSpotFlags(ctx, group.id);
  // Zip 183 "Pickup tourney" (server/quick.ts): the gear row and its cards, only while on (its one read rode the trip above).
  const quick = await quickFlags(ctx, group.id);
  // Zip 55 "Tournaments": the view the stamp built above (Zip 62), else (it could not be built there) built here as before.
  const tourView = tour.on ? (stampTour !== undefined ? stampTour : await adminTournamentFor(ctx, group)) : null;
  const hiddenTournaments = tour.on ? await hiddenTournamentsView(ctx.db, group) : null;
  // Zip 85: tournament tickets owed after a Didn't pay on the night, and an I paid on one waiting (Money and Home; rode the trip above).
  const ticketsOwed = tour.on ? await ticketsOwedAdmin(ctx, group.id) : [];
  // Zip 160: the I paids no Venmo email has been seen for (the "Check Ryan's $14" cards; the page shows each 5 minutes after the tap, or at
  // once for "Pays another way"). From the rows read above and one small read that rode the trip above.
  const venmo = await venmoHome(ctx, group.id);
  // Zip 175: the payments the site could not match, one quiet card each, only while Venmo auto-paid is on. From rows already read. A finished one
  // (its seat was marked paid somewhere else, or 14 days old) is deleted after this answer is sent.
  const held = venmo.held.length ? venmoCardsOf(venmo.held, { sessions, rosters, ledger, players, group, organizerId, tour: tourView, tourForAll: tour.forAll, byMail: venmo.byMail }, ctx.nowMs) : { cards: [], gone: [] };
  // Off: no cards. The view-only PIN never sees who paid Alex.
  if (held.cards.length && (viewOnlyCookie(ctx) || !(await venmoAutoPaidOn(ctx, group.id)))) held.cards = [];
  const house = houseCards({ nowMs: ctx.nowMs, tz: group.timezone, detail: venmo.house, sessions, viewOnly: viewOnlyCookie(ctx) });
  // Zip 186: an Apply to two games that stopped between them is put right (server/venmoTap.ts).
  for (const h of venmo.held) if (planPart(h.reason) && h.reason! < turnFloor(ctx.nowMs) && !viewOnlyCookie(ctx)) ctx.waitUntil(import('./venmoTap').then((x) => x.mend(ctx, h.id)).catch(() => {}));
  if (held.gone.length) ctx.waitUntil(settleHeld(ctx, group.id, held.gone).catch(() => {}));
  const payChecks = payChecksOf({
    sessions,
    rosters,
    ledger,
    prices: (s, roster) => sharesFor(s, roster, settings),
    players,
    organizerId,
    tour: tourView,
    owed: ticketsOwed,
    seen: venmo.seen,
    // An email did come for these: their own card asks, so "nothing in your email yet" would be wrong and a second card for one payment.
  }).filter((c) => !held.cards.some((h) => h.playerId === c.playerId && (c.kind === 'game' ? h.sessionId === c.sessionId : h.tournamentId === c.tournamentId)));
  // Zip 95 (🎾95.level check): after a tournament ends, who played above their level (the card at the top of Home; the read rode the trip above).
  const levelCheck = tour.on ? await levelCheckAdmin(ctx, group, organizerId) : null;
  // Zip 108 (🎾108.badges): Activity entries by anyone but the organizer since this phone last left History (capped; the read rode the trip above).
  const seen = seenParam(ctx);
  const historyNew = seen ? await historyNewCount(ctx, group.id, seen) : null;
  // Zip 30 "Acting for others" (server/actingForOthers.ts): the Home card's rows, only while on (off: this answer is exactly main's and the
  // phone-code read never runs). Organizer only; the organizer's own player name is never flagged.
  const acting = await actingOthersFlags(ctx, group.id);
  const actingRows = acting.on
    ? (await actingOthersPicture(ctx.db, group.id, ctx.nowMs, [group.organizer_name, players.find((p) => p.id === organizerId)?.display_name])).rows
    : null;
  // Zip 24 "Booking hours" (server/bookingHours.ts): the tap-to-pick times and the hours rule, only while on (off: this answer is exactly main's).
  const hours = await bookingHoursFlags(ctx, group.id);
  const swap = await zip13Flags(ctx, group.id, 'swapButton');
  const undo = await zip13Flags(ctx, group.id, 'adminUndo');
  // Zip 14 (server/gameDay.ts): the Court row and each game's court, only while on (off: this answer is exactly main's).
  const gameDay = await gameDayCardFlags(ctx, group.id);
  const month = redo.on ? await monthPlayedCounts(ctx, group) : null;
  // Zip 188 "Auto finalize" (server/autoFinalize.ts): the line on a game that waits for Finalize, and the card after the clock did it. From rows
  // already read. Off: no line.
  const marks = await loadMarks(ctx.db, group.id, ctx.nowMs);
  const autoSince = autoFinalizeAllowed(ctx.env.AUTO_FINALIZE) ? venmo.autoSince : null;
  const autoLineOf = (s: SessionRow) => (autoSince && !s.finalized_at ? autoLine({ session: s, roster: rosters.get(s.id) ?? [], marks: marks.rows, organizerId, onSince: autoSince, nowMs: ctx.nowMs, tz: group.timezone }) : null);
  const autoDone = sessions.flatMap((s) => autoDoneCard({ session: s, marks: marks.rows, ledger, nameOf: (id) => (rosters.get(s.id) ?? []).find((r) => r.player_id === id)?.display_name ?? 'Player', tz: group.timezone }) ?? []);
  const sessionViews = sessions.map((s) => {
    const view = adminSessionView(s, rosters.get(s.id) ?? [], players, ctx.nowMs, settings, group.timezone, organizerId, potFor(s.id), s.status === 'canceled' ? (charges.get(s.id) ?? null) : null, blockers.get(s.id) ?? { spent: [], requested: [] }, timeShift, soloId);
    return {
      ...view,
      ...historyMarks(view, s, rosters.get(s.id) ?? [], creditSessionIds, charges, organizerId, ctx.nowMs),
      ...((a) => (a ? { autoFinal: a } : {}))(autoLineOf(s)),
      hiddenFromPlayers: hiddenIds.has(s.id),
      ...(moneyRework && listHidden.has(s.id) ? { hiddenFromList: true } : {}),
      ...(gameDay.on && courtOrNull(s.court) !== null ? { courtNum: courtOrNull(s.court)! } : {}),
      // Zip 172: the second court of a 2-court game, under the same switch as the first.
      ...(gameDay.on && s.courts === 2 && courtOrNull(s.court2) !== null ? { courtNum2: courtOrNull(s.court2)! } : {}),
    };
  });
  // Zip 15 (server/secondChance.ts): the Home cards, only while on (off: this answer is exactly main's).
  const secondChance = await secondChanceFlags(ctx, group.id);
  // Zip 121 "CourtReserve sync" (server/courtReserve.ts): the court alert cards, only while on (off: this answer is exactly main's). Its one
  // read rode the shared trip above; a read older than 10 minutes starts a fresh one after this answer is sent.
  const crView = cr.on
    ? courtReserveHome(ctx, group, await crRowsFor(ctx.db, group.id, ctx.nowMs), sessions, new Map(sessionViews.map((s) => [s.id, s.confirmedCount])), crTourOf(tourView))
    : null;
  // Zip 31 "Extended time": while on, the game each player's extra time rides on (the same rule as their own screen, server/player.ts
  // extRideOn), so the organizer's row for that game shows "$17 (incl. $3 extension)" and its Mark paid takes both. From the rows loaded above.
  const extOnSeats = (await extendedTimeFor(ctx, group.id)) ? extRideOnSeats(sessions, rosters, ledger, reserved, settings, group.timezone, ctx.nowMs, timeShift, await lateFeesFor(ctx, group.id)) : null;
  return {
    // Signed in with the read-only PIN (server/viewOnly.ts): the screens show "View only". Absent for the real PIN, so its answer is unchanged.
    ...(viewOnlyCookie(ctx) ? { viewOnly: true as const } : {}),
    group: {
      name: group.name,
      timezone: group.timezone,
      venmoUrl: group.venmo_url,
      organizerName: group.organizer_name,
      venueName: group.venue_name,
      venueAddress: group.venue_address,
      zelleNumber: zelleNumberOf(group.settings_json),
      firstSessionDate: group.first_session_date,
      settings,
      // Zip 81: the venue hours (normal week and special entries), only while Booking hours is on (off: this answer is exactly main's).
      ...(hours.on ? { venueHours: venueHoursOf(group.settings_json) } : {}),
      playerLink: playerLinkFor(ctx, group),
      privateLink: `${ctx.url.origin}/g/${group.group_key}`,
      openAccess: !!group.open_access,
      hasGroupWord: !!group.group_word_hash,
    },
    players: players.map((p) => ({ ...adminPlayerView(p), lateDrops: lateDrops.get(p.id) ?? 0, played: played.get(p.id) ?? 0, ...(listSpent ? { spentCents: spent.get(p.id) ?? 0 } : {}), ...(adminR2 && hiddenByOrganizer.has(p.id) ? { adminHidden: true } : {}), ...(month ? { monthPlayed: month.counts.get(p.id) ?? 0 } : {}) })),
    sessions: extOnSeats ? withExtOnSeats(sessionViews, extOnSeats) : sessionViews,
    audit: auditEntries,
    hiddenSessions: (await loadHiddenSessions(ctx.db, group, ctx.nowMs)).map((h) => ({ id: h.id, startsAt: h.starts_at, endsAt: h.ends_at })),
    creditLedger,
    refundRequests: await pendingRequestViews(ctx, group),
    payChecks,
    ...(held.cards.length ? { venmoCards: held.cards } : {}),
    // Zip 182: the cards closed with an X on any of the organizer's devices.
    alertsClosed: venmo.closed,
    // Zip 185: the site's own cards (from rows already read).
    ...(house.length ? { house } : {}),
    // Zip 188: a game the clock finalized and credit went back (only then), and the switch's Settings row.
    ...(autoDone.length ? { autoDone } : {}),
    ...(venmo.autoSince ? { autoFinalizeForAll: true as const } : {}),
    organizerPlayerId: organizerId,
    paymentClaims: sessions.flatMap((s) =>
      (rosters.get(s.id) ?? [])
        .filter((r) =>
          isPaymentClaim(
            {
              status: r.status,
              paymentStatus: r.payment_status,
              selfPaid: !!r.self_paid_at,
              refundedAt: r.refunded_at,
              isOrganizer: r.player_id === organizerId,
              played: s.finalized_at && r.played === 0 ? false : null,
            },
            s.status === 'canceled',
          ) && !lateFeeKind(r, s),
        )
        .map((r) => {
          // What they said they sent: the payment minus credit (and cash held) already on the seat.
          const seat = seatCredit(ledger, s.id, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });
          const cents = Math.max(0, (r.payment_amount_cents ?? 0) - seat.usedCents - seat.cashCents);
          const why = s.status === 'canceled' ? ('canceled' as const) : r.status === 'confirmed' ? ('not_played' as const) : ('dropped' as const);
          return { sessionId: s.id, startsAt: s.starts_at, playerId: r.player_id, name: r.display_name, cents, why };
        }),
    ),
    me: await organizerPlayer(ctx, group, false),
    taskMarks: marks.marks,
    courtBookedAt: marks.courtBookedAt,
    alerts: await alertsView(ctx, group.id),
    now: ctx.nowIso,
    version,
    timeShift,
    timeShiftForAll: await timeShiftForAll(ctx.db, group.id),
    motion: await motionAdminFor(ctx, group.id),
    motionPlayersForAll: await motionForAll(ctx, group.id, 'player'),
    motionAdminForAll: await motionForAll(ctx, group.id, 'admin'),
    payAlwaysForAll: await payAlwaysForAll(ctx.db, group.id),
    adminV2: await adminV2For(ctx, group.id),
    payNoteForAll: await payNoteForAll(ctx.db, group.id),
    playerFix1ForAll: await playerFix1ForAll(ctx.db, group.id),
    paySheetForAll: await paySheetForAll(ctx.db, group.id),
    adminV2ForAll: await adminV2ForAll(ctx.db, group.id),
    adminR2,
    adminR2ForAll: await adminR2ForAll(ctx.db, group.id),
    adminR3,
    adminR3ForAll: await adminR3ForAll(ctx.db, group.id),
    lateFees: await lateFeesFor(ctx, group.id),
    lateFeesForAll: await lateFeesForAll(ctx.db, group.id),
    textsR2: await textsR2For(ctx, group.id),
    textsR2ForAll: await textsR2ForAll(ctx.db, group.id),
    lateFeeSplit: await lateFeeSplitSwitch(ctx, group.id),
    lateFeeSplitForAll: await lateFeeSplitForAll(ctx.db, group.id),
    moneyRework,
    moneyReworkForAll: await moneyReworkForAll(ctx.db, group.id),
    ...((await instantTapsFor(ctx, group.id)) ? { instantTaps: true } : {}),
    instantTapsForAll: await instantTapsForAll(ctx.db, group.id),
    ...((await adjustCreditFor(ctx, group.id)) ? { adjustCredit: true } : {}),
    adjustCreditForAll: await adjustCreditForAll(ctx.db, group.id),
    ...((await venmoRequestFor(ctx, group.id)) ? { venmoRequest: true } : {}),
    venmoRequestForAll: await venmoRequestForAll(ctx.db, group.id),
    // Zip 159 "Venmo auto-paid": the Settings row's state (the shared switch read: no new trip).
    venmoAutoPaidForAll: !!(await ctx.db.prepare(SWITCH_READ).bind(group.id, VENMO_AUTO_PAID_TASK).first().catch(() => null)),
    homeCollapseForAll: await homeCollapseForAll(ctx.db, group.id),
    ...((await tonightGlowFor(ctx, group.id)) ? { tonightGlow: true } : {}),
    tonightGlowForAll: await tonightGlowForAll(ctx.db, group.id),
    ...((await colorCleanupFor(ctx, group.id)) ? { colorCleanup: true } : {}),
    colorCleanupForAll: await colorCleanupForAll(ctx.db, group.id),
    ...((await playerCardsFor(ctx, group.id)) ? { playerCardsSimple: true } : {}),
    playerCardsSimpleForAll: await playerCardsForAll(ctx.db, group.id),
    ...((await lastCallFor(ctx, group.id)) ? { lastCallTexts: true } : {}),
    lastCallTextsForAll: await lastCallForAll(ctx.db, group.id),
    // Zip 9. "Short games" for this screen is what requireAdmin put on the group (the same answer every price on it used).
    ...(group.short_games === true ? { shortGames: true } : {}),
    // Zip 24: the 2.5 and 3 hour rows are priced (Booking hours on for everyone). The picker's price under each length reads it.
    ...(group.long_games === true ? { longGames: true } : {}),
    shortGamesForAll: await shortGamesForAll(ctx.db, group.id),
    ...((await cardTimeFor(ctx, group.id)) ? { cardTimeButtons: true } : {}),
    cardTimeButtonsForAll: await cardTimeForAll(ctx.db, group.id),
    // Zip 11. "Alert cards": the one action-card look for every alert (display only).
    ...((await alertCardsFor(ctx, group.id)) ? { alertCards: true } : {}),
    alertCardsForAll: await alertCardsForAll(ctx.db, group.id),
    // Zip 12 (server/speed.ts): the three speed rows.
    // Only while on, so with all three off this answer is exactly main's (Settings reads a missing one as off).
    ...((await fewerQueriesForAll(ctx.db, group.id)) ? { speedFewerQueriesForAll: true } : {}),
    ...((await directLoadForAll(ctx.db, group.id)) ? { speedDirectLoadForAll: true } : {}),
    ...((await lastScreenForAll(ctx.db, group.id)) ? { speedLastScreenForAll: true } : {}),
    // Zip 12 step C, Instant admin: only while on (off: the answer is exactly as before).
    // One read of the row for both flags.
    ...(await lastScreenAdminFlags(ctx, group.id)),
    // "Seat dots": every empty seat a dashed ring (display only).
    ...((await seatDotsFor(ctx, group.id)) ? { seatDots: true } : {}),
    seatDotsForAll: await seatDotsForAll(ctx.db, group.id),
    ...(redo.on ? { playersRedo: true as const, playersRedoMonth: month!.label } : {}),
    ...(redo.forAll ? { playersRedoForAll: true as const } : {}),
    ...(swap.on ? { swapButton: true as const } : {}),
    ...(swap.forAll ? { swapButtonForAll: true as const } : {}),
    ...(undo.on ? { adminUndo: true as const } : {}),
    ...(undo.forAll ? { adminUndoForAll: true as const } : {}),
    ...(totals.on ? { totalsRefresh: true as const } : {}),
    ...(totals.forAll ? { totalsRefreshForAll: true as const } : {}),
    ...(venueNow ? { venueAlert: true as const, venueAlerts: venueNow.alerts, venueDays: venueNow.days } : {}),
    ...(venue.forAll ? { venueAlertForAll: true as const } : {}),
    ...(spentMatch.on ? { spentTotals: true as const } : {}),
    ...(spentMatch.forAll ? { spentTotalsForAll: true as const } : {}),
    ...(cheaper.forAll ? { cheaperFixForAll: true as const } : {}),
    ...(checkInPay.on ? { checkInPay: true as const } : {}),
    ...(checkInPay.forAll ? { checkInPayForAll: true as const } : {}),
    ...(tapGuard.on ? { tapGuardFix: true as const } : {}),
    ...(tapGuard.forAll ? { tapGuardFixForAll: true as const } : {}),
    ...(moneyNoteRow ? { moneyNoteForAll: true as const } : {}),
    ...(guestSpot.on ? { guestSpot: true as const } : {}),
    ...(guestSpot.forAll ? { guestSpotForAll: true as const } : {}),
    ...(tour.on ? { tournaments: true as const } : {}),
    ...(tourView ? { tournament: tourView } : {}),
    ...(hiddenTournaments ? { hiddenTournaments } : {}),
    ...(ticketsOwed.length ? { ticketsOwed } : {}),
    ...(levelCheck ? { levelCheck } : {}),
    ...(seen && historyNew !== null ? { historyNew, historySeen: seen } : {}),
    ...(tour.forAll ? { tournamentsForAll: true as const } : {}),
    ...(quick.on ? { quickTourney: true as const } : {}),
    ...(quick.forAll ? { quickTourneyForAll: true as const } : {}),
    ...(quick.on && stampQuick?.length ? { quick: stampQuick } : {}),
    // Zip 94 (server/earlyBird.ts): Early bird pricing's Settings row, only while on (the one read of every switch row, no trip).
    ...((await earlyBirdForAll(ctx.db, group.id)) ? { earlyBirdForAll: true as const } : {}),
    // Zip 130 (server/overachiever.ts): the Overachiever award's Settings row, only while on (the same one read of every switch row, no trip).
    ...((await overachieverForAll(ctx.db, group.id)) ? { overachieverForAll: true as const } : {}),
    // Zip 117: the kill switch (EARLY_BIRD=off, no read): Create then shows no early rows, as the gear sheet.
    ...(earlyBirdAllowed(ctx.env.EARLY_BIRD) ? {} : { earlyBirdKilled: true as const }),
    // Preview only (PREVIEW_CALM exists only in [env.preview.vars]): the Tournament test page, while the switch is on. Never on live.
    ...((tour.on || quick.on) && previewSiteFor(ctx) ? { tournamentTest: true as const } : {}),
    ...(playersSheet.on ? { playersSheetRedo: true as const } : {}),
    ...(playersSheet.forAll ? { playersSheetRedoForAll: true as const } : {}),
    ...(actingRows ? { actingOthers: actingRows } : {}),
    ...(acting.forAll ? { actingOthersForAll: true as const } : {}),
    ...(hours.on ? { bookingHours: true as const } : {}),
    ...(hours.forAll ? { bookingHoursForAll: true as const } : {}),
    ...(gameDay.on ? { gameDayCard: true as const } : {}),
    ...(gameDay.forAll ? { gameDayCardForAll: true as const } : {}),
    // Zip 16 "After-game cards" (server/afterGame.ts): its Settings row, only while on.
    ...((await afterGameCardForAll(ctx.db, group.id)) ? { afterGameCardForAll: true as const } : {}),
    // Zip 38 (server/christmasSkin.ts): its Settings row (Just me or Everyone), only while not off.
    ...(await (async () => {
      const mode = await christmasSkinMode(ctx.db, group.id);
      return mode === 'off' ? {} : { christmasSkinMode: mode };
    })()),
    // Zip 37 (server/homeScreenTip.ts, server/gameDayText.ts): the two Settings rows only, only while on (the admin screens do not change).
    ...((await homeScreenTipForAll(ctx.db, group.id)) ? { homeScreenTipForAll: true as const } : {}),
    ...((await gameDayTextForAll(ctx.db, group.id)) ? { gameDayTextForAll: true as const } : {}),
    ...(secondChance.on ? { secondChance: await secondChanceView(ctx, group, sessions, rosters, organizerId, sessionViews, playerLinkFor(ctx, group)) } : {}),
    ...(secondChance.forAll ? { secondChanceForAll: true as const } : {}),
    ...(crView ? { courtReserve: crView } : {}),
    ...(cr.forAll ? { courtReserveForAll: true as const } : {}),
    // Zip 123 (server/alertsCleanup.ts): the Settings row, and the two new Home cards and the cancel card's early start while on.
    ...((await alertsCleanupOn(ctx, group.id)) ? { alertsCleanup: true as const } : {}),
    // Zip 21 (server/errorAlerts.ts): the Settings row only (no screen changes; the alerts go to Telegram).
    ...((await errorAlertsForAll(ctx.db, group.id)) ? { errorAlertsForAll: true as const } : {}),
    // Zip 17 (server/unpaidNudge.ts): the Settings row only (admin screens do not change).
    ...((await unpaidNudgeForAll(ctx.db, group.id)) ? { unpaidNudgeForAll: true as const } : {}),
    // Zip 31 "Extended time" (server/extension.ts): the Settings row, and while on for this phone the flag and every share still owed or
    // waiting for a confirm (from the rows loaded above, no extra read). Off: not there, so this answer is exactly main's.
    ...((await extendedTimeForAll(ctx.db, group.id)) ? { extendedTimeForAll: true as const } : {}),
    ...((await extendedTimeFor(ctx, group.id)) ? { extendedTime: true as const } : {}),
    // The shares still owed or waiting for a confirm: while on, and also after it is turned off while some are still open (a debt or an
    // I paid made while it was on can always be settled). With no extra time ever used: not there, so the answer is exactly main's.
    ...(() => {
      const open = extRowsOf(sessions, rosters).filter((x) => x.owedCents > 0 || x.claimCents > 0);
      return open.length > 0 ? { extensionOwed: open.map((x) => ({ sessionId: x.sessionId, startsAt: x.startsAt, minutes: x.minutes, playerId: x.playerId, name: x.name, shareCents: x.shareCents, owedCents: x.owedCents, claimCents: x.claimCents })) } : {};
    })(),
    // Preview only (shared/previewCalm.ts): never on live.
    ...(previewCalmFor(ctx) ? { previewCalm: true as const } : {}),
    // Zip 172, preview only (PREVIEW_CALM): what a 2-court game dropping under 8 would have sent on Telegram. Live: no read, not there.
    ...(await (async () => {
      // Only with a 2-court game on the list (sessions are loaded above): otherwise no read at all, preview or not.
      if (!sessions.some((x) => x.courts === 2)) return {};
      const would = await secondCourtWouldSend(ctx, group.id);
      return would && would.length ? { court2WouldSend: would } : {};
    })()),
    ...(moneyRework ? { hiddenGames: await hiddenGamesView(ctx, group.id, markedHidden, creditSessionIds, charges, soloId), gameMonthCounts: await gameMonthCounts(ctx, group, listHidden) } : {}),
    // Zip 184: how far the games above reach, and whether "Older" has anything left to bring.
    history: {
      since,
      cutoff: new Date(cutoffMs).toISOString(),
      // (A demo copy built from an older database layout cannot be asked: no button there.)
      more: !!(await firstOf(ctx.db, olderLeftOf(ctx, group, cutoffMs)).catch(() => null)),
    },
  };
}

/**
 * The link to send players: the plain site address when it's open to
 * anyone, otherwise the long private link.
 */
export function playerLinkFor(ctx: Ctx, group: GroupRow): string {
  if (!group.open_access) return `${ctx.url.origin}/g/${group.group_key}`;
  return (ctx.env.SITE_URL || ctx.url.origin).replace(/\/$/, '');
}

/** Visible sessions from the last 90 days on, their rosters, and the credit pot. */
const moneyPictureOf = (ctx: Ctx, group: GroupRow, olderThanMs?: number) => moneyPicture(ctx.db, group, ctx.nowMs, olderThanMs);

/**
 * Zip 184: what History needs to know about a past game. `pastOpen`: still waiting on money or an answer, so it is listed however old.
 * `emptyGame`: nobody in (the organizer alone counts as nobody) and no money on it, so it is left out. Screen only: nothing changes.
 */
function historyMarks(view: AdminSessionView, row: SessionRow, roster: RosterRow[], creditSessionIds: Set<string>, charges: Map<string, number>, organizerId: string | null, nowMs: number): { pastOpen?: true; emptyGame?: true } {
  if (Date.parse(row.ends_at) > nowMs) return {};
  const nobody = onlyOrganizerIn(roster, organizerId) || !roster.some((r) => r.status === 'confirmed');
  if (nobody && !sessionHasMoney(row, roster, creditSessionIds, charges, organizerId)) return { emptyGame: true };
  const open =
    view.needsFinalize ||
    (row.status !== 'canceled' && !row.finalized_at && !nobody) ||
    view.roster.some((r) => !r.isOrganizer && (r.owesCents > 0 || (r.selfPaid && r.paymentStatus === 'paid' && !r.refundedAt))) ||
    roster.some((r) => (r.ext_claim_cents ?? 0) > 0 || (r.ext_cents ?? 0) > (r.ext_credit_cents ?? 0) + (r.ext_paid_cents ?? 0) + (r.ext_claim_cents ?? 0));
  return open ? { pastOpen: true } : {};
}

function safeParse(s: string): Record<string, unknown> {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

async function adminSession(ctx: Ctx): Promise<{ group: GroupRow; session: SessionRow }> {
  const group = await requireAdmin(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  return { group, session };
}

export async function updateBooking(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const next = {
    booking_status: v.oneOf(body.bookingStatus, 'bookingStatus', ['needs_booking', 'booked'] as const), // Zip 86 round 2: no 'unavailable' (the old court Waitlist)
    venue_name: v.optionalText(body.venueName, 'venueName', 80),
    venue_booking_url: v.optionalUrl(body.venueBookingUrl, 'venueBookingUrl'),
    reservation_reference: v.optionalText(body.reservationReference, 'reservationReference', 80),
    court_cost_cents: v.cents(body.courtCostCents, 'courtCostCents'),
    cancellation_deadline_at: v.isoTime(body.cancellationDeadlineAt, 'cancellationDeadlineAt'),
  };
  if (next.cancellation_deadline_at && next.cancellation_deadline_at > session.starts_at) {
    throw new HttpError(400, 'invalid_cancellationDeadlineAt', 'The cancellation deadline must be before the session starts.');
  }
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, val] of Object.entries(next)) {
    const before = session[k as keyof SessionRow];
    if (before !== val) changes[k] = { from: before, to: val };
  }
  if (Object.keys(changes).length === 0) return { ok: true, changed: false };
  const status = session.status === 'canceled' ? 'canceled' : next.booking_status === 'booked' ? 'booked' : 'planned';
  const upd = await ctx.db
    .prepare(
      `UPDATE sessions SET booking_status = ?, venue_name = ?, venue_booking_url = ?, reservation_reference = ?,
         court_cost_cents = ?, cancellation_deadline_at = ?, status = ?, updated_at = ?
       WHERE id = ? AND (status = 'canceled') = (? = 'canceled')`,
    )
    .bind(
      next.booking_status,
      next.venue_name,
      next.venue_booking_url,
      next.reservation_reference,
      next.court_cost_cents,
      next.cancellation_deadline_at,
      status,
      ctx.nowIso,
      session.id,
      session.status,
    )
    .run();
  // A cancel landed in between: never bring a canceled game back from here.
  if (upd.meta.changes !== 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  await audit(ctx.db, group.id, session.id, 'booking_updated', changes, ctx.nowIso);
  if (changes.booking_status) await recordCourtBooked(ctx.db, group.id, session.id, next.booking_status === 'booked', ctx.nowIso);
  return { ok: true, changed: true };
}

export async function decide(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const decision = v.oneOf(body.decision, 'decision', ['try_fill', 'keep', 'cancel', 'reopen'] as const);
  if (decision === 'cancel') {
    if (body.confirm !== true) throw new HttpError(400, 'confirm_required', 'Confirm the cancellation first.');
    // Already canceled (a double tap or a retry): money still on it, if a cut-off request left any, goes back now.
    if (session.status === 'canceled') {
      await cancelWithMoney(ctx, group, session, null);
      return { ok: true, changed: false };
    }
    if (session.finalized_at) throw new HttpError(409, 'finalized', 'This game is finalized. Reopen it on the Money tab first.');
    // "Were you charged for this court?" is only asked within 12 hours of the start.
    // A Yes counts as that canceled game's court cost; it is kept with the cancel in the Activity log.
    const askedCharge = ctx.nowMs >= Date.parse(session.starts_at) - CHARGE_ASK_HOURS * 3600_000 && ctx.nowMs < Date.parse(session.starts_at);
    const reason = v.cancelReason(body.reason);
    // Late fees (shared/lateFees.ts rule 5): inside the 12 hours the question is "Did the venue waive the fee?" (no default).
    // Yes = the cancel below, exactly as before (everyone gets money back as credit). No = no money moves and everyone
    // signed up still owes their $14 (late droppers keep owing too).
    const lateFees = askedCharge && (await lateFeesFor(ctx, group.id));
    if (lateFees) {
      if (typeof body.venueWaived !== 'boolean') throw new HttpError(400, 'answer_needed', 'Did the venue waive the fee or give you credit toward the next booking? Pick Yes or No.');
      if (body.venueWaived === false) return cancelFeeKept(ctx, group, session, reason, await lateFeeSplitFor(ctx, group.id));
    }
    // "Money page rework": the sheet asks "Were you charged?" at any time before the game, so an amount is taken outside the 12 hours too.
    const chargeAnswerable = (askedCharge || (ctx.nowMs < Date.parse(session.starts_at) && (await moneyReworkFor(ctx, group.id)))) && !lateFees;
    const chargedCents = chargeAnswerable ? (v.cents(body.chargedCents, 'chargedCents') ?? 0) : 0;
    const { changed, returned, back } = await cancelWithMoney(
      ctx,
      group,
      session,
      ctx.db.prepare("UPDATE sessions SET status = 'canceled', canceled_at = ?, canceled_by = 'organizer', cancel_reason = ?, updated_at = ? WHERE id = ? AND status <> 'canceled' AND finalized_at IS NULL").bind(ctx.nowIso, reason, ctx.nowIso, session.id),
    );
    if (!changed) {
      // A second tap that lost the race to the first: already canceled, nothing more to do.
      if ((await getSession(ctx.db, group.id, session.id))?.status === 'canceled') return { ok: true, changed: false };
      throw new HttpError(409, 'changed', 'This game just changed. Look again.');
    }
    await audit(ctx.db, group.id, session.id, 'session_canceled', { startsAt: session.starts_at, chargedCents, creditReturnedCents: returned, creditBackCents: back, ...(reason ? { reason } : {}), ...(lateFees ? { venueWaived: true } : {}) }, ctx.nowIso);
    // Zip 161: a game canceled on the tournament's night (no money on it) leaves Alex's list AND the player screens (server/zip161.ts).
    await hideCanceledOnTourNight(ctx, group, { sessionId: session.id });
    return { ok: true, changed: true };
  }
  if (decision === 'reopen') {
    if (session.status !== 'canceled') return { ok: true, changed: false };
    if (ctx.nowMs >= Date.parse(session.starts_at)) throw new HttpError(409, 'session_started', 'This game already started.');
    // One batch: the game opens again, and a payment that became credit is credit now, so they owe for the
    // reopened game again (and can use that credit).
    // A game canceled with the fee split (LATE_FEE_SPLIT) is a normal game at the flat price again: the split price goes
    // (a canceled game is never finalized, so final_price_cents / final_played_count only ever hold the split), and a
    // seat left paid at the split price owes the difference again (unsplitStatements). Other cancels: as before.
    const wasSplit = !!feeSplitOf(session);
    // An I paid nobody confirmed, at the split price (below $14): Reopen would leave it as a $9 claim on a $14 game, so the
    // organizer confirms it (Mark paid) or clears it (Unmark) first, the same rule as Reopen after Finalize.
    // A reopened game is a live game again: it follows today's price rules, not the lock its cancel may have got (Zip 27, A-01; the lock
    // goes in the batch below).
    const live = { ...session, price_lock: null };
    const flatCents = flatOf(live, settingsOf(group));
    const unconfirmedShort = `SELECT 1 FROM session_players u WHERE u.session_id = ${sqlText(session.id)} AND u.status = 'confirmed' AND u.payment_status = 'paid'
      AND u.refunded_at IS NULL AND u.self_paid_at IS NOT NULL AND COALESCE(u.payment_amount_cents, 0) < ${Math.trunc(flatCents)}`;
    if (wasSplit) {
      const { results: waiting } = await ctx.db
        .prepare(`SELECT p.display_name AS name FROM session_players u JOIN players p ON p.id = u.player_id WHERE ${unconfirmedShort.replace(/^SELECT 1 FROM session_players u WHERE /, '')} ORDER BY p.display_name`)
        .all<{ name: string }>();
      if (waiting.length) throw new HttpError(409, 'unconfirmed_paid', `Can’t reopen: ${waiting.map((u) => u.name).join(' and ')} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it (Unmark) first.`);
    }
    const reopened = `(SELECT canceled_at FROM sessions WHERE id = ${sqlText(session.id)}) IS NULL AND (SELECT updated_at FROM sessions WHERE id = ${sqlText(session.id)}) = ${sqlText(ctx.nowIso)}`;
    const [opened] = await ctx.db.batch([
      ctx.db
        .prepare(
          `UPDATE sessions SET status = CASE WHEN booking_status = 'booked' THEN 'booked' ELSE 'planned' END,
             canceled_at = NULL, canceled_by = NULL, cancel_reason = NULL, admin_decision = NULL, decision_at = NULL,
             ${wasSplit ? 'final_price_cents = NULL, final_played_count = NULL, ' : ''}updated_at = ?
           WHERE id = ? AND status = 'canceled'${wasSplit ? ` AND NOT EXISTS (${unconfirmedShort})` : ''}`,
        )
        .bind(ctx.nowIso, session.id),
      ctx.db
        .prepare(
          `UPDATE session_players SET payment_status = CASE WHEN status = 'confirmed' THEN 'unpaid' ELSE 'not_applicable' END,
             paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, refunded_at = NULL, updated_at = ?1
           WHERE session_id = ?2 AND payment_status = 'paid' AND refunded_at IS NOT NULL
             AND EXISTS (SELECT 1 FROM credit_ledger l WHERE l.kind = 'kept' AND l.session_id = session_players.session_id AND l.player_id = session_players.player_id AND l.ended_at IS NULL)${wasSplit ? `
             AND ${reopened}` : ''}`,
        )
        .bind(ctx.nowIso, session.id),
      ...(wasSplit ? unsplitStatements(ctx.db, session.id, flatOf(live, settingsOf(group)), ctx.nowIso, reopened) : []),
      ctx.db
        .prepare(`DELETE FROM task_log WHERE session_id = ?1 AND task = '${PRICE_LOCK_TASK}' AND kind = 'mark' AND (SELECT canceled_at FROM sessions WHERE id = ?1) IS NULL`)
        .bind(session.id),
    ]);
    // A split game whose reopen was stopped by an I paid landing at that moment: nothing moved (every statement above checks it).
    if (wasSplit && opened.meta.changes !== 1) {
      // A second Reopen tap that lost the race to the first: already open, nothing more to do.
      if ((await getSession(ctx.db, group.id, session.id))?.status !== 'canceled') return { ok: true, changed: false };
      throw new HttpError(409, 'changed', 'This game just changed. Look again.');
    }
    // A reopened game is a normal game again: it shows to players (a hide only ever applies to a canceled game).
    await setHiddenFromPlayers(ctx.db, group.id, session.id, false, ctx.nowIso);
    await audit(ctx.db, group.id, session.id, 'session_reopened', {}, ctx.nowIso);
    return { ok: true, changed: true };
  }
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  await ctx.db
    .prepare('UPDATE sessions SET admin_decision = ?, decision_at = ?, updated_at = ? WHERE id = ?')
    .bind(decision, ctx.nowIso, ctx.nowIso, session.id)
    .run();
  await audit(ctx.db, group.id, session.id, `decision_${decision}`, {}, ctx.nowIso);
  return { ok: true, changed: true };
}

/**
 * Cancel a game and give everyone's money back as credit, in ONE batch:
 * credit they used goes back to their pot, and what each other player paid
 * in cash becomes a new credit entry (never the organizer's court payment).
 * `cancel` is the statement that cancels the game (null when it already is:
 * then only money a cut-off request left on it moves). Logs each player's
 * money back in the Activity log.
 */
async function cancelWithMoney(ctx: Ctx, group: GroupRow, session: SessionRow, cancel: D1PreparedStatement | null): Promise<{ changed: boolean; returned: number; back: number }> {
  const money = seatMoneyBackStatements(ctx.db, {
    groupId: group.id,
    sessionId: session.id,
    playerId: null,
    organizerId: await organizerIdOf(ctx.db, group),
    reason: 'canceled',
    nowIso: ctx.nowIso,
    when: (sp) => `(SELECT status FROM sessions WHERE id = ${sp}.session_id) = 'canceled'`,
  });
  // Open late-drop debts (shared/lateFees.ts) come back with everything else: the game is off, nobody owes. Never on a
  // game canceled with the fee kept ("Did the venue waive the fee?" No): there, a second tap moves nothing.
  const lateDrops = ctx.db
    .prepare(
      `UPDATE session_players SET late_drop_done_at = ?1, updated_at = ?1
       WHERE session_id = ?2 AND ${OPEN_LATE_DROP('session_players')}
         AND (SELECT status FROM sessions WHERE id = ?2) = 'canceled' AND COALESCE((SELECT canceled_by FROM sessions WHERE id = ?2), '') <> '${FEE_KEPT}'`,
    )
    .bind(ctx.nowIso, session.id);
  const statements = [lateDrops, ...money, finishLateDropClear(ctx.db, session.id, ctx.nowIso, null)];
  const out = await ctx.db.batch(cancel ? [cancel, ...statements] : statements);
  const changed = !!cancel && out[0].meta.changes === 1;
  const cleared = (
    await ctx.db
      .prepare("SELECT p.display_name AS name, sp.player_id AS id FROM session_players sp JOIN players p ON p.id = sp.player_id WHERE sp.session_id = ? AND sp.status = 'withdrawn' AND sp.late_drop_done_at = ? AND sp.played IS NULL AND sp.late_drop_at IS NOT NULL")
      .bind(session.id, ctx.nowIso)
      .all<{ name: string; id: string }>()
  ).results;
  for (const c of cleared) {
    const back = (await moneyBackAt(ctx.db, session.id, c.id, 'canceled', ctx.nowIso))[0];
    await audit(ctx.db, group.id, session.id, 'late_fee_cleared', { player: c.name, playerId: c.id, why: 'canceled', amountCents: (back?.cashCents ?? 0) + (back?.creditCents ?? 0) }, ctx.nowIso);
  }
  const moved = await moneyBackAt(ctx.db, session.id, null, 'canceled', ctx.nowIso);
  const names = new Map((await loadRoster(ctx.db, session.id)).map((r) => [r.player_id, r.display_name]));
  for (const m of moved) {
    if (m.cashCents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: names.get(m.playerId) ?? 'A player', playerId: m.playerId, amountCents: m.cashCents, reason: 'canceled' }, ctx.nowIso);
  }
  return { changed, returned: moved.reduce((s, m) => s + m.creditCents, 0), back: moved.reduce((s, m) => s + m.cashCents, 0) };
}

/**
 * Cancel inside the 12 hours with "Did the venue waive the fee?" answered No (LATE_FEES): the game is canceled,
 * canceled_by 'organizer_fee_kept', and NO money moves. Everyone who was in still owes their $14 (cash stays paid,
 * credit stays spent, unpaid stays owed), and so do open late drops. Reopen makes it a normal game again. The court
 * cost counts as charged in Money (the venue charged it), kept with the cancel in the Activity log like before.
 */
async function cancelFeeKept(ctx: Ctx, group: GroupRow, session: SessionRow, reason: string | null, split = false) {
  const organizerId = await organizerIdOf(ctx.db, group);
  // The late-cancel split (LATE_FEE_SPLIT, shared/lateFees.ts): N = everyone confirmed right now (the organizer too when
  // they are in, as Finalize counts them). With 5 or more, every seat in owes the price a played game would have, stored
  // on the game (final_price_cents, final_played_count; it is never finalized), and whatever a seat holds above that
  // comes back as credit in this same batch. The whole batch only goes ahead if no seat or credit on the game changed
  // since it was read (the same check Finalize makes), so the amounts below are exactly right or nothing happens.
  const plan = split ? await splitPlan(ctx, group, session, organizerId) : null;
  const claimed = plan
    ? `EXISTS (SELECT 1 FROM sessions WHERE id = ${sqlText(session.id)} AND canceled_at = ${sqlText(ctx.nowIso)} AND canceled_by = '${FEE_KEPT}' AND final_price_cents = ${plan.priceCents} AND finalized_at IS NULL)`
    : '';
  // Zip 42 "Guest spot": a seat with its guest in keeps two shares (plan.units / trim.units: 1 for every seat without a guest).
  const seatMoves = plan ? plan.seats.map((seat, i) => splitSeatStatements(ctx.db, { groupId: group.id, sessionId: session.id, seat, priceCents: plan.priceCents * plan.units[i], nowIso: ctx.nowIso, guard: claimed })) : [];
  // Zip 39 ("Made cheaper after paying", server/cheaperFix.ts): no split, and a seat holds MORE than the fee (the game was made cheaper after
  // they paid). Each such seat keeps exactly the fee and the rest comes back as credit, with the split's own moves. Then, like the split, the
  // cancel only goes ahead if no seat or credit on the game changed since it was read. No such seat (every normal game), or the switch off:
  // nothing here, and the cancel is exactly main's.
  const trim = !plan && (await cheaperFixFor(ctx, group.id, true)) ? await cheaperCancelPlan(ctx, group, session, organizerId) : null;
  const trimmed = `EXISTS (SELECT 1 FROM sessions WHERE id = ${sqlText(session.id)} AND canceled_at = ${sqlText(ctx.nowIso)} AND canceled_by = '${FEE_KEPT}' AND finalized_at IS NULL)`;
  const trimMoves = trim ? trim.seats.map((seat, i) => splitSeatStatements(ctx.db, { groupId: group.id, sessionId: session.id, seat, priceCents: trim.feeCents * trim.units[i], nowIso: ctx.nowIso, guard: trimmed })) : [];
  const [cancel] = await ctx.db.batch([
    plan
      ? ctx.db
          .prepare(
            `UPDATE sessions SET status = 'canceled', canceled_at = ?1, canceled_by = '${FEE_KEPT}', cancel_reason = ?2, final_price_cents = ?4, final_played_count = ?5, updated_at = ?1
             WHERE id = ?3 AND status <> 'canceled' AND finalized_at IS NULL AND ${SPLIT_STATE(session.id)} = ?6`,
          )
          .bind(ctx.nowIso, reason, session.id, plan.priceCents, plan.count, plan.state)
      : trim
        ? ctx.db
            .prepare(
              `UPDATE sessions SET status = 'canceled', canceled_at = ?1, canceled_by = '${FEE_KEPT}', cancel_reason = ?2, updated_at = ?1
               WHERE id = ?3 AND status <> 'canceled' AND finalized_at IS NULL AND ${SPLIT_STATE(session.id)} = ?4`,
            )
            .bind(ctx.nowIso, reason, session.id, trim.state)
        : ctx.db
            .prepare(
              `UPDATE sessions SET status = 'canceled', canceled_at = ?1, canceled_by = '${FEE_KEPT}', cancel_reason = ?2, updated_at = ?1
             WHERE id = ?3 AND status <> 'canceled' AND finalized_at IS NULL`,
            )
            .bind(ctx.nowIso, reason, session.id),
    ...seatMoves.flatMap((m) => m.statements),
    ...trimMoves.flatMap((m) => m.statements),
    // Zip 27 (A-02): a seat that paid less than the fee it now owes (the game was made longer after they paid) owes the rest: its cash is
    // held against it, the way Finalize does it. Only seats this cancel made owe; the split's own moves above already ran.
    ...holdShortCashStatements(ctx.db, {
      sessionId: session.id,
      feeCents: plan ? plan.priceCents : flatOf(session, settingsOf(group)),
      nowIso: ctx.nowIso,
      organizerId,
      seatWhere: (sp) =>
        `${sp}.status = 'confirmed' AND ${
          plan ? claimed : `(SELECT canceled_at FROM sessions WHERE id = ?2) = ?1 AND (SELECT canceled_by FROM sessions WHERE id = ?2) = '${FEE_KEPT}' AND (SELECT finalized_at FROM sessions WHERE id = ?2) IS NULL`
        }`,
    }),
    // A fresh debt on every seat that is in (an old cleared mark from an earlier cancel and reopen does not carry over).
    ctx.db
      .prepare(
        `UPDATE session_players SET late_drop_done_at = NULL, updated_at = ?1
         WHERE session_id = ?2 AND status = 'confirmed' AND late_drop_done_at IS NOT NULL
           AND (SELECT canceled_at FROM sessions WHERE id = ?2) = ?1 AND (SELECT canceled_by FROM sessions WHERE id = ?2) = '${FEE_KEPT}'`,
      )
      .bind(ctx.nowIso, session.id),
    // The organizer never owes on a cancel: their own open late drop ends here (their seat's court payment is untouched).
    ctx.db
      .prepare(
        `UPDATE session_players SET late_drop_done_at = ?1, updated_at = ?1
         WHERE session_id = ?2 AND player_id = ?3 AND ${OPEN_LATE_DROP('session_players')}
           AND (SELECT canceled_at FROM sessions WHERE id = ?2) = ?1 AND (SELECT canceled_by FROM sessions WHERE id = ?2) = '${FEE_KEPT}'`,
      )
      .bind(ctx.nowIso, session.id, organizerId ?? ''),
    finishLateDropClear(ctx.db, session.id, ctx.nowIso, organizerId ?? ''),
    // Anyone NOT in (a paid waitlist seat, a seat that left with money still on it) gets it back as credit, exactly as
    // on any cancel. Seats that owe (everyone in, open late drops) are open late fees, which these statements skip.
    ...seatMoneyBackStatements(ctx.db, {
      groupId: group.id,
      sessionId: session.id,
      playerId: null,
      organizerId,
      reason: 'canceled',
      nowIso: ctx.nowIso,
      when: (sp) => `(SELECT status FROM sessions WHERE id = ${sp}.session_id) = 'canceled'`,
    }),
  ]);
  if (cancel.meta.changes !== 1) {
    if ((await getSession(ctx.db, group.id, session.id))?.status === 'canceled') return { ok: true, changed: false };
    throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  }
  const names = new Map((await loadRoster(ctx.db, session.id)).map((r) => [r.player_id, r.display_name]));
  for (const m of await moneyBackAt(ctx.db, session.id, null, 'canceled', ctx.nowIso)) {
    const splitSeat = !!plan?.seats.some((x) => x.playerId === m.playerId);
    if (m.cashCents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: names.get(m.playerId) ?? 'A player', playerId: m.playerId, amountCents: m.cashCents, reason: 'canceled', ...(splitSeat ? { split: true } : {}) }, ctx.nowIso);
  }
  const chargedCents = courtCostOf(session, settingsOf(group));
  const splitBack = seatMoves.reduce((sum, m) => sum + m.cashBackCents + m.creditBackCents, 0);
  await audit(
    ctx.db,
    group.id,
    session.id,
    'session_canceled',
    {
      startsAt: session.starts_at,
      chargedCents,
      venueWaived: false,
      feeKept: true,
      ...(plan ? { split: { count: plan.count, priceCents: plan.priceCents, creditBackCents: splitBack } } : {}),
      ...(reason ? { reason } : {}),
    },
    ctx.nowIso,
  );
  // Zip 39: credit (not cash) that went back to the pot from a seat paid above the fee: one line each, like the split's below.
  if (trim) {
    for (let i = 0; i < trim.seats.length; i++) {
      const cents = trimMoves[i].creditBackCents;
      if (cents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: names.get(trim.seats[i].playerId) ?? 'A player', playerId: trim.seats[i].playerId, amountCents: cents, reason: 'canceled' }, ctx.nowIso);
    }
  }
  // Credit that went back to the pot from a seat (it was paid with more credit than the split price): one line each,
  // like the cash part above.
  if (plan) {
    for (let i = 0; i < plan.seats.length; i++) {
      const cents = seatMoves[i].creditBackCents;
      if (cents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: names.get(plan.seats[i].playerId) ?? 'A player', playerId: plan.seats[i].playerId, amountCents: cents, reason: 'canceled', split: true }, ctx.nowIso);
    }
  }
  const fresh = (await getSession(ctx.db, group.id, session.id))!;
  const orgRow = organizerId ? (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === organizerId) : undefined;
  if (orgRow && orgRow.status === 'withdrawn' && orgRow.late_drop_done_at === ctx.nowIso && orgRow.late_drop_at) {
    await audit(ctx.db, group.id, session.id, 'late_fee_cleared', { player: orgRow.display_name, playerId: orgRow.player_id, why: 'canceled', amountCents: 0 }, ctx.nowIso);
  }
  for (const r of await loadRoster(ctx.db, session.id)) {
    if (r.status === 'confirmed' && lateFeeKind(r, fresh, r.player_id === organizerId))
      await auditLateFeeOwed(ctx.db, group.id, session.id, r.player_id, 'canceled_late', ctx.nowIso, 'organizer', plan ? lateFeePriceCents('canceled_late', fresh, flatOf(session, settingsOf(group))) : specialFlatOf(session, settingsOf(group)));
  }
  return { ok: true, changed: true, feeKept: true, ...(plan ? { split: { count: plan.count, priceCents: plan.priceCents } } : {}) };
}

/**
 * What the late-cancel split will do (null: nothing, 4 or fewer in). Read before the batch; MONEY_STATE `state` makes the
 * batch refuse if anything changed since. Seats: every confirmed seat but the organizer's, except an unconfirmed I paid
 * (that waits for Mark paid, which applies the split to it then).
 */
async function splitPlan(ctx: Ctx, group: GroupRow, session: SessionRow, organizerId: string | null) {
  // The money state is read FIRST: anything that changes after it (a payment, a join, a drop, credit used or undone) makes
  // the batch refuse, so the seats read below are never older than the check.
  const state = (await ctx.db.prepare(`SELECT ${SPLIT_STATE(session.id)} AS s`).first<{ s: string }>())?.s ?? '';
  const roster = await loadRoster(ctx.db, session.id);
  const confirmed = roster.filter((r) => r.status === 'confirmed');
  // Zip 42: everyone signed up counts, guests too (headCount is confirmed.length when there is no guest).
  const count = headCount(confirmed);
  const priceCents = feeSplitPrice(priceOf(session, settingsOf(group)), count);
  if (priceCents === null) return null;
  const seats: SplitSeat[] = [];
  const units: number[] = [];
  for (const r of confirmed) {
    if (r.player_id === organizerId) continue;
    if (r.payment_status === 'paid' && !r.refunded_at && r.self_paid_at) continue;
    seats.push(await splitSeatOf(ctx, session.id, r));
    units.push(seatUnits(r));
  }
  return { priceCents, count, state, seats, units };
}

/**
 * Zip 39 ("Made cheaper after paying"): the seats a late cancel with the fee kept (no split) trims to the fee: in, not the organizer, not an
 * unconfirmed I paid (a claim waits for Alex), holding more than the fee. Null when there are none (then the cancel is exactly main's).
 * The money state is read FIRST, as in splitPlan, so the seats read below are never older than the cancel's check.
 */
async function cheaperCancelPlan(ctx: Ctx, group: GroupRow, session: SessionRow, organizerId: string | null) {
  const state = (await ctx.db.prepare(`SELECT ${SPLIT_STATE(session.id)} AS s`).first<{ s: string }>())?.s ?? '';
  const feeCents = flatOf(session, settingsOf(group));
  const seats: SplitSeat[] = [];
  const units: number[] = [];
  for (const r of await loadRoster(ctx.db, session.id)) {
    if (r.status !== 'confirmed' || r.player_id === organizerId) continue;
    if (r.payment_status === 'paid' && !r.refunded_at && r.self_paid_at) continue;
    const seat = await splitSeatOf(ctx, session.id, r);
    const holds = seat.paid ? seat.paymentCents : seat.used.reduce((s, u) => s + u.cents, 0) + seat.heldCashCents;
    if (holds > feeCents * seatUnits(r)) {
      seats.push(seat);
      units.push(seatUnits(r));
    }
  }
  return seats.length ? { state, feeCents, seats, units } : null;
}

/**
 * The split's "nothing changed" check: Finalize's MONEY_STATE (every seat's status and payment, the count and sum of live
 * credit on the game) plus the ids of those live credit rows, so an undo and a re-use of the same amount is a change too.
 */
const SPLIT_STATE = (sessionId: string) =>
  `(${MONEY_STATE(sessionId)} || '#' || (SELECT COALESCE(group_concat(id, ','), '') FROM (SELECT id FROM credit_ledger WHERE session_id = ${sqlText(sessionId)} AND ended_at IS NULL ORDER BY id)))`;

/** One seat's money as the split reads it. */
async function splitSeatOf(ctx: Ctx, sessionId: string, r: RosterRow): Promise<SplitSeat> {
  const { results } = await ctx.db
    .prepare("SELECT id, amount_cents, reason FROM credit_ledger WHERE kind = 'used' AND session_id = ? AND player_id = ? AND ended_at IS NULL ORDER BY created_at, rowid")
    .bind(sessionId, r.player_id)
    .all<{ id: string; amount_cents: number; reason: string | null }>();
  const paid = r.payment_status === 'paid' && !r.refunded_at;
  return {
    playerId: r.player_id,
    paid,
    paymentCents: paid ? (r.payment_amount_cents ?? 0) : 0,
    used: results.filter((x) => x.reason !== 'cash').map((x) => ({ id: x.id, cents: x.amount_cents })),
    heldCashCents: results.filter((x) => x.reason === 'cash').reduce((sum, x) => sum + x.amount_cents, 0),
  };
}

/**
 * POST /api/admin/sessions/:id/late-fee { playerId, why }: Clear an open late fee (shared/lateFees.ts). why: 'sub'
 * (Sub found), 'venue' (Venue waived) or 'choice' (My choice). The debt ends for good and the money on the seat comes
 * back to them as credit, the same way a drop, a cancel or "did not play" gives it back. One batch: the seat is
 * marked first and every money statement only touches a seat this batch marked, so a double tap or a second phone
 * clears once. On a late drop that owes nothing, Clear is the old Done (the card goes away).
 */
export async function clearLateFee(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const playerId = v.id(body.playerId, 'playerId');
  const why = v.oneOf(body.why, 'why', ['sub', 'venue', 'choice'] as const) as LateFeeClearWhy;
  const organizerId = await organizerIdOf(ctx.db, group);
  const roster = await loadRoster(ctx.db, session.id);
  const row = roster.find((r) => r.player_id === playerId);
  if (!row) throw new HttpError(404, 'not_in_session', 'That player is not in this game.');
  const kind = lateFeeKind(row, session, playerId === organizerId);
  if (!kind) {
    if (row.status === 'withdrawn' && row.late_drop_at && !row.late_drop_done_at) {
      await ctx.db.prepare('UPDATE session_players SET late_drop_done_at = ? WHERE id = ? AND late_drop_done_at IS NULL').bind(ctx.nowIso, row.id).run();
      await audit(ctx.db, group.id, session.id, 'late_drop_done', { player: row.display_name }, ctx.nowIso);
      return { ok: true, changed: true };
    }
    return { ok: true, changed: false };
  }
  const now = ctx.nowIso;
  const tagged = `EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND late_drop_done_at = ${sqlText(now)})`;
  const statements: D1PreparedStatement[] = [
    ctx.db
      // A late drop is tagged by its marks alone (the organizer's own has no owed payment on it); the others as open fees.
      .prepare(`UPDATE session_players SET late_drop_done_at = ?1, updated_at = ?1 WHERE session_id = ?2 AND player_id = ?3 AND ${kind === 'late_drop' ? OPEN_LATE_DROP('session_players') : OPEN_FEE('session_players')}`)
      .bind(now, session.id, playerId),
  ];
  const base = { groupId: group.id, sessionId: session.id, playerId, organizerId, nowIso: now };
  let reason: 'dropped' | 'canceled' | 'not_played' = 'dropped';
  if (kind === 'late_drop') {
    statements.push(...seatMoneyBackStatements(ctx.db, { ...base, reason: 'dropped', when: (sp) => `${sp}.status = 'withdrawn' AND ${sp}.played = 0 AND ${sp}.late_drop_done_at = ?1` }));
    statements.push(finishLateDropClear(ctx.db, session.id, now, playerId));
  } else if (kind === 'canceled_late') {
    reason = 'canceled';
    statements.push(
      ...seatMoneyBackStatements(ctx.db, { ...base, reason: 'canceled', when: (sp) => `(SELECT status FROM sessions WHERE id = ${sp}.session_id) = 'canceled' AND ${sp}.late_drop_done_at = ?1` }),
    );
  } else {
    // Did not play: what Finalize gives anyone who did not play when 4 or more did (all of it back as credit). An I paid
    // nobody confirmed stays a claim (the Home card answers it, as for any no-show).
    reason = 'not_played';
    const paid = row.payment_status === 'paid' && !row.refunded_at ? (row.payment_amount_cents ?? 0) : 0;
    const used = (
      await ctx.db
        .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE kind = 'used' AND session_id = ? AND player_id = ? AND ended_at IS NULL")
        .bind(session.id, playerId)
        .first<{ c: number }>()
    )?.c ?? 0;
    if (paid > 0 && !row.self_paid_at) {
      // Zip 39: a no-show paid above the fee already got the part above it back at Finalize ('finalized', with "Made cheaper after paying"
      // on): only the rest comes back now. Every other seat has none, so this is exactly main's.
      const already = await creditBackLeft(ctx.db, session.id, playerId);
      statements.push(...creditBackStatements(ctx.db, { groupId: group.id, sessionId: session.id, playerId, cents: paid - already, reason: 'not_played', nowIso: now, settle: true, guard: tagged }));
    } else if (paid === 0 && used > 0) {
      statements.push(
        ctx.db
          .prepare(
            `UPDATE session_players SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = ?2, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
             WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'unpaid' AND late_drop_done_at = ?1`,
          )
          .bind(now, used, session.id, playerId),
        ...creditBackStatements(ctx.db, { groupId: group.id, sessionId: session.id, playerId, cents: used, reason: 'not_played', nowIso: now, settle: true, guard: tagged }),
      );
    }
  }
  const [tag] = await ctx.db.batch(statements);
  if (tag.meta.changes !== 1) return { ok: true, changed: false };
  const back = (await moneyBackAt(ctx.db, session.id, playerId, reason, now))[0];
  const amountCents = (back?.cashCents ?? 0) + (back?.creditCents ?? 0);
  // Zip 49 (F-3): the debt's real amount ($28 for a pair, $11 split), so History and the player's notice say it.
  const debtCents = sharesFor(session, roster, settingsOf(group)).get(playerId);
  await audit(ctx.db, group.id, session.id, 'late_fee_cleared', { player: row.display_name, playerId, why, kind, amountCents, ...(debtCents ? { debtCents } : {}) }, now);
  if (back && back.cashCents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: row.display_name, playerId, amountCents: back.cashCents, reason }, now);
  return { ok: true, changed: true, creditBackCents: amountCents };
}

/**
 * "I booked it" (or "Court opened" when on the venue's waitlist): one tap
 * that marks the session booked. Venue defaults to the club, the deadline to
 * the default hours before play; reservation number and court cost are
 * optional and kept when left out. Standby players then move in, up to the
 * max. Court numbers are no longer used; any saved ones are left
 * alone in the database and never shown.
 */
export async function markBooked(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (ctx.nowMs >= Date.parse(session.ends_at)) throw new HttpError(409, 'session_over', 'This game is over.');
  const reference = body.reservationReference === undefined ? session.reservation_reference : v.optionalText(body.reservationReference, 'reservationReference', 80);
  const cost = body.courtCostCents === undefined ? session.court_cost_cents : v.cents(body.courtCostCents, 'courtCostCents');
  const booked = await ctx.db
    .prepare(
      `UPDATE sessions SET booking_status = 'booked', status = 'booked',
         venue_name = COALESCE(venue_name, ?), reservation_reference = ?, court_cost_cents = ?,
         cancellation_deadline_at = COALESCE(cancellation_deadline_at, ?),
         court_state = CASE WHEN court_state = 'waitlist' THEN NULL ELSE court_state END,
         updated_at = ?
       WHERE id = ? AND status <> 'canceled'`,
    )
    .bind(group.venue_name || DEFAULT_VENUE_NAME, reference, cost, defaultDeadline(session.starts_at, settingsOf(group)), ctx.nowIso, session.id)
    .run();
  // A cancel landed in between: a canceled game stays canceled (everyone's money is already credit).
  if (booked.meta.changes !== 1) throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  // Nobody's seat changes when the court does. Zip 86: no court Waitlist, so always "court booked" (an old waitlist row is cleared above).
  await audit(ctx.db, group.id, session.id, 'court_booked', { promoted: 0 }, ctx.nowIso);
  await recordCourtBooked(ctx.db, group.id, session.id, true, ctx.nowIso);
  return { ok: true, promoted: 0 };
}

/**
 * After moving a game: "Is the court booked for the new time?" Yes marks it
 * booked (same as "I booked it"); No marks it not booked, so its "no court
 * yet" card and the morning-of court check come back for it.
 */
export async function courtAnswer(ctx: Ctx, body: Record<string, unknown>) {
  const booked = v.bool(body.booked, 'booked');
  if (booked) return markBooked(ctx, {});
  const { group, session } = await adminSession(ctx);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (ctx.nowMs >= Date.parse(session.ends_at)) throw new HttpError(409, 'session_over', 'This game is over.');
  const r = await ctx.db
    .prepare("UPDATE sessions SET booking_status = 'needs_booking', status = 'planned', court_state = CASE WHEN court_state IN ('waitlist', 'opened') THEN NULL ELSE court_state END, updated_at = ? WHERE id = ? AND status <> 'canceled'")
    .bind(ctx.nowIso, session.id)
    .run();
  // A cancel that landed in between: say so, log nothing.
  if (r.meta.changes !== 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  // Nobody's seat changes when the court does.
  await audit(ctx.db, group.id, session.id, 'court_not_booked', {}, ctx.nowIso);
  await recordCourtBooked(ctx.db, group.id, session.id, false, ctx.nowIso);
  return { ok: true };
}

/**
 * The Booked / Not booked court status: one tap, one write, so a game can never end up half-way between two states. Booked is the same as
 * "I booked it"; Not booked is the same as answering No after a move. Zip 86 (Alex): no Waitlist any more: it is refused, and a game saved on
 * the old waitlist reads as Not booked (Not booked clears the old values). Nothing here touches money.
 */
export async function setCourtStatus(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const to = v.oneOf(body.status, 'status', ['not_booked', 'booked'] as const);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (ctx.nowMs >= Date.parse(session.ends_at)) throw new HttpError(409, 'session_over', 'This game is over.');
  const from = courtSwitchOf({ bookingStatus: session.booking_status });
  if (from === to && session.court_state !== 'waitlist' && session.booking_status !== 'unavailable') return { ok: true, changed: false, status: to };
  if (to === 'booked') {
    // Already booked (only an old waitlist flag left on the row): clear the flag, no second "booked" line or booked time.
    if (from === 'booked') {
      await ctx.db.prepare("UPDATE sessions SET court_state = NULL, updated_at = ? WHERE id = ? AND court_state = 'waitlist'").bind(ctx.nowIso, session.id).run();
      return { ok: true, changed: false, status: to };
    }
    await markBooked(ctx, {});
    return { ok: true, changed: true, status: to };
  }
  // A cancel that lands between the read and the write leaves the game alone: say so instead of "changed".
  const gone = () => new HttpError(409, 'changed', 'This game just changed. Look again.');
  {
    const update = ctx.db
      .prepare(
        `UPDATE sessions SET booking_status = 'needs_booking', status = 'planned',
           court_state = CASE WHEN court_state IN ('waitlist', 'opened') THEN NULL ELSE court_state END, updated_at = ?
         WHERE id = ? AND status <> 'canceled'`,
      )
      .bind(ctx.nowIso, session.id);
    // Zip 121: the CourtReserve hold rides in the same trip as the change (nothing extra with its kill switch off: exactly main's one write).
    const hold = crNotBookedStatements(ctx, group.id, session.id);
    const r = hold.length ? (await ctx.db.batch([update, ...hold]))[0] : await update.run();
    if (r.meta.changes !== 1) throw gone();
    await audit(ctx.db, group.id, session.id, 'court_not_booked', {}, ctx.nowIso);
  }
  await recordCourtBooked(ctx.db, group.id, session.id, false, ctx.nowIso);
  return { ok: true, changed: true, status: to };
}


/** "Show this session" for one that falls before the first session date (or hide it again). */
export async function showSession(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const shown = v.bool(body.shown, 'shown');
  await ctx.db.prepare('UPDATE sessions SET shown_early = ?, updated_at = ? WHERE id = ?').bind(shown ? 1 : 0, ctx.nowIso, session.id).run();
  await audit(ctx.db, group.id, session.id, shown ? 'session_shown_early' : 'session_hidden_again', {}, ctx.nowIso);
  return { ok: true };
}

/** "Venue is open normal hours" on a holiday, or undo it. */
export async function holidayHours(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const ok = v.bool(body.ok, 'ok');
  await ctx.db.prepare('UPDATE sessions SET holiday_hours_ok_at = ?, updated_at = ? WHERE id = ?').bind(ok ? ctx.nowIso : null, ctx.nowIso, session.id).run();
  await audit(ctx.db, group.id, session.id, ok ? 'holiday_hours_confirmed' : 'holiday_hours_unconfirmed', {}, ctx.nowIso);
  return { ok: true };
}

/** "Done" on the day-before or last-call card. */
export async function cardDone(ctx: Ctx, body: Record<string, unknown>) {
  const { session } = await adminSession(ctx);
  const card = v.oneOf(body.card, 'card', ['day_before', 'last_call'] as const);
  const column = card === 'day_before' ? 'day_before_done_at' : 'last_call_done_at';
  await ctx.db.prepare(`UPDATE sessions SET ${column} = ?, updated_at = ? WHERE id = ?`).bind(ctx.nowIso, ctx.nowIso, session.id).run();
  return { ok: true };
}

/**
 * Move a session to a new date or time. Its deadline resets to the default for the new time.
 * `whileCanceled` is only for Second Chance (Zip 35, server/secondChance.ts): it moves a canceled game BEFORE reopening it, so a refused
 * time leaves the game canceled and untouched. `restoring` (also only Second Chance) puts the game's ORIGINAL time back after a failed reopen, so the
 * hours rule is not applied to a time the game already had. The route (PUT .../time) passes neither.
 */
export async function reschedule(ctx: Ctx, body: Record<string, unknown>, whileCanceled = false, restoring = false) {
  const { group, session } = await adminSession(ctx);
  if (session.status === 'canceled' && !whileCanceled) throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (ctx.nowMs >= Date.parse(session.starts_at)) throw new HttpError(409, 'session_started', 'This game already started.');
  const startsAt = v.isoTime(body.startsAt, 'startsAt');
  const endsAt = v.isoTime(body.endsAt, 'endsAt');
  if (!startsAt || !endsAt) throw new HttpError(400, 'invalid_time', 'Pick a date, start time, and end time.');
  const length = Date.parse(endsAt) - Date.parse(startsAt);
  if (length <= 0) throw new HttpError(400, 'invalid_time', 'The end time must be after the start time.');
  if (length > 6 * 3600_000) throw new HttpError(400, 'invalid_time', 'A session can be at most 6 hours long.');
  if (Date.parse(startsAt) <= ctx.nowMs) throw new HttpError(400, 'invalid_time', 'Pick a time in the future.');
  if (startsAt === session.starts_at && endsAt === session.ends_at) return { ok: true, changed: false };
  // Zip 24 "Booking hours": only a CHANGED start or end is looked at (an existing game outside the hours is never blocked for other edits).
  if (!restoring) await enforceBookingHours(ctx, group.id, group.timezone, startsAt, endsAt, group.settings_json);
  const deadline = defaultDeadline(startsAt, settingsOf(group));
  const move = ctx.db
    .prepare(
      `UPDATE sessions SET starts_at = ?, ends_at = ?, cancellation_deadline_at = ?, admin_decision = NULL, decision_at = NULL, updated_at = ?
       WHERE id = ?`,
    )
    .bind(startsAt, endsAt, deadline, ctx.nowIso, session.id);
  // "Short games" on (shared/gameLength.ts): a new length can change the flat price (2 hours $14 <-> 1.5 hours $11). The seats are
  // then repriced in the same batch as the move, the way Reopen does it: a seat paid with credit that is now short owes the rest, an
  // unpaid seat whose credit now covers it is paid, and anything paid above the new price comes back as credit at Finalize.
  // Off (or the same price): nothing is added, exactly as before.
  const newFlat = flatOf({ starts_at: startsAt, ends_at: endsAt }, settingsOf(group));
  const reprice = newFlat !== flatOf(session, settingsOf(group)) ? repriceStatements(ctx.db, session.id, newFlat, ctx.nowIso, await hasGuestColumns(ctx.db)) : [];
  try {
    if (startsAt !== session.starts_at) {
      // "Time may shift": everyone in (or on the real waitlist) who had agreed to the old start time, by joining at
      // it, keeps that as the time they agreed to, in the same step as the move. Anyone who already said Still in
      // to some time keeps that answer: a change back to it asks them nothing. Never touches money or a seat.
      await ctx.db.batch([
        ctx.db
          .prepare("UPDATE session_players SET time_confirmed = ? WHERE session_id = ? AND time_confirmed IS NULL AND status IN ('confirmed', 'waitlisted')")
          .bind(session.starts_at, session.id),
        move,
        ...reprice,
      ]);
    } else if (reprice.length) {
      await ctx.db.batch([move, ...reprice]);
    } else {
      await move.run();
    }
  } catch (err) {
    if (err instanceof Error && /UNIQUE/i.test(err.message)) throw new HttpError(409, 'time_taken', "There’s already a session at that time.");
    throw err;
  }
  await audit(ctx.db, group.id, session.id, 'session_rescheduled', { from: session.starts_at, to: startsAt }, ctx.nowIso);
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: group.timezone });
  if (dayOf(startsAt) !== dayOf(session.starts_at)) {
    await resetTasksForNewDay(ctx.db, session.id);
    // Zip 49 (Alex): a game moved to another day: late drops on the old day no longer apply. Every open late-drop debt is cleared (its money
    // back as credit, like Clear) and an owed guest spot (removed late) comes off, each with a History line. Moves on the same day: as before.
    const fresh = await getSession(ctx.db, group.id, session.id);
    if (fresh) await clearLateDebtsOnMove(ctx, group, fresh, session.starts_at);
  }
  return { ok: true, changed: true };
}

/** Zip 51b: this seat's late drop still owes (the same rule the move and the Players tab use). The organizer's own seat never does. */
async function lateDropStillOwed(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string): Promise<boolean> {
  const row = (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId);
  if (!row) return false;
  return lateFeeKind(row, session, playerId === (await organizerIdOf(ctx.db, group))) === 'late_drop';
}

/** Zip 49: see reschedule. Only open late-drop debts and owed guest spots of this game; a second run finds nothing open and does nothing. */
async function clearLateDebtsOnMove(ctx: Ctx, group: GroupRow, session: SessionRow, fromStartsAt: string) {
  const roster = await loadRoster(ctx.db, session.id);
  const organizerId = await organizerIdOf(ctx.db, group);
  const prices = sharesFor(session, roster, settingsOf(group));
  const open = roster.filter((r) => lateFeeKind(r, session, r.player_id === organizerId) === 'late_drop');
  const now = ctx.nowIso;
  if (open.length) {
    // Zip 51b "Money change note": the old start goes in the History line, so the note can say "Thu's game moved" (only while it is on).
    const from = (await moneyNoteForAll(ctx.db, group.id)) ? { from: fromStartsAt } : {};
    await ctx.db.batch([
      ctx.db.prepare(`UPDATE session_players SET late_drop_done_at = ?1, updated_at = ?1 WHERE session_id = ?2 AND ${OPEN_LATE_DROP('session_players')}`).bind(now, session.id),
      ...seatMoneyBackStatements(ctx.db, {
        groupId: group.id,
        sessionId: session.id,
        playerId: null,
        organizerId,
        reason: 'dropped',
        nowIso: now,
        when: (sp) => `${sp}.status = 'withdrawn' AND ${sp}.played = 0 AND ${sp}.late_drop_done_at = ?1`,
      }),
      finishLateDropClear(ctx.db, session.id, now, null),
    ]);
    for (const r of open) {
      const tagged = await ctx.db.prepare('SELECT late_drop_done_at FROM session_players WHERE id = ?').bind(r.id).first<{ late_drop_done_at: string | null }>();
      if (tagged?.late_drop_done_at !== now) continue;
      const back = (await moneyBackAt(ctx.db, session.id, r.player_id, 'dropped', now))[0];
      const amountCents = (back?.cashCents ?? 0) + (back?.creditCents ?? 0);
      await audit(ctx.db, group.id, session.id, 'late_fee_cleared', { player: r.display_name, playerId: r.player_id, why: 'moved', kind: 'late_drop', amountCents, debtCents: prices.get(r.player_id) ?? flatOf(session, settingsOf(group)), ...from }, now);
      if (back && back.cashCents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: r.display_name, playerId: r.player_id, amountCents: back.cashCents, reason: 'dropped' }, now);
    }
  }
  // A guest removed late whose spot is still owed: the removal was not late for the new day. Taken off the way the organizer's "Clear Sam's
  // spot" does it (a paid $28 gives $14 back). An unconfirmed I paid on that seat stops it: Alex answers the I paid, then clears it by hand.
  if (await hasGuestColumns(ctx.db)) {
    for (const r of roster.filter((x) => x.status === 'confirmed' && x.player_id !== organizerId)) {
      // Zip 179: each owed spot on its own (a moment apart, so each History line says its own money).
      for (const [i, g] of guestsLateOf(r).entries()) {
        const at = i ? { ...ctx, nowMs: ctx.nowMs + i, nowIso: new Date(ctx.nowMs + i).toISOString() } : ctx;
        try {
          await removeGuestCore(at, group, session, r.player_id, 'organizer', g.name);
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
        }
      }
    }
  }
}

/** Organizer fixes to the roster. Still goes through the same max-players rules. */
export async function editRoster(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const playerId = v.id(body.playerId, 'playerId');
  const action = v.oneOf(body.action, 'action', ['confirm', 'withdraw', 'confirm_attendance'] as const);
  const player = await ctx.db
    .prepare('SELECT id, display_name FROM players WHERE id = ? AND group_id = ?')
    .bind(playerId, group.id)
    .first<{ id: string; display_name: string }>();
  if (!player) throw new HttpError(404, 'player_not_found', 'Player not found.');
  let result: string;
  if (action === 'confirm') {
    // Zip 51b "Money change note": was this seat's late drop still owed before the organizer's In? (Read only while the switch is on.)
    const owedLate = (await moneyNoteForAll(ctx.db, group.id)) && (await lateDropStillOwed(ctx, group, session, playerId));
    const r = await joinSession(ctx.db, session, playerId, ctx.nowMs, 'organizer', settingsOf(group));
    // No cap, only the database's 12; never the word "full".
    if (r.result === 'spot_taken') throw new HttpError(409, 'game_limit', DB_LIMIT_MESSAGE);
    result = r.result;
    // Zip 51 (audit F-15): back in from the organizer's In after a late drop, the same as the player's own I'm in: the late-drop mark goes
    // (the Players tab count, and a later normal drop never reads as late). The money already followed the player's own path (joinSession).
    if (r.result === 'confirmed') await clearLateDrop(ctx.db, session.id, playerId);
    // Zip 51b: "You're back in. Your late drop is cleared." on that player's screen (only while the switch is on).
    if (r.result === 'confirmed' && owedLate) await recordBackIn(ctx.db, group.id, session.id, playerId, ctx.nowIso);
  } else if (action === 'withdraw') {
    const r = await withdraw(ctx.db, group, session, playerId, ctx.nowMs);
    result = r.changed ? 'withdrawn' : 'not_in_session';
    if (r.creditBackCents > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: player.display_name, playerId, amountCents: r.creditBackCents, reason: 'dropped' }, ctx.nowIso);
  } else {
    await confirmAttendance(ctx.db, session, playerId, ctx.nowMs);
    result = 'confirmed_attendance';
  }
  await audit(ctx.db, group.id, session.id, `roster_${action}`, { player: player.display_name, result }, ctx.nowIso);
  return { result };
}

/** Done on a late-drop card: hides it. The late drop still counts on the Players screen. */
export async function lateDropDone(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const playerId = v.id(body.playerId, 'playerId');
  const res = await ctx.db
    // Never on an open late fee: marking it done would leave its money on the game, neither owed nor credit. Clear does that.
    .prepare(`UPDATE session_players SET late_drop_done_at = ? WHERE session_id = ? AND player_id = ? AND late_drop_at IS NOT NULL AND NOT ${OPEN_FEE('session_players')}`)
    .bind(ctx.nowIso, session.id, playerId)
    .run();
  if (res.meta.changes === 0 && lateFeeKind((await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId) ?? { status: '', played: null, late_drop_at: null, late_drop_done_at: null, payment_status: '', refunded_at: null }, session)) {
    throw new HttpError(409, 'late_fee_open', `They still owe their ${formatPrice(flatOf(session, settingsOf(group)))}. Use Clear (or Mark paid on the Money tab).`);
  }
  // The Money page rework names who it was in the log; with it off the entry is exactly what it always was.
  const dropper = (await moneyReworkFor(ctx, group.id)) ? await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(playerId, group.id).first<{ display_name: string }>() : null;
  await audit(ctx.db, group.id, session.id, 'late_drop_done', dropper ? { player: dropper.display_name, playerId } : {}, ctx.nowIso);
  return { ok: true };
}

/**
 * POST /api/admin/sessions/:id/claim { playerId, paid }: the organizer answers an unconfirmed "I paid" on a
 * seat that left the game or a canceled game. paid: they did pay, so it becomes their credit now (one batch:
 * confirmed, then handed back like any drop or cancel). Not paid: the claim is cleared, nothing is owed.
 */
export async function answerClaim(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const playerId = v.id(body.playerId, 'playerId');
  const paid = v.bool(body.paid, 'paid');
  if (playerId === (await organizerIdOf(ctx.db, group))) throw new HttpError(409, 'organizer_pays_court', 'That is your court payment.');
  // An I paid on an open late fee is a payment on that game (it stays there): Mark paid / Unmark answer it.
  const row = (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId);
  const via = await hasViaShares(ctx.db, session.id, playerId);
  const out = row && lateFeeKind(row, session) ? await applyPayment(ctx, group, session, playerId, paid, null) : await answerClaimOn(ctx, group, session, playerId, paid);
  // Zip 31: extra time paid together with this seat ("$17 due") follows the answer (Paid confirms it, Didn't pay clears it).
  if (via) await followSeat(ctx, group.id, session.id, playerId, paid, true, true);
  return out;
}

/**
 * The answer to a claim (also what Unmark or the player's "Didn't pay?" does on one). A claim is an unconfirmed
 * I paid on a seat that left the game, in a canceled game, or marked "did not play" at Finalize.
 *  - Left or canceled: confirmed, everything on the seat goes back as on any drop or cancel; cleared, the
 *    payment is gone and the credit on the seat goes back.
 *  - Did not play: confirmed, the whole payment comes back as "did not play" credit, as Finalize does for a
 *    confirmed payment; cleared, only the credit on the seat comes back.
 * One batch each; every statement guarded, so a repeat or a second device changes nothing.
 */
async function answerClaimOn(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string, paid: boolean) {
  const organizerId = await organizerIdOf(ctx.db, group);
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(playerId, group.id).first<{ display_name: string }>();
  if (!p) throw new HttpError(404, 'player_not_found', 'Player not found.');
  const canceled = session.status === 'canceled';
  // The claim as it is now: still self-marked, not settled, on a seat that left, in a canceled game, or not played.
  const claim = `session_id = ?2 AND player_id = ?3 AND payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at IS NOT NULL
    AND (status <> 'confirmed' OR (SELECT status FROM sessions WHERE id = ?2) = 'canceled'
         OR (played = 0 AND (SELECT finalized_at FROM sessions WHERE id = ?2) IS NOT NULL))`;
  const before = await ctx.db
    .prepare(`SELECT payment_amount_cents AS c, status, played FROM session_players WHERE ?1 IS NOT NULL AND ${claim}`)
    .bind(ctx.nowIso, session.id, playerId)
    .first<{ c: number; status: string; played: number | null }>();
  if (!before) return { ok: true, changed: false };
  const notPlayed = !canceled && before.status === 'confirmed' && before.played === 0;
  let statements: D1PreparedStatement[];
  let reason: string;
  if (notPlayed) {
    reason = 'not_played';
    const used = (
      await ctx.db
        .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE kind = 'used' AND session_id = ? AND player_id = ? AND ended_at IS NULL")
        .bind(session.id, playerId)
        .first<{ c: number }>()
    )?.c ?? 0;
    // After the answer the seat is no longer a claim; the credit-back statements only run if the answer went in.
    const answered = `NOT EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND self_paid_at IS NOT NULL)`;
    const back = paid ? (before.c ?? 0) : used;
    statements = [
      paid
        ? ctx.db.prepare(`UPDATE session_players SET self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1 WHERE ${claim}`).bind(ctx.nowIso, session.id, playerId)
        : // Not paid: the payment is only the credit on the seat (as Finalize records a credit-only seat), or nothing.
          ctx.db
            .prepare(
              `UPDATE session_players SET payment_status = CASE WHEN ?4 > 0 THEN 'paid' ELSE 'unpaid' END, payment_amount_cents = CASE WHEN ?4 > 0 THEN ?4 ELSE NULL END,
                 paid_at = CASE WHEN ?4 > 0 THEN paid_at ELSE NULL END, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1 WHERE ${claim}`,
            )
            .bind(ctx.nowIso, session.id, playerId, used),
      ...creditBackStatements(ctx.db, { groupId: group.id, sessionId: session.id, playerId, cents: back, reason: 'not_played', nowIso: ctx.nowIso, settle: true, guard: answered }),
    ];
  } else {
    reason = canceled ? 'canceled' : 'dropped';
    statements = [
      paid
        ? ctx.db.prepare(`UPDATE session_players SET self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1 WHERE ${claim}`).bind(ctx.nowIso, session.id, playerId)
        : ctx.db
            .prepare(
              `UPDATE session_players SET payment_status = CASE WHEN status = 'confirmed' THEN 'unpaid' ELSE 'not_applicable' END,
                 paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1 WHERE ${claim}`,
            )
            .bind(ctx.nowIso, session.id, playerId),
      ...seatMoneyBackStatements(ctx.db, {
        groupId: group.id,
        sessionId: session.id,
        playerId,
        organizerId,
        reason: canceled ? 'canceled' : 'dropped',
        nowIso: ctx.nowIso,
        entryId: newId(),
        when: (sp) => `(${sp}.status <> 'confirmed' OR (SELECT status FROM sessions WHERE id = ${sp}.session_id) = 'canceled')`,
      }),
    ];
  }
  const [answered] = await ctx.db.batch(statements);
  if (answered.meta.changes !== 1) return { ok: true, changed: false };
  await audit(ctx.db, group.id, session.id, paid ? 'payment_claim_confirmed' : 'payment_claim_cleared', { player: p.display_name, playerId, amountCents: before.c, reason }, ctx.nowIso);
  return { ok: true, changed: true };
}

export async function setPayment(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  return setPaymentFor(ctx, group, session, body);
}

/**
 * The organizer's Mark paid / Unmark on one seat, after the sign-in. Zip 159: the Venmo email path (server/venmoAutoPaid.ts) calls this very
 * function, so an automatic Mark paid does exactly what the tap does (credit, History, the unpaid cards, an I paid waiting). `auditExtra` adds
 * to the History line's details (the Venmo path's `venmo: true`); absent, the line is exactly as before.
 */
export async function setPaymentFor(ctx: Ctx, group: GroupRow, session: SessionRow, body: Record<string, unknown>, auditExtra?: Record<string, unknown>) {
  const out = await setPaymentNow(ctx, group, session, body, auditExtra);
  // Zip 186: marked or unmarked by hand: a Venmo payment that is this very money follows (server/venmoHand.ts).
  if (!byPayment(auditExtra) && (out as { changed?: boolean }).changed !== false && body.playerId !== group.organizer_player_id) {
    const at = { playerId: String(body.playerId), sessionId: session.id };
    await (body.paid ? handMarked(ctx, group, at, null, Number(body.extCents) || 0) : handUnmarked(ctx, group, at));
  }
  return out;
}

async function setPaymentNow(ctx: Ctx, group: GroupRow, session: SessionRow, body: Record<string, unknown>, auditExtra?: Record<string, unknown>) {
  const playerId = v.id(body.playerId, 'playerId');
  const paid = v.bool(body.paid, 'paid');
  const seen = body.seen === undefined ? null : v.optionalText(body.seen, 'seen', 200);
  // Zip 31 "Extended time": only a seat that extra time was paid with ("$17 due") does anything more (one small read first). Its Unmark is
  // refused when that extra time was handed back as credit since and the player no longer has it.
  const via = playerId !== group.organizer_player_id && (await hasViaShares(ctx.db, session.id, playerId));
  if (via && !paid) {
    const blocked = await unmarkBlockedBy(ctx.db, session.id, playerId);
    if (blocked) throw new HttpError(409, 'extension_handed_back', blocked);
  }
  // The row showed "$17 (incl. $3 extension)": Mark paid takes both in one tap. The shares go first (only if they still owe exactly what the
  // row showed), then the seat as always; a seat payment that is refused puts the shares back. Unmark later reverses both (they follow it).
  const extCents = paid && body.extCents !== undefined && body.extCents !== null ? (v.cents(body.extCents, 'extCents') ?? 0) : 0;
  if (extCents > 0 && playerId !== group.organizer_player_id) {
    if (!(await extendedTimeFor(ctx, group.id))) throw new HttpError(409, 'changed', 'This just changed. Look again.');
    await markSharesWithSeat(ctx, session.id, playerId, extCents);
    try {
      const out = await applyPayment(ctx, group, session, playerId, paid, null, undefined, body.cents === undefined ? null : v.cents(body.cents, 'cents'), seen, auditExtra);
      await audit(ctx.db, group.id, session.id, 'extension_marked_paid', { player: (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId)?.display_name, playerId, amountCents: extCents, withGame: true }, ctx.nowIso);
      return out;
    } catch (err) {
      await undoSharesWithSeat(ctx, session.id, playerId).catch(() => {});
      throw err;
    }
  }
  const out = await applyPayment(ctx, group, session, playerId, paid, null, undefined, body.cents === undefined ? null : v.cents(body.cents, 'cents'), seen, auditExtra);
  // Extra time paid together with this seat ("$17 due") follows the seat's Mark paid / Unmark: one write, no read; also with the switch
  // off, so a payment made while it was on can always be settled. Only when the seat itself changed (a stale tap moves nothing).
  if (via && (out as { changed?: boolean }).changed !== false) await followSeat(ctx, group.id, session.id, playerId, paid);
  return out;
}

/** POST /api/admin/sessions/:id/extension-payment { playerId, paid, cents? }: Zip 31, one share's Mark paid / Unmark (server/extension.ts). */
export async function setExtensionPayment(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  return adminExtensionPayment(ctx, group, session, body);
}

/** PUT /api/admin/extended-time-switch { on }: Settings > Feature switches > "Extended time" (Zip 31). Moves money only when used at Finalize. */
export async function setExtendedTimeSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setExtendedTimeForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'extended_time_on' : 'extended_time_off', {}, ctx.nowIso);
  return { ok: true };
}

/**
 * Mark one seat paid or unpaid. `self` is the player's name when they did it
 * themselves ("I paid" / "Didn't pay?"), or null for the organizer. A paid
 * seat uses up any credit planned for it; unmarking gives the credit back.
 * The organizer marking a self-marked seat paid confirms it (the tag goes).
 */
export async function applyPayment(
  ctx: Ctx,
  group: GroupRow,
  session: SessionRow,
  playerId: string,
  paid: boolean,
  self: string | null,
  actor?: string,
  /** The amount the screen showed as owed when the tap was made (optional): refused if it is not what is owed now. */
  shownCents: number | null = null,
  /** The seat's money as the organizer's screen showed it (shared/credit.ts moneySeen; optional): refused if it changed. */
  seen: string | null = null,
  /** Zip 159: more details for the History line of a Mark paid (the Venmo email's `venmo: true`). Absent: exactly as before. */
  auditExtra?: Record<string, unknown>,
  /** Zip 175: an Unmark that only takes off an I paid still waiting (one confirmed at the same moment stays, nothing changes). */
  onlyClaim = false,
) {
  const roster = await loadRoster(ctx.db, session.id);
  // The organizer pays the venue, not the other players. Their Mark paid / Unmark mean "Court paid" / "Court due".
  if (playerId === (await organizerIdOf(ctx.db, group))) {
    if (self) throw new HttpError(409, 'organizer_pays_court', 'There is nothing for you to pay here.');
    return applyCourtPayment(ctx, group, session, playerId, paid);
  }
  const row = roster.find((r) => r.player_id === playerId);
  if (!row) throw new HttpError(404, 'not_in_session', 'That player is not in this game.');
  if (seen !== null) {
    const now = seatCredit((await moneyPictureOf(ctx, group)).ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
    const summary = (selfPaid: boolean) =>
      moneySeen({
        paymentStatus: row.payment_status,
        paymentAmountCents: row.payment_amount_cents,
        refunded: !!row.refunded_at,
        selfPaid,
        creditCents: now.usedCents,
        cashCents: now.cashCents,
        priceCents: sharesFor(session, roster, settingsOf(group)).get(playerId) ?? null,
        finalizedAt: session.finalized_at ?? null,
      });
    if (summary(!!row.self_paid_at) !== seen) {
      // A second device (or a retry) already did exactly this, confirming an I paid: the only difference from what
      // the screen showed is the confirm itself. Nothing to change, not an error. Anything else: look again.
      const onlyConfirmed = paid && !row.self_paid_at && row.status === 'confirmed' && row.payment_status === 'paid' && !row.refunded_at && summary(true) === seen;
      if (onlyConfirmed) return { ok: true, changed: false };
      throw new HttpError(409, 'changed', `${row.display_name}’s payment just changed. Look again.`);
    }
  }

  // A claim (an unconfirmed I paid on a seat that left, a canceled game, or "did not play"): Mark paid and Unmark
  // answer it the way the Home card does (the player's own "Didn't pay?" clears it too).
  // An open late fee (shared/lateFees.ts) is paid like a seat that is in, also on a seat that left or a game canceled late.
  const fee = lateFeeKind(row, session);
  const isClaim =
    !fee &&
    isPaymentClaim(
      { status: row.status, paymentStatus: row.payment_status, selfPaid: !!row.self_paid_at, refundedAt: row.refunded_at, played: session.finalized_at && row.played === 0 ? false : null },
      session.status === 'canceled',
    );
  // The statements below are exactly as before for a seat that is in; for a seat read as an open late fee they check it
  // still is one instead (a change since the read means "look again").
  if (isClaim && (paid ? !self : true)) return answerClaimOn(ctx, group, session, playerId, paid);

  if (paid) {
    if (session.status === 'canceled' && !fee) throw new HttpError(409, 'session_canceled', 'This game was canceled.');
    if (row.status !== 'confirmed' && !fee) throw new HttpError(409, 'not_confirmed', 'Only confirmed players owe a share.');
    const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
    if (price === undefined) throw new HttpError(409, 'not_confirmed', 'Only confirmed players owe money.');
    if (row.payment_status === 'paid') {
      // Zip 179: an I paid still waiting, then a guest was added: a second I paid says they sent the rest too. The first one's time stays, so
      // "Didn't pay?" can never take back an I paid from longer ago.
      const claimed = row.payment_amount_cents ?? 0;
      if (self && row.self_paid_at && !row.refunded_at && row.status === 'confirmed' && session.status !== 'canceled' && guestIn(row) && claimed < price) {
        if (shownCents !== null && shownCents !== price - claimed) throw new HttpError(409, 'amount_changed', `The amount changed to ${formatCents(price - claimed).replace('.00', '')}. Look again.`);
        const more = await ctx.db
          .prepare(
            `UPDATE session_players SET payment_amount_cents = ?1, payment_updated_at = ?2, updated_at = ?2
             WHERE id = ?3 AND status = 'confirmed' AND payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at = ?4 AND payment_amount_cents = ?5 AND guest_name = ?6 AND guest_status = ?7
               AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?8) = ?9`,
          )
          .bind(price, ctx.nowIso, row.id, row.self_paid_at, claimed, row.guest_name ?? null, row.guest_status ?? null, session.id, `${session.finalized_at ?? ''}:${session.final_price_cents ?? -1}`)
          .run();
        if (more.meta.changes !== 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
        await audit(ctx.db, group.id, session.id, 'player_self_paid', { player: row.display_name, amountCents: price, cashCents: price - claimed, creditCents: 0, ...auditExtra }, ctx.nowIso, actor ?? self, phoneTagOf(ctx));
        return { ok: true, changed: true };
      }
      if (self || !row.self_paid_at) return { ok: true, changed: false };
      // Only while the seat is still in, paid and self-marked in a game that is on: a cancel or a drop at the same
      // moment made it a claim, which the claim card answers (confirming it here would leave the money nowhere).
      // Finalized and played above the final price: the money back was held until this payment was confirmed
      // (only confirmed money becomes credit); it comes back now, in the same batch.
      const finalCents = session.finalized_at && row.played === 1 ? session.final_price_cents : null;
      // Zip 80 (the review): a host's seat pays one share per person it holds (Finalize's units: the guest who played, or a guest spot still
      // owed): $28 for Blair and Sam at $9 each gives back $10, not $19.
      const back = finalCents !== null && finalCents !== undefined ? Math.max(0, (row.payment_amount_cents ?? 0) - finalCents * seatUnits(row)) : 0;
      const confirmedNow = `NOT EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND self_paid_at IS NOT NULL)`;
      // Only while the game is the one read (not finalized, reopened or redone since): the money back worked out
      // above belongs to that finalize. A Finalize or Reopen at the same moment: look again.
      const asRead = `${session.finalized_at ?? ''}:${session.final_price_cents ?? -1}`;
      const [res] = await ctx.db.batch([
        ctx.db
          .prepare(
            `UPDATE session_players SET self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
             WHERE session_id = ?2 AND player_id = ?3 AND ${fee ? OPEN_FEE('session_players') : "status = 'confirmed'"} AND payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at IS NOT NULL
               ${fee ? '' : "AND (SELECT status FROM sessions WHERE id = ?2) <> 'canceled'"}
               AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?2) = ?4`,
          )
          .bind(ctx.nowIso, session.id, playerId, asRead),
        ...creditBackStatements(ctx.db, {
          groupId: group.id,
          sessionId: session.id,
          playerId,
          cents: back,
          reason: 'finalized',
          playedCount: session.final_played_count ?? null,
          nowIso: ctx.nowIso,
          settle: false,
          // Only with the finalize it was worked out for (a Reopen or redo since gives nothing here), and only if this
          // batch's own confirm went in on the payment it read (a "Didn't pay?" and a new Mark paid in between: nothing).
          guard: `${confirmedNow} AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ${sqlText(session.id)}) = '${asRead.replace(/'/g, '')}'
            AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND self_paid_at IS NULL
              AND payment_updated_at = ${sqlText(ctx.nowIso)} AND payment_amount_cents = ${Number(row.payment_amount_cents ?? 0)})`,
        }),
        // A game canceled late with the fee split (LATE_FEE_SPLIT): an I paid left waiting at the cancel is brought to
        // the split price now that it is real money, the rest back as credit (the cancel skipped it, as Finalize does).
        ...(fee === 'canceled_late' && feeSplitOf(session)
          ? splitSeatStatements(ctx.db, {
              groupId: group.id,
              sessionId: session.id,
              seat: { ...(await splitSeatOf(ctx, session.id, row)), paid: true, paymentCents: row.payment_amount_cents ?? 0 },
              priceCents: feeSplitOf(session)!.priceCents,
              nowIso: ctx.nowIso,
              guard: `${confirmedNow} AND EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND payment_updated_at = ${sqlText(ctx.nowIso)})
                AND (SELECT COALESCE(final_price_cents, -1) FROM sessions WHERE id = ${sqlText(session.id)}) = ${feeSplitOf(session)!.priceCents}`,
            }).statements
          : []),
      ]);
      if (res.meta.changes !== 1) {
        // A second device confirmed it first: already as wanted.
        const now = await ctx.db
          .prepare('SELECT status, payment_status, refunded_at, self_paid_at FROM session_players WHERE session_id = ? AND player_id = ?')
          .bind(session.id, playerId)
          .first<{ status: string; payment_status: string; refunded_at: string | null; self_paid_at: string | null }>();
        if ((now?.status === 'confirmed' || fee) && now?.payment_status === 'paid' && !now.refunded_at && !now.self_paid_at) return { ok: true, changed: false };
        throw new HttpError(409, 'changed', `${row.display_name}’s payment just changed. Look again.`);
      }
      await audit(ctx.db, group.id, session.id, 'marked_paid', { player: row.display_name, confirmed: true, ...auditExtra }, ctx.nowIso);
      // Zip 49 (M-1, F-4): the confirmed money now matches what the seat owes today (charged, shown and kept agree).
      await fitConfirmedClaim(ctx, group, session, row, fee);
      return { ok: true, changed: true };
    }
    // The payment is the whole price: cash now, plus credit and cash already on this seat.
    const seat = seatCredit((await moneyPictureOf(ctx, group)).ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
    const used = seat.usedCents + seat.cashCents;
    // The screen said one amount and the price has changed since (a Finalize or Reopen at that moment, or an old
    // screen): recording the new price would not match what they sent.
    if (shownCents !== null && shownCents !== price - used) {
      throw new HttpError(409, 'amount_changed', `The amount changed to ${formatCents(price - used).replace('.00', '')}. Look again.`);
    }
    // Only while the seat is still in and unpaid with exactly that credit on it: a drop, a double tap or a
    // Use credit at the same moment can't record a payment on a seat that left or changed.
    const res = await ctx.db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = ?2, self_paid_at = ?3,
           payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?4 AND player_id = ?5 AND ${fee ? OPEN_FEE('session_players') : "status = 'confirmed'"} AND payment_status = 'unpaid'
           AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?4) = ?7
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?4 AND player_id = ?5 AND ended_at IS NULL) = ?6
           ${row.guest_name === undefined ? '' : 'AND guest_name IS ?8 AND guest_status IS ?9'}
           ${fee ? '' : "AND (SELECT status FROM sessions WHERE id = ?4) <> 'canceled'"}`,
      )
      // Zip 179: and with the same guests: one added (or removed) at this very moment changes the price, so look again (never a free guest).
      // The finalize as read (when and at what price): a Reopen or a redo since, even at the same price, means look again.
      .bind(ctx.nowIso, price, self ? ctx.nowIso : null, session.id, playerId, used, `${session.finalized_at ?? ''}:${session.final_price_cents ?? -1}`, ...(row.guest_name === undefined ? [] : [row.guest_name, row.guest_status ?? null]))
      .run();
    if (res.meta.changes !== 1) {
      const now = (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId);
      if (now?.payment_status === 'paid') return { ok: true, changed: false };
      throw new HttpError(409, 'changed', 'This game just changed. Look again.');
    }
    await audit(
      ctx.db,
      group.id,
      session.id,
      self ? 'player_self_paid' : 'marked_paid',
      // Zip 160: auditExtra also on a player's own I paid (how it was sent: `payTap`); absent, exactly as before.
      { player: row.display_name, amountCents: price, cashCents: price - used, creditCents: used, ...auditExtra },
      ctx.nowIso,
      actor ?? (self ? self : 'organizer'),
      self ? phoneTagOf(ctx) : null,
    );
  } else {
    if (row.payment_status !== 'paid') {
      // "Credit $3" on a seat that still owes: the organizer's Unmark puts that credit back in the player's pot.
      if (self || (row.status !== 'confirmed' && !fee)) return { ok: true, changed: false };
      // Only while the game is the one this tap read (a Finalize at the same moment may have paid the seat with it).
      const back = await returnSeatCredit(ctx.db, session.id, playerId, ctx.nowIso, 'unmarked', { creditOnly: true, finalizedAsRead: session.finalized_at ?? null });
      if (back <= 0) return { ok: true, changed: false };
      await audit(ctx.db, group.id, session.id, 'marked_unpaid', { player: row.display_name, creditReturnedCents: back }, ctx.nowIso, actor ?? 'organizer');
      return { ok: true, changed: true };
    }
    if (self && !row.self_paid_at) throw new HttpError(409, 'organizer_marked', 'The organizer marked this paid. Ask them to change it.');
    // Zip 169: a player's own "Didn't pay?" is only for the first 5 minutes after their I paid (the page hides the link after that; the server
    // now says the same, as the ticket's already does). Nothing changes; Alex's Check card and his own Paid / Not paid are the answer.
    // Zip 169: the 5 minutes are kept on the server too; 15 seconds of grace so a tap the link allowed at 4:59 is not refused by the network's delay.
    if (self && !takeBackOpen(takeBackUntil(row.self_paid_at), ctx.nowMs - 15_000)) return { ok: true, changed: false };
    if (row.refunded_at) throw new HttpError(409, 'already_settled', 'That payment already came back to them as credit.');
    // One batch: credit that came back from this payment (paid above the final price) is taken back first, only
    // if all of it is still there; the seat is unpaid only once it is; the organizer unmarking takes the credit
    // from the pot back too (a player's own "Didn't pay?" only undoes their cash).
    // Unmark undoes only the latest payment (Alex, Oct 31): when cash was paid on top of the credit (and of cash
    // paid earlier toward the seat), only that cash goes; the credit and the earlier cash stay on the seat, and a
    // second Unmark on "Credit $3" puts the credit back. A payment that was all credit gives the credit back.
    const onSeat = seatCredit((await moneyPictureOf(ctx, group)).ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
    const latestCash = (row.payment_amount_cents ?? 0) - onSeat.usedCents - onSeat.cashCents;
    const before = await creditReturnedAt(ctx.db, session.id, playerId, 'unmarked', ctx.nowIso);
    // What stays on the seat once this Unmark is done: with latest cash (or the player's own Didn't pay?), the credit and the cash held; a
    // payment with no latest cash gives its credit back (below), so only the cash held stays.
    const stays = self || latestCash > 0 ? onSeat.usedCents + onSeat.cashCents : onSeat.cashCents;
    // Zip 52 (review): a seat paid only by cash held from an earlier Finalize (no credit, no cash on top) that covers its price: the Unmark
    // below would take nothing off and pay the seat again with the same cash. Say "nothing changed" and write nothing (no History line).
    // (Not with trim credit live: the full Unmark below takes that back.)
    if (!self && !fee && row.status === 'confirmed' && latestCash <= 0 && onSeat.usedCents === 0 && onSeat.cashCents > 0) {
      const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
      if (price !== undefined && price > 0 && onSeat.cashCents >= price && (await trimBackLeft(ctx.db, session.id, playerId)) === 0) return { ok: true, changed: false };
    }
    // Everything below was worked out for the game as read: a Finalize or Reopen landing first means look again.
    const finalizeAsRead = `${session.finalized_at ?? ''}:${session.final_price_cents ?? -1}`;
    const [, , unpaid] = await ctx.db.batch([
      // The money back from this payment (paid above the final price), and (Zip 49 review) credit a trim gave back from this still-paid seat,
      // go back together: Zip 52, all or nothing with the "unpaid" step below (or the Unmark is refused below and nothing moves).
      // Zip 167 (review): a player's own Didn't pay never ends credit on a seat that was confirmed in the meantime (self_paid_at gone).
      ...undoSeatBackStatements(ctx.db, session.id, playerId, ctx.nowIso, finalizeAsRead, !!self || onlyClaim),
      ctx.db
        .prepare(
          `UPDATE session_players SET payment_status = CASE WHEN status = 'confirmed'${fee ? ` OR ${OPEN_FEE('session_players')}` : ''} THEN 'unpaid' ELSE 'not_applicable' END,
             paid_at = NULL, payment_amount_cents = NULL, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
           WHERE session_id = ?2 AND player_id = ?3 AND payment_status = 'paid' AND refunded_at IS NULL${self || onlyClaim ? ' AND self_paid_at IS NOT NULL' : ''}
             AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE kind = 'kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND reason = 'finalized')
             AND NOT ${TRIM_BACK_LIVE}
             AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?2) = ?4`,
        )
        .bind(ctx.nowIso, session.id, playerId, finalizeAsRead),
      // Only its ledger statement: that one moves credit only once the seat is unpaid, so a blocked Unmark moves nothing.
      ...(self || latestCash > 0
        ? []
        : returnSeatCreditStatements(ctx.db, session.id, playerId, ctx.nowIso, 'unmarked', { creditOnly: true, finalizedAsRead: session.finalized_at ?? null }).slice(1)),
      // A seat that left the game, or a canceled game (an unconfirmed I paid kept it frozen): once the claim is
      // gone, whatever it still holds goes back to the player, as on any drop or cancel.
      ...seatMoneyBackStatements(ctx.db, {
        groupId: group.id,
        sessionId: session.id,
        playerId,
        organizerId: await organizerIdOf(ctx.db, group),
        reason: session.status === 'canceled' ? 'canceled' : 'dropped',
        nowIso: ctx.nowIso,
        // Any seat that is not in (withdrawn, waitlisted, declined) or a canceled game: the same seats as a claim.
        when: (sp) => `(${sp}.status <> 'confirmed' OR (SELECT status FROM sessions WHERE id = ${sp}.session_id) = 'canceled')`,
      }),
      // Only the latest cash went: the credit (and cash held) left on the seat may cover its price on its own. Then
      // the seat is paid with it, and on a finalized game that played, what is above the final price comes back as
      // credit, as Finalize does (never left unused on a seat that owes nothing).
      // Zip 52: also when there was no latest cash (a payment that was credit plus cash held from an earlier Finalize): the credit goes back
      // to the pot above, but the cash held stays on the seat and may cover a low final price on its own. Before, the seat was left unpaid
      // with its price already covered, and that cash could never come back (the audit fuzz's "credit stuck", seeds 11036 and 15002).
      ...(stays > 0 ? repriceStatements(ctx.db, session.id, flatOf(session, settingsOf(group)), ctx.nowIso, await hasGuestColumns(ctx.db)) : []),
      ...(stays > 0 && session.finalized_at && row.played === 1 && session.final_price_cents !== null && session.final_price_cents !== undefined
        ? creditBackStatements(ctx.db, {
            groupId: group.id,
            sessionId: session.id,
            playerId,
            cents: stays - session.final_price_cents * seatUnits(row),
            reason: 'finalized',
            playedCount: session.final_played_count ?? null,
            nowIso: ctx.nowIso,
            settle: false,
            // Only once the reprice paid the seat with exactly that credit, in the finalize this Unmark read.
            guard: `EXISTS (SELECT 1 FROM session_players WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(playerId)} AND payment_status = 'paid' AND self_paid_at IS NULL AND payment_amount_cents = ${stays})
              AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ${sqlText(session.id)}) = '${finalizeAsRead.replace(/'/g, '')}'`,
          })
        : []),
    ]);
    if (unpaid.meta.changes !== 1) {
      // Zip 167: a player's own Didn't pay lost a race with a confirm (Venmo email, Alex's Paid): the payment stays, nothing is undone.
      if (self && (await loadRoster(ctx.db, session.id)).find((r) => r.player_id === playerId)?.self_paid_at === null) return { ok: true, changed: false };
      const fresh = await getSession(ctx.db, group.id, session.id);
      if (`${fresh?.finalized_at ?? ''}:${fresh?.final_price_cents ?? -1}` !== finalizeAsRead) throw new HttpError(409, 'changed', `${row.display_name}’s payment just changed. Look again.`);
      if ((await creditBackLeft(ctx.db, session.id, playerId)) > 0 || (await trimBackLeft(ctx.db, session.id, playerId)) > 0) {
        if (await hasPendingRequest(ctx.db, playerId))
          throw new HttpError(409, 'refund_requested', `${row.display_name} asked for this credit back, so this payment can’t be unmarked. Answer the cash out request on Home first.`);
        throw new HttpError(409, 'credit_spent', `${row.display_name} already used the credit from this game, so this payment can’t be unmarked.`);
      }
      return { ok: true, changed: false };
    }
    const creditBack = self ? 0 : (await creditReturnedAt(ctx.db, session.id, playerId, 'unmarked', ctx.nowIso)) - before;
    await audit(
      ctx.db,
      group.id,
      session.id,
      self ? 'player_self_unpaid' : 'marked_unpaid',
      { player: row.display_name, previousAmountCents: row.payment_amount_cents, previousPaidAt: row.paid_at, ...(creditBack > 0 ? { creditReturnedCents: creditBack } : {}), ...(self ? {} : auditExtra) },
      ctx.nowIso,
      actor ?? (self ? self : 'organizer'),
      self ? phoneTagOf(ctx) : null,
    );
  }
  return { ok: true, changed: true };
}

/**
 * Zip 49 (M-1 and F-4). An I paid is a claim, so nothing ever trimmed or held it while it waited. The moment the organizer confirms it, the seat
 * is brought to what it owes NOW:
 * - it holds whole guest shares it no longer owes (a $28 I paid on a late pair whose debt went down to one share: the game was only one short,
 *   or a sub took the guest's spot): those come back as credit ("$14 back"), so a seat that owes $14 keeps $14;
 * - it holds LESS than it owes (an I paid of $14, then the waiting guest moved in): the cash is held against the seat, which owes the rest
 *   ("$14 due"), so the host no longer reads Paid while their guest's $14 is owed (the same move a Finalize makes on a price rise).
 * - Zip 179: on a finalized game, only that second case: a guest added after Finalize while the I paid was still waiting.
 * Only a seat that is in a game that is on, or an open late drop or no-show. The organizer's seat never comes here.
 */
async function fitConfirmedClaim(ctx: Ctx, group: GroupRow, session: SessionRow, row: { player_id: string; display_name: string; status: string }, fee: ReturnType<typeof lateFeeKind>) {
  if (!(await hasGuestColumns(ctx.db))) return;
  const inGame = row.status === 'confirmed' && !fee && !session.finalized_at && session.status !== 'canceled';
  const debt = fee === 'late_drop' || fee === 'no_show';
  const lateGuest = row.status === 'confirmed' && !fee && !!session.finalized_at && session.status !== 'canceled';
  if (!inGame && !debt && !lateGuest) return;
  const roster = await loadRoster(ctx.db, session.id);
  const now = roster.find((r) => r.player_id === row.player_id);
  if (!now || now.payment_status !== 'paid' || now.refunded_at || now.self_paid_at) return;
  const price = sharesFor(session, roster, settingsOf(group)).get(row.player_id);
  if (price === undefined) return;
  const paid = now.payment_amount_cents ?? 0;
  const seatStatus = now.status === 'withdrawn' ? 'withdrawn' : 'confirmed';
  if (seatStatus === 'confirmed' && now.status !== 'confirmed') return;
  // Only on the game as read: a Finalize or Reopen landing between the confirm and this step changes the price, so nothing moves (review).
  const asRead = session.finalized_at ? `= ${sqlText(session.finalized_at)}` : 'IS NULL';
  const confirmedNow = `EXISTS (SELECT 1 FROM session_players g WHERE g.session_id = ${sqlText(session.id)} AND g.player_id = ${sqlText(row.player_id)} AND g.status = '${seatStatus}'
    AND g.payment_status = 'paid' AND g.self_paid_at IS NULL AND g.payment_updated_at = ${sqlText(ctx.nowIso)})
    AND (SELECT finalized_at FROM sessions WHERE id = ${sqlText(session.id)}) ${asRead}`;
  if (paid > price && !lateGuest) {
    await trimGuestShares(ctx.db, { groupId: group.id, sessionId: session.id, playerId: row.player_id, playerName: row.display_name, priceCents: price, flatCents: flatOf(session, settingsOf(group)), nowIso: ctx.nowIso, guard: confirmedNow, seatStatus });
  } else if (paid > 0 && paid < price && (inGame ? guestIn(now) : lateGuest ? guestIn(now) && now.played === 1 : seatUnits(now) > 1)) {
    // Only a seat whose price went up because of its guest (review: a single player's seat, Guest spot or not, is exactly as before).
    await ctx.db.batch(
      holdShortCashStatements(ctx.db, {
        sessionId: session.id,
        feeCents: price,
        nowIso: ctx.nowIso,
        playerId: row.player_id,
        organizerId: await organizerIdOf(ctx.db, group),
        seatWhere: (sp) => `${sp}.status = '${seatStatus}' AND ${sp}.payment_updated_at = ?1 AND (SELECT finalized_at FROM sessions WHERE id = ${sqlText(session.id)}) ${asRead}`,
      }),
    );
  }
}

/** The organizer paid the venue (or took that back). No share, no credit, nothing counted as collected. */
async function applyCourtPayment(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string, paid: boolean) {
  if (paid && session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  const amountCents = courtCostOf(session, settingsOf(group));
  // The organizer is found by name until their id is saved. A court payment ties money to that person, so their
  // id is saved now: a later rename can never turn this row into a player's.
  if (paid && !group.organizer_player_id) {
    await ctx.db.prepare('UPDATE groups SET organizer_player_id = ? WHERE id = ? AND organizer_player_id IS NULL').bind(playerId, group.id).run();
  }
  const changed = await setCourtPaid(ctx.db, session, playerId, paid, amountCents, ctx.nowIso);
  if (changed) await audit(ctx.db, group.id, session.id, paid ? 'court_paid' : 'court_unpaid', paid ? { amountCents } : {}, ctx.nowIso);
  return { ok: true, changed };
}

/**
 * Remove a name. Someone with no history (never signed up, never paid) is
 * deleted completely. Anyone with history is hidden instead, so old
 * sessions and payments stay intact.
 */
export async function removePlayer(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'player');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(id, group.id).first<{ display_name: string }>();
  if (!p) throw new HttpError(404, 'player_not_found', 'Player not found.');
  // Zip 27 (A-04): someone still in (or waiting for) a game that has not ended is not removed: hidden, they would stay in "N in" and owe
  // their share, and their phone could no longer drop them out. The organizer takes them out of those games first (gear > Players), then
  // removes the name. Nothing is changed by the refusal.
  const { results: upcoming } = await ctx.db
    .prepare(
      `SELECT s.starts_at FROM session_players sp JOIN sessions s ON s.id = sp.session_id
       WHERE sp.player_id = ? AND s.group_id = ? AND sp.status IN ('confirmed', 'waitlisted') AND s.status <> 'canceled' AND s.ends_at > ?
       ORDER BY s.starts_at`,
    )
    .bind(id, group.id, ctx.nowIso)
    .all<{ starts_at: string }>();
  if (upcoming.length > 0) {
    const days = upcoming.map((u) => formatShortDate(u.starts_at, group.timezone));
    const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
    const list = days.length <= 3 ? and(days) : `${days.slice(0, 3).join(', ')} and ${days.length - 3} more`;
    throw new HttpError(
      409,
      'player_in_games',
      `${p.display_name} is still in ${upcoming.length === 1 ? 'a game' : `${upcoming.length} games`} (${list}). Take ${p.display_name} out of ${upcoming.length === 1 ? 'it' : 'them'} first (gear > Players), then remove the name.`,
    );
  }
  // Zip 56 "Tournaments" piece 2: a ticket is money (and a spot). While the name holds one on a tournament whose night has not started (a spot,
  // a place in line, money), it stays: the organizer takes them off the list first (Tournament > Tickets), which gives the money back as credit.
  // An I paid still waiting is answered first, whatever the stage. From the start of the night a ticket is history (it was played, or a hold that
  // comes back by itself after the night): the name can be hidden. Any ticket at all is history (never deleted with the name). A database before
  // migration 0024 has no tickets: nothing changes.
  const tickets = await ctx.db
    .prepare(
      `SELECT t.name, t.status, t.final_date, t.start_minutes, k.place, k.credit_cents + k.paid_cents AS money, k.claim_cents AS claim
       FROM tournament_tickets k JOIN tournaments t ON t.id = k.tournament_id WHERE k.player_id = ?`,
    )
    .bind(id)
    .all<{ name: string; status: string; final_date: string | null; start_minutes: number | null; place: string; money: number; claim: number }>()
    .then((r) => r.results)
    .catch(() => [] as { name: string; status: string; final_date: string | null; start_minutes: number | null; place: string; money: number; claim: number }[]);
  // Zip 64: a finalized tournament starts at its real start (Plays, in start_minutes; 7:00 PM for one picked before Zip 64).
  const started = (d: string | null, s: number | null) => !!d && ctx.nowMs >= startMsOf(d, s ?? NIGHT_START_MINUTES, group.timezone);
  const holds = tickets.find((k) => k.claim > 0 || (k.status !== 'canceled' && !started(k.final_date, k.start_minutes) && (k.place !== 'none' || k.money > 0)));
  if (holds) {
    throw new HttpError(409, 'player_has_ticket', `${p.display_name} holds a ticket for ${theName(holds.name)}. Take ${p.display_name} off its Tickets list first.`);
  }
  const ticket = { n: tickets.length };
  const history = await ctx.db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM session_players WHERE player_id = ?1 AND (status <> 'declined' OR payment_status = 'paid')) +
         (SELECT COUNT(*) FROM credit_ledger WHERE player_id = ?1) +
         (SELECT COUNT(*) FROM refund_requests WHERE player_id = ?1) AS n`,
    )
    .bind(id)
    .first<{ n: number }>();
  if ((history?.n ?? 0) + (ticket?.n ?? 0) > 0) {
    await ctx.db.prepare('UPDATE players SET is_active = 0, is_new = 0 WHERE id = ?').bind(id).run();
    await audit(ctx.db, group.id, null, 'player_hidden', { name: p.display_name }, ctx.nowIso);
    return { result: 'hidden' };
  }
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM player_devices WHERE player_id = ?').bind(id),
    ctx.db.prepare('DELETE FROM session_action_tokens WHERE player_id = ?').bind(id),
    ctx.db.prepare('DELETE FROM session_players WHERE player_id = ?').bind(id),
    ctx.db.prepare('DELETE FROM players WHERE id = ? AND group_id = ?').bind(id, group.id),
  ]);
  await audit(ctx.db, group.id, null, 'player_deleted', { name: p.display_name }, ctx.nowIso);
  return { result: 'deleted' };
}

export async function generateSessions(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const created = await ensureSessions(ctx.db, group, ctx.nowMs, autoInNew(ctx, group));
  return { created };
}

function playerFields(body: Record<string, unknown>) {
  return {
    name: v.playerName(body.name),
    phone: v.optionalPhone(body.phone),
    isRegular: v.optionalBool(body.isRegular, 'isRegular', true),
    isActive: v.optionalBool(body.isActive, 'isActive', true),
    canReceiveSubstituteInvites: v.optionalBool(body.canReceiveSubstituteInvites, 'canReceiveSubstituteInvites', true),
    venmo: v.venmoHandle(body.venmo),
  };
}

function uniqueNameError(err: unknown): never {
  if (err instanceof Error && /UNIQUE/i.test(err.message)) throw new HttpError(409, 'duplicate_name', 'Another player already has that name.');
  throw err;
}

export async function createPlayer(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const f = playerFields(body);
  const count = await ctx.db.prepare('SELECT COUNT(*) AS n FROM players WHERE group_id = ?').bind(group.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 30) throw new HttpError(409, 'too_many_players', 'That is enough players for one group.');
  const id = newId();
  try {
    await ctx.db
      .prepare(
        `INSERT INTO players (id, group_id, display_name, phone_number, is_regular, is_active, can_receive_substitute_invites, sort_order, created_at, venmo_handle)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, group.id, f.name, f.phone, +f.isRegular, +f.isActive, +f.canReceiveSubstituteInvites, count?.n ?? 0, ctx.nowIso, f.venmo ?? null)
      .run();
  } catch (err) {
    uniqueNameError(err);
  }
  await audit(ctx.db, group.id, null, 'player_added', { name: f.name }, ctx.nowIso);
  return { id };
}

/**
 * Zip 167: a rename sticks everywhere. History lines (admin_audit_log) keep a player's name as plain text from the moment of the tap,
 * so after a rename the old name is rewritten to the new one, this group only, exact match on the old name:
 *  - actor_label: "Jacob Gross" and "organizer as Jacob Gross" (Acting for others reads this, so one phone no longer shows two names),
 *  - details_json: the "player" and "partner" fields, and "name" on the lines about a player being added or saved. A line that names a
 *    player id is only rewritten when it is this player's id (an old line of someone else who once had the same name stays).
 * The statements ride in the same batch as the player's save (all or nothing), no table read. Lines about two players in one sentence
 * ("A + B", "A and B") are left as written.
 */
export function renamePlayerStatements(db: D1Database, groupId: string, playerId: string, oldName: string, newName: string): D1PreparedStatement[] {
  // A player literally named "organizer" would match the organizer's own lines: leave those alone.
  if (!oldName || oldName === newName || oldName.trim().toLowerCase() === 'organizer') return [];
  const mine = `(json_extract(details_json, '$.playerId') IS NULL OR json_extract(details_json, '$.playerId') = ?4)`;
  return [
    db
      .prepare(`UPDATE admin_audit_log SET actor_label = CASE WHEN actor_label = ?1 THEN ?2 ELSE 'organizer as ' || ?2 END
                WHERE group_id = ?3 AND (actor_label = ?1 OR actor_label = 'organizer as ' || ?1)`)
      .bind(oldName, newName, groupId),
    db
      .prepare(`UPDATE admin_audit_log SET details_json = json_set(details_json, '$.player', ?2)
                WHERE group_id = ?3 AND json_valid(details_json) AND json_extract(details_json, '$.player') = ?1 AND ${mine}`)
      .bind(oldName, newName, groupId, playerId),
    db
      .prepare(`UPDATE admin_audit_log SET details_json = json_set(details_json, '$.partner', ?2)
                WHERE group_id = ?3 AND json_valid(details_json) AND json_extract(details_json, '$.partner') = ?1`)
      .bind(oldName, newName, groupId),
    db
      .prepare(`UPDATE admin_audit_log SET details_json = json_set(details_json, '$.name', ?2)
                WHERE group_id = ?3 AND action IN ('player_added', 'player_updated', 'player_self_added')
                  AND json_valid(details_json) AND json_extract(details_json, '$.name') = ?1`)
      .bind(oldName, newName, groupId),
  ];
}

export async function updatePlayer(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'player');
  const f = playerFields(body);
  // Zip 167: the name before this save, so a rename can follow the History lines that kept it as plain text (below).
  const before = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(id, group.id).first<{ display_name: string }>();
  let res;
  try {
    // Zip 167: the History rewrite for a rename is part of the same batch as the save (all or nothing).
    [res] = await ctx.db.batch([
      ctx.db
        .prepare(
          `UPDATE players SET display_name = ?, phone_number = ?, is_regular = ?, is_active = ?, can_receive_substitute_invites = ?,
           is_new = 0,
           venmo_handle = CASE WHEN ? = 1 THEN ? ELSE venmo_handle END
         WHERE id = ? AND group_id = ?`,
        )
        .bind(f.name, f.phone, +f.isRegular, +f.isActive, +f.canReceiveSubstituteInvites, +(f.venmo !== undefined), f.venmo ?? null, id, group.id),
      ...(before ? renamePlayerStatements(ctx.db, group.id, id, before.display_name, f.name) : []),
    ]);
  } catch (err) {
    uniqueNameError(err);
  }
  if (res.meta.changes !== 1) throw new HttpError(404, 'player_not_found', 'Player not found.');
  await audit(ctx.db, group.id, null, 'player_updated', { name: f.name, active: f.isActive }, ctx.nowIso);
  return { ok: true };
}

export async function updateGroup(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  // Fields left out of the request keep their saved values (Settings saves one row at a time).
  const name = body.name === undefined ? group.name : v.text(body.name, 'name', { max: 60 });
  const venmoUrl = body.venmoUrl === undefined ? group.venmo_url : v.optionalUrl(body.venmoUrl, 'venmoUrl');
  const organizerName = body.organizerName === undefined ? group.organizer_name : v.optionalText(body.organizerName, 'organizerName', 40);
  const venueName = body.venueName === undefined ? group.venue_name : v.optionalText(body.venueName, 'venueName', 80);
  const venueAddress = body.venueAddress === undefined ? group.venue_address : v.optionalText(body.venueAddress, 'venueAddress', 160);
  const firstSessionDate = body.firstSessionDate === undefined ? group.first_session_date : v.optionalDate(body.firstSessionDate, 'firstSessionDate');
  const openAccess = body.openAccess === undefined ? !!group.open_access : v.bool(body.openAccess, 'openAccess');
  // Group word: leave out to keep it, null or "" to remove it.
  let wordHash = group.group_word_hash;
  if (body.groupWord !== undefined) {
    const word = v.optionalText(body.groupWord, 'groupWord', 40);
    if (word !== null && word.length < 2) throw new HttpError(400, 'invalid_groupWord', 'The group word needs at least 2 letters.');
    wordHash = word === null ? null : await hashGroupWord(word);
  }
  const settings = normalizeSettings({ ...settingsOf(group), ...(body.settings as object) });
  // Zip 24 "Booking hours": a CHANGED usual game time (Settings > Schedule) must sit inside the venue hours. Any other save is untouched.
  {
    const before = settingsOf(group);
    if (settings.defaultStartMinutes !== before.defaultStartMinutes || settings.defaultEndMinutes !== before.defaultEndMinutes) {
      await enforceUsualTime(ctx, group.id, settings.defaultStartMinutes, settings.defaultEndMinutes, group.settings_json);
    }
  }
  // The Apple Pay / Zelle number lives inside settings_json (normalizeSettings only keeps the numbers, so it is put back here).
  let zelleRaw: string | undefined = (() => {
    try {
      const z = (JSON.parse(group.settings_json || '{}') as { zelleNumber?: unknown }).zelleNumber;
      return typeof z === 'string' ? z : undefined;
    } catch {
      return undefined;
    }
  })();
  if (body.zelleNumber !== undefined) {
    const z = v.optionalText(body.zelleNumber, 'zelleNumber', 24);
    if (z !== null && !/^[0-9+().\s-]{7,24}$/.test(z)) throw new HttpError(400, 'invalid_zelleNumber', 'Enter a phone number, like 248-555-0123.');
    zelleRaw = z ?? '';
  }
  // Zip 43 (server/venueAlert.ts): the two charge days also live inside settings_json (`venueDays`). Every save keeps them (normalizeSettings only keeps
  // the numbers, so they are put back here, like the Zelle number); a save that names them changes them. Nothing here reads a switch.
  const venueBefore = venueDaysOf(group.settings_json);
  let venueDays = venueBefore;
  let venueChangedAt = venueDaysChangedAt(group.settings_json);
  // Zip 51 (F-9): the days in force before each move (shared/venueAlert.ts venueDaysHistoryOf), kept as they are unless a day moves now.
  let venueHistory: VenueDaysSpan[] = venueDaysHistoryOf(group.settings_json);
  const hadVenueDays = (() => {
    try {
      return (JSON.parse(group.settings_json || '{}') as { venueDays?: unknown }).venueDays !== undefined;
    } catch {
      return false;
    }
  })();
  if (body.venueDays !== undefined) {
    const raw = (body.venueDays ?? {}) as Record<string, unknown>;
    const whole = (x: unknown, name: string, min: number, max: number) => {
      if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) throw new HttpError(400, `invalid_${name}`, 'Pick a day from the list.');
      return x;
    };
    venueDays = {
      membershipDay: raw.membershipDay === undefined ? venueDays.membershipDay : whole(raw.membershipDay, 'membershipDay', 1, MEMBERSHIP_DAY_MAX),
      courtDay: raw.courtDay === undefined ? venueDays.courtDay : whole(raw.courtDay, 'courtDay', COURT_LAST_DAY, COURT_DAY_MAX),
    };
    venueDays = normalizeVenueDays(venueDays);
    // A day that really moved starts the no-backfill clock over (shared/venueAlert.ts venueDaysChangedAt); picking the same day again changes nothing.
    if (venueDays.membershipDay !== venueBefore.membershipDay || venueDays.courtDay !== venueBefore.courtDay) {
      // Zip 51 (F-9): the old days are written down with when they were in force, so a charge day that already came under them stays.
      const since = venueChangedAt > 0 ? venueChangedAt : venueHistory.length ? venueHistory[venueHistory.length - 1].until : 0;
      if (ctx.nowMs > since) venueHistory = [...venueHistory, { membershipDay: venueBefore.membershipDay, courtDay: venueBefore.courtDay, from: since, until: ctx.nowMs }].slice(-VENUE_HISTORY_MAX);
      venueChangedAt = ctx.nowMs;
    }
  }
  const withZelle = zelleRaw === undefined ? settings : { ...settings, zelleNumber: zelleRaw };
  const withDays =
    body.venueDays !== undefined || hadVenueDays
      ? { ...withZelle, venueDays: { ...venueDays, ...(venueChangedAt > 0 ? { changedAt: venueChangedAt } : {}), ...(venueHistory.length ? { history: venueHistory } : {}) } }
      : withZelle;
  // Zip 81 (server/venueHours.ts): the venue hours (normal week, special entries) live inside settings_json too. Every save keeps them as they
  // are; only their own sheet changes them.
  const storedSettings = (() => {
    try {
      const vh = (JSON.parse(group.settings_json || '{}') as { venueHours?: unknown }).venueHours;
      return vh === undefined ? withDays : { ...withDays, venueHours: vh };
    } catch {
      return withDays;
    }
  })();
  // Zip 27 (A-01): a new "Price per player" or "Typical court cost" never re-prices a finalized game. Its rules are written down first,
  // from what it shows right now (a failure here changes nothing). Any other save is untouched.
  {
    const before = settingsOf(group);
    if (settings.pricePerPlayerCents !== before.pricePerPlayerCents || settings.typicalCourtCostCents !== before.typicalCourtCostCents) {
      await lockFinalizedGames(ctx.db, group.id, await everyoneSettings(ctx, group), ctx.nowIso);
    }
  }
  await ctx.db
    .prepare(
      // Zip 81: venueHours is taken from the row AT the write (a venue hours save that landed while this request ran is never undone).
      `UPDATE groups SET name = ?, venmo_url = ?,
         settings_json = CASE WHEN json_valid(settings_json) AND json_type(settings_json, '$.venueHours') = 'object'
           THEN json_set(?, '$.venueHours', json(json_extract(settings_json, '$.venueHours'))) ELSE json_remove(?, '$.venueHours') END,
         organizer_name = ?, venue_name = ?, venue_address = ?, first_session_date = ?,
         open_access = ?, group_word_hash = ?
       WHERE id = ?`,
    )
    .bind(name, venmoUrl, JSON.stringify(storedSettings), JSON.stringify(storedSettings), organizerName, venueName, venueAddress, firstSessionDate, openAccess ? 1 : 0, wordHash, group.id)
    .run();
  await audit(
    ctx.db,
    group.id,
    null,
    'settings_updated',
    { name, venmoUrl, organizerName, venueName, venueAddress, firstSessionDate, openAccess, groupWordSet: !!wordHash, settings, ...(zelleRaw === undefined ? {} : { zelleNumber: zelleRaw }), ...(body.venueDays !== undefined ? { venueDays } : {}) },
    ctx.nowIso,
  );
  const upkept = { ...group, settings_json: JSON.stringify(storedSettings), first_session_date: firstSessionDate };
  await ensureSessions(ctx.db, upkept, ctx.nowMs, autoInNew(ctx, upkept));
  // Zip 39, Audit A item A-18 ("Made cheaper after paying", server/cheaperFix.ts; off: nothing here, exactly main's): a new "Price per player"
  // changes the flat price of every open game that follows it, so their seats are repriced now, the way the Short games and Booking hours
  // switches already do it: an unpaid seat whose credit now covers the price is paid with it, a seat paid with credit that is now short owes
  // the rest. Cash is never taken back (it is settled at Finalize). A finalized game keeps its lock (Zip 27) and is not open anyway; a 1.5,
  // 2.5 or 3 hour game priced by its own row does not change, so nothing is written for it.
  if (settings.pricePerPlayerCents !== settingsOf(group).pricePerPlayerCents && (await cheaperFixFor(ctx, group.id, true))) {
    // The rules for EVERYONE (the Settings rows), never this phone's private Short games link: the new price is everyone's.
    const everyone = await everyoneSettings(ctx, group);
    const flags = { ...(everyone.shortGames === true ? { shortGames: true as const } : {}), ...(everyone.longGames === true ? { longGames: true as const } : {}) };
    const before = { ...settingsOf(group), ...flags };
    const after = { ...settings, ...flags };
    const { results: open } = await ctx.db
      .prepare(`SELECT *, ${priceLockCol('sessions')} FROM sessions WHERE group_id = ? AND status <> 'canceled' AND finalized_at IS NULL AND ends_at > ?`)
      .bind(group.id, new Date(ctx.nowMs - 30 * 86_400_000).toISOString())
      .all<SessionRow>();
    for (const s of open) {
      if (flatOf(s, after) !== flatOf(s, before)) await ctx.db.batch(repriceStatements(ctx.db, s.id, flatOf(s, after), ctx.nowIso, await hasGuestColumns(ctx.db)));
    }
  }
  return { ok: true };
}

export async function changePin(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  // Zip 50 (Audit C F-5): 5 wrong current PINs on this phone, then 15 minutes' wait (Change PIN only; sign-in is never affected).
  await checkCurrentPinCounted(ctx, group, body.currentPin);
  const next = v.pin(body.newPin, 'newPin');
  // Never let the real PIN become the read-only one (that PIN is meant to be handed to helpers).
  if (next === readOnlyPin(ctx.env)) throw new HttpError(400, 'invalid', 'Pick a different PIN.');
  await ctx.db.prepare('UPDATE groups SET admin_pin_hash = ? WHERE id = ?').bind(await hashPin(next), group.id).run();
  await revokeAdminSessions(ctx, group.id);
  await startAdminSession(ctx, group.id);
  // Zip 50 (F-10): the new PIN ends every old "known organizer phone" mark; this phone gets a new one.
  const fresh = await ctx.db.prepare('SELECT admin_pin_hash FROM groups WHERE id = ?').bind(group.id).first<{ admin_pin_hash: string }>();
  if (fresh?.admin_pin_hash) await markKnownOrganizerPhone(ctx, fresh.admin_pin_hash);
  await audit(ctx.db, group.id, null, 'pin_changed', {}, ctx.nowIso);
  return { ok: true };
}

export async function rotateLink(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const key = randomToken(18);
  await ctx.db.prepare('UPDATE groups SET group_key = ? WHERE id = ?').bind(key, group.id).run();
  await audit(ctx.db, group.id, null, 'player_link_rotated', {}, ctx.nowIso);
  return { playerLink: playerLinkFor(ctx, { ...group, group_key: key }) };
}

function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  // Stop spreadsheet apps from treating a cell as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportData(ctx: Ctx): Promise<Response> {
  const group = await requireAdmin(ctx);
  const tz = group.timezone;
  const sessions = await loadSessions(ctx.db, group.id, '0000');
  const rosters = await loadRosters(ctx.db, group.id, '0000');
  const organizerId = await organizerIdOf(ctx.db, group);
  const header = [
    'Date', 'Time', 'Session status', 'Court booking', 'Venue', 'Reservation',
    'Cancellation deadline', 'Player', 'Player status', 'Price', 'Payment', 'Paid at', 'Amount paid', 'Refunded at',
  ];
  const settings = settingsOf(group);
  const lines = [header.map(csvCell).join(',')];
  for (const s of sessions) {
    const roster = rosters.get(s.id) ?? [];
    const shares = sharesFor(s, roster, settings);
    const base = [
      formatShortDate(s.starts_at, tz),
      formatTimeRange(s.starts_at, s.ends_at, tz),
      s.status,
      shownCourt(s.booking_status, s.court_state).bookingStatus,
      s.venue_name,
      s.reservation_reference,
      s.cancellation_deadline_at ? formatDateTime(s.cancellation_deadline_at, tz) : '',
    ];
    if (roster.length === 0) lines.push([...base, '', '', '', '', '', '', ''].map(csvCell).join(','));
    for (const r of roster) {
      // The organizer pays the venue: no player price, and their paid mark is the court.
      const isMe = r.player_id === organizerId;
      const share = isMe ? undefined : shares.get(r.player_id);
      lines.push(
        [
          ...base,
          r.display_name,
          r.status,
          share === undefined ? '' : formatCents(share),
          isMe && r.payment_status !== 'not_applicable' ? (r.payment_status === 'paid' ? 'court paid' : 'court due') : r.payment_status,
          r.paid_at ? formatDateTime(r.paid_at, tz) : '',
          r.payment_amount_cents === null ? '' : formatCents(r.payment_amount_cents),
          r.refunded_at ? formatDateTime(r.refunded_at, tz) : '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return new Response(lines.join('\n') + '\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="pickleball-export.csv"',
      'Cache-Control': 'no-store',
    },
  });
}

// The backup's tables live in server/backupData.ts (shared with the weekly copy, worker/backup.ts).
export { BACKUP_TABLES } from './backupData';

/**
 * GET /api/admin/backup: everything needed to rebuild the site's data, as
 * one file. Restore it with scripts/restore-backup.mjs (docs/RESTORE.md).
 * Organizer only. It holds phone numbers and the PIN's hash, so it's private.
 */
export async function backupFile(ctx: Ctx): Promise<Response> {
  const group = await requireAdmin(ctx);
  const p = localParts(ctx.nowMs, group.timezone);
  const stamp = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const backup = await backupObject(ctx.db, group.name, ctx.nowIso);
  // Read-only PIN (server/viewOnly.ts): never hand out the real PIN's hash or the group word's hash (a short PIN can be guessed
  // from its hash offline). The file is otherwise the same, so View as still works; a restore needs the real PIN's own file.
  if (viewOnlyCookie(ctx)) backup.tables.groups = backup.tables.groups.map((g) => ({ ...g, admin_pin_hash: '', group_word_hash: null }));
  // Zip 30: nor the phone codes (History's device_tag): a helper with the read-only PIN gets the History lines without them.
  if (viewOnlyCookie(ctx) && backup.tables.admin_audit_log) backup.tables.admin_audit_log = backup.tables.admin_audit_log.map((r) => ('device_tag' in r ? { ...r, device_tag: null } : r));
  // Zip 50 (version 2 files): nor the organizer sign-ins (stored as hashes; such a file cannot be restored anyway, F-11).
  if (viewOnlyCookie(ctx) && backup.tables.admin_sessions) backup.tables.admin_sessions = [];
  const body = JSON.stringify(backup, null, 1);
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="pickleball-backup-${stamp}.json"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const ACTIVITY_PAGE = 80;
const ORGANIZER_NAME_SQL = 'SELECT display_name FROM players WHERE id = ?';

/** Zip 30: the organizer's own player name (only asked while "Acting for others" is on). */
async function organizerNameOf(ctx: Ctx, group: GroupRow): Promise<string | null> {
  const id = await organizerIdOf(ctx.db, group);
  if (!id) return null;
  const row = await ctx.db.prepare(ORGANIZER_NAME_SQL).bind(id).first<{ display_name: string }>();
  return row?.display_name ?? null;
}

/**
 * Zip 177: one player's lines: their own taps (their name, or "organizer as <name>") and anything done for them (the line names them by id or
 * name; a swap names who took over or whose spot they took; team lines list names as "A + B" or "A and B; C and D"). Searches all of History, not just the pages already loaded. Only asked when a player is picked.
 * The player comes from the group's own list in the same query, so it costs no extra trip.
 */
const PLAYER_LINES_SQL = ` AND EXISTS (SELECT 1 FROM players p WHERE p.id = ? AND p.group_id = a.group_id AND (
       a.actor_label IN (p.display_name, 'organizer as ' || p.display_name)
       OR json_extract(a.details_json, '$.playerId') = p.id
       OR p.display_name IN (json_extract(a.details_json, '$.player'), json_extract(a.details_json, '$.name'), json_extract(a.details_json, '$.who'), json_extract(a.details_json, '$.swapIn'), json_extract(a.details_json, '$.sub'))
       OR instr('|' || replace(replace(replace(COALESCE(json_extract(a.details_json, '$.players'), '') || '; ' || COALESCE(json_extract(a.details_json, '$.paired'), '') || '; ' || COALESCE(json_extract(a.details_json, '$.winnerPlayers'), ''), ' + ', '|'), ' and ', '|'), '; ', '|') || '|', '|' || p.display_name || '|') > 0))`;

/** GET /api/admin/activity?before=<iso>&player=<id>: History > Activity, newest first. */
export async function activity(ctx: Ctx): Promise<ActivityPage> {
  const group = await requireAdmin(ctx);
  const before = ctx.url.searchParams.get('before');
  const until = before && !Number.isNaN(Date.parse(before)) ? before : '9999';
  // Zip 30 "Acting for others" (server/actingForOthers.ts): a tap made for someone else gets "from Mitchel's phone", only while on (off: this
  // answer is exactly main's and the phone-code read never runs). Zip 143: asked first (a switch question, answered from the switch rows the
  // sign-in check already read), so the page's reads go in ONE trip while "Fewer database trips" is on: the list, the organizer's player and
  // name, and the phone codes (they were four trips one after another). Off: each read on its own, as before.
  const acting = await actingOthersFlags(ctx, group.id);
  const player = ctx.url.searchParams.get('player');
  const list = {
    sql: `SELECT a.*, s.starts_at AS session_starts_at FROM admin_audit_log a LEFT JOIN sessions s ON s.id = a.session_id
       WHERE a.group_id = ? AND a.created_at < ?${player ? PLAYER_LINES_SQL : ''} ORDER BY a.created_at DESC LIMIT ?`,
    values: [group.id, until, ...(player ? [player] : []), ACTIVITY_PAGE + 1] as unknown[],
  };
  await fewerDb(ctx)?.prefetch([
    { kind: 'all', ...list },
    ...(acting.on && group.organizer_player_id
      ? [{ kind: 'first' as const, ...organizerIdRead(group) }, { kind: 'first' as const, sql: ORGANIZER_NAME_SQL, values: [group.organizer_player_id] as unknown[] }]
      : []),
    ...(acting.on ? [{ kind: 'all' as const, ...taggedLinesRead(group.id, ctx.nowMs) }] : []),
  ]);
  const { results } = await ctx.db
    .prepare(list.sql)
    .bind(...list.values)
    .all<{ id: string; actor_label: string; action: string; details_json: string; created_at: string; session_starts_at: string | null }>();
  const judged = acting.on
    ? (await actingOthersPicture(ctx.db, group.id, ctx.nowMs, [group.organizer_name, await organizerNameOf(ctx, group)])).judged
    : null;
  return {
    entries: results.slice(0, ACTIVITY_PAGE).map((a) => {
      const from = judged?.get(a.id);
      return {
        id: a.id,
        actorLabel: a.actor_label,
        action: a.action,
        details: safeParse(a.details_json),
        createdAt: a.created_at,
        sessionStartsAt: a.session_starts_at,
        ...(from ? { from: fromNote(from) } : {}),
      };
    }),
    more: results.length > ACTIVITY_PAGE,
  };
}

/**
 * POST /api/admin/sessions { startsAt, endsAt, note? }: a one-off game.
 * It works like any other session from then on. The same date and time as
 * an existing game is refused, so a double tap can't make two.
 */
export async function addGame(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const startsAt = v.isoTime(body.startsAt, 'startsAt');
  const endsAt = v.isoTime(body.endsAt, 'endsAt');
  if (!startsAt || !endsAt) throw new HttpError(400, 'invalid_time', 'Pick a date, start time, and end time.');
  const length = Date.parse(endsAt) - Date.parse(startsAt);
  if (length <= 0) throw new HttpError(400, 'invalid_time', 'The end time must be after the start time.');
  if (length > 6 * 3600_000) throw new HttpError(400, 'invalid_time', 'A game can be at most 6 hours long.');
  if (Date.parse(startsAt) <= ctx.nowMs) throw new HttpError(400, 'invalid_time', 'Pick a time in the future.');
  // Zip 24 "Booking hours": a new game must sit inside the venue hours (Zip 81: that date's hours).
  await enforceBookingHours(ctx, group.id, group.timezone, startsAt, endsAt, group.settings_json);
  const note = v.optionalText(body.note, 'note', 80);
  // Zip 14: the court from the Court row (only there while "Game day card" is on). Off: ignored, exactly as main ignores a field it does not know.
  const numbersOn = (body.court !== undefined && body.court !== null) || (body.court2 !== undefined && body.court2 !== null) ? await gameDayCardFor(ctx, group.id) : false;
  let court = numbersOn && body.court !== undefined && body.court !== null ? courtBody(body.court) : null;
  // Zip 172: Add game's Courts 1 | 2 (missing: 1 court, the old insert). A 2-court game may carry two court numbers (lowest first).
  if (body.courts !== undefined && body.courts !== 1 && body.courts !== 2) throw new HttpError(400, 'invalid_courts', 'Pick 1 or 2 courts.');
  const two = body.courts === 2;
  let court2 = two && numbersOn && body.court2 !== undefined && body.court2 !== null ? courtBody(body.court2) : null;
  if (court2 !== null && court === null) [court, court2] = [court2, null];
  if (court !== null && court2 !== null && court === court2) throw new HttpError(400, 'invalid_court', 'Pick two different courts.');
  if (court !== null && court2 !== null && court2 < court) [court, court2] = [court2, court];
  const tz = group.timezone;
  const clash = await ctx.db
    .prepare('SELECT id, status FROM sessions WHERE group_id = ? AND starts_at = ?')
    .bind(group.id, startsAt)
    .first<{ id: string; status: string }>();
  if (clash) {
    const when = formatDateTime(startsAt, tz);
    throw new HttpError(
      409,
      'game_exists',
      clash.status === 'canceled' ? `There’s already a canceled game at ${when}. Reopen it instead.` : `There’s already a game at ${when}.`,
    );
  }
  const settings = settingsOf(group);
  const id = newId();
  // Zip 76: a game moved away from this exact time still holds it as its planned start (unique per group): then this one plans nothing.
  const plannedTaken = await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND planned_starts_at = ?').bind(group.id, startsAt).first();
  // Before the first session date, a game still shows (like "Show this session").
  const early = startsAt < visibleFrom(group) ? 1 : 0;
  try {
    await ctx.db
      .prepare(
        // One insert. The court column is named only when a court was picked, so a game added without one is exactly the old insert.
        // Zip 76 (the 🎾75 audit): planned_starts_at is the game's own start, so the schedule counts it as that day's game: a Tue or Thu extra
        // game added beyond the horizon never gets the usual game added next to it when the horizon reaches the day (ensureSessions matches by day).
        `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at${court !== null ? ', court' : ''}${two ? ', courts, court2' : ''})
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?${court !== null ? ', ?' : ''}${two ? ', 2, ?' : ''})`,
      )
      .bind(id, group.id, startsAt, endsAt, plannedTaken ? null : startsAt, defaultDeadline(startsAt, settings), note, early, ctx.nowIso, ctx.nowIso, ...(court !== null ? [court] : []), ...(two ? [court2] : []))
      .run();
  } catch (err) {
    if (err instanceof Error && /UNIQUE/i.test(err.message)) throw new HttpError(409, 'game_exists', `There’s already a game at ${formatDateTime(startsAt, tz)}.`);
    throw err;
  }
  await audit(ctx.db, group.id, id, 'session_added', { startsAt, note, ...(court !== null ? { court } : {}), ...(two ? { courts: 2, court2 } : {}) }, ctx.nowIso);
  // Zip 121 auto-in (only while the CourtReserve sync is on): he is in the game he just added.
  await autoInGames(ctx, group, [id]);
  return { id };
}

/** The organizer's own player record: the saved one, else a player with their name. */
/** organizerPlayer's first read, word for word (Zip 68: the dashboard sends it in its shared trip). Null when no player is saved. */
const organizerPlayerRead = (group: Pick<GroupRow, 'id' | 'organizer_player_id'>): ReadSpec | null =>
  group.organizer_player_id ? { sql: 'SELECT id, display_name FROM players WHERE id = ? AND group_id = ?', values: [group.organizer_player_id, group.id] } : null;

export async function organizerPlayer(ctx: Ctx, group: GroupRow, create: boolean): Promise<{ id: string; name: string } | null> {
  const saved = organizerPlayerRead(group);
  if (saved) {
    const p = await ctx.db
      .prepare(saved.sql)
      .bind(...saved.values)
      .first<{ id: string; display_name: string }>();
    if (p) return { id: p.id, name: p.display_name };
  }
  const name = (group.organizer_name ?? '').trim();
  if (!name) return null;
  const all = await getPlayers(ctx.db, group.id);
  let p = all.find((x) => x.display_name.trim().toLowerCase() === name.toLowerCase());
  if (!p && !create) return null;
  let id = p?.id;
  if (!id) {
    id = newId();
    await ctx.db
      .prepare(
        `INSERT INTO players (id, group_id, display_name, is_regular, is_active, can_receive_substitute_invites, sort_order, created_at)
         VALUES (?, ?, ?, 1, 1, 0, ?, ?)`,
      )
      .bind(id, group.id, name, all.length, ctx.nowIso)
      .run();
  } else if (!p!.is_active) {
    await ctx.db.prepare('UPDATE players SET is_active = 1 WHERE id = ?').bind(id).run();
  }
  if (create) await ctx.db.prepare('UPDATE groups SET organizer_player_id = ? WHERE id = ?').bind(id, group.id).run();
  return { id, name: p?.display_name ?? name };
}

/**
 * POST /api/admin/sessions/:id/me { in }: the organizer signs up (or drops
 * out) like any player, under their name from Settings. Real, and logged.
 */
export async function organizerInOut(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const goingIn = v.bool(body.in, 'in');
  const me = await organizerPlayer(ctx, group, true);
  if (!me) throw new HttpError(400, 'name_needed', 'Add your name in Settings first (Group > Your name).');
  if (goingIn) {
    const res = await joinSession(ctx.db, session, me.id, ctx.nowMs, 'auto', settingsOf(group));
    await clearLateDrop(ctx.db, session.id, me.id);
    if (res.result !== 'already_confirmed') await audit(ctx.db, group.id, session.id, 'player_join', { player: me.name, result: res.result, organizer: true }, ctx.nowIso, me.name);
    return res;
  }
  // Zip 121 auto-in, "Out, keep court" (the gear, only while the CourtReserve sync is on): off this game's roster only. The game and its court
  // stay as they are; an organizer tap: no late drop, no late fee, no credit change, and (as for every organizer tap) no drop Telegram.
  // Only while the sync is on (the gear shows it only then): a stale page's tap with the sync off is a plain Out, late fee rules and all.
  const keepCourt = body.keepCourt === true && (await courtReserveOn(ctx, group.id));
  // Late fees: the organizer's own late drop counts like any player's (it can leave them owing $14, cleared in one tap).
  const lateFees = keepCourt ? false : await lateFeesFor(ctx, group.id);
  const res = await withdraw(ctx.db, group, session, me.id, ctx.nowMs, { lateFees });
  const late = res.freedSpot && !keepCourt ? await recordLateDrop(ctx.db, session, me.id, ctx.nowMs, settingsOf(group), group.timezone, lateFees) : false;
  if (res.changed) await audit(ctx.db, group.id, session.id, 'player_withdraw', { player: me.name, result: 'withdrawn', late, organizer: true, ...(keepCourt ? { keepCourt: true } : {}), ...(res.lateFee ? { owes: true } : {}) }, ctx.nowIso, me.name);
  if (res.lateFee) await auditLateFeeOwed(ctx.db, group.id, session.id, me.id, 'late_drop', ctx.nowIso, me.name, specialFlatOf(session, settingsOf(group)));
  return { result: res.changed ? 'withdrawn' : 'not_in_session', ...(res.lateFee ? { lateFee: { cents: flatOf(session, settingsOf(group)) } } : {}) };
}

/** PUT /api/admin/time-shift { on }: Settings > "Moved-game notice for everyone". Changes no money and no seat. */
export async function setTimeShift(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTimeShiftForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'time_shift_on' : 'time_shift_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/pay-always { on }: Settings > "Ask for payment on every game". Display only: changes no money and no seat. */
export async function setPayAlways(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPayAlwaysForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'pay_always_on' : 'pay_always_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/pay-note { on }: Settings > Feature switches > "No Venmo? note". Display only: changes no money and no seat. */
export async function setPayNote(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPayNoteForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'pay_note_on' : 'pay_note_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/player-fix1 { on }: Settings > Feature switches > "Player screen fixes". Display only: changes no money and no seat. */
export async function setPlayerFix1(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPlayerFix1ForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'player_fix1_on' : 'player_fix1_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * PUT /api/admin/texts-r2 { on }: Settings > Feature switches > "Texts and alerts, round 2". New wording for the prefilled texts and
 * the Telegram alerts, new alert timing, and the cancel sheet answering No by default. Changes no money, amount or game rule.
 */
export async function setTextsR2(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTextsR2ForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'texts_r2_on' : 'texts_r2_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * PUT /api/admin/late-fee-split { on }: Settings > Feature switches > "Late-cancel fee split". CHANGES MONEY for new fee-kept
 * cancels only (shared/lateFees.ts); games already canceled keep the price they were canceled with.
 */
export async function setLateFeeSplit(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setLateFeeSplitForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'late_fee_split_on' : 'late_fee_split_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/money-rework { on }: Settings > Feature switches > "Money page rework". Admin screens only: changes no money, seat or credit. */
export async function setMoneyRework(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setMoneyReworkForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'money_rework_on' : 'money_rework_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/instant-taps { on }: Settings > Feature switches > "Instant taps". Tap feedback only: changes no money, seat or credit. */
export async function setInstantTaps(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setInstantTapsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'instant_taps_on' : 'instant_taps_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * How many games each month holds on the Money page (the month dropdown), for EVERY month back to the first game the site had, not just the
 * last 90 days the dashboard carries. A game counts when Money lists it: canceled, or a court booked, or somebody in; games before the first
 * session date and games hidden from the lists are left out.
 */
/** gameMonthCounts' one read, word for word (Zip 68: the dashboard sends it in its shared trip). */
const gameMonthCountsRead = (groupId: string): ReadSpec => ({
  sql: `SELECT s.id, s.starts_at, s.status, s.booking_status, s.shown_early,
              (SELECT COUNT(*) FROM session_players sp WHERE sp.session_id = s.id AND sp.status = 'confirmed') AS n
       FROM sessions s WHERE s.group_id = ?`,
  values: [groupId],
});

async function gameMonthCounts(ctx: Ctx, group: GroupRow, hidden: Set<string>): Promise<Record<string, number>> {
  const q = gameMonthCountsRead(group.id);
  const { results } = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<{ id: string; starts_at: string; status: string; booking_status: string; shown_early: number; n: number }>();
  const from = visibleFrom(group);
  const out: Record<string, number> = {};
  for (const r of results) {
    if (hidden.has(r.id) || !(r.starts_at >= from || Number(r.shown_early) === 1)) continue;
    if (!(r.status === 'canceled' || r.booking_status === 'booked' || Number(r.n) > 0)) continue;
    const p = localParts(Date.parse(r.starts_at), group.timezone);
    const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/**
 * GET /api/admin/month-games?month=2026-03 (Money page rework): the games of ONE month, drawn exactly like the dashboard's games, for months older
 * than the dashboard's 90-day window, so every month in the month list can be opened. Read only. Games hidden from the lists (with no money) are marked.
 */
export async function monthGames(ctx: Ctx): Promise<{ month: string; sessions: AdminDashboard['sessions'] }> {
  const group = await requireAdmin(ctx);
  if (!(await moneyReworkFor(ctx, group.id))) throw new HttpError(409, 'not_available', 'This is not switched on.');
  const m = /^(\d{4})-(\d{2})$/.exec(ctx.url.searchParams.get('month') ?? '');
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new HttpError(400, 'invalid_month', 'Pick a month.');
  const year = Number(m[1]);
  const month = Number(m[2]);
  const tz = group.timezone;
  const from = new Date(zonedTimeToUtc(year, month, 1, 0, 0, tz)).toISOString();
  const to = new Date(zonedTimeToUtc(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1, 0, 0, tz)).toISOString();
  const settings = settingsOf(group);
  const shownFrom = visibleFrom(group);
  // Zip 80 (the 🎾75 audit's speed note): the reads below do not depend on each other: with "Fewer database trips" on they go in ONE trip
  // (then each game's roster in one more, below). Off: each on its own, as before.
  const fast = fewerDb(ctx);
  const byName = !group.organizer_player_id && (group.organizer_name ?? '').trim() !== '';
  if (fast?.isFast())
    await fast.prefetch([
      { kind: 'all', ...monthSessionsRead(group.id, from, to) },
      { kind: 'all', ...playersRead(group.id) },
      ...(group.organizer_player_id ? [{ kind: 'first' as const, ...organizerIdRead(group) }] : byName ? [{ kind: 'all' as const, ...playersRead(group.id) }] : []),
      { kind: 'all', ...ledgerRead(group.id) },
      { kind: 'all', ...cancelChargesRead(group.id) },
      { kind: 'all', ...adminHiddenGamesRead(group.id) },
      { kind: 'all', ...hiddenGameIdsRead(group.id) },
    ]);
  const ms = monthSessionsRead(group.id, from, to);
  const { results } = await ctx.db
    .prepare(ms.sql)
    .bind(...ms.values)
    .all<SessionRow>();
  const rows = results.filter((s) => s.starts_at >= shownFrom || Number(s.shown_early) === 1);
  const players = await getPlayers(ctx.db, group.id);
  const organizerId = await organizerIdOf(ctx.db, group);
  const soloId = (await courtReserveOn(ctx, group.id)) ? organizerId : null; // Zip 121b only-me rule
  const timeShift = await timeShiftFor(ctx, group.id);
  const ledger = await loadLedger(ctx.db, group.id);
  const charges = await loadCancelCharges(ctx.db, group.id);
  const creditSessionIds = new Set(ledger.map((e) => e.sessionId).filter((x): x is string => !!x));
  const marked = await adminHiddenGameIds(ctx.db, group.id);
  const hiddenIds = await hiddenGameIds(ctx.db, group.id);
  const potFor = (sessionId: string) => (r: RosterRow) => seatCredit(ledger, sessionId, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });
  const sessions: AdminDashboard['sessions'] = [];
  // SPEED_FEWER_QUERIES: every game's roster and finalized check in one trip (nothing when it is off).
  await fewerDb(ctx)?.prefetch(rows.flatMap((s) => [{ kind: 'all' as const, ...rosterRead(s.id) }, ...(s.finalized_at ? [{ kind: 'all' as const, ...reopenBlockersRead(s.id) }] : [])]));
  for (const s of rows) {
    const roster = await loadRoster(ctx.db, s.id);
    const blockers = s.finalized_at ? await reopenBlockers(ctx, s.id) : { spent: [], requested: [] };
    const hidden = marked.has(s.id) && !sessionHasMoney(s, roster, creditSessionIds, charges, soloId);
    sessions.push({
      ...adminSessionView(s, roster, players, ctx.nowMs, settings, tz, organizerId, potFor(s.id), s.status === 'canceled' ? (charges.get(s.id) ?? null) : null, blockers, timeShift, soloId),
      hiddenFromPlayers: hiddenIds.has(s.id),
      ...(hidden ? { hiddenFromList: true } : {}),
    });
  }
  return { month: `${year}-${String(month).padStart(2, '0')}`, sessions };
}

/**
 * The games the organizer hid from their own lists, for Settings > Advanced > Hidden games. Read from the games themselves (not the
 * 90-day dashboard window), so an old hidden game can always be restored. A short label says what the game was.
 */
/** hiddenGamesView's games read, word for word (Zip 68: the dashboard sends it in its shared trip, and each hidden game's roster in a later one). */
const allGamesNewestFirstRead = (groupId: string): ReadSpec => ({ sql: 'SELECT * FROM sessions WHERE group_id = ? ORDER BY starts_at DESC', values: [groupId] });

async function hiddenGamesView(ctx: Ctx, groupId: string, hidden: Set<string>, creditSessionIds: Set<string>, charges: Map<string, number>, soloId: string | null): Promise<NonNullable<AdminDashboard['hiddenGames']>> {
  if (hidden.size === 0) return [];
  const q = allGamesNewestFirstRead(groupId);
  const { results } = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<SessionRow>();
  const out: NonNullable<AdminDashboard['hiddenGames']> = [];
  for (const r of results) {
    if (!hidden.has(r.id)) continue;
    // A marked game that has money in it is not hidden (money is never hidden): it is back in the lists, so it is not listed here.
    if (sessionHasMoney(r, await loadRoster(ctx.db, r.id), creditSessionIds, charges, soloId)) continue;
    out.push({ id: r.id, startsAt: r.starts_at, label: r.status === 'canceled' ? (r.cancel_reason ? `Canceled - ${r.cancel_reason}` : 'Canceled') : (r.note ?? 'Game') });
  }
  return out;
}

/**
 * POST /api/admin/sessions/:id/hide-from-list { hidden }: take a game with NO money in it (a test game, a canceled game nobody paid for) off the
 * organizer's Home and Money lists, or put it back (Settings > Advanced > Hidden games > Restore). It only hides: seats, payments, credit and the Activity log are untouched and every
 * player screen is unchanged. One task_log row per hidden game (server/moneyRework.ts), no schema change. Needs MONEY_REWORK on.
 */
export async function hideFromList(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  if (!(await moneyReworkFor(ctx, group.id))) throw new HttpError(409, 'not_available', 'This is not switched on.');
  const hidden = v.bool(body.hidden, 'hidden');
  // Money is never hidden: a game with a payment, credit from it, somebody owing, a court to pay for, a late fee or a venue charge stays in Money.
  if (hidden) {
    const creditIds = new Set((await loadLedger(ctx.db, group.id)).map((e) => e.sessionId).filter((x): x is string => !!x));
    if (sessionHasMoney(session, await loadRoster(ctx.db, session.id), creditIds, await loadCancelCharges(ctx.db, group.id), await soloIdFor(ctx, group))) throw new HttpError(409, 'has_money', HAS_MONEY_MESSAGE);
  }
  // Zip 161: a CANCELED game hidden from the list leaves every player screen too (one rule, server/zip161.ts); Restore puts it back on the
  // list only, where its menu has "Show on player screen again".
  if (hidden && session.status === 'canceled') return { ok: true, changed: await hideCanceledEverywhere(ctx, group.id, session.id), hidden };
  const was = (await adminHiddenGameIds(ctx.db, group.id)).has(session.id);
  if (was === hidden) return { ok: true, changed: false, hidden };
  await setAdminHiddenGame(ctx.db, group.id, session.id, hidden, ctx.nowIso);
  await audit(ctx.db, group.id, session.id, hidden ? 'session_hidden_from_list' : 'session_shown_in_list', {}, ctx.nowIso);
  return { ok: true, changed: true, hidden };
}

/**
 * POST /api/admin/sessions/:id/charge { charged, cents? }: change, after the fact, whether the venue charged for a CANCELED game. Yes counts
 * the amount (the one you give, else what was charged before, else the court cost) as that game's court cost in Totals; No counts nothing.
 * Only Totals change: nobody's seat, payment or credit moves (anyone who owes still owes until you Clear it). Kept as one Activity entry
 * ('charge_edited') that Money's "venue charged" reads like the cancel's own entry (the latest one wins). Needs MONEY_REWORK on.
 */
export async function setSessionCharge(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  if (!(await moneyReworkFor(ctx, group.id))) throw new HttpError(409, 'not_available', 'This is not switched on.');
  if (session.status !== 'canceled') throw new HttpError(409, 'not_canceled', 'Only a canceled game has a venue charge to edit.');
  const charged = v.bool(body.charged, 'charged');
  const asked = v.cents(body.cents, 'cents');
  const before = (await loadCancelCharges(ctx.db, group.id)).get(session.id) ?? 0;
  const next = charged ? (asked && asked > 0 ? asked : before > 0 ? before : courtCostOf(session, settingsOf(group))) : 0;
  if (next === before) return { ok: true, changed: false, chargedCents: before };
  await audit(ctx.db, group.id, session.id, 'charge_edited', { startsAt: session.starts_at, chargedCents: next, wasCents: before }, ctx.nowIso);
  return { ok: true, changed: true, chargedCents: next };
}

/** PUT /api/admin/pay-sheet { on }: Settings > Feature switches > "Pay sheet". Display only: changes no money and no seat. */
export async function setPaySheet(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPaySheetForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'pay_sheet_on' : 'pay_sheet_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/admin-v2 { on }: Settings > Feature switches > "New admin layout". Display only: changes no money and no seat. */
export async function setAdminV2(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAdminV2ForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'admin_v2_on' : 'admin_v2_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/admin-r2 { on }: Settings > Feature switches > "Admin screens, round 2". Display only: changes no money and no seat. */
export async function setAdminR2(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAdminR2ForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'admin_r2_on' : 'admin_r2_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/admin-r3 { on }: Settings > Feature switches > "Admin screens, round 3". Display only: changes no money and no seat. */
export async function setAdminR3(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAdminR3ForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'admin_r3_on' : 'admin_r3_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * PUT /api/admin/late-fees { on }: Settings > Feature switches > "Late drops owe $14". CHANGES MONEY: while on, a late drop
 * that leaves a game short, a no-show with fewer than 4 played, and a late cancel the venue did not waive leave the
 * person owing their $14. Off: new drops, Finalize and cancels work exactly as before (debts already made stay
 * until cleared or paid). One task_log row, no schema change.
 */
export async function setLateFees(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setLateFeesForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'late_fees_on' : 'late_fees_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * POST /api/admin/players/:id/admin-hide { hidden }: "Hide player" (and Unhide) in the round 2 admin screens.
 * Soft: only the organizer's own Players list and pickers stop showing the name. Every seat, payment, credit and
 * history row stays exactly as it is, and the player still works on their own screen. One task_log row, no schema change.
 * Never the organizer's own player (they would lose their own I'm in). Unhide always works, even if the switch went off.
 */
export async function hidePlayerFromAdmin(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'player');
  const hidden = v.bool(body.hidden, 'hidden');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(id, group.id).first<{ display_name: string }>();
  if (!p) throw new HttpError(404, 'player_not_found', 'Player not found.');
  if (hidden) {
    if (!adminR2Allowed(ctx.env.ADMIN_R2)) throw new HttpError(400, 'not_available', 'Hide player is not available right now.');
    if (id === (await organizerIdOf(ctx.db, group))) throw new HttpError(400, 'cannot_hide_self', "You can’t hide yourself.");
  }
  await setAdminHiddenPlayer(ctx.db, group.id, id, hidden, ctx.nowIso);
  await audit(ctx.db, group.id, null, hidden ? 'player_admin_hidden' : 'player_admin_unhidden', { name: p.display_name }, ctx.nowIso);
  return { ok: true, hidden };
}

/**
 * PUT /api/admin/sessions/:id/note { note }: the game's short label ("Veteran's Day", "Court 3"), changed after the game exists.
 * Only the label changes: no seat, payment, credit or time. Empty clears it. At most 80 characters (same as when adding a game).
 */
export async function setSessionNote(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const note = v.optionalText(body.note, 'note', 80);
  if ((session.note ?? null) === note) return { ok: true, changed: false, note };
  await ctx.db.prepare('UPDATE sessions SET note = ?, updated_at = ? WHERE id = ?').bind(note, ctx.nowIso, session.id).run();
  await audit(ctx.db, group.id, session.id, 'session_note_changed', { from: session.note ?? null, to: note }, ctx.nowIso);
  return { ok: true, changed: true, note };
}

/**
 * PUT /api/admin/sessions/:id/court-number { court }: Zip 14, which of the venue's courts (1 to 16) the game is on; null clears it.
 * Organizer only (adminSession: the organizer's sign-in; the read-only PIN is refused before this runs, app.ts), and only while
 * "Game day card" is on for this phone (off: the Court row does not exist, so neither does this). Players have no way to set it.
 * Touches only sessions.court (and updated_at, so every screen notices on its next 5-second check); the note is never read or changed.
 */
export async function setCourtNumber(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  if (!(await gameDayCardFor(ctx, group.id))) throw new HttpError(404, 'not_found', 'Not found.');
  const court = courtBody(body.court);
  const was = courtOrNull(session.court);
  if (was === court) return { ok: true, changed: false, court };
  await ctx.db.prepare('UPDATE sessions SET court = ?, updated_at = ? WHERE id = ?').bind(court, ctx.nowIso, session.id).run();
  await audit(ctx.db, group.id, session.id, 'session_court_changed', { from: was, to: court }, ctx.nowIso);
  return { ok: true, changed: true, court };
}

/**
 * PUT /api/admin/sessions/:id/courts { courts, court?, court2? }: Zip 172, how many courts the game has (1 or 2) and, with the Game day card
 * on, which ones. Organizer only. One History line ("Alex set Tue, Dec 22 to 2 courts (15+16)"). The number of courts changes the price
 * (2 courts seat 8) and the court cost (twice), so it is refused on a canceled or finalized game; the court numbers alone are display only and
 * can change any time, as on the 1-court Court row. Going back to 1 court clears the second court number (the first one stays).
 */
export async function setSessionCourts(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  if (body.courts !== 1 && body.courts !== 2) throw new HttpError(400, 'invalid_courts', 'Pick 1 or 2 courts.');
  const courts: 1 | 2 = body.courts;
  const wasCourts = session.courts === 2 ? 2 : 1;
  // Review fix: the screen says what it saw (fromCourts). A card left open on another phone never flips the count back.
  if (body.fromCourts !== undefined && body.fromCourts !== wasCourts) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  const numbersSent = body.court !== undefined || body.court2 !== undefined;
  // The numbers ride the Game day card switch, like the Court row (off: the numbers are never read or changed here).
  const numbersOn = numbersSent && (await gameDayCardFor(ctx, group.id));
  const wasCourt = courtOrNull(session.court);
  const wasCourt2 = courtOrNull(session.court2);
  let court = numbersOn ? courtBody(body.court) : wasCourt;
  let court2 = courts === 2 ? (numbersOn ? courtBody(body.court2) : wasCourt2) : null;
  if (court2 !== null && court === null) [court, court2] = [court2, null];
  if (court !== null && court2 !== null && court === court2) throw new HttpError(400, 'invalid_court', 'Pick two different courts.');
  if (court !== null && court2 !== null && court2 < court) [court, court2] = [court2, court];
  if (courts !== wasCourts) {
    if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
    if (session.finalized_at) throw new HttpError(409, 'finalized', 'This game is finalized. Reopen it on the Money tab first.');
  }
  if (courts === wasCourts && court === wasCourt && court2 === wasCourt2) return { ok: true, changed: false, courts, court, court2 };
  // Only while the game is still as it was read (a Finalize or a cancel landing in between keeps its courts).
  const upd = await ctx.db
    .prepare(
      `UPDATE sessions SET courts = ?1, court = ?2, court2 = ?3, updated_at = ?4
       WHERE id = ?5 AND (?1 = COALESCE(courts, 1) OR (finalized_at IS NULL AND status <> 'canceled'))`,
    )
    .bind(courts, court, court2, ctx.nowIso, session.id)
    .run();
  if (upd.meta.changes !== 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  // Review fix: a game finalized once and reopened keeps its price lock, and the lock carries the court count. A new count rewrites the
  // lock's count too, so the next Finalize prices and costs it with the courts it has now (the rest of the lock stays as it was).
  const lock = courts !== wasCourts ? lockedPrice(session) : null;
  if (lock) {
    const { courts: _old, ...rest } = lock;
    await ctx.db
      .prepare(`UPDATE task_log SET detail = ?1 WHERE session_id = ?2 AND task = '${PRICE_LOCK_TASK}' AND kind = 'mark' AND (SELECT COALESCE(courts, 1) FROM sessions WHERE id = ?2) = ?3`)
      .bind(priceLockDetail(courts === 2 ? { ...rest, courts: 2 } : rest), session.id, courts)
      .run();
  }
  await audit(ctx.db, group.id, session.id, 'session_courts_changed', { fromCourts: wasCourts, courts, court, court2 }, ctx.nowIso);
  return { ok: true, changed: true, courts, court, court2 };
}

/** A court from a request: a whole number 1 to 16, or null / missing for "not set". Anything else is turned down. */
function courtBody(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const court = courtOrNull(value);
  if (court === null) throw new HttpError(400, 'invalid_court', 'Pick a court from 1 to 16.');
  return court;
}

/** PUT /api/admin/courtreserve-switch { on }: Settings > Feature switches > "CourtReserve sync" (Zip 121). */
export async function setCourtReserveSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setCourtReserveForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'courtreserve_sync_on' : 'courtreserve_sync_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/alerts-cleanup-switch { on }: Settings > Feature switches > "Alerts cleanup" (Zip 123). */
export async function setAlertsCleanupSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAlertsCleanupForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'alerts_cleanup_on' : 'alerts_cleanup_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** POST /api/admin/courtreserve/card { action, ... } (server/courtReserve.ts): Keep, Remind me and Got it on the court cards. */
export function courtReserveCardTap(ctx: Ctx, body: Record<string, unknown>) {
  return courtReserveCard(ctx, body, requireAdmin);
}

/** PUT /api/admin/second-chance-switch { on }: Settings > Feature switches > "Second Chance" (Zip 15). */
export async function setSecondChanceSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setSecondChanceForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'second_chance_on' : 'second_chance_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** POST /api/admin/sessions/:id/second-chance { action, minutes? } (server/secondChance.ts): the card's taps, through decide and reschedule. */
export function secondChanceTap(ctx: Ctx, body: Record<string, unknown>) {
  return secondChanceAction(ctx, body, { decide, reschedule });
}

/** PUT /api/admin/game-day-card-switch { on }: Settings > Feature switches > "Game day card" (Zip 14). Display only; moves nothing. */
export async function setGameDayCardSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setGameDayCardForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'game_day_card_on' : 'game_day_card_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/error-alerts-switch { on }: Settings > Feature switches > "Error alerts" (Zip 21). Telegram to Alex only; no screen changes. */
export async function setErrorAlertsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await switchErrorAlerts(ctx, group.id, on);
  await audit(ctx.db, group.id, null, on ? 'error_alerts_on' : 'error_alerts_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/unpaid-nudge-switch { on }: Settings > Feature switches > "Unpaid nudge" (Zip 17). Players only; admin screens do not change. */
export async function setUnpaidNudgeSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setUnpaidNudgeForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'unpaid_nudge_on' : 'unpaid_nudge_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/booking-hours-switch { on }: Settings > Feature switches > "Booking hours" (Zip 24). Only refuses a game outside the venue hours; moves no money. */
export async function setBookingHoursSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  // Zip 27 (A-01): every finalized game keeps the rules it shows right now (written down first, so a failure changes nothing).
  await lockFinalizedGames(ctx.db, group.id, await everyoneSettings(ctx, group), ctx.nowIso);
  await setBookingHoursForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'booking_hours_on' : 'booking_hours_off', {}, ctx.nowIso);
  // The 2.5 and 3 hour length rows turn on and off with this row (shared/gameLength.ts): the flat price of every OPEN game of those lengths just
  // changed ($14 <-> $18 and $21), so reprice their seats now, the way the Short games switch does (credit on a seat follows the new price; cash
  // is never taken back, it is settled at Finalize). A game of any other length is not touched. With none open, nothing happens.
  const everyone = bookingHoursAllowed(ctx.env.BOOKING_HOURS) && on;
  const after: ReturnType<typeof settingsOf> = everyone ? { ...settingsOf({ ...group, long_games: false }), longGames: true } : settingsOf({ ...group, long_games: false });
  const { results: open } = await ctx.db
    .prepare(`SELECT *, ${priceLockCol('sessions')} FROM sessions WHERE group_id = ? AND status <> 'canceled' AND finalized_at IS NULL AND ends_at > ?`)
    .bind(group.id, new Date(ctx.nowMs - 30 * 86_400_000).toISOString())
    .all<SessionRow>();
  for (const s of open) {
    if ((LONG_MINUTES as readonly number[]).includes(gameMinutes(s.starts_at, s.ends_at))) await ctx.db.batch(repriceStatements(ctx.db, s.id, flatOf(s, after), ctx.nowIso, await hasGuestColumns(ctx.db)));
  }
  return { ok: true, on };
}

/** PUT /api/admin/totals-refresh-switch { on }: Settings > Feature switches > "Totals refresh" (Zip 23). Display only; moves no money. */
export async function setTotalsRefreshSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTotalsRefreshForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'totals_refresh_on' : 'totals_refresh_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/venue-alert-switch { on }: Settings > Feature switches > "Venue charge alert" (Zip 43). Display only; moves no money. */
export async function setVenueAlertSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  const changed = await setVenueAlertForAll(ctx.db, group.id, on, ctx.nowIso);
  // Already on and asked to be on again (a second phone, a retry): nothing was written, so nothing is logged.
  if (changed) await audit(ctx.db, group.id, null, on ? 'venue_alert_on' : 'venue_alert_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** POST /api/admin/venue-alert/paid { keys, cents }: "Mark paid" on a Venue charge alert card (Zip 43). One History line; moves no money. */
export async function venueChargePaid(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  return markVenuePaid(ctx, group, body);
}

/** PUT /api/admin/christmas-skin-switch { mode: 'off' | 'me' | 'all' }: Settings > Feature switches > "Christmas skin" (Zip 38), a 3-way switch. Look only: the player screens' Christmas theme. */
export async function setChristmasSkinSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const mode = parseMode(typeof body.mode === 'string' ? body.mode : null);
  if (!mode) throw new HttpError(400, 'bad_mode', 'Choose Off, Just me or Everyone.');
  await setChristmasSkinMode(ctx.db, group.id, mode, ctx.nowIso);
  // A preview only (the row is harmless on live, where nothing reads it): remember that Off was chosen on purpose.
  if ((ctx.env.CHRISTMAS_SKIN_PREVIEW ?? '').trim().toLowerCase() === 'on') await markPreviewOff(ctx.db, group.id, mode === 'off', ctx.nowIso);
  await audit(ctx.db, group.id, null, mode === 'all' ? 'christmas_skin_everyone' : mode === 'me' ? 'christmas_skin_me' : 'christmas_skin_off', {}, ctx.nowIso);
  return { ok: true, mode };
}

/** PUT /api/admin/home-screen-tip-switch { on }: Settings > Feature switches > "Home Screen tip" (Zip 37). Look only: a card on the player's Home. */
export async function setHomeScreenTipSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setHomeScreenTipForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'home_screen_tip_on' : 'home_screen_tip_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/game-day-text-switch { on }: Settings > Feature switches > "Game day text" (Zip 37). Sends the organizer one Telegram an hour before a booked game; texts nobody. */
export async function setGameDayTextSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setGameDayTextForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'game_day_text_on' : 'game_day_text_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/players-sheet-redo-switch { on }: Settings > Feature switches > "Players sheet redo" (Zip 32). Display only; moves no money. */
export async function setPlayersSheetRedoSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPlayersSheetRedoForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'players_sheet_redo_on' : 'players_sheet_redo_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/tap-guard-switch { on }: Zip 35 "Tap guard fix" for every phone (player and organizer). Which fast tap the page ignores; no data changes. */
export async function setTapGuardFixSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTapGuardFixForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'tap_guard_fix_on' : 'tap_guard_fix_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/money-note-switch { on }: Zip 51b "Money change note" for every player phone. A note only; nothing about money changes. */
export async function setMoneyNoteSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  if (await setMoneyNoteForAll(ctx.db, group.id, on, ctx.nowIso)) await audit(ctx.db, group.id, null, on ? 'money_note_on' : 'money_note_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/tournaments-switch { on }: Zip 55 "Tournaments" for every phone. Each tournament still has its own Who can see it (Only me first). */
export async function setTournamentsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTournamentsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'tournaments_on' : 'tournaments_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/checkin-pay-switch { on }: Zip 34 "Check-in pay line" for every organizer phone and the texted Telegram link. Words only; no data changes. */
export async function setCheckInPaySwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setCheckInPayForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'checkin_pay_line_on' : 'checkin_pay_line_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/acting-others-switch { on }: Zip 30 "Acting for others" for every organizer phone. Look only; no data changes. */
export async function setActingOthersSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setActingOthersForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'acting_others_on' : 'acting_others_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/spent-totals-switch { on }: Settings > Feature switches > "Spent matches Totals" (Zip 27, A-05). Display only; moves no money. */
export async function setSpentTotalsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setSpentTotalsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'spent_totals_on' : 'spent_totals_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * PUT /api/admin/cheaper-fix-switch { on }: Settings > Feature switches > "Made cheaper after paying" (Zip 39, shared/cheaperFix.ts). Moves money,
 * but only from the next late fee or price change on: turning it on or off changes nothing that already happened.
 */
export async function setCheaperFixSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setCheaperFixForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'cheaper_fix_on' : 'cheaper_fix_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/after-game-card-switch { on }: Settings > Feature switches > "After-game cards" (Zip 16). Display only; moves no money. */
export async function setAfterGameCardSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAfterGameCardForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'after_game_card_on' : 'after_game_card_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * POST /api/admin/sessions/:id/hide { hidden }: take a CANCELED game off every player screen, or put it back.
 * Only hides: nothing about the game, its players, money or credit changes (see server/hideGame.ts). Only canceled games can be hidden.
 */
export async function hideFromPlayers(ctx: Ctx, body: Record<string, unknown>) {
  const { group, session } = await adminSession(ctx);
  const hidden = v.bool(body.hidden, 'hidden');
  if (hidden && session.status !== 'canceled') throw new HttpError(409, 'not_canceled', 'Only a canceled game can be removed from the player screen.');
  const was = (await hiddenGameIds(ctx.db, group.id)).has(session.id);
  if (was === hidden) return { ok: true, changed: false, hidden };
  await setHiddenFromPlayers(ctx.db, group.id, session.id, hidden, ctx.nowIso);
  await audit(ctx.db, group.id, session.id, hidden ? 'session_hidden_from_players' : 'session_shown_to_players', {}, ctx.nowIso);
  return { ok: true, changed: true, hidden };
}

/** PUT /api/admin/adjust-credit-switch { on }: Settings > Feature switches > "Adjust credit". Shows or hides the row on the Players sheet; moves no credit. */
export async function setAdjustCreditSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAdjustCreditForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'adjust_credit_on' : 'adjust_credit_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/venmo-request-switch { on }: Settings > Feature switches > "Venmo request". Shows or hides links; sends and charges nothing. */
export async function setVenmoRequestSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setVenmoRequestForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'venmo_request_on' : 'venmo_request_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/motion-switch { which: 'player' | 'admin', on }: Settings > Feature switches > the two animation rows. Visual only. */
export async function setMotionSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const which = v.oneOf(body.which, 'which', ['player', 'admin'] as const);
  const on = v.bool(body.on, 'on');
  await setMotionForAll(ctx, group.id, which, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, `${which === 'player' ? 'motion' : 'motion_admin'}_${on ? 'on' : 'off'}`, {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * POST /api/admin/players/:id/credit-adjust { direction, cents, reason, seen }: add or remove credit on one player's pot by hand
 * ("Adjust credit", ADJUST_CREDIT). Uses the existing credit ledger, whole dollars, a required reason, never below $0.
 * `seen` is the pot the organizer's sheet showed: the entry only goes in while the pot is still exactly that, so a double tap or a
 * stale screen adds nothing.
 */
export async function adjustPlayerCredit(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (!(await adjustCreditFor(ctx, group.id))) throw new HttpError(404, 'not_found', 'Adjust credit is not switched on.');
  const playerId = v.id(ctx.params.id, 'player');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ? AND group_id = ?').bind(playerId, group.id).first<{ display_name: string }>();
  if (!p) throw new HttpError(404, 'player_not_found', 'Player not found.');
  if (playerId === (await organizerIdOf(ctx.db, group))) throw new HttpError(409, 'organizer_pays_court', 'You pay the court, so you have no credit to adjust.');
  const direction = v.oneOf(body.direction, 'direction', ['add', 'remove'] as const);
  const cents = typeof body.cents === 'number' && Number.isInteger(body.cents) ? body.cents : null;
  const seen = typeof body.seen === 'number' && Number.isInteger(body.seen) && body.seen >= 0 ? body.seen : null;
  if (seen === null) throw new HttpError(400, 'bad_request', 'Look at their credit again, then try once more.');
  const { potCents, reservedCents } = await usableFor(ctx, group, playerId);
  if (potCents !== seen) throw new HttpError(409, 'credit_changed', 'Their credit just changed. Look again.');
  const plan = planAdjust({ direction, cents, reason: cleanReason(body.reason), potCents, reservedCents, name: p.display_name });
  if (!plan.ok) throw new HttpError(400, 'bad_adjustment', plan.error);
  const note = cleanReason(body.reason);
  const made = await adjustCreditEntry(ctx.db, {
    groupId: group.id,
    playerId,
    kind: direction === 'add' ? 'kept' : 'used',
    cents: cents as number,
    seenCents: seen,
    reasonColumn: adjustReasonColumn(note),
    nowIso: ctx.nowIso,
  });
  if (!made.done) throw new HttpError(409, 'credit_changed', 'Their credit just changed. Look again.');
  await audit(ctx.db, group.id, null, 'credit_adjusted', { player: p.display_name, playerId, deltaCents: plan.deltaCents, balanceAfterCents: plan.afterCents, reason: note, ledgerId: made.id }, ctx.nowIso);
  return { ok: true, balanceCents: plan.afterCents, deltaCents: plan.deltaCents, text: `${p.display_name}: credit ${signedPrice(plan.deltaCents)}, ${formatPrice(plan.afterCents)} now` };
}

/** PUT /api/admin/last-call-switch { on }: Settings > Feature switches > "Last call texts". The words of two prefilled texts only. */
export async function setLastCallSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setLastCallForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'last_call_texts_on' : 'last_call_texts_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/short-games-switch { on }: Settings > Feature switches > "Short games". CHANGES MONEY for 1.5 hour games (shared/gameLength.ts). */
export async function setShortGamesSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  // Zip 27 (A-01): every finalized game keeps the rules it shows right now (written down first, so a failure changes nothing).
  await lockFinalizedGames(ctx.db, group.id, await everyoneSettings(ctx, group), ctx.nowIso);
  await setShortGamesForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'short_games_on' : 'short_games_off', {}, ctx.nowIso);
  // The flat price of every open 1.5 hour game just changed for everyone ($14 <-> $11): reprice their seats now, the way a move does
  // (credit on a seat follows the new price; cash is never taken back, it is settled at Finalize). Nothing else is touched.
  const everyone = zip9Allowed(ctx.env.SHORT_GAMES) && on;
  const after: ReturnType<typeof settingsOf> = everyone ? { ...settingsOf({ ...group, short_games: false }), shortGames: true } : settingsOf({ ...group, short_games: false });
  const { results: open } = await ctx.db
    .prepare(`SELECT *, ${priceLockCol('sessions')} FROM sessions WHERE group_id = ? AND status <> 'canceled' AND finalized_at IS NULL AND ends_at > ?`)
    .bind(group.id, new Date(ctx.nowMs - 30 * 86_400_000).toISOString())
    .all<SessionRow>();
  for (const s of open) if (isShortGame(s.starts_at, s.ends_at)) await ctx.db.batch(repriceStatements(ctx.db, s.id, flatOf(s, after), ctx.nowIso, await hasGuestColumns(ctx.db)));
  return { ok: true, on };
}

/**
 * Zip 27 (A-01): the price rules for EVERYONE right now: Settings > Money, the "Short games" row and the "Booking hours" row with their kill
 * switches. Never this phone's private test link (?shortgames=on), so a lock is what every screen shows, not what one test phone shows.
 */
async function everyoneSettings(ctx: Ctx, group: GroupRow): Promise<ReturnType<typeof settingsOf>> {
  return everyoneSettingsOf(group, { shortGames: await shortGamesForAll(ctx.db, group.id), bookingHours: await bookingHoursForAll(ctx.db, group.id) }, ctx.env);
}

/** PUT /api/admin/speed-fewer-queries-switch { on }: Settings > Feature switches > "Fewer database trips" (Zip 12). How the server reads, never what it answers. */
export async function setSpeedFewerQueriesSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setFewerQueriesForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'speed_fewer_queries_on' : 'speed_fewer_queries_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/speed-direct-load-switch { on }: "Load games at once" (Zip 12). The plain address asks for the games with its set-up check. */
export async function setSpeedDirectLoadSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setDirectLoadForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'speed_direct_load_on' : 'speed_direct_load_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/**
 * PUT /api/admin/speed-last-screen-admin-switch { on }: "Instant admin" (Zip 12 step C). The organizer phone keeps a copy of its dashboard
 * (money in it, shown dimmed) and draws it at once with every action held. Alex: never switch it on for the first time on a game day.
 */
export async function setSpeedLastScreenAdminSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setLastScreenAdminForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'speed_last_screen_admin_on' : 'speed_last_screen_admin_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/speed-last-screen-switch { on }: "Show last screen at once" (Zip 12). Phones keep a copy of the player screen (no money). */
export async function setSpeedLastScreenSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setLastScreenForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'speed_last_screen_on' : 'speed_last_screen_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/players-redo-switch, /swap-button-switch, /admin-undo-switch { on }: the Zip 13 Settings rows. Nothing else moves. */
export function setZip13Switch(which: Zip13Switch) {
  const action = { playersRedo: 'players_redo', swapButton: 'swap_button', adminUndo: 'admin_undo' }[which];
  return async (ctx: Ctx, body: Record<string, unknown>) => {
    const group = await requireAdmin(ctx);
    const on = v.bool(body.on, 'on');
    await setZip13ForAll(ctx.db, group.id, which, on, ctx.nowIso);
    await audit(ctx.db, group.id, null, `${action}_${on ? 'on' : 'off'}`, {}, ctx.nowIso);
    return { ok: true, on };
  };
}

/** PUT /api/admin/seat-dots-switch { on }: Settings > Feature switches > "Seat dots". Display only; moves nothing. */
export async function setSeatDotsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setSeatDotsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'seat_dots_on' : 'seat_dots_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/alert-cards-switch { on }: Settings > Feature switches > "Alert cards" (Zip 11). Display only; moves nothing. */
export async function setAlertCardsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setAlertCardsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'alert_cards_on' : 'alert_cards_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/card-time-switch { on }: Settings > Feature switches > "Card time and buttons". Player cards only, display only. */
export async function setCardTimeSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setCardTimeForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'card_time_buttons_on' : 'card_time_buttons_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/home-collapse-switch { on }: Settings > Feature switches > "Home collapse". Player Home layout only; moves nothing. */
export async function setHomeCollapseSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setHomeCollapseForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'home_collapse_on' : 'home_collapse_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/tonight-glow-switch { on }: Settings > Feature switches > "Tonight glow". Date tile tags and glow only; moves nothing. */
export async function setTonightGlowSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setTonightGlowForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'tonight_glow_on' : 'tonight_glow_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/color-cleanup-switch { on }: Settings > Feature switches > "Color cleanup". Colors and two Cancel sheet lines only; moves nothing. */
export async function setColorCleanupSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setColorCleanupForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'color_cleanup_on' : 'color_cleanup_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** PUT /api/admin/player-cards-switch { on }: Settings > Feature switches > "Simpler player cards". Player card layout only; moves nothing. */
export async function setPlayerCardsSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  await setPlayerCardsForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'player_cards_on' : 'player_cards_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** Zip 31: for each player with extra time owed (no I paid waiting), the game it rides on and how much: "sessionId:playerId" -> cents. */
function extRideOnSeats(
  sessions: SessionRow[],
  rosters: Map<string, RosterRow[]>,
  ledger: Parameters<typeof extRideOn>[0]['ledger'],
  reserved: Map<string, number>,
  settings: ReturnType<typeof settingsOf>,
  tz: string,
  nowMs: number,
  timeShift: boolean,
  lateFees: boolean,
): Map<string, number> {
  const owed = new Map<string, number>();
  for (const x of extRowsOf(sessions, rosters)) if (x.owedCents > 0) owed.set(x.playerId, (owed.get(x.playerId) ?? 0) + x.owedCents);
  const out = new Map<string, number>();
  for (const [playerId, cents] of owed) {
    const on = extRideOn({ playerId, sessions, rosters, ledger, reserved, settings, tz, nowMs, timeShift, lateFees, hiddenIds: new Set() });
    if (on) out.set(`${on}:${playerId}`, cents);
  }
  return out;
}

function withExtOnSeats(views: AdminDashboard['sessions'], on: Map<string, number>): AdminDashboard['sessions'] {
  if (on.size === 0) return views;
  return views.map((s) => (s.roster.some((r) => on.has(`${s.id}:${r.playerId}`)) ? { ...s, roster: s.roster.map((r) => (on.has(`${s.id}:${r.playerId}`) ? { ...r, extCents: on.get(`${s.id}:${r.playerId}`)! } : r)) } : s));
}
