// Zip 115 (🎾115.partner): Pick your partner on the server. The rules are shared/partner.ts (pairs, asks, the open list, the ranking); this file
// reads and writes them: the player's view (names only), the player's taps (ask, agree, the open list, the team name), the organizer's taps
// (approve a pair, pair with someone else, a team name) and the Pairs sheet's ratings (loaded only when the sheet opens: nothing new on Home or
// the 5 second check). Stored in migration 0031's columns: tournaments.pick_partner and tournament_signups.partner_id / partner_at / team_name /
// pair_ok. The night itself is Locked doubles (server/tournamentDay.ts).
import type { Ctx } from './context';
import type { D1Database, D1PreparedStatement } from './db';
import { HttpError } from './http';
import * as v from './validate';
import { audit } from './repo';
import type { PlayerPartnerView } from '../shared/tournament';
import { asksTo, firstName, pairList, pairState, type PartnerRow, type PairState, type RatedPlayer, TURNED_DOWN, turnedDownOf } from '../shared/partner';
import { TEAM_NAME_MAX } from '../shared/tournamentSchedule';
import { lockedInIds } from './tournamentDay';
import type { TicketWithName } from './tournamentMoney';
import { loadTickets } from './tournamentMoney';
import { changedOrLookAgain, logPlayer, openById, organizerOn, playerTarget, type SignupRow, statusOf, type TournamentActor, type TournamentRow } from './tournament';

/** This tournament is Pick your partner. */
export const isPartner = (t: Pick<TournamentRow, 'pick_partner'> | null | undefined): boolean => !!t && Number(t.pick_partner) === 1;

/** The sign-up rows as the shared rules read them (the counting level: the organizer's, else the pick). */
export function partnerRowsOf(signups: readonly SignupRow[]): PartnerRow[] {
  return signups
    .filter((s) => s.is_active === 1)
    .map((s) => ({
      playerId: s.player_id,
      name: s.display_name,
      status: s.status,
      level: s.approved_level ?? s.picked_level,
      partnerId: s.partner_id ?? null,
      partnerAt: s.partner_at && !s.partner_at.startsWith(TURNED_DOWN) ? s.partner_at : null,
      teamName: s.team_name ?? null,
      pairOk: s.pair_ok ?? null,
    }));
}

const bad = (code: string, message: string): never => {
  throw new HttpError(409, code, message);
};

/**
 * The player's view (pictures PLAYER 2 to 11): their own state, who asked them, Who's in as pairs then open players, and who is taken. Names
 * only. `players`: the group's active players by id (an ask from or to someone not on the list yet still has a name).
 */
export function playerPartnerView(t: TournamentRow, signups: readonly SignupRow[], tickets: readonly TicketWithName[], playerId: string, names: ReadonlyMap<string, string>): PlayerPartnerView {
  const rows = partnerRowsOf(signups);
  const s = pairState(rows);
  // Someone not on the list (asked, not signed up yet): '' here; the phone fills the name from the group's players it already has.
  const nameOf = (id: string) => names.get(id) ?? rows.find((r) => r.playerId === id)?.name ?? '';
  const gold = new Set(lockedInIds(tickets as TicketWithName[]));
  const final = t.final_date;
  // Once a date is picked, Who's in is the players who can make it (the card's balls are the same people).
  const going = new Set(
    signups
      .filter((r) => r.status === 'in' && r.is_active === 1 && (!final || storedDaysOf(r.dates).includes(final)))
      .map((r) => r.player_id),
  );
  const person = (id: string) => ({ id, name: nameOf(id), ...(gold.has(id) ? { gold: true as const } : {}), ...(id === playerId ? { me: true as const } : {}) });
  const mineRow = signups.find((r) => r.player_id === playerId && r.status === 'in');
  const partner = s.partnerOf.get(playerId) ?? null;
  const ask = s.asks.find((x) => x.from === playerId) ?? null;
  const state: PlayerPartnerView['state'] = !mineRow ? 'none' : partner ? 'pair' : ask ? 'asked' : 'open';
  const pair = partner ? s.pairs.find((p) => p.a === playerId || p.b === playerId)! : null;
  // My ask was turned down (or my partner left): the marker on my own row, while I am still open with no new ask.
  const down = mineRow && state === 'open' ? turnedDownOf(mineRow.partner_at) : null;
  const pairs = s.pairs
    .filter((p) => going.has(p.a) || going.has(p.b))
    .map((p) => ({ a: person(p.a), b: person(p.b), name: p.teamName, ...(p.a === playerId || p.b === playerId ? { mine: true as const } : {}) }));
  const paired = new Set(s.pairs.flatMap((p) => [p.a, p.b]));
  return {
    state,
    ...(partner ? { partner: { id: partner, name: nameOf(partner) } } : ask ? { partner: { id: ask.to, name: nameOf(ask.to) } } : {}),
    ...(pair ? { teamName: pair.teamName, ...(!t.teams_at ? { canName: true as const } : {}), ...(pair.approved ? { approved: true as const } : {}), pairBy: pairByOf(signups, playerId, partner!) } : {}),
    askedBy: state === 'pair' ? [] : asksTo(s, playerId).map((x) => ({ id: x.from, name: nameOf(x.from) })),
    ...(down
      ? { turnedDown: { key: `down:${t.id}:${playerId}:${down}:${mineRow!.updated_at}`, name: nameOf(down), ...(signups.some((r) => r.player_id === down && r.status === 'in') ? {} : { left: true as const }) } }
      : {}),
    pairs,
    // Still open on the list; `asking`: they picked someone who has not answered (Find a partner offers only the ones not asking).
    open: rows
      .filter((r) => r.status === 'in' && !paired.has(r.playerId) && going.has(r.playerId))
      .map((r) => ({ ...person(r.playerId), ...(s.asks.some((x) => x.from === r.playerId) ? { asking: true as const } : {}) })),
    taken: [...paired],
    ...(t.teams_at ? { locked: true as const } : {}),
  };
}

/** Who made the pair: 'them' (they said yes after my pick), 'me' (I said yes), 'organizer' (Pair with someone else: both picks at one moment). */
function pairByOf(signups: readonly SignupRow[], me: string, partner: string): 'them' | 'me' | 'organizer' {
  const mine = signups.find((r) => r.player_id === me)?.partner_at ?? '';
  const theirs = signups.find((r) => r.player_id === partner)?.partner_at ?? '';
  return mine === theirs ? 'organizer' : theirs > mine ? 'them' : 'me';
}

function storedDaysOf(json: string | null | undefined): string[] {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string') : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes. Every write is one all-or-nothing batch guarded on the rows as they are when it lands.
// ---------------------------------------------------------------------------------------------------------------------

const SIGNUP = 'tournament_signups';

/**
 * The statements for "me picks x" (Sign up step 2, Find a partner's Send ask, Agree on an ask card): my pick, then
 *   - anyone else who asked me is turned down (I picked someone else),
 *   - if x had already picked me we are a pair now: anyone else who asked x is turned down too, and the organizer's OK on x's ask carries over.
 * `guard` keeps the write to a tournament still as read (SQL with its own values). Used by the sign up's batch too.
 */
export function pickStatements(db: D1Database, tournamentId: string, me: string, x: string, nowIso: string, agree = false): D1PreparedStatement[] {
  // Agree: only while x still picks me (a switch just before the tap leaves nothing written: "look again").
  const still = agree ? ` AND EXISTS (SELECT 1 FROM ${SIGNUP} w WHERE w.tournament_id = ?1 AND w.player_id = ?3 AND w.partner_id = ?2 AND w.status = 'in')` : '';
  return [
    db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = ?3, partner_at = ?4, team_name = NULL,
           pair_ok = (SELECT o.pair_ok FROM ${SIGNUP} o WHERE o.tournament_id = ?1 AND o.player_id = ?3 AND o.partner_id = ?2 AND o.status = 'in'),
           updated_at = ?4
         WHERE tournament_id = ?1 AND player_id = ?2 AND status = 'in' AND (SELECT teams_at FROM tournaments WHERE id = ?1) IS NULL
           AND NOT EXISTS (SELECT 1 FROM ${SIGNUP} p WHERE p.tournament_id = ?1 AND p.player_id = ${SIGNUP}.partner_id AND p.partner_id = ?2 AND p.status = 'in' AND p.player_id <> ?3)
           AND NOT EXISTS (SELECT 1 FROM ${SIGNUP} q JOIN ${SIGNUP} r ON r.tournament_id = q.tournament_id AND r.player_id = q.partner_id AND r.partner_id = q.player_id
                           WHERE q.tournament_id = ?1 AND q.player_id = ?3 AND q.status = 'in' AND r.status = 'in' AND q.partner_id <> ?2)${still}`,
      )
      .bind(tournamentId, me, x, nowIso),
    // Asks to me from anyone but x: turned down (only once my pick landed).
    db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = '${TURNED_DOWN}' || ?2, pair_ok = NULL, team_name = NULL, updated_at = ?4
         WHERE tournament_id = ?1 AND partner_id = ?2 AND player_id <> ?3
           AND EXISTS (SELECT 1 FROM ${SIGNUP} m WHERE m.tournament_id = ?1 AND m.player_id = ?2 AND m.partner_id = ?3 AND m.partner_at = ?4)`,
      )
      .bind(tournamentId, me, x, nowIso),
    // A pair now: asks to x from anyone but me are turned down.
    db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = '${TURNED_DOWN}' || ?3, pair_ok = NULL, team_name = NULL, updated_at = ?4
         WHERE tournament_id = ?1 AND partner_id = ?3 AND player_id <> ?2
           AND EXISTS (SELECT 1 FROM ${SIGNUP} m WHERE m.tournament_id = ?1 AND m.player_id = ?2 AND m.partner_id = ?3 AND m.partner_at = ?4)
           AND EXISTS (SELECT 1 FROM ${SIGNUP} o WHERE o.tournament_id = ?1 AND o.player_id = ?3 AND o.partner_id = ?2 AND o.status = 'in')`,
      )
      .bind(tournamentId, me, x, nowIso),
  ];
}

/**
 * The statements when a player leaves the list (Drop out, Take off): their pick and name go; their partner (a pair) and everyone who asked them
 * are open again with the turned-down marker ("Parker dropped out"). The pair's OK goes with it.
 */
export function leaveStatements(db: D1Database, tournamentId: string, me: string, nowIso: string): D1PreparedStatement[] {
  // Only once the leave itself landed (their row is off the list), so a refused Drop out changes nothing here.
  const gone = `EXISTS (SELECT 1 FROM ${SIGNUP} g WHERE g.tournament_id = ?1 AND g.player_id = ?2 AND g.status <> 'in')`;
  return [
    db
      .prepare(`UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = '${TURNED_DOWN}' || ?2, pair_ok = NULL, team_name = NULL, updated_at = ?3 WHERE tournament_id = ?1 AND partner_id = ?2 AND player_id <> ?2 AND ${gone}`)
      .bind(tournamentId, me, nowIso),
    db.prepare(`UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = NULL, pair_ok = NULL, team_name = NULL WHERE tournament_id = ?1 AND player_id = ?2 AND status <> 'in'`).bind(tournamentId, me),
  ];
}

/** Sign up's partner pick (step 2): the same checks as an ask, read now. Throws with the words to show. */
export async function checkSignupPick(db: D1Database, t: TournamentRow, groupId: string, me: string, x: string): Promise<void> {
  openForPairs(t);
  const { state, names } = await partnerRead(db, t, groupId);
  checkPick(state, names, me, x);
}

/** Read the rows a partner write decides on (the tournament's sign-ups, names and the group's active players). */
async function partnerRead(db: D1Database, t: TournamentRow, groupId: string): Promise<{ rows: SignupRow[]; state: PairState; names: Map<string, string> }> {
  const [signups, players] = await db.batch([
    db.prepare(`SELECT s.*, p.display_name, p.is_active, NULL AS first_level FROM ${SIGNUP} s JOIN players p ON p.id = s.player_id WHERE s.tournament_id = ? ORDER BY s.joined_at, s.rowid`).bind(t.id),
    db.prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1').bind(groupId),
  ]);
  const rows = (signups.results ?? []) as unknown as SignupRow[];
  const names = new Map(((players.results ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  return { rows, state: pairState(partnerRowsOf(rows)), names };
}

/** Pick your partner is open for players' changes: before the teams are locked (published), not canceled or over. */
function openForPairs(t: TournamentRow): void {
  if (!isPartner(t)) bad('not_partner', 'This tournament is not Pick your partner.');
  if (t.teams_at) bad('teams_locked', 'The teams are locked. Ask the organizer.');
}

/** Checks for "me picks x" before writing (the same rules the statements guard). */
function checkPick(state: PairState, names: ReadonlyMap<string, string>, me: string, x: string): void {
  if (x === me) bad('invalid_partner', 'Pick someone else.');
  if (!names.has(x)) bad('invalid_partner', 'That player is not in the group.');
  if (state.partnerOf.has(me)) bad('has_partner', 'You have a partner. Ask the organizer to change it.');
  const other = state.partnerOf.get(x);
  if (other && other !== me) bad('partner_taken', `${firstName(names.get(x) ?? 'They')} has a partner now. Pick someone else.`);
}

/**
 * POST /api/tournament/partner { tournamentId, action, partnerId?, name? }: a player's Pick your partner taps.
 *   ask { partnerId }   Find a partner's "Send ask to Vic", or Change's pick (I am on the list)
 *   agree { partnerId } the ask card's Agree (I am on the list: we are a pair now)
 *   open                "Not sure? Add yourself to the open list" (my pick goes; asks to me still wait)
 *   name { name }       Name your team (either teammate; last save wins; until the teams lock: then the night's team name)
 */
export async function playerPartnerAction(ctx: Ctx, who: TournamentActor, body: Record<string, unknown>) {
  const { t, playerId } = await playerTarget(ctx, who, body);
  openForPairs(t);
  const action = v.oneOf(body.action, 'action', ['ask', 'agree', 'open', 'name'] as const);
  const { rows, state, names } = await partnerRead(ctx.db, t, who.group.id);
  const mine = rows.find((r) => r.player_id === playerId && r.status === 'in');
  if (!mine) throw new HttpError(409, 'not_signed_up', 'Sign up first.');
  if (action === 'ask' || action === 'agree') {
    const x = v.id(body.partnerId, 'partnerId');
    checkPick(state, names, playerId, x);
    if (action === 'agree' && !state.asks.some((a) => a.from === x && a.to === playerId)) bad('ask_gone', 'That ask is gone. Look again.');
    if (mine.partner_id === x && !mine.partner_at?.startsWith(TURNED_DOWN)) return { ok: true, changed: false };
    const res = await ctx.db.batch(pickStatements(ctx.db, t.id, playerId, x, ctx.nowIso, action === 'agree'));
    changedOrLookAgain(res[0]);
    // A pair now? Read as it landed (the other player may have changed their pick since the screen read it).
    const nowPair = await ctx.db.prepare(`SELECT 1 AS y FROM ${SIGNUP} WHERE tournament_id = ? AND player_id = ? AND partner_id = ? AND status = 'in'`).bind(t.id, x, playerId).first();
    await logPlayer(ctx, who.group, playerId, nowPair ? 'tournament_partner_agreed' : 'tournament_partner_asked', { tournament: t.name, partner: names.get(x) ?? 'A player' });
    return { ok: true, result: nowPair ? 'pair' : 'asked' };
  }
  if (action === 'open') {
    if (state.partnerOf.has(playerId)) bad('has_partner', 'You have a partner. Ask the organizer to change it.');
    if (!mine.partner_id) return { ok: true, changed: false };
    const res = await ctx.db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = NULL, pair_ok = NULL, team_name = NULL, updated_at = ?1 WHERE id = ?2 AND status = 'in' AND partner_id IS ?3
           AND (SELECT teams_at FROM tournaments WHERE id = ?4) IS NULL
           AND NOT EXISTS (SELECT 1 FROM ${SIGNUP} o WHERE o.tournament_id = ?4 AND o.player_id = ?3 AND o.partner_id = ?5 AND o.status = 'in')`,
      )
      .bind(ctx.nowIso, mine.id, mine.partner_id, t.id, playerId)
      .run();
    changedOrLookAgain(res);
    await logPlayer(ctx, who.group, playerId, 'tournament_partner_open', { tournament: t.name });
    return { ok: true, result: 'open' };
  }
  // name
  const partner = state.partnerOf.get(playerId);
  if (!partner) bad('no_partner', 'You need a partner first.');
  const name = readPairName(body.name);
  const res = await ctx.db.batch(nameStatements(ctx.db, t.id, playerId, partner!, name, ctx.nowIso));
  changedOrLookAgain(res[0]);
  await logPlayer(ctx, who.group, playerId, 'tournament_team_named', { tournament: t.name, team: name });
  return { ok: true };
}

/** A team name as typed: 1 to 24 letters, no control characters. */
export function readPairName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) bad('invalid_name', 'Type a name.');
  if (Array.from(name).length > TEAM_NAME_MAX) bad('invalid_name', `Keep it to ${TEAM_NAME_MAX} letters.`);
  v.text(name, 'name', { max: TEAM_NAME_MAX * 2 });
  return name;
}

/** The team name on both rows of a pair, only while they are a pair and no other pair has that name (any case). */
function nameStatements(db: D1Database, tournamentId: string, a: string, b: string, name: string, nowIso: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE ${SIGNUP} SET team_name = ?4, updated_at = ?5
         WHERE tournament_id = ?1 AND player_id IN (?2, ?3) AND status = 'in'
           AND EXISTS (SELECT 1 FROM ${SIGNUP} x JOIN ${SIGNUP} y ON y.tournament_id = x.tournament_id AND y.player_id = ?3 AND y.partner_id = ?2 AND y.status = 'in'
                       WHERE x.tournament_id = ?1 AND x.player_id = ?2 AND x.partner_id = ?3 AND x.status = 'in')
           AND NOT EXISTS (SELECT 1 FROM ${SIGNUP} o WHERE o.tournament_id = ?1 AND o.player_id NOT IN (?2, ?3) AND o.status = 'in' AND lower(o.team_name) = lower(?4))
           AND (SELECT teams_at FROM tournaments WHERE id = ?1) IS NULL`,
      )
      .bind(tournamentId, a, b, name, nowIso),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer (pictures ADMIN 2 to 4)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * GET /api/admin/tournament/:id/pairs: the Pairs list with every rating (loaded when the sheet opens). A player on the list: this tournament's
 * level ('set' when the organizer changed it); a player asked but not on the list yet: their level at their last tournament, with its date.
 */
export async function adminPairs(ctx: Ctx) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  if (!isPartner(t)) bad('not_partner', 'This tournament is not Pick your partner.');
  const { rows, state, names } = await partnerRead(ctx.db, t, group.id);
  const tickets = await loadTickets(ctx.db, t.id);
  const paid = new Set(lockedInIds(tickets));
  const listed = new Map(rows.filter((r) => r.status === 'in').map((r) => [r.player_id, r]));
  const askedOff = [...new Set(state.asks.map((x) => x.to).filter((id) => !listed.has(id)))];
  const last = await lastLevels(ctx.db, group.id, askedOff);
  const rated = new Map<string, RatedPlayer>();
  for (const [id, r] of listed)
    rated.set(id, { id, name: r.display_name, level: r.approved_level ?? r.picked_level, from: r.approved_level !== null && r.approved_level !== r.picked_level ? 'set' : 'now', ...(paid.has(id) ? { paid: true } : {}) });
  for (const id of askedOff) {
    const l = last.get(id);
    rated.set(id, { id, name: names.get(id) ?? 'A player', level: l?.level ?? null, from: l ? 'last' : null, lastDate: l?.date ?? null });
  }
  return { rows: pairList(state, rated), locked: !!t.teams_at };
}

/** Each player's level at their last ended tournament and its date (the same rule as the sign up's "Previous rating"). */
async function lastLevels(db: D1Database, groupId: string, ids: readonly string[]): Promise<Map<string, { level: number; date: string | null }>> {
  if (!ids.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT r.player_id, COALESCE(r.approved_level, r.picked_level) AS level, t.final_date AS date FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id
       WHERE t.group_id = ? AND t.status = 'ended' AND r.player_id IN (SELECT value FROM json_each(?)) AND COALESCE(r.approved_level, r.picked_level) IS NOT NULL
       ORDER BY t.final_date DESC, t.ended_at DESC`,
    )
    .bind(groupId, JSON.stringify(ids))
    .all<{ player_id: string; level: number; date: string | null }>();
  const out = new Map<string, { level: number; date: string | null }>();
  for (const r of results) if (!out.has(r.player_id)) out.set(r.player_id, { level: Number(r.level), date: r.date });
  return out;
}

/**
 * POST /api/admin/tournament/:id/pairs { action, a, b?, name? }: the organizer's taps.
 *   approve { a, b }  Approve this pair (a pair, or an ask: then it is a team as soon as the other player says yes)
 *   pair { a, b }     Pair with someone else: a and b (both on the list, b open) become an approved pair; a's old partner (or the player a asked)
 *                     goes back to the open list; asks to either are turned down
 *   name { a, name }  the team name of a's pair (before the teams lock; after, the night's team name is renamed as before)
 */
export async function adminPairsAction(ctx: Ctx, body: Record<string, unknown>) {
  const group = await organizerOn(ctx);
  const t = await openById(ctx, group);
  if (!isPartner(t)) bad('not_partner', 'This tournament is not Pick your partner.');
  if (t.teams_at) bad('teams_locked', 'The teams are locked. Unlock them first.');
  if (statusOf(t) === 'canceled') bad('tournament_changed', 'This just changed. Look again.');
  const action = v.oneOf(body.action, 'action', ['approve', 'pair', 'name'] as const);
  const { rows, state, names } = await partnerRead(ctx.db, t, group.id);
  const a = v.id(body.a, 'a');
  const listed = new Set(rows.filter((r) => r.status === 'in').map((r) => r.player_id));
  if (!listed.has(a)) bad('tournament_changed', 'This just changed. Look again.');
  const nm = (id: string) => names.get(id) ?? 'A player';
  if (action === 'name') {
    const b = state.partnerOf.get(a);
    if (!b) bad('no_partner', 'That player has no partner.');
    const name = readPairName(body.name);
    const res = await ctx.db.batch(nameStatements(ctx.db, t.id, a, b!, name, ctx.nowIso));
    changedOrLookAgain(res[0]);
    await audit(ctx.db, group.id, null, 'tournament_team_named', { tournament: t.name, team: name, players: `${nm(a)} + ${nm(b!)}` }, ctx.nowIso);
    return { ok: true };
  }
  const b = v.id(body.b, 'b');
  if (action === 'approve') {
    const isPair = state.partnerOf.get(a) === b;
    const isAsk = state.asks.some((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
    if (!isPair && !isAsk) bad('tournament_changed', 'This just changed. Look again.');
    const res = await ctx.db
      .prepare(
        `UPDATE ${SIGNUP} SET pair_ok = ?1, updated_at = ?1 WHERE tournament_id = ?2 AND status = 'in' AND ((player_id = ?3 AND partner_id = ?4) OR (player_id = ?4 AND partner_id = ?3))
           AND (SELECT teams_at FROM tournaments WHERE id = ?2) IS NULL`,
      )
      .bind(ctx.nowIso, t.id, a, b)
      .run();
    changedOrLookAgain(res);
    await audit(ctx.db, group.id, null, 'tournament_pair_approved', { tournament: t.name, players: `${nm(a)} + ${nm(b)}` }, ctx.nowIso);
    return { ok: true };
  }
  // pair: a with b.
  if (a === b || !listed.has(b)) bad('tournament_changed', 'This just changed. Look again.');
  if (state.partnerOf.has(b) || state.asks.some((x) => x.from === b)) bad('not_open', `${firstName(nm(b))} is not open now. Look again.`);
  const old = state.partnerOf.get(a) ?? state.asks.find((x) => x.from === a)?.to ?? null;
  const res = await ctx.db.batch([
    // The two new partners, approved at once.
    // Only when both are on the list, b is still open (no pick of their own, nobody paired with them) and the teams are not locked: both rows
    // or neither.
    ctx.db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = CASE player_id WHEN ?2 THEN ?3 ELSE ?2 END, partner_at = ?4, pair_ok = ?4, team_name = NULL, updated_at = ?4
         WHERE tournament_id = ?1 AND player_id IN (?2, ?3) AND status = 'in'
           AND (SELECT COUNT(*) FROM ${SIGNUP} c WHERE c.tournament_id = ?1 AND c.player_id IN (?2, ?3) AND c.status = 'in') = 2
           AND (SELECT partner_id FROM ${SIGNUP} o WHERE o.tournament_id = ?1 AND o.player_id = ?3) IS NULL
           AND (SELECT teams_at FROM tournaments WHERE id = ?1) IS NULL`,
      )
      .bind(t.id, a, b, ctx.nowIso),
    // a's old partner (or the player a asked) and anyone else who picked a or b: open again ("picked someone else").
    ctx.db
      .prepare(
        `UPDATE ${SIGNUP} SET partner_id = NULL, partner_at = '${TURNED_DOWN}' || partner_id, pair_ok = NULL, team_name = NULL, updated_at = ?4
         WHERE tournament_id = ?1 AND player_id NOT IN (?2, ?3) AND partner_id IN (?2, ?3)
           AND EXISTS (SELECT 1 FROM ${SIGNUP} x WHERE x.tournament_id = ?1 AND x.player_id = ?2 AND x.partner_id = ?3 AND x.partner_at = ?4)
           AND EXISTS (SELECT 1 FROM ${SIGNUP} y WHERE y.tournament_id = ?1 AND y.player_id = ?3 AND y.partner_id = ?2 AND y.partner_at = ?4)`,
      )
      .bind(t.id, a, b, ctx.nowIso),
  ]);
  if ((res[0].meta?.changes ?? 0) !== 2) bad('tournament_changed', 'This just changed. Look again.');
  await audit(ctx.db, group.id, null, 'tournament_paired', { tournament: t.name, players: `${nm(a)} + ${nm(b)}`, ...(old ? { was: nm(old) } : {}) }, ctx.nowIso);
  return { ok: true };
}

/** Zip 115: the Pairs list's rows for a tournament (tests and the lock read the same rule). */
export { pairState };
