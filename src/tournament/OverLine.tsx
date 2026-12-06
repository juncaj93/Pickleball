// Zip 130 (🎾130.overachiever), round 3 (Alex): the Overachiever for players is its OWN moment after the board, never a line on it, and never
// money (the amount shows only on the winner's own phone, on their face-down prize card: src/TourAwards.tsx).
//   OverReveal: the secondary reveal, inside the board's stage (src/tournament/Reveal.tsx draws it frame by frame on the board's clock): the
//     board's caps label ("And the Overachiever is..."), then the board's own row (one per winner): its empty slot drums, then the name drops
//     in with its pill (round 4: the points above expected per game, "+3.4 / game", the number the award is scored on) already on the row.
//   OverStatic: the same block in its final state ("Overachiever", the name and the number), under the later Standings board (src/tournament/Results.tsx).
// The server sends the name only when someone won it (switch on, an amount, a winner; never for $0 or Nobody), so nothing draws otherwise.
import type { CSSProperties } from 'react';
import { overAvgWords } from '../../shared/overachiever';
import type { PlayerOverLine } from '../../shared/tournament';

/** A small rising arrow in the place column (they did better than expected), the board's place-number color. */
function RiseIcon() {
  return (
    <svg className="tc-rv-over-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 17l6-6 4 4 6-7" />
      <path d="M14 8h6v6" />
    </svg>
  );
}

type Person = PlayerOverLine['people'][number];

/** One winner's row content: the name (and YOU) on the left, their points above expected per game in the board's pill on the right. */
function Inner({ x }: { x: Person }) {
  return (
    <>
      <span className="tc-rv-name">
        {x.name}
        {x.mine && <span className="tc-rv-you">YOU</span>}
      </span>
      {x.avg !== undefined && x.avg > 0 && (
        <span className="tc-rv-pts tc-rv-over-pts" data-tc-over-avg>
          {overAvgWords(x.avg)} / game
        </span>
      )}
    </>
  );
}

/** The secondary reveal (hidden until its moment: Reveal.tsx shows and moves it from the clock alone). One row per winner (a shared award). */
export function OverReveal({ o }: { o: PlayerOverLine }) {
  return (
    <div className="tc-rv-over" data-tc-over-reveal style={{ display: 'none' }}>
      <p className="tc-rv-cl tc-rv-over-kick" aria-hidden="true">
        <span className="tc-rv-over-q">And the Overachiever is...</span>
        <span className="tc-rv-over-k">Overachiever</span>
      </p>
      <ul className="tc-rv-list tc-rv-over-list" aria-label="Overachiever">
        {o.people.map((x) => (
          <li key={x.name} className="tc-rv-row tc-rv-over-row" data-tc-over={x.name}>
            <span className="tc-rv-rk">
              <RiseIcon />
            </span>
            <span className="tc-rv-ph" aria-hidden="true" />
            <span className="tc-rv-in" style={{ opacity: 0 } as CSSProperties}>
              <Inner x={x} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The final state, under the later Standings board: "Overachiever" and each winner with their number. */
export function OverStatic({ o }: { o: PlayerOverLine }) {
  return (
    <div className="tc-rv-over tc-rv-over-done" data-tc-over-static>
      <p className="tc-rv-cl tc-rv-over-kick" aria-hidden="true">
        <span className="tc-rv-over-k">Overachiever</span>
      </p>
      <ul className="tc-rv-list tc-rv-over-list" aria-label="Overachiever">
        {o.people.map((x) => (
          <li key={x.name} className="tc-rv-row tc-rv-over-row tc-rv-over-won" data-tc-over={x.name}>
            <span className="tc-rv-rk">
              <RiseIcon />
            </span>
            <span className="tc-rv-in">
              <Inner x={x} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
