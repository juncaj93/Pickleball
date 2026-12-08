// Zip 139 (🎾139.ppg): the 8, 10 and 12 player dry runs on the real server code. A whole Americano night on the plan's own rounds (2 courts,
// 7:30 to 10 PM), then Finalize (End): the organizer's Standings sheet, the End card, the saved finish, the prizes, the reveal board every
// player gets and History must show the same order, the same points per game and the same tie lines.
import { describe, expect, it } from 'vitest';
import { REVEAL_HOLD_MS } from '../shared/reveal';
import { americanoPlan } from '../shared/tournamentPlan';
import { adminTour, awards, card, world } from './zip58-world';
import { playPaced } from './zip89-world';

type Row = { name: string; ppg?: string; tie?: string };
const view = (rows: Row[]) => rows.map((r) => `${r.name} ${r.ppg ?? '-'}${r.tie ? ` (${r.tie})` : ''}`);

for (const n of [8, 10, 12]) {
  describe(`zip 139 dry run: ${n} players, 2 courts, 2.5 hours`, () => {
    it('board, End card, finish, prizes, reveal and History agree on PPG, order and tie lines; everyone plays the same number of games', async () => {
      const ctx = await world(n, { format: 'americano' });
      const plan = americanoPlan(n, 2, 150);
      expect(plan.even).toBe(true);
      const run = await playPaced(ctx, 13, false);
      const counts = new Set(run.games.values());
      // Even games: every player the same count (8: 6 rounds, nobody sits; 10: 5 rounds; 12: 6 rounds).
      expect(counts.size, `games each ${[...counts]}`).toBe(1);
      expect([...counts][0]).toBe((plan.rounds * plan.onCourt!) / n);
      const t = await adminTour(ctx);
      const board = view(t.rounds.standings);
      expect(t.rounds.standings.every((r: Row) => /^\d+\.\d{1,3}$/.test(r.ppg ?? ''))).toBe(true);
      // The End card (Finalize) shows the same rows.
      expect(view(t.end.standings)).toEqual(board);
      const raw = ctx.app.db.raw;
      const nameOf = new Map(Object.entries(ctx.byName).map(([name, id]) => [id, name]));
      expect((await awards(ctx, { action: 'end', seen: t.end.seen })).status).toBe(200);
      // The saved finish.
      const finish = raw.prepare('SELECT player_id FROM tournament_results WHERE tournament_id = ? AND finish IS NOT NULL ORDER BY finish').all(ctx.tid) as { player_id: string }[];
      const names = t.rounds.standings.map((r: Row) => r.name);
      expect(finish.map((f) => nameOf.get(f.player_id))).toEqual(names);
      // The prizes: 1st $14, 2nd $7 (Alex, the organizer, is not in these worlds).
      const prizes = raw.prepare('SELECT player_id, amount_cents, reason FROM credit_ledger WHERE reason LIKE ?').all(`tour:${ctx.tid}:%`) as { player_id: string; amount_cents: number; reason: string }[];
      const got = (place: string) => prizes.filter((p) => p.reason === `tour:${ctx.tid}:${place}`).map((p) => [nameOf.get(p.player_id), p.amount_cents]);
      expect(got('champion')).toEqual([[names[0], 1400]]);
      expect(got('second')).toEqual([[names[1], 700]]);
      // The reveal board every player gets once the hold is over.
      ctx.app.now += REVEAL_HOLD_MS + 10_000;
      const reveal = (await card(ctx, names[n - 1])).results.rows as Row[];
      expect(view(reveal)).toEqual(board);
      // History. These worlds play Thu Nov 12; History keeps nights before Dec 6 in their old words and rows (ranked by wins), so the night is
      // dated after the change for this read, as a real night under the new rule is.
      raw.prepare("UPDATE tournaments SET final_date = '2026-12-10' WHERE id = ?").run(ctx.tid);
      const d = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${ctx.tid}`)).data;
      expect(view(d.standings)).toEqual(board);
      expect(d.standingsNote).toBe('Ranked by points per game. Tiebreakers: point differential, then win percentage.');
      // The board as it reads (kept in the run log for the report).
      console.log(`DRYRUN ${n}: ${board.join(' | ')}`);
    }, 120_000);
  });
}
