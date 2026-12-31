// Zip 213 follow-up: the organizer's "is credit now" / "back as credit" amount for a seat counted the same money twice after a drop, a rejoin
// and another return, and came up short after a guest was removed (shared/credit.ts seatCredit). Every name is made up.
import { describe, expect, it } from 'vitest';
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
  const dashboard = async () => ok(await w.organizer.call('GET', '/api/admin/dashboard')).data;
  return {
    ...w,
    g,
    /** What the organizer's screens say came back to this player from that game, in cents. */
    back: async (name: string, sid = g[0]): Promise<number> => (await dashboard()).sessions.find((s: any) => s.id === sid).roster.find((r: any) => r.name === name).creditBackCents,
    dashboard,
    line: async (name: string, sid = g[0]): Promise<number> => ok(await (await w.phone(name)).call('GET', '/api/group')).data.sessions.find((s: any) => s.id === sid).canceledCreditCents ?? 0,
    drop: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/withdraw`, {})),
    unmark: async (name: string, sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/payment`, { playerId: w.byName[name], paid: false })),
    cancel: async (sid = g[0], venueWaived = true) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/decision`, { decision: 'cancel', confirm: true, venueWaived })),
    useCredit: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/use-credit`, {})),
    removeGuest: async (name: string, sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/guest/remove`, { playerId: w.byName[name] })),
    cashOut: async (name: string, cents: number) => {
      ok(await (await w.phone(name)).call('POST', '/api/me/refund-request', { cents }));
      const req = w.app.db.raw.prepare("SELECT id FROM refund_requests WHERE player_id = ? AND status = 'pending'").get(w.byName[name]) as { id: string };
      ok(await w.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'refunded' }));
    },
    records: () => JSON.stringify(w.app.db.raw.prepare('SELECT * FROM credit_ledger ORDER BY rowid').all()),
  };
}
const FIVE = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];

describe('the same money counts once', () => {
  it('paid cash, dropped, rejoined, game canceled: $14, not $28', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FIVE);
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    await w.join(w.g[0], 'Blair');
    await w.cancel();
    const before = w.records();
    expect(await w.back('Blair')).toBe(1400);
    expect(await w.line('Blair')).toBe(1400);
    // Looking writes nothing.
    expect(w.records()).toBe(before);
  });

  it('paid cash, dropped, rejoined, dropped again: $14, not $28', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FIVE);
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    await w.join(w.g[0], 'Blair');
    await w.drop('Blair');
    expect(await w.back('Blair')).toBe(1400);
  });

  it('rejoined and still on the seat: nothing is back', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FIVE);
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    expect(await w.back('Blair')).toBe(1400);
    await w.join(w.g[0], 'Blair');
    expect(await w.back('Blair')).toBe(0);
  });

  it('guest paid with credit, guest removed, game canceled: all $28 came back, not $14', async () => {
    const w = await ready();
    await w.join(w.g[0], 'Blair');
    await w.credit('Blair', 2800);
    await w.useCredit('Blair');
    await w.guest(w.g[0], 'Blair', 'Sam');
    await w.useCredit('Blair');
    await w.removeGuest('Blair');
    await w.cancel();
    expect(await w.back('Blair')).toBe(2800);
    expect(await w.line('Blair')).toBe(2800);
  });

  it('late fee split, then Unmark: only the $5 that came back', async () => {
    const w = await ready(['Gale']);
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    expect((await w.organizer.call('PUT', '/api/admin/late-fee-split', { on: true })).status).toBe(200);
    await w.credit('Blair', 1400);
    await w.join(w.g[0], ...FIVE, 'Gale');
    w.app.now = Date.parse(w.games[0].startsAt) - 3600_000;
    await w.cancel(w.g[0], false);
    await w.unmark('Blair');
    expect(await w.back('Blair')).toBe(500);
  });
});

describe('money that has left since', () => {
  // Paid $14, dropped, cashed it out; then other credit is given and used on the same game.
  const cashedThenRejoined = async (cents: number) => {
    const w = await ready();
    await w.join(w.g[0], ...FIVE);
    await w.markPaid(w.g[0], 'Blair');
    await w.drop('Blair');
    await w.cashOut('Blair', 1400);
    await w.credit('Blair', cents);
    await w.join(w.g[0], 'Blair');
    return w;
  };

  it('a smaller credit on the seat does not eat into what was cashed out: $14, not $9', async () => {
    const w = await cashedThenRejoined(500);
    expect(await w.back('Blair')).toBe(1400);
  });

  it('new credit on and off again: $14 is credit, not $28', async () => {
    const w = await cashedThenRejoined(1400);
    await w.drop('Blair');
    expect(await w.back('Blair')).toBe(1400);
  });

  it('a seat paid with credit, canceled and cashed out still lists what came back', async () => {
    const w = await ready();
    await w.credit('Blair', 1400);
    await w.join(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.back('Blair')).toBe(1400);
    await w.cashOut('Blair', 1400);
    expect(await w.back('Blair')).toBe(1400);
  });
});

describe('money Finalize gave back before a guest was added', () => {
  it('cashed out, then other credit used, reopened and canceled: all $16 came back, not $13', async () => {
    const w = await ready();
    const sid = w.g[0];
    await w.join(sid, ...FIVE);
    await w.markPaid(sid, 'Blair');
    expect(await w.finalize(sid)).toBe(1100);
    await w.guest(sid, 'Blair', 'Sam');
    await w.cashOut('Blair', 300);
    await w.credit('Blair', 500);
    await w.useCredit('Blair');
    expect((await w.organizer.call('POST', `/api/admin/sessions/${sid}/reopen`, {})).status).toBe(200);
    await w.cancel();
    // The game has been played by now, so there is no player card left: the organizer's row and the balance.
    expect(await w.back('Blair')).toBe(1600);
    expect(w.pot('Blair')).toBe(1600);
  });
});

describe('what did not change', () => {
  it('paid and canceled: $14; still listed after it is cashed out (it did come back)', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FIVE);
    await w.markPaid(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.back('Blair')).toBe(1400);
    await w.cashOut('Blair', 1400);
    expect(await w.back('Blair')).toBe(1400);
  });

  it('paid with credit and canceled: $14, not their whole balance', async () => {
    const w = await ready();
    await w.credit('Blair', 3000);
    await w.join(w.g[0], 'Blair');
    await w.cancel();
    expect(await w.back('Blair')).toBe(1400);
  });
});
