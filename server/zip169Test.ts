// Zip 169 (🎾169.signup-verify), PREVIEW ONLY: the "169" stages of the Tournament test page (server/tournamentTest.ts calls these; the same
// preview-only route, nothing on live). The fake database only, the same small set of fake names.
//   zip169_start  "The Cold Open", $18, in 2 weeks (slim row + list row). Who to View as:
//                 Quinn   Peter's case: picked a level before, level kept, date set, not on the list: Sign up adds him unpaid and opens Pay Entry.
//                 Wren    a new player: Sign up, step 1 of 2 (level), Next, step 2 of 2 (pay), Pay later.
//                 Vic     on the list, not paid: the lime Lock in.
//                 Zoe     tapped Open Venmo a minute ago: "Verifying payment" with Didn't pay? (5 minutes).
//                 Reese   tapped Open Venmo 10 minutes ago: "Verifying payment", no link until Alex marks Paid / Not paid.
//                 Parker  locked in and paid.
//                 And two games (next Tue and Thu): Parker verifying with the link, Sage verifying without it, Rowan unpaid (blue Pay).
//   zip169_big    the same, the night 3 days away: the big card (Verifying hides Who's in and Drop out; "Locked in" outline button).
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { newId } from './crypto';
import { dayKey, dayParts } from '../shared/tournament';
import { defaultPayBy } from '../shared/tournamentTickets';
import { todayKey } from './tournament';

export const ZIP169_STAGES = ['zip169_start', 'zip169_big'] as const;
export type Zip169Stage = (typeof ZIP169_STAGES)[number];
export const isZip169Stage = (s: unknown): s is Zip169Stage => typeof s === 'string' && (ZIP169_STAGES as readonly string[]).includes(s);

export interface Zip169Helpers {
  /** Zip 86's "Tournament in 2 weeks" stage (The Cold Open, tickets open); returns its id. */
  base: () => Promise<{ id: string }>;
  /** Zip 116's two upcoming booked games with Parker, Rowan, Sage and Quinn in. */
  games: () => Promise<void>;
}

export async function zip169Stage(ctx: Ctx, group: GroupRow, stage: Zip169Stage, h: Zip169Helpers) {
  const tz = group.timezone;
  const { id } = await h.base();
  const { results: players } = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ?').bind(group.id).all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const pid = (n: string) => idOf.get(n) as string;
  const ago = (min: number) => new Date(ctx.nowMs - min * 60_000).toISOString();
  const statements: ReturnType<Ctx['db']['prepare']>[] = [];

  if (stage === 'zip169_big') {
    const t = dayParts(todayKey(ctx.nowMs, tz));
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day + 3));
    const day = dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    statements.push(
      ctx.db.prepare('UPDATE tournaments SET final_date = ?, offered_dates = ?, pay_by = ? WHERE id = ?').bind(day, JSON.stringify([day]), defaultPayBy(day, 19 * 60 + 30, tz, ctx.nowMs), id),
      ctx.db.prepare('UPDATE tournament_signups SET dates = ? WHERE tournament_id = ?').bind(JSON.stringify([day]), id),
    );
  }
  const finalDay = (await ctx.db.prepare('SELECT final_date AS d FROM tournaments WHERE id = ?').bind(id).first<{ d: string }>())!.d;
  const dates = JSON.stringify([finalDay]);

  // Wren (a new player) and Quinn (Peter) start off the list; Quinn keeps the level he picked earlier (an 'out' row).
  for (const n of ['Wren', 'Quinn']) {
    statements.push(
      ctx.db.prepare('DELETE FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').bind(id, pid(n)),
      ctx.db.prepare('DELETE FROM tournament_signups WHERE tournament_id = ? AND player_id = ?').bind(id, pid(n)),
    );
  }
  statements.push(
    ctx.db
      .prepare("INSERT INTO tournament_signups (id, tournament_id, player_id, status, picked_level, approved_level, dates, joined_at, created_at, updated_at) VALUES (?, ?, ?, 'out', 330, NULL, ?, ?, ?, ?)")
      .bind(newId(), id, pid('Quinn'), dates, ago(60 * 24), ago(60 * 24), ago(60 * 24)),
  );
  // Vic: on the list, not paid (no ticket row). Zoe and Reese: on the list with an I paid waiting (the claim), Zoe's a minute old, Reese's 10.
  for (const [n, min] of [['Zoe', 1], ['Reese', 10]] as const) {
    statements.push(
      ctx.db.prepare('DELETE FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').bind(id, pid(n)),
      ctx.db.prepare("UPDATE tournament_signups SET status = 'in', dates = ? WHERE tournament_id = ? AND player_id = ?").bind(dates, id, pid(n)),
      ctx.db
        .prepare("INSERT INTO tournament_tickets (id, tournament_id, player_id, place, place_at, price_cents, credit_cents, paid_cents, claim_cents, claim_at, created_at, updated_at) VALUES (?, ?, ?, 'none', NULL, 1800, 0, 0, 1800, ?, ?, ?)")
        .bind(newId(), id, pid(n), ago(min), ago(min), ago(min)),
    );
  }
  statements.push(ctx.db.prepare('DELETE FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').bind(id, pid('Vic')));
  await ctx.db.batch(statements);

  // The games: Parker's I paid a minute old (the link), Sage's 10 minutes old (no link), Rowan unpaid.
  await h.games();
  const { results: seats } = await ctx.db
    .prepare(
      `SELECT sp.session_id AS sid, sp.player_id AS pid FROM session_players sp JOIN sessions s ON s.id = sp.session_id
       WHERE s.group_id = ? AND s.starts_at > ? AND sp.status = 'confirmed' AND sp.player_id IN (?, ?, ?) ORDER BY s.starts_at`,
    )
    .bind(group.id, ctx.nowIso, pid('Parker'), pid('Sage'), pid('Rowan'))
    .all<{ sid: string; pid: string }>();
  const first = seats.length ? seats[0].sid : null;
  const mark = (sid: string, who: string, min: number, self: boolean) =>
    ctx.db
      .prepare(
        "UPDATE session_players SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = 1400, self_paid_at = ?2, payment_updated_at = ?1, updated_at = ?1 WHERE session_id = ?3 AND player_id = ?4 AND payment_status = 'unpaid'",
      )
      .bind(ago(min), self ? ago(min) : null, sid, pid(who));
  if (first) {
    await ctx.db.batch([mark(first, 'Parker', 1, true), mark(first, 'Sage', 10, true)]);
    const second = seats.find((s) => s.sid !== first && s.pid === pid('Parker'));
    if (second) await ctx.db.batch([mark(second.sid, 'Parker', 60, false)]);
  }
  return { ok: true, stage, id };
}
