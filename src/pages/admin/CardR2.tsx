import type { AdminSessionView } from '../../../shared/api';
import { dateKeyOf } from '../../../shared/bookingHours';
import { holidayCovered } from '../../../shared/venueHours';
import { type CourtSwitch as CourtSwitchValue, courtSwitchOf } from '../../../shared/court';
import { cancelByIso, formatMonthDay, formatShortDate, formatTime, localParts, ordinal } from '../../../shared/time';
import { useRef, useState } from 'react';
import { api, ApiError, isIOS } from '../../lib';
import { siteAddress, smsHref } from '../../../shared/messages';
import { stillInTextR2 } from '../../../shared/textsR2';
import { BANNER_TIMING, useToast } from '../../ui';
import { CourtIcon, CourtMap } from '../../GameDay';
import { courtList, courtWords } from '../../../shared/gameDay';
import { type Hold, startHold, trackHeld } from '../../undoHold';
import { actingStamp } from '../../InstantTaps';
import { ADMIN_UNDO_MS } from '../../../shared/zip13';
import { COURT_NAME, directionsUrl } from '../../../shared/zip9';
import { DirectionsArrowIcon } from '../../CardButtons';
import type { AdminCtx } from '../Admin';
import { useAction } from './action';
import { DismissX } from './DismissX';
import { dismissAlert, useAlertDismissals } from './alertDismiss';
import { confirmAlertKey, confirmAlertSig, isAlertDismissed } from './alertDismissCore';
import '../../admin-r2.css';
import '../../admin-card86.css';

// The working pieces of an organizer's game: the court button, the confirm line, directions, In / Out, the court status button and the
// holiday line. Zip 197: Home draws them in its week rows (HomeRow.tsx), History > Sessions in the card it always had (PastCard.tsx).

/**
 * Zip 86: the Time check, short: one amber line ("2 of 4 confirmed") only while someone still has to confirm, with today's Text buttons for
 * who is still waiting (the same text and links as the box it replaces). Everyone confirmed: nothing.
 */
export function ConfirmLine({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const c = s.timeCheck!;
  const toast = useToast();
  const dismissed = useAlertDismissals();
  if (c.confirmedCount >= c.inCount) return null;
  // Zip 155: the X. Hidden until the game's time or who is still waiting changes.
  const key = confirmAlertKey(s.id);
  const sig = confirmAlertSig(s.startsAt, c.waiting.map((w) => w.playerId));
  if (isAlertDismissed(dismissed, key, sig)) return null;
  const tz = ctx.d.group.timezone;
  const body = stillInTextR2(s.startsAt, tz, Date.parse(ctx.d.now), siteAddress(ctx.d.group.playerLink));
  return (
    <div className="r86-confirm" data-time-check>
      <span className="r86-confirm-words">
        {c.confirmedCount} of {c.inCount} confirmed
      </span>
      {c.waiting.map((w) => (
        <a key={w.playerId} className="r86-text" href={smsHref(w.phone, body, isIOS)} aria-label={`Text ${w.name}: ${body}`}>
          Text {w.name}
        </a>
      ))}
      <DismissX
        inline
        label={`${c.confirmedCount} of ${c.inCount} confirmed`}
        onDismiss={() => {
          const back = dismissAlert(key, sig);
          toast('Alert hidden', 'ok', { keep: true, action: { label: 'Undo', onClick: back } });
        }}
      />
    </div>
  );
}

/**
 * Zip 86 (round 2, Alex): the court button. "Court 4", or a gray "Court ?" until a court is set; a tap opens the quick court picker right away
 * (Zip 87: the venue's court map, as in Add / Edit game, and Clear). One tap saves it (the same PUT .../court-number as Edit game) and the button shows it
 * at once; with Undo on the toast has Undo and the save waits 5 seconds (a second pick inside that time replaces the first, nothing sent for
 * it). Only while "Game day card" is on (the server takes court numbers only then).
 */
export function CourtButton({ ctx, s, dayLabel, row }: { ctx: AdminCtx; s: AdminSessionView; dayLabel: string; /** Zip 197: the Home row's look, the court drawing and the number. */ row?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  // What was just picked (undefined: show the server's court).
  // Zip 172: a court list (one court, or two lowest first for a 2-court game; [] = cleared).
  const [picked, setPicked] = useState<number[] | undefined>(undefined);
  const latest = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const held = useRef<Hold | null>(null);
  // Review fix: saves sent and not yet read back (until then `saved` may be stale, so a pick is never skipped as "already saved").
  const inflight = useRef(0);
  const two = s.courts === 2;
  const saved = two ? courtList(s.courtNum, s.courtNum2) : courtList(s.courtNum);
  const shown = picked !== undefined ? picked : saved;
  const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const pick = (chosen: number[]) => {
    const court = chosen[0] ?? null;
    setOpen(false);
    // An earlier pick is still on its way (held or saving): this one always goes too, so the last pick wins.
    let pending = picked !== undefined;
    const mine = ++latest.current;
    setPicked(chosen);
    const said = court === null ? (two ? 'Courts cleared' : 'Court cleared') : `${courtWords(chosen)} saved`;
    let hold: Hold | null = null;
    const dropped = held.current?.undo() === true;
    held.current = null;
    if (dropped && same(chosen, saved) && inflight.current === 0) {
      setPicked(undefined);
      toast('Undone. Nothing was saved.', 'ok', { keep: true });
      return;
    }
    if (dropped && inflight.current === 0) pending = false;
    if (same(chosen, saved) && !pending && inflight.current === 0) {
      setPicked(undefined);
      return;
    }
    const h = startHold();
    hold = held.current = h;
    toast(said, 'ok', {
      keep: true,
      stayMs: ADMIN_UNDO_MS - BANNER_TIMING.fadeIn,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!h.undo()) return void toast('Already saved. Change it back by hand.', 'ok');
          if (mine === latest.current) setPicked(undefined);
          toast('Undone. Nothing was saved.', 'ok', { keep: true });
          void ctx.reload().catch(() => {});
        },
      },
    });
    const as = hold ? actingStamp() : '';
    chain.current = chain.current.then(async () => {
      if (hold && !(await hold.decided)) return;
      try {
        if (hold && actingStamp() !== as) throw new ApiError(409, 'screen_changed', 'Nothing was sent: the screen changed before it could save.');
        inflight.current++;
        try {
          // Zip 172: a 2-court game saves both numbers in one call (one History line); one court as before.
          if (two) await api('PUT', `/api/admin/sessions/${s.id}/courts`, { courts: 2, fromCourts: 2, court, court2: chosen[1] ?? null });
          else await api('PUT', `/api/admin/sessions/${s.id}/court-number`, { court });
        } finally {
          inflight.current--;
        }
        if (mine === latest.current && !hold) toast(said);
      } catch (err) {
        toast(err instanceof ApiError ? `${err.message} It went back.` : 'That did not save, so it went back. Check your connection and try again.', 'error');
        if (mine === latest.current) {
          await ctx.reload().catch(() => {});
          if (mine === latest.current) setPicked(undefined);
        }
        return;
      }
      // Read back after every save (not only the newest), so `saved` is never stale when the next pick is judged.
      inflight.current++;
      try {
        await ctx.reload();
      } catch {
        /* the next refresh brings it */
      } finally {
        inflight.current--;
      }
      if (mine === latest.current) setPicked(undefined);
    });
    if (hold) trackHeld(chain.current);
  };
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={row ? `hw-btn hw-court${shown.length === 0 ? ' hw-none' : ''}${shown.length > 1 ? ' hw-two' : ''}` : shown.length === 0 ? 'r86-court r86-court-none' : 'r86-court'}
        aria-haspopup="dialog"
        aria-label={
          shown.length === 0
            ? two
              ? `No courts set for ${dayLabel}. Pick the 2 courts.`
              : `No court set for ${dayLabel}. Pick the court.`
            : `${courtWords(shown)} for ${dayLabel}. Change the ${two ? 'courts' : 'court'}.`
        }
        onClick={() => setOpen(true)}
        data-court-num={shown.length ? shown.join('+') : 'none'}
        {...(shown.length ? { 'data-court-joined': true } : {})}
      >
        {row ? (
          <>
            <CourtIcon />
            <span>{shown.length === 0 ? '?' : shown.join('+')}</span>
          </>
        ) : shown.length === 0 ? (
          two ? 'Courts ?' : 'Court ?'
        ) : (
          courtWords(shown)
        )}
      </button>
      {/* Zip 87 (Alex): the venue's real court map (the 3D map with ENTRANCE that Add / Edit game use), in picker mode: a tap on a court saves it
          at once with Undo (the same save as before), the current court lit green, Clear. */}
      <CourtMap
        open={open}
        onClose={() => setOpen(false)}
        lit={shown}
        anchor={btnRef}
        label={two ? `Courts for ${dayLabel}` : `Court for ${dayLabel}`}
        title={two ? `Pick 2 courts for ${dayLabel}` : `Court for ${dayLabel}`}
        clearLabel="Clear"
        {...(two ? { onPickTwo: (pair: [number, number] | null) => pick(pair ?? []) } : { onPick: (court: number | null) => pick(court === null ? [] : [court]) })}
      />
    </>
  );
}

/** Zip 86: directions as its own button (the same address and link as the player card's Directions button). */
export function DirectionsButton({ dayLabel }: { dayLabel: string }) {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return (
    <a className="r86-dir" href={directionsUrl(COURT_NAME, ua)} target="_blank" rel="noopener noreferrer" data-court-directions aria-label={`Directions to the courts for ${dayLabel}`}>
      <DirectionsArrowIcon />
    </a>
  );
}

/**
 * The organizer's own seat. Zip 86 (picture 10): ONE button, soft green "✓ In" or gray "Out"; a tap flips it. It answers the tap at once: the
 * seat count, the dots and the names on the card follow. With Undo on (ADMIN_UNDO) the toast has Undo and the save waits 5 seconds, like the
 * court status; off, the save goes out at once and the toast shows when the server answers. If the server refuses or cannot be reached,
 * everything snaps back and says so. Quick taps are sent in order and the last one wins. Same request and same rules as before.
 */
export function InOut({ ctx, s, seat, onSeat }: { ctx: AdminCtx; s: AdminSessionView; seat: boolean | null; onSeat: (v: boolean | null) => void }) {
  const toast = useToast();
  const me = ctx.d.me;
  const mine = me ? s.roster.find((r) => r.playerId === me.id && (r.status === 'confirmed' || r.status === 'waitlisted')) : undefined;
  const day = formatShortDate(s.startsAt, ctx.d.group.timezone);
  const latest = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const held = useRef<Hold | null>(null);
  const isIn = seat ?? !!mine;
  const waiting = mine?.status === 'waitlisted' && seat === null;
  const send = (goingIn: boolean) => {
    const me_ = ++latest.current;
    onSeat(goingIn);
    let said = goingIn ? 'You’re in' : 'You’re out';
    let hold: Hold | null = null;
    // Review fix: a second tap while the first is still held drops the first (nothing saved; never Out then In again, which would free the
    // seat and put the organizer on the waitlist). Back where the server is: nothing to send at all.
    const dropped = held.current?.undo() === true;
    held.current = null;
    if (dropped && goingIn === !!mine) {
      onSeat(null);
      toast('Undone. Nothing was saved.', 'ok', { keep: true });
      return;
    }
    const h = startHold();
    hold = held.current = h;
    toast(said, 'ok', {
      keep: true,
      stayMs: ADMIN_UNDO_MS - BANNER_TIMING.fadeIn,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!h.undo()) return void toast('Already saved. Change it back by hand.', 'ok');
          if (me_ === latest.current) onSeat(null);
          toast('Undone. Nothing was saved.', 'ok', { keep: true });
          void ctx.reload().catch(() => {});
        },
      },
    });
    const as = hold ? actingStamp() : '';
    chain.current = chain.current.then(async () => {
      if (hold && !(await hold.decided)) return;
      try {
        if (hold && actingStamp() !== as) throw new ApiError(409, 'screen_changed', 'Nothing was sent: the screen changed before it could save.');
        const res = await api<{ result: string; position?: number }>('POST', `/api/admin/sessions/${s.id}/me`, { in: goingIn });
        const wait = goingIn && res.result === 'waitlisted';
        if (wait) said = `You’re ${ordinal(res.position ?? 1)} on the waitlist`;
        if (me_ === latest.current && (!hold || wait)) toast(said);
      } catch (err) {
        toast(err instanceof ApiError ? `${err.message} It went back.` : 'That did not save, so it went back. Check your connection and try again.', 'error');
        if (me_ === latest.current) {
          // Show what the server really has (an earlier quick tap may have saved), then let go of the tap.
          await ctx.reload().catch(() => {});
          if (me_ === latest.current) onSeat(null);
        }
        return;
      }
      if (me_ !== latest.current) return;
      try {
        await ctx.reload();
      } catch {
        /* the next refresh brings it */
      }
      if (me_ === latest.current) onSeat(null);
    });
    if (hold) trackHeld(chain.current);
  };
  return (
    <button
      type="button"
      className={isIn ? 'r86-inout r86-in' : 'r86-inout'}
      aria-pressed={isIn}
      aria-label={isIn ? `You’re in for ${day}${waiting ? ' (on the waitlist)' : ''}. Tap to go out.` : `You’re out of ${day}. Tap to go in.`}
      onClick={() => send(!isIn)}
      data-inout={isIn ? 'in' : 'out'}
    >
      {isIn && (
        <svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3.4 8.4 2.9 2.9 6.3-6.6" />
        </svg>
      )}
      {isIn ? (waiting ? 'Waitlist' : 'In') : 'Out'}
    </button>
  );
}

/**
 * A clock and the time to cancel the court by ("8:00 AM", "Wed 7:00 AM", "Nov 25 7:00 AM"). Red inside the last 24 hours, quiet gray
 * before that. Nothing once the time has passed.
 */
export function cancelByFoot(startsAtIso: string, nowMs: number, tz: string): { text: string; soon: boolean } | null {
  const atIso = cancelByIso(startsAtIso);
  const at = Date.parse(atIso);
  if (nowMs >= at) return null;
  const clock = formatTime(atIso, tz).replace(/[  ]/g, ' ');
  const day = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const ahead = Math.round((day(at) - day(nowMs)) / 86_400_000);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(new Date(at));
  const text = ahead <= 0 ? clock : ahead < 7 ? `${weekday} ${clock}` : `${formatMonthDay(atIso, tz)} ${clock}`;
  return { text, soon: at - nowMs <= 24 * 3_600_000 };
}

/**
 * The holiday note: a faint tab under the card at the bottom right, "Election Day · hours confirmed? [Yes]". Once confirmed it
 * becomes plain faint text, "Election Day ✓", with no tab. Undo lives in the game's gear menu.
 */
/** Zip 81: a one-day special hours entry on this date already says the venue's hours: nothing to ask or show. */
const holidaySkipped = (ctx: AdminCtx, s: AdminSessionView) => ctx.d.bookingHours === true && holidayCovered(ctx.d.group.venueHours, dateKeyOf(Date.parse(s.startsAt), ctx.d.group.timezone));

/** Zip 200: the holiday's name once its hours are confirmed (admin Home's grey tag, HomeRow.tsx), else null. */
export function holidayTagOf(ctx: AdminCtx, s: AdminSessionView): string | null {
  return s.holiday && s.holidayHoursOk && !holidaySkipped(ctx, s) ? s.holiday : null;
}

export function HolidayTab({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const { busy, run } = useAction();
  if (!s.holiday) return null;
  if (holidaySkipped(ctx, s)) return null;
  if (s.holidayHoursOk) {
    return (
      <div className="r2-holiday-done" data-holiday="confirmed">
        {s.holiday} <span aria-hidden="true">✓</span>
        <span className="sr-only">, venue hours confirmed</span>
      </div>
    );
  }
  return (
    <div className="r2-holiday-row">
      <div className="r2-holiday-tab" data-holiday="ask">
        <span>{s.holiday} · hours confirmed?</span>
        <button type="button" className="r2-yes" disabled={busy} aria-label={`Venue is open normal hours for ${s.holiday}`} onClick={() => run(() => api('POST', `/api/admin/sessions/${s.id}/holiday-hours`, { ok: true }), 'Venue hours confirmed')}>
          Yes
        </button>
      </div>
    </div>
  );
}

/** Zip 86: the court status on the one button: a tap flips it (Alex: no Waitlist). */
const NEXT_STATUS: Record<CourtSwitchValue, CourtSwitchValue> = { not_booked: 'booked', booked: 'not_booked' };
const STATUS_WORDS: Record<CourtSwitchValue, string> = { not_booked: 'Not booked', booked: 'Booked' };

/**
 * Zip 86 (picture 10): the court status as ONE button: solid green "Booked" with a small ball-yellow dot, or amber "Not booked" (Alex, round 2:
 * no Waitlist). A tap flips it and answers at once: the button and the card's marks follow, the save goes out in the background (with Undo on:
 * the toast has Undo and the save waits 5 seconds; a second tap inside that time drops the first, so nothing is sent). If the server refuses or
 * cannot be reached, it snaps back and says so. The same court-status call as the old switch.
 */
export function StatusButton({ ctx, s, value, onPicked }: { ctx: AdminCtx; s: AdminSessionView; value: CourtSwitchValue; onPicked: (v: CourtSwitchValue | null) => void }) {
  const toast = useToast();
  const latest = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // Undo on admin toasts (ADMIN_UNDO, Zip 13): the button moves at once, the save waits 5 seconds (src/undoHold.ts). A newer tap lets the older
  // one save first, so the server always ends on the last tap. Off: saved at once.
  const held = useRef<Hold | null>(null);
  const pick = (to: CourtSwitchValue) => {
    const mine = ++latest.current;
    onPicked(to);
    const said = to === 'booked' ? 'Court booked' : 'Court not booked';
    let hold: Hold | null = null;
    // Review fix: the next tap while the last is still held drops it, so only the status the organizer stops on is saved (Not booked to
    // Booked never saves the Waitlist step in between, which the server would log as "court opened"). Back to the saved status: nothing sent.
    const dropped = held.current?.undo() === true;
    held.current = null;
    if (dropped && to === courtSwitchOf(s)) {
      onPicked(null);
      toast('Undone. Nothing was saved.', 'ok', { keep: true });
      return;
    }
    const h = startHold();
    hold = held.current = h;
    toast(said, 'ok', {
      keep: true,
      stayMs: ADMIN_UNDO_MS - BANNER_TIMING.fadeIn,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!h.undo()) return void toast('Already saved. Change it back by hand.', 'ok');
          if (mine === latest.current) onPicked(null);
          toast('Undone. Nothing was saved.', 'ok', { keep: true });
          // An older tap may have saved meanwhile: show what the server has now.
          void ctx.reload().catch(() => {});
        },
      },
    });
    const as = hold ? actingStamp() : '';
    chain.current = chain.current.then(async () => {
      if (hold && !(await hold.decided)) return;
      try {
        // Held: sent only as whoever the screen acted as when it was tapped (never into View as or Pretend's demo copy).
        if (hold && actingStamp() !== as) throw new ApiError(409, 'screen_changed', 'Nothing was sent: the screen changed before it could save.');
        await api('POST', `/api/admin/sessions/${s.id}/court-status`, { status: to });
        if (mine === latest.current && !hold) toast(said);
      } catch (err) {
        // Only the newest tap decides what the button shows: a failure of an older one is reported but does not move it.
        toast(err instanceof ApiError ? `${err.message} It went back.` : 'That did not save, so it went back. Check your connection and try again.', 'error');
        if (mine === latest.current) {
          await ctx.reload().catch(() => {});
          if (mine === latest.current) onPicked(null);
        }
        return;
      }
      if (mine !== latest.current) return;
      try {
        await ctx.reload();
      } catch {
        /* the next refresh brings it */
      }
      if (mine === latest.current) onPicked(null);
    });
    if (hold) trackHeld(chain.current);
  };
  const day = formatShortDate(s.startsAt, ctx.d.group.timezone);
  return (
    <button
      type="button"
      className={`r86-status r86-${value}`}
      aria-label={`Court status for ${day}: ${STATUS_WORDS[value]}. Tap for ${STATUS_WORDS[NEXT_STATUS[value]]}.`}
      onClick={() => pick(NEXT_STATUS[value])}
      data-status={value}
    >
      <span className="r86-status-dot" aria-hidden="true" />
      {STATUS_WORDS[value]}
    </button>
  );
}
