import '../../booking-hours.css';
import { useState } from 'react';
import { clockLabel, dayRule, fitStart, hoursLine, lengthChoices, lengthFits, lengthLabel, startSlots, type VenueHoursConfig, weekdayOfDate } from '../../../shared/bookingHours';
import { hhmmToMinutes, minutesToHHMM } from '../../../shared/settings';
import { CourtRow } from '../../GameDay';
import { Sheet } from '../../ui';
import type { AdminCtx } from '../Admin';

// Zip 24 (BOOKING_HOURS): the tap-to-pick game times on Add game and Edit game. Replaces the phone's own time boxes. It can only offer
// times inside the venue hours for the chosen date (shared/bookingHours.ts), so an out-of-hours game cannot be picked.
//
// Card 1 (Zip 200): Date and Court (halves), Start (opens the grid) and Length (one box, "2 hr  $14 each"; a tap opens the choices in a row
// under it). No End box. The second court is a link on the Court label line.
// The Start grid is its own sheet: AM and PM, chips every 30 minutes, 4 per row, no AM/PM on a chip. A start where the chosen length would
// pass closing is faded and cannot be tapped; a length that would pass closing for the chosen start says "past close".

/** "Wed Nov 11" for a plain "YYYY-MM-DD" date. */
export function weekdayDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(',', '');
}

/** "Nov 11, 2026" for a plain "YYYY-MM-DD" date (what the Date box shows; the native date input sits invisibly on top of it and takes the tap). */
export function dateText(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return 'Pick a date';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** "7:30" for a chip (no AM or PM on the chip; the AM and PM labels above the rows say which). */
const chipLabel = (m: number) => clockLabel(m).replace(/ [AP]M$/, '');

/** When the date moves, the start stays if it still fits that day, else it is nudged into the hours. */
export function startForDate(date: string, start: string, lengthMin: number, hours?: VenueHoursConfig | null): string {
  const wd = weekdayOfDate(date);
  const s = hhmmToMinutes(start);
  if (wd === null || s === null) return start;
  // Zip 81: the hours of THIS date (special hours too) when the dashboard has them.
  const f = fitStart(hours ? dayRule(hours, date) : wd, s, lengthMin);
  return f === s ? start : minutesToHHMM(f);
}

export function GameTimeCard({
  ctx,
  date,
  onDate,
  start,
  onStart,
  lengthMin,
  onLength,
  court,
  dateAttr,
  courts,
  locked,
}: {
  ctx: AdminCtx;
  date: string;
  onDate: (v: string) => void;
  start: string;
  onStart: (v: string) => void;
  lengthMin: number;
  onLength: (minutes: number) => void;
  court?: { value: number | null; onChange: (court: number | null, court2: number | null) => void; /** Zip 172: a 2-court game picks two. */ two?: boolean; value2?: number | null } | null;
  /** The data-attribute name the existing tests look for on the date box. */
  dateAttr?: string;
  /** The "+ 2nd court" / "Back to 1" link. Left out: a canceled or finalized game, whose count cannot change. */
  courts?: { value: 1 | 2; onPick: (n: 1 | 2) => void };
  /** A game that already started: its date, start and length show but cannot change. `price` is that game's own price each. */
  locked?: { price: string };
}) {
  const [grid, setGrid] = useState(false);
  const [lengths, setLengths] = useState(false);
  // Zip 81: the hours of the picked DATE (a special entry, a closed day), else the weekday's normal hours as before.
  const weekday = ctx.d.group.venueHours && weekdayOfDate(date) !== null ? dayRule(ctx.d.group.venueHours, date) : (weekdayOfDate(date) ?? 1);
  const closedDay = typeof weekday !== 'number' && weekday.hours === null;
  const startMin = hhmmToMinutes(start);
  const choices = lengthChoices(weekday, startMin, ctx.d.group.settings, ctx.d.shortGames === true, ctx.d.longGames === true);
  const current = choices.find((c) => c.minutes === lengthMin);
  const price = locked ? locked.price : current ? (current.fits ? current.price : 'past close') : '';
  const slots = startSlots(weekday);
  return (
    <div className="bh-card" data-bh-card="times">
      <div className="bh-row">
        <label className="bh-cell">
          <span className="bh-lab">Date</span>
          <span className={`bh-box bh-date${locked ? ' bh-locked' : ''}`}>
            <span className="bh-date-text" data-bh-date-text>
              {dateText(date)}
            </span>
            {!locked && <input type="date" className="bh-date-input" {...(dateAttr ? { [dateAttr]: '' } : {})} value={date} onChange={(e) => onDate(e.target.value)} required />}
          </span>
        </label>
        {court && (
          <div className="bh-cell" data-bh-court>
            <span className="bh-labline" {...(courts ? { 'data-courts-choice': courts.value } : {})}>
              <span className="bh-lab" aria-hidden="true">
                {court.two ? 'Courts' : 'Court'}
              </span>
              {courts && (
                <button type="button" className="bh-courtlink" data-courts={courts.value === 2 ? 1 : 2} onClick={() => courts.onPick(courts.value === 2 ? 1 : 2)}>
                  {courts.value === 2 ? 'Back to 1' : '+ 2nd court'}
                </button>
              )}
            </span>
            <CourtRow value={court.value} value2={court.value2 ?? null} two={court.two} onChange={court.onChange} stacked />
          </div>
        )}
      </div>
      <div className="bh-row">
        <div className="bh-cell">
          <span className="bh-lab" id="bh-start-label">
            Start
          </span>
          <button type="button" className={`bh-box bh-start${locked ? ' bh-locked' : ''}`} data-bh-start disabled={!!locked} aria-haspopup="dialog" aria-labelledby="bh-start-label bh-start-value" onClick={() => setGrid(true)}>
            <span id="bh-start-value">{startMin === null ? 'Pick' : clockLabel(startMin)}</span>
          </button>
        </div>
        <div className="bh-cell">
          <span className="bh-lab" id="bh-len-label">
            Length
          </span>
          <button type="button" className={`bh-box bh-lenbox${locked ? ' bh-locked' : ''}`} data-bh-len disabled={!!locked} aria-expanded={lengths} aria-labelledby="bh-len-label bh-len-value" onClick={() => setLengths((v) => !v)}>
            <span id="bh-len-value" className="bh-lenvalue">
              <span>{current?.label ?? lengthLabel(lengthMin)}</span>
              <small>{price}</small>
            </span>
          </button>
        </div>
      </div>
      {lengths && !locked && (
        <div className="bh-lens" role="group" aria-labelledby="bh-len-label">
          {choices.map((c) => (
            <button
              key={c.minutes}
              type="button"
              className="bh-lenbtn"
              data-len={c.minutes}
              aria-pressed={c.minutes === lengthMin}
              aria-disabled={!c.fits || undefined}
              disabled={!c.fits}
              onClick={() => {
                onLength(c.minutes);
                setLengths(false);
              }}
            >
              <span className="bh-len-name">{c.label}</span>
              <small>{c.fits ? c.price : 'past close'}</small>
            </button>
          ))}
        </div>
      )}
      <TimeGridSheet
        open={grid}
        title={`Start time · ${weekdayDate(date)}`}
        slots={slots}
        picked={startMin}
        allowed={(m) => lengthFits(weekday, m, lengthMin)}
        onPick={(m) => onStart(minutesToHHMM(m))}
        onClose={() => setGrid(false)}
        closedNote={closedDay ? `${hoursLine(weekday)} Pick another date.` : null}
      />
    </div>
  );
}

/**
 * THE 30-minute time grid (Zip 24's Start time sheet; Zip 81 reuses it for every venue hours box and the usual game time): AM and PM rows of
 * buttons, the picked one green, the ones outside the allowed range dimmed and not tappable. `closedNote`: a closed day says so instead.
 */
export function TimeGridSheet({
  open,
  title,
  slots,
  picked,
  allowed,
  onPick,
  onClose,
  closedNote = null,
}: {
  open: boolean;
  title: string;
  slots: readonly number[];
  picked: number | null;
  allowed: (m: number) => boolean;
  onPick: (m: number) => void;
  onClose: () => void;
  closedNote?: string | null;
}) {
  const am = slots.filter((m) => m < 12 * 60);
  const pm = slots.filter((m) => m >= 12 * 60);
  const chip = (m: number) => {
    const fits = allowed(m);
    return (
      <button
        key={m}
        type="button"
        className="bh-chip"
        data-chip={minutesToHHMM(m % (24 * 60))}
        aria-pressed={m === picked}
        aria-disabled={!fits || undefined}
        disabled={!fits}
        aria-label={clockLabel(m)}
        onClick={() => {
          onPick(m);
          onClose();
        }}
      >
        {m >= 24 * 60 ? '12:00 AM' : chipLabel(m)}
      </button>
    );
  };
  return (
    <Sheet open={open} title={title} onClose={onClose} className="bh-grid-sheet">
      {open && closedNote && (
        <div className="bh-card bh-gridcard" data-bh-grid data-bh-closed>
          <p className="bh-closed-note">{closedNote}</p>
        </div>
      )}
      {open && !closedNote && (
        <div className="bh-card bh-gridcard" data-bh-grid>
          {am.length > 0 && <div className="bh-ap">AM</div>}
          {am.length > 0 && <div className="bh-grid">{am.map(chip)}</div>}
          {pm.length > 0 && <div className="bh-ap">PM</div>}
          {pm.length > 0 && <div className="bh-grid">{pm.map(chip)}</div>}
        </div>
      )}
    </Sheet>
  );
}

/** Zip 81: 6:00 AM to 12:00 AM (midnight, 1440), every 30 minutes: noon and 11 PM are one tap. */
export const DAY_SLOTS: readonly number[] = Array.from({ length: 37 }, (_, i) => 6 * 60 + i * 30);

/**
 * Zip 81 (Alex: no native time pickers): a button showing the time ("8:00 AM"; midnight "12:00 AM") that opens the grid above. A time off the
 * 30-minute steps (an old saved one) is offered too, so it shows as picked.
 */
export function TimeButton({
  value,
  onChange,
  title,
  label,
  allowed = () => true,
  disabled,
  data,
}: {
  value: number;
  onChange: (m: number) => void;
  title: string;
  label: string;
  allowed?: (m: number) => boolean;
  disabled?: boolean;
  data?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const slots = DAY_SLOTS.includes(value) || value < 0 ? DAY_SLOTS : [...DAY_SLOTS, value].sort((a, b) => a - b);
  return (
    <>
      <button type="button" className="tg-btn" aria-label={`${label}: ${value < 0 ? 'pick' : clockLabel(value)}`} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)} {...data}>
        {value < 0 ? 'Pick' : clockLabel(value)}
      </button>
      <TimeGridSheet open={open} title={title} slots={slots} picked={value} allowed={allowed} onPick={onChange} onClose={() => setOpen(false)} />
    </>
  );
}
