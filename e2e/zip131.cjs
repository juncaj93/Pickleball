/* Zip 131 (🎾131.cleanup): the look fixes in a real browser.
 *
 *   node e2e/zip131.cjs        (also run by npm run test:e2e)
 *
 * The preview's calm world on a local server (e2e/zip74-boot.cjs).
 *   A  Alex's own Later cards (auto-in, Zip 121): the same height as Parker's (no buttons) card for the same game, the three short lines centered on the
 *      tile, the status pill at its natural width (not the card's whole width); 320 / 390 / 420, light and dark
 *   B  the Court button on the player's game day card: the court icon (19 px) centered with "Court 4" (within 0.5 px), 320 / 390 / 420,
 *      light and dark, text 100 / 125 / 150 %
 *   C  the organizer's TONIGHT / TMRW tile: the band flush under the tile's top edge, at least 3 px of air above the number, the tile 58 px;
 *      320 / 390 / 420, light and dark
 *   D  the team names on the player's night screen (the big Next game names) never cut at 320 with text 125 and 150 %
 *   G  Tournament test: only this zip's start-here stage, its six steps; tapping it sets up tonight's game (Parker, Quinn, Vic, Court 4)
 *   F  Settings: every section closed each time the page opens, a tap opens and closes in place, nothing remembered (phone or server)
 *   H  round 4: an open late drop (Vic: $14 less $3 credit = $11) is on the Late drop card only: not on "N hasn't paid", not in its Remind;
 *      Money's roster row keeps Mark paid (and it works)
 *   I  round 4: Money > Games: tonight's game first, also once everyone paid; 320 / 420, light and dark
 *   J  round 4: after a move the CourtReserve sync answers "Is the court booked for the new time?": asks at 7:30 PM (calendar 8 PM), not at 8 PM
 *   E  the gear menu's Check-in text: 4+ in with someone owing reads "Still in? Pay to confirm."; under 4 reads "Only N in. We need ..."
 * Screenshots: .data/zip131-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');
// These checks look at credit in the player's pot: Zip 208's "Credit to next game" (which moves it onto their next game) stays off here.
process.env.SEED_WITHOUT = 'credit_next_game_on';

const SHOTS = path.join(ROOT, '.data', 'zip131-shots');
mkdirSync(SHOTS, { recursive: true });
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
const PORT = Number(process.env.E2E_PORT) || 5531;

async function cardsAndCourt() {
  const b = await boot({ name: 'zip131a', port: PORT, seedIso: '2026-12-03T14:00:00.000Z', nowMs: Date.parse('2026-12-03T15:00:00.000Z') });
  try {
    await check('A Alex’s Later cards: Parker’s height, the lines centered on the tile, the pill at its natural width; 320/390/420 light and dark', async () => {
      await b.stage('zip121_autoin');
      const dash = await b.call('GET', '/api/admin/dashboard');
      // Parker is out of this game, so his card has no buttons either (Alex's auto-in cards have none).
      const game = dash.sessions.find((x) => x.startsAt.startsWith('2026-12-18T01'));
      assert(game, 'the Dec 17 game');
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const m = {};
          for (const who of ['Alex', 'Parker']) {
            const p = await b.playerPage(who, { width, scheme, height: 1600 });
            const more = p.page.getByRole('button', { name: /More games/ });
            if (await more.count()) {
              await more.first().click();
              await p.page.waitForTimeout(600);
            }
            const card = p.page.locator(`#row-${game.id}`);
            await card.waitFor();
            m[who] = await card.evaluate((e) => {
              const R = (x) => (x ? x.getBoundingClientRect() : null);
              const c = R(e);
              const body = e.querySelector('.sched-body');
              const kids = [...body.querySelectorAll('.sched-status, .cl-balls, .names-line, button')].map(R).filter(Boolean);
              const top = Math.min(...kids.map((k) => k.top));
              const bot = Math.max(...kids.map((k) => k.bottom));
              const tile = R(e.querySelector('.sched-tilecol'));
              return {
                autoin: e.getAttribute('data-autoin'),
                h: Math.round(c.height),
                mid: Math.round((top + bot) / 2 - (tile.top + tile.bottom) / 2),
                pillW: e.querySelector('.sched-status') ? Math.round(R(e.querySelector('.sched-status')).width) : null,
                bodyW: Math.round(R(body).width),
              };
            });
            if (who === 'Alex' && width !== 320) await card.screenshot({ path: path.join(SHOTS, `A-alex-later-${width}-${scheme}.png`) });
            assert(!p.errors.length, p.errors.join('; '));
            await p.ctx.close();
          }
          const a = m.Alex;
          const tag = `${width} ${scheme} ${JSON.stringify(m)}`;
          assert(a.autoin === 'yes', `not his auto-in card: ${tag}`);
          assert(Math.abs(a.h - m.Parker.h) <= 1, `not Parker's height: ${tag}`);
          assert(Math.abs(a.mid) <= 2, `the lines not centered on the tile: ${tag}`);
          assert(a.pillW < a.bodyW - 20, `the pill is the card's width: ${tag}`);
        }
      }
    });

    await check('B the Court button: the court icon centered with "Court N"; 320/390/420, light and dark, text 100/125/150%', async () => {
      await b.stage('zip121_icons');
      const dash = await b.call('GET', '/api/admin/dashboard');
      const today = dash.sessions.find((x) => x.startsAt.startsWith('2026-12-04T01'));
      await (await b.phone('Parker')).post(`/api/sessions/${today.id}/join`, {});
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const p = await b.playerPage('Parker', { width, scheme, height: 1000 });
          const btn = p.page.locator('[data-gd-court]').first();
          await btn.waitFor({ timeout: 10000 });
          for (const size of ['100%', '125%', '150%']) {
            await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await p.page.waitForTimeout(250);
            const m = await btn.evaluate((e) => {
              const svg = e.querySelector('svg[data-icon="court"]');
              if (!svg) return null;
              const s = svg.getBoundingClientRect();
              const tns = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
              const r = document.createRange();
              r.setStart(tns[0], 0);
              r.setEnd(tns[tns.length - 1], tns[tns.length - 1].length);
              const t = r.getBoundingClientRect();
              return { w: s.width, dY: (s.top + s.bottom) / 2 - (t.top + t.bottom) / 2, gap: t.left - s.right, text: e.textContent.trim() };
            });
            const tag = `${width} ${scheme} ${size} ${JSON.stringify(m)}`;
            assert(m, `no court icon: ${width} ${scheme}`);
            assert(/^Court \d+$/.test(m.text), `the words: ${tag}`);
            assert(Math.abs(m.w - 19) < 0.5, `not 19 px: ${tag}`);
            assert(Math.abs(m.dY) <= 0.5, `not centered: ${tag}`);
            assert(m.gap >= 2, `touches the words: ${tag}`);
          }
          await p.page.evaluate(() => (document.documentElement.style.fontSize = ''));
          if (width !== 320) await p.page.locator('[data-game-day-buttons]').first().screenshot({ path: path.join(SHOTS, `B-court-${width}-${scheme}.png`) });
          assert(!p.errors.length, p.errors.join('; '));
          await p.ctx.close();
        }
      }
    });

    await check('C the TONIGHT / TMRW tile: the band flush at the top, air above the number, 58 px (Zip 198); 320/390/420, light and dark', async () => {
      await b.stage('zip121_autoin');
      for (const [label, clock] of [['TONIGHT', null], ['TMRW', '2026-12-02T15:00:00.000Z']]) {
        if (clock) await b.setClock(Date.parse(clock));
        for (const width of [420, 390, 320]) {
          for (const scheme of ['light', 'dark']) {
            const a = await b.adminHome({ width, scheme, height: 1000 });
            const tile = a.page.locator('.hw-row .tile.day-tonight, .hw-row .tile.day-tomorrow').first();
            await tile.waitFor({ timeout: 10000 });
            const m = await tile.evaluate((t) => {
              const r = t.getBoundingClientRect();
              const tag = t.querySelector('.day-tag').getBoundingClientRect();
              const day = t.querySelector('.day').getBoundingClientRect();
              return { text: t.innerText.replace(/\s+/g, ' '), h: Math.round(r.height), top: +(tag.top - r.top).toFixed(1), air: +(day.top - tag.bottom).toFixed(1) };
            });
            const tag = `${label} ${width} ${scheme} ${JSON.stringify(m)}`;
            assert(new RegExp(label).test(m.text), `not the ${label} tile: ${tag}`);
            assert(m.top <= 1, `the band is not flush at the top: ${tag}`);
            assert(m.air >= 3, `no air above the number: ${tag}`);
            assert(m.h === 58, `the tile height changed: ${tag}`);
            await tile.screenshot({ path: path.join(SHOTS, `C-tile-${label}-${width}-${scheme}.png`) });
            assert(!a.errors.length, a.errors.join('; '));
            await a.ctx.close();
          }
        }
      }
      await b.setClock(Date.parse('2026-12-03T15:00:00.000Z'));
    });

    await check('E the gear menu’s Check-in: 4+ with someone owing says Pay to confirm; under 4 says Only N in', async () => {
      await b.stage('zip121_autoin');
      const a = await b.adminHome({ width: 390, height: 1400 });
      const cards = a.page.locator('article[id^="session-"]');
      const n = await cards.count();
      const seen = {};
      for (let i = 0; i < n && Object.keys(seen).length < 2; i++) {
        const card = cards.nth(i);
        const menu = card.getByRole('button', { name: /^Game menu for/ });
        if (!(await menu.count())) continue;
        await card.scrollIntoViewIfNeeded();
        await menu.click();
        const tg = a.page.getByRole('menuitem', { name: 'Text the group', exact: true });
        if (!(await tg.count())) {
          await a.page.keyboard.press('Escape');
          continue;
        }
        await tg.click();
        const link = a.page.locator('[data-text="checkin"] a, [data-text="need"] a').first();
        if (await link.count()) {
          const body = decodeURIComponent(/[?&]body=([^&]*)/.exec(await link.getAttribute('href'))[1]);
          const kind = /^Pickleball .+!\nOnly \d+ in\. We need \d+ more or we cancel the court (tonight|now|soon)\.\n\n\S+$/.test(body)
            ? 'B'
            : /^Pickleball .+!\nStill in\? Pay to confirm\.\nCan’t make it\? Let me know\.\n\nStill owe: .+\n\n\S+$/.test(body)
              ? 'A'
              : /Only \d+ in|Pay to confirm/.test(body)
                ? 'bad'
                : 'other';
          assert(kind !== 'bad', `a Check-in text off the new words: ${JSON.stringify(body)}`);
          assert(!/ASAP/.test(body), `ASAP: ${JSON.stringify(body)}`);
          if ((kind === 'A' || kind === 'B') && !seen[kind]) {
            seen[kind] = body;
            await a.page.locator('.menu-texts').screenshot({ path: path.join(SHOTS, `E-checkin-${kind}-390.png`) }).catch(() => {});
          }
        }
        await a.page.keyboard.press('Escape');
        await a.page.waitForTimeout(250);
      }
      assert(Object.keys(seen).length >= 1, 'no Check-in text in any gear menu');
      assert(!a.errors.length, a.errors.join('; '));
      await a.ctx.close();
    });

    await check('F Settings: every section closed each time it opens; a tap opens and closes in place; nothing remembered; 320/420, light and dark', async () => {
      for (const width of [420, 320]) {
        for (const scheme of ['light', 'dark']) {
          const a = await b.adminHome({ width, scheme, height: 1000 });
          // An older build's saved list: cleared, and it opens nothing.
          await a.page.evaluate(() => localStorage.setItem('pb_settings_open', JSON.stringify(['schedule', 'advanced'])));
          const toSettings = async () => {
            await a.page.getByRole('navigation', { name: 'Organizer sections' }).getByRole('button', { name: /^Settings/ }).click();
            await a.page.locator('details.set-sect').first().waitFor({ timeout: 10000 });
          };
          const openCount = () => a.page.locator('details.set-sect[open]').count();
          await toSettings();
          assert((await openCount()) === 0, `${width} ${scheme}: a section opened by itself`);
          assert((await a.page.evaluate(() => localStorage.getItem('pb_settings_open'))) === null, 'the old saved list is still on the phone');
          const sect = a.page.locator('details.set-sect').first();
          const id = await sect.getAttribute('data-section');
          const y0 = (await sect.boundingBox()).y;
          await sect.locator('> summary').click();
          await a.page.waitForTimeout(300);
          assert((await sect.getAttribute('open')) !== null, `${id} did not open`);
          assert(Math.abs((await sect.boundingBox()).y - y0) <= 1, `${id} moved when it opened`);
          if (width === 420 || scheme === 'light') await a.page.screenshot({ path: path.join(SHOTS, `F-settings-open-${width}-${scheme}.png`) });
          await sect.locator('> summary').click();
          await a.page.waitForTimeout(300);
          assert((await openCount()) === 0, `${id} did not close`);
          // Open one, leave the page and come back: closed. Open one and reload: closed.
          await sect.locator('> summary').click();
          await a.page.getByRole('navigation', { name: 'Organizer sections' }).getByRole('button', { name: /^Home/ }).click();
          await a.page.waitForTimeout(400);
          await toSettings();
          assert((await openCount()) === 0, `${width} ${scheme}: open again after leaving the page`);
          await a.page.locator('details.set-sect').first().locator('> summary').click();
          await a.page.reload();
          await a.page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
          await toSettings();
          assert((await openCount()) === 0, `${width} ${scheme}: open again after a reload`);
          assert((await a.page.evaluate(() => Object.keys(localStorage).filter((k) => /settings_open|section/i.test(k)))).length === 0, 'something saved on the phone');
          await a.page.screenshot({ path: path.join(SHOTS, `F-settings-closed-${width}-${scheme}.png`) });
          await b.noWider(a.page, `F ${width} ${scheme}`);
          assert(!a.errors.length, a.errors.join('; '));
          await a.ctx.close();
        }
      }
    });

    await check('G Tournament test: only "131: cleanup (start here)"; tapping it sets up tonight (Parker, Quinn, Vic, Court 4) with the steps; 320/420 light and dark', async () => {
      for (const [width, scheme] of [[420, 'light'], [420, 'dark'], [320, 'light'], [320, 'dark']]) {
        const a = await b.adminHome({ width, scheme, height: 1400 });
        await a.page.locator('[data-tm-test-row="home"]').click();
        await a.page.locator('[data-tm-test-current]').waitFor({ timeout: 10000 });
        const now = await a.page.locator('[data-tm-test-current] [data-tm-stage]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tm-stage')));
        // A later zip takes the top list (THIS_ZIP; Zip 133 did): then 131's stages sit behind the small "All tests" link.
        const later = now.join(',') !== 'zip131_start,zip131_late_drop';
        if (later) {
          assert(!now.includes('zip131_start'), `the short list: ${now}`);
          await a.page.locator('[data-tm-test-all-link]').click();
        } else {
          assert((await a.page.locator('[data-tm-stage]').count()) === 2, 'another stage before All tests');
          assert((await a.page.locator('[data-tm-steps] li').count()) === 9, 'six steps for start here, three for the late drop');
        }
        const btn = a.page.locator('[data-tm-stage="zip131_start"]').first();
        assert(flat(await btn.innerText()) === '131: cleanup (start here)', 'the label');
        await btn.click();
        await a.page.locator('.toast-msg', { hasText: '131: cleanup (start here): ready' }).waitFor({ timeout: 20000 });
        await b.noWider(a.page, `G ${width} ${scheme}`);
        await a.page.locator('[data-tm-test-current]').screenshot({ path: path.join(SHOTS, `G-start-here-${width}-${scheme}.png`) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
      // What the stage set up: Parker's game day card with Court 4, and the Check-in with the pay line.
      const p = await b.playerPage('Parker', { width: 390 });
      const court = p.page.locator('[data-gd-court="4"]');
      await court.waitFor({ timeout: 10000 });
      assert((await court.locator('svg[data-icon="court"]').count()) === 1, 'no court icon on Parker’s card');
      await p.ctx.close();
      const made = await b.stage('zip131_start');
      assert(made.ok && made.joined === 3 && made.game, `the stage: ${JSON.stringify(made)}`);
      const tonight = { id: made.game };
      const a = await b.adminHome({ width: 390, height: 1400 });
      const card = a.page.locator(`article[id="session-${tonight.id}"]`);
      await card.scrollIntoViewIfNeeded();
      await card.getByRole('button', { name: /^Game menu for/ }).click();
      await a.page.getByRole('menuitem', { name: 'Text the group', exact: true }).click();
      const href = await a.page.locator('[data-text="checkin"] a').getAttribute('href');
      const body = decodeURIComponent(/[?&]body=([^&]*)/.exec(href)[1]);
      assert(/^Pickleball (tonight|tomorrow) @ 8pm!\nStill in\? Pay to confirm\.\nCan’t make it\? Let me know\.\n\nStill owe: .+\n\n\S+$/.test(body), `the Check-in: ${JSON.stringify(body)}`);
      assert(!a.errors.length, a.errors.join('; '));
      await a.ctx.close();
    });
  } finally {
    await b.close();
  }
}

async function round4() {
  // Sat Dec 5, 2:00 PM Eastern: tonight's game at 8 PM.
  const b = await boot({ name: 'zip131c', port: PORT + 2000 /* not + 2: that is the next script's port in the full run */, seedIso: '2026-12-05T14:00:00.000Z', nowMs: Date.parse('2026-12-05T19:00:00.000Z') });
  const moneyTab = async (page) => {
    await page.getByRole('navigation', { name: 'Organizer sections' }).getByRole('button', { name: /^Money/ }).click();
    await page.locator('.mrw-game').first().waitFor({ timeout: 10000 });
  };
  try {
    await check('H an open late drop is on the Late drop card only; Remind leaves it out; Money keeps Mark paid', async () => {
      const st = await b.stage('zip131_late_drop');
      assert(st.game && st.vic, `the stage: ${JSON.stringify(st)}`);
      const v = await b.phone('Vic');
      assert((await v.post(`/api/sessions/${st.game}/use-credit`, {})).body.usedCents === 300, 'the $3 credit');
      const out = await v.post(`/api/sessions/${st.game}/withdraw`, {});
      assert(out.body.lateFee && out.body.lateFee.cents === 1100 && out.body.lateFee.paid === false, `the drop: ${JSON.stringify(out.body)}`);
      await v.ctx.close();
      for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [320, 'light'], [420, 'dark']]) {
        const a = await b.adminHome({ width, scheme, height: 1600 });
        await a.page.goto(a.page.url().split('?')[0] + '?alerts=all');
        const owed = a.page.locator(`[data-vr-card="${st.game}"]`);
        await owed.waitFor({ timeout: 10000 });
        const owedText = flat(await owed.innerText());
        assert(/2 haven’t paid/.test(owedText) && !/Vic/.test(owedText), `the hasn't paid card: ${owedText}`);
        const late = a.page.locator('[data-late-drop]', { hasText: 'owes $11' });
        assert((await late.count()) === 1 && /Vic/.test(await late.innerText()), 'the Late drop card shows Vic owing $11');
        await b.noWider(a.page, `H ${width} ${scheme}`);
        if (width === 390) {
          await owed.scrollIntoViewIfNeeded();
          await a.page.screenshot({ path: path.join(SHOTS, `H-home-${scheme}.png`), fullPage: true });
          await owed.locator('[data-vr-remind]').click();
          const rows = await a.page.locator('dialog[open] [data-remind-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-remind-row')));
          assert(rows.length > 0 && !rows.includes('Vic'), `Remind rows: ${rows}`);
          await a.page.keyboard.press('Escape');
          await moneyTab(a.page);
          const game = a.page.locator(`.mrw-game[data-session="${st.game}"]`);
          if ((await game.getAttribute('data-open')) !== 'yes') await game.locator('button').first().click();
          const remind = flat(await game.locator('[data-remind]').innerText());
          assert(remind === 'Remind (2)', `Money Remind: ${remind}`);
          const vic = game.locator('li', { hasText: 'Vic' }).filter({ hasText: 'owes $11' });
          assert((await vic.getByRole('button', { name: /Mark paid/ }).count()) === 1, 'Vic keeps Mark paid on Money');
          await a.page.screenshot({ path: path.join(SHOTS, `H-money-${scheme}.png`), fullPage: true });
          if (scheme === 'dark') {
            await vic.getByRole('button', { name: /Mark paid/ }).click();
            await a.page.waitForFunction(async ([id]) => {
              const d = await (await fetch('/api/admin/dashboard')).json();
              const r = d.sessions.find((x) => x.id === id).roster.find((x) => x.name === 'Vic');
              return r && r.paymentStatus === 'paid';
            }, [st.game], { timeout: 10000 });
          }
        }
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });

    await check('I Money > Games: tonight first, and still first once everyone paid', async () => {
      const st = await b.stage('zip131_start');
      for (const [width, scheme] of [[420, 'light'], [420, 'dark'], [320, 'light'], [320, 'dark']]) {
        const a = await b.adminHome({ width, scheme, height: 1400 });
        await moneyTab(a.page);
        const first = await a.page.locator('.mrw-games .mrw-game').first().getAttribute('data-session');
        assert(first === st.game, `the first game: ${first}`);
        if (width === 420 && scheme === 'light') {
          const game = a.page.locator(`.mrw-game[data-session="${st.game}"]`);
          if ((await game.getAttribute('data-open')) !== 'yes') await game.locator('button').first().click();
          for (let i = 0; i < 6; i++) {
            const btn = game.getByRole('button', { name: /^Mark paid/ }).first();
            if (!(await btn.count())) break;
            await btn.click();
            await a.page.waitForTimeout(700);
          }
          await a.page.reload();
          await moneyTab(a.page);
          const g2 = a.page.locator(`.mrw-game[data-session="${st.game}"]`);
          assert((await a.page.locator('.mrw-games .mrw-game').first().getAttribute('data-session')) === st.game, 'tonight is still first once paid');
          assert((await g2.getAttribute('data-kind')) !== null, 'tonight is in the main list');
        }
        await b.noWider(a.page, `I ${width} ${scheme}`);
        await a.page.screenshot({ path: path.join(SHOTS, `I-money-${width}-${scheme}.png`) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });

    await check('J the sync answers "Is the court booked for the new time?": asks at 7:30 PM (calendar says 8 PM), not when moved back to 8 PM', async () => {
      const st = await b.stage('zip131_start');
      for (const [t, asks, scheme] of [['19:30', 1, 'light'], ['20:00', 0, 'dark']]) {
        const a = await b.adminHome({ width: 390, scheme, height: 1200 });
        await a.page.locator(`#session-${st.game}`).getByRole('button', { name: /^Game menu for/ }).click();
        await a.page.getByRole('menuitem', { name: 'Edit game' }).click();
        const sheet = a.page.locator('dialog[open]');
        await sheet.locator('[data-bh-start]').click();
        const grid = a.page.locator('.bh-grid-sheet [data-bh-grid]');
        await grid.waitFor({ timeout: 5000 });
        await grid.locator(`[data-chip="${t}"]`).click();
        await grid.waitFor({ state: 'detached', timeout: 5000 });
        await a.page.waitForTimeout(450);
        await sheet.getByRole('button', { name: 'Save', exact: true }).click();
        await a.page.waitForFunction(() => /^Moved/.test(document.querySelector('dialog[open] h2')?.textContent || ''), null, { timeout: 15000 });
        await a.page.waitForTimeout(800);
        const q = await a.page.locator('dialog[open]').getByText('Is the court booked for the new time?').count();
        assert(q === asks, `${t}: the question shows ${q} times`);
        await a.page.screenshot({ path: path.join(SHOTS, `J-moved-${t.replace(':', '')}-${scheme}.png`) });
        assert(!a.errors.length, a.errors.join('; '));
        await a.ctx.close();
      }
    });
  } finally {
    await b.close();
  }
}

async function teamNames() {
  const b = await boot({ name: 'zip131b', port: PORT + 1, seedIso: '2026-11-30T14:00:00.000Z', nowMs: Date.parse('2026-12-01T01:00:00.000Z') });
  try {
    await check('D the big team names on the night screen never cut at 320, text 125 and 150%', async () => {
      for (const st of ['zip112_round2', 'zip112_round4']) {
        await b.stage(st);
        for (const who of ['Reese', 'Alex', 'Vic']) {
          const p = await b.playerPage(who, { width: 320, height: 2000 });
          for (const size of ['125%', '150%']) {
            await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await p.page.waitForTimeout(300);
            const cut = await p.page.evaluate(() =>
              [...document.querySelectorAll('.tc-gd-vs-big .tc-gd-tn, .tc-gd-vs-big .tc-gd-tn *')]
                .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible')
                .map((e) => e.textContent.trim()),
            );
            assert(cut.length === 0, `${st} ${who} ${size}: cut ${JSON.stringify(cut)}`);
          }
          assert(!p.errors.length, p.errors.join('; '));
          await p.ctx.close();
        }
      }
    });
  } finally {
    await b.close();
  }
}

(async () => {
  await cardsAndCourt();
  await round4();
  await teamNames();
  console.log(`\nzip131: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
