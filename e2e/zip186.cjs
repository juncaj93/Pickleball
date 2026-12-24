/* Zip 186 (🎾186.venmo) in a real browser, on the preview's "186" steps (the money rules themselves: tests/zip186-venmo.test.ts).
 *
 *   node e2e/zip186.cjs      (pictures go to .data/zip186-shots; also run by npm run test:e2e -- zip186)
 *
 *   A  Settings > Venmo: two rows, newest on top, one shape, tinted once per phone. Closed until tapped, tapped again closes.
 *   B  Not marked: Apply to a game, the list, Someone else, Who is it for?, Apply: green in Settings, gone from Home. Ignore and Undo ignore.
 *   C  A likely one opens by itself, in Settings and on Home. A stranger's third: Always ignore Dana.
 *   D  Paid: Change game, Not pickleball with its question, Keep it, Yes, remove. Two games in one payment.
 *   E  Random money: no card on Home, Ignored in Settings, Apply to a game still there.
 *   F  Settings: one card, nothing on the right, Backup then Feature switches last, Advanced as one box, newest switch first.
 *   G  320 px and large text: nothing is cut off or wider than the screen. The read-only PIN has no Venmo card.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
process.env.ORGANIZER_READONLY_PIN = '864209';
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip186-shots');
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

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip186', port: Number(process.env.E2E_PORT) || 5486, seedIso: '2026-12-22T14:00:00.000Z', nowMs: Date.parse('2026-12-22T20:00:00.000Z') });
  const same = (got, want) => assert(JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  const settings = async (page) => {
    await page.locator('.tab-bar button, nav button').filter({ hasText: 'Settings' }).first().click();
    await page.locator('[data-venmo-list="ready"]').waitFor({ timeout: 10000 });
  };
  const home = (page) => page.locator('.tab-bar button, nav button').filter({ hasText: 'Home' }).first().click();
  const row = (page, name) => page.locator('[data-venmo-row]').filter({ hasText: name });
  const open = (page, name) => row(page, name).locator('.vp-line-btn').click();
  const btn = (loc, tag) => loc.locator(`[data-vp="${tag}"]`).first();
  const words = async (loc) => flat(await loc.innerText());
  const state = (page, name, s) => page.locator(`[data-venmo-row="${s}"]`).filter({ hasText: name }).waitFor({ timeout: 10000 });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const start = async (step, opts = {}) => {
    await b.stage(`zip186_${step}`);
    return b.adminHome({ width: 390, dsf: 2, height: 900, ...opts });
  };
  const paidOf = async (name) => {
    const d = await b.call('GET', '/api/admin/dashboard');
    return d.sessions.filter((s) => s.id.startsWith('00000133')).sort((x, y) => x.startsAt.localeCompare(y.startsAt)).map((s) => s.roster.find((r) => r.name === name)?.paymentStatus ?? '-');
  };
  try {
    await check('A two rows, newest on top, one shape; tinted once; closed until tapped', async () => {
      const { page, ctx, errors } = await start('v1');
      await settings(page);
      const rows = page.locator('[data-venmo-row]');
      same([await words(rows.nth(0)), await words(rows.nth(1))], ['Parker Fake Wed, Dec 23 game $14 Today', 'Vic Fake Not marked · note not readable $14 Dec 21']);
      const h = await rows.evaluateAll((list) => list.map((x) => Math.round(x.getBoundingClientRect().height)));
      assert(Math.abs(h[0] - h[1]) <= 1, `heights ${h}`);
      assert((await page.locator('[data-new]').count()) === 2, 'both are new');
      assert((await page.locator('[data-vp-step]').count()) === 0, 'closed');
      await shot(page, 'A-new');
      await home(page);
      await settings(page);
      assert((await page.locator('[data-new]').count()) === 0, 'seen now');
      await open(page, 'Vic Fake');
      await btn(row(page, 'Vic Fake'), 'pick').waitFor();
      // Two taps in a moment are one (the site's own double tap guard).
      await page.waitForTimeout(900);
      await open(page, 'Vic Fake');
      await page.locator('[data-vp-step]').waitFor({ state: 'detached', timeout: 3000 });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    for (const scheme of ['light', 'dark'])
      await check(`B ${scheme}: Apply to a game, Someone else, Back, Cancel, Apply; Home follows`, async () => {
        const { page, ctx, errors } = await start('v1', { scheme });
        const card = page.locator('[data-venmo-card]');
        await btn(card, 'pick').waitFor();
        assert(/^Vic Fake sent \$14 Dec 21 · note not readable Apply to a game Ignore$/.test(await words(card)), await words(card));
        await btn(card, 'pick').click();
        same(await card.locator('[data-vp-game]').evaluateAll((l) => l.map((x) => x.dataset.vpGame)), ['Wed, Dec 23', 'Fri, Dec 25']);
        await shot(page, `B-home-list-${scheme}`);
        await settings(page);
        const vic = row(page, 'Vic Fake');
        await open(page, 'Vic Fake');
        await shot(page, `B-open-${scheme}`);
        await btn(vic, 'pick').click();
        await shot(page, `B-list-${scheme}`);
        assert(/Wed, Dec 23 Vic owes \$14 Apply Fri, Dec 25 Vic owes \$14 Apply Someone else Cancel$/.test(await words(vic)), await words(vic));
        await btn(vic, 'someone').click();
        assert(/Who is it for\? .*Back Cancel$/.test(await words(vic)) && !/Vic(?! Fake)/.test((await words(vic)).split('Who is it for?')[1]), await words(vic));
        await shot(page, `B-who-${scheme}`);
        await btn(vic, 'person').click();
        assert(/owes \$14 Apply Someone else Cancel$/.test(await words(vic)), await words(vic));
        await btn(vic, 'someone').click();
        await btn(vic, 'back').click();
        await btn(vic, 'cancel').click();
        await btn(vic, 'pick').click();
        await vic.locator('[data-vp-game="Fri, Dec 25"] [data-vp="apply"]').click();
        await state(page, 'Vic Fake', 'paid');
        await page.waitForTimeout(700);
        assert((await words(row(page, 'Vic Fake'))) === 'Vic Fake Fri, Dec 25 game $14 Dec 21', await words(row(page, 'Vic Fake')));
        await shot(page, `B-applied-${scheme}`);
        same(await paidOf('Vic'), ['unpaid', 'paid', '-']);
        await home(page);
        assert((await card.count()) === 0, 'the Home card is gone');
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      });
    await check('B Ignore on Home, Undo ignore in Settings, the card is back', async () => {
      const { page, ctx } = await start('v1');
      await btn(page.locator('[data-venmo-card]'), 'ignore').click();
      await page.locator('[data-venmo-card]').waitFor({ state: 'detached' });
      await settings(page);
      await state(page, 'Vic Fake', 'ignored');
      await open(page, 'Vic Fake');
      assert((await words(row(page, 'Vic Fake'))) === 'Vic Fake Ignored $14 Dec 21 Undo ignore', await words(row(page, 'Vic Fake')));
      await shot(page, 'B-ignored');
      await btn(row(page, 'Vic Fake'), 'undo-ignore').click();
      await state(page, 'Vic Fake', 'open');
      await home(page);
      await page.locator('[data-venmo-card]').waitFor({ timeout: 10000 });
      await ctx.close();
    });

    await check('C a likely one opens by itself, in both places; Another game', async () => {
      const { page, ctx } = await start('v2');
      const card = page.locator('[data-venmo-card]').filter({ hasText: 'Rowan Fake' });
      await btn(card, 'apply').waitFor();
      assert(/Wed, Dec 23 Rowan owes \$14 Apply Another game Ignore$/.test(await words(card)), await words(card));
      await settings(page);
      const rowan = row(page, 'Rowan Fake');
      assert(/Wed, Dec 23 Rowan owes \$14 Apply Another game Ignore$/.test(await words(rowan)), await words(rowan));
      await shot(page, 'C-likely');
      await btn(rowan, 'another').click();
      await btn(rowan, 'someone').waitFor();
      await btn(rowan, 'cancel').click();
      await btn(rowan, 'apply').click();
      await state(page, 'Rowan Fake', 'paid');
      await page.waitForTimeout(500);
      same(await paidOf('Rowan'), ['paid', 'paid', 'paid']);
      await ctx.close();
    });
    await check('C a stranger’s third: Always ignore Dana, then Apply and Undo ignore', async () => {
      const { page, ctx } = await start('v3');
      await settings(page);
      const dana = row(page, 'Dana Fake');
      await open(page, 'Dana Fake');
      assert(/^Dana Fake Not marked · not a player \$20 Today Apply to a game Ignore Always ignore Dana$/.test(await words(dana)), await words(dana));
      await shot(page, 'C-always');
      await btn(dana, 'pick').click();
      assert(/Nobody owes \$20/.test(await words(dana)), await words(dana));
      await btn(dana, 'cancel').click();
      await btn(dana, 'always').click();
      await state(page, 'Dana Fake', 'ignored');
      await home(page);
      assert((await page.locator('[data-venmo-card]').filter({ hasText: 'Dana Fake' }).count()) === 0, 'no card');
      await ctx.close();
    });

    await check('D Not pickleball: the question, Keep it, Yes, remove', async () => {
      const { page, ctx } = await start('v1');
      await settings(page);
      const p = row(page, 'Parker Fake');
      await open(page, 'Parker Fake');
      assert(/Change game Not pickleball$/.test(await words(p)), await words(p));
      await page.waitForFunction(() => !document.querySelector('[data-vp="not-pickleball"]')?.disabled);
      await shot(page, 'D-paid');
      await btn(p, 'not-pickleball').click();
      assert(/Parker will owe \$14 for Dec 23 again\. Yes, remove Keep it$/.test(await words(p)), await words(p));
      await shot(page, 'D-confirm');
      await btn(p, 'keep').click();
      same(await paidOf('Parker'), ['paid', 'unpaid', 'unpaid']);
      await btn(p, 'not-pickleball').click();
      await btn(p, 'yes-remove').click();
      await state(page, 'Parker Fake', 'ignored');
      await page.waitForTimeout(500);
      same(await paidOf('Parker'), ['unpaid', 'unpaid', 'unpaid']);
      await ctx.close();
    });
    await check('D Change game', async () => {
      const { page, ctx } = await start('v1');
      await settings(page);
      const p = row(page, 'Parker Fake');
      await open(page, 'Parker Fake');
      await page.waitForFunction(() => !document.querySelector('[data-vp="change"]')?.disabled);
      await btn(p, 'change').click();
      same(await p.locator('[data-vp-game]').evaluateAll((l) => l.map((x) => x.dataset.vpGame)), ['Fri, Dec 25', 'Sun, Dec 27']);
      await shot(page, 'D-change');
      await p.locator('[data-vp-game="Sun, Dec 27"] [data-vp="apply"]').click();
      await page.locator('[data-venmo-row]').filter({ hasText: 'Sun, Dec 27 game' }).waitFor();
      await page.waitForTimeout(700);
      same(await paidOf('Parker'), ['unpaid', 'unpaid', 'paid']);
      await ctx.close();
    });
    await check('D two games in one payment: both shown, both come off', async () => {
      const { page, ctx } = await start('v4');
      await settings(page);
      const p = row(page, 'Parker Fake');
      assert((await words(p)) === 'Parker Fake 2 games $28 Today', await words(p));
      await open(page, 'Parker Fake');
      await page.waitForFunction(() => !document.querySelector('[data-vp="not-pickleball"]')?.disabled);
      assert(/Wed, Dec 23 · Fri, Dec 25 Change game Not pickleball$/.test(await words(p)), await words(p));
      await shot(page, 'D-two');
      await btn(p, 'not-pickleball').click();
      assert(/Parker will owe \$28 for Dec 23 and Dec 25 again\./.test(await words(p)), await words(p));
      await btn(p, 'yes-remove').click();
      await state(page, 'Parker Fake', 'ignored');
      await page.waitForTimeout(500);
      same(await paidOf('Parker'), ['unpaid', 'unpaid', 'paid']);
      await ctx.close();
    });
    for (const [scheme, where] of [['light', 'Settings'], ['dark', 'Home']])
      await check(`D ${scheme}: Not pickleball, Undo ignore, then one Apply for both games, on ${where}`, async () => {
        const { page, ctx } = await start('v4', { scheme });
        await settings(page);
        const p = row(page, 'Parker Fake');
        const loaded = (tag) => page.waitForFunction((t) => document.querySelector(`[data-vp="${t}"]`)?.disabled === false, tag);
        const off = async () => {
          await loaded('not-pickleball');
          await btn(p, 'not-pickleball').click();
          await btn(p, 'yes-remove').click();
          await state(page, 'Parker Fake', 'ignored');
          await page.waitForTimeout(900);
        };
        await open(page, 'Parker Fake');
        await off();
        await open(page, 'Parker Fake');
        await btn(p, 'undo-ignore').click();
        await p.locator('[data-vp-game]').waitFor();
        await page.waitForTimeout(900);
        // It opens by itself: the only two games Parker owes.
        assert(/^Parker Fake Not marked · .* \$28 Today Wed, Dec 23 \+ Fri, Dec 25 Parker owes \$28 Apply Another game Ignore$/.test(await words(p)), await words(p));
        await shot(page, `D-pair-settings-${scheme}`);
        let place = p;
        if (where === 'Home') {
          await home(page);
          place = page.locator('[data-venmo-card]').filter({ hasText: 'Parker Fake' });
          await place.locator('[data-vp-game]').waitFor();
          assert(/Wed, Dec 23 \+ Fri, Dec 25 Parker owes \$28 Apply Another game Ignore$/.test(await words(place)), await words(place));
          await shot(page, `D-pair-home-${scheme}`);
        }
        await btn(place, 'apply').click();
        await page.waitForTimeout(1200);
        same(await paidOf('Parker'), ['paid', 'paid', 'paid']);
        if (where === 'Home') {
          assert((await place.count()) === 0, 'the Home card is gone');
          await settings(page);
        }
        await state(page, 'Parker Fake', 'paid');
        assert((await words(p)) === 'Parker Fake 2 games $28 Today', await words(p));
        await open(page, 'Parker Fake');
        await off();
        same(await paidOf('Parker'), ['unpaid', 'unpaid', 'paid']);
        await ctx.close();
      });
    await check('D three $14 games and $28: each pair with its own Apply; Someone else’s two games; Change game to another pair', async () => {
      const { page, ctx } = await start('v6');
      const card = page.locator('[data-venmo-card]').filter({ hasText: 'Parker Fake' });
      const list = (l) => l.locator('[data-vp-game]').evaluateAll((x) => x.map((y) => y.dataset.vpGame));
      const all = ['Wed, Dec 23 + Fri, Dec 25', 'Wed, Dec 23 + Sun, Dec 27', 'Fri, Dec 25 + Sun, Dec 27'];
      await btn(card, 'pick').click();
      same(await list(card), all);
      await shot(page, 'D-pairs-home');
      await settings(page);
      const p = row(page, 'Parker Fake');
      assert(/^Parker Fake Not marked · .* \$28 Today$/.test(await words(p)), `closed: ${await words(p)}`);
      await open(page, 'Parker Fake');
      await btn(p, 'pick').click();
      same(await list(p), all);
      await shot(page, 'D-pairs-settings');
      await btn(p, 'someone').click();
      await p.locator('[data-vp="person"]').filter({ hasText: 'Vic' }).click();
      same(await list(p), [all[0]]);
      assert(/Vic owes \$28/.test(await words(p)), await words(p));
      await btn(p, 'someone').click();
      await btn(p, 'back').click();
      await p.locator(`[data-vp-game="${all[1]}"] [data-vp="apply"]`).click();
      await state(page, 'Parker Fake', 'paid');
      await page.waitForTimeout(1200);
      same(await paidOf('Parker'), ['paid', 'unpaid', 'paid']);
      await open(page, 'Parker Fake');
      await page.waitForFunction(() => document.querySelector('[data-vp="change"]')?.disabled === false);
      await btn(p, 'change').click();
      same(await list(p), [all[0], all[2]]);
      await p.locator(`[data-vp-game="${all[2]}"] [data-vp="apply"]`).click();
      await state(page, 'Parker Fake', 'paid');
      await page.waitForTimeout(1500);
      same(await paidOf('Parker'), ['unpaid', 'paid', 'paid']);
      assert((await words(p)) === 'Parker Fake 2 games $28 Today', await words(p));
      // The longest words, on the narrowest phone, with large text.
      await page.setViewportSize({ width: 320, height: 900 });
      await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
      await open(page, 'Parker Fake');
      await page.waitForFunction(() => document.querySelector('[data-vp="change"]')?.disabled === false);
      await btn(p, 'change').click();
      await b.noWider(page, 'pairs at 320');
      await shot(page, 'D-pairs-320-big');
      await ctx.close();
    });

    await check('E random money: no card on Home, Ignored in Settings, and it can be applied', async () => {
      const { page, ctx } = await start('v5');
      same(await page.locator('[data-venmo-card]').evaluateAll((l) => l.map((x) => /Dana/.test(x.innerText))), [false]);
      await settings(page);
      const dana = row(page, 'Dana Fake');
      assert((await words(dana)) === 'Dana Fake Ignored $14 Today', await words(dana));
      await open(page, 'Dana Fake');
      assert(/Apply to a game$/.test(await words(dana)), await words(dana));
      await page.waitForFunction(() => !document.querySelector('[data-vp="pick"]')?.disabled);
      await shot(page, 'E-aside');
      await btn(dana, 'pick').click();
      await dana.locator('[data-vp="person"]').filter({ hasText: 'Rowan' }).click();
      await btn(dana, 'apply').click();
      await state(page, 'Dana Fake', 'paid');
      await page.waitForTimeout(500);
      same(await paidOf('Rowan'), ['paid', 'paid', 'paid']);
      await ctx.close();
    });

    for (const scheme of ['light', 'dark'])
      await check(`F ${scheme}: Settings is one card, Advanced one box, newest switch first`, async () => {
        const { page, ctx } = await start('v1', { scheme, height: 1300 });
        await settings(page);
        const heads = await page.locator('.set-sect > summary').evaluateAll((l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
        same(heads.filter((x) => x !== 'Access'), ['Group', 'Money', 'Schedule', 'Alerts', 'Advanced', 'Backup', 'Feature switches']);
        const cards = await page.locator('.set-sect').evaluateAll((l) => new Set(l.map((x) => x.parentElement)).size);
        assert(cards === 1, `${cards} cards`);
        await page.locator('[data-section="advanced"] > summary').click();
        await page.waitForTimeout(400);
        await shot(page, `F-advanced-${scheme}`);
        const weights = await page.locator('.set-box summary, .set-box .set-name').evaluateAll((l) => l.filter((x) => x.innerText.trim()).map((x) => [x.innerText.replace(/\s+/g, ' '), Number(getComputedStyle(x).fontWeight)]));
        assert(weights.length >= 5 && weights.every((x) => x[1] <= 500), JSON.stringify(weights));
        await page.locator('[data-section="advanced"] > summary').click();
        await page.locator('[data-section="switches"] > summary, .set-sect:last-of-type > summary').last().click();
        await page.waitForTimeout(400);
        await shot(page, `F-switches-${scheme}`);
        const names = await page.locator('.set-sect').last().locator('.set-row-wrap').evaluateAll((l) => l.map((x) => x.dataset.row).filter(Boolean));
        assert(names.indexOf('quickTourneyAll') < names.indexOf('venmoAutoPaidAll') && names.indexOf('venmoAutoPaidAll') < names.indexOf('overachieverAll') && names.indexOf('quickTourneyAll') <= 1, names.slice(0, 5).join(', '));
        await ctx.close();
      });

    await check('G 320 px, and large text: nothing cut off', async () => {
      for (const [width, big] of [[320, false], [320, true], [390, true]]) {
        const { page, ctx } = await start('v3', { width });
        if (big) await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
        await b.noWider(page, `Home ${width}`);
        await shot(page, `G-home-${width}${big ? '-big' : ''}`);
        await settings(page);
        await open(page, 'Dana Fake');
        await b.noWider(page, `Settings ${width}`);
        const cut = await page.locator('.vp-card button, .vp-card strong, .vp-card .vp-sub').evaluateAll((l) => l.filter((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0).map((x) => x.innerText));
        assert(!cut.length, `cut off at ${width}: ${cut}`);
        const small = await page.locator('.vp-card button').evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().height < 43.5).map((x) => x.innerText));
        assert(!small.length, `small to tap: ${small}`);
        await shot(page, `G-settings-${width}${big ? '-big' : ''}`);
        await ctx.close();
      }
    });
    await check('G the read-only PIN: no Venmo card, no payer anywhere', async () => {
      await b.stage('zip186_v1');
      const { page, ctx } = await b.newPage({ width: 390 });
      await ctx.request.post(`${b.BASE}/api/admin/login`, { data: { pin: '864209' }, headers: { Origin: b.BASE } });
      await page.goto(`${b.BASE}/admin`);
      await page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      assert(!/Vic Fake|Parker Fake/.test(await page.locator('body').innerText()), 'a payer is shown on Home');
      const tab = page.locator('.tab-bar button, nav button').filter({ hasText: 'Settings' }).first();
      if (await tab.count()) {
        await tab.click();
        await page.waitForTimeout(1200);
        assert((await page.locator('.vp-card').count()) === 0 && !/Vic Fake|Parker Fake/.test(await page.locator('body').innerText()), 'the Venmo card is shown');
      }
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip186: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
