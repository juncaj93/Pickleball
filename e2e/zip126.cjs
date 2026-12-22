/* Zip 126 (🎾126.rec column): browser checks on a LOCAL copy (the preview's calm world, fixed clock).
 *
 *   node e2e/zip126.cjs                  (ZIP126_ONLY=A,B runs some)
 *
 *   A   zip126_two, History > Skills at 420 and 390, light and dark: no Current column; Player, 2 dates, Change, Rec; each player's latest level
 *       black and every older one gray; Rec plain for Vic (his latest), blue (the Book button's colors) for Sage (higher) and Rowan (lower), a dash
 *       for the rest; the screen-reader words name Rec and the latest level.
 *   B   zip126_five and zip126_eight at 420 and 390, light and dark: the table opens at its right edge (the newest column and Rec in view), the
 *       Player column stays pinned when it slides back to the oldest.
 *   C   Edit: tap Zoe's dash: the level picker (her latest named), pick 3.5, Save: a calm toast, blue at once; reload: still 3.5 (Zip 127: her 2.7 snaps to 3.0, so 3.0 would be the same as her level). Tap it again:
 *       Clear Rec: a dash again. The picker open is a picture. Every Rec is 44 px to tap.
 *   D   320 wide and 125/150% text at 390: nothing cut, nothing past its box, no word broken, the page never wider than the phone.
 *   E   zip126_signup: View as Vic: Sign up, 3.0 PREVIOUS, RECOMMENDED on 3.5 (picked: Zip 127). Rowan: previous 3.5, RECOMMENDED and picked on 3.0 (a lower
 *       Rec). Parker (Rec is his level): no tag. 420 and 390, light and dark.
 * Screenshots: .data/zip126-shots (not in git); the pictures for Alex at 2x.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip126-shots');
const ONLY = process.env.ZIP126_ONLY || '';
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

/** Cut (hidden overflow without "…"), text past its own box, a word broken mid-word. */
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
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.textContent || '';
        let at = 0;
        for (const word of text.split(/(\s+)/)) {
          if (word.trim().length > 1) {
            const rg = document.createRange();
            rg.setStart(n, at);
            rg.setEnd(n, at + word.length);
            const rects = [...rg.getClientRects()].filter((x) => x.width > 0);
            if (rects.length > 1 && Math.abs(rects[0].top - rects[rects.length - 1].top) > 2) out.push(`broken: "${word}"`);
          }
          at += word.length;
        }
      }
    }
    return [...new Set(out)];
  }, sel);

/** The site's colors as the page has them (a probe element with the token). */
const tokenColor = (page, prop, token) =>
  page.evaluate(
    ([p, t]) => {
      const el = document.createElement('span');
      el.style[p] = `var(${t})`;
      document.body.append(el);
      const v = getComputedStyle(el)[p];
      el.remove();
      return v;
    },
    [prop, token],
  );

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5497;
  const b = await boot({ name: 'zip126', port });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  /** Admin > History > Skills, the Levels card scrolled into view. */
  const skills = async ({ width = 390, scheme = 'light', dsf = 1, height = 844 } = {}) => {
    const p = await b.adminHome({ width, scheme, dsf, height });
    await p.page.getByRole('button', { name: 'History' }).first().click();
    await p.page.locator('[data-history-skills]').click();
    await p.page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
    await p.page.waitForTimeout(300);
    return p;
  };
  const toLevels = (page) => page.locator('[data-skills-levels]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const recOf = (page, name) => page.locator(`[data-skills-row="${name}"] [data-skills-rec]`);
  const scrollState = (page) => page.locator('[data-skills-scroll]').evaluate((el) => ({ left: el.scrollLeft, width: el.scrollWidth, client: el.clientWidth }));
  try {
    await check('A no Current; latest black, older gray; Rec plain / blue / dash; 420 and 390, light and dark', async () => {
      await b.stage('zip126_two');
      for (const width of [420, 390]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await skills({ width, scheme, dsf: 2 });
          const heads = (await page.locator('.tm-sk-table thead th').allInnerTexts()).map(flat);
          // Zip 152: Player, GP, the 2 dates, Chg, Rec (and Next while a tournament is open).
          const up = heads.map((h) => h.toUpperCase());
          assert(up[0] === 'PLAYER' && up[1] === 'GP ▾' && up[4] === 'CHG' && up[5] === 'REC', `heads ${JSON.stringify(heads)}`);
          assert(!heads.includes('Current'), 'Current is gone');
          const ink = await tokenColor(page, 'color', '--ink');
          const ink2 = await tokenColor(page, 'color', '--ink-2');
          const cells = await page.locator('[data-skills-row="Sage"] .tm-sk-cell').evaluateAll((els) => els.map((e) => [e.textContent, e.hasAttribute('data-skills-latest'), getComputedStyle(e).color]));
          assert(cells.length === 2 && cells[1][1] && !cells[0][1], `Sage cells ${JSON.stringify(cells)}`);
          assert(cells[1][2] === ink && cells[0][2] === ink2, `black latest, gray older: ${JSON.stringify(cells)} ink ${ink} ink2 ${ink2}`);
          assert((await page.locator('[data-skills-latest]').count()) === (await page.locator('[data-skills-row]').count()), 'one latest cell per row');
          const extBg = await tokenColor(page, 'backgroundColor', '--ext-bg');
          const extFg = await tokenColor(page, 'color', '--ext-fg');
          for (const [name, tone, text] of [
            ['Vic', 'same', '3.0'],
            ['Sage', 'differs', '4.0'],
            ['Rowan', 'differs', '3.0'],
            ['Zoe', 'none', '–'],
            ['Parker', 'none', '–'],
          ]) {
            const r = recOf(page, name);
            assert((await r.getAttribute('data-skills-rec')) === tone, `${name} tone`);
            assert(flat(await r.innerText()) === text, `${name} text ${await r.innerText()}`);
            const [bg, fg, w, h, label] = await r.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color, e.getBoundingClientRect().width, e.getBoundingClientRect().height, e.getAttribute('aria-label')]);
            if (tone === 'differs') {
              assert(bg === extBg && fg === extFg, `${name} blue: ${bg} ${fg}`);
              assert(/Rec for .+changed from player’s level/.test(label), `${name} label ${label}`);
            } else assert(bg !== extBg, `${name} not blue`);
            if (tone === 'same') assert(/same as latest level/.test(label), label);
            if (tone === 'none') assert(/Rec for .+: none/.test(label), label);
            // Zip 152: the same 44 x 34 bubble as the level cells (the 44 px tap area reaches past it, up and down).
            assert(w >= 43.5 && w <= 44.5 && h >= 33.5 && h <= 34.5, `${name} Rec is ${w}x${h}`);
          }
          await toLevels(page);
          await b.noWider(page, `A ${width} ${scheme}`);
          await shot(page, `A-two-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('B 5 and 8 columns: opens at the right edge (newest and Rec in view), Player pinned when it slides back', async () => {
      for (const [stage, n] of [
        ['zip126_five', 5],
        ['zip126_eight', 8],
      ]) {
        await b.stage(stage);
        for (const width of [420, 390]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await skills({ width, scheme, dsf: 2 });
            assert((await page.locator('.tm-sk-th-date').count()) === n, `${n} date columns`);
            const s = await scrollState(page);
            assert(s.left + s.client >= s.width - 1, `${stage} ${width}: opens at ${s.left} of ${s.width} (${s.client})`);
            const recBox = await page.locator('.tm-sk-th-rec').boundingBox();
            const card = await page.locator('[data-skills-levels]').boundingBox();
            assert(recBox && recBox.x + recBox.width <= card.x + card.width + 1, 'Rec in view');
            const lastDate = await page.locator('.tm-sk-th-date').last().boundingBox();
            const nameCol = await page.locator('.tm-sk-th-name').boundingBox();
            assert(lastDate.x >= nameCol.x + nameCol.width - 1, 'the newest date is beside the Player column, not under it');
            await toLevels(page);
            await shot(page, `B-${n}-${width}-${scheme}`);
            // Slide to the oldest: Player stays where it was.
            const before = (await page.locator('[data-skills-row="Vic"] .tm-sk-td-name').boundingBox()).x;
            await page.locator('[data-skills-scroll]').evaluate((el) => (el.scrollLeft = 0));
            await page.waitForTimeout(150);
            const after = (await page.locator('[data-skills-row="Vic"] .tm-sk-td-name').boundingBox()).x;
            assert(Math.abs(before - after) < 1, `Player moved ${before} -> ${after}`);
            if (n === 8 && width === 390) await shot(page, `B-8-${width}-${scheme}-oldest`);
            await b.noWider(page, `B ${stage} ${width} ${scheme}`);
            assert(!errors.length, errors.join(' | '));
            await ctx.close();
          }
        }
      }
    });

    await check('C edit: pick, Save, blue at once, reload keeps it, Clear Rec', async () => {
      await b.stage('zip126_two');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await skills({ width: 420, scheme, dsf: 2 });
        await recOf(page, 'Zoe').click();
        const sheet = page.locator('[data-skills-recsheet="Zoe"]');
        await sheet.waitFor({ timeout: 5000 });
        assert(/Latest level 2\.7/.test(flat(await sheet.locator('[data-skills-recnow]').innerText())), 'her latest named');
        assert((await sheet.locator('[data-skills-rec-clear]').count()) === 0, 'no Clear without a Rec');
        await sheet.locator('[data-level="350"]').click();
        await page.waitForTimeout(250);
        await shot(page, `C-picker-420-${scheme}`);
        assert(flat(await sheet.locator('[data-skills-rec-save]').innerText()) === 'Save 3.5', 'Save 3.5');
        await sheet.locator('[data-skills-rec-save]').click();
        await page.locator('[data-skills-recsheet]').waitFor({ state: 'detached', timeout: 5000 });
        await page.getByText('Zoe’s Rec is 3.5').first().waitFor({ timeout: 5000 });
        assert((await recOf(page, 'Zoe').getAttribute('data-skills-rec')) === 'differs', 'blue at once');
        await page.waitForTimeout(400);
        await toLevels(page);
        await shot(page, `C-saved-420-${scheme}`);
        await page.reload();
        await page.getByRole('button', { name: 'History' }).first().click();
        await page.locator('[data-history-skills]').click();
        await page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
        assert(flat(await recOf(page, 'Zoe').innerText()) === '3.5' && (await recOf(page, 'Zoe').getAttribute('data-skills-rec')) === 'differs', 'kept after a reload');
        await recOf(page, 'Zoe').click();
        await page.locator('[data-skills-rec-clear]').click();
        await page.locator('[data-skills-recsheet]').waitFor({ state: 'detached', timeout: 5000 });
        assert(flat(await recOf(page, 'Zoe').innerText()) === '–', 'cleared');
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
    });

    await check('D 320 wide and 125/150% text: nothing cut, nothing past its box, no broken words, never wider than the phone', async () => {
      await b.stage('zip126_eight');
      const SEL = '.tm-sk-namebtn, .tm-sk-table thead th, .tm-sk-rec, .tm-sk-cell, .tm-sk-chg, .tm-sk-hbtn';
      for (const [width, pct] of [
        [320, 100],
        [320, 125],
        [390, 125],
        [390, 150],
      ]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await skills({ width, scheme });
          if (pct !== 100) {
            await zoom(page, pct);
            await page.waitForTimeout(250);
          }
          const bad = await scan(page, SEL);
          assert(!bad.length, `${width} ${pct}% ${scheme}: ${bad.join(', ')}`);
          await b.noWider(page, `D ${width} ${pct}`);
          if (scheme === 'light') {
            await toLevels(page);
            await shot(page, `D-${width}-${pct}`);
          }
          await recOf(page, 'Sage').click();
          await page.locator('[data-skills-recsheet]').waitFor({ timeout: 5000 });
          const badSheet = await scan(page, '[data-skills-recsheet] .tm-level-num, [data-skills-recsheet] .tm-level-text, [data-skills-recsheet] .btn, [data-skills-recnow]');
          assert(!badSheet.length, `sheet ${width} ${pct}%: ${badSheet.join(', ')}`);
          if (width === 320 && pct === 100) await shot(page, `D-picker-320-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('E the player: RECOMMENDED only when Rec differs (Vic higher, Rowan lower), none for Parker; 420 and 390, light and dark', async () => {
      await b.stage('zip126_signup');
      const openSignup = async (page) => {
        await page.locator('[data-tc-signup]').first().click();
        await page.locator('[data-tm-step="1"]').waitFor({ timeout: 5000 });
        await page.waitForTimeout(450);
      };
      for (const width of [420, 390]) {
        for (const scheme of ['light', 'dark']) {
          for (const [who, previous, rec] of [
            ['Vic', '300', '350'],
            ['Rowan', '350', '300'],
            ['Parker', '350', null],
          ]) {
            const { page, ctx, errors } = await b.playerPage(who, { width, scheme, dsf: 2, reducedMotion: 'no-preference' });
            await openSignup(page);
            const on = await page.locator('[data-tm-step="1"] [aria-checked="true"]').getAttribute('data-level');
            // Zip 127 (Alex, Dec 4): a Rec that differs opens SELECTED; the previous level keeps its PREVIOUS pill.
            assert(on === (rec ?? previous), `${who}: ${on} picked`);
            assert((await page.locator('[data-tm-previous]').getAttribute('data-level')) === previous, `${who}: previous on ${previous}`);
            const tags = await page.locator('[data-tm-recommended]').evaluateAll((els) => els.map((e) => e.getAttribute('data-level')));
            assert(JSON.stringify(tags) === JSON.stringify(rec ? [rec] : []), `${who}: RECOMMENDED on ${tags}`);
            if (rec) assert(/Recommended/i.test(await page.locator('[data-tm-recommended] .tm-level-rectag').innerText()), 'the tag words');
            const bad = await scan(page, '[data-tm-step="1"] .tm-level-text, [data-tm-step="1"] .tm-level-num');
            assert(!bad.length, `${who} ${width}: ${bad.join(', ')}`);
            if (who !== 'Parker' || width === 390) {
              const row = page.locator(`[data-tm-step="1"] [data-level="${rec ?? previous}"]`);
              await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
              await page.waitForTimeout(200);
              await shot(page, `E-${who}-${width}-${scheme}`);
            }
            assert(!errors.length, errors.join(' | '));
            await ctx.close();
          }
        }
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip126: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
