// Zip 186 (🎾186.venmo): the Venmo card in Settings and on Home: Apply, Change game, Not pickleball, Ignore, and who a sender is. Made-up names only.
import { describe, expect, it } from 'vitest';
import type { VenmoRow } from '../shared/venmoAutoPaid';
import { activityText } from '../shared/activity';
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
const fit = (r: VenmoRow, name: string, sessionId?: string) => r.pick!.fits.find((f) => f.name === name && (!sessionId || f.sessionId === sessionId))!;
const applyBody = (f: { playerId: string; sessionId?: string; tournamentId?: string }, more = {}) => ({ action: 'apply', playerId: f.playerId, sessionId: f.sessionId, tournamentId: f.tournamentId, ...more });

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
      { name: 'Dana Reed', cents: 650, state: 'open', status: 'Not marked · not a player' },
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
    await w.send({ from: 'Robin Vale', amount: '$14.00', note: 'x' });
    const [r] = await w.rows();
    expect(r).toMatchObject({ status: 'Not marked · not a player', pick: { likely: 0 } });
    expect(r.pick!.player).toBeUndefined();
  });
  it('only the exact amount: never a part, never more, never the organizer', async () => {
    const w = await world({ players: ['Vic'] });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic', 'Alex');
    for (const amount of ['$13.00', '$15.00', '$28.00', '$7.00']) {
      await w.send({ from: 'Vic Lane', amount, note: 'x' });
      const [r] = await w.rows();
      expect(r.pick, amount).toMatchObject({ player: { name: 'Vic' }, fits: [] });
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
    await w.send({ from: 'Robin Vale', amount: '$28.00', note: 'x' });
    expect((await w.rows())[0].pick!.fits.map((f) => f.name)).toEqual(['Vic']);
    await w.send({ from: 'Robin Vale', amount: '$9.00', note: 'x' });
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
    await w.markPaid(w.games[1].id, 'Vic');
    w.app.advance(MIN);
    // His own share is still exactly $14; the second game is paid.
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
  const more = async (w: World, id: string) => (await w.organizer.call('GET', `/api/admin/venmo/${id}`)).data;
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
    expect((await history(w)).join('\n')).toMatch(/marked Cam unpaid \(\$14(\.00)?\) for the Winter Classic/);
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
  it('changed since (unmarked and marked again by hand, a guest added, a canceled game): refused plainly, nothing moves', async () => {
    for (const change of ['again', 'guest', 'cancel'] as const) {
      const { w, row } = await auto();
      const id = w.games[0].id;
      if (change === 'again') {
        ok(await w.organizer.call('POST', `/api/admin/sessions/${id}/payment`, { playerId: w.byName.Cam, paid: false }));
        w.app.advance(MIN);
        await w.markPaid(id, 'Cam');
      } else if (change === 'guest') await w.guest(id, 'Cam', 'Pat');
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
      await w.send({ from, amount: '$14.00', note: 'x' });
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
    const send = async (note = 'x') => {
      w.app.advance(MIN);
      const r = await w.send({ from: 'Dana Reed', amount: '$20.00', note });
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
    // The next one: Ignored in Settings, nothing on Home.
    const next = await send();
    expect(next.row).toMatchObject({ state: 'ignored', status: 'Ignored' });
    expect(next.cards).toEqual([]);
    // With game or tournament words it always shows.
    for (const words of ['🥒', 'tourney']) {
      const said = await send(words);
      expect(said.row.state).toBe('open');
      expect(said.cards).toHaveLength(1);
      ok(await w.act(said.row.id, { action: 'ignore' }));
    }
    // Undo ignore turns it off.
    const again = await send();
    ok(await w.act(again.row.id, { action: 'undo_ignore' }));
    expect(senders(w)).toEqual([]);
    expect((await send()).cards).toHaveLength(2);
  });
  it('never for a player, however often he ignores them', async () => {
    const w = await world({ players: ['Vic'] });
    for (let i = 0; i < 4; i++) {
      w.app.advance(MIN);
      await w.send({ from: 'Vic Lane', amount: '$20.00', note: 'x' });
      const [r] = await w.rows();
      expect(r.pick).not.toHaveProperty('always');
      ok(await w.act(r.id, { action: 'ignore' }));
    }
    w.app.advance(MIN);
    await w.send({ from: 'Vic Lane', amount: '$20.00', note: 'x' });
    expect((await w.act((await w.rows())[0].id, { action: 'always_ignore' })).status).toBe(409);
    expect(senders(w)).toEqual([]);
  });
});

describe('Cloudflare allows 50 database calls per visit', () => {
  it('every tap stays under it, Change game of two games included', async () => {
    const w = await world({ players: ['Cam'] });
    await w.on('speed-fewer-queries');
    for (const i of [0, 1, 2]) await w.join(w.games[i].id, 'Cam');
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
      const off = await count(() => w.act(row.id, { action: 'not_pickleball' }));
      expect(off.r.status, off.r.text).toBe(200);
      const seen = { list: list.calls, open: open.calls, change: change.calls, rest: rest.calls, single: single.calls, off: off.calls };
      console.log('database calls', JSON.stringify(seen));
      for (const [k, n] of Object.entries(seen)) expect(n, k).toBeLessThanOrEqual(47);
    } finally {
      Object.assign(proto, kept);
      db.batch = batch;
    }
  });
});
