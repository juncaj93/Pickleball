import { RETIRED_PLAYER } from '../shared/retired';
import { claimViaOf, takeBackOpen, takeBackUntil } from '../shared/payCheck';
import { saveDismissals } from './dismissals';
import { autoInNew } from './autoIn';
import { courtReserveOn } from './courtReserve';
import { awardSeen, playerAwardsFor, playerChampions, playerWins } from './tournamentEnd';
import { playerPartnerAction } from './partner';
import type { CreditEntryView, GroupView, PlayerSessionView } from '../shared/api';
import type { OwedTicketView } from '../shared/tournament';
import { DROP_CHANGED, DROP_CHANGED_MESSAGE, dropQuote, quoteOfBody } from '../shared/dropQuote';
import { claimShares, extendedTimeFor, extRowsOf, followSeat, hasViaShares, myExtShares, playerExtensionPaid, playerExtensionSeen, seatIdOf, undoClaimAt } from './extension';
import { sessionCalendar } from '../shared/calendar';
import { DEFAULT_VENUE_NAME, zelleNumberOf } from '../shared/settings';
import { MAX_PLAYERS_LIMIT } from '../shared/spots';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { PAY_FROM_HOUR } from '../shared/money';
import { clearCookie, type Ctx, PLAYER_COOKIE } from './context';
import { currentPlayerId, forgetPlayer, rememberPlayer, requireAdmin, requireGroupKey } from './auth';
import { HttpError } from './http';
import {
  audit,
  ensureSessions,
  plannedStartsRead,
  getPlayers,
  getSession,
  type GroupRow,
  loadRoster,
  organizerIdOf,
  orgFirstName,
  settingsOf,
} from './repo';
import { newId } from './crypto';
import { claimSlot, releaseSlot } from './rate';
import { auditLateFeeOwed, clearLateDrop, confirmAttendance, decline, existingRowRead, guestRowRead, joinSession, onSeatRead, recordLateDrop, withdraw } from './roster';
import { lateFeesFor } from './lateFees';
import { deadlineNotesFor } from './deadlineNote';
import { cheaperFixFor } from './cheaperFix';
import { markMoneyNoteSeen, moneyNoteForAll, moneyNoteOnAtRead, moneyNotesFor, type MoneyNote } from './moneyNote';

/**
 * "Good news: someone took your spot for Tue, Nov 3. You no longer owe $14." The cleared late fees of THIS player only
 * (their own History lines, matched by their id), from the last 60 days. The phone remembers which ones were dismissed.
 */
const feeNoticesRead = (groupId: string, nowMs: number): ReadSpec => ({
  sql: `SELECT a.id, a.details_json, s.starts_at, s.ends_at FROM admin_audit_log a JOIN sessions s ON s.id = a.session_id
       WHERE a.group_id = ? AND a.action = 'late_fee_cleared' AND a.created_at >= ? ORDER BY a.created_at, a.rowid`,
  values: [groupId, new Date(nowMs - 60 * DAY_MS).toISOString()],
});
const feeClearsRead = (groupId: string): ReadSpec => ({
  sql: "SELECT session_id, details_json, created_at FROM admin_audit_log WHERE group_id = ? AND action = 'late_fee_cleared' AND session_id IS NOT NULL",
  values: [groupId],
});

async function feeNoticesFor(ctx: Ctx, groupId: string, playerId: string, settings: GroupSettings): Promise<NonNullable<GroupView['feeNotices']>> {
  const r = feeNoticesRead(groupId, ctx.nowMs);
  const { results } = await ctx.db
    .prepare(r.sql)
    .bind(...r.values)
    .all<{ id: string; details_json: string; starts_at: string; ends_at: string }>();
  const out: NonNullable<GroupView['feeNotices']> = [];
  for (const r of results) {
    try {
      const d = JSON.parse(r.details_json) as { playerId?: string; why?: string; amountCents?: number; debtCents?: number; guest?: string };
      if (d.playerId !== playerId) continue;
      // A 1.5 hour game ("Short games" on) owed its own price: "You no longer owe $11". Every other game: nothing added (the $14 as before).
      // Zip 49 (F-3): a line that stored the debt's real amount ($28 for a pair, $11 split) says that amount; a sub who took only a guest's
      // spot names the guest ("someone took Sam's spot ... You no longer owe $14 for Sam").
      const gp = priceOf(r, settings);
      const debt = typeof d.debtCents === 'number' && d.debtCents > 0 ? d.debtCents : null;
      out.push({
        id: r.id,
        startsAt: r.starts_at,
        why: d.why === 'sub' ? 'sub' : 'cleared',
        creditCents: typeof d.amountCents === 'number' && d.amountCents > 0 ? d.amountCents : 0,
        ...(debt !== null ? { feeCents: debt } : gp.special ? { feeCents: gp.flatCents } : {}),
        ...(d.why === 'sub' && typeof d.guest === 'string' && d.guest ? { guest: d.guest } : {}),
      });
    } catch {
      /* an unreadable line shows nothing */
    }
  }
  return out;
}

/**
 * This player's late fees that were cleared, keyed "session|time": 'sub' when someone took their spot, 'cleared' when
 * the organizer cleared it (or the game was canceled). Read from their own History lines only.
 */
async function lateFeeClearsFor(ctx: Ctx, groupId: string, playerId: string): Promise<Map<string, 'sub' | 'cleared'>> {
  const r = feeClearsRead(groupId);
  const { results } = await ctx.db
    .prepare(r.sql)
    .bind(...r.values)
    .all<{ session_id: string; details_json: string; created_at: string }>();
  const out = new Map<string, 'sub' | 'cleared'>();
  for (const r of results) {
    try {
      const d = JSON.parse(r.details_json) as { playerId?: string; why?: string };
      if (d.playerId === playerId) out.set(`${r.session_id}|${r.created_at}`, d.why === 'sub' ? 'sub' : 'cleared');
    } catch {
      /* an unreadable line tags nothing */
    }
  }
  return out;
}
import { REVEAL_OVER_HOLD_MS } from '../shared/reveal';
import { canceledCreditCents, NO_SEAT_CREDIT, potBalance, type SeatCredit, seatCredit, usableCredit, visibleEntries } from '../shared/credit';
import { owedOf, seatOf } from './owed';
import { cashOutOffer, cashOutOfferRead, cashOutOfferRow, ledgerRead, loadLedger, loadPendingRequests, moneyPicture, moneyPictureFirstReads, pendingRequestsRead, tourFields, tourNamesOf, tourNamesRead } from './credit';
import { hiddenGameIdsRead } from './hideGame';
import { fewerDb } from './speed';
import { agreedValue, isWaitingOnTime } from '../shared/timeShift';
import { motionFor, motionSettingRead } from './motion';
import { payAlwaysFor } from './payAlways';
import { phoneTagOf } from './phoneTag';
import { flatOf, groupByIdRead, organizerIdRead, playerNameRead, playersRead, priceOf, type ReadSpec, rosterRead, type RosterRow, type SessionRow, sessionInGroupTrip, sessionStartsRead, specialFlatOf } from './repo';
import type { GroupSettings } from '../shared/settings';
import { payNoteFor } from './payNote';
import { GUEST_COLUMNS_READ, guestSpotFlags } from './guestSpot';
import { removeGuestCore } from './guestActions';
import { paySheetFor } from './paySheet';
import { cancelRefundRequest, requestRefund, undoCreditUse, useCashOutOn, useCreditOn } from './creditActions';
import { playerSessionView } from './views';
import { applyPayment } from './admin';
import * as v from './validate';
import { afterGuestRemoved, afterTap, watchTap, watchTapReads } from './alerts';
import { changeStamp, changeStampAndTour } from './stamp';
import { playerQuickFrom, playerTap, quickRows } from './quick';
import { hiddenFromPlayers } from './hideGame';
import { sessionHasMoney } from './moneyRework';

import { dbLimitMessage } from '../shared/zip10';
import { goToAdminFor } from './zip13';
import { gameDayTestFor } from './gameDay';
import { homeScreenTipFor } from './homeScreenTip';
import { christmasSkinFor, christmasSkinModeFor, setChristmasSkinMeOn } from './christmasSkin';
import { christmasSkinAllowed } from '../shared/christmasSkin';
import { previewCalmFor, previewSiteFor } from './secondChance';
import { OWED_TICKETS_SQL, owedFrom, playerTournamentBackOut, playerTournamentEdit, playerTournamentFor, playerTournamentSignup, tournamentsFlags } from './tournament';
import { playerOwedPaid, playerTicketLock, playerTicketPaid, playerTicketUnpaid, playerTicketWaitlist } from './tournamentTickets';
import { playerGameAction, playerSpin, playerTeamName } from './tournamentDay';
import { afterGameCardFor, afterGameCredits } from './afterGame';
import { namesInOrder } from '../shared/nameOrder';
import { courtOrNull } from '../shared/gameDay';
import { refuseOverLimit, seatStatusRead, unpaidNudgeFor } from './unpaidNudge';
import { UNPAID_LIMIT } from '../shared/unpaidNudge';

const SELF_ADDS_PER_HOUR = 3;
const DAY_MS = 86_400_000;

interface Viewer {
  group: GroupRow;
  playerId: string | null;
  /** Set when the organizer is acting as this player ("View as..."). */
  viewAsName: string | null;
}

/**
 * Who is looking. Normally the player link's key plus the name this phone
 * picked. With an X-View-As header, the signed-in organizer acts as that
 * player instead; without the organizer's sign-in the header is refused.
 */
export async function viewer(ctx: Ctx): Promise<Viewer> {
  const viewAs = ctx.req.headers.get('X-View-As');
  if (viewAs) {
    const group = await requireAdmin(ctx);
    const id = v.id(viewAs, 'viewAs');
    const p = await ctx.db
      .prepare('SELECT id, display_name FROM players WHERE id = ? AND group_id = ?')
      .bind(id, group.id)
      .first<{ id: string; display_name: string }>();
    if (!p) throw new HttpError(404, 'player_not_found', 'Player not found.');
    return { group, playerId: p.id, viewAsName: p.display_name };
  }
  const group = await requireGroupKey(ctx);
  return { group, playerId: await currentPlayerId(ctx, group), viewAsName: null };
}

/**
 * Zip 208: a tournament prize goes onto the winner's next unpaid game at End (server/creditNext.ts), but while the night's reveal is still playing
 * nothing on the winner's screen may tell it first (Zip 77: the credit itself waits below). So for that minute the game still reads as it did. Only a
 * phone whose player won credit in the last minute asks anything here. Display only.
 */
async function withoutRevealedPrize<P extends Pick<Awaited<ReturnType<typeof moneyPicture>>, 'ledger' | 'rosters'>>(ctx: Ctx, pic: P, playerId: string | null): Promise<P> {
  const prizes = pic.ledger.filter(
    (e) => e.playerId === playerId && e.kind === 'kept' && !e.endedAt && (e.tourWhy === 'champion' || e.tourWhy === 'second' || e.tourWhy === 'overachiever') && ctx.nowMs - Date.parse(e.createdAt) < REVEAL_OVER_HOLD_MS,
  );
  if (!prizes.length) return pic;
  const names = await tourNamesOf(ctx.db, prizes, { everyoneOnly: true, nowMs: ctx.nowMs });
  const at = new Set(prizes.filter((e) => names.get(e.tourId as string)?.revealing).map((e) => e.createdAt));
  const early = pic.ledger.filter((e) => e.playerId === playerId && e.reason === 'placed' && at.has(e.createdAt));
  if (!early.length) return pic;
  const rosters = new Map(pic.rosters);
  for (const e of early)
    rosters.set(
      e.sessionId as string,
      (rosters.get(e.sessionId as string) ?? []).map((r) =>
        r.player_id === playerId && r.payment_status === 'paid' && r.payment_updated_at === e.createdAt ? { ...r, payment_status: 'unpaid' as const, paid_at: null, payment_amount_cents: null } : r,
      ),
    );
  return { ...pic, rosters, ledger: pic.ledger.filter((e) => !early.includes(e)) };
}

/** GET /api/group/version: the tiny "did anything change?" answer the open page asks every few seconds. */
export async function groupVersion(ctx: Ctx): Promise<Response> {
  const { group, playerId } = await viewer(ctx);
  // Zip 77: `t`, the server's clock (the real one, never Pretend it's): the standings reveal runs on it on every phone. It is the request's own
  // time (the same answer for the same request, byte for byte); the stamp's reads after it put every phone the same few ms behind, so phones
  // stay in step with each other.
  return new Response(JSON.stringify({ v: await changeStamp(ctx, group, playerId), t: Date.parse(ctx.realNowIso) }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function groupView(ctx: Ctx): Promise<GroupView> {
  const { group, playerId: meId, viewAsName } = await viewer(ctx);
  // Taken before the data is read, so a change in between shows up as a newer stamp on the next check.
  // Zip 62: it also brings the tournament card it built for this phone (its reads rode in the stamp's own trip), so it is not built twice.
  // Zip 144: the weekly upkeep's read (next weeks' games, ensureSessions just below) rides in the stamp's trip, as on admin Home since Zip 68.
  // Only while the trip-saver is on (off: nothing new is asked, exactly as before). The upkeep then answers from it; nothing writes in between.
  const upkeep = fewerDb(ctx)?.isFast() ? plannedStartsRead(group, ctx.nowMs) : null;
  const { stamp: version, tour: stampTour, awards: stampAwards, owed: stampOwed, dismissed, quick: stampQuick } = await changeStampAndTour(ctx, group, meId, upkeep ? [upkeep] : []);
  // Zip 121 auto-in: only when the upkeep makes a game (nothing is asked otherwise).
  await ensureSessions(ctx.db, group, ctx.nowMs, autoInNew(ctx, group));
  // SPEED_FEWER_QUERIES (server/speed.ts): the reads below that do not depend on each other, in ONE trip (nothing when it is off).
  // Their own player's reads only when there is one (and it is not the organizer's own, who has no credit).
  const ownReads = meId && meId !== group.organizer_player_id;
  // Zip 62: while the switch is on for this phone, the tournament names a ticket credit entry shows ride in this same trip too (asking the
  // switch costs no trip: the switch rows are already read).
  const tourNamesEarly = !!ownReads && (await tournamentsFlags(ctx, group.id)).on;
  // Zip 143: the Money change note's start time (asked below for the player's own money) rides in the same trip while its row is on (the
  // switch question is answered from the switch rows already read; asked only while the trip-saver is on, so off nothing new is asked).
  const moneyNoteEarly = !!ownReads && !!fewerDb(ctx)?.isFast() && (await moneyNoteForAll(ctx.db, group.id));
  await fewerDb(ctx)?.prefetch([
    { kind: 'all', ...playersRead(group.id) },
    ...moneyPictureFirstReads(group, ctx.nowMs),
    ...(group.organizer_player_id ? [{ kind: 'first' as const, ...organizerIdRead(group) }] : []),
    ...(ownReads ? [{ kind: 'all' as const, ...feeClearsRead(group.id) }, { kind: 'all' as const, ...feeNoticesRead(group.id, ctx.nowMs) }, { kind: 'all' as const, ...sessionStartsRead(group.id) }] : []),
    // Asked a second time further down: their own cash out request, the hidden games, the player motion row.
    ...(ownReads ? [{ kind: 'all' as const, ...pendingRequestsRead(group.id) }] : []),
    { kind: 'all', ...hiddenGameIdsRead(group.id) },
    { kind: 'first', ...motionSettingRead(group.id, 'player') },
    ...(tourNamesEarly ? [{ kind: 'all' as const, ...tourNamesRead(group.id) }] : []),
    ...(moneyNoteEarly ? [{ kind: 'first' as const, ...moneyNoteOnAtRead(group.id) }] : []),
  ]);
  const settings = settingsOf(group);
  const tz = group.timezone;
  const allPlayers = await getPlayers(ctx.db, group.id);
  const players = allPlayers.filter((p) => p.is_active);
  const { sessions, rosters, ledger, reserved } = await withoutRevealedPrize(ctx, await moneyPicture(ctx.db, group, ctx.nowMs), meId);
  const me = (viewAsName ? allPlayers : players).find((p) => p.id === meId) ?? null;
  // The organizer pays the venue, so they never owe, pay or earn credit as a player.
  const organizerId = await organizerIdOf(ctx.db, group);
  const meIsOrganizer = !!me && me.id === organizerId;
  // Auto-in is on (the CourtReserve sync's switch): the organizer's own answer says so (no In / Out for him). Zip 141: no count depends on it.
  const soloId = (await courtReserveOn(ctx, group.id)) ? organizerId : null;
  // Zip 38 "Christmas skin": one read for the organizer's own player only (the test mark); every other player's answer is as it was.
  const skin = await christmasSkinFor(ctx, group.id, meIsOrganizer && !viewAsName, !!viewAsName);
  // Zip 55 "Tournaments" (server/tournament.ts): the pinned card's data, only while the switch is on AND the tournament is visible to this
  // player (Everyone, or Only me on the organizer's own signed-in phone). Otherwise nothing: this answer has no `tournament` key at all.
  // Zip 62: the card the stamp built for this same player (not View as, which decides Only me on its own), else built here as before.
  const tournament =
    stampTour !== undefined && !viewAsName && (me?.id ?? null) === meId ? stampTour : await playerTournamentFor(ctx, group, me?.id ?? null, !!viewAsName);
  // Zip 58: after a tournament ends: the ticker, the congratulations card and medals (the stamp built it in its own trip; View as builds its own).
  const tourAwards =
    stampAwards !== undefined && !viewAsName && (me?.id ?? null) === meId ? stampAwards : await playerAwardsFor(ctx, group, me?.id ?? null, !!viewAsName).catch(() => null);
  // Zip 183 (server/quick.ts): this player's Pickup tourney card (the stamp built it in its own trip; View as builds its own). None while off.
  const quickTourney =
    stampQuick !== undefined && !viewAsName && (me?.id ?? null) === meId
      ? stampQuick
      : !me
        ? null
      : await quickRows(ctx, group)
          .then((rows) => playerQuickFrom(ctx, group, me?.id ?? null, !!viewAsName, rows))
          .catch(() => null);
  const ticketsOwed: OwedTicketView[] =
    stampOwed !== undefined && !viewAsName && (me?.id ?? null) === meId
      ? stampOwed
      : me?.id && (await tournamentsFlags(ctx, group.id)).on
        ? await ctx.db
            .prepare(OWED_TICKETS_SQL)
            .bind(me.id, group.id)
            .all()
            .then((r) => owedFrom(r.results ?? []))
            .catch(() => [])
        : [];
  const lateFees = await lateFeesFor(ctx, group.id);
  // Zip 204 "Deadline notes" (server/deadlineNote.ts): never for the organizer's own player, so it is not even asked for them.
  const deadlineNotes = !meIsOrganizer && !!me && lateFees && (await deadlineNotesFor(ctx, group.id));
  // Games the organizer removed from the player screen (ADMIN_V2), or hid from the list (Zip 214). Nothing else about them changes.
  const creditSessionIds = new Set(ledger.map((e) => e.sessionId).filter((x): x is string => !!x));
  const hiddenIds = await hiddenFromPlayers(ctx, group.id, sessions, (s) => sessionHasMoney(s, rosters.get(s.id) ?? [], creditSessionIds, new Map(), soloId));
  // Zip 16 "After-game cards" (server/afterGame.ts): the owe card's "more" and the credit-back list, only while on (off: exactly main's).
  const afterGame = await afterGameCardFor(ctx, group.id);

  const owed: GroupView['owed'] = [];
  const feeNotices: NonNullable<GroupView['feeNotices']> = [];
  const moneyNotes: MoneyNote[] = [];
  const credit: GroupView['credit'] = { balanceCents: 0, usableCents: 0, pending: null, history: [] };
  // Their own seats' part of the pot: credit used on it, cash paid toward it earlier, and money that came back from it.
  const mySeat = (sessionId: string): SeatCredit => seatOf(rosters, ledger, me && !meIsOrganizer ? me.id : null, sessionId);
  if (me) {
    // What they owe, game by game (server/owed.ts; the Unpaid nudge's sign-up check reads the same function).
    if (!meIsOrganizer) owed.push(...owedOf(me.id, sessions, rosters, ledger, settings, ctx.nowMs, { afterGame }));
    if (!meIsOrganizer) {
      credit.balanceCents = potBalance(ledger, me.id);
      credit.usableCents = usableCredit(credit.balanceCents, reserved.get(me.id) ?? 0);
      const pending = (await loadPendingRequests(ctx.db, group.id)).find((r) => r.player_id === me.id);
      credit.pending = pending ? { id: pending.id, cents: pending.amount_cents, at: pending.created_at } : null;
      // Money that came back because a late fee was cleared: "someone took your spot" (a sub) or cleared by the organizer.
      const feeClears = await lateFeeClearsFor(ctx, group.id, me.id);
      feeNotices.push(...(await feeNoticesFor(ctx, group.id, me.id, settings)));
      // Zip 51b "Money change note" (server/moneyNote.ts), only while its Settings row is on (off: no read, this answer is exactly main's).
      // A cleared fee that has a note shows as the note only, never twice (the Good news line keeps the rest: a canceled game, a Clear).
      const mn = await moneyNotesFor(ctx.db, group, me.id, ctx.nowMs, new Map(owed.map((o) => [o.sessionId, o.amountCents])));
      moneyNotes.push(...mn.notes);
      if (mn.covered.length) {
        const noted = new Set(mn.covered);
        feeNotices.splice(0, feeNotices.length, ...feeNotices.filter((n) => !noted.has(n.id)));
      }
      const starts = sessionStartsRead(group.id);
      const startsOf = new Map(
        (await ctx.db.prepare(starts.sql).bind(...starts.values).all<{ id: string; starts_at: string }>()).results.map((r) => [r.id, r.starts_at]),
      );
      // Their own entries only, including ones that ended (credit used on a game that went back to them), so the
      // credit sheet can say what happened to their money in plain words.
      const mineOnly = visibleEntries(ledger).filter((e) => e.playerId === me.id);
      // Zip 56: a tournament ticket's entries name it (one small read, only for a player who has such entries), and only while the switch is on
      // for this phone: switched off, the entries say "a tournament" (review: no tournament data at all to a phone that may not see it).
      const tourOn = mineOnly.some((e) => e.tourId) && (await tournamentsFlags(ctx, group.id)).on;
      const tourNames = await tourNamesOf(ctx.db, tourOn ? mineOnly : [], { everyoneOnly: true, nowMs: ctx.nowMs, ...(tourOn ? { groupId: group.id } : {}) });
      // Zip 77: while an Americano night's reveal is playing, its award credit (granted at the tap, as before) waits on this screen: the chip and
      // the history would tell the winner (and 2nd) before the board does. Display only; from the end of the hold it shows as always.
      const revealing = mineOnly.filter((e) => e.kind === 'kept' && !!e.tourId && (e.tourWhy === 'champion' || e.tourWhy === 'second' || e.tourWhy === 'overachiever') && tourNames.get(e.tourId)?.revealing);
      if (revealing.length) {
        const heldCents = revealing.reduce((sum, e) => sum + e.cents, 0);
        credit.balanceCents = Math.max(0, credit.balanceCents - heldCents);
        credit.usableCents = usableCredit(credit.balanceCents, reserved.get(me.id) ?? 0);
      }
      credit.history = mineOnly
        .filter((e) => !revealing.includes(e))
        .map(
          (e): CreditEntryView => ({
            id: e.id,
            kind: e.kind,
            cents: e.cents,
            sessionId: e.sessionId,
            // Zip 31: credit for extra time names its game for the words ("used for extra time on Nov 12"), never as a seat.
            sessionStartsAt: e.sessionId ? (startsOf.get(e.sessionId) ?? null) : e.extSessionId ? (startsOf.get(e.extSessionId) ?? null) : null,
            at: e.createdAt,
            endedAt: e.endedAt,
            endedReason: (e.endedReason as CreditEntryView['endedReason']) ?? null,
            reason: e.reason ?? null,
            playedCount: e.playedCount ?? null,
            ...(e.reason === 'adjusted' ? { note: e.note ?? '' } : {}),
            lateFee: e.sessionId ? (feeClears.get(`${e.sessionId}|${e.kind === 'used' ? e.endedAt : e.createdAt}`) ?? null) : null,
            ...tourFields(e, tourNames),
          }),
        )
        .reverse();
    }
  }

  // PAY_SHEET: the Apple Pay / Zelle number goes to a player's phone only when the sheet is on for that phone.
  const paySheetOn = await paySheetFor(ctx, group.id);
  // Zip 31 "Extended time" (server/extension.ts): this player's own shares, from the rows already loaded above (no extra read).
  const extOn = !!me && !meIsOrganizer && (await extendedTimeFor(ctx, group.id));
  const myShares = extOn ? myExtShares(extRowsOf(sessions, rosters), me!.id) : [];
  const extOwedCents = myShares.reduce((sum, x) => sum + x.owedCents, 0);
  const upcoming = sessions
    .filter((s) => Date.parse(s.ends_at) > ctx.nowMs && !hiddenIds.has(s.id))
    .map((s) => {
      const view = playerSessionView(s, rosters.get(s.id) ?? [], me?.id ?? null, ctx.nowMs, settings, tz, meIsOrganizer, { usableCents: credit.usableCents, hasCredit: credit.balanceCents > 0 || !!credit.pending, seat: mySeat(s.id) }, lateFees, deadlineNotes);
      const court = courtOrNull(s.court);
      // Zip 167: the quiet "Didn't pay" link, only while their own I paid is unconfirmed and young (never for "Pays another way").
      const seatRow = view.mine && me ? (rosters.get(s.id) ?? []).find((r) => r.player_id === me.id) : undefined;
      const until = seatRow && view.mine && view.mine.paymentStatus === 'paid' && seatRow.self_paid_at && !seatRow.refunded_at && view.mine.status === 'confirmed' && !meIsOrganizer && Number(me?.pays_another_way) !== 1 ? takeBackUntil(seatRow.self_paid_at) : null;
      // Zip 169: "Verifying payment" shows for as long as that I paid is unconfirmed (the link only for its first 5 minutes; after that nothing
      // but the words, until a Venmo email matches or Alex answers). `takeBackUntil` is still only sent while the link is open.
      const shown = until && view.mine ? { ...view, mine: { ...view.mine, verifying: true as const, ...(takeBackOpen(until, ctx.nowMs) ? { takeBackUntil: until } : {}) } } : view;
      // Zip 172: the second court of a 2-court game, under the same switch (only once the first court is set too).
      const court2 = court !== null && s.courts === 2 ? courtOrNull(s.court2) : null;
      const courted = court !== null ? { ...shown, court, ...(court2 !== null ? { court2 } : {}) } : shown;
      // Zip 213: what of their money on a canceled game is credit now, from the ledger rows already loaded (no extra read).
      const creditedCents = s.status === 'canceled' && me && !meIsOrganizer ? canceledCreditCents(ledger, me.id, s.id) : 0;
      return creditedCents > 0 ? { ...courted, canceledCreditCents: creditedCents } : courted;
    });
  const payDue = payDueOf(owed, tz, ctx.nowMs);
  // The game the shares ride on ("$17 due"): the same rule the organizer's rows use (extRideOn).
  const nextForExt =
    extOwedCents > 0 ? extRideOn({ playerId: me!.id, sessions, rosters, ledger, reserved, settings, tz, nowMs: ctx.nowMs, lateFees, hiddenIds }) : null;
  return {
    group: {
      name: group.name,
      timezone: group.timezone,
      // Zip 70 (dry run fix 4): the organizer's Venmo link and Zelle number go only to a phone that has picked a name (a phone on "Who are you?"
      // gets neither: it has nothing to pay yet).
      venmoUrl: me ? group.venmo_url : null,
      organizerName: group.organizer_name,
      // The Apple Pay / Zelle number on the Pay sheet (Settings > Money).
      ...(paySheetOn && me ? { zelleNumber: zelleNumberOf(group.settings_json) } : {}),
      priceCents: settings.pricePerPlayerCents,
      // No Max players cap (Zip 113, for good): the screen's notes count to the database's 12.
      maxPlayers: MAX_PLAYERS_LIMIT,
      // The usual game length (Settings > Schedule): a card shows only the start time unless a game runs a different length.
      usualMinutes: settings.defaultEndMinutes - settings.defaultStartMinutes,
    },
    players: namesInOrder(players.map((p) => ({ id: p.id, name: p.display_name })), organizerId),
    me: me ? { id: me.id, name: me.display_name, ...(Number(me.pays_another_way) === 1 ? { paysAnotherWay: true as const } : {}) } : null,
    viewingAs: !!viewAsName,
    // Zip 178: the alerts this player closed, on any phone (server/dismissals.ts).
    ...(me && dismissed ? { dismissed } : {}),
    // Zip 195: the switches that ended on for everyone (shared/retired.ts). A page left open from before still reads them.
    ...RETIRED_PLAYER,
    motion: await motionFor(ctx, group.id),
    payAlways: await payAlwaysFor(ctx, group.id),
    payNote: await payNoteFor(ctx, group.id),
    paySheet: paySheetOn,
    // Zip 42 "Guest spot" (server/guestSpot.ts): the host's Remove guest link, only while on (off: this answer is exactly main's).
    ...((await guestSpotFlags(ctx, group.id)).on ? { guestSpot: true } : {}),
    // Zip 9. "Short games" for this screen is what requireGroupKey put on the group (the same answer every price on it used).
    ...(group.short_games === true ? { shortGames: true } : {}),
    // Swap to Alex (Zip 13; Zip 18 moved it into the header): "Alex" + the swap icon goes to Admin. Only on a phone signed in as the
    // organizer (real PIN) showing the organizer's own name; never in View as, never for a player (players: no trip, never there).
    ...(meIsOrganizer && !viewAsName && (await goToAdminFor(ctx, group.id)) ? { goToAdmin: true as const } : {}),
    // Zip 121 auto-in: the organizer's own player only (asked only for him: no other player's answer or trip changes).
    ...(meIsOrganizer && soloId !== null ? { autoIn: true as const } : {}),
    // Zip 38 "Christmas skin" (3-way: Off, Just me, Everyone). Everyone: one true flag, only inside the window (the phone keeps its own theme choice).
    // Just me: only for the organizer's own player, never in View as: their theme choice (the logo stays the normal one). Never in admin answers. Off: exactly main's.
    ...(skin.all ? { christmasSkin: true as const } : {}),
    ...(skin.me ? { christmasSkinMe: { on: skin.me.on } } : {}),
    // Zip 37 "Home Screen tip": one true flag (the phone decides when to draw the card). Never for the organizer's own page; View as carries it like the player's own phone and the screen never draws it there. Off: exactly main's.
    ...(me && !meIsOrganizer && (await homeScreenTipFor(ctx, group.id)) ? { homeScreenTip: true as const } : {}),
    // Zip 17, Unpaid nudge: only while on (off: this answer is exactly main's). The screen counts from `owed` with shared/unpaidNudge.ts.
    ...(me && !meIsOrganizer && (await unpaidNudgeFor(ctx, group.id)) ? { unpaidNudge: { limit: UNPAID_LIMIT } } : {}),
    // Zip 16 "After-game cards": the flag and this player's own credit back from Finalize (last 7 days), only while on.
    ...(afterGame ? { afterGameCard: true as const, afterGame: me && !meIsOrganizer ? afterGameCredits(ledger, sessions, me.id, ctx.nowMs, { rosters, settings }) : [] } : {}),
    // Preview only (PREVIEW_CALM exists only in [env.preview.vars]): lets ?as=Name pick that name on a preview phone. Never on live.
    ...(previewSiteFor(ctx) ? { preview: true as const } : {}),
    // Preview only (shared/previewCalm.ts): never on live.
    ...(previewCalmFor(ctx) ? { previewCalm: true as const } : {}),
    // Preview only (GAME_DAY_TEST is never set on live): this phone sees the next game's date as today.
    ...(gameDayTestFor(ctx) ? { gameDayTest: true as const } : {}),
    ...(extOn ? { extension: { owedCents: extOwedCents, nextSessionId: nextForExt, shares: myShares } } : {}),
    now: ctx.nowIso,
    // Upcoming sessions only. Money lives in the card at the top on game day.
    lateFees,
    feeNotices,
    ...(moneyNotes.length ? { moneyNotes } : {}),
    ...(tournament ? { tournament } : {}),
    ...(tourAwards ? { tourAwards } : {}),
    ...(quickTourney ? { quickTourney } : {}),
    // Zip 85: tickets this player owes after a Didn't pay on the night (their You owe card). The stamp read them in its trip; View as (the
    // organizer's demo copy, where nothing is saved) reads the viewed player's own once, only while Tournaments is on.
    ...(ticketsOwed.length ? { ticketsOwed } : {}),
    sessions: upcoming,
    owed,
    payDue,
    credit,
    version,
  };
}

/** The owed games the top "You owe" card asks for now (a late fee at once, a game from PAY_FROM_HOUR on its day). */
function payDueOf<T extends { lateFee?: unknown; startsAt: string }>(owed: T[], tz: string, nowMs: number): T[] {
  return owed.filter((o) => {
    // A late fee shows on the top card at once (it is owed now, whatever the hour).
    if (o.lateFee) return true;
    const p = localParts(Date.parse(o.startsAt), tz);
    return nowMs >= zonedTimeToUtc(p.year, p.month, p.day, PAY_FROM_HOUR, 0, tz);
  });
}

/**
 * Zip 31 "Extended time": the game a player's extra time rides on ("$17 due"), worked out the same way on the player's screen and on the
 * organizer's rows: the soonest coming game they are in, unpaid, with an amount due on its card (where Pay shows), and not a game the top
 * "You owe" card already asks for (game day: that card pays the game alone, so two cards never show different amounts). Null: none (the
 * alert only). From the rows the screen already loaded: no read.
 */
export function extRideOn(a: {
  playerId: string;
  sessions: SessionRow[];
  rosters: Map<string, RosterRow[]>;
  ledger: Parameters<typeof potBalance>[0];
  reserved: Map<string, number>;
  settings: ReturnType<typeof settingsOf>;
  tz: string;
  nowMs: number;
  lateFees: boolean;
  hiddenIds: Set<string>;
}): string | null {
  const balance = potBalance(a.ledger, a.playerId);
  const reserved = a.reserved.get(a.playerId) ?? 0;
  const credit = { usableCents: usableCredit(balance, reserved), hasCredit: balance > 0 || reserved > 0 };
  const onTopCard = new Set(payDueOf(owedOf(a.playerId, a.sessions, a.rosters, a.ledger as never, a.settings, a.nowMs), a.tz, a.nowMs).map((o) => o.sessionId));
  for (const s of a.sessions) {
    if (Date.parse(s.starts_at) <= a.nowMs || a.hiddenIds.has(s.id) || onTopCard.has(s.id)) continue;
    const roster = a.rosters.get(s.id) ?? [];
    if (!roster.some((r) => r.player_id === a.playerId && r.status === 'confirmed' && r.payment_status === 'unpaid')) continue;
    const v = playerSessionView(s, roster, a.playerId, a.nowMs, a.settings, a.tz, false, { ...credit, seat: seatOf(a.rosters, a.ledger as never, a.playerId, s.id) }, a.lateFees);
    if (v.mine && v.mine.status === 'confirmed' && v.mine.paymentStatus === 'unpaid' && v.mine.oweCents > 0) return s.id;
  }
  return null;
}

export async function pickName(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireGroupKey(ctx);
  const playerId = v.id(body.playerId, 'playerId');
  const player = await ctx.db
    .prepare('SELECT id, display_name FROM players WHERE id = ? AND group_id = ? AND is_active = 1')
    .bind(playerId, group.id)
    .first<{ id: string; display_name: string }>();
  if (!player) throw new HttpError(404, 'player_not_found', 'That name is not on the list.');
  await rememberPlayer(ctx, group, player.id);
  return { me: { id: player.id, name: player.display_name } };
}

/**
 * POST /api/christmas-skin-me { on } (Zip 38): in Just me, the organizer's own player taps the normal logo to switch the Christmas theme on or off.
 * The choice is kept on the server (an iPhone Home Screen app keeps its own storage, apart from Safari's, so a phone-only memory would not reach it).
 * Only the organizer's own player can save it, never in View as, only while the switch is Just me and the kill switch allows it; anyone else gets
 * a quiet "applied: false" and nothing is saved. Look only: it changes how the organizer's own player sees the player screens, nobody else's.
 */
/** POST /api/me/alerts-dismiss { keys } (Zip 178): an X or Dismiss on an alert. In View as it saves under the player being viewed. */
export async function playerAlertsDismiss(ctx: Ctx, body: Record<string, unknown>) {
  const { group, playerId } = await viewer(ctx);
  if (!playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  return saveDismissals(ctx, group, playerId, body);
}

/** POST /api/money-note/seen { id }: "Got it" on a Money change note (server/moneyNote.ts). Zip 178: View as saves it for that player. */
export async function moneyNoteSeen(ctx: Ctx, body: Record<string, unknown>) {
  const { group, playerId } = await viewer(ctx);
  if (!playerId) return { ok: true, applied: false };
  return markMoneyNoteSeen(ctx, group, playerId, body);
}

/** Zip 55 (server/tournament.ts): POST /api/tournament/signup { tournamentId, level, dates }. */
export async function tournamentSignup(ctx: Ctx, body: Record<string, unknown>) {
  return playerTournamentSignup(ctx, await viewer(ctx), body);
}

/** Zip 55: PUT /api/tournament/signup { tournamentId, level?, dates? } (Edit sign-up). */
export async function tournamentEdit(ctx: Ctx, body: Record<string, unknown>) {
  return playerTournamentEdit(ctx, await viewer(ctx), body);
}

/** Zip 55: POST /api/tournament/back-out { tournamentId }. Zip 56: with a ticket, its money comes back as credit (server/tournament.ts). */
export async function tournamentBackOut(ctx: Ctx, body: Record<string, unknown>) {
  return playerTournamentBackOut(ctx, await viewer(ctx), body);
}

/** Zip 57 (server/tournamentDay.ts): POST /api/tournament/game { tournamentId, num, action: 'score', mine, theirs }: Enter score (Zip 72; both styles). */
export async function tournamentGame(ctx: Ctx, body: Record<string, unknown>) {
  return playerTap(ctx, await viewer(ctx), body, playerGameAction);
}

/** Zip 58: POST /api/tournament/award-seen { tournamentId }: Nice on the congratulations card. */
export async function tournamentAwardSeen(ctx: Ctx, body: Record<string, unknown>) {
  return awardSeen(ctx, await viewer(ctx), body);
}

/** Zip 82: GET /api/tournament/wins?name=Vic: a tap on a medal (the wins sheet). */
export async function tournamentWins(ctx: Ctx) {
  return playerWins(ctx, await viewer(ctx));
}

/** Zip 83: GET /api/tournament/champions: a tap on the cup (the Champions wall). */
export async function tournamentChampions(ctx: Ctx) {
  return playerChampions(ctx, await viewer(ctx));
}

/** Zip 58: POST /api/tournament/spin { tournamentId, key }: a player of the team with the best record outside a three-way tie spins the wheel. */
export async function tournamentSpin(ctx: Ctx, body: Record<string, unknown>) {
  return playerTap(ctx, await viewer(ctx), body, playerSpin);
}

/** Zip 57: POST /api/tournament/team-name { tournamentId, name? }: a partner names the team (or rolls the dice), until Game 1. */
export async function tournamentTeamName(ctx: Ctx, body: Record<string, unknown>) {
  return playerTap(ctx, await viewer(ctx), body, playerTeamName);
}

/** Zip 115: POST /api/tournament/partner { tournamentId, action, partnerId?, name? }: Pick your partner (server/partner.ts). */
export async function tournamentPartner(ctx: Ctx, body: Record<string, unknown>) {
  return playerPartnerAction(ctx, await viewer(ctx), body);
}

/** Zip 56 (server/tournamentTickets.ts): POST /api/tournament/lock { tournamentId, intent, priceCents }: Lock my spot / Hold my spot. */
export async function tournamentLock(ctx: Ctx, body: Record<string, unknown>) {
  return playerTicketLock(ctx, await viewer(ctx), body);
}

/** Zip 56: POST /api/tournament/paid { tournamentId, cents }: I paid on the Pay sheet (waits for the organizer). */
export async function tournamentPaid(ctx: Ctx, body: Record<string, unknown>) {
  return playerTicketPaid(ctx, await viewer(ctx), body);
}

/** Zip 167: POST /api/tournament/unpaid { tournamentId }: "Didn't pay" on the ticket card (takes back an I paid for 5 minutes). */
export async function tournamentUnpaid(ctx: Ctx, body: Record<string, unknown>) {
  return playerTicketUnpaid(ctx, await viewer(ctx), body);
}

/** Zip 85: POST /api/tournament/owed-paid { tournamentId, cents }: I paid on the You owe card of a ticket marked Didn't pay after the night. */
export async function tournamentOwedPaid(ctx: Ctx, body: Record<string, unknown>) {
  return playerOwedPaid(ctx, await viewer(ctx), body);
}

/** Zip 56: POST /api/tournament/waitlist { tournamentId }: Join waitlist. */
export async function tournamentWaitlist(ctx: Ctx, body: Record<string, unknown>) {
  return playerTicketWaitlist(ctx, await viewer(ctx), body);
}

export async function christmasSkinMe(ctx: Ctx, body: Record<string, unknown>) {
  const { group, playerId, viewAsName } = await viewer(ctx);
  const on = v.bool(body.on, 'on');
  const mine = !!playerId && !viewAsName && playerId === (await organizerIdOf(ctx.db, group));
  if (!mine || !christmasSkinAllowed(ctx.env.CHRISTMAS_SKIN) || (await christmasSkinModeFor(ctx, group.id)) !== 'me') return { ok: true, applied: false };
  await setChristmasSkinMeOn(ctx.db, group.id, on, ctx.nowIso);
  return { ok: true, applied: true, on };
}

/** Lowercase letters and single spaces, for comparing names. */
function nameKey(name: string): string {
  // "José" and "Jose" compare the same (Latin accents folded, not dropped). Only the Latin accent marks go: in other
  // scripts (Hindi vowel signs...) the marks are part of the letters, so "राम" and "रमा" stay different.
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\s'-]/gu, '').replace(/\s+/g, ' ').trim();
}

/** Typos between two names: letters added, dropped, changed, or two swapped ("Rayn" vs "Ryan") each count as one. */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** "Ryan" vs "Ryan", "ryan s", "Rayn": probably the same person. */
export function looksLike(typed: string, existing: string): boolean {
  const a = nameKey(typed);
  const b = nameKey(existing);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.split(' ')[0] === b.split(' ')[0]) return true;
  return Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= 1;
}

/**
 * "Add my name" on Who are you?. If the name looks like someone already on
 * the list, the player is asked "Is this you?" first (confirmNew skips that
 * once they say no). The new name gets a "New" tag for the organizer.
 */
export async function addSelf(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireGroupKey(ctx);
  const name = v.playerName(body.name);
  const all = await getPlayers(ctx.db, group.id);
  const matches = all.filter((p) => p.is_active && looksLike(name, p.display_name));
  if (body.confirmNew !== true && matches.length > 0) {
    return { result: 'looks_like', matches: matches.map((p) => ({ id: p.id, name: p.display_name })) };
  }
  if (all.some((p) => nameKey(p.display_name) === nameKey(name))) {
    throw new HttpError(409, 'name_taken', `Someone already uses "${name}". Add your last initial, like "${name} S."`);
  }
  if (all.length >= 30) throw new HttpError(409, 'too_many_players', `The list is full. Ask ${orgFirstName(group)} to add you.`);
  // Spam guard: a few new names per phone per hour, even when many arrive at once.
  const slot = await claimSlot(ctx, 'self_add', 3600_000, SELF_ADDS_PER_HOUR);
  if (!slot) {
    throw new HttpError(429, 'too_many_names', `You’ve added a few names already. Try again in an hour, or ask ${orgFirstName(group)} to add you.`);
  }
  const id = newId();
  try {
    await ctx.db
      .prepare(
        `INSERT INTO players (id, group_id, display_name, is_regular, is_active, sort_order, created_at, self_added_at, is_new)
         VALUES (?, ?, ?, 0, 1, ?, ?, ?, 1)`,
      )
      .bind(id, group.id, name, all.length, ctx.nowIso, ctx.nowIso)
      .run();
  } catch (err) {
    await releaseSlot(ctx, slot);
    if (err instanceof Error && /UNIQUE/i.test(err.message)) {
      throw new HttpError(409, 'name_taken', `Someone already uses "${name}". Add your last initial, like "${name} S."`);
    }
    throw err;
  }
  await rememberPlayer(ctx, group, id);
  await audit(ctx.db, group.id, null, 'player_self_added', { name }, ctx.nowIso, 'player');
  return { result: 'added', me: { id, name } };
}

export async function forgetName(ctx: Ctx) {
  await forgetPlayer(ctx);
  clearCookie(ctx, PLAYER_COOKIE);
  return { me: null };
}

/** Zip 144: the game id in the address, as actingOn will check it, or null (bad or missing: nothing is sent early). */
function earlySessionId(ctx: Ctx): string | null {
  try {
    return typeof ctx.params.id === 'string' ? v.id(ctx.params.id, 'session') : null;
  } catch {
    return null;
  }
}

/** A player's name, as History lines write it (null: none). */
async function playerName(ctx: Ctx, playerId: string): Promise<string> {
  const r = playerNameRead(playerId);
  const p = await ctx.db.prepare(r.sql).bind(...r.values).first<{ display_name: string }>();
  return p?.display_name ?? 'A player';
}

type TapRead = { kind: 'first' | 'all'; sql: string; values: unknown[] };
const first = (r: ReadSpec): TapRead => ({ kind: 'first', ...r });

/**
 * Zip 144: every read I'm in makes before its first write, word for word, in the order the code asks them (server/unpaidNudge.ts refuseOverLimit,
 * server/alerts.ts watchTap, server/roster.ts joinSession), plus the name its History line uses. Sent in ONE trip; each is then answered from it
 * when the code asks, exactly as if it had read it itself (server/speed.ts prefetch). A read listed but never asked costs nothing but its share
 * of the one trip; one asked but not listed simply goes to the database. The rules, their order and every answer are unchanged.
 * Not here, because it depends on another read: the money picture's games and rosters (they need how far back to look, read in this trip).
 */
async function joinReads(ctx: Ctx, who: Awaited<ReturnType<typeof actingOn>>): Promise<TapRead[]> {
  const { group, session, playerId } = who;
  const orgRead = group.organizer_player_id ? [first(organizerIdRead(group))] : [];
  const reads: TapRead[] = [];
  // The switch question is answered from the switch rows the group trip brought (no trip).
  if (await unpaidNudgeFor(ctx, group.id)) reads.push(...orgRead, first(seatStatusRead(session.id, playerId)), ...moneyPictureFirstReads(group, ctx.nowMs));
  reads.push(...watchTapReads(ctx, group, session, playerId));
  reads.push(first(existingRowRead(session.id, playerId)));
  if (session.status !== 'canceled' && !session.finalized_at) reads.push(first(groupByIdRead(session.group_id)), ...orgRead);
  reads.push({ kind: 'all', sql: GUEST_COLUMNS_READ, values: [] }, first(existingRowRead(session.id, playerId)));
  reads.push(first(playerNameRead(playerId)));
  return reads;
}

/** Zip 144: the same for Drop out (watchTap, the quote's fresh view, server/roster.ts withdraw) and the History line's name. */
function dropReads(ctx: Ctx, who: Awaited<ReturnType<typeof actingOn>>, quoted: boolean): TapRead[] {
  const { group, session, playerId } = who;
  const orgRead = group.organizer_player_id ? [first(organizerIdRead(group))] : [];
  return [
    ...watchTapReads(ctx, group, session, playerId),
    ...(quoted ? [{ kind: 'all' as const, ...rosterRead(session.id) }, ...orgRead, { kind: 'all' as const, ...ledgerRead(group.id) }] : []),
    first(existingRowRead(session.id, playerId)),
    { kind: 'all', sql: GUEST_COLUMNS_READ, values: [] },
    first(guestRowRead(session.id, playerId)),
    { kind: 'all', ...onSeatRead(session.id, playerId) },
    ...orgRead,
    first(playerNameRead(playerId)),
  ];
}

/**
 * "View as..." never changes the real data: the live server refuses its
 * taps. The organizer's demo runs them on a throwaway copy in the browser.
 */
function refuseDemo(ctx: Ctx, who: Viewer) {
  if (who.viewAsName && !ctx.env.SANDBOX) throw new HttpError(403, 'demo_only', 'Demo only. Nothing was saved.');
}

async function actingOn(ctx: Ctx) {
  // Zip 144: while "Fewer database trips" is on, the game's row rides the group trip (server/auth.ts groupWithPhone): one trip, not two. The
  // id is checked exactly as below; a bad one sends nothing early (the error below stays the same, in the same place).
  const early = earlySessionId(ctx);
  if (early) fewerDb(ctx)?.alsoInGroupTrip((idSql, values) => sessionInGroupTrip(idSql, values, early));
  const who = await viewer(ctx);
  refuseDemo(ctx, who);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const session = await getSession(ctx.db, who.group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'That game is gone. Look again.');
  return { ...who, playerId: who.playerId, session };
}

/**
 * Zip 51 (F-16): this player's own seat on this game as their screen would draw it right now (the same playerSessionView, fed the same way
 * GET /api/group feeds it), for the Drop out quote. Read only.
 */
async function freshDropView(ctx: Ctx, who: Awaited<ReturnType<typeof actingOn>>, lateFees: boolean): Promise<PlayerSessionView['mine']> {
  const roster = await loadRoster(ctx.db, who.session.id);
  const row = roster.find((r) => r.player_id === who.playerId);
  if (!row) return null;
  const isOrganizer = who.playerId === (await organizerIdOf(ctx.db, who.group));
  const ledger = await loadLedger(ctx.db, who.group.id);
  const seat = isOrganizer ? NO_SEAT_CREDIT : seatCredit(ledger, who.session.id, who.playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
  const settings = settingsOf(who.group);
  return playerSessionView(who.session, roster, who.playerId, ctx.nowMs, settings, who.group.timezone, isOrganizer, { usableCents: 0, seat }, lateFees).mine;
}

/** Every player tap goes in the History > Activity log under the player's name. */
async function logAction(ctx: Ctx, who: Awaited<ReturnType<typeof actingOn>>, action: string, result: unknown, extra: Record<string, unknown> = {}, known?: string) {
  // Zip 144: `known` is the same read made earlier in the tap's own trip (a player's name never changes inside a tap); undefined: read here.
  const name = known ?? (await playerName(ctx, who.playerId));
  await audit(ctx.db, who.group.id, who.session.id, `player_${action}`, { player: name, result, ...extra }, ctx.nowIso, name, phoneTagOf(ctx));
}

export async function playerJoin(ctx: Ctx) {
  const who = await actingOn(ctx);
  // Zip 144: while "Fewer database trips" is on, the reads below that come before the first write go in one trip (joinReads), and the cash
  // out offer's read rides auto credit's read right after the seat is taken. Off: every read on its own, exactly as before.
  const fewer = fewerDb(ctx);
  const fast = !!fewer?.isFast();
  if (fast) await fewer!.prefetch(await joinReads(ctx, who));
  const name = fast ? await playerName(ctx, who.playerId) : undefined;
  // Zip 17, Unpaid nudge (off: only its switch row is read): at 3 unpaid games a new sign-up waits until they pay.
  await refuseOverLimit(ctx, who.group, who.session, who.playerId);
  const watch = await watchTap(ctx, who.group, who.session, who.playerId);
  // Zip 76: the database's 12 limit names the organizer from Settings (joinSession has no group).
  const alsoRead = fast ? [{ kind: 'first' as const, ...cashOutOfferRead(who.session.id, who.playerId) }] : undefined;
  const res = await joinSession(ctx.db, who.session, who.playerId, ctx.nowMs, 'auto', settingsOf(who.group), { alsoRead }).catch((err) => {
    throw err instanceof HttpError && err.code === 'game_limit' ? new HttpError(409, 'game_limit', dbLimitMessage(orgFirstName(who.group))) : err;
  });
  // Zip 144: the offer's read now (from that trip when it was sent); nothing written below changes what it reads (the late-drop marks, History).
  const offerRow = fast && res.result === 'confirmed' ? await cashOutOfferRow(ctx.db, who.session, who.playerId) : undefined;
  await clearLateDrop(ctx.db, who.session.id, who.playerId);
  if (res.result !== 'already_confirmed') await logAction(ctx, who, 'join', res.result, {}, name);
  await afterTap(ctx, watch);
  // Their credit was used on the seat already; a pending cash out that could cover the rest is offered next.
  const offer = res.result === 'confirmed' ? await cashOutOffer(ctx.db, who.session, who.playerId, settingsOf(who.group), offerRow) : null;
  return offer ? { ...res, cashOutOffer: { cents: offer.cents, requestCents: offer.requestCents } } : res;
}

export async function playerWithdraw(ctx: Ctx, body: Record<string, unknown> = {}) {
  const who = await actingOn(ctx);
  // Zip 144: while "Fewer database trips" is on, the reads below that come before the first write go in one trip (dropReads). Off: as before.
  const fewer = fewerDb(ctx);
  const fast = !!fewer?.isFast();
  if (fast) await fewer!.prefetch(dropReads(ctx, who, quoteOfBody(body) !== null));
  const name = fast ? await playerName(ctx, who.playerId) : undefined;
  const watch = await watchTap(ctx, who.group, who.session, who.playerId);
  const lateFees = await lateFeesFor(ctx, who.group.id);
  // Zip 51 (Audit C F-16): the phone sends the money its Drop out dialog showed (shared/dropQuote.ts). Worked out again now, from the same
  // view the screen gets: different (the late window opened, someone else dropped or joined, a payment changed) and nothing is dropped, the
  // phone reloads and asks again with the real words. An older page sends no quote and drops exactly as before.
  // A seat that is already out (a second tap, another phone) has no quote: it is answered as before ("not_in_session", money finished).
  const quote = quoteOfBody(body);
  const fresh = quote !== null ? await freshDropView(ctx, who, lateFees) : null;
  const freshQuote = dropQuote(fresh);
  if (quote !== null && freshQuote !== null && freshQuote !== quote) throw new HttpError(409, DROP_CHANGED, DROP_CHANGED_MESSAGE);
  // The quote matched: the seat change itself also checks, in the same statement, that "the game is left short" is still what was shown
  // (two drops in the same instant). Not: nothing moves, and the answer is the same "look again".
  const expect = quote !== null && freshQuote !== null && fresh?.status === 'confirmed' ? { owes: !!fresh.lateDrop?.owes, guestSpots: fresh.lateDrop?.guestSpots } : undefined;
  // Zip 39: a player's phone follows the Settings row only (cheaperFixFor with organizer false: no private link on a player phone).
  const cheaperFix = lateFees && (await cheaperFixFor(ctx, who.group.id, false));
  let res = await withdraw(ctx.db, who.group, who.session, who.playerId, ctx.nowMs, { lateFees, cheaperFix, ...(expect ? { expect } : {}) });
  if (res.stale) {
    // Refused by that check: something changed in between, unless the screen would still say the very same thing (the seat rule and the
    // dialog's count disagree, which no test has found). Then the drop goes ahead as it always did, so a player can never be stuck in.
    if (dropQuote(await freshDropView(ctx, who, lateFees)) !== quote) throw new HttpError(409, DROP_CHANGED, DROP_CHANGED_MESSAGE);
    res = await withdraw(ctx.db, who.group, who.session, who.playerId, ctx.nowMs, { lateFees, cheaperFix });
  }
  const late = res.freedSpot ? await recordLateDrop(ctx.db, who.session, who.playerId, ctx.nowMs, settingsOf(who.group), who.group.timezone, lateFees) : false;
  const result = res.changed ? 'withdrawn' : 'not_in_session';
  if (res.changed) await logAction(ctx, who, 'withdraw', result, { late, ...(res.lateFee ? { owes: true } : {}) }, name);
  // Zip 49 (F-3): a pair's $28 debt says $28 in History; every other debt exactly as before.
  const debt = res.lateFee?.debtCents;
  if (res.lateFee)
    await auditLateFeeOwed(ctx.db, who.group.id, who.session.id, who.playerId, 'late_drop', ctx.nowIso, 'organizer', debt !== undefined && debt !== flatOf(who.session, settingsOf(who.group)) ? debt : specialFlatOf(who.session, settingsOf(who.group)));
  if (res.creditBackCents > 0) {
    const nm = name ?? (await playerName(ctx, who.playerId));
    await audit(ctx.db, who.group.id, who.session.id, 'credit_back', { player: nm, playerId: who.playerId, amountCents: res.creditBackCents, reason: 'dropped' }, ctx.nowIso);
  }
  await afterTap(ctx, watch, res.lateFee && !res.lateFee.paid ? (res.lateFee.oweCents ?? flatOf(who.session, settingsOf(who.group))) : null);
  // creditBackCents: cash paid that became credit; creditReturnedCents: credit used on the game that went back.
  // lateFee: the drop left the game short, so their $14 stays on it (or is owed) unless someone takes the spot.
  return { result, creditBackCents: res.creditBackCents, creditReturnedCents: res.creditReturnedCents, ...(res.lateFee ? { lateFee: { cents: res.lateFee.oweCents ?? flatOf(who.session, settingsOf(who.group)), paid: res.lateFee.paid } } : {}) };
}

/** POST /api/sessions/:id/remove-guest { guest? }: Zip 42 "Guest spot", the host's own "Remove guest" (switch on for this phone). */
export async function playerRemoveGuest(ctx: Ctx, body: Record<string, unknown> = {}) {
  const who = await actingOn(ctx);
  if (!(await guestSpotFlags(ctx, who.group.id)).on) throw new HttpError(403, 'guest_spot_off', `Ask ${orgFirstName(who.group)} to remove your guest.`);
  // Zip 172: a 2-court game going from 8 to 7 by a guest removal sends the "down to 7" message too (1 court: no read, as before).
  const watch = who.session.courts === 2 ? await watchTap(ctx, who.group, who.session, who.playerId) : null;
  const res = await removeGuestCore(ctx, who.group, who.session, who.playerId, 'host', typeof body.guest === 'string' ? body.guest : undefined);
  await afterGuestRemoved(ctx, watch);
  return { result: 'removed', guest: res.guest, creditBackCents: res.creditBackCents, ...(res.lateOwesCents ? { lateOwesCents: res.lateOwesCents } : {}) };
}

/**
 * POST /api/sessions/:id/paid { paid }: "I paid" (or "Didn't pay?") from the
 * player. Opening Venmo never does this by itself. The organizer sees a
 * "self-marked" tag until they confirm it, and can always change it.
 */
export async function playerPaid(ctx: Ctx, body: Record<string, unknown>) {
  const who = await actingOn(ctx);
  const paid = v.bool(body.paid, 'paid');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  const name = p?.display_name ?? 'A player';
  const shown = body.cents === undefined ? null : v.cents(body.cents, 'cents');
  // Zip 160: the same I paid, sent by Open Venmo or Copy Venmo on the Pay sheet (History says how). Only on an I paid; anything else is ignored.
  const tap = paid ? claimViaOf(body.via) : null;
  const extra = tap ? { payTap: tap } : undefined;
  // Zip 31 "Extended time": the next game's "$17 due" pays the extra time too. Its I paid claims the shares first (ext_via = this seat),
  // then the seat as always; if the seat's payment is refused, the shares' I paid is taken back. Off (or no extCents): exactly main's.
  const extCents = body.extCents === undefined || body.extCents === null ? 0 : (v.cents(body.extCents, 'extCents') ?? 0);
  if (paid && extCents > 0) {
    // The screen showed extra time and it was switched off since: look again (never record $14 when $17 was sent).
    if (!(await extendedTimeFor(ctx, who.group.id))) throw new HttpError(409, 'changed', 'This just changed. Look again.');
    const seatId = await seatIdOf(ctx.db, who.session.id, who.playerId);
    if (!seatId) throw new HttpError(409, 'not_in_session', "You’re not in this game.");
    await claimShares(ctx, who.playerId, extCents, seatId);
    try {
      const out = await applyPayment(ctx, who.group, who.session, who.playerId, paid, name, name, shown, null, extra);
      await audit(ctx.db, who.group.id, who.session.id, 'extension_i_paid', { player: name, playerId: who.playerId, amountCents: extCents, withGame: true }, ctx.nowIso, name);
      return out;
    } catch (err) {
      await undoClaimAt(ctx.db, who.playerId, ctx.nowIso).catch(() => {});
      throw err;
    }
  }
  // Zip 167: "Didn't pay" on the card is shown for 5 minutes (the page decides that, shared/payCheck.ts takeBackUntil). The server keeps its
  // old answer for the tap itself: it only ever takes back an I paid nobody has confirmed (a payment Alex or a Venmo email confirmed is
  // refused, "The organizer marked this paid", and the undo's own statement checks the same in the same write: applyPayment).
  // "Didn't pay?" on a seat that paid the extra time with it: that I paid goes too (only one still waiting: a payment Alex confirmed is
  // never undone by the player, as on main). Looked up first, so a seat with no extra time does nothing more after its payment.
  const via = !paid && (await hasViaShares(ctx.db, who.session.id, who.playerId));
  const out = await applyPayment(ctx, who.group, who.session, who.playerId, paid, name, name, shown, null, extra);
  // (A take-back that lost a race with a confirm changed nothing: the extra time's I paid is left for Alex's answer too.)
  if (via && (out as { changed?: boolean }).changed !== false) await followSeat(ctx, who.group.id, who.session.id, who.playerId, false, true);
  return out;
}

/** POST /api/me/extension-paid { cents }: Zip 31, "Pay now instead" on the extra time alert, then I paid. */
export async function playerExtensionPaidRoute(ctx: Ctx, body: Record<string, unknown>) {
  const who = await viewer(ctx);
  refuseDemo(ctx, who);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return playerExtensionPaid(ctx, who.group, who.playerId, p?.display_name ?? 'A player', body);
}

/** POST /api/me/extension-seen { sessionIds }: Zip 31, the X on an extra time alert. Zip 178: View as saves it for that player. */
export async function playerExtensionSeenRoute(ctx: Ctx, body: Record<string, unknown>) {
  const who = await viewer(ctx);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  return playerExtensionSeen(ctx, who.group, who.playerId, body);
}

/** POST /api/sessions/:id/use-credit: "Use credit" on a game they already owe for (credit that arrived after they signed up). */
export async function playerUseCredit(ctx: Ctx) {
  const who = await actingOn(ctx);
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return useCreditOn(ctx, who.group, who.session, who.playerId, p?.display_name ?? 'A player');
}

/** POST /api/sessions/:id/use-cash-out { cents }: "Use it" on the cash-out prompt after I'm in. */
export async function playerUseCashOut(ctx: Ctx, body: Record<string, unknown>) {
  const who = await actingOn(ctx);
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return useCashOutOn(ctx, who.group, who.session, who.playerId, p?.display_name ?? 'A player', body);
}

/** POST /api/sessions/:id/undo-credit: takes back "Use credit" on a game paid with credit. */
export async function playerUndoCredit(ctx: Ctx) {
  const who = await actingOn(ctx);
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return undoCreditUse(ctx, who.group, who.session, who.playerId, p?.display_name ?? 'A player');
}

/** POST /api/me/refund-request { cents }: ask for some or all of their credit back. */
export async function playerRequestRefund(ctx: Ctx, body: Record<string, unknown>) {
  const who = await viewer(ctx);
  refuseDemo(ctx, who);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return requestRefund(ctx, who.group, who.playerId, p?.display_name ?? 'A player', body);
}

/** POST /api/me/refund-request/cancel: take the request back. */
export async function playerCancelRefundRequest(ctx: Ctx) {
  const who = await viewer(ctx);
  refuseDemo(ctx, who);
  if (!who.playerId) throw new HttpError(401, 'pick_name', 'Pick your name first.');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(who.playerId).first<{ display_name: string }>();
  return cancelRefundRequest(ctx, who.group, who.playerId, p?.display_name ?? 'A player');
}

/**
 * POST /api/sessions/:id/still-in { startsAt }: "Still in" on the "time changed" notice. Records that this player
 * agreed to the game's current start time (shared/timeShift.ts). Changes no money and no seat. `startsAt` is the
 * time the notice showed: if the organizer moved the game again in between, nothing is saved and the screen looks again.
 */
export async function playerStillIn(ctx: Ctx, body: Record<string, unknown>) {
  const who = await actingOn(ctx);
  const shown = v.isoTime(body.startsAt, 'startsAt');
  if (who.session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (ctx.nowMs >= Date.parse(who.session.starts_at)) throw new HttpError(409, 'session_started', 'This game already started.');
  if (!shown || Date.parse(shown) !== Date.parse(who.session.starts_at)) throw new HttpError(409, 'time_changed', 'The time changed again. Look at the new time.');
  const seat = await ctx.db
    .prepare("SELECT time_confirmed FROM session_players WHERE session_id = ? AND player_id = ? AND status = 'confirmed'")
    .bind(who.session.id, who.playerId)
    .first<{ time_confirmed: string | null }>();
  if (!seat) throw new HttpError(409, 'not_in_session', "You’re not in this game.");
  // Only if nothing changed the answer in between (a second tap or another phone): then this one has nothing to add.
  const res = await ctx.db
    .prepare("UPDATE session_players SET time_confirmed = ? WHERE session_id = ? AND player_id = ? AND status = 'confirmed' AND time_confirmed IS ?")
    .bind(agreedValue(who.session.starts_at, ctx.nowIso, seat.time_confirmed), who.session.id, who.playerId, seat.time_confirmed)
    .run();
  if (!res.meta.changes) {
    const now = await ctx.db.prepare("SELECT time_confirmed FROM session_players WHERE session_id = ? AND player_id = ? AND status = 'confirmed'").bind(who.session.id, who.playerId).first<{ time_confirmed: string | null }>();
    if (!now) throw new HttpError(409, 'not_in_session', "You’re not in this game.");
    if (isWaitingOnTime(now.time_confirmed, who.session.starts_at)) throw new HttpError(409, 'try_again', 'That did not work. Try again.');
    return { result: 'confirmed_time' };
  }
  await logAction(ctx, who, 'still_in', 'confirmed_time', { startsAt: who.session.starts_at });
  return { result: 'confirmed_time' };
}

export async function playerConfirm(ctx: Ctx) {
  const who = await actingOn(ctx);
  await confirmAttendance(ctx.db, who.session, who.playerId, ctx.nowMs);
  await logAction(ctx, who, 'check_in', 'confirmed_attendance');
  return { result: 'confirmed_attendance' };
}

export async function playerDecline(ctx: Ctx) {
  const who = await actingOn(ctx);
  await decline(ctx.db, who.session, who.playerId, ctx.nowMs);
  await logAction(ctx, who, 'decline', 'declined');
  return { result: 'declined' };
}

/**
 * Calendar file for one session. Needs no sign-in: it holds only the time
 * and place, and session ids are random.
 */
export async function sessionCalendarFile(ctx: Ctx): Promise<Response> {
  const id = v.id(ctx.params.id, 'session');
  const session = await ctx.db.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first<{
    id: string;
    group_id: string;
    starts_at: string;
    ends_at: string;
    venue_name: string | null;
  }>();
  if (!session) throw new HttpError(404, 'session_not_found', 'That game is gone. Look again.');
  const group = await ctx.db.prepare('SELECT timezone, venue_name, venue_address FROM groups WHERE id = ?').bind(session.group_id).first<{
    timezone: string;
    venue_name: string | null;
    venue_address: string | null;
  }>();
  const name = group?.venue_name || DEFAULT_VENUE_NAME;
  const location = group?.venue_address ? `${name}, ${group.venue_address}` : name;
  const body = sessionCalendar({
    id: session.id,
    startsAt: session.starts_at,
    endsAt: session.ends_at,
    location,
    nowIso: ctx.nowIso,
    timezone: group?.timezone,
    url: `${ctx.url.origin}/?s=${session.id}`,
  });
  const p = localParts(Date.parse(session.starts_at), group?.timezone ?? 'America/Detroit');
  const date = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="pickleball-${date}.ics"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
