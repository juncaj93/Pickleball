// Zip 179: Venmo auto-paid with 2 and 3 guests, through the real mail check and the real matcher (tests/venmo-replay.ts). Names are made up.
import { describe, expect, it } from 'vitest';
import { seatsPaidBy } from '../shared/venmoAutoPaid';
import { type World, tournament, world } from './zip175-world';

const G = ['Cam', 'Kit', 'Lee'];
async function start(guests: string[], paidFirst = false) {
  const w = await world();
  const id = w.games[0].id;
  await w.join(id, 'Blair', 'Casey', 'Devon');
  if (paidFirst) await w.markPaid(id, 'Blair');
  for (const g of guests) await w.guest(id, 'Blair', g);
  return { w, id };
}
const pay = (w: World, dollars: number, name = 'Blair Stone') => w.send({ from: name, amount: `$${dollars}.00`, who: 'Blair' });
async function seat(w: World, id: string) {
  const r = (await w.dash()).sessions.find((s: any) => s.id === id).roster.find((x: any) => x.name === 'Blair');
  return { host: r.hostShare ? r.hostShare.paid : r.paymentStatus === 'paid', guests: (r.guests ?? []).map((g: any) => g.paid), owes: r.owesCents, waiting: r.selfPaid === true };
}

describe('seatsPaidBy', () => {
  it('everyone, only the player, the one set that fits, or nobody guessed', () => {
    expect(seatsPaidBy(5600, 1400, [1400, 1400, 1400])).toBe('all');
    expect(seatsPaidBy(1400, 1400, [1400, 1400, 1400])).toBe('own');
    expect(seatsPaidBy(2800, 1400, [1400, 1400, 1400])).toBeNull();
    expect(seatsPaidBy(1400, 0, [1400, 0, 0])).toBe('all');
    expect(seatsPaidBy(1400, 0, [1400, 1400, 0])).toBeNull();
    expect(seatsPaidBy(1100, 1400, [1100, 1400])).toEqual({ host: false, guests: [0] });
    expect(seatsPaidBy(2800, 1100, [1400, 1400])).toEqual({ host: false, guests: [0, 1] });
    expect(seatsPaidBy(1300, 1400, [1400])).toBeNull();
  });
});

describe('a Venmo payment from a player with guests', () => {
  for (let n = 0; n <= 3; n++)
    it(`the player plus ${n} guests: $${14 * (n + 1)} marks them all`, async () => {
      const { w, id } = await start(G.slice(0, n));
      expect((await pay(w, 14 * (n + 1))).result).toBe('marked_paid');
      expect(await seat(w, id)).toEqual({ host: true, guests: G.slice(0, n).map(() => true), owes: 0, waiting: false });
      expect(await w.cards()).toEqual([]);
      expect(w.pot('Blair')).toBe(0);
    });
  for (let n = 1; n <= 3; n++)
    it(`the player already paid, then ${n} guest${n > 1 ? 's' : ''}: $${14 * n} marks only the guests`, async () => {
      const { w, id } = await start(G.slice(0, n), true);
      expect((await pay(w, 14 * n)).result).toBe('marked_paid');
      expect(await seat(w, id)).toEqual({ host: true, guests: G.slice(0, n).map(() => true), owes: 0, waiting: false });
      expect(w.seat(id, 'Blair').payment_amount_cents).toBe(1400 * (n + 1));
    });
  it('only the player ($14 with 3 guests owing): the player is paid, the guests still owe', async () => {
    const { w, id } = await start(G);
    expect((await pay(w, 14)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [false, false, false], owes: 4200, waiting: false });
    // Then the rest in one payment.
    expect((await pay(w, 42)).result).toBe('marked_paid');
    expect((await seat(w, id)).owes).toBe(0);
  });
  it('$28 with 3 guests owing: nobody can say for whom, so it waits on the Home card and marks nothing', async () => {
    const { w, id } = await start(G);
    expect((await pay(w, 28)).result).not.toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: false, guests: [false, false, false], owes: 5600, waiting: false });
    expect(await w.cards()).toHaveLength(1);
  });
  it('$14 when the player is paid and 2 guests owe: which guest is a guess, so it goes to the card', async () => {
    const { w, id } = await start(G.slice(0, 2), true);
    expect((await pay(w, 14)).result).not.toBe('marked_paid');
    expect(await seat(w, id)).toMatchObject({ host: true, guests: [false, false], owes: 2800 });
    expect(await w.cards()).toHaveLength(1);
  });
  it('an I paid waiting for the player, a guest added after, then $28: all confirmed', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair', 'Casey');
    await w.iPaid(id, 'Blair');
    await w.guest(id, 'Blair', 'Cam');
    expect((await pay(w, 28)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [true], owes: 0, waiting: false });
  });
  it('a guest added after Finalize: the final price marks that guest, and no credit is made', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
    for (const n of ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']) await w.markPaid(id, n);
    expect(await w.finalize(id)).toBe(1100);
    await w.guest(id, 'Blair', 'Cam');
    expect((await seat(w, id)).owes).toBe(1100);
    const pot = w.pot('Blair');
    expect((await pay(w, 11)).result).toBe('marked_paid');
    expect(await seat(w, id)).toMatchObject({ host: true, guests: [true], owes: 0 });
    expect(w.pot('Blair')).toBe(pot);
  });
});

describe('tournaments are not changed by guests', () => {
  it('a ticket is one ticket: the exact price marks it, two tickets’ worth does not, and the game guests stay out of it', async () => {
    const { w, id } = await start(G);
    const t = await tournament(w, ['Blair', 'Casey']);
    await t.lock('Blair');
    const before = await seat(w, id);
    expect((await w.send({ from: 'Blair Stone', amount: '$32.00', note: t.note('Blair') })).result).not.toBe('marked_paid');
    expect(t.ticket('Blair')!.paid_cents ?? 0).toBe(0);
    expect((await w.send({ from: 'Blair Stone', amount: '$16.00', note: t.note('Blair') })).result).toBe('marked_paid');
    expect(t.ticket('Blair')!.paid_cents).toBe(1600);
    expect(await seat(w, id)).toEqual(before);
  });
});
