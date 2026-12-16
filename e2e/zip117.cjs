/* Zip 117 (🎾117.create tourney): browser checks on a LOCAL copy (the preview's world, fixed clock Thu Nov 19, 2026, 10 AM Eastern).
 *
 *   node e2e/zip117.cjs                  (ZIP117_ONLY=A,F runs some)
 *
 *   A   Create with Early bird ON (zip117_create_on): Early price $18, Regular price $20, Early until (no dates: "Pick dates first"; light Thu
 *       Dec 3: Sun, Nov 29 at 7 PM, 3 days before Pay by), in that order under Ticket price; Open sign-up saves $20 / $18 / Sun Nov 29 7 PM.
 *       Every width 320/375/390/420/440, text 100/125/150%, light and dark: nothing cut, nothing wider than the screen.
 *   B   Create with Early bird OFF (zip117_create_off): one box "Each player pays" $16, no early rows; it saves $16 and no early price.
 *   C   Bad entries (zip117_bad): $20 early on a $20 regular, then the last day at 7 PM (later times not offered): a red line each, nothing saved.
 *   D   Edit later (zip117_gear): the gear sheet shows Early price $18 under Ticket price $20; $17 and Save: saved.
 *   E   Lock in before (zip117_before) asks $18; after (zip117_after) the button says $20.
 *   F   The admin header (zip117_header): no cup, View as at its pre-cup width (14 px sides; 11 px to 380 px wide, 10 px to 340), the theme button and the date where they belong,
 *       nothing overlapping, at every width, text size and theme; View as Vic: the cup is on the player's header.
 * Screenshots: .data/zip117-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip117-shots');
const ONLY = process.env.ZIP117_ONLY || '';
const WIDTHS = [320, 375, 390, 420, 440];
const SIZES = [100, 125, 150];
const DAY = '2026-12-03';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((x) => name.split(' ')[0] === x)) return;
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}
const zoom = (page, pct) => page.addStyleTag({ content: `html { font-size: ${pct}% !important; }` });

/** Text cut by its box (hidden overflow) or past its box, inside these elements. */
const scan = (page, sel) =>
  page.evaluate((s) => {
    const out = [];
    for (const el of document.querySelectorAll(s)) {
      if (!el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflowX !== 'visible' && el.tagName !== 'SELECT') out.push(`cut: "${el.textContent.trim().slice(0, 30)}"`);
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`off screen: "${el.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)];
  }, sel);

/** Two boxes overlap (more than half a pixel). */
const overlap = (a, b) => a && b && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5517;
  const b = await boot({ name: 'zip117', port });
  /** Settings > Schedule > Create tournament. */
  const openCreate = async (page) => {
    await page.locator('.tabbar button', { hasText: 'Settings' }).click();
    const sched = page.locator('[data-section="schedule"]');
    if (!(await sched.getAttribute('open'))) await sched.locator('summary').click();
    await page.locator('[data-tm-schedule-row]').click();
    await page.locator('[data-tm-form="create"]').waitFor({ timeout: 15000 });
  };
  const ticketRows = (page) => page.evaluate(() => [...document.querySelectorAll('[data-tm-card="ticket"] .tm-row')].map((r) => r.querySelector('span').textContent.trim()));
  try {
    await check('A create with Early bird on: $18 / $20 / Early until, the default 3 days before Pay by, saved; every width, size, theme', async () => {
      await b.stage('zip117_create_on');
      const bad = [];
      for (const scheme of ['light', 'dark'])
        for (const width of WIDTHS)
          for (const pct of SIZES) {
            const { page, ctx, errors } = await b.adminHome({ width, scheme });
            if (pct !== 100) await zoom(page, pct);
            await openCreate(page);
            const rows = await ticketRows(page);
            if (rows.join('|') !== 'Early price|Regular price|Early until|Same for 6 to 16 players') bad.push(`${width} ${pct}: rows before dates ${rows}`);
            // No date lit yet: the day box says so and waits.
            const waiting = await page.locator('[data-tm117-day]').evaluate((el) => [el.disabled, el.options[el.selectedIndex].text]);
            if (!waiting[0] || waiting[1] !== 'Pick dates first') bad.push(`${width} ${pct}: before dates ${waiting}`);
            await page.locator(`[data-tm-card="name"] [data-day="${DAY}"]`).click();
            const rows2 = await ticketRows(page);
            if (rows2.join('|') !== 'Early price|Regular price|Early until|Same for 6 to 16 players') bad.push(`${width} ${pct}: rows ${rows2}`);
            const vals = [await page.locator('#tm117-early').inputValue(), await page.locator('#tm-ticket').inputValue(), await page.locator('[data-tm117-day]').inputValue(), await page.locator('[data-tm117-time]').inputValue()];
            if (vals.join() !== `18,20,2026-11-29,${19 * 60}`) bad.push(`${width} ${pct}: values ${vals}`);
            await page.locator('[data-tm117-until]').scrollIntoViewIfNeeded();
            await page.waitForTimeout(250);
            const found = await scan(page, '[data-tm-card="ticket"] .tm-row > span, [data-tm-card="ticket"] .tm-money, [data-tm117-day], [data-tm117-time]');
            if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) found.push('wider than the screen');
            const boxes = await page.evaluate(() => ['[data-tm117-day]', '[data-tm117-time]'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
            if (overlap(boxes[0], boxes[1])) found.push('day and time overlap');
            // A dropdown never cuts its own words: the shown option's text fits inside the box (its padding taken off).
            const cutSel = await page.evaluate(() =>
              ['[data-tm117-day]', '[data-tm117-time]'].filter((s) => {
                const el = document.querySelector(s);
                const cs = getComputedStyle(el);
                const c = document.createElement('canvas').getContext('2d');
                c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                const text = el.options[el.selectedIndex].text;
                return c.measureText(text).width > el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
              }),
            );
            if (cutSel.length) found.push(`cut: ${cutSel.join(' ')}`);
            if (found.length) bad.push(`${scheme} ${width} ${pct}%: ${found.join(' | ')}`);
            if (pct === 100 || width === 320) await page.locator('[data-tm-card="ticket"]').screenshot({ path: path.join(SHOTS, `A-create-on-${scheme}-${width}-${pct}.png`) });
            assert(!errors.length, errors.join('; '));
            await ctx.close();
          }
      assert(!bad.length, bad.join('\n        '));
      // Save one: Open sign-up.
      const { page, ctx } = await b.adminHome({ width: 390 });
      await openCreate(page);
      await page.locator('[data-tm-name]').fill('Winter Classic');
      await page.locator(`[data-tm-card="name"] [data-day="${DAY}"]`).click();
      await page.locator('[data-tm-open-signup]').click();
      await page.waitForTimeout(1500);
      const t = (await b.call('GET', '/api/admin/dashboard')).tournament;
      assert(t && t.ticketCents === 2000, `ticket ${t && t.ticketCents}`);
      assert(t.early && t.early.cents === 1800 && t.early.until === '2026-11-30T00:00:00.000Z', `early ${JSON.stringify(t.early)}`);
      await ctx.close();
    });

    await check('B create with Early bird off: one box, Each player pays $16, saved with no early price', async () => {
      await b.stage('zip117_create_off');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 375, scheme });
        await openCreate(page);
        await page.locator(`[data-tm-card="name"] [data-day="${DAY}"]`).click();
        const rows = await ticketRows(page);
        assert(rows.join('|') === 'Each player pays|Same for 6 to 16 players', `rows ${rows}`);
        assert((await page.locator('#tm-ticket').inputValue()) === '16', 'the $16 start');
        assert((await page.locator('[data-tm117-early], [data-tm117-until]').count()) === 0, 'no early rows');
        await page.locator('[data-tm-card="ticket"]').screenshot({ path: path.join(SHOTS, `B-create-off-${scheme}.png`) });
        if (scheme === 'dark') {
          await page.locator('[data-tm-name]').fill('Spring Open');
          await page.locator('[data-tm-open-signup]').click();
          await page.waitForTimeout(1500);
          const t = (await b.call('GET', '/api/admin/dashboard')).tournament;
          assert(t && t.ticketCents === 1600 && t.early === undefined, `saved ${JSON.stringify(t && { c: t.ticketCents, e: t.early })}`);
        }
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      }
    });

    await check('C bad entries: $20 early on $20, then the last day at 7 PM (later times not offered): a red line each, nothing saved', async () => {
      await b.stage('zip117_bad');
      const { page, ctx } = await b.adminHome({ width: 375 });
      await openCreate(page);
      await page.locator('[data-tm-name]').fill('Winter Classic');
      await page.locator(`[data-tm-card="name"] [data-day="${DAY}"]`).click();
      await page.locator('#tm117-early').fill('20');
      await page.locator('[data-tm-open-signup]').click();
      await page.waitForTimeout(600);
      assert(flat(await page.locator('[data-tm-error]').textContent()) === 'The early price must be lower than the regular price.', 'the early price line');
      await page.locator('[data-tm-error]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'C-bad-price.png') });
      await page.locator('#tm117-early').fill('18');
      // The last day offers only times before Pay by (Wed Dec 2, 7 PM): 6:30 PM is the last; 7 PM and later can't be picked at all.
      await page.locator('[data-tm117-day]').selectOption('2026-12-02');
      const times = await page.locator('[data-tm117-time] option').evaluateAll((os) => os.map((o) => Number(o.value)));
      assert(times.filter((m) => m !== 19 * 60).every((m) => m < 19 * 60) && times.includes(18 * 60 + 30), `times ${times}`);
      // The picked 7 PM (carried over from the default) is named by the check.
      await page.locator('[data-tm117-time]').selectOption(String(19 * 60));
      await page.locator('[data-tm-open-signup]').click();
      await page.waitForTimeout(600);
      assert(flat(await page.locator('[data-tm-error]').textContent()) === 'The early price must end before Pay by (Wed, Dec 2, 7 PM).', 'the Pay by line');
      await page.locator('[data-tm-error]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'C-bad-pay-by.png') });
      const d = await b.call('GET', '/api/admin/dashboard');
      assert(!d.tournament, 'nothing saved');
      // The server says the same if a screen skipped the check.
      const r = await (await page.context().request.post(b.BASE + '/api/admin/tournament', { data: { name: 'X', dates: [DAY], ticketCents: 2000, creditCents: 0, visibility: 'me', earlyCents: 2000, earlyUntil: '2026-11-30T00:00:00.000Z' }, headers: { Origin: b.BASE } })).json();
      assert(r.message === 'The early price must be lower than the regular price.', `server ${JSON.stringify(r)}`);
      assert(!(await b.call('GET', '/api/admin/dashboard')).tournament, 'still nothing saved');
      await ctx.close();
    });

    await check('D edit later: the gear sheet shows $20 and Early price $18 (editable); $17 and Save', async () => {
      await b.stage('zip117_gear');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 375, scheme });
        if (!(await page.locator('[data-tm86-change]').count())) await page.getByText('Winter Classic', { exact: true }).first().click();
        await page.locator('[data-tm86-change]').first().click();
        await page.locator('[data-tm94-early]').waitFor({ timeout: 15000 });
        assert((await page.locator('#tm87-ticket').inputValue()) === '20', 'Ticket price $20');
        assert((await page.locator('#tm94-early').inputValue()) === '18', 'Early price $18');
        await page.locator('[data-tm94-early-until]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(SHOTS, `D-gear-${scheme}.png`) });
        if (scheme === 'dark') {
          await page.locator('#tm94-early').fill('17');
          await page.getByRole('button', { name: 'Save', exact: true }).click();
          await page.waitForTimeout(1500);
          const t = (await b.call('GET', '/api/admin/dashboard')).tournament;
          assert(t.early.cents === 1700 && t.ticketCents === 2000, `saved ${JSON.stringify(t.early)}`);
        }
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      }
    });

    await check('E lock in before the early end asks $18; after it the button still says Lock in', async () => {
      await b.stage('zip117_before');
      let p = await b.playerPage('Vic', { width: 375 });
      assert(flat(await p.page.locator('.tc-bar-row .tc-lime').first().textContent()) === 'Lock in', 'before (Zip 162: no price on the button)');
      await p.page.locator('[data-tc-lock]').first().click();
      await p.page.waitForTimeout(1200);
      const body = flat(await p.page.locator('body').textContent());
      assert(/\$18/.test(body) && !/\$20 due/.test(body), 'the sheet asks $18');
      await p.page.screenshot({ path: path.join(SHOTS, 'E-before.png') });
      await p.ctx.close();
      await b.stage('zip117_after');
      p = await b.playerPage('Vic', { width: 375 });
      assert(flat(await p.page.locator('.tc-bar-row .tc-lime').first().textContent()) === 'Lock in', 'after');
      await p.page.screenshot({ path: path.join(SHOTS, 'E-after.png') });
      await p.ctx.close();
    });

    await check('F the admin header: no cup, View as at its old width, nothing overlapping; View as Vic has the cup', async () => {
      await b.stage('zip117_header');
      const bad = [];
      for (const scheme of ['light', 'dark'])
        for (const width of WIDTHS)
          for (const pct of SIZES) {
            const { page, ctx, errors } = await b.adminHome({ width, scheme });
            if (pct !== 100) await zoom(page, pct);
            await page.waitForTimeout(300);
            const m = await page.evaluate(() => {
              const box = (e) => {
                if (!e) return null;
                const r = e.getBoundingClientRect();
                return { x: r.x, y: r.y, w: r.width, h: r.height };
              };
              const bar = document.querySelector('.topbar');
              const va = [...bar.querySelectorAll('.topbar-btn')].find((x) => /View as/.test(x.textContent));
              return {
                cups: bar.querySelectorAll('[data-cup], .cup-btn').length,
                va: box(va),
                pad: va ? getComputedStyle(va).paddingLeft : null,
                mode: box(bar.querySelector('.mode-btn')),
                date: box(bar.querySelector('.topbar-end').lastElementChild),
                title: box(bar.querySelector('.topbar-text')),
                wide: document.documentElement.scrollWidth > window.innerWidth,
              };
            });
            const out = [];
            if (m.cups) out.push('a cup');
            // Before the cup (Zip 83 made it 10 px everywhere): 14 px sides; 11 px up to 380 px wide and 10 px up to 340, as before.
            if (m.pad !== (width <= 340 ? '10px' : width <= 380 ? '11px' : '14px')) out.push(`View as padding ${m.pad}`);
            if (overlap(m.va, m.mode) || overlap(m.mode, m.date) || overlap(m.va, m.date) || overlap(m.title, m.va)) out.push('overlap');
            if (m.date.x + m.date.w > width + 0.5) out.push('the date off the screen');
            if (Math.abs(m.mode.y + m.mode.h / 2 - (m.date.y + m.date.h / 2)) > 6) out.push('the theme button and the date not on one line');
            if (m.wide) out.push('wider than the screen');
            if (out.length) bad.push(`${scheme} ${width} ${pct}%: ${out.join(', ')}`);
            if (pct === 100 || width === 320) await page.locator('.topbar').first().screenshot({ path: path.join(SHOTS, `F-header-${scheme}-${width}-${pct}.png`) });
            assert(!errors.length, errors.join('; '));
            await ctx.close();
          }
      assert(!bad.length, bad.join('\n        '));
      for (const scheme of ['light', 'dark']) {
        const { page, ctx } = await b.adminHome({ width: 390, scheme });
        await page.locator('.topbar .topbar-btn', { hasText: 'View as' }).first().click();
        await page.getByRole('button', { name: 'Vic', exact: true }).click();
        await page.locator('[data-cup]').first().waitFor({ timeout: 15000 });
        assert((await page.locator('[data-cup]').count()) === 1, 'View as Vic: the cup');
        await page.locator('.topbar').last().screenshot({ path: path.join(SHOTS, `F-viewas-vic-${scheme}.png`) });
        await ctx.close();
      }
    });
  } finally {
    await b.close();
    console.log(`\nzip117: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
