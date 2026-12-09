// Zip 111 (🎾111.check rule): ONE place for the green "You're in" check (centered on the tile's top right corner, 26 px: -13) on every player
// tile, and on player tiles only today's game has a day word. A game tomorrow shows its weekday; the organizer's tiles keep TOMORROW.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playerTileDay, tileDay } from '../shared/zip7';

const TZ = 'America/Detroit';
// Mon Nov 30, 2026 (EST, UTC-5), 10:00 AM.
const at = (day: number, h: number, m = 0) => new Date(Date.UTC(2026, 10, day, h + 5, m)).toISOString();
const NOW = Date.parse(at(30, 10));
const css = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

describe('player tile day word', () => {
  it('today: tonight (the band says TODAY or TONIGHT by the start time)', () => {
    expect(playerTileDay(at(30, 11), TZ, NOW, true)).toBe('tonight');
    expect(playerTileDay(at(30, 19, 30), TZ, NOW, true)).toBe('tonight');
  });
  it('tomorrow (Zip 145): players get the tomorrow band (TMRW), same word as the organizer\'s tileDay', () => {
    // Date.UTC rolls Nov 31 to Tue Dec 1.
    for (const iso of [at(31, 9), at(31, 19)]) {
      expect(playerTileDay(iso, TZ, NOW, true)).toBe('tomorrow');
      expect(tileDay(iso, TZ, NOW, true)).toBe('tomorrow');
    }
    expect(playerTileDay(at(31, 19), TZ, NOW, false)).toBeNull();
  });
  it('later days, canceled or started: none', () => {
    expect(playerTileDay(at(32, 19), TZ, NOW, true)).toBeNull();
    expect(playerTileDay(at(30, 19), TZ, NOW, false)).toBeNull();
  });
  it('PlayerHome draws the tile from playerTileDay, not tileDay', () => {
    const src = readFileSync(new URL('../src/pages/PlayerHome.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/playerTileDay\(s\.startsAt, tz, nowMs, open && !s\.canceled\)/);
    expect(src).not.toMatch(/\btileDay\(/);
    // Zip 145: the player tile's banner says TMRW (one word, no TOMORROW / TOM swap); the organizer's DateTile keeps TOMORROW / TOM.
    expect(src).toMatch(/player \? \(\s*'TMRW'/);
    expect(src).toMatch(/<DayBanner day=\{day\} today=\{sameDayTag\(iso, tz\)\} player \/>/);
    expect(src).toContain('TOMORROW</span>');
  });
});

describe('one rule for the badge', () => {
  it('THIS WEEK: -13 everywhere, no -17 push left', () => {
    for (const f of ['zip7.css', 'gameday.css', 'player-cards.css']) {
      expect(css(f)).not.toMatch(/-17px/);
    }
    expect(css('zip7.css')).toMatch(/:root\[data-tonight-glow\] \.schedule \.tile-wrap > \.tile-check \{[^}]*top: -13px;\s*right: -13px;/);
    expect(css('gameday.css')).toMatch(/html\[data-game-day\] \.schedule > \.sched\.tier-this \.tile-wrap > \.tile-check \{[^}]*top: -13px;\s*right: -13px;/);
    expect(css('player-cards.css')).toMatch(/\.schedule \.tile-check \{\s*top: -13px;\s*right: -13px;\s*width: 26px;\s*height: 26px;/);
    // No per-tile-type rules: nothing picks the badge's place by the day word.
    expect(css('zip7.css')).not.toMatch(/day-tomorrow\)? \+ \.tile-check/);
    expect(css('gameday.css')).not.toMatch(/:has\(\.tonight-tag\)/);
  });
});
