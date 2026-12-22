// Zip 133 (🎾133.guest): the organizer (Alex) brings ONE guest under his own name. The guest takes a real spot and counts in the head count
// everywhere, so the others pay the normal price for the real number of players. Alex covers the guest's share himself: it is part of his
// venue cost, never owed by anyone, never a payment, credit entry, refund or late fee against someone else.
// The guest lives on the organizer's own seat (shared/guestSpot.ts), and every money path already skips the organizer's seat; these tests
// pin that down. Players: Alex (organizer), Blair, Casey, Devon, Emery, Frankie, Gale, Harper, Indy, Jules, Kit.
import { describe, expect, it } from 'vitest';
import { LATE_FEES_HEADER } from '../shared/lateFees';
import type { GroupView } from '../shared/api';
import { activityText } from '../shared/activity';
import { rosterLine, lineText } from '../shared/guestSpot';
import { type Client, HOUR, PIN, setupGroup, TestApp } from './harness';

const ORG = 'Alex';
const EXTRA = ['Gale', 'Harper', 'Indy', 'Jules', 'Kit'];

async function world(opts: { lateFees?: boolean; env?: Record<string, string> } = {}) {
  const app = new TestApp();
  Object.assign(app.env, opts.env ?? {});
  const ctx = await setupGroup(app);
  expect((await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: ORG })).status).toBe(200);
  for (const [i, n] of EXTRA.entries()) {
    const r = await ctx.organizer.call('POST', '/api/admin/players', { name: n, phone: `(313) 555-04${String(i).padStart(2, '0')}` });
    expect(r.status, r.text).toBe(200);
    ctx.byName[n] = r.data.id;
  }
  expect((await ctx.organizer.call('PUT', '/api/admin/guest-spot-switch', { on: true })).status).toBe(200);
  if (opts.lateFees) expect((await ctx.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
  const headers: Record<string, string> = opts.lateFees ? { [LATE_FEES_HEADER]: 'on' } : {};
  return { ...ctx, headers, phones: new Map<string, Client>() };
}
type W = Awaited<ReturnType<typeof world>>;

async function dash(w: W) {
  let r = await w.organizer.call('GET', '/api/admin/dashboard', undefined, w.headers);
  if (r.status === 401) {
    await w.organizer.call('POST', '/api/admin/login', { pin: PIN });
    r = await w.organizer.call('GET', '/api/admin/dashboard', undefined, w.headers);
  }
  expect(r.status, r.text).toBe(200);
  return r.data;
}
async function phone(w: W, name: string): Promise<Client> {
  let c = w.phones.get(name);
  if (!c) {
    c = w.app.client();
    c.groupKey = w.groupKey;
    const res = await c.call('POST', '/api/me', { playerId: w.byName[name] });
    if (res.status !== 200) throw new Error(`pick name failed: ${res.text}`);
    w.phones.set(name, c);
  }
  return c;
}
const call = async (w: W, name: string, method: string, path: string, body?: unknown) => (await phone(w, name)).call(method, path, body, w.headers);
const admin = (w: W, method: string, path: string, body?: unknown) => w.organizer.call(method, path, body, w.headers);
async function view(w: W, name: string): Promise<GroupView> {
  const r = await call(w, name, 'GET', '/api/group');
  expect(r.status, r.text).toBe(200);
  return r.data;
}
async function game(w: W, nth = 0) {
  const d = await dash(w);
  const s = d.sessions.filter((x: any) => Date.parse(x.startsAt) > w.app.now && !x.state.flags.canceled)[nth];
  return { id: s.id as string, start: Date.parse(s.startsAt) };
}
async function join(w: W, sid: string, names: string[]) {
  for (const n of names) {
    const r = await call(w, n, 'POST', `/api/sessions/${sid}/join`, {});
    expect(r.status, r.text).toBe(200);
  }
}
const meIn = (w: W, sid: string, on: boolean) => admin(w, 'POST', `/api/admin/sessions/${sid}/me`, { in: on });
const addGuest = (w: W, sid: string, host: string, name = 'Sam') => admin(w, 'POST', `/api/admin/sessions/${sid}/guest`, { playerId: w.byName[host], name });
const removeGuest = (w: W, sid: string, host: string) => admin(w, 'POST', `/api/admin/sessions/${sid}/guest/remove`, { playerId: w.byName[host] });
const adminGame = async (w: W, sid: string) => (await dash(w)).sessions.find((s: any) => s.id === sid);
const markPaid = (w: W, sid: string, name: string) => admin(w, 'POST', `/api/admin/sessions/${sid}/payment`, { playerId: w.byName[name], paid: true });
async function credit(w: W, name: string): Promise<number> {
  const d = await dash(w);
  return d.creditLedger?.find((c: any) => c.playerId === w.byName[name])?.balanceCents ?? 0;
}
const monthOf = (ms: number) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Detroit', year: 'numeric', month: '2-digit' }).formatToParts(new Date(ms));
  return `${p.find((x) => x.type === 'year')!.value}-${p.find((x) => x.type === 'month')!.value}`;
};
async function money(w: W, ms: number) {
  const r = await admin(w, 'GET', `/api/admin/money?month=${monthOf(ms)}`);
  expect(r.status, r.text).toBe(200);
  return r.data;
}
/** The organizer's Home "hasn't paid" list (src/pages/admin/moneyList.ts): every row but his, unpaid and owing. */
const unpaidNames = (s: any) =>
  s.roster.filter((r: any) => !r.isOrganizer && (r.status === 'confirmed' || r.paymentStatus === 'paid' || !!r.lateFee) && r.paymentStatus === 'unpaid' && r.owesCents > 0).map((r: any) => r.name);
const OTHERS = ['Casey', 'Devon', 'Emery', 'Frankie'];

/** Alex in, four others in and paid $14, and (optionally) Alex's guest Sam. */
async function fiveIn(w: W, guest: boolean) {
  const g = await game(w);
  expect((await meIn(w, g.id, true)).status).toBe(200);
  await join(w, g.id, OTHERS);
  for (const n of OTHERS) expect((await markPaid(w, g.id, n)).status).toBe(200);
  if (guest) {
    const r = await addGuest(w, g.id, 'Alex');
    expect(r.status, r.text).toBe(200);
    expect(r.data.guest).toEqual({ name: 'Sam', status: 'confirmed' });
  }
  return g;
}

describe('adding the guest', () => {
  it('the organizer adds ONE guest to his own seat: it counts, it owes nothing, nobody else owes more', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    const s = await adminGame(w, g.id);
    // Head count: 5 seats + Sam = 6 in, on the admin card and the player cards.
    expect(s.confirmedCount).toBe(6);
    expect((await view(w, 'Casey')).sessions.find((x) => x.id === g.id)!.confirmed).toHaveLength(6);
    // Names line: "Alex + Sam (guest), ..." on the admin card, the pair on the player card.
    expect(lineText(rosterLine(s.roster))).toMatch(/^Alex \+ Sam \(guest\), Casey/);
    const pc = (await view(w, 'Casey')).sessions.find((x) => x.id === g.id)!;
    expect(pc.confirmed.map((c: any) => c.name)).toEqual(expect.arrayContaining(['Alex', 'Sam']));
    expect(pc.confirmed.find((c: any) => c.name === 'Sam')?.guestOf).toBe('Alex');
    // Money: "x of y paid" counts only the four others (all paid); no unpaid row; Alex owes nothing.
    expect(s.payableCount).toBe(4);
    expect(s.paidCount).toBe(4);
    expect(unpaidNames(s)).toEqual([]);
    const alex = s.roster.find((r: any) => r.isOrganizer);
    expect(alex.guest).toMatchObject({ name: 'Sam', status: 'confirmed' });
    // Each other player still owes exactly the up-front $14 (paid), never a share of Sam.
    for (const n of OTHERS) expect(s.roster.find((r: any) => r.name === n).paymentAmountCents).toBe(1400);
    // History: "Alex added Sam as a guest for ...".
    const lines = (await dash(w)).audit.map((a: any) => activityText({ ...a, sessionStartsAt: new Date(g.start).toISOString() }, 'America/Detroit', ORG));
    expect(lines.some((l: string) => /^Alex added Sam as a guest for /.test(l)), lines.join(' | ')).toBe(true);
  });
  it('up to 3 guests (Zip 179): the fourth is refused, and none of them is owed by anyone', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    for (const n of ['Lee', 'Kit']) expect((await addGuest(w, g.id, 'Alex', n)).status).toBe(200);
    const r = await addGuest(w, g.id, 'Alex', 'Max');
    expect(r.status).toBe(409);
    expect(r.data.error ?? r.text).toMatch(/guest_limit|already/);
  });
  it('the guest counts toward the 12 cap', async () => {
    const w = await world();
    const g = await game(w);
    await meIn(w, g.id, true);
    await join(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules', 'Kit']);
    expect((await addGuest(w, g.id, 'Alex')).status).toBe(200);
    expect((await adminGame(w, g.id)).confirmedCount).toBe(12);
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(409);
  });
  it('Alex alone plus his guest is a real game (2 in), not the only-me seat', async () => {
    const w = await world();
    const g = await game(w);
    await meIn(w, g.id, true);
    await addGuest(w, g.id, 'Alex');
    expect((await adminGame(w, g.id)).confirmedCount).toBe(2);
  });
});

describe('the price the others pay', () => {
  it('Finalize: 6 played (guest counted), $9 each; the others get $5 back; Alex gets nothing back, no credit entry', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    w.app.now = g.start + 3 * HOUR;
    const f = await admin(w, 'POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
    expect(f.status, f.text).toBe(200);
    expect(f.data.played).toBe(6);
    expect(f.data.priceCents).toBe(900);
    for (const n of OTHERS) expect(await credit(w, n)).toBe(500);
    expect(await credit(w, 'Alex')).toBe(0);
    const d = await dash(w);
    expect(d.audit.filter((a: any) => a.action === 'credit_back' && a.details?.playerId === w.byName.Alex)).toEqual([]);
    const s = d.sessions.find((x: any) => x.id === g.id);
    expect(unpaidNames(s)).toEqual([]);
    // Money: the others' $36 collected, the $48 court; Alex covers $12 (his own share and Sam's). Nothing held, nothing double counted.
    const m = await money(w, g.start);
    const row = m.sessions.find((x: any) => x.id === g.id);
    expect(row).toMatchObject({ state: 'played', collectedCents: 3600, courtCostCents: 4800, playedCount: 6, priceCents: 900 });
    expect(m.collectedCents).toBe(3600);
    expect(m.courtCostCents).toBe(4800);
    expect(m.coveredCents).toBe(1200);
    expect(m.heldCents).toBe(0);
    // The credit the others got back is owed to them, never to Alex.
    expect(m.creditsOwedCents).toBe(2000);
  });
  it('the same game with no guest reads exactly as it always did: 5 played, $11 each, Alex covers $4', async () => {
    const w = await world();
    const g = await fiveIn(w, false);
    w.app.now = g.start + 3 * HOUR;
    const f = await admin(w, 'POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
    expect(f.data.played).toBe(5);
    expect(f.data.priceCents).toBe(1100);
    for (const n of OTHERS) expect(await credit(w, n)).toBe(300);
    const m = await money(w, g.start);
    expect(m.sessions.find((x: any) => x.id === g.id)).toMatchObject({ collectedCents: 4400, courtCostCents: 4800, playedCount: 5, priceCents: 1100 });
    expect(m.coveredCents).toBe(400);
  });
  it('Alex\'s guest marked "did not play" comes out of N like any guest: 5 played, $11', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    w.app.now = g.start + 3 * HOUR;
    const all = ['Alex', ...OTHERS].map((n) => w.byName[n]);
    const f = await admin(w, 'POST', `/api/admin/sessions/${g.id}/finalize`, { played: all, guestsOut: [w.byName.Alex] });
    expect(f.status, f.text).toBe(200);
    expect(f.data.played).toBe(5);
    expect(f.data.priceCents).toBe(1100);
    expect(await credit(w, 'Alex')).toBe(0);
  });
  it('Alex not playing takes his guest out too: 4 played, $14', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    w.app.now = g.start + 3 * HOUR;
    const f = await admin(w, 'POST', `/api/admin/sessions/${g.id}/finalize`, { played: OTHERS.map((n) => w.byName[n]) });
    expect(f.data.played).toBe(4);
    expect(f.data.priceCents).toBe(1400);
    expect(await credit(w, 'Alex')).toBe(0);
  });
});

describe('removing the guest, dropping, under 4', () => {
  it('Remove guest (organizer): back to 5 in, the price is the 5-player price again, no money moves for anyone', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    const before = await adminGame(w, g.id);
    const r = await removeGuest(w, g.id, 'Alex');
    expect(r.status, r.text).toBe(200);
    expect(r.data.creditBackCents).toBe(0);
    const s = await adminGame(w, g.id);
    expect(s.confirmedCount).toBe(5);
    expect(s.roster.find((x: any) => x.isOrganizer).guest).toBeUndefined();
    expect(s.paidCount).toBe(before.paidCount);
    for (const n of [...OTHERS, 'Alex']) expect(await credit(w, n)).toBe(0);
    w.app.now = g.start + 3 * HOUR;
    const f = await admin(w, 'POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
    expect(f.data.priceCents).toBe(1100);
    const lines = (await dash(w)).audit.map((a: any) => activityText({ ...a, sessionStartsAt: new Date(g.start).toISOString() }, 'America/Detroit', ORG));
    expect(lines.some((l: string) => /^Alex removed guest Sam for /.test(l)), lines.join(' | ')).toBe(true);
  });
  it('a game that had a guest added and removed reads the same as before the add', async () => {
    const w = await world();
    const g = await fiveIn(w, false);
    const strip = (s: any) => JSON.stringify({ ...s, roster: s.roster.map((r: any) => ({ ...r, updatedAt: undefined })) });
    const before = strip(await adminGame(w, g.id));
    await addGuest(w, g.id, 'Alex');
    await removeGuest(w, g.id, 'Alex');
    expect(strip(await adminGame(w, g.id))).toBe(before);
  });
  it('Alex taps Out on his card: his guest goes too; nobody owes anything for them', async () => {
    const w = await world();
    const g = await fiveIn(w, true);
    expect((await meIn(w, g.id, false)).status).toBe(200);
    const s = await adminGame(w, g.id);
    expect(s.confirmedCount).toBe(4);
    expect(unpaidNames(s)).toEqual([]);
    for (const n of [...OTHERS, 'Alex']) expect(await credit(w, n)).toBe(0);
  });
  it('the guest counts in the late-fee rule: a late drop that still leaves 4 (Sam counted) owes nothing', async () => {
    const w = await world({ lateFees: true });
    const g = await game(w);
    await meIn(w, g.id, true);
    await join(w, g.id, ['Casey', 'Devon', 'Emery']);
    await addGuest(w, g.id, 'Alex');
    for (const n of ['Casey', 'Devon', 'Emery']) await markPaid(w, g.id, n);
    w.app.now = g.start - 6 * HOUR;
    // 5 in (Alex, Sam, Casey, Devon, Emery): Emery's late drop leaves 4, so nothing is owed and the $14 comes back.
    const r = await call(w, 'Emery', 'POST', `/api/sessions/${g.id}/withdraw`, {});
    expect(r.status, r.text).toBe(200);
    expect(r.data.lateFee).toBeUndefined();
    expect(await credit(w, 'Emery')).toBe(1400);
  });
  it('without the guest the same late drop leaves 3 and keeps the $14 (the rule as it always was)', async () => {
    const w = await world({ lateFees: true });
    const g = await game(w);
    await meIn(w, g.id, true);
    await join(w, g.id, ['Casey', 'Devon', 'Emery']);
    for (const n of ['Casey', 'Devon', 'Emery']) await markPaid(w, g.id, n);
    w.app.now = g.start - 6 * HOUR;
    const r = await call(w, 'Emery', 'POST', `/api/sessions/${g.id}/withdraw`, {});
    expect(r.data.lateFee).toMatchObject({ paid: true });
    expect(await credit(w, 'Emery')).toBe(0);
  });
  it('Alex removing his own guest late from his own card leaves no debt on anyone and no money moves', async () => {
    const w = await world({ lateFees: true });
    const g = await game(w);
    await meIn(w, g.id, true);
    await join(w, g.id, ['Casey', 'Devon']);
    await addGuest(w, g.id, 'Alex');
    w.app.now = g.start - 6 * HOUR;
    // 4 in; removing Sam leaves 3, which for a player would keep the guest's $14 owed. Alex pays the venue: nothing is owed.
    const r = await call(w, 'Alex', 'POST', `/api/sessions/${g.id}/remove-guest`, {});
    expect(r.status, r.text).toBe(200);
    expect(r.data.lateOwesCents).toBeUndefined();
    const s = await adminGame(w, g.id);
    expect(s.confirmedCount).toBe(3);
    expect(s.roster.find((x: any) => x.isOrganizer).guest).toBeUndefined();
    expect(unpaidNames(s)).toEqual(['Casey', 'Devon']);
    for (const n of ['Casey', 'Devon']) expect(s.roster.find((x: any) => x.name === n).owesCents).toBe(1400);
    expect(await credit(w, 'Alex')).toBe(0);
  });
});

describe('Telegram', () => {
  async function withTelegram() {
    const bodies: any[] = [];
    const w = await world({ env: { SITE_URL: 'https://pickleball.juncaj.net', TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_CHAT_ID: '42' } });
    (w.app.env as any).TELEGRAM_FETCH = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    return { w, bodies };
  }
  it('adding and removing his own guest sends Alex nothing (from the Players sheet or his own card); a player removing theirs still pings', async () => {
    const { w, bodies } = await withTelegram();
    const g = await game(w);
    await meIn(w, g.id, true);
    await join(w, g.id, ['Blair', 'Casey', 'Devon']);
    bodies.length = 0;
    await addGuest(w, g.id, 'Alex');
    await removeGuest(w, g.id, 'Alex');
    await addGuest(w, g.id, 'Alex');
    expect((await call(w, 'Alex', 'POST', `/api/sessions/${g.id}/remove-guest`, {})).status).toBe(200);
    await w.app.settle();
    expect(bodies).toHaveLength(0);
    // A player's own Remove guest is unchanged: one line.
    await addGuest(w, g.id, 'Blair');
    expect((await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, {})).status).toBe(200);
    await w.app.settle();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].text).toMatch(/^Blair removed guest Sam from /);
  });
});
