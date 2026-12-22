/* Zip 152 (🎾152.lists): History > Skills and the admin Players list, on a LOCAL copy (the preview's calm world, fixed clock).
 *
 *   node e2e/zip152.cjs                  (ZIP152_ONLY=A,B runs some)
 *
 *   A  zip152_one (one tournament column, nothing open), 320 / 360 / 390 / 420, light and dark: Player, GP, the month, Chg, Rec and NO Next column;
 *      the table fits with no sideways scroll; names never cut; REC bubbles are the level bubbles' size (44 x 34); GP after the name; the thin
 *      "NO TOURNEY HISTORY" band with its count, then those players A to Z with dashes and a tappable Rec.
 *      Zip 177: no band; one list, opening on GP (most first).
 *   B  zip152_one_open (Winter Classic open): the Next column; signed-up players show a dashed bubble tinted against their latest level, the others a
 *      faint dash; still fits at 320.
 *   C  Sorting by tapping the headings: GP (high to low), Player (A to Z), Chg, the month (level). The old Level / Improved / Name bar is gone.
 *   D  A no-history player: tap Rec, pick, Save: it shows blue; the name does not open a sheet.
 *   E  Players list: NEXT is a weekday or Today, PLAYED is this month, automatic order, +N is a button with a bubble, 320 / 360 / 390, light and dark,
 *      200 % text.
 * Screenshots: .data/zip152-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip152-shots');
const ONLY = process.env.ZIP152_ONLY || '';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((x) => name.split(' ')[0] === x)) return;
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
const zoom = (page, pct) => page.addStyleTag({ content: `html { font-size: ${pct}% !important; }` });

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5499;
  const b = await boot({ name: 'zip152', port });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const skills = async ({ width = 390, scheme = 'light', dsf = 1, height = 844 } = {}) => {
    const p = await b.adminHome({ width, scheme, dsf, height });
    await p.page.getByRole('button', { name: 'History' }).first().click();
    await p.page.locator('[data-history-skills]').click();
    await p.page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
    await p.page.waitForTimeout(300);
    return p;
  };
  const extraNames = async () => {
    for (const n of ['Jacob Gross', 'Maura', 'Matt']) await b.call('POST', '/api/admin/players', { name: n }).catch(() => {});
  };
  const toLevels = (page) => page.locator('[data-skills-levels]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const heads = async (page) => (await page.locator('.tm-sk-table thead th').allInnerTexts()).map((h) => flat(h).toUpperCase());
  const rowNames = (page) => page.locator('[data-skills-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-skills-row')));
  try {
    for (const [stage, open, id] of [['zip152_one', false, 'A'], ['zip152_one_open', true, 'B']]) {
      await check(`${id} ${stage}: ${open ? 'the Next column, dashed bubbles' : 'no Next column'}; 320 to 420 wide, light and dark: fits, names whole, same-size bubbles, GP, the band`, async () => {
        await b.stage(stage);
        await extraNames();
        for (const width of [320, 360, 390, 420]) {
          for (const scheme of ['light', 'dark']) {
            const { page, ctx, errors } = await skills({ width, scheme, dsf: 2 });
            const h = await heads(page);
            const want = open ? ['PLAYER', 'GP ▾', null, 'CHG', 'REC', 'NEXT'] : ['PLAYER', 'GP ▾', null, 'CHG', 'REC'];
            assert(h.length === want.length && want.every((w, i) => w === null || w === h[i]), `${width} heads ${JSON.stringify(h)}`);
            assert(/^[A-Z]{3}( \d+)?( ▾)?$/.test(h[2]), `month heading ${h[2]}`);
            const m = await page.evaluate(() => {
              const sc = document.querySelector('[data-skills-scroll]');
              const sizes = (sel) => [...document.querySelectorAll(sel)].map((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)]);
              const cut = [...document.querySelectorAll('.tm-sk-namebtn')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
              const names = [...document.querySelectorAll('.tm-sk-namebtn')].map((e) => {
                const r = document.createRange();
                r.selectNodeContents(e);
                const rects = [...r.getClientRects()];
                return rects.length ? Math.round(Math.max(...rects.map((x) => x.right)) - e.getBoundingClientRect().right) : 0;
              });
              return {
                over: sc.scrollWidth - sc.clientWidth,
                level: sizes('.tm-sk-cell:not(.tm-sk-nextcell)'),
                rec: sizes('.tm-sk-rec'),
                next: sizes('.tm-sk-nextcell'),
                cut,
                pastName: Math.max(...names),
                gp: [...document.querySelectorAll('[data-skills-gp]')].map((e) => e.textContent.trim()),
                band: document.querySelector('[data-skills-nohistory]')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
                after: [...document.querySelectorAll('[data-skills-nolevel]')].map((e) => e.getAttribute('data-skills-nolevel')),
                pageOver: document.documentElement.scrollWidth > window.innerWidth,
              };
            });
            await toLevels(page);
            await shot(page, `${id}-${width}-${scheme}`);
            assert(m.over <= 1, `${stage} ${width} ${scheme}: sideways scroll ${m.over}px`);
            assert(!m.pageOver, `${width}: page wider than phone`);
            assert(m.cut === 0 && m.pastName <= 1, `${width}: a name is cut (${m.cut}, ${m.pastName})`);
            assert([...m.level, ...m.rec, ...m.next].every(([w, hh]) => w >= (width <= 340 ? 37 : 43) && w <= 45 && hh >= 33 && hh <= 35), `bubbles ${JSON.stringify([m.level[0], m.rec[0], m.next[0]])}`);
            assert(m.gp.length > 0 && m.gp.every((g) => /^\d+$/.test(g)), `GP ${m.gp}`);
            assert(!m.band && m.after.length > 0, `the bar is gone, ${m.after.length} without history`);
            assert(m.gp.map(Number).join() === m.gp.map(Number).sort((x, y) => y - x).join(), `games played, most first: ${m.gp}`);
            if (open) assert(m.next.length > 0, 'a Next bubble for a signed-up player');
            assert(!(await page.locator('.tm-sk-sort').count()), 'the sort bar is gone');
            assert(!errors.length, errors.join(' | '));
            await ctx.close();
          }
        }
      });
    }
    await check('C sort by tapping a heading: GP, Player, Chg, the month', async () => {
      await b.stage('zip152_one');
      const { page, ctx } = await skills({});
      await page.locator('.tm-sk-hbtn[data-skills-sort="gp"]').click();
      const gps = await page.locator('[data-skills-row] [data-skills-gp]').allInnerTexts();
      const n = gps.map(Number);
      assert(n.join() === [...n].sort((x, y) => y - x).join(), `GP high to low ${n}`);
      assert((await page.locator('.tm-sk-hon').innerText()).trim().toUpperCase().startsWith('GP'), 'GP is the active heading');
      await page.locator('.tm-sk-hbtn[data-skills-sort="name"]').click();
      const byName = await rowNames(page);
      assert(byName.join() === [...byName].sort((x, y) => x.localeCompare(y)).join(), `Player A to Z ${byName}`);
      await page.locator('.tm-sk-hbtn[data-skills-sort="improved"]').click();
      assert((await page.locator('.tm-sk-hon').count()) === 1, 'one active heading');
      await page.locator('.tm-sk-hbtn[data-skills-sort="level"]').click();
      assert((await page.locator('.tm-sk-hon [aria-hidden], .tm-sk-hon').first().innerText()).includes('▾'), 'the active heading has a down triangle');
      const lv = await page.locator('[data-skills-row] .tm-sk-latest').allInnerTexts();
      const l = lv.map(Number);
      assert(l.join() === [...l].sort((x, y) => y - x).join(), `level high to low ${l}`);
      await ctx.close();
    });
    await check('D a no-history player: tap Rec, pick, Save: blue; the name opens nothing', async () => {
      await b.stage('zip152_one');
      await extraNames();
      const { page, ctx } = await skills({});
      if (!(await page.locator('[data-skills-nolevel]').count())) throw new Error(`no no-history rows: ${(await page.locator('.tm-sk-table').innerText()).replace(/\s+/g, ' ')}`);
      const first = page.locator('[data-skills-nolevel]').first();
      const name = await first.getAttribute('data-skills-nolevel');
      assert((await first.locator('button.tm-sk-namebtn').count()) === 0, 'the name is not a button');
      assert((await page.locator('[data-skills-trend]').count()) === 0, 'no trend sheet');
      await first.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await first.locator('[data-skills-rec]').click();
      const sheet = page.locator('[data-skills-recsheet]');
      await sheet.waitFor({ timeout: 5000 });
      assert(/No level yet/.test(await sheet.locator('[data-skills-recnow]').innerText()), 'No level yet');
      await sheet.locator('[data-level="350"]').click();
      await sheet.locator('[data-skills-rec-save]').click();
      await sheet.waitFor({ state: 'detached', timeout: 5000 });
      assert((await page.locator(`[data-skills-nolevel="${name}"] [data-skills-rec]`).innerText()).trim() === '3.5', 'Rec shows 3.5');
      await page.reload();
      await page.getByRole('button', { name: 'History' }).first().click();
      await page.locator('[data-history-skills]').click();
      await page.locator('[data-skills-levels]').waitFor({ timeout: 10000 });
      assert((await page.locator(`[data-skills-nolevel="${name}"] [data-skills-rec]`).innerText()).trim() === '3.5', 'kept after a reload');
      await ctx.close();
    });
    await check('E Players: columns, NEXT, automatic order, +N bubble, 320 to 390, light and dark, 200 % text', async () => {
      await b.stage('zip152_one_open');
      for (const [width, scheme, pct] of [[390, 'light', 100], [390, 'dark', 100], [360, 'light', 100], [320, 'light', 100], [320, 'dark', 100], [390, 'light', 200]]) {
        const { page, ctx, errors } = await b.adminHome({ width, scheme, dsf: 2 });
        await page.locator('.tabbar button', { hasText: 'Players' }).click();
        await page.locator('[data-players-redo]').waitFor();
        if (pct !== 100) await zoom(page, pct);
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const card = document.querySelector('.pr-card').getBoundingClientRect();
          return {
            heads: [...document.querySelectorAll('.pr-head span')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()),
            rows: [...document.querySelectorAll('.pr-row')].map((r) => ({
              name: r.querySelector('.pr-name').textContent,
              next: r.querySelector('[data-pr-next]').textContent,
              chip: r.querySelector('[data-pr-chip]')?.getAttribute('data-pr-chip') ?? null,
              out: [...r.children].filter((c) => !c.classList.contains('pr-hit') && c.getClientRects().length && (c.getBoundingClientRect().right > card.right + 0.5 || c.getBoundingClientRect().left < card.left - 0.5)).map((c) => `${c.className}:${Math.round(c.getBoundingClientRect().left)}-${Math.round(c.getBoundingClientRect().right)} card ${Math.round(card.left)}-${Math.round(card.right)}`).join(';'),
              sub: !!r.querySelector('.pr-sub, .pr-cal'),
            })),
            pageOver: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        assert(m.heads.slice(0, 3).join() === 'Player,Played,Next', `heads ${m.heads}`);
        await shot(page, `E-players-${width}-${scheme}-${pct}`);
        assert(m.rows.every((r) => !r.sub && !r.out), `old sub line or past the card at ${width}/${pct}: ${JSON.stringify(m.rows.filter((r) => r.sub || r.out))}`);
        assert(!m.pageOver, 'page wider than phone');
        // The order: a row with NEXT before every row without; those with NEXT stay in day order; among the rest a chip before none; then A to Z.
        const withNext = m.rows.filter((r) => r.next !== '–');
        const noNext = m.rows.filter((r) => r.next === '–');
        assert(m.rows.slice(0, withNext.length).every((r) => r.next !== '–'), 'people with a game come first');
        const hasChip = noNext.map((r) => r.chip !== null);
        assert(hasChip.join() === [...hasChip].sort((x, y) => Number(y) - Number(x)).join(), 'no-game people: money chips first');
        const noChipNames = noNext.filter((r) => r.chip === null).map((r) => r.name);
        assert(noChipNames.join() === [...noChipNames].sort((x, y) => x.localeCompare(y)).join(), `no game, no chip: A to Z ${noChipNames}`);
        assert(!errors.length, errors.join(' | '));
        await shot(page, `E-players-${width}-${scheme}-${pct}`);
        if (pct === 100 && width !== 360) {
          const more = page.locator('[data-pr-more]').first();
          if (await more.count()) {
            await more.scrollIntoViewIfNeeded();
            await more.click();
            assert((await more.getAttribute('aria-expanded')) === 'true', 'aria-expanded');
            const bub = page.locator('[data-pr-bubble]');
            await bub.waitFor();
            const bt = await bub.innerText();
            assert(/(unpaid|held for a game|on account)/.test(bt), `captions ${bt}`);
            const bb = await bub.boundingBox();
            const cb = await page.locator('.pr-card').boundingBox();
            assert(bb.x >= cb.x - 1 && bb.x + bb.width <= cb.x + cb.width + 1, 'the bubble stays inside the card');
            assert((await page.locator('dialog[open]').count()) === 0, 'the details sheet did not open');
            await shot(page, `E-bubble-${width}-${scheme}`);
            await more.click();
            assert((await page.locator('[data-pr-bubble]').count()) === 0, '+N again closes it');
            await more.click();
            await page.keyboard.press('Escape');
            assert((await page.locator('[data-pr-bubble]').count()) === 0, 'Escape closes it');
            await more.click();
            await page.locator('.pr-month').click();
            assert((await page.locator('[data-pr-bubble]').count()) === 0, 'a tap elsewhere closes it');
          }
        }
        await ctx.close();
      }
    });
  } finally {
    console.log(`zip152: ${passed} passed, ${failed} failed`);
    await b.close();
    process.exit(failed ? 1 : 0);
  }
})();
