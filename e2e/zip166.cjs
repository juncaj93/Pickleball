/* Zip 166: the round exit button + Drop out popup, no calendar button before game day, and the clean money row, in a real browser.
 *
 *   node e2e/zip166.cjs      (also run by npm run test:e2e)
 *
 * Starts its own dev server with a fresh fake group (e2e/layout-lib.cjs). Nothing here touches the live site.
 * Set LAYOUT_SHOTS=<folder> to also save pictures.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5372;
const TOKEN = 'zip166-setup-token-0123456789';
const SHOTS = process.env.LAYOUT_SHOTS || '';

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
const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();

async function main() {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip166', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
  const row = (page, sid) => page.locator(`#row-${sid}`);

  async function open(name, { width = 390, scheme = 'light' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pb_games_filter', 'all');
      } catch {}
    });
    const page = await ctx.newPage();
    await page.goto(BASE + '/?paysheet=on');
    await page.locator('.schedule article').first().waitFor();
    for (let i = 0; i < 6; i++) {
      const more = page.getByRole('button', { name: /^More (games|sessions)/ });
      if (!(await more.count())) break;
      await more.first().click();
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(400);
    return { ctx, page };
  }
  const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) : Promise.resolve());

  // Setup: Pia has $5 of credit and signs up (Pay $9, Credit $5 used); Brandon pays another way and signs up; Wren paid Thursday's game.
  const potOf = async (n) => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    return (await (await r.get(`${BASE}/api/group`)).json()).credit.balanceCents;
  };
  await ok(await put(areq, '/api/admin/adjust-credit-switch', { on: true }), 'adjust credit on');
  await ok(await post(areq, `/api/admin/players/${idOf('Pia')}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Test credit', seen: await potOf('Pia') }), 'credit for Pia');
  const joinAs = async (n, sid) => ok(await post((await (async () => { const c = await browser.newContext(); await post(c.request, '/api/me', { playerId: idOf(n) }); return c; })()).request, `/api/sessions/${sid}/join`, {}), `${n} joins`);
  await joinAs('Pia', S[1]);
  await ok(await post(areq, `/api/admin/players/${idOf('Pia')}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Test credit', seen: await potOf('Pia') }), 'more credit for Pia');
  await joinAs('Pia', S[6]);
  await ok(await put(areq, `/api/admin/players/${idOf('Brandon')}/pays-another-way`, { on: true }), 'Brandon pays another way');
  await joinAs('Brandon', S[1]);
  await w.clock('2026-11-02T09:00:00-05:00');

  for (const width of [375, 393, 430])
    for (const scheme of ['light', 'dark']) {
      await check(`Ryan ${width} ${scheme}: exit button instead of Drop out; no calendar button; Pay $14 alone; no chip, no I paid`, async () => {
        const { ctx, page } = await open('Ryan', { width, scheme });
        for (const sid of [S[1], S[2]]) {
          const r = row(page, sid);
          assert((await r.locator('[data-exit]').count()) === 1, `exit button on ${sid}`);
          assert((await r.locator('.drop-link').count()) === 0, 'a Drop out link is still there');
          assert((await r.locator('.z9-joined, .cal-icon-link, [data-card-calendar]').count()) === 0, 'a calendar button is still there');
          assert((await r.locator('[data-owe]').count()) === 0, 'the due chip is still there');
          assert(!/I paid/.test(await r.innerText()), 'I paid on the card');
          assert(squash(await r.locator('a.pay-btn').innerText()) === 'Pay $14', `Pay: ${await r.locator('a.pay-btn').innerText()}`);
          const b = await r.locator('[data-exit]').boundingBox();
          assert(Math.abs(b.width - 26) < 0.6 && Math.abs(b.height - 26) < 0.6, `circle ${b.width}x${b.height}`);
          const card = await r.boundingBox();
          assert(b.x + b.width <= card.x + card.width - 8 && b.y >= card.y, 'the button is at the top right of the card');
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing wider than the phone');
        await shot(page, `ryan-${width}-${scheme}`);
        await ctx.close();
      });
    }

  await check('popup: opens in place, title + X + Yes, closes with X, outside tap and Escape; tap area is 44 px', async () => {
    const { ctx, page } = await open('Ryan', { width: 393 });
    const r = row(page, S[1]);
    const btn = r.locator('[data-exit]');
    await btn.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    const b = await btn.boundingBox();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    // 10 px outside the circle but inside the 44 px square (22 px from the center).
    await page.touchscreen.tap(cx - 20, cy);
    const pop = r.locator('[data-exit-pop]');
    await pop.waitFor({ timeout: 3000 });
    assert(squash(await pop.innerText()) === 'Drop out of game? Yes', `popup text: ${squash(await pop.innerText())}`);
    assert((await page.locator('dialog.sheet[open]').count()) === 0, 'the centered dialog opened');
    const pb = await pop.boundingBox();
    const card = await r.boundingBox();
    assert(pb.x >= card.x && pb.x + pb.width <= card.x + card.width + 1, 'popup inside the card width');
    assert(pb.y > b.y + b.height, 'popup under the button');
    const yes = await pop.locator('[data-exit-yes]').boundingBox();
    assert(yes.height >= 46, `Yes ${yes.height}`);
    const x = await pop.locator('[data-exit-close]').boundingBox();
    assert(Math.abs(x.width - 30) < 0.6, 'X is a 30 px circle');
    await shot(page, 'popup-393-light');
    await page.waitForTimeout(450);
    await pop.locator('[data-exit-close]').click();
    assert((await r.locator('[data-exit-pop]').count()) === 0, 'X did not close');
    await page.waitForTimeout(450); // a person's pace (the double tap guard)
    await btn.click();
    await r.locator('[data-exit-pop]').waitFor();
    await page.touchscreen.tap(20, 20);
    await page.waitForTimeout(150);
    assert((await r.locator('[data-exit-pop]').count()) === 0, 'outside tap did not close');
    await page.waitForTimeout(450); // a person's pace (the double tap guard)
    await btn.click();
    await r.locator('[data-exit-pop]').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await r.locator('[data-exit-pop]').count()) === 0, 'Escape did not close');
    // Nobody dropped: still in.
    assert((await r.locator('[data-exit]').count()) === 1, 'still in');
    await ctx.close();
  });

  await check('a live update (someone else joins) while the popup is open: it stays open and focus stays where it was', async () => {
    const { ctx, page } = await open('Ryan', { width: 393 });
    const r = row(page, S[5]);
    await r.locator('[data-exit]').click();
    const yes = r.locator('[data-exit-yes]');
    await yes.waitFor();
    await yes.focus();
    await joinAs('Fa', S[5]);
    await page.waitForTimeout(9000);
    assert((await r.locator('[data-exit-pop]').count()) === 1, 'the popup closed on a live update');
    assert(await yes.evaluate((el) => document.activeElement === el), 'focus left the Yes button');
    await ctx.close();
  });

  await check('Yes drops out (card goes to I\'m in) and Undo brings the seat back', async () => {
    const { ctx, page } = await open('Ryan', { width: 393 });
    const r = row(page, S[2]);
    await r.locator('[data-exit]').click();
    await r.locator('[data-exit-yes]').click();
    await page.waitForTimeout(500);
    assert((await r.locator('[data-join]').count()) === 1, 'the card did not go to I\'m in');
    const undo = page.getByRole('button', { name: /^Undo$/ });
    assert((await undo.count()) >= 1, 'no Undo');
    await undo.first().click();
    await page.waitForTimeout(800);
    assert((await r.locator('[data-exit]').count()) === 1, 'Undo did not bring the seat back');
    await ctx.close();
  });

  await check('credit applied: "$5 credit used" sits inside Pay $9, centered under the amount, no pill', async () => {
    const { ctx, page } = await open('Pia', { width: 393 });
    const r = row(page, S[1]);
    const pay = r.locator('a.pay-btn');
    assert(squash(await pay.innerText()) === 'Pay $9 $5 credit used', `Pay: ${await pay.innerText()}`);
    assert((await pay.getAttribute('aria-label')) === 'Pay $9 with Venmo, $5 credit used', 'spoken label');
    assert((await r.locator('.pchip[data-credit-used]').count()) === 0, 'pill still there');
    const pill = r.locator('[data-credit-used]');
    assert(squash(await pill.innerText()) === '$5 credit used', 'line');
    const a = await pay.boundingBox();
    const c = await pill.boundingBox();
    await shot(page, 'pia-393');
    assert(c.x >= a.x && c.x + c.width <= a.x + a.width && c.y > a.y && c.y + c.height <= a.y + a.height && Math.abs(c.x + c.width / 2 - (a.x + a.width / 2)) < 1, `pay ${JSON.stringify(a)} line ${JSON.stringify(c)}`);
    assert((await r.locator('[data-owe]').count()) === 0 && !/I paid/.test(await r.innerText()), 'chip or I paid');
    await shot(page, 'pia-393');
    await ctx.close();
  });

  for (const width of [375, 393, 430])
    await check(`next week's card ${width}: the credit line stays inside Pay $9`, async () => {
      const { ctx, page } = await open('Pia', { width });
      const r = row(page, S[6]);
      const a = await r.locator('a.pay-btn').boundingBox();
      const c = await r.locator('[data-credit-used]').boundingBox();
      await shot(page, `pia-next-${width}`);
      assert(c.x >= a.x && c.x + c.width <= a.x + a.width && c.y > a.y && c.y + c.height <= a.y + a.height && Math.abs(c.x + c.width / 2 - (a.x + a.width / 2)) < 1, `pay ${JSON.stringify(a)} line ${JSON.stringify(c)}`);
      await ctx.close();
    });

  await check('Pays another way: Pay $14 with I paid beside it', async () => {
    const { ctx, page } = await open('Brandon', { width: 393 });
    const r = row(page, S[1]);
    assert(squash(await r.locator('a.pay-btn').innerText()) === 'Pay $14', 'Pay');
    const ip = r.getByRole('button', { name: 'I paid' });
    assert((await ip.count()) === 1, 'I paid is gone');
    const a = await r.locator('a.pay-btn').boundingBox();
    const c = await ip.boundingBox();
    assert(c.x >= a.x + a.width && Math.abs(c.y + c.height / 2 - (a.y + a.height / 2)) < 12, 'I paid is not on the Pay row');
    assert((await r.locator('[data-owe]').count()) === 0, 'chip');
    await shot(page, 'brandon-393');
    await ctx.close();
  });

  await check('paid: the pill only ("Paid", Zip 169: no amount), exit button there, popup carries the credit sentence', async () => {
    const { ctx, page } = await open('Wren', { width: 393 });
    const r = row(page, S[3]);
    assert((await r.locator('[data-paid]').count()) === 1 && /^Paid/.test(await r.locator('[data-paid]').innerText()), 'Paid pill (Zip 169: no amount on it)');
    await r.locator('[data-exit]').click();
    const note = squash(await r.locator('[data-exit-pop]').innerText());
    assert(/Your spot opens up for someone else\./.test(note) && /credit/.test(note), `popup: ${note}`);
    await shot(page, 'wren-393');
    await ctx.close();
  });

  console.log(`\nzip166: ${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
