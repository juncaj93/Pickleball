/* Zip 113 (🎾113.cleanup): Card cleanup for good, no waitlist, tap targets, the Nov 27 and audit 109 polish, and the folding Teams card.
 *
 *   node e2e/zip113.cjs            (ZIP113_SHOTS=all: every width, scheme and text size into .data/zip113-shots; default: fewer)
 *
 * The preview's calm world on a local server, the clock on Mon Nov 30, 2026, 8:00 PM Eastern, stages "113: ...".
 *   A  player Home: the Card cleanup look on every card, no waitlist word anywhere, the LATER badge centered on its tile's corner;
 *      Settings has no Card cleanup row and no Max players row.
 *   B  the tournament Court button and the court map's X: at least 44 x 44 px to tap.
 *   D  Also now wraps (never cut), Your rounds never splits a word, Skills' sort keeps "Improved" whole, Edit game's court switch side by
 *      side at 150 %, the Christmas bubble beside the logo (never over a card), the Players chips inside the card (the full fake world).
 *   E  Your team's name whole at 320 px and big text; the vote card says when the style is set.
 *   F  the published Teams card folds to one line, opens and folds again, starts folded on every visit; the draft is always open.
 *      Pictures: .data/zip113-shots/F-*.png (light and dark, folded and open).
 * Every screen: nothing wider than the screen, no script errors.
 */
process.env.CHRISTMAS_SKIN_PREVIEW = 'on';
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');
const { splitWords, tapBox } = require('./zip113-lib.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip113-shots');
const ALL = process.env.ZIP113_SHOTS === 'all';
const WIDTHS = ALL ? [320, 375, 390, 420, 440] : [320, 390, 440];
const SIZES = ['100%', '125%', '150%'];
const NOW = Date.parse('2026-12-01T01:00:00.000Z'); // Mon Nov 30, 8:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  // ZIP113_ONLY=F,D runs only the checks whose name starts with one of those letters.
  const only = (process.env.ZIP113_ONLY || '').split(',').filter(Boolean);
  if (only.length && !only.includes(name[0])) return;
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
const size = async (page, s) => {
  await page.evaluate((v) => (document.documentElement.style.fontSize = v), s);
  await page.waitForTimeout(200);
};
const tab = async (page, name) => {
  await page.locator('nav button, nav a').filter({ hasText: name }).first().click();
  await page.waitForTimeout(900);
};
/** Taps the Teams card's toggle and waits for the card to read `want` (the card is drawn again in between). */
async function foldTo(page, want) {
  // A second tap within about a second of the first (faster than a person) can miss while the open card's court picker finishes drawing.
  await page.waitForTimeout(1100);
  await page.locator('[data-tm-teams-toggle]').click();
  try {
    await page.locator(`[data-tm-published][data-tm-teams-fold="${want}"]`).waitFor({ timeout: 4000 });
  } catch (e) {
    const info = await page.evaluate(() => {
      const t = document.querySelector('[data-tm-teams-toggle]');
      const r = t && t.getBoundingClientRect();
      const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { fold: document.querySelector('[data-tm-published]')?.getAttribute('data-tm-teams-fold'), r: r && [r.top, r.height, innerHeight], hit: hit && String(hit.className || hit.tagName), y: scrollY };
    });
    throw new Error(`the Teams card did not turn ${want}: ${JSON.stringify(info)}`);
  }
}
/** Text cut with "…" or hidden past its box, under `sel`. */
const cut = (page, sel) =>
  page.evaluate((s) => {
    const out = [];
    for (const root of document.querySelectorAll(s))
      for (const el of root.querySelectorAll('*')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || el.closest('[aria-hidden="true"]')) continue;
        if (el.scrollWidth > el.clientWidth + 1 && (cs.textOverflow === 'ellipsis' || cs.overflowX !== 'visible')) out.push(el.textContent.trim());
      }
    return out;
  }, sel);

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip113', port: Number(process.env.E2E_PORT) || 5513, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await check('A player Home: the Card cleanup look, no waitlist words, the LATER badge on its corner; Settings without the old rows', async () => {
      await b.stage('none');
      const vic = await b.phone('Vic');
      const g = await vic.group();
      // The first game past next week (weeks start on Monday): LATER. Home shows it after More games.
      const later = g.sessions.filter((s) => Date.parse(s.startsAt) - NOW > 15 * 86_400_000 && !s.canceled).sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt))[0];
      assert(later, 'no LATER game in the world');
      assert((await vic.post(`/api/sessions/${later.id}/join`, {})).ok, 'join a LATER game');
      for (const width of WIDTHS)
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme, height: 1400 });
          const where = `Vic ${width} ${scheme}`;
          const more = page.getByRole('button', { name: /^More games/ });
          if (await more.count()) {
            await more.first().click();
            await page.waitForTimeout(400);
          }
          const facts = await page.evaluate(() => ({
            text: document.body.innerText,
            cards: [...document.querySelectorAll('.schedule article.sched')].map((a) => a.classList.contains('cl')),
            badge: (() => {
              const c = document.querySelector('.schedule .cl-later .tile-check');
              if (!c) return null;
              const t = c.closest('.tile-wrap').querySelector('.tile').getBoundingClientRect();
              const r = c.getBoundingClientRect();
              return { dx: r.left + r.width / 2 - t.right, dy: r.top + r.height / 2 - t.top };
            })(),
          }));
          assert(facts.cards.length > 2 && facts.cards.every(Boolean), `${where}: a card without the Card cleanup look`);
          assert(!/waitlist|in if someone drops|in line|spot opened/i.test(facts.text), `${where}: a waitlist word on Home`);
          assert(facts.badge, `${where}: no LATER badge`);
          assert(Math.abs(facts.badge.dx) <= 0.75 && Math.abs(facts.badge.dy) <= 0.75, `${where}: LATER badge ${facts.badge.dx.toFixed(2)}, ${facts.badge.dy.toFixed(2)} px from the corner`);
          await b.noWider(page, where);
          if (width === 390) await page.locator('.schedule .cl-later').first().screenshot({ path: path.join(SHOTS, `A-later-${scheme}.png`) });
          assert(!errors.length, `${where}: ${errors.join('; ')}`);
          await ctx.close();
        }
      const a = await b.adminHome({ width: 390 });
      await tab(a.page, 'Settings');
      const s = await a.page.evaluate(() => document.body.innerText);
      assert(!/Card cleanup|Max players|people wait/i.test(s), 'Settings still shows Card cleanup or Max players');
      await a.ctx.close();
    });

    await check('B the tournament Court button and the court map X: at least 44 x 44 to tap', async () => {
      await b.stage('zip112_round2');
      const { page, ctx } = await b.playerPage('Vic', { width: 390 });
      const btn = await tapBox(page, '[data-tc-day-court]');
      assert(btn && btn.w >= 44 && btn.h >= 44, `Court button ${JSON.stringify(btn)}`);
      await page.locator('[data-tc-day-court]').first().click();
      await page.waitForTimeout(400);
      const x = await tapBox(page, 'dialog[open] .cm-x');
      assert(x && x.w >= 44 && x.h >= 44, `map X ${JSON.stringify(x)}`);
      await ctx.close();
    });

    await check('D Also now wraps at its dots and is never cut; Your rounds never splits a word', async () => {
      await b.stage('zip113_also_now');
      for (const width of WIDTHS) {
        const { page, ctx, errors } = await b.playerPage('Vic', { width, height: 1400 });
        for (const s of SIZES) {
          await size(page, s);
          const where = `Also now ${width} ${s}`;
          assert(await page.locator('[data-tc-also-now]').count(), `${where}: no Also now card`);
          const c = await cut(page, '[data-tc-also-now]');
          assert(!c.length, `${where}: cut ${c.join(' | ')}`);
          const sp = await splitWords(page, '[data-tc-also-now], [data-tc-day-games], [data-tc-rounds]');
          assert(!sp.length, `${where}: split ${JSON.stringify(sp)}`);
          await b.noWider(page, where);
        }
        await page.locator('[data-tc-also-now]').screenshot({ path: path.join(SHOTS, `D-also-now-${width}-150.png`) });
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      }
    });

    await check('E Your team whole at every width and text size; D Your rounds never splits a word', async () => {
      await b.stage('zip113_team');
      for (const width of ALL ? [320, 375, 390] : [320, 375])
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme, height: 1600 });
          for (const s of SIZES) {
            await size(page, s);
            const where = `Your team ${width} ${scheme} ${s}`;
            const c = await cut(page, '[data-tc-day-team-card]');
            assert(!c.length, `${where}: cut ${c.join(' | ')}`);
            const sp = await splitWords(page, '[data-tc-day-team-card], [data-tc-day-games], [data-tc-rounds]');
            assert(!sp.length, `${where}: split ${JSON.stringify(sp)}`);
            await b.noWider(page, where);
          }
          await page.locator('[data-tc-day-team-card]').screenshot({ path: path.join(SHOTS, `E-team-${width}-${scheme}-150.png`) });
          assert(!errors.length, errors.join('; '));
          await ctx.close();
        }
    });

    await check('E the vote card before Pay by says when the style is set', async () => {
      await b.stage('zip113_vote');
      const { page, ctx } = await b.playerPage('Vic', { width: 390 });
      const t = flat(await page.evaluate(() => document.body.innerText));
      assert(/Tournament style TBD/i.test(t), 'no Tournament style TBD');
      if (/Most players voted/.test(t)) assert(/Most players voted [A-Za-z ]+\. Style is set at Pay by\./.test(t), `vote card: ${t.slice(0, 300)}`);
      await ctx.close();
    });

    await check('D Skills: the column headings keep every word whole', async () => {
      await b.stage('zip113_skills');
      for (const width of [320, 375]) {
        const { page, ctx } = await b.adminHome({ width });
        await tab(page, 'History');
        await page.locator('[data-history-skills]').click();
        await page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
        for (const s of SIZES) {
          await size(page, s);
          const sp = await splitWords(page, '.tm-sk-table thead');
          assert(!sp.length, `Skills ${width} ${s}: ${JSON.stringify(sp)}`);
          await b.noWider(page, `Skills ${width} ${s}`);
        }
        await page.locator('.tm-sk-table thead').screenshot({ path: path.join(SHOTS, `D-skills-sort-${width}-150.png`) });
        await ctx.close();
      }
    });

    await check('D Edit game at 150 %: no booked switch (Zip 200), no split words, nothing sideways', async () => {
      await b.stage('none');
      for (const width of [320, 375]) {
        const { page, ctx } = await b.adminHome({ width });
        await size(page, '150%');
        await page.locator('.hv2-short').first().click().catch(() => {});
        await page.waitForTimeout(500);
        await page.getByRole('button', { name: /^Game menu for/ }).first().click();
        await page.getByText('Edit game', { exact: true }).first().click();
        await page.locator('dialog[open] form.bh-form').waitFor();
        await page.waitForTimeout(500);
        assert((await page.locator('dialog[open] .court-switch').count()) === 0, 'no booked switch');
        const sp = await splitWords(page, 'dialog[open] form.bh-form');
        assert(!sp.length, `Edit game ${width}: ${JSON.stringify(sp)}`);
        const side = await page.locator('dialog[open]').first().evaluate((d) => d.scrollWidth - d.clientWidth);
        assert(side <= 1, `Edit game ${width}: sideways ${side}px`);
        await page.screenshot({ path: path.join(SHOTS, `D-edit-${width}-150.png`) });
        await ctx.close();
      }
    });

    await check('D the Christmas "Tap to switch back" bubble sits beside the logo, over no card', async () => {
      for (const width of [320, 390]) {
        const p = await b.newPage({ width });
        await p.page.goto(`${b.BASE}/?as=Parker&xmasmode=all&xmasdate=2026-12-05&xmasreset=1`);
        await p.page.locator('.schedule').first().waitFor({ timeout: 30000 });
        await p.page.waitForTimeout(2800);
        await p.page.locator('[data-skin-logo]').tap();
        await p.page.waitForTimeout(350);
        const r = await p.page.evaluate(() => {
          const bub = document.querySelector('[data-skin-bubble]');
          const logo = document.querySelector('[data-skin-logo]');
          const first = document.querySelector('.schedule');
          return bub && { b: bub.getBoundingClientRect().toJSON(), logo: logo.getBoundingClientRect().toJSON(), list: first.getBoundingClientRect().toJSON(), w: innerWidth };
        });
        assert(r, `${width}: no bubble`);
        assert(r.b.left >= r.logo.right && r.b.bottom <= r.list.top + 0.5 && r.b.right <= r.w, `${width}: bubble ${JSON.stringify(r.b)} list top ${r.list.top}`);
        await p.page.screenshot({ path: path.join(SHOTS, `D-xmas-bubble-${width}.png`), clip: { x: 0, y: 0, width, height: 160 } });
        await p.ctx.close();
      }
    });

    await check('F the published Teams card: one line, opens, folds, folded again on the next visit; the draft is open', async () => {
      await b.stage('zip113_teams_set');
      for (const width of WIDTHS)
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.adminHome({ width, scheme });
          const where = `Teams ${width} ${scheme}`;
          const card = page.locator('[data-tm-published]');
          await card.waitFor({ timeout: 10000 });
          for (const s of ALL ? SIZES : ['100%', '150%']) {
            await size(page, s);
            assert((await card.getAttribute('data-tm-teams-fold')) === 'closed', `${where}: not folded`);
            const line = flat(await card.textContent());
            assert(/^Teams\s*· \d+ teams · published\s*Edit$/.test(line), `${where} ${s}: the line reads "${line}"`);
            const box = await page.locator('[data-tm-teams-toggle]').boundingBox();
            assert(box.height >= 44 && box.width >= 200, `${where} ${s}: the line is ${box.width} x ${box.height}`);
            assert(!(await splitWords(page, '[data-tm-published]')).length, `${where} ${s}: a word split`);
            await b.noWider(page, `${where} ${s}`);
          }
          await size(page, '100%');
          if (width === 390) await card.screenshot({ path: path.join(SHOTS, `F-folded-${scheme}.png`) });
          await foldTo(page, 'open');
          const head = await page.locator('[data-tm-teams-toggle]').boundingBox();
          assert(head.height >= 44, `${where}: the open card's head is ${head.height} px tall`);
          assert((await page.locator('[data-tm-team-list] li').count()) >= 4, `${where}: open without the teams`);
          await page.locator('[data-tm-courts] [data-court-row]').first().waitFor({ timeout: 5000 });
          assert((await page.locator('[data-tm-courts] [data-court-row]').count()) >= 2, `${where}: open without the two court rows`);
          assert(/Hide/.test(await page.locator('[data-tm-teams-toggle]').textContent()), `${where}: no Hide`);
          await b.noWider(page, `${where} open`);
          if (width === 390) await card.screenshot({ path: path.join(SHOTS, `F-open-${scheme}.png`) });
          await foldTo(page, 'closed');
          await foldTo(page, 'open');
          await page.reload();
          await page.locator('[data-tm-published]').waitFor({ timeout: 15000 });
          assert((await page.locator('[data-tm-published]').getAttribute('data-tm-teams-fold')) === 'closed', `${where}: a new visit starts open`);
          assert(!errors.length, `${where}: ${errors.join('; ')}`);
          await ctx.close();
        }
      await b.stage('zip113_teams_draft');
      const { page, ctx } = await b.adminHome({ width: 390 });
      await page.locator('[data-tm-draft-card]').waitFor({ timeout: 10000 });
      assert(!(await page.locator('[data-tm-teams-fold]').count()), 'the draft folds');
      assert(await page.locator('[data-tm-publish]').isVisible(), 'no Publish teams');
      await ctx.close();
    });
  } finally {
    await b.close();
  }

  // The Players tab needs the full fake world (players with money chips).
  const full = await boot({ name: 'zip113full', port: (Number(process.env.E2E_PORT) || 5513) + 1, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW, calm: false });
  try {
    await check('D the Players tab: every chip inside its card at 320 to 440 px, text 100 to 150 %', async () => {
      for (const width of WIDTHS) {
        const { page, ctx } = await full.adminHome({ width });
        await tab(page, 'Players');
        for (const s of SIZES) {
          await size(page, s);
          const over = await page.evaluate(() =>
            [...document.querySelectorAll('.pr-chip')].map((c) => c.getBoundingClientRect().right - c.closest('.pr-list').getBoundingClientRect().right).filter((d) => d > 0.5),
          );
          assert((await page.locator('.pr-chip').count()) > 3, `${width}: no chips to check`);
          assert(!over.length, `Players ${width} ${s}: a chip ${over.map((d) => d.toFixed(1)).join(', ')} px past the card`);
          await full.noWider(page, `Players ${width} ${s}`);
        }
        if (width === 320) await page.screenshot({ path: path.join(SHOTS, 'D-players-320-150.png') });
        await ctx.close();
      }
    });
  } finally {
    await full.close();
  }
  console.log(`\nzip113: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
