// Zip 175 (🎾175.venmo): what the fresh reviewer found, each as a test. A payment must never vanish unanswered, and never pay for more than it is.
import { describe, expect, it } from 'vitest';
import { paymentSubject, unknownPaidSubject } from '../shared/venmoMail';
import { fakeVenmoMail, gameNote, replayVenmo } from './venmo-replay';
import { tournament, world, type World } from './zip175-world';

const rowOf = async (w: World, name: string, n = 0) => (await w.dash()).sessions.find((s: any) => s.id === w.games[n].id).roster.find((r: any) => r.name === name);
const MARKED = { result: 'marked_paid' };
async function pair() {
  const w = await world({ players: ['Ryan'] });
  await w.join(w.games[0].id, 'Ryan');
  await w.guest(w.games[0].id, 'Ryan', 'Cam');
  return w;
}
const send14 = (w: World) => w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' });

describe('two payments for a player and a guest: neither one vanishes', () => {
  it('I paid $28 waiting, $14 sent twice: one card marks his share, the other stays as Pick who', async () => {
    const w = await pair();
    await w.iPaid(w.games[0].id, 'Ryan');
    await send14(w);
    w.app.advance(60_000);
    await send14(w);
    const two = await w.cards();
    expect(two).toHaveLength(2);
    expect((await w.tap(two[0].id, 'paid')).status).toBe(200);
    const left = await w.cards();
    expect(left).toMatchObject([{ id: two[1].id, action: 'pick', sessionId: w.games[0].id }]);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
    // A stale phone's Mark paid on it is refused: it may be money Alex already counted by hand.
    expect((await w.tap(two[1].id, 'paid')).status).toBe(409);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
    await w.markPaid(w.games[0].id, 'Ryan');
    expect(await w.cards()).toEqual([]);
  });
  it('$14 before he joined, then $14 that marks his own share: the first card stays', async () => {
    const w = await world({ players: ['Ryan'] });
    await send14(w);
    w.app.advance(60_000);
    await w.join(w.games[0].id, 'Ryan');
    await w.guest(w.games[0].id, 'Ryan', 'Cam');
    expect(await send14(w)).toMatchObject(MARKED);
    expect(await w.cards()).toMatchObject([{ action: 'pick' }]);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
  });
  it('two $14 emails at the very same time: both are counted, or the second is shown', async () => {
    for (let gap = 0; gap < 12; gap++) {
      const w = await pair();
      // Every database answer takes a turn, so the two run through each other.
      const db = w.app.env.DB as any;
      const slow = { ...db, prepare: (s: string) => wrap(db.prepare(s)), batch: async (l: any[]) => (await turn(), db.batch(l.map((x) => x.real ?? x))) };
      w.app.env = { ...w.app.env, DB: slow };
      const mails = await Promise.all([1, 2].map(() => fakeVenmoMail({ from: 'Ryan Smith', amount: '$14.00', note: w.note(0, 'Ryan'), atMs: w.app.now })));
      const later = async () => {
        for (let i = 0; i < gap * 4; i++) await turn();
        return replayVenmo(w.app, mails[1]);
      };
      const [a, b] = await Promise.all([replayVenmo(w.app, mails[0]), later()]);
      w.app.env = { ...w.app.env, DB: db };
      const owes = (await rowOf(w, 'Ryan')).owesCents;
      const cards = (await w.cards()).length;
      const marked = [a, b].filter((r) => r.result === 'marked_paid').length;
      expect(marked + cards, `gap ${gap}: ${a.result} ${b.result} owes ${owes}`).toBe(2);
      expect(owes, `gap ${gap}`).toBe(2800 - marked * 1400);
    }
  });
});
const turn = () => new Promise<void>((r) => setImmediate(r));
const wrap = (st: any): any => ({
  real: st,
  bind: (...v: unknown[]) => wrap(st.bind(...v)),
  first: async (...v: unknown[]) => (await turn(), st.first(...v)),
  all: async () => (await turn(), st.all()),
  run: async () => (await turn(), st.run()),
});

describe('a Pick who card stays while somebody it could be still owes', () => {
  it('same first name: the other Ryan’s own email does not take it away', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    await w.join(w.games[0].id, 'Ryan S.', 'Ryan T.');
    await w.send({ from: 'Morgan Vale', amount: '$14.00', who: 'Ryan' });
    w.app.advance(60_000);
    expect(await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' })).toMatchObject(MARKED);
    expect(await w.cards()).toMatchObject([{ payer: 'Morgan Vale' }]);
    await w.markPaid(w.games[0].id, 'Ryan T.');
    expect(await w.cards()).toEqual([]);
  });
  it('two games that day, two payments: marking one game keeps both cards until the other is paid too', async () => {
    const w = await world();
    const [a, b] = w.games;
    const at = Date.parse(a.startsAt) + 3 * 3600_000;
    w.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(new Date(at).toISOString(), new Date(at + 2 * 3600_000).toISOString(), b.id);
    await w.join(a.id, 'Blair');
    await w.join(b.id, 'Blair');
    for (let i = 0; i < 2; i++) await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' });
    w.app.advance(60_000);
    await w.markPaid(a.id, 'Blair');
    expect(await w.cards()).toHaveLength(2);
    await w.markPaid(b.id, 'Blair');
    expect(await w.cards()).toEqual([]);
  });
  it('the player’s own credit covers the seat: the money that came is still shown', async () => {
    const w = await world();
    await w.send({ from: 'Blair Stone', amount: '$10.00', who: 'Blair' });
    w.app.advance(60_000);
    await w.credit('Blair', 1400);
    await w.join(w.games[0].id, 'Blair');
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('paid');
    expect(await w.cards()).toMatchObject([{ cents: 1000, action: 'pick' }]);
  });
  it('a ticket: the card goes once that player’s ticket is paid', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    const t = await tournament(w, ['Ryan S.', 'Ryan T.']);
    await w.send({ from: 'Morgan Vale', amount: '$16.00', note: t.note('Ryan') });
    expect(await w.send({ from: 'Ryan Smith', amount: '$16.00', note: t.note('Ryan') })).toMatchObject(MARKED);
    expect(await w.send({ from: 'Ryan Tate', amount: '$16.00', note: t.note('Ryan') })).toMatchObject(MARKED);
    expect(await w.cards()).toEqual([]);
  });
});

describe('Mark paid never pays for more than what came', () => {
  it('$9 for a pair owing $28: only his own share, the guest still owes', async () => {
    for (const claim of [false, true]) {
      const w = await pair();
      if (claim) await w.iPaid(w.games[0].id, 'Ryan');
      await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
      expect((await w.tap((await w.cards())[0].id, 'paid')).status).toBe(200);
      expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
    }
  });
  it('only the guest still owes and the amount does not fit: Pick who; more than everything owed: Mark paid', async () => {
    const w = await pair();
    expect(await send14(w)).toMatchObject(MARKED);
    w.app.advance(60_000);
    await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
    expect(await w.cards()).toMatchObject([{ action: 'pick' }]);
    await w.send({ from: 'Ryan Smith', amount: '$15.00', who: 'Ryan' });
    const c = (await w.cards()).find((x) => x.cents === 1500)!;
    expect(c.action).toBe('paid');
    expect((await w.tap(c.id, 'paid')).status).toBe(200);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(0);
  });
  it('the email marked his share and then something broke: its card never marks the guest with the same $14', async () => {
    const w = await pair();
    w.app.db.raw.exec("CREATE TRIGGER broken BEFORE INSERT ON admin_audit_log WHEN NEW.action = 'marked_paid' BEGIN SELECT RAISE(ABORT, 'broken'); END");
    expect(await send14(w)).toMatchObject({ result: 'no_match', reason: 'changed' });
    w.app.db.raw.exec('DROP TRIGGER broken');
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
    const [c] = await w.cards();
    expect(c.action).toBe('pick');
    expect((await w.tap(c.id, 'paid')).status).toBe(409);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
  });
  it('did not play at Finalize: Pick who, not a Mark paid that cannot work', async () => {
    const w = await world({ players: ['Ryan'] });
    const others = ['Blair', 'Casey', 'Devon', 'Emery'];
    await w.join(w.games[0].id, 'Ryan', ...others);
    await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
    w.app.now = Date.parse(w.games[0].startsAt) + 3 * 3600_000;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/finalize`, { played: others.map((n) => w.byName[n]) })).status).toBe(200);
    expect(await w.cards()).toMatchObject([{ action: 'pick' }]);
  });
});

describe('when the database hiccups', () => {
  it('the mark fails and so does everything after it: the card is still there', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
    const [c] = await w.cards();
    w.app.db.raw.exec("CREATE TRIGGER broken BEFORE UPDATE ON session_players BEGIN SELECT RAISE(ABORT, 'broken'); END; CREATE TRIGGER broken2 BEFORE INSERT ON venmo_held BEGIN SELECT RAISE(ABORT, 'broken'); END");
    expect((await w.tap(c.id, 'paid')).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER broken; DROP TRIGGER broken2');
    expect(await w.cards()).toHaveLength(1);
    expect((await w.tap(c.id, 'paid')).status).toBe(200);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(0);
  });
  it('the switch cannot be read once: the mail Worker tries again and the payment is marked', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    const db = w.app.env.DB as any;
    let failed = 0;
    const flaky = { batch: db.batch.bind(db), prepare: (sql: string) => (failed === 0 && /task_log/.test(sql) ? (failed++, { bind: () => ({ first: async () => Promise.reject(new Error('busy')), all: async () => Promise.reject(new Error('busy')) }) }) : db.prepare(sql)) };
    w.app.env = { ...w.app.env, DB: flaky as never };
    expect(await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' })).toMatchObject(MARKED);
    expect(failed).toBe(1);
    expect(w.log()).toHaveLength(1);
  });
});

describe('smaller ones', () => {
  it('an open Home learns about a new card, and about an Ignore, at its next look', async () => {
    const w = await world({ players: ['Ryan'] });
    const stamp = async () => (await w.organizer.call('GET', '/api/admin/version')).data.v as string;
    const a = await stamp();
    expect(a).toBeTruthy();
    expect(await stamp()).toBe(a);
    await w.send({ from: 'Cafe Owner', amount: '$6.50', note: 'coffee' });
    const b = await stamp();
    expect(b).not.toBe(a);
    await w.tap((await w.cards())[0].id, 'ignore');
    expect(await stamp()).not.toBe(b);
  });
  it('switched off: rows older than 14 days still go', async () => {
    const w = await world();
    await w.send({ from: 'Cafe Owner', amount: '$6.50', note: 'coffee' });
    await w.on('venmo-auto-paid', false);
    w.app.advance(13 * 86_400_000);
    await w.dash();
    expect(w.held()).toHaveLength(1);
    w.app.advance(2 * 86_400_000);
    await w.dash();
    expect(w.held()).toEqual([]);
  });
  it('a Venmo name that holds an amount is never read as that payment', async () => {
    for (const s of ['Ryan paid $14.00 to your Venmo account paid you $0.01', 'Ryan paid $14.00 to your Venmo account paid $0.01 to your Venmo account. Leave it in Venmo or transfer it to your bank account.']) {
      expect(paymentSubject(s), s).toBeNull();
      expect(unknownPaidSubject(s), s).toEqual({ amountCents: 1 });
    }
    expect(gameNote('2026-12-23T00:30:00.000Z', 'Jake')).toBe('Pickleball Tue Dec 22 - Jake');
  });
});
