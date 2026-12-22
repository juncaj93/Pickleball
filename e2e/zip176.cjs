/* Zip 176 (🎾176.players-sheets): the Players sheets cleanup in a real browser.
 *
 *   node e2e/zip176.cjs
 *
 * A  Tournament Players sheet: a level next to every name, the blue "No ticket yet" and gray "Didn't pick" bars with counts, level then A to Z,
 *    "No response"
 * B  Players sheet of a game: no fill behind a host and guest
 * C  Money > Games: the guest has a row under the player (Mark paid, Undo), counts include the guest; Remind (n) counts players (Zip 179: one line and one Request per player)
 * Each at 393 px, light and dark, plus Large Text. Screenshots: .data/zip176-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip176-shots');
const OPEN = '00000133-0000-4000-8000-000000000001';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}
const big = (page) => page.addStyleTag({ content: 'html{font-size:130% !important}body{font-size:22px !important}' });

async function tournament() {
  const NOW = Date.parse('2026-12-01T15:00:00.000Z');
  const b = await boot({ name: 'zip176t', port: 5576, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await b.setClock(NOW);
    await b.stage('zip170_card');
    for (const [scheme, large] of [['light', false], ['dark', false], ['light', true]]) {
      const tag = `${scheme}${large ? '-large' : ''}`;
      const { page, errors, ctx } = await b.adminHome({ width: 393, height: 900, scheme, dsf: 2 });
      if (large) await big(page);
      await check(`A tournament Players sheet (${tag})`, async () => {
        await page.locator('[data-tm-home-toggle]').first().waitFor({ timeout: 10000 });
        if ((await page.locator('[data-tm-home-toggle]').first().getAttribute('aria-expanded')) !== 'true') await page.locator('[data-tm-home-toggle]').first().click();
        await page.locator('[data-tm-tickets]').first().click();
        const card = page.locator('[data-tm-card="tickets"]').first();
        await card.waitFor({ timeout: 10000 });
        const rows = await card.locator('[data-tm-ticket-row]').count();
        assert((await card.locator('[data-tm-tk-lvl]').count()) === rows, 'a level on every row');
        const blue = flat(await card.locator('[data-tm-noticket-head]').innerText());
        const gray = flat(await card.locator('[data-tm-nodate-head]').innerText());
        assert(/no ticket yet \d+/i.test(blue) && /didn’t pick .+ 2/i.test(gray), `${blue} | ${gray}`);
        // Each block between two headings is level high to low, then A to Z.
        const blocks = await card.locator('.tm-tk > li').evaluateAll((lis) => {
          const out = [[]];
          for (const li of lis) {
            if (li.classList.contains('tm-tk-head')) out.push([]);
            else out[out.length - 1].push([li.querySelector('.tm-tk-name').textContent, parseFloat(li.querySelector('.tm-tk-lvl').textContent.replace('level ', ''))]);
          }
          return out;
        });
        for (const block of blocks) {
          const want = [...block].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
          assert(JSON.stringify(block) === JSON.stringify(want), `order: ${JSON.stringify(block)}`);
        }
        const tags = await card.locator('.tm-tk-tag').allInnerTexts();
        assert(tags.filter((t) => t.trim() === 'No response').length === 2 && !tags.some((t) => t.includes('No date')), tags.join(', '));
        await b.noWider(page, tag);
        await page.screenshot({ path: path.join(SHOTS, `a-tournament-${tag}.png`) });
      });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    }
  } finally {
    await b.close();
  }
}

async function games() {
  const NOW = Date.parse('2026-12-05T20:00:00.000Z');
  const b = await boot({ name: 'zip176g', port: 5577, seedIso: '2026-12-05T14:00:00.000Z', nowMs: NOW });
  const game = async () => (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.id === OPEN);
  try {
    await b.stage('zip133_org_guest');
    const host = (await game()).roster.find((r) => !r.isOrganizer && r.status === 'confirmed' && r.paymentStatus === 'paid');
    await b.call('POST', `/api/admin/sessions/${OPEN}/guest`, { playerId: host.playerId, name: 'Cam' });
    const s0 = await game();
    for (const [scheme, large] of [['light', false], ['dark', false], ['light', true]]) {
      const tag = `${scheme}${large ? '-large' : ''}`;
      const { page, errors, ctx } = await b.adminHome({ width: 393, height: 900, scheme, dsf: 2 });
      if (large) await big(page);
      await check(`B game Players sheet: no fill behind the pair (${tag})`, async () => {
        await page.locator('[data-paid-cell]').first().click();
        const pair = page.locator('.ps-card > .ps-pair').first();
        await pair.waitFor({ timeout: 10000 });
        const bg = await pair.evaluate((el) => getComputedStyle(el).backgroundColor);
        assert(bg === 'rgba(0, 0, 0, 0)', `pair background ${bg}`);
        await page.screenshot({ path: path.join(SHOTS, `b-game-players-${tag}.png`) });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      });
      await check(`C Money Games: Cam's own row under ${host.name} (${tag})`, async () => {
        await page.getByRole('button', { name: 'Money', exact: true }).or(page.getByRole('link', { name: 'Money', exact: true })).first().click();
        const card = page.locator(`.mrw-game[data-session="${OPEN}"]`);
        await card.waitFor({ timeout: 15000 });
        if ((await card.getAttribute('data-open')) !== 'yes') await card.locator('.mrw-toggle').click();
        assert(flat(await card.locator('.mrw-title').first().innerText()).includes(`${s0.paidCount} of ${s0.payableCount} paid`), 'title');
        const names = await card.locator('.mrw-row').evaluateAll((l) => l.map((e) => e.getAttribute('data-pay-row')));
        assert(names.indexOf('Cam') === names.indexOf(host.name) + 1, `rows ${names}`);
        assert(names.length === s0.payableCount, `${names.length} rows for ${s0.payableCount} people`);
        const cam = card.locator('.mrw-row[data-pay-row="Cam"]');
        assert((await cam.getAttribute('data-paid')) === 'no' && (await card.locator(`.mrw-row[data-pay-row="${host.name}"]`).getAttribute('data-paid')) === 'yes', 'host paid, guest not');
        assert(flat(await card.locator('[data-remind]').innerText()) === `Remind (${new Set(s0.roster.filter((r) => !r.isOrganizer && r.owesCents > 0).map((r) => r.playerId)).size})`, await card.locator('[data-remind]').innerText());
        await b.noWider(page, tag);
        await page.screenshot({ path: path.join(SHOTS, `c-money-${tag}.png`) });
        await card.locator('[data-remind]').click();
        await page.locator(`[data-remind-row="${host.name}"]`).waitFor({ timeout: 10000 });
        assert((await page.locator('[data-remind-row="Cam"]').count()) === 0, 'Cam has a line of his own');
        await page.screenshot({ path: path.join(SHOTS, `c-remind-${tag}.png`) });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      });
      if (tag === 'light') {
        await check('C Mark paid then Undo on Cam changes only Cam', async () => {
          const card = page.locator(`.mrw-game[data-session="${OPEN}"]`);
          const cam = card.locator('.mrw-row[data-pay-row="Cam"]');
          await cam.getByRole('button', { name: 'Mark paid' }).click();
          await cam.locator('[data-state="paid"]').waitFor({ timeout: 10000 });
          let s = await game();
          assert(s.paidCount === s0.paidCount + 1, `paid ${s.paidCount}`);
          await page.screenshot({ path: path.join(SHOTS, 'c-money-cam-paid.png') });
          await cam.getByRole('button', { name: 'Undo' }).click();
          await cam.getByRole('button', { name: 'Mark paid' }).waitFor({ timeout: 10000 });
          s = await game();
          const g = s.roster.find((r) => r.playerId === host.playerId).guest;
          assert(s.paidCount === s0.paidCount && g.hostPaid === true && g.paid === false, JSON.stringify(g));
        });
      }
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    }
  } finally {
    await b.close();
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  await tournament();
  await games();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
