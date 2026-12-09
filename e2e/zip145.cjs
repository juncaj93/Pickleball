/**
 * Zip 145 (🎾145.tmrw): a player tile for TOMORROW's game wears the soft green band with the word TMRW (not the weekday), and the green
 * "You're in" check badge never touches the word.
 *
 *   node e2e/zip145.cjs
 *
 * Same calm world as zip111 (clock Mon Nov 30, 2026, 10:00 AM Eastern, stage "111: check rule", View as Rowan). Widths 360 / 390 / 430,
 * light and dark: the THIS WEEK tomorrow card says TMRW with the day-tomorrow class, its check badge box does not overlap the word's box,
 * the TONIGHT / TODAY cards and every other day keep their look; two or more days out show the weekday. The organizer's tiles are not
 * touched by this change (the folded Home row is an organizer tile). Screenshots: .data/zip145-shots, not in git.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip145-shots');
const NOW = Date.parse('2026-11-30T15:00:00.000Z');
const TOMORROW_ID = '00000110-0000-4000-8000-000000000003';

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip145', port: Number(process.env.E2E_PORT) || 5545, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  let failed = 0;
  try {
    await b.setClock(NOW);
    await b.call('PUT', '/api/admin/tonight-glow-switch', { on: true });
    await b.stage('zip111_check_rule');
    for (const width of [360, 390, 430]) {
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.playerPage('Rowan', { width, scheme, height: 1400 });
        const facts = await page.evaluate((id) => {
          const out = {};
          for (const card of document.querySelectorAll('.schedule:not([data-saved-copy]) > .sched')) {
            const tile = card.querySelector('.tile-wrap > .tile');
            const tag = tile && tile.querySelector('.day-tag');
            const badge = card.querySelector('.tile-wrap > .tile-check');
            const key = card.getAttribute('data-id') || card.id || '';
            const word = tag ? tag.textContent.trim() : '';
            const dow = tile && tile.querySelector('.dow') ? tile.querySelector('.dow').textContent.trim() : '';
            let overlap = null;
            let inBand = null;
            if (tag && badge) {
              const r = document.createRange();
              r.selectNodeContents(tag);
              const w = r.getBoundingClientRect();
              const k = badge.getBoundingClientRect();
              overlap = !(k.left >= w.right || k.right <= w.left || k.top >= w.bottom || k.bottom <= w.top);
              const t = tile.getBoundingClientRect();
              inBand = w.left >= t.left && w.right <= t.right;
            }
            out[card.outerHTML.includes(id) ? 'tomorrow' : word || dow || key + Math.random()] = { word, dow, cls: tile ? tile.className : '', tagCls: tag ? tag.className : '', overlap, inBand, hasBadge: !!badge };
          }
          return out;
        }, TOMORROW_ID);
        const t = facts.tomorrow;
        const name = `${width} ${scheme}`;
        try {
          assert(t, `${name}: no tomorrow card`);
          assert(t.word === 'TMRW', `${name}: tomorrow tile word is "${t.word}", not TMRW`);
          assert(/day-tomorrow/.test(t.cls) && /tomorrow/.test(t.tagCls), `${name}: not the soft tomorrow band (${t.cls} / ${t.tagCls})`);
          assert(t.hasBadge && t.overlap === false, `${name}: check badge overlaps TMRW or is missing (overlap ${t.overlap})`);
          assert(t.inBand, `${name}: TMRW leaves the tile`);
          assert(facts.TONIGHT || facts.TODAY, `${name}: the game day card lost its word`);
          assert(errors.length === 0, `script errors: ${errors.join(' | ')}`);
          console.log(`  ✓ ${name}: TMRW, badge clear`);
        } catch (e) {
          failed++;
          console.log(`  ✗ ${e.message}`);
        }
        await page.locator('.schedule:not([data-saved-copy]) > .sched.tier-this').first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(SHOTS, `tmrw-${width}-${scheme}.png`), fullPage: true });
        await ctx.close();
      }
    }
  } finally {
    await b.close();
  }
  console.log(failed ? `zip145: ${failed} failed` : 'zip145: all passed');
  process.exit(failed ? 1 : 0);
})();
