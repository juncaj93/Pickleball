// Zip 175: the two emails of Mon Dec 21, 2026, replayed with their real subject, amount, note, date and time
// (last names and IDs made up; laid out as the real ones, which Alex let us read), and other layouts the long
// "to your Venmo account" email may have. Live, the old reader refused Brandon's before looking at any game: its Transaction ID has letters in it, and only
// digits were read.
import { describe, expect, it } from 'vitest';
import { amountShown, noteFrom, paymentSubject, txnIdFrom, verifyPaymentBody, verifyRejectedBody } from '../shared/venmoMail';
import { world } from './zip175-world';

const MARKED = { did: 'payment', result: 'marked_paid', reason: null };
const LONG = 'Brandon Taylor paid $11.00 to your Venmo account. Leave it in Venmo or transfer it to your bank account.';
const NOTE = 'Pickleball Mon Dec 21 - Brandon';
const ID = '52K17503TM000004A';
const OTHERS = ['Blair', 'Casey', 'Devon', 'Emery'];

/** Mon Dec 21's game with Brandon in it, played and finalized at $11, at 10:53 PM Eastern. */
async function monday() {
  const w = await world({ players: ['Brandon', 'Mitchel'], now: '2026-12-21T17:00:00Z' });
  // The fake group plays Tue and Thu: Monday's game is added by hand.
  const startsAt = '2026-12-22T00:30:00.000Z';
  expect((await w.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt: '2026-12-22T02:30:00.000Z' })).status).toBe(200);
  const mon = (await w.dash()).sessions.find((s: any) => s.startsAt === startsAt) as (typeof w.games)[number];
  w.games.push(mon);
  expect(w.note(w.games.length - 1, 'Brandon')).toBe(NOTE);
  await w.join(mon.id, 'Brandon', ...OTHERS);
  expect(await w.finalize(mon.id)).toBe(1100);
  w.app.now = Date.parse('2026-12-22T03:53:30Z');
  return { w, id: mon.id };
}

describe('Brandon, Mon Dec 21: $11.00, the long subject, a game already finalized', () => {
  it('I paid tapped, a Transaction ID with letters: confirmed, and the same payment again does nothing', async () => {
    const { w, id } = await monday();
    await w.iPaid(id, 'Brandon');
    expect(w.seat(id, 'Brandon')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1100 });
    const r = await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', note: NOTE, txn: ID });
    expect(r).toMatchObject(MARKED);
    expect(r.sent).toMatchObject({ txnId: ID, payer: 'Brandon Taylor', amountCents: 1100, note: NOTE });
    expect(w.seat(id, 'Brandon')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1100, self_paid_at: null });
    expect(w.pot('Brandon')).toBe(0);
    expect(await w.cards()).toEqual([]);
    expect(w.telegrams).toEqual([]);
    expect(await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', note: NOTE, txn: ID })).toMatchObject({ result: 'duplicate' });
    expect(w.log()).toHaveLength(1);
  });
  it('long or short subject, a Transaction ID of digits, with letters or none, I paid tapped or not: always marked on a finalized game', async () => {
    for (const shape of ['you', 'account'] as const)
      for (const txn of ['4200175000000000999', ID, null])
        for (const tapped of [true, false]) {
          const { w, id } = await monday();
          if (tapped) await w.iPaid(id, 'Brandon');
          expect(await w.send({ from: 'Brandon Taylor', shape, amount: '$11.00', note: NOTE, txn }), `${shape} ${txn} ${tapped}`).toMatchObject(MARKED);
          expect(w.seat(id, 'Brandon')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1100, self_paid_at: null });
        }
  });
  it('Alex already marked him by hand: quiet, no card, nothing changes', async () => {
    const { w, id } = await monday();
    await w.markPaid(id, 'Brandon');
    expect(await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', note: NOTE, txn: null })).toMatchObject({ result: 'no_match', reason: 'already_paid' });
    expect(await w.cards()).toEqual([]);
    expect(w.seat(id, 'Brandon')).toMatchObject({ payment_amount_cents: 1100 });
  });
});

describe('Mitchel, the same night: $11.00 for Tue Dec 22, the short subject, $3 credit', () => {
  it('marked, with the credit used', async () => {
    const { w } = await monday();
    const at = w.games.findIndex((_, i) => w.note(i, 'Mitchel') === 'Pickleball Tue Dec 22 - Mitchel');
    await w.credit('Mitchel', 300);
    await w.join(w.games[at].id, 'Mitchel');
    expect(await w.send({ from: 'Mitchel Reed', subject: 'Mitchel Reed paid you $11.00', amount: '$11.00', note: 'Pickleball Tue Dec 22 - Mitchel' })).toMatchObject(MARKED);
    expect(w.seat(w.games[at].id, 'Mitchel')).toMatchObject({ payment_status: 'paid', self_paid_at: null });
    expect(w.pot('Mitchel')).toBe(0);
  });
});

describe('the long email laid out another way', () => {
  const layouts: Record<string, string[]> = {
    'cents raised, in their own tags': ['<table><tr><td>$</td><td>11</td><td><sup>00</sup></td></tr></table>', `<p>${NOTE}</p>`],
    'words around the note': ['<p>Amount $11.00</p>', `<p>Note: ${NOTE}</p>`],
    'the note in quotes': ['<p>$11.00</p>', `<p>“${NOTE}”</p>`],
    'the note cut over two lines': ['<p>$11.00</p>', '<p>Pickleball Mon Dec 21 -<br>Brandon</p>'],
    'even dollars without cents': ['<p>You got $11 from Brandon Taylor</p>', `<div>${NOTE}</div>`],
  };
  for (const [name, lines] of Object.entries(layouts))
    it(`${name}: marked`, async () => {
      const { w, id } = await monday();
      await w.iPaid(id, 'Brandon');
      expect(await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', lines })).toMatchObject(MARKED);
      expect(w.seat(id, 'Brandon').self_paid_at).toBeNull();
    });
  it('the payer typed something in front of the note: never skipped, always a card, nobody marked', async () => {
    for (const words of ['For Blair:', 'This is for Blair, not me.', 'Dinner. I already paid cash for', 'Note: for Blair', 'Brandon Taylor paid $11.00 for'])
      for (const paid of [true, false]) {
        const { w, id } = await monday();
        if (paid) await w.markPaid(id, 'Brandon');
        const before = w.seat(id, 'Brandon');
        expect((await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', note: `${words} ${NOTE}`, txn: null })).result, words).toBe('no_match');
        expect(await w.cards(), words).toMatchObject([{ cents: 1100, action: 'pick' }]);
        expect(w.seat(id, 'Brandon')).toEqual(before);
      }
  });
  it('a layout the site cannot read at all: never lost, a card for Alex', async () => {
    const { w, id } = await monday();
    await w.iPaid(id, 'Brandon');
    expect((await w.send({ from: 'Brandon Taylor', subject: LONG, amount: '$11.00', lines: ['<p>See this payment in the app</p>'] })).result).toBe('no_match');
    expect(await w.cards()).toMatchObject([{ cents: 1100, payer: 'Brandon Taylor', action: 'pick' }]);
    expect(w.seat(id, 'Brandon').self_paid_at).not.toBeNull();
  });
  it('the two kinds of Transaction ID', () => {
    expect(txnIdFrom(['Transaction ID', ID, 'Sent to'])).toBe(ID);
    expect(txnIdFrom(['Transaction ID', '4200175000000000999', 'Sent to'])).toBe('4200175000000000999');
    for (const lines of [['Transaction ID', 'Sent to'], ['Transaction ID', 'ALEXJUNCAJ'], ['Transaction ID', ID.toLowerCase()], ['Transaction ID', 'AB1234567-89'], ['Transaction ID', `${ID}-1`], ['Transaction ID', 'DEC212026'], ['Transaction ID', ID, 'Transaction ID', '52K17503TM000005A'], ['Transaction ID', `${ID}${ID}`]]) expect(txnIdFrom(lines), String(lines)).toBeNull();
    const pay = { amountCents: 1100, payer: 'Brandon Taylor', note: NOTE, paidAtMs: 1 };
    expect(verifyPaymentBody({ ...pay, txnId: ID })).toMatchObject({ txnId: ID });
    for (const txnId of ['abc', ID.toLowerCase(), `${ID} `, "1' OR '1", '']) expect(verifyPaymentBody({ ...pay, txnId }), txnId).toBeNull();
    expect(verifyRejectedBody({ txnId: ID, amountCents: 1100 })).toMatchObject({ txnId: ID });
  });
  it('the reader itself', () => {
    expect(paymentSubject(LONG)).toEqual({ payer: 'Brandon Taylor', amountCents: 1100 });
    for (const [lines, cents, shown] of [
      [['$11.00'], 1100, true], [['+ $ 11.00'], 1100, true], [['$', '11', '00'], 1100, true], [['$11'], 1100, true], [['$1,100.00'], 110000, true], [['$1100.00'], 110000, true],
      [['$111.00'], 1100, false], [['$11.50'], 1100, false], [['$11', '50'], 1100, false], [['$1,100.00'], 1100, false], [['$110.0'], 1100, false], [['$11,000.00'], 1100, false], [['$1,100.00'], 100, false], [['11.00'], 1100, false], [[], 1100, false],
    ] as [string[], number, boolean][])
      expect(amountShown(lines, cents), `${lines} ${cents}`).toBe(shown);
    // An exact line wins; two different notes and a personal note are still not read (several games are, since Zip 185).
    expect(noteFrom([`Note: ${NOTE} and more`, NOTE])).toBe(NOTE);
    expect(noteFrom([`Note: ${NOTE}`, 'Note: Pickleball Mon Dec 21 - Blair'])).toBeNull();
    expect(noteFrom(['Note: Pickleball Tue Dec 15, Thu Dec 17 - Ryan'])).toBe('Pickleball Tue Dec 15, Thu Dec 17 - Ryan');
    expect(noteFrom(['thanks for Pickleball', 'Mon Dec 21 - Brandon'])).toBeNull();
    expect(noteFrom(['Pickleball Mon Dec 21 - guest', 'Billy'])).toBeNull();
    expect(noteFrom(['coffee'])).toBeNull();
  });
});
