/* Zip 172 (🎾172.two-courts) on the calm preview world, in a real browser.
 *
 *   node e2e/zip172.cjs      (also run by npm run test:e2e -- zip172; pictures go to .data/zip172-shots)
 *
 *   A  393 px, light and dark: tonight's 2-court game (Courts 15+16, 8 in) shows the quiet "2 courts" label and "Court 15+16"; the court map
 *      lights BOTH courts and says "Court map. Your game is on Courts 15 and 16."; no card anywhere says "1 court".
 *   B  The game in 2 days (2 courts, no numbers yet) shows only the "2 courts" label.
 *   C  Larger Text (125% and 150%): the card still fits (nothing wider than the screen, the label inside the card).
 *   D  Organizer: the court button reads "15+16"; Edit game has the Courts 1 | 2 choice on 2.
 *   E  Vic drops out (8 to 7): admin Home shows the Telegram it would send ("... is down to 7. Cancel the second court and tell the group.").
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot } = require('./zip74-boot.cjs');

const SHOTS = path.join(__dirname, '..', '.data', 'zip172-shots');
const EIGHT = '00000172-0000-4000-8000-000000000001';
const FIVE = '00000172-0000-4000-8000-000000000002';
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
function assert(c, m) {
  if (!c) throw new Error(m);
}
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  // 9:00 AM Eastern on Thu Nov 19: game 1 lands tonight (game day), game 2 on Sat.
  const w = await boot({ port: Number(process.env.E2E_PORT) || 5472, name: 'zip172' });
  await w.stage('zip172_start');

  const open = async (who, opts = {}) => {
    const p = await w.playerPage(who, { width: 393, ...opts });
    try {
      await p.page.evaluate(() => localStorage.setItem('pb_games_filter', 'all'));
    } catch {}
    if (opts.percent) await p.page.addStyleTag({ content: `html{font-size:${opts.percent}% !important}` });
    await p.page.waitForTimeout(400);
    return p;
  };
  const row = (page, id) => page.locator(`#row-${id}`);

  for (const scheme of ['light', 'dark']) {
    await check(`A ${scheme} 393 px: "2 courts", "Court 15+16", the map lights 15 and 16 with its label`, async () => {
      const p = await open('Vic', { scheme });
      const card = row(p.page, EIGHT);
      await card.waitFor({ timeout: 15000 });
      await card.scrollIntoViewIfNeeded();
      const text = squash(await card.innerText());
      assert((await card.locator('[data-courts-label]').count()) === 1, `the "2 courts" label: ${text.slice(0, 300)}`);
      assert(/2 courts/.test(text), `2 courts words: ${text.slice(0, 300)}`);
      const btn = card.locator('[data-gd-court]');
      assert((await btn.getAttribute('data-gd-court')) === '15+16', `court button ${await btn.getAttribute('data-gd-court')}`);
      assert(squash(await btn.innerText()) === 'Court 15+16', `button words ${await btn.innerText()}`);
      assert(!/\b1 court\b/.test(squash(await p.page.locator('main, body').first().innerText())), 'no "1 court" anywhere');
      await card.screenshot({ path: path.join(SHOTS, `A-card-${scheme}.png`) });
      await btn.click();
      const map = p.page.locator('dialog[data-court-map="view"][open]');
      await map.waitFor({ timeout: 8000 });
      assert((await map.getAttribute('aria-label')) === 'Court map. Your game is on Courts 15 and 16.', `map label ${await map.getAttribute('aria-label')}`);
      const lit = await map.locator('.cm-cl.me').evaluateAll((els) => els.map((e) => e.getAttribute('data-court-cell')).sort());
      assert(JSON.stringify(lit) === JSON.stringify(['15', '16']), `lit courts ${JSON.stringify(lit)}`);
      await p.page.screenshot({ path: path.join(SHOTS, `A-map-${scheme}.png`) });
      assert(p.errors.length === 0, p.errors.join(' | '));
      await p.ctx.close();
    });
  }

  await check('B the game with 2 courts and no numbers: only the "2 courts" label', async () => {
    const p = await open('Wren');
    const card = row(p.page, FIVE);
    if (!(await card.count())) {
      const more = p.page.locator('[data-later-toggle], button.btn.ghost.block').filter({ hasText: /More games/ });
      if (await more.count()) await more.first().click();
    }
    await card.waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    const text = squash(await card.innerText());
    assert(/2 courts/.test(text), text.slice(0, 300));
    assert(!/Court 1[56]/.test(text), `no court numbers: ${text.slice(0, 300)}`);
    await card.screenshot({ path: path.join(SHOTS, 'B-card-no-numbers.png') });
    await p.ctx.close();
  });

  await check('C Larger Text 125% and 150%: the card fits, the label inside it', async () => {
    for (const percent of [125, 150]) {
      const p = await open('Vic', { percent });
      const card = row(p.page, EIGHT);
      await card.scrollIntoViewIfNeeded();
      const m = await p.page.evaluate((id) => {
        const c = document.querySelector(`#row-${id}`);
        const l = c && c.querySelector('[data-courts-label]');
        const b = c && c.querySelector('[data-gd-court]');
        const r = (e) => (e ? e.getBoundingClientRect() : null);
        return { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, card: r(c), label: r(l), btn: r(b), btnScroll: b ? [b.scrollWidth, b.clientWidth] : null };
      }, EIGHT);
      assert(m.scrollW <= m.innerW, `${percent}%: page ${m.scrollW} px on ${m.innerW}`);
      assert(m.label && m.label.right <= m.card.right + 0.5 && m.label.left >= m.card.left - 0.5, `${percent}%: label ${JSON.stringify(m.label)} card ${JSON.stringify(m.card)}`);
      assert(m.btn && m.btn.right <= m.card.right + 0.5, `${percent}%: court button ${JSON.stringify(m.btn)}`);
      assert(m.btnScroll[0] <= m.btnScroll[1] + 1, `${percent}%: court button text cut ${m.btnScroll}`);
      await card.screenshot({ path: path.join(SHOTS, `C-larger-${percent}.png`) });
      await p.ctx.close();
    }
  });

  await check('D organizer: the court button reads "15+16", no "2 courts" line (Zip 197); Edit game shows two court boxes', async () => {
    const a = await w.adminHome({ width: 393 });
    const btn = a.page.locator('button.hw-court', { hasText: '15+16' }).first();
    await btn.waitFor({ timeout: 15000 });
    const card = a.page.locator('article', { has: btn }).first();
    assert((await card.locator('[data-card-courts]').count()) === 0 && /2 courts/.test(await card.locator('h2').textContent()), 'no "2 courts" line (a screen reader still hears it)');
    await card.screenshot({ path: path.join(SHOTS, 'D-admin-card.png') });
    await card.getByRole('button', { name: /^Game menu for/ }).click();
    await a.page.getByRole('menuitem', { name: 'Edit game' }).click();
    const choice = a.page.locator('dialog[open] [data-courts-choice]');
    await choice.waitFor({ timeout: 8000 });
    assert((await choice.getAttribute('data-courts-choice')) === '2', `courts choice ${await choice.getAttribute('data-courts-choice')}`);
    // Zip 200: no 1 | 2 control; with 2 courts the label reads Courts, with two boxes and "Back to 1".
    assert((await choice.innerText()).includes('Back to 1') && (await a.page.locator('dialog[open] .bh-courtpair button').count()) === 2, 'two court boxes and Back to 1');
    await a.page.screenshot({ path: path.join(SHOTS, 'D-edit-game.png') });
    assert(a.errors.length === 0, a.errors.join(' | '));
    await a.ctx.close();
  });

  await check('E Vic drops out (8 to 7): admin Home shows the Telegram it would send, once', async () => {
    const vic = await w.phone('Vic');
    const r = await vic.post(`/api/sessions/${EIGHT}/withdraw`, {});
    assert(r.ok, `drop out ${r.status} ${JSON.stringify(r.body)}`);
    const d = await w.call('GET', '/api/admin/dashboard');
    const would = d.court2WouldSend || [];
    assert(would.length === 1, `would-send rows ${JSON.stringify(would)}`);
    assert(/is down to 7\. Cancel the second court and tell the group\.$/.test(would[0].text), would[0].text);
    const a = await w.adminHome({ width: 393 });
    const box = a.page.locator('[data-court2-would]');
    await box.waitFor({ timeout: 10000 });
    assert(/down to 7/.test(await box.innerText()), await box.innerText());
    await box.scrollIntoViewIfNeeded();
    await a.page.screenshot({ path: path.join(SHOTS, 'E-would-send.png') });
    await a.ctx.close();
    await vic.ctx.close();
  });

  await w.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
