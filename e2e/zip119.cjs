/* Zip 119 (🎾119.late arrivals): Running late on the organizer's night card, Might be late on the teams card, the players' cards.
 *
 *   node e2e/zip119.cjs            (ZIP119_SHOTS=all: every width, scheme and text size into .data/zip119-shots; default: 390 and 320 only)
 *
 * The preview's calm world on a local server, the clock on Wed Dec 2, 2026, 8:02 PM Eastern, stages "119: late arrivals".
 *   A  zip119_four_late at 320 / 375 / 390 / 420 / 440 x light and dark x text 100 / 125 / 150 %: the quiet row "Pause | Running late | Player
 *      left" on one line (at 100 %; with large text on a narrow phone it may take two lines, never breaking a word), the amber "Running late: Parker + Quinn" with They're here and Not coming, Court 1 gray "Waiting" with "Starts when
 *      they arrive", Court 2 playing. Nothing wider than the screen, every button 44 px or taller, no script errors.
 *   B  Running late opens "Who is running late?" (one button per team still to play, Never mind); Never mind closes it.
 *   C  Not coming asks "Are you sure?"; No closes it. They're here: the amber line goes, Court 1 plays Net Ninjas vs Third Shot Gang.
 *   D  zip119_five: both courts play, no Waiting box.
 *   E  zip119_am_late: the amber line names one player; the picker has a button per player, three a row.
 *   F  zip119_nudge: "Still waiting. 15 min." on the organizer card; Parker's phone does not say it.
 *   G  zip119_maybe: the teams card, Third Shot Gang "Might be late · sits first", the others "Might be late".
 *   H  zip119_players at the same widths, light and dark: Parker "Your game waits for you", Vic "Waiting on Third Shot Gang" and the Late tag on his game.
 * Screenshots: .data/zip119-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip119-shots');
const ALL = process.env.ZIP119_SHOTS === 'all';
const NOW = Date.parse('2026-12-03T01:02:00.000Z'); // Wed Dec 2, 8:02 PM Eastern
const WIDTHS = [320, 375, 390, 420, 440];
const SCHEMES = ['light', 'dark'];
const SIZES = ['100%', '125%', '150%'];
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

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip119', port: Number(process.env.E2E_PORT) || 5519, seedIso: '2026-12-02T14:00:00.000Z', nowMs: NOW });
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`), fullPage: true });
  const keep = (width, size) => ALL || ((width === 390 || width === 320) && size !== '125%');
  /** The organizer's Home with the night card on it. */
  async function home(opts = {}) {
    const a = await b.adminHome(opts);
    await a.page.locator('[data-nc]').first().waitFor({ timeout: 20000 });
    await a.page.waitForTimeout(400);
    return a;
  }
  /** The published Teams card, unfolded (it starts folded once the teams are out). */
  async function openTeams(page) {
    const t = page.locator('[data-tm-teams-toggle]').first();
    await t.waitFor({ timeout: 20000 });
    if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
    await page.waitForTimeout(300);
  }
  /** Every button of the card 44 px or taller, nothing in it wider than the card. */
  async function cardSound(page, what) {
    await b.noWider(page, what);
    const bad = await page.evaluate(() => {
      const out = [];
      const card = document.querySelector('[data-nc]');
      const box = card.getBoundingClientRect();
      for (const btn of card.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.height < 43.5) out.push(`short: ${btn.textContent.trim()} ${r.height}`);
        if (r.right > box.right + 0.5 || r.left < box.left - 0.5) out.push(`outside: ${btn.textContent.trim()}`);
      }
      for (const e of card.querySelectorAll('.nc-late *, .nc-wait *, .nc-quiet-row *')) if (e.scrollWidth > e.clientWidth + 1) out.push(`cut: ${e.className} ${e.textContent.trim()}`);
      // No word broken in the middle: every word of a button (and the late and waiting lines) sits on one line.
      for (const el of card.querySelectorAll('button, .nc-late-name, .nc-wait-teams')) {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const re = /[^\s]+/g;
          for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
            const r = document.createRange();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
            if (tops.size > 1) out.push(`broken word: ${m[0]}`);
          }
        }
      }
      return out;
    });
    assert(bad.length === 0, `${what}: ${bad.join(' | ')}`);
  }
  try {
    await b.stage('zip119_four_late');
    await check('A the late team on the night card (5 widths x light/dark x 100/125/150 %)', async () => {
      for (const width of WIDTHS)
        for (const scheme of SCHEMES) {
          const a = await home({ width, scheme });
          const { page } = a;
          for (const size of SIZES) {
            await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await page.waitForTimeout(150);
            const what = `${width} ${scheme} ${size}`;
            const late = flat(await page.locator('[data-nc-late]').innerText());
            assert(late.includes('Running late: Parker + Quinn'), `${what}: amber line: ${late}`);
            assert(/They.re here/.test(late) && late.includes('Not coming'), `${what}: the two buttons: ${late}`);
            const c1 = flat(await page.locator('[data-nc-court="1"]').innerText());
            assert(c1.includes('Waiting') && c1.includes('Starts when they arrive'), `${what}: Court 1 waits: ${c1}`);
            const c2 = flat(await page.locator('[data-nc-court="2"]').innerText());
            assert(!c2.includes('Waiting'), `${what}: Court 2 plays: ${c2}`);
            assert(!flat(await page.locator('[data-nc]').innerText()).includes('Sitting'), `${what}: the waiting teams are not Sitting (picture 3)`);
            const quiet = await page.locator('.nc-quiet-3 .nc-quiet').evaluateAll((xs) => xs.map((x) => [x.textContent.trim(), Math.round(x.getBoundingClientRect().top)]));
            assert(quiet.map((q) => q[0]).join('|') === 'Pause|Running late|Player left', `${what}: quiet row ${JSON.stringify(quiet)}`);
            if (size === '100%') assert(new Set(quiet.map((q) => q[1])).size === 1, `${what}: the quiet row on one line`);
            await cardSound(page, what);
            if (keep(width, size)) await shot(page, `A-four-late-${width}-${scheme}-${size.replace('%', '')}`);
          }
          assert(a.errors.length === 0, `script errors: ${a.errors.join(' | ')}`);
          await a.ctx.close();
        }
    });
    await check('B Who is running late? one button per team, Never mind', async () => {
      for (const width of [320, 390]) {
        const a = await home({ width });
        await a.page.locator('[data-nc-running-late]').click();
        const who = a.page.locator('[data-nc-who]');
        await who.waitFor();
        const picks = await who.locator('[data-nc-who-pick]').allInnerTexts();
        assert(picks.length === 3 && !picks.some((p) => p.includes('Parker')), `three teams still to mark: ${picks.join(' | ')}`);
        await cardSound(a.page, `picker ${width}`);
        await shot(a.page, `B-picker-${width}`);
        await who.locator('[data-nc-who-never]').click();
        assert((await a.page.locator('[data-nc-who]').count()) === 0, 'Never mind closes it');
        await a.ctx.close();
      }
    });
    await check("C Not coming asks first; They're here puts the held game on Court 1", async () => {
      const a = await home({ width: 390 });
      await a.page.locator('[data-nc-out]').click();
      assert(flat(await a.page.locator('[data-nc-late]').innerText()).includes('Are you sure?'), 'Are you sure?');
      await shot(a.page, 'C-not-coming-ask-390');
      await a.page.locator('[data-nc-out-no]').click();
      await a.page.locator('[data-nc-here]').click();
      await a.page.waitForFunction(() => !document.querySelector('[data-nc-late]'), null, { timeout: 15000 });
      await a.page.waitForTimeout(500);
      const c1 = flat(await a.page.locator('[data-nc-court="1"]').innerText());
      assert(!c1.includes('Waiting') && /Net Ninjas|Vic/.test(c1) && /Third Shot Gang|Parker/.test(c1), `Court 1 plays them: ${c1}`);
      await shot(a.page, 'C-here-390');
      await a.ctx.close();
    });
    await check('D five teams: one late, both courts play', async () => {
      await b.stage('zip119_five');
      const a = await home({ width: 390 });
      assert((await a.page.locator('[data-nc-waiting]').count()) === 0, 'no Waiting box');
      assert(flat(await a.page.locator('[data-nc-late]').innerText()).includes('Parker + Quinn'), 'amber line');
      await cardSound(a.page, 'five 390');
      await shot(a.page, 'D-five-390');
      await a.ctx.close();
    });
    await check('E Americano: one player late, a button per player', async () => {
      await b.stage('zip119_am_late');
      for (const scheme of SCHEMES) {
        const a = await home({ width: 390, scheme });
        assert((await a.page.locator('[data-nc-late]').count()) === 1, 'one amber line');
        await shot(a.page, `E-am-late-390-${scheme}`);
        await a.page.locator('[data-nc-running-late]').click();
        assert((await a.page.locator('.nc-who-3 [data-nc-who-pick]').count()) >= 3, 'a button per player, three a row');
        await cardSound(a.page, `am picker ${scheme}`);
        await shot(a.page, `E-am-picker-390-${scheme}`);
        await a.ctx.close();
      }
      const a = await home({ width: 320 });
      await a.page.locator('[data-nc-running-late]').click();
      for (const size of SIZES) {
        await a.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        await a.page.waitForTimeout(150);
        await cardSound(a.page, `am picker 320 ${size}`);
        await shot(a.page, `E-am-picker-320-${size.replace('%', '')}`);
      }
      await a.ctx.close();
    });
    await check('F the 15 minute nudge, on the organizer card only', async () => {
      await b.stage('zip119_nudge');
      for (const scheme of SCHEMES) {
        const a = await home({ width: 390, scheme });
        assert(flat(await a.page.locator('[data-nc-nudge]').innerText()) === 'Still waiting. 15 min.', 'nudge words');
        await shot(a.page, `F-nudge-390-${scheme}`);
        await a.ctx.close();
      }
      const p = await b.playerPage('Parker', { width: 390 });
      assert(!flat(await p.page.locator('body').innerText()).includes('Still waiting'), 'no nudge on a phone');
      await p.ctx.close();
    });
    await check('G Might be late on the teams card', async () => {
      await b.stage('zip119_maybe');
      for (const width of [320, 390]) {
        for (const scheme of SCHEMES) {
          const a = await b.adminHome({ width, scheme });
          await openTeams(a.page);
          await a.page.locator('.mb-chip').first().waitFor({ timeout: 20000 });
          const chips = await a.page.locator('.mb-chip').allInnerTexts();
          assert(chips.length === 5, `a chip per team: ${chips.length}`);
          assert(chips.filter((c) => c.includes('sits first')).length === 1, `one sits first: ${chips.join(' | ')}`);
          await b.noWider(a.page, `maybe ${width} ${scheme}`);
          const short = await a.page.locator('.mb-chip').evaluateAll((xs) => xs.filter((x) => x.getBoundingClientRect().height < 43.5).length);
          assert(short === 0, 'chips 44 px');
          await a.page.locator('.mb-on').first().scrollIntoViewIfNeeded();
          await shot(a.page, `G-maybe-${width}-${scheme}`);
          await a.ctx.close();
        }
      }
    });
    await check("H the players' screens (5 widths x light/dark, text 100/150 %)", async () => {
      await b.stage('zip119_players');
      for (const width of WIDTHS)
        for (const scheme of SCHEMES)
          for (const [who, title] of [
            ['Parker', 'Your game waits for you'],
            ['Vic', 'Waiting on Third Shot Gang'],
          ]) {
            const p = await b.playerPage(who, { width, scheme });
            for (const size of ['100%', '150%']) {
              await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
              await p.page.waitForTimeout(150);
              const card = flat(await p.page.locator('.tc-gd-latecard').innerText());
              assert(card.includes(title), `${who} ${width} ${scheme}: ${card}`);
              await b.noWider(p.page, `${who} ${width} ${scheme} ${size}`);
              if (keep(width, size)) await shot(p.page, `H-${who}-${width}-${scheme}-${size.replace('%', '')}`);
            }
            // Picture 6: the Late tag sits on the opponent's game (Vic's game vs Third Shot Gang).
            if (who === 'Vic') assert((await p.page.locator('.tc-gd-tag-late').count()) >= 1, 'the Late tag');
            assert(p.errors.length === 0, `script errors: ${p.errors.join(' | ')}`);
            await p.ctx.close();
          }
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip119: ${passed} passed, ${failed} failed. Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
