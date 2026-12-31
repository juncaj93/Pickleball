/* Zip 213 (🎾213.creditline): "Your $14 is now credit." on a canceled game. Light and dark, 390 and 320 px. Fake players, a local site.
 *
 *   node e2e/zip213.cjs      (also run by npm run test:e2e -- zip213)
 *
 * Ryan paid and is still signed up, Wren paid and backed out, Zed paid and Alex took them off, Nathan never paid. The instant first view (the
 * saved copy) never carries an amount: it keeps the card's size and keeps "Canceled" where the loaded page has it.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5494;
const TOKEN = 'zip213-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip213-shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1500)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const LINE = 'Your $14 is now credit.';

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip213', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, ok, idOf, areq, S, who, join, adminPaid } = w;
  // Tue Nov 3 (S1): Ryan is in already.
  const game = S[1];
  for (const n of ['Wren', 'Zed']) await join(n, game, 'confirmed');
  for (const n of ['Ryan', 'Wren', 'Zed']) await adminPaid(n, game);
  await ok(await post(who.Wren, `/api/sessions/${game}/withdraw`, {}), 'Wren drops');
  await ok(await post(areq, `/api/admin/sessions/${game}/roster`, { playerId: idOf('Zed'), action: 'withdraw' }), 'Alex takes Zed off');
  await ok(await post(areq, `/api/admin/sessions/${game}/decision`, { decision: 'cancel', confirm: true }), 'cancel');

  async function open(name, scheme, width) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    let hold = 0;
    await page.route('**/api/group', async (route) => {
      if (hold) await sleep(hold);
      // The saved copy is a switch on the live site: on here too.
      const res = await route.fetch();
      await route.fulfill({ json: { ...(await res.json()), lastScreen: true } });
    });
    await page.goto(BASE + '/');
    await page.locator(`#row-${game}`).waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    return { ctx, page, errors, hold: (ms) => (hold = ms) };
  }
  /** The card as drawn: its words, height, and where "Canceled" and the line sit. */
  const read = (page) =>
    page.evaluate((id) => {
      const card = document.querySelector(`#row-${id}`);
      const box = card.getBoundingClientRect();
      const at = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { top: Math.round(r.top - box.top), left: Math.round(r.left - box.left), bottom: Math.round(r.bottom - box.top), size: cs.fontSize, color: cs.color };
      };
      return { text: card.innerText.replace(/\s+/g, ' '), h: Math.round(box.height), status: at(card.querySelector('.st-canceled')), line: at(card.querySelector('[data-canceled-credit]')), wide: document.documentElement.scrollWidth - window.innerWidth };
    }, game);

  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]]) {
    for (const name of ['Ryan', 'Wren', 'Zed', 'Nathan']) {
      const sees = name !== 'Nathan';
      await check(`${scheme} ${width} ${name}: ${sees ? `"${LINE}" under Canceled` : 'no money line'}; first view holds its place`, async () => {
        const p = await open(name, scheme, width);
        const live = await read(p.page);
        await p.page.locator(`#row-${game}`).screenshot({ path: path.join(SHOTS, `live-${scheme}-${width}-${name}.png`) });
        assert(live.text.includes('Canceled') && !live.text.includes('If you paid'), live.text);
        assert(live.text.includes(LINE) === sees, live.text);
        if (sees) assert(live.line.top >= live.status.bottom && live.line.left === live.status.left, `the line is not right under Canceled: ${JSON.stringify(live)}`);
        assert(live.wide <= 0, `${live.wide}px wider than the phone`);
        const kept = await p.page.evaluate(() => localStorage.getItem('pb_last_screen'));
        assert(kept && !kept.includes('canceledCreditCents'), `the saved copy: ${kept && kept.slice(0, 80)}`);
        p.hold(5000);
        await p.page.goto(BASE + '/', { waitUntil: 'commit' });
        await p.page.locator(`[data-saved-copy] #row-${game}`).waitFor({ timeout: 4000 });
        await p.page.waitForTimeout(500);
        const first = await read(p.page);
        await p.page.locator(`#row-${game}`).screenshot({ path: path.join(SHOTS, `first-${scheme}-${width}-${name}.png`) });
        assert(!first.text.includes('credit'), `an amount on the first view: ${first.text}`);
        assert(Math.abs(first.h - live.h) <= 2, `card height: first ${first.h}, loaded ${live.h}`);
        assert(Math.abs(first.status.top - live.status.top) <= 2, `"Canceled": first at ${first.status.top}, loaded at ${live.status.top}`);
        assert(p.errors.length === 0, p.errors.join(' | '));
        await p.page.unrouteAll({ behavior: 'ignoreErrors' });
        await p.ctx.close();
      });
    }
  }

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
