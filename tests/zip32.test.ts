// Zip 32: the Players sheet, and the four polish fixes' server-side facts.
//  - the facts the new sheet draws from, so it can never drift from what the server does: who marked a payment (a player's own "I paid" is
//    `selfPaid`, the organizer's Mark paid clears it), the time it was marked, the refusal words when a game is full (the sheet says them
//    itself when it already knows the game is full), and that a declined player can be given a spot again.
import { describe, expect, it, vi } from 'vitest';
import { DB_LIMIT_MESSAGE } from '../shared/zip10';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { createNodeD1 } from '../dev/nodeD1';
import { HOUR, playerPhone, setupGroup } from './harness';

vi.setConfig({ testTimeout: 120_000 });

type W = Awaited<ReturnType<typeof setupGroup>>;
const dash = async (w: W, h: Record<string, string> = {}) => (await w.organizer.call('GET', '/api/admin/dashboard', undefined, h)).data;

async function game(w: W) {
  w.app.now = Date.parse('2026-11-09T17:00:00.000Z'); // Mon Nov 9, 12:00 PM Eastern
  const startsAt = '2026-11-12T23:00:00.000Z'; // Thu Nov 12, 6:00 PM Eastern
  const res = await w.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt: new Date(Date.parse(startsAt) + 2 * HOUR).toISOString(), note: null });
  expect(res.status, res.text).toBe(200);
  const id = res.data.id as string;
  expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/court-status`, { status: 'booked' })).status).toBe(200);
  return id;
}
const seatOf = async (w: W, id: string, name: string) => (await dash(w)).sessions.find((s: { id: string }) => s.id === id).roster.find((r: { name: string }) => r.name === name);

describe('Players sheet redo: the facts the sheet draws from', () => {
  it('who marked a payment: a player\'s own "I paid" is selfPaid with its time; the organizer\'s Mark paid is not, and also has a time', async () => {
    const w = await setupGroup();
    const id = await game(w);
    for (const n of ['Blair', 'Casey']) await w.organizer.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: w.byName[n], action: 'confirm' });
    w.app.now = Date.parse('2026-11-12T20:15:00.000Z'); // 3:15 PM Eastern
    const blair = await playerPhone(w, 'Blair');
    expect((await blair.call('POST', `/api/sessions/${id}/paid`, { paid: true, cents: 1400 })).status).toBe(200);
    w.app.now = Date.parse('2026-11-12T21:00:00.000Z'); // 4:00 PM Eastern
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/payment`, { playerId: w.byName.Casey, paid: true })).status).toBe(200);
    const b = await seatOf(w, id, 'Blair');
    const c = await seatOf(w, id, 'Casey');
    expect(b).toMatchObject({ paymentStatus: 'paid', selfPaid: true, paidAt: '2026-11-12T20:15:00.000Z' });
    expect(c).toMatchObject({ paymentStatus: 'paid', selfPaid: false, paidAt: '2026-11-12T21:00:00.000Z' });
    // The organizer confirming Blair's claim (Mark paid on the same row) takes the player tag off: from then on the sheet says "You marked it paid".
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/payment`, { playerId: w.byName.Blair, paid: true, seen: b.moneySeen })).status).toBe(200);
    expect(await seatOf(w, id, 'Blair')).toMatchObject({ paymentStatus: 'paid', selfPaid: false });
    // The money cell counts both as paid (the sheet's "x of y paid" is the card's own number).
    const s = (await dash(w)).sessions.find((x: { id: string }) => x.id === id);
    expect(s.paidCount).toBe(2);
    expect(s.payableCount).toBe(2);
  });

  it('a declined player can be given a spot again; Max players no longer caps a game (Zip 113)', async () => {
    const w = await setupGroup();
    const id = await game(w);
    // Max players 4 (Card cleanup, the no-cap rule, is off here, so the plain "The game is full" words apply).
    expect((await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex', settings: { maxPlayers: 4 } })).status).toBe(200);
    const casey = await playerPhone(w, 'Casey');
    expect((await casey.call('POST', `/api/sessions/${id}/decline`, {})).status).toBe(200);
    expect(await seatOf(w, id, 'Casey')).toMatchObject({ status: 'declined' });
    // Give spot on a declined player (what a chip's Add button runs).
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: w.byName.Casey, action: 'confirm' })).status).toBe(200);
    expect(await seatOf(w, id, 'Casey')).toMatchObject({ status: 'confirmed' });
    for (const n of ['Blair', 'Devon', 'Emery']) expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: w.byName[n], action: 'confirm' })).status).toBe(200);
    // Zip 113: Max players (4 here) no longer caps a game: the 5th spot is given like any other.
    expect((await w.organizer.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: w.byName.Frankie, action: 'confirm' })).status).toBe(200);
    // At the database's 12 the words are the database limit's (the sheet shows the same text without asking).
    // Zip 76: the organizer's own sheet has no name in it; a player's refusal adds "Ask <first name>." (tests/zip76-small.test.ts).
    expect(DB_LIMIT_MESSAGE).toBe('12 is the most one game can hold right now.');
  });
});

describe('the preview world has the Players sheet scene', () => {
  it('Reese declined game 1, so the sheet shows "Reese declined" and a chip to give the spot back; still exactly the 10 fixed names', async () => {
    const now = Date.parse('2026-11-12T23:00:00.000Z'); // Thu Nov 12, 6:00 PM Eastern
    const { sql, summary } = await buildSmallPreview(now);
    expect(summary.join('\n')).toContain('Reese declined');
    const db = createNodeD1(':memory:');
    db.raw.exec(sql);
    const declined = db.raw
      .prepare("SELECT p.display_name AS n FROM session_players sp JOIN players p ON p.id = sp.player_id WHERE sp.status = 'declined' AND sp.payment_status <> 'paid' ORDER BY n")
      .all() as { n: string }[];
    expect(declined.map((r) => r.n)).toEqual(['Reese']);
    const names = (db.raw.prepare('SELECT display_name AS n FROM players ORDER BY n').all() as { n: string }[]).length;
    expect(names).toBe(10);
    expect(sql).toContain("'preview-players_sheet_redo_on'");
  });
});
