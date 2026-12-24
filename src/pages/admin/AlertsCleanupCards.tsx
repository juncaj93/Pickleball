// Zip 123 (🎾123.alerts cleanup), only while "Alerts cleanup" is on: two admin Home cards that replace Telegrams, and the sheet a
// "moved up from the waiting list" Telegram opens.
//   TourDoneCard:   every score is in and the tournament is not ended yet. One button: Finish it (scrolls to the End tournament card).
//   PrizesOverCard: after a refund, the prizes cost more than the ticket money collected. One button: Edit prizes (the Prizes sheet).
//   SpotTextSheet:  /admin?spot=<tournament>.<player>: Messages to that one player with "Hi Rowan, a spot opened ..., you're in".
// The phone number is never drawn on screen: it only goes into the Messages link, the way the "text who hasn't paid" sheet does.
import { useEffect, useState } from 'react';
import { prizesOverWords, readSpotParam, spotOpenedText, tourDoneWords } from '../../../shared/alertsCleanup';
import { smsHref } from '../../../shared/messages';
import { startMsOf } from '../../../shared/tournamentTickets';
import { AlertCard } from '../../AlertCard';
import { isIOS } from '../../lib';
import { Sheet } from '../../ui';
import type { AdminCtx } from '../Admin';
import { useX } from './alertDismiss';

/** The tournament card listens for this and opens its Prizes sheet (src/pages/admin/Tournament.tsx). */
export const OPEN_TOURNAMENT_PRIZES = 'pb:open-tournament-prizes';

function scrollToEnd() {
  const el = document.querySelector<HTMLElement>('[data-tm-end]');
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
}

/** Item 8: every score is in ("Cold Open" / "Finalize winners and prizes"). Clears itself once the tournament is ended (the end view goes with it). */
export function TourDoneCard({ ctx }: { ctx: AdminCtx }) {
  const x = useX();
  const t = ctx.d.tournament;
  if (ctx.d.alertsCleanup !== true || !t || !t.end || t.status === 'ended' || t.status === 'canceled') return null;
  const w = tourDoneWords(t.name);
  const { gone, onX } = x(`tourdone:${t.id}`, 'done');
  if (gone) return null;
  return (
    <AlertCard
      tone="green"
      icon="trophy"
      title={w.title}
      sub={w.sub}
      action={
        <button type="button" className="ac-btn" data-ac-tone="green" onClick={scrollToEnd} data-ac-tour-done-go>
          Finish it
        </button>
      }
      onX={onX}
      data={{ 'data-ac-tour-done': true }}
    />
  );
}

/** Item 9: prizes cost more than the ticket money after a refund. A warning only: the button opens the Prizes sheet, nothing else. */
export function PrizesOverCard({ ctx }: { ctx: AdminCtx }) {
  const x = useX();
  const t = ctx.d.tournament;
  if (ctx.d.alertsCleanup !== true || !t || !t.prizesOver || t.status === 'ended' || t.status === 'canceled') return null;
  const w = prizesOverWords(t.prizesOver.prizeCents, t.prizesOver.ticketsCents);
  const { gone, onX } = x(`prizes:${t.id}`, w.lines.join('|'));
  if (gone) return null;
  return (
    <AlertCard
      tone="amber"
      icon="owe"
      title={w.title}
      sub={w.lines.map((l) => <div key={l}>{l}</div>)}
      onX={onX}
      action={
        <button type="button" className="ac-btn" data-ac-tone="amber" onClick={() => window.dispatchEvent(new Event(OPEN_TOURNAMENT_PRIZES))} data-ac-prizes-over-go>
          Edit prizes
        </button>
      }
      data={{ 'data-ac-prizes-over': true }}
    />
  );
}

function spotFromUrl() {
  if (typeof window === 'undefined') return null;
  return readSpotParam(new URLSearchParams(window.location.search).get('spot'));
}

/** Item 6: what the "moved up from the waiting list" Telegram's link opens. Tries Messages at once and always shows the words and a button. */
export function SpotTextSheet({ ctx }: { ctx: AdminCtx }) {
  const [spot, setSpot] = useState(spotFromUrl);
  const [tried, setTried] = useState(false);
  const t = ctx.d.tournament;
  const tz = ctx.d.group.timezone;
  const match = spot && t && t.id === spot.tournamentId ? t : null;
  const ticket = match?.tickets?.find((k) => k.playerId === spot!.playerId);
  const player = spot ? ctx.d.players.find((p) => p.id === spot.playerId) : undefined;
  const name = ticket?.name ?? player?.name ?? '';
  const startsAt = match?.finalDate ? new Date(startMsOf(match.finalDate, match.start, tz)).toISOString() : null;
  const body = match && name && startsAt ? spotOpenedText(name, match.name, startsAt, tz) : '';
  const href = body && player?.phone ? smsHref(player.phone, body, isIOS) : null;
  useEffect(() => {
    if (!href || tried || ctx.d.previewCalm === true || ctx.d.alertsCleanup !== true) return;
    setTried(true);
    window.location.href = href;
  }, [href, tried, ctx.d.previewCalm, ctx.d.alertsCleanup]);
  const close = () => {
    setSpot(null);
    const u = new URL(window.location.href);
    u.searchParams.delete('spot');
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
  };
  if (!spot || ctx.d.alertsCleanup !== true) return null;
  return (
    <Sheet open title="Text the player" onClose={close}>
      <div className="stack" data-ac-spot-sheet>
        {!body ? (
          <p className="small muted">That tournament or player is not on the list any more.</p>
        ) : (
          <>
            <p className="sc-preview" data-ac-spot-body>
              {body}
            </p>
            {href ? (
              <a className="btn block big" href={href} data-ac-spot-open>
                Open Messages
              </a>
            ) : (
              <p className="small muted">No phone saved for {name}.</p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
