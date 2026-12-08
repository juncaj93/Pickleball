/* Zip 137 (🎾137.walkthrough): browser checks on a LOCAL copy (the preview's calm world, fixed clock Tue Dec 8, 5:00 PM Eastern).
 *
 *   node e2e/zip137.cjs                  (ZIP137_ONLY=A,B runs some)
 *
 *   A   The Tournament test page: a note, then ONLY the 12 numbered walkthrough stages, in order (5 to 10 word labels), nothing older before the
 *       "All tests" link; the link brings the older stages back (the format switch with them). 420 and 390, light and dark, no side scroll,
 *       every button 44 px or taller.
 *   B   Every stage by its button on the page: "ready" toast, the screen the line promises (night card, standings, End card, History).
 *   C   Stage 2 as players: Vic sees Lock in with the early price struck and "Save $2", Parker is locked in.
 *   D   Stage 7 and 8: the Standings sheet follows the rule and says so (Zip 139: PPG rows, one rule sentence).
 *   E   Stage 9: as Vic, no Standings card, the hidden-standings line. Stage 10: as Vic, the reveal moment; stage 12: History > Tournaments.
 *   F   Every stage in light and dark at 420: no page error, no side scroll on the organizer's Home (pictures in .data/zip137-shots).
 * Screenshots: .data/zip137-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip137-shots');
const ONLY = process.env.ZIP137_ONLY || '';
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
const STAGE = (n) => `zip137_s${String(n).padStart(2, '0')}`;

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5537;
  const NOW = Date.parse('2026-12-08T22:00:00.000Z');
  const b = await boot({ name: 'zip137', port, seedIso: '2026-12-08T14:00:00.000Z', nowMs: NOW });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  /** Admin Home with the Tournament test sheet open. */
  const testPage = async (opts) => {
    const a = await b.adminHome({ height: 1700, ...opts });
    await a.page.locator('[data-tm-test-row="home"]').click();
    await a.page.locator('[data-tm-test-current]').waitFor({ timeout: 10000 });
    return a;
  };
  try {
    await check('A the page: a note and the 12 numbered stages; older ones behind All tests', async () => {
      for (const width of [420, 390]) {
        for (const scheme of ['light', 'dark']) {
          const a = await testPage({ width, scheme });
          const ids = await a.page.locator('[data-tm-test-current] [data-tm-stage]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tm-stage')));
          assert(ids.join() === Array.from({ length: 12 }, (_, i) => STAGE(i + 1)).join(), `the 12 in order: ${ids}`);
          assert((await a.page.locator('[data-tm-stage]').count()) === 12, 'no older stage before the link');
          const labels = (await a.page.locator('[data-tm-test-current] [data-tm-stage]').allInnerTexts()).map(flat);
          labels.forEach((l, i) => {
            assert(l.startsWith(`${i + 1}. `), `numbered: ${l}`);
            const words = l.replace(/^\d+\.\s*/, '').split(/\s+/).length;
            assert(words >= 5 && words <= 10, `label length ${words}: ${l}`);
          });
          assert(/Americano walkthrough/.test(flat(await a.page.locator('[data-tm137-note]').innerText())), 'the note');
          assert((await a.page.locator('[data-tm-test-fmt]').count()) === 0, 'format switch hidden until All tests');
          const heights = await a.page.locator('[data-tm-stage]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
          assert(heights.every((h) => h >= 44), `button heights ${heights}`);
          await b.noWider(a.page, `test page ${width} ${scheme}`);
          await shot(a.page, `A-menu-${width}-${scheme}`);
          await a.page.locator('[data-tm-test-all-link]').click();
          assert((await a.page.locator('[data-tm-test-all] [data-tm-stage]').count()) > 50, 'the older stages');
          assert((await a.page.locator('[data-tm-test-fmt]').count()) === 2, 'the format switch with them');
          const older = (await a.page.locator('[data-tm-test-all] [data-tm-stage]').allInnerTexts()).map(flat);
          assert(older.every((l) => !/^\d+\. /.test(l)), `older stages keep their own labels: ${older.slice(0, 3)}`);
          assert(!a.errors.length, a.errors.join('; '));
          await a.ctx.close();
        }
      }
    });

    await check('B every stage by its button: ready, and the screen it promises', async () => {
      const a = await testPage({ width: 420 });
      for (let n = 1; n <= 12; n++) {
        const btn = a.page.locator(`[data-tm-stage="${STAGE(n)}"]`);
        const label = flat(await btn.innerText()).replace(/^\d+\.\s*/, '');
        await btn.click();
        await a.page.getByText(`${label}: ready`).first().waitFor({ timeout: 15000 });
        await a.page.waitForTimeout(300);
        const now = flat(await a.page.locator('[data-tm-test-now]').innerText());
        if (n === 1) assert(/^no tournament$/i.test(now), `1: ${now}`);
        else if (n === 10 || n === 12) assert(/americano|no tournament/i.test(now), `${n}: ${now}`);
        else assert(/americano/i.test(now), `${n}: ${now}`);
        if (n === 11) assert(/1st: Vic/.test(flat(await a.page.locator(`[data-who137]`).innerText())), 'who is first');
        await a.page.waitForTimeout(400);
      }
      assert(!a.errors.length, a.errors.join('; '));
      await a.ctx.close();
    });

    await check('C stage 2 as players: Lock in with the early price struck, Save $2; Parker locked in', async () => {
      await b.stage(STAGE(2));
      const v = await b.pickedPage('Vic', { width: 420 });
      const t = flat(await v.page.locator('main, #root').first().innerText());
      assert(/Lock in\s*·\s*\$20\s*\$18/.test(t), `Vic: ${t.slice(0, 300)}`);
      assert(/Save \$2 for \d+ more days/.test(t), 'Save $2');
      // Zip 139 (Alex): Americano picked on Create: no TBD, the ticket names the style.
      assert(!/style TBD/i.test(t) && /Format: Americano/.test(t), `no TBD: ${t.slice(0, 300)}`);
      await shot(v.page, 'C-vic-signup');
      await v.ctx.close();
      const p = await b.pickedPage('Parker', { width: 420 });
      assert(/Locked in/.test(flat(await p.page.locator('main, #root').first().innerText())), 'Parker locked in');
      await p.ctx.close();
      const a = await b.adminHome({ width: 420 });
      const home = flat(await a.page.locator('main, #root').first().innerText());
      assert(/Americano Classic/.test(home) && /3 unpaid/.test(home) && /5 of 8 locked in/.test(home), home.slice(0, 400));
      await shot(a.page, 'C-admin-signup');
      await a.ctx.close();
    });

    const openStandings = async (width = 420, scheme = 'light') => {
      const a = await b.adminHome({ width, scheme, height: 1500 });
      await a.page.locator('[data-nc-standings]').first().click();
      await a.page.locator('[data-sl]').first().waitFor({ timeout: 10000 });
      return a;
    };
    await check('D stage 7 and 8: the Standings sheet follows the new rule', async () => {
      await b.stage(STAGE(7));
      let a = await openStandings();
      let t = flat(await a.page.locator('[data-sl]').first().evaluate((el) => (el.closest('[role=dialog], .sheet') || el.parentElement).innerText));
      // Zip 139: the night plans 5 even rounds, so stage 7 is after Round 4; every row shows PPG (no record), one rule sentence.
      assert(/After Round 4/.test(t) && /Ranked by points per game\. Tiebreakers: point differential, then win percentage\./.test(t), t.slice(0, 300));
      assert((await a.page.locator('[data-sl] [data-sl-ppg]').count()) === 10 && !/\b\d-\d\b/.test(t), `PPG rows, no record: ${t.slice(0, 300)}`);
      await shot(a.page, 'D-stage7');
      await a.ctx.close();
      await b.stage(STAGE(8));
      a = await openStandings();
      t = flat(await a.page.locator('[data-sl]').first().evaluate((el) => (el.closest('[role=dialog], .sheet') || el.parentElement).innerText));
      assert(/After Round 3/.test(t) && /Ranked by points per game\. Tiebreakers: point differential, then win percentage\./.test(t) && /PPG/.test(t), t.slice(0, 300));
      await shot(a.page, 'D-stage8');
      await a.ctx.close();
    });

    await check('E stages 9, 10, 12: hidden standings, the reveal moment, History', async () => {
      await b.stage(STAGE(9));
      let v = await b.pickedPage('Vic', { width: 420 });
      let t = flat(await v.page.locator('main, #root').first().innerText());
      assert(/Standings will be revealed at the end of the night\./.test(t) && !/YOUR ROUNDS[\s\S]*Final standings/.test(t), 'hidden');
      await v.ctx.close();
      await b.stage(STAGE(10));
      v = await b.pickedPage('Vic', { width: 420 });
      await shot(v.page, 'E-reveal-vic');
      assert(!v.errors.length, v.errors.join('; '));
      await v.ctx.close();
      await b.stage(STAGE(12));
      const a = await b.adminHome({ width: 420, height: 1500 });
      await a.page.getByRole('button', { name: /History/ }).first().click();
      await a.page.waitForTimeout(800);
      const tab = a.page.getByRole('button', { name: /Tournaments/ }).first();
      if (await tab.count()) await tab.click();
      await a.page.waitForTimeout(800);
      await a.page.getByText('Americano Classic').first().click();
      await a.page.waitForTimeout(1200);
      t = flat(await a.page.locator('main, #root, [role=dialog]').last().innerText());
      assert(/Ranked by points per game/.test(t) && /PPG/.test(t), `the ranking note: ${t.slice(0, 400)}`);
      await shot(a.page, 'E-history');
      assert(!a.errors.length, a.errors.join('; '));
      await a.ctx.close();
    });

    await check('G stages 5 and 6: the green Ahead of time offer adds Round 6 (with the games line); the Time check offers play to 7 from Round 4', async () => {
      await b.stage(STAGE(5));
      let a = await b.adminHome({ width: 420, height: 1500 });
      const home = flat(await a.page.locator('main, #root').first().innerText());
      assert(/Ahead of time/.test(home) && /Add a round/.test(home), home.slice(0, 500));
      await a.page.getByRole('button', { name: 'Add a round' }).first().click();
      // Zip 139: 5 even rounds, so a 6th makes games uneven: the confirm says so first.
      assert(flat(await a.page.locator('[data-nc-bonus-games]').innerText()) === 'Some players will play one game more.', 'the games line');
      await a.page.getByRole('button', { name: /^Yes/ }).first().click();
      await a.page.getByText('RD6').first().waitFor({ timeout: 10000 });
      await shot(a.page, 'G-stage5-added');
      await a.ctx.close();
      await b.stage(STAGE(6));
      a = await b.adminHome({ width: 420, height: 1500 });
      const t = flat(await a.page.locator('main, #root').first().innerText());
      assert(/Running about \d+ minutes behind\. From Round 4 on, play to 7/.test(t), t.slice(0, 400));
      await shot(a.page, 'G-stage6');
      await a.ctx.close();
    });

    await check('F every stage: no page error and no side scroll on the organizer Home, light and dark at 420', async () => {
      for (let n = 1; n <= 12; n++) {
        await b.stage(STAGE(n));
        for (const scheme of ['light', 'dark']) {
          const a = await b.adminHome({ width: 420, scheme, height: 1500 });
          await b.noWider(a.page, `${STAGE(n)} ${scheme}`);
          if (scheme === 'light' || n === 11) await shot(a.page, `F-${STAGE(n)}-${scheme}`);
          assert(!a.errors.length, `${STAGE(n)}: ${a.errors.join('; ')}`);
          await a.ctx.close();
        }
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
