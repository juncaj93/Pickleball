/* Zip 204 (🎾204.deadline): the pay or drop by note on the player's "You're in" card, in a real browser.
 *
 *   node e2e/zip204.cjs            (ZIP204_ONLY=A,B runs some)
 *
 * A local server with the preview's made-up world AND every switch that is on on live (--live: CourtReserve sync among them). Made-up names only.
 *   A  the words on each card, at 3 days, 2 days, the night before and tonight (the server's own answer, no faked data)
 *   B  390, 375, 360 wide, light and dark: beside Pay, inside the card's padding, never taller than the button, card no taller than without it
 *   C  320 wide and 200% text: inside the card's padding and the screen (it may wrap more and the card may grow)
 *   D  paid: beside the Paid pill, card no taller than without it
 *   E  the Drop out popup after the cutoff: a paid player is told the money comes back as credit
 *   F  Settings: "Deadline notes" is the first switch; off, the card has no note
 *   G  View as (the organizer's eye button) shows the player's note, so he can try it on his own phone
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, sleep, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip204-shots');
const ONLY = process.env.ZIP204_ONLY || '';
const NOW = Date.parse('2027-01-04T17:00:00.000Z'); // Mon Jan 4, 12:00 PM Eastern
const AFTER_CUTOFF = Date.parse('2027-01-05T04:00:00.000Z'); // Mon Jan 4, 11:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').includes(name.split(' ')[0])) return;
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ flags: ['--live'], name: 'zip204', port: Number(process.env.E2E_PORT) || 5704, seedIso: '2027-01-04T16:00:00.000Z', nowMs: NOW });
  try {
    const sw = (on) => b.call('PUT', '/api/admin/deadline-notes-switch', { on });
    await sw(true);
    const dash = () => b.call('GET', '/api/admin/dashboard');
    const ids = Object.fromEntries((await (await fetch(`${b.BASE}/api/group`)).json()).players.map((p) => [p.name, p.id]));
    /** A game of our own with these made-up people in (the organizer is in by himself and counts as a seat). */
    const add = async (startsAt, who) => {
      const before = new Set((await dash()).sessions.map((s) => s.id));
      await b.call('POST', '/api/admin/sessions', { startsAt, endsAt: new Date(Date.parse(startsAt) + 7_200_000).toISOString(), note: null });
      const id = (await dash()).sessions.find((s) => !before.has(s.id)).id;
      for (const n of who) await b.call('POST', `/api/admin/sessions/${id}/roster`, { playerId: ids[n], action: 'confirm' });
      return id;
    };
    const day3 = await add('2027-01-08T00:00:00.000Z', ['Parker', 'Quinn']); // Thu Jan 7: 3 days out, 3 in
    const day2 = await add('2027-01-07T00:00:00.000Z', ['Parker', 'Quinn', 'Reese']); // Wed Jan 6: 2 days out, 4 in
    const night = await add('2027-01-06T00:00:00.000Z', ['Parker', 'Quinn', 'Reese']); // Tue Jan 5: the night before, 4 in
    const tonight = await add('2027-01-05T01:00:00.000Z', ['Parker', 'Quinn', 'Reese', 'Rowan']); // tonight, 5 in

    const open = (opts = {}) => b.playerPage('Parker', { width: 390, height: 1400, ...opts });
    /** Each card we made: its height, the note's words and boxes, the button or pill beside it. */
    const cards = (page) =>
      page.evaluate((want) => {
        const box = (e) => (e ? e.getBoundingClientRect().toJSON() : null);
        return Object.fromEntries(
          want.map((id) => {
            const c = document.getElementById(`row-${id}`);
            const note = c.querySelector('[data-deadline-note]');
            const pad = parseFloat(getComputedStyle(c).paddingRight);
            const lead = note?.parentElement.firstElementChild;
            return [id, { card: box(c), pad, note: box(note), lead: box(lead), words: note?.textContent ?? null, lines: note ? note.children.length : 0 }];
          }),
        );
      }, [day3, day2, night, tonight]);
    const inside = (c, width, what) => {
      assert(c.note.right <= c.card.right - c.pad + 0.5, `${what}: the note ends ${c.note.right} past the padding edge ${c.card.right - c.pad}`);
      assert(c.note.right <= width, `${what}: past the screen`);
    };

    await check('A the words, from the real server', async () => {
      const p = await open();
      const c = await cards(p.page);
      const said = (id) => flat(c[id].words ?? '');
      assert(said(day3) === 'Pay by Wed 10:00 PM', said(day3));
      assert(said(day2) === 'Pay or drop by tomorrow night to avoid a charge', said(day2));
      assert(said(night) === 'Pay or drop by 10:00 PM tonight to avoid a charge', said(night));
      assert(said(tonight) === 'Past deadline: please pay', said(tonight));
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    for (const width of [390, 375, 360]) {
      for (const scheme of ['light', 'dark']) {
        await check(`B ${width} ${scheme}: beside Pay, inside the padding, card no taller`, async () => {
          const p = await open({ width, scheme, dsf: 2 });
          const on = await cards(p.page);
          await p.page.screenshot({ path: path.join(SHOTS, `B-${width}-${scheme}.png`) });
          await sw(false);
          await p.page.reload();
          await p.page.locator('.schedule').first().waitFor();
          await p.page.waitForTimeout(900);
          const off = await cards(p.page);
          await sw(true);
          for (const id of [day3, day2, night, tonight]) {
            const c = on[id];
            assert(off[id].note === null, 'a note with the switch off');
            assert(c.note.left >= c.lead.right + 8, `not to the right of the button: ${c.note.left} vs ${c.lead.right}`);
            assert(c.note.height <= c.lead.height + 0.5, `taller than the button: ${c.note.height} vs ${c.lead.height}`);
            assert(Math.abs(c.note.top + c.note.height / 2 - (c.lead.top + c.lead.height / 2)) < 1.5, 'not centered on the button');
            assert(c.card.height <= off[id].card.height + 0.5, `the card grew: ${off[id].card.height} to ${c.card.height}`);
            inside(c, width, `${width} ${flat(c.words)}`);
          }
          await b.noWider(p.page, `${width} ${scheme}`);
          assert(!p.errors.length, p.errors.join('; '));
          await p.ctx.close();
        });
      }
    }

    await check('C 320 wide and 200% text: nothing past the padding or the screen', async () => {
      for (const [width, text] of [[320, '100%'], [390, '150%'], [390, '200%'], [320, '200%']]) {
        const p = await open({ width, dsf: 2 });
        await p.page.addStyleTag({ content: `html{font-size:${text} !important}` });
        await p.page.waitForTimeout(500);
        const c = await cards(p.page);
        for (const id of [day3, day2, night, tonight]) inside(c[id], width, `${width} at ${text}: ${flat(c[id].words)}`);
        await b.noWider(p.page, `${width} at ${text}`);
        await p.page.screenshot({ path: path.join(SHOTS, `C-${width}-${parseInt(text, 10)}.png`), fullPage: true });
        await p.ctx.close();
      }
    });

    await check('D paid: beside the Paid pill, card no taller', async () => {
      for (const id of [day2, night]) await b.call('POST', `/api/admin/sessions/${id}/payment`, { playerId: ids.Parker, paid: true });
      for (const scheme of ['light', 'dark']) {
        const p = await open({ scheme, dsf: 2 });
        const on = await cards(p.page);
        await p.page.screenshot({ path: path.join(SHOTS, `D-${scheme}.png`) });
        await sw(false);
        await p.page.reload();
        await p.page.locator('.schedule').first().waitFor();
        await p.page.waitForTimeout(900);
        const off = await cards(p.page);
        await sw(true);
        assert(flat(on[day2].words) === 'Drop by tomorrow night to avoid a charge', on[day2].words);
        assert(flat(on[night].words) === 'Drop by 10:00 PM tonight to avoid a charge', on[night].words);
        for (const id of [day2, night]) {
          assert(on[id].note.left >= on[id].lead.right + 8, 'not to the right of the pill');
          assert(on[id].card.height <= off[id].card.height + 0.5, `the card grew: ${off[id].card.height} to ${on[id].card.height}`);
          inside(on[id], 390, 'paid');
        }
        await p.ctx.close();
      }
    });

    await check('E the popup: paid and dropping late, the money comes back as credit', async () => {
      await b.setClock(AFTER_CUTOFF);
      // Tomorrow's game is now past its cutoff with 4 in; Parker has paid it.
      const p = await open({ dsf: 2 });
      const card = p.page.locator(`#row-${night}`);
      assert((await card.locator('[data-deadline-note]').count()) === 0, 'a paid note after the cutoff');
      await card.locator('[data-exit]').click();
      const pop = card.locator('[data-exit-pop]');
      await pop.waitFor();
      const words = flat(await pop.innerText());
      assert(words.includes('Your $14 stays on this game unless someone takes your spot. Then it comes back as credit.'), words);
      await p.page.screenshot({ path: path.join(SHOTS, 'E-popup.png') });
      await p.ctx.close();
      await b.setClock(NOW);
    });

    await check('F Settings: Deadline notes is first, and off means no note', async () => {
      const p = await b.adminHome({ width: 390, dsf: 2 });
      await p.page.getByRole('button', { name: /^Settings/ }).or(p.page.getByRole('tab', { name: /^Settings/ })).first().click();
      const sec = p.page.locator('details[data-section="switches"]');
      await sec.locator('summary').first().click();
      const first = sec.locator('[data-row]').first();
      assert((await first.getAttribute('data-row')) === 'deadlineNotesAll', await first.getAttribute('data-row'));
      await first.scrollIntoViewIfNeeded();
      await p.page.screenshot({ path: path.join(SHOTS, 'F-settings.png') });
      const saved = p.page.waitForResponse((r) => r.url().includes('/deadline-notes-switch'));
      await first.locator('[data-deadline-notes-all]').click();
      assert((await saved).status() === 200, 'not saved');
      await sleep(300);
      const player = await open();
      assert((await player.page.locator('[data-deadline-note]').count()) === 0, 'still a note');
      await player.ctx.close();
      await p.ctx.close();
      await sw(true);
    });
    await check('G View as shows the player’s note', async () => {
      const p = await b.adminHome({ width: 390, dsf: 2 });
      await p.page.locator('.mode-btn[data-view-as]').click();
      await p.page.locator('.name-grid button', { hasText: /^Parker$/ }).click();
      await p.page.waitForFunction(() => document.querySelector('.topbar h1')?.textContent === 'Parker', null, { timeout: 20000 });
      await p.page.locator('.schedule article').first().waitFor();
      await p.page.waitForTimeout(900);
      const words = flat(await p.page.locator('.schedule [data-deadline-note]').first().innerText());
      assert(words.length > 0, 'no note in View as');
      await p.page.screenshot({ path: path.join(SHOTS, 'G-view-as.png') });
      await p.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
