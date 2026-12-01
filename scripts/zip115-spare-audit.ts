// Zip 115 (🎾115.partner), REPORT ONLY: does a small field with lots of court time leave courts idle? Prints, for each headcount, courts and
// length, how many of the plan's minutes each style uses (the budget is the booked time less the 10 minute warm-up and the 20 minutes kept free)
// and the idle minutes. Locked doubles and Americano as they play today (the style rule at Pay by: odd counts, 6, 12 and 14 play Americano),
// then Pick your partner (shared/partnerSchedule.ts). Changes nothing.
//   npx vite-node scripts/zip115-spare-audit.ts
import { americanoPlan, doublesPlan, planBudget, WARM_UP } from '../shared/tournamentPlan';
import { playsAmericano } from '../shared/tournament';
import { partnerPlan } from '../shared/partnerSchedule';

const rows: string[] = [];
for (const minutes of [120, 150, 180]) {
  for (const courts of [2, 1]) {
    for (const n of [6, 7, 8, 9, 10, 11, 12]) {
      const budget = planBudget(minutes);
      const style = playsAmericano(n) ? 'Americano' : 'Locked doubles';
      const p = style === 'Americano' ? americanoPlan(n, courts, minutes) : doublesPlan(n, courts, minutes);
      const idle = p.fits ? budget - (p.minutesUsed - WARM_UP) : 0;
      const pp = n % 2 === 0 ? partnerPlan(n, courts, minutes) : null;
      const pIdle = pp && pp.fits ? budget - (pp.minutesUsed - WARM_UP) : null;
      rows.push(
        `${minutes / 60} h, ${courts} ${courts === 1 ? 'court ' : 'courts'}, ${String(n).padStart(2)} players: ${style.padEnd(14)} ${p.fits ? `uses ${p.minutesUsed - WARM_UP} of ${budget} min, idle ${idle}` : 'too tight'}` +
          (pp ? ` | Pick your partner: ${pp.fits ? `uses ${pp.minutesUsed - WARM_UP} of ${budget}, idle ${pIdle} (semis ${pp.builtIn.semis ? 'yes' : 'no'}, repeats ${pp.repeats}, best of 3 ${pp.builtIn.bestOf3 ? 'yes' : 'no'})` : 'too tight'}` : ''),
      );
    }
  }
}
console.log(rows.join('\n'));
