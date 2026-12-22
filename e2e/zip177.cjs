/* Zip 177 (🎾177.lists-money) on the calm preview world, in a real browser.
 *
 *   node e2e/zip177.cjs      (pictures go to .data/zip177-shots)
 *
 *   (also run by npm run test:e2e -- zip177)
 *   A  393 px, light and dark: History > Activity has the "Everyone" button on the Viewed line; the sheet lists Everyone then names A to Z; picking
 *      a player shows only their lines; leaving the tab goes back to Everyone.
 *   B  History > Skills: one list, no "No tourney history" bar, GP high to low, dashes.
 *   C  Names with a guest at 393 px, at many name lengths: a wrapped "+" starts exactly where the names start.
 *   D  Drop out circle: 26 px, tap area 44 px, also with Larger Text.
 *   E  Money > Totals: per court and the Running total per game.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert } = require('./zip74-boot.cjs');

const SHOTS = path.join(__dirname, '..', '.data', 'zip177-shots');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ port: Number(process.env.E2E_PORT) || 5477, name: 'zip177' });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  try {
    await b.stage('zip152_one');
    const history = async (scheme) => {
      const p = await b.adminHome({ width: 393, scheme, dsf: 2 });
      await p.page.getByRole('button', { name: 'History' }).first().click();
      await p.page.locator('[data-history-filter]').waitFor({ timeout: 10000 });
      return p;
    };
    for (const scheme of ['light', 'dark']) {
      await check(`A ${scheme}: filter button, sheet, one player, reset`, async () => {
        const { page, ctx, errors } = await history(scheme);
        const btn = page.locator('[data-history-filter]');
        assert((await btn.innerText()).trim().endsWith('Everyone'), `button ${await btn.innerText()}`);
        await shot(page, `A1-${scheme}`);
        const before = await page.locator('.activity-list li').count();
        await btn.click();
        const rows = page.locator('.hist-who button');
        await rows.first().waitFor();
        const names = (await rows.allInnerTexts()).map((t) => t.trim());
        assert(names[0] === 'Everyone', names[0]);
        assert(names.slice(1).join() === [...names.slice(1)].sort((x, y) => x.localeCompare(y)).join(), `A to Z ${names}`);
        await page.waitForTimeout(400);
        await shot(page, `A2-${scheme}`);
        const who = names.includes('Vic') ? 'Vic' : names[2];
        await rows.filter({ hasText: who }).first().click();
        await page.waitForFunction(() => !document.querySelector('.history .spinner'));
        await page.waitForTimeout(500);
        assert((await btn.innerText()).trim().endsWith(who), 'button names the player');
        const lines = await page.locator('.activity-list li .a-text').allInnerTexts();
        assert(lines.length > 0 && lines.every((l) => l.includes(who)), `${who}: ${before} before, got ${JSON.stringify(lines.slice(0, 8))}`);
        await shot(page, `A3-${scheme}`);
        await page.locator('[data-history-games]').click();
        await page.getByRole('button', { name: 'Activity', exact: true }).click();
        assert((await btn.innerText()).trim().endsWith('Everyone'), 'back to Everyone');
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      });
      await check(`B ${scheme}: Skills is one list by games played`, async () => {
        const { page, ctx, errors } = await history(scheme);
        await page.locator('[data-history-skills]').click();
        await page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
        await page.waitForTimeout(400);
        assert((await page.locator('[data-skills-nohistory]').count()) === 0, 'the bar is gone');
        const gps = (await page.locator('[data-skills-gp]').allInnerTexts()).map(Number);
        assert(gps.length > 2 && gps.join() === [...gps].sort((x, y) => y - x).join(), `GP ${gps}`);
        await page.locator('[data-skills-levels]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await shot(page, `B-${scheme}`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      });
    }

    await b.call('PUT', '/api/admin/game-day-card-switch', { on: true });
    await b.call('PUT', '/api/admin/guest-spot-switch', { on: true });
    await b.stage('zip172_start');
    const EIGHT = '00000172-0000-4000-8000-000000000001';
    const player = async (who, scheme, percent) => {
      const p = await b.playerPage(who, { width: 393, scheme, dsf: 2 });
      if (percent) await p.page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
      await p.page.waitForTimeout(400);
      return p;
    };
    const group = await (await b.phone('Vic')).group();
    const vic = group.players.find((x) => x.name === 'Vic');
    await b.call('POST', `/api/admin/sessions/${EIGHT}/guest`, { playerId: vic.id, name: 'Sam' }).catch((e) => console.log(`        guest: ${e.message}`));

    for (const scheme of ['light', 'dark']) {
      await check(`C ${scheme}: a wrapped "+ guest" lines up with the names`, async () => {
        const p = await player('Vic', scheme);
        const line = p.page.locator(`#row-${EIGHT} .names-line`).first();
        await line.waitFor({ timeout: 10000 });
        assert((await line.locator('.guest-plus').count()) === 1, `no guest on the line: ${await line.innerText()}`);
        const r = await line.evaluate((el) => {
          const plus = el.querySelector('.guest-plus');
          const first = plus.previousSibling;
          // The text of the name right before the "+": grown letter by letter so the "+" lands on every spot across the line.
          let node = first;
          while (node && !(node.nodeType === 1 && node.classList.contains('nm-pair'))) node = node.previousSibling;
          if (!node) node = plus.parentElement.querySelector('.nm-pair');
          const target = node.querySelector('strong') ?? node;
          const was = target.textContent;
          const box = plus.parentElement.getBoundingClientRect();
          let wraps = 0;
          const bad = [];
          let prevTop = null;
          for (let n = 0; n <= 60; n++) {
            target.textContent = was + 'n'.repeat(n);
            const pr = plus.getClientRects()[0];
            const nr = node.getClientRects()[node.getClientRects().length - 1];
            const wrapped = pr.top > nr.top + 4;
            if (wrapped) {
              wraps++;
              if (Math.abs(pr.left - box.left) > 1) bad.push([n, pr.left - box.left]);
            }
          }
          target.textContent = was;
          return { wraps, bad };
        });
        assert(r.wraps > 0, 'the "+" never wrapped in this test');
        assert(r.bad.length === 0, `indented: ${JSON.stringify(r.bad.slice(0, 5))}`);
        await p.page.locator(`#row-${EIGHT}`).screenshot({ path: path.join(SHOTS, `C-${scheme}.png`) });
        assert(!p.errors.length, p.errors.join(' | '));
        await p.ctx.close();
      });
      for (const percent of [100, 150]) {
        await check(`D ${scheme} ${percent}%: Drop out circle 26 px, 44 px tap area`, async () => {
          const p = await player('Vic', scheme, percent === 100 ? 0 : percent);
          const btn = p.page.locator('.xb-btn').first();
          await btn.waitFor({ timeout: 10000 });
          await btn.scrollIntoViewIfNeeded();
          const m = await btn.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = (dx, dy) => document.elementFromPoint(cx + dx, cy + dy)?.closest('.xb-btn') === el;
            let left = 0, right = 0, up = 0, down = 0;
            while (left < 30 && hit(-left - 0.5, 0)) left += 0.5;
            while (right < 30 && hit(right + 0.5, 0)) right += 0.5;
            while (up < 30 && hit(0, -up - 0.5)) up += 0.5;
            while (down < 30 && hit(0, down + 0.5)) down += 0.5;
            return { w: r.width, h: r.height, tapW: left + right, tapH: up + down };
          });
          console.log(`        ${JSON.stringify(m)}`);
          assert(m.w === 26 && m.h === 26, `circle ${m.w} x ${m.h}`);
          assert(m.tapW >= 43 && m.tapH >= 43, `tap ${m.tapW} x ${m.tapH}`);
          await btn.locator('xpath=ancestor::li[1]').screenshot({ path: path.join(SHOTS, `D-${scheme}-${percent}.png`) }).catch(() => shot(p.page, `D-${scheme}-${percent}`));
          assert(!p.errors.length, p.errors.join(' | '));
          await p.ctx.close();
        });
      }
    }
    await b.call('PUT', '/api/admin/totals-refresh-switch', { on: true });
    await check('E Money > Totals: per court and Running total', async () => {
      const { page, ctx, errors } = await b.adminHome({ width: 393, dsf: 2, height: 1400 });
      await page.locator('.tabbar button', { hasText: 'Money' }).click();
      await page.locator('.mrw-seg button', { hasText: 'Totals' }).click();
      await page.locator('[data-card="so-far"]').waitFor({ timeout: 10000 });
      await page.locator('[data-fold="running-total"] button').click();
      await page.locator('[data-running-rows]').waitFor({ timeout: 10000 });
      await shot(page, 'E-money');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });
  } finally {
    await b.close?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
