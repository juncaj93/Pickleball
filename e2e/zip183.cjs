/* Zip 183 (🎾183.quick tourney) on the calm preview world, in a real browser, by taps.
 *
 *   node e2e/zip183.cjs      (also run by npm run test:e2e -- zip183; pictures go to .data/zip183-shots)
 *
 *   A  The gear on a game with 8 in: Text, Edit game, Pickup tourney, Cancel game. No button on the card itself.
 *   B  Setup (light and dark): everyone ticked, Americano on, 7 in leaves only Americano, 3 in cannot start, Start always in sight.
 *   C  A whole Americano night by taps: Start, Vic enters a score, Alex fixes it, the rest, Reveal, Vic's board (no medal), History.
 *   D  Pick your partner and Locked doubles by taps: the drafted teams, swap two players, Start; ratings and totals, highest first.
 *   E  End early and Throw it away.
 *   F  Player's instant first view = the loaded page (the night, the results).
 *   G  The links /admin?step=N land on their screen.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const SHOTS = path.join(__dirname, '..', '.data', 'zip183-shots');
const GAME = '00000183-0000-4000-8000-000000000001';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 900)}`);
  }
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  // 8:52 PM Eastern on Mon Dec 21 (no regular game that day).
  let now = Date.parse('2026-12-22T01:52:00.000Z');
  const w = await boot({ port: Number(process.env.E2E_PORT) || 5483, name: 'zip183', seedIso: '2026-12-21T14:00:00.000Z', nowMs: now });
  const later = async (min) => w.setClock((now += min * 60_000));
  const quick = async () => (await w.call('GET', '/api/admin/dashboard')).quick?.[0];
  const step = async (n, opts = {}) => {
    const p = await w.newPage({ ...opts, organizer: true });
    await p.page.goto(`${w.BASE}/admin?step=${n}`);
    return p;
  };
  const done = async (p) => {
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  };

  await check('A the gear on a game with 8 in: the four rows, nothing on the card itself', async () => {
    const p = await step('1');
    const menu = p.page.locator('[role="menu"]');
    await menu.waitFor({ timeout: 30000 });
    const rows = (await menu.locator('[role="menuitem"]').allInnerTexts()).map(flat);
    assert(/^Text the/.test(rows[0]) && rows[1] === 'Edit game' && rows[2] === 'Pickup tourney' && rows[3] === 'Cancel game', rows.join(' | '));
    assert(!/Pickup tourney/.test(flat(await p.page.locator(`#session-${GAME}`).evaluate((c) => [...c.querySelectorAll('button')].filter((b) => !b.closest('[role="menu"]')).map((b) => b.innerText).join(' ')))), 'a button on the card');
    await p.page.screenshot({ path: path.join(SHOTS, 'A-gear.png') });
    await done(p);
  });

  for (const scheme of ['light', 'dark'])
    await check(`B ${scheme}: setup: all ticked, Americano on, counts rule the formats, Start in sight at 390 and 320 px`, async () => {
      for (const width of [390, 320]) {
        const p = await step('2', { scheme, width, height: width === 320 ? 640 : 844 });
        const s = p.page.locator('[data-qt-setup]');
        await s.waitFor({ timeout: 30000 });
        await p.page.waitForTimeout(400);
        assert((await s.locator('[data-qt-person][aria-pressed="true"]').count()) === 8, 'all eight ticked');
        assert(flat(await s.locator('[data-qt-count]').innerText()).toUpperCase() === '8 IN', 'the count');
        assert((await s.locator('[data-qt-format="americano"]').getAttribute('aria-pressed')) === 'true', 'Americano by default');
        assert(/No prizes or medals\. Just bragging rights\./.test(await s.innerText()), 'the line');
        const seen = await s.locator('[data-qt-start]').evaluate((b) => { const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.bottom - 6); return b.contains(t); });
        assert(seen, 'Start is not in sight');
        await w.noWider(p.page, `setup ${width}`);
        await p.page.screenshot({ path: path.join(SHOTS, `B-setup-${scheme}-${width}.png`) });
        await s.locator('[data-qt-person="Zoe"]').click();
        assert((await s.locator('[data-qt-format="doubles"]').isDisabled()) && (await s.locator('[data-qt-format="partner"]').isDisabled()), 'seven: only Americano');
        assert(await s.locator('[data-qt-start]').isEnabled(), 'seven can play Americano');
        for (const n of ['Wren', 'Vic', 'Sam', 'Quinn']) await s.locator(`[data-qt-person="${n}"]`).click();
        assert(await s.locator('[data-qt-start]').isDisabled(), 'three can start');
        assert(/at least 4/.test(await s.innerText()), 'why not');
        await done(p);
      }
    });

  await check('C a whole Americano night by taps', async () => {
    const p = await step('2');
    await p.page.locator('[data-qt-start]').click({ timeout: 30000 });
    await p.page.locator('[data-qt-home="night"]').waitFor({ timeout: 15000 });
    const vic = await w.playerPage('Vic');
    await vic.page.locator('[data-tc-enter-score]').click();
    await vic.page.locator('[data-tc-score-num="mine"]').fill('11');
    await vic.page.locator('[data-tc-score-num="theirs"]').fill('4');
    await vic.page.locator('[data-tc-score-submit]').click();
    await vic.page.waitForTimeout(7000); // 5 seconds of Undo first
    let q = await quick();
    const game = q.tour.rounds.games.find((g) => g.scoreA !== null);
    assert(game && [game.scoreA, game.scoreB].sort((a, b) => a - b).join() === '4,11', `Vic's score is not in: ${JSON.stringify(game)}`);
    assert(!/medal|prize|\$\d+ credit/i.test(flat(await vic.page.locator('.tc-wrap[data-quick]').innerText())), 'prize words on the player card');
    // Alex fixes it: All rounds, the game, the numbers.
    await p.page.reload();
    await p.page.locator('[data-qt-home="night"]').waitFor({ timeout: 15000 });
    await p.page.locator('[data-qt-home] button', { hasText: 'All rounds' }).click();
    const all = p.page.locator('dialog[open] [data-sb-all]');
    if (await all.count()) await all.click();
    await p.page.locator('dialog[open] [data-sb-fix]').first().click();
    const box = p.page.locator('[data-tm-am-fix-sheet]');
    await box.waitFor({ timeout: 8000 });
    for (let i = 0; i < 5; i++) await box.locator('[data-tm-am-plus]').nth(game.scoreA === 4 ? 0 : 1).click();
    await p.page.locator('[data-tm-am-save]').click();
    await p.page.waitForTimeout(1200);
    q = await quick();
    const fixed = q.tour.rounds.games.find((g) => g.num === game.num);
    assert([fixed.scoreA, fixed.scoreB].sort((a, b) => a - b).join() === '11,9' || [fixed.scoreA, fixed.scoreB].sort((a, b) => a - b).join() === '9,11', `not fixed: ${fixed.scoreA} ${fixed.scoreB}`);
    // The other games (the same calls the Score buttons send).
    for (let i = 0; i < 40; i++) {
      q = await quick();
      const g = q.tour.rounds.games.filter((x) => x.scoreA === null && !x.skipped).sort((a, b) => a.num - b.num)[0];
      if (!g) break;
      await later(7);
      await w.call('POST', `/api/admin/tournament/${q.id}/games`, { action: 'score', num: g.num, winner: 'a', a: g.playTo, b: g.num % 7, seen: g.stamp ?? '' });
    }
    await p.page.reload();
    await p.page.locator('[data-qt-home="end"]').waitFor({ timeout: 15000 });
    const endCard = flat(await p.page.locator('[data-tm-end]').innerText());
    assert(!/prize|credit|medal|award/i.test(endCard), `prize words on the end card: ${endCard}`);
    await p.page.screenshot({ path: path.join(SHOTS, 'C-end.png'), fullPage: true });
    await p.page.locator('[data-tm-reveal], [data-tm-end-confirm]').first().click();
    const yes = p.page.locator('dialog[open] button', { hasText: /Reveal|Yes|End/ });
    if (await yes.count()) await yes.last().click();
    await p.page.waitForTimeout(1500);
    assert((await quick()) === undefined, 'still on after the reveal');
    await later(10);
    await vic.ctx.close();
    const after = await w.playerPage('Vic');
    // The first look after the reveal: the board, opened once.
    await after.page.locator('.tc-wrap[data-quick] [data-tc-reveal-row]').first().waitFor({ timeout: 10000 });
    assert((await after.page.locator('.tc-wrap[data-quick] [data-tc-reveal-row]').count()) === 8, 'eight rows');
    assert((await after.page.locator('.tc-wrap[data-quick] .tc-rv-md').count()) === 0, 'a medal on the board');
    await done(after);
    await p.page.locator('.tabbar button', { hasText: 'History' }).first().click();
    await p.page.locator('[data-history-tournaments]').click();
    await p.page.locator('[data-th-quick-row] button').click();
    await p.page.locator('[data-thd-standings]').waitFor({ timeout: 10000 });
    assert((await p.page.locator('[data-thd-prizes]').count()) === 0, 'Prizes in History');
    await done(p);
  });

  for (const [format, scheme, width] of [['partner', 'light', 390], ['doubles', 'dark', 320]])
    await check(`D ${format} by taps, ${scheme} ${width} px: drafted teams, tap two to swap, ratings and totals highest first, Start, the night is on`, async () => {
      const p = await step('2', { scheme, width });
      await p.page.locator(`[data-qt-format="${format}"]`).click({ timeout: 30000 });
      assert(flat(await p.page.locator('[data-qt-start]').innerText()) === 'Draft teams', 'the button');
      await p.page.locator('[data-qt-start]').click();
      const sheet = p.page.locator('dialog[open] [data-qt-teams]');
      await sheet.waitFor({ timeout: 15000 });
      await p.page.waitForTimeout(400);
      const names = async () => sheet.locator('[data-tm-player]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tm-player-name')));
      const was = await names();
      assert(was.length === 8, was.join());
      const board = () => sheet.locator('[data-tm-team]').evaluateAll((els) => els.map((e) => ({ seat: e.dataset.tmTeam, names: [...e.querySelectorAll('[data-tm-player]')].map((b) => b.dataset.tmPlayerName), lvls: [...e.querySelectorAll('.tm-gd-pbtn-lvl')].map((x) => Number(x.textContent)), total: Number(e.querySelector('[data-tm-team-total]').textContent) })));
      const right = (l, when) => assert(l.length === 4 && l.every((x, i) => (!i || l[i - 1].total >= x.total) && x.lvls.length === 2 && x.lvls.every((v) => v >= 2) && Math.abs(x.lvls[0] + x.lvls[1] - x.total) < 0.001), `${when}: ${JSON.stringify(l)}`);
      const b0 = await board();
      right(b0, 'before');
      console.log('   ', JSON.stringify(b0.map((x) => [...x.names, ...x.lvls, x.total])));
      assert(await sheet.locator('[data-tm-publish]').evaluate((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 6)); }), 'Start is not in sight');
      await p.page.screenshot({ path: path.join(SHOTS, `D-teams-${format}.png`) });
      await sheet.locator('[data-tm-player]').nth(0).click();
      assert(/^swap .+ with/i.test(flat(await sheet.locator('[data-tm-draft-count="pick"]').innerText())), 'the pick chip');
      await p.page.screenshot({ path: path.join(SHOTS, `D-pick-${format}.png`) });
      await sheet.locator('[data-tm-player]').nth(3).click();
      await p.page.waitForTimeout(1200);
      const now2 = await names();
      const b1 = await board();
      right(b1, 'after the swap');
      const seat = (l, n) => l.find((x) => x.names.includes(n)).seat;
      assert(seat(b1, was[0]) === seat(b0, was[3]) && seat(b1, was[3]) === seat(b0, was[0]), `not swapped: ${was} / ${now2}`);
      await w.noWider(p.page, `teams ${width}`);
      // Closed and opened again from Home: the same teams.
      await p.page.keyboard.press('Escape');
      await p.page.locator('[data-qt-choose]').click();
      await sheet.waitFor({ timeout: 8000 });
      assert((await names()).join() === now2.join(), 'the swap is not kept');
      await sheet.locator('[data-tm-publish]').click();
      await p.page.locator('[data-qt-home="night"]').waitFor({ timeout: 15000 });
      assert((await p.page.locator('dialog[open]').count()) === 0, 'the sheet is still open');
      const q = await quick();
      const plays = q.tour.day.teams.map((t) => t.players.map((x) => x.name).sort().join('+')).sort().join();
      const want = [0, 2, 4, 6].map((i) => [now2[i], now2[i + 1]].sort().join('+')).sort().join();
      assert(!q.pairing && plays === want, `${plays} / ${want}`);
      await done(p);
    });

  await check('D2 someone drops before the first score: a line on Alex’s card says so, setup needs 6 in', async () => {
    // 40 minutes before the game: set up now, it starts with the game.
    const p = await step('2');
    await p.page.locator('[data-qt-start]').waitFor({ timeout: 30000 });
    await w.setClock(now - 40 * 60_000);
    await p.page.goto(`${w.BASE}/admin`);
    await p.page.locator(`[data-game-gear="${GAME}"]`).click({ timeout: 30000 });
    await p.page.locator('[data-menu-quick]').click();
    await p.page.locator('[data-qt-start]').click();
    await p.page.locator('[data-qt-home="night"]').waitFor({ timeout: 15000 });
    assert((await p.page.locator('[data-qt-moved]').count()) === 0, 'a line with everyone in');
    const rowan = (await w.call('GET', '/api/admin/dashboard')).players.find((x) => x.name === 'Rowan').id;
    await w.call('POST', `/api/admin/sessions/${GAME}/roster`, { playerId: rowan, action: 'withdraw' });
    await p.page.reload();
    await p.page.locator('[data-qt-moved]').waitFor({ timeout: 15000 });
    assert(/^Rowan is not in the game now\. To play with who is in/.test(flat(await p.page.locator('[data-qt-moved]').innerText())), await p.page.locator('[data-qt-moved]').innerText());
    await p.page.screenshot({ path: path.join(SHOTS, 'D2-dropped.png'), fullPage: true });
    await w.setClock(now);
    await done(p);
  });

  await check('E End early asks first; Throw it away takes it off every screen', async () => {
    let p = await step('6a');
    await p.page.locator('[data-qt-end-early]').click({ timeout: 30000 });
    await p.page.locator('dialog[open] button', { hasText: 'End early' }).last().click();
    await p.page.waitForTimeout(1500);
    assert((await quick()) === undefined, 'still on');
    await done(p);
    p = await step('4');
    await p.page.locator('[data-qt-throw]').click({ timeout: 30000 });
    await p.page.locator('dialog[open] button', { hasText: 'Throw it away' }).last().click();
    await p.page.waitForTimeout(1500);
    assert((await p.page.locator('[data-qt-home]').count()) === 0, 'still on Home');
    assert(!(await w.call('GET', '/api/admin/tournament-history')).quick, 'in History');
    await done(p);
  });

  for (const [stage, what] of [['zip183_s5', 'the night'], ['zip183_s6', 'live standings'], ['zip183_s7', 'the results']])
    await check(`F the first view is the loaded page: ${what}`, async () => {
      await w.stage(stage);
      const p = await w.pickedPage('Vic');
      await p.page.locator('.tc-wrap[data-quick]').waitFor({ timeout: 10000 });
      // The board opens by itself once (the reveal, as on a planned night); after that it is the row.
      if (stage === 'zip183_s7') await p.page.reload();
      await p.page.locator('.tc-wrap[data-quick]').waitFor({ timeout: 10000 });
      await p.page.waitForTimeout(1500);
      const read = () => p.page.evaluate(() => { const e = document.querySelector('.tc-wrap[data-quick]'); const r = e.getBoundingClientRect(); return { words: e.innerText.replace(/\s+/g, ' ').trim(), top: Math.round(r.top + scrollY), h: Math.round(r.height), game: Math.round(document.querySelector('article.sched, .schedule').getBoundingClientRect().top + scrollY) }; });
      const live = await read();
      let hold = true;
      await p.page.route('**/api/group', async (route) => { while (hold) await new Promise((r) => setTimeout(r, 100)); await route.continue().catch(() => {}); });
      await p.page.goto(`${w.BASE}/`, { waitUntil: 'commit' });
      await p.page.locator('[data-saved-copy], [data-saved-lead]').first().waitFor({ timeout: 8000 });
      await p.page.locator('.tc-wrap[data-quick]').waitFor({ timeout: 8000 });
      await p.page.waitForTimeout(500);
      const first = await read();
      hold = false;
      assert(first.words === live.words, `words: first "${first.words.slice(0, 260)}" loaded "${live.words.slice(0, 260)}"`);
      assert(Math.abs(first.top - live.top) <= 1 && Math.abs(first.h - live.h) <= 1, `places: first ${JSON.stringify([first.top, first.h, first.game])} loaded ${JSON.stringify([live.top, live.h, live.game])}`);
      await done(p);
    });

  await check('G the step links: 3 opens the teams, 5 as Vic opens Vic’s night, 8 as Vic shows nothing of last night', async () => {
    let p = await step('3');
    await p.page.locator('[data-qt-teams]').waitFor({ timeout: 30000 });
    await p.page.goto(`${w.BASE}/admin?step=5&as=Vic`);
    await p.page.locator('.tc-wrap[data-quick] [data-tc-enter-score]').waitFor({ timeout: 30000 });
    await p.page.goto(`${w.BASE}/admin?step=8&as=Vic`);
    await p.page.waitForURL(/as=Vic$|\/$/, { timeout: 30000 });
    await p.page.locator('.schedule').waitFor({ timeout: 30000 });
    await p.page.waitForTimeout(800);
    assert((await p.page.locator('.tc-wrap[data-quick]').count()) === 0, 'last night is still there');
    await done(p);
  });

  await w.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
