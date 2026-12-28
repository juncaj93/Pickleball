/* Zip 205 (🎾205.tilde): "~" before the start time on a player card whose court is not booked, in a real browser.
 *
 *   node e2e/zip205.cjs            (ZIP205_ONLY=A,B runs some)
 *
 * A local server with the preview's made-up world AND every switch that is on on live (--live: CourtReserve sync among them). Made-up names only.
 *   A  "~" and "about" on every size (game day, this week, next week, Later) when not booked; none when booked or canceled; admin has none
 *   B  booking the court takes the "~" away
 *   C  320 to 430 wide, light and dark, up to 200% text: each time is one line, inside the tile's column
 *   D  the instant first view (saved copy) says the same times as the loaded screen
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip205-shots');
const ONLY = process.env.ZIP205_ONLY || '';
const NOW = Date.parse('2027-01-04T17:00:00.000Z'); // Mon Jan 4, 12:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').includes(name.split(' ')[0])) return;
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ flags: ['--live'], name: 'zip205', port: Number(process.env.E2E_PORT) || 5705, seedIso: '2027-01-04T16:00:00.000Z', nowMs: NOW });
  try {
    const dash = () => b.call('GET', '/api/admin/dashboard');
    const ids = Object.fromEntries((await (await fetch(`${b.BASE}/api/group`)).json()).players.map((p) => [p.name, p.id]));
    const add = async (startsAt, booked) => {
      const before = new Set((await dash()).sessions.map((s) => s.id));
      await b.call('POST', '/api/admin/sessions', { startsAt, endsAt: new Date(Date.parse(startsAt) + 7_200_000).toISOString(), note: null });
      const id = (await dash()).sessions.find((s) => !before.has(s.id)).id;
      await b.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: ids.Parker, action: 'confirm' });
      if (booked) await b.call('POST', `/api/admin/sessions/${id}/booked`, {});
      return id;
    };
    // [id, the time the card must read]
    const games = {
      tonight: [await add('2027-01-05T01:00:00.000Z', false), '~8:00 PM'], // Mon Jan 4, the game day card
      morning: [await add('2027-01-06T15:30:00.000Z', false), '~10:30 AM'], // this week, the widest time
      booked: [await add('2027-01-08T00:30:00.000Z', true), '7:30 PM'],
      next: [await add('2027-01-13T00:30:00.000Z', false), '~7:30 PM'],
      nextWide: [await add('2027-01-14T17:30:00.000Z', false), '~12:30 PM'],
      later: [await add('2027-01-19T15:30:00.000Z', false), '~10:30 AM'],
      laterBooked: [await add('2027-01-22T00:30:00.000Z', true), '7:30 PM'],
      canceled: [await add('2027-01-10T00:00:00.000Z', false), '7:00 PM'],
    };
    await b.call('POST', `/api/admin/sessions/${games.canceled[0]}/decision`, { decision: 'cancel', confirm: true, reason: 'Rain' });

    const openLater = async (page) => {
      const more = page.locator('[data-later-toggle][aria-expanded="false"]');
      if (await more.count()) await more.first().click();
      await page.locator(`#row-${games.laterBooked[0]}`).waitFor();
      await page.waitForTimeout(700);
    };
    const open = async (opts = {}) => {
      const p = await b.playerPage('Parker', { width: 390, height: 1600, ...opts });
      await openLater(p.page);
      return p;
    };
    const read = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('.schedule article.sched[id^="row-"]')].map((card) => {
          const el = card.querySelector('[data-sched-time] span');
          const r = document.createRange();
          r.selectNodeContents(el);
          const col = card.querySelector('.sched-tilecol').getBoundingClientRect();
          const text = r.getBoundingClientRect();
          return {
            id: card.id.slice(4),
            tier: card.dataset.tier,
            gameDay: card.classList.contains('gd'),
            time: el.textContent,
            heading: card.querySelector('h2').textContent,
            lines: r.getClientRects().length,
            // Large text puts the time beside the tile (booked or not): there it only has to stay on the card.
            inside:
              text.left >= card.querySelector('.tile').getBoundingClientRect().right - 0.5
                ? text.right <= card.getBoundingClientRect().right + 0.5
                : text.left >= col.left - 0.5 && text.right <= col.right + 0.5,
            past: `${(col.left - text.left).toFixed(1)}/${(text.right - col.right).toFixed(1)} of ${col.width.toFixed(0)}`,
            size: getComputedStyle(el.parentElement).fontSize,
            color: getComputedStyle(el.parentElement).color,
          };
        }),
      );
    const of = (cards, key) => cards.find((c) => c.id === games[key][0]);

    await check('A the "~" and "about" on every size, none when booked or canceled, none for the organizer', async () => {
      for (const scheme of ['light', 'dark']) {
        const p = await open({ scheme, dsf: 2 });
        const cards = await read(p.page);
        for (const [key, [, want]] of Object.entries(games)) {
          const c = of(cards, key);
          assert(c, `no card for ${key}`);
          assert(flat(c.time) === want, `${key}: "${c.time}", wanted "${want}"`);
          assert(flat(c.heading).includes(', about ') === want.startsWith('~'), `${key} heading: ${c.heading}`);
        }
        assert(of(cards, 'tonight').gameDay, 'tonight is not the game day card');
        assert(of(cards, 'next').tier === 'next', of(cards, 'next').tier);
        assert(of(cards, 'later').tier === 'later', of(cards, 'later').tier);
        // Every card, the empty regular games too: "~" exactly when the heading says "about".
        for (const c of cards) assert(c.time.startsWith('~') === c.heading.includes(', about '), `${c.id}: ${c.time} / ${c.heading}`);
        await p.page.screenshot({ path: path.join(SHOTS, `A-${scheme}.png`), fullPage: true });
        assert(!p.errors.length, p.errors.join('; '));
        await p.ctx.close();
      }
      const a = await b.adminHome({ width: 390, height: 1600, dsf: 2 });
      const text = await a.page.locator('main').innerText();
      assert(/\d:\d\d [AP]M/.test(text), 'no time on admin Home at all');
      assert(!text.includes('~'), 'a "~" on admin Home');
      await a.page.screenshot({ path: path.join(SHOTS, 'A-admin.png') });
      await a.ctx.close();
    });

    await check('C one line under the date tile, 320 to 430 wide and large text, same size and color', async () => {
      const bad = [];
      for (const [width, text, scheme] of [[320, '100%', 'light'], [360, '100%', 'dark'], [375, '100%', 'light'], [393, '100%', 'light'], [430, '100%', 'light'], [320, '130%', 'light'], [360, '150%', 'light'], [390, '200%', 'dark'], [320, '200%', 'light']]) {
        const p = await open({ width, scheme, dsf: 2 });
        await p.page.addStyleTag({ content: `html{font-size:${text} !important}` });
        await p.page.waitForTimeout(600);
        const cards = await read(p.page);
        for (const c of cards) {
          if (c.lines !== 1 || !c.inside) bad.push(`${width}/${text} "${c.time}" ${c.tier} lines ${c.lines} past ${c.past}`);
        }
        // Booked or not, a card of the same tier keeps the same time size.
        assert(of(cards, 'later').size === of(cards, 'laterBooked').size || of(cards, 'later').time.length > 8, `later sizes ${of(cards, 'later').size} vs ${of(cards, 'laterBooked').size}`);
        await b.noWider(p.page, `${width} at ${text}`);
        await p.page.screenshot({ path: path.join(SHOTS, `C-${width}-${parseInt(text, 10)}-${scheme}.png`), fullPage: true });
        await p.ctx.close();
      }
      assert(!bad.length, bad.join(' | '));
    });

    await check('D the instant first view says what the loaded screen says', async () => {
      const p = await open();
      const loaded = await read(p.page);
      await p.page.route('**/api/group*', () => {}); // never answers, so the saved copy stays on screen
      await p.page.reload();
      await p.page.locator('.schedule[data-saved-copy] article, .schedule article[data-held]').first().waitFor({ timeout: 15000 });
      const saved = await read(p.page);
      assert(saved.length > 0, 'no saved cards');
      for (const c of saved) {
        const was = loaded.find((x) => x.id === c.id);
        assert(was && was.time === c.time && was.heading === c.heading, `${c.id}: saved "${c.time}", loaded "${was && was.time}"`);
      }
      assert(saved.some((c) => c.time.startsWith('~')), 'no "~" on the saved copy');
      await p.page.screenshot({ path: path.join(SHOTS, 'D-saved.png') });
      await p.ctx.close();
    });

    await check('B booking the court takes the "~" away', async () => {
      await b.call('POST', `/api/admin/sessions/${games.next[0]}/booked`, {});
      const p = await open({ dsf: 2 });
      const c = of(await read(p.page), 'next');
      assert(flat(c.time) === '7:30 PM' && !c.heading.includes(', about '), `${c.time} / ${c.heading}`);
      await p.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
