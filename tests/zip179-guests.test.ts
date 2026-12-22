// Zip 179 (🎾179.guests): up to 3 guests a player, and a guest added after the player paid (also after Finalize). Real server, real money rules.
import { describe, expect, it } from 'vitest';
import { hostDropText, packGuests, guestsOf, seatUnits, sharesPaid, whoPlayedNotes, guestLine, alertName } from '../shared/guestSpot';
import { formatPrice } from '../shared/money';
import { addGuest, admin, at, call, credit, drop, finalize, game, health, HOUR, join, markPaid, mineOn, orgIn, owedOf, pot, roster, rowOf, selfPaid, sessOf, type W, world } from './zip49-world';
import { readFileSync } from 'node:fs';

const share = (w: W, sid: string, host: string, guest: string | null, paid: boolean) =>
  admin(w, 'POST', `/api/admin/sessions/${sid}/guest/share`, { playerId: w.byName[host], ...(guest ? { who: 'guest', guest } : { who: 'host' }), paid });
const off = (w: W, sid: string, host: string, guest: string) => admin(w, 'POST', `/api/admin/sessions/${sid}/guest/remove`, { playerId: w.byName[host], guest });
const unmark = (w: W, sid: string, name: string) => admin(w, 'POST', `/api/admin/sessions/${sid}/payment`, { playerId: w.byName[name], paid: false });
const ok = (r: { status: number; text: string }) => expect(r.status, r.text).toBe(200);
const db = (w: W) => (w.app.db as any).raw;
const people = (r: any) => ({ host: r.hostShare?.paid, guests: (r.guests ?? []).map((g: any) => `${g.name}:${g.paid ? 'paid' : g.owesCents}`) });
const two = (w: W, sid: string) => db(w).prepare('UPDATE sessions SET courts = 2 WHERE id = ?').run(sid);
const ended = (w: W, g: { end: number }) => {
  w.app.now = g.end + HOUR;
};
const make = async (names: string[], opts = {}) => {
  const w = await world({ guests: true, lateFees: false, ...opts });
  const g = await game(w);
  at(w, g.start, 48);
  await join(w, g.id, names);
  return { w, g };
};

describe('how several guests are kept', () => {
  it('one guest is stored exactly as before; two or three round-trip with every mark', () => {
    expect(packGuests([{ name: 'Sam' }])).toEqual({ guest_name: 'Sam', guest_status: 'confirmed', guest_played: null, guest_first: null });
    expect(packGuests([{ name: 'Sam', first: true, out: true }])).toEqual({ guest_name: 'Sam', guest_status: 'confirmed', guest_played: 0, guest_first: 1 });
    const list = [{ name: 'Sam', first: true as const }, { name: 'Kit', late: true as const }, { name: 'Lee-Ann O’Neil', after: true as const }];
    const row = { status: 'confirmed', ...packGuests(list) };
    expect(guestsOf(row)).toEqual(list);
    expect(seatUnits(row)).toBe(4);
  });
  it('words: names, drop out, who played, alerts', () => {
    expect(guestLine([{ name: 'Rowan' }, { name: 'Sam', guestOf: 'Rowan' }, { name: 'Kit', guestOf: 'Rowan' }, { name: 'Lee', guestOf: 'Rowan' }, { name: 'Parker' }]).guestAt).toEqual([false, true, true, true, false]);
    expect(alertName('Rowan', ['Sam', 'Kit', 'Lee'])).toBe('Rowan (and guests Sam, Kit and Lee)');
    expect(hostDropText(['Sam', 'Kit'], null, formatPrice)).toBe('Your guests Sam and Kit drop out too. All 3 spots open up for someone else.');
    expect(whoPlayedNotes([{ host: 'Rowan', hostPlayed: true, guests: [{ name: 'Sam', out: true }, { name: 'Kit', out: false }, { name: 'Lee', out: true }] }])).toEqual(['Sam and Lee didn’t play. Rowan pays for 2 shares.']);
  });
  it('sharesPaid: guests marked first, then the host, then the rest; what is owed always adds up', () => {
    expect(sharesPaid(2800, 5600, [{}, { first: true }, {}])).toEqual({ host: true, hostOwesCents: 0, shareCents: 1400, guests: [{ paid: false, owesCents: 1400 }, { paid: true, owesCents: 0 }, { paid: false, owesCents: 1400 }] });
  });
});

describe('the organizer adds up to 3 guests to a player', () => {
  it('three go in, the fourth is refused, the pair of names is never doubled', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    for (const name of ['Sam', 'Kit', 'Lee']) ok(await addGuest(w, g.id, 'Blair', name));
    const s = await mineOn(w, 'Blair', g.id);
    expect(s.mine).toMatchObject({ oweCents: 5600, shareCents: 5600 });
    expect(s.mine!.guests!.map((x) => x.name)).toEqual(['Sam', 'Kit', 'Lee']);
    expect(s.confirmed.map((c) => c.name)).toEqual(['Blair', 'Sam', 'Kit', 'Lee', 'Casey']);
    const no = await addGuest(w, g.id, 'Blair', 'Max');
    expect(no.status).toBe(409);
    expect(no.text).toContain('Blair already has 3 guests for this game.');
    expect((await addGuest(w, g.id, 'Casey', 'Sam')).status).toBe(200);
    expect((await sessOf(w, g.id)).confirmedCount).toBe(6);
    expect(health(w)).toEqual({});
  });
  it('refused: not in, the switch off, the same name twice, a full game; fine once the game started', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    const add = (n: string, name: string) => addGuest(w, g.id, n, name);
    expect((await add('Devon', 'Sam')).status).toBe(409);
    ok(await add('Blair', 'Sam'));
    expect((await add('Blair', 'SAM')).text).toContain('Blair already has a guest named SAM.');
    await join(w, g.id, ['Devon', 'Emery', 'Frankie', 'Gale', 'Harper', 'Indy', 'Jules', 'Kit']);
    ok(await add('Blair', 'Ann')); // 12 in
    expect((await add('Blair', 'Bo')).status).toBe(409);
    expect((await sessOf(w, g.id)).confirmedCount).toBe(12);
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Ann' }));
    ok(await admin(w, 'PUT', '/api/admin/guest-spot-switch', { on: false }));
    expect((await add('Blair', 'Ann')).status).toBe(403);
    ok(await admin(w, 'PUT', '/api/admin/guest-spot-switch', { on: true }));
    w.app.now = g.start + HOUR / 2;
    ok(await add('Blair', 'Ann'));
  });
  it('only the organizer adds guests: a player, a phone with no sign-in and the view-only PIN are all refused, whatever they send', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    const id = w.byName.Blair;
    const before = await credit(w, 'Blair');
    const body = { playerId: id, name: 'Sam', guest: 'Sam', guests: ['Sam'], guest_name: 'Sam', by: 'host' };
    for (const path of ['add-guest', 'guest', 'guests', 'guest/add']) expect((await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/${path}`, body)).status, path).toBe(404);
    // The organizer's own route, from a player's phone and from a phone with no sign-in.
    expect((await call(w, 'Blair', 'POST', `/api/admin/sessions/${g.id}/guest`, body)).status).toBe(401);
    expect((await w.app.client().call('POST', `/api/admin/sessions/${g.id}/guest`, body)).status).toBe(401);
    // The view-only PIN reads, and never adds.
    w.app.env.ORGANIZER_READONLY_PIN = '86420975';
    const ro = w.app.client();
    expect((await ro.call('POST', '/api/admin/login', { pin: '86420975' })).status).toBe(200);
    expect((await ro.call('POST', `/api/admin/sessions/${g.id}/guest`, body)).status).toBe(403);
    expect((await ro.call('POST', `/api/sessions/${g.id}/add-guest`, body)).status).toBe(403);
    // A guest slipped into the taps a player does have changes nothing.
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/confirm`, body).then((r) => (r.status === 409 ? { ...r, status: 200 } : r)));
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/join`, body));
    ok(await call(w, 'Devon', 'POST', `/api/sessions/${g.id}/join`, body));
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/paid`, { ...body, paid: true }));
    expect((await sessOf(w, g.id)).confirmedCount).toBe(3);
    expect((await sessOf(w, g.id)).roster.some((r: any) => r.guests || r.guest)).toBe(false);
    expect(await credit(w, 'Blair')).toBe(before);
    // Nothing in the player's page or the player's part of the server can add one.
    for (const f of ['src/pages/PlayerHome.tsx', 'server/player.ts']) expect(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).not.toMatch(/add-guest|addGuest|Add a guest|Add guest/);
    expect(health(w)).toEqual({});
  });
  it('an old page that names no guest: fine with one, "look again" with more', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    await addGuest(w, g.id, 'Blair', 'Sam');
    await addGuest(w, g.id, 'Blair', 'Kit');
    expect((await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, {})).status).toBe(409);
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/guest/share`, { playerId: w.byName.Blair, who: 'guest', paid: true })).status).toBe(409);
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Sam' }));
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, {}));
    expect((await rowOf(w, g.id, 'Blair')).guests).toBeUndefined();
  });
});

describe('a guest added after the player paid', () => {
  it('paid $14, then guest 1, 2, 3: the player stays paid and owes $14, $28, $42', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon']);
    await markPaid(w, g.id, 'Blair');
    for (const [i, name] of ['Sam', 'Kit', 'Lee'].entries()) {
      ok(await addGuest(w, g.id, 'Blair', name));
      const due = 1400 * (i + 1);
      expect((await mineOn(w, 'Blair', g.id)).mine).toMatchObject({ oweCents: due, paidEarlierCents: 1400 });
      expect((await owedOf(w, 'Blair', g.id))?.amountCents).toBe(due);
      const r = await rowOf(w, g.id, 'Blair');
      expect(r.hostShare).toMatchObject({ paid: true, owesCents: 0 });
      expect(r.guests.every((x: any) => !x.paid && x.owesCents === 1400)).toBe(true);
    }
    const s = await sessOf(w, g.id);
    expect([s.paidCount, s.payableCount]).toEqual([1, 6]);
    await selfPaid(w, g.id, 'Blair');
    await markPaid(w, g.id, 'Blair');
    expect(await rowOf(w, g.id, 'Blair')).toMatchObject({ paymentStatus: 'paid', paymentAmountCents: 5600, owesCents: 0 });
    expect(await credit(w, 'Blair')).toBe(0);
    expect(health(w)).toEqual({});
  });
  it('an I paid still waiting: Pay comes back for the guest; the second I paid covers both, and one confirm takes it all', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    await selfPaid(w, g.id, 'Blair');
    ok(await addGuest(w, g.id, 'Blair', 'Sam'));
    expect((await mineOn(w, 'Blair', g.id)).mine).toMatchObject({ paymentStatus: 'paid', claimCents: 1400, oweCents: 1400 });
    expect((await owedOf(w, 'Blair', g.id))?.amountCents).toBe(1400);
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/paid`, { paid: true, cents: 1400 }));
    expect(await owedOf(w, 'Blair', g.id)).toBeNull();
    await markPaid(w, g.id, 'Blair');
    expect(await rowOf(w, g.id, 'Blair')).toMatchObject({ paymentAmountCents: 2800, selfPaid: false, owesCents: 0 });
  });
  it('an I paid still waiting and only it confirmed: the guest’s $14 stays owed', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    await selfPaid(w, g.id, 'Blair');
    await addGuest(w, g.id, 'Blair', 'Sam');
    await markPaid(w, g.id, 'Blair');
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: true, guests: ['Sam:1400'] });
    // Marking only the guest while the I paid waits: the claim stays a claim.
    const b = await make(['Blair', 'Casey']);
    await selfPaid(b.w, b.g.id, 'Blair');
    await addGuest(b.w, b.g.id, 'Blair', 'Sam');
    await addGuest(b.w, b.g.id, 'Blair', 'Kit');
    ok(await share(b.w, b.g.id, 'Blair', 'Kit', true));
    const r = await rowOf(b.w, b.g.id, 'Blair');
    expect(r).toMatchObject({ paymentStatus: 'paid', selfPaid: true });
    expect(people(r)).toEqual({ host: true, guests: ['Sam:1400', 'Kit:paid'] });
    expect(health(b.w)).toEqual({});
  });
  it('a removed paid guest comes back as credit, an unpaid one is simply gone; nobody else’s mark moves', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    await markPaid(w, g.id, 'Blair');
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    ok(await share(w, g.id, 'Blair', 'Kit', true));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: true, guests: ['Sam:1400', 'Kit:paid', 'Lee:1400'] });
    const a = await off(w, g.id, 'Blair', 'Lee');
    expect(a.data.creditBackCents).toBe(0);
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: true, guests: ['Sam:1400', 'Kit:paid'] });
    // Kit's money is on the seat with Sam still owed: it covers Sam now, so nothing comes back and nothing is owed.
    const b = await off(w, g.id, 'Blair', 'Kit');
    expect(b.data.creditBackCents).toBe(0);
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(0);
    const c = await off(w, g.id, 'Blair', 'Sam');
    expect(c.data.creditBackCents).toBe(1400);
    expect(await credit(w, 'Blair')).toBe(1400);
    expect(health(w)).toEqual({});
  });
});

describe('each person’s Mark paid and Undo (Players sheet, Money > Games)', () => {
  it('3 guests: any order, one at a time, and back; an undo never touches the others', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    ok(await share(w, g.id, 'Blair', 'Lee', true));
    ok(await share(w, g.id, 'Blair', 'Sam', true));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: false, guests: ['Sam:paid', 'Kit:1400', 'Lee:paid'] });
    ok(await share(w, g.id, 'Blair', null, true));
    ok(await share(w, g.id, 'Blair', 'Kit', true));
    expect(await rowOf(w, g.id, 'Blair')).toMatchObject({ paymentStatus: 'paid', paymentAmountCents: 5600 });
    // Undo on the HOST's row: the three guests stay paid.
    ok(await share(w, g.id, 'Blair', null, false));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: false, guests: ['Sam:paid', 'Kit:paid', 'Lee:paid'] });
    ok(await share(w, g.id, 'Blair', 'Sam', false));
    ok(await share(w, g.id, 'Blair', 'Lee', false));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: false, guests: ['Sam:1400', 'Kit:paid', 'Lee:1400'] });
    ok(await share(w, g.id, 'Blair', 'Kit', false));
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(5600);
    expect(await credit(w, 'Blair')).toBe(0);
    expect(health(w)).toEqual({});
  });
  it('the same tap twice at the same moment pays once', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    for (const n of ['Sam', 'Kit']) await addGuest(w, g.id, 'Blair', n);
    await rowOf(w, g.id, 'Blair');
    await Promise.all([share(w, g.id, 'Blair', 'Sam', true), share(w, g.id, 'Blair', 'Sam', true)]);
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(2800);
    await Promise.all([share(w, g.id, 'Blair', 'Sam', false), share(w, g.id, 'Blair', 'Sam', false)]);
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(4200);
    await Promise.all([addGuest(w, g.id, 'Blair', 'Lee'), addGuest(w, g.id, 'Blair', 'Max')]);
    expect((await rowOf(w, g.id, 'Blair')).guests).toHaveLength(3);
    expect(health(w)).toEqual({});
  });
  it('credit on the seat: an undo of one share is refused in plain words, the whole seat can still be undone', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    ok(await admin(w, 'PUT', '/api/admin/adjust-credit-switch', { on: true }));
    ok(await admin(w, 'POST', `/api/admin/players/${w.byName.Blair}/credit-adjust`, { direction: 'add', cents: 2800, reason: 'Test', seen: 0 }));
    await addGuest(w, g.id, 'Blair', 'Sam');
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/use-credit`, {}));
    const no = await share(w, g.id, 'Blair', null, false);
    expect(no.status).toBe(409);
    expect(no.text).toContain('Part of this was paid with credit');
    ok(await unmark(w, g.id, 'Blair'));
    expect(await pot(w, 'Blair')).toBe(2800);
  });
});

describe('Finalize: every guest counts, and the host gets each guest’s credit once', () => {
  // [who signs up, Blair's guests, players in all, final price]
  const cases: [number, string[], string[], number, number][] = [
    [1, ['Blair'], ['Sam', 'Kit', 'Lee'], 4, 1400],
    [1, ['Blair', 'Casey'], ['Sam', 'Kit', 'Lee'], 5, 1100],
    [1, ['Blair', 'Casey', 'Devon'], ['Sam', 'Kit', 'Lee'], 6, 900],
    [2, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'], ['Sam', 'Kit', 'Lee'], 8, 1400],
    [2, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'], ['Sam', 'Kit', 'Lee'], 9, 1200],
    [2, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper'], ['Sam', 'Kit', 'Lee'], 10, 1100],
  ];
  for (const [courts, names, guests, n, price] of cases)
    it(`${courts} court${courts > 1 ? 's' : ''}, ${n} people (${guests.length} guests): ${formatPrice(price)} each`, async () => {
      const { w, g } = await make(names);
      if (courts === 2) two(w, g.id);
      for (const x of guests) await addGuest(w, g.id, 'Blair', x);
      for (const x of names) await markPaid(w, g.id, x);
      ended(w, g);
      const f = await finalize(w, g.id, names);
      ok(f);
      expect(f.data).toMatchObject({ played: n, priceCents: price });
      expect(await credit(w, 'Blair')).toBe(4 * (1400 - price));
      if (names[1]) expect(await credit(w, 'Casey')).toBe(1400 - price);
      expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(0);
      // Again (reopen and redo): never twice.
      ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
      expect(await credit(w, 'Blair')).toBe(0);
      ok(await finalize(w, g.id, names));
      expect(await credit(w, 'Blair')).toBe(4 * (1400 - price));
      // No credit was ever written for anyone but a real player.
      expect(db(w).prepare('SELECT COUNT(*) AS c FROM credit_ledger l LEFT JOIN players p ON p.id = l.player_id WHERE p.id IS NULL').get().c).toBe(0);
      expect(health(w)).toEqual({});
    });
  it('one of three did not play: off the count and off the price', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon']);
    for (const x of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', x);
    for (const x of ['Blair', 'Casey', 'Devon']) await markPaid(w, g.id, x);
    ended(w, g);
    const f = await finalize(w, g.id, ['Blair', 'Casey', 'Devon'], { guestsOut: [`${w.byName.Blair}:Kit`] });
    expect(f.data).toMatchObject({ played: 5, priceCents: 1100 });
    expect(await credit(w, 'Blair')).toBe(5600 - 3300);
    expect((await rowOf(w, g.id, 'Blair')).guests.map((x: any) => x.played)).toEqual([true, false, true]);
    ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
    expect((await rowOf(w, g.id, 'Blair')).guests).toHaveLength(3);
    expect((await finalize(w, g.id, ['Blair', 'Casey', 'Devon'])).data).toMatchObject({ played: 6, priceCents: 900 });
    expect(await credit(w, 'Blair')).toBe(5600 - 3600);
    expect(health(w)).toEqual({});
  });
});

describe('a guest added after Finalize', () => {
  const done = async (pay = true) => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    if (pay) for (const x of ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']) await markPaid(w, g.id, x);
    ended(w, g);
    expect((await finalize(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'])).data.priceCents).toBe(1100);
    return { w, g };
  };
  it('owed at the final price; the host stays paid and keeps the $3 credit; nobody else changes', async () => {
    const { w, g } = await done();
    const before = await rowOf(w, g.id, 'Casey');
    for (const [i, x] of ['Sam', 'Kit', 'Lee'].entries()) {
      ok(await addGuest(w, g.id, 'Blair', x));
      expect((await owedOf(w, 'Blair', g.id))?.amountCents).toBe(1100 * (i + 1));
      expect((await rowOf(w, g.id, 'Blair')).hostShare).toMatchObject({ paid: true });
      expect(await credit(w, 'Blair')).toBe(300);
    }
    expect((await addGuest(w, g.id, 'Blair', 'Max')).status).toBe(409);
    expect(await rowOf(w, g.id, 'Casey')).toEqual(before);
    ok(await share(w, g.id, 'Blair', 'Kit', true));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: true, guests: ['Sam:1100', 'Kit:paid', 'Lee:1100'] });
    await markPaid(w, g.id, 'Blair');
    expect(await rowOf(w, g.id, 'Blair')).toMatchObject({ paymentStatus: 'paid', paymentAmountCents: 4400 });
    ok(await share(w, g.id, 'Blair', 'Sam', false));
    expect(people(await rowOf(w, g.id, 'Blair'))).toEqual({ host: true, guests: ['Sam:1100', 'Kit:paid', 'Lee:paid'] });
    expect(await credit(w, 'Blair')).toBe(300);
    expect(health(w)).toEqual({});
  });
  it('undoing the host’s own share takes their $3 back with it; spent, it is refused', async () => {
    const { w, g } = await done();
    await addGuest(w, g.id, 'Blair', 'Sam');
    ok(await share(w, g.id, 'Blair', null, false));
    expect(await rowOf(w, g.id, 'Blair')).toMatchObject({ owesCents: 2200 });
    expect(await credit(w, 'Blair')).toBe(0);
    const b = await done();
    await addGuest(b.w, b.g.id, 'Blair', 'Sam');
    const next = await game(b.w);
    await join(b.w, next.id, ['Blair']); // the $3 is used on the next game
    expect(await credit(b.w, 'Blair')).toBe(0);
    const no = await share(b.w, b.g.id, 'Blair', null, false);
    expect(no.status).toBe(409);
    expect(no.text).toContain('already used the credit');
    expect((await rowOf(b.w, b.g.id, 'Blair')).hostShare.paid).toBe(true);
  });
  it('taken off again: as it was right after Finalize, and Unmark and Reopen still work', async () => {
    const { w, g } = await done();
    const before = await rowOf(w, g.id, 'Blair');
    await addGuest(w, g.id, 'Blair', 'Sam');
    await markPaid(w, g.id, 'Blair');
    const r = await off(w, g.id, 'Blair', 'Sam');
    ok(r);
    expect(r.data.creditBackCents).toBe(1100);
    expect(await credit(w, 'Blair')).toBe(1400);
    const now = await rowOf(w, g.id, 'Blair');
    expect(now).toMatchObject({ paymentStatus: 'paid', paymentAmountCents: before.paymentAmountCents, owesCents: 0 });
    ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
    expect(await credit(w, 'Blair')).toBe(1100);
    expect((await finalize(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'])).data.priceCents).toBe(1100);
    expect(await credit(w, 'Blair')).toBe(1400);
    expect(health(w)).toEqual({});
  });
  it('Reopen and redo with the late guest: 6 people, $9 each, and the money still adds up', async () => {
    const { w, g } = await done();
    await addGuest(w, g.id, 'Blair', 'Sam');
    ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
    const f = await finalize(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    expect(f.data).toMatchObject({ played: 6, priceCents: 900 });
    // Paid $14, owes $18 for two: $4 short in all (what is owed minus the credit in the pot).
    expect((await rowOf(w, g.id, 'Blair')).owesCents - (await credit(w, 'Blair'))).toBe(400);
    expect(await credit(w, 'Casey')).toBe(500);
    expect(health(w)).toEqual({});
  });
  it('unpaid host, a host who did not play, and one who was in at Finalize cannot come off', async () => {
    const { w, g } = await done(false);
    ok(await addGuest(w, g.id, 'Blair', 'Sam'));
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(2200);
    const b = await make(['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    await addGuest(b.w, b.g.id, 'Casey', 'Kit');
    ended(b.w, b.g);
    ok(await finalize(b.w, b.g.id, ['Casey', 'Devon', 'Emery', 'Frankie']));
    expect((await addGuest(b.w, b.g.id, 'Blair', 'Sam')).status).toBe(409);
    expect((await off(b.w, b.g.id, 'Casey', 'Kit')).status).toBe(409);
  });
  it('an I paid waiting since before Finalize: confirmed, the guest’s share is what is left', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    await selfPaid(w, g.id, 'Blair');
    ended(w, g);
    ok(await finalize(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']));
    ok(await addGuest(w, g.id, 'Blair', 'Sam'));
    await markPaid(w, g.id, 'Blair');
    // $14 real money against $22: $8 left, no credit made up.
    expect((await rowOf(w, g.id, 'Blair')).owesCents - (await credit(w, 'Blair'))).toBe(800);
    expect(health(w)).toEqual({});
  });
});

describe('dropping out with 3 guests', () => {
  it('before the 12 hours: all four go; what was paid comes back once, an unpaid share makes nothing', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon']);
    await markPaid(w, g.id, 'Blair');
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    ok(await share(w, g.id, 'Blair', 'Kit', true));
    const d = await drop(w, g.id, 'Blair');
    expect(d.creditBackCents).toBe(2800);
    expect((await sessOf(w, g.id)).confirmedCount).toBe(2);
    expect(await credit(w, 'Blair')).toBe(2800);
    expect(health(w)).toEqual({});
  });
  it('late, with late fees: owes only the spots the game is short, and each sub clears one', async () => {
    const w = await world({ guests: true, lateFees: true });
    const g = await game(w);
    at(w, g.start, 48);
    await join(w, g.id, ['Blair', 'Casey', 'Devon']);
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    await markPaid(w, g.id, 'Blair');
    at(w, g.start, 6);
    expect((await mineOn(w, 'Blair', g.id)).mine!.lateDrop).toMatchObject({ owes: true, guestSpots: 2, feeCents: 2800, pairBackCents: 2800 });
    await drop(w, g.id, 'Blair'); // 2 left: 2 short of 4
    expect(await credit(w, 'Blair')).toBe(2800);
    await roster(w, g.id, 'Emery', 'confirm');
    expect(await credit(w, 'Blair')).toBe(4200);
    w.app.now += 60_000;
    await roster(w, g.id, 'Frankie', 'confirm');
    expect(await credit(w, 'Blair')).toBe(5600);
    w.app.now += 60_000;
    await roster(w, g.id, 'Gale', 'confirm');
    expect(await credit(w, 'Blair')).toBe(5600);
    expect(health(w)).toEqual({});
  });
  it('late, one guest off below 4: that spot stays owed next to the guests still in, and a new guest fills it', async () => {
    const w = await world({ guests: true, lateFees: true });
    const g = await game(w);
    at(w, g.start, 48);
    await join(w, g.id, ['Blair']);
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    at(w, g.start, 6);
    const r = await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Kit' });
    expect(r.data.lateOwesCents).toBe(1400);
    const m = (await mineOn(w, 'Blair', g.id)).mine!;
    expect(m.guests!.map((x) => x.name)).toEqual(['Sam', 'Lee']);
    expect(m.guestsOwed).toEqual([{ name: 'Kit', cents: 1400, paid: false }]);
    expect(m.oweCents).toBe(5600);
    ok(await addGuest(w, g.id, 'Blair', 'Max'));
    expect((await mineOn(w, 'Blair', g.id)).mine).toMatchObject({ oweCents: 5600 });
    expect((await mineOn(w, 'Blair', g.id)).mine!.guestsOwed).toBeUndefined();
    await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Max' });
    await join(w, g.id, ['Casey']); // a sub takes it
    expect((await mineOn(w, 'Blair', g.id)).mine).toMatchObject({ oweCents: 4200 });
    expect(health(w)).toEqual({});
  });
  it('none of them showed up (late fees): the seat owes only the spots short', async () => {
    const w = await world({ guests: true, lateFees: true });
    const g = await game(w);
    at(w, g.start, 48);
    await join(w, g.id, ['Blair', 'Casey', 'Devon', 'Emery']);
    for (const n of ['Sam', 'Kit', 'Lee']) await addGuest(w, g.id, 'Blair', n);
    await markPaid(w, g.id, 'Blair');
    ended(w, g);
    expect((await finalize(w, g.id, ['Casey', 'Devon'])).data.played).toBe(2);
    // 2 played, 2 short; Emery's own no-show owes one share too.
    expect(await credit(w, 'Blair')).toBe(2800);
    ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
    expect(await credit(w, 'Blair')).toBe(0);
    expect((await rowOf(w, g.id, 'Blair')).guests).toHaveLength(3);
    expect(health(w)).toEqual({});
  });
});

describe('found by the review', () => {
  it('Mark paid and Add guest at the same moment: never a free guest, before or after Finalize', async () => {
    for (const final of [false, true]) {
      const names = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
      const { w, g } = await make(names);
      if (final) {
        ended(w, g);
        ok(await finalize(w, g.id, names));
      }
      const price = final ? 1100 : 1400;
      for (let i = 0; i < 6; i++) {
        const [paid] = await Promise.all([admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: w.byName.Blair, paid: true }), addGuest(w, g.id, 'Blair', 'Sam')]);
        const r = await rowOf(w, g.id, 'Blair');
        const guests = r.guests?.length ?? 0;
        const got = paid.status === 200 ? (r.paymentStatus === 'paid' ? r.paymentAmountCents : price) : 0;
        expect(r.owesCents, `try ${i} ${paid.status}`).toBe(price * (1 + guests) - got);
        await unmark(w, g.id, 'Blair');
        for (const x of ['Blair']) await share(w, g.id, x, null, false);
        if (guests) await off(w, g.id, 'Blair', 'Sam');
        w.app.now += 1000;
      }
      expect(health(w)).toEqual({});
    }
  });
  it('a write that lands between the read and Mark paid is caught (the seat changed: look again)', async () => {
    const { w, g } = await make(['Blair', 'Casey']);
    const raw = db(w);
    const real = w.app.db.prepare.bind(w.app.db);
    let armed = true;
    (w.app.db as any).prepare = (sql: string) => {
      if (armed && sql.includes("SET payment_status = 'paid', paid_at = ?1, payment_amount_cents = ?2, self_paid_at = ?3")) {
        armed = false;
        raw.prepare("UPDATE session_players SET guest_name = 'Sam', guest_status = 'confirmed' WHERE session_id = ? AND player_id = ?").run(g.id, w.byName.Blair);
      }
      return real(sql);
    };
    const r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: w.byName.Blair, paid: true });
    (w.app.db as any).prepare = real;
    expect(armed).toBe(false);
    expect(r.status).toBe(409);
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(2800);
  });
  it('a guest removed late by mistake comes back under the same name, on the same spot', async () => {
    const w = await world({ guests: true, lateFees: true });
    const g = await game(w);
    at(w, g.start, 48);
    await join(w, g.id, ['Blair', 'Casey']);
    for (const n of ['Sam', 'Kit']) await addGuest(w, g.id, 'Blair', n);
    at(w, g.start, 6);
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Sam' }));
    expect((await mineOn(w, 'Blair', g.id)).mine!.guestsOwed).toHaveLength(1);
    ok(await addGuest(w, g.id, 'Blair', 'Sam'));
    const m = (await mineOn(w, 'Blair', g.id)).mine!;
    expect(m.guests!.map((x) => x.name).sort()).toEqual(['Kit', 'Sam']);
    expect(m.guestsOwed).toBeUndefined();
    expect(m.oweCents).toBe(4200);
    expect(health(w)).toEqual({});
  });
  it('a removed guest’s spot still owed, then Finalize, then a new guest: the new guest is a new amount owed', async () => {
    const w = await world({ guests: true, lateFees: true });
    const g = await game(w);
    at(w, g.start, 48);
    await join(w, g.id, ['Blair', 'Casey', 'Devon']);
    await addGuest(w, g.id, 'Blair', 'Sam');
    at(w, g.start, 6);
    ok(await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Sam' }));
    await markPaid(w, g.id, 'Blair');
    ended(w, g);
    ok(await finalize(w, g.id, ['Blair', 'Casey', 'Devon']));
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(0);
    ok(await addGuest(w, g.id, 'Blair', 'Kit'));
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(1400);
    expect(health(w)).toEqual({});
  });
  it('a page from before today marking "the guest" of a player with 2 as not played is asked to refresh', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon']);
    for (const n of ['Sam', 'Kit']) await addGuest(w, g.id, 'Blair', n);
    ended(w, g);
    const r = await finalize(w, g.id, ['Blair', 'Casey', 'Devon'], { guestsOut: [w.byName.Blair] });
    expect(r.status).toBe(409);
    expect(r.text).toContain('Refresh');
  });
});

describe('the organizer’s own guests', () => {
  it('three of them: he covers them, nobody owes for them, they count', async () => {
    const { w, g } = await make(['Blair', 'Casey', 'Devon']);
    await orgIn(w, g.id);
    for (const n of ['Sam', 'Kit', 'Lee']) ok(await addGuest(w, g.id, 'Alex', n));
    const s = await sessOf(w, g.id);
    expect(s.confirmedCount).toBe(7);
    expect(s.payableCount).toBe(3);
    for (const n of ['Blair', 'Casey', 'Devon']) await markPaid(w, g.id, n);
    ended(w, g);
    expect((await finalize(w, g.id, ['Alex', 'Blair', 'Casey', 'Devon'])).data).toMatchObject({ played: 7, priceCents: 800 });
    ok(await addGuest(w, g.id, 'Blair', 'Max'));
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(800);
    expect(health(w)).toEqual({});
  });
});

// Random taps, one rule: (credit in the pot) - (what is owed) = (money really paid) - (what the game costs that player now). To the cent.
describe('random taps keep every cent', () => {
  for (let seed = 1; seed <= 24; seed++)
    it(`seed ${seed}`, async () => {
      let x = seed * 7919;
      const rnd = (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648), Math.floor((x / 2147483648) * n));
      const names = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'].slice(0, 3 + rnd(3));
      const { w, g } = await make(names);
      const cash: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
      const log: string[] = [];
      const row = (n: string) => rowOf(w, g.id, n);
      const net = async (n: string) => (await credit(w, n)) - (await row(n)).owesCents;
      const price = async () => (await sessOf(w, g.id)).finalized?.priceCents ?? 1400;
      const cost = async (n: string) => {
        const r = await row(n);
        const all = (await price()) * (r.units ?? 1);
        // (As always: a seat paid at an $11 final price stays paid when the game is reopened; the next Finalize settles it.)
        return !(await sessOf(w, g.id)).finalized && r.paymentStatus === 'paid' && !r.selfPaid ? Math.min(all, r.paymentAmountCents) : all;
      };
      const check = async (what: string) => {
        log.push(what);
        for (const n of names) expect(await net(n), `${n} after ${log.join(' > ')}`).toBe(cash[n] - (await cost(n)));
        expect(health(w), log.join(' > ')).toEqual({});
      };
      for (let i = 0; i < 16; i++) {
        w.app.now += 1000;
        const n = names[rnd(names.length)];
        const r = await row(n);
        const guests: any[] = (r.guests ?? []).filter((q: any) => q.shareCents !== undefined);
        const pick = guests[rnd(Math.max(1, guests.length))];
        const kind = rnd(8);
        if (kind <= 1) {
          const name = ['Sam', 'Kit', 'Lee', 'Max', 'Bo'][rnd(5)];
          const res = await addGuest(w, g.id, n, name);
          await check(`${n} + ${name} ${res.status}`);
        } else if (kind === 2 && pick) {
          const res = await off(w, g.id, n, pick.name);
          await check(`${n} - ${pick.name} ${res.status}`);
        } else if (kind === 3 && pick) {
          const res = await share(w, g.id, n, pick.name, true);
          ok(res);
          if (res.data.changed) cash[n] += pick.owesCents;
          await check(`mark ${pick.name}`);
        } else if (kind === 4) {
          const res = await share(w, g.id, n, null, true);
          ok(res);
          if (res.data.changed) cash[n] += r.hostShare ? r.hostShare.owesCents : r.owesCents;
          await check(`mark ${n} alone`);
        } else if (kind === 5) {
          const claim = r.owesCents;
          if (claim > 0) {
            ok(await call(w, n, 'POST', `/api/sessions/${g.id}/paid`, { paid: true, cents: claim }));
            const late = rnd(2) ? (await addGuest(w, g.id, n, 'Jo')).status : 0;
            await markPaid(w, g.id, n);
            cash[n] += claim;
            await check(`${n} I paid ${claim}${late ? `, guest ${late}` : ''}, confirmed`);
          }
        } else if (kind === 6 && r.hostShare) {
          const who = rnd(2) && pick ? pick.name : null;
          const was = people(r);
          const before = await net(n);
          const res = await share(w, g.id, n, who, false);
          if (res.status === 200 && res.data.changed) {
            const gone = before - (await net(n));
            expect(gone, log.join(' > ')).toBeGreaterThan(0);
            cash[n] -= gone;
            expect(cash[n]).toBeGreaterThanOrEqual(0);
            const is = people(await row(n));
            // Everyone else who was paid still is.
            if (who) expect(is.host || !was.host, `${JSON.stringify(was)} ${JSON.stringify(is)} ${log.join(' > ')} > undo ${who}`).toBe(true);
            was.guests.forEach((s: string, k: number) => {
              if (s.endsWith(':paid') && !s.startsWith(`${who}:`)) expect(is.guests[k], `${log.join(' > ')} > undo ${who ?? n}`).toBe(s);
            });
          }
          await check(`undo ${who ?? n} ${res.status}`);
        } else if (kind === 7) {
          const s = await sessOf(w, g.id);
          if (s.finalized) {
            const res = await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {});
            await check(`reopen ${res.status}`);
          } else {
            ended(w, { end: Math.max(g.end, w.app.now) });
            const outs = names.flatMap((m) => ((s.roster.find((q: any) => q.name === m).guests ?? []) as any[]).filter(() => rnd(4) === 0).map((q) => `${w.byName[m]}:${q.name}`));
            const res = await finalize(w, g.id, names, { guestsOut: outs });
            await check(`finalize ${res.status} out ${outs.length} at ${res.data.priceCents}`);
          }
        }
      }
    });
});
