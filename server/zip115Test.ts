// Zip 115 (🎾115.partner), PREVIEW ONLY: the "115: partner" stages of the Tournament test page (server/tournamentTest.ts calls these; the same
// preview-only route, nothing on live). Each puts The Cold Open, Pick your partner, back to one picture's moment with the preview's names:
//   zip115_signup    sign up open, pairs forming (PLAYER 1 to 8): Rowan + Zoe a pair ("Kitchen Crew"); Wren picked Parker (Parker not signed up:
//                    view as Parker for the ask card, as Wren for "Waiting on Parker"); Sage picked Quinn (view as Quinn: the ask card, then
//                    Sign up in 3 steps); Vic, Christopher and Reese on the open list (view as Vic: Find a partner).
//   zip115_tickets   tickets open, a week out (PLAYER 9 to 11, ADMIN 1 to 4): Wren + Parker (Parker said yes: view as Wren, Name your team),
//                    Zoe + Rowan "Kitchen Crew" and Vic + Reese "Dill With It" approved and paid; Alex + Sage agreed, not approved; Quinn picked
//                    Christopher (view as Christopher: the ask), Christopher looking. Organizer: Pairs "4 pairs · 2 waiting · 1 looking".
//   zip115_gameday   game day, 4 approved pairs all paid, teams not locked (ADMIN 5): Teams "Lock before 7:30" (tap Lock teams), courts 15 and 16.
//   zip115_before    4 teams locked, two days from now, 3 hours: Your rounds (Round 1 to 4: Round 4 the rematch), Semifinal, Final.
//   zip115_round2    tonight, Round 1 in, Round 2 on.
//   zip115_rematch   Rounds 1 to 3 in, Round 4 (the repeat round, "Rematch") on.
//   zip115_semis     the round robin and the repeats in (Zip 118: two), the semifinals on.
//   zip115_final     the semifinals in: the Final and 3rd place on (view as Vic, Final; as Quinn, 3rd place).
//   zip115_break     5 teams (all 10 names), 2.5 hours, Rounds 1 to 4 in, Round 5 on: Net Ninjas sits (view as Wren: the break card).
//   zip115_pools8    8 teams (16 players: the 10 names and Indy, Kai, Gale, Harper, Jules and Lee from the usual set, active only in this stage),
//                    two pools, Round 2 on (Your rounds with Break rows on a pools night).
//   zip115_done      every game in: the organizer's End card (ADMIN 7 after Confirm).
import type { Ctx } from './context';
import type { D1PreparedStatement } from './db';
import { newId } from './crypto';
import { requireAdmin } from './auth';
import { todayKey, type TournamentRow } from './tournament';
import { gamesFor, writeTeamsAndGames } from './tournamentDay';
import { dayKey, dayParts, STORED_PLAN } from '../shared/tournament';
import { localParts } from '../shared/time';
import { startMsOf } from '../shared/tournamentTickets';
import { poolsOf, poolSizes } from '../shared/tournamentSchedule';

export const ZIP115_STAGES = [
  'zip115_signup',
  'zip115_tickets',
  'zip115_gameday',
  'zip115_before',
  'zip115_round2',
  'zip115_rematch',
  'zip115_semis',
  'zip115_final',
  'zip115_break',
  'zip115_pools8',
  'zip115_done',
] as const;
export type Zip115Stage = (typeof ZIP115_STAGES)[number];
export const isZip115Stage = (s: unknown): s is Zip115Stage => typeof s === 'string' && (ZIP115_STAGES as readonly string[]).includes(s);
/** The usual set's extra names, active only in the 8 teams stage (the reset puts them away again). */
export const ZIP115_EXTRA = ['Indy', 'Kai', 'Gale', 'Harper', 'Jules', 'Lee'] as const;

type Group = Awaited<ReturnType<typeof requireAdmin>>;
type Team = { name: string | null; a: string; b: string; la: number; lb: number; ok?: boolean; paid?: [boolean, boolean] };

const plusDays = (key: string, n: number): string => {
  const p = dayParts(key);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
  return dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

async function ids(ctx: Ctx, group: Group): Promise<Map<string, string>> {
  const { results } = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1').bind(group.id).all<{ id: string; display_name: string }>();
  return new Map(results.map((p) => [p.display_name, p.id]));
}

/** The tournament row (Pick your partner). */
function tourRow(ctx: Ctx, group: Group, o: { id: string; status: string; dates: string[]; final: string | null; start: number; minutes: number; payBy: string | null; teamsAt: string | null; courts: string | null }) {
  const at = new Date(ctx.nowMs - 3 * 86_400_000).toISOString();
  return ctx.db
    .prepare(
      `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, final_date,
         status, visibility, created_at, updated_at, date_picked_at, shown_at, format, second_credit_cents, pay_by, format_source, teams_at, court_numbers, pick_partner)
       VALUES (?, ?, 'The Cold Open', ${STORED_PLAN.size}, 2, ?, ?, 1800, 1400, ?, ?, ?, 'all', ?, ?, ?, ?, 'doubles', 0, ?, NULL, ?, ?, 1)`,
    )
    .bind(o.id, group.id, o.minutes, o.start, JSON.stringify(o.dates), o.final, o.status, at, ctx.nowIso, o.final ? at : null, at, o.payBy, o.teamsAt, o.courts);
}

/**
 * The sign-ups (and tickets once open): each pair picked each other (the first name first, so the second "said yes"); a single row is open,
 * or asked someone (`asks`). `paid`: a $18 spot paid by Venmo, as the other stages write it.
 */
function people(ctx: Ctx, tid: string, idOf: Map<string, string>, dates: string[], teams: readonly Team[], solo: readonly { name: string; level: number; asks?: string; paid?: boolean }[], tickets: boolean) {
  const out: D1PreparedStatement[] = [];
  const base = ctx.nowMs - 2 * 86_400_000;
  let n = 0;
  const at = (k: number) => new Date(base + k * 60_000).toISOString();
  const row = (name: string, level: number, partner: string | null, partnerAt: string | null, teamName: string | null, ok: boolean, paid: boolean) => {
    const pid = idOf.get(name);
    if (!pid) return;
    n++;
    out.push(
      ctx.db
        .prepare(
          `INSERT INTO tournament_signups (id, tournament_id, player_id, status, picked_level, approved_level, dates, joined_at, created_at, updated_at, partner_id, partner_at, team_name, pair_ok)
           VALUES (?, ?, ?, 'in', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId(), tid, pid, level, JSON.stringify(dates), at(n * 7), at(n * 7), at(n * 7), partner ? (idOf.get(partner) ?? null) : null, partnerAt, teamName, ok ? at(300) : null),
      ctx.db.prepare("INSERT INTO tournament_level_history (id, tournament_id, player_id, level, set_by, created_at) VALUES (?, ?, ?, ?, 'player', ?)").bind(newId(), tid, pid, level, at(n * 7)),
    );
    if (tickets && paid)
      out.push(
        ctx.db
          .prepare(
            `INSERT INTO tournament_tickets (id, tournament_id, player_id, place, place_at, price_cents, credit_cents, paid_cents, paid_at, created_at, updated_at)
             VALUES (?, ?, ?, 'spot', ?, 1800, 0, 1800, ?, ?, ?)`,
          )
          .bind(newId(), tid, pid, at(200 + n * 11), at(200 + n * 11), at(200 + n * 11), at(200 + n * 11)),
      );
  };
  teams.forEach((x, i) => {
    row(x.a, x.la, x.b, at(20 + i * 30), x.name, !!x.ok, x.paid ? x.paid[0] : true);
    row(x.b, x.lb, x.a, at(21 + i * 30), x.name, !!x.ok, x.paid ? x.paid[1] : true);
  });
  for (const s of solo) row(s.name, s.level, s.asks ?? null, s.asks ? at(150) : null, null, false, !!s.paid);
  return out;
}

/** Sign up open, pairs forming (PLAYER 1 to 8). */
async function signupStage(ctx: Ctx, group: Group) {
  const idOf = await ids(ctx, group);
  const today = todayKey(ctx.nowMs, group.timezone);
  const dates = [plusDays(today, 9), plusDays(today, 11), plusDays(today, 16)];
  const id = newId();
  await ctx.db.batch([
    tourRow(ctx, group, { id, status: 'signup', dates, final: null, start: 19 * 60 + 30, minutes: 150, payBy: null, teamsAt: null, courts: null }),
    ...people(ctx, id, idOf, dates, [{ name: 'Kitchen Crew', a: 'Rowan', b: 'Zoe', la: 340, lb: 320 }], [
      { name: 'Wren', level: 350, asks: 'Parker' },
      { name: 'Sage', level: 300, asks: 'Quinn' },
      { name: 'Vic', level: 350 },
      { name: 'Christopher Vanderberg', level: 320 },
      { name: 'Reese', level: 300 },
    ], false),
  ]);
  return { ok: true, id };
}

/** Tickets open a week out (PLAYER 9 to 11, ADMIN 1 to 4). */
async function ticketsStage(ctx: Ctx, group: Group) {
  const idOf = await ids(ctx, group);
  const today = todayKey(ctx.nowMs, group.timezone);
  const final = plusDays(today, 7);
  const id = newId();
  const payBy = new Date(startMsOf(plusDays(final, -1), 19 * 60, group.timezone)).toISOString();
  await ctx.db.batch([
    tourRow(ctx, group, { id, status: 'tickets', dates: [final], final, start: 19 * 60 + 30, minutes: 150, payBy, teamsAt: null, courts: null }),
    ...people(
      ctx,
      id,
      idOf,
      [final],
      [
        { name: null, a: 'Wren', b: 'Parker', la: 350, lb: 300, ok: true },
        { name: 'Kitchen Crew', a: 'Zoe', b: 'Rowan', la: 340, lb: 320, ok: true },
        { name: 'Dill With It', a: 'Vic', b: 'Reese', la: 350, lb: 300, ok: true },
        { name: null, a: 'Alex', b: 'Sage', la: 350, lb: 300, paid: [false, false] },
      ],
      [
        { name: 'Quinn', level: 320, asks: 'Christopher Vanderberg' },
        { name: 'Christopher Vanderberg', level: 320 },
      ],
      true,
    ),
  ]);
  return { ok: true, id, date: final };
}

/** The night's teams, strongest total first, the pools balanced by total (Pool A first), as Lock teams writes them. */
function seated(teams: readonly Team[]): (Team & { total: number; pool: 'A' | 'B' | null })[] {
  const sorted = teams.map((x, i) => ({ ...x, total: x.la + x.lb, i })).sort((p, q) => q.total - p.total || p.i - q.i);
  if (!poolSizes(sorted.length)) return sorted.map((x) => ({ ...x, pool: null }));
  const pools = poolsOf(sorted.map((x) => x.total));
  const tagged = sorted.map((x, i) => ({ ...x, pool: pools[i] }));
  return [...tagged.filter((x) => x.pool === 'A'), ...tagged.filter((x) => x.pool === 'B')];
}

const FOUR: Team[] = [
  { name: 'Net Ninjas', a: 'Vic', b: 'Wren', la: 350, lb: 340, ok: true },
  { name: 'Third Shot Gang', a: 'Parker', b: 'Sage', la: 340, lb: 300, ok: true },
  { name: 'Kitchen Crew', a: 'Rowan', b: 'Zoe', la: 320, lb: 300, ok: true },
  { name: 'Dill With It', a: 'Quinn', b: 'Christopher Vanderberg', la: 300, lb: 275, ok: true },
];
const FIVE: Team[] = [...FOUR, { name: 'Dink Dynasty', a: 'Reese', b: 'Alex', la: 300, lb: 250, ok: true }];
const EIGHT: Team[] = [
  ...FIVE,
  { name: 'Lob Stars', a: 'Indy', b: 'Kai', la: 320, lb: 275, ok: true },
  { name: 'Spin Doctors', a: 'Gale', b: 'Harper', la: 300, lb: 300, ok: true },
  { name: 'Volley Llamas', a: 'Jules', b: 'Lee', la: 275, lb: 250, ok: true },
];

/**
 * A Pick your partner night: the approved pairs locked as teams (the same rows Lock teams writes: the schedule with its repeat rounds), and every
 * game before round `on` in ('end': every game). The better seat always wins (seat 1 best), so the standings are the seats' order. Each round
 * took 20 minutes; the last one in ended 7 minutes ago (past any 5 minute break).
 */
async function nightStage(ctx: Ctx, group: Group, list: readonly Team[], o: { minutes: number; on: number | 'end' | null; locked?: boolean }) {
  const tz = group.timezone;
  const idOf = await ids(ctx, group);
  const today = todayKey(ctx.nowMs, tz);
  const later = o.on === null && o.locked !== false;
  const date = later ? plusDays(today, 2) : today;
  const nowLocal = localParts(ctx.nowMs, tz);
  const nowMin = nowLocal.hour * 60 + nowLocal.minute;
  const order = seated(list);
  const id = newId();
  const payBy = new Date(ctx.nowMs - 3 * 3_600_000).toISOString();
  // How far into the night: the rounds before `on` took 20 minutes each after the 10 minute warm-up.
  const doneRounds = o.on === 'end' ? 12 : o.on === null ? 0 : o.on - 1;
  const start = later ? 19 * 60 + 30 : o.locked === false ? Math.min(23 * 60, Math.ceil((nowMin + 90) / 5) * 5) : Math.max(0, Math.floor((nowMin - 7 - 10 - doneRounds * 20) / 5) * 5);
  const teamsAt = o.locked === false ? null : new Date(ctx.nowMs - 4 * 3_600_000).toISOString();
  await ctx.db.batch([
    tourRow(ctx, group, { id, status: 'tickets', dates: [date], final: date, start, minutes: o.minutes, payBy, teamsAt, courts: '[15,16]' }),
    ...people(ctx, id, idOf, [date], order, [], true),
  ]);
  if (o.locked === false) return { ok: true, id, date };
  const row = (await ctx.db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first<TournamentRow>())!;
  const teams = order.map((x) => ({ id: newId(), name: x.name ?? 'Team', a: idOf.get(x.a) ?? null, b: idOf.get(x.b) ?? null, pool: x.pool, changed: false, out: null }));
  const plan = gamesFor(row, teams.length, order.map((x) => x.total));
  await ctx.db.batch(writeTeamsAndGames(ctx.db, row, teams, plan.games, plan.playTo, ctx.nowIso, '1 = 1', []));
  if (!doneRounds) return { ok: true, id, date };
  // Results, in play order, the better seat winning (W / L slots follow the games written before them).
  const sizes = poolSizes(teams.length);
  const poolOf = (seat: number) => (sizes ? (seat <= sizes[0] ? 'A' : 'B') : 'P');
  const placeIn = (group: string, n: number) => {
    const seats = Array.from({ length: teams.length }, (_, i) => i + 1).filter((s) => group === 'P' || poolOf(s) === group);
    return seats[n - 1] ?? null;
  };
  const decided = new Map<number, { w: number; l: number }>();
  const seatOf = (slot: string): number | null => {
    const k = slot[0];
    const n = Number(slot.slice(1));
    if (k === 'T') return n;
    if (k === 'W' || k === 'L') return decided.get(n)?.[k === 'W' ? 'w' : 'l'] ?? null;
    return placeIn(k === 'P' ? 'P' : k, n);
  };
  const lastRound = Math.max(...plan.games.map((g) => g.round));
  const upTo = o.on === 'end' ? lastRound : doneRounds;
  const startMs = startMsOf(date, start, tz);
  const steps: D1PreparedStatement[] = [];
  for (const g of [...plan.games].sort((p, q) => p.num - q.num)) {
    if (g.round > upTo) continue;
    // A best of 3 Final's games 2 and 3: the same two teams; game 3 only when it is needed (the better seat wins 2-0: never).
    if (g.stage === 'final' && plan.games.filter((x) => x.stage === 'final').indexOf(g) === 2) continue;
    const a = seatOf(g.a);
    const b = seatOf(g.b);
    if (a === null || b === null) continue;
    const aWins = a < b;
    decided.set(g.num, { w: aWins ? a : b, l: aWins ? b : a });
    const lose = 4 + ((g.num * 3) % 6);
    const when = new Date(startMs + (10 + g.round * 20 - 1 + g.court) * 60_000).toISOString();
    const winner = order[(aWins ? a : b) - 1];
    steps.push(
      ctx.db
        .prepare("UPDATE tournament_games SET winner = ?, score_a = ?, score_b = ?, claim_by = ?, result_at = ?, result_by = 'players', seat_a = ?, seat_b = ?, claim_at = ?, updated_at = ? WHERE tournament_id = ? AND num = ?")
        .bind(aWins ? 'a' : 'b', aWins ? 11 : lose, aWins ? lose : 11, idOf.get(winner.a) ?? null, when, a, b, `on:${new Date(Date.parse(when) - 19 * 60_000).toISOString()}`, when, id, g.num),
    );
  }
  if (steps.length) await ctx.db.batch(steps);
  return { ok: true, id, date };
}

/** Make the usual set's extra names active for the 8 teams stage (the real Add player when one is missing). */
async function extraNames(ctx: Ctx, group: Group) {
  const admin = await import('./admin');
  for (const [i, name] of ZIP115_EXTRA.entries()) {
    const had = await ctx.db.prepare('SELECT id FROM players WHERE group_id = ? AND display_name = ?').bind(group.id, name).first<{ id: string }>();
    if (had) await ctx.db.prepare('UPDATE players SET is_active = 1 WHERE id = ?').bind(had.id).run();
    else await admin.createPlayer(ctx, { name, phone: `(313) 555-02${String(20 + i)}`, isRegular: false, isActive: true, canReceiveSubstituteInvites: false });
  }
}

/** POST /api/admin/tournament-test { stage: zip115_* } (after the usual reset). */
export async function zip115Stage(ctx: Ctx, group: Group, stage: Zip115Stage) {
  const done = await (async () => {
    switch (stage) {
      case 'zip115_signup':
        return signupStage(ctx, group);
      case 'zip115_tickets':
        return ticketsStage(ctx, group);
      case 'zip115_gameday':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: null, locked: false });
      case 'zip115_before':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: null });
      case 'zip115_round2':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: 2 });
      case 'zip115_rematch':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: 4 });
      // Zip 118 (16 minute rounds): 3 hours fits two repeat rounds (4 and 5), so the semifinals are Round 6 and the Final Round 7.
      case 'zip115_semis':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: 6 });
      case 'zip115_final':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: 7 });
      case 'zip115_break':
        return nightStage(ctx, group, FIVE, { minutes: 150, on: 5 });
      case 'zip115_pools8':
        await extraNames(ctx, group);
        return nightStage(ctx, group, EIGHT, { minutes: 180, on: 2 });
      case 'zip115_done':
        return nightStage(ctx, group, FOUR, { minutes: 180, on: 'end' });
    }
  })();
  return { ...done, stage };
}
