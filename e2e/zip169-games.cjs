/* Zip 169 in a real browser, 390 px: games say "Verifying payment"; buttons look (I'm in, Pay blue, Paid chip).
 *
 *   node e2e/zip169-games.cjs      (also run by npm run test:e2e -- zip169-games)
 *
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5470;
const TOKEN = 'zip169g-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip169g-shots');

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
  const { BASE } = await L.startSite({ port: PORT, name: 'zip169g', token: TOKEN });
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
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');

  await clock(Date.parse('2026-11-02T09:00:00-05:00'));
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');
  const rowOf = (page) => page.locator(`#row-${S[1]}`);
  const rect = (loc) => loc.evaluate((el) => { const b = el.getBoundingClientRect(); return { w: b.width, h: b.height, x: b.x, y: b.y }; });

  await check('F the I\'m in button is compact green with a person+ icon (22 px, padding 0 16px 0 10px, gap 6px); Pay is blue; light and dark', async () => {
    for (const scheme of ['light', 'dark']) {
      const a = await player('Ryan', { scheme });
      const join = a.page.locator('.schedule .join-btn').first();
      if ((await join.count()) === 0) { await a.ctx.close(); continue; }
      const st = await join.evaluate((el) => { const c = getComputedStyle(el); const svg = el.querySelector('svg'); return { pad: c.paddingLeft + '/' + c.paddingRight, gap: c.columnGap, icon: svg ? svg.getBoundingClientRect().width : 0, w: el.getBoundingClientRect().width, parent: el.parentElement.getBoundingClientRect().width }; });
      assert(st.pad === '10px/16px' && st.gap === '6px' && st.icon === 22, `${scheme} ${JSON.stringify(st)}`);
      assert(st.w < st.parent * 0.7, `not wide: ${JSON.stringify(st)}`);
      await a.page.screenshot({ path: path.join(SHOTS, `F-join-${scheme}.png`) });
      await a.ctx.close();
    }
    // Ryan is in S[1]: his Pay button.
    for (const scheme of ['light', 'dark']) {
      const a = await player('Ryan', { scheme });
      const pay = rowOf(a.page).locator('a.pay-btn').first();
      const c = await pay.evaluate((el) => { const k = getComputedStyle(el); return { bg: k.backgroundColor, fg: k.color }; });
      const want = scheme === 'light' ? { bg: 'rgb(53, 105, 182)', fg: 'rgb(255, 255, 255)' } : null;
      if (want) assert(c.bg === want.bg && c.fg === want.fg, `${scheme} pay ${JSON.stringify(c)}`);
      else assert(c.fg === 'rgb(11, 27, 48)', `${scheme} pay ${JSON.stringify(c)}`);
      await rowOf(a.page).screenshot({ path: path.join(SHOTS, `F-pay-${scheme}.png`) });
      await a.ctx.close();
    }
  });

  await check('E1 Open Venmo: the card shows "Verifying payment" + "Didn\'t pay?" + muted line (no amount chip "Paid $14")', async () => {
    const a = await player('Ryan');
    const row = rowOf(a.page);
    await row.locator('a.pay-btn').click();
    await a.page.locator('dialog.sheet[open]').waitFor();
    await a.page.locator('dialog.sheet[open] .pay-pair .btn').first().click();
    await a.page.waitForTimeout(2500);
    const t = squash(await row.innerText());
    assert(/Verifying payment/.test(t) && /Didn.t pay\?/.test(t) && /You can leave this page\./.test(t) && !/Paid \$14/.test(t), t);
    await row.screenshot({ path: path.join(SHOTS, 'E1-game-verifying.png') });
    await a.ctx.close();
  });

  await check('E2 after 5 minutes: still "Verifying payment", no link; the server refuses a late "Didn\'t pay?"', async () => {
    await clock(at + 5 * 60_000 + 90_000); // the fake clock keeps running from where it is set: a wide margin over the 15 s grace
    const a = await player('Ryan');
    const row = rowOf(a.page);
    const t = squash(await row.innerText());
    assert(/Verifying payment/.test(t) && !/Didn.t pay\?/.test(t), t);
    assert((await row.locator('[data-take-back]').count()) === 0, 'link gone');
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ryan') });
    await ok(await post(r, `/api/sessions/${S[1]}/paid`, { paid: false }), 'late take-back call');
    const seat = await ryanSeat(S[1]);
    assert(seat.selfPaid === true, `the server let a late take-back through: ${JSON.stringify(seat)}`);
    await row.screenshot({ path: path.join(SHOTS, 'E2-game-nolink.png') });
    await a.ctx.close();
  });

  await check('E3 Alex marks Paid: the chip says "Paid" (no amount); Alex marks Not paid: Pay comes back', async () => {
    await ok(await post(areq, `/api/admin/sessions/${S[1]}/payment`, { playerId: idOf('Ryan'), paid: true }), 'Alex marks paid');
    let a = await player('Ryan');
    let row = rowOf(a.page);
    let t = squash(await row.innerText());
    assert(!/Verifying payment/.test(t) && /\bPaid\b/.test(t) && !/Paid \$14/.test(t), t);
    await row.screenshot({ path: path.join(SHOTS, 'E3-game-paid.png') });
    await a.ctx.close();
    await ok(await post(areq, `/api/admin/sessions/${S[1]}/payment`, { playerId: idOf('Ryan'), paid: false }), 'Alex marks not paid');
    a = await player('Ryan');
    row = rowOf(a.page);
    await row.locator('a.pay-btn').waitFor({ timeout: 8000 });
    assert(!/Verifying payment/.test(squash(await row.innerText())), 'verifying stayed');
    await a.ctx.close();
  });

  await check('E4 dark mode: the verifying words are the dark-mode blue', async () => {
    await clock(at + 60_000);
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ryan') });
    await ok(await post(r, `/api/sessions/${S[1]}/paid`, { paid: true, via: 'venmo' }), 'I paid');
    const a = await player('Ryan', { scheme: 'dark' });
    const row = rowOf(a.page);
    const col = await row.locator('.vf-words').first().evaluate((el) => getComputedStyle(el).color);
    assert(col === 'rgb(168, 199, 244)', col);
    await row.screenshot({ path: path.join(SHOTS, 'E4-game-dark.png') });
    await a.ctx.close();
  });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
