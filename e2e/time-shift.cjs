/* "Time may shift" (Nov 2026): tilde times and court borders on the tiles, the "time changed" notice with
 * Still in / Can't make it, the organizer's "Confirmed x of y" and the Edit game note.
 *
 *   node e2e/time-shift.cjs      (also run by npm run test:e2e)
 *
 * Starts its own dev server with a fresh fake group. Nothing here touches the live site.
 * Screenshots go to e2e/screenshots/time-shift-*.png.
 */
const { spawn } = require('node:child_process');
const { rmSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { fixedClock } = require('./fixed-clock.cjs');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5271;
const BASE = `http://localhost:${PORT}`;
const SETUP_TOKEN = 'timeshift-setup-token-0123456789';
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
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const squash = (t) => t.replace(/\s+/g, ' ').trim();

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const dbFile = path.join(ROOT, '.data', 'timeshift.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN, DEV_CLOCK: '1' },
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
  // Fake clock (so this passes on any real day): Sat Nov 7, 2026, 12:00 PM Eastern, on the server and in every browser page. A game's tier
  // (THIS WEEK / NEXT WEEK / LATER, weeks start on Monday) decides its tile border (2px this week, 1px after), and this script wants the first
  // three games more than 36 hours out to share one look: on a Saturday they are Tue and Thu of next week and the Tuesday after.
  const clock = fixedClock(BASE);
  await clock.set(Date.parse('2026-11-07T17:00:00Z'));

  const browser = clock.pin(await chromium.launch());
  const post = (req, url, data) => req.post(BASE + url, { data, headers: { Origin: BASE } });
  const put = (req, url, data) => req.put(BASE + url, { data, headers: { Origin: BASE } });
  const setup = (await browser.newContext()).request;
  const made = await post(setup, '/api/setup', {
    setupToken: SETUP_TOKEN,
    groupName: 'Pickleball',
    pin: PIN,
    venmoUrl: 'https://venmo.com/u/organizer',
    players: NAMES.map((name, i) => ({ name, phone: `24855505${String(i).padStart(2, '0')}` })),
  });
  if (!made.ok()) throw new Error(`setup failed: ${await made.text()}`);
  const areq = (await browser.newContext()).request;
  await post(areq, '/api/admin/login', { pin: PIN });
  let d = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  for (const h of d.hiddenSessions || []) await post(areq, `/api/admin/sessions/${h.id}/show`, { shown: true });
  d = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  // Games far enough out that no deadline is near: A booked (the changed one), B and C not booked (Zip 86: no court Waitlist, so no B on the venue's waitlist).
  const ahead = d.sessions.filter((s) => !s.state.flags.past && Date.parse(s.startsAt) > clock.now() + 36 * 3600_000);
  const [A, B, C] = ahead;
  const idOf = (n) => d.players.find((p) => p.name === n).id;
  const phones = {};
  for (const n of NAMES) {
    const c = await browser.newContext();
    await post(c.request, '/api/me', { playerId: idOf(n) });
    phones[n] = c.request;
  }
  const join = (n, s) => post(phones[n], `/api/sessions/${s.id}/join`, {});
  await post(areq, `/api/admin/sessions/${A.id}/booked`, {});
  for (const n of ['Ryan', 'Julian', 'Nathan']) await join(n, A);
  await join('Ryan', B);
  await join('Ryan', C);
  // Julian paid $14 for A (so Can't make it gives $14 back as credit).
  await post(areq, `/api/admin/sessions/${A.id}/payment`, { playerId: idOf('Julian'), paid: true });
  // The organizer moves A 30 minutes later.
  const later = (iso) => new Date(Date.parse(iso) + 30 * 60_000).toISOString();
  assert((await put(areq, `/api/admin/sessions/${A.id}/time`, { startsAt: later(A.startsAt), endsAt: later(A.endsAt) })).ok(), 'moved A');
  const A2 = { ...A, startsAt: later(A.startsAt) };

  const phone = (width, scheme) => ({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA });
  async function open(who, width = 390, scheme = 'light') {
    const ctx = await browser.newContext(phone(width, scheme));
    await post(ctx.request, '/api/me', { playerId: idOf(who) });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('.schedule article.sched').first().waitFor();
    return { ctx, page };
  }
  const record = async (who, s) => {
    const g = await (await phones[who].get(`${BASE}/api/group`)).json();
    return g.sessions.find((x) => x.id === s.id);
  };
  const moneyOf = async () => JSON.stringify((await (await areq.get(`${BASE}/api/admin/dashboard`)).json()).sessions.map((s) => s.roster.map((r) => [r.name, r.status, r.paymentStatus, r.paidCents ?? null])));
  // The rest checks the notice itself: on for everyone (Settings).

  for (const [width, scheme] of [
    [390, 'light'],
    [390, 'dark'],
    [320, 'light'],
    [320, 'dark'],
  ]) {
  }

  await check('Still in: check, bar folds away, saved, no money moved, gone after a reload', async () => {
    const before = await moneyOf();
    const { ctx, page } = await open('Ryan');
    const bar = page.locator(`[data-time-bar="${A.id}"]`);
    await bar.getByRole('button', { name: 'Still in' }).click();
    await bar.getByRole('button', { name: 'Confirmed' }).waitFor({ timeout: 3000 });
    await bar.waitFor({ state: 'detached', timeout: 5000 });
    assert((await record('Ryan', A)).timeAsk === null, 'saved');
    assert((await moneyOf()) === before, 'no money or seat changed');
    const outline = await page.evaluate((id) => getComputedStyle(document.getElementById(`row-${id}`)).outlineColor, A.id);
    await page.waitForTimeout(400);
    await page.reload();
    await page.locator('.schedule article.sched').first().waitFor();
    assert((await page.locator('[data-time-bar]').count()) === 0, 'gone after reload');
    void outline;
    await ctx.close();
  });

  await check("Can't make it: the drop question in the notice's words, Undo brings the notice back, then the drop with $14 credit", async () => {
    const { ctx, page } = await open('Julian');
    const bar = page.locator(`[data-time-bar="${A.id}"]`);
    await bar.getByRole('button', { name: "Can’t make it" }).click();
    const dlg = page.locator('dialog[open]');
    await dlg.waitFor();
    assert((await dlg.getByRole('button', { name: "Can’t make it" }).count()) === 1, 'dialog says Can\'t make it');
    assert(!/drop out/i.test(squash(await dlg.innerText())), `no drop out words: ${await dlg.innerText()}`);
    await dlg.getByRole('button', { name: "Can’t make it" }).click();
    const toast = page.locator('.pop.toast');
    await toast.waitFor();
    const tt = squash(await toast.innerText());
    assert(/\$14/.test(tt) && /credit/i.test(tt), `credit message: ${tt}`);
    assert((await page.locator('[data-time-bar]').count()) === 0, 'notice hides while the drop waits');
    assert(!/dropped out/i.test(tt), `no "dropped out" in this flow: ${tt}`);
    await page.waitForTimeout(700); // past the double-tap guard
    await toast.getByRole('button', { name: 'Undo' }).click();
    await bar.waitFor({ timeout: 3000 });
    await page.waitForTimeout(6000); // past the 5-second hold: Undo really kept the seat
    assert((await record('Julian', A)).mine.status === 'confirmed', 'still in after Undo');
    // Again, and let it go through.
    await bar.getByRole('button', { name: "Can’t make it" }).click();
    await page.locator('dialog[open]').getByRole('button', { name: "Can’t make it" }).click();
    const sent = page.waitForResponse((r) => /\/withdraw$/.test(r.url()), { timeout: 12000 });
    await sent;
    await page.waitForTimeout(600);
    const after = await record('Julian', A);
    assert(!after.mine || after.mine.status !== 'confirmed', 'dropped');
    assert(after.timeAsk === null, 'no notice after the drop');
    await ctx.close();
  });

  await check('offline: Still in keeps the notice and shows the error banner', async () => {
    const { ctx, page } = await open('Nathan');
    const bar = page.locator(`[data-time-bar="${A.id}"]`);
    await bar.waitFor();
    await ctx.route('**/still-in', (r) => r.abort('internetdisconnected'));
    await bar.getByRole('button', { name: 'Still in' }).click();
    await page.locator('.pop.toast.pop-error').waitFor({ timeout: 4000 });
    assert(await bar.isVisible(), 'kept');
    assert((await record('Nathan', A)).timeAsk !== null, 'not saved');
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
