/* Zip 103 (🎾103.today, Alex's picture: a Sun 10 AM game's tile said TONIGHT): on game day a regular game's date tile says TONIGHT from
 * 5:00 PM Eastern and TODAY before (shared/time.ts sameDayTag). Same band, same colors and glow, same tile width.
 *
 *   node e2e/zip103.cjs                  (ZIP103_ONLY=A,B runs some)
 *
 * The preview's calm world on a local server; Wed Dec 2 games at 10 AM, 4:59 PM, 5 PM and 7:30 PM (Sunday's venue closes at 7 PM); the clock at 8:47 AM that Wednesday.
 *   A   Player Home (Parker) and organizer Home: each game's band reads TODAY / TODAY / TONIGHT / TONIGHT; a Thu Dec 3 10 AM game still TOMORROW.
 *   B   375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 %, Christmas skin on and off: the band's word fits (never cut), every
 *       game-day tile the same width as the TONIGHT one, the same band color, the page never wider than the screen, no errors.
 * Screenshots: .data/zip103-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip103-shots');
const ONLY = process.env.ZIP103_ONLY || '';
const NOW = Date.parse('2026-12-02T13:47:00.000Z'); // Wed Dec 2, 8:47 AM Eastern (EST, UTC-5)
const est = (d, h, m = 0) => new Date(Date.UTC(2026, 11, d, h + 5, m)).toISOString();
const GAMES = [
  ['10am', est(2, 10), 'TODAY'],
  ['459pm', est(2, 16, 59), 'TODAY'],
  ['5pm', est(2, 17), 'TONIGHT'],
  ['730pm', est(2, 19, 30), 'TONIGHT'],
  ['thu10am', est(3, 10), 'TOMORROW'],
];
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((x) => name.split(' ')[0] === x)) return;
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 10).join('\n        ')}`);
  }
}

/** Per game id: the band's visible word, the tile and band widths, whether the word is cut, the band's background. */
function tileFacts(page, ids, admin) {
  return page.evaluate(
    ([ids, admin]) => {
      const out = {};
      for (const id of ids) {
        const host = document.getElementById(admin ? `session-${id}` : `row-${id}`);
        const tile = host && host.querySelector('.tile');
        const tag = tile && tile.querySelector('.tonight-tag');
        if (!tile) {
          out[id] = null;
          continue;
        }
        const tr = tile.getBoundingClientRect();
        const gr = tag ? tag.getBoundingClientRect() : null;
        const words = tag ? [...tag.querySelectorAll('*')].filter((e) => getComputedStyle(e).display !== 'none') : [];
        const word = tag ? (words.length ? words.map((e) => e.textContent).join('') : tag.textContent).trim() : (tile.querySelector('.dow')?.textContent ?? '').trim();
        out[id] = {
          word,
          tileW: Math.round(tr.width),
          cut: tag ? tag.scrollWidth > tag.clientWidth + 1 || gr.right > tr.right + 0.5 || gr.left < tr.left - 0.5 : false,
          bg: tag ? getComputedStyle(tag).backgroundColor + '|' + getComputedStyle(tag).color : null,
          cls: tile.className,
        };
      }
      return out;
    },
    [ids, admin],
  );
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip103', port: Number(process.env.E2E_PORT) || 5503, seedIso: '2026-12-02T12:00:00.000Z', nowMs: NOW });
  try {
    for (const [, iso] of GAMES) await b.call('POST', '/api/admin/sessions', { startsAt: iso, endsAt: new Date(Date.parse(iso) + 2 * 3600_000).toISOString(), note: null });
    const dash = await b.call('GET', '/api/admin/dashboard');
    const glow = dash.tonightGlow === true;
    const all = dash.sessions || dash.upcoming || [];
    const idOf = new Map();
    for (const [tag, iso] of GAMES) {
      const s = all.find((x) => x.startsAt === iso);
      assert(s, `game ${tag} made (${iso})`);
      idOf.set(tag, s.id);
    }
    const ids = GAMES.map(([t]) => idOf.get(t));
    console.log(`      tonight glow ${glow ? 'on' : 'off'}`);

    await check('A the words: TODAY before 5 PM, TONIGHT from 5 PM, TOMORROW unchanged (player and organizer)', async () => {
      const bad = [];
      for (const admin of [false, true]) {
        const { page, ctx, errors } = admin ? await b.adminHome({ width: 390 }) : await b.playerPage('Parker', { width: 390 });
        const f = await tileFacts(page, ids, admin);
        for (const [tag, , want] of GAMES) {
          const got = f[idOf.get(tag)];
          if (!got) {
            if (!admin) bad.push(`player ${tag}: no tile`);
            continue;
          }
          // Without the Tonight glow a TOMORROW game shows its weekday (as before).
          // Zip 111: player tiles never say TOMORROW either (only the organizer's do).
          // Zip 145: with the glow on, a player's tomorrow tile says TMRW (the organizer's says TOMORROW); with it off both show the weekday.
          const expect = want === 'TOMORROW' ? (!glow ? 'THU' : admin ? 'TOMORROW' : 'TMRW') : want;
          if (!(got.word === expect || (expect === 'TOMORROW' && got.word === 'TOM'))) bad.push(`${admin ? 'organizer' : 'player'} ${tag}: "${got.word}", want ${expect}`);
        }
        if (errors.length) bad.push(errors.join('; '));
        await page.screenshot({ path: path.join(SHOTS, `A-${admin ? 'organizer' : 'player'}-390.png`), fullPage: true });
        await ctx.close();
      }
      assert(bad.length === 0, bad.join('\n        '));
    });

    await check('B sizes, light and dark, text 100/125/150 %, Christmas skin on and off: fits like TONIGHT', async () => {
      const bad = [];
      let seen = 0;
      for (const skin of ['off', 'all']) {
        await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: skin });
        for (const admin of [false, true]) {
          for (const scheme of ['light', 'dark']) {
            for (const width of [375, 390, 420, 440]) {
              const { page, ctx, errors } = admin ? await b.adminHome({ width, scheme }) : await b.playerPage('Parker', { width, scheme });
              if (!admin && skin === 'all') {
                const logo = page.locator('button.skin-logo');
                if ((await logo.count()) && (await page.evaluate(() => document.documentElement.getAttribute('data-skin'))) !== 'christmas') {
                  await logo.first().click();
                  await page.waitForTimeout(500);
                }
              }
              for (const size of ['100%', '125%', '150%']) {
                await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
                await page.waitForTimeout(150);
                const f = await tileFacts(page, ids, admin);
                const at = `${skin === 'all' ? 'xmas' : 'plain'} ${admin ? 'organizer' : 'player'} ${scheme} ${width} ${size}`;
                const night = f[idOf.get('730pm')];
                for (const tag of ['10am', '459pm', '5pm', '730pm']) {
                  const g = f[idOf.get(tag)];
                  if (!g) {
                    if (!admin) bad.push(`${at} ${tag}: no tile`);
                    continue;
                  }
                  seen++;
                  if (g.cut) bad.push(`${at} ${tag}: "${g.word}" cut`);
                  if (night && g.tileW !== night.tileW) bad.push(`${at} ${tag}: tile ${g.tileW} vs TONIGHT ${night.tileW}`);
                  if (night && g.bg !== night.bg) bad.push(`${at} ${tag}: band ${g.bg} vs TONIGHT ${night.bg}`);
                }
                if (scheme === 'light' && width === 390 && size === '150%') {
                  const first = page.locator(admin ? `#session-${idOf.get('10am')}` : `#row-${idOf.get('10am')}`);
                  if (await first.count()) await first.screenshot({ path: path.join(SHOTS, `B-${skin}-${admin ? 'org' : 'player'}-10am-150.png`) });
                }
              }
              await page.evaluate(() => (document.documentElement.style.fontSize = ''));
              const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
              if (w[0] > w[1]) bad.push(`${skin} ${admin ? 'organizer' : 'player'} ${scheme} ${width}: page ${w[0]} wide`);
              if (errors.length) bad.push(`${skin} ${scheme} ${width}: ${errors.join('; ')}`);
              await page.screenshot({ path: path.join(SHOTS, `B-${skin}-${admin ? 'org' : 'player'}-${scheme}-${width}.png`) });
              await ctx.close();
            }
          }
        }
      }
      assert(seen > 0, 'no tiles seen');
      assert(bad.length === 0, `${bad.length} problems:\n        ${bad.slice(0, 15).join('\n        ')}`);
    });
  } finally {
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'off' }).catch(() => {});
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
