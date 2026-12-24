// Zip 182 (🎾182.followups), item 1: a second Venmo payment for a spot already paid is a card on admin Home, and nothing else. Fake names.
import { describe, expect, it } from 'vitest';
import { buildTodo, homeBadgeCount } from '../src/pages/admin/todo';
import { venmoCardTitle } from '../shared/venmoAutoPaid';
import { DAY } from './harness';
import { tournament, type World, world } from './zip175-world';

const MIN = 60_000;
/** Everything that is money: seats, tickets, credit. */
const money = (w: World) =>
  JSON.stringify([
    w.app.db.raw.prepare('SELECT * FROM session_players ORDER BY id').all(),
    w.app.db.raw.prepare('SELECT * FROM credit_ledger ORDER BY id').all(),
    w.app.db.raw.prepare('SELECT * FROM tournament_tickets ORDER BY id').all(),
  ]);
const ryan = async (guests: string[] = []) => {
  const w = await world({ players: ['Ryan'] });
  await w.join(w.games[0].id, 'Ryan');
  for (const g of guests) await w.guest(w.games[0].id, 'Ryan', g);
  return w;
};
const pay = (w: World, amount = '$14.00', extra = {}) => w.send({ from: 'Ryan Smith', amount, who: 'Ryan', ...extra });

describe('a second payment is a card', () => {
  it('player: the first is marked, the second is shown with who, how much and which game; the X ends it; no money moves', async () => {
    const w = await ryan();
    expect(await pay(w)).toMatchObject({ result: 'marked_paid' });
    w.app.advance(10 * MIN);
    const before = money(w);
    expect(await pay(w)).toMatchObject({ result: 'no_match', reason: 'already_paid' });
    const d = await w.dash();
    const [c] = d.venmoCards;
    expect(venmoCardTitle(c)).toBe('Ryan Smith sent $14');
    expect(c).toEqual({ id: expect.any(String), cents: 1400, payer: 'Ryan Smith', at: expect.any(String), why: 'already paid', sub: expect.stringMatching(/^Already paid · (Tue|Thu), \w{3} \d+$/), action: 'again' });
    expect(buildTodo(d).filter((i) => i.kind === 'venmo_card')).toHaveLength(1);
    expect(homeBadgeCount(d)).toBe(homeBadgeCount({ ...d, venmoCards: [] }) + 1);
    // It stays on the next loads (a paid seat is its point), and a made-up or old-page Mark paid or Pick who changes nothing.
    for (const a of ['paid', 'apply']) expect((await w.tap(c.id, a)).status).toBe(409);
    expect((await w.tap(c.id, 'pick')).data).toEqual({ ok: true, changed: false });
    expect(await w.cards()).toHaveLength(1);
    expect((await w.tap(c.id, 'ignore')).data).toEqual({ ok: true, changed: true });
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
    expect(money(w)).toBe(before);
    expect(w.telegrams).toEqual([]);
    // A third one is a card again.
    w.app.advance(10 * MIN);
    await pay(w);
    expect(await w.cards()).toHaveLength(1);
  });
  it('guest: both shares paid, then one more $14; the ticket: paid, then paid again', async () => {
    const w = await ryan(['Cam']);
    expect(await pay(w, '$28.00')).toMatchObject({ result: 'marked_paid' });
    w.app.advance(MIN);
    const before = money(w);
    expect(await pay(w)).toMatchObject({ reason: 'already_paid' });
    expect(await w.cards()).toMatchObject([{ cents: 1400, action: 'again' }]);
    expect(money(w)).toBe(before);

    const w2 = await world({ players: ['Ryan'] });
    const t = await tournament(w2, ['Ryan']);
    expect(await pay(w2, '$16.00', { note: t.note('Ryan') })).toMatchObject({ result: 'marked_paid' });
    w2.app.advance(MIN);
    const paid = money(w2);
    expect(await pay(w2, '$16.00', { note: t.note('Ryan') })).toMatchObject({ reason: 'already_paid' });
    expect(await w2.cards()).toMatchObject([{ cents: 1600, sub: 'Already paid · Winter Classic', action: 'again' }]);
    expect(money(w2)).toBe(paid);
  });
  it('two $14 for a player and one guest are not "second": each pays a share', async () => {
    const w = await ryan(['Cam']);
    await pay(w);
    w.app.advance(MIN);
    await pay(w);
    expect(await w.cards()).toEqual([]);
    expect(w.seat(w.games[0].id, 'Ryan')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 2800 });
  });
  it('someone else’s Venmo name: the card says whose spot it is', async () => {
    const w = await ryan();
    await pay(w);
    w.app.advance(MIN);
    await w.send({ from: 'Dana Smith', amount: '$14.00', who: 'Ryan' });
    expect((await w.cards())[0].sub).toMatch(/^Already paid · Ryan · /);
  });
  it('covered by credit, then paid by Venmo too: a card', async () => {
    const w = await world();
    await w.credit('Casey', 1400);
    await w.join(w.games[0].id, 'Casey');
    await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey' });
    expect(await w.cards()).toMatchObject([{ action: 'again' }]);
  });
  it('a wrong $20.00 waits on its card, then the right $14.00 comes: the $20.00 stays, as already paid', async () => {
    const w = await ryan();
    await pay(w, '$20.00');
    expect(await w.cards()).toMatchObject([{ action: 'pick', cents: 2000 }]);
    w.app.advance(MIN);
    expect(await pay(w)).toMatchObject({ result: 'marked_paid' });
    expect(await w.cards()).toMatchObject([{ action: 'again', cents: 2000 }]);
  });
  it('two at the very same moment: one marks, the other is the card', async () => {
    const w = await ryan();
    const r = (await Promise.all([pay(w), pay(w)])) as { result: string }[];
    expect(r.map((x) => x.result).sort()).toEqual(['marked_paid', 'no_match']);
    expect(await w.cards()).toMatchObject([{ action: 'again', cents: 1400 }]);
    expect(w.seat(w.games[0].id, 'Ryan')).toMatchObject({ payment_amount_cents: 1400 });
  });
});

describe('never a card', () => {
  it('the same email twice (two Gmail filters), one after the other or at once', async () => {
    const w = await ryan();
    await pay(w, '$14.00', { txn: '4200182000000000001' });
    w.app.advance(MIN);
    expect(await pay(w, '$14.00', { txn: '4200182000000000001' })).toMatchObject({ result: 'duplicate' });
    await Promise.all([pay(w, '$14.00', { txn: '4200182000000000001' }), pay(w, '$14.00', { txn: '4200182000000000001' })]);
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
  });
  it('Alex marked it by hand and that payment’s email comes after: quiet. Then a real second one: a card', async () => {
    const w = await ryan();
    const paidAt = w.app.now;
    w.app.advance(5 * MIN);
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(MIN);
    // The email is late: Venmo signed it before he tapped.
    const now = w.app.now;
    w.app.now = paidAt;
    const late = await import('./venmo-replay').then((m) => m.fakeVenmoMail({ from: 'Ryan Smith', amount: '$14.00', note: w.note(0, 'Ryan'), atMs: paidAt }));
    w.app.now = now;
    const { replayVenmo } = await import('./venmo-replay');
    expect(await replayVenmo(w.app, late)).toMatchObject({ reason: 'already_paid' });
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
    // The row says which spot and who sent it (Zip 186), never a note.
    expect(w.log()[0]).toMatchObject({ player_id: w.byName.Ryan, session_id: w.games[0].id, payer: 'Ryan Smith', note: null });
    w.app.advance(DAY);
    await pay(w);
    expect(await w.cards()).toMatchObject([{ action: 'again' }]);
  });
  /** An email of a payment made at `paidAt` that only comes now. */
  const lateMail = async (w: World, paidAt: number, amount = '$14.00') => {
    const m = await import('./venmo-replay');
    return m.replayVenmo(w.app, await m.fakeVenmoMail({ from: 'Ryan Smith', amount, note: w.note(0, 'Ryan'), atMs: paidAt }));
  };
  const api = (w: World, path: string, body: object) => w.organizer.call('POST', path, body);
  it('money that left the spot since does not make a late email a second payment', async () => {
    const start = async (guests: string[] = [], amount = '$14.00') => {
      const w = await ryan(guests);
      expect(await pay(w, amount)).toMatchObject({ result: 'marked_paid' });
      w.app.advance(DAY / 4);
      return w;
    };
    const sid = (w: World) => w.games[0].id;
    /** Paid at this moment, marked by hand, and the email comes later: quiet. Then one more: a card. */
    const again = async (w: World, amount = '$14.00') => {
      const paidAt = w.app.now;
      w.app.advance(5 * MIN);
      await w.markPaid(sid(w), 'Ryan');
      w.app.advance(MIN);
      expect(await lateMail(w, paidAt, amount)).toMatchObject({ reason: 'already_paid' });
      expect(await w.cards()).toEqual([]);
      w.app.advance(DAY / 24);
      await pay(w);
      expect(await w.cards()).toMatchObject([{ action: 'again' }]);
    };
    // Unmarked (Alex gave it back), then paid again.
    const a = await start();
    expect((await api(a, `/api/admin/sessions/${sid(a)}/payment`, { playerId: a.byName.Ryan, paid: false })).status).toBe(200);
    await again(a);
    // A real second one closed with its X, then a guest is added and paid for.
    const b = await start();
    await pay(b);
    await b.tap((await b.cards())[0].id, 'ignore');
    await b.guest(sid(b), 'Ryan', 'Cam');
    b.app.advance(MIN);
    await again(b);
    // Another guest instead.
    const c = await start(['Cam'], '$28.00');
    expect((await api(c, `/api/admin/sessions/${sid(c)}/guest/remove`, { playerId: c.byName.Ryan, guest: 'Cam' })).status).toBe(200);
    c.app.advance(MIN);
    await c.guest(sid(c), 'Ryan', 'Lee');
    c.app.advance(MIN);
    await again(c);
  }, 30_000);
  it('marked by hand twice by mistake (Undo in between) still counts one payment', async () => {
    const w = await ryan();
    const paidAt = w.app.now;
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(MIN);
    await api(w, `/api/admin/sessions/${w.games[0].id}/payment`, { playerId: w.byName.Ryan, paid: false });
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(MIN);
    await lateMail(w, paidAt);
    expect(await w.cards()).toEqual([]);
    await lateMail(w, paidAt);
    expect(await w.cards()).toMatchObject([{ action: 'again' }]);
  });
  it('one mark by hand and two real payments, both emails at the same moment: one card', async () => {
    for (let i = 0; i < 4; i++) {
      const w = await ryan();
      const paidAt = w.app.now;
      w.app.advance(MIN);
      await w.markPaid(w.games[0].id, 'Ryan');
      w.app.advance(MIN);
      await Promise.all([lateMail(w, paidAt), lateMail(w, paidAt)]);
      expect(await w.cards()).toMatchObject([{ action: 'again' }]);
    }
  });
  it('the player’s share by email, the guest’s by hand, then the guest’s late email; and one hand mark for two $14', async () => {
    const w = await ryan(['Cam']);
    await pay(w);
    w.app.advance(MIN);
    const paidAt = w.app.now;
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(MIN);
    await lateMail(w, paidAt);
    expect(await w.cards()).toEqual([]);
    const w2 = await ryan(['Cam']);
    const at = w2.app.now;
    await w2.markPaid(w2.games[0].id, 'Ryan');
    w2.app.advance(MIN);
    await lateMail(w2, at);
    await lateMail(w2, at);
    expect(await w2.cards()).toEqual([]);
    await lateMail(w2, at);
    expect(await w2.cards()).toMatchObject([{ action: 'again' }]);
  });
  it('“sending it now”: marked a few minutes before the money is sent is quiet; a day before is a card', async () => {
    for (const [wait, cards] of [[10 * MIN, 0], [DAY / 4, 1]]) {
      const w = await ryan();
      await w.markPaid(w.games[0].id, 'Ryan');
      w.app.advance(wait);
      await pay(w);
      expect(await w.cards()).toHaveLength(cards);
    }
  });
  it('an I paid Alex confirmed by hand, then its email: quiet; a ticket marked by hand, then its email: quiet, then a card', async () => {
    const w = await world({ players: ['Ryan'] });
    const t = await tournament(w, ['Ryan']);
    const tid = (w.app.db.raw.prepare('SELECT id FROM tournaments').get() as { id: string }).id;
    const r = await api(w, `/api/admin/tournament/${tid}/ticket`, { playerId: w.byName.Ryan, action: 'mark_paid' });
    expect(r.status).toBe(200);
    w.app.advance(MIN);
    await pay(w, '$16.00', { note: t.note('Ryan') });
    expect(await w.cards()).toEqual([]);
    w.app.advance(MIN);
    await pay(w, '$16.00', { note: t.note('Ryan') });
    expect(await w.cards()).toMatchObject([{ action: 'again', cents: 1600 }]);
  });
  it('the email lands between a mark on the seat and its line in History: quiet', async () => {
    const w = await ryan();
    const paidAt = w.app.now;
    w.app.advance(MIN);
    await w.markPaid(w.games[0].id, 'Ryan');
    const raw = w.app.db.raw;
    const line = raw.prepare("SELECT * FROM admin_audit_log WHERE action = 'marked_paid'").get() as Record<string, string>;
    raw.prepare('DELETE FROM admin_audit_log WHERE id = ?').run(line.id);
    const mail = lateMail(w, paidAt);
    setTimeout(() => raw.prepare(`INSERT INTO admin_audit_log (${Object.keys(line).join(', ')}) VALUES (${Object.keys(line).map(() => '?').join(', ')})`).run(...Object.values(line)), 400);
    await mail;
    expect(await w.cards()).toEqual([]);
  });
  it('two I paid ($14, then $14 for a guest) confirmed together: both late emails are quiet, a third is a card', async () => {
    const w = await ryan(['Cam']);
    const at = w.app.now;
    const sid = w.games[0].id;
    const add = (d: object, action: string, t: number) =>
      w.app.db.raw.prepare("INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) SELECT ?, id, ?, 'x', ?, ?, ? FROM groups").run(`t${t}`, sid, action, JSON.stringify({ player: 'Ryan', ...d }), new Date(at + t).toISOString());
    await w.markPaid(sid, 'Ryan');
    w.app.db.raw.prepare("DELETE FROM admin_audit_log WHERE action = 'marked_paid'").run();
    add({ amountCents: 1400, cashCents: 1400, creditCents: 0 }, 'player_self_paid', 1);
    add({ amountCents: 2800, cashCents: 1400, creditCents: 0 }, 'player_self_paid', 2);
    add({ confirmed: true }, 'marked_paid', 3);
    w.app.advance(MIN);
    await lateMail(w, at);
    await lateMail(w, at);
    expect(await w.cards()).toEqual([]);
    await lateMail(w, at);
    expect(await w.cards()).toHaveLength(1);
  });
  it('the switch is off: nothing', async () => {
    const w = await world({ players: ['Ryan'], on: false });
    await w.join(w.games[0].id, 'Ryan');
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(DAY);
    await pay(w);
    expect(w.held()).toEqual([]);
  });
  it('14 days later it goes by itself', async () => {
    const w = await ryan();
    await pay(w);
    w.app.advance(MIN);
    await pay(w);
    expect(await w.cards()).toHaveLength(1);
    w.app.advance(15 * DAY);
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
  });
});
