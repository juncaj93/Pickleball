/* Zip 104 (🎾104.directions, Alex's pictures 1 to 4): tournament day's Directions button.
 *
 *   node e2e/zip104.cjs                  (ZIP104_ONLY=A,B runs some)
 *
 * The preview's calm world on a local server; the clock at Wed Dec 2, 10 AM Eastern (inside the Christmas window).
 *   A   Tournament day, Locked doubles (zip104_morning_ld), View as Vic: a lime Directions link (the arrow, the maps link, a new tab) in the
 *       place of "Locked in", the same height as the card's Lock in button; Who's in and Drop out beside it; no "Locked in".
 *   B   The same on Americano (zip104_morning_am).
 *   C   Not locked in on the day: Reese unpaid (zip104_morning_ld) and Reese on standby (zip104_standby): no Directions, the card as before.
 *   D   The day before (zip104_before): "Locked in", no Directions.
 *   E   20 minutes before (zip104_soon_ld, zip104_soon_am): ONE line "Games start in 19:59" ticking, Directions under it (44 px tall, 16 px
 *       each side, the lime arrow, not stretched), the balls centered on the card's right; no ticket card. Start now: no Directions anywhere.
 *   F   320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 %, Christmas skin on and off: the card's bar one row, nothing cut,
 *       the night view's line and button never cut, the page never wider than the screen, no script errors.
 * Screenshots: .data/zip104-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert, sleep, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip104-shots');
const ONLY = process.env.ZIP104_ONLY || '';
const NOW = Date.parse('2026-12-02T15:00:00.000Z'); // Wed Dec 2, 10:00 AM Eastern (EST, UTC-5)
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
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 8).join('\n        ')}`);
  }
}

/** The ticket card's bar: its children's boxes, whether they share one row, anything cut. */
const barFacts = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.tc-bar-row');
    if (!bar) return null;
    const kids = [...bar.children].filter((e) => getComputedStyle(e).display !== 'none');
    const boxes = kids.map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.textContent.trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, cut: e.scrollWidth > e.clientWidth + 1 };
    });
    const br = bar.getBoundingClientRect();
    const oneRow = boxes.every((b) => b.top < boxes[0].bottom - 4 && b.bottom > boxes[0].top + 4);
    const inside = boxes.every((b) => b.left >= br.left - 0.5 && b.right <= br.right + 0.5);
    return { boxes, oneRow, inside };
  });

/** The night view's card: the line, the button, the balls. */
const soonFacts = (page) =>
  page.evaluate(() => {
    const card = document.querySelector('[data-tc-waiting="start"]');
    if (!card) return null;
    const title = card.querySelector('.tc-rv-wait-title');
    const btn = card.querySelector('[data-tc-directions]');
    const balls = card.querySelector('.tc-rv-balls');
    const cr = card.getBoundingClientRect();
    const tr = title.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(title).lineHeight);
    const out = { title: title.textContent.replace(/\s+/g, ' ').trim(), oneLine: tr.height < lh * 1.5, titleCut: title.scrollWidth > title.clientWidth + 1, cardRight: cr.right, cardW: cr.width };
    if (balls) {
      const r = balls.getBoundingClientRect();
      out.ballsMid = r.top + r.height / 2 - (cr.top + cr.height / 2);
      out.ballsRight = cr.right - r.right;
      out.ballsOverlap = btn ? r.left < btn.getBoundingClientRect().right : false;
    }
    if (btn) {
      const r = btn.getBoundingClientRect();
      const svg = btn.querySelector('svg').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(btn);
      const text = [...btn.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      const tr2 = document.createRange();
      tr2.selectNodeContents(text[0]);
      const wr = tr2.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      out.btn = {
        h: r.height,
        w: r.width,
        left: svg.left - r.left,
        right: r.right - wr.right,
        radius: cs.borderTopLeftRadius,
        color: cs.color,
        arrow: getComputedStyle(btn.querySelector('svg')).color,
        below: r.top >= tr.bottom - 1,
        href: btn.getAttribute('href'),
        target: btn.getAttribute('target'),
        cut: btn.scrollWidth > btn.clientWidth + 1,
      };
    }
    return out;
  });

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip104', port: Number(process.env.E2E_PORT) || 5504, seedIso: '2026-12-02T12:00:00.000Z', nowMs: NOW });
  const dash = () => b.call('GET', '/api/admin/dashboard');
  try {
    // The card's Lock in button at 390 (tickets open, View as Vic): the size the Directions button must match.
    let lockH = 0;
    await check('A tournament day, Locked doubles: the lime Directions button where "Locked in" was', async () => {
      await b.stage('tickets_open');
      {
        const p = await b.playerPage('Vic', { width: 390 });
        await p.page.locator('[data-tc-lock]').waitFor({ timeout: 15000 });
        lockH = (await p.page.locator('[data-tc-lock]').boundingBox()).height;
        await p.ctx.close();
      }
      await b.stage('zip104_morning_ld');
      const p = await b.playerPage('Vic', { width: 390 });
      const dir = p.page.locator('.tc [data-tc-directions]');
      await dir.waitFor({ timeout: 15000 });
      assert(flat(await dir.textContent()) === 'Directions', `words: ${flat(await dir.textContent())}`);
      assert((await dir.locator('svg[data-icon="directions"]').count()) === 1, 'the arrow');
      // The test phone is an iPhone: Apple Maps (src/CardButtons.tsx and the regular game day button give the same link).
      assert(/^https:\/\/maps\.apple\.com\/\?daddr=Northville\+Pickleball\+Club$/.test(await dir.getAttribute('href')), await dir.getAttribute('href'));
      assert((await dir.getAttribute('target')) === '_blank', 'a new tab');
      assert(/\btc-lime\b/.test(await dir.getAttribute('class')), 'lime');
      const h = (await dir.boundingBox()).height;
      assert(Math.abs(h - lockH) < 1, `height ${h} vs Lock in ${lockH}`);
      assert((await p.page.locator('.tc .tc-state', { hasText: 'Locked in' }).count()) === 0, 'no Locked in words');
      assert((await p.page.locator('.tc [data-tc-who]').count()) === 1, "Who's in");
      assert((await p.page.locator('.tc [data-tc-drop]').count()) === 1, 'Drop out');
      assert((await p.page.locator('[data-tc-waiting="start"] [data-tc-directions]').count()) === 0, 'one Directions only');
      const f = await barFacts(p.page);
      assert(f.oneRow && f.inside, JSON.stringify(f));
      for (const scheme of ['light', 'dark']) {
        await p.page.emulateMedia({ colorScheme: scheme });
        await p.page.waitForTimeout(200);
        await p.page.screenshot({ path: path.join(SHOTS, `A-ld-390-${scheme}.png`) });
      }
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('B tournament day, Americano: the same button', async () => {
      await b.stage('zip104_morning_am');
      const p = await b.playerPage('Vic', { width: 390 });
      const dir = p.page.locator('.tc [data-tc-directions]');
      await dir.waitFor({ timeout: 15000 });
      assert(Math.abs((await dir.boundingBox()).height - lockH) < 1, 'same height');
      assert((await p.page.locator('.tc .tc-state', { hasText: 'Locked in' }).count()) === 0, 'no Locked in words');
      assert((await p.page.locator('[data-tc-day="before"][data-tc-americano]').count()) === 1, 'Your rounds under it');
      await p.page.screenshot({ path: path.join(SHOTS, 'B-am-390.png') });
      for (const scheme of ['dark']) {
        await p.page.emulateMedia({ colorScheme: scheme });
        await p.page.waitForTimeout(200);
        await p.page.screenshot({ path: path.join(SHOTS, `B-am-390-${scheme}.png`) });
      }
      await p.ctx.close();
    });

    await check('C not locked in on the day (unpaid, standby): no Directions, the card as before', async () => {
      for (const stage of ['zip104_morning_ld', 'zip104_standby']) {
        await b.stage(stage);
        const p = await b.playerPage('Reese', { width: 390 });
        await p.page.locator('.tc-bar-row').waitFor({ timeout: 15000 });
        await p.page.waitForTimeout(300);
        assert((await p.page.locator('[data-tc-directions]').count()) === 0, `${stage}: no Directions`);
        const words = flat(await p.page.locator('.tc-bar-row').innerText());
        console.log(`      ${stage} Reese: "${words}"`);
        assert(!/Locked in/.test(words), `${stage}: ${words}`);
        await p.page.screenshot({ path: path.join(SHOTS, `C-${stage}-reese.png`) });
        await p.ctx.close();
      }
    });

    await check('D the day before: "Locked in", no Directions', async () => {
      await b.stage('zip104_before');
      const p = await b.playerPage('Vic', { width: 390 });
      await p.page.locator('.tc .tc-state', { hasText: 'Locked in' }).waitFor({ timeout: 15000 });
      assert((await p.page.locator('[data-tc-directions]').count()) === 0, 'no Directions');
      await p.page.screenshot({ path: path.join(SHOTS, 'D-before-390.png') });
      await p.ctx.close();
    });

    await check('E 20 minutes before: one line "Games start in 19:59", Directions under it; gone once games start', async () => {
      for (const stage of ['zip104_soon_ld', 'zip104_soon_am']) {
        for (const scheme of ['light', 'dark']) {
          await b.stage(stage);
          const p = await b.playerPage('Vic', { width: 390, scheme });
          const card = p.page.locator('[data-tc-waiting="start"]');
          await card.waitFor({ timeout: 15000 });
          const f = await soonFacts(p.page);
          assert(/^Games start in (19|20):\d\d$/.test(f.title), f.title);
          assert(f.oneLine && !f.titleCut, `one line: ${JSON.stringify(f)}`);
          assert(f.btn, 'the button');
          assert(f.btn.below, 'under the line');
          assert(Math.abs(f.btn.h - 44) < 1, `44 px: ${f.btn.h}`);
          assert(Math.abs(f.btn.left - 16) <= 1.5 && Math.abs(f.btn.right - 16) <= 1.5, `16 px each side: ${f.btn.left} / ${f.btn.right}`);
          assert(f.btn.w < f.cardW / 2, `hugs: ${f.btn.w} of ${f.cardW}`);
          assert(f.btn.color === 'rgb(255, 255, 255)', `white words ${f.btn.color}`);
          assert(f.btn.target === '_blank' && /maps/.test(f.btn.href), 'the maps link');
          assert(Math.abs(f.ballsMid) <= 3, `balls centered: ${f.ballsMid}`);
          assert(!f.ballsOverlap, 'balls clear of the button');
          // The numbers tick, the width of the line does not jiggle.
          const w1 = await card.locator('.tc-rv-wait-clock').boundingBox();
          await p.page.waitForTimeout(1100);
          const w2 = await card.locator('.tc-rv-wait-clock').boundingBox();
          assert(Math.abs(w1.width - w2.width) < 0.5, `steady width ${w1.width} / ${w2.width}`);
          assert((await p.page.locator('.tc-bar-row').count()) === 0, 'no ticket card on the night view');
          assert((await p.page.locator('[data-tc-directions]').count()) === 1, 'one Directions');
          await card.screenshot({ path: path.join(SHOTS, `E-${stage}-${scheme}-card.png`) });
          await p.page.screenshot({ path: path.join(SHOTS, `E-${stage}-${scheme}.png`) });
          assert(!p.errors.length, p.errors.join('; '));
          await p.ctx.close();
        }
      }
      // Games start (Start now): no Directions anywhere on the night view.
      for (const stage of ['zip104_soon_ld', 'zip104_soon_am']) {
        await b.stage(stage);
        const p = await b.playerPage('Vic', { width: 390 });
        await p.page.locator('[data-tc-waiting="start"]').waitFor({ timeout: 15000 });
        const t = (await dash()).tournament;
        await b.call('POST', `/api/admin/tournament/${t.id}/games`, { action: 'start' });
        await p.page.locator('[data-tc-waiting="start"]').waitFor({ state: 'detached', timeout: 7000 });
        await p.page.waitForTimeout(300);
        assert((await p.page.locator('[data-tc-directions]').count()) === 0, `${stage}: no Directions once games start`);
        await p.page.screenshot({ path: path.join(SHOTS, `E-${stage}-started.png`) });
        await p.ctx.close();
      }
    });

    await check('F sizes, light and dark, text 100/125/150 %, Christmas skin on and off: one row wherever "Locked in" was, nothing cut', async () => {
      const bad = [];
      let seen = 0;
      // Today's "Locked in" bar (the day before) at each width and text size: where it already puts Drop out on a second line (Zip 92: 320 px
      // at 125 and 150 %, 375 / 390 / 420 px at 150 %), Directions may too; everywhere else Directions must keep ONE row.
      const lockedWraps = new Set();
      await b.stage('zip104_before');
      for (const width of [320, 375, 390, 420, 440]) {
        const p = await b.playerPage('Vic', { width });
        await p.page.locator('.tc .tc-state', { hasText: 'Locked in' }).waitFor({ timeout: 15000 });
        for (const size of ['100%', '125%', '150%']) {
          await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
          await p.page.waitForTimeout(150);
          if (!(await barFacts(p.page)).oneRow) lockedWraps.add(`${width} ${size}`);
        }
        await p.ctx.close();
      }
      console.log(`      "Locked in" already wraps at: ${[...lockedWraps].join(', ') || 'none'}`);
      const dirWraps = new Set();
      for (const skin of ['off', 'all']) {
        await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: skin });
        for (const stage of ['zip104_morning_ld', 'zip104_morning_am', 'zip104_soon_ld']) {
          await b.stage(stage);
          for (const scheme of ['light', 'dark']) {
            for (const width of [320, 375, 390, 420, 440]) {
              const p = await b.playerPage('Vic', { width, scheme });
              await p.page.locator('[data-tc-directions]').first().waitFor({ timeout: 15000 });
              if (skin === 'all') {
                const logo = p.page.locator('button.skin-logo');
                if ((await logo.count()) && (await p.page.evaluate(() => document.documentElement.getAttribute('data-skin'))) !== 'christmas') {
                  await logo.first().click();
                  await p.page.waitForTimeout(500);
                }
              }
              for (const size of ['100%', '125%', '150%']) {
                await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
                await p.page.waitForTimeout(150);
                const at = `${skin === 'all' ? 'xmas' : 'plain'} ${stage} ${scheme} ${width} ${size}`;
                seen++;
                if (stage === 'zip104_soon_ld') {
                  const f = await soonFacts(p.page);
                  if (!f || !f.btn) bad.push(`${at}: no card or button`);
                  else {
                    if (f.titleCut || f.btn.cut) bad.push(`${at}: cut`);
                    if (!f.oneLine) bad.push(`${at}: the line wraps`);
                    if (f.ballsOverlap) bad.push(`${at}: balls over the button`);
                    if (f.btn.h < 44) bad.push(`${at}: button ${f.btn.h}`);
                  }
                } else {
                  const f = await barFacts(p.page);
                  if (!f) bad.push(`${at}: no bar`);
                  else {
                    if (!f.oneRow) dirWraps.add(`${width} ${size}`);
                    if (!f.oneRow && !lockedWraps.has(`${width} ${size}`)) bad.push(`${at}: the bar wraps where "Locked in" did not (${f.boxes.map((x) => `${x.text}@${Math.round(x.top)}`).join(', ')})`);
                    // Wrapped or not, the lime button keeps the first row's left spot and Who's in stays beside it.
                    if (f.boxes[0].text !== 'Directions' || f.boxes[1].top > f.boxes[0].bottom - 4) bad.push(`${at}: Directions and Who's in not side by side`);
                    if (!f.inside) bad.push(`${at}: past the card`);
                    for (const x of f.boxes) if (x.cut) bad.push(`${at}: "${x.text}" cut`);
                  }
                }
                const w = await p.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
                if (w[0] > w[1]) bad.push(`${at}: page ${w[0]} wide`);
                if (scheme === 'light' && (width === 320 || width === 390)) {
                  const el = stage === 'zip104_soon_ld' ? p.page.locator('[data-tc-waiting="start"]') : p.page.locator('.tc').first();
                  await el.screenshot({ path: path.join(SHOTS, `F-${skin}-${stage}-${width}-${size.replace('%', '')}.png`) }).catch(() => {});
                }
              }
              if (p.errors.length) bad.push(`${skin} ${stage} ${scheme} ${width}: ${p.errors.join('; ')}`);
              await p.ctx.close();
            }
          }
        }
      }
      console.log(`      Directions wraps at: ${[...dirWraps].join(', ') || 'none'}`);
      assert(seen > 0, 'nothing seen');
      assert(bad.length === 0, `${bad.length} problems:\n        ${bad.slice(0, 20).join('\n        ')}`);
    });
  } finally {
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'off' }).catch(() => {});
    await b.close();
    console.log(`\nzip104: ${passed} passed, ${failed} failed`);
    await sleep(100);
    process.exit(failed ? 1 : 0);
  }
})();
