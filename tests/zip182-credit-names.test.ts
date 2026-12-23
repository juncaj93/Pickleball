// Zip 182 (🎾182.followups): "$3 for you, $3 for Cam" on the credit-back alert, and the A to Z name list.
import { describe, expect, it } from 'vitest';
import { afterGameCard } from '../shared/afterGame';
import { formatPrice } from '../shared/money';
import { namesInOrder } from '../shared/nameOrder';
import { formatShortDate } from '../shared/time';
import { AFTER_GAME_CARD } from '../shared/afterGame';
import { guestOutKey } from '../shared/guestSpot';
import { world, type World } from './zip175-world';

const day = (iso: string) => formatShortDate(iso, 'America/Detroit');
const OTHERS = ['Pat', 'Kai', 'Lou', 'Max', 'Noa', 'Oli', 'Uma'];
async function game(guests: string[], others: number, guestsOut: string[] = [], paid = true) {
  const w = await world({ players: ['Ryan', ...OTHERS], on: false });
  const g = w.games[0];
  await w.join(g.id, 'Ryan', ...OTHERS.slice(0, others));
  for (const x of guests) await w.guest(g.id, 'Ryan', x);
  if (paid) for (const n of ['Ryan', ...OTHERS.slice(0, others)]) await w.markPaid(g.id, n);
  w.app.now = Date.parse(g.startsAt) + 3 * 3600_000;
  const r = await w.organizer.call('POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true, guestsOut: guestsOut.map((x) => (guests.length > 1 ? guestOutKey(w.byName.Ryan, x) : w.byName.Ryan)) });
  expect(r.status, r.text).toBe(200);
  return { w, g };
}
const view = async (w: World, name: string) => (await (await w.phone(name)).call('GET', '/api/group', undefined, { [AFTER_GAME_CARD.header]: 'on' })).data;
const card = async (w: World, name: string) => {
  const g = await view(w, name);
  return afterGameCard(g.afterGame, [], Date.parse(g.now), day, formatPrice);
};

describe('the credit-back alert says whose money it is', () => {
  it('one guest, three guests, and no guest (exactly as before)', async () => {
    const one = await game(['Cam'], 5);
    const n = (await view(one.w, 'Ryan')).afterGame[0].playedCount;
    const final = (await view(one.w, 'Ryan')).afterGame[0].finalPriceCents;
    const each = formatPrice(1400 - final);
    expect(await card(one.w, 'Ryan')).toMatchObject({
      title: `${formatPrice(2 * (1400 - final))} back to your credit`,
      sub: `${day(one.g.startsAt)}: ${each} for you, ${each} for Cam (final price ${formatPrice(final)}, ${n} played)`,
    });
    expect((await card(one.w, 'Pat'))!.sub).toBe(`${day(one.g.startsAt)}: final price ${formatPrice(final)} (${n} played)`);
    const three = await game(['Cam', 'Lee', 'Kit'], 3);
    const c = (await card(three.w, 'Ryan'))!;
    expect(c.sub).toMatch(/: \$(\d+) for you, \$\1 for Cam, \$\1 for Lee, \$\1 for Kit \(final price \$\d+, \d+ played\)$/);
  });
  it('a guest who did not play gets all of theirs back: the amounts differ and add up to the title', async () => {
    const { w } = await game(['Cam', 'Lee'], 4, ['Lee']);
    const g = await view(w, 'Ryan');
    const back = 1400 - g.afterGame[0].finalPriceCents;
    expect(g.afterGame[0].people).toEqual([{ name: null, cents: back }, { name: 'Cam', cents: back }, { name: 'Lee', cents: 1400 }]);
    expect(g.afterGame[0].cents).toBe(2 * back + 1400);
    expect((await card(w, 'Ryan'))!.sub).toContain(`${formatPrice(back)} for you, ${formatPrice(back)} for Cam, $14 for Lee (`);
  });
  it('a split the site cannot tell to the cent: the names, never a guessed amount', async () => {
    const { w, g } = await game(['Cam'], 5);
    // As if they had paid another price than the game's (a price changed in between).
    w.app.db.raw.prepare('UPDATE session_players SET payment_amount_cents = 2600 WHERE session_id = ? AND player_id = ?').run(g.id, w.byName.Ryan);
    expect((await card(w, 'Ryan'))!.sub).toMatch(/: for you and Cam \(final price \$\d+, \d+ played\)$/);
  });
  it('two games on one card: added up per person', () => {
    const base = { finalPriceCents: 1100, playedCount: 10, at: '2026-12-23T01:00:00.000Z' };
    const two = [
      { ...base, id: 'a', sessionId: 'a', startsAt: '2026-12-18T01:00:00.000Z', cents: 300 },
      { ...base, id: 'b', sessionId: 'b', startsAt: '2026-12-23T01:00:00.000Z', cents: 600, people: [{ name: null, cents: 300 }, { name: 'Cam', cents: 300 }] },
    ];
    expect(afterGameCard(two, [], Date.parse('2026-12-23T03:00:00Z'), day, formatPrice)).toMatchObject({ title: '$9 back to your credit', sub: 'Thu, Dec 17 and Tue, Dec 22: $6 for you, $3 for Cam (2 games)' });
    expect(afterGameCard([two[1]], [], Date.parse('2026-12-23T03:00:00Z'), day, formatPrice)).toMatchObject({ title: '$6 back to your credit', sub: 'Tue, Dec 22: $3 for you, $3 for Cam (final price $11, 10 played)' });
  });
});

it('two or more games on the same day: each date once, in every form of the alert', () => {
  const g = (id: string, startsAt: string, people?: [string | null, number | null][]) => ({ id, sessionId: id, startsAt, at: '2026-12-24T03:00:00.000Z', finalPriceCents: 800, playedCount: 7, cents: people ? 1300 : 300, ...(people ? { people: people.map(([name, cents]) => ({ name, cents })) } : {}) });
  const sub = (...games: ReturnType<typeof g>[]) => afterGameCard(games, [], Date.parse('2026-12-24T04:00:00Z'), day, formatPrice)!.sub;
  const [a, b, c, d] = ['2026-12-23T18:00:00Z', '2026-12-23T22:00:00Z', '2026-12-22T22:00:00Z', '2026-12-18T01:00:00Z'];
  expect(sub(g('a', a, [[null, 600], ['Kit', 600], ['Lee', 1400]]), g('b', b, [[null, 500]]))).toBe('Wed, Dec 23: $11 for you, $6 for Kit, $14 for Lee (2 games)');
  expect(sub(g('a', a, [[null, null], ['Kit', null]]), g('b', b))).toBe('Wed, Dec 23: for you and Kit (2 games)');
  expect(sub(g('a', a), g('b', b))).toBe('2 games: Wed, Dec 23');
  expect(sub(g('a', a), g('b', b), g('c', c))).toBe('3 games: Tue, Dec 22 and Wed, Dec 23');
  expect(sub(g('a', a, [[null, 300], ['Kit', 1000]]), g('b', b), g('c', c), g('d', d))).toBe('Thu, Dec 17, Tue, Dec 22 and Wed, Dec 23: $12 for you, $10 for Kit (4 games)');
  expect(sub(g('a', a), g('c', c))).toBe('2 games: Tue, Dec 22 and Wed, Dec 23');
});

describe('"Who are you?" is A to Z', () => {
  it('capitals do not matter, the organizer is first, and a new name falls into place', async () => {
    const p = (name: string) => ({ id: name, name });
    expect(namesInOrder(['vic', 'Zoe', 'adam', 'Bea', 'Alex', 'Élan', 'Ed'].map(p), 'Alex').map((x) => x.name)).toEqual(['Alex', 'adam', 'Bea', 'Ed', 'Élan', 'vic', 'Zoe']);
    const w = await world({ players: ['zed', 'aaron'] });
    const list = async () => ((await w.app.client().call('GET', '/api/group')).data.players as { name: string }[]).map((x) => x.name);
    const now = await list();
    if (now[0] !== 'Alex') console.log(now);
    expect(now[0]).toBe('Alex');
    expect(now.slice(1)).toEqual([...now.slice(1)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    await w.addPlayer('Cal');
    const next = await list();
    expect(next.indexOf('Cal')).toBe(next.indexOf('Casey') - 1);
  });
});
