// Zip 186 (🎾186.venmo), PREVIEW ONLY: the "186" steps of the Tournament test page (server/tournamentTest.ts calls it; the same preview-only route,
// nothing on live). Zip 133's three games on the fake database, all three ahead, and Venmo payments that came through the real door
// (cronVenmoEmail), so what is marked and what is not is what the site itself decides. No email ever reaches a preview.
//   v1  Parker's $14 marked by itself (green), Vic's $14 with a note nobody can read and two games it fits: Settings, and the card on Home.
//   v2  Rowan's $14 with an unreadable note, and one game it fits: that row opens by itself with Apply.
//   v3  The third payment with pickleball words of somebody who is no player: "Always ignore Dana".
//   v4  Parker's $28 for the only two games owed, in one payment.
//   v5  $14 from somebody for pizza: no card on Home, Ignored in Settings, and it can still be applied.
//   v6  Parker's $28 with an unreadable note, and three $14 games owed: each pair is listed.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { cronVenmoEmail, setVenmoAutoPaidSwitch } from './venmoAutoPaid';
import { ZIP133_IDS, zip133Stage } from './zip133Test';
import { venmoNote } from '../shared/money';

export const ZIP186_STAGES = ['zip186_v1', 'zip186_v2', 'zip186_v3', 'zip186_v4', 'zip186_v5', 'zip186_v6'] as const;
export type Zip186Stage = (typeof ZIP186_STAGES)[number];
export const isZip186Stage = (s: unknown): s is Zip186Stage => typeof s === 'string' && (ZIP186_STAGES as readonly string[]).includes(s);

const HOUR = 3_600_000;

export async function zip186Stage(ctx: Ctx, group: GroupRow, stage: Zip186Stage) {
  await setVenmoAutoPaidSwitch(ctx, { on: true });
  const { skipped } = await zip133Stage(ctx, group, 'zip133_org_guest');
  const games = [ZIP133_IDS.open, ZIP133_IDS.overGuest, ZIP133_IDS.overPlain];
  // All three ahead: tomorrow, and an hour earlier two and four days later (a Sunday game must end by 7 PM).
  const first = Date.parse((await ctx.db.prepare('SELECT starts_at FROM sessions WHERE id = ?').bind(games[0]).first<{ starts_at: string }>())!.starts_at);
  const start = (i: number) => new Date(first + i * 48 * HOUR + (i ? -HOUR : 0)).toISOString();
  await ctx.db.batch([
    ...['venmo_senders', 'venmo_held', 'venmo_seen'].map((t) => ctx.db.prepare(`DELETE FROM ${t} WHERE group_id = ?`).bind(group.id)),
    ...games.slice(1).map((id, i) =>
      ctx.db
        .prepare('UPDATE sessions SET starts_at = ?1, ends_at = ?2, planned_starts_at = ?1, cancellation_deadline_at = ?3 WHERE id = ?4')
        .bind(start(i + 1), new Date(Date.parse(start(i + 1)) + 2 * HOUR).toISOString(), new Date(Date.parse(start(i + 1)) - 12 * HOUR).toISOString(), id),
    ),
  ]);
  const { results: people } = await ctx.db.prepare("SELECT id, display_name FROM players WHERE group_id = ? AND display_name IN ('Vic', 'Parker', 'Rowan')").bind(group.id).all<{ id: string; display_name: string }>();
  const idOf = (n: string) => people.find((p) => p.display_name === n)!.id;
  const admin = await import('./admin');
  const on = (id: string) => ({ ...ctx, params: { id } }) as Ctx;
  const unpaid = (i: number, name: string) => admin.setPayment(on(games[i]), { playerId: idOf(name), paid: false });
  for (const i of [0, 1]) await admin.editRoster(on(games[i]), { playerId: idOf('Vic'), action: 'confirm' });
  for (const i of stage === 'zip186_v4' ? [0, 1] : [0, 1, 2]) await unpaid(i, 'Parker');
  await unpaid(0, 'Rowan');
  // Who is paid was paid three days ago: marked by hand just now, it could be the very money of the payments below, and nothing would be likely.
  const before = new Date(ctx.nowMs - 72 * HOUR).toISOString();
  await ctx.db
    .prepare(`UPDATE session_players SET paid_at = ?1, payment_updated_at = ?1 WHERE payment_status = 'paid' AND session_id IN (${games.map((_, i) => `?${i + 2}`).join(', ')})`)
    .bind(before, ...games)
    .run();

  // The door, as the mail Worker knocks (its secret exists only here, for this one call).
  let n = 0;
  const mail = async (from: string, amountCents: number, note: string | null, hoursAgo: number, says?: 'game') => {
    const secret = crypto.randomUUID();
    const nowMs = ctx.nowMs - hoursAgo * HOUR;
    const at = { ...ctx, nowMs, nowIso: new Date(nowMs).toISOString(), env: { ...ctx.env, VENMO_MAIL_SECRET: secret }, req: new Request(ctx.req.url, { headers: { 'X-Venmo-Secret': secret } }) } as Ctx;
    await cronVenmoEmail(at, { kind: 'payment', txnId: `4186${String(ctx.nowMs).slice(-11)}${String(++n).padStart(4, '0')}`, amountCents, payer: from, note, paidAtMs: nowMs, ...(says ? { says } : {}) });
  };
  const ignoreAll = () =>
    ctx.db.batch([ctx.db.prepare("UPDATE venmo_seen SET reason = 'ignored:not_player' WHERE group_id = ? AND payer = 'Dana Fake'").bind(group.id), ctx.db.prepare("DELETE FROM venmo_held WHERE group_id = ? AND payer = 'Dana Fake'").bind(group.id)]);
  const noteOf = (name: string, ...i: number[]) => venmoNote(i.map(start), group.timezone, name);
  if (stage === 'zip186_v3') {
    await mail('Dana Fake', 2000, null, 90, 'game');
    await mail('Dana Fake', 2000, null, 60, 'game');
    await ignoreAll();
  }
  await mail('Vic Fake', 1400, null, 26);
  if (stage === 'zip186_v4') await mail('Parker Fake', 2800, noteOf('Parker', 0, 1), 0);
  else if (stage === 'zip186_v6') await mail('Parker Fake', 2800, null, 0);
  else await mail('Parker Fake', 1400, noteOf('Parker', 0), stage === 'zip186_v1' ? 0 : 1);
  if (stage === 'zip186_v2') await mail('Rowan Fake', 1400, null, 0);
  if (stage === 'zip186_v3') await mail('Dana Fake', 2000, null, 0, 'game');
  if (stage === 'zip186_v5') await mail('Dana Fake', 1400, null, 0);
  return { ok: true, stage, ids: ZIP133_IDS, skipped };
}
