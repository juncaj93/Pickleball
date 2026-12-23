// Zip 58 (🎾58.tourney4), picture 46: History > Tournaments (the third chip, only while the Tournaments switch is on): Tournament history (each
// finished tournament: name, date, format, players; 1st and 2nd, or the winning team and its players) and Wins by player. Hidden tournaments
// stay out. Read only. Zip 125: a tap on a tournament opens its detail page (src/pages/admin/TournamentDetail.tsx: standings, games, prizes; its
// own request, only on the tap); Back returns here at the same scroll spot. The list keeps its data while the detail is open (no new load).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TournamentHistoryView } from '../../../shared/tournament';
import { formatName } from '../../../shared/tournament';
import { api } from '../../lib';
import { Medals } from '../../Medals';
import { WinsProvider } from '../../WinsSheet';
import type { AdminCtx } from '../Admin';
import { TournamentDetail } from './TournamentDetail';
import './tournament-history.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 8, 2026" from '2026-12-08'. */
const longDate = (d: string | null) => (d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}` : '');
/** "Dec 8" from '2026-12-08'. */
export const shortDate = (d: string | null) => (d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : '');

export function TournamentHistory({ ctx }: { ctx: AdminCtx }) {
  const [view, setView] = useState<TournamentHistoryView | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    api<TournamentHistoryView>('GET', '/api/admin/tournament-history')
      .then((v) => live && setView(v))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [ctx.d.tournament?.id]);
  // Zip 125: the tournament open on its detail page (null: the list). The list stays mounted underneath (hidden), so it keeps its data.
  const [open, setOpen] = useState<string | null>(null);
  const spot = useRef<{ y: number; id: string } | null>(null);
  const opening = (id: string) => {
    spot.current = { y: window.scrollY, id };
    setOpen(id);
  };
  useLayoutEffect(() => {
    if (open) {
      window.scrollTo(0, 0);
      return;
    }
    const s = spot.current;
    if (!s) return;
    spot.current = null;
    const back = () => window.scrollTo(0, s.y);
    back();
    document.querySelector<HTMLButtonElement>(`[data-th-open-id="${s.id}"]`)?.focus({ preventScroll: true });
    // The detail's history entry goes away right after this (src/backStack.ts), and the browser then puts back the scroll spot it saved when the
    // entry was pushed (the top). Put the list's spot back once more after that, and after the phone's own Back the same way.
    let done = false;
    const again = () => {
      if (done) return;
      done = true;
      requestAnimationFrame(back);
    };
    window.addEventListener('popstate', again, { once: true });
    const frame = requestAnimationFrame(back);
    const stop = setTimeout(() => window.removeEventListener('popstate', again), 3000);
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      clearTimeout(stop);
      window.removeEventListener('popstate', again);
    };
  }, [open]);
  if (error) return <p className="muted">Could not load the tournaments. Pull down to try again.</p>;
  if (!view) return <div className="card skel th-skel" aria-hidden="true" />;
  return (
    <WinsProvider path="/api/admin/tournament-wins">
    {open && <TournamentDetail id={open} onBack={() => setOpen(null)} />}
    <div className="stack th" data-th hidden={!!open}>
      {view.planned !== false && <section className="tm-card th-card" aria-label="Tournament history" data-th-list>
        <div className="tm-card-head tm-head-line">
          <h3 className="tm-label">Tournament history</h3>
          <span className="tm-chip th-chip">{view.tournaments.length} played</span>
        </div>
        {view.tournaments.length === 0 ? (
          <p className="th-empty">No finished tournaments yet.</p>
        ) : (
          <ul className="th-rows">
            {view.tournaments.map((x) => (
              <li key={x.id} className="th-row" data-th-row={x.name}>
                <button type="button" className="th-open" onClick={() => opening(x.id)} data-th-open={x.name} data-th-open-id={x.id}>
                  <span className="th-main">
                    <b>{x.name}</b>
                    <span>
                      {[longDate(x.date), formatName(x.format), `${x.players} players`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="th-side">
                    {x.first && <b>1st {x.first.name}</b>}
                    {x.format === 'doubles' && x.first?.players ? <span>{x.first.players.join(' + ')}</span> : x.second ? <span>2nd {x.second.name}</span> : null}
                    {/* The row opens the detail page: said in words (docs/DESIGN.md: no chevrons). */}
                    <span className="th-more" aria-hidden="true">
                      Details
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>}
      {/* Zip 183: the finished Pickup tourneys, on their own card (no prizes, so never in Wins by player). */}
      {(view.quick || view.planned === false) && (
        <section className="tm-card th-card" aria-label="Pickup tourneys" data-th-quick>
          <div className="tm-card-head tm-head-line">
            <h3 className="tm-label">Pickup tourneys</h3>
            <span className="tm-chip th-chip">{view.quick?.length ?? 0} played</span>
          </div>
          {!view.quick?.length ? (
            <p className="th-empty">No finished Pickup tourneys yet.</p>
          ) : (
            <ul className="th-rows">
              {view.quick.map((x) => (
                <li key={x.id} className="th-row" data-th-quick-row={x.style}>
                  <button type="button" className="th-open" onClick={() => opening(x.id)} data-th-open={x.style} data-th-open-id={x.id}>
                    <span className="th-main">
                      <b>{x.style}</b>
                      <span>{[longDate(x.date), `${x.players} players`, x.early ? 'ended early' : ''].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="th-side">
                      {x.first && <b>1st {x.first.name}</b>}
                      {x.first?.players && <span>{x.first.players.join(' + ')}</span>}
                      <span className="th-more" aria-hidden="true">
                        Details
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {view.wins.length > 0 && (
        <section className="tm-card th-card" aria-label="Wins by player" data-th-wins>
          <div className="tm-card-head tm-head-line">
            <h3 className="tm-label">Wins by player</h3>
          </div>
          <ol className="th-rows">
            {view.wins.map((w, i) => (
              <li key={w.name} className="th-row th-win" data-th-win={w.name}>
                <span className="th-rank">{i + 1}</span>
                <span className="th-name">
                  {w.name}
                  {/* Zip 82: the medals players see next to the name (none for a win only in an Only me tournament); a tap opens the wins. */}
                  <Medals n={w.medals} name={w.name} />
                </span>
                <b className="th-wins">
                  {w.wins} {w.wins === 1 ? 'win' : 'wins'}
                </b>
                <span className="tm-chip th-chip">{w.played} played</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
    </WinsProvider>
  );
}
