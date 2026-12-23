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
 * A double tap counts once, as History shows it (shared/activity.ts cleanActivity): an entry with a twin up to a minute NEWER (same hands,
 * action, game and details) is skipped, so only the newest of the pair counts. This can skip a little more than History does (a chain of
 * three taps 40 seconds apart counts 1 here, 2 in History) and never less, so the badge never reads higher than the green rows. Auto
 * credit at sign-up is not counted: History folds it into the sign-up line (Zip 184, shared/activity.ts foldAutoCredit). History's
 * other hidden kind, a move that changed nothing, is always the organizer's own (roster_*) and so never counted anyway.
 * Cheap: it walks idx_audit_group_time (group_id, created_at) from the newest entry back to `seen`, at most HISTORY_BADGE_SCAN rows.
 */
export const historyNewRead = (groupId: string, seen: string): ReadSpec => ({
  sql: `SELECT COUNT(*) AS n FROM (
          SELECT 1 FROM (
            SELECT id, group_id, session_id, actor_label, action, details_json, created_at FROM admin_audit_log
            WHERE group_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ${HISTORY_BADGE_SCAN}
          ) a
          WHERE a.actor_label <> 'organizer' AND a.actor_label NOT GLOB 'organizer as ?*'
            AND (CASE WHEN json_valid(a.details_json) THEN json_type(a.details_json, '$.organizer') END) IS NOT 'true'
            AND NOT (a.action = 'credit_used' AND (CASE WHEN json_valid(a.details_json) THEN json_type(a.details_json, '$.auto') END) IS 'true')
            AND NOT EXISTS (
              SELECT 1 FROM admin_audit_log b
              WHERE b.group_id = a.group_id
                AND b.created_at >= a.created_at AND b.created_at <= strftime('%Y-%m-%dT%H:%M:%fZ', a.created_at, '+60 seconds')
                AND (b.created_at > a.created_at OR b.id > a.id)
                AND b.actor_label = a.actor_label AND b.action = a.action AND b.session_id IS a.session_id AND b.details_json = a.details_json
            )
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
