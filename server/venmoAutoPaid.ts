// Zip 159 (🎾159.venmo): "Venmo auto-paid". When a Venmo "paid you" email shows a payment that matches one player and one game (or one
// tournament ticket) exactly, the site marks that player paid by itself, through the SAME code as the organizer's Mark paid
// (server/admin.ts setPaymentFor, server/tournamentTickets.ts ticketActionFor): credits, History, the "N haven't paid" card, the game-day
// pill and an I paid waiting all behave exactly as they do after the tap. No Telegram, no card, no alert on a match (Alex's choice).
//
// The door: the Venmo mail Worker (worker-mail/) checks the email (Venmo's own signature, sent to Alex, forwarded by his Gmail; see
// shared/venmoMail.ts) and POSTs only the facts to /api/cron/venmo-email with the shared secret VENMO_MAIL_SECRET. Wrong or missing secret:
// 401 and nothing else.
//
// THE SWITCH: Settings > Feature switches > "Venmo auto-paid" (one task_log row, task 'venmo_auto_paid_on', like every switch), OFF at first,
// and the VENMO_AUTO_PAID kill switch in wrangler.toml ("off" = never mark, needs a deploy). While off, every email is still recorded and a
// match says "would mark paid", so Alex can test safely.
//
// THE RECORD (table venmo_seen, migration 0035): one row per email, keyed by Venmo's Transaction ID so one payment never counts twice. A row
// that is not a match keeps only the ID, the amount, the time and the result. Rows older than 120 days are deleted when a new email arrives.
import type { Ctx } from './context';
import { newId } from './crypto';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { audit, getGroup, loadRoster, organizerIdOf, settingsOf, sharesFor, type GroupRow, type SessionRow } from './repo';
import { moneyPicture } from './credit';
import { requireAdmin } from './auth';
import { sameSecret } from './tasks';
import { setPaymentFor } from './admin';
import { ticketActionFor, ticketAnswerNow } from './tournamentTickets';
import { mySignup, TOURNAMENT_COLS, type TournamentRow } from './tournament';
import { sendGmailConfirmation } from './waitlistEmail';
import { hasViaShares } from './extension';
import { SWITCH_READ } from './speed';
import { moneySeen, seatCredit } from '../shared/credit';
import { lateFeeKind } from '../shared/lateFees';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { readSiteNote, verifyPaymentBody, verifyRejectedBody, weekdayName, type SiteNote } from '../shared/venmoMail';
import { venmoAutoPaidAllowed, venmoStatusLine, VENMO_AUTO_PAID_TASK, type VenmoResult } from '../shared/venmoAutoPaid';

/** Rows are kept this long (about 4 months), then deleted. A payment older than 7 days is refused anyway (shared/venmoMail.ts MAX_AGE_MS). */
export const KEEP_MS = 120 * 86_400_000;
/** At most this many emails an hour are looked at (a flood at the private address cannot grow the table). */
export const MAX_PER_HOUR = 60;
const CAP_KIND = 'venmo_mail';
/** Payments that passed every check in the Worker count apart (their own 60 an hour). */
const PAY_CAP_KIND = 'venmo_pay';
/** How far a note's date may be from the payment (a game paid weeks late still counts; a year off does not). */
const DATE_WINDOW_MS = 120 * 86_400_000;

// ---------- the switch ----------

export async function venmoAutoPaidForAll(ctx: Ctx, groupId: string): Promise<boolean> {
  const row = await ctx.db.prepare(SWITCH_READ).bind(groupId, VENMO_AUTO_PAID_TASK).first().catch(() => null);
  return !!row;
}

/** Marks for real only when the kill switch allows it AND the Settings row is on. */
export async function venmoAutoPaidOn(ctx: Ctx, groupId: string): Promise<boolean> {
  return venmoAutoPaidAllowed(ctx.env.VENMO_AUTO_PAID) && (await venmoAutoPaidForAll(ctx, groupId));
}

async function setForAll(ctx: Ctx, groupId: string, on: boolean): Promise<void> {
  await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(groupId, VENMO_AUTO_PAID_TASK).run();
  if (on) await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), groupId, VENMO_AUTO_PAID_TASK, ctx.nowIso).run();
}

/** PUT /api/admin/venmo-auto-paid-switch { on }: Settings > Feature switches > "Venmo auto-paid". */
export async function setVenmoAutoPaidSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (typeof body.on !== 'boolean') throw new HttpError(400, 'invalid_on', 'on must be true or false.');
  await setForAll(ctx, group.id, body.on);
  await audit(ctx.db, group.id, null, body.on ? 'venmo_auto_paid_on' : 'venmo_auto_paid_off', {}, ctx.nowIso);
  return { ok: true, on: body.on };
}

/** GET /api/admin/venmo-status: the Settings row's one line (the newest email and what happened). Only when Settings shows the row. */
export async function venmoStatus(ctx: Ctx) {
  const group = await requireAdmin(ctx);
  const row = await ctx.db
    .prepare(
      `SELECT v.received_at, v.result, v.amount_cents, p.display_name AS player, s.starts_at, t.name AS tournament
       FROM venmo_seen v LEFT JOIN players p ON p.id = v.player_id LEFT JOIN sessions s ON s.id = v.session_id LEFT JOIN tournaments t ON t.id = v.tournament_id
       WHERE v.group_id = ? ORDER BY v.received_at DESC LIMIT 1`,
    )
    .bind(group.id)
    .first<{ received_at: string; result: VenmoResult; amount_cents: number | null; player: string | null; starts_at: string | null; tournament: string | null }>()
    .catch(() => null);
  const line = venmoStatusLine(
    row ? { at: row.received_at, result: row.result, amountCents: row.amount_cents, player: row.player, gameStartsAt: row.starts_at, tournament: row.tournament } : null,
    group.timezone,
  );
  return { line };
}

// ---------- who and which game ----------

interface PlayerLite {
  id: string;
  display_name: string;
}

const norm = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const words = (s: string) => norm(s).split(' ').filter(Boolean);

/** Does the site's name ("Christopher V.", "Ryan") agree with the payer's Venmo name ("Christopher Vance", "Ryan Smith")? */
export function namesAgree(siteName: string, payer: string): boolean {
  const a = words(siteName);
  const b = words(payer);
  if (!a.length || !b.length || a[0] !== b[0]) return false;
  if (a.length === 1) return true;
  if (b.length === 1) return false;
  const last = a[a.length - 1].replace(/\.$/, '');
  return !!last && b[b.length - 1].startsWith(last);
}

/**
 * The one player the note names, or null. The note carries the name the site showed that player (their display name, unique in the group).
 * When two or more players share the note's first name, the payer's own Venmo name is checked against ALL of them ("Ryan" and "Ryan Jones"
 * both agree with a payer "Ryan Jones": that is two, so nothing), and exactly one must agree; when the note names one of them in full, that
 * one must be the one that agrees.
 */
export function pickPlayer(players: PlayerLite[], noteName: string, payer: string): PlayerLite | null {
  const n = norm(noteName);
  const first = words(noteName)[0];
  if (!first) return null;
  const exact = players.filter((p) => norm(p.display_name) === n);
  if (exact.length > 1) return null;
  const sameFirst = players.filter((p) => words(p.display_name)[0] === first);
  if (sameFirst.length === 0) return null;
  if (sameFirst.length === 1) {
    if (exact.length === 1) return exact[0];
    return words(noteName).length === 1 ? sameFirst[0] : null;
  }
  const agree = sameFirst.filter((p) => namesAgree(p.display_name, payer));
  if (agree.length !== 1) return null;
  return exact.length === 0 || exact[0] === agree[0] ? agree[0] : null;
}

/** The calendar day the note names ("Tue Dec 15"), in the year that makes it that weekday nearest the payment, or null. */
export function noteDay(note: { weekday: string; month: number; day: number }, tz: string, paidAtMs: number): { y: number; m: number; d: number } | null {
  const ref = localParts(paidAtMs, tz).year;
  let best: { y: number; m: number; d: number; gap: number } | null = null;
  for (const y of [ref - 1, ref, ref + 1]) {
    const at = new Date(Date.UTC(y, note.month - 1, note.day));
    if (at.getUTCMonth() !== note.month - 1 || weekdayName(at.getUTCDay()) !== note.weekday) continue;
    const gap = Math.abs(zonedTimeToUtc(y, note.month, note.day, 12, 0, tz) - paidAtMs);
    if (gap <= DATE_WINDOW_MS && (!best || gap < best.gap)) best = { y, m: note.month, d: note.day, gap };
  }
  return best ? { y: best.y, m: best.m, d: best.d } : null;
}

export type Found =
  | { kind: 'game'; session: SessionRow; playerId: string; body: Record<string, unknown> }
  | { kind: 'ticket'; t: TournamentRow; playerId: string; body: Record<string, unknown> };

async function playersOf(ctx: Ctx, group: GroupRow): Promise<PlayerLite[]> {
  const res = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ?').bind(group.id).all<PlayerLite>();
  return res.results ?? [];
}

/** A game note: the one game that day the player is in (not canceled, no late fee), and the amount exactly what Mark paid would take now. */
async function findGame(ctx: Ctx, group: GroupRow, note: Extract<SiteNote, { kind: 'game' }>, playerId: string, amountCents: number, paidAtMs: number): Promise<Found | null> {
  const day = noteDay(note, group.timezone, paidAtMs);
  if (!day) return null;
  const next = new Date(Date.UTC(day.y, day.m - 1, day.d + 1));
  const from = new Date(zonedTimeToUtc(day.y, day.m, day.d, 0, 0, group.timezone)).toISOString();
  const to = new Date(zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, group.timezone)).toISOString();
  const sessions = (await ctx.db.prepare("SELECT * FROM sessions WHERE group_id = ? AND starts_at >= ? AND starts_at < ? AND status <> 'canceled'").bind(group.id, from, to).all<SessionRow>()).results ?? [];
  const seats: { session: SessionRow; roster: Awaited<ReturnType<typeof loadRoster>> }[] = [];
  for (const s of sessions) {
    const roster = await loadRoster(ctx.db, s.id);
    const row = roster.find((r) => r.player_id === playerId);
    if (row && row.status === 'confirmed' && !lateFeeKind(row, s)) seats.push({ session: s, roster });
  }
  // Exactly one game: two games that day with this player in both is not a match (Alex marks it).
  if (seats.length !== 1) return null;
  const { session, roster } = seats[0];
  const row = roster.find((r) => r.player_id === playerId)!;
  // Extra time paid together with this seat ("$17 due", `ext_via`) follows the seat's Mark paid: the email's amount could not be checked
  // against both, so that seat is left for Alex.
  if (await hasViaShares(ctx.db, session.id, playerId)) return null;
  const price = sharesFor(session, roster, settingsOf(group)).get(playerId);
  if (price === undefined) return null;
  // The same money picture Mark paid reads (server/admin.ts applyPayment), and the Pay screen's sum (server/owed.ts owedOf).
  const ledger = (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger;
  const seat = seatCredit(ledger, session.id, playerId, { paymentStatus: row.payment_status, paidAt: row.paid_at, refundedAt: row.refunded_at });
  const onSeat = seat.usedCents + seat.cashCents;
  const seen = moneySeen({
    paymentStatus: row.payment_status,
    paymentAmountCents: row.payment_amount_cents,
    refunded: !!row.refunded_at,
    selfPaid: !!row.self_paid_at,
    creditCents: seat.usedCents,
    cashCents: seat.cashCents,
    priceCents: price,
    finalizedAt: session.finalized_at ?? null,
  });
  if (row.payment_status === 'unpaid') {
    // What the Pay screen asks for: the up-front price minus credit (and cash held) already on the seat. Credit covering part is fine.
    const owed = price - onSeat;
    if (owed <= 0 || owed !== amountCents) return null;
    return { kind: 'game', session, playerId, body: { playerId, paid: true, cents: owed, seen } };
  }
  // An "I paid" still waiting for Alex: Mark paid confirms it. The amount must be what they said they sent (the I paid minus credit on it).
  if (row.payment_status === 'paid' && row.self_paid_at && !row.refunded_at) {
    const claimed = (row.payment_amount_cents ?? 0) - onSeat;
    if (claimed <= 0 || claimed !== amountCents) return null;
    return { kind: 'game', session, playerId, body: { playerId, paid: true, seen } };
  }
  // Already paid (Alex marked it, or no money is owed): nothing to do.
  return null;
}

/** A ticket note: the one tournament of that name (not canceled) the player is on the list of, and the amount exactly what the answer takes. */
async function findTicket(ctx: Ctx, group: GroupRow, note: Extract<SiteNote, { kind: 'ticket' }>, playerId: string, amountCents: number): Promise<Found | null> {
  const ts = (await ctx.db.prepare(`SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE group_id = ? AND name = ? COLLATE NOCASE AND status <> 'canceled'`).bind(group.id, note.tournament).all<TournamentRow>()).results ?? [];
  const hits: Found[] = [];
  for (const t of ts) {
    const signup = await mySignup(ctx.db, t.id, playerId);
    if (!signup || signup.status !== 'in') continue;
    const answer = await ticketAnswerNow(ctx, group, t, playerId);
    if (answer) hits.push({ kind: 'ticket', t, playerId, body: { playerId, action: answer.action, cents: answer.cents } });
  }
  if (hits.length !== 1) return null;
  return (hits[0].body.cents as number) === amountCents ? hits[0] : null;
}

/** The one exact match for this payment, or null (then nothing is marked). */
export async function findMatch(ctx: Ctx, group: GroupRow, pay: { amountCents: number; payer: string; note: string | null; paidAtMs: number }): Promise<Found | null> {
  const note = pay.note ? readSiteNote(pay.note) : null;
  if (!note) return null;
  const player = pickPlayer(await playersOf(ctx, group), note.name, pay.payer);
  if (!player) return null;
  // The organizer pays the venue, never the group.
  if (player.id === (await organizerIdOf(ctx.db, group))) return null;
  return note.kind === 'game' ? findGame(ctx, group, note, player.id, pay.amountCents, pay.paidAtMs) : findTicket(ctx, group, note, player.id, pay.amountCents);
}

// ---------- the door ----------

function secretOk(ctx: Ctx): boolean {
  const secret = ctx.env.VENMO_MAIL_SECRET ?? '';
  return !!secret && sameSecret(ctx.req.headers.get('X-Venmo-Secret') ?? '', secret);
}

/** One of this hour's places, or false when they are used up (written first, counted after). */
async function takePlace(ctx: Ctx, kind: string): Promise<boolean> {
  const id = newId();
  await ctx.db.prepare("INSERT INTO rate_events (id, kind, client_key, created_at) VALUES (?, ?, 'server', ?)").bind(id, kind, ctx.nowIso).run();
  const row = await ctx.db.prepare('SELECT COUNT(*) AS n FROM rate_events WHERE kind = ? AND created_at > ?').bind(kind, new Date(ctx.nowMs - 3600_000).toISOString()).first<{ n: number }>();
  if ((row?.n ?? 0) > MAX_PER_HOUR) {
    await ctx.db.prepare('DELETE FROM rate_events WHERE id = ?').bind(id).run();
    return false;
  }
  return true;
}

/** Old rows go (120 days), and this door's old rate marks (a day). Never worth failing anything over. */
async function cleanUp(ctx: Ctx, groupId: string): Promise<void> {
  await ctx.db.prepare('DELETE FROM venmo_seen WHERE group_id = ? AND received_at < ?').bind(groupId, new Date(ctx.nowMs - KEEP_MS).toISOString()).run().catch(() => {});
  await ctx.db.prepare('DELETE FROM rate_events WHERE kind IN (?, ?) AND created_at < ?').bind(CAP_KIND, PAY_CAP_KIND, new Date(ctx.nowMs - 86_400_000).toISOString()).run().catch(() => {});
}

export type VenmoAnswer = { ok: true; result: VenmoResult | 'duplicate' | 'skipped'; skipped?: string };

/**
 * POST /api/cron/venmo-email, from the Venmo mail Worker only (X-Venmo-Secret):
 *   { kind: 'payment', txnId, amountCents, payer, note, paidAtMs }   a genuine Venmo payment to Alex (every check passed in the Worker)
 *   { kind: 'rejected', txnId?, amountCents? }                        a Venmo-looking email that failed a check: recorded, never marked
 *   { kind: 'gmail_text', subject, body, code }                       Google's forwarding confirmation: ONE Telegram (setup only)
 */
export async function cronVenmoEmail(ctx: Ctx, body: Record<string, unknown>): Promise<VenmoAnswer | Record<string, unknown>> {
  if (!secretOk(ctx)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  if (body.kind === 'gmail_text') return sendGmailConfirmation(ctx, body);
  const pay = body.kind === 'payment' ? verifyPaymentBody(body) : null;
  const rejected = body.kind === 'rejected' ? verifyRejectedBody(body) : null;
  if (!pay && !rejected) throw new HttpError(400, 'bad_request', 'Bad request.');
  // Never from the demo or Pretend.
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return { ok: true, result: 'skipped', skipped: 'demo' };
  const group = await getGroup(ctx.db);
  if (!group) return { ok: true, result: 'skipped', skipped: 'no_group' };
  // Two separate hourly caps: emails that passed every check (Venmo's signature cannot be forged) never wait behind refused ones.
  if (!(await takePlace(ctx, pay ? PAY_CAP_KIND : CAP_KIND))) return { ok: true, result: 'skipped', skipped: 'limit' };
  ctx.waitUntil(cleanUp(ctx, group.id));

  if (!pay) {
    // Only the ID, the amount, the time and the result. Never a reason, a name or a note.
    await ctx.db
      .prepare("INSERT INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result) VALUES (?, ?, ?, ?, ?, 'rejected')")
      .bind(newId(), group.id, rejected!.txnId, rejected!.amountCents, ctx.nowIso)
      .run();
    return { ok: true, result: 'rejected' };
  }

  // The claim on this Transaction ID comes first, as "no match" with nothing but the ID, the amount and the time: a second copy (Gmail
  // forwarding again, a replay, two at once) finds it taken and does nothing.
  const id = newId();
  const claimed = await ctx.db
    .prepare("INSERT OR IGNORE INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result) VALUES (?, ?, ?, ?, ?, 'no_match')")
    .bind(id, group.id, pay.txnId, pay.amountCents, ctx.nowIso)
    .run();
  if ((claimed.meta?.changes ?? 0) !== 1) return { ok: true, result: 'duplicate' };

  let found: Found | null = null;
  try {
    found = await findMatch(ctx, group, pay);
  } catch {
    found = null;
  }
  if (!found) return { ok: true, result: 'no_match' };

  const on = await venmoAutoPaidOn(ctx, group.id);
  let result: VenmoResult = 'would_mark';
  if (on) {
    try {
      const out =
        found.kind === 'game'
          ? await setPaymentFor(ctx, group, found.session, found.body, { venmo: true })
          : await ticketActionFor(ctx, group, found.t.id, found.body, false, { venmo: true });
      // "Nothing changed" (already as wanted by the time it ran) is not a mark by this email.
      result = (out as { changed?: boolean }).changed === false ? 'no_match' : 'marked_paid';
    } catch {
      // A refusal ("look again": the seat or the ticket changed since the read) marks nothing: the row stays "no match".
      result = 'no_match';
    }
  }
  if (result !== 'no_match') {
    // A match may keep who and what (History reads them); a non-match keeps nothing more than it already has.
    await ctx.db
      .prepare('UPDATE venmo_seen SET result = ?, player_id = ?, session_id = ?, tournament_id = ?, payer = ?, note = ? WHERE id = ?')
      .bind(result, found.playerId, found.kind === 'game' ? found.session.id : null, found.kind === 'ticket' ? found.t.id : null, pay.payer, pay.note, id)
      .run();
  }
  return { ok: true, result };
}
