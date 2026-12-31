// Zip 215 "New admin Home" (🎾215.adminhome): its switch, and Edit cancel note's save on the real server: the organizer only, canceled games
// only, 40 letters at most, empty is no reason, and nothing else in the database changes.
import { describe, expect, it } from 'vitest';
import { newHomeAllowed, NEW_HOME_HEADER } from '../shared/newHome';
import { missingLine, sheetTitle } from '../src/pages/admin/gameSheetWords';
import { admin, at, game, join, markPaid, orgIn, phone, view, type W, world } from './zip49-world';

const dash = async (w: W, headers: Record<string, string> = {}) => (await w.organizer.call('GET', '/api/admin/dashboard', undefined, headers)).data;
const note = (w: W, id: string, reason: unknown) => admin(w, 'PUT', `/api/admin/sessions/${id}/cancel-note`, { reason });
const TZ = 'America/Detroit';

/** Every row of every table, but the game's cancel reason (what the save may change) apart. */
function everything(w: W, id: string) {
  const raw = (w.app.db as any).raw;
  const tables = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  const reason = raw.prepare('SELECT cancel_reason AS r FROM sessions WHERE id = ?').get(id).r as string | null;
  const rest = Object.fromEntries(
    tables.map((t) => [t, (raw.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]).map((r) => JSON.stringify(t === 'sessions' && r.id === id ? { ...r, cancel_reason: '*' } : r)).sort()]),
  );
  return { reason, rest };
}

async function canceledGame() {
  const w = await world({ lateFees: true });
  const g = await game(w);
  at(w, g.start, 60);
  await orgIn(w, g.id);
  await join(w, g.id, ['Blair', 'Casey']);
  await markPaid(w, g.id, 'Blair');
  expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true, reason: 'Snow' })).status).toBe(200);
  return { w, g };
}

describe('the switch', () => {
  it('ships off; the private header is that phone only; the row is for everyone; the kill switch wins; History says so', async () => {
    expect(newHomeAllowed(undefined)).toBe(true);
    expect(newHomeAllowed(' OFF ')).toBe(false);
    const w = await world();
    expect((await dash(w)).newHome).toBeUndefined();
    const mine = await dash(w, { [NEW_HOME_HEADER]: 'on' });
    expect([mine.newHome, mine.newHomeForAll]).toEqual([true, undefined]);
    expect((await dash(w)).newHome).toBeUndefined();
    const b = await phone(w, 'Blair');
    expect((await b.call('PUT', '/api/admin/new-home-switch', { on: true })).status).toBe(401);
    expect((await admin(w, 'PUT', '/api/admin/new-home-switch', { on: 'yes' })).status).toBe(400);
    expect((await admin(w, 'PUT', '/api/admin/new-home-switch', { on: true })).status).toBe(200);
    expect([(await dash(w)).newHome, (await dash(w)).newHomeForAll]).toEqual([true, true]);
    w.app.env.NEW_HOME = 'off';
    expect((await dash(w, { [NEW_HOME_HEADER]: 'on' })).newHome).toBeUndefined();
    delete w.app.env.NEW_HOME;
    expect((await admin(w, 'PUT', '/api/admin/new-home-switch', { on: false })).status).toBe(200);
    expect((await dash(w)).newHome).toBeUndefined();
    const said = JSON.stringify((w.app.db as any).raw.prepare("SELECT action FROM admin_audit_log WHERE action LIKE 'new_home%' ORDER BY rowid").all());
    expect(said).toContain('new_home_on');
    expect(said).toContain('new_home_off');
  });
});

describe('Edit cancel note', () => {
  it('changes that game’s reason and not one other thing; players read the new words', async () => {
    const { w, g } = await canceledGame();
    const before = everything(w, g.id);
    expect(before.reason).toBe('Snow');
    const res = await note(w, g.id, '  Thanksgiving \n  week ');
    expect([res.status, res.data]).toEqual([200, { ok: true, reason: 'Thanksgiving week' }]);
    const after = everything(w, g.id);
    expect(after.reason).toBe('Thanksgiving week');
    expect(after.rest).toEqual(before.rest);
    expect((await dash(w)).sessions.find((s: any) => s.id === g.id).cancelReason).toBe('Thanksgiving week');
    expect((await view(w, 'Blair')).sessions.find((s) => s.id === g.id)?.cancelReason).toBe('Thanksgiving week');
  });

  it('a player’s open page picks the new words up on its next check', async () => {
    const { w, g } = await canceledGame();
    const b = await phone(w, 'Blair');
    const stamp = async () => JSON.stringify((await b.call('GET', '/api/group/version')).data.v);
    const was = await stamp();
    expect(await stamp()).toBe(was);
    await note(w, g.id, 'Holiday');
    expect(await stamp()).not.toBe(was);
  });

  it('40 letters at most; empty is just "Canceled"', async () => {
    const { w, g } = await canceledGame();
    expect((await note(w, g.id, 'x'.repeat(60))).data.reason).toBe('x'.repeat(40));
    expect(everything(w, g.id).reason).toHaveLength(40);
    for (const none of ['', '   ', null]) {
      await note(w, g.id, 'Snow');
      expect((await note(w, g.id, none)).data.reason).toBeNull();
      expect(everything(w, g.id).reason).toBeNull();
    }
    for (const odd of [undefined, 5, ['a'], {}]) expect((await note(w, g.id, odd)).status).toBe(400);
  });

  it('the organizer only', async () => {
    const { w, g } = await canceledGame();
    const b = await phone(w, 'Blair');
    expect((await b.call('PUT', `/api/admin/sessions/${g.id}/cancel-note`, { reason: 'Mine' })).status).toBe(401);
    expect(everything(w, g.id).reason).toBe('Snow');
  });

  it('canceled games only: a live game, a reopened one and an unknown one change nothing', async () => {
    const { w, g } = await canceledGame();
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'reopen' })).status).toBe(200);
    const before = everything(w, g.id);
    expect((await note(w, g.id, 'Snow again')).status).toBe(409);
    const after = everything(w, g.id);
    expect(after.reason).toBeNull();
    expect(after.rest).toEqual(before.rest);
    expect((await note(w, '00000000-0000-4000-8000-000000000000', 'x')).status).toBe(404);
  });
});

describe('the sheet’s words', () => {
  it('the title: today by its hour, else the day and time', () => {
    const now = Date.parse('2027-01-05T15:00:00.000Z'); // Tue Jan 5, 10:00 AM Eastern
    expect(sheetTitle('2027-01-06T01:00:00.000Z', TZ, now)).toBe('Tonight, 8:00 PM');
    expect(sheetTitle('2027-01-05T18:00:00.000Z', TZ, now)).toBe('Today, 1:00 PM');
    expect(sheetTitle('2027-01-08T01:00:00.000Z', TZ, now)).toBe('Thu Jan 7, 8:00 PM');
  });
  it('who has no phone number', () => {
    expect(missingLine([])).toBeNull();
    expect(missingLine(['Reese'])).toBe('Missing Reese’s phone #');
    expect(missingLine(['Reese', 'Wren'])).toBe('Missing 2 phone #s');
  });
});
