// Zip 117 (🎾117.create tourney), PREVIEW ONLY: the Tournament test page's stages for "117: create" (src/pages/admin/TournamentTest.tsx
// THIS_ZIP). Every stage starts from no tournament (the page's usual reset) and sets Early bird pricing as the line says (ON, as on live since
// Dec 2, except the "switch off" stage). The fake database only; nothing here runs on live (the page answers 404 there).
//
//   zip117_create_on   no tournament, Early bird ON: Home > Create tournament shows Early price $18, Regular price $20, Early until.
//   zip117_create_off  no tournament, Early bird OFF: Create tournament exactly as before (Each player pays $16).
//   zip117_bad         the same as zip117_create_on, for the bad entries (early at or above regular, an end after Pay by): a red line, nothing saved.
//   zip117_gear        "Winter Classic" made by the real Create with $18 / $20 (sign-up open, nobody locked in): the gear sheet edits them.
//   zip117_before      Zip 94's "3 days left" night ($18 early, $20 regular): View as Vic, Lock in asks $18.
//   zip117_after       Zip 94's "early price over" night: View as Vic, Lock in asks $20; Parker (locked in early) keeps $18.
//   zip117_header      the History stage (a champion players see): the admin header has no cup; View as Vic shows it.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { todayKey } from './tournament';
import { defaultEarlyUntil } from '../shared/earlyCreate';
import { dayKey, dayParts } from '../shared/tournament';

export const ZIP117_STAGES = ['zip117_create_on', 'zip117_create_off', 'zip117_bad', 'zip117_gear', 'zip117_before', 'zip117_after', 'zip117_header'] as const;
export type Zip117Stage = (typeof ZIP117_STAGES)[number];
export const isZip117Stage = (s: unknown): s is Zip117Stage => typeof s === 'string' && (ZIP117_STAGES as readonly string[]).includes(s);

/** The older stage each one starts from (the page's own reset runs first in every one of them). */
const FROM: Record<Zip117Stage, string> = {
  zip117_create_on: 'none',
  zip117_create_off: 'none',
  zip117_bad: 'none',
  zip117_gear: 'none',
  zip117_before: 'zip94_three',
  zip117_after: 'zip94_over',
  zip117_header: 'history',
};

export async function zip117Stage(ctx: Ctx, group: GroupRow, stage: Zip117Stage, run: (stage: string) => Promise<unknown>) {
  const made = (await run(FROM[stage])) as Record<string, unknown>;
  const { setEarlyBirdForAll } = await import('./earlyBird');
  await setEarlyBirdForAll(ctx.db, group.id, stage !== 'zip117_create_off', ctx.nowIso);
  if (stage !== 'zip117_gear') return { ...made, ok: true, stage };
  // The real Create (the very code the form's Open sign-up runs), with the defaults the form starts with: $18, $20, 3 days before Pay by.
  const today = dayParts(todayKey(ctx.nowMs, group.timezone));
  const plus = (n: number) => {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + n));
    return dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  };
  const dates = [plus(12), plus(14)];
  const { createTournament } = await import('./tournament');
  const res = await createTournament(ctx, {
    name: 'Winter Classic',
    dates,
    ticketCents: 2000,
    creditCents: 0,
    secondCreditCents: 0,
    visibility: 'all',
    format: 'vote',
    earlyCents: 1800,
    earlyUntil: defaultEarlyUntil(dates, group.timezone, ctx.nowMs),
  });
  return { ok: true, stage, id: res.id };
}
