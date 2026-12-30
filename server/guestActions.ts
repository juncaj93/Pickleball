// Zip 42 "Guest spot" (shared/guestSpot.ts): adding and removing a guest. Every money move for the pair is on the HOST's own seat.
//
// Add (the organizer, or the host before the start; switch on): the guest takes a spot when there is room, up to 3 per host (Zip 179). A host
// who already paid stays at what they paid and owes the guest's $14 (the same move a price going up makes), so nothing is lost or counted twice.
// Remove (the host from their card while the switch is on, or the organizer any time): the guest comes off; a seat that holds more than its
// shares now gives the rest back to the host as credit (a paid $28 gives $14 back); an unpaid seat simply owes $14 less.

import { alertsCleanupOn } from './alertsCleanup';
import { dropWorthPing } from '../shared/alertsCleanup';
import { inHeads } from '../shared/autoIn';
import { byPayment, handMarked, handUnmarked } from './venmoHand';
import type { Ctx } from './context';
import { requireAdmin } from './auth';
import { HttpError } from './http';
import * as v from './validate';
import { creditBackLeft, holdShortCashStatements, splitSeatStatements, USABLE } from './credit';
import { takeBackPlacedStatements } from './creditNext';
import type { D1PreparedStatement } from './db';
import { newId } from './crypto';
import { GUESTS_OWED, guestSqlText } from './guestSql';
import { audit, flatOf, getSession, type GroupRow, loadRoster, organizerIdOf, orgFirstName, priceOf, type RosterRow, type SessionRow, settingsOf, sharesFor } from './repo';
import { applyPayment } from './admin';
import { moneyPicture } from './credit';
import { seatCredit } from '../shared/credit';
import { auditSubClears, subClearStatements, subCleared } from './roster';
import { confirmedHeads, guestSpotFlags, hasGuestColumns, nextClaimSeq, setGuestSpotForAll, trimSeatStatements } from './guestSpot';
import { MAX_PLAYERS_LIMIT } from '../shared/spots';
import { dbLimitMessage } from '../shared/zip10';
import { cleanGuestName, GUEST_NAME_MAX, type GuestPack, guestsInOf, guestsLateOf, guestsOf, guestsPayingOf, headCount, MAX_GUESTS, namesAnd, packGuests, sameGuest, seatUnits, sharesPaid } from '../shared/guestSpot';
import { FEE_MIN_PLAYERS, lateFeeCutoffMs } from '../shared/lateFees';
import { LEAVES_SHORT, lateFeesFor } from './lateFees';
import { connected, prefsOfGroup, sendDropAlert } from './alerts';
import { isPretend } from './pretend';
import { alertWhen } from '../shared/alerts';
import { confirmedOf } from './repo';

function sqlText(value: string): string {
  if (!/^[0-9A-Za-z:.\-]+$/.test(value)) throw new Error('unsafe sql text');
  return `'${value}'`;
}

async function needColumns(ctx: Ctx) {
  if (!(await hasGuestColumns(ctx.db))) throw new HttpError(409, 'needs_migration', 'Guest spot needs its database change first (migration 0021).');
}

/** PUT /api/admin/guest-spot-switch { on }: the Settings > Feature switches row. */
export async function setGuestSpotSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const on = v.bool(body.on, 'on');
  // Turning it on before the database change would only show buttons that answer "needs its database change": say so instead.
  if (on) await needColumns(ctx);
  await setGuestSpotForAll(ctx.db, group.id, on, ctx.nowIso);
  await audit(ctx.db, group.id, null, on ? 'guest_spot_on' : 'guest_spot_off', {}, ctx.nowIso);
  return { ok: true, on };
}

/** Zip 187: the most past guests offered as buttons. */
const PAST_GUESTS_SHOWN = 8;

/**
 * GET /api/admin/players/:id/past-guests: this host's own past guests, newest game first, each name once (the buttons on "Add a guest").
 * Asked only when that sheet opens. Read only, and only this host's seats: never the player list, never another host's guests.
 */
export async function pastGuests(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const playerId = v.id(ctx.params.id, 'player');
  if (!(await ctx.db.prepare('SELECT 1 FROM players WHERE id = ? AND group_id = ?').bind(playerId, group.id).first())) throw new HttpError(404, 'player_not_found', 'Player not found.');
  if (!(await guestSpotFlags(ctx, group.id)).on || !(await hasGuestColumns(ctx.db))) return { names: [] as string[] };
  const { results } = await ctx.db
    .prepare(
      `SELECT sp.status, sp.guest_name, sp.guest_status FROM session_players sp JOIN sessions s ON s.id = sp.session_id
       WHERE sp.player_id = ?1 AND s.group_id = ?2 AND sp.guest_name IS NOT NULL ORDER BY s.starts_at DESC LIMIT 40`,
    )
    .bind(playerId, group.id)
    .all<{ status: string; guest_name: string; guest_status: string | null }>();
  const names: string[] = [];
  for (const g of results.flatMap((r) => guestsOf(r).reverse())) if (!names.some((n) => sameGuest(n, g.name))) names.push(g.name);
  return { names: names.slice(0, PAST_GUESTS_SHOWN) };
}

/** POST /api/admin/sessions/:id/guest { playerId, name }: "Add a guest" on the Players sheet. */
export async function addGuest(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (!(await guestSpotFlags(ctx, group.id)).on) throw new HttpError(403, 'guest_spot_off', 'Guest spot is off.');
  await needColumns(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'That game is gone. Look again.');
  return addGuestCore(ctx, group, session, v.id(body.playerId, 'playerId'), body.name);
}

/**
 * Put a guest on a host's seat, any time, also after Finalize. Only the organizer adds guests (Alex, Dec 22): not exported, so the one way in is
 * addGuest above, behind requireAdmin. Zip 179 (Alex): up to 3, and whatever the host already paid stays paid: the guest is a new share owed at the game's price (after Finalize: that game's final price).
 */
async function addGuestCore(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string, rawName: unknown) {
  await needColumns(ctx);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  const name = cleanGuestName(rawName);
  if (!name) throw new HttpError(400, 'invalid_guest_name', `Type the guest’s first name (letters only, up to ${GUEST_NAME_MAX}).`);
  const roster = await loadRoster(ctx.db, session.id);
  const host = roster.find((r) => r.player_id === playerId);
  if (!host || host.status !== 'confirmed') throw new HttpError(409, 'not_in_session', 'Only someone who is in this game can bring a guest.');
  if (session.finalized_at && host.played !== 1) throw new HttpError(409, 'not_in_session', `${host.display_name} didn’t play in this game.`);
  const who = `${host.display_name} already has`;
  const full = () => new HttpError(409, 'guest_limit', `${who} ${MAX_GUESTS} guests for this game.`);
  if (guestsInOf(host).length >= MAX_GUESTS) throw full();
  const had = guestsOf(host);
  // Round 3: a host who still owes a removed guest's spot: the new guest fills that very spot (the host's own debt ends, nobody else's); the
  // same guest coming back fills their own. Not after Finalize: that spot is settled, and a guest added then is always a new amount owed.
  const late = session.finalized_at ? [] : guestsLateOf(host);
  const fills = late.find((g) => sameGuest(g.name, name)) ?? late[0];
  if (session.finalized_at && had.length >= MAX_GUESTS) throw full();
  if (had.some((g) => g.name !== fills?.name && sameGuest(g.name, name))) throw new HttpError(409, 'same_guest', `${who} a guest named ${name}.`);
  const settings = settingsOf(group);
  // No waitlist (Zip 113): the guest takes a real spot now or the add is refused at the database's 12.
  const max = MAX_PLAYERS_LIMIT;
  const noRoom = () => new HttpError(409, 'game_limit', dbLimitMessage(orgFirstName(group)));
  if (headCount(confirmedOf(roster)) >= max) throw noRoom();
  const flat = flatOf(session, settings);
  const share = session.finalized_at ? (session.final_price_cents ?? flat) : flat;
  const organizerId = await organizerIdOf(ctx.db, group);
  const now = ctx.nowIso;
  const list = [...had.filter((g) => g.name !== fills?.name), { name, ...(session.finalized_at ? { after: true } : {}) }];
  const pack = packGuests(list, !!session.finalized_at);
  const units = seatUnits({ ...host, ...pack });
  const done = `EXISTS (SELECT 1 FROM session_players g WHERE g.id = ${sqlText(host.id)} AND g.status = 'confirmed' AND g.updated_at = ${sqlText(now)} AND g.guest_name = ${guestSqlText(pack.guest_name)})`;
  // After Finalize, a seat that got money back: its payment becomes the final price first (server/credit.ts 'final_kept'), so the host's own seat
  // stays paid, the credit stays theirs, and the new guest is owed at exactly the final price.
  const settle = session.finalized_at && playerId !== organizerId ? await settleFinalBack(ctx, group, session, host, done) : [];
  const out = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE session_players SET guest_name = ?2, guest_status = ?6, guest_first = ?7, guest_played = ?8,
           guest_seq = ${nextClaimSeq(true)}, guest_at = CASE WHEN ${GUESTS_OWED('session_players')} > 1 THEN guest_at ELSE ?3 END, updated_at = ?3
         WHERE id = ?5 AND session_id = ?1 AND status = 'confirmed' AND guest_name IS ?9 AND guest_status IS ?10
           AND ${confirmedHeads(true)} < ?4
           AND (SELECT status FROM sessions WHERE id = ?1) <> 'canceled' AND (SELECT finalized_at FROM sessions WHERE id = ?1) IS ?11
           ${session.finalized_at ? "AND payment_status || ':' || COALESCE(payment_amount_cents, '') || ':' || COALESCE(self_paid_at, '') || ':' || COALESCE(refunded_at, '') = ?12" : ''}`,
      )
      .bind(
        session.id, pack.guest_name, now, max, host.id, pack.guest_status, pack.guest_first, pack.guest_played, host.guest_name ?? null, host.guest_status ?? null, session.finalized_at ?? null,
        ...(session.finalized_at ? [`${host.payment_status}:${host.payment_amount_cents ?? ''}:${host.self_paid_at ?? ''}:${host.refunded_at ?? ''}`] : []),
      ),
    ...settle,
    // The seat now costs one more share. Paid already: held at what it paid, owes the rest (never the organizer's court payment). An I paid
    // nobody confirmed stays as it is: the seat owes what is above it.
    ...holdShortCashStatements(ctx.db, {
      sessionId: session.id,
      feeCents: share * units,
      nowIso: now,
      playerId,
      organizerId,
      seatWhere: (sp) => `${sp}.updated_at = ?1 AND ${sp}.guest_name = ${guestSqlText(pack.guest_name)} AND ${sp}.status = 'confirmed'`,
    }),
    // A guest taking a spot is a sub (shared/lateFees.ts rule 3): it clears the oldest open late-drop debt of the game, like any player would.
    // Not after Finalize: that game's debts were settled by who played.
    ...(fills || session.finalized_at ? [] : subClearStatements(ctx.db, { groupId: group.id, organizerId, priceCents: flat }, session.id, playerId, now, true, true)),
  ]);
  if (out[0].meta.changes !== 1) {
    const fresh = await loadRoster(ctx.db, session.id);
    const seat = fresh.find((r) => r.player_id === playerId);
    if (seat && guestsInOf(seat).length >= MAX_GUESTS) throw full();
    if (headCount(confirmedOf(fresh)) >= max) throw noRoom();
    throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  }
  if (!fills && !session.finalized_at && subCleared(out, out.length - 6, true)) await auditSubClears(ctx.db, group.id, session.id, playerId, now, flat);
  await audit(ctx.db, group.id, session.id, 'guest_added', { player: host.display_name, playerId, guest: name, ...(session.finalized_at ? { afterFinalize: true } : {}), ...(playerId === organizerId ? { organizer: true } : {}) }, now);
  return { ok: true, guest: { name, status: 'confirmed' } };
}

/**
 * Zip 179: a finalized seat that paid $14 at an $11 final price holds $14 with $3 back as credit. A guest added now makes the seat owe another
 * $11, so its payment is written down as what the game kept ($11) and the $3 stays in the pot as it is ('final_kept'). No money moves.
 */
async function settleFinalBack(ctx: Ctx, group: GroupRow, session: SessionRow, host: RosterRow, guard: string): Promise<D1PreparedStatement[]> {
  if (host.payment_status !== 'paid' || host.refunded_at || host.self_paid_at) return [];
  const back = await creditBackLeft(ctx.db, session.id, host.player_id);
  if (back <= 0) return [];
  const { results } = await ctx.db
    .prepare("SELECT id, amount_cents, reason FROM credit_ledger WHERE kind = 'used' AND session_id = ? AND player_id = ? AND ended_at IS NULL ORDER BY created_at, rowid")
    .bind(session.id, host.player_id)
    .all<{ id: string; amount_cents: number; reason: string | null }>();
  const seat = {
    playerId: host.player_id,
    paid: true,
    paymentCents: host.payment_amount_cents ?? 0,
    used: results.filter((x) => x.reason !== 'cash').map((x) => ({ id: x.id, cents: x.amount_cents })),
    heldCashCents: results.filter((x) => x.reason === 'cash').reduce((sum, x) => sum + x.amount_cents, 0),
  };
  return [
    ctx.db
      .prepare(`UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'undone' WHERE kind = 'kept' AND reason = 'finalized' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND ${guard}`)
      .bind(ctx.nowIso, session.id, host.player_id),
    ...splitSeatStatements(ctx.db, {
      groupId: group.id,
      sessionId: session.id,
      seat,
      priceCents: seat.paymentCents - back,
      nowIso: ctx.nowIso,
      guard,
      reason: 'dropped',
      keptReason: 'final_kept',
      playedCount: session.final_played_count ?? null,
    }).statements,
  ];
}

/** Zip 179: the last guest added after Finalize came off a seat that is paid: its payment reads as it did right after Finalize again. */
function unsettleFinalBack(ctx: Ctx, session: SessionRow, playerId: string, priceCents: number, keptCents: number, guard: string): D1PreparedStatement[] {
  const now = ctx.nowIso;
  const back = `EXISTS (SELECT 1 FROM session_players p WHERE p.session_id = ?2 AND p.player_id = ?3 AND p.payment_status = 'paid' AND p.payment_updated_at = ?1 AND p.payment_amount_cents = ${Math.trunc(priceCents + keptCents)}) AND ${guard}`;
  return [
    ctx.db
      .prepare(
        `UPDATE session_players SET payment_amount_cents = ${Math.trunc(priceCents + keptCents)}, payment_updated_at = ?1, updated_at = ?1
         WHERE session_id = ?2 AND player_id = ?3 AND payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at IS NULL AND payment_amount_cents = ${Math.trunc(priceCents)} AND ${guard}
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'kept' AND reason = 'final_kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL) = ${Math.trunc(keptCents)}`,
      )
      .bind(now, session.id, playerId),
    ctx.db.prepare(`UPDATE credit_ledger SET reason = 'finalized' WHERE kind = 'kept' AND reason = 'final_kept' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND ?1 = ?1 AND ${back}`).bind(now, session.id, playerId),
    ctx.db.prepare(`UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'undone' WHERE reason = 'cash' AND session_id = ?2 AND player_id = ?3 AND ended_at IS NULL AND ${back}`).bind(now, session.id, playerId),
  ];
}

/** Zip 179: what Finalize gave back to this seat before a guest was added to it afterwards (0: none). */
async function finalKept(ctx: Ctx, sessionId: string, playerId: string): Promise<number> {
  const row = await ctx.db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE kind = 'kept' AND reason = 'final_kept' AND session_id = ? AND player_id = ? AND ended_at IS NULL")
    .bind(sessionId, playerId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/**
 * Take a host's guest off (the host or the organizer). Returns what came back as credit. `by` 'host' sends the organizer one Telegram line.
 * Zip 179: `guestName` says which one; missing (an older page): the only one there is, else "look again".
 */
export async function removeGuestCore(ctx: Ctx, group: GroupRow, session: SessionRow, playerId: string, by: 'host' | 'organizer', guestName?: string) {
  await needColumns(ctx);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  if (by === 'host' && ctx.nowMs >= Date.parse(session.starts_at)) throw new HttpError(409, 'session_started', `This game already started. Ask ${orgFirstName(group)}.`);
  const roster = await loadRoster(ctx.db, session.id);
  const host = roster.find((r) => r.player_id === playerId);
  // Round 3: the organizer can also take off a guest whose spot is still owed (removed late): that clears the $14 like a Clear would.
  const mine = host?.status === 'confirmed' ? guestsOf(host).filter((g) => !g.late || by === 'organizer') : [];
  const named = guestName === undefined ? mine : mine.filter((g) => g.name === guestName);
  if (named.length > 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  const target = named[0];
  if (session.finalized_at && !target?.after) throw new HttpError(409, 'finalized', 'This game is finalized. Reopen it to change who played.');
  if (!host || !target) throw new HttpError(409, 'no_guest', 'There is no guest to remove.');
  const guest = target.name;
  const wasIn = !target.late;
  const now = ctx.nowIso;
  const settings = settingsOf(group);
  const organizerId = await organizerIdOf(ctx.db, group);
  const flat = flatOf(session, settings);
  const share = session.finalized_at ? (session.final_price_cents ?? flat) : flat;
  const rest = guestsOf(host).filter((g) => g.name !== target.name);
  const gone = packGuests(rest, !!session.finalized_at);
  const priceCents = share * seatUnits({ ...host, ...gone });
  // An I paid nobody confirmed is a claim, not money: only when the seat would cost less than it must Alex answer it first.
  if (host.payment_status === 'paid' && !host.refunded_at && host.self_paid_at && (host.payment_amount_cents ?? 0) > priceCents)
    throw new HttpError(
      409,
      'unconfirmed_paid',
      by === 'host' ? `Your I paid is still waiting for ${orgFirstName(group)}. Ask ${orgFirstName(group)} to remove your guest.` : `${host.display_name} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it first.`,
    );
  // Round 3 (Alex): the host removing their guest after 10:00 PM the night before (late fees on) when that leaves the game below 4: the guest's share
  // stays owed on the host's seat ('late') until someone takes the spot (shared/guestSpot.ts guestOwed). The statement decides, so two taps
  // at the same moment can't both see "still 4". The organizer removing a guest never makes a debt (like Remove for a player).
  const lateTap =
    by === 'host' && wasIn && playerId !== organizerId && ctx.nowMs >= lateFeeCutoffMs(session.starts_at, group.timezone) && (await lateFeesFor(ctx, group.id)) ? 1 : 0;
  const stays = `(?5 = 1 AND ${LEAVES_SHORT('session_players.session_id', 'session_players.id', true, FEE_MIN_PLAYERS - guestsInOf(host).length)})`;
  const late = packGuests(guestsOf(host).map((g) => (g.name === target.name ? { name: g.name, late: true } : g)));
  const guard = `EXISTS (SELECT 1 FROM session_players g WHERE g.id = ${sqlText(host.id)} AND g.status = 'confirmed' AND g.updated_at = ${sqlText(now)} AND g.guest_name IS ${guestSqlText(gone.guest_name)} AND g.guest_status IS ${gone.guest_status ? `'${gone.guest_status}'` : 'NULL'})`;
  // The seat goes back to one share less: what it holds above that comes back as credit (the organizer's seat never holds group money).
  const trim =
    playerId !== organizerId
      ? await trimSeatStatements(ctx.db, { groupId: group.id, sessionId: session.id, playerId, priceCents, nowIso: now, guard, seatStatus: 'confirmed', reason: 'dropped' })
      : { statements: [], backCents: 0 };
  const kept = session.finalized_at && !rest.some((g) => g.after) ? await finalKept(ctx, session.id, playerId) : 0;
  const pick = (yes: string, no: string) => `CASE WHEN ${stays} THEN ${yes} ELSE ${no} END`;
  const out = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE session_players SET guest_name = ${pick('?6', '?7')}, guest_status = ${pick('?8', '?9')}, guest_first = ${pick('?10', '?11')},
           guest_seq = CASE WHEN ?7 IS NULL THEN NULL ELSE guest_seq END, guest_played = ?12, guest_at = CASE WHEN ${GUESTS_OWED('session_players')} > ${wasIn ? 0 : 1} THEN guest_at ELSE ?2 END, updated_at = ?2
         WHERE id = ?1 AND status = 'confirmed' AND guest_status = ?3 AND guest_name = ?4 AND (SELECT finalized_at FROM sessions WHERE id = session_players.session_id) IS ?13
           AND NOT (payment_status = 'paid' AND refunded_at IS NULL AND self_paid_at IS NOT NULL AND COALESCE(payment_amount_cents, 0) > ${Math.trunc(priceCents)})`,
      )
      .bind(host.id, now, host.guest_status ?? null, host.guest_name ?? null, lateTap, late.guest_name, gone.guest_name, late.guest_status, gone.guest_status, late.guest_first, gone.guest_first, gone.guest_played, session.finalized_at ?? null),
    ...trim.statements,
    ...(kept > 0 ? unsettleFinalBack(ctx, session, playerId, priceCents, kept, guard) : []),
  ]);
  if (out[0].meta.changes !== 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  // A credit entry only goes in when this batch's own change held (its guard): read back what really came back.
  const back = trim.backCents > 0 ? await creditBackAt(ctx, session.id, playerId, now) : 0;
  const after = lateTap === 1 ? await ctx.db.prepare('SELECT * FROM session_players WHERE id = ?').bind(host.id).first<RosterRow>() : null;
  const owed = !!after && guestsLateOf(after).some((g) => g.name === guest);
  const owedCents = owed ? flat : 0;
  await audit(
    ctx.db,
    group.id,
    session.id,
    'guest_removed',
    { player: host.display_name, playerId, guest, by, ...(playerId === organizerId ? { organizer: true } : {}), ...(back > 0 ? { creditBackCents: back } : {}), ...(owed ? { lateOwesCents: owedCents } : {}), ...(!wasIn ? { clearedLate: true } : {}) },
    now,
    by === 'host' ? host.display_name : 'organizer',
  );
  // Zip 49 (F-3): "(guest removed)", not "(dropped out)": the host is still in.
  if (back > 0) await audit(ctx.db, group.id, session.id, 'credit_back', { player: host.display_name, playerId, amountCents: back, reason: 'guest_removed' }, now);

  // Zip 133: the organizer removing his own guest (from his own player card) is his own tap: silent, like every organizer tap.
  if (by === 'host' && playerId !== organizerId) await notifyGuestRemoved(ctx, group, session, host.display_name, guest, wasIn);
  return { ok: true, guest, creditBackCents: back, ...(owed ? { lateOwesCents: owedCents } : {}) };
}

/** What came back to the host as credit at `now` from this game (cash that became credit, plus credit that went back to the pot). */
async function creditBackAt(ctx: Ctx, sessionId: string, playerId: string, now: string): Promise<number> {
  const row = await ctx.db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE session_id = ?1 AND player_id = ?2 AND kind = 'kept' AND reason = 'dropped' AND created_at = ?3) +
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE session_id = ?1 AND player_id = ?2 AND kind = 'used' AND COALESCE(reason, '') <> 'cash' AND ended_at = ?3 AND ended_reason = 'dropped') -
         (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE session_id = ?1 AND player_id = ?2 AND kind = 'used' AND COALESCE(reason, '') <> 'cash' AND created_at = ?3 AND ended_at IS NULL) AS c`,
    )
    .bind(sessionId, playerId, now)
    .first<{ c: number }>();
  return Math.max(0, row?.c ?? 0);
}

/** DELETE-like POST /api/admin/sessions/:id/guest/remove { playerId }: the organizer takes a guest off (switch on or off: a guest can always be cleaned up). */
export async function adminRemoveGuest(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'That game is gone. Look again.');
  return removeGuestCore(ctx, group, session, v.id(body.playerId, 'playerId'), 'organizer', typeof body.guest === 'string' ? body.guest : undefined);
}

/** "Rowan removed guest Sam from Thu Nov 12, 9:30 PM. 4 in now." One line to the organizer; never from the demo or Pretend. */
export function guestRemovedMessage(host: string, guest: string, when: string, n: number): string {
  return `${host} removed guest ${guest} from ${when}. ${n < 4 ? `${n} in now, under 4.` : `${n} in now.`}`;
}

async function notifyGuestRemoved(ctx: Ctx, group: GroupRow, session: SessionRow, host: string, guest: string, wasIn: boolean) {
  try {
    if (ctx.env.SANDBOX || isPretend(ctx.db) || !connected(ctx.env)) return;
    const prefs = await prefsOfGroup(ctx.db, group.id);
    if (!prefs.enabled) return;
    const n = inHeads(confirmedOf(await loadRoster(ctx.db, session.id)));
    // Zip 123 (Alerts cleanup on): a guest leaving is a drop like any other: a ping only when it leaves fewer than 4 in.
    if (!dropWorthPing(n) && (await alertsCleanupOn(ctx, group.id))) return;
    // Zip 212: a guest leaving after the final-call time can be the final call too (server/alerts.ts sendDropAlert).
    ctx.waitUntil(sendDropAlert(ctx, group, session, guestRemovedMessage(host, guest, alertWhen(session.starts_at, group.timezone), n), wasIn ? n + 1 : n, n));
  } catch {
    // An alert is never worth failing a tap over.
  }
}

// ---------- Round 2: one person's $14 on a seat with guests (Players sheet, each row its own Mark paid / Unmark) ----------
// The money stays ONE record on the host's seat. Some shares paid while others still owe is the state the site already uses for "paid $14 of
// $28": the seat is unpaid with that money held against it as a 'cash' pair (the pot does not change), so it owes only the rest. Which people the
// held money belongs to: guests marked paid first, then the host, then the other guests (shared/guestSpot.ts sharesPaid). Paying the last share is
// the ordinary Mark paid (the seat paid in full).

/** POST /api/admin/sessions/:id/guest/share { playerId (the host), who: 'host' | 'guest', guest?: name, paid }. */
export async function setGuestShare(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  await needColumns(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'That game is gone. Look again.');
  const who = v.oneOf(body.who, 'who', ['host', 'guest'] as const);
  // An older page names no guest: fine while there is only one.
  return setSharesFor(ctx, group, session, { playerId: v.id(body.playerId, 'playerId'), host: who === 'host', guests: who === 'host' ? [] : typeof body.guest === 'string' ? [body.guest] : null, paid: v.bool(body.paid, 'paid') });
}

/**
 * The same, after the sign-in, for any of the people on the seat at once. Zip 175: a Venmo payment for only some of the shares comes through here,
 * so it does exactly what those rows' Mark paid does. `auditExtra` adds to the History line's details (`venmo: true`).
 */
export async function setSharesFor(ctx: Ctx, group: GroupRow, session: SessionRow, ask: { playerId: string; host: boolean; guests: string[] | null; paid: boolean; /** Refused when these people do not owe exactly this now. */ expectCents?: number }, auditExtra?: Record<string, unknown>) {
  const { playerId, paid } = ask;
  // Zip 186: marked by hand, so a Venmo payment that is this very money follows (server/venmoHand.ts).
  const hand = !byPayment(auditExtra);
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled.');
  const organizerId = await organizerIdOf(ctx.db, group);
  if (playerId === organizerId) throw new HttpError(409, 'organizer_pays_court', 'You pay the venue: there is no share to mark.');
  const roster = await loadRoster(ctx.db, session.id);
  const row = roster.find((r) => r.player_id === playerId);
  const people = row ? guestsPayingOf(row) : [];
  if (!row || !people.length) {
    // No guest any more (it came off, or did not play): the seat is one person, the ordinary Mark paid.
    if (!ask.host) throw new HttpError(409, 'no_guest', 'There is no guest share to mark.');
    return applyPayment(ctx, group, session, playerId, paid, null, undefined, null, null, auditExtra);
  }
  if (ask.guests === null && people.length > 1) throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  const names = ask.guests ?? [people[0].name];
  if (names.some((n) => !people.some((g) => g.name === n))) throw new HttpError(409, 'no_guest', 'There is no guest share to mark.');
  const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
  if (price === undefined) throw new HttpError(409, 'not_confirmed', 'Only confirmed players owe money.');
  const ledger = (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger;
  const seat = seatCredit(ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
  const onSeat = seat.usedCents + seat.cashCents;
  const isPaid = row.payment_status === 'paid' && !row.refunded_at;
  const payment = isPaid ? (row.payment_amount_cents ?? 0) : 0;
  // An I paid nobody confirmed is not money yet: `claim` is what they said they sent on top of what the seat holds.
  const claim = isPaid && row.self_paid_at ? Math.max(0, payment - onSeat) : 0;
  const held = isPaid && !row.self_paid_at ? payment : onSeat;
  const state = sharesPaid(held, price, people);
  const share = state.shareCents;
  const owesOf = (s: typeof state, i: number) => (i < 0 ? s.hostOwesCents : s.guests[i].owesCents);
  // -1 is the host, 0.. the guests in order.
  const asked = [...(ask.host ? [-1] : []), ...people.flatMap((g, i) => (names.includes(g.name) ? [i] : []))];
  const now = ctx.nowIso;
  const labels = [...(ask.host ? [row.display_name] : []), ...names.map((n) => `${n} (${row.display_name}’s guest)`)];
  const audited = { player: namesAnd(labels), playerId, ...(names.length ? { guest: namesAnd(names) } : {}) };
  /** The seat's guest_name once exactly these guests are the ones marked paid. */
  const packWith = (paidGuests: (i: number) => boolean) => {
    const first = new Set(people.filter((_, i) => paidGuests(i)).map((g) => g.name));
    return packGuests(guestsOf(row).map(({ first: _, ...g }) => ({ ...g, ...(first.has(g.name) ? { first: true } : {}) })), row.guest_played === 1);
  };
  const changed = () => new HttpError(409, 'changed', `${row.display_name}’s payment just changed. Look again.`);

  if (paid) {
    const todo = asked.filter((i) => owesOf(state, i) > 0);
    if (!todo.length) return { ok: true, changed: false };
    const shares = todo.reduce((sum, i) => sum + owesOf(state, i), 0);
    // Exactly what is left on top of an I paid still waiting (it can be less than these guests' shares: $14 said, then $11 each after Finalize).
    const onTop = claim > 0 && ask.expectCents !== undefined && ask.expectCents !== shares && ask.expectCents === price - payment;
    const need = onTop ? ask.expectCents! : shares;
    if (ask.expectCents !== undefined && ask.expectCents !== need) throw changed();
    const after = held + need;
    // Everything the seat owes: the ordinary Mark paid (it also confirms an I paid for exactly that).
    if (payment > price || (after >= price && (claim === 0 || claim === need))) {
      const all = await applyPayment(ctx, group, session, playerId, true, null, undefined, null, null, auditExtra);
      if (hand && all.changed !== false) await handMarked(ctx, group, { playerId, sessionId: session.id }, need);
      return all;
    }
    // What of the I paid was for these people is confirmed now; the rest of it keeps waiting.
    const withClaim = sharesPaid(held + claim, price, people);
    const claimLeft = onTop ? claim : Math.max(0, claim - todo.reduce((sum, i) => sum + owesOf(state, i) - owesOf(withClaim, i), 0));
    const pack = packWith((i) => state.guests[i].paid || todo.includes(i));
    const target = after >= price ? { status: 'paid' as const, cents: price, self: false } : claimLeft > 0 ? { status: 'paid' as const, cents: after + claimLeft, self: true } : { status: 'unpaid' as const, cents: null, self: false };
    const ok = await writeSeat(ctx, group, session, row, onSeat, pack, target, after >= price ? 0 : need, false);
    if (!ok) throw changed();
    await audit(ctx.db, group.id, session.id, 'marked_paid', { ...audited, amountCents: need, share: true, ...auditExtra }, now);
    if (hand) await handMarked(ctx, group, { playerId, sessionId: session.id }, need);
    return { ok: true, changed: true };
  }

  // Unmark these people's shares.
  const todo = asked.filter((i) => owesOf(state, i) === 0);
  if (!todo.length) {
    if (claim > 0) throw new HttpError(409, 'unconfirmed_paid', `${row.display_name} tapped I paid, not confirmed yet. Use Unmark on ${row.display_name}’s row.`);
    return { ok: true, changed: false };
  }
  const fullUnmark = (why: string) => new HttpError(409, 'use_host_unmark', `${why}. Use Unmark on ${row.display_name}’s row.`);
  // Only cash can come off this way (credit on the seat stays as it is; Unmark on the host's row takes all of it), and not while part of the
  // payment is back as credit from Finalize.
  const back = session.finalized_at && isPaid ? await creditBackLeft(ctx.db, session.id, playerId) : 0;
  if (back > 0) throw fullUnmark('This game is finalized');
  const cash = held - seat.usedCents;
  if (cash < share * todo.length) throw fullUnmark('Part of this was paid with credit');
  // Nobody else paid: all of the cash goes. Someone did: these people's part of it (after a lower final price they had paid more than a share).
  const paidNow = 1 + people.length - [state.hostOwesCents, ...state.guests.map((g) => g.owesCents)].filter((c) => c > 0).length;
  const others = paidNow - todo.length;
  const off = others === 0 ? cash : Math.min(cash, held - share * others, Math.max(share, Math.floor(cash / paidNow)) * todo.length);
  // Zip 179: a guest was added after Finalize, so what Finalize gave back sits beside the seat: it goes back with the share it came from.
  const kept = session.finalized_at ? await finalKept(ctx, session.id, playerId) : 0;
  let take = 0;
  if (kept > 0) {
    const was = [-1, ...people.flatMap((g, i) => (g.after ? [] : [i]))];
    const offWas = todo.filter((i) => was.includes(i));
    const each = priceOf(session, settingsOf(group)).flatCents - share;
    const leftPaid = was.filter((i) => owesOf(state, i) === 0 && !todo.includes(i));
    if (offWas.length) {
      if (!leftPaid.length) take = kept;
      else if (each > 0 && kept >= each * (offWas.length + leftPaid.length)) take = each * offWas.length;
      else throw new HttpError(409, 'finalized', 'This game is finalized. Reopen it to change this payment.');
    }
  }
  const pack = packWith((i) => state.guests[i].paid && !todo.includes(i));
  const target = claim > 0 ? { status: 'paid' as const, cents: payment - off, self: true } : { status: 'unpaid' as const, cents: null, self: false };
  const ok = await writeSeat(ctx, group, session, row, onSeat, pack, target, held - seat.usedCents - off, true, take > 0 ? { cents: take, left: kept - take, playedCount: session.final_played_count ?? null } : null);
  if (!ok) {
    if (take > 0 && (await usableNow(ctx, playerId)) < take) throw new HttpError(409, 'credit_spent', `${row.display_name} already used the credit from this game, so this payment can’t be unmarked.`);
    throw changed();
  }
  await audit(ctx.db, group.id, session.id, 'marked_unpaid', { ...audited, amountCents: off, share: true, ...(take > 0 ? { creditReturnedCents: take } : {}), ...auditExtra }, now);
  if (hand) await handUnmarked(ctx, group, { playerId, sessionId: session.id });
  return { ok: true, changed: true };
}

async function usableNow(ctx: Ctx, playerId: string): Promise<number> {
  return (await ctx.db.prepare(`SELECT ${USABLE('?1')} AS c`).bind(playerId).first<{ c: number }>())?.c ?? 0;
}

/**
 * One seat's payment and held cash in one batch, only while the seat, its guests, the money on it and the game are exactly as read. `cashCents`:
 * cash to hold on top of what is held (`replace` false), or all the cash the seat holds from now on (`replace` true). `takeBack`: credit Finalize
 * gave back that goes with a share taken off (only while the pot still has it).
 */
async function writeSeat(
  ctx: Ctx,
  group: GroupRow,
  session: SessionRow,
  row: RosterRow,
  onSeatCents: number,
  pack: GuestPack,
  target: { status: 'paid' | 'unpaid'; cents: number | null; self: boolean },
  cashCents: number,
  replace: boolean,
  takeBack: { cents: number; left: number; playedCount: number | null } | null = null,
): Promise<boolean> {
  const now = ctx.nowIso;
  // What is live on the seat now: only these rows are ever ended here (never money another tap adds at the same moment).
  const { results: live } = await ctx.db
    .prepare("SELECT id, kind, amount_cents, reason FROM credit_ledger WHERE session_id = ? AND player_id = ? AND ended_at IS NULL AND reason IN ('cash', 'final_kept')")
    .bind(session.id, row.player_id)
    .all<{ id: string; kind: string; amount_cents: number; reason: string }>();
  const mine = `EXISTS (SELECT 1 FROM session_players g WHERE g.id = ${sqlText(row.id)} AND g.payment_updated_at = ${sqlText(now)} AND g.payment_status = '${target.status}' AND COALESCE(g.payment_amount_cents, -1) = ${Math.trunc(target.cents ?? -1)} AND g.guest_name = ${guestSqlText(pack.guest_name)})`;
  // (Credit that has to come back with it is still all there: the same check as the seat's own change.)
  const still = takeBack ? ` AND ${USABLE(sqlText(row.player_id))} >= ${Math.trunc(takeBack.cents)}` : '';
  // One statement for all of them: a held pair ends together, so the pot reads the same before and after it.
  const end = (reason: 'cash' | 'final_kept') => {
    const these = live.filter((x) => x.reason === reason).map((x) => sqlText(x.id));
    return these.length ? [ctx.db.prepare(`UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'unmarked' WHERE id IN (${these.join(', ')}) AND ended_at IS NULL AND ${mine}${still}`).bind(now)] : [];
  };
  const add = (id: string, kind: 'kept' | 'used', cents: number, reason: 'cash' | 'final_kept', playedCount: number | null, when: string) =>
    ctx.db
      .prepare(`INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason, played_count) SELECT ?1, ?2, ?3, '${kind}', ?4, ?5, ?6, '${reason}', ?7 WHERE ${when}`)
      .bind(id, group.id, row.player_id, cents, session.id, now, playedCount);
  // The new cash goes on only over exactly what this tap read (the same tap twice in one moment: the second adds nothing).
  const base = onSeatCents - (replace ? live.filter((x) => x.reason === 'cash' && x.kind === 'used').reduce((sum, x) => sum + x.amount_cents, 0) : 0);
  const over = `(SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ${sqlText(session.id)} AND player_id = ${sqlText(row.player_id)} AND ended_at IS NULL) = ${Math.trunc(base)}`;
  const kept = newId();
  // Zip 208: credit Finalize gave back that went by itself onto a later game comes off it first (server/creditNext.ts).
  const pull = takeBack
    ? takeBackPlacedStatements(ctx.db, {
        nowIso: now,
        needs: `SELECT ${sqlText(row.player_id)} AS player_id, ${Math.trunc(takeBack.cents)} AS cents`,
        guard: `EXISTS (SELECT 1 FROM session_players g WHERE g.id = ${sqlText(row.id)} AND g.status = 'confirmed' AND g.payment_status = '${row.payment_status === 'paid' ? 'paid' : 'unpaid'}' AND g.updated_at = ${sqlText(row.updated_at ?? '')})`,
      })
    : [];
  const out = await ctx.db.batch([
    ...pull,
    ctx.db
      .prepare(
        `UPDATE session_players SET payment_status = '${target.status}', paid_at = ${target.status === 'paid' ? 'COALESCE(paid_at, ?1)' : 'NULL'}, payment_amount_cents = ?2,
           self_paid_at = ${target.self ? 'self_paid_at' : 'NULL'}, guest_name = ?3, guest_first = ?4, payment_updated_at = ?1, updated_at = ?1
         WHERE id = ?5 AND status = 'confirmed' AND payment_status = ?6 AND payment_amount_cents IS ?7 AND self_paid_at IS ?8 AND refunded_at IS ?9 AND guest_name = ?10 AND guest_status = ?11
           AND (SELECT COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE kind = 'used' AND session_id = ?12 AND player_id = ?13 AND ended_at IS NULL) = ?14
           AND (SELECT COALESCE(finalized_at, '') || ':' || COALESCE(final_price_cents, -1) FROM sessions WHERE id = ?12) = ?15
           AND (SELECT status FROM sessions WHERE id = ?12) <> 'canceled'${takeBack ? ` AND ${USABLE('?13')} >= ${Math.trunc(takeBack.cents)}` : ''}`,
      )
      .bind(
        now, target.cents, pack.guest_name, pack.guest_first, row.id, row.payment_status, row.payment_amount_cents ?? null, row.self_paid_at ?? null, row.refunded_at ?? null, row.guest_name ?? null, row.guest_status ?? null,
        session.id, row.player_id, onSeatCents, `${session.finalized_at ?? ''}:${session.final_price_cents ?? -1}`,
      ),
    ...(replace ? end('cash') : []),
    ...(cashCents > 0 ? [add(kept, 'kept', cashCents, 'cash', null, `${mine} AND ${over}`), add(newId(), 'used', cashCents, 'cash', null, `EXISTS (SELECT 1 FROM credit_ledger WHERE id = ${sqlText(kept)})`)] : []),
    ...(takeBack
      ? [
          ...end('final_kept'),
          ...(takeBack.left > 0
            ? [add(newId(), 'kept', takeBack.left, 'final_kept', takeBack.playedCount, `${mine} AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE session_id = ${sqlText(session.id)} AND player_id = ${sqlText(row.player_id)} AND reason = 'final_kept' AND ended_at IS NULL)`)]
            : []),
        ]
      : []),
  ]);
  return out[pull.length].meta.changes === 1;
}
