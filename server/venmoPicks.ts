// Zip 186 (🎾186.venmo): what a Venmo payment could be for, worked out from rows the caller has already read (admin Home has all of them, so its
// cards cost no new read; the Settings card reads them only while a payment is not marked). Nothing here writes.
//
// The rule is Alex's: a game is only offered when the amount is EXACTLY what Mark paid would take there. Never a split, never a part.
// One exception (Zip 195): the up-front price of a game that finalized cheaper since (overOf). It pays what is owed, and the rest is their credit.
import type { GroupRow, PlayerRow, RosterRow, SessionRow } from './repo';
import { claimedVia, dueOf, type ExtraShare, extraShares, oversOf, whichSeats, withExtra } from './venmoParts';
import { seatMoney, type SeatMoney, type SeatsMarked } from './venmoCards';
import type { CreditRow } from '../shared/credit';
import { lateFeeKind } from '../shared/lateFees';
import { formatShortDate, formatTime } from '../shared/time';
import type { AdminTournamentView } from '../shared/tournament';
import { PAIR, type VenmoFit, type VenmoPick, type VenmoReason } from '../shared/venmoAutoPaid';
import { readSiteNote } from '../shared/venmoMail';
import { nameWords, payerIs, whoIs } from '../shared/venmoWho';

/** Everything a payment could be for, as already read. */
export interface Picture {
  group: GroupRow;
  organizerId: string | null;
  players: PlayerRow[];
  sessions: SessionRow[];
  rosters: Map<string, RosterRow[]>;
  ledger: CreditRow[];
  /** The tournament on the organizer's Home, and whether players see tournaments at all (a ticket cannot be marked paid otherwise). */
  tour: AdminTournamentView | null;
  tourForAll: boolean;
  /** The marks payments made themselves, `${player}:${game or tournament}` (`${player}:` for one that paid several things): the rest were made by hand. */
  byMail?: Set<string>;
}

/** The one payment a pick is worked out for. */
export interface PickFor {
  amount_cents: number;
  payer: string | null;
  note: string | null;
  player_id?: string | null;
  session_id?: string | null;
  tournament_id?: string | null;
  reason?: string | null;
  received_at?: string;
}

/** Exactly how this amount is marked on this seat, or null: Mark paid there would take another amount, or it is not one clear thing. */
export function seatTakes(session: SessionRow, m: SeatMoney | null, shares: ExtraShare[], cents: number): { which: SeatsMarked; extCents: number } | null {
  if (!m || m.paid || cents <= 0) return null;
  // An open late fee is paid like a seat, all of it.
  if (lateFeeKind(m.row, session)) return dueOf(m) === cents ? { which: 'all', extCents: 0 } : null;
  if (m.row.status !== 'confirmed' || session.status === 'canceled' || dueOf(m) <= 0) return null;
  const extra = withExtra(m, shares, cents, false);
  if (extra === 'unclear') return null;
  if (extra) return extra;
  const which = whichSeats(m, cents);
  return which ? { which, extCents: 0 } : null;
}

/** The whole of what this seat owes and how it is marked (an I paid's extra time goes with it), or null: nothing owed, or not one clear thing. */
export function seatInFull(session: SessionRow, m: SeatMoney | null, shares: ExtraShare[]): { cents: number; which: SeatsMarked; extCents: number } | null {
  const cents = m ? dueOf(m) + claimedVia(shares, m.row.id) : 0;
  const takes = seatTakes(session, m, shares, cents);
  return takes && { cents, ...takes };
}

/** What this payment has on its games now, given back when it comes off (Change game). */
export interface Back {
  playerId: string;
  games: { id: string; cents: number }[];
}

/**
 * Every TWO games of one player that add up to exactly this amount, each paid in full (Alex, Dec 24): never a part of a game, never three (Cloudflare's
 * 50 database calls). `back`: the games this payment is on count as owed again, but the very pair it is on is no change.
 */
export function pairsOf(p: Picture, cents: number, back?: Back): VenmoFit[] {
  const tz = p.group.timezone;
  const all = [...p.rosters.values()].flat();
  const out: (VenmoFit & { at: string })[] = [];
  for (const { id, display_name } of p.players) {
    if (id === p.organizerId) continue;
    const shares = extraShares(all.filter((r) => r.player_id === id));
    const mine = back?.playerId === id ? back.games : [];
    const owed: { id: string; at: string; cents: number }[] = [];
    for (const session of p.sessions) {
      const roster = p.rosters.get(session.id) ?? [];
      const row = roster.find((r) => r.player_id === id);
      if (!row) continue;
      const due = row.payment_status === 'paid' && !row.self_paid_at ? 0 : (seatInFull(session, seatMoney(session, roster, p.group, p.ledger, id), shares)?.cents ?? 0);
      const total = due + (mine.find((g) => g.id === session.id)?.cents ?? 0);
      if (total > 0 && total < cents) owed.push({ id: session.id, at: session.starts_at, cents: total });
    }
    owed.sort((a, b) => a.at.localeCompare(b.at));
    const day = (g: { at: string }) => formatShortDate(g.at, tz);
    // Two games on one day need their times to be told apart.
    const label = (g: { id: string; at: string }) => (owed.some((x) => x.id !== g.id && day(x) === day(g)) ? `${day(g)}, ${formatTime(g.at, tz)}` : day(g));
    for (const [i, a] of owed.entries())
      for (const b of owed.slice(i + 1))
        if (a.cents + b.cents === cents && !(mine.length === 2 && [a, b].every((g) => mine.some((x) => x.id === g.id))))
          out.push({ playerId: id, name: display_name, sessionId: a.id, alsoId: b.id, label: `${label(a)}${PAIR}${label(b)}`, at: a.at });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).map(({ at: _, ...f }) => f);
}

/** What Mark paid would take on this player's ticket now, from the organizer's own card (server/tournamentTickets.ts ticketAnswerNow checks it again). */
function ticketTakes(p: Picture, playerId: string): number {
  const t = p.tour;
  if (!t || t.quick || playerId === p.organizerId) return 0;
  const k = t.tickets?.find((x) => x.playerId === playerId);
  if (k?.out || k?.organizer) return 0;
  if (k && k.claimCents > 0) return k.claimCents;
  if (t.status !== 'tickets' || t.closed || t.visibility !== 'all' || !p.tourForAll || !t.signups.some((s) => s.playerId === playerId)) return 0;
  const on = k ? k.creditCents + k.paidCents : 0;
  return Math.max(0, (k && on > 0 ? k.priceCents : (t.priceNowCents ?? t.ticketCents)) - on);
}

/** Every game and ticket where this amount is exactly what a player owes, soonest game first. */
export function fitsOf(p: Picture, cents: number): VenmoFit[] {
  const tz = p.group.timezone;
  const name = new Map(p.players.map((x) => [x.id, x.display_name]));
  const all = [...p.rosters.values()].flat();
  const out: (VenmoFit & { at: string })[] = [];
  for (const session of p.sessions) {
    const roster = p.rosters.get(session.id) ?? [];
    for (const row of roster) {
      if (row.player_id === p.organizerId || !name.has(row.player_id) || (row.payment_status === 'paid' && !row.self_paid_at)) continue;
      const m = seatMoney(session, roster, p.group, p.ledger, row.player_id);
      if (!m || !seatTakes(session, m, extraShares(all.filter((r) => r.player_id === row.player_id)), cents)) continue;
      out.push({ playerId: row.player_id, name: name.get(row.player_id)!, sessionId: session.id, label: formatShortDate(session.starts_at, tz), at: session.starts_at });
    }
  }
  if (p.tour) {
    for (const s of p.tour.signups) if (ticketTakes(p, s.playerId) === cents) out.push({ playerId: s.playerId, name: name.get(s.playerId) ?? s.name, tournamentId: p.tour.id, label: p.tour.name, at: '9' });
  }
  out.sort((a, b) => a.at.localeCompare(b.at) || a.name.localeCompare(b.name));
  return out.map(({ at, ...f }) => {
    // Two games on one day need their times to be told apart.
    const twin = f.sessionId && out.some((x) => x.playerId === f.playerId && x.label === f.label && x.sessionId !== f.sessionId);
    return twin ? { ...f, label: `${f.label}, ${formatTime(at, tz)}` } : f;
  });
}

/**
 * Zip 195: nothing of this player's is exactly this amount, and it is the up-front price of ONE game of theirs that finalized cheaper: that game. Two
 * such games, or a payment that names another one: nothing.
 */
function overOf(p: Picture, cents: number, playerId: string, names: string | null | undefined): VenmoFit[] {
  const all = oversOf(p, playerId, cents);
  if (all.length !== 1 || (names && names !== all[0].session.id)) return [];
  const { session, money } = all[0];
  return [{ playerId, name: p.players.find((x) => x.id === playerId)!.display_name, sessionId: session.id, label: formatShortDate(session.starts_at, p.group.timezone), owesCents: money.owedCents }];
}

/** Who the sender is, as sure as their own name: the one player, or whether anyone here even has their first name. */
export function senderOf(players: readonly PlayerRow[], payer: string | null, taughtId: string | null): { player: PlayerRow | null; stranger: boolean } {
  if (!payer) return { player: null, stranger: false };
  const list = players.map((p) => ({ id: p.id, display_name: p.display_name, venmo_handle: p.venmo_handle, taught: p.id === taughtId }));
  const hit = payerIs(list, payer, []);
  const player = hit ? (players.find((p) => p.id === hit.player.id) ?? null) : null;
  const first = nameWords(payer)[0];
  return { player, stranger: !player && !players.some((p) => nameWords(p.display_name)[0] === first) };
}

/** Which mark-up a payment gets: its player's own games, the likely one, and everyone it could be for. `without`: the game it is on now (Change game). */
export function pickOf(p: Picture, pay: PickFor, taughtId: string | null, ignoredBefore = 0, without?: { playerId: string; sessionId?: string | null; tournamentId?: string | null; all?: string[]; games?: Back['games'] }): VenmoPick {
  const single = fitsOf(p, pay.amount_cents).filter(
    (f) => !without || f.playerId !== without.playerId || (f.sessionId ? f.sessionId !== without.sessionId && !without.all?.includes(f.sessionId) : f.tournamentId !== without.tournamentId),
  );
  // The rest of a payment whose first part is marked is for one more thing only.
  const pairs = (pay.reason as VenmoReason) === 'rest' ? [] : pairsOf(p, pay.amount_cents, without && { playerId: without.playerId, games: without.games ?? [] });
  const exact = [...single, ...pairs];
  const sender = senderOf(p.players, pay.payer, taughtId);
  // The site's own note names the player; else the sender is the player.
  const note = pay.note ? readSiteNote(pay.note) : null;
  const named = note ? whoIs(p.players.map((x) => ({ ...x, taught: x.id === taughtId })), note.name, pay.payer ?? '') : null;
  const id = without?.playerId ?? pay.player_id ?? (named && 'player' in named ? named.player.id : (sender.player?.id ?? null));
  const player = id && id !== p.organizerId ? p.players.find((x) => x.id === id) : undefined;
  const over = player && !without && (pay.reason as VenmoReason) !== 'rest' && !exact.some((f) => f.playerId === player.id) ? overOf(p, pay.amount_cents, player.id, pay.session_id) : [];
  const fits = [...exact, ...over];
  const mine = fits.filter((f) => f.playerId === player?.id);
  const spot = mine.find((f) => !f.alsoId && (f.sessionId ? f.sessionId === pay.session_id : f.tournamentId === pay.tournament_id));
  // Likely (Alex): their one game that fits, or the only thing anybody owes at exactly that amount. Never when the site already saw more than one
  // answer, or money counted by hand, for it ('many').
  // Nor on a seat with guests where one share was marked since it came: maybe with this very money.
  const shareOn = (sessionId: string, f: VenmoFit) => {
    const row = p.rosters.get(sessionId)?.find((r) => r.player_id === f.playerId);
    return !!row?.guest_name && (row.payment_status !== 'paid' || !!row.self_paid_at) && (row.payment_updated_at ?? '') >= (pay.received_at ?? '9') && p.ledger.some((e) => e.sessionId === sessionId && e.playerId === f.playerId && e.reason === 'cash' && !e.endedAt);
  };
  const shareSince = (f: VenmoFit) => [f.sessionId, f.alsoId].some((id) => !!id && shareOn(id, f));
  const one =
    without || (pay.reason as VenmoReason) === 'many' ? undefined : player && mine.length ? (spot ?? (mine.length === 1 ? mine[0] : undefined)) : (!player || !note) && fits.length === 1 ? fits[0] : undefined;
  // Nor when somebody was marked paid by hand for exactly this since it came: maybe with this very money (server/venmoHand.ts answers it when the
  // sender is surely that player; "Robert Smith" may be Bob).
  const byHandSince =
    !!one &&
    p.sessions.some((s) =>
      (p.rosters.get(s.id) ?? []).some(
        (r) =>
          r.player_id !== p.organizerId &&
          (!player || r.player_id === player.id) &&
          r.payment_status === 'paid' &&
          !r.self_paid_at &&
          (r.paid_at ?? '') >= (pay.received_at ?? '9') &&
          // (For two games, any one of them.)
          (!!one.alsoId || Number(r.payment_amount_cents) >= (one.owesCents ?? pay.amount_cents)) &&
          !p.byMail?.has(`${r.player_id}:${s.id}`) &&
          !p.byMail?.has(`${r.player_id}:`),
      ),
    );
  const likely = one && !byHandSince && !shareSince(one) ? one : undefined;
  return {
    fits,
    ...(player ? { player: { id: player.id, name: player.display_name } } : {}),
    ...(likely ? { likely: fits.indexOf(likely) } : {}),
    ...(sender.stranger && ignoredBefore >= 2 ? { always: pay.payer!.trim().split(/\s+/)[0] } : {}),
  };
}
