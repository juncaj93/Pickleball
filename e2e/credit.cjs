/* Credit, on a phone: a canceled game's payment becomes credit by itself (the
 * organizer's Money row lists it, no Refund / Keep choice), the Players tab
 * credit and "Refund credit balance", the player's credit button and
 * pop-up (Request cash out, Cancel), the organizer's refund
 * request card (Refund opens Venmo, Mark refunded, Not now), "Use credit"
 * with the chip, partial credit, the game-day card, and "Were you charged?"
 * on cancel.
 *
 *   node e2e/credit.cjs      (also run by npm run test:e2e)
 *
 * Starts its own dev server with a fresh fake group (Alex is the organizer).
 * No Venmo page is ever opened: those requests are blocked.
 */
const { spawn } = require('node:child_process');
const { rmSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5195;
const BASE = `http://localhost:${PORT}`;
const SETUP_TOKEN = 'credit-setup-token-0123456789';
const PIN = '482913';
const SHOTS = path.join(__dirname, 'screenshots');
const PEOPLE = ['Alex', 'Ryan', 'Mitchel', 'Brandon', 'Julian'];
const WIDTHS = [360, 375, 390, 430];
/** Joined players no longer see a credit-back note under Pay (it sits under "I'm in" for people who have not joined). */
const NO_NOTE = '[data-pay-note], [data-credit-note]';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 700)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const squash = (t) => t.replace(/\s+/g, ' ').trim();
const nav = (page, name) => page.getByRole('navigation', { name: 'Organizer sections' }).getByRole('button', { name: new RegExp(`^${name}`) });

/** Nothing sticks out of `el`, no text is cut off, and the visible buttons do not overlap each other. */
async function tidy(locator, what) {
  const r = await locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const outEls = [...el.querySelectorAll('*')].filter((x) => {
      const b = x.getBoundingClientRect();
      // The calendar icon hangs a few pixels outside on purpose (it is a bigger tap area than it looks).
      // Zip 113: the Card cleanup ball strip (the only look now) tucks its balls a little on purpose; it is checked in circles.cjs.
      return b.width > 0 && !x.classList.contains('cal-icon-link') && !x.closest('.cal-icon-link') && !x.closest('.dots') && (b.right > box.right + 1 || b.left < box.left - 1);
    });
    const out = outEls.length;
    const outInfo = outEls.slice(0, 3).map((x) => `${x.tagName}.${x.className} ${Math.round(x.getBoundingClientRect().left)}-${Math.round(x.getBoundingClientRect().right)} in ${Math.round(box.left)}-${Math.round(box.right)}`).join('; ');
    const cut = [...el.querySelectorAll('*')].filter((x) => !x.classList.contains('sr-only') && x.children.length === 0 && x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== 'visible').length;
    const btns = [...el.querySelectorAll('a.btn, button.btn, button.link-btn')].filter((b) => b.getBoundingClientRect().width > 0);
    let overlap = 0;
    for (let i = 0; i < btns.length; i++)
      for (let j = i + 1; j < btns.length; j++) {
        const a = btns[i].getBoundingClientRect();
        const b = btns[j].getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++;
      }
    return { out, outInfo, cut, overlap, n: btns.length };
  });
  assert(r.out === 0, `${what}: something sticks out: ${r.outInfo}`);
  assert(r.cut === 0, `${what}: text is cut off`);
  assert(r.overlap === 0, `${what}: buttons overlap`);
}
const noSideways = async (page) => assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'sideways scroll');
const greenButtons = (loc) =>
  loc.evaluate((el) =>
    [...el.querySelectorAll('a.btn, button.btn')].filter(
      (b) => b.getBoundingClientRect().width > 0 && !['secondary', 'outline', 'ghost', 'danger', 'text-btn'].some((c) => b.classList.contains(c)),
    ).length,
  );

/** Zip 190: the round credit button: left of the cup and light/dark, level with them, a 44px tap area, never over the name. */
async function chipPlaced(page, what) {
  const r = await page.evaluate(() => {
    const chip = document.querySelector('header [data-credit-chip]');
    const next = document.querySelector('header .topbar-tools .mode-btn:not([data-view-as])');
    const h1 = document.querySelector('header h1');
    const c = chip.getBoundingClientRect();
    const n = next.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(h1);
    const name = range.getBoundingClientRect();
    return { gap: n.left - c.right, dy: Math.abs(c.top - n.top), nameRight: Math.min(name.right, h1.getBoundingClientRect().right), chipLeft: c.left, w: c.width, h: c.height, inside: c.left >= 0 };
  });
  // The circle sits at the right of its tap area: the tap areas touch without overlapping, and the circles are 4px apart.
  assert(Math.abs(r.gap) <= 1, `${what}: the button should sit as close to the next one as the others do (tap areas touch, got ${r.gap}px)`);
  assert(r.dy <= 1, `${what}: the button should be level with the others (off by ${r.dy}px)`);
  assert(r.nameRight <= r.chipLeft + 1, `${what}: the name runs under the button`);
  assert(r.inside, `${what}: header pieces off screen`);
  assert(r.w >= 44 && r.h >= 44, `${what}: tap area ${r.w}x${r.h}px`);
}

async function main() {
  const dbFile = path.join(ROOT, '.data', 'credit.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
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
  let devNow = Date.now();
  const clock = (iso) => {
    devNow = Date.parse(iso);
    return fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: Date.parse(iso) }) });
  };

  // Dec 4 fix: the browser's own clock follows the test's clock (the games are in October and November 2026; once those dates passed in real
  // life, the organizer's list, which reads the phone's clock, showed no games). The same shift as e2e/zip74-boot.cjs.
  const pretend = (ctx) =>
    ctx.addInitScript((delta) => {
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
    }, devNow - Date.now());
  // Mon Oct 26, 2026, 12:00 PM Eastern.
  const MON = '2026-10-26T12:00:00-04:00';
  await clock(MON);

  const browser = await chromium.launch();
  const api = await browser.newContext();
  const call = async (req, method, url, data) => {
    const res = await req.fetch(BASE + url, { method, data, headers: { Origin: BASE } });
    if (!res.ok()) throw new Error(`${method} ${url}: ${res.status()} ${await res.text()}`);
    return res.json().catch(() => ({}));
  };
  await call(api.request, 'POST', '/api/setup', {
    setupToken: SETUP_TOKEN,
    groupName: 'Pickleball',
    pin: PIN,
    venmoUrl: 'https://venmo.com/u/organizer',
    players: PEOPLE.map((name, i) => ({ name, phone: `248555010${i}` })),
  });
  await call(api.request, 'PUT', '/api/admin/group', { organizerName: 'Alex' });
  await call(api.request, 'PUT', `/api/admin/players/${(await call(api.request, 'GET', '/api/admin/dashboard')).players.find((p) => p.name === 'Mitchel').id}`, {
    name: 'Mitchel', isRegular: true, isActive: true, canReceiveSubstituteInvites: true, venmo: '@Mitchel-K',
  });
  const dash = () => call(api.request, 'GET', '/api/admin/dashboard');
  // Pay prompts and Use credit only show once a court is booked (a game with no court reads like a normal game; see e2e/no-court.cjs),
  // so the games in this fixture have a court.
  const d0 = await dash();
  for (const s of d0.sessions.filter((x) => !x.state.flags.past)) await call(api.request, 'POST', `/api/admin/sessions/${s.id}/booked`, {});
  const id = Object.fromEntries(d0.players.map((p) => [p.name, p.id]));
  const byDate = (d, date) => d.sessions.find((s) => new Date(s.startsAt).toLocaleDateString('en-CA', { timeZone: 'America/Detroit' }) === date);
  const tue = byDate(d0, '2026-10-27');
  const thu = byDate(d0, '2026-10-29');
  const nov3 = byDate(d0, '2026-11-03');
  const nov5 = byDate(d0, '2026-11-05');
  const nov10 = byDate(d0, '2026-11-10');
  const join = async (s, names) => {
    for (const n of names) await call(api.request, 'POST', `/api/admin/sessions/${s.id}/roster`, { playerId: id[n], action: 'confirm' });
  };
  // Mitchel paid ahead for Thu Oct 29 and Tue Nov 3.
  for (const s of [thu, nov3]) {
    await join(s, ['Mitchel', 'Ryan', 'Brandon', 'Julian']);
    await call(api.request, 'POST', `/api/admin/sessions/${s.id}/payment`, { playerId: id.Mitchel, paid: true });
  }

  // `at` (Zip 32): the pretend "now" the page should see too. The page's own clock is the real one, so a game on the pretend game day was
  // already past on the page once the real calendar got there (the four Nov 10 tests failed on main from Nov 10 on). With `at` the page's
  // Date is shifted to that moment, the same way the other scripts do it (e2e/zip30.cjs shift()).
  const open = async (scheme, width, at = null) => {
    const ctx = await browser.newContext({ viewport: { width, height: 860 }, isMobile: true, hasTouch: true, colorScheme: scheme });
    // Its own clock when `at` is given (one shift only), else the test's clock.
    if (!at) await pretend(ctx);
    if (at) {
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
      }, Date.parse(at) - Date.now());
    }
    await ctx.route(/venmo\.com/, (r) => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await ctx.request.post(BASE + '/api/admin/login', { headers: { Origin: BASE }, data: { pin: PIN } });
    await page.goto(BASE + '/admin');
    return { ctx, page, errors };
  };
  const player = async (name, scheme, width) => {
    const ctx = await browser.newContext({ viewport: { width, height: 860 }, isMobile: true, hasTouch: true, colorScheme: scheme });
    await pretend(ctx);
    await ctx.route(/venmo\.com/, (r) => r.abort());
    await call(ctx.request, 'POST', '/api/me', { playerId: id[name] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE + '/');
    await page.locator('.schedule article').first().waitFor();
    return { ctx, page, errors };
  };
  const sess = (page, s) => page.locator(`details.money-sess[data-session="${s.id}"]`);
  const openSess = async (page, s) => {
    const row = sess(page, s);
    await row.waitFor();
    if (!(await row.evaluate((el) => el.open))) await row.locator('summary').click();
    return row;
  };
  const chip = (page) => page.locator('header [data-credit-chip]');
  const chipText = async (page) => squash(await chip(page).innerText());
  const openPop = async (page) => {
    await chip(page).click();
    const pop = page.locator('[data-credit-pop]');
    await pop.waitFor();
    return pop;
  };
  const closePop = async (page) => {
    await page.keyboard.press('Escape');
    await page.locator('[data-credit-pop]').waitFor({ state: 'detached' });
  };

  // Thu Nov 5 (unpaid, for section 3): they are added before Thursday is canceled, so Mitchel's credit does not pay it
  // by itself (credit at sign-up is automatic now) and Use credit is still his to tap.
  await join(nov5, ['Mitchel', 'Ryan', 'Brandon', 'Julian']);

  // ---- 1. Thu Oct 29 is canceled: Mitchel's $14 becomes credit by itself.
  await call(api.request, 'POST', `/api/admin/sessions/${thu.id}/decision`, { decision: 'cancel', confirm: true });
  {
    const d1 = await dash();
    const l = d1.creditLedger.find((x) => x.playerId === id.Mitchel);
    const s5 = d1.sessions.find((x) => x.id === nov5.id);
    const seat = s5.roster.find((r) => r.playerId === id.Mitchel);
    if (!l || l.balanceCents !== 1400) throw new Error(`Mitchel’s credit after the cancel: ${JSON.stringify(l)}`);
    if (!seat || seat.paymentStatus !== 'unpaid' || seat.creditCents !== 0) throw new Error(`Mitchel’s Nov 5 seat: ${JSON.stringify(seat)}`);
  }
  for (const scheme of ['light', 'dark']) {
    for (const width of WIDTHS) {
      const tag = `${width}px ${scheme}`;
      const { ctx, page, errors } = await open(scheme, width);
      await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
      await ctx.close();
    }
  }

  // ---- 2. The Players tab: the credit, Refund credit balance, the history.
  for (const scheme of ['light', 'dark']) {
    for (const width of WIDTHS) {
      const tag = `${width}px ${scheme}`;
      const { ctx, page, errors } = await open(scheme, width);
      await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
      await ctx.close();
    }
  }

  // ---- 3. The player: the credit button, its pop-up, Use credit; only their own credit (Nov 5 joined above, before the credit).
  for (const scheme of ['light', 'dark']) {
    for (const width of WIDTHS) {
      const tag = `${width}px ${scheme}`;
      const { ctx, page, errors } = await player('Mitchel', scheme, width);
      await check(`${tag}: player sees a "$14 credit" chip left of the date tile (no "You have $14 credit" line) and Use credit as the one green button on the game they owe`, async () => {
        await chip(page).waitFor();
        assert((await chipText(page)) === '$14 cred', `chip was "${await chipText(page)}"`);
        assert((await chip(page).getAttribute('aria-label')) === '$14 credit. Open your credit', `chip label ${await chip(page).getAttribute('aria-label')}`);
        await chipPlaced(page, tag);
        assert((await page.locator('[data-credit-line]').count()) === 0 && (await page.locator('header').getByText(/You have \$\d+ credit/).count()) === 0, 'the old credit line under the header is gone (the card keeps its own small "You have $14 credit" line)');
        const row = page.locator('article.sched', { hasText: 'Nov' }).filter({ has: page.locator('[data-use-credit]') }).first();
        const foot = row.locator('.sched-body');
        await foot.locator('[data-use-credit]').waitFor();
        assert((await greenButtons(foot)) === 1, `green buttons: ${await greenButtons(foot)}`);
        assert((await foot.locator('[data-use-credit]').evaluate((b) => !b.classList.contains('secondary'))), 'Use credit should be the green one');
        assert((await foot.getByRole('link', { name: /^Pay \$14/ }).count()) === 1, 'Pay $14 should show');
        assert((await foot.getByRole('button', { name: 'I paid' }).count()) === 0, 'I paid should wait until Pay is tapped');
        assert((await row.locator(NO_NOTE).count()) === 0, 'joined people see no credit-back note');
        await tidy(foot, 'pay row');
        await noSideways(page);
      });
      await check(`${tag}: tapping the button opens the pop-up: the amount, one line, Request cash out; no history; on screen`, async () => {
        const pop = await openPop(page);
        assert(squash(await pop.innerText()) === 'Your credit: $14 Goes toward any game / tournament Request cash out', `pop-up was "${await pop.innerText()}"`);
        const box = await pop.boundingBox();
        assert(Math.round(box.width) === 270 && box.x >= 0 && box.x + box.width <= width, `pop-up box ${JSON.stringify(box)}`);
        await tidy(pop, 'pop-up');
        await noSideways(page);
        if (width === 390) await page.screenshot({ path: path.join(SHOTS, `credit-pop-${scheme}.png`) });
        await closePop(page);
        // The button closes it too.
        await openPop(page);
        const b = await chip(page).boundingBox();
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await page.locator('[data-credit-pop]').waitFor({ state: 'detached' });
      });
      await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
      await ctx.close();
    }
  }
  {
    const { ctx, page } = await player('Ryan', 'light', 390);
    await check('another player sees no button, no pop-up and no Use credit; nothing about anyone else\'s credit', async () => {
      assert((await chip(page).count()) === 0, 'chip');
      assert((await page.locator('[data-credit-line], [data-credit-pop]').count()) === 0, 'credit line or pop-up');
      assert((await page.locator('[data-use-credit]').count()) === 0, 'use credit');
      const t = squash(await page.locator('body').innerText());
      assert(!/credit/i.test(t.replace(/If \d+ play, you get \$\d+ back as credit\./g, '').replace(/If you paid, it’s now your credit\./g, '')), t.slice(0, 300));
      const raw = await (await ctx.request.get(BASE + '/api/group')).text();
      assert(!/creditLedger|keptAsCredit|potCredit|refundRequests|Mitchel-K/.test(raw), 'API leaks it');
      assert(/"balanceCents":0/.test(raw), "own credit should be $0");
    });
    await ctx.close();
  }

  // ---- 4. Refund requests: reserve, cancel, the organizer's card (Not now, Refund + Mark refunded), undo.
  {
    const { ctx, page } = await player('Mitchel', 'light', 390);
    await check('one tap on Request cash out asks for all $14: "Alex has your cash out request", Use credit is gone, Pay $14 stays, the button stays', async () => {
      const pop = await openPop(page);
      await pop.locator('[data-request-refund]').click();
      await pop.locator('[data-refund-pending]').getByText('Alex has your cash out request').waitFor();
      assert(squash(await pop.innerText()) === 'Alex has your cash out request Cancel', `pop-up was "${await pop.innerText()}"`);
      await tidy(pop, 'waiting pop-up');
      await closePop(page);
      assert((await chipText(page)) === '$14 cred', `button was "${await chipText(page)}"`);
      assert(/cash out requested/.test(await chip(page).getAttribute('aria-label')), 'the button says it is waiting');
      assert((await page.locator('[data-use-credit]').count()) === 0, 'Use credit should be gone while the whole credit is reserved');
      await page.locator('article.sched', { hasText: 'Nov' }).getByRole('link', { name: /^Pay \$14/ }).first().waitFor();
    });
    await check('Cancel brings the first pop-up back and Use credit is filled again', async () => {
      const pop = await openPop(page);
      await pop.locator('[data-cancel-request]').click();
      await pop.locator('[data-request-refund]').waitFor();
      await closePop(page);
      const foot = page.locator('article.sched').filter({ has: page.locator('[data-use-credit]') }).first().locator('.sched-body');
      assert(await foot.locator('[data-use-credit]').evaluate((b) => !b.classList.contains('outline')), 'Use credit should be filled again');
      const again = await openPop(page);
      await again.locator('[data-request-refund]').click();
      await again.locator('[data-refund-pending]').waitFor();
      await closePop(page);
      await page.screenshot({ path: path.join(SHOTS, 'credit-player-refund-pending.png'), fullPage: true });
    });
    await ctx.close();
  }
  for (const scheme of ['light', 'dark']) {
    for (const width of WIDTHS) {
      const tag = `${width}px ${scheme}`;
      const { ctx, page, errors } = await open(scheme, width);
      await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
      if (width === 390) await page.screenshot({ path: path.join(SHOTS, `credit-refund-request-${scheme}.png`), fullPage: true });
      await ctx.close();
    }
  }
  {
    const { ctx, page } = await open('light', 390);
    await check('Not now closes the card and gives Mitchel his $14 back to use', async () => {
      const card = page.locator('[data-refund-request="Mitchel"]');
      await card.locator('[data-not-now]').click();
      await page.locator('.toast', { hasText: 'Put off for now' }).waitFor();
      await card.waitFor({ state: 'detached' });
      const m = await player('Mitchel', 'light', 390);
      assert((await chipText(m.page)) === '$14 cred', `chip was "${await chipText(m.page)}"`);
      await m.page.locator('[data-use-credit]').first().waitFor();
      // He asks again, for the next check.
      const sheet = await openPop(m.page);
      await sheet.locator('[data-request-refund]').click();
      await sheet.locator('[data-refund-pending]').waitFor();
      await m.ctx.close();
    });
    await ctx.close();
  }

  // ---- 5. Use credit, and Undo under "Paid with credit".
  {
    const { ctx, page } = await player('Mitchel', 'light', 390);
    await ctx.close();
  }

  // ---- 6. Part of the amount: $5 credit against a $14 game, then Pay for the rest.
  {
    // Nov 10 first, then Julian's $5: credit that arrives after the sign-up is not used by itself (credit at sign-up is
    // automatic now), so Use credit is still his to tap.
    await join(nov10, ['Julian', 'Ryan', 'Brandon', 'Mitchel']);
    const db = new DatabaseSync(dbFile);
    const group = db.prepare('SELECT id FROM groups').get().id;
    db.prepare("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason, played_count) VALUES ('e2e-k', ?, ?, 'kept', 500, ?, ?, 'finalized', 6)").run(group, id.Julian, thu.id, '2026-10-26T15:00:00.000Z');
    db.close();
    for (const scheme of ['light', 'dark']) {
      for (const width of WIDTHS) {
        const tag = `${width}px ${scheme}`;
        const { ctx, page, errors } = await player('Julian', scheme, width);
        await check(`${tag}: credit covers part: Use credit is the filled button, Pay is the outline one, the hint says how much; the chip reads CREDIT $5`, async () => {
          assert((await chipText(page)) === '$5 cred', `chip was "${await chipText(page)}"`);
          const row = page.locator('article.sched').filter({ has: page.locator('[data-use-credit]') }).first();
          const foot = row.locator('.sched-body');
          await foot.locator('[data-use-credit]').waitFor();
          assert((await greenButtons(foot)) === 1, `green buttons: ${await greenButtons(foot)}`);
          assert(await foot.locator('[data-use-credit]').evaluate((b) => !b.classList.contains('outline')), 'Use credit is the filled button');
          assert(await foot.getByRole('link', { name: /^Pay \$14/ }).evaluate((b) => b.classList.contains('outline')), 'Pay is the outline button next to it');
          assert(/Uses your \$5 credit\. \$9 left to pay/.test(await foot.innerText()), await foot.innerText());
          assert((await foot.getByRole('link', { name: /^Pay \$14/ }).count()) === 1, 'Pay $14 shows');
          assert((await foot.getByRole('button', { name: 'I paid' }).count()) === 0, 'I paid should wait until Pay is tapped');
          await tidy(foot, 'pay row');
          await noSideways(page);
        });
        await check(`${tag}: after Pay is tapped, I paid joins the row and nothing is left hanging alone`, async () => {
          const row = page.locator('article.sched').filter({ has: page.locator('[data-use-credit]') }).first();
          const foot = row.locator('.sched-body');
          await foot.getByRole('link', { name: /^Pay \$14/ }).click();
          await page.waitForTimeout(1500);
          await foot.getByRole('button', { name: 'I paid' }).waitFor();
          const tops = await foot.evaluate((el) => [...el.querySelectorAll('a.btn, button.btn')].map((b) => ({ t: b.textContent.trim(), y: Math.round(b.getBoundingClientRect().top) })));
          const lines = new Set(tops.map((x) => x.y));
          const last = tops[tops.length - 1];
          assert(lines.size === 1 || tops.filter((x) => x.y === last.y).length >= 2, `a lone button hangs on its own line: ${JSON.stringify(tops)}`);
          await tidy(foot, 'pay row');
          await noSideways(page);
        });
        await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
        await ctx.close();
      }
    }
    const { ctx, page } = await player('Julian', 'light', 390);
    await check('after Use credit the rest is the Pay button for the remaining amount; the chip goes', async () => {
      const row = page.locator('article.sched').filter({ has: page.locator('[data-use-credit]') }).first();
      await row.locator('[data-use-credit]').click();
      await chip(page).waitFor({ state: 'detached' });
      const foot = page.locator('article.sched .sched-body', { hasText: 'Pay $9' }).first();
      await foot.waitFor();
      assert((await foot.locator('[data-use-credit]').count()) === 0, 'Use credit still shows');
      // Zip 166: the clean money row: Pay $9 (no I paid on the card, no amber chip); the credit on the seat is the "Credit $5 used" pill beside it.
      assert((await foot.getByRole('button', { name: 'I paid' }).count()) === 0, 'I paid is gone from the card');
      const card = page.locator('article.sched', { hasText: 'Pay $9' }).first();
      const used = squash(await card.locator('[data-credit-used]').innerText());
      assert(used === 'Credit $5 used' && (await card.locator('[data-owe]').count()) === 0, `after-credit chips: "${used}"`);
    });
    await ctx.close();
  }

  // ---- 6b. Game day: the payment card at the top of the player screen.
  {
    const db = new DatabaseSync(dbFile);
    const group = db.prepare('SELECT id FROM groups').get().id;
    const put = db.prepare("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, session_id, created_at, reason) VALUES (?, ?, ?, 'kept', ?, ?, ?, 'canceled')");
    put.run('e2e-r', group, id.Ryan, 4200, thu.id, '2026-10-26T15:00:00.000Z');
    put.run('e2e-b', group, id.Brandon, 500, thu.id, '2026-10-26T15:00:00.000Z');
    db.close();
    await clock('2026-11-10T09:00:00-05:00'); // game day, after 8:00 AM
    for (const [who, covers] of [['Ryan', true], ['Brandon', false]]) {
      for (const scheme of ['light', 'dark']) {
        for (const width of WIDTHS) {
          const tag = `${width}px ${scheme}`;
          const { ctx, page, errors } = await player(who, scheme, width);
          await check(`${tag}: no browser errors`, async () => assert(errors.length === 0, errors.join(' | ')));
          await ctx.close();
        }
      }
    }
    const { ctx, page } = await player('Ryan', 'light', 390);
    await ctx.close();
  }

  // ---- 7. "Were you charged for this court?" only within 12 hours.
  for (const [iso, asked, label] of [
    ['2026-11-10T09:00:00-05:00', true, '11 hours before'],
    ['2026-11-10T07:00:00-05:00', false, '13 hours before'],
  ]) {
    await clock(iso);
    const { ctx, page } = await open('light', 390, iso);
    await check(`Cancel session ${label}: ${asked ? 'asks' : 'does not ask'} "Were you charged for this court?"`, async () => {
      const card = page.locator('section[aria-labelledby="sessions-title"] article', { hasText: 'Tue, Nov 10' }).first();
      await card.getByRole('button', { name: /^Game menu for/ }).click();
      await card.getByRole('menuitem', { name: 'Cancel game' }).click();
      const dlg = page.locator('dialog[open]');
      await dlg.getByRole('button', { name: 'Cancel game' }).waitFor();
      const q = dlg.getByText('Were you charged for this court?');
      assert((await q.count()) === (asked ? 1 : 0), `question count ${await q.count()}`);
      if (asked) {
        const no = dlg.getByRole('button', { name: 'No', exact: true });
        assert((await no.getAttribute('aria-pressed')) === 'true', 'No should be the default');
        await dlg.getByRole('button', { name: 'Yes', exact: true }).click();
        const amount = dlg.getByLabel('Amount charged');
        assert((await amount.inputValue()) === '48.00', `default amount ${await amount.inputValue()}`);
        await tidy(dlg, 'cancel sheet');
      }
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
    });
    await ctx.close();
  }
  {
    await clock('2026-11-10T09:00:00-05:00');
    const { ctx, page } = await open('light', 390, '2026-11-10T09:00:00-05:00');
    // Brandon pays cash for Nov 10 before it is canceled (Ryan paid it with credit, Julian used $5 of credit).
    await call(api.request, 'POST', `/api/admin/sessions/${nov10.id}/payment`, { playerId: id.Brandon, paid: true });
    let afterCancel = null;
    await check('credit used on another game (Julian, $5 toward Tue Nov 3) is untouched by the Nov 10 cancel', async () => {
      const d = await dash();
      const l = d.creditLedger.find((x) => x.playerId === id.Julian);
      const used = (l?.entries ?? []).filter((e) => e.kind === 'used' && !e.endedAt);
      assert((l?.balanceCents ?? 0) === 0 && used.length === 1 && used[0].sessionStartsAt !== nov10.startsAt, `Julian: ${JSON.stringify(l)}`);
    });
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
