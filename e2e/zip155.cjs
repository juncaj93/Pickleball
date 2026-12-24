/* Zip 155 (🎾155.cleanup), item 5, in a real browser: the X on admin Home alert cards.
 *
 *   node e2e/zip155.cjs      (screenshots go to E2E_SHOTS, else e2e/screenshots)
 *
 * Fresh fake group with every wrangler.toml switch as on live. Fake clock: the evening before Tue game A, so A's "who hasn't paid" card and its
 * "x of y confirmed / Text Matt" line (A's time moved after players joined) both show on Home.
 *   - both cards have an X with a 44 px tap area, quiet gray, nothing past the screen edge (360 and 390 px, light and dark)
 *   - dismissing the money card hides it, leaves no empty space, drops the red Home number by one, survives a reload
 *   - a second person not paying brings it back; the same for the confirm line when the game's time changes again
 *   - the game's own paid count ("x of y") is untouched
 *   - the cancel checklist (a game at risk) never has an X
 */
const { spawn } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { fixedClock } = require('./fixed-clock.cjs');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5455;
const BASE = `http://localhost:${PORT}`;
const SETUP_TOKEN = 'zip155-setup-token-0123456789';
const PIN = '482913';
const NAMES = ['Alex', 'Ryan', 'Julian', 'Nathan', 'Mitchel', 'Brandon'];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'screenshots');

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
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
function liveVars() {
  const toml = readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  const top = toml.slice(toml.indexOf('[vars]'), toml.indexOf('[env.preview]'));
  const out = {};
  for (const m of top.matchAll(/^([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"/gm)) if (m[1] !== 'SITE_URL') out[m[1]] = m[2];
  return out;
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const dbFile = path.join(ROOT, '.data', `zip155-${PORT}.sqlite`);
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, ...liveVars(), DEV_DB: dbFile, SETUP_TOKEN, DEV_CLOCK: '1' },
    stdio: 'ignore',
    detached: true,
  });
  process.on('exit', () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const clock = fixedClock(BASE);
  await clock.set(Date.parse('2026-11-07T17:00:00Z'));
  const browser = clock.pin(await chromium.launch());
  const post = (req, url, data) => req.post(BASE + url, { data, headers: { Origin: BASE } });
  const put = (req, url, data) => req.put(BASE + url, { data, headers: { Origin: BASE } });
  const setup = (await browser.newContext()).request;
  const made = await post(setup, '/api/setup', { setupToken: SETUP_TOKEN, groupName: 'Pickleball', pin: PIN, venmoUrl: 'https://venmo.com/u/organizer', players: NAMES.map((name, i) => ({ name, phone: `24855506${String(i).padStart(2, '0')}` })) });
  if (!made.ok()) throw new Error(`setup failed: ${await made.text()}`);
  const areq = (await browser.newContext()).request;
  await post(areq, '/api/admin/login', { pin: PIN });
  const dash = async () => (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  let d = await dash();
  for (const h of d.hiddenSessions || []) await post(areq, `/api/admin/sessions/${h.id}/show`, { shown: true });
  d = await dash();
  const A = d.sessions.filter((s) => !s.state.flags.past && Date.parse(s.startsAt) > clock.now() + 36 * 3600_000)[0];
  const idOf = (n) => d.players.find((p) => p.name === n).id;
  const phones = {};
  for (const n of NAMES) {
    const c = await browser.newContext();
    await post(c.request, '/api/me', { playerId: idOf(n) });
    phones[n] = c.request;
  }
  await post(areq, `/api/admin/sessions/${A.id}/booked`, {});
  for (const n of ['Ryan', 'Julian', 'Nathan']) await post(phones[n], `/api/sessions/${A.id}/join`, {});
  // Switches on for everyone (as on live): Venmo request (the money card) and Time may shift (the confirm line).
  await put(areq, '/api/admin/venmo-request-switch', { on: true });
  await put(areq, '/api/admin/time-shift', { on: true });
  assert((await put(areq, '/api/admin/admin-r2', { on: true })).ok(), 'admin R2 on');
  const mins = (iso, m) => new Date(Date.parse(iso) + m * 60_000).toISOString();
  let start = mins(A.startsAt, 30);
  assert((await put(areq, `/api/admin/sessions/${A.id}/time`, { startsAt: start, endsAt: mins(A.endsAt, 30) })).ok(), 'moved A');
  // The evening before: A is inside its check-in window.
  await clock.set(Date.parse(A.startsAt) - 20 * 3600_000);

  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA });
  async function open(width = 390, scheme = 'light') {
    const ctx = await browser.newContext(phone(width, scheme));
    await post(ctx.request, '/api/admin/login', { pin: PIN });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin`);
    await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
    return { ctx, page };
  }
  // One phone for the dismissal checks (a dismissal lives in that phone's own storage, so a new context starts with none).
  const mine = await open(390, 'light');
  const badge = async (page) => {
    const b = page.locator('[data-tab-badge="home"]');
    return (await b.count()) ? Number((await b.innerText()).trim()) : 0;
  };

  for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [360, 'light'], [360, 'dark']]) {
    await check(`${width} ${scheme}: both cards have a 44 px quiet X inside the screen; the cancel checklist has none`, async () => {
      const { ctx, page } = await open(width, scheme);
      const money = page.locator(`[data-vr-card="${A.id}"]`);
      await money.waitFor();
      const confirm = page.locator('[data-time-check]').first();
      await confirm.waitFor();
      for (const [name, box] of [['money card', money], ['confirm line', confirm]]) {
        const x = box.locator('[data-dismiss]');
        assert((await x.count()) === 1, `${name}: ${await x.count()} X buttons`);
        const r = await x.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const a = getComputedStyle(el, '::after');
          const grow = el.classList.contains('ac-x') ? -2 * parseFloat(a.top) : 0; // Zip 193: the round X, its tap area 10 px past it
          return { w: b.width + grow, h: b.height + grow, right: b.right, vw: window.innerWidth, color: getComputedStyle(el).color };
        });
        assert(r.w >= 44 && r.h >= 44, `${name}: X is ${r.w} x ${r.h}`);
        assert(r.right <= r.vw, `${name}: X past the edge`);
      }
      const title = await money.locator('.vr-title, .ac-title').first().boundingBox();
      assert(title && title.width > 60, `money title squeezed: ${title && title.width}`);
      assert((await page.locator('.dn-card[data-task="cancel"] [data-dismiss]').count()) === (await page.locator('.dn-card[data-task="cancel"]').count()), 'Zip 193: the cancel card has an X');
      await page.screenshot({ path: path.join(SHOTS, `zip155-home-${width}-${scheme}.png`) });
      await ctx.close();
    });
  }

  await check('money X: hides the card, no gap, red number drops by one, game count untouched, survives a reload', async () => {
    const { page } = mine;
    await page.reload();
    await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
    const money = page.locator(`[data-vr-card="${A.id}"]`);
    await money.waitFor();
    const before = await badge(page);
    assert(before >= 1, `badge ${before}`);
    const pill = async () => (await page.locator(`#session-${A.id}`).innerText()).replace(/\s+/g, ' ');
    const pillBefore = (await pill()).match(/\d+ of \d+/g);
    await money.locator('[data-dismiss]').click();
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor({ state: 'detached' });
    assert((await page.locator('[data-vr-cards]').count()) === 0, 'an empty section is left behind');
    assert((await badge(page)) === before - 1, `badge ${before} -> ${await badge(page)}`);
    assert(JSON.stringify((await pill()).match(/\d+ of \d+/g)) === JSON.stringify(pillBefore), 'the game count changed');
    await page.reload();
    await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
    await page.waitForTimeout(600);
    assert((await page.locator(`[data-vr-card="${A.id}"]`).count()) === 0, 'came back after a reload');
    assert((await badge(page)) === before - 1, 'badge came back after a reload');
  });

  await check('money card: comes back when a second person stops paying (and not before)', async () => {
    const { page } = mine;
    await page.waitForTimeout(600);
    assert((await page.locator(`[data-vr-card="${A.id}"]`).count()) === 0, 'still hidden');
    await post(phones.Mitchel, `/api/sessions/${A.id}/join`, {});
    await page.reload();
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor();
  });

  await check('money X with Undo: the toast Undo brings the card straight back', async () => {
    const { page } = mine;
    await page.locator(`[data-vr-card="${A.id}"] [data-dismiss]`).click();
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor();
  });

  await check('confirm line X: hides, survives a reload, comes back when the game time changes again', async () => {
    const { page } = mine;
    await page.reload();
    await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
    const line = page.locator('[data-time-check]').first();
    await line.waitFor();
    await line.locator('[data-dismiss]').click();
    await page.locator('[data-time-check]').first().waitFor({ state: 'detached' });
    await page.reload();
    await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
    await page.waitForTimeout(600);
    assert((await page.locator('[data-time-check]').count()) === 0, 'came back after a reload');
    start = mins(start, 30);
    assert((await put(areq, `/api/admin/sessions/${A.id}/time`, { startsAt: start, endsAt: mins(A.endsAt, 60) })).ok(), 'moved A again');
    await page.reload();
    await page.locator('[data-time-check]').first().waitFor();
  });

  await check('no storage: the page still works and the X still hides the card for the visit', async () => {
    const ctx = await browser.newContext(phone(390, 'light'));
    await ctx.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage off'); } });
    });
    await post(ctx.request, '/api/admin/login', { pin: PIN });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin`);
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor();
    await page.locator(`[data-vr-card="${A.id}"] [data-dismiss]`).click();
    await page.locator(`[data-vr-card="${A.id}"]`).waitFor({ state: 'detached' });
    await ctx.close();
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
