/* Zip 139 (🎾139.ppg): browser checks on a LOCAL copy (the preview's calm world, fixed clock Tue Dec 8, 5:00 PM Eastern).
 *
 *   node e2e/zip139.cjs                  (ZIP139_ONLY=A,B runs some)
 *
 *   A   End card (walkthrough stage 11): every row "x.x PPG", no W-L record, no "pts" chip; a tie line ("+x.x diff") on two rows; the rule
 *       sentence "Ranked by points per game. Tiebreakers: point differential, then win percentage." 420 px, light and dark.
 *   B   The player's board after the reveal (stage 12, as Vic): the board's rows show PPG and the same tie lines, no record. Light and dark.
 *   C   History > Tournaments > Americano Classic: PPG rows, the tie lines, the rule sentence.
 *   D   Format picked on Create (stage 2): a player who is not signed up opens Sign up: no "Format you'd like" vote, no TBD on the card.
 *   E   The organizer's Standings sheet with uneven games (stage 8): PPG rows, the rule sentence, no record.
 * Screenshots: .data/zip139-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip139-shots');
const ONLY = process.env.ZIP139_ONLY || '';
const RULE = 'Ranked by points per game. Tiebreakers: point differential, then win percentage.';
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
const RECORD = /(^|\s)\d{1,2}-\d{1,2}(\s|$)/;

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5539;
  const NOW = Date.parse('2026-12-08T22:00:00.000Z');
  const b = await boot({ name: 'zip139', port, seedIso: '2026-12-08T14:00:00.000Z', nowMs: NOW });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  try {
    await check('A End card: PPG rows, a tie line on two rows, the rule sentence, light and dark', async () => {
      await b.stage('zip137_s11');
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width: 420, scheme, height: 1800 });
        const list = a.page.locator('[data-sl="end"]');
        await list.waitFor({ timeout: 15000 });
        const t = flat(await list.innerText());
        assert(t.includes(RULE), `rule: ${t.slice(0, 200)}`);
        const ppg = await list.locator('[data-sl-ppg]').count();
        const rows = await list.locator('[data-sl-row]').count();
        assert(ppg === rows && rows >= 8, `every row PPG: ${ppg} of ${rows}`);
        const ties = await list.locator('[data-sl-tie]').allInnerTexts();
        assert(ties.length >= 2 && ties.every((x) => /diff$|wins?$/.test(flat(x))), `tie lines: ${ties}`);
        const rowTexts = (await list.locator('[data-sl-row]').allInnerTexts()).map(flat);
        assert(rowTexts.every((x) => /\d+\.\d+ PPG/.test(x) && !RECORD.test(x) && !/\bpts\b/.test(x)), `no record: ${rowTexts.slice(0, 3)}`);
        await b.noWider(a.page, `End card ${scheme}`);
        await list.scrollIntoViewIfNeeded();
        await a.page.screenshot({ path: path.join(SHOTS, `A-end-${scheme}.png`), clip: await list.boundingBox().then((bx) => ({ x: 0, y: Math.max(0, bx.y - 70), width: 420, height: Math.min(1700, bx.height + 140) })) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });

    await check('B the player board after the reveal: PPG and the tie lines, light and dark', async () => {
      await b.stage('zip137_s12');
      for (const scheme of ['light', 'dark']) {
        const v = await b.pickedPage('Vic', { width: 420, scheme, height: 1600 });
        // A phone that opens after the reveal sees the final board once; else the results row's Standings opens it.
        const open = v.page.locator('[data-tc-results-open]');
        if (!(await v.page.locator('[data-tc-ppg]').count()) && (await open.count())) await open.first().click();
        await v.page.locator('[data-tc-ppg]').first().waitFor({ timeout: 40000 });
        await v.page.waitForTimeout(scheme === 'light' ? 500 : 300);
        const n = await v.page.locator('[data-tc-ppg]').count();
        assert(n >= 8, `PPG rows ${n}`);
        const ties = await v.page.locator('[data-tc-tie]').allInnerTexts();
        assert(ties.length >= 2, `tie lines ${ties}`);
        const rows = (await v.page.locator('[data-tc-result-row], [data-tc-reveal-row]').allInnerTexts()).map(flat);
        assert(rows.every((x) => !RECORD.test(x) && !/\bpts\b/.test(x)), `no record: ${rows.slice(0, 3)}`);
        await b.noWider(v.page, `board ${scheme}`);
        await shot(v.page, `B-board-${scheme}`);
        assert(!v.errors.length, v.errors.join('; '));
        await v.ctx.close();
      }
    });

    await check('C History: PPG rows, tie lines, the rule sentence', async () => {
      await b.stage('zip137_s12');
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width: 420, scheme, height: 1600 });
        await a.page.getByRole('button', { name: /History/ }).first().click();
        await a.page.waitForTimeout(800);
        const tab = a.page.getByRole('button', { name: /Tournaments/ }).first();
        if (await tab.count()) await tab.click();
        await a.page.waitForTimeout(800);
        await a.page.getByText('Americano Classic').first().click();
        const list = a.page.locator('[data-sl="history"]');
        await list.waitFor({ timeout: 15000 });
        const t = flat(await list.innerText());
        assert(t.includes(RULE), `rule: ${t.slice(0, 200)}`);
        assert((await list.locator('[data-sl-ppg]').count()) >= 8 && (await list.locator('[data-sl-tie]').count()) >= 2, 'PPG and tie lines');
        await shot(a.page, `C-history-${scheme}`);
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });

    await check('D a picked Americano: no format vote on Sign up, no TBD on the card', async () => {
      await b.stage('zip137_s02');
      const r = await b.pickedPage('Reese', { width: 420, height: 1400 });
      let t = flat(await r.page.locator('main, #root').first().innerText());
      assert(!/style TBD/i.test(t) && /Americano \(new partner every round\)/.test(t) && !/Format: Americano/.test(t), `card: ${t.slice(0, 300)}`);
      const btn = r.page.getByRole('button', { name: /^Sign up/ }).first();
      if (await btn.count()) {
        await btn.click();
        await r.page.waitForTimeout(800);
        t = flat(await r.page.locator('body').innerText());
        assert(!/Format you/.test(t), `no format vote: ${t.slice(0, 300)}`);
      }
      await shot(r.page, 'D-reese-signup');
      assert(!r.errors.length, r.errors.join('; '));
      await r.ctx.close();
    });

    await check('E Standings sheet with uneven games: PPG, the rule, no record', async () => {
      await b.stage('zip137_s08');
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width: 420, scheme, height: 1500 });
        await a.page.locator('[data-nc-standings]').first().click();
        const list = a.page.locator('[data-sl="night"]');
        await list.waitFor({ timeout: 10000 });
        const t = flat(await list.innerText());
        assert(t.includes(RULE) && /PPG/.test(t), t.slice(0, 300));
        const rowTexts = (await list.locator('[data-sl-row]').allInnerTexts()).map(flat);
        assert(rowTexts.every((x) => /\d+\.\d+ PPG/.test(x) && !RECORD.test(x)), `rows: ${rowTexts.slice(0, 3)}`);
        await shot(a.page, `E-standings-${scheme}`);
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
