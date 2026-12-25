// The organizer screens ("round 3", Nov 2026): the Players "spent" number, and the proof that it changes no money.
// Display only: nothing saved, charged or sent may depend on it.
import { describe, expect, it } from 'vitest';
import { firstSession, PIN, playerPhone, setupGroup, TestApp } from './harness';

async function world(env: Record<string, string> = {}) {
  const app = new TestApp();
  Object.assign(app.env, env);
  return setupGroup(app);
}
type W = Awaited<ReturnType<typeof world>>;
const dash = async (w: W, headers: Record<string, string> = {}) => {
  let r = await w.organizer.call('GET', '/api/admin/dashboard', undefined, headers);
  if (r.status === 401) {
    await w.organizer.call('POST', '/api/admin/login', { pin: PIN });
    r = await w.organizer.call('GET', '/api/admin/dashboard', undefined, headers);
  }
  expect(r.status, r.text).toBe(200);
  return r.data;
};

/** Three players in a booked game, all paid $14; five play and it is finalized at $11 each. Returns the world. */
async function playedGame() {
  const w = await world();
  const names = ['Blair', 'Casey', 'Devon', 'Emery'];
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const s0 = await firstSession(w);
  await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/booked`, {});
  for (const n of names) {
    const ph = await playerPhone(w, n);
    await ph.call('POST', `/api/sessions/${s0.id}/join`, {});
  }
  await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/me`, { in: true });
  const d = await dash(w);
  const sv = d.sessions.find((s: any) => s.id === s0.id);
  for (const n of ['Blair', 'Casey', 'Devon']) {
    const r = sv.roster.find((x: any) => x.name === n);
    const res = await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/payment`, { playerId: r.playerId, paid: true, seen: r.moneySeen, cents: r.owesCents });
    expect(res.status, res.text).toBe(200);
  }
  w.app.now = Date.parse(s0.endsAt) + 60 * 60_000;
  const fin = await w.organizer.call('POST', `/api/admin/sessions/${s0.id}/finalize`, { everyone: true });
  expect(fin.status, fin.text).toBe(200);
  return { w, s0 };
}

describe('Players "spent" (round 3)', () => {
  it('P1 spent is what a player paid for games they played, net of what came back as credit; unpaid counts nothing', async () => {
    const { w } = await playedGame();
    const d = await dash(w);
    const by = (n: string) => d.players.find((p: any) => p.name === n);
    const spent = async (n: string) => (await w.organizer.call('GET', `/api/admin/players/${by(n).id}/summary`)).data.allTime.spentCents;
    // Five played (four players and the organizer): price floor(4 x 14 / 5) = $11.
    for (const n of ['Blair', 'Casey', 'Devon']) {
      expect(await spent(n), n).toBe(1100);
      expect(by(n).played, n).toBe(1);
    }
    // Emery was in but never paid: nothing spent (they owe).
    expect(await spent('Emery')).toBe(0);
    expect(await spent('Frankie')).toBe(0);
    // Same as the credit pot: $14 paid, $11 spent, $3 back.
    expect(d.creditLedger.find((l: any) => l.playerId === by('Blair').id).balanceCents).toBe(300);
  });
  it('P3 reading the dashboard writes nothing', async () => {
    const { w } = await playedGame();
    await dash(w);
    const books = () =>
      JSON.stringify([
        w.app.db.raw.prepare('SELECT * FROM credit_ledger ORDER BY id').all(),
        w.app.db.raw.prepare('SELECT * FROM session_players ORDER BY session_id, player_id').all(),
      ]);
    const before = books();
    await dash(w);
    expect(books()).toBe(before);
  });
});
