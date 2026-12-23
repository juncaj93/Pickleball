/* Zip 189 (🎾189.tidy) in a real browser, on the preview's "121 nocourt" stage (the combining rules: tests/zip189-combine.test.ts).
 *
 *   node e2e/zip189.cjs      (pictures go to .data/zip189-shots; also run by npm run test:e2e -- zip189)
 *
 *   A  Two games with no court: ONE card with a row and Cancel / Keep / Remind me each; a tap acts on its own game only.
 *   B  A whole card never moves or shrinks while it is touched (motion on).
 *   C  History > Activity: a card for each day with the date above it, a combined line that opens and closes.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip189-shots');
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
  const b = await boot({ name: 'zip189', port: Number(process.env.E2E_PORT) || 5489, seedIso: '2026-12-03T14:00:00.000Z', nowMs: Date.parse('2026-12-03T15:00:00.000Z') });
  try {
    for (const sw of ['alert-cards', 'admin-v2']) await b.call('PUT', `/api/admin/${sw}-switch`, { on: true }).catch(() => undefined);
    // The stage once (a second run of it would book the added game too), then a second game with no booking, Sunday Dec 6 at 2 PM.
    const r = await b.stage('zip121_nocourt');
    assert(r.ok, JSON.stringify(r));
    await b.call('POST', '/api/admin/sessions', { startsAt: '2026-12-06T19:00:00.000Z', endsAt: '2026-12-06T21:00:00.000Z' });

    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320]])
      await check(`A ${scheme} ${width}: one card, a row and three buttons for each game`, async () => {
        const { page, ctx, errors } = await b.adminHome({ width, scheme, height: 900, dsf: 2 });
        const c = page.locator('[data-cr-card="nocourt"]');
        await c.waitFor({ timeout: 10000 });
        assert((await c.count()) === 1, 'one card');
        assert(flat(await c.locator('.ac-title').innerText()) === '2 games with no court booked', await c.innerText());
        assert((await c.locator('[data-cr-row]').count()) === 2 && (await c.locator('button').count()) === 6, 'two rows, six buttons');
        await b.noWider(page, 'admin Home');
        await c.screenshot({ path: path.join(SHOTS, `court-${scheme}-${width}.png`) });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });

    await check('A Keep on one game leaves the other, which reads as today', async () => {
      const { page, ctx } = await b.adminHome({ width: 390, height: 900 });
      const c = page.locator('[data-cr-card="nocourt"]');
      const second = flat(await c.locator('[data-cr-row] .ac-item-h').nth(1).innerText());
      await c.locator('[data-cr-row]').nth(0).locator('[data-cr-action="keep"]').click();
      await page.locator('[data-cr-card="nocourt"] [data-cr-row]').first().waitFor({ state: 'detached', timeout: 12000 });
      const title = flat(await c.locator('.ac-title').innerText());
      assert(title === `No court booked for ${second.replace(',', '')}`, `${title} / ${second}`);
      await ctx.close();
    });

    await check('B a card never moves or shrinks while touched', async () => {
      const { page, ctx } = await b.adminHome({ width: 390, height: 900, reducedMotion: 'no-preference' });
      const card = page.locator('.admin-page .card').first();
      await card.waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      const box = await card.boundingBox();
      await page.mouse.move(box.x + 6, box.y + 6);
      await page.mouse.down();
      await page.waitForTimeout(400);
      const down = await card.evaluate((e) => getComputedStyle(e).transform);
      const held = await card.boundingBox();
      await page.mouse.up();
      assert(down === 'none' && Math.abs(held.width - box.width) < 0.5 && Math.abs(held.y - box.y) < 0.5, `${down} ${JSON.stringify([box, held])}`);
      await ctx.close();
    });

    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320]])
      await check(`C ${scheme} ${width}: a card for each day, a combined line opens and closes`, async () => {
        const dash = await b.call('GET', '/api/admin/dashboard');
        const game = dash.sessions.find((s) => s.startsAt === '2026-12-06T19:00:00.000Z');
        if (scheme === 'light' && width === 390)
          for (const name of ['Rowan', 'Sage']) await b.call('POST', `/api/admin/sessions/${game.id}/roster`, { playerId: dash.players.find((p) => p.name === name).id, action: 'confirm' });
        const { page, ctx, errors } = await b.adminHome({ width, scheme, height: 900, dsf: 2 });
        await page.locator('.tabbar button', { hasText: 'History' }).click();
        const line = page.locator('[data-combined]').filter({ hasText: 'added' });
        await line.waitFor({ timeout: 15000 });
        assert(/added Rowan, Sage and himself/.test(flat(await line.innerText())) && /Dec 6 game · \d/.test(flat(await line.innerText())), await line.innerText());
        assert((await page.locator('.a-group > .a-day').count()) >= 1, 'a date above its card');
        assert((await page.locator('.a-group > ul.card').count()) === (await page.locator('.a-group > .a-day').count()), 'one card a day');
        await line.click();
        assert((await line.getAttribute('aria-expanded')) === 'true' && (await page.locator(".a-lines li").count()) === 3, 'opens');
        await b.noWider(page, 'History');
        await page.screenshot({ path: path.join(SHOTS, `history-${scheme}-${width}.png`) });
        await page.waitForTimeout(700);
        await line.click();
        await page.locator('.a-lines').waitFor({ state: 'detached', timeout: 5000 }).catch(async () => {
          throw new Error(`closes: ${await line.getAttribute('aria-expanded')} ${await page.locator('.a-lines').count()} ${await page.locator('[data-combined]').count()}`);
        });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
  } finally {
    await b.close();
    console.log(`zip189: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
