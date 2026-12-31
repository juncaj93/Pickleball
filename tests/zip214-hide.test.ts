// Zip 214 (🎾214.hide): "Hide from list" works on a canceled game whose money is all settled. It leaves the organizer's Home and every
// player screen, and stays on Money with the same totals. Something still open: grayed, with one line. Every name is made up.
import { describe, expect, it } from 'vitest';
import { dashboardTasks } from '../src/pages/admin/doNow';
import { buildTodo } from '../src/pages/admin/todo';
import { canHide, listedGames, openMoneyOf } from '../src/pages/admin/moneyRework';
import { applyOps } from '../src/pages/admin/reworkOptimistic';
import { OPEN_MONEY_LINE } from '../shared/moneyRework';
import { world } from './zip175-world';

const FOUR = ['Blair', 'Casey', 'Devon', 'Emery'];

async function ready(players: string[] = []) {
  const w = await world({ on: false, players });
  let t = w.app.now;
  Object.defineProperty(w.app, 'now', { get: () => (t += 1), set: (ms: number) => void (t = ms) });
  const g = w.games.map((x) => x.id);
  const ok = <T extends { status: number; text: string }>(r: T) => {
    expect(r.status, r.text).toBe(200);
    return r;
  };
  ok(await w.organizer.call('PUT', '/api/admin/money-rework', { on: true }));
  ok(await w.organizer.call('PUT', '/api/admin/late-fees', { on: true }));
  const dash = async () => ok(await w.organizer.call('GET', '/api/admin/dashboard')).data;
  const row = async (sid = g[0]) => (await dash()).sessions.find((s: any) => s.id === sid);
  const month = async (sid = g[0]) => {
    const m = w.games.find((x) => x.id === sid)!.startsAt.slice(0, 7);
    return JSON.stringify(ok(await w.organizer.call('GET', `/api/admin/money?month=${m}`)).data);
  };
  const playerSees = async (name: string, sid = g[0]) => ok(await (await w.phone(name)).call('GET', '/api/group')).data.sessions.some((s: any) => s.id === sid);
  const books = () =>
    JSON.stringify([
      w.app.db.raw.prepare('SELECT * FROM sessions ORDER BY id').all(),
      w.app.db.raw.prepare('SELECT * FROM session_players ORDER BY session_id, player_id').all(),
      w.app.db.raw.prepare('SELECT * FROM credit_ledger ORDER BY id').all(),
      w.app.db.raw.prepare('SELECT * FROM refund_requests ORDER BY id').all(),
    ]);
  return {
    ...w,
    g,
    ok,
    dash,
    row,
    month,
    playerSees,
    books,
    hide: (sid = g[0], hidden = true) => w.organizer.call('POST', `/api/admin/sessions/${sid}/hide-from-list`, { hidden }),
    showToPlayers: async (sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/hide`, { hidden: false })),
    drop: async (name: string, sid = g[0]) => void ok(await (await w.phone(name)).call('POST', `/api/sessions/${sid}/withdraw`, {})),
    remove: async (name: string, sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/roster`, { playerId: w.byName[name], action: 'withdraw' })),
    book: async (sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/booked`, {})),
    cancel: async (sid = g[0], extra: Record<string, unknown> = { venueWaived: true }) =>
      void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/decision`, { decision: 'cancel', confirm: true, ...extra })),
    reopen: async (sid = g[0]) => void ok(await w.organizer.call('POST', `/api/admin/sessions/${sid}/decision`, { decision: 'reopen' })),
  };
}
type W = Awaited<ReturnType<typeof ready>>;

/** A booked game canceled early with every kind of money on it: paid and still in, paid then backed out, paid then removed, a paid guest, a venue charge. */
async function settled() {
  const w = await ready();
  await w.book();
  await w.join(w.g[0], ...FOUR, 'Frankie');
  await w.guest(w.g[0], 'Blair', 'Sam');
  for (const n of ['Blair', 'Casey', 'Devon']) await w.markPaid(w.g[0], n);
  await w.drop('Casey');
  await w.remove('Devon');
  await w.cancel(w.g[0], { venueWaived: true, chargedCents: 4800 });
  return w;
}

/** The screen's answer and the server's must be the same one. */
async function agrees(w: W, sid: string, open: keyof typeof OPEN_MONEY_LINE | null) {
  const s = await w.row(sid);
  expect(openMoneyOf(s)).toBe(open);
  expect(canHide(s)).toBe(open === null);
}

async function refused(w: W, open: keyof typeof OPEN_MONEY_LINE) {
  await agrees(w, w.g[0], open);
  const r = await w.hide();
  expect(r.status, r.text).toBe(409);
  expect(r.data.message).toBe(`${OPEN_MONEY_LINE[open]}.`);
  const s = await w.row();
  expect([s.hiddenFromList, s.hiddenFromHome, s.hiddenFromPlayers]).toEqual([undefined, undefined, false]);
  expect(await w.playerSees('Blair')).toBe(true);
}

describe('a settled canceled game', () => {
  it('one tap: off Home and every player screen, still on Money with the same numbers, and nothing else moves', async () => {
    const w = await settled();
    await agrees(w, w.g[0], null);
    const [books, month, counts] = [w.books(), await w.month(), (await w.dash()).gameMonthCounts];
    for (const n of FOUR) expect(await w.playerSees(n)).toBe(true);
    expect(w.ok(await w.hide()).data).toMatchObject({ changed: true, hidden: true });
    const d = await w.dash();
    const s = d.sessions.find((x: any) => x.id === w.g[0]);
    expect(s).toMatchObject({ hiddenFromHome: true, hiddenFromPlayers: true });
    expect(s.hiddenFromList).toBeUndefined();
    expect(listedGames(d.sessions, Date.parse(d.now)).map((x) => x.s.id)).toContain(w.g[0]);
    expect(await w.month()).toBe(month);
    expect(d.gameMonthCounts).toEqual(counts);
    expect(w.books()).toBe(books);
    for (const n of [...FOUR, 'Frankie']) expect(await w.playerSees(n)).toBe(false);
    expect(d.hiddenGames).toEqual([expect.objectContaining({ id: w.g[0], homeOnly: true })]);
    // A second tap changes nothing.
    expect(w.ok(await w.hide()).data.changed).toBe(false);
  });

  it('Restore puts it back on Home; players see it again after "Show on player screen again"', async () => {
    const w = await settled();
    w.ok(await w.hide());
    expect(w.ok(await w.hide(w.g[0], false)).data.changed).toBe(true);
    let s = await w.row();
    expect([s.hiddenFromHome, s.hiddenFromList, s.hiddenFromPlayers]).toEqual([undefined, undefined, true]);
    expect((await w.dash()).hiddenGames).toEqual([]);
    expect(await w.playerSees('Blair')).toBe(false);
    await w.showToPlayers();
    s = await w.row();
    expect(s.hiddenFromPlayers).toBe(false);
    expect(await w.playerSees('Blair')).toBe(true);
  });

  it('already off the player screens (Remove from player screen first): Hide from list still works', async () => {
    const w = await settled();
    w.ok(await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/hide`, { hidden: true }));
    w.ok(await w.hide());
    expect(await w.row()).toMatchObject({ hiddenFromHome: true, hiddenFromPlayers: true });
  });

  it('"Remove from player screen" never hides it from the list', async () => {
    const w = await settled();
    w.ok(await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/hide`, { hidden: true }));
    const s = await w.row();
    expect([s.hiddenFromHome, s.hiddenFromList]).toEqual([undefined, undefined]);
  });

  it('reopened after it was hidden: back on Home and on player screens', async () => {
    const w = await settled();
    w.ok(await w.hide());
    await w.reopen();
    const s = await w.row();
    expect([s.hiddenFromHome, s.hiddenFromList, s.hiddenFromPlayers]).toEqual([undefined, undefined, false]);
    expect(await w.playerSees('Blair')).toBe(true);
    expect((await w.dash()).hiddenGames).toEqual([]);
  });

  it('no to-do or task card goes away when it is hidden', async () => {
    const w = await settled();
    const read = async () => {
      const d = await w.dash();
      const now = Date.parse(d.now);
      return JSON.stringify([buildTodo(d).map((i) => i.kind), dashboardTasks(d, now, 'x').map((t) => `${t.sessionId}:${t.id}`)]);
    };
    const before = await read();
    w.ok(await w.hide());
    expect(await read()).toBe(before);
  });

  it('a game older than the Home window still counts in its month on Money', async () => {
    const w = await settled();
    w.ok(await w.hide());
    const before = (await w.dash()).gameMonthCounts;
    w.app.now = Date.parse(w.games[0].startsAt) + 200 * 86_400_000;
    w.ok(await w.organizer.call('POST', '/api/admin/login', { pin: '246810' }));
    const after = (await w.dash()).gameMonthCounts;
    const month = w.games[0].startsAt.slice(0, 7);
    expect(after[month]).toBe(before[month]);
  });

  it('the tap drawn at once (before the save lands) keeps it on Money', async () => {
    const w = await settled();
    const d = await w.dash();
    const s = applyOps(d, [{ kind: 'hide', sessionId: w.g[0] }]).sessions.find((x) => x.id === w.g[0])!;
    expect(s).toMatchObject({ hiddenFromHome: true, hiddenFromPlayers: true });
    expect(s.hiddenFromList).toBeUndefined();
  });
});

describe('a canceled game with something still open stays grayed', () => {
  it('someone owes (late cancel, the venue charged)', async () => {
    const w = await ready();
    await w.book();
    await w.join(w.g[0], ...FOUR);
    await w.markPaid(w.g[0], 'Blair');
    w.app.now = Date.parse(w.games[0].startsAt) - 2 * 3600_000;
    await w.cancel(w.g[0], { venueWaived: false });
    await refused(w, 'owes');
  });

  it('a guest still owes on a late cancel, after the host tapped I paid for themselves only', async () => {
    const w = await ready();
    await w.book();
    await w.join(w.g[0], ...FOUR);
    await w.iPaid(w.g[0], 'Blair');
    await w.guest(w.g[0], 'Blair', 'Sam');
    w.app.now = Date.parse(w.games[0].startsAt) - 2 * 3600_000;
    await w.cancel(w.g[0], { venueWaived: false });
    for (const n of ['Casey', 'Devon', 'Emery']) await w.markPaid(w.g[0], n);
    await refused(w, 'owes');
  });

  it('an I paid nobody confirmed', async () => {
    const w = await ready();
    await w.book();
    await w.join(w.g[0], ...FOUR);
    await w.iPaid(w.g[0], 'Blair');
    await w.cancel();
    await refused(w, 'claim');
  });

  it('after the I paid is answered, it can be hidden', async () => {
    const w = await ready();
    await w.book();
    await w.join(w.g[0], ...FOUR);
    await w.iPaid(w.g[0], 'Blair');
    await w.cancel();
    w.ok(await w.organizer.call('POST', `/api/admin/sessions/${w.g[0]}/claim`, { playerId: w.byName.Blair, paid: true }));
    await agrees(w, w.g[0], null);
    w.ok(await w.hide());
  });
});

describe('games that are not canceled', () => {
  it('with money in them: refused as before, nothing marked', async () => {
    const w = await ready();
    await w.join(w.g[0], ...FOUR);
    const r = await w.hide();
    expect(r.status, r.text).toBe(409);
    expect(r.data.message).toBe('This game has money in it, so it stays in Money.');
    expect(canHide(await w.row())).toBe(false);
    expect(await w.row()).toMatchObject({ hiddenFromPlayers: false });
    expect(await w.playerSees('Blair')).toBe(true);
  });

  it('empty: one tap takes it off the lists and player screens; Restore brings both back', async () => {
    const w = await ready();
    const sid = w.g[1];
    expect(await w.playerSees('Blair', sid)).toBe(true);
    w.ok(await w.hide(sid));
    expect(await w.row(sid)).toMatchObject({ hiddenFromList: true, hiddenFromPlayers: true });
    expect(await w.playerSees('Blair', sid)).toBe(false);
    w.ok(await w.hide(sid, false));
    expect((await w.row(sid)).hiddenFromPlayers).toBe(false);
    expect(await w.playerSees('Blair', sid)).toBe(true);
  });

  it('a hidden empty game that gets a court shows again, to players and on the lists', async () => {
    const w = await ready();
    const sid = w.g[1];
    w.ok(await w.hide(sid));
    await w.book(sid);
    expect((await w.row(sid)).hiddenFromList).toBeUndefined();
    expect(await w.playerSees('Blair', sid)).toBe(true);
  });

  it('a hidden empty canceled game that is reopened comes back', async () => {
    const w = await ready();
    const sid = w.g[1];
    await w.cancel(sid);
    w.ok(await w.hide(sid));
    expect((await w.row(sid)).hiddenFromList).toBe(true);
    await w.reopen(sid);
    expect((await w.row(sid)).hiddenFromList).toBeUndefined();
    expect(await w.playerSees('Blair', sid)).toBe(true);
  });
});
