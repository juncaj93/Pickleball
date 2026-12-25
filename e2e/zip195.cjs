/* Zip 195 (🎾195.cleanup) in a real browser, on the preview's "195" steps (the rules themselves: tests/zip195-*.test.ts).
 *
 *   node e2e/zip195.cjs      (pictures go to .data/zip195-shots; also run by npm run test:e2e -- zip195)
 *
 *   A  Quinn sent $14 and owes less now: Home and Settings say what they owe; Apply marks it paid and the rest is credit; Not pickleball takes
 *      both back.
 *   B  Somebody left the Pickup tourney: "Add a round" on the night card, asked first, one round a tap, nobody who left is in it.
 *   C  A guest's unpaid line, and Settings > Schedule without the small line.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip195-shots');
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
  const b = await boot({ name: 'zip195', port: Number(process.env.E2E_PORT) || 5495, seedIso: '2026-12-26T14:00:00.000Z', nowMs: Date.parse('2026-12-27T01:02:00.000Z') });
  const dash = () => b.call('GET', '/api/admin/dashboard');
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const tab = (page, name) => page.locator('.tab-bar button, nav button').filter({ hasText: name }).first().click();
  const words = async (loc) => flat(await loc.innerText());
  try {
    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320]])
      await check(`A ${scheme} ${width}: a payment above the final price: Apply, credit, and both back`, async () => {
        const r = await b.stage('zip195_a');
        const seat = async () => {
          const d = await dash();
          const s = d.sessions.find((x) => x.id === r.game);
          const q = s.roster.find((x) => x.name === 'Quinn');
          return { paid: q.paymentStatus, credit: d.creditLedger.find((l) => l.playerId === q.playerId)?.balanceCents ?? 0 };
        };
        const before = await seat();
        assert(before.paid === 'unpaid', JSON.stringify(before));
        const { page, ctx, errors } = await b.adminHome({ width, height: 1000, dsf: 2, scheme });
        const card = page.locator('[data-venmo-card]').filter({ hasText: 'Quinn Fake' });
        await card.waitFor({ timeout: 15000 });
        const said = await words(card);
        const owes = Number((said.match(/Quinn owes \$(\d+)/) || [])[1]);
        assert(said.startsWith('Quinn Fake sent $14') && owes > 0 && owes < 14 && said.includes('Apply'), said);
        await b.noWider(page, 'the card');
        await shot(page, `A-home-${scheme}-${width}`);
        await tab(page, 'Settings');
        const row = page.locator('[data-venmo-row]').filter({ hasText: 'Quinn Fake' });
        await row.waitFor({ timeout: 10000 });
        if (!(await row.locator('[data-vp-step]').count())) await row.locator('.vp-line-btn').click();
        assert((await words(row)).includes(`Quinn owes $${owes}`), await words(row));
        await shot(page, `A-settings-${scheme}-${width}`);
        await tab(page, 'Home');
        await card.locator('[data-vp="apply"]').first().click();
        await card.waitFor({ state: 'detached', timeout: 10000 });
        const after = await seat();
        assert(after.paid === 'paid' && after.credit === before.credit + (14 - owes) * 100, `${JSON.stringify(before)} then ${JSON.stringify(after)}`);
        await tab(page, 'Settings');
        await page.locator('[data-venmo-row="paid"]').filter({ hasText: 'Quinn Fake' }).waitFor({ timeout: 10000 });
        await page.waitForTimeout(900);
        await row.locator('.vp-line-btn').click();
        await row.getByRole('button', { name: 'Not pickleball' }).click();
        await shot(page, `A-undo-${scheme}-${width}`);
        await row.getByRole('button', { name: 'Yes, remove' }).click();
        await page.locator('[data-venmo-row="ignored"]').filter({ hasText: 'Quinn Fake' }).waitFor({ timeout: 10000 });
        const back = await seat();
        assert(JSON.stringify(back) === JSON.stringify(before), `${JSON.stringify(before)} then ${JSON.stringify(back)}`);
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });

    for (const scheme of ['light', 'dark'])
      await check(`B ${scheme}: somebody left: Add a round, asked first, one round a tap, never by itself`, async () => {
        const r = await b.stage('zip195_b');
        assert(r.ok && r.offered && r.left, JSON.stringify(r));
        const rounds = async () => (await dash()).quick[0].tour.rounds;
        const start = await rounds();
        const { page, ctx, errors } = await b.adminHome({ width: 390, height: 1100, dsf: 2, scheme });
        const add = page.locator('[data-nc-bonus-add]').first();
        await add.waitFor({ timeout: 15000 });
        await page.waitForTimeout(1500);
        assert((await rounds()).games.length === start.games.length, 'a round was added by itself');
        await b.noWider(page, 'the night');
        await shot(page, `B-offer-${scheme}`);
        await add.click();
        const ask = page.locator('[data-nc-bonus-ask]').first();
        await ask.waitFor({ timeout: 5000 });
        await shot(page, `B-ask-${scheme}`);
        await ask.getByRole('button', { name: 'Yes' }).click();
        await page.waitForTimeout(2000);
        const now = await rounds();
        const more = now.games.slice(start.games.length);
        assert(more.length > 0 && new Set(more.map((g) => g.round)).size === 1, `added ${more.length} games`);
        assert(!more.some((g) => [...g.a.names, ...g.b.names].includes(r.left)), 'the player who left is in the new round');
        await shot(page, `B-added-${scheme}`);
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });

    await check('C a guest’s unpaid line says the host once; the button still says the guest’s name', async () => {
      const r = await b.stage('zip195_b');
      const { page, ctx } = await b.adminHome({ width: 390, height: 1100, dsf: 2 });
      await page.locator(`#session-${r.game}`).locator('[data-paid-cell]').first().click();
      const row = page.locator('[data-ps-guest="Sam"]');
      await row.waitFor({ timeout: 10000 });
      const line = await words(row.locator('[data-ps-guest-line]'));
      assert(/^Guest of Wren · owes \$\d+$/.test(line), line);
      assert(((await row.locator('button').first().getAttribute('aria-label')) ?? '').includes('Sam'), 'the spoken label');
      await shot(page, 'C-guest');
      await ctx.close();
    });

    await check('C Settings > Schedule > Create tournament: no small line', async () => {
      const { page, ctx } = await b.adminHome({ width: 390, height: 1000, dsf: 2 });
      await tab(page, 'Settings');
      await page.getByText('Schedule', { exact: true }).first().click();
      await page.waitForTimeout(600);
      const all = flat(await page.locator('main').innerText());
      assert(!all.toLowerCase().includes('once a year'), 'the small line is there');
      await shot(page, 'C-settings');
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
