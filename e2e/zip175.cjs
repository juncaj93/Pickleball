/* Zip 175 (🎾175.venmo) in a real browser: the admin Home card for a Venmo payment the site could not match. Light and dark, 390 and 320 px.
 *
 *   node e2e/zip175.cjs      (also run by npm run test:e2e -- zip175)
 *
 *   A  $28.00 from Ryan, who owes $14: ONE amber card "$28.00 from Ryan Smith", the game's date, Mark paid and Ignore, nothing else.
 *   B  Mark paid: the card goes and Ryan is paid. Ignore: the card goes, nothing is marked.
 *   C  A name nobody has: "Pick who" opens that game's Players sheet, the card goes. No game to open: the Money tab.
 *   D  Settings: the line says why. A player's page never shows any of it.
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
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]])
    await check(`A ${scheme} ${width} px: "$28.00 from Ryan Smith", the date, Mark paid and Ignore`, async () => {
      const a = await admin({ scheme, width });
      const c = cards(a.page);
      await c.first().waitFor({ timeout: 10000 });
      assert((await c.count()) === 1, `${await c.count()} cards`);
      assert(squash(await c.locator('.ac-title').innerText()) === '$28.00 from Ryan Smith', await c.locator('.ac-title').innerText());
      assert(squash(await c.locator('.ac-sub').innerText()) === 'Tue, Nov 3', await c.locator('.ac-sub').innerText());
      const buttons = (await c.locator('button, a').allInnerTexts()).map(squash);
      assert(buttons.join('|') === 'Mark paid|Ignore', buttons.join('|'));
      assert(squash(await c.innerText()) === '$28.00 from Ryan Smith Tue, Nov 3 Mark paid Ignore', `only that: ${squash(await c.innerText())}`);
      for (const b of await c.locator('button').all()) {
        const box = await b.boundingBox();
        assert(box.height >= 44, `a button is ${box.height} px high`);
      }
      assert(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page is wider than the phone');
      await c.screenshot({ path: path.join(SHOTS, `A-${scheme}-${width}.png`) });
      if (width === 390) await a.page.screenshot({ path: path.join(SHOTS, `A-home-${scheme}.png`) });
      await a.ctx.close();
    });

  await check('B Mark paid: the card goes, Ryan is paid what he owed', async () => {
    const a = await admin();
    await cards(a.page).locator('[data-venmo-paid]').click();
    await gone(a.page);
    await a.page.waitForTimeout(800);
    const seat = await seatOf('Ryan');
    assert(seat.paymentStatus === 'paid' && !seat.selfPaid && seat.owesCents === 0, JSON.stringify(seat));
    assert(!(await dash()).venmoCards, 'the row is gone');
    await a.ctx.close();
  });

  await check('B Ignore: the card goes, nothing is marked', async () => {
    await mail({ payer: 'Cafe Owner', amountCents: 650, note: null });
    const a = await admin();
    assert(squash(await cards(a.page).innerText()) === '$6.50 from Cafe Owner Pick who Ignore', squash(await cards(a.page).innerText()));
    await cards(a.page).locator('[data-venmo-ignore]').click();
    await gone(a.page);
    await a.page.waitForTimeout(800);
    assert(!(await dash()).venmoCards, 'the row is gone');
    await a.ctx.close();
  });

  await check('C Pick who: opens that game’s Players sheet, the card goes', async () => {
    await mail({ payer: 'Quill Nobody', amountCents: 1400, note: 'Pickleball Tue Nov 3 - Quill' });
    const a = await admin();
    await cards(a.page).locator('[data-venmo-pick]').click();
    const sheet = a.page.locator('dialog.sheet[open]');
    await sheet.waitFor({ timeout: 8000 });
    const text = squash(await sheet.innerText());
    assert(/Tue, Nov 3/.test(text) && /Ryan/.test(text), text.slice(0, 200));
    await a.page.waitForTimeout(800);
    await a.page.screenshot({ path: path.join(SHOTS, 'C-sheet.png') });
    assert((await cards(a.page).count()) === 0, 'the card is still there');
    assert(!(await dash()).venmoCards, 'the row is gone');
    await a.ctx.close();
  });

  await check('C no game to open: Pick who goes to the Money tab', async () => {
    await mail({ payer: 'Quill Nobody', amountCents: 1400, note: null });
    const a = await admin();
    await cards(a.page).locator('[data-venmo-pick]').click();
    await a.page.waitForTimeout(1200);
    const on = squash(await a.page.locator('.tabbar [aria-current], .tabbar [aria-selected="true"]').first().innerText());
    assert(/Money/.test(on), `the tab is ${on}`);
    await a.ctx.close();
  });

  await check('D Settings says why; a player never sees it', async () => {
    await mail({ payer: 'Quill Nobody', amountCents: 1400, note: 'Pickleball Tue Nov 3 - Quill' });
    const line = (await (await areq.get(`${BASE}/api/admin/venmo-status`)).json()).line;
    assert(/\$14\.00: ignored \(not in the group\)$/.test(line), line);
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
