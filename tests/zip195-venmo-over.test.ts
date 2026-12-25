// Zip 195: a Venmo payment of the up-front price ("$14") for a game that finalized cheaper since. Its card gets Apply: it pays what is owed and the rest
// is their credit, on Home and in Settings, and taking it off again takes back both. Only when one player and one game fit.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { world } from './zip175-world';

type World = Awaited<ReturnType<typeof world>>;
const CASEY = 'Casey Moss';
const SIX = ['Blair', 'Casey', 'Devon', 'Ellis', 'Fern', 'Gale'];

/** Six play, so it finalizes cheaper than $14. Casey owes that. */
async function cheaper(before?: (w: World) => Promise<void>) {
  const w = await world({ players: ['Fern', 'Gale'] });
  for (const n of SIX) if (!w.byName[n]) await w.addPlayer(n);
  await w.join(w.games[0].id, ...SIX);
  await before?.(w);
  const price = await w.finalize(w.games[0].id);
  expect(price).toBeGreaterThan(0);
  expect(price).toBeLessThan(1400);
  return { w, price, over: 1400 - price };
}
const books = (w: World) => {
  const all = w.app.db.raw.prepare(readFileSync('scripts/integrity-checks.sql', 'utf8')).get() as Record<string, number>;
  for (const [k, v] of Object.entries(all)) if (!k.startsWith('info_')) expect(Number(v), k).toBe(0);
};
const apply = (w: World, id: string, name = 'Casey', game = 0) => w.act(id, { action: 'apply', playerId: w.byName[name], sessionId: w.games[game].id });

describe('a payment of the up-front price, and the game is cheaper now', () => {
  it('its card has Apply: what is owed is paid, the rest is credit, and Not pickleball takes back both', async () => {
    const { w, price, over } = await cheaper();
    expect(await w.send({ from: CASEY, amount: '$14.00', who: 'Casey' })).toMatchObject({ result: 'no_match', reason: 'amount' });
    expect(w.seat(w.games[0].id, 'Casey').payment_status).toBe('unpaid');
    expect(w.pot('Casey')).toBe(0);
    const [card] = await w.cards();
    expect(card.pick!.likely).toBe(0);
    expect(card.pick!.fits).toMatchObject([{ name: 'Casey', sessionId: w.games[0].id, owesCents: price }]);
    // The same in Settings.
    const [row] = await w.rows();
    expect(row).toMatchObject({ state: 'open', pick: { likely: 0, fits: card.pick!.fits } });

    expect((await w.tap(card.id, 'apply')).status).toBe(200);
    expect(w.seat(w.games[0].id, 'Casey')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400, self_paid_at: null });
    expect(w.pot('Casey')).toBe(over);
    expect(await w.cards()).toEqual([]);
    expect(await w.line()).toMatch(/^Casey Moss .14 · .* game$/);
    books(w);
    // Tapped again on another phone: nothing more.
    expect((await apply(w, card.id)).status).toBe(409);
    expect(w.pot('Casey')).toBe(over);

    const open = (await w.organizer.call('GET', `/api/admin/venmo/${card.id}`)).data;
    expect(open.undo).toContain('Casey will owe ');
    expect((await w.act(card.id, { action: 'not_pickleball' })).status).toBe(200);
    expect(w.seat(w.games[0].id, 'Casey')).toMatchObject({ payment_status: 'unpaid', payment_amount_cents: null });
    expect(w.pot('Casey')).toBe(0);
    books(w);
    // And on again, from Settings.
    await w.act(card.id, { action: 'undo_ignore' });
    expect((await apply(w, card.id)).status).toBe(200);
    expect(w.pot('Casey')).toBe(over);
    books(w);
  });

  it('Unmark in the game takes back both too, and not once the credit is spent', async () => {
    const { w, over } = await cheaper();
    await w.send({ from: CASEY, amount: '$14.00', who: 'Casey' });
    const [card] = await w.cards();
    await w.tap(card.id, 'apply');
    const unmark = () => w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/payment`, { playerId: w.byName.Casey, paid: false });
    expect((await unmark()).status).toBe(200);
    expect(w.pot('Casey')).toBe(0);
    books(w);
    expect(await w.line()).toMatch(/Ignored$/);
    expect((await apply(w, card.id)).status).toBe(200);
    expect(w.pot('Casey')).toBe(over);
    // Some of it is gone: the payment stays, and so does what is left of the credit.
    const took = await w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-adjust`, { direction: 'remove', cents: 100, reason: 'Test credit', seen: over });
    expect(took.status, took.text).toBe(200);
    expect(w.pot('Casey')).toBe(over - 100);
    expect((await w.act(card.id, { action: 'not_pickleball' })).status).toBe(409);
    expect((await unmark()).status).toBe(409);
    expect(w.seat(w.games[0].id, 'Casey').payment_status).toBe('paid');
    expect(w.pot('Casey')).toBe(over - 100);
    books(w);
  });

  it('with a guest: both shares, and the rest of both', async () => {
    const { w, price } = await cheaper((x) => x.guest(x.games[0].id, 'Casey', 'Sam'));
    await w.send({ from: CASEY, amount: '$28.00', who: 'Casey' });
    const [card] = await w.cards();
    expect(card.pick!.fits).toMatchObject([{ owesCents: 2 * price }]);
    expect((await w.tap(card.id, 'apply')).status).toBe(200);
    expect(w.seat(w.games[0].id, 'Casey')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 2800 });
    expect(w.pot('Casey')).toBe(2800 - 2 * price);
    books(w);
    expect((await w.act(card.id, { action: 'not_pickleball' })).status).toBe(200);
    expect(w.pot('Casey')).toBe(0);
    books(w);
  });

  it('without the site’s note it is a card too, for a sender who is one player', async () => {
    const { w, over } = await cheaper();
    await w.send({ from: CASEY, amount: '$14.00', note: 'thanks' });
    const [card] = await w.cards();
    expect(card.pick).toMatchObject({ likely: 0, player: { name: 'Casey' } });
    expect((await w.tap(card.id, 'apply')).status).toBe(200);
    expect(w.pot('Casey')).toBe(over);
    books(w);
  });

  it('only the up-front price, never another amount', async () => {
    const { w, price } = await cheaper();
    for (const [i, cents] of [price + 100, 1300, 1500, 2000].entries()) {
      await w.send({ from: CASEY, amount: `$${(cents / 100).toFixed(2)}`, who: 'Casey', txn: `400000000000000000${i}` });
      const [card] = await w.cards();
      expect(card.pick!.fits.filter((f) => f.playerId === w.byName.Casey), String(cents)).toEqual([]);
      expect((await apply(w, card.id)).status).toBe(409);
      await w.act(card.id, { action: 'ignore' });
    }
    expect(w.pot('Casey')).toBe(0);
  });

  it('never when two cheap games fit', async () => {
    const { w } = await cheaper();
    w.app.now = Date.parse(w.games[1].startsAt) - 20 * 3600_000;
    await w.join(w.games[1].id, ...SIX);
    await w.finalize(w.games[1].id);
    await w.send({ from: CASEY, amount: '$14.00', note: 'pickleball' });
    const [a] = await w.cards();
    expect(a.pick!.fits.filter((f) => f.playerId === w.byName.Casey)).toEqual([]);
    expect((await apply(w, a.id)).status).toBe(409);
  });

  it('a game that is exactly $14 comes first, and a stranger gets nothing', async () => {
    const { w } = await cheaper();
    await w.send({ from: 'Vic Stranger', amount: '$14.00', note: 'pickleball' });
    expect((await w.cards())[0].pick!.fits).toEqual([]);
    await w.join(w.games[1].id, 'Casey');
    await w.send({ from: CASEY, amount: '$14.00', note: 'thank you', txn: '4000000000000000009' });
    const card = (await w.cards()).find((c) => c.payer === CASEY)!;
    expect(card.pick!.fits.map((f) => [f.sessionId, f.owesCents])).toEqual([[w.games[1].id, undefined]]);
  });

  it('a seat that is paid already is not touched', async () => {
    const { w } = await cheaper();
    await w.markPaid(w.games[0].id, 'Casey');
    await w.send({ from: CASEY, amount: '$14.00', note: 'pickleball' });
    for (const card of await w.cards()) expect((await apply(w, card.id)).status).toBe(409);
    expect(w.pot('Casey')).toBe(0);
    books(w);
  });

  it('Reopen and Finalize again after it: the money still adds up', async () => {
    const { w, over } = await cheaper();
    await w.send({ from: CASEY, amount: '$14.00', who: 'Casey' });
    await w.tap((await w.cards())[0].id, 'apply');
    const re = await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/reopen`, {});
    expect(re.status, re.text).toBe(200);
    expect(w.pot('Casey')).toBe(0);
    books(w);
    await w.finalize(w.games[0].id);
    expect(w.pot('Casey')).toBe(over);
    books(w);
  });
});
