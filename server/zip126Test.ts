// Zip 126 (🎾126.rec column), PREVIEW ONLY: the "126: Rec column" stages of the Tournament test page (server/tournamentTest.ts calls these;
// the same preview-only route, nothing on live). Each builds finished tournaments with the preview's names (the Zip 79 Skills world, with 2, 5
// or 8 columns) and sets a few Recs exactly as the Skills table's Save writes them (players.rec_level):
//   zip126_two     2 tournaments. Admin > History > Skills: Rec plain for Vic (3.0, his latest), blue for Sage (4.0, above her 3.4) and Rowan
//                  (3.0, below his 3.5), a dash for everyone else. Tap a Rec (or a dash) to pick, Save or Clear Rec. (Zip 127: Recs on the five levels.)
//   zip126_five    the same Recs, 5 tournaments (Zip 79's world).
//   zip126_eight   the same Recs, 8 tournaments: the table slides; it opens at its right edge (the newest columns and Rec), Player stays pinned.
//   zip126_signup  5 tournaments, then Winter Classic with sign-up open (Vic, Parker and Rowan not on its list). Vic's Rec 3.5 (his latest is 3.0): View as Vic, Sign up: 3.0 picked
//                  ("PREVIOUS"), RECOMMENDED on 3.5. Parker's Rec is 3.5, the same as his latest (3.6 counts as 3.5): no tag. Rowan's 3.0 is below his
//                  3.5: RECOMMENDED on 3.0 (Zip 127: 3.0 opens picked, 3.5 keeps PREVIOUS).
import type { Ctx } from './context';
import type { GroupRow } from './repo';

//   zip152_one          (Zip 152) ONE tournament column; no tournament open: History > Skills has no NEXT column, five players have no level yet.
//   zip152_one_open     (Zip 152) the same, plus Winter Classic with sign-up open: the NEXT column (signed-up players' levels, a dashed bubble each).
export const ZIP126_STAGES = ['zip126_two', 'zip126_five', 'zip126_eight', 'zip126_signup', 'zip152_one', 'zip152_one_open'] as const;
export type Zip126Stage = (typeof ZIP126_STAGES)[number];
export const isZip126Stage = (s: unknown): s is Zip126Stage => typeof s === 'string' && (ZIP126_STAGES as readonly string[]).includes(s);

/** Eight finished tournaments in the last 12 months, oldest first (the last five are Zip 79's, same names and days). */
const EIGHT = [
  { name: 'Ice Breaker', days: 330 },
  { name: 'Shamrock Shootout', days: 290 },
  { name: 'Spring Fling', days: 245 },
  { name: 'Memorial Mixer', days: 200 },
  { name: 'Summer Slam', days: 160 },
  { name: 'Harvest Cup', days: 100 },
  { name: 'Pumpkin Smash', days: 50 },
  { name: 'Turkey Trot', days: 16 },
] as const;
/** Each player's level at those eight (null: did not play); the last five are Zip 79's PAST_LEVELS. */
const LEVELS8: Record<string, (number | null)[]> = {
  Sage: [250, 275, 275, 300, 300, 320, 340, 340],
  Quinn: [250, 250, 250, 250, 275, 300, 300, 300],
  Wren: [300, 300, 300, 320, 320, 320, 320, 320],
  Zoe: [300, 300, 300, 300, 275, 275, 275, 275],
  'Christopher Vanderberg': [null, 300, 300, 300, null, 300, 300, 300],
  Parker: [350, 360, 360, 360, 360, 360, 360, 360],
  Rowan: [340, 350, 350, 350, 350, 350, 350, 350],
  Vic: [275, 300, 300, 300, 300, 300, 300, 300],
  Alex: [340, 340, 340, 340, 340, 340, 340, 340],
  Reese: [null, null, null, null, null, null, null, 275],
};
export const lastOf = (n: number) => ({
  past: EIGHT.slice(-n),
  levels: Object.fromEntries(Object.entries(LEVELS8).map(([k, v]) => [k, v.slice(-n)])),
});

/** The Skills stages' Recs: Vic the same as his latest (plain), Sage above hers and Rowan below his (both blue). Zip 127: on the five levels
 *  (Sage's 3.4 counts as 3.5, so her Rec is 4.0; Rowan's is 3.0). */
const SKILLS_RECS: Record<string, number> = { Vic: 300, Sage: 400, Rowan: 300 };
/** The sign-up stage's Recs: Vic above (the tag on 3.5), Parker the same (his 3.6 counts as 3.5: no tag), Rowan below (the tag on 3.0). */
const SIGNUP_RECS: Record<string, number> = { Vic: 350, Parker: 350, Rowan: 300 };

export interface Zip126Helpers {
  /** Zip 79's builder: these tournaments (ended, Everyone) and each player's finalized level at them. */
  past: (list: readonly { name: string; days: number }[], levels: Record<string, (number | null)[]>) => Promise<void>;
  /** The plain 'signup' stage: Winter Classic, sign-up open. */
  signup: () => Promise<{ id?: string }>;
}

export async function zip126Stage(ctx: Ctx, group: GroupRow, stage: Zip126Stage, h: Zip126Helpers) {
  const made = stage === 'zip126_signup' || stage === 'zip152_one_open' ? await h.signup() : {};
  const n = stage === 'zip126_two' ? 2 : stage === 'zip126_eight' ? 8 : stage.startsWith('zip152') ? 1 : 5;
  const { past, levels } = lastOf(n);
  await h.past(past, levels);
  const recs = stage === 'zip126_signup' ? SIGNUP_RECS : SKILLS_RECS;
  await ctx.db.batch([
    ...Object.entries(recs).map(([name, level]) =>
      ctx.db.prepare('UPDATE players SET rec_level = ? WHERE group_id = ? AND display_name = ?').bind(level, group.id, name),
    ),
    // The sign-up stage: Parker and Rowan come off Winter Classic's list (the plain stage puts them on it), so they see the level step too.
    ...(made.id && stage === 'zip126_signup'
      ? [
          ctx.db
            .prepare(`DELETE FROM tournament_signups WHERE tournament_id = ? AND player_id IN (SELECT id FROM players WHERE group_id = ? AND display_name IN ('Parker', 'Rowan'))`)
            .bind(made.id, group.id),
        ]
      : []),
  ]);
  return { ...made, ok: true, stage };
}
