import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { rosterLine } from '../../../shared/guestSpot';
import { type CourtSwitch, courtSwitchOf } from '../../../shared/court';
import { countText } from '../../../shared/spots';
import { formatShortDate } from '../../../shared/time';
import { canMove } from '../../motion';
import type { AdminCtx } from '../Admin';
import { FoldedRow, OpenRow, rowCourt } from './HomeRow';
import { menuJustDismissed } from './menuDismiss';
import { circleKind, circleWords, crOn } from './CourtReserveCards';

/** Things inside a card that do their own job when tapped: a tap on them never folds the game. */
const OWN_TAP =
  'button, a, input, select, textarea, label, summary, dialog, [role="button"], [role="switch"], [role="menu"], [role="menuitem"], [role="group"], .menu-pop, [data-no-fold]';

const SWITCH_LABEL: Record<CourtSwitch, string> = {
  booked: 'Booked',
  not_booked: 'Not booked',
};

/** How the games are open or folded: the top 2 start open (round 2: this week's games), a tap flips one game. Nothing is remembered (a reload starts over). */
export function useOpenGames(openByDefault?: (id: string, index: number) => boolean): {
  isOpen: (id: string, index: number) => boolean;
  toggle: (id: string, index: number) => void;
  justToggled: string | null;
} {
  const [over, setOver] = useState<Record<string, boolean>>({});
  const [justToggled, setJust] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const startsOpen = (id: string, index: number) => (openByDefault ? openByDefault(id, index) : index < 2);
  const isOpen = (id: string, index: number) => over[id] ?? startsOpen(id, index);
  const toggle = (id: string, index: number) => {
    setOver((cur) => ({ ...cur, [id]: !(cur[id] ?? startsOpen(id, index)) }));
    setJust(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setJust(null), 220);
  };
  return { isOpen, toggle, justToggled };
}

/**
 * One game on Home, a row of its week's card (Zip 197): open or folded it is the same row, and an open one grows in place (HomeRow.tsx).
 * Tap the date box, or any empty space on the row, to open or fold it.
 */
export function HomeGame({
  ctx,
  s,
  open,
  fx,
  needsCourt,
  onToggle,
}: {
  ctx: AdminCtx;
  s: AdminSessionView;
  open: boolean;
  /** This game was just opened or folded: it fades in quickly (not with Reduce Motion). */
  fx: boolean;
  /** "Court still needs to be booked" belongs to this game (the separate alert card is gone). */
  needsCourt: boolean;
  onToggle: () => void;
}) {
  const date = formatShortDate(s.startsAt, ctx.d.group.timezone);
  // A game that opens or folds swaps one element for another; if that took the keyboard focus with it, put it on the new one.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Zip 86: only after a real tap on this game (fx): a game that opens by itself (the data arriving, a new week) never takes the focus, which
    // drew the green (light) or lime (dark) focus ring around it on Home (picture 8).
    if (!fx) return;
    const a = document.activeElement;
    if (!a || a === document.body) document.getElementById(`session-${s.id}`)?.focus({ preventScroll: true });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const slide = ctx.d.newHome === true;
  const { box, before } = useSlide(open, slide);
  const flip = () => {
    before();
    onToggle();
  };
  // The new look slides the row's height instead of fading the row in.
  const fade = fx && !slide;
  const row = open ? (
    <FoldArea onToggle={flip} className={`hv2-open${fade ? ' hv2-fx' : ''}`} data-game-open={s.id}>
      <button type="button" className="hv2-a11y" aria-expanded="true" onClick={flip}>
        Fold {date}
      </button>
      <OpenRow ctx={ctx} s={s} courtNeed={needsCourt} />
    </FoldArea>
  ) : (
    <ShortRow ctx={ctx} s={s} fx={fade} onToggle={flip} />
  );
  return slide ? (
    <div className="nh-game" ref={box}>
      {row}
    </div>
  ) : (
    row
  );
}

/** New admin Home (Zip 215): a game that opens or folds slides its height. Nothing moves with Reduce Motion or the organizer motion switch off. */
const SLIDE_MS = 220;
function useSlide(open: boolean, on: boolean) {
  const box = useRef<HTMLDivElement>(null);
  /** The height just before the tap, and (folding) a picture of the open row that stays on top while it slides shut. */
  const from = useRef<{ h: number; ghost: HTMLElement | null } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const before = () => {
    from.current = null;
    const el = box.current;
    if (!on || !el || !canMove() || typeof el.animate !== 'function') return;
    const h = el.getBoundingClientRect().height;
    stop.current?.();
    let ghost: HTMLElement | null = null;
    if (open && el.firstElementChild) {
      ghost = el.firstElementChild.cloneNode(true) as HTMLElement;
      for (const x of [ghost, ...ghost.querySelectorAll('*')]) for (const a of ['id', 'data-game-open', 'data-game-gear', 'data-r2-card']) x.removeAttribute(a);
      ghost.querySelectorAll('dialog').forEach((d) => d.remove());
      ghost.classList.add('nh-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
    }
    from.current = { h, ghost };
  };
  useLayoutEffect(() => {
    const el = box.current;
    const was = from.current;
    from.current = null;
    if (!el || !was) return;
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - was.h) < 1) return;
    if (was.ghost) el.append(was.ghost);
    el.classList.add('nh-sliding');
    const anim = el.animate([{ height: `${was.h}px` }, { height: `${to}px` }], { duration: SLIDE_MS, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const done = () => {
      stop.current = null;
      anim.onfinish = null;
      anim.cancel();
      was.ghost?.remove();
      el.classList.remove('nh-sliding');
    };
    stop.current = done;
    anim.onfinish = done;
  }, [open]);
  return { box, before };
}

/** Taps on empty space (not on a button, link or field, and not while selecting text) flip the game. */
function FoldArea({ onToggle, className, children, ...rest }: { onToggle: () => void; className: string; children: ReactNode; 'data-game-open': string }) {
  return (
    <div
      className={className}
      {...rest}
      onClick={(e: MouseEvent<HTMLDivElement>) => {
        const t = e.target as Element;
        // Pop-ups drawn elsewhere on the page still bubble here through React: only real taps inside the card count.
        if (!e.currentTarget.contains(t)) return;
        if (t.closest(OWN_TAP)) return;
        if (window.getSelection()?.toString()) return;
        // The tap that just closed the gear pop-up only closes it.
        if (menuJustDismissed()) return;
        onToggle();
      }}
    >
      {children}
    </div>
  );
}

/** The folded game: the row itself (HomeRow.tsx), one tap target. Its label says what the row shows, and the court's status in words. */
function ShortRow({ ctx, s, fx, onToggle }: { ctx: AdminCtx; s: AdminSessionView; fx: boolean; onToggle: () => void }) {
  const tz = ctx.d.group.timezone;
  const court = rowCourt(s, tz);
  const switchValue = courtSwitchOf(s);
  const canceled = s.state.flags.canceled;
  const count = rosterLine(s.roster).names.length;
  const me = ctx.d.me;
  const mine = !!me && s.roster.some((r) => r.playerId === me.id && r.status === 'confirmed');
  const cr = crOn(ctx.d);
  const circle = cr && !canceled ? circleKind(court) : null;
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggle();
    }
  };
  return (
    <div
      id={`session-${s.id}`}
      className={`hw-row hv2-short${fx ? ' hv2-fx' : ''}`}
      role="button"
      tabIndex={0}
      aria-expanded="false"
      aria-label={`${formatShortDate(s.startsAt, tz)}, ${canceled ? 'canceled' : `${countText(count, Number.POSITIVE_INFINITY)}, ${circle ? circleWords(circle, s, tz) : cr ? court.text : SWITCH_LABEL[switchValue]}`}${mine && !cr ? ", you’re in" : ''}. Open.`}
      data-session={s.id}
      data-court={court.kind}
      data-switch={switchValue}
      data-cr={cr || undefined}
      onClick={() => {
        if (window.getSelection()?.toString()) return;
        onToggle();
      }}
      onKeyDown={key}
    >
      <FoldedRow ctx={ctx} s={s} />
    </div>
  );
}
