// History > Activity: each log entry as one plain sentence, like
// "Ryan said I'm in for Tue, Nov 3" or "Robin marked Ryan paid for Tue, Nov 3".
import { claimViaOf, claimViaWords } from './payCheck';
import type { ActivityEntry } from './api';
import { formatPrice } from './money';
import { formatShortDate, formatTime } from './time';

/**
 * Was this done by someone other than the organizer? A player's own tap (their name), or anything else that is not the
 * organizer ("organizer" and "organizer as Ryan" are both the organizer's own hands). Admin screens round 2 highlights these.
 */
export function doneByOthers(e: Pick<ActivityEntry, 'actorLabel'> & { details?: Record<string, unknown> }): boolean {
  if (e.details?.organizer === true) return false; // the organizer's own I'm in / Out is logged under their real name
  return !/^organizer( as .+)?$/.test(e.actorLabel);
}

/**
 * The sentence for one entry. `organizer` is the organizer's name (from Settings), or "Organizer".
 * `opts.names` (Money page rework): finds a player's name from their id when the entry itself did not keep one, so a line says who
 * it was about instead of "someone"; it also words the few actions that used to read as a bare action name.
 */
export function activityText(e: ActivityEntry, tz: string, organizer: string, opts: { names?: (playerId: string) => string | null } = {}): string {
  const auto = num(e.details.autoCreditCents);
  const text = lineText(e, tz, organizer, opts) + (auto > 0 ? ` · auto ${formatPrice(auto)} credit` : '');
  // Zip 30 "Acting for others": the server adds `from` only while the switch is on, and only to a tap made for someone else.
  return typeof e.from === 'string' && e.from ? `${text} (${e.from})` : text;
}

function lineText(e: ActivityEntry, tz: string, organizer: string, opts: { names?: (playerId: string) => string | null }): string {
  const d = e.details;
  const known = opts.names && typeof d.playerId === 'string' ? opts.names(d.playerId) : null;
  const player = typeof d.player === 'string' ? d.player : typeof d.name === 'string' ? d.name : (known ?? 'someone');
  const day = e.sessionStartsAt ? formatShortDate(e.sessionStartsAt, tz) : null;
  const forDay = day ? ` for ${day}` : '';
  const ofDay = day ? ` of ${day}` : '';
  const late = d.late === true ? ' (late drop)' : '';
  const via = d.via === 'link' ? ' from a texted link' : '';

  // What a player did, in their own words.
  const playerDid = (who: string): string | null => {
    switch (e.action.replace(/^(player|as_player)_/, '')) {
      case 'join':
        if (d.result === 'waitlisted') return `${who} joined the waitlist${forDay}`;
        if (d.result === 'standby') return `${who} joined standby${forDay}`;
        return `${who} said I’m in${forDay}`;
      case 'withdraw':
        return `${who} dropped out${ofDay}${late}${via}`;
      case 'check_in':
        return `${who} confirmed they’re coming${forDay}${via}`;
      case 'decline':
        return `${who} said no${forDay}`;
      case 'claim':
        return `${who} took the open spot${forDay}${via}`;
      default:
        return null;
    }
  };
  const act = /^(as_)?player_(join|withdraw|check_in|decline|claim)$/.exec(e.action);
  if (act) return playerDid(act[1] ? `${organizer} (as ${player})` : player) as string;

  const who = organizer;
  const changes = d as Record<string, { to?: unknown } | undefined>;
  switch (e.action) {
    case 'player_self_paid':
    case 'player_self_unpaid': {
      const by = e.actorLabel.startsWith('organizer as') ? `${organizer} (as ${player})` : player;
      // Zip 160: an I paid sent by Open Venmo or Copy Venmo on the Pay sheet: "Ryan paid $14 (Open Venmo) for Tue, Dec 15".
      const tap = e.action === 'player_self_paid' ? claimViaOf(d.payTap) : null;
      if (tap) return `${by} paid ${cents(typeof d.cashCents === 'number' ? d.cashCents : d.amountCents)} (${claimViaWords(tap)})${forDay}`;
      return e.action === 'player_self_paid' ? `${by} marked their payment paid${forDay}` : `${by} unmarked their payment${forDay}`;
    }
    case 'player_self_added':
      return `${player} added their own name`;
    case 'marked_paid': {
      // Zip 159: done by a Venmo email (server/venmoAutoPaid.ts), not by the organizer's own tap.
      const by = d.venmo === true ? 'Venmo email' : who;
      return d.confirmed ? `${by} confirmed ${player}’s payment${forDay}` : `${by} marked ${player} paid${forDay}`;
    }
    case 'marked_unpaid':
      return d.previousAmountCents === undefined && typeof d.creditReturnedCents === 'number'
        ? `${who} took ${player}’s ${formatPrice(d.creditReturnedCents)} credit off the game${forDay}`
        : `${who} marked ${player} unpaid${forDay}`;
    case 'court_paid':
      return `${who} marked the court paid${forDay}`;
    case 'court_unpaid':
      return `${who} marked the court as not paid yet${forDay}`;
    case 'refund_marked':
      return `${who} paid ${player} back${forDay}`;
    case 'refund_cleared':
      return `${who} undid paying ${player} back${forDay}`;
    case 'court_booked':
      return `${who} booked${day ? ` ${day}` : ' a court'}`;
    // Zip 86 round 2 (Alex): no court Waitlist. Old History lines read as what the game is now: booked, or not booked.
    case 'court_opened':
      return `${who} booked${day ? ` ${day}` : ' a court'}`;
    case 'court_waitlist':
      return `${who} marked the court not booked${forDay}`;
    case 'court_not_opened':
      return `${who} marked the court didn’t open${forDay}`;
    case 'court_not_booked':
      return `${who} marked the court not booked${forDay}`;
    case 'booking_updated':
      if (changes.booking_status?.to === 'booked') return `${who} booked${day ? ` ${day}` : ' a court'}`;
      return `${who} edited a booking${forDay}`;
    case 'session_added':
      return `${who} added a game${forDay}`;
    case 'session_canceled':
      return `${who} canceled${day ? ` ${day}` : ' a game'}${d.feeKept === true ? (splitOf(d) ? ` (venue did not waive the fee: ${splitOf(d)!.count} were in, everyone in owes ${formatPrice(splitOf(d)!.priceCents)})` : ' (venue did not waive the fee: everyone in still owes)') : d.venueWaived === true ? ' (venue waived the fee)' : typeof d.chargedCents === 'number' && d.chargedCents > 0 ? ` (venue charged ${formatPrice(d.chargedCents)})` : ''}`;
    case 'session_reopened':
      return `${who} reopened${day ? ` ${day}` : ' a game'}`;
    case 'session_rescheduled':
      // Zip 193: the calendar read fixed the time by itself (the same day, so the two times say it).
      if (d.source === 'courtreserve' && typeof d.from === 'string' && typeof d.to === 'string') return `Time fixed${forDay} to match CourtReserve: ${formatTime(d.from, tz)} to ${formatTime(d.to, tz)}`;
      return `${who} moved a game${typeof d.from === 'string' ? ` from ${formatShortDate(d.from, tz)}` : ''}${typeof d.to === 'string' ? ` to ${formatShortDate(d.to, tz)}` : ''}`;
    case 'session_shown_early':
      return `${who} showed${day ? ` ${day}` : ' a game'} before the first game date`;
    case 'session_hidden_again':
      return `${who} hid${day ? ` ${day}` : ' a game'} again`;
    case 'holiday_hours_confirmed':
      return d.source === 'courtreserve' ? `Venue hours confirmed${forDay}: a court is booked that day` : `${who} confirmed venue hours${forDay}`;
    case 'holiday_hours_unconfirmed':
      return `${who} undid venue hours${forDay}`;
    // Zip 81: Settings > Schedule > Special venue hours ("Thanksgiving, Thu Nov 26 · 8 AM to noon").
    case 'venue_hours_added':
      return `${who} added special venue hours: ${typeof d.entry === 'string' ? d.entry : 'an entry'}${typeof d.when === 'string' ? `, ${d.when}` : ''}`;
    case 'venue_hours_changed':
      return `${who} changed special venue hours: ${typeof d.entry === 'string' ? d.entry : 'an entry'}${typeof d.when === 'string' ? `, ${d.when}` : ''}`;
    case 'venue_hours_removed':
      return `${who} removed special venue hours: ${typeof d.entry === 'string' ? d.entry : 'an entry'}`;
    case 'venue_hours_normal':
      return `${who} changed the normal venue hours${typeof d.when === 'string' ? ` to ${d.when}` : ''}`;
    case 'decision_keep':
      return `${who} kept${day ? ` ${day}` : ' a game'} as is`;
    case 'decision_try_fill':
      return `${who} chose to fill${day ? ` ${day}` : ' a game'}`;
    case 'session_finalized':
      // Zip 188: `auto`, done by the clock at noon (server/autoFinalize.ts), not by the organizer's own tap.
      return `${d.auto === true ? `${day ?? 'A game'} finalized automatically` : `${who} finalized${day ? ` ${day}` : ' a game'}`}${typeof d.played === 'number' ? `: ${d.played} played` : ''}${typeof d.priceCents === 'number' ? `, ${formatPrice(d.priceCents)} each` : ''}`;
    case 'finalize_reopened':
      return `${who} reopened the finalize${forDay}`;
    case 'credit_back':
      return `${player} got ${typeof d.amountCents === 'number' ? formatPrice(d.amountCents) : 'money'} back as credit${forDay}${d.reason === 'dropped' ? ' (dropped out)' : d.reason === 'canceled' ? (d.split === true ? ' (canceled late, fee split)' : ' (canceled)') : d.reason === 'not_played' ? ' (did not play)' : d.reason === 'guest_removed' ? ' (guest removed)' : ''}`;
    case 'refund_requested':
      return typeof d.amountCents === 'number' ? `${player} asked to cash out ${formatPrice(d.amountCents)}` : `${player} asked to cash out credit`;
    case 'refund_request_canceled':
      return `${player} took back their cash out request`;
    case 'refund_request_declined':
      return `${who} put off ${player}’s cash out request`;
    case 'late_drop_done':
      return opts.names && player !== 'someone' ? `${who} handled ${player}’s late drop${forDay}` : `${who} handled a late drop${forDay}`;
    case 'roster_confirm':
      return `${who} gave ${player} a spot${forDay}`;
    case 'roster_waitlist':
      return `${who} moved ${player} to the waitlist${forDay}`;
    case 'roster_withdraw':
      return `${who} took ${player} out${ofDay}`;
    case 'roster_confirm_attendance':
      return `${who} marked ${player} as coming${forDay}`;
    case 'credit_cleared':
      return `${who} cleared ${player}’s credit`;
    case 'credit_kept':
      return `${who} kept ${player}’s payment as credit${forDay}`;
    case 'credit_kept_undone':
      return `${who} undid keeping ${player}’s payment as credit${forDay}`;
    case 'credit_used':
      return `${typeof d.amountCents === 'number' ? `${player} used ${formatPrice(d.amountCents)} credit${forDay}` : `${player} used credit${forDay}`}${d.auto === true ? (d.placed === true ? ' (automatic)' : ' (automatic at sign-up)') : ''}`;
    case 'cash_out_used':
      return `${player} put ${typeof d.fromRequestCents === 'number' ? formatPrice(d.fromRequestCents) : 'part'} of their cash out request toward the game${forDay}`;
    case 'credit_undone':
      return `${player} took back the credit they used${forDay}`;
    case 'credit_refund_marked':
      return `${who} paid ${player}’s credit back`;
    case 'credit_refund_undone':
      return `${who} undid paying ${player}’s credit back`;
    case 'player_added':
      return `${who} added ${player}`;
    case 'player_updated':
      return `${who} edited ${player}`;
    case 'player_hidden':
      return `${who} hid ${player} from the name list`;
    case 'player_deleted':
      return `${who} removed ${player}`;
    case 'settings_updated':
      return `${who} changed settings`;
    case 'pin_changed':
      return `${who} changed the PIN`;
    case 'player_link_rotated':
      return `${who} replaced the player link`;
    case 'session_note_changed':
      return `${who} changed the label${forDay}${typeof d.to === 'string' ? ` to "${d.to}"` : ' (cleared it)'}`;
    case 'session_hidden_from_players':
      return `${who} removed${day ? ` ${day}` : ' a canceled game'} from the player screen`;
    case 'session_shown_to_players':
      return `${who} showed${day ? ` ${day}` : ' a canceled game'} on the player screen again`;
    case 'pay_note_on':
      return `${who} switched the “No Venmo?” note on`;
    case 'pay_note_off':
      return `${who} switched the “No Venmo?” note off`;
    case 'credit_adjusted': {
      const delta = typeof d.deltaCents === 'number' ? d.deltaCents : 0;
      const after = typeof d.balanceAfterCents === 'number' ? `, ${formatPrice(d.balanceAfterCents)} now` : '';
      return `${player}: credit ${delta < 0 ? '-' : '+'}${formatPrice(Math.abs(delta))}${after}. Adjusted by organizer${typeof d.reason === 'string' && d.reason ? `. Reason: ${d.reason}` : ''}`;
    }
    case 'adjust_credit_on':
      return `${who} switched “Adjust credit” on`;
    case 'adjust_credit_off':
      return `${who} switched “Adjust credit” off`;
    case 'players_redo_on':
      return `${who} switched “Players redo” on`;
    case 'players_redo_off':
      return `${who} switched “Players redo” off`;
    case 'swap_button_on':
      return `${who} switched “Swap to Alex” on`;
    case 'swap_button_off':
      return `${who} switched “Swap to Alex” off`;
    case 'admin_undo_on':
      return `${who} switched “Undo on admin toasts” on`;
    case 'admin_undo_off':
      return `${who} switched “Undo on admin toasts” off`;
    case 'second_chance_on':
      return `${who} switched “Second Chance” on`;
    case 'second_chance_off':
      return `${who} switched “Second Chance” off`;
    case 'error_alerts_on':
      return `${who} switched “Error alerts” on`;
    case 'error_alerts_off':
      return `${who} switched “Error alerts” off`;
    case 'unpaid_nudge_on':
      return `${who} switched “Unpaid nudge” on`;
    case 'unpaid_nudge_off':
      return `${who} switched “Unpaid nudge” off`;
    case 'booking_hours_on':
      return `${who} switched “Booking hours” on`;
    case 'booking_hours_off':
      return `${who} switched “Booking hours” off`;
    // Zip 31 "Extended time" (server/extension.ts): one plain line for the game and one per share that moved.
    case 'extended_time_on':
      return `${who} switched “Extended time” on`;
    case 'extended_time_off':
      return `${who} switched “Extended time” off`;
    case 'extension_set': {
      const m = typeof d.minutes === 'number' ? d.minutes : 0;
      if (m <= 0) return `${who} finalized with no extra time${forDay}`;
      return `${who} added ${m >= 60 ? '1 hr' : `${m} min`} of extra time${forDay}: ${formatPrice(Number(d.costCents) || 0)} court, ${Number(d.payers) || 0} pay ${formatPrice(Number(d.shareCents) || 0)} each, you cover ${formatPrice(Number(d.organizerCents) || 0)}`;
    }
    case 'extension_share': {
      const from = Number(d.fromCents) || 0;
      const to = Number(d.toCents) || 0;
      const back = Number(d.backCents) || 0;
      const used = Number(d.creditUsedCents) || 0;
      const parts = [`${player}’s extra time share ${from === 0 ? `set to ${formatPrice(to)}` : `went from ${formatPrice(from)} to ${formatPrice(to)}`}${forDay}${d.why === 'reopen' ? ' (reopened)' : ''}`];
      if (back > 0) parts.push(`${formatPrice(back)} back as credit`);
      if (used > 0) parts.push(`${formatPrice(used)} of their credit used`);
      return parts.join(', ');
    }
    case 'extension_i_paid':
      return `${player} marked their extra time paid (${formatPrice(Number(d.amountCents) || 0)})${d.withGame ? forDay : ''}`;
    case 'extension_confirmed':
      return `${who} confirmed ${player}’s extra time payment (${formatPrice(Number(d.amountCents) || 0)})${forDay}`;
    case 'extension_marked_paid':
      return `${who} marked ${player}’s extra time paid (${formatPrice(Number(d.amountCents) || 0)})${forDay}`;
    case 'extension_claim_cleared':
      return `${who} cleared ${player}’s extra time I paid${forDay}`;
    case 'extension_unmarked':
      return `${who} unmarked ${player}’s extra time payment (${formatPrice(Number(d.amountCents) || 0)})${forDay}`;
    case 'extension_confirmed_with_seat':
      return `${who} confirmed extra time paid with the next game`;
    case 'extension_unmarked_with_seat':
      return `${who} unmarked extra time paid with the next game`;
    // Zip 55 "Tournaments" (server/tournament.ts): the switch, the organizer's taps and each player's own sign-up. Names and levels only, no money.
    case 'tournaments_on':
      return `${who} switched “Tournaments” on`;
    case 'tournaments_off':
      return `${who} switched “Tournaments” off`;
    case 'tournament_created':
      return `${who} opened sign-up for ${theTour(d)}${d.visibility === 'all' ? '' : ' (only you can see it)'}`;
    case 'tournament_edited':
      return `${who} changed ${theTour(d)}${typeof d.trimmed === 'number' && d.trimmed > 0 ? ` (${d.trimmed} ${d.trimmed === 1 ? 'player' : 'players'} lost a picked date)` : ''}`;
    case 'tournament_shown':
      return `${who} showed ${theTour(d)} to everyone`;
    case 'tournament_hidden':
      return `${who} set ${theTour(d)} to Only me`;
    case 'tournament_restored':
      return `${who} restored ${theTour(d)}`;
    case 'tournament_level':
      return `${who} set ${player}’s level to ${typeof d.level === 'string' ? d.level : '?'} for ${theTour(d)}`;
    // Zip 95: the Level check card's Yes (Save) and No. Only the organizer sees Activity; the player never sees the No.
    case 'tournament_level_check':
      return typeof d.level === 'string' ? `${who} suggested ${d.level} for ${player} next time (after ${tourName(d)})` : `${who} kept ${player}’s level after ${tourName(d)}`;
    // Zip 126: the Skills table's Rec (one recommended level per player). Only the organizer sees Activity.
    case 'player_rec':
      return typeof d.level === 'string' ? `${who} set ${player}’s Rec to ${d.level}` : `${who} cleared ${player}’s Rec`;
    case 'tournament_date':
      return typeof d.date === 'string' ? `${who} picked ${d.date} for ${theTour(d)}` : `${who} took back the date for ${theTour(d)}`;
    // Zip 60: how the format was set. The players' vote (with the counts), the tie rule, or the organizer.
    case 'tournament_format': {
      const fmt = d.format === 'americano' ? 'Americano' : 'Locked doubles';
      const counts = typeof d.locked === 'number' ? ` (Locked doubles ${d.locked}, Americano ${num(d.americano)}, Either ${num(d.either)})` : '';
      if (d.how === 'vote') return `The players' vote made ${theTour(d)} ${fmt}${counts}`;
      if (d.how === 'tie') return `No majority, so the tie rule made ${theTour(d)} ${fmt}${counts}`;
      if (d.how === 'vote_open') return `${who} let the players vote ${theTour(d)} format`;
      // Zip 64: the style rules once tickets close (an odd number locked in plays Americano; the organizer can switch back).
      if (d.how === 'odd') return `${tourName(d)} switched to Americano (${num(d.lockedIn)} locked in${typeof d.lockedIn === 'number' && d.lockedIn % 2 === 0 ? '' : ', an odd number'})`;
      if (d.how === 'back') return `${who} switched ${theTour(d)} back to Locked doubles (${num(d.lockedIn)} locked in)`;
      return `${who} set ${theTour(d)} format to ${fmt}`;
    }
    case 'tournament_canceled':
      return `${who} canceled ${theTour(d)}${typeof d.returned === 'number' && d.returned > 0 ? ` (${d.returned} ${d.returned === 1 ? 'ticket' : 'tickets'}, ${cents(d.amountCents)} back as credit)` : ''}`;
    case 'tournament_signup':
      return `${player} signed up for ${theTour(d)}${typeof d.level === 'string' ? ` (${d.level})` : ''}`;
    case 'tournament_signup_edited':
      return `${player} changed their sign-up for ${theTour(d)}`;
    case 'tournament_back_out':
      // Zip 70: a late drop below 8 keeps the money until someone takes the spot.
      if (num(d.keptCents) > 0) return `${player} dropped out of ${theTour(d)} late (${cents(d.keptCents)} kept: no credit back unless someone takes the spot)`;
      return `${player} dropped out of ${theTour(d)}${num(d.amountCents) > 0 ? ` (${cents(d.amountCents)} back as credit)` : ''}${num(d.waitingCents) > 0 ? ` (${cents(d.waitingCents)} waits for your answer to their I paid)` : ''}`;
    case 'tournament_kept_returned':
      return `${player}’s spot in ${theTour(d)} was taken${num(d.amountCents) > 0 ? ` (${cents(d.amountCents)} back as credit)` : ''}${num(d.waitingCents) > 0 ? ` (${cents(d.waitingCents)} waits for your answer to their I paid)` : ''}`;
    // Zip 56 "Tournaments" piece 2 (server/tournamentTickets.ts): tickets, the waitlist and their money.
    // Since Alex's changes, picking the date opens tickets (no spots count: the smart plan follows the players).
    case 'tournament_tickets_opened':
      return `Tickets opened for ${theTour(d)} (${cents(d.priceCents)}${typeof d.payBy === 'string' ? `, pay by ${withMinutes(d.payBy)}` : ''}${typeof d.plays === 'string' ? `, plays ${withMinutes(d.plays)}` : ''})`;
    // Zip 70: the Time box and the Plan box.
    case 'tournament_time':
      return `${who} moved ${theTour(d)} to ${typeof d.to === 'string' ? withMinutes(d.to) : '?'}${typeof d.from === 'string' ? ` (was ${withMinutes(d.from)})` : ''}`;
    case 'tournament_plan':
      return `${who} set ${theTour(d)} plan to ${num(d.expected)} players on ${num(d.courts)} ${num(d.courts) === 1 ? 'court' : 'courts'}`;
    case 'tournament_pay_by':
      return `${who} set Pay by for ${theTour(d)} to ${typeof d.payBy === 'string' ? d.payBy : '?'}`;
    case 'tournament_ticket': {
      const used = num(d.creditUsedCents) > 0 ? ` (${cents(d.creditUsedCents)} credit used)` : '';
      if (d.result === 'locked') return `${player} locked in for ${theTour(d)}${used}`;
      if (d.result === 'held') return `${player} paid to hold a standby spot for ${tourName(d)}${used}`;
      return `${player} tapped ${d.intent === 'hold' ? 'Hold my spot' : 'Lock in'} for ${theTour(d)}${used}`;
    }
    case 'tournament_i_paid': {
      // Zip 160: sent by Open Venmo or Copy Venmo on the ticket's Pay sheet: "Peter paid $18 (Open Venmo) for a Winter Classic ticket".
      const tap = claimViaOf(d.payTap);
      if (tap) return `${player} paid ${cents(d.amountCents)} (${claimViaWords(tap)}) for a ${tourName(d)} ticket`;
      return `${player} tapped I paid (${cents(d.amountCents)}) for a ${tourName(d)} ticket`;
    }
    // Zip 167: the player's own "Didn't pay" on the ticket card (an I paid taken back within 5 minutes).
    case 'tournament_i_paid_undone':
      return `${player} took back their I paid (${cents(d.amountCents)}) for a ${tourName(d)} ticket`;
    case 'pays_another_way':
      return `${who} turned ${d.on === true ? 'on' : 'off'} Pays another way for ${player}`;
    case 'tournament_waitlist':
      return `${player} joined standby for ${tourName(d)}`;
    case 'tournament_ticket_confirmed':
      return `${d.venmo === true ? 'Venmo email' : who} confirmed ${player}’s ${cents(d.amountCents)} for ${theTour(d)}${num(d.creditCents) > 0 ? ` (${cents(d.creditCents)} back as credit)` : ''}`;
    case 'tournament_ticket_rejected':
      return `${who} said ${player} didn’t pay (${cents(d.amountCents)}) for ${theTour(d)}${num(d.creditCents) > 0 ? ` (${cents(d.creditCents)} back as credit)` : ''}`;
    // Zip 85: Didn't pay after the night started: they played, so they owe it (their You owe card, Money's Tournament tickets card).
    case 'tournament_ticket_owed':
      return `${who} said ${player} didn’t pay for ${theTour(d)}: ${player} owes ${cents(d.amountCents)}`;
    case 'tournament_ticket_marked_paid':
    // Zip 186: Change game or Not pickleball on the Venmo payment that paid it.
    case 'tournament_ticket_unmarked':
      return `${d.venmo === true ? 'Venmo email' : who} marked ${player} ${e.action.endsWith('unmarked') ? 'unpaid' : 'paid'} ${cents(d.amountCents)} for ${theTour(d)}`;
    case 'tournament_taken_off':
      return `${who} took ${player} off ${theTour(d)}${num(d.amountCents) > 0 ? ` (${cents(d.amountCents)} back as credit)` : ''}${num(d.waitingCents) > 0 ? ` (${cents(d.waitingCents)} waits for your answer to their I paid)` : ''}`;
    case 'tournament_rescheduled':
      return `${who} rescheduled ${theTour(d)}${typeof d.date === 'string' ? ` (was ${d.date})` : ''}${num(d.held) > 0 ? `, ${d.held} ${d.held === 1 ? 'ticket' : 'tickets'} held` : ''}`;
    case 'tournament_holds_returned':
      return `${num(d.count)} unused ${tourName(d)} ${d.count === 1 ? 'hold' : 'holds'} came back as credit (${cents(d.amountCents)})`;
    // Zip 57 "Tournaments" piece 3 (server/tournamentDay.ts): teams and game night. Team names with their two players; no levels, no money.
    case 'tournament_teams_drafted':
      return `${who} ${d.redo === true ? 'drew the teams again' : 'drafted the teams'} for ${theTour(d)} (${num(d.teams)} teams)`;
    case 'tournament_teams_published':
      return `${who} published the teams for ${theTour(d)} (${num(d.teams)} teams, ${num(d.games)} games)`;
    case 'tournament_teams_unpublished':
      return `${who} took ${theTour(d)} teams back to the draft`;
    case 'tournament_teams_swapped':
      return `${who} swapped ${typeof d.players === 'string' ? d.players : 'two players'} in ${theTour(d)} teams`;
    case 'tournament_teams_fixed':
      return `${who} paired the left-over players for ${theTour(d)}${typeof d.paired === 'string' && d.paired ? ` (${d.paired})` : ''}`;
    case 'tournament_team_named':
      return `${typeof d.player === 'string' ? d.player : who} named a ${tourName(d)} team ${typeof d.team === 'string' ? `"${d.team}"` : ''}${typeof d.players === 'string' ? ` (${d.players})` : ''}${typeof d.was === 'string' ? ` (was ${d.was})` : ''}`;
    case 'tournament_courts':
      return typeof d.count === 'number' ? `${who} planned ${theTour(d)} on ${d.count} ${d.count === 1 ? 'court' : 'courts'}` : `${who} set ${theTour(d)} courts to ${typeof d.courts === 'string' ? d.courts : '?'}`;
    case 'tournament_result':
      return d.by === 'player'
        ? `${player}: ${typeof d.result === 'string' ? d.result : 'a result'} (${tourName(d)}, game ${num(d.game)})`
        : typeof d.winner === 'string'
          ? `${who} set ${d.winner}${typeof d.winnerPlayers === 'string' ? ` (${d.winnerPlayers})` : ''} as the winner of ${tourName(d)} game ${num(d.game)}${typeof d.score === 'string' ? `, ${d.score}` : ''}`
          : `${who} cleared the result of ${tourName(d)} game ${num(d.game)}`;
    case 'tournament_time_check':
      return `${who} set ${tourName(d)} pool games to ${num(d.to)} from round ${num(d.round)}`;
    case 'tournament_paused':
      return `${who} paused ${theTour(d)}`;
    case 'tournament_resumed':
      return `${who} resumed ${theTour(d)}`;
    // Zip 88: Start now on game day.
    case 'tournament_started_now':
      return `${who} started ${theTour(d)} early`;
    // Zip 119: Running late on the night, and Might be late before it.
    case 'tournament_late':
      return `${who} marked ${typeof d.who === 'string' ? d.who : 'a team'} running late (${tourName(d)})`;
    case 'tournament_here':
      return `${who}: ${typeof d.who === 'string' ? d.who : 'a late team'} arrived (${tourName(d)})`;
    case 'tournament_maybe':
      return `${who} ${d.on === false ? 'took off' : 'set'} Might be late for ${typeof d.who === 'string' ? d.who : 'a team'} (${tourName(d)})`;
    case 'tournament_player_left':
      return typeof d.swapIn === 'string'
        ? `${who}: ${typeof d.player === 'string' ? d.player : 'a player'} left ${theTour(d)}, ${d.swapIn} took over on ${typeof d.team === 'string' ? d.team : 'the team'}${d.holdToSpot === true ? ' (their standby hold is their spot now)' : d.holdToSpot === false ? ' (every spot is taken: their hold stays on standby)' : ''}`
        : `${who}: ${typeof d.player === 'string' ? d.player : 'a player'} left ${theTour(d)}, ${typeof d.team === 'string' ? d.team : 'the team'} sits out (${num(d.skipped)} games skipped)`;
    // Zip 58 "Tournaments" piece 4 (server/tournamentDay.ts, server/tournamentEnd.ts): the wheel, the organizer's picks, the awards, the end.
    case 'tournament_wheel':
      return `${d.by === 'organizer' ? who : 'A player'} spun the wheel for ${theTour(d)} tie (${typeof d.tied === 'string' ? d.tied : 'three teams'}): ${typeof d.bye === 'string' ? d.bye : 'a team'} got the bye`;
    case 'tournament_wheel_spun':
      return `${player} spun the wheel (${tourName(d)})`;
    case 'tournament_tie_pick':
      return `${who} picked ${typeof d.team === 'string' ? d.team : 'a team'} for place ${num(d.place)} in ${theTour(d)} tie`;
    case 'tournament_awards':
      return `${who} edited ${theTour(d)} awards${typeof d.words === 'string' && d.words ? ` (${d.words})` : ''}`;
    case 'tournament_ended':
      return `${who} confirmed the winners and ended ${theTour(d)}${typeof d.words === 'string' && d.words ? `: ${d.words}` : ''}`;
    // Zip 130 "Overachiever award" (server/overachiever.ts): the switch.
    case 'overachiever_on':
      return `${who} switched “Overachiever award” on`;
    case 'overachiever_off':
      return `${who} switched “Overachiever award” off`;
    case 'tournament_award_seen':
      return `${player} saw their ${tourName(d)} award`;
    // Zip 183 "Pickup tourney" (server/quick.ts): the switch, and a night from start to end.
    // Zip 208 "Credit to next game" (server/creditNext.ts): the switch.
    case 'credit_next_game_on':
      return `${who} switched “Credit to next game” on`;
    case 'credit_next_game_off':
      return `${who} switched “Credit to next game” off`;
    case 'widget_feed_on':
      return `${who} switched “iPhone widget feed” on`;
    case 'widget_feed_off':
      return `${who} switched “iPhone widget feed” off`;
    case 'new_home_on':
      return `${who} switched “New admin Home” on`;
    case 'new_home_off':
      return `${who} switched “New admin Home” off`;
    case 'deadline_notes_on':
      return `${who} switched “Deadline notes” on`;
    case 'deadline_notes_off':
      return `${who} switched “Deadline notes” off`;
    case 'auto_finalize_on':
      return `${who} switched “Auto finalize” on`;
    case 'auto_finalize_off':
      return `${who} switched “Auto finalize” off`;
    case 'quick_tourney_on':
      return `${who} switched “Pickup tourney” on`;
    case 'quick_tourney_off':
      return `${who} switched “Pickup tourney” off`;
    case 'quick_tourney_started':
      return `${who} set up a Pickup tourney (${typeof d.style === 'string' ? d.style : 'a format'}, ${num(d.players)} players)`;
    case 'quick_tourney_ended':
      return `${who} ended the Pickup tourney${d.early === true ? ' early' : ''}${typeof d.first === 'string' && d.first ? `: ${d.first} came first` : ''}`;
    case 'quick_tourney_thrown_away':
      return `${who} threw the Pickup tourney away`;
    case 'guest_spot_on':
      return `${who} switched “Guest spot” on`;
    case 'guest_spot_off':
      return `${who} switched “Guest spot” off`;
    // Zip 42 "Guest spot": the guest's first name is in the line, never anything else about them.
    case 'guest_added':
      // Zip 133: the organizer's own guest ("Alex added Sam as a guest"); every other line exactly as before.
      if (d.organizer === true) return `${who} added ${typeof d.guest === 'string' ? d.guest : 'a guest'} as a guest${forDay}`;
      return `${who} added ${typeof d.guest === 'string' ? d.guest : 'a guest'} as ${player}’s guest${d.waitlisted === true ? ' (waitlist)' : ''}${forDay}`;
    case 'guest_removed':
      // Round 3: a late removal that left the game short ("$14 still owed"), and the organizer clearing that owed spot.
      if (d.clearedLate === true) return `${who} cleared ${player}’s owed spot for guest${typeof d.guest === 'string' ? ` ${d.guest}` : ''}${forDay}`;
      if (d.organizer === true) return `${d.by === 'host' ? player : who} removed guest${typeof d.guest === 'string' ? ` ${d.guest}` : ''}${forDay}`;
      return `${d.by === 'host' ? `${player} removed their` : `${who} removed ${player}’s`} guest${typeof d.guest === 'string' ? ` ${d.guest}` : ''}${forDay}${
        typeof d.lateOwesCents === 'number' && d.lateOwesCents > 0 ? ` (late: ${formatPrice(d.lateOwesCents)} owed unless someone takes the spot)` : ''
      }`;
    case 'guest_moved_in':
      return `${player}’s guest${typeof d.guest === 'string' ? ` ${d.guest}` : ''} moved up from the waitlist${forDay}`;
    case 'tap_guard_fix_on':
      return `${who} switched “Tap guard fix” on`;
    case 'tap_guard_fix_off':
      return `${who} switched “Tap guard fix” off`;
    case 'checkin_pay_line_on':
      return `${who} switched “Check-in pay line” on`;
    case 'checkin_pay_line_off':
      return `${who} switched “Check-in pay line” off`;
    case 'christmas_skin_everyone':
      return `${who} switched “Christmas skin” to Everyone`;
    case 'christmas_skin_me':
      return `${who} switched “Christmas skin” to Just me`;
    case 'christmas_skin_on':
      return `${who} switched “Christmas skin” on`;
    case 'christmas_skin_off':
      return `${who} switched “Christmas skin” off`;
    case 'home_screen_tip_on':
      return `${who} switched “Home Screen tip” on`;
    case 'home_screen_tip_off':
      return `${who} switched “Home Screen tip” off`;
    case 'game_day_text_on':
      return `${who} switched “Game day text” on`;
    case 'game_day_text_off':
      return `${who} switched “Game day text” off`;
    case 'players_sheet_redo_on':
      return `${who} switched “Players sheet redo” on`;
    case 'players_sheet_redo_off':
      return `${who} switched “Players sheet redo” off`;
    case 'acting_others_on':
      return `${who} switched “Acting for others” on`;
    case 'acting_others_off':
      return `${who} switched “Acting for others” off`;
    case 'spent_totals_on':
      return `${who} switched “Spent matches Totals” on`;
    case 'spent_totals_off':
      return `${who} switched “Spent matches Totals” off`;
    case 'venue_alert_on':
      return `${who} switched “Venue charge alert” on`;
    case 'venue_alert_off':
      return `${who} switched “Venue charge alert” off`;
    case 'venue_charge_paid':
      // Zip 43: the whole line is the History entry Alex asked for ("Venue charge marked paid: $192"); the amount is the card's total in cents.
      return `Venue charge marked paid: ${formatPrice(typeof d.cents === 'number' ? d.cents : 0)}`;
    case 'totals_refresh_on':
      return `${who} switched “Totals refresh” on`;
    case 'totals_refresh_off':
      return `${who} switched “Totals refresh” off`;
    case 'after_game_card_on':
      return `${who} switched “After-game cards” on`;
    case 'after_game_card_off':
      return `${who} switched “After-game cards” off`;
    case 'game_day_card_on':
      return `${who} switched “Game day card” on`;
    case 'game_day_card_off':
      return `${who} switched “Game day card” off`;
    case 'session_courts_changed': {
      // Zip 172: "Alex set Tue, Dec 22 to 2 courts (15+16)", "Alex set Tue, Dec 22 to 1 court".
      const on = day ? ` ${day}` : ' the game';
      if (d.courts !== 2) return `${who} set${on} to 1 court`;
      const nums = [d.court, d.court2].filter((x): x is number => typeof x === 'number');
      return `${who} set${on} to 2 courts${nums.length === 2 ? ` (${nums.join('+')})` : nums.length === 1 ? ` (Court ${nums[0]})` : ''}`;
    }
    case 'session_court_changed':
      return `${who} ${typeof d.to === 'number' ? `set the court${forDay} to Court ${d.to}` : `cleared the court${forDay}`}`;
    case 'seat_dots_on':
      return `${who} switched “Seat dots” on`;
    case 'seat_dots_off':
      return `${who} switched “Seat dots” off`;
    case 'alert_cards_on':
      return `${who} switched “Alert cards” on`;
    case 'alert_cards_off':
      return `${who} switched “Alert cards” off`;
    case 'speed_fewer_queries_on':
      return `${who} switched “Fewer database trips” on`;
    case 'speed_fewer_queries_off':
      return `${who} switched “Fewer database trips” off`;
    case 'speed_direct_load_on':
      return `${who} switched “Load games at once” on`;
    case 'speed_direct_load_off':
      return `${who} switched “Load games at once” off`;
    case 'speed_last_screen_admin_on':
      return `${who} switched “Instant admin” on`;
    case 'speed_last_screen_admin_off':
      return `${who} switched “Instant admin” off`;
    case 'speed_last_screen_on':
      return `${who} switched “Show last screen at once” on`;
    case 'speed_last_screen_off':
      return `${who} switched “Show last screen at once” off`;
    case 'card_cleanup_on':
      return `${who} switched “Card cleanup” on`;
    case 'card_cleanup_off':
      return `${who} switched “Card cleanup” off`;
    case 'short_games_on':
      return `${who} switched “Short games” on`;
    case 'short_games_off':
      return `${who} switched “Short games” off`;
    case 'card_time_buttons_on':
      return `${who} switched “Card time and buttons” on`;
    case 'card_time_buttons_off':
      return `${who} switched “Card time and buttons” off`;
    case 'last_call_texts_on':
      return `${who} switched “Last call texts” on`;
    case 'last_call_texts_off':
      return `${who} switched “Last call texts” off`;
    case 'home_collapse_on':
      return `${who} switched “Home collapse” on`;
    case 'home_collapse_off':
      return `${who} switched “Home collapse” off`;
    case 'tonight_glow_on':
      return `${who} switched “Tonight glow” on`;
    case 'tonight_glow_off':
      return `${who} switched “Tonight glow” off`;
    case 'color_cleanup_on':
      return `${who} switched “Color cleanup” on`;
    case 'color_cleanup_off':
      return `${who} switched “Color cleanup” off`;
    case 'player_cards_on':
      return `${who} switched “Simpler player cards” on`;
    case 'player_cards_off':
      return `${who} switched “Simpler player cards” off`;
    case 'venmo_auto_paid_on':
      return `${who} switched “Venmo auto-paid” on`;
    case 'venmo_auto_paid_off':
      return `${who} switched “Venmo auto-paid” off`;
    case 'venmo_request_on':
      return `${who} switched “Venmo request” on`;
    case 'venmo_request_off':
      return `${who} switched “Venmo request” off`;
    case 'motion_on':
      return `${who} switched the player animations on`;
    case 'motion_off':
      return `${who} switched the player animations off`;
    case 'motion_admin_on':
      return `${who} switched the organizer animations on`;
    case 'motion_admin_off':
      return `${who} switched the organizer animations off`;
    case 'instant_taps_on':
      return `${who} switched “Instant taps” on`;
    case 'instant_taps_off':
      return `${who} switched “Instant taps” off`;
    case 'player_fix1_on':
      return `${who} switched “Player screen fixes” on`;
    case 'player_fix1_off':
      return `${who} switched “Player screen fixes” off`;
    case 'texts_r2_on':
      return `${who} switched “Texts and alerts, round 2” on`;
    case 'texts_r2_off':
      return `${who} switched “Texts and alerts, round 2” off`;
    case 'pay_sheet_on':
      return `${who} switched the Pay sheet on`;
    case 'pay_sheet_off':
      return `${who} switched the Pay sheet off`;
    case 'admin_v2_on':
      return `${who} switched the new admin layout on`;
    case 'admin_v2_off':
      return `${who} switched the new admin layout off`;
    case 'late_fees_on':
      return `${who} switched "Late drops owe $14" on`;
    case 'late_fee_split_on':
      return `${who} switched “Late-cancel fee split” on`;
    case 'late_fee_split_off':
      return `${who} switched “Late-cancel fee split” off`;
    case 'late_fees_off':
      return `${who} switched "Late drops owe $14" off`;
    case 'late_fee_owed':
      return `${player} owes ${d.kind === 'canceled_late' ? `their ${typeof d.priceCents === 'number' ? formatPrice(d.priceCents) : '$14'} (canceled late, fee not waived)` : d.kind === 'no_show' ? `their ${typeof d.priceCents === 'number' ? formatPrice(d.priceCents) : '$14'} (did not play, fewer than 4 played)` : `their ${typeof d.priceCents === 'number' ? formatPrice(d.priceCents) : '$14'} (late drop, game short)`}${forDay}`;
    case 'late_fee_cleared': {
      // Zip 49 (F-3): the real amount the debt was ($28 for a pair, $11 split); lines written before it was stored say $14, as they always did.
      const debt = typeof d.debtCents === 'number' && d.debtCents > 0 ? formatPrice(d.debtCents) : '$14';
      return d.why === 'sub'
        ? typeof d.guest === 'string'
          ? `${typeof d.sub === 'string' ? d.sub : 'A sub'} took ${player}’s guest’s spot: ${d.guest}’s ${debt} cleared${forDay}`
          : `${typeof d.sub === 'string' ? d.sub : 'A sub'} took ${player}’s spot: ${player}’s ${debt} cleared${forDay}`
        : d.why === 'canceled'
          ? `${player}’s late drop cleared (game canceled)${forDay}`
          : d.why === 'moved'
            ? `${player}’s ${debt} late drop cleared (game moved to another day)${forDay}`
            : `${who} cleared ${player}’s ${debt} (${d.why === 'venue' ? 'venue waived' : 'my choice'})${forDay}`;
    }
    case 'admin_r2_on':
      return `${who} switched the admin screens round 2 on`;
    case 'admin_r2_off':
      return `${who} switched the admin screens round 2 off`;
    case 'admin_r3_on':
      return `${who} switched the admin screens round 3 on`;
    case 'admin_r3_off':
      return `${who} switched the admin screens round 3 off`;
    case 'payment_claim_confirmed':
      // The words with the player's name are the Money page rework's; without it this reads as it always did (the generic line below).
      if (opts.names) return `${who} confirmed ${player}’s I paid${forDay}`;
      return `${who}: ${e.action.replace(/_/g, ' ')}${forDay}`;
    case 'payment_claim_cleared':
      if (opts.names) return `${who} cleared ${player}’s I paid${forDay}`;
      return `${who}: ${e.action.replace(/_/g, ' ')}${forDay}`;
    case 'session_hidden_from_list':
      return `${who} hid${day ? ` ${day}` : ' a game'} from the lists`;
    case 'session_shown_in_list':
      return `${who} restored${day ? ` ${day}` : ' a game'} to the lists`;
    case 'charge_edited':
      return `${who} changed the venue charge${forDay}${typeof d.chargedCents === 'number' ? (d.chargedCents > 0 ? ` to ${formatPrice(d.chargedCents)}` : ' to none') : ''}`;
    case 'time_shift_on':
      return `${who} switched “Moved-game notice” on`;
    case 'time_shift_off':
      return `${who} switched “Moved-game notice” off`;
    case 'pay_always_on':
      return `${who} switched “Payment on every game” on`;
    case 'pay_always_off':
      return `${who} switched “Payment on every game” off`;
    case 'money_note_on':
      return `${who} switched “Money change note” on`;
    case 'money_note_off':
      return `${who} switched “Money change note” off`;
    case 'cheaper_fix_on':
      return `${who} switched “Made cheaper after paying” on`;
    case 'cheaper_fix_off':
      return `${who} switched “Made cheaper after paying” off`;
    case 'money_rework_on':
      return `${who} switched the Money page rework on`;
    case 'money_rework_off':
      return `${who} switched the Money page rework off`;
    case 'player_admin_hidden':
      return `${who} hid ${player} from the Players list`;
    case 'player_admin_unhidden':
      return `${who} unhid ${player}`;
    default:
      return `${who}: ${e.action.replace(/_/g, ' ')}${forDay}`;
  }
}

/** Zip 55: the tournament's name as the line was written ("Winter Classic"), or a plain word for an old line without one. */
function tourName(d: Record<string, unknown>): string {
  return typeof d.tournament === 'string' && d.tournament ? d.tournament : 'tournament';
}

/** Zip 76 (the 🎾75 audit): "the Winter Classic", but "The Cold Open" (never "the The Cold Open"); shared/credit.ts theName's rule. */
function theTour(d: Record<string, unknown>): string {
  const name = tourName(d);
  return /^the\s/i.test(name.trim()) ? name : `the ${name}`;
}

/** Zip 56: a number from a line's details (0 when missing). */
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
/** Zip 56: an amount from a line's details, as the site writes money ("$16"). */
/** Zip 197: words saved before every time had its minutes ("7:30 to 10 PM") read like today's ("7:30 to 10:00 PM"). The saved entry stays as it is. */
export const withMinutes = (words: string): string =>
  words
    .replace(/(^|[^\d:])(\d{1,2}) to (?=\d{1,2}(:\d\d)?\s?[AP]M)/g, '$1$2:00 to ')
    .replace(/(^|[^\d:])(\d{1,2})(\s?[AP]M)\b/g, '$1$2:00$3');

const cents = (x: unknown): string => formatPrice(num(x));

/** The split on a "session_canceled" line (LATE_FEE_SPLIT): { count, priceCents }, or null. */
function splitOf(d: Record<string, unknown>): { count: number; priceCents: number } | null {
  const x = d.split as { count?: unknown; priceCents?: unknown } | undefined;
  return x && typeof x.count === 'number' && typeof x.priceCents === 'number' ? { count: x.count, priceCents: x.priceCents } : null;
}

// ---------- A quieter Activity list (Money page rework) ----------

/** What a player's seat is in a game, as far as the log shows: in, on the waitlist, or out. */
type SeatState = 'in' | 'waitlist' | 'out';

/** Where did this entry leave the player's seat (null when it says nothing about one)? Only the actions that change a seat. */
function seatAfter(e: ActivityEntry): SeatState | null {
  const a = e.action.replace(/^(player|as_player)_/, '');
  const who = e.action.startsWith('roster_');
  const result = typeof e.details.result === 'string' ? e.details.result : '';
  if (who) {
    if (e.action === 'roster_confirm') return result === 'waitlisted' || result === 'standby' ? 'waitlist' : 'in';
    if (e.action === 'roster_waitlist') return 'waitlist';
    if (e.action === 'roster_withdraw') return 'out';
    return null;
  }
  if (a === 'join') return result === 'waitlisted' || result === 'standby' ? 'waitlist' : 'in';
  if (a === 'withdraw' || a === 'decline') return 'out';
  return null;
}

/**
 * Is this move one that changed nothing? The server says so itself for a confirm of someone already in ("already_confirmed") and a
 * remove of someone who was not in ("not_in_session"); a move to the waitlist (or in, or out) that repeats where the log already shows
 * the seat is the same thing. A seat the log has not shown yet (older than this page) is never guessed at.
 */
function isNoOpMove(e: ActivityEntry, before: SeatState | undefined): boolean {
  if (!e.action.startsWith('roster_')) return false;
  const result = typeof e.details.result === 'string' ? e.details.result : '';
  if (e.action === 'roster_confirm' && result === 'already_confirmed') return true;
  if (e.action === 'roster_withdraw' && result === 'not_in_session') return true;
  const after = seatAfter(e);
  return after !== null && before !== undefined && before === after;
}

/** Two entries are truly identical: same hands, same action, same game, same details, a minute apart at most. */
const IDENTICAL_MS = 60_000;
const sameEntry = (a: ActivityEntry, b: ActivityEntry) =>
  a.actorLabel === b.actorLabel &&
  a.action === b.action &&
  a.sessionStartsAt === b.sessionStartsAt &&
  JSON.stringify(a.details) === JSON.stringify(b.details) &&
  Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) <= IDENTICAL_MS;

/**
 * The Activity list with the noise taken out (Money page rework): a move that changed nothing is hidden, and an entry that is truly
 * identical to the one just before it (a double tap) shows once. Nothing else is touched, and nothing is deleted: the log itself is
 * unchanged. Entries come newest first, as the server sends them; the order is kept.
 */
export function cleanActivity(entries: ActivityEntry[]): ActivityEntry[] {
  // Walk oldest to newest so each entry knows where its player's seat already was.
  const seat = new Map<string, SeatState>();
  const noop = new Set<string>();
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const who = typeof e.details.player === 'string' ? e.details.player : typeof e.details.name === 'string' ? e.details.name : null;
    const key = who ? `${e.sessionStartsAt ?? ''}|${who}` : null;
    if (isNoOpMove(e, key ? seat.get(key) : undefined)) {
      noop.add(e.id);
      continue;
    }
    const after = seatAfter(e);
    if (key && after) seat.set(key, after);
  }
  const kept: ActivityEntry[] = [];
  for (const e of entries) {
    if (noop.has(e.id)) continue;
    // Compared with the entries already kept just newer than this one.
    const dup = kept.slice(-5).some((k) => sameEntry(k, e));
    if (!dup) kept.push(e);
  }
  return kept;
}

/**
 * Highlight an entry only when it is new since the last visit AND someone other than the organizer did it (a player's own tap, for
 * example). The organizer's own actions, and anything already viewed, are never highlighted.
 */
export function highlightNew(e: ActivityEntry, isNew: boolean): boolean {
  return isNew && doneByOthers(e);
}

/** The lines that put a player in a game: auto credit is logged right beside one of these, at the same moment. */
const SIGN_UP = /^(?:(?:as_)?player_(?:join|claim)|roster_confirm)$/;
const SAME_TAP_MS = 5_000;

const playerOf = (e: ActivityEntry) => (typeof e.details.player === 'string' ? e.details.player : typeof e.details.name === 'string' ? e.details.name : null);

/**
 * Zip 184: a sign-up that used credit is ONE line ("Cam said I’m in for Tue, Dec 15 · auto $5 credit"). The automatic "used credit"
 * line is folded into the sign-up line for the same player and game; with no such line on the page it shows as it did. Screen only:
 * the log keeps both.
 */
export function foldAutoCredit(entries: ActivityEntry[]): ActivityEntry[] {
  const autos = entries.filter((e) => e.action === 'credit_used' && e.details.auto === true && e.details.placed !== true && num(e.details.amountCents) > 0);
  if (autos.length === 0) return entries;
  const into = new Map<string, number>();
  const gone = new Set<string>();
  for (const a of autos) {
    const up = entries.find(
      (e) =>
        SIGN_UP.test(e.action) &&
        !into.has(e.id) &&
        e.sessionStartsAt === a.sessionStartsAt &&
        playerOf(e) === playerOf(a) &&
        Math.abs(Date.parse(e.createdAt) - Date.parse(a.createdAt)) <= SAME_TAP_MS,
    );
    if (!up) continue;
    into.set(up.id, num(a.details.amountCents));
    gone.add(a.id);
  }
  return entries.filter((e) => !gone.has(e.id)).map((e) => (into.has(e.id) ? { ...e, details: { ...e.details, autoCreditCents: into.get(e.id) } } : e));
}
