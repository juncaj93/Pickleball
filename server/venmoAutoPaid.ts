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
// that is not a match keeps only the ID, the amount, the time, the result and (Zip 175) a reason code. Rows older than 120 days are deleted
// when a new email arrives.
//
// A SECOND PAYMENT (Zip 182, 🎾182.followups): a payment for a spot already paid by OTHER money gets a card too ("Already paid"), so Alex can give
// it back. The email of the payment he already counted by hand stays quiet, and so does the same email twice (server/venmoSecond.ts).
//
// NOTHING IS LOST (Zip 175, 🎾175.venmo): while the switch is on, a payment that is not a match (and not the one already counted or "not a
// payment to you") also waits in venmo_held (migration 0038) as one quiet card on admin Home until Alex answers it (server/venmoCards.ts). The card's row
// is written together with the email's own row, BEFORE the matching, and taken away on a match, so not even a crash in between loses a payment.
import type { Ctx } from './context';
import { newId } from './crypto';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { audit, getGroup, loadRoster, organizerIdOf, type GroupRow, type SessionRow } from './repo';
import { moneyPicture } from './credit';
import { requireAdmin } from './auth';
import { sameSecret } from './tasks';
import { ticketActionFor, ticketAnswerNow } from './tournamentTickets';
import { ticketOf } from './tournamentMoney';
import { markSeats, seatMoney, ticketPaid, type SeatMoney, type SeatsMarked } from './venmoCards';
import { flagSeconds, isSecondPayment } from './venmoSecond';
import { mySignup, TOURNAMENT_COLS, type TournamentRow } from './tournament';
import { sendGmailConfirmation } from './waitlistEmail';
import { hasViaShares } from './extension';
import { SWITCH_READ } from './speed';
import { lateFeeKind } from '../shared/lateFees';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { readSiteNote, verifyPaymentBody, verifyRejectedBody, verifyUnknownBody, weekdayName, type SiteNote } from '../shared/venmoMail';
import { CARD_DAYS, quietReason, seatsPaidBy, venmoAutoPaidAllowed, venmoStatusLine, VENMO_AUTO_PAID_TASK, type VenmoReason, type VenmoResult } from '../shared/venmoAutoPaid';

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
      `SELECT v.received_at, v.result, v.reason, v.amount_cents, p.display_name AS player, s.starts_at, t.name AS tournament
       FROM venmo_seen v LEFT JOIN players p ON p.id = v.player_id LEFT JOIN sessions s ON s.id = v.session_id LEFT JOIN tournaments t ON t.id = v.tournament_id
       WHERE v.group_id = ? ORDER BY v.received_at DESC LIMIT 1`,
    )
    .bind(group.id)
    .first<{ received_at: string; result: VenmoResult; reason: string | null; amount_cents: number | null; player: string | null; starts_at: string | null; tournament: string | null }>()
    .catch(() => null);
  const line = venmoStatusLine(
    row ? { at: row.received_at, result: row.result, reason: row.reason, amountCents: row.amount_cents, player: row.player, gameStartsAt: row.starts_at, tournament: row.tournament } : null,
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
 * The one player the note names, or why not. The note carries the name the site showed that player (their display name, unique in the group).
 * When two or more players share the note's first name, the payer's own Venmo name is checked against ALL of them ("Ryan" and "Ryan Jones"
 * both agree with a payer "Ryan Jones": that is two, so nothing), and exactly one must agree; when the note names one of them in full, that
 * one must be the one that agrees.
 */
export function whoIs(players: PlayerLite[], noteName: string, payer: string): { player: PlayerLite } | { why: 'same_name' | 'not_in_group' } {
  const n = norm(noteName);
  const first = words(noteName)[0];
  const sameFirst = first ? players.filter((p) => words(p.display_name)[0] === first) : [];
  if (sameFirst.length === 0) return { why: 'not_in_group' };
  const exact = players.filter((p) => norm(p.display_name) === n);
  if (exact.length > 1) return { why: 'same_name' };
  if (sameFirst.length === 1) {
    if (exact.length === 1) return { player: exact[0] };
    return words(noteName).length === 1 ? { player: sameFirst[0] } : { why: 'not_in_group' };
  }
  const agree = sameFirst.filter((p) => namesAgree(p.display_name, payer));
  if (agree.length !== 1 || (exact.length > 0 && exact[0] !== agree[0])) return { why: 'same_name' };
  return { player: agree[0] };
}
export function pickPlayer(players: PlayerLite[], noteName: string, payer: string): PlayerLite | null {
  const r = whoIs(players, noteName, payer);
  return 'player' in r ? r.player : null;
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
  | { kind: 'game'; session: SessionRow; playerId: string; money: SeatMoney; which: SeatsMarked }
  | { kind: 'ticket'; t: TournamentRow; playerId: string; body: Record<string, unknown> };

/** Zip 175: no match, why, and as much as the note does say for certain (the card uses it). `playerId` only with its one game or tournament. */
export interface NotFound {
  why: VenmoReason;
  playerId?: string;
  sessionId?: string;
  tournamentId?: string;
}
export type Verdict = { found: Found } | NotFound;

async function playersOf(ctx: Ctx, group: GroupRow): Promise<PlayerLite[]> {
  const res = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ?').bind(group.id).all<PlayerLite>();
  return res.results ?? [];
}

/** The games (not canceled) on the day a note names, earliest first. */
async function gamesOn(ctx: Ctx, group: GroupRow, note: Extract<SiteNote, { kind: 'game' }>, paidAtMs: number): Promise<SessionRow[]> {
  const day = noteDay(note, group.timezone, paidAtMs);
  if (!day) return [];
  const next = new Date(Date.UTC(day.y, day.m - 1, day.d + 1));
  const from = new Date(zonedTimeToUtc(day.y, day.m, day.d, 0, 0, group.timezone)).toISOString();
  const to = new Date(zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, group.timezone)).toISOString();
  return (await ctx.db.prepare("SELECT * FROM sessions WHERE group_id = ? AND starts_at >= ? AND starts_at < ? AND status <> 'canceled' ORDER BY starts_at").bind(group.id, from, to).all<SessionRow>()).results ?? [];
}

/** A game note: the one game that day the player is in (not canceled, no late fee), and the amount exactly what Mark paid would take now. */
async function findGame(ctx: Ctx, group: GroupRow, games: SessionRow[], playerId: string, amountCents: number): Promise<Verdict> {
  if (!games.length) return { why: 'no_game' };
  const seats: { session: SessionRow; roster: Awaited<ReturnType<typeof loadRoster>> }[] = [];
  const fees: SessionRow[] = [];
  let feePaid = false;
  for (const s of games) {
    const roster = await loadRoster(ctx.db, s.id);
    const row = roster.find((r) => r.player_id === playerId);
    if (row && lateFeeKind(row, s)) {
      fees.push(s);
      feePaid = row.payment_status === 'paid' && !row.self_paid_at;
    }
    else if (row && row.status === 'confirmed') seats.push({ session: s, roster });
  }
  // Exactly one game: two games that day with this player in both is not a match (Alex marks it; Pick who opens the first).
  if (seats.length + fees.length > 1) return { why: 'two_games', sessionId: (seats[0]?.session ?? fees[0]).id };
  if (fees.length) return { why: feePaid ? 'already_paid' : 'late_fee', playerId, sessionId: fees[0].id };
  if (!seats.length) return games.length === 1 ? { why: 'not_in_game', playerId, sessionId: games[0].id } : { why: 'not_in_game' };
  const { session, roster } = seats[0];
  const at = { playerId, sessionId: session.id };
  // The same money picture Mark paid reads (server/admin.ts applyPayment), and the Pay screen's sum (server/owed.ts owedOf).
  const money = seatMoney(session, roster, group, (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger, playerId);
  if (!money) return { why: 'changed', ...at };
  // Already paid (Alex marked it, or credit covers it all): nothing to do.
  if (money.paid || (money.claimedCents === null ? money.owedCents : money.claimedCents) <= 0) return { why: 'already_paid', ...at };
  // Extra time paid together with this seat ("$17 due", `ext_via`) follows the seat's Mark paid: the email's amount could not be checked
  // against both, so that seat is left for Alex.
  if (await hasViaShares(ctx.db, session.id, playerId)) return { why: 'extra_time', ...at };
  // An "I paid" still waiting for Alex: Mark paid confirms it. The amount must be what they said they sent (the I paid minus credit on it).
  // Otherwise what the Pay screen asks for: the price now minus credit (and cash held) on the seat. Zip 175: with a guest in, everything
  // the player and the guest owe (the guest's share is on the player's own seat), or only the player's own share.
  // Zip 179: up to 3 guests, and any set of the unpaid people that only adds up one way. An I paid for less than the seat owes now (a guest
  // was added after it): the amount can also be everything the player and the guests owe.
  const which =
    money.claimedCents === null || money.claimedCents === amountCents
      ? money.claimedCents === null
        ? seatsPaidBy(amountCents, money.ownCents, money.guestCents)
        : 'all'
      : money.guestCents.length && money.claimedCents < money.owedCents && amountCents === money.owedCents
        ? 'all'
        : // Or exactly what is left on top of the I paid (Pay and the one Request ask for that): the guests, and the I paid keeps waiting.
          money.rest && amountCents === money.rest.cents
          ? { host: false, guests: money.rest.guests }
          : null;
  return which ? { found: { kind: 'game', session, playerId, money, which } } : { why: 'amount', ...at };
}

/** A ticket note: the one tournament of that name (not canceled) the player is on the list of, and the amount exactly what the answer takes. */
async function findTicket(ctx: Ctx, group: GroupRow, note: Extract<SiteNote, { kind: 'ticket' }>, playerId: string, amountCents: number): Promise<Verdict> {
  const ts = (await ctx.db.prepare(`SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE group_id = ? AND name = ? COLLATE NOCASE AND status <> 'canceled'`).bind(group.id, note.tournament).all<TournamentRow>()).results ?? [];
  if (!ts.length) return { why: 'no_tournament' };
  const hits: Extract<Found, { kind: 'ticket' }>[] = [];
  const paidFor: string[] = [];
  let why: VenmoReason = 'not_in_tournament';
  for (const t of ts) {
    const signup = await mySignup(ctx.db, t.id, playerId);
    if (!signup || signup.status !== 'in') continue;
    const answer = await ticketAnswerNow(ctx, group, t, playerId);
    if (answer) {
      hits.push({ kind: 'ticket', t, playerId, body: { playerId, action: answer.action, cents: answer.cents } });
      continue;
    }
    const k = await ticketOf(ctx.db, t.id, playerId);
    const paid = !!k && ticketPaid({ priceCents: k.price_cents, creditCents: k.credit_cents, paidCents: k.paid_cents, claimCents: k.claim_cents });
    why = paid ? 'already_paid' : 'tickets_closed';
    if (paid) paidFor.push(t.id);
  }
  // Zip 182: which paid ticket, when it is only one (the "Already paid" card, server/venmoSecond.ts).
  if (!hits.length && paidFor.length === 1) return { why: 'already_paid', playerId, tournamentId: paidFor[0] };
  if (hits.length !== 1) return { why: hits.length ? 'amount' : why };
  return (hits[0].body.cents as number) === amountCents ? { found: hits[0] } : { why: 'amount', playerId, tournamentId: hits[0].t.id };
}

/** The one exact match for this payment, or why there is none (then nothing is marked). */
export async function findMatch(ctx: Ctx, group: GroupRow, pay: { amountCents: number; payer: string; note: string | null; paidAtMs: number }): Promise<Verdict> {
  const note = pay.note ? readSiteNote(pay.note) : null;
  if (!note) return { why: 'note' };
  const games = note.kind === 'game' ? await gamesOn(ctx, group, note, pay.paidAtMs) : [];
  const who = whoIs(await playersOf(ctx, group), note.name, pay.payer);
  // Not sure who: Pick who opens that day's game, when there is one.
  const game = games.length ? { sessionId: games[0].id } : {};
  if ('why' in who) return { why: who.why, ...game };
  // The organizer pays the venue, never the group.
  if (who.player.id === (await organizerIdOf(ctx.db, group))) return { why: 'organizer', ...game };
  return note.kind === 'game' ? findGame(ctx, group, games, who.player.id, pay.amountCents) : findTicket(ctx, group, note, who.player.id, pay.amountCents);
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
  await ctx.db.prepare('DELETE FROM venmo_held WHERE group_id = ? AND received_at < ?').bind(groupId, new Date(ctx.nowMs - CARD_DAYS * 86_400_000).toISOString()).run().catch(() => {});
  await ctx.db.prepare('DELETE FROM rate_events WHERE kind IN (?, ?) AND created_at < ?').bind(CAP_KIND, PAY_CAP_KIND, new Date(ctx.nowMs - 86_400_000).toISOString()).run().catch(() => {});
}

export type VenmoAnswer = { ok: true; result: VenmoResult | 'duplicate' | 'skipped'; skipped?: string; reason?: VenmoReason };

/**
 * POST /api/cron/venmo-email, from the Venmo mail Worker only (X-Venmo-Secret):
 *   { kind: 'payment', txnId, amountCents, payer, note, paidAtMs, sure? }   a genuine Venmo payment to Alex (every check passed in the Worker;
 *                                                                     `sure: false`: its body did not show the amount, so it is only shown)
 *   { kind: 'unknown', txnId, amountCents, subject, note, paidAtMs }  Zip 175: a genuine "paid" email in a subject nobody has seen: only shown
 *   { kind: 'rejected', txnId?, amountCents?, why? }                  a Venmo-looking email that failed a check: recorded, never marked
 *   { kind: 'gmail_text', subject, body, code }                       Google's forwarding confirmation: ONE Telegram (setup only)
 */
export async function cronVenmoEmail(ctx: Ctx, body: Record<string, unknown>): Promise<VenmoAnswer | Record<string, unknown>> {
  if (!secretOk(ctx)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  if (body.kind === 'gmail_text') return sendGmailConfirmation(ctx, body);
  const pay = body.kind === 'payment' ? verifyPaymentBody(body) : null;
  const unknown = body.kind === 'unknown' ? verifyUnknownBody(body) : null;
  const rejected = body.kind === 'rejected' ? verifyRejectedBody(body) : null;
  const money = pay ?? unknown;
  if (!money && !rejected) throw new HttpError(400, 'bad_request', 'Bad request.');
  // Never from the demo or Pretend.
  if (ctx.env.SANDBOX || isPretend(ctx.db)) return { ok: true, result: 'skipped', skipped: 'demo' };
  const group = await getGroup(ctx.db);
  if (!group) return { ok: true, result: 'skipped', skipped: 'no_group' };
  // Two separate hourly caps: emails that passed every check (Venmo's signature cannot be forged) never wait behind refused ones.
  if (!(await takePlace(ctx, money ? PAY_CAP_KIND : CAP_KIND))) return { ok: true, result: 'skipped', skipped: 'limit' };
  ctx.waitUntil(cleanUp(ctx, group.id));

  if (!money) {
    // Only the ID, the amount, the time, the result and a reason code. Never a name or a note.
    await ctx.db
      .prepare("INSERT INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result, reason) VALUES (?, ?, ?, ?, ?, 'rejected', ?)")
      .bind(newId(), group.id, rejected!.txnId, rejected!.amountCents, ctx.nowIso, rejected!.why)
      .run();
    return { ok: true, result: 'rejected' };
  }

  // The claim on this Transaction ID comes first, as "no match" with nothing but the ID, the amount and the time: a second copy (Gmail
  // forwarding again, a replay, two at once) finds it taken and does nothing. Zip 175: while the switch is on, its card is written in the
  // same step (only when the claim landed), so whatever happens after this line the payment is marked or shown, never lost.
  // A switch that cannot be read is not "off": the error goes out before anything is written, and the Worker tries again.
  const on = venmoAutoPaidAllowed(ctx.env.VENMO_AUTO_PAID) && !!(await ctx.db.prepare(SWITCH_READ).bind(group.id, VENMO_AUTO_PAID_TASK).first());
  const id = newId();
  const [claimed] = await ctx.db.batch([
    ctx.db
      .prepare("INSERT OR IGNORE INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result, reason) VALUES (?, ?, ?, ?, ?, 'no_match', 'error')")
      .bind(id, group.id, money.txnId, money.amountCents, ctx.nowIso),
    ...(on
      ? [
          ctx.db
            .prepare('INSERT INTO venmo_held (id, group_id, amount_cents, payer, note, subject, received_at) SELECT id, group_id, amount_cents, ?2, ?3, ?4, received_at FROM venmo_seen WHERE id = ?1')
            .bind(id, pay?.payer ?? null, money.note, unknown?.subject ?? null),
        ]
      : []),
  ]);
  if ((claimed.meta?.changes ?? 0) !== 1) return { ok: true, result: 'duplicate' };

  /**
   * Not a match: the reason on the email's row; its card learns who and which game, or goes when nothing is needed from Alex. Zip 182: a spot
   * already paid keeps its card when this is truly a second payment (server/venmoSecond.ts), and its row says which spot (ids only, never a
   * name or a note) when it is the money Alex marked by hand, so the next payment for that spot can be told apart. A second one's row has no spot.
   */
  const noMatch = async (n: NotFound): Promise<VenmoAnswer> => {
    const paidSpot = n.why === 'already_paid' && !!n.playerId;
    // A check that breaks shows the card: money is never hidden by an error.
    const second = paidSpot && !!pay && (await isSecondPayment(ctx, group.id, { id, ...n, playerId: n.playerId!, amountCents: pay.amountCents, paidAtMs: pay.paidAtMs }).catch(() => true));
    await ctx.db.batch([
      ctx.db
        .prepare('UPDATE venmo_seen SET reason = ?, player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?')
        .bind(n.why, ...(paidSpot && !second && pay ? [n.playerId!, n.sessionId ?? null, n.tournamentId ?? null] : [null, null, null]), id),
      ...(on
        ? [
            quietReason(n.why) && !second
              ? ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(id)
              : ctx.db.prepare('UPDATE venmo_held SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(n.playerId ?? null, n.sessionId ?? null, n.tournamentId ?? null, id),
          ]
        : []),
    ]);
    return { ok: true, result: 'no_match', reason: n.why };
  };

  let verdict: Verdict;
  try {
    // An unknown email has no payer name to go by; its note may still say who and which game, for the card's button.
    verdict = await findMatch(ctx, group, pay ?? { ...unknown!, payer: '' });
  } catch {
    verdict = { why: 'error' };
  }
  if (!('found' in verdict)) return noMatch(pay ? verdict : { ...verdict, why: 'unknown_email' });
  const found = verdict.found;
  const at: { playerId: string; sessionId?: string; tournamentId?: string } = { playerId: found.playerId, ...(found.kind === 'game' ? { sessionId: found.session.id } : { tournamentId: found.t.id }) };
  if (!pay) return noMatch({ why: 'unknown_email', ...at });
  // The email's body did not show the amount its subject says: Alex decides.
  if (!pay.sure) return noMatch({ why: 'amount', ...at });

  if (on) {
    // Who and which game go on the card's row first: should this stop halfway, the card sees the seat is paid and goes by itself. On the
    // email's own row too (Zip 182), so two payments for one spot at the same moment see each other.
    await ctx.db.batch([
      ctx.db.prepare('UPDATE venmo_held SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id),
      ctx.db.prepare('UPDATE venmo_seen SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id),
    ]);
    try {
      const changed =
        found.kind === 'game'
          ? await markSeats(ctx, group, found.session, found.money, found.which, pay.amountCents, { venmo: true })
          : (await ticketActionFor(ctx, group, found.t.id, found.body, false, { venmo: true })).changed !== false;
      // "Nothing changed" (someone marked it at that very moment) is not a mark by this email. Quiet only when nothing is owed any more; two
      // $14 payments at once for a player and their guest leave $14 owed, so the second one is shown.
      if (!changed) {
        const again = await findMatch(ctx, group, pay);
        return noMatch('why' in again && again.why === 'already_paid' ? again : { why: 'changed', ...at });
      }
    } catch {
      // A refusal ("look again": the seat or the ticket changed since the read) marks nothing: Alex decides. Zip 182: when the spot was paid
      // at that very moment (two payments at once), this one is the second.
      const again = await findMatch(ctx, group, pay).catch(() => null);
      return noMatch(again && 'why' in again && again.why === 'already_paid' ? again : { why: 'changed', ...at });
    }
  }
  const result: VenmoResult = on ? 'marked_paid' : 'would_mark';
  // A match may keep who and what (History reads them); a non-match keeps nothing more than it already has.
  await ctx.db.batch([
    ctx.db
      .prepare('UPDATE venmo_seen SET result = ?, reason = NULL, player_id = ?, session_id = ?, tournament_id = ?, payer = ?, note = ? WHERE id = ?')
      .bind(result, at.playerId, at.sessionId ?? null, at.tournamentId ?? null, pay.payer, pay.note, id),
    ...(on ? [ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(id)] : []),
  ]);
  // Zip 182: an earlier payment for this spot still waiting on its card ($20.00 sent by mistake, then the right $14.00) is now one too many.
  if (on) await flagSeconds(ctx, group.id, at).catch(() => {});
  return { ok: true, result };
}
