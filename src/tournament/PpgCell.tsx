// Zip 139 (🎾139.ppg): the reveal board's and the results board's Americano cell (its own small file: both boards import it).
/**
 * Zip 139: an Americano row's one number, points per game ("11.0 PPG"), and the small tiebreak line under it only where a tiebreaker split the
 * row from a neighbor showing the same number ("+1.2 diff", "3 wins"). The reveal board and the results board share it.
 */
export function PpgCell({ ppg, tie }: { ppg: string; tie?: string }) {
  return (
    <span className="tc-rv-ppg" data-tc-ppg={ppg}>
      <b className="tc-rv-ppg-n">
        {ppg}
        <span className="tc-rv-ppg-u" aria-hidden="true">
          {' '}
          PPG
        </span>
        <span className="sr-only"> points per game</span>
      </b>
      {tie && (
        <span className="tc-rv-tie" data-tc-tie>
          {tie}
        </span>
      )}
    </span>
  );
}
