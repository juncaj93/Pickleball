// Zip 180 (Alex): Projected = real money so far + a guess for the games still open. With none open it equals So far.
import { describe, expect, it } from 'vitest';
import { MONEY_REWORK_HEADER } from '../shared/moneyRework';
import { projectedCard, soFarCard } from '../shared/totalsRefresh';
import { firstSession, HOUR, PIN, playerPhone, setupGroup, TestApp } from './harness';
import { comingUnbooked, PLAYERS } from './projectedZip13';

const on = { [MONEY_REWORK_HEADER]: 'on' };

async function world() {
  const w = await setupGroup(new TestApp());
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  return w;
}
type W = Awaited<ReturnType<typeof world>>;

/** The first game: `names` join, `paid` of them pay, then it ends and is finalized with everyone. */
async function settledGame(w: W, names: string[], paid: string[]) {
  const s0 = await firstSession(w);
  await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/booked`, {});
  for (const n of names) await (await playerPhone(w, n)).call('POST', `/api/sessions/${s0.id}/join`, {});
  await w.organizer.call('POST', '/api/admin/login', { pin: PIN });
  const sv = (await w.organizer.call('GET', '/api/admin/dashboard', undefined, on)).data.sessions.find((s: any) => s.id === s0.id);
  for (const n of paid) {
    const r = sv.roster.find((x: any) => x.name === n);
    const res = await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/payment`, { playerId: r.playerId, paid: true, seen: r.moneySeen, cents: r.owesCents });
    expect(res.status, res.text).toBe(200);
  }
  w.app.now = Date.parse(s0.endsAt) + HOUR;
  const f = await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/finalize`, { everyone: true });
  expect(f.status, f.text).toBe(200);
  return s0;
}
const rework = async (w: W, month: string) => {
  await w.organizer.call('POST', '/api/admin/login', { pin: PIN });
  const r = await w.organizer.call('GET', `/api/admin/money?month=${month}`, undefined, on);
  expect(r.status, r.text).toBe(200);
  return r.data.rework;
};

describe('Zip 180 Projected', () => {
  it('a settled game counts its real money; only the games still to come are guessed', async () => {
    const w = await world();
    // 4 paid players: $56 really came in, where the old guess said $42.
    const s0 = await settledGame(w, ['Blair', 'Casey', 'Devon', 'Emery'], ['Blair', 'Casey', 'Devon', 'Emery']);
    const month = s0.startsAt.slice(0, 7);
    const t = await rework(w, month);
    expect(t.collectedCents).toBe(5600);
    const coming = await comingUnbooked(w.organizer, month, [s0.id], on);
    expect(t.projected.playersPayCents).toBe(5600 + coming * PLAYERS);
  });

  it('with no games left to play, Projected equals So far (someone still owing included)', async () => {
    const w = await world();
    const s0 = await settledGame(w, ['Blair', 'Casey', 'Devon'], ['Blair', 'Casey']);
    const month = s0.startsAt.slice(0, 7);
    w.app.now += 45 * 24 * HOUR;
    const t = await rework(w, month);
    expect(t.projected.playersPayCents).toBe(t.collectedCents);
    expect(t.projected.courtCostCents).toBe(t.courtCostCents);
    expect(t.projected.yourCostCents).toBe(t.yourCostCents);
    expect(projectedCard(t).netCents).toBe(soFarCard(t).netCents);
  });
});
