import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { COURT_ROWS, courtList, courtMapLabel, courtWords, TBD_POP_MS, tbdText } from '../shared/gameDay';
import { COURT_NAME, directionsUrl } from '../shared/zip9';
import { localParts } from '../shared/time';
import type { GroupView, PlayerSessionView } from '../shared/api';
import { DirectionsArrowIcon } from './CardButtons';
import { openLayer } from './backStack';

// Zip 14, "Game day card" (GAME_DAY_CARD, shared/gameDay.ts). Display only: nothing here saves, charges or sends anything.
//  - GameDayButtons: the two equal buttons on the day of the game, "Court 3" (opens the court map) and "Directions" (Apple Maps on an
//    iPhone, Google Maps elsewhere, the one address in shared/zip9.ts). No court yet: a muted "Court TBD" that shows a small pop-up
//    under the buttons ("Alex will add it soon.") which fades by itself after about 3 seconds.
//  - CourtMap: the venue's 16 courts drawn in 3D (src/gameday.css, from the approved mock), as a small panel over the page. Players: the
//    game's court lit with the Tonight card's glow and light sweep. The organizer (Add game / Edit game): every court is a button and one
//    tap picks it; "Not set yet" clears it. Tap outside, Escape or the X closes it. A native <dialog>, so it sits above an open sheet too.

/** The Eastern date ("2026-11-10") of a moment. */
function dateKey(iso: string, tz: string): string {
  const p = localParts(Date.parse(iso), tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Preview only (GAME_DAY_TEST): the date the phone should treat as "today", the date of the next game that is still to come and not
 * canceled. Null when the test is not on (always on live: the server never sends gameDayTest there).
 */
export function gameDayTestDate(g: GroupView): string | null {
  if (g.gameDayTest !== true) return null;
  const next = g.sessions.find((s) => !s.canceled && !s.started);
  return next ? dateKey(next.startsAt, g.group.timezone) : null;
}

/**
 * Is this game shown as the game day card: the switch on, not canceled, and on today's date (or the preview test's date) until it ENDS
 * (Alex, Nov 8: Court stays on the card while the game is being played, for late arrivals). `today`: the game's Eastern date is today.
 * A game that has ended is no longer on the player screen at all (the server leaves it out).
 */
export function isGameDayCard(g: GroupView, s: PlayerSessionView, today: boolean): boolean {
  if (s.canceled) return false;
  if (today) return true;
  const test = gameDayTestDate(g);
  return test !== null && dateKey(s.startsAt, g.group.timezone) === test;
}

/** Zip 131: the small court drawn beside "Court 3" on the player's game day button (19 px). Zip 197: the organizer's Home court button too. */
export const CourtIcon = () => (
  <svg className="gd-court-ic" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icon="court">
    <rect x="1.5" y="5" width="21" height="14" rx="1.2" />
    <path d="M12 5v14M7.6 5v14M16.4 5v14M1.5 12h6.1M16.4 12h6.1" />
  </svg>
);

/** The two buttons under "You're in" on the game day card. `held`: the saved copy of the last screen, drawn but never tappable. */
export function GameDayButtons({ court, court2, organizerName, dayLabel, held }: { court: number | null; court2?: number | null; organizerName: string | null; dayLabel: string; held?: boolean }) {
  // Zip 172: a 2-court game with both numbers reads "Court 15+16" and lights both on the map; one court is exactly as before.
  const courts = courtList(court, court2);
  const [mapOpen, setMapOpen] = useState(false);
  const [pop, setPop] = useState(0);
  const courtRef = useRef<HTMLButtonElement>(null);
  const popId = useId();
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  // The pop-up goes by itself; a second tap starts it again (a new key restarts its fade).
  useEffect(() => {
    if (!pop) return undefined;
    const t = setTimeout(() => setPop(0), TBD_POP_MS);
    return () => clearTimeout(t);
  }, [pop]);
  return (
    <div className="gd-btns" data-game-day-buttons>
      {court !== null ? (
        <button
          ref={courtRef}
          type="button"
          className="gd-btn"
          data-gd-court={courts.join('+')}
          aria-haspopup="dialog"
          aria-label={courts.length > 1 ? `Courts ${courts[0]} and ${courts[1]}, show them on the court map` : `Court ${court}, show it on the court map`}
          disabled={held}
          onClick={() => setMapOpen(true)}
        >
          <CourtIcon />
          {courtWords(courts)}
        </button>
      ) : (
        <button type="button" className="gd-btn gd-tbd" data-gd-court="tbd" aria-label="Court TBD, not set yet" aria-describedby={pop ? popId : undefined} disabled={held} onClick={() => setPop((n) => n + 1)}>
          Court TBD
        </button>
      )}
      {held ? (
        // The saved copy of the last screen: drawn, never a link.
        <span className="gd-btn" aria-hidden="true">
          <DirectionsArrowIcon />
          Directions
        </span>
      ) : (
        <a className="gd-btn" href={directionsUrl(COURT_NAME, ua)} target="_blank" rel="noopener noreferrer" data-gd-directions aria-label={`Directions to the courts for ${dayLabel}`}>
          <DirectionsArrowIcon />
          Directions
        </a>
      )}
      {pop > 0 && (
        <span key={pop} id={popId} className="gd-pop" role="status" data-gd-pop>
          {tbdText(organizerName)}
        </span>
      )}
      {court !== null && <CourtMap open={mapOpen} onClose={() => setMapOpen(false)} lit={courts} anchor={courtRef} label={courtMapLabel(courts)} />}
    </div>
  );
}

const ARROW = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);

/**
 * The court map. `lit`: the court shown in green with the glow (the player's game, or the organizer's current pick); Zip 172: one or two
 * courts (a 2-court game lights both). `onPick`: the organizer's picker (every court a button, plus "Not set yet"); missing for players
 * (the map only shows). `onPickTwo` (Zip 172, a 2-court game): the picker takes TWO courts, any two: a tap on a court adds it, a tap on a
 * lit one takes it off, and the second pick sends both (lowest first). With both already lit, a tap on another court starts again from it.
 * Clear sends null.
 */
export function CourtMap({
  open,
  onClose,
  lit,
  anchor,
  label,
  onPick,
  onPickTwo,
  title,
  clearLabel = 'Not set yet',
}: {
  open: boolean;
  onClose: () => void;
  lit: number | readonly number[] | null;
  anchor?: React.RefObject<HTMLElement | null>;
  label: string;
  onPick?: (court: number | null) => void;
  onPickTwo?: (courts: [number, number] | null) => void;
  /** Zip 87 (Alex): a visible title over the map (the Home card's quick picker: "Court for Tue, Dec 8"). */
  title?: string;
  /** Zip 87: the clear button's words (the Home card's quick picker: "Clear"). */
  clearLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const litList: readonly number[] = lit === null ? [] : typeof lit === 'number' ? [lit] : lit;
  // Zip 172: the two-court picker's picks so far, starting from what is lit each time the map opens.
  const [sel, setSel] = useState<number[]>([]);
  const litKey = litList.join(',');
  useEffect(() => {
    if (open && onPickTwo) setSel(litKey ? litKey.split(',').map(Number) : []);
    // Only when it opens (or what is saved changes while it is closed): a pick in progress is never reset under the finger.
  }, [open, litKey, !!onPickTwo]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickTwo = (n: number) => {
    if (!onPickTwo) return;
    if (sel.includes(n)) return setSel(sel.filter((x) => x !== n));
    const next = sel.length >= 2 ? [n] : [...sel, n];
    if (next.length === 2) {
      const [a, b] = next[0] < next[1] ? next : [next[1], next[0]];
      setSel([a, b]);
      onPickTwo([a, b]);
      return;
    }
    setSel(next);
  };
  const picking = !!(onPick || onPickTwo);
  const shown = onPickTwo ? sel : litList;
  // Zip 77 (the 🎾75 audit): Back closes the court map instead of leaving the site (src/backStack.ts).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => (open ? openLayer(() => closeRef.current()) : undefined), [open]);
  // Opened first, then measured (a closed dialog has no height): under the button that opened it (the X needs 14 px above the panel),
  // moved up if it would run off the bottom of the screen. A screen too short for it lets the panel scroll (gameday.css).
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!open) {
      if (d.open) d.close();
      return;
    }
    if (!d.open) d.showModal();
    const h = d.offsetHeight || 300;
    const vh = window.innerHeight;
    const a = anchor?.current?.getBoundingClientRect();
    let y = a ? a.bottom + 22 : (vh - h) / 2;
    if (y + h > vh - 12) y = a ? a.top - h - 18 : vh - h - 12;
    setTop(Math.max(22, Math.min(y, vh - h - 12)));
  }, [open, anchor]);
  // A tap on the dimmed page outside the panel closes it (the dialog's own box is the panel; its backdrop is the rest).
  const outside = (e: ReactMouseEvent<HTMLDialogElement>) => {
    if (e.target !== ref.current) return;
    const r = ref.current.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
  };
  const cell = (n: number): ReactNode => {
    const on = shown.includes(n);
    const cls = `cm-cl${on ? ' me' : ''}`;
    if (picking)
      return (
        <button key={n} type="button" className={cls} data-court-cell={n} aria-pressed={on} aria-label={`Court ${n}`} onClick={() => (onPickTwo ? pickTwo(n) : onPick?.(n))}>
          {n}
        </button>
      );
    return (
      <div key={n} className={cls} data-court-cell={n}>
        {n}
      </div>
    );
  };
  return (
    <dialog
      ref={ref}
      className={`cm${picking ? ' cm-pick' : ''}`}
      aria-label={label}
      data-court-map={onPickTwo ? 'pick-two' : onPick ? 'pick' : 'view'}
      style={top !== null ? { top } : undefined}
      onClick={outside}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
    >
      {open && (
        <>
          <button type="button" className="cm-x" aria-label="Close the court map" onClick={onClose}>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
            </svg>
          </button>
          {title && <p className="cm-title">{title}</p>}
          <div className="cm-st" aria-hidden={picking ? undefined : true}>
            <div className="cm-pl">
              {COURT_ROWS.map((row) => (
                <div key={row[0]} className="cm-rw">
                  <div className="cm-pr">{row.slice(0, 2).map(cell)}</div>
                  <div className="cm-wk" />
                  <div className="cm-pr">{row.slice(2).map(cell)}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="cm-ent" aria-hidden="true">
            {ARROW}
            <span>ENTRANCE</span>
            {ARROW}
          </div>
          {picking && (
            <button
              type="button"
              className="cm-clear"
              data-court-clear
              aria-pressed={shown.length === 0}
              onClick={() => {
                if (onPickTwo) {
                  setSel([]);
                  onPickTwo(null);
                } else onPick?.(null);
              }}
            >
              {clearLabel}
            </button>
          )}
        </>
      )}
    </dialog>
  );
}

/**
 * The organizer's "Court" row on Add game and Edit game (only while "Game day card" is on): "Not set" in blue until a court is picked,
 * then "Court 3". (`stacked`, Zip 24: the Booking hours picker puts the word "Court" above the box, so inside it the word is for screen readers only.) A tap opens the court map; one tap on a court picks it, "Not set yet" clears it. Saved with the sheet's own button.
 * Zip 172: `two` (a 2-court game): the map takes two courts and the row reads "Court 15+16"; `onChange` gets both (lowest first).
 */
export function CourtRow({
  value,
  value2 = null,
  two = false,
  onChange,
  stacked,
}: {
  value: number | null;
  value2?: number | null;
  two?: boolean;
  onChange: (court: number | null, court2: number | null) => void;
  stacked?: boolean;
}) {
  // Zip 200: in the picker card a 2-court game shows two boxes, one number each; either one opens the same two-court map.
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const courts = two ? courtList(value, value2) : courtList(value);
  return (
    <>
      {stacked && two ? (
        <div className="bh-courtpair" data-court-row={courts.length ? courts.join('+') : 'unset'}>
          {[0, 1].map((i) => (
            <button key={i} ref={i === 0 ? rowRef : undefined} type="button" className="gd-court-row bh-box bh-courtbox" aria-haspopup="dialog" onClick={() => setOpen(true)}>
              <span className="sr-only">{i === 0 ? 'First court' : 'Second court'}</span>
              <span className={`gd-court-value${courts[i] === undefined ? ' unset' : ''}`}>{courts[i] ?? 'Pick'}</span>
            </button>
          ))}
        </div>
      ) : (
        <button ref={rowRef} type="button" className={stacked ? 'gd-court-row bh-box bh-courtbox' : 'gd-court-row'} data-court-row={courts.length ? courts.join('+') : 'unset'} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <span className={stacked ? 'sr-only' : 'gd-court-label'}>{two ? 'Courts' : 'Court'}</span>
          <span className={`gd-court-value${courts.length === 0 ? ' unset' : ''}`}>{courtWords(courts) ?? 'Not set'}</span>
        </button>
      )}
      <CourtMap
        open={open}
        onClose={() => setOpen(false)}
        lit={courts}
        anchor={rowRef}
        label={two ? 'Pick the 2 courts for this game' : 'Pick the court for this game'}
        {...(two
          ? {
              title: 'Pick 2 courts',
              onPickTwo: (pair: [number, number] | null) => {
                onChange(pair ? pair[0] : null, pair ? pair[1] : null);
                setOpen(false);
              },
            }
          : {
              onPick: (court: number | null) => {
                onChange(court, null);
                setOpen(false);
              },
            })}
      />
    </>
  );
}
