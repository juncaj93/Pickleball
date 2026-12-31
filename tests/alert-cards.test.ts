// Zip 11, "Alert cards": every rule in src/alert-cards.css sits under <html data-alert-cards>, the color tokens at 4.5:1, the dead code that is
// gone (the /t/ link page, the "I booked it" button, the game-day check, the player standby words), and the preview seed. The look itself is
// checked in the browser (e2e/zip11.cjs).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTasks, taskTimes } from '../shared/tasks';
import { splitFirst } from '../shared/zip11';
import { PREVIEW_SWITCHES_ON } from '../scripts/seed-preview-world';
import { contrast, declsOf, resolve } from './cssTokens';


describe('the look (src/alert-cards.css)', () => {
  const css = readFileSync(new URL('../src/alert-cards.css', import.meta.url), 'utf8');

  it('every rule is under <html data-alert-cards> (dormant with the switch off)', () => {
    const rules = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((r) => r.split('{')[0].trim())
      .filter((sel) => sel && !sel.startsWith('@'));
    expect(rules.length).toBeGreaterThan(40);
    for (const sel of rules) for (const part of sel.split(',')) expect(part.trim(), part).toMatch(/^html\[data-alert-cards\]/);
  });

  /** Zip 78: the card's names only point at the site's tokens; resolved to real colors for the light theme and the dark one. */
  const own = declsOf(css, /^html\[data-alert-cards\]$/);
  const blocks = () =>
    (['light', 'dark'] as const).map((theme) => Object.fromEntries(Object.keys(own).filter((k) => /^--ac-/.test(k) && !/shadow/.test(k)).map((k) => [k.slice(2), resolve(own[k], theme, own)])));

  it('every tone has its tokens; the card is the game card surface (the site tokens surface, line, ink, ink-2), light and dark', () => {
    for (const tone of ['green', 'amber', 'blue', 'purple', 'gray', 'red']) for (const k of ['tint', 'fill', 'fill-ink', 'ink']) expect(own[`--ac-${tone}-${k}`], `${tone}-${k}`).toMatch(/^var\(--/);
    expect([own['--ac-card'], own['--ac-line'], own['--ac-title'], own['--ac-sub'], own['--ac-ring']]).toEqual(['var(--surface)', 'var(--line)', 'var(--ink)', 'var(--ink-2)', 'var(--ink)']);
    // Zip 78: a filled button is the green primary whatever the tone (amber, blue and purple stay on the badge and the links).
    for (const tone of ['green', 'amber', 'blue', 'purple', 'gray', 'red']) expect(own[`--ac-${tone}-fill`]).toBe('var(--primary)');
    // No dark copy of the tokens any more: the site tokens turn dark by themselves.
    expect(css).not.toMatch(/--ac-card:\s*#/);
  });

  it('every text and button pair is 4.5:1 or better, light and dark (title, sub line, filled button, outline button, link); badge icons 3:1', () => {
    const all = blocks();
    expect(all.length).toBe(2);
    for (const t of all) {
      for (const tone of ['green', 'amber', 'blue', 'purple', 'gray', 'red']) {
        const bg = t['ac-card'];
        expect(contrast(t[`ac-${tone}-ink`], t[`ac-${tone}-tint`]), `${tone} badge icon`).toBeGreaterThanOrEqual(3);
        expect(contrast(t['ac-title'], bg), `${tone} title`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t['ac-sub'], bg), `${tone} sub`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t[`ac-${tone}-fill-ink`], t[`ac-${tone}-fill`]), `${tone} filled button`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t[`ac-${tone}-ink`], bg), `${tone} outline and link`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(t['ac-red-ink'], t['ac-card']), 'red sub line').toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the stylesheets are loaded last (after zip10.css); the alert balls are the game card\'s own SpotDots, no ball of its own', () => {
    const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    expect(main.indexOf("import './alert-cards.css'")).toBeGreaterThan(main.indexOf("import './zip10.css'"));
    const piece = readFileSync(new URL('../src/AlertCard.tsx', import.meta.url), 'utf8');
    // Two svgs: the badge and the X. No ball or circle drawing of its own: the balls come from SpotDots (the game card's).
    expect(piece.match(/<svg/g)).toHaveLength(2);
    expect(piece).toContain('<SpotDots');
    expect(piece).not.toMatch(/ball-skin|className="ball/);
    expect(main.indexOf("import './seat-dots.css'")).toBeGreaterThan(main.indexOf("import './alert-cards.css'"));
  });

  it('organizer card words are their own words split at the first sentence', () => {
    expect(splitFirst('Tomorrow: only 3 players in. Cancel court before 7:00 AM.')).toEqual({ title: 'Tomorrow: only 3 players in', rest: 'Cancel court before 7:00 AM' });
    expect(splitFirst('Tonight: 5 in, no court yet. Check CourtReserve for an opening.')).toEqual({ title: 'Tonight: 5 in, no court yet', rest: 'Check CourtReserve for an opening' });
    expect(splitFirst('Tonight: finalize who played.')).toEqual({ title: 'Tonight: finalize who played', rest: '' });
    expect(splitFirst('Kai tapped I paid ($14), not confirmed. Dropped out of Tue, Nov 10.')).toEqual({ title: 'Kai tapped I paid ($14), not confirmed', rest: 'Dropped out of Tue, Nov 10' });
  });
});

describe('dead code that is gone (Zip 11)', () => {
  it('the /t/ link page is deleted and an old /t/ link opens the home page', () => {
    expect(existsSync(new URL('../src/pages/LinkPage.tsx', import.meta.url))).toBe(false);
    const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    expect(main).not.toContain('LinkPage');
    expect(main).toMatch(/\\\/t\(\\\/\|\$\)/);
    expect(main).toContain("window.history.replaceState(null, '', '/')");
  });

  const game = (confirmedCount: number, booked = true) => ({
    id: 'g',
    startsAt: '2026-11-04T01:00:00.000Z', // Tue Nov 3, 8:00 PM Eastern
    endsAt: '2026-11-04T03:00:00.000Z',
    canceled: false,
    canceledAt: null,
    confirmedCount,
    booked,
    bookedAt: null,
    cancellationDeadlineAt: null,
    finalized: false,
    holiday: null,
  });
  const opts = () => ({ tz: 'America/Detroit', bookingLeadDays: 14, defaultDeadlineHours: 12, links: { admin: 'A', book: 'B', cancel: 'C' } });

  it('no task has an "I booked it" button any more (nothing drew it); the court switch sets Booked', () => {
    {
      for (let ms = Date.parse('2026-10-20T10:00:00Z'); ms < Date.parse('2026-11-04T01:00:00Z'); ms += 15 * 60_000) {
        for (const t of nextTasks(ms, [game(5, false), game(0, false)].map((g, i) => ({ ...g, id: `g${i}` })), new Set(), opts())) {
          expect(t.buttons.map((b) => b.label)).not.toContain('I booked it');
          expect(t.buttons.map((b) => b.action.type as string)).not.toContain('booked');
        }
      }
    }
  });

  it('the game-day check (6:15 / 7:15 AM) is gone; the night-before warning stays, its follow-up is gone too', () => {
    {
      const ids = new Set<string>();
      for (let ms = Date.parse('2026-11-02T12:00:00Z'); ms < Date.parse('2026-11-04T01:00:00Z'); ms += 5 * 60_000) {
        // A 6:00 PM game: its warning (8:00 PM) is clear of the 10:00 PM final call (Zip 212), so it still goes.
        for (const t of nextTasks(ms, [{ ...game(3), startsAt: '2026-11-03T23:00:00.000Z', endsAt: '2026-11-04T01:00:00.000Z' }], new Set(), opts())) for (const a of t.alerts) ids.add(a.id);
      }
      expect([...ids]).not.toContain('gameday');
      expect([...ids]).toContain('cancel');
      expect([...ids]).not.toContain('cancel_followup');
    }
    expect('gamedayCheck' in taskTimes(game(3), opts())).toBe(false);
  });

  // Zip 86 round 2 (Alex): no court Waitlist; the court standby words (kept in Zip 11 for a started game on a Waitlist court) are gone.
  it('the court standby button words are gone with the court Waitlist', () => {
    const src = readFileSync(new URL('../src/pages/PlayerHome.tsx', import.meta.url), 'utf8');
    for (const w of ['Join standby', 'Leave standby']) expect(src, w).not.toContain(w);
  });
});

describe('the preview', () => {
  it('the preview has every switch that is on live, plus Alert cards', () => {
    expect(PREVIEW_SWITCHES_ON).toContain('alert_cards_on');
    // Zip 113: Card cleanup has no switch any more (always on).
    expect(PREVIEW_SWITCHES_ON).not.toContain('card_cleanup_on');
  });
});

describe('Seat dots (SEAT_DOTS)', () => {
  it('every rule in src/seat-dots.css is under <html data-seat-dots>, and it only touches the empty seat (never a ball)', () => {
    const css = readFileSync(new URL('../src/seat-dots.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = css.split('}').map((r) => r.split('{')[0].trim()).filter((sel) => sel && !sel.startsWith('@'));
    for (const sel of rules) for (const part of sel.split(',')) expect(part.trim(), part).toMatch(/^html\[data-seat-dots\]/);
    expect(css).not.toMatch(/\.ball/);
    const ui = readFileSync(new URL('../src/ui.tsx', import.meta.url), 'utf8');
    // One empty-seat component, used by SpotDots.
    expect(ui.match(/className="dot"/g)).toHaveLength(1);
    expect(ui).toContain('<EmptySeat key={i} />');
  });
});
