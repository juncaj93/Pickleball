// Zip 160 (🎾160.paid): Open Venmo (and Copy Venmo @handle) on the Pay sheet send the player's I paid at once; the organizer gets ONE
// "Check Ryan's $14" card on Home when no Venmo email matched it within 5 minutes (at once for "Pays another way"); Paid and Not paid on it
// are the existing Mark paid / Didn't pay (games) and the ticket Paid / Didn't pay (tickets). Fake names, fake IDs.
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { activityText } from '../shared/activity';
import { CHECK_AFTER_MS, payCheckDue, payChecksShown, payCheckSub, payCheckTitle, venmoSaw, type PayCheck } from '../shared/payCheck';
import { buildTodo, homeBadgeCount } from '../src/pages/admin/todo';
import { formatShortDate } from '../shared/time';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { previewPin } from '../scripts/seed-preview-world';
import { buildSmallPreview } from '../scripts/preview-world-small';

const TZ = 'America/Detroit';
const SECRET = 'venmo-mail-secret-for-tests-0123456789abcdef';
type G = Awaited<ReturnType<typeof setupGroup>>;
let txn = 5200000000000000000n;

async function world() {
  const g = await setupGroup();
  g.app.env = { ...g.app.env, VENMO_MAIL_SECRET: SECRET };
  await g.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const games = (await g.organizer.call('GET', '/api/admin/dashboard')).data.sessions.filter((s: any) => Date.parse(s.startsAt) > g.app.now);
  return { g, game: games[0] as { id: string; startsAt: string } };
}
const dash = async (g: G) => (await g.organizer.call('GET', '/api/admin/dashboard')).data;
const checks = async (g: G): Promise<PayCheck[]> => (await dash(g)).payChecks ?? [];
const shownNow = async (g: G) => payChecksShown(await checks(g), g.app.now);
const join = async (g: G, name: string, id: string) => {
  const r = await (await playerPhone(g, name)).call('POST', `/api/sessions/${id}/join`, {});
  expect(r.status, r.text).toBe(200);
};
const claim = async (g: G, name: string, id: string, via?: 'venmo' | 'copy') => (await playerPhone(g, name)).call('POST', `/api/sessions/${id}/paid`, { paid: true, ...(via ? { via } : {}) });
const seat = (g: G, sid: string, name: string) =>
  g.app.db.raw.prepare('SELECT payment_status, payment_amount_cents, self_paid_at FROM session_players WHERE session_id = ? AND player_id = ?').get(sid, g.byName[name]) as Record<string, any>;
// The dashboard's own audit rows carry no game time, so History's " for Tue, Dec 15" is not part of these lines.
const history = async (g: G) => ((await dash(g)).audit as any[]).map((e) => activityText(e, TZ, 'Alex'));
const myGame = async (g: G, name: string, id: string) => ((await (await playerPhone(g, name)).call('GET', '/api/group')).data.sessions as any[]).find((s) => s.id === id)?.mine;
const venmo = async (g: G, note: string, amountCents: number, payer: string) => {
  const r = await g.organizer.call('POST', '/api/cron/venmo-email', { kind: 'payment', txnId: String(++txn), amountCents, payer, note, paidAtMs: g.app.now }, { 'X-Venmo-Secret': SECRET });
  await g.app.settle();
  return r.data.result as string;
};
const noteFor = (startsAt: string, name: string) => `Pickleball ${formatShortDate(startsAt, TZ).replace(/,/g, '')} - ${name}`;
const answer = (g: G, c: PayCheck, paid: boolean) =>
  c.kind === 'game'
    ? g.organizer.call('POST', `/api/admin/sessions/${c.sessionId}/payment`, { playerId: c.playerId, paid, seen: c.seen })
    : g.organizer.call('POST', `/api/admin/tournament/${c.tournamentId}/ticket`, { playerId: c.playerId, action: paid ? 'confirm' : 'reject', cents: c.cents });

describe('the player: Open Venmo, Copy handle and I paid are one I paid', () => {
  it('Open Venmo: paid at once ("Paid $14" on their card), History says "(Open Venmo)"', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    const r = await claim(g, 'Blair', game.id, 'venmo');
    expect(r.status, r.text).toBe(200);
    expect(seat(g, game.id, 'Blair')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400 });
    expect(seat(g, game.id, 'Blair').self_paid_at).not.toBeNull();
    const mine = await myGame(g, 'Blair', game.id);
    expect(mine).toMatchObject({ paymentStatus: 'paid', oweCents: 0 });
    expect(await history(g)).toContain('Blair paid $14 (Open Venmo)');
  });
  it('Copy Venmo @handle: the same, History says "(Copy Venmo)"', async () => {
    const { g, game } = await world();
    await join(g, 'Casey', game.id);
    expect((await claim(g, 'Casey', game.id, 'copy')).status).toBe(200);
    expect(seat(g, game.id, 'Casey').payment_status).toBe('paid');
    expect(await history(g)).toContain('Casey paid $14 (Copy Venmo)');
  });
  it('a double tap (Open Venmo, then I paid, then Copy) changes nothing after the first: one History line, one card', async () => {
    const { g, game } = await world();
    await join(g, 'Devon', game.id);
    const before = (await history(g)).length;
    expect((await claim(g, 'Devon', game.id, 'venmo')).status).toBe(200);
    const first = seat(g, game.id, 'Devon');
    for (const via of [undefined, 'copy', 'venmo'] as const) {
      const r = await claim(g, 'Devon', game.id, via);
      expect(r.status).toBe(200);
      expect(r.data.changed).toBe(false);
    }
    expect(seat(g, game.id, 'Devon')).toEqual(first);
    expect((await history(g)).length).toBe(before + 1);
    expect((await checks(g)).filter((c) => c.playerId === g.byName.Devon)).toHaveLength(1);
  });
  it('the plain I paid button: the same claim, the old History words', async () => {
    const { g, game } = await world();
    await join(g, 'Emery', game.id);
    expect((await claim(g, 'Emery', game.id)).status).toBe(200);
    expect(await history(g)).toContain('Emery marked their payment paid');
    expect((await checks(g)).map((c) => c.name)).toEqual(['Emery']);
  });
  it('an unknown "via" is ignored (a plain I paid), never an error', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    expect((await (await playerPhone(g, 'Blair')).call('POST', `/api/sessions/${game.id}/paid`, { paid: true, via: 'zelle' })).status).toBe(200);
    expect(await history(g)).toContain('Blair marked their payment paid');
  });
});

describe('the organizer: one Check card 5 minutes after the tap', () => {
  it('not before 5 minutes, then "Check Blair’s $14" with the day and "Opened Venmo, nothing in your email yet."', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    expect(await shownNow(g)).toEqual([]);
    g.app.advance(CHECK_AFTER_MS - 1000);
    expect(await shownNow(g)).toEqual([]);
    g.app.advance(1000);
    const [c] = await shownNow(g);
    expect(c).toMatchObject({ kind: 'game', name: 'Blair', cents: 1400, another: false, sessionId: game.id });
    expect(payCheckTitle(c)).toBe('Check Blair’s $14');
    expect(payCheckSub(c, TZ)).toBe(`${formatShortDate(game.startsAt, TZ)}. Opened Venmo, nothing in your email yet.`);
  });
  it('the Home list and the red number include it (the page clock decides, no new load)', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    const d = await dash(g);
    const at = Date.parse(d.now);
    expect(buildTodo(d, at).some((i) => i.kind === 'pay_check')).toBe(false);
    const later = at + CHECK_AFTER_MS;
    expect(buildTodo(d, later).filter((i) => i.kind === 'pay_check')).toHaveLength(1);
    expect(homeBadgeCount(d, {}, later)).toBe(homeBadgeCount(d, {}, at) + 1);
  });
  it('several stack, newest first', async () => {
    const { g, game } = await world();
    for (const n of ['Blair', 'Casey', 'Devon']) await join(g, n, game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    g.app.advance(60_000);
    await claim(g, 'Casey', game.id, 'copy');
    g.app.advance(60_000);
    await claim(g, 'Devon', game.id);
    g.app.advance(CHECK_AFTER_MS);
    expect((await shownNow(g)).map((c) => c.name)).toEqual(['Devon', 'Casey', 'Blair']);
  });
  it('Paid: the I paid is confirmed (Mark paid), the card goes', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    g.app.advance(CHECK_AFTER_MS);
    const [c] = await shownNow(g);
    const r = await answer(g, c, true);
    expect(r.status, r.text).toBe(200);
    expect(seat(g, game.id, 'Blair')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400, self_paid_at: null });
    expect(await checks(g)).toEqual([]);
  });
  it('Not paid: the seat owes again (their owe card and Pay come back), the card goes; their next Open Venmo claims again', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    g.app.advance(CHECK_AFTER_MS);
    const [c] = await shownNow(g);
    const r = await answer(g, c, false);
    expect(r.status, r.text).toBe(200);
    expect(seat(g, game.id, 'Blair')).toMatchObject({ payment_status: 'unpaid', self_paid_at: null });
    expect(await myGame(g, 'Blair', game.id)).toMatchObject({ paymentStatus: 'unpaid', oweCents: 1400 });
    expect(await checks(g)).toEqual([]);
    expect((await claim(g, 'Blair', game.id, 'venmo')).status).toBe(200);
    expect(seat(g, game.id, 'Blair').payment_status).toBe('paid');
  });
  it('a stale card (the seat changed since): Paid is refused with "look again", nothing moves', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    g.app.advance(CHECK_AFTER_MS);
    const [c] = await shownNow(g);
    // Blair drops out in between.
    expect((await (await playerPhone(g, 'Blair')).call('POST', `/api/sessions/${game.id}/withdraw`, {})).status).toBe(200);
    const r = await answer(g, c, true);
    expect(r.status).toBe(409);
  });
  it('the player never gets the old "Didn’t pay?": the server still answers an old page, the screen no longer has the link', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    const src = await import('node:fs').then((fs) => fs.readFileSync('src/pages/PlayerHome.tsx', 'utf8'));
    expect(src).not.toMatch(/Didn’t pay\?<|>\s*Didn’t pay\?\s*</);
    expect(src).not.toContain('didnt-pay');
  });
});

describe('a Venmo email seen for the claim: no card', () => {
  it('switch OFF: its "would mark paid" counts as seen (no card, the seat stays the player’s I paid)', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    expect(await venmo(g, noteFor(game.startsAt, 'Blair'), 1400, 'Blair Stone')).toBe('would_mark');
    g.app.advance(CHECK_AFTER_MS);
    expect(await checks(g)).toEqual([]);
    expect(seat(g, game.id, 'Blair').self_paid_at).not.toBeNull();
  });
  it('switch ON: the match confirms it (Mark paid), so there is nothing to check', async () => {
    const { g, game } = await world();
    expect((await g.organizer.call('PUT', '/api/admin/venmo-auto-paid-switch', { on: true })).status).toBe(200);
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    expect(await venmo(g, noteFor(game.startsAt, 'Blair'), 1400, 'Blair Stone')).toBe('marked_paid');
    g.app.advance(CHECK_AFTER_MS);
    expect(await checks(g)).toEqual([]);
    expect(seat(g, game.id, 'Blair').self_paid_at).toBeNull();
  });
  it('a different amount, or another player’s email, is not seen: the card shows', async () => {
    const { g, game } = await world();
    await join(g, 'Blair', game.id);
    await join(g, 'Casey', game.id);
    await claim(g, 'Blair', game.id, 'venmo');
    expect(await venmo(g, noteFor(game.startsAt, 'Casey'), 1400, 'Casey Jones')).toBe('would_mark');
    g.app.advance(CHECK_AFTER_MS);
    expect((await shownNow(g)).map((c) => c.name)).toEqual(['Blair']);
    expect(venmoSaw({ kind: 'game', playerId: 'p', sessionId: 's', cents: 1400 }, [{ playerId: 'p', sessionId: 's', tournamentId: null, amountCents: 1300 }])).toBe(false);
  });
});

describe('Pays another way (players.pays_another_way, migration 0036)', () => {
  it('the column: 0 for everyone, only 0 or 1', async () => {
    const { g } = await world();
    const cols = (g.app.db.raw.prepare('PRAGMA table_info(players)').all() as { name: string; notnull: number; dflt_value: unknown }[]).filter((c) => c.name === 'pays_another_way');
    expect(cols).toEqual([expect.objectContaining({ name: 'pays_another_way', notnull: 1, dflt_value: '0' })]);
    expect(g.app.db.raw.prepare('SELECT COUNT(*) AS n FROM players WHERE pays_another_way <> 0').get()).toEqual({ n: 0 });
    expect(() => g.app.db.raw.prepare('UPDATE players SET pays_another_way = 2').run()).toThrow();
  });
  it('the Players sheet switch saves it (organizer only), History notes it; the card shows at once and says "Tapped I paid."', async () => {
    const { g, game } = await world();
    const blair = await playerPhone(g, 'Blair');
    expect((await blair.call('PUT', `/api/admin/players/${g.byName.Blair}/pays-another-way`, { on: true })).status).toBe(401);
    expect((await g.organizer.call('PUT', `/api/admin/players/${g.byName.Blair}/pays-another-way`, { on: true })).status).toBe(200);
    expect((await dash(g)).players.find((p: any) => p.name === 'Blair').paysAnotherWay).toBe(true);
    expect(await history(g)).toContain('Alex turned on Pays another way for Blair');
    await join(g, 'Blair', game.id);
    await claim(g, 'Blair', game.id);
    const [c] = await shownNow(g);
    expect(c).toMatchObject({ name: 'Blair', another: true });
    expect(payCheckSub(c, TZ)).toBe(`${formatShortDate(game.startsAt, TZ)}. Tapped I paid.`);
    expect((await g.organizer.call('PUT', `/api/admin/players/${g.byName.Blair}/pays-another-way`, { on: false })).status).toBe(200);
    expect(await shownNow(g)).toEqual([]);
  });
});

describe('credit covered part: the claim and the card use what is still owed', () => {
  it('$5 credit on a $14 game: the I paid is $9, "Check Casey’s $9"', async () => {
    const { g, game } = await world();
    const pot = () => Number((g.app.db.raw.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE 0 END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL").get(g.byName.Casey) as { c: number }).c);
    expect((await g.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
    expect((await g.organizer.call('POST', `/api/admin/players/${g.byName.Casey}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Test credit', seen: pot() })).status).toBe(200);
    await join(g, 'Casey', game.id);
    expect((await myGame(g, 'Casey', game.id)).oweCents).toBe(900);
    expect((await claim(g, 'Casey', game.id, 'venmo')).status).toBe(200);
    expect(await history(g)).toContain('Casey paid $9 (Open Venmo)');
    g.app.advance(CHECK_AFTER_MS);
    const [c] = await shownNow(g);
    expect(c.cents).toBe(900);
    expect(payCheckTitle(c)).toBe('Check Casey’s $9');
    // The Venmo email for the $9 counts as seen (switch off).
    expect(await venmo(g, noteFor(game.startsAt, 'Casey'), 900, 'Casey Jones')).toBe('would_mark');
    expect(await checks(g)).toEqual([]);
  });
});

describe('tournament tickets: Lock in, then Open Venmo', () => {
  async function tour() {
    const w = await world();
    const { g } = w;
    expect((await g.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
    const created = await g.organizer.call('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: ['2026-11-10', '2026-11-12'], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
    expect(created.status, created.text).toBe(200);
    const tid = created.data.id as string;
    for (const n of ['Blair', 'Casey']) {
      const r = await (await playerPhone(g, n)).call('POST', '/api/tournament/signup', { tournamentId: tid, level: 300, dates: ['2026-11-12'] });
      expect(r.status, r.text).toBe(200);
    }
    expect((await g.organizer.call('PUT', `/api/admin/tournament/${tid}/date`, { date: '2026-11-12' })).status).toBe(200);
    const ticket = (name: string) => g.app.db.raw.prepare('SELECT * FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(tid, g.byName[name]) as Record<string, any> | undefined;
    const lockedIn = async () => ((await g.organizer.call('GET', '/api/admin/dashboard')).data.tournament?.lockedIn ?? null) as number | null;
    const lockThenVenmo = async (name: string, via: 'venmo' | 'copy' = 'venmo') => {
      const p = await playerPhone(g, name);
      const l = await p.call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: 1600 });
      expect(l.status, l.text).toBe(200);
      const r = await p.call('POST', '/api/tournament/paid', { tournamentId: tid, cents: l.data.dueCents, via });
      expect(r.status, r.text).toBe(200);
      return r.data;
    };
    return { ...w, tid, ticket, lockedIn, lockThenVenmo };
  }
  it('Open Venmo on the ticket: locked in at once (the trusted I paid), History "(Open Venmo)", card "Check Casey’s $16 ticket" after 5 minutes', async () => {
    const { g, tid, ticket, lockedIn, lockThenVenmo } = await tour();
    const before = await lockedIn();
    const out = await lockThenVenmo('Casey');
    expect(out.result).toBe('waiting');
    expect(ticket('Casey')).toMatchObject({ claim_cents: 1600 });
    expect(await lockedIn()).toBe((before ?? 0) + 1);
    expect(await history(g)).toContain('Casey paid $16 (Open Venmo) for a Winter Classic ticket');
    expect(await shownNow(g)).toEqual([]);
    g.app.advance(CHECK_AFTER_MS);
    const [c] = await shownNow(g);
    expect(c).toMatchObject({ kind: 'ticket', tournamentId: tid, name: 'Casey', cents: 1600 });
    expect(payCheckTitle(c)).toBe('Check Casey’s $16 ticket');
    expect(payCheckSub(c, TZ)).toBe('Thu, Nov 12. Opened Venmo, nothing in your email yet.');
  });
  it('Not paid releases the spot (the ticket Didn’t pay, as today); Paid confirms it', async () => {
    const { g, ticket, lockedIn, lockThenVenmo } = await tour();
    const before = await lockedIn();
    await lockThenVenmo('Casey');
    g.app.advance(60_000);
    await lockThenVenmo('Blair', 'copy');
    g.app.advance(CHECK_AFTER_MS);
    const cards = await shownNow(g);
    expect(cards.map((c) => c.name)).toEqual(['Blair', 'Casey']);
    const casey = cards.find((c) => c.name === 'Casey')!;
    const blair = cards.find((c) => c.name === 'Blair')!;
    expect((await answer(g, casey, false)).status).toBe(200);
    expect(ticket('Casey')).toMatchObject({ claim_cents: 0, paid_cents: 0 });
    expect(ticket('Casey')!.place).not.toBe('spot');
    expect((await answer(g, blair, true)).status).toBe(200);
    expect(ticket('Blair')).toMatchObject({ claim_cents: 0, paid_cents: 1600, place: 'spot' });
    expect(await lockedIn()).toBe((before ?? 0) + 1);
    expect(await checks(g)).toEqual([]);
  });
  it('the player drops out while the I paid waits: no Check card (the older "Dropped out" claim card has it, as for a game seat)', async () => {
    const { g, tid, lockThenVenmo } = await tour();
    await lockThenVenmo('Casey');
    const r = await (await playerPhone(g, 'Casey')).call('POST', '/api/tournament/back-out', { tournamentId: tid });
    expect(r.status, r.text).toBe(200);
    g.app.advance(CHECK_AFTER_MS);
    expect(await checks(g)).toEqual([]);
    const t = (await dash(g)).tournament;
    expect((t.tickets as any[]).find((k) => k.name === 'Casey')).toMatchObject({ out: true, claimCents: 1600 });
  });
  it('the ticket’s Venmo email (switch off) counts as seen: no card', async () => {
    const { g, lockThenVenmo } = await tour();
    await lockThenVenmo('Casey');
    expect(await venmo(g, 'Winter Classic ticket - Casey', 1600, 'Casey Jones')).toBe('would_mark');
    g.app.advance(CHECK_AFTER_MS);
    expect(await checks(g)).toEqual([]);
  });
});

describe('the rules, plain', () => {
  const base: PayCheck = { key: 'game:s:p', kind: 'game', playerId: 'p', name: 'Ryan', cents: 1400, at: '2026-12-15T23:00:00.000Z', another: false, sessionId: 's', startsAt: '2026-12-16T01:00:00.000Z' };
  it('due at exactly 5 minutes; "Pays another way" at once', () => {
    const at = Date.parse(base.at);
    expect(payCheckDue(base, at + CHECK_AFTER_MS - 1)).toBe(false);
    expect(payCheckDue(base, at + CHECK_AFTER_MS)).toBe(true);
    expect(payCheckDue({ ...base, another: true }, at)).toBe(true);
  });
  it('the words: "Check Ryan’s $14" / "Tue, Dec 15. Opened Venmo, nothing in your email yet."', () => {
    expect(payCheckTitle(base)).toBe('Check Ryan’s $14');
    expect(payCheckSub(base, TZ)).toBe('Tue, Dec 15. Opened Venmo, nothing in your email yet.');
    expect(payCheckTitle({ ...base, kind: 'ticket', name: 'Peter', cents: 1800 })).toBe('Check Peter’s $18 ticket');
    expect(payCheckSub({ ...base, kind: 'ticket', date: '2026-12-15', another: true }, TZ)).toBe('Tue, Dec 15. Tapped I paid.');
  });
});

// "No extra admin Home trips": on the calm preview world (every switch as on live), the dashboard makes the same number of trips with a claim
// waiting as without one (the Check list rides the shared trip), and stays within the speed guard's 4.
describe('speed: no new trip on admin Home', () => {
  it('admin Home trips are the same with an I paid waiting', async () => {
    const AT = Date.parse('2026-12-09T15:05:00.000Z');
    const { sql } = await buildSmallPreview(AT, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
    const raw = createNodeD1(':memory:');
    raw.raw.exec(sql);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    const env: Record<string, unknown> = { DB: countingDb(raw, c), PREVIEW_CALM: 'on' };
    async function call(method: string, path: string, cookie = '', body?: unknown) {
      const h = new Headers({ Origin: 'https://preview.example' });
      if (cookie) h.set('Cookie', cookie);
      if (body !== undefined) h.set('Content-Type', 'application/json');
      c.trips = 0;
      const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env as never, AT, () => {});
      return { status: res.status, text: await res.text(), trips: c.trips, cookies: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
    }
    const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookies;
    const home = async () => {
      await call('GET', '/api/admin/dashboard', admin);
      return call('GET', '/api/admin/dashboard', admin);
    };
    const before = await home();
    expect(before.status).toBe(200);
    // Every player who owes on a game: one taps Open Venmo.
    const d = JSON.parse(before.text);
    const owing = (d.sessions as any[]).flatMap((s) => (s.roster as any[]).filter((r) => r.status === 'confirmed' && r.paymentStatus === 'unpaid' && r.owesCents > 0 && !r.isOrganizer).map((r) => ({ s, r })));
    expect(owing.length).toBeGreaterThan(0);
    const { s, r } = owing[0];
    const phone = (await call('POST', '/api/me', '', { playerId: r.playerId })).cookies;
    const tap = await call('POST', `/api/sessions/${s.id}/paid`, phone, { paid: true, via: 'venmo' });
    expect(tap.status, tap.text).toBe(200);
    const after = await home();
    expect(JSON.parse(after.text).payChecks.map((x: PayCheck) => x.playerId)).toContain(r.playerId);
    expect(after.trips).toBe(before.trips);
    expect(after.trips).toBeLessThanOrEqual(4);
  });
});
