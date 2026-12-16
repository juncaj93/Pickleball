// Zip 86 (🎾86.clean admin, pictures 1, 2, 3 and 9): the slim dark tournament row in a week list, on the tournament's day. The same look in
// light and dark (the tournament ticket's own tokens). Only the organizer's Home shows it now, with no button (his big card is at the top).
// Zip 162: a player's Home no longer has it: the pinned slim row at the top (src/tournament/TournamentHome.tsx) replaces it, so the button
// and its window event are gone. Tapping the row itself does nothing.
import { stubParts } from '../shared/tournament';
import './tour-week-row.css';

export function TourWeekRow({ day, name, sub, data }: { day: string; name: string; sub: string; data?: string }) {
  const p = stubParts(day);
  return (
    <section className="tw-row" aria-label={`Tournament: ${name}, ${p.weekday} ${p.day} ${p.month}. ${sub}`} data-tour-row={data ?? 'none'}>
      <div className="tw-stub" aria-hidden="true">
        <span className="tw-wd">{p.weekday}</span>
        <span className="tw-day">{p.day}</span>
        <span className="tw-mon">{p.month}</span>
      </div>
      <div className="tw-main">
        <span className="tw-kicker">Tournament</span>
        <span className="tw-name">{name}</span>
        <span className="tw-sub">{sub}</span>
      </div>
    </section>
  );
}
