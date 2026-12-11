// Zip 151: gear menu "Text the players" is a link that opens Messages with a BLANK text to the players confirmed in the game.
import { describe, expect, it } from 'vitest';
import { smsHref } from '../shared/messages';
import { confirmedReach } from '../src/pages/admin/textMenu';

const row = (playerId: string, name: string, status: string, phone: string | null, isOrganizer = false) => ({ playerId, name, status, phone, isOrganizer });
const d = { me: { id: 'me' }, players: [{ id: 'hid', adminHidden: true }] } as never;
const s = {
  roster: [
    row('me', 'Alex', 'confirmed', '+12485550000', true),
    row('a', 'Ann', 'confirmed', '+12485550001'),
    row('b', 'Bo', 'confirmed', '(248) 555-0002'),
    row('c', 'Cy', 'confirmed', null),
    row('w', 'Wait', 'waitlisted', '+12485550003'),
    row('hid', 'Hidden', 'confirmed', '+12485550004'),
  ],
} as never;

describe('gear > Text the players', () => {
  it('reaches confirmed players only (not the organizer, waitlist or hidden players) and names who has no number', () => {
    const r = confirmedReach(d, s, false);
    expect(r.phones).toEqual(['+12485550001', '(248) 555-0002']);
    expect(r.missing).toEqual(['Cy']);
    expect(r.count).toBe(3);
  });
  it('the link has those numbers and an empty body (iPhone and Android)', () => {
    const r = confirmedReach(d, s, false);
    const ios = smsHref(r.phones, '', true);
    const android = smsHref(r.phones, '', false);
    expect(ios).toMatch(/^sms:\/\/open\?addresses=\+12485550001,\+?\d+&body=$/);
    expect(android).toMatch(/^sms:\+12485550001,\+?\d+\?body=$/);
  });
});
