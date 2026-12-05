// Zip 125 (🎾125.tourney drilldown): History's detail page games as the night's scoreboard cards (no browser code here, so the unit tests load
// it). The night's own mappings (src/pages/admin/scoreboardData.ts boardGame, roundGame); a game the night never played (a playoff left over,
// a round never reached) is read only and says "Not played". Played and skipped games read exactly as on the night.
import type { TournamentDetailView } from '../../../shared/tournamentHistory';
import { type BoardGame, boardGame, roundGame } from './scoreboardData';

export function historyCards(v: Pick<TournamentDetailView, 'games'>): BoardGame[] {
  const cards = v.games.kind === 'doubles' ? v.games.list.map((g) => boardGame(g, { round: null, started: true, over: true })) : v.games.list.map(roundGame);
  return cards.map((g) => (g.status === 'done' || g.status === 'off' ? { ...g, needs: false, fixable: false } : { ...g, status: 'off', needs: false, fixable: false, note: 'Not played' }));
}
