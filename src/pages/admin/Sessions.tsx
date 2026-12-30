import { MAX_PLAYERS_LIMIT } from '../../../shared/spots';
import { calendarHasNewTime } from './courtAsk';
import { useEffect, useState } from 'react';
import type { AdminRosterEntry, AdminSessionView } from '../../../shared/api';
import {
  siteAddress,
  smsHref,
} from '../../../shared/messages';
import { isIOS } from '../../lib';
import { CHARGE_ASK_HOURS, reopenRequestedReason } from '../../../shared/credit';
import { formatPrice, parseDollars } from '../../../shared/money';
import { COURTRESERVE_BOOKING_URL, COURTRESERVE_CANCEL_URL, DEFAULT_VENUE_NAME } from '../../../shared/settings';
import { ClearChoices, EditableDraft, lateFeeLine, PlayersText } from './LateFees';
import { lateCancelText } from './textMenu';
import { feeSplitPrice } from '../../../shared/lateFees';
import { cancelByIso, cancelByShort, cancelByWords, formatShortDate, formatTime } from '../../../shared/time';
import { api, ApiError, useNow } from '../../lib';
import { BANNER_TIMING } from '../../ui';
import { flushHold, startHold, undoHold, UNDO_MS } from '../../hold';
import { AlertCard } from '../../AlertCard';
import { useX } from './alertDismiss';
import { confirmAlertKey, confirmAlertSig } from './alertDismissCore';
import { Chip, ConfirmDialog, CourtIcon, CourtReserveLink, Notice, Sheet, SmsDraft, useToast } from '../../ui';
import { type CourtKind } from '../../../shared/court';
import { type AdminCtx } from '../Admin';
import { EditGameForm } from './onTap';
import { QuickSheets } from './QuickTourney';
import { reach, reminderText } from './textMenu';
import { markTask } from './DoNowCard';
import { isPlayed } from './todo';
import '../../credit-session.css';
import '../../admin-cards.css';
import { canceledCreditTextR2, movedTextR2, stillInTextR2 } from '../../../shared/textsR2';

export type SheetKind = 'edit' | 'roster' | 'payments' | 'cancel' | 'canceled' | 'moved' | 'moved_set' | 'you_out' | 'quick';

export { useAction } from './action';
import { opTap, useAction } from './action';
import { viewFlat, viewPrice } from '../../../shared/gameLength';
import { PlayersSheet } from './PlayersSheet';

/**
 * "Confirmed 2 of 3" on a game whose start time changed after players were in, and "Waiting on Dan" with a
 * small Text button per person: it opens Messages with the text filled in (the organizer presses send). Nothing is sent by the site.
 */
export function TimeCheck({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  const c = s.timeCheck!;
  // TEXTS_R2: "Pickleball tomorrow is confirmed @ 7:30pm!" with line breaks. Off: the words as they were.
  const body = stillInTextR2(s.startsAt, tz, Date.parse(ctx.d.now), siteAddress(ctx.d.group.playerLink));
  const one = c.waiting.length === 1 ? c.waiting[0] : null;
  // Zip 193: the X, with the same memory as the line on the round 2 card (CardR2.tsx).
  const x = useX()(confirmAlertKey(s.id), confirmAlertSig(s.startsAt, c.waiting.map((w) => w.playerId)));
  if (x.gone) return null;
  // Zip 11, Alert cards: a purple (texting) card inside the game card: "Confirmed 2 of 3", "Waiting on Dan", Text Dan (one Text per person).
  return (
    <AlertCard
      as="div"
      tone="purple"
      icon="clock"
      className="ts-check-ac"
      onX={x.onX}
      data={{ 'data-time-check': true }}
      title={`Confirmed ${c.confirmedCount} of ${c.inCount}`}
      sub={c.waiting.length > 0 ? `Waiting on ${c.waiting.map((w) => w.name).join(', ')}` : undefined}
      action={
        one ? (
          <a className="ac-btn" href={smsHref(one.phone, body, isIOS)} aria-label={`Text ${one.name}: ${body}`}>
            Text {one.name}
          </a>
        ) : undefined
      }
      actions={
        c.waiting.length > 1 ? (
          <>
            {c.waiting.map((w) => (
              <a key={w.playerId} className="ac-btn ts-pill" href={smsHref(w.phone, body, isIOS)} aria-label={`Text ${w.name}: ${body}`}>
                Text {w.name}
              </a>
            ))}
          </>
        ) : undefined
      }
    />
  );
}

/** The gray reason line for a game that is canceled, played or already started. */
export function courtLine(court: { kind: string; text: string }) {
  return (
    <div className="court-status">
      {/* Zip 32 (bug fix): "Played" shows a green check, not the circle-with-slash a Canceled game keeps. */}
      <CourtIcon kind={court.text === 'Played' ? 'played' : (court.kind as CourtKind)} />
      <span>{court.text}</span>
    </div>
  );
}

/**
 * The organizer playing: a small gray "I'm in" at the right end of the
 * players row (never a second green button), which turns into "✓ You're in"
 * with a small "Out". Real sign-ups under their name from Settings, with the
 * same rules as everyone.
 */

/** "Hide this game": puts a game the organizer showed back out of the players' lists. */
export function HideAgain({ s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const { busy, run } = useAction();
  return (
    <button className="btn small secondary" disabled={busy} onClick={() => run(() => api('POST', `/api/admin/sessions/${s.id}/show`, { shown: false }), 'Hidden again')}>
      Hide this game
    </button>
  );
}

/**
 * Shown from the day-before check-in when a session needs players. Until the
 * cancellation deadline the organizer can fill, reschedule, or cancel. The
 * site never decides for them.
 */
export function ShortPanel({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  const now = useNow();
  const { busy, run } = useAction();
  const passed = Date.parse(cancelByIso(s.startsAt)) <= now;
  const booked = s.bookingStatus === 'booked';
  // Zip 11, Alert cards: the same words and the same four buttons as one card under the game: red before the cancel-by time
  // (a deadline), gray once it passed.
  return (
    <AlertCard
      as="div"
      tone={passed ? 'gray' : 'red'}
      className="short-ac"
      data={{ 'data-short-panel': true }}
      title={`${s.confirmedCount} going, ${s.state.flags.playersNeeded} more needed`}
      sub={passed ? (booked ? 'The cancellation deadline passed, so canceling the court may not be free.' : 'The cancellation deadline passed.') : `Reschedule or cancel by ${cancelByWords(s.startsAt, now, tz)}.`}
      subTone={passed ? undefined : 'red'}
      actions={
        <>
          <button className="ac-btn ac-out" disabled={busy} onClick={() => ctx.open('edit', s.id)}>
            Edit
          </button>
          <button className="ac-btn ac-out" data-ac-tone="red" disabled={busy} onClick={() => ctx.open('cancel', s.id)}>
            Cancel
          </button>
          <button
            className="ac-btn ac-out"
            data-ac-tone="gray"
            disabled={busy}
            onClick={() => run(() => api('POST', `/api/admin/sessions/${s.id}/decision`, { decision: 'keep' }), 'Keeping it as is')}
          >
            Keep
          </button>
          {booked && (
            <a className="ac-btn ac-wide" data-ac-tone="blue" href={COURTRESERVE_CANCEL_URL} target="_blank" rel="noopener noreferrer">
              Cancel court
              <span className="sr-only"> (opens CourtReserve)</span>
            </a>
          )}
        </>
      }
    >
    </AlertCard>
  );
}

export function SessionSheets({
  ctx,
  sheet,
  onClose,
}: {
  ctx: AdminCtx;
  sheet: { kind: SheetKind; sessionId: string } | null;
  onClose: () => void;
}) {
  const s = sheet ? ctx.d.sessions.find((x) => x.id === sheet.sessionId) : undefined;
  const [remindSlot, setRemindSlot] = useState<HTMLElement | null>(null);
  const tz = ctx.d.group.timezone;
  const title = s ? `${formatShortDate(s.startsAt, tz)}` : '';
  const kind = s ? sheet!.kind : null;
  if (kind === 'cancel' && s) return <CancelSheet ctx={ctx} s={s} onClose={onClose} />;
  // Zip 183: Pickup tourney's own sheets (the setup, then choosing the teams).
  if (kind === 'quick' && s) return <QuickSheets ctx={ctx} s={s} onClose={onClose} />;
  const titles: Record<Exclude<SheetKind, 'cancel' | 'quick'>, string> = {
    edit: s ? `Edit game · ${formatShortDate(s.startsAt, tz).replace(',', '')}` : '',
    // Zip 201: the date and time only (a screen reader still hears that it is the players list).
    // (A narrow line breaks after the dot, never inside the date or the time.)
    roster: s ? `${title.replace(/ /g, '\u00a0')}\u00a0· ${formatTime(s.startsAt, tz).replace(' ', '\u00a0')}` : '',
    payments: `Money · ${title}`,
    canceled: `Canceled · ${title}`,
    moved: `Moved · ${title}`,
    moved_set: `Moved · ${title}`,
    you_out: `You're out`,
  };
  return (
    <Sheet
      open={!!s && !!kind}
      title={kind ? titles[kind as Exclude<SheetKind, 'cancel' | 'quick'>] : ''}
      titleSr={kind === 'roster' ? 'Players list for' : undefined}
      // Zip 201: the Players sheet's Remind sits in this top row; the sheet itself draws it here (it knows who owes).
      headerAction={kind === 'roster' ? <span className="ps-head-slot" ref={setRemindSlot} /> : undefined}
      onClose={onClose}
      className={kind === 'roster' ? 'ps-sheet' : undefined}
    >
      {s && kind === 'edit' && (
        <EditGameForm
          ctx={ctx}
          s={s}
          // A real move opens the Moved text and "Is the court booked for the new time?".
          onDone={(moved) => (moved ? ctx.open('moved', s.id) : onClose())}
        />
      )}
      {/* "Players sheet redo" (PLAYERS_SHEET_REDO): the new look for everything that opens this sheet (the money cell and the gear's Players). Off: the old sheet, untouched. */}
      {s && kind === 'roster' && (<PlayersSheet ctx={ctx} s={s} remindSlot={remindSlot} />)}
      {s && kind === 'payments' && <PaymentsManager ctx={ctx} s={s} />}
      {s && kind === 'you_out' && <PlayersText ctx={ctx} s={s} />}
      {s && (kind === 'canceled' || kind === 'moved' || kind === 'moved_set') && <ChangeText ctx={ctx} s={s} canceled={kind === 'canceled'} askCourt={kind === 'moved'} />}
    </Sheet>
  );
}

// ---------- After a cancel or a move ----------

/**
 * The text to send the group after canceling or moving a session, with an
 * optional one-line reason. After a cancel, everyone who paid already has
 * their money as credit. Opening Messages never counts as sending.
 */
function ChangeText({ ctx, s, canceled, askCourt }: { ctx: AdminCtx; s: AdminSessionView; canceled: boolean; askCourt: boolean }) {
  const tz = ctx.d.group.timezone;
  // TEXTS_R2: the reason typed on the cancel sheet starts in this box, so it reaches the text.
  const [reason, setReason] = useState(canceled ? (s.cancelReason ?? '') : '');
  const link = siteAddress(ctx.d.group.playerLink);
  // Late fees on and canceled inside 12 hours: the text follows the venue answer (shared/messages.ts). Off: as before.
  const late = canceled ? lateCancelText(ctx.d, s, reason) : null;
  const nowMs = Date.parse(ctx.d.now);
  const body = canceled
    ? canceledCreditTextR2(s, tz, nowMs, link, reason)
    : movedTextR2(s, s.plannedStartsAt ?? s.startsAt, tz, nowMs, link, reason);
  if (late) {
    return (
      <div className="stack" data-late-cancel={late.feeKept ? 'fee_kept' : 'waived'}>
        <EditableDraft to={`${late.to} · ${late.reach.count}`} who={late.reach} initial={late.body} name={late.feeKept ? 'canceled_fee_kept' : 'canceled_today'} openLabel="Text the players who were in" onOpen={() => void markTask(s.id, 'canceled_text').then(ctx.reload, () => {})} />
        {!late.feeKept && <CreditBackList s={s} />}
        <h3 className="section-title">Text the players</h3>
        <PlayersText ctx={ctx} s={s} />
      </div>
    );
  }
  // Everyone signed up and on the waitlist; never the organizer.
  const who = reach(s.roster.filter((r) => r.status === 'confirmed' || r.status === 'waitlisted'), ctx.d.me?.id ?? null);
  return (
    <div className="stack">
      <label className="field">
        Reason (optional)
        <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder={canceled ? 'Rain in the forecast' : 'Court swap'} />
      </label>
      <SmsDraft
        to="Everyone signed up and waiting"
        phone={null}
        phones={who.phones}
        missing={who.missing}
        openLabel={canceled ? 'Text the players who were in' : 'Text the players who are in'}
        body={body}
        onOpen={canceled ? () => void markTask(s.id, 'canceled_text').then(ctx.reload, () => {}) : undefined}
      />
      {!canceled && askCourt && <CourtForNewTime ctx={ctx} s={s} />}
      {canceled && <CreditBackList s={s} />}
    </div>
  );
}

/**
 * After a move: "Is the court booked for the new time? Yes / No" sets the court status from the answer. Zip 131 round 4: with the sync on, it
 * only asks while the calendar shows no booking for the new time, and goes away by itself once the sync sees it booked (Yes / No still work).
 */
function CourtForNewTime({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const { busy, run } = useAction();
  const [answer, setAnswer] = useState<boolean | null>(null);
  if (calendarHasNewTime(ctx.d, s) === true) return null;
  const pick = async (booked: boolean) => {
    const ok = await run(() => api('POST', `/api/admin/sessions/${s.id}/court-answer`, { booked }), booked ? 'Court marked booked' : 'Court marked not booked');
    if (ok) setAnswer(booked);
  };
  return (
    <fieldset className="charge-ask" data-court-question>
      <legend>Is the court booked for the new time?</legend>
      <div className="segmented" role="group" aria-label="Is the court booked for the new time?">
        <button type="button" aria-pressed={answer === true} disabled={busy} onClick={() => void pick(true)}>
          Yes
        </button>
        <button type="button" aria-pressed={answer === false} disabled={busy} onClick={() => void pick(false)}>
          No
        </button>
      </div>
      {answer === false && (
        <CourtReserveLink href={COURTRESERVE_BOOKING_URL} small>
          Book
        </CourtReserveLink>
      )}
    </fieldset>
  );
}

/** After a cancel: who got their payment back as credit (automatic; nothing to tap). */
export function CreditBackList({ s }: { s: AdminSessionView }) {
  const rows = s.roster.filter((r) => !r.isOrganizer && r.creditBackCents > 0);
  if (rows.length === 0) return null;
  return (
    <section className="stack" aria-label="Credit given back" data-credit-back-list>
      <h3>Now their credit</h3>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.playerId}>
            <span className="who">
              <strong>{r.name}</strong>
              <span className="small muted">{formatPrice(r.creditBackCents)} credit</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Roster ----------

/**
 * The roster sheet's actions, in one place so the old sheet (RosterManager below) and the new Players sheet (PlayersSheet.tsx, "Players sheet
 * redo") run exactly the same code: Remove (held 5 seconds for Undo, with the money line in the toast), Give spot / To waitlist, and the
 * "full" rule. Moved here unchanged from RosterManager.
 */
export function useRosterOps(ctx: AdminCtx, s: AdminSessionView) {
  const { busy, run } = useAction();
  const toast = useToast();
  const [removing, setRemoving] = useState<AdminRosterEntry | null>(null);
  // Removed people whose Remove is being held for Undo: shown as removed, not sent yet.
  const [held, setHeld] = useState<Set<string>>(new Set());
  const setHeldFor = (playerId: string, on: boolean) =>
    setHeld((h) => {
      const next = new Set(h);
      if (on) next.add(playerId);
      else next.delete(playerId);
      return next;
    });
  /** Remove: shown at once, sent after 5 seconds unless Undo is tapped (or at once if the page closes). */
  function removeHeld(r: AdminRosterEntry) {
    const key = `${s.id}:${r.playerId}`;
    setHeldFor(r.playerId, true);
    startHold(key, {
      send: async (leaving) => {
        await api('POST', `/api/admin/sessions/${s.id}/roster`, { playerId: r.playerId, action: 'withdraw' }, { keepalive: leaving });
      },
      settled: async (err) => {
        if (err) {
          setHeldFor(r.playerId, false);
          toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
        }
        await ctx.reload();
        setHeldFor(r.playerId, false);
      },
      undone: () => setHeldFor(r.playerId, false),
    });
    // Says what happens to their money, at once (nothing is sent until Undo runs out).
    const back = r.dropCreditCents + r.dropCashCents;
    const said =
      r.dropClaimCents > 0
        ? `${r.name} removed. Their ${formatPrice(r.dropClaimCents)} I paid waits for your Paid or Didn’t pay.`
        : back > 0
          ? `${r.name} removed. ${formatPrice(back)} ${r.dropCashCents > 0 ? 'back as credit' : 'credit returned'}.`
          : `${r.name} removed.`;
    toast(said, 'ok', { stayMs: UNDO_MS - BANNER_TIMING.fadeIn, action: { label: 'Undo', onClick: () => { if (!undoHold(key)) toast(`Too late, ${r.name} was already removed.`, 'error'); } } });
  }
  // Leaving this game's screen sends a held Remove at once, so Players and Money never show the money before it moved.
  useEffect(() => () => flushHold(), []);
  const live = !s.state.flags.canceled && !s.state.flags.started;
  const act = (playerId: string, action: string, msg: string) =>
    // Undo on admin toasts (ADMIN_UNDO): adding someone (Give spot) waits 5 seconds too; Remove already has its own Undo above.
    run(() => api('POST', `/api/admin/sessions/${s.id}/roster`, { playerId, action }), msg, { key: `roster:${playerId}`, undo: true });
  const inRoster = new Set(s.roster.filter((r) => r.status === 'confirmed').map((r) => r.playerId));
  const others = ctx.d.players.filter((p) => p.isActive && !p.adminHidden && !inRoster.has(p.id));
  // No Max players cap and no waitlist (Zip 113); only the database's 12 stops a Give spot.
  const full = s.confirmedCount >= MAX_PLAYERS_LIMIT;
  return { busy, run, removing, setRemoving, held, removeHeld, live, act, inRoster, others, full };
}

// ---------- Payments ----------

/** One row's money line: what they paid, what came back as credit, or what they owe. Shared by both Money layouts. */
export function payMoneyLine(r: AdminRosterEntry, s: AdminSessionView, tz: string): string {
  const played = isPlayed(s);
  const fin = s.finalized;
  const paidWithCredit = r.creditCents > 0 && r.creditCents >= (r.paymentAmountCents ?? 0);
  const parts: string[] = [];
  if (r.status !== 'confirmed') parts.push(r.status === 'withdrawn' ? 'dropped out' : r.status === 'waitlisted' ? 'on the waitlist' : 'not playing');
  else if (fin && r.played === false) parts.push('did not play');
  if (r.paidAt && r.paymentStatus === 'paid') {
    parts.push(`${paidWithCredit ? 'paid with credit' : 'paid'} ${formatPrice(r.paymentAmountCents ?? 0)} on ${formatShortDate(r.paidAt, tz)}`);
    if (!paidWithCredit && r.creditCents > 0) parts.push(`${formatPrice(r.creditCents)} of it credit`);
    if (r.creditBackCents > 0) parts.push(`${formatPrice(r.creditBackCents)} back as credit`);
    else if (!played && !r.refundedAt) parts.push('not finalized yet');
  } else if (r.status === 'confirmed' && r.shareCents !== null) {
    // Zip 31: extra time riding on this game ("$17 due" on the player's card) shows here too, and Mark paid takes both.
    parts.push(r.extCents ? `owes ${formatPrice(r.owesCents + r.extCents)} (incl. ${formatPrice(r.extCents)} extra time)` : `owes ${formatPrice(r.owesCents)}`);
    if (r.creditCents > 0) parts.push(`${formatPrice(r.creditCents)} credit used`);
  } else if (r.creditBackCents > 0) parts.push(`${formatPrice(r.creditBackCents)} back as credit`);
  return parts.join(' · ');
}

/** The status chip on a player's money row: Paid, Paid with credit, Unpaid, Credit $3, Nothing owed. Shared by both Money layouts. */
export function payChip(r: AdminRosterEntry, s: AdminSessionView): { tone: 'ok' | 'info' | 'warn' | 'muted'; label: string } {
  const played = isPlayed(s);
  if (r.paymentStatus === 'paid') {
    return {
      tone: played || r.refundedAt ? 'ok' : 'info',
      label: r.refundedAt ? 'Credit' : r.creditCents > 0 && r.creditCents >= (r.paymentAmountCents ?? 0) ? 'Paid with credit' : 'Paid',
    };
  }
  if (r.creditCents > 0 && r.status === 'confirmed') return { tone: r.owesCents > 0 ? 'warn' : 'muted', label: `Credit ${formatPrice(r.creditCents)}` };
  return r.owesCents > 0 ? { tone: 'warn', label: 'Unpaid' } : { tone: 'muted', label: 'Nothing owed' };
}

export function PaymentsManager({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  const { busy, run } = useAction();
  const [draftFor, setDraftFor] = useState<string | null>(null);
  // The organizer is not a row of their own money: they pay the venue (the court row below).
  // Late fees (shared/lateFees.ts) get their own short list below (Mark paid / Unmark and Clear).
  const rows = s.roster.filter((r) => !r.isOrganizer && !r.lateFee && (r.status === 'confirmed' || r.paymentStatus === 'paid'));
  const feeRows = s.roster.filter((r) => r.lateFee);
  const setPaid = (r: AdminRosterEntry, paid: boolean) =>
    // With the amount this screen showed as owed (refused if a Finalize or redo changed it since).
    run(() => api('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: r.playerId, paid, seen: r.moneySeen, ...(paid && r.owesCents > 0 ? { cents: r.owesCents, ...(r.extCents ? { extCents: r.extCents } : {}) } : {}) }), paid ? `${r.name} marked paid` : `${r.name} marked unpaid`, opTap({ kind: paid ? 'paid' : 'unpaid', sessionId: s.id, playerId: r.playerId }, paid ? 'Mark paid' : 'Unmark'));
  const price = viewFlat(s, ctx.d.group.settings.pricePerPlayerCents);
  const played = isPlayed(s);
  const fin = s.finalized;
  const myId = s.roster.find((r) => r.isOrganizer)?.playerId ?? ctx.d.me?.id ?? null;
  const setCourtPaid = (paid: boolean) =>
    run(() => api('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: myId, paid }), paid ? 'Court marked paid' : 'Court marked due', { key: `court:${s.id}` });
  const reopen = () => run(() => api('POST', `/api/admin/sessions/${s.id}/reopen`, {}), 'Reopened. Finalize it again from Home.', opTap({ kind: 'reopen', sessionId: s.id }, 'Reopen'));

  const moneyLine = (r: AdminRosterEntry) => payMoneyLine(r, s, tz);

  return (
    <div className="stack">
      {!s.state.flags.canceled && (
        <div className="spread">
          <div>
            <div className="muted small">{fin ? 'Final price each' : 'Each player pays'}</div>
            <div className="big-amount" data-price-each>
              {formatPrice(fin ? fin.priceCents : price)}
            </div>
            {fin && (
              <div className="small muted" data-finalized-line>
                {fin.playedCount} played · {formatPrice(fin.priceCents)} each
                {fin.creditBackCents > 0 ? ` · ${formatPrice(fin.creditBackCents)} back as credit` : ''}
              </div>
            )}
            {!fin && played === false && Date.parse(s.endsAt) <= Date.parse(ctx.d.now) && <div className="small muted">Not finalized yet. Finalize it from Home.</div>}
          </div>
          {s.payableCount > 0 && (
            <Chip tone={s.paidCount === s.payableCount ? 'ok' : 'warn'}>
              {s.paidCount}/{s.payableCount} paid
            </Chip>
          )}
        </div>
      )}
      {s.state.flags.canceled && (
        <>
          {s.canceledBy === 'organizer_fee_kept' ? (
            <Notice tone="warn" title="Canceled late">
              {s.feeSplit
                ? `The venue did not waive the fee: ${s.feeSplit.count} were in, so everyone who was in owes ${formatPrice(s.feeSplit.priceCents)}.`
                : `The venue did not waive the fee: everyone who was in owes their ${formatPrice(price)}.`}
            </Notice>
          ) : (
            <Notice tone="muted" title="Game canceled">
              Nobody owes for it. Anyone who paid has it as credit.
              {s.chargedCents ? ` The venue charged you ${formatPrice(s.chargedCents)}.` : ''}
            </Notice>
          )}
          <CreditBackList s={s} />
        </>
      )}
      {feeRows.length > 0 && (
        <ul className="list who-paid" aria-label="Late fees" data-late-fees>
          {feeRows.map((r) => (
            <li key={r.playerId} className="pay-row" data-pay-row={r.name} data-late-fee={r.lateFee!.kind}>
              <div className="pc-top">
                <strong className="pc-name">{r.name}</strong>
                <Chip tone={r.lateFee!.paid ? 'ok' : 'warn'}>{r.lateFee!.paid ? 'Paid' : 'Unpaid'}</Chip>
              </div>
              <div className="pc-sub">
                <span className="small muted">{lateFeeLine(r)}</span>
              </div>
              <div className="pay-btns">
                {r.isOrganizer ? null : r.lateFee!.paid ? (
                  <>
                    {r.selfPaid && (
                      <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, true)}>
                        Mark paid
                      </button>
                    )}
                    <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, false)}>
                      Unmark
                    </button>
                  </>
                ) : (
                  r.owesCents > 0 && (
                    <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, true)}>
                      Mark paid
                    </button>
                  )
                )}
                <ClearChoices ctx={ctx} s={s} r={r} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {!s.state.flags.canceled && (
        <ul className="list who-paid">
          {s.court && (
            <li className="court-row" data-court={s.id}>
              <div className="pc-top">
                <strong className="pc-name">You pay {ctx.d.group.venueName?.trim() || DEFAULT_VENUE_NAME}</strong>
                <span className="court-cost">{formatPrice(s.court.costCents)}</span>
              </div>
              <div className="pc-sub">
                <span className="small muted">
                  {s.court.covered
                    ? 'Players cover the court'
                    : `Players cover ${formatPrice(s.court.playersCoverCents)}, your share ${formatPrice(s.court.yourShareCents)}`}
                </span>
                <Chip tone={s.court.paid ? 'ok' : 'warn'}>{s.court.paid ? 'Court paid' : 'Court due'}</Chip>
              </div>
              <div className="pay-btns">
                {myId ? (
                  <button className="btn small secondary" disabled={busy} onClick={() => setCourtPaid(!s.court!.paid)}>
                    {s.court.paid ? 'Unmark' : 'Mark paid'}
                  </button>
                ) : (
                  <span className="small muted">Add your name in Settings (Group &gt; Your name) to mark this paid.</span>
                )}
              </div>
            </li>
          )}
          {rows.map((r) => (
            <li key={r.playerId} className="pay-row" data-pay-row={r.name}>
              <div className="pay-top">
                <div className="pay-who">
                  <strong>{r.name}</strong>
                  {r.selfPaid && r.paymentStatus === 'paid' && <span className="self-tag">self-marked</span>}
                  <div className="small muted">{moneyLine(r)}</div>
                </div>
                <Chip tone={payChip(r, s).tone}>{payChip(r, s).label}</Chip>
              </div>
              <div className="pay-btns">
                {r.paymentStatus === 'paid' && !r.refundedAt ? (
                  <>
                    {/* Confirm an I paid while they are in; one on a seat that left is a claim, answered on Home. */}
                    {r.selfPaid && r.status === 'confirmed' && !s.state.flags.canceled && (
                      <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, true)}>
                        Mark paid
                      </button>
                    )}
                    <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, false)}>
                      Unmark
                    </button>
                  </>
                ) : (
                  r.status === 'confirmed' && (
                    <>
                      {r.owesCents > 0 && (
                        <button className="btn small secondary" disabled={busy} onClick={() => setPaid(r, true)}>
                          Mark paid
                        </button>
                      )}
                      {/* Credit on a seat that still owes ("Credit $3"): Unmark puts it back in their credit. */}
                      {r.paymentStatus === 'unpaid' && r.creditCents > 0 && (
                        <button
                          className="btn small secondary"
                          disabled={busy}
                          data-unmark-credit={r.name}
                          onClick={() => run(() => api('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: r.playerId, paid: false, seen: r.moneySeen }), `${r.name}’s credit put back`, opTap({ kind: 'creditUndo', sessionId: s.id, playerId: r.playerId }, 'Unmark credit'))}
                        >
                          Unmark
                        </button>
                      )}
                    </>
                  )
                )}
                {r.paymentStatus === 'unpaid' && r.owesCents > 0 && (
                  <button className="btn small secondary" onClick={() => setDraftFor(draftFor === r.playerId ? null : r.playerId)}>
                    {draftFor === r.playerId ? 'Hide reminder' : 'Payment reminder'}
                  </button>
                )}
              </div>
              {draftFor === r.playerId && r.owesCents > 0 && <SmsDraft to={r.name} phone={r.phone} body={reminderText(ctx.d, r.playerId, r.name, s)} />}
            </li>
          ))}
        </ul>
      )}
      {fin && !s.state.flags.canceled && (
        <div className="stack" style={{ gap: 6 }}>
          <button className="btn small secondary" disabled={busy || s.reopenBlockedBy.length > 0 || s.reopenRequestedBy.length > 0} data-reopen onClick={reopen}>
            Reopen
          </button>
          {s.reopenBlockedBy.length > 0 && (
            <p className="small muted" data-reopen-blocked>
              Credit from this game was already used.
            </p>
          )}
          {s.reopenBlockedBy.length === 0 && s.reopenRequestedBy.length > 0 && (
            <p className="small muted" data-reopen-blocked>
              {reopenRequestedReason(s.reopenRequestedBy)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Cancel ----------

function CancelSheet({ ctx, s, onClose }: { ctx: AdminCtx; s: AdminSessionView; onClose: () => void }) {
  const tz = ctx.d.group.timezone;
  const { busy, run } = useAction();
  const toast = useToast();
  const reopening = s.state.flags.canceled;
  // "Were you charged for this court?" is only asked within 12 hours of the start. No is the default.
  const start = Date.parse(s.startsAt);
  const serverNow = Date.parse(ctx.d.now);
  const now = useNow(); // the "Cancel by" words follow the clock on an open sheet (Zip 210)
  const askCharge = !reopening && serverNow >= start - CHARGE_ASK_HOURS * 3600_000 && serverNow < start;
  // The Money page rework (MONEY_REWORK): the sheet always asks "Were you charged?", starting on No more than 12 hours out and on Yes inside
  // the 12 hours (the venue almost never gives grace). The answer can be flipped either way before Cancel.
  const rw = ctx.d.moneyRework === true && !reopening;
  const inside = serverNow >= start - CHARGE_ASK_HOURS * 3600_000 && serverNow < start;
  const [charged, setCharged] = useState(rw && inside);
  // Zip 172: a 2-court game's charge is two courts.
  const [amount, setAmount] = useState(() => ((((s.courtCostCents ?? s.shortGame?.courtCents ?? ctx.d.group.settings.typicalCourtCostCents) || 0) * (s.courts === 2 ? 2 : 1)) / 100).toFixed(2));
  const [amountError, setAmountError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  // Late fees on (shared/lateFees.ts rule 5): the question is "Did the venue waive the fee?", with no default.
  const askWaived = askCharge && ctx.d.lateFees === true;
  // "Late-cancel fee split" (LATE_FEE_SPLIT): with 5 or more in, No prices every seat like a played game (shared/lateFees.ts).
  const flat = viewFlat(s, ctx.d.group.settings.pricePerPlayerCents);
  const splitCents = askWaived && ctx.d.lateFeeSplit === true ? feeSplitPrice(s.shortGame || s.courts === 2 ? viewPrice(s, ctx.d.group.settings) : flat, s.confirmedCount) : null;
  // TEXTS_R2: it starts on No (the venue gives almost no grace, so a late cancel normally keeps the fee). Yes still works exactly as before.
  const [waived, setWaived] = useState<boolean | null>(false);
  const [waivedError, setWaivedError] = useState(false);
  const keptLine = (lead: string) => (splitCents !== null ? `${lead}: the fee is kept. Everyone signed up owes ${formatPrice(splitCents)}.` : `${lead}: the fee is kept. Everyone signed up owes ${formatPrice(flat)}.`);
  return (
    <ConfirmDialog
      open
      title={reopening ? 'Reopen this game?' : `Cancel ${formatShortDate(s.startsAt, tz)}?`}
      body={
        <div className="stack">
          {reopening ? (
            <p>Players can sign up again.</p>
          ) : (
            <>
              {/* COLOR_CLEANUP: the sheet is shorter, this line goes (the Cancel button says it all). */}
              {/* After the start there is no court to cancel any more (and "Cancel by" is in the past). */}
              {!s.state.flags.started && (
                <Notice tone="warn" title="This does not cancel your court">
                  Cancel the reservation with the venue yourself.
                  {/* Zip 76 (the 🎾75 audit): past the cancel-by, say it passed instead of asking for a time already gone. */}
                  {Date.parse(cancelByIso(s.startsAt)) <= now ? ` The free cancel time passed (${cancelByShort(s.startsAt, tz)}).` : ` Cancel by ${cancelByWords(s.startsAt, now, tz)}.`}
                </Notice>
              )}
              {s.bookingStatus === 'booked' && (
                <CourtReserveLink href={COURTRESERVE_CANCEL_URL} small>
                  Cancel court on CourtReserve
                </CourtReserveLink>
              )}
              <label className="field">
                Reason (optional)
                <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={40} placeholder="Thanksgiving" autoComplete="off" />
              </label>
              {askWaived && !rw && (
                <fieldset className="charge-ask" data-venue-waived>
                  <legend>Did the venue waive the fee or give you credit toward the next booking?</legend>
                  <div className="segmented" role="group" aria-label="Did the venue waive the fee or give you credit toward the next booking?">
                    <button
                      type="button"
                      aria-pressed={waived === true}
                      onClick={() => {
                        setWaived(true);
                        setWaivedError(false);
                      }}
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      aria-pressed={waived === false}
                      onClick={() => {
                        setWaived(false);
                        setWaivedError(false);
                      }}
                    >
                      No
                    </button>
                  </div>
                  <p className="small muted">
                    {splitCents !== null
                      ? waived === false
                        ? `No: the fee is kept. ${s.confirmedCount} are in, so everyone signed up owes ${formatPrice(splitCents)} (anything paid above that comes back as credit). Late drops still owe ${formatPrice(flat)}.`
                        : waived === true
                          ? 'Yes: everyone gets their money back as credit, nobody owes.'
                          : `Yes: everyone gets money back as credit, nobody owes. No: the fee is kept, everyone signed up owes ${formatPrice(splitCents)}.`
                      : waived === false
                        ? `No: the fee is kept, and everyone signed up still owes their ${formatPrice(flat)} (late drops too).`
                        : waived === true
                          ? 'Yes: everyone gets their money back as credit, nobody owes.'
                          : `Yes: everyone gets money back as credit, nobody owes. No: the fee is kept, everyone signed up still owes ${formatPrice(flat)}.`}
                  </p>
                  {waivedError && <span className="field-error">Pick Yes or No.</span>}
                </fieldset>
              )}
              {rw && askWaived && (
                <fieldset className="charge-ask" data-venue-waived data-were-you-charged>
                  <legend>Were you charged?</legend>
                  <div className="segmented" role="group" aria-label="Were you charged?">
                    <button type="button" aria-pressed={waived === true} data-charged="no" onClick={() => setWaived(true)}>
                      No
                    </button>
                    <button type="button" aria-pressed={waived === false} data-charged="yes" onClick={() => setWaived(false)}>
                      Yes
                    </button>
                  </div>
                  <p className="small muted">
                    {waived === false
                      ? keptLine('Yes')
                      : 'No: everyone gets their money back as credit, nobody owes.'}
                  </p>
                </fieldset>
              )}
              {rw && !askWaived && (
                <fieldset className="charge-ask" data-were-you-charged>
                  <legend>Were you charged?</legend>
                  <div className="segmented" role="group" aria-label="Were you charged?">
                    <button type="button" aria-pressed={!charged} data-charged="no" onClick={() => setCharged(false)}>
                      No
                    </button>
                    <button type="button" aria-pressed={charged} data-charged="yes" onClick={() => setCharged(true)}>
                      Yes
                    </button>
                  </div>
                  {charged && (
                    <label className="field">
                      Amount charged
                      <input
                        type="text"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setAmountError(null);
                        }}
                        aria-invalid={amountError ? true : undefined}
                      />
                      {amountError && <span className="field-error">{amountError}</span>}
                    </label>
                  )}
                  <p className="small muted">A Yes counts as the court cost for this canceled game in Money. Only you see this.</p>
                </fieldset>
              )}
              {askCharge && !askWaived && !rw && (
                <fieldset className="charge-ask">
                  <legend>Were you charged for this court?</legend>
                  <div className="segmented" role="group" aria-label="Were you charged for this court?">
                    <button type="button" aria-pressed={!charged} onClick={() => setCharged(false)}>
                      No
                    </button>
                    <button type="button" aria-pressed={charged} onClick={() => setCharged(true)}>
                      Yes
                    </button>
                  </div>
                  {charged && (
                    <label className="field">
                      Amount charged
                      <input
                        type="text"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setAmountError(null);
                        }}
                        aria-invalid={amountError ? true : undefined}
                      />
                      {amountError && <span className="field-error">{amountError}</span>}
                    </label>
                  )}
                  <p className="small muted">A Yes counts as the court cost for this canceled game in Money. Only you see this.</p>
                </fieldset>
              )}
            </>
          )}
        </div>
      }
      confirmLabel={reopening ? 'Reopen game' : 'Cancel game'}
      danger={!reopening}
      busy={busy}
      onConfirm={async () => {
        if (askWaived && waived === null) return setWaivedError(true);
        let chargedCents = 0;
        if ((askCharge || rw) && !askWaived && charged) {
          const cents = parseDollars(amount);
          if (cents === null) return setAmountError('Enter an amount like 48 or 48.50.');
          chargedCents = cents;
        }
        // Undo on admin toasts (ADMIN_UNDO): the game shows canceled at once and the cancel waits 5 seconds (dropped on Undo: nothing moves,
        // no credit, no alert). The text for the group comes once it has really saved. Reopen is unchanged.
        const undo = !reopening;
        const why = reason.trim() || null;
        const ok = await run(
          () =>
            api(
              'POST',
              `/api/admin/sessions/${s.id}/decision`,
              reopening
                ? { decision: 'reopen' }
                : { decision: 'cancel', confirm: true, ...(chargedCents > 0 ? { chargedCents } : {}), ...(askWaived ? { venueWaived: waived } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) },
            ),
          reopening ? 'Game reopened' : 'Game canceled',
          undo
            ? {
                key: `cancel:${s.id}`,
                undo: true,
                patch: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, status: 'canceled', cancelReason: why, state: { ...x.state, flags: { ...x.state.flags, canceled: true } } } : x)) }),
                // Once saved: the text for the group, unless another sheet is open by then (it is never pushed away).
                onSaved: () => {
                  if (document.querySelector('dialog[open]')) toast('Canceled. Text the group from the game’s menu.');
                  else ctx.open('canceled', s.id);
                },
              }
            : undefined,
        );
        // After a cancel, go straight to the text for the group and who to pay back.
        if (ok) (reopening || undo ? onClose() : ctx.open('canceled', s.id));
      }}
      onCancel={onClose}
    />
  );
}
