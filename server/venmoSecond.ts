// Zip 182 (🎾182.followups): is a Venmo payment for a spot already paid (a player, their guests, or a tournament ticket) truly a SECOND payment?
// Then Alex gets a card, so he can give it back. This file never writes money: only which emails are already counted.
//
// The usual quiet case: Alex sees "Ryan paid you $14.00" on his phone and taps Mark paid before Google forwards the email. That email is the
// very money he counted. So a payment is quiet only when a mark BY HAND on this spot has money no email has answered yet, and that mark was not
// made long before the payment. Everything else came on top. Totals on the seat are not compared: money that left it since (a drop, a guest
// taken off, an Undo, a lower final price) would make an honest late email look like a second payment.
// The same email twice never gets here: its Transaction ID is already taken (server/venmoAutoPaid.ts).
import type { Ctx } from './context';

/** "Sending it now": Alex may tap Mark paid a little before the money is really sent. */
export const HAND_FIRST_MS = 30 * 60_000;

export interface Spot {
  playerId: string;
  sessionId?: string;
  tournamentId?: string;
}

const SPOT = 'group_id = ? AND player_id = ? AND session_id IS ? AND tournament_id IS ?';
const spotValues = (groupId: string, at: Spot) => [groupId, at.playerId, at.sessionId ?? null, at.tournamentId ?? null];

interface HandMoney {
  /** Marked by hand and not answered by any email yet. */
  openCents: number;
  /** The last mark by hand. */
  lastMs: number;
  /** Emails known for this spot (marked by them, answered on a card, or quiet). */
  emails: number;
}

const MARKS = ['marked_paid', 'marked_unpaid', 'player_self_paid', 'tournament_ticket_marked_paid', 'tournament_ticket_confirmed'];

/** The marks on this spot (History) and its emails, in the order they happened. A second payment's row has no spot on it, so it never counts here. */
async function handMoney(ctx: Ctx, groupId: string, at: Spot): Promise<HandMoney> {
  const [log, seen] = await ctx.db.batch([
    ctx.db
      .prepare(
        `SELECT a.action, a.details_json, a.created_at, (SELECT display_name FROM players WHERE id = ?2) AS name FROM admin_audit_log a
         WHERE a.group_id = ?1 AND a.action IN (${MARKS.map((m) => `'${m}'`).join(', ')}) AND a.session_id IS ?3
           AND (?4 IS NULL OR a.created_at >= (SELECT created_at FROM tournaments WHERE id = ?4)) ORDER BY a.created_at`,
      )
      .bind(groupId, at.playerId, at.sessionId ?? null, at.tournamentId ?? null),
    ctx.db.prepare(`SELECT result, reason, amount_cents, received_at FROM venmo_seen WHERE ${SPOT} AND result <> 'rejected' ORDER BY received_at`).bind(...spotValues(groupId, at)),
  ]);
  const emails = (seen.results ?? []) as { result: string; reason: string | null; amount_cents: number; received_at: string }[];
  // One that marked the spot itself needs nothing here. A quiet email answers a mark made before it came. One Alex answered on its card came first, and its own mark follows.
  const events: { t: string; cents: number; card?: boolean; mark?: { action: string; details_json: string; name: string } }[] = [
    ...((log.results ?? []) as { action: string; details_json: string; created_at: string; name: string }[]).map((m) => ({ t: m.created_at, cents: 0, mark: m })),
    ...emails.filter((e) => e.result === 'no_match').map((e) => ({ t: e.received_at, cents: Number(e.amount_cents), card: e.reason !== 'already_paid' })),
  ].sort((a, b) => a.t.localeCompare(b.t));
  let open = 0;
  let last = 0;
  let lastMs = 0;
  let claimed = 0;
  let onCards = 0;
  for (const e of events) {
    if (!e.mark) {
      if (e.card) onCards += e.cents;
      else open = Math.max(0, open - e.cents);
      continue;
    }
    const d = JSON.parse(e.mark.details_json || '{}') as Record<string, unknown>;
    if (d.playerId ? d.playerId !== at.playerId : d.player !== e.mark.name) continue;
    const cents = Number(d.cashCents ?? d.amountCents ?? claimed) || 0;
    // Zip 186: a payment's own mark taken off again (Change game, Not pickleball): it was never money by hand.
    if (e.mark.action === 'marked_unpaid' && d.venmoId) continue;
    if (e.mark.action === 'player_self_paid') claimed = Math.max(0, (Number(d.amountCents) || cents) - (Number(d.creditCents) || 0)); // all they say they sent so far, a first I paid included
    else if (e.mark.action === 'marked_unpaid') {
      // One share taken off, or the latest payment.
      const off = d.share ? Number(d.amountCents) || 0 : last || open;
      open = Math.max(0, open - off);
      last = 0;
    } else if (d.venmo === true || d.venmoId) last = 0; // an email's own, or (Zip 186) the payment Alex applied
    else {
      last = Math.max(0, cents - onCards);
      onCards = 0;
      open += last;
      if (last > 0) lastMs = Date.parse(e.t);
    }
  }
  return { openCents: open, lastMs, emails: emails.length };
}

/** Was this spot paid in the last seconds with no line in History yet? A mark writes the seat first and its line right after. */
async function markLanding(ctx: Ctx, at: Spot): Promise<boolean> {
  const row = await (at.tournamentId
    ? ctx.db.prepare('SELECT updated_at AS t FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').bind(at.tournamentId, at.playerId)
    : ctx.db.prepare('SELECT payment_updated_at AS t FROM session_players WHERE session_id = ? AND player_id = ?').bind(at.sessionId ?? '', at.playerId)
  ).first<{ t: string | null }>();
  return Math.abs(ctx.nowMs - Date.parse(row?.t ?? '')) < 10_000;
}

/** With no other email on the spot, the mark is for this money whatever the exact amount (Alex may have rounded it by hand). */
const counted = (h: HandMoney, others: number, amountCents: number, paidAtMs: number) => h.openCents > 0 && h.lastMs >= paidAtMs - HAND_FIRST_MS && (others === 0 || amountCents <= h.openCents);

/**
 * A payment for a paid spot. True: it is on top of what already pays it. False: it is the money Alex marked by hand, and its row now says so (the
 * ids of the spot). Two emails at the same moment: the count in the same statement lets only one of them take that mark.
 */
export async function isSecondPayment(ctx: Ctx, groupId: string, p: Spot & { id: string; amountCents: number; paidAtMs: number }): Promise<boolean> {
  await ctx.db.prepare('UPDATE venmo_seen SET player_id = NULL, session_id = NULL, tournament_id = NULL WHERE id = ?').bind(p.id).run();
  let waited = false;
  for (let i = 0; i < 6; i++) {
    const h = await handMoney(ctx, groupId, p);
    if (!counted(h, h.emails, p.amountCents, p.paidAtMs)) {
      if (waited || !(await markLanding(ctx, p))) return true;
      waited = true;
      await new Promise((done) => setTimeout(done, 1000));
      continue;
    }
    const took = await ctx.db
      .prepare(
        `UPDATE venmo_seen SET reason = 'already_paid', player_id = ?1, session_id = ?2, tournament_id = ?3 WHERE id = ?4
           AND (SELECT COUNT(*) FROM venmo_seen WHERE group_id = ?5 AND player_id = ?1 AND session_id IS ?2 AND tournament_id IS ?3 AND result <> 'rejected') = ?6`,
      )
      .bind(p.playerId, p.sessionId ?? null, p.tournamentId ?? null, p.id, groupId, h.emails)
      .run();
    if ((took.meta?.changes ?? 0) === 1) return false;
  }
  return true;
}

/** Is this spot paid right now (not an I paid nobody confirmed yet)? */
async function isPaid(ctx: Ctx, at: Spot): Promise<boolean> {
  return !!(await (at.tournamentId
    ? ctx.db.prepare('SELECT 1 AS x FROM tournament_tickets WHERE tournament_id = ? AND player_id = ? AND claim_cents = 0 AND credit_cents + paid_cents >= price_cents').bind(at.tournamentId, at.playerId)
    : ctx.db.prepare("SELECT 1 AS x FROM session_players WHERE session_id = ? AND player_id = ? AND payment_status = 'paid' AND self_paid_at IS NULL").bind(at.sessionId ?? '', at.playerId)
  ).first());
}

/**
 * A payment just paid this spot. Any OTHER payment still waiting on a card for the same spot is a second one, unless a mark by hand counted it:
 * its card says so and stays, instead of going away because the spot is paid.
 */
export async function flagSeconds(ctx: Ctx, groupId: string, at: Spot): Promise<void> {
  const waiting =
    (
      await ctx.db
        .prepare(`SELECT id, amount_cents, received_at FROM venmo_held WHERE ${SPOT} AND subject IS NULL ORDER BY received_at`)
        .bind(...spotValues(groupId, at))
        .all<{ id: string; amount_cents: number; received_at: string }>()
    ).results ?? [];
  if (!waiting.length || !(await isPaid(ctx, at))) return;
  const h = await handMoney(ctx, groupId, at);
  for (const w of waiting) {
    if (counted(h, h.emails, Number(w.amount_cents), Date.parse(w.received_at))) continue;
    // Never one whose Mark paid is being tapped right now (reason 'tap:...'): that tap answers it.
    await ctx.db
      .prepare("UPDATE venmo_seen SET reason = 'already_paid', player_id = NULL, session_id = NULL, tournament_id = NULL WHERE id = ? AND result = 'no_match' AND COALESCE(reason, '') NOT LIKE 'tap:%'")
      .bind(w.id)
      .run();
  }
}
