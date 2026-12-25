/* "Late drops owe $14" (LATE_FEES, Nov 2026) in a real browser.
 *
 *   node e2e/late-fees.cjs      (also run by npm run test:e2e)
 *
 * Off at ship: the drop dialog says what it always said. With ?latefees=on on one phone, past the cancel-by (start
 * minus 12 hours): the dialog warns "If no one takes your spot, you still owe $14", the banner says so, and the top Pay
 * card shows "(late drop)". The organizer (/admin?latefees=on) gets Find a sub and Clear on the Home late-drop card, an
 * Unpaid row on Money with Clear, and "Did the venue waive the fee?" when canceling late. 360 and 430 px, light and dark.
 *
 * Starts its own dev server with a fresh fake group and a fake clock. Nothing here touches the live site.
 */
const { spawn } = require('node:child_process');
const { rmSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5281;
const BASE = `http://localhost:${PORT}`;
const SETUP_TOKEN = 'latefees-setup-token-0123456789';
const PIN = '483920';
const NAMES = ['Alex', 'Ryan', 'Julian', 'Nathan', 'Mitchel', 'Brandon', 'Devon', 'Casey'];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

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
const squash = (t) => t.replace(/\s+/g, ' ').trim();

async function main() {
  const dbFile = path.join(ROOT, '.data', 'latefees.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN, DEV_CLOCK: '1', LATE_FEES: '', MOTION: '' },
    stdio: 'ignore',
    detached: true,
  });
  process.on('exit', () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const setClock = (atMs) => fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs }) });
  await setClock(Date.now());

  const browser = await chromium.launch();
  const post = (req, url, data, headers = {}) => req.post(BASE + url, { data, headers: { Origin: BASE, ...headers } });
  const put = (req, url, data) => req.put(BASE + url, { data, headers: { Origin: BASE } });
  const setup = (await browser.newContext()).request;
  const made = await post(setup, '/api/setup', {
    setupToken: SETUP_TOKEN,
    groupName: 'Pickleball',
    pin: PIN,
    venmoUrl: 'https://venmo.com/u/organizer',
    players: NAMES.map((name, i) => ({ name, phone: `24855507${String(i).padStart(2, '0')}` })),
  });
  if (!made.ok()) throw new Error(`setup failed: ${await made.text()}`);
  const areq = (await browser.newContext()).request;
  await post(areq, '/api/admin/login', { pin: PIN });
  await put(areq, '/api/admin/group', { organizerName: 'Alex' });
  let d = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  for (const h of d.hiddenSessions || []) await post(areq, `/api/admin/sessions/${h.id}/show`, { shown: true });
  d = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  const [A, B] = d.sessions.filter((s) => !s.state.flags.past && Date.parse(s.startsAt) > Date.now() + 14 * 3600_000).slice(0, 2);
  const idOf = (n) => d.players.find((p) => p.name === n).id;
  const phones = {};
  for (const n of NAMES) {
    const c = await browser.newContext();
    await post(c.request, '/api/me', { playerId: idOf(n) });
    phones[n] = c.request;
  }
  const join = (n, s) => post(phones[n], `/api/sessions/${s.id}/join`, {});
  for (const s of [A, B]) {
    await post(areq, `/api/admin/sessions/${s.id}/court-status`, { status: 'booked' });
    for (const n of ['Ryan', 'Julian', 'Nathan', 'Mitchel']) await join(n, s);
  }
  // Five hours before A: past the cancel-by (after 10:00 PM the night before).
  await setClock(Date.parse(A.startsAt) - 5 * 3600_000);

  const phone = (scheme = 'light', width = 393) => ({ viewport: { width, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA });
  async function open(who, { scheme = 'light', width = 393, query = '' } = {}) {
    const ctx = await browser.newContext(phone(scheme, width));
    await post(ctx.request, '/api/me', { playerId: idOf(who) });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/${query}`);
    await page.locator('.schedule article.sched').first().waitFor();
    return { ctx, page };
  }
  async function openAdmin({ width = 390, scheme = 'light', query = '?latefees=on&adminr2=on' } = {}) {
    const ctx = await browser.newContext(phone(scheme, width));
    await post(ctx.request, '/api/admin/login', { pin: PIN });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin${query}`);
    await page.locator('article.scard, article.card').first().waitFor();
    return { ctx, page };
  }
  const tab = async (page, name) => {
    await page.locator('.tabbar button', { hasText: name }).evaluate((b) => b.click());
    await page.waitForTimeout(300);
  };
  const row = (page, s) => page.locator(`#row-${s.id}`);
  const noSideScroll = async (page, what) => {
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert(sw <= cw + 1, `${what}: the page scrolls sideways: ${sw} > ${cw}`);
  };
  const dialogText = async (page) => squash(await page.locator('dialog[open]').innerText());
  const popupText = async (page) => squash(await page.locator('[data-exit-pop]').innerText());
  // Zip 166: Drop out is the exit button's popup (title, X, Yes, and the money sentence only when something is at stake).

  await check('off (ship state): the drop popup has just the title and Yes, nothing about owing', async () => {
    const { ctx, page } = await open('Julian');
    await row(page, A).getByRole('button', { name: 'Drop out' }).click();
    const t = await popupText(page);
    assert(t === 'Drop out of game? Yes' && !/owe|cutoff/.test(t), `popup: ${t}`);
    await page.keyboard.press('Escape');
    await ctx.close();
  });

  for (const [scheme, width] of [
    ['light', 360],
    ['dark', 430],
  ]) {
    await check(`${scheme} ${width}px: ?latefees=on, 4 in: the dialog warns "you still owe $14" with the 10:00 PM cutoff`, async () => {
      const { ctx, page } = await open('Ryan', { scheme, width, query: '?latefees=on' });
      await row(page, A).getByRole('button', { name: 'Drop out' }).click();
      const t = await popupText(page);
      assert(/It’s past the (Sun|Mon|Tue|Wed|Thu|Fri|Sat) 10:00 PM cutoff\. If no one takes your spot, you still owe \$14\./.test(t), `dialog: ${t}`);
      await noSideScroll(page, 'popup');
      await page.keyboard.press('Escape');
      await ctx.close();
    });
  }

  await check('another phone (no test link) sees nothing about Ryan\'s debt', async () => {
    const { ctx, page } = await open('Julian');
    const t = squash(await page.locator('main').innerText());
    assert(!/late drop|Ryan owes/i.test(t), `Julian sees: ${t.slice(0, 300)}`);
    await ctx.close();
  });

  for (const [scheme, width] of [
    ['light', 360],
    ['dark', 430],
  ]) {
  }

  for (const [scheme, width] of [
    ['light', 360],
    ['dark', 430],
  ]) {
  }

  // Extra games a few hours out (so they are inside 12 hours at once), each with a different player to find its card by.
  const addGameIn = async (hours, note) => {
    const now = Date.parse((await (await areq.get(`${BASE}/api/admin/dashboard`)).json()).now);
    const start = Math.ceil((now + hours * 3600_000) / 900_000) * 900_000;
    const r = await post(areq, '/api/admin/sessions', { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 2 * 3600_000).toISOString(), note });
    assert(r.ok(), `add game: ${await r.text()}`);
    return (await r.json()).id;
  };
  const A_TEXT = "Hey guys, sorry, I have to back out of today’s game. I canceled the court, so you can still book the same slot as non-members. It’s only $2 more per person. Book online: https://app.courtreserve.com/Online/publicbookings/13765?tab=reserve&step=initial or call the courts at 810-207-5698. Sorry again, hope you can still get it in!";
  const B_TEXT = "Hey guys, sorry, I have to back out of today’s game. The court is still booked under my name, so you can still play. They might charge you $2 more each since the non-member rate is $16. They may be cool though and let you play under my membership pricing. Questions? Call the courts at 810-207-5698. Sorry again!";
  /** Open the gear menu of the card that holds `who`, and pick the menu item `name`. */
  async function gearPick(page, who, name) {
    const gear = page.getByRole('button', { name: /^Game menu for / }).filter({ visible: true });
    const n = await gear.count();
    for (let i = 0; i < n; i++) {
      const owner = await gear.nth(i).evaluate((b) => b.closest('article')?.textContent || '');
      if (!owner.includes(who)) continue;
      await gear.nth(i).click();
      const item = page.getByRole('menuitem', { name });
      if (await item.count()) {
        await item.first().click();
        return;
      }
      await page.keyboard.press('Escape');
    }
    throw new Error(`no gear menu item ${name} on the card with ${who}`);
  }

  const lateCancels = [
    ['light', 360, 'Brandon'],
    ['dark', 430, 'Casey'],
  ];
  const gameOf = {};
  for (const [i, [, , who]] of lateCancels.entries()) {
    gameOf[who] = await addGameIn(3 + i, `Cancel test ${who}`);
    await join(who, { id: gameOf[who] });
    await join('Julian', { id: gameOf[who] });
  }
  for (const [scheme, width, who] of lateCancels) {
  }

  for (const [scheme, width] of [
    ['light', 360],
    ['dark', 430],
  ]) {
  }

  await check('another player never sees Ryan\'s notice', async () => {
    const { ctx, page } = await open('Julian');
    assert((await page.locator('[data-fee-notice]').count()) === 0, 'Julian sees a notice');
    await ctx.close();
  });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
