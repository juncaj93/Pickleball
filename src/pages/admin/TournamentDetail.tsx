// Zip 125 (🎾125.tourney drilldown): History > Tournaments > one finished tournament. Organizer only, read only (no edit buttons anywhere).
// From the top: the tournament (name, date, style, players, the winner with the gold medal), the final standings (the End card's list:
// src/pages/admin/StandingsList.tsx), every game in order with its score (the night's scoreboard cards: src/pages/admin/Scoreboard.tsx
// GameCard, read only), then the prizes as End recorded them. One request, only when the tournament is tapped
// (GET /api/admin/tournament-history/:id). "Back to tournaments" (and the phone's own Back) returns to the list at the same scroll spot.
import { type RefObject, useEffect, useRef, useState } from 'react';
import { historyCards } from './historyData';
import { GameCard } from './Scoreboard';
import { StandingsList } from './StandingsList';
import type { TournamentDetailView } from '../../../shared/tournamentHistory';
import { winDate } from '../../../shared/wins';
import { formatPrice } from '../../../shared/money';
import { api } from '../../lib';
import { openLayer } from '../../backStack';
import { MedalIcon } from '../../Medals';
import './tournament-admin.css';
import './tournament-detail.css';

export function TournamentDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [view, setView] = useState<TournamentDetailView | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const back = useRef(onBack);
  back.current = onBack;
  const title = useRef<HTMLHeadingElement | null>(null);
  // The phone's own Back (an edge swipe, Android's back) returns to the list instead of leaving the site (src/backStack.ts).
  useEffect(() => openLayer(() => back.current()), []);
  useEffect(() => {
    let live = true;
    setError(false);
    api<TournamentDetailView>('GET', `/api/admin/tournament-history/${id}`)
      .then((v) => live && setView(v))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [id, attempt]);
  useEffect(() => {
    if (view) title.current?.focus();
  }, [view]);
  return (
    <div className="stack thd" data-thd={view?.style ?? 'loading'}>
      {/* Words only (docs/DESIGN.md: no chevrons or carets). */}
      <button type="button" className="thd-back" onClick={onBack} data-thd-back>
        Back to tournaments
      </button>
      {error ? (
        <section className="tm-card" data-thd-error>
          <p className="thd-plain">Could not load this tournament.</p>
          <button type="button" className="btn secondary thd-retry" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </section>
      ) : !view ? (
        <div className="card skel thd-skel" aria-hidden="true" />
      ) : (
        <Body v={view} title={title} />
      )}
    </div>
  );
}

function Body({ v, title }: { v: TournamentDetailView; title: RefObject<HTMLHeadingElement | null> }) {
  const cards = historyCards(v);
  const rounds = [...new Set(cards.map((g) => g.round))].sort((a, b) => a - b);
  const sits = v.games.kind === 'americano' ? v.games.sits : [];
  const played = cards.filter((g) => g.status === 'done').length;
  return (
    <>
      <section className="tm-card thd-head" aria-labelledby="thd-title" data-thd-head>
        <h2 id="thd-title" className="thd-title" tabIndex={-1} ref={title}>
          {v.name}
        </h2>
        {/* Two lines (the date, then the style and the count), so a narrow phone never starts a line with a dot. */}
        <p className="thd-facts">
          {v.date && <span className="thd-date">{winDate(v.date)}</span>}
          <span>
            {v.styleName} · {v.players} {v.players === 1 ? 'player' : 'players'}
            {v.early ? ' · ended early' : ''}
          </span>
        </p>
        {v.winner && (
          <p className="thd-winner" data-thd-winner>
            {/* Zip 183: a Pickup tourney has no medals: words instead. */}
            {!v.quick && <MedalIcon className="thd-medal" />}
            <span>
              {v.quick ? 'Won by ' : ''}
              <b>{v.winner.name}</b>
              {v.winner.players && v.winner.players.length > 0 && <span className="thd-winner-players">{v.winner.players.join(' + ')}</span>}
            </span>
            {!v.quick && <span className="sr-only">won</span>}
          </p>
        )}
      </section>

      <section className="tm-card" aria-label="Final standings" data-thd-standings>
        <div className="tm-card-head tm-head-line">
          <h3 className="tm-label">Final standings</h3>
        </div>
        {v.standings.length ? <StandingsList rows={v.standings} note={v.standingsNote} data="history" /> : <p className="thd-plain">No standings were saved for this tournament.</p>}
      </section>

      <section className="tm-card" aria-label="Games" data-thd-games>
        <div className="tm-card-head tm-head-line">
          <h3 className="tm-label">Games</h3>
          {cards.length > 0 && <span className="tm-chip th-chip">{played} played</span>}
        </div>
        {v.gamesNote && (
          <p className="thd-plain" data-thd-games-note>
            {v.gamesNote}
          </p>
        )}
        {cards.length > 0 && (
          <div className="sb thd-games">
            {rounds.map((r) => {
              const sit = sits.find((x) => x.round === r)?.names ?? [];
              return (
                <section key={r} className="sb-round" aria-label={`Round ${r}`} data-thd-round={r}>
                  <h4 className="sb-round-label">Round {r}</h4>
                  {cards
                    .filter((g) => g.round === r)
                    .map((g) => (
                      <GameCard key={g.key} g={g} />
                    ))}
                  {sit.length > 0 && <p className="sb-sits">Sitting: {sit.join(', ')}</p>}
                </section>
              );
            })}
          </div>
        )}
      </section>

      {!v.quick && <section className="tm-card" aria-label="Prizes" data-thd-prizes>
        <div className="tm-card-head tm-head-line">
          <h3 className="tm-label">Prizes</h3>
        </div>
        {v.prizes.length > 0 && (
          <ul className="thd-prizes">
            {v.prizes.map((p) => (
              <li key={p.award} className="thd-prize" data-thd-prize={p.award}>
                <p className="thd-place">
                  {p.medal && <MedalIcon className="thd-medal thd-medal-sm" />}
                  <b>{p.place}</b>
                  {p.team && <span className="thd-team">{p.team}</span>}
                </p>
                <ul className="thd-people">
                  {p.people.map((x, i) => (
                    <li key={`${i}-${x.name}`} className="thd-person" data-thd-person={x.name}>
                      <span className="thd-person-name">{x.name}</span>
                      <span className={x.cents > 0 ? 'thd-amount' : 'thd-amount thd-none'}>{x.cents > 0 ? `${formatPrice(x.cents)} credit` : x.organizer ? 'No credit (organizer)' : 'No credit'}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <p className="thd-plain thd-total" data-thd-paid={v.paidCents}>
          {v.paidCents > 0 ? `${formatPrice(v.paidCents)} in credit paid out.` : 'No prize money was recorded for this tournament.'}
        </p>
      </section>}
    </>
  );
}
