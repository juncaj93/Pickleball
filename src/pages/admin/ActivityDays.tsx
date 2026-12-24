// Zip 189: History > Activity, a card for each day with the date above it, and combined lines (./combine.ts) that open on a tap.
import { useState } from 'react';
import type { ActivityEntry } from '../../../shared/api';
import { formatShortDate, formatTime } from '../../../shared/time';
import { combineActivity, type ActivityRow } from './combine';

export function ActivityDays({
  entries,
  label,
  tz,
  organizer,
  text,
  marked,
  note,
}: {
  entries: ActivityEntry[];
  label: string;
  tz: string;
  organizer: string;
  /** One entry's sentence. */
  text: (e: ActivityEntry) => string;
  /** Highlighted (done by someone else)? */
  marked: (e: ActivityEntry) => boolean;
  /** What a screen reader hears before a highlighted line. */
  note: string;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const days: { day: string; rows: ActivityRow[] }[] = [];
  for (const row of combineActivity(entries, tz, organizer)) {
    const day = formatShortDate(row.entry.createdAt, tz);
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(row);
  }
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const time = (e: ActivityEntry) => (
    <time className="a-time" dateTime={e.createdAt}>
      {formatTime(e.createdAt, tz)}
    </time>
  );
  return (
    <>
      {days.map(({ day, rows }) => (
        <div className="a-group" key={day}>
          <h4 className="a-day">{day}</h4>
          <ul className="card activity-list" aria-label={label}>
            {rows.map((r) => {
              const e = r.entry;
              const hi = (r.lines ?? [e]).some(marked);
              const on = open.has(e.id);
              return (
                <li key={e.id} {...(hi ? { className: 'a-other', 'data-by-other': 'yes' } : {})}>
                  {hi && <span className="sr-only">{note}</span>}
                  {r.lines ? (
                    <>
                      <button type="button" className="a-more" aria-expanded={on} onClick={() => toggle(e.id)} data-combined={r.lines.length}>
                        <span className="a-text">{r.text}</span>
                        <span className="a-time">
                          {r.sub && `${r.sub} · `}
                          {formatTime(e.createdAt, tz)}
                        </span>
                      </button>
                      {on && (
                        <ul className="a-lines">
                          {r.lines.map((x) => (
                            <li key={x.id}>
                              <span className="a-text">{text(x)}</span>
                              {time(x)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="a-text">{text(e)}</span>
                      {time(e)}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}
