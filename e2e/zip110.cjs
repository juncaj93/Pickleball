/* RETIRED by Zip 111 (e2e/zip111.cjs; Zip 145 then made player tomorrow tiles say TMRW, see e2e/zip145.cjs): every badge now sits centered on the corner and player tiles never said TOMORROW, so the checks below
 * (the -17 push on a day word tile, a TOMORROW card) describe the old look. Not in the suite (e2e/suite.cjs).
 *
 * Zip 110 (🎾110.check fix): the green "You're in" check on THIS WEEK cards sits centered on the date tile's top right corner when the tile has
 * no day word, and still clears TODAY / TONIGHT / TOMORROW when it has one.
 *
 *   node e2e/zip110.cjs                 (ZIP110_BEFORE=1: pictures only, no checks, into .data/zip110-before; for main's look)
 *
 * The preview's calm world on a local server, the clock on Mon Nov 30, 2026, 10:00 AM Eastern (inside the Christmas window), stage
 * "110: this week cards", View as Rowan.
 *   A   Game day card ON and OFF x 320 / 375 / 390 / 420 / 440 x light and dark x Christmas on and off x text 100 / 125 / 150 %:
 *       four joined THIS WEEK cards (TODAY, TONIGHT, TOMORROW or TOM, none) and one not joined (no check). No word: the badge's center on
 *       the tile's corner (within 1 px), like NEXT WEEK's. A word: the badge never touches the word's letters. The badge is drawn on top
 *       (nothing over it, never cut), 26 px; the page is never wider than the screen; no script errors.
 *   B   Tonight glow OFF, Game day card ON (the old TONIGHT strip): the plain card centered, the TONIGHT card as before (-17).
 *   C   The held saved copy (the screen drawn at once while the fresh answer is on its way): the same places.
 * Screenshots: .data/zip110-shots (or .data/zip110-before), not in git.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const BEFORE = process.env.ZIP110_BEFORE === '1';
const SHOTS = path.join(ROOT, '.data', BEFORE ? 'zip110-before' : 'zip110-shots');
const NOW = Date.parse('2026-11-30T15:00:00.000Z'); // Mon Nov 30, 10:00 AM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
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

/** Every card with a date tile in a list: its tier, the word on the tile, and where the badge sits against the tile's corner and the word. */
function cardFacts(page, saved = false) {
  return page.evaluate((saved) => {
    const list = document.querySelector(saved ? '.schedule[data-saved-copy]' : '.schedule:not([data-saved-copy])');
    if (!list) return null;
    return [...list.querySelectorAll(':scope > .sched')].map((card) => {
      const tile = card.querySelector('.tile-wrap > .tile');
      const badge = card.querySelector('.tile-wrap > .tile-check');
      const tag = tile && tile.querySelector('.tonight-tag');
      let word = '';
      let wordBox = null;
      if (tag) {
        const shown = [...tag.querySelectorAll('span')].find((s) => getComputedStyle(s).display !== 'none') || tag;
        word = shown.textContent.trim();
        const r = document.createRange();
        r.selectNodeContents(shown);
        const b = r.getBoundingClientRect();
        wordBox = { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      }
      if (badge) badge.scrollIntoView({ block: 'center' });
      if (tag) {
        const shown = [...tag.querySelectorAll('span')].find((s) => getComputedStyle(s).display !== 'none') || tag;
        const r = document.createRange();
        r.selectNodeContents(shown);
        const wb = r.getBoundingClientRect();
        wordBox = { left: wb.left, right: wb.right, top: wb.top, bottom: wb.bottom };
      }
      if (!tile) return { tier: card.dataset.tier, word: '', badge: null };
      const t = tile.getBoundingClientRect();
      const out = { tier: card.dataset.tier, word, tileRight: t.right, tileTop: t.top, badge: null };
      if (badge) {
        // On screen first: elementFromPoint only sees what is in the window (the list is taller at 150 % text).
        badge.scrollIntoView({ block: 'center' });
        const b = badge.getBoundingClientRect();
        const cx = b.left + b.width / 2;
        const cy = b.top + b.height / 2;
        const hit = document.elementFromPoint(Math.min(cx, innerWidth - 1), Math.max(cy, 0));
        // Five points inside the round badge (its center and 8 px toward each side): each one must land on the badge itself.
        const onTop = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].every(([x, y]) => {
          const e = document.elementFromPoint(cx + x, cy + y);
          return !e || badge.contains(e);
        });
        out.badge = {
          dx: +(cx - t.right).toFixed(2),
          dy: +(cy - t.top).toFixed(2),
          size: +b.width.toFixed(1),
          onTop: onTop && !!hit && badge.contains(hit),
          inside: b.left >= 0 && b.right <= innerWidth,
          // The round badge against the word's box: the nearest point of the box is at least the badge's radius from its center.
          clearOfWord: !wordBox || Math.hypot(Math.max(wordBox.left - cx, 0, cx - wordBox.right), Math.max(wordBox.top - cy, 0, cy - wordBox.bottom)) >= b.width / 2,
          covers: [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].map(([x, y]) => {
            const e = document.elementFromPoint(cx + x, cy + y);
            return !e || badge.contains(e) ? '' : `${e.tagName}.${e.className}`;
          }).filter(Boolean).join(' '),
          gap: wordBox ? +Math.max(b.left - wordBox.right, wordBox.top - b.bottom).toFixed(1) : null,
        };
      }
      return out;
    });
  }, saved);
}

function judge(facts, tag, saved = false) {
  assert(facts, `${tag}: no list`);
  const thisWeek = facts.filter((f) => f.tier === 'this');
  const joined = thisWeek.filter((f) => f.badge);
  const words = joined.map((f) => f.word || '-').sort().join(',');
  assert(joined.length >= 4, `${tag}: 4 joined THIS WEEK cards, saw ${joined.length}`);
  for (const w of ['TODAY', 'TONIGHT']) assert(joined.some((f) => f.word === w), `${tag}: a ${w} card (${words})`);
  assert(joined.some((f) => f.word === 'TOMORROW' || f.word === 'TOM'), `${tag}: a TOMORROW card (${words})`);
  assert(joined.some((f) => !f.word), `${tag}: a plain joined card (${words})`);
  assert(thisWeek.some((f) => !f.badge), `${tag}: a THIS WEEK card not joined`);
  for (const f of joined) {
    const b = f.badge;
    assert(b.size === 26, `${tag} ${f.word || 'plain'}: badge ${b.size} px`);
    assert(saved || b.onTop, `${tag} ${f.word || 'plain'}: something covers the badge (${b.covers})`);
    assert(b.inside, `${tag} ${f.word || 'plain'}: the badge is cut by the screen edge`);
    if (f.word) {
      assert(b.clearOfWord, `${tag} ${f.word}: the badge touches the word (gap ${b.gap})`);
      assert(b.dx > 2 && b.dy < -2, `${tag} ${f.word}: the badge should stay pushed out (dx ${b.dx}, dy ${b.dy})`);
    } else {
      assert(Math.abs(b.dx) <= 1 && Math.abs(b.dy) <= 1, `${tag} plain: the badge's center is off the corner (dx ${b.dx}, dy ${b.dy})`);
    }
  }
  for (const f of facts.filter((x) => x.tier === 'next' && x.badge)) {
    assert(Math.abs(f.badge.dx) <= 1 && Math.abs(f.badge.dy) <= 1, `${tag} NEXT WEEK moved (dx ${f.badge.dx}, dy ${f.badge.dy})`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip110', port: Number(process.env.E2E_PORT) || 5510, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  const log = [];
  try {
    await b.setClock(NOW);
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'all' });
    await b.call('PUT', '/api/admin/tonight-glow-switch', { on: true });
    await b.stage('zip110_this_week');
    const themeSet = async (page, on) => {
      const logo = page.locator('button.skin-logo');
      await logo.waitFor({ timeout: 15000 });
      if (((await page.evaluate(() => document.documentElement.getAttribute('data-skin'))) === 'christmas') !== on) await logo.click();
      await page.waitForTimeout(400);
    };

    await check('A this week cards: every width, light and dark, Christmas on and off, text 100 / 125 / 150 %, Game day card on and off', async () => {
      for (const gd of [true, false]) {
        await b.call('PUT', '/api/admin/game-day-card-switch', { on: gd });
        for (const width of [320, 375, 390, 420, 440]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await b.playerPage('Rowan', { width, scheme, height: 1400 });
            const gdOn = await page.evaluate(() => document.documentElement.hasAttribute('data-game-day'));
            assert(gdOn === gd, `Game day card ${gd ? 'on' : 'off'} but the page says ${gdOn}`);
            for (const xmas of [false, true]) {
              await themeSet(page, xmas);
              for (const size of ['100%', '125%', '150%']) {
                await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
                await page.waitForTimeout(150);
                const tag = `gd ${gd ? 'on' : 'off'} ${width} ${scheme} ${xmas ? 'xmas' : 'plain'} ${size}`;
                const facts = await cardFacts(page);
                log.push({ tag, cards: facts.filter((f) => f.badge && (f.tier === 'this' || f.tier === 'next')).map((f) => `${f.tier}:${f.word || 'plain'} ${f.badge.dx},${f.badge.dy}${f.word ? ` gap ${f.badge.gap}` : ''}`) });
                if (size === '100%' || width === 390) {
                  const first = page.locator('.schedule:not([data-saved-copy]) > .sched.tier-this').first();
                  await first.scrollIntoViewIfNeeded();
                  await page.screenshot({ path: path.join(SHOTS, `A-gd${gd ? 'on' : 'off'}-${width}-${scheme}-${xmas ? 'xmas' : 'plain'}-${size.replace('%', '')}.png`), fullPage: true });
                }
                if (!BEFORE) {
                  judge(facts, tag);
                  await b.noWider(page, tag);
                }
              }
              await page.evaluate(() => (document.documentElement.style.fontSize = ''));
            }
            assert(errors.length === 0, `script errors: ${errors.join(' | ')}`);
            await ctx.close();
          }
        }
      }
    });

    await check('B Tonight glow off, Game day card on: the old TONIGHT strip', async () => {
      await b.call('PUT', '/api/admin/game-day-card-switch', { on: true });
      await b.call('PUT', '/api/admin/tonight-glow-switch', { on: false });
      try {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx } = await b.playerPage('Rowan', { width: 390, scheme, height: 1400 });
          const facts = await cardFacts(page);
          await page.screenshot({ path: path.join(SHOTS, `B-glowoff-390-${scheme}.png`), fullPage: true });
          const joined = facts.filter((f) => f.tier === 'this' && f.badge);
          log.push({ tag: `glow off ${scheme}`, cards: joined.map((f) => `${f.word || 'plain'} ${f.badge.dx},${f.badge.dy}`) });
          if (!BEFORE) {
            const plain = joined.filter((f) => !f.word);
            assert(plain.length >= 2, `plain joined cards: ${plain.length}`);
            for (const f of plain) assert(Math.abs(f.badge.dx) <= 1 && Math.abs(f.badge.dy) <= 1, `plain off the corner (dx ${f.badge.dx}, dy ${f.badge.dy})`);
            const strip = joined.filter((f) => f.word);
            assert(strip.length >= 1, 'a card with the TONIGHT strip');
            for (const f of strip) assert(f.badge.dx > 2 && f.badge.dy < -2 && f.badge.clearOfWord, `strip card (dx ${f.badge.dx}, dy ${f.badge.dy})`);
          }
          await ctx.close();
        }
      } finally {
        await b.call('PUT', '/api/admin/tonight-glow-switch', { on: true });
      }
    });

    await check('C the held saved copy: the same places', async () => {
      const { page, ctx } = await b.pickedPage('Rowan', { width: 390, height: 1400 });
      await page.waitForTimeout(1500);
      await page.route('**/api/group**', async (route) => {
        await new Promise((r) => setTimeout(r, 6000));
        await route.continue().catch(() => {});
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      const saved = await page.waitForSelector('.schedule[data-saved-copy] .sched', { timeout: 5000 }).then(() => true, () => false);
      if (!saved) await ctx.close();
      assert(saved, 'no held saved copy was drawn while the fresh answer waited');
      const facts = await cardFacts(page, true);
      await page.screenshot({ path: path.join(SHOTS, 'C-saved-copy-390.png'), fullPage: true });
      log.push({ tag: 'saved copy', cards: facts.filter((f) => f.badge).map((f) => `${f.tier}:${f.word || 'plain'} ${f.badge.dx},${f.badge.dy}`) });
      // The held copy takes no taps (pointer-events off), so elementFromPoint looks through it: the places are what count there.
      if (!BEFORE) judge(facts, 'saved copy', true);
      await ctx.close();
    });
  } finally {
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'off' }).catch(() => {});
    await b.close();
  }
  const pick = log.filter((l) => /^gd (on|off) 390 (light|dark) (xmas|plain) 100%$|glow off|saved copy/.test(l.tag));
  for (const l of pick) console.log(`    ${l.tag}: ${l.cards.join(' | ')}`);
  console.log(`\nzip110${BEFORE ? ' (before, pictures only)' : ''}: ${passed} passed, ${failed} failed. Shots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
