/* Zip 130 (🎾130.overachiever): browser checks on a LOCAL copy (the preview's calm world, fixed clock; the switch ON as on the preview).
 *
 *   node e2e/zip130.cjs                  (ZIP130_ONLY=A,B runs some)
 *
 *   A   zip130_night: the night card's last row "OVERACHIEVER · <name> leads", "Show", no caret, the body font. Tap: $7 and every player (10),
 *       best first, the top marked. 420, 390 and 320 wide, light and dark: nothing cut, nothing wider than the phone.
 *   B   The row follows the scores: a game scored (as the organizer's Score writes it) changes the list on the next refresh.
 *   C   Players never get it before the reveal: every answer a player's phone loads during the night, on the End card and during the reveal
 *       hold has no "overachiev" anywhere, and the screen shows nothing.
 *   D   zip130_revealed: the line under the final board "Overachiever award: <name>, $7" and why; light and dark, 420, 390, 320. zip130_off: no line.
 *   E   zip130_doubles and zip130_partner: the row is "Off" and has no list; type 5, Save: the list shows, "$5". Clear it: Off again.
 *   F   The amount everywhere: the Prizes sheet before the night (Overachiever award row, saved with Save), the row during it, Edit awards at
 *       End (the End card row follows). History > Tournaments > the night: "Overachiever award" under Prizes.
 *   G   Settings > Feature switches > Overachiever award: ON in the preview; off hides the night row, on brings it back.
 * Screenshots: .data/zip130-shots (not in git); the pictures for Alex at 2x.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip130-shots');
const ONLY = process.env.ZIP130_ONLY || '';
const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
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

/** Cut (hidden overflow without "…") or text past its own box. */
const scan = (page, sel) =>
  page.evaluate((s) => {
    const out = [];
    for (const el of document.querySelectorAll(s)) {
      if (!el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflowX !== 'visible') out.push(`cut: "${el.textContent.trim().slice(0, 30)}"`);
      const r = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const tr = range.getBoundingClientRect();
      if (tr.width && (tr.right > r.right + 1 || tr.left < r.left - 1)) out.push(`past its box: "${el.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)];
  }, sel);

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5531;
  const NOW = Date.parse('2026-12-04T17:00:00.000Z');
  const b = await boot({ name: 'zip130', port, seedIso: '2026-12-04T14:00:00.000Z', nowMs: NOW });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const row = (page) => page.locator('.oa');
  /** Admin Home with the Overachiever row in view (open when asked). */
  const admin = async ({ width = 390, scheme = 'light', dsf = 1, open = false } = {}) => {
    const p = await b.adminHome({ width, scheme, dsf, height: 844 });
    await p.page.locator('[data-oa-toggle]').waitFor({ timeout: 10000 });
    if (open) {
      await p.page.locator('[data-oa-toggle]').click();
      await p.page.locator('[data-oa-body]').waitFor({ timeout: 5000 });
    }
    await p.page.locator('[data-oa-toggle]').evaluate((el) => el.closest('.oa').scrollIntoView({ block: open ? 'start' : 'end' }));
    await p.page.waitForTimeout(250);
    return p;
  };
  const dash = () => b.call('GET', '/api/admin/dashboard');
  try {
    await check('A the row: folded and open, every player best first, the top marked; 420/390/320, light and dark', async () => {
      await b.stage('zip130_night');
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await admin({ width, scheme, dsf: 2 });
          const head = page.locator('[data-oa-toggle]');
          const words = flat(await head.innerText());
          assert(/^OVERACHIEVER · .+ leads Show$/i.test(words), `folded: ${words}`);
          assert((await head.locator('svg').count()) === 0 && !/[▾▸›⌄]/.test(words), 'no caret');
          const [fam, bodyFam] = await page.evaluate(() => [getComputedStyle(document.querySelector('.oa-line')).fontFamily, getComputedStyle(document.body).fontFamily]);
          assert(fam === bodyFam, `body font: ${fam} vs ${bodyFam}`);
          const hb = await head.boundingBox();
          assert(hb.height >= 44, `the row is ${hb.height} tall`);
          // Inside the night card at every width (its padding is 12 px below 360 px), also with text at 150 %.
          for (const pct of [100, 150]) {
            if (pct !== 100) await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
            const [r, box] = await head.evaluate((el) => [el.getBoundingClientRect().toJSON(), el.closest('[data-nc]').getBoundingClientRect().toJSON()]);
            assert(r.left >= box.left - 0.5 && r.right <= box.right + 0.5, `${width} ${pct}%: the row is past the card (${r.left}-${r.right} in ${box.left}-${box.right})`);
          }
          await page.addStyleTag({ content: 'html { font-size: 100% !important; }' });
          if (width === 390) await shot(page, `1-admin-row-folded-390-${scheme}`);
          await head.click();
          await page.locator('[data-oa-body]').waitFor({ timeout: 5000 });
          await row(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await page.waitForTimeout(200);
          const rows = page.locator('[data-oa-row]');
          assert((await rows.count()) === NAMES.length, `${await rows.count()} rows`);
          assert((await rows.first().getAttribute('data-oa-top')) !== null, 'the first row is the top');
          const avgs = (await page.locator('[data-oa-row] [data-oa-avg]').evaluateAll((els) => els.map((e) => [Number(e.getAttribute('data-oa-avg')), e.textContent])))
            .filter(([, text]) => text !== '–')
            .map(([n]) => n);
          assert(avgs.every((x, i) => i === 0 || avgs[i - 1] >= x), `best first: ${avgs}`);
          assert((await page.locator('[data-oa-cents]').inputValue()) === '7', 'the $7 default');
          assert(/leads/.test(flat(await head.innerText())) && /Hide$/.test(flat(await head.innerText())), 'Hide when open');
          const bad = await scan(page, '.oa *');
          assert(!bad.length, `${width} ${scheme}: ${bad.join(', ')}`);
          await b.noWider(page, `A ${width} ${scheme}`);
          await shot(page, `2-admin-row-open-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('B the row follows the scores', async () => {
      await b.stage('zip130_night');
      const before = (await dash()).tournament.overachiever.rows.map((r) => `${r.name}:${r.avg}:${r.games}`).join();
      const { page, ctx, errors } = await admin({ open: true });
      const shown = await page.locator('[data-oa-row]').evaluateAll((els) => els.map((e) => e.textContent).join('|'));
      const t = (await dash()).tournament;
      const g = t.rounds.games.find((x) => x.status === 'playing');
      assert(g, 'a game on court');
      await b.call('POST', `/api/admin/tournament/${t.id}/games`, { action: 'score', num: g.num, a: 11, b: 0, seen: g.stamp });
      const after = (await dash()).tournament.overachiever.rows.map((r) => `${r.name}:${r.avg}:${r.games}`).join();
      assert(after !== before, 'the table moved');
      await page.reload();
      await page.locator('[data-oa-toggle]').click();
      await page.locator('[data-oa-body]').waitFor({ timeout: 5000 });
      const now = await page.locator('[data-oa-row]').evaluateAll((els) => els.map((e) => e.textContent).join('|'));
      assert(now !== shown, 'the screen moved');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });

    await check('C players never get it before the reveal (night, End card, reveal hold)', async () => {
      const leak = /overachiev|expectations/i;
      const look = async (who, what) => {
        const bodies = [];
        const p = await b.playerPage(who, { width: 390 });
        p.page.on('response', async (r) => {
          if (r.url().includes('/api/')) bodies.push(await r.text().catch(() => ''));
        });
        await p.page.reload();
        await p.page.waitForTimeout(1500);
        assert(bodies.length > 0, `${who} ${what}: no answers read`);
        for (const x of bodies) assert(!leak.test(x), `${who} ${what}: an answer has it`);
        assert(!leak.test(await p.page.locator('body').innerText()), `${who} ${what}: the screen has it`);
        await p.ctx.close();
      };
      await b.stage('zip130_night');
      for (const who of ['Vic', 'Parker', 'Reese']) await look(who, 'night');
      const made = await b.stage('zip130_end');
      for (const who of ['Vic', 'Parker']) await look(who, 'End card');
      const t = (await dash()).tournament;
      assert(t.end && t.end.over, 'the End card has it');
      await b.call('POST', `/api/admin/tournament/${made.id}/awards`, { action: 'end', seen: t.end.seen });
      for (const who of ['Vic', 'Parker']) await look(who, 'reveal hold');
    });

    await check('D the reveal line after the reveal; none when off', async () => {
      await b.stage('zip130_revealed');
      const winner = (await dash()).tournament;
      void winner;
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Parker', { width, scheme, dsf: 2, height: 1100 });
          const line = page.locator('[data-tc-over]').first();
          await line.waitFor({ timeout: 30000 });
          const text = flat(await line.innerText());
          assert(/^Overachiever award: .+, \$7 (Beat expectations by \d+\.\d points per game\.|Matched expectations\.|Came closest to expectations\.)$/.test(text), `line: ${text}`);
          const [fam, bodyFam] = await line.evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(document.body).fontFamily]);
          assert(fam === bodyFam, `body font: ${fam}`);
          const bad = await scan(page, '[data-tc-over], [data-tc-over] *');
          assert(!bad.length, bad.join(', '));
          await b.noWider(page, `D ${width} ${scheme}`);
          await line.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(250);
          await shot(page, `3-reveal-line-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
      await b.stage('zip130_off');
      const { page, ctx } = await b.playerPage('Parker', { width: 390 });
      await page.waitForTimeout(1500);
      assert((await page.locator('[data-tc-over]').count()) === 0, 'no line when off');
      assert(!/overachiev/i.test(await page.locator('body').innerText()), 'nothing when off');
      await ctx.close();
    });

    await check('E Locked doubles and Pick your partner: Off until an amount is set, then the list', async () => {
      for (const s of ['zip130_doubles', 'zip130_partner']) {
        await b.stage(s);
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await admin({ scheme, dsf: 2 });
          const folded = flat(await page.locator('[data-oa-toggle]').innerText());
          if (scheme === 'light') assert(/^OVERACHIEVER · Off Show$/i.test(folded), `${s}: Off: ${folded}`);
          await page.locator('[data-oa-toggle]').click();
          await page.locator('[data-oa-body]').waitFor();
          if (scheme === 'light') assert((await page.locator('[data-oa-row]').count()) === 0, `${s}: no list while off`);
          if (scheme === 'light') {
            await page.locator('[data-oa-cents]').fill('5');
            await page.locator('[data-oa-save]').click();
            await page.locator('[data-oa-row]').first().waitFor({ timeout: 8000 });
            assert((await page.locator('[data-oa-row]').count()) > 0, `${s}: the list`);
            assert((await page.locator('[data-oa-cents]').inputValue()) === '5', '$5');
            await row(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await shot(page, `4-${s}-set-390-${scheme}`);
            await page.locator('[data-oa-cents]').fill('');
            await page.locator('[data-oa-save]').click();
            await page.waitForFunction(() => /Off/.test(document.querySelector('[data-oa-toggle]')?.textContent || ''), null, { timeout: 8000 });
            // Back on for the dark picture.
            await page.locator('[data-oa-cents]').fill('5');
            await page.locator('[data-oa-save]').click();
            await page.locator('[data-oa-row]').first().waitFor({ timeout: 8000 });
          } else {
            await page.locator('[data-oa-toggle]').click();
            await page.locator('[data-oa-toggle]').click();
            await page.locator('[data-oa-row]').first().waitFor({ timeout: 8000 });
            await row(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await shot(page, `4-${s}-set-390-${scheme}`);
          }
          await b.noWider(page, `E ${s} ${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('F the amount before (Prizes), during (the row), at End (Edit awards); History shows the winner', async () => {
      // Before: the Prizes sheet of a night with tickets open (Americano: $7 to start).
      await b.stage('zip86_payments');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 390, scheme, dsf: 2, height: 844 });
        await page.locator('[data-tm-home-toggle]').click();
        await page.locator('[data-tm86-prizes]').click();
        const over = page.locator('[data-pz-over]');
        await over.waitFor({ timeout: 8000 });
        assert(/Overachiever award/.test(flat(await over.innerText())), 'the row name');
        if (scheme === 'light') {
          await over.locator('input').fill('6');
          // "Use these" fills the prize boxes and keeps the typed Overachiever amount (review fix).
          if (await page.locator('[data-pz-use]').isEnabled()) await page.locator('[data-pz-use]').click();
          assert((await over.locator('input').inputValue()) === '6', 'Use these kept $6');
          await page.locator('[data-tm86-prizes-save]').click();
          await page.locator('[data-tm86-prize-sheet]').waitFor({ state: 'detached', timeout: 8000 });
          const t = (await dash()).tournament;
          assert(t.overSaved === 600, `saved ${t.overSaved}`);
          await page.locator('[data-tm86-prizes]').click();
          await over.waitFor({ timeout: 8000 });
          assert((await over.locator('input').inputValue()) === '6', 'kept $6');
        }
        await over.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(300);
        await shot(page, `5-prizes-row-390-${scheme}`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
      // At End: Edit awards has the amount; the End card row follows it.
      await b.stage('zip130_end');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 390, scheme, dsf: 2, height: 844 });
        const endRow = page.locator('[data-tm-end-row="over"]');
        await endRow.waitFor({ timeout: 10000 });
        if (scheme === 'light') assert(/\$7/.test(flat(await endRow.innerText())), `End card $7: ${flat(await endRow.innerText())}`);
        if (scheme === 'light') {
          await page.locator('[data-tm-edit-awards]').click();
          const box = page.locator('[data-tm-awards] [data-pz-over] input');
          await box.waitFor({ timeout: 5000 });
          await box.fill('9');
          await page.locator('[data-tm-awards-save]').click();
          await page.waitForFunction(() => /\$9/.test(document.querySelector('[data-tm-end-row="over"]')?.textContent || ''), null, { timeout: 8000 });
        }
        await endRow.scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        await shot(page, `6-end-card-row-390-${scheme}`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
      // History: the revealed night's prizes.
      await b.stage('zip130_revealed');
      const { page, ctx, errors } = await b.adminHome({ width: 390, dsf: 2, height: 1100 });
      await page.getByRole('button', { name: 'History' }).first().click();
      await page.locator('[data-history-tournaments]').first().click();
      await page.locator('[data-th-open="The Cold Open"]').first().click();
      await page.getByText('Overachiever award').first().waitFor({ timeout: 10000 });
      await page.getByText('Overachiever award').first().scrollIntoViewIfNeeded();
      await shot(page, '7-history-prizes-390-light');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });

    await check('G Settings > Feature switches: the Overachiever award row is on (preview); off hides the night row, on brings it back', async () => {
      await b.stage('zip130_night');
      const { page, ctx, errors } = await b.adminHome({ width: 390 });
      await page.getByRole('button', { name: 'Settings' }).first().click();
      const sect = page.locator('details[data-section="switches"]');
      await sect.waitFor({ state: 'attached', timeout: 10000 });
      if (!(await sect.evaluate((e) => e.open))) await sect.locator('summary').first().click();
      // The row may sit in a folded group inside (Live and stable, and so on): open the one that holds it.
      await page.locator('[data-overachiever-all]').evaluate((el) => {
        for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
      });
      const sw = page.locator('[data-overachiever-all]');
      await sw.waitFor({ timeout: 10000 });
      await sw.scrollIntoViewIfNeeded();
      assert((await sect.getByText('Overachiever award').count()) >= 1, 'the row name');
      assert(await sw.isChecked(), 'ON in the preview');
      await sw.uncheck();
      await page.waitForFunction(() => !document.querySelector('[data-overachiever-all]')?.checked, null, { timeout: 8000 });
      await page.waitForTimeout(1200);
      assert(!(await dash()).tournament.overachiever, 'no row with the switch off');
      await sw.check();
      await page.waitForFunction(() => !!document.querySelector('[data-overachiever-all]')?.checked, null, { timeout: 8000 });
      await page.waitForTimeout(1200);
      assert((await dash()).tournament.overachiever, 'the row is back');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip130: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
