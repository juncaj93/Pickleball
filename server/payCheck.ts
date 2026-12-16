// Zip 160 (🎾160.paid): the claims behind the organizer's "Check Ryan's $14" cards (shared/payCheck.ts has the rules and the words), and the
// Players sheet's "Pays another way" switch (players.pays_another_way, migration 0036).
//
// Speed: the dashboard builds the list from rows it already reads (the games' seats, the Home tournament's tickets, the owed tickets) plus ONE
// small read of Zip 159's "would mark paid" rows, sent in the dashboard's shared trip (server/admin.ts dashboardReads): no new trip.
import type { Ctx } from './context';
import { HttpError } from './http';
import * as v from './validate';
import { audit, type GroupRow, type PlayerRow, type ReadSpec, type RosterRow, type SessionRow } from './repo';
import { requireAdmin } from './auth';
import { isPaymentClaim, moneySeen, seatCredit, type CreditRow } from '../shared/credit';
import { lateFeeKind } from '../shared/lateFees';
import { OWED_MARK } from '../shared/tournamentTickets';
import type { AdminOwedTicket, AdminTournamentView } from '../shared/tournament';
import { venmoSaw, type PayCheck, type VenmoSeenClaim } from '../shared/payCheck';

/** "Would mark paid" rows are looked at this far back (a claim older than this has its card regardless). */
const SEEN_DAYS = 30;

/** Zip 159's matches while its switch was off ("would mark paid"): who, which game or tournament, how much. Rides the dashboard's trip. */
export const venmoSeenRead = (groupId: string, nowMs: number): ReadSpec => ({
  sql: `SELECT player_id, session_id, tournament_id, amount_cents FROM venmo_seen WHERE group_id = ? AND result = 'would_mark' AND received_at > ?`,
  values: [groupId, new Date(nowMs - SEEN_DAYS * 86_400_000).toISOString()],
});

export async function venmoSeenClaims(ctx: Ctx, groupId: string): Promise<VenmoSeenClaim[]> {
  const q = venmoSeenRead(groupId, ctx.nowMs);
  const rows = await ctx.db
    .prepare(q.sql)
    .bind(...q.values)
    .all<{ player_id: string | null; session_id: string | null; tournament_id: string | null; amount_cents: number | null }>()
    .then((r) => r.results ?? [])
    .catch(() => []);
  return rows
    .filter((r) => !!r.player_id)
    .map((r) => ({ playerId: r.player_id!, sessionId: r.session_id, tournamentId: r.tournament_id, amountCents: r.amount_cents === null ? null : Number(r.amount_cents) }));
}

/** When an I paid was tapped: claim_at, or the time after 'owed:' for an I paid on an owed ticket. */
const claimTime = (claimAt: string | null | undefined): string | null => {
  if (!claimAt || claimAt === OWED_MARK) return null;
  return claimAt.startsWith(`${OWED_MARK}:`) ? claimAt.slice(OWED_MARK.length + 1) : claimAt;
};

/**
 * Every claim still waiting for the organizer that no Venmo email has been seen for. Games: a seat that is in, on a game that is on, paid by
 * the player's own I paid (self-marked) and not confirmed; a seat that left or a game canceled keeps its own card (PaymentClaimCard), a late
 * fee and the organizer's own seat never get one. Tickets: an I paid waiting on the Home tournament's tickets, and on an owed ticket.
 */
export function payChecksOf(input: {
  sessions: SessionRow[];
  rosters: Map<string, RosterRow[]>;
  ledger: CreditRow[];
  prices: (s: SessionRow, roster: RosterRow[]) => Map<string, number>;
  players: PlayerRow[];
  organizerId: string | null;
  tour: AdminTournamentView | null;
  owed: AdminOwedTicket[];
  seen: VenmoSeenClaim[];
}): PayCheck[] {
  const another = new Set(input.players.filter((p) => Number(p.pays_another_way) === 1).map((p) => p.id));
  const out: PayCheck[] = [];
  for (const s of input.sessions) {
    if (s.status === 'canceled') continue;
    const roster = input.rosters.get(s.id) ?? [];
    let prices: Map<string, number> | null = null;
    for (const r of roster) {
      if (r.player_id === input.organizerId || r.status !== 'confirmed' || r.payment_status !== 'paid' || !r.self_paid_at || r.refunded_at) continue;
      if (lateFeeKind(r, s)) continue;
      const played = s.finalized_at && r.played === 0 ? false : null;
      if (isPaymentClaim({ status: r.status, paymentStatus: r.payment_status, selfPaid: true, refundedAt: r.refunded_at, played }, false)) continue;
      const seat = seatCredit(input.ledger, s.id, r.player_id, { paymentStatus: r.payment_status, paidAt: r.paid_at, refundedAt: r.refunded_at });
      const cents = Math.max(0, (r.payment_amount_cents ?? 0) - seat.usedCents - seat.cashCents);
      if (cents <= 0) continue;
      prices ??= input.prices(s, roster);
      out.push({
        key: `game:${s.id}:${r.player_id}`,
        kind: 'game',
        playerId: r.player_id,
        name: r.display_name,
        cents,
        at: r.self_paid_at!,
        another: another.has(r.player_id),
        sessionId: s.id,
        startsAt: s.starts_at,
        seen: moneySeen({
          paymentStatus: r.payment_status,
          paymentAmountCents: r.payment_amount_cents,
          refunded: !!r.refunded_at,
          selfPaid: true,
          creditCents: seat.usedCents,
          cashCents: seat.cashCents,
          priceCents: prices.get(r.player_id) ?? null,
          finalizedAt: s.finalized_at ?? null,
        }),
      });
    }
  }
  const tickets = new Set<string>();
  const ticket = (tournamentId: string, tournament: string, date: string | null, playerId: string, name: string, cents: number, claimAt: string | null) => {
    const at = claimTime(claimAt);
    const key = `ticket:${tournamentId}:${playerId}`;
    if (!at || cents <= 0 || playerId === input.organizerId || tickets.has(key)) return;
    tickets.add(key);
    out.push({ key, kind: 'ticket', playerId, name, cents, at, another: another.has(playerId), tournamentId, tournament, date });
  };
  // A ticket whose player left keeps the older claim card (src/pages/admin/Tournament.tsx TicketClaimCard), as a game seat that left does.
  const t = input.tour;
  if (t && t.status !== 'canceled') for (const k of t.tickets ?? []) if (!k.organizer && !k.out) ticket(t.id, t.name, t.finalDate ?? null, k.playerId, k.name, k.claimCents, k.claimAt);
  for (const o of input.owed) if (o.waiting) ticket(o.tournamentId, o.name, o.date, o.playerId, o.playerName, o.cents, o.claimAt ?? null);
  return out.filter((c) => !venmoSaw(c, input.seen));
}

/** PUT /api/admin/players/:id/pays-another-way { on }: the Players sheet's PAYMENT switch. */
export async function setPaysAnotherWay(ctx: Ctx, body: Record<string, unknown>) {
  const group: GroupRow = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'player');
  const on = v.bool(body.on, 'on');
  const res = await ctx.db.prepare('UPDATE players SET pays_another_way = ? WHERE id = ? AND group_id = ?').bind(on ? 1 : 0, id, group.id).run();
  if ((res.meta?.changes ?? 0) !== 1) throw new HttpError(404, 'player_not_found', 'Player not found.');
  const p = await ctx.db.prepare('SELECT display_name FROM players WHERE id = ?').bind(id).first<{ display_name: string }>();
  await audit(ctx.db, group.id, null, 'pays_another_way', { player: p?.display_name ?? '', playerId: id, on }, ctx.nowIso);
  return { ok: true, on };
}
