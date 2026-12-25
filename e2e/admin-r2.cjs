/* "Admin screens, round 2" (ADMIN_R2, Nov 2026): Home cards, Money, Players (Hide player), History highlight, header.
 *
 *   node e2e/admin-r2.cjs      (also run by npm run test:e2e)
 *
 * Starts its own dev server with a fresh fake group. The switch is OFF there, so every check opens /admin with the private
 * test link (?adminr2=on) where it needs the new screens. Nothing here touches the live site. Screenshots: e2e/screenshots/admin-r2-*.png.
 */
const { spawn } = require('node:child_process');
const { rmSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { fixedClock } = require('./fixed-clock.cjs');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5281;
const BASE = `http://localhost:${PORT}`;
const SETUP_TOKEN = 'admin-r2-setup-token-0123456789';
const PIN = '482913';
const NAMES = ['Alex', 'Ryan', 'Julian', 'Nathan', 'Mitchel', 'Brandon'];
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'screenshots');

let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(name)) return;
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const dbFile = path.join(ROOT, '.data', 'admin-r2.sqlite');
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, DEV_DB: dbFile, SETUP_TOKEN, DEV_CLOCK: '1', MOTION: '', MOTION_ADMIN: '', ADMIN_V2: '', ADMIN_R2: '' },
    stdio: 'ignore',
    detached: true,
  });
  process.on('exit', () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await sleep(500);
  }
  // Zip 22: a fixed Monday, Nov 9, 2026, 12:00 PM Eastern, for the server and every browser page. With the real clock, F4 ("only THIS
  // WEEK starts expanded") failed from Friday to Sunday, when this week has no games left to show.
  const clock = fixedClock(BASE);
  await clock.set(Date.parse('2026-11-09T12:00:00-05:00'));
  const browser = clock.pin(await chromium.launch());
  const post = (req, url, data) => req.post(BASE + url, { data, headers: { Origin: BASE } });
  const put = (req, url, data) => req.put(BASE + url, { data, headers: { Origin: BASE } });
  const made = await post((await browser.newContext()).request, '/api/setup', {
    setupToken: SETUP_TOKEN,
    groupName: 'Pickleball',
    pin: PIN,
    venmoUrl: 'https://venmo.com/u/organizer',
    players: NAMES.map((name, i) => ({ name, phone: `24855505${String(i).padStart(2, '0')}` })),
  });
  if (!made.ok()) throw new Error(`setup failed: ${await made.text()}`);
  const areq = (await browser.newContext()).request;
  await post(areq, '/api/admin/login', { pin: PIN });
  const dash = async () => (await areq.get(`${BASE}/api/admin/dashboard`)).json();
  let d = await dash();
  for (const h of d.hiddenSessions || []) await post(areq, `/api/admin/sessions/${h.id}/show`, { shown: true });
  await put(areq, '/api/admin/group', { organizerName: 'Alex' });
  d = await dash();
  const ahead = d.sessions.filter((s) => !s.state.flags.past && Date.parse(s.startsAt) > clock.now() + 36 * 3600_000);
  const idOf = (n) => d.players.find((p) => p.name === n).id;
  const phones = {};
  for (const n of NAMES) {
    const c = await browser.newContext();
    await post(c.request, '/api/me', { playerId: idOf(n) });
    phones[n] = c.request;
  }
  const join = (n, s) => post(phones[n], `/api/sessions/${s.id}/join`, {});
  // A booked (4 in + Alex), B booked (2 in + Alex), C, D and E not booked (Zip 86: E was on the court Waitlist, removed), F booked then canceled with money back.
  const [A, B, C, D, E, F] = ahead;
  for (const s of [A, B, F]) await post(areq, `/api/admin/sessions/${s.id}/booked`, {});
  for (const n of ['Ryan', 'Julian', 'Nathan', 'Mitchel']) await join(n, A);
  for (const n of ['Ryan', 'Brandon']) await join(n, B);
  await join('Ryan', C);
  for (const n of ['Julian', 'Nathan', 'Brandon']) await join(n, D);
  for (const s of [A, B, D]) await post(areq, `/api/admin/sessions/${s.id}/me`, { in: true });
  const payOf = async (s, name) => (await dash()).sessions.find((x) => x.id === s.id).roster.find((r) => r.name === name);
  const markPaid = async (s, name) => {
    const r = await payOf(s, name);
    return post(areq, `/api/admin/sessions/${s.id}/payment`, { playerId: r.playerId, paid: true, seen: r.moneySeen, cents: r.owesCents });
  };
  await markPaid(A, 'Ryan');
  const selfPaid = await post(phones['Mitchel'], `/api/sessions/${A.id}/paid`, {});
  await join('Brandon', F);
  await markPaid(F, 'Brandon');
  await post(areq, `/api/admin/sessions/${F.id}/decision`, { decision: 'cancel', confirm: true, reason: 'Rain' });

  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const phone = (width, scheme = 'light', extra = {}) => ({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA, ...extra });
  async function openAdmin({ width = 390, scheme = 'light', motion = false, extra = {} } = {}) {
    const ctx = await browser.newContext(phone(width, scheme, extra));
    await post(ctx.request, '/api/admin/login', { pin: PIN });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin${motion ? '?motionadmin=on' : ''}`);
    await page.locator('article.scard').first().waitFor();
    return { ctx, page };
  }
  const tab = async (page, name) => {
    // (A plain click: at 200% text the tab bar can be covered by an older, wider element, which is not what these checks are about.)
    await page.locator('.tabbar button', { hasText: name }).evaluate((b) => b.click());
    await page.waitForTimeout(250);
  };
  const noOverflow = async (page, what) => {
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert(o.sw <= o.cw + 1, `${what}: sideways overflow ${o.sw} > ${o.cw}`);
  };
  const shot = (page, name, full = true) => page.screenshot({ path: path.join(SHOTS, `admin-r2-${name}.png`), fullPage: full });

  // A holiday game (the next Thanksgiving) so the holiday tab can be checked on any day this runs.
  {
    const y = new Date(clock.now() + 36 * 3600_000);
    const year = y.getUTCMonth() > 10 || (y.getUTCMonth() === 10 && y.getUTCDate() > 26) ? y.getUTCFullYear() + 1 : y.getUTCFullYear();
    const startsAt = new Date(`${year}-11-26T19:00:00-05:00`).toISOString();
    const endsAt = new Date(`${year}-11-26T21:00:00-05:00`).toISOString();
    await post(areq, '/api/admin/sessions', { startsAt, endsAt, note: null });
  }
  // A player who signs up from their own phone (History highlight), and a hidden-player candidate with money and history.
  d = await dash();
  const holidayGame = d.sessions.find((s) => s.holiday);
  const noHoliday = ahead.filter((s) => !s.holiday);

  // Later weeks start folded (round 2): open a game's card, whatever week it is in.
  const reveal = async (page, id) => {
    const card = page.locator(`article#session-${id}`);
    if (await card.count()) return card;
    const all = page.locator('button', { hasText: /^Show all/ });
    if (await all.count()) await all.click();
    await page.locator(`div#session-${id}`).click();
    await card.waitFor();
    return card;
  };

  // ---------------------------------------------------------------- 1. home cards
  await check('1 Home card: tile+time left, status and In/Out with seats and names under them, gear right, the footer on one line, 44 px', async () => {
    const { ctx, page } = await openAdmin();
    const card = await reveal(page, A.id);
    const tile = await card.locator('.tile').boundingBox();
    // Zip 86: the 3-way court switch is now one status button and one In/Out button (.r86-actions).
    const sw = await card.locator('.r86-actions').boundingBox();
    const gear = await card.locator('.game-menu .icon-round').boundingBox();
    const names = await card.locator('.names-line').first().boundingBox();
    assert(tile.x < sw.x && sw.x + sw.width <= gear.x + 1, 'tile | status and In/Out | gear, left to right');
    assert(names.y > sw.y + sw.height - 1 && names.x >= sw.x - 1, 'names sit under the status and In/Out buttons');
    assert((await card.locator('.scard-time').innerText()).length > 0, 'the time is under the tile');
    // Zip 86: the 3 equal footer cells with thin dividers (.r2-cell) were removed: the footer is the paid pill, the court button (or Book)
    // and directions, each 44 px to tap, on one line.
    const foot = await card.locator('.r86-paid, .r86-court, .r86-book, .r86-dir').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => [Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().top)]));
    assert(foot.length >= 2 && foot.every(([h]) => h >= 44) && new Set(foot.map(([, t]) => t)).size === 1, `footer ${JSON.stringify(foot)}`);
    assert((await card.locator('.r2-cell, .r2-courtbtn, .r2-cancel').count()) === 0, 'the old 3-cell footer is gone');
    await shot(page, 'home-390-light', true);
    await ctx.close();
  });

  await check('1 Home: one In / Out button (Zip 86), the $ mark with "N of M paid", no cancel-by line away from its own day', async () => {
    const { ctx, page } = await openAdmin();
    const card = await reveal(page, A.id);
    // Zip 86: the In | Out segmented control (.r2-seg) was removed: one button that says In (Alex is in on A) or Out.
    assert((await card.locator('.r2-seg').count()) === 0, 'no In | Out segmented control');
    // (The one In button carries a single check mark; never an X icon.)
    assert((await card.locator('.r86-inout svg').count()) === 1, 'In has one check mark, no other icon');
    assert((await card.locator('.r86-inout').innerText()).trim() === 'In' && (await card.locator('.r86-inout').getAttribute('data-inout')) === 'in', 'one In button');
    assert((await card.locator('.r86-paid-mark').innerText()).trim() === '$', '$ mark while someone owes');
    assert(/^\d+ of \d+ paid$/.test((await card.locator('.r86-paid-text').innerText()).replace(/\s+/g, ' ').trim()), 'paid count text');
    // Zip 86: the cancel-by time is a gray line only on its own day (A is later this week).
    assert((await card.locator('[data-cancel-by]').count()) === 0, 'no cancel-by line before its day');
    await ctx.close();
  });

  await check('1 Book replaces "Book a court" everywhere in admin: blue Book with the arrow when a court is needed', async () => {
    const { ctx, page } = await openAdmin();
    await reveal(page, C.id);
    const needing = page.locator('article.scard-r2 [data-court-need]');
    assert((await needing.count()) >= 1, 'a card that needs a court has the Book cell');
    const a = needing.first().locator('a');
    assert((await a.evaluate((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim())) === 'Book' && (await a.locator('svg').count()) === 1, 'Book with an arrow');
    assert((await a.getAttribute('target')) === '_blank', 'opens CourtReserve in a new tab');
    // Cards that already have a court show the cancel time instead.
    assert((await (await reveal(page, A.id)).locator('[data-court-need]').count()) === 0, 'booked game has no Book cell');
    for (const t of ['Home', 'Players', 'Money', 'History', 'Settings']) {
      await tab(page, t);
      assert((await page.getByText('Book a court').count()) === 0, `no "Book a court" on ${t}`);
    }
    await tab(page, 'Home');
    assert((await page.locator('[data-task="court_book"]').count()) === 0, 'the separate court card is gone (the game card carries Book)');
    await ctx.close();
  });

  await check('1 Holiday: faint tab under the card with an outlined Yes; confirmed becomes plain "Name ✓"; Undo is in the gear menu', async () => {
    const { ctx, page } = await openAdmin();
    const card = await reveal(page, holidayGame.id);
    await card.scrollIntoViewIfNeeded();
    const tabEl = page.locator(`#session-${holidayGame.id} ~ .r2-holiday-row .r2-holiday-tab`);
    assert((await tabEl.count()) === 1, 'tab under the card');
    const cb = await card.boundingBox();
    const tb = await tabEl.boundingBox();
    assert(tb.y >= cb.y + cb.height - 2 && tb.x + tb.width <= cb.x + cb.width + 1 && tb.x + tb.width > cb.x + cb.width * 0.8, `tab is below the card, toward the right ${JSON.stringify([cb, tb])}`);
    assert((await tabEl.innerText()).includes('hours confirmed?'), 'wording');
    const yes = tabEl.locator('.r2-yes');
    assert((await yes.innerText()) === 'Yes' && parseFloat(await yes.evaluate((e) => getComputedStyle(e).borderTopWidth)) >= 1, 'outlined Yes');
    await yes.click();
    await page.waitForTimeout(600);
    assert((await page.locator(`#session-${holidayGame.id} ~ .r2-holiday-row`).count()) === 0, 'tab gone');
    const done = page.locator(`#session-${holidayGame.id} ~ .r2-holiday-done`);
    assert((await done.innerText()).replace(/\s+/g, ' ').includes(`${holidayGame.holiday} ✓`), 'faint "Name ✓"');
    assert((await done.locator('button').count()) === 0, 'no button, no tab');
    assert((await dash()).sessions.find((s) => s.id === holidayGame.id).holidayHoursOk === true, 'saved');
    await card.locator('.game-menu .icon-round').click();
    await page.locator('[data-holiday-undo]').click();
    await page.waitForTimeout(600);
    assert((await page.locator(`#session-${holidayGame.id} ~ .r2-holiday-row .r2-holiday-tab`).count()) === 1, 'Undo from the gear brings the tab back');
    await ctx.close();
  });

  // ---------------------------------------------------------------- 2. money
  await check('2 Money: one list by date, no group headers, small date tiles, bars, amount owed, waiting on court, faded Closed', async () => {
    const { ctx, page } = await openAdmin();
    await tab(page, 'Money');
    assert((await page.locator('.money-r2 .week-break, .money-r2 .section-title, .money-r2 h2:not(.sr-only), .money-r2 h3').count()) === 0, 'no group headers');
    const games = page.locator('.r2m-game');
    assert((await games.count()) >= 6, 'a line per game');
    const dates = await games.evaluateAll((els) => els.map((e) => e.querySelector('.r2m-tile')?.textContent ?? ''));
    assert(dates.every((t) => /^[A-Z]{3}\d{1,2}$/.test(t)), `small tiles ${dates.slice(0, 3)}`);
    const tileH = await page.locator('.r2m-tile').first().evaluate((e) => e.getBoundingClientRect().height);
    assert(tileH <= 40, `tile is small ${tileH}`);
    assert((await page.locator('.r2m-game .r2m-bars').count()) >= 2, 'paid / owes bars');
    assert((await page.locator('.r2m-game .r2m-owed').first().innerText()).includes('$'), 'amount owed on the right');
    assert((await page.locator('.r2m-game.later').first().innerText()).toLowerCase().includes('waiting on court'), 'waiting on court');
    const closed = page.locator('.r2m-game.closed').first();
    assert((await closed.innerText()).includes('Closed'), 'Closed pill');
    assert(parseFloat(await closed.locator('.r2m-closed').evaluate((e) => getComputedStyle(e).opacity)) < 0.85, 'Closed is faded');
    // Date order: games from now on, soonest first.
    const ids = await games.evaluateAll((els) => els.map((e) => e.getAttribute('data-session')));
    const dd = await dash();
    const start = (id) => Date.parse(dd.sessions.find((s) => s.id === id).startsAt);
    const upcoming = ids.map(start).filter((t) => t > Date.parse(dd.now));
    assert(upcoming.every((t, i) => i === 0 || t >= upcoming[i - 1]), 'date order');
    await shot(page, 'money-390-light', true);
    await ctx.close();
  });

  await check('2 Money, opened game: unpaid first, paid next, "Court $N" last (no Northville, no "you pay"); Remind is Mark paid\'s size', async () => {
    const { ctx, page } = await openAdmin();
    await tab(page, 'Money');
    const g = page.locator(`.r2m-game[data-session="${A.id}"]`);
    if ((await g.getAttribute('data-open')) !== 'yes') await g.locator('.r2m-toggle').click();
    const rows = await g.locator('.mv2-row').evaluateAll((els) => els.map((e) => ({ court: e.classList.contains('court'), chip: e.querySelector('.chip')?.textContent?.trim() ?? '', name: e.querySelector('.mv2-name')?.textContent ?? '' })));
    const lastPaid = rows.map((r) => r.chip).lastIndexOf('Paid');
    const firstPaid = rows.findIndex((r) => r.chip === 'Paid');
    const lastUnpaid = rows.map((r) => r.chip).lastIndexOf('Unpaid');
    assert(rows.length >= 4 && rows.at(-1).court, `court row last ${JSON.stringify(rows)}`);
    assert(lastUnpaid >= 0 && firstPaid >= 0 && lastUnpaid < firstPaid && lastPaid < rows.length - 1, `unpaid, then paid, then court ${JSON.stringify(rows)}`);
    assert(/^Court \$\d+(\.\d\d)?$/.test(rows.at(-1).name), `court row says just "Court $N": ${rows.at(-1).name}`);
    const text = await g.innerText();
    assert(!/Northville|you pay|\$6\b/i.test(text), 'no Northville, no "you pay $6"');
    const remind = await g.locator('[data-remind]').boundingBox();
    const mark = await g.locator('.mv2-btncell .btn', { hasText: 'Mark paid' }).first().boundingBox();
    assert(Math.abs(remind.width - mark.width) < 1 && Math.abs(remind.height - mark.height) < 1, `Remind ${remind.width}x${remind.height} vs Mark paid ${mark.width}x${mark.height}`);
    const fonts = await page.evaluate((id) => {
      const q = (s) => getComputedStyle(document.querySelector(`.r2m-game[data-session="${id}"] ${s}`));
      const a = q('[data-remind]');
      const b = q('.mv2-btncell .btn');
      return [a.fontSize === b.fontSize, a.fontWeight === b.fontWeight, a.borderRadius === b.borderRadius];
    }, A.id);
    assert(fonts.every(Boolean), `same font and shape ${fonts}`);
    await ctx.close();
  });

  await check('2 Money chips: Paid is blue until the game is finalized, then green; Court Due is gray; Closed is fainter', async () => {
    const { ctx, page } = await openAdmin();
    await tab(page, 'Money');
    const g = page.locator(`.r2m-game[data-session="${A.id}"]`);
    if ((await g.getAttribute('data-open')) !== 'yes') await g.locator('.r2m-toggle').click();
    const tone = async (loc) => (await loc.locator('.chip').first().getAttribute('class')) ?? '';
    const paid = g.locator('.mv2-row', { has: page.locator('.chip', { hasText: /^Paid$/ }) }).first();
    assert((await tone(paid)).includes('tone-info'), 'blue while not finalized');
    assert((await tone(g.locator('.mv2-row.court'))).includes('tone-muted'), 'Court Due is gray');
    assert((await g.locator('.mv2-row.court').innerText()).includes('Due'), 'says Due');
    // Bars follow the same colors.
    const col = await page.evaluate((id) => getComputedStyle(document.querySelector(`.r2m-game[data-session="${id}"] .r2m-bars i.p`)).backgroundColor, A.id);
    const info = await page.evaluate(() => { const e = document.createElement('i'); e.style.background = 'var(--info-edge)'; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c; });
    assert(col === info, `paid bar uses the blue token ${col} vs ${info}`);
    await ctx.close();
  });

  await check('2 Venmo link is in Settings > Money (next to "$14 each"), not on the Money tab and not in Settings > Group', async () => {
    const { ctx, page } = await openAdmin();
    await tab(page, 'Money');
    assert((await page.locator('[data-venmo-row], [data-row="venmoUrl"]').count()) === 0, 'not on the Money tab');
    await tab(page, 'Settings');
    await page.locator('details[data-section="group"] > summary').click();
    assert((await page.locator('details[data-section="group"] [data-row="venmoUrl"]').count()) === 0, 'not in Settings > Group');
    const sect = page.locator('details[data-section="money"]');
    assert((await sect.locator('> summary').innerText()).trim() === 'Money', 'nothing on its right (Zip 186)');
    await sect.locator('> summary').click();
    const box = sect.locator('[data-row="venmoUrl"] input');
    assert((await box.inputValue()) === 'https://venmo.com/u/organizer', 'shows the saved link');
    await box.fill('https://venmo.com/u/newname');
    await box.blur();
    await page.waitForTimeout(900);
    assert((await dash()).group.venmoUrl === 'https://venmo.com/u/newname', 'saved to the same setting');
    await box.fill('not a link');
    await box.blur();
    await page.waitForTimeout(300);
    assert((await sect.locator('[data-row="venmoUrl"] .field-error').count()) === 1, 'bad link is refused with a message');
    assert((await dash()).group.venmoUrl === 'https://venmo.com/u/newname', 'bad value was not saved');
    await box.fill('https://venmo.com/u/organizer');
    await box.blur();
    await page.waitForTimeout(900);
    assert((await dash()).group.venmoUrl === 'https://venmo.com/u/organizer', 'put back');
    assert((await page.locator('[data-row="organizerName"]').count()) === 1, 'the rest of Settings is untouched');
    await ctx.close();
  });

  // ---------------------------------------------------------------- 4. history
  await check('4 History: activity by anyone other than Alex is highlighted, Alex\'s own is not', async () => {
    await join('Julian', C);
    // Zip 86: no court Waitlist: Alex books C and sets it back to Not booked (his own entries).
    await post(areq, `/api/admin/sessions/${C.id}/court-status`, { status: 'booked' });
    await post(areq, `/api/admin/sessions/${C.id}/court-status`, { status: 'not_booked' });
    const { ctx, page } = await openAdmin();
    await tab(page, 'History');
    await page.locator('.history-head .segmented button', { hasText: 'Activity' }).click();
    await page.locator('.activity-list li').first().waitFor();
    const rows = await page.locator('.activity-list li').evaluateAll((els) => els.map((e) => ({ text: e.querySelector('.a-text').textContent, other: e.getAttribute('data-by-other') === 'yes' })));
    assert(rows.some((r) => r.other && /said I’m in|dropped out/.test(r.text)), 'a player\'s tap is highlighted');
    assert(rows.some((r) => !r.other && /Alex/.test(r.text)), 'Alex\'s own entries are plain');
    assert(rows.some((r) => /^Alex said I’m in/.test(r.text)) && rows.filter((r) => /^Alex said I’m in/.test(r.text)).every((r) => !r.other), 'Alex\'s own In tap is not highlighted');
    assert(rows.filter((r) => !r.other).every((r) => !/^(Ryan|Julian|Nathan|Mitchel|Brandon) said/.test(r.text)), 'no player action is left plain');
    const bg = await page.locator('.activity-list li[data-by-other]').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    const plain = await page.locator('.activity-list li:not([data-by-other])').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    assert(bg !== plain, `highlight differs from plain ${bg} vs ${plain}`);
    assert((await page.locator('.activity-list li[data-by-other] .sr-only').first().innerText()).includes('someone else'), 'screen readers hear it too');
    await shot(page, 'history-390-light', false);
    await ctx.close();
  });

  await check('F3 History: Activity first and the default, Games second', async () => {
    const { ctx, page } = await openAdmin();
    await tab(page, 'History');
    const chips = await page.locator('.history-head .segmented button').allInnerTexts();
    assert(chips.join('|') === 'Activity|Games', `order ${chips}`);
    assert((await page.locator('.history-head .segmented button[aria-pressed="true"]').innerText()) === 'Activity', 'Activity is selected');
    assert((await page.locator('.activity-list').count()) === 1, 'the activity list is showing');
    await page.locator('.history-head .segmented button', { hasText: 'Games' }).click();
    assert((await page.locator('.activity-list').count()) === 0, 'Sessions opens when tapped');
    await ctx.close();
  });

  await check('F4 Home: only THIS WEEK starts expanded, later weeks start folded, a tap opens one', async () => {
    {
      const { ctx, page } = await openAdmin();
      await page.waitForTimeout(400);
      const seq = await page.evaluate(() => {
        const out = [];
        let label = null;
        for (const el of document.querySelector('section[aria-labelledby="sessions-title"]').children) {
          if (el.classList.contains('week-break')) label = el.querySelector('h3')?.textContent.trim();
          else if (el.matches('.r2-wrap, .hv2-open, .hv2-shortwrap, article.scard')) out.push({ label, open: !!el.querySelector('article.scard') || el.matches('article.scard') });
        }
        return out;
      });
      assert(seq.length >= 4, `cards seen ${seq.length}`);
      const thisWeek = seq.filter((x) => x.label === 'This week');
      assert(thisWeek.length >= 1 && thisWeek.every((x) => x.open), `this week is open ${JSON.stringify(thisWeek)}`);
      assert(seq.filter((x) => x.label !== 'This week').every((x) => !x.open), `later weeks are folded ${JSON.stringify(seq)}`);
      // The week named Next week is folded, and a tap opens it.
      const nextRow = page.locator('.hv2-short').first();
      await nextRow.click();
      await page.waitForTimeout(300);
      assert((await page.locator('.hv2-short').count()) === seq.filter((x) => !x.open).length - 1, 'one folded game opened');
      await ctx.close();
    }
  });

  await check('H header fits at 320 px, 360 px and 200% text: order kept, nothing past the edge', async () => {
    for (const [w, big] of [[320, false], [360, false], [320, true], [390, true]]) {
      const { ctx, page } = await openAdmin({ width: w });
      if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const q = (s) => document.querySelector(s).getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const v = [...document.querySelectorAll('.topbar-btn')].find((b) => b.textContent.includes('View as')).getBoundingClientRect();
        const m = q('.topbar .mode-btn');
        const t = q('.topbar .today');
        return { vw, sw: document.documentElement.scrollWidth, v, m, t, right: Math.max(v.right, m.right, t.right) };
      });
      assert(r.sw <= r.vw + 1 && r.right <= r.vw + 1, `${w} big=${big}: past the edge (${r.right} > ${r.vw})`);
      const sameRow = Math.abs(r.v.top - r.m.top) < 12;
      if (sameRow) assert(r.v.right <= r.m.left + 1, `${w} big=${big}: View as… is left of the button`);
      if (Math.abs(r.m.top - r.t.top) < 30) assert(r.m.right <= r.t.left + 1, `${w} big=${big}: the button is left of the tile`);
      if (w >= 360 && !big) assert(sameRow && Math.abs(r.m.top - r.t.top) < 30, `${w}: all on one line`);
      await ctx.close();
    }
  });

  await check('F5 Home cards: tap a card to collapse it, tap the folded row to expand it ', async () => {
    {
      const { ctx, page } = await openAdmin();
      await page.waitForTimeout(300);
      const open = page.locator('.hv2-open');
      const n0 = await open.count();
      assert(n0 >= 1, `this week's cards start open (${n0})`);
      const id = await open.first().getAttribute('data-game-open');
      const shorts0 = await page.locator('.hv2-short').count();
      // Tap an empty spot on the card (the date tile): it folds into a short row.
      await open.first().locator('.tile').click();
      await page.waitForTimeout(350);
      assert((await page.locator('.hv2-open').count()) === n0 - 1, 'the card collapsed');
      assert((await page.locator('.hv2-short').count()) === shorts0 + 1, 'it became a short row');
      assert((await page.locator(`div#session-${id}.hv2-short`).count()) === 1, 'the same game');
      // Tap the folded row: it opens again.
      await page.locator(`div#session-${id}`).click();
      await page.waitForTimeout(350);
      assert((await page.locator('.hv2-open').count()) === n0 && (await page.locator(`article#session-${id}`).count()) === 1, 'the card expanded again');
      // Tapping words on the card (the names) and an empty footer corner folds it too.
      // Zip 113: the players row (balls, then names when anyone is in) is always drawn; an empty game has no names line.
      await page.locator(`article#session-${id} .players-line`).first().click();
      await page.waitForTimeout(350);
      assert((await page.locator(`article#session-${id}`).count()) === 0, 'tapping the names folds it');
      await page.locator(`div#session-${id}`).click();
      await page.waitForTimeout(350);
      // Zip 86: the footer is .r86-foot and its paid pill stretches to the next button, so the empty space is the gap after the paid pill.
      const fb = await page.locator(`article#session-${id} .r86-foot`).boundingBox();
      const pb = await page.locator(`article#session-${id} .r86-paid`).boundingBox();
      await page.locator(`article#session-${id} .r86-foot`).click({ position: { x: pb.x + pb.width - fb.x + 3, y: pb.y + pb.height / 2 - fb.y } });
      await page.waitForTimeout(350);
      assert((await page.locator(`article#session-${id}`).count()) === 0, 'tapping the footer\'s empty gap folds it');
      await page.locator(`div#session-${id}`).click();
      await page.waitForTimeout(350);
      // Controls do their own job and never fold the card: the gear, In/Out, the court switch.
      const card = page.locator(`article#session-${id}`);
      await card.locator('.game-menu .icon-round').click();
      await page.keyboard.press('Escape');
      await card.locator('.r86-paid').click();
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(350);
      assert((await page.locator(`article#session-${id}`).count()) === 1, 'gear and the paid cell did not fold it');
      // A folded game from a later week opens on a tap, and its footer is there.
      const later = page.locator('.hv2-short').first();
      const lid = (await later.getAttribute('data-session'));
      await later.click();
      await page.waitForTimeout(350);
      assert((await page.locator(`article#session-${lid} .r86-foot`).count()) === 1, 'a later-week game opens with its footer');
      await ctx.close();
    }
  });

  // ---------------------------------------------------------------- look
  await check('L no sideways scroll or cut-off at 320, 360 and 430, light and dark, and at 200% text (Home, Money, Players, History, Settings)', async () => {
    for (const [w, scheme, big] of [[320, 'light', false], [360, 'dark', false], [430, 'light', false], [320, 'light', true], [390, 'dark', true]]) {
      {
        const { ctx, page } = await openAdmin({ width: w, scheme });
        if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await page.waitForTimeout(300);
        const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.week-break, .tabbar, .hv2-short')).slice(0, 4).map((e) => `${e.tagName}.${e.className}`));
        assert(wide.length === 0, `Home ${w} ${scheme} big=${big} overflow from ${wide}`);
        // Cards: nothing inside runs past its card edge.
        const out = await page.evaluate(() => [...document.querySelectorAll('.scard-r2')].flatMap((c) => { const cb = c.getBoundingClientRect(); return [...c.querySelectorAll('.r86-foot *, .r2-top *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > cb.right + 1 || b.left < cb.left - 1) && !e.closest('.menu-pop'); }).slice(0, 2).map((e) => `${e.tagName}.${e.className}`); }));
        assert(out.length === 0, `card cut off at ${w} big=${big} ${out}`);
        for (const t of ['Money', 'Players', 'History', 'Settings']) {
          await tab(page, t);
          await noOverflow(page, `${t} ${w} ${scheme} big=${big}`);
        }
        await tab(page, 'Money');
        await page.locator('.r2m-game').nth(1).locator('.r2m-toggle').click().catch(() => {});
        const cut = await page.evaluate(() => [...document.querySelectorAll('.r2m-game')].flatMap((g) => { const gb = g.getBoundingClientRect(); return [...g.querySelectorAll('.chip, .btn, .r2m-owed')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > gb.right + 0.5 || b.left < gb.left - 0.5; }).map((e) => e.textContent); }));
        assert(cut.length === 0, `Money cut off at ${w} big=${big} ${cut}`);
        await ctx.close();
      }
    }
  });

  await check('L tap targets: every button and link on the new Home card and Money list is at least 44 px to tap', async () => {
    const { ctx, page } = await openAdmin();
    const small = await page.evaluate(() => [...document.querySelectorAll('.scard-r2 button, .scard-r2 a, .r2-holiday-tab button')].filter((e) => !e.closest('.menu-pop')).map((e) => {
      // An invisible ::before pseudo-element extends the tap area: measure the area a finger can hit.
      const b = e.getBoundingClientRect();
      const pb = getComputedStyle(e, '::before');
      const ext = pb.content !== 'none' && pb.position === 'absolute' ? [parseFloat(pb.top) || 0, parseFloat(pb.bottom) || 0] : [0, 0];
      return { t: e.textContent.trim().slice(0, 12) || e.getAttribute('aria-label'), h: b.height - ext[0] - ext[1] };
    }).filter((x) => x.h < 43.5));
    assert(small.length === 0, `under 44 px: ${JSON.stringify(small)}`);
    await tab(page, 'Money');
    const small2 = await page.evaluate(() => [...document.querySelectorAll('.r2m-game .r2m-toggle, .r2m-chev')].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.className));
    assert(small2.length === 0, `Money lines under 44 px: ${small2}`);
    await ctx.close();
  });

  await check('L reduced motion and screen-reader names: footer buttons are named, the paid cell says what it opens', async () => {
    const { ctx, page } = await openAdmin({ extra: { reducedMotion: 'reduce' } });
    const card = await reveal(page, A.id);
    // Zip 86: one In/Out button and one status button, each named with what a tap does.
    assert(/You’re in for .*Tap to go out/.test((await card.locator('.r86-inout').getAttribute('aria-label')) || ''), 'In/Out has a name');
    assert(/^Court status for .*: Booked\. Tap for Not booked\.$/.test((await card.locator('.r86-status').getAttribute('aria-label')) || ''), 'status has a name');
    assert(/of \d+ paid\. Open the players list/.test((await card.locator('[data-paid-cell]').getAttribute('aria-label')) || ''), 'paid cell named');
    await ctx.close();
  });

  await browser.close();
  console.log(`\nadmin-r2: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
