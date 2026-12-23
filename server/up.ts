import type { Ctx } from './context';
import { boxCall } from './errorAlerts';

// Zip 185: the one small answer an outside checker reads (scripts/live-check.mjs, run after every deploy and by GitHub every 2 hours). Three
// facts only: the database answers, the 5 minute clock reached the site lately, and how long ago that was. No names, games, money, counts
// or settings. Always 200, so a problem here is told by the checker, never counted as a burst of server errors.

/** The clock ticks every 5 minutes. With Error alerts off the box hears from it about once an hour (server/errorAlerts.ts afterTick). */
export const CLOCK_LATE_MIN = 20;
export const CLOCK_LATE_QUIET_MIN = 130;

export interface Up {
  ok: boolean;
  data: 'ok' | 'down';
  clock: 'ok' | 'late' | 'unknown';
  /** Whole minutes since the clock last reached the site; null when that is not known. */
  clockMinutes: number | null;
}

async function answers(ctx: Ctx): Promise<Up['data']> {
  try {
    return (await ctx.db.prepare('SELECT 1 AS x FROM groups LIMIT 1').first()) ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

export async function up(ctx: Ctx): Promise<Up> {
  const [data, box] = await Promise.all([
    answers(ctx),
    boxCall(ctx.env, { op: 'look' }, ctx.nowMs),
  ]);
  const last = box && box.op === 'look' ? box.last : null;
  const clockMinutes = last === null ? null : Math.max(0, Math.floor((ctx.nowMs - last) / 60_000));
  const limit = box && box.op === 'look' && box.on ? CLOCK_LATE_MIN : CLOCK_LATE_QUIET_MIN;
  const clock = clockMinutes === null ? 'unknown' : clockMinutes > limit ? 'late' : 'ok';
  return { ok: data === 'ok' && clock === 'ok', data, clock, clockMinutes };
}
