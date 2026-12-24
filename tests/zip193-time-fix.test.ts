// Zip 193 (🎾193.alerts): the calendar read fixes a game's time by itself, once per booking time, and the X on every admin alert card.
// A made-up calendar address and made-up names only.
import { describe, expect, it } from 'vitest';
import type { AdminDashboard } from '../shared/api';
import { homeBadgeCount, todoClosed, type TodoItem, todoX, venueX } from '../src/pages/admin/todo';
import { isAlertDismissed } from '../src/pages/admin/alertDismissCore';
import { playerPhone, setupGroup, TestApp } from './harness';

const SECRET = 'zip193-cron-secret-0123456789abcdef0123456789';
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const ev = (start: string, end: string, uid: string) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'DESCRIPTION:Court #4 - Test', `UID:${uid}`, 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');
const at = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

// The group's Tuesday (Oct 27) and Thursday (Oct 29) games, 8 to 10 PM Eastern.
const TUE = '2026-10-28T00:00:00.000Z';
const THU = '2026-10-30T00:00:00.000Z';

async function world(switchOn = true) {
  const app = new TestApp();
  let body = cal();
  Object.assign(app.env, { CRON_SECRET: SECRET, COURTRESERVE_FEED_URL: 'https://calendar.example.test/fake.ics', COURTRESERVE_FETCH: (async () => new Response(body, { status: 200 })) as typeof fetch });
  const w = await setupGroup(app);
  if (switchOn) await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true });
  /** One read: each booking as [start, minutes long]. */
  const read = async (...b: [string, number?][]) => {
    body = cal(...b.map(([s, min = 120]) => ev(s, at(s, min), `CR_${s}`)));
    app.now += 5 * 60_000;
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    await app.settle();
    expect(r.status).toBe(200);
  };
  const id = async (start: string) => (await app.db.prepare('SELECT id FROM sessions WHERE starts_at = ?').bind(start).first<{ id: string }>())!.id;
  const row = (gid: string) => app.db.prepare('SELECT * FROM sessions WHERE id = ?').bind(gid).first<any>();
  const view = async () => (await w.organizer.call('GET', '/api/admin/dashboard')).data.courtReserve;
  const kinds = async () => (await view()).cards.map((c: any) => c.kind);
  const edit = (gid: string, start: string, min = 120) => w.organizer.call('PUT', `/api/admin/sessions/${gid}/time`, { startsAt: start, endsAt: at(start, min) });
  return { ...w, app, read, id, row, view, kinds, edit };
}

describe('Zip 193: the time is fixed by the calendar read', () => {
  it('moves the game to the booking, same length, asks who is in to confirm, and shows a green card instead of the mismatch', async () => {
    const w = await world();
    const g = await w.id(TUE);
    const p = await playerPhone(w, Object.keys(w.byName)[1]);
    expect((await p.call('POST', `/api/sessions/${g}/join`, {})).status).toBe(200);
    await w.read([at(TUE, -30)]);
    const r = await w.row(g);
    expect([r.starts_at, r.ends_at]).toEqual([at(TUE, -30), at(TUE, 90)]);
    const seats = (await w.app.db.prepare("SELECT time_confirmed FROM session_players WHERE session_id = ? AND status = 'confirmed'").bind(g).all<any>()).results;
    expect(seats.length).toBeGreaterThan(0);
    expect(seats.every((s: any) => s.time_confirmed === TUE)).toBe(true);
    const v = await w.view();
    expect(v.fixed).toEqual([{ id: g, start: at(TUE, -30), from: TUE }]);
    expect(await w.kinds()).not.toContain('mismatch');
  });

  it('opening Home moves nothing', async () => {
    const w = await world();
    const g = await w.id(TUE);
    await w.read([TUE]);
    await w.app.db.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').bind(at(TUE, -60), at(TUE, 60), g).run();
    await w.view();
    await w.view();
    expect((await w.row(g)).starts_at).toBe(at(TUE, -60));
  });

  it('once per booking time: a time Alex gives it after stays, with no card; a new CourtReserve time is a new fix', async () => {
    const w = await world();
    const g = await w.id(TUE);
    await w.read([at(TUE, -30)]);
    expect((await w.edit(g, at(TUE, -60))).status).toBe(200);
    await w.read([at(TUE, -30)]);
    await w.read([at(TUE, -30)]);
    expect((await w.row(g)).starts_at).toBe(at(TUE, -60));
    expect(await w.kinds()).not.toContain('mismatch');
    expect((await w.view()).fixed).toBeUndefined();
    await w.read([at(TUE, -90)]);
    expect((await w.row(g)).starts_at).toBe(at(TUE, -90));
    expect((await w.view()).fixed).toEqual([{ id: g, start: at(TUE, -90), from: at(TUE, -60) }]);
  });

  it('a game that matched and that Alex then moved is his: never moved back, "Time does not match" as always', async () => {
    const w = await world();
    const g = await w.id(TUE);
    await w.read([TUE]);
    expect((await w.edit(g, at(TUE, -60))).status).toBe(200);
    await w.read([TUE]);
    expect((await w.row(g)).starts_at).toBe(at(TUE, -60));
    expect(await w.kinds()).toContain('mismatch');
  });

  it('two games in one read: both fixed, one card each', async () => {
    const w = await world();
    const [a, b] = [await w.id(TUE), await w.id(THU)];
    await w.read([at(TUE, -30)], [at(THU, -60)]);
    expect((await w.row(a)).starts_at).toBe(at(TUE, -30));
    expect((await w.row(b)).starts_at).toBe(at(THU, -60));
    expect((await w.view()).fixed.map((f: any) => f.id).sort()).toEqual([a, b].sort());
  });

  it('refused by the booking hours (8:30 to 10:30 PM, the venue closes at 10): the old card with Fix time, nothing moved', async () => {
    const w = await world();
    await w.organizer.call('PUT', '/api/admin/booking-hours-switch', { on: true });
    const g = await w.id(TUE);
    await w.read([at(TUE, 30)]);
    expect((await w.row(g)).starts_at).toBe(TUE);
    expect(await w.kinds()).toContain('mismatch');
    expect((await w.view()).fixed).toBeUndefined();
  });

  it('a canceled or finalized game is never moved', async () => {
    const w = await world();
    const [a, b] = [await w.id(TUE), await w.id(THU)];
    await w.app.db.prepare("UPDATE sessions SET status = 'canceled' WHERE id = ?").bind(a).run();
    await w.app.db.prepare("UPDATE sessions SET finalized_at = '2026-10-01T00:00:00.000Z' WHERE id = ?").bind(b).run();
    await w.read([at(TUE, -30)], [at(THU, -30)]);
    expect((await w.row(a)).starts_at).toBe(TUE);
    expect((await w.row(b)).starts_at).toBe(THU);
  });

  it('CourtReserve switch off: nothing moves', async () => {
    const w = await world(false);
    const g = await w.id(TUE);
    await w.read([at(TUE, -30)]);
    expect((await w.row(g)).starts_at).toBe(TUE);
  });
});

describe('Zip 193: the X only hides, until something changes', () => {
  const claim = (cents: number) => ({ kind: 'payment_claim', claim: { sessionId: 'g1', startsAt: TUE, playerId: 'p1', name: 'Joe', cents, why: 'dropped' } }) as TodoItem;
  it('a payment: closed at $14, back at $20', () => {
    const closed = Object.fromEntries(todoX(claim(1400)));
    expect(todoClosed(claim(1400), closed)).toBe(true);
    expect(todoClosed(claim(2000), closed)).toBe(false);
  });
  it('Finalize, a cash out and a late drop have no hide-only X', () => {
    for (const kind of ['finalize', 'refund_request', 'latedrop']) expect(todoClosed({ kind } as never, {})).toBe(false);
  });
  it('the red number leaves a closed card out', () => {
    const d = { now: TUE, sessions: [], refundRequests: [], paymentClaims: [(claim(1400) as { claim: unknown }).claim], venueAlerts: [{ keys: ['k1'], cents: 19200 }], group: { timezone: 'America/Detroit', settings: { checkInHours: 24 } } } as unknown as AdminDashboard;
    expect(homeBadgeCount(d, {}) - homeBadgeCount(d, Object.fromEntries(todoX(claim(1400))))).toBe(1);
    const v = venueX(d.venueAlerts![0]);
    expect(homeBadgeCount(d, {}) - homeBadgeCount(d, { [v[0]]: v[1] })).toBe(1);
    expect(isAlertDismissed({ [v[0]]: v[1] }, ...venueX({ ...d.venueAlerts![0], cents: 9600 }))).toBe(false);
  });
});
