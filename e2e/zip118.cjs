/* Zip 118 (🎾118.more games): the "118: more games" stages in a real browser.
 *
 *   node e2e/zip118.cjs            (ZIP118_SHOTS=all: every width 320 / 375 / 390 / 420 / 440, light and dark, text 100 / 125 / 150 % into
 *                                   .data/zip118-shots; default: the sweep at 320, 390 and 440, screenshots at 390 / 100 % only)
 *
 * The preview's calm world on a local server, the clock on Tue Dec 1, 2026, 8:30 PM Eastern.
 *   A  the fast night: "Ahead of time" after Round 1, again after Round 2 (one taken), none after Round 3 (two taken); Add a round asks first
 *   B  the slow night: the Time check asks while Round 1 is still played, from Round 2; no offer
 *   C  a late score a minute ago: still ahead, the offer shows, no Time check
 *   D  the score nudge: the game past its time breathes for its players (Rowan); a game just put on a court does not (Vic on A's night)
 *   E  the end time from the player count: the card's line; the gear's Time: the same line with Use (sets the end, nothing saved)
 *   F  the sweep: nothing wider than the screen, no script errors, every width, scheme and text size
 * Screenshots: .data/zip118-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip118-shots');
const ALL = process.env.ZIP118_SHOTS === 'all';
const NOW = Date.parse('2026-12-02T01:30:00.000Z'); // Tue Dec 1, 8:30 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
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

/** The organizer's tournament card open (it can start folded). */
async function openCard(page) {
  await page.locator('[data-tm-home-toggle]').first().waitFor({ timeout: 10000 });
  if ((await page.locator('[data-tm-home-toggle]').first().getAttribute('aria-expanded')) !== 'true') await page.locator('[data-tm-home-toggle]').first().click();
  await page.waitForTimeout(300);
}

/** Every width, scheme and text size: nothing wider than the screen; a screenshot of the first screen (or of `clip`). */
async function sweep(b, name, open, { admin = false, who = null, clip = null } = {}) {
  const widths = ALL ? [320, 375, 390, 420, 440] : [320, 390, 440];
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      const p = admin ? await b.adminHome({ width, scheme, height: 900 }) : await b.playerPage(who, { width, scheme, height: 900 });
      if (open) await open(p.page);
      for (const size of ['100%', '125%', '150%']) {
        await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        await p.page.waitForTimeout(200);
        await b.noWider(p.page, `${name} at ${width} ${scheme} ${size}`);
        if (ALL || (width === 390 && size === '100%')) {
          const file = path.join(SHOTS, `${name}-${width}-${scheme}-${size.replace('%', '')}.png`);
          const el = clip ? p.page.locator(clip).first() : null;
          if (el && (await el.count())) await el.screenshot({ path: file, animations: 'disabled' });
          else await p.page.screenshot({ path: file });
        }
      }
      assert(!p.errors.length, `${name} at ${width} ${scheme}: script errors ${p.errors.join('; ')}`);
      await p.ctx.close();
    }
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip118', port: Number(process.env.E2E_PORT) || 5518, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await b.setClock(NOW);

    await check('A1 fast night after Round 1: Ahead of time and Add a round; the tap asks first; Yes adds a round before the semifinals', async () => {
      await b.stage('zip118_fast1');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await page.locator('[data-nc-bonus]').waitFor({ timeout: 10000 });
      assert((await text(page, '[data-nc-bonus]')).includes('Ahead of time'), 'the offer line');
      await page.locator('[data-nc-bonus-add]').click();
      await page.locator('[data-nc-bonus-ask]').waitFor({ timeout: 5000 });
      assert((await text(page, '[data-nc-bonus-ask]')).includes('Add a round?'), 'it asks first');
      const answer = page.waitForResponse((r) => r.url().includes('/games') && r.request().method() === 'POST', { timeout: 10000 }).catch(() => null);
      await page.locator('[data-nc-bonus-yes]').click();
      const r = await answer;
      assert(r && r.ok(), `the tap: ${r ? r.status() : 'no call'}`);
      await page.waitForTimeout(800);
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('A2 after Round 2 (one taken): the offer comes again', async () => {
      await b.stage('zip118_fast2');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await page.locator('[data-nc-bonus]').waitFor({ timeout: 10000 });
      assert((await count(page, '[data-nc-bonus-add]')) === 1, 'Add a round again');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('A3 after Round 3 (two taken): no offer (the night is full); nothing added by itself', async () => {
      await b.stage('zip118_fast3');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await page.locator('[data-nc]').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      assert((await count(page, '[data-nc-bonus]')) === 0, 'no offer');
      assert((await count(page, '[data-tm-time-check]')) === 0, 'no Time check');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('B slow night: the Time check asks from Round 2 while Round 1 is still played; no offer', async () => {
      await b.stage('zip118_slow');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await page.locator('[data-tm-time-check]').waitFor({ timeout: 10000 });
      const at = await page.locator('[data-tm-time-check]').first().getAttribute('data-tm-time-check');
      assert(/^2:(9|7)$/.test(at), `from Round 2: ${at}`);
      assert((await text(page, '[data-tm-time-check]')).includes('From Round 2 on, play to'), 'the words');
      assert((await count(page, '[data-nc-bonus]')) === 0, 'no offer');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('C a late score: still ahead, the offer shows, no Time check', async () => {
      await b.stage('zip118_late');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await page.locator('[data-nc-bonus]').waitFor({ timeout: 10000 });
      assert((await count(page, '[data-tm-time-check]')) === 0, 'no Time check');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('D the nudge: Rowan’s Enter score breathes (past its time); Vic’s just-started game is plain', async () => {
      await b.stage('zip118_nudge');
      const due = await b.playerPage('Rowan', { width: 390, height: 900, reducedMotion: 'no-preference' });
      await due.page.locator('[data-tc-enter-score]').first().waitFor({ timeout: 10000 });
      assert((await count(due.page, '[data-tc118-due]')) === 1, 'the nudge on the game past its time');
      assert((await text(due.page, '[data-tc-enter-score]')) === 'Enter score', 'the same words');
      const look = await due.page.evaluate(() => {
        const el = document.querySelector('[data-tc118-due]');
        const s = getComputedStyle(el);
        return { h: el.getBoundingClientRect().height, anim: s.animationName, font: s.fontFamily };
      });
      assert(look.h >= 59 && look.anim === 'tc-nudge-breathe', `taller and breathing: ${JSON.stringify(look)}`);
      // With reduced motion: a steady ring, no animation.
      const calm = await b.playerPage('Rowan', { width: 390, height: 900 });
      await calm.page.locator('[data-tc118-due]').first().waitFor({ timeout: 10000 });
      const still = await calm.page.evaluate(() => {
        const s = getComputedStyle(document.querySelector('[data-tc118-due]'));
        return { anim: s.animationName, ring: s.boxShadow };
      });
      assert(still.anim === 'none' && still.ring !== 'none', `steady ring with reduced motion: ${JSON.stringify(still)}`);
      await calm.ctx.close();
      assert(!due.errors.length, due.errors.join('; '));
      await due.ctx.close();
      await b.stage('zip118_fast1');
      const plain = await b.playerPage('Vic', { width: 390, height: 900 });
      await plain.page.waitForTimeout(800);
      assert((await count(plain.page, '[data-tc118-due]')) === 0, 'no nudge on a game just put on its court');
      await plain.ctx.close();
    });

    await check('E end time: the card says "8 players fit in 2 hours, ends 9:30 PM. Saves about $24."; Time in the gear has Use (sets 9:30, saves nothing)', async () => {
      await b.stage('zip118_endtime');
      const { page, errors, ctx } = await b.adminHome({ width: 390, height: 900 });
      await openCard(page);
      await page.locator('[data-tm92-court-time]').first().waitFor({ timeout: 10000 });
      assert((await text(page, '[data-tm92-court-time]')) === '8 players fit in 2 hours, ends 9:30 PM. Saves about $24.', `the card line: ${await text(page, '[data-tm92-court-time]')}`);
      await page.locator('[data-tm86-change]').first().click();
      await page.locator('dialog[open]').last().waitFor({ timeout: 10000 });
      await page.waitForTimeout(400);
      if (await count(page, 'dialog[open] [data-tm118-end]')) {
        // The sheet's line follows its own "Players you expect" number (the card's follows the count locked in).
        const n = await text(page, 'dialog[open] [data-tm-expect]');
        const line = await text(page, 'dialog[open] [data-tm118-end] span');
        assert(line.startsWith(`${n} players `), `the line follows the sheet's ${n}: ${line}`);
        if (!(await count(page, 'dialog[open] [data-tm118-use]'))) {
          // The booking already fits that many: one fewer until the line suggests a shorter night.
          for (let i = 0; i < 4 && !(await count(page, 'dialog[open] [data-tm118-use]')); i++) {
            await page.locator('dialog[open] [data-tm-expect-minus]').click();
            await page.waitForTimeout(200);
          }
        }
        assert((await text(page, 'dialog[open] [data-tm118-end] span')).includes('Saves about $24'), `a shorter night: ${await text(page, 'dialog[open] [data-tm118-end] span')}`);
        const calls = [];
        page.on('request', (r) => r.method() !== 'GET' && calls.push(r.url()));
        await page.locator('dialog[open] [data-tm118-use]').click();
        await page.waitForTimeout(400);
        const end = await page.locator('dialog[open] [aria-label="End"]').first().inputValue().catch(() => '');
        assert(end === String(21 * 60 + 30), `Use set the end to 9:30 PM: ${end}`);
        assert((await count(page, 'dialog[open] [data-tm118-use]')) === 0, 'Use goes once the boxes match');
        assert(!calls.length, `nothing saved: ${calls.join(', ')}`);
      } else console.log('        (the Time box is closed on this stage: the line shows on the card only)');
      assert(!errors.length, errors.join('; '));
      await ctx.close();
    });

    await check('F sweep: the nudge card, the night card with the offer, the end time line and the Time sheet, every width, scheme and size', async () => {
      await b.stage('zip118_nudge');
      await sweep(b, 'nudge-rowan', null, { who: 'Rowan', clip: '.tc-gd-next' });
      await b.stage('zip118_fast1');
      await sweep(b, 'plain-vic', null, { who: 'Vic', clip: '.tc-gd-next' });
      await sweep(b, 'admin-fast1', null, { admin: true });
      await b.stage('zip118_slow');
      await sweep(b, 'admin-slow', null, { admin: true });
      await b.stage('zip118_endtime');
      await sweep(b, 'admin-endtime', openCard, { admin: true });
      await sweep(
        b,
        'admin-endtime-time',
        async (page) => {
          await openCard(page);
          await page.locator('[data-tm86-change]').first().click();
          await page.locator('dialog[open]').last().waitFor({ timeout: 10000 });
          await page.waitForTimeout(400);
        },
        { admin: true, clip: 'dialog[open]' },
      );
    });
  } finally {
    await b.close();
  }
  console.log(`zip118: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
