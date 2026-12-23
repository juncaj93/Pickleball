/* Zip 187 (🎾187.guests): the host's past guests as buttons on "Add a guest", in a real browser (the rules: tests/zip187-past-guests.test.ts).
 *
 *   node e2e/zip187.cjs      (pictures go to .data/zip187-shots; also run by npm run test:e2e -- zip187)
 *
 * No past guests: the sheet has no buttons. With some: a button each, a tap fills the name and "Add Cam", a guest already on this game is not
 * offered, typing a new name still works. Light and dark at 393 px and 320 px. Made-up names only.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip187-shots');
const OPEN = '00000133-0000-4000-8000-000000000001';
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
  const b = await boot({ name: 'zip187', port: Number(process.env.E2E_PORT) || 5487, seedIso: '2026-12-05T14:00:00.000Z', nowMs: Date.parse('2026-12-05T20:00:00.000Z') });
  const dash = () => b.call('GET', '/api/admin/dashboard');
  const game = async (id) => (await dash()).sessions.find((s) => s.id === id);
  try {
    await b.stage('zip133_org_guest');
    await b.call('PUT', '/api/admin/guest-spot-switch', { on: true });
    const parker = (await game(OPEN)).roster.find((r) => r.name === 'Parker').playerId;
    const other = (await dash()).sessions.find((s) => s.id !== OPEN && !s.state.flags.canceled && !s.finalized);
    if (!other.roster.some((r) => r.playerId === parker && r.status === 'confirmed')) await b.call('POST', `/api/admin/sessions/${other.id}/roster`, { playerId: parker, action: 'confirm' });

    for (const [scheme, width] of [['light', 393], ['dark', 393], ['light', 320]]) {
      const { page, errors, ctx } = await b.adminHome({ width, height: 852, scheme, dsf: 2 });
      const dlg = page.locator('dialog.sheet[open]').last();
      const open = async () => {
        const host = page.locator('dialog.sheet[open]').last().locator('[data-ps-row="Parker"]');
        await host.locator('.ps-dots').click();
        await page.locator('[data-ps-add-guest]').first().click();
        await page.locator('[data-ps-guest-form]').waitFor();
        await page.waitForTimeout(700);
      };
      const offered = () => page.locator('.ps-past-guest').allInnerTexts();
      await page.locator(`#row-${OPEN} [data-paid-cell], [data-paid-cell]`).first().click();
      await dlg.locator('[data-ps-row="Parker"]').waitFor({ timeout: 10000 });
      if (scheme === 'light' && width === 393) {
        await check('no past guests: the sheet has no buttons', async () => {
          await open();
          assert((await page.locator('[data-ps-past-guests]').count()) === 0, 'buttons with no past guests');
          await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
        });
        for (const name of ['Sam', 'Cam']) await b.call('POST', `/api/admin/sessions/${other.id}/guest`, { playerId: parker, name });
      }
      await check(`${scheme} ${width}: buttons, a tap fills the name`, async () => {
        await open();
        const names = await offered();
        assert(names.slice().sort().join() === 'Cam,Sam', `offered ${names}`);
        await page.screenshot({ path: path.join(SHOTS, `1-${scheme}-${width}.png`) });
        await page.getByRole('button', { name: 'Cam', exact: true }).click();
        assert((await page.locator('[data-ps-guest-input]').inputValue()) === 'Cam', 'not filled');
        assert(flat(await page.locator('[data-ps-guest-add]').innerText()) === 'Add Cam', 'button words');
        await page.screenshot({ path: path.join(SHOTS, `2-${scheme}-${width}.png`) });
        await page.locator('[data-ps-guest-input]').fill('Newname');
        assert(flat(await page.locator('[data-ps-guest-add]').innerText()) === 'Add Newname', 'typing');
        await b.noWider(page, 'add a guest');
        const box = await page.locator('.ps-past-guest').first().boundingBox();
        assert(box.height >= 44, `button ${box.height}px tall`);
        await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
      });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    }
    await check('a guest already on this game is not offered; adding by button works', async () => {
      const { page, ctx } = await b.adminHome({ width: 393, height: 852, scheme: 'light' });
      await page.locator('[data-paid-cell]').first().click();
      const host = page.locator('dialog.sheet[open]').last().locator('[data-ps-row="Parker"]');
      await host.locator('.ps-dots').click();
      await page.locator('[data-ps-add-guest]').first().click();
      await page.getByRole('button', { name: 'Cam', exact: true }).click();
      await page.locator('[data-ps-guest-add]').click();
      await page.locator('[data-ps-guest="Cam"]').waitFor({ timeout: 10000 });
      await host.locator('.ps-dots').click();
      await page.locator('[data-ps-add-guest]').first().click();
      await page.locator('[data-ps-past-guests]').waitFor({ timeout: 10000 });
      const names = await page.locator('.ps-past-guest').allInnerTexts();
      assert(names.join() === 'Sam', `offered ${names}`);
      await ctx.close();
    });
  } catch (err) {
    failed++;
    console.log(`  ✗ ${err.stack}`);
  }
  console.log(`zip187: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
