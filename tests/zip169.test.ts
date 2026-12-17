// Zip 169: "Verifying payment" on games. Fake names only.
//  - An unconfirmed I paid (Open Venmo) says verifying: true, and keeps saying it after the 5 minutes are over.
//  - The 5 minutes are enforced on the server: a late "Didn't pay?" changes nothing.
//  - Alex's Paid ends it; "Pays another way" players never see it.
import { describe, expect, it } from 'vitest';
import { firstSession, playerPhone, setupGroup } from './harness';
import { CHECK_AFTER_MS } from '../shared/payCheck';

async function paidWorld(paysAnotherWay = false) {
  const g = await setupGroup();
  const s = await firstSession(g);
  if (paysAnotherWay) expect((await g.organizer.call('PUT', `/api/admin/players/${g.byName.Blair}/pays-another-way`, { on: true })).status).toBe(200);
  const phone = await playerPhone(g, 'Blair');
  expect((await phone.call('POST', `/api/sessions/${s.id}/join`, {})).status).toBe(200);
  await g.organizer.call('PUT', `/api/admin/sessions/${s.id}/booking`, { bookingStatus: 'booked' });
  expect((await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: true, via: 'venmo' })).status).toBe(200);
  const mine = async () => ((await phone.call('GET', '/api/group')).data.sessions as any[]).find((x) => x.id === s.id)?.mine;
  const seat = () => g.app.db.raw.prepare('SELECT payment_status, self_paid_at FROM session_players WHERE session_id = ? AND player_id = ?').get(s.id, g.byName.Blair) as Record<string, any>;
  return { g, s, phone, mine, seat };
}

describe('Verifying payment on games', () => {
  it('says verifying with the link for 5 minutes, then verifying with no link', async () => {
    const { g, mine } = await paidWorld();
    const first = await mine();
    expect(first.verifying).toBe(true);
    expect(first.takeBackUntil).toBeTruthy();
    g.app.advance(CHECK_AFTER_MS + 1000);
    const later = await mine();
    expect(later.verifying).toBe(true);
    expect(later.takeBackUntil).toBeUndefined();
  });

  it('a late "Didn’t pay?" changes nothing on the server; an early one works', async () => {
    const early = await paidWorld();
    early.g.app.advance(CHECK_AFTER_MS - 30_000);
    expect((await early.phone.call('POST', `/api/sessions/${early.s.id}/paid`, { paid: false })).status).toBe(200);
    expect(early.seat()).toMatchObject({ payment_status: 'unpaid', self_paid_at: null });
    expect((await early.mine()).verifying).toBeUndefined();

    const late = await paidWorld();
    late.g.app.advance(CHECK_AFTER_MS + 20_000);
    expect((await late.phone.call('POST', `/api/sessions/${late.s.id}/paid`, { paid: false })).status).toBe(200);
    expect(late.seat().payment_status).toBe('paid');
    expect(late.seat().self_paid_at).toBeTruthy();
    expect((await late.mine()).verifying).toBe(true);
  });

  it('Alex marking Paid ends verifying; Not paid brings Pay back', async () => {
    const { g, s, mine } = await paidWorld();
    g.app.advance(CHECK_AFTER_MS + 1000);
    expect((await g.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: g.byName.Blair, paid: true })).status).toBe(200);
    expect((await mine()).verifying).toBeUndefined();
    expect((await mine()).paymentStatus).toBe('paid');
    expect((await g.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: g.byName.Blair, paid: false })).status).toBe(200);
    expect((await mine()).verifying).toBeUndefined();
    expect((await mine()).paymentStatus).toBe('unpaid');
  });

  it('Pays another way: never verifying', async () => {
    const { mine } = await paidWorld(true);
    expect((await mine()).verifying).toBeUndefined();
  });
});
