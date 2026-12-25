// Zip 8, item E: "Last call texts" (LAST_CALL_TEXTS, shared/lastCall.ts). Alex's rules for the night-before last call:
// 4 or more in: a group chat text (no recipients) asking if everyone is still in and if anyone else is in;
// 3 or fewer in: a group chat text "Only 3 in. We need 1 more or we cancel the court tonight." (Zip 131 wording).
import { describe, expect, it } from 'vitest';
import { makeGoToken } from '../server/go';
import { checkInTextLastCall, needPlayersTextLastCall, whichGame } from '../shared/lastCall';
import { checkInTextR2, needPlayersTextR2 } from '../shared/textsR2';
import { sessionTexts } from '../src/pages/admin/textMenu';
import { playerPhone, setupGroup, TestApp } from './harness';

const TZ = 'America/Detroit';
const SECRET = 'test-cron-secret-0123456789abcdef0123456789';
const LINK = 'pickleball.juncaj.net';
const tue7 = { startsAt: '2026-11-04T00:00:00.000Z', endsAt: '2026-11-04T02:00:00.000Z' }; // Tue Nov 3, 7:00 PM Eastern
const mon6pm = Date.parse('2026-11-02T23:00:00Z'); // the night before, 6:00 PM (the last call)

describe('the words', () => {
  it('4 or more in: round 2 words; Last call (Zip 131 round 2): Still in? Can’t make it? Tell me by 10 PM tonight', () => {
    expect(checkInTextR2(tue7, TZ, mon6pm, 5, LINK)).toBe(
      'Pickleball tomorrow @ 7pm!\n5 in so far. Want in? Join now.\nNeed to drop out? Do it tonight to avoid cancel fees.\n\npickleball.juncaj.net',
    );
    expect(checkInTextLastCall(tue7, TZ, mon6pm, 5, LINK)).toBe(
      'Pickleball tomorrow @ 7pm!\nStill in? Can’t make it? Tell me by 10 PM tonight to avoid cancel fees.\n\npickleball.juncaj.net',
    );
  });

  it('3 or fewer in: Only N in. We need X more or we cancel the court tonight (Zip 131)', () => {
    expect(needPlayersTextR2(tue7, TZ, mon6pm, 3, 1, LINK)).toBe(
      "Pickleball tomorrow @ 7pm!\nOnly 3 in. We need 1 more or we cancel the court tonight.\n\npickleball.juncaj.net",
    );
    expect(needPlayersTextLastCall(tue7, TZ, mon6pm, 3, 1, LINK)).toBe(
      "Pickleball tomorrow @ 7pm!\nOnly 3 in. We need 1 more or we cancel the court tonight.\n\npickleball.juncaj.net",
    );
    expect(needPlayersTextLastCall(tue7, TZ, mon6pm, 1, 3, LINK)).toContain('Only 1 in. We need 3 more or we cancel the court tonight.');
    expect(needPlayersTextLastCall(tue7, TZ, mon6pm, 0, 4, LINK)).toContain('Only 0 in. We need 4 more');
  });

  it('names the right game on other days', () => {
    expect(whichGame(tue7.startsAt, TZ, Date.parse('2026-11-03T15:00:00Z'))).toBe("tonight’s game");
    expect(whichGame('2026-11-03T15:00:00.000Z', TZ, Date.parse('2026-11-03T12:00:00Z'))).toBe("today’s game"); // 10:00 AM game
    expect(whichGame(tue7.startsAt, TZ, Date.parse('2026-10-30T15:00:00Z'))).toBe('the Tue Nov 3 game');
    expect(needPlayersTextLastCall(tue7, TZ, Date.parse('2026-10-30T15:00:00Z'), 2, 2, LINK)).toContain('or we cancel the court soon.');
  });

  it('never uses a dash or names anyone', () => {
    for (const t of [checkInTextLastCall(tue7, TZ, mon6pm, 6, LINK), needPlayersTextLastCall(tue7, TZ, mon6pm, 2, 2, LINK)]) {
      expect(t).not.toMatch(/[–—]/);
      expect(t.endsWith('\n\npickleball.juncaj.net')).toBe(true);
    }
  });
});

async function world() {
  const app = new TestApp();
  app.env = { ...app.env, CRON_SECRET: SECRET, GO_LINKS: 'on', SITE_URL: 'https://pickleball.juncaj.net' };
  const ctx = await setupGroup(app);
  app.now = Date.parse('2026-11-02T17:00:00Z'); // Mon noon
  const dash = async (h: Record<string, string> = {}) => (await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, h)).data;
  const tue = (await dash()).sessions.find((x: any) => new Date(x.startsAt).toLocaleDateString('en-CA', { timeZone: TZ }) === '2026-11-03');
  await ctx.organizer.call('PUT', `/api/admin/sessions/${tue.id}/booking`, { bookingStatus: 'booked' });
  return { ...ctx, dash, tue };
}

async function goBody(w: Awaited<ReturnType<typeof world>>, headers: Record<string, string> = {}) {
  const token = await makeGoToken(SECRET, w.tue.id, w.tue.startsAt, w.app.now);
  const c = w.app.client();
  const res = await c.call('POST', '/api/go', { token }, headers);
  expect(res.status, res.text).toBe(200);
  return res.data.body as string;
}

describe('one wording on the Telegram link and in the Text menu', () => {
  it('under 4 in, then a 4th joins: Need players, then the check-in, both to the group chat with no recipients', async () => {
    const w = await world();
    for (const n of ['Blair', 'Casey', 'Devon']) await (await playerPhone(w, n)).call('POST', `/api/sessions/${w.tue.id}/join`, {});
    w.app.now = Date.parse('2026-11-02T23:05:00Z');
    expect(await goBody(w)).toContain('Only 3 in. We need 1 more or we cancel the court tonight.');
    let d = await w.dash();
    const need = sessionTexts(d, d.sessions.find((x: any) => x.id === w.tue.id), w.app.now).find((i) => i.id === 'need')!;
    expect(need.body).toBe(await goBody(w));
    expect(need.chat).toBe(true);
    expect(need.phones).toEqual([]);
    await (await playerPhone(w, 'Emery')).call('POST', `/api/sessions/${w.tue.id}/join`, {});
    expect(await goBody(w)).toContain('Still in? Can’t make it? Tell me by 10 PM tonight to avoid cancel fees.');
    d = await w.dash();
    const check = sessionTexts(d, d.sessions.find((x: any) => x.id === w.tue.id), w.app.now).find((i) => i.id === 'checkin')!;
    expect(check.body).toBe(await goBody(w));
    expect(check.chat).toBe(true);
    expect(check.phones).toEqual([]);
  });
});
