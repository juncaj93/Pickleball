// Zip 220 "New History" (Alex, Jan 2, 2027): History > Activity in fewer words, with an icon that says who did it. Screen only: the log keeps
// every entry as it was. An admin line drops the organizer's name and starts with the action; a player's line keeps the player's name. No
// line ever loses a name, a date, an amount, or a word that changes what happened (late drop, waitlist, standby, guest, credit, owed).
//
// A line with no words of its own here is today's sentence (./activity.ts) with the organizer's name taken off and the trims below, so a new
// kind of line is never missing anything. tests/zip220-history.test.ts holds every kind to that.
import { activityText, doneByOthers } from './activity';
import type { ActivityEntry } from './api';
import { formatPrice } from './money';
import { claimViaOf } from './payCheck';
import { formatShortDate } from './time';

/** Settings > Feature switches > "New History": on unless this row is there (on by default, so the row kept is the "off"). */
export const NEW_HISTORY = { offTask: 'new_history_off' } as const;

/**
 * The icon at the left of a line. `in`, `out`, `pay`: a player's own tap. `venmo`: a Venmo email marked a payment. `admin`: the organizer did it,
 * or it happened by itself (the grayscale logo, gray words). `player`: another tap of a player's own (a score, a team name): the same logo, but
 * normal words, because the organizer did not do it.
 */
export type ActivityIcon = 'in' | 'out' | 'pay' | 'venmo' | 'admin' | 'player';

const IN = /^(player_(join|claim|check_in|still_in|self_added)|tournament_(signup|ticket|waitlist))$/;
const OUT = /^(player_(withdraw|decline)|tournament_back_out|guest_removed)$/;
const PAY = /^(player_self_(paid|unpaid)|extension_i_paid|tournament_i_paid(_undone)?|credit_used|credit_undone|cash_out_used|refund_requested|refund_request_canceled)$/;
/** What a player's tap or the clock sets off by itself, though the log has the player's name on it. */
const BY_ITSELF = /^late_fee_owed$/;

export function activityIcon(e: ActivityEntry): ActivityIcon {
  const d = e.details;
  if (d.venmo === true && !/unmarked|unpaid/.test(e.action)) return 'venmo';
  // The organizer's own I'm in or Out, as a player; not the seat the site gives them by itself on a new game.
  const ownSeat = d.organizer === true && /^player_(join|withdraw)$/.test(e.action) && typeof d.source !== 'string';
  const theirs = doneByOthers(e) || ownSeat || (e.action === 'tournament_wheel' && d.by !== 'organizer');
  if (!theirs || d.auto === true || BY_ITSELF.test(e.action)) return 'admin';
  if (IN.test(e.action)) return 'in';
  if (OUT.test(e.action)) return 'out';
  if (PAY.test(e.action)) return 'pay';
  return 'player';
}

/** "Tue Jan 12": a date inside a line has no comma (the headings above the days keep theirs). */
export const shortDay = (iso: string, tz: string): string => noComma(formatShortDate(iso, tz));
const noComma = (s: string): string =>
  s.replace(/\b((?:Sun|Mon|Tue|Tues|Wed|Wednes|Thu|Thurs|Fri|Sat|Satur)(?:day)?), (?=(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/g, '$1 ');

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/** Stands where the organizer's name would be in today's sentence, so taking it off can never take off a player's name. */
const ME = '\u0001';

/** Extra words that say nothing more, for every line that has no words of its own below. */
const TRIMS: [RegExp, string][] = [
  [/^Venmo email /, 'Venmo '],
  [/(\$[\d.,]+) back as credit\b/g, '$1 credit back'],
  [/ dropped out of /g, ' dropped '],
  [/\(dropped out\)/g, '(dropped)'],
  [/\(automatic\b/g, '(auto'],
  [/ credit off the game for /g, ' credit off '],
  [/ back the credit they used\b/g, ' back their credit'],
  [/ of their cash out request toward the game for /g, ' of their cash out request toward '],
  [/ before the first game date$/g, ' early'],
  [/ reopened the finalize for /g, ' reopened finalize for '],
  [/"([^"]+)"/g, '“$1”'],
];

/** The short line for one entry. The same `names` as activityText: a player's name from their id, when the entry did not keep one. */
export function shortActivity(e: ActivityEntry, tz: string, organizer: string, opts: { names?: (playerId: string) => string | null } = {}): string {
  const auto = num(e.details.autoCreditCents);
  return `${lineOf(e, tz, organizer, opts)}${auto > 0 ? ` (${formatPrice(auto)} cred)` : ''}${typeof e.from === 'string' && e.from ? ` (${e.from})` : ''}`;
}

function lineOf(e: ActivityEntry, tz: string, organizer: string, opts: { names?: (playerId: string) => string | null }): string {
  const own = ownWords(e, tz, opts);
  if (own !== null) return own.split(ME).join(organizer);
  const { autoCreditCents: _auto, ...details } = e.details;
  let t = activityText({ ...e, details, from: undefined }, tz, ME, opts);
  for (const [from, to] of TRIMS) t = t.replace(from, to);
  t = noComma(t);
  // "X switched “Deadline notes” on", "X switched the Pay sheet off".
  const sw = new RegExp(`^${ME} switched (?:the )?(.+) (on|off)$`).exec(t) ?? new RegExp(`^${ME}: (.+) (on|off)$`).exec(t);
  if (sw && /_(on|off)$/.test(e.action)) return `${upper(sw[1].replace(/[“”]/g, '')).replace(/^Courtreserve/, 'CourtReserve')} ${sw[2]}`;
  const mine = new RegExp(`^${ME}:? `);
  return (mine.test(t) ? upper(t.replace(mine, '')) : t).split(ME).join(organizer);
}

/** The lines with their own short words; null: today's sentence, trimmed. */
function ownWords(e: ActivityEntry, tz: string, opts: { names?: (playerId: string) => string | null }): string | null {
  const d = e.details;
  const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null);
  const known = opts.names && typeof d.playerId === 'string' ? opts.names(d.playerId) : null;
  const player = typeof d.player === 'string' ? d.player : typeof d.name === 'string' ? d.name : (known ?? 'someone');
  const day = e.sessionStartsAt ? shortDay(e.sessionStartsAt, tz) : null;
  const forDay = day ? ` for ${day}` : '';
  const game = day ?? 'a game';
  const price = (x: unknown) => formatPrice(num(x));
  const tour = str(d.tournament) ?? 'tournament';
  const pair = (x: unknown) => str(x) ?? 'two players';

  const seat = /^(as_)?(player_(?:join|withdraw|check_in|still_in|decline|claim|self_paid|self_unpaid))$/.exec(e.action);
  if (seat) {
    // The organizer tapping as somebody else (an old way in): "As Ryan: in for Tue Jan 12".
    const as = !!seat[1] || (/_self_/.test(seat[2]) && e.actorLabel.startsWith('organizer as'));
    const via = d.via === 'link' ? ' from a texted link' : '';
    const tap = claimViaOf(d.payTap);
    const did = {
      player_join: d.result === 'waitlisted' ? `joined the waitlist${forDay}` : d.result === 'standby' ? `joined standby${forDay}` : `${as ? '' : 'is '}in${forDay}`,
      player_withdraw: `dropped ${game}${d.late === true ? ' (late drop)' : ''}${via}`,
      player_check_in: `is coming${day ? ` ${day}` : ''}${via}`,
      // A moved game: they said the new time works. (The long words never had who.)
      player_still_in: `is still in${forDay} (new time)`,
      player_decline: `said no${forDay}`,
      player_claim: `took the open spot${forDay}${via}`,
      player_self_paid: tap ? `${tap === 'venmo' ? 'opened' : 'copied'} Venmo (${price(typeof d.cashCents === 'number' ? d.cashCents : d.amountCents)})${forDay}` : `tapped I paid${forDay}`,
      player_self_unpaid: `took back their I paid${forDay}`,
    }[seat[2]]!;
    return as ? `As ${player}: ${did}` : `${player} ${did}`;
  }

  switch (e.action) {
    case 'marked_paid':
      if (d.venmo === true && d.confirmed) return `Venmo confirmed ${player}${forDay}`;
      return null;
    case 'court_paid':
      return `Court paid${forDay}`;
    case 'court_unpaid':
      return `Court not paid yet${forDay}`;
    case 'court_waitlist':
    case 'court_not_booked':
      return `Court not booked${forDay}`;
    case 'court_not_opened':
      return `Court didn’t open${forDay}`;
    case 'holiday_hours_confirmed':
      return d.source === 'courtreserve' ? `Venue hours confirmed${forDay} (court booked)` : null;
    case 'session_finalized':
      // By the clock or by hand: that is what happened, so it stays.
      return `${d.auto === true ? 'Auto-finalized' : 'Finalized'} ${game}${typeof d.played === 'number' ? `: ${d.played} played` : ''}${typeof d.priceCents === 'number' ? `, ${price(d.priceCents)} each` : ''}`;
    case 'roster_confirm':
      return `Added ${player} to ${d.result === 'waitlisted' ? `the waitlist${forDay}` : d.result === 'standby' ? `standby${forDay}` : game}`;
    case 'session_note_changed':
      return typeof d.to === 'string' ? `Labeled ${game} “${d.to}”` : `Cleared the label${forDay}`;
    case 'session_hidden_from_list':
      return `Hid ${game}`;
    case 'session_shown_in_list':
      return `Restored ${game}`;
    case 'session_hidden_from_players':
      return `Hid ${day ?? 'a canceled game'} from players`;
    case 'session_shown_to_players':
      return `Showed ${day ?? 'a canceled game'} to players`;
    case 'session_court_changed':
      return typeof d.to === 'number' ? `Court ${d.to} set${forDay}` : `Court cleared${forDay}`;
    case 'session_courts_changed': {
      if (d.courts !== 2) return `1 court set${forDay}`;
      const nums = [d.court, d.court2].filter((x): x is number => typeof x === 'number');
      return `2 courts set${forDay}${nums.length === 2 ? ` (${nums.join('+')})` : nums.length === 1 ? ` (Court ${nums[0]})` : ''}`;
    }
    case 'credit_adjusted': {
      const delta = num(d.deltaCents);
      return `Adjusted ${player}’s credit: ${delta < 0 ? '-' : '+'}${formatPrice(Math.abs(delta))}${typeof d.balanceAfterCents === 'number' ? `, ${price(d.balanceAfterCents)} now` : ''}${str(d.reason) ? `. Reason: ${d.reason}` : ''}`;
    }
    case 'payment_claim_confirmed':
      return `Confirmed ${player}’s I paid${forDay}`;
    case 'payment_claim_cleared':
      return `Cleared ${player}’s I paid${forDay}`;
    case 'late_drop_done':
      return player === 'someone' ? null : `Handled ${player}’s late drop${forDay}`;
    case 'venue_charge_paid':
      return `Venue paid: ${price(d.cents)}`;
    case 'late_fee_owed':
      return `${player} owes ${typeof d.priceCents === 'number' ? price(d.priceCents) : '$14'}${forDay} (${d.kind === 'canceled_late' ? 'canceled late, fee not waived' : d.kind === 'no_show' ? 'did not play, fewer than 4 played' : 'late drop, game short'})`;
    case 'christmas_skin_everyone':
      return 'Christmas skin on for everyone';
    case 'christmas_skin_me':
      return 'Christmas skin on for just me';
    case 'guest_added':
      return d.organizer === true ? `Added your guest ${str(d.guest) ?? ''}`.trimEnd() + forDay : null;
    case 'guest_removed':
      return d.organizer === true && d.clearedLate !== true ? `Removed your guest ${str(d.guest) ?? ''}`.trimEnd() + forDay : null;
    case 'extension_confirmed':
    case 'extension_marked_paid':
      // A matched Venmo payment can answer extra time too: the line says so, like the game's own.
      return d.venmo === true ? `Venmo ${e.action === 'extension_confirmed' ? 'confirmed' : 'marked'} ${player}’s extra time${e.action === 'extension_confirmed' ? '' : ' paid'} (${price(d.amountCents)})${forDay}` : null;
    case 'tournament_i_paid': {
      const tap = claimViaOf(d.payTap);
      return tap ? `${player} ${tap === 'venmo' ? 'opened' : 'copied'} Venmo (${price(d.amountCents)}) for a ${tour} ticket` : null;
    }
    // Pick your partner: these had only the action's bare name until now, without who.
    case 'tournament_partner_asked':
      return `${player} asked ${str(d.partner) ?? 'a player'} to partner (${tour})`;
    case 'tournament_partner_agreed':
      return `${player} and ${str(d.partner) ?? 'a player'} are partners (${tour})`;
    case 'tournament_partner_open':
      return `${player} is looking for a partner (${tour})`;
    case 'tournament_pair_approved':
      return `Approved ${pair(d.players)} as partners (${tour})`;
    case 'tournament_paired':
      // `was`: who the first of the two had picked before, a partner or only an ask (server/partner.ts).
      return `Paired ${pair(d.players)} (${tour})${str(d.was) ? ` (had picked ${d.was} before)` : ''}`;
    case 'tournament_early_set':
      return `Early price set for ${tour}${num(d.earlyCents) > 0 ? `: ${price(d.earlyCents)}` : ''}${str(d.until) ? ` until ${noComma(d.until as string)}` : ''}`;
    case 'tournament_early_off':
      return `Early price off for ${tour}`;
    default:
      return null;
  }
}
