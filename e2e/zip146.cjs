/* Zip 146 (🎾146.remind): browser checks on a LOCAL copy (the preview's calm world, fixed clock Thu Nov 19, 10 AM Eastern).
 *
 *   node e2e/zip146.cjs                 (ZIP146_ONLY=A,B runs some)
 *
 *   A   The Sign up card at 360 / 390 / 430, light and dark: the title on ONE line, the pill ("N in") and the gear 34 px high, centered in the
 *       header, not on the title; the gear is a sibling of the fold button (a tap on it never folds the card); the folded card keeps the gear;
 *       the sub line "Sign up · <style> · $<price>"; open: 3 steps across the full width, no dates-offered row, the four buttons' words.
 *   B   The Not signed up sheet: names, levels in gray parentheses (Rec first), a Text pill each, no horizontal scrollbar, no phone numbers shown;
 *       each Text link and the group link carry the exact words (decoded); the group link has no recipients.
 *   C   The later steps still look right (date picked, payments, finished): 3 steps, the date row without a gear in it.
 * Screenshots: .data/zip146-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip146-shots');
const ONLY = process.env.ZIP146_ONLY || '';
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
const openCard = async (page) => {
  await page.locator('[data-tm-home-toggle]').click();
  await page.waitForTimeout(350);
};
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip146', port: Number(process.env.E2E_PORT) || 5146 });
  try {
    await check('A the Sign up card: one-line title, 34 px pill and gear, 3 steps (360/390/430, light and dark)', async () => {
      await b.stage('zip66_start');
      for (const width of [360, 390, 430]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme });
          const m = await page.evaluate(() => {
            const r = (s) => document.querySelector(s).getBoundingClientRect();
            const name = document.querySelector('.tm-hc-name');
            const nr = name.getBoundingClientRect();
            const lh = parseFloat(getComputedStyle(name).lineHeight);
            const head = r('.tm146-head');
            const pill = r('.tm-hc-pill');
            const gear = r('.tm146-gear');
            const toggle = document.querySelector('[data-tm-home-toggle]');
            return {
              nameLines: Math.round(nr.height / lh),
              nameCut: name.scrollWidth > name.clientWidth + 1,
              nameSize: parseFloat(getComputedStyle(name).fontSize),
              nameRight: nr.right,
              pillLeft: pill.left,
              pillH: pill.height,
              gearH: gear.height,
              gearW: gear.width,
              gearLeft: gear.left,
              pillRight: pill.right,
              pillMid: pill.top + pill.height / 2 - head.top,
              gearMid: gear.top + gear.height / 2 - head.top,
              headH: head.height,
              gearSibling: gear && document.querySelector('.tm146-gear').parentElement === toggle.parentElement && !toggle.contains(document.querySelector('.tm146-gear')),
              pillText: document.querySelector('.tm-hc-pill').textContent.trim(),
              status: document.querySelector('[data-tm86-status]').textContent.trim(),
              pillRadius: getComputedStyle(document.querySelector('.tm-hc-pill')).borderRadius,
              gearRadius: getComputedStyle(document.querySelector('.tm146-gear')).borderRadius,
            };
          });
          const tag = `${width} ${scheme}`;
          assert(m.nameLines === 1 && !m.nameCut, `${tag}: title lines ${m.nameLines}, cut ${m.nameCut}, size ${m.nameSize}`);
          assert(m.nameRight <= m.pillLeft + 0.5, `${tag}: title runs under the pill (${m.nameRight} vs ${m.pillLeft})`);
          assert(m.pillRight <= m.gearLeft + 0.5, `${tag}: pill touches the gear`);
          assert(near(m.pillH, 34, 0.5) && near(m.gearH, 34, 0.5) && near(m.gearW, 44, 0.5), `${tag}: heights ${m.pillH} ${m.gearH} ${m.gearW}`);
          assert(near(m.pillMid, m.headH / 2, 1) && near(m.gearMid, m.headH / 2, 1), `${tag}: centered ${m.pillMid} ${m.gearMid} of ${m.headH}`);
          assert(parseFloat(m.pillRadius) >= 17 && parseFloat(m.gearRadius) >= 17, `${tag}: fully rounded ${m.pillRadius} ${m.gearRadius}`);
          assert(m.gearSibling, `${tag}: gear must be a sibling of the fold button`);
          assert(/^\d+ in$/.test(m.pillText), `${tag}: pill "${m.pillText}"`);
          assert(/^Sign up · (Locked doubles|Americano|Players vote|Pick your partner) · \$\d+/.test(m.status), `${tag}: status "${m.status}"`);
          // Folded: the gear still works and does not open the card.
          assert((await page.locator('[data-tm-open="true"]').count()) === 0, 'starts folded');
          await page.locator('.tm146-gear').click();
          await page.locator('dialog[open]').first().waitFor({ timeout: 5000 });
          assert((await page.locator('[data-tm-open="true"]').count()) === 0, `${tag}: the gear must not fold or open the card`);
          await page.keyboard.press('Escape');
          await page.locator('.sheet-close, [aria-label="Close"]').first().click({ timeout: 1000 }).catch(() => {});
          await page.waitForTimeout(400);
          if (width === 390) await page.locator('.tm87').screenshot({ path: path.join(SHOTS, `A-folded-${scheme}.png`) });
          await openCard(page);
          const o = await page.evaluate(() => {
            const ol = document.querySelector('.tm87-steps').getBoundingClientRect();
            const lis = [...document.querySelectorAll('.tm87-step')].map((e) => e.getBoundingClientRect());
            const body = document.querySelector('.tm87-body').getBoundingClientRect();
            const btn = [...document.querySelectorAll('.tm87-body .tm86-grid > *')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
            return {
              n: lis.length,
              words: [...document.querySelectorAll('.tm87-step-word')].map((e) => e.textContent),
              span: [lis[0].left, lis[lis.length - 1].right, ol.left, ol.right, body.left, body.right],
              when: document.querySelectorAll('.tm87-when').length,
              copyLink: document.querySelectorAll('.tm86-ns').length,
              btn,
            };
          });
          assert(o.n === 3 && o.words.join() === 'Sign up,Payments,Game night', `${tag}: steps ${o.words}`);
          assert(near(o.span[0], o.span[2], 1) && near(o.span[1], o.span[3], 1) && o.span[3] - o.span[2] >= o.span[5] - o.span[4] - 34, `${tag}: steps not full width ${o.span}`);
          assert(o.when === 0, `${tag}: the dates offered row must be gone`);
          assert(o.copyLink === 0, `${tag}: the copy link must be gone`);
          assert(/^Who’s in\d+ signed up$/.test(o.btn[0].replace(/\s+/g, '')) || o.btn[0].startsWith('Who’s in'), `${tag}: ${o.btn}`);
          assert(o.btn[1].startsWith('Remind') && /not signed up$/.test(o.btn[1]), `${tag}: ${o.btn[1]}`);
          assert(o.btn[2].startsWith('Dates') && o.btn[2].endsWith('Choose one'), `${tag}: ${o.btn[2]}`);
          await b.noWider(page, tag);
          if (width === 390) await page.locator('.tm87').screenshot({ path: path.join(SHOTS, `A-open-${scheme}.png`) });
          assert(errors.length === 0, errors.join('; '));
          await ctx.close();
        }
      }
    });

    await check('B the Not signed up sheet: names, levels, Text per person, group message, exact texts', async () => {
      await b.stage('zip66_start');
      // Vic has a Rec of 3.5; Reese has neither a Rec nor a finalized level (the name shows alone).
      const dash = await b.call('GET', '/api/admin/dashboard');
      const vic = dash.players.find((p) => p.name === 'Vic' || p.displayName === 'Vic');
      assert(vic, 'no Vic in the dashboard');
      await b.call('POST', '/api/admin/rec', { playerId: vic.id, level: 350 });
      for (const scheme of ['light', 'dark']) {
        for (const width of [360, 390, 430]) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme });
          await openCard(page);
          await page.locator('[data-tm-missing-copy]').click();
          await page.locator('[data-tm146-sheet]').waitFor();
          await page.waitForTimeout(400);
          const s = await page.evaluate(() => {
            const rows = [...document.querySelectorAll('[data-tm146-row]')].map((r) => ({
              text: r.querySelector('.tm146-name').textContent.replace(/\s+/g, ' ').trim(),
              level: r.querySelector('.tm146-level')?.textContent.trim() ?? null,
              href: r.querySelector('[data-tm146-text]')?.getAttribute('href') ?? null,
              nonumber: !!r.querySelector('[data-tm146-nonumber]'),
              initial: r.querySelector('.tm146-initial').textContent,
            }));
            const sheet = document.querySelector('[data-tm146-sheet]');
            const scroller = sheet.closest('.sheet, [role="dialog"]') ?? sheet.parentElement;
            return {
              hasSub: !!document.querySelector('[data-tm146-sub]'),
              hasGroupBox: !!document.querySelector('[data-tm146-group]'),
              barBottom: Math.round(document.querySelector('.tm146-bar').getBoundingClientRect().bottom),
              viewH: window.innerHeight,
              rows,
              groupHref: document.querySelector('[data-tm146-textgroup]').getAttribute('href'),
              wide: [sheet.scrollWidth, sheet.clientWidth, scroller.scrollWidth, scroller.clientWidth, document.documentElement.scrollWidth, window.innerWidth],
              textHeights: [...document.querySelectorAll('.tm146-text')].map((e) => e.getBoundingClientRect().height),
              phoneShown: /\d{3}[-\s.)]*\d{3}[-\s.]*\d{4}/.test(sheet.textContent),
            };
          });
          const tag = `${width} ${scheme}`;
          assert(!s.hasSub && !s.hasGroupBox, `${tag}: sub line or group box still there`);
          assert(s.barBottom <= s.viewH, `${tag}: Text the group is off screen`);
          // Zip 147: highest level first, then A to Z, no level last.
          const lv = (r) => (r.level ? parseFloat(r.level.replace(/[()]/g, '')) : -1);
          for (let i = 1; i < s.rows.length; i++) { const a = s.rows[i - 1], c = s.rows[i]; assert(lv(a) > lv(c) || (lv(a) === lv(c) && a.text.toLowerCase() <= c.text.toLowerCase()), `${tag}: order ${a.text} before ${c.text}`); }
          assert(s.rows.length >= 1, `${tag}: no rows`);
          const vicRow = s.rows.find((r) => r.text.startsWith('Vic'));
          assert(vicRow && vicRow.text === 'Vic (3.5)' && vicRow.level === '(3.5)', `${tag}: Vic ${JSON.stringify(vicRow)}`);
          const reeseRow = s.rows.find((r) => r.text.startsWith('Reese'));
          assert(reeseRow && reeseRow.text === 'Reese' && reeseRow.level === null, `${tag}: Reese ${JSON.stringify(reeseRow)}`);
          assert(s.wide[0] <= s.wide[1] + 1 && s.wide[2] <= s.wide[3] + 1 && s.wide[4] <= s.wide[5], `${tag}: horizontal scroll ${s.wide}`);
          assert(!s.phoneShown, `${tag}: a phone number is showing`);
          const groupWant = `Reminder to those who haven't signed up for The Cold Open: please sign up soon so we can figure out how many courts we need. ${new URL(b.BASE).host}`;
          // iPhone user agent: sms:&body= . The group link has no recipient.
          assert(s.groupHref === `sms:&body=${encodeURIComponent(groupWant)}`, `${tag}: group href ${s.groupHref}`);
          for (const r of s.rows) {
            assert(!r.level || /^\(\d\.\d\)$/.test(r.level), `${tag}: level ${r.level}`);
            const first = r.text.replace(/\s*\(.*$/, '').trim().split(' ')[0];
            if (r.nonumber) continue;
            const body = decodeURIComponent((r.href.split('body=')[1] ?? ''));
            assert(body === `Hey ${first}, just a reminder to sign up for The Cold Open. We just need to figure out how many courts we need. ${new URL(b.BASE).host}`, `${tag}: ${r.text}: "${body}"`);
            assert(/^sms:\+?\d+&body=/.test(r.href), `${tag}: ${r.text}: ${r.href}`);
          }
          for (const h of s.textHeights) assert(h >= 44, `${tag}: Text button ${h}px`);
          if (width === 390) await page.screenshot({ path: path.join(SHOTS, `B-sheet-${scheme}.png`) });
          assert(errors.length === 0, errors.join('; '));
          await ctx.close();
          if (scheme === 'light' && width === 390) console.log('        rows:', JSON.stringify(s.rows.map((r) => [r.text, r.level, r.nonumber])));
        }
      }
    });

    await check('C the later steps: date picked, payments, finished', async () => {
      for (const stage of ['date_picked', 'tickets_open', 'zip87_early']) {
        await b.stage(stage);
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.adminHome({ width: 390, scheme });
          await openCard(page);
          const o = await page.evaluate(() => ({
            steps: document.querySelectorAll('.tm87-step').length,
            gearInRow: document.querySelectorAll('.tm87-when button').length,
            gears: document.querySelectorAll('.tm146-gear').length,
            status: document.querySelector('[data-tm86-status]').textContent.trim(),
            pill: document.querySelector('.tm-hc-pill')?.textContent.trim(),
            title: document.querySelector('.tm-hc-name').getBoundingClientRect().height < 30,
          }));
          assert(o.steps === 3 && o.gearInRow === 0 && o.gears === 1 && o.title, `${stage}: ${JSON.stringify(o)}`);
          await page.locator('.tm87').screenshot({ path: path.join(SHOTS, `C-${stage}-${scheme}.png`) });
          assert(errors.length === 0, errors.join('; '));
          await ctx.close();
        }
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
