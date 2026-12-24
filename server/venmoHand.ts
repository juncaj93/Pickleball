// Zip 186 (🎾186.venmo): Alex marks or unmarks somebody by hand (the game, Money, Players, the tournament). A Venmo payment can be that very money, so
// it follows at once, in Settings and on Home:
//
//   marked     the sender's payment of exactly this amount, still waiting for an answer, is answered: a green check. One mark answers one payment.
//              Without this, the same $14 would next be offered for their other game, and one tap would mark both.
//   unmarked   a payment that is on this seat pays nothing any more: no green check. In Settings it is with the Ignored ones, and can be applied again.
//
// One small read per tap, more only when a payment of the last 14 days is still open. Never worth failing the tap over: money comes first.
import type { Ctx } from './context';
import { playersOf } from './venmoAutoPaid';
import { settleHeld } from './venmoCards';
import type { Spot } from './venmoSecond';
import type { GroupRow } from './repo';
import { ALWAYS, CARD_DAYS, ELSEWHERE, IGNORED, QUIET } from '../shared/venmoAutoPaid';
import { payerIs } from '../shared/venmoWho';

/** Is this mark (its History details) one a payment made itself? Those are written down by whoever made them. */
export const byPayment = (extra?: Record<string, unknown>): boolean => extra?.venmo === true || !!extra?.venmoId;

const quietly = (work: Promise<void>): Promise<void> => work.catch(() => {});

interface Open {
  id: string;
  payer: string;
  amount_cents: number;
  received_at: string;
  player_id: string | null;
  session_id: string | null;
  tournament_id: string | null;
}

/** `cents`: what was marked; null: what the seat's latest payment brought in. */
export const handMarked = (ctx: Ctx, group: GroupRow, at: Spot, cents: number | null, extCents = 0): Promise<void> => quietly(settle(ctx, group, at, cents, extCents));

async function settle(ctx: Ctx, group: GroupRow, at: Spot, cents: number | null, extCents: number): Promise<void> {
  const not = [IGNORED, QUIET, ALWAYS, 'tap:'].map((p) => `AND COALESCE(v.reason, '') NOT LIKE '${p}%'`).join(' ');
  const { results } = await ctx.db
    .prepare(
      `SELECT v.id, COALESCE(v.payer, h.payer) AS payer, v.amount_cents, v.received_at, COALESCE(h.player_id, v.player_id) AS player_id, COALESCE(h.session_id, v.session_id) AS session_id,
         COALESCE(h.tournament_id, v.tournament_id) AS tournament_id
       FROM venmo_seen v LEFT JOIN venmo_held h ON h.id = v.id
       WHERE v.group_id = ?1 AND v.received_at > ?2 AND v.result IN ('no_match', 'would_mark') AND COALESCE(v.payer, h.payer) IS NOT NULL
         AND COALESCE(v.reason, '') NOT IN ('${ELSEWHERE}', 'already_paid') ${not} ORDER BY v.received_at`,
    )
    .bind(group.id, new Date(ctx.nowMs - CARD_DAYS * 86_400_000).toISOString())
    .all<Open>();
  const open: Open[] = [];
  for (const p of results ?? []) {
    // One that is for another spot, or for somebody else, is not this money.
    if ((p.session_id && p.session_id !== at.sessionId) || (p.tournament_id && p.tournament_id !== at.tournamentId) || (p.player_id && p.player_id !== at.playerId)) continue;
    if (p.player_id || payerIs(await playersOf(ctx, group, p.payer), p.payer, [])?.player.id === at.playerId) open.push(p);
  }
  if (!open.length) return;
  const got = cents ?? (at.sessionId ? await latestCash(ctx, at) : null);
  const one = got === null ? undefined : open.find((p) => Number(p.amount_cents) === got + extCents || Number(p.amount_cents) === got);
  if (one) return settleHeld(ctx, group.id, [{ id: one.id, at }]);
  // One payment for several things, marked one after the other ("$28", two games): answered once they add up to it.
  for (const p of open.filter((x) => !x.session_id && !x.tournament_id)) if ((await handSince(ctx, group, at.playerId, p.received_at)) === Number(p.amount_cents)) return settleHeld(ctx, group.id, [{ id: p.id, at }]);
}

/** What the payment on this seat brought in, on top of credit and cash already there. */
async function latestCash(ctx: Ctx, at: Spot): Promise<number | null> {
  const row = await ctx.db
    .prepare(
      `SELECT payment_amount_cents - (SELECT COALESCE(SUM(c.amount_cents), 0) FROM credit_ledger c WHERE c.kind = 'used' AND c.session_id = ?1 AND c.player_id = ?2 AND c.ended_at IS NULL) AS cents
       FROM session_players WHERE session_id = ?1 AND player_id = ?2 AND payment_status = 'paid' AND self_paid_at IS NULL`,
    )
    .bind(at.sessionId!, at.playerId)
    .first<{ cents: number | null }>();
  return row?.cents === null || row?.cents === undefined ? null : Number(row.cents);
}

/** All he marked by hand for this player since then and did not take off again. Null: one of the lines does not say how much. */
async function handSince(ctx: Ctx, group: GroupRow, playerId: string, since: string): Promise<number | null> {
  const { results } = await ctx.db
    .prepare(
      `SELECT action, session_id, details_json, (SELECT display_name FROM players WHERE id = ?2) AS name FROM admin_audit_log
       WHERE group_id = ?1 AND created_at >= ?3 AND action IN ('marked_paid', 'marked_unpaid', 'tournament_ticket_marked_paid', 'tournament_ticket_confirmed') ORDER BY created_at, rowid`,
    )
    .bind(group.id, playerId, since)
    .all<{ action: string; session_id: string | null; details_json: string | null; name: string }>();
  const on = new Map<string, number>();
  for (const r of results ?? []) {
    const d = JSON.parse(r.details_json || '{}') as Record<string, unknown>;
    if (byPayment(d) || (d.playerId ? d.playerId !== playerId : d.player !== r.name)) continue;
    const key = r.session_id ?? `t:${String(d.tournament)}`;
    if (r.action === 'marked_unpaid') on.delete(key);
    else {
      const cents = Number(d.cashCents ?? d.amountCents) || 0;
      if (!cents) return null;
      on.set(key, (on.get(key) ?? 0) + cents);
    }
  }
  return [...on.values()].reduce((a, b) => a + b, 0);
}

export const handUnmarked = (ctx: Ctx, group: GroupRow, at: Spot): Promise<void> => quietly(reopen(ctx, group, at));

async function reopen(ctx: Ctx, group: GroupRow, at: Spot): Promise<void> {
  if (!at.sessionId) return;
  const { results } = await ctx.db
    .prepare(
      `SELECT v.id, v.payer, v.session_id FROM venmo_seen v JOIN session_players p ON p.session_id = ?3 AND p.player_id = v.player_id
       WHERE v.group_id = ?1 AND v.player_id = ?2 AND (v.session_id = ?3 OR (v.session_id IS NULL AND v.tournament_id IS NULL AND v.result = 'marked_paid')) AND (v.result = 'marked_paid' OR v.reason IN ('${ELSEWHERE}', 'already_paid')) AND COALESCE(v.reason, '') NOT LIKE 'tap:%'
         AND p.payment_status = 'unpaid' AND NOT EXISTS (SELECT 1 FROM credit_ledger c WHERE c.session_id = ?3 AND c.player_id = ?2 AND c.reason = 'cash' AND c.ended_at IS NULL)`,
    )
    .bind(group.id, at.playerId, at.sessionId)
    .all<{ id: string; payer: string | null; session_id: string | null }>();
  for (const p of results ?? []) {
    // One payment for two games: only once both are unmarked.
    if (!p.session_id && (await (await import('./venmoTap')).stillMarks(ctx, group, p.id))) continue;
    // Never a card on Home: he unmarked it himself just now, maybe because he gave the money back. In Settings it can be applied again.
    const ignore = !!p.payer && (await playersOf(ctx, group, p.payer)).some((x) => x.ignore);
    await ctx.db.batch([
      ctx.db
        .prepare("UPDATE venmo_seen SET result = 'no_match', reason = ?1, player_id = NULL, session_id = NULL, tournament_id = NULL WHERE id = ?2 AND player_id = ?3 AND session_id IS ?4 AND COALESCE(reason, '') NOT LIKE 'tap:%'")
        .bind(`${ignore ? ALWAYS : QUIET}undone`, p.id, at.playerId, p.session_id),
      ctx.db.prepare('DELETE FROM venmo_senders WHERE group_id = ? AND taught_by = ?').bind(group.id, p.id),
    ]);
  }
}
