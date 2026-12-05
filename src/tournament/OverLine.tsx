// Zip 130 (🎾130.overachiever): the Overachiever award for players, once the board has landed. The server sends it only with the reveal board
// (players in the night) or after the reveal, and only when the award was on; nobody else's score.
//   A (live): ONE line under the final standings: "Overachiever award: Vic, $7" and the reason.
//   B (look): its own small card below the board: the name, the amount, the reason.
//   C (look): its own short moment after the board: the name lands with the ball's color, then the amount and the reason.
// Round 2: B and C are drawn only on the "130: reveal looks" page until Alex picks one.
import type { PlayerTournamentView } from '../../shared/tournament';

type Over = NonNullable<NonNullable<PlayerTournamentView['results']>['over']>;

export function OverLine({ t }: { t: PlayerTournamentView }) {
  const o = t.results?.over;
  if (!o) return null;
  return (
    <p className="tc-ov" data-tc-over>
      <span className="tc-ov-main">
        Overachiever award: {o.names}, {o.amount}
      </span>
      <span className="tc-ov-why">{o.reason}</span>
    </p>
  );
}

/** B: its own small card below the board. */
export function OverCard({ o }: { o: Over }) {
  return (
    <section className="tc-ovb" aria-label="Overachiever award" data-tc-over="card">
      <p className="tc-ovb-kick">Overachiever award</p>
      <p className="tc-ovb-row">
        <span className="tc-ovb-name">
          {o.names}
          {o.mine && <span className="tc-rv-you">YOU</span>}
        </span>
        <span className="tc-ovb-amt">{o.amount}</span>
      </p>
      <p className="tc-ovb-why">{o.reason}</p>
    </section>
  );
}

/** C: its own short moment after the board (inside the board's dark stage, so it reads as part of the reveal). */
export function OverMoment({ o }: { o: Over }) {
  return (
    <section className="tc-ovc" aria-label="Overachiever award" data-tc-over="moment">
      <span className="tc-ovc-burst" aria-hidden="true" />
      <p className="tc-ovc-kick">Overachiever award</p>
      <p className="tc-ovc-name">
        {o.names}
        {o.mine && <span className="tc-rv-you">YOU</span>}
      </p>
      <p className="tc-ovc-amt">{o.amount}</p>
      <p className="tc-ovc-why">{o.reason}</p>
    </section>
  );
}
