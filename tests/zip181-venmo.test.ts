// Zip 181 (🎾181.audit): every mix of a Venmo payment that can come in on a game night, replayed through the real mail check and the real matcher:
// both email subjects, before and after Finalize, 0 to 3 guests, with and without credit, 1 and 2 courts. The amounts owed are worked out here, not
// asked from the site. The right amount marks that player and nobody else; an amount that does not fit marks nobody and waits on a Home card.
// Names and Transaction IDs are made up.
import { describe, expect, it } from 'vitest';
import { type World, world } from './zip175-world';

const EXTRA = ['Gale', 'Harper', 'Indy'];
const GUESTS = ['Cam', 'Kit', 'Lee'];
/** Alex's rule written out: 4 seats a court share $14 each, whole dollars, never more than $14. */
const priceFor = (played: number, courts: number) => Math.min(14, Math.floor((courts * 4 * 14) / played)) * 100;
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

type Seat = { paid: boolean; guests: boolean[]; owes: number };
/** Every seat of the game as the organizer sees it: who is paid, what is still owed. */
async function board(w: World, id: string): Promise<Record<string, Seat>> {
  const roster = (await w.dash()).sessions.find((s: any) => s.id === id).roster as any[];
  const out: Record<string, Seat> = {};
  for (const r of roster) {
    out[r.name] = { paid: r.hostShare ? r.hostShare.paid : r.paymentStatus === 'paid', guests: (r.guests ?? []).map((g: any) => g.paid), owes: r.owesCents };
  }
  return out;
}
const others = (b: Record<string, Seat>, name: string) => Object.fromEntries(Object.entries(b).filter(([n]) => n !== name));

async function mix(shape: 'you' | 'account', finalized: boolean, courts: number, guests: number, credit: number) {
  const say = `${guests} guests, ${usd(credit)} credit`;
  const w = await world({ players: EXTRA });
  const id = w.games[0].id;
  if (courts === 2) {
    const r = await w.organizer.call('PUT', `/api/admin/sessions/${id}/courts`, { courts: 2, court: 15, court2: 16 }, { 'X-Game-Day-Card': 'on' });
    expect(r.status).toBe(200);
  }
  if (credit) for (const n of ['Blair', 'Casey']) await w.credit(n, credit);
  // 1 court holds 8, 2 courts 16. Blair pays the right amount, Casey the wrong one.
  const crowd = courts === 2 ? ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...EXTRA] : ['Blair', 'Casey', 'Devon'];
  await w.join(id, ...crowd);
  for (const g of GUESTS.slice(0, guests)) await w.guest(id, 'Blair', g);
  const each = finalized ? priceFor(crowd.length + guests, courts) : 1400;
  if (finalized) expect(await w.finalize(id), say).toBe(each);
  const owed = each * (1 + guests) - credit;
  const before = await board(w, id);
  expect(before.Blair.owes, say).toBe(owed);
  expect(before.Casey.owes, say).toBe(each - credit);

  // A dollar too much and a dollar too little: nobody is marked, each one waits on Home.
  for (const off of [100, -100]) {
    const r = await w.send({ from: 'Casey Vale', amount: usd(each - credit + off), who: 'Casey', shape });
    expect(r.result, say).not.toBe('marked_paid');
    expect(await board(w, id), say).toEqual(before);
  }
  expect(await w.cards(), say).toHaveLength(2);

  // The right amount: Blair and all of Blair's guests, nobody else. The same email again changes nothing.
  const mail = { from: 'Blair Stone', amount: usd(owed), who: 'Blair', shape, txn: '4100000000000000181' };
  for (const time of ['first', 'again']) {
    const r = await w.send(mail);
    expect(r.result === 'marked_paid', `${say}, ${time}`).toBe(time === 'first');
    const after = await board(w, id);
    expect(after.Blair, `${say}, ${time}`).toEqual({ paid: true, guests: GUESTS.slice(0, guests).map(() => true), owes: 0 });
    expect(others(after, 'Blair'), `${say}, ${time}`).toEqual(others(before, 'Blair'));
    expect(w.pot('Blair'), `${say}, ${time}: no credit made or lost`).toBe(0);
    expect(await w.cards(), `${say}, ${time}`).toHaveLength(2);
  }
}

for (const shape of ['you', 'account'] as const) {
  describe(shape === 'you' ? 'the short subject, "paid you $14.00"' : 'the long subject, "paid $14.00 to your Venmo account"', () => {
    for (const finalized of [false, true]) {
      for (const courts of [1, 2]) {
        it(`${finalized ? 'after' : 'before'} Finalize, courts: ${courts}. 0 to 3 guests, no credit and $5 credit`, async () => {
          for (const guests of [0, 1, 2, 3]) for (const credit of [0, 500]) await mix(shape, finalized, courts, guests, credit);
        }, 120_000);
      }
    }

    it('paid before Finalize, then the price drops: the change is credit, and paying a second time is never a second mark', async () => {
      for (const guests of [0, 2]) {
        const w = await world({ players: EXTRA });
        const id = w.games[0].id;
        await w.join(id, 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie');
        for (const g of GUESTS.slice(0, guests)) await w.guest(id, 'Blair', g);
        expect((await w.send({ from: 'Blair Stone', amount: usd(1400 * (1 + guests)), who: 'Blair', shape })).result).toBe('marked_paid');
        const each = priceFor(5 + guests, 1);
        expect(await w.finalize(id)).toBe(each);
        const back = (1400 - each) * (1 + guests);
        expect(w.pot('Blair')).toBe(back);
        const before = await board(w, id);
        expect(before.Blair.owes).toBe(0);
        const again = await w.send({ from: 'Blair Stone', amount: usd(each * (1 + guests)), who: 'Blair', shape });
        expect(again.result).not.toBe('marked_paid');
        expect(await board(w, id)).toEqual(before);
        expect(w.pot('Blair')).toBe(back);
      }
    });
  });
}
