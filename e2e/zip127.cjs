/* Zip 127 (🎾127.five levels): browser checks on a LOCAL copy (the preview's calm world, fixed clock).
 *
 *   node e2e/zip127.cjs                  (ZIP127_ONLY=A,B runs some)
 *
 *   A   zip127_signup, View as Vic, Sign up at 420 and 390, light and dark: five rows (2.0 to 4.0, Alex's exact words), 5 px between the cards;
 *       balls: Zip 141, one per player on Winter Classic's list at the level they picked (never the club's 0, 1, 3, 6, 0) (15 px, one row, before the radio), a dashed circle on 2.0 and 4.0; the gray PREVIOUS pill on 3.0 (picked); the green
 *       RECOMMENDED pill and "Based on recent performance" on 3.5; under the list "Not sure? Ask …" on the left and the boxed key on the right
 *       (28 px high, 8 px corners, a 1 px line).
 *   B   320 wide (and 125% text at 390): the balls stay on the right in the radio's place, the key on the right (its own line is fine), nothing
 *       cut, no word broken, the page never wider than the phone.
 *   C   Vic picks 3.5, Next: the level up reads 3.0 to 3.5. Parker picks 4.0: the level up to the top.
 *   D   History > Skills, zip127_two and zip127_five at 420 and 390, light and dark: the newest column on the five levels (the older columns as
 *       recorded); the trend sheet's chart has the five levels 2.0 to 4.0.
 *   E   The Level check card (zip95_check): Vic (3.0) answers Yes: the levels above are 3.5 and 4.0.
 *   F   The Rec at sign-up (Alex, Dec 4): Vic (3.0, Rec 3.5 higher) opens on 3.5 with RECOMMENDED, 3.0 keeps PREVIOUS; Next plays the level up;
 *       tapping 3.0 and Next goes straight to the dates. Rowan (3.5, Rec 3.0 lower) opens on 3.0, Next: no level up. Sage (Rec equal) and Parker
 *       (no Rec): 3.5 picked, no RECOMMENDED. The balls and the key on every one. Pictures of Vic and Rowan at 420 and 390, light and dark,
 *       and the level up light and dark.
 *   G   (Alex, Dec 5) the PREVIOUS row, not picked, has the same background, border and text colors as any unpicked row; only its PREVIOUS
 *       pill is gray. 320, 390 and 420, light and dark.
 * Screenshots: .data/zip127-shots (not in git); the pictures for Alex at 2x, numbered.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip127-shots');
const ONLY = process.env.ZIP127_ONLY || '';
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

const WORDS = [
  ['200', '2.0', 'Brand new. Learning rules and serving.'],
  ['250', '2.5', 'Holds short rallies. Working on backhand/serve.'],
  ['300', '3.0', 'Longer rallies, but learning strategy/control.'],
  ['350', '3.5', 'Strategic hits, anticipating opponent’s shots.'],
  ['400', '4.0', 'Plays extremely consistently and strategically.'],
];

/** The level step's layout facts, read in one go. */
const sheetFacts = (page) =>
  page.evaluate(() => {
    const list = document.querySelector('[data-tm-step="1"] .tm-levels');
    const rows = [...list.querySelectorAll('[data-level]')];
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    return {
      gaps: rows.slice(1).map((r, i) => Math.round((r.getBoundingClientRect().top - rows[i].getBoundingClientRect().bottom) * 10) / 10),
      rows: rows.map((r) => {
        const balls = r.querySelector('[data-tm-balls]');
        const radio = r.querySelector('.tm-radio');
        return {
          level: r.getAttribute('data-level'),
          num: r.querySelector('.tm-level-num')?.textContent.trim(),
          text: (() => {
            const t = r.querySelector('.tm-level-text')?.cloneNode(true);
            t?.querySelectorAll('.tm-level-prevtag, .tm-level-rectag, .tm-level-recwhy, .sr-only').forEach((x) => x.remove());
            return t?.textContent.trim();
          })(),
          n: balls && Number(balls.getAttribute('data-tm-balls')),
          ballBoxes: balls ? [...balls.querySelectorAll('.ball')].map(box) : [],
          none: balls?.querySelector('.tm-level-none') ? { ...box(balls.querySelector('.tm-level-none')), border: getComputedStyle(balls.querySelector('.tm-level-none')).borderTopStyle } : null,
          balls: balls && box(balls),
          radio: radio && box(radio),
          row: box(r),
          sr: balls?.querySelector('.sr-only')?.textContent,
        };
      }),
      foot: (() => {
        const f = list.parentElement.querySelector('.tm-level-foot') || document.querySelector('[data-tm-step="1"] .tm-level-foot');
        if (!f) return null;
        const note = f.querySelector('.tm-level-note');
        const key = f.querySelector('[data-tm-level-key]');
        const ks = getComputedStyle(key);
        return {
          note: note && { ...box(note), text: note.textContent.trim() },
          key: { ...box(key), text: key.textContent.trim(), radius: ks.borderTopLeftRadius, border: ks.borderTopWidth, style: ks.borderTopStyle },
          foot: box(f),
        };
      })(),
    };
  });

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5527;
  const b = await boot({ name: 'zip127', port });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const openSignup = async (page) => {
    await page.locator('[data-tc-signup]').first().click();
    await page.locator('[data-tm-step="1"]').waitFor({ timeout: 5000 });
    await page.waitForTimeout(450);
  };
  const toFoot = (page) => page.locator('[data-tm-step="1"] [data-level="400"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const skills = async ({ width = 390, scheme = 'light', dsf = 1 } = {}) => {
    const p = await b.adminHome({ width, scheme, dsf });
    await p.page.getByRole('button', { name: 'History' }).first().click();
    await p.page.locator('[data-history-skills]').click();
    await p.page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
    await p.page.waitForTimeout(300);
    return p;
  };
  try {
    await check('A the sign-up: five rows, the words, 5 px gaps, balls = the list’s picks (Zip 141), PREVIOUS and RECOMMENDED, the key; 420 and 390, light and dark', async () => {
      await b.stage('zip127_signup');
      // Zip 141: the balls are the sign-ups on THIS list by their picked level (the server's count, checked against the list in the unit tests).
      const sent = (await (await b.phone('Vic')).group()).tournament.levelCounts;
      const COUNTS = Object.fromEntries(['200', '250', '300', '350', '400'].map((lv) => [lv, sent[lv] ?? 0]));
      assert(JSON.stringify(sent) !== JSON.stringify({ 250: 1, 300: 3, 350: 6 }), `the club's history again: ${JSON.stringify(sent)}`);
      assert(Object.values(COUNTS).some((n) => n > 1), `no level with 2 or more balls to check the tuck: ${JSON.stringify(COUNTS)}`);
      let n = 1;
      for (const width of [420, 390]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme, dsf: 2, reducedMotion: 'no-preference' });
          await openSignup(page);
          const f = await sheetFacts(page);
          assert(f.rows.length === 5, `${f.rows.length} rows`);
          f.rows.forEach((r, i) => {
            const [lv, num, text] = WORDS[i];
            assert(r.level === lv && r.num === num && r.text === text, `row ${i}: ${JSON.stringify([r.level, r.num, r.text])}`);
            assert(r.n === COUNTS[lv], `${num}: ${r.n} balls, ${COUNTS[lv]} expected`);
            assert(r.sr === `, ${COUNTS[lv]} ${COUNTS[lv] === 1 ? 'player' : 'players'} signed up`, `${num} words for a screen reader: ${r.sr}`);
            if (r.n === 0) assert(r.none && r.none.border === 'dashed' && r.ballBoxes.length === 0, `${num}: the dashed circle`);
            else {
              assert(!r.none && r.ballBoxes.length === r.n, `${num}: ${r.ballBoxes.length} balls drawn`);
              for (const bb of r.ballBoxes) assert(Math.abs(bb.w - 15) < 0.6 && Math.abs(bb.h - 15) < 0.6, `${num}: a ball is ${bb.w}x${bb.h}`);
              assert(new Set(r.ballBoxes.map((bb) => Math.round(bb.y))).size === 1, `${num}: the balls are not in one row`);
              if (r.n > 1) {
                const step = r.ballBoxes[1].x - r.ballBoxes[0].x;
                assert(step <= 10.5 && step > 0, `${num}: the tuck (${step} px step)`);
              }
            }
            assert(r.balls.right <= r.radio.x + 0.5, `${num}: the balls are not before the radio`);
            assert(Math.abs(r.balls.y + r.balls.h / 2 - (r.radio.y + r.radio.h / 2)) < 3, `${num}: the balls are not on the radio's line`);
          });
          for (const g of f.gaps) assert(Math.abs(g - 5) < 0.6, `gaps ${f.gaps}`);
          // PREVIOUS on 3.0; RECOMMENDED on 3.5, picked (Alex, Dec 4: a Rec that differs opens selected; check F has every case).
          const prev = page.locator('[data-tm-previous]');
          assert((await prev.getAttribute('data-level')) === '300' && (await prev.getAttribute('aria-checked')) === 'false', '3.0 is the previous row, not picked');
          const pill = prev.locator('.tm-level-prevtag');
          assert(/^previous$/i.test(flat(await pill.innerText())), `the pill: ${await pill.innerText()}`);
          assert(!/rating/i.test(await pill.innerText()), 'no "rating" in the pill');
          const pillStyle = await pill.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderRadius]);
          assert(pillStyle[0] !== 'rgba(0, 0, 0, 0)' && parseFloat(pillStyle[1]) >= 6, `a gray pill: ${pillStyle}`);
          const rec = page.locator('[data-tm-recommended]');
          assert((await rec.count()) === 1 && (await rec.getAttribute('data-level')) === '350' && (await rec.getAttribute('aria-checked')) === 'true', 'RECOMMENDED on 3.5, picked');
          assert(/^recommended$/i.test(flat(await rec.locator('.tm-level-rectag').innerText())), 'the green pill');
          assert(flat(await rec.locator('.tm-level-recwhy').innerText()) === 'Based on recent performance', 'the line under it (Vic has a previous level, so it stays; Zip 157)');
          assert(!/3\.6\+/.test(await page.locator('[data-tm-step="1"]').innerText()), 'no 3.6+');
          // The foot: note left, key right, on one row at these widths.
          assert(f.foot && f.foot.note && /^Not sure\? Ask .+\.$/.test(f.foot.note.text), `the note: ${JSON.stringify(f.foot)}`);
          const k = f.foot.key;
          assert(k.text === '= players signed up', `key text ${k.text}`);
          assert(Math.abs(k.h - 28) < 0.6 && k.radius === '8px' && k.border === '1px' && k.style === 'solid', `the key box ${JSON.stringify(k)}`);
          assert(Math.abs(k.right - f.foot.foot.right) < 1, 'the key sits on the right');
          assert(f.foot.note.x < k.x, 'the note on the left');
          assert(Math.abs(f.foot.note.y + f.foot.note.h / 2 - (k.y + k.h / 2)) < 2, `one row at ${width}`);
          const bad = await scan(page, '[data-tm-step="1"] .tm-level-text, [data-tm-step="1"] .tm-level-num, [data-tm-step="1"] .tm-level-note, [data-tm-level-key]');
          assert(!bad.length, `${width} ${scheme}: ${bad.join(', ')}`);
          await b.noWider(page, `A ${width} ${scheme}`);
          await page.locator('[data-tm-step="1"] [data-level="350"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(200);
          await shot(page, `0${n++}-signup-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('B 320 wide and 125% text: balls on the right in the radio place, the key on the right, nothing cut', async () => {
      await b.stage('zip127_signup');
      for (const [width, pct] of [
        [320, 100],
        [320, 125],
        [390, 125],
      ]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme, dsf: width === 320 && pct === 100 ? 2 : 1 });
          if (pct !== 100) await zoom(page, pct);
          await openSignup(page);
          const f = await sheetFacts(page);
          for (const r of f.rows) {
            // Under 340 px the radio gives its place to the balls (the picked row still shows by its color and its outline).
            const end = r.radio.w ? r.radio.right : r.balls.right;
            if (r.radio.w) assert(r.balls.right <= r.radio.x + 0.5, `${width} ${r.num}: the balls are not before the radio`);
            assert(r.row.right - end < 24, `${width} ${r.num}: balls ${JSON.stringify(r.balls)} radio ${JSON.stringify(r.radio)} row ${JSON.stringify(r.row)}`);
            assert(r.balls.x > r.row.x + r.row.w / 2, `${width} ${r.num}: the balls are not on the right`);
            if (r.n > 1) assert(new Set(r.ballBoxes.map((bb) => Math.round(bb.y))).size === 1, `${width} ${r.num}: one row`);
          }
          const k = f.foot.key;
          assert(Math.abs(k.right - f.foot.foot.right) < 1, `${width} ${pct}%: the key is not on the right`);
          const bad = await scan(page, '[data-tm-step="1"] .tm-level-text, [data-tm-step="1"] .tm-level-num, [data-tm-step="1"] .tm-level-note, [data-tm-level-key], [data-tm-step="1"] .tm-level-prevtag, [data-tm-step="1"] .tm-level-rectag');
          assert(!bad.length, `${width} ${pct}% ${scheme}: ${bad.join(', ')}`);
          await b.noWider(page, `B ${width} ${pct}`);
          if (width === 320 && pct === 100) {
            await page.locator('[data-tm-step="1"] [data-level="350"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
            await page.waitForTimeout(200);
            await shot(page, `${scheme === 'light' ? '05' : '06'}-signup-320-${scheme}`);
            await toFoot(page);
            await page.waitForTimeout(150);
            await shot(page, `${scheme === 'light' ? '07' : '08'}-signup-320-key-${scheme}`);
          }
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('C the level up: Vic 3.0 to 3.5, Parker 3.5 to 4.0', async () => {
      await b.stage('zip127_signup');
      for (const [who, from, to] of [
        ['Vic', '300', '350'],
        ['Parker', '350', '400'],
      ]) {
        const { page, ctx, errors } = await b.playerPage(who, { width: 390, scheme: 'light', dsf: 2, reducedMotion: 'no-preference' });
        await openSignup(page);
        assert((await page.locator('[data-tm-previous]').getAttribute('data-level')) === from, `${who}: previous ${from}`);
        await page.locator(`[data-tm-step="1"] [data-level="${to}"]`).click();
        await page.locator('[data-tm-next]').click();
        const lu = page.locator('[data-tm-levelup]');
        await lu.waitFor({ timeout: 2000 });
        assert((await lu.getAttribute('data-to')) === to, `${who}: the level up goes to ${await lu.getAttribute('data-to')}`);
        const label = await lu.getAttribute('aria-label');
        assert(label === `Level up: ${to[0]}.${to[1]}`, `${who}: ${label}`);
        // It counts up in 0.1 steps (3.0, 3.1 … 3.5) and lands on the new level.
        await page.locator('.tm-lu-landed').waitFor({ timeout: 4000 });
        const num = flat(await lu.locator('[data-tm-levelup-num]').innerText());
        assert(num === `${to[0]}.${to[1]}`, `${who}: the level up lands on ${num}`);
        await shot(page, `${who === 'Vic' ? '09' : '10'}-levelup-${who}-390`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
    });

    await check('D Skills: newest column on the five, the chart on five levels; 2 and 5 columns, 420 and 390, light and dark', async () => {
      const FIVE = new Set(['2.0', '2.5', '3.0', '3.5', '4.0']);
      let n = 11;
      for (const [stage, cols] of [
        ['zip127_two', 2],
        ['zip127_five', 5],
      ]) {
        await b.stage(stage);
        for (const width of [420, 390]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await skills({ width, scheme, dsf: 2 });
            assert((await page.locator('.tm-sk-th-date').count()) === cols, `${cols} date columns`);
            const latest = await page.locator('[data-skills-latest]').allInnerTexts();
            assert(latest.length === 10 && latest.every((x) => FIVE.has(flat(x))), `the newest column: ${latest}`);
            const vic = flat(await page.locator('[data-skills-row="Vic"] [data-skills-latest]').innerText());
            assert(vic === '3.0', `Vic's latest ${vic}`);
            const counts = latest.map(flat).reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});
            assert(counts['3.5'] === 6 && counts['3.0'] === 3 && counts['2.5'] === 1, `counts ${JSON.stringify(counts)}`);
            await page.locator('[data-skills-levels]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await b.noWider(page, `D ${stage} ${width} ${scheme}`);
            await shot(page, `${String(n++).padStart(2, '0')}-skills-${cols}col-${width}-${scheme}`);
            if (cols === 5 && width === 390) {
              await page.locator('[data-skills-row="Sage"] .tm-sk-namebtn').click();
              const sheet = page.locator('[data-skills-trend="Sage"]');
              await sheet.waitFor({ timeout: 5000 });
              const ylabs = await sheet.locator('.tm-sk-ylab').allTextContents();
              assert(JSON.stringify([...ylabs].sort()) === JSON.stringify(['2.0', '2.5', '3.0', '3.5', '4.0']), `chart levels ${ylabs}`);
              assert(flat(await sheet.locator('.tm-sk-bignum').innerText()) === '3.5', 'the big number');
              await page.waitForTimeout(300);
              await shot(page, `${String(n++).padStart(2, '0')}-skills-chart-390-${scheme}`);
            }
            assert(!errors.length, errors.join(' | '));
            await ctx.close();
          }
        }
      }
    });

    await check('E the Level check card: Vic (3.0) Yes offers 3.5 and 4.0', async () => {
      await b.stage('zip95_check');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 390, scheme, dsf: 2 });
        await page.locator('[data-level-check]').waitFor({ timeout: 20000 });
        await page.locator('[data-level-check-row="Vic"] [data-lc-yes]').click();
        const levels = await page.locator('[data-level-check-row="Vic"] .lc-level').allInnerTexts();
        assert(JSON.stringify(levels.map(flat)) === JSON.stringify(['3.5', '4.0']), `levels above 3.0: ${levels}`);
        await page.locator('[data-level-check]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(200);
        await shot(page, `${scheme === 'light' ? 21 : 22}-levelcheck-390-${scheme}`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
    });

    await check('F the Rec at sign-up: higher and lower open selected, equal and none as before; level up only for a higher selection', async () => {
      await b.stage('zip127_signup');
      const state = (page) =>
        page.evaluate(() => {
          const rows = [...document.querySelectorAll('[data-tm-step="1"] [data-level]')];
          const one = (sel) => rows.filter((r) => r.matches(sel)).map((r) => r.getAttribute('data-level'));
          return {
            on: one('[aria-checked="true"]'),
            prev: one('[data-tm-previous]'),
            prevOff: one('.tm-level-prev-off'),
            rec: one('[data-tm-recommended]'),
            recTag: rows.filter((r) => r.querySelector('.tm-level-rectag')).map((r) => r.getAttribute('data-level')),
            why: rows.filter((r) => r.querySelector('.tm-level-recwhy')).map((r) => r.querySelector('.tm-level-recwhy').textContent.trim()),
            balls: rows.map((r) => Number(r.querySelector('[data-tm-balls]')?.getAttribute('data-tm-balls'))),
            key: !!document.querySelector('[data-tm-level-key]'),
          };
        });
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const CASES = [
        // who, previous, Rec row, opens on, level up on Next
        ['Vic', '300', '350', '350', true],
        ['Rowan', '350', '300', '300', false],
        ['Sage', '350', null, '350', false],
        ['Parker', '350', null, '350', false],
      ];
      let n = 23;
      for (const [who, prev, rec, opens, up] of CASES) {
        const widths = rec ? [420, 390] : [390];
        for (const width of widths) {
          for (const scheme of rec ? ['light', 'dark'] : ['light']) {
            const { page, ctx, errors } = await b.playerPage(who, { width, scheme, dsf: 2, reducedMotion: 'no-preference' });
            await openSignup(page);
            const st = await state(page);
            assert(same(st.on, [opens]), `${who}: opens on ${st.on}, ${opens} expected`);
            assert(same(st.prev, [prev]), `${who}: PREVIOUS on ${st.prev}`);
            assert(same(st.prevOff, opens === prev ? [] : [prev]), `${who}: the previous row gray when another is picked: ${st.prevOff}`);
            assert(same(st.rec, rec ? [rec] : []) && same(st.recTag, rec ? [rec] : []), `${who}: RECOMMENDED on ${st.rec}`);
            if (rec) assert(same(st.why, ['Based on recent performance']), `${who}: the line under the pill`);
            // Zip 141: the balls are this list's sign-ups by picked level (the server's count for this viewer), never the club's history.
            const sent = (await (await b.phone(who)).group()).tournament.levelCounts ?? {};
            const want = ['200', '250', '300', '350', '400'].map((lv) => sent[lv] ?? 0);
            assert(same(st.balls, want) && st.key, `${who}: balls ${st.balls}, ${want} expected, key ${st.key}`);
            const bad = await scan(page, '[data-tm-step="1"] .tm-level-text, [data-tm-step="1"] .tm-level-num, [data-tm-step="1"] .tm-level-prevtag, [data-tm-step="1"] .tm-level-rectag, [data-tm-level-key]');
            assert(!bad.length, `${who} ${width} ${scheme}: ${bad.join(', ')}`);
            await b.noWider(page, `F ${who} ${width} ${scheme}`);
            if (rec) {
              await page.locator(`[data-tm-step="1"] [data-level="${rec}"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
              await page.waitForTimeout(200);
              await shot(page, `${n++}-rec-${rec > prev ? 'higher' : 'lower'}-${who}-${width}-${scheme}`);
            }
            if (width === 390) {
              // Next: the level up only for a higher selection, at the moment it always played (Next on step 1, before the next step).
              await page.locator('[data-tm-next]').click();
              if (up) {
                const lu = page.locator('[data-tm-levelup]');
                await lu.waitFor({ timeout: 2000 });
                assert((await lu.getAttribute('data-to')) === opens, `${who}: the level up goes to ${await lu.getAttribute('data-to')}`);
                await page.locator('.tm-lu-landed').waitFor({ timeout: 4000 });
                assert(flat(await lu.locator('[data-tm-levelup-num]').innerText()) === `${opens[0]}.${opens[1]}`, `${who}: lands on ${opens}`);
                await page.waitForTimeout(250);
                await shot(page, `${scheme === 'light' ? 31 : 32}-levelup-preselected-${who}-390-${scheme}`);
                await lu.waitFor({ state: 'detached', timeout: 5000 });
              } else {
                await page.waitForTimeout(400);
                assert((await page.locator('[data-tm-levelup]').count()) === 0, `${who}: no level up`);
              }
              await page.locator('[data-tm-step="2"]').waitFor({ timeout: 5000 });
            }
            assert(!errors.length, errors.join(' | '));
            await ctx.close();
          }
        }
      }
      // Vic taps back to Previous: no level up; Back to the levels, the higher Rec again: it plays.
      const { page, ctx, errors } = await b.playerPage('Vic', { width: 390, scheme: 'light', reducedMotion: 'no-preference' });
      await openSignup(page);
      await page.locator('[data-tm-step="1"] [data-level="300"]').click();
      let st = await state(page);
      assert(same(st.on, ['300']) && same(st.prevOff, []) && same(st.rec, ['350']), `back on Previous: ${JSON.stringify(st)}`);
      await page.locator('[data-tm-next]').click();
      await page.waitForTimeout(400);
      assert((await page.locator('[data-tm-levelup]').count()) === 0, 'no level up on Previous');
      await page.locator('[data-tm-step="2"]').waitFor({ timeout: 5000 });
      await page.locator('[data-tm-back]').click();
      await page.locator('[data-tm-step="1"]').waitFor({ timeout: 5000 });
      st = await state(page);
      assert(same(st.on, ['300']), `Back keeps the pick: ${st.on}`);
      await page.locator('[data-tm-step="1"] [data-level="350"]').click();
      await page.locator('[data-tm-next]').click();
      await page.locator('[data-tm-levelup]').waitFor({ timeout: 2000 });
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });

    await check('G the PREVIOUS row looks like any unpicked row (background, border, text); only the pill is gray; 320, 390, 420, light and dark', async () => {
      await b.stage('zip127_signup');
      let n = 33;
      for (const [who, prev, plain] of [
        ['Vic', '300', '200'],
        ['Rowan', '350', '400'],
      ]) {
        for (const width of [420, 390, 320]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await b.playerPage(who, { width, scheme, dsf: who === 'Vic' ? 2 : 1 });
            await openSignup(page);
            const look = (lv) =>
              page.locator(`[data-tm-step="1"] [data-level="${lv}"]`).evaluate((el) => {
                const cs = getComputedStyle(el);
                const num = getComputedStyle(el.querySelector('.tm-level-num'));
                const text = el.querySelector('.tm-level-text');
                const words = [...text.childNodes].find((x) => x.nodeType === 3);
                const range = document.createRange();
                range.selectNodeContents(text);
                return {
                  bg: cs.backgroundColor,
                  border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
                  opacity: cs.opacity,
                  num: num.color,
                  text: getComputedStyle(text).color,
                  hasWords: !!words,
                };
              });
            const p = await look(prev);
            const q = await look(plain);
            assert((await page.locator(`[data-tm-step="1"] [data-level="${prev}"]`).getAttribute('aria-checked')) === 'false', `${who}: previous not picked`);
            for (const k of ['bg', 'border', 'opacity', 'num', 'text']) assert(p[k] === q[k], `${who} ${width} ${scheme}: ${k} ${p[k]} vs ${q[k]}`);
            const pill = await page.locator('[data-tm-previous] .tm-level-prevtag').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
            assert(pill[0] !== 'rgba(0, 0, 0, 0)' && pill[0] !== p.bg, `${who}: the pill keeps its gray (${pill} on ${p.bg})`);
            await b.noWider(page, `G ${who} ${width} ${scheme}`);
            if (who === 'Vic') {
              await page.locator(`[data-tm-step="1"] [data-level="${prev}"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
              await page.waitForTimeout(200);
              await shot(page, `${n++}-previous-plain-${width}-${scheme}`);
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
  console.log(`\nzip127: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
