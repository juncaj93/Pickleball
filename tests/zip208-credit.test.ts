// Zip 208 (🎾208.credit) "Credit to next game" (server/creditNext.ts): credit a player gets goes by itself onto the soonest unpaid game they are in.
// One test per way a player gets credit, then Alex's rules one by one. After every test the books are checked: every integrity check reads 0.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { REVEAL_OVER_HOLD_MS } from '../shared/reveal';
import { nextGameStatements, raisesCredit } from '../server/creditNext';
import { flatOf, settingsOf } from '../server/repo';
import { playerPhone } from './harness';
import { adminTour, awards, draftAndPublish, group as tourGroup, playerOfSeat, playPools, setWinner, START_MS, world as tourWorld } from './zip58-world';
import { tournament, world } from './zip175-world';

type W = Awaited<ReturnType<typeof ready>>;
const HOUR = 3600_000;
let toCheck: { app: { db: { raw: any } } } | null = null;
const SQL = ['integrity-checks.sql', 'integrity-checks-tournament.sql', 'integrity-checks-extension.sql'].flatMap((f) => {
  try {
    return [readFileSync(`scripts/${f}`, 'utf8')];
  } catch {
    return [];
  }
});

afterEach(() => {
  for (const sql of toCheck ? SQL : []) for (const [k, n] of Object.entries(toCheck!.app.db.raw.prepare(sql).get() as Record<string, number>)) if (!k.startsWith('info_')) expect(Number(n), k).toBe(0);
  toCheck = null;
});

async function ready(opts: { on?: boolean; players?: string[]; env?: Record<string, unknown> } = {}) {
  const w = await world({ players: opts.players, env: opts.env });
  toCheck = w;
  // Every request a millisecond apart, as on the real site (the harness's clock stands still).
  let t = w.app.now;
  Object.defineProperty(w.app, 'now', { get: () => (t += 1), set: (ms: number) => void (t = ms) });
  if (opts.on !== false) await w.on('credit-next-game');
  const db = w.app.db.raw;
  const g = w.games.map((x) => x.id);
  return {
    ...w,
    g,
    db,
    /** What a seat shows: "$3 paid=false" as [credit on it, paid, full amount]. */
    on1: (n: number, name: string) => {
      const c = (db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE session_id = ? AND player_id = ? AND kind = 'used' AND ended_at IS NULL AND COALESCE(reason, '') <> 'cash'").get(g[n], w.byName[name]) as { c: number }).c;
      const s = w.seat(g[n], name);
      return { credit: Number(c), status: s?.payment_status, amount: s?.payment_amount_cents ?? null };
    },
    drop: async (n: number, name: string) => {
      const r = await (await w.phone(name)).call('POST', `/api/sessions/${g[n]}/withdraw`, {});
      expect(r.status, r.text).toBe(200);
    },
    unmark: (n: number, name: string) => w.organizer.call('POST', `/api/admin/sessions/${g[n]}/payment`, { playerId: w.byName[name], paid: false }),
    cancel: async (n: number) => {
      const r = await w.organizer.call('POST', `/api/admin/sessions/${g[n]}/decision`, { decision: 'cancel', confirm: true, venueWaived: true });
      expect(r.status, r.text).toBe(200);
    },
    reopen: (n: number) => w.organizer.call('POST', `/api/admin/sessions/${g[n]}/reopen`, {}),
    placedRows: () => Number((db.prepare("SELECT COUNT(*) AS c FROM credit_ledger WHERE reason = 'placed'").get() as { c: number }).c),
    lines: () => (db.prepare("SELECT session_id, actor_label, details_json FROM admin_audit_log WHERE action = 'credit_used' AND details_json LIKE '%placed%' ORDER BY rowid").all() as any[]).map((r) => ({ ...r, d: JSON.parse(r.details_json) })),
  };
}
const PAID = { credit: 1400, status: 'paid', amount: 1400 };
const part = (cents: number) => ({ credit: cents, status: 'unpaid', amount: null });

describe('every way a player gets credit: it goes onto their soonest unpaid game', () => {
  it('drop out (Peter: joined the later game first, then dropped the one with $3 on it)', async () => {
    const w = await ready();
    await w.credit('Casey', 300);
    await w.join(w.g[0], 'Casey');
    expect(w.on1(0, 'Casey')).toEqual(part(300));
    await w.join(w.g[1], 'Casey');
    expect(w.on1(1, 'Casey')).toEqual(part(0));
    await w.drop(0, 'Casey');
    expect(w.on1(1, 'Casey')).toEqual(part(300));
    expect(w.pot('Casey')).toBe(0);
    // The card just shows the new amount: $11 due, no button.
    const card = (await (await w.phone('Casey')).call('GET', '/api/group')).data;
    expect(card.sessions.find((s: any) => s.id === w.g[1]).mine).toMatchObject({ creditCents: 300 });
    // History, the same kind of line as at I'm in.
    expect(w.lines()).toMatchObject([{ session_id: w.g[1], actor_label: 'Casey', d: { player: 'Casey', amountCents: 300, paidInFull: false, auto: true } }]);
  });
  it('drop first, then join: I’m in uses it, as it always did', async () => {
    const w = await ready();
    await w.credit('Casey', 300);
    await w.join(w.g[0], 'Casey');
    await w.drop(0, 'Casey');
    expect(w.pot('Casey')).toBe(300);
    await w.join(w.g[1], 'Casey');
    expect(w.on1(1, 'Casey')).toEqual(part(300));
    expect(w.placedRows()).toBe(0);
  });
  it('a paid game dropped: the whole price covers the next one, marked paid', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.markPaid(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    await w.drop(0, 'Casey');
    expect(w.on1(1, 'Casey')).toEqual(PAID);
    expect(w.seat(w.g[1], 'Casey').paid_at).toBeTruthy();
    expect(w.lines()[0].d).toMatchObject({ paidInFull: true, amountCents: 1400 });
  });
  it('taken off a game by the organizer', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.markPaid(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/roster`, { playerId: w.byName.Casey, action: 'withdraw' })).status).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(PAID);
  });
  it('a whole game canceled, many players: each one’s own credit on each one’s own next game', async () => {
    const more = ['Gale', 'Harper', 'Indy', 'Jules'];
    const w = await ready({ players: more });
    const all = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...more];
    await w.credit('Blair', 500);
    await w.join(w.g[0], ...all);
    for (const n of all.slice(1, 8)) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Blair', 'Casey', 'Devon', 'Gale', 'Jules');
    await w.join(w.g[2], 'Emery', 'Devon');
    await w.cancel(0);
    expect(w.on1(1, 'Blair')).toEqual(part(500));
    for (const n of ['Casey', 'Devon', 'Gale']) expect(w.on1(1, n), n).toEqual(PAID);
    expect(w.on1(2, 'Devon')).toEqual(part(0));
    expect(w.on1(2, 'Emery')).toEqual(PAID);
    // Paid nothing: gets nothing. In no other game: it waits in the pot.
    expect(w.on1(1, 'Jules')).toEqual(part(0));
    expect(w.pot('Harper')).toBe(1400);
    expect(w.lines()).toHaveLength(5);
  });
  it('a late drop whose spot is filled, and a late fee cleared by the organizer', async () => {
    for (const how of ['late-fee', 'cancel']) {
      const w = await ready();
      expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
      await w.join(w.g[0], 'Blair', 'Casey', 'Devon', 'Emery');
      await w.markPaid(w.g[0], 'Casey');
      await w.join(w.g[1], 'Casey');
      w.app.now = Date.parse(w.games[0].startsAt) - 2 * HOUR;
      await w.drop(0, 'Casey');
      expect(w.on1(1, 'Casey'), 'the late drop keeps the payment').toEqual(part(0));
      if (how === 'cancel') await w.cancel(0);
      else {
        const r = await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/late-fee`, { playerId: w.byName.Casey, why: 'choice' });
        expect(r.status, r.text).toBe(200);
      }
      expect(w.on1(1, 'Casey'), how).toEqual(PAID);
    }
  });
  it('Unmark: the credit on that game goes to the next one, never back on the same game', async () => {
    const w = await ready();
    await w.credit('Casey', 1400);
    await w.join(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    expect(w.on1(0, 'Casey')).toEqual(PAID);
    expect((await w.unmark(0, 'Casey')).status).toBe(200);
    expect(w.on1(0, 'Casey')).toEqual(part(0));
    expect(w.on1(1, 'Casey')).toEqual(PAID);
    // Taken off that one too: it does not bounce back to the first. It stays in the pot.
    expect((await w.unmark(1, 'Casey')).status).toBe(200);
    expect([w.on1(0, 'Casey'), w.on1(1, 'Casey')]).toEqual([part(0), part(0)]);
    expect(w.pot('Casey')).toBe(1400);
  });
  it('Finalize cheaper: the money back goes onto the next game', async () => {
    const w = await ready({ players: ['Gale'] });
    const six = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
    await w.join(w.g[0], ...six);
    for (const n of six) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey', 'Devon');
    const price = await w.finalize(w.g[0]);
    expect(price).toBeLessThan(1400);
    for (const n of ['Casey', 'Devon']) expect(w.on1(1, n)).toEqual(part(1400 - price));
    expect(w.pot('Blair')).toBe(1400 - price);
  });
  it('Finalize, did not play: the whole payment', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Blair', 'Casey', 'Devon', 'Emery');
    await w.markPaid(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    w.app.now = Date.parse(w.games[0].startsAt) + 3 * HOUR;
    const r = await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/finalize`, { played: ['Blair', 'Devon', 'Emery'].map((n) => w.byName[n]) });
    expect(r.status, r.text).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(PAID);
  });
  it('the clock’s own Auto finalize at noon', async () => {
    const w = await ready({ players: ['Gale'] });
    w.app.env.CRON_SECRET = 'a-made-up-clock-secret-for-the-tests-only';
    await w.on('auto-finalize');
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/court-status`, { status: 'booked' })).status).toBe(200);
    const six = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
    await w.join(w.g[0], ...six);
    for (const n of six) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey');
    w.app.now = Date.parse('2026-10-28T16:00:00Z');
    const r = await w.app.client().call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': 'a-made-up-clock-secret-for-the-tests-only' });
    expect(r.data).toMatchObject({ skipped: 'auto_finalized' });
    expect(w.on1(1, 'Casey').credit).toBeGreaterThan(0);
    expect(w.pot('Casey')).toBe(0);
  });
  it('after Finalize: an “I paid” the organizer confirms gives its extra back, and a Venmo payment of too much', async () => {
    const w = await ready({ players: ['Gale', 'Harper'] });
    await w.join(w.g[0], 'Blair', 'Casey', 'Devon', 'Emery', 'Gale', 'Harper');
    await w.join(w.g[1], 'Casey');
    await w.iPaid(w.g[0], 'Casey');
    const price = await w.finalize(w.g[0]);
    expect(w.on1(1, 'Casey')).toEqual(part(0));
    await w.markPaid(w.g[0], 'Casey');
    expect(w.on1(1, 'Casey')).toEqual(part(1400 - price));
    await w.send({ from: 'Devon Example', amount: '$14.00', who: 'Devon' });
    const [c] = await w.cards();
    await w.join(w.g[1], 'Devon');
    expect((await w.tap(c.id, 'apply')).status).toBe(200);
    expect(w.on1(1, 'Devon')).toEqual(part(1400 - price));
  });
  it('the game fixed after Finalize so it costs less (Reopen, Finalize again with more players)', async () => {
    const w = await ready({ players: ['Gale'] });
    const six = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
    await w.join(w.g[0], ...six);
    for (const n of six) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey');
    w.app.now = Date.parse(w.games[0].startsAt) + 3 * HOUR;
    const fin = (names: string[]) => w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/finalize`, { played: names.map((n) => w.byName[n]) });
    const first = (await fin(six.slice(0, 5))).data.priceCents;
    expect(w.on1(1, 'Casey')).toEqual(part(1400 - first));
    // The credit sits on the next game now, and Reopen still works: it comes off there first.
    const r = await w.reopen(0);
    expect(r.status, r.text).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(part(0));
    expect(w.pot('Casey')).toBe(0);
    const second = (await fin(six)).data.priceCents;
    expect(second).toBeLessThan(first);
    expect(w.on1(1, 'Casey')).toEqual(part(1400 - second));
  });
  it('a guest taken off a paid sign-up', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.guest(w.g[0], 'Casey', 'Sam');
    await w.markPaid(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/guest/remove`, { playerId: w.byName.Casey })).status).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(PAID);
    expect(w.on1(0, 'Casey')).toMatchObject({ status: 'paid', amount: 1400 });
  });
  it('credit the organizer adds by hand: the answer and History say what is left in the pot', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    const r = await w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Balls', seen: 0 });
    expect(r.status, r.text).toBe(200);
    expect(w.on1(0, 'Casey')).toEqual(part(500));
    expect(w.pot('Casey')).toBe(0);
    expect(r.data.balanceCents).toBe(0);
  });
  it('a cash out taken back by the player, or answered “Not now” by the organizer', async () => {
    const w = await ready();
    const casey = await w.phone('Casey');
    const ask = async () => {
      const r = await casey.call('POST', '/api/me/refund-request', { cents: 600 });
      expect(r.status, r.text).toBe(200);
      return (await casey.call('GET', '/api/group')).data.credit.pending.id as string;
    };
    await w.credit('Casey', 600);
    await ask();
    await w.join(w.g[0], 'Casey');
    expect(w.on1(0, 'Casey'), 'held for the cash out').toEqual(part(0));
    expect((await casey.call('POST', '/api/me/refund-request/cancel', {})).status).toBe(200);
    expect(w.on1(0, 'Casey')).toEqual(part(600));

    await w.credit('Devon', 600);
    const devon = await w.phone('Devon');
    expect((await devon.call('POST', '/api/me/refund-request', { cents: 600 })).status).toBe(200);
    const id = (await devon.call('GET', '/api/group')).data.credit.pending.id;
    await w.join(w.g[0], 'Devon');
    expect((await w.organizer.call('POST', `/api/admin/refund-requests/${id}`, { action: 'not_now' })).status).toBe(200);
    expect(w.on1(0, 'Devon')).toEqual(part(600));
  });
  it('“Refund credit balance” undone; a “Mark refunded” undone goes back to waiting, so it is not used', async () => {
    const w = await ready();
    await w.credit('Casey', 700);
    const refund = (action: string) => w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-refund`, { refunded: action === 'refund', cents: 700 });
    const a = await refund('refund');
    expect(a.status, a.text).toBe(200);
    await w.join(w.g[0], 'Casey');
    const b = await refund('undo');
    expect(b.status, b.text).toBe(200);
    expect(w.on1(0, 'Casey')).toEqual(part(700));

    await w.credit('Devon', 600);
    const devon = await w.phone('Devon');
    await devon.call('POST', '/api/me/refund-request', { cents: 600 });
    const id = (await devon.call('GET', '/api/group')).data.credit.pending.id;
    expect((await w.organizer.call('POST', `/api/admin/refund-requests/${id}`, { action: 'refunded', cents: 600 })).status).toBe(200);
    await w.join(w.g[0], 'Devon');
    expect((await w.organizer.call('POST', `/api/admin/refund-requests/${id}`, { action: 'undo' })).status).toBe(200);
    expect(w.on1(0, 'Devon')).toEqual(part(0));
    expect((await devon.call('GET', '/api/group')).data.credit.pending.cents).toBe(600);
  });
  it('a tournament ticket’s money back: backing out, and the tournament canceled', async () => {
    for (const how of ['back-out', 'cancel']) {
      const w = await ready();
      const t = await tournament(w, ['Blair', 'Casey', 'Devon', 'Emery']);
      await w.credit('Casey', 1600);
      expect((await t.lock('Casey')).status).toBe(200);
      expect(t.ticket('Casey')).toMatchObject({ credit_cents: 1600 });
      await w.join(w.g[0], 'Casey');
      await w.join(w.g[1], 'Casey');
      const r = how === 'cancel' ? await w.organizer.call('POST', `/api/admin/tournament/${t.tid}/cancel`, {}) : await (await w.phone('Casey')).call('POST', '/api/tournament/back-out', { tournamentId: t.tid, backCents: 1600 });
      expect(r.status, r.text).toBe(200);
      expect(w.on1(0, 'Casey'), how).toEqual(PAID);
      expect(w.on1(1, 'Casey'), how).toEqual(part(200));
    }
  });
  it('a tournament prize (Locked doubles)', async () => {
    const ctx = await tourWorld(8, {});
    toCheck = ctx;
    await draftAndPublish(ctx);
    ctx.app.now = START_MS + 90 * 60_000;
    await playPools(ctx, (a: number, b: number) => Math.min(a, b));
    const d = (await adminTour(ctx)).day;
    await setWinner(ctx, d.games.find((g: any) => g.stage === 'third').num, 3);
    await setWinner(ctx, d.games.find((g: any) => g.stage === 'final').num, 1);
    const winner = await playerOfSeat(ctx, 1, 0);
    expect((await ctx.organizer.call('PUT', '/api/admin/credit-next-game-switch', { on: true })).status).toBe(200);
    const next = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.sessions.find((s: any) => Date.parse(s.startsAt) > ctx.app.now && !s.state.flags.canceled);
    const phone = await playerPhone(ctx, winner);
    expect((await phone.call('POST', `/api/sessions/${next.id}/join`, {})).status).toBe(200);
    const paid = () => (ctx.app.db.raw.prepare('SELECT payment_status FROM session_players WHERE session_id = ? AND player_id = ?').get(next.id, ctx.byName[winner]) as { payment_status: string }).payment_status;
    expect(paid()).toBe('unpaid');
    expect((await awards(ctx, { action: 'end', seen: (await adminTour(ctx)).end.seen })).status).toBe(200);
    expect(paid()).toBe('paid');
  });
  it('an Americano prize: on the game at the tap, but the winner’s own screen says nothing until the reveal is over', async () => {
    const ctx = await tourWorld(9, { format: 'americano' });
    toCheck = ctx;
    ctx.app.now = START_MS + 60_000;
    for (let guard = 0; guard < 40; guard++) {
      const open = (await adminTour(ctx)).rounds.games.filter((g: any) => g.status === 'playing');
      if (!open.length) break;
      for (const g of open) {
        const who = g.a.names[0];
        const key = (await tourGroup(ctx, who)).tournament.day.rounds.find((x: any) => x.num === g.num).key;
        const r = await (await playerPhone(ctx, who)).call('POST', '/api/tournament/game', { tournamentId: ctx.tid, action: 'score', num: g.num, key, mine: 11, theirs: 4 + (g.num % 6) });
        expect(r.status, r.text).toBe(200);
      }
    }
    const end = (await adminTour(ctx)).end;
    const winner = end.first.name as string;
    expect((await ctx.organizer.call('PUT', '/api/admin/credit-next-game-switch', { on: true })).status).toBe(200);
    const next = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.sessions.find((s: any) => Date.parse(s.startsAt) > ctx.app.now && !s.state.flags.canceled);
    expect((await (await playerPhone(ctx, winner)).call('POST', `/api/sessions/${next.id}/join`, {})).status).toBe(200);
    // What the winner's phone reads about money: this game's own seat, the credit chip and its history.
    const screen = async () => {
      const g = await tourGroup(ctx, winner);
      return JSON.stringify([g.sessions.find((s: any) => s.id === next.id).mine, g.credit]);
    };
    ctx.app.now += 60_000;
    const before = await screen();
    const tap = ctx.app.now;
    expect((await awards(ctx, { action: 'end', seen: end.seen })).status).toBe(200);
    expect((ctx.app.db.raw.prepare('SELECT payment_status FROM session_players WHERE session_id = ? AND player_id = ?').get(next.id, ctx.byName[winner]) as { payment_status: string }).payment_status).toBe('paid');
    ctx.app.now = tap + 5_000;
    expect(await screen()).toBe(before);
    ctx.app.now = tap + REVEAL_OVER_HOLD_MS;
    const after = await screen();
    expect(after).not.toBe(before);
    expect(after).toContain('"paymentStatus":"paid"');
  });
});

describe('the rules', () => {
  it('what is left goes to the game after, and the rest stays in the pot', async () => {
    const w = await ready();
    await w.join(w.g[1], 'Casey');
    await w.join(w.g[0], 'Casey');
    await w.credit('Casey', 1700);
    expect(w.on1(0, 'Casey')).toEqual(PAID);
    expect(w.on1(1, 'Casey')).toEqual(part(300));
    await w.credit('Casey', 1500);
    expect(w.on1(1, 'Casey')).toEqual(PAID);
    expect(w.pot('Casey')).toBe(400);
  });
  it('a game with part credit on it is topped up, and marked paid once it is covered', async () => {
    const w = await ready();
    await w.credit('Casey', 300);
    await w.join(w.g[0], 'Casey');
    await w.credit('Casey', 500);
    expect(w.on1(0, 'Casey')).toEqual(part(800));
    await w.credit('Casey', 600);
    expect(w.on1(0, 'Casey')).toEqual(PAID);
    expect(w.pot('Casey')).toBe(0);
    await w.drop(0, 'Casey');
    expect(w.pot('Casey')).toBe(1400);
  });
  it('a sign-up with a guest is two shares', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.guest(w.g[0], 'Casey', 'Sam');
    await w.credit('Casey', 1400);
    expect(w.on1(0, 'Casey')).toEqual(part(1400));
    await w.credit('Casey', 1500);
    expect(w.on1(0, 'Casey')).toEqual({ credit: 2800, status: 'paid', amount: 2800 });
    expect(w.pot('Casey')).toBe(100);
  });
  it('money held for a cash out is never used', async () => {
    const w = await ready();
    await w.credit('Casey', 1000);
    expect((await (await w.phone('Casey')).call('POST', '/api/me/refund-request', { cents: 1000 })).status).toBe(200);
    await w.join(w.g[0], 'Casey');
    await w.credit('Casey', 300);
    expect(w.on1(0, 'Casey')).toEqual(part(300));
    expect(w.pot('Casey')).toBe(1000);
  });
  it('an “I paid” waiting is left alone: the credit goes past it', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    await w.iPaid(w.g[0], 'Casey');
    await w.credit('Casey', 500);
    expect(w.on1(0, 'Casey')).toMatchObject({ credit: 0, status: 'paid' });
    expect(w.seat(w.g[0], 'Casey').self_paid_at).toBeTruthy();
    expect(w.on1(1, 'Casey')).toEqual(part(500));
  });
  it('Undo is kept: that credit stays free, and new credit skips that game until they join it again', async () => {
    const w = await ready();
    await w.credit('Casey', 1400);
    await w.join(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    const casey = await w.phone('Casey');
    const undo = async (n: number) => {
      const r = await casey.call('POST', `/api/sessions/${w.g[n]}/undo-credit`, {});
      expect(r.status, r.text).toBe(200);
    };
    const now = () => [w.on1(0, 'Casey'), w.on1(1, 'Casey'), w.pot('Casey')];
    await undo(0);
    expect(now()).toEqual([part(0), part(0), 1400]);
    await w.credit('Casey', 1500);
    expect(now()).toEqual([part(0), PAID, 1500]);
    // Undo works on credit this step put there too, and is kept there as well.
    await undo(1);
    await w.credit('Casey', 100);
    expect(now()).toEqual([part(0), part(0), 3000]);
    // Out and in again is a fresh start: I'm in uses it.
    await w.drop(0, 'Casey');
    await w.join(w.g[0], 'Casey');
    expect(now()).toEqual([PAID, part(0), 1600]);
  });
  it('credit already sitting in the pot stays there: only what is new moves', async () => {
    const w = await ready({ on: false });
    await w.join(w.g[0], 'Casey');
    await w.credit('Casey', 400);
    expect(w.pot('Casey')).toBe(400);
    await w.on('credit-next-game');
    expect(w.pot('Casey')).toBe(400);
    await w.credit('Casey', 100);
    expect(w.on1(0, 'Casey')).toEqual(part(100));
    expect(w.pot('Casey')).toBe(400);
  });
  it('a double tap, and two phones at once, spend nothing twice', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.markPaid(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    await w.join(w.g[2], 'Casey');
    const casey = await w.phone('Casey');
    await Promise.all([1, 2, 3].map(() => casey.call('POST', `/api/sessions/${w.g[0]}/withdraw`, {})));
    await casey.call('POST', `/api/sessions/${w.g[0]}/withdraw`, {});
    expect([w.on1(1, 'Casey'), w.on1(2, 'Casey'), w.pot('Casey')]).toEqual([PAID, part(0), 0]);
    expect(w.placedRows()).toBe(1);
    const add = () => w.organizer.call('POST', `/api/admin/players/${w.byName.Devon}/credit-adjust`, { direction: 'add', cents: 500, reason: 'x', seen: 0 });
    await w.join(w.g[1], 'Devon');
    // The pot is $0 again after the first one (it went onto the game): the second tap still adds nothing.
    expect((await Promise.all([add(), add()])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await add()).status).toBe(409);
    expect([w.on1(1, 'Devon'), w.pot('Devon')]).toEqual([part(500), 0]);
    // A slow retry of the same tap (it says the newest entry its screen knew: none) minutes later: still nothing.
    const now = (seenLast: string) => w.organizer.call('POST', `/api/admin/players/${w.byName.Devon}/credit-adjust`, { direction: 'add', cents: 500, reason: 'x', seen: 0, seenLast });
    w.app.now += 30 * 60_000;
    expect((await now('')).status).toBe(409);
    // Meant to: the same again from a screen that shows the first one.
    const last = (await w.dash()).creditLedger.find((l: any) => l.playerId === w.byName.Devon).entries.reduce((m: string, e: any) => (e.at > m ? e.at : m), '');
    expect((await now(last)).status).toBe(200);
    expect(w.on1(1, 'Devon')).toEqual(part(1000));
  });
  it('never the organizer, a canceled or finished game, or a game they are out of', async () => {
    const w = await ready();
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/me`, { in: true })).status).toBe(200);
    await w.join(w.g[0], 'Casey');
    await w.join(w.g[1], 'Casey');
    await w.join(w.g[2], 'Casey');
    await w.cancel(0);
    await w.drop(1, 'Casey');
    await w.credit('Casey', 300);
    expect([0, 1, 2].map((i) => w.on1(i, 'Casey').credit)).toEqual([0, 0, 300]);
    w.app.now = Date.parse(w.games[2].startsAt) + 5 * HOUR;
    await w.credit('Casey', 200);
    expect(w.on1(2, 'Casey').credit).toBe(300);
    expect(w.pot('Casey')).toBe(200);
    expect(Number((w.db.prepare('SELECT COUNT(*) AS c FROM credit_ledger WHERE player_id = ?').get(w.byName.Alex) as any).c)).toBe(0);
  });
  it('games before tournaments: a sign-up holds nothing back, tickets get nothing by themselves, Lock in uses what is left', async () => {
    const w = await ready();
    const t = await tournament(w, ['Blair', 'Casey', 'Devon', 'Emery']);
    await w.join(w.g[0], 'Casey');
    await w.credit('Casey', 2000);
    expect(w.on1(0, 'Casey')).toEqual(PAID);
    expect(t.ticket('Casey')?.credit_cents ?? 0).toBe(0);
    expect(w.pot('Casey')).toBe(600);
    expect((await t.lock('Casey')).status).toBe(200);
    expect(t.ticket('Casey')).toMatchObject({ credit_cents: 600 });
    await w.credit('Casey', 500);
    expect(t.ticket('Casey')).toMatchObject({ credit_cents: 600 });
    expect(w.pot('Casey')).toBe(500);
  });
  it('Unmark after Finalize still works when its money back moved on, and is still refused once the player spent it themselves', async () => {
    const w = await ready({ players: ['Gale'] });
    const six = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
    await w.join(w.g[0], ...six);
    for (const n of six) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey');
    await w.finalize(w.g[0]);
    expect(w.on1(1, 'Casey').credit).toBeGreaterThan(0);
    const r = await w.unmark(0, 'Casey');
    expect(r.status, r.text).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(part(0));
    expect(w.pot('Casey')).toBe(0);
    // Devon used theirs by joining: refused, and nothing of anyone's moves.
    await w.join(w.g[1], 'Devon');
    const before = w.on1(1, 'Devon');
    expect(before.credit).toBeGreaterThan(0);
    expect((await w.unmark(0, 'Devon')).status).toBe(409);
    expect(w.on1(1, 'Devon')).toEqual(before);
  });
  it('Reopen: all or nothing. One player spent theirs, so nobody’s credit comes off a game', async () => {
    const w = await ready({ players: ['Gale'] });
    const six = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
    await w.join(w.g[0], ...six);
    for (const n of six) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey');
    await w.finalize(w.g[0]);
    await w.join(w.g[1], 'Devon');
    const before = [w.on1(1, 'Casey'), w.on1(1, 'Devon')];
    expect((await w.reopen(0)).status).toBe(409);
    expect([w.on1(1, 'Casey'), w.on1(1, 'Devon')]).toEqual(before);
  });
});

/** Six play game 0, all paid, and it finalizes cheaper: each gets `back` as credit. */
async function finalized(w: W, next: string[] = ['Casey']) {
  await w.join(w.g[0], ...SIX);
  for (const n of SIX) if (w.seat(w.g[0], n).payment_status !== 'paid') await w.markPaid(w.g[0], n);
  if (next.length) await w.join(w.g[1], ...next);
  return 1400 - (await w.finalize(w.g[0]));
}
const SIX = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'];
const reads = (w: W, n: number, name: string) => {
  const cash = Number((w.db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE session_id = ? AND player_id = ? AND kind = 'used' AND reason = 'cash' AND ended_at IS NULL").get(w.g[n], w.byName[name]) as { c: number }).c);
  return { ...w.on1(n, name), cash };
};

describe('credit that moved on, and the organizer fixing the game it came from (review)', () => {
  it('a seat with cash held on it takes only what it still owes', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    await w.markPaid(w.g[0], 'Casey');
    await w.guest(w.g[0], 'Casey', 'Sam');
    await w.join(w.g[1], 'Casey');
    expect(reads(w, 0, 'Casey')).toEqual({ ...part(0), cash: 1400 });
    await w.credit('Casey', 2000);
    expect(reads(w, 0, 'Casey')).toEqual({ credit: 1400, status: 'paid', amount: 2800, cash: 1400 });
    expect(w.on1(1, 'Casey')).toEqual(part(600));
  });
  it('Unmark never takes the credit it needs off the seat being unmarked: no money appears', async () => {
    const w = await ready();
    await w.join(w.g[1], 'Casey');
    await w.guest(w.g[1], 'Casey', 'Sam');
    await w.credit('Casey', 1400);
    await w.markPaid(w.g[1], 'Casey');
    await w.join(w.g[0], 'Casey');
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[1]}/guest/remove`, { playerId: w.byName.Casey })).status).toBe(200);
    expect(w.on1(0, 'Casey')).toEqual(PAID);
    const r = await w.unmark(1, 'Casey');
    expect(r.status, r.text).toBe(200);
    // $14 of credit is all Casey ever had besides the cash the Unmark says never came.
    expect(w.pot('Casey') + w.on1(0, 'Casey').credit + w.on1(1, 'Casey').credit).toBe(1400);
  });
  it('Reopen and Unmark work after the player paid the rest of the next game: their cash stays on it, and the redo pays it again', async () => {
    for (const how of ['reopen', 'unmark']) {
      const w = await ready({ players: ['Gale'] });
      const back = await finalized(w);
      await w.markPaid(w.g[1], 'Casey');
      expect(reads(w, 1, 'Casey')).toEqual({ credit: back, status: 'paid', amount: 1400, cash: 0 });
      const r = how === 'reopen' ? await w.reopen(0) : await w.unmark(0, 'Casey');
      expect(r.status, r.text).toBe(200);
      expect(reads(w, 1, 'Casey')).toEqual({ ...part(0), cash: 1400 - back });
      expect(w.pot('Casey')).toBe(0);
      if (how === 'unmark') continue;
      await w.finalize(w.g[0]);
      expect(reads(w, 1, 'Casey')).toEqual({ credit: back, status: 'paid', amount: 1400, cash: 1400 - back });
    }
  });
  it('Unmark counts credit that sits on the seat itself: not refused as “already used”', async () => {
    const w = await ready({ players: ['Gale'] });
    await w.join(w.g[0], ...SIX);
    for (const n of SIX) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Casey');
    await w.guest(w.g[1], 'Casey', 'Sam');
    const back = 1400 - (await w.finalize(w.g[0]));
    await w.markPaid(w.g[1], 'Casey');
    expect(reads(w, 1, 'Casey')).toEqual({ credit: back, status: 'paid', amount: 2800, cash: 0 });
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[1]}/guest/remove`, { playerId: w.byName.Casey })).status).toBe(200);
    expect((await w.reopen(0)).status).toBe(200);
    expect(w.pot('Casey')).toBe(1400 - back);
    const r = await w.unmark(1, 'Casey');
    expect(r.status, r.text).toBe(200);
    // The cash never came and the Reopen took the credit: nothing is left anywhere.
    expect([w.pot('Casey'), w.on1(1, 'Casey')]).toEqual([0, part(0)]);
  });
  it('on a finalized game the seat’s own credit is left alone: the Unmark is refused as before, nothing gets stuck', async () => {
    const w = await ready({ players: ['Gale', 'Harper'] });
    await w.join(w.g[0], ...SIX);
    await w.markPaid(w.g[0], 'Casey');
    await w.guest(w.g[0], 'Casey', 'Sam');
    await w.credit('Casey', 500);
    await w.markPaid(w.g[0], 'Casey');
    expect(reads(w, 0, 'Casey')).toEqual({ credit: 500, status: 'paid', amount: 2800, cash: 1400 });
    await w.finalize(w.g[0]);
    const pot = w.pot('Casey');
    expect(pot).toBeGreaterThan(500);
    expect((await w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-adjust`, { direction: 'remove', cents: 500, reason: 'x', seen: pot })).status).toBe(200);
    const before = reads(w, 0, 'Casey');
    expect((await w.unmark(0, 'Casey')).status).toBe(409);
    expect([reads(w, 0, 'Casey'), w.pot('Casey')]).toEqual([before, pot - 500]);
  });
  it('a Reopen never takes credit off a game already played: it is refused, as when the player used it', async () => {
    const w = await ready({ players: ['Gale'] });
    await finalized(w);
    await w.markPaid(w.g[1], 'Casey');
    w.app.now = Date.parse(w.games[1].startsAt) + 3 * HOUR;
    const before = reads(w, 1, 'Casey');
    expect((await w.reopen(0)).status).toBe(409);
    expect([reads(w, 1, 'Casey'), w.pot('Casey')]).toEqual([before, 0]);
  });
  it('an “I paid” waiting on the next game is not touched: Reopen says so until it is answered', async () => {
    const w = await ready({ players: ['Gale'] });
    await finalized(w);
    await w.iPaid(w.g[1], 'Casey');
    const before = reads(w, 1, 'Casey');
    expect((await w.reopen(0)).status).toBe(409);
    expect(reads(w, 1, 'Casey')).toEqual(before);
    await w.markPaid(w.g[1], 'Casey');
    expect((await w.reopen(0)).status).toBe(200);
  });
  it('Unmark of a game paid with credit: what comes back goes onto the soonest next game, also when that game’s credit was just taken for it', async () => {
    const w = await ready({ players: ['Gale'] });
    await w.credit('Casey', 1400);
    await finalized(w);
    await w.join(w.g[2], 'Casey');
    expect(w.on1(1, 'Casey').credit).toBeGreaterThan(0);
    expect((await w.unmark(0, 'Casey')).status).toBe(200);
    expect([w.on1(1, 'Casey'), w.on1(2, 'Casey'), w.pot('Casey')]).toEqual([PAID, part(0), 0]);
  });
  it('Reopen takes only what it needs: the rest of a bigger entry stays on the game', async () => {
    const w = await ready({ players: ['Gale'] });
    const back = await finalized(w);
    await w.credit('Casey', 1400 - back);
    expect(w.on1(1, 'Casey')).toEqual(PAID);
    expect((await w.reopen(0)).status).toBe(200);
    expect(w.on1(1, 'Casey')).toEqual(part(1400 - back));
    expect(w.pot('Casey')).toBe(0);
  });
  it('extra time money handed back that moved on: the Unmark it came with still works', async () => {
    const w = await ready();
    await w.on('extended-time');
    const four = ['Blair', 'Casey', 'Devon'];
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/me`, { in: true })).status).toBe(200);
    await w.join(w.g[0], ...four);
    for (const n of four) await w.markPaid(w.g[0], n);
    await w.join(w.g[1], 'Blair');
    w.app.now = Date.parse(w.games[0].startsAt) + 3 * HOUR;
    const fin = (extraMinutes: number) => w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/finalize`, { played: ['Alex', ...four].map((n) => w.byName[n]), extraMinutes });
    expect((await fin(30)).data.extension.shareCents).toBe(300);
    const pay = await w.organizer.call('POST', `/api/admin/sessions/${w.g[1]}/payment`, { playerId: w.byName.Blair, paid: true, extCents: 300 });
    expect(pay.status, pay.text).toBe(200);
    await w.join(w.g[2], 'Blair');
    expect((await w.reopen(0)).status).toBe(200);
    expect((await fin(0)).status).toBe(200);
    expect(w.on1(2, 'Blair')).toEqual(part(300));
    const r = await w.unmark(1, 'Blair');
    expect(r.status, r.text).toBe(200);
    expect(w.on1(2, 'Blair').credit + w.pot('Blair')).toBe(0);
  });
  it('random play with guests, held cash, Unmark and Reopen: no cent appears or disappears', async () => {
    const seeds = Number(process.env.WALKS ?? 10);
    const from = Number(process.env.WALK_FROM ?? 1);
    let moved = 0;
    for (let seed = from; seed < from + seeds; seed++) {
      let a = seed * 7919;
      const rnd = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), a | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
      const w = await ready({ on: process.env.WALK_OFF ? false : true, players: ['Gale'] });
      const cash = new Map<string, number>();
      const log: string[] = [];
      /** Everything the group holds of one player: the pot, and what sits on each seat. */
      const value = (name: string) => {
        let sum = w.pot(name);
        for (let n = 0; n < 4; n++) {
          const s = w.seat(w.g[n], name);
          if (!s) continue;
          const x = reads(w, n, name);
          const back = Number((w.db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE session_id = ? AND player_id = ? AND kind = 'kept' AND reason = 'finalized' AND ended_at IS NULL").get(w.g[n], w.byName[name]) as { c: number }).c);
          sum += s.payment_status === 'paid' ? (s.refunded_at ? 0 : s.payment_amount_cents - back) : x.credit + x.cash;
        }
        return sum;
      };
      // A full, paid first game, and everyone in the next two: Finalize has money to give back and somewhere for it to go.
      await w.join(w.g[0], ...SIX);
      for (const n of SIX)
        if (rnd() < 0.8) {
          await w.markPaid(w.g[0], n);
          cash.set(`0:${n}`, 1400);
        }
      for (const n of SIX) for (const g of [1, 2]) if (rnd() < 0.8) await w.join(w.g[g], n);
      const held = new Map(SIX.map((n) => [n, value(n)]));
      const fixes = ['finalize', 'finalize', 'reopen', 'reopen', 'unmark', 'mark', 'mark', 'credit', 'unguest'] as const;
      let fixing = false;
      const before: Record<number, [string, number][]> = {};
      for (let i = 0; i < 45; i++) {
        const n = Math.floor(rnd() * (fixing ? 3 : 4));
        const who = pick(['Casey', 'Casey', 'Devon', 'Blair']);
        // Half of the time a tap follows up on a finalized game (the fixes).
        const kind = fixing && rnd() < 0.5 ? pick(fixes) : pick(['join', 'join', 'join', 'drop', 'guest', 'guest', 'unguest', 'mark', 'mark', 'mark', 'unmark', 'unmark', 'credit', 'credit', 'finalize', 'reopen', 'reopen', 'undo', 'use'] as const);
        const key = `${n}:${who}`;
        const seatPay = () => {
          const s = w.seat(w.g[n], who);
          return s?.payment_status === 'paid' && !s.refunded_at ? s.payment_amount_cents : null;
        };
        const post = (path: string, body: unknown) => w.organizer.call('POST', path, body);
        const mine = async (path: string) => (await w.phone(who)).call('POST', `/api/sessions/${w.g[n]}/${path}`, {});
        const v0 = value(who);
        let r: { status: number; text: string };
        let want = v0;
        if (kind === 'join') r = await mine('join');
        else if (kind === 'drop') r = await mine('withdraw');
        else if (kind === 'undo') r = await mine('undo-credit');
        else if (kind === 'use') r = await mine('use-credit');
        else if (kind === 'guest') r = await post(`/api/admin/sessions/${w.g[n]}/guest`, { playerId: w.byName[who], name: 'Sam' });
        else if (kind === 'unguest') {
          r = await post(`/api/admin/sessions/${w.g[n]}/guest/remove`, { playerId: w.byName[who] });
          // The guest gone again: the cash that was held toward the bigger price is the seat's payment again.
          const x = reads(w, n, who);
          const again = (seatPay() ?? 0) - x.credit - x.cash;
          if (r.status === 200 && !cash.has(key) && again > 0) cash.set(key, again);
        } else if (kind === 'credit') {
          const c = pick([300, 500, 1400, 2000]);
          r = await post(`/api/admin/players/${w.byName[who]}/credit-adjust`, { direction: 'add', cents: c, reason: `r${i}`, seen: w.pot(who) });
          if (r.status === 200) want += c;
        } else if (kind === 'finalize') {
          const at = Date.parse(w.games[n].startsAt) + 3 * HOUR;
          if (n > 1) continue;
          if (w.app.now < at) w.app.now = at;
          fixing = true;
          const was = [...cash].filter(([k]) => k.startsWith(`${n}:`));
          const inGame = SIX.filter((x) => w.seat(w.g[n], x)?.status === 'confirmed');
          r = await post(`/api/admin/sessions/${w.g[n]}/finalize`, { played: inGame.filter(() => rnd() < 0.9).map((x) => w.byName[x]) });
          if (r.status === 200) before[n] = was;
        } else if (kind === 'reopen') {
          r = await w.reopen(n);
          // A player marked as not there got their payment back at Finalize; the Reopen puts it back on the seat.
          if (r.status === 200) for (const [k, c] of before[n] ?? []) if (w.seat(w.g[n], k.slice(2))?.payment_status === 'paid' && !cash.has(k)) cash.set(k, c);
        }
        else if (kind === 'mark') {
          const was = seatPay();
          const x = reads(w, n, who);
          r = await post(`/api/admin/sessions/${w.g[n]}/payment`, { playerId: w.byName[who], paid: true });
          const is = seatPay();
          if (r.status === 200 && was === null && is !== null) {
            const c = is - x.credit - x.cash;
            cash.set(key, c);
            want += c;
          }
        } else {
          const was = seatPay();
          const undone = () =>
            Number((w.db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger WHERE session_id = ? AND player_id = ? AND kind = 'kept' AND ended_reason = 'undone' AND reason = 'dropped'").get(w.g[n], w.byName[who]) as { c: number }).c);
          const undone0 = undone();
          r = await w.unmark(n, who);
          // The latest cash is gone, also when what is left on the seat (cash held from before, credit) covers it again.
          if (r.status === 200 && was !== null && r.text.includes('"changed":true')) {
            // As before Zip 208 (the switch off does the same): with no latest cash on the seat, what came back from it when a guest
            // was removed is taken back whole, also when it was cash from an earlier payment.
            want -= cash.get(key) ?? undone() - undone0;
            cash.delete(key);
          }
        }
        log.push(`${i} ${kind} ${key} ${r.status}`);
        const why = () => `seed ${seed}\n${log.join('\n')}`;
        expect(value(who), why()).toBe(want);
        for (const x of SIX) {
          if (x === who) held.set(x, value(x));
          expect(value(x), `${x}: ${why()}`).toBe(held.get(x));
          for (let g = 0; g < 4; g++) {
            const s = w.seat(w.g[g], x);
            if (s?.payment_status !== 'paid' || s.refunded_at) cash.delete(`${g}:${x}`);
          }
          expect(w.pot(x), why()).toBeGreaterThanOrEqual(0);
          // No seat of a game still open takes more than its price.
          for (let g = 0; g < 4; g++) {
            const s = w.seat(w.g[g], x);
            if (s?.status !== 'confirmed' || s.self_paid_at || (w.db.prepare('SELECT finalized_at AS f FROM sessions WHERE id = ?').get(w.g[g]) as { f: string | null }).f) continue;
            const c = reads(w, g, x);
            const price = 1400 * (1 + String(s.guest_name ?? '').split(/[&,+]| and /).filter((q) => q.trim() && s.guest_status).length);
            expect(c.credit + c.cash, `${x} in game ${g}, price ${price}: ${why()}`).toBeLessThanOrEqual(price);
            if (s.payment_status === 'unpaid') expect(c.credit + c.cash, `${x} covered but unpaid: ${why()}`).toBeLessThan(price);
          }
        }
      }
      for (const [k, c] of Object.entries(w.db.prepare(SQL[0]).get() as Record<string, number>)) if (!k.startsWith('info_')) expect(Number(c), `${k} seed ${seed}\n${log.join('\n')}`).toBe(0);
      moved += w.placedRows();
    }
    toCheck = null;
    if (!process.env.WALK_OFF) expect(moved).toBeGreaterThan(seeds);
  }, 300_000);
});

describe('the switch', () => {
  it('off: credit waits in the pot, as before; the kill switch beats the row; the row shows on the dashboard', async () => {
    for (const w of [await ready({ on: false }), await ready({ env: { CREDIT_NEXT_GAME: 'off' } })] as W[]) {
      await w.credit('Casey', 300);
      await w.join(w.g[0], 'Casey');
      await w.join(w.g[1], 'Casey');
      await w.drop(0, 'Casey');
      expect(w.on1(1, 'Casey')).toEqual(part(0));
      expect(w.pot('Casey')).toBe(300);
      expect(w.placedRows()).toBe(0);
    }
    const w = await ready({ on: false });
    expect((await w.dash()).creditNextGameForAll).toBeUndefined();
    await w.on('credit-next-game');
    expect((await w.dash()).creditNextGameForAll).toBe(true);
    await w.on('credit-next-game', false);
    expect((await w.dash()).creditNextGameForAll).toBeUndefined();
    const say = (action: string) => activityText({ action, details: {}, actorLabel: 'organizer' } as any, 'America/Detroit', 'Alex');
    expect(say('credit_next_game_on')).toContain('“Credit to next game” on');
  });
  it('which statements wake the step', () => {
    expect(raisesCredit("INSERT INTO credit_ledger (kind) VALUES (?, 'used', ?)")).toBe(false);
    expect(raisesCredit("INSERT INTO credit_ledger (kind) SELECT ?1, 'kept', ?2")).toBe(true);
    expect(raisesCredit('INSERT INTO credit_ledger (kind) VALUES (?, ?, ?)')).toBe(true);
    expect(raisesCredit("UPDATE credit_ledger SET ended_at = ?")).toBe(true);
    expect(raisesCredit("UPDATE refund_requests SET status = 'canceled'")).toBe(true);
    expect(raisesCredit('UPDATE sessions SET status = 1')).toBe(false);
  });
  it('the price in the step is the site’s own up-front price, for every length and switch', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Casey');
    const start = Date.parse(w.games[0].startsAt);
    const group = () => w.db.prepare('SELECT * FROM groups').get() as any;
    let n = 0;
    for (const settings of ['{}', '{"pricePerPlayerCents":1600}', '{"pricePerPlayerCents":1249.6}', '{"pricePerPlayerCents":99999}', '{"pricePerPlayerCents":"x"}'])
      for (const short of [false, true])
        for (const long of [false, true])
          for (const minutes of [60, 90, 119, 120, 150, 180, 210]) {
            w.db.prepare('UPDATE groups SET settings_json = ?').run(settings);
            w.db.prepare('UPDATE sessions SET ends_at = ? WHERE id = ?').run(new Date(start + minutes * 60_000).toISOString(), w.g[0]);
            w.db.exec("DELETE FROM task_log WHERE task IN ('short_games_on', 'booking_hours_on'); DELETE FROM credit_ledger; UPDATE session_players SET payment_status = 'unpaid', payment_amount_cents = NULL, paid_at = NULL");
            for (const t of [short && 'short_games_on', long && 'booking_hours_on']) if (t) w.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', '2026-10-01')").run(t, group().id, t);
            const now = new Date(w.app.now).toISOString();
            w.db.prepare("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, created_at, reason) VALUES ('k', ?, ?, 'kept', 50000, ?, 'adjusted:x')").run(group().id, w.byName.Casey, now);
            await w.app.db.batch(nextGameStatements(w.app.db, { nowIso: now, shortGames: true, longGames: true, guests: true }));
            const s = w.db.prepare('SELECT * FROM sessions WHERE id = ?').get(w.g[0]) as any;
            const want = flatOf(s, settingsOf({ ...group(), short_games: short, long_games: long }));
            expect(w.on1(0, 'Casey'), `${settings} ${short} ${long} ${minutes}`).toEqual({ credit: want, status: 'paid', amount: want });
            n++;
          }
    expect(n).toBe(140);
    toCheck = null; // hand-made rows
  });
});
