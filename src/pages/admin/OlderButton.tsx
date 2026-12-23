import { useState } from 'react';
import type { AdminCtx } from '../Admin';
import { tapOlder } from './olderGames';

/** Zip 184: one more month of past games, under the list it belongs to. Nothing to show when there are none. */
export function OlderButton({ ctx }: { ctx: AdminCtx }) {
  const [busy, setBusy] = useState(false);
  if (ctx.d.history?.more !== true) return null;
  return (
    <button
      type="button"
      className="btn ghost block"
      data-older-games
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        tapOlder();
        try {
          await ctx.reload();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? 'Loading…' : 'Older'}
    </button>
  );
}

/** Where the list starts: the server's cutoff, or (a copy saved before Zip 184) everything it has. */
export const historyCutoff = (ctx: AdminCtx): number => (ctx.d.history ? Date.parse(ctx.d.history.cutoff) : 0);
