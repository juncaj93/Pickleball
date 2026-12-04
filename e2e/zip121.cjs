/* Zip 121 (🎾121.courtreserve): the "121: courtreserve" stages in a real browser.
 *
 *   node e2e/zip121.cjs            (ZIP121_SHOTS=all: every width 320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 % into
 *                                   .data/zip121-shots; default: the sweep at 320, 390 and 440, screenshots at 390 / 100 % only)
 *
 * The preview's calm world on a local server, the clock on Thu Dec 3, 2026, 10:00 AM Eastern. The calendar is the stages' FAKE one (made from
 * the world's own games); the Telegrams are the preview's visible fake.
 *   A  status circles: green check, yellow hourglass, blue hourglass; no Booked words, no In or Out for him (auto-in); the open card's
 *      "8 PM · 2 hours" line; Book on the yellow game, "Opens <date>" on the blue one
 *   B  a game made from a booking: Booked, its court, Alex in
 *   C  Fix time: the usual Change time (the end moves too), then the Moved text; the card goes
 *   D  No court booked: Cancel opens the usual Cancel sheet (nothing canceled here), Keep and Remind me hide the card
 *   E  vanished, two bookings, 2 courts, still booked: each Cancel opens CourtReserve's bookings page in a new tab; Keep hides "gone"
 *   F  may run long: Got it hides it
 *   G  broken calendar: the statuses stay, one fake Telegram
 *   I  auto-in (stage 8): his row shows only his name, no In or Out anywhere; the gear has "Out, keep court"; after it, the gear has "Back in"
 *      and the court stays as it was (pictures at 420 first, light and dark)
 *   J  every game has him: the stage's line "Upcoming games: N · Games I am in: N" (also on the test page), and his own player screen shows a
 *      calendar button on every game (it shows only on a game you are in)
 *   H  the sweep: nothing wider than the screen, no script errors, every width, scheme and text size (and light and dark pictures of each card)
 * Screenshots: .data/zip121-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip121-shots');
const ALL = process.env.ZIP121_SHOTS === 'all';
const NOW = Date.parse('2026-12-03T15:00:00.000Z'); // Thu Dec 3, 10:00 AM Eastern
const BOOKINGS = 'https://mobileapp.courtreserve.com/Online/Bookings/List/13765?type=1';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (process.env.ONLY && !name.startsWith(process.env.ONLY)) return;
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
const text = (page, sel) => page.locator(sel).first().innerText().then(flat, () => '');
const count = (page, sel) => page.locator(sel).count();
const card = (page, kind) => page.locator(`[data-cr-card="${kind}"]`);

/** Open a folded game row (a tap on it), by its session id. */
async function openRow(page, id) {
  const row = page.locator(`.hv2-short[data-session="${id}"]`);
  if (await row.count()) {
    await row.click();
    await page.waitForTimeout(400);
  }
  return page.locator(`#session-${id}`);
}

async function sweep(b, name, { clips = [] } = {}) {
  const widths = ALL ? [320, 375, 390, 420, 440] : [320, 390, 440];
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      const p = await b.adminHome({ width, scheme, height: 900 });
      for (const size of ['100%', '125%', '150%']) {
        await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        await p.page.waitForTimeout(200);
        await b.noWider(p.page, `${name} at ${width} ${scheme} ${size}`);
        if (ALL || (width === 390 && size === '100%')) {
          await p.page.screenshot({ path: path.join(SHOTS, `${name}-${width}-${scheme}-${size.replace('%', '')}.png`) });
          // The cards on their own (light AND dark: rules 6 to 9 have no mockup).
          for (const c of clips) {
            const el = p.page.locator(c.sel).first();
            if (await el.count()) { await el.evaluate((n) => n.scrollIntoView({ block: "center" })); await el.screenshot({ path: path.join(SHOTS, `${name}-${c.name}-${width}-${scheme}-${size.replace('%', '')}.png`), animations: 'disabled' }); }
          }
        }
      }
      assert(!p.errors.length, `${name} at ${width} ${scheme}: script errors ${p.errors.join('; ')}`);
      await p.ctx.close();
    }
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip121', port: Number(process.env.E2E_PORT) || 5521, seedIso: '2026-12-03T14:00:00.000Z', nowMs: NOW });
  try {
    await check('A status circles, the open card line, Book and Opens', async () => {
      const r = await b.stage('zip121_icons');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      assert((await count(page, '[data-cr-status="booked"]')) >= 2, 'green checks');
      assert((await count(page, '[data-cr-status="needs"]')) === 1, 'one yellow hourglass (the one game not booked inside the window)');
      assert((await count(page, '[data-cr-status="later"]')) >= 1, 'a blue hourglass past the window');
      assert((await count(page, '.hv2-pill.sw-booked, .hv2-pill.sw-not_booked, [data-status]')) === 0, 'no Booked / Not booked words, no court switch');
      assert((await count(page, '.hv2-in, [data-inout="in"]')) === 0, 'no In pill');
      assert((await count(page, '.cr-out-tag, [data-inout="out"], [data-inout]')) === 0, 'no In or Out for him at all (auto-in)');
      // The open card: "8 PM · 2 hours" beside the tile, the circle, then the gear.
      const open = page.locator('[data-r2-card][data-cr]').first();
      const when = flat(await open.locator('.cr-when').innerText());
      assert(/^\d{1,2}(:\d{2})? (AM|PM) · \d/.test(when), `the time line: ${when}`);
      const side = open.locator('.cr-side');
      const boxes = await side.evaluate((el) => [...el.children].map((c) => [c.className, c.getBoundingClientRect().left]));
      const circleAt = boxes.findIndex(([c]) => String(c).includes('cr-circle'));
      assert(circleAt >= 0 && circleAt < boxes.length - 1, `the circle, then the gear: ${JSON.stringify(boxes)}`);
      const [cBox, gBox] = await Promise.all([side.locator('.cr-circle').boundingBox(), side.locator('.icon-round, button').last().boundingBox()]);
      assert(Math.abs(cBox.y + cBox.height / 2 - (gBox.y + gBox.height / 2)) <= 1.5, `circle centered on the gear: ${cBox.y + cBox.height / 2} vs ${gBox.y + gBox.height / 2}`);
      assert(Math.round(cBox.width) === 34 && Math.round(cBox.height) === 34, `34 px circle: ${cBox.width}x${cBox.height}`);
      // The yellow game opened: Book. The blue one opened: "Opens <date>", no Book.
      const yellow = await openRow(page, r.yellow);
      assert((await yellow.locator('[data-court-need]').count()) === 1, 'Book on the yellow game');
      const blueRow = page.locator('.hv2-short:has([data-cr-status="later"])').first();
      const blueId = await blueRow.getAttribute('data-session');
      const blue = await openRow(page, blueId);
      const opens = flat(await blue.locator('[data-cr-opens]').innerText());
      assert(/^Opens [A-Z][a-z]{2} \d{1,2}$/.test(opens), `Opens pill: ${opens}`);
      assert((await blue.locator('[data-court-need]').count()) === 0, 'no Book before booking opens');
      // The circle is read-only: not a button.
      assert((await count(page, 'button .cr-circle, button.cr-circle')) === 0, 'the circle is not a button');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('B a booking on a free day makes the game: Booked, its court, Alex in', async () => {
      const r = await b.stage('zip121_created');
      assert(r.ok && r.made.length === 1, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const g = await openRow(page, r.made[0]);
      assert((await g.locator('[data-cr-status="booked"]').count()) === 1, 'booked');
      assert(/Court 6/.test(flat(await g.innerText())), 'Court 6');
      assert(/Alex/.test(flat(await g.innerText())), 'Alex in');
      assert((await count(page, '[data-cr-would] li')) === 0, 'no Telegram for a made game');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('C Fix time: the usual Change time, then the Moved text; the card goes', async () => {
      const r = await b.stage('zip121_fixtime');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const c = card(page, 'mismatch');
      assert((await c.count()) === 1, 'the card');
      const sub = flat(await c.innerText());
      assert(/Time does not match/.test(sub) && /site says 8:00 PM, CourtReserve says 7:30 PM/.test(sub), sub);
      const puts = [];
      page.on('request', (q) => q.method() === 'PUT' && puts.push([q.url(), q.postData()]));
      await c.locator('[data-cr-action="fix_time"]').click();
      await page.locator('dialog[open]').last().waitFor({ timeout: 10000 });
      assert(puts.length === 1 && puts[0][0].endsWith(`/api/admin/sessions/${r.game}/time`), `one Change time: ${JSON.stringify(puts)}`);
      const body = JSON.parse(puts[0][1]);
      assert(Date.parse(body.endsAt) - Date.parse(body.startsAt) === 2 * 3600_000, 'the end moved with the start (2 hours)');
      assert(/moved|Moved|new time/i.test(flat(await page.locator('dialog[open]').last().innerText())), 'the Moved text sheet');
      await ctx.close();
      const again = await b.adminHome({ width: 390, height: 1400 });
      assert((await card(again.page, 'mismatch').count()) === 0, 'the card is gone once the times match');
      assert(!errors.length && !again.errors.length, [...errors, ...again.errors].join('; '));
      await again.ctx.close();
    });

    await check('D No court booked: Cancel opens the Cancel sheet, Keep and Remind me hide the card', async () => {
      for (const action of ['keep', 'remind']) {
        const r = await b.stage('zip121_nocourt');
        assert(r.ok, `stage: ${JSON.stringify(r)}`);
        const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
        const c = card(page, 'nocourt');
        assert((await c.count()) === 1, 'the card');
        const words = await c.locator('.ac-actions > *').allInnerTexts();
        assert(JSON.stringify(words.map(flat)) === JSON.stringify(['Cancel', 'Keep', 'Remind me']), `buttons: ${words}`);
        if (action === 'keep') {
          await c.locator('[data-cr-action="cancel"]').click();
          await page.locator('dialog[open]').last().waitFor({ timeout: 10000 });
          assert(/cancel/i.test(flat(await page.locator('dialog[open]').last().innerText())), 'the usual Cancel sheet');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(400);
        }
        await card(page, 'nocourt').locator(`[data-cr-action="${action}"]`).click();
        await page.waitForTimeout(1200);
        assert((await card(page, 'nocourt').count()) === 0, `${action} hides the card`);
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      }
    });

    await check('E vanished, two bookings, 2 courts, still booked: four cards, CourtReserve links, Keep hides gone', async () => {
      const r = await b.stage('zip121_alerts');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1600 });
      for (const k of ['gone', 'two', 'two_courts', 'still_booked']) assert((await card(page, k).count()) === 1, `${k} card`);
      assert(/^Court is gone for .+, 3 in/.test(await text(page, '[data-cr-card="gone"] .ac-title')), 'gone title');
      assert(/^Two bookings /.test(await text(page, '[data-cr-card="two"] .ac-title')), 'two title');
      assert((await card(page, 'two').locator('[data-cr-link]').count()) === 2, 'one Cancel per booking');
      assert(/^2 courts booked for /.test(await text(page, '[data-cr-card="two_courts"] .ac-title')), '2 courts title');
      for (const a of await page.locator('[data-cr-link]').all()) {
        assert((await a.getAttribute('href')) === BOOKINGS && (await a.getAttribute('target')) === '_blank', 'opens CourtReserve bookings in a new tab');
      }
      assert((await count(page, '[data-cr-would] li')) === 4, 'four fake Telegrams');
      await card(page, 'gone').locator('[data-cr-action="keep"]').click();
      await page.waitForTimeout(1200);
      assert((await card(page, 'gone').count()) === 0, 'Keep hides Court is gone');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('F may run long: Got it hides it', async () => {
      const r = await b.stage('zip121_long');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const c = card(page, 'long');
      assert(/may run long/.test(flat(await c.innerText())) && /court is booked until/.test(flat(await c.innerText())), 'the card');
      await c.locator('[data-cr-action="got_it"]').click();
      await page.waitForTimeout(1200);
      assert((await card(page, 'long').count()) === 0, 'Got it hides it');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('G broken calendar: statuses stay, one fake Telegram', async () => {
      const r = await b.stage('zip121_broken');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const lines = await page.locator('[data-cr-would] li').allInnerTexts();
      assert(lines.length === 1 && /can’t be read/.test(lines[0]), `one Telegram: ${lines}`);
      assert((await count(page, '[data-cr-status="booked"]')) >= 2, 'the booked games stay booked');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('J every game has him: the stage line "Upcoming games: N · Games I am in: N", and his own screen shows each game as his (badge, calendar)', async () => {
      const r = await b.stage('zip121_autoin');
      assert(r.ok && r.upcoming > 0 && r.upcoming === r.in, `upcoming ${r.upcoming} vs in ${r.in}: ${JSON.stringify(r)}`);
      assert(r.tally === `Upcoming games: ${r.upcoming} · Games I am in: ${r.in} ✓`, `the line: ${r.tally}`);
      for (const scheme of ['light', 'dark']) {
        // The test page: tapping the stage shows the line under its button.
        const a = await b.adminHome({ width: 420, scheme, height: 1100 });
        await a.page.locator('[data-tm-test-row="home"]').click();
        await a.page.locator('[data-tm-stage="zip121_autoin"]').click();
        const line = a.page.locator('[data-autoin-tally]');
        await line.waitFor({ timeout: 15000 });
        const t = flat(await line.innerText());
        assert(/^Upcoming games: (\d+) · Games I am in: \1 ✓$/.test(t), `the line on the page: ${t}`);
        await line.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await a.page.locator('[data-tm-stage="zip121_autoin"]').locator('xpath=..').screenshot({ path: path.join(SHOTS, `autoin-tally-420-${scheme}.png`) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
        // His own player screen, every game shown: each card is his (the calendar button shows only on a game you are in).
        const p = await b.playerPage('Alex', { width: 420, scheme, height: 2600 });
        const more = p.page.getByRole('button', { name: /More games/ });
        if (await more.count()) await more.first().click();
        await p.page.waitForTimeout(600);
        const cards = await p.page.locator('article[id^="row-"]:not(.off)').evaluateAll((els) =>
          // His: the green check on the date tile, and the calendar button (game day's card has Directions in its place).
          els.map((e) => [e.id, !!e.querySelector('.tile-check') && !!e.querySelector('[data-card-calendar], .cal-icon-link, [data-card-directions], [aria-label="Directions"], a[href*="maps"]'), (e.innerText || '').replace(/\s+/g, ' ').slice(0, 40)]),
        );
        await p.page.screenshot({ path: path.join(SHOTS, `autoin-player-420-${scheme}.png`), fullPage: true });
        const missing = cards.filter((c) => !c[1]);
        assert(cards.length >= 4 && missing.length === 0, `cards not shown as his (check and calendar): ${JSON.stringify(missing)} of ${cards.length}`);
        assert(!p.errors.length, p.errors.join('; '));
        await p.ctx.close();
      }
    });

    await check('I auto-in: only his name on the row, Out, keep court in the gear, then Back in; the court as it was', async () => {
      const r = await b.stage('zip121_autoin');
      assert(r.ok && r.game, `stage: ${JSON.stringify(r)}`);
      const shot = async (page, name, width, scheme, el) => {
        const file = path.join(SHOTS, `autoin-${name}-${width}-${scheme}.png`);
        if (el) { await el.evaluate((n) => n.scrollIntoView({ block: 'center' })); await el.screenshot({ path: file, animations: 'disabled' }); }
        else await page.screenshot({ path: file });
      };
      // Air width (420) first, then the rest.
      const widths = ALL ? [420, 320, 375, 390, 440] : [420, 390];
      for (const width of widths) {
        for (const scheme of ['light', 'dark']) {
          await b.stage('zip121_autoin');
          const { page, errors, ctx } = await b.adminHome({ width, scheme, height: 1100 });
          const row = page.locator(`.hv2-short[data-session="${r.game}"]`);
          if (await row.count()) {
            const t = flat(await row.innerText());
            assert(/Alex/.test(t), `his name on the row: ${t}`);
            assert(!/\b(In|Out|I’m in|Drop out)\b/.test(t.replace(/Alex/g, '')), `no In or Out words on the row: ${t}`);
            assert((await row.locator('[data-inout], .cr-out-tag, .hv2-in').count()) === 0, 'no In or Out pill on the row');
            await shot(page, 'row', width, scheme, row);
          }
          const g = await openRow(page, r.game);
          const card = flat(await g.innerText());
          assert(/Alex/.test(card), 'his name on the card');
          assert((await g.locator('[data-inout], .cr-out-tag, .hv2-in').count()) === 0, 'no In or Out pill on the card');
          const before = await g.locator('[data-cr-status]').first().getAttribute('data-cr-status');
          await g.locator('button.icon-round[aria-haspopup="menu"]').first().click();
          const menu = page.locator('.menu-pop');
          await menu.waitFor();
          assert((await menu.locator('[data-auto-out]').count()) === 1 && /Out, keep court/.test(flat(await menu.locator('[data-auto-out]').innerText())), 'Out, keep court in the gear');
          assert((await menu.locator('[data-auto-back]').count()) === 0, 'no Back in while he is in');
          await shot(page, 'gear', width, scheme, menu);
          const posts = [];
          page.on('request', (q) => q.method() === 'POST' && posts.push([q.url(), q.postData()]));
          await menu.locator('[data-auto-out]').click();
          await page.waitForTimeout(900);
          assert(posts.some(([u, d]) => u.endsWith(`/api/admin/sessions/${r.game}/me`) && JSON.parse(d).keepCourt === true && JSON.parse(d).in === false), `one Out, keep court: ${JSON.stringify(posts)}`);
          const g2 = page.locator(`#session-${r.game}`);
          if (!(await g2.count())) await openRow(page, r.game);
          const after = await page.locator(`#session-${r.game} [data-cr-status], .hv2-short[data-session="${r.game}"] [data-cr-status]`).first().getAttribute('data-cr-status');
          assert(after === before, `the court as it was: ${before} then ${after}`);
          assert((await page.locator(`#session-${r.game} [data-inout], .hv2-short[data-session="${r.game}"] [data-inout]`).count()) === 0, 'nothing on the row while he is out');
          await page.locator(`#session-${r.game} button.icon-round[aria-haspopup="menu"]`).first().click();
          await menu.waitFor();
          assert((await menu.locator('[data-auto-back]').count()) === 1 && /Back in/.test(flat(await menu.locator('[data-auto-back]').innerText())), 'Back in in the gear while he is out');
          assert((await menu.locator('[data-auto-out]').count()) === 0, 'no Out, keep court while he is out');
          await shot(page, 'gear-out', width, scheme, menu);
          await b.noWider(page, `auto-in at ${width} ${scheme}`);
          if (width === 420 && scheme === 'light') {
            await menu.locator('[data-auto-back]').click();
            await page.waitForTimeout(900);
            await page.locator(`#session-${r.game} button.icon-round[aria-haspopup="menu"]`).first().click();
            await menu.waitFor();
            assert((await menu.locator('[data-auto-out]').count()) === 1, 'Back in puts him back (Out, keep court again)');
          }
          assert(!errors.length, errors.join('; '));
          await ctx.close();
        }
      }
    });

    await check('H sweep: every stage, width, scheme and text size; light and dark pictures of each card', async () => {
      const clips = [
        { name: 'nocourt', sel: '[data-cr-card="nocourt"]' },
        { name: 'mismatch', sel: '[data-cr-card="mismatch"]' },
        { name: 'gone', sel: '[data-cr-card="gone"]' },
        { name: 'two', sel: '[data-cr-card="two"]' },
        { name: 'two_courts', sel: '[data-cr-card="two_courts"]' },
        { name: 'still_booked', sel: '[data-cr-card="still_booked"]' },
        { name: 'long', sel: '[data-cr-card="long"]' },
        { name: 'open-card', sel: '[data-r2-card][data-cr]' },
        { name: 'rows', sel: '.hv2-short[data-cr]' },
      ];
      for (const st of ['zip121_icons', 'zip121_created', 'zip121_fixtime', 'zip121_nocourt', 'zip121_alerts', 'zip121_long', 'zip121_broken', 'zip121_autoin']) {
        await b.stage(st);
        await sweep(b, st.replace('zip121_', ''), { clips });
      }
    });
  } finally {
    await b.close();
  }
  console.log(`zip121: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
