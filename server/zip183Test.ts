// Zip 183 (🎾183.quick tourney), PREVIEW ONLY: the eight steps of a Pickup tourney night on the Tournament test page (server/tournamentTest.ts
// calls it; the same preview-only route, nothing on live). The fake database only, the fixed fake names. ONE game: 8 in on 2 courts (Alex, Vic,
// Wren and her guest Sam, Zoe, Quinn, Rowan, Parker), Courts 5 and 6. Each step puts that same game back and plays the night up to its moment
// through the real code (startQuick, the scores, End), so everything on it can be tapped on from there.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { localParts } from '../shared/time';
import { QUICK } from '../shared/quickTourney';
import type { AdminDayGame, AdminRoundGame } from '../shared/tournament';
import { HttpError } from './http';
import { addGuest } from './guestActions';
import { adminQuickFrom, endQuick, quickGames, quickTeams, quickRead, setQuickSwitch, startQuick } from './quick';
import { setGuestSpotForAll } from './guestSpot';

export const ZIP183_STAGES = ['zip183_s1', 'zip183_s2', 'zip183_s3', 'zip183_s3b', 'zip183_s4', 'zip183_s5', 'zip183_s6', 'zip183_s6b', 'zip183_s6c', 'zip183_s7', 'zip183_s8'] as const;
export type Zip183Stage = (typeof ZIP183_STAGES)[number];
export const isZip183Stage = (s: unknown): s is Zip183Stage => typeof s === 'string' && (ZIP183_STAGES as readonly string[]).includes(s);

export const ZIP183_GAME = '00000183-0000-4000-8000-000000000001';
const IN = ['Vic', 'Wren', 'Zoe', 'Quinn', 'Rowan', 'Parker'];
/** Ratings, so Draft teams has totals to sort. Zoe and the guest Sam have none: the 3.0 the draft uses. */
const RATED: Record<string, number> = { Alex: 400, Vic: 400, Wren: 350, Rowan: 350, Quinn: 250, Parker: 200 };
const MIN = 60_000;

/** Minutes ago the game (and the night) started, the format, and how many games already have a score. */
const NIGHT: Partial<Record<Zip183Stage, { ago: number; format: 'americano' | 'doubles' | 'partner'; scored: number }>> = {
  zip183_s3: { ago: 0, format: 'partner', scored: 0 },
  zip183_s3b: { ago: 0, format: 'doubles', scored: 0 },
  zip183_s4: { ago: 2, format: 'americano', scored: 0 },
  zip183_s5: { ago: 20, format: 'americano', scored: 2 },
  zip183_s6: { ago: 45, format: 'doubles', scored: 4 },
  zip183_s6b: { ago: 110, format: 'americano', scored: 99 },
  zip183_s6c: { ago: 110, format: 'americano', scored: 99 },
  zip183_s7: { ago: 120, format: 'americano', scored: 99 },
  zip183_s8: { ago: 24 * 60, format: 'americano', scored: 99 },
};
/** The losing side's points, game after game (the winning side changes too, so the standings spread out). */
const LOW = [5, 8, 3, 9, 6, 7, 4, 9, 2, 8, 6, 5, 7, 3];

/** Every Pickup tourney of the fake group, and this game's own rows. */
export async function clearZip183(ctx: Ctx, group: GroupRow) {
  await ctx.db.batch([
    ...['quick_ties', 'quick_games', 'quick_teams', 'quick_people'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE tournament_id IN (SELECT id FROM quick_tourneys WHERE group_id = ?)`).bind(group.id)),
    ctx.db.prepare('DELETE FROM quick_tourneys WHERE group_id = ?').bind(group.id),
    ...['credit_ledger', 'session_players', 'task_log', 'admin_audit_log'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE session_id = ?`).bind(ZIP183_GAME)),
    ctx.db.prepare('DELETE FROM sessions WHERE id = ?').bind(ZIP183_GAME),
  ]);
}

/** `as`: another moment of the night than the step's own (Zip 195's step b). */
export async function zip183Stage(ctx: Ctx, group: GroupRow, stage: Zip183Stage, as?: { ago: number; format: 'americano' | 'doubles' | 'partner'; scored: number }) {
  const tz = group.timezone;
  const admin = await import('./admin');
  const night = as ?? NIGHT[stage];
  // The start: on a 5 minute mark. The next day's step: yesterday 8 to 10 PM.
  const p = localParts(ctx.nowMs, tz);
  const minuteNow = p.hour * 60 + p.minute;
  const five = (ms: number) => Math.floor(ms / (5 * MIN)) * 5 * MIN;
  let startMs = stage === 'zip183_s8' ? five(ctx.nowMs - (minuteNow + 4 * 60) * MIN) : five(ctx.nowMs - (night?.ago ?? 0) * MIN);
  const at = (nowMs: number, params: Record<string, string> = {}): Ctx => ({ ...ctx, nowMs, nowIso: new Date(nowMs).toISOString(), params });
  const on = at(ctx.nowMs, { id: ZIP183_GAME });

  // Clean: every Pickup tourney of the fake group, and this game's own rows from the last tap.
  await clearZip183(ctx, group);
  // One game per start time: 5 minutes earlier while a regular game holds this one.
  while (await ctx.db.prepare('SELECT 1 AS x FROM sessions WHERE group_id = ? AND ? IN (starts_at, planned_starts_at)').bind(group.id, new Date(startMs).toISOString()).first()) startMs -= 5 * MIN;
  await setQuickSwitch(ctx, { on: true });
  // A game at any hour of the day: no "the venue closes at 10 PM" card in the way.
  await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = 'booking_hours_on' AND kind = 'mark'").bind(group.id).run();
  await setGuestSpotForAll(ctx.db, group.id, true, ctx.nowIso);

  // The game, made as one in 3 days (a game that started takes no new guest), then moved to its real time
  // (7 seconds off until then, so it never meets a regular game of the same start).
  const far = startMs + 3 * 24 * 60 * MIN + 7000;
  const iso = (ms: number) => new Date(ms).toISOString();
  await ctx.db
    .prepare(
      `INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, cancellation_deadline_at, is_extra, note, shown_early, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, NULL, 0, ?, ?)`,
    )
    .bind(ZIP183_GAME, group.id, iso(far), iso(far + 120 * MIN), iso(far), iso(far - 12 * 60 * MIN), ctx.nowIso, ctx.nowIso)
    .run();
  await ctx.db.prepare('UPDATE sessions SET courts = 2, court = 5, court2 = 6 WHERE id = ?').bind(ZIP183_GAME).run();
  const { results: players } = await ctx.db
    .prepare(`SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN (${IN.map(() => '?').join(', ')})`)
    .bind(group.id, ...IN)
    .all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((x) => [x.display_name, x.id]));
  await ctx.db.batch(Object.entries(RATED).map(([name, level]) => ctx.db.prepare('UPDATE players SET rec_level = ? WHERE group_id = ? AND display_name = ?').bind(level, group.id, name)));
  await admin.setCourtStatus(on, { status: 'booked' });
  await admin.organizerInOut(on, { in: true });
  for (const name of IN) if (idOf.has(name)) await admin.editRoster(on, { playerId: idOf.get(name), action: 'confirm' });
  if (idOf.has('Wren')) await addGuest(on, { playerId: idOf.get('Wren'), name: 'Sam' });
  await ctx.db
    .prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, planned_starts_at = ?, cancellation_deadline_at = ? WHERE id = ?')
    .bind(iso(startMs), iso(startMs + 120 * MIN), iso(startMs), iso(startMs - 12 * 60 * MIN), ZIP183_GAME)
    .run();
  const open = { zip183_s1: 'gear', zip183_s2: 'setup', zip183_s3: 'teams', zip183_s3b: 'teams' }[stage as string] ?? null;
  if (!night) return { ok: true, stage, game: ZIP183_GAME, open };

  // The night, on its own clock from the start.
  const view = async (nowMs: number) => {
    const r = quickRead(group.id, nowMs, tz);
    const rows = await ctx.db.prepare(r.sql).bind(...r.values).all();
    return adminQuickFrom(rows.results as unknown[], tz, nowMs)[0];
  };
  const everyone = [...((group.organizer_player_id && [group.organizer_player_id]) || []), ...IN.map((n) => idOf.get(n)).filter((x): x is string => !!x), ...(idOf.has('Wren') ? [`${idOf.get('Wren')}:Sam`] : [])];
  let clock = startMs;
  const { id } = await startQuick(at(clock), { sessionId: ZIP183_GAME, format: night.format, play: everyone });
  // Drafted teams wait for Start (step 3 stops there).
  if (night.format !== 'americano' && open !== 'teams') await quickTeams(at(clock, { id }), { action: 'publish' });
  // Two games at a time, about 12 minutes a game, a break between rounds; always done before now.
  const room = stage === 'zip183_s8' ? 115 * MIN : ctx.nowMs - startMs;
  for (let i = 0; i < night.scored; i++) {
    const q = await view(clock);
    const list: (AdminRoundGame | AdminDayGame)[] = q?.tour.rounds?.games ?? q?.tour.day?.games ?? [];
    const g = list.filter((x) => x.scoreA === null && !('skipped' in x && x.skipped) && (q?.tour.rounds || ('a' in x && x.a !== null && x.b !== null))).sort((a, b) => a.num - b.num)[0];
    if (!g) break;
    const steps = Math.min(night.scored, list.length) / 2;
    clock = Math.min(startMs + Math.round((Math.floor(i / 2) + 1) * Math.min(13 * MIN, (room - 3 * MIN) / steps)), startMs + room - MIN) + (i % 2) * 20_000;
    const low = Math.min(LOW[(i * 5 + 3) % LOW.length], g.playTo - 2);
    const win = (i * 7) % 3 !== 1;
    const body = { action: q?.tour.rounds ? 'score' : 'result', num: g.num, winner: win ? 'a' : 'b', a: win ? g.playTo : low, b: win ? low : g.playTo, seen: 'stamp' in g ? String(g.stamp ?? '') : '' };
    for (let k = 0; ; k++) {
      try {
        await quickGames(at(clock, { id }), body);
        break;
      } catch (e) {
        if (!(e instanceof HttpError) || e.code !== 'not_yet' || k > 10) throw e;
        clock += MIN;
      }
    }
  }
  // A night tapped just after midnight started "yesterday": it counts as today's, so its screens show.
  if (stage !== 'zip183_s8') {
    const today = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    await ctx.db.prepare('UPDATE quick_tourneys SET final_date = ?, start_minutes = 0 WHERE id = ? AND final_date <> ?').bind(today, id, today).run();
  }
  // The end: 6c in 6 seconds (time to open a player's page), 7 ten minutes ago, 8 last night.
  const endAt = stage === 'zip183_s6c' ? ctx.nowMs + 6_000 : stage === 'zip183_s7' ? ctx.nowMs - 5 * MIN : stage === 'zip183_s8' ? startMs + 118 * MIN : null;
  if (endAt !== null) {
    const q = await view(Math.max(clock, endAt));
    await endQuick(at(endAt, { id }), { seen: q!.tour.end!.seen });
  }
  return { ok: true, stage, id, game: ZIP183_GAME, open, switch: QUICK.task };
}
