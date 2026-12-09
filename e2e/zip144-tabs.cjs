/* Zip 144 (🎾144.speed2): the admin tabs that load their code when opened, checked on a BUILT site (a preview). The dev server the other
 * browser scripts use brings the tab files in at once (vite.config.ts eagerTabsInDev), so this is the check of the real split.
 *
 *   PREVIEW_URL=https://<branch>.pickleball-club-9h0.pages.dev node e2e/zip144-tabs.cjs
 *
 * Signs in with the preview organizer PIN (read from docs/PREVIEW_FAKE_DB.md, never printed) and only switches tabs: it saves nothing.
 * Never point it at the live site.
 *   A  the first open of /admin downloads no tab file; once Home is drawn the four tab files arrive by themselves (idle), then every tab
 *      draws at once, in light and dark, with no page error
 *   B  a tap on a tab whose file is slow: Home stays on screen (never an empty page) until the tab draws
 *   C  a tab file that cannot be fetched: "Try again" shows, and the page does not keep asking for it
 *   D  Back after two tab switches returns to the tab before
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = (process.env.PREVIEW_URL || '').replace(/\/$/, '');
if (!BASE) throw new Error('Set PREVIEW_URL (a preview, never live)');
if (/^https:\/\/(pickleball-club\.pages\.dev|[^/]*pickleball\.club)/.test(BASE)) throw new Error('This script is for a preview only');
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(__dirname, '..', 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
const TAB_FILE = /\/assets\/(PlayersTab|MoneyTab|HistoryTab|SettingsTab)-[\w-]+\.js$/;
const TABS = ['Players', 'Money', 'History', 'Settings'];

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  async function organizer({ scheme = 'light', route } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, isMobile: true, hasTouch: true });
    if (route) await ctx.route(TAB_FILE, route);
    const login = await ctx.request.post(BASE + '/api/admin/login', { data: { pin: PIN }, headers: { Origin: BASE } });
    assert(login.ok(), `sign in: ${login.status()}`);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    const tabFiles = [];
    page.on('request', (r) => TAB_FILE.test(r.url()) && tabFiles.push({ name: TAB_FILE.exec(r.url())[1], at: Date.now() }));
    return { ctx, page, errors, tabFiles };
  }
  const mainText = (page) => page.evaluate(() => (document.querySelector('main.page')?.innerText ?? '').trim().length);
  // The tab showing, by name (Home's button also holds its badge: "4", "Home", "4 need attention").
  const current = (page) =>
    page.evaluate(() => {
      const text = document.querySelector('nav.tabbar button[aria-current="page"]')?.innerText ?? '';
      return ['Home', 'Players', 'Money', 'History', 'Settings'].find((t) => text.split('\n').map((x) => x.trim()).includes(t)) ?? text;
    });
  const homeDrawn = async (page) => {
    await page.locator('nav.tabbar').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector('main.page')?.innerText ?? '').trim().length > 20, null, { timeout: 30000 });
  };

  try {
    for (const scheme of ['light', 'dark']) {
      await check(`A ${scheme}: no tab file on the first open; the four arrive by themselves after Home; each tab draws at once`, async () => {
        const o = await organizer({ scheme });
        const html = await (await o.ctx.request.get(BASE + '/admin')).text();
        assert(!TAB_FILE.test(html) && !/(PlayersTab|MoneyTab|HistoryTab|SettingsTab)-/.test(html), 'admin.html names a tab file');
        const t0 = Date.now();
        await o.page.goto(BASE + '/admin');
        await homeDrawn(o.page);
        const drawnAt = Date.now();
        assert(o.tabFiles.every((f) => f.at >= drawnAt - 1000), `a tab file was asked for before Home was drawn: ${JSON.stringify(o.tabFiles.map((f) => [f.name, f.at - t0]))}`);
        await o.page.waitForFunction(() => performance.getEntriesByType('resource').filter((e) => /\/assets\/(PlayersTab|MoneyTab|HistoryTab|SettingsTab)-/.test(e.name)).length >= 4, null, { timeout: 15000 });
        for (const tab of TABS) {
          const before = Date.now();
          await o.page.locator('nav.tabbar button', { hasText: tab }).first().click();
          await o.page.waitForFunction((t) => (document.querySelector('nav.tabbar button[aria-current="page"]')?.innerText ?? '').split('\n').map((x) => x.trim()).includes(t), tab, { timeout: 5000 });
          const took = Date.now() - before;
          assert((await mainText(o.page)) > 0, `${tab}: empty`);
          assert(took < 1500, `${tab} took ${took} ms to show`);
        }
        await o.page.screenshot({ path: path.join(__dirname, 'screenshots', `zip144-settings-${scheme}.png`) }).catch(() => {});
        assert(o.errors.length === 0, `page errors: ${o.errors.join(' | ')}`);
        await o.ctx.close();
      });
    }

    await check('B a slow tab file: Home stays on screen (never empty) until the tab draws', async () => {
      const o = await organizer({ route: async (r) => (await sleep(1500), r.continue()) });
      await o.page.goto(BASE + '/admin');
      await homeDrawn(o.page);
      await o.page.locator('nav.tabbar button', { hasText: 'Settings' }).first().click();
      const seen = [];
      for (let i = 0; i < 80; i++) {
        seen.push([await current(o.page), await mainText(o.page)]);
        if (seen[seen.length - 1][0] === 'Settings' && seen[seen.length - 1][1] > 0) break;
        await sleep(50);
      }
      assert(seen.every(([, n]) => n > 0), `the page was empty at some point: ${JSON.stringify(seen)}`);
      assert(seen[0][0] === 'Home', `the tap switched before the file was here: ${seen[0][0]}`);
      assert(seen[seen.length - 1][0] === 'Settings', `Settings never showed: ${JSON.stringify(seen.slice(-3))}`);
      assert(o.errors.length === 0, `page errors: ${o.errors.join(' | ')}`);
      await o.ctx.close();
    });

    await check('C a tab file that cannot be fetched: Try again shows, and the page does not keep asking for it', async () => {
      let asked = 0;
      const o = await organizer({ route: (r) => (/PlayersTab-/.test(r.request().url()) ? (asked++, r.abort()) : r.continue()) });
      await o.page.goto(BASE + '/admin');
      await homeDrawn(o.page);
      await sleep(3000); // the idle fetch tries once and fails quietly
      await o.page.locator('nav.tabbar button', { hasText: 'Players' }).first().click();
      await o.page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 10000 });
      const at = asked;
      await sleep(3000);
      assert(asked - at === 0, `kept asking: ${asked - at} more tries in 3 s (total ${asked})`);
      assert(asked <= 4, `asked ${asked} times in all`);
      await o.ctx.close();
    });

    await check('D Back after Players then Money returns to Players', async () => {
      const o = await organizer();
      await o.page.goto(BASE + '/admin');
      await homeDrawn(o.page);
      for (const tab of ['Players', 'Money']) {
        await o.page.locator('nav.tabbar button', { hasText: tab }).first().click();
        await o.page.waitForFunction((t) => (document.querySelector('nav.tabbar button[aria-current="page"]')?.innerText ?? '').split('\n').map((x) => x.trim()).includes(t), tab, { timeout: 10000 });
      }
      await o.page.goBack();
      await o.page.waitForFunction(() => (document.querySelector('nav.tabbar button[aria-current="page"]')?.innerText ?? '').split('\n').map((x) => x.trim()).includes('Players'), null, { timeout: 10000 });
      assert(o.errors.length === 0, `page errors: ${o.errors.join(' | ')}`);
      await o.ctx.close();
    });
  } finally {
    await browser.close();
  }
  console.log(`\nzip144-tabs: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
