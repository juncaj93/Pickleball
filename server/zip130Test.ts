// Zip 130 (🎾130.overachiever), PREVIEW ONLY: the "130: overachiever" stages of the Tournament test page (server/tournamentTest.ts calls these;
// the same preview-only route, nothing on live). Each is an older stage's night with the Overachiever award as the stage needs it. The award's
// switch is ON in the preview (scripts/preview-world-small.ts BUILDING_ON), so End pays and records it here as it would on live.
//   zip130_night     Americano, Round 3 on (Zip 61's night). Standings (on the night card): the night's standings, then the Overachiever list
//                    under them: every player, best first, the top marked (never Alex). Score a game: the list moves.
//   zip130_end       every round in: the End card has the Overachiever list and an "Overachiever award" row. Edit awards: the same list as
//                    choices (the computed winner ticked, Nobody last) and the amount. Reveal standings pays what is saved.
//   zip130_revealed  revealed 10 minutes ago: View as any player: the final board, then one line under it: "Overachiever award: <name>, $7" and why.
//   zip130_off       the same revealed night with the award cleared ($0) before End: no line anywhere, no money.
//   zip130_doubles   Locked doubles, mid pool play: no list (Locked doubles starts with none). Set an amount in Prizes: the list shows.
//   zip130_partner   Pick your partner, the semifinals on: the same as Locked doubles (none until set).
//   zip130_looks     nothing changes: the test page draws the three reveal looks (A, B, C) with the real board (src/pages/admin/RevealLooks.tsx).
import type { Ctx } from './context';
import type { requireAdmin } from './auth';
import { withOver } from '../shared/overachiever';

export const ZIP130_STAGES = ['zip130_night', 'zip130_end', 'zip130_revealed', 'zip130_off', 'zip130_doubles', 'zip130_partner', 'zip130_looks'] as const;
export type Zip130Stage = (typeof ZIP130_STAGES)[number];
export const isZip130Stage = (s: unknown): s is Zip130Stage => typeof s === 'string' && (ZIP130_STAGES as readonly string[]).includes(s);

type Group = Awaited<ReturnType<typeof requireAdmin>>;
type Made = { id: string } & Record<string, unknown>;

export interface Zip130Deps {
  /** Zip 61's Americano night at an older stage (am_round3, am_done). */
  americano: (stage: 'am_round3' | 'am_done') => Promise<Made>;
  /** Zip 77's revealed night; `beforeEnd` runs on the night before End is confirmed (so a $0 is in place first). Passing it also makes End
   * read the Overachiever switch (older stages never do). */
  revealed: (beforeEnd?: (id: string) => Promise<void>) => Promise<Made>;
  /** Locked doubles mid pool play. */
  doubles: () => Promise<Made>;
  /** Pick your partner, semifinals on. */
  partner: () => Promise<Made>;
}

export async function zip130Stage(ctx: Ctx, group: Group, stage: Zip130Stage, deps: Zip130Deps): Promise<unknown> {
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
    case 'zip130_looks':
      return { ok: true, stage };
  }
}
