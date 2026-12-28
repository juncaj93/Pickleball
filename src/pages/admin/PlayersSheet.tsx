import { lazy, type ReactNode, type RefObject, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AdminGuest, AdminRosterEntry, AdminSessionView } from '../../../shared/api';
import { MAX_GUESTS, namesAnd } from '../../../shared/guestSpot';
import { formatPrice } from '../../../shared/money';
import { DB_LIMIT_MESSAGE } from '../../../shared/zip10';
import { formatTime } from '../../../shared/time';
import { viewFlat } from '../../../shared/gameLength';
import { api } from '../../lib';
import { ConfirmDialog, Pickleball, Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import { opTap } from './action';
import { guestsInRow, seatNames, sharesOf, undoTakesAll, owesNow, withOwes } from './moneyList';
import { RemindList } from './MoneyV2';
import { ReworkRemind } from './MoneyReworkParts';
import { RowRequest } from './VenmoRequest';
import { payChip, payMoneyLine, useRosterOps } from './Sessions';
import { lateFeeLine } from './LateFees';
import { lateRowWords } from './lateRow';
import { MAX_PLAYERS_LIMIT } from '../../../shared/spots';
import '../../players-sheet.css';
import '../../guest-spot.css';

// Zip 187: loaded only when "Add a guest" opens. A file that will not load: the sheet as before.
const PastGuests = lazy(() => import('./PastGuests').catch(() => ({ default: () => null })));

/**
 * Zip 200: names sit 4 across; a name that does not fit one cell takes two (data-wide), and one too long even for two wraps (data-wrap).
 * Measured, not guessed from the letter count, so big text and narrow phones are right too. `names` null: the list is closed.
 */
function useWideNames(ref: RefObject<HTMLUListElement | null>, names: string | null) {
  useLayoutEffect(() => {
    const ul = ref.current;
    if (!ul || names === null) return;
    const fit = () => {
      for (const li of ul.children as HTMLCollectionOf<HTMLElement>) {
        delete li.dataset.wide;
        delete li.dataset.wrap;
        const btn = li.firstElementChild as HTMLElement;
        if (btn.scrollWidth <= btn.clientWidth) continue;
        li.dataset.wide = '';
        if (btn.scrollWidth > btn.clientWidth) li.dataset.wrap = '';
      }
    };
    fit();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    watch?.observe(ul);
    void document.fonts?.ready.then(fit);
    return () => watch?.disconnect();
  }, [ref, names]);
}

/**
 * The "Players · Thu, Nov 12" sheet, redone (PLAYERS_SHEET_REDO, Zip 32, Alex's mock mocks/1_players_sheet). Everything on it is an action the
 * old sheet or the money card already has, run by the same code:
 *   - Remind: the Remind sheet the Home money card opens (the Money rework's, or the older list, whichever that card opens).
 *   - Mark paid and Request: the Home money card's own call and its own Request link (VenmoRequest.tsx RowRequest), same Undo.
 *   - Remove (in the three-dot menu): the old Remove, same question, same 5-second Undo (Sessions.tsx useRosterOps).
 *   - Add: the old Give spot (same call, same rules, same refusal messages), for several names one after the other.
 * The sheet draws only what the server sent; nothing here changes a price, a seat or a credit.
 */
export function PlayersSheet({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  const toast = useToast();
  const ops = useRosterOps(ctx, s);
  const { busy, run, removing, setRemoving, held, removeHeld, live, act, others, full } = ops;
  const [remind, setRemind] = useState(false);
  // Zip 200: "Add someone" is closed every time the sheet opens; the sort starts at Most games.
  const [addOpen, setAddOpen] = useState(false);
  const [byName, setByName] = useState(false);
  const chipsRef = useRef<HTMLUListElement>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Zip 42 "Guest spot": "Add a guest" (the host's row menu, while the switch is on) and the organizer's "Remove guest".
  const guestOn = ctx.d.guestSpot === true;
  const [guestFor, setGuestFor] = useState<AdminRosterEntry | null>(null);
  const [guestName, setGuestName] = useState('');
  const [unGuest, setUnGuest] = useState<{ host: AdminRosterEntry; guest: AdminGuest } | null>(null);
  const canceled = s.state.flags.canceled;
  const fin = s.finalized;
  const meId = ctx.d.me?.id ?? null;

  // The host (the organizer) is never a row here: they pay the venue, and their own In / Out is on the game card.
  // A seat that left but still owes (or paid) a late fee is counted in "x of y paid" by the server, so it is a row here too (the old Money list has it).
  const isFee = (r: AdminRosterEntry) => !!r.lateFee && r.status !== 'confirmed' && r.status !== 'waitlisted';
  const listed = s.roster.filter((r) => !r.isOrganizer && (r.status === 'confirmed' || r.status === 'waitlisted' || isFee(r)));
  const declined = s.roster.filter((r) => !r.isOrganizer && r.status === 'declined');
  // Zip 179 (Alex): up to 3 guests a player, also once the game started, and after Finalize for a host who played (at the final price). A guest
  // comes off any time before Finalize; after it only one added since (the others take a Reopen).
  const canAdd = (r: AdminRosterEntry) => guestOn && !canceled && r.status === 'confirmed' && !held.has(r.playerId) && (!fin || r.played === true) && guestsInRow(r).length < MAX_GUESTS && s.confirmedCount < MAX_PLAYERS_LIMIT;
  const canTakeOff = (g: AdminGuest) => !canceled && (!fin || g.after === true);
  // Zip 133 (Alex): the organizer brings a guest under his own name. His own row shows (first) only while he is in and Guest spot is on, or
  // while his guest is in: its three dots hold "Add a guest", and the guest's row "Remove guest". No money on either row: he pays the venue,
  // so the guest's share is his court cost, never owed by anyone. Guest spot off and no guest of his: this sheet is exactly as before.
  const orgRow = s.roster.find((r) => r.isOrganizer && r.status === 'confirmed' && (guestOn || guestsInRow(r).length > 0));
  const owing = (r: AdminRosterEntry) => (r.lateFee ? !r.lateFee.paid && r.owesCents > 0 : !canceled && r.status === 'confirmed' && r.paymentStatus === 'unpaid' && r.owesCents > 0);
  const anyOwes = listed.some((r) => owing(r) || owesNow(r) > 0);
  const price = fin ? fin.priceCents : viewFlat(s, ctx.d.group.settings.pricePerPlayerCents);
  // One share of this game (a give-back only ever moves whole shares).
  const flatCents = viewFlat(s, ctx.d.group.settings.pricePerPlayerCents);

  // The names to tap: everyone eligible and not in the game. Zip 200: most games played first (players[].played, already in the dashboard) or A to Z.
  const chips = others
    .filter((p) => p.id !== meId)
    .sort((a, b) => (byName ? 0 : b.played - a.played) || a.name.localeCompare(b.name));
  useWideNames(chipsRef, addOpen ? chips.map((p) => p.name).join('\u0001') : null);
  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const chosen = chips.filter((p) => picked.has(p.id));

  const fullWords = DB_LIMIT_MESSAGE;
  const spotsLeft = Math.max(0, MAX_PLAYERS_LIMIT - s.confirmedCount);
  async function add() {
    if (chosen.length === 0) return;
    // A full game says so, with the server's own words (the old Give spot was a grayed button with no word).
    if (full) {
      toast(fullWords, 'error');
      return;
    }
    // More names than free seats: nothing is added, the picks stay, and it says how many fit (the saves are held 5 seconds for Undo, so the server's
    // "full" for the extra names would only come after the others already showed "got a spot").
    if (chosen.length > spotsLeft) {
      toast(`Only ${spotsLeft} spot${spotsLeft === 1 ? '' : 's'} left. Pick ${spotsLeft === 1 ? 'one name' : `${spotsLeft} names`} or fewer.`, 'error');
      return;
    }
    setPicked(new Set());
    setAddOpen(false);
    for (const p of chosen) {
      // The same call and words as Give spot. If the server says no (the game filled up), it says why and the rest are not tried.
      if (!(await act(p.id, 'confirm', `${p.name} got a spot`))) break;
    }
  }

  async function addGuest() {
    const host = guestFor;
    const name = guestName.trim();
    if (!host || !name) return;
    setGuestFor(null);
    setGuestName('');
    let said = '';
    const ok = await run(async () => {
      const d = await api<{ guest: { name: string; status: string } }>('POST', `/api/admin/sessions/${s.id}/guest`, { playerId: host.playerId, name });
      said = d.guest.status === 'waitlisted' ? `${d.guest.name} is on the waitlist behind ${host.name}` : host.isOrganizer ? `${d.guest.name} added as your guest` : `${d.guest.name} added to ${host.name}’s tab`;
    });
    if (ok && said) toast(said);
  }
  async function removeGuest(host: AdminRosterEntry, guest: AdminGuest) {
    let said = '';
    const ok = await run(async () => {
      const d = await api<{ creditBackCents: number }>('POST', `/api/admin/sessions/${s.id}/guest/remove`, { playerId: host.playerId, guest: guest.name });
      const what = guest.status === 'late' ? `${guest.name}’s spot cleared.` : `${guest.name} removed.`;
      said = d.creditBackCents > 0 ? `${what} ${formatPrice(d.creditBackCents)} back to ${host.name} as credit.` : what;
    });
    if (ok && said) toast(said);
  }

  /** Round 2: one person's $14 of a pair, on the host's tab (server/guestActions.ts setGuestShare). */
  async function markShare(host: AdminRosterEntry, guest: AdminGuest | null, paid: boolean) {
    const name = guest ? guest.name : host.name;
    // A payment with credit on it, or a finalized game: the host's undo takes the whole seat back, and the toast names the guests too.
    if (!guest && !paid && undoTakesAll(s, host)) {
      await run(() => api('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: host.playerId, paid: false, seen: host.moneySeen }), `${seatNames(host)} unmarked`);
      return;
    }
    await run(
      () => api('POST', `/api/admin/sessions/${s.id}/guest/share`, { playerId: host.playerId, ...(guest ? { who: 'guest', guest: guest.name } : { who: 'host' }), paid }),
      paid ? `${name} marked paid` : `${name} unmarked`,
    );
  }

  // The guest in the "Remove Sam?" question, their host, and whether that guest's share is paid (then it comes back as the host's credit).
  const off = unGuest?.guest;
  const offHost = unGuest?.host;
  const offPaid = !!off && !!offHost && (off.paid ?? (offHost.paymentStatus === 'paid' && !offHost.refundedAt));
  /** The guests who come off with the host in the Remove question. */
  const goneToo = removing ? guestsInRow(removing).map((g) => g.name) : [];

  const markPaid = (r: AdminRosterEntry, said?: string) =>
    void run(
      () => api('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: r.playerId, paid: true, seen: r.moneySeen, cents: r.owesCents, ...(r.extCents ? { extCents: r.extCents } : {}) }),
      said ?? `${r.name} marked paid`,
      opTap({ kind: 'paid', sessionId: s.id, playerId: r.playerId }, 'Mark paid'),
    );

  return (
    <div className="ps" data-players-sheet>
      <div className="ps-summary" data-ps-summary>
        <p className="ps-count">
          {s.payableCount > 0 ? (
            <>
              <b>
                {s.paidCount} of {s.payableCount} paid
              </b>
              <span className="ps-each"> · {formatPrice(price)} each</span>
            </>
          ) : (
            <>
              <b>{canceled ? 'Canceled' : 'Nobody to pay yet'}</b>
              {!canceled && <span className="ps-each"> · {formatPrice(price)} each</span>}
            </>
          )}
        </p>
        {anyOwes && !canceled && (
          <button type="button" className="ps-remind" data-ps-remind onClick={() => setRemind(true)}>
            Remind
          </button>
        )}
      </div>

      {!live && (
        <p className="ps-closed" data-ps-closed>
          {canceled ? 'Canceled. View only.' : 'Closed. Players cannot be added or removed.'}
        </p>
      )}

      {declined.length > 0 && (
        <p className="ps-declined" data-ps-declined>
          <span className="ps-dot" aria-hidden="true" />
          <span>
            {declined.map((r, i) => (
              <span key={r.playerId}>
                <b>{r.name}</b>
                {i < declined.length - 1 ? ', ' : ''}
              </span>
            ))}{' '}
            declined
          </span>
        </p>
      )}

      {listed.length === 0 && !orgRow ? (
        <p className="ps-empty">Nobody has signed up yet.</p>
      ) : (
        <ul className="ps-card" aria-label="Players in this game" data-ps-list>
          {orgRow && <OrgRows r={orgRow} canceled={canceled} shareCents={price} canAdd={canAdd(orgRow)} canTakeOff={canTakeOff} onAdd={() => setGuestFor(orgRow)} onRemove={(guest) => setUnGuest({ host: orgRow, guest })} />}
          {listed.map((r) => {
            const isHeld = held.has(r.playerId);
            // Zip 42 round 2 (Alex): a host and the guest are one group, each person with their own paid line (the money is still one record on
            // the host's seat). `pm`: the pair's own money (both in, a game that is on, no late fee). Every row without a guest: exactly as before.
            // Zip 49: a host who dropped late with the guest's share still on the debt keeps the guest's row under them too (no buttons on it: the
            // money is the host's), so "owes $28" reads as the two of them.
            const guests = r.guests ?? [];
            const guestIn = guestsInRow(r);
            // A guest removed late whose spot no one has taken, on a host who is still in: a row of its own only next to a guest who is in.
            const owedOnly = r.status === 'confirmed' && !guestIn.length ? guests : [];
            const latePair = guests.length > 0 && !guestIn.length && r.status !== 'confirmed' && !isHeld;
            const pair = (guestIn.length > 0 || latePair) && !isHeld;
            const pm = pair && !canceled ? (sharesOf(r)?.host ?? null) : null;
            // Zip 49 (Alex): a late fee's row says the money in plain words (src/pages/admin/lateRow.ts).
            const late = !isHeld && !pm ? lateRowWords(r, flatCents) : null;
            const paid = !isHeld && !late && (pm ? pm.paid : r.lateFee ? r.lateFee.paid : r.status === 'confirmed' && r.paymentStatus === 'paid' && !r.refundedAt);
            const owes = !isHeld && !late && (pm ? !pm.paid : owing(r));
            const canEdit = live && !isHeld && (r.status === 'confirmed' || r.status === 'waitlisted');
            const chip = r.status === 'confirmed' ? payChip(r, s) : null;
            // Wide actions (two buttons, or a long chip such as "Paid with credit") drop under the name on a narrow screen; a plain "Paid" stays beside it.
            // (A late row has two lines of its own: its chip or button always goes under them on a narrow phone.)
            // Zip 179 (Alex): one Request per player, for all they still owe. Paid themselves with a guest who is not: it sits next to Paid.
            const alsoRequest = paid && !!pm && owesNow(r) > 0 && ctx.d.venmoRequest === true;
            const wide = !isHeld && (owes || alsoRequest || !!late || (!paid && !!chip) || (paid && chip?.label === 'Paid with credit'));
            const state = isHeld ? 'removed' : late ? (late.chip ? 'paid' : late.button ? 'owes' : 'other') : paid ? 'paid' : owes ? 'owes' : 'other';
            const hostRow = (
              <li key={r.playerId} className="ps-row" data-ps-row={r.name} data-ps-long={longName(r.name) || undefined} data-ps-wide={wide || undefined} data-ps-state={state}>
                <span className="ps-ball" aria-hidden="true">
                  <Pickleball />
                </span>
                <div className="ps-who">
                  <strong className="ps-name">{r.name}</strong>
                  {isHeld ? (
                    <span className="ps-sub">Removed</span>
                  ) : late ? (
                    <>
                      <span className={`ps-sub${late.chip || !late.button ? '' : ' ps-owes'}`} data-ps-late-line>
                        {late.line}
                      </span>
                      {late.note && (
                        <span className="ps-sub ps-late-note" data-ps-late-note>
                          {late.note}
                        </span>
                      )}
                    </>
                  ) : pm && paid ? null : paid ? (
                    <span className="ps-sub" data-ps-paid-line>
                      {r.lateFee ? lateFeeLine(r) : paidLine(r, tz)}
                    </span>
                  ) : pm ? (
                    <span className="ps-sub ps-owes" data-ps-owes-line>
                      Owes {formatPrice(pm.owesCents + (r.extCents ?? 0))}
                    </span>
                  ) : owes ? (
                    <span className="ps-sub ps-owes" data-ps-owes-line>
                      Owes {formatPrice(r.owesCents + (r.extCents ?? 0))}
                      {/* Zip 42: the guest's share is on this tab. */}
                      {guestIn.length ? <span className="ps-with-guest"> (with {namesAnd(guestIn.map((g) => g.name))})</span> : null}
                      {/* Round 3: a guest removed late whose spot no one has taken yet. */}
                      {owedOnly.length ? <span className="ps-with-guest" data-ps-guest-owed> (incl. {namesAnd(owedOnly.map((g) => `${g.name}’s`))} spot{owedOnly.length > 1 ? 's' : ''})</span> : null}
                      {/* Zip 31: extra time riding on this game; Mark paid takes both. */}
                      {r.extCents ? ` (incl. ${formatPrice(r.extCents)} extra time)` : ''}
                      {r.lateFee ? <span className="ps-fee"> · {lateFeeLine(r)?.split(' · ')[0]}</span> : null}
                    </span>
                  ) : (
                    <span className="ps-sub">{payMoneyLine(r, s, tz) || 'Confirmed'}</span>
                  )}
                </div>
                <div className="ps-acts">
                  {late?.chip && (
                    <span className="ps-chip ps-paid" data-ps-paid-chip>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m3.6 8.4 2.8 2.8 6-6.4" />
                      </svg>
                      {late.chip}
                    </span>
                  )}
                  {late?.button && (
                    <>
                      <button
                        type="button"
                        className="ps-btn ps-amber"
                        disabled={busy}
                        data-ps-markpaid={r.name}
                        {...(late.button.giveBack ? { 'data-ps-giveback': r.name } : {})}
                        aria-label={late.button.giveBack ? `${late.button.label} to ${r.name}` : `Mark ${r.name} paid`}
                        onClick={() => markPaid(r, late.button!.giveBack ? `${late.button!.label.replace('Give back ', '')} back to ${r.name} as credit` : undefined)}
                      >
                        {late.button.label}
                      </button>
                      {late.request && ctx.d.venmoRequest === true && <RowRequest ctx={ctx} s={s} r={r} />}
                    </>
                  )}
                  {paid && (
                    <span className="ps-chip ps-paid" data-ps-paid-chip>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m3.6 8.4 2.8 2.8 6-6.4" />
                      </svg>
                      {pm ? `Paid ${formatPrice(pm.shareCents)}` : chip?.label === 'Paid with credit' ? 'Paid with credit' : 'Paid'}
                    </span>
                  )}
                  {alsoRequest && <RowRequest ctx={ctx} s={s} r={withOwes(r)} />}
                  {owes && (
                    <>
                      <button
                        type="button"
                        className="ps-btn ps-amber"
                        disabled={busy}
                        data-ps-markpaid={r.name}
                        aria-label={`Mark ${r.name} paid`}
                        onClick={() => (pm ? void markShare(r, null, true) : markPaid(r))}
                      >
                        Mark paid
                      </button>
                      {ctx.d.venmoRequest === true && <RowRequest ctx={ctx} s={s} r={r} />}
                    </>
                  )}

                  {!isHeld && !late && !paid && !owes && chip && (
                    <span className={`ps-chip ps-${chip.tone}`}>{chip.label}</span>
                  )}
                </div>
                {canEdit || canAdd(r) ? (
                  <RowMenu
                    name={r.name}
                    onRemove={canEdit ? () => setRemoving(r) : undefined}
                    onAddGuest={canAdd(r) ? () => setGuestFor(r) : undefined}
                    onUnpay={pm && pm.paid ? () => void markShare(r, null, false) : undefined}
                    onClearGuests={owedOnly.filter(canTakeOff).map((g) => ({ guest: g.name, run: () => setUnGuest({ host: r, guest: g }) }))}
                  />
                ) : (
                  <span className="ps-dots-gap" aria-hidden="true" />
                )}
              </li>
            );
            if (!pair) return hostRow;
            const guestRow = (gst: AdminGuest, i: number) => {
            const gm = pm && gst.shareCents !== undefined ? { cents: gst.shareCents, owes: gst.owesCents ?? 0 } : null;
            const gPaid = !!gm && gst.paid === true;
            const spotOwed = gst.status === 'late' && !latePair;
            // The guest's row, right under the host: "Guest of Parker · owes $14" and its own Mark paid (Zip 179: the one Request is on the host's row).
            return (
              <li key={`${r.playerId}:guest${i}`} className="ps-row ps-guest-row" data-ps-guest={gst.name} data-ps-state={gm ? (gPaid ? 'paid' : 'owes') : 'guest'}>
                <span className="ps-link" aria-hidden="true" />
                <span className="ps-ball" aria-hidden="true">
                  <Pickleball />
                </span>
                <div className="ps-who">
                  <strong className="ps-name">{gst.name}</strong>
                  <span className="ps-sub" data-ps-guest-line>
                    <span className="ps-guest-of">Guest of {r.name}</span>

                    {gst.played === false ? ' · did not play' : ''}
                    {latePair ? ' · late drop' : spotOwed ? ' · removed late' : ''}
                    {gm && !gPaid ? (
                      <>
                        {' · '}
                        <span className="ps-owes">owes {formatPrice(gm.owes)}</span>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="ps-acts">
                  {gm && gPaid && (
                    <span className="ps-chip ps-paid" data-ps-paid-chip>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m3.6 8.4 2.8 2.8 6-6.4" />
                      </svg>
                      Paid {formatPrice(gm.cents)}
                    </span>
                  )}
                  {gm && !gPaid && (
                    <>
                      <button type="button" className="ps-btn ps-amber" disabled={busy} data-ps-markpaid={gst.name} aria-label={`Mark ${gst.name} paid (on ${r.name}’s tab)`} onClick={() => void markShare(r, gst, true)}>
                        Mark paid
                      </button>
                    </>
                  )}
                </div>
                {canTakeOff(gst) && !latePair ? (
                  <RowMenu name={gst.name} removeLabel={spotOwed ? 'Clear spot' : 'Remove guest'} onRemove={() => setUnGuest({ host: r, guest: gst })} onUnpay={gPaid ? () => void markShare(r, gst, false) : undefined} />
                ) : (
                  <span className="ps-dots-gap" aria-hidden="true" />
                )}
              </li>
            );
            };
            return (
              <li key={`${r.playerId}:pair`} className="ps-pair" data-ps-pair={r.name}>
                <ul className="ps-pair-rows" aria-label={`${r.name} and guest${guests.length > 1 ? 's' : ''} ${namesAnd(guests.map((g) => g.name))}`}>
                  {hostRow}
                  {guests.map(guestRow)}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      {live && chips.length > 0 && (
        <section className="ps-add" aria-label="Add someone" data-ps-add>
          <div className="ps-add-head">
            <button type="button" className="ps-add-bar" data-ps-add-bar aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
              <span>Add someone</span>
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={addOpen ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} />
              </svg>
            </button>
            {addOpen && (
              <button type="button" className="ps-sort" data-tap-repeat data-ps-sort={byName ? 'name' : 'games'} aria-label={`Sorted ${byName ? 'A to Z' : 'by most games'}. Tap to sort ${byName ? 'by most games' : 'A to Z'}.`} onClick={() => setByName((v) => !v)}>
                {byName ? 'A to Z' : 'Most games'} <span aria-hidden="true">⇅</span>
              </button>
            )}
          </div>
          {addOpen && (
            <ul className="ps-chips" ref={chipsRef}>
              {chips.map((p) => (
                <li key={p.id}>
                  <button type="button" className="ps-pick" aria-pressed={picked.has(p.id)} data-ps-chip={p.name} onClick={() => toggle(p.id)}>
                    <span>{p.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {addOpen && chosen.length > 0 && (
            <div className="ps-add-foot">
              <button type="button" className="ps-add-btn" data-ps-add-btn disabled={busy} onClick={() => void add()}>
                {chosen.length === 1 ? `Add ${chosen[0].name}` : `Add ${chosen.length} players`}
              </button>
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        open={!!removing}
        title={`Remove ${removing?.name}?`}
        body={
          // Zip 42: the host's guest comes off with them (mock admin_pair_5).
          removing && goneToo.length === 1
            ? `${goneToo[0]} is ${removing.name}’s guest, so ${goneToo[0]} comes off too. Both ${formatPrice(price)} shares are removed.`
            : removing && goneToo.length > 1
            ? `${namesAnd(goneToo)} are ${removing.name}’s guests, so they come off too. All ${goneToo.length + 1} ${formatPrice(price)} shares are removed.`
            : "They’ll show as withdrawn. If they held a spot, it opens up for someone else."
        }
        confirmLabel={goneToo.length === 1 ? 'Remove both' : goneToo.length > 1 ? `Remove all ${goneToo.length + 1}` : 'Remove'}
        danger
        busy={busy}
        onConfirm={() => {
          if (removing) removeHeld(removing);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />

      {/* Zip 42 "Guest spot": Add a guest (first name only) and the organizer's Remove guest. */}
      {/* (Only drawn while the switch is on, or a guest exists: with neither, this sheet is main's HTML exactly.) */}
      {guestOn && (
      <Sheet open={!!guestFor} title={`Add a guest · ${guestFor?.name ?? ''}`} onClose={() => setGuestFor(null)}>
        {guestFor && (
          <form
            className="stack ps-guest-form"
            data-ps-guest-form
            onSubmit={(e) => {
              e.preventDefault();
              void addGuest();
            }}
          >
            <label className="field ps-guest-label">
              Guest’s first name
              <input type="text" data-ps-guest-input autoComplete="off" autoCapitalize="words" maxLength={20} value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </label>
            <Suspense fallback={null}>
              <PastGuests hostId={guestFor.playerId} hostName={guestFor.name} taken={s.roster.flatMap((r) => guestsInRow(r).map((g) => g.name))} value={guestName} onPick={setGuestName} />
            </Suspense>
            <p className="ps-guest-note">
              {guestFor.isOrganizer
                ? `You cover their ${formatPrice(price)}. Nobody else pays for them.`
                : guestFor.paymentStatus === 'paid' && !guestFor.refundedAt
                ? `Their ${formatPrice(price)} goes on ${guestFor.name}’s tab. ${guestFor.name} will owe ${formatPrice(price)} more.`
                : `Their ${formatPrice(price)} goes on ${guestFor.name}’s tab. ${guestFor.name} will owe ${formatPrice(guestFor.owesCents + price)}.`}
            </p>
            <div className="btn-row confirm-row">
              <button type="button" className="btn secondary" onClick={() => setGuestFor(null)}>
                Cancel
              </button>
              <button type="submit" className="btn" data-ps-guest-add disabled={busy || guestName.trim() === ''}>
                {guestName.trim() ? `Add ${guestName.trim().split(/\s+/)[0]}` : 'Add guest'}
              </button>
            </div>
          </form>
        )}
      </Sheet>
      )}
      {s.roster.some((r) => !!r.guests?.length) && (
      <ConfirmDialog
        open={!!unGuest}
        title={off?.status === 'late' ? `Clear ${off.name}’s spot?` : `Remove ${off?.name ?? 'guest'}?`}
        cancelLabel={off?.status === 'late' ? 'Keep it' : `Keep ${off?.name ?? 'guest'}`}
        body={
          !off || !offHost
            ? ''
            : off.status === 'late'
            ? offPaid
              ? `${offHost.name} gets ${formatPrice(price)} back as credit for ${off.name}’s spot.`
              : `${offHost.name} won’t owe ${formatPrice(price)} for ${off.name}’s spot any more.`
            : offHost.isOrganizer
            ? `${off.name}’s spot opens up.`
            : offPaid
            ? `${off.name} comes off ${offHost.name}’s tab. ${off.name}’s ${formatPrice(price)} goes to ${offHost.name}’s credit.`
            : `${off.name} comes off ${offHost.name}’s tab. ${offHost.name} owes ${formatPrice(price)} less.`
        }
        confirmLabel={off?.status === 'late' ? 'Clear' : `Remove ${off?.name ?? 'guest'}`}
        danger
        busy={busy}
        onConfirm={() => {
          if (unGuest) void removeGuest(unGuest.host, unGuest.guest);
          setUnGuest(null);
        }}
        onCancel={() => setUnGuest(null)}
      />
      )}

      {/* The same Remind sheet the Home money card opens (one tap per person, "Text all" with the Money rework). */}
      {ctx.d.moneyRework === true ? (
        <ReworkRemind ctx={ctx} s={s} open={remind} onClose={() => setRemind(false)} />
      ) : (
        <Sheet open={remind} title={`Remind · ${remindDay(ctx, s)}`} onClose={() => setRemind(false)}>
          {remind && <RemindList ctx={ctx} s={s} />}
        </Sheet>
      )}
    </div>
  );
}

function remindDay(ctx: AdminCtx, s: AdminSessionView): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: ctx.d.group.timezone, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(s.startsAt));
}

/** A name with a long word in it ('Christopher'): its Mark paid and Request go under it sooner, so the name is never broken mid-word. */
const longName = (name: string) => name.split(/\s+/).some((w) => w.length > 9) || name.length > 16;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * The grey line on a paid row: who marked it paid and when, from what the site records. A player's own "I paid" (still waiting for your
 * Mark paid) is "Marked paid by Mitchel"; credit that covered the seat is "Paid with credit"; any other paid seat was marked by the organizer.
 */
function paidLine(r: AdminRosterEntry, tz: string): ReactNode {
  // The time never splits ("6:00" and "PM" stay together), and it moves down whole when the line is narrow.
  const at = r.paidAt ? <span className="ps-time"> · {formatTime(r.paidAt, tz).replace(' ', '\u00a0')}</span> : null;
  const who = r.selfPaid ? `Marked paid by ${firstName(r.name)}` : r.creditCents > 0 && r.creditCents >= (r.paymentAmountCents ?? 0) ? 'Paid with credit' : 'You marked it paid';
  return (
    <>
      {who}
      {at}
    </>
  );
}

/** The small three-dot menu at the end of a row. It holds Remove. Opens under the dots, or above them when there is no room below. */
/**
 * Zip 133: the organizer's own row (and his guest's, right under it, as one tinted pair like any host and guest). No paid line, no Mark paid,
 * no Request: he pays the venue, and his guest's share is part of that. "Add a guest" in his three dots (up to 3 guests, Zip 179),
 * "Remove guest" in the guest's. No Remove for him: his own In / Out is on the game card.
 */
function OrgRows({ r, canAdd, canTakeOff, canceled, shareCents, onAdd, onRemove }: { r: AdminRosterEntry; canAdd: boolean; canTakeOff: (g: AdminGuest) => boolean; canceled: boolean; shareCents: number; onAdd: () => void; onRemove: (g: AdminGuest) => void }) {
  const guests = guestsInRow(r);
  const host = (
    <li key={r.playerId} className="ps-row" data-ps-row={r.name} data-ps-org data-ps-state="other">
      <span className="ps-ball" aria-hidden="true">
        <Pickleball />
      </span>
      <div className="ps-who">
        <strong className="ps-name">
          {r.name}
          <span className="ps-you"> (you)</span>
        </strong>
        <span className="ps-sub">Pays the venue</span>
      </div>
      <div className="ps-acts" />
      {canAdd ? <RowMenu name={r.name} onAddGuest={onAdd} /> : <span className="ps-dots-gap" aria-hidden="true" />}
    </li>
  );
  if (!guests.length) return host;
  const guestRow = (gst: AdminGuest, i: number) => (
    <li key={`${r.playerId}:guest${i}`} className="ps-row ps-guest-row" data-ps-guest={gst.name} data-ps-org-guest data-ps-state="guest">
      <span className="ps-link" aria-hidden="true" />
      <span className="ps-ball" aria-hidden="true">
        <Pickleball />
      </span>
      <div className="ps-who">
        <strong className="ps-name">{gst.name}</strong>
        <span className="ps-sub" data-ps-guest-line>
          <span className="ps-guest-of">Guest of {r.name}</span>
          {gst.played === false ? ' · did not play' : canceled ? '' : ` · You cover ${formatPrice(shareCents)}`}
        </span>
      </div>
      <div className="ps-acts" />
      {canTakeOff(gst) ? <RowMenu name={gst.name} removeLabel="Remove guest" onRemove={() => onRemove(gst)} /> : <span className="ps-dots-gap" aria-hidden="true" />}
    </li>
  );
  return (
    <li className="ps-pair" data-ps-pair={r.name}>
      <ul className="ps-pair-rows" aria-label={`${r.name} and guest${guests.length > 1 ? 's' : ''} ${namesAnd(guests.map((g) => g.name))}`}>
        {host}
        {guests.map(guestRow)}
      </ul>
    </li>
  );
}

function RowMenu({
  name,
  onRemove,
  onAddGuest,
  onUnpay,
  onClearGuests = [],
  removeLabel = 'Remove',
}: {
  name: string;
  /** Zip 133: missing on the organizer's own row (his In / Out is on the game card). */
  onRemove?: () => void;
  onAddGuest?: () => void;
  /** Zip 42 round 2: "Didn't pay?" for one person of a pair (their $14 comes off the host's tab). */
  onUnpay?: () => void;
  /** Zip 42 round 3: the host still owes a guest's spot removed late: "Clear Sam's spot" (the $14 comes off). */
  onClearGuests?: { guest: string; run: () => void }[];
  removeLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const el = pop.current;
    const box = wrap.current;
    if (!el || !box) return;
    // The scrolling body of the sheet is the edge to stay inside.
    const body = box.closest('.sheet-body');
    const edge = body ? body.getBoundingClientRect().bottom : window.innerHeight;
    const dots = box.getBoundingClientRect();
    setUp(dots.bottom + el.offsetHeight + 8 > Math.min(edge, window.innerHeight));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: Event) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open]);
  return (
    <span
      className="ps-menu"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          setOpen(false);
          wrap.current?.querySelector<HTMLElement>('.ps-dots')?.focus();
        }
      }}
    >
      <button type="button" className="ps-dots" aria-label={`More for ${name}`} aria-haspopup="menu" aria-expanded={open} data-ps-dots={name} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="12" cy="19" r="1.9" />
        </svg>
      </button>
      {open && (
        <div className={`ps-pop${up ? ' ps-up' : ''}`} ref={pop} role="menu" aria-label={`Actions for ${name}`}>
          {onUnpay && (
            <button
              type="button"
              role="menuitem"
              className="ps-pop-item ps-pop-plain"
              data-ps-unpay={name}
              aria-label={`${name} didn’t pay`}
              onClick={() => {
                setOpen(false);
                onUnpay();
              }}
            >
              Didn’t pay?
            </button>
          )}
          {onClearGuests.map((c) => (
            <button
              key={c.guest}
              type="button"
              role="menuitem"
              className="ps-pop-item ps-pop-plain"
              data-ps-clear-guest={name}
              aria-label={`Clear ${c.guest}’s spot for ${name}`}
              onClick={() => {
                setOpen(false);
                c.run();
              }}
            >
              Clear {c.guest}’s spot
            </button>
          ))}
          {onAddGuest && (
            <button
              type="button"
              role="menuitem"
              className="ps-pop-item ps-pop-plain"
              data-ps-add-guest={name}
              aria-label={`Add a guest for ${name}`}
              onClick={() => {
                setOpen(false);
                onAddGuest();
              }}
            >
              Add a guest
            </button>
          )}

          {onRemove && (
          <button
            type="button"
            role="menuitem"
            className="ps-pop-item"
            data-ps-remove={name}
            aria-label={removeLabel === 'Remove' ? `Remove ${name}` : `${removeLabel} ${name}`}
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
          >
            {removeLabel}
          </button>
          )}
        </div>
      )}
    </span>
  );
}
