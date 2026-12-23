// Zip 183 (🎾183.quick tourney): a normal game with players and guests in it, on the real server code, while a planned tournament (zip 58's world,
// "The Cold Open") is open. The clock starts at 7:50 PM Eastern on the game's night (the game: 8 to 10 PM).
import { expect } from 'vitest';
import { localParts } from '../shared/time';
import { packGuests } from '../shared/guestSpot';
import { playerPhone } from './harness';
import { ALL, type World, world } from './zip58-world';

export type Quick = World & { sid: string; startMs: number };

/** The game: `names` in it as players; `guests`: host -> their guests' names; courts and hours. */
export async function quickWorld(opts: { names?: string[]; guests?: Record<string, string[]>; courts?: 1 | 2; hours?: number; on?: boolean } = {}): Promise<Quick> {
  const ctx = await world(8);
  const { app, organizer } = ctx;
  const raw = app.db.raw;
  const s = (await organizer.call('GET', '/api/admin/dashboard')).data.sessions.find((x: any) => Date.parse(x.startsAt) > app.now + 3 * 86_400_000);
  const p = localParts(Date.parse(s.startsAt), 'America/New_York');
  const startMs = Date.parse(s.startsAt) + (20 * 60 - (p.hour * 60 + p.minute)) * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, courts = ?, court = 4, court2 = ? WHERE id = ?').run(iso(startMs), iso(startMs + (opts.hours ?? 2) * 3_600_000), opts.courts ?? 2, (opts.courts ?? 2) === 2 ? 6 : null, s.id);
  raw.prepare('DELETE FROM session_players WHERE session_id = ?').run(s.id);
  const names = opts.names ?? ['Alex', ...ALL.slice(0, 5)];
  const guests = opts.guests ?? { Blair: ['Sam', 'Billy'] };
  for (const [i, n] of names.entries()) {
    const g = guests[n] ?? [];
    raw
      .prepare("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, updated_at, guest_name, guest_status) VALUES (?, ?, ?, 'confirmed', ?, ?, ?, ?)")
      .run(`seat-${i}`, s.id, ctx.byName[n], iso(app.now + i), iso(app.now + i), g.length ? packGuests(g.map((name) => ({ name }))).guest_name : null, g.length ? 'confirmed' : null);
  }
  app.now = startMs - 10 * 60_000;
  if (opts.on !== false) expect((await organizer.call('PUT', '/api/admin/quick-tourney-switch', { on: true })).status).toBe(200);
  // The weekly upkeep (next week's games) runs at the first look: done before a test compares anything.
  await organizer.call('GET', '/api/admin/dashboard');
  return { ...ctx, sid: s.id, startMs };
}

export const dashOf = async (ctx: Quick) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
export const quickOf = async (ctx: Quick) => (await dashOf(ctx)).quick?.[0];
export const homeOf = async (ctx: Quick, name: string) => (await (await playerPhone(ctx, name)).call('GET', '/api/group')).data;
export const cardOf = async (ctx: Quick, name: string) => (await homeOf(ctx, name)).quickTourney;
/** Everyone in the game as the setup sheet sends them. */
export const everyone = async (ctx: Quick): Promise<string[]> => {
  const s = (await dashOf(ctx)).sessions.find((x: any) => x.id === ctx.sid);
  return s.roster.filter((r: any) => r.status === 'confirmed').flatMap((r: any) => [r.playerId, ...(r.guests ?? []).map((g: any) => `${r.playerId}:${g.name}`)]);
};
export const start = async (ctx: Quick, format: string, play?: string[]) => ctx.organizer.call('POST', '/api/admin/quick-tourney', { sessionId: ctx.sid, format, play: play ?? (await everyone(ctx)) });
/** Set up and begun: Locked doubles and Pick your partner go through Draft teams' Start. */
export const begin = async (ctx: Quick, format: string, play?: string[]) => {
  const r = await start(ctx, format, play);
  if (r.status === 200 && format !== 'americano') expect((await admin(ctx, r.data.id, 'teams', { action: 'publish' })).status).toBe(200);
  return r;
};
export const admin = (ctx: Quick, id: string, path: string, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${id}/${path}`, body);

/** Every row of every table but the quick ones, the log and the marks: what a Pickup tourney must never change. */
export function theRest(ctx: Quick): string {
  const raw = ctx.app.db.raw;
  const names = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return names
    .filter((t) => !t.startsWith('quick_') && !['admin_audit_log', 'task_log', 'player_devices', 'admin_sessions', 'rate_events'].includes(t))
    .map((t) => `${t}:${JSON.stringify(raw.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all())}`)
    .join('\n');
}

/** Every Americano game scored by the organizer, in order; the clock runs over the breaks. */
export async function playAll(ctx: Quick, id: string, upTo = 99) {
  for (let i = 0; i < 80; i++) {
    const q = await quickOf(ctx);
    const view = q.tour.rounds ?? q.tour.day;
    const g = view.games.filter((x: any) => x.scoreA === null && !x.skipped && !x.winner && (x.a !== null || x.players)).sort((a: any, b: any) => a.num - b.num)[0];
    if (!g || g.num > upTo) return;
    const send = () => admin(ctx, id, 'games', { action: q.tour.rounds ? 'score' : 'result', num: g.num, winner: 'a', a: g.playTo, b: g.num % 5, seen: g.stamp ?? '' });
    let r = await send();
    if (r.status === 409 && r.data.error === 'not_yet') {
      ctx.app.now += 6 * 60_000;
      r = await send();
    }
    expect(r.status, `${g.num}: ${r.text}`).toBe(200);
    ctx.app.now += 60_000;
  }
}
