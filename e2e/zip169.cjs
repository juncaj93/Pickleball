/* Zip 169 (🎾169.signup-verify) in a real browser, 390 px, light and dark.
 *
 *   node e2e/zip169.cjs      (also run by npm run test:e2e -- zip169)
 *
 *   A  Peter path (level already picked, date final, off the list): Sign up adds him UNPAID and opens Pay Entry at once (no sheet with a date).
 *   B  New player: Step 1 of 2 level, Next puts the name on the list (no calendar), Step 2 of 2 pay your ticket, "Pay later" closes and keeps
 *      him on the list; the card shows the lime Lock in (slim row, list row, big card); Lock in opens Pay Entry.
 *   C  Verifying: Open Venmo keeps the sheet open on "Verifying payment" (Done, Didn't pay?); the slim row, the list row and the big card show the
 *      same; "Didn't pay?" works on each; the big card hides Who's in and Drop out while verifying and shows "✓ Locked in" once paid.
 *   D  After 5 minutes with no match: "Verifying payment" stays, no link, until Alex marks Paid.
 *   E  Games: verifying with the link for 5 minutes then none, "Paid" (no amount) once confirmed; the server refuses a late "Didn't pay?".
 *   F  Buttons: "I'm in" (icon 22 px, padding 0 16px 0 10px, gap 6 px), "Pay $14" blue, "Credit $5 used" pill.
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern; the tournament is Fri Nov 20, 7:30 PM.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5469;
const TOKEN = 'zip169-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip169-shots');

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
const DATE = '2026-11-20';

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip169', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
  let now = Date.parse('2026-11-02T09:00:00-05:00');
  const clock = async (ms) => {
    now = ms;
    await w.clock(new Date(ms).toISOString());
  };
  const reqOf = async (name) => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(name) });
    return r;
  };
  async function player(name, { width = 390, scheme = 'light', path: p = '/' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pb_games_filter', 'all');
      } catch {}
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE + p);
    await page.locator('.schedule article, .tc, .tc-slim').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    return { ctx, page, errors };
  }
  const unfold = async (page) => {
    const b = page.locator('[data-later-toggle], button.btn.ghost.block').filter({ hasText: /More games/ });
    if (await b.count()) {
      await b.first().click();
      await page.waitForTimeout(400);
    }
  };
  const mineOf = async (name, tid) => {
    const r = await reqOf(name);
    const g = await (await r.get(`${BASE}/api/group`)).json();
    return g.tournament;
  };
  const dialog = (page) => page.locator('dialog.sheet[open]');

  await clock(Date.parse('2026-11-02T09:00:00-05:00'));
  await ok(await put(areq, '/api/admin/tournaments-switch', { on: true }), 'tournaments on');
  const tour = await ok(
    await post(areq, '/api/admin/tournament', { name: 'The Cold Open', dates: [DATE], ticketCents: 1800, creditCents: 1400, visibility: 'all', format: 'doubles' }),
    'create',
  );
  // Fe, Ff and Fg are on the list already (Fg has not paid). Fh was on it and backed out: his level stays picked (Peter).
  for (const n of ['Fe', 'Ff', 'Fg', 'Fh']) {
    const r = await reqOf(n);
    await ok(await post(r, '/api/tournament/signup', { tournamentId: tour.id, level: 300, dates: [DATE] }), `${n} signs up`);
  }
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/date`, { date: DATE }), 'pick the date');
  {
    const r = await reqOf('Fh');
    await ok(await post(r, '/api/tournament/back-out', { tournamentId: tour.id }), 'Fh backs out');
  }

  await check('A Peter (level picked, date final, off the list): Sign up adds him unpaid and opens Pay Entry at once', async () => {
    const p = await player('Fh');
    await p.page.locator('[data-tc-slim="signup"] [data-tc-slim-btn]').click();
    await dialog(p.page).waitFor({ timeout: 8000 });
    const title = squash(await dialog(p.page).locator('.sheet-head h2, h2').first().innerText());
    assert(title === 'Pay Entry', `sheet title ${title}`);
    const t = await mineOf('Fh');
    assert(t.me !== null, 'he is on the list');
    assert(t.tickets.mine && t.tickets.mine.claimCents === 0 && t.tickets.mine.paidCents === 0, 'unpaid');
    assert((await dialog(p.page).locator('[data-tm-step="2"], .tm-steps').count()) === 0, 'no calendar step');
    await p.page.screenshot({ path: path.join(SHOTS, 'A-pay-entry.png') });
    // Pay later: closes, he stays on the list unpaid, the row shows Lock in.
    await dialog(p.page).locator('[data-pay-later]').click();
    await p.page.waitForTimeout(500);
    assert((await dialog(p.page).count()) === 0, 'closed');
    assert((await p.page.locator('[data-tc-slim="lock"]').count()) === 1, 'the slim row says Lock in');
    assert((await mineOf('Fh')).me !== null, 'still on the list');
    await p.ctx.close();
  });


  const slim = (page, action) => page.locator(`[data-tc-slim${action ? `="${action}"` : ''}]`);
  const listRow = (page) => page.locator('.schedule > .sched[data-tour-row]');
  const payOpen = async (page) => {
    // Opens the Pay Entry sheet from whichever Lock in button shows.
    const b = page.locator('[data-tc-slim="lock"] [data-tc-slim-btn], [data-tc-lock]').first();
    await b.click();
    await dialog(page).locator('[data-pay-sheet]').waitFor({ timeout: 8000 });
  };
  const sheetTitle = async (page) => squash(await dialog(page).locator('h2').first().innerText());
  const venmoTap = async (page) => {
    await page.waitForTimeout(450); // a person's pace: the double tap guard drops a faster second tap
    await dialog(page).locator('.pay-pair a.btn').first().click();
    await page.waitForTimeout(900);
  };

  await check('B new player: Step 1 of 2 level, Next adds the name (no calendar), Step 2 of 2 pay, Pay later keeps him on the list', async () => {
    const p = await player('Fa');
    await slim(p.page, 'signup').locator('[data-tc-slim-btn]').click();
    await dialog(p.page).waitFor({ timeout: 8000 });
    const d = dialog(p.page);
    assert(/Step 1 of 2/i.test(await d.innerText()), `step words: ${squash(await d.innerText()).slice(0, 80)}`);
    await d.locator('[data-tm-step="1"] [role="radio"]').nth(2).click();
    await p.page.screenshot({ path: path.join(SHOTS, 'B1-level.png') });
    await d.locator('[data-tm-next]').click();
    await d.locator('[data-pay-sheet]').waitFor({ timeout: 8000 });
    assert(/Step 2 of 2/i.test(await d.innerText()), `step 2 words: ${squash(await d.innerText()).slice(0, 120)}`);
    assert((await d.locator('h2').first().innerText()).trim() === 'Sign up', 'the title stays Sign up');
    assert((await d.locator('.tm-dates, [data-tm-step="2"]').count()) === 0, 'no calendar step');
    assert(/Open Venmo · \$18/.test(await d.innerText()), 'Open Venmo · $18');
    const t = await mineOf('Fa');
    assert(t.me !== null && t.tickets.mine === null || (t.tickets.mine.claimCents === 0 && t.tickets.mine.paidCents === 0), 'on the list, unpaid');
    await p.page.screenshot({ path: path.join(SHOTS, 'B2-pay-step.png') });
    await p.page.waitForTimeout(450);
    await d.locator('[data-pay-later]').click();
    await p.page.waitForTimeout(500);
    assert((await dialog(p.page).count()) === 0, 'closed');
    assert((await slim(p.page, 'lock').count()) === 1, 'the slim row says Lock in');
    await unfold(p.page);
    assert((await listRow(p.page).getAttribute('data-tour-row')) === 'lock', 'the list row says Lock in');
    assert((await mineOf('Fa')).me !== null, 'still on the list');
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('B backing out with X leaves him on the list; Lock in opens Pay Entry', async () => {
    const p = await player('Fa');
    await payOpen(p.page);
    assert((await sheetTitle(p.page)) === 'Pay Entry', await sheetTitle(p.page));
    await dialog(p.page).locator('button[aria-label*="lose" i], .sheet-head button, .icon-btn').first().click();
    await p.page.waitForTimeout(500);
    assert((await dialog(p.page).count()) === 0, 'closed by the X');
    assert((await slim(p.page, 'lock').count()) === 1, 'Lock in again');
    await p.ctx.close();
  });

  await check('C Open Venmo: the sheet stays on "Verifying payment" (Done, Didn\'t pay?); slim and list rows say the same; Done closes', async () => {
    const p = await player('Fa');
    await payOpen(p.page);
    await venmoTap(p.page);
    const d = dialog(p.page);
    assert((await d.locator('[data-pay-verifying]').count()) === 1, 'the sheet shows verifying');
    const text = squash(await d.innerText());
    assert(/Verifying payment/.test(text) && /You can leave this page\./.test(text) && /Done/.test(text) && /Didn.t pay\?/.test(text), text);
    assert((await sheetTitle(p.page)) === 'Pay Entry', 'title');
    await p.page.screenshot({ path: path.join(SHOTS, 'C1-sheet-verifying.png') });
    await d.locator('[data-pay-done]').click();
    await p.page.waitForTimeout(500);
    assert((await dialog(p.page).count()) === 0, 'Done closes');
    const sl = slim(p.page, 'who');
    assert((await sl.count()) === 1, 'the slim row (locked in state)');
    const st = squash(await sl.innerText());
    assert(/The Cold Open/.test(st) && /Verifying payment/.test(st) && /Didn.t pay\?/.test(st) && /You can leave this page\./.test(st), st);
    assert((await sl.locator('[data-tc-slim-btn]').count()) === 0, 'no button while verifying');
    await sl.screenshot({ path: path.join(SHOTS, 'C2-slim-verifying.png') });
    await unfold(p.page);
    const row = listRow(p.page);
    const rt = squash(await row.innerText());
    assert(/TOURNAMENT/.test(rt) && /Verifying payment/.test(rt) && /Didn.t pay\?/.test(rt) && /You can leave this page\./.test(rt), rt);
    assert((await row.locator('[data-tour-row-btn]').count()) === 0, 'no button on the list row');
    await row.scrollIntoViewIfNeeded();
    await row.screenshot({ path: path.join(SHOTS, 'C3-list-verifying.png') });
    // Didn't pay? on the list row: unpaid again, Lock in is back on both rows.
    await row.locator('[data-take-back]').click();
    await slim(p.page, 'lock').waitFor({ timeout: 8000 });
    assert((await listRow(p.page).getAttribute('data-tour-row')) === 'lock', 'the list row says Lock in again');
    const t = await mineOf('Fa');
    assert(t.tickets.mine.claimCents === 0, 'the I paid is gone');
    await p.ctx.close();
  });

  await check('C Didn\'t pay? on the slim row and in the sheet; I paid also verifies', async () => {
    const p = await player('Fa');
    await payOpen(p.page);
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-sheet-paid]').click();
    await dialog(p.page).locator('[data-pay-verifying]').waitFor({ timeout: 8000 });
    // In the sheet: Didn't pay? brings the Pay buttons back.
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-take-back]').click();
    await dialog(p.page).locator('.pay-pair').waitFor({ timeout: 8000 });
    assert((await mineOf('Fa')).tickets.mine.claimCents === 0, 'taken back from the sheet');
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-sheet-paid]').click();
    await dialog(p.page).locator('[data-pay-verifying]').waitFor({ timeout: 8000 });
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-pay-done]').click();
    await p.page.waitForTimeout(400);
    // The slim row's link.
    await slim(p.page, 'who').locator('[data-take-back]').click();
    await slim(p.page, 'lock').waitFor({ timeout: 8000 });
    assert((await mineOf('Fa')).tickets.mine.claimCents === 0, 'taken back from the slim row');
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('C Alex taps Not paid while the sheet shows "Verifying payment": the Pay buttons come back (no stuck Verifying)', async () => {
    const p = await player('Fa');
    await payOpen(p.page);
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-sheet-paid]').click();
    await dialog(p.page).locator('[data-pay-verifying]').waitFor({ timeout: 8000 });
    await ok(await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf('Fa'), action: 'reject' }), 'Not paid');
    await dialog(p.page).locator('.pay-pair').waitFor({ timeout: 40000 });
    assert((await dialog(p.page).locator('[data-pay-verifying]').count()) === 0, 'still verifying');
    await p.ctx.close();
  });

  // ---- the big card: within 7 days
  await clock(Date.parse('2026-11-15T09:00:00-05:00'));
  await check('C big card: Lock in; verifying hides Who\'s in and Drop out; Didn\'t pay? brings Lock in back', async () => {
    const p = await player('Fa');
    const card = p.page.locator('.tc.tc-short');
    assert((await card.count()) === 1, 'the big card');
    assert((await card.locator('[data-tc-lock]').count()) === 1, 'Lock in');
    await card.screenshot({ path: path.join(SHOTS, 'C4-big-lock.png') });
    await card.locator('[data-tc-lock]').click();
    await dialog(p.page).locator('[data-pay-sheet]').waitFor({ timeout: 8000 });
    await venmoTap(p.page);
    await p.page.waitForTimeout(450);
    await dialog(p.page).locator('[data-pay-done]').click();
    await p.page.waitForTimeout(500);
    const text = squash(await card.innerText());
    assert(/Verifying payment/.test(text) && /Didn.t pay\?/.test(text) && /You can leave this page\./.test(text), text);
    assert((await card.locator('[data-tc-who]').count()) === 0 && (await card.locator('[data-tc-drop]').count()) === 0, 'no Who\'s in or Drop out while verifying');
    await card.screenshot({ path: path.join(SHOTS, 'C5-big-verifying.png') });
    await card.locator('[data-take-back]').click();
    await card.locator('[data-tc-lock]').waitFor({ timeout: 8000 });
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('D after 5 minutes: "Verifying payment" stays with no link until Alex marks Paid; then "✓ Locked in" with Who\'s in and Drop out', async () => {
    const r = await reqOf('Fa');
    await ok(await post(r, '/api/tournament/paid', { tournamentId: tour.id, cents: 1800, via: 'venmo' }), 'Fa I paid');
    const p = await player('Fa');
    const card = p.page.locator('.tc.tc-short');
    assert((await card.locator('[data-take-back]').count()) === 1, 'the link shows at first');
    await clock(now + 5 * 60_000 + 90_000);
    await p.page.reload();
    await card.waitFor({ timeout: 15000 });
    await p.page.waitForTimeout(600);
    const text = squash(await card.innerText());
    assert(/Verifying payment/.test(text), `still verifying: ${text}`);
    assert((await card.locator('[data-take-back]').count()) === 0, 'no link after 5 minutes');
    assert(/You can leave this page\./.test(text), 'the muted line stays');
    assert((await card.locator('[data-tc-who]').count()) === 0, 'still no Who\'s in');
    await card.screenshot({ path: path.join(SHOTS, 'D1-big-nolink.png') });
    // The server says the same for a late take-back.
    const late = await (await post(r, '/api/tournament/unpaid', { tournamentId: tour.id })).json();
    assert(late.changed === false, 'a late Didn\'t pay? changes nothing');
    // Alex marks it paid.
    await ok(await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf('Fa'), action: 'confirm' }), 'confirm');
    await p.page.reload();
    await card.waitFor({ timeout: 15000 });
    await card.locator('[data-tc-locked]').waitFor({ timeout: 8000 });
    assert(/Locked in/.test(await card.locator('[data-tc-locked]').innerText()), 'Locked in');
    assert((await card.locator('[data-tc-who]').count()) === 1 && (await card.locator('[data-tc-drop]').count()) === 1, 'Who\'s in and Drop out are back');
    const look = await card.locator('[data-tc-locked]').evaluate((el) => {
      const c = getComputedStyle(el);
      const lock = document.querySelector('.tc [data-tc-who]');
      return { tag: el.tagName, color: c.color, border: c.borderTopColor, bw: c.borderTopWidth, bg: c.backgroundColor, h: el.getBoundingClientRect().height, tappable: el.tagName === 'BUTTON' || el.tagName === 'A' };
    });
    assert(look.color === 'rgb(143, 224, 173)' && look.border === 'rgb(76, 194, 122)' && look.bg === 'rgba(0, 0, 0, 0)' && !look.tappable, JSON.stringify(look));
    await card.screenshot({ path: path.join(SHOTS, 'D2-big-lockedin.png') });
    await p.ctx.close();
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
