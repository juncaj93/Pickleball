/* Zip 121 (🎾121.courtreserve): the "121: courtreserve" stages in a real browser.
 *
 *   node e2e/zip121.cjs            (ZIP121_SHOTS=all: every width 320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 % into
 *                                   .data/zip121-shots; default: the sweep at 320, 390 and 440, screenshots at 390 / 100 % only)
 *
 * The preview's calm world on a local server, the clock on Thu Dec 3, 2026, 10:00 AM Eastern. The calendar is the stages' FAKE one (made from
 * the world's own games); the Telegrams are the preview's visible fake.
 *   A  Home rows since Zip 197: no badge, no length; the open row's court / Book / opens button, paid button and gear (62, 64 and 40 by 42 px since Zip 198),
 *      the names under them; no Booked words, no In or Out for him (auto-in). Every width and text size: e2e/zip197.cjs.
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
    await check('A Home rows (Zip 197): no badge, no In pill, the court / Book / opens button, the paid button and the gear', async () => {
      const r = await b.stage('zip121_icons');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      // Thu Dec 10 (booked, Court 2) with five in: Parker, Quinn, Rowan, Sage and Alex (Alex's picture).
      const dec10 = (await b.call('GET', '/api/admin/dashboard')).sessions.find((x) => x.startsAt.startsWith('2026-12-11T01'));
      for (const n of ['Parker', 'Quinn', 'Rowan', 'Sage', 'Alex']) await (await b.phone(n)).post(`/api/sessions/${dec10.id}/join`, {});
      const { page, errors, ctx } = await b.adminHome({ width: 420, height: 1600 });
      // Zip 197 (Alex): no court badge on admin Home's date boxes, no length and no "2 courts" line.
      assert((await count(page, '[data-cr-badge], .cr-circle, [data-card-length], [data-card-courts]')) === 0, 'no badge, no length, no "2 courts"');
      assert((await count(page, '[data-status], [data-inout], .cr-out-tag')) === 0, 'no court switch, no In or Out for him at all (auto-in)');
      // Open the needs and later games too.
      const book = await openRow(page, r.yellow);
      const grayId = await page.locator('.hv2-short[data-court="later"]').first().getAttribute('data-session');
      const gray = await openRow(page, grayId);
      const green = await openRow(page, dec10.id);
      const names = flat(await green.locator('.names-line').innerText());
      assert(/Parker, Quinn, Rowan, Sage, Alex/.test(names), `five names: ${names}`);
      const geo = (card) =>
        card.evaluate((c) => {
          const box = (sel) => {
            const e = c.querySelector(sel);
            if (!e) return null;
            const r = e.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
          };
          const court = c.querySelector('.hw-court')?.cloneNode(true);
          court?.querySelectorAll('.sr-only').forEach((x) => x.remove());
          return {
            tile: box('.hw-date .tile'), time: c.querySelector('[data-card-time]')?.textContent?.trim(), paid: box('[data-paid-cell]'), court: box('.hw-court'), gear: box('.hw-gear .icon-round'),
            when: box('.hw-when'), balls: box('.hw-balls .dots'), names: box('.names-line'), paidText: c.querySelector('[data-paid-cell]')?.textContent?.trim(),
            paidLabel: c.querySelector('[data-paid-cell]')?.getAttribute('aria-label'), courtText: court?.textContent?.replace(/\s+/g, ' ').trim(),
            opensSr: c.querySelector('[data-cr-opens] .sr-only')?.textContent?.trim() ?? null, icon: !!c.querySelector('.hw-court .gd-court-ic'), dirs: c.querySelectorAll('[data-court-directions], .r86-dir').length,
          };
        });
      for (const [name, card, re, kind] of [
        ['booked', green, /^\d+$/, 'booked'],
        ['needs', book, /^Book$/, 'needs'],
        ['later', gray, /^\d{1,2}\/\d{1,2}$/, 'later'],
      ]) {
        const g = await geo(card);
        const at = `${name}: ${JSON.stringify(g)}`;
        assert(Math.abs(g.tile.w - 58) <= 0.5 && Math.abs(g.tile.h - 58) <= 0.5, `the 58 px date box (${at})`);
        assert(/^\d{1,2}:\d{2} (AM|PM)$/.test(g.time), `the time with its minutes (${at})`);
        assert(/^\$\d+\/\d+$/.test(g.paidText) && /^\d+ of \d+ paid\. Open the players list\.$/.test(g.paidLabel), `"$ 3/4", the words read out (${at})`);
        assert(re.test(g.courtText) && g.icon, `the court drawing and ${re} (${at})`);
        assert(Math.abs(g.court.w - 62) <= 0.5 && Math.abs(g.paid.w - 64) <= 0.5 && Math.abs(g.gear.w - 40) <= 0.5, `62, 64 and 40 px wide (${at})`);
        for (const k of ['paid', 'court', 'gear']) assert(Math.abs(g[k].h - 42) <= 0.5 && Math.abs(g[k].y - g.court.y) <= 0.5, `${k} 42 px tall, one row (${at})`);
        assert(Math.abs(g.paid.x - g.court.r - 6) <= 0.5 && Math.abs(g.gear.x - g.paid.r - 6) <= 0.5, `6 px between them (${at})`);
        assert(g.balls.r <= g.court.x && g.balls.w <= 87.5, `the balls end before the buttons (${at})`);
        if (g.names) assert(Math.abs(g.names.x - g.when.x) <= 1 && g.names.y >= g.court.b - 0.5, `the names under it all, from the time's left edge (${at})`);
        assert(g.dirs === 0, `no directions button on the open card (${at})`);
        assert(kind !== 'later' || /^Booking opens [A-Z][a-z]{2} \d{1,2}$/.test(g.opensSr), `reads "Booking opens Dec 8" (${at})`);
      }
      // The opens date is not a button: not in the tab order, nothing to tap.
      assert((await gray.locator('[data-cr-opens]').evaluate((e) => e.tagName === 'SPAN' && e.tabIndex < 0 && !e.closest('button, a'))), 'the opens date is not tappable');
      // The 5 names fit on one line at 420 and at 390.
      for (const width of [420, 390]) {
        await page.setViewportSize({ width, height: 1600 });
        await page.waitForTimeout(300);
        const lines = await green.locator('.names-line').evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
        assert(lines === 1, `names on one line at ${width}: ${lines} lines`);
      }
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('B a booking on a free day makes the game: Booked, its court, Alex in', async () => {
      const r = await b.stage('zip121_created');
      assert(r.ok && r.made.length === 1, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const g = await openRow(page, r.made[0]);
      assert((await g.getAttribute('data-court')) === 'booked', 'booked');
      const court = g.locator('.hw-court');
      assert(flat(await court.innerText()) === '6' && /^Court 6 for /.test(await court.getAttribute('aria-label')), 'the court drawing and 6, read out as Court 6');
      assert(/Alex/.test(flat(await g.innerText())), 'Alex in');
      assert((await count(page, '[data-cr-would] li')) === 0, 'no Telegram for a made game');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('C Zip 193: the read fixes the time by itself: a green card with only an X, which hides it', async () => {
      const r = await b.stage('zip121_fixtime');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const c = page.locator(`[data-cr-fixed="${r.game}"]`);
      assert((await c.count()) === 1 && (await card(page, 'mismatch').count()) === 0, 'the green card, no mismatch card');
      assert(/^Time fixed to 7:30 PM \w{3}, \w{3} \d+ · was 8:00 PM$/.test(flat(await c.innerText())), await c.innerText());
      assert((await c.locator('button').count()) === 1, 'only the X');
      await c.locator('.ac-x').click();
      await c.waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(800);
      await ctx.close();
      const again = await b.adminHome({ width: 390, height: 1400 });
      assert((await again.page.locator(`[data-cr-fixed="${r.game}"]`).count()) === 0, 'back on another phone');
      assert(!errors.length && !again.errors.length, [...errors, ...again.errors].join('; '));
      await again.ctx.close();
    });

    await check('C Fix time (a game that matched and was then moved by hand): the usual Change time, then the Moved text; the card goes', async () => {
      const r = await b.stage('zip121_fixtime');
      const g = (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.id !== r.game && s.bookingStatus === 'booked' && !s.state.flags.started && !s.state.flags.canceled);
      const by = (iso, min) => new Date(Date.parse(iso) + min * 60_000).toISOString();
      await b.call('PUT', `/api/admin/sessions/${g.id}/time`, { startsAt: by(g.startsAt, -30), endsAt: by(g.endsAt, -30) });
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const c = card(page, 'mismatch');
      assert((await c.count()) === 1, 'the card');
      const sub = flat(await c.innerText());
      assert(/Time does not match/.test(sub) && /site says 7:30 PM, CourtReserve says 8:00 PM/.test(sub), sub);
      const puts = [];
      page.on('request', (q) => q.method() === 'PUT' && puts.push([q.url(), q.postData()]));
      await c.locator('[data-cr-action="fix_time"]').click();
      await page.locator('dialog[open]').last().waitFor({ timeout: 10000 });
      assert(puts.length === 1 && puts[0][0].endsWith(`/api/admin/sessions/${g.id}/time`), `one Change time: ${JSON.stringify(puts)}`);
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

    await check('E vanished, two bookings, 3 courts on one booking, still booked: four cards, CourtReserve links, Keep hides gone', async () => {
      const r = await b.stage('zip121_alerts');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1600 });
      for (const k of ['gone', 'two', 'two_courts', 'still_booked']) assert((await card(page, k).count()) === 1, `${k} card`);
      assert(/^Court is gone for .+, 3 in/.test(await text(page, '[data-cr-card="gone"] .ac-title')), 'gone title');
      assert(/^Two bookings /.test(await text(page, '[data-cr-card="two"] .ac-title')), 'two title');
      assert((await card(page, 'two').locator('[data-cr-link]').count()) === 2, 'one Cancel per booking');
      assert(/^3 courts booked for /.test(await text(page, '[data-cr-card="two_courts"] .ac-title')), '3 courts title');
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
      assert((await count(page, '.hw-row[data-court="booked"]')) >= 2, 'the booked games stay booked');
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
        // A later zip's stages take the top list (THIS_ZIP): this one may sit behind the small "All tests" link.
        await a.page.locator('[data-tm-test-all-link]').waitFor({ timeout: 15000 });
        if (!(await a.page.locator('[data-tm-stage="zip121_autoin"]').count())) await a.page.locator('[data-tm-test-all-link]').click();
        await a.page.locator('[data-tm-stage="zip121_autoin"]').click();
        const line = a.page.locator('[data-autoin-tally]');
        await line.waitFor({ timeout: 15000 });
        const t = flat(await line.innerText());
        assert(/^Upcoming games: (\d+) · Games I am in: \1 ✓$/.test(t), `the line on the page: ${t}`);
        await line.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await a.page.locator('[data-tm-stage="zip121_autoin"]').locator('xpath=..').screenshot({ path: path.join(SHOTS, `autoin-tally-420-${scheme}.png`) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
        // His own player screen, every game shown (Zip 121b, Alex Dec 4): each card is his (the green check on the tile) and says "You're in";
        // no Calendar, no Directions, no Drop out and no I'm in on his regular cards. Zip 131 (Alex): his cards use every card's layout, the three
        // short lines centered as one block on the tile, the status pill at its natural width (no longer pinned top, middle, bottom).
        const p = await b.playerPage('Alex', { width: 420, scheme, height: 2600 });
        const more = p.page.getByRole('button', { name: /More games/ });
        if (await more.count()) await more.first().click();
        await p.page.waitForTimeout(600);
        const cards = await p.page.locator('article[id^="row-"]:not(.off)').evaluateAll((els) =>
          els.map((e) => {
            const R = (x) => x && x.getBoundingClientRect();
            const tile = R(e.querySelector('.tile-wrap'));
            const st = R(e.querySelector('.st-in'));
            const balls = R(e.querySelector('.cl-balls .dots') || e.querySelector('.cl-balls'));
            const names = R(e.querySelector('.names-line'));
            const lh = parseFloat(getComputedStyle(e.querySelector('.names-line')).lineHeight) || 17;
            // Zip 140: THIS WEEK and NEXT WEEK cards center on the date box itself; Later cards (Zip 131) on the box and the time under it.
            const ref = R(e.querySelector(e.classList.contains('cl-later') ? '.sched-tilecol' : '.tile-wrap'));
            return {
              id: e.id,
              gameDay: e.hasAttribute('data-game-day'),
              autoin: e.getAttribute('data-autoin'),
              check: !!e.querySelector('.tile-check'),
              youre: (e.querySelector('.st-in')?.textContent || '').trim(),
              buttons: e.querySelectorAll('.z9-joined, .cal-icon-link, a[href*="calendar.ics"], [aria-label="Directions"], a[href*="maps"]').length,
              drop: [...e.querySelectorAll('button, a')].map((x) => (x.textContent || '').trim()).filter((t) => /^(Drop out|I’m in|I'm in|Can’t make it|Can't make it)$/.test(t)),
              top: st ? Math.round(st.top - tile.top) : 99,
              mid: Math.round(balls.top + balls.height / 2 - (tile.top + tile.height / 2)),
              bot: Math.round(names.bottom - tile.bottom),
              wrapped: names.height > lh * 1.5,
              block: st ? Math.round((st.top + names.bottom) / 2 - (ref.top + ref.height / 2)) : 99,
              pillW: Math.round(R(e.querySelector('.sched-status'))?.width ?? 999),
              bodyW: Math.round(R(e.querySelector('.sched-body'))?.width ?? 0),
            };
          }),
        );
        await p.page.screenshot({ path: path.join(SHOTS, `autoin-player-420-${scheme}.png`), fullPage: true });
        const regular = cards.filter((c) => !c.gameDay);
        assert(regular.length >= 4, `his regular cards: ${regular.length}`);
        const bad = regular.filter((c) => c.autoin !== 'yes' || !c.check || c.youre !== 'You’re in' || c.buttons || c.drop.length);
        assert(bad.length === 0, `his cards (check, You're in, no Calendar, Directions or Drop out): ${JSON.stringify(bad)}`);
        const off = regular.filter((c) => Math.abs(c.block) > 3 || c.pillW >= c.bodyW - 2);
        assert(off.length === 0, `his cards' lines not centered on the tile, or the pill full width: ${JSON.stringify(off)}`);
        assert(!p.errors.length, p.errors.join('; '));
        await p.ctx.close();
      }
    });

    await check('I auto-in, game day (Alex, Dec 4): his game day card keeps Court and Directions and its look; no Drop out for him; Parker keeps his', async () => {
      await b.stage('zip121_icons');
      await b.stage('zip121_autoin');
      const today = (await b.call('GET', '/api/admin/dashboard')).sessions.find((x) => x.startsAt.startsWith('2026-12-04T01'));
      assert(today, 'tonight’s game (Thu Dec 3)');
      await (await b.phone('Parker')).post(`/api/sessions/${today.id}/join`, {});
      for (const who of ['Alex', 'Parker']) {
        for (const scheme of ['light', 'dark']) {
          const p = await b.playerPage(who, { width: 390, scheme, height: 1000 });
          const card = p.page.locator(`#row-${today.id}`);
          await card.waitFor();
          assert((await card.getAttribute('data-game-day')) !== null, 'the game day card');
          assert((await card.getAttribute('data-autoin')) === null, 'the game day card keeps its own layout');
          const t = flat(await card.innerText());
          assert(/You’re in/.test(t) && /Court \d/.test(t) && /Directions/.test(t), `You're in, Court and Directions: ${t}`);
          const drop = await card.locator('button, a').evaluateAll((els) => els.map((e) => (e.textContent || '').trim()).filter((x) => /^(Drop out|Can’t make it|Can't make it)$/.test(x)));
          // Zip 166: Drop out is the round exit button (aria-label "Drop out"), no text.
          const exit = await card.locator('[data-exit]').count();
          if (who === 'Alex') assert(drop.length === 0 && exit === 0, `no Drop out for him: ${drop}`);
          else assert(exit === 1, `Parker keeps Drop out: ${t}`);
          await card.screenshot({ path: path.join(SHOTS, `autoin-gameday-${who}-390-${scheme}.png`) });
          assert(!p.errors.length, p.errors.join('; '));
          await p.ctx.close();
        }
      }
    });

    await check('I auto-in: only his name on the row, I’m out, keep game in the gear, then Back in; the court as it was', async () => {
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
            assert((await row.locator('[data-inout], .cr-out-tag').count()) === 0, 'no In or Out pill on the row');
            await shot(page, 'row', width, scheme, row);
          }
          const g = await openRow(page, r.game);
          const card = flat(await g.innerText());
          assert(/Alex/.test(card), 'his name on the card');
          assert((await g.locator('[data-inout], .cr-out-tag').count()) === 0, 'no In or Out pill on the card');
          const before = await g.getAttribute('data-court');
          await g.locator('button.icon-round[aria-haspopup="menu"]').first().click();
          const menu = page.locator('.menu-pop');
          await menu.waitFor();
          assert((await menu.locator('[data-auto-out]').count()) === 1 && /I'm out, keep game/.test(flat(await menu.locator('[data-auto-out]').innerText())), "I'm out, keep game in the gear");
          assert((await menu.locator('[data-auto-back]').count()) === 0, 'no Back in while he is in');
          await shot(page, 'gear', width, scheme, menu);
          const posts = [];
          page.on('request', (q) => q.method() === 'POST' && posts.push([q.url(), q.postData()]));
          await menu.locator('[data-auto-out]').click();
          await page.waitForTimeout(900);
          // Zip 151: the "You're out" sheet opens with the two texts (Court canceled picked first); he stays off the roster if it is just closed.
          const outSheet = page.locator('dialog[open]');
          await outSheet.waitFor();
          assert(/You're out/.test(flat(await outSheet.innerText())), 'the You\'re out sheet');
          assert((await outSheet.locator('[data-players-text] [data-pick="court_canceled"][aria-pressed="true"]').count()) === 1, 'Court canceled picked first');
          assert((await outSheet.locator('[data-players-text] [data-pick="court_booked"]').count()) === 1, 'Court still booked (backup) offered');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(400);
          assert(posts.some(([u, d]) => u.endsWith(`/api/admin/sessions/${r.game}/me`) && JSON.parse(d).keepCourt === true && JSON.parse(d).in === false), `one I'm out, keep game: ${JSON.stringify(posts)}`);
          const g2 = page.locator(`#session-${r.game}`);
          if (!(await g2.count())) await openRow(page, r.game);
          const after = await page.locator(`#session-${r.game}`).first().getAttribute('data-court');
          assert(after === before, `the court as it was: ${before} then ${after}`);
          assert((await page.locator(`#session-${r.game} [data-inout], .hv2-short[data-session="${r.game}"] [data-inout]`).count()) === 0, 'nothing on the row while he is out');
          await page.locator(`#session-${r.game} button.icon-round[aria-haspopup="menu"]`).first().click();
          await menu.waitFor();
          assert((await menu.locator('[data-auto-back]').count()) === 1 && /Back in/.test(flat(await menu.locator('[data-auto-back]').innerText())), 'Back in in the gear while he is out');
          assert((await menu.locator('[data-auto-out]').count()) === 0, "no I'm out, keep game while he is out");
          await shot(page, 'gear-out', width, scheme, menu);
          await b.noWider(page, `auto-in at ${width} ${scheme}`);
          if (width === 420 && scheme === 'light') {
            await menu.locator('[data-auto-back]').click();
            await page.waitForTimeout(900);
            await page.locator(`#session-${r.game} button.icon-round[aria-haspopup="menu"]`).first().click();
            await menu.waitFor();
            assert((await menu.locator('[data-auto-out]').count()) === 1, 'Back in puts him back (I’m out, keep game again)');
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
