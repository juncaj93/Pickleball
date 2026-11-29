// Zip 106 (🎾106.fair-pairs): old vs new team gaps on example fields (levels in hundredths), and how long a seating takes to work out.
// Run: npx vite-node scripts/zip106-fair-table.ts
import { americanoNight, teamGaps } from '../shared/americanoSchedule';

const FIELDS: Record<string, number[]> = {
  'mixed 10 (2.5 to 3.6)': [360, 350, 350, 340, 320, 320, 300, 300, 275, 250],
  'two groups 8 (3.6 x4, 2.5 x4)': [360, 360, 360, 360, 250, 250, 250, 250],
  'mixed 9': [360, 350, 340, 320, 320, 300, 300, 275, 250],
  'mixed 12': [360, 360, 350, 350, 340, 320, 320, 300, 300, 275, 275, 250],
  'mixed 14': [360, 360, 350, 350, 340, 340, 320, 320, 300, 300, 275, 275, 250, 250],
  'one strong 7': [360, 300, 300, 300, 300, 300, 300],
  'mixed 16': [360, 360, 360, 350, 350, 340, 340, 320, 320, 300, 300, 300, 275, 275, 250, 250],
  'mixed 6': [360, 340, 320, 300, 275, 250],
};
const fmt = (x: number) => (x / 100).toFixed(2);
for (const [name, lv] of Object.entries(FIELDS)) {
  for (const courts of [2, 1]) {
    const ids = lv.map((_, i) => `p${String(i).padStart(2, '0')}`);
    const levels = new Map(ids.map((id, i) => [id, lv[i]]));
    let oldMax = 0, oldTot = 0, newMax = 0, newTot = 0, ms = 0;
    const KEYS = ['t1', 't2', 't3', 't4', 't5'];
    for (const key of KEYS) {
      const o = teamGaps(americanoNight(ids, courts, 150, key).games, levels);
      const t0 = performance.now();
      const nn = americanoNight(ids, courts, 150, key, levels);
      ms = Math.max(ms, performance.now() - t0);
      const g = teamGaps(nn.games, levels);
      oldMax += o.max; oldTot += o.total; newMax += g.max; newTot += g.total;
    }
    const k = KEYS.length;
    console.log(`${name.padEnd(30)} ${courts}c  biggest gap old ${fmt(oldMax / k)} new ${fmt(newMax / k)}  total old ${fmt(oldTot / k)} new ${fmt(newTot / k)}  worst ${ms.toFixed(1)} ms`);
  }
}
