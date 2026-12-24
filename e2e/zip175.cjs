/* Zip 175 (🎾175.venmo) in a real browser: the admin Home card for a Venmo payment the site could not match. Light and dark, 390 and 320 px.
 *
 *   node e2e/zip175.cjs      (also run by npm run test:e2e -- zip175)
 *
 *   A  $28 from Ryan, who owes $14: ONE amber card "Ryan Smith sent $28", why, Apply to a game and Ignore. No Apply where nothing fits. (Zip 186's words.)
 *   B  A name nobody has, with the site's note: Apply to a game, who it is for, Apply: the card goes and Ryan is paid.
 *   C  Money that is not pickleball: no card (Alex, Dec 23).
 *   D  A player's page never shows any of it.
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5475;
const TOKEN = 'zip175-setup-token-0123456789';
const SECRET = 'zip175-e2e-secret-0123456789abcdef0123456789';
process.env.VENMO_MAIL_SECRET = SECRET;
const SHOTS = path.join(L.ROOT, '.data', 'zip175-shots');

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 900)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip175', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const now = Date.parse('2026-11-02T09:00:00-05:00');
  await w.clock(new Date(now).toISOString());
  const dash = async () => (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  const seatOf = async (name) => (await dash()).sessions.find((x) => x.id === S[1]).roster.find((r) => r.name === name);
  let id = 175000000;
  const mail = async (body) => {
    const r = await fetch(`${BASE}/api/cron/venmo-email`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Venmo-Secret': SECRET }, body: JSON.stringify({ kind: 'payment', txnId: String(++id), amountCents: 2800, payer: 'Ryan Smith', note: 'Pickleball Tue Nov 3 - Ryan', paidAtMs: now, ...body }) });
    return r.json();
  };
  async function admin({ scheme = 'light', width = 390 } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
    await post(ctx.request, '/api/admin/login', { pin: L.PIN });
    const page = await ctx.newPage();
    await page.goto(BASE + '/admin');
    await page.locator('.tabbar').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    return { ctx, page };
  }
  const cards = (page) => page.locator('[data-venmo-card]');
  const gone = (page) => cards(page).first().waitFor({ state: 'detached', timeout: 8000 });
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');
  await ok(await put(areq, '/api/admin/venmo-auto-paid-switch', { on: true }), 'Venmo auto-paid on');

  assert((await mail({})).reason === 'amount', 'the $28 for a $14 seat is not marked');
  const vp = (loc, tag) => loc.locator(`[data-vp="${tag}"]`).first();
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]])
    await check(`A ${scheme} ${width} px: "Ryan Smith sent $28", why, Apply to a game and Ignore`, async () => {
      const a = await admin({ scheme, width });
      const c = cards(a.page);
      await c.first().waitFor({ timeout: 10000 });
      await vp(c, 'pick').waitFor({ timeout: 10000 });
      assert((await c.count()) === 1, `${await c.count()} cards`);
      assert(squash(await c.innerText()) === 'Ryan Smith sent $28 Today · amount did not match Apply to a game Ignore', `only that: ${squash(await c.innerText())}`);
      for (const b of await c.locator('button:not(.ac-x)').all()) {
        const box = await b.boundingBox();
        assert(box.height >= 44, `a button is ${box.height} px high`);
      }
      assert(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page is wider than the phone');
      await c.screenshot({ path: path.join(SHOTS, `A-${scheme}-${width}.png`) });
      if (width === 390) await a.page.screenshot({ path: path.join(SHOTS, `A-home-${scheme}.png`) });
      await a.ctx.close();
    });

  await check('A an amount that fits nothing has no Apply, for anybody; nothing is marked', async () => {
    const a = await admin();
    await vp(cards(a.page), 'pick').click();
    await a.page.waitForTimeout(500);
    const seat = await seatOf('Ryan');
    assert(seat.paymentStatus !== 'paid', JSON.stringify(seat));
    const text = squash(await cards(a.page).innerText());
    assert(!/Tue, Nov 3 Ryan owes/.test(text), text);
    await vp(cards(a.page), 'cancel').click();
    await vp(cards(a.page), 'ignore').click();
    await gone(a.page);
    await a.page.waitForTimeout(800);
    assert(!(await dash()).venmoCards, 'the row is gone');
    await a.ctx.close();
  });

  await check('B a card Alex can apply: the card goes, Ryan is paid what he owed', async () => {
    await mail({ payer: 'Quill Nobody', amountCents: 1400, note: 'Pickleball Tue Nov 3 - Quill' });
    const a = await admin();
    const c = cards(a.page);
    await c.waitFor({ timeout: 10000 });
    await vp(c, 'pick').click();
    await c.locator('[data-vp="person"]').filter({ hasText: 'Ryan' }).click();
    await a.page.screenshot({ path: path.join(SHOTS, 'B-list.png') });
    await c.locator('[data-vp-game="Tue, Nov 3"] [data-vp="apply"]').click();
    await gone(a.page);
    await a.page.waitForTimeout(800);
    const seat = await seatOf('Ryan');
    assert(seat.paymentStatus === 'paid' && !seat.selfPaid && seat.owesCents === 0, JSON.stringify(seat));
    assert(!(await dash()).venmoCards, 'the row is gone');
    await a.ctx.close();
  });

  await check('C money that is not pickleball: no card', async () => {
    const r = await mail({ payer: 'Cafe Owner', amountCents: 650, note: null });
    assert(r.result === 'no_match', JSON.stringify(r));
    assert(!(await dash()).venmoCards, 'a card for the coffee');
  });

  await check('D a player never sees who sent money', async () => {
    await mail({ payer: 'Quill Nobody', amountCents: 1400, note: 'Pickleball Tue Nov 3 - Quill' });
    assert((await dash()).venmoCards.length === 1, 'one card');
    const pctx = await browser.newContext({ viewport: { width: 390, height: 900 }, userAgent: L.UA });
    await post(pctx.request, '/api/me', { playerId: idOf('Ryan') });
    const p = await pctx.newPage();
    await p.goto(BASE + '/');
    await p.locator('.schedule article').first().waitFor({ timeout: 20000 });
    assert(!/Quill Nobody/.test(await p.content()), 'a player sees the payer');
    await pctx.close();
  });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
