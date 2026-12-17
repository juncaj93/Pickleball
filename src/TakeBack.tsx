// Zip 167: the quiet "Didn't pay" link. A player who tapped Open Venmo (an I paid at once) and backed out can take it back for 5 minutes
// (shared/payCheck.ts takeBackUntil). The server decides when it is allowed; this only shows the link until its time, counted on the
// server's clock, and drops it by itself when the time is up (no reload needed).
import { useEffect, useState } from 'react';
import { takeBackOpen } from '../shared/payCheck';
import { serverNow } from './serverClock';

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
      Didn’t pay
    </button>
  );
}
