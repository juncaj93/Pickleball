/* Zip 170 (🎾170.admin-card): the admin tournament card in a real browser.
 *
 *   node e2e/zip170.cjs
 *
 * The preview's calm world on a local server, stage zip170_card (Zip 87's Pay by day, then two people with no ticket who never picked the date).
 *   A  the court line: ONE short row at 393 px ("N players · courts · hours · games each"), no money
 *   B  the Players button is plain with gray words until everyone is in
 *   C  the Players list: "No ticket yet" holds the counted unpaid; "Didn't pick <date>" holds the two with the tag "No response"
 *   D  Remind counts and names only the counted unpaid group, never the "Didn't pick" group
 * Screenshots: .data/zip170-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip170-shots');
const NOW = Date.parse('2026-12-01T15:00:00.000Z'); // Tue Dec 1, 10 AM Eastern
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
const text = (page, sel) => page.locator(sel).first().innerText().then(flat, () => '');

async function openCard(page) {
  await page.locator('[data-tm-home-toggle]').first().waitFor({ timeout: 10000 });
  if ((await page.locator('[data-tm-home-toggle]').first().getAttribute('aria-expanded')) !== 'true') await page.locator('[data-tm-home-toggle]').first().click();
  await page.waitForTimeout(300);
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip170', port: Number(process.env.E2E_PORT) || 5570, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await b.setClock(NOW);
    await b.stage('zip170_card');
    for (const scheme of ['light', 'dark']) {
      const { page, errors, ctx } = await b.adminHome({ width: 393, height: 900, scheme });
      await openCard(page);
      await check(`A court line is one short row, no money (${scheme})`, async () => {
        await page.locator('[data-tm92-court-time]').first().waitFor({ timeout: 10000 });
        const line = await text(page, '[data-tm92-court-time]');
        assert(/^\d+ players · \d courts? · \d(\.5)? hr · \d+ games each$/.test(line), `the court line: ${line}`);
        const box = await page.locator('[data-tm92-court-time]').first().evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight), sw: el.scrollWidth, cw: el.clientWidth }));
        assert(box.h <= box.lh * 1.2, `one row: height ${box.h} line ${box.lh}`);
        assert(box.sw <= box.cw + 1, `not clipped: ${box.sw} > ${box.cw}`);
      });
      await check(`B Players button is plain with gray words while not everyone is in (${scheme})`, async () => {
        const btn = page.locator('[data-tm-tickets]').first();
        const cls = (await btn.getAttribute('class')) || '';
        assert(cls.includes('tm87-plain'), `Players button class: ${cls}`);
        assert(/of \d+ locked in/.test(await text(page, '[data-tm-tickets]')), 'the words say "x of y locked in"');
      });
      await page.screenshot({ path: path.join(SHOTS, `card-${scheme}.png`) });
      await check(`C Players list: No ticket yet, then Didn’t pick with No response on two rows (${scheme})`, async () => {
        await page.locator('[data-tm-tickets]').first().click();
        await page.locator('[data-tm-card="tickets"]').first().waitFor({ timeout: 10000 });
        const head = await text(page, '[data-tm-nodate-head]');
        assert(/^Didn’t pick [A-Z][a-z]{2} \d+ 2$/i.test(head), `third heading: ${head}`);
        const tags = await page.locator('[data-tm-card="tickets"] .tm-tk-tag').allInnerTexts();
        assert(tags.filter((t) => t.trim() === 'No response').length === 2, `No response tags: ${tags.join(', ')}`);
        const counted = tags.filter((t) => t.trim() === 'Not paid').length;
        const pill = await text(page, '[data-tm-card="tickets"] [data-tm-locked-chip]');
        assert(counted > 0 && /locked in/.test(pill), `counted unpaid ${counted}, chip ${pill}`);
        await page.screenshot({ path: path.join(SHOTS, `players-${scheme}.png`) });
      });
      assert(!errors.length, `script errors: ${errors.join('; ')}`);
      await ctx.close();
    }
    await check('D Remind counts only the people who picked the date', async () => {
      const { page, ctx } = await b.adminHome({ width: 393, height: 900 });
      await openCard(page);
      const pill = await text(page, '.tm-hc-pill');
      const remind = await page.locator('[data-tm-remind]').first().getAttribute('data-tm-remind');
      const n = Number((/(\d+) unpaid/.exec(pill) || [])[1]);
      assert(n > 0 && Number(remind) === n, `pill ${pill}, remind ${remind}`);
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
