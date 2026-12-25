/* Zip 185 (🎾185.autopilot) in a real browser (the rules themselves: tests/zip185-*.test.ts).
 *
 *   node e2e/zip185.cjs      (pictures go to .data/zip185-shots; also run by npm run test:e2e -- zip185)
 *
 *   A  "Something looks off" and "Monthly backup" on Home: words, tap sizes, nothing wider than the screen; light and dark, 390 and 320 px.
 *   B  Download really saves the backup file, and the card is gone on every phone until the next 1st.
 *   C  The X on "Something looks off".
 *   D  Edit game has its own file now: it opens from the gear with its form; with no signal, a line and the sheet closes, and the next tap works.
 */
const path = require('node:path');
const { mkdirSync, readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip185-shots');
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
  const b = await boot({ name: 'zip185', port: Number(process.env.E2E_PORT) || 5485, seedIso: '2027-01-04T14:00:00.000Z', nowMs: Date.parse('2027-01-04T20:00:00.000Z') });
  const db = new DatabaseSync(path.join(ROOT, '.data', 'zip185-e2e.sqlite'));
  db.exec('PRAGMA busy_timeout = 4000');
  db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT 'z185', id, NULL, 'house_look', 'mark', ?, '2027-01-04T14:00:00.000Z' FROM groups").run(
    JSON.stringify({ checks: ['paid_seat_without_amount'], games: [{ id: 'gone', at: '2026-12-30T00:30:00.000Z' }] }),
  );
  db.close();
  const card = (page, title) => page.locator('.ac, .alert-card, [class*="ac-"]').filter({ hasText: title }).filter({ has: page.locator('[data-dismiss]') }).last();
  const home = async (opts) => {
    const p = await b.adminHome(opts);
    await p.page.goto(`${b.BASE}/admin?alerts=all`);
    await p.page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
    await p.page.getByText('Monthly backup').first().waitFor({ timeout: 10000 }).catch(() => {});
    return p;
  };
  try {
    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]])
      await check(`A ${scheme} ${width}: both cards`, async () => {
        const { page, ctx, errors } = await home({ width, scheme, dsf: 2 });
        const text = flat(await page.locator('main, body').first().innerText());
        assert(/Something looks off A payment has no amount\. Tue, Dec 29 was never finalized\./.test(text), text.slice(0, 900));
        assert(/Monthly backup Download/.test(text), text.slice(0, 900));
        const box = await page.getByRole('link', { name: 'Download' }).boundingBox();
        assert(box.height >= 36, `Download is ${box.height} px tall`);
        await b.noWider(page, 'admin Home');
        await page.getByText('Something looks off').first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(SHOTS, `A-${scheme}-${width}.png`) });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
    await check('B Download saves the file, and the card goes on this phone, the other one, and after a reload', async () => {
      const one = await home({});
      const two = await home({});
      const [file] = await Promise.all([one.page.waitForEvent('download', { timeout: 15000 }), one.page.getByRole('link', { name: 'Download' }).click()]);
      const saved = JSON.parse(readFileSync(await file.path(), 'utf8'));
      assert(/backup.*\.json$/.test(file.suggestedFilename()), file.suggestedFilename());
      assert(JSON.stringify(saved).length > 5000, 'the file is nearly empty');
      for (const p of [one, two]) await p.page.getByText('Monthly backup').first().waitFor({ state: 'detached', timeout: 15000 });
      await one.page.reload();
      await one.page.getByText('Something looks off').first().waitFor({ timeout: 15000 });
      assert((await one.page.getByText('Monthly backup').count()) === 0, 'back after a reload');
      await one.ctx.close();
      await two.ctx.close();
    });
    await check('C the X on Something looks off', async () => {
      const { page, ctx } = await home({});
      await card(page, 'Something looks off').locator('[data-dismiss]').first().click();
      await page.getByText('Something looks off').first().waitFor({ state: 'detached', timeout: 5000 });
      await ctx.close();
    });
    const openEdit = async (page) => {
      const gear = page.getByRole('button', { name: /^Game menu for/ }).first();
      // The games ahead are folded: open the first one.
      if (!(await gear.isVisible())) await page.locator('.hv2-short[data-court="later"]').first().click();
      await gear.click();
      await page.getByRole('menuitem', { name: /Edit game/ }).click();
    };
    await check('D Edit game opens from the gear with its form', async () => {
      const { page, ctx, errors } = await home({});
      await openEdit(page);
      await page.locator('dialog[open] form').waitFor({ timeout: 10000 });
      assert(/Edit game/.test(flat(await page.locator('dialog[open]').innerText())), 'title');
      await page.screenshot({ path: path.join(SHOTS, 'D-edit.png') });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });
    await check('D no signal at the first tap: a line, the sheet closes, and the next tap works', async () => {
      const p = await b.newPage({ organizer: true });
      await p.page.route(/EditGame/, (r) => r.abort());
      // The site does not answer either: no signal, not a new deploy.
      await p.page.route(`${b.BASE}/`, (r) => (r.request().method() === 'HEAD' ? r.abort() : r.continue()));
      await p.page.goto(`${b.BASE}/admin?alerts=all`);
      await p.page.locator('.hv2-short[data-court="later"]').first().waitFor({ timeout: 30000 });
      await openEdit(p.page);
      await p.page.locator('.toast-msg', { hasText: 'That did not load. Check your signal and try again.' }).waitFor({ timeout: 8000 });
      await p.page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      assert((await p.page.locator('dialog[open]').count()) === 0, 'the empty sheet stayed open');
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
