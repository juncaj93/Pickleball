/* Zip 147 (🎾147.lists): browser checks on a LOCAL copy (the preview's calm world).
 *
 *   node e2e/zip147.cjs
 *
 *   A   The Players sheet ("Who's in"): rows sorted by current level (high first), then A to Z ignoring capitals; one line each; a gray "Picked X"
 *       shows only for a moved level and sits LEFT of the level number; no horizontal scrollbar (360 / 390 / 430, light and dark).
 *   B   The Not signed up sheet: same sort, no sub line, no group box, with 12+ names the list scrolls and "Text the group" stays in view.
 *   C   Everyone active who is not signed up is listed (Zip 147), not only people who played lately.
 * Screenshots: .data/zip147-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip147-shots');
let passed = 0;
let failed = 0;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}
const openCard = async (page) => {
  await page.locator('[data-tm-home-toggle]').click();
  await page.waitForTimeout(350);
};
const lvNum = (t) => (/^\d\.\d$/.test(t) ? parseFloat(t) : -1);

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip147', port: Number(process.env.E2E_PORT) || 5147 });
  try {
    await b.stage('zip66_start');
    // Twelve more people (never signed up): equal levels, mixed capitals, and some with no level at all.
    const extra = ['zed', 'Yara', 'xavier', 'Wes', 'victor', 'Uma', 'tess', 'Sol', 'ruben', 'Quin', 'pia', 'Odin'];
    for (const n of extra) {
      const r = await b.call('POST', '/api/admin/players', { name: `${n} Test`, phone: '5555550' + String(100 + extra.indexOf(n)), isRegular: true, isActive: true });
      assert(r.ok !== false, `create ${n}: ${JSON.stringify(r).slice(0, 120)}`);
    }
    const dash = await b.call('GET', '/api/admin/dashboard');
    const byName = Object.fromEntries(dash.players.map((p) => [p.name, p.id]));
    // Levels for some of them (equal levels on purpose); the rest have none.
    for (const [i, n] of extra.slice(0, 8).entries()) await b.call('POST', '/api/admin/rec', { playerId: byName[`${n} Test`], level: i % 2 ? 350 : 300 });
    // Move one signed-up player's level.
    const t = dash.tournament;
    const mover = t.signups[0];
    const target = mover.level === 400 ? 350 : 400;
    const mv = await b.call('PUT', `/api/admin/tournament/${t.id}/level`, { playerId: mover.playerId, level: target });
    assert(mv.ok !== false && !mv.error, `move: ${JSON.stringify(mv).slice(0, 150)}`);

    await check('A the Players sheet: sorted by level then name, one line, "Picked" only for the moved level and left of the number (360/390/430, light and dark)', async () => {
      for (const scheme of ['light', 'dark']) {
        for (const width of [360, 390, 430]) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme });
          await openCard(page);
          await page.locator('[data-tm-open-edit]').click();
          await page.locator('[data-tm-level-row]').first().waitFor();
          await page.waitForTimeout(400);
          const s = await page.evaluate(() => ({
            rows: [...document.querySelectorAll('[data-tm-level-row]')].map((r) => {
              const picked = r.querySelector('[data-tm-picked]');
              const lvl = r.querySelector('[data-tm-level]');
              return {
                name: r.querySelector('.tm-lrow-name').textContent.trim(),
                level: lvl.textContent.trim(),
                picked: picked ? picked.textContent.trim() : null,
                pickedLeft: picked ? picked.getBoundingClientRect().right <= lvl.getBoundingClientRect().left + 1 : null,
                oneLine: r.getBoundingClientRect().height < 56,
                pickedWraps: picked ? picked.getBoundingClientRect().height < 24 : null,
              };
            }),
            wide: [document.documentElement.scrollWidth, window.innerWidth],
          }));
          const tag = `${width} ${scheme}`;
          assert(s.rows.length >= 6, `${tag}: rows ${s.rows.length}`);
          for (let i = 1; i < s.rows.length; i++) {
            const a = s.rows[i - 1];
            const c = s.rows[i];
            assert(lvNum(a.level) > lvNum(c.level) || (lvNum(a.level) === lvNum(c.level) && a.name.toLowerCase() <= c.name.toLowerCase()), `${tag}: order ${a.name} ${a.level} before ${c.name} ${c.level}`);
          }
          const moved = s.rows.filter((r) => r.picked);
          assert(moved.length === 1 && moved[0].name === mover.name, `${tag}: Picked note on ${JSON.stringify(moved.map((r) => r.name))}`);
          assert(moved[0].pickedLeft && moved[0].pickedWraps, `${tag}: note placement ${JSON.stringify(moved[0])}`);
          assert(s.rows.every((r) => r.oneLine), `${tag}: a row is taller than one line`);
          assert(s.wide[0] <= s.wide[1], `${tag}: horizontal scroll ${s.wide}`);
          if (width === 390) await page.screenshot({ path: path.join(SHOTS, `players-${scheme}.png`) });
          assert(errors.length === 0, errors.join('; '));
          await ctx.close();
        }
      }
    });

    await check('B the Not signed up sheet: everyone not signed up (12+), sorted, no sub line, no group box, Text the group stays in view after scrolling (360/390/430, light and dark)', async () => {
      for (const scheme of ['light', 'dark']) {
        for (const width of [360, 390, 430]) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme });
          await openCard(page);
          await page.locator('[data-tm-missing-copy]').click();
          await page.locator('[data-tm146-sheet]').waitFor();
          await page.waitForTimeout(400);
          const rows = await page.evaluate(() => [...document.querySelectorAll('[data-tm146-row]')].map((r) => r.querySelector('.tm146-name').textContent.replace(/\s+/g, ' ').trim()));
          const tag = `${width} ${scheme}`;
          assert(rows.length >= 12, `${tag}: only ${rows.length} rows`);
          const lv = (t) => (/\((\d\.\d)\)$/.test(t) ? parseFloat(t.match(/\((\d\.\d)\)$/)[1]) : -1);
          for (let i = 1; i < rows.length; i++) assert(lv(rows[i - 1]) > lv(rows[i]) || (lv(rows[i - 1]) === lv(rows[i]) && rows[i - 1].toLowerCase() <= rows[i].toLowerCase()), `${tag}: order ${rows[i - 1]} / ${rows[i]}`);
          assert(rows.some((r) => /Wes Test|Yara Test/.test(r)), `${tag}: a never-played player is missing`);
          const m = await page.evaluate(() => {
            const btn = document.querySelector('[data-tm146-textgroup]');
            const scroller = document.querySelector('[data-tm146-sheet]').closest('dialog');
            const info = () => ({ bottom: Math.round(btn.getBoundingClientRect().bottom), h: window.innerHeight });
            const before = info();
            scroller.scrollTop = 0;
            const top = info();
            scroller.scrollTop = scroller.scrollHeight;
            const end = info();
            return { before, top, end, scrolls: scroller.scrollHeight > scroller.clientHeight + 2, noSub: !document.querySelector('[data-tm146-sub]'), noGroup: !document.querySelector('[data-tm146-group]'), wide: [document.documentElement.scrollWidth, window.innerWidth] };
          });
          assert(m.noSub && m.noGroup, `${tag}: sub line or group box present`);
          assert(m.scrolls, `${tag}: the long list does not scroll`);
          assert(m.top.bottom <= m.top.h && m.end.bottom <= m.end.h, `${tag}: Text the group left the screen ${JSON.stringify(m)}`);
          assert(m.wide[0] <= m.wide[1], `${tag}: horizontal scroll ${m.wide}`);
          if (width === 390) {
            await page.evaluate(() => { const s = document.querySelector('[data-tm146-sheet]').closest('dialog'); s.scrollTop = 0; });
            await page.screenshot({ path: path.join(SHOTS, `notsignedup-long-${scheme}.png`) });
            await page.evaluate(() => { const s = document.querySelector('[data-tm146-sheet]').closest('dialog'); s.scrollTop = 200; });
            await page.waitForTimeout(150);
            await page.screenshot({ path: path.join(SHOTS, `notsignedup-long-scrolled-${scheme}.png`) });
          }
          assert(errors.length === 0, errors.join('; '));
          await ctx.close();
        }
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
