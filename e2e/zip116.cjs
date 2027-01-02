/* Zip 116 (🎾116.venue money): tournament money in the monthly total, and the venue card on Home.
 *
 *   node e2e/zip116.cjs            (ZIP116_SHOTS=all: every width, scheme and text size into .data/zip116-shots; default: 390 and 320 only)
 *
 * The preview's calm world on a local server, the clock on Wed Dec 2, 2026, noon Eastern, stages "116: venue money".
 *   A  The Cold Open played on Dec 1 (zip116_cold_open): organizer Home has no venue card (the alert Alex saw is gone).
 *   B  Money > Totals (Zip 218's rows), December, at 320 / 375 / 390 / 420 / 440 x light and dark x text 100 / 125 / 150 %, The Cold Open closed and
 *      open: Membership, Court costs, The Cold Open (its net, green with a minus), Players paid, the total. Nothing wider than the screen, no cut
 *      box, every amount on the row of its words, no script errors.
 *   B2 A tap opens the row in place (that card only), a second tap closes it; the tap area is 44 px tall; the keyboard works.
 *   B3 The same month with a tournament that lost money (red, no minus, "You lost") and one still open ("if it fills", "You'd make").
 *   C  November (only regular games): no tournament row, the average players beside the games.
 *   D  Mark paid on Home's venue card (zip116_mark_paid): the card goes, Totals stays the same.
 *   E  The Cold Open canceled (zip116_canceled): December has no tournament row; no venue card on Home.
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
    const color = (a, sel) => a.page.locator(sel).evaluate((e) => getComputedStyle(e).color);
    const rowKeys = (a, kind) => a.page.locator(`[data-card="${kind}"] [data-row]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-row')).join());
    const SF = '[data-card="so-far"]';
    const PJ = '[data-card="projected"]';
    /** The rows add up: Membership + Court costs + each tournament as shown - Players = the total. */
    const addsUp = async (a, kind) => {
      const t = await a.page.locator(`[data-card="${kind}"]`).evaluate((el) => {
        const cents = (e) => Math.round(Number(e.textContent.replace('−', '-').replace('$', '')) * 100);
        const dd = (row) => [...el.querySelectorAll(`[data-row="${row}"] > dd:not(.tr-in)`)].reduce((x, e) => x + cents(e), 0);
        return { sum: dd('membership') + dd('court') + dd('tournament') + dd('players'), total: Number(el.querySelector('[data-total]').getAttribute('data-total')) };
      });
      assert(t.sum === t.total, `${kind} does not add up: rows ${t.sum}, total ${t.total}`);
    };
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
        for (const box of document.querySelectorAll('.tr-in')) {
          const row = box.parentElement.getBoundingClientRect();
          const r = box.getBoundingClientRect();
          if (r.right > row.right + 0.5 || r.left < row.left - 0.5) out.push(`the opened box sticks out: ${r.right} vs ${row.right}`);
        }
        for (const e of document.querySelectorAll('.tr-ln em')) if (e.getBoundingClientRect().right > e.closest('.tr-ln').querySelector('dd').getBoundingClientRect().left + 0.5 && e.getBoundingClientRect().top < e.closest('.tr-ln').querySelector('dd').getBoundingClientRect().bottom - 4) out.push(`small words under the amount: ${e.textContent}`);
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
    await check('B December: Membership, Court costs, The Cold Open (its net), Players paid, the total, closed and open (5 widths x 2 schemes x 3 text sizes)', async () => {
      for (const width of widths)
        for (const scheme of ['light', 'dark']) {
          const a = await totals('2026-12', { width, scheme });
          for (const kind of ['so-far', 'projected']) {
            assert((await rowKeys(a, kind)) === 'membership,court,tournament,players', `${kind} rows: ${await rowKeys(a, kind)}`);
            await addsUp(a, kind);
          }
          const so = await card(a, 'so-far');
          assert(/^Membership \$30 Court costs 0 games \$0 The Cold Open −\$28 Players paid \$0 SO FAR \$2\/court \$2$/i.test(so), `So far: ${so}`);
          const pj = await card(a, 'projected');
          assert(/^Membership \$30 Court costs ~\d+ games \$\d+ The Cold Open −\$28 Players pay −\$\d+ PROJECTED /i.test(pj), `Projected: ${pj}`);
          assert(!/charged|venue|by hand/i.test(so + pj), so + pj);
          for (const open of [false, true]) {
            if (open) {
              await a.page.locator(`${SF} .tr-tour`).click();
              assert((await card(a, 'so-far')).includes('The Cold Open −$28 Tickets 9 x $18 $162 Courts 2 courts · 2.5 hrs −$120 Prizes −$14 You made $28 Players paid'), await card(a, 'so-far'));
            }
            for (const size of ['100%', '125%', '150%']) {
              await a.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
              await a.page.waitForTimeout(150);
              await rowsSound(a, `Dec ${width} ${scheme} ${size} ${open ? 'open' : 'closed'}`);
              if (ALL || ((width === 390 || width === 320 || width === 420) && size !== '125%')) await shot(a.page, `B-dec-${width}-${scheme}-${size.replace('%', '')}${open ? '-open' : ''}`);
            }
            await a.page.evaluate(() => (document.documentElement.style.fontSize = ''));
          }
          assert(a.errors.length === 0, a.errors.join(' | '));
          await a.ctx.close();
        }
    });

    await check('B2 a tap opens the row in that card only, a second tap closes it; 44 px tall; Enter works; green like Players paid', async () => {
      const a = await totals('2026-12', { width: 390 });
      const btn = a.page.locator(`${SF} .tr-tour`);
      const box = await a.page.locator(`${SF} [data-row="tournament"]`).boundingBox();
      // The far right of the row (the amount) opens it too, and so does a point 5 px above the row.
      const hit = (x, y) => a.page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.tr-tour'), [x, y]);
      assert((await hit(box.x + box.width - 4, box.y + box.height / 2)) && (await hit(box.x + 4, box.y - 5)) && (await hit(box.x + 4, box.y + 38)), 'the tap area is the whole row, 44 px tall');
      assert((await btn.getAttribute('aria-expanded')) === 'false' && (await a.page.locator('[data-tour-detail]').count()) === 0, 'starts closed');
      await a.page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
      assert((await btn.getAttribute('aria-expanded')) === 'true' && (await a.page.locator(`${SF} [data-tour-detail]`).count()) === 1, 'open');
      assert((await a.page.locator(`${PJ} [data-tour-detail]`).count()) === 0, 'Projected stays closed');
      assert((await rowKeys(a, 'so-far')) === 'membership,court,tournament,players', 'the detail sits inside the row, above Players paid');
      await btn.click();
      assert((await a.page.locator('[data-tour-detail]').count()) === 0, 'closed again');
      await btn.focus();
      await a.page.keyboard.press('Enter');
      assert((await a.page.locator(`${SF} [data-tour-detail]`).count()) === 1, 'Enter opens it');
      assert((await a.page.locator('.tr-card svg').count()) === 0, 'no caret');
      // A name as long as allowed, on a narrow phone: the whole closed row still opens, its second line too.
      await a.page.setViewportSize({ width: 320, height: 844 });
      const long = a.page.locator(`${PJ} [data-row="tournament"]`);
      await long.locator('.tr-tour').evaluate((el) => (el.firstChild.textContent = 'The Very Long Winter Classic Cup '.repeat(2).slice(0, 48)));
      await long.scrollIntoViewIfNeeded();
      const lb = await long.boundingBox();
      assert(lb.height > 50, `the long name wraps (${lb.height})`);
      assert((await hit(lb.x + lb.width - 4, lb.y + lb.height - 3)) && (await hit(lb.x + 4, lb.y + lb.height - 3)), 'the whole tall row is the tap area');
      assert((await color(a, `${SF} [data-tour-net]`)) === (await color(a, `${SF} [data-row="players"] dd`)), 'green');
      await a.ctx.close();
    });

    await check('C November (regular games only): no tournament row; the average players beside the games; nothing about the venue', async () => {
      for (const scheme of ['light', 'dark']) {
        const a = await totals('2026-11', { width: 390, scheme });
        const so = await card(a, 'so-far');
        assert(/^Membership \$30 Court costs 1 game · \d+ players avg \$48 Players paid −\$56 SO FAR/i.test(so), so);
        assert(!/players? avg/.test(await card(a, 'projected')), 'no average on Projected');
        await addsUp(a, 'so-far');
        for (const [width, size] of [[420, '100%'], [390, '100%'], [320, '100%'], [320, '125%'], [320, '150%']]) {
          await a.page.setViewportSize({ width, height: 844 });
          await a.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
          await a.page.waitForTimeout(200);
          await rowsSound(a, `Nov ${width} ${scheme} ${size}`);
          await shot(a.page, `C-nov-${width}-${scheme}-${size.replace('%', '')}`);
        }
        await a.ctx.close();
      }
    });

    await b.stage('zip116_mark_paid');
    await check('D Mark paid on the venue card on Home: the card goes, Totals stays the same (390 light)', async () => {
      let a = await totals('2026-11', { width: 390 });
      const before = await card(a, 'so-far');
      await a.ctx.close();
      const h = await b.adminHome({ width: 390 });
      const venue = h.page.locator('[data-venue-alert]');
      await venue.first().waitFor({ timeout: 15000 });
      const words = flat(await venue.first().innerText());
      assert(/should have charged you \$48/.test(words) && /1 game x \$48 = \$48/.test(words) && !/Cold Open/.test(words), words);
      await h.page.locator('[data-venue-paid]').first().click();
      await h.page.waitForTimeout(6500); // past the Undo toast
      await h.page.reload();
      await h.page.waitForTimeout(1500);
      assert((await h.page.locator('[data-venue-alert]').count()) === 0, 'the card is still there');
      await h.ctx.close();
      a = await totals('2026-11', { width: 390 });
      assert((await card(a, 'so-far')) === before, `${before} became ${await card(a, 'so-far')}`);
      await a.ctx.close();
    });

    await b.stage('zip116_canceled');
    await check('E The Cold Open canceled: December has no tournament row; no venue card on Home', async () => {
      const a = await totals('2026-12', { width: 390 });
      const so = await card(a, 'so-far');
      assert((await rowKeys(a, 'so-far')) === 'membership,court,players' && !/Cold Open/.test(so), so);
      await shot(a.page, 'E-dec-canceled-390');
      await a.ctx.close();
      const h = await b.adminHome({ width: 390 });
      assert((await h.page.locator('[data-venue-alert]').count()) === 0, 'a venue card on Home');
      await h.ctx.close();
    });

    await b.stage('zip87_paid'); // The Cold Open still to come, Fri Dec 4, everyone paid
    await check('B3 an open tournament is on Projected only ("if it fills", "You\'d make"); one that lost money is red with no minus ("You lost")', async () => {
      const m = (await b.call('GET', '/api/admin/dashboard')).tournament.money;
      const usd = (c) => `$${c / 100}`;
      const prizes = m.ticketsCents - m.courtCents - m.youCents;
      assert(m.youCents > 0, `the open one makes money: ${JSON.stringify(m)}`);
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width: 390, scheme });
        // An ended one that lost $10, put into the server's answer: 162 - 120 - 52.
        await a.page.route(/\/api\/admin\/money\?month=2026-12/, async (route) => {
          const res = await route.fetch();
          const json = await res.json();
          json.rework.tournaments = [{ id: 'lost-1', name: 'New Year Smash', date: '2026-12-01', ticketsCents: 16200, paid: 9, ticketCents: 1800, courtCents: 12000, courts: 2, minutes: 150, prizeCents: 5200, resultCents: -1000 }];
          await route.fulfill({ response: res, json });
        });
        await a.page.locator('.tabbar button', { hasText: 'Money' }).click();
        await a.page.locator('[role="group"][aria-label="Games or Totals"] button', { hasText: 'Totals' }).click();
        await a.page.locator(`${PJ} .tr-tour`).first().waitFor({ timeout: 15000 });
        assert((await rowKeys(a, 'so-far')) === 'membership,court,tournament,players', 'So far has the ended one only');
        assert((await rowKeys(a, 'projected')) === 'membership,court,tournament,tournament,players', 'Projected has both');
        for (const t of await a.page.locator('.tr-tour').all()) await t.click();
        const so = await card(a, 'so-far');
        const pj = await card(a, 'projected');
        assert(so.includes('New Year Smash $10 Tickets 9 x $18 $162 Courts 2 courts · 2.5 hrs −$120 Prizes −$52 You lost $10') && !so.includes('The Cold Open'), so);
        assert(pj.includes(`The Cold Open −${usd(m.youCents)} Tickets if it fills ${usd(m.ticketsCents)} Courts 2 courts · 2.5 hrs −${usd(m.courtCents)} Prizes ${prizes ? '−' : ''}${usd(prizes)} You’d make ${usd(m.youCents)}`) && pj.includes('You lost $10'), pj);
        const red = await color(a, `${SF} [data-tour-net]`);
        assert(red === (scheme === 'light' ? 'rgb(161, 28, 28)' : 'rgb(255, 171, 161)'), `red ${red}`);
        await addsUp(a, 'so-far');
        await addsUp(a, 'projected');
        await rowsSound(a, `lost and open ${scheme}`);
        await shot(a.page, `B3-lost-open-390-${scheme}`);
        assert(a.errors.length === 0, a.errors.join(' | '));
        await a.ctx.close();
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip116: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
