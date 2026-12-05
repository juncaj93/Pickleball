// Zip 130 (🎾130.overachiever): ONE line under the final standings, once the reveal is over: "Overachiever award: Vic, $7" and the reason
// ("Beat expectations by 4.2 points per game."). The server sends it only after the reveal and only when the award was on; nobody else's score.
import type { PlayerTournamentView } from '../../shared/tournament';

export function OverLine({ t }: { t: PlayerTournamentView }) {
  const o = t.results?.over;
  if (!o) return null;
  return (
    <p className="tc-ov" data-tc-over>
      <span className="tc-ov-main">
        Overachiever award: {o.names}, {o.amount}
      </span>
      <span className="tc-ov-why">{o.reason}</span>
    </p>
  );
}
