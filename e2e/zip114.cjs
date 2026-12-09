/* Zip 114 (🎾114.downgrade): "Downgrade to normal night" in the tournament's gear sheet, its confirm, the players' notice, and the money after.
 *
 *   node e2e/zip114.cjs            (ZIP114_SHOTS=all: every width, scheme and text size into .data/zip114-shots; default: 390 only)
 *
 * The preview's calm world on a local server, the clock on Tue Dec 1, 2026, 10:00 AM Eastern, stages "114: ...".
 *   A   5 paid: the gear's Plans changed? row has Reschedule, Cancel and Downgrade to normal night (each 44 px, the same box style), the confirm
 *       ("Are you sure?", the game 7:30 to 9:30 PM, $14 each, "can’t be undone", "Paid $18 · $4 back" x 5, Keep it and Downgrade the same
 *       width) at 320 / 375 / 390 / 420 / 440 x light and dark x text 100 / 125 / 150 %, nothing wider than the screen. Then Downgrade: the
 *       organizer's Home has no tournament card and lists the game; Vic's Home shows the notice ("Winter Classic is now a regular game",
 *       "... You’re still in. $4 is back as credit."), the Canceled card is gone, his game is paid, credit $4.
 *   B   someone unpaid: "Not paid · owes $14" (Quinn), "Not paid · $14 from credit" (Reese, $20 credit); after: Quinn owes $14, Reese $6 left.
 *   C   drop out outside the 12 hours: Vic gets the whole $18 back.
 *   D   drop out inside the 12 hours leaving 3: the regular late rule keeps $14 (late fee), Wren keeps $4.
 *   E   all 5 played: Finalize, $11 each, $7 back in all for each paid player.
 *   F   a night that has started: the settings sheet has no Downgrade.
 * Screenshots: .data/zip114-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip114-shots');
const ALL = process.env.ZIP114_SHOTS === 'all';
const NOW = Date.parse('2026-12-01T15:00:00.000Z'); // Tue Dec 1, 10:00 AM Eastern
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
    console.log(
      `  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err)
        .split('\n')
        .slice(0, 5)
        .join('\n        ')}`,
    );
  }
}

async function openGear(page) {
  await page.locator('[data-tm-home-toggle]').click();
  await page.waitForTimeout(350);
  await page.locator('.tm146-gear').click();
  await page.waitForTimeout(600);
  return page.locator('[data-tm86-change-sheet]');
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip114', port: Number(process.env.E2E_PORT) || 5514, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    const widths = ALL ? [320, 375, 390, 420, 440] : [390];
    const sizes = ALL ? ['100%', '125%', '150%'] : ['100%'];

    await check('A the button and the confirm, every width, scheme and text size; then Downgrade: the notice, the game, $4', async () => {
      await b.stage('zip114_five');
      for (const width of widths) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme, height: 844 });
          for (const size of sizes) {
            await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await page.waitForTimeout(150);
            const sheet = await openGear(page);
            const row = sheet.locator('[data-tm87-plans]');
            await row.scrollIntoViewIfNeeded();
            const words = flat(await row.textContent());
            assert(words === 'Plans changed?RescheduleCancelDowngrade to normal night', `row: ${words}`);
            for (const c of await row
              .locator('button')
              .evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().height, e.className, e.scrollWidth <= e.clientWidth + 1])))
              assert(c[1] >= 44 && c[2] === 'tm86-box' && c[3], `button ${c}`);
            await b.noWider(page, `${width} ${scheme} ${size} sheet`);
            const tag = `${width}-${scheme}-${size.replace('%', '')}`;
            await page.screenshot({ path: path.join(SHOTS, `A1-row-${tag}.png`) });
            await row.locator('[data-tm-downgrade]').click();
            const confirm = page.locator('[data-dg-confirm]');
            await confirm.locator('[data-dg-rows]').waitFor({ timeout: 10000 });
            const lead = flat(await confirm.locator('.dg-lead').textContent());
            assert(
              /Winter Classic becomes a regular game: \w{3}, \w{3} \d+, 7:30 to 9:30 PM, \$14 each\./.test(lead) && /can’t be undone/.test(lead),
              `lead: ${lead}`,
            );
            const rows = await confirm
              .locator('[data-dg-row]')
              .evaluateAll((els) => els.map((e) => `${e.querySelector('.dg-name').textContent}|${e.querySelector('.dg-money').textContent}`));
            assert(JSON.stringify(rows) === JSON.stringify(['Vic', 'Wren', 'Rowan', 'Parker', 'Quinn'].map((n) => `${n}|Paid $18 · $4 back`)), `rows ${rows}`);
            const btns = await confirm
              .locator('.confirm-row button')
              .evaluateAll((els) =>
                els.map((e) => [
                  e.textContent,
                  Math.round(e.getBoundingClientRect().width),
                  e.getBoundingClientRect().height,
                  e.disabled,
                  e.scrollWidth <= e.clientWidth + 1,
                ]),
              );
            assert(
              btns.length === 2 &&
                btns[0][0] === 'Keep it' &&
                btns[1][0] === 'Downgrade' &&
                Math.abs(btns[0][1] - btns[1][1]) <= 1 &&
                !btns[1][3] &&
                btns[1][2] >= 44 &&
                btns.every((x) => x[4]),
              `buttons ${JSON.stringify(btns)}`,
            );
            await b.noWider(page, `${width} ${scheme} ${size} confirm`);
            await page.screenshot({ path: path.join(SHOTS, `A2-confirm-${tag}.png`) });
            await confirm.getByRole('button', { name: 'Keep it' }).click();
            await page.waitForTimeout(300);
            await page.keyboard.press('Escape');
            // Fresh Home for the next text size (a navigation the app's own refresh interrupts is tried again).
            await page.goto(page.url()).catch(() => page.waitForTimeout(800).then(() => page.goto(page.url())));
            await page.locator('.tab-bar, nav').first().waitFor({ timeout: 30000 });
            await page.waitForTimeout(900);
          }
          assert(errors.length === 0, `script errors: ${errors}`);
          await ctx.close();
        }
      }
      // Downgrade for real (390, light).
      const { page, ctx } = await b.adminHome({ width: 390 });
      const sheet = await openGear(page);
      await sheet.locator('[data-tm-downgrade]').click();
      const confirm = page.locator('[data-dg-confirm]');
      await confirm.locator('[data-dg-rows]').waitFor({ timeout: 10000 });
      await confirm.locator('[data-dg-go]').click();
      await page.waitForTimeout(1500);
      const d = await b.call('GET', '/api/admin/dashboard');
      assert(!d.tournament, 'no tournament card on the organizer’s Home');
      const game = d.sessions.find(
        (s) =>
          s.startsAt &&
          (s.players || s.roster || []).length !== undefined &&
          d.sessions.length &&
          s.status !== 'canceled' &&
          flat(JSON.stringify(s)).includes('Vic'),
      );
      assert(game, 'the game is listed');
      await page.screenshot({ path: path.join(SHOTS, 'A3-admin-after.png') });
      await ctx.close();
      const vic = await b.phone('Vic');
      const g = await vic.group();
      assert(
        g.tournament && g.tournament.downgrade && g.tournament.downgrade.title === 'Winter Classic is now a regular game',
        `notice ${JSON.stringify(g.tournament && g.tournament.downgrade)}`,
      );
      assert(/You’re still in\. \$4 is back as credit\.$/.test(g.tournament.downgrade.sub), g.tournament.downgrade.sub);
      assert(g.credit.balanceCents === 400, `Vic's credit ${g.credit.balanceCents}`);
      for (const width of widths) {
        for (const scheme of ['light', 'dark']) {
          const p = await b.playerPage('Vic', { width, scheme });
          for (const size of sizes) {
            await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await p.page.waitForTimeout(200);
            const note = p.page.locator('[data-downgrade-note]');
            assert((await note.count()) === 1, 'the notice');
            const text = flat(await note.textContent());
            assert(text.includes('Winter Classic is now a regular game') && text.includes('$4 is back as credit.'), `notice: ${text}`);
            assert((await p.page.locator('[data-tc-card="canceled"], [data-canceled]').count()) === 0, 'no Canceled card');
            await b.noWider(p.page, `player ${width} ${scheme} ${size}`);
            await p.page.screenshot({ path: path.join(SHOTS, `A4-player-${width}-${scheme}-${size.replace('%', '')}.png`) });
          }
          assert(p.errors.length === 0, `script errors: ${p.errors}`);
          await p.ctx.close();
        }
      }
    });

    await check('B someone unpaid: owes $14; credit pays for the other; the confirm says so', async () => {
      await b.stage('zip114_unpaid');
      const { page, ctx } = await b.adminHome({ width: 390 });
      const sheet = await openGear(page);
      await sheet.locator('[data-tm-downgrade]').click();
      const confirm = page.locator('[data-dg-confirm]');
      await confirm.locator('[data-dg-rows]').waitFor({ timeout: 10000 });
      const rows = await confirm
        .locator('[data-dg-row]')
        .evaluateAll((els) => els.map((e) => `${e.querySelector('.dg-name').textContent}|${e.querySelector('.dg-money').textContent}`));
      assert(rows.includes('Quinn|Not paid · owes $14') && rows.includes('Reese|Not paid · $14 from credit'), `rows ${rows}`);
      await page.screenshot({ path: path.join(SHOTS, 'B-confirm-unpaid.png') });
      await confirm.locator('[data-dg-go]').click();
      await page.waitForTimeout(1500);
      await ctx.close();
      const quinn = await (await b.phone('Quinn')).group();
      const reese = await (await b.phone('Reese')).group();
      assert(quinn.tournament.downgrade.sub.endsWith('You’re still in.'), quinn.tournament.downgrade.sub);
      assert(reese.credit.balanceCents === 600, `Reese ${reese.credit.balanceCents}`);
      const p = await b.playerPage('Quinn', { width: 390 });
      await p.page.screenshot({ path: path.join(SHOTS, 'B-quinn-owes.png') });
      await p.ctx.close();
    });

    await check('C drop out outside the 12 hours: the whole $18 back', async () => {
      const made = await b.stage('zip114_drop_early');
      assert(made.ok && made.sessionId, JSON.stringify(made));
      const vic = await b.phone('Vic');
      assert((await vic.group()).credit.balanceCents === 400, 'before: $4');
      const r = await vic.post(`/api/sessions/${made.sessionId}/withdraw`, {});
      assert(r.ok, JSON.stringify(r));
      assert((await vic.group()).credit.balanceCents === 1800, 'after: $18');
      const p = await b.playerPage('Vic', { width: 390 });
      await p.page.screenshot({ path: path.join(SHOTS, 'C-vic-after-drop.png') });
      await p.ctx.close();
    });

    await check('D drop out inside the 12 hours leaving 3: the regular late rule keeps $14', async () => {
      const made = await b.stage('zip114_drop_late');
      assert(made.ok && made.sessionId, JSON.stringify(made));
      const wren = await b.phone('Wren');
      const r = await wren.post(`/api/sessions/${made.sessionId}/withdraw`, {});
      assert(r.ok && r.body.lateFee, JSON.stringify(r));
      assert((await wren.group()).credit.balanceCents === 400, 'Wren keeps the $4');
    });

    await check('E all 5 played: Finalize, $11 each, $3 more back', async () => {
      const made = await b.stage('zip114_played');
      assert(made.ok && made.sessionId, JSON.stringify(made));
      await b.call('POST', `/api/admin/sessions/${made.sessionId}/finalize`, { everyone: true });
      for (const n of ['Vic', 'Wren', 'Rowan', 'Parker', 'Quinn']) assert((await (await b.phone(n)).group()).credit.balanceCents === 700, `${n} $7`);
    });

    await check('F a started night: no Downgrade in the settings sheet', async () => {
      await b.stage('zip114_started');
      const d = await b.call('GET', '/api/admin/dashboard');
      assert(d.tournament && !d.tournament.downgradeOpen, 'not offered');
      const { page, ctx } = await b.adminHome({ width: 390 });
      await page.locator('.tabbar a, .tabbar button').filter({ hasText: 'Settings' }).first().click();
      await page.waitForTimeout(600);
      const row = page.locator('[data-tm-open-row]');
      assert((await row.count()) === 1, 'the tournament row');
      await row.evaluate((e) => e.click());
      await page.waitForTimeout(600);
      const sheet = page.locator('[data-tm86-change-sheet]');
      assert((await sheet.count()) === 1, 'the settings sheet');
      assert((await sheet.locator('[data-tm-downgrade]').count()) === 0, 'no Downgrade');
      await sheet
        .locator('[data-tm87-plans]')
        .scrollIntoViewIfNeeded()
        .catch(() => {});
      await page.screenshot({ path: path.join(SHOTS, 'F-started-no-button.png') });
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
