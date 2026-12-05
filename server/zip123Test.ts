// Zip 123 (🎾123.alerts cleanup), PREVIEW ONLY: the "123" stages of the Tournament test page (server/tournamentTest.ts calls these; the same
// preview-only route, nothing on live). Each turns the Alerts cleanup row on (the PREVIEW SWITCHES RULE: this zip's switch on in its preview)
// and opens admin Home on one of the two new cards:
//   zip123_done    the Final and 3rd place are in (the older final_done stage): "The Cold Open: every score is in" at the very top; Finish it
//                  scrolls to End tournament. Confirm winners and end there and the card is gone.
//   zip123_prizes  tickets open, everyone paid (the older pay_2d stage); the prizes set to just under the ticket money; then Parker is taken off
//                  the list with the real Take off (his $16 back as credit): "Prizes are more than the ticket money" at the very top; Change
//                  prizes opens the Prizes sheet. Nothing else moves.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { setAlertsCleanupForAll } from './alertsCleanup';
import { adminTicket } from './tournamentTickets';
import { withPrizes } from '../shared/tournamentPrizes';

export const ZIP123_STAGES = ['zip123_done', 'zip123_prizes'] as const;
export type Zip123Stage = (typeof ZIP123_STAGES)[number];
export const isZip123Stage = (s: unknown): s is Zip123Stage => typeof s === 'string' && (ZIP123_STAGES as readonly string[]).includes(s);

export async function zip123Stage(ctx: Ctx, group: GroupRow, stage: Zip123Stage, run: (stage: string) => Promise<unknown>) {
  const made = (await run(stage === 'zip123_done' ? 'final_done' : 'pay_2d')) as { id?: string };
  await setAlertsCleanupForAll(ctx.db, group.id, true, ctx.nowIso);
  if (stage === 'zip123_done' || !made.id) return { ...made, ok: true, stage };
  const id = made.id;
  // Who is taken off: Parker (paid in cash on this stage), else the first other paid player who is not the organizer.
  const { results } = await ctx.db
    .prepare(
      `SELECT k.player_id, p.display_name, k.credit_cents + k.paid_cents AS paid
         FROM tournament_tickets k JOIN players p ON p.id = k.player_id
         JOIN tournament_signups s ON s.tournament_id = k.tournament_id AND s.player_id = k.player_id AND s.status = 'in'
        WHERE k.tournament_id = ? AND k.place = 'spot' AND k.price_cents > 0 AND k.credit_cents + k.paid_cents > 0
        ORDER BY p.display_name = 'Parker' DESC, p.display_name`,
    )
    .bind(id)
    .all<{ player_id: string; display_name: string; paid: number }>();
  const off = results[0];
  if (!off) return { ...made, ok: true, stage };
  const collected = results.reduce((n, r) => n + Number(r.paid), 0);
  // Locked doubles prizes are paid to both players of a team: 2 x (1st + 2nd). Set 1st so the prizes cost $4 less than the money now, then
  // the refund takes the ticket money under it (whole dollars, 2nd place none).
  const first = Math.max(100, Math.floor((collected - 400) / 2 / 100) * 100);
  const row = await ctx.db.prepare('SELECT award_pick FROM tournaments WHERE id = ?').bind(id).first<{ award_pick: string | null }>();
  await ctx.db
    .prepare('UPDATE tournaments SET champion_credit_cents = ?, second_credit_cents = 0, award_pick = ? WHERE id = ?')
    .bind(first, withPrizes(row?.award_pick, { doubles: { first, second: 0 }, americano: { first, second: 0 } }), id)
    .run();
  // The real Take off: the money back as credit, exactly as the organizer's own tap does it.
  await adminTicket({ ...ctx, params: { ...ctx.params, id } } as Ctx, { playerId: off.player_id, action: 'take_off' });
  return { ...made, ok: true, stage };
}
