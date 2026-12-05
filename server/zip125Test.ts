// Zip 125 (🎾125.tourney drilldown), PREVIEW ONLY: the "125" stage of the Tournament test page (server/tournamentTest.ts calls it; the same
// preview-only route, nothing on live). History > Tournaments with one finished tournament of each kind the detail page must read, newest first:
//   The Cold Open    Locked doubles, ended tonight by the real End (Net Ninjas, Vic + Wren, $14 credit each; Zip 58's night)
//   Winter Classic   Pick your partner, 8 days ago (4 approved pairs, round robin, the repeat rounds, semifinals, Final; ended by the real End)
//   Harvest Cup      Americano, 2 weeks ago (10 players, every round in; ended by the real End: 1st $14, 2nd $7)
//   Turkey Trot      Americano, 3 weeks ago, prizes $0: medals only, NO prize money recorded (the real End writes no credit)
//   Summer Slam      OLD Locked doubles from before scores were kept (Zip 72): teams and who won each game, no score, no credit
//   Spring Fling     OLD Americano from before the games were kept: the saved results only (no games, no credit)
//   Leaf Bash        ended, then HIDDEN (Zip 59's hide): never in the list, and its detail answers Not found
// Every night is made by the stage code other zips use, ended by the real End code, then moved back in time by its date only (the date, when it
// ended, the ticker's end), so no ticker, card or level check of an older one shows on Home. The old ones are written as older code left them.
import type { Ctx } from './context';
import type { GroupRow } from './repo';
import { organizerIdOf } from './repo';
import { HttpError } from './http';
import { newId } from './crypto';
import { hiddenTask, ROW_WITH_SWITCHES_SQL, todayKey } from './tournament';
import { type EndRow, endPlan, readNight, writeEnd } from './tournamentEnd';
import { dayPlus } from '../shared/results';
import { STORED_PLAN } from '../shared/tournament';
import { withPrizes } from '../shared/tournamentPrizes';

export const ZIP125_STAGES = ['zip125_history'] as const;
export type Zip125Stage = (typeof ZIP125_STAGES)[number];
export const isZip125Stage = (s: unknown): s is Zip125Stage => typeof s === 'string' && (ZIP125_STAGES as readonly string[]).includes(s);

export interface Zip125Helpers {
  /** Zip 58's night, ended by the real End: The Cold Open, Locked doubles, tonight, $14 each to Net Ninjas. */
  ldEnded: () => Promise<{ id?: string }>;
  /** Zip 61's Americano night with every round in (not ended). */
  amDone: () => Promise<{ id?: string }>;
  /** Zip 115's Pick your partner night with every game in (not ended). */
  partnerDone: () => Promise<{ id?: string }>;
}

const need = (id: string | undefined): string => {
  if (!id) throw new HttpError(500, 'stage_failed', 'A night was not made.');
  return id;
};

/** End by the real code (the card as the organizer would confirm it). `boxes`: the prize boxes saved first (as Prizes' Save writes them). */
async function endNow(ctx: Ctx, group: GroupRow, id: string, format: 'doubles' | 'americano', boxes?: { doubles: { first: number; second: number }; americano: { first: number; second: number } }) {
  if (boxes) {
    const row = (await ctx.db.prepare('SELECT award_pick FROM tournaments WHERE id = ?').bind(id).first<{ award_pick: string | null }>())!;
    const box = boxes[format];
    await ctx.db.prepare('UPDATE tournaments SET award_pick = ?, champion_credit_cents = ?, second_credit_cents = ? WHERE id = ?').bind(withPrizes(row.award_pick, boxes), box.first, box.second, id).run();
  }
  const t = (await ctx.db.prepare(ROW_WITH_SWITCHES_SQL).bind(id).first<EndRow>())!;
  const night = await readNight(ctx, t);
  const plan = endPlan(t, format, night.signups, night.tickets, night.day, group.timezone, ctx.nowMs, await organizerIdOf(ctx.db, group));
  if (!plan) throw new HttpError(500, 'stage_failed', 'The night is not over.');
  await writeEnd(ctx, group, t, night, plan);
}

/** Moved back `days` by its dates only, and renamed: it ended at 10 PM Eastern that night; the ticker's week is long over. */
function moveBack(ctx: Ctx, group: GroupRow, id: string, name: string, days: number) {
  const date = dayPlus(todayKey(ctx.nowMs, group.timezone), -days);
  const ended = `${dayPlus(date, 1)}T03:00:00.000Z`;
  return ctx.db
    .prepare('UPDATE tournaments SET name = ?, final_date = ?, offered_dates = ?, ended_at = ?, banner_until = ? WHERE id = ?')
    .bind(name, date, JSON.stringify([date]), ended, new Date(Date.parse(ended) + 7 * 86_400_000).toISOString(), id);
}

export async function zip125Stage(ctx: Ctx, group: GroupRow, stage: Zip125Stage, h: Zip125Helpers) {
  const none = { doubles: { first: 0, second: 0 }, americano: { first: 0, second: 0 } };
  const full = { doubles: { first: 1400, second: 0 }, americano: { first: 1400, second: 700 } };
  // Oldest real night first; each is renamed and moved back before the next one is made (they all start as "The Cold Open").
  const trot = need((await h.amDone()).id);
  await endNow(ctx, group, trot, 'americano', none);
  await moveBack(ctx, group, trot, 'Turkey Trot', 22).run();
  const harvest = need((await h.amDone()).id);
  await endNow(ctx, group, harvest, 'americano', full);
  await moveBack(ctx, group, harvest, 'Harvest Cup', 14).run();
  const winter = need((await h.partnerDone()).id);
  await endNow(ctx, group, winter, 'doubles', full);
  await moveBack(ctx, group, winter, 'Winter Classic', 8).run();
  const cold = need((await h.ldEnded()).id);

  // The old ones, as older code left them.
  const { results: players } = await ctx.db.prepare('SELECT id, display_name FROM players WHERE group_id = ? AND is_active = 1').bind(group.id).all<{ id: string; display_name: string }>();
  const idOf = new Map(players.map((p) => [p.display_name, p.id]));
  const pid = (n: string) => idOf.get(n) ?? null;
  const today = todayKey(ctx.nowMs, group.timezone);
  const statements = [];
  const tour = (id: string, name: string, days: number, format: 'doubles' | 'americano', teamsAt: boolean) => {
    const date = dayPlus(today, -days);
    const at = `${dayPlus(date, 1)}T03:00:00.000Z`;
    return ctx.db
      .prepare(
        `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, final_date, status,
           visibility, created_at, updated_at, format, second_credit_cents, ended_at, end_key, banner_until, teams_at, court_numbers)
         VALUES (?, ?, ?, ${STORED_PLAN.size}, 2, 150, 1170, 1600, 1400, ?, ?, 'ended', 'all', ?, ?, ?, 0, ?, ?, ?, ?, NULL)`,
      )
      .bind(id, group.id, name, JSON.stringify([date]), date, at, at, format, at, newId(), at, teamsAt ? at : null);
  };
  const result = (tid: string, name: string, o: { finish: number; wins: number; losses: number; points?: number; team?: string; partner?: string; champ?: boolean; second?: boolean }, at: string) =>
    ctx.db
      .prepare(
        `INSERT INTO tournament_results (id, tournament_id, player_id, finish, wins, losses, points, team_name, partner_id, picked_level, approved_level, medal, award, credit_cents, seen_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 300, NULL, ?, ?, 0, ?, ?)`,
      )
      .bind(newId(), tid, pid(name), o.finish, o.wins, o.losses, o.points ?? null, o.team ?? null, o.partner ? pid(o.partner) : null, o.champ ? 1 : 0, o.champ ? 'champion' : o.second ? 'second' : null, at, at);

  // Summer Slam: Locked doubles before Zip 72 (no scores) and before Zip 87 (no prize boxes); the credit of a night long gone is not made up.
  const slam = newId();
  const slamAt = `${dayPlus(dayPlus(today, -129), 1)}T03:00:00.000Z`;
  statements.push(tour(slam, 'Summer Slam', 129, 'doubles', true));
  const teams = [
    { name: 'Kitchen Crew', a: 'Rowan', b: 'Zoe' },
    { name: 'Net Ninjas', a: 'Vic', b: 'Wren' },
    { name: 'Third Shot Gang', a: 'Parker', b: 'Quinn' },
    { name: 'Dink Dynasty', a: 'Reese', b: 'Alex' },
  ];
  teams.forEach((x, i) =>
    statements.push(
      ctx.db
        .prepare('INSERT INTO tournament_teams (id, tournament_id, seat, name, player_a, player_b, pool, out_at, changed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)')
        .bind(newId(), slam, i + 1, x.name, pid(x.a), pid(x.b), slamAt, slamAt),
    ),
  );
  // The round robin (the better seat wins), then the Final (1st v 2nd) and 3rd place (3rd v 4th): who won, no score, as before Zip 72.
  const games: [number, number, string, string, string][] = [
    [1, 1, 'pool', 'T1', 'T2'],
    [1, 2, 'pool', 'T3', 'T4'],
    [2, 1, 'pool', 'T1', 'T3'],
    [2, 2, 'pool', 'T2', 'T4'],
    [3, 1, 'pool', 'T1', 'T4'],
    [3, 2, 'pool', 'T2', 'T3'],
    [4, 1, 'final', 'P1', 'P2'],
    [4, 2, 'third', 'P3', 'P4'],
  ];
  games.forEach(([round, court, stage_, a, b], i) =>
    statements.push(
      ctx.db
        .prepare(
          `INSERT INTO tournament_games (id, tournament_id, num, round, court, stage, pool, slot_a, slot_b, play_to, winner, result_at, result_by, skipped, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, 11, 'a', ?, 'players', 0, ?, ?)`,
        )
        .bind(newId(), slam, i + 1, round, court, stage_, a, b, slamAt, slamAt, slamAt),
    ),
  );
  const rec = [
    { wins: 4, losses: 0 },
    { wins: 2, losses: 2 },
    { wins: 2, losses: 2 },
    { wins: 0, losses: 4 },
  ];
  teams.forEach((x, i) => {
    for (const [me, other] of [
      [x.a, x.b],
      [x.b, x.a],
    ])
      statements.push(result(slam, me, { finish: i + 1, ...rec[i], team: x.name, partner: other, champ: i === 0 }, slamAt));
  });

  // Spring Fling: Americano from before the games were kept (Zip 61): the saved results only.
  const fling = newId();
  const flingAt = `${dayPlus(dayPlus(today, -227), 1)}T03:00:00.000Z`;
  statements.push(tour(fling, 'Spring Fling', 227, 'americano', false));
  ['Parker', 'Vic', 'Rowan', 'Sage', 'Wren', 'Quinn', 'Zoe', 'Reese'].forEach((name, i) =>
    statements.push(result(fling, name, { finish: i + 1, wins: Math.max(0, 5 - i), losses: Math.min(5, i), points: 60 - i * 4, champ: i === 0, second: i === 1 }, flingAt)),
  );

  // Leaf Bash: ended, then hidden (Zip 59's mark): in no list, and its detail is Not found.
  const leaf = newId();
  const leafAt = `${dayPlus(dayPlus(today, -40), 1)}T03:00:00.000Z`;
  statements.push(tour(leaf, 'Leaf Bash', 40, 'americano', false));
  ['Sage', 'Christopher Vanderberg', 'Wren', 'Vic'].forEach((name, i) => statements.push(result(leaf, name, { finish: i + 1, wins: 3 - i, losses: i, points: 40 - i * 5, champ: i === 0, second: i === 1 }, leafAt)));
  statements.push(ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, hiddenTask(leaf), leafAt));
  await ctx.db.batch(statements);
  return { ok: true, id: cold, stage, ids: { cold, winter, harvest, trot, slam, fling, leaf } };
}
