import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';

// Zip 166: the round exit button at the top right of a player game card's "You're in" line, and the small popup it opens in place
// ("Drop out of game?", an X, and one red Yes). It replaces the Drop out text link and the centered dialog for that tap.
// Display only: what Yes does (the 5-second Undo hold, the money checks, "This just changed") is the card's own drop flow.

/** The logout icon: a door frame with an arrow leaving it. */
const ExitIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 4H5.5v16H10M10 12h10.5M17 8.2l3.8 3.8-3.8 3.8" />
  </svg>
);

export function ExitButton({
  open,
  busy,
  body,
  onOpen,
  onClose,
  onYes,
}: {
  open: boolean;
  busy?: boolean;
  /** The one short gray line under the title (the money sentence). Missing: just the title, the X and Yes. */
  body?: ReactNode;
  onOpen: () => void;
  onClose: () => void;
  onYes: () => void;
}) {
  const wrap = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // The card draws again on every live update: the listeners below must not be set up again (and focus must not jump back) each time.
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  // Closes with a tap anywhere outside the popup (the button itself toggles) and with Escape.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (pop.current?.contains(t) || btn.current?.contains(t))) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    pop.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  return (
    <span className="xb-wrap" ref={wrap}>
      <button
        type="button"
        ref={btn}
        className="xb-btn"
        data-exit
        aria-label="Drop out"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={busy && !open}
        onClick={() => (open ? onClose() : onOpen())}
      >
        <ExitIcon />
      </button>
      {open && (
        <div className="xb-pop" ref={pop} role="dialog" aria-labelledby={titleId} tabIndex={-1} data-exit-pop>
          <div className="xb-head">
            <strong className="xb-title" id={titleId}>
              Drop out of game?
            </strong>
            <button
              type="button"
              className="xb-x"
              aria-label="Close"
              data-exit-close
              onClick={() => {
                onClose();
                btn.current?.focus();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
          </div>
          {body && (
            <p className="xb-note" data-exit-note>
              {body}
            </p>
          )}
          <button type="button" className="xb-yes" data-exit-yes disabled={busy} onClick={onYes}>
            Yes
          </button>
        </div>
      )}
    </span>
  );
}
