import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUR, playerPhone, setupGroup } from './harness';
import {
  downgradeMinutes,
  downgradeNotice,
  downgradePlan,
  downgradeQuote,
  downgradeRow,
  readDowngradeMark,
  rowMoneyWords,
} from '../shared/tournamentDowngrade';

// Zip 114 (🎾114.downgrade): "Downgrade to normal night". The money to the cent: the ticket comes back as credit, the regular game takes its
// price from it at once, so a paid player keeps the difference; a drop out the day before gets the whole ticket back; inside the 12 hours the
// regular game's own late rule; all 5 playing gives Finalize's cost split on top. Both integrity files at 0 after every step.
// The clock starts Monday Oct 26, 2026, 12 PM Eastern (tests/harness.ts). The tournament is Thu Nov 12, 7:30 PM; tickets $18.

const DATE = '2026-11-12';
const BASE = {
  name: 'The Cold Open',
  dates: [DATE],
  ticketCents: 1800,
  creditCents: 1400,
  visibility: 'all',
};
const FIVE = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
const OLD_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks.sql'), 'utf8');
const TOUR_SQL = readFileSync(join(process.cwd(), 'scripts/integrity-checks-tournament.sql'), 'utf8');
// Thu Nov 12, 7:30 PM EST (standard time from Nov 1).
const START_MS = Date.parse('2026-11-13T00:30:00.000Z');

type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string };

function books(ctx: Ctx) {
  for (const sql of [OLD_SQL, TOUR_SQL]) {
    const r = ctx.app.db.raw.prepare(sql).get() as Record<string, number>;
    for (const [k, n] of Object.entries(r)) if (!k.startsWith('info_')) expect(Number(n), `${k} must be 0`).toBe(0);
  }
}
const pot = (ctx: Ctx, name: string): number =>
  Number(
    (
      ctx.app.db.raw
        .prepare(
          `SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c
           FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL`,
        )
        .get(ctx.byName[name]) as { c: number }
    ).c,
  );
const give = async (ctx: Ctx, name: string, cents: number) => {
  const r = await ctx.organizer.call('POST', `/api/admin/players/${ctx.byName[name]}/credit-adjust`, {
    direction: 'add',
    cents,
    reason: 'Test credit',
    seen: pot(ctx, name),
  });
  expect(r.status, r.text).toBe(200);
};
const seat = (ctx: Ctx, sessionId: string, name: string) =>
  ctx.app.db.raw
    .prepare('SELECT status, payment_status, payment_amount_cents FROM session_players WHERE session_id = ? AND player_id = ?')
    .get(sessionId, ctx.byName[name]) as
    | {
        status: string;
        payment_status: string;
        payment_amount_cents: number | null;
      }
    | undefined;
const quote = (ctx: Ctx) => ctx.organizer.call('GET', `/api/admin/tournament/${ctx.tid}/downgrade`);
const downgrade = async (ctx: Ctx) => {
  const q = await quote(ctx);
  expect(q.status, q.text).toBe(200);
  expect(q.data.blockers).toEqual([]);
  const r = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: q.data.quote });
  expect(r.status, r.text).toBe(200);
  return { q: q.data, sessionId: r.data.sessionId as string };
};
const sameDayGame = async (ctx: Ctx) => {
  const dash = await ctx.organizer.call('GET', '/api/admin/dashboard');
  return (dash.data.sessions as { id: string; startsAt: string; status: string }[]).find(
    (s) => s.startsAt.startsWith('2026-11-13') || s.startsAt.startsWith(DATE),
  );
};

/** The group, Alex as the organizer, a $18 tournament on Thu Nov 12 with `names` signed up; Blair, Casey and Devon pay with credit, Emery pays cash. */
async function world(opts: { names?: string[]; pay?: boolean; cancelRegular?: boolean } = {}): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', {
    organizerName: 'Alex',
  });
  expect(
    (
      await base.organizer.call('PUT', '/api/admin/tournaments-switch', {
        on: true,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await base.organizer.call('PUT', '/api/admin/adjust-credit-switch', {
        on: true,
      })
    ).status,
  ).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', BASE);
  expect(created.status, created.text).toBe(200);
  const ctx: Ctx = { ...base, tid: created.data.id };
  for (const name of opts.names ?? FIVE) {
    const r = await (
      await playerPhone(ctx, name)
    ).call('POST', '/api/tournament/signup', {
      tournamentId: ctx.tid,
      level: 320,
      dates: [DATE],
    });
    expect(r.status, r.text).toBe(200);
  }
  const res = await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE });
  expect(res.status, res.text).toBe(200);
  if (opts.pay !== false) {
    for (const name of ['Blair', 'Casey', 'Devon'].filter((n) => (opts.names ?? FIVE).includes(n))) {
      await give(ctx, name, 1800);
      const r = await (
        await playerPhone(ctx, name)
      ).call('POST', '/api/tournament/lock', {
        tournamentId: ctx.tid,
        intent: 'lock',
        priceCents: 1800,
      });
      expect(r.status, r.text).toBe(200);
    }
    if ((opts.names ?? FIVE).includes('Emery')) {
      const phone = await playerPhone(ctx, 'Emery');
      expect(
        (
          await phone.call('POST', '/api/tournament/lock', {
            tournamentId: ctx.tid,
            intent: 'lock',
            priceCents: 1800,
          })
        ).status,
      ).toBe(200);
      const p = await phone.call('POST', '/api/tournament/paid', {
        tournamentId: ctx.tid,
        cents: 1800,
      });
      expect(p.status, p.text).toBe(200);
      const a = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName.Emery, action: 'confirm' });
      expect(a.status, a.text).toBe(200);
    }
  }
  if (opts.cancelRegular !== false) {
    const g = await sameDayGame(ctx);
    if (g && g.status !== 'canceled') {
      const c = await ctx.organizer.call('POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true });
      expect(c.status, c.text).toBe(200);
    }
  }
  books(ctx);
  return ctx;
}

describe('the money rule (shared/tournamentDowngrade.ts), exact dollars', () => {
  const p = (ticketCents: number, usableCents = 0, organizer = false) => ({
    playerId: 'x',
    name: 'X',
    organizer,
    ticketCents,
    usableCents,
  });
  it('a paid $18 ticket on a $14 night: $14 goes on the game, $4 stays as credit', () => {
    expect(downgradeRow(p(1800), 1400)).toMatchObject({
      paidCents: 1800,
      usedCents: 1400,
      backCents: 400,
      oweCents: 0,
    });
  });
  it('a $20 ticket: $6 back; a $14 ticket: nothing back, paid in full', () => {
    expect(downgradeRow(p(2000), 1400)).toMatchObject({
      usedCents: 1400,
      backCents: 600,
      oweCents: 0,
    });
    expect(downgradeRow(p(1400), 1400)).toMatchObject({
      usedCents: 1400,
      backCents: 0,
      oweCents: 0,
    });
  });
  it('nobody pays less than the regular night: a $12 early ticket owes $2 on the $14 game', () => {
    expect(downgradeRow(p(1200), 1400)).toMatchObject({
      usedCents: 1200,
      backCents: 0,
      oweCents: 200,
    });
  });
  it('unpaid: owes $14; with $20 credit in the pot the game takes $14 of it (I’m in’s own rule); with $5, $5 and owes $9', () => {
    expect(downgradeRow(p(0), 1400)).toMatchObject({
      usedCents: 0,
      backCents: 0,
      oweCents: 1400,
    });
    expect(downgradeRow(p(0, 2000), 1400)).toMatchObject({
      usedCents: 1400,
      backCents: 0,
      oweCents: 0,
    });
    expect(downgradeRow(p(0, 500), 1400)).toMatchObject({
      usedCents: 500,
      oweCents: 900,
    });
  });
  it('the organizer plays free and never uses credit', () => {
    expect(downgradeRow(p(0, 5000, true), 1400)).toMatchObject({
      usedCents: 0,
      backCents: 0,
      oweCents: 0,
    });
  });
  it('the words', () => {
    expect(rowMoneyWords(downgradeRow(p(1800), 1400))).toBe('Paid $18 · $4 back');
    expect(rowMoneyWords(downgradeRow(p(1400), 1400))).toBe('Paid $14');
    expect(rowMoneyWords(downgradeRow(p(1200), 1400))).toBe('Paid $12 · owes $2');
    expect(rowMoneyWords(downgradeRow(p(0), 1400))).toBe('Not paid · owes $14');
    expect(rowMoneyWords(downgradeRow(p(0, 2000), 1400))).toBe('Not paid · $14 from credit');
    expect(rowMoneyWords(downgradeRow(p(0, 500), 1400))).toBe('Not paid · $5 from credit, owes $9');
    expect(rowMoneyWords(downgradeRow(p(0, 0, true), 1400))).toBe('Free, as always');
  });
  it('the notice', () => {
    const at = new Date(START_MS).toISOString();
    expect(downgradeNotice('The Cold Open', at, 'America/Detroit', 1800, 1400)).toEqual({
      title: 'The Cold Open is now a regular game',
      sub: 'Thu, Nov 12 at 7:30 PM. You’re still in. $4 is back as credit.',
    });
    expect(downgradeNotice('The Cold Open', at, 'America/Detroit', 0, 1400)).toEqual({
      title: 'The Cold Open is now a regular game',
      sub: 'Thu, Nov 12 at 7:30 PM. You’re still in.',
    });
  });
  it('the length: the usual game, never longer than the night; the quote changes with any amount', () => {
    expect(downgradeMinutes(150, 120)).toBe(120);
    expect(downgradeMinutes(90, 120)).toBe(90);
    const rows = downgradePlan([p(1800)], 1400);
    expect(downgradeQuote(rows, 1400, 'a')).not.toBe(downgradeQuote(downgradePlan([p(1700)], 1400), 1400, 'a'));
    expect(readDowngradeMark('{"s":"g","at":"t","p":1400}')).toEqual({
      s: 'g',
      at: 't',
      p: 1400,
    });
    expect(readDowngradeMark('nope')).toBeNull();
  });
});

describe('Downgrade to normal night (the API, the real database rules)', () => {
  it('1. five signed up: the switch, the credits, the seats, the notice, History', async () => {
    const ctx = await world();
    const { q, sessionId } = await downgrade(ctx);
    expect(q.priceCents).toBe(1400);
    expect(q.startsAt).toBe(new Date(START_MS).toISOString());
    expect(q.endsAt).toBe(new Date(START_MS + 2 * HOUR).toISOString());
    expect(q.rows.map((r: { name: string }) => r.name)).toEqual(['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    books(ctx);
    // Paid with credit or cash: $4 each left as credit, the seat paid $14.
    for (const n of ['Blair', 'Casey', 'Devon', 'Emery']) {
      expect(pot(ctx, n), n).toBe(400);
      expect(seat(ctx, sessionId, n)).toMatchObject({
        status: 'confirmed',
        payment_status: 'paid',
        payment_amount_cents: 1400,
      });
    }
    // Never paid: in, owes $14.
    expect(pot(ctx, 'Frankie')).toBe(0);
    expect(seat(ctx, sessionId, 'Frankie')).toMatchObject({
      status: 'confirmed',
      payment_status: 'unpaid',
    });
    // The tournament is canceled with nothing left on any ticket; the game is booked, 2 hours.
    const t = ctx.app.db.raw.prepare('SELECT status FROM tournaments WHERE id = ?').get(ctx.tid) as { status: string };
    expect(t.status).toBe('canceled');
    const left = ctx.app.db.raw
      .prepare('SELECT COALESCE(SUM(credit_cents + paid_cents + claim_cents), 0) AS c FROM tournament_tickets WHERE tournament_id = ?')
      .get(ctx.tid) as { c: number };
    expect(left.c).toBe(0);
    const game = ctx.app.db.raw.prepare('SELECT status, booking_status, starts_at, ends_at FROM sessions WHERE id = ?').get(sessionId) as Record<
      string,
      string
    >;
    expect(game).toMatchObject({ status: 'booked', booking_status: 'booked' });
    // The notice: on Blair's Home (with the $4), on Frankie's (no money words). The Canceled card is not the tournament card any more.
    const blair = (await (await playerPhone(ctx, 'Blair')).call('GET', '/api/group')).data;
    expect(blair.tournament.downgrade).toMatchObject({
      title: 'The Cold Open is now a regular game',
      sub: 'Thu, Nov 12 at 7:30 PM. You’re still in. $4 is back as credit.',
    });
    const frankie = (await (await playerPhone(ctx, 'Frankie')).call('GET', '/api/group')).data;
    expect(frankie.tournament.downgrade.sub).toBe('Thu, Nov 12 at 7:30 PM. You’re still in.');
    // The game on Blair's Home: in, paid.
    const mine = (blair.sessions as { id: string; mine?: { status: string } }[]).find((s) => s.id === sessionId);
    expect(mine?.mine?.status).toBe('confirmed');
    // The organizer's Home: no tournament card (no Canceled card), the game is listed.
    const dash = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(dash.tournament ?? null).toBeNull();
    expect((dash.sessions as { id: string }[]).some((s) => s.id === sessionId)).toBe(true);
    // History in the site's own words.
    const acts = (await ctx.organizer.call('GET', '/api/admin/activity')).data.entries as { action: string; details: Record<string, unknown> }[];
    expect(acts.filter((a) => a.action === 'roster_confirm').length).toBe(5);
    expect(acts.filter((a) => a.action === 'credit_used').length).toBe(4);
    expect(acts.find((a) => a.action === 'tournament_canceled')?.details).toMatchObject({ returned: 4, amountCents: 7200 });
    // Credit history lines (the player's sheet): +$18 back (canceled) and -$14 used for the game.
    const credit = (await (await playerPhone(ctx, 'Emery')).call('GET', '/api/group')).data.credit as {
      balanceCents: number;
      history: {
        kind: string;
        cents: number;
        reason?: string;
        tourWhy?: string;
      }[];
    };
    expect(credit.balanceCents).toBe(400);
    expect(credit.history.map((e) => `${e.kind}:${e.cents}:${e.reason ?? ''}:${e.tourWhy ?? ''}`)).toEqual(
      expect.arrayContaining(['kept:1800:tournament:cancel', 'used:1400:auto:']),
    );
    // A second tap changes nothing.
    const again = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: q.quote });
    expect(again.status).toBe(409);
    books(ctx);
  });

  it('the notice follows the game: moved shows the new time; canceled or dropped shows nothing (never the Canceled card)', async () => {
    const ctx = await world();
    expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    // Downgraded 3 days before (a canceled tournament's card and notice show for CANCELED_DAYS = 7 days after).
    ctx.app.now = START_MS - 3 * 24 * HOUR;
    const { sessionId } = await downgrade(ctx);
    // Casey drops inside the 12 hours with 5 in: everything back (4 still in), and no notice and no "$18 is back" card.
    ctx.app.now = START_MS - 2 * HOUR;
    expect((await (await playerPhone(ctx, 'Casey')).call('POST', `/api/sessions/${sessionId}/withdraw`, {})).status).toBe(200);
    expect(pot(ctx, 'Casey')).toBe(1800);
    const casey = (await (await playerPhone(ctx, 'Casey')).call('GET', '/api/group')).data.tournament;
    expect(casey?.downgrade).toBeUndefined();
    expect(casey?.downgraded ?? true).toBe(true);
    // The game moved by the database (as Edit game does): the notice reads the game's own time.
    ctx.app.db.raw.prepare('UPDATE sessions SET starts_at = ? WHERE id = ?').run(new Date(START_MS - 30 * 60_000).toISOString(), sessionId);
    const g = (await (await playerPhone(ctx, 'Blair')).call('GET', '/api/group')).data;
    const blair = g.tournament;
    if (!blair) throw new Error(JSON.stringify(g).slice(0, 600));
    expect(blair.downgrade.sub).toContain('at 7:00 PM');
    // The game canceled: the notice goes (the game's own canceled card says it).
    const c = await ctx.organizer.call('POST', `/api/admin/sessions/${sessionId}/decision`, { decision: 'cancel', confirm: true, venueWaived: true });
    expect(c.status, c.text).toBe(200);
    // Canceled: everyone's $14 back too, so the whole $18 ticket.
    expect(pot(ctx, 'Blair')).toBe(1800);
    const after = (await (await playerPhone(ctx, 'Blair')).call('GET', '/api/group')).data.tournament;
    expect(after?.downgrade).toBeUndefined();
    books(ctx);
  });

  it('a back out that lands between the confirm and the tap: look again, nothing moved', async () => {
    const ctx = await world();
    const q = await quote(ctx);
    // The same list, but a ticket's money changed under it (as a late write would): the fingerprint differs.
    ctx.app.db.raw.prepare("UPDATE tournament_signups SET status = 'out' WHERE tournament_id = ? AND player_id = ?").run(ctx.tid, ctx.byName.Frankie);
    const r = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: q.data.quote });
    expect(r.status).toBe(409);
    expect((ctx.app.db.raw.prepare('SELECT status FROM tournaments WHERE id = ?').get(ctx.tid) as { status: string }).status).toBe('tickets');
    books(ctx);
  });

  it('2. someone unpaid, and someone with credit already: the unpaid one owes $14, the credit pays for the other', async () => {
    const ctx = await world({ pay: false });
    await give(ctx, 'Casey', 2000);
    const { q, sessionId } = await downgrade(ctx);
    expect(q.rows.find((r: { name: string }) => r.name === 'Casey')).toMatchObject({ usedCents: 1400, oweCents: 0 });
    expect(q.rows.find((r: { name: string }) => r.name === 'Blair')).toMatchObject({ usedCents: 0, oweCents: 1400 });
    expect(pot(ctx, 'Casey')).toBe(600);
    expect(seat(ctx, sessionId, 'Casey')).toMatchObject({
      payment_status: 'paid',
      payment_amount_cents: 1400,
    });
    expect(seat(ctx, sessionId, 'Blair')).toMatchObject({
      status: 'confirmed',
      payment_status: 'unpaid',
    });
    books(ctx);
  });

  it('3. drop out after the switch: the day before, the whole $18 back; inside the 12 hours, the regular late rule ($14 stays when it leaves fewer than 4)', async () => {
    const ctx = await world();
    expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const { sessionId } = await downgrade(ctx);
    // The day before (Wed Nov 11, 7:30 PM): outside the 12 hours. Blair: $4 + $14 = the whole $18 ticket.
    ctx.app.now = START_MS - 24 * HOUR;
    const b = await (await playerPhone(ctx, 'Blair')).call('POST', `/api/sessions/${sessionId}/withdraw`, {});
    expect(b.status, b.text).toBe(200);
    expect(pot(ctx, 'Blair')).toBe(1800);
    books(ctx);
    // 2 hours before: Casey drops, which leaves 3 in: the regular rule keeps the $14 on the game (only the $4 is credit).
    ctx.app.now = START_MS - 2 * HOUR;
    const c = await (await playerPhone(ctx, 'Casey')).call('POST', `/api/sessions/${sessionId}/withdraw`, {});
    expect(c.status, c.text).toBe(200);
    expect(c.data.lateFee).toBeTruthy();
    expect(pot(ctx, 'Casey')).toBe(400);
    books(ctx);
  });

  it('3b. inside the 12 hours with 4 or more still in: the whole $18 back, the normal rule', async () => {
    const ctx = await world({ names: [...FIVE, 'Alex'] });
    expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const { sessionId } = await downgrade(ctx);
    ctx.app.now = START_MS - 3 * HOUR;
    const b = await (await playerPhone(ctx, 'Blair')).call('POST', `/api/sessions/${sessionId}/withdraw`, {});
    expect(b.status, b.text).toBe(200);
    expect(pot(ctx, 'Blair')).toBe(1800);
    books(ctx);
  });

  it('4. all 5 play: Finalize prices it $11 each, $3 more back ($7 in all from the $18 ticket); the unpaid one owes $11', async () => {
    const ctx = await world();
    const { sessionId } = await downgrade(ctx);
    ctx.app.now = START_MS + 2 * HOUR + 60_000;
    const f = await ctx.organizer.call('POST', `/api/admin/sessions/${sessionId}/finalize`, { everyone: true });
    expect(f.status, f.text).toBe(200);
    for (const n of ['Blair', 'Casey', 'Devon', 'Emery']) expect(pot(ctx, n), n).toBe(700);
    expect(seat(ctx, sessionId, 'Frankie')).toMatchObject({
      payment_status: 'unpaid',
    });
    books(ctx);
  });

  it('5. hidden once the night starts (its start or Start now) and never on a canceled or ended one; refused on the server too', async () => {
    const ctx = await world();
    expect((await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.downgradeOpen).toBe(true);
    ctx.app.now = START_MS;
    expect((await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.downgradeOpen).toBeUndefined();
    expect((await quote(ctx)).status).toBe(409);
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: 'x' })).status).toBe(409);
    books(ctx);
  });

  it('blocked, with words: a regular game still on that day; an I paid not answered; a changed list says look again', async () => {
    const ctx = await world({ cancelRegular: false });
    const g = await sameDayGame(ctx);
    expect(g).toBeTruthy();
    const q = await quote(ctx);
    expect(q.data.blockers.join(' ')).toMatch(/already has a game at .* Cancel it first\./);
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: q.data.quote })).status).toBe(409);
    await ctx.organizer.call('POST', `/api/admin/sessions/${g!.id}/decision`, {
      decision: 'cancel',
      confirm: true,
    });
    // An I paid waiting.
    const fr = await playerPhone(ctx, 'Frankie');
    expect(
      (
        await fr.call('POST', '/api/tournament/lock', {
          tournamentId: ctx.tid,
          intent: 'lock',
          priceCents: 1800,
        })
      ).status,
    ).toBe(200);
    const p = await fr.call('POST', '/api/tournament/paid', {
      tournamentId: ctx.tid,
      cents: 1800,
    });
    expect(p.status, p.text).toBe(200);
    expect((await quote(ctx)).data.blockers.join(' ')).toContain('Frankie tapped I paid, not confirmed yet.');
    await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName.Frankie, action: 'reject' });
    // The quote shown, then someone backs out: look again, nothing moved.
    const before = await quote(ctx);
    expect(before.data.blockers).toEqual([]);
    expect((await (await playerPhone(ctx, 'Devon')).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid })).status).toBe(200);
    const r = await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/downgrade`, { quote: before.data.quote });
    expect(r.status).toBe(409);
    expect((ctx.app.db.raw.prepare('SELECT status FROM tournaments WHERE id = ?').get(ctx.tid) as { status: string }).status).toBe('tickets');
    books(ctx);
  });
});

// Alex (round 2): more than 5 in the downgraded game. 6, 8 and 10 people, each size with two who only ticked the date (no ticket) and the
// rest paid $18 (half with credit, half by Venmo); 8 also with Alex himself in (free). For each: the $4 at the switch, Finalize's split, the
// extra back; and drop outs after the switch (a paid one and a date-ticker the day before, a paid one inside the 12 hours), then Finalize
// with who is left. Exact dollars. A regular game has no courts setting (1 or 2 courts is only what Alex books and pays the venue): the
// players' money is the same either way.
describe('Downgrade with 6, 8 and 10 people (exact dollars)', () => {
  const MORE = ['Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Lee'];
  /** floor(4 x $14 / N) in whole dollars, never above $14 (shared/pricing.ts finalPrice): 6 $9, 8 $7, 10 $5. */
  const split = (n: number) => Math.min(1400, Math.floor((4 * 1400) / n / 100) * 100);
  const owedOn = (ctx: Ctx, sessionId: string, name: string) =>
    ctx.app.db.raw
      .prepare(
        'SELECT sp.status, sp.payment_status, s.final_price_cents AS price FROM session_players sp JOIN sessions s ON s.id = sp.session_id WHERE sp.session_id = ? AND sp.player_id = ?',
      )
      .get(sessionId, ctx.byName[name]) as { status: string; payment_status: string; price: number | null };

  async function bigWorld(n: number, withAlex: boolean) {
    const ctx = await world({ names: [], pay: false });
    for (const [i, name] of MORE.entries()) {
      const r = await ctx.organizer.call('POST', '/api/admin/players', { name, phone: `(313) 555-07${String(i).padStart(2, '0')}` });
      expect(r.status, r.text).toBe(200);
    }
    const players = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
    for (const p of players) ctx.byName[p.name] = p.id;
    const pool = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...MORE];
    const people = withAlex ? ['Alex', ...pool.slice(0, n - 1)] : pool.slice(0, n);
    for (const name of people) {
      const r = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates: [DATE] });
      expect(r.status, r.text).toBe(200);
    }
    const others = people.filter((x) => x !== 'Alex');
    const payers = others.slice(0, others.length - 2);
    const tickers = others.slice(-2);
    for (const [i, name] of payers.entries()) {
      const phone = await playerPhone(ctx, name);
      if (i % 2 === 0) {
        await give(ctx, name, 1800);
        expect((await phone.call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1800 })).status).toBe(200);
      } else {
        expect((await phone.call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1800 })).status).toBe(200);
        expect((await phone.call('POST', '/api/tournament/paid', { tournamentId: ctx.tid, cents: 1800 })).status).toBe(200);
        expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/ticket`, { playerId: ctx.byName[name], action: 'confirm' })).status).toBe(200);
      }
    }
    books(ctx);
    return { ctx, people, payers, tickers };
  }

  const sizes: [number, boolean][] = [
    [6, false],
    [8, false],
    [8, true],
    [10, false],
  ];
  for (const [n, withAlex] of sizes) {
    it(`${n} in${withAlex ? ' (Alex one of them, free)' : ''}: $4 at the switch, $${split(n) / 100} each when all play, $${(1400 - split(n)) / 100} more back`, async () => {
      const { ctx, people, payers, tickers } = await bigWorld(n, withAlex);
      const { q, sessionId } = await downgrade(ctx);
      expect(q.rows.length).toBe(n);
      expect(q.rows.map((r: { name: string }) => r.name).sort()).toEqual([...people].sort());
      // The switch: every paid $18 keeps $4 and the game is paid $14; the date-tickers owe $14; Alex free.
      for (const name of payers) {
        expect(pot(ctx, name), name).toBe(400);
        expect(seat(ctx, sessionId, name)).toMatchObject({ status: 'confirmed', payment_status: 'paid', payment_amount_cents: 1400 });
      }
      for (const name of tickers) {
        expect(pot(ctx, name), name).toBe(0);
        expect(seat(ctx, sessionId, name)).toMatchObject({ status: 'confirmed', payment_status: 'unpaid' });
        expect(q.rows.find((r: { name: string }) => r.name === name)).toMatchObject({ oweCents: 1400 });
      }
      if (withAlex) expect(q.rows.find((r: { name: string }) => r.name === 'Alex')).toMatchObject({ organizer: true, oweCents: 0, usedCents: 0 });
      books(ctx);
      // Everyone plays: Finalize's split for n (Alex counts as one of the n, as Finalize always counts him).
      ctx.app.now = START_MS + 2 * HOUR + 60_000;
      const f = await ctx.organizer.call('POST', `/api/admin/sessions/${sessionId}/finalize`, { everyone: true });
      expect(f.status, f.text).toBe(200);
      const price = split(n);
      for (const name of payers) expect(pot(ctx, name), name).toBe(400 + 1400 - price); // $18 minus the split, in all
      for (const name of tickers) expect(owedOn(ctx, sessionId, name)).toMatchObject({ payment_status: 'unpaid', price });
      if (withAlex) expect(pot(ctx, 'Alex')).toBe(0);
      books(ctx);
    });

    it(`${n} in${withAlex ? ' (with Alex)' : ''}: drop outs after the switch, then Finalize with ${n - 3}`, async () => {
      const { ctx, payers, tickers } = await bigWorld(n, withAlex);
      expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
      const { sessionId } = await downgrade(ctx);
      // The day before (outside the 12 hours): a paid player gets the whole $18; a date-ticker owes nothing any more.
      ctx.app.now = START_MS - 24 * HOUR;
      const paidOut = payers[0];
      const tickerOut = tickers[0];
      expect((await (await playerPhone(ctx, paidOut)).call('POST', `/api/sessions/${sessionId}/withdraw`, {})).status).toBe(200);
      expect((await (await playerPhone(ctx, tickerOut)).call('POST', `/api/sessions/${sessionId}/withdraw`, {})).status).toBe(200);
      expect(pot(ctx, paidOut)).toBe(1800);
      expect(pot(ctx, tickerOut)).toBe(0);
      expect(seat(ctx, sessionId, tickerOut)).toMatchObject({ status: 'withdrawn' });
      books(ctx);
      // 3 hours before (inside the 12 hours): with 4 or more left after it a paid drop still gets the whole $18 back; at 6 it leaves 3, so
      // the regular late rule keeps the $14 on the game and only the $4 is theirs.
      ctx.app.now = START_MS - 3 * HOUR;
      const lateOut = payers[1];
      const keeps = n - 3 < 4;
      const r = await (await playerPhone(ctx, lateOut)).call('POST', `/api/sessions/${sessionId}/withdraw`, {});
      expect(r.status).toBe(200);
      if (keeps) expect(r.data.lateFee).toMatchObject({ cents: 1400, paid: true });
      else expect(r.data.lateFee).toBeUndefined();
      expect(pot(ctx, lateOut)).toBe(keeps ? 400 : 1800);
      books(ctx);
      // The rest play: the split for n - 3.
      ctx.app.now = START_MS + 2 * HOUR + 60_000;
      const f = await ctx.organizer.call('POST', `/api/admin/sessions/${sessionId}/finalize`, { everyone: true });
      expect(f.status, f.text).toBe(200);
      const price = split(n - 3);
      for (const name of payers.slice(2)) expect(pot(ctx, name), name).toBe(400 + 1400 - price);
      expect(owedOn(ctx, sessionId, tickers[1])).toMatchObject({ payment_status: 'unpaid', price });
      // The ones who left keep exactly what they had (Finalize never touches a seat that dropped out).
      expect(pot(ctx, paidOut)).toBe(1800);
      expect(pot(ctx, lateOut)).toBe(keeps ? 400 : 1800);
      expect(pot(ctx, tickerOut)).toBe(0);
      books(ctx);
    });
  }

  it('the split numbers: 6 $9, 8 $7, 10 $5; after 3 drop outs 3, 5, 7 left: $14, $11, $8', () => {
    expect([6, 8, 10].map(split)).toEqual([900, 700, 500]);
    expect([3, 5, 7].map(split)).toEqual([1400, 1100, 800]);
  });
});
