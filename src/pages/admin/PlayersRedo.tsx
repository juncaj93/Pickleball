import '../../players-redo.css';
import { shortDate } from './TournamentHistory';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AdminDashboard, AdminPlayer, PlayerSummary } from '../../../shared/api';
import { formatPrice } from '../../../shared/money';
import { spentText } from '../../../shared/spentTotals';
import { sortPlayers } from '../../../shared/playersList';
import { formatWeekdayShort, localParts, weekTier } from '../../../shared/time';
import { api, ApiError, useLoad } from '../../lib';
import { Sheet, useToast } from '../../ui';
import { Medals } from '../../Medals';
import { WinsProvider } from '../../WinsSheet';
import type { AdminCtx } from '../Admin';
import { balanceOf, heldCents } from './todo';

// Players redo (PLAYERS_REDO, Zip 13): the admin Players tab from the approved mock (p6_E, p5_details, p5_edit). Only drawn while the switch
// is on; off, PlayersTab draws exactly what it did before. Display only: nothing here saves, charges or sends anything. The money actions
// (Mark paid, Refund credit balance, Adjust credit, Hide, Remove) are the same components as before, moved into the two sheets.

export type ChipKind = 'owes' | 'held' | 'credit';
export interface Chip {
  kind: ChipKind;
  cents: number;
}

/** The money chips for a row, in priority order (Owes > Held > Credit), only the ones above $0. The organizer has none (they pay the venue). */
export function chipsFor(d: AdminDashboard, p: AdminPlayer): Chip[] {
  if (d.me?.id === p.id) return [];
  const { owedCents, creditCents } = balanceOf(d, p.id);
  const held = heldCents(d, p.id);
  const out: Chip[] = [];
  if (owedCents > 0) out.push({ kind: 'owes', cents: owedCents });
  if (held > 0) out.push({ kind: 'held', cents: held });
  if (creditCents > 0) out.push({ kind: 'credit', cents: creditCents });
  return out;
}

const CHIP_WORD: Record<ChipKind, string> = { owes: 'Owes', held: 'Held', credit: 'Credit' };

/** The games this player is confirmed in this week or next, soonest first (each with its start). Empty: none. */
export function upcomingGames(d: AdminDashboard, playerId: string): string[] {
  const tz = d.group.timezone;
  const nowMs = Date.parse(d.now);
  return [...d.sessions]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .filter(
      (s) =>
        !s.state.flags.canceled &&
        Date.parse(s.endsAt) > nowMs &&
        weekTier(s.startsAt, nowMs, tz) !== 'later' &&
        s.roster.some((r) => r.playerId === playerId && r.status === 'confirmed'),
    )
    .map((s) => s.startsAt);
}

const dayKeyOf = (ms: number, tz: string): string => {
  const p = localParts(ms, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

/** The NEXT column: the weekday of the soonest game ("Sat"), "Today" for a game today, null for none. */
export function nextWord(d: AdminDashboard, games: string[]): { word: string; today: boolean } | null {
  if (!games.length) return null;
  const tz = d.group.timezone;
  const today = dayKeyOf(Date.parse(d.now), tz) === dayKeyOf(Date.parse(games[0]), tz);
  return today ? { word: 'Today', today: true } : { word: formatWeekdayShort(games[0], tz), today: false };
}

/** The Players list in its automatic order (shared/playersList.ts). */
export function orderedPlayers(d: AdminDashboard, players: AdminPlayer[]): AdminPlayer[] {
  const tz = d.group.timezone;
  return sortPlayers(players, (p) => {
    const games = upcomingGames(d, p.id);
    return {
      name: p.name,
      nextDay: games.length ? dayKeyOf(Date.parse(games[0]), tz) : null,
      nextMs: games.length ? Date.parse(games[0]) : null,
      games: games.length,
      chip: chipsFor(d, p)[0] ?? null,
    };
  });
}

export function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z" />
      <path d="M14.5 6.5l3 3" />
    </svg>
  );
}

const CHIP_CAPTION: Record<ChipKind, string> = { owes: 'unpaid', held: 'held for a game', credit: 'on account' };

/** The "+N" tag inside the first pill (Zip 153): a real button colored like the first extra balance; its bubble lists the other balances (Owes "unpaid", Held "held for a game", Credit "on account"). */
function MoreBubble({ chips, name }: { chips: Chip[]; name: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  // Flip above when there is no room below (the tab bar sits at the bottom of the screen). Measured before the first paint.
  useLayoutEffect(() => {
    if (!open) {
      setUp(false);
      return;
    }
    const bub = bubble.current;
    const b = btn.current;
    if (!bub || !b) return;
    const tabs = document.querySelector('.tabbar');
    const floor = Math.min(window.innerHeight, tabs ? tabs.getBoundingClientRect().top : window.innerHeight) - 8;
    const h = bub.getBoundingClientRect().height;
    const r = b.getBoundingClientRect();
    setUp(r.bottom + 9 + h > floor && r.top - 9 - h > 0);
  }, [open, chips.length]);
  const rest = chips.slice(1);
  return (
    <span className="pr-morewrap" ref={wrap}>
      <button
        type="button"
        ref={btn}
        className={`pr-more pr-t-${rest[0].kind}${open ? ' pr-more-open' : ''}`}
        aria-expanded={open}
        aria-label={`${rest.length} more ${rest.length === 1 ? 'balance' : 'balances'} for ${name}`}
        onClick={() => setOpen((o) => !o)}
        data-pr-more
      >
        +{rest.length}
      </button>
      {open && (
        <span ref={bubble} className={`pr-bubble${up ? ' pr-bubble-up' : ''}`} role="group" aria-label={`Other balances for ${name}`} data-pr-bubble>
          {rest.map((c) => (
            <span className="pr-bub-row" key={c.kind}>
              <span className={`pr-chip pr-${c.kind}`}>
                {CHIP_WORD[c.kind]} {formatPrice(c.cents)}
              </span>
              <span className="pr-bub-cap">{CHIP_CAPTION[c.kind]}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** The list: one card under the month label with a small heading row (PLAYER, PLAYED, NEXT, BALANCE), one line per person, then "Add a person". */
export function PlayersRedoList({ ctx, players, onOpen, onAdd }: { ctx: AdminCtx; players: AdminPlayer[]; onOpen: (id: string) => void; onAdd: () => void }) {
  const month = ctx.d.playersRedoMonth ?? '';
  const sorted = orderedPlayers(ctx.d, players);
  return (
    <div className="pr-wrap" data-players-redo>
      <div className="week-break pr-month">
        <h3 data-pr-month>{month}</h3>
      </div>
      <div className="pr-card">
        <div className="pr-grid">
        <div className="pr-head" aria-hidden="true">
          <span className="pr-h-name">Player</span>
          <span className="pr-h-played">Played</span>
          <span className="pr-h-next">Next</span>
          <span className="pr-h-bal">Balance</span>
        </div>
        <ul className="pr-list" aria-label="Players">
          {sorted.map((p) => {
            const chips = chipsFor(ctx.d, p);
            const next = nextWord(ctx.d, upcomingGames(ctx.d, p.id));
            const n = p.monthPlayed ?? 0;
            const words = [p.name, p.isActive ? '' : 'Hidden', `${n} played`, next ? `next game ${next.today ? 'today' : next.word}` : '', ...chips.map((c) => `${CHIP_WORD[c.kind]} ${formatPrice(c.cents)}`)].filter(Boolean).join(', ');
            return (
              <li key={p.id} className="pr-li" data-player={p.name}>
                <div className="pr-row">
                  <button type="button" className="pr-hit" onClick={() => onOpen(p.id)} aria-label={`${words}. Details`} data-pr-row={p.name} />
                  <span className="pr-name-cell" aria-hidden="true">
                    <b className="pr-name">{p.name}</b>
                    {!p.isActive && (
                      <span className="pr-hidden" data-pr-hidden>
                        Hidden
                      </span>
                    )}
                  </span>
                  <span className="pr-played" aria-hidden="true" data-pr-played>
                    {n}
                  </span>
                  <span className={`pr-next${next?.today ? ' pr-today' : ''}`} aria-hidden="true" data-pr-next>
                    {next ? next.word : '–'}
                  </span>
                  <span className="pr-bal">
                    {chips.length > 0 && (
                      <span className={`pr-chip pr-${chips[0].kind}${chips.length > 1 ? ' pr-has-tag' : ''}`} data-pr-chip={chips[0].kind}>
                        <span aria-hidden="true">
                          {CHIP_WORD[chips[0].kind]} {formatPrice(chips[0].cents)}
                        </span>
                        {chips.length > 1 && <MoreBubble chips={chips} name={p.name} />}
                      </span>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        </div>
      </div>
      <button type="button" className="btn ghost block small pr-add" onClick={onAdd} data-pr-add>
        Add a person
      </button>
    </div>
  );
}

function Kv({ label, value, tone, data }: { label: string; value: string | null; tone?: ChipKind; data: string }) {
  const zero = value === '$0' || value === '0';
  return (
    <div className={`pr-kv${tone ? ` pr-${tone}` : ''}${zero ? ' pr-zero' : ''}`} data-pr-kv={data}>
      <span>{label}</span>
      <b>{value ?? '…'}</b>
    </div>
  );
}

/**
 * The details sheet: the month card (games played, spent), the money card (owes, held for a game, credit, and a cash out request only while
 * one waits), the All time card, then the games and credit history with their buttons (`children`, the same parts as the old sheet).
 */
export function PlayerDetailsSheet({ ctx, player, onClose, onEdit, children }: { ctx: AdminCtx; player: AdminPlayer | null; onClose: () => void; onEdit: (p: AdminPlayer) => void; children?: ReactNode }) {
  return (
    <Sheet
      open={!!player}
      title={player?.name ?? ''}
      onClose={onClose}
      className="pr-sheet"
      // The small pencil sits right after the name; the ✕ stays alone at the top right, as on the edit sheet.
      titleAfter={
        player && (
          <button type="button" className="icon-btn pr-pen" onClick={() => onEdit(player)} aria-label={`Edit ${player.name}`} data-pr-edit>
            <PencilIcon />
          </button>
        )
      }
    >
      {player && <DetailsBody ctx={ctx} player={player}>{children}</DetailsBody>}
    </Sheet>
  );
}

function DetailsBody({ ctx, player, children }: { ctx: AdminCtx; player: AdminPlayer; children?: ReactNode }) {
  // The month and All time numbers come from the server (the organizer's own from Money Totals). Asked again when the data changes.
  const load = useLoad(() => api<PlayerSummary>('GET', `/api/admin/players/${player.id}/summary`), [player.id, ctx.d.version]);
  const sum = load.data;
  const isMe = ctx.d.me?.id === player.id;
  const { owedCents, creditCents } = balanceOf(ctx.d, player.id);
  const held = isMe ? 0 : heldCents(ctx.d, player.id);
  const cashOut = ctx.d.refundRequests.filter((r) => r.playerId === player.id).reduce((t, r) => t + r.cents, 0);
  const month = sum?.month.label ?? ctx.d.playersRedoMonth ?? '';
  return (
    <div className="pr-cards" data-pr-details={player.name}>
      {/* Zip 160: PAYMENT, first: one switch, "Pays another way" (Apple Pay, Zelle, cash). Not for the organizer (they pay the venue). */}
      {!isMe && <PaysAnotherWay ctx={ctx} player={player} />}
      <section className="pr-cd" aria-label={month} data-pr-card="month">
        <h4>{month}</h4>
        <Kv label="Games played" value={sum ? String(sum.month.played) : null} data="month-played" />
        <Kv label="Spent" value={sum ? spentText(sum.month.spentCents, formatPrice) : null} data="month-spent" />
      </section>
      <section className="pr-cd" aria-label="Money" data-pr-card="money">
        <h4>MONEY</h4>
        {isMe ? (
          <div className="pr-kv pr-zero" data-pr-kv="venue">
            <span>You pay the court directly</span>
          </div>
        ) : (
          <>
            <Kv label="Owes" value={formatPrice(owedCents)} tone="owes" data="owes" />
            <Kv label="Held for a game" value={formatPrice(held)} tone="held" data="held" />
            <Kv label="Credit" value={formatPrice(creditCents)} tone="credit" data="credit" />
            {cashOut > 0 && <Kv label="Cash out request" value={formatPrice(cashOut)} tone="credit" data="cash-out" />}
          </>
        )}
      </section>
      <section className="pr-cd" aria-label="All time" data-pr-card="all">
        <h4>ALL TIME</h4>
        <Kv label="Games played" value={sum ? String(sum.allTime.played) : null} data="all-played" />
        <Kv label="Spent" value={sum ? spentText(sum.allTime.spentCents, formatPrice) : null} data="all-spent" />
      </section>
      {/* Zip 58 (picture 47): the TOURNAMENTS card, after ALL TIME, once the player has finished a tournament (the switch on). Read only. */}
      {sum?.tournaments && (
        <section className="pr-cd" aria-label="Tournaments" data-pr-card="tournaments">
          <h4>TOURNAMENTS</h4>
          <Kv label="Played" value={String(sum.tournaments.played)} data="tour-played" />
          <Kv label="Won" value={String(sum.tournaments.won)} data="tour-won" />
          {/* Zip 82: the medals players see next to the name; a tap opens the wins (the same rows the players get). */}
          {(sum.tournaments.medals ?? 0) > 0 && (
            <WinsProvider path="/api/admin/tournament-wins">
              <div className="pr-kv" data-pr-kv="tour-medals">
                <span>Medals</span>
                <b>
                  <Medals n={sum.tournaments.medals!} name={player.name} />
                </b>
              </div>
            </WinsProvider>
          )}
          <Kv label="Runner-up" value={String(sum.tournaments.runnerUp)} data="tour-runner" />
          {sum.tournaments.rows.map((r, i) => (
            <Kv key={`${r.name}-${i}`} label={`${r.name}${r.date ? `, ${shortDate(r.date)}` : ''}`} value={r.finish} data={`tour-row-${i}`} />
          ))}
        </section>
      )}
      {load.error && <p className="small muted">Couldn’t load the month and All time numbers. Close and open again.</p>}
      {children}
    </div>
  );
}

/**
 * Zip 160: the PAYMENT card's one switch. On: this player's I paid shows its "Check Ryan’s $14" card on Home at once ("Tapped I paid."),
 * since no Venmo email will come. Saved at the tap (players.pays_another_way); a failed save puts the switch back and says so.
 */
function PaysAnotherWay({ ctx, player }: { ctx: AdminCtx; player: AdminPlayer }) {
  const toast = useToast();
  const saved = player.paysAnotherWay === true;
  const [on, setOn] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(saved), [saved, player.id]);
  async function flip(next: boolean) {
    setOn(next);
    setBusy(true);
    try {
      await api('PUT', `/api/admin/players/${player.id}/pays-another-way`, { on: next });
      await ctx.reload();
    } catch (err) {
      setOn(!next);
      toast(err instanceof ApiError ? err.message : 'That did not work. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="pr-cd" aria-label="Payment" data-pr-card="payment">
      <h4>PAYMENT</h4>
      <label className="pr-kv pr-switch" data-pr-kv="pays-another-way">
        <span>Pays another way</span>
        <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy} onChange={(e) => void flip(e.target.checked)} data-pays-another-way />
      </label>
    </section>
  );
}

/** The edit sheet: "Edit Nathan" with a round ✕; the form is the same one as before, without Plays and Usual days. */
export function PlayerEditSheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open={open} title={title} onClose={onClose} className="pr-sheet pr-edit-sheet">
      {children}
    </Sheet>
  );
}
