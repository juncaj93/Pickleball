// Zip 186 (🎾186.venmo): a Venmo payment and what to do with it. One file for both places, fetched on demand: the Venmo card at the top of Settings
// (VenmoCard) and the buttons of admin Home's card (VenmoHome). The same steps, the same words, the same calls (server/venmoTap.ts).
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { PAIR, type VenmoCard as HomeCard, type VenmoFit, type VenmoPick, type VenmoRow, venmoAmount, venmoDay } from '../../../shared/venmoAutoPaid';
import { api, storageGet, storageSet } from '../../lib';
import type { AdminCtx } from '../Admin';
import { useAction } from './action';
import './venmo-pay.css';

const NONE: VenmoPick = { fits: [] };
type Tap = (body: Record<string, unknown>, done: string, fit?: VenmoFit) => void;
type Step = 'start' | 'who' | 'confirm' | { games: string; name: string };

const Btn = ({ kind = 'gray', busy, onClick, tag, children }: { kind?: 'go' | 'gray' | 'red'; busy?: boolean; onClick: () => void; tag: string; children: ReactNode }) => (
  <button type="button" className={`vp-btn vp-${kind}`} disabled={busy} data-vp={tag} onClick={onClick}>
    {children}
  </button>
);
const Links = ({ children }: { children: ReactNode }) => <div className="vp-links">{children}</div>;
const Link = ({ go, busy, onClick, tag, children }: { go?: boolean; busy?: boolean; onClick: () => void; tag: string; children: ReactNode }) => (
  <button type="button" className={`vp-link${go ? ' vp-link-go' : ''}`} disabled={busy} data-vp={tag} onClick={onClick}>
    {children}
  </button>
);

/**
 * `aside`: the site put it with the Ignored ones by itself, so only Apply (and Undo ignore, when its sender is always ignored).
 * The buttons under one payment. `paid`: this payment marked a game, so it can change game or come off; its `pick` and `undo` words come when it is opened.
 */
function PayActions({ cents, pick = NONE, paid, aside, busy, tap }: { cents: number; pick?: VenmoPick; paid?: { undo: string | null; stuck?: string } | null; aside?: VenmoRow['aside']; busy: boolean; tap: Tap }) {
  const [step, setStep] = useState<Step>('start');
  // A step's own buttons are gone after it: the keyboard and a screen reader stay on this payment.
  const box = useRef<HTMLDivElement>(null);
  const go = (next: Step) => {
    setStep(next);
    box.current?.focus({ preventScroll: true });
  };
  const amount = venmoAmount(cents);
  const first = (name: string) => name.trim().split(/\s+/)[0];
  const known = pick.player;
  const apply = (f: VenmoFit) =>
    tap(
      {
        action: 'apply',
        playerId: f.playerId,
        ...(f.sessionId ? { sessionId: f.sessionId, alsoId: f.alsoId } : { tournamentId: f.tournamentId }),
        ...(paid ? { change: true } : {}),
        // Reached through "Someone else": it says nothing about who the sender is.
        ...(known && known.id !== f.playerId ? { other: true } : {}),
      },
      `${f.name} is paid`,
      f,
    );
  const game = (f: VenmoFit) => (
    <div className="vp-game" key={`${f.playerId}:${f.sessionId ?? f.tournamentId}:${f.alsoId ?? ''}`} data-vp-game={f.label}>
      <span>
        <strong>
          {f.label.split(PAIR).map((day, i) => (
            // A line may end between the two days, not inside one.
            <Fragment key={day}>
              {i > 0 && PAIR}
              <span className="vp-day">{day}</span>
            </Fragment>
          ))}
        </strong>
        <span className="vp-sub">
          {f.name} owes {amount}
        </span>
      </span>
      <button type="button" className="vp-btn vp-go" disabled={busy} data-vp="apply" aria-label={`Apply ${amount} to ${f.name}, ${f.label}`} onClick={() => apply(f)}>
        Apply
      </button>
    </div>
  );
  const pickGame = () => go(known ? { games: known.id, name: known.name } : 'who');
  const ignore = () => tap({ action: 'ignore' }, 'Ignored');
  const wrap = (children: ReactNode) => (
    <div className="vp-acts" ref={box} tabIndex={-1} data-vp-step={typeof step === 'string' ? step : 'games'}>
      {children}
    </div>
  );

  if (step === 'confirm')
    return wrap(
      <>
        <p className="vp-line">{paid?.undo ?? paid?.stuck}</p>
        <div className="vp-two">
          {paid?.undo && (
            <Btn kind="red" busy={busy} tag="yes-remove" onClick={() => tap({ action: 'not_pickleball' }, 'Mark taken off')}>
              Yes, remove
            </Btn>
          )}
          <Btn busy={busy} tag="keep" onClick={() => go('start')}>
            {paid?.undo ? 'Keep it' : 'Back'}
          </Btn>
        </div>
      </>,
    );

  if (step === 'who') {
    const people = [...new Map(pick.fits.filter((f) => f.playerId !== known?.id).map((f) => [f.playerId, f.name])).entries()];
    return wrap(
      <>
        <p className="vp-line">{people.length ? 'Who is it for?' : `${known ? 'Nobody else' : 'Nobody'} owes ${amount}`}</p>
        {people.length > 0 && (
          <div className="vp-chips">
            {people.map(([id, name]) => (
              <Btn key={id} busy={busy} tag="person" onClick={() => go({ games: id, name })}>
                {name}
              </Btn>
            ))}
          </div>
        )}
        <Links>
          {known ? (
            <Link go tag="back" onClick={() => go({ games: known.id, name: known.name })}>
              Back
            </Link>
          ) : (
            <span />
          )}
          <Link tag="cancel" onClick={() => go('start')}>
            Cancel
          </Link>
        </Links>
      </>,
    );
  }

  if (typeof step === 'object') {
    const games = pick.fits.filter((f) => f.playerId === step.games);
    return wrap(
      <>
        {games.length ? games.map(game) : <p className="vp-line">{`${step.name} has no ${paid ? 'other ' : ''}game at ${amount}`}</p>}
        <Links>
          <Link go tag="someone" onClick={() => go('who')}>
            Someone else
          </Link>
          <Link tag="cancel" onClick={() => go('start')}>
            Cancel
          </Link>
        </Links>
      </>,
    );
  }

  if (paid)
    return wrap(
      <div className="vp-two">
        <Btn busy={busy} tag="change" onClick={() => (paid.stuck ? go('confirm') : pickGame())}>
          Change game
        </Btn>
        <Btn busy={busy} tag="not-pickleball" onClick={() => go('confirm')}>
          Not pickleball
        </Btn>
      </div>,
    );
  if (aside)
    return wrap(
      <div className="vp-two">
        <Btn kind="go" busy={busy} tag="pick" onClick={pickGame}>
          Apply to a game
        </Btn>
        {aside === 'always' && (
          <Btn busy={busy} tag="undo-ignore" onClick={() => tap({ action: 'undo_ignore' }, 'Back')}>
            Undo ignore
          </Btn>
        )}
      </div>,
    );
  const likely = pick.likely === undefined ? undefined : pick.fits[pick.likely];
  if (likely)
    return wrap(
      <>
        {game(likely)}
        <Links>
          <Link go busy={busy} tag="another" onClick={pickGame}>
            Another game
          </Link>
          <Link busy={busy} tag="ignore" onClick={ignore}>
            Ignore
          </Link>
        </Links>
      </>,
    );
  return wrap(
    <>
      <div className="vp-two">
        <Btn kind="go" busy={busy} tag="pick" onClick={pickGame}>
          Apply to a game
        </Btn>
        <Btn busy={busy} tag="ignore" onClick={ignore}>
          Ignore
        </Btn>
      </div>
      {pick.always && (
        <Link busy={busy} tag="always" onClick={() => tap({ action: 'always_ignore' }, `${first(pick.always!)} is always ignored`)}>
          Always ignore {pick.always}
        </Link>
      )}
    </>,
  );
}

/** One tap on one payment, for both places: the Home card goes at once, and comes back when the answer is no. */
function useTap(ctx: AdminCtx, id: string, after?: { draw: (body: Record<string, unknown>, fit?: VenmoFit) => void; settled: (ok: boolean) => void }): { busy: boolean; tap: Tap } {
  const { busy, run, pending } = useAction(ctx);
  const key = `venmo:${id}`;
  const tap: Tap = (body, done, fit) => {
    after?.draw(body, fit);
    const send = (b: Record<string, unknown>) => api<{ half?: boolean }>('POST', `/api/admin/venmo-card/${id}`, b);
    // A payment for two games comes off both first, then goes on the new one (server/venmoTap.ts).
    void run(() => send(body).then((r) => (r.half ? send({ ...body, change: undefined }) : r)), done, {
      key,
      patch: (d) => ({ ...d, venmoCards: (d.venmoCards ?? []).filter((x) => x.id !== id) }),
      what: body.action === 'apply' ? 'Apply' : done,
    }).then((ok) => after?.settled(ok));
  };
  return { busy: busy || pending(key), tap };
}

/** Admin Home: the buttons under "Vic Lane sent $14". Visible without a tap (it is an alert). */
export function VenmoHome({ ctx, c }: { ctx: AdminCtx; c: HomeCard }) {
  const { busy, tap } = useTap(ctx, c.id);
  return <PayActions cents={c.cents} pick={c.pick} busy={busy} tap={tap} />;
}

// ---------- Settings ----------

const SYMBOL: Record<VenmoRow['state'], { path: string; label: string }> = {
  paid: { path: 'M7.5 12.4l3 3 6-6.4', label: 'Marked paid' },
  open: { path: 'M12 6.6v6.6M12 17v.2', label: 'Not marked' },
  ignored: { path: 'M9 12h6', label: 'Ignored' },
};

function PayRow({ ctx, row, isNew, redraw, refresh }: { ctx: AdminCtx; row: VenmoRow; isNew: boolean; redraw: (r: VenmoRow) => void; refresh: () => void }) {
  const [opened, setOpened] = useState<boolean | null>(null);
  const item = useRef<HTMLLIElement>(null);
  const tz = ctx.d.group.timezone;
  // What a paid one can do (or one the site put aside) is asked when it is opened, never before.
  const [paid, setPaid] = useState<{ pick: VenmoPick; undo: string | null; stuck?: string } | null>(null);
  const { busy, tap } = useTap(ctx, row.id, {
    draw: (body, fit) => {
      setOpened(false);
      // Its buttons go: the keyboard and a screen reader stay on this row.
      if (item.current?.contains(document.activeElement)) item.current.querySelector<HTMLElement>('.vp-line-btn')?.focus({ preventScroll: true });
      if (fit) redraw({ ...row, state: 'paid', mine: true, status: fit.alsoId ? '2 games' : fit.sessionId ? `${fit.label} game` : fit.label, pick: undefined, days: fit.alsoId ? fit.label.split(PAIR) : undefined, aside: undefined });
      else if (body.action === 'undo_ignore') redraw({ ...row, state: 'open', status: 'Not marked', pick: undefined, aside: undefined });
      else redraw({ ...row, state: 'ignored', status: 'Ignored', mine: undefined, pick: undefined, days: undefined, aside: undefined });
    },
    settled: (ok) => {
      setOpened(null);
      // Refused, or no signal: the row is again what it was, also when the list cannot be read now.
      if (!ok) redraw(row);
      refresh();
    },
  });
  const can = row.state !== 'paid' || !!row.mine;
  const open = can && (opened ?? (row.state === 'open' && row.pick?.likely !== undefined));
  const ask = open && (row.state === 'paid' || !!row.aside);
  useEffect(() => {
    setPaid(null);
    if (!ask) return undefined;
    let live = true;
    api<{ pick: VenmoPick; undo: string | null; stuck?: string }>('GET', `/api/admin/venmo/${row.id}`).then(
      (r) => live && setPaid(r),
      () => live && setPaid({ pick: NONE, undo: null, stuck: 'That did not load. Try again.' }),
    );
    return () => {
      live = false;
    };
  }, [ask, row.id, row.status, ctx.d.now]);
  const id = `vp-${row.id}`;
  const line = (
    <>
      <span className={`vp-dot vp-dot-${row.state}`} role="img" aria-label={SYMBOL[row.state].label}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={SYMBOL[row.state].path} />
        </svg>
      </span>
      <span className="vp-who">
        <strong>{row.name}</strong>
        <span className="vp-sub">{row.status}</span>
      </span>
      <span className="vp-right">
        <strong>{venmoAmount(row.cents)}</strong>
        <span className="vp-sub">{venmoDay(row.at, tz, Date.parse(ctx.d.now))}</span>
      </span>
    </>
  );
  return (
    <li ref={item} className={`vp-row${isNew ? ' vp-new' : ''}`} data-venmo-row={row.state} data-new={isNew || undefined}>
      {can ? (
        <button type="button" className="vp-line-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpened(!open)}>
          {line}
        </button>
      ) : (
        <div className="vp-line-btn" tabIndex={-1}>{line}</div>
      )}
      {open && (
        <div className="vp-open" id={id}>
          {row.state === 'ignored' && !row.aside ? (
            <div className="vp-acts vp-two">
              <Btn busy={busy} tag="undo-ignore" onClick={() => tap({ action: 'undo_ignore' }, 'Back')}>
                Undo ignore
              </Btn>
            </div>
          ) : row.only ? (
            <div className="vp-acts vp-two">
              <Btn busy={busy} tag="ignore" onClick={() => tap({ action: 'ignore' }, 'Ignored')}>
                Ignore
              </Btn>
            </div>
          ) : (
            <>
              {row.days && <p className="vp-line">{row.days.join(' · ')}</p>}
              <PayActions key={row.state} cents={row.cents} pick={ask ? paid?.pick : row.pick} paid={row.state === 'paid' ? (paid ?? { undo: null }) : null} aside={row.aside} busy={busy || (ask && !paid)} tap={tap} />
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** The payments this phone has shown already, so a new one is tinted once. */
const SEEN_KEY = 'pb_venmo_seen';
/** The last answer, for as long as the page is open: coming back to Settings draws it at once. */
let last: VenmoRow[] | null = null;

/** The last 2 payments, at the top of Settings. Read when Settings opens and again when the organizer's screens learn something new. */
export function VenmoCard({ ctx }: { ctx: AdminCtx }) {
  const [rows, setRows] = useState(last);
  const [failed, setFailed] = useState(false);
  // Which ones were seen before this visit: a tint stays until he leaves Settings.
  const [seen] = useState(() => new Set((storageGet(SEEN_KEY) ?? '').split(',')));
  const turn = useRef(0);
  const refresh = useCallback(() => {
    const mine = ++turn.current;
    api<{ rows: VenmoRow[] }>('GET', '/api/admin/venmo').then(
      (r) => {
        if (mine !== turn.current) return;
        last = r.rows;
        setRows(r.rows);
        setFailed(false);
        if (r.rows.length) storageSet(SEEN_KEY, r.rows.map((x) => x.id).join(','));
      },
      () => mine === turn.current && setFailed(true),
    );
  }, []);
  useEffect(() => {
    refresh();
    return () => void turn.current++;
  }, [refresh, ctx.d.now]);
  if (rows && !rows.length) return null;
  return (
    <section className="card vp-card" aria-labelledby="vp-title" data-venmo-list={rows ? 'ready' : 'loading'}>
      <h2 id="vp-title">Venmo</h2>
      {rows ? (
        <ul>
          {rows.map((r) => (
            <PayRow
              key={r.id}
              ctx={ctx}
              row={r}
              isNew={!seen.has(r.id)}
              refresh={refresh}
              redraw={(next) => {
                turn.current++;
                setRows((cur) => (cur ?? []).map((x) => (x.id === next.id ? next : x)));
              }}
            />
          ))}
        </ul>
      ) : failed ? (
        <p className="vp-line vp-failed">
          Couldn’t load.{' '}
          <button type="button" className="vp-link vp-link-go" onClick={refresh}>
            Try again
          </button>
        </p>
      ) : (
        <ul aria-hidden="true">
          <li className="vp-row vp-wait" />
          <li className="vp-row vp-wait" />
        </ul>
      )}
    </section>
  );
}
