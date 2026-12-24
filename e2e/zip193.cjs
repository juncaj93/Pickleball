/* Zip 193 (🎾193.alerts) in a real browser, on the preview's three "193" steps (the rules: tests/zip193-time-fix.test.ts).
 *
 *   node e2e/zip193.cjs      (pictures go to .data/zip193-shots; also run by npm run test:e2e -- zip193)
 *
 *   A  Time fixed by itself: the green card, only an X, gone for good on every device
 *   B  Late drop and who hasn't paid: the words, the X, the money untouched
 *   C  Outside venue hours: Edit, Cancel, Keep
 *   D  The saved first view shows the same cards as the loaded page
 *   E  320 / 390 / 420, light and dark: 10 px between cards, nothing past the side
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip193-shots');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip193', port: Number(process.env.E2E_PORT) || 5493, seedIso: '2026-12-26T14:00:00.000Z', nowMs: Date.parse('2026-12-26T18:00:00.000Z') });
  const dash = () => b.call('GET', '/api/admin/dashboard');
  try {
    for (const sw of ['alert-cards', 'venmo-request']) await b.call('PUT', `/api/admin/${sw}-switch`, { on: true }).catch(() => undefined);

    await check('A the time is fixed by itself: green, only an X; closed on one device, gone on the next', async () => {
      const r = await b.stage('zip193_a');
      assert(r.ok, JSON.stringify(r));
      const { page, ctx, errors } = await b.adminHome({ width: 390, height: 1200, dsf: 2 });
      const c = page.locator('[data-cr-fixed]');
      assert((await c.count()) === 1 && /ac-green/.test(await c.getAttribute('class')), 'one green card');
      assert(/^Time fixed to \d+(:\d\d)? [AP]M \w{3}, \w{3} \d+ · was \d+(:\d\d)? [AP]M$/.test(flat(await c.innerText())), await c.innerText());
      assert((await c.locator('button, a').count()) === 1, 'only the X');
      await page.screenshot({ path: path.join(SHOTS, 'A.png') });
      await c.locator('.ac-x').click();
      await c.waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(800);
      const two = await b.adminHome({ width: 390 });
      assert((await two.page.locator('[data-cr-fixed]').count()) === 0, 'back on another device');
      assert(!errors.length, errors.join('; '));
      await two.ctx.close();
      await ctx.close();
    });

    const game = async () => (await dash()).sessions.find((s) => s.id.startsWith('00000193-'));
    await check('B who hasn’t paid and a late drop: the words; the X hides them and no seat or credit changes', async () => {
      const r = await b.stage('zip193_b');
      assert(r.ok, JSON.stringify(r));
      const { page, ctx, errors } = await b.adminHome({ width: 390, height: 1400, dsf: 2 });
      const owed = page.locator(`[data-vr-card="${r.game}"]`);
      const late = page.locator('[data-late-drop="Quinn"]');
      await owed.waitFor({ timeout: 10000 });
      assert(/^\w{3}(?: \d+(:\d\d)? [AP]M)?: 2 haven’t paid/.test(flat(await owed.innerText())), await owed.innerText());
      assert(/^Quinn dropped late \w{3}, \w{3} \d+ · \d+:\d\d [AP]M · \$14 is credit now$/.test(flat(await late.innerText())), await late.innerText());
      assert((await late.locator('button, a').count()) === 1, 'only the X');
      await page.screenshot({ path: path.join(SHOTS, 'B.png'), fullPage: true });
      const money = async () => JSON.stringify([(await game()).roster.map((x) => [x.name, x.status, x.paymentStatus, x.paymentAmountCents, x.creditCents]), (await dash()).creditLedger]);
      const before = await money();
      await owed.locator('.ac-x').click();
      await owed.waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(900);
      await late.locator('.ac-x').click();
      await late.waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(900);
      assert((await money()) === before, 'money changed');
      await page.reload();
      await page.locator('.tab-bar, nav').first().waitFor();
      await page.waitForTimeout(1200);
      assert((await owed.count()) + (await late.count()) === 0, 'back after a reload');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('C outside venue hours: Edit opens the game, Cancel asks, Keep hides that game only', async () => {
      await b.stage('zip193_c');
      const { page, ctx, errors } = await b.adminHome({ width: 390, height: 1200, dsf: 2 });
      const keep = page.locator('[data-vh-keep]');
      await keep.first().waitFor({ timeout: 10000 });
      const n = await keep.count();
      await page.screenshot({ path: path.join(SHOTS, 'C.png') });
      await page.locator('[data-vh-edit]').first().click();
      await page.locator('dialog[open]', { hasText: 'Edit game' }).waitFor({ timeout: 8000 });
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 8000 });
      await page.locator('[data-vh-cancel]').first().click();
      await page.locator('dialog[open]').waitFor({ timeout: 8000 });
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 8000 });
      const id = await keep.first().getAttribute('data-vh-keep');
      await keep.first().click();
      await page.locator(`[data-vh-keep="${id}"]`).waitFor({ state: 'detached', timeout: 8000 });
      assert((await keep.count()) === n - 1, `${n} -> ${await keep.count()}`);
      assert((await dash()).sessions.find((s) => s.id === id).state.flags.canceled === false, 'the game changed');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await b.stage('zip193_a');
    await b.stage('zip193_b');
    const cardsOf = (page) => page.evaluate(() => [...document.querySelectorAll('.admin-home [data-alert-card]')].map((c) => [c.innerText.replace(/\s+/g, ' ').trim(), Math.round(c.getBoundingClientRect().top), Math.round(c.getBoundingClientRect().height)]));
    await check('D the saved first view has the same cards, in the same places, as the loaded page', async () => {
      const { page, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const loaded = await cardsOf(page);
      assert(loaded.length >= 3, `cards: ${loaded.length}`);
      let let_go;
      const hold = new Promise((r) => (let_go = r));
      await page.route('**/api/admin/dashboard*', async (r) => (await hold, r.continue()));
      await page.reload();
      await page.locator('.admin-home [data-alert-card]').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(700);
      const saved = await cardsOf(page);
      let_go();
      assert(JSON.stringify(saved) === JSON.stringify(loaded), `${JSON.stringify(saved)}\n${JSON.stringify(loaded)}`);
      await ctx.close();
    });

    for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [390, 'light'], [390, 'dark'], [420, 'light'], [420, 'dark']])
      await check(`E ${width} ${scheme}: 10 px between cards, nothing past the side`, async () => {
        const { page, ctx, errors } = await b.adminHome({ width, scheme, height: 1400, dsf: 2 });
        await page.locator('[data-late-drop]').waitFor({ timeout: 10000 });
        await b.noWider(page, 'admin Home');
        const m = await page.evaluate(() => {
          const c = [...document.querySelectorAll('.admin-home [data-alert-card]')].map((x) => x.getBoundingClientRect());
          const head = document.querySelector('.vr-head');
          const y = (e) => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2;
          return { gaps: c.slice(1).map((r, i) => Math.round(r.top - c[i].bottom)).filter((g) => g < 40), row: Math.abs(y(head.querySelector('.ac-x')) - y(head.querySelector('[data-vr-remind]'))) };
        });
        assert(m.gaps.length > 0 && m.gaps.every((g) => g === 10), `gaps ${m.gaps}`);
        assert(m.row < 3, 'the X fell off the Remind row');
        await page.screenshot({ path: path.join(SHOTS, `E-${width}-${scheme}.png`), fullPage: true });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
  } finally {
    await b.close();
  }
  console.log(`\nzip193: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
