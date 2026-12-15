// Zip 79 (🎾79.results skills), part 2: History > Skills (organizer only; pictures skills/04 and 05). Its own request when the tab opens
// (GET /api/admin/skills), never on Home or the 5 second check. Most improved (top 3, last 12 months; hidden when nobody improved), the Levels
// table (sort by Level, Improved or Name; the last 3 tournament dates, each cell green when higher than that player's level before it, orange
// when lower, gray when the same, a dash when they did not play; Current boxed; Change over 12 months), and a tap on a name opens the trend
// sheet (the level big, "+0.7 past 3mo", a chart on the levels (five since Zip 127) with the site's pickleball as the last point, then every tournament).
// The math is shared/skills.ts. Names are never cut. Players never see any of it.
// Zip 126 (🎾126.rec column): no Current column. Every tournament of the last 12 months is a column; the player's LATEST level is black, every
// earlier one gray (the up/down/same tints stay). Rec at the far right: one recommended level per player (players.rec_level), editable any time:
// a tap on the value (or the dash) opens the site's level picker sheet with Save and Clear Rec. Blue (the Book button's blue) when it differs from
// the latest level, plain when the same, a dash when empty. The table opens scrolled to its right edge (the newest columns and Rec first; Player
// stays pinned). Rec rides the Skills call (no new trip); the save is POST /api/admin/rec.

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RecSaved } from '../../../shared/levelCheck';
import { levelShort, snapLevelOrNull } from '../../../shared/tournament';
import {
  CHART_LEVELS,
  changeText,
  gpWithTournaments,
  type LevelRow,
  levelStep,
  levelsTable,
  mostImproved,
  type SkillsSort,
  skillsDates,
  type SkillsView,
  toneOf,
  trendOf,
} from '../../../shared/skills';
import { api, ApiError } from '../../lib';
import { LevelList } from '../../tournament/parts';
import { Pickleball, Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './skills-history.css';

/** Zip 152: a sortable column heading (a real button; the active one is black with a small down triangle). */
function SortHead({ sort, mine, label, extra, onSort, triangle = true }: { sort: SkillsSort; mine: SkillsSort; label: string; extra?: string; onSort: (s: SkillsSort) => void; triangle?: boolean }) {
  const on = sort === mine;
  return (
    <button type="button" className={`tm-sk-hbtn${on ? ' tm-sk-hon' : ''}`} onClick={() => onSort(mine)} data-skills-sort={mine} aria-label={`Sort by ${extra ?? label}`}>
      {label}
      {on && triangle && (
        <span className="tm-sk-tri" aria-hidden="true">
          {' '}▾
        </span>
      )}
    </button>
  );
}

export function SkillsHistory({ ctx }: { ctx: AdminCtx }) {
  const [view, setView] = useState<SkillsView | null>(null);
  const [error, setError] = useState(false);
  const [sort, setSort] = useState<SkillsSort>('level');
  const [who, setWho] = useState<string | null>(null);
  // Zip 126: whose Rec the picker sheet is open for.
  const [recFor, setRecFor] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Zip 155: GP is games played all time PLUS 1 for every finalized tournament the player played in (the rows this view already loaded; no new read).
  const gpOf = (id: string) => gpWithTournaments(ctx.d.players.find((p) => p.id === id)?.played ?? 0, view?.players.find((p) => p.id === id)?.levels);
  const columnCount = view ? levelsTable(view, sort, gpOf).columns.length : 0;
  // Zip 126: open scrolled to the right edge, so the newest columns and Rec show first (the Player column stays pinned). Once per load and
  // when the column count changes; a sort or a Rec save never moves the table.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [columnCount]);
  // Zip 152: GP sits right after the pinned name, so it needs to know how wide the name column came out (it depends on the longest name).
  useLayoutEffect(() => {
    const el = scroller.current;
    const th = el?.querySelector<HTMLElement>('.tm-sk-th-name');
    if (!el || !th) return;
    const set = () => el.style.setProperty('--sk-name-w', `${th.getBoundingClientRect().width}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(th);
    return () => ro.disconnect();
  });
  useEffect(() => {
    let live = true;
    api<SkillsView>('GET', '/api/admin/skills')
      .then((v) => live && setView(v))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [ctx.d.tournament?.id]);
  if (error) return <p className="muted">Could not load the levels. Pull down to try again.</p>;
  if (!view) return <div className="card skel tm-sk-skel" aria-hidden="true" />;
  const top = mostImproved(view);
  const table = levelsTable(view, sort, gpOf);
  // Zip 152: active players the organizer has not hidden who have no finalized level yet, A to Z (their level cells are dashes).
  const withLevels = new Set(view.players.map((p) => p.id));
  const nextOf = new Map((view.upcoming?.levels ?? []).map((l) => [l.playerId, l.level]));
  const noLevel: LevelRow[] = ctx.d.players
    .filter((p) => p.isActive && !p.adminHidden && !withLevels.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p): LevelRow => {
      const rec = view.recs?.[p.id] ?? null;
      return { id: p.id, name: p.name, gp: p.played, next: nextOf.get(p.id) ?? null, nextTone: 'same', cells: table.columns.map(() => ({ level: null, tone: 'same', latest: false })), current: 0, change: 0, rec, recTone: rec === null ? 'none' : 'differs' };
    });
  const showNext = !!view.upcoming;
  const person = who ? (view.players.find((p) => p.id === who) ?? null) : null;
  const recRow = recFor ? ([...table.rows, ...noLevel].find((r) => r.id === recFor) ?? null) : null;
  // A saved Rec lands in the view at once (the table recolors; nothing reloads).
  const setRec = (playerId: string, rec: number | null) =>
    setView((v) => {
      if (!v) return v;
      // Zip 152: a player with no level yet keeps their Rec in `recs`.
      const recs = { ...(v.recs ?? {}) };
      if (rec === null) delete recs[playerId];
      else recs[playerId] = rec;
      return { ...v, recs, players: v.players.map((p) => (p.id === playerId ? { ...p, rec } : p)) };
    });
  // Zip 93: the columns' dates as "AUG" (the day too when two columns share a month).
  const colDate = skillsDates(table.columns.map((c) => c.date));
  return (
    <div className="stack tm-sk" data-skills>
      {top.length > 0 && (
        <section className="tm-card tm-sk-card" aria-label="Most improved, last 12 months" data-skills-improved>
          <div className="tm-card-head tm-head-line">
            <h3 className="tm-label">Most improved</h3>
            <span className="tm-chip tm-sk-chip">Last 12 months</span>
          </div>
          <ol className="tm-sk-top">
            {top.map((r, i) => (
              <li key={r.id}>
                <button type="button" className="tm-sk-toprow" onClick={() => setWho(r.id)} data-skills-top={r.name}>
                  <span className={`tm-sk-rank${i === 0 ? ' tm-sk-rank1' : ''}`} aria-label={`${i + 1}.`}>
                    {i + 1}
                  </span>
                  <span className="tm-sk-name">{r.name}</span>
                  <span className="tm-sk-fromto">
                    {levelShort(r.from)} <span aria-label="to">→</span> {levelShort(r.to)}
                  </span>
                  <span className="tm-sk-pill tm-sk-up">{changeText(r.change)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="tm-card tm-sk-card tm-sk-levels" aria-label="Levels" data-skills-levels>
        {table.rows.length === 0 && noLevel.length === 0 ? (
          <p className="tm-sk-empty">No levels yet. They show here once a tournament ends.</p>
        ) : (
          <div className="tm-sk-scroll" ref={scroller} data-skills-scroll>
            <table className="tm-sk-table">
              <thead>
                <tr>
                  <th scope="col" className="tm-sk-th-name" aria-sort={sort === 'name' ? 'ascending' : undefined}>
                    <SortHead sort={sort} mine="name" label="Player" extra="name" onSort={setSort} />
                  </th>
                  <th scope="col" className="tm-sk-th-gp" aria-sort={sort === 'gp' ? 'descending' : undefined}>
                    <SortHead sort={sort} mine="gp" label="GP" extra="games played" onSort={setSort} />
                  </th>
                  {table.columns.map((c, i) => (
                    <th scope="col" key={c.id} className="tm-sk-th-date" aria-sort={sort === 'level' && i === table.columns.length - 1 ? 'descending' : undefined}>
                      <SortHead sort={sort} mine="level" label={colDate(c.date)} extra="level" onSort={setSort} triangle={i === table.columns.length - 1} />
                    </th>
                  ))}
                  <th scope="col" className="tm-sk-th-chg" aria-sort={sort === 'improved' ? 'descending' : undefined}>
                    <SortHead sort={sort} mine="improved" label="Chg" extra="most improved" onSort={setSort} />
                  </th>
                  <th scope="col" className="tm-sk-th-rec" aria-label="Rec, recommended level">
                    Rec
                  </th>
                  {showNext && (
                    <th scope="col" className="tm-sk-th-next" aria-label={`Next, level signed up with for ${view.upcoming?.name ?? 'the upcoming tournament'}`}>
                      Next
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <LevelsRow key={r.id} r={r} showNext={showNext} onOpen={() => setWho(r.id)} onRec={() => setRecFor(r.id)} />
                ))}
                {noLevel.length > 0 && (
                  <>
                    <tr className="tm-sk-band" data-skills-nohistory>
                      <th scope="colgroup" colSpan={table.columns.length + 4 + (showNext ? 1 : 0)}>
                        <span>No tourney history</span>
                        <span className="tm-sk-band-n">{noLevel.length}</span>
                      </th>
                    </tr>
                    {noLevel.map((r) => (
                      <LevelsRow key={r.id} r={r} showNext={showNext} onOpen={() => undefined} onRec={() => setRecFor(r.id)} />
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Sheet calmFocus open={!!person} title={person?.name ?? ''} onClose={() => setWho(null)} className="tm-sk-sheet">
        {person && <TrendBody p={person} today={view.today} />}
      </Sheet>
      <RecSheet row={recRow} onClose={() => setRecFor(null)} onSaved={setRec} />
    </div>
  );
}

function LevelsRow({ r, showNext, onOpen, onRec }: { r: LevelRow; showNext: boolean; onOpen: () => void; onRec: () => void }) {
  const none = r.current === 0;
  return (
    <tr {...(none ? { 'data-skills-nolevel': r.name } : { 'data-skills-row': r.name })}>
      <th scope="row" className="tm-sk-td-name">
        {none ? (
          <span className="tm-sk-namebtn tm-sk-namestatic">{r.name}</span>
        ) : (
          <button type="button" className="tm-sk-namebtn" onClick={onOpen}>
            {r.name}
          </button>
        )}
      </th>
      <td className="tm-sk-td tm-sk-td-gp" data-skills-gp>
        {r.gp}
      </td>
      {r.cells.map((c, i) => (
        <td key={i} className="tm-sk-td">
          {c.level === null ? (
            <span className="tm-sk-dash" aria-label="Did not play">
              –
            </span>
          ) : (
            <span
              className={`tm-sk-cell tm-sk-${c.tone}${c.latest ? ' tm-sk-latest' : ' tm-sk-older'}`}
              data-tone={c.tone}
              data-skills-latest={c.latest ? '' : undefined}
              aria-label={c.latest ? `${levelShort(c.level)}, latest level` : undefined}
            >
              {levelShort(c.level)}
            </span>
          )}
        </td>
      ))}
      <td className={`tm-sk-td tm-sk-chg tm-sk-t-${none ? 'same' : toneOf(r.change)}`}>{none ? '–' : changeText(r.change)}</td>
      <td className="tm-sk-td tm-sk-td-rec">
        <button
          type="button"
          className={`tm-sk-rec tm-sk-rec-${r.recTone}`}
          onClick={onRec}
          data-skills-rec={r.recTone}
          aria-label={
            r.rec === null
              ? `Rec for ${r.name}: none. Set a Rec`
              : r.recTone === 'differs'
                ? `Rec for ${r.name}: ${levelShort(r.rec)}${none ? '' : `, changed from player’s level ${levelShort(r.current)}`}. Change Rec`
                : `Rec for ${r.name}: ${levelShort(r.rec)}, same as latest level. Change Rec`
          }
        >
          {r.rec === null ? '–' : levelShort(r.rec)}
        </button>
      </td>
      {showNext && (
        <td className="tm-sk-td tm-sk-td-next">
          {r.next === null ? (
            <span className="tm-sk-dash tm-sk-faint" aria-label="Not signed up">
              –
            </span>
          ) : (
            <span className={`tm-sk-cell tm-sk-nextcell tm-sk-${r.nextTone}`} data-skills-next={r.name} aria-label={`Signed up at ${levelShort(r.next)} for the next tournament`}>
              {levelShort(r.next)}
            </span>
          )}
        </td>
      )}
    </tr>
  );
}

/**
 * Zip 126: one player's Rec. The site's level picker (the organizer's flat level list, as on a tournament's level sheet), their latest level
 * named over it, Save (the site's green button) and, when they have a Rec, Clear Rec. A calm toast confirms; the sheet closes.
 */
function RecSheet({ row, onClose, onSaved }: { row: LevelRow | null; onClose: () => void; onSaved: (playerId: string, rec: number | null) => void }) {
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // Zip 127: an old latest level (3.2) starts the picker on the nearest of the five.
  const value = pick ?? row?.rec ?? (row?.current ? snapLevelOrNull(row.current) : null);
  const first = (row?.name ?? '').split(' ')[0];
  const close = () => {
    setPick(null);
    onClose();
  };
  async function save(level: number | null) {
    if (!row || busy) return;
    setBusy(true);
    try {
      const got = await api<RecSaved>('POST', '/api/admin/rec', { playerId: row.id, level });
      onSaved(row.id, got.rec);
      toast(got.rec === null ? `${first}’s Rec cleared` : `${first}’s Rec is ${levelShort(got.rec)}`);
      close();
    } catch (err) {
      toast(err instanceof ApiError || err instanceof Error ? err.message : 'Could not save. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet calmFocus open={!!row} title={row ? `${first}’s Rec` : 'Rec'} onClose={close} className="tm-level-sheet tm-sk-recsheet">
      {row && (
        <div className="stack" data-skills-recsheet={row.name}>
          <p className="tm-sk-recnow" data-skills-recnow>
            {row.current ? (
              <>
                Latest level <b>{levelShort(row.current)}</b>
              </>
            ) : (
              'No level yet'
            )}
            {row.rec !== null && (
              <>
                {' · '}Rec now <b>{levelShort(row.rec)}</b>
              </>
            )}
          </p>
          <LevelList flat value={value} onPick={setPick} />
          <button type="button" className="btn block tm-go" disabled={busy || value === null} onClick={() => void save(value)} data-skills-rec-save>
            {busy ? 'Saving…' : `Save ${value === null ? '' : levelShort(value)}`}
          </button>
          {row.rec !== null && (
            <button type="button" className="btn block ghost" disabled={busy} onClick={() => void save(null)} data-skills-rec-clear>
              Clear Rec
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** The chart's drawing box (the SVG scales to the sheet's width; the pickleball is placed in % of it). */
const W = 320;
const H = 190;
const LEFT = 40;
const RIGHT = 18;
const TOP = 12;
const BOTTOM = 14;

function TrendBody({ p, today }: { p: SkillsView['players'][number]; today: string }) {
  const tr = trendOf(p, today);
  const n = tr.points.length;
  const steps = CHART_LEVELS.length - 1;
  const x = (i: number) => (n <= 1 ? LEFT + (W - LEFT - RIGHT) / 2 : LEFT + 12 + (i * (W - LEFT - RIGHT - 24)) / (n - 1));
  const y = (v: number) => TOP + ((steps - levelStep(v)) * (H - TOP - BOTTOM)) / steps;
  const pts = tr.points.map((pt, i) => ({ x: x(i), y: y(pt.level), ...pt }));
  // Zip 93: this player's dates as "AUG" ("AUG 3" and "AUG 24" when two of their entries fall in the same month).
  const date = skillsDates(tr.list.map((l) => l.date));
  const last = pts[pts.length - 1];
  return (
    <div className="tm-sk-trend" data-skills-trend={p.name}>
      <div className="tm-sk-big">
        <span className="tm-sk-bignum">{levelShort(tr.current)}</span>
        {tr.pill && (
          <span className={`tm-sk-pill tm-sk-${tr.pill.tone}`} data-skills-pill>
            {tr.pill.text}
          </span>
        )}
      </div>
      <figure className="tm-sk-chart" aria-label={`${p.name}’s level, ${tr.points.map((pt) => `${date(pt.date)} ${levelShort(pt.level)}`).join(', ')}`}>
        <div className="tm-sk-plot" style={{ aspectRatio: `${W} / ${H}` } as CSSProperties}>
          <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            {CHART_LEVELS.map((l) => (
              <g key={l.value}>
                <line className="tm-sk-grid" x1={LEFT} x2={W - 4} y1={y(l.value)} y2={y(l.value)} />
                <text className="tm-sk-ylab" x={4} y={y(l.value) + 4}>
                  {l.label}
                </text>
              </g>
            ))}
            {pts.length > 1 && <polyline className="tm-sk-line" points={pts.map((q) => `${q.x},${q.y}`).join(' ')} />}
            {pts.slice(0, -1).map((q) => (
              <circle key={q.date} className="tm-sk-dot" cx={q.x} cy={q.y} r={6} />
            ))}
          </svg>
          {last && (
            <span className="tm-sk-ball" style={{ left: `${(last.x / W) * 100}%`, top: `${(last.y / H) * 100}%` } as CSSProperties} aria-hidden="true">
              <Pickleball />
            </span>
          )}
        </div>
        <div className="tm-sk-xlabs" aria-hidden="true">
          {pts.map((q, i) =>
            // Up to 5 dates under the chart (the first, the last, evenly between); every date is in the list below.
            i === pts.length - 1 || i % Math.ceil(pts.length / 5) === 0 ? (
              <span key={q.date} style={{ left: `${(q.x / W) * 100}%` } as CSSProperties}>
                {date(q.date)}
              </span>
            ) : null,
          )}
        </div>
      </figure>
      <ul className="tm-sk-list">
        {tr.list.map((l) => (
          <li key={l.date} className="tm-sk-li" data-skills-entry={l.date}>
            <span className="tm-sk-date">{date(l.date)}</span>
            {l.change !== null && l.change !== 0 && <span className={`tm-sk-pill tm-sk-${toneOf(l.change)}`}>{changeText(l.change)}</span>}
            {l.change === 0 && <span className="tm-sk-pill tm-sk-same">same</span>}
            <span className="tm-sk-lvl">{levelShort(l.level)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
