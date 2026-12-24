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
  it('I paid $28 waiting, $14 sent twice: two cards, both there until the seat is paid', async () => {
    const w = await pair();
    await w.iPaid(w.games[0].id, 'Ryan');
    await send14(w);
    w.app.advance(60_000);
    await send14(w);
    const two = await w.cards();
    expect(two).toHaveLength(2);
    // Zip 186: $14 is not what Mark paid takes there while an I paid of $28 waits, so nothing is offered and nothing can be applied.
    expect(two).toMatchObject([{ action: 'pick', pick: { fits: [] } }, { action: 'pick', pick: { fits: [] } }]);
    expect((await w.tap(two[0].id, 'apply')).status).toBe(409);
    expect(w.seat(w.games[0].id, 'Ryan').self_paid_at).not.toBeNull();
    expect(await w.cards()).toHaveLength(2);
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
  it('two games that day, two payments: marking a game answers one of them, and marking the other the second', async () => {
    const w = await world();
    const [a, b] = w.games;
    const at = Date.parse(a.startsAt) + 3 * 3600_000;
    w.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(new Date(at).toISOString(), new Date(at + 2 * 3600_000).toISOString(), b.id);
    await w.join(a.id, 'Blair');
    await w.join(b.id, 'Blair');
    for (let i = 0; i < 2; i++) await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' });
    w.app.advance(60_000);
    await w.markPaid(a.id, 'Blair');
    // Zip 186: one mark by hand answers one payment.
    expect(await w.cards()).toHaveLength(1);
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
  it('a ticket nobody could be named for: the card stays until Alex answers it, also when one of them had paid before', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    const t = await tournament(w, ['Ryan S.', 'Ryan T.']);
    expect(await w.send({ from: 'Ryan Smith', amount: '$16.00', note: t.note('Ryan') })).toMatchObject(MARKED);
    await w.send({ from: 'Morgan Vale', amount: '$16.00', note: t.note('Ryan') });
    expect(await w.cards()).toMatchObject([{ payer: 'Morgan Vale', action: 'pick' }]);
  });
});

describe('Mark paid never pays for more than what came', () => {
  it('$9 for a pair owing $28: nothing is offered, and nothing can be applied', async () => {
    for (const claim of [false, true]) {
      const w = await pair();
      if (claim) await w.iPaid(w.games[0].id, 'Ryan');
      await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
      const before = w.seat(w.games[0].id, 'Ryan');
      const [c] = await w.cards();
      expect(c.pick?.fits).toEqual([]);
      expect((await w.tap(c.id, 'apply')).status).toBe(409);
      expect(w.seat(w.games[0].id, 'Ryan')).toEqual(before);
    }
  });
  it('only the guest still owes: less or more than that is never applied', async () => {
    const w = await pair();
    expect(await send14(w)).toMatchObject(MARKED);
    w.app.advance(60_000);
    await w.send({ from: 'Ryan Smith', amount: '$9.00', who: 'Ryan' });
    expect(await w.cards()).toMatchObject([{ action: 'pick' }]);
    await w.send({ from: 'Ryan Smith', amount: '$15.00', who: 'Ryan' });
    const c = (await w.cards()).find((x) => x.cents === 1500)!;
    expect(c.pick?.fits).toEqual([]);
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
  });
  it('the email marked his share and then something broke: its card never marks the guest with the same $14', async () => {
    const w = await pair();
    w.app.db.raw.exec("CREATE TRIGGER broken BEFORE INSERT ON admin_audit_log WHEN NEW.action = 'marked_paid' BEGIN SELECT RAISE(ABORT, 'broken'); END");
    expect(await send14(w)).toMatchObject({ result: 'no_match', reason: 'changed' });
    w.app.db.raw.exec('DROP TRIGGER broken');
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
    const [c] = await w.cards();
    expect(c.action).toBe('pick');
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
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
    await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' });
    await w.join(w.games[0].id, 'Ryan');
    const [c] = await w.cards();
    w.app.db.raw.exec("CREATE TRIGGER broken BEFORE UPDATE ON session_players BEGIN SELECT RAISE(ABORT, 'broken'); END; CREATE TRIGGER broken2 BEFORE INSERT ON venmo_held BEGIN SELECT RAISE(ABORT, 'broken'); END");
    expect((await w.tap(c.id, 'apply')).status).toBeGreaterThanOrEqual(400);
    w.app.db.raw.exec('DROP TRIGGER broken; DROP TRIGGER broken2');
    expect(await w.cards()).toHaveLength(1);
    expect((await w.tap(c.id, 'apply')).status).toBe(200);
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
    await w.send({ from: 'Cafe Owner', amount: '$6.50', note: 'pickle' });
    const b = await stamp();
    expect(b).not.toBe(a);
    await w.tap((await w.cards())[0].id, 'ignore');
    expect(await stamp()).not.toBe(b);
  });
  it('switched off: rows older than 14 days still go', async () => {
    const w = await world();
    await w.send({ from: 'Cafe Owner', amount: '$6.50', note: 'pickle' });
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

// ---------- the second look at the fixes ----------

/** Every database answer takes a turn, so two calls run through each other. Returns the way back. */
function staggered(w: World) {
  const db = w.app.env.DB as any;
  w.app.env = { ...w.app.env, DB: { ...db, prepare: (q: string) => wrap(db.prepare(q)), batch: async (l: any[]) => (await turn(), db.batch(l.map((x) => x.real ?? x))) } as never };
  return () => {
    w.app.env = { ...w.app.env, DB: db };
  };
}
const after = async <T>(turns: number, work: () => Promise<T>) => {
  for (let i = 0; i < turns; i++) await turn();
  return work();
};

describe('two phones at once', () => {
  it('the same $14 card tapped twice, at any moment: only his own share is ever marked', async () => {
    for (let gap = 0; gap < 40; gap += 1) {
      const w = await world({ players: ['Ryan'] });
      await send14(w);
      w.app.advance(1000);
      await w.join(w.games[0].id, 'Ryan');
      await w.guest(w.games[0].id, 'Ryan', 'Cam');
      const [c] = await w.cards();
      const back = staggered(w);
      const r = await Promise.all([w.tap(c.id, 'apply'), after(gap, () => w.tap(c.id, 'apply'))]);
      back();
      expect(r.map((x) => x.status).sort(), `gap ${gap}`).toEqual([200, 409]);
      expect((await rowOf(w, 'Ryan')).owesCents, `gap ${gap}`).toBe(1400);
      expect(w.log().every((x) => !String(x.reason).startsWith('tap:'))).toBe(true);
    }
  }, 60_000);
  it('an I paid of $28, a $28 card and a $14 card tapped at once: the $28 counts or its card stays', async () => {
    for (let gap = 0; gap < 32; gap += 2) {
      const w = await pair();
      // Both came before the I paid could be matched: held by hand here.
      await w.iPaid(w.games[0].id, 'Ryan');
      await send14(w);
      await w.send({ from: 'Ryan Smith', amount: '$30.00', who: 'Ryan' });
      w.app.db.raw.exec('UPDATE venmo_held SET amount_cents = 2800 WHERE amount_cents = 3000; UPDATE venmo_seen SET amount_cents = 2800 WHERE amount_cents = 3000');
      const cards = await w.cards();
      const back = staggered(w);
      const r = await Promise.all([w.tap(cards.find((c) => c.cents === 2800)!.id, 'apply'), after(gap, () => w.tap(cards.find((c) => c.cents === 1400)!.id, 'apply'))]);
      back();
      // Whichever comes first: the $28 pays it all, or the $14 pays his share and the $28 card is still there to answer. Never both gone.
      const owes = (await rowOf(w, 'Ryan')).owesCents;
      const left = (await w.cards()).map((c) => c.cents);
      // Zip 186: the $14 is not what Mark paid takes there, so it never goes on: the $28 always lands and the $14 card stays, or is one too many.
      expect([r[0].status, owes, left], `gap ${gap}`).toEqual([200, 0, [1400]]);
    }
  }, 60_000);
  it('a Mark paid that died halfway gives its turn up after 30 seconds', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' });
    await w.join(w.games[0].id, 'Ryan');
    const [c] = await w.cards();
    w.app.db.raw.prepare('UPDATE venmo_seen SET reason = ?').run(`tap:${new Date(w.app.now).toISOString()}:gone`);
    expect(await w.line()).toBe('Ryan Smith $14 · Not marked · it changed at that moment');
    w.app.advance(31_000);
    expect((await w.tap(c.id, 'apply')).status).toBe(200);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(0);
  });
  it('Mark paid on a card already ignored on another phone: refused, nothing marked', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' });
    await w.join(w.games[0].id, 'Ryan');
    const [c] = await w.cards();
    await w.tap(c.id, 'ignore');
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect((await rowOf(w, 'Ryan')).owesCents).toBe(1400);
  });
});

describe('money that never came is never counted', () => {
  it('I paid $14, final price $11, $11 or $9 came: not what Mark paid takes there, so the I paid keeps waiting for Alex', async () => {
    for (const amount of ['$11.00', '$9.00']) {
      const w = await world();
      const id = w.games[0].id;
      await w.join(id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
      await w.iPaid(id, 'Blair');
      expect(await w.finalize(id)).toBe(1100);
      expect(await w.send({ from: 'Blair Stone', amount, who: 'Blair' })).toMatchObject({ reason: 'amount' });
      const [c] = await w.cards();
      expect(c.pick?.fits.filter((f) => f.playerId === w.byName.Blair)).toEqual([]);
      expect((await w.act(c.id, { action: 'apply', playerId: w.byName.Blair, sessionId: id })).status).toBe(409);
      expect(w.seat(id, 'Blair').self_paid_at).not.toBeNull();
      expect(w.pot('Blair')).toBe(0);
    }
  });
  it('his share marked by hand, then he taps I paid for the guest: the old $14 is answered, never offered again', async () => {
    const w = await pair();
    await w.iPaid(w.games[0].id, 'Ryan');
    await send14(w);
    const [c] = await w.cards();
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/payment`, { playerId: w.byName.Ryan, paid: false })).status).toBe(200);
    w.app.advance(1000);
    const share = await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/guest/share`, { playerId: w.byName.Ryan, who: 'host', paid: true });
    expect(share.status, share.text).toBe(200);
    w.app.advance(1000);
    await w.iPaid(w.games[0].id, 'Ryan');
    // It is the money Alex counted by hand (Zip 186, server/venmoHand.ts): green in Settings, and nothing more can be marked with it.
    expect((await w.cards()).filter((x) => x.id === c.id)).toEqual([]);
    expect((await w.rows())[0]).toMatchObject({ id: c.id, state: 'paid' });
  });
  it('a guest spot still owed after a late drop: $14 of $28 fits nothing, $28 does', async () => {
    const w = await pair();
    await send14(w).then(() => undefined);
    // (That one marked his own share: a fresh pair for the late drop.)
    const v = await pair();
    await v.iPaid(v.games[0].id, 'Ryan');
    await send14(v);
    await v.organizer.call('POST', `/api/admin/sessions/${v.games[0].id}/payment`, { playerId: v.byName.Ryan, paid: false });
    v.app.db.raw
      .prepare("UPDATE session_players SET status = 'withdrawn', guest_status = 'late', played = 0, payment_status = 'unpaid', late_drop_at = ? WHERE session_id = ? AND player_id = ?")
      .run(new Date(v.app.now).toISOString(), v.games[0].id, v.byName.Ryan);
    expect(await v.cards()).toMatchObject([{ cents: 1400, action: 'pick' }]);
    expect((await v.tap((await v.cards())[0].id, 'apply')).status).toBe(409);
    v.app.db.raw.prepare('UPDATE venmo_held SET amount_cents = 2800').run();
    expect(await v.cards()).toMatchObject([{ cents: 2800, action: 'pick', pick: { likely: 0, fits: [{ name: 'Ryan' }] } }]);
  });
  it('a game canceled late with the fee kept: the I paid is never taken off by a tap that cannot finish', async () => {
    const w = await pair();
    await w.iPaid(w.games[0].id, 'Ryan');
    await send14(w);
    w.app.db.raw.prepare("UPDATE sessions SET status = 'canceled', canceled_by = 'organizer_fee_kept' WHERE id = ?").run(w.games[0].id);
    const [c] = await w.cards();
    expect(c.action).toBe('pick');
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect(w.seat(w.games[0].id, 'Ryan').self_paid_at).not.toBeNull();
  });
});

describe('it could be somebody who has not joined yet', () => {
  it('only one Ryan is in the game and he pays himself: Morgan’s $14 for "Ryan" stays until the other one is paid too', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    await w.join(w.games[0].id, 'Ryan S.');
    await w.send({ from: 'Morgan Vale', amount: '$14.00', who: 'Ryan' });
    w.app.advance(60_000);
    expect(await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' })).toMatchObject(MARKED);
    expect(await w.cards()).toHaveLength(1);
    await w.join(w.games[0].id, 'Ryan T.');
    expect(await w.cards()).toHaveLength(1);
    await w.markPaid(w.games[0].id, 'Ryan T.');
    expect(await w.cards()).toEqual([]);
  });
});

describe('the seat was already paid before the email', () => {
  it('an unknown email about it: Pick who, not a button that cannot work', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    await w.markPaid(w.games[0].id, 'Ryan');
    w.app.advance(1000);
    await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan', subject: 'Ryan Smith paid your $14.00 request' });
    expect(await w.cards()).toMatchObject([{ action: 'pick' }]);
  });
  it('a late drop: owed is a card, already paid is quiet', async () => {
    for (const paid of [false, true]) {
      const w = await world({ players: ['Ryan'] });
      await w.join(w.games[0].id, 'Ryan');
      if (paid) await w.markPaid(w.games[0].id, 'Ryan');
      w.app.db.raw.prepare("UPDATE session_players SET status = 'withdrawn', played = 0, late_drop_at = ? WHERE player_id = ?").run(new Date(w.app.now).toISOString(), w.byName.Ryan);
      expect(await send14(w)).toMatchObject({ result: 'no_match', reason: paid ? 'already_paid' : 'late_fee' });
      expect(await w.cards()).toHaveLength(paid ? 0 : 1);
    }
  });
});
