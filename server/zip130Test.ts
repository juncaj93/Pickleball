// Zip 130 (🎾130.overachiever), PREVIEW ONLY: the "130: overachiever" stages of the Tournament test page (server/tournamentTest.ts calls these;
// the same preview-only route, nothing on live). Each is an older stage's night with the Overachiever award as the stage needs it. The award's
// switch is ON in the preview (scripts/preview-world-small.ts BUILDING_ON), so End pays and records it here as it would on live.
//   zip130_night     Americano, Round 3 on (Zip 61's night). Standings (on the night card): the night's standings, then the Overachiever list
//                    under them: every player, best first, the top marked (never Alex). Score a game: the list moves.
//   zip130_end       every round in: the End card has the Overachiever list and an "Overachiever award" row. Edit awards: the same list as
//                    choices (the computed winner ticked, Nobody last) and the amount. Reveal standings pays what is saved.
//   zip130_revealed  revealed 10 minutes ago: View as any player: the final board and, under it, the Overachiever's name (no money; round 3).
//   zip130_off       the same revealed night with the award cleared ($0) before End: nothing about it anywhere, no money.
//   zip130_doubles   Locked doubles, mid pool play: no list (Locked doubles starts with none). Set an amount in Prizes: the list shows.
//   zip130_partner   Pick your partner, the semifinals on: the same as Locked doubles (none until set).
//   zip130_sr_only / zip130_sr_first / zip130_sr_second   round 3, "130: secondary reveal": every round in, then Reveal standings by the
//                    real code, timed 6 seconds after the stage tap, with the Overachiever set at Finalize (Edit awards' choice) to a player who
//                    won nothing else / to 1st place / to 2nd place. View as anyone in the night: the board, then "And the Overachiever is..."
//                    and the name. View as the Overachiever: after it, Home's face-down prize cards. The answer names who to view as (`who`).
//   zip130_sr_nonum  round 5, "130: pick with no number": the same, the Finalize pick a player at 0 or below: the name, no pill.
// The three secondary reveal stages first turn the award's switch on if its row is missing: the preview database is shared, and a re-seed from another channel
// drops the row (it happened twice in this zip), which would make End record no award. This is the preview-only test route; live never runs it.
import type { Ctx } from './context';
import type { requireAdmin } from './auth';
import { OVERACHIEVER, withOver, withOverPick } from '../shared/overachiever';
import { newId } from './crypto';

export const ZIP130_STAGES = ['zip130_night', 'zip130_end', 'zip130_revealed', 'zip130_off', 'zip130_doubles', 'zip130_partner', 'zip130_sr_only', 'zip130_sr_first', 'zip130_sr_second', 'zip130_sr_nonum'] as const;
export type Zip130Stage = (typeof ZIP130_STAGES)[number];
export const isZip130Stage = (s: unknown): s is Zip130Stage => typeof s === 'string' && (ZIP130_STAGES as readonly string[]).includes(s);

type Group = Awaited<ReturnType<typeof requireAdmin>>;
type Made = { id: string } & Record<string, unknown>;
/** The places End will write (player, finish), before it writes them. */
export type BeforeEnd = (id: string, places: () => Promise<{ playerId: string; finish: number | null; avg: number | null }[]>) => Promise<void>;

export interface Zip130Deps {
  /** Zip 61's Americano night at an older stage (am_round3, am_done). */
  americano: (stage: 'am_round3' | 'am_done') => Promise<Made>;
  /** Zip 77's revealed night; `beforeEnd` runs on the night before End is confirmed (so a $0 is in place first), with the places End will
   * write. Passing it also makes End read the Overachiever switch (older stages never do). */
  revealed: (beforeEnd?: BeforeEnd) => Promise<Made>;
  /** Round 3: the same night, its reveal timed 6 seconds after the stage tap (Zip 77's running stage). */
  running: (beforeEnd: BeforeEnd) => Promise<Made>;
  /** Player names by id (the fake group's). */
  names: () => Promise<Map<string, string>>;
  /** The organizer's player (never the Overachiever). */
  organizer: () => Promise<string | null>;
  /** Locked doubles mid pool play. */
  doubles: () => Promise<Made>;
  /** Pick your partner, semifinals on. */
  partner: () => Promise<Made>;
}

export async function zip130Stage(ctx: Ctx, group: Group, stage: Zip130Stage, deps: Zip130Deps): Promise<unknown> {
  if (stage.startsWith('zip130_sr_')) await ctx.db
    .prepare(
      "INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT ?, ?, NULL, ?, 'mark', ? WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark')",
    )
    .bind(newId(), group.id, OVERACHIEVER.task, ctx.nowIso, group.id, OVERACHIEVER.task)
    .run();
  switch (stage) {
    case 'zip130_night':
      return { ...(await deps.americano('am_round3')), stage };
    case 'zip130_end':
      return { ...(await deps.americano('am_done')), stage };
    case 'zip130_revealed':
      return { ...(await deps.revealed(async () => undefined)), stage };
    case 'zip130_off':
      return {
        ...(await deps.revealed(async (id) => {
          const row = await ctx.db.prepare('SELECT award_pick FROM tournaments WHERE id = ? AND group_id = ?').bind(id, group.id).first<{ award_pick: string | null }>();
          await ctx.db.prepare('UPDATE tournaments SET award_pick = ? WHERE id = ?').bind(withOver(row?.award_pick ?? null, 0), id).run();
        })),
        stage,
      };
    case 'zip130_doubles':
      return { ...(await deps.doubles()), stage };
    case 'zip130_partner':
      return { ...(await deps.partner()), stage };
    case 'zip130_sr_only':
    case 'zip130_sr_first':
    case 'zip130_sr_second':
    case 'zip130_sr_nonum': {
      const org = await deps.organizer();
      let over: string | null = null;
      let nobody: string | null = null;
      const made = await deps.running(async (id, placesNow) => {
        // The night's schedule comes from its random id, so the organizer sometimes finishes 1st or 2nd (no prize for him): his wins in games
        // without Vic (whose side wins every game) become losses, so 1st and 2nd are players with prizes, as the three cases need.
        let places = await placesNow();
        if (org && places.some((p) => p.playerId === org && (p.finish === 1 || p.finish === 2))) {
          const vic = places.find((p) => p.finish === 1)?.playerId ?? '';
          await ctx.db
            .prepare(
              `UPDATE tournament_games SET winner = CASE winner WHEN 'a' THEN 'b' ELSE 'a' END, score_a = score_b, score_b = score_a
               WHERE tournament_id = ? AND winner IS NOT NULL AND instr(slot_a || ',' || slot_b, ?) = 0
                 AND ((winner = 'a' AND instr(slot_a, ?) > 0) OR (winner = 'b' AND instr(slot_b, ?) > 0))`,
            )
            .bind(id, vic === org ? '\u0000' : vic, org, org)
            .run();
          places = await placesNow();
        }
        const ranked = places.filter((p) => p.finish !== null && p.playerId !== org).sort((a, b) => (a.finish ?? 0) - (b.finish ?? 0));
        const top = (n: number) => ranked.find((p) => p.finish === n) ?? null;
        // Only the award: no 1st or 2nd place prize, and (round 4) the best number above expected among 3rd and below, so the moment shows it
        // (a number of 0 or below shows nothing at all).
        const rest = ranked.filter((p) => (p.finish ?? 0) >= 3);
        const best = [...rest].sort((a, b) => (b.avg ?? -99) - (a.avg ?? -99))[0] ?? null;
        // Round 5, "pick with no number": Alex's Finalize pick is a player at 0 or below (3rd place or lower first): the name shows, no pill.
        const low = [...rest, ...ranked.filter((p) => (p.finish ?? 0) < 3)].find((p) => p.avg !== null && p.avg <= 0) ?? null;
        const pick =
          stage === 'zip130_sr_first' ? top(1) : stage === 'zip130_sr_second' ? top(2) : stage === 'zip130_sr_nonum' ? low : best && (best.avg ?? 0) > 0 ? best : null;
        over = pick?.playerId ?? null;
        nobody = rest.find((p) => p.playerId !== over)?.playerId ?? null;
        const row = await ctx.db.prepare('SELECT award_pick FROM tournaments WHERE id = ? AND group_id = ?').bind(id, group.id).first<{ award_pick: string | null }>();
        await ctx.db.prepare('UPDATE tournaments SET award_pick = ? WHERE id = ?').bind(withOverPick(row?.award_pick ?? null, over), id).run();
      });
      const names = await deps.names();
      const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
      return { ...made, stage, who: { over: nameOf(over), nobody: nameOf(nobody) } };
    }
  }
}
