// Zip 186 (🎾186.venmo): what Alex can do with a Venmo payment, on the Venmo card in Settings and on admin Home. One decision: both read and write
// the same row (venmo_seen), so an answer in one place is the answer in the other.
//
//   Apply             marks exactly one game or ticket, or two games of one player together (`alsoId`: both or neither), only when the amount is exactly
//                     what Mark paid would take there, by the organizer's own Mark paid.
//   Change game       takes this payment's own mark off again, then applies it to another game.
//   Not pickleball    takes the mark off; the payment then counts as ignored.
//   Ignore, Undo ignore, Always ignore (a sender who is no player).
//
// MONEY SAFETY: one tap at a time in the whole group (withTurn), and every tap reads the payment again once it is its turn, so one payment can never
// mark two seats, whatever is tapped twice, on two screens or on two phones. What a payment marked is known from History (`venmoId` on the line), and
// only that is ever taken off, only while the seat's payment is still the very one it made. History is written by the same Mark paid as always.
import type { Ctx } from './context';
import { requireAdmin } from './auth';
import { applyPayment, setPaymentFor } from './admin';
import { moneyPicture } from './credit';
import { adminExtensionPayment } from './extension';
import { setSharesFor } from './guestActions';
import { HttpError } from './http';
import { audit, getPlayers, getSession, loadRoster, organizerIdOf, type GroupRow, type RosterRow, type SessionRow } from './repo';
import { adminTournamentFor, TOURNAMENT_COLS, type TournamentRow, tournamentsFlags } from './tournament';
import { ticketActionFor, ticketAnswerNow, ticketUnmark } from './tournamentTickets';
import { playersOf } from './venmoAutoPaid';
import { doneElsewhere, type HeldRow, mailMarks, markSeats, planPart, seatMoney, settleHeld, shareNames, stoppedTurn, TURN, turnFloor, withTurn } from './venmoCards';
import { extraOf, oversOf } from './venmoParts';
import { type Picture, pickOf, seatInFull, seatTakes } from './venmoPicks';
import { flagSeconds } from './venmoSecond';
import * as v from './validate';
import { viewOnlyCookie } from './viewOnly';
import { formatShortDate } from '../shared/time';
import { ALWAYS, APPLIED, CARD_DAYS, ELSEWHERE, IGNORED, QUIET, reasonWords, venmoAmount, type VenmoPick, type VenmoResult, type VenmoRow } from '../shared/venmoAutoPaid';
import { firstNameFits, payerIs, senderKey } from '../shared/venmoWho';

/** The Settings card shows this many. */
const ROWS = 2;
const again = () => new HttpError(409, 'changed', 'This just changed. Look again.');
const wrongPlayer = () => new HttpError(409, 'changed', 'The rest of this payment is for the same player.');
const answered = () => new HttpError(409, 'answered', 'This one was already answered.');

/** One payment, from the email's own row and (while it waits on Home) its card's row. */
interface Pay {
  id: string;
  group_id: string;
  amount_cents: number | null;
  received_at: string;
  result: VenmoResult;
  reason: string | null;
  payer: string | null;
  note: string | null;
  player_id: string | null;
  session_id: string | null;
  tournament_id: string | null;
  held: string | null;
  held_player: string | null;
  held_session: string | null;
  held_tournament: string | null;
  held_note: string | null;
  starts_at: string | null;
  tournament: string | null;
  ignored: number;
}
const PAY = (which: string) => `SELECT v.id, v.group_id, v.amount_cents, v.received_at, v.result, v.reason, COALESCE(v.payer, h.payer) AS payer, v.note, v.player_id, v.session_id, v.tournament_id,
    h.id AS held, h.player_id AS held_player, h.session_id AS held_session, h.tournament_id AS held_tournament, h.note AS held_note, s.starts_at, t.name AS tournament,
    CASE WHEN h.id IS NULL THEN 0 ELSE (SELECT COUNT(*) FROM venmo_seen i WHERE i.group_id = v.group_id AND i.payer = COALESCE(v.payer, h.payer) AND i.reason LIKE '${IGNORED}%') END AS ignored
  FROM (${which}) v LEFT JOIN venmo_held h ON h.id = v.id LEFT JOIN sessions s ON s.id = v.session_id LEFT JOIN tournaments t ON t.id = v.tournament_id`;

type State = { is: 'paid'; mine: boolean } | { is: 'ignored'; aside?: 'quiet' | 'always' } | { is: 'second' } | { is: 'open' };
/** `reason`: the one the row has when nobody is tapping it. */
function stateOf(p: Pay, reason = p.reason): State {
  if (reason?.startsWith(IGNORED)) return { is: 'ignored' };
  if (reason?.startsWith(QUIET)) return { is: 'ignored', aside: 'quiet' };
  if (reason?.startsWith(ALWAYS)) return { is: 'ignored', aside: 'always' };
  // From before Zip 186 (no sender's name on it) and off Home already: answered.
  if (p.result === 'no_match' && !p.held && !p.payer && !p.player_id && reason !== ELSEWHERE) return { is: 'ignored', aside: 'quiet' };
  if (p.result === 'marked_paid') return { is: 'paid', mine: true };
  if (reason === ELSEWHERE) return { is: 'paid', mine: false };
  if (p.result === 'would_mark' || p.result === 'rejected') return { is: 'open' };
  if (reason === 'already_paid' && (p.held || !p.player_id)) return { is: 'second' };
  // Counted already: the money Alex marked by hand before the email came, or (before Zip 186) with the card's Mark paid.
  // Anything else with a player on it is an Apply that stopped before its mark was written down: open (landedBefore looks before it is applied again).
  return p.player_id && !p.held && (reason === 'already_paid' || !p.payer) ? { is: 'paid', mine: false } : { is: 'open' };
}

/** The payment as admin Home's card has it, so both places use one set of rules. */
const asHeld = (p: Pay, reason = p.reason): HeldRow => ({
  id: p.id,
  group_id: p.group_id,
  amount_cents: Number(p.amount_cents ?? 0),
  payer: p.payer,
  note: p.held_note ?? p.note,
  subject: null,
  received_at: p.received_at,
  player_id: p.held_player ?? p.player_id,
  session_id: p.held_session ?? p.session_id,
  tournament_id: p.held_tournament ?? p.tournament_id,
  reason,
  ignored: Number(p.ignored),
});

/** Everything a payment could be for, and who each sender was taught to be. */
async function pictureOf(ctx: Ctx, group: GroupRow): Promise<Picture & { taught: (payer: string | null) => string | null }> {
  // One read: who each sender is, and the marks payments made themselves (as admin Home's one read has them).
  type Known = { payer: string | null; player_id: string; session_id: string | null; tournament_id: string | null };
  const known =
    (
      await ctx.db
        .prepare(
          `SELECT payer, player_id, NULL AS session_id, NULL AS tournament_id FROM venmo_senders WHERE group_id = ?1 AND player_id IS NOT NULL
           UNION ALL SELECT NULL, player_id, session_id, tournament_id FROM venmo_seen WHERE group_id = ?1 AND result = 'marked_paid' AND player_id IS NOT NULL AND received_at > ?2`,
        )
        .bind(group.id, new Date(ctx.nowMs - 30 * 86_400_000).toISOString())
        .all<Known>()
    ).results ?? [];
  const taught = new Map(known.filter((r) => r.payer !== null).map((r) => [r.payer, r.player_id]));
  const flags = await tournamentsFlags(ctx, group.id);
  const money = await moneyPicture(ctx.db, group, ctx.nowMs);
  return {
    taught: (payer) => taught.get(senderKey(payer ?? '')) ?? null,
    group,
    organizerId: await organizerIdOf(ctx.db, group),
    players: await getPlayers(ctx.db, group.id),
    sessions: money.sessions,
    rosters: money.rosters,
    ledger: money.ledger,
    tour: flags.on ? await adminTournamentFor(ctx, group).catch(() => null) : null,
    tourForAll: flags.forAll,
    byMail: mailMarks(known.filter((r) => r.payer === null)),
  };
}

// ---------- what one payment marked ----------

/** One mark a payment made, from its line in History. */
interface Mark {
  kind: 'seat' | 'extra' | 'ticket';
  /** The game, or the tournament. */
  on: string;
  cents: number;
  /** When it was made: the seat's own payment has this very time while nothing changed it. */
  at: string;
  /** Only some of the people on the seat. */
  share?: { host: boolean; guests: string[] } | null;
}
const SEAT_ON = 'marked_paid';
const MADE: Record<string, Mark['kind']> = { [SEAT_ON]: 'seat', extension_marked_paid: 'extra', extension_confirmed: 'extra', tournament_ticket_marked_paid: 'ticket', tournament_ticket_confirmed: 'ticket' };
const TAKEN: Record<string, Mark['kind']> = { marked_unpaid: 'seat', extension_unmarked: 'extra', tournament_ticket_unmarked: 'ticket' };

/**
 * The marks this payment made and that were not taken off since, by it or by hand (Unmark in the game). A mark from before Zip 186 has no `venmoId`: it was made by the email itself in
 * the very moment the row was written (the same time on both).
 */
async function marksOf(ctx: Ctx, p: Pay): Promise<Mark[]> {
  return (await marksAnd(ctx, p)).marks;
}
/** Does anything this payment marked still stand? (server/venmoHand.ts) */
export const stillMarks = async (ctx: Ctx, group: GroupRow, id: string): Promise<boolean> => (await marksOf(ctx, await payOf(ctx, group, id))).length > 0;
/** `off`: some of what it marked is off again. `byHand`: by an Unmark in the game. */
async function marksAnd(ctx: Ctx, p: Pay): Promise<{ marks: Mark[]; off: boolean; byHand: boolean }> {
  const { results } = await ctx.db
    .prepare(
      `SELECT action, session_id, details_json, created_at, (SELECT display_name FROM players WHERE id = ?4) AS name FROM admin_audit_log
       WHERE group_id = ?1 AND created_at >= ?2 AND action IN (${[...Object.keys(MADE), ...Object.keys(TAKEN)].map((a) => `'${a}'`).join(', ')})
         AND (instr(details_json, ?3) > 0 OR created_at = ?2 OR action = 'marked_unpaid') ORDER BY created_at, rowid`,
    )
    .bind(p.group_id, p.received_at, p.id, p.player_id)
    .all<{ action: string; session_id: string | null; details_json: string; created_at: string; name: string | null }>();
  const marks = new Map<string, Mark>();
  let off = false;
  let byHand = false;
  for (const r of results ?? []) {
    const d = JSON.parse(r.details_json || '{}') as Record<string, unknown>;
    const old = d.venmoId === undefined && d.venmo === true && r.created_at === p.received_at && (d.playerId ? d.playerId === p.player_id : d.player === r.name);
    if (r.action === 'marked_unpaid' && !d.venmoId) {
      // Unmark by hand: the whole seat, or exactly the share this payment was for.
      const key = `seat:${r.session_id}`;
      const mine = marks.get(key);
      if (mine && (d.playerId ? d.playerId === p.player_id : d.player === r.name) && (!d.share || (mine.share && Number(d.amountCents) === mine.cents))) off = byHand = marks.delete(key);
      continue;
    }
    if (d.venmoId !== p.id && !old) continue;
    const kind = MADE[r.action] ?? TAKEN[r.action];
    // Extra time marked together with its seat goes with the seat.
    if (d.withGame) continue;
    const on = kind === 'ticket' ? (p.tournament_id ?? String(d.venmoOn ?? '')) : (r.session_id ?? '');
    if (TAKEN[r.action]) off = marks.delete(`${kind}:${on}`) || off;
    else {
      // Applied again since: what was taken off before that is over.
      byHand = false;
      marks.set(`${kind}:${on}`, { kind, on, cents: Number(d.cashCents ?? d.amountCents) || Number(p.amount_cents), at: r.created_at, share: (d.venmoFor as Mark['share']) ?? (d.share ? null : undefined) });
    }
  }
  return { marks: [...marks.values()], off, byHand };
}

const inTheGame = () => new HttpError(409, 'changed', 'This changed since. Look at the game.');

type Now = Awaited<ReturnType<typeof moneyPicture>>;
/** One game and who is in it, out of the money just read (Cloudflare allows 50 database calls a visit); an older one is asked for. */
async function gameNow(ctx: Ctx, group: GroupRow, id: string, now?: Now): Promise<{ session: SessionRow | null; roster: RosterRow[] }> {
  const got = now?.sessions.find((s) => s.id === id);
  if (now && got) return { session: got, roster: now.rosters.get(id) ?? [] };
  const session = await getSession(ctx.db, group.id, id);
  return { session, roster: session ? await loadRoster(ctx.db, id) : [] };
}

/** What the player owes again once these marks are off, checked against how everything is now. Throws, in plain words, when one of them changed since. */
async function owedAgain(ctx: Ctx, group: GroupRow, playerId: string, marks: Mark[], now?: Now): Promise<{ mark: Mark; cents: number; day: string; seen?: string }[]> {
  const pic = now ?? (marks.some((m) => m.kind !== 'ticket') ? await moneyPicture(ctx.db, group, ctx.nowMs) : undefined);
  const out: { mark: Mark; cents: number; day: string; seen?: string }[] = [];
  for (const mark of marks) {
    if (mark.kind === 'ticket') {
      const t = await ctx.db.prepare('SELECT name FROM tournaments WHERE id = ?').bind(mark.on).first<{ name: string }>();
      out.push({ mark, cents: mark.cents, day: t?.name ?? '' });
      continue;
    }
    const { session, roster } = await gameNow(ctx, group, mark.on, pic);
    if (!session) throw inTheGame();
    const day = formatShortDate(session.starts_at, group.timezone).replace(/^\w+, /, '');
    const row = roster.find((r) => r.player_id === playerId);
    if (mark.kind === 'extra') {
      if (!row || row.ext_paid_at !== mark.at || Number(row.ext_claim_cents ?? 0) > 0 || Number((row as { ext_last_cents?: number }).ext_last_cents ?? 0) !== mark.cents) throw inTheGame();
      out.push({ mark, cents: mark.cents, day });
      continue;
    }
    const m = seatMoney(session, roster, group, pic!.ledger, playerId);
    // The seat's payment is still the very one this payment made: any mark, Unmark, I paid or guest since gave it another time.
    if (!m || m.row.payment_updated_at !== mark.at || m.row.refunded_at || mark.share === null) throw inTheGame();
    if (!mark.share && !m.paid) throw inTheGame();
    if (mark.share?.guests.some((n) => !m.guestNames.includes(n))) throw inTheGame();
    // Extra court time paid together with the seat goes with it.
    const ext = mark.share ? null : await ctx.db.prepare('SELECT SUM(ext_last_cents) AS c FROM session_players WHERE ext_via = ?').bind(m.row.id).first<{ c: number | null }>();
    out.push({ mark, cents: mark.share ? mark.cents : m.owedCents + Number(ext?.c ?? 0), day, seen: m.seen });
  }
  return out;
}

async function takeOne(ctx: Ctx, group: GroupRow, p: Pay, x: { mark: Mark; seen?: string }): Promise<void> {
  const { mark } = x;
  const by = { venmoId: p.id };
  const playerId = p.player_id!;
  if (mark.kind === 'ticket') return ticketUnmark(ctx, group, mark.on, playerId, mark.cents, mark.at, { ...by, venmoOn: mark.on });
  const session = await getSession(ctx.db, group.id, mark.on);
  if (!session) throw inTheGame();
  const out =
    mark.kind === 'extra'
      ? await adminExtensionPayment(ctx, group, session, { playerId, paid: false }, by)
      : mark.share
        ? await setSharesFor(ctx, group, session, { playerId, host: mark.share.host, guests: mark.share.guests, paid: false }, by)
        : await setPaymentFor(ctx, group, session, { playerId, paid: false, seen: x.seen }, by);
  if ((out as { changed?: boolean }).changed === false) throw inTheGame();
}

/** Every mark this payment made and what each gives back, or a refusal in plain words. */
async function canComeOff(ctx: Ctx, group: GroupRow, p: Pay, now?: Now) {
  const { marks, off, byHand } = p.player_id ? await marksAnd(ctx, p) : { marks: [], off: false, byHand: false };
  // Off already, by a tap that stopped before its last write: only that is left to do.
  if (marks.length ? byHand : !off) throw inTheGame();
  return owedAgain(ctx, group, p.player_id!, marks, now);
}

/**
 * Take off every mark this payment made, all of them or none: they are all checked first, and should the second one be refused after the first went,
 * the first is put back. Then what it taught about its sender is forgotten, and a second payment for that spot is an ordinary one again.
 */
async function takeOff(ctx: Ctx, group: GroupRow, p: Pay, now?: Now, ready?: Awaited<ReturnType<typeof canComeOff>>): Promise<void> {
  const list = ready ?? (await canComeOff(ctx, group, p, now));
  for (const [i, x] of list.entries()) {
    try {
      await takeOne(ctx, group, p, x);
    } catch (err) {
      for (const { mark, cents } of list.slice(0, i)) {
        const session = mark.kind === 'ticket' ? null : await getSession(ctx.db, group.id, mark.on);
        const by = { venmoId: p.id, ...(mark.share ? { venmoFor: mark.share } : {}) };
        const body = { playerId: p.player_id!, paid: true, cents };
        if (session && mark.kind === 'extra') await adminExtensionPayment(ctx, group, session, body, by);
        else if (session && mark.share) await setSharesFor(ctx, group, session, { playerId: p.player_id!, ...mark.share, paid: true }, by);
        else if (session) await setPaymentFor(ctx, group, session, body, by);
      }
      throw err;
    }
  }
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM venmo_senders WHERE group_id = ? AND taught_by = ?').bind(group.id, p.id),
    ...(p.session_id || p.tournament_id
      ? [
          ctx.db
            .prepare(
              `UPDATE venmo_seen SET reason = 'changed' WHERE group_id = ?1 AND reason = 'already_paid' AND id IN
                 (SELECT id FROM venmo_held WHERE group_id = ?1 AND player_id = ?2 AND session_id IS ?3 AND tournament_id IS ?4)`,
            )
            .bind(group.id, p.player_id, p.session_id, p.tournament_id),
        ]
      : []),
  ]);
}

// ---------- the Settings card ----------

const gameWords = (days: string[]) => (days.length > 1 ? `${days.length} games` : `${days[0]} game`);

/** GET /api/admin/venmo: the last payments read, newest first. One small read; the rest only while one of them is not marked. */
export async function venmoList(ctx: Ctx): Promise<{ rows: VenmoRow[] }> {
  const group = await requireAdmin(ctx);
  // The view-only PIN never sees who paid Alex.
  if (viewOnlyCookie(ctx)) return { rows: [] };
  const { results } = await ctx.db
    .prepare(
      // An email that failed a check is only a payment when it said an amount and was to him. A second copy never has a row.
      `${PAY(`SELECT *, rowid AS n FROM venmo_seen WHERE group_id = ?1 AND amount_cents IS NOT NULL AND (result <> 'rejected' OR reason LIKE '%unverified') ORDER BY received_at DESC, rowid DESC LIMIT ${ROWS}`)} ORDER BY v.received_at DESC, v.n DESC`,
    )
    .bind(group.id)
    .all<Pay>();
  let pays = results ?? [];
  // One Apply to two games stopped between them: put right before it is shown.
  if (pays.some((p) => halfway(p, ctx.nowMs))) {
    for (const p of pays) if (halfway(p, ctx.nowMs)) await mend(ctx, p.id).catch(() => {});
    pays = await Promise.all(pays.map((p) => payOf(ctx, group, p.id)));
  }
  const tz = group.timezone;
  // The turn of a tap going on right now is not a reason.
  const reasonOf = (p: Pay) => (p.reason?.startsWith(TURN) ? 'changed' : p.reason);
  let pic: Awaited<ReturnType<typeof pictureOf>> | null = null;
  const rows: VenmoRow[] = [];
  for (const p of pays) {
    const reason = reasonOf(p);
    let state = stateOf(p, reason);
    let starts = p.starts_at;
    let tour = p.tournament;
    let days: string[] | null = null;
    let pick: VenmoPick | undefined;
    if (state.is === 'open' && p.result !== 'rejected') {
      pic ??= await pictureOf(ctx, group);
      const h = asHeld(p, reason);
      const at = doneElsewhere(h, pic);
      if (at) {
        ctx.waitUntil(settleHeld(ctx, group.id, [{ id: p.id, at }]).catch(() => {}));
        state = { is: 'paid', mine: false };
        starts = pic.sessions.find((s) => s.id === at.sessionId)?.starts_at ?? null;
        tour = at.tournamentId ? (pic.tour?.name ?? null) : null;
      } else pick = pickOf(pic, h, pic.taught(p.payer), Number(p.ignored));
    }
    if (state.is === 'paid' && !starts && !tour && p.player_id) {
      // Several things in one payment: History says which.
      const marks = await marksOf(ctx, p);
      const games = marks.filter((m) => m.kind === 'seat').map((m) => m.on);
      const found = games.length ? ((await ctx.db.prepare(`SELECT starts_at FROM sessions WHERE id IN (${games.map(() => '?').join(', ')}) ORDER BY starts_at`).bind(...games).all<{ starts_at: string }>()).results ?? []) : [];
      days = found.map((s) => formatShortDate(s.starts_at, tz));
    }
    const status =
      state.is === 'ignored'
        ? 'Ignored'
        : state.is === 'paid'
          ? (tour ?? (starts ? `${formatShortDate(starts, tz)} game` : days?.length ? gameWords(days) : 'Extra court time'))
          : `Not marked · ${p.result === 'would_mark' ? reasonWords('switched_off') : reasonWords(reason)}`;
    rows.push({
      id: p.id,
      name: p.payer ?? 'Venmo',
      cents: Number(p.amount_cents),
      at: p.received_at,
      state: state.is === 'second' ? 'open' : state.is,
      status,
      ...(state.is === 'paid' && state.mine ? { mine: true as const } : {}),
      ...(state.is === 'second' || (state.is === 'open' && p.result === 'rejected') ? { only: true as const } : {}),
      ...(state.is === 'ignored' && state.aside ? { aside: state.aside } : {}),
      ...(days && days.length > 1 ? { days } : {}),
      ...(pick ? { pick } : {}),
    });
  }
  return { rows };
}

async function payOf(ctx: Ctx, group: GroupRow, id: string): Promise<Pay> {
  const p = await ctx.db.prepare(PAY('SELECT * FROM venmo_seen WHERE id = ?1 AND group_id = ?2')).bind(id, group.id).first<Pay>();
  if (!p) throw new HttpError(404, 'not_found', 'That payment is gone. Look again.');
  return p;
}

/**
 * GET /api/admin/venmo/:id, when a paid row is opened (or one the site put aside: only what it could be applied to): the other games it could be for (Change game), and what Not pickleball would do, in words ("Cam
 * will owe $14 for Dec 29 again."), or why neither can be done any more. Reading only.
 */
export async function venmoPaid(ctx: Ctx): Promise<{ pick: VenmoPick; undo: string | null; stuck?: string }> {
  const group = await requireAdmin(ctx);
  if (viewOnlyCookie(ctx)) throw new HttpError(403, 'view_only', 'View only.');
  const p = await payOf(ctx, group, v.id(ctx.params.id, 'payment'));
  const state = stateOf(p);
  const aside = state.is === 'ignored' && !!state.aside;
  if (aside) {
    const pic = await pictureOf(ctx, group);
    return { pick: pickOf(pic, asHeld(p), pic.taught(p.payer)), undo: null };
  }
  if (state.is !== 'paid' || !state.mine || !p.player_id) throw answered();
  const pic = await pictureOf(ctx, group);
  const { marks, off, byHand } = await marksAnd(ctx, p);
  const at = { playerId: p.player_id, sessionId: p.session_id, tournamentId: p.tournament_id, all: marks.map((m) => m.on) };
  let pick = pickOf(pic, asHeld(p), pic.taught(p.payer), 0, at);
  const name = pic.players.find((x) => x.id === p.player_id)?.display_name ?? '';
  try {
    if (marks.length && byHand) throw inTheGame();
    if (!marks.length) {
      if (!off) throw inTheGame();
      return { pick, undo: `Nothing is marked with this ${venmoAmount(Number(p.amount_cents))} any more.` };
    }
    const list = await owedAgain(ctx, group, p.player_id, marks);
    // Two games: what this payment is on counts as owed again, so one of them can stay in the new pair.
    pick = pickOf(pic, asHeld(p), pic.taught(p.payer), 0, { ...at, games: list.filter((x) => x.mark.kind === 'seat').map((x) => ({ id: x.mark.on, cents: x.cents })) });
    const days = [...new Set(list.map((x) => x.day))];
    const cents = list.reduce((n, x) => n + x.cents, 0);
    return { pick, undo: `${name} will owe ${venmoAmount(cents)} for ${days.join(' and ')} again.` };
  } catch (err) {
    if (err instanceof HttpError) return { pick, undo: null, stuck: err.message };
    throw err;
  }
}

// ---------- the taps ----------

const ACTIONS = ['apply', 'ignore', 'always_ignore', 'undo_ignore', 'not_pickleball', 'paid', 'pick'] as const;

/**
 * POST /api/admin/venmo-card/:id
 *   { action: 'apply', playerId, sessionId | tournamentId, alsoId?, change?, other? }   `alsoId`: a second game, both of them or neither.   `change`: it is paid now, take that off first. `other`: reached through
 *                                                                              "Someone else", so it says nothing about who the sender is.
 *                                                                              Answers `half` when it paid for several things: they are off, and the
 *                                                                              page sends the same Apply again without `change`.
 *   { action: 'ignore' | 'always_ignore' | 'undo_ignore' | 'not_pickleball' }
 * ('paid' and 'pick' are the buttons of a page from before Zip 186: nothing changes, and it is asked to look again.)
 */
export async function venmoTap(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  const id = v.id(ctx.params.id, 'card');
  const action = v.oneOf(body.action, 'action', ACTIONS);
  if (action === 'pick') return { ok: true, changed: false };
  if (action === 'paid') throw again();
  if (action === 'ignore' || action === 'always_ignore') return ignore(ctx, group, id, action === 'always_ignore');
  if (action === 'undo_ignore') return undoIgnore(ctx, group, id);
  const first = await payOf(ctx, group, id);
  return withTurn(ctx, first, async (reason, token) => {
    // Its turn: the payment as it is now.
    const p = { ...(await payOf(ctx, group, id)), reason };
    // An Apply to two games that stopped between them: put right first, and the page asks again.
    const plan = planOf(token);
    if (plan) {
      const isPaid = await mendNow(ctx, group, p, plan);
      if (action !== 'apply' || (isPaid && !(body.playerId === p.player_id && plan.games.every((g) => g.id === body.sessionId || g.id === body.alsoId)))) throw answered();
      return { ok: true, changed: true, ...(isPaid ? {} : { half: true }) };
    }
    const state = stateOf(p);
    if (action === 'not_pickleball') {
      if (state.is !== 'paid' || !state.mine) throw answered();
      await takeOff(ctx, group, p);
      await ctx.db.prepare("UPDATE venmo_seen SET result = 'no_match', reason = ?, player_id = NULL, session_id = NULL, tournament_id = NULL WHERE id = ?").bind(`${IGNORED}undone`, id).run();
      return { ok: true, changed: true };
    }
    return apply(ctx, group, p, state, token, {
      playerId: v.id(body.playerId, 'playerId'),
      sessionId: body.sessionId === undefined ? undefined : v.id(body.sessionId, 'sessionId'),
      alsoId: body.alsoId === undefined ? undefined : v.id(body.alsoId, 'alsoId'),
      tournamentId: body.tournamentId === undefined ? undefined : v.id(body.tournamentId, 'tournamentId'),
      change: body.change === true,
      other: body.other === true,
    });
  }).catch(async (err) => {
    // Refused. Should another payment have paid its spot while this one was being tapped, it is a second payment now: say so, never let it go quietly.
    const { held_player: playerId, held_session: sessionId, held_tournament: tournamentId } = first;
    if (playerId && (sessionId || tournamentId)) await flagSeconds(ctx, group.id, sessionId ? { playerId, sessionId } : { playerId, tournamentId: tournamentId! }).catch(() => {});
    throw err;
  });
}

/**
 * Did this payment mark something already that never got written down (the site stopped right after the mark)? Its own line in History says so, or
 * the spot it was for was paid at the very moment this payment came, or since an Apply that never finished. Then nothing more is marked with it.
 */
async function landedBefore(ctx: Ctx, p: Pay): Promise<{ landed: boolean; first: Mark[] }> {
  const playerId = p.player_id ?? p.held_player;
  // 'undone': all its marks were taken off. 'rest': the first part of a payment for two things is marked, and only the rest of it is asked here.
  const marks = /(^|:)undone$/.test(p.reason ?? '') ? [] : await marksOf(ctx, { ...p, player_id: playerId });
  const first = p.reason === 'rest' ? marks : [];
  return { landed: marks.length > first.length || (await spotLanded(ctx, p, playerId)), first };
}
async function spotLanded(ctx: Ctx, p: Pay, playerId: string | null): Promise<boolean> {
  const sessionId = p.session_id ?? p.held_session;
  const tournamentId = p.tournament_id ?? p.held_tournament;
  if (!playerId || (!sessionId && !tournamentId) || p.result === 'would_mark') return false;
  const row = await (sessionId
    ? ctx.db
        .prepare(
          `SELECT payment_updated_at AS t FROM session_players s WHERE session_id = ?1 AND player_id = ?2 AND ((payment_status = 'paid' AND self_paid_at IS NULL)
             OR EXISTS (SELECT 1 FROM credit_ledger c WHERE c.session_id = ?1 AND c.player_id = ?2 AND c.reason = 'cash' AND c.ended_at IS NULL))`,
        )
        .bind(sessionId, playerId)
    : ctx.db.prepare('SELECT paid_at AS t FROM tournament_tickets WHERE tournament_id = ? AND player_id = ? AND paid_cents > 0').bind(tournamentId, playerId)
  ).first<{ t: string | null }>();
  return !!row?.t && (row.t === p.received_at || (!!p.player_id && row.t > p.received_at));
}

/**
 * What an Apply to two games is about to mark, written on the payment's own row behind its turn ("tap:…|{…}") before the first mark. One game has its
 * spot there (landedBefore); two have none, and the site may stop at any moment. Whoever sees such a row next puts it right: both games or neither.
 */
interface Plan {
  /** The time on both marks. */
  at: string;
  games: { id: string; cents: number; venmoFor?: { host: boolean; guests: string[] } }[];
}
const planOf = (reason: string | null): Plan | null => {
  const part = planPart(reason);
  return part ? (JSON.parse(part.slice(1)) as Plan) : null;
};
/** One that stopped, and nobody is on it any more. */
const halfway = (p: Pay, nowMs: number): boolean => !!planPart(p.reason) && p.reason! < turnFloor(nowMs);

/** Both games are marked: it is paid (true). Only one: off again, and the payment waits for an answer (false). */
async function mendNow(ctx: Ctx, group: GroupRow, p: Pay, plan: Plan): Promise<boolean> {
  let marks = p.player_id ? await marksOf(ctx, p) : [];
  const missing = plan.games.filter((g) => !marks.some((m) => m.kind === 'seat' && m.on === g.id));
  if (missing.length && p.player_id) {
    // Marked at that very moment, but its line in History was never written: write it, so the mark is this payment's own.
    const { results } = await ctx.db
      .prepare(`SELECT p.session_id AS id, x.display_name AS name FROM session_players p JOIN players x ON x.id = p.player_id WHERE p.player_id = ? AND p.payment_updated_at = ? AND p.session_id IN (${missing.map(() => '?').join(', ')})`)
      .bind(p.player_id, plan.at, ...missing.map((g) => g.id))
      .all<{ id: string; name: string }>();
    for (const r of results ?? []) {
      const g = missing.find((x) => x.id === r.id)!;
      await audit(ctx.db, group.id, g.id, 'marked_paid', { player: r.name, playerId: p.player_id, amountCents: g.cents, venmoId: p.id, ...(g.venmoFor ? { venmoFor: g.venmoFor, share: true } : {}) }, plan.at);
    }
    if (results?.length) marks = await marksOf(ctx, p);
  }
  if (plan.games.every((g) => marks.some((m) => m.on === g.id))) {
    await ctx.db.batch([
      ctx.db.prepare(`UPDATE venmo_seen SET result = 'marked_paid', reason = '${APPLIED}' WHERE id = ?`).bind(p.id),
      ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(p.id),
    ]);
    return true;
  }
  if (marks.length) await takeOff(ctx, group, p);
  await ctx.db.prepare('UPDATE venmo_seen SET reason = ?, player_id = NULL WHERE id = ?').bind(marks.length ? 'undone' : 'changed', p.id).run();
  return false;
}
/** The same for whoever sees one (Settings, admin Home): its turn first, so a tap that is still going on is never touched. */
export async function mend(ctx: Ctx, id: string): Promise<void> {
  const group = await requireAdmin(ctx);
  await withTurn(ctx, { id, group_id: group.id }, async (_, token) => {
    const plan = planOf(token);
    if (plan) await mendNow(ctx, group, await payOf(ctx, group, id), plan);
  });
}

interface Target {
  playerId: string;
  sessionId?: string;
  alsoId?: string;
  tournamentId?: string;
  change: boolean;
  other: boolean;
}

async function apply(ctx: Ctx, group: GroupRow, p: Pay, state: State, token: string, to: Target) {
  const { playerId, sessionId, alsoId, tournamentId } = to;
  if (!sessionId === !tournamentId || (alsoId && (!sessionId || alsoId === sessionId))) throw new HttpError(400, 'bad_request', 'Pick a game.');
  if (p.result === 'rejected' || p.amount_cents === null || state.is === 'second' || (state.is === 'ignored' && !state.aside)) throw answered();
  if (to.change ? state.is !== 'paid' || !state.mine : state.is === 'paid') throw answered();
  if (playerId === (await organizerIdOf(ctx.db, group))) throw new HttpError(409, 'organizer', 'You pay the venue: there is nothing to mark.');
  const cents = Number(p.amount_cents);
  const players = await playersOf(ctx, group, p.payer ?? '');
  const player = players.find((x) => x.id === playerId);
  if (!player) throw again();
  const before = to.change ? { landed: false, first: [] } : await landedBefore(ctx, p);
  if (before.landed) throw inTheGame();
  // The rest of a payment for two things stays with the player its first part was for.
  if (before.first.length && playerId !== p.held_player) throw wrongPlayer();
  if (before.first.length && alsoId) throw again();

  // Exactly what Mark paid would take there now, or nothing at all. Read and settled before anything is taken off elsewhere.
  const wrong = () => new HttpError(409, 'amount_changed', `${player.display_name} does not owe exactly ${venmoAmount(cents)} there now. Look again.`);
  const by: Record<string, unknown> = { venmoId: p.id, playerId };
  const marks: (() => Promise<boolean>)[] = [];
  let now: Now | undefined;
  let ready: Awaited<ReturnType<typeof canComeOff>> | undefined;
  let plan: Plan | null = null;
  if (sessionId && alsoId) {
    now = await moneyPicture(ctx.db, group, ctx.nowMs);
    // What this payment is on now is owed again once it comes off.
    if (to.change) ready = await canComeOff(ctx, group, p, now);
    const backOn = (id: string) => ready?.find((x) => x.mark.kind === 'seat' && x.mark.on === id)?.cents ?? 0;
    if (ready?.length === 2 && backOn(sessionId) && backOn(alsoId)) throw again();
    const shares = await extraOf(ctx, playerId);
    let total = 0;
    plan = { at: ctx.nowIso, games: [] };
    for (const id of [sessionId, alsoId]) {
      const { session, roster } = await gameNow(ctx, group, id, now);
      if (!session) throw again();
      const m = seatMoney(session, roster, group, now.ledger, playerId);
      const full = seatInFull(session, m, shares);
      const back = playerId === p.player_id ? backOn(id) : 0;
      if (!full && !back) throw wrong();
      total += (full?.cents ?? 0) + back;
      if (!full) continue;
      const names = shareNames(m!, full.which);
      plan.games.push({ id, cents: full.cents, ...names });
      marks.push(() => markSeats(ctx, group, session, m!, full.which, full.cents - full.extCents, { ...by, ...names }, full.extCents));
    }
    // Both in full, to the cent, or nothing.
    if (total !== cents) throw wrong();
  } else if (sessionId) {
    now = await moneyPicture(ctx.db, group, ctx.nowMs);
    const { session, roster } = await gameNow(ctx, group, sessionId, now);
    if (!session) throw again();
    const m = seatMoney(session, roster, group, now.ledger, playerId);
    const takes = seatTakes(session, m, await extraOf(ctx, playerId), cents);
    if (m && takes) marks.push(() => markSeats(ctx, group, session, m, takes.which, cents - takes.extCents, { ...by, ...shareNames(m, takes.which) }, takes.extCents));
    else {
      // Zip 195: the up-front price of the one game of theirs that finalized cheaper: what they owe is paid, the rest is their credit.
      const overs = to.change || to.other || before.first.length ? [] : oversOf({ ...now, group }, playerId, cents);
      if (overs.length !== 1 || overs[0].session.id !== sessionId) throw wrong();
      const { money, over } = overs[0];
      marks.push(async () => (await applyPayment(ctx, group, session, playerId, true, null, undefined, money.owedCents, money.seen, by, false, over)).changed);
    }
  } else {
    const t = await ctx.db.prepare(`SELECT ${TOURNAMENT_COLS} FROM tournaments WHERE id = ? AND group_id = ?`).bind(tournamentId!, group.id).first<TournamentRow>();
    const answer = t ? await ticketAnswerNow(ctx, group, t, playerId) : null;
    if (!t || !answer || answer.cents !== cents) throw wrong();
    by.venmoOn = t.id;
    marks.push(async () => ((await ticketActionFor(ctx, group, t.id, { playerId, action: answer.action, cents }, false, by)) as { changed?: boolean }).changed !== false);
  }

  if (to.change) {
    await takeOff(ctx, group, p, now, ready);
    // Should the new mark be refused now, this is simply a payment that is not marked, on Home and in Settings.
    const two = !!alsoId || (!p.session_id && !p.tournament_id);
    await ctx.db.batch([
      two
        ? ctx.db.prepare("UPDATE venmo_seen SET result = 'no_match', reason = 'undone', player_id = NULL, session_id = NULL, tournament_id = NULL WHERE id = ?").bind(p.id)
        : ctx.db.prepare("UPDATE venmo_seen SET result = 'no_match' WHERE id = ?").bind(p.id),
      holdAgain(ctx, p.id),
    ]);
    // Several marks taken off, and one more put on, is more than the 50 database calls Cloudflare allows one visit: the page asks for the rest at once.
    if (two) return { ok: true, changed: true, half: true };
  }
  // Where it goes is written down first: should the site stop right after the mark, the next tap sees it (landedBefore).
  const spot = ctx.db.prepare('UPDATE venmo_seen SET player_id = ?, session_id = ?, tournament_id = ? WHERE id = ?');
  // Two games have no one spot: what is about to be marked is (Plan).
  const on = alsoId ? null : (sessionId ?? null);
  const said = plan && `|${JSON.stringify(plan)}`;
  if (said) await ctx.db.prepare('UPDATE venmo_seen SET player_id = ?, reason = ? WHERE id = ?').bind(playerId, `${token}${said}`, p.id).run();
  else await spot.bind(playerId, on, tournamentId ?? null, p.id).run();
  let done: boolean | Error = true;
  for (const mark of marks) {
    done = await mark().catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
    if (done !== true) break;
  }
  if (done !== true && plan) {
    // One of the two was refused at that very moment: the other comes off again. Should even that fail, it is put right when it is next seen.
    const isPaid = await mendNow(ctx, group, { ...p, player_id: playerId }, plan).catch(async (err) => {
      await ctx.db.prepare('UPDATE venmo_seen SET reason = ? WHERE id = ?').bind(stoppedTurn(said!), p.id).run();
      throw err;
    });
    if (isPaid) return { ok: true, changed: true };
    throw done || again();
  }
  if (done !== true) {
    await spot.bind(null, null, null, p.id).run();
    if (to.change) await ctx.db.prepare(`UPDATE venmo_seen SET reason = 'undone' WHERE id = ? AND reason LIKE '${TURN}%'`).bind(p.id).run();
    throw done || again();
  }
  // The sender is this player (Alex, Dec 23): only when their first name says so, he did not come here through "Someone else", and the name is not
  // another player's.
  const known = p.payer ? payerIs(players, p.payer, [])?.player : null;
  const teach = !!p.payer && p.reason !== 'unknown_email' && !to.other && firstNameFits(player.display_name, p.payer) && (!known || known.id === playerId);
  await ctx.db.batch([
    ctx.db
      .prepare(`UPDATE venmo_seen SET result = 'marked_paid', reason = '${APPLIED}', player_id = ?, session_id = ?, tournament_id = ?, amount_cents = ? WHERE id = ?`)
      // With its first part marked before, it is one payment for two things again, all of its money.
      .bind(playerId, ...(before.first.length ? [null, null] : [on, tournamentId ?? null]), cents + before.first.reduce((n, m) => n + m.cents, 0), p.id),
    ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(p.id),
    ...(teach
      ? [
          ctx.db
            .prepare(
              `INSERT INTO venmo_senders (group_id, payer, player_id, always_ignore, taught_by, created_at) VALUES (?1, ?2, ?3, 0, ?4, ?5)
               ON CONFLICT (group_id, payer) DO UPDATE SET player_id = excluded.player_id, always_ignore = 0, taught_by = excluded.taught_by, created_at = excluded.created_at WHERE venmo_senders.player_id IS NULL`,
            )
            .bind(group.id, senderKey(p.payer!), playerId, p.id, ctx.nowIso),
        ]
      : []),
  ]);
  // Zip 182: another payment still waiting for the same spot is one too many now.
  for (const id of [sessionId, alsoId]) if (id) await flagSeconds(ctx, group.id, { playerId, sessionId: id }).catch(() => {});
  if (tournamentId) await flagSeconds(ctx, group.id, { playerId, tournamentId }).catch(() => {});
  return { ok: true, changed: true };
}

/** Back on Home as a card (not when it is older than a card may get). Its site note comes with it. */
const holdAgain = (ctx: Ctx, id: string) =>
  ctx.db
    .prepare(
      `INSERT OR IGNORE INTO venmo_held (id, group_id, amount_cents, payer, note, received_at)
       SELECT id, group_id, amount_cents, payer, note, received_at FROM venmo_seen WHERE id = ?1 AND result = 'no_match' AND received_at > ?2`,
    )
    .bind(id, new Date(ctx.nowMs - CARD_DAYS * 86_400_000).toISOString());

async function ignore(ctx: Ctx, group: GroupRow, id: string, always: boolean) {
  let p = await payOf(ctx, group, id);
  if (halfway(p, ctx.nowMs)) {
    await mend(ctx, id);
    p = await payOf(ctx, group, id);
  }
  const state = stateOf(p);
  if (state.is === 'ignored') return { ok: true, changed: false };
  if (state.is === 'paid') throw answered();
  if (always) {
    const players = await playersOf(ctx, group, p.payer ?? '');
    if (!p.payer || payerIs(players, p.payer, [])) throw again();
  }
  // One statement: only a payment that is still open (not marked by an Apply that is running or just landed).
  const [done] = await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE venmo_seen SET reason = '${IGNORED}' || CASE WHEN reason LIKE '${TURN}%' THEN 'changed' ELSE COALESCE(reason, '') END,
           note = COALESCE((SELECT h.note FROM venmo_held h WHERE h.id = venmo_seen.id), note), payer = COALESCE(payer, (SELECT h.payer FROM venmo_held h WHERE h.id = venmo_seen.id))
         WHERE id = ?1 AND result <> 'marked_paid' AND COALESCE(reason, '') NOT IN ('${ELSEWHERE}') AND COALESCE(reason, '') NOT LIKE '${IGNORED}%'
           AND NOT (COALESCE(reason, '') >= ?2 AND COALESCE(reason, '') < 'tap;')`,
      )
      .bind(id, turnFloor(ctx.nowMs)),
    ctx.db.prepare(`DELETE FROM venmo_held WHERE id = ?1 AND EXISTS (SELECT 1 FROM venmo_seen WHERE id = ?1 AND reason LIKE '${IGNORED}%')`).bind(id),
    ...(always
      ? [
          ctx.db
            .prepare(
              `INSERT INTO venmo_senders (group_id, payer, player_id, always_ignore, taught_by, created_at) SELECT ?1, ?2, NULL, 1, ?3, ?4 WHERE EXISTS (SELECT 1 FROM venmo_seen WHERE id = ?3 AND reason LIKE '${IGNORED}%')
               ON CONFLICT (group_id, payer) DO UPDATE SET always_ignore = 1 WHERE venmo_senders.player_id IS NULL`,
            )
            .bind(group.id, senderKey(p.payer!), id, ctx.nowIso),
        ]
      : []),
  ]);
  if ((done.meta?.changes ?? 0) !== 1) throw again();
  // Never a Home card again (Alex, Dec 23): the ones of this sender that wait there now go too.
  if (always) {
    const theirs = `SELECT h.id FROM venmo_held h JOIN venmo_seen e ON e.id = h.id WHERE h.group_id = ?1 AND LOWER(h.payer) = LOWER(?2) AND COALESCE(e.reason, '') NOT LIKE '${TURN}%'`;
    await ctx.db.batch([
      ctx.db.prepare(`UPDATE venmo_seen SET reason = '${ALWAYS}' || COALESCE(reason, ''), payer = COALESCE(payer, ?2) WHERE id IN (${theirs}) AND result = 'no_match'`).bind(group.id, p.payer),
      ctx.db.prepare(`DELETE FROM venmo_held WHERE id IN (${theirs}) AND id IN (SELECT id FROM venmo_seen WHERE group_id = ?1 AND reason LIKE '${ALWAYS}%')`).bind(group.id, p.payer),
    ]);
  }
  return { ok: true, changed: true };
}

async function undoIgnore(ctx: Ctx, group: GroupRow, id: string) {
  const p = await payOf(ctx, group, id);
  const state = stateOf(p);
  if (state.is !== 'ignored' || state.aside === 'quiet') return { ok: true, changed: false };
  const from = state.aside ? ALWAYS : IGNORED;
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE venmo_seen SET reason = NULLIF(SUBSTR(reason, ${from.length + 1}), '') WHERE id = ? AND reason LIKE '${from}%'`).bind(id),
    // One from a sender he always ignored never was a card: it is open in Settings now, and the sender's next one is judged as anybody's.
    ...(state.aside ? [] : [holdAgain(ctx, id)]),
    ...(p.payer ? [ctx.db.prepare('DELETE FROM venmo_senders WHERE group_id = ? AND payer = ? AND player_id IS NULL').bind(group.id, senderKey(p.payer))] : []),
  ]);
  return { ok: true, changed: true };
}
