/* Zip 180 (🎾180.instant-load): the first view (the saved copy) matches the loaded page. Light and dark, 390 px.
 *
 *   node e2e/zip180.cjs      (also run by npm run test:e2e -- zip180)
 *
 * The site's real answer is made rich on the way to the browser (2 courts, guests, medals, the winners ticker, a tournament banner, the
 * holiday look, the organizer's "go to Admin" name), then the same answer is drawn twice: as the loaded page, and as the saved copy while
 * a slow second answer is on its way. The visible words, the buttons and the places of things must be the same. Only these may differ:
 * money (the Pay and owe lines, the credit chip, the money note) and "as of" (it sits where "All games" sits).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5492;
const TOKEN = 'zip180-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip180-shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1500)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** Money, and nothing else, may be missing from the first view. */
const MONEY = '.sched-money:has(.pay-btn, [data-use-credit], .paid-tag, a[href*="venmo"]), .sched-money .money-line, .credit-note, .credit-chip, .rv-chip, [data-pay-card], [data-saved-chip], [data-credit-note]';

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip180', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, idOf, areq } = w;
  await w.clock(new Date(Date.parse('2026-12-01T09:00:00-05:00')).toISOString());
  await ok(await put(areq, '/api/admin/tournaments-switch', { on: true }), 'tournaments on');
  const tour = await ok(await post(areq, '/api/admin/tournament', { name: 'The Americano Classic', dates: ['2026-12-05'], ticketCents: 1600, creditCents: 1400, visibility: 'all', format: 'americano' }), 'create');
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/date`, { date: '2026-12-05' }), 'pick the date');

  const names = [];
  const enrich = (v, far, paid) => {
    v.lastScreen = true;
    v.christmasSkin = true;
    v.goToAdmin = true;
    const me = v.me.name;
    v.tourAwards = { medals: { [me]: 2, Cam: 1 }, ticker: { key: 'k', name: 'The Cold Open', format: 'americano', winner: { name: 'Cam', medals: 1 }, runnerUp: { name: me, medals: 2 } } };
    const first = v.sessions.find((s) => !s.canceled && !s.past);
    first.courts = 2;
    first.court = 15;
    first.court2 = 16;
    first.bookingStatus = 'booked';
    first.confirmed = [{ name: me, attendanceConfirmed: false }, { name: 'Cam', attendanceConfirmed: false, guestOf: me }, { name: 'Ryan', attendanceConfirmed: false }];
    first.countText = '3 in';
    first.mine = { ...(first.mine || { attendanceConfirmed: false, signupAt: v.now, shareCents: 1400, selfPaid: false, dropCreditCents: 0, dropCashCents: 0, dropClaimCents: 0, creditCents: 0, paidEarlierCents: 0, paidWithCredit: false, useCreditCents: 0, lateFee: null, creditBackCents: 0 }), status: 'confirmed', paymentStatus: 'unpaid', oweCents: 1400 };
    v.group.organizerName = v.group.organizerName || 'Alex';
    if (far) {
      // Two weeks and more away: the slim row at the top and the tournament's row in the games list.
      v.tournament.finalDate = '2026-12-22';
      v.tournament.openDates = ['2026-12-22'];
      // A host with a guest, and a canceled game.
      v.guestSpot = true;
      first.mine.guests = [{ name: 'Cam', status: 'confirmed', shareCents: 1400 }];
      first.mine.guest = first.mine.guests[0];
      // Zip 195: paid, guest included (the Paid chip stands before "Remove guest").
      if (paid) Object.assign(first.mine, { paymentStatus: 'paid', oweCents: 0 });
      const second = v.sessions.filter((s) => !s.canceled && !s.past)[1];
      second.canceled = true;
      second.cancelReason = 'Holiday';
    }
  };

  const phone = (scheme, width = 390) => ({ viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
  async function open(scheme, far, paid = false, width = 390) {
    const ctx = await browser.newContext(phone(scheme, width));
    await post(ctx.request, '/api/me', { playerId: idOf('Fe') });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pb_games_filter', 'all');
        localStorage.setItem('pb_xmas_theme', 'on');
      } catch {}
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    let hold = 0;
    let answer = null;
    await page.route('**/api/group', async (route) => {
      if (hold) await sleep(hold);
      if (!answer) {
        const res = await route.fetch();
        answer = await res.json();
        enrich(answer, far, paid);
      }
      await route.fulfill({ json: answer });
    });
    await page.goto(BASE + '/');
    await page.locator('.schedule article.sched').first().waitFor({ timeout: 20000 });
    await page.locator('.tc, .tc-slim').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500);
    return { ctx, page, errors, hold: (ms) => (hold = ms) };
  }

  /** The visible words, the buttons, and where things sit, without money and the "as of" / "All games" spot. */
  const read = (page) =>
    page.evaluate((money) => {
      const drop = `${money}, [data-saved-asof], .filter-toggle, .sr-only, .m-ptr, .skel, dialog`;
      const roots = [...document.querySelectorAll('header.topbar, main.page, [data-tour-ticker]')];
      const words = [];
      const controls = [];
      const places = [];
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      };
      for (const root of roots) {
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const el = n.parentElement;
          const text = n.textContent.replace(/\s+/g, ' ').trim();
          if (text && !el.closest(drop) && visible(el)) words.push(text);
        }
        // (The game day card's Directions is a plain look-alike in the saved copy: nothing there can be tapped. It is the same button.)
        for (const el of root.querySelectorAll('button, a, [role="img"], svg, span.gd-btn')) if (!el.closest(drop) && visible(el)) controls.push(`${el.matches('span.gd-btn') ? 'a' : el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}`);
        for (const el of root.querySelectorAll('article.sched, .tc, .tc-slim, h1, .not-you, .week-break h3, [data-later-toggle], .in-line, [data-join], [data-exit], [data-remove-guest]')) {
          if (el.closest(drop)) continue;
          const r = el.getBoundingClientRect();
          places.push([(el.id || el.getAttribute('class') || el.tagName).split(' ')[0], Math.round(r.left), Math.round(r.top + window.scrollY), Math.round(r.height)]);
        }
      }
      return { words, controls, places };
    }, MONEY);

  for (const [scheme, far] of [['light', false], ['dark', false], ['light', true], ['dark', true]])
    await check(`${scheme}${far ? ', tournament weeks away, a canceled game, a guest' : ''}: the first view has the same words, buttons and places as the loaded page`, async () => {
      const p = await open(scheme, far);
      const live = await read(p.page);
      const kept = await p.page.evaluate(() => localStorage.getItem('pb_last_screen'));
      assert(kept, 'nothing saved');
      assert(!/Cents":[1-9]/.test(kept), 'money in the saved copy');
      await p.page.screenshot({ path: path.join(SHOTS, `live-${scheme}${far ? '-far' : ''}.png`), fullPage: true });
      p.hold(6000);
      await p.page.goto(BASE + '/', { waitUntil: 'commit' });
      await p.page.locator('[data-saved-copy] article.sched').first().waitFor({ timeout: 4000 });
      await p.page.locator('.tc, .tc-slim').first().waitFor({ timeout: 4000 });
      await p.page.waitForTimeout(600);
      assert((await p.page.locator('[data-saved-asof]').count()) === 1, 'no "as of"');
      const first = await read(p.page);
      await p.page.screenshot({ path: path.join(SHOTS, `first-${scheme}${far ? '-far' : ''}.png`), fullPage: true });
      // The rich data really is on screen.
      const all = first.words.join(' | ');
      for (const want of ['2 courts', 'guest', 'The Americano Classic', 'not you?', ...(far ? ['Remove guest', 'Canceled - Holiday'] : [])]) assert(all.includes(want), `the first view does not show "${want}": ${all}`);
      assert((await p.page.locator('[data-tour-ticker]').count()) === 1, 'no winners ticker on the first view');
      assert((await p.page.locator('header .topbar button[aria-label="Champions"], header.topbar button[aria-label="Champions"]').count()) === 1, 'no trophy button');
      const only = (a, b) => {
        const left = [...b];
        return a.filter((x) => {
          const i = left.indexOf(x);
          if (i < 0) return true;
          left.splice(i, 1);
          return false;
        });
      };
      const diff = { onlyLoaded: only(live.words, first.words), onlyFirst: only(first.words, live.words), controlsOnlyLoaded: only(live.controls, first.controls), controlsOnlyFirst: only(first.controls, live.controls) };
      assert(Object.values(diff).every((d) => d.length === 0), JSON.stringify(diff));
      // (2 px: the words of a card with nobody in it sit 2 px lower on the first view, on live before Zip 195 too.)
      const moved = live.places.filter((a, i) => !first.places[i] || a.some((x, j) => (typeof x === 'number' ? Math.abs(x - first.places[i][j]) > 2 : x !== first.places[i][j])));
      assert(moved.length === 0 && live.places.length === first.places.length, `moved: ${JSON.stringify(moved)} first view: ${JSON.stringify(first.places)}`);
      assert(p.errors.length === 0, p.errors.join(' | '));
      await p.ctx.close();
    });

  // Zip 195: a game that is paid with a guest in it: "Remove guest" stands in one place, before and after the Paid chip appears.
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 430]])
    await check(`${scheme} ${width}: a paid game with a guest: "Remove guest" does not move when "Paid" appears`, async () => {
      const p = await open(scheme, true, true, width);
      const at = () =>
        p.page.evaluate(() => {
          const el = document.querySelector('article.sched [data-remove-guest]');
          const r = el.getBoundingClientRect();
          const card = el.closest('article').getBoundingClientRect();
          return { left: Math.round(r.left), top: Math.round(r.top - card.top), h: Math.round(card.height), paid: /Paid/.test(el.closest('.sched-money').textContent) };
        });
      const live = await at();
      assert(live.paid, 'the loaded page shows no Paid chip');
      await p.page.screenshot({ path: path.join(SHOTS, `live-${scheme}-${width}-paid.png`) });
      p.hold(5000);
      await p.page.goto(BASE + '/', { waitUntil: 'commit' });
      await p.page.locator('[data-saved-copy] article.sched [data-remove-guest]').first().waitFor({ timeout: 4000 });
      await p.page.waitForTimeout(500);
      const first = await at();
      await p.page.screenshot({ path: path.join(SHOTS, `first-${scheme}-${width}-paid.png`) });
      assert(!first.paid, 'the first view shows Paid');
      for (const k of ['left', 'top', 'h']) assert(Math.abs(first[k] - live[k]) <= 1, `${k}: first view ${first[k]}, loaded ${live[k]}`);
      const wide = await p.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(wide <= 0, `${wide}px wider than the phone`);
      assert(p.errors.length === 0, p.errors.join(' | '));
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
