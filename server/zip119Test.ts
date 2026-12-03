// Zip 119 (🎾119.late arrivals), PREVIEW ONLY: the "119: late arrivals" stages of the Tournament test page (server/tournamentTest.ts calls
// these; the same preview-only route, nothing on live). Each puts The Cold Open back to one picture's moment with the preview's names. A Running
// late mark is written exactly as the organizer's tap writes it (one task_log row, kind 'mark', task 'tournament_late:<id>'); Might be late
// goes through the organizer's own tap (server/tournamentDay.ts maybeTap), so the rows move the same way they would on the night.
//   zip119_four_late  4 teams tonight, the night a few minutes in: Third Shot Gang (Parker, Quinn) running late. Court 1 waits (gray, "Starts when
//                     they arrive"), Court 2 plays Kitchen Crew vs Dill With It. Organizer: the amber line, They're here, Not coming.
//   zip119_five       5 teams tonight (Dink Dynasty, Reese and Alex, the 5th): Third Shot Gang late. Nothing waits: both courts play.
//   zip119_am_late    Americano tonight, Round 1: Parker running late; his game waits, everyone else plays.
//   zip119_nudge      4 teams, Third Shot Gang marked 15 minutes ago: "Still waiting. 15 min." on the organizer's card (nowhere else).
//   zip119_maybe      5 teams published, two days from now: Third Shot Gang tagged Might be late (sits first). Tap another team's chip to try it.
//   zip119_players    the same night as zip119_four_late, for the players: view as Parker (Your game waits for you) and as Vic (Waiting on
//                     Third Shot Gang).
import type { Ctx } from './context';
import { newId } from './crypto';
import type { GroupRow } from './repo';
import type { TournamentRow } from './tournament';
import { maybeTapForStage } from './tournamentDay';
import { americanoNight } from '../shared/americanoSchedule';
import { LATE_TASK } from '../shared/lateArrivals';
import { localParts } from '../shared/time';

export const ZIP119_STAGES = ['zip119_four_late', 'zip119_five', 'zip119_am_late', 'zip119_nudge', 'zip119_maybe', 'zip119_players'] as const;
export type Zip119Stage = (typeof ZIP119_STAGES)[number];
export const isZip119Stage = (s: unknown): s is Zip119Stage => typeof s === 'string' && (ZIP119_STAGES as readonly string[]).includes(s);

type Team = { name: string; a: string; b: string; la: number; lb: number };
type Made = { ok: boolean; stage?: string; id?: string; date?: string | null } & Record<string, unknown>;

/** What tournamentTest.ts lends (its own stage builders, so the nights match every other stage's). */
export interface Zip119Helpers {
  /** Locked doubles tonight (stage 'game1') or two days from now ('teams_published'), these teams in seat order. */
  day: (stage: 'game1' | 'teams_published', teams: readonly Team[]) => Promise<Made>;
  /** Americano tonight, Round 1 on. */
  americano: () => Promise<Made>;
  teams: readonly Team[];
  americanoNames: readonly string[];
}

const DINK_DYNASTY: Team = { name: 'Dink Dynasty', a: 'Reese', b: 'Alex', la: 300, lb: 340 };

/** One Running late mark, as the organizer's tap writes it (`minutesAgo` before now). */
async function markLate(ctx: Ctx, group: GroupRow, tournamentId: string, unit: string, minutesAgo: number) {
  const at = new Date(ctx.nowMs - minutesAgo * 60_000).toISOString();
  await ctx.db
    .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)")
    .bind(newId(), group.id, LATE_TASK + tournamentId, JSON.stringify([{ u: unit, at }]), at)
    .run();
}

const teamId = async (ctx: Ctx, tournamentId: string, name: string) =>
  (await ctx.db.prepare('SELECT id FROM tournament_teams WHERE tournament_id = ? AND name = ?').bind(tournamentId, name).first<{ id: string }>())!.id;

export async function zip119Stage(ctx: Ctx, group: GroupRow, stage: Zip119Stage, h: Zip119Helpers) {
  const tz = group.timezone;
  if (stage === 'zip119_maybe') {
    const made = await h.day('teams_published', [...h.teams, DINK_DYNASTY]);
    const t = (await ctx.db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(made.id).first<TournamentRow>())!;
    await maybeTapForStage(ctx, group, t, { unit: await teamId(ctx, made.id!, 'Third Shot Gang') });
    return { ...made, stage };
  }
  if (stage === 'zip119_am_late') {
    const made = await h.americano();
    // Parker plays Round 1 on the pictures' night; if this night sits him first, the first Round 1 player of the usual names instead.
    const { results } = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1').bind(group.id).all<{ id: string; display_name: string }>();
    const idOf = new Map(results.map((p) => [p.display_name, p.id]));
    const locked = h.americanoNames.filter((n) => idOf.has(n)).map((n) => idOf.get(n)!);
    const night = americanoNight(locked, 2, 150, made.id!);
    const round1 = new Set(night.games.filter((g) => g.round === 1).flatMap((g) => [...g.a, ...g.b]));
    const who = ['Parker', 'Quinn', 'Rowan', 'Sage'].map((n) => idOf.get(n)).find((p): p is string => !!p && round1.has(p));
    if (who) await markLate(ctx, group, made.id!, who, 2);
    return { ...made, stage };
  }
  const five = stage === 'zip119_five';
  const made = await h.day('game1', five ? [...h.teams, DINK_DYNASTY] : h.teams);
  const id = made.id!;
  if (stage === 'zip119_nudge') {
    // The night started about 20 minutes ago; Third Shot Gang was marked 15 minutes ago.
    const now = localParts(ctx.nowMs, tz);
    const start = Math.max(0, Math.floor((now.hour * 60 + now.minute - 20) / 5) * 5);
    await ctx.db.prepare('UPDATE tournaments SET start_minutes = ?, updated_at = ? WHERE id = ?').bind(start, ctx.nowIso, id).run();
  }
  await markLate(ctx, group, id, await teamId(ctx, id, 'Third Shot Gang'), stage === 'zip119_nudge' ? 15 : 2);
  return { ...made, stage };
}
