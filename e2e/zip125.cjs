/* Zip 125 (🎾125.tourney drilldown): History > Tournaments, tap a finished tournament: its detail page (organizer only, read only).
 *
 *   node e2e/zip125.cjs            (ZIP125_SHOTS=all: every width and scheme into .data/zip125-shots at 2x; default: 390 and 420 at 2x, 320 at 1x)
 *
 * The preview's calm world on a local server, the clock on Fri Dec 4, 2026, 12:00 PM Eastern, the stage "125: tournament history".
 *   A  The list, tap The Cold Open: Back to tournaments, the tournament (name, "Fri Dec 4, 2026 · Locked doubles · 8 players", the winner with
 *      the gold medal), then Final standings, then Games, then Prizes, in that order on the page. Standings: 4 teams, Net Ninjas first with the
 *      only medal, "+14 pts", "44 points scored". Games: 8 cards under Round 1 to 4 headers, "Final · Court 1", no Enter score, no Fix, no
 *      "Done" chips. Prizes: Vic $14 credit, Wren $14 credit, "$28 in credit paid out." Nothing on the page saves (no edit button at all).
 *   B  Back to tournaments: the list again at the same scroll spot (the list scrolled first, the last row tapped), the tapped row focused; no
 *      new list request. The phone's own Back (history back) does the same and stays on /admin.
 *   C  Every tournament at 320 / 390 / 420 x light and dark: nothing wider than the screen, no text cut, no word broken, Back 44 px tall, no
 *      script errors. Pictures at 390 and 420 (2x).
 *   D  The old ones and the no-prize one say what is missing: Summer Slam "Scores were not saved for these games, only who won.", "Won" on
 *      each winner, each team's players by name (no sign-ups were kept); Spring Fling "No games were saved for this tournament."; Turkey Trot "No credit", no amount, and "No prize money was
 *      recorded for this tournament."; Winter Classic "Pick your partner"; Harvest Cup 1st $14, 2nd $7 and "Sitting:" lines.
 *   E  Leaf Bash (hidden) is not in the list. The 5 second check keeps the detail open and unchanged.
 * Screenshots: .data/zip125-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip125-shots');
const ALL = process.env.ZIP125_SHOTS === 'all';
const NOW = Date.parse('2026-12-04T17:00:00.000Z'); // Fri Dec 4, 12:00 PM Eastern
const NAMES = ['The Cold Open', 'Winter Classic', 'Harvest Cup', 'Turkey Trot', 'Summer Slam', 'Spring Fling'];
let passed = 0;
let failed = 0;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip125', port: Number(process.env.E2E_PORT) || 5525, seedIso: '2026-12-04T14:00:00.000Z', nowMs: NOW });
  const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  /** The organizer's History > Tournaments list. */
  async function list(opts = {}) {
    const a = await b.adminHome(opts);
    await a.page.locator('.tabbar button', { hasText: 'History' }).click();
    await a.page.locator('[data-history-tournaments]').click();
    await a.page.locator('[data-th-list]').waitFor({ timeout: 20000 });
    await a.page.waitForTimeout(300);
    return a;
  }
  async function open(page, name) {
    await page.locator(`[data-th-open="${name}"]`).click();
    await page.locator('[data-thd-head]').waitFor({ timeout: 20000 });
    await page.waitForTimeout(300);
  }
  /** Nothing wider than the screen, no text cut, no word broken, every button 44 px or taller. */
  async function sound(page, what) {
    await b.noWider(page, what);
    const bad = await page.evaluate(() => {
      const out = [];
      const root = document.querySelector('[data-thd]');
      for (const e of root.querySelectorAll('*')) {
        const cs = getComputedStyle(e);
        if (e.childElementCount === 0 && !e.closest('.sr-only') && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && cs.overflow !== 'visible') out.push(`cut: ${e.className} "${e.textContent.trim()}"`);
      }
      for (const btn of root.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width && r.height < 43.5) out.push(`short button: ${btn.textContent.trim()} ${r.height}`);
      }
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const re = /[^\s]+/g;
        for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
          if (tops.size > 1) out.push(`broken word: ${m[0]}`);
        }
      }
      // Overlap: no two leaf texts of a standings row or a game card sit on top of each other.
      for (const box of root.querySelectorAll('.sl-row, .sb-side, .thd-person')) {
        const kids = [...box.children].map((k) => k.getBoundingClientRect()).filter((r) => r.width && r.height);
        for (let i = 0; i < kids.length; i++)
          for (let j = i + 1; j < kids.length; j++) {
            const a = kids[i];
            const c = kids[j];
            if (a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5) out.push(`overlap in ${box.className}: ${box.textContent.trim().slice(0, 40)}`);
          }
      }
      return out;
    });
    assert(bad.length === 0, `${what}: ${bad.join(' | ')}`);
  }
  try {
    const made = await b.stage('zip125_history');
    assert(made.ids && made.ids.leaf, 'the stage answers its ids');

    await check('A The Cold Open: the tournament, then standings, then games, then prizes; read only', async () => {
      const a = await list({ width: 390 });
      const { page } = a;
      const rows = (await page.locator('[data-th-open]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-th-open'))));
      assert(rows.join('|') === NAMES.join('|'), `the list: ${rows.join(' | ')}`);
      await open(page, 'The Cold Open');
      const order = await page.evaluate(() => ['[data-thd-back]', '[data-thd-head]', '[data-thd-standings]', '[data-thd-games]', '[data-thd-prizes]'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
      assert(order.every((y, i) => i === 0 || y > order[i - 1]), `top to bottom: ${order.join(', ')}`);
      const head = flat(await page.locator('[data-thd-head]').innerText());
      assert(head.includes('The Cold Open') && head.includes('Fri Dec 4, 2026') && head.includes('Locked doubles') && head.includes('8 players'), `head: ${head}`);
      assert(flat(await page.locator('[data-thd-winner]').innerText()).includes('Net Ninjas Vic + Wren'), 'the winner');
      assert((await page.locator('[data-thd-winner] svg').count()) === 1, 'the gold medal by the winner');
      const st = (await page.locator('[data-thd-standings] [data-sl-row]').allInnerTexts()).map(flat);
      assert(st.length === 4 && st[0].includes('Net Ninjas') && st[0].includes('4-0') && st[0].includes('+14 pts') && st[0].includes('44 points scored'), `standings: ${st.join(' | ')}`);
      assert((await page.locator('[data-thd-standings] .sl-medal').count()) === 1, 'one medal in the standings');
      const games = page.locator('[data-thd-games] [data-sb-game]');
      assert((await games.count()) === 8, `8 games: ${await games.count()}`);
      const rounds = await page.locator('[data-thd-games] [data-thd-round]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-thd-round')));
      assert(rounds.join(',') === '1,2,3,4', `rounds: ${rounds}`);
      const heads = (await page.locator('[data-thd-games] .sb-where b').allInnerTexts()).map(flat);
      assert(heads.includes('Final · Court 1') && heads.includes('3rd place · Court 2'), `heads: ${heads.join(' | ')}`);
      assert((await page.locator('[data-thd] [data-sb-enter], [data-thd] [data-sb-fix], [data-thd] .sb-chip').count()) === 0, 'no Enter score, Fix or Done chip');
      // The only button on the page is Back (nothing edits or saves).
      const buttons = (await page.locator('[data-thd] button').allInnerTexts()).map(flat);
      assert(buttons.join('|') === 'Back to tournaments', `buttons: ${buttons.join(' | ')}`);
      const prizes = flat(await page.locator('[data-thd-prizes]').innerText());
      assert(prizes.includes('1st place') && prizes.includes('Vic $14 credit') && prizes.includes('Wren $14 credit') && prizes.includes('$28 in credit paid out.'), `prizes: ${prizes}`);
      assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
      await a.ctx.close();
    });

    await check('B Back returns to the list at the same scroll spot (the button, and the phone’s own Back); no new list request', async () => {
      const a = await list({ width: 390, height: 560 });
      const { page } = a;
      let listCalls = 0;
      page.on('request', (r) => {
        if (/\/api\/admin\/tournament-history$/.test(new URL(r.url()).pathname)) listCalls++;
      });
      await page.locator('[data-th-open="Spring Fling"]').scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 40));
      const y0 = await page.evaluate(() => window.scrollY);
      assert(y0 > 100, `the list scrolled: ${y0}`);
      await open(page, 'Spring Fling');
      assert((await page.evaluate(() => window.scrollY)) === 0, 'the detail opens at its top');
      await page.locator('[data-thd-back]').click();
      await page.locator('[data-th-list]').waitFor({ state: 'visible' });
      await page.waitForTimeout(300);
      const y1 = await page.evaluate(() => window.scrollY);
      assert(Math.abs(y1 - y0) <= 2, `same spot: ${y0} then ${y1}`);
      assert((await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-th-open'))) === 'Spring Fling', 'the tapped row has the focus');
      // The phone's own Back.
      await open(page, 'Spring Fling');
      await page.goBack();
      await page.locator('[data-th-list]').waitFor({ state: 'visible' });
      await page.waitForTimeout(300);
      assert(new URL(page.url()).pathname === '/admin', `still on the organizer screens: ${page.url()}`);
      assert(Math.abs((await page.evaluate(() => window.scrollY)) - y0) <= 2, 'same spot after the phone’s Back');
      assert((await page.locator('[data-thd]').count()) === 0, 'the detail is closed');
      assert(listCalls === 0, `the list was not loaded again: ${listCalls}`);
      assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
      await a.ctx.close();
    });

    await check('C every tournament at 320 / 390 / 420, light and dark: fits, nothing cut or broken; pictures', async () => {
      for (const width of [320, 390, 420])
        for (const scheme of ['light', 'dark']) {
          const big = width !== 320;
          const a = await list({ width, scheme, dsf: big ? 2 : 1 });
          for (const name of NAMES) {
            await open(a.page, name);
            await sound(a.page, `${name} ${width} ${scheme}`);
            if (ALL || big || scheme === 'light') await a.page.screenshot({ path: path.join(SHOTS, `${slug(name)}-${width}-${scheme}.png`), fullPage: true });
            await a.page.locator('[data-thd-back]').click();
            await a.page.locator('[data-th-list]').waitFor({ state: 'visible' });
          }
          if (big) await a.page.screenshot({ path: path.join(SHOTS, `list-${width}-${scheme}.png`), fullPage: true });
          assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
          await a.ctx.close();
        }
    });

    await check('D the old ones and the no-prize one say what is missing; Pick your partner and Americano read their own way', async () => {
      const a = await list({ width: 390 });
      const { page } = a;
      await open(page, 'Summer Slam');
      assert(flat(await page.locator('[data-thd-games-note]').innerText()) === 'Scores were not saved for these games, only who won.', 'Summer Slam note');
      const scores = (await page.locator('[data-thd-games] .sb-score.sb-win').allInnerTexts()).map(flat);
      assert(scores.length === 8 && scores.every((s) => s === 'Won'), `Won on each winner: ${scores.join(',')}`);
      assert((await page.locator('[data-thd-standings] .sl-chip').count()) === 0, 'no point chips without scores');
      const sides = flat(await page.locator('[data-thd-games]').innerText());
      assert(!sides.includes('A player') && sides.includes('Rowan + Zoe') && sides.includes('Reese + Alex'), `Summer Slam names its players: ${sides.slice(0, 200)}`);
      assert(flat(await page.locator('[data-thd-prizes]').innerText()).includes('No prize money was recorded for this tournament.'), 'Summer Slam prizes');
      await page.locator('[data-thd-back]').click();
      await open(page, 'Spring Fling');
      assert(flat(await page.locator('[data-thd-games-note]').innerText()) === 'No games were saved for this tournament.', 'Spring Fling note');
      assert((await page.locator('[data-thd-standings] [data-sl-row]').count()) === 8, 'Spring Fling standings');
      await page.locator('[data-thd-back]').click();
      await open(page, 'Turkey Trot');
      const trot = flat(await page.locator('[data-thd-prizes]').innerText());
      assert(/No credit/.test(trot) && !/\$\d/.test(trot) && trot.includes('No prize money was recorded for this tournament.'), `Turkey Trot: ${trot}`);
      await page.locator('[data-thd-back]').click();
      await open(page, 'Winter Classic');
      assert(flat(await page.locator('[data-thd-head]').innerText()).includes('Pick your partner'), 'Winter Classic style');
      assert((await page.locator('[data-thd-games] .sb-where b', { hasText: 'Semifinal' }).count()) === 2, 'the semifinals');
      await page.locator('[data-thd-back]').click();
      await open(page, 'Harvest Cup');
      const hv = flat(await page.locator('[data-thd-prizes]').innerText());
      assert(/1st place .* \$14 credit/.test(hv) && /2nd place .* \$7 credit/.test(hv) && hv.includes('$21 in credit paid out.'), `Harvest Cup: ${hv}`);
      assert((await page.locator('[data-thd-games] .sb-sits').count()) > 0, 'Sitting lines');
      assert(flat(await page.locator('[data-thd-standings]').innerText()).includes('point difference'), 'the point difference line');
      assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
      await a.ctx.close();
    });

    await check('E hidden stays out; the 5 second check keeps the detail open', async () => {
      const a = await list({ width: 390 });
      const { page } = a;
      assert((await page.locator('[data-th-open="Leaf Bash"]').count()) === 0, 'Leaf Bash is not listed');
      const r = await page.request.get(`${b.BASE}/api/admin/tournament-history/${made.ids.leaf}`);
      assert(r.status() === 404, `Leaf Bash detail: ${r.status()}`);
      await open(page, 'Harvest Cup');
      const before = flat(await page.locator('[data-thd]').innerText());
      await page.waitForTimeout(6500);
      assert((await page.locator('[data-thd-head]').count()) === 1, 'still open after the check');
      assert(flat(await page.locator('[data-thd]').innerText()) === before, 'unchanged');
      assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
      await a.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip125: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
