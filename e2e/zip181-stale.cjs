/* Zip 181 (🎾181.audit): a page left open across a deploy. On the real built files, in a real browser.
 *
 *   node e2e/zip181-stale.cjs            (also run by npm run test:e2e; E2E_PORT for /api, the built site on E2E_PORT+1)
 *
 * The built site is served by a small stand-in for Cloudflare Pages. "A deploy" makes every built file the open page asks for a 404 until the
 * page itself is asked for again (a new page knows the new names). Then the first tap that needs a new file reloads the page ONCE, by itself,
 * and the next tap works. Never the browser's own words ("Importing a module script failed."), never a blank page, never a loop.
 *   View as, Players tab (its file not here yet), the Champions cup, the winners ticker, the tournament card
 *   Without a signal: no reload; plain words and Try again, and Try again works when the signal is back.
 *   A file that stays gone (a broken deploy): one reload, then Try again, never a loop.
 */
const { spawn, spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, readFileSync, rmSync } = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5494;
const API = `http://localhost:${PORT}`;
const SITE = `http://localhost:${PORT + 1}`;
const SEED_ISO = '2026-11-12T20:00:00.000Z'; // Thu Nov 12, 3:00 PM Eastern
const NOW_MS = Date.parse(SEED_ISO);
// The preview database's PIN, read from the one place it is written (never printed).
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];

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

function liveVars() {
  const toml = readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  const top = toml.slice(toml.indexOf('[vars]'), toml.indexOf('[env.preview]'));
  const out = {};
  for (const m of top.matchAll(/^([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"/gm)) if (m[1] !== 'SITE_URL') out[m[1]] = m[2];
  return out;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };

/** 'live': all files here. 'deployed': the open page's file names are gone until a page is asked for. 'broken': they stay gone. */
let state = 'live';
const pagesAsked = [];
/** A stand-in for Cloudflare Pages. */
function pagesServer(dir, port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__dev/')) {
      const p = http.request(`${API}${req.url}`, { method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      p.on('error', () => {
        res.statusCode = 502;
        res.end();
      });
      req.pipe(p);
      return;
    }
    const send = (f, status = 200) => {
      res.writeHead(status, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': f.includes('/assets/') && status === 200 ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(f));
    };
    if (url.pathname.startsWith('/assets/') && state !== 'live') return send(path.join(dir, 'assets/404.html'), 404);
    if (!path.extname(url.pathname) && req.method === 'GET') {
      pagesAsked.push(url.pathname);
      if (state === 'deployed') state = 'live';
    }
    const file = path.join(dir, decodeURIComponent(url.pathname));
    if (url.pathname !== '/' && existsSync(file) && !file.endsWith('/')) return send(file);
    if (url.pathname === '/admin') return send(path.join(dir, 'admin.html'));
    if (url.pathname.startsWith('/assets/')) return send(path.join(dir, 'assets/404.html'), 404);
    return send(path.join(dir, 'index.html'));
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

async function main() {
  const dbFile = path.join(ROOT, '.data', `zip181-stale-${PORT}.sqlite`);
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  // Built copy in the system temp folder (a copy under the project would be read by tests that scan every file).
  const dist = path.join(os.tmpdir(), `zip181-stale-dist-${PORT}`);
  console.log('Building...');
  const b = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', APP_BUILD: 'zip181-stale' },
    encoding: 'utf8',
  });
  if (b.status !== 0) throw new Error(`build failed: ${b.stderr || b.stdout}`);
  assert(existsSync(path.join(dist, 'admin.html')), 'the build has no admin.html');
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-small-local.ts', '--', dbFile, SEED_ISO], { cwd: ROOT, encoding: 'utf8' });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  if (await fetch(`${API}/api/status`).then((r) => r.ok, () => false)) throw new Error(`port ${PORT} is already in use`);
  const dev = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, ...liveVars(), DEV_DB: dbFile, SETUP_TOKEN: 'zip181-setup-token-0123456789', DEV_CLOCK: '1', PREVIEW_CALM: 'on', GAME_DAY_TEXT_PREVIEW: 'on' },
    stdio: 'ignore',
    detached: true,
  });
  process.on('exit', () => {
    try {
      process.kill(-dev.pid, 'SIGTERM');
    } catch {}
    rmSync(dbFile, { force: true });
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${API}/api/status`)).ok) break;
    } catch {}
    await sleep(500);
  }
  await fetch(`${API}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: NOW_MS }) });
  const server = await pagesServer(dist, PORT + 1);
  const browser = await chromium.launch();

  async function phone({ organizer = false } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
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
    if (organizer) {
      const r = await ctx.request.post(SITE + '/api/admin/login', { data: { pin: PIN }, headers: { Origin: SITE } });
      assert(r.ok(), `sign in ${r.status()}`);
    }
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    page.requests = [];
    page.on('request', (r) => page.requests.push(r.url()));
    page.adminAnswers = [];
    page.on('response', (r) => {
      if (new URL(r.url()).pathname.startsWith('/api/admin/')) page.adminAnswers.push(`${new URL(r.url()).pathname} ${r.status()}`);
    });
    page.redirects = [];
    page.on('response', (r) => {
      if (r.status() >= 300 && r.status() < 400) page.redirects.push(`${new URL(r.url()).pathname}${new URL(r.url()).search} ${r.status()} ${r.headers().location}`);
    });
    return { ctx, page };
  }

  const NATIVE = /Importing a module|dynamically imported|Failed to fetch|Load failed|module script/i;
  /** Open a page, then deploy. Files kept by the browser are thrown away, so only what already runs is here. */
  const text = (page) => page.evaluate(() => document.body.innerText);
  async function organizer(tabFiles = true) {
    state = 'live';
    const p = await phone({ organizer: true });
    if (!tabFiles) await p.ctx.route(/\/assets\/(PlayersTab|MoneyTab|HistoryTab|SettingsTab)-[\w-]+\.js$/, (r) => (state === 'live' && !p.after ? r.abort() : r.continue()));
    await p.page.goto(SITE + '/admin');
    await p.page.locator('nav.tabbar').waitFor({ timeout: 30000 });
    await sleep(2500); // the quiet fetch of the tab files
    p.after = true;
    pagesAsked.length = 0;
    return p;
  }
  const viewAs = async (page) => {
    await page.locator('.topbar-btn', { hasText: 'View as' }).click();
    await page.locator('.name-grid button', { hasText: /^Vic$/ }).click();
  };
  const clean = async (page) => {
    const t = await text(page);
    assert(!NATIVE.test(t), `the browser's own words are on the screen: ${t.slice(0, 300)}`);
    assert(t.trim().length > 20, 'the page is blank');
    const real = page.errors.filter((e) => !/ResizeObserver/.test(e));
    assert(real.length === 0, `page errors: ${real.join(' | ')}`);
  };

  await check('View as after a deploy: the page reloads once by itself, and View as then works', async () => {
    const { ctx, page } = await organizer();
    state = 'deployed';
    await viewAs(page);
    await page.waitForEvent('load', { timeout: 15000 });
    await page.locator('nav.tabbar').waitFor({ timeout: 30000 });
    await clean(page);
    await viewAs(page);
    await page.locator('.schedule article').first().waitFor({ timeout: 30000 });
    await sleep(1000);
    assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
    await clean(page);
    await ctx.close();
  });

  await check('View as when the file stays gone: one reload, then plain words and Try again, never a loop', async () => {
    const { ctx, page } = await organizer();
    // Only the demo's file is broken, on every deploy.
    await ctx.route(/\/assets\/load-[\w-]+\.js$/, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }));
    await viewAs(page);
    await page.waitForEvent('load', { timeout: 15000 });
    await page.locator('nav.tabbar').waitFor({ timeout: 30000 });
    await viewAs(page);
    await page.getByText('start the demo').first().waitFor({ timeout: 15000 });
    await sleep(3000);
    assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
    assert(await page.getByRole('button', { name: 'Try again' }).first().isVisible(), 'no Try again');
    await clean(page);
    await ctx.close();
  });

  await check('View as without a signal: no reload, plain words; Try again works when the signal is back', async () => {
    const { ctx, page } = await organizer();
    await ctx.setOffline(true);
    await viewAs(page);
    await page.getByText('start the demo').first().waitFor({ timeout: 15000 });
    assert(pagesAsked.length === 0, 'the page reloaded without a signal');
    await clean(page);
    await ctx.setOffline(false);
    // A person's pause: Try again can appear right where the name was just tapped, and the double-tap guard drops a tap within 0.4 s there.
    await sleep(600);
    await page.getByRole('button', { name: 'Try again' }).first().click();
    await Promise.race([page.locator('.schedule article').first().waitFor({ timeout: 30000 }), page.waitForEvent('load', { timeout: 30000 })]);
    await clean(page);
    await ctx.close();
  });

  await check('a tab whose file was not here yet, after a deploy: reloads once, and the tab then opens', async () => {
    const p = await organizer(false);
    state = 'deployed';
    await p.page.locator('nav.tabbar button', { hasText: 'Players' }).first().click();
    await p.page.waitForEvent('load', { timeout: 15000 });
    await p.page.locator('nav.tabbar').waitFor({ timeout: 30000 });
    await p.page.locator('nav.tabbar button', { hasText: 'Players' }).first().click();
    await p.page.waitForFunction(() => /Players/.test(document.querySelector('nav.tabbar button[aria-current="page"]')?.innerText ?? ''), null, { timeout: 10000 });
    assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
    await clean(p.page);
    await p.ctx.close();
  });

  // ---------- the player's own page: what the server sends is made rich on its way to the browser ----------
  const AWARDS = { medals: { Cam: 1 }, ticker: { key: 'k', name: 'The Cold Open', format: 'americano', winner: { name: 'Cam', medals: 1 }, runnerUp: { name: 'Vic', medals: 1 } } };
  const signedIn = await fetch(`${API}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: API }, body: JSON.stringify({ pin: PIN }) });
  const adminCookie = signedIn.headers.get('set-cookie').split(';')[0];
  const players = await (await fetch(`${API}/api/admin/dashboard`, { headers: { Cookie: adminCookie } })).json();
  /** Something changed on the site, so every open page's own 5-second check loads again. */
  const change = async () => {
    const said = { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: API, Cookie: adminCookie } };
    const list = (await (await fetch(`${API}/api/admin/dashboard`, { headers: { Cookie: adminCookie } })).json()).sessions;
    const game = list.find((x) => x.status !== 'canceled' && Date.parse(x.startsAt) > NOW_MS);
    const r = await fetch(`${API}/api/admin/sessions/${game.id}/note`, { ...said, method: 'PUT', body: JSON.stringify({ note: game.note ? '' : 'Bring water' }) });
    assert(r.ok, `edit a game: ${r.status} ${await r.text()}`);
  };
  const vic = players.players.find((x) => x.name === 'Vic').id;
  async function player(awards) {
    state = 'live';
    const p = await phone();
    const r = await p.ctx.request.post(SITE + '/api/me', { data: { playerId: vic }, headers: { Origin: SITE } });
    assert(r.ok(), `pick the name: ${r.status()}`);
    p.on = false;
    await p.ctx.route(/\/api\/group/, async (route) => {
      const res = await route.fetch();
      const body = await res.json().catch(() => null);
      if (!body || !body.sessions || !awards || (!p.on && !p.medals)) return route.fulfill({ response: res });
      body.tourAwards = p.on ? AWARDS : { medals: AWARDS.medals };
      return route.fulfill({ response: res, json: body });
    });
    return p;
  }

  await check('the Champions cup after a deploy: reloads once, and the wall then opens', async () => {
    const p = await player(true);
    p.on = true;
    await p.page.goto(SITE + '/');
    await p.page.locator('[data-cup]:not([data-cup-held])').waitFor({ timeout: 30000 });
    await sleep(1500);
    pagesAsked.length = 0;
    state = 'deployed';
    await p.page.locator('[data-cup]').click();
    await p.page.waitForEvent('load', { timeout: 15000 });
    await p.page.locator('[data-cup]:not([data-cup-held])').waitFor({ timeout: 30000 });
    await p.page.locator('[data-cup]').click();
    await p.page.locator('dialog[open]').first().waitFor({ timeout: 15000 });
    assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
    await clean(p.page);
    await p.ctx.close();
  });

  for (const how of ['deployed', 'broken'])
    await check(`the winners ticker's file is gone (${how === 'deployed' ? 'a deploy: one reload, then it shows' : 'for good: the games stay, the ticker is left out'})`, async () => {
      const p = await player(true);
      if (how === 'broken') await p.ctx.route(/\/assets\/TourAwards-[\w-]+\.js$/, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }));
      await p.page.goto(SITE + '/');
      await p.page.locator('.schedule article').first().waitFor({ timeout: 30000 });
      await sleep(1000);
      pagesAsked.length = 0;
      if (how === 'deployed') state = 'deployed';
      p.on = true; // the tournament ends: the page's own 5-second check brings the ticker
      await change();
      await p.page.waitForEvent('load', { timeout: 30000 });
      await p.page.locator('.schedule article').first().waitFor({ timeout: 30000 });
      await sleep(4000);
      assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
      const t = await text(p.page);
      assert(/The Cold Open/i.test(t) === (how === 'deployed'), `the ticker ${how === 'deployed' ? 'does not show' : 'shows without its file'}`);
      await clean(p.page);
      await p.ctx.close();
    });

  await check('a player with a sheet open is never reloaded under their fingers: only once it is closed', async () => {
    const p = await player(true);
    p.medals = true;
    await p.page.goto(SITE + '/');
    await p.page.locator('.schedule article').first().waitFor({ timeout: 30000 });
    await p.page.locator('[data-cup]:not([data-cup-held])').click();
    await p.page.locator('dialog[open]').first().waitFor({ timeout: 15000 });
    await sleep(1000);
    pagesAsked.length = 0;
    state = 'deployed';
    p.on = true;
    await change();
    await sleep(9000); // more than one 5-second check
    assert(pagesAsked.length === 0, 'the page reloaded');
    assert(await p.page.locator('dialog[open]').first().isVisible(), 'the sheet closed');
    await Promise.all([p.page.waitForEvent('load', { timeout: 30000 }), p.page.keyboard.press('Escape')]);
    await p.page.locator('[data-tour-ticker]').first().waitFor({ timeout: 30000 });
    assert(pagesAsked.length === 1, `the page was asked for ${pagesAsked.length} times`);
    await clean(p.page);
    await p.ctx.close();
  });

  await browser.close();
  server.close();
  rmSync(dist, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
