// Zip 105 (🎾105.pace-20): every plan row from the live functions, one line each, to compare before and after the round times change.
//   npx vite-node scripts/zip105-pace.ts
// Both styles, 1 and 2 courts, 2 / 2.5 / 3 hours, players 6 to 16 (Locked doubles even counts only); then The Cold Open sizes (7:30 to 10 PM,
// 2 courts) with the style each count really plays (playsAmericano) and the Finalize fit line.
import { playsAmericano } from '../shared/tournament';
import { clockLabel, fitWords, nightPlan, ROUND_MINUTES, PLAYOFF_MINUTES, TIE_MINUTES } from '../shared/tournamentPlan';
import { PACE_FLOOR } from '../shared/smartPacing';

const START = 19 * 60 + 30;
console.log(`ROUND_MINUTES ${ROUND_MINUTES[11]}/${ROUND_MINUTES[9]}/${ROUND_MINUTES[7]} PLAYOFF ${PLAYOFF_MINUTES} TIE ${TIE_MINUTES} FLOOR ${PACE_FLOOR}`);
for (const style of ['doubles', 'americano'] as const)
  for (const courts of [1, 2])
    for (const minutes of [120, 150, 180])
      for (let n = 6; n <= 16; n++) {
        if (style === 'doubles' && n % 2) continue;
        const p = nightPlan(n, courts, minutes, style);
        console.log(
          `${style === 'doubles' ? 'LD' : 'AM'} ${String(n).padStart(2)}p ${courts}c ${(minutes / 60).toFixed(1)}h | ${p.fits ? 'fits' : 'TOO TIGHT'} ${String(p.rounds).padStart(2)} rd to ${String(p.gameTo).padStart(2)}${p.gamesEach !== undefined ? ` ${p.gamesEach} each` : ''}${p.breaks ? ` ${p.breaks} brk` : ''}${p.builtIn.semis ? ' +semis' : ''}${p.builtIn.bestOf3 ? ' +bo3' : ''} ${p.minutesUsed} min`,
        );
      }
console.log('\nTHE COLD OPEN (7:30 to 10 PM, 2 courts):');
for (let n = 6; n <= 16; n++) {
  for (const picked of ['doubles', 'americano'] as const) {
    const style = playsAmericano(n) ? 'americano' : picked;
    if (picked === 'americano' && style === 'americano' && playsAmericano(n)) continue;
    const p = nightPlan(n, 2, 150, style);
    console.log(`${String(n).padStart(2)} ${picked === 'doubles' ? 'picked LD' : 'picked AM'} | ${fitWords(p, START).text} | ${p.rounds} rounds${p.gamesEach !== undefined ? `, ${p.gamesEach} each` : ''}, ends ${clockLabel(START + p.minutesUsed)}`);
  }
}
