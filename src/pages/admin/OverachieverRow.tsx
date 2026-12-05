// Zip 130 (🎾130.overachiever): the night card's last row, ORGANIZER ONLY. Folded: "Overachiever · Vic leads" and "Show" (no caret: the word
// says what a tap does, Zip 78). Off ($0 or not set): "Overachiever · Off", and open shows only the amount. Open: the award's amount (a box like the Prizes sheet's, Save; $0 or empty turns it off) and every player of the
// night, best first: the name, the points above expected per game, the games with a score; the leader marked. It follows the scores on every
// refresh (the table rides the organizer's tournament view; players never get it). The math: shared/overachiever.ts.
import { useId, useState } from 'react';
import type { AdminTournamentView } from '../../../shared/tournament';
import { avgWords } from '../../../shared/overachiever';
import { formatPrice } from '../../../shared/money';
import { api, ApiError, VIEW_ONLY_MESSAGE } from '../../lib';
import { useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './overachiever.css';

/** The night card files' own save: the call, a reload, a toast (an error's own words; a 409 reloads). */
function useSave(ctx: AdminCtx) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save(fn: () => Promise<unknown>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      await ctx.reload().catch(() => undefined);
      toast(done);
      return true;
    } catch (err) {
      toast(
        err instanceof ApiError ? (err.status === 403 && /view only/i.test(err.message) ? VIEW_ONLY_MESSAGE : err.message) : 'That did not work. Try again.',
        'error',
      );
      if (err instanceof ApiError && err.status === 409) void ctx.reload();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, save };
}

const gamesWords = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;

export function OverachieverRow({ ctx, t }: { ctx: AdminCtx; t: AdminTournamentView }) {
  const o = t.overachiever;
  const [open, setOpen] = useState(false);
  const inputId = useId();
  const [text, setText] = useState<string | null>(null);
  const { busy, save } = useSave(ctx);
  if (!o) return null;
  const leaders = o.rows.filter((r) => r.top);
  const off = o.cents <= 0;
  const line = off
    ? 'Off'
    : leaders.length === 0
      ? 'No scores yet'
      : leaders.length === 1
        ? `${leaders[0].name} leads`
        : leaders.length === 2
          ? `${leaders[0].name} and ${leaders[1].name} tied`
          : `${leaders.length} tied`;
  const typed = text ?? (off ? '' : String(o.cents / 100));
  const v = typed.trim();
  const cents = v === '' ? 0 : /^\d{1,3}$/.test(v) && Number(v) <= 200 ? Number(v) * 100 : null;
  return (
    <div className="oa" data-oa={open ? 'open' : 'closed'}>
      <button type="button" className="oa-head" aria-expanded={open} onClick={() => setOpen((x) => !x)} data-oa-toggle>
        <span className="oa-label">Overachiever</span>
        <span className="oa-line">· {line}</span>
        <span className="oa-act" aria-hidden="true">
          {open ? 'Hide' : 'Show'}
        </span>
      </button>
      {open && (
        <div className="oa-body" data-oa-body>
          <div className="oa-amount">
            <label className="oa-amount-words" htmlFor={inputId}>
              Award
            </label>
            <span className="oa-money">
              <span aria-hidden="true">$</span>
              <input
                id={inputId}
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                value={typed}
                onChange={(e) => setText(e.target.value)}
                data-oa-cents
              />
            </span>
            <button
              type="button"
              className="oa-save"
              disabled={busy || cents === null || cents === o.cents}
              onClick={async () => {
                if (cents === null) return;
                const ok = await save(
                  () =>
                    api('POST', `/api/admin/tournament/${t.id}/overachiever`, {
                      cents,
                    }),
                  cents > 0 ? `Overachiever award ${formatPrice(cents)}` : 'Overachiever award off',
                );
                if (ok) setText(null);
              }}
              data-oa-save
            >
              Save
            </button>
          </div>
          {!off && (
            <ol className="oa-list" aria-label="Overachiever, best first">
              {o.rows.map((r, i) => (
                <li key={`${i}-${r.name}`} className={r.top ? 'oa-row oa-top' : 'oa-row'} data-oa-row={r.name} data-oa-top={r.top || undefined}>
                  <span className="oa-name">
                    {r.name}
                    {r.top && <span className="oa-lead">Top</span>}
                  </span>
                  <span className="oa-avg" data-oa-avg={r.avg}>
                    {r.games ? avgWords(r.avg) : '–'}
                  </span>
                  <span className="oa-games">{gamesWords(r.games)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
