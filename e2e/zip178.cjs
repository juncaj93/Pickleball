/* Zip 178 (🎾178.saved-x): an alert closed with an X stays closed on every phone, in a real browser.
 *
 *   node e2e/zip178.cjs      (also run by npm run test:e2e -- zip178)
 *   A  View as a player, X on "Credit adjusted": gone there, and gone on that player's own phone with empty storage.
 *   B  A new adjustment shows again; an X on one phone hides it on the player's other phone.
 *   C  What a phone already remembered is sent up once, so a second phone does not show the old alert.
 */
const { boot, assert, sleep } = require('./zip74-boot.cjs');

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  const b = await boot({ port: Number(process.env.E2E_PORT) || 5478, name: 'zip178', calm: false });
  try {
    await b.call('PUT', '/api/admin/alert-cards-switch', { on: true });
    await b.call('PUT', '/api/admin/adjust-credit-switch', { on: true });
    const dash = await b.call('GET', '/api/admin/dashboard');
    const adjust = async (id, cents, reason) => {
      const d = await b.call('GET', '/api/admin/dashboard');
      const name = d.players.find((p) => p.id === id).name;
      const phone = await b.phone(name);
      const seen = (await phone.group()).credit.balanceCents;
      await phone.ctx.close();
      await b.call('POST', `/api/admin/players/${id}/credit-adjust`, { direction: 'add', cents, reason, seen });
    };
    const card = (page) => page.locator('[data-adjust-home]');
    const x = (page) => page.locator('[data-adjust-home] [data-dismiss]');
    const settle = async (page) => {
      await page.locator('.schedule article').first().waitFor({ timeout: 30000 });
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(600);
    };
    const saved = async (who, n) => {
      for (let i = 0; i < 40; i++) {
        const phone = await b.phone(who);
        const got = ((await phone.group()).dismissed ?? []).length;
        await phone.ctx.close();
        if (got >= n) return;
        await sleep(250);
      }
      throw new Error(`${who}: not saved on the site`);
    };
    // The adjustment card only shows without a Pay card: Wren taps I paid for what she owes.
    const wren = await b.phone('Wren');
    for (const o of (await wren.group()).owed) await wren.post(`/api/sessions/${o.sessionId}/paid`, { paid: true, cents: o.amountCents });
    assert((await wren.group()).payDue.length === 0, 'Wren still has a Pay card');
    await wren.ctx.close();
    const who = { id: wren.id, name: 'Wren' };
    await adjust(who.id, 500, 'first');

    await check(`A View as ${who.name}: X, then gone on their own phone with empty storage`, async () => {
      const own = await b.pickedPage(who.name);
      assert((await card(own.page).count()) === 1, 'the card shows on their phone first');
      await own.ctx.close();
      const org = await b.newPage({ organizer: true });
      await org.page.goto(`${b.BASE}/admin`);
      await org.page.locator('.tabbar').waitFor({ timeout: 30000 });
      await org.page.locator('.topbar-btn', { hasText: 'View as' }).click();
      await org.page.locator('.name-grid button', { hasText: new RegExp(`^${who.name}$`) }).click();
      await settle(org.page);
      await x(org.page).click();
      assert((await card(org.page).count()) === 0, 'gone at once in View as');
      await saved(who.name, 1);
      const mine = await org.page.evaluate(() => localStorage.getItem('pb_adjust_seen'));
      assert(mine === null, `View as wrote nothing to the organizer's phone memory: ${mine}`);
      assert(!org.errors.length, org.errors.join(' | '));
      await org.ctx.close();
      const fresh = await b.pickedPage(who.name);
      assert((await card(fresh.page).count()) === 0, 'still gone on a fresh phone');
      await fresh.ctx.close();
    });

    await check('B a new adjustment shows again; an X on one phone hides it on the other', async () => {
      await adjust(who.id, 300, 'second');
      const one = await b.pickedPage(who.name);
      const two = await b.pickedPage(who.name);
      assert((await card(one.page).count()) === 1 && (await card(two.page).count()) === 1, 'the new one shows on both');
      await x(one.page).click();
      await saved(who.name, 2);
      await two.page.reload();
      await settle(two.page);
      assert((await card(two.page).count()) === 0, 'gone on the second phone');
      await one.ctx.close();
      await two.ctx.close();
    });

    await check('C an old phone-only memory is sent up once', async () => {
      await adjust(who.id, 200, 'third');
      const phone = await b.phone(who.name);
      const at = (await phone.group()).credit.history.find((e) => e.cents === 200 && e.note === 'third').at;
      await phone.ctx.close();
      const old = await b.pickedPage(who.name);
      assert((await card(old.page).count()) === 1, 'shows before the old memory');
      await old.page.evaluate((v) => localStorage.setItem('pb_adjust_seen', v), JSON.stringify([`${at}:200`]));
      await old.page.reload();
      await settle(old.page);
      assert((await card(old.page).count()) === 0, 'hidden by the phone memory');
      await saved(who.name, 3);
      const sent = await old.page.evaluate(() => localStorage.getItem('pb_dismiss_sent'));
      assert(sent && sent.includes(`adjust:${at}:200`), `marked sent: ${sent}`);
      await old.ctx.close();
      const fresh = await b.pickedPage(who.name);
      assert((await card(fresh.page).count()) === 0, 'gone on a fresh phone');
      await fresh.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
