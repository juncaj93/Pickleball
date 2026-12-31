import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import { HttpError } from './http';
import { requireAdmin } from './auth';
import { audit } from './repo';
import { NEW_HOME, NEW_HOME_HEADER, newHomeAllowed } from '../shared/newHome';

// Zip 215 "New admin Home" (shared/newHome.ts). A look only: no money, seat or price reads this switch. On for a request when the NEW_HOME
// variable is not "off" (the kill switch; no line in wrangler.toml, Zip 45) and the organizer switched it on in Settings > Feature switches
// (one task_log row 'new_home_on', no schema change), or this phone opened /admin?newhome=on.

const ROW = "group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'";

export async function newHomeForAll(db: D1Database, groupId: string): Promise<boolean> {
  // The same words as every switch question, so "Fewer database trips" answers it from its one read of the switch rows (server/speed.ts).
  const row = await db
    .prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
    .bind(groupId, NEW_HOME.task)
    .first()
    .catch(() => null);
  return !!row;
}

/** What the dashboard says: `newHome` draws the new look for this request, `newHomeForAll` is the Settings row. Only what is on is sent. */
export async function newHomeView(ctx: Ctx, groupId: string): Promise<{ newHome?: true; newHomeForAll?: true }> {
  const forAll = await newHomeForAll(ctx.db, groupId);
  const mine = (ctx.req.headers.get(NEW_HOME_HEADER) ?? '').toLowerCase() === 'on';
  return {
    ...(newHomeAllowed(ctx.env.NEW_HOME) && (forAll || mine) ? { newHome: true as const } : {}),
    ...(forAll ? { newHomeForAll: true as const } : {}),
  };
}

/** PUT /api/admin/new-home-switch { on }: Settings > Feature switches > "New admin Home". */
export async function setNewHomeSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (typeof body.on !== 'boolean') throw new HttpError(400, 'invalid_on', 'on must be true or false.');
  await ctx.db.prepare(`DELETE FROM task_log WHERE ${ROW}`).bind(group.id, NEW_HOME.task).run();
  if (body.on) await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, NEW_HOME.task, ctx.nowIso).run();
  await audit(ctx.db, group.id, null, body.on ? 'new_home_on' : 'new_home_off', {}, ctx.nowIso);
  return { ok: true, on: body.on };
}
