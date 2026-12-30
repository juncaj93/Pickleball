/* Zip 211: Money > Games shows the week ahead and old money across months, with a month line.
 *
 *   node e2e/zip211.cjs      (also run by npm run test:e2e)
 *
 * The small fake world as if it were Wed Dec 30, 2026, 10:00 AM Eastern, with every live switch on, a local file and its own dev server.
 * Screenshots: e2e/screenshots/zip211-*.png (ignored by git).
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5311;
const BASE = `http://localhost:${PORT}`;
const NOW_ISO = '2026-12-30T15:00:00.000Z';
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'screenshots');
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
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
    console.log(`  ✗ ${name}\n      ${String(err.message || err).slice(0, 600)}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  const dbFile = path.join(ROOT, '.data', 'zip211.sqlite');
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-small-local.ts', '--', dbFile, NOW_ISO, '--calm', '--live', '--zip211'], { cwd: ROOT, encoding: 'utf8' });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN: 'zip211-setup-token-0123456789', DEV_CLOCK: '1' }, stdio: 'ignore', detached: true });
  process.on('exit', () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await sleep(500);
  }
  await fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: Date.parse(NOW_ISO) }) });
  const browser = await chromium.launch();
  for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [320, 'light']]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
    await ctx.addInitScript((delta) => {
      const Real = Date;
      class Shifted extends Real {
        constructor(...a) {
          if (a.length === 0) super(Real.now() + delta);
          else super(...a);
        }
        static now() {
          return Real.now() + delta;
        }
      }
      window.Date = Shifted;
    }, Date.parse(NOW_ISO) - Date.now());
    await ctx.request.post(`${BASE}/api/admin/login`, { data: { pin: PIN }, headers: { Origin: BASE } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/admin`);
    await page.locator('.tabbar').waitFor();
    await page.locator('.tabbar button', { hasText: 'Money' }).evaluate((b) => b.click());
    await page.locator('.mrw-games').waitFor();
    await page.waitForTimeout(600);
    const list = () =>
      page.evaluate(() => [...document.querySelectorAll('.mrw-games > *')].filter((e) => !e.matches('[data-fold]')).map((e) => (e.matches('[data-month-line]') ? e.innerText.trim() : e.querySelector('.r2m-tile b').textContent)));
    await check(`${width} ${scheme}: November leftover, Dec 31, Jan 1, each under its month`, async () => {
      assert((await page.locator('[data-month-box]').innerText()).trim() === 'Dec 2026', 'the month box still says Dec 2026');
      const got = await list();
      assert(got.join('|') === 'NOVEMBER|20|DECEMBER|31|JANUARY|1', got.join('|'));
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(sw <= 1, `sideways overflow ${sw}`);
      await page.screenshot({ path: path.join(SHOTS, `zip211-${width}-${scheme}.png`), fullPage: true });
    });
    await check(`${width} ${scheme}: January picked shows only its own game, no month line`, async () => {
      await page.locator('[data-month-box]').click();
      await page.locator('[data-month-option="2027-01"]').click();
      await page.waitForTimeout(500);
      const got = await list();
      assert(got.join('|') === '1', got.join('|'));
      assert(errors.length === 0, errors.join('; '));
    });
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
