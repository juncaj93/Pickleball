// Zip 186 (🎾186.venmo): the Venmo card in Settings and on Home: Apply, Change game, Not pickleball, Ignore, and who a sender is. Made-up names only.
import { describe, expect, it } from 'vitest';
import type { VenmoRow } from '../shared/venmoAutoPaid';
import { activityText } from '../shared/activity';
import { unionTerms } from '../dev/nodeD1';
import { venmoHomeRead } from '../server/venmoCards';
import { noteSays } from '../shared/venmoMail';
import { firstNameFits, payerIs } from '../shared/venmoWho';
import { DAY } from './harness';
import { tournament, type World, world } from './zip175-world';

const MIN = 60_000;
const ok = (r: { status: number; text: string }) => expect(r.status, r.text).toBe(200);
const paid = (w: World, n: number, name: string) => {
  const s = w.seat(w.games[n].id, name);
  return s?.payment_status === 'paid' && !s.self_paid_at;
};
const owes = async (w: World, n: number, name: string) => (await w.dash()).sessions.find((s: any) => s.id === w.games[n].id).roster.find((r: any) => r.name === name)?.owesCents as number;
/** Everything that is money: seats, tickets, credit (without the times). */
const money = (w: World) =>
  JSON.stringify([
    w.app.db.raw.prepare('SELECT id, status, payment_status, payment_amount_cents, self_paid_at IS NULL AS mine, ext_paid_cents, ext_claim_cents, guest_name FROM session_players ORDER BY id').all(),
    w.app.db.raw.prepare('SELECT player_id, session_id, kind, reason, amount_cents FROM credit_ledger WHERE ended_at IS NULL ORDER BY id').all(),
    w.app.db.raw.prepare('SELECT tournament_id, player_id, price_cents, paid_cents, credit_cents, claim_cents FROM tournament_tickets ORDER BY id').all(),
  ]);
const senders = (w: World) => w.app.db.raw.prepare('SELECT payer, player_id, always_ignore FROM venmo_senders ORDER BY payer').all() as { payer: string; player_id: string | null; always_ignore: number }[];
const history = async (w: World) => ((await w.dash()).audit as any[]).map((e) => activityText(e, 'America/Detroit', 'Alex'));
/** Vic is in two games at $14 and sends $14 with a note nobody can read. */
async function vic(games = [0, 1], extra: string[] = []) {
  const w = await world({ players: ['Vic', 'Cam', ...extra] });
  for (const i of games) await w.join(w.games[i].id, 'Vic');
  w.app.advance(MIN);
  expect(await w.send({ from: 'Vic Lane', amount: '$14.00', note: 'dinner' })).toMatchObject({ result: 'no_match', reason: 'note' });
  w.app.advance(MIN);
  const [row] = await w.rows();
  return { w, row };
}
const more = async (w: World, id: string) => (await w.organizer.call('GET', `/api/admin/venmo/${id}`)).data;
const fit = (r: VenmoRow, name: string, sessionId?: string) => r.pick!.fits.find((f) => f.name === name && (!sessionId || f.sessionId === sessionId))!;
const applyBody = (f: { playerId: string; sessionId?: string; alsoId?: string; tournamentId?: string }, more = {}) => ({ action: 'apply', playerId: f.playerId, sessionId: f.sessionId, alsoId: f.alsoId, tournamentId: f.tournamentId, ...more });

describe('the Venmo card in Settings', () => {
  it('the last 2, newest on top; who, how much, when and why; organizer only', async () => {
    const { w } = await vic([0]);
    await w.send({ from: 'Dana Reed', amount: '$6.50', note: 'coffee' });
    w.app.advance(MIN);
    await w.join(w.games[0].id, 'Blair');
    await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' });
    const rows = await w.rows();
    expect(rows).toMatchObject([
      { name: 'Blair Stone', cents: 1400, state: 'paid', mine: true, status: expect.stringMatching(/^(Tue|Thu), \w{3} \d+ game$/) },
      { name: 'Dana Reed', cents: 650, state: 'ignored', aside: 'quiet', status: 'Ignored' },
    ]);
    expect(JSON.stringify([rows, w.log(), w.held()])).not.toMatch(/coffee|dinner/);
    expect(w.log().map((r) => r.payer)).toEqual(['Vic Lane', 'Dana Reed', 'Blair Stone']);
    const other = await w.phone('Blair');
    expect((await other.call('GET', '/api/admin/venmo')).status).toBe(401);
    expect((await other.call('GET', `/api/admin/venmo/${rows[0].id}`)).status).toBe(401);
  });
  it('the view-only PIN sees no payer and can tap nothing', async () => {
    const w = await world({ players: ['Vic'], env: { ORGANIZER_READONLY_PIN: '86420975' } });
    await w.join(w.games[0].id, 'Vic');
    await w.send({ from: 'Vic Lane', amount: '$14.00', note: 'dinner' });
    const [row] = await w.rows();
    const helper = w.app.client();
    ok(await helper.call('POST', '/api/admin/login', { pin: '86420975' }));
    expect((await helper.call('GET', '/api/admin/venmo')).data).toEqual({ rows: [] });
    expect((await helper.call('GET', `/api/admin/venmo/${row.id}`)).status).toBe(403);
    expect((await helper.call('POST', `/api/admin/venmo-card/${row.id}`, { action: 'ignore' })).status).toBeGreaterThanOrEqual(400);
    expect(w.held()).toHaveLength(1);
  });
  it('all paid: one small read, whatever the group has', async () => {
    const w = await world({ players: ['Vic'] });
    await w.join(w.games[0].id, 'Vic');
    await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' });
    const raw = w.app.db.raw as any;
    const real = raw.prepare.bind(raw);
    const asked: string[] = [];
    raw.prepare = (sql: string) => (asked.push(sql), real(sql));
    expect(await w.rows()).toHaveLength(1);
    raw.prepare = real;
    expect(asked.filter((q) => /venmo_|session_players|credit_ledger/.test(q))).toHaveLength(1);
  });
});

describe('what is offered', () => {
  it('likely opens by itself: their one game, or the only thing anybody owes; two games: closed, both in the list', async () => {
    const one = await vic([0]);
    expect(one.row.pick).toMatchObject({ likely: 0, player: { name: 'Vic' }, fits: [{ name: 'Vic', sessionId: one.w.games[0].id }] });
    const two = await vic([0, 1]);
    expect(two.row.pick!.likely).toBeUndefined();
    expect(two.row.pick!.fits.map((f) => f.sessionId)).toEqual(two.w.games.slice(0, 2).map((g) => g.id));
    // The same on Home.
    const [c] = await two.w.cards();
    expect(c).toMatchObject({ id: two.row.id, action: 'pick', why: 'note not readable' });
    expect(c.pick).toEqual(two.row.pick);
    // A stranger, and exactly one player owes exactly that.
    const w = await world({ players: ['Vic'] });
    await w.join(w.games[0].id, 'Vic');
    await w.send({ from: 'Robin Vale', amount: '$14.00', note: 'pickle' });
    const [r] = await w.rows();
    expect(r).toMatchObject({ status: 'Not marked · not a player', pick: { likely: 0 } });
    expect(r.pick!.player).toBeUndefined();
  });
  it('only the exact amount: never a part, never more, never the organizer', async () => {
    const w = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic', 'Alex');
    for (const amount of ['$13.00', '$15.00', '$42.00', '$7.00']) {
      await w.send({ from: 'Vic Lane', amount, note: 'x' });
      const [r] = await w.rows();
      expect(r.pick ?? (await more(w, r.id)).pick, amount).toMatchObject({ player: { name: 'Vic' }, fits: [] });
      const before = money(w);
      expect((await w.act(r.id, { action: 'apply', playerId: w.byName.Vic, sessionId: w.games[0].id })).status).toBe(409);
      expect((await w.act(r.id, { action: 'apply', playerId: w.byName.Alex, sessionId: w.games[0].id })).status).toBe(409);
      expect(money(w)).toBe(before);
    }
  });
  it('a player with a guest: $28 is both, $14 is one share; credit counts', async () => {
    const w = await world({ players: ['Vic'] });
    await w.credit('Casey', 500);
    await w.join(w.games[0].id, 'Vic', 'Casey');
    await w.guest(w.games[0].id, 'Vic', 'Pat');
    await w.send({ from: 'Robin Vale', amount: '$28.00', note: 'pickle' });
    expect((await w.rows())[0].pick!.fits.map((f) => f.name)).toEqual(['Vic']);
    await w.send({ from: 'Robin Vale', amount: '$9.00', note: 'pickle' });
    const [r] = await w.rows();
    expect(r.pick!.fits.map((f) => f.name)).toEqual(['Casey']);
    ok(await w.act(r.id, applyBody(r.pick!.fits[0])));
    expect(paid(w, 0, 'Casey')).toBe(true);
    await w.send({ from: 'Vic Lane', amount: '$14.00', note: 'x' });
    const [v] = await w.rows();
    ok(await w.act(v.id, applyBody(fit(v, 'Vic'))));
    expect(await owes(w, 0, 'Vic')).toBe(1400);
  });
});

describe('Apply', () => {
  it('marks that game once, the same as his own Mark paid; green in Settings, gone from Home; History says he did it', async () => {
    const { w, row } = await vic();
    const byHand = await world({ players: ['Vic', 'Cam'] });
    for (const i of [0, 1]) await byHand.join(byHand.games[i].id, 'Vic');
    await byHand.markPaid(byHand.games[1].id, 'Vic');
    ok(await w.act(row.id, applyBody(fit(row, 'Vic', w.games[1].id))));
    expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')]).toEqual([false, true]);
    const seat = (x: World) => (({ payment_status, payment_amount_cents, self_paid_at }) => ({ payment_status, payment_amount_cents, self_paid_at }))(x.seat(x.games[1].id, 'Vic'));
    expect(seat(w)).toEqual(seat(byHand));
    expect(await w.cards()).toEqual([]);
    expect((await w.rows())[0]).toMatchObject({ id: row.id, state: 'paid', mine: true, status: expect.stringMatching(/ game$/) });
    expect((await history(w))[0]).toMatch(/^Alex marked Vic paid/);
    expect(w.telegrams).toEqual([]);
  });
  it('tapped twice, on two screens, for two games, at any moment: one seat, never two', async () => {
    for (let gap = 0; gap < 24; gap += 2) {
      const { w, row } = await vic();
      const db = w.app.env.DB as any;
      const turn = () => new Promise<void>((r) => setImmediate(r));
      const wrap = (st: any): any => ({ real: st, bind: (...a: unknown[]) => wrap(st.bind(...a)), first: async () => (await turn(), st.first()), all: async () => (await turn(), st.all()), run: async () => (await turn(), st.run()) });
      w.app.env = { ...w.app.env, DB: { ...db, prepare: (s: string) => wrap(db.prepare(s)), batch: async (l: any[]) => (await turn(), db.batch(l.map((x) => x.real ?? x))) } };
      const later = async () => {
        for (let i = 0; i < gap * 3; i++) await turn();
        return w.act(row.id, applyBody(fit(row, 'Vic', w.games[1].id)));
      };
      const r = await Promise.all([w.act(row.id, applyBody(fit(row, 'Vic', w.games[0].id))), later()]);
      w.app.env = { ...w.app.env, DB: db };
      expect(r.map((x) => x.status).sort(), `gap ${gap}`).toEqual([200, 409]);
      expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')].filter(Boolean), `gap ${gap}`).toHaveLength(1);
      expect(w.log()[0].reason).toBe('applied');
    }
  }, 60_000);
  it('the site stops right after the mark: the next tap sees it and never marks a second seat', async () => {
    const { w, row } = await vic();
    w.app.db.raw.exec("CREATE TRIGGER broken BEFORE INSERT ON admin_audit_log WHEN NEW.action = 'marked_paid' BEGIN SELECT RAISE(ABORT, 'broken'); END; CREATE TRIGGER broken2 BEFORE UPDATE OF player_id ON venmo_seen WHEN NEW.player_id IS NULL BEGIN SELECT RAISE(ABORT, 'broken'); END");
    expect((await w.act(row.id, applyBody(fit(row, 'Vic', w.games[0].id)))).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER broken; DROP TRIGGER broken2');
    expect(paid(w, 0, 'Vic')).toBe(true);
    w.app.advance(40_000);
    expect((await w.act(row.id, applyBody(fit(row, 'Vic', w.games[1].id)))).status).toBe(409);
    expect(paid(w, 1, 'Vic')).toBe(false);
  });
  it('the price changed since the list was drawn, or the seat was paid: refused, and the payment still waits', async () => {
    const { w, row } = await vic();
    const f = fit(row, 'Vic', w.games[0].id);
    await w.guest(w.games[0].id, 'Vic', 'Pat');
    // The second game is paid with credit; his own share of the first is still exactly $14.
    await w.credit('Vic', 1400);
    ok(await (await w.phone('Vic')).call('POST', `/api/sessions/${w.games[1].id}/use-credit`, {}));
    w.app.advance(MIN);
    expect((await w.act(row.id, applyBody(fit(row, 'Vic', w.games[1].id)))).status).toBe(409);
    ok(await w.act(row.id, applyBody(f)));
    expect(await owes(w, 0, 'Vic')).toBe(1400);
  });
  it('a ticket; a made-up call without a game', async () => {
    const w = await world();
    const t = await tournament(w, ['Casey']);
    await w.send({ from: 'Casey Lane', amount: '$16.00', note: 'x' });
    const [r] = await w.rows();
    expect(r.pick).toMatchObject({ likely: 0, fits: [{ name: 'Casey', tournamentId: t.tid, label: 'Winter Classic' }] });
    expect((await w.act(r.id, { action: 'apply', playerId: w.byName.Casey })).status).toBe(400);
    ok(await w.act(r.id, applyBody(r.pick!.fits[0])));
    expect(t.ticket('Casey')).toMatchObject({ paid_cents: 1600 });
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', mine: true, status: 'Winter Classic' });
  });
});

describe('one decision, wherever it is made', () => {
  it('marked paid on the game itself: green check in Settings, no card, and nothing to take off here', async () => {
    const { w, row } = await vic([0]);
    await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic', at: 1 });
    const w2 = await world({ players: ['Vic'] });
    await w2.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' });
    w2.app.advance(MIN);
    await w2.join(w2.games[0].id, 'Vic');
    await w2.markPaid(w2.games[0].id, 'Vic');
    expect(await w2.cards()).toEqual([]);
    const [r] = await w2.rows();
    expect(r).toMatchObject({ state: 'paid', status: expect.stringMatching(/ game$/) });
    expect(r).not.toHaveProperty('mine');
    for (const body of [{ action: 'not_pickleball' }, { action: 'ignore' }, applyBody({ playerId: w2.byName.Vic, sessionId: w2.games[1].id }, { change: true })]) expect((await w2.act(r.id, body)).status).toBe(409);
    expect(paid(w2, 0, 'Vic')).toBe(true);
    expect(row.state).toBe('open');
  });
  it('Ignore and Undo ignore, on either screen', async () => {
    const { w, row } = await vic();
    const before = money(w);
    ok(await w.act(row.id, { action: 'ignore' }));
    expect(await w.cards()).toEqual([]);
    expect((await w.rows())[0]).toMatchObject({ state: 'ignored', status: 'Ignored' });
    expect((await w.act(row.id, { action: 'ignore' })).data).toEqual({ ok: true, changed: false });
    expect((await w.act(row.id, applyBody(fit(row, 'Vic')))).status).toBe(409);
    ok(await w.act(row.id, { action: 'undo_ignore' }));
    expect(await w.cards()).toMatchObject([{ id: row.id, payer: 'Vic Lane', why: 'note not readable' }]);
    expect((await w.rows())[0]).toMatchObject({ state: 'open', status: 'Not marked · note not readable' });
    expect(money(w)).toBe(before);
    ok(await w.act(row.id, applyBody(fit(row, 'Vic'))));
    expect((await w.act(row.id, { action: 'ignore' })).status).toBe(409);
    // Older than a card may get: back in Settings only.
    const old = await vic();
    ok(await old.w.act(old.row.id, { action: 'ignore' }));
    old.w.app.advance(15 * DAY);
    ok(await old.w.act(old.row.id, { action: 'undo_ignore' }));
    expect(await old.w.cards()).toEqual([]);
    expect((await old.w.rows())[0].state).toBe('open');
  });
  it('a second payment: only Ignore, and Apply is refused', async () => {
    const w = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
    await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' });
    w.app.advance(MIN);
    await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' });
    const [r] = await w.rows();
    expect(r).toMatchObject({ state: 'open', only: true, status: 'Not marked · already paid' });
    expect((await w.act(r.id, applyBody({ playerId: w.byName.Vic, sessionId: w.games[1].id }))).status).toBe(409);
    expect(paid(w, 1, 'Vic')).toBe(false);
    ok(await w.act(r.id, { action: 'ignore' }));
    expect((await w.rows())[0].state).toBe('ignored');
    ok(await w.act(r.id, { action: 'undo_ignore' }));
    expect(await w.cards()).toMatchObject([{ action: 'again' }]);
  });
  it('the switch off: nothing on Home; Settings still shows it, and he can apply it', async () => {
    const w = await world({ on: false, players: ['Vic'] });
    await w.join(w.games[0].id, 'Vic');
    expect((await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' })).result).toBe('would_mark');
    expect(await w.cards()).toEqual([]);
    const [r] = await w.rows();
    expect(r).toMatchObject({ state: 'open', status: 'Not marked · auto-paid is off', pick: { likely: 0 } });
    ok(await w.act(r.id, applyBody(r.pick!.fits[0])));
    expect(paid(w, 0, 'Vic')).toBe(true);
    expect((await w.rows())[0].state).toBe('paid');
  });
});

describe('Not pickleball and Change game', () => {
  const auto = async () => {
    const w = await world({ players: ['Cam'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Cam');
    w.app.advance(MIN);
    const before = money(w);
    expect((await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' })).result).toBe('marked_paid');
    w.app.advance(MIN);
    return { w, before, row: (await w.rows())[0] };
  };
  it('an automatic one: the words say what is owed again, and exactly that comes back', async () => {
    const { w, before, row } = await auto();
    const o = await more(w, row.id);
    expect(o.undo).toMatch(/^Cam will owe \$14 for \w{3} \d+ again\.$/);
    expect(o.pick.fits.map((f: any) => f.sessionId)).toEqual([w.games[1].id]);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect(money(w)).toBe(before);
    expect((await w.rows())[0]).toMatchObject({ state: 'ignored', status: 'Ignored' });
    expect((await w.act(row.id, { action: 'not_pickleball' })).status).toBe(409);
    ok(await w.act(row.id, { action: 'undo_ignore' }));
    expect((await w.rows())[0]).toMatchObject({ state: 'open', status: 'Not marked · mark taken off' });
    expect(await w.cards()).toHaveLength(1);
  });
  it('Change game: off the first, on the second, in one tap; and again back', async () => {
    const { w, row } = await auto();
    for (const [n, from] of [[1, 0], [0, 1]]) {
      const o = await more(w, row.id);
      ok(await w.act(row.id, applyBody(o.pick.fits[0], { change: true })));
      expect([paid(w, n, 'Cam'), paid(w, from, 'Cam')]).toEqual([true, false]);
      w.app.advance(MIN);
    }
    expect(w.held()).toEqual([]);
    expect(await w.cards()).toEqual([]);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect([paid(w, 0, 'Cam'), paid(w, 1, 'Cam')]).toEqual([false, false]);
  });
  it('Change game to somebody else, and to a ticket', async () => {
    const w = await world({ players: ['Cam'] });
    const t = await tournament(w, ['Cam'], 1400);
    await w.join(w.games[0].id, 'Cam', 'Blair');
    await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' });
    w.app.advance(MIN);
    const [row] = await w.rows();
    const names = (await more(w, row.id)).pick.fits.map((f: any) => `${f.name} ${f.tournamentId ? 'ticket' : 'game'}`);
    expect(names).toEqual(['Blair game', 'Cam ticket']);
    ok(await w.act(row.id, applyBody({ playerId: w.byName.Cam, tournamentId: t.tid }, { change: true })));
    expect(paid(w, 0, 'Cam')).toBe(false);
    expect(t.ticket('Cam')).toMatchObject({ paid_cents: 1400 });
    w.app.advance(MIN);
    expect((await more(w, row.id)).undo).toBe('Cam will owe $14 for Winter Classic again.');
    ok(await w.act(row.id, applyBody({ playerId: w.byName.Blair, sessionId: w.games[0].id }, { change: true, other: true })));
    expect(t.ticket('Cam')?.paid_cents ?? 0).toBe(0);
    expect(paid(w, 0, 'Blair')).toBe(true);
    expect((await history(w)).join('\n')).toMatch(/marked Cam unpaid \$14(\.00)? for the Winter Classic/);
  });
  it('the new game does not take it: nothing moves', async () => {
    const { w, row } = await auto();
    await w.markPaid(w.games[1].id, 'Cam');
    const before = money(w);
    expect((await w.act(row.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[1].id }, { change: true }))).status).toBe(409);
    expect(money(w)).toBe(before);
    expect((await w.rows())[0].state).toBe('paid');
  });
  it('the new mark fails after the old one came off: a plain unmarked payment, on Home and in Settings', async () => {
    const { w, row } = await auto();
    w.app.db.raw.exec(`CREATE TRIGGER race BEFORE UPDATE OF payment_status ON session_players WHEN NEW.session_id = '${w.games[1].id}' BEGIN SELECT RAISE(ABORT, 'broken'); END`);
    expect((await w.act(row.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[1].id }, { change: true }))).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER race');
    expect([paid(w, 0, 'Cam'), paid(w, 1, 'Cam')]).toEqual([false, false]);
    expect((await w.rows())[0]).toMatchObject({ state: 'open', status: 'Not marked · mark taken off' });
    expect(await w.cards()).toHaveLength(1);
    ok(await w.act(row.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[1].id })));
  });
  it('changed since (a guest added, a canceled game): refused plainly, nothing moves', async () => {
    for (const change of ['guest', 'cancel'] as const) {
      const { w, row } = await auto();
      const id = w.games[0].id;
      if (change === 'guest') await w.guest(id, 'Cam', 'Pat');
      else ok(await w.organizer.call('POST', `/api/admin/sessions/${id}/decision`, { decision: 'cancel', confirm: true }));
      const before = money(w);
      const o = await more(w, row.id);
      expect(o.undo, change).toBeNull();
      expect(o.stuck, change).toMatch(/^This changed since\. Look at the game\.$/);
      expect((await w.act(row.id, { action: 'not_pickleball' })).status, change).toBe(409);
      expect(money(w), change).toBe(before);
      expect((await w.rows())[0].state).toBe('paid');
    }
  });
  it('a player and a guest, each share paid by its own payment: the last one comes off alone', async () => {
    const w = await world({ players: ['Cam'] });
    await w.join(w.games[0].id, 'Cam');
    await w.guest(w.games[0].id, 'Cam', 'Pat');
    for (let i = 0; i < 2; i++) {
      w.app.advance(MIN);
      expect((await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' })).result).toBe('marked_paid');
    }
    expect(paid(w, 0, 'Cam')).toBe(true);
    w.app.advance(MIN);
    const [last, first] = await w.rows();
    expect((await more(w, first.id)).undo).toBeNull();
    expect((await more(w, last.id)).undo).toMatch(/^Cam will owe \$14 for/);
    ok(await w.act(last.id, { action: 'not_pickleball' }));
    expect(await owes(w, 0, 'Cam')).toBe(1400);
    const pot = w.pot('Cam');
    expect(pot).toBe(0);
  });
  it('an I paid the email confirmed, and extra court time paid with the game: all of it is owed again', async () => {
    const w = await world({ players: ['Cam'] });
    await w.on('extended-time');
    await w.join(w.games[0].id, 'Cam');
    await w.iPaid(w.games[0].id, 'Cam');
    w.app.advance(MIN);
    await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' });
    w.app.advance(MIN);
    const [row] = await w.rows();
    expect((await more(w, row.id)).undo).toMatch(/^Cam will owe \$14/);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect(await owes(w, 0, 'Cam')).toBe(1400);
  });
  it('after a lower final price it says that price, and the $3 back goes too', async () => {
    const w = await world({ players: ['Cam'] });
    const id = w.games[0].id;
    await w.join(id, 'Cam', 'Blair', 'Casey', 'Devon', 'Emery');
    await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' });
    expect(await w.finalize(id)).toBe(1100);
    expect(w.pot('Cam')).toBe(300);
    const [row] = await w.rows();
    const o = await more(w, row.id);
    if (o.undo) {
      expect(o.undo).toMatch(/^Cam will owe \$11 for/);
      ok(await w.act(row.id, { action: 'not_pickleball' }));
      expect(await owes(w, 0, 'Cam')).toBe(1100);
      expect(w.pot('Cam')).toBe(0);
    } else expect(paid(w, 0, 'Cam')).toBe(true);
  });
  it('one marked by the version before this one (no payment id in History) comes off the same way', async () => {
    const { w, before, row } = await auto();
    w.app.db.raw.exec("UPDATE admin_audit_log SET details_json = json_remove(details_json, '$.venmoId')");
    expect((await more(w, row.id)).undo).toMatch(/^Cam will owe \$14/);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect(money(w)).toBe(before);
  });
  it('the money by hand rule still holds after an undo: the next payment for that game is marked, not called a second one', async () => {
    const { w, row } = await auto();
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    w.app.advance(MIN);
    expect((await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' })).result).toBe('marked_paid');
    w.app.advance(MIN);
    await w.send({ from: 'Cam Porter', amount: '$14.00', who: 'Cam' });
    expect(await w.cards()).toMatchObject([{ action: 'again' }]);
  });
});

describe('one payment, two games (F)', () => {
  const both = async () => {
    const w = await world({ players: ['Cam'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Cam');
    w.app.advance(MIN);
    const before = money(w);
    const days = [0, 1].map((i) => w.note(i, 'Cam').replace(/^Pickleball | - Cam$/g, ''));
    expect((await w.send({ from: 'Cam Porter', amount: '$28.00', note: `Pickleball ${days.join(', ')} - Cam` })).result).toBe('marked_paid');
    w.app.advance(MIN);
    return { w, before, row: (await w.rows())[0] };
  };
  it('both games are shown, and Not pickleball takes both off together', async () => {
    const { w, before, row } = await both();
    expect(row).toMatchObject({ status: '2 games', days: [expect.stringMatching(/^\w{3}, \w{3} \d+$/), expect.any(String)], mine: true });
    const o = (await w.organizer.call('GET', `/api/admin/venmo/${row.id}`)).data;
    expect(o.undo).toMatch(/^Cam will owe \$28 for \w{3} \d+ and \w{3} \d+ again\.$/);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect(money(w)).toBe(before);
  });
  it('one of the two changed since: neither comes off', async () => {
    const { w, row } = await both();
    ok(await w.organizer.call('POST', `/api/admin/sessions/${w.games[1].id}/payment`, { playerId: w.byName.Cam, paid: false }));
    const before = money(w);
    expect((await w.act(row.id, { action: 'not_pickleball' })).status).toBe(409);
    expect(money(w)).toBe(before);
    expect(paid(w, 0, 'Cam')).toBe(true);
  });
  it('the second one is refused at that very moment: the first is put back', async () => {
    const { w, row } = await both();
    const before = money(w);
    w.app.db.raw.exec(`CREATE TRIGGER race BEFORE UPDATE OF payment_status ON session_players WHEN NEW.session_id = '${w.games[1].id}' BEGIN SELECT RAISE(ABORT, 'broken'); END`);
    expect((await w.act(row.id, { action: 'not_pickleball' })).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER race');
    expect(money(w)).toBe(before);
    expect((await w.rows())[0].state).toBe('paid');
    // And it can still be taken off later.
    w.app.advance(MIN);
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect([paid(w, 0, 'Cam'), paid(w, 1, 'Cam')]).toEqual([false, false]);
  });
});

describe('remembering a sender (E)', () => {
  it('Apply teaches the Venmo name; the next payment is marked like their own name', async () => {
    const w = await world({ players: ['Michael', 'Michael N.'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Michael', 'Michael N.');
    await w.send({ from: 'Michael Nercesian', amount: '$14.00', note: 'x' });
    const [r] = await w.rows();
    expect(r.pick!.player).toBeUndefined();
    expect(r.status).toBe('Not marked · note not readable');
    ok(await w.act(r.id, applyBody(fit(r, 'Michael', w.games[0].id))));
    expect(senders(w)).toEqual([{ payer: 'michael nercesian', player_id: w.byName.Michael, always_ignore: 0 }]);
    w.app.advance(DAY);
    expect((await w.send({ from: 'MICHAEL  Nercesian', amount: '$14.00', note: 'pickleball' })).result).toBe('marked_paid');
    expect([paid(w, 1, 'Michael'), paid(w, 1, 'Michael N.')]).toEqual([true, false]);
  });
  it('never from money for someone else, a name that does not fit, or another player’s own name', async () => {
    const w = await world({ players: ['Vic', 'Cam', 'Robin'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic', 'Cam', 'Robin');
    const send = async (from: string) => {
      w.app.advance(MIN);
      await w.send({ from, amount: '$14.00', note: 'dinner + pickle ' });
      return (await w.rows())[0];
    };
    const a = await send('Vic Lane');
    ok(await w.act(a.id, applyBody(fit(a, 'Cam'), { other: true })));
    const b = await send('Dana Reed');
    ok(await w.act(b.id, applyBody(fit(b, 'Vic'))));
    const c = await send('Cam Porter');
    ok(await w.act(c.id, applyBody(fit(c, 'Robin'))));
    expect(senders(w)).toEqual([]);
  });
  it('Change game and Not pickleball forget what that payment taught, and only that', async () => {
    const w = await world({ players: ['Mike', 'Cam'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Mike', 'Cam');
    for (const end of ['not', 'change'] as const) {
      w.app.advance(MIN);
      await w.send({ from: 'Mike Vale', amount: '$14.00', note: 'x' });
      const [r] = await w.rows();
      ok(await w.act(r.id, applyBody(fit(r, 'Mike'))));
      expect(senders(w)).toHaveLength(1);
      w.app.advance(MIN);
      if (end === 'not') ok(await w.act(r.id, { action: 'not_pickleball' }));
      else ok(await w.act(r.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[0].id }, { change: true, other: true })));
      expect(senders(w)).toEqual([]);
    }
  });
  it('the saved Venmo username comes first', () => {
    const p = (id: string, display_name: string, venmo_handle: string | null = null, taught = false) => ({ id, display_name, venmo_handle, taught });
    expect(payerIs([p('a', 'Michael', 'michaelnercesian'), p('b', 'Michael N.')], 'Michael Nercesian', [])?.player.id).toBe('a');
    expect(payerIs([p('a', 'Michael', null, true), p('b', 'Michael N.')], 'Michael Nercesian', [])?.player.id).toBe('a');
    expect(payerIs([p('a', 'Michael'), p('b', 'Michael N.')], 'Michael Nercesian', [])).toBeNull();
    for (const [site, venmo, yes] of [['Mike', 'Mike Vale', true], ['Chris', 'Christopher Lee', true], ['Christopher', 'Chris Lee', true], ['Vic', 'Dana Reed', false], ['Sam', 'Tom Samson', false]] as const) expect(firstNameFits(site, venmo), `${site} ${venmo}`).toBe(yes);
  });
  it('Always ignore: only on the 3rd payment of someone who is no player, and only if tapped', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    const send = async (note = 'pickle', amount = '$20.00') => {
      w.app.advance(MIN);
      const r = await w.send({ from: 'Dana Reed', amount, note });
      return { r, row: (await w.rows())[0], cards: await w.cards() };
    };
    for (let i = 0; i < 2; i++) {
      const { row, cards } = await send();
      expect(row.pick).not.toHaveProperty('always');
      expect(cards[0].pick).not.toHaveProperty('always');
      ok(await w.act(row.id, { action: 'ignore' }));
    }
    const third = await send();
    expect(third.row.pick!.always).toBe('Dana');
    expect(third.cards[0].pick!.always).toBe('Dana');
    ok(await w.act(third.row.id, { action: 'always_ignore' }));
    expect(senders(w)).toEqual([{ payer: 'dana reed', player_id: null, always_ignore: 1 }]);
    // The next ones: Ignored in Settings, nothing on Home, whatever they say (Alex, Dec 23) and whatever they are worth.
    for (const [words, amount] of [['x', '$20.00'], ['🥒', '$20.00'], ['tourney', '$14.00'], ['Pickleball for Blair', '$14.00']]) {
      const next = await send(words, amount);
      expect(next.row, words).toMatchObject({ state: 'ignored', status: 'Ignored', aside: 'always' });
      expect(next.cards, words).toEqual([]);
    }
    // One of them can still be applied, and that does not turn it off.
    const one = await send('🥒', '$14.00');
    ok(await w.act(one.row.id, applyBody((await more(w, one.row.id)).pick.fits[0], { other: true })));
    expect(paid(w, 0, 'Blair')).toBe(true);
    // Undo ignore turns it off: that one is open in Settings, and the next one with pickleball words is a card again.
    const again = await send();
    ok(await w.act(again.row.id, { action: 'undo_ignore' }));
    expect(senders(w)).toEqual([]);
    expect((await w.rows())[0].state).toBe('open');
    expect(await w.cards()).toEqual([]);
    expect((await send()).cards).toHaveLength(1);
  });
  it('never for a player, however often he ignores them', async () => {
    const w = await world({ players: ['Vic'] });
    for (let i = 0; i < 4; i++) {
      w.app.advance(MIN);
      await w.send({ from: 'Vic Lane', amount: '$20.00', note: 'pickle' });
      const [r] = await w.rows();
      expect(r.pick).not.toHaveProperty('always');
      ok(await w.act(r.id, { action: 'ignore' }));
    }
    w.app.advance(MIN);
    await w.send({ from: 'Vic Lane', amount: '$20.00', note: 'pickle' });
    expect((await w.act((await w.rows())[0].id, { action: 'always_ignore' })).status).toBe(409);
    expect(senders(w)).toEqual([]);
  });
});

describe('which payments get a card on Home (Alex, Dec 23)', () => {
  /** Sends one, and says where it went. */
  const where = async (w: World, m: { from: string; amount: string; note: string }) => {
    w.app.advance(MIN);
    const r = await w.send(m);
    const [row] = await w.rows();
    const card = (await w.cards()).find((c) => c.id === row.id);
    return `${r.result === 'marked_paid' ? 'marked' : card ? 'card' : 'no card'}, ${row.state}${row.aside ? ` (${row.aside})` : ''}`;
  };
  const CARD = 'card, open';
  const NONE = 'no card, ignored (quiet)';
  it('1. a player and exactly what they owe, one thing or several added together, with a note nobody can read', async () => {
    const w = await world({ players: ['Vic', 'Christopher', 'Robin S.', 'Robin T.'] });
    await w.on('extended-time');
    const t = await tournament(w, ['Vic']);
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic', 'Christopher', 'Robin S.');
    const vicSends = (amount: string) => where(w, { from: 'Vic Lane', amount, note: 'dinner' });
    // A game; two games; a ticket; a game and the ticket; both games and the ticket.
    for (const amount of ['$14.00', '$28.00', '$16.00', '$30.00', '$44.00']) expect(await vicSends(amount), amount).toBe(CARD);
    // Not what he owes.
    for (const amount of ['$13.00', '$15.00', '$20.00', '$42.00', '$2.00']) expect(await vicSends(amount), amount).toBe(NONE);
    expect(t.ticket('Vic')?.paid_cents ?? 0).toBe(0);
    // Only the first name fits, or two players have the name: maybe theirs, so he sees it.
    expect(await where(w, { from: 'Chris Vance', amount: '$14.00', note: 'x' })).toBe(CARD);
    expect(await where(w, { from: 'Robin', amount: '$14.00', note: 'x' })).toBe(CARD);
    // No player, though somebody owes exactly that; and Alex himself.
    expect(await where(w, { from: 'Dana Reed', amount: '$14.00', note: 'x' })).toBe(NONE);
    expect(await where(w, { from: 'Alex Doe', amount: '$14.00', note: 'x' })).toBe(NONE);
  });
  it('1. a guest’s share, an I paid that waits, credit, and nothing owed', async () => {
    const w = await world({ players: ['Vic'] });
    await w.credit('Casey', 500);
    await w.join(w.games[0].id, 'Vic', 'Casey', 'Blair');
    await w.guest(w.games[0].id, 'Vic', 'Pat');
    await w.iPaid(w.games[0].id, 'Vic');
    for (const amount of ['$28.00', '$14.00']) expect(await where(w, { from: 'Vic Lane', amount, note: 'x' }), amount).toBe(CARD);
    expect(await where(w, { from: 'Casey Jones', amount: '$9.00', note: 'x' })).toBe(CARD);
    expect(await where(w, { from: 'Casey Jones', amount: '$14.00', note: 'x' })).toBe(NONE);
    await w.markPaid(w.games[0].id, 'Blair');
    expect(await where(w, { from: 'Blair Stone', amount: '$14.00', note: 'x' })).toBe(NONE);
  });
  it('2. pickleball or tournament words or emoji, from anybody, for any amount', async () => {
    const w = await world({ players: ['Vic'] });
    await w.join(w.games[0].id, 'Vic');
    for (const note of ['pickle', 'Pickleball Tuesday!', 'pickle ball', '🎾', '🥒', '🏓 thx', 'tournament', 'Tourney fee', 'For Vic: Pickleball Tue Nov 3 - Vic', 'Pickleball Tue Nov 3 - Dana and Vic'])
      for (const from of ['Dana Reed', 'Vic Lane']) expect(await where(w, { from, amount: '$20.00', note }), `${from}: ${note}`).toBe(CARD);
    for (const note of ['pizza', '🍕', 'thanks', 'rent', 'tennis lesson', '']) expect(await where(w, { from: 'Dana Reed', amount: '$20.00', note }), note).toBe(NONE);
    // The words themselves are nowhere.
    expect(JSON.stringify([w.log(), w.held()])).not.toMatch(/pizza|rent|Tuesday!|thx|\bfee\b/);
    // A sender's name with the word in it says nothing.
    expect(await where(w, { from: 'Dill Pickle', amount: '$20.00', note: 'pizza' })).toBe(NONE);
  });
  it('3. a second payment, as before; and the money he marked by hand first stays quiet', async () => {
    const w = await world({ players: ['Vic'] });
    await w.join(w.games[0].id, 'Vic', 'Blair');
    const note = w.note(0, 'Vic');
    expect(await where(w, { from: 'Vic Lane', amount: '$14.00', note })).toBe('marked, paid');
    expect(await where(w, { from: 'Vic Lane', amount: '$14.00', note })).toBe(CARD);
    expect((await w.cards()).map((c) => c.action)).toEqual(['again']);
    await w.markPaid(w.games[0].id, 'Blair');
    expect(await where(w, { from: 'Blair Stone', amount: '$14.00', note: w.note(0, 'Blair') })).toBe('no card, paid');
  });
  it('always ignored: never a card, not even with a site note or a second payment; a certain match is still marked', async () => {
    const w = await world({ players: ['Vic', 'Cam'] });
    await w.join(w.games[0].id, 'Vic', 'Cam');
    w.app.db.raw.prepare("INSERT INTO venmo_senders (group_id, payer, always_ignore, created_at) SELECT id, 'dana reed', 1, '2026-01-01' FROM groups").run();
    const dana = (amount: string, note: string) => where(w, { from: 'Dana Reed', amount, note });
    const NEVER = 'no card, ignored (always)';
    expect(await dana('$14.00', 'pickleball 🥒')).toBe(NEVER);
    expect(await dana('$20.00', w.note(0, 'Vic'))).toBe(NEVER);
    expect(await dana('$14.00', w.note(0, 'Vic'))).toBe('marked, paid');
    expect(await dana('$14.00', w.note(0, 'Vic'))).toBe(NEVER);
    expect(paid(w, 0, 'Cam')).toBe(false);
  });
  it('one that got no card can still be applied from Settings, and only exactly', async () => {
    const w = await world({ players: ['Vic', 'Cam'] });
    await w.join(w.games[0].id, 'Vic', 'Cam');
    expect(await where(w, { from: 'Dana Reed', amount: '$14.00', note: 'pizza' })).toBe(NONE);
    const [r] = await w.rows();
    expect(r).not.toHaveProperty('pick');
    const { pick, undo } = await more(w, r.id);
    expect([pick.player, pick.fits.map((f: any) => f.name), undo]).toEqual([undefined, ['Cam', 'Vic'], null]);
    expect((await w.act(r.id, { action: 'ignore' })).data).toEqual({ ok: true, changed: false });
    expect((await w.act(r.id, applyBody({ playerId: w.byName.Vic, sessionId: w.games[1].id }))).status).toBe(409);
    expect((await w.rows())[0]).toMatchObject({ state: 'ignored', aside: 'quiet' });
    ok(await w.act(r.id, applyBody(pick.fits[1])));
    expect([paid(w, 0, 'Vic'), paid(w, 0, 'Cam')]).toEqual([true, false]);
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', mine: true });
  });
  it('a check that breaks shows the card: money is never hidden by an error', async () => {
    const w = await world({ players: ['Vic'] });
    const db = w.app.env.DB as any;
    w.app.env = { ...w.app.env, DB: { prepare: (q: string) => { if (/AS "ignore"/.test(q)) throw new Error('broken'); return db.prepare(q); }, batch: (l: unknown[]) => db.batch(l) } as any };
    await w.send({ from: 'Dana Reed', amount: '$20.00', note: 'pizza' });
    w.app.env = { ...w.app.env, DB: db };
    expect(await w.cards()).toHaveLength(1);
  });
  it('the switch off: no cards at all, and the same words in Settings', async () => {
    const w = await world({ on: false, players: ['Vic'] });
    expect(await where(w, { from: 'Dana Reed', amount: '$20.00', note: 'pizza' })).toBe(NONE);
    expect(await where(w, { from: 'Dana Reed', amount: '$20.00', note: 'pickle' })).toBe('no card, open');
  });
});

describe('marked and unmarked by hand, and taps that stopped halfway (the fresh review)', () => {
  const unmark = async (w: World, n: number, name: string) => ok(await w.organizer.call('POST', `/api/admin/sessions/${w.games[n].id}/payment`, { playerId: w.byName[name], paid: false }));
  const seen = (w: World, sql: string, ...v: (string | null)[]) => w.app.db.raw.prepare(sql).run(...v);

  it('marked by hand: the payment is answered, and never offered for the other game too', async () => {
    const { w, row } = await vic();
    const stale = applyBody(fit(row, 'Vic', w.games[1].id));
    await w.markPaid(w.games[0].id, 'Vic');
    expect(await w.cards()).toEqual([]);
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', status: expect.stringMatching(/ game$/) });
    // A page from before.
    expect((await w.act(row.id, stale)).status).toBe(409);
    expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')]).toEqual([true, false]);
  });
  it('one mark by hand answers one payment, only of that amount and that player', async () => {
    const { w } = await vic([0, 1]);
    await w.send({ from: 'Vic Lane', amount: '$14.00', note: 'lunch' });
    await w.join(w.games[0].id, 'Blair');
    await w.markPaid(w.games[0].id, 'Blair');
    expect(await w.cards()).toHaveLength(2);
    await w.markPaid(w.games[0].id, 'Vic');
    const [c, ...none] = await w.cards();
    expect([none, c.pick!.fits.map((f) => f.sessionId)]).toEqual([[], [w.games[1].id]]);
    ok(await w.act(c.id, applyBody(c.pick!.fits[0])));
    expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')]).toEqual([true, true]);
  });
  it('marked by hand a moment before the email came: the other game is not opened as the likely one', async () => {
    const w = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
    const paidAt = w.app.now;
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Vic');
    w.app.advance(MIN);
    await w.send({ from: 'Vic Lane', amount: '$14.00', note: 'dinner', paidAt });
    expect((await w.cards())[0].pick).not.toHaveProperty('likely');
  });
  it('a sender the site does not know: nobody else is the likely one after a mark by hand', async () => {
    const w = await world({ players: ['Bob', 'Cam'] });
    await w.join(w.games[0].id, 'Bob', 'Cam');
    await w.send({ from: 'Robert Smith', amount: '$14.00', note: 'pickle' });
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Bob');
    const [c] = await w.cards();
    expect([c.pick!.fits.map((f) => f.name), c.pick!.likely]).toEqual([['Cam'], undefined]);
  });
  it('$28 for two games with a note nobody can read: marked one after the other, it is answered', async () => {
    const w = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
    w.app.advance(MIN);
    await w.send({ from: 'Vic Lane', amount: '$28.00', note: 'dinner' });
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Vic');
    expect(await w.cards()).toHaveLength(1);
    w.app.advance(MIN);
    await w.markPaid(w.games[1].id, 'Vic');
    expect(await w.cards()).toEqual([]);
  });
  it('an I paid confirmed by hand, a share, a ticket: answered too', async () => {
    const a = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await a.join(a.games[i].id, 'Vic');
    await a.iPaid(a.games[0].id, 'Vic');
    a.app.advance(MIN);
    await a.send({ from: 'Vic Lane', amount: '$14.00', note: 'dinner' });
    a.app.advance(MIN);
    await a.markPaid(a.games[0].id, 'Vic');
    expect(await a.cards()).toEqual([]);
    const b = await world({ players: ['Vic'] });
    const t = await tournament(b, ['Vic']);
    b.app.advance(MIN);
    await b.send({ from: 'Vic Lane', amount: '$16.00', note: 'dinner' });
    expect(await b.cards()).toHaveLength(1);
    ok(await b.organizer.call('POST', `/api/admin/tournament/${t.tid}/ticket`, { playerId: b.byName.Vic, action: 'mark_paid', cents: 1600 }));
    expect(await b.cards()).toEqual([]);
    expect((await b.rows())[0]).toMatchObject({ state: 'paid', status: 'Winter Classic' });
  });
  it('unmarked in the game: no green check any more, no card, and it can be applied again, once', async () => {
    for (const how of ['email', 'applied'] as const) {
      const { w, row } = await vic();
      if (how === 'applied') ok(await w.act(row.id, applyBody(fit(row, 'Vic', w.games[0].id))));
      else expect((await w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' })).result).toBe('marked_paid');
      const { id } = (await w.rows())[0];
      const cards = (await w.cards()).length;
      w.app.advance(MIN);
      await unmark(w, 0, 'Vic');
      expect((await w.rows())[0], how).toMatchObject({ id, state: 'ignored', aside: 'quiet' });
      expect(await w.cards()).toHaveLength(cards);
      const f = (await more(w, id)).pick.fits.find((x: any) => x.sessionId === w.games[1].id);
      ok(await w.act(id, applyBody(f)));
      expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')], how).toEqual([false, true]);
      ok(await w.act(id, { action: 'not_pickleball' }));
      expect(paid(w, 1, 'Vic')).toBe(false);
    }
  });
  it('Not pickleball that stopped before its last write: the next tap finishes it', async () => {
    const { w, row } = await vic();
    ok(await w.act(row.id, applyBody(fit(row, 'Vic', w.games[0].id))));
    const before = w.log()[0];
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    seen(w, "UPDATE venmo_seen SET result = 'marked_paid', reason = 'applied', player_id = ?, session_id = ? WHERE id = ?", before.player_id, before.session_id, row.id);
    expect((await more(w, row.id)).undo).toBe('Nothing is marked with this $14 any more.');
    ok(await w.act(row.id, { action: 'not_pickleball' }));
    expect((await w.rows())[0].state).toBe('ignored');
    expect(paid(w, 0, 'Vic')).toBe(false);
  });
  it('an Apply that stopped before the mark, on one with no Home card: not green, and it can be applied', async () => {
    const w = await world({ players: ['Vic', 'Cam'] });
    await w.join(w.games[0].id, 'Vic', 'Cam');
    await w.send({ from: 'Dana Reed', amount: '$14.00', note: 'pizza' });
    const [r] = await w.rows();
    seen(w, "UPDATE venmo_seen SET reason = 'tap:2026-01-01T00:00:00.000Z:x', player_id = ?, session_id = ? WHERE id = ?", w.byName.Vic, w.games[0].id, r.id);
    const [now] = await w.rows();
    expect(now.state).toBe('open');
    ok(await w.act(r.id, applyBody(fit(now, 'Vic'))));
    expect(paid(w, 0, 'Vic')).toBe(true);
  });
  it('a two-game email that marked only the first: the rest can be applied, once, and both come off together', async () => {
    const w = await world({ players: ['Vic', 'Cam'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
    await w.join(w.games[0].id, 'Cam');
    w.app.db.raw.exec(`CREATE TRIGGER race AFTER UPDATE OF payment_status ON session_players WHEN NEW.session_id = '${w.games[0].id}' AND NEW.payment_status = 'paid'
      BEGIN UPDATE session_players SET status = 'withdrawn' WHERE session_id = '${w.games[1].id}' AND player_id = NEW.player_id; END`);
    const days = [0, 1].map((i) => w.note(i, 'Vic').replace(/^Pickleball | - Vic$/g, ''));
    expect(await w.send({ from: 'Vic Lane', amount: '$28.00', note: `Pickleball ${days.join(', ')} - Vic` })).toMatchObject({ reason: 'rest' });
    w.app.db.raw.exec('DROP TRIGGER race');
    seen(w, "UPDATE session_players SET status = 'confirmed' WHERE session_id = ?", w.games[1].id);
    w.app.advance(MIN);
    const [r] = await w.rows();
    expect((await w.act(r.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[0].id }))).status).toBe(409);
    ok(await w.act(r.id, applyBody(fit(r, 'Vic', w.games[1].id))));
    expect((await w.act(r.id, applyBody(fit(r, 'Vic', w.games[1].id)))).status).toBe(409);
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', cents: 2800, status: '2 games' });
    ok(await w.act(r.id, { action: 'not_pickleball' }));
    expect([paid(w, 0, 'Vic'), paid(w, 1, 'Vic')]).toEqual([false, false]);
  });
  it('Always ignore takes the sender’s other cards off Home too', async () => {
    const w = await world();
    for (const note of ['pickle', 'pickle', 'pickle', 'pickle']) {
      await w.send({ from: 'Dana Reed', amount: '$20.00', note });
      w.app.advance(MIN);
    }
    for (const c of (await w.cards()).slice(0, 2)) ok(await w.act(c.id, { action: 'ignore' }));
    ok(await w.act((await w.cards())[0].id, { action: 'always_ignore' }));
    expect(await w.cards()).toEqual([]);
    expect(await w.held()).toEqual([]);
  });
  it('another email for the same spot, at every moment of an Apply: one is marked, the other is a card, never a quiet green', async () => {
    for (let at = 1; at < 46; at += 2) {
      const { w, row } = await vic([0]);
      const db = w.app.env.DB as any;
      let n = 0;
      let second: Promise<unknown> | undefined;
      const tick = () => { if (++n === at) second = w.send({ from: 'Vic Lane', amount: '$14.00', who: 'Vic' }); };
      w.app.env = { ...w.app.env, DB: { prepare: (q: string) => { tick(); return db.prepare(q); }, batch: (l: unknown[]) => db.batch(l) } as any };
      await w.act(row.id, applyBody(fit(row, 'Vic')));
      await second;
      w.app.env = { ...w.app.env, DB: db };
      if (!second) break;
      const rows = await w.rows();
      expect(rows.filter((r) => r.state === 'paid'), `at ${at}: ${JSON.stringify(rows)}`).toHaveLength(1);
      expect(await w.cards(), `at ${at}`).toHaveLength(1);
      expect(paid(w, 0, 'Vic')).toBe(true);
    }
  }, 120_000);
  it('money for somebody else is never marked by words; the mail Worker says only "unclear"', () => {
    for (const no of ['Pickleball for Cam', 'pickle for my wife', 'for Cam and me 🥒', 'Cam’s pickleball', "Cam's 🏓", 'tourney for Cam', 'pickleball for me and Cam']) expect(noteSays(no), no).toBeNull();
    for (const yes of ['pickleball for tonight', 'for pickleball', 'thanks for organizing pickleball', 'for last week’s pickleball', "Tuesday's pickleball", 'for the game 🥒', 'for Tue pickle', 'for 2 🎾', "it's pickle time", 'pickleball']) expect(noteSays(yes), yes).toBe('game');
  });
});

describe('one payment that is exactly two games: one Apply for both (Alex, Dec 24)', () => {
  /** Cam owes the first `n` games ($14 each) and sends $28 with a note nobody can read. */
  const owing = async (n = 2, from = 'Cam Porter', amount = '$28.00', players = ['Cam', 'Vic']) => {
    const w = await world({ players });
    for (let i = 0; i < n; i++) await w.join(w.games[i].id, 'Cam');
    w.app.advance(MIN);
    const before = money(w);
    await w.send({ from, amount, note: 'dinner' });
    w.app.advance(MIN);
    const [row] = await w.rows();
    return { w, before, row };
  };
  const pairs = (r: { pick?: VenmoRow['pick'] }, name = 'Cam') => r.pick!.fits.filter((f) => f.name === name).map((f) => [f.sessionId, f.alsoId]);
  const marked = (w: World, name = 'Cam') => w.games.slice(0, 3).map((_, i) => paid(w, i, name));
  const ids = (w: World, ...n: number[]) => n.map((i) => w.games[i].id);
  const off = [false, false, false];

  it('Alex’s own case: the site marked both, Not pickleball, Undo ignore: both are offered with one Apply, on Home and in Settings', async () => {
    const w = await world({ players: ['Cam'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Cam');
    w.app.advance(MIN);
    const before = money(w);
    const days = [0, 1].map((i) => w.note(i, 'Cam').replace(/^Pickleball | - Cam$/g, ''));
    expect((await w.send({ from: 'Cam Porter', amount: '$28.00', note: `Pickleball ${days.join(', ')} - Cam` })).result).toBe('marked_paid');
    w.app.advance(MIN);
    const { id } = (await w.rows())[0];
    ok(await w.act(id, { action: 'not_pickleball' }));
    ok(await w.act(id, { action: 'undo_ignore' }));
    const [row] = await w.rows();
    const [card] = await w.cards();
    for (const r of [row, card]) {
      expect(pairs(r)).toEqual([ids(w, 0, 1)]);
      expect(r.pick!.likely).toBe(0);
      expect(r.pick!.fits[0].label).toMatch(/^\w{3}, \w{3} \d+ \+ \w{3}, \w{3} \d+$/);
    }
    w.app.advance(MIN);
    ok(await w.act(id, applyBody(card.pick!.fits[0])));
    expect(marked(w)).toEqual([true, true, false]);
    expect(await w.cards()).toEqual([]);
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', mine: true, status: '2 games', cents: 2800 });
    w.app.advance(MIN);
    expect((await more(w, id)).undo).toMatch(/^Cam will owe \$28 for \w{3} \d+ and \w{3} \d+ again\.$/);
    ok(await w.act(id, { action: 'not_pickleball' }));
    expect(money(w)).toBe(before);
  });
  it('new, put aside by the site, ignored then undone: the same offer', async () => {
    const { w, row } = await owing();
    expect([pairs(row), row.pick!.likely]).toEqual([[ids(w, 0, 1)], 0]);
    expect(pairs((await w.cards())[0])).toEqual([ids(w, 0, 1)]);
    ok(await w.act(row.id, { action: 'ignore' }));
    ok(await w.act(row.id, { action: 'undo_ignore' }));
    expect(pairs((await w.rows())[0])).toEqual([ids(w, 0, 1)]);
    // Random money of a stranger: no card, and what it could be is asked when it is opened. Two players could be it: Cam's and nobody else's games fit.
    const b = await owing(2, 'Dana Reed');
    expect([b.row.state, b.row.aside, await b.w.cards()]).toEqual(['ignored', 'quiet', []]);
    const f = (await more(b.w, b.row.id)).pick.fits;
    expect(pairs({ pick: { fits: f } })).toEqual([ids(b.w, 0, 1)]);
    ok(await b.w.act(b.row.id, applyBody(f[0])));
    expect(marked(b.w)).toEqual([true, true, false]);
  });
  it('through "Someone else": Vic’s $28 is for Cam’s two games, and teaches nothing', async () => {
    const { w } = await owing(2, 'Vic Lane', '$28.00');
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
    const [{ id }] = await w.rows();
    const row = { id, ...(await more(w, id)) } as VenmoRow;
    expect([row.pick!.player!.name, pairs(row, 'Vic'), pairs(row)]).toEqual(['Vic', [ids(w, 0, 1)], [ids(w, 0, 1)]]);
    ok(await w.act(row.id, applyBody(fit(row, 'Cam'), { other: true })));
    expect([marked(w), marked(w, 'Vic'), senders(w)]).toEqual([[true, true, false], off, []]);
  });
  it('more than one pair: each is listed, none opens by itself', async () => {
    const { w, row } = await owing(3);
    expect(pairs(row)).toEqual([ids(w, 0, 1), ids(w, 0, 2), ids(w, 1, 2)]);
    expect(row.pick!.likely).toBeUndefined();
    ok(await w.act(row.id, applyBody(row.pick!.fits[1])));
    expect(marked(w)).toEqual([true, false, true]);
  });
  it('one game at exactly the amount and a pair as well: both are listed', async () => {
    const { w } = await owing(2);
    await w.join(w.games[2].id, 'Cam');
    await w.guest(w.games[2].id, 'Cam', 'Pat');
    const [row] = await w.rows();
    expect([pairs(row), row.pick!.likely]).toEqual([[ids(w, 2).concat(undefined as never), ids(w, 0, 1)], undefined]);
    ok(await w.act(row.id, applyBody(row.pick!.fits[0])));
    expect(marked(w)).toEqual([false, false, true]);
  });
  it('a guest’s share goes with its game, credit counts, an I paid is confirmed; never a part of a game, never three', async () => {
    const { w } = await owing(1, 'Cam Porter', '$42.00');
    await w.join(w.games[1].id, 'Cam');
    await w.guest(w.games[1].id, 'Cam', 'Pat');
    await w.iPaid(w.games[0].id, 'Cam');
    // (It came before he owed this much: the site put it aside, and what it fits is asked when it is opened.)
    const look = async (x: World) => { const [{ id }] = await x.rows(); return { id, ...(await more(x, id)) } as VenmoRow; };
    let row = await look(w);
    expect(pairs(row)).toEqual([ids(w, 0, 1)]);
    ok(await w.act(row.id, applyBody(row.pick!.fits[0])));
    expect([marked(w), await owes(w, 1, 'Cam')]).toEqual([[true, true, false], 0]);
    // $28 against $14 + $28: only the $28 game. $42 against three $14 games: nothing.
    const b = await owing(1);
    await b.w.join(b.w.games[1].id, 'Cam');
    await b.w.guest(b.w.games[1].id, 'Cam', 'Pat');
    expect(pairs(await look(b.w))).toEqual([[b.w.games[1].id, undefined]]);
    const c = await owing(3, 'Cam Porter', '$42.00');
    expect(pairs(c.row)).toEqual([]);
    // $5 credit on the first game: $9 + $14.
    const d = await world({ players: ['Cam'] });
    await d.credit('Cam', 500);
    for (const i of [0, 1]) await d.join(d.games[i].id, 'Cam');
    d.app.advance(MIN);
    await d.send({ from: 'Cam Porter', amount: '$23.00', note: 'dinner' });
    [row] = await d.rows();
    expect(pairs(row)).toEqual([ids(d, 0, 1)]);
    ok(await d.act(row.id, applyBody(row.pick!.fits[0])));
    expect(marked(d)).toEqual([true, true, false]);
  });
  it('Change game: a pair to another pair (one game can stay), to one game, and one game to a pair', async () => {
    const { w, row } = await owing(3);
    ok(await w.act(row.id, applyBody(row.pick!.fits[0])));
    /** As the page does it: `half` asks for the rest at once. */
    const change = async (f: any, extra = {}) => {
      w.app.advance(MIN);
      const r = await w.act(row.id, applyBody(f, { change: true, ...extra }));
      ok(r);
      if (r.data.half) ok(await w.act(row.id, applyBody(f, extra)));
    };
    w.app.advance(MIN);
    let pick = (await more(w, row.id)).pick;
    expect(pairs({ pick })).toEqual([ids(w, 0, 2), ids(w, 1, 2)]);
    await change(pick.fits[1]);
    expect(marked(w)).toEqual([false, true, true]);
    await w.join(w.games[0].id, 'Vic');
    await w.guest(w.games[0].id, 'Vic', 'Pat');
    pick = (await more(w, row.id)).pick;
    await change(pick.fits.find((f: any) => f.name === 'Vic'), { other: true });
    expect([marked(w), paid(w, 0, 'Vic')]).toEqual([off, true]);
    pick = (await more(w, row.id)).pick;
    expect(pairs({ pick })).toHaveLength(3);
    await change(pick.fits.find((f: any) => f.name === 'Cam'), { other: true });
    expect([marked(w), paid(w, 0, 'Vic')]).toEqual([[true, true, false], false]);
    // The very pair it is on is no change.
    expect((await w.act(row.id, applyBody({ playerId: w.byName.Cam, sessionId: w.games[0].id, alsoId: w.games[1].id }, { change: true }))).status).toBe(409);
    expect(marked(w)).toEqual([true, true, false]);
  });
  it('a stale or wrong pair is refused and nothing is marked', async () => {
    const { w, row, before } = await owing(2);
    const f = row.pick!.fits[0];
    for (const bad of [{ alsoId: f.sessionId }, { alsoId: w.games[2].id }, { sessionId: undefined }, { playerId: w.byName.Vic }, { alsoId: undefined }]) expect((await w.act(row.id, applyBody({ ...f, ...bad } as never))).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    expect(money(w)).toBe(before);
    await w.guest(w.games[1].id, 'Cam', 'Pat');
    const now = money(w);
    expect((await w.act(row.id, applyBody(f))).status).toBe(409);
    expect(money(w)).toBe(now);
    expect((await w.rows())[0].state).toBe('open');
  });
  it('tapped twice, on two phones, or for two pairs at once: two games, never more', async () => {
    const { w, row } = await owing(3);
    const all = await Promise.all([0, 0, 1, 2].map((i) => w.act(row.id, applyBody(row.pick!.fits[i]))));
    expect(all.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect(marked(w).filter(Boolean)).toHaveLength(2);
    expect((await w.rows())[0]).toMatchObject({ state: 'paid', status: '2 games' });
  });
  it('two $28 payments for the same two games at once: one is marked, the other waits', async () => {
    const { w, row } = await owing(2);
    await w.send({ from: 'Cam Porter', amount: '$28.00', note: 'dinner' });
    const [b] = (await w.rows()).filter((r) => r.id !== row.id);
    const all = await Promise.all([row, b].map((r) => w.act(r.id, applyBody(row.pick!.fits[0]))));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(marked(w)).toEqual([true, true, false]);
    expect((await w.rows()).filter((r) => r.state === 'paid')).toHaveLength(1);
  });
  it('the second game is refused at that very moment: the first comes off again, and it can be applied later', async () => {
    const { w, row, before } = await owing(2);
    w.app.db.raw.exec(`CREATE TRIGGER race BEFORE UPDATE OF payment_status ON session_players WHEN NEW.session_id = '${w.games[1].id}' BEGIN SELECT RAISE(ABORT, 'broken'); END`);
    expect((await w.act(row.id, applyBody(row.pick!.fits[0]))).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER race');
    expect(money(w)).toBe(before);
    const [now] = await w.rows();
    expect([now.state, pairs(now)]).toEqual(['open', [ids(w, 0, 1)]]);
    w.app.advance(MIN);
    ok(await w.act(row.id, applyBody(now.pick!.fits[0])));
    expect(marked(w)).toEqual([true, true, false]);
  });
  it('the site stops at any moment of the Apply: Settings or Home puts it right, both games or neither', async () => {
    const seenBoth = new Set<string>();
    // `stop`: the site is gone from that database call on (before or after it did its work). `once`: only that one call fails.
    for (const [where, how] of [['settings', 'stop'], ['settings', 'after'], ['settings', 'once'], ['home', 'stop'], ['home', 'after']] as const) {
      const { w, row } = await owing(2);
      const db = w.app.env.DB as any;
      let at = 0;
      for (;;) {
        at += 1;
        let n = 0;
        let hit = false;
        const call = async (f: () => Promise<unknown>) => {
          n++;
          const now = how === 'once' ? n === at : n >= at;
          if (!now) return f();
          const firstTime = !hit;
          hit = true;
          if (how === 'after' && firstTime) await f();
          throw new Error('stopped');
        };
        const wrap = (s: any): any => ({ inner: s, bind: (...v: unknown[]) => wrap(s.bind(...v)), run: () => call(() => s.run()), all: () => call(() => s.all()), first: () => call(() => s.first()) });
        w.app.env = { ...w.app.env, DB: { prepare: (q: string) => wrap(db.prepare(q)), batch: (l: any[]) => call(() => db.batch(l.map((x) => x.inner))) } as any };
        await w.act(row.id, applyBody(row.pick!.fits[0])).catch(() => {});
        w.app.env = { ...w.app.env, DB: db };
        w.app.advance(MIN);
        if (where === 'home') {
          await w.cards();
          for (let i = 0; i < 5; i++) { await w.app.settle(); await new Promise((r) => setTimeout(r, 1)); }
        }
        let [now] = await w.rows();
        const m = marked(w).slice(0, 2).join();
        seenBoth.add(m);
        expect(['true,true:paid', 'false,false:open'], `${where} ${how} at ${at}: ${m} ${JSON.stringify(now)}`).toContain(`${m}:${now.state}`);
        if (now.state === 'open') {
          ok(await w.act(row.id, applyBody(now.pick!.fits[0])));
          [now] = await w.rows();
        }
        expect([marked(w), now.status], `${where} ${how} at ${at}`).toEqual([[true, true, false], '2 games']);
        // Off again, whatever happened to it, and back to the start for the next one.
        w.app.advance(MIN);
        ok(await w.act(row.id, { action: 'not_pickleball' }));
        ok(await w.act(row.id, { action: 'undo_ignore' }));
        expect(marked(w)).toEqual(off);
        w.app.advance(MIN);
        if (!hit) break;
      }
      expect(at).toBeGreaterThan(20);
    }
    expect([...seenBoth].sort()).toEqual(['false,false', 'true,true']);
  }, 120_000);
  it('marked by hand since it came: still listed when it fits, never opened as the likely one', async () => {
    const { w } = await owing(3);
    await w.markPaid(w.games[0].id, 'Cam');
    const [row] = await w.rows();
    expect([pairs(row), row.pick!.likely]).toEqual([[ids(w, 1, 2)], undefined]);
  });
  it('both games unmarked by hand: no green check any more', async () => {
    const { w, row } = await owing(2);
    ok(await w.act(row.id, applyBody(row.pick!.fits[0])));
    for (const [i, state] of [[0, 'paid'], [1, 'ignored']] as const) {
      w.app.advance(MIN);
      ok(await w.organizer.call('POST', `/api/admin/sessions/${w.games[i].id}/payment`, { playerId: w.byName.Cam, paid: false }));
      expect((await w.rows())[0].state).toBe(state);
    }
    expect(marked(w)).toEqual(off);
  });
});

describe('Cloudflare allows 5 lists in one query', () => {
  it('the test database refuses a sixth, as Cloudflare does, and Home’s one Venmo read has at most 5', async () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `SELECT ${i}`).join(' UNION ALL ');
    const w = await world();
    expect((await w.app.env.DB.prepare(list(5)).all()).results).toHaveLength(5);
    await expect(w.app.env.DB.prepare(list(6)).all()).rejects.toThrow('too many terms');
    expect(unionTerms(venmoHomeRead('g', 0).sql)).toBeLessThanOrEqual(5);
  });
});

describe('Cloudflare allows 50 database calls per visit', () => {
  it('every tap stays under it, Change game of two games included', async () => {
    const w = await world({ players: ['Cam'] });
    await w.on('speed-fewer-queries');
    for (const i of [0, 1, 2, 3]) await w.join(w.games[i].id, 'Cam');
    await w.guest(w.games[2].id, 'Cam', 'Pat');
    const days = [0, 1].map((i) => w.note(i, 'Cam').replace(/^Pickleball | - Cam$/g, ''));
    expect((await w.send({ from: 'Cam Porter', amount: '$28.00', note: `Pickleball ${days.join(', ')} - Cam` })).result).toBe('marked_paid');
    w.app.advance(MIN);
    const db = w.app.db as any;
    let calls = 0;
    let inBatch = false;
    const proto = Object.getPrototypeOf(db.prepare('SELECT 1'));
    const kept = Object.fromEntries(['run', 'all', 'first'].map((k) => [k, proto[k]]));
    const batch = db.batch;
    for (const k of Object.keys(kept)) proto[k] = function (...a: unknown[]) { if (!inBatch) calls++; return kept[k].apply(this, a); };
    db.batch = async (list: unknown[]) => { calls++; inBatch = true; try { return await batch.call(db, list); } finally { inBatch = false; } };
    const count = async (f: () => Promise<any>) => { calls = 0; const r = await f(); return { r, calls }; };
    try {
      const list = await count(() => w.rows());
      const [row] = list.r;
      const open = await count(() => w.organizer.call('GET', `/api/admin/venmo/${row.id}`));
      const target = open.r.data.pick.fits.find((f: any) => f.sessionId === w.games[2].id);
      const change = await count(() => w.act(row.id, applyBody(target, { change: true })));
      expect(change.r.data).toEqual({ ok: true, changed: true, half: true });
      const rest = await count(() => w.act(row.id, applyBody(target)));
      expect(rest.r.data).toEqual({ ok: true, changed: true });
      expect([paid(w, 0, 'Cam'), paid(w, 1, 'Cam'), await owes(w, 2, 'Cam')]).toEqual([false, false, 0]);
      w.app.advance(MIN);
      // One mark to one other game stays one visit.
      await w.join(w.games[0].id, 'Blair');
      await w.guest(w.games[0].id, 'Blair', 'Pat');
      const single = await count(() => w.act(row.id, applyBody({ playerId: w.byName.Blair, sessionId: w.games[0].id }, { change: true, other: true })));
      expect(single.r.data).toEqual({ ok: true, changed: true });
      w.app.advance(MIN);
      // One game to a pair, then a pair to another pair that keeps one of them: the change, and the rest.
      await w.join(w.games[1].id, 'Blair');
      const pair = (a: number, b: number) => ({ playerId: w.byName.Cam, sessionId: w.games[a].id, alsoId: w.games[b].id });
      const toPair = await count(() => w.act(row.id, applyBody(pair(0, 1), { change: true, other: true })));
      const apply2 = await count(() => w.act(row.id, applyBody(pair(0, 1), { other: true })));
      w.app.advance(MIN);
      await w.organizer.call('POST', `/api/admin/sessions/${w.games[2].id}/guest/remove`, { playerId: w.byName.Cam });
      const pairPair = await count(() => w.act(row.id, applyBody(pair(1, 3), { change: true, other: true })));
      expect([toPair.r.status, apply2.r.status, pairPair.r.status], `${toPair.r.text} ${apply2.r.text} ${pairPair.r.text}`).toEqual([200, 200, 200]);
      ok(await w.act(row.id, applyBody(pair(1, 3), { other: true })));
      w.app.advance(MIN);
      const off = await count(() => w.act(row.id, { action: 'not_pickleball' }));
      expect(off.r.status, off.r.text).toBe(200);
      const seen = { list: list.calls, open: open.calls, change: change.calls, rest: rest.calls, single: single.calls, toPair: toPair.calls, apply2: apply2.calls, pairPair: pairPair.calls, off: off.calls };
      console.log('database calls', JSON.stringify(seen));
      for (const [k, n] of Object.entries(seen)) expect(n, k).toBeLessThanOrEqual(47);
    } finally {
      Object.assign(proto, kept);
      db.batch = batch;
    }
  });
});
