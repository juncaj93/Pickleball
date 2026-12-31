import { useAction } from './action';
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AdminSessionView } from '../../../shared/api';
import { smsHref } from '../../../shared/messages';
import { formatShortDate } from '../../../shared/time';
import { courtStatus } from '../../../shared/court';
import { holdLive } from '../../busy';
import { api, isIOS } from '../../lib';
import { GearIcon, MessageIcon } from '../../ui';
import { canMove } from '../../motion';
import type { AdminCtx } from '../Admin';
import { confirmedReach, sessionTexts } from './textMenu';
import { noteMenuDismissed } from './menuDismiss';
import { HideConfirm } from './MoneyReworkParts';
import { canHide, openMoneyOf } from './moneyRework';
import { OPEN_MONEY_LINE } from '../../../shared/moneyRework';
import { QUICK_MIN_IN } from '../../../shared/quickTourney';
import { EditGameForm } from './onTap';
import { Setup } from './QuickTourney';
import { crOn } from './CourtReserveCards';
import { GameSheet } from './GameSheet';

/**
 * What a game's gear offers and what each thing does: the one list of rules for the pop-up below and for Zip 215's sheet of tiles
 * (GameSheet.tsx). A tap closes the menu first (the caller), then runs one of these.
 */
export function useGameActions(ctx: AdminCtx, s: AdminSessionView) {
  const tz = ctx.d.group.timezone;
  const day = formatShortDate(s.startsAt, tz);
  const items = sessionTexts(ctx.d, s, Date.parse(ctx.d.now));
  const playersReach = confirmedReach(ctx.d, s, false);
  const offerQuick = ctx.d.quickTourney === true && s.status !== 'canceled' && !s.state.flags.past && !s.finalized && s.confirmedCount >= QUICK_MIN_IN && !ctx.d.quick?.some((q) => q.sessionId === s.id);
  const canceled = s.state.flags.canceled;
  // The new layout (ADMIN_V2): take a canceled game off the player screen, or put it back. It only hides: nothing is deleted.
  const hidden = s.hiddenFromPlayers === true;
  const instantAct = useAction();
  const toggleHidden = async () => {
    return void (await instantAct.run(
        () => api('POST', `/api/admin/sessions/${s.id}/hide`, { hidden: !hidden }),
        hidden ? `${day} shows on the player screen again` : `${day} is off the player screen. Money and history are untouched.`,
        { key: `hide:${s.id}`, patch: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, hiddenFromPlayers: !hidden } : x)) }), what: hidden ? 'Show on player screen' : 'Remove from player screen' },
      ));
  };

  // Zip 121 auto-in (Alex, Dec 3; only while the CourtReserve sync is on): he is in every game by himself. His one way out of THIS game is here:
  // "I'm out, keep game" takes him off its roster only (the game and its court stay as they are; no late fee, no credit change, no Telegram). While
  // he is out, a small "Back in". Nothing about it on the card or the row. A game still to come only.
  const me = ctx.d.me;
  const autoIn = crOn(ctx.d) && !!me && !canceled && !s.state.flags.started && !s.state.flags.past && !s.finalized;
  const meIn = !!me && s.roster.some((r) => r.playerId === me.id && r.status === 'confirmed');
  const seatAct = useAction();
  // Zip 151: he is off the roster the moment he taps (as before); then the "You're out" sheet offers the two texts. Closing it without texting is fine.
  const outKeepCourt = () =>
    void seatAct
      .run(() => api('POST', `/api/admin/sessions/${s.id}/me`, { in: false, keepCourt: true }), `You’re out of ${day}. The game and the court stay as they are.`, { key: `seat:${s.id}` })
      .then((ok) => {
        if (ok) ctx.open('you_out', s.id);
      });
  const backIn = () => void seatAct.run(() => api('POST', `/api/admin/sessions/${s.id}/me`, { in: true }), `You’re back in for ${day}`, { key: `seat:${s.id}` });

  // Zip 200: the backup for a booking the calendar did not bring in. Only while this game is missing its booking (not booked, booking open,
  // still to come). The same court-status call the old Not booked | Booked control used; the save waits 5 seconds for Undo.
  const { canceled: off, started, past, bookingWindowOpen } = s.state.flags;
  const missing = !s.finalized && courtStatus({ ...s, canceled: off, started, past, bookingOpen: bookingWindowOpen }, tz).kind === 'needs';
  const bookAct = useAction();
  const markBooked = () =>
    void bookAct.run(() => api('POST', `/api/admin/sessions/${s.id}/court-status`, { status: 'booked' }), 'Court booked', {
      key: `court:${s.id}`,
      patch: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, bookingStatus: 'booked' as const } : x)) }),
      what: 'Mark booked',
      undo: true,
    });

  // Round 2 (ADMIN_R2): the holiday note's Undo lives here, not on the card.
  const undoHours = async () => {
    return void (await instantAct.run(() => api('POST', `/api/admin/sessions/${s.id}/holiday-hours`, { ok: false }), 'Undone', { key: `hours:${s.id}`, what: 'Undo hours' }));
  };

  // The Money page rework: Hide from list. A canceled game always has it (blocked while anything about its money is open); other games only
  // when they can be hidden.
  const hideRow = ctx.d.moneyRework === true && s.hiddenFromList !== true && s.hiddenFromHome !== true && (canHide(s) || canceled);
  return {
    day,
    items,
    /** Text the players: null while late fees are off (no such row then). */
    playersReach: ctx.d.lateFees === true ? playersReach : null,
    canceled,
    hidden,
    missing,
    markBooked,
    /** The organizer's own seat in this game: 'in', 'out', or null for no row. */
    seat: autoIn ? ((meIn ? 'in' : 'out') as 'in' | 'out') : null,
    seatBusy: seatAct.busy,
    outKeepCourt,
    backIn,
    offerQuick,
    hoursOk: !!s.holiday && !!s.holidayHoursOk,
    undoHours: () => void undoHours(),
    toggleHidden: () => void toggleHidden(),
    /** 'ask' asks first; 'blocked' says why not. */
    hideFromList: hideRow ? ((canHide(s) ? 'ask' : 'blocked') as 'ask' | 'blocked') : null,
    hideBlockedLine: OPEN_MONEY_LINE[openMoneyOf(s) ?? 'held'],
    /** Cancel game / Reopen game cannot be tapped. */
    cancelOff: s.state.flags.started || s.courtState === 'not_opened',
  };
}

/** Files a menu's sheets need, asked for as the gear opens. */
export function warmGameSheets(offerQuick: boolean) {
  if (offerQuick) void Setup.load().catch(() => undefined);
  void EditGameForm.load().catch(() => undefined);
}

/**
 * The gear's small pop-up, anchored next to the gear (not a full sheet):
 * Text the group, Text the players, Edit game, then Cancel game in red on its own at the bottom (Zip 87, Alex: no Players, no Add to
 * calendar; a canceled game's own rows, its Players (no paid pill on a canceled card) and Hide from list still show where they apply). Tap outside or Escape closes it; the
 * arrow keys move between rows; focus goes back to the gear on close. While
 * it is open, live refreshes wait so it never closes under a finger.
 */
export function GameMenu({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  return ctx.d.newHome ? <GameSheet ctx={ctx} s={s} /> : <GamePopup ctx={ctx} s={s} />;
}

function GamePopup({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const act = useGameActions(ctx, s);
  const { day, items, canceled, offerQuick } = act;
  const [open, setOpen] = useState(false);
  const [texts, setTexts] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  // The Money page rework: "Hide from list" asks first, and the question lives here, outside the pop-up that closes when it is picked.
  const [askHide, setAskHide] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // Where it opens: under the gear when it fits, else above it, else as a panel just above the tab bar.
  const [place, setPlace] = useState<'down' | 'up' | 'sheet'>('down');
  const gear = useRef<HTMLButtonElement>(null);
  const menuId = `menu-${s.id}`;

  // Motion: the pop-up fades out fast (about 90 ms) instead of vanishing. Its content and place are kept until then
  // (they are reset when it opens again), and it takes no taps while it fades.
  const [fading, setFading] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(fadeTimer.current), []);
  const close = (refocus = true) => {
    if (canMove() && open) {
      setFading(true);
      clearTimeout(fadeTimer.current);
      fadeTimer.current = setTimeout(() => setFading(false), 100);
    } else {
      setTexts(false);
      setOpened(null);
      setPlace('down');
    }
    setOpen(false);
    if (refocus) gear.current?.focus({ preventScroll: true });
  };
  const openMenu = () => {
    warmGameSheets(offerQuick);
    clearTimeout(fadeTimer.current);
    setFading(false);
    setTexts(false);
    setOpened(null);
    setPlace('down');
    setOpen(true);
  };

  // Measure with the pop-up drawn (hidden) under the gear, then choose. Runs again when the text list opens or the screen turns.
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const el = pop.current;
      const g = gear.current;
      if (!el || !g) return;
      const need = el.scrollHeight + 8;
      const gr = g.getBoundingClientRect();
      const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
      const vv = window.visualViewport;
      let bottom = Math.min(bar ? bar.top : Infinity, vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
      let topLimit = Math.max(document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0, vv?.offsetTop ?? 0) + 8;
      // Zip 32 (bug fix): inside a sheet (History > Sessions, a game's card) the pop-up must also stay inside that sheet, whose edge hid the top
      // of it before. If it fits neither under nor over the gear there, it becomes the panel above the tab bar (below), which scrolls.
      const dlg = g.closest('dialog');
      if (dlg) {
        const dr = dlg.getBoundingClientRect();
        const head = dlg.querySelector('.sheet-head')?.getBoundingClientRect();
        bottom = Math.min(bottom, dr.bottom - 8);
        topLimit = Math.max(topLimit, (head ? head.bottom : dr.top) + 8);
      }
      if (gr.bottom + 2 + need <= bottom) setPlace('down');
      else if (gr.top - 2 - need >= topLimit) setPlace('up');
      else setPlace('sheet');
    };
    fit();
    const onResize = () => fit();
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, [open, texts]);

  // The first row gets focus so a keyboard or screen reader lands inside the menu (again if it moved to a panel).
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const release = holdLive();
    const onDown = (e: Event) => {
      const t = e.target as Node;
      if (wrap.current && !wrap.current.contains(t) && !pop.current?.contains(t)) {
        noteMenuDismissed();
        close(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      return close();
    }
    if (e.key === 'Tab') return close(false);
    const rows = [...(pop.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      rows[(i + rows.length) % rows.length]?.focus({ preventScroll: true });
    };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(rows.length - 1);
  }

  const pick = (fn: () => void) => () => {
    close(false);
    fn();
  };
  const menu = (
    <div
      ref={pop}
      className={`menu-pop place-${place}${fading && !open ? ' m-fading' : ''}`}
      id={menuId}
      role="menu"
      aria-label={`Game menu for ${day}`}
    >
          {items.length > 0 && (
            <>
              <button role="menuitem" className="menu-row" aria-expanded={texts} onClick={() => setTexts((v) => !v)}>
                <MessageIcon />
                Text the group
              </button>
              {texts && (
                <ul className="menu-texts text-menu" aria-label="Texts">
                  {items.map((it) => {
                    const key = `${it.id}-${it.label}`;
                    return (
                      <li key={key} className="text-row" data-text={it.id}>
                        <a role="menuitem" className="text-choice" href={smsHref(it.phones.length ? it.phones : null, it.body, isIOS)} onClick={() => setOpened(key)}>
                          <span className="text-name">{it.label}</span>
                          <span className="text-who">{it.who}</span>
                        </a>
                        {it.missing.length > 0 && <div className="small missing-numbers">Missing numbers: {it.missing.join(', ')}</div>}
                        {opened === key && <div className="small muted message-ready">Message ready</div>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          {/* Zip 151: no sheet. A link that opens Messages with a BLANK text to the players confirmed in this game (confirmedReach: never the
              organizer, the waitlist, hidden players or the whole group). Still gated on LATE_FEES (ctx.d.lateFees), as before. */}
          {act.playersReach &&
            (act.playersReach.phones.length > 0 ? (
              <>
                <a role="menuitem" className="menu-row" data-players-text-menu href={smsHref(act.playersReach.phones, '', isIOS)}>
                  <MessageIcon />
                  Text the players
                </a>
                {act.playersReach.missing.length > 0 && <div className="small missing-numbers pt-note">Missing numbers: {act.playersReach.missing.join(', ')}</div>}
              </>
            ) : (
              <>
                <button role="menuitem" className="menu-row disabled" aria-disabled="true" aria-describedby={`${menuId}-players`} data-players-text-menu data-players-text-none onClick={(e) => e.preventDefault()}>
                  <MessageIcon />
                  Text the players
                </button>
                <div className="small muted pt-note" id={`${menuId}-players`}>
                  {act.playersReach.count === 0 ? 'No other players are in this game.' : 'No numbers saved for the players in this game.'}
                </div>
              </>
            ))}
          {!canceled && (
            <button role="menuitem" className="menu-row" onClick={pick(() => ctx.open('edit', s.id))}>
              <EditIcon />
              Edit game
            </button>
          )}
          {act.missing && (
            <button role="menuitem" className="menu-row" data-mark-booked onClick={pick(act.markBooked)}>
              <CheckIcon />
              Mark booked
            </button>
          )}
          {act.seat &&
            (act.seat === 'in' ? (
              <button role="menuitem" className="menu-row" data-auto-out disabled={act.seatBusy} onClick={pick(act.outKeepCourt)}>
                <OutIcon />
                I'm out, keep game
              </button>
            ) : (
              <button role="menuitem" className="menu-row menu-small" data-auto-back disabled={act.seatBusy} onClick={pick(act.backIn)}>
                <BackIcon />
                Back in
              </button>
            ))}
          {/* Zip 183 "Pickup tourney" (only while on): a fun tournament from this game, from 6 in (guests and Alex count); not while one is on. */}
          {offerQuick && (
            <button role="menuitem" className="menu-row" data-menu-quick onClick={pick(() => ctx.open('quick', s.id))}>
              <TrophyIcon />
              Pickup tourney
            </button>
          )}
          {/* Zip 87 (Alex): no Players row (the paid pill opens it) and no Add to calendar. Review fix: a canceled game has no paid pill, so
              its Players list (view only, late fees) stays reachable here. */}
          {canceled && (
            <button role="menuitem" className="menu-row" data-menu-players onClick={pick(() => ctx.open('roster', s.id))}>
              <PeopleSmallIcon />
              Players
            </button>
          )}
          {act.hoursOk && (
            <button role="menuitem" className="menu-row" data-holiday-undo onClick={pick(act.undoHours)}>
              <UndoIcon />
              Undo hours confirmed
            </button>
          )}
          {canceled && (
            <button role="menuitem" className="menu-row" data-hide-game onClick={pick(act.toggleHidden)}>
              <HideIcon />
              {act.hidden ? 'Show on player screen again' : 'Remove from player screen'}
            </button>
          )}
          {/* The Money page rework: Hide from list. It takes the game off Home and off every player screen (Zip 214); "Remove from player
              screen" above never hides it from the list. A canceled game always has the row: grayed out with one line while anything about its
              money is still open. Other games only get it when they can be hidden. */}
          {act.hideFromList && (
            act.hideFromList === 'ask' ? (
              <button role="menuitem" className="menu-row" data-hide-from-list onClick={pick(() => setAskHide(true))}>
                <HideIcon />
                Hide from list
              </button>
            ) : (
              <>
                <button role="menuitem" className="menu-row disabled" aria-disabled="true" aria-describedby={`${menuId}-money`} data-hide-from-list data-hide-blocked onClick={(e) => e.preventDefault()}>
                  <HideIcon />
                  Hide from list
                </button>
                <div className="menu-note" id={`${menuId}-money`} data-hide-blocked-note>
                  {act.hideBlockedLine}
                </div>
              </>
            )
          )}
          <button
            role="menuitem"
            className="menu-row danger"
            disabled={act.cancelOff}
            onClick={pick(() => ctx.open('cancel', s.id))}
          >
            <CancelIcon />
            {canceled ? 'Reopen game' : 'Cancel game'}
          </button>
    </div>
  );

  return (
    <div className="game-menu" ref={wrap} onKeyDown={onKeyDown}>
      <button
        ref={gear}
        className="icon-round"
        data-game-gear={s.id}
        aria-label={`Game menu for ${day}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close() : openMenu())}
      >
        <GearIcon />
      </button>
      {/* The panel goes to the body, or INTO the sheet the gear is in (the body sits under an open sheet, which is on the top layer). */}
      {(open || fading) && (place === 'sheet' ? createPortal(menu, gear.current?.closest('dialog') ?? document.body) : menu)}
      {ctx.d.moneyRework === true && <HideConfirm ctx={ctx} s={s} open={askHide} onClose={() => setAskHide(false)} />}
    </div>
  );
}

const ICON = { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export function EditIcon() {
  return (
    <svg {...ICON}>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}
/** The site's trophy (src/AlertCard.tsx), as a menu icon. */
export function TrophyIcon() {
  return (
    <svg {...ICON}>
      <path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0V4z" />
      <path d="M7.5 6H4.5a3 3 0 0 0 3 4M16.5 6h3a3 3 0 0 1-3 4M12 13.5V17M8.5 20h7M9.5 17h5" />
    </svg>
  );
}
export function PeopleSmallIcon() {
  return (
    <svg {...ICON}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <path d="M16 5.2a3.1 3.1 0 0 1 0 5.6M18 14.8c2 .7 3.2 2.4 3.2 5.2" />
    </svg>
  );
}
function HideIcon() {
  return (
    <svg {...ICON}>
      <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" />
      <path d="m4 4 16 16" />
    </svg>
  );
}
function UndoIcon() {
  return (
    <svg {...ICON}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  );
}
/** A person stepping out of a door. */
export function OutIcon() {
  return (
    <svg {...ICON}>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M9 16l-4-4 4-4" />
      <path d="M5 12h10" />
    </svg>
  );
}
/** An arrow going back in. */
export function BackIcon() {
  return (
    <svg {...ICON}>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 8l4 4-4 4" />
      <path d="M4 12h10" />
    </svg>
  );
}
export function CheckIcon() {
  return (
    <svg {...ICON}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}
export function CancelIcon() {
  return (
    <svg {...ICON}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 8 8 8" />
    </svg>
  );
}
