// Zip 114 (🎾114.downgrade, Alex): "Downgrade to normal night", the third button of the gear sheet's "Plans changed?" row (Reschedule, Cancel).
// The tap opens this confirm, which asks the server what would happen (GET .../downgrade, read only, only on the tap: Home loads nothing new)
// and shows it in plain words before anything moves: the game it becomes, each person and their money, and that it cannot be undone. The
// site's confirm look (src/confirm-buttons.css): two equal buttons, the safe one solid green, Downgrade a red outline like Cancel tournament
// (it cannot be undone). Anything that stops it (a game still on that day, an I paid not answered) shows in red instead, Downgrade off.
import { useEffect, useState } from 'react';
import { type DowngradeRow, rowMoneyWords } from '../../../shared/tournamentDowngrade';
import { formatPrice } from '../../../shared/money';
import { formatShortDate, formatTimeRange } from '../../../shared/time';
import { api, ApiError, VIEW_ONLY_MESSAGE } from '../../lib';
import { Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './tournament-downgrade.css';

interface Quote {
  name: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  rows: DowngradeRow[];
  blockers: string[];
  quote: string;
}

const errText = (err: unknown): string =>
  err instanceof ApiError ? (err.status === 403 && /view only/i.test(err.message) ? VIEW_ONLY_MESSAGE : err.message) : 'That did not work. Try again.';

export function DowngradeConfirm({ ctx, id, open, onClose, onDone }: { ctx: AdminCtx; id: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState<Quote | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tz = ctx.d.group.timezone;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setQ(null);
    setFailed(null);
    api<Quote>('GET', `/api/admin/tournament/${id}/downgrade`).then(
      (r) => live && setQ(r),
      (err: unknown) => live && setFailed(errText(err)),
    );
    return () => {
      live = false;
    };
  }, [open, id]);

  async function go() {
    if (!q || busy) return;
    setBusy(true);
    try {
      await api('POST', `/api/admin/tournament/${id}/downgrade`, {
        quote: q.quote,
      });
      await ctx.reload();
      toast(`${q.name} is now a regular game`);
      onDone();
    } catch (err) {
      toast(errText(err), 'error');
      if (err instanceof ApiError && err.status === 409) {
        void ctx.reload();
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  const blocked = !!q && q.blockers.length > 0;
  return (
    <Sheet open={open} title="Are you sure?" onClose={onClose} className="dg-sheet">
      <div className="stack" data-dg-confirm>
        {q ? (
          <>
            <p className="dg-lead">
              {q.name} becomes a regular game:{' '}
              <b>
                {formatShortDate(q.startsAt, tz)}, {formatTimeRange(q.startsAt, q.endsAt, tz)}
              </b>
              , {formatPrice(q.priceCents)} each. Everyone coming stays in and gets a notice.
              {q.rows.some((r) => r.paidCents > 0) ? ' Ticket money comes back as credit and pays for the game.' : ''} This can’t be undone.
            </p>
            {q.rows.length > 0 && (
              <ul className="dg-rows" data-dg-rows>
                {q.rows.map((r) => (
                  <li key={r.playerId} className="dg-row" data-dg-row={r.name}>
                    <span className="dg-name">{r.name}</span>
                    <span className={r.backCents > 0 && !r.organizer ? 'dg-money dg-back' : r.oweCents > 0 ? 'dg-money dg-owe' : 'dg-money'}>
                      {rowMoneyWords(r)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {q.blockers.map((b) => (
              <p key={b} className="field-error" role="alert" data-dg-blocker>
                {b}
              </p>
            ))}
          </>
        ) : failed ? (
          <p className="field-error" role="alert" data-dg-failed>
            {failed}
          </p>
        ) : (
          <p className="dg-lead dg-wait" aria-busy="true">
            Working…
          </p>
        )}
        <div className="btn-row confirm-row">
          <button type="button" className="btn confirm-safe" onClick={onClose} disabled={busy} data-confirm-safe>
            Keep it
          </button>
          <button type="button" className="btn danger confirm-out" onClick={() => void go()} disabled={busy || !q || blocked} data-confirm-go data-dg-go>
            {busy ? 'Working…' : 'Downgrade'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
