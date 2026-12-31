import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { type CourtSwitch as CourtSwitchValue, courtStatus, courtSwitchOf } from '../../../shared/court';
import { rosterLine } from '../../../shared/guestSpot';
import { cancelByNeeded } from '../../../shared/newHome';
import { COURTRESERVE_BOOKING_URL } from '../../../shared/settings';
import { MAX_PLAYERS_LIMIT, MIN_PLAYERS } from '../../../shared/spots';
import { cancelByShows, cardTime, formatMonthDay, formatShortDate, formatTime, localParts } from '../../../shared/time';
import { ballStep, opensDate, paidSlash } from '../../crBadge';
import { CourtIcon } from '../../GameDay';
import { useNow } from '../../lib';
import { RollText, useJustChanged, useLiveChanged } from '../../motion';
import { NamesLine, SpotDots } from '../../ui';
import { adminTileDay } from '../../zip7';
import { DateTile } from '../PlayerHome';
import type { AdminCtx } from '../Admin';
import { cancelByFoot, ConfirmLine, CourtButton, DirectionsButton, HolidayTab, holidayTagOf, InOut, StatusButton } from './CardR2';
import { crOn } from './CourtReserveCards';
import { EditIcon, GameMenu, PeopleSmallIcon } from './GameMenu';
import { CancelNote, hasCancelNote } from './GameSheet';
import { courtLine, ShortPanel } from './Sessions';
import { shortGameLine } from './ShortGame';
import { isPlayed, lateDropsAll } from './todo';
import '../../home-week.css';
import '../../new-home.css';

// Zip 197 (Alex's pictures, Dec 25): one row of a week card on the organizer's Home. The folded and the open game are the SAME row: the date
// box, the time, the balls under it, the names, then the note. An open game only adds: the court, money and gear buttons beside the time and
// balls, and its own lines (late drop, cancel by, confirm, holiday, short on players) under the names. No badge, no length, no "2 courts" line.

/** The court's status for a row, with a canceled game's reason in its words. */
export function rowCourt(s: AdminSessionView, tz: string) {
  const court = courtStatus({ ...s, canceled: s.state.flags.canceled, started: s.state.flags.started, past: s.state.flags.past, bookingOpen: s.state.flags.bookingWindowOpen }, tz);
  if (s.state.flags.canceled && s.cancelReason && s.courtState !== 'not_opened') court.text = `Canceled - ${s.cancelReason}`;
  return court;
}

/** The date box, 58 px. */
function RowTile({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  return (
    <div className="hw-date">
      <DateTile iso={s.startsAt} tz={ctx.d.group.timezone} day={adminTileDay(ctx.d, s)} />
    </div>
  );
}

/** The time, and the balls under it (a canceled game: "Canceled" and its reason instead). */
function RowWhen({ ctx, s, names }: { ctx: AdminCtx; s: AdminSessionView; names: string[] }) {
  const start = cardTime(s.startsAt, s.endsAt, ctx.d.group.timezone).start;
  const fade = useJustChanged(start, 300);
  const n = Math.max(MIN_PLAYERS, names.length);
  return (
    <div className="hw-when">
      <div className={`hw-time${fade ? ' m-time-fade' : ''}`} data-card-time>
        {start}
      </div>
      {s.state.flags.canceled ? (
        <RowStatus ctx={ctx} s={s} />
      ) : (
        <span className={`cl-balls hw-balls${n > MIN_PLAYERS ? ' hw-stack' : ''}`} style={{ '--n': n, '--hw-step': `${ballStep(n)}px` } as CSSProperties}>
          <SpotDots names={names} oneRow />
        </span>
      )}
    </div>
  );
}

/** "Canceled - Snow", or a started game's line. */
function RowStatus({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  return <div className="court-line top-line hw-line">{courtLine(rowCourt(s, ctx.d.group.timezone))}</div>;
}

/** The game's note. New admin Home (Zip 215): a small speech bubble with its icon. */
function GameNote({ ctx, note }: { ctx: AdminCtx; note: string }) {
  if (!ctx.d.newHome) {
    return (
      <div className="hw-note" data-game-note>
        {note}
      </div>
    );
  }
  return (
    <div className="hw-note nh-note" data-game-note>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5h16v11H10l-5 4v-4H4z" />
      </svg>
      <span>{note}</span>
    </div>
  );
}

/** The lines both rows share: the note and the short game's price line. `noteUp`: the note is beside the holiday tag instead. */
function RowLines({ ctx, s, noteUp }: { ctx: AdminCtx; s: AdminSessionView; noteUp?: boolean }) {
  const short = s.state.flags.canceled ? null : shortGameLine(ctx, s);
  return (
    <>
      {s.note && !noteUp && <GameNote ctx={ctx} note={s.note} />}
      {short && (
        <div className="hw-note" data-short-tag>
          {short}
        </div>
      )}
    </>
  );
}

/** What a folded row shows (its wrapper, the tap and the words it reads out are in HomeV2.tsx). */
export function FoldedRow({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const { names, guestAt } = rosterLine(s.roster);
  const canceled = s.state.flags.canceled;
  return (
    <>
      <RowTile ctx={ctx} s={s} />
      <div className="hw-main">
        <div className="hw-head">
          <RowWhen ctx={ctx} s={s} names={names} />
        </div>
        {/* Names on every row, booking open or not (Zip 198); the row's spoken label says when booking opens (HomeV2.tsx). */}
        {!canceled && <RowNames ctx={ctx} names={names} {...(guestAt ? { guestAt } : {})} />}
        <RowLines ctx={ctx} s={s} />
      </div>
    </>
  );
}

/**
 * The names, and on an open game the confirmed holiday's grey tag at the right end of their line (Zip 200). `names` null: the tag alone.
 * Zip 203: when the tag does not fit beside the names, the game's note sits left of it on the next line (`onBeside` takes it from RowLines).
 */
function RowNames({ ctx, names, guestAt, tag, note, beside, onBeside }: { ctx: AdminCtx; names: string[] | null; guestAt?: boolean[]; tag?: string | null; note?: string | null; beside?: boolean; onBeside?: (v: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const both = !!tag && !!note;
  // Measured before the screen is painted, and again when the width or the text size changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !onBeside) return undefined;
    const tagEl = el.querySelector<HTMLElement>(':scope > .hw-tag');
    if (!both || !tagEl) {
      onBeside(false);
      return undefined;
    }
    const measure = () => {
      const line = el.querySelector<HTMLElement>(':scope > [data-hw-who]');
      if (!line) return onBeside(true);
      // The names' width on one line, whatever the row looks like right now.
      const was = line.style.cssText;
      line.style.cssText = 'flex: 0 0 auto; width: max-content';
      const need = line.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap || '0') + tagEl.getBoundingClientRect().width;
      line.style.cssText = was;
      onBeside(need > el.getBoundingClientRect().width + 0.5);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => requestAnimationFrame(measure));
    ro.observe(el);
    ro.observe(tagEl);
    let live = true;
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [both, tag, names?.join('|'), onBeside]);
  return (
    <div className={`hw-names${beside ? ' hw-beside' : ''}`} ref={box}>
      {names === null ? null : (
        <div data-hw-who>
          {names.length === 0 ? <span className="hw-note">Nobody in yet</span> : <NamesLine names={names} everyone={ctx.d.players.map((p) => p.name)} icon {...(guestAt ? { guestAt } : {})} />}
        </div>
      )}
      {beside && note && <GameNote ctx={ctx} note={note} />}
      {tag && (
        <span className="hw-tag" data-holiday="confirmed">
          {tag}
          <span className="sr-only">, venue hours confirmed</span>
        </span>
      )}
    </div>
  );
}

/** The open game: the same row with its buttons and its own lines. Same data, same taps and same rules as the card it replaces. */
export function OpenRow({ ctx, s, courtNeed }: { ctx: AdminCtx; s: AdminSessionView; courtNeed?: boolean }) {
  const tz = ctx.d.group.timezone;
  const now = useNow();
  const { canceled, started, past } = s.state.flags;
  const live = !canceled && !started;
  const court = rowCourt(s, tz);
  // With the CourtReserve sync off, the status button and the organizer's own seat answer the tap at once: what was just tapped, until the
  // server's answer is drawn (StatusButton, InOut).
  const cr = crOn(ctx.d);
  const [picked, setPicked] = useState<CourtSwitchValue | null>(null);
  const switchValue = picked ?? courtSwitchOf(s);
  const [seat, setSeat] = useState<boolean | null>(null);
  const [noteBeside, setNoteBeside] = useState(false);
  const me = ctx.d.me;
  const mineRow = me ? s.roster.find((r) => r.playerId === me.id && r.status === 'confirmed') : undefined;
  // Zip 42 "Guest spot": each guest right after its host (rosterLine gives the plain names when there is no guest).
  let { names, guestAt } = rosterLine(s.roster);
  if (seat !== null && me) {
    if (seat && !mineRow) {
      // Joining: the last spot after everyone (no cap, no waitlist). At the database's 12 the server says no: nothing is drawn ahead of that answer.
      if (names.length < MAX_PLAYERS_LIMIT) {
        names = [...names, me.name];
        if (guestAt) guestAt = [...guestAt, false];
      }
    } else if (!seat && mineRow) ({ names, guestAt } = rosterLine(s.roster, me.id));
  }
  const showSwitch = !canceled && !past && !started;
  const blinkWho = useLiveChanged(s.roster.filter((r) => r.status === 'confirmed' || r.status === 'waitlisted').map((r) => `${r.playerId}:${r.status}`).join(','));
  const blinkPaid = useLiveChanged(s.paidCount);
  const needsBook = cr ? court.kind === 'needs' && !canceled : !!courtNeed && !canceled;
  const opens = cr && court.kind === 'later' && !canceled;
  const dayNum = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const today = dayNum(now);
  const gameDay = dayNum(Date.parse(s.startsAt));
  const inCount = s.payableCount;
  // Zip 29: everyone who is in has paid, or somebody still owes. Nobody in yet: plain.
  const paidState = inCount > 0 ? (s.paidCount >= inCount ? 'all' : 'owed') : 'none';
  // Zip 158: amber on the game's own date (Eastern) while it has not ended and somebody confirmed still owes.
  const gameDayOwed = paidState === 'owed' && !canceled && !isPlayed(s) && gameDay === today && !(now >= Date.parse(s.endsAt));
  const meIn = seat !== null ? seat : mineRow?.status === 'confirmed';
  // Zip 86: the court-cancel deadline, on the day it falls (and before it passes). Zip 207 fixes: one before 7:00 AM, the day before too ("Thu 2:00 AM").
  const cancelBy = live ? cancelByFoot(s.startsAt, now, tz) : null;
  // Zip 216, new admin Home only: not once enough people are in (the names the card shows); it comes back if they drop.
  const cancelToday = !!cancelBy && cancelByShows(s.startsAt, now, tz) && (ctx.d.newHome !== true || cancelByNeeded(names.length, s.courts));
  const dayLabel = formatShortDate(s.startsAt, tz);
  const late = lateDropsAll(s);
  const tag = holidayTagOf(ctx, s);
  // New admin Home (Zip 215): the same buttons, on their own gray row under the game. A canceled game has the same row (Zip 216):
  // Edit note, Players and the gear.
  const bar = ctx.d.newHome === true;
  const [editNote, setEditNote] = useState(false);
  const btns = (
    <div className={bar ? 'hw-btns nh-bar' : 'hw-btns'}>
      {bar && canceled && (
        <>
          {hasCancelNote(s) && (
            <button type="button" className="hw-btn nh-plain" data-note-btn onClick={() => setEditNote(true)}>
              <EditIcon />
              <span>Edit note</span>
              <span className="sr-only"> (the cancel note)</span>
            </button>
          )}
          <button type="button" className="hw-btn nh-plain" data-players-btn onClick={() => ctx.open('roster', s.id)}>
            <PeopleSmallIcon />
            <span>Players</span>
          </button>
        </>
      )}
      {!canceled &&
        (opens ? (
          <span className="hw-btn hw-court hw-two hw-opens" data-cr-opens>
            <CourtIcon />
            <span aria-hidden="true">{opensDate(s.bookingOpensAt!, tz)}</span>
            <span className="sr-only">Booking opens {formatMonthDay(s.bookingOpensAt, tz)}</span>
          </span>
        ) : needsBook ? (
          <a className="hw-btn hw-court hw-book" href={COURTRESERVE_BOOKING_URL} target="_blank" rel="noopener noreferrer" data-court-need>
            <CourtIcon />
            <span className="sr-only">Court still needs to be booked. </span>
            <span>Book</span>
            <span className="sr-only"> (opens CourtReserve)</span>
          </a>
        ) : (
          // Zip 29: today's game and the coming ones; a game on an earlier day has no court button.
          gameDay >= today && <CourtButton ctx={ctx} s={s} dayLabel={dayLabel} row {...(bar ? { words: true } : {})} />
        ))}
      {!canceled && (
        <button
          type="button"
          className="hw-btn hw-paid"
          data-paid-cell
          data-paid-state={paidState}
          data-gameday-owed={gameDayOwed ? 'yes' : undefined}
          data-all-paid={paidState === 'all' ? 'yes' : undefined}
          aria-label={`${s.paidCount} of ${inCount} paid. Open the players list.`}
          onClick={() => ctx.open('roster', s.id)}
        >
          <span className="hw-dollar" aria-hidden="true">
            $
          </span>
          <span>
            <RollText text={paidSlash(s.paidCount, inCount)} />
            {bar && ' paid'}
          </span>
        </button>
      )}
      {/* Zip 32: a played (finalized) game has no gear. */}
      {!isPlayed(s) && (
        <div className="hw-gear">
          <GameMenu ctx={ctx} s={s} />
        </div>
      )}
    </div>
  );
  return (
    <article
      id={`session-${s.id}`}
      tabIndex={-1}
      className={`scard hw-row hw-openrow court-${court.kind}${blinkWho || blinkPaid ? ' m-blink' : ''}`}
      data-court={court.kind}
      data-switch={switchValue}
      data-me-in={meIn ? 'yes' : undefined}
      data-remind={s.state.flags.bookingPromptDue || undefined}
      data-r2-card
      data-cr={cr || undefined}
      aria-labelledby={`as-${s.id}`}
    >
      {/* The game's heading first (screen readers reach it before the buttons). */}
      <h2 id={`as-${s.id}`} className="sr-only">
        {dayLabel}, {formatTime(s.startsAt, tz)}
        {s.courts === 2 ? ', 2 courts' : ''}
      </h2>
      <RowTile ctx={ctx} s={s} />
      <div className="hw-main">
        <div className="hw-head">
          <RowWhen ctx={ctx} s={s} names={names} />
          {!bar && btns}
        </div>
        {(!canceled || tag) && <RowNames ctx={ctx} names={canceled ? null : names} tag={tag} note={s.note} beside={noteBeside} onBeside={setNoteBeside} {...(guestAt ? { guestAt } : {})} />}
        {!showSwitch && !canceled && <RowStatus ctx={ctx} s={s} />}
        <RowLines ctx={ctx} s={s} noteUp={noteBeside && !!tag} />
        {/* The CourtReserve sync is off: the court status button, the organizer's own In / Out and directions, in one row under the names. */}
        {!cr && !canceled && (
          <div className="r86-actions" data-r86-actions>
            {showSwitch && <StatusButton ctx={ctx} s={s} value={switchValue} onPicked={setPicked} />}
            {live && <InOut ctx={ctx} s={s} seat={seat} onSeat={setSeat} />}
            {gameDay >= today && <DirectionsButton dayLabel={dayLabel} />}
          </div>
        )}
        {!cr && showSwitch && court.kind === 'later' && <div className="hw-note">{court.text}</div>}
        {s.hiddenFromPlayers && canceled && (
          <div className="small muted hidden-tag" data-hidden-tag>
            Not shown to players
          </div>
        )}
        {late.length > 0 && (
          <div className="late-line">
            <span className="late-tag">Late drop</span> {late.map((r) => `${r.name} ${formatTime(r.lateDropAt!, tz)}`).join(', ')}
          </div>
        )}
        {cancelToday && (
          <p className="r86-cancel-by" data-cancel-by>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="6.4" />
              <path d="M8 4.6V8l2.3 1.5" />
            </svg>
            <span>
              Cancel court by <b>{cancelBy!.text}</b>
            </span>
          </p>
        )}
        {s.timeCheck && <ConfirmLine ctx={ctx} s={s} />}
        {s.holiday && !tag && <HolidayTab ctx={ctx} s={s} />}
      </div>
      {s.state.flags.shortOnPlayers && (
        <div className="hw-wide">
          <ShortPanel ctx={ctx} s={s} />
        </div>
      )}
      {bar && btns}
      {bar && canceled && <CancelNote s={s} open={editNote} onClose={() => setEditNote(false)} />}
    </article>
  );
}
