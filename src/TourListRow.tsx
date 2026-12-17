// Zip 163 (mock B): the tournament's row in the player's games list, 14 or more days before it. A real game card built from the same pieces
// (the `sched` article, `sched-tilecol` with the date tile and the time under it, `sched-body`), so it flows with the LATER cards: the label
// TOURNAMENT, the name on one line, and ONE button, the pinned slim row's own (shared/slimTour.ts). Tapping the card itself does nothing.
//
// Small on purpose (the player download, tests/zip48-split.test.ts): the button only sends a window event; the tournament's own file
// (src/tournament/TournamentHome.tsx) listens and runs exactly what its slim row's button runs.
import { stubParts } from '../shared/tournament';
import type { SlimAction, SlimTour } from '../shared/slimTour';
import { TakeBackLink, Verifying } from './TakeBack';
import './tour-list-row.css';

/** The event the row's button sends; TournamentHome answers it as its slim row's button. */
export const TOUR_ROW_ACTION = 'pb:tour-row-action';
/** Zip 169: the row's "Didn't pay?" sends this; TournamentHome takes the I paid back (the same call its other "Didn't pay?" links make). */
export const TOUR_ROW_UNPAID = 'pb:tour-row-unpaid';

export function TourListRow({
  day,
  name,
  time,
  length,
  action,
  label,
  tier,
  verifying,
}: {
  day: string;
  name: string;
  time: string;
  length: string;
  action: SlimAction;
  label: string;
  tier: string;
  /** Zip 169 (mock 7): their I paid is being verified: the spinner line with "Didn't pay?" in the place of the button. */
  verifying?: SlimTour['verifying'];
}) {
  const p = stubParts(day);
  const gray = action === 'who';
  return (
    <article className={`sched ${tier === 'later' ? 'tier-next cl-later' : `tier-${tier}`} cl tl-row`} data-tier={tier} data-tour-row={action} aria-label={`Tournament: ${name}, ${p.weekday} ${p.day} ${p.month}, ${time}`}>
      <div className="sched-tilecol">
        <div className="tile-wrap" aria-hidden="true">
          <div className="tile ptile tl-tile">
            <span className="dow">{p.weekday}</span>
            <span className="day">{p.day}</span>
            <span className="mon">{p.month}</span>
          </div>
        </div>
        <div className="sched-when-col">
          <div className="sched-time z9-time" aria-hidden="true">
            <span>{time}</span>
            {length && <span className="z9-length">{length}</span>}
          </div>
        </div>
      </div>
      <div className="sched-body tl-body">
        <p className="tl-kicker" aria-hidden="true">
          Tournament
        </p>
        <h2 className="tl-name">{name}</h2>
        {verifying ? (
          <Verifying className="tl-vf" right={<TakeBackLink until={verifying.until ?? undefined} onTap={() => window.dispatchEvent(new CustomEvent(TOUR_ROW_UNPAID))} />} />
        ) : (
          <button
            type="button"
            className={gray ? 'tl-btn tl-gray' : 'tl-btn tl-lime'}
            onClick={() => window.dispatchEvent(new CustomEvent<SlimAction>(TOUR_ROW_ACTION, { detail: action }))}
            data-tour-row-btn={action}
          >
            {label}
          </button>
        )}
      </div>
    </article>
  );
}
