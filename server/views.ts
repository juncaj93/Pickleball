import { shownCourt } from '../shared/court';
import type {
  AdminPlayer,
  AdminRosterEntry,
  AdminSessionView,
  EligibleSubstitute,
  PlayerSessionView,
  ShortGameInfo,
} from '../shared/api';
import { cardWindows, deadlineMs } from '../shared/cards';
import { isPaymentClaim, moneySeen, NO_SEAT_CREDIT, type SeatCredit } from '../shared/credit';
import { holidayFor } from '../shared/holidays';
import { courtSplit, flatAtFinalize } from '../shared/pricing';
import type { GroupSettings } from '../shared/settings';
import { countText, MAX_PLAYERS_LIMIT, openSpots } from '../shared/spots';
import { computeSessionState } from '../shared/status';
import {
  confirmedOf,
  courtCostOf,
  flatOf,
  type PlayerRow,
  priceOf,
  type RosterRow,
  pricesFor,
  type SessionRow,
  statusInput,

} from './repo';
import { bookingOpensMs } from '../shared/time';
import { agreedStart, isWaitingOnTime } from '../shared/timeShift';
import { inHeads, onlyOrganizerIn } from '../shared/autoIn';
import { guestIn, guestsInOf, guestsLateOf, guestsOf, guestsPayingOf, headCount, lateShortSpots, seatUnits, sharesPaid } from '../shared/guestSpot';
import { dropLeavesShort, FEE_KEPT, FEE_MIN_PLAYERS, feeSplitOf, lateFeeCutoffMs, lateFeeKind, lateFeePriceCents } from '../shared/lateFees';

/** Zip 172: `{ courts: 2 }` for a 2-court game (it seats 8: the price and the "2 courts" label), else nothing at all, so a 1-court game's view is exactly main's. */
export function courtsField(session: Pick<SessionRow, 'courts'>): { courts?: 2 } {
  return session.courts === 2 ? { courts: 2 } : {};
}

/** `{ shortGame }` for a game priced from its own game-length row ("Short games" on, a 1.5 hour game), else nothing at all. */
function shortGameOf(session: SessionRow, settings: GroupSettings): { shortGame?: ShortGameInfo } {
  const gp = priceOf(session, settings);
  return gp.special ? { shortGame: { minutes: gp.minutes, flatCents: gp.flatCents, courtCents: gp.courtCents } } : {};
}

/** The organizer pays the venue, so their own player screen carries no share, Pay, credit or "paid". */
const NO_MONEY = {
  shareCents: null,
  paymentStatus: 'not_applicable',
  selfPaid: false,
  oweCents: 0,
  creditCents: 0,
  dropCreditCents: 0,
  dropCashCents: 0,
  dropClaimCents: 0,
  paidEarlierCents: 0,
  paidWithCredit: false,
  useCreditCents: 0,
  creditBackCents: 0,
} as const;

export { NO_SEAT_CREDIT, type SeatCredit };

/** What a player sees. No phone numbers, and payment details only for their own row. */
export function playerSessionView(
  session: SessionRow,
  roster: RosterRow[],
  meId: string | null,
  nowMs: number,
  settings: GroupSettings,
  tz: string,
  /** The viewer is the organizer, who pays the venue: no share, Pay, credit or "paid" shows for them. */
  isOrganizer = false,
  /** This player's own credit: what they can spend now, whether any is left (or a refund request is open), and this seat's part of their pot. */
  pot: { usableCents: number; hasCredit?: boolean; seat: SeatCredit } = { usableCents: 0, seat: NO_SEAT_CREDIT },
  /** The LATE_FEES switch for this screen (server/lateFees.ts): the drop dialog and banner say what a late drop costs. */
  lateFees = false,
  /** Zip 204 "Deadline notes" for this screen (server/deadlineNote.ts): the card's note needs what a drop would cost. */
  deadlineNotes = false,
): PlayerSessionView {
  const confirmed = confirmedOf(roster);
  // No waitlist (Zip 113, for good). An old waitlisted row (none on live) reads as not in yet: their I'm in takes a seat like anyone's.
  const prices = pricesFor(session, roster, settings);
  const mine = meId ? roster.find((r) => r.player_id === meId && r.status !== 'waitlisted') : undefined;
  const started = nowMs >= Date.parse(session.starts_at);
  const canceled = session.status === 'canceled';
  const owes = !!mine && mine.status === 'confirmed' && mine.payment_status === 'unpaid' && prices.has(mine.player_id);
  const price = mine ? (prices.get(mine.player_id)?.cents ?? 0) : 0;
  const owe = owes ? Math.max(0, price - pot.seat.usedCents - pot.seat.cashCents) : 0;
  const paidNow = mine && mine.payment_status === 'paid' && !mine.refunded_at ? (mine.payment_amount_cents ?? 0) : 0;
  const claimed = !!mine && paidNow > 0 && !!mine.self_paid_at;
  // Late fees (shared/lateFees.ts): past 10:00 PM the night before with the switch on, a drop that leaves the game short keeps their
  // money on it (nothing comes back), and the dialog and banner say so.
  const feeCents = flatOf(session, settings);
  // Zip 42 "Guest spot": guests count like players, and a seat with its guest in pays (and drops) for two. No guest: as before.
  const heads = headCount(confirmed);
  const myUnits = mine ? seatUnits(mine) : 1;
  const inNow = !!mine && mine.status === 'confirmed' && !canceled;
  const lateWindow = lateFees && inNow && !started && nowMs >= lateFeeCutoffMs(session.starts_at, tz);
  // Nobody waits anymore (Zip 113), so nobody can take a dropped spot by themselves.
  const waitersLeft = 0;
  // Round 3 (Alex): a host and guest leaving owe only the spots the game is short: 4 minus everyone left, at most the spots they take.
  // A host who still owes a guest's spot removed late leaves 2 spots too (that one is already owed). No guest: exactly dropLeavesShort.
  // Zip 179: the same with up to 3 guests: `myHeads` people leave, `mySpots` spots are theirs (the ones already owed too).
  const myHeads = 1 + (mine ? guestsInOf(mine).length : 0);
  const mySpots = myHeads + (mine && mine.status === 'confirmed' ? guestsLateOf(mine).length : 0);
  // What all their seats leaving after the cutoff would do, whatever the time is now (Zip 204's note asks before the cutoff too).
  const shortIfDrop = inNow ? lateShortSpots(heads - myHeads + waitersLeft, mySpots, FEE_MIN_PLAYERS) : 0;
  const owesIfDrop = inNow && (mySpots === 1 ? dropLeavesShort(heads - (myUnits - 1), waitersLeft) : shortIfDrop > 0);
  const shortSpots = lateWindow ? shortIfDrop : 0;
  const dropOwes = lateWindow && owesIfDrop;
  const owedUnits = mySpots === 1 ? myUnits : Math.max(1, shortSpots);
  // What such a drop leaves them owing (or keeping on the game): the Drop out popup's sum and, before the cutoff, the card note's.
  const feeLeft = (units: number) => {
    if (isOrganizer) return { paid: false, feeCents: feeCents * units };
    const covered = paidNow > 0 ? paidNow : pot.seat.usedCents + pot.seat.cashCents;
    return covered > 0 && covered < feeCents * units ? { paid: false, feeCents: feeCents * units - covered } : { paid: covered > 0, feeCents: feeCents * units };
  };
  // Removing my guest alone (I stay) leaves the game below 4: the guest's share stays owed until someone takes the spot.
  const removeOwes = lateWindow && !isOrganizer && !!mine && guestIn(mine) && heads - 1 + waitersLeft < FEE_MIN_PLAYERS;
  const openFee = mine ? lateFeeKind(mine, session, isOrganizer) : null;
  const ownRow: PlayerSessionView['mine'] = mine
    ? {
        status: mine.status,
        attendanceConfirmed: !!mine.attendance_confirmed_at,
        // Zip 113: the old page's fields (see LEGACY_SESSION_FIELDS).
        waitlistPosition: null,
        promotion: null,
        shareCents: prices.get(mine.player_id)?.cents ?? null,
        paymentStatus: mine.payment_status,
        selfPaid: !!mine.self_paid_at,
        signupAt: mine.confirmed_at ?? mine.claimed_at,
        // Zip 49 (F-4): an I paid below what the seat costs now (the guest moved in after it) owes the rest; confirmed, the seat says so too.
        ...(claimed && !isOrganizer && guestIn(mine) && price > paidNow ? { oweCents: price - paidNow, claimCents: paidNow } : { oweCents: owe }),
        creditCents: mine.payment_status === 'unpaid' ? pot.seat.usedCents : 0,
        // What a drop out would give back right now (the same sums as seatMoneyBackStatements): credit used on the
        // seat goes back to the pot; cash paid toward it (and cash held against it) comes back as credit.
        // An unconfirmed "I paid" freezes the seat on a drop: nothing moves until the organizer confirms it (dropClaimCents).
        dropCreditCents: isOrganizer || claimed || dropOwes ? 0 : pot.seat.usedCents,
        dropCashCents: isOrganizer || claimed || dropOwes ? 0 : pot.seat.cashCents + Math.max(0, paidNow - pot.seat.usedCents - pot.seat.cashCents),
        dropClaimCents: isOrganizer || !claimed || dropOwes ? 0 : Math.max(paidNow, pot.seat.usedCents + pot.seat.cashCents),
        paidEarlierCents: mine.payment_status === 'unpaid' ? pot.seat.cashCents : 0,
        paidWithCredit: mine.payment_status === 'paid' && pot.seat.usedCents > 0 && pot.seat.usedCents >= (mine.payment_amount_cents ?? 0),
        useCreditCents: owes && !canceled ? Math.min(pot.usableCents, owe) : 0,
        // Once that credit is all spent the "Your $14 is now credit. Request refund" line would point at nothing, so it goes.
        creditBackCents: pot.hasCredit === false ? 0 : pot.seat.backCents,
        ...(lateWindow
          ? {
              lateDrop: {
                cancelByAt: new Date(lateFeeCutoffMs(session.starts_at, tz)).toISOString(),
                owes: dropOwes,
                // Zip 27 (A-02): a seat paid below the fee (the game was made longer after the payment) would owe only the rest: the dialog says
                // that ("you still owe $3"). Every other seat: exactly as before.
                // Zip 49 (F-3): the same for part credit on an unpaid seat ($3 credit: "You owe $11"), so the words match what stays owed.
                ...feeLeft(owedUnits),
                // Zip 42 round 3: only for a host with a guest: how many spots a drop would leave short (0 to 2), and whether removing the
                // guest alone would leave the game below 4.
                ...(mySpots > 1 ? { guestSpots: shortSpots, ...(guestIn(mine) ? { removeOwes } : {}) } : {}),
                // Zip 76 (review): a pair one spot short keeps one share; what the seat holds above it comes back at once (roster.ts pairBack).
                ...(mySpots > 1 && dropOwes && shortSpots < mySpots && !isOrganizer && !claimed
                  ? { pairBackCents: Math.max(0, (paidNow > 0 ? paidNow : pot.seat.usedCents + pot.seat.cashCents) - feeCents * shortSpots) }
                  : {}),
              },
            }
          : {}),
        // Zip 204: only for a game still on, while a late drop costs something (late fees on). Never for the organizer (NO_MONEY below).
        ...(deadlineNotes && lateFees && inNow && !isOrganizer && !session.finalized_at && nowMs < Date.parse(session.ends_at)
          ? {
              deadline: {
                cutoffAt: new Date(lateFeeCutoffMs(session.starts_at, tz)).toISOString(),
                dropCents: owesIfDrop ? feeLeft(mySpots === 1 ? myUnits : Math.max(1, shortIfDrop)).feeCents : 0,
                joinedLate: Date.parse(mine.confirmed_at ?? mine.claimed_at) >= lateFeeCutoffMs(session.starts_at, tz),
              },
            }
          : {}),
        // A late cancel with the fee split owes the split price (shared/lateFees.ts); every other fee the flat price.
        lateFee: openFee
          ? {
              kind: openFee,
              oweCents: mine.payment_status === 'unpaid' ? Math.max(0, lateFeePriceCents(openFee, session, feeCents) * myUnits - pot.seat.usedCents - pot.seat.cashCents) : 0,
              ...(openFee === 'canceled_late' && feeSplitOf(session) ? { priceCents: feeSplitOf(session)!.priceCents } : {}),
            }
          : null,
        ...(() => {
          // Round 3: a guest removed late whose spot is still owed ("Sam's spot: you owe $14 unless someone takes it").
          // Zip 179: a list of each. `guest` and `guestOwed` (the first one, as before) stay for a page opened before this version.
          const ins = guestsInOf(mine).map((g) => ({ name: g.name, status: 'confirmed' as const, shareCents: feeCents }));
          const owed = mine.status === 'confirmed' && !canceled ? guestsLateOf(mine).map((g) => ({ name: g.name, cents: feeCents, paid: mine.payment_status === 'paid' && !mine.refunded_at })) : [];
          return { ...(ins.length ? { guest: ins[0], guests: ins } : {}), ...(owed.length ? { ...(ins.length ? {} : { guestOwed: owed[0] }), guestsOwed: owed } : {}) };
        })(),
      }
    : null;
  return {
    id: session.id,
    startsAt: session.starts_at,
    endsAt: session.ends_at,
    canceled,
    cancelReason: canceled ? session.cancel_reason : null,
    started,
    // Zip 86: no court Waitlist: an old 'unavailable' / 'waitlist' row reads as Not booked (shared/court.ts shownCourt).
    bookingStatus: shownCourt(session.booking_status, session.court_state).bookingStatus,
    venueName: session.venue_name,
    confirmed: confirmed.flatMap((r) => [
      { name: r.display_name, attendanceConfirmed: !!r.attendance_confirmed_at },
      ...guestsInOf(r).map((g) => ({ name: g.name, attendanceConfirmed: !!r.attendance_confirmed_at, guestOf: r.display_name })),
    ]),
    openSpots: canceled || started ? 0 : openSpots(heads, MAX_PLAYERS_LIMIT),
    countText: countText(inHeads(confirmed), Number.POSITIVE_INFINITY),
    // Zip 113 (fresh review): a phone with the app open across the deploy still runs the old page, which reads these three without a guard
    // (an unbooked game would crash on waitlist.slice). Always the same harmless values; remove a release or two after Zip 113 is live.
    ...LEGACY_SESSION_FIELDS,
    // Zip 76 (the 🎾75 audit): a game at the database's limit (12) shows "Full" instead of an I'm in that always fails.
    ...(heads >= MAX_PLAYERS_LIMIT && !canceled && !started ? { atLimit: true } : {}),
    holiday: holidayFor(session.starts_at, tz),
    courtState: shownCourt(session.booking_status, session.court_state).courtState,
    extra: !!session.is_extra,
    // Zip 199: a canceled game shows only "Canceled" and its reason. The comment stays saved and comes back with the game.
    note: canceled ? null : session.note,
    bookingOpen: nowMs >= bookingOpensMs(session.starts_at, settings.bookingLeadDays, tz),
    bookingOpensAt: new Date(bookingOpensMs(session.starts_at, settings.bookingLeadDays, tz)).toISOString(),
    past: nowMs >= Date.parse(session.ends_at),
    finalized: session.finalized_at ? { playedCount: session.final_played_count ?? 0, priceCents: session.final_price_cents ?? feeCents } : null,
    ...shortGameOf(session, settings),
    ...courtsField(session),
    // With LATE_FEES on, one clock: 10:00 PM the night before (the late-drop rule uses the same one).
    dropCutoffAt: new Date(lateFees ? lateFeeCutoffMs(session.starts_at, tz) : deadlineMs({ startsAt: session.starts_at, cancellationDeadlineAt: session.cancellation_deadline_at }, settings)).toISOString(),
    confirmationOpen:
      !canceled && !started && nowMs >= Date.parse(session.starts_at) - settings.checkInHours * 3600_000,
    mine: ownRow && isOrganizer ? { ...ownRow, ...NO_MONEY, lateFee: null } : ownRow,
    // Only a player who is in, on a game still ahead: never the organizer (confirmed automatically), a dropped
    // player or a real standby seat.
    timeAsk:
      mine && !isOrganizer && mine.status === 'confirmed' && !canceled && !started && !session.finalized_at && isWaitingOnTime(mine.time_confirmed, session.starts_at)
        ? { wasStartsAt: agreedStart(mine.time_confirmed)! }
        : null,
  };
}

export function adminPlayerView(p: PlayerRow): AdminPlayer {
  return {
    id: p.id,
    name: p.display_name,
    phone: p.phone_number,
    isRegular: !!p.is_regular,
    isActive: !!p.is_active,
    canReceiveSubstituteInvites: !!p.can_receive_substitute_invites,
    sortOrder: p.sort_order,
    isNew: !!p.is_new,
    venmo: p.venmo_handle,
    // Zip 160: the Players sheet's PAYMENT switch (migration 0036).
    paysAnotherWay: Number(p.pays_another_way) === 1,
    lateDrops: 0,
    played: 0,
  };
}

/**
 * Zip 113 (fresh review): fields of the old waitlist that a page still open across the deploy reads without a guard. They never change
 * (nobody waits, nothing is full, I'm in is always "in"). Remove a release or two after Zip 113 is live.
 */
export const LEGACY_SESSION_FIELDS = { waitlist: [] as [], full: false as const, joinAs: 'in' as const };

/** Regulars first, then everyone else (no waitlist since Zip 113). */
export function eligibleSubstitutes(roster: RosterRow[], players: PlayerRow[]): EligibleSubstitute[] {
  const inSession = new Set(roster.filter((r) => r.status === 'confirmed').map((r) => r.player_id));
  return players
    .filter((p) => p.is_active && p.can_receive_substitute_invites && !inSession.has(p.id))
    .sort((a, b) => b.is_regular - a.is_regular || a.sort_order - b.sort_order)
    .map((p) => ({ playerId: p.id, name: p.display_name, phone: p.phone_number, source: p.is_regular ? 'regular' : 'substitute' }));
}

export function adminSessionView(
  session: SessionRow,
  roster: RosterRow[],
  players: PlayerRow[],
  nowMs: number,
  settings: GroupSettings,
  tz: string,
  /** The organizer's player id: they pay the venue, so they have no share and are never counted as owing. */
  organizerId: string | null = null,
  /** The credit pot's part of a seat: credit used on it, and money that came back from it. */
  potFor: (row: RosterRow) => SeatCredit = () => NO_SEAT_CREDIT,
  /** A canceled game the venue still charged for. */
  chargedCents: number | null = null,
  /** Who blocks a reopen: credit from this game already used or refunded, or held by a pending refund request. */
  reopen: { spent: string[]; requested: string[] } = { spent: [], requested: [] },
  /** Zip 121b only-me rule (shared/autoIn.ts): the organizer's id while auto-in is on (his seat alone counts as nobody in), else null. */
  soloId: string | null = null,
): AdminSessionView {
  const confirmed = confirmedOf(roster);
  const prices = pricesFor(session, roster, settings);
  const solo = onlyOrganizerIn(roster, soloId);
  const state = computeSessionState(statusInput(session, roster), nowMs, settings, tz);
  const order = new Map<string, number>();
  confirmed.forEach((r, i) => order.set(r.id, i));
  const over = nowMs >= Date.parse(session.ends_at);

  const entries: AdminRosterEntry[] = [...roster]
    .sort((a, b) => (order.get(a.id) ?? 1000) - (order.get(b.id) ?? 1000) || a.claim_seq - b.claim_seq)
    .map((r) => {
      const me = r.player_id === organizerId;
      const seat = me ? NO_SEAT_CREDIT : potFor(r);
      const share = me ? null : (prices.get(r.player_id)?.cents ?? null);
      // An open late fee (shared/lateFees.ts) owes like a seat that is in, also on a seat that left or a game canceled late.
      const fee = lateFeeKind(r, session, me);
      const owes = !me && (r.status === 'confirmed' || fee) && r.payment_status === 'unpaid' && share !== null ? Math.max(0, share - seat.usedCents - seat.cashCents) : 0;
      return {
        playerId: r.player_id,
        name: r.display_name,
        phone: r.phone_number,
        status: r.status,
        claimedAt: r.claimed_at,
        confirmedAt: r.confirmed_at,
        attendanceConfirmedAt: r.attendance_confirmed_at,
        paymentStatus: r.payment_status,
        selfPaid: !!r.self_paid_at,
        paidAt: r.paid_at,
        paymentAmountCents: r.payment_amount_cents,
        shareCents: share,
        owesCents: owes,
        creditCents: seat.usedCents,
        paidEarlierCents: r.payment_status === 'unpaid' ? seat.cashCents : 0,
        creditBackCents: seat.backCents,
        creditBackReason: seat.backReason,
        // Zip 49: "$14 back" on a late drop's row after its $28 I paid was confirmed (only when there is some).
        ...(seat.trimBackCents ? { trimBackCents: seat.trimBackCents } : {}),
        // What Remove would give back right now (the same sums as a drop; a claim moves nothing).
        ...(() => {
          const paidNow = r.payment_status === 'paid' && !r.refunded_at ? (r.payment_amount_cents ?? 0) : 0;
          const claimed = paidNow > 0 && !!r.self_paid_at;
          return {
            dropCreditCents: me || claimed ? 0 : seat.usedCents,
            dropCashCents: me || claimed ? 0 : seat.cashCents + Math.max(0, paidNow - seat.usedCents - seat.cashCents),
            dropClaimCents: me || !claimed ? 0 : Math.max(0, paidNow - seat.usedCents - seat.cashCents),
          };
        })(),
        moneySeen: moneySeen({
          paymentStatus: r.payment_status,
          paymentAmountCents: r.payment_amount_cents,
          refunded: !!r.refunded_at,
          selfPaid: !!r.self_paid_at,
          creditCents: seat.usedCents,
          cashCents: seat.cashCents,
          priceCents: share,
          finalizedAt: session.finalized_at ?? null,
        }),
        played: r.played === null || r.played === undefined ? null : r.status === 'withdrawn' ? null : r.played === 1,
        // The organizer's own late drop: owed until cleared, never "paid" (their seat's payment is the court payment).
        lateFee: fee
          ? me
            ? { kind: fee, paid: false, oweCents: flatOf(session, settings) * seatUnits(r) }
            : { kind: fee, paid: r.payment_status === 'paid' && !r.refunded_at, oweCents: owes }
          : null,
        isOrganizer: me,
        // Zip 113: an old organizer page open across the deploy reads these (see LEGACY_SESSION_FIELDS).
        waitlistPosition: null,
        promotionReason: null,
        promotionNotifiedAt: null,
        ...(() => {
          const on = guestsOf(r).filter((g) => (g.late ? guestsLateOf(r) : guestsInOf(r)).some((x) => x.name === g.name));
          if (!on.length) return {};
          // Round 2: each person's own paid line (the money is still one record on this seat). Zip 179: up to 3 guests.
          const people = guestsPayingOf(r);
          const p = share !== null ? seatPeople(r, share, me ? NO_SEAT_CREDIT : potFor(r)) : null;
          const guests = on.map((g) => {
            const mine = p?.guests[people.findIndex((x) => x.name === g.name)];
            return {
              name: g.name,
              status: g.late ? ('late' as const) : ('confirmed' as const),
              ...(p && mine ? { shareCents: p.shareCents, paid: mine.paid, owesCents: mine.owesCents } : {}),
              ...(!g.late && session.finalized_at && r.played === 1 ? { played: !g.out } : {}),
              ...(g.after ? { after: true as const } : {}),
            };
          });
          const one = guests.find((g) => g.status === 'confirmed') ?? guests[0];
          return {
            guests,
            ...(p ? { hostShare: { shareCents: p.shareCents, paid: p.host, owesCents: p.hostOwesCents } } : {}),
            // Zip 49 (review): how many people's shares the seat's price is for right now (1 once every guest is off it).
            units: seatUnits(r),
            // The one-guest shape of before, for an organizer page opened before Zip 179 (it shows the first guest).
            guest: {
              name: one.name,
              status: one.status,
              ...(p && one.owesCents !== undefined ? { shareCents: p.shareCents, paid: one.paid, hostPaid: p.host, hostOwesCents: p.hostOwesCents, guestOwesCents: one.owesCents } : {}),
              ...(one.played !== undefined ? { played: one.played } : {}),
              units: seatUnits(r),
            },
          };
        })(),
        promotedAt: r.status === 'confirmed' ? r.promoted_at : null,
        refundedAt: r.payment_status === 'paid' ? r.refunded_at : null,
        lateDropAt: r.status === 'withdrawn' ? r.late_drop_at : null,
        lateDropDoneAt: r.status === 'withdrawn' ? r.late_drop_done_at : null,

      };
    });

  // Other players only: the organizer pays the venue and is never counted as owing.
  const others = confirmed.filter((r) => r.player_id !== organizerId);
  // Seats that pay: everyone in a game that is on, plus open late fees (a late drop, a no-show, a late cancel the venue charged).
  const feeRows = roster.filter((r) => r.player_id !== organizerId && lateFeeKind(r, session));
  const payers = [...(session.status !== 'canceled' ? others.filter((r) => prices.has(r.player_id) && !lateFeeKind(r, session)) : []), ...feeRows];
  // Round 2 (Alex): "x of y paid" counts people: a host and the guest each count, each with their own paid share. No guest: seats, as before.
  const peopleOf = (r: RosterRow) => (prices.has(r.player_id) ? seatPeople(r, prices.get(r.player_id)!.cents, potFor(r)) : null);
  let payable = 0;
  let paidCount = 0;
  for (const r of payers) {
    const p = peopleOf(r);
    payable += 1 + (p?.guests.length ?? 0);
    paidCount += p ? Number(p.host) + p.guests.filter((g) => g.paid).length : r.payment_status === 'paid' ? 1 : 0;
  }
  const feeKept = session.status === 'canceled' && session.canceled_by === FEE_KEPT;

  // The organizer's court row: the full court cost, what the other players
  // cover (what they owe before finalizing, what the group kept after), and
  // whether the venue has been paid.
  const myRow = organizerId ? roster.find((r) => r.player_id === organizerId) : undefined;
  // Zip 121b only-me rule: his seat alone is nobody in, so an unbooked game with only him has no court row (not a money game).
  const hasCourt = (session.status !== 'canceled' || feeKept) && (session.booking_status === 'booked' || (confirmed.length > 0 && !solo));
  const courtCost = courtCostOf(session, settings);
  const split = courtSplit(
    courtCost,
    roster
      .filter((r) => r.player_id !== organizerId)
      .map((r) => {
        const seat = potFor(r);
        const fee = lateFeeKind(r, session);
        // An open late fee still owed: its whole price.
        if (fee && r.payment_status === 'unpaid') return prices.get(r.player_id)?.cents ?? 0;
        // A claim (unconfirmed "I paid" on a seat that left) is not money the players cover.
        if (!fee && isPaymentClaim({ status: r.status, paymentStatus: r.payment_status, selfPaid: !!r.self_paid_at, refundedAt: r.refunded_at, played: session.finalized_at && r.played === 0 ? false : null }, session.status === 'canceled')) return 0;
        if (r.payment_status === 'paid' && !r.refunded_at) return (r.payment_amount_cents ?? 0) - seat.backCents;
        // An unpaid seat: its whole price (what they still owe, plus credit and cash already put on it).
        if (r.status === 'confirmed' && r.payment_status === 'unpaid') return prices.get(r.player_id)?.cents ?? 0;
        return 0;
      }),
  );
  const gp = priceOf(session, settings);
  const paidByPlayed = roster.filter((r) => r.player_id !== organizerId && r.played === 1 && r.payment_status === 'paid' && !r.refunded_at).map((r) => r.payment_amount_cents ?? 0);
  const finalized = session.finalized_at
    ? {
        at: session.finalized_at,
        playedCount: session.final_played_count ?? 0,
        priceCents: session.final_price_cents ?? gp.flatCents,
        creditBackCents: roster.filter((r) => r.player_id !== organizerId).reduce((sum, r) => sum + potFor(r).finalizedBackCents, 0),
        // A 1.5 hour game ("Short games" on) is not priced floor(4 x flat / N), so with no payment to go on its flat price is its row's.
        flatCents:
          gp.special && !paidByPlayed.some((c) => c > 0)
            ? gp.flatCents
            : flatAtFinalize(paidByPlayed, gp.flatCents, session.final_played_count ?? 0, session.final_price_cents ?? gp.flatCents, gp.courts),
      }
    : null;

  return {
    id: session.id,
    startsAt: session.starts_at,
    endsAt: session.ends_at,
    status: session.status,
    // Zip 86: no court Waitlist: an old 'unavailable' / 'waitlist' row reads as Not booked (shared/court.ts shownCourt).
    bookingStatus: shownCourt(session.booking_status, session.court_state).bookingStatus,
    venueName: session.venue_name,
    venueBookingUrl: session.venue_booking_url,
    reservationReference: session.reservation_reference,
    cancellationDeadlineAt: session.cancellation_deadline_at,
    adminDecision: session.admin_decision,
    decisionAt: session.decision_at,
    canceledAt: session.canceled_at,
    canceledBy: session.canceled_by,
    feeSplit: feeSplitOf(session),
    ...shortGameOf(session, settings),
    ...courtsField(session),
    cancelReason: session.status === 'canceled' ? session.cancel_reason : null,
    state,
    roster: entries,
    confirmedCount: inHeads(confirmed),
    ...(solo ? { soloOrganizer: true as const } : {}),
    waitlistCount: 0, // Zip 113: an old organizer page reads it (see LEGACY_SESSION_FIELDS)
    paidCount,
    payableCount: payable,
    court: hasCourt
      ? { costCents: courtCost, typicalCost: session.court_cost_cents === null, ...split, paid: myRow?.payment_status === 'paid', paidAt: myRow?.payment_status === 'paid' ? myRow.paid_at : null }
      : null,
    courtCostCents: session.court_cost_cents,
    chargedCents,
    courtState: shownCourt(session.booking_status, session.court_state).courtState,
    plannedStartsAt: session.planned_starts_at,
    moved: !!session.planned_starts_at && session.planned_starts_at !== session.starts_at,
    extra: !!session.is_extra,
    note: session.status === 'canceled' ? null : session.note,
    bookingOpensAt: new Date(bookingOpensMs(session.starts_at, settings.bookingLeadDays, tz)).toISOString(),
    shownEarly: !!session.shown_early,
    holiday: holidayFor(session.starts_at, tz),
    holidayHoursOk: !!session.holiday_hours_ok_at,
    cards: cardWindows(
      {
        startsAt: session.starts_at,
        cancellationDeadlineAt: session.cancellation_deadline_at,
        canceled: session.status === 'canceled',
        dayBeforeDone: !!session.day_before_done_at,
        lastCallDone: !!session.last_call_done_at,
      },
      nowMs,
      settings,
    ),
    finalized,
    needsFinalize: session.status !== 'canceled' && !session.finalized_at && over && roster.some((r) => (r.status === 'confirmed' && !solo) || (r.payment_status === 'paid' && !r.refunded_at && r.player_id !== organizerId)),
    reopenBlockedBy: reopen.spent,
    reopenRequestedBy: reopen.requested,
    eligibleSubstitutes: state.flags.openSpots > 0 ? eligibleSubstitutes(roster, players) : [],
    timeCheck: timeCheckOf(session, confirmed, organizerId, nowMs),
  };
}

/** Zip 42 round 2: which of the people on a seat are paid. A paid seat (an I paid too) counts all; an unpaid one splits what it holds. */
function seatPeople(r: RosterRow, priceCents: number, seat: SeatCredit): ReturnType<typeof sharesPaid> | null {
  const guests = guestsPayingOf(r);
  if (!guests.length) return null;
  const paid = r.payment_status === 'paid' && !r.refunded_at;
  // Zip 49 (F-4): an I paid for less than the seat costs now (a guest came after it): it covers that many people, the others still owe.
  const covered = !paid ? seat.usedCents + seat.cashCents : r.self_paid_at ? Math.min(priceCents, r.payment_amount_cents ?? 0) : priceCents;
  return sharesPaid(covered, priceCents, guests);
}

/**
 * "Confirmed 2 of 3 · Waiting on Dan" for a game whose start time changed after someone in had agreed to one.
 * Everyone in counts, the organizer as confirmed. Null when nobody in was there for a change (or the game is over).
 */
export function timeCheckOf(session: SessionRow, confirmed: RosterRow[], organizerId: string | null, nowMs: number): AdminSessionView['timeCheck'] {
  if (session.status === 'canceled' || session.finalized_at || nowMs >= Date.parse(session.starts_at)) return null;
  const others = confirmed.filter((r) => r.player_id !== organizerId);
  if (!others.some((r) => agreedStart(r.time_confirmed) !== null)) return null;
  const waiting = others.filter((r) => isWaitingOnTime(r.time_confirmed, session.starts_at));
  return {
    confirmedCount: confirmed.length - waiting.length,
    inCount: confirmed.length,
    waiting: waiting.map((r) => ({ playerId: r.player_id, name: r.display_name, phone: r.phone_number, wasStartsAt: agreedStart(r.time_confirmed)! })),
  };
}
