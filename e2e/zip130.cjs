/* Zip 130 (🎾130.overachiever): browser checks on a LOCAL copy (the preview's calm world, fixed clock; the switch ON as on the preview).
 *
 *   node e2e/zip130.cjs                  (ZIP130_ONLY=A,B runs some)
 *
 *   A   zip130_night: no Overachiever row on the night card (round 2). Standings: the night's standings, then the Overachiever list under them:
 *       every player (10), best first, the top marked (never the organizer), in the standings' own rows. 420, 390, 320, light and dark.
 *   B   The list follows the scores: a game scored changes it on the next refresh.
 *   C   Players never get it before the reveal: every answer a player's phone loads during the night and on the End card has no "overachiev".
 *   D   zip130_revealed (round 3): the Overachiever's name under the final board (no money), light and dark, 420, 390, 320. zip130_off: nothing.
 *   E   zip130_doubles and zip130_partner: no list until an amount is set (in Prizes), then the list under the teams' standings.
 *   F   Finalize: the End card shows the Overachiever list and row; Edit awards: the list as choices (the computed winner ticked, Nobody last,
 *       the organizer not pickable) and the amount; a change is what the End card shows and Reveal pays. Prizes before the night; History.
 *   G   Settings > Feature switches > Overachiever award: ON in the preview; off hides the list, on brings it back.
 *   H   Round 3, the secondary reveal in real time: phones in step, "And the Overachiever is..." after the board, then the name; no money
 *       anywhere; reduced motion: the same order with a fade; a phone that opens later sees the final state once; the winner's prize card.
 *   K   Round 5: a Finalize pick at 0 or below (zip130_sr_nonum): the name, no pill, in the moment and the later Standings (R13, R14).
 *   I   Round 3 pictures (R01 to R12): the moment and the winner's prize cards for "only the award", "1st place too", "2nd place too" and a
 *       player who won nothing; light and dark, 420 and 390.
 *   J   Round 3 videos (V1 to V4, MP4): the whole sequence on one phone per case (the board, the moment, the X, the prize cards).
 * Screenshots: .data/zip130-shots (not in git); the pictures for Alex at 2x.
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, flat, assert } = require('./zip74-boot.cjs');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '.data', 'zip130-shots');
const ONLY = process.env.ZIP130_ONLY || '';
const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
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

/** Cut (hidden overflow without "…") or text past its own box. */
const scan = (page, sel) =>
  page.evaluate((s) => {
    const out = [];
    for (const el of document.querySelectorAll(s)) {
      // Screen-reader-only text is 1 px on purpose.
      if (el.closest('.sr-only') || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflowX !== 'visible') out.push(`cut: "${el.textContent.trim().slice(0, 30)}"`);
      const r = el.getBoundingClientRect();
      // The text's own box, without the screen-reader-only parts.
      let tr = { width: 0, left: Infinity, right: -Infinity };
      for (const n of el.childNodes) {
        if (n.nodeType === 1 && n.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const b = n.nodeType === 3 ? range.getBoundingClientRect() : n.getBoundingClientRect();
        if (!b.width) continue;
        tr = { width: 1, left: Math.min(tr.left, b.left), right: Math.max(tr.right, b.right) };
      }
      // A long single word ending in "…" is the site's rule for names (Zip 93), not a cut.
      if (tr.width && cs.textOverflow !== 'ellipsis' && (tr.right > r.right + 1 || tr.left < r.left - 1)) out.push(`past its box: "${el.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)];
  }, sel);

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const port = Number(process.env.E2E_PORT) || 5531;
  const NOW = Date.parse('2026-12-04T17:00:00.000Z');
  const b = await boot({ name: 'zip130', port, seedIso: '2026-12-04T14:00:00.000Z', nowMs: NOW });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  /** Admin Home, the Standings sheet open (the night card's Standings button), the Overachiever list in view. */
  const standings = async ({ width = 390, scheme = 'light', dsf = 1, list = true } = {}) => {
    const p = await b.adminHome({ width, scheme, dsf, height: 844 });
    await p.page.locator('[data-nc-standings]').first().click();
    await p.page.locator('[data-sl]').first().waitFor({ timeout: 10000 });
    if (list) {
      await p.page.locator('[data-ol]').first().waitFor({ timeout: 10000 });
      await p.page.locator('[data-ol]').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
    }
    await p.page.waitForTimeout(300);
    return p;
  };
  const dash = () => b.call('GET', '/api/admin/dashboard');
  try {
    await check('A the list under the Standings: every player best first, the top marked (never the organizer); 420/390/320, light and dark', async () => {
      await b.stage('zip130_night');
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await standings({ width, scheme, dsf: 2 });
          // Round 2: no row on the night card any more.
          assert((await page.locator('[data-nc] .oa, [data-oa-toggle]').count()) === 0, 'no night card row');
          const list = page.locator('[data-ol="night"]');
          // Under the night's standings, inside the same sheet.
          const order = await page.evaluate(() => {
            const sl = document.querySelector('[data-sl="night"]');
            const ol = document.querySelector('[data-ol="night"]');
            return !!sl && !!ol && sl.compareDocumentPosition(ol) === Node.DOCUMENT_POSITION_FOLLOWING && sl.closest('[role="dialog"], .sheet') === ol.closest('[role="dialog"], .sheet');
          });
          assert(order, 'the list is under the standings, in the same sheet');
          const head = flat(await list.locator('[data-ol-head]').innerText());
          assert(head === 'Overachiever · $7', `head: ${head}`);
          const rows = list.locator('[data-ol-row]');
          assert((await rows.count()) === NAMES.length, `${await rows.count()} rows`);
          // The standings' own row style: the same classes and the same height and fonts as a standings row.
          const [same, why] = await page.evaluate(() => {
            const a = document.querySelector('[data-sl="night"] .sl-row');
            const b2 = document.querySelector('[data-ol="night"] .sl-row');
            const fa = getComputedStyle(a.querySelector('.sl-name b'));
            const fb = getComputedStyle(b2.querySelector('.sl-name b'));
            const ok = fa.fontFamily === fb.fontFamily && fa.fontSize === fb.fontSize && fa.fontWeight === fb.fontWeight && getComputedStyle(a).gridTemplateColumns.split(' ').length === getComputedStyle(b2).gridTemplateColumns.split(' ').length;
            return [ok, `${fa.fontFamily}/${fa.fontSize} vs ${fb.fontFamily}/${fb.fontSize}`];
          });
          assert(same, `row style: ${why}`);
          const tops = await rows.evaluateAll((els) => els.filter((e) => e.hasAttribute('data-ol-top')).map((e) => e.getAttribute('data-ol-row')));
          assert(tops.length >= 1 && !tops.includes('Alex'), `top: ${tops}`);
          const avgs = (await list.locator('[data-ol-avg]').evaluateAll((els) => els.map((e) => [Number(e.getAttribute('data-ol-avg')), e.textContent])))
            .filter(([, text]) => text !== '–')
            .map(([n]) => n);
          assert(avgs.every((x, i) => i === 0 || avgs[i - 1] >= x), `best first: ${avgs}`);
          for (const pct of [100, 150]) {
            if (pct !== 100) await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
            const bad = await scan(page, '[data-ol] .sl-row > :not(.sl-name), [data-ol] .sl-name > *');
            assert(!bad.length, `${width} ${scheme} ${pct}%: ${bad.join(', ')}`);
            await b.noWider(page, `A ${width} ${scheme} ${pct}%`);
          }
          await page.addStyleTag({ content: 'html { font-size: 100% !important; }' });
          await page.waitForTimeout(200);
          if (width !== 320) await shot(page, `01-standings-overachiever-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('B the list follows the scores', async () => {
      await b.stage('zip130_night');
      const before = (await dash()).tournament.overachiever.rows.map((r) => `${r.name}:${r.avg}:${r.games}`).join();
      const { page, ctx, errors } = await standings({});
      const shown = await page.locator('[data-ol-row]').evaluateAll((els) => els.map((e) => e.textContent).join('|'));
      const t = (await dash()).tournament;
      const g = t.rounds.games.find((x) => x.status === 'playing');
      assert(g, 'a game on court');
      await b.call('POST', `/api/admin/tournament/${t.id}/games`, { action: 'score', num: g.num, a: 11, b: 0, seen: g.stamp });
      const after = (await dash()).tournament.overachiever.rows.map((r) => `${r.name}:${r.avg}:${r.games}`).join();
      assert(after !== before, 'the table moved');
      await ctx.close();
      const again = await standings({});
      const now = await again.page.locator('[data-ol-row]').evaluateAll((els) => els.map((e) => e.textContent).join('|'));
      assert(now !== shown, 'the screen moved');
      assert(!errors.length && !again.errors.length, [...errors, ...again.errors].join(' | '));
      await again.ctx.close();
    });

    await check('C players never get it before the reveal (the night, the End card)', async () => {
      const leak = /overachiev|expectations/i;
      const look = async (who, what) => {
        const bodies = [];
        const p = await b.playerPage(who, { width: 390 });
        p.page.on('response', async (r) => {
          if (r.url().includes('/api/')) bodies.push(await r.text().catch(() => ''));
        });
        await p.page.reload();
        await p.page.waitForTimeout(1500);
        assert(bodies.length > 0, `${who} ${what}: no answers read`);
        for (const x of bodies) assert(!leak.test(x), `${who} ${what}: an answer has it`);
        assert(!leak.test(await p.page.locator('body').innerText()), `${who} ${what}: the screen has it`);
        await p.ctx.close();
      };
      await b.stage('zip130_night');
      for (const who of ['Vic', 'Parker', 'Reese']) await look(who, 'night');
      const made = await b.stage('zip130_end');
      for (const who of ['Vic', 'Parker']) await look(who, 'End card');
      const t = (await dash()).tournament;
      assert(t.end && t.end.over, 'the End card has it');
      void made;
    });

    await check('D the Overachiever after the reveal: the name under the board, no money; nothing when off', async () => {
      await b.stage('zip130_revealed');
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Parker', { width, scheme, dsf: 2, height: 1100 });
          // A phone that already saw the board (the helper loads the page twice, and the first load marks it seen) opens on the folded results
          // row: its Standings button opens the board, the Overachiever under it. A phone that did not gets the finished board with it.
          await page.locator('[data-tc-over-reveal], [data-tc-results-open]').first().waitFor({ timeout: 30000 });
          if (!(await page.locator('[data-tc-over-reveal]').count())) await page.locator('[data-tc-results-open]').click();
          const box = page.locator('[data-tc-over-reveal], [data-tc-over-static]').first();
          await box.waitFor({ state: 'visible', timeout: 10000 });
          const row = box.locator('[data-tc-over]');
          const name = await row.getAttribute('data-tc-over');
          assert(NAMES.includes(name), `a player: ${name}`);
          // Round 4: the name (and YOU), then the pill with the points above expected per game: one decimal, a + sign, one line, on the right.
          const pill = row.locator('[data-tc-over-avg]');
          const pillText = flat(await pill.innerText());
          assert(/^\+\d+\.\d \/ game$/.test(pillText), `the pill: ${pillText}`);
          assert(flat(await row.innerText()).replace(/ YOU/, '') === `${name} ${pillText}`, `the name and the pill only: ${await row.innerText()}`);
          const [pb, nb, rb] = await Promise.all([pill.boundingBox(), row.locator('.tc-rv-name').boundingBox(), row.boundingBox()]);
          assert(pb.height < 30, `the pill on one line (${pb.height})`);
          assert(pb.x > nb.x + 20 && rb.x + rb.width - (pb.x + pb.width) < 24, 'the pill on the right');
          const card = flat(await page.locator('[data-tc-reveal], [data-tc-results="board"]').first().innerText());
          assert(!/\$\d/.test(card), `no money on the board: ${card.slice(-80)}`);
          assert(/overachiever/i.test(flat(await box.locator('.tc-rv-over-k').innerText())), 'the label');
          const [fam, bodyFam] = await row.evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(document.body).fontFamily]);
          assert(fam === bodyFam, `body font: ${fam}`);
          const bad = await scan(page, '[data-tc-over], [data-tc-over] *');
          assert(!bad.length, bad.join(', '));
          await b.noWider(page, `D ${width} ${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
      await b.stage('zip130_off');
      const { page, ctx } = await b.playerPage('Parker', { width: 390 });
      await page.waitForTimeout(1500);
      assert((await page.locator('[data-tc-over], [data-tc-over-reveal]').count()) === 0, 'nothing when off');
      assert(!/overachiev/i.test(await page.locator('body').innerText()), 'nothing when off');
      await ctx.close();
    });

    await check('E Locked doubles and Pick your partner: no list until an amount is set, then the list under the teams', async () => {
      for (const s of ['zip130_doubles', 'zip130_partner']) {
        await b.stage(s);
        const off = await standings({ list: false });
        assert((await off.page.locator('[data-ol]').count()) === 0, `${s}: no list while off`);
        await off.ctx.close();
        // Set in Prizes (what the Prizes sheet's Save sends).
        const t = (await dash()).tournament;
        const r = await b.call('PUT', `/api/admin/tournament/${t.id}`, {
          name: t.name,
          dates: t.offeredDates,
          ticketCents: t.ticketCents,
          creditCents: t.prizes[t.format].first,
          visibility: t.visibility,
          prizes: { doubles: t.prizes.doubles, americano: t.prizes.americano, over: 500 },
        });
        assert(r && !r.error, `${s}: Prizes save ${JSON.stringify(r).slice(0, 120)}`);
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await standings({ scheme, dsf: 2 });
          const list = page.locator('[data-ol="ld"]');
          assert((await list.locator('[data-ol-row]').count()) > 0, `${s}: the list`);
          assert(flat(await list.locator('[data-ol-head]').innerText()) === 'Overachiever · $5', `${s}: $5`);
          await b.noWider(page, `E ${s} ${scheme}`);
          if (s === 'zip130_doubles') await shot(page, `02-locked-doubles-standings-390-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
    });

    await check('F Finalize: the list on the End card; Edit awards picks any player or Nobody and the amount; End pays it; Prizes; History', async () => {
      // Before: the Prizes sheet of a night with tickets open (Americano: $7 to start).
      await b.stage('zip86_payments');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 390, scheme, dsf: 2, height: 844 });
        await page.locator('[data-tm-home-toggle]').click();
        await page.locator('[data-tm86-prizes]').click();
        const over = page.locator('[data-pz-over]');
        await over.waitFor({ timeout: 8000 });
        assert(/Overachiever award/.test(flat(await over.innerText())), 'the row name');
        if (scheme === 'light') {
          await over.locator('input').fill('6');
          if (await page.locator('[data-pz-use]').isEnabled()) await page.locator('[data-pz-use]').click();
          assert((await over.locator('input').inputValue()) === '6', 'Use these kept $6');
          await page.locator('[data-tm86-prizes-save]').click();
          await page.locator('[data-tm86-prize-sheet]').waitFor({ state: 'detached', timeout: 8000 });
          assert((await dash()).tournament.overSaved === 600, 'saved $6');
          await page.locator('[data-tm86-prizes]').click();
          await over.waitFor({ timeout: 8000 });
        }
        await over.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(300);
        await shot(page, `06-prizes-row-390-${scheme}`);
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
      // At End: the End card's list and row; Edit awards.
      const made = await b.stage('zip130_end');
      const t0 = (await dash()).tournament;
      const computed = t0.end.over.rows.find((r) => r.top);
      const other = t0.end.over.rows.filter((r) => !r.top && !r.org).at(-1);
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.adminHome({ width: 390, scheme, dsf: 2, height: 844 });
        const endList = page.locator('[data-ol="end"]');
        await endList.waitFor({ timeout: 10000 });
        assert((await endList.locator('[data-ol-row]').count()) === NAMES.length, 'every player on the End card');
        const endRow = page.locator('[data-tm-end-row="over"]');
        if (scheme === 'light') assert(flat(await endRow.innerText()).includes(computed.name), `End card: ${flat(await endRow.innerText())}`);
        await endList.evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(250);
        await shot(page, `03-end-card-list-390-${scheme}`);
        await page.locator('[data-tm-edit-awards]').click();
        const pick = page.locator('[data-ol="pick"]');
        await pick.waitFor({ timeout: 5000 });
        // Every player and Nobody; the computed winner ticked; the organizer cannot be picked.
        assert((await pick.locator('[data-ol-pick]').count()) === NAMES.length + 1, 'every player and Nobody');
        // Light comes first and changes the pick: dark then opens with that choice ticked (Alex's earlier choice is preselected).
        const ticked = scheme === 'light' ? computed.name : other.name;
        assert(await pick.locator(`[data-ol-pick="${ticked}"]`).isChecked(), `${ticked} is ticked`);
        assert(await pick.locator('[data-ol-pick="Alex"]').isDisabled(), 'the organizer cannot be picked');
        assert((await pick.locator('[data-ol-pick="Nobody"]').count()) === 1, 'Nobody');
        const bad = await scan(page, '[data-ol="pick"] .ol-label > :not(.sl-name), [data-ol="pick"] .sl-name > *');
        assert(!bad.length, bad.join(', '));
        await b.noWider(page, `F pick ${scheme}`);
        await pick.evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(250);
        await shot(page, `04-finalize-pick-390-${scheme}`);
        if (scheme === 'light') {
          // Nobody first: the End card says so.
          await pick.locator('[data-ol-pick="Nobody"]').check();
          await page.locator('[data-tm-awards-save]').click();
          await page.waitForFunction(() => /Nobody/.test(document.querySelector('[data-tm-end-row="over"]')?.textContent || ''), null, { timeout: 8000 });
          // Then another player, and $9.
          await page.locator('[data-tm-edit-awards]').click();
          await pick.waitFor({ timeout: 5000 });
          assert(await pick.locator('[data-ol-pick="Nobody"]').isChecked(), 'Nobody kept');
          await pick.locator(`[data-ol-pick="${other.name}"]`).check();
          await page.locator('[data-tm-awards] [data-pz-over] input').fill('9');
          await page.locator('[data-tm-awards-save]').click();
          await page.waitForFunction((n) => new RegExp(`${n}.*\\$9`).test(document.querySelector('[data-tm-end-row="over"]')?.textContent || ''), other.name, { timeout: 8000 });
          await page.locator('[data-tm-end-row="over"]').scrollIntoViewIfNeeded();
          await page.waitForTimeout(250);
          await shot(page, `05-finalize-changed-390-light`);
        }
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
      }
      // Reveal standings pays Alex's choice.
      const t1 = (await dash()).tournament;
      assert(t1.end.over.picked === other.key && t1.end.over.cents === 900, 'the choice is saved');
      await b.call('POST', `/api/admin/tournament/${made.id}/awards`, { action: 'end', seen: t1.end.seen });
      const paid = await b.call('GET', `/api/admin/tournament-history/${made.id}`);
      const prize = (paid.prizes || []).find((p) => p.award === 'overachiever');
      assert(prize && JSON.stringify(prize).includes(other.name), `History: ${JSON.stringify(prize)}`);
      // History: the revealed night's prizes.
      await b.stage('zip130_revealed');
      const { page, ctx, errors } = await b.adminHome({ width: 390, dsf: 2, height: 1100 });
      await page.getByRole('button', { name: 'History' }).first().click();
      await page.locator('[data-history-tournaments]').first().click();
      await page.locator('[data-th-open="The Cold Open"]').first().click();
      await page.getByText('Overachiever award').first().waitFor({ timeout: 10000 });
      await page.getByText('Overachiever award').first().scrollIntoViewIfNeeded();
      await shot(page, '08-history-prizes-390-light');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });

    await check('G Settings > Feature switches: the Overachiever award row is on (preview); off hides the list, on brings it back', async () => {
      await b.stage('zip130_night');
      const { page, ctx, errors } = await b.adminHome({ width: 390 });
      await page.getByRole('button', { name: 'Settings' }).first().click();
      const sect = page.locator('details[data-section="switches"]');
      await sect.waitFor({ state: 'attached', timeout: 10000 });
      if (!(await sect.evaluate((e) => e.open))) await sect.locator('summary').first().click();
      // The row may sit in a folded group inside (Live and stable, and so on): open the one that holds it.
      await page.locator('[data-overachiever-all]').evaluate((el) => {
        for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
      });
      const sw = page.locator('[data-overachiever-all]');
      await sw.waitFor({ timeout: 10000 });
      await sw.scrollIntoViewIfNeeded();
      assert((await sect.getByText('Overachiever award').count()) >= 1, 'the row name');
      assert(await sw.isChecked(), 'ON in the preview');
      await sw.uncheck();
      await page.waitForFunction(() => !document.querySelector('[data-overachiever-all]')?.checked, null, { timeout: 8000 });
      await page.waitForTimeout(1200);
      assert(!(await dash()).tournament.overachiever, 'no list with the switch off');
      await sw.check();
      await page.waitForFunction(() => !!document.querySelector('[data-overachiever-all]')?.checked, null, { timeout: 8000 });
      await page.waitForTimeout(1200);
      assert((await dash()).tournament.overachiever, 'the list is back');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
    });

    // ---------------------------------------------------------------------------------------------------------------------------------
    // Round 3: the secondary reveal. Seconds after the tap for 10 players (shared/reveal.ts revealTimes(10, true), the 3 s lead included).
    // ---------------------------------------------------------------------------------------------------------------------------------
    const R3 = { ask: 32.35, at: 34.95, land: 35.17, x: 36.37, overHold: 41.72 };
    const serverOffset = async () => {
      const t0 = Date.now();
      const g = await b.call('GET', '/api/group');
      return Date.parse(g.now) - (t0 + Date.now()) / 2;
    };
    /** Where the moment is on a phone: the block in, the name in (fully), landed (its outline), the X in; the name's transform (motion). */
    const overState = (page) =>
      page.evaluate(() => {
        const box = document.querySelector('[data-tc-reveal] [data-tc-over-reveal]');
        const li = box && box.querySelector('.tc-rv-over-row');
        const inEl = li && li.querySelector('.tc-rv-in');
        const pill = li && li.querySelector('[data-tc-over-avg]');
        const x = document.querySelector('[data-tc-reveal-x]');
        const r = box && box.getBoundingClientRect();
        return {
          board: !!document.querySelector('[data-tc-reveal]'),
          ask: !!box && getComputedStyle(box).display !== 'none',
          name: !!inEl && Number(getComputedStyle(inEl).opacity) > 0.98,
          landed: !!li && li.classList.contains('tc-rv-over-won'),
          x: !!x && Number(getComputedStyle(x).opacity) > 0.5,
          tf: inEl ? inEl.style.transform : '',
          // Round 4: the pill shows only with the name (it is inside the name's row content: no animation of its own).
          pill: !!pill && !!box && getComputedStyle(box).display !== 'none' && pill.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && inEl.contains(pill),
          inView: !!r && r.bottom <= window.innerHeight + 1 && r.top >= -1,
        };
      });
    const heroText = async (page) => flat(await page.locator('[data-tc-reveal]').innerText().catch(() => ''));
    /** Plays the moment on these phones (real time) and notes when each step first shows, in seconds after the tap. */
    async function playMoment(pages, tap, off, ms = 75000) {
      const seen = Object.fromEntries(Object.keys(pages).map((k) => [k, {}]));
      const start = Date.now();
      while (Date.now() - start < ms) {
        for (const [k, page] of Object.entries(pages)) {
          const st = await overState(page);
          const T = (Date.now() + off - tap) / 1000;
          for (const e of ['board', 'ask', 'name', 'landed', 'x', 'pill']) if (st[e] && seen[k][e] === undefined) seen[k][e] = T;
          if (st.x && seen[k].inView === undefined) seen[k].inView = st.inView;
        }
        if (Object.values(seen).every((s) => s.x !== undefined)) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      return seen;
    }

    await check('H the secondary reveal in real time: phones in step, the question then the name, no money, reduced motion, a late phone', async () => {
      const made = await b.stage('zip130_sr_only');
      const { over, nobody } = made.who;
      const tap = made.tapMs;
      const off = await serverOffset();
      const others = NAMES.filter((n) => n !== 'Alex' && n !== over && n !== nobody);
      const A = await b.playerPage(nobody, { width: 390, reducedMotion: 'no-preference' });
      const B = await b.pickedPage(over, { width: 390, reducedMotion: 'no-preference' });
      const C = await b.playerPage(others[0], { width: 390, reducedMotion: 'reduce' });
      // Whether the name ever moved (a transform on it, motion only), noted inside each page on every style change.
      for (const p of [A, C])
        await p.page.evaluate(() => {
          const mo = new MutationObserver(() => {
            const el = document.querySelector('[data-tc-over-reveal] .tc-rv-in');
            if (el && /translate/.test(el.style.transform)) window.__ovMoved = el.style.transform;
          });
          mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
        });
      const seen = await playMoment({ A: A.page, B: B.page, C: C.page }, tap, off);
      seen.A.moved = await A.page.evaluate(() => window.__ovMoved || null);
      seen.C.moved = await C.page.evaluate(() => window.__ovMoved || null);
      const f = (x) => (x === undefined ? '-' : x.toFixed(2));
      for (const [k, s] of Object.entries(seen)) console.log(`        ${k}: board ${f(s.board)} s, question ${f(s.ask)} s, name ${f(s.name)} s, landed ${f(s.landed)} s, X ${f(s.x)} s`);
      for (const [k, s] of Object.entries(seen)) {
        for (const e of ['board', 'ask', 'name', 'landed', 'x']) assert(s[e] !== undefined, `${k}: ${e} never showed`);
        // (Reduced motion: the name's fade ends 0.45 s after it starts, a little after the outline lands.)
        assert(s.ask > s.board && s.ask < s.name && s.name <= s.landed + (k === 'C' ? 0.45 : 0.15) && s.x > s.name, `${k}: the order (${JSON.stringify(s)})`);
        assert(Math.abs(s.ask - R3.ask) < 0.8, `${k}: the question at ${f(s.ask)} s (${R3.ask})`);
        assert(Math.abs(s.landed - R3.land) < 0.9, `${k}: landed at ${f(s.landed)} s (${R3.land})`);
        assert(s.inView, `${k}: the moment is on screen`);
        assert(s.pill !== undefined && s.pill > s.ask && s.pill <= s.name + 0.05 && s.name - s.pill < 0.5, `${k}: the pill comes in with the name (${f(s.pill)} s, name ${f(s.name)} s)`);
      }
      // Every phone on the same frame.
      assert(Math.abs(seen.A.ask - seen.B.ask) < 0.4 && Math.abs(seen.A.landed - seen.B.landed) < 0.4, 'A and B in step');
      assert(Math.abs(seen.A.ask - seen.C.ask) < 0.4, 'the calm phone in step');
      // Motion: the name drops in; reduced motion: it only fades.
      assert(seen.A.moved, 'the name moved in (motion)');
      assert(!seen.C.moved, `reduced motion: a fade only (${seen.C.moved})`);
      // The name only: "YOU" on the winner's phone; no money anywhere on any board.
      for (const [k, p] of Object.entries({ A, B, C })) {
        const t = await heroText(p.page);
        assert(!/\$\d/.test(t), `${k}: no money (${t.slice(-90)})`);
        assert(t.includes(over), `${k}: the name`);
      }
      assert((await B.page.locator('[data-tc-over] .tc-rv-you').count()) === 1, 'YOU on the winner');
      assert((await A.page.locator('[data-tc-over] .tc-rv-you').count()) === 0, 'no YOU for someone else');
      // A phone that opens after it: the final state once (the board, "Overachiever" and the name), then the folded row.
      const D = await b.pickedPage(others[1], { width: 390 });
      await D.page.locator('[data-tc-over-reveal]').waitFor({ timeout: 15000 });
      const kOp = await D.page.locator('[data-tc-over-reveal] .tc-rv-over-k').evaluate((el) => Number(getComputedStyle(el).opacity));
      assert(kOp > 0.98, 'the final label');
      assert((await D.page.locator('[data-tc-over-reveal] .tc-rv-over-won').count()) === 1, 'the final state');
      await D.page.reload();
      await D.page.locator('[data-tc-results-open]').waitFor({ timeout: 20000 });
      await D.page.locator('[data-tc-results-open]').click();
      assert(/^\S.* \+\d+\.\d \/ game$/.test(flat(await D.page.locator('[data-tc-over-static] [data-tc-over]').innerText())) && flat(await D.page.locator('[data-tc-over-static] [data-tc-over]').innerText()).startsWith(over), 'the later Standings: the name and the pill');
      // The winner's own phone: after the moment, the face-down card (no amount until the tap), then $7; nobody else gets a card.
      await B.page.locator('[data-pz-card="over"]').waitFor({ timeout: 30000 });
      assert((await B.page.locator('[data-pz-card]').count()) === 1, 'one card');
      assert((await B.page.locator('[data-pz-card="over"] .rvl-front').getAttribute('aria-label')) === 'Tap to reveal your prize', 'the front');
      await B.page.locator('[data-pz-card="over"] .rvl-front').click();
      await B.page.locator('[data-pz-card="over"][data-pz-flipped]').waitFor({ timeout: 5000 });
      await B.page.waitForTimeout(1800);
      assert(flat(await B.page.locator('[data-pz-card="over"] .rvl-back').innerText()).includes('$7'), 'the $7 after the tap');
      await B.page.locator('[data-tour-nice]').waitFor({ timeout: 5000 });
      assert((await A.page.locator('[data-pz-card]').count()) === 0, 'no card for someone who won nothing');
      for (const p of [A, B, C, D]) {
        assert(!p.errors.length, p.errors.join(' | '));
        await p.ctx.close();
      }
    });

    await check('I round 3 pictures: the moment and the prize cards (only the award, 1st place too, 2nd place too, won nothing), light and dark, 420 and 390', async () => {
      const SIZES = [
        [420, 'light'],
        [420, 'dark'],
        [390, 'light'],
        [390, 'dark'],
      ];
      const CASES = [
        ['only', 'zip130_sr_only', '02', '06', '07'],
        ['first', 'zip130_sr_first', '03', '08', '09'],
        ['second', 'zip130_sr_second', '04', '10', '11'],
      ];
      const hero = (page) => page.locator('[data-tc-reveal]');
      const shotEl = (loc, name) => loc.screenshot({ path: path.join(SHOTS, `${name}.png`) });
      const waitAll = async (pages, fn, ms = 60000) => {
        const t0 = Date.now();
        while (Date.now() - t0 < ms) {
          const st = await Promise.all(pages.map((p) => overState(p.page)));
          if (st.every(fn)) return;
          await new Promise((r) => setTimeout(r, 60));
        }
        throw new Error('the moment did not come');
      };
      for (const [who, stage, nameNo, closedNo, openNo] of CASES) {
        const made = await b.stage(stage);
        const { over, nobody } = made.who;
        const win = [];
        const none = [];
        for (const [width, scheme] of SIZES) win.push({ width, scheme, ...(await b.pickedPage(over, { width, scheme, dsf: 2, height: 1500, reducedMotion: 'no-preference' })) });
        if (who === 'only') for (const [width, scheme] of SIZES) none.push({ width, scheme, ...(await b.pickedPage(nobody, { width, scheme, dsf: 2, height: 1500, reducedMotion: 'no-preference' })) });
        const all = [...win, ...none];
        // "And the Overachiever is..." (drumming), once, on the phones of a player who won nothing.
        await waitAll(all, (s) => s.ask);
        if (none.length) {
          await new Promise((r) => setTimeout(r, 1100));
          await Promise.all(none.map((p) => shotEl(hero(p.page), `R01-moment-question-${p.width}-${p.scheme}`)));
        }
        // The name landed.
        await waitAll(all, (s) => s.landed && s.x);
        await new Promise((r) => setTimeout(r, 900));
        await Promise.all(win.map((p) => shotEl(hero(p.page), `R${nameNo}-moment-${who}-${p.width}-${p.scheme}`)));
        await Promise.all(none.map((p) => shotEl(hero(p.page), `R05-moment-nobody-${p.width}-${p.scheme}`)));
        for (const p of all) {
          const t = await heroText(p.page);
          assert(!/\$\d/.test(t), `${who}: no money on the board`);
        }
        // The winner's prize cards, face down, then turned (one tap each, in order).
        await Promise.all(win.map((p) => p.page.locator('[data-pz-card="over"]').waitFor({ timeout: 40000 })));
        for (const p of win) {
          await p.page.evaluate(() => window.scrollTo(0, 0));
          await p.page.addStyleTag({ content: '.toast { display: none !important; }' });
        }
        await new Promise((r) => setTimeout(r, 700));
        const want = { only: ['over'], first: ['medal', 'credit', 'over'], second: ['credit', 'over'] }[who];
        for (const p of win) {
          const kinds = await p.page.locator('[data-pz-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-pz-card')));
          assert(JSON.stringify(kinds) === JSON.stringify(want), `${who}: cards ${kinds}`);
          if (want.length > 1) assert((await p.page.locator('[data-pz-card="over"] .rvl-front').getAttribute('aria-label')) === `Tap to reveal prize ${want.length} of ${want.length}`, 'prize n of n');
          const bad = await scan(p.page, '.rvl-kicker, .rvl-title, .rvl-what, .rvl-why, .rvl-tap');
          assert(!bad.length, `${who} ${p.width} ${p.scheme}: ${bad.join(', ')}`);
          await b.noWider(p.page, `I ${who} ${p.width} ${p.scheme}`);
        }
        await Promise.all(win.map((p) => p.page.screenshot({ path: path.join(SHOTS, `R${closedNo}-cards-${who}-closed-${p.width}-${p.scheme}.png`) })));
        for (const k of want) {
          await Promise.all(win.map((p) => p.page.locator(`[data-pz-card="${k}"] .rvl-front`).click()));
          await new Promise((r) => setTimeout(r, 2600));
        }
        await Promise.all(win.map((p) => p.page.locator('[data-tour-nice]').waitFor({ timeout: 8000 })));
        for (const p of win) {
          const back = flat(await p.page.locator('[data-pz-card="over"] .rvl-back').innerText());
          assert(back.includes('$7') && back.includes('Overachiever'), `${who}: the card says ${back}`);
          await p.page.evaluate(() => window.scrollTo(0, 0));
        }
        await new Promise((r) => setTimeout(r, 400));
        await Promise.all(win.map((p) => p.page.screenshot({ path: path.join(SHOTS, `R${openNo}-cards-${who}-open-${p.width}-${p.scheme}.png`) })));
        // The later Standings (a phone that saw it): the name only, no money.
        if (none.length) {
          for (const p of none) {
            await p.page.reload();
            await p.page.locator('[data-tc-results-open]').waitFor({ timeout: 20000 });
            await p.page.locator('[data-tc-results-open]').click();
            await p.page.locator('[data-tc-over-static]').waitFor({ timeout: 5000 });
            await p.page.addStyleTag({ content: '.toast { display: none !important; }' });
            await p.page.waitForTimeout(300);
            await shotEl(p.page.locator('[data-tc-results="board"]'), `R12-standings-later-${p.width}-${p.scheme}`);
          }
        }
        for (const p of all) {
          assert(!p.errors.length, p.errors.join(' | '));
          await p.ctx.close();
        }
      }
    });

    await check('K round 5: a Finalize pick at 0 or below: the moment and the later Standings show the name, no pill (pictures R13, R14)', async () => {
      const made = await b.stage('zip130_sr_nonum');
      const { over, nobody } = made.who;
      const SIZES = [
        [420, 'light'],
        [420, 'dark'],
        [390, 'light'],
        [390, 'dark'],
      ];
      const pages = [];
      for (const [width, scheme] of SIZES) pages.push({ width, scheme, ...(await b.pickedPage(nobody, { width, scheme, dsf: 2, height: 1500, reducedMotion: 'no-preference' })) });
      const t0 = Date.now();
      while (Date.now() - t0 < 70000) {
        const st = await Promise.all(pages.map((p) => overState(p.page)));
        if (st.every((x) => x.landed && x.x)) break;
        await new Promise((r) => setTimeout(r, 60));
      }
      await new Promise((r) => setTimeout(r, 900));
      for (const p of pages) {
        const row = p.page.locator('[data-tc-reveal] [data-tc-over]');
        assert((await row.count()) === 1, `${p.width} ${p.scheme}: one row`);
        assert(flat(await row.innerText()) === over, `the name only: ${await row.innerText()}`);
        assert((await p.page.locator('[data-tc-over-avg]').count()) === 0, 'no pill');
        const t = await heroText(p.page);
        assert(!/\$\d/.test(t), `no money: ${t.slice(-60)}`);
        assert(!/[−-]\d/.test(flat(await p.page.locator('[data-tc-reveal] [data-tc-over-reveal]').innerText())), 'no negative number on the Overachiever row');
        await p.page.locator('[data-tc-reveal]').screenshot({ path: path.join(SHOTS, `R13-moment-nopill-${p.width}-${p.scheme}.png`) });
      }
      for (const p of pages) {
        await p.page.reload();
        await p.page.locator('[data-tc-results-open]').waitFor({ timeout: 20000 });
        await p.page.locator('[data-tc-results-open]').click();
        await p.page.locator('[data-tc-over-static]').waitFor({ timeout: 5000 });
        assert(flat(await p.page.locator('[data-tc-over-static] [data-tc-over]').innerText()) === over, 'the later Standings: the name, no pill');
        assert((await p.page.locator('[data-tc-over-avg]').count()) === 0, 'no pill later');
        await p.page.addStyleTag({ content: '.toast { display: none !important; }' });
        await p.page.waitForTimeout(300);
        await p.page.locator('[data-tc-results="board"]').screenshot({ path: path.join(SHOTS, `R14-standings-nopill-${p.width}-${p.scheme}.png`) });
        await b.noWider(p.page, `K ${p.width} ${p.scheme}`);
        assert(!p.errors.length, p.errors.join(' | '));
        await p.ctx.close();
      }
    });

    await check('J round 3 videos: the whole sequence on one phone per case (MP4)', async () => {
      const { execFileSync } = require('node:child_process');
      const { readdirSync, rmSync } = require('node:fs');
      const VID = path.join(ROOT, '.data', 'zip130-video');
      rmSync(VID, { recursive: true, force: true });
      mkdirSync(VID, { recursive: true });
      const CASES = [
        ['V1', 'only', 'zip130_sr_only'],
        ['V2', 'first', 'zip130_sr_first'],
        ['V3', 'second', 'zip130_sr_second'],
      ];
      const save = async (p, name, from) => {
        const v = p.page.video();
        await p.ctx.close();
        const webm = await v.path();
        const out = path.join(SHOTS, `${name}.mp4`);
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', from.toFixed(2), '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'veryfast', '-movflags', '+faststart', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', out]);
        return out;
      };
      for (const [no, who, stage] of CASES) {
        const made = await b.stage(stage);
        const { over, nobody } = made.who;
        const t0 = Date.now();
        const W = await b.pickedPage(over, { width: 390, scheme: 'light', dsf: 2, reducedMotion: 'no-preference', video: VID });
        const t1 = Date.now();
        const N = who === 'only' ? await b.pickedPage(nobody, { width: 390, scheme: 'light', dsf: 2, reducedMotion: 'no-preference', video: VID }) : null;
        const phones = N ? [W, N] : [W];
        // Start each film about 2 seconds before the board opens.
        await W.page.locator('[data-tc-reveal]').waitFor({ timeout: 30000 });
        const from = Math.max(0, (Date.now() - t0) / 1000 - 2.5);
        await Promise.all(phones.map((p) => p.page.locator('[data-tc-reveal] .tc-rv-over-won').waitFor({ timeout: 60000 })));
        await new Promise((r) => setTimeout(r, 2600));
        // The X, then (the winner) the prize cards when they come, one tap each.
        await Promise.all(phones.map((p) => p.page.locator('[data-tc-reveal-x]').click()));
        if (N) await new Promise((r) => setTimeout(r, 2500));
        if (N) await save(N, 'V4-nobody-390-light', Math.max(0, from - (t1 - t0) / 1000));
        await W.page.locator('[data-pz-card="over"]').waitFor({ timeout: 40000 });
        await W.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        await new Promise((r) => setTimeout(r, 1200));
        const kinds = await W.page.locator('[data-pz-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-pz-card')));
        for (const k of kinds) {
          await W.page.locator(`[data-pz-card="${k}"] .rvl-front`).click();
          await new Promise((r) => setTimeout(r, 2800));
        }
        await new Promise((r) => setTimeout(r, 1500));
        assert(!W.errors.length, W.errors.join(' | '));
        await save(W, `${no}-${who}-390-light`, from);
      }
      const made = readdirSync(SHOTS).filter((f) => f.endsWith('.mp4'));
      assert(made.length === 4, `4 films: ${made}`);
    });

  } finally {
    await b.close();
  }
  console.log(`\nzip130: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
