// Zip 167: the quiet "Didn't pay" link. A player who tapped Open Venmo (an I paid at once) and backed out can take it back for 5 minutes
// (shared/payCheck.ts takeBackUntil). The server decides when it is allowed; this only shows the link until its time, counted on the
// server's clock, and drops it by itself when the time is up (no reload needed).
import { type ReactNode, useEffect, useState } from 'react';
import { takeBackOpen } from '../shared/payCheck';
import { serverNow } from './serverClock';
import './verifying.css';

/** True until `until` (ISO, the server's clock); flips to false by itself. Missing `until`: false. */
export function useTakeBackOpen(until: string | undefined): boolean {
  const [, tick] = useState(0);
  const open = takeBackOpen(until, serverNow());
  useEffect(() => {
    if (!until || !open) return;
    const wait = Math.max(0, Date.parse(until) - serverNow()) + 50;
    const t = setTimeout(() => tick((n) => n + 1), Math.min(wait, 2_147_000_000));
    return () => clearTimeout(t);
  }, [until, open]);
  return open;
}

/** The link itself: same quiet style as the card's other links, a 44 px tap area, no confirm and no extra words. */
export function TakeBackLink({ until, onTap, disabled, className }: { until: string | undefined; onTap: () => void; disabled?: boolean; className?: string }) {
  const open = useTakeBackOpen(until);
  if (!open) return null;
  return (
    <button type="button" className={`link-btn take-back${className ? ` ${className}` : ''}`} data-take-back disabled={disabled} onClick={onTap}>
      Didn’t pay?
    </button>
  );
}

/**
 * Zip 169 (mocks 5 to 9, 12): "Verifying payment", what an unconfirmed I paid looks like on every card: a small spinning circle, the words in
 * blue, `right` (the "Didn't pay?" link, which hides itself after 5 minutes) on the same line, and "You can leave this page." under it. After
 * the 5 minutes the words stay with no link until a Venmo email matches or Alex answers. Look only: the server says when it applies.
 */
export function Verifying({ right, className }: { right?: ReactNode; className?: string }) {
  return (
    <div className={`vf${className ? ` ${className}` : ''}`} data-verifying>
      <div className="vf-row">
        <span className="vf-words" role="status">
          <span className="vf-spin" aria-hidden="true" />
          Verifying payment
        </span>
        {right && <span className="vf-right">{right}</span>}
      </div>
      <p className="vf-sub">You can leave this page.</p>
    </div>
  );
}
