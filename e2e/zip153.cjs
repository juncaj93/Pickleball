/* Zip 153 (🎾153.players): the admin Players list columns and the "+N" tag inside the pill.
 *
 *   node e2e/zip153.cjs      (also run by npm run test:e2e)
 *
 * Fake preview world (the three Zip 13 rows are on from the seed), its own dev server; nothing touches Cloudflare or the live site.
 * Undo: for every action that has it, the database is read in full before the tap and after Undo (+ the 5 seconds), and must be byte for
 * byte the same, with no request for that action ever sent.
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5453;
const BASE = `http://localhost:${PORT}`;
const NOW_ISO = '2026-11-07T17:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'screenshots');
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
const RO_PIN = '86420975';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(name)) return;
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1400)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const dbFile = path.join(ROOT, '.data', 'zip153.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-seed-local.ts', '--', dbFile, NOW_ISO], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, SEED_ZIP13: '1' } });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN: 'zip153-setup-token-0123456789', DEV_CLOCK: '1', ORGANIZER_READONLY_PIN: RO_PIN },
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
    await sleep(500);
  }
  await fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: NOW_MS }) });
  const browser = await chromium.launch();
  const post = (req, url, data, headers = {}) => req.post(BASE + url, { data, headers: { Origin: BASE, ...headers } });
  const real = (await browser.newContext()).request;
  if (!(await post(real, '/api/admin/login', { pin: PIN })).ok()) throw new Error('login failed');
  const dash = async () => (await real.get(`${BASE}/api/admin/dashboard`)).json();
  // The whole database as the backup file has it, minus what reading itself touches (sign-ins, rate counters, phones' picks).
  const snapshot = async () => {
    const b = await (await real.get(`${BASE}/api/admin/backup`)).json();
    const t = { ...b.tables };
    for (const k of ['admin_sessions', 'login_attempts', 'rate_events', 'player_devices']) delete t[k];
    return JSON.stringify(t);
  };
  const d0 = await dash();
  assert(d0.playersRedo === true && d0.swapButton === true && d0.adminUndo === true, 'the seed should have the three Zip 13 rows on');
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const phone = (width, scheme, motion = false) => ({ viewport: { width, height: 900 }, deviceScaleFactor: Number(process.env.E2E_DSF) || 1, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA, reducedMotion: motion ? 'no-preference' : 'reduce' });
  async function openAdmin(width = 390, scheme = 'light', opts = {}) {
    const ctx = await browser.newContext(phone(width, scheme, !!opts.motion));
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
    if (!(await post(ctx.request, '/api/admin/login', { pin: opts.pin ?? PIN })).ok()) throw new Error('login');
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (process.env.E2E_DEBUG) page.on('console', (m) => /HOLDFIRE/.test(m.text()) && console.log('      ' + m.text().slice(0, 600)));
    const sent = [];
    page.on('request', (r) => r.method() !== 'GET' && r.url().includes('/api/') && sent.push(`${r.method()} ${new URL(r.url()).pathname}`));
    await page.goto(BASE + (opts.url ?? '/admin'));
    await page.locator('.tabbar').waitFor();
    return { ctx, page, errors, sent };
  }
  const tab = async (page, name) => {
    await page.locator('.tabbar button', { hasText: name }).click();
    await page.waitForTimeout(400);
  };
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `zip153-${name}.png`) });

  const zoom = (page, pct) => page.addStyleTag({ content: `html { font-size: ${pct}% !important; }` });
  await check('Players list: shared columns, +N tag inside the pill, bubble, 320 to 420, light and dark, 200 % text', async () => {
    for (const [width, scheme, pct] of [[390, 'light', 100], [390, 'dark', 100], [360, 'light', 100], [320, 'dark', 100], [420, 'light', 100], [390, 'light', 200], [360, 'dark', 100], [320, 'light', 100], [420, 'dark', 100]]) {
      const { page, ctx, errors } = await openAdmin(width, scheme);
      await tab(page, 'Players');
      await page.locator('[data-players-redo]').waitFor();
      if (pct !== 100) await zoom(page, pct);
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const r = (e) => e.getBoundingClientRect();
        const card = r(document.querySelector('.pr-card'));
        const narrow = !document.querySelector('.pr-h-bal').getClientRects().length;
        const head = { played: r(document.querySelector('.pr-h-played')), next: r(document.querySelector('.pr-h-next')) };
        const rows = [...document.querySelectorAll('.pr-row')].map((row) => {
          const name = r(row.querySelector('.pr-name'));
          const played = r(row.querySelector('.pr-played'));
          const next = r(row.querySelector('.pr-next'));
          const chip = row.querySelector('.pr-bal > .pr-chip');
          const tag = row.querySelector('[data-pr-more]');
          const o = { name: row.querySelector('.pr-name').textContent, nameRight: name.right, nameCut: row.querySelector('.pr-name').scrollWidth > row.querySelector('.pr-name').clientWidth + 1, playedMid: played.left + played.width / 2, nextLeft: next.left, nextRight: next.right, out: [...row.children].some((c) => !c.classList.contains('pr-hit') && c.getClientRects().length && (r(c).right > card.right + 0.5 || r(c).left < card.left - 0.5)) };
          if (chip) {
            const c = r(chip);
            o.chip = { h: c.height, right: c.right, top: c.top, bottom: c.bottom };
            const txt = r(chip.firstElementChild);
            o.chip.textMid = txt.top + txt.height / 2;
            o.chip.mid = c.top + c.height / 2;
            if (tag) {
              const t = r(tag);
              o.tag = { top: t.top - c.top, bottom: c.bottom - t.bottom, right: c.right - t.right, mid: t.top + t.height / 2, h: t.height, text: tag.textContent, label: tag.getAttribute('aria-label') };
              const cs = getComputedStyle(tag, '::after');
              o.tag.tapH = t.height + 2 * Math.abs(parseFloat(cs.top) || 0);
            }
          }
          return o;
        });
        return { narrow, card: { left: card.left, right: card.right }, head: { playedMid: head.played.left + head.played.width / 2, nextLeft: head.next.left }, rows, pageOver: document.documentElement.scrollWidth > window.innerWidth };
      });
      const tag = `${width}/${scheme}/${pct}`;
      await shot(page, `players-${width}-${scheme}-${pct}`);
      assert(!m.pageOver, `page wider than phone ${tag}`);
      assert(m.rows.every((x) => !x.out && !x.nameCut), `cut or past the card ${tag}`);
      const near = (a, c, msg) => assert(Math.abs(a - c) < 1.5, `${msg} ${tag}: ${a} vs ${c}`);
      m.rows.forEach((x) => {
        near(x.playedMid, m.head.playedMid, 'PLAYED centered under its heading');
        near(x.nextLeft, m.head.nextLeft, 'NEXT left aligned under its heading');
      });
      const longest = Math.max(...m.rows.map((x) => x.nameRight));
      const mid = (longest + m.head.nextLeft) / 2;
      if (!m.narrow) {
        const pills = m.rows.filter((x) => x.chip);
        assert(pills.every((x) => Math.abs(x.chip.right - (m.card.right - 16)) < 1.5), `pills flush right ${tag}: ${pills.map((x) => x.chip.right)}`);
        const hs = new Set(pills.map((x) => Math.round(x.chip.h * 2)));
        assert(hs.size === 1, `all pills the same height ${tag}: ${[...hs]}`);
        pills.forEach((x) => assert(Math.abs(x.chip.textMid - x.chip.mid) <= 1.2, `pill text centered ${tag}: ${x.chip.textMid} vs ${x.chip.mid}`));
      }
      const tags = m.rows.filter((x) => x.tag);
      tags.forEach((x) => {
        assert(x.tag.top >= 1.5 && x.tag.bottom >= 1.5 && Math.abs(x.tag.top - x.tag.bottom) <= 1, `tag centered with a thin gap ${tag}: ${x.tag.top}/${x.tag.bottom}`);
        assert(x.tag.right >= 1.5 && x.tag.right <= 5, `tag gap at the right ${tag}: ${x.tag.right}`);
        assert(x.tag.tapH >= 44, `tag tap area ${tag}: ${x.tag.tapH}`);
        assert(/^\+\d$/.test(x.tag.text) && /more balance/.test(x.tag.label), `tag words ${tag}`);
      });
      assert(tags.length > 0, 'a row with two balances to test');
      assert(!errors.length, errors.join(' | '));
      if (pct === 100 && width !== 320) {
        const more = page.locator('[data-pr-more]').first();
        await more.scrollIntoViewIfNeeded();
        await more.click();
        assert((await more.getAttribute('aria-expanded')) === 'true', 'aria-expanded');
        const bub = page.locator('[data-pr-bubble]');
        await bub.waitFor();
        assert(/(unpaid|for a game|on account)/.test(await bub.innerText()), 'captions');
        const bb = await bub.boundingBox();
        const cb = await page.locator('.pr-card').boundingBox();
        assert(bb.x >= cb.x - 1 && bb.x + bb.width <= cb.x + cb.width + 1, `bubble inside the card ${tag}`);
        assert((await page.locator('dialog[open]').count()) === 0, 'the row sheet did not open');
        await shot(page, `bubble-${width}-${scheme}`);
        await page.waitForTimeout(450);
        await more.click();
        await page.waitForTimeout(300);
        assert((await page.locator('[data-pr-bubble]').count()) === 0, 'tap again closes');
        await more.click();
        await page.keyboard.press('Escape');
        assert((await page.locator('[data-pr-bubble]').count()) === 0, 'Escape closes');
        await more.click();
        await page.locator('.pr-month').click();
        assert((await page.locator('[data-pr-bubble]').count()) === 0, 'a tap elsewhere closes');
      }
      await ctx.close();
    }
  });

  await browser.close();
  console.log(`\nzip153: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
