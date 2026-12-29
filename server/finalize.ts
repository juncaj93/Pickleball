// Finalizing a game: the organizer says who played, the final price is
// 4 x price / N rounded down to whole dollars, and whatever anyone paid above
// it comes back as credit. Reopen reverses it while that credit is untouched.
//
// Every money move is a guarded ledger entry (credit.ts); this file decides
// what each seat gets.

import { reopenRequestedReason } from '../shared/credit';
import { requireAdmin } from './auth';
import type { Ctx } from './context';
import { creditBackStatements, holdCashStatements, repriceStatements, USABLE } from './credit';
import { holdPlacing, PLACED_PART, placingOnlyIf, takeBackPlacedStatements } from './creditNext';
import { HttpError } from './http';
import { writeMark } from './tasks';
import { lateFeesFor } from './lateFees';
import { cheaperFixFor } from './cheaperFix';
import { auditLateFeeOwed } from './roster';
import { FEE_MIN_PLAYERS, lateFeeKind } from '../shared/lateFees';
import { lateShortSpots } from '../shared/guestSpot';
import { audit, confirmedOf, getSession, type GroupRow, loadRoster, organizerIdOf, type RosterRow, type SessionRow, settingsOf } from './repo';
import * as v from './validate';
import { flatOf, priceLockStatements, priceOf, specialFlatOf } from './repo';
import { gameFinalPrice } from '../shared/gameLength';
import { auditPlan, extendedTimeFor, extensionPlan, hasExtension, restoreAfterFailedReopen, unwindForReopen } from './extension';
import { type ExtraMinutes, isExtraMinutes } from '../shared/extension';
import { guestIn, guestIsOut, guestOutKey, guestsInOf, guestsLateOf, guestsOf, type GuestsOut, packGuests, seatUnits } from '../shared/guestSpot';
import { hasGuestColumns, trimSeatStatements } from './guestSpot';
import type { AutoRun } from './autoFinalize';

/** Over, not canceled, not finalized, and someone was in (or paid): the Finalize card shows. */
export function needsFinalize(session: SessionRow, roster: { status: string; payment_status: string }[], nowMs: number): boolean {
  if (session.status === 'canceled' || session.finalized_at || nowMs < Date.parse(session.ends_at)) return false;
  return roster.some((r) => r.status === 'confirmed' || r.payment_status === 'paid');
}

/**
 * POST /api/admin/sessions/:id/finalize { played: playerId[] } (or { everyone: true }).
 * N counts the organizer when they played. For each other player who played:
 * due = final price; paid more comes back as credit, paid less is still owed.
 * Anyone who paid and did not play gets it all back as credit.
 */
export async function finalizeSession(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  if (session.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled, so there is nothing to finalize.');
  if (session.finalized_at) throw new HttpError(409, 'already_finalized', 'This game is already finalized. Reopen it to change who played.');
  if (ctx.nowMs < Date.parse(session.ends_at)) throw new HttpError(409, 'not_over', 'Finalize after the game ends.');
  const roster = await loadRoster(ctx.db, session.id);
  const confirmed = confirmedOf(roster);
  let playedIds: Set<string>;
  if (body.everyone === true) playedIds = new Set(confirmed.map((r) => r.player_id));
  else {
    if (!Array.isArray(body.played)) throw new HttpError(400, 'invalid_played', 'Say who played.');
    playedIds = new Set(body.played.map((x) => v.id(x, 'played')));
    for (const id of playedIds) if (!confirmed.some((r) => r.player_id === id)) throw new HttpError(400, 'invalid_played', 'Only people who were in can be marked as played.');
  }
  // Zip 31 "Extended time": only while the switch is on for this phone (off: exactly main's finalize, the extra time is never read).
  // "Everyone played" sends none: no extension.
  const extra: ExtraMinutes | null = (await extendedTimeFor(ctx, group.id)) ? (isExtraMinutes(body.extraMinutes) ? body.extraMinutes : 0) : null;
  if (body.extraMinutes !== undefined && body.extraMinutes !== null && !isExtraMinutes(body.extraMinutes)) throw new HttpError(400, 'invalid_extra', 'Pick None, +30 min or +1 hr.');
  // Zip 39 "Made cheaper after paying" (server/cheaperFix.ts): only with late fees on is there a no-show to trim.
  const lateFees = await lateFeesFor(ctx, group.id);
  // Zip 42 round 2 (Alex): each guest has their own Played / Did not play. `guestsOut` lists the hosts whose guest did not play; a host who did
  // not play takes their guest out too (a guest cannot play without the host). Missing: every guest of a host who played, played.
  // Zip 179: "hostId:Sam" for one guest of several; the host's id alone is their one guest.
  const guestsOut = new Set<string>(Array.isArray(body.guestsOut) ? body.guestsOut.filter((x): x is string => typeof x === 'string') : []);
  for (const key of guestsOut)
    if (!confirmed.some((r) => guestIn(r) && (r.player_id === key || guestsInOf(r).some((x) => guestOutKey(r.player_id, x.name) === key)))) throw new HttpError(400, 'invalid_played', 'Only a guest who was in can be marked as not played.');
  // A page opened before Zip 179 shows only the first of several guests: its "did not play" could mean any of them.
  if (confirmed.some((r) => guestsOut.has(r.player_id) && guestsInOf(r).length > 1)) throw new HttpError(409, 'changed', 'This page is out of date. Refresh it and finalize again.');
  return applyFinalize(ctx, group, session, playedIds, lateFees, extra, lateFees && (await cheaperFixFor(ctx, group.id, true)), guestsOut);
}

/** A value put straight into SQL text (an id or a time this server made), refused if it could break out of quotes. */
export function sqlText(value: string): string {
  if (!/^[0-9A-Za-z:.\-]+$/.test(value)) throw new Error('unsafe sql text');
  return `'${value}'`;
}

/** The seats and the credit on them, as one string: finalize and reopen only go ahead if nothing changed since they looked. */
export const MONEY_STATE = (sessionId: string, guests = false) =>
  `(SELECT COALESCE(group_concat(x, '|'), '') FROM (SELECT id || ':' || status || ':' || payment_status || ':' || COALESCE(payment_amount_cents, '') || ':' || COALESCE(refunded_at, '') || ':' || COALESCE(self_paid_at, '')${guests ? " || ':' || COALESCE(guest_status || ':' || guest_name, '')" : ''} AS x
      FROM session_players WHERE session_id = ${sqlText(sessionId)} ORDER BY id))
   || '#' || (SELECT COUNT(*) || ':' || COALESCE(SUM(amount_cents), 0) FROM credit_ledger WHERE session_id = ${sqlText(sessionId)} AND ended_at IS NULL)`;

export async function moneyState(ctx: Ctx, sessionId: string, guests = false): Promise<string> {
  return (await ctx.db.prepare(`SELECT ${MONEY_STATE(sessionId, guests)} AS s`).first<{ s: string }>())?.s ?? '';
}

/**
 * Everything finalizing does happens in ONE batch: the game is marked
 * finalized only if no seat or credit changed since it was read, and every
 * other statement only runs if that mark went in. So a double tap, a player
 * paying at the same moment, or a request cut off halfway can never leave a
 * game half-finalized.
 */
export async function applyFinalize(ctx: Ctx, group: GroupRow, session: SessionRow, playedIds: Set<string>, lateFees = false, extra: ExtraMinutes | null = null, cheaperFix = false, guestsOut: GuestsOut = new Set(), auto: AutoRun | null = null) {
  const settings = settingsOf(group);
  const guests = await hasGuestColumns(ctx.db);
  // Zip 179: a guest added or removed at this very moment changes N and the seat's price too, so it is part of "nothing changed since read".
  const state = await moneyState(ctx, session.id, guests);
  const roster = await loadRoster(ctx.db, session.id);
  const confirmed = confirmedOf(roster);
  const organizerId = await organizerIdOf(ctx.db, group);
  // Zip 188 (server/autoFinalize.ts): the clock's own finalize looks once more at the seats just read (4 in, no I paid waiting). A tap: null, nothing.
  auto?.check(roster, organizerId);
  // Zip 42 "Guest spot": a guest who played counts in N like any player and the seat pays for two (units). Round 2 (Alex): each person is
  // marked on their own; a guest who did not play comes off (the host keeps one share), and a host who did not play takes the guest out too.
  // No guest: N is the people marked played and every seat is one share, exactly as before.
  // Zip 179: up to 3 guests, each marked on their own.
  const guestsPlayed = (r: RosterRow) => (playedIds.has(r.player_id) ? guestsInOf(r).filter((x) => !guestIsOut(guestsOut, r.player_id, x.name)).length : 0);
  // Round 3: a host who still owes a guest's spot removed late (no one took it) pays that share too.
  const units = (r: RosterRow) => 1 + guestsPlayed(r) + guestsLateOf(r).length;
  const n = playedIds.size + confirmed.reduce((sum, r) => sum + guestsPlayed(r), 0);
  // The final price for this game: floor(4 x $14 / N) for a normal game, the 1.5 hour row's table with "Short games" on.
  // A redo after Reopen uses the rules the game was first finalized under (its price lock, Zip 27 A-01), not today's switches.
  const gp = priceOf(session, settings);
  const price = gameFinalPrice(gp, n);
  const now = ctx.nowIso;
  const claimed = `EXISTS (SELECT 1 FROM sessions WHERE id = ${sqlText(session.id)} AND finalized_at = ${sqlText(now)})`;
  // Late fees (shared/lateFees.ts rule 4): with fewer than 4 played, someone who was in and did not play owes their $14
  // flat. Their money stays on the game (nothing comes back), and they are not counted in N. 4 or more played: as before.
  const noShowOwes = lateFees && n < FEE_MIN_PLAYERS;
  const owing = new Set(noShowOwes ? confirmed.filter((r) => r.player_id !== organizerId && !playedIds.has(r.player_id)).map((r) => r.player_id) : []);
  // Zip 49 (Alex): a host and guests who ALL did not play owe only the spots the game is short of 4 (organizer counted), the same rule as a
  // late drop: 1 short, one share ($14); 2 short, two ($28); with 3 guests at most 4. The seat's other shares come off it by marking those
  // guests out (guest_played 0, or `#` on some of several), which a Reopen undoes. A single no-show is unchanged.
  const heldBy = (r: RosterRow) => 1 + guestsInOf(r).length + guestsLateOf(r).length;
  const owesUnits = new Map(
    [...owing].map((pid) => {
      const r = confirmed.find((x) => x.player_id === pid)!;
      return [pid, guests ? Math.max(1, lateShortSpots(n, heldBy(r), FEE_MIN_PLAYERS)) : 1] as const;
    }),
  );
  /** The seat's guests as this Finalize leaves them. */
  const guestMarks = (r: RosterRow) => {
    const all = guestsOf(r);
    if (playedIds.has(r.player_id)) return packGuests(all.map((x) => ({ ...x, out: !x.late && guestIsOut(guestsOut, r.player_id, x.name) })), true);
    // Did not play: with late fees the first spots short stay on the seat; without, the seat owes nothing at all and the marks stay as they are.
    const stay = (owesUnits.get(r.player_id) ?? heldBy(r)) - 1;
    const p = packGuests(all.map((x, i) => ({ ...x, out: i >= stay })), false);
    return p;
  };
  const statements = [
    ctx.db
      .prepare(
        `UPDATE sessions SET finalized_at = ?1, final_price_cents = ?2, final_played_count = ?3, updated_at = ?1
         WHERE id = ?4 AND finalized_at IS NULL AND status <> 'canceled' AND ${MONEY_STATE(session.id, guests)} = ?5${auto ? ` AND ${auto.guard}` : ''}`,
      )
      .bind(now, price, n, session.id, state),
    ...confirmed.map((r) => {
      if (!guests || !guestsOf(r).length) return ctx.db.prepare(`UPDATE session_players SET played = ?, updated_at = ? WHERE id = ? AND ${claimed}`).bind(playedIds.has(r.player_id) ? 1 : 0, now, r.id);
      const p = guestMarks(r);
      // (A seat with only an owed spot keeps guest_played empty while its host played, as before.)
      const mark = p.guest_played === 1 && !guestIn(r) ? null : p.guest_played;
      return ctx.db.prepare(`UPDATE session_players SET played = ?, guest_played = ?, guest_name = ?, updated_at = ? WHERE id = ? AND ${claimed}`).bind(playedIds.has(r.player_id) ? 1 : 0, mark, p.guest_name, now, r.id);
    }),
    // The no-show debt mark: late_drop_at equal to this finalize's time (Reopen takes it away again).
    ...[...owing].map((pid) =>
      ctx.db
        .prepare(`UPDATE session_players SET late_drop_at = ?1, late_drop_done_at = NULL, updated_at = ?1 WHERE session_id = ?2 AND player_id = ?3 AND status = 'confirmed' AND ${claimed}`)
        .bind(now, session.id, pid),
    ),
    // Zip 27 (A-01): write down the price rules this finalize used, so a later switch or Settings change never re-prices this game.
    ...priceLockStatements(ctx.db, group.id, session.id, gp, now, claimed),
  ];
  const backs: { player: string; playerId: string; cents: number; reason: 'finalized' | 'not_played' }[] = [];
  const droppedBacks: { player: string; playerId: string; cents: number }[] = [];
  const base = { groupId: group.id, sessionId: session.id, nowIso: now, guard: claimed };
  /** Mark an unpaid seat paid with the credit on it (what they put in), so money above the price can come back. */
  const payWithCredit = (r: RosterRow, used: number) =>
    ctx.db
      .prepare(
        `UPDATE session_players SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = ?2, self_paid_at = NULL, payment_updated_at = ?1, updated_at = ?1
         WHERE id = ?3 AND payment_status = 'unpaid' AND ${claimed}`,
      )
      .bind(now, used, r.id);
  for (const r of roster) {
    if (r.player_id === organizerId) continue;
    // Owes the late fee: everything on the seat stays as it is, except (Zip 27, A-02) cash paid at a lower price than the game's price now
    // (the game was made longer after they paid): that cash is held against the seat, the same way a played seat's is below, so the
    // seat owes the rest of the fee instead of reading "paid".
    if (owing.has(r.player_id)) {
      const paidCash = r.payment_status === 'paid' && !r.refunded_at && !r.self_paid_at ? (r.payment_amount_cents ?? 0) : 0;
      const fee = gp.flatCents * (owesUnits.get(r.player_id) ?? 1);
      const fewer = (owesUnits.get(r.player_id) ?? 1) < heldBy(r);
      if (paidCash > 0 && paidCash < fee) {
        const onSeat = await usedOn(ctx, session.id, r.player_id);
        statements.push(...holdCashStatements(ctx.db, { ...base, playerId: r.player_id, cents: Math.max(0, paidCash - onSeat), paymentCents: paidCash }));
      } else if (fewer && paidCash > fee && (paidCash - fee) % gp.flatCents === 0) {
        // (Whole $14 shares only: a part share above the fee, a game made cheaper after paying, stays "Made cheaper after paying"'s job.)
        // Zip 49: a pair that paid $28 and owes one share: the other $14 comes back now as credit, the way a played seat's money back does
        // ('finalized': Totals counts the $14 kept, a Reopen or an Unmark takes it back).
        statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: paidCash - fee, reason: 'finalized', playedCount: n, settle: false }));
        backs.push({ player: r.display_name, playerId: r.player_id, cents: paidCash - fee, reason: 'finalized' });
      } else if (fewer && paidCash === 0 && r.payment_status === 'unpaid') {
        // Credit used on the seat above the one share owed: the seat is paid with it and the rest comes back, as for a played seat.
        const used = await usedOn(ctx, session.id, r.player_id);
        if (used > fee && (used - fee) % gp.flatCents === 0) {
          statements.push(payWithCredit(r, used));
          statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: used - fee, reason: 'finalized', playedCount: n, settle: false }));
          backs.push({ player: r.display_name, playerId: r.player_id, cents: used - fee, reason: 'finalized' });
        }
      } else if (cheaperFix && paidCash > fee) {
        // Zip 39 ("Made cheaper after paying", server/cheaperFix.ts; off: nothing here): the mirror. Paid MORE than the fee (the game was made
        // cheaper after they paid): the part above it comes back as credit exactly the way a played seat's does ('finalized', the payment stays
        // as paid), so Totals counts the fee, a Reopen takes it back, an Unmark takes it back, and Clear gives back only what is left.
        statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: paidCash - fee, reason: 'finalized', playedCount: n, settle: false }));
        backs.push({ player: r.display_name, playerId: r.player_id, cents: paidCash - fee, reason: 'finalized' });
      }
      continue;
    }
    // An open late-drop debt on a seat that left: its money stays on the game until it is cleared or paid.
    // Zip 49 (M-1): except whole guest shares the debt no longer holds (it owes one share and $28 sits on it): those come back now, in this
    // batch, so the game never keeps more than the spots it was short. Confirmed money only; the paths above normally did this already.
    if (lateFeeKind(r, session)) {
      if (guests && lateFeeKind(r, session) === 'late_drop' && r.status === 'withdrawn') {
        const owed = gp.flatCents * seatUnits(r);
        const trim = await trimSeatStatements(ctx.db, { groupId: group.id, sessionId: session.id, playerId: r.player_id, priceCents: owed, nowIso: now, guard: claimed, seatStatus: 'withdrawn', reason: 'dropped', wholeSharesOf: gp.flatCents });
        if (trim.statements.length && trim.backCents > 0) {
          statements.push(...trim.statements);
          droppedBacks.push({ player: r.display_name, playerId: r.player_id, cents: trim.backCents });
        }
      }
      continue;
    }
    const paid = r.payment_status === 'paid' && !r.refunded_at ? (r.payment_amount_cents ?? 0) : 0;
    const played = r.status === 'confirmed' && playedIds.has(r.player_id);
    if (played) {
      // Credit used on an unpaid seat above the final price comes back too; the rest is settled by repricing below.
      const used = paid > 0 ? 0 : await usedOn(ctx, session.id, r.player_id);
      const due = price * units(r);
      const back = paid > 0 ? paid - due : used - due;
      if (paid > 0 && paid < due && r.self_paid_at) {
        // Holding it as cash would make an unconfirmed I paid into money (only confirmed money becomes credit).
        throw new HttpError(409, 'unconfirmed_paid', `${r.display_name} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it (Unmark) first.`);
      } else if (paid > 0 && paid < due) {
        // Paid the earlier (lower) price, or the flat price went up: the cash stays against the seat, the rest is owed.
        // Only the cash part: credit (and cash already held) on the seat stays on it as it is.
        const onSeat = await usedOn(ctx, session.id, r.player_id);
        statements.push(...holdCashStatements(ctx.db, { ...base, playerId: r.player_id, cents: Math.max(0, paid - onSeat), paymentCents: paid }));
      } else if (back > 0 && paid > 0 && r.self_paid_at) {
        // An I paid the organizer has not confirmed: it counts as paid, but the money back waits until it is
        // confirmed (only confirmed money becomes credit; Mark paid then gives it back).
      } else if (back > 0) {
        if (paid === 0) statements.push(payWithCredit(r, used));
        statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: back, reason: 'finalized', playedCount: n, settle: false }));
        backs.push({ player: r.display_name, playerId: r.player_id, cents: back, reason: 'finalized' });
      }
    } else if (paid > 0 && r.self_paid_at) {
      // An unconfirmed "I paid" on a seat that left the game or did not play: a claim, not money. It waits for the
      // organizer's Paid / Didn't pay on Home (Alex, Oct 31).
    } else if (paid > 0) {
      statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: paid, reason: 'not_played', settle: true }));
      backs.push({ player: r.display_name, playerId: r.player_id, cents: paid, reason: 'not_played' });
    } else if (r.status === 'confirmed' && r.payment_status === 'unpaid') {
      // Did not play with credit on a seat that still owed the rest (credit used at sign-up): that credit comes back.
      // The seat is marked paid with it first, the same way a played seat is, so Reopen can take it back the same way.
      const used = await usedOn(ctx, session.id, r.player_id);
      if (used > 0) {
        statements.push(payWithCredit(r, used));
        statements.push(...creditBackStatements(ctx.db, { ...base, playerId: r.player_id, cents: used, reason: 'not_played', settle: true }));
        backs.push({ player: r.display_name, playerId: r.player_id, cents: used, reason: 'not_played' });
      }
    }
  }
  // Unpaid seats whose used credit now covers the final price are paid.
  statements.push(...repriceStatements(ctx.db, session.id, flatOf(session, settings), now, guests));
  // Zip 31 "Extended time" (server/extension.ts): the shares go in the SAME batch, after the credit back above (so credit that came back
  // from this very game can pay a share), and only if this finalize went in. Null: the switch is off, nothing about it is written.
  const plan = extra === null ? null : extensionPlan(ctx.db, { groupId: group.id, session, roster, organizerId, playedIds, minutes: extra, nowIso: now, guard: claimed, guestsOut });
  const planAt = statements.length;
  if (plan) statements.push(...plan.statements);
  if (auto) statements.push(auto.mark(claimed));
  const results = await ctx.db.batch(statements);
  const [claim] = results;
  if (claim.meta.changes !== 1) {
    const fresh = await getSession(ctx.db, group.id, session.id);
    if (fresh?.finalized_at) throw new HttpError(409, 'already_finalized', 'This game is already finalized.');
    if (fresh?.status === 'canceled') throw new HttpError(409, 'session_canceled', 'This game was canceled, so there is nothing to finalize.');
    throw new HttpError(409, 'changed', 'Someone just changed this game. Look again and finalize.');
  }
  await audit(ctx.db, group.id, session.id, 'session_finalized', { played: n, priceCents: price, creditBackCents: backs.reduce((s, b) => s + b.cents, 0), ...(auto ? { auto: true } : {}) }, now);
  // A share whose seat changed under the tap (a second phone paying it at that moment) was left as it was: say so (Reopen and redo fixes it).
  const extSkipped = plan ? plan.changes.filter((_, i) => results[planAt + plan.seatStatement[i]]?.meta.changes !== 1).map((c) => c.name) : [];
  if (plan && (plan.minutes > 0 || plan.changes.length > 0)) await auditPlan(ctx.db, group.id, session.id, plan, now, 'finalize');
  for (const b of backs) await audit(ctx.db, group.id, session.id, 'credit_back', { player: b.player, playerId: b.playerId, amountCents: b.cents, reason: b.reason }, now);
  for (const b of droppedBacks) await audit(ctx.db, group.id, session.id, 'credit_back', { player: b.player, playerId: b.playerId, amountCents: b.cents, reason: 'dropped' }, now);
  for (const pid of owing) {
    // Zip 49 (F-3): a pair that owes both shares says $28 in History; one share (or a single no-show) exactly as before.
    const r = confirmed.find((x) => x.player_id === pid);
    const held = r && guests ? (owesUnits.get(pid) ?? 1) : 1;
    const debt = held > 1 ? gp.flatCents * held : null;
    await auditLateFeeOwed(ctx.db, group.id, session.id, pid, 'no_show', now, 'organizer', debt ?? specialFlatOf(session, settings));
  }
  // Finalized means it was played: a later Reopen never asks "Did you guys play?" (a display mark, no money; never fails the tap).
  await writeMark(ctx.db, group.id, session.id, 'played', now).catch(() => {});
  return {
    ok: true,
    played: n,
    priceCents: price,
    creditBack: backs.map((b) => ({ playerId: b.playerId, cents: b.cents })),
    ...(plan && plan.minutes > 0 ? { extension: { minutes: plan.minutes, costCents: plan.costCents, shareCents: plan.shareCents, payers: plan.payers, organizerCents: plan.organizerCents } } : {}),
    ...(extSkipped.length ? { extensionSkipped: extSkipped } : {}),
  };
}

async function usedOn(ctx: Ctx, sessionId: string, playerId: string): Promise<number> {
  const row = await ctx.db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE kind = 'used' AND session_id = ? AND player_id = ? AND ended_at IS NULL")
    .bind(sessionId, playerId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/**
 * Who stops a reopen. `spent`: players whose credit from this game is no
 * longer all in their pot (some was used or refunded). `requested`: players
 * who still have it, but a pending refund request is holding part of it.
 * Zip 208: credit that went by itself onto a later game that is still open counts as still there (reopenChecked pulls it back first).
 * Both empty means Reopen is allowed.
 */
/** reopenBlockers' one read, word for word (SPEED_FEWER_QUERIES sends the dashboard's, one per finalized game, in one trip). */
export const reopenBlockersRead = (sessionId: string, nowIso: string) => ({
  sql: `SELECT p.display_name AS name, SUM(l.amount_cents) AS back,
         (SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END + ${PLACED_PART('x', nowIso)}), 0)
            FROM credit_ledger x WHERE x.player_id = l.player_id AND x.ended_at IS NULL) AS pot,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM refund_requests r WHERE r.player_id = l.player_id AND r.status = 'pending') AS reserved
       FROM credit_ledger l JOIN players p ON p.id = l.player_id
       WHERE l.kind = 'kept' AND l.session_id = ? AND l.ended_at IS NULL AND l.reason IN ('finalized', 'not_played')
       GROUP BY l.player_id ORDER BY p.display_name`,
  values: [sessionId] as unknown[],
});

export async function reopenBlockers(ctx: Ctx, sessionId: string): Promise<{ spent: string[]; requested: string[] }> {
  const r = reopenBlockersRead(sessionId, ctx.nowIso);
  const { results } = await ctx.db
    .prepare(r.sql)
    .bind(...r.values)
    .all<{ name: string; back: number; pot: number; reserved: number }>();
  return {
    spent: results.filter((r) => r.pot < r.back).map((r) => r.name),
    requested: results.filter((r) => r.pot >= r.back && r.pot - r.reserved < r.back).map((r) => r.name),
  };
}

/**
 * POST /api/admin/sessions/:id/reopen: undo the finalize so it can be redone.
 * Only while none of the credit it issued was used or refunded.
 */
export async function reopenFinalize(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const session = await getSession(ctx.db, group.id, v.id(ctx.params.id, 'session'));
  if (!session) throw new HttpError(404, 'session_not_found', 'Session not found.');
  if (!session.finalized_at) throw new HttpError(409, 'not_finalized', 'This game is not finalized.');
  // Zip 31 "Extended time": a game with extra time has its shares moved to $0 first (credit back for whatever was put toward them), so
  // credit this game gave back and a share then used counts as there again. If the Reopen then stops, the shares are put back as they were.
  // A game without extra time: nothing is written here and the Reopen is exactly main's.
  // Every reason Reopen would stop is checked BEFORE any extra time money moves (a refused Reopen moves nothing): an unconfirmed I paid on a
  // seat, an I paid on a share (the unwind refuses it before writing), and the credit checks with the shares' give-back counted in.
  await reopenPrecheck(ctx, group, session);
  // Zip 208: what the shares give back waits for the Reopen itself (which may need it) before it goes on to a next game.
  const was = await holdPlacing(ctx, () => unwindForReopen(ctx, group, session));
  try {
    return await reopenChecked(ctx, group, session);
  } catch (err) {
    if (was) await restoreAfterFailedReopen(ctx, group, session, was).catch(() => {});
    throw err;
  }
}

/** Why a Reopen is refused once credit from the game has moved on (no names: Alex, Zip 184). */
const REOPEN_SPENT = 'Credit from this game was already used.';

/** Zip 31: Reopen's own checks, as they will read once the game's shares have been moved to $0 (only for a game with extra time). */
async function reopenPrecheck(ctx: Ctx, group: GroupRow, session: SessionRow) {
  const roster = await loadRoster(ctx.db, session.id);
  if (!hasExtension(session, roster)) return;
  const back = new Map(roster.map((r) => [r.player_id, Math.max(0, (r.ext_credit_cents ?? 0) + (r.ext_paid_cents ?? 0))]));
  const r = reopenBlockersRead(session.id, ctx.nowIso);
  const { results } = await ctx.db
    .prepare(r.sql.replace('SELECT p.display_name AS name,', 'SELECT l.player_id AS pid, p.display_name AS name,'))
    .bind(...r.values)
    .all<{ pid: string; name: string; back: number; pot: number; reserved: number }>();
  const pot = (x: (typeof results)[number]) => x.pot + (back.get(x.pid) ?? 0);
  const spent = results.filter((x) => pot(x) < x.back).map((x) => x.name);
  if (spent.length) throw new HttpError(409, 'credit_spent', REOPEN_SPENT);
  const requested = results.filter((x) => pot(x) >= x.back && pot(x) - x.reserved < x.back).map((x) => x.name);
  if (requested.length) throw new HttpError(409, 'refund_requested', reopenRequestedReason(requested));
  const flat = flatOf(session, settingsOf(group));
  const unconfirmed = roster.filter((x) => x.status === 'confirmed' && x.payment_status === 'paid' && !x.refunded_at && x.self_paid_at && (x.payment_amount_cents ?? 0) < flat).map((x) => x.display_name).sort();
  if (unconfirmed.length) throw new HttpError(409, 'unconfirmed_paid', `Can’t reopen: ${unconfirmed.join(' and ')} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it (Unmark) first.`);
  const extClaims = roster.filter((x) => (x.ext_claim_cents ?? 0) > 0).map((x) => x.display_name);
  if (extClaims.length) throw new HttpError(409, 'unconfirmed_ext', `${extClaims.join(' and ')} tapped I paid for the extra time, not confirmed yet. Confirm it (Mark paid) or clear it first.`);
}

async function reopenChecked(ctx: Ctx, group: GroupRow, session: SessionRow) {
  const blockers = await reopenBlockers(ctx, session.id);
  if (blockers.spent.length) {
    throw new HttpError(409, 'credit_spent', REOPEN_SPENT);
  }
  if (blockers.requested.length) throw new HttpError(409, 'refund_requested', reopenRequestedReason(blockers.requested));
  // A seat paid below the flat price with an I paid nobody confirmed would come out short and its cash would be
  // held as real money (and later become credit): the organizer confirms or clears it first.
  const { results: unconfirmed } = await ctx.db
    .prepare(
      `SELECT p.display_name AS name FROM session_players sp JOIN players p ON p.id = sp.player_id
       WHERE sp.session_id = ? AND sp.status = 'confirmed' AND sp.payment_status = 'paid' AND sp.refunded_at IS NULL AND sp.self_paid_at IS NOT NULL
         AND COALESCE(sp.payment_amount_cents, 0) < ? ORDER BY p.display_name`,
    )
    .bind(session.id, flatOf(session, settingsOf(group)))
    .all<{ name: string }>();
  if (unconfirmed.length) {
    throw new HttpError(409, 'unconfirmed_paid', `Can’t reopen: ${unconfirmed.map((u) => u.name).join(' and ')} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it (Unmark) first.`);
  }
  // One batch, all or nothing. The credit this game gave back is taken back only while every player still has
  // all of theirs (beyond a pending cash out); the game is unfinalized only once none of it is left; seats paid
  // with credit at the final price are short of the flat price again.
  const now = ctx.nowIso;
  // Checked again inside the batch: an I paid landing while Reopen runs (below the flat price ?4) stops it too.
  const unconfirmedShort = `SELECT 1 FROM session_players u WHERE u.session_id = ?2 AND u.status = 'confirmed' AND u.payment_status = 'paid'
    AND u.refunded_at IS NULL AND u.self_paid_at IS NOT NULL AND COALESCE(u.payment_amount_cents, 0) < ?4`;
  const backRows = `credit_ledger.kind = 'kept' AND credit_ledger.session_id = ?2 AND credit_ledger.ended_at IS NULL AND credit_ledger.reason IN ('finalized', 'not_played')`;
  const allThere = `NOT EXISTS (SELECT 1 FROM (SELECT player_id, SUM(amount_cents) AS back FROM credit_ledger
      WHERE kind = 'kept' AND session_id = ?2 AND ended_at IS NULL AND reason IN ('finalized', 'not_played') GROUP BY player_id) b
    WHERE ${USABLE('b.player_id')} < b.back)`;
  const flatNow = flatOf(session, settingsOf(group));
  // Zip 208: credit from this game that went by itself onto a later game comes off it first (only for a player who is short of it now).
  const pull = takeBackPlacedStatements(ctx.db, {
    nowIso: now,
    needs: `SELECT player_id, SUM(amount_cents) AS cents FROM credit_ledger WHERE kind = 'kept' AND session_id = ${sqlText(session.id)} AND ended_at IS NULL AND reason IN ('finalized', 'not_played') GROUP BY player_id`,
    guard: `(SELECT finalized_at FROM sessions WHERE id = ${sqlText(session.id)}) = ${sqlText(session.finalized_at ?? 'x')}
      AND NOT EXISTS (SELECT 1 FROM session_players u WHERE u.session_id = ${sqlText(session.id)} AND u.status = 'confirmed' AND u.payment_status = 'paid' AND u.refunded_at IS NULL AND u.self_paid_at IS NOT NULL AND COALESCE(u.payment_amount_cents, 0) < ${Math.trunc(flatNow)})`,
  });
  const batch = [
    ...pull,
    // Only while the game is still the finalize this Reopen looked at (a newer Finalize from another device keeps its credit).
    ctx.db
      .prepare(`UPDATE credit_ledger SET ended_at = ?1, ended_reason = 'undone' WHERE ${backRows} AND ${allThere} AND (SELECT finalized_at FROM sessions WHERE id = ?2) = ?3 AND NOT EXISTS (${unconfirmedShort})`)
      .bind(now, session.id, session.finalized_at, flatOf(session, settingsOf(group))),
    ctx.db
      .prepare(
        `UPDATE session_players SET refunded_at = NULL, updated_at = ?1 WHERE session_id = ?2 AND refunded_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM credit_ledger l WHERE l.kind = 'kept' AND l.session_id = ?2 AND l.player_id = session_players.player_id
                         AND l.reason = 'not_played' AND l.ended_at = ?1 AND l.ended_reason = 'undone')`,
      )
      .bind(now, session.id),
    ctx.db
      .prepare(
        `UPDATE sessions SET finalized_at = NULL, final_price_cents = NULL, final_played_count = NULL, updated_at = ?1
         WHERE id = ?2 AND finalized_at = ?3 AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE ${backRows})
           AND NOT EXISTS (${unconfirmedShort})`,
      )
      .bind(now, session.id, session.finalized_at, flatOf(session, settingsOf(group))),
    // Not a seat that left: played = 0 there is an open late-drop debt (shared/lateFees.ts), which Reopen does not touch.
    ctx.db.prepare("UPDATE session_players SET played = NULL, updated_at = ?1 WHERE session_id = ?2 AND played IS NOT NULL AND status <> 'withdrawn' AND (SELECT finalized_at FROM sessions WHERE id = ?2) IS NULL").bind(now, session.id),
    // Zip 42 round 2: each guest's Played / Did not play goes with it (the guest counts again until the redo says).
    ...((await hasGuestColumns(ctx.db))
      ? [ctx.db.prepare(// (Zip 179: and `#` on one of several, and `+`: a guest added after Finalize counts like any other in the redo.)
          "UPDATE session_players SET guest_played = NULL, guest_name = REPLACE(REPLACE(guest_name, '#', ''), '+', ''), updated_at = ?1 WHERE session_id = ?2 AND (guest_played IS NOT NULL OR guest_name LIKE '%#%' OR guest_name LIKE '%+%') AND (SELECT finalized_at FROM sessions WHERE id = ?2) IS NULL").bind(now, session.id)]
      : []),
    // The no-show debts that finalize made go with it (open or cleared): the game is not finalized any more.
    ctx.db
      .prepare("UPDATE session_players SET late_drop_at = NULL, late_drop_done_at = NULL, updated_at = ?1 WHERE session_id = ?2 AND status = 'confirmed' AND late_drop_at = ?3 AND (SELECT finalized_at FROM sessions WHERE id = ?2) IS NULL")
      .bind(now, session.id, session.finalized_at),
    ...repriceStatements(ctx.db, session.id, flatOf(session, settingsOf(group)), now, await hasGuestColumns(ctx.db)),
  ];
  // Zip 208: a Reopen that found the game changed gives the shares back their credit (restoreAfterFailedReopen), so none of it moves on before.
  const done = await placingOnlyIf(ctx, `EXISTS (SELECT 1 FROM sessions ro WHERE ro.id = ${sqlText(session.id)} AND ro.finalized_at IS NULL)`, () => ctx.db.batch(batch));
  const [taken, , unfinalized] = done.slice(pull.length);
  if (unfinalized.meta.changes !== 1) {
    const late = (
      await ctx.db
        .prepare(`SELECT p.display_name AS name FROM session_players u JOIN players p ON p.id = u.player_id WHERE ${unconfirmedShort.replace('SELECT 1 FROM session_players u WHERE ', '')}`)
        .bind(now, session.id, session.finalized_at, flatOf(session, settingsOf(group)))
        .all<{ name: string }>()
    ).results;
    if (late.length) throw new HttpError(409, 'unconfirmed_paid', `Can’t reopen: ${late.map((u) => u.name).join(' and ')} tapped I paid, not confirmed yet. Confirm it (Mark paid) or clear it (Unmark) first.`);
    if (taken.meta.changes === 0) {
      const late = await reopenBlockers(ctx, session.id);
      if (late.requested.length) throw new HttpError(409, 'refund_requested', reopenRequestedReason(late.requested));
      if (late.spent.length) throw new HttpError(409, 'credit_spent', REOPEN_SPENT);
    }
    throw new HttpError(409, 'changed', 'This game just changed. Look again.');
  }
  await audit(ctx.db, group.id, session.id, 'finalize_reopened', {}, ctx.nowIso);
  return { ok: true };
}
