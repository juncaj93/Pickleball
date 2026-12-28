import type { Ctx } from './context';
import type { D1Database } from './db';
import { newId } from './crypto';
import { HttpError } from './http';
import { requireAdmin } from './auth';
import { audit } from './repo';
import { DEADLINE_NOTES, DEADLINE_NOTES_HEADER, deadlineNotesAllowed } from '../shared/deadlineNote';

// Zip 204 "Deadline notes" (the words are in shared/deadlineNote.ts). Words only: no money, seat or price reads this switch. On for a request
// when the DEADLINE_NOTES variable is not "off" (the kill switch; no line in wrangler.toml, Zip 45) and the organizer switched it on in Settings >
// Feature switches (one task_log row 'deadline_notes_on', no schema change), or this phone opened the site with ?deadlinenotes=on.

const ROW = "group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'";

export async function deadlineNotesForAll(db: D1Database, groupId: string): Promise<boolean> {
  // The same words as every switch question, so "Fewer database trips" answers it from its one read of the switch rows (server/speed.ts).
  const row = await db
    .prepare("SELECT 1 AS x FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark' LIMIT 1")
    .bind(groupId, DEADLINE_NOTES.task)
    .first()
    .catch(() => null);
  return !!row;
}

/** Does the player screen show the note for this request? */
export async function deadlineNotesFor(ctx: Ctx, groupId: string): Promise<boolean> {
  if (!deadlineNotesAllowed(ctx.env.DEADLINE_NOTES)) return false;
  if ((ctx.req.headers.get(DEADLINE_NOTES_HEADER) ?? '').toLowerCase() === 'on') return true;
  return deadlineNotesForAll(ctx.db, groupId);
}

/** PUT /api/admin/deadline-notes-switch { on }: Settings > Feature switches > "Deadline notes". */
export async function setDeadlineNotesSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (typeof body.on !== 'boolean') throw new HttpError(400, 'invalid_on', 'on must be true or false.');
  await ctx.db.prepare(`DELETE FROM task_log WHERE ${ROW}`).bind(group.id, DEADLINE_NOTES.task).run();
  if (body.on) await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, DEADLINE_NOTES.task, ctx.nowIso).run();
  await audit(ctx.db, group.id, null, body.on ? 'deadline_notes_on' : 'deadline_notes_off', {}, ctx.nowIso);
  return { ok: true, on: body.on };
}
