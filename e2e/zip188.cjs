/* Zip 188 (🎾188.autofinal) in a real browser (the rules themselves: tests/zip188-auto-finalize.test.ts).
 *
 *   node e2e/zip188.cjs      (pictures go to .data/zip188-shots; also run by npm run test:e2e -- zip188)
 *
 *   A  Right after the game: the Finalize card with no word about noon, light and dark, 390 and 320 px (mocks 1 and 2).
 *   B  Noon came: the card with who got credit and its X, in the same place; the X closes it for good (mocks 3 and 4). History says automatic.
 *   C  An I paid waiting: who to confirm. One on a seat that dropped out: named on the card.
 *   D  Every card on Home (?alerts=all), past 10:30 PM: one card for the game, no "finalize who played".
 *   E  Edit players open while noon passes: the sheet stays, the clock waits, Confirm wins.
 *   F  Settings > Feature switches: Auto finalize is the second row (Zip 204's is newer), and flips.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip188-shots');
const GAME = '00000188-0000-4000-8000-000000000001';
const SECRET = 'a-made-up-clock-secret-for-the-tests-only';
process.env.CRON_SECRET = SECRET;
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
  // Tue Dec 29, 2026, 11:10 PM Eastern: the stage's game ended at 10:00 PM.
  const NIGHT = Date.parse('2026-12-30T04:10:00.000Z');
  const b = await boot({ name: 'zip188', port: Number(process.env.E2E_PORT) || 5488, seedIso: '2026-12-29T14:00:00.000Z', nowMs: NIGHT });
  const card = (page) => page.locator(`[data-finalize="${GAME}"]`);
  const open = async (query, opts = {}) => {
    const p = await b.newPage({ organizer: true, ...opts });
    await p.page.goto(`${b.BASE}/admin${query}`);
    await p.page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
    return p;
  };
  try {
    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]]) {
      await check(`A ${scheme} ${width}: the card, no word about noon`, async () => {
        const { page, ctx, errors } = await open('?step=188a', { scheme, width, dsf: 2 });
        await card(page).waitFor({ timeout: 15000 });
        const text = flat(await card(page).innerText());
        assert(/^Tue, Dec 29 · 5 in 5 played · \$11 each · \$3 credit back each Everyone played Edit players \/ time$/.test(text), text);
        await b.noWider(page, 'admin Home');
        await card(page).scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `A-${scheme}-${width}.png`) });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
      await check(`B ${scheme} ${width}: the card after noon`, async () => {
        const { page, ctx, errors } = await open('?step=188b', { scheme, width, dsf: 2 });
        const done = page.locator('.ac-green', { hasText: 'was finalized' });
        await done.waitFor({ timeout: 15000 });
        assert(/^Sun, Dec 27 was finalized 5 played · \$11 each · \$3 credit back each Parker, Quinn, Rowan, Sage$/.test(flat(await done.innerText())), flat(await done.innerText()));
        assert((await card(page).count()) === 0, 'the Finalize card is still there');
        await done.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(400);
        // The mark is small; the tap area around it is 44 px (alert-cards.css .ac-x::before).
        const tap = await done.locator('[data-dismiss]').evaluate((el) => {
          const r = el.getBoundingClientRect();
          const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
          return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
        });
        assert(tap, 'the X has less than 44 px to tap');
        await b.noWider(page, 'admin Home');
        await page.screenshot({ path: path.join(SHOTS, `B-${scheme}-${width}.png`) });
        await done.locator('[data-dismiss]').click();
        await done.waitFor({ state: 'detached', timeout: 5000 });
        await page.waitForTimeout(600);
        await page.reload();
        await page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(1200);
        assert((await done.count()) === 0, 'back after a reload');
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
    }
    await check('B History: "finalized automatically"', async () => {
      const { page, ctx } = await open('');
      await page.getByRole('button', { name: /^History/ }).or(page.getByRole('tab', { name: /^History/ })).first().click();
      await page.getByText('Sun, Dec 27 finalized automatically: 5 played, $11 each').first().waitFor({ timeout: 10000 });
      await ctx.close();
    });
    await check('C an I paid waiting', async () => {
      const { page, ctx, errors } = await open('?step=188c', { dsf: 2 });
      await card(page).locator('[data-unconfirmed-paid]').waitFor({ timeout: 15000 });
      const text = flat(await card(page).innerText());
      assert(/Parker tapped I paid, not confirmed yet/.test(text) && !/Finalizes itself/.test(text), text);
      await card(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'C.png') });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });
    await check('C an I paid on a seat that dropped out is named', async () => {
      const db = new DatabaseSync(path.join(ROOT, '.data', 'zip188-e2e.sqlite'));
      db.exec('PRAGMA busy_timeout = 4000');
      db.prepare("UPDATE session_players SET status = 'withdrawn' WHERE session_id = ? AND self_paid_at IS NOT NULL").run(GAME);
      db.close();
      const { page, ctx, errors } = await open('?alerts=all', { dsf: 2 });
      await card(page).locator('[data-auto-final]').waitFor({ timeout: 15000 });
      assert(flat(await card(page).locator('[data-auto-final]').innerText()) === 'Parker tapped I paid and dropped out. Confirm it first.', flat(await card(page).innerText()));
      await b.noWider(page, 'admin Home');
      await page.screenshot({ path: path.join(SHOTS, 'C-left.png') });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });
    await check('D every card, past 10:30 PM: the game has one card', async () => {
      await b.stage('zip188_a');
      const { page, ctx, errors } = await open('?alerts=all', { dsf: 2 });
      await card(page).waitFor({ timeout: 15000 });
      const text = flat(await page.locator('main, body').first().innerText());
      assert(!/finalize who played/i.test(text), 'the reminder card is still there');
      assert((await page.locator('[data-task="finalize"]').count()) === 0, 'a finalize task card');
      await card(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'D.png') });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });
    await check('E Edit players open while noon passes', async () => {
      await b.stage('zip188_a');
      const noon = Date.parse('2026-12-30T17:00:00.000Z');
      await b.setClock(noon - 60_000);
      const { page, ctx, errors } = await open('?alerts=all');
      await card(page).locator('[data-change-played]').waitFor({ timeout: 15000 });
      await page.waitForTimeout(800); // the tap guard after a fresh draw
      const held = page.waitForResponse((r) => r.url().includes('/finalize-hold'));
      await card(page).locator('[data-change-played]').click();
      const h = await held;
      assert(h.status() === 200, `the hold was not saved: ${h.status()} ${await h.text()}`);
      const sheet = page.locator('dialog[open]', { hasText: 'Who played' });
      await sheet.waitFor();
      await b.setClock(noon + 60_000);
      const r = await fetch(`${b.BASE}/api/cron/tick`, { method: 'POST', headers: { 'X-Cron-Secret': SECRET, 'Content-Type': 'application/json' }, body: '{}' });
      assert(r.ok, `the clock answered ${r.status}`);
      await page.waitForTimeout(6500); // the 5 second refresh
      assert(await sheet.isVisible(), 'the sheet went away');
      const db = new DatabaseSync(path.join(ROOT, '.data', 'zip188-e2e.sqlite'));
      db.exec('PRAGMA busy_timeout = 4000');
      const game = () => db.prepare('SELECT finalized_at, final_played_count FROM sessions WHERE id = ?').get(GAME);
      assert(game().finalized_at === null, 'finalized under the open sheet');
      await sheet.getByRole('button', { name: /^Confirm/ }).click();
      for (let i = 0; i < 40 && game().finalized_at === null; i++) await page.waitForTimeout(250);
      assert(game().final_played_count === 5, JSON.stringify(game()));
      assert((await page.locator('.ac-green', { hasText: 'was finalized' }).count()) === 0, 'a card after a manual finalize');
      db.close();
      assert(!errors.length, errors.join('; '));
      await ctx.close();
      await b.setClock(NIGHT);
    });
    await check('F the switch: first in Feature switches, and it flips', async () => {
      const { page, ctx, errors } = await open('?alerts=all', { dsf: 2 });
      await page.getByRole('button', { name: /^Settings/ }).or(page.getByRole('tab', { name: /^Settings/ })).first().click();
      const sec = page.locator('details[data-section="switches"]');
      await sec.locator('summary').first().click();
      // (Zip 215's "New admin Home", Zip 208's "Credit to next game" and Zip 204's "Deadline notes" are newer and sit on top.)
      const rows = await sec.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')));
      assert(rows[3] === 'autoFinalizeAll', rows.slice(0, 4).join(', '));
      const first = sec.locator('[data-row="autoFinalizeAll"]');
      await first.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'F.png') });
      const box = first.locator('[data-auto-finalize-all]');
      const saved = page.waitForResponse((r) => r.url().includes('/auto-finalize-switch'));
      await box.click();
      assert((await saved).status() === 200, 'not saved');
      const d = await b.call('GET', '/api/admin/dashboard');
      assert(d.autoFinalizeForAll === undefined, 'still on');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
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
