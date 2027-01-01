// Zip 217 (🎾217.backup): once a month the backup saves itself to Alex's Google Drive. A Google script in his own account
// (scripts/drive-backup.gs) looks once a day; while this month is not saved it asks here for the file, puts it in Drive, and only then
// says so. Home's "Monthly backup" card (server/house.ts) reads that answer: one task_log row, DRIVE_TASK, holding the month.
//
// The file is everything the site knows, phone numbers and the PIN's hash included, the same as Settings > Backup, so:
// - Its own secret, BACKUP_SECRET, in a header only (an address ends up in logs). No secret set, or a wrong one: 401 before anything is read.
// - At most PER_HOUR of each call an hour, all callers together.
import { backupReply } from './admin';
import { backupObject } from './backupData';
import type { Ctx } from './context';
import { DRIVE_TASK, monthOf, writeRow } from './house';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { claimSlot } from './rate';
import { getGroup, type GroupRow } from './repo';
import { sameSecret } from './tasks';

export const BACKUP_HEADER = 'X-Backup-Secret';
export const PER_HOUR = 10;

/** The secret first, with nothing read; then the group and a place in this hour. */
async function allowed(ctx: Ctx, kind: string): Promise<GroupRow> {
  // Pasting it into Cloudflare can bring a space or a new line along.
  const secret = (ctx.env.BACKUP_SECRET ?? '').trim();
  if (!secret || !sameSecret(ctx.req.headers.get(BACKUP_HEADER) ?? '', secret)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  // A look-only sign-in's database drops every write, the hourly count too. The script never signs in.
  if (isPretend(ctx.db)) throw new HttpError(401, 'unauthorized', 'Unauthorized.');
  const group = await getGroup(ctx.db);
  if (!group) throw new HttpError(404, 'not_found', 'Not found.');
  if (!(await claimSlot(ctx, kind, 3600_000, PER_HOUR, 'server'))) throw new HttpError(429, 'too_many', 'Too many tries. Wait an hour.');
  return group;
}

/** GET /api/cron/backup: the file Settings > Backup gives. Marks nothing. */
export async function driveBackupFile(ctx: Ctx): Promise<Response> {
  const group = await allowed(ctx, 'drive_backup');
  return backupReply(ctx, group, await backupObject(ctx.db, group.name, ctx.nowIso));
}

/** POST /api/cron/backup-saved {month: "2027-01"}: the file is in Drive. Only this month counts, so a late or odd call never hides the card wrongly. */
export async function driveBackupSaved(ctx: Ctx, body: Record<string, unknown>): Promise<{ ok: true; month: string }> {
  const group = await allowed(ctx, 'drive_saved');
  const month = monthOf(ctx.nowMs, group.timezone);
  if (body.month !== month) throw new HttpError(400, 'wrong_month', 'That is not this month.');
  await writeRow(ctx.db, group.id, DRIVE_TASK, month, ctx.nowIso);
  return { ok: true, month };
}
