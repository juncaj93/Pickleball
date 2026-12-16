/* Zip 107 (🎾107.polish): thin week lines inside LATER on the player's Home, and the organizer's Money button "+$42 · all paid".
 *
 *   node e2e/zip107.cjs                  (ZIP107_ONLY=A,B runs some)
 *
 * The preview's calm world on a local server, the clock on Sat Nov 28, 2026, noon Eastern (inside the Christmas window).
 *   A   zip107_weeks, View as Vic, More games open: The Cold Open's slim row first under LATER, lines only where the Monday week changes inside
 *       LATER, never in THIS WEEK / NEXT WEEK, never at the ends, never two in a row; the canceled game counts as a row; the line is 1 px,
 *       8 px more room above and below, 14 px in from each side, aria-hidden, a separator, not tappable.
 *   B   My games (mine only): the lines follow the rows that show.
 *   C   320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 %, Christmas off and on: the same lines, never wider than the screen,
 *       the candy cane LATER heading as before, no errors.
 *   D   Admin Money: all paid ("+$42 · all paid", green; ONE block "All 10 paid", Prizes "Not set", You keep +$42), one unpaid and an 11th
 *       joins ("+$42 if all pay", both blocks). Admin Home asks for nothing new (only the dashboard).
 * Screenshots: .data/zip107-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip107-shots');
const ONLY = process.env.ZIP107_ONLY || '';
const NOW = Date.parse('2026-11-28T17:00:00.000Z'); // Sat Nov 28, 12:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((x) => name.split(' ')[0] === x)) return;
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

/** The list in order: 'h:Later' headings, 'row' (the tournament), 'game:<iso>', 'line'; plus the lines' boxes and the gaps around them. */
function listFacts(page) {
  return page.evaluate(() => {
    const list = document.querySelector('.schedule:not([data-saved-copy])');
    const els = [...list.children].filter((el) => el.matches('.week-break:not(.filter-only), .sched, .tw-row, .week-line'));
    const items = els.map((el) =>
      el.classList.contains('week-line')
        ? 'line'
        : el.classList.contains('week-break')
          ? `h:${el.querySelector('h3')?.textContent ?? ''}`
          : el.classList.contains('tw-row')
            ? 'row'
            : `game${el.classList.contains('off') ? '-x' : ''}`,
    );
    const lineBoxes = els
      .map((el, i) => ({ el, i }))
      .filter((x) => x.el.classList.contains('week-line'))
      .map(({ el, i }) => {
        const r = el.getBoundingClientRect();
        const up = els[i - 1].getBoundingClientRect();
        const down = els[i + 1] ? els[i + 1].getBoundingClientRect() : null;
        const lr = list.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          h: r.height,
          left: Math.round(r.left - lr.left),
          right: Math.round(lr.right - r.right),
          above: Math.round(r.top - up.bottom),
          below: down ? Math.round(down.top - r.bottom) : null,
          hidden: el.getAttribute('aria-hidden'),
          role: el.getAttribute('role'),
          events: cs.pointerEvents,
          color: cs.backgroundColor,
          text: el.textContent,
        };
      });
    const later = document.querySelector('.schedule > .week-break.tier-later');
    const cane = later ? getComputedStyle(later, '::after').backgroundImage : null;
    return { items, lineBoxes, cane, skin: document.documentElement.getAttribute('data-skin') };
  });
}

/** The rule: a line only between two LATER rows; never first or last; never two in a row; never next to a heading. */
function badLines(items) {
  const out = [];
  const laterAt = items.indexOf('h:Later');
  items.forEach((x, i) => {
    if (x !== 'line') return;
    if (laterAt < 0 || i < laterAt) out.push(`line at ${i} before LATER`);
    if (i === laterAt + 1) out.push('line right under LATER');
    if (i === items.length - 1) out.push('line at the end');
    if (items[i - 1] === 'line' || items[i - 1].startsWith('h:') || (items[i + 1] && items[i + 1].startsWith('h:'))) out.push(`line next to ${items[i - 1]} / ${items[i + 1]}`);
  });
  return out;
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip107', port: Number(process.env.E2E_PORT) || 5507 });
  try {
    await b.setClock(NOW);
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'all' });
    const themeSet = async (page, on) => {
      const logo = page.locator('button.skin-logo');
      await logo.waitFor({ timeout: 15000 });
      if (((await page.evaluate(() => document.documentElement.getAttribute('data-skin'))) === 'christmas') !== on) await logo.click();
      await page.waitForTimeout(500);
    };
    const openLater = async (page) => {
      const t = page.locator('[data-later-toggle]');
      if ((await t.count()) && (await t.getAttribute('aria-expanded')) !== 'true') await t.click();
      await page.waitForTimeout(500);
    };
    /** The weeks of the games on Vic's list, from the API (the same weeks as the screen). */
    const vicWeeks = async (mine) => {
      const vic = await b.phone('Vic');
      const g = await vic.group();
      await vic.ctx.close();
      return g;
    };

    await b.stage('zip107_weeks');
    let expectLines = -1;
    {
      // The weeks from the API (Vic's whole list): one line per change of Monday week inside LATER.
      const g = await vicWeeks();
      const DAY = 86_400_000;
      const weekOf = (iso) => {
        const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(new Date(iso));
        const v = (t) => p.find((x) => x.type === t).value;
        const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(v('weekday'));
        return Date.UTC(Number(v('year')), Number(v('month')) - 1, Number(v('day'))) / DAY - wd;
      };
      const nowWeek = weekOf(new Date(NOW).toISOString());
      const later = g.sessions.filter((s) => weekOf(s.startsAt) - nowWeek >= 14).map((s) => s.startsAt);
      // Zip 162: no tournament row in a player's list any more, so the tournament's week makes no line of its own.
      expectLines = new Set(later.map(weekOf)).size - 1;
    }
    await check('A LATER over 3+ weeks: no tournament row (Zip 162), lines only where the week changes, never at the ends', async () => {
      const { page, ctx, errors } = await b.playerPage('Vic', { width: 390 });
      await themeSet(page, false);
      await openLater(page);
      const f = await listFacts(page);
      await page.screenshot({ path: path.join(SHOTS, 'A-390-light.png'), fullPage: true });
      const at = f.items.indexOf('h:Later');
      assert(at >= 0 && !f.items.includes('row') && f.items[at + 1].startsWith('game'), `a game first under LATER, no tournament row: ${f.items}`);
      assert(!f.items.slice(0, at).includes('line'), `no line in THIS WEEK / NEXT WEEK: ${f.items}`);
      const lines = f.items.filter((x) => x === 'line').length;
      assert(lines >= 2, `3+ weeks under LATER means 2+ lines: ${f.items}`);
      assert(f.items.some((x) => x === 'game-x'), `a canceled game in LATER: ${f.items}`);
      const bad = badLines(f.items);
      assert(bad.length === 0, `${bad.join('; ')}: ${f.items}`);
      for (const l of f.lineBoxes) {
        assert(l.h === 1 && l.left === 14 && l.right === 14, `1 px, 14 px in: ${JSON.stringify(l)}`);
        assert(l.above === 18 && l.below === 18, `8 px more room than the 10 px gap, above and below: ${JSON.stringify(l)}`);
        assert(l.hidden === 'true' && l.role === 'separator' && l.events === 'none' && l.text === '', JSON.stringify(l));
      }
      assert(lines === expectLines, `${lines} lines, want ${expectLines}`);
      assert(errors.length === 0, errors.join('; '));
      await ctx.close();
    });

    await check('B My games: the lines follow the rows that show', async () => {
      const { page, ctx, errors } = await b.playerPage('Vic', { width: 390 });
      await page.locator('.filter-toggle').first().click();
      await page.waitForTimeout(600);
      await openLater(page);
      const f = await listFacts(page);
      await page.screenshot({ path: path.join(SHOTS, 'B-mine-390.png'), fullPage: true });
      const games = f.items.slice(f.items.indexOf('h:Later')).filter((x) => x.startsWith('game')).length;
      assert(games >= 3, `Vic's 3 LATER games: ${f.items}`);
      const bad = badLines(f.items);
      assert(bad.length === 0, `${bad.join('; ')}: ${f.items}`);
      assert(f.items.filter((x) => x === 'line').length >= 2, `a line between each of Vic's weeks: ${f.items}`);
      await page.locator('.filter-toggle').first().click();
      await page.waitForTimeout(300);
      assert(errors.length === 0, errors.join('; '));
      await ctx.close();
    });

    await check('C sizes, light and dark, text sizes, Christmas off and on', async () => {
      const bad = [];
      for (const scheme of ['light', 'dark']) {
        for (const width of [320, 375, 390, 420, 440]) {
          const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme });
          await openLater(page);
          for (const theme of [false, true]) {
            await themeSet(page, theme);
            for (const size of ['100%', '125%', '150%']) {
              await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
              await page.waitForTimeout(250);
              const f = await listFacts(page);
              const tag = `${scheme} ${width} ${size} christmas ${theme ? 'on' : 'off'}`;
              const n = f.items.filter((x) => x === 'line').length;
              if (n !== expectLines) bad.push(`${tag}: ${n} lines (want ${expectLines})`);
              const b2 = badLines(f.items);
              if (b2.length) bad.push(`${tag}: ${b2.join('; ')}`);
              for (const l of f.lineBoxes) if (l.h !== 1 || l.left !== 14 || l.right !== 14) bad.push(`${tag}: line ${JSON.stringify(l)}`);
              if (theme && !(f.cane || '').includes('repeating-linear-gradient')) bad.push(`${tag}: the candy cane LATER heading is gone`);
              const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
              if (w[0] > w[1]) bad.push(`${tag}: page ${w[0]} on ${w[1]}`);
              if (width === 320 || width === 440 || (width === 390 && size === '100%')) {
                const later = page.locator('.schedule > .week-break.tier-later');
                await later.scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(SHOTS, `C-${width}-${scheme}-${theme ? 'xmas' : 'plain'}-${size.replace('%', '')}.png`) });
              }
            }
          }
          await page.evaluate(() => (document.documentElement.style.fontSize = ''));
          await themeSet(page, false);
          if (errors.length) bad.push(`${scheme} ${width}: ${errors.join('; ')}`);
          await ctx.close();
        }
      }
      assert(bad.length === 0, bad.join('\n'));
    });

    await check('D Money: all paid, one unpaid, an 11th joins (button and sheet); admin Home asks for nothing new', async () => {
      const cases = [
        { stage: 'zip107_all_paid', sub: '+$42 · all paid', one: true },
        { stage: 'zip107_one_unpaid', sub: '+$42 if all pay', one: false },
        { stage: 'zip107_eleventh', sub: '+$42 if all pay', one: false },
      ];
      for (const c of cases) {
        await b.stage(c.stage);
        for (const scheme of ['light', 'dark']) {
          const trips = [];
          const p = await b.newPage({ organizer: true, scheme, width: 390 });
          p.page.on('request', (r) => {
            if (r.url().includes('/api/')) trips.push(r.url().replace(b.BASE, ''));
          });
          await p.page.goto(`${b.BASE}/admin`);
          const toggle = p.page.locator('[data-tm-home-toggle]');
          await toggle.waitFor({ timeout: 30000 });
          await p.page.waitForTimeout(1500);
          const loadTrips = trips.length;
          await toggle.click();
          const btn = p.page.locator('[data-tm86-money]');
          await btn.waitFor({ timeout: 10000 });
          await p.page.waitForTimeout(300);
          const sub = p.page.locator('[data-tm86-money] .tm86-btn-sub');
          const words = (await sub.innerText()).replace(/\s+/g, ' ').trim();
          assert(words === c.sub, `${c.stage}: ${words}`);
          const green = await sub.evaluate((el) => el.className.includes('tm87-sub-green'));
          assert(green, `${c.stage}: green`);
          await btn.click();
          const sheet = p.page.locator('[data-tm86-money-sheet]');
          await sheet.waitFor({ timeout: 10000 });
          await p.page.waitForTimeout(400);
          const heads = await sheet.locator('.tm86-mhead').allInnerTexts();
          const text = (await sheet.innerText()).replace(/\s+/g, ' ');
          if (c.one) {
            assert(heads.length === 1 && heads[0].trim().toLowerCase() === 'all 10 paid', `one block: ${heads}`);
            assert(/9 tickets paid/.test(text) && /Courts/.test(text) && /Prizes Not set/.test(text) && /You keep \+\$42/.test(text), text);
            assert(!/If all/.test(text) && !/So far/.test(text), text);
          } else {
            assert(heads.length === 2 && heads[0].trim().toLowerCase() === 'right now' && /^if all \d+ pay$/i.test(heads[1].trim()), `both blocks: ${heads}`);
            assert(/So far/.test(text) && /You keep/.test(text), text);
          }
          await p.page.screenshot({ path: path.join(SHOTS, `D-${c.stage}-${scheme}.png`) });
          if (c.stage === 'zip107_all_paid' && scheme === 'light') {
            const apis = trips.slice(0, loadTrips).filter((u) => !u.startsWith('/api/status'));
            console.log(`    admin load trips: ${apis.length} (${apis.join(', ')})`);
            // The database trips (4 on load, 2 on the 5 second check) are counted on the server by tests/zip95-level-check.test.ts; here: the
            // screen asks for nothing new (the dashboard only), so "all paid" costs no trip.
            assert(apis.length > 0 && apis.every((u) => u.startsWith('/api/admin/dashboard')), `only the dashboard: ${apis.join(', ')}`);
          }
          await b.noWider(p.page, c.stage);
          assert(p.errors.length === 0, p.errors.join('; '));
          await p.ctx.close();
        }
      }
    });
  } finally {
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'off' }).catch(() => {});
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
