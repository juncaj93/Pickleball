/* Zip 164 (🎾164.fewer-alerts): the three alerts that are gone, in the browser, on a LOCAL copy of the preview's calm world (fixed clock Tue Dec 8, 2026,
 * 4:05 PM Eastern).
 *   node e2e/zip164.cjs
 *   A  a player not in anything with a short game coming (zip141_needs, View as Vic): no green "needs N more" card anywhere; the game's own row still
 *      says who is in and has its I'm in button.
 *   B  tapping I'm in on that row: no "You're in" + Done card; the row itself flips to "You're in"; the page shows no [data-suggest-card/answer].
 *   C  a player already in (Alex): no needs card either.
 *   D  a tournament style change (style_odd and style_back stages): no [data-style-note] and no "Tournament style is ..." words; the tournament card still
 *      says the style in play.
 */
const { boot, assert, flat } = require('./zip74-boot.cjs');

const NOW = Date.parse('2026-12-08T21:05:00.000Z');
const SAT = '00000141-0000-4000-8000-000000000001';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}
const GONE = '[data-suggest-card], [data-suggest-answer], [data-style-note]';

(async () => {
  const b = await boot({ name: 'zip164', port: Number(process.env.E2E_PORT) || 5564, seedIso: '2026-12-08T21:05:00.000Z', nowMs: NOW, flags: ['--zip140', '--zip141'] });
  const pages = [];
  try {
    await check('A not in anything, short game coming: no "needs N more" card, the game row still has I\'m in', async () => {
      await b.stage('zip141_needs');
      const p = await b.playerPage('Vic', { width: 390, dsf: 1 });
      pages.push(p);
      assert((await p.page.locator(GONE).count()) === 0, 'a removed card is on the page');
      assert(!/needs \d more|You’d make it|You'd make it/.test(flat(await p.page.locator('body').innerText())), 'needs-card words on the page: ' + flat(await p.page.locator('body').innerText()).slice(0, 300));
      const row = p.page.locator(`#row-${SAT}`);
      assert((await row.count()) === 1, 'Saturday row missing');
      assert(/I.m in/.test(await row.innerText()), 'row has no I\'m in: ' + flat(await row.innerText()));
    });
    await check('B tapping I\'m in: no "You\'re in" Done card; the row flips to You\'re in', async () => {
      const p = pages[0];
      const row = p.page.locator(`#row-${SAT}`);
      await row.getByRole('button', { name: /I.m in/ }).first().click();
      await p.page.waitForTimeout(2500);
      assert((await p.page.locator(GONE).count()) === 0, 'a removed card appeared after the tap');
      assert((await p.page.getByRole('button', { name: 'Done', exact: true }).count()) === 0, 'a Done button is on the page');
      assert(/You.re in/.test(await row.innerText()), 'row did not flip: ' + flat(await row.innerText()));
    });
    await check('C a player already in (Alex): no needs card', async () => {
      const p = await b.playerPage('Alex', { width: 390, dsf: 1 });
      pages.push(p);
      assert((await p.page.locator(GONE).count()) === 0, 'a removed card is on the page');
    });
    for (const st of ['style_odd', 'style_back']) {
      await check(`D ${st}: no style note, the tournament card still says the style`, async () => {
        await b.stage(st);
        const p = await b.playerPage('Parker', { width: 390, dsf: 1 });
        pages.push(p);
        assert((await p.page.locator('[data-style-note]').count()) === 0, 'style note present');
        const text = flat(await p.page.locator('body').innerText());
        assert(!/Tournament style is (now|back)/.test(text), 'style words present');
        assert(/Americano|Locked doubles/.test(text), 'the style is not on the page at all');
      });
    }
    await check('E no script errors', async () => {
      const errs = pages.flatMap((p) => p.errors || []);
      assert(errs.length === 0, errs.join(' | '));
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
