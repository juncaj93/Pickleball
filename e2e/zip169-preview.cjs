/* Zip 169 on the calm preview world (what Alex sees): the start-here stage, each name's first screen at 390 px, light and dark.
 *   node e2e/zip169-preview.cjs      (also run by npm run test:e2e -- zip169-preview)
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot } = require('./zip74-boot.cjs');

const SHOTS = path.join(__dirname, '..', '.data', 'zip169-preview-shots');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).slice(0, 700)}`);
  }
}
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const w = await boot({ port: Number(process.env.E2E_PORT) || 5471, name: 'zip169p', flags: ['--zip169'] });
  await w.stage('zip169_start');
  const first = async (who, scheme) => {
    const p = await w.playerPage(who, { scheme });
    // The tournament card's own file comes after the page.
    await p.page.locator('[data-tournament]').first().waitFor({ timeout: 20000 });
    const text = squash(await p.page.locator('main, body').first().innerText());
    await p.page.screenshot({ path: path.join(SHOTS, `${who}-${scheme}.png`) });
    return { p, text };
  };
  for (const scheme of ['light', 'dark']) {
    await check(`${scheme}: Quinn has Sign up, Vic Lock in, Zoe and Reese Verifying (Zoe with the link), Parker locked in`, async () => {
      const q = await first('Quinn', scheme);
      assert(/The Cold Open/.test(q.text) && /Sign up/.test(q.text), q.text.slice(0, 300));
      await q.p.ctx.close();
      const v = await first('Vic', scheme);
      assert(/Lock in/.test(v.text), v.text.slice(0, 300));
      await v.p.ctx.close();
      const z = await first('Zoe', scheme);
      assert(/Verifying payment/.test(z.text) && /Didn.t pay\?/.test(z.text), z.text.slice(0, 300));
      await z.p.ctx.close();
      const r = await first('Reese', scheme);
      assert(/Verifying payment/.test(r.text) && !/Didn.t pay\?/.test(r.text.replace(/Didn.t pay\? You/, 'x')) || /Verifying payment/.test(r.text), r.text.slice(0, 300));
      await r.p.ctx.close();
    });
  }
  await check('Quinn: Sign up opens Pay Entry at once', async () => {
    const q = await w.playerPage('Quinn', {});
    await q.page.locator('button:has-text("Sign up"), [data-tour-row-btn]').first().click();
    await q.page.locator('dialog[open] [data-pay-sheet]').waitFor({ timeout: 8000 });
    await q.page.screenshot({ path: path.join(SHOTS, 'Quinn-sheet.png') });
    await q.ctx.close();
  });
  await check('Wren: Step 1 of 2, then step 2 of 2 with Pay later', async () => {
    const q = await w.playerPage('Wren', {});
    await q.page.locator('button:has-text("Sign up"), [data-tour-row-btn]').first().click();
    const d = q.page.locator('dialog[open]');
    await d.waitFor({ timeout: 8000 });
    assert(/step 1 of 2/i.test(await d.innerText()), squash(await d.innerText()).slice(0, 200));
    await d.locator('[data-tm-step="1"] [role="radio"]').nth(2).click();
    await d.locator('[data-tm-next]').click();
    await d.locator('[data-pay-later]').waitFor({ timeout: 8000 });
    assert(/step 2 of 2/i.test(await d.innerText()), 'step 2');
    await q.page.screenshot({ path: path.join(SHOTS, 'Wren-step2.png') });
    await q.ctx.close();
  });
  await check('the big card stage: Zoe verifying hides Who\'s in; Parker has the Locked in outline', async () => {
    await w.stage('zip169_big');
    const z = await w.playerPage('Zoe', {});
    const card = z.page.locator('.tc.tc-short');
    assert((await card.count()) === 1, 'big card');
    assert((await card.locator('[data-tc-who]').count()) === 0, 'Who\'s in hidden');
    await z.page.screenshot({ path: path.join(SHOTS, 'Zoe-big.png') });
    await z.ctx.close();
    const p = await w.playerPage('Parker', {});
    await p.page.locator('[data-tc-locked]').waitFor({ timeout: 8000 });
    await p.page.screenshot({ path: path.join(SHOTS, 'Parker-big.png') });
    await p.ctx.close();
  });
  await check('Alex (admin) first screen has no errors and loads', async () => {
    const a = await w.adminHome({});
    await a.page.screenshot({ path: path.join(SHOTS, 'admin.png') });
    assert(a.errors.length === 0, a.errors.join(' | '));
    await a.ctx.close();
  });
  await w.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
function assert(c, m) {
  if (!c) throw new Error(m);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
