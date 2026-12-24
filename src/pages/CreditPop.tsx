// Zip 190: the small pop-up under the header's credit button. Its own small file, fetched on the first tap.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CreditView } from '../../shared/api';
import { formatPrice } from '../../shared/money';
import { openLayer } from '../backStack';
import { settleHolds } from '../hold';
import { api, ApiError, isDemo } from '../lib';
import { useToast } from '../ui';
import '../credit-pop.css';

/** The pop-up's right edge sits this far right of the button's middle (picture 1); it never leaves the screen. */
const PAST_BUTTON = 111;
const EDGE = 8;

export default function CreditPop({
  anchor,
  byKeyboard,
  credit,
  shownCents,
  organizerName,
  onClose,
  onChanged,
}: {
  anchor: HTMLElement;
  byKeyboard: boolean;
  credit: CreditView;
  /** The amount the header's button says. */
  shownCents: number;
  organizerName: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; left: number; point: number; room: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // Set at once (state waits for a redraw), so a quick second tap is ignored instead of flashing an error.
  const working = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pending = !!credit.pending;
  // One tap asks for all of the usable credit (whole dollars, the server's rule), and never more than the amount on screen: a prize
  // not yet revealed stays out of it.
  const ask = Math.floor(Math.min(credit.usableCents, shownCents) / 100) * 100;

  useLayoutEffect(() => {
    const place = () => {
      const b = anchor.getBoundingClientRect();
      const width = box.current?.offsetWidth ?? 0;
      const screen = document.documentElement.clientWidth;
      // The circle sits at the right of the 44px tap area.
      const middle = b.right - 18;
      const left = Math.max(EDGE, Math.min(middle + PAST_BUTTON, screen - EDGE) - width);
      setAt({ top: b.bottom + window.scrollY + 11, left: left + window.scrollX, point: middle - left, room: Math.max(80, window.innerHeight - b.bottom - 11 - 8 - 30) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, pending, error]);

  useEffect(() => openLayer(() => closeRef.current()), []);
  // Focus once it has its place: a hidden box cannot take it.
  const placed = at !== null;
  useEffect(() => {
    if (placed) box.current?.focus({ preventScroll: true });
  }, [placed]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      // Tab past the last button (or back past the pop-up) closes it, so the focus never wanders under it.
      if (e.key === 'Tab') {
        const stops = box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const edge = e.shiftKey ? (document.activeElement === box.current ? box.current : stops?.[0]) : (stops?.[stops.length - 1] ?? box.current);
        if (document.activeElement === edge) {
          e.preventDefault();
          closeRef.current();
        }
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      if (byKeyboard && anchor.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor, byKeyboard]);

  async function run(fn: () => Promise<unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      // A drop still waiting for Undo goes first: the credit it gives back (already drawn here) must be on the server.
      await settleHolds();
      await fn();
      await onChanged();
    } catch (err) {
      if (isDemo(err)) toast(err.message);
      else setError(err instanceof ApiError ? err.message : 'That did not work. Try again.');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return createPortal(
    <>
      {/* A tap anywhere else (the button too) closes the pop-up and does nothing more, so nothing under it is tapped by accident. */}
      <div className="credit-pop-out" data-credit-pop-out onClick={onClose} />
      <div
        ref={box}
        className={`credit-pop${pending ? ' waiting' : ''}`}
        role="dialog"
        aria-label="Your credit"
        tabIndex={-1}
        data-credit-pop
        style={at ? { top: at.top, left: at.left } : { top: 0, left: 0, visibility: 'hidden' }}
      >
        <span className="credit-pop-point" aria-hidden="true" style={{ left: at?.point ?? 0 }} />
        {/* Big text on a very short screen: the words scroll inside the box. */}
        <div className="credit-pop-body" style={{ maxHeight: at?.room }}>
          {pending ? (
            <>
              <p className="credit-pop-wait" data-refund-pending>
                {organizerName} has your cash out request
              </p>
              <button type="button" className="credit-pop-btn" data-cancel-request disabled={busy} onClick={() => void run(() => api('POST', '/api/me/refund-request/cancel', {}))}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <p className="credit-pop-title" data-credit-balance>
                Your credit: {formatPrice(shownCents)}
              </p>
              <p className="credit-pop-sub">Goes toward any game / tournament</p>
              {ask > 0 && (
                <button type="button" className="credit-pop-btn" data-request-refund disabled={busy} onClick={() => void run(() => api('POST', '/api/me/refund-request', { cents: ask }))}>
                  Request cash out
                </button>
              )}
            </>
          )}
          {error && (
            <p className="credit-pop-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
