// Zip 121b layout polish (Alex, Dec 3): the tile badge's colors and the open card's short words (src/crBadge.ts). The layout itself is
// checked in a real browser (e2e/zip121.cjs, checks A and K).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { badgeTone, opensShort, paidShort, shortLength } from '../src/crBadge';

const TZ = 'America/Detroit';
const css = readFileSync(new URL('../src/courtreserve.css', import.meta.url), 'utf8');
/** The declarations of one exact selector in src/courtreserve.css. */
const rule = (sel: string) => {
  // A rule of its own (not one line of a shared selector list): what comes before it is the end of a rule or of a comment.
  let i = -1;
  for (let at = css.indexOf(`\n${sel} {`); at >= 0; at = css.indexOf(`\n${sel} {`, at + 1)) {
    if (/[}/]\s*$/.test(css.slice(0, at))) {
      i = at;
      break;
    }
  }
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i));
};

describe('Zip 121b: the court badge', () => {
  it('booked is green, inside the 14 days with no court is blue, past the 14 days is gray (yellow is retired)', () => {
    expect(badgeTone('booked')).toBe('ok');
    expect(badgeTone('needs')).toBe('info');
    expect(badgeTone('later')).toBe('muted');
    // The badge's class is tone-<that> (src/pages/admin/CourtReserveCards.tsx), and the CSS paints exactly the button's colors.
    expect(rule(`.cr-badge.tone-${badgeTone('booked')}`)).toMatch(/background: var\(--ok-bg\);\s*color: var\(--ok-fg\)/);
    expect(rule(`.cr-badge.tone-${badgeTone('needs')}`)).toMatch(/background: var\(--info-bg\);\s*color: var\(--info-fg\)/);
    expect(rule(`.cr-badge.tone-${badgeTone('later')}`)).toMatch(/background: var\(--fill\);\s*color: var\(--ink-2\)/);
    expect(rule('.cr86 .cr-court .r86-court')).toMatch(/background: var\(--ok-bg\)/);
    expect(rule('.cr86 .cr-court .r86-book .btn')).toMatch(/background: var\(--info-bg\)/);
    expect(rule('.cr86 .cr-court .cr-opens')).toMatch(/background: var\(--fill\)[\s\S]*opacity: 0\.5/);
    expect(css).not.toMatch(/cr-needs[^{]*\{[^}]*--warn/);
  });
});

describe('Zip 121b: the short words', () => {
  it('"Opens M/D": month and day with a slash, Eastern', () => {
    expect(opensShort('2026-12-08T12:00:00.000Z', TZ)).toBe('Opens 12/8');
    expect(opensShort('2026-12-18T12:00:00.000Z', TZ)).toBe('Opens 12/18');
    expect(opensShort('2027-01-05T12:00:00.000Z', TZ)).toBe('Opens 1/5');
    // 7 AM Eastern on Dec 8 is still Dec 8; 2 AM UTC on Dec 9 is Dec 8 in Eastern.
    expect(opensShort('2026-12-09T02:00:00.000Z', TZ)).toBe('Opens 12/8');
  });

  it('the length under the time: 1 HR, 1.5 HR, 2 HR, 2.5 HR', () => {
    expect(shortLength(60)).toBe('1 HR');
    expect(shortLength(90)).toBe('1.5 HR');
    expect(shortLength(120)).toBe('2 HR');
    expect(shortLength(150)).toBe('2.5 HR');
    expect(shortLength(100)).toBe('1 HR 40 MIN');
    expect(shortLength(0)).toBe('');
  });

  it('the paid pill says "3 of 4" (no "paid")', () => {
    expect(paidShort(3, 4)).toBe('3 of 4');
    expect(paidShort(0, 0)).toBe('0 of 0');
  });
});
