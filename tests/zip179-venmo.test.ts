// Zip 179: Venmo auto-paid with 2 and 3 guests, through the real mail check and the real matcher (tests/venmo-replay.ts). Names are made up.
import { describe, expect, it } from 'vitest';
import { seatsPaidBy } from '../shared/venmoAutoPaid';
import { venmoRequestLinks } from '../shared/venmoRequest';
import { owedHomeGames, remindRows, requestName } from '../src/pages/admin/moneyList';
import { reminderText } from '../src/pages/admin/textMenu';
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

describe('one Request per player, for all they still owe (Alex, Dec 22)', () => {
  /** What the Request on Blair's row asks for: the amount and the note, read out of the real link. */
  async function request(w: World, id: string) {
    const d = await w.dash();
    const s = d.sessions.find((x: any) => x.id === id);
    const rows = remindRows(s).filter((r) => r.name === 'Blair');
    expect(rows).toHaveLength(1);
    const q = new URL(venmoRequestLinks('blair-venmo', rows[0].owesCents, s.startsAt, d.group.timezone, requestName(rows[0]))!.url).searchParams;
    return { amount: q.get('amount')!, note: q.get('note')!, text: reminderText(d, rows[0].playerId, 'Blair', s), n: remindRows(s).length };
  }
  const pays = (w: World, r: { amount: string; note: string }) => w.send({ from: 'Blair Stone', amount: `$${Number(r.amount).toFixed(2)}`, note: r.note });

  it('paid, 3 guests not: one line for $42 with the player’s name in the note, and paying it marks all three', async () => {
    const { w, id } = await start(G, true);
    const r = await request(w, id);
    expect(Number(r.amount)).toBe(42);
    expect(r.note).toMatch(/^Pickleball \w{3} \w{3} \d+ - Blair$/);
    expect(r.text).toContain('$42');
    expect(r.n).toBe(3); // Blair, Casey, Devon: people to message, not seats
    expect((await pays(w, r)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [true, true, true], owes: 0, waiting: false });
  });
  for (const credit of [0, 500])
    it(`nobody paid, $${credit / 100} credit used: the request is the whole rest and paying it marks all four`, async () => {
      const w = await world();
      const id = w.games[0].id;
      if (credit) await w.credit('Blair', credit);
      await w.join(id, 'Blair', 'Casey');
      for (const g of G) await w.guest(id, 'Blair', g);
      const r = await request(w, id);
      expect(Number(r.amount)).toBe((5600 - credit) / 100);
      expect((await pays(w, r)).result).toBe('marked_paid');
      expect(await seat(w, id)).toEqual({ host: true, guests: [true, true, true], owes: 0, waiting: false });
    });
  it('one guest marked paid already: the request is only what is left', async () => {
    const { w, id } = await start(G, true);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/guest/share`, { playerId: w.byName.Blair, who: 'guest', guest: 'Kit', paid: true })).status).toBe(200);
    const r = await request(w, id);
    expect(Number(r.amount)).toBe(28);
    expect((await pays(w, r)).result).toBe('marked_paid');
    expect((await seat(w, id)).owes).toBe(0);
  });
  it('an I paid still waiting for the player’s own $14: the request is for the guests, and paying it marks them', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair', 'Casey');
    await w.iPaid(id, 'Blair');
    for (const g of G) await w.guest(id, 'Blair', g);
    const r = await request(w, id);
    expect(Number(r.amount)).toBe(42);
    expect(r.text).toContain('$42');
    const sent = await pays(w, r);
    const now = await seat(w, id);
    expect({ sent: sent.result, guests: now.guests, waiting: now.waiting, owes: now.owes }).toEqual({ sent: 'marked_paid', guests: [true, true, true], waiting: true, owes: 0 });
    // Then their own $14 arrives.
    expect((await pay(w, 14)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [true, true, true], owes: 0, waiting: false });
  });
  it('I paid $14 waiting, Finalize at $11, a late guest: the $8 left is taken as it is, then the $14 settles the seat', async () => {
    const w = await world();
    const id = w.games[0].id;
    const names = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
    await w.join(id, ...names);
    await w.iPaid(id, 'Blair');
    expect(await w.finalize(id)).toBe(1100);
    await w.guest(id, 'Blair', 'Cam');
    const r = await request(w, id);
    expect(Number(r.amount)).toBe(8);
    expect((await pays(w, r)).result).toBe('marked_paid');
    expect(await seat(w, id)).toMatchObject({ host: true, guests: [true], waiting: true });
    expect((await pay(w, 14)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [true], owes: 0, waiting: false });
    expect(w.pot('Blair')).toBe(0); // $22 sent, $22 owed
  });
  it('the same $8 from a Home card: Mark paid takes it the same way, and the I paid keeps waiting', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
    await w.iPaid(id, 'Blair');
    await w.finalize(id);
    // The money came before the guest was added, so it fits nothing yet and waits on the card.
    expect((await pay(w, 8)).result).not.toBe('marked_paid');
    await w.guest(id, 'Blair', 'Cam');
    const [card] = await w.cards();
    expect((await w.tap(card.id, 'apply')).status).toBe(200);
    expect(await seat(w, id)).toMatchObject({ host: true, guests: [true], waiting: true });
    expect((await pay(w, 14)).result).toBe('marked_paid');
    expect(await seat(w, id)).toEqual({ host: true, guests: [true], owes: 0, waiting: false });
    expect(w.pot('Blair')).toBe(0);
  });
  it('the Home card lists a player whose I paid waits while their guest owes', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair');
    await w.iPaid(id, 'Blair');
    await w.guest(id, 'Blair', 'Cam');
    w.app.now = Date.parse(w.games[0].startsAt) - 3600_000;
    const g = owedHomeGames(await w.dash()).find((x) => x.s.id === id);
    expect(g?.rows.map((r) => [r.name, r.owesCents])).toEqual([['Blair', 1400]]);
  });
  it('a player with no guests: the request is as it always was (no name in the note)', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair');
    expect((await request(w, id)).note).toMatch(/^Pickleball \w{3} \w{3} \d+$/);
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
