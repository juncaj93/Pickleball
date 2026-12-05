/* Zip 130 (🎾130.overachiever): browser checks on a LOCAL copy (the preview's calm world, fixed clock; the switch ON as on the preview).
 *
 *   node e2e/zip130.cjs                  (ZIP130_ONLY=A,B runs some)
 *
 *   A   zip130_night: no Overachiever row on the night card (round 2). Standings: the night's standings, then the Overachiever list under them:
 *       every player (10), best first, the top marked (never the organizer), in the standings' own rows. 420, 390, 320, light and dark.
 *   B   The list follows the scores: a game scored changes it on the next refresh.
 *   C   Players never get it before the reveal: every answer a player's phone loads during the night and on the End card has no "overachiev".
 *   D   zip130_revealed: the line under the final board "Overachiever award: <name>, $7" and why; light and dark, 420, 390, 320. zip130_off: no line.
 *   E   zip130_doubles and zip130_partner: no list until an amount is set (in Prizes), then the list under the teams' standings.
 *   F   Finalize: the End card shows the Overachiever list and row; Edit awards: the list as choices (the computed winner ticked, Nobody last,
 *       the organizer not pickable) and the amount; a change is what the End card shows and Reveal pays. Prizes before the night; History.
 *   G   Settings > Feature switches > Overachiever award: ON in the preview; off hides the list, on brings it back.
 *   H   The reveal bug (round 2): played in real time, the line shows the moment the board finishes (not on the next refresh 10 s later).
 *   I   "130: reveal looks": A, B, C for the three phones, light and dark, 420 and 390 (numbered pictures).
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

    await check('D the reveal line after the reveal; none when off', async () => {
      await b.stage('zip130_revealed');
      const winner = (await dash()).tournament;
      void winner;
      for (const width of [420, 390, 320]) {
        for (const scheme of ['light', 'dark']) {
          const { page, ctx, errors } = await b.playerPage('Parker', { width, scheme, dsf: 2, height: 1100 });
          // A phone that already saw the board (the helper loads the page twice, and the first load marks it seen) opens on the folded results
          // row: its Standings button opens the board, and the line is under it. A phone that did not, gets the finished board with the line.
          const line = page.locator('[data-tc-over]').first();
          await page.locator('[data-tc-over], [data-tc-results-open]').first().waitFor({ timeout: 30000 });
          if (!(await line.count())) await page.locator('[data-tc-results-open]').click();
          await line.waitFor({ timeout: 10000 });
          const text = flat(await line.innerText());
          assert(/^Overachiever award: .+, \$7 (Beat expectations by \d+\.\d points per game\.|Matched expectations\.|Came closest to expectations\.)$/.test(text), `line: ${text}`);
          const [fam, bodyFam] = await line.evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(document.body).fontFamily]);
          assert(fam === bodyFam, `body font: ${fam}`);
          const bad = await scan(page, '[data-tc-over], [data-tc-over] *');
          assert(!bad.length, bad.join(', '));
          await b.noWider(page, `D ${width} ${scheme}`);
          await line.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(250);
          if (width !== 320) await shot(page, `07-reveal-line-${width}-${scheme}`);
          assert(!errors.length, errors.join(' | '));
          await ctx.close();
        }
      }
      await b.stage('zip130_off');
      const { page, ctx } = await b.playerPage('Parker', { width: 390 });
      await page.waitForTimeout(1500);
      assert((await page.locator('[data-tc-over]').count()) === 0, 'no line when off');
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

    await check('H the reveal bug: in real time, the line shows when the board finishes (with the board, not 10 s later)', async () => {
      const made = await b.stage('zip130_end');
      const p = await b.playerPage('Parker', { width: 390, reducedMotion: 'no-preference' });
      const d = await dash();
      const t0 = Date.now();
      await b.call('POST', `/api/admin/tournament/${made.id}/awards`, { action: 'end', seen: d.tournament.end.seen });
      let boardAt = null;
      let lineAt = null;
      while (lineAt === null && Date.now() - t0 < 60000) {
        await p.page.waitForTimeout(250);
        const s2 = (Date.now() - t0) / 1000;
        if (boardAt === null && (await p.page.locator('[data-tc-reveal]').count())) boardAt = s2;
        if (await p.page.locator('[data-tc-reveal] [data-tc-over]').count()) lineAt = s2;
      }
      assert(boardAt !== null, 'the board showed');
      assert(lineAt !== null, 'the line showed on the board');
      // The board ends about 31 s after the tap (10 players); before the fix the line waited for the next refresh (about 41 s).
      assert(lineAt < 34, `the line at ${lineAt.toFixed(1)} s (board at ${boardAt.toFixed(1)} s)`);
      console.log(`        board at ${boardAt.toFixed(1)} s, line at ${lineAt.toFixed(1)} s`);
      await p.page.locator('[data-tc-reveal] [data-tc-over]').scrollIntoViewIfNeeded();
      assert(!p.errors.length, p.errors.join(' | '));
      await p.ctx.close();
    });

    await check('I 130: reveal looks: A, B, C on three phones, light and dark, 420 and 390', async () => {
      const WHO = { only: 'only the award', first: '1st place too', second: '2nd place too' };
      let n = 0;
      for (const variant of ['A', 'B', 'C']) {
        for (const who of Object.keys(WHO)) {
          for (const width of [420, 390]) {
            for (const scheme of ['light', 'dark']) {
              n++;
              const { page, ctx, errors } = await b.adminHome({ width, scheme, dsf: 2, height: 1200 });
              await page.locator('[data-tm-test-row="home"]').click();
              await page.locator('[data-tm-stage="zip130_looks"]').waitFor({ timeout: 15000 });
              await page.locator('[data-tm-stage="zip130_looks"]').click();
              await page.locator('[data-rl]').waitFor({ timeout: 10000 });
              await page.locator(`[data-rl-variant="${variant}"]`).click();
              await page.locator(`[data-rl-who="${who}"]`).click();
              const look = page.locator(`[data-rl-look="${variant}-${who}"]`);
              await look.waitFor({ timeout: 5000 });
              const over = look.locator('[data-tc-over]');
              await over.waitFor({ timeout: 5000 });
              const text = flat(await over.innerText());
              const name = { only: 'Wren', first: 'Parker', second: 'Rowan' }[who];
              assert(text.includes(name) && text.includes('$7'), `${variant} ${who}: ${text}`);
              if (variant === 'A') assert((await look.locator('[data-tc-reveal] [data-tc-over]').count()) === 1, 'A: under the board');
              if (variant === 'B') assert((await look.locator('[data-tc-reveal] [data-tc-over]').count()) === 0, 'B: its own card, below the board');
              if (variant === 'C') assert((await look.locator('[data-tc-reveal] [data-tc-over="moment"]').count()) === 1, 'C: the moment in the board');
              // Every place landed (the real board, finished), the phone's own row marked.
              assert((await look.locator('[data-tc-reveal-row]').count()) === 10, 'ten places');
              const [fam, bodyFam] = await over.evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(document.body).fontFamily]);
              assert(fam === bodyFam, `body font: ${fam}`);
              const bad = await scan(page, '[data-rl-look] [data-tc-over], [data-rl-look] [data-tc-over] *');
              assert(!bad.length, bad.join(', '));
              await b.noWider(page, `I ${variant} ${who} ${width} ${scheme}`);
              // The stage's "ready" toast would sit over the look: hidden for the picture.
              await page.addStyleTag({ content: '.toast, [role="status"].toast, .toast-icon { display: none !important; }' });
              await page.waitForTimeout(900);
              const num = String(n).padStart(2, '0');
              await look.screenshot({ path: path.join(SHOTS, `L${num}-${variant}-${who}-${width}-${scheme}.png`) });
              assert(!errors.length, errors.join(' | '));
              await ctx.close();
            }
          }
        }
      }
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
