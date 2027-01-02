/* Zip 220 (🎾220.history) "New History": History > Activity with icons and short lines, in a real browser.
 *
 *   node e2e/zip220.cjs      (pictures go to .data/zip220-shots)
 *
 *   A  the lines of Alex's pictures, 420 px, light and dark: the right icon, 26 px round, one line each, gray words on admin lines only
 *   B  320 and 375 px and very large text: long lines wrap, nothing is cut or runs past the card
 *   C  a combined line opens on a tap and keeps its icon; NEW, VIEWED and the highlight are as before
 *   D  the Settings row is the first of all, on by default; off reads and looks as before the zip: no icon, the long words
 * The Activity answer is made up here (made-up names); everything else is the preview's own start with live's switches.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip220-shots');
const NOW = Date.parse('2027-01-02T17:00:00.000Z');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}
const game = (day) => new Date(Date.parse(`${day}T20:00:00-05:00`)).toISOString();
// [action, details, when (Eastern), game day, who tapped, the words, the icon]
const LINES = [
  ['session_court_changed', { to: 13 }, '2027-01-02T11:10', '2027-01-14', 0, 'Court 13 set for Thu Jan 14', 'admin'],
  ['session_court_changed', { to: 13 }, '2027-01-02T11:09', '2027-01-07', 0, 'Court 13 set for Thu Jan 7', 'admin'],
  ['session_hidden_from_list', {}, '2027-01-01T23:30', '2027-01-16', 0, 'Hid Sat Jan 16', 'admin'],
  ['marked_paid', { player: 'Priya', confirmed: true, venmo: true }, '2027-01-01T16:09', '2027-01-12', 0, 'Venmo confirmed Priya for Tue Jan 12', 'venmo'],
  ['player_self_paid', { player: 'Priya', amountCents: 1100, cashCents: 1100, payTap: 'venmo' }, '2027-01-01T16:08', '2027-01-12', 'Priya', 'Priya opened Venmo ($11) for Tue Jan 12', 'pay'],
  ['player_join', { player: 'Priya', result: 'confirmed', autoCreditCents: 300 }, '2027-01-01T16:07', '2027-01-12', 'Priya', 'Priya is in for Tue Jan 12 ($3 cred)', 'in'],
  ['player_rec', { player: 'Dana' }, '2027-01-01T15:10', null, 0, 'Cleared Dana’s Rec', 'admin'],
  ['session_finalized', { played: 4, priceCents: 1400 }, '2027-01-01T15:03', '2027-01-01', 0, 'Finalized Fri Jan 1: 4 played, $14 each', 'admin'],
  ['venue_charge_paid', { cents: 55200 }, '2027-01-01T12:01', null, 0, 'Venue paid: $552', 'admin'],
  ['christmas_skin_off', {}, '2027-01-01T11:44', null, 0, 'Christmas skin off', 'admin'],
  ['new_home_on', {}, '2026-12-31T17:55', null, 0, 'New admin Home on', 'admin'],
  ['session_hidden_from_players', {}, '2026-12-31T14:40', '2026-12-31', 0, 'Hid Thu Dec 31 from players', 'admin'],
  ['session_shown_to_players', {}, '2026-12-31T14:39', '2026-12-31', 0, 'Showed Thu Dec 31 to players', 'admin'],
  ['session_note_changed', { to: 'The OGs' }, '2026-12-31T12:02', '2027-01-01', 0, 'Labeled Fri Jan 1 “The OGs”', 'admin'],
  ['player_withdraw', { player: 'Marco' }, '2026-12-31T10:22', '2027-01-01', 'Marco', 'Marco dropped Fri Jan 1', 'out'],
];
const LONG = [
  ['session_canceled', { feeKept: true, split: { count: 3, priceCents: 1800 } }, '2026-12-30T12:00', '2027-01-12', 0],
  ['guest_removed', { player: 'Bartholomew', guest: 'Maximiliana', by: 'host', lateOwesCents: 1400 }, '2026-12-30T11:00', '2027-01-12', 'Bartholomew'],
  ['roster_confirm', { player: 'Marco', result: 'confirmed' }, '2026-12-30T10:02', '2027-01-12', 0],
  ['roster_confirm', { player: 'Dana', result: 'confirmed' }, '2026-12-30T10:01', '2027-01-12', 0],
];
const entries = (list) => list.map(([action, details, at, day, who], i) => ({ id: `z${i}`, action, details, actorLabel: who || 'organizer', createdAt: new Date(Date.parse(`${at}:00-05:00`)).toISOString(), sessionStartsAt: day ? game(day) : null }));

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ flags: ['--live', '--zip215'], name: 'zip220', port: Number(process.env.E2E_PORT) || 5820, seedIso: '2027-01-02T16:00:00.000Z', nowMs: NOW });
  const history = async (o = {}, list = LINES, seen = null) => {
    const p = await b.newPage({ width: 420, height: 912, organizer: true, ...o });
    await p.page.route('**/api/admin/activity*', (r) => r.fulfill({ json: { entries: entries(list), more: false } }));
    if (seen) await p.page.addInitScript((v) => localStorage.setItem('pb_history_seen', v), seen);
    await p.page.goto(`${b.BASE}/admin`);
    await p.page.locator('.tabbar button', { hasText: 'History' }).click();
    await p.page.locator('.activity-list > li').first().waitFor({ timeout: 20_000 });
    await p.page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await p.page.waitForTimeout(300);
    return p;
  };
  const read = (page) =>
    page.locator('.activity-list > li').evaluateAll((els) =>
      els.map((li) => {
        const t = li.querySelector('.a-text');
        const m = li.querySelector('.a-mark');
        const img = m && m.querySelector('img');
        const box = m && m.getBoundingClientRect();
        return {
          text: t.textContent, icon: li.dataset.iconKind || null, size: box && [box.width, box.height], svg: !!(m && m.querySelector('svg')),
          logo: !!img && img.naturalWidth > 0 && new URL(img.src).pathname === '/logo.png' && /grayscale/.test(getComputedStyle(img).filter),
          lines: Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight) || 1), tall: li.getBoundingClientRect().height,
          color: getComputedStyle(t).color, clip: getComputedStyle(t).textOverflow, over: t.scrollWidth - t.clientWidth, past: t.getBoundingClientRect().right - li.parentElement.getBoundingClientRect().right,
        };
      }),
    );
  try {
    for (const scheme of ['light', 'dark'])
      await check(`A ${scheme}: every line of the pictures`, async () => {
        const p = await history({ scheme, dsf: 2 });
        const rows = await read(p.page);
        assert(JSON.stringify(rows.map((r) => [r.text, r.icon])) === JSON.stringify(LINES.map((l) => [l[5], l[6]])), JSON.stringify(rows.map((r) => [r.text, r.icon])));
        const plain = rows.find((r) => r.icon === 'in').color;
        const gray = rows.find((r) => r.icon === 'admin').color;
        assert(plain !== gray, 'admin words are gray');
        for (const r of rows) {
          assert(r.size[0] === 26 && r.size[1] === 26, `${r.text}: ${r.size}`);
          assert(r.icon === 'admin' ? r.logo && !r.svg : r.svg && !r.logo, `${r.text}: the picture in the circle`);
          assert(r.color === (r.icon === 'admin' ? gray : plain), `${r.text}: ${r.color}`);
          assert(r.tall < 64, `${r.text}: one line (${r.tall} px)`);
        }
        assert((await p.page.locator('.a-day').allInnerTexts()).join('|').toUpperCase() === 'SAT, JAN 2|FRI, JAN 1|THU, DEC 31', 'day headers keep the comma');
        await p.page.screenshot({ path: path.join(SHOTS, `A-${scheme}.png`), fullPage: true });
        assert(!p.errors.length, p.errors.join(' | '));
        await p.ctx.close();
      });
    await check('B narrow and large text: wrapped, never cut', async () => {
      for (const [width, px] of [[320, 16], [375, 16], [375, 32]]) {
        const p = await history({ width }, [...LONG, ...LINES]);
        await p.page.evaluate((n) => (document.documentElement.style.fontSize = `${n}px`), px);
        await p.page.waitForTimeout(200);
        for (const r of await read(p.page)) assert(r.clip !== 'ellipsis' && r.over <= 1 && r.past <= 0, `${width} at ${px}: ${JSON.stringify(r)}`);
        assert(await p.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} at ${px}: no sideways scroll`);
        await p.page.screenshot({ path: path.join(SHOTS, `B-${width}-${px}.png`) });
        await p.ctx.close();
      }
    });
    await check('C a combined line opens; NEW, VIEWED and the highlight', async () => {
      const p = await history({}, [...LINES, ...LONG], new Date(Date.parse('2027-01-01T16:00:00-05:00')).toISOString());
      const more = p.page.locator('.a-more');
      assert((await more.locator('.a-text').innerText()) === 'Added Dana and Marco', await more.innerText());
      assert(/Tue Jan 12 game/.test(await more.innerText()), 'the game under it');
      await more.click();
      assert((await p.page.locator('.a-lines .a-text').allInnerTexts()).join('|') === 'Added Marco to Tue Jan 12|Added Dana to Tue Jan 12', 'the lines inside');
      assert((await p.page.locator('[data-divider]').count()) === 2, 'NEW and VIEWED');
      const hi = await p.page.locator('.a-other .a-text').allInnerTexts();
      assert(hi.length === 2 && hi.every((t) => /^Priya/.test(t)), `highlighted: ${hi}`);
      await p.page.screenshot({ path: path.join(SHOTS, 'C.png'), fullPage: true });
      await p.ctx.close();
    });
    await check('D the switch: first in Settings, on; off is as before', async () => {
      const p = await history();
      await p.page.locator('.tabbar button', { hasText: 'Settings' }).click();
      const row = p.page.locator('[data-row]').first();
      await row.waitFor();
      assert((await row.getAttribute('data-row')) === 'newHistoryAll' && (await row.locator('input').isChecked()), 'first, and on');
      await p.page.screenshot({ path: path.join(SHOTS, 'D-settings.png') });
      const saved = p.page.waitForResponse((r) => r.url().includes('/new-history-switch'));
      await row.locator('input').click();
      assert((await saved).ok(), 'it saves');
      await p.ctx.close();
      const q = await history();
      const rows = await read(q.page);
      assert(rows.every((r) => !r.icon && !r.size) && (await q.page.locator('.a-iconed, .a-body, .a-admin').count()) === 0, 'no icons');
      assert(/ set the court for Thu, Jan 14 to Court 13$/.test(rows[0].text) && rows[4].text === 'Priya paid $11 (Open Venmo) for Tue, Jan 12', `${rows[0].text} / ${rows[4].text}`);
      await q.page.screenshot({ path: path.join(SHOTS, 'D-off.png') });
      await q.ctx.close();
      await b.call('PUT', '/api/admin/new-history-switch', { on: true });
    });
  } finally {
    await b.close();
  }
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
