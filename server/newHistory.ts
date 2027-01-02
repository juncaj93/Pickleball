import type { Ctx } from './context';
import { newId } from './crypto';
import { HttpError } from './http';
import { requireAdmin } from './auth';
import { audit } from './repo';
import { NEW_HISTORY } from '../shared/activityShort';

// Zip 220 "New History" (shared/activityShort.ts): a look only, History > Activity's icons and short words. ON unless switched off in Settings >
// Feature switches, so the one task_log row it may keep is the "off" (no schema change). No money, seat or price reads it.

/** What the dashboard says: only the "off" is sent. Asked in the same words as every switch, so it rides the one read of the switch rows. */
export async function newHistoryView(ctx: Ctx, groupId: string): Promise<{ newHistoryOff?: true }> {
  const row = await ctx.db
    .prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
    .bind(groupId, NEW_HISTORY.offTask)
    .first()
    .catch(() => null);
  return row ? { newHistoryOff: true } : {};
}

/** PUT /api/admin/new-history-switch { on }: Settings > Feature switches > "New History". */
export async function setNewHistorySwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (typeof body.on !== 'boolean') throw new HttpError(400, 'invalid_on', 'on must be true or false.');
  await ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, NEW_HISTORY.offTask).run();
  if (!body.on) await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, NEW_HISTORY.offTask, ctx.nowIso).run();
  await audit(ctx.db, group.id, null, body.on ? 'new_history_on' : 'new_history_off', {}, ctx.nowIso);
  return { ok: true, on: body.on };
}
