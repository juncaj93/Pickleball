import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { partnerPlan } from '../shared/partnerSchedule';

// Zip 115 (🎾115.partner): Pick your partner on the real server code (the test harness, a fresh database with every migration, 0031 included).
// Sign up with a partner, the ask and Agree, the open list, team names, the organizer's Pairs list, Approve, Pair with someone else, a drop out,
// the style rule at Pay by (never Americano), Lock teams (the approved pairs, strongest total first), the night's repeat games and Rematch.

const DATE = '2026-11-12';
const DATES = ['2026-11-05', DATE, '2026-11-19'];
const BASE = { name: 'The Cold Open', dates: DATES, ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'partner' };
const MORE = ['Gale', 'Harper', 'Indy', 'Jules'];
const PAY_BY_MS = Date.parse('2026-11-12T00:00:00.000Z'); // Wed Nov 11, 7:00 PM EST
const TOUR_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks-tournament.sql'), 'utf8');
const OLD_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks.sql'), 'utf8');

type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  for (const [i, name] of MORE.entries()) expect((await base.organizer.call('POST', '/api/admin/players', { name, phone: `(313) 555-04${String(i).padStart(2, '0')}` })).status).toBe(200);
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  expect((await base.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', BASE);
  expect(created.status, created.text).toBe(200);
  return { ...base, byName, tid: created.data.id };
}

const signUp = async (ctx: Ctx, name: string, level: number, partner?: string) =>
  (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level, dates: [DATE], ...(partner ? { partnerId: ctx.byName[partner] } : {}) });
const partnerTap = async (ctx: Ctx, name: string, body: Record<string, unknown>) => (await playerPhone(ctx, name)).call('POST', '/api/tournament/partner', { tournamentId: ctx.tid, ...body });
const card = async (ctx: Ctx, name: string) => (await (await playerPhone(ctx, name)).call('GET', '/api/group')).data.tournament;
const dash = async (ctx: Ctx) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
const pairs = async (ctx: Ctx) => (await ctx.organizer.call('GET', `/api/admin/tournament/${ctx.tid}/pairs`)).data;
const pairsTap = (ctx: Ctx, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/pairs`, body);
const teams = (ctx: Ctx, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/teams`, body);
const books = (ctx: Ctx) => {
  for (const sql of [OLD_SQL, TOUR_SQL]) {
    const r = ctx.app.db.raw.prepare(sql).get() as Record<string, number>;
    for (const [k, n] of Object.entries(r)) if (!k.startsWith('info_')) expect(Number(n), `${k} must be 0`).toBe(0);
  }
};

async function lockWithCredit(ctx: Ctx, name: string) {
  const seen = Number(
    (
      ctx.app.db.raw
        .prepare(`SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL`)
        .get(ctx.byName[name]) as { c: number }
    ).c,
  );
  const give = await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, { direction: 'add', cents: 1600, reason: 'Test credit', seen });
  expect(give.status, give.text).toBe(200);
  const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1600 });
  expect(r.status, r.text).toBe(200);
}

describe('zip 115: Pick your partner, sign up and the partner ask', () => {
  it('stored as Locked doubles plus the flag; Who picked whom, Agree, refused picks, the open list', async () => {
    const ctx = await world();
    const d = await dash(ctx);
    expect([d.format, d.pickPartner]).toEqual(['doubles', true]);
    // Blair picks Casey, who is not on the list yet: Blair waits; Casey's card has the ask (Sign up still on it).
    expect((await signUp(ctx, 'Blair', 340, 'Casey')).status).toBe(200);
    const blair = (await card(ctx, 'Blair')).partner;
    expect(blair).toMatchObject({ state: 'asked', partner: { id: ctx.byName.Casey } });
    const casey = await card(ctx, 'Casey');
    expect(casey.me).toBeNull();
    expect(casey.partner).toMatchObject({ state: 'none', askedBy: [{ id: ctx.byName.Blair, name: 'Blair' }] });
    // Casey signs up picking Blair: a pair.
    expect((await signUp(ctx, 'Casey', 300, 'Blair')).status).toBe(200);
    expect((await card(ctx, 'Blair')).partner).toMatchObject({ state: 'pair', partner: { name: 'Casey' }, teamName: null, canName: true, askedBy: [] });
    // Devon cannot pick Casey (taken); a refused sign up writes nothing.
    const refused = await signUp(ctx, 'Devon', 320, 'Casey');
    expect([refused.status, refused.data.error?.message ?? refused.data.message]).toEqual([409, 'Casey has a partner now. Pick someone else.']);
    expect((await card(ctx, 'Devon')).me).toBeNull();
    // Devon on the open list; Emery asks Devon; Frankie asks Devon too; Devon agrees with Emery: Frankie is turned down.
    expect((await signUp(ctx, 'Devon', 320)).status).toBe(200);
    expect((await card(ctx, 'Devon')).partner.state).toBe('open');
    expect((await signUp(ctx, 'Emery', 300, 'Devon')).status).toBe(200);
    ctx.app.advance(1000);
    expect((await signUp(ctx, 'Frankie', 275, 'Devon')).status).toBe(200);
    expect((await card(ctx, 'Devon')).partner.askedBy.map((x: any) => x.name)).toEqual(['Frankie', 'Emery']);
    const agree = await partnerTap(ctx, 'Devon', { action: 'agree', partnerId: ctx.byName.Emery });
    expect([agree.status, agree.data.result]).toEqual([200, 'pair']);
    const frankie = (await card(ctx, 'Frankie')).partner;
    expect(frankie.state).toBe('open');
    expect(frankie.turnedDown).toMatchObject({ name: 'Devon' });
    // Who's in: the pairs in the order they formed, then the open players.
    const who = (await card(ctx, 'Frankie')).partner;
    expect(who.pairs.map((p: any) => `${p.a.name}+${p.b.name}`)).toEqual(['Blair+Casey', 'Emery+Devon']);
    expect(who.open.map((p: any) => p.name)).toEqual(['Frankie']);
    // Agree on an ask that is gone is refused; Not sure? puts an asker back on the open list.
    expect((await partnerTap(ctx, 'Frankie', { action: 'agree', partnerId: ctx.byName.Gale })).status).toBe(409);
    expect((await signUp(ctx, 'Gale', 250, 'Harper')).status).toBe(200);
    expect((await partnerTap(ctx, 'Gale', { action: 'open' })).status).toBe(200);
    expect((await card(ctx, 'Gale')).partner.state).toBe('open');
    books(ctx);
  });

  it('team names: either teammate, last save wins, never the same as another pair (any case); a non-pair cannot name', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', 340);
    await signUp(ctx, 'Casey', 300, 'Blair');
    await partnerTap(ctx, 'Blair', { action: 'agree', partnerId: ctx.byName.Casey });
    await signUp(ctx, 'Devon', 320);
    await signUp(ctx, 'Emery', 300, 'Devon');
    await partnerTap(ctx, 'Devon', { action: 'agree', partnerId: ctx.byName.Emery });
    expect((await partnerTap(ctx, 'Blair', { action: 'name', name: 'Net Ninjas' })).status).toBe(200);
    expect((await partnerTap(ctx, 'Casey', { action: 'name', name: 'Kitchen Crew' })).status).toBe(200);
    expect((await card(ctx, 'Blair')).partner.teamName).toBe('Kitchen Crew');
    expect((await partnerTap(ctx, 'Devon', { action: 'name', name: 'kitchen crew' })).status).toBe(409);
    await signUp(ctx, 'Frankie', 300);
    expect((await partnerTap(ctx, 'Frankie', { action: 'name', name: 'Lone Wolf' })).status).toBe(409);
  });
});

describe('zip 115: the organizer Pairs list, Approve, Pair with someone else, a drop out', () => {
  it('ranked by total with pending pairs; approve; pair Blair with the open player; the old partner is open again', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', 350);
    await signUp(ctx, 'Casey', 350, 'Blair');
    await partnerTap(ctx, 'Blair', { action: 'agree', partnerId: ctx.byName.Casey });
    await signUp(ctx, 'Devon', 350, 'Gale'); // Gale not on the list: a stale level from nowhere ("?")
    await signUp(ctx, 'Emery', 300);
    let list = await pairs(ctx);
    expect(list.rows.map((r: any) => [r.key.includes('>') ? 'ask' : r.b ? 'pair' : 'alone', r.status, r.total])).toEqual([
      ['pair', 'pending', 700],
      ['ask', 'asked', 650],
      ['alone', 'looking', 300],
    ]);
    expect(list.rows[1].b).toMatchObject({ name: 'Gale', level: null, from: null });
    expect((await dash(ctx)).signups.find((s: any) => s.name === 'Blair')).toMatchObject({ partnerId: ctx.byName.Casey, pairOk: null });
    expect((await pairsTap(ctx, { action: 'approve', a: ctx.byName.Blair, b: ctx.byName.Casey })).status).toBe(200);
    list = await pairs(ctx);
    expect(list.rows[0].status).toBe('approved');
    expect((await card(ctx, 'Blair')).partner.approved).toBe(true);
    // Pair Devon with Emery (open): Devon's ask to Gale goes; both are approved at once.
    expect((await pairsTap(ctx, { action: 'pair', a: ctx.byName.Devon, b: ctx.byName.Emery })).status).toBe(200);
    list = await pairs(ctx);
    expect(list.rows.map((r: any) => `${r.a.name}+${r.b?.name}:${r.status}`)).toEqual(['Blair+Casey:approved', 'Devon+Emery:approved']);
    // Pair with someone already paired is refused.
    expect((await pairsTap(ctx, { action: 'pair', a: ctx.byName.Devon, b: ctx.byName.Blair })).status).toBe(409);
    // A drop out: Casey off the list; Blair is open again ("Casey dropped out"), the OK gone.
    expect((await (await playerPhone(ctx, 'Casey')).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid })).status).toBe(200);
    const blair = (await card(ctx, 'Blair')).partner;
    expect([blair.state, blair.turnedDown?.name, blair.approved]).toEqual(['open', 'Casey', undefined]);
    books(ctx);
  });
});

describe('zip 115: races the fresh review found (nothing half-written)', () => {
  it('Pair with someone else on a player who just left or just paired: refused, and no row changed', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', 350);
    await signUp(ctx, 'Casey', 350, 'Blair');
    await partnerTap(ctx, 'Blair', { action: 'agree', partnerId: ctx.byName.Casey });
    await signUp(ctx, 'Devon', 300);
    await signUp(ctx, 'Emery', 300);
    await signUp(ctx, 'Frankie', 300);
    expect((await (await playerPhone(ctx, 'Devon')).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid })).status).toBe(200);
    const rows = () => JSON.stringify(ctx.app.db.raw.prepare('SELECT player_id, partner_id, partner_at, pair_ok FROM tournament_signups ORDER BY player_id').all());
    const before = rows();
    expect((await pairsTap(ctx, { action: 'pair', a: ctx.byName.Blair, b: ctx.byName.Devon })).status).toBe(409);
    expect(rows()).toBe(before);
    // Emery picked Frankie meanwhile (not open any more): refused, the Blair + Casey pair intact.
    await partnerTap(ctx, 'Emery', { action: 'ask', partnerId: ctx.byName.Frankie });
    const mid = rows();
    expect((await pairsTap(ctx, { action: 'pair', a: ctx.byName.Blair, b: ctx.byName.Emery })).status).toBe(409);
    expect(rows()).toBe(mid);
  });

  it('Agree after the asker switched to someone else: refused, nothing saved; the open list never breaks a pair', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', 350);
    await signUp(ctx, 'Casey', 350, 'Blair');
    await signUp(ctx, 'Devon', 300);
    // Casey switches to Devon; Blair's screen still shows Casey's ask.
    await partnerTap(ctx, 'Casey', { action: 'ask', partnerId: ctx.byName.Devon });
    expect((await partnerTap(ctx, 'Blair', { action: 'agree', partnerId: ctx.byName.Casey })).status).toBe(409);
    expect((await card(ctx, 'Blair')).partner.state).toBe('open');
  });
});

describe('zip 115: Pay by, Lock teams and the night', () => {
  async function eight(ctx: Ctx, opts: { minutes?: number } = {}) {
    // Zip 127: the five levels.
    const lv: Record<string, number> = { Blair: 400, Casey: 350, Devon: 350, Emery: 300, Frankie: 300, Gale: 300, Harper: 250, Indy: 200 };
    const order = Object.keys(lv);
    for (let i = 0; i < order.length; i += 2) {
      expect((await signUp(ctx, order[i], lv[order[i]])).status).toBe(200);
      expect((await signUp(ctx, order[i + 1], lv[order[i + 1]], order[i])).status).toBe(200);
      await partnerTap(ctx, order[i], { action: 'agree', partnerId: ctx.byName[order[i + 1]] });
    }
    const fin = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: opts.minutes ?? 180, courts: 2 });
    expect(fin.status, fin.text).toBe(200);
    for (const name of order) await lockWithCredit(ctx, name);
    return order;
  }

  it('an odd count never switches to Americano; Lock teams says who is missing; then the approved pairs are the teams, strongest first', async () => {
    const ctx = await world();
    const order = await eight(ctx);
    // A 9th player, locked in, no partner: odd count after Pay by.
    await signUp(ctx, 'Jules', 300);
    await lockWithCredit(ctx, 'Jules');
    ctx.app.now = PAY_BY_MS + 60_000;
    const d = await dash(ctx);
    expect([d.format, d.oddSwitch, d.styleDecided]).toEqual(['doubles', null, true]);
    expect((await card(ctx, 'Blair')).format).toBe('doubles');
    // Not approved yet, and Jules alone.
    let lock = await teams(ctx, { action: 'pairs' });
    expect(lock.status).toBe(409);
    for (let i = 0; i < order.length; i += 2) expect((await pairsTap(ctx, { action: 'approve', a: ctx.byName[order[i]], b: ctx.byName[order[i + 1]] })).status).toBe(200);
    lock = await teams(ctx, { action: 'pairs' });
    expect([lock.status, lock.data.error?.message ?? lock.data.message]).toEqual([409, 'Needs an even number locked in. 9 are.']);
    // Jules is taken off (the organizer): 8 again.
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName.Jules, action: 'take_off' })).status).toBe(200);
    // The random draft is refused on Pick your partner.
    expect((await teams(ctx, { action: 'draft' })).status).toBe(409);
    await partnerTap(ctx, 'Blair', { action: 'name', name: 'Net Ninjas' });
    lock = await teams(ctx, { action: 'pairs' });
    expect(lock.status, lock.text).toBe(200);
    const day = (await dash(ctx)).day;
    expect(day.phase).toBe('published');
    expect(day.teams.map((x: any) => `${x.name}:${x.total}`)).toEqual(['Net Ninjas:750', expect.stringMatching(/:650$/), expect.stringMatching(/:600$/), expect.stringMatching(/:450$/)]);
    // The plan's games: 3 round robin rounds, the repeats, then the semifinals and the Final / 3rd place (3 hours: semis + 2 repeats since Zip
    // 118's 16 minute rounds; Zip 115 had 1).
    const plan = partnerPlan(8, 2, 180);
    expect(day.games.filter((g: any) => g.stage === 'pool').length).toBe((3 + plan.repeats) * 2);
    expect(day.games.filter((g: any) => g.stage === 'semi').length).toBe(2);
    // Players: the 112 look (Your rounds), the repeat games say Rematch; teams locked: no more partner taps.
    ctx.app.now = Date.parse('2026-11-13T00:00:00.000Z');
    const mine = (await card(ctx, 'Blair')).day;
    expect(mine.roundRows).toBe(true);
    expect(mine.games.filter((g: any) => g.rematch).map((g: any) => g.round)).toEqual([4, 5]);
    expect((await partnerTap(ctx, 'Blair', { action: 'name', name: 'Other' })).status).toBe(409);
    books(ctx);
  });

  it('Locked doubles is unchanged: an odd count still switches to Americano', async () => {
    const ctx = await world();
    // Switch the style to Locked doubles before anyone signs up.
    const put = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}`, { ...BASE, format: 'doubles' });
    expect(put.status, put.text).toBe(200);
    expect((await dash(ctx)).pickPartner).toBeUndefined();
    for (const name of ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper']) expect((await signUp(ctx, name, 300)).status).toBe(200);
    const fin = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: 150, courts: 2 });
    expect(fin.status, fin.text).toBe(200);
    for (const name of ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper']) await lockWithCredit(ctx, name);
    ctx.app.now = PAY_BY_MS + 60_000;
    expect((await dash(ctx)).format).toBe('americano');
  });

  it('the style cannot change to or from Pick your partner once tickets are open', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', 300);
    const fin = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE, start: 19 * 60 + 30, minutes: 150, courts: 2 });
    expect(fin.status, fin.text).toBe(200);
    const put = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}`, { ...BASE, format: 'doubles' });
    expect(put.status).toBe(409);
    expect((await dash(ctx)).pickPartner).toBe(true);
  });
});
