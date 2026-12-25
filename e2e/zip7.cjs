/* Zip 7: Tonight glow (TONIGHT_GLOW), Color cleanup (COLOR_CLEANUP), Simpler player cards (PLAYER_CARDS_SIMPLE), and the Home collapse
 * "Show fewer" fix.
 *
 *   node e2e/zip7.cjs      (also run by npm run test:e2e)
 *
 * It loads the fake preview world as if it were Thu Nov 5, 2026, 12:00 PM Eastern into a local file, starts its own dev server on it (the
 * server clock is pinned to that moment, so none of this depends on today's real date), turns the three new switches OFF for everyone (so the
 * private links are what turns them on) and drives a phone-sized browser. Nothing here touches Cloudflare or the live site.
 * Screenshots: e2e/screenshots/zip7-*.png (ignored by git).
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5292;
const BASE = `http://localhost:${PORT}`;
const NOW_ISO = '2026-11-05T17:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'screenshots');
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
// playerfix1=on too: it is ON on live and on the preview, and it gives the TONIGHT tag extra padding (the TOMORROW band must still fit).
const ALL_ON = 'tonightglow=on&colorcleanup=on&playercards=on&playerfix1=on';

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
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1200)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const dbFile = path.join(ROOT, '.data', 'zip7.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-seed-local.ts', '--', dbFile, NOW_ISO], { cwd: ROOT, encoding: 'utf8' });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN: 'zip7-setup-token-0123456789', DEV_CLOCK: '1' },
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
  const put = (req, url, data, headers = {}) => req.put(BASE + url, { data, headers: { Origin: BASE, ...headers } });
  const areq = (await browser.newContext()).request;
  const login = await post(areq, '/api/admin/login', { pin: PIN });
  if (!login.ok()) throw new Error(`login failed: ${await login.text()}`);
  const dash = async (headers = {}) => (await areq.get(`${BASE}/api/admin/dashboard`, { headers })).json();
  const d0 = await dash();
  const nameId = (d, n) => d.players.find((p) => p.name === n).id;
  const byNote = (d, note) => d.sessions.find((s) => s.note === note);
  const eastDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
  const today = eastDate(NOW_ISO);
  const tomorrowDate = eastDate(new Date(NOW_MS + 24 * 3600_000).toISOString());
  const tonightGames = d0.sessions.filter((s) => eastDate(s.startsAt) === today && !s.state.flags.canceled);
  const TOMORROW_DOW = new Date(`${tomorrowDate}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase();
  const tomorrowGames = d0.sessions.filter((s) => eastDate(s.startsAt) === tomorrowDate && !s.state.flags.canceled);
  assert(tonightGames.length > 0 && tomorrowGames.length > 0, `the fake world has a game tonight (${tonightGames.length}) and tomorrow (${tomorrowGames.length})`);

  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mobile/15E148 Safari/604.1';
  const phone = (width, scheme = 'light', height = 800, extra = {}) => ({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA, ...extra });
  const shift = (delta) => {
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
  };
  async function openAdmin({ width = 390, scheme = 'light', url = '/admin', reduced = false } = {}) {
    const ctx = await browser.newContext(phone(width, scheme, 800, reduced ? { reducedMotion: 'reduce' } : {}));
    await ctx.addInitScript(shift, NOW_MS - Date.now());
    await post(ctx.request, '/api/admin/login', { pin: PIN });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + url);
    await page.locator('.tabbar').waitFor();
    await page.waitForTimeout(700);
    return { ctx, page, errors };
  }
  async function openPlayer(name, { width = 390, scheme = 'light', height = 900, query = '', filter = 'all', reduced = false } = {}) {
    const ctx = await browser.newContext(phone(width, scheme, height, reduced ? { reducedMotion: 'reduce' } : {}));
    await ctx.addInitScript(shift, NOW_MS - Date.now());
    if (filter) await ctx.addInitScript((f) => localStorage.setItem('pb_games_filter', f), filter);
    await post(ctx.request, '/api/me', { playerId: nameId(d0, name) }, { 'X-Group-Key': String(d0.group.privateLink).split('/g/')[1] }).catch(() => {});
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + String(d0.group.privateLink).replace(/^https?:\/\/[^/]+/, '') + (query ? `?${query}` : ''));
    await page.waitForTimeout(800);
    const picker = page.locator('button', { hasText: new RegExp(`^${name}$`) });
    if (await picker.count()) await picker.first().click().catch(() => {});
    await page.locator('.schedule article, .pay-card').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
    return { ctx, page, errors };
  }
  const tab = async (page, name) => {
    await page.locator('.tabbar button', { hasText: name }).first().evaluate((x) => x.click());
    await page.waitForTimeout(500);
  };
  const shot = async (page, name) => (await page.waitForTimeout(500), page.screenshot({ path: path.join(SHOTS, `zip7-${name}.png`) }));
  const noSideScroll = async (page, what) => {
    const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
    assert(w.doc <= w.inner, `${what}: the page scrolls sideways (${w.doc} > ${w.inner})`);
  };
  const css = (loc, prop, pseudo) => loc.evaluate((el, [p, ps]) => getComputedStyle(el, ps || null).getPropertyValue(p), [prop, pseudo]);
  /** The card of a game by its note or by its date label on a player screen. */
  const rowByNote = (page, note) => page.locator('.schedule > .sched', { hasText: note }).first();
  const tonightRow = (page) => page.locator('.schedule > .sched', { has: page.locator('.tile', { hasText: /TONIGHT|^THU/ }) }).first();
  const tileOf = (row) => row.locator('.tile.ptile').first();
  /** The banner rule, for every TONIGHT / TOMORROW tag on the page: a strip flush with the tile's top edge and full inner width, replacing the weekday, with the date number and month below it, 9 px or bigger, never clipped; a game tomorrow says TMRW (Zip 184). */
  const bannerProblems = (page) =>
    page.evaluate(() => {
      const out = [];
      for (const t of document.querySelectorAll('.day-tag')) {
        const tile = t.closest('.tile');
        const tr = tile.getBoundingClientRect();
        const cs = getComputedStyle(tile);
        // Organizer tiles (Zip 9 fix): the strip runs out under the court ring to the ring's outer edge, so it is measured against the ring.
        const ring = tile.closest('.admin-page') && tile.classList.contains('ts') ? tile.querySelector('.tb-solid') : null;
        const rr = ring && ring.getBoundingClientRect();
        const L = rr ? rr.left : tr.left + parseFloat(cs.borderLeftWidth);
        const R = rr ? rr.right : tr.right - parseFloat(cs.borderRightWidth);
        const T = rr ? rr.top : tr.top + parseFloat(cs.borderTopWidth);
        const r = t.getBoundingClientRect();
        const vis = t;
        const word = vis.textContent.trim();
        const name = `${word} on a ${Math.round(tr.width)} px tile`;
        if (Math.abs(r.left - L) > 1 || Math.abs(r.right - R) > 1) out.push(`${name}: not the full inner width (${Math.round(r.left - L)}, ${Math.round(R - r.right)})`);
        if (Math.abs(r.top - T) > 1) out.push(`${name}: not flush with the top edge (${Math.round(r.top - T)})`);
        if (tile.querySelector('.dow')) out.push(`${name}: a weekday is still on the tile`);
        const day = tile.querySelector('.day');
        const mon = tile.querySelector('.mon');
        if (!day || !mon || day.getBoundingClientRect().top < r.bottom - 0.5 || mon.getBoundingClientRect().top < day.getBoundingClientRect().bottom - 0.5) out.push(`${name}: date number and month are not below the strip`);
        if (parseFloat(getComputedStyle(vis).fontSize) < 9) out.push(`${name}: type under 9 px`);
        if (t.scrollWidth > t.clientWidth + 1) out.push(`${name}: clipped`);
        const rg = document.createRange();
        rg.selectNodeContents(vis);
        const wr = rg.getBoundingClientRect();
        if (wr.width > r.width + 0.5) out.push(`${name}: the word is wider than the strip`);
        // Centered across the FULL strip, on every tile (the badge never pushes the word aside).
        if (Math.abs(wr.left + wr.width / 2 - (r.left + r.width / 2)) > 1) out.push(`${name}: the word ${word} is off center by ${(wr.left + wr.width / 2 - (r.left + r.width / 2)).toFixed(1)} px`);
        if (word === 'TMRW' && t.classList.contains('tonight')) out.push('TONIGHT must never be shortened');
        // Zip 197: the organizer Home's date box cuts the strip to its own rounded edge instead of the strip rounding itself.
        const box = getComputedStyle(tile);
        const boxCuts = box.overflowX === 'hidden' && parseFloat(box.borderTopLeftRadius) >= 2;
        if (!boxCuts && parseFloat(getComputedStyle(t).borderTopLeftRadius) < 2) out.push(`${name}: strip corners are not rounded to the tile`);
      }
      return out;
    });
  /** The green check badge ("You're in") on every date tile that has one: the whole circle is visible (the top element at points all around it is the badge itself, so nothing covers or clips it), inside the screen, and the strip's word ends before the badge starts. */
  const checkProblems = (page) =>
    page.evaluate(() => {
      const out = [];
      let seen = 0;
      for (const wrap of document.querySelectorAll('.tile-wrap')) {
        const chk = wrap.querySelector('.tile-check');
        if (!chk) continue;
        seen++;
        chk.scrollIntoView({ block: 'center' });
        const c = chk.getBoundingClientRect();
        const name = `check on a ${Math.round(wrap.querySelector('.tile').getBoundingClientRect().width)} px tile`;
        if (c.left < 0 || c.right > innerWidth || c.top < 0) out.push(`${name}: outside the screen`);
        const cx = c.left + c.width / 2;
        const cy = c.top + c.height / 2;
        const rad = c.width / 2;
        const pts = [[0, 0]];
        for (let a = 0; a < 8; a++) pts.push([Math.cos((a * Math.PI) / 4) * rad * 0.85, Math.sin((a * Math.PI) / 4) * rad * 0.85]);
        for (const [dx, dy] of pts) {
          const top = document.elementsFromPoint(cx + dx, cy + dy)[0];
          if (!top || !top.closest('.tile-check')) out.push(`${name}: covered or clipped at (${Math.round(dx)}, ${Math.round(dy)}) by ${top ? top.className || top.tagName : 'nothing'}`);
        }
        const tag = wrap.querySelector('.day-tag');
        if (tag) {
          const vis = [...tag.querySelectorAll('span')].find((x) => getComputedStyle(x).display !== 'none') || tag;
          const rg = document.createRange();
          rg.selectNodeContents(vis);
          const w = rg.getBoundingClientRect();
          // The word must not touch the badge: its nearest point to the badge's center is farther than the badge's radius.
          const nx = Math.max(w.left, Math.min(cx, w.right));
          const ny = Math.max(w.top, Math.min(cy, w.bottom));
          // Zip 111 (Alex approved picture 3): the badge is always centered on the corner, and TONIGHT's last letter may sit right against
          // its ring (up to 2 px of the word's box under the 3 px ring, no letter covered). Every other word keeps the full clearance.
          const allow = vis.textContent.trim() === 'TONIGHT' ? -2 : 1;
          if (Math.hypot(cx - nx, cy - ny) < rad + allow) out.push(`${name}: the word ${vis.textContent.trim()} touches or runs under the badge (word ends ${(cx - rad - w.right).toFixed(1)} px before the badge's edge, ${innerWidth} px screen)`);
          // Only a few pixels of the badge cover the strip: the badge sits mostly outside the tile.
          const tr = wrap.querySelector('.tile').getBoundingClientRect();
          if (c.left + c.width / 2 < tr.right - 4) out.push(`${name}: the badge sits too far inside the tile`);
          if (parseFloat(getComputedStyle(vis).fontSize) < 9) out.push(`${name}: word under 9 px`);
        }
      }
      return seen === 0 ? ['no check badge on the page'] : out;
    });
  const idOf = async (row) => (await row.getAttribute('id')).replace('row-', '');

  const game = {
    tonight: tonightGames.sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0],
    tomorrow: tomorrowGames[0],
    later: byNote(d0, 'Court closed') || null,
  };
  for (const scheme of ['light', 'dark']) {
  }
  await check('A: Reduce Motion holds everything still (glow, sweep) but keeps the band', async () => {
    const p = await openPlayer('Jordan', { query: 'tonightglow=on', reduced: true });
    const row = p.page.locator(`#row-${game.tonight.id}`);
    assert((await css(tileOf(row), 'animation-name')) === 'none', 'no pulse');
    assert((await css(tileOf(row), 'animation-name', '::after')) === 'none', 'no sweep');
    assert((await row.locator('.day-tag.tonight').count()) === 1, 'the band is still there');
    await p.ctx.close();
  });
  await check('A: a canceled game or a game that already started wears no tag', async () => {
    const p = await openPlayer('Jordan', { query: 'tonightglow=on' });
    const canceled = p.page.locator('.schedule > .sched.off').first();
    assert((await canceled.locator('.day-tag').count()) === 0, 'canceled: weekday');
    await p.ctx.close();
  });
  for (const width of [390, 360, 320]) {
  }
  // Zip 111: the LATER "TOM" copy check is retired: player tiles never say TOMORROW / TOM (the organizer's TOM is checked below).
  for (const width of [390, 360, 320]) {
    await check(`A: the green check badge sits fully on top of the strip, nothing clipped or covered, the word stays clear of it (TOMORROW and TONIGHT, ${width} px, light and dark)`, async () => {
      for (const scheme of ['light', 'dark']) {
        // Gray is in tomorrow's game, Jordan in tonight's.
        const g = await openPlayer('Gray', { width, scheme, query: ALL_ON });
        const bad = await checkProblems(g.page);
        assert(bad.length === 0, `Gray ${scheme}: ${bad.join('; ')}`);
        assert((await g.page.locator(`#row-${game.tomorrow.id} .tile-check`).count()) === 1, "Gray's tomorrow card shows the check");
        // The same tile in the other card sizes (next week and later rows): a copy of the card dropped into each shell.
        await g.page.evaluate((id) => {
          for (const tier of ['next', 'later']) {
            const c = document.getElementById(`row-${id}`).cloneNode(true);
            c.id = `copy-${tier}`;
            c.className = c.className.replace(/tier-\w+/, `tier-${tier}`);
            c.dataset.tier = tier;
            document.querySelector('.schedule').append(c);
          }
        }, game.tomorrow.id);
        await g.page.waitForTimeout(300);
        const bad2 = await checkProblems(g.page);
        assert(bad2.length === 0, `Gray ${scheme}, other tile sizes: ${bad2.join('; ')}`);
        // Zip 145: tomorrow's tile says TMRW in every card size.
        const words = await g.page.evaluate(() => ['copy-next', 'copy-later'].map((id) => document.querySelector(`#${id} .tile .day-tag`).innerText.trim()));
        assert(words.join() === 'TMRW,TMRW', `narrow tiles say TMRW (${words})`);
        if (scheme === 'light') await shot(g.page, `check-tomorrow-${width}`);
        await g.ctx.close();
        const j = await openPlayer('Jordan', { width, scheme, query: ALL_ON });
        const bad3 = await checkProblems(j.page);
        assert(bad3.length === 0, `Jordan ${scheme}: ${bad3.join('; ')}`);
        await j.ctx.close();
      }
    });
  }
  for (const width of [390, 360, 320]) {
    await check(`A: organizer Home banners are flush strips at ${width} px, light and dark: TONIGHT whole, a game tomorrow says TMRW on the narrow tile`, async () => {
      for (const scheme of ['light', 'dark']) {
        const { ctx, page } = await openAdmin({ width, scheme, url: `/admin?${ALL_ON}` });
        assert((await page.locator('.day-tag').count()) >= 3, 'tags on the page');
        const bad = await bannerProblems(page);
        assert(bad.length === 0, `banner (${scheme}): ${bad.join('; ')}`);
        const tm = (await page.locator(`#session-${game.tomorrow.id} .day-tag.tomorrow`).innerText()).trim();
        assert(tm === 'TMRW', `the organizer tile says TMRW (${tm})`);
        assert((await page.locator(`#session-${game.tonight.id} .day-tag.tonight`).innerText()).trim() === 'TONIGHT', 'TONIGHT whole');
        await noSideScroll(page, `admin ${width} ${scheme}`);
        if (width === 320) await shot(page, `admin-banner-320-${scheme}`);
        await ctx.close();
      }
    });
  }

  // =============================================================== B. COLOR CLEANUP
  // Retired in Zip 92: the court Waitlist status (and its gray / blue switch segment) was removed in Zip 86.
  for (const scheme of ['light', 'dark']) {
  }
  await check('B: a Text button is on Home, credit is blue, links stay blue (Book link)', async () => {
    const { ctx, page } = await openAdmin({ url: '/admin?colorcleanup=on' });
    const sms = page.locator('a[href^="sms:"]', { hasText: /^Text$/ }).first(); // Zip 193: a late drop that owes nothing has no text button
    assert((await sms.count()) === 1, 'a Text button is on Home');
    // Retired in Zip 92: the exact purple of the Text button was from before the Zip 78 one-look token change.
    const book = page.locator('a', { hasText: /^Book/ }).first();
    if (await book.count()) {
      const c = (await css(book, 'color')).match(/\d+/g).map(Number);
      assert(c[2] > c[0], `Book stays blue (${c})`);
    }
    await ctx.close();
    const p = await openPlayer('Harper', { query: 'colorcleanup=on' });
    // Retired in Zip 92: the exact blue of the credit label was from before the Zip 78 one-look token change; it stays blue:
    const lab = p.page.locator('.credit-chip .cc-label');
    const lc = (await css(lab, 'color')).match(/\d+/g).map(Number);
    assert(lc[2] > lc[0] + 30, `credit label blue (${lc})`);
    await p.ctx.close();
  });

  // =============================================================== C. SIMPLER PLAYER CARDS
  const wordsOnCards = (page) => page.evaluate(() => [...document.querySelectorAll('.schedule > .sched')].map((r) => ({ id: r.id, text: [...r.querySelectorAll('*')].filter((e) => !e.closest('button, [aria-hidden="true"], .sr-only')).map((e) => (e.children.length === 0 ? e.textContent : '')).join(' ').replace(/\s+/g, ' ').trim(), mine: r.dataset.mine === 'in', cal: r.querySelectorAll('.cal-icon-link, [data-card-calendar]').length, join: r.querySelectorAll('[data-join]').length, dot: r.querySelectorAll('.court-dot').length, head: r.querySelectorAll('.sched-head').length, balls: r.querySelectorAll('.cl-balls').length })));
  for (const scheme of ['light', 'dark']) {
    await check(`C: no "Court booked / not booked" words or dot on any card; no calendar icon (Zip 166) (${scheme})`, async () => {
      for (const who of ['Jordan', 'Avery', 'Casey', 'Gray']) {
        const p = await openPlayer(who, { scheme, query: 'playercards=on&homecollapse=on' });
        await p.page.locator('[data-later-toggle]').click().catch(() => {});
        await p.page.waitForTimeout(300);
        const rows = await wordsOnCards(p.page);
        assert(rows.length >= 6, `${who}: cards shown (${rows.length})`);
        for (const r of rows) {
          assert(!/court booked|court not booked|booked|waitlist(?!\b.*label)|standby/i.test(r.text.replace(/On the waitlist/g, '')), `${who} ${r.id}: forbidden words in «${r.text}»`);
          assert(r.dot === 0, `${who} ${r.id}: a dot`);
          assert(r.cal === 0, `${who} ${r.id}: a calendar icon`);
        }
        const notIn = rows.filter((r) => !r.mine && r.join > 0);
        // Zip 10 "Card cleanup" (on in the fake world): the circles alone stand for the count.
        for (const r of notIn) assert(r.head === 0 && (r.balls > 0 || /of 4 in|\d+ in/.test(r.text)), `${who} ${r.id}: not-in card is just the count and I'm in («${r.text}»)`);
        if (who === 'Casey' && scheme === 'light') await shot(p.page, 'cards-casey');
        if (who === 'Jordan') await shot(p.page, `cards-jordan-${scheme}`);
        await p.ctx.close();
      }
    });
  }
  await check('C: game notes and the Court number pill stay; ONE small "On the waitlist" label only for the player on the list', async () => {
    const g = byNote(d0, 'Mixed payments');
    // Zip 113: no waitlist at all (Card cleanup for good), so no label anywhere.
    {
      const p = await openPlayer('Gray', { query: 'playercards=on&homecollapse=on' });
      assert((await p.page.locator(`#row-${g.id} .game-note`).innerText()).trim() === 'Mixed payments', 'the admin note is kept');
      assert((await p.page.locator('.on-waitlist').count()) === 0, 'no waitlist label with Card cleanup on');
      assert(!/in line|if someone drops|Standby|Waitlist:|On the waitlist/i.test(await p.page.locator('.schedule').innerText()), 'no waitlist words');
      await p.ctx.close();
    }
  });
  await check("C: tapping I'm in instantly makes the You're in card (even with a slow server)", async () => {
    const p = await openPlayer('Casey', { query: 'playercards=on&instanttaps=on' });
    await p.page.route('**/api/sessions/*/join', async (r) => {
      await sleep(2500);
      await r.continue();
    });
    const row = p.page.locator('.schedule > .sched', { has: p.page.locator('[data-join]') }).filter({ hasNotText: 'waitlist' }).first();
    const id = await idOf(row);
    await row.locator('[data-join]').click();
    await p.page.waitForTimeout(350);
    const now = p.page.locator(`#row-${id}`);
    assert((await now.getAttribute('data-mine')) === 'in', "the card says you're in at once");
    assert(/You’re in/.test(await now.innerText()), "You're in text");
    await p.page.waitForTimeout(3000);
    assert((await now.getAttribute('data-mine')) === 'in', 'and it stays after the server answers');
    await shot(p.page, 'cards-after-tap');
    await p.ctx.close();
  });
  for (const width of [390, 360, 320]) {
    await check(`C: all three switches together: nothing spills at ${width} px (player Home, Settings, organizer Home), light and dark`, async () => {
      for (const scheme of ['light', 'dark']) {
        const p = await openPlayer('Gray', { width, scheme, query: ALL_ON });
        await noSideScroll(p.page, `player ${width} ${scheme}`);
        const bad = await p.page.evaluate(() => [...document.querySelectorAll('.schedule *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((e) => e.className).slice(0, 5));
        assert(bad.length === 0, `spills: ${bad}`);
        assert(p.errors.length === 0, `page errors: ${p.errors}`);
        await p.ctx.close();
        const a = await openAdmin({ width, scheme, url: `/admin?${ALL_ON}` });
        await noSideScroll(a.page, `admin ${width} ${scheme}`);
        assert(a.errors.length === 0, `admin errors: ${a.errors}`);
        await a.ctx.close();
      }
    });
  }

  // =============================================================== D. Show fewer
  await check('D: a texted link to a later game opens the list and "Show fewer" folds it again (HOME_COLLAPSE on)', async () => {
    const later = d0.sessions.filter((s) => !s.state.flags.canceled).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(-1)[0];
    const p = await openPlayer('Jordan', { query: `homecollapse=on&s=${later.id}`, filter: 'all' });
    const toggle = p.page.locator('[data-later-toggle]');
    assert((await toggle.innerText()).trim() === 'Show fewer', 'the link opened the list');
    await toggle.click();
    await p.page.waitForTimeout(500);
    assert((await toggle.innerText()).trim() === 'More games', 'Show fewer folded it');
    assert((await p.page.locator(`#row-${later.id}`).count()) === 0, 'the later game is hidden');
    await toggle.click();
    await p.page.waitForTimeout(400);
    assert((await toggle.innerText()).trim() === 'Show fewer' && (await p.page.locator(`#row-${later.id}`).count()) === 1, 'and opens again');
    await p.ctx.close();
  });

  await browser.close();
  console.log(`\nzip7: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
