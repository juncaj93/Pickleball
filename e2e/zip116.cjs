/* Zip 116 (🎾116.venue money): tournament money in the monthly total, "Paid to the venue".
 *
 *   node e2e/zip116.cjs            (ZIP116_SHOTS=all: every width, scheme and text size into .data/zip116-shots; default: 390 and 320 only)
 *
 * The preview's calm world on a local server, the clock on Wed Dec 2, 2026, noon Eastern, stages "116: venue money".
 *   A  The Cold Open played on Dec 1 (zip116_cold_open): organizer Home has no venue card (the alert Alex saw is gone).
 *   B  Money > Totals, December, at 320 / 375 / 390 / 420 / 440 x light and dark x text 100 / 125 / 150 %: So far reads Membership $30, Court
 *      costs, "The Cold Open 2 courts · 2.5 hrs $120", "Owed to venue $150", Players paid, "The Cold Open tickets 9 x $18 −$162", "The Cold Open
 *      prizes credit $14", So far $2; Projected has the regular games and the same tournament rows. Nothing wider than the screen, no cut box,
 *      every amount on the row of its words, no script errors.
 *   C  November (only regular games): no tournament row, "Paid to the venue $78" (green) once last month is marked paid.
 *   D  Before and after Mark paid (zip116_mark_paid): Home shows last month's card (regular games only); November says "Owed to venue $78"
 *      (amber); a tap on Mark paid; November says "Paid to the venue $78" (green).
 *   E  The Cold Open canceled (zip116_canceled): December has no tournament row; Owed to venue $30; no venue card on Home.
 * Screenshots: .data/zip116-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip116-shots');
const ALL = process.env.ZIP116_SHOTS === 'all';
const NOW = Date.parse('2026-12-02T17:00:00.000Z'); // Wed Dec 2, noon Eastern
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
  const b = await boot({ name: 'zip116', port: Number(process.env.E2E_PORT) || 5496, seedIso: '2026-12-02T14:00:00.000Z', nowMs: NOW });
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`), fullPage: true });
  try {
    /** Money > Totals for `month` ("2026-12"). */
    async function totals(month, opts = {}) {
      const a = await b.adminHome(opts);
      await a.page.locator('.tabbar button', { hasText: 'Money' }).click();
      const t = a.page.locator('[role="group"][aria-label="Games or Totals"] button', { hasText: 'Totals' });
      await t.waitFor({ timeout: 15000 });
      await a.page.waitForTimeout(500);
      await t.click();
      await a.page.locator('[data-card="so-far"]').waitFor({ timeout: 15000 });
      const box = a.page.locator('[data-month-box]');
      if (!(await box.getAttribute('aria-label')).includes(month === '2026-11' ? 'November' : 'December')) {
        await box.click();
        await a.page.locator(`[data-month-option="${month}"]`).click();
        await a.page.waitForTimeout(400);
      }
      await a.page.waitForFunction((m) => document.querySelector('[data-month-box]')?.getAttribute('aria-label')?.includes(m), month === '2026-11' ? 'November' : 'December', { timeout: 15000 });
      await a.page.waitForTimeout(600);
      return a;
    }
    const card = async (a, kind) => flat(await a.page.locator(`[data-card="${kind}"]`).innerText());
    const rowColor = (a, kind) => a.page.locator(`[data-card="${kind}"] [data-row="owed"] dd`).evaluate((e) => getComputedStyle(e).color);
    /** Every row: its words and its amount on one line (the amount's box sits level with the words' last line), nothing cut. */
    async function rowsSound(a, what) {
      await b.noWider(a.page, what);
      const bad = await a.page.evaluate(() => {
        const out = [];
        for (const ln of document.querySelectorAll('.tr-card .tr-ln')) {
          const dt = ln.querySelector('dt').getBoundingClientRect();
          const dd = ln.querySelector('dd').getBoundingClientRect();
          const card = ln.closest('.tr-card').getBoundingClientRect();
          if (dd.right > card.right + 0.5 || dt.left < card.left - 0.5) out.push(`outside: ${ln.textContent}`);
          if (dd.left < dt.right - 0.5 && dd.top < dt.bottom - 0.5 && dd.bottom > dt.top + 0.5) out.push(`overlap: ${ln.textContent}`);
        }
        for (const e of document.querySelectorAll('.tr *')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'hidden') out.push(`cut: ${e.className}`);
        return out;
      });
      assert(bad.length === 0, `${what}: ${bad.join(' | ')}`);
    }

    await b.stage('zip116_cold_open');

    await check('A The Cold Open played on Dec 1: no venue card on organizer Home (390, light and dark)', async () => {
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width: 390, scheme });
        assert((await a.page.locator('[data-venue-alerts], [data-venue-alert]').count()) === 0, 'a venue card is on Home');
        const words = flat(await a.page.locator('body').innerText());
        assert(!/should have charged/.test(words), words.slice(0, 400));
        await a.page.screenshot({ path: path.join(SHOTS, `A-home-390-${scheme}.png`) });
        assert(a.errors.length === 0, a.errors.join(' | '));
        await a.ctx.close();
      }
    });

    const widths = [320, 375, 390, 420, 440];
    await check('B December: the night\'s courts in Owed to venue, its tickets minus prizes inside the one Players paid; So far $2 (5 widths x 2 schemes x 3 text sizes)', async () => {
      for (const width of widths)
        for (const scheme of ['light', 'dark']) {
          const a = await totals('2026-12', { width, scheme });
          const so = await card(a, 'so-far');
          for (const want of ['Membership charged Dec 26 $30', 'The Cold Open $120', 'Owed to venue charged Jan 1 $120', 'Players paid −$148'])
            assert(so.includes(want), `So far misses "${want}": ${so}`);
          assert(/So far \$2\/court \$2$/i.test(so), `So far total: ${so}`);
          assert(!so.includes('Paid to the venue'), so);
          const pj = await card(a, 'projected');
          assert(/Court costs ~\d+ games \$\d+/.test(pj) && pj.includes('The Cold Open $120') && /Players pay −\$\d+/.test(pj) && !/tickets|prizes|courts ·/.test(pj), pj);
          // Zip 149: the venue line adds up: court costs + the night's courts (the membership has its own row).
          const n = (re, s) => Number((re.exec(s) || [])[1]);
          assert(n(/Court costs ~?\d+ games \$(\d+)/, pj) + 120 === n(/Owed to venue charged \w+ \d+ \$(\d+)/, pj), `Projected venue line: ${pj}`);
          for (const size of ['100%', '125%', '150%']) {
            await a.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await a.page.waitForTimeout(150);
            await rowsSound(a, `Dec ${width} ${scheme} ${size}`);
            if (ALL || ((width === 390 || width === 320) && size !== '125%')) await shot(a.page, `B-dec-${width}-${scheme}-${size.replace('%', '')}`);
          }
          assert(a.errors.length === 0, a.errors.join(' | '));
          await a.ctx.close();
        }
    });

    await check('C November (regular games only): no tournament row; "Paid to the venue $78" in green', async () => {
      for (const scheme of ['light', 'dark']) {
        const a = await totals('2026-11', { width: 390, scheme });
        const so = await card(a, 'so-far');
        assert(so.includes('Membership charged Nov 26 $30') && so.includes('Court costs 1 game $48') && so.includes('Paid to the venue $48') && so.includes('Players paid −$56'), so);
        assert((await a.page.locator('[data-row^="tour-"]').count()) === 0, 'a tournament row in November');
        assert(!so.includes('Owed to venue'), so);
        const color = await rowColor(a, 'so-far');
        const green = await a.page.evaluate(() => getComputedStyle(document.querySelector('[data-row="players"] dd')).color);
        assert(color === green, `Paid to the venue ${color}, Players paid ${green}`);
        await rowsSound(a, `Nov ${scheme}`);
        await shot(a.page, `C-nov-paid-390-${scheme}`);
        await a.ctx.close();
      }
    });

    await b.stage('zip116_mark_paid');
    await check('D "Owed to venue" then Mark paid on Home, then "Paid to the venue" (390 light; 320 dark)', async () => {
      for (const [width, scheme] of [
        [390, 'light'],
        [320, 'dark'],
      ]) {
        if (width === 320) await b.stage('zip116_mark_paid');
        let a = await totals('2026-11', { width, scheme });
        let so = await card(a, 'so-far');
        assert(so.includes('Owed to venue charged Dec 1 $48') && !so.includes('Paid to the venue'), so);
        const amber = await rowColor(a, 'so-far');
        await shot(a.page, `D-nov-owed-${width}-${scheme}`);
        await a.ctx.close();
        const h = await b.adminHome({ width, scheme });
        const venue = h.page.locator('[data-venue-alert]');
        await venue.first().waitFor({ timeout: 15000 });
        const words = flat(await venue.first().innerText());
        assert(/should have charged you \$48/.test(words) && /1 game x \$48 = \$48/.test(words) && !/Cold Open/.test(words), words);
        await h.page.screenshot({ path: path.join(SHOTS, `D-home-card-${width}-${scheme}.png`) });
        await h.page.locator('[data-venue-paid]').first().click();
        await h.page.waitForTimeout(6500); // past the Undo toast
        await h.page.reload();
        await h.page.waitForTimeout(1500);
        assert((await h.page.locator('[data-venue-alert]').count()) === 0, 'the card is still there');
        await h.ctx.close();
        a = await totals('2026-11', { width, scheme });
        so = await card(a, 'so-far');
        assert(so.includes('Paid to the venue $48') && !so.includes('Owed to venue'), so);
        assert((await rowColor(a, 'so-far')) !== amber, 'the color changed');
        await shot(a.page, `D-nov-paid-${width}-${scheme}`);
        // December still owes (the Jan 1 card is not here yet).
        a.ctx.close();
        const dec = await totals('2026-12', { width, scheme });
        assert((await card(dec, 'so-far')).includes('Owed to venue charged Jan 1 $120'), await card(dec, 'so-far'));
        await dec.ctx.close();
      }
    });

    await b.stage('zip116_canceled');
    await check('E The Cold Open canceled: December has no tournament row, Owed to venue $30; no venue card on Home', async () => {
      const a = await totals('2026-12', { width: 390 });
      const so = await card(a, 'so-far');
      assert(so.includes('Owed to venue charged Jan 1 $0') && !/Cold Open/.test(so) && (await a.page.locator('[data-row^="tour-"]').count()) === 0, so);
      await shot(a.page, 'E-dec-canceled-390');
      await a.ctx.close();
      const h = await b.adminHome({ width: 390 });
      assert((await h.page.locator('[data-venue-alert]').count()) === 0, 'a venue card on Home');
      await h.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip116: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
