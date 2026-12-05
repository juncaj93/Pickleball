// Zip 127 (🎾127.five levels), PREVIEW ONLY: the "127: five levels" stages of the Tournament test page (server/tournamentTest.ts calls these;
// the same preview-only route, nothing on live). Each builds Zip 126's Skills world (the preview's 10 names) with the NEWEST column on the five
// levels, as the one-time rewrite (scripts/zip127-rewrite.ts) leaves it; the older columns keep the old numbers they were recorded with.
// Latest levels: 3.5 Parker, Rowan, Sage, Alex, Christopher Vanderberg, Wren (6); 3.0 Vic, Quinn, Reese (3); 2.5 Zoe (1); nobody on 2.0 or 4.0.
//   zip127_two     2 tournaments. Admin > History > Skills: the newest column on the five levels, the older one as recorded (3.2, 2.7, 3.6).
//   zip127_five    the same, 5 tournaments. Tap a name: the chart's five levels (2.0 to 4.0).
//   zip127_signup  5 tournaments, then Winter Classic with sign-up open (Vic, Parker, Rowan and Sage not on its list; its list on the five
//                  levels). The four Rec cases (Alex, Dec 4: a Rec that differs opens SELECTED):
//                    Vic    latest 3.0, Rec 3.5 (higher): 3.5 picked with RECOMMENDED, 3.0 keeps the gray PREVIOUS pill; Next: the level up 3.0 to 3.5.
//                    Rowan  latest 3.5, Rec 3.0 (lower): 3.0 picked with RECOMMENDED; Next goes straight to the dates (no level up).
//                    Sage   latest 3.5, Rec 3.5 (equal): as before, 3.5 picked (PREVIOUS), no RECOMMENDED.
//                    Parker latest 3.5, no Rec: as before; pick 4.0 for the level up to the top.
//                  Six balls on 3.5, three on 3.0, one on 2.5, a dashed circle on 2.0 and 4.0, the key under the list.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { lastOf } from './zip126Test';
import { SNAP_LEVEL_SQL } from '../shared/tournament';

export const ZIP127_STAGES = ['zip127_two', 'zip127_five', 'zip127_signup'] as const;
export type Zip127Stage = (typeof ZIP127_STAGES)[number];
export const isZip127Stage = (s: unknown): s is Zip127Stage => typeof s === 'string' && (ZIP127_STAGES as readonly string[]).includes(s);

/** The newest column after the rewrite (the mockup's counts: 0, 1, 3, 6, 0). */
export const ZIP127_LATEST: Readonly<Record<string, number>> = {
  Parker: 350,
  Rowan: 350,
  Sage: 350,
  Alex: 350,
  'Christopher Vanderberg': 350,
  Wren: 350,
  Vic: 300,
  Quinn: 300,
  Reese: 300,
  Zoe: 250,
};
/** The sign-up stage's Recs: Vic higher (3.0 to 3.5), Rowan lower (3.5 to 3.0), Sage equal (3.5); Parker none. */
export const ZIP127_SIGNUP_RECS: Readonly<Record<string, number>> = { Vic: 350, Rowan: 300, Sage: 350 };

export interface Zip127Helpers {
  past: (list: readonly { name: string; days: number }[], levels: Record<string, (number | null)[]>) => Promise<void>;
  signup: () => Promise<{ id?: string }>;
}

export async function zip127Stage(ctx: Ctx, group: GroupRow, stage: Zip127Stage, h: Zip127Helpers) {
  const made = stage === 'zip127_signup' ? await h.signup() : {};
  const { past, levels } = lastOf(stage === 'zip127_two' ? 2 : 5);
  // Everyone plays the newest one, at their level after the rewrite (Wren and Reese too: the mockup's six and three).
  const withLatest = Object.fromEntries(
    Object.entries(ZIP127_LATEST).map(([name, lv]) => {
      const row = [...(levels[name] ?? past.map(() => null))];
      row[row.length - 1] = lv;
      return [name, row];
    }),
  );
  await h.past(past, withLatest);
  // The newest column is the organizer's level after the rewrite: picked = approved (no old pick left on it).
  await ctx.db.batch([
    ctx.db
      .prepare(
        `UPDATE tournament_results SET picked_level = approved_level, approved_level = NULL
          WHERE approved_level IS NOT NULL AND tournament_id = (SELECT id FROM tournaments WHERE group_id = ? AND status = 'ended' ORDER BY final_date DESC LIMIT 1)`,
      )
      .bind(group.id),
    ...(stage === 'zip127_signup'
      ? Object.entries(ZIP127_SIGNUP_RECS).map(([name, level]) =>
          ctx.db.prepare('UPDATE players SET rec_level = ? WHERE group_id = ? AND display_name = ?').bind(level, group.id, name),
        )
      : []),
    ...(made.id
      ? [
          // Winter Classic's list on the five levels (the rewrite's open sign-ups: the nearest of the five), and Parker, Rowan and Sage off it.
          ctx.db
            .prepare(`UPDATE tournament_signups SET picked_level = ${SNAP_LEVEL_SQL('picked_level')}, approved_level = ${SNAP_LEVEL_SQL('approved_level')} WHERE tournament_id = ?`)
            .bind(made.id),
          ctx.db
            .prepare(`DELETE FROM tournament_signups WHERE tournament_id = ? AND player_id IN (SELECT id FROM players WHERE group_id = ? AND display_name IN ('Parker', 'Rowan', 'Sage'))`)
            .bind(made.id, group.id),
        ]
      : []),
  ]);
  return { ...made, ok: true, stage };
}
