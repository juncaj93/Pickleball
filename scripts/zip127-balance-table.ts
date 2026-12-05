// Zip 127 (🎾127.five levels): does balancing on five levels make worse games than on seven? Each field is played two ways:
//   OLD: seats (Americano) or teams (Locked doubles) worked out from the seven-level numbers;
//   NEW: worked out from the same players snapped to five levels (the December field: Alex's list).
// Both are then JUDGED on the seven-level numbers (the finer ratings), so "new" only loses if the coarser levels hide a real difference.
// Run: npx vite-node scripts/zip127-balance-table.ts
import { americanoNight, teamGaps } from '../shared/americanoSchedule';
import { draftTeams, type DraftPlayer } from '../shared/tournamentSchedule';
import { snapLevel } from '../shared/tournament';

const DEC_OLD = [350, 350, 300, 340, 275, 320, 350, 320, 350, 350];
const DEC_NEW = [350, 350, 300, 300, 250, 350, 350, 300, 350, 350];
const FIELDS: [string, number[], number[]][] = [
  ['December field 10 (Alex list)', DEC_OLD, DEC_NEW],
  ['December field 8 (first 8)', DEC_OLD.slice(0, 8), DEC_NEW.slice(0, 8)],
  ...(
    [
      ['mixed 10', [360, 350, 350, 340, 320, 320, 300, 300, 275, 250]],
      ['mixed 12', [360, 360, 350, 350, 340, 320, 320, 300, 300, 275, 275, 250]],
      ['mixed 6', [360, 340, 320, 300, 275, 250]],
    ] as [string, number[]][]
  ).map(([n, lv]) => [`${n} (nearest)`, lv, lv.map(snapLevel)] as [string, number[], number[]]),
];
const fmt = (x: number) => (x / 100).toFixed(2);
const seeded = (s: number) => () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const KEYS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];

for (const [name, oldLv, newLv] of FIELDS) {
  const ids = oldLv.map((_, i) => `p${String(i).padStart(2, '0')}`);
  const judge = new Map(ids.map((id, i) => [id, oldLv[i]]));
  const asNew = new Map(ids.map((id, i) => [id, newLv[i]]));
  for (const courts of [2, 1]) {
    if (ids.length < 8 && courts === 2) continue;
    let oMax = 0, oTot = 0, nMax = 0, nTot = 0;
    for (const key of KEYS) {
      const o = teamGaps(americanoNight(ids, courts, 150, key, judge).games, judge);
      const n = teamGaps(americanoNight(ids, courts, 150, key, asNew).games, judge);
      oMax += o.max; oTot += o.total; nMax += n.max; nTot += n.total;
    }
    const k = KEYS.length;
    console.log(`Americano ${name.padEnd(32)} ${courts}c  biggest gap old ${fmt(oMax / k)} new ${fmt(nMax / k)}   all games old ${fmt(oTot / k)} new ${fmt(nTot / k)}`);
  }
  if (ids.length % 2 === 0) {
    let oS = 0, nS = 0;
    for (let s = 1; s <= 40; s++) {
      const spread = (lvOf: Map<string, number>) => {
        const players: DraftPlayer[] = ids.map((id) => ({ id, name: id, level: lvOf.get(id)! }));
        const totals = draftTeams(players, seeded(s)).map((p) => judge.get(p[0].id)! + judge.get(p[1].id)!);
        return Math.max(...totals) - Math.min(...totals);
      };
      oS += spread(judge);
      nS += spread(asNew);
    }
    console.log(`Locked doubles ${name.padEnd(27)}     team totals, strongest minus weakest: old ${fmt(oS / 40)} new ${fmt(nS / 40)}`);
  }
}
