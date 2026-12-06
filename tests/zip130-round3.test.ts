// Zip 130 (🎾130.overachiever), round 3: the pieces Alex sees, drawn the way the app draws them.
//   - Edit awards: "Share it" only on a tie (the tied names under it), between the players and "Nobody".
//   - The secondary reveal and the later Standings: the name only, never money.
//   - The winner's prize cards: the Overachiever's credit is one more card, last in the stack.
//   - The timeline: the moment starts after the board, the X waits for it; the longer hold only for a night that has one.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// The components are .tsx (the tests' own tsconfig has no JSX setting; vitest compiles them), as tests/court-display.test.ts does.
// @ts-ignore
import { OverachieverPick } from '../src/pages/admin/OverachieverList';
// @ts-ignore
import { OverReveal, OverStatic } from '../src/tournament/OverLine';
import { prizeKinds, prizeWords } from '../shared/prizeReveal';
import { overAvgWords } from '../shared/overachiever';
import type { CongratsView } from '../shared/tournament';
import { REVEAL_HOLD_MS, REVEAL_OVER_HOLD_MS, revealHolding, revealPlan, revealTimes } from '../shared/reveal';

const rows = [
  { key: 'v', name: 'Vic', avg: 2.2, games: 6, top: true as const },
  { key: 'w', name: 'Wren', avg: 2.2, games: 6, top: true as const },
  { key: 'a', name: 'Alex', avg: 1, games: 6, org: true as const },
];

describe('Edit awards: Share it on a tie', () => {
  it('a tie: every player, then Share it with the tied names, then Nobody; Share it ticked', () => {
    const html = renderToStaticMarkup(createElement(OverachieverPick, { rows, value: 'share', onChange: () => undefined, share: 'Vic and Wren' }));
    const order = [...html.matchAll(/data-ol-row="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['Vic', 'Wren', 'Alex', 'Share it', 'Nobody']);
    expect(html).toContain('Vic and Wren');
    expect(html).toMatch(/<input(?=[^>]*value="share")(?=[^>]*checked="")[^>]*data-ol-pick="Share it"/);
  });
  it('no tie: no Share it', () => {
    const html = renderToStaticMarkup(createElement(OverachieverPick, { rows: rows.slice(0, 1), value: 'v', onChange: () => undefined }));
    expect(html).not.toContain('Share it');
  });
});

describe('the secondary reveal: the name only', () => {
  it('the moment and the later Standings carry the name (and YOU on the winner), never money', () => {
    for (const el of [OverReveal, OverStatic]) {
      const html = renderToStaticMarkup(createElement(el, { o: { names: 'Vic', mine: true, people: [{ name: 'Vic', avg: 3.4, mine: true }] } }));
      expect(html).toContain('Vic');
      expect(html).toContain('YOU');
      expect(html).not.toMatch(/\$\d|credit/i);
    }
    expect(renderToStaticMarkup(createElement(OverReveal, { o: { names: 'Vic', people: [{ name: 'Vic', avg: 3.4 }] } }))).toContain('And the Overachiever is...');
  });
});

describe('round 4: the points above expected on the Overachiever row', () => {
  it('one decimal, always signed', () => {
    expect(overAvgWords(3.4)).toBe('+3.4');
    expect(overAvgWords(3)).toBe('+3.0');
    expect(overAvgWords(12.25)).toBe('+12.3');
  });
  it('the moment: the pill is on the row inside the hidden block (display none, the row content at opacity 0) until the clock shows it', () => {
    const html = renderToStaticMarkup(createElement(OverReveal, { o: { names: 'Vic', people: [{ name: 'Vic', avg: 3.4 }] } }));
    expect(html).toMatch(/^<div class="tc-rv-over" data-tc-over-reveal="true" style="display:none">/);
    expect(html).toMatch(/<span class="tc-rv-in" style="opacity:0"><span class="tc-rv-name">Vic<\/span><span class="tc-rv-pts tc-rv-over-pts" data-tc-over-avg="true">\+3\.4 \/ game<\/span><\/span>/);
    expect(html).not.toMatch(/\$\d|credit/i);
  });
  it('round 5: a winner at 0 or below: the row and the name, no pill', () => {
    for (const el of [OverReveal, OverStatic]) {
      const html = renderToStaticMarkup(createElement(el, { o: { names: 'Vic and Wren', people: [{ name: 'Vic', avg: 1.2 }, { name: 'Wren' }] } }));
      expect(html.match(/data-tc-over="/g)?.length).toBe(2);
      expect(html.match(/data-tc-over-avg/g)?.length).toBe(1);
      expect(html).toMatch(/data-tc-over="Wren"[^]*?<span class="tc-rv-name">Wren<\/span><\/span><\/li>/);
    }
  });
  it('a shared award: one row per winner, each with their own number; the later Standings the same', () => {
    const o = { names: 'Vic and Wren', mine: true as const, people: [{ name: 'Vic', avg: 2.5 }, { name: 'Wren', avg: 2.5, mine: true as const }] };
    for (const el of [OverReveal, OverStatic]) {
      const html = renderToStaticMarkup(createElement(el, { o }));
      expect(html.match(/data-tc-over="/g)?.length).toBe(2);
      expect(html.match(/\+2\.5 \/ game/g)?.length).toBe(2);
      expect(html).toMatch(/data-tc-over="Wren".*YOU/);
    }
  });
});

describe('the winner’s prize cards', () => {
  const base: CongratsView = { key: 'k', tournamentId: 't', title: '', sub: '', award: 'champion', format: 'americano', tournament: 'The Cold Open', creditCents: 1400, medal: true, medalCounted: true };
  it('1st place too: medal, credit, Overachiever (prize 3 of 3)', () => expect(prizeKinds({ ...base, overCents: 700 })).toEqual(['medal', 'credit', 'over']));
  it('2nd place too: credit, Overachiever', () => expect(prizeKinds({ ...base, award: 'second', medal: false, creditCents: 700, overCents: 700 })).toEqual(['credit', 'over']));
  it('only the award: one card, its own words', () => {
    const c = { ...base, award: 'over' as const, medal: false, medalCounted: false, creditCents: 0, overCents: 700 };
    expect(prizeKinds(c)).toEqual(['over']);
    expect(prizeWords(c)).toEqual({ kicker: 'The Cold Open overachiever', title: 'Congrats, Overachiever!' });
  });
  it('no award: no Overachiever card', () => expect(prizeKinds(base)).toEqual(['medal', 'credit']));
});

describe('the timeline', () => {
  it('the moment comes after the board is complete; the X waits for the name', () => {
    for (const n of [4, 10, 16]) {
      const t = revealTimes(n, true);
      const p = revealPlan(n);
      expect(t.over!.ask).toBeGreaterThan(p.end);
      expect(t.over!.at).toBeGreaterThan(t.over!.ask);
      expect(t.x).toBeGreaterThan(t.over!.land);
      expect(revealTimes(n, false)).toMatchObject({ x: p.x, end: p.end, over: null });
    }
  });
  it('the longer hold only for a night with an Overachiever, and it covers the longest moment', () => {
    expect(REVEAL_OVER_HOLD_MS).toBeGreaterThan(REVEAL_HOLD_MS);
    expect(REVEAL_OVER_HOLD_MS).toBeGreaterThanOrEqual(3000 + revealTimes(16, true).end * 1000);
    const tap = '2026-12-04T17:00:00.000Z';
    const mid = Date.parse(tap) + REVEAL_HOLD_MS + 1000;
    expect(revealHolding(tap, mid)).toBe(false);
    expect(revealHolding(tap, mid, true)).toBe(true);
  });
});
