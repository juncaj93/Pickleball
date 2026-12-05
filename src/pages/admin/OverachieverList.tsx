// Zip 130 (🎾130.overachiever), round 2: the Overachiever standings, ORGANIZER ONLY, in the Standings list's own rows (src/pages/admin/
// StandingsList.tsx: the same classes, so the same look): the place, the name, the points above expected per game (bold), a small gray "6 games"
// chip; the leader(s) marked "Top" beside the name (never the organizer: he is skipped and the next player wins).
//   - Under the Standings in the Standings sheet during the night (Americano and Locked doubles), read only.
//   - In Edit awards at Finalize, each row is a choice (one radio group) with "Nobody" last: the computed winner comes preselected, and the
//     choice is what End pays and records.
import { useId } from 'react';
import { avgWords } from '../../../shared/overachiever';
import { formatPrice } from '../../../shared/money';
import './standings-list.css';
import './overachiever-list.css';

export interface OverListRow {
  key?: string;
  name: string;
  avg: number;
  games: number;
  top?: true;
  org?: true;
}

const gamesWords = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;
const avgLabel = (r: OverListRow) => (r.games ? `${avgWords(r.avg).replace('−', 'minus ')} points a game above expected` : 'No games yet');

/** The average as seen ("+2.2") and as heard (a visually hidden line; aria-label is not read on a <b>). */
function Avg({ r }: { r: OverListRow }) {
  return (
    <b className="sl-rec" data-ol-avg={r.avg}>
      <span aria-hidden="true">{r.games ? avgWords(r.avg) : '–'}</span>
      <span className="sr-only">{avgLabel(r)}</span>
    </b>
  );
}

/** The read-only list (the Standings sheet). */
export function OverachieverList({ cents, rows, data }: { cents: number; rows: OverListRow[]; data: string }) {
  if (!rows.length) return null;
  return (
    <div className="sl ol" data-ol={data}>
      <p className="ol-head" data-ol-head>
        <b>Overachiever</b> · {formatPrice(cents)}
      </p>
      <ol className="sl-list" aria-label="Overachiever, best first">
        {rows.map((r, i) => (
          <li key={`${i}-${r.name}`} className="sl-row" data-ol-row={r.name} data-ol-top={r.top || undefined}>
            <Rank i={i} />
            <Name r={r} />
            <Avg r={r} />
            <span className="sl-chip">{gamesWords(r.games)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Rank({ i }: { i: number }) {
  return <span className="sl-rank">{i + 1}</span>;
}

/** The name, and "Top" beside it on the leader(s) (it wraps under a long name). */
function Name({ r }: { r: OverListRow }) {
  return (
    <span className="sl-name ol-name">
      <b>{r.name}</b>
      {r.top && <span className="ol-top">Top</span>}
    </span>
  );
}

/**
 * Edit awards (Finalize): the same rows as choices, then "Share it" on a tie (round 3, `share`: the tied names; value 'share'), "Nobody" last.
 * `value`: the chosen key, 'share', 'none', or null (nothing ticked).
 */
export function OverachieverPick({ rows, value, onChange, share }: { rows: OverListRow[]; value: string | null; onChange: (key: string) => void; share?: string }) {
  const name = useId();
  return (
    <fieldset className="sl ol ol-pick" data-ol="pick">
      <legend className="ol-head">
        <b>Overachiever</b>
      </legend>
      <ol className="sl-list">
        {rows.map((r, i) => (
          <li key={r.key ?? `${i}-${r.name}`} className="sl-row ol-choice" data-ol-row={r.name} data-ol-top={r.top || undefined}>
            <label className="ol-label">
              <Rank i={i} />
              <Name r={r} />
              <Avg r={r} />
              <span className="sl-chip">{gamesWords(r.games)}</span>
              {r.org && <span className="sr-only">Organizer, not eligible</span>}
              <input
                type="radio"
                name={name}
                className="ol-radio"
                value={r.key}
                checked={value === r.key}
                disabled={!!r.org}
                onChange={() => r.key && onChange(r.key)}
                data-ol-pick={r.name}
              />
            </label>
          </li>
        ))}
        {share && (
          <li className="sl-row ol-choice" data-ol-row="Share it">
            <label className="ol-label">
              <span className="sl-rank" aria-hidden="true">
                –
              </span>
              <span className="sl-name ol-share">
                <b>Share it</b>
                <span className="ol-share-who">{share}</span>
              </span>
              <span aria-hidden="true" />
              <span aria-hidden="true" />
              <input type="radio" name={name} className="ol-radio" value="share" checked={value === 'share'} onChange={() => onChange('share')} data-ol-pick="Share it" />
            </label>
          </li>
        )}
        <li className="sl-row ol-choice" data-ol-row="Nobody">
          <label className="ol-label">
            <span className="sl-rank" aria-hidden="true">
              –
            </span>
            <span className="sl-name">
              <b>Nobody</b>
            </span>
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <input type="radio" name={name} className="ol-radio" value="none" checked={value === 'none'} onChange={() => onChange('none')} data-ol-pick="Nobody" />
          </label>
        </li>
      </ol>
    </fieldset>
  );
}
