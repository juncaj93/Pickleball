import type { Ctx } from './context';
import { GAME_DAY_TEST } from '../shared/gameDay';

// Zip 14, the Game day card's preview-only test clock (the card itself is simply part of the site since Zip 195).

/**
 * Preview only (shared/gameDay.ts GAME_DAY_TEST): this phone asked to see the next game as if it were today. Needs GAME_DAY_TEST = "on",
 * which only [env.preview.vars] has; production has no such var, so this is always false on live, whatever a phone sends. No database read.
 */
export function gameDayTestFor(ctx: Ctx): boolean {
  if ((ctx.env.GAME_DAY_TEST ?? '').trim().toLowerCase() !== 'on') return false;
  return (ctx.req.headers.get(GAME_DAY_TEST.header) ?? '').toLowerCase() === 'on';
}
