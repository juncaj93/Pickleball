/* Zip 153: the Pairs sheet shares class names (pr-head, pr-row, pr-card) with the Players list; its look must not change.
 *   node e2e/zip153-pairs.cjs   -> .data/zip153-pairs-shots/<tag>-<scheme>.png and a JSON of the sheet's computed sizes (PAIRS_TAG names the run) */
const path = require('node:path');
const { mkdirSync, writeFileSync } = require('node:fs');
const { boot, ROOT } = require('./zip74-boot.cjs');
const NOW = Date.parse('2026-11-30T14:00:00.000Z');
(async () => {
  const dir = path.join(ROOT, '.data', 'zip153-pairs-shots');
  mkdirSync(dir, { recursive: true });
  const tag = process.env.PAIRS_TAG || 'run';
  const b = await boot({ name: 'zip153p', port: Number(process.env.E2E_PORT) || 5454, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  const out = {};
  try {
    await b.setClock(NOW);
    await b.stage('zip115_tickets');
    for (const scheme of ['light', 'dark']) {
      const { page, ctx } = await b.adminHome({ scheme, dsf: 1 });
      await page.locator('[data-tm-home-toggle]').first().click();
      await page.waitForTimeout(400);
      await page.locator('[data-pr-open]').first().click();
      await page.locator('[data-pr-row]').first().waitFor();
      await page.waitForTimeout(500);
      out[scheme] = await page.evaluate(() => {
        const px = (e, ...ks) => Object.fromEntries(ks.map((k) => [k, getComputedStyle(e)[k]]));
        const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; };
        const head = document.querySelector('.pr-card .pr-head'), row = document.querySelector('[data-pr-row]'), card = document.querySelector('.pr-card');
        return { head: [r(head), px(head, 'padding', 'display', 'minHeight', 'fontSize')], row: [r(row), px(row, 'padding', 'display', 'minHeight', 'gap', 'position')], card: r(card), rows: [...document.querySelectorAll('[data-pr-row]')].map((x) => r(x).join('x')) };
      });
      await page.screenshot({ path: path.join(dir, `${tag}-${scheme}.png`) });
      await ctx.close();
    }
    writeFileSync(path.join(dir, `${tag}.json`), JSON.stringify(out, null, 1));
    console.log('done', tag);
  } finally {
    await b.close();
  }
})();
