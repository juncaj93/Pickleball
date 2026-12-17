/* Zip 168: Adjust credit with the Undo switch on, for a player who ALREADY has credit.
 *
 *   node e2e/zip168.cjs      (also run by npm run test:e2e)
 *
 * The bug: with Undo on admin toasts, the save waits 5 seconds. The sheet's "seen" credit followed the screen, and the screen had already
 * been redrawn with the new balance, so the delayed save sent the NEW balance as "what I saw" and the server answered "Their credit just
 * changed. Look again." Only players with no credit row escaped. Fake preview world (same as zip13), its own dev server.
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5468;
const BASE = `http://localhost:${PORT}`;
const NOW_ISO = '2026-11-07T17:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const CHANGED = 'Their credit just changed. Look again.';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1200)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const dbFile = path.join(ROOT, '.data', 'zip168.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-seed-local.ts', '--', dbFile, NOW_ISO], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, SEED_ZIP13: '1' } });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN: 'zip168-setup-token-0123456789', DEV_CLOCK: '1' },
    stdio: 'ignore',
    detached: true,
  });
  const stop = () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  };
  process.on('exit', stop);
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await sleep(500);
  }
  await fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: NOW_MS }) });
  const browser = await chromium.launch();
  const post = (req, url, data) => req.post(BASE + url, { data, headers: { Origin: BASE } });
  const real = (await browser.newContext()).request;
  if (!(await post(real, '/api/admin/login', { pin: PIN })).ok()) throw new Error('login failed');
  const dash = async () => (await real.get(`${BASE}/api/admin/dashboard`)).json();
  const d0 = await dash();
  assert(d0.adminUndo === true, 'the seed should have Undo on admin toasts on');
  const idOf = (name) => d0.players.find((p) => p.name === name).id;
  const pot = async (name) => (await dash()).creditLedger.find((l) => l.playerId === idOf(name))?.balanceCents ?? 0;
  /** Credit by hand through the API, the way a sheet that is not held would (seen = what is there now). */
  /** Put a player's credit at exactly this many dollars through the API (add or remove the difference). */
  const setPot = async (name, dollars) => {
    const now = await pot(name);
    const diff = dollars * 100 - now;
    if (diff === 0) return;
    const r = await post(real, `/api/admin/players/${idOf(name)}/credit-adjust`, { direction: diff > 0 ? 'add' : 'remove', cents: Math.abs(diff), reason: 'setup', seen: now });
    assert(r.ok(), `setup credit for ${name}: ${r.status()}`);
  };
  const give = async (name, dollars) => {
    const r = await post(real, `/api/admin/players/${idOf(name)}/credit-adjust`, { direction: 'add', cents: dollars * 100, reason: 'setup', seen: await pot(name) });
    assert(r.ok(), `setup credit for ${name}: ${r.status()}`);
  };

  async function openAdmin() {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'light', userAgent: UA, reducedMotion: 'reduce' });
    await ctx.addInitScript((delta) => {
      const Real = Date;
      class Shifted extends Real {
        constructor(...x) {
          if (x.length === 0) super(Real.now() + delta);
          else super(...x);
        }
        static now() {
          return Real.now() + delta;
        }
      }
      window.Date = Shifted;
    }, NOW_MS - Date.now());
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    if (!(await post(ctx.request, '/api/admin/login', { pin: PIN })).ok()) throw new Error('login');
    const page = await ctx.newPage();
    const sent = [];
    page.on('request', (r) => r.method() !== 'GET' && r.url().includes('/api/') && sent.push(`${r.method()} ${new URL(r.url()).pathname}`));
    await page.goto(BASE + '/admin');
    await page.locator('.tabbar').waitFor();
    return { ctx, page, sent };
  }
  /** Open the player's Adjust credit sheet. */
  async function openSheet(page, who) {
    await page.locator('.tabbar button', { hasText: 'Players' }).click();
    await page.waitForTimeout(400);
    await page.locator(`[data-pr-row="${who}"]`).click();
    await page.locator('[data-pr-edit]').click();
    await page.locator('[data-adjust-credit-row]').click();
    await page.locator('[data-adjust-sheet]').waitFor();
    await page.waitForTimeout(450); // the double-tap guard drops a tap within 400 ms of the one before
  }
  async function fill(page, direction, dollars) {
    await page.locator(`[data-adjust-dir="${direction}"]`).click();
    await page.locator('[data-adjust-amount]').fill(String(dollars));
    await page.locator('[data-adjust-reason]').fill('Test');
  }
  const bannerText = (page) => page.evaluate(() => [...document.querySelectorAll('[data-banner]')].map((b) => b.innerText).join(' | '));

  for (const [direction, from, to] of [['add', 1000, 1500], ['remove', 1500, 1000]]) {
    await check(`Undo on: a player who has $${from / 100} credit, ${direction} $5, left alone for 5 seconds: credit becomes $${to / 100}, no "credit just changed" toast`, async () => {
      await setPot('Casey', from / 100);
      assert((await pot('Casey')) === from, `Casey starts at ${await pot('Casey')}`);
      const { ctx, page, sent } = await openAdmin();
      await openSheet(page, 'Casey');
      await fill(page, direction, 5);
      await page.locator('[data-adjust-save]').click();
      await page.waitForTimeout(7000);
      const said = await bannerText(page);
      assert(!said.includes(CHANGED), `the toast says: ${said}`);
      assert(sent.filter((x) => /credit-adjust$/.test(x)).length === 1, `one save: ${sent.join(', ')}`);
      const got = await pot('Casey');
      assert(got === to, `credit is ${got}, wanted ${to}`);
      await ctx.close();
    });
  }

  await check('Undo on: a player with $0 credit (no credit row yet) still works', async () => {
    await setPot('Harper', 0);
    const { ctx, page } = await openAdmin();
    await openSheet(page, 'Harper');
    await fill(page, 'add', 5);
    await page.locator('[data-adjust-save]').click();
    await page.waitForTimeout(7000);
    assert(!(await bannerText(page)).includes(CHANGED), 'no changed toast');
    assert((await pot('Harper')) === 500, `Harper is ${await pot('Harper')}`);
    await ctx.close();
  });

  await check('Undo on: removing more than they have is still refused with the same words, nothing sent', async () => {
    await setPot('Harper', 5);
    const { ctx, page, sent } = await openAdmin();
    await openSheet(page, 'Harper');
    await fill(page, 'remove', 10);
    await page.locator('[data-adjust-error]').waitFor();
    const err = (await page.locator('[data-adjust-error]').innerText()).trim();
    assert(err.length > 5, `error words: "${err}"`);
    assert(await page.locator('[data-adjust-save]').isDisabled(), 'Save is off');
    assert(!sent.some((x) => /credit-adjust$/.test(x)), 'nothing sent');
    assert((await pot('Harper')) === 500, 'credit unchanged');
    await ctx.close();
  });

  await check('Undo on: tapping Undo inside the 5 seconds saves nothing and sends nothing', async () => {
    const before = await pot('Casey');
    const { ctx, page, sent } = await openAdmin();
    await openSheet(page, 'Casey');
    await fill(page, 'add', 5);
    await page.locator('[data-adjust-save]').click();
    await page.locator('[data-banner] .toast-action', { hasText: 'Undo' }).last().click();
    await page.waitForTimeout(7000);
    assert(!sent.some((x) => /credit-adjust$/.test(x)), `sent: ${sent.join(', ')}`);
    assert((await pot('Casey')) === before, 'credit unchanged');
    await ctx.close();
  });

  await check('Stale screen: credit changes elsewhere during the 5 seconds, the server still refuses with "Their credit just changed. Look again."', async () => {
    const before = await pot('Casey');
    const { ctx, page } = await openAdmin();
    await openSheet(page, 'Casey');
    await fill(page, 'add', 5);
    await page.locator('[data-adjust-save]').click();
    await page.waitForTimeout(1000);
    await give('Casey', 1); // someone else (another phone) adds $1 while the tap is held
    await page.waitForTimeout(7000);
    const said = await bannerText(page);
    assert(said.includes(CHANGED), `the toast says: ${said}`);
    assert((await pot('Casey')) === before + 100, `credit is ${await pot('Casey')}, wanted ${before + 100} (only the other phone's $1)`);
    await ctx.close();
  });

  await browser.close();
  stop();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
