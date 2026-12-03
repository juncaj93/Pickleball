/* Zip 115 (🎾115.partner): Pick your partner, every picture's flow in a real browser.
 *
 *   node e2e/zip115.cjs            (ZIP115_SHOTS=all: every width 320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 % into
 *                                   .data/zip115-shots; default: the layout sweep at 320, 390 and 440, screenshots at 390 / 100 % only)
 *
 * The preview's calm world on a local server, the clock on Tue Dec 1, 2026, 8:30 PM Eastern, the "115: partner" stages.
 *   A  sign up (PLAYER 1 to 3b): the ask card, three equal bars on one line, the roster in two columns, Not sure?, the dates, the few dates
 *      question with its words and buttons, Sign up anyway; every style asks (a Locked doubles sign up too)
 *   B  waiting (PLAYER 4), Change; no partner (PLAYER 6), Find a partner (PLAYER 7: open players only, Send ask); Who's in (PLAYER 8, 9)
 *   C  tickets open (PLAYER 9 to 11): the team card, Name your team, the pill with the pencil; Christopher agrees to Quinn's ask
 *   D  the organizer (ADMIN 1 to 5): Pairs and Text group, the pill, the Pairs list's order and words, Approve, Pair with someone else, Lock
 *      teams, Teams and Courts on game day
 *   E  the night (the zip 112 look): before, Round 2, the rematch, the semifinals, the Final and 3rd place, a break, 8 teams in pools, done
 *   F  the layout sweep: nothing wider than the screen, no script errors, every width, scheme and text size
 * Screenshots: .data/zip115-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip115-shots');
const ALL = process.env.ZIP115_SHOTS === 'all';
const NOW = Date.parse('2026-12-02T01:30:00.000Z'); // Tue Dec 1, 8:30 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  // ONLY=A1 runs just the checks whose name starts with it (debugging).
  if (process.env.ONLY && !name.startsWith(process.env.ONLY)) return;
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
const text = (page, sel) => page.locator(sel).first().innerText().then(flat, () => '');
const count = (page, sel) => page.locator(sel).count();

/** Open a sheet by a tap and wait for it. */
async function tapOpen(page, sel, sheet = 'dialog[open]') {
  await page.locator(sel).first().click();
  await page.locator(sheet).last().waitFor({ timeout: 10000 });
  await page.waitForTimeout(350);
}

/** Every width, scheme and text size: nothing wider than the screen; a screenshot of the first screen. `open`: taps to reach the screen. */
async function sweep(b, name, open, { admin = false, who = null } = {}) {
  const widths = ALL ? [320, 375, 390, 420, 440] : [320, 390, 440];
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      const p = admin ? await b.adminHome({ width, scheme, height: 900 }) : await b.playerPage(who, { width, scheme, height: 900 });
      for (const size of ['100%', '125%', '150%']) {
        await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        await p.page.waitForTimeout(120);
        if (open && size === '100%') await open(p.page);
        await p.page.waitForTimeout(150);
        await b.noWider(p.page, `${name} at ${width} ${scheme} ${size}`);
        // (The waiting row's name may end in "…" when tight, Alex's rule: check G measures that row.)
        const cut = await p.page.evaluate(() =>
          [...document.querySelectorAll('dialog[open] .pp-tile-name, dialog[open] .pp-name, dialog[open] .pr-names b, dialog[open] .pp-pill')]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.textContent),
        );
        assert(!cut.length, `${name} at ${width} ${scheme} ${size}: cut words ${cut.join(', ')}`);
        if (ALL || (width === 390 && size === '100%')) await p.page.screenshot({ path: path.join(SHOTS, `${name}-${width}-${scheme}-${size.replace('%', '')}.png`) });
      }
      assert(!p.errors.length, `${name} at ${width} ${scheme}: script errors ${p.errors.join('; ')}`);
      await p.ctx.close();
    }
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip115', port: Number(process.env.E2E_PORT) || 5515, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await b.setClock(NOW);

    await check('A1 sign up: the ask card, 3 equal bars, the roster in two columns, Not sure?, the few dates question, Sign up anyway', async () => {
      await b.stage('zip115_signup');
      const { page, errors, ctx } = await b.playerPage('Quinn');
      assert((await text(page, '[data-pp-ask]')).includes('Sage picked you as a partner'), 'the ask card');
      assert((await count(page, '[data-pp-agree]')) === 1 && (await count(page, '[data-pp-else]')) === 1, 'Agree and Pick someone else');
      assert((await text(page, '[data-tc-format-name]')) === 'Pick your partner', 'the style line');
      await tapOpen(page, '[data-tc-signup]');
      const bars = await page.evaluate(() => [...document.querySelectorAll('dialog[open] .tm-steps span')].map((s) => { const r = s.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.top)]; }));
      assert(bars.length === 3 && new Set(bars.map((x) => x[0])).size === 1 && new Set(bars.map((x) => x[1])).size === 1, `three equal bars on one line: ${JSON.stringify(bars)}`);
      assert((await text(page, 'dialog[open] .tm-eyebrow')).toLowerCase() === 'step 1 of 3 · your level', 'step 1 words');
      await page.locator('dialog[open] .tm-level').nth(3).click();
      await page.locator('[data-tm-step="1"] [data-tm-next]').click();
      await page.waitForTimeout(300);
      assert((await text(page, '[data-tm-step="partner"] .tm-eyebrow')).toLowerCase() === 'step 2 of 3 · your partner', 'step 2 words');
      const cols = await page.evaluate(() => new Set([...document.querySelectorAll('[data-tm-step="partner"] .pp-tile')].map((x) => Math.round(x.getBoundingClientRect().left))).size);
      assert(cols === 2, `two columns, got ${cols}`);
      const names = await page.evaluate(() => [...document.querySelectorAll('[data-tm-step="partner"] .pp-tile')].map((x) => x.textContent));
      assert(!names.includes('Quinn') && !names.includes('Rowan') && !names.includes('Zoe') && names.includes('Parker'), `roster: ${names.join(', ')}`);
      assert((await count(page, '[data-tm-step="partner"] .tc-tw-ball, [data-tm-step="partner"] .tm-who-n')) === 0, 'no letters or circles');
      assert((await page.locator('[data-tm-step="partner"] [data-tm-next]').isDisabled()), 'Next waits for a pick');
      await page.locator('[data-pp-tile="Parker"]').click();
      await page.locator('[data-tm-step="partner"] [data-tm-next]').click();
      await page.waitForTimeout(300);
      assert((await text(page, '[data-tm-step="2"] .tm-eyebrow')).toLowerCase() === 'step 3 of 3 · your dates', 'step 3 words');
      await page.locator('[data-tm-step="2"] button[data-day]').first().click();
      await page.locator('[data-tm-submit]').click();
      await page.locator('[data-tm-few-dates]').waitFor({ timeout: 5000 });
      // (The question's sheet sits inside the sign up sheet: its own title.)
      const title = await page.evaluate(() => document.querySelector('[data-tm-few-dates]').closest('dialog').querySelector('h2').textContent.trim());
      assert(title === 'Only 1 date picked', `the question title: ${title}`);
      assert((await text(page, '[data-tm-few-dates]')) === 'Pick every date you can make. More dates means more players, and a better shot at a full night.', 'the question words');
      assert((await text(page, '[data-confirm-safe]')) === 'Pick more dates' && (await text(page, '[data-confirm-go]')) === 'Sign up anyway', 'the two buttons');
      await page.locator('[data-confirm-safe]').click();
      await page.waitForTimeout(400);
      assert((await count(page, '[data-tm-step="2"]')) === 1, 'Pick more dates keeps the sheet');
      await page.locator('[data-tm-submit]').click();
      await page.waitForTimeout(500);
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/tournament/signup'), { timeout: 10000 }).catch(() => null);
      await page.locator('[data-confirm-go]').click();
      const r = await answer;
      assert(r && r.ok(), `the sign up: ${r ? `${r.status()} ${await r.text()}` : 'no call'}`);
      await page.waitForTimeout(1500);
      const g = await (await b.phone('Quinn')).group();
      assert(g.tournament.partner.state === 'asked' && g.tournament.me, `Quinn signed up asking Parker: ${JSON.stringify(g.tournament.partner.state)}`);
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('A2 every style: a Locked doubles sign up with 1 of several dates asks too; 3 dates picked signs up at once', async () => {
      await b.stage('signup');
      const { page, ctx } = await b.playerPage('Vic');
      await tapOpen(page, '[data-tc-signup]');
      await page.locator('dialog[open] .tm-level').nth(2).click();
      await page.locator('[data-tm-step="1"] [data-tm-next]').click();
      await page.waitForTimeout(800);
      assert((await count(page, '[data-tm-step="partner"]')) === 0, 'no partner step on Locked doubles');
      await page.locator('[data-tm-step="2"] button[data-day]').first().click();
      await page.locator('[data-tm-submit]').click();
      await page.locator('[data-tm-few-dates]').waitFor({ timeout: 5000 });
      await page.locator('[data-confirm-safe]').click();
      await page.waitForTimeout(300);
      const days = await page.locator('[data-tm-step="2"] button[data-day]').count();
      for (let i = 1; i < Math.min(3, days); i++) await page.locator('[data-tm-step="2"] button[data-day]').nth(i).click();
      await page.locator('[data-tm-submit]').click();
      await page.waitForTimeout(2500);
      assert((await count(page, '[data-tm-few-dates]')) === 0 || !(await page.locator('[data-tm-few-dates]').isVisible()), 'no question with 3 dates');
      const g = await (await b.phone('Vic')).group();
      assert(g.tournament.me && g.tournament.me.dates.length === Math.min(3, days), `Vic signed up with ${g.tournament.me && g.tournament.me.dates.length} dates`);
      await ctx.close();
    });

    await check('B waiting (Change), no partner (Find a partner: open players only, Send ask), Who\'s in with the pair joined', async () => {
      await b.stage('zip115_signup');
      let { page, ctx } = await b.playerPage('Wren');
      assert((await text(page, '[data-pp-waiting]')) === 'Waiting on Parker', 'Waiting on Parker');
      assert((await text(page, '[data-pp-wait]')).includes('Parker hasn’t said yes yet'), 'the waiting card');
      await tapOpen(page, '[data-pp-change]');
      assert((await count(page, 'dialog[open] [data-pp-tile="Parker"][aria-pressed="true"]')) === 1, 'Change shows the pick');
      assert((await count(page, 'dialog[open] [data-tm-backout]')) === 1, 'Drop out is in Change');
      await ctx.close();
      ({ page, ctx } = await b.playerPage('Vic'));
      assert((await text(page, '[data-pp-find]')) === 'Find a partner', 'Find a partner on the card');
      await tapOpen(page, '[data-pp-find]');
      const open = await page.evaluate(() => [...document.querySelectorAll('dialog[open] .pp-tile')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
      assert(JSON.stringify(open) === JSON.stringify(['Christopher Vanderberg Open', 'Reese Open']), `open players only: ${open.join(' | ')}`);
      assert((await text(page, '[data-pp-send]')) === 'Pick a name', 'nothing picked yet');
      await page.locator('[data-pp-tile="Reese"]').click();
      assert((await text(page, '[data-pp-send]')) === 'Send ask to Reese', 'Send ask to Reese');
      await page.locator('[data-pp-send]').click();
      await page.waitForTimeout(1500);
      assert((await text(page, '[data-pp-waiting]')) === 'Waiting on Reese', 'now waiting on Reese');
      await tapOpen(page, '[data-tc-who]');
      const who = await page.evaluate(() => ({
        head: document.querySelector('[data-pp-who] .tc-tw-label').textContent,
        pair: [...document.querySelectorAll('[data-pp-pair] .pp-n')].map((x) => x.textContent),
        pill: (document.querySelector('[data-pp-pill]') || {}).textContent,
      }));
      assert(/1 team, 5 open/i.test(who.head) && who.pair.join() === '1,2' && who.pill === 'Kitchen Crew', `Who's in: ${JSON.stringify(who)}`);
      await ctx.close();
    });

    await check('C tickets open: Parker said yes, Name your team (the pill gets a pencil), Christopher agrees to Quinn', async () => {
      await b.stage('zip115_tickets');
      let { page, ctx } = await b.playerPage('Wren');
      assert((await text(page, '[data-pp-team]')).includes('Parker said yes. You’re a team.'), 'the team card');
      assert((await text(page, '[data-tc-format-name]')) === 'Pick your partner · with Parker', 'with Parker');
      await tapOpen(page, '[data-pp-name]');
      assert((await text(page, 'dialog[open] .pp-name-label')).toLowerCase() === 'wren + parker', 'the two names over the box');
      await page.locator('[data-pp-name-input]').fill('Net Ninjas');
      await page.locator('[data-pp-name-save]').click();
      await page.waitForTimeout(1500);
      await tapOpen(page, '[data-tc-who]');
      assert((await text(page, '[data-pp-pill-edit]')) === 'Net Ninjas', 'my pill with the pencil');
      await ctx.close();
      ({ page, ctx } = await b.playerPage('Christopher Vanderberg'));
      assert((await text(page, '[data-pp-ask]')).includes('Quinn picked you as a partner'), 'Quinn’s ask');
      await page.locator('[data-pp-agree]').click();
      await page.waitForTimeout(1500);
      assert((await text(page, '[data-pp-team]')).includes('You and Quinn are a team.'), 'a team now');
      await ctx.close();
    });

    await check('D the organizer: Pairs, Text group, the pill, the Pairs list, Approve, Pair with someone else, Lock teams, game day', async () => {
      await b.stage('zip115_tickets');
      let { page, ctx } = await b.adminHome();
      await page.locator('[data-tm-home-toggle]').first().click();
      await page.waitForTimeout(400);
      assert((await text(page, '[data-pr-open]')).replace('Pairs ', '') === '4 pairs · 2 waiting · 1 looking', `Pairs line: ${await text(page, '[data-pr-open]')}`);
      assert(/^sms:/.test(await page.locator('[data-pr-textgroup]').getAttribute('href')), 'Text group opens Messages');
      assert((await text(page, '[data-tm-stage]')) === '2 waiting', 'the pill');
      await tapOpen(page, '[data-pr-open]');
      await page.locator('[data-pr-row]').first().waitFor();
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-pr-row]')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
      assert(rows[0].startsWith('Zoe + Rowan 3.4 + 3.2 = 6.6') && rows.some((r) => r.includes('Pending approval')) && rows.some((r) => r.includes('Christopher not yet')) && rows[rows.length - 1].includes('Looking'), `rows: ${rows.join(' | ')}`);
      await page.locator('[data-pr-status="pending"]').click();
      await page.locator('[data-pr-approve]').click();
      await page.waitForTimeout(1500);
      assert((await page.locator('[data-pr-status="pending"]').count()) === 0, 'approved');
      await page.locator('[data-pr-status="asked"]').click();
      const lead = await text(page, '.pr-lead');
      assert(/quinn picked christopher/i.test(lead), `lead ${lead}`);
      const lit = await text(page, '.pr-lit');
      assert(lit.includes('Quinn + Christopher'), `this team lit: ${lit}`);
      await page.locator('[data-pr-else]').click();
      await page.locator('[data-pr-open-player]').first().click();
      assert((await count(page, '[data-pr-ranked] .pr-lit')) === 1, 'where they would rank');
      await page.locator('[data-pr-pair-go]').click();
      await page.waitForTimeout(1500);
      await ctx.close();
      await b.stage('zip115_gameday');
      ({ page, ctx } = await b.adminHome());
      await page.locator('[data-tm-home-toggle]').first().click();
      await page.waitForTimeout(400);
      assert(/^Teams Lock before/.test(await text(page, '[data-tm87-teams]')), `Teams: ${await text(page, '[data-tm87-teams]')}`);
      assert((await text(page, '[data-pr-courts]')) === 'Courts 15 and 16', 'Courts');
      await page.locator('[data-pr-lock-prompt] [data-pr-lock]').click();
      await page.waitForTimeout(2000);
      assert((await count(page, '[data-tm-published]')) === 1, 'teams locked (published)');
      assert((await count(page, '[data-tm88-start]')) === 1, 'Start now');
      await ctx.close();
    });

    await check('E the night: the zip 112 look on every stage, Rematch, the semifinals, Final, 3rd place, a break, 8 teams in pools, done', async () => {
      const rowsOf = (page) => page.evaluate(() => [...document.querySelectorAll('[data-tc-day-games] .tc-gd-rows > li')].map((li) => ({ text: li.innerText.replace(/\s+/g, ' ').trim(), state: li.dataset.state || '', brk: li.classList.contains('tc-gd-brk'), po: li.classList.contains('tc-gd-po') })));
      const cases = [
        // Zip 118 (16 minute rounds): 3 hours fits two repeat rounds (Rounds 4 and 5) before the semifinals.
        ['zip115_before', 'Vic', (r) => r.slice(0, 5).map((x) => x.text.split(' ').slice(0, 2).join(' ')).join() === 'Round 1,Round 2,Round 3,Round 4,Round 5' && r[3].text.includes('(rematch)') && r[4].text.includes('(rematch)') && r[5].po],
        ['zip115_round2', 'Vic', (r, hero) => hero === 'Round 2 of 7' && r.filter((x) => x.state === 'next').length === 1],
        ['zip115_rematch', 'Vic', (r, hero, next) => hero === 'Round 4 of 7' && /rematch/i.test(next)],
        ['zip115_semis', 'Parker', (r, hero) => hero === 'Semifinal'],
        ['zip115_final', 'Vic', (r, hero) => hero === 'Final'],
        ['zip115_final', 'Rowan', (r, hero) => hero === '3rd place'],
        ['zip115_break', 'Wren', (r, hero, next) => /your break/i.test(next) && r.some((x) => x.brk && x.state === 'next')],
        ['zip115_pools8', 'Vic', (r, hero) => /^Round 2 of 8$/.test(hero) && r.some((x) => x.brk)],
        ['zip115_done', 'Vic', (r, hero) => hero === 'Done'],
      ];
      for (const [stage, who, ok] of cases) {
        await b.stage(stage);
        const { page, ctx, errors } = await b.playerPage(who);
        const r = await rowsOf(page);
        // The header's own words (CSS draws it in capitals).
        const hero = flat((await page.locator('[data-tc-day-progress]').first().textContent().catch(() => '')) || '');
        const next = await text(page, '[data-tc-day-next], [data-tc-break]');
        assert(ok(r, hero, next), `${stage} as ${who}: HERO ${hero} NEXT ${next} ROWS ${JSON.stringify(r.map((x) => x.text))}`);
        await b.noWider(page, `${stage} as ${who}`);
        assert(!errors.length, errors.join('; '));
        await page.screenshot({ path: path.join(SHOTS, `night-${stage}-${who}.png`), fullPage: true });
        await ctx.close();
      }
    });

    await check('F layout sweep: player and organizer screens at every width, scheme and text size', async () => {
      await b.stage('zip115_signup');
      await sweep(b, 'p-ask', null, { who: 'Quinn' });
      await sweep(b, 'p-step2', async (page) => {
        await tapOpen(page, '[data-tc-signup]');
        await page.locator('dialog[open] .tm-level').nth(3).click();
        await page.locator('[data-tm-step="1"] [data-tm-next]').click();
        await page.waitForTimeout(700);
      }, { who: 'Quinn' });
      await sweep(b, 'p-wait', null, { who: 'Wren' });
      await sweep(b, 'p-find', async (page) => tapOpen(page, '[data-pp-find]'), { who: 'Vic' });
      await b.stage('zip115_tickets');
      await sweep(b, 'p-team', null, { who: 'Wren' });
      await sweep(b, 'p-who', async (page) => tapOpen(page, '[data-tc-who]'), { who: 'Wren' });
      await sweep(b, 'a-card', async (page) => {
        await page.locator('[data-tm-home-toggle]').first().click();
        await page.waitForTimeout(300);
      }, { admin: true });
      await sweep(b, 'a-pairs', async (page) => {
        await page.locator('[data-tm-home-toggle]').first().click();
        await tapOpen(page, '[data-pr-open]');
        await page.locator('[data-pr-row]').first().waitFor();
      }, { admin: true });
      await sweep(b, 'a-pair', async (page) => {
        await page.locator('[data-tm-home-toggle]').first().click();
        await tapOpen(page, '[data-pr-open]');
        await page.locator('[data-pr-status="asked"]').click();
        await page.waitForTimeout(300);
      }, { admin: true });
    });

    // Alex after testing (round 2): the waiting card is as tall as every ticket card, Change a gray button beside Who's in, ONE row, the name
    // the only thing that may end in "…".
    await check('G waiting on someone: one row (Waiting on Parker, Who\'s in, Change as a button), the card exactly as tall as a normal one', async () => {
      await b.stage('zip115_signup');
      const facts = (page) =>
        page.evaluate(() => {
          const c = document.querySelector('section.tc');
          const bar = c.querySelector('[data-tc-bar]');
          const kids = [...bar.children].map((k) => {
            const r = k.getBoundingClientRect();
            return { text: k.innerText.replace(/\s+/g, ' ').trim(), mid: Math.round(r.top + r.height / 2), right: r.right, gray: k.classList.contains('tc-gray') };
          });
          const lead = c.querySelector('.pp-wait-lead');
          const name = c.querySelector('.pp-wait-name');
          const words = c.querySelector('[data-pp-waiting]');
          const wr = words ? words.getBoundingClientRect() : null;
          const lr = lead ? lead.getBoundingClientRect() : null;
          return {
            h: Math.round(c.getBoundingClientRect().height),
            kids,
            barRight: bar.getBoundingClientRect().right,
            // "Waiting on" is either whole or left out (the short label), never cut; it never starts left of its own box.
            leadCut: lead && lr.width > 0 ? lead.scrollWidth > lead.clientWidth + 1 || lr.left < wr.left - 0.5 : false,
            // The name always keeps at least a few letters.
            nameW: name ? name.getBoundingClientRect().width : 0,
            label: words ? words.getAttribute('aria-label') : '',
          };
        });
      for (const width of [320, 375, 390, 420, 440])
        for (const scheme of ['light', 'dark']) {
          const w = await b.playerPage('Wren', { width, scheme, height: 900 });
          const r = await b.playerPage('Rowan', { width, scheme, height: 900 });
          for (const size of ['100%', '125%', '150%']) {
            for (const p of [w, r]) await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await w.page.waitForTimeout(150);
            const a = await facts(w.page);
            const n = await facts(r.page);
            const where = `${width} ${scheme} ${size}`;
            assert(a.kids.length === 3 && /Parker$/.test(a.kids[0].text) && a.kids[1].text === 'Who’s in' && a.kids[2].text === 'Change', `${where}: ${JSON.stringify(a.kids.map((k) => k.text))}`);
            assert(a.kids[1].gray && a.kids[2].gray, `${where}: Who's in and Change are the same gray buttons`);
            assert(new Set(a.kids.map((k) => k.mid)).size === 1, `${where}: one row ${JSON.stringify(a.kids.map((k) => k.mid))}`);
            assert(a.kids.every((k) => k.right <= a.barRight + 0.5), `${where}: nothing past the card's edge`);
            assert(!a.leadCut, `${where}: "Waiting on" is never cut (only the name may end in …)`);
            assert(a.nameW >= 40, `${where}: the name keeps a few letters (${Math.round(a.nameW)} px)`);
            assert(a.label === 'Waiting on Parker', `${where}: screen readers hear ${a.label}`);
            assert(a.h === n.h, `${where}: the waiting card is ${a.h} px, a normal ticket card ${n.h} px`);
            await b.noWider(w.page, where);
          }
          assert(!w.errors.length, w.errors.join('; '));
          await w.ctx.close();
          await r.ctx.close();
        }
      // Tickets open: Quinn paid (locked in) and waiting on Christopher: as tall as Wren's Locked in card.
      const made = await b.stage('zip115_tickets');
      const quinn = await b.phone('Quinn');
      await b.call('POST', `/api/admin/tournament/${made.id}/ticket`, { playerId: quinn.id, action: 'mark_paid' });
      for (const width of [320, 390, 440])
        for (const size of ['100%', '150%']) {
          const q = await b.playerPage('Quinn', { width, height: 900 });
          const w = await b.playerPage('Wren', { width, height: 900 });
          for (const p of [q, w]) await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
          await q.page.waitForTimeout(150);
          const a = await facts(q.page);
          const n = await facts(w.page);
          assert(a.kids.length === 3 && /Christopher$/.test(a.kids[0].text) && a.kids[2].text === 'Change', `tickets ${width} ${size}: ${JSON.stringify(a.kids.map((k) => k.text))}`);
          assert(new Set(a.kids.map((k) => k.mid)).size === 1, `tickets ${width} ${size}: one row`);
          // (Wren's Locked in card may itself take two lines at 320 px and big text (Zip 92); the waiting card never does: then it is shorter.)
          const nRows = new Set(n.kids.map((k) => k.mid)).size;
          assert(nRows === 1 ? a.h === n.h : a.h < n.h, `tickets ${width} ${size}: the waiting card is ${a.h} px, Wren's Locked in card ${n.h} px (${nRows} rows)`);
          await q.ctx.close();
          await w.ctx.close();
        }
      await b.stage('zip115_signup');
      // Change opens the partner sheet; its Edit my dates opens Edit and it stays open (each sheet closes only itself).
      const { page, ctx } = await b.playerPage('Wren');
      await tapOpen(page, '[data-pp-change]');
      await page.locator('[data-pp-edit-dates]').click();
      await page.waitForTimeout(900);
      assert((await count(page, 'dialog[open] [data-tm-save]')) === 1, 'Edit my dates opened and stayed open');
      await ctx.close();
    });

    // Alex after testing (round 2): "Tickets and levels" on the Pairs / Lock teams sheet flashed and closed. Each sheet now clears only itself.
    await check('H Tickets and levels opens the Players screen and it stays open (Lock teams sheet, the Pairs sheet); Players in the other styles too', async () => {
      const playersOpen = async (page) => {
        await page.waitForTimeout(1200);
        const titles = await page.evaluate(() => [...document.querySelectorAll('dialog[open] .sheet-head h2')].map((h) => h.textContent.trim()));
        return titles.includes('Players') && (await count(page, 'dialog.tm-page[open]')) === 1;
      };
      for (const [stage, how] of [
        ['zip115_gameday', 'Teams'],
        ['zip115_tickets', 'Pairs'],
      ]) {
        await b.stage(stage);
        const { page, ctx, errors } = await b.adminHome();
        await page.locator('[data-tm-home-toggle]').first().click();
        await page.waitForTimeout(300);
        await tapOpen(page, how === 'Teams' ? '[data-tm87-teams]' : '[data-pr-open]');
        await page.locator('[data-pr-players]').waitFor({ timeout: 10000 });
        if (how === 'Teams') assert((await count(page, '[data-pr-lock]')) >= 1, 'the Lock teams sheet');
        await page.locator('[data-pr-players]').click();
        assert(await playersOpen(page), `${stage}: Tickets and levels did not stay open`);
        assert((await count(page, '[data-pr-list]')) === 0, `${stage}: the Pairs sheet closed behind it`);
        assert(!errors.length, errors.join('; '));
        await ctx.close();
      }
      // Locked doubles and Americano have no Pairs sheet: their Players button opens the same screen, and it stays open.
      for (const stage of ['tickets_open', 'am_before']) {
        await b.stage(stage);
        const { page, ctx } = await b.adminHome();
        await page.locator('[data-tm-home-toggle]').first().click();
        await page.waitForTimeout(300);
        assert((await count(page, '[data-pr-players], [data-pr-open]')) === 0, `${stage}: no Pairs or Tickets and levels`);
        const players = page.locator('[data-tm-tickets], [data-tm-open-edit]').first();
        await players.click();
        assert(await playersOpen(page), `${stage}: Players did not stay open`);
        await ctx.close();
      }
    });

    await check('I Who\'s in > the pencil opens Name your team and it stays open (a sheet opening another)', async () => {
      await b.stage('zip115_signup');
      const { page, ctx } = await b.playerPage('Rowan');
      await tapOpen(page, '[data-tc-who]');
      await page.locator('[data-pp-pill-edit]').click();
      await page.waitForTimeout(900);
      assert((await count(page, 'dialog[open] [data-pp-name-sheet]')) === 1, 'Name your team opened and stayed open');
      await ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
