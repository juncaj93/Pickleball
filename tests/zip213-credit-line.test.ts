// Zip 213 (🎾213.creditline): a canceled game says "Your $14 is now credit." to everyone whose money on that game is credit now
// (shared/credit.ts canceledCreditCents), with their own real amount from the money records. Alex is the organizer; every name is made up.
import { describe, expect, it } from 'vitest';
import { canceledCreditCents, type CreditRow } from '../shared/credit';
import { sanitize } from '../src/lastScreen';
import { world } from './zip175-world';

async function ready(players: string[] = []) {
  const w = await world({ on: false, players });
  // Every request a millisecond apart, as on the real site (the harness's clock stands still).
  let t = w.app.now;
  Object.defineProperty(w.app, 'now', { get: () => (t += 1), set: (ms: number) => void (t = ms) });
  const g = w.games.map((x) => x.id);
  const ok = <T extends { status: number; text: string }>(r: T) => {
    expect(r.status, r.text).toBe(200);
    return r;
  };
  const view = async (name: string) => ok(await (await w.phone(name)).call('GET', '/api/group')).data;
  const card = async (name: string, sid = g[0]) => (await view(name)).sessions.find((s: any) => s.id === sid);
  return {
    ...w,
    g,
    view,
    card,
    /** What the line on that player's card says, in cents (null: no line). */
    line: async (name: string, sid = g[0]): Promise<number | null> => (await card(name, sid)).canceledCreditCents ?? null,
    drop: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/withdraw`, {})),
    remove: async (name: string, sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/roster`, { playerId: w.byName[name], action: 'withdraw' })),
    unmark: async (name: string, sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/payment`, { playerId: w.byName[name], paid: false })),
    cancel: async (sid = g[0], venueWaived = true) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/decision`, { decision: 'cancel', confirm: true, venueWaived })),
    reopen: async (sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/decision`, { decision: 'reopen' })),
    useCredit: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/use-credit`, {})),
    undoCredit: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/undo-credit`, {})),
    cashOut: async (name: string, cents: number) => {
      ok(await (await w.phone(name)).call('POST', '/api/me/refund-request', { cents }));
      const req = w.app.db.raw.prepare("SELECT id FROM refund_requests WHERE player_id = ? AND status = 'pending'").get(w.byName[name]) as { id: string };
      ok(await w.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'refunded' }));
    },
  };
}
const FOUR = ['Blair', 'Casey', 'Devon', 'Emery'];

describe('who sees the line', () => {
  it('still signed up and paid: $14; never paid and never in: no line', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
    expect(await w.line('Casey')).toBeNull();
    expect(await w.line('Frankie')).toBeNull();
    // The organizer pays the venue: never a line.
    expect(await w.line('Alex')).toBeNull();
  });

  it('paid, then backed out, then the game was canceled: still $14 (Joe)', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR, 'Frankie');
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('paid, then removed by Alex: $14', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR, 'Frankie');
    await w.markPaid(w.g[0], 'Blair');
    await w.remove('Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('a game that is still on says nothing, even after money came back from it', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR, 'Frankie');
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    expect(await w.line('Blair')).toBeNull();
  });
});

describe('the amount is this game’s own money', () => {
  it('paid with credit: the $14 used, not the $30 they have', async () => {
    const w = await ready();
    await w.credit('Blair', 3000);
    await w.join(w.g[0], 'Blair');
    expect((await w.card('Blair')).mine).toMatchObject({ paidWithCredit: true });
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
    expect((await w.view('Blair')).credit.balanceCents).toBe(3000);
  });

  it('part credit and part cash: both', async () => {
    const w = await ready();
    await w.credit('Blair', 300);
    await w.join(w.g[0], 'Blair');
    expect((await w.card('Blair')).mine).toMatchObject({ creditCents: 300, oweCents: 1100 });
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('paid for a guest: $28; guest taken off before the cancel: still $28', async () => {
    for (const takeOff of [false, true]) {
      const w = await ready();
      await w.join(w.g[0], ...FOUR);
      await w.guest(w.g[0], 'Blair', 'Sam');
      await w.markPaid(w.g[0], 'Blair');
      if (takeOff) {
        const r = await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/guest/remove`, { playerId: w.byName.Blair });
        expect(r.status, r.text).toBe(200);
      }
      await w.cancel();
      expect(await w.line('Blair')).toBe(2800);
    }
  });

  it('paid, dropped, rejoined (the credit went back on), canceled: $14, not $28', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR, 'Frankie');
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    await w.join(w.g[0], 'Blair');
    expect((await w.card('Blair')).mine).toMatchObject({ paidWithCredit: true });
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('two rounds of credit on and off the same seat count once', async () => {
    const w = await ready();
    await w.credit('Blair', 1400);
    await w.join(w.g[0], ...FOUR, 'Frankie');
    await w.drop('Blair');
    await w.join(w.g[0], 'Blair');
    expect((await w.card('Blair')).mine).toMatchObject({ paidWithCredit: true });
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });
});

describe('money that did not become credit is never claimed', () => {
  it('Use credit taken back with Undo, then canceled: no line', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Blair');
    await w.credit('Blair', 1400);
    await w.useCredit('Blair');
    await w.undoCredit('Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBeNull();
  });

  it('marked paid, then Unmarked, then canceled: no line', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Blair');
    await w.markPaid(w.g[0], 'Blair');
    await w.unmark('Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBeNull();
  });

  it('I paid not confirmed: no line until Alex confirms it', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.iPaid(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBeNull();
    const r = await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/claim`, { playerId: w.byName.Blair, paid: true });
    expect(r.status, r.text).toBe(200);
    expect(await w.line('Blair')).toBe(1400);
  });

  it('late fee kept (venue did not waive): the money stays, so only the "Canceled late" line', async () => {
    const w = await ready();
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    w.app.now = Date.parse(w.games[0].startsAt) - 3600_000;
    await w.cancel(w.g[0], false);
    const card = await w.card('Blair');
    expect(card.mine.lateFee).toMatchObject({ kind: 'canceled_late', oweCents: 0 });
    expect(card.canceledCreditCents).toBeUndefined();
  });

  it('late fee kept and split 6 ways: only what came back ($5)', async () => {
    const w = await ready(['Gale']);
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    expect((await w.organizer.call('PUT', '/api/admin/late-fee-split', { on: true })).status).toBe(200);
    await w.join(w.g[0], ...FOUR, 'Frankie', 'Gale');
    await w.markPaid(w.g[0], 'Blair');
    w.app.now = Date.parse(w.games[0].startsAt) - 3600_000;
    await w.cancel(w.g[0], false);
    const card = await w.card('Blair');
    expect(card.mine.lateFee).toMatchObject({ kind: 'canceled_late', priceCents: 900 });
    expect(card.canceledCreditCents).toBe(500);
  });

  it('cashed out after it came back: no line', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    await w.cashOut('Blair', 1400);
    expect(await w.line('Blair')).toBeNull();
  });

  it('a cash out covered by older credit leaves the line alone; the rest comes off this game', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.credit('Blair', 1000);
    await w.cancel();
    await w.cashOut('Blair', 1000);
    expect(await w.line('Blair')).toBe(1400);
    await w.cashOut('Blair', 400);
    expect(await w.line('Blair')).toBe(1000);
  });
});

describe('after the cancel', () => {
  it('reopened: no line; canceled again: $14, not $28', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    await w.reopen();
    expect(await w.line('Blair')).toBeNull();
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('reopened, paid with that credit, canceled again: $14', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    await w.reopen();
    await w.useCredit('Blair');
    await w.cancel();
    expect(await w.line('Blair')).toBe(1400);
  });

  it('"Credit to next game" moves it straight on: the card still says it became credit', async () => {
    const w = await ready();
    await w.on('credit-next-game');
    await w.join(w.g[0], ...FOUR);
    await w.join(w.g[1], 'Blair');
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    expect(w.pot('Blair')).toBe(0);
    expect(await w.line('Blair')).toBe(1400);
  });

  it('the copy a phone keeps for the instant first view carries no amount', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    const v = await w.view('Blair');
    const kept = sanitize(v, Date.parse(v.now));
    expect(kept.sessions.find((s) => s.id === w.g[0])!.canceled).toBe(true);
    expect(JSON.stringify(kept)).not.toContain('canceledCreditCents');
  });
});

describe('the sum, on bare records', () => {
  let n = 0;
  const row = (kind: CreditRow['kind'], cents: number, at: number, over: Partial<CreditRow> = {}): CreditRow => ({
    id: `r${(n += 1)}`, playerId: 'p', kind, cents, fiveCents: 0, sessionId: 'g', createdAt: `2026-11-0${at}T12:00:00.000Z`, endedAt: null, ...over,
  });
  it('the cash pairs that hold money on a seat are not credit', () => {
    expect(canceledCreditCents([row('kept', 500, 1, { reason: 'cash' }), row('used', 500, 1, { reason: 'cash' })], 'p', 'g')).toBe(0);
  });
  it('spent on another game since: it still became credit', () => {
    expect(canceledCreditCents([row('kept', 1400, 1, { reason: 'canceled' }), row('used', 1400, 2, { sessionId: 'next' })], 'p', 'g')).toBe(1400);
  });
  it('credit Alex took off by hand is left out, like a cash out', () => {
    expect(canceledCreditCents([row('kept', 1400, 1, { reason: 'canceled' }), row('used', 1400, 2, { sessionId: null, reason: 'adjusted' })], 'p', 'g')).toBe(0);
  });
  it('another player’s money on the same game is not theirs', () => {
    expect(canceledCreditCents([row('kept', 1400, 1, { playerId: 'q', reason: 'canceled' })], 'p', 'g')).toBe(0);
  });
});
