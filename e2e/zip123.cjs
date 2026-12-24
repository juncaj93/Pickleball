/* Zip 123 (🎾123.alerts cleanup): the two new admin Home cards (the Telegrams are unit tested in tests/alerts-cleanup.test.ts).
 *
 *   node e2e/zip123.cjs            (pictures at 390 and 420, light and dark, 2x, into .data/zip123-shots; not in git)
 *
 * The preview's calm world on a local server, the clock on Sat Dec 5, 2026, 12:00 PM Eastern.
 *   A  "123: every score is in": the card "The Cold Open: every score is in" is the FIRST card on admin Home; one button, Finish it, scrolls
 *      End tournament into view. After the tournament ends (the "ended" stage) the card is gone.
 *   B  "123: prizes over the ticket money": "Prizes are more than the ticket money" is the first card; Edit prizes opens the Prizes sheet.
 *   C  Both at 320 / 390 / 420 x light and dark: nothing wider than the screen, the button 44 px tall or more, no script errors.
 *   D  Settings row off: neither card shows (the same stage).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip123-shots');
const NOW = Date.parse('2026-12-05T17:00:00.000Z'); // Sat Dec 5, 12:00 PM Eastern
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

/** The first visible card on the page (article or section), as its data attributes. */
const firstCard = (page) =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const el = [...document.querySelectorAll('main article, main section, article, section')].find(vis);
    return el ? el.getAttributeNames().filter((n) => n.startsWith('data-')).join(' ') : '';
  });

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip123', port: Number(process.env.E2E_PORT) || 5523, seedIso: '2026-12-05T14:00:00.000Z', nowMs: NOW });

  async function look(sel, label, button) {
    for (const width of [320, 390, 420]) {
      for (const scheme of ['light', 'dark']) {
        const shot = width !== 320;
        const a = await b.adminHome({ width, scheme, dsf: shot ? 2 : 1 });
        await a.page.locator(sel).first().waitFor({ timeout: 20000 });
        const first = await firstCard(a.page);
        assert(first.includes(sel.slice(1, -1)), `${label} ${width} ${scheme}: first card is "${first}"`);
        await b.noWider(a.page, `${label} ${width} ${scheme}`);
        const h = await a.page.locator(`${sel} ${button}`).evaluate((el) => el.getBoundingClientRect().height);
        assert(h >= 44, `${label}: button ${h} px tall`);
        if (shot) await a.page.screenshot({ path: path.join(SHOTS, `${label}-${width}-${scheme}.png`) });
        assert(a.errors.length === 0, `${label}: script errors ${a.errors.join(' | ')}`);
        await a.ctx.close();
      }
    }
  }

  await check('A: every score is in: first card, Finish it scrolls to End tournament, gone once ended', async () => {
    await b.stage('zip123_done');
    const a = await b.adminHome({ width: 390 });
    const card = a.page.locator('[data-ac-tour-done]');
    await card.waitFor({ timeout: 20000 });
    assert((await card.innerText()).replace(/\s+/g, ' ').includes('Cold Open Finalize winners and prizes'), `card text: ${await card.innerText()}`);
    assert((await card.locator('button').count()) === 2 && (await card.locator('.ac-x').count()) === 1, 'one button and the X');
    await card.locator('[data-ac-tour-done-go]').click();
    await a.page.waitForTimeout(900);
    const top = await a.page.locator('[data-tm-end]').evaluate((el) => el.getBoundingClientRect().top);
    assert(top >= -2 && top < 300, `End tournament is not in view (top ${top})`);
    await a.ctx.close();
    await b.stage('ended');
    const c = await b.adminHome({ width: 390 });
    await c.page.waitForTimeout(800);
    assert((await c.page.locator('[data-ac-tour-done]').count()) === 0, 'the card is still there after the end');
    await c.ctx.close();
  });

  await check('A and C: every score is in at 320 / 390 / 420, light and dark', async () => {
    await b.stage('zip123_done');
    await look('[data-ac-tour-done]', 'done', '[data-ac-tour-done-go]');
  });

  await check('B: prizes over the ticket money: first card, Edit prizes opens the Prizes sheet', async () => {
    await b.stage('zip123_prizes');
    const a = await b.adminHome({ width: 390 });
    const card = a.page.locator('[data-ac-prizes-over]');
    await card.waitFor({ timeout: 20000 });
    const text = await card.innerText();
    assert(text.includes('Prizes > tickets'), `card text: ${text}`);
    assert(/Prizes = \$\d+\s+Tickets = \$\d+/.test(text), `card amounts: ${text}`);
    assert((await card.locator('button').count()) === 2 && (await card.locator('.ac-x').count()) === 1, 'one button and the X');
    await card.locator('[data-ac-prizes-over-go]').click();
    await a.page.getByRole('dialog').filter({ hasText: 'Prizes' }).first().waitFor({ timeout: 10000 });
    await a.page.screenshot({ path: path.join(SHOTS, 'prizes-sheet-390-light.png') });
    await a.ctx.close();
  });

  await check('B and C: prizes over at 320 / 390 / 420, light and dark', async () => {
    await b.stage('zip123_prizes');
    await look('[data-ac-prizes-over]', 'prizes', '[data-ac-prizes-over-go]');
  });

  await check('D: the Settings row off: neither card', async () => {
    await b.stage('zip123_prizes');
    await b.call('PUT', '/api/admin/alerts-cleanup-switch', { on: false });
    const a = await b.adminHome({ width: 390 });
    await a.page.waitForTimeout(800);
    assert((await a.page.locator('[data-ac-prizes-over], [data-ac-tour-done]').count()) === 0, 'a card shows with the row off');
    await a.ctx.close();
    await b.stage('zip123_done'); // the stage turns it back on
    await b.call('PUT', '/api/admin/alerts-cleanup-switch', { on: false });
    const c = await b.adminHome({ width: 390 });
    await c.page.waitForTimeout(800);
    assert((await c.page.locator('[data-ac-tour-done]').count()) === 0, 'the done card shows with the row off');
    await c.ctx.close();
  });

  await b.close();
  console.log(`\nzip123: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
