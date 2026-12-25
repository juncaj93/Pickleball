import type { Ctx } from './context';
import { ADMIN_COOKIE } from './context';
import { sha256 } from './crypto';
import { VIEW_ONLY_COOKIE_PREFIX, VIEW_ONLY_SESSION_PREFIX } from './viewOnly';

// Swap to Alex (Zip 13; simply part of the site since Zip 195): is this phone signed in as the organizer?

/**
 * Swap to Alex (SWAP_BUTTON) on a PLAYER page: is this phone signed in as the organizer with the real PIN right now? Reads the organizer's
 * own sign-in cookie the same way every organizer screen does (an unexpired admin_sessions row for this group). A phone without that cookie
 * (every player) costs no database trip and gets false. A read-only PIN helper is not the organizer here. Never signs anyone in or out.
 */
export async function organizerSignedIn(ctx: Ctx, groupId: string): Promise<boolean> {
  const token = ctx.cookies[ADMIN_COOKIE];
  if (!token || token.startsWith(VIEW_ONLY_COOKIE_PREFIX)) return false;
  const row = await ctx.db
    .prepare('SELECT id FROM admin_sessions WHERE token_hash = ? AND group_id = ? AND expires_at > ?')
    .bind(await sha256(token), groupId, ctx.realNowIso)
    .first<{ id: string }>()
    .catch(() => null);
  return !!row && !String(row.id).startsWith(VIEW_ONLY_SESSION_PREFIX);
}

/**
 * The player page's "Go to Admin" pill (SWAP_BUTTON): only for a phone signed in as the organizer. A phone with no
 * organizer cookie (every player) is answered first, with no database trip at all.
 */
export async function goToAdminFor(ctx: Ctx, groupId: string): Promise<boolean> {
  const token = ctx.cookies[ADMIN_COOKIE];
  if (!token || token.startsWith(VIEW_ONLY_COOKIE_PREFIX)) return false;
  return organizerSignedIn(ctx, groupId);
}
