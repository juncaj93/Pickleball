// Zip 115 (🎾115.partner): Pick your partner, the ORGANIZER side (pictures ADMIN 1 to 5). The Pairs list (ranked by team total, pending pairs
// included: the ball lights once approved), a pair's sheet (each rating with where it came from, every team ranked with this one lit, Approve
// this pair / Pair with someone else), the picker (open players with ratings; tap one to see where the new team would rank; confirm), Lock
// teams on game day, and Text group (Messages with everyone's number and the invite). The organizer sees every rating; players never do.
// The list's ratings load when the sheet opens (GET .../pairs): nothing new on Home or the 5 second check.
import { useEffect, useState } from 'react';
import type { AdminTournamentView } from '../../../shared/tournament';
import {
  firstName,
  levelText,
  type PairListRow,
  pairName,
  pairRowGold,
  pairRowWords,
  pairState,
  pairsLine,
  pairSums,
  rankWith,
  type RatedPlayer,
} from '../../../shared/partner';
import { smsHref } from '../../../shared/messages';
import { api, ApiError, isIOS, VIEW_ONLY_MESSAGE } from '../../lib';
import { Pickleball, Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './partner-pairs.css';

function errText(err: unknown): string {
  if (err instanceof ApiError) return err.status === 403 && /view only/i.test(err.message) ? VIEW_ONLY_MESSAGE : err.message;
  return 'That did not work. Try again.';
}

/** The Pairs button's second line, from the sign-ups the card already has (no ratings, no new read): "4 pairs · 2 waiting · 1 looking". */
export function pairsButtonLine(t: AdminTournamentView): string {
  return pairsLine(stateOf(t));
}
/** Waiting on someone (a pair to approve, or an ask not answered): the pill's "2 waiting". */
export function waitingCount(t: AdminTournamentView): number {
  const s = stateOf(t);
  return s.pairs.filter((p) => !p.approved).length + s.asks.length;
}
function stateOf(t: AdminTournamentView) {
  return pairState(
    t.signups.map((x) => ({ playerId: x.playerId, name: x.name, status: 'in', level: x.level, partnerId: x.partnerId ?? null, partnerAt: x.partnerAt ?? null, teamName: x.teamName ?? null, pairOk: x.pairOk ?? null })),
  );
}

/** "Self-rated this tournament", "Self-rated last tournament, Oct 12", "Your level for this tournament", "No rating yet". */
function ratedFrom(p: RatedPlayer): string {
  if (p.from === 'quick') return 'Only you see this';
  if (p.from === 'now') return 'Self-rated this tournament';
  if (p.from === 'set') return 'Your level for this tournament';
  if (p.from === 'last') {
    const d = p.lastDate ? new Date(`${p.lastDate}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null;
    return d ? `Self-rated last tournament, ${d}` : 'Self-rated last tournament';
  }
  return 'No rating yet';
}
const shortFrom = (p: RatedPlayer) => (p.from === 'last' ? 'last tournament' : p.from === null ? 'no rating' : 'this tournament');

type Loaded = { rows: PairListRow[]; locked: boolean };

/**
 * PAIRS (ADMIN 2): one sheet. Strongest total first; each row the ball (gold once approved), "Vic + Reese", "3.5 + 3.1 = 6.6", and on the right
 * Locked in / Approved / Pending approval / "Sage not yet" / Looking. A tap opens the pair (or, for a player looking, the picker).
 */
export function PairsSheet({ ctx, t, open, onClose, onPlayers }: { ctx: AdminCtx; t: AdminTournamentView; open: boolean; onClose: () => void; onPlayers?: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'pair'; key: string } | { kind: 'pick'; who: string; drop: string[] }>({ kind: 'list' });
  const [pickTo, setPickTo] = useState<string | null>(null);
  // The rows load when the sheet opens, and again after every save (and whenever the card's own sign-ups change under it).
  const stamp = JSON.stringify(t.signups.map((s) => [s.playerId, s.partnerId, s.pairOk, s.teamName, s.level]));
  async function load() {
    try {
      setData(await api<Loaded>('GET', `/api/admin/tournament/${t.id}/pairs`));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    if (!open) {
      setView({ kind: 'list' });
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stamp]);
  async function tap(body: Record<string, unknown>, done: string) {
    if (busy) return false;
    setBusy(true);
    try {
      await api('POST', `/api/admin/tournament/${t.id}/pairs`, body);
      await ctx.reload().catch(() => undefined);
      await load();
      toast(done);
      return true;
    } catch (err) {
      toast(errText(err), 'error');
      void load();
      return false;
    } finally {
      setBusy(false);
    }
  }
  const rows = data?.rows ?? [];
  const ranked = rows.filter((r) => r.b);
  const looking = rows.filter((r) => !r.b);
  // Zip 183: a Quick tourney's teams (no signup, no tickets): Lock teams waits until everyone has a partner.
  const alone = t.quick === true && looking.length > 0;
  const row = view.kind === 'pair' ? (rows.find((r) => r.key === view.key) ?? null) : null;
  const title = view.kind === 'pair' && row && row.b ? pairName(row.a.name, row.b.name) : view.kind === 'pick' ? `Pair ${firstName(rows.find((r) => r.a.id === view.who)?.a.name ?? rows.find((r) => r.b?.id === view.who)?.b?.name ?? '')} with` : t.name;
  return (
    <Sheet calmFocus open={open} title={title} onClose={onClose} className="tm86-sheet pr-sheet">
      {failed && !data ? (
        <div className="stack" data-pr-failed>
          <p className="tm-note">Could not load the pairs.</p>
          <button type="button" className="btn secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p className="tm-note" aria-busy="true">
          Loading…
        </p>
      ) : view.kind === 'list' ? (
        <div className="stack pr-stack">
          <section className="pr-card" aria-label="Pairs, strongest first" data-pr-list>
            <h3 className="pr-head">Pairs · strongest first</h3>
            {rows.length === 0 && <p className="tm-note pr-none">No pairs yet</p>}
            <ul className="pr-rows">
              {[...ranked, ...looking].map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className="pr-row"
                    disabled={data.locked}
                    onClick={() => (r.b ? setView({ kind: 'pair', key: r.key }) : setView({ kind: 'pick', who: r.a.id, drop: [] }))}
                    data-pr-row={r.key}
                    data-pr-status={r.status}
                  >
                    <span className="pr-dot" aria-hidden="true" />
                    <span className={pairRowGold(r) ? 'tc-tw-ball tc-tw-ball-gold pr-ball' : 'tc-tw-ball pr-ball'} aria-hidden="true">
                      <Pickleball />
                    </span>
                    <span className="pr-names">
                      <b>{r.b ? `${r.a.name} + ${r.b.name}` : r.a.name}</b>
                      <span>{pairSums(r)}</span>
                    </span>
                    <span className={`pr-state pr-state-${r.status}`}>{t.quick ? (r.b ? 'Paired' : 'No partner yet') : pairRowWords(r)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {/* Game day (tickets closed): Lock teams makes the approved pairs the night's teams, with their games. */}
          {t.day && t.day.phase === 'none' && t.status === 'tickets' && t.styleDecided && (
            <>
              <button
                type="button"
                className="btn block big"
                disabled={busy || !t.day.canDraft || alone}
                onClick={async () => {
                  if (busy) return;
                  setBusy(true);
                  try {
                    await api('POST', `/api/admin/tournament/${t.id}/teams`, { action: 'pairs' });
                    await ctx.reload().catch(() => undefined);
                    toast('Teams locked');
                    onClose();
                  } catch (err) {
                    toast(errText(err), 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
                data-pr-lock
              >
                Lock teams
              </button>
              {alone && (
                <p className="tm-gd-note pr-why" role="status" data-pr-lock-why>
                  Tap a name to give them a partner.
                </p>
              )}
              {!t.day.canDraft && t.day.why && (
                <p className="tm-gd-note pr-why" role="status" data-pr-lock-why>
                  {t.day.why}
                </p>
              )}
            </>
          )}
          {onPlayers && (
            <button type="button" className="tm-quiet-link pr-players" onClick={onPlayers} data-pr-players>
              Tickets and levels
            </button>
          )}
        </div>
      ) : view.kind === 'pair' && row && row.b ? (
        <PairBody
          key={row.key}
          row={row}
          all={ranked}
          busy={busy}
          onApprove={() => void tap({ action: 'approve', a: row.a.id, b: row.b!.id }, `${pairName(row.a.name, row.b!.name)} approved`).then((ok) => ok && setView({ kind: 'list' }))}
          onElse={() => {
            setPickTo(null);
            setView({ kind: 'pick', who: row.a.id, drop: [row.a.id, row.b!.id] });
          }}
          onName={(name) => void tap({ action: 'name', a: row.a.id, name }, 'Team name saved')}
        />
      ) : view.kind === 'pick' ? (
        <PickBody
          who={rows.flatMap((r) => [r.a, ...(r.b ? [r.b] : [])]).find((p) => p.id === view.who)!}
          open={looking.map((r) => r.a).filter((p) => p.id !== view.who)}
          all={ranked}
          drop={view.drop}
          picked={pickTo}
          onPick={setPickTo}
          busy={busy}
          onPair={(b) => void tap({ action: 'pair', a: view.who, b: b.id }, `${pairName(rows.flatMap((r) => [r.a, ...(r.b ? [r.b] : [])]).find((p) => p.id === view.who)?.name ?? '', b.name)} paired`).then((ok) => ok && setView({ kind: 'list' }))}
        />
      ) : (
        <p className="tm-note">This just changed.</p>
      )}
    </Sheet>
  );
}

/** Every team, ranked by total, this one lit (ADMIN 3 and 4's lower card). */
function Ranked({ label, rows, lit }: { label: string; rows: PairListRow[]; lit: string }) {
  return (
    <section className="pr-card" aria-label={label} data-pr-ranked>
      <h3 className="pr-head">{label}</h3>
      <ol className="pr-rank">
        {rows.map((r) => (
          <li key={r.key} className={r.key === lit ? 'pr-lit' : undefined} data-pr-rank={r.key}>
            <span className="pr-n">{r.rank}</span>
            <span className="pr-rank-name">{r.b ? pairName(r.a.name, r.b.name) : r.a.name}</span>
            <span className="pr-total">{levelText(r.total)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A pair (ADMIN 3): who picked whom, each rating and where it came from, every team ranked, Approve this pair / Pair with someone else. */
function PairBody({ row, all, busy, onApprove, onElse, onName }: { row: PairListRow; all: PairListRow[]; busy: boolean; onApprove: () => void; onElse: () => void; onName: (name: string) => void }) {
  const b = row.b!;
  const [naming, setNaming] = useState(false);
  const [draft, setDraft] = useState(row.teamName ?? '');
  const lead =
    row.status === 'asked'
      ? `${firstName(row.a.name)} picked ${firstName(b.name)} · ${firstName(b.name)} hasn’t answered`
      : row.status === 'pending'
        ? 'Both said yes'
        : row.status === 'locked'
          ? 'Approved · both paid'
          : row.a.from === 'quick'
            ? 'Paired'
            : 'Approved';
  const approved = row.status === 'approved' || row.status === 'locked';
  return (
    <div className="stack pr-stack" data-pr-pair={row.key}>
      <p className="tm-eyebrow pr-lead">{lead}</p>
      <section className="pr-card" aria-label="Ratings" data-pr-ratings>
        <h3 className="pr-head">Ratings</h3>
        <ul className="pr-ratings">
          {[row.a, b].map((p) => (
            <li key={p.id}>
              <span className="pr-lvl">{p.level === null ? '?' : levelText(p.level)}</span>
              <span className="pr-who">
                <b>{p.name}</b>
                <span>{ratedFrom(p)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Ranked label="All teams · total rating" rows={all} lit={row.key} />
      {row.status !== 'asked' && (
        <div className="pr-name-row">
          {naming ? (
            <form
              className="pr-name-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) {
                  onName(draft.trim());
                  setNaming(false);
                }
              }}
            >
              <input className="tc-gd-yt-input" value={draft} maxLength={24} onChange={(e) => setDraft(e.target.value)} aria-label="Team name" data-pr-name-input />
              <button type="submit" className="btn" disabled={busy || !draft.trim()} data-pr-name-save>
                Save
              </button>
            </form>
          ) : (
            <button type="button" className="tm-quiet-link pr-name-link" onClick={() => setNaming(true)} data-pr-name-edit>
              {row.teamName ? `Team name: ${row.teamName}` : 'Add a team name'}
            </button>
          )}
        </div>
      )}
      <div className="pr-btns">
        {!approved && (
          <button type="button" className="btn block big" disabled={busy} onClick={onApprove} data-pr-approve>
            Approve this pair
          </button>
        )}
        <button type="button" className="btn block big pr-else" disabled={busy} onClick={onElse} data-pr-else>
          Pair with someone else
        </button>
      </div>
    </div>
  );
}

/** Pair with someone else (ADMIN 4): the open players with ratings; a tap shows where the new team would rank; the confirm under it. */
function PickBody({
  who,
  open,
  all,
  drop,
  picked,
  onPick,
  busy,
  onPair,
}: {
  who: RatedPlayer;
  open: RatedPlayer[];
  all: PairListRow[];
  drop: string[];
  picked: string | null;
  onPick: (id: string) => void;
  busy: boolean;
  onPair: (b: RatedPlayer) => void;
}) {
  const other = open.find((p) => p.id === picked) ?? null;
  const key = other ? `${who.id}+${other.id}` : '';
  const where = other ? rankWith(all, { key, a: who, b: other }, [...drop, who.id, other.id]) : [];
  return (
    <div className="stack pr-stack" data-pr-pick={who.id}>
      <p className="tm-eyebrow pr-lead">Open players</p>
      {open.length === 0 ? (
        <p className="tm-note" data-pr-none-open>
          Nobody is open right now.
        </p>
      ) : (
        <div className="pp-grid pr-grid" role="group" aria-label="Open players">
          {open.map((p) => (
            <button key={p.id} type="button" className="pp-tile pr-tile" aria-pressed={picked === p.id} onClick={() => onPick(p.id)} data-pr-open-player={p.name}>
              <span className="pp-tile-name">{p.name}</span>
              <span className="pp-tile-tag">
                {p.level === null ? '?' : levelText(p.level)}
                {p.from === 'quick' ? '' : ` · ${shortFrom(p)}`}
              </span>
            </button>
          ))}
        </div>
      )}
      {other && <Ranked label="Where they’d rank" rows={where} lit={key} />}
      {other && (
        <button type="button" className="btn block big" disabled={busy} onClick={() => onPair(other)} data-pr-pair-go>
          Pair {firstName(who.name)} + {firstName(other.name)}
        </button>
      )}
    </div>
  );
}

/**
 * TEXT GROUP (ADMIN 1, Remind's place on a Pick your partner card): Messages with every active player's number and the invite ("The Cold Open
 * is Pick your partner: sign up and pick who you play with. <link>"). The organizer taps Send; the site never sends a text.
 */
export function textGroupHref(ctx: AdminCtx, t: AdminTournamentView, link: string): { href: string; missing: string[] } {
  const org = ctx.d.me?.id ?? null;
  const list = ctx.d.players.filter((p) => p.isActive && p.id !== org);
  const phones = list.map((p) => p.phone).filter((p): p is string => !!p);
  const body = `${t.name} is Pick your partner. Sign up and pick who you want to play with: ${link}`;
  return { href: smsHref(phones.length ? phones : null, body, isIOS), missing: list.filter((p) => !p.phone).map((p) => p.name) };
}
