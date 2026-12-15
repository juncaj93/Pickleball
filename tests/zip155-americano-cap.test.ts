import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';

// Zip 71 (🎾71.teams), part 1, NO CONFIRMING (Alex, Nov 20): the FIRST answer from ANY of the 4 players in a game is the result, at once
// (Locked doubles: who won; Americano: the score). Nobody confirms. A second answer from anyone is refused by the server with who answered; the
// same player sending the same answer again is fine. The 5 second Undo is on the answering phone (nothing is sent until it runs out). The
// organizer can still Fix or clear any result. Same world as tests/zip57-day.test.ts and tests/zip61-day.test.ts (Thu Nov 12, 7:30 PM).

const DATE = '2026-11-12';
const DATES = ['2026-11-05', DATE, '2026-11-19'];
const MORE = ['Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Kai', 'Lee', 'Lane', 'Morgan', 'Jordan', 'Avery', 'Rory', 'Shay'];
const ALL = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...MORE];
const PAY_BY_MS = Date.parse('2026-11-12T00:00:00.000Z');
const START_MS = Date.parse('2026-11-13T00:30:00.000Z');
const LEVELS = [360, 350, 340, 320, 320, 300, 275, 250];

type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(n: number, format: 'doubles' | 'americano'): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  for (const [i, name] of MORE.entries()) expect((await base.organizer.call('POST', '/api/admin/players', { name, phone: `(313) 555-03${String(i).padStart(2, '0')}` })).status).toBe(200);
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  expect((await base.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', { name: 'The Cold Open', dates: DATES, ticketCents: 1600, creditCents: 1400, visibility: 'all', format });
  expect(created.status, created.text).toBe(200);
  const ctx: Ctx = { ...base, byName, tid: created.data.id };
  const names = ALL.slice(0, n);
  for (const [i, name] of names.entries()) {
    const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: LEVELS[i % LEVELS.length], dates: [DATE] });
    expect(r.status, r.text).toBe(200);
  }
  const fin = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: 150, courts: 2 });
  expect(fin.status, fin.text).toBe(200);
  for (const name of names) {
    const seen = Number(
      (
        ctx.app.db.raw
          .prepare(`SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL`)
          .get(ctx.byName[name]) as { c: number }
      ).c,
    );
    expect((await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, { direction: 'add', cents: 1600, reason: 'Test credit', seen })).status).toBe(200);
    expect((await (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1600 })).status).toBe(200);
  }
  ctx.app.now = PAY_BY_MS + 60_000;
  return ctx;
}


const dash = async (ctx: Ctx) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
const send = async (ctx: Ctx, name: string, body: Record<string, unknown>) => {
  const phone = await playerPhone(ctx, name);
  const mine = ((await phone.call('GET', '/api/group')).data.tournament?.day?.rounds ?? []).find((r: any) => r.num === body.num);
  return phone.call('POST', '/api/tournament/game', { tournamentId: ctx.tid, ...(mine ? { key: mine.key } : {}), ...body });
};

describe('zip 155: Americano scores stop at 11 (the server rule)', () => {
  it('a player: 0 to 11 each side is fine, 12 or more and 11-11 are refused in plain words, Locked doubles keeps up to 30', async () => {
    const ctx = await world(10, 'americano');
    ctx.app.now = START_MS + 60_000;
    const g = (await dash(ctx)).rounds.games[0];
    const a = g.a.names[0] as string;
    const num = g.num as number;
    for (const [mine, theirs] of [[12, 3], [3, 12], [30, 28], [13, 11], [11, 12]] as const) {
      const r = await send(ctx, a, { num, action: 'score', mine, theirs });
      expect(r.status, `${mine}-${theirs}`).toBe(400);
      expect(r.text).toContain('Americano games stop at 11');
    }
    const tie = await send(ctx, a, { num, action: 'score', mine: 11, theirs: 11 });
    expect(tie.status).toBe(400);
    expect(tie.text).toContain('no win by 2');
    const same = await send(ctx, a, { num, action: 'score', mine: 5, theirs: 5 });
    expect(same.status).toBe(400);
    expect(same.text).toContain('A game has a winner');
    // Nothing was written by any refusal.
    expect(ctx.app.db.raw.prepare('SELECT COUNT(*) AS n FROM tournament_games WHERE tournament_id = ? AND score_a IS NOT NULL').get(ctx.tid)).toMatchObject({ n: 0 });
    expect((await send(ctx, a, { num, action: 'score', mine: 11, theirs: 10 })).status).toBe(200);
  });

  it('the organizer: Fix refuses 12+ and 11-11 on an Americano night, takes 11 to 10', async () => {
    const ctx = await world(10, 'americano');
    ctx.app.now = START_MS + 60_000;
    const g = (await dash(ctx)).rounds.games[0];
    const call = (a: number, b: number) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, { action: 'score', num: g.num, a, b, seen: g.stamp });
    for (const [a, b] of [[12, 4], [4, 15], [11, 11]] as const) expect((await call(a, b)).status, `${a}-${b}`).toBe(400);
    expect((await call(11, 10)).status).toBe(200);
  });
});
