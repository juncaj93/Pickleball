// Zip 115 (🎾115.partner): Pick your partner, the PLAYER side (pictures PLAYER 2 to 11). The partner cards at the top of the tournament
// (someone picked you, waiting on your partner, still need a partner, you're a team, your ask was turned down), the sign up's step 2 (the
// roster in two columns and "Not sure? Add yourself to the open list"), Find a partner (open players only, "Send ask to Vic" at the bottom,
// no pop-up), Change (pick someone else while you wait), Who's in with the pairs joined and their team names, and Name your team. Names only:
// a player never sees a level. The server is server/partner.ts; the rules shared/partner.ts.
import { type ReactNode, useState } from 'react';
import type { PartnerPerson, PlayerPartnerView, PlayerTournamentView } from '../../shared/tournament';
import { firstName } from '../../shared/partner';
import { AlertCard } from '../AlertCard';
import { Pickleball, Sheet } from '../ui';
import { storageGet } from '../lib';
import { dismissOnSite, isDismissed, phoneMemory, rememberOnPhone, useDismissals } from '../dismissals';
import './partner.css';

/** The group's players (the phone already has them): fills a name the server left out (someone asked who is not on the list yet). */
export type Roster = readonly { id: string; name: string }[];

const SEEN_KEY = 'pb_partner_seen';
function readSeen(): string[] {
  try {
    const v = JSON.parse(storageGet(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function remember(key: string) {
  rememberOnPhone(SEEN_KEY, JSON.stringify([...readSeen().filter((x) => x !== key), key].slice(-60)));
  dismissOnSite([`partner:${key}`]);
}

/** A name from the view, else from the group's players. */
export const nameIn = (roster: Roster, id: string, name: string): string => name || roster.find((p) => p.id === id)?.name || 'Your partner';

/**
 * THE PARTNER CARD (one at a time, at the top of the tournament, the site's own alert card):
 *   PLAYER 5   "Wren picked you as a partner" / "Want to team up for The Cold Open?" with Agree and Pick someone else (no X while it waits)
 *              (turned down earlier, the partner left, or the organizer paired them, each one card, then the next)
 *   PLAYER 10  "Parker said yes. You're a team." / "Wren + Parker" with Name your team, until dismissed or the teams lock
 *   PLAYER 4   "Parker hasn't said yes yet" / "You picked Parker. We'll tell you when they answer."
 *   PLAYER 6   "You're signed up. You still need a partner." / "Tap Find a partner to see who's open."
 */
export function PartnerCard({
  t,
  p,
  roster,
  meName,
  org,
  busy,
  onAgree,
  onPickElse,
  onName,
  onFind,
}: {
  t: PlayerTournamentView;
  p: PlayerPartnerView;
  roster: Roster;
  meName: string | null;
  org: string;
  busy: boolean;
  onAgree: (id: string) => void;
  onPickElse: () => void;
  onName: () => void;
  /** Still to pay (the card's button is Lock in): Find a partner rides on this card instead. */
  onFind?: () => void;
}) {
  const [seen, setSeen] = useState<string[]>(readSeen);
  useDismissals();
  const closed = (key: string) => isDismissed(`partner:${key}`) || phoneMemory(seen).includes(key);
  if (p.locked || t.status === 'canceled' || t.status === 'ended') return null;
  const hide = (key: string) => () => {
    remember(key);
    setSeen(readSeen());
  };
  const ask = p.state !== 'pair' ? p.askedBy[0] : undefined;
  if (ask) {
    const who = nameIn(roster, ask.id, ask.name);
    return (
      <AlertCard
        as="section"
        tone="blue"
        icon="court"
        label="Partner ask"
        title={`${firstName(who)} picked you as a partner`}
        sub={`Want to team up for ${t.name}?`}
        data={{ 'data-pp-ask': ask.id }}
        actions={
          <div className="pp-ask-btns">
            <button type="button" className="btn pp-agree" disabled={busy} onClick={() => onAgree(ask.id)} data-pp-agree>
              Agree
            </button>
            <button type="button" className="btn secondary pp-else" disabled={busy} onClick={onPickElse} data-pp-else>
              Pick someone else
            </button>
          </div>
        }
      />
    );
  }
  if (p.turnedDown && !closed(p.turnedDown.key)) {
    const who = firstName(nameIn(roster, '', p.turnedDown.name));
    return (
      <AlertCard
        as="section"
        tone="blue"
        icon="court"
        label="Partner"
        title={p.turnedDown.left ? `${who} dropped out` : `${who} picked someone else`}
        sub="Tap Find a partner to see who’s open."
        data={{ 'data-pp-down': true }}
        xLabel="Hide"
        onX={hide(p.turnedDown.key)}
      />
    );
  }
  const partner = p.partner ? nameIn(roster, p.partner.id, p.partner.name) : '';
  if (p.state === 'pair' && p.partner) {
    const key = `pair:${t.id}:${p.partner.id}`;
    if (closed(key)) return null;
    const title = p.pairBy === 'organizer' ? `${org} paired you with ${firstName(partner)}.` : p.pairBy === 'me' ? `You and ${firstName(partner)} are a team.` : `${firstName(partner)} said yes. You’re a team.`;
    return (
      <AlertCard
        as="section"
        tone="blue"
        icon="court"
        label="Your team"
        title={title}
        sub={p.teamName ?? `${firstName(meName ?? 'You')} + ${firstName(partner)}`}
        data={{ 'data-pp-team': true }}
        xLabel="Hide"
        onX={hide(key)}
        actions={
          p.canName ? (
            <button type="button" className="btn block pp-name-btn" onClick={onName} data-pp-name>
              {p.teamName ? 'Change team name' : 'Name your team'}
            </button>
          ) : undefined
        }
      />
    );
  }
  if (p.state === 'asked' && p.partner) {
    const key = `wait:${t.id}:${p.partner.id}`;
    if (closed(key)) return null;
    return (
      <AlertCard
        as="section"
        tone="blue"
        icon="court"
        label="Partner"
        title={`${firstName(partner)} hasn’t said yes yet`}
        sub={`You picked ${firstName(partner)}. We’ll tell you when they answer.`}
        data={{ 'data-pp-wait': true }}
        xLabel="Hide"
        onX={hide(key)}
      />
    );
  }
  if (p.state === 'open') {
    const key = `open:${t.id}`;
    if (closed(key)) return null;
    return (
      <AlertCard
        as="section"
        tone="blue"
        icon="court"
        label="Partner"
        title="You’re signed up. You still need a partner."
        sub="Tap Find a partner to see who’s open."
        data={{ 'data-pp-open': true }}
        xLabel="Hide"
        onX={hide(key)}
        actions={
          onFind ? (
            <button type="button" className="btn block pp-name-btn" onClick={onFind} data-pp-card-find>
              Find a partner
            </button>
          ) : undefined
        }
      />
    );
  }
  return null;
}

/** Names in two columns (no letters, no circles). A tap picks one; `tag` is the gray line under each name ("Open"). */
export function RosterGrid({ people, picked, onPick, tag, label }: { people: { id: string; name: string }[]; picked: string | null; onPick: (id: string) => void; tag?: string; label: string }) {
  return (
    <div className="pp-grid" role="group" aria-label={label}>
      {people.map((x) => (
        <button key={x.id} type="button" className="pp-tile" aria-pressed={picked === x.id} onClick={() => onPick(x.id)} data-pp-tile={x.name}>
          <span className="pp-tile-name">{x.name}</span>
          {tag && <span className="pp-tile-tag">{tag}</span>}
        </button>
      ))}
    </div>
  );
}

/** The people a player can pick at sign up or Change: the group's players, not themselves, nobody already in a pair (A to Z). */
export function pickable(roster: Roster, p: PlayerPartnerView | undefined, meId: string | null): { id: string; name: string }[] {
  const taken = new Set(p?.taken ?? []);
  return roster.filter((x) => x.id !== meId && !taken.has(x.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/** Sign up, step 2 (PLAYER 2): the roster, then "Not sure? Add yourself to the open list" (straight to step 3 with no partner). */
export function PartnerStep({ people, picked, onPick, onOpen }: { people: { id: string; name: string }[]; picked: string | null; onPick: (id: string) => void; onOpen: () => void }) {
  return (
    <>
      <RosterGrid people={people} picked={picked} onPick={onPick} label="Your partner" />
      <button type="button" className="pp-notsure" onClick={onOpen} data-pp-notsure>
        Not sure? Add yourself to the open list
      </button>
    </>
  );
}

/**
 * Find a partner (PLAYER 7): only the players on the list with no partner, each tagged Open. Tap a name, then "Send ask to Vic" at the bottom.
 * Change (while waiting on someone): the whole roster again with "Not sure?", and the sign-up's own links (Edit my dates, Drop out).
 */
export function FindPartnerSheet({
  open,
  mode,
  people,
  busy,
  current,
  onClose,
  onSend,
  onOpenList,
  extra,
}: {
  open: boolean;
  mode: 'find' | 'change';
  people: { id: string; name: string }[];
  busy: boolean;
  current?: string | null;
  onClose: () => void;
  onSend: (id: string, name: string) => void;
  onOpenList?: () => void;
  extra?: ReactNode;
}) {
  const [picked, setPicked] = useState<string | null>(current ?? null);
  const who = people.find((x) => x.id === picked) ?? null;
  return (
    <Sheet calmFocus open={open} title={mode === 'find' ? 'Find a partner' : 'Your partner'} onClose={onClose} className="tm-sheet pp-sheet">
      <p className="tm-eyebrow">{mode === 'find' ? 'Open players · No partner yet' : 'Pick your partner'}</p>
      {people.length === 0 ? (
        <p className="tm-note pp-empty" data-pp-empty>
          Nobody is open right now.
        </p>
      ) : (
        <RosterGrid people={people} picked={picked} onPick={setPicked} tag={mode === 'find' ? 'Open' : undefined} label={mode === 'find' ? 'Open players' : 'Your partner'} />
      )}
      {mode === 'change' && onOpenList && (
        <button type="button" className="pp-notsure" disabled={busy} onClick={onOpenList} data-pp-notsure>
          Not sure? Add yourself to the open list
        </button>
      )}
      <div className="tm-bottom tm-bottom-stack">
        <button type="button" className="btn" disabled={busy || !who || who.id === current} onClick={() => who && onSend(who.id, who.name)} data-pp-send>
          {who ? `Send ask to ${firstName(who.name)}` : 'Pick a name'}
        </button>
        {extra}
      </div>
    </Sheet>
  );
}

/** One person row of Who's in: the number, the ball (gold once paid), the name, and "Locked in" on your own row once you paid. */
function Row({ n, x, pair }: { n: number; x: PartnerPerson; pair?: boolean }) {
  return (
    <div className={pair ? 'pp-row pp-row-pair' : 'pp-row'} data-pp-row={x.me ? 'me' : x.name} data-pp-gold={x.gold ? '' : undefined}>
      <span className="pp-n">{n}</span>
      <span className={x.gold ? 'tc-tw-ball tc-tw-ball-gold' : 'tc-tw-ball'} aria-hidden="true">
        <Pickleball />
      </span>
      <span className={x.me ? 'pp-name pp-me' : 'pp-name'}>{x.name}</span>
    </div>
  );
}

const PENCIL = (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
    <path d="M14 6l4 4" />
  </svg>
);

/**
 * WHO'S IN (PLAYER 8 and 9): the pairs first, each a joined highlighted block with its two numbers back to back and the team name in a pill
 * centered on it (your own pill has a pencil until the teams lock), then the players still open in the plain list. A ball is gold only for a
 * teammate who has paid. The head counts players ("8 players") until a pair forms, then "3 teams, 2 open".
 */
export function PartnerWho({ p, onName }: { p: PlayerPartnerView; onName?: () => void }) {
  let n = 0;
  const players = p.pairs.length * 2 + p.open.length;
  const head = p.pairs.length ? `${p.pairs.length} ${p.pairs.length === 1 ? 'team' : 'teams'}${p.open.length ? `, ${p.open.length} open` : ''}` : `${players} ${players === 1 ? 'player' : 'players'}`;
  return (
    <section className="tc-tw-card pp-who" aria-label="Who’s in" data-pp-who>
      <div className="tc-tw-head">
        <h3 className="tc-tw-label">Who’s in · {head}</h3>
      </div>
      <div className="pp-list">
        {p.pairs.map((x) => (
          <div key={`${x.a.id}+${x.b.id}`} className={x.mine ? 'pp-pair pp-pair-mine' : 'pp-pair'} data-pp-pair={x.name ?? ''}>
            <div className="pp-pair-rows">
              <Row n={++n} x={x.a} pair />
              <Row n={++n} x={x.b} pair />
            </div>
            {(x.name || (x.mine && onName)) &&
              (x.mine && onName ? (
                <button type="button" className="pp-pill pp-pill-edit" onClick={onName} aria-label={x.name ? `Team ${x.name}, change the name` : 'Name your team'} data-pp-pill-edit>
                  <span>{x.name ?? 'Name your team'}</span>
                  {PENCIL}
                </button>
              ) : (
                <span className="pp-pill" data-pp-pill>
                  {x.name}
                </span>
              ))}
          </div>
        ))}
        {p.open.map((x) => (
          <div key={x.id} className={x.me ? 'pp-solo pp-solo-me' : 'pp-solo'}>
            <Row n={++n} x={x} />
            {x.me && x.gold && <span className="tc-tw-tag tc-tw-gold pp-tag">Locked in</span>}
          </div>
        ))}
        {players === 0 && <p className="tm-note pp-empty">Nobody yet</p>}
      </div>
    </section>
  );
}

/** Name your team (PLAYER 11): the two names over the box, Save name. Either teammate; the last save wins. */
export function NameTeamSheet({ open, names, current, busy, onClose, onSave }: { open: boolean; names: string; current: string | null; busy: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState(current ?? '');
  return (
    <Sheet calmFocus open={open} title="Name your team" onClose={onClose} className="tm-sheet pp-sheet">
      <form
        className="pp-name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) onSave(draft.trim());
        }}
        data-pp-name-sheet
      >
        <label className="tm-eyebrow pp-name-label" htmlFor="pp-team-name">
          {names}
        </label>
        <input id="pp-team-name" className="tc-gd-yt-input pp-name-input" value={draft} maxLength={24} onChange={(e) => setDraft(e.target.value)} autoComplete="off" data-pp-name-input />
        <button type="submit" className="btn block big pp-name-save" disabled={busy || !draft.trim() || draft.trim() === current} data-pp-name-save>
          {busy ? 'Saving…' : 'Save name'}
        </button>
      </form>
    </Sheet>
  );
}
