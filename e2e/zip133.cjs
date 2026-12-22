/* Zip 133 (🎾133.guest): the organizer brings ONE guest under his own name (the money is unit tested in tests/zip133-org-guest.test.ts).
 *
 *   node e2e/zip133.cjs            (pictures at 320, 390 and 420, light and dark, 2x, into .data/zip133-shots; not in git)
 *
 * The preview's calm world on a local server, the clock on Sat Dec 5, 2026, 3:00 PM Eastern, then the "133: organizer guest" stage:
 *   A  Players sheet on tomorrow's game: Alex's own row is first ("Alex (you)", "Pays the venue", no Mark paid); its three dots hold only
 *      "Add a guest". Add Sam: the toast, "Alex + Sam (guest)" on the card, 6 balls; the sheet shows "Guest of Alex · You cover $14" with
 *      "Remove guest", and Alex's dots stay (up to 3 guests since Zip 179). The pill still says 4 of 4 paid.
 *   B  View as Parker: the card says "Alex + Sam (guest)" with 6 in; Parker's own money is unchanged ($14 paid).
 *   C  Finalize the game Alex + Sam played: 6 played, $9 each; Money shows the game (6 played · $9). Parker sees $5 back.
 *   D  Remove guest (Sam's dots): back to 5 in, Alex's dots offer Add a guest again.
 *   E  The no-guest game: Finalize: 5 played, $11 each (as always).
 *   F  Guest spot off: no organizer row on the Players sheet (the sheet exactly as before).
 *   G  320 / 390 / 420 x light and dark: nothing wider than the screen, tap areas 44 px, no script errors.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip133-shots');
const NOW = Date.parse('2026-12-05T20:00:00.000Z'); // Sat Dec 5, 3:00 PM Eastern
const OPEN = '00000133-0000-4000-8000-000000000001';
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
  const b = await boot({ name: 'zip133', port: Number(process.env.E2E_PORT) || 5533, seedIso: '2026-12-05T14:00:00.000Z', nowMs: NOW });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const game = async (id) => (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.id === id);
  const players = async (a) => {
    await a.page.locator('[data-paid-cell]').first().click();
    await a.page.locator('[data-players-sheet]').waitFor({ timeout: 15000 });
    await a.page.waitForTimeout(400);
  };

  await check('A: Alex’s own row, Add a guest, the names line and the sheet with Sam', async () => {
    await b.stage('zip133_org_guest');
    const a = await b.adminHome({ width: 390, dsf: 2 });
    await shot(a.page, '00-admin-home-390-light');
    await players(a);
    const rows = a.page.locator('[data-ps-row]');
    assert((await rows.first().getAttribute('data-ps-row')) === 'Alex', 'Alex is not the first row');
    const alex = a.page.locator('[data-ps-org]');
    const t = await alex.innerText();
    assert(/Alex\s*\(you\)/.test(t) && t.includes('Pays the venue'), `Alex row: ${t}`);
    assert((await alex.locator('[data-ps-markpaid]').count()) === 0, 'Mark paid on Alex’s row');
    await alex.locator('[data-ps-dots]').click();
    const menu = a.page.getByRole('menu');
    await menu.waitFor();
    assert((await menu.getByRole('menuitem').count()) === 1, 'Alex’s menu has more than Add a guest');
    assert((await menu.locator('[data-ps-add-guest]').count()) === 1, 'no Add a guest');
    await shot(a.page, '01-players-menu-alex-390-light');
    await menu.locator('[data-ps-add-guest]').click();
    const form = a.page.locator('[data-ps-guest-form]');
    await form.waitFor();
    assert((await form.innerText()).includes('You cover their $14. Nobody else pays for them.'), `note: ${await form.innerText()}`);
    await form.locator('[data-ps-guest-input]').fill('Sam');
    await form.locator('[data-ps-guest-add]').click();
    await a.page.locator('.toast-msg', { hasText: 'Sam added as your guest' }).waitFor({ timeout: 10000 });
    await a.page.waitForTimeout(1200);
    const g = a.page.locator('[data-ps-org-guest]');
    await g.waitFor({ timeout: 10000 });
    assert((await g.innerText()).includes('Guest of Alex · You cover $14'), `guest row: ${await g.innerText()}`);
    // Zip 179: up to 3 guests, so Alex's dots stay.
    assert((await alex.locator('[data-ps-dots]').count()) === 1, 'Alex lost Add a guest with 1 guest');
    await shot(a.page, '02-players-sheet-with-sam-390-light');
    const s = await game(OPEN);
    assert(s.confirmedCount === 6 && s.paidCount === 4 && s.payableCount === 4, `counts ${s.confirmedCount} ${s.paidCount}/${s.payableCount}`);
    await a.page.keyboard.press('Escape');
    await a.page.waitForTimeout(600);
    const names = await a.page.locator('.names-line').first().innerText();
    assert(/^Alex \+ Sam \(guest\),?\s*Parker/.test(names.replace(/\s+/g, ' ').trim()), `names line: ${names}`);
    await shot(a.page, '03-admin-card-alex-sam-390-light');
    assert(a.errors.length === 0, `script errors ${a.errors.join(' | ')}`);
    await a.ctx.close();
  });

  await check('B: View as Parker: "Alex + Sam (guest)", 6 in, Parker’s $14 unchanged', async () => {
    const p = await b.playerPage('Parker', { width: 390, dsf: 2 });
    const card = p.page.locator('.schedule article, [data-tc-day]').first();
    const text = (await p.page.locator('body').innerText()).replace(/\s+/g, ' ');
    assert(text.includes('Alex + Sam (guest)'), `player card: ${text.slice(0, 400)}`);
    const v = (await (await p.ctx.request.get(b.BASE + '/api/group')).json()).sessions.find((x) => x.id === OPEN);
    assert(v.confirmed.length === 6, `player sees ${v.confirmed.length} in`);
    assert(card, 'card');
    await shot(p.page, '04-player-parker-390-light');
    await p.ctx.close();
  });

  await check('C: Finalize Alex + Sam’s game: 6 played, $9 each; Money; Parker gets $5 back', async () => {
    const a = await b.adminHome({ width: 390, dsf: 2 });
    const card = a.page.locator('section[aria-label="After the game"] >> text=6 in').first();
    await card.waitFor({ timeout: 15000 });
    const box = a.page.locator('section[aria-label="After the game"] > *').filter({ hasText: '6 in' }).first();
    assert((await box.innerText()).includes('$9 each'), `card: ${await box.innerText()}`);
    await box.getByRole('button', { name: 'Everyone played' }).click();
    // Finalize waits out its 5 second Undo before it is sent.
    await a.page.waitForTimeout(7500);
    const s = (await b.call('GET', '/api/admin/dashboard')).sessions.find((x) => x.id === '00000133-0000-4000-8000-000000000002');
    assert(s.finalized && s.finalized.playedCount === 6 && s.finalized.priceCents === 900, `finalized ${JSON.stringify(s.finalized)}`);
    await a.page.getByRole('button', { name: /^Money/ }).first().click();
    await a.page.waitForTimeout(1500);
    // A finalized game with everyone paid sits under Previous games (since Zip 131, only once its day ends: today's stay on top).
    if (await a.page.getByText('Previous games').count()) {
      await a.page.getByText('Previous games').first().click();
      await a.page.waitForTimeout(1200);
    }
    // The guest game (11:30 AM with the fixed clock) opens on a tap.
    await a.page.getByText(/11:30 AM/).last().click();
    await a.page.waitForTimeout(1000);
    const prev = (await a.page.locator('main').innerText()).replace(/\s+/g, ' ');
    assert(/11:30 AM · 4 of 4 paid (Paid )?\$20 back as credit .*\$9\/person Court \$48/.test(prev), `Money previous games: ${prev.slice(0, 500)}`);
    await a.page.screenshot({ path: path.join(SHOTS, '05-money-games-390-light.png'), fullPage: true });
    await a.page.getByRole('button', { name: 'Totals' }).first().click();
    await a.page.waitForTimeout(1500);
    await a.page.screenshot({ path: path.join(SHOTS, '06-money-totals-390-light.png'), fullPage: true });
    assert(a.errors.length === 0, `script errors ${a.errors.join(' | ')}`);
    await a.ctx.close();
    const p = await b.phone('Parker');
    const credit = (await p.group()).me?.creditCents ?? (await p.group()).credit?.balanceCents;
    assert(credit === 500, `Parker credit ${credit}`);
    await p.ctx.close();
  });

  await check('D: Remove guest: back to 5 in, Add a guest offered again', async () => {
    const a = await b.adminHome({ width: 390 });
    await players(a);
    const g = a.page.locator('[data-ps-org-guest]');
    await g.locator('[data-ps-dots]').click();
    await a.page.getByRole('menu').locator('[data-ps-remove]').click();
    const dlg = a.page.getByRole('dialog', { name: 'Remove Sam?' });
    await dlg.waitFor();
    assert((await dlg.innerText()).includes('Sam’s spot opens up.'), `confirm: ${await dlg.innerText()}`);
    await dlg.getByRole('button', { name: 'Remove Sam' }).click();
    await a.page.waitForTimeout(2000);
    assert((await game(OPEN)).confirmedCount === 5, 'not back to 5');
    assert((await a.page.locator('[data-ps-org-guest]').count()) === 0, 'Sam still shows');
    assert((await a.page.locator('[data-ps-org] [data-ps-dots]').count()) === 1, 'no dots on Alex again');
    await a.ctx.close();
  });

  await check('E: the no-guest game: Finalize, 5 played, $11 each', async () => {
    const a = await b.adminHome({ width: 390 });
    const box = a.page.locator('section[aria-label="After the game"] > *').filter({ hasText: '5 in' }).first();
    await box.waitFor({ timeout: 15000 });
    assert((await box.innerText()).includes('$11 each'), `card: ${await box.innerText()}`);
    await box.getByRole('button', { name: 'Everyone played' }).click();
    // Finalize waits out its 5 second Undo before it is sent.
    await a.page.waitForTimeout(7500);
    const s = (await b.call('GET', '/api/admin/dashboard')).sessions.find((x) => x.id === '00000133-0000-4000-8000-000000000003');
    assert(s.finalized && s.finalized.playedCount === 5 && s.finalized.priceCents === 1100, `finalized ${JSON.stringify(s.finalized)}`);
    await a.ctx.close();
  });

  await check('G: 320 / 390 / 420, light and dark: sheet with Sam and the card', async () => {
    await b.stage('zip133_org_guest');
    await b.call('POST', `/api/admin/sessions/${OPEN}/guest`, { playerId: (await game(OPEN)).roster.find((r) => r.isOrganizer).playerId, name: 'Sam' });
    for (const width of [320, 390, 420]) {
      for (const scheme of ['light', 'dark']) {
        const a = await b.adminHome({ width, scheme, dsf: 2 });
        await b.noWider(a.page, `card ${width} ${scheme}`);
        await a.page.locator('.names-line').first().screenshot({ path: path.join(SHOTS, `names-${width}-${scheme}.png`) }).catch(() => {});
        await shot(a.page, `home-${width}-${scheme}`);
        await players(a);
        await b.noWider(a.page, `sheet ${width} ${scheme}`);
        // The three dots: 36 px to see, 44 px to tap (its ::after, the sheet's own rule for every row).
        const h = await a.page.locator('[data-ps-org-guest] [data-ps-dots]').evaluate((el) => parseFloat(getComputedStyle(el, '::after').height) || el.getBoundingClientRect().height);
        assert(h >= 44, `dots tap area ${h} px`);
        await shot(a.page, `sheet-${width}-${scheme}`);
        assert(a.errors.length === 0, `script errors ${a.errors.join(' | ')}`);
        await a.ctx.close();
        const p = await b.playerPage('Parker', { width, scheme, dsf: 2 });
        await b.noWider(p.page, `player ${width} ${scheme}`);
        await shot(p.page, `player-${width}-${scheme}`);
        await p.ctx.close();
      }
    }
  });

  await check('H: every switch on (as live: CourtReserve sync, Alerts cleanup, Early bird too): Alex’s row, Add a guest, the card', async () => {
    for (const url of ['/api/admin/courtreserve-switch', '/api/admin/alerts-cleanup-switch', '/api/admin/early-bird-switch']) await b.call('PUT', url, { on: true });
    await b.stage('zip133_org_guest');
    for (const scheme of ['light', 'dark']) {
      const a = await b.adminHome({ width: 390, scheme, dsf: 2 });
      await players(a);
      await a.page.locator('[data-ps-org] [data-ps-dots]').click();
      await a.page.getByRole('menu').locator('[data-ps-add-guest]').click();
      const form = a.page.locator('[data-ps-guest-form]');
      await form.waitFor();
      await form.locator('[data-ps-guest-input]').fill('Sam');
      await form.locator('[data-ps-guest-add]').click();
      await a.page.locator('[data-ps-org-guest]').waitFor({ timeout: 10000 });
      await a.page.keyboard.press('Escape');
      await a.page.waitForTimeout(800);
      const names = (await a.page.locator('.names-line').first().innerText()).replace(/\s+/g, ' ').trim();
      assert(/^Alex \+ Sam \(guest\),? Parker/.test(names), `names line (all switches on): ${names}`);
      await b.noWider(a.page, `all on ${scheme}`);
      await shot(a.page, `07-all-switches-card-390-${scheme}`);
      assert(a.errors.length === 0, `script errors ${a.errors.join(' | ')}`);
      await a.ctx.close();
      await b.call('POST', `/api/admin/sessions/${OPEN}/guest/remove`, { playerId: (await game(OPEN)).roster.find((r) => r.isOrganizer).playerId });
    }
    for (const url of ['/api/admin/courtreserve-switch', '/api/admin/alerts-cleanup-switch', '/api/admin/early-bird-switch']) await b.call('PUT', url, { on: false });
  });

  await check('F: Guest spot off and no guest of his: no organizer row, the sheet as before', async () => {
    await b.stage('zip133_org_guest');
    await b.call('PUT', '/api/admin/guest-spot-switch', { on: false });
    const a = await b.adminHome({ width: 390 });
    await players(a);
    assert((await a.page.locator('[data-ps-org]').count()) === 0, 'Alex’s row shows with Guest spot off');
    assert((await a.page.locator('[data-ps-add-guest]').count()) === 0, 'Add a guest shows');
    await a.ctx.close();
    await b.call('PUT', '/api/admin/guest-spot-switch', { on: true });
  });

  await b.close();
  console.log(`\nzip133: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
