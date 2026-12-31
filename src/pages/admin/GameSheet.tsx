import { type ReactNode, useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { smsHref } from '../../../shared/messages';
import { CANCEL_NOTE_MAX } from '../../../shared/newHome';
import { api, isIOS } from '../../lib';
import { GearIcon, Sheet } from '../../ui';
import type { AdminCtx } from '../Admin';
import { useAction } from './action';
import { BackIcon, CancelIcon, CheckIcon, EditIcon, OutIcon, PeopleSmallIcon, TrophyIcon, useGameActions, warmGameSheets } from './GameMenu';
import { missingLine, sheetTitle } from './gameSheetWords';
import { HideConfirm } from './MoneyReworkParts';

// Zip 215 "New admin Home" (Alex's pictures 2 to 4): the gear opens a sheet from the bottom, with everything as tiles, two across. What shows
// and what each one does is GameMenu.tsx's useGameActions, the same list the old pop-up uses. Looks: src/new-home.css.

type Tone = 'group' | 'edit' | 'players' | 'out' | 'plain' | 'eye' | 'list';

interface Tile {
  key: string;
  tone: Tone;
  icon: ReactNode;
  label: string;
  /** A small gray line under the label. */
  line?: string | null;
  /** Dimmed: it stays in its place and does nothing. */
  off?: boolean;
  busy?: boolean;
  href?: string;
  expanded?: boolean;
  onClick?: () => void;
  /** Marks for tests. */
  mark: string;
}

/** A canceled game whose reason is shown, so it can be edited. */
export const hasCancelNote = (s: AdminSessionView) => s.state.flags.canceled && s.courtState !== 'not_opened';

export function GameSheet({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const act = useGameActions(ctx, s);
  const { day, canceled, playersReach } = act;
  const [open, setOpen] = useState(false);
  const [texts, setTexts] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  // These two live outside the sheet, which closes when they are picked.
  const [askHide, setAskHide] = useState(false);
  const [note, setNote] = useState(false);
  const close = () => setOpen(false);
  const pick = (fn: () => void) => () => {
    close();
    fn();
  };

  const tiles: Tile[] = [];
  if (act.items.length > 0) tiles.push({ key: 'group', tone: 'group', icon: <ChatsIcon />, label: 'Text the group', expanded: texts, onClick: () => setTexts((v) => !v), mark: 'group' });
  if (playersReach) {
    const none = playersReach.phones.length === 0;
    tiles.push({
      key: 'players',
      tone: 'players',
      icon: <PeopleSmallIcon />,
      label: 'Text the players',
      line: missingLine(playersReach.missing),
      ...(none ? { off: true } : { href: smsHref(playersReach.phones, '', isIOS) }),
      mark: 'text-players',
    });
  }
  if (act.seat === 'in') tiles.push({ key: 'seat', tone: 'out', icon: <OutIcon />, label: "I'm out, keep game", busy: act.seatBusy, onClick: pick(act.outKeepCourt), mark: 'out' });
  if (act.seat === 'out') tiles.push({ key: 'seat', tone: 'out', icon: <BackIcon />, label: 'Put me back in', busy: act.seatBusy, onClick: pick(act.backIn), mark: 'back' });
  if (canceled) tiles.push({ key: 'roster', tone: 'out', icon: <PeopleSmallIcon />, label: 'Players', onClick: pick(() => ctx.open('roster', s.id)), mark: 'roster' });
  if (act.missing) tiles.push({ key: 'booked', tone: 'plain', icon: <CheckIcon />, label: 'Mark booked', onClick: pick(act.markBooked), mark: 'booked' });
  if (act.offerQuick) tiles.push({ key: 'quick', tone: 'plain', icon: <TrophyIcon />, label: 'Pickup tourney', onClick: pick(() => ctx.open('quick', s.id)), mark: 'quick' });
  if (canceled && act.hoursOk) tiles.push({ key: 'hours', tone: 'plain', icon: <UndoArrowIcon />, label: 'Undo hours', onClick: pick(act.undoHours), mark: 'undo-hours' });
  if (canceled) tiles.push({ key: 'eye', tone: 'eye', icon: <EyeTileIcon off={!act.hidden} />, label: act.hidden ? 'Show to players' : 'Hide from players', onClick: pick(act.toggleHidden), mark: act.hidden ? 'show' : 'hide' });
  if (act.hideFromList)
    tiles.push({
      key: 'list',
      tone: 'list',
      icon: <BoxIcon />,
      label: 'Hide from list',
      ...(act.hideFromList === 'ask' ? { onClick: pick(() => setAskHide(true)) } : { off: true, line: act.hideBlockedLine }),
      mark: 'hide-list',
    });
  // Edit is always the top right tile. A canceled game edits its cancel note; "Court didn't open" shows no reason anywhere, so it has none to edit.
  // (The same rule as the card's "Edit note" button: hasCancelNote.)
  const edit: Tile | null = !canceled
    ? { key: 'edit', tone: 'edit', icon: <EditIcon />, label: 'Edit game', onClick: pick(() => ctx.open('edit', s.id)), mark: 'edit' }
    : hasCancelNote(s)
      ? { key: 'edit', tone: 'edit', icon: <EditIcon />, label: 'Edit cancel note', onClick: pick(() => setNote(true)), mark: 'cancel-note' }
      : null;
  if (edit) tiles.splice(1, 0, edit);

  return (
    <div className="game-menu">
      <button
        type="button"
        className="icon-round"
        data-game-gear={s.id}
        aria-label={`Game menu for ${day}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          warmGameSheets(act.offerQuick);
          setTexts(false);
          setOpened(null);
          setOpen(true);
        }}
      >
        <GearIcon />
      </button>
      <Sheet open={open} title={sheetTitle(s.startsAt, ctx.d.group.timezone, Date.parse(ctx.d.now))} titleSr="Game menu," onClose={close} className="gm-sheet" hideClose calmFocus>
        <div className="gm" data-game-sheet={s.id}>
          <div className="gm-tiles">
            {tiles.map((t) => (
              <TileButton key={t.key} t={t} />
            ))}
          </div>
          {texts && act.items.length > 0 && (
            <ul className="gm-texts" aria-label="Texts">
              {act.items.map((it) => {
                const key = `${it.id}-${it.label}`;
                return (
                  <li key={key} data-text={it.id}>
                    <a className="gm-text" href={smsHref(it.phones.length ? it.phones : null, it.body, isIOS)} onClick={() => setOpened(key)}>
                      <span className="gm-text-name">{it.label}</span>
                      <span className="gm-text-who">{it.who}</span>
                      {opened === key && <span className="gm-text-who gm-ready">Message ready</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
          {/* The bottom row: a rare action (small) to the left of the red button, which narrows to fit it. */}
          <div className="gm-foot">
            {!canceled && act.hoursOk && (
              <button type="button" className="gm-small" data-gm="undo-hours" onClick={pick(act.undoHours)}>
                <UndoArrowIcon />
                <span>Undo hours</span>
              </button>
            )}
            <button type="button" className="gm-red" data-gm={canceled ? 'reopen' : 'cancel'} disabled={act.cancelOff} onClick={pick(() => ctx.open('cancel', s.id))}>
              <CancelIcon />
              <span>{canceled ? 'Reopen game' : 'Cancel game'}</span>
            </button>
          </div>
          <button type="button" className="gm-x" onClick={close}>
            Close
          </button>
        </div>
      </Sheet>
      {canceled && <CancelNote s={s} open={note} onClose={() => setNote(false)} />}
      {ctx.d.moneyRework === true && <HideConfirm ctx={ctx} s={s} open={askHide} onClose={() => setAskHide(false)} />}
    </div>
  );
}

function TileButton({ t }: { t: Tile }) {
  const inside = (
    <>
      <span className="gm-ico">{t.icon}</span>
      <span className="gm-words">
        <span className="gm-label">{t.label}</span>
        {t.line && (
          <span className="gm-line" data-gm-line>
            {t.line}
          </span>
        )}
      </span>
    </>
  );
  const common = { className: `gm-tile gm-${t.tone}`, 'data-gm': t.mark } as const;
  if (t.href) {
    return (
      <a {...common} href={t.href}>
        {inside}
      </a>
    );
  }
  return (
    <button type="button" {...common} disabled={t.busy} aria-disabled={t.off || undefined} aria-expanded={t.expanded} onClick={t.off ? undefined : t.onClick}>
      {inside}
    </button>
  );
}

/** The reason as the server keeps it (server/validate.ts cancelReason): spaces tidied, 40 letters at most, nothing left = none. */
const tidyNote = (text: string): string | null => Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, CANCEL_NOTE_MAX).join('').trim() || null;

/**
 * "Edit cancel note": one box and Save, near the top of the screen so a phone's keyboard never covers it. Only this game's reason changes.
 * Opened from the menu's tile and from a canceled game's "Edit note" button (HomeRow.tsx).
 */
export function CancelNote({ s, open, onClose }: { s: AdminSessionView; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Cancel note" onClose={onClose} className="cn-sheet" hideClose>
      <CancelNoteForm s={s} onDone={onClose} />
    </Sheet>
  );
}
function CancelNoteForm({ s, onDone }: { s: AdminSessionView; onDone: () => void }) {
  const was = s.cancelReason ?? null;
  const [text, setText] = useState(was ?? '');
  const save = useAction();
  return (
    <form
      data-cancel-note-form
      onSubmit={(e) => {
        e.preventDefault();
        const reason = tidyNote(text);
        onDone();
        if (reason === was) return;
        void save.run(() => api('PUT', `/api/admin/sessions/${s.id}/cancel-note`, { reason }), 'Cancel note saved', {
          key: `note:${s.id}`,
          patch: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, cancelReason: reason } : x)) }),
          what: 'Cancel note',
        });
      }}
    >
      <input type="text" className="cn-box" aria-label="Cancel note" value={text} maxLength={CANCEL_NOTE_MAX} onChange={(e) => setText(e.target.value)} placeholder="Thanksgiving" autoComplete="off" enterKeyHint="done" />
      <button type="submit" className="btn cn-save">
        Save
      </button>
    </form>
  );
}

const ICON = { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

/** Two speech bubbles: the whole group. */
function ChatsIcon() {
  return (
    <svg {...ICON}>
      <path d="M3.5 4h10.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H7.5L4 15.5V13h-.5A1.5 1.5 0 0 1 2 11.5v-6A1.5 1.5 0 0 1 3.5 4z" />
      <path d="M19 8.5h1.5A1.5 1.5 0 0 1 22 10v6.5a1.5 1.5 0 0 1-1.5 1.5H20v2.5L16.5 18H11a1.5 1.5 0 0 1-1.5-1.5V16" />
    </svg>
  );
}
function UndoArrowIcon() {
  return (
    <svg {...ICON}>
      <path d="M9 7 4 12l5 5" />
      <path d="M4 12h11a5 5 0 0 1 0 10h-1" />
    </svg>
  );
}
/** An open eye (Show to players), or with a line through it (Hide from players). */
function EyeTileIcon({ off }: { off: boolean }) {
  return (
    <svg {...ICON} data-eye={off ? 'off' : 'open'}>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="m4 4 16 16" />}
    </svg>
  );
}
function BoxIcon() {
  return (
    <svg {...ICON}>
      <path d="M3 4h18v5H3z" />
      <path d="M5 9v11h14V9M10 13h4" />
    </svg>
  );
}
