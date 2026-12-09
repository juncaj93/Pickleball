/* Zip 111 (🎾111.check rule): ONE rule for the green "You're in" check: centered on the date tile's top right corner on every card, THIS WEEK,
 * NEXT WEEK and LATER, with or without a day word. On player cards only today's game has a day word (TODAY before 5 PM, TONIGHT after);
 * a game tomorrow shows its weekday like any other tile (Zip 145: now the TMRW band; see e2e/zip145.cjs).
 *
 *   node e2e/zip111.cjs                 (ZIP111_BEFORE=1: pictures and numbers only, no checks, into .data/zip111-before; for main's look)
 *
 * The preview's calm world on a local server, the clock on Mon Nov 30, 2026, 10:00 AM Eastern (inside the Christmas window), stage
 * "111: check rule", View as Rowan.
 *   A   Game day card ON and OFF x 320 / 375 / 390 / 420 / 440 x light and dark x Christmas on and off x text 100 / 125 / 150 %:
 *       THIS WEEK: joined TODAY, TONIGHT, tomorrow (weekday, no strip, no day-tomorrow class) and a plain card, one not joined (no check);
 *       NEXT WEEK and LATER joined. Every badge's center on the tile's corner (within 1 px; LATER since Zip 113).
 *       TODAY: the badge never touches a letter. TONIGHT: reported (Alex approved its end sitting against the badge). 26 px, drawn on top,
 *       never cut; the page is never wider than the screen; no script errors.
 *   B   Tonight glow OFF, Game day card ON (the old TONIGHT strip): every THIS WEEK badge on the corner.
 *   C   The held saved copy: the same places.
 * Screenshots: .data/zip111-shots (or .data/zip111-before), not in git.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, ROOT } = require('./zip74-boot.cjs');

const BEFORE = process.env.ZIP111_BEFORE === '1';
const SHOTS = path.join(ROOT, '.data', BEFORE ? 'zip111-before' : 'zip111-shots');
const NOW = Date.parse('2026-11-30T15:00:00.000Z'); // Mon Nov 30, 10:00 AM Eastern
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

/** Every card with a date tile in a list: its tier, the word on the tile, and where the badge sits against the tile's corner and the word. */
function cardFacts(page, saved = false) {
  return page.evaluate((saved) => {
    const list = document.querySelector(saved ? '.schedule[data-saved-copy]' : '.schedule:not([data-saved-copy])');
    if (!list) return null;
    return [...list.querySelectorAll(':scope > .sched')].map((card) => {
      const tile = card.querySelector('.tile-wrap > .tile');
      const badge = card.querySelector('.tile-wrap > .tile-check');
      const tag = tile && tile.querySelector('.tonight-tag');
      let word = '';
      let wordBox = null;
      if (tag) {
        const shown = [...tag.querySelectorAll('span')].find((s) => getComputedStyle(s).display !== 'none') || tag;
        word = shown.textContent.trim();
        const r = document.createRange();
        r.selectNodeContents(shown);
        const b = r.getBoundingClientRect();
        wordBox = { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      }
      if (badge) badge.scrollIntoView({ block: 'center' });
      if (tag) {
        const shown = [...tag.querySelectorAll('span')].find((s) => getComputedStyle(s).display !== 'none') || tag;
        const r = document.createRange();
        r.selectNodeContents(shown);
        const wb = r.getBoundingClientRect();
        wordBox = { left: wb.left, right: wb.right, top: wb.top, bottom: wb.bottom };
      }
      if (!tile) return { tier: card.dataset.tier, word: '', badge: null };
      const t = tile.getBoundingClientRect();
      const dowEl = tile.querySelector('.dow');
      const out = {
        tier: card.dataset.tier,
        id: card.id,
        word,
        dow: dowEl ? dowEl.textContent.trim() : '',
        dayTomorrow: tile.classList.contains('day-tomorrow') || !!tile.querySelector('.day-tag.tomorrow, .dt-full, .dt-short'),
        tileRight: t.right,
        tileTop: t.top,
        badge: null,
      };
      if (badge) {
        // On screen first: elementFromPoint only sees what is in the window (the list is taller at 150 % text).
        badge.scrollIntoView({ block: 'center' });
        const b = badge.getBoundingClientRect();
        const cx = b.left + b.width / 2;
        const cy = b.top + b.height / 2;
        const hit = document.elementFromPoint(Math.min(cx, innerWidth - 1), Math.max(cy, 0));
        // Five points inside the round badge (its center and 8 px toward each side): each one must land on the badge itself.
        const onTop = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].every(([x, y]) => {
          const e = document.elementFromPoint(cx + x, cy + y);
          return !e || badge.contains(e);
        });
        out.badge = {
          dx: +(cx - t.right).toFixed(2),
          dy: +(cy - t.top).toFixed(2),
          size: +b.width.toFixed(1),
          onTop: onTop && !!hit && badge.contains(hit),
          inside: b.left >= 0 && b.right <= innerWidth,
          // The round badge against the word's box: the nearest point of the box is at least the badge's radius from its center.
          clearOfWord: !wordBox || Math.hypot(Math.max(wordBox.left - cx, 0, cx - wordBox.right), Math.max(wordBox.top - cy, 0, cy - wordBox.bottom)) >= b.width / 2,
          covers: [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].map(([x, y]) => {
            const e = document.elementFromPoint(cx + x, cy + y);
            return !e || badge.contains(e) ? '' : `${e.tagName}.${e.className}`;
          }).filter(Boolean).join(' '),
          gap: wordBox ? +Math.max(b.left - wordBox.right, wordBox.top - b.bottom).toFixed(1) : null,
        };
      }
      return out;
    });
  }, saved);
}

const TOMORROW_ID = '00000110-0000-4000-8000-000000000003';
const WEEKDAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(NOW + 24 * 3600_000 - 5 * 3600_000).getUTCDay()];

/** Open LATER ("More games") so its cards are on the page. */
async function openLater(page) {
  const t = page.locator('.schedule:not([data-saved-copy]) ~ [data-later-toggle], [data-later-toggle]').first();
  if ((await t.count()) && (await t.getAttribute('aria-expanded')) !== 'true') {
    await t.click();
    await page.waitForTimeout(300);
  }
}

function judge(facts, tag, saved = false) {
  assert(facts, `${tag}: no list`);
  const thisWeek = facts.filter((f) => f.tier === 'this');
  const joined = thisWeek.filter((f) => f.badge);
  const words = joined.map((f) => f.word || f.dow || '-').join(',');
  assert(joined.length >= 4, `${tag}: 4 joined THIS WEEK cards, saw ${joined.length}`);
  for (const w of ['TODAY', 'TONIGHT']) assert(joined.some((f) => f.word === w), `${tag}: a ${w} card (${words})`);
  assert(!facts.some((f) => f.word === 'TOMORROW' || f.word === 'TOM'), `${tag}: a TOMORROW or TOM strip is drawn on a player tile (${words})`);
  const tom = facts.find((f) => f.id && f.id.endsWith(TOMORROW_ID));
  assert(tom && tom.word === 'TMRW' && tom.dayTomorrow, `${tag}: the tomorrow card says TMRW (Zip 145; was the weekday ${WEEKDAY}) (${tom && (tom.word || tom.dow)})`);
  assert(thisWeek.some((f) => !f.badge), `${tag}: a THIS WEEK card not joined`);
  assert(facts.some((f) => f.tier === 'next' && f.badge), `${tag}: a joined NEXT WEEK card`);
  for (const f of facts.filter((x) => x.badge && (x.tier === 'this' || x.tier === 'next'))) {
    const b = f.badge;
    const name = `${f.tier} ${f.word || f.dow || 'plain'}`;
    if (f.tier === 'this') assert(b.size === 26, `${tag} ${name}: badge ${b.size} px`);
    assert(saved || b.onTop, `${tag} ${name}: something covers the badge (${b.covers})`);
    assert(b.inside, `${tag} ${name}: the badge is cut by the screen edge`);
    assert(Math.abs(b.dx) <= 1 && Math.abs(b.dy) <= 1, `${tag} ${name}: the badge's center is off the corner (dx ${b.dx}, dy ${b.dy})`);
    if (f.word === 'TODAY' || f.word === 'TMRW') assert(b.clearOfWord, `${tag} ${f.word}: the badge touches a letter (gap ${b.gap})`);
  }
  // Zip 113: LATER's 85 % badge now shrinks around its own center, so it sits on the corner like every other tile (it was 1.8 px out and up).
  for (const f of facts.filter((x) => x.badge && x.tier === 'later')) {
    assert(Math.abs(f.badge.dx) <= 0.75 && Math.abs(f.badge.dy) <= 0.75, `${tag} LATER off the corner (dx ${f.badge.dx}, dy ${f.badge.dy})`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip111', port: Number(process.env.E2E_PORT) || 5511, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  const log = [];
  try {
    await b.setClock(NOW);
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'all' });
    await b.call('PUT', '/api/admin/tonight-glow-switch', { on: true });
    await b.stage('zip111_check_rule');
    const themeSet = async (page, on) => {
      const logo = page.locator('button.skin-logo');
      await logo.waitFor({ timeout: 15000 });
      if (((await page.evaluate(() => document.documentElement.getAttribute('data-skin'))) === 'christmas') !== on) await logo.click();
      await page.waitForTimeout(400);
    };

    await check('A this week cards: every width, light and dark, Christmas on and off, text 100 / 125 / 150 %, Game day card on and off', async () => {
      for (const gd of [true, false]) {
        await b.call('PUT', '/api/admin/game-day-card-switch', { on: gd });
        for (const width of [320, 375, 390, 420, 440]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await b.playerPage('Rowan', { width, scheme, height: 1400 });
            await openLater(page);
            const gdOn = await page.evaluate(() => document.documentElement.hasAttribute('data-game-day'));
            assert(gdOn === gd, `Game day card ${gd ? 'on' : 'off'} but the page says ${gdOn}`);
            for (const xmas of [false, true]) {
              await themeSet(page, xmas);
              for (const size of ['100%', '125%', '150%']) {
                await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
                await page.waitForTimeout(150);
                const tag = `gd ${gd ? 'on' : 'off'} ${width} ${scheme} ${xmas ? 'xmas' : 'plain'} ${size}`;
                const facts = await cardFacts(page);
                log.push({ tag, cards: facts.filter((f) => f.badge).map((f) => `${f.tier}:${f.word || f.dow || 'plain'} ${f.badge.dx},${f.badge.dy}${f.word ? ` gap ${f.badge.gap} clear ${f.badge.clearOfWord}` : ''}`) });
                if (size === '100%' || width === 390) {
                  const first = page.locator('.schedule:not([data-saved-copy]) > .sched.tier-this').first();
                  await first.scrollIntoViewIfNeeded();
                  await page.screenshot({ path: path.join(SHOTS, `A-gd${gd ? 'on' : 'off'}-${width}-${scheme}-${xmas ? 'xmas' : 'plain'}-${size.replace('%', '')}.png`), fullPage: true });
                }
                if (!BEFORE) {
                  judge(facts, tag);
                  await b.noWider(page, tag);
                }
              }
              await page.evaluate(() => (document.documentElement.style.fontSize = ''));
            }
            assert(errors.length === 0, `script errors: ${errors.join(' | ')}`);
            await ctx.close();
          }
        }
      }
    });

    await check('B Tonight glow off, Game day card on: the old TONIGHT strip', async () => {
      await b.call('PUT', '/api/admin/game-day-card-switch', { on: true });
      await b.call('PUT', '/api/admin/tonight-glow-switch', { on: false });
      try {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx } = await b.playerPage('Rowan', { width: 390, scheme, height: 1400 });
          await openLater(page);
          const facts = await cardFacts(page);
          await page.screenshot({ path: path.join(SHOTS, `B-glowoff-390-${scheme}.png`), fullPage: true });
          const joined = facts.filter((f) => f.tier === 'this' && f.badge);
          log.push({ tag: `glow off ${scheme}`, cards: joined.map((f) => `${f.word || f.dow || 'plain'} ${f.badge.dx},${f.badge.dy}`) });
          if (!BEFORE) {
            assert(joined.length >= 4, `joined THIS WEEK cards: ${joined.length}`);
            for (const f of joined) assert(Math.abs(f.badge.dx) <= 1 && Math.abs(f.badge.dy) <= 1, `${f.word || 'plain'} off the corner (dx ${f.badge.dx}, dy ${f.badge.dy})`);
            assert(joined.some((f) => f.word === 'TONIGHT' || f.word === 'TODAY'), 'a card with the old strip');
            for (const f of joined.filter((x) => x.word === 'TODAY')) assert(f.badge.clearOfWord, `TODAY strip: the badge touches a letter (gap ${f.badge.gap})`);
            assert(!joined.some((f) => f.word === 'TOMORROW'), 'no TOMORROW strip');
          }
          await ctx.close();
        }
      } finally {
        await b.call('PUT', '/api/admin/tonight-glow-switch', { on: true });
      }
    });

    await check('C the held saved copy: the same places', async () => {
      const { page, ctx } = await b.pickedPage('Rowan', { width: 390, height: 1400 });
      await page.waitForTimeout(1500);
      await page.route('**/api/group**', async (route) => {
        await new Promise((r) => setTimeout(r, 6000));
        await route.continue().catch(() => {});
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      const saved = await page.waitForSelector('.schedule[data-saved-copy] .sched', { timeout: 5000 }).then(() => true, () => false);
      if (!saved) await ctx.close();
      assert(saved, 'no held saved copy was drawn while the fresh answer waited');
      const facts = await cardFacts(page, true);
      await page.screenshot({ path: path.join(SHOTS, 'C-saved-copy-390.png'), fullPage: true });
      log.push({ tag: 'saved copy', cards: facts.filter((f) => f.badge).map((f) => `${f.tier}:${f.word || f.dow || 'plain'} ${f.badge.dx},${f.badge.dy}`) });
      // The held copy takes no taps (pointer-events off), so elementFromPoint looks through it: the places are what count there.
      if (!BEFORE) judge(facts, 'saved copy', true);
      await ctx.close();
    });
  } finally {
    await b.call('PUT', '/api/admin/christmas-skin-switch', { mode: 'off' }).catch(() => {});
    await b.close();
  }
  const pick = log.filter((l) => /^gd (on|off) 390 (light|dark) (xmas|plain) 100%$|glow off|saved copy/.test(l.tag));
  for (const l of pick) console.log(`    ${l.tag}: ${l.cards.join(' | ')}`);
  // The tightest gap between the badge and each day word, over every width, scheme, theme and text size (negative: they overlap).
  for (const w of ['TODAY', 'TONIGHT', 'TOMORROW']) {
    let min = null;
    for (const l of log) for (const c of l.cards) {
      const m = c.match(new RegExp(`:${w} [-\\d.]+,[-\\d.]+ gap ([-\\d.]+)`));
      if (m && (min === null || +m[1] < min.gap)) min = { gap: +m[1], tag: l.tag };
    }
    if (min) console.log(`    tightest ${w}: ${min.gap} px (${min.tag})`);
  }
  console.log(`\nzip111${BEFORE ? ' (before, pictures only)' : ''}: ${passed} passed, ${failed} failed. Shots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
