/* Zip 143 (🎾143.speed): the calls half of the SPEED GUARD (docs/SITE_RULES.md), in the browser, on a LOCAL copy of the calm preview world.
 * Counts the server calls (/api/...) each screen makes when it opens, before its first 5 second check:
 *
 *   A  player Home (a phone that picked Vic), first open: at most 2 calls (/api/status and /api/group, side by side). Never more.
 *   B  admin Home, first open: exactly 1 call (/api/admin/dashboard).
 *   C  admin tabs: Players, Money, Settings and Home again ask nothing new; History asks 1 (/api/admin/activity).
 *   D  a player screen left open: its checks are the one tiny "did anything change?" call (/api/group/version), never the full load,
 *      while nothing changes.
 *
 *   node e2e/zip143.cjs
 * The database trips behind each call are guarded by tests/zip143-speed-guard.test.ts; the download size by scripts/speed-guard.mjs.
 */
const { boot, assert } = require('./zip74-boot.cjs');

const LIMITS = { playerHome: 2, adminHome: 1, historyTab: 1 };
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
/** The /api calls a page makes from now on (path only, in order). */
function listen(page) {
  const calls = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) calls.push(`${r.method()} ${u.pathname}`);
  });
  return calls;
}

(async () => {
  const NOW = Date.parse('2026-12-09T15:05:00.000Z'); // Wed Dec 9, 10:05 AM Eastern
  const b = await boot({ name: 'zip143', port: Number(process.env.E2E_PORT) || 5543, seedIso: '2026-12-09T15:05:00.000Z', nowMs: NOW, flags: ['--zip140', '--zip141'] });
  try {
    await check(`A player Home, first open: at most ${LIMITS.playerHome} server calls`, async () => {
      const { ctx, page, errors } = await b.newPage({ width: 390 });
      const list = (await (await ctx.request.get(b.BASE + '/api/group')).json()).players;
      await ctx.request.post(b.BASE + '/api/me', { data: { playerId: list.find((p) => p.name === 'Vic').id }, headers: { Origin: b.BASE } });
      const calls = listen(page);
      await page.goto(b.BASE + '/');
      await page.locator('.schedule:not([data-saved-copy]) [data-tier]').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      assert(calls.length <= LIMITS.playerHome, `player Home made ${calls.length} calls: ${calls.join(', ')}`);
      assert(calls.filter((c) => c === 'GET /api/group').length === 1, `the games answer once: ${calls.join(', ')}`);
      assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
      await ctx.close();
    });

    await check(`B admin Home, first open: exactly ${LIMITS.adminHome} server call; C tabs ask nothing new except History (${LIMITS.historyTab})`, async () => {
      const { ctx, page, errors } = await b.newPage({ width: 390, organizer: true });
      const calls = listen(page);
      await page.goto(b.BASE + '/admin');
      await page.locator('nav.tabbar').waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      assert(calls.length === LIMITS.adminHome && calls[0] === 'GET /api/admin/dashboard', `admin Home made ${calls.length} calls: ${calls.join(', ')}`);
      for (const tab of ['Players', 'Money', 'History', 'Settings', 'Home']) {
        calls.length = 0;
        await page.locator('nav.tabbar button', { hasText: tab }).first().click();
        await page.waitForTimeout(1500);
        const extra = calls.filter((c) => c !== 'GET /api/admin/version');
        const limit = tab === 'History' ? LIMITS.historyTab : 0;
        assert(extra.length <= limit, `${tab} tab made ${extra.length} calls: ${extra.join(', ')}`);
      }
      assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
      await ctx.close();
    });

    await check('D a player screen left open: only the tiny check, never the full load, while nothing changes', async () => {
      const { ctx, page } = await b.newPage({ width: 390 });
      const list = (await (await ctx.request.get(b.BASE + '/api/group')).json()).players;
      await ctx.request.post(b.BASE + '/api/me', { data: { playerId: list.find((p) => p.name === 'Wren').id }, headers: { Origin: b.BASE } });
      await page.goto(b.BASE + '/');
      await page.locator('.schedule:not([data-saved-copy]) [data-tier]').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      const calls = listen(page);
      await page.mouse.move(10, 10);
      await page.waitForTimeout(12000);
      const checks = calls.filter((c) => c === 'GET /api/group/version').length;
      assert(checks >= 1 && checks <= 3, `checks in 12 s: ${checks} (${calls.join(', ')})`);
      assert(calls.every((c) => c === 'GET /api/group/version'), `only the tiny check: ${calls.join(', ')}`);
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip143: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
