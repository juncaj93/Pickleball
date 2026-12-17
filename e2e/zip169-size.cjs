/* Zip 169 (Alex, after testing live): "Verifying payment" is small and quiet. The exact sizes, measured in a real browser, on every surface:
 *   spinner 16 px; "Verifying payment" 14.5 px / 600; "Didn't pay?" 13.5 px / 400; "You can leave this page." 13 px; ONE row, nothing wraps.
 * iPhone 15 (393 px) first, also 375 and 430, light and dark, and Larger Text (only a modest growth). Surfaces: game cards (this week, next week,
 * later, with a game comment above), the slim row, the tournament list row, the Pay sheet, the big card.
 * Also: a game card still has its exit button (Drop out) while verifying, and dropping out then works like dropping out after paying.
 *
 *   node e2e/zip169-size.cjs      (also run by npm run test:e2e -- zip169-size; pictures go to .data/zip169-size-shots)
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5473;
const TOKEN = 'zip169s-setup-token-0123456789';
const SHOTS = path.join(L.ROOT, '.data', 'zip169-size-shots');
const DATE = '2026-11-20';
const NOTE = 'Only 2 NFL games @ 4pm';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 1200)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

/** Everything about each Verifying block inside `scope` (a selector, or the whole page). */
async function measure(page, scope) {
  return page.evaluate((scope) => {
    const root = scope ? document.querySelector(scope) : document;
    const out = [];
    for (const vf of root ? root.querySelectorAll('[data-verifying]') : []) {
      const r = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const c = getComputedStyle(el);
        return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, fs: c.fontSize, fw: c.fontWeight, ws: c.whiteSpace };
      };
      const words = vf.querySelector('.vf-words');
      const spin = vf.querySelector('.vf-spin');
      const link = vf.querySelector('[data-take-back]');
      const sub = vf.querySelector('.vf-sub');
      const row = vf.querySelector('.vf-row');
      const box = vf.closest('article, .tc, .tc-slim, .sched, dialog, .pay-sheet') || vf.parentElement;
      const b = vf.getBoundingClientRect();
      const cb = box.getBoundingClientRect();
      out.push({ vf: r(vf), row: r(row), words: r(words), spin: r(spin), link: r(link), sub: r(sub), box: { x: cb.x, right: cb.right }, rowScrollW: row.scrollWidth, rowClientW: row.clientWidth, vfRight: b.right });
    }
    return { blocks: out, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
  }, scope || null);
}

/** The rules, at normal text size. `link`: this block should have the Didn't pay? link (null: not checked). */
function judge(label, m, { link = null, grow = false } = {}) {
  assert(m.blocks.length >= 1, `${label}: no Verifying block found`);
  assert(m.scrollW <= m.innerW, `${label}: the page is ${m.scrollW} px wide on a ${m.innerW} px screen`);
  for (const b of m.blocks) {
    const tag = `${label} ${JSON.stringify({ words: b.words && [b.words.fs, b.words.fw, b.words.h], link: b.link && [b.link.fs, b.link.fw, b.link.h], sub: b.sub && [b.sub.fs, b.sub.h], vf: b.vf && [b.vf.w, b.vf.h] })}`;
    const px = (s) => parseFloat(s);
    if (grow) {
      assert(px(b.words.fs) >= 14.5 && px(b.words.fs) <= 16.5, `${tag}: words size`);
      if (b.link) assert(px(b.link.fs) >= 13.5 && px(b.link.fs) <= 15.5, `${tag}: link size`);
    } else {
      assert(b.words.fs === '14.5px' && b.words.fw === '600', `${tag}: words must be 14.5px / 600`);
      assert(b.sub && b.sub.fs === '13px', `${tag}: sub line must be 13px`);
      assert(b.spin && b.spin.w === 16 && b.spin.h === 16, `${tag}: spinner 16px`);
      if (b.link) assert(b.link.fs === '13.5px' && b.link.fw === '400', `${tag}: link must be 13.5px / 400`);
    }
    assert(b.words.ws === 'nowrap', `${tag}: words nowrap`);
    assert(b.words.h <= 24, `${tag}: "Verifying payment" wrapped (${b.words.h} px tall)`);
    assert(b.row.h <= 32, `${tag}: the row is ${b.row.h} px tall`);
    if (b.link) assert(b.words.x + b.words.w <= b.link.x + 1, `${tag}: the words and the link overlap`);
    assert(b.vfRight <= b.box.right + 1, `${tag}: sticks out of its card`);
    if (b.link) {
      assert(b.link.ws === 'nowrap' && b.link.h <= 30, `${tag}: link wrapped`);
      const same = Math.abs(b.link.y + b.link.h / 2 - (b.words.y + b.words.h / 2)) <= 3;
      assert(same, `${tag}: "Didn't pay?" is not on the same line as "Verifying payment"`);
      assert(b.link.x > b.words.x + b.words.w, `${tag}: link not to the right of the words`);
      assert(b.link.right <= b.box.right + 1, `${tag}: link outside the card`);
    } else if (link === true) assert(false, `${tag}: expected the Didn't pay? link`);
    assert(b.vf.h <= (grow ? 64 : 56), `${tag}: the whole block is ${b.vf.h} px tall`);
    // The muted line sits 3 px under the row and starts where the words start (the spinner's left edge).
    assert(b.sub.y - (b.row.y + b.row.h) <= 6 && b.sub.y >= b.row.y + b.row.h - 1, `${tag}: muted line spacing ${b.sub.y - (b.row.y + b.row.h)}`);
    assert(Math.abs(b.sub.x - b.spin.x) <= 1, `${tag}: muted line is not left aligned with the spinner`);
  }
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip169s', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, put, ok, S, idOf, areq } = w;
  const phone = (width, scheme) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme, reducedMotion: 'reduce' });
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
  async function player(name, { width = 393, scheme = 'light', percent = 100 } = {}) {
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
    await page.goto(BASE + '/');
    await page.locator('.schedule article, .tc, .tc-slim').first().waitFor({ timeout: 20000 });
    if (percent !== 100) await page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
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
  const dialog = (page) => page.locator('dialog.sheet[open]');
  const venmoTap = async (page) => {
    await dialog(page).locator('.pay-pair a.btn').first().click();
    await page.waitForTimeout(900);
  };
  const shot = (loc, name) => loc.screenshot({ path: path.join(SHOTS, `${name}.png`) });

  await clock(Date.parse('2026-11-02T09:00:00-05:00'));
  await ok(await put(areq, '/api/admin/alert-cards-switch', { on: true }), 'Alert cards on');
  await ok(await put(areq, '/api/admin/tournaments-switch', { on: true }), 'tournaments on');

  // ---- Games: Ryan is in S[1] (this week), S[3] (next week) and S[6] (later), all booked; he taps I paid on all three.
  const games = [S[1], S[3], S[6]];
  await ok(await put(areq, `/api/admin/sessions/${S[1]}/note`, { note: NOTE }), 'game comment');
  const ryan = await reqOf('Ryan');
  for (const id of games) await ok(await post(ryan, `/api/sessions/${id}/paid`, { paid: true, via: 'venmo' }), 'Ryan I paid');

  const widths = [393, 375, 430];
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      await check(`games, ${width} px ${scheme}: every tier shows the small one-row block (comment above it on the first game)`, async () => {
        const p = await player('Ryan', { width, scheme });
        await unfold(p.page);
        const tiers = [];
        for (const [i, id] of games.entries()) {
          const row = p.page.locator(`#row-${id}`);
          assert((await row.count()) === 1, `game ${id} not on the page`);
          await row.scrollIntoViewIfNeeded();
          const cls = (await row.getAttribute('class')) || '';
          const m = await measure(p.page, `#row-${id}`);
          judge(`game ${i + 1} ${width} ${scheme}`, m, { link: true });
          assert(m.blocks[0].link, 'the Didn\'t pay? link shows (5 minutes)');
          tiers.push(/tier-(this|next|later)/.exec(cls)?.[1] || /tier-(this|next|later)/.exec(await row.evaluate((el) => el.closest('[class*="tier-"]')?.className || ''))?.[1] || '?');
          if (i === 0) {
            assert((await row.locator('.game-note').count()) === 1, 'the game comment shows above the block');
            const noteBox = await row.locator('.game-note').boundingBox();
            const vfBox = await row.locator('[data-verifying]').boundingBox();
            assert(noteBox.y + noteBox.height <= vfBox.y + 2, 'the comment is above the block');
          }
          if (width === 393) await shot(row, `game${i + 1}-${scheme}`);
        }
        assert(new Set(tiers).size >= 2, `tiers seen: ${tiers.join(',')}`);
        assert(p.errors.length === 0, p.errors.join(' | '));
        await p.ctx.close();
      });
    }
  }

  await check('games, 393 px with Larger Text (125% and 150%): grows only a little, still one row', async () => {
    for (const pct of [125, 150]) {
      const p = await player('Ryan', { percent: pct });
      const row = p.page.locator(`#row-${S[1]}`);
      await row.scrollIntoViewIfNeeded();
      const m = await measure(p.page, `#row-${S[1]}`);
      judge(`larger text ${pct}%`, m, { grow: true });
      await shot(row, `game-larger-${pct}`);
      await p.ctx.close();
    }
  });

  await check('games: Drop out (the exit button) is still on a card that is verifying, and dropping out works like after paying', async () => {
    const p = await player('Ryan');
    const row = p.page.locator(`#row-${S[6]}`);
    await unfold(p.page);
    assert((await row.locator('[data-verifying]').count()) === 1, 'the card is verifying');
    assert((await row.locator('[data-exit]').count()) === 1, 'the exit button is on the verifying card');
    const before = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
    const seat = (d) => d.sessions.find((x) => x.id === S[6]).roster.find((r) => r.name === 'Ryan');
    assert(seat(before) && seat(before).status !== 'dropped', 'Ryan is in');
    await row.locator('[data-exit]').click();
    await row.locator('[data-exit-pop]').waitFor({ timeout: 5000 });
    // The pop-up's money sentence for a player whose I paid is waiting: the $14 comes back as credit once Alex confirms.
    assert(/comes back as credit once/.test(squash(await row.locator('[data-exit-pop]').innerText())), 'the pop-up says the money waits for Alex');
    const done = p.page.waitForResponse((r) => /\/withdraw$/.test(r.url()), { timeout: 15000 });
    await row.locator('[data-exit-yes]').click();
    const res = await done;
    assert(res.status() === 200 && (await res.json()).result === 'withdrawn', 'the drop out was accepted');
    await p.page.waitForTimeout(800);
    assert((await p.page.locator(`#row-${S[6]} [data-verifying]`).count()) === 0, 'the verifying block is gone after dropping out');
    const after = await (await areq.get(`${BASE}/api/admin/dashboard`)).json();
    const gone = after.sessions.find((x) => x.id === S[6]).roster.find((r) => r.name === 'Ryan');
    assert(!gone || gone.status === 'withdrawn', `Ryan is still in: ${JSON.stringify(gone)}`);
    await p.ctx.close();
  });

  // ---- Tournament: the slim row, the list row and the Pay sheet (Fa, clock Nov 2), then the big card (Nov 15).
  const tour = await ok(await post(areq, '/api/admin/tournament', { name: 'The Cold Open', dates: [DATE], ticketCents: 1800, creditCents: 1400, visibility: 'all', format: 'doubles' }), 'create');
  for (const n of ['Fe', 'Ff', 'Fg', 'Fa']) {
    const r = await reqOf(n);
    await ok(await post(r, '/api/tournament/signup', { tournamentId: tour.id, level: 300, dates: [DATE] }), `${n} signs up`);
  }
  await ok(await put(areq, `/api/admin/tournament/${tour.id}/date`, { date: DATE }), 'pick the date');

  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      await check(`tournament, ${width} px ${scheme}: Pay sheet, slim row and list row`, async () => {
        const who = 'Fa';
        await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf(who), action: 'reject' });
        const p = await player(who, { width, scheme });
        await p.page.locator('[data-tc-slim="lock"] [data-tc-slim-btn], [data-tc-lock]').first().click();
        await dialog(p.page).locator('[data-pay-sheet]').waitFor({ timeout: 8000 });
        await venmoTap(p.page);
        const sheet = dialog(p.page);
        await sheet.locator('[data-pay-verifying]').waitFor({ timeout: 8000 });
        judge(`sheet ${width} ${scheme}`, await measure(p.page, 'dialog.sheet[open]'));
        const link = sheet.locator('[data-pay-foot] [data-take-back], .pay-foot [data-take-back]');
        assert((await link.count()) === 1, 'the Didn\'t pay? link under Done');
        const ls = await link.evaluate((el) => { const c = getComputedStyle(el); return [c.fontSize, c.fontWeight]; });
        assert(ls[0] === '13.5px' && ls[1] === '400', `sheet link ${ls}`);
        if (width === 393) await shot(sheet, `sheet-${scheme}`);
        await sheet.locator('[data-pay-done]').click();
        await p.page.waitForTimeout(500);
        const slim = p.page.locator('[data-tc-slim]');
        judge(`slim ${width} ${scheme}`, await measure(p.page, '[data-tc-slim]'), { link: true });
        if (width === 393) await shot(slim, `slim-${scheme}`);
        await unfold(p.page);
        const row = p.page.locator('.schedule > .sched[data-tour-row]');
        await row.scrollIntoViewIfNeeded();
        judge(`list row ${width} ${scheme}`, await measure(p.page, '.schedule > .sched[data-tour-row]'), { link: true });
        if (width === 393) await shot(row, `list-${scheme}`);
        assert(p.errors.length === 0, p.errors.join(' | '));
        await p.ctx.close();
        await ok(await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf(who), action: 'reject' }), 'Not paid (reset)');
      });
    }
  }

  await clock(Date.parse('2026-11-15T09:00:00-05:00'));
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      await check(`big card, ${width} px ${scheme}`, async () => {
        const name = 'Fa';
        await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf(name), action: 'reject' });
        const p = await player(name, { width, scheme });
        const card = p.page.locator('.tc.tc-short');
        await card.locator('[data-tc-lock]').click();
        await dialog(p.page).locator('[data-pay-sheet]').waitFor({ timeout: 8000 });
        await venmoTap(p.page);
        await dialog(p.page).locator('[data-pay-done]').click();
        await p.page.waitForTimeout(500);
        judge(`big card ${width} ${scheme}`, await measure(p.page, '.tc.tc-short'), { link: true });
        if (width === 393) await shot(card, `big-${scheme}`);
        await p.ctx.close();
        await ok(await post(areq, `/api/admin/tournament/${tour.id}/ticket`, { playerId: idOf(name), action: 'reject' }), 'Not paid (reset)');
      });
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
