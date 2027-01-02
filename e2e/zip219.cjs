/* Zip 219 (🎾219.widget): the iPhone widget's two links and the feed's switch, in a real browser.
 *
 *   node e2e/zip219.cjs            (ZIP219_ONLY=A,B runs some)
 *
 * Made-up names only. The feed's own rules are in tests/zip219-widget.test.ts.
 *   A  /admin?tab=history from a cold start, signed in: History on Activity; the address is plain again, so a refresh opens Home; Back never loops
 *   B  the same link signed out: the PIN screen, then History (a wrong PIN first does not lose it); /admin signed out: the PIN, then Home
 *   C  the same link on a phone with a kept copy whose sign-in ended: the PIN, then History
 *   D  opening History clears the widget's news, and the phone's own NEW group and green badge work as before
 *   F  the History link on a slow connection with a kept copy: the NEW group is not used up before it is seen
 *   E  the switch: the first thing on Settings, on; off empties the feed; 390 light and dark, 320 and 200% text: nothing cut
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip219-shots');
const ONLY = process.env.ZIP219_ONLY || '';
const NOW = Date.parse('2026-12-31T17:00:00.000Z'); // Thu Dec 31, 12:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').includes(name.split(' ')[0])) return;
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
  const b = await boot({ flags: ['--live', '--zip215'], name: 'zip219', port: Number(process.env.E2E_PORT) || 5819, seedIso: '2026-12-31T16:00:00.000Z', nowMs: NOW });
  const LINK = `${b.BASE}/admin?tab=history`;
  const feed = async () => (await fetch(`${b.BASE}/api/widget`)).json();
  const nav = (p, name) => p.page.locator('.tab-bar button, nav button').filter({ hasText: name }).first();
  const onHistory = async (p) => {
    await p.page.locator('.activity-list, [data-activity], .act-days, .empty').first().waitFor({ timeout: 20_000 }).catch(() => {});
    await p.page.waitForFunction(() => /History/.test(document.querySelector('[aria-current="page"], [aria-selected="true"]')?.textContent || ''), null, { timeout: 20_000 });
    assert((await p.page.locator('.hw-week').count()) === 0, 'not Home');
  };
  const onHome = async (p) => p.page.locator('.hw-week').first().waitFor({ timeout: 20_000 });
  const plain = (p) => p.page.waitForFunction(() => location.pathname + location.search === '/admin', null, { timeout: 10_000 });
  const signIn = async (p, pin) => {
    await p.page.locator('input[type=password]').fill(pin);
    await p.page.getByRole('button', { name: 'Sign in' }).click();
  };
  try {
    await check('A the History link, signed in', async () => {
      const p = await b.newPage({ organizer: true });
      const asked = p.page.waitForResponse((r) => r.url().includes('/api/admin/activity'));
      await p.page.goto(LINK);
      assert((await asked).ok(), 'the Activity view loaded');
      await onHistory(p);
      await plain(p);
      await p.page.screenshot({ path: path.join(SHOTS, 'history.png') });
      await nav(p, 'Home').click();
      await onHome(p);
      await p.page.goBack();
      await onHistory(p);
      await p.page.reload();
      await onHome(p);
      // Again, now with a kept copy of the last screen on the phone.
      await p.page.goto(LINK);
      await onHistory(p);
      await plain(p);
      await p.page.goto(`${b.BASE}/admin`);
      await onHome(p);
      assert(p.errors.length === 0, p.errors.join(' | '));
      await p.ctx.close();
    });
    await check('B both links, signed out', async () => {
      const p = await b.newPage();
      await p.page.goto(LINK);
      await signIn(p, '999999');
      await p.page.locator('.notice').first().waitFor();
      await signIn(p, b.PIN);
      await onHistory(p);
      await plain(p);
      await p.ctx.close();
      const q = await b.newPage();
      await q.page.goto(`${b.BASE}/admin`);
      await signIn(q, b.PIN);
      await onHome(q);
      await q.ctx.close();
    });
    await check('C a kept copy, but the sign-in ended', async () => {
      const p = await b.newPage();
      await p.page.goto(`${b.BASE}/admin`);
      await signIn(p, b.PIN);
      await onHome(p);
      await p.ctx.clearCookies();
      await p.page.goto(LINK);
      await p.page.locator('input[type=password]').waitFor({ timeout: 20_000 });
      await signIn(p, b.PIN);
      await onHistory(p);
      await plain(p);
      await p.ctx.close();
    });
    await check('D opening History clears the widget’s news; NEW and the badge as before', async () => {
      const p = await b.adminHome();
      await b.setClock(NOW + 5 * 60_000);
      const game = (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.note === 'The OGs');
      const vic = await b.phone('Vic');
      assert((await vic.post(`/api/sessions/${game.id}/join`, {})).ok, 'Vic joins');
      await b.setClock(NOW + 6 * 60_000);
      assert((await feed()).activity[0]?.name === 'Vic', JSON.stringify(await feed()));
      await p.page.reload();
      await onHome(p);
      await p.page.waitForFunction(() => /1 new in History/.test(document.body.innerText), null, { timeout: 10_000 });
      await nav(p, 'History').click();
      await onHistory(p);
      await p.page.locator('[data-divider="new"]').waitFor();
      await p.page.waitForTimeout(500);
      assert((await feed()).activity.length === 0, JSON.stringify(await feed()));
      await p.ctx.close();
    });
    await check('F the History link on a slow connection with a kept copy: the NEW group is still there', async () => {
      const p = await b.adminHome();
      await b.setClock(NOW + 20 * 60_000);
      const game = (await b.call('GET', '/api/admin/dashboard')).sessions.find((s) => s.note === 'The OGs');
      assert((await (await b.phone('Zoe')).post(`/api/sessions/${game.id}/join`, {})).ok, 'Zoe joins');
      await b.setClock(NOW + 21 * 60_000);
      // Slower than the kept copy waits (8 seconds): the usual loading screen takes over in between.
      await p.page.route('**/api/admin/dashboard*', async (r) => {
        await new Promise((x) => setTimeout(x, 10_000));
        await r.continue().catch(() => {});
      });
      await p.page.goto(LINK);
      await p.page.waitForTimeout(1500);
      assert((await p.page.locator('[data-divider]').count()) === 0, 'History does not open inside the kept copy');
      await p.page.locator('[data-divider="new"]').waitFor({ timeout: 20_000 });
      await plain(p);
      await p.ctx.close();
    });
    await check('E the switch, first on Settings', async () => {
      for (const o of [{ scheme: 'light' }, { scheme: 'dark' }, { width: 320 }, { big: true }]) {
        const p = await b.newPage({ organizer: true, ...o });
        await p.page.goto(`${b.BASE}/admin`);
        await onHome(p);
        if (o.big) await p.page.addStyleTag({ content: 'html{font-size:200% !important}' });
        await nav(p, 'Settings').click();
        const row = p.page.locator('main [data-row]').first();
        await row.waitFor();
        await p.page.waitForTimeout(300);
        const top = await p.page.evaluate(() => document.querySelector('main').querySelector('.card').querySelector('[data-row]')?.getAttribute('data-row'));
        assert(top === 'widgetFeed' && (await row.getAttribute('data-row')) === 'widgetFeed', `first on the page: ${top}`);
        assert(await row.locator('[data-widget-feed]').isChecked(), 'on by default');
        await b.noWider(p.page, JSON.stringify(o));
        await p.page.screenshot({ path: path.join(SHOTS, `settings-${o.scheme || o.width || 'big'}.png`) });
        if (o.scheme === 'light') {
          const saved = p.page.waitForResponse((r) => r.url().includes('/widget-feed-switch'));
          await row.locator('[data-widget-feed]').click();
          assert((await saved).ok(), 'the row saves');
          assert(JSON.stringify(await feed()) === '{"on":false,"games":[],"activity":[]}', 'off: nothing useful');
          await b.call('PUT', '/api/admin/widget-feed-switch', { on: true });
          assert((await feed()).games.length === 2, 'on again');
        }
        await p.ctx.close();
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip219: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
