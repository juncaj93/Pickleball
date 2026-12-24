import { guestOutKey, whoPlayedNotes } from '../../../shared/guestSpot';
import { guestsInRow } from './moneyList';
import '../../guest-spot.css';
import { useCallback, useState } from 'react';
import type { AdminDashboard, AdminSessionView, RefundRequestView, AdminRosterEntry } from '../../../shared/api';
import { formatPrice, venmoRefundUrl } from '../../../shared/money';

/** Zip 76: an id link is saved but cannot address the payment, so it says pick them, without "No Venmo saved". */
const pickInVenmo = (name: string, venmo: string | null | undefined) => (venmo ? `Pick ${name} in Venmo.` : `No Venmo saved for ${name}: pick them in Venmo.`);
import { paymentClaimText, unconfirmedPaidWarning } from '../../../shared/credit';
import { formatShortDate } from '../../../shared/time';
import { api, openVenmo, storageGet, storageSet } from '../../lib';
import { Sheet } from '../../ui';
import type { AdminCtx } from '../Admin';
import { tapsHeld, useTapsHeld } from './tapGuard';
import { useAction } from './action';
import { hideAll } from './alertDismiss';
import { type TodoItem, todoX } from './todo';
import { onTap } from './onTap';
import '../../finalize.css';
import { AcIcon, AcTitle, AlertCard } from '../../AlertCard';
import { splitFirst } from '../../../shared/zip11';
import { payCheckSub, payCheckTitle, type PayCheck } from '../../../shared/payCheck';
import { type VenmoCard, venmoCardTitle, venmoDay } from '../../../shared/venmoAutoPaid';
import { type GamePrice, gameFinalPreview, viewPrice } from '../../../shared/gameLength';
import type { ExtraMinutes } from '../../../shared/extension';
import { WhoPlayedTiles } from './ExtendedTime';

const CREDIT_NOTE = 'Pickleball cash out';

// The same helper as every other organizer tap (it used to be a copy of it).
const useRun = useAction;

/** Zip 193: the X: hides the card here only. The payment stays where it is answered (Players, Money, Settings > Venmo). */
const hide = (i: TodoItem) => () => hideAll(todoX(i));

/**
 * After a game ends: "Thu, Oct 29 · 6 in", the preview line, a green
 * "Everyone played", and "Change who played". Under 4 in, it offers Cancel
 * session (everyone paid gets credit) and Finalize anyway (the flat price).
 */
export function FinalizeCard({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  // This game's own price: the normal one, or a 1.5 hour game's row when the server priced it so (shared/gameLength.ts).
  const gp = viewPrice(s, ctx.d.group.settings);
  const price = gp.flatCents;
  const { busy: saving, run } = useRun(ctx);
  const undo = ctx.d.adminUndo === true;
  // Dimmed for a moment right after "Yes, we played" brings this card in under the finger.
  const held = useTapsHeld();
  const busy = saving || held;
  const [changing, setChanging] = useState(false);
  const inNow = s.roster.filter((r) => r.status === 'confirmed');
  // Zip 42 "Guest spot": a guest in counts as a player (the server counts them the same way). No guest: inNow.length, as before.
  const n = inNow.length + inNow.reduce((sum, r) => sum + guestsInRow(r).length, 0);
  const under = n < 4;
  const unconfirmed = unconfirmedPaidWarning(selfPaidNames(s));
  const day = formatShortDate(s.startsAt, tz);
  // Zip 188 "Auto finalize": an I paid on a seat that dropped out holds noon back, so the card names it. Opening Edit players makes noon wait for it.
  const autoLine = s.autoFinal && <div className="ac-sub ac-sub-amber" data-auto-final>{s.autoFinal}</div>;
  const edit = () => {
    if (tapsHeld()) return;
    setChanging(true);
    if (ctx.d.autoFinalizeForAll) void api('POST', `/api/admin/sessions/${s.id}/finalize-hold`, {}).catch(() => {});
  };
  // Right after "Yes, we played" this card scrolls in under the finger: taps wait until the screen settles.
  // Zip 31 "Extended time": only while on for this phone. Off: the old label and the old sheet, and finalize sends exactly what it sent.
  const ext = ctx.d.extendedTime === true;
  const changeLabel = ext ? 'Edit players / time' : 'Change who played';
  const finalize = (played: string[], extraMinutes?: ExtraMinutes, guestsOut: string[] = []) =>
    tapsHeld()
      ? Promise.resolve(false)
      : run(() => api('POST', `/api/admin/sessions/${s.id}/finalize`, { played, ...(extraMinutes === undefined ? {} : { extraMinutes }), ...(guestsOut.length ? { guestsOut } : {}) }), `${day} is final`, {
          // Instant taps (INSTANT_TAPS): the price and the credit are the server's, so the button shows it is working; only where Money
          // files the game moves at once (finalized games that are fully paid go to Previous games). A failed save moves it back.
          key: `finalize:${s.id}`,
          // Undo on admin toasts (ADMIN_UNDO): the card goes at once and the save waits 5 seconds (dropped on Undo, then the card is back).
          patch: undo
            ? (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, finalizing: true, needsFinalize: false } : x)) })
            : (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, finalizing: true } : x)) }),
          press: !undo,
          what: 'Finalize',
          ...(undo ? { undo: true } : {}),
        });
  // Zip 11, Alert cards: a green (after the game) card. The same title, the same preview line, the same buttons under it.
  if (ctx.d.alertCards === true) {
    return (
      <article className="ac ac-green ac-stacked finalize-card-ac" aria-label={`Finalize ${day}`} data-finalize={s.id} data-alert-card="green" tabIndex={-1}>
        <div className="ac-row">
          <AcIcon name="ok" />
          <div className="ac-text">
            <AcTitle as="h3">
              {day} · {n} in
            </AcTitle>
            <div className="ac-sub" data-finalize-preview>
              {under ? `Only ${n} in. Cancel it (everyone paid gets credit) or finalize anyway at ${formatPrice(price)} each.` : gameFinalPreview(gp, n, formatPrice)}
            </div>
            {unconfirmed && (
              <div className="ac-sub ac-sub-amber" role="note" data-unconfirmed-paid>
                {unconfirmed}
              </div>
            )}
            {autoLine}
          </div>
        </div>
        <div className="ac-actions">
          {under ? (
            <>
              <button className="ac-btn ac-out" data-ac-tone="red" disabled={busy} onClick={() => !tapsHeld() && ctx.open('cancel', s.id)}>
                Cancel game
              </button>
              <button className="ac-btn ac-out" disabled={busy} onClick={() => finalize(inNow.map((r) => r.playerId))}>
                Finalize anyway
              </button>
            </>
          ) : (
            <>
              <button className="ac-btn" disabled={busy} data-everyone-played onClick={() => finalize(inNow.map((r) => r.playerId))}>
                {saving ? 'Saving…' : 'Everyone played'}
              </button>
              <button className="ac-btn ac-out" disabled={busy} data-change-played onClick={edit}>
                {changeLabel}
              </button>
            </>
          )}
        </div>
        <Sheet open={changing} title={`Who played · ${day}`} onClose={() => setChanging(false)}>
          {changing &&
            (ext ? (
              <WhoPlayedTiles s={s} gp={gp} busy={busy} lateFees={ctx.d.lateFees === true} unconfirmedNames={selfPaidNames(s)} onConfirm={async (ids, extra, out) => (await finalize(ids, extra, out)) && setChanging(false)} />
            ) : (
              <WhoPlayed s={s} gp={gp} busy={busy} lateFees={ctx.d.lateFees === true} onConfirm={async (ids, out) => (await finalize(ids, undefined, out)) && setChanging(false)} />
            ))}
        </Sheet>
      </article>
    );
  }
  return (
    <article className="card stack finalize-card" aria-label={`Finalize ${day}`} data-finalize={s.id} tabIndex={-1}>
      <div>
        <h3>
          {day} · {n} in
        </h3>
        <div className="small muted" data-finalize-preview>
          {under ? `Only ${n} in. Cancel it (everyone paid gets credit) or finalize anyway at ${formatPrice(price)} each.` : gameFinalPreview(gp, n, formatPrice)}
        </div>
      </div>
      {unconfirmed && <UnconfirmedWarning text={unconfirmed} />}
      {autoLine && <div className="small muted">{autoLine}</div>}
      <div className="finalize-btns">
        {under ? (
          <>
            <button className="btn danger" disabled={busy} onClick={() => !tapsHeld() && ctx.open('cancel', s.id)}>
              Cancel game
            </button>
            <button className="btn secondary" disabled={busy} onClick={() => finalize(inNow.map((r) => r.playerId))}>
              Finalize anyway
            </button>
          </>
        ) : (
          <>
            <button className="btn" disabled={busy} data-everyone-played onClick={() => finalize(inNow.map((r) => r.playerId))}>
              {saving ? 'Saving…' : 'Everyone played'}
            </button>
            <button className="btn secondary" disabled={busy} data-change-played onClick={edit}>
              {changeLabel}
            </button>
          </>
        )}
      </div>
      <Sheet open={changing} title={`Who played · ${day}`} onClose={() => setChanging(false)}>
        {changing &&
            (ext ? (
              <WhoPlayedTiles s={s} gp={gp} busy={busy} lateFees={ctx.d.lateFees === true} unconfirmedNames={selfPaidNames(s)} onConfirm={async (ids, extra, out) => (await finalize(ids, extra, out)) && setChanging(false)} />
            ) : (
              <WhoPlayed s={s} gp={gp} busy={busy} lateFees={ctx.d.lateFees === true} onConfirm={async (ids, out) => (await finalize(ids, undefined, out)) && setChanging(false)} />
            ))}
      </Sheet>
    </article>
  );
}

/** Players (not the organizer) who tapped "I paid" that the organizer has not confirmed. */
function selfPaidNames(s: AdminSessionView): string[] {
  return s.roster.filter((r) => r.status === 'confirmed' && !r.isOrganizer && r.paymentStatus === 'paid' && r.selfPaid).map((r) => r.name);
}

function UnconfirmedWarning({ text }: { text: string }) {
  return (
    <p className="finalize-warn" role="note" data-unconfirmed-paid>
      {text}
    </p>
  );
}

/** The sheet: everyone who was in, a switch each, the preview updating live, and Confirm. */
function WhoPlayed({ s, gp, busy, onConfirm, lateFees = false }: { s: AdminSessionView; gp: GamePrice; busy: boolean; onConfirm: (ids: string[], guestsOut: string[]) => void; lateFees?: boolean }) {
  const price = gp.flatCents;
  const inNow = s.roster.filter((r) => r.status === 'confirmed');
  const [played, setPlayed] = useState<Set<string>>(() => new Set(inNow.map((r) => r.playerId)));
  // Zip 42 round 2 (Alex): each guest has their own switch, right after the host; a host who did not play takes the guest out too.
  const [guestOut, setGuestOut] = useState<Set<string>>(() => new Set());
  const guestOn = (r: AdminRosterEntry, guest: string) => played.has(r.playerId) && !guestOut.has(guestOutKey(r.playerId, guest));
  const guestsOn = (r: AdminRosterEntry) => guestsInRow(r).filter((g) => guestOn(r, g.name)).length;
  const n = played.size + inNow.reduce((sum, r) => sum + guestsOn(r), 0);
  const notes = whoPlayedNotes(
    inNow.map((r) => ({ host: r.name, guests: guestsInRow(r).map((g) => ({ name: g.name, out: guestOut.has(guestOutKey(r.playerId, g.name)) })), hostPlayed: played.has(r.playerId), organizer: r.isOrganizer })),
    lateFees ? { played: n, flatCents: price, fmt: formatPrice } : undefined,
  );
  const unconfirmed = unconfirmedPaidWarning(selfPaidNames(s));
  const flip = (set: (f: (cur: Set<string>) => Set<string>) => void, id: string, on: boolean) =>
    set((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="stack" data-who-played>
      <p className="finalize-live" data-finalize-live>
        {n < 4 ? `${n} played · ${formatPrice(price)} each` : gameFinalPreview(gp, n, formatPrice)}
      </p>
      <ul className="list who-played">
        {inNow.flatMap((r) => [
          <li key={r.playerId}>
            <label className="set-row played-row">
              <span className="set-label">
                <span className="set-name">
                  {r.name}
                  {r.isOrganizer ? ' (you)' : ''}
                </span>
                <span className="set-hint">{played.has(r.playerId) ? 'played' : 'did not play'}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={played.has(r.playerId)}
                aria-label={`${r.name} played`}
                onChange={(e) => flip(setPlayed, r.playerId, e.target.checked)}
              />
            </label>
          </li>,
          ...guestsInRow(r).map((g) => (
                <li key={guestOutKey(r.playerId, g.name)} data-guest-played={g.name}>
                  <label className="set-row played-row guest-played-row">
                    <span className="set-label">
                      <span className="set-name">{g.name}</span>
                      <span className="set-hint">
                        {r.name}’s guest · {guestOn(r, g.name) ? 'played' : 'did not play'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      className="switch"
                      checked={guestOn(r, g.name)}
                      disabled={!played.has(r.playerId)}
                      aria-label={`${g.name} played`}
                      onChange={(e) => flip(setGuestOut, guestOutKey(r.playerId, g.name), !e.target.checked)}
                    />
                  </label>
                </li>
          )),
        ])}
      </ul>
      {notes.length > 0 && (
        <p className="small muted who-played-note" data-who-played-note>
          {notes.join(' ')}
        </p>
      )}
      {unconfirmed && <UnconfirmedWarning text={unconfirmed} />}
      <button className="btn block" disabled={busy} data-confirm-played onClick={() => onConfirm([...played], inNow.flatMap((r) => (played.has(r.playerId) ? guestsInRow(r).filter((g) => !guestOn(r, g.name)).map((g) => guestOutKey(r.playerId, g.name)) : [])))}>
        {busy ? 'Saving…' : 'Confirm'}
      </button>
    </div>
  );
}

/** The cents whose Refund button was tapped on this phone, so "Mark refunded" is still there after a reload. */
function readOpened(id: string): boolean {
  try {
    return storageGet(`pb_refund_request_opened_${id}`) === '1';
  } catch {
    return false;
  }
}

/**
 * "Mitchel requested a refund of $14": Refund opens Venmo (the exact amount,
 * the note, addressed if their Venmo is saved; it never marks anything), then
 * "Mark refunded" takes it off their credit and closes the request. "Not now"
 * gives the amount back to their usable credit and closes the card.
 */
export function RefundRequestCard({ ctx, r }: { ctx: AdminCtx; r: RefundRequestView }) {
  const { busy, run } = useRun(ctx);
  const [, bump] = useState(0);
  const pay = venmoRefundUrl(r.venmo, r.cents, CREDIT_NOTE);
  // Zip 190: a player who "Pays another way" is not paid back by Venmo: no Venmo button, Mark refunded right away.
  const another = r.paysAnotherWay === true;
  const tapped = another || readOpened(r.id);
  // Zip 190: the Telegram message's link (/admin?cashout=<request>) brings this card into view, once.
  const card = useCallback(
    (el: HTMLElement | null) => {
      const u = new URL(window.location.href);
      if (!el || u.searchParams.get('cashout') !== r.id) return;
      u.searchParams.delete('cashout');
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
      // After the screen has its height, or there is nothing to scroll yet.
      setTimeout(() => el.scrollIntoView({ block: 'center' }), 100);
    },
    [r.id],
  );
  // The amount on the card goes along: if the player put part of it toward a game since, the server says look again.
  // Instant taps: the card leaves at once (the answer is certain); a failed save brings it back.
  const act = (action: 'refunded' | 'not_now', msg: string) =>
    run(() => api('POST', `/api/admin/refund-requests/${r.id}`, action === 'refunded' ? { action, cents: r.cents } : { action }), msg, {
      key: `refund:${r.id}`,
      patch: (d) => ({ ...d, refundRequests: d.refundRequests.filter((x) => x.id !== r.id) }),
      what: action === 'refunded' ? 'Mark refunded' : 'Not now',
      ...(ctx.d.adminUndo === true ? { undo: true } : {}),
    });
  // Zip 11, Alert cards: a blue (credit) card, the same three buttons under the text (Venmo, then Mark refunded once it was tapped, Not now).
  if (ctx.d.alertCards === true) {
    return (
      <div ref={card}>
      <AlertCard
        tone="blue"
        icon="credit"
        label={`${r.name} asked to cash out`}
        titleAs="h3"
        data={{ 'data-refund-request': r.name }}
        title={`${r.name} asked to cash out ${formatPrice(r.cents)}`}
        sub={another || pay.addressed ? 'Cash out request' : `Cash out request · ${pickInVenmo(r.name, r.venmo)}`}
        actions={
          <>
            {!another && (
              <a
                className="ac-btn"
                href={pay.url}
                data-app-href={pay.appUrl}
                data-refund-venmo
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Pay ${r.name} ${formatPrice(r.cents)} with Venmo`}
                onClick={(e) => {
                  openVenmo(e, pay);
                  storageSet(`pb_refund_request_opened_${r.id}`, '1');
                  bump((x) => x + 1);
                }}
              >
                Venmo
              </a>
            )}
            {tapped && (
              <button className={another ? 'ac-btn' : 'ac-btn ac-out'} disabled={busy} data-mark-refunded onClick={() => act('refunded', `${r.name} cashed out`)}>
                Mark refunded
              </button>
            )}
            <button className="ac-btn ac-out" disabled={busy} data-not-now onClick={() => act('not_now', 'Put off for now')}>
              Not now
            </button>
          </>
        }
      />
      </div>
    );
  }
  return (
    <article ref={card} className="card stack refund-request" aria-label={`${r.name} asked to cash out`} data-refund-request={r.name}>
      <h3>
        {r.name} asked to cash out {formatPrice(r.cents)}
      </h3>
      <div className="finalize-btns">
        {!another && (
          <a
            className="btn"
            href={pay.url}
            data-app-href={pay.appUrl}
            data-refund-venmo
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Pay ${r.name} ${formatPrice(r.cents)} with Venmo`}
            onClick={(e) => {
              openVenmo(e, pay);
              storageSet(`pb_refund_request_opened_${r.id}`, '1');
              bump((x) => x + 1);
            }}
          >
            Cash out
          </a>
        )}
        {tapped && (
          <button className={another ? 'btn' : 'btn secondary'} disabled={busy} data-mark-refunded onClick={() => act('refunded', `${r.name} cashed out`)}>
            Mark refunded
          </button>
        )}
        <button className="link-btn not-now" disabled={busy} data-not-now onClick={() => act('not_now', 'Put off for now')}>
          Not now
        </button>
      </div>
      {!another && !pay.addressed && <p className="small muted">{pickInVenmo(r.name, r.venmo)}</p>}
    </article>
  );
}

/**
 * "Ryan tapped I paid ($14), not confirmed. Dropped out of Tue, Nov 3.": an I paid the organizer never
 * confirmed, on a seat that left the game or a canceled game. Nothing on that seat moved. "Paid" makes it
 * their credit (with any credit still on the seat); "Didn't pay" clears it (credit on the seat goes back).
 */
export function PaymentClaimCard({ ctx, c }: { ctx: AdminCtx; c: AdminDashboard['paymentClaims'][number] }) {
  const { busy, run } = useRun(ctx);
  const answer = (paid: boolean, msg: string) =>
    run(() => api('POST', `/api/admin/sessions/${c.sessionId}/claim`, { playerId: c.playerId, paid }), msg, {
      key: `claim:${c.sessionId}:${c.playerId}`,
      patch: (d) => ({ ...d, paymentClaims: (d.paymentClaims ?? []).filter((x) => !(x.sessionId === c.sessionId && x.playerId === c.playerId)) }),
      what: paid ? 'Paid' : "Didn’t pay",
      ...(ctx.d.adminUndo === true ? { undo: true } : {}),
    });
  // Zip 11, Alert cards: an amber (owes) card: the same words as a title and the rest, Paid and Didn't pay under it.
  if (ctx.d.alertCards === true) {
    const { title, rest } = splitFirst(paymentClaimText(c.name, c.cents, c.why, c.startsAt, ctx.d.group.timezone));
    return (
      <AlertCard
        tone="amber"
        icon="owe"
        label={`${c.name} payment not confirmed`}
        titleAs="h3"
        data={{ 'data-payment-claim': c.name }}
        title={title}
        sub={rest || undefined}
        onX={hide({ kind: 'payment_claim', claim: c })}
        actions={
          <>
            <button className="ac-btn" disabled={busy} data-claim-paid onClick={() => answer(true, `${c.name}’s ${formatPrice(c.cents)} is credit now`)}>
              Paid
            </button>
            <button className="ac-btn ac-out" disabled={busy} data-claim-not-paid onClick={() => answer(false, 'Cleared')}>
              Didn’t pay
            </button>
          </>
        }
      />
    );
  }
  return (
    <article className="card stack payment-claim" aria-label={`${c.name} payment not confirmed`} data-payment-claim={c.name}>
      <h3>{paymentClaimText(c.name, c.cents, c.why, c.startsAt, ctx.d.group.timezone)}</h3>
      <div className="finalize-btns">
        <button className="btn secondary" disabled={busy} data-claim-paid onClick={() => answer(true, `${c.name}’s ${formatPrice(c.cents)} is credit now`)}>
          Paid
        </button>
        <button className="link-btn not-now" disabled={busy} data-claim-not-paid onClick={() => answer(false, 'Cleared')}>
          Didn’t pay
        </button>
      </div>
    </article>
  );
}

/** The card's buttons and lists are their own file (VenmoPay.tsx, shared with Settings), fetched only when there is such a card. */
const VenmoHome = onTap<{ ctx: AdminCtx; c: VenmoCard }>(() => import('./VenmoPay').then((m) => m.VenmoHome), () => {});

/**
 * Zip 186 (🎾186.venmo): "Vic Lane sent $14" / "Dec 22 · note not readable", a Venmo payment the site could not match by itself (server/venmoCards.ts):
 * the same actions as the Venmo card in Settings, without a tap to open them. Zip 182: a second payment for a spot already paid ("Already paid ·
 * Tue, Dec 22") has only an X.
 */
export function VenmoCardCard({ ctx, c }: { ctx: AdminCtx; c: VenmoCard }) {
  const { busy, run } = useRun(ctx);
  const title = venmoCardTitle(c);
  const again = c.action === 'again';
  const sub = again ? c.sub : c.at && `${venmoDay(c.at, ctx.d.group.timezone, Date.parse(ctx.d.now))} · ${c.why}`;
  const close = () =>
    run(() => api('POST', `/api/admin/venmo-card/${c.id}`, { action: 'ignore' }), undefined, {
      key: `venmo:${c.id}`,
      patch: (d) => ({ ...d, venmoCards: (d.venmoCards ?? []).filter((x) => x.id !== c.id) }),
      what: 'Ignore',
    });
  return (
    <AlertCard
      tone="amber"
      icon="owe"
      label={title}
      titleAs="h3"
      data={{ 'data-venmo-card': c.id }}
      title={title}
      sub={sub || undefined}
      onX={again ? () => void (busy || close()) : hide({ kind: 'venmo_card', card: c })}
      xLabel={again ? `${title}, ${c.sub}` : undefined}
    >
      {!again && (
        // The room its buttons take, so nothing below moves when their file lands.
        <div className="vp-home" style={{ marginTop: 10, minHeight: c.pick?.likely === undefined ? 44 : 102 }}>
          <VenmoHome ctx={ctx} c={c} />
        </div>
      )}
    </AlertCard>
  );
}

/**
 * Zip 160 (🎾160.paid): "Check Ryan’s $14" / "Tue, Dec 15. Opened Venmo, nothing in your email yet." An I paid (now also sent by Open Venmo
 * or Copy Venmo on the Pay sheet) that no Venmo email has matched, 5 minutes after the tap (at once, "Tapped I paid.", for a player with
 * "Pays another way" on). Paid is the organizer's own Mark paid on the seat (it confirms the I paid) or the ticket's Paid; Not paid is the
 * seat's Didn't pay (the player owes it again: their owe card comes back) or the ticket's Didn't pay (its spot goes, as it always did).
 */
export function PayCheckCard({ ctx, c }: { ctx: AdminCtx; c: PayCheck }) {
  const { busy, run } = useRun(ctx);
  const tz = ctx.d.group.timezone;
  const answer = (paid: boolean) =>
    run(
      () =>
        c.kind === 'game'
          ? api('POST', `/api/admin/sessions/${c.sessionId}/payment`, { playerId: c.playerId, paid, ...(c.seen ? { seen: c.seen } : {}) })
          : api('POST', `/api/admin/tournament/${c.tournamentId}/ticket`, { playerId: c.playerId, action: paid ? 'confirm' : 'reject', cents: c.cents }),
      paid ? `${c.name} paid` : `${c.name} owes ${formatPrice(c.cents)}`,
      {
        key: `check:${c.key}`,
        patch: (d) => ({ ...d, payChecks: (d.payChecks ?? []).filter((x) => x.key !== c.key) }),
        what: paid ? 'Paid' : 'Not paid',
      },
    );
  return (
    <AlertCard
      tone="amber"
      icon="owe"
      label={payCheckTitle(c)}
      titleAs="h3"
      data={{ 'data-pay-check': c.key }}
      title={payCheckTitle(c)}
      sub={payCheckSub(c, tz)}
      onX={hide({ kind: 'pay_check', check: c })}
      actions={
        <>
          <button className="ac-btn" disabled={busy} data-check-paid onClick={() => answer(true)}>
            Paid
          </button>
          <button className="ac-btn ac-out" disabled={busy} data-check-not-paid onClick={() => answer(false)}>
            Not paid
          </button>
        </>
      }
    />
  );
}
