/* Zip 162 (🎾162.slim-card) in a real browser, light and dark, 375 and 393 px.
 *
 *   node e2e/zip162.cjs      (also run by npm run test:e2e -- zip162)
 *
 *   A  More than 7 days away: ONE slim row at the top (no big card, no row in the games list): "Sign up" not signed up, "Lock in" signed up
 *      (no price), "Who's in" locked in. "The Americano Classic" on one line, "Fri, Nov 20 · 7:30 PM" never wraps, nothing wider than the phone.
 *   B  The Pay sheet (Lock in): "Pay Alex $14", "The Americano Classic $14", "Saving $2 with early bird · ends in 15 days", no credit row;
 *      with $5 credit "Pay Alex $9" and "Credit −$5". Full credit: Lock in locks at once, no sheet, the row says Who's in.
 *   C  Who's in (locked in): the list, then a plain "Drop out" link; it opens the same Drop out question as the big card.
 *   D  Sign up from the slim row: no ticket punch, straight to "You're on the list" and the row's Lock in (motion ON).
 *   E  Inside the last 7 days the big card is back, its button just "Lock in", no "credit applied" line; its own Drop out stays.
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern; the tournament is Fri Nov 20, 7:30 PM.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5482;
const TOKEN = 'zip162-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip162-shots');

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
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip162', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, idOf, areq } = w;
  const phone = (width, scheme, motion) => ({
    viewport: { width, height: 860 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: L.UA,
    colorScheme: scheme,
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  const clock = async (iso) => w.clock(new Date(Date.parse(iso)).toISOString());

  async function player(name, { width = 393, scheme = 'light', motion = false, filter = 'all' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme, motion));
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    await ctx.addInitScript((f) => {
      try {
        localStorage.setItem('pb_games_filter', f);
      } catch {}
    }, filter);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE + '/');
    await page.locator('.tc-slim, .tc').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(400);
    return { ctx, page, errors };
  }
  /** The slim row's layout facts: one line for the name, the date line never wraps, nothing wider than the phone. */
  const layout = (page) =>
    page.evaluate(() => {
      const row = document.querySelector('[data-tc-slim]');
      const name = row.querySelector('.tc-slim-name');
      const when = row.querySelector('.tc-slim-when');
      const btn = row.querySelector('[data-tc-slim-btn]');
      const lh = (el) => parseFloat(getComputedStyle(el).lineHeight);
      const r = row.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      const n = name.getBoundingClientRect();
      return {
        nameLines: Math.round(n.height / lh(name)),
        whenLines: Math.round(when.getBoundingClientRect().height / lh(when)),
        whenFits: when.scrollWidth <= when.clientWidth + 1,
        oneRow: Math.abs(b.top + b.height / 2 - (r.top + r.height / 2)) < 4 && b.left > n.right,
        inside: r.right <= window.innerWidth && b.right <= r.right && document.documentElement.scrollWidth <= window.innerWidth,
        btnH: b.height,
      };
    });

  await clock('2026-11-02T09:00:00-05:00');
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');
  await ok(await put(areq, '/api/admin/tournaments-switch', { on: true }), 'tournaments on');
  await ok(await put(areq, '/api/admin/early-bird-switch', { on: true }), 'early bird on');
  await ok(await put(areq, '/api/admin/adjust-credit-switch', { on: true }), 'adjust credit on');
  const tour = await ok(
    await post(areq, '/api/admin/tournament', { name: 'The Americano Classic', dates: ['2026-11-20'], ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'americano' }),
    'create',
  );
  for (const n of ['Fe', 'Ff', 'Fg']) {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    await ok(await post(r, '/api/tournament/signup', { tournamentId: tour.id, level: 300, dates: ['2026-11-20'] }), `${n} signs up`);
  }
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/date`, { date: '2026-11-20' }), 'pick the date');
  // Early price $14 until Tue Nov 17, 7 PM Eastern: 15 days from Mon Nov 2.
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/early`, { earlyCents: 1400, until: '2026-11-18T00:00:00.000Z' }), 'early price');
  const potOf = async (n) => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    return (await (await r.get(`${BASE}/api/group`)).json()).credit.balanceCents;
  };
  const give = async (n, cents) => ok(await post(areq, `/api/admin/players/${idOf(n)}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: await potOf(n) }), `credit for ${n}`);
  await give('Fe', 500);
  await give('Ff', 2000);

  // ---- A: the slim row, every width and theme
  for (const scheme of ['light', 'dark'])
    for (const width of [375, 393])
      for (const [who, label, action] of [
        ['Fh', 'Sign up', 'signup'],
        ['Fg', 'Lock in', 'lock'],
      ])
        await check(`A ${width} ${scheme} ${who}: one slim row "${label}", no big card, no row in the list, one line`, async () => {
          const p = await player(who, { width, scheme });
          const row = p.page.locator('[data-tc-slim]');
          assert((await row.count()) === 1, 'one slim row');
          assert((await row.getAttribute('data-tc-slim')) === action, await row.getAttribute('data-tc-slim'));
          assert(squash(await row.locator('[data-tc-slim-btn]').innerText()) === label, await row.locator('[data-tc-slim-btn]').innerText());
          assert(squash(await row.locator('.tc-slim-name').innerText()) === 'The Americano Classic', 'the name');
          assert(squash(await row.locator('.tc-slim-when').innerText()) === 'Fri, Nov 20 · 7:30 PM', await row.locator('.tc-slim-when').innerText());
          assert(squash(await row.innerText()) === `The Americano Classic Fri, Nov 20 · 7:30 PM ${label}`, `no extra words: ${squash(await row.innerText())}`);
          assert((await p.page.locator('.tc-short, [data-tc-stub], .tc-balls').count()) === 0, 'no big card, no date block, no balls');
          // Zip 163: 18 days away, the tournament's game-card row is back in the list (e2e/zip163.cjs); never the old Zip 86 row.
          assert((await p.page.locator('.tw-row').count()) === 0, 'no old tournament row in the games list');
          // The slim row sits where the big card sat: above the games list.
          const above = await p.page.evaluate(() => {
            const r = document.querySelector('[data-tc-slim]').getBoundingClientRect();
            const s = document.querySelector('.schedule');
            return !s || r.bottom <= s.getBoundingClientRect().top + 1;
          });
          assert(above, 'pinned at the top, above the games');
          const l = await layout(p.page);
          assert(l.nameLines === 1, `the name on one line (${l.nameLines})`);
          assert(l.whenLines === 1 && l.whenFits, 'the date line never wraps');
          assert(l.oneRow, 'one horizontal row');
          assert(l.inside, 'nothing wider than the phone');
          assert(l.btnH >= 44, `a 44 px tap target (${l.btnH})`);
          // Tapping the row itself does nothing.
          await row.locator('.tc-slim-name').click();
          await p.page.waitForTimeout(300);
          assert((await p.page.locator('dialog[open]').count()) === 0, 'a tap on the row opens nothing');
          await p.page.screenshot({ path: path.join(SHOTS, `A-${who}-${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 420 } });
          assert(p.errors.length === 0, p.errors.join(' | '));
          await p.ctx.close();
        });

  await check('A My games: a player in the tournament still has the slim row', async () => {
    const p = await player('Fg', { filter: 'mine' });
    assert((await p.page.locator('[data-tc-slim="lock"]').count()) === 1, 'the slim row on My games');
    await p.ctx.close();
  });

  // ---- B: the Pay sheet
  for (const scheme of ['light', 'dark'])
    await check(`B ${scheme} no credit: Lock in opens "Pay Alex $14" with "The Americano Classic $14" and the early line, no credit row`, async () => {
      const p = await player('Fg', { scheme });
      await p.page.locator('[data-tc-slim-btn="lock"]').click();
      const sheet = p.page.locator('dialog.sheet[open]');
      await sheet.waitFor({ timeout: 8000 });
      assert(squash(await sheet.locator('h2').innerText()) === 'Pay Entry', await sheet.locator('h2').innerText()); // Zip 163
      const block = sheet.locator('[data-pay-ticket]');
      assert(squash(await block.innerText()) === 'The Americano Classic $14 Saving $2 with early bird · ends in 15 days', squash(await block.innerText()));
      assert((await block.locator('[data-tc-pay-credit]').count()) === 0, 'no credit row');
      // The block sits between the title and Open Venmo; Open Venmo, Copy and I paid are as before.
      const order = await sheet.evaluate((d) => {
        const b = d.querySelector('[data-pay-ticket]').getBoundingClientRect().bottom;
        const v = [...d.querySelectorAll('a.btn')].find((a) => a.textContent.trim().startsWith('Open Venmo')).getBoundingClientRect().top;
        return b <= v;
      });
      assert(order, 'the block is above Open Venmo');
      assert((await sheet.locator('[data-sheet-paid]').count()) === 1, 'I paid');
      await p.page.screenshot({ path: path.join(SHOTS, `B-no-credit-${scheme}.png`) });
      await p.ctx.close();
    });

  for (const scheme of ['light', 'dark'])
    await check(`B ${scheme} $5 credit: "Pay Alex $9", "$14", the early line, "Credit −$5"`, async () => {
      const p = await player('Fe', { scheme });
      assert(squash(await p.page.locator('[data-tc-slim-btn]').innerText()) === 'Lock in', 'no price on the button');
      await p.page.locator('[data-tc-slim-btn="lock"]').click();
      const sheet = p.page.locator('dialog.sheet[open]');
      await sheet.waitFor({ timeout: 8000 });
      assert(squash(await sheet.locator('h2').innerText()) === 'Pay Entry', await sheet.locator('h2').innerText()); // Zip 163
      assert(squash(await sheet.locator('a.btn').first().innerText()) === 'Open Venmo · $9', await sheet.locator('a.btn').first().innerText());
      const block = sheet.locator('[data-pay-ticket]');
      assert(squash(await block.innerText()) === 'The Americano Classic $14 Saving $2 with early bird · ends in 15 days Credit −$5', squash(await block.innerText()));
      await p.page.screenshot({ path: path.join(SHOTS, `B-credit-${scheme}.png`) });
      await p.ctx.close();
    });

  await check('B full credit: Lock in locks in at once (no Pay sheet); the row then says Who’s in', async () => {
    const p = await player('Ff');
    await p.page.locator('[data-tc-slim-btn="lock"]').click();
    await p.page.locator('[data-tc-slim="who"]').waitFor({ timeout: 8000 });
    assert((await p.page.locator('dialog.sheet[open]').count()) === 0, 'no Pay sheet');
    assert(squash(await p.page.locator('[data-tc-slim-btn]').innerText()) === 'Who’s in', 'Who’s in');
    await p.ctx.close();
  });

  // ---- C: Who's in, with Drop out
  for (const scheme of ['light', 'dark'])
    for (const width of [375, 393])
      await check(`C ${width} ${scheme} locked in: Who’s in, the list, then "Drop out"; it asks the big card's question`, async () => {
        const p = await player('Ff', { width, scheme });
        const l = await layout(p.page);
        assert(l.nameLines === 1 && l.oneRow && l.inside, 'one line, one row');
        await p.page.screenshot({ path: path.join(SHOTS, `C-row-${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 420 } });
        await p.page.locator('[data-tc-slim-btn="who"]').click();
        const sheet = p.page.locator('dialog.sheet[open]');
        await sheet.waitFor({ timeout: 8000 });
        await sheet.locator('[data-tw-in]').waitFor({ timeout: 5000 });
        const drop = sheet.locator('[data-tw-drop]');
        assert((await drop.count()) === 1 && squash(await drop.innerText()) === 'Drop out', 'one Drop out link');
        const below = await sheet.evaluate((d) => d.querySelector('[data-tw-drop]').getBoundingClientRect().top >= d.querySelector('[data-tw-in]').getBoundingClientRect().bottom);
        assert(below, 'under the list');
        await p.page.screenshot({ path: path.join(SHOTS, `C-who-${width}-${scheme}.png`) });
        await drop.click();
        const ask = p.page.locator('dialog[open]').filter({ hasText: 'Drop out of The Americano Classic?' });
        await ask.waitFor({ timeout: 5000 });
        assert(/comes back as credit/.test(squash(await ask.innerText())), squash(await ask.innerText()));
        await ask.getByRole('button', { name: 'Stay signed up' }).click();
        await p.page.waitForTimeout(400);
        assert((await p.page.locator('[data-tc-slim="who"]').count()) === 1, 'still in');
        await p.ctx.close();
      });

  await check('C the slim row never has Drop out', async () => {
    const p = await player('Fg');
    assert((await p.page.locator('[data-tc-slim] [data-tc-drop], [data-tc-slim] .tc-link').count()) === 0, 'no Drop out on the row');
    await p.ctx.close();
  });

  // ---- D: Sign up from the slim row, motion ON: no punch
  await check('D Sign up from the slim row (motion on): no ticket punch, "You’re on the list", the row says Lock in', async () => {
    const p = await player('Fh', { motion: true });
    await p.page.locator('[data-tc-slim-btn="signup"]').click();
    await p.page.locator('dialog[open] [data-level="300"]').click();
    await p.page.locator('dialog[open] [data-tm-next]').click();
    await p.page.waitForTimeout(300);
    // The date is picked: the one date starts picked (Sign up signs up at once).
    assert((await p.page.locator('dialog[open] [data-day="2026-11-20"]').getAttribute('aria-pressed')) === 'true', 'the date is picked');
    await p.page.locator('dialog[open] [data-tm-submit]').click();
    await p.page.getByText('You’re on the list').first().waitFor({ timeout: 8000 });
    assert((await p.page.locator('[data-tc-punch], .tc-punching').count()) === 0, 'no punch');
    await p.page.locator('[data-tc-slim="lock"]').waitFor({ timeout: 8000 });
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  // ---- E: inside the last 7 days, the big card
  await clock('2026-11-14T09:00:00-05:00');
  for (const scheme of ['light', 'dark'])
    await check(`E ${scheme} 6 days before: the big card is back, "Lock in" with no price and no credit line; Drop out on the card`, async () => {
      const p = await player('Fe', { scheme });
      assert((await p.page.locator('[data-tc-slim]').count()) === 0, 'no slim row');
      const card = p.page.locator('.tc-short').first();
      await card.locator('[data-tc-lock]').waitFor({ timeout: 10000 });
      assert(squash(await card.locator('[data-tc-lock]').innerText()) === 'Lock in', await card.locator('[data-tc-lock]').innerText());
      assert((await card.locator('[data-tc-credit-line], [data-tc-was]').count()) === 0, 'no credit line, no strike');
      assert(!/credit applied/.test(await card.innerText()), 'no "credit applied"');
      assert((await card.locator('[data-tc-drop]').count()) === 1, 'the card keeps its Drop out');
      assert((await p.page.locator('[data-tour-row], .tw-row').count()) === 0, 'no row in the list');
      await p.page.screenshot({ path: path.join(SHOTS, `E-big-card-${scheme}.png`), clip: { x: 0, y: 0, width: 393, height: 520 } });
      await p.ctx.close();
    });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
