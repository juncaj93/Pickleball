/* Zip 121 (🎾121.courtreserve): the "121: courtreserve" stages in a real browser.
 *
 *   node e2e/zip121.cjs            (ZIP121_SHOTS=all: every width 320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 % into
 *                                   .data/zip121-shots; default: the sweep at 320, 390 and 440, screenshots at 390 / 100 % only)
 *
 * The preview's calm world on a local server, the clock on Thu Dec 3, 2026, 10:00 AM Eastern. The calendar is the stages' FAKE one (made from
 * the world's own games); the Telegrams are the preview's visible fake.
 *   A  Zip 121b: the tile badge (green check, blue hourglass, gray hourglass) on folded rows and open cards, no old circle; no Booked
 *      words, no In or Out for him (auto-in); the open card: the folded row's tile with the time and "2 HR" under it, [3 of 4] [Court 4 /
 *      Book / Opens 12/8] [gear] in one row (equal widths, 44 px), the balls and the names at the pill's left edge, no directions button
 *   K  Zip 121b: every width, scheme and text size (100 / 125 / 150 / 200 %): nothing cut, nothing overlapping, 320 stacks the pill and the
 *      button beside the tile (pictures: layout-<width>-<scheme>-<size>.png)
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
    await check('A tile badges (green, blue, gray), the open card layout, Court / Book / Opens', async () => {
      const r = await b.stage('zip121_icons');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      // Thu Dec 10 (booked, Court 2) with five in: Parker, Quinn, Rowan, Sage and Alex (Alex's picture).
      const dec10 = (await b.call('GET', '/api/admin/dashboard')).sessions.find((x) => x.startsAt.startsWith('2026-12-11T01'));
      for (const n of ['Parker', 'Quinn', 'Rowan', 'Sage', 'Alex']) await (await b.phone(n)).post(`/api/sessions/${dec10.id}/join`, {});
      const { page, errors, ctx } = await b.adminHome({ width: 420, height: 1600 });
      // Zip 121b: the status is a 22 px badge on the date tile's corner (folded rows and open cards), never the old circle.
      assert((await count(page, '.cr-circle')) === 0, 'no old status circle anywhere');
      assert((await count(page, '[data-cr-status="booked"]')) >= 2, 'green checks');
      assert((await count(page, '[data-cr-status="needs"]')) === 1, 'one blue hourglass (the one game not booked inside the window)');
      assert((await count(page, '[data-cr-status="later"]')) >= 1, 'a gray hourglass past the window');
      assert((await count(page, '.hv2-short[data-cr] .cr-tilebox > [data-cr-badge]')) >= 2, 'the folded rows carry the badge on the tile corner');
      assert((await count(page, '.tile [data-cr-badge]')) === 0, 'never inside a tile (a TONIGHT or TOMORROW tile clips what is inside it)');
      const fb = await page.locator('.hv2-short[data-cr] .cr-tilebox').first().evaluate((w) => {
        const t = w.querySelector('.tile').getBoundingClientRect();
        const b = w.querySelector('[data-cr-badge]').getBoundingClientRect();
        const m = w.closest('.hv2-short').querySelector('.hv2-main').getBoundingClientRect();
        return { w: b.width, out: b.right > t.right && b.top < t.top, clear: b.right <= m.left + 0.5 };
      });
      assert(Math.round(fb.w) === 22 && fb.out && fb.clear, `folded badge: 22 px, past the corner, clear of the words: ${JSON.stringify(fb)}`);
      assert((await count(page, '.hv2-short[data-cr] .hv2-side [data-cr-badge], .hv2-short[data-cr] .hv2-side')) === 0, 'nothing left at the right of a folded row');
      assert((await count(page, '.hv2-pill.sw-booked, .hv2-pill.sw-not_booked, [data-status]')) === 0, 'no Booked / Not booked words, no court switch');
      assert((await count(page, '.hv2-in, [data-inout="in"]')) === 0, 'no In pill');
      assert((await count(page, '.cr-out-tag, [data-inout="out"], [data-inout]')) === 0, 'no In or Out for him at all (auto-in)');
      assert((await count(page, 'button [data-cr-badge], button[data-cr-badge], a [data-cr-badge]')) === 0, 'the badge is not a button');
      // Open the blue (needs) and gray (later) games too.
      const book = await openRow(page, r.yellow);
      const grayId = await page.locator('.hv2-short:has([data-cr-status="later"])').first().getAttribute('data-session');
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
          const badge = c.querySelector('[data-cr-badge]');
          const cs = (sel, prop) => {
            const e = c.querySelector(sel);
            return e ? getComputedStyle(e)[prop] : null;
          };
          return {
            tile: box('.cr-tilecol .tile'), badge: box('[data-cr-badge]'), time: c.querySelector('.cr-tilecol [data-card-time]')?.textContent?.trim(),
            len: c.querySelector('.cr-tilecol [data-card-length]')?.textContent?.trim(), paid: box('[data-paid-cell]'), court: box('.cr-court > :is(.r86-court, .r86-book, .cr-opens)'),
            gear: box('.cr-gear .icon-round'), balls: box('.cr-body .players-top'), names: box('.cr-body .names-line'),
            paidText: c.querySelector('[data-paid-cell] .r86-paid-text')?.textContent?.trim(), paidLabel: c.querySelector('[data-paid-cell]')?.getAttribute('aria-label'),
            mark: c.querySelector('[data-paid-cell] .r86-paid-mark')?.textContent?.trim(),
            // The words on the button (the screen-reader-only words left out).
            courtText: (() => {
              const e = c.querySelector('.cr-court > :is(.r86-court, .r86-book, .cr-opens)')?.cloneNode(true);
              e?.querySelectorAll('.sr-only').forEach((x) => x.remove());
              return e?.textContent?.replace(/\s+/g, ' ').trim();
            })(),
            opensSr: c.querySelector('.cr-opens .sr-only')?.textContent?.trim() ?? null,
            courtBg: cs('.cr-court .r86-court, .cr-court .btn, .cr-court .cr-opens', 'backgroundColor'), badgeBg: badge ? getComputedStyle(badge).backgroundColor : null,
            opensOpacity: cs('.cr-opens', 'opacity'), gearRadius: cs('.cr-gear .icon-round', 'borderTopLeftRadius'), dirs: c.querySelectorAll('[data-court-directions], .r86-dir').length,
            when: c.querySelectorAll('.cr-when').length, fit: c.querySelector('.cr-top')?.getAttribute('data-fit') ?? 'wide',
          };
        });
      const folded = await page.locator('.hv2-short[data-cr] .tile').first().boundingBox();
      for (const [name, card, re, kind] of [
        ['green', green, /^Court \d+$/, 'booked'],
        ['blue', book, /^Book$/, 'needs'],
        ['gray', gray, /^Opens \d{1,2}\/\d{1,2}$/, 'later'],
      ]) {
        const g = await geo(card);
        const at = `${name}: ${JSON.stringify(g)}`;
        assert(g.fit === 'wide', `one row at 420 (${at})`);
        assert(Math.abs(g.tile.w - folded.width) <= 0.5 && Math.abs(g.tile.h - folded.height) <= 0.5, `the tile is the folded row's size (${at})`);
        assert(Math.round(g.badge.w) === 22 && g.badge.r > g.tile.r && g.badge.y < g.tile.y, `22 px badge sticking out past the tile's top right corner (${at})`);
        assert(/^\d{1,2}(:\d{2})? (AM|PM)$/.test(g.time) && /^(1|1\.5|2|2\.5|3) HR$/.test(g.len), `the time and the short length under the tile (${at})`);
        assert(g.when === 0, `no "8 PM · 2 hours" line beside the tile (${at})`);
        assert(/^\d+ of \d+$/.test(g.paidText) && g.mark === '$' && /^\d+ of \d+ paid\. Open the players list\.$/.test(g.paidLabel), `"3 of 4" with the $ (the word paid only read out) (${at})`);
        assert(re.test(g.courtText), `the court button says ${re} (${at})`);
        assert(Math.abs(g.paid.w - g.court.w) <= 1, `pill and button the same width (${at})`);
        for (const k of ['paid', 'court', 'gear']) assert(Math.abs(g[k].h - 44) <= 0.5, `${k} 44 px tall (${at})`);
        assert(Math.abs(g.gear.w - 44) <= 0.5 && g.gearRadius === '12px', `the gear is a 44 px rounded square (${at})`);
        assert(Math.abs(g.paid.y - g.court.y) <= 0.5 && Math.abs(g.paid.y - g.gear.y) <= 0.5, `pill, button and gear on one row (${at})`);
        assert(g.paid.r <= g.court.x && g.court.r <= g.gear.x, `nothing overlaps (${at})`);
        assert(Math.abs(g.balls.x - g.paid.x) <= 1 && g.balls.y >= g.paid.b, `the balls under the pill, same left edge (${at})`);
        if (g.names) assert(Math.abs(g.names.x - g.paid.x) <= 1, `the names start at the pill's left edge (${at})`);
        assert(g.dirs === 0, `no directions button on the open card (${at})`);
        // The badge's color is the button's color: green Court, blue Book, gray Opens.
        assert(g.badgeBg === g.courtBg, `badge ${g.badgeBg} = button ${g.courtBg} (${at})`);
        assert(kind !== 'later' || Number(g.opensOpacity) <= 0.55, `Opens is faded (${at})`);
        assert(kind !== 'later' || /^Booking opens [A-Z][a-z]{2} \d{1,2}$/.test(g.opensSr), `Opens reads "Booking opens Dec 8" (${at})`);
        // The badge stays clear of the pill (it sticks out into the gap only).
        assert(g.badge.r <= g.paid.x + 0.5, `the badge does not touch the pill (${at})`);
      }
      // Opens is not a button: not in the tab order, nothing to tap.
      assert((await gray.locator('.cr-opens').evaluate((e) => e.tagName === 'SPAN' && e.tabIndex < 0 && !e.closest('button, a'))), 'Opens is not tappable');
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

    await check('K every width, scheme and text size: the open cards never cut or overlap; 320 stacks the pill and the button beside the tile', async () => {
      await b.stage('zip121_icons');
      const widths = ALL ? [320, 375, 390, 420, 440] : [320, 390, 420];
      for (const width of widths) {
        for (const scheme of ['light', 'dark']) {
          const p = await b.adminHome({ width, scheme, height: 1800 });
          // Open the blue and gray games and Thu Dec 10 (the one with players).
          const ids = await p.page.evaluate(() =>
            [...document.querySelectorAll('.hv2-short[data-cr]')]
              .filter((r) => r.querySelector('[data-cr-status="needs"], [data-cr-status="later"]') || r.querySelector('.day')?.textContent === '10')
              .map((r) => r.getAttribute('data-session')),
          );
          for (const id of ids) await openRow(p.page, id);
          await p.page.waitForTimeout(300);
          for (const size of ['100%', '125%', '150%', '200%']) {
            await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await p.page.waitForTimeout(250);
            await b.noWider(p.page, `cards at ${width} ${scheme} ${size}`);
            const bad = await p.page.evaluate(() => {
              const out = [];
              for (const c of document.querySelectorAll('[data-r2-card][data-cr]')) {
                const day = c.querySelector('.tile .day')?.textContent;
                const els = [...c.querySelectorAll('[data-paid-cell], .cr-court > :is(.r86-court, .r86-book, .cr-opens), .cr-gear .icon-round, .cr-tilecol, .cr-body .players-top, [data-cr-badge]')];
                // Cut: any visible word or icon reaching past its box (the hidden screen-reader words do not count).
                const cut = (e) => {
                  const box = e.getBoundingClientRect();
                  const range = document.createRange();
                  for (const n of e.querySelectorAll('*:not(.sr-only):not(.sr-only *)')) {
                    const r = n.getBoundingClientRect();
                    if (r.width && (r.left < box.left - 0.5 || r.right > box.right + 0.5)) return true;
                  }
                  for (const t of e.childNodes) {
                    if (t.nodeType !== 3 || !t.textContent.trim()) continue;
                    range.selectNodeContents(t);
                    const r = range.getBoundingClientRect();
                    if (r.left < box.left - 0.5 || r.right > box.right + 0.5) return true;
                  }
                  return false;
                };
                for (const e of c.querySelectorAll('[data-paid-cell], .cr-court .r86-court, .cr-court .btn, .cr-court .cr-opens'))
                  if (cut(e)) out.push(`${day}: ${e.className} cut`);
                // The time and the length stay inside the tile's 58 px column.
                const col = c.querySelector('.cr-tilecol')?.getBoundingClientRect();
                const range = document.createRange();
                for (const e of c.querySelectorAll('.cr-tilecol [data-card-time], .cr-tilecol [data-card-length]')) {
                  range.selectNodeContents(e);
                  const r = range.getBoundingClientRect();
                  if (col && (r.left < col.left - 0.5 || r.right > col.right + 0.5)) out.push(`${day}: ${e.className} runs past the tile column`);
                }
                const rs = els.map((e) => [e.className, e.getBoundingClientRect(), e]);
                for (let i = 0; i < rs.length; i++)
                  for (let j = i + 1; j < rs.length; j++) {
                    const [a, ra, ea] = rs[i];
                    const [bb, rb, eb] = rs[j];
                    if (ea.contains(eb) || eb.contains(ea)) continue; // the badge belongs to the tile's block
                    if (ra.width && rb.width && ra.left < rb.right - 0.5 && rb.left < ra.right - 0.5 && ra.top < rb.bottom - 0.5 && rb.top < ra.bottom - 0.5) out.push(`${day}: ${a} overlaps ${bb}`);
                  }
                const card = c.getBoundingClientRect();
                for (const [n, r] of rs) if (r.right > card.right + 0.5 || r.left < card.left - 0.5) out.push(`${day}: ${n} outside the card`);
              }
              return out;
            });
            assert(!bad.length, `${width} ${scheme} ${size}: ${bad.join(' | ')}`);
            if (width === 320 && size === '100%') {
              const fits = await p.page.locator('.cr-top[data-fit]').count();
              assert(fits >= 1, '320: the pill and the button leave the single row');
            }
            if (ALL || (size === '100%' && [320, 390, 420].includes(width)) || (width === 320 && size === '200%')) {
              const sec = p.page.locator('section[aria-labelledby="sessions-title"]').first();
              await sec.screenshot({ path: path.join(SHOTS, `layout-${width}-${scheme}-${size.replace('%', '')}.png`), animations: 'disabled' });
            }
          }
          assert(!p.errors.length, `${width} ${scheme}: script errors ${p.errors.join('; ')}`);
          await p.ctx.close();
        }
      }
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

    await check('C Zip 193: the read fixes the time by itself: a green card with only an X, which hides it', async () => {
      const r = await b.stage('zip121_fixtime');
      assert(r.ok, `stage: ${JSON.stringify(r)}`);
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 1400 });
      const c = page.locator(`[data-cr-fixed="${r.game}"]`);
      assert((await c.count()) === 1 && (await card(page, 'mismatch').count()) === 0, 'the green card, no mismatch card');
      assert(/^Time fixed to 7:30 PM \w{3}, \w{3} \d+ · was 8 PM$/.test(flat(await c.innerText())), await c.innerText());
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
          const after = await page.locator(`#session-${r.game} [data-cr-status], .hv2-short[data-session="${r.game}"] [data-cr-status]`).first().getAttribute('data-cr-status');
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
