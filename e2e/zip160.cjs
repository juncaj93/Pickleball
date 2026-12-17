/* Zip 160 (🎾160.paid) in a real browser, light and dark, 390 px (and 320 px for the ticket line).
 *
 *   node e2e/zip160.cjs      (also run by npm run test:e2e -- zip160)
 *
 *   A  Ryan taps Pay, then Open Venmo: the sheet closes, the card says Verifying payment (Zip 169), no waiting words.
 *   B  Alex's Home: nothing under 5 minutes; after 5 minutes ONE amber card "Check Ryan's $14", "<day>. Opened Venmo, nothing in your email
 *      yet.", Paid and Not paid; the Home badge counts it. Not paid: the card goes and Ryan owes $14 again. Paid: the card goes, Ryan stays paid.
 *   C  Players > Ryan > details: PAYMENT at the top, one switch "Pays another way"; ON: Ryan's I paid shows the card at once, "Tapped I paid."
 *   D  Tickets with credit (Zip 162: inside the last 7 days, the big card): the button just says "Lock in", no credit line; the Pay sheet
 *      says "Pay Entry" (Zip 163) and "Open Venmo · $9" with the $14 and Credit −$5; full credit locks in with no sheet.
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5462;
const TOKEN = 'zip160-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip160-shots');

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
  const { BASE } = await L.startSite({ port: PORT, name: 'zip160', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
  const dash = async () => (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  const ryanSeat = async (sid) => (await dash()).sessions.find((x) => x.id === sid).roster.find((r) => r.name === 'Ryan');
  let at = Date.parse('2026-11-02T09:00:00-05:00');
  const clock = async (ms) => {
    at = ms;
    await w.clock(new Date(ms).toISOString());
  };

  async function player(name, { width = 390, scheme = 'light', query = '/?paysheet=on' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await ctx.route('https://venmo.com/**', (r) => r.abort());
    await post(ctx.request, '/api/me', { playerId: idOf(name) });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pb_games_filter', 'all');
      } catch {}
    });
    const page = await ctx.newPage();
    await page.goto(BASE + query);
    await page.locator('.schedule article, .tc').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    return { ctx, page };
  }
  async function admin({ scheme = 'light', width = 390 } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
    await post(ctx.request, '/api/admin/login', { pin: L.PIN });
    const page = await ctx.newPage();
    await page.goto(BASE + '/admin');
    await page.locator('.tabbar').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    return { ctx, page };
  }
  const checkCards = (page) => page.locator('[data-pay-check]');

  await clock(Date.parse('2026-11-02T09:00:00-05:00'));
  // Live has Alert cards ON for everyone (docs/STAGE_NOTES.md, Zip 13 Q4); the fake world starts with them off (plain cards).
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');

  await check('A Open Venmo on the Pay sheet: the sheet closes, the card says "Verifying payment" (Zip 169), no waiting words; one I paid', async () => {
    const a = await player('Ryan');
    const row = a.page.locator(`#row-${S[1]}`);
    let posts = 0;
    a.page.on('request', (rq) => {
      if (rq.method() === 'POST' && /\/api\/sessions\/[^/]+\/paid$/.test(rq.url())) posts++;
    });
    await row.locator('a.pay-btn').click();
    await a.page.locator('dialog.sheet[open]').waitFor();
    await a.page.locator('dialog.sheet[open] .pay-pair .btn').first().click();
    await a.page.waitForTimeout(2500);
    assert((await a.page.locator('dialog.sheet[open]').count()) === 0, 'the sheet closed');
    const text = squash(await row.innerText());
    assert(/Verifying payment/.test(text), text);
    assert(!/checking|waiting|confirm/i.test(text), `no waiting words: ${text}`); // Zip 167: the quiet "Didn't pay" link is allowed for 5 minutes
    const seat = await ryanSeat(S[1]);
    assert(seat.selfPaid === true && seat.paymentStatus === 'paid' && posts === 1, `${JSON.stringify(seat)} posts ${posts}`);
    await a.page.screenshot({ path: path.join(SHOTS, 'A-paid.png') });
    await a.ctx.close();
  });

  await check('B under 5 minutes: no Check card on Alex\'s Home', async () => {
    await clock(at + 4 * 60_000);
    const a = await admin();
    assert((await checkCards(a.page).count()) === 0, 'a card already');
    await a.ctx.close();
  });

  for (const scheme of ['light', 'dark'])
    await check(`B ${scheme}: after 5 minutes ONE amber card "Check Ryan's $14", the day and "Opened Venmo, nothing in your email yet.", Paid and Not paid`, async () => {
      if (scheme === 'light') await clock(at + 2 * 60_000);
      const a = await admin({ scheme });
      const c = checkCards(a.page);
      await c.first().waitFor({ timeout: 10000 });
      assert((await c.count()) === 1, `${await c.count()} cards`);
      assert(squash(await c.locator('.ac-title').innerText()) === 'Check Ryan’s $14', await c.locator('.ac-title').innerText());
      assert(/^Tue, Nov 3\. Opened Venmo, nothing in your email yet\.$/.test(squash(await c.locator('.ac-sub').innerText())), await c.locator('.ac-sub').innerText());
      assert(squash(await c.locator('[data-check-paid]').innerText()) === 'Paid', 'Paid');
      assert(squash(await c.locator('[data-check-not-paid]').innerText()) === 'Not paid', 'Not paid');
      assert((await c.getAttribute('data-alert-card')) === 'amber', `tone ${await c.getAttribute('data-alert-card')}`);
      const wide = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert(wide, 'the page is wider than the phone');
      await a.page.screenshot({ path: path.join(SHOTS, `B-card-${scheme}.png`) });
      await a.ctx.close();
    });

  await check('B Not paid: the card goes, Ryan owes $14 again (his Pay is back)', async () => {
    const a = await admin();
    await checkCards(a.page).locator('[data-check-not-paid]').click();
    await checkCards(a.page).first().waitFor({ state: 'detached', timeout: 8000 });
    await a.ctx.close();
    const seat = await ryanSeat(S[1]);
    assert(seat.paymentStatus === 'unpaid', JSON.stringify(seat));
    const p = await player('Ryan');
    assert((await p.page.locator(`#row-${S[1]} a.pay-btn`).count()) === 1, 'Pay is back');
    await p.ctx.close();
  });

  await check('B Paid: after another I paid and 5 minutes, Paid confirms it; the card goes, Ryan stays paid', async () => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ryan') });
    await ok(await post(r, `/api/sessions/${S[1]}/paid`, { paid: true, via: 'copy' }), 'I paid (Copy)');
    await clock(at + 6 * 60_000);
    const a = await admin();
    await checkCards(a.page).first().waitFor({ timeout: 10000 });
    await checkCards(a.page).locator('[data-check-paid]').click();
    await checkCards(a.page).first().waitFor({ state: 'detached', timeout: 8000 });
    await a.ctx.close();
    const seat = await ryanSeat(S[1]);
    assert(seat.paymentStatus === 'paid' && seat.selfPaid === false, JSON.stringify(seat));
  });

  // Live has Players redo ON for everyone (docs/STAGE_NOTES.md, Zip 13 Q4); the fake world starts with it off.
  await ok(await put(areq, '/api/admin/players-redo-switch', { on: true }), 'Players redo on');
  for (const scheme of ['light', 'dark'])
    await check(`C ${scheme}: Players > Ryan: PAYMENT at the top with one switch "Pays another way"`, async () => {
      const a = await admin({ scheme });
      await a.page.locator('.tabbar button', { hasText: 'Players' }).click();
      await a.page.locator('[data-pr-row="Ryan"]').first().click();
      const card = a.page.locator('dialog[open] [data-pr-card="payment"]');
      await card.waitFor({ timeout: 8000 });
      assert(squash(await card.innerText()) === 'PAYMENT Pays another way', squash(await card.innerText()));
      const first = await a.page.evaluate(() => {
        const cards = [...document.querySelectorAll('dialog[open] [data-pr-card]')];
        return cards[0] && cards[0].getAttribute('data-pr-card');
      });
      assert(first === 'payment', `first card: ${first}`);
      await a.page.screenshot({ path: path.join(SHOTS, `C-switch-${scheme}.png`) });
      if (scheme === 'dark') {
        await card.locator('[data-pays-another-way]').click();
        await a.page.waitForTimeout(800);
        const p = (await dash()).players.find((x) => x.name === 'Ryan');
        assert(p.paysAnotherWay === true, 'saved');
      }
      await a.ctx.close();
    });

  await check('C Pays another way ON: Ryan\'s I paid shows the card at once, "Tapped I paid."', async () => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ryan') });
    await ok(await post(r, `/api/sessions/${S[3]}/paid`, { paid: true }), 'I paid');
    const a = await admin();
    const c = checkCards(a.page);
    await c.first().waitFor({ timeout: 10000 });
    assert(/Tapped I paid\.$/.test(squash(await c.first().locator('.ac-sub').innerText())), await c.first().locator('.ac-sub').innerText());
    await a.ctx.close();
  });

  // ---- D: tickets with credit. A tournament on Fri Nov 20 at $16, early price $14 until Mon Nov 16, 7 PM. Zip 162: the clock moves to Sat
  // Nov 14 (inside the last 7 days, the big card); the button just says "Lock in" and the card has no credit line (the Pay sheet has it).
  await ok(await put(areq, '/api/admin/tournaments-switch', { on: true }), 'tournaments on');
  await ok(await put(areq, '/api/admin/early-bird-switch', { on: true }), 'early bird on');
  await ok(await put(areq, '/api/admin/adjust-credit-switch', { on: true }), 'adjust credit on');
  const tour = await ok(await post(areq, '/api/admin/tournament', { name: 'The Cold Open', dates: ['2026-11-20'], ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'americano' }), 'create');
  for (const n of ['Fe', 'Ff', 'Fg']) {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    await ok(await post(r, '/api/tournament/signup', { tournamentId: tour.id, level: 300, dates: ['2026-11-20'] }), `${n} signs up`);
  }
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/date`, { date: '2026-11-20' }), 'pick the date');
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/early`, { earlyCents: 1400, until: '2026-11-17T00:00:00.000Z' }), 'early price');
  // Fe, Ff and Fg start with no credit (their only game is unpaid): Fe gets $5, Ff $20, Fg none.
  const potOf = async (n) => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    return (await (await r.get(`${BASE}/api/group`)).json()).credit.balanceCents;
  };
  const give = async (n, cents) => ok(await post(areq, `/api/admin/players/${idOf(n)}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: await potOf(n) }), `credit for ${n}`);
  assert((await potOf('Fe')) === 0 && (await potOf('Ff')) === 0 && (await potOf('Fg')) === 0, 'no credit to start');
  await give('Fe', 500);
  await give('Ff', 2000);
  await clock(Date.parse('2026-11-14T09:00:00-05:00'));

  for (const scheme of ['light', 'dark'])
    for (const width of [390, 320])
      await check(`D ${width} ${scheme}: $5 credit: "Lock in" (no price), no credit line, no strike; it fits`, async () => {
        const p = await player('Fe', { width, scheme, query: '/' });
        const card = p.page.locator('.tc').first();
        await card.locator('[data-tc-lock]').waitFor({ timeout: 15000 });
        assert(squash(await card.locator('[data-tc-lock]').innerText()) === 'Lock in', await card.locator('[data-tc-lock]').innerText());
        assert((await card.locator('[data-tc-was], [data-tc-credit-line]').count()) === 0, 'no strike, no credit line');
        assert(!/credit applied/.test(await card.innerText()), 'no "credit applied"');
        const fits = await p.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        assert(fits, 'nothing wider than the phone');
        await p.page.screenshot({ path: path.join(SHOTS, `D-credit-${width}-${scheme}.png`) });
        await p.ctx.close();
      });

  await check('D Lock in with $5 credit: the Pay sheet says "Pay Alex $9" and carries the numbers ($14, Credit −$5)', async () => {
    const p = await player('Fe', { query: '/' });
    await p.page.locator('.tc [data-tc-lock]').first().click();
    const sheet = p.page.locator('dialog.sheet[open]');
    await sheet.waitFor({ timeout: 8000 });
    // Zip 163: the ticket sheet is "Pay Entry"; the amount after credit is on Open Venmo.
    assert(squash(await sheet.locator('h2').innerText()) === 'Pay Entry', await sheet.locator('h2').innerText());
    assert(squash(await sheet.locator('a.btn').first().innerText()) === 'Open Venmo · $9', await sheet.locator('a.btn').first().innerText());
    assert(squash(await sheet.locator('[data-pay-ticket]').innerText()) === 'The Cold Open $14 Saving $2 with early bird · ends in 2 days Credit −$5', squash(await sheet.locator('[data-pay-ticket]').innerText()));
    await p.page.screenshot({ path: path.join(SHOTS, 'D-pay-sheet.png') });
    await p.ctx.close();
  });

  await check('D full credit: "Lock in"; Lock in locks in with no Pay sheet', async () => {
    const p = await player('Ff', { query: '/' });
    const card = p.page.locator('.tc').first();
    await card.locator('[data-tc-lock]').waitFor({ timeout: 15000 });
    assert(squash(await card.locator('[data-tc-lock]').innerText()) === 'Lock in', await card.locator('[data-tc-lock]').innerText());
    await card.locator('[data-tc-lock]').click();
    await p.page.waitForTimeout(1500);
    assert((await p.page.locator('dialog.sheet[open]').count()) === 0, 'no Pay sheet');
    await p.ctx.close();
  });

  await check('D no credit: "Lock in", no strike, the early line under the buttons', async () => {
    const p = await player('Fg', { query: '/' });
    const card = p.page.locator('.tc').first();
    await card.locator('[data-tc-lock]').waitFor({ timeout: 15000 });
    assert(squash(await card.locator('[data-tc-lock]').innerText()) === 'Lock in', await card.locator('[data-tc-lock]').innerText());
    assert((await card.locator('[data-tc-was], [data-tc-credit-line]').count()) === 0, 'no strike, no credit line');
    assert((await card.locator('[data-tc-early]').count()) === 1, 'the early line');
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
