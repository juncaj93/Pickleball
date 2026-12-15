/* Zip 155 (🎾155.cleanup), items 1 and 3, in a real browser on the preview's calm world (same start as e2e/zip126.cjs).
 *
 *   node e2e/zip155-score.cjs
 *
 *   A  Americano score sheet (stage zip71_am, Vic, Round 1): opens with Vic's team at 11 and the other at 0; Vic's + is grayed at 11 (it still hears
 *      a tap); the other side's + stops at 10; lowering Vic's score lets the other side reach 11 but never both 11; typing 40 or 11 for both is
 *      clamped; the note "Americano games stop at 11, no win by 2." shows on the first tap on a grayed + and never again for that game (also after a
 *      reload); 11 to 10 submits and the server keeps it.
 *   B  Locked doubles keeps today's rules: the sheet opens on 11 to 0 and + still works past 11 (up to 30), no note.
 *   C  Sign up step 1 for a player with NO tournament history (a new player Alex knows): Rec set shows RECOMMENDED; no Rec shows none.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env.E2E_SHOTS || path.join(ROOT, '.data', 'zip155-shots');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip155', port: Number(process.env.E2E_PORT) || 5499 });
  const num = (page, id) => page.locator(`[data-tc-score-num="${id}"]`).inputValue();
  const tap = async (page, kind, id, n = 1) => {
    for (let i = 0; i < n; i++) {
      await page.locator(`[data-tc-score-${kind}="${id}"]`).click({ force: true });
      await page.waitForTimeout(120);
    }
  };
  const plusGray = (page, id) => page.locator(`[data-tc-score-plus="${id}"]`).evaluate((el) => el.getAttribute('aria-disabled') === 'true' || el.disabled);
  const NOTE = 'Americano games stop at 11, no win by 2.';
  try {
    await check('A Americano sheet: opens 11 to 0, + grayed at 11, the other side stops at 10, never both 11, the note shows once', async () => {
      await b.stage('zip71_am');
      const p = await b.playerPage('Vic', { reducedMotion: 'reduce' });
      await p.page.locator('[data-tc-enter-score]').first().click();
      await p.page.locator('[data-tc-score-sheet]').waitFor();
      assert((await num(p.page, 'mine')) === '11' && (await num(p.page, 'theirs')) === '0', `opens ${await num(p.page, 'mine')} to ${await num(p.page, 'theirs')}`);
      assert(await plusGray(p.page, 'mine'), 'mine + not grayed at 11');
      assert(!(await plusGray(p.page, 'theirs')), 'their + grayed at 0');
      assert((await p.page.locator('[data-tc-cap-note]').count()) === 0, 'note before any tap');
      // The other side goes up to 10 and stops.
      await tap(p.page, 'plus', 'theirs', 12);
      assert((await num(p.page, 'theirs')) === '10', `theirs ${await num(p.page, 'theirs')}`);
      assert(await plusGray(p.page, 'theirs'), 'their + not grayed at 10');
      // The first tap on a grayed + showed the note, once.
      const notes = await p.page.locator('[data-tc-cap-note]').count();
      assert(notes === 1 && flat(await p.page.locator('[data-tc-cap-note]').innerText()) === NOTE, `note x${notes}`);
      await p.page.screenshot({ path: path.join(SHOTS, 'A-sheet-390.png') });
      // Mine is at 11, theirs 10: mine can come down, then theirs can reach 11, and mine's + stops at 10.
      await tap(p.page, 'minus', 'mine');
      assert((await num(p.page, 'mine')) === '10', 'mine 10');
      assert(!(await plusGray(p.page, 'theirs')), 'their + still grayed after lowering mine');
      await tap(p.page, 'plus', 'theirs');
      assert((await num(p.page, 'theirs')) === '11', 'theirs 11');
      assert(await plusGray(p.page, 'mine'), 'mine + not grayed at 10 against 11');
      // Typing past the cap or making both 11 is clamped.
      await p.page.locator('[data-tc-score-num="mine"]').fill('40');
      assert((await num(p.page, 'mine')) === '10', `typed 40 gave ${await num(p.page, 'mine')}`);
      await p.page.locator('[data-tc-score-num="mine"]').fill('11');
      assert((await num(p.page, 'mine')) === '10', 'both 11 allowed by typing');
      await p.ctx.close();
    });

    await check('A2 the note is once per game per person: not again when the sheet is reopened or the page reloaded; Submit 11 to 10 is saved', async () => {
      await b.stage('zip71_am');
      const p = await b.playerPage('Vic', { reducedMotion: 'reduce' });
      const open = async () => {
        await p.page.locator('[data-tc-enter-score]').first().click();
        await p.page.locator('[data-tc-score-sheet]').waitFor();
        await p.page.waitForTimeout(300);
      };
      await open();
      await p.page.locator('[data-tc-score-plus="mine"]').click({ force: true });
      assert((await p.page.locator('[data-tc-cap-note]').count()) === 1, 'the first tap showed no note');
      await p.page.keyboard.press('Escape');
      await p.page.locator('[data-tc-score-sheet]').waitFor({ state: 'detached' });
      await open();
      await p.page.locator('[data-tc-score-plus="mine"]').click({ force: true });
      assert((await p.page.locator('[data-tc-cap-note]').count()) === 0, 'the note showed a second time for the same game');
      await p.page.keyboard.press('Escape');
      await p.page.reload();
      await p.page.locator('[data-tc-enter-score]').first().waitFor();
      await open();
      await p.page.locator('[data-tc-score-plus="mine"]').click({ force: true });
      assert((await p.page.locator('[data-tc-cap-note]').count()) === 0, 'the note came back after a reload');
      await tap(p.page, 'plus', 'theirs', 10);
      await p.page.locator('[data-tc-score-submit]').click();
      await p.page.waitForTimeout(6500);
      const g = (await b.call('GET', '/api/admin/dashboard')).tournament.rounds.games.find((x) => x.scoreA !== null);
      assert(g && Math.max(g.scoreA, g.scoreB) === 11 && Math.min(g.scoreA, g.scoreB) === 10, `saved ${JSON.stringify(g && [g.scoreA, g.scoreB])}`);
      await p.ctx.close();
    });

    await check('B Locked doubles keeps today: opens 11 to 0 and + still goes past 11, no note', async () => {
      await b.stage('zip72_scores');
      const p = await b.playerPage('Vic', { reducedMotion: 'reduce' });
      await p.page.locator('[data-tc-enter-score]').first().click();
      await p.page.locator('[data-tc-score-sheet]').waitFor();
      assert((await num(p.page, 'mine')) === '11', `opens ${await num(p.page, 'mine')}`);
      await tap(p.page, 'plus', 'mine', 3);
      assert((await num(p.page, 'mine')) === '14', `mine ${await num(p.page, 'mine')}`);
      assert((await p.page.locator('[data-tc-cap-note]').count()) === 0, 'the Americano note showed in Locked doubles');
      await p.ctx.close();
    });

    await check('C Sign up: a player with no history and a Rec shows RECOMMENDED; with no Rec, none', async () => {
      await b.stage('zip126_signup');
      const players = (await b.call('GET', '/api/admin/dashboard')).players;
      // A player the stage gave no tournament history (Zoe in the calm cast), her Rec set through the organizer's own call.
      // A new player Alex knows: added now, so no finished tournament.
      await b.call('POST', '/api/admin/players', { name: 'Kai' });
      const who = 'Kai';
      const id = (await b.call('GET', '/api/admin/dashboard')).players.find((x) => x.name === who).id;
      void players;
      const open = async () => {
        const p = await b.playerPage(who, { reducedMotion: 'reduce' });
        await p.page.locator('[data-tc-signup]').first().click();
        await p.page.locator('[data-tm-step="1"]').waitFor({ timeout: 5000 });
        await p.page.waitForTimeout(450);
        return p;
      };
      await b.call('POST', '/api/admin/rec', { playerId: id, level: 350 });
      let p = await open();
      if ((await p.page.locator('[data-tm-previous]').count()) > 0) {
        await p.ctx.close();
        throw new Error(`${who} has a previous level in this stage; pick another no-history player`);
      }
      const tags = await p.page.locator('[data-tm-recommended]').evaluateAll((els) => els.map((e) => e.getAttribute('data-level')));
      assert(JSON.stringify(tags) === JSON.stringify(['350']), `RECOMMENDED on ${tags}`);
      assert(/Recommended/i.test(await p.page.locator('[data-tm-recommended] .tm-level-rectag').innerText()), 'tag words');
      // Zip 157: no tournament history, so no "Based on recent performance" line under the tag (it stays only for a player with a previous level).
      assert((await p.page.locator('.tm-level-recwhy').count()) === 0, 'no "recent performance" line for a no-history player');
      await p.page.screenshot({ path: path.join(SHOTS, 'C-rec-390.png') });
      await p.ctx.close();
      await b.call('POST', '/api/admin/rec', { playerId: id, level: null });
      p = await open();
      assert((await p.page.locator('[data-tm-recommended]').count()) === 0, 'a tag with no Rec');
      await p.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip155-score: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
