/* Zip 167 in a real browser, 390 px: "Didn't pay" takes back an I paid for 5 minutes (Open Venmo, then backed out).
 *
 *   node e2e/zip167.cjs      (also run by npm run test:e2e -- zip167)
 *
 *   A  Ryan taps Pay, Open Venmo (the sheet closes, "Paid $14"): a small "Didn't pay" link shows next to the Paid chip.
 *   B  Tapping it: no dialog, Pay is back as the main action, he owes $14 again, and Alex's Check card never shows (even after 6 minutes).
 *   C  A second I paid, 5 minutes later: the link is gone from his card; Alex's Check card is the only answer.
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5467;
const TOKEN = 'zip167-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip167-shots');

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
  const { BASE } = await L.startSite({ port: PORT, name: 'zip167', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
  const dash = async () => (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  const ryanSeat = async (sid) => (await dash()).sessions.find((x) => x.id === sid).roster.find((r) => r.name === 'Ryan');
  let at = Date.parse('2026-11-02T09:00:00-05:00');
  const clock = async (ms) => {
    at = ms;
    await w.clock(new Date(ms).toISOString());
  };

  async function player(name, { width = 390, scheme = 'light', query = '/?paysheet=on' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pb_games_filter', 'all');
      } catch {}
    });
    const page = await ctx.newPage();
    await page.goto(BASE + query);
    await page.locator('.schedule article, .tc').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    return { ctx, page };
  }
  async function admin({ scheme = 'light', width = 390 } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await post(ctx.request, '/api/admin/login', { pin: L.PIN });
    const page = await ctx.newPage();
    await page.goto(BASE + '/admin');
    await page.locator('.tabbar').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    return { ctx, page };
  }
  const checkCards = (page) => page.locator('[data-pay-check]');

  await clock(Date.parse('2026-11-02T09:00:00-05:00'));
  // Live has Alert cards ON for everyone (docs/STAGE_NOTES.md, Zip 13 Q4); the fake world starts with them off (plain cards).

  await check('A Open Venmo, back out: the card says "Verifying payment" with a small "Didn\'t pay?" link (44 px tap area; Zip 169 look)', async () => {
    const a = await player('Ryan');
    const row = a.page.locator(`#row-${S[1]}`);
    await row.locator('a.pay-btn').click();
    await a.page.locator('dialog.sheet[open]').waitFor();
    await a.page.waitForTimeout(450); // a person's pace: the double tap guard drops a faster second tap
    await a.page.locator('dialog.sheet[open] .pay-pair .btn').first().click();
    await a.page.waitForTimeout(2500);
    assert(/Verifying payment/.test(squash(await row.innerText())), squash(await row.innerText()));
    const link = row.locator('[data-take-back]');
    assert((await link.count()) === 1, 'the link');
    assert(squash(await link.innerText()) === 'Didn’t pay?', await link.innerText());
    const h = await link.evaluate((el) => parseFloat(getComputedStyle(el, '::before').height));
    assert(h >= 44, `tap area ${h}`);
    await a.page.screenshot({ path: path.join(SHOTS, 'A-link.png') });
    await a.ctx.close();
  });

  await check('B tapping it: no dialog, Pay is back, owes $14 again, Alex\'s Check card never shows', async () => {
    const a = await player('Ryan');
    const row = a.page.locator(`#row-${S[1]}`);
    await row.locator('[data-take-back]').click();
    await a.page.waitForTimeout(300);
    assert((await a.page.locator('dialog[open]').count()) === 0, 'a dialog opened');
    await row.locator('a.pay-btn').waitFor({ timeout: 8000 });
    assert(/\$14/.test(squash(await row.innerText())), squash(await row.innerText()));
    assert((await row.locator('[data-take-back]').count()) === 0, 'the link stayed');
    const seat = await ryanSeat(S[1]);
    assert(seat.paymentStatus === 'unpaid' && seat.selfPaid === false, JSON.stringify(seat));
    await a.page.screenshot({ path: path.join(SHOTS, 'B-pay-back.png') });
    await a.ctx.close();
    await clock(at + 6 * 60_000);
    const adm = await admin();
    assert((await checkCards(adm.page).count()) === 0, 'Alex still has a Check card');
    await adm.ctx.close();
  });

  await check('C after 5 minutes the link is gone (still "Verifying payment"); Alex\'s Check card is the only answer', async () => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ryan') });
    await ok(await post(r, `/api/sessions/${S[1]}/paid`, { paid: true, via: 'venmo' }), 'I paid (Open Venmo)');
    await clock(at + 5 * 60_000 + 20_000);
    const a = await player('Ryan');
    const row = a.page.locator(`#row-${S[1]}`);
    assert(/Verifying payment/.test(squash(await row.innerText())), squash(await row.innerText()));
    assert((await row.locator('[data-take-back]').count()) === 0, 'the link is still there');
    await a.ctx.close();
    const adm = await admin();
    await checkCards(adm.page).first().waitFor({ timeout: 10000 });
    assert((await checkCards(adm.page).count()) === 1, 'one Check card');
    await adm.ctx.close();
  });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
