import { describe, expect, it } from 'vitest';
import type { MonthlyMoney } from '../shared/api';
import { soFarCard } from '../shared/totalsRefresh';
import { dateMoveWords } from '../shared/tournament';
import { venmoNote } from '../shared/money';
import { playerPhone } from './harness';
import { adminTour, awards, books, draftAndPublish, potOf, START_MS, world, type World } from './zip58-world';

// Zip 80 (🎾80.leftovers): the small fixes, each on the real server code.

const fix = (ctx: World, body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/games`, body);
async function playAll(ctx: World) {
  for (let guard = 0; guard < 40; guard++) {
    const d = (await adminTour(ctx)).day;
    const open = d.games.filter((g: any) => !g.winner && !g.skipped && g.a && g.b);
    if (!open.length) return;
    const round = Math.min(...open.map((g: any) => g.round));
    for (const g of open.filter((x: any) => x.round === round)) expect((await fix(ctx, { action: 'result', num: g.num, a: 11, b: 11 - 2 - (g.a.seat % 5) })).status).toBe(200);
  }
  throw new Error('the night never ended');
}

describe('zip 80: the organizer\'s Players "Spent" reads the same So far card as Totals', () => {
  it('a month with an ended tournament and a month with hand-added credit (Zip 218: never a cost): Spent = So far, with and without "Spent matches Totals"', async () => {
    const ctx = await world(10);
    for (const s of ['money-rework']) expect((await ctx.organizer.call('PUT', `/api/admin/${s}`, { on: true })).status).toBe(200);
    await draftAndPublish(ctx);
    ctx.app.now = START_MS + 60_000;
    await playAll(ctx);
    expect((await awards(ctx, { action: 'end', seen: (await adminTour(ctx)).end.seen })).status).toBe(200);
    const money = async (m: string) => (await ctx.organizer.call('GET', `/api/admin/money?month=${m}`)).data as MonthlyMoney;
    const nov = soFarCard((await money('2026-11')).rework!);
    const oct = soFarCard((await money('2026-10')).rework!);
    expect(nov.tournaments).toHaveLength(1); // the tournament (+$12) is in November
    expect(oct.netCents).toBe(3000); // October is the membership alone: the $16 each added by hand on Oct 26 is not in it
    const alex = ctx.byName.Alex;
    const summary = async () => (await ctx.organizer.call('GET', `/api/admin/players/${alex}/summary`)).data;
    // "Spent matches Totals" on: the So far card's own total, below $0 too.
    expect((await ctx.organizer.call('PUT', '/api/admin/spent-totals-switch', { on: true })).status).toBe(200);
    let s = await summary();
    expect(s.organizer).toBe(true);
    expect(s.month).toMatchObject({ label: 'NOV 2026', spentCents: nov.netCents });
    expect(s.allTime.spentCents).toBe(nov.netCents + oct.netCents);
    // Off: the same card, never below $0 (as before).
    expect((await ctx.organizer.call('PUT', '/api/admin/spent-totals-switch', { on: false })).status).toBe(200);
    s = await summary();
    expect(s.month.spentCents).toBe(Math.max(0, nov.netCents));
    expect(s.allTime.spentCents).toBe(Math.max(0, nov.netCents) + Math.max(0, oct.netCents));
  });
});

describe('zip 80: a kept late drop is not "kept" after the tournament is canceled', () => {
  it('8 locked in on 2 courts, a drop after Pay by is kept ($0 back); Cancel: its money comes back once and the sign-up is "out"', async () => {
    const ctx = await world(8);
    const raw = ctx.app.db.raw;
    const name = 'Casey';
    const pid = ctx.byName[name];
    const status = () => (raw.prepare('SELECT status FROM tournament_signups WHERE tournament_id = ? AND player_id = ?').get(ctx.tid, pid) as { status: string }).status;
    const pot = () => potOf(ctx, name);
    const before = pot();
    expect((await (await playerPhone(ctx, name)).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid })).status).toBe(200);
    expect(status()).toBe('kept');
    expect(pot()).toBe(before); // nothing back yet
    expect((await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/cancel`, {})).status).toBe(200);
    expect(status()).toBe('out');
    expect(pot()).toBe(before + 1600);
    // A second Cancel tap changes nothing.
    await ctx.organizer.call('POST', `/api/admin/tournament/${ctx.tid}/cancel`, {});
    expect(pot()).toBe(before + 1600);
    books(ctx);
  });
});

describe('zip 80: "Most players voted" (Zip 160: that alert is gone)', () => {
  it('the only date alert left says the move, never a vote claim', () => {
    expect(dateMoveWords('The Cold Open', '2026-12-01')).toEqual({ title: 'The Cold Open moved to Tue Dec 1', sub: '' });
  });
});

describe('zip 80: the venue charge card counts a tournament night\'s courts', () => {
  it('Nov 30 court charge: The Cold Open (2 courts x 2.5 hrs at $24) = $120; a canceled one counts nothing; with regular games it adds on', async () => {
    const ctx = await world(10);
    expect((await ctx.organizer.call('PUT', '/api/admin/venue-alert-switch', { on: true })).status).toBe(200);
    // The court charge on the last day of the month (Nov 30), Eastern noon.
    ctx.app.now = Date.parse('2026-11-30T17:00:00Z');
    expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: '246810' })).status).toBe(200); // a long jump signs in again
    const cards = async () => ((await ctx.organizer.call('GET', '/api/admin/dashboard')).data.venueAlerts ?? []) as { kinds: string[]; cents: number; line: string; title: string }[];
    const court = (await cards()).find((a) => a.kinds.includes('court'));
    expect(court).toBeDefined();
    expect(court!.cents - (court!.kinds.includes('membership') ? Number(court!.line.match(/membership \$(\d+)/)?.[1] ?? 0) * 100 : 0)).toBe(12000);
    expect(court!.line).toMatch(/^The Cold Open \(2 courts\) = \$120/);
    const raw = ctx.app.db.raw;
    // A booked regular game in the same period adds on.
    const g = raw.prepare("SELECT id FROM sessions WHERE starts_at >= '2026-11-16' AND starts_at < '2026-11-30' AND status <> 'canceled' ORDER BY starts_at LIMIT 1").get() as { id: string };
    raw.prepare("UPDATE sessions SET booking_status = 'booked' WHERE id = ?").run(g.id);
    expect((await cards()).find((a) => a.kinds.includes('court'))!.line).toMatch(/^1 game x \$48 \+ The Cold Open \(2 courts\) = \$168/);
    raw.prepare("UPDATE sessions SET booking_status = 'needs_booking' WHERE id = ?").run(g.id);
    // Canceled before its night: the venue charges nothing for it.
    raw.prepare("UPDATE tournaments SET status = 'canceled', canceled_at = ? WHERE id = ?").run('2026-11-10T00:00:00.000Z', ctx.tid);
    expect((await cards()).find((a) => a.kinds.includes('court'))).toBeUndefined();
  });
});

describe('zip 80: the Venmo note lists each date once', () => {
  it('one game, two days, four games on one day, and a mix', () => {
    const tz = 'America/Detroit';
    const thu = (h: number) => `2026-11-20T0${h}:00:00.000Z`; // Thu Nov 19, evening Eastern
    expect(venmoNote(thu(0), tz, 'Rowan')).toBe('Pickleball Thu Nov 19 - Rowan');
    expect(venmoNote(['2026-11-18T00:00:00.000Z', thu(0)], tz, 'Rowan')).toBe('Pickleball Tue Nov 17, Thu Nov 19 - Rowan');
    expect(venmoNote([thu(0), thu(1), thu(2), thu(3)], tz, 'Rowan')).toBe('Pickleball 4 games on Thu Nov 19 - Rowan');
    expect(venmoNote(['2026-11-18T00:00:00.000Z', thu(0), thu(1), thu(2)], tz)).toBe('Pickleball Tue Nov 17, Thu Nov 19 (3 games)');
  });
});
