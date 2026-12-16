// Zip 161 (🎾161.tourney-order): the CourtReserve sync never makes a game on a dated tournament night (sign-up status included), and a canceled
// game that leaves the organizer's list leaves every player screen too (server/zip161.ts), with a way back (Settings > Hidden games).
import { describe, expect, it } from 'vitest';
import { setupGroup, playerPhone, TestApp } from './harness';
import { localParts } from '../shared/time';

const SECRET = 'zip161-cron-secret-0123456789abcdef0123456789';
const FAKE_URL = 'https://calendar.example.test/fake.ics';
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const ev = (start: string, end: string, court: string, uid: string) =>
  ['BEGIN:VEVENT', `DTSTART:${z(start)}`, `DTEND:${z(end)}`, 'SUMMARY:Pickleball', 'LOCATION:Northville Pickleball Club', `DESCRIPTION:${court}`, `UID:${uid}`, 'END:VEVENT'].join('\r\n');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ical.net//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');

// Wed Oct 28, 7:30 to 10:00 PM Eastern: no regular game that day.
const WED = '2026-10-28T23:30:00.000Z';
const WED_END = '2026-10-29T02:00:00.000Z';
const WED_DAY = '2026-10-28';

const dayOf = (iso: string) => {
  const p = localParts(Date.parse(iso), 'America/Detroit');
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

async function addTournament(app: TestApp, groupId: string, day: string, status: string) {
  const now = new Date(app.now).toISOString();
  await app.db
    .prepare(
      `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, final_date, status,
         visibility, created_at, updated_at, format, second_credit_cents)
       VALUES (?, ?, 'The Americano Classic', 12, 2, 150, 1170, 1600, 1400, ?, ?, ?, 'all', ?, ?, 'americano', 0)`,
    )
    .bind(`t-${status}`, groupId, JSON.stringify([day]), day, status, now, now)
    .run();
}

async function crWorld() {
  const app = new TestApp();
  const feed = { body: cal() };
  Object.assign(app.env, {
    CRON_SECRET: SECRET,
    COURTRESERVE_FEED_URL: FAKE_URL,
    COURTRESERVE_FETCH: (async () => new Response(feed.body, { status: 200 })) as typeof fetch,
  });
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
  const tick = async () => {
    const r = await w.organizer.call('POST', '/api/cron/tick', {}, { 'X-Cron-Secret': SECRET });
    await app.settle();
    expect(r.status).toBe(200);
  };
  const gamesOn = async (iso: string) => (await app.db.prepare('SELECT * FROM sessions WHERE starts_at = ?').bind(iso).all<any>()).results;
  return { ...w, feed, tick, gamesOn };
}

describe('Zip 161: CourtReserve and a dated tournament night', () => {
  it('control: a booking on a free night makes the game', async () => {
    const w = await crWorld();
    w.feed.body = cal(ev(WED, WED_END, 'Court #9', 'CR_13765@161'));
    await w.tick();
    expect(await w.gamesOn(WED)).toHaveLength(1);
  });

  for (const status of ['signup', 'date_picked', 'tickets']) {
    it(`a tournament with its final date in status '${status}' plus a booking that night: no game is made`, async () => {
      const w = await crWorld();
      await addTournament(w.app, (await w.app.db.prepare('SELECT id FROM groups').first<any>()).id, WED_DAY, status);
      w.feed.body = cal(ev(WED, WED_END, 'Court #9', 'CR_13765@161'));
      await w.tick();
      await w.tick();
      expect(await w.gamesOn(WED)).toHaveLength(0);
    });
  }

  for (const status of ['canceled', 'ended']) {
    it(`a ${status} tournament on that date does not block the game`, async () => {
      const w = await crWorld();
      await addTournament(w.app, (await w.app.db.prepare('SELECT id FROM groups').first<any>()).id, WED_DAY, status);
      w.feed.body = cal(ev(WED, WED_END, 'Court #9', 'CR_13765@161'));
      await w.tick();
      expect(await w.gamesOn(WED)).toHaveLength(1);
    });
  }
});

describe('Zip 161: a canceled game never stays on the player screen after it left the organizer list', () => {
  async function world() {
    const w = await setupGroup();
    await w.organizer.call('PUT', '/api/admin/money-rework', { on: true });
    const dash = async () => (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    const d = await dash();
    // A game a few weeks out (well before it starts, so no late-fee question).
    const g = d.sessions.filter((s: any) => Date.parse(s.startsAt) > w.app.now + 14 * 86_400_000)[0];
    expect(g).toBeTruthy();
    const casey = await playerPhone(w, 'Casey');
    const playerSees = async (id: string) => (await casey.call('GET', '/api/group')).data.sessions.some((s: any) => s.id === id);
    const cancel = async (id: string) => expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/decision`, { decision: 'cancel', confirm: true })).status).toBe(200);
    const adminRow = async (id: string) => (await dash()).sessions.find((s: any) => s.id === id);
    return { ...w, g, dash, playerSees, cancel, adminRow, casey };
  }

  it('canceled on the tournament night with nobody owed: off the organizer list AND the player screen; Hidden games restores it', async () => {
    const w = await world();
    await addTournament(w.app, (await w.app.db.prepare('SELECT id FROM groups').first<any>()).id, dayOf(w.g.startsAt), 'tickets');
    await w.cancel(w.g.id);
    const row = await w.adminRow(w.g.id);
    expect(row.hiddenFromList).toBe(true);
    expect(row.hiddenFromPlayers).toBe(true);
    expect(await w.playerSees(w.g.id)).toBe(false);
    // Somewhere Alex can reach: Settings > Hidden games lists it, and Restore puts it back on his list (its menu has "Show on player screen again").
    expect((await w.dash()).hiddenGames.map((x: any) => x.id)).toContain(w.g.id);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/hide-from-list`, { hidden: false })).status).toBe(200);
    const back = await w.adminRow(w.g.id);
    expect(back.hiddenFromList).toBeUndefined();
    expect(back.hiddenFromPlayers).toBe(true);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/hide`, { hidden: false })).status).toBe(200);
    expect(await w.playerSees(w.g.id)).toBe(true);
  });

  it('Reopen an auto-hidden game: back on the organizer list and the player screen (review fix)', async () => {
    const w = await world();
    await addTournament(w.app, (await w.app.db.prepare('SELECT id FROM groups').first<any>()).id, dayOf(w.g.startsAt), 'tickets');
    await w.cancel(w.g.id);
    expect((await w.adminRow(w.g.id)).hiddenFromList).toBe(true);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/decision`, { decision: 'reopen' })).status).toBe(200);
    const row = await w.adminRow(w.g.id);
    expect(row.hiddenFromList).toBeUndefined();
    expect(row.hiddenFromPlayers).toBe(false);
    expect(await w.playerSees(w.g.id)).toBe(true);
  });

  it('a canceled game on a normal night stays where it was (the usual two menu rows)', async () => {
    const w = await world();
    await w.cancel(w.g.id);
    const row = await w.adminRow(w.g.id);
    expect(row.hiddenFromList).toBeUndefined();
    expect(row.hiddenFromPlayers).toBe(false);
    expect(await w.playerSees(w.g.id)).toBe(true);
  });

  it('Hide from list by hand on a canceled game: the player screen loses it too', async () => {
    const w = await world();
    await w.cancel(w.g.id);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/hide-from-list`, { hidden: true })).status).toBe(200);
    const row = await w.adminRow(w.g.id);
    expect(row.hiddenFromList).toBe(true);
    expect(row.hiddenFromPlayers).toBe(true);
    expect(await w.playerSees(w.g.id)).toBe(false);
  });

  it('Hide from list on a game that is NOT canceled: players keep seeing it (only a canceled game leaves the player screen)', async () => {
    const w = await world();
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/hide-from-list`, { hidden: true })).status).toBe(200);
    expect((await w.adminRow(w.g.id)).hiddenFromPlayers).toBe(false);
    expect(await w.playerSees(w.g.id)).toBe(true);
  });

  it('money on it (a player paid, credit came back): canceled on the tournament night, players in it still see it', async () => {
    const w = await world();
    expect((await w.casey.call('POST', `/api/sessions/${w.g.id}/join`, {})).status).toBe(200);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.g.id}/payment`, { playerId: w.byName.Casey, paid: true })).status).toBe(200);
    await addTournament(w.app, (await w.app.db.prepare('SELECT id FROM groups').first<any>()).id, dayOf(w.g.startsAt), 'tickets');
    await w.cancel(w.g.id);
    const row = await w.adminRow(w.g.id);
    expect(row.hiddenFromList).toBeUndefined();
    expect(row.hiddenFromPlayers).toBe(false);
    expect(await w.playerSees(w.g.id)).toBe(true);
  });
});
