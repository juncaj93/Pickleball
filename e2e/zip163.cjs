/* Zip 163 (🎾163.tourney-list) in a real browser, light and dark, 375 and 393 px.
 *
 *   node e2e/zip163.cjs      (also run by npm run test:e2e -- zip163)
 *
 *   A  14+ days away (18 days): the pinned slim row AND a game-card row in the games list on its date: TOURNAMENT, the name on ONE line, one
 *      button (Sign up lime, Lock in lime, Who's in gray), the same button as the slim row. Light: light card, dark green tile. Dark: dark green
 *      card, see-through tile. Folded More games: hidden when its date is after the last game showing; opened: in date order. My games: only
 *      a player on its list. Its buttons do what the slim row's do; tapping the card itself opens nothing.
 *   B  The Pay sheet: "Pay Entry", "Open Venmo · $14" (no credit), "Open Venmo · $9" ($5 credit), the link carries the same amount.
 *   C  8 to 13 days (11 days): the slim row only, no list row.
 *   D  Within 7 days: the big card, no list row; the card's "Save $2 for 3 more days" and the sheet's "ends in 3 days" agree (Sat 8 PM to a
 *      Tue 7 PM deadline: 71 hours, the old card said 2); after the deadline "Open Venmo · $16".
 * Starts its own dev server with the fake group (e2e/layout-lib.cjs), clock Mon Nov 2, 9:00 AM Eastern; the tournament is Fri Nov 20, 7:30 PM.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5483;
const TOKEN = 'zip163-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip163-shots');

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
const START = '2026-11-21T00:30:00.000Z'; // Fri Nov 20, 7:30 PM EST

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip163', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, idOf, areq } = w;
  const phone = (width, scheme) => ({
    viewport: { width, height: 860 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: L.UA,
    colorScheme: scheme,
    reducedMotion: 'reduce',
  });
  const clock = async (iso) => w.clock(new Date(Date.parse(iso)).toISOString());

  async function player(name, { width = 393, scheme = 'light', filter = 'all' } = {}) {
    const ctx = await browser.newContext(phone(width, scheme));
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
    await page.waitForTimeout(500);
    return { ctx, page, errors };
  }
  /** Open More games when it is folded (either kind of fold). */
  const unfold = async (page) => {
    const b = page.locator('[data-later-toggle], button.btn.ghost.block').filter({ hasText: /More games/ });
    if (await b.count()) {
      await b.first().click();
      await page.waitForTimeout(400);
    }
  };
  /** The list order: every game's start and where the tournament row sits. */
  const listOrder = (page) =>
    page.evaluate(async () => {
      const g = await (await fetch('/api/group')).json();
      const at = Object.fromEntries(g.sessions.map((s) => [s.id, s.startsAt]));
      return [...document.querySelectorAll('.schedule > .sched')].map((el) => (el.hasAttribute('data-tour-row') ? 'tour' : at[el.id.replace(/^row-/, '')]));
    });
  /** The row's look: one line name, sizes, colors. */
  const rowFacts = (page) =>
    page.evaluate(() => {
      const row = document.querySelector('.schedule > .sched[data-tour-row]');
      const name = row.querySelector('.tl-name');
      const kicker = row.querySelector('.tl-kicker');
      const btn = row.querySelector('[data-tour-row-btn]');
      const tile = row.querySelector('.tl-tile');
      const lh = parseFloat(getComputedStyle(name).lineHeight);
      const r = row.getBoundingClientRect();
      const k = kicker.getBoundingClientRect();
      const n = name.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      const lum = (c) => {
        const m = c.match(/\d+(\.\d+)?/g).map(Number);
        return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
      };
      const bgOf = (el) => getComputedStyle(el).backgroundImage !== 'none' ? 'gradient' : getComputedStyle(el).backgroundColor;
      return {
        nameLines: Math.round(n.height / lh),
        nameFits: name.scrollWidth <= name.clientWidth + 1,
        gapAbove: n.top - k.bottom,
        gapBelow: b.top - n.bottom,
        btnH: b.height,
        inside: r.right <= window.innerWidth && b.right <= r.right && document.documentElement.scrollWidth <= window.innerWidth,
        cardBg: bgOf(row),
        tileBg: bgOf(tile),
        dayColor: getComputedStyle(tile.querySelector('.day')).color,
        dowLum: lum(getComputedStyle(tile.querySelector('.dow')).color),
        kickerColor: getComputedStyle(kicker).color,
        btnBg: getComputedStyle(btn).backgroundColor,
        text: row.innerText.replace(/\s+/g, ' ').trim(),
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
  // Early price $14 until Tue Nov 17, 7 PM Eastern.
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/early`, { earlyCents: 1400, until: '2026-11-18T00:00:00.000Z' }), 'early price');
  const potOf = async (n) => {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf(n) });
    return (await (await r.get(`${BASE}/api/group`)).json()).credit.balanceCents;
  };
  const give = async (n, cents) => ok(await post(areq, `/api/admin/players/${idOf(n)}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: await potOf(n) }), `credit for ${n}`);
  await give('Fe', 500);
  await give('Ff', 2000);
  // Ff locks in with full credit: Who's in.
  {
    const r = (await browser.newContext()).request;
    await post(r, '/api/me', { playerId: idOf('Ff') });
    await ok(await post(r, '/api/tournament/lock', { tournamentId: tour.id, intent: 'lock', priceCents: 1400 }), 'Ff locks in');
  }

  // ---- A: 18 days away
  for (const scheme of ['light', 'dark'])
    for (const width of [375, 393])
      for (const [who, label, action] of [
        ['Fh', 'Sign up', 'signup'],
        ['Fg', 'Lock in', 'lock'],
        ['Ff', 'Who’s in', 'who'],
      ])
        await check(`A ${width} ${scheme} ${who}: slim row and list row "${label}", one line, its look`, async () => {
          const p = await player(who, { width, scheme });
          assert((await p.page.locator(`[data-tc-slim="${action}"]`).count()) === 1, 'the slim row stays pinned');
          await unfold(p.page);
          const row = p.page.locator('.schedule > .sched[data-tour-row]');
          assert((await row.count()) === 1, 'one list row');
          assert((await row.getAttribute('data-tour-row')) === action, await row.getAttribute('data-tour-row'));
          await row.scrollIntoViewIfNeeded();
          const f = await rowFacts(p.page);
          // The test tournament is 2.5 hours long (its plan's length; the mock's is 2).
          assert(f.text === `FRI 20 NOV 7:30 PM 2.5 hours TOURNAMENT The Americano Classic ${label}`, `words: ${f.text}`);
          assert(f.nameLines === 1 && f.nameFits, `the name on one line, never cut (${f.nameLines})`);
          assert(Math.abs(f.gapAbove - f.gapBelow) <= 3, `even gaps (${f.gapAbove} / ${f.gapBelow})`);
          assert(f.btnH >= 44, `44 px tap target (${f.btnH})`);
          assert(f.inside, 'nothing wider than the phone');
          assert(f.dayColor === 'rgb(255, 255, 255)', `white day number (${f.dayColor})`);
          assert(f.dowLum > 0.7, 'lime weekday');
          const lime = f.btnBg === 'rgb(216, 240, 59)';
          assert(action === 'who' ? !lime : lime, `button color ${f.btnBg}`);
          if (scheme === 'dark') {
            assert(f.cardBg === 'gradient', 'dark green card');
            assert(f.tileBg === 'rgba(0, 0, 0, 0)', `see-through tile (${f.tileBg})`);
            assert(f.kickerColor === 'rgb(216, 240, 59)', `lime label (${f.kickerColor})`);
          } else {
            assert(f.cardBg !== 'gradient', 'a light card');
            assert(f.tileBg === 'gradient', 'dark green tile');
            assert(f.kickerColor !== 'rgb(216, 240, 59)', 'site green label');
          }
          // The card itself is not a tap.
          await row.locator('.tl-name').click();
          await p.page.waitForTimeout(300);
          assert((await p.page.locator('dialog[open]').count()) === 0, 'a tap on the card opens nothing');
          await row.screenshot({ path: path.join(SHOTS, `A-${who}-${width}-${scheme}.png`) });
          assert(p.errors.length === 0, p.errors.join(' | '));
          await p.ctx.close();
        });

  await check('A folded: hidden while its date is after the last game showing; opened: in date order', async () => {
    const p = await player('Fh');
    const before = await listOrder(p.page);
    const shownBefore = before.filter((x) => x !== 'tour');
    const lastShown = shownBefore[shownBefore.length - 1];
    if (before.includes('tour')) assert(Date.parse(lastShown) > Date.parse(START), `a showing game is after it: ${before.join(', ')}`);
    else assert(Date.parse(lastShown) < Date.parse(START), `folded and after the last game: hidden (${before.join(', ')})`);
    await unfold(p.page);
    const after = await listOrder(p.page);
    const i = after.indexOf('tour');
    assert(i >= 0, 'shown once opened');
    assert(after.slice(0, i).every((x) => Date.parse(x) <= Date.parse(START)), `earlier games above: ${after.join(', ')}`);
    assert(after.slice(i + 1).every((x) => Date.parse(x) > Date.parse(START)), `later games below: ${after.join(', ')}`);
    await p.ctx.close();
  });

  await check('A My games: not on the list = no list row; on the list = the row', async () => {
    const a = await player('Fh', { filter: 'mine' });
    await unfold(a.page);
    assert((await a.page.locator('.schedule > .sched[data-tour-row]').count()) === 0, 'not on its list: no row');
    await a.ctx.close();
    const b = await player('Fg', { filter: 'mine' });
    await unfold(b.page);
    assert((await b.page.locator('.schedule > .sched[data-tour-row="lock"]').count()) === 1, 'on its list: the row');
    await b.ctx.close();
  });

  await check('A the row’s buttons: Sign up opens Sign up; Who’s in opens Who’s in', async () => {
    const a = await player('Fh');
    await unfold(a.page);
    await a.page.locator('[data-tour-row-btn="signup"]').click();
    await a.page.locator('dialog[open] [data-level="300"]').waitFor({ timeout: 8000 });
    await a.ctx.close();
    const b = await player('Ff');
    await unfold(b.page);
    await b.page.locator('[data-tour-row-btn="who"]').click();
    await b.page.locator('dialog.sheet[open] [data-tw-in]').waitFor({ timeout: 8000 });
    await b.ctx.close();
  });

  // ---- B: the Pay sheet from the list row's Lock in
  for (const scheme of ['light', 'dark'])
    for (const [who, amt, block] of [
      ['Fg', '$14', 'The Americano Classic $14 Saving $2 with early bird · ends in 15 days'],
      ['Fe', '$9', 'The Americano Classic $14 Saving $2 with early bird · ends in 15 days Credit −$5'],
    ])
      await check(`B ${scheme} ${who}: Lock in from the list row opens "Pay Entry", "Open Venmo · ${amt}", the link says ${amt}`, async () => {
        const p = await player(who, { scheme });
        await unfold(p.page);
        await p.page.locator('[data-tour-row-btn="lock"]').click();
        const sheet = p.page.locator('dialog.sheet[open]');
        await sheet.waitFor({ timeout: 8000 });
        assert(squash(await sheet.locator('h2').innerText()) === 'Pay Entry', await sheet.locator('h2').innerText());
        assert(squash(await sheet.locator('[data-pay-ticket]').innerText()) === block, squash(await sheet.locator('[data-pay-ticket]').innerText()));
        const venmo = sheet.locator('a.btn').first();
        assert(squash(await venmo.innerText()) === `Open Venmo · ${amt}`, await venmo.innerText());
        const href = await venmo.getAttribute('href');
        const linkAmt = Number(new URL(href).searchParams.get('amount'));
        assert(`$${linkAmt}` === amt, `link amount ${linkAmt}`);
        assert((await sheet.locator('[data-copy-venmo]').count()) === 1 && (await sheet.locator('[data-sheet-paid]').count()) === 1, 'Copy and I paid stay');
        await p.page.screenshot({ path: path.join(SHOTS, `B-${who}-${scheme}.png`) });
        await p.ctx.close();
      });

  // ---- C: 11 days away: the slim row only
  await clock('2026-11-09T09:00:00-05:00');
  for (const scheme of ['light', 'dark'])
    await check(`C ${scheme} 11 days away: the slim row only, no list row (More games opened too)`, async () => {
      const p = await player('Fg', { scheme });
      assert((await p.page.locator('[data-tc-slim="lock"]').count()) === 1, 'slim row');
      await unfold(p.page);
      assert((await p.page.locator('[data-tour-row]').count()) === 0, 'no list row');
      await p.ctx.close();
    });

  // ---- D: within 7 days: the big card; the day counts agree
  await clock('2026-11-14T20:00:00-05:00');
  for (const scheme of ['light', 'dark'])
    await check(`D ${scheme} Sat 8 PM: the big card, no list row; "Save $2 for 3 more days" and the sheet's "ends in 3 days"`, async () => {
      const p = await player('Fg', { scheme });
      assert((await p.page.locator('[data-tc-slim]').count()) === 0, 'no slim row');
      await unfold(p.page);
      assert((await p.page.locator('[data-tour-row]').count()) === 0, 'no list row');
      const card = p.page.locator('.tc-short').first();
      await card.locator('[data-tc-lock]').waitFor({ timeout: 10000 });
      const foot = squash(await p.page.locator('[data-tc-early]').first().innerText());
      assert(foot === 'Save $2 for 3 more days', foot);
      await card.locator('[data-tc-lock]').click();
      const sheet = p.page.locator('dialog.sheet[open]');
      await sheet.waitFor({ timeout: 8000 });
      const early = squash(await sheet.locator('[data-tc-pay-early]').innerText());
      assert(early === 'Saving $2 with early bird · ends in 3 days', early);
      await p.page.screenshot({ path: path.join(SHOTS, `D-sheet-${scheme}.png`) });
      await p.ctx.close();
    });

  await clock('2026-11-18T09:00:00-05:00');
  await check('D after the deadline: "Pay Entry", "$16", no early line, "Open Venmo · $16"', async () => {
    const p = await player('Fh');
    // Fh signs up first (not on the list yet), through the server.
    await post(p.ctx.request, '/api/tournament/signup', { tournamentId: tour.id, level: 300, dates: ['2026-11-20'] });
    await p.page.reload();
    const card = p.page.locator('.tc-short').first();
    await card.locator('[data-tc-lock]').waitFor({ timeout: 10000 });
    await card.locator('[data-tc-lock]').click();
    const sheet = p.page.locator('dialog.sheet[open]');
    await sheet.waitFor({ timeout: 8000 });
    assert(squash(await sheet.locator('h2').innerText()) === 'Pay Entry', 'Pay Entry');
    assert(squash(await sheet.locator('[data-pay-ticket]').innerText()) === 'The Americano Classic $16', squash(await sheet.locator('[data-pay-ticket]').innerText()));
    assert(squash(await sheet.locator('a.btn').first().innerText()) === 'Open Venmo · $16', await sheet.locator('a.btn').first().innerText());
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
