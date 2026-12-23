// Zip 182 (🎾182.followups), PREVIEW ONLY: the "182" stage of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only
// route, nothing on live). Zip 133's three games on the fake database, and on top of them:
//   admin Home  Parker's spot tomorrow is paid and one more $14.00 came: "$14.00 from Parker Fake" / "Already paid · ...", only an X. Next to it the
//               usual cards with an X, and every X open again (close one here, look on another phone).
//   Parker      today's game was finalized with his guest Cam: "$12 back to your credit" / "...: $6 for you, $6 for Cam (final price $8, 7 played)".
//   Rowan       two guests, Lee did not play: "$6 for you, $6 for Kit, $14 for Lee".
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { ORGANIZER } from './dismissals';
import { setVenmoAutoPaidSwitch } from './venmoAutoPaid';
import { ZIP133_IDS, zip133Stage } from './zip133Test';

export const ZIP182_STAGES = ['zip182_start'] as const;
export type Zip182Stage = (typeof ZIP182_STAGES)[number];
export const isZip182Stage = (s: unknown): s is Zip182Stage => typeof s === 'string' && (ZIP182_STAGES as readonly string[]).includes(s);
export const ZIP182_PAYMENT = '00000182-0000-4000-8000-000000000001';

export async function zip182Stage(ctx: Ctx, group: GroupRow, stage: Zip182Stage) {
  // Venmo cards show only with this switch on (no email ever reaches a preview).
  await setVenmoAutoPaidSwitch(ctx, { on: true });
  const { skipped } = await zip133Stage(ctx, group, 'zip133_org_guest');
  const { results } = await ctx.db.prepare("SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN ('Parker', 'Rowan')").bind(group.id).all<{ id: string; display_name: string }>();
  const idOf = (n: string) => results.find((p) => p.display_name === n)!.id;
  const seat = (name: string, guests: string[]) =>
    ctx.db
      .prepare("UPDATE session_players SET guest_name = ?, guest_status = 'confirmed', guest_seq = 1, guest_at = ?, payment_amount_cents = ? WHERE session_id = ? AND player_id = ?")
      .bind(guests.join('\n'), ctx.nowIso, 1400 * (1 + guests.length), ZIP133_IDS.overPlain, idOf(name));
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM venmo_held WHERE id = ?').bind(ZIP182_PAYMENT),
    ctx.db.prepare('DELETE FROM venmo_seen WHERE id = ?').bind(ZIP182_PAYMENT),
    ctx.db.prepare('DELETE FROM alert_dismissals WHERE group_id = ? AND player_id = ?').bind(group.id, ORGANIZER),
    seat('Parker', ['Cam']),
    seat('Rowan', ['Kit', 'Lee']),
    ctx.db
      .prepare("INSERT INTO venmo_seen (id, group_id, txn_id, amount_cents, received_at, result, reason, player_id, session_id) VALUES (?, ?, NULL, 1400, ?, 'no_match', 'already_paid', ?, ?)")
      .bind(ZIP182_PAYMENT, group.id, ctx.nowIso, idOf('Parker'), ZIP133_IDS.open),
    ctx.db
      .prepare('INSERT INTO venmo_held (id, group_id, amount_cents, payer, received_at, player_id, session_id) VALUES (?, ?, 1400, ?, ?, ?, ?)')
      .bind(ZIP182_PAYMENT, group.id, 'Parker Fake', ctx.nowIso, idOf('Parker'), ZIP133_IDS.open),
  ]);
  const { finalizeSession } = await import('./finalize');
  await finalizeSession({ ...ctx, params: { id: ZIP133_IDS.overPlain } } as Ctx, { everyone: true, guestsOut: [`${idOf('Rowan')}:Lee`] });
  return { ok: true, stage, ids: ZIP133_IDS, skipped };
}
