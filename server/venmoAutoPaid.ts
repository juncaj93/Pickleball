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
// that is not a match keeps only the ID, the amount, the time, the result, (Zip 175) a reason code and (Zip 186) the sender's name. Rows older than 120 days are deleted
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
import { ticketAnswerNow } from './tournamentTickets';
import { ticketOf } from './tournamentMoney';
import { seatMoney, ticketPaid } from './venmoCards';
import { countedByHand, dueOf, extraOf, findExtra, findGames, findOwn, type Found, gamesOn, markPart, type NotFound, noteDay, owesExactly, spotOf, type Verdict, whichSeats, withExtra } from './venmoParts';
import { flagSeconds, isSecondPayment } from './venmoSecond';
import { mySignup, TOURNAMENT_COLS, type TournamentRow } from './tournament';
import { sendGmailConfirmation } from './waitlistEmail';
import { SWITCH_READ } from './speed';
import { lateFeeKind } from '../shared/lateFees';
import { type BareNote, type MailSays, readBareNote, readSiteNote, subjectName, verifyPaymentBody, verifyRejectedBody, verifyUnknownBody, type SiteNote } from '../shared/venmoMail';
import { firstNameFits, type Learned, namesAgree, nameWords, payerIs, senderKey, whoIs, type WhoPlayer } from '../shared/venmoWho';
import { ALWAYS, CARD_DAYS, QUIET, quietReason, venmoAutoPaidAllowed, VENMO_AUTO_PAID_TASK, type VenmoReason, type VenmoResult } from '../shared/venmoAutoPaid';

/** Rows are kept this long (about 4 months), then deleted. A payment older than 7 days is refused anyway (shared/venmoMail.ts MAX_AGE_MS). */
export const KEEP_MS = 120 * 86_400_000;
/** At most this many emails an hour are looked at (a flood at the private address cannot grow the table). */
export const MAX_PER_HOUR = 60;
const CAP_KIND = 'venmo_mail';
/** Payments that passed every check in the Worker count apart (their own 60 an hour). */
const PAY_CAP_KIND = 'venmo_pay';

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

// ---------- who and which game ----------

export { namesAgree, noteDay, whoIs };
export function pickPlayer(players: WhoPlayer[], noteName: string, payer: string): WhoPlayer | null {
  const r = whoIs(players, noteName, payer);
  return 'player' in r ? r.player : null;
}

/** The players, with who this payer was taught to be, and whether "Always ignore" is on for them (Zip 186, venmo_senders). One read. */
export async function playersOf(ctx: Ctx, group: GroupRow, payer: string): Promise<(WhoPlayer & { ignore: number })[]> {
  const mine = (col: string, more = '') => `COALESCE((SELECT ${col} FROM venmo_senders v WHERE v.group_id = ?1 AND v.payer = ?2${more}), 0)`;
  const res = await ctx.db
    .prepare(`SELECT id, display_name, venmo_handle, ${mine('1', ' AND v.player_id = players.id')} AS taught, ${mine('v.always_ignore')} AS "ignore" FROM players WHERE group_id = ?1`)
    .bind(group.id, senderKey(payer))
    .all<WhoPlayer & { ignore: number }>();
  return res.results ?? [];
}

/** Zip 185: whom this payer's earlier payments were for, by the site's own notes that name a player (never one Alex applied by hand, `reason`), and who has been paid for by others (`other`). Kept 120 days with the emails' rows. */
async function learnedOf(ctx: Ctx, group: GroupRow, payer: string): Promise<Learned[]> {
  const res = await ctx.db
    .prepare("SELECT player_id AS playerId, payer, COUNT(*) AS times FROM venmo_seen WHERE group_id = ?1 AND result = 'marked_paid' AND reason IS NULL AND payer IS NOT NULL AND note LIKE '% - %' AND player_id IS NOT NULL GROUP BY player_id, payer")
    .bind(group.id)
    .all<Learned & { payer: string }>();
  // Another payer only matters with the same first name: "Vic Doe" for a payer "Vic Other" (a friend who once paid for Vic says nothing).
  return (res.results ?? []).flatMap((l) => {
    if (l.payer === payer) return [{ playerId: l.playerId, times: Number(l.times) }];
    return nameWords(l.payer)[0] === nameWords(payer)[0] ? [{ playerId: l.playerId, times: Number(l.times), other: true as const }] : [];
  });
}

/** A game note: the one game that day the player is in (not canceled, no late fee), and the amount exactly what Mark paid would take now. */
async function findGame(ctx: Ctx, group: GroupRow, games: SessionRow[], playerId: string, amountCents: number, saysExtra: boolean): Promise<Verdict> {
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
  // Exactly one game: two games that day with this player in both is not a match (Alex picks the game).
  if (seats.length + fees.length > 1) return { why: 'two_games', sessionId: (seats[0]?.session ?? fees[0]).id };
  if (fees.length) return { why: feePaid ? 'already_paid' : 'late_fee', playerId, sessionId: fees[0].id };
  if (!seats.length) return games.length === 1 ? { why: 'not_in_game', playerId, sessionId: games[0].id } : { why: 'not_in_game' };
  const { session, roster } = seats[0];
  const at = { playerId, sessionId: session.id };
  // The same money picture Mark paid reads (server/admin.ts applyPayment), and the Pay screen's sum (server/owed.ts owedOf).
  const money = seatMoney(session, roster, group, (await moneyPicture(ctx.db, group, ctx.nowMs)).ledger, playerId);
  if (!money) return { why: 'changed', ...at };
  // Already paid (Alex marked it, or credit covers it all): nothing to do. "+ extra time" may still be for the extra time: Alex decides.
  if (dueOf(money) <= 0) return saysExtra ? { why: 'part_paid', sessionId: session.id } : { why: 'already_paid', ...at };
  // Zip 185: extra court time paid together with this seat. Never the player on the card then: its Mark paid takes the game's money only.
  const extra = withExtra(money, await extraOf(ctx, playerId), amountCents, saysExtra);
  if (extra === 'unclear') return { why: 'extra_time', sessionId: session.id };
  const which = extra ? extra.which : whichSeats(money, amountCents);
  return which ? { found: { playerId, parts: [{ kind: 'game', session, money, which, cents: amountCents, extCents: extra?.extCents ?? 0 }] } } : { why: 'amount', ...at };
}

/**
 * Zip 202: the request for extra court time alone carries the day's note ("Pickleball Tue Dec 29"), like a game's. So when the note's day has an
 * extra time share of exactly this amount, that is what it pays, not a second payment for a paid seat. The seat fitting too: Alex decides.
 */
async function orDaysExtra(ctx: Ctx, v: Verdict, games: SessionRow[], playerId: string, amountCents: number): Promise<Verdict> {
  if (!games.length) return v;
  const shares = (await extraOf(ctx, playerId)).filter((s) => games.some((g) => g.id === s.sessionId));
  const open = shares.filter((s) => !s.via && (s.openCents === amountCents || s.claimCents === amountCents));
  // That day's share of this amount is paid already (by hand, perhaps with this very money): never mark the seat too, nor say "Already paid" for it.
  if (!open.length) return shares.some((s) => s.fullCents === amountCents) && ('found' in v || v.why === 'already_paid') ? { why: 'many' } : v;
  if ('found' in v || open.length > 1) return { why: 'many' };
  if (v.why !== 'already_paid' && v.why !== 'amount') return v;
  return { found: { playerId, parts: [{ kind: 'extra', session: games.find((g) => g.id === open[0].sessionId)!, cents: amountCents }] } };
}

/**
 * Zip 202: a note with no name. The payer must clearly be one player (and never have paid for anyone else), and owe exactly this for the day or
 * days the note names. Anything short of that is the card.
 */
async function findBare(ctx: Ctx, group: GroupRow, note: BareNote, players: WhoPlayer[], organizer: string | null, pay: Pay): Promise<Verdict> {
  const games = note.kind === 'game' ? await gamesOn(ctx, group, note, pay.paidAtMs) : [];
  const game = games.length ? { sessionId: games[0].id } : {};
  const who = pay.payer ? payerIs(players, pay.payer, await learnedOf(ctx, group, pay.payer)) : null;
  if (!who?.alone) {
    const first = nameWords(pay.payer)[0];
    const named = players.filter((p) => nameWords(p.display_name)[0] === first).length;
    return { why: who || named === 1 ? 'many' : named ? 'same_name' : 'not_player', ...game };
  }
  const id = who.player.id;
  if (id === organizer) return { why: 'organizer', ...game };
  if (note.kind === 'games') return findGames(ctx, group, note, id, pay.amountCents, pay.paidAtMs);
  if (note.kind === 'extra') return findExtra(ctx, group, id, pay.amountCents);
  return orDaysExtra(ctx, await findGame(ctx, group, games, id, pay.amountCents, false), games, id, pay.amountCents);
}

/** A ticket note: the one tournament of that name (not canceled) the player is on the list of, and the amount exactly what the answer takes. */
async function findTicket(ctx: Ctx, group: GroupRow, note: Extract<SiteNote, { kind: 'ticket' }>, playerId: string, amountCents: number): Promise<Verdict> {
  const ts = (await ctx.db.prepare(`SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE group_id = ? AND name = ? COLLATE NOCASE AND status <> 'canceled'`).bind(group.id, note.tournament).all<TournamentRow>()).results ?? [];
  if (!ts.length) return { why: 'no_tournament' };
  const hits: { t: TournamentRow; cents: number; body: Record<string, unknown> }[] = [];
  const paidFor: string[] = [];
  let why: VenmoReason = 'not_in_tournament';
  for (const t of ts) {
    const signup = await mySignup(ctx.db, t.id, playerId);
    if (!signup || signup.status !== 'in') continue;
    const answer = await ticketAnswerNow(ctx, group, t, playerId);
    if (answer) {
      hits.push({ t, cents: answer.cents, body: { playerId, action: answer.action, cents: answer.cents } });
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
  return hits[0].cents === amountCents ? { found: { playerId, parts: [{ kind: 'ticket', ...hits[0] }] } } : { why: 'amount', playerId, tournamentId: hits[0].t.id };
}

/**
 * Where a payment that was not marked goes (Alex, Dec 23; it wins over Zip 175's "every payment gets a card"). 'card': admin Home, only when the note has
 * pickleball or tournament words (the site's own notes have them), or the sender is a player and it is exactly what they owe, one thing or several added
 * together. 'quiet': only the list in Settings. 'always': the same, whatever it says, from a sender he always ignores.
 * A sender who may be a player (two have that name, or only the first name fits, "Chris" for "Christopher") counts as one when the amount does too.
 */
async function placeOf(ctx: Ctx, group: GroupRow, pay: { payer: string | null; amountCents: number; paidAtMs: number; words: boolean; note: boolean }): Promise<{ place: 'card' | 'quiet' | 'always'; paidNow?: boolean }> {
  const payer = pay.payer ?? '';
  const players = await playersOf(ctx, group, payer);
  if (payer && players.some((p) => p.ignore)) return { place: 'always' };
  // A note nobody can read: also whether Alex marked something of theirs by hand just before the email came. Then no game is offered as the likely one.
  if (!payer || (pay.words && !pay.note)) return { place: pay.words ? 'card' : 'quiet' };
  const sure = payerIs(players, payer, await learnedOf(ctx, group, payer));
  const maybe = sure ? [sure.player] : players.filter((p) => namesAgree(p.display_name, payer) || firstNameFits(p.display_name, payer)).slice(0, 3);
  const organizer = await organizerIdOf(ctx.db, group);
  const { owes, paidNow } = await owesExactly(ctx, group, maybe.map((p) => p.id).filter((id) => id !== organizer), pay.amountCents, pay.paidAtMs);
  return { place: pay.words || owes ? 'card' : 'quiet', paidNow };
}

/** The one exact match for this payment, or why there is none (then nothing is marked). */
export async function findMatch(ctx: Ctx, group: GroupRow, pay: Pay): Promise<Verdict> {
  const v = await findOne(ctx, group, pay);
  if (!('found' in v) || !(await countedByHand(ctx, group, v.found, pay.paidAtMs, !pay.note))) return v;
  // Alex already counted money by hand on this: maybe this very payment.
  return { why: 'many', ...(pay.note ? cardSpot(v.found) : {}) };
}
type Pay = { amountCents: number; payer: string; note: string | null; paidAtMs: number; says?: MailSays };

async function findOne(ctx: Ctx, group: GroupRow, pay: Pay): Promise<Verdict> {
  const note = pay.note ? readSiteNote(pay.note) : null;
  const players = await playersOf(ctx, group, pay.payer);
  const organizer = await organizerIdOf(ctx.db, group);
  const bare = pay.note && !note ? readBareNote(pay.note) : null;
  if (bare) return findBare(ctx, group, bare, players, organizer, pay);
  if (!note) {
    // Zip 185, wider in Zip 186: the payer's own words say it is for a game or a tournament (all the site ever hears of them), the payer is one
    // player who never paid for anyone else, and the amount is one thing of that kind. Anything short of that is the card, as always.
    const who = pay.payer ? payerIs(players, pay.payer, await learnedOf(ctx, group, pay.payer)) : null;
    if (!who) {
      const first = nameWords(pay.payer)[0];
      return { why: first && !players.some((p) => nameWords(p.display_name)[0] === first) ? 'not_player' : 'note' };
    }
    if (!pay.says || pay.says === 'unclear' || !who.alone || who.player.id === organizer) return { why: 'note' };
    return findOwn(ctx, group, who.player.id, pay.amountCents, pay.paidAtMs, pay.says);
  }
  const games = note.kind === 'game' ? await gamesOn(ctx, group, note, pay.paidAtMs) : [];
  const who = whoIs(players, note.name, pay.payer);
  // Not sure who: that day's game is kept with the row, when there is one.
  const game = games.length ? { sessionId: games[0].id } : {};
  if ('why' in who) return { why: who.why, ...game };
  // The organizer pays the venue, never the group.
  if (who.player.id === organizer) return { why: 'organizer', ...game };
  if (note.kind === 'games') return findGames(ctx, group, note, who.player.id, pay.amountCents, pay.paidAtMs);
  if (note.kind === 'extra') return findExtra(ctx, group, who.player.id, pay.amountCents);
  if (note.kind !== 'game') return findTicket(ctx, group, note, who.player.id, pay.amountCents);
  const seat = await findGame(ctx, group, games, who.player.id, pay.amountCents, !!note.extra);
  return note.extra ? seat : orDaysExtra(ctx, seat, games, who.player.id, pay.amountCents);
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
  const ago = (ms: number) => new Date(ctx.nowMs - ms).toISOString();
  await ctx.db
    .batch([
      ctx.db.prepare('DELETE FROM venmo_seen WHERE group_id = ? AND received_at < ?').bind(groupId, ago(KEEP_MS)),
      ctx.db.prepare('DELETE FROM venmo_held WHERE group_id = ? AND received_at < ?').bind(groupId, ago(CARD_DAYS * 86_400_000)),
      ctx.db.prepare('DELETE FROM rate_events WHERE kind IN (?, ?) AND created_at < ?').bind(CAP_KIND, PAY_CAP_KIND, ago(86_400_000)),
    ])
    .catch(() => {});
}

/** What a card may say it is for: a game or ticket with nothing else in the payment. With extra time in it, only the game (its Mark paid takes no extra time). */
function cardSpot(f: Found): Omit<NotFound, 'why'> {
  const p = f.parts.length === 1 ? f.parts[0] : null;
  if (p?.kind === 'game' && p.extCents > 0) return { sessionId: p.session.id };
  return p && p.kind !== 'extra' ? spotOf(f) : {};
}

export type VenmoAnswer = { ok: true; result: VenmoResult | 'duplicate' | 'skipped'; skipped?: string; reason?: VenmoReason };

/**
 * POST /api/cron/venmo-email, from the Venmo mail Worker only (X-Venmo-Secret):
 *   { kind: 'payment', txnId, amountCents, payer, note, paidAtMs, sure?, says? }         a genuine Venmo payment to Alex (every check passed in the
 *                                                                     Worker; `sure: false`: its body did not show the amount, so it is only shown;
 *                                                                     `says`: no site note, and the payer's own is for a 'game' or a 'tournament')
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

  if (!money) {
    ctx.waitUntil(cleanUp(ctx, group.id));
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
  // After the switch read, never beside it (Zip 185): a write at that very moment turns "Fewer database trips" off for this email, and Cloudflare
  // allows 50 database calls per visit, which a payment for two games then passes.
  ctx.waitUntil(cleanUp(ctx, group.id));
  const id = newId();
  const payer = pay?.payer ?? subjectName(unknown?.subject);
  const [claimed] = await ctx.db.batch([
    ctx.db
      .prepare("INSERT OR IGNORE INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result, reason, payer) VALUES (?, ?, ?, ?, ?, 'no_match', 'error', ?)")
      // Zip 186 (Alex): the sender's name on every read, pickleball or not. Never the words of a note.
      .bind(id, group.id, money.txnId, money.amountCents, ctx.nowIso, payer),
    ...(on
      ? [
          ctx.db
            .prepare('INSERT INTO venmo_held (id, group_id, amount_cents, payer, note, subject, received_at) SELECT id, group_id, amount_cents, ?2, ?3, ?4, received_at FROM venmo_seen WHERE id = ?1')
            .bind(id, payer, money.note, unknown?.subject ?? null),
        ]
      : []),
  ]);
  if ((claimed.meta?.changes ?? 0) !== 1) return { ok: true, result: 'duplicate' };

  /**
   * Not a match: the reason on the email's row; its card learns who and which game, or goes when nothing is needed from Alex. Zip 182: a spot
   * already paid keeps its card when this is truly a second payment (server/venmoSecond.ts), and its row says which spot (ids only, never a
   * name or a note) when it is the money Alex marked by hand, so the next payment for that spot can be told apart. A second one's row has no spot.
   * Every other one goes where placeOf says: a card on Home, or only the list in Settings. `sure`: it fit when it came, so it is a card.
   */
  const noMatch = async (n: NotFound, fit = false): Promise<VenmoAnswer> => {
    const paidSpot = n.why === 'already_paid' && !!n.playerId;
    // A check that breaks shows the card: money is never hidden by an error.
    const second = paidSpot && !!pay && (await isSecondPayment(ctx, group.id, { id, ...n, playerId: n.playerId!, amountCents: pay.amountCents, paidAtMs: pay.paidAtMs }).catch(() => true));
    const counted = quietReason(n.why) && !second;
    // The same here: whatever breaks, the card stays.
    const words = fit || second || n.why === 'error' || !!money.note || !!money.says;
    const { place, paidNow } = counted ? { place: 'quiet' as const, paidNow: false } : await placeOf(ctx, group, { payer, amountCents: money.amountCents, paidAtMs: money.paidAtMs, words, note: n.why === 'note' }).catch(() => ({ place: 'card' as const, paidNow: true }));
    const why = n.why === 'note' && paidNow ? 'many' : n.why;
    const aside = counted || place === 'card' ? '' : place === 'always' ? ALWAYS : QUIET;
    await ctx.db.batch([
      ctx.db
        .prepare('UPDATE venmo_seen SET reason = ?, player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?')
        .bind(`${aside}${why}`, ...(paidSpot && !second && pay ? [n.playerId!, n.sessionId ?? null, n.tournamentId ?? null] : [null, null, null]), id),
      ...(on
        ? [
            place !== 'card'
              ? ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(id)
              : ctx.db.prepare('UPDATE venmo_held SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(n.playerId ?? null, n.sessionId ?? null, n.tournamentId ?? null, id),
          ]
        : []),
    ]);
    return { ok: true, result: 'no_match', reason: why };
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
  const at = spotOf(found);
  if (!pay) return noMatch({ why: 'unknown_email', ...cardSpot(found) }, true);
  // The email's body did not show the amount its subject says: Alex decides.
  if (!pay.sure) return noMatch({ why: 'amount', ...cardSpot(found) }, true);

  if (on) {
    // Who and which game go on the card's row first: should this stop halfway, the card sees the seat is paid and goes by itself. On the
    // email's own row too (Zip 182), so two payments for one spot at the same moment see each other. Zip 185: a payment for several things
    // has only the player there, so its card stays until all of it is marked.
    await ctx.db.batch([
      ctx.db.prepare('UPDATE venmo_held SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id),
      ctx.db.prepare('UPDATE venmo_seen SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?').bind(at.playerId, at.sessionId ?? null, at.tournamentId ?? null, id),
    ]);
    let done = 0;
    let stopped = false;
    for (const part of found.parts) {
      // "Nothing changed" (someone marked it at that very moment) is not a mark by this email, and neither is a refusal ("look again").
      if (!(await markPart(ctx, group, found.playerId, part, { venmo: true, venmoId: id }).catch(() => false))) {
        stopped = true;
        break;
      }
      done++;
    }
    if (stopped && done === 0) {
      // Quiet only when nothing is owed any more; two $14 payments at once for a player and their guest leave $14 owed, so the second one is
      // shown. Zip 182: when the spot was paid at that very moment (two payments at once), this one is the second.
      const again = await findMatch(ctx, group, pay).catch(() => null);
      return noMatch(again && 'why' in again && again.why === 'already_paid' ? again : { why: 'changed', ...cardSpot(found) }, true);
    }
    if (stopped) {
      // Zip 185: some of it is marked. The card keeps only the rest of the money, and the thing it was for when that is one game or ticket.
      const left = found.parts.slice(done);
      const rest = cardSpot({ playerId: found.playerId, parts: left });
      const cents = left.reduce((n, p) => n + p.cents, 0);
      await ctx.db.batch([
        ctx.db.prepare('UPDATE venmo_held SET amount_cents = ? WHERE id = ?').bind(cents, id),
        ctx.db.prepare('UPDATE venmo_seen SET amount_cents = ? WHERE id = ?').bind(cents, id),
      ]);
      return noMatch({ why: 'rest', ...rest }, true);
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
  if (on) for (const part of found.parts) if (part.kind !== 'extra') await flagSeconds(ctx, group.id, spotOf({ playerId: found.playerId, parts: [part] })).catch(() => {});
  return { ok: true, result };
}
