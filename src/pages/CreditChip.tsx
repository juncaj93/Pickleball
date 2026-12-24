import { useEffect, useRef, useState } from 'react';
import type { CreditView } from '../../shared/api';
import { formatPrice } from '../../shared/money';
import { storageGet, storageSet } from '../lib';

// Zip 190: all timings in one place.
const CHIP_COUNT_MS = 750;
const CHIP_PULSE_MS = 600;

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const seenKey = (playerId: string) => `pb_credit_seen_${playerId}`;

/** The credit this phone last showed this player, or null if it never showed any: what tells "went up" from a normal load. */
export function seenCredit(playerId: string): number | null {
  const raw = storageGet(seenKey(playerId));
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
}

export function rememberCredit(playerId: string, cents: number) {
  storageSet(seenKey(playerId), String(cents));
}

/**
 * The round "$14 credit" button in the player's header, left of the cup and light/dark. Only their own credit, only when there is some
 * (or a cash out is waiting). Still on a normal load. It pops only when the credit is new or went up: going up counts from the old
 * number to the new one first. `startFrom` is what this phone showed before this button appeared.
 */
export function CreditChip({
  credit,
  onOpen,
  open,
  startFrom,
  leave,
  hold,
}: {
  credit: CreditView;
  onOpen: (button: HTMLButtonElement, byKeyboard: boolean) => void;
  open?: boolean;
  startFrom?: number | null;
  leave?: boolean;
  /** Zip 90 (the prize reveal): the amount to show (the balance without a prize not yet claimed); when it goes up the button counts up. */
  hold?: number;
}) {
  const target = hold ?? credit.balanceCents;
  const [from] = useState(() => (hold === undefined && startFrom != null && startFrom < target && !reducedMotion() ? startFrom : null));
  const [shown, setShown] = useState(from ?? target);
  // New credit (there was none): it pops in as it is, with the ring.
  const [fresh, setFresh] = useState(from === 0);
  const [pulse, setPulse] = useState(from === 0);
  const shownRef = useRef(from === 0 ? target : shown);
  useEffect(() => {
    if (!pulse) return undefined;
    const t = setTimeout(() => {
      setPulse(false);
      // The pop-in is over: a later rise pops like any other.
      setFresh(false);
    }, CHIP_PULSE_MS);
    return () => clearTimeout(t);
  }, [pulse]);
  useEffect(() => {
    const start = shownRef.current;
    if (start === target || reducedMotion()) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    if (target < start) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / CHIP_COUNT_MS));
      // Whole dollars all the way up (credit is in whole dollars), so it never shows cents on the way.
      const v = k < 1 ? Math.round((start + (target - start) * (1 - Math.pow(1 - k, 3))) / 100) * 100 : target;
      shownRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
      else setPulse(true);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return (
    <button
      type="button"
      className={`credit-chip${credit.pending ? ' pending' : ''}${fresh ? ' fresh' : ''}${pulse ? ' pulse' : ''}${leave ? ' m-out' : ''}`}
      data-credit-chip
      aria-label={`${formatPrice(target)} credit${credit.pending ? ', cash out requested' : ''}. Open your credit`}
      aria-haspopup="dialog"
      aria-expanded={!!open}
      // A tap from a keyboard (or a screen reader) has no click count: only then does closing give the focus back to the button.
      onClick={(e) => onOpen(e.currentTarget, e.detail === 0)}
    >
      <span className={`cc-amount${formatPrice(target).length > 3 ? ' long' : ''}`} aria-hidden="true">
        {formatPrice(shown)}
      </span>
      <span className="cc-label" aria-hidden="true">
        credit
      </span>
    </button>
  );
}
