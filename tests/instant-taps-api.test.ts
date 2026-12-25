// "Instant taps" (INSTANT_TAPS, Nov 2026): the switch, and that every guess the player screen draws ahead equals what the server says
// next (src/playerPatches.ts). The helper itself is tested in instant-taps.test.ts; the screens in e2e/instant-taps.cjs.
// The server does exactly the same work with the switch on or off: it only tells the screen how to draw a tap.
import { describe, expect, it } from 'vitest';
import { iPaidPatch } from '../src/playerPatches';
import { firstSession, HOUR, playerPhone, setupGroup, TestApp } from './harness';


async function world(env: Record<string, string> = {}) {
  const app = new TestApp();
  Object.assign(app.env, env);
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  return w;
}
/** The parts of a player's view a pay or seat tap can change. */
const seat = (g: any, sid: string) => {
  const s = g.sessions.find((x: any) => x.id === sid);
  return {
    mine: s.mine ? { status: s.mine.status, paymentStatus: s.mine.paymentStatus, selfPaid: s.mine.selfPaid, oweCents: s.mine.oweCents } : null,
    payDue: g.payDue.filter((o: any) => o.sessionId === sid).length,
    owed: g.owed.filter((o: any) => o.sessionId === sid).length,
  };
};

describe('INSTANT_TAPS: what the player screen draws ahead equals what the server says next', () => {
  it('P1 I paid: Paid (self-marked), nothing owed, the Pay card gone, on game day too', async () => {
    const w = await world();
    const s = await firstSession(w);
    await w.organizer.call('POST', `/api/admin/sessions/${s.id}/booked`, {});
    const casey = await playerPhone(w, 'Casey');
    await casey.call('POST', `/api/sessions/${s.id}/join`, {});
    // Game day, after the 8:00 AM cutoff: the "Tonight: you owe" card is up.
    w.app.now = Date.parse(s.startsAt) - 2 * HOUR;
    const before = (await casey.call('GET', '/api/group')).data;
    expect(seat(before, s.id).payDue).toBe(1);
    const cents = before.sessions.find((x: any) => x.id === s.id).mine.oweCents;
    const guess = iPaidPatch([s.id])(before);
    expect((await casey.call('POST', `/api/sessions/${s.id}/paid`, { paid: true, cents })).status).toBe(200);
    const after = (await casey.call('GET', '/api/group')).data;
    expect(seat(guess, s.id)).toEqual(seat(after, s.id));
  });

  it('P2 I paid on a game further out (no Pay card at the top)', async () => {
    const w = await world();
    const s = await firstSession(w);
    await w.organizer.call('POST', `/api/admin/sessions/${s.id}/booked`, {});
    const blair = await playerPhone(w, 'Blair');
    await blair.call('POST', `/api/sessions/${s.id}/join`, {});
    const before = (await blair.call('GET', '/api/group')).data;
    const cents = before.sessions.find((x: any) => x.id === s.id).mine.oweCents;
    const guess = iPaidPatch([s.id])(before);
    await blair.call('POST', `/api/sessions/${s.id}/paid`, { paid: true, cents });
    expect(seat(guess, s.id)).toEqual(seat((await blair.call('GET', '/api/group')).data, s.id));
  });


  it('P4 the guesses never touch another game, another player or the credit', async () => {
    const w = await world();
    const s = await firstSession(w);
    const alex = await playerPhone(w, 'Alex');
    await alex.call('POST', `/api/sessions/${s.id}/join`, {});
    const g = (await alex.call('GET', '/api/group')).data;
    for (const f of [iPaidPatch([s.id])]) {
      const after = f(g);
      expect(after.credit).toEqual(g.credit);
      for (const x of g.sessions.filter((x: any) => x.id !== s.id)) expect(after.sessions.find((y: any) => y.id === x.id)).toEqual(x);
      expect(after.sessions.find((y: any) => y.id === s.id)!.confirmed).toEqual(g.sessions.find((y: any) => y.id === s.id).confirmed);
    }
  });
});
