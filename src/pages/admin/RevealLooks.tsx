// Zip 130 (🎾130.overachiever), round 2: "130: reveal looks" (Tournament test page, preview only). The three ways the Overachiever award could
// show on a player's phone when the reveal ends, drawn with the REAL board (src/tournament/Reveal.tsx, finished) and its styles, for Alex to
// pick. Nothing here saves or reads anything.
//   A  the one line under the board (live now)      B  its own small card below the board      C  its own short moment after the board
// Each for three phones: a player who only won the Overachiever award, 1st place who also won it, 2nd place who also won it.
import { useState } from 'react';
import type { PlayerRoundsView, PlayerTournamentView } from '../../../shared/tournament';
import { BoardLook } from '../../tournament/Reveal';
import { OverCard, OverMoment } from '../../tournament/OverLine';
import '../../tournament/gameday-tour.css';
import './tournament-end.css';

type Variant = 'A' | 'B' | 'C';
type Who = 'only' | 'first' | 'second';

const BOARD: [string, string, number][] = [
  ['Parker', '5-1', 62],
  ['Rowan', '4-2', 58],
  ['Sage', '4-2', 55],
  ['Vic', '4-2', 53],
  ['Zoe', '3-3', 50],
  ['Wren', '3-3', 47],
  ['Quinn', '2-4', 44],
  ['Christopher Vanderberg', '2-4', 41],
  ['Reese', '2-4', 39],
  ['Alex', '1-5', 33],
];

export const LOOK_WHO: Record<Who, { name: string; label: string; reason: string }> = {
  only: { name: 'Wren', label: 'Only the award', reason: 'Beat expectations by 4.2 points per game.' },
  first: { name: 'Parker', label: '1st place too', reason: 'Beat expectations by 3.1 points per game.' },
  second: { name: 'Rowan', label: '2nd place too', reason: 'Beat expectations by 2.6 points per game.' },
};

function lookOf(who: Who): { t: PlayerTournamentView; standings: PlayerRoundsView['standings'] } {
  const w = LOOK_WHO[who];
  const standings = BOARD.map(([name, record, points], i) => ({ rank: i + 1, name, record, points, ...(name === w.name ? { me: true as const } : {}) }));
  const t = { id: `look-${who}`, name: 'The Cold Open', results: { over: { names: w.name, amount: '$7', reason: w.reason, mine: true as const } } } as unknown as PlayerTournamentView;
  return { t, standings };
}

/** One look: the board as that player's phone ends it, with the variant's award. */
export function RevealLook({ variant, who }: { variant: Variant; who: Who }) {
  const { t, standings } = lookOf(who);
  const o = t.results!.over!;
  return (
    <div className="stack rl-look" data-rl-look={`${variant}-${who}`}>
      <BoardLook t={t} standings={standings} overLine={variant === 'A'} moment={variant === 'C' ? <OverMoment o={o} /> : undefined} />
      {variant === 'B' && <OverCard o={o} />}
    </div>
  );
}

export function RevealLooks() {
  const [variant, setVariant] = useState<Variant>('A');
  const [who, setWho] = useState<Who>('only');
  return (
    <div className="stack" data-rl>
      <div className="tm-awards-weeks" role="radiogroup" aria-label="Look">
        {(['A', 'B', 'C'] as const).map((v) => (
          <button key={v} type="button" role="radio" aria-checked={variant === v} className={variant === v ? 'tm-awards-week tm-on' : 'tm-awards-week'} onClick={() => setVariant(v)} data-rl-variant={v}>
            {v}
          </button>
        ))}
      </div>
      <div className="tm-awards-weeks" role="radiogroup" aria-label="Phone">
        {(Object.keys(LOOK_WHO) as Who[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={who === k} className={who === k ? 'tm-awards-week tm-on' : 'tm-awards-week'} onClick={() => setWho(k)} data-rl-who={k}>
            {LOOK_WHO[k].label}
          </button>
        ))}
      </div>
      <RevealLook key={`${variant}-${who}`} variant={variant} who={who} />
    </div>
  );
}
