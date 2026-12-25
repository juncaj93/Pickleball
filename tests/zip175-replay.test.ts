// Zip 175 (🎾175.venmo), item 8: every way a Venmo email can arrive, replayed through the real mail Worker and the real matcher against a fake
// database (tests/venmo-replay.ts). Goal: every real payment is marked right, or shown to Alex. Names and IDs are made up.
import { describe, expect, it } from 'vitest';
import { seatsPaidBy } from '../shared/venmoAutoPaid';
import { nextTxn } from './venmo-replay';
import { tournament, world } from './zip175-world';

const MARKED = { did: 'payment', result: 'marked_paid', reason: null };
const card = (reason: string) => ({ did: 'payment', result: 'no_match', reason });

describe("Alex's three real cases", () => {
  it('Jake: $9.00, "paid you", one player (after Finalize at $9)', async () => {
    const w = await world({ players: ['Jake'] });
    await w.join(w.games[0].id, 'Jake', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
    expect(await w.finalize(w.games[0].id)).toBe(900);
    expect(await w.send({ from: 'Jake Lane', amount: '$9.00', shape: 'you', who: 'Jake' })).toMatchObject(MARKED);
    expect(w.seat(w.games[0].id, 'Jake')).toMatchObject({ payment_status: 'paid', self_paid_at: null });
    expect(await w.cards()).toEqual([]);
  });
  it('Ryan: $28.00 for himself and his guest Cam: the whole pair is marked', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    await w.guest(w.games[0].id, 'Ryan', 'Cam');
    expect(await w.send({ from: 'Ryan Smith', amount: '$28.00', who: 'Ryan' })).toMatchObject(MARKED);
    expect(w.seat(w.games[0].id, 'Ryan')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 2800 });
    const row = (await w.dash()).sessions.find((s: any) => s.id === w.games[0].id).roster.find((r: any) => r.name === 'Ryan');
    expect(row.owesCents).toBe(0);
    expect(await w.cards()).toEqual([]);
  });
  it('Justin: a new player seconds after joining, I paid tapped, a Transaction ID with letters (as his real email) or none at all: marked, and a second copy does nothing', async () => {
    for (const txn of ['52K17501TM000002A', null]) {
      const w = await world();
      await w.addPlayer('Justin');
      await w.join(w.games[0].id, 'Justin');
      await w.iPaid(w.games[0].id, 'Justin');
      const { fakeVenmoMail, replayVenmo } = await import('./venmo-replay');
      const raw = await fakeVenmoMail({ from: 'Justin Reed', amount: '$14.00', txn, note: w.note(0, 'Justin'), atMs: w.app.now });
      const r = await replayVenmo(w.app, raw);
      expect(r).toMatchObject(MARKED);
      expect(r.sent!.txnId).toMatch(txn ? /^52K17501TM000002A$/ : /^sig[0-9a-f]{40}$/);
      expect(w.seat(w.games[0].id, 'Justin')).toMatchObject({ payment_status: 'paid', self_paid_at: null });
      // Forwarded again: the same signature, so the same payment.
      expect(await replayVenmo(w.app, raw)).toMatchObject({ result: 'duplicate' });
      expect(w.log()).toHaveLength(1);
      expect(await w.cards()).toEqual([]);
    }
  });
});

describe('a player plus guests', () => {
  it("the player's own $14 alone: only their share is marked; then $14 more pays the guest's", async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    await w.guest(w.games[0].id, 'Blair', 'Cam');
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(MARKED);
    const row = async () => (await w.dash()).sessions.find((s: any) => s.id === w.games[0].id).roster.find((r: any) => r.name === 'Blair');
    expect(await row()).toMatchObject({ paymentStatus: 'unpaid', owesCents: 1400 });
    expect(await w.cards()).toEqual([]);
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(MARKED);
    expect(await row()).toMatchObject({ paymentStatus: 'paid', owesCents: 0 });
  });
  it('a pair with $10 credit: $18 pays both; $28 does not match', async () => {
    const w = await world();
    await w.credit('Blair', 1000);
    await w.join(w.games[0].id, 'Blair');
    await w.guest(w.games[0].id, 'Blair', 'Cam');
    const owes = (await w.dash()).sessions.find((s: any) => s.id === w.games[0].id).roster.find((r: any) => r.name === 'Blair').owesCents;
    expect(owes).toBe(1800);
    expect(await w.send({ from: 'Blair Stone', amount: '$28.00', who: 'Blair' })).toMatchObject(card('amount'));
    expect(await w.send({ from: 'Blair Stone', amount: '$18.00', who: 'Blair' })).toMatchObject(MARKED);
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('paid');
  });
  it('a note naming the guest never marks a seat: a card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    await w.guest(w.games[0].id, 'Blair', 'Cam');
    expect(await w.send({ from: 'Cam Stone', amount: '$14.00', who: 'Cam' })).toMatchObject(card('not_in_group'));
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('unpaid');
    expect(await w.cards()).toMatchObject([{ action: 'pick', sessionId: w.games[0].id }]);
  });
  // The site allows one guest per player per game, so 2 and 3 guests cannot be made in the database: the rule itself is tested for them.
  it('the rule for 1, 2 and 3 guests: everything owed, or only the own share; anything between is not guessed', () => {
    for (const guests of [1, 2, 3]) {
      const owed = Array(guests).fill(1400);
      expect(seatsPaidBy(1400 * (guests + 1), 1400, owed), `${guests} guests, all`).toBe('all');
      expect(seatsPaidBy(1400, 1400, owed), `${guests} guests, own`).toBe('own');
      for (let some = 2; some <= guests; some++) expect(seatsPaidBy(1400 * some, 1400, owed), `${guests} guests, ${some} shares`).toBeNull();
      expect(seatsPaidBy(1300, 1400, owed)).toBeNull();
    }
    // Credit on one share: each share's own amount counts.
    expect(seatsPaidBy(400 + 1400 + 1400, 400, [1400, 1400])).toBe('all');
    expect(seatsPaidBy(0, 0, [])).toBeNull();
    // The own share is paid already: the guest's share alone is all that is owed.
    expect(seatsPaidBy(1400, 0, [1400])).toBe('all');
  });
  it('an I paid of $28 waiting but $14 came (it could be either share or half of what they said): a card, not a guess', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    await w.guest(w.games[0].id, 'Blair', 'Cam');
    await w.iPaid(w.games[0].id, 'Blair');
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(card('amount'));
    const [c] = await w.cards();
    // Zip 186: nor is it offered (Mark paid there takes the $28 he said he sent).
    expect(c).toMatchObject({ cents: 1400, action: 'pick', pick: { player: { name: 'Blair' }, fits: [] } });
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect(w.seat(w.games[0].id, 'Blair').self_paid_at).not.toBeNull();
  });
});

describe('credit and lower amounts', () => {
  it('credit covers part: the rest matches, the full price is a card', async () => {
    const w = await world();
    await w.credit('Casey', 500);
    await w.join(w.games[0].id, 'Casey');
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey' })).toMatchObject(card('amount'));
    expect(await w.send({ from: 'Casey Jones', amount: '$9.00', who: 'Casey' })).toMatchObject(MARKED);
    // Zip 182: the $14 came on top of the $9 that paid the seat, so its card stays, as already paid.
    expect(await w.cards()).toMatchObject([{ cents: 1400, action: 'again' }]);
  });
  it('credit covers all of it: owes $0, already paid; Zip 182: the Venmo money is a card', async () => {
    const w = await world();
    await w.credit('Casey', 1400);
    await w.join(w.games[0].id, 'Casey');
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey' })).toMatchObject(card('already_paid'));
    expect(await w.cards()).toMatchObject([{ cents: 1400, action: 'again' }]);
    expect(await w.line()).toBe('Casey Jones $14 · Not marked · already paid');
  });
  it('after Finalize at a lower price: the lower price matches, the old $14 is a card (Zip 195: with Apply, the rest is credit)', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
    expect(await w.finalize(w.games[0].id)).toBe(1100);
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(card('amount'));
    expect(await w.send({ from: 'Casey Jones', amount: '$11.00', who: 'Casey' })).toMatchObject(MARKED);
    expect(await w.cards()).toMatchObject([{ cents: 1400, action: 'pick', pick: { player: { name: 'Blair' }, fits: [{ name: 'Blair', owesCents: 1100 }] } }]);
  });
  it('an I paid waiting with another amount: a card; with the same amount: confirmed', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Devon', 'Emery');
    await w.iPaid(w.games[0].id, 'Devon');
    await w.iPaid(w.games[0].id, 'Emery');
    expect(await w.send({ from: 'Devon Park', amount: '$9.00', who: 'Devon' })).toMatchObject(card('amount'));
    expect(w.seat(w.games[0].id, 'Devon').self_paid_at).not.toBeNull();
    expect(await w.send({ from: 'Emery Ross', amount: '$14.00', who: 'Emery' })).toMatchObject(MARKED);
    expect(w.seat(w.games[0].id, 'Emery').self_paid_at).toBeNull();
  });
  it('a 2-court game where 9 played: $12 matches', async () => {
    const nine = ['Gale', 'Harper', 'Indy'];
    const w = await world({ players: nine });
    const id = w.games[0].id;
    expect((await w.organizer.call('PUT', `/api/admin/sessions/${id}/courts`, { courts: 2, court: 15, court2: 16 }, { 'X-Game-Day-Card': 'on' })).status).toBe(200);
    await w.join(id, 'Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...nine);
    expect(await w.finalize(id)).toBe(1200);
    expect(await w.send({ from: 'Harper Quinn', amount: '$14.00', who: 'Harper' })).toMatchObject(card('amount'));
    expect(await w.send({ from: 'Gale Winters', amount: '$12.00', who: 'Gale' })).toMatchObject(MARKED);
  });
});

describe('tournament tickets', () => {
  it('the ticket price; a wrong amount is a card, and marks nothing', async () => {
    const w = await world();
    const t = await tournament(w, ['Blair', 'Casey']);
    expect(await w.send({ from: 'Blair Stone', amount: '$16.00', note: t.note('Blair') })).toMatchObject(MARKED);
    expect(t.ticket('Blair')).toMatchObject({ price_cents: 1600, paid_cents: 1600 });
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', note: t.note('Casey') })).toMatchObject(card('amount'));
    expect(t.ticket('Casey')).toBeUndefined();
    const [c] = await w.cards();
    expect(c).toMatchObject({ cents: 1400, action: 'pick', tournamentId: t.tid, pick: { player: { name: 'Casey' }, fits: [] } });
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect(t.ticket('Casey')).toBeUndefined();
    expect(await w.cards()).toHaveLength(1);
  });
  it('$5 credit on the ticket: $11 matches; credit covers all of it: already paid', async () => {
    const w = await world();
    const t = await tournament(w, ['Blair', 'Casey']);
    await w.credit('Blair', 500);
    await w.credit('Casey', 1600);
    expect((await t.lock('Blair')).data).toMatchObject({ dueCents: 1100 });
    expect((await t.lock('Casey')).data).toMatchObject({ dueCents: 0 });
    expect(await w.send({ from: 'Blair Stone', amount: '$11.00', note: t.note('Blair') })).toMatchObject(MARKED);
    expect(t.ticket('Blair')).toMatchObject({ price_cents: 1600, credit_cents: 500, paid_cents: 1100 });
    expect(await w.send({ from: 'Casey Jones', amount: '$16.00', note: t.note('Casey') })).toMatchObject(card('already_paid'));
    // Zip 182: her credit paid the ticket, so the Venmo money is one payment too many.
    expect(await w.cards()).toMatchObject([{ cents: 1600, action: 'again' }]);
  });
  it('a lower ticket price; a tournament nobody made; a player not on its list', async () => {
    const w = await world();
    const t = await tournament(w, ['Blair'], 900);
    expect(await w.send({ from: 'Blair Stone', amount: '$9.00', note: t.note('Blair') })).toMatchObject(MARKED);
    expect(await w.send({ from: 'Casey Jones', amount: '$9.00', note: 'Summer Classic ticket - Casey' })).toMatchObject(card('no_tournament'));
    expect(await w.send({ from: 'Casey Jones', amount: '$9.00', note: t.note('Casey') })).toMatchObject(card('not_in_tournament'));
    expect((await w.cards()).map((c) => c.action)).toEqual(['pick', 'pick']);
  });
});

describe('who and which game', () => {
  it('two players with the same first name: the payer’s name decides, else a card that opens that game', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    await w.join(w.games[0].id, 'Ryan S.', 'Ryan T.');
    expect(await w.send({ from: 'Morgan Vale', amount: '$14.00', who: 'Ryan' })).toMatchObject(card('same_name'));
    expect(await w.line()).toBe('Morgan Vale $14 · Not marked · two players share the name');
    expect(await w.cards()).toMatchObject([{ payer: 'Morgan Vale', action: 'pick', sessionId: w.games[0].id }]);
    expect(await w.send({ from: 'Ryan Smith', amount: '$14.00', who: 'Ryan' })).toMatchObject(MARKED);
    expect(w.seat(w.games[0].id, 'Ryan S.').payment_status).toBe('paid');
    expect(w.seat(w.games[0].id, 'Ryan T.').payment_status).toBe('unpaid');
  });
  it('two games the same day, in both: a card; in only one of them: marked', async () => {
    const w = await world();
    const [a, b] = w.games;
    // The second game moves to the first one's day, three hours later.
    const at = Date.parse(a.startsAt) + 3 * 3600_000;
    w.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(new Date(at).toISOString(), new Date(at + 2 * 3600_000).toISOString(), b.id);
    await w.join(a.id, 'Blair');
    await w.join(b.id, 'Blair', 'Casey');
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(card('two_games'));
    expect(await w.line()).toContain('Not marked · two games that day');
    expect(await w.cards()).toMatchObject([{ action: 'pick', sessionId: a.id }]);
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey' })).toMatchObject(MARKED);
  });
  it('the email came before the seat: a card; the player joins; Apply on it works', async () => {
    const w = await world();
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(card('not_in_game'));
    expect(await w.cards()).toMatchObject([{ action: 'pick', sessionId: w.games[0].id }]);
    await w.join(w.games[0].id, 'Blair');
    const [c] = await w.cards();
    expect(c).toMatchObject({ action: 'pick', pick: { likely: 0, fits: [{ name: 'Blair', sessionId: w.games[0].id }] } });
    expect((await w.tap(c.id, 'apply')).data).toEqual({ ok: true, changed: true });
    expect(w.seat(w.games[0].id, 'Blair')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400 });
  });
  it('no game that day; not in the group; a personal payment: only the last has no card', async () => {
    const w = await world();
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', note: 'Pickleball Sat Nov 7 - Blair' })).toMatchObject(card('no_game'));
    expect(await w.send({ from: 'Jo Nobody', amount: '$14.00', who: 'Jo' })).toMatchObject(card('not_in_group'));
    const r = await w.send({ from: 'Cafe Owner', amount: '$6.50', note: 'two coffees' });
    expect(r).toMatchObject(card('not_player'));
    // Its words never left the mail Worker.
    expect(JSON.stringify(r.sent)).not.toContain('coffee');
    expect(JSON.stringify(w.log())).not.toContain('coffee');
    // Alex, Dec 23: random money is only in the Settings list.
    expect((await w.cards()).map((c) => c.payer).sort()).toEqual(['Blair Stone', 'Jo Nobody']);
  });
  it('already paid: no card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    await w.markPaid(w.games[0].id, 'Blair');
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair' })).toMatchObject(card('already_paid'));
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
  });
});

describe('subjects', () => {
  it('both shapes, extra spaces, a period or none, odd names', async () => {
    const names = ['Ann', 'Bea', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
    const w = await world({ players: names });
    await w.join(w.games[0].id, ...names);
    const mails: [string, { from: string; shape?: 'you' | 'account'; subject?: string }][] = [
      ['Ann', { from: 'Ann Lee', shape: 'you' }],
      ['Bea', { from: 'Bea Lee', shape: 'account' }],
      ['Cal', { from: 'Cal Lee', subject: 'Cal   Lee  paid you  $14.00.' }],
      ['Dee', { from: 'Dee Lee', subject: 'Dee Lee paid $14.00 to your Venmo account' }],
      ['Eli', { from: 'Eli Van Dyke', shape: 'you' }],
      ['Fay', { from: "Fay O'Neil", shape: 'account' }],
      ['Gus', { from: 'Gus Peña', shape: 'account' }],
      ['Hal', { from: 'Hal', subject: 'Hal  paid  $14.00  to your Venmo account.' }],
    ];
    for (const [who, m] of mails) expect(await w.send({ amount: '$14.00', who, ...m }), who).toMatchObject(MARKED);
    expect(w.log().map((r) => r.payer)).toEqual(mails.map(([, m]) => m.from));
  });
  it('"$1,000.00" is read to the cent', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    const r = await w.send({ from: 'Blair Stone', amount: '$1,000.00', who: 'Blair' });
    expect(r).toMatchObject(card('amount'));
    expect(r.sent).toMatchObject({ amountCents: 100000 });
    expect(await w.cards()).toMatchObject([{ cents: 100000, payer: 'Blair Stone' }]);
  });
  it('an unknown Venmo subject with "paid" and an amount: never marked, shown with who sent it', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    const subject = 'Blair Stone paid your $14.00 request';
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair', subject })).toMatchObject({ did: 'unknown', result: 'no_match', reason: 'unknown_email' });
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('unpaid');
    expect(await w.line()).toBe('Blair Stone $14 · Not marked · new kind of Venmo email');
    expect(await w.cards()).toMatchObject([{ cents: 1400, payer: 'Blair Stone', why: 'new kind of Venmo email', action: 'pick', sessionId: w.games[0].id, pick: { likely: 0 } }]);
    expect(w.held()[0]).toMatchObject({ subject });
  });
  it('never payments to Alex: quietly ignored, no card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    for (const subject of ['You paid Blair Stone $14.00', 'You just paid $14.00', 'Your Venmo Standard transfer has been initiated', 'You have an upcoming scheduled payment', 'Your October transaction history', 'Blair Stone requests $14.00', 'Reminder: Blair Stone requests $14.00'])
      expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair', subject }), subject).toMatchObject({ did: 'rejected', result: 'rejected' });
    expect(await w.rows()).toEqual([]);
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('unpaid');
    for (const r of w.log()) expect(r).toMatchObject({ payer: null, note: null, player_id: null });
  });
  it('the body does not show the amount of the subject: never marked, a card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', bodyAmount: 'fourteen', who: 'Blair' })).toMatchObject(card('amount'));
    expect(w.seat(w.games[0].id, 'Blair').payment_status).toBe('unpaid');
    expect(await w.cards()).toMatchObject([{ action: 'pick', pick: { likely: 0, fits: [{ name: 'Blair' }] } }]);
  });
});

describe('twice, and no Telegram', () => {
  it('the same Transaction ID twice: the second is ignored quietly, matched or not', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    const [a, b] = [nextTxn(), nextTxn()];
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair', txn: a })).toMatchObject(MARKED);
    expect(await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Blair', txn: a })).toMatchObject({ result: 'duplicate' });
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey', txn: b })).toMatchObject(card('not_in_game'));
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey', txn: b })).toMatchObject({ result: 'duplicate' });
    expect(await w.cards()).toHaveLength(1);
    // Alex answers it; the same email once more does not bring it back.
    await w.tap((await w.cards())[0].id, 'ignore');
    expect(await w.send({ from: 'Casey Jones', amount: '$14.00', who: 'Casey', txn: b })).toMatchObject({ result: 'duplicate' });
    expect(await w.cards()).toEqual([]);
    expect(w.telegrams).toEqual([]);
  });
});
