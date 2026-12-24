// Zip 121 "CourtReserve sync" (COURTRESERVE_SYNC, server/courtReserve.ts): the Home pieces, drawn only while the dashboard carries
// `courtReserve` (the switch on). Off: none of this renders and every card looks exactly as before.
//  - TileBadge (Zip 121b layout polish, Alex Dec 3; it replaced the 34 px status circle): a 22 px round, read-only court status on the date
//    tile's top right corner, on the folded rows and the open cards alike (booked green check, inside the booking window with no court a
//    blue hourglass, booking not open yet a gray hourglass; src/crBadge.ts). It stands for the Booked / Not booked words on the game cards
//    and rows. The override stays in Edit game's court switch.
//  - CourtReserveCards: the court alert cards (the ac-* card look), at the top of Home: Time fixed (Zip 193: only an X), Time does not match (Fix time), No court booked
//    (Cancel / Keep / Remind me), may run long (Got it), Court is gone (Keep / Cancel game), Two bookings, 2 courts, Court still booked.
//  - On a preview only: the Telegrams the reads would have sent, in a dashed box (never sent).
import type { ReactNode } from 'react';
import type { AdminDashboard, AdminSessionView, CourtReserveView } from '../../../shared/api';
import { COURTRESERVE_CANCEL_URL } from '../../../shared/settings';
import { cardTime, formatMonthDay, formatShortDate, formatTime } from '../../../shared/time';
import { api } from '../../lib';
import { AlertCard, type AcIconName } from '../../AlertCard';
import { badgeTone } from '../../crBadge';
import type { AdminCtx } from '../Admin';
import { useAction } from './action';
import { hideAll, useX } from './alertDismiss';
import { XAlert } from './DismissX';
import { tapsHeld } from './tapGuard';
import '../../alert-cards.css';
import '../../courtreserve.css';

type Card = CourtReserveView['cards'][number];

/** The sync is on for this screen (the dashboard carried its part). */
export const crOn = (d: AdminDashboard): boolean => d.courtReserve !== undefined;

/** The three court states a circle can show (null: nothing to show, such as a played or canceled game). */
export type CircleKind = 'booked' | 'needs' | 'later';

export function circleKind(court: { kind: string }): CircleKind | null {
  return court.kind === 'booked' || court.kind === 'needs' || court.kind === 'later' ? court.kind : null;
}

/** What a screen reader hears for each circle. */
export function circleWords(kind: CircleKind, s: Pick<AdminSessionView, 'bookingOpensAt'>, tz: string): string {
  if (kind === 'booked') return 'Court booked';
  if (kind === 'later') return `Booking opens ${formatMonthDay(s.bookingOpensAt, tz)}`;
  return 'No court booked yet';
}

/** The court status badge on the date tile's corner: round, tinted, read-only (tapping it does nothing). `label`: what a screen reader hears;
 *  without one the badge is hidden from screen readers (the folded row says the same words in its own label). */
export function TileBadge({ kind, label }: { kind: CircleKind; label?: string }) {
  return (
    <span
      className={`cr-badge tone-${badgeTone(kind)}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      data-cr-status={kind}
      data-cr-badge
    >
      {kind === 'booked' ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m5.2 10.4 3.2 3.2 6.6-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        // A filled hourglass: two solid triangles that meet in the middle, with a cap and a base.
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 3.2h10M5 16.8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M6.2 4.2h7.6c0 2.6-1.6 4.4-3.8 5.8-2.2-1.4-3.8-3.2-3.8-5.8zM10 10c2.2 1.4 3.8 3.2 3.8 5.8H6.2c0-2.6 1.6-4.4 3.8-5.8z" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}

const ICON: Record<Card['kind'], AcIconName> = {
  mismatch: 'clock',
  long: 'clock',
  nocourt: 'court',
  two: 'court',
  two_courts: 'court',
  gone: 'court',
  still_booked: 'court',
};

/** Zip 189: the title (and shared second line) of one card that holds two or more alerts of a kind. */
const MANY: Record<Card['kind'], string> = {
  nocourt: 'games with no court booked',
  gone: 'games lost their court',
  still_booked: 'canceled games still have a court',
  mismatch: 'games have the wrong time',
  two_courts: 'bookings have too many courts',
  two: 'days have two bookings',
  long: 'tournaments may run long',
};

/** The court alert cards, at the top of Home. Nothing while the sync is off or nothing is wrong. */
export function CourtReserveCards({ ctx }: { ctx: AdminCtx }) {
  const x = useX();
  const view = ctx.d.courtReserve;
  if (!view) return null;
  const tz = ctx.d.group.timezone;
  const start = (iso: string) => cardTime(iso, iso, tz).start;
  // Zip 193: every card has the X, except the two with their own Keep.
  const keepable = (c: Card) => c.kind === 'nocourt' || c.kind === 'gone';
  const xOf = (c: Card): [string, string] => [`cr:${c.key}`, `${c.title}|${c.sub}`];
  // A game hidden from the lists (Money page rework) gets no court card, as the old "no court yet" card skipped it.
  const hidden = new Set(ctx.d.sessions.filter((s) => s.hiddenFromList === true).map((s) => s.id));
  const cards = view.cards.filter((c) => !('id' in c && c.id && hidden.has(c.id)) && (keepable(c) || !x(...xOf(c)).gone));
  // Zip 193: the times the calendar read fixed by itself, one card each. A new CourtReserve time is a new card.
  const fixed = (view.fixed ?? []).filter((f) => !hidden.has(f.id));
  const fixedX = (f: (typeof fixed)[number]): [string, string] => [`cr:fixed:${f.id}`, `${f.start}|${f.from}`];
  if (cards.length === 0 && !view.wouldSend?.length && fixed.every((f) => x(...fixedX(f)).gone)) return null;
  return (
    <section className="ac-stack cr-cards" aria-label="CourtReserve" data-cr-cards>
      {fixed.map((f) => (
        <XAlert key={f.id} x={fixedX(f)} tone="green" icon="clock" title={`Time fixed to ${start(f.start)}`} sub={`${formatShortDate(f.start, tz)} · was ${start(f.from)}`} className="cr-card" data={{ 'data-cr-fixed': f.id }} />
      ))}
      {/* Zip 189: one card per kind of alert, with a row for each game. */}
      {[...new Set(cards.map((c) => c.kind))].map((kind) => {
        const of = cards.filter((c) => c.kind === kind);
        const one = of.length === 1 ? of[0] : null;
        return (
          <AlertCard
            key={one ? one.key : kind}
            tone="amber"
            icon={ICON[kind]}
            title={one ? one.title : `${of.length} ${MANY[kind]}`}
            sub={one ? one.sub : kind === 'nocourt' ? 'You can book them on CourtReserve now' : undefined}
            actions={one ? <CrActions ctx={ctx} c={one} /> : undefined}
            onX={keepable(of[0]) ? undefined : () => hideAll(of.map(xOf))}
            className={`cr-card cr-${kind}`}
            data={{ 'data-cr-card': kind, 'data-cr-key': one?.key }}
          >
            {!one &&
              of.map((c) => (
                <div className="ac-item" key={c.key} data-cr-row={c.key}>
                  <p className="ac-item-h">{c.kind === 'nocourt' ? formatShortDate(c.start, tz) : c.title}</p>
                  {c.kind !== 'nocourt' && c.kind !== 'gone' && <div className="ac-sub">{c.sub}</div>}
                  <div className="ac-actions">
                    <CrActions ctx={ctx} c={c} />
                  </div>
                </div>
              ))}
          </AlertCard>
        );
      })}
      {view.wouldSend && view.wouldSend.length > 0 && <WouldSend items={view.wouldSend} />}
    </section>
  );
}

function CrActions({ ctx, c }: { ctx: AdminCtx; c: Card }) {
  const { busy, run } = useAction(ctx);
  const tz = ctx.d.group.timezone;
  const game = 'id' in c && c.id ? ctx.d.sessions.find((s) => s.id === c.id) : undefined;
  const tap = (body: Record<string, unknown>, said: string) => () => {
    if (tapsHeld()) return;
    void run(() => api('POST', '/api/admin/courtreserve/card', body), said);
  };
  const cancelGame = () => game && !tapsHeld() && ctx.open('cancel', game.id);
  const bookings = (words: string, key?: string) => (
    <a key={key} className="ac-btn ac-out" data-ac-tone="red" href={COURTRESERVE_CANCEL_URL} target="_blank" rel="noopener noreferrer" data-cr-link="bookings">
      {words}
      <span className="sr-only"> (opens CourtReserve)</span>
    </a>
  );
  let actions: ReactNode = null;
  switch (c.kind) {
    case 'mismatch': {
      const fix = async () => {
        if (!game || tapsHeld()) return;
        // The usual Change time: the end moves with the start (the game keeps its length); a moved start opens the Moved text.
        const length = Date.parse(game.endsAt) - Date.parse(game.startsAt);
        const startsAt = c.crStart;
        const endsAt = new Date(Date.parse(startsAt) + length).toISOString();
        let moved = false;
        const ok = await run(async () => {
          moved = !!(await api<{ changed: boolean }>('PUT', `/api/admin/sessions/${game.id}/time`, { startsAt, endsAt })).changed;
        }, `Time set to ${formatTime(startsAt, tz)}`);
        if (ok && moved) ctx.open('moved_set', game.id);
      };
      actions = (
        <button type="button" className="ac-btn cr-fix" data-ac-tone="green" disabled={busy || !game} onClick={() => void fix()} data-cr-action="fix_time">
          Fix time
        </button>
      );
      break;
    }
    case 'nocourt':
      actions = (
        <>
          <button type="button" className="ac-btn ac-out" disabled={busy || !game} onClick={cancelGame} data-cr-action="cancel">
            Cancel
          </button>
          <button type="button" className="ac-btn ac-out" disabled={busy} onClick={tap({ action: 'keep', sessionId: c.id }, 'Kept. No reminder until 3 days before.')} data-cr-action="keep">
            Keep
          </button>
          <button type="button" className="ac-btn ac-out" disabled={busy} onClick={tap({ action: 'remind', sessionId: c.id }, 'OK, it comes back tomorrow.')} data-cr-action="remind">
            Remind me
          </button>
        </>
      );
      break;
    case 'long':
      actions = (
        <button type="button" className="ac-btn ac-out" disabled={busy} onClick={tap({ action: 'got_it', tournamentId: c.tourId, planEndMin: c.planEndMin }, 'Got it')} data-cr-action="got_it">
          Got it
        </button>
      );
      break;
    case 'gone':
      actions = (
        <>
          <button type="button" className="ac-btn ac-out" disabled={busy} onClick={tap({ action: 'keep', sessionId: c.id }, 'Kept the game')} data-cr-action="keep">
            Keep
          </button>
          <button type="button" className="ac-btn ac-out" data-ac-tone="red" disabled={busy || !game} onClick={cancelGame} data-cr-action="cancel">
            Cancel game
          </button>
        </>
      );
      break;
    case 'two':
      // One Cancel per booking: each opens CourtReserve's own bookings page, where the court is canceled.
      actions = <>{c.starts.map((s) => bookings(`Cancel ${formatTime(s, tz)}`, s))}</>;
      break;
    case 'two_courts':
    case 'still_booked':
      actions = bookings(c.kind === 'two_courts' ? 'Cancel one' : 'Cancel court');
      break;
  }
  return <>{actions}</>;
}

/** Preview only: the Telegrams the reads would have sent (newest first). Never sent. */
function WouldSend({ items }: { items: { text: string; at: string }[] }) {
  return (
    <div className="cr-would" data-cr-would>
      <p className="cr-would-title">Telegram (preview, not sent)</p>
      <ul>
        {items.map((x) => (
          <li key={`${x.at}${x.text}`}>{x.text}</li>
        ))}
      </ul>
    </div>
  );
}
