// Zip 108 (🎾108.badges): the History tab's green number, worked out on the server in the dashboard's own shared trip (no request of its own).
import type { Ctx } from './context';
import type { ReadSpec } from './repo';
import { cleanSeen, HISTORY_BADGE_CAP, HISTORY_BADGE_SCAN, HISTORY_SEEN_PARAM } from '../shared/historyBadge';

/** The phone's last-seen time from `?seen=` on the dashboard call, or null (no count asked). */
export function seenParam(ctx: Ctx): string | null {
  return cleanSeen(ctx.url.searchParams.get(HISTORY_SEEN_PARAM));
}

/**
 * ONE read: the Activity entries newer than `seen` that the organizer did not make, counted up to HISTORY_BADGE_CAP. The rule is
 * shared/activity.ts doneByOthers, word for word: not "organizer", not "organizer as <name>", and not an entry marked {"organizer": true}
 * (the organizer's own I'm in / Out, logged under their real name). GLOB, unlike LIKE, matches capitals exactly, as the regex does.
 * Cheap: it walks idx_audit_group_time (group_id, created_at) from the newest entry back to `seen`, at most HISTORY_BADGE_SCAN rows.
 */
export const historyNewRead = (groupId: string, seen: string): ReadSpec => ({
  sql: `SELECT COUNT(*) AS n FROM (
          SELECT 1 FROM (
            SELECT actor_label, details_json FROM admin_audit_log WHERE group_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ${HISTORY_BADGE_SCAN}
          )
          WHERE actor_label <> 'organizer' AND actor_label NOT GLOB 'organizer as ?*'
            AND (CASE WHEN json_valid(details_json) THEN json_type(details_json, '$.organizer') END) IS NOT 'true'
          LIMIT ${HISTORY_BADGE_CAP}
        )`,
  values: [groupId, seen],
});

/** The count (0 to HISTORY_BADGE_CAP), answered from the shared trip when the read rode it. */
export async function historyNewCount(ctx: Ctx, groupId: string, seen: string): Promise<number> {
  const r = historyNewRead(groupId, seen);
  const row = await ctx.db.prepare(r.sql).bind(...r.values).first<{ n: number }>();
  return Math.min(HISTORY_BADGE_CAP, Math.max(0, Number(row?.n ?? 0)));
}
