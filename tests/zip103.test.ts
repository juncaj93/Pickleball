// Zip 103 (🎾103.today): one rule for every regular game on its own day. A game starting at 5:00 PM Eastern or later is "tonight" /
// "TONIGHT"; earlier is "today" / "TODAY" (shared/time.ts EVENING_HOUR, isEveningGame, sameDayWord, sameDayTag). TOMORROW is unchanged.
import { describe, expect, it } from 'vitest';
import { isEveningGame, isTodayWord, playerDay, sameDayTag, sameDayWord, shortDayWord, suggestDay, wantInTitle } from '../shared/time';
import { tileDay } from '../shared/zip7';
import { dayLabelR2, dayWordR2 } from '../shared/textsR2';
import { dayWord as textDayWord } from '../shared/messages';
import { dayLabel } from '../shared/tasks';
import { gameDayTextBody } from '../shared/gameDayText';
import { gameWhenWords, extraWhenWords } from '../shared/extension';
import { checkInTextLastCall, needPlayersTextLastCall } from '../shared/lastCall';
import { checkInTextPayLine } from '../shared/checkInPay';

const TZ = 'America/Detroit';
// Sun Nov 29, 2026 is EST (UTC-5).
const at = (h: number, m = 0, day = 29) => new Date(Date.UTC(2026, 10, day, h + 5, m)).toISOString();
const NOW = Date.parse(at(8, 47)); // 8:47 AM, the morning of Alex's picture

const CASES: [string, string, 'today' | 'tonight'][] = [
  ['10 AM', at(10), 'today'],
  ['4:59 PM', at(16, 59), 'today'],
  ['5 PM', at(17), 'tonight'],
  ['7:30 PM', at(19, 30), 'tonight'],
];

describe('the one rule', () => {
  it.each(CASES)('%s', (_n, iso, word) => {
    expect(sameDayWord(iso, TZ)).toBe(word);
    expect(sameDayTag(iso, TZ)).toBe(word.toUpperCase());
    expect(isEveningGame(iso, TZ)).toBe(word === 'tonight');
  });
  it('TODAY is never longer than TONIGHT (same tile width)', () => {
    expect('TODAY'.length).toBeLessThanOrEqual('TONIGHT'.length);
  });
  it('uses Eastern time across the March clock change', () => {
    // Sun Mar 8, 2027 is EDT (UTC-4): 4:59 PM and 5:00 PM local.
    expect(sameDayWord(new Date(Date.UTC(2027, 2, 14, 20, 59)).toISOString(), TZ)).toBe('today');
    expect(sameDayWord(new Date(Date.UTC(2027, 2, 14, 21, 0)).toISOString(), TZ)).toBe('tonight');
  });
});

describe('every place that names today’s game', () => {
  it.each(CASES)('%s: player words, tile, alerts and texts', (_n, iso, word) => {
    const Cap = word === 'tonight' ? 'Tonight' : 'Today';
    expect(playerDay(iso, TZ, NOW)).toEqual({ word, waitlistOf: `${word}’s`, isDate: false });
    expect(suggestDay(iso, TZ, NOW).word).toBe(word);
    expect(isTodayWord(playerDay(iso, TZ, NOW).word)).toBe(true);
    expect(shortDayWord(iso, TZ, NOW)).toBe(Cap);
    expect(wantInTitle(iso, TZ, NOW, false)).toBe(`Want in ${word}?`);
    expect(wantInTitle(iso, TZ, NOW, true)).toBe(`Want in on ${word}’s waitlist?`);
    // The tile's game-day state stays 'tonight' (same band, same glow); the word comes from sameDayTag.
    expect(tileDay(iso, TZ, NOW, true)).toBe('tonight');
    expect(dayWordR2(iso, TZ, NOW)).toBe(word);
    expect(dayLabelR2(iso, TZ, NOW)).toBe(Cap);
    expect(textDayWord(iso, TZ, NOW)).toBe(word);
    expect(dayLabel(iso, NOW, TZ)).toBe(Cap);
    expect(gameWhenWords(iso, NOW, TZ)).toBe(`${word}’s game`);
    expect(extraWhenWords(iso, 30, NOW, TZ)).toBe(`${word}’s extra 30 min`);
    const body = gameDayTextBody({ startsAt: iso, tz: TZ, nowMs: NOW, court: 16, clubName: 'Club', oweCents: null, siteName: 'x' });
    expect(body.split('\n')[0]).toMatch(new RegExp(`^Pickleball ${word} @ `));
    const s = { startsAt: iso, endsAt: iso };
    const by = word === 'tonight' ? 'tonight' : 'now';
    expect(checkInTextLastCall(s, TZ, NOW, 5, 'x')).toContain(`Do it ${by} to avoid cancel fees.`);
    expect(needPlayersTextLastCall(s, TZ, NOW, 2, 2, 'x')).toContain(`Join ${by}.`);
    expect(checkInTextPayLine(s, TZ, NOW, 5, 1400, 'x')).toContain(`Tell me ${by}.`);
  });

  it('tomorrow is unchanged, daytime or evening', () => {
    for (const iso of [at(10, 0, 30), at(19, 30, 30)]) {
      expect(playerDay(iso, TZ, NOW).word).toBe('tomorrow');
      expect(tileDay(iso, TZ, NOW, true)).toBe('tomorrow');
      expect(shortDayWord(iso, TZ, NOW)).toBe('Tomorrow');
      expect(checkInTextLastCall({ startsAt: iso, endsAt: iso }, TZ, NOW, 5, 'x')).toContain('Do it tonight to avoid cancel fees.');
    }
  });
});
