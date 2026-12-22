/* Zip 179 (🎾179.guests): up to 3 guests, and a guest added after the player paid, in a real browser (the money itself: tests/zip179-guests.test.ts).
 *
 *   node e2e/zip179.cjs      (pictures go to .data/zip179-shots; also run by npm run test:e2e -- zip179)
 *
 *   A  The player's card at 393 px, light and dark: paid $14, Alex adds three guests: "Paid $14" stays, Pay says $14, $28, $42; no Add guest anywhere on
 *      a player's page, also in the organizer's View as (only Alex adds guests, Dec 22);
 *      the names line wraps at the left edge; Remove guest asks which one; the Drop out sheet.
 *   B  Players sheet: a row per guest under the player, Mark paid and Undo one at a time, no Add a guest at 3.
 *   C  Money > Games: a row per guest, one gray bracket down to the last one, the counts, Undo on the player's row leaves the guests paid.
 *      One Request, on the player's row, for all they owe ($42), also while they are paid; one line for them in Remind (Alex, Dec 22).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip179-shots');
const OPEN = '00000133-0000-4000-8000-000000000001';
const NAMES = ['Cam', 'Theodora', 'Lee'];
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip179', port: Number(process.env.E2E_PORT) || 5479, seedIso: '2026-12-05T14:00:00.000Z', nowMs: Date.parse('2026-12-05T20:00:00.000Z') });
  const game = async () => (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.id === OPEN);
  /** The one Request there is asks for this much, with the player's name in the note. */
  const asks = async (link, dollars) => {
    assert((await link.count()) === 1, `${await link.count()} Request buttons`);
    const q = new URL(await link.getAttribute('href')).searchParams;
    assert(Number(q.get('amount')) === dollars && q.get('note') === 'Pickleball Sun Dec 6 - Parker', `${q.get('amount')} ${q.get('note')}`);
  };
  const row = async (name) => (await game()).roster.find((r) => r.name === name);
  try {
    await b.stage('zip133_org_guest');
    await b.call('PUT', '/api/admin/guest-spot-switch', { on: true });
    const start = await game();
    await b.call('PUT', `/api/admin/players/${start.roster.find((r) => r.name === 'Parker').playerId}`, { name: 'Parker', venmo: '@parker-fake' });
    const id = start.roster.find((r) => r.name === 'Parker').playerId;
    for (const scheme of ['light', 'dark']) {
      const p = await b.playerPage('Parker', { width: 393, scheme, dsf: 2 });
      const card = p.page.locator(`#row-${OPEN}`);
      const toast = (t) => p.page.locator('.toast-msg', { hasText: t }).first().waitFor({ timeout: 10000 });
      await check(`A ${scheme}: paid, then guests 1, 2, 3: Pay comes back for each`, async () => {
        const noAdd = async () => assert(!/add (a )?guest/i.test(await p.page.locator('body').innerText()) && (await p.page.locator('[data-add-guest], [data-guest-form]').count()) === 0, 'a player sees Add guest');
        await card.waitFor({ timeout: 10000 });
        await noAdd();
        await card.scrollIntoViewIfNeeded();
        await card.screenshot({ path: path.join(SHOTS, `A0-${scheme}.png`) });
        for (const [i, name] of NAMES.entries()) {
          await b.call('POST', `/api/admin/sessions/${OPEN}/guest`, { playerId: id, name });
          await p.page.reload();
          await card.locator('.names-line', { hasText: name }).waitFor({ timeout: 20000 });
          await p.page.waitForTimeout(700);
          const t = flat(await card.innerText());
          assert(t.includes('Paid $14') && t.includes(`Pay $${14 * (i + 1)}`), t);
          await noAdd();
          if (i === 0) await card.screenshot({ path: path.join(SHOTS, `A2-one-${scheme}.png`) });
        }
        await card.scrollIntoViewIfNeeded();
        const r = await row('Parker');
        assert(r.hostShare.paid && r.guests.every((g) => !g.paid) && r.owesCents === 4200, JSON.stringify(r.guests));
        await b.noWider(p.page, 'player home');
        await card.screenshot({ path: path.join(SHOTS, `A3-three-${scheme}.png`) });
        const line = await card.locator('.names-line').first().evaluate((el) => {
          const box = el.getBoundingClientRect();
          return [...el.querySelectorAll('.guest-plus')].map((x) => ({ left: x.getClientRects()[0].left - box.left, top: Math.round(x.getClientRects()[0].top - box.top) }));
        });
        assert(line.length === 3, `${line.length} plus signs`);
        console.log(`        ${JSON.stringify(line)}`);
      });
      await check(`A ${scheme}: Drop out names everyone; Remove guest asks which one`, async () => {
        await card.locator('.xb-btn').first().click();
        const dlg = p.page.locator('.xb-pop');
        await dlg.waitFor({ timeout: 10000 });
        await p.page.waitForTimeout(400);
        const t = flat(await dlg.innerText());
        assert(/Cam, Theodora and Lee/.test(t) && t.includes('All 4 spots open up') && t.includes('$14 comes back as credit'), t);
        await p.page.screenshot({ path: path.join(SHOTS, `A4-drop-${scheme}.png`) });
        await p.page.locator('[data-exit-close]').click();
        await p.page.waitForTimeout(500);
        for (const name of ['Theodora', 'Cam']) {
          await card.locator('[data-remove-guest]').click();
          await p.page.locator('[data-guest-pick]').waitFor();
          await p.page.waitForTimeout(400);
          if (name === 'Theodora') await p.page.screenshot({ path: path.join(SHOTS, `A5-which-${scheme}.png`) });
          await p.page.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
          await p.page.waitForTimeout(500);
          if (name === 'Theodora') await p.page.screenshot({ path: path.join(SHOTS, `A6-remove-${scheme}.png`) });
          await p.page.locator('dialog[open]').last().getByRole('button', { name: `Remove ${name}`, exact: true }).click();
          await toast(`${name} is off your tab.`);
          await p.page.waitForTimeout(500);
        }
        const r = await row('Parker');
        assert(r.guests.length === 1 && r.guests[0].name === 'Lee' && r.hostShare.paid && r.owesCents === 1400, JSON.stringify(r.guests));
        await b.call('POST', `/api/admin/sessions/${OPEN}/guest/remove`, { playerId: id, guest: 'Lee' });
        assert((await row('Parker')).owesCents === 0, 'paid again');
      });
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    }

    for (const name of NAMES) await b.call('POST', `/api/admin/sessions/${OPEN}/guest`, { playerId: id, name });
    await check('A View as Parker, from Admin: the guests and Pay, no Add guest', async () => {
      const { page, ctx } = await b.adminHome({ width: 393, height: 1000, scheme: 'light', dsf: 2 });
      await page.getByRole('button', { name: /^View as/ }).first().click();
      await page.locator('dialog[open] .name-grid button', { hasText: 'Parker' }).first().click();
      const card = page.locator(`#row-${OPEN}`);
      await card.locator('.names-line', { hasText: 'Theodora' }).waitFor({ timeout: 20000 });
      await page.waitForTimeout(700);
      const t = flat(await card.innerText());
      assert(t.includes('Pay $42') && t.includes('Remove guest'), t);
      assert(!/add (a )?guest/i.test(await page.locator('body').innerText()) && (await page.locator('[data-add-guest]').count()) === 0, 'View as shows Add guest');
      await page.screenshot({ path: path.join(SHOTS, 'A7-view-as.png') });
      await ctx.close();
    });
    const s0 = await game();
    assert(s0.payableCount === start.payableCount + 3 && s0.paidCount === start.paidCount, `counts ${s0.paidCount}/${s0.payableCount}`);
    for (const scheme of ['light', 'dark']) {
      const { page, errors, ctx } = await b.adminHome({ width: 393, height: 1000, scheme, dsf: 2 });
      await check(`B ${scheme}: Players sheet, a row per guest, one at a time`, async () => {
        await page.locator('[data-paid-cell]').first().click();
        const dlg = page.locator('dialog.sheet[open]').last();
        const host = dlg.locator('[data-ps-row="Parker"]');
        await host.waitFor({ timeout: 10000 });
        await page.waitForTimeout(500);
        for (const n of NAMES) assert(flat(await dlg.locator(`[data-ps-guest="${n}"]`).innerText()).includes('Guest of Parker'), n);
        await page.screenshot({ path: path.join(SHOTS, `B1-${scheme}.png`) });
        await asks(dlg.locator('.ps-pair [data-venmo-request]'), 42);
        assert((await host.locator('[data-venmo-request]').count()) === 1 && (await host.locator('[data-ps-paid-chip]').count()) === 1, 'Request next to Paid on Parker');
        await host.locator('.ps-dots').click();
        await page.waitForTimeout(250);
        assert((await dlg.locator('[data-ps-add-guest]').count()) === 0, 'Add a guest with 3 already');
        await host.locator('.ps-dots').click();
        await dlg.locator('[data-ps-markpaid="Theodora"]').click();
        await dlg.locator('[data-ps-markpaid="Theodora"]').waitFor({ state: 'detached', timeout: 10000 });
        await page.waitForTimeout(600);
        let r = await row('Parker');
        assert(r.hostShare.paid && r.guests.map((g) => g.paid).join() === 'false,true,false', JSON.stringify(r.guests));
        await page.screenshot({ path: path.join(SHOTS, `B2-${scheme}.png`) });
        await dlg.locator('[data-ps-guest="Theodora"] .ps-dots').click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(SHOTS, `B3-menu-${scheme}.png`) });
        await dlg.getByRole('menuitem', { name: /didn’t pay/ }).first().click();
        await dlg.locator('[data-ps-markpaid="Theodora"]').waitFor({ timeout: 10000 });
        r = await row('Parker');
        assert(r.hostShare.paid && r.owesCents === 4200, JSON.stringify(r.guests));
        await b.noWider(page, 'players sheet');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      });
      await check(`C ${scheme}: Money > Games, a row and a bracket for each guest`, async () => {
        await page.getByRole('button', { name: 'Money', exact: true }).or(page.getByRole('link', { name: 'Money', exact: true })).first().click();
        const card = page.locator(`.mrw-game[data-session="${OPEN}"]`);
        await card.waitFor({ timeout: 15000 });
        if ((await card.getAttribute('data-open')) !== 'yes') await card.locator('.mrw-toggle').click();
        const names = await card.locator('.mrw-row').evaluateAll((l) => l.map((e) => e.getAttribute('data-pay-row')));
        const at = names.indexOf('Parker');
        assert(names.slice(at + 1, at + 4).join() === NAMES.join(), `rows ${names}`);
        assert(flat(await card.locator('.mrw-title').first().innerText()).includes(`${s0.paidCount} of ${s0.payableCount} paid`), 'title');
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `C1-${scheme}.png`) });
        const pay = (n) => card.locator(`.mrw-row[data-pay-row="${n}"]`);
        assert(flat(await card.locator('[data-remind]').innerText()) === 'Remind (1)', await card.locator('[data-remind]').innerText());
        await asks(card.locator('[data-venmo-request]'), 42);
        assert((await pay('Parker').locator('[data-venmo-request]').count()) === 1 && (await pay('Parker').getAttribute('data-paid')) === 'yes', 'Request on Parker, who is Paid');
        for (const n of ['Cam', 'Lee', 'Theodora']) {
          await pay(n).getByRole('button', { name: 'Mark paid' }).click();
          await pay(n).locator('[data-state="paid"]').waitFor({ timeout: 10000 });
        }
        assert((await row('Parker')).owesCents === 0, 'all paid');
        await pay('Parker').getByRole('button', { name: 'Undo' }).click();
        await pay('Parker').getByRole('button', { name: 'Mark paid' }).waitFor({ timeout: 10000 });
        const r = await row('Parker');
        assert(!r.hostShare.paid && r.guests.every((g) => g.paid) && r.owesCents === 1400, `Undo on the player: ${JSON.stringify([r.hostShare, r.guests])}`);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `C2-${scheme}.png`) });
        await pay('Parker').getByRole('button', { name: 'Mark paid' }).click();
        await pay('Parker').locator('[data-state="paid"]').waitFor({ timeout: 10000 });
        for (const n of NAMES) {
          await pay(n).getByRole('button', { name: 'Undo' }).click();
          await pay(n).getByRole('button', { name: 'Mark paid' }).waitFor({ timeout: 10000 });
        }
        const back = await row('Parker');
        assert(back.hostShare.paid && back.owesCents === 4200, 'back to where it was');
        await card.locator('[data-remind]').click();
        const line = page.locator('[data-remind-row="Parker"]');
        await line.waitFor({ timeout: 10000 });
        assert((await page.locator('[data-remind-row]').count()) === 1 && flat(await line.innerText()).includes('owes $42'), await line.innerText());
        await asks(line.locator('[data-venmo-request]'), 42);
        assert(decodeURIComponent(await line.getByRole('link', { name: 'Text Parker' }).getAttribute('href')).includes('$42'), 'the text says $42');
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `C3-remind-${scheme}.png`) });
        await b.noWider(page, 'money');
      });
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    }
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
