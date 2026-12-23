// Zip 187 (🎾187.guests): the past guests offered on "Add a guest", and games played as a guest counting for a player of the same name.
import { describe, expect, it } from 'vitest';
import { addGuest, admin, at, call, dash, finalize, game, HOUR, join, world, type W } from './zip49-world';

const ok = (r: { status: number; text: string }) => expect(r.status, r.text).toBe(200);
const past = async (w: W, host: string) => JSON.parse((await admin(w, 'GET', `/api/admin/players/${w.byName[host]}/past-guests`)).text).names as string[];
const playedOf = async (w: W, name: string) => (await dash(w)).players.find((p: any) => p.name === name).played as number;
const make = async () => {
  const w = await world({ guests: true, lateFees: false });
  const a = await game(w, 0);
  const b = await game(w, 1);
  at(w, a.start, 48);
  await join(w, a.id, ['Blair', 'Casey', 'Devon']);
  await join(w, b.id, ['Blair', 'Casey', 'Devon']);
  return { w, a, b };
};

describe('past guests on Add a guest', () => {
  it('only that host’s own, newest game first, each name once; a removed guest is gone', async () => {
    const { w, a, b } = await make();
    expect(await past(w, 'Blair')).toEqual([]);
    ok(await addGuest(w, a.id, 'Blair', 'Sam'));
    ok(await addGuest(w, a.id, 'Blair', 'Kit'));
    ok(await addGuest(w, a.id, 'Casey', 'Lee'));
    ok(await addGuest(w, b.id, 'Blair', 'Max'));
    ok(await addGuest(w, b.id, 'Blair', 'sam'));
    expect(await past(w, 'Blair')).toEqual(['Sam', 'Max', 'Kit']);
    expect(await past(w, 'Casey')).toEqual(['Lee']);
    ok(await admin(w, 'POST', `/api/admin/sessions/${b.id}/guest/remove`, { playerId: w.byName.Blair, guest: 'Max' }));
    expect(await past(w, 'Blair')).toEqual(['Sam', 'Kit']);
  });
  it('organizer only', async () => {
    const { w } = await make();
    const path = `/api/admin/players/${w.byName.Blair}/past-guests`;
    expect((await call(w, 'Casey', 'GET', path)).status).toBe(401);
  });
});

describe('games played as a guest', () => {
  it('counts an exact name, once per game, only after the game, never a guest who did not play', async () => {
    const { w, a, b } = await make();
    ok(await addGuest(w, a.id, 'Blair', 'Emery'));
    ok(await addGuest(w, a.id, 'Blair', 'Franki')); // not an exact match
    ok(await addGuest(w, a.id, 'Casey', 'Gale'));
    ok(await addGuest(w, b.id, 'Blair', 'Gal')); // part of a name
    expect(await playedOf(w, 'Emery')).toBe(0); // not played yet
    w.app.now = a.end + HOUR;
    expect(await playedOf(w, 'Emery')).toBe(1);
    expect(await playedOf(w, 'Gale')).toBe(1);
    expect(await playedOf(w, 'Frankie')).toBe(0);
    ok(await finalize(w, a.id, ['Blair', 'Casey', 'Devon'], { guestsOut: [`${w.byName.Casey}:Gale`] }));
    expect(await playedOf(w, 'Emery')).toBe(1);
    expect(await playedOf(w, 'Blair')).toBe(1);
    w.app.now = b.end + HOUR;
    expect(await playedOf(w, 'Gale')).toBe(0);
  });
});

describe('a host who did not play', () => {
  it('takes the guest off the count too', async () => {
    const { w, a } = await make();
    ok(await addGuest(w, a.id, 'Casey', 'Gale'));
    w.app.now = a.end + HOUR;
    ok(await finalize(w, a.id, ['Blair', 'Devon']));
    expect(await playedOf(w, 'Gale')).toBe(0);
  });
});
