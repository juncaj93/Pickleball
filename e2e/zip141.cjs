/* Zip 141 (🎾141.needs-count): the two wrong counts, in the browser, on a LOCAL copy of the preview's calm world (fixed clock: Tue Dec 8,
 * 2026, 4:05 PM Eastern, when Alex saw them). The rules are unit tested in tests/zip141-needs-count.test.ts.
 *
 *   node e2e/zip141.cjs            (pictures at 420, 390 and 320, light and dark, 2x, into .data/zip141-shots; not in git)
 *
 *   A  zip141_needs, View as Vic: the green banner at the top reads "Sat 12 PM needs 3 more" with ONE filled ball ("1 in, 3 more needed"),
 *      the same as the Saturday card under it (Alex's name, 1 ball). Never "needs 4 more" while a name is in. 420 / 390 / 320, light and dark.
 *   B  zip141_levels, View as Vic (history: 3.0, Rec 3.5), Sign up: five rows, every one a dashed empty circle ("0 players signed up"),
 *      PREVIOUS on 3.0 and RECOMMENDED on 3.5, the key "= players signed up". 420 / 390 / 320, light and dark.
 *   C  Alex signs up at 3.5 (his own phone), then Vic's Sign up: one ball on 3.5, every other level empty.
 *   E  (first) the PREVIEW'S OWN SEED (--zip140 --zip141, no stage tapped): the same banner and the same five dashed circles, and the
 *      organizer Home at 390 light and dark (calm: no red cards).
 *   D  every page: no script errors, never wider than the phone.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip141-shots');
const NOW = Date.parse('2026-12-08T21:05:00.000Z'); // Tue Dec 8, 4:05 PM Eastern
const SAT = '00000141-0000-4000-8000-000000000001';
const SIZES = [420, 390, 320];
const SCHEMES = ['light', 'dark'];
let passed = 0;
let failed = 0;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

const levelRows = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-tm-step="1"] .tm-levels [data-level]')].map((r) => {
      const balls = r.querySelector('[data-tm-balls]');
      return {
        level: r.getAttribute('data-level'),
        n: balls ? Number(balls.getAttribute('data-tm-balls')) : null,
        drawn: balls ? balls.querySelectorAll('.ball').length : null,
        dashed: !!balls?.querySelector('.tm-level-none'),
        prev: r.hasAttribute('data-tm-previous'),
        rec: r.hasAttribute('data-tm-recommended'),
        sr: balls?.querySelector('.sr-only')?.textContent ?? null,
      };
    }),
  );

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip141', port: Number(process.env.E2E_PORT) || 5541, seedIso: '2026-12-08T21:05:00.000Z', nowMs: NOW, flags: ['--zip140', '--zip141'] });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const pages = [];
  const open = async (who, opts) => {
    const p = await b.playerPage(who, opts);
    pages.push(p);
    return p;
  };
  try {
    await check('E the preview seed itself (no stage): View as Vic, "Sat 12 PM needs 3 more" with 1 ball; Sign up shows five dashed circles; organizer Home 390 light and dark', async () => {
      for (const scheme of SCHEMES) {
        const { page } = await open('Vic', { width: 390, scheme, dsf: 2 });
        const card = page.locator('[data-suggest-card]');
        await card.waitFor({ timeout: 15000 });
        const title = (await card.locator('#suggest-title').innerText()).trim();
        assert(title === 'Sat 12 PM needs 3 more', `${scheme}: banner "${title}"`);
        assert((await card.locator('.dots .ball').count()) === 1, `${scheme}: filled balls`);
        await shot(page, `E-seed-vic-390-${scheme}`);
        await page.locator('[data-tc-signup]').first().click();
        await page.locator('[data-tm-step="1"]').waitFor({ timeout: 8000 });
        await page.waitForTimeout(450);
        const rows = await levelRows(page);
        assert(rows.length === 5 && rows.every((r) => r.n === 0 && r.drawn === 0 && r.dashed), `${scheme}: ${JSON.stringify(rows)}`);
        await shot(page, `E-seed-signup-390-${scheme}`);
        const a = await b.adminHome({ width: 390, scheme, dsf: 2 });
        pages.push(a);
        await b.noWider(a.page, `E admin ${scheme}`);
        await a.page.screenshot({ path: path.join(SHOTS, `E-seed-admin-390-${scheme}.png`), fullPage: true });
      }
    });

    await check('A Saturday with only Alex, View as Vic: "Sat 12 PM needs 3 more", 1 filled ball, the same as the card; 420 / 390 / 320, light and dark', async () => {
      const made = await b.stage('zip141_needs');
      assert(made.saturday === SAT, `stage: ${JSON.stringify(made)}`);
      for (const width of SIZES) {
        for (const scheme of SCHEMES) {
          const { page } = await open('Vic', { width, scheme, dsf: 2 });
          const card = page.locator('[data-suggest-card]');
          await card.waitFor({ timeout: 15000 });
          const title = (await card.locator('#suggest-title').innerText()).trim();
          assert(title === 'Sat 12 PM needs 3 more', `${width} ${scheme}: banner "${title}"`);
          assert(!/needs 4 more/.test(await page.locator('body').innerText()), `${width} ${scheme}: "needs 4 more" somewhere`);
          const dots = card.locator('.dots');
          assert((await dots.getAttribute('aria-label')) === '1 in, 3 more needed', `${width} ${scheme}: balls say ${await dots.getAttribute('aria-label')}`);
          assert((await dots.locator('.ball').count()) === 1, `${width} ${scheme}: ${await dots.locator('.ball').count()} filled balls`);
          // The Saturday card under it: Alex in, one ball, the same count.
          const sat = page.locator(`#row-${SAT}`);
          const satText = (await sat.count()) ? await sat.innerText() : await page.locator('body').innerText();
          assert(/Alex/.test(satText), `${width} ${scheme}: no Alex on the Saturday card`);
          if (await sat.count()) {
            const label = await sat.locator('.dots').first().getAttribute('aria-label');
            assert(label === '1 in, 3 more needed', `${width} ${scheme}: card balls ${label}`);
          }
          await b.noWider(page, `A ${width} ${scheme}`);
          await shot(page, `A-banner-${width}-${scheme}`);
        }
      }
    });

    const signupSheet = async (who, width, scheme) => {
      const p = await open(who, { width, scheme, dsf: 2 });
      await p.page.locator('[data-tc-signup]').first().click();
      await p.page.locator('[data-tm-step="1"]').waitFor({ timeout: 8000 });
      await p.page.waitForTimeout(450);
      return p;
    };

    await check('B nobody signed up, View as Vic (history 3.0, Rec 3.5): five empty dashed circles, PREVIOUS and RECOMMENDED, the key; 420 / 390 / 320, light and dark', async () => {
      const made = await b.stage('zip141_levels');
      assert(made.tournament, `stage: ${JSON.stringify(made)}`);
      for (const width of SIZES) {
        for (const scheme of SCHEMES) {
          const { page } = await signupSheet('Vic', width, scheme);
          const rows = await levelRows(page);
          assert(rows.length === 5, `${rows.length} rows`);
          for (const r of rows) {
            assert(r.n === 0 && r.drawn === 0 && r.dashed, `${width} ${scheme} ${r.level}: ${JSON.stringify(r)}`);
            assert(r.sr === ', 0 players signed up', `${width} ${scheme} ${r.level}: "${r.sr}"`);
          }
          assert(rows.find((r) => r.level === '300').prev, 'no PREVIOUS on 3.0');
          assert(rows.find((r) => r.level === '350').rec, 'no RECOMMENDED on 3.5');
          assert((await page.locator('[data-tm-level-key]').innerText()).includes('= players signed up'), 'the key');
          await b.noWider(page, `B ${width} ${scheme}`);
          await shot(page, `B-levels-nobody-${width}-${scheme}`);
        }
      }
    });

    await check('C Alex signs up at 3.5: Vic sees one ball on 3.5 only (light and dark, 390)', async () => {
      const alex = await b.phone('Alex');
      const t = (await alex.group()).tournament;
      const r = await alex.post('/api/tournament/signup', { tournamentId: t.id, level: 350, dates: [t.openDates[0]] });
      assert(r.ok, `Alex sign-up: ${r.status} ${JSON.stringify(r.body)}`);
      for (const scheme of SCHEMES) {
        const { page } = await signupSheet('Vic', 390, scheme);
        const rows = await levelRows(page);
        for (const row of rows) {
          const want = row.level === '350' ? 1 : 0;
          assert(row.n === want && row.drawn === want && row.dashed === (want === 0), `${scheme} ${row.level}: ${JSON.stringify(row)}`);
        }
        await shot(page, `C-levels-alex-in-390-${scheme}`);
      }
    });

    await check('D no script errors on any page', async () => {
      const errs = pages.flatMap((p) => p.errors);
      assert(errs.length === 0, errs.join(' | '));
    });
  } finally {
    await b.close();
    console.log(`\nzip141: ${passed} passed, ${failed} failed. Pictures: ${SHOTS}`);
    process.exit(failed ? 1 : 0);
  }
})();
