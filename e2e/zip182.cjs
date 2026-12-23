/* Zip 182 (🎾182.followups) in a real browser, on the preview's "182" stage (the rules themselves: tests/zip182-*.test.ts).
 *
 *   node e2e/zip182.cjs      (pictures go to .data/zip182-shots; also run by npm run test:e2e -- zip182)
 *
 *   A  "$14.00 from Parker Fake" / "Already paid · ...": one amber card, only an X, light and dark, 390 and 320 px. The X takes it off both phones.
 *   B  An X on the "haven't paid" card on one phone: gone on the other open one by itself; Undo brings it back on both. The badge agrees.
 *   C  The read-only PIN: its X hides the card on that phone only, sends nothing, and the organizer still has the card.
 *   E  The credit alert: "$6 for you, $6 for Cam", and Lee, who did not play, gets $14.
 *   F  "Who are you?": A to Z, Alex first, and the first view of a reload has the same order.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
process.env.ORGANIZER_READONLY_PIN = '864209';
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip182-shots');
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
  const b = await boot({ name: 'zip182', port: Number(process.env.E2E_PORT) || 5482, seedIso: '2026-12-22T14:00:00.000Z', nowMs: Date.parse('2026-12-22T20:00:00.000Z') });
  const dash = () => b.call('GET', '/api/admin/dashboard');
  const gone = (loc, timeout = 12000) => loc.first().waitFor({ state: 'detached', timeout });
  try {
    for (const sw of ['venmo-auto-paid', 'venmo-request', 'alert-cards', 'after-game-card', 'guest-spot']) await b.call('PUT', `/api/admin/${sw}-switch`, { on: true });
    await b.stage('zip182_start');
    // Somebody who owes, for the card with an X and an Undo (B).
    const over = (await dash()).sessions.find((s) => s.id === '00000133-0000-4000-8000-000000000002');
    await b.call('POST', `/api/admin/sessions/${over.id}/payment`, { playerId: over.roster.find((r) => r.name === 'Sage').playerId, paid: false });
    const second = (page) => page.locator('[data-venmo-card]');

    for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]])
      await check(`A ${scheme} ${width}: who, how much, which game, and only an X`, async () => {
        const { page, ctx, errors } = await b.adminHome({ width, scheme, dsf: 2 });
        await second(page).waitFor({ timeout: 10000 });
        const t = flat(await second(page).innerText());
        assert(/^\$14\.00 from Parker Fake Already paid · Wed, Dec 23$/.test(t), t);
        assert((await second(page).locator('button, a').count()) === 1 && (await second(page).locator('[data-dismiss]').count()) === 1, 'only the X');
        await b.noWider(page, 'admin Home');
        await second(page).screenshot({ path: path.join(SHOTS, `A-${scheme}-${width}.png`) });
        if (width === 390) await page.screenshot({ path: path.join(SHOTS, `A-home-${scheme}.png`) });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });

    // The calm preview leaves the "haven't paid" cards out; ?alerts=all is Home as on live.
    const home = async (opts) => {
      const p = await b.adminHome(opts);
      await p.page.goto(`${b.BASE}/admin?alerts=all`);
      await p.page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
      return p;
    };
    const one = await home({});
    const two = await home({ scheme: 'dark' });
    const owed = (page) => page.locator('[data-vr-card]');
    await check('B an X on one phone: gone on the other open phone by itself; Undo brings it back on both; the badge agrees', async () => {
      await owed(one.page).waitFor({ timeout: 10000 });
      const badge = (page) => page.locator('.tabbar button, .tab-bar button').first().innerText().then(flat);
      const before = await badge(two.page);
      await owed(one.page).locator('[data-dismiss]').click();
      await gone(owed(one.page), 2000);
      await one.page.getByRole('button', { name: 'Undo' }).last().click();
      await owed(one.page).waitFor({ timeout: 2000 });
      await owed(two.page).waitFor({ timeout: 12000 });
      await one.page.waitForTimeout(900);
      assert((await dash()).alertsClosed.length === 0, 'Undo did not reach the site');
      await owed(one.page).locator('[data-dismiss]').click();
      await gone(owed(two.page));
      assert((await badge(two.page)) !== before && (await badge(one.page)) === (await badge(two.page)), `${before} / ${await badge(one.page)} / ${await badge(two.page)}`);
      // Opened again on the site (Undo on another phone): back here by itself.
      const [x] = (await dash()).alertsClosed;
      await b.call('POST', '/api/admin/alerts-dismiss', { open: [{ key: x.slice(0, x.lastIndexOf('#')), token: x.slice(x.lastIndexOf('#') + 1) }] });
      await owed(two.page).waitFor({ timeout: 12000 });
      await owed(one.page).waitFor({ timeout: 12000 });
      await owed(two.page).locator('[data-dismiss]').click();
      await gone(owed(one.page));
      await two.page.reload();
      await second(two.page).waitFor({ timeout: 15000 });
      assert((await owed(two.page).count()) === 0, 'back after a reload');
    });
    await check('A the X on the second payment: gone on both phones, no money moved', async () => {
      const money = async () => JSON.stringify((await dash()).sessions.map((s) => s.roster.map((r) => [r.name, r.paymentStatus, r.owesCents])));
      const before = await money();
      await one.page.waitForTimeout(900);
      await second(one.page).locator('[data-dismiss]').click();
      await gone(second(one.page), 3000);
      await gone(second(two.page));
      assert((await money()) === before, 'money changed');
      assert(!(await dash()).venmoCards, 'the card is still on the site');
    });
    await b.stage('zip182_start');
    await b.call('POST', `/api/admin/sessions/${over.id}/payment`, { playerId: over.roster.find((r) => r.name === 'Sage').playerId, paid: false });

    await check('C the read-only PIN: hidden on that phone only, nothing sent, the organizer still has it', async () => {
      const p = await b.newPage({});
      const r = await p.ctx.request.post(b.BASE + '/api/admin/login', { data: { pin: process.env.ORGANIZER_READONLY_PIN }, headers: { Origin: b.BASE } });
      assert(r.ok(), `read-only sign in: ${r.status()}`);
      const sent = [];
      p.page.on('request', (q) => q.method() !== 'GET' && sent.push(q.url()));
      await p.page.goto(`${b.BASE}/admin?alerts=all`);
      await owed(p.page).waitFor({ timeout: 20000 });
      assert((await second(p.page).count()) === 0, 'the read-only PIN sees who paid');
      await owed(p.page).locator('[data-dismiss]').click();
      await gone(owed(p.page), 3000);
      await p.page.waitForTimeout(1500);
      await p.page.reload();
      await p.page.locator('.tabbar, .tab-bar').first().waitFor({ timeout: 20000 });
      await p.page.waitForTimeout(1500);
      assert((await owed(p.page).count()) === 0, 'back on the helper’s own phone');
      assert(!sent.some((u) => u.includes('alerts-dismiss')), sent.join(', '));
      assert((await dash()).alertsClosed.length === 0, 'the organizer’s list changed');
      const a = await home({});
      await owed(a.page).waitFor({ timeout: 10000 });
      assert((await owed(a.page).count()) === 1, 'the organizer lost the card');
      await a.ctx.close();
      await p.ctx.close();
    });
    await one.ctx.close();
    await two.ctx.close();

    for (const scheme of ['light', 'dark'])
      await check(`E ${scheme}: the credit alert says whose money it is`, async () => {
        for (const [who, title, sub] of [
          ['Parker', '$12 back to your credit', 'Tue, Dec 22: $6 for you, $6 for Cam (final price $8, 7 played)'],
          ['Rowan', '$26 back to your credit', 'Tue, Dec 22: $6 for you, $6 for Kit, $14 for Lee (final price $8, 7 played)'],
        ]) {
          const p = await b.playerPage(who, { scheme, width: who === 'Rowan' ? 320 : 390, dsf: 2 });
          const card = p.page.locator('[data-after-game]');
          await card.waitFor({ timeout: 10000 });
          const t = flat(await card.innerText());
          assert(t === `${title} ${sub}`, t);
          await b.noWider(p.page, 'player Home');
          await card.screenshot({ path: path.join(SHOTS, `E-${who}-${scheme}.png`) });
          await p.ctx.close();
        }
      });

    await check('G View as: the same order as "Who are you?"', async () => {
      const p = await b.adminHome({});
      await p.page.getByRole('button', { name: /^View as/ }).first().click();
      const names = p.page.locator('dialog[open] .name-grid button');
      await names.first().waitFor({ timeout: 10000 });
      const got = (await names.allInnerTexts()).map(flat).join();
      assert(got === 'Alex,Christopher Vanderberg,Parker,Quinn,Reese,Rowan,Sage,Vic,Wren,Zoe', got);
      await p.ctx.close();
    });

    await check('F "Who are you?" A to Z, Alex first; the instant first view of a reload has the same order', async () => {
      const want = ['Alex', 'Christopher Vanderberg', 'Parker', 'Quinn', 'Reese', 'Rowan', 'Sage', 'Vic', 'Wren', 'Zoe'];
      const p = await b.newPage({ dsf: 2 });
      await p.page.goto(b.BASE + '/');
      const names = p.page.locator('.name-grid button');
      await names.first().waitFor({ timeout: 30000 });
      const list = async () => (await names.allInnerTexts()).map(flat).filter((x) => want.includes(x));
      assert((await list()).join() === want.join(), (await list()).join());
      await p.page.screenshot({ path: path.join(SHOTS, 'F-names.png') });
      await names.filter({ hasText: 'Vic' }).click();
      await p.page.locator('.schedule').first().waitFor({ timeout: 20000 });
      await p.page.waitForTimeout(1500);
      const saved = await p.page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).filter((x) => x && x.includes('"players"')).map((x) => JSON.parse(x).view.players.map((y) => y.name)));
      assert(saved.length === 1 && saved[0].join() === want.join(), JSON.stringify(saved));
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
