/* Zip 200 (🎾200.admin): the holiday tag, "Add someone", Edit and Add game, and "Mark booked", in a real browser.
 *
 *   node e2e/zip200.cjs            (ZIP200_ONLY=A,B runs some)
 *
 * A local server with the preview's made-up world AND every switch that is on on live (--live: CourtReserve sync among them), so Home looks
 * like the real site. Made-up names only.
 *   A  the confirmed holiday is a grey tag on the names line (its own line when the names are long, and on a canceled game)
 *   B  Add someone: closed, opens 4 across, both sorts, add 1 and several, closes after, the full-game words, 17 names on 420 x 912
 *   C  Edit game: no End box and no status control; time, length, court, 2nd court and back are saved; a started game is locked
 *   D  Add game: the same card, saves what was picked
 *   E  Mark booked: in the gear only while the booking is missing, with Undo
 *   F  420, 390, 375 wide, light and dark, 100 and 200% text: nothing cut or past the screen; screenshots in .data/zip200-shots
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, sleep, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip200-shots');
const ONLY = process.env.ZIP200_ONLY || '';
const NOW = Date.parse('2026-12-29T12:00:00.000Z'); // Tue Dec 29, 7:00 AM Eastern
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
  // Live has the Animations switches on (wrangler.toml); the local server reads them from here.
  Object.assign(process.env, { MOTION: 'on', MOTION_ADMIN: 'on', GO_LINKS: 'on' });
  const b = await boot({ flags: ['--live'], name: 'zip200', port: Number(process.env.E2E_PORT) || 5700, seedIso: '2026-12-29T11:00:00.000Z', nowMs: NOW });
  try {
    const dash = () => b.call('GET', '/api/admin/dashboard');
    const find = async (id) => (await dash()).sessions.find((s) => s.id === id);
    /** Three games of our own: one to edit (booking open), one too far out to book, one with a confirmed holiday. */
    const add = async (startsAt, min = 120) => {
      const before = new Set((await dash()).sessions.map((s) => s.id));
      await b.call('POST', '/api/admin/sessions', { startsAt, endsAt: new Date(Date.parse(startsAt) + min * 60_000).toISOString(), note: null });
      return (await dash()).sessions.find((s) => !before.has(s.id)).id;
    };
    assert((await dash()).courtReserve !== undefined, 'CourtReserve sync is on, as on live');
    const near = await add('2027-01-04T23:00:00.000Z'); // Mon Jan 4, 6 PM
    const far = await add('2027-02-08T23:00:00.000Z');

    /** Home, the game `id` open. `patch(d)` changes the dashboard in this browser only. */
    async function home(id, { patch, ...opts } = {}) {
      const p = await b.newPage({ width: 420, height: 912, organizer: true, ...opts });
      if (patch)
        await p.page.route('**/api/admin/dashboard*', async (r) => {
          const res = await r.fetch();
          const d = await res.json();
          patch(d);
          await r.fulfill({ response: res, json: d });
        });
      await p.page.goto(`${b.BASE}/admin`);
      await p.page.locator('.hw-week').first().waitFor({ timeout: 30_000 });
      const all = p.page.getByRole('button', { name: /^Show all/ });
      if (await all.count()) await all.first().click();
      if (id) {
        if (await p.page.locator(`#session-${id}.hv2-short`).count()) await p.page.locator(`#session-${id} .hw-time`).click();
        await p.page.locator(`article#session-${id}`).waitFor();
      }
      await p.page.waitForTimeout(300);
      return p;
    }
    const gear = (p, id) => p.page.locator(`#session-${id} .hw-gear button`).first().click();
    const dlg = (p) => p.page.locator('dialog[open]');
    const openEdit = async (p, id) => {
      await gear(p, id);
      await p.page.getByRole('menuitem', { name: 'Edit game' }).click();
      await dlg(p).locator('[data-bh-form="edit"]').waitFor();
    };
    const openPlayers = async (p, id) => {
      await p.page.locator(`#session-${id} [data-paid-cell]`).click();
      await dlg(p).locator('[data-players-sheet]').waitFor();
    };

    await check('A the holiday tag', async () => {
      const set = (names, canceled) => (d) => {
        const s = d.sessions.find((x) => x.id === near);
        Object.assign(s, { holiday: 'New Year’s Eve', holidayHoursOk: true });
        s.roster = names.map((name, i) => ({ playerId: `n${i}`, name, status: 'confirmed', isOrganizer: false, paymentStatus: 'unpaid', owesCents: 1400, phone: null, guests: [] }));
        s.confirmedCount = s.payableCount = names.length;
        if (canceled) {
          s.status = 'canceled';
          s.state.flags.canceled = true;
        }
      };
      const measure = (p) =>
        p.page.evaluate((id) => {
          const r = document.getElementById(`session-${id}`);
          const tag = r.querySelector('.hw-tag');
          const names = r.querySelector('.hw-names > :not(.hw-tag)');
          const box = r.querySelector('.hw-names').getBoundingClientRect();
          const t = tag.getBoundingClientRect();
          const st = getComputedStyle(tag);
          return { text: tag.textContent, weight: st.fontWeight, bg: st.backgroundColor, sameLine: !!names && t.top < names.getBoundingClientRect().bottom - 4, right: Math.round(box.right - t.right), height: Math.round(box.height), old: r.querySelectorAll('.r2-holiday-done').length };
        }, near);
      let p = await home(near, { patch: set(['Vic'], false) });
      let m = await measure(p);
      assert(m.text === 'New Year’s Eve, venue hours confirmed' && m.weight === '400' && m.bg === 'rgba(0, 0, 0, 0)' && m.sameLine && m.right === 0 && m.height <= 22 && m.old === 0, JSON.stringify(m));
      await p.page.screenshot({ path: path.join(SHOTS, 'tag.png') });
      await p.ctx.close();
      p = await home(near, { patch: set(['Christopher Vanderberg', 'Rowan', 'Quinn', 'Wren', 'Reese'], false), width: 375 });
      m = await measure(p);
      assert(!m.sameLine && m.right === 0, `long names: ${JSON.stringify(m)}`);
      await p.ctx.close();
      p = await home(near, { patch: set(['Vic'], true) });
      m = await measure(p);
      assert(!m.sameLine && m.right === 0, `canceled: ${JSON.stringify(m)}`);
      await p.ctx.close();
    });

    await check('G Zip 203: the note sits left of the tag when the tag does not fit beside the names', async () => {
      const LONG = ['Christopher Vanderberg', 'Rowan', 'Quinn', 'Wren'];
      const set = (names, note) => (d) => {
        const s = d.sessions.find((x) => x.id === near);
        Object.assign(s, { holiday: 'New Year’s Eve', holidayHoursOk: true, note });
        s.roster = names.map((name, i) => ({ playerId: `n${i}`, name, status: 'confirmed', isOrganizer: false, paymentStatus: 'unpaid', owesCents: 1400, phone: null, guests: [] }));
        s.confirmedCount = s.payableCount = names.length;
      };
      const measure = (p) =>
        p.page.evaluate((id) => {
          const r = document.getElementById(`session-${id}`);
          const box = (e) => e.getBoundingClientRect();
          const tag = r.querySelector('.hw-tag');
          const note = r.querySelector('[data-game-note]');
          const who = box(r.querySelector('[data-hw-who]'));
          const t = box(tag);
          const n = box(note);
          const range = document.createRange();
          range.selectNodeContents(tag.firstChild);
          const word = document.createRange();
          word.selectNodeContents(note.firstChild);
          return {
            notes: r.querySelectorAll('[data-game-note]').length,
            tagBelowNames: t.top >= who.bottom - 4,
            noteBelowNames: n.top >= who.bottom - 4,
            left: n.right <= t.left + 0.5 && n.top < t.bottom && t.top < n.bottom,
            textOff: Math.abs(range.getClientRects()[0].bottom - word.getClientRects()[0].bottom),
            tagHeight: Math.round(t.height),
            noteHeight: Math.round(n.height),
            past: document.documentElement.scrollWidth - window.innerWidth,
            // The time's own words never run under the court, money or gear buttons.
            covered: (() => {
              const time = document.createRange();
              time.selectNodeContents(r.querySelector('[data-card-time]'));
              const a = time.getBoundingClientRect();
              return [...r.querySelectorAll('.hw-btns > *')].some((e) => box(e).left < a.right - 0.5 && box(e).right > a.left && box(e).top < a.bottom - 2 && box(e).bottom > a.top + 2);
            })(),
          };
        }, near);
      for (const width of [420, 390, 375])
        for (const scheme of ['light', 'dark'])
          for (const scale of [1, 2]) {
            for (const [kind, names, note] of [['beside', LONG, 'NYE'], ['wraps', LONG, 'NYE, bring extra balls and a warm jacket'], ['fits', ['Vic'], 'NYE']]) {
              const p = await home(near, { patch: set(names, note), width });
              await p.page.emulateMedia({ colorScheme: scheme });
              if (scale === 2) await p.page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
              await p.page.waitForTimeout(400);
              const m = await measure(p);
              const at = `${kind} ${width} ${scheme} ${scale}x: ${JSON.stringify(m)}`;
              assert(m.notes === 1 && m.past <= 0 && !m.covered, at);
              if (scale === 1 && kind !== 'fits') assert(m.left && m.tagBelowNames && m.textOff <= 2 && m.tagHeight <= 22, at);
              if (scale === 1 && kind === 'wraps') assert(m.noteHeight > 25, at);
              if (scale === 1 && kind === 'fits') assert(!m.tagBelowNames && m.noteBelowNames, at);
              await p.page.locator(`#session-${near}`).screenshot({ path: path.join(SHOTS, `203-${kind}-${width}-${scheme}-${scale}x.png`) });
              await p.ctx.close();
            }
          }
    });

    await check('B Add someone', async () => {
      let p = await home(near);
      await openPlayers(p, near);
      const bar = dlg(p).locator('[data-ps-add-bar]');
      assert((await bar.getAttribute('aria-expanded')) === 'false' && (await dlg(p).locator('[data-ps-chip]').count()) === 0 && (await dlg(p).locator('[data-ps-sort]').count()) === 0, 'closed at first');
      await bar.click();
      const names = () => dlg(p).locator('[data-ps-chip]').evaluateAll((l) => l.map((e) => e.getAttribute('data-ps-chip')));
      const d = await dash();
      const played = new Map(d.players.map((x) => [x.name, x.played]));
      const shown = await names();
      const most = [...shown].sort((x, y) => played.get(y) - played.get(x) || x.localeCompare(y));
      assert(shown.length > 4 && JSON.stringify(shown) === JSON.stringify(most), `most games: ${shown}`);
      await dlg(p).locator('[data-ps-sort]').click();
      assert(JSON.stringify(await names()) === JSON.stringify([...shown].sort((x, y) => x.localeCompare(y))), `A to Z: ${await names()}`);
      await dlg(p).locator('[data-ps-sort]').click();
      assert((await dlg(p).locator('[data-ps-sort]').getAttribute('data-ps-sort')) === 'games', 'the sort button did not flip back');
      assert(JSON.stringify(await names()) === JSON.stringify(most), `back to most games: ${await names()} want ${most}`);
      await p.page.screenshot({ path: path.join(SHOTS, 'add-open.png') });
      // One player, then two.
      for (const count of [1, 2]) {
        if ((await bar.getAttribute('aria-expanded')) === 'false') await bar.click();
        const before = (await find(near)).confirmedCount;
        const pick = (await names()).slice(0, count);
        for (const n of pick) await dlg(p).locator(`[data-ps-chip="${n}"]`).click();
        const btn = dlg(p).locator('[data-ps-add-btn]');
        assert((await btn.innerText()) === (count === 1 ? `Add ${pick[0]}` : 'Add 2 players'), await btn.innerText());
        await btn.click();
        assert((await bar.getAttribute('aria-expanded')) === 'false', 'closes after adding');
        await p.page.getByRole('button', { name: 'Undo' }).first().waitFor();
        await sleep(7000);
        assert((await find(near)).confirmedCount === before + count, `saved ${count}: ${(await find(near)).confirmedCount} from ${before}`);
      }
      // Closed again the next time the sheet opens.
      await bar.click();
      await p.page.keyboard.press('Escape');
      await dlg(p).waitFor({ state: 'detached' });
      await openPlayers(p, near);
      assert((await bar.getAttribute('aria-expanded')) === 'false', 'closed on reopen');
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();

      // 17 names on 420 x 912, a long one among them.
      const long = 'Christopher Vanderberg';
      const many = (full) => (d) => {
        const base = d.players[0];
        const extra = Array.from({ length: 17 }, (_, i) => ({ ...base, id: `x${i}`, name: i === 0 ? long : `Name${i}`, isActive: true, adminHidden: false, played: 100 - i }));
        d.players = extra;
        const s = d.sessions.find((x) => x.id === near);
        s.roster = full ? Array.from({ length: 12 }, (_, i) => ({ playerId: `in${i}`, name: `In${i}`, status: 'confirmed', isOrganizer: false, paymentStatus: 'unpaid', owesCents: 1400, phone: null, guests: [] })) : s.roster.slice(0, 2);
        s.confirmedCount = s.roster.length;
      };
      p = await home(near, { patch: many(false) });
      await openPlayers(p, near);
      await dlg(p).locator('[data-ps-add-bar]').click();
      await dlg(p).locator('[data-ps-chip="Name5"]').click();
      await p.page.waitForTimeout(300);
      const g = await p.page.evaluate((long) => {
        const chips = [...document.querySelectorAll('dialog[open] [data-ps-chip]')];
        const w = (e) => Math.round(e.getBoundingClientRect().width);
        const btn = document.querySelector('dialog[open] [data-ps-add-btn]').getBoundingClientRect();
        const l = chips.find((c) => c.dataset.psChip === long);
        return { n: chips.length, four: new Set(chips.slice(2, 8).map((c) => Math.round(c.getBoundingClientRect().left))).size, long: w(l), one: w(chips[5]), cut: chips.filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.dataset.psChip), h: Math.round(chips[5].getBoundingClientRect().height), bottom: Math.round(btn.bottom), top: Math.round(btn.top), vh: innerHeight };
      }, long);
      assert(g.n === 17 && g.four === 4 && g.long > g.one * 1.9 && g.cut.length === 0 && g.h >= 40 && g.h <= 46 && g.top > 0 && g.bottom <= g.vh, JSON.stringify(g));
      await p.page.screenshot({ path: path.join(SHOTS, 'add-17.png') });
      await p.ctx.close();

      p = await home(near, { patch: many(true) });
      await openPlayers(p, near);
      await dlg(p).locator('[data-ps-add-bar]').click();
      await dlg(p).locator('[data-ps-chip="Name5"]').click();
      await dlg(p).locator('[data-ps-add-btn]').click();
      await p.page.getByText(/12 is the most one game can hold/).first().waitFor();
      assert((await dlg(p).locator('[data-ps-chip="Name5"][aria-pressed="true"]').count()) === 1, 'the pick stays on a full game');
      await p.ctx.close();
    });

    const court = async (p, numbers) => {
      for (const n of numbers) await p.page.getByRole('button', { name: new RegExp(`^Court ${n}\\b`) }).last().click();
    };

    await check('C Edit game', async () => {
      const p = await home(near);
      await openEdit(p, near);
      const f = dlg(p).locator('[data-bh-form="edit"]');
      assert((await f.locator('[data-bh-end], .court-switch, .courts-seg, .bh-lens').count()) === 0, 'no End, no status control, no 1 | 2, choices closed');
      const box = f.locator('[data-bh-len]');
      assert(/2 hr\s*\$14 each/.test(await box.innerText()), await box.innerText());
      await p.page.screenshot({ path: path.join(SHOTS, 'edit.png') });
      // Length.
      await box.click();
      await p.page.screenshot({ path: path.join(SHOTS, 'edit-length.png') });
      await f.locator('.bh-lenbtn[data-len="90"]').click();
      assert((await f.locator('.bh-lens').count()) === 0 && /1\.5 hr\s*\$11 each/.test(await box.innerText()), 'picking closes the row');
      // Start.
      await f.locator('[data-bh-start]').click();
      await p.page.locator('[data-chip="19:00"]').click();
      // 2nd court, both numbers, and save.
      await f.locator('[data-courts="2"]').click();
      assert((await f.locator('.bh-courtpair .bh-courtbox').count()) === 2 && /Back to 1/.test(await f.innerText()), 'two boxes and Back to 1');
      await f.locator('.bh-courtpair .bh-courtbox').first().click();
      await court(p, [15, 16]);
      await p.page.screenshot({ path: path.join(SHOTS, 'edit-2courts.png') });
      await f.getByRole('button', { name: 'Save' }).click();
      await p.page.getByText(/Moved ·|Game saved/).first().waitFor();
      await sleep(1500);
      let s = await find(near);
      assert(s.courts === 2 && s.courtNum === 15 && s.courtNum2 === 16 && s.startsAt === '2027-01-05T00:00:00.000Z' && Date.parse(s.endsAt) - Date.parse(s.startsAt) === 90 * 60_000, JSON.stringify([s.courts, s.courtNum, s.courtNum2, s.startsAt, s.endsAt]));
      assert(s.bookingStatus !== 'booked', 'saving an edit does not book the court');
      // And back to 1.
      await p.page.reload();
      await p.page.locator('.hw-week').first().waitFor();
      if (await p.page.locator(`#session-${near}.hv2-short`).count()) await p.page.locator(`#session-${near} .hw-time`).click();
      await openEdit(p, near);
      await dlg(p).locator('[data-courts="1"]').click();
      await dlg(p).getByRole('button', { name: 'Save' }).click();
      await sleep(1500);
      s = await find(near);
      assert(s.courts !== 2 && s.courtNum === 15, JSON.stringify([s.courts, s.courtNum, s.courtNum2]));
      await p.ctx.close();

      const q = await home(near, {
        patch: (d) => {
          d.sessions.find((x) => x.id === near).state.flags.started = true;
        },
      });
      await openEdit(q, near);
      const g = dlg(q).locator('[data-bh-form="edit"]');
      assert((await g.locator('[data-bh-start]').isDisabled()) && (await g.locator('[data-bh-len]').isDisabled()) && (await g.locator('input[type="date"]').count()) === 0 && (await g.locator('[data-courts="2"]').count()) === 1, 'locked, court still editable');
      assert(/date and time are locked/.test(await g.innerText()), 'says why');
      await q.page.screenshot({ path: path.join(SHOTS, 'edit-started.png') });
      await q.ctx.close();
    });

    await check('D Add game', async () => {
      const p = await home(null);
      const before = new Set((await dash()).sessions.map((s) => s.id));
      await p.page.locator('button.add-pill').first().click();
      const f = dlg(p).locator('[data-bh-form="add"]');
      await f.waitFor();
      assert((await f.locator('[data-bh-end], .courts-seg').count()) === 0 && (await f.locator('[data-courts="2"]').count()) === 1, 'the same card');
      await p.page.screenshot({ path: path.join(SHOTS, 'add-game.png') });
      await f.locator('[data-add-date]').fill('2027-01-08');
      await f.locator('[data-bh-len]').click();
      await f.locator('.bh-lenbtn[data-len="90"]').click();
      await f.getByRole('button', { name: 'Add game' }).click();
      await p.page.getByText('Game added').first().waitFor({ state: 'attached' });
      const made = (await dash()).sessions.find((s) => !before.has(s.id));
      assert(made && made.startsAt.startsWith('2027-01-0') && Date.parse(made.endsAt) - Date.parse(made.startsAt) === 90 * 60_000, JSON.stringify(made && [made.startsAt, made.endsAt]));
      await p.ctx.close();
    });

    await check('E Mark booked', async () => {
      let p = await home(far);
      await gear(p, far);
      assert((await p.page.locator('[data-mark-booked]').count()) === 0, 'not while booking is not open');
      await p.ctx.close();
      p = await home(near);
      await gear(p, near);
      await p.page.screenshot({ path: path.join(SHOTS, 'gear.png') });
      await p.page.locator('[data-mark-booked]').click();
      await p.page.getByText('Court booked').first().waitFor();
      await p.page.getByRole('button', { name: 'Undo' }).click();
      await sleep(6000);
      assert((await find(near)).bookingStatus !== 'booked', 'Undo sends nothing');
      await gear(p, near);
      await p.page.locator('[data-mark-booked]').click();
      await sleep(7000);
      assert((await find(near)).bookingStatus === 'booked', 'saved');
      await gear(p, near);
      assert((await p.page.locator('[data-mark-booked]').count()) === 0, 'gone once booked');
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('F every width, light and dark, big text', async () => {
      await b.call('POST', `/api/admin/sessions/${near}/court-status`, { status: 'not_booked' });
      const bad = [];
      for (const width of [420, 390, 375])
        for (const scheme of ['light', 'dark'])
          for (const big of [false, true]) {
            const tagged = (d) => Object.assign(d.sessions.find((x) => x.id === near), { holiday: 'New Year’s Eve', holidayHoursOk: true });
            const p = await home(near, { width, height: 912, scheme, patch: tagged });
            const tag = `${width}-${scheme}${big ? '-200' : ''}`;
            const grow = async () => {
              if (big) await p.page.addStyleTag({ content: 'html{font-size:200% !important}' });
              await p.page.waitForTimeout(350);
            };
            const look = async (what, root) => {
              await p.page.screenshot({ path: path.join(SHOTS, `${what}-${tag}.png`) });
              const out = await p.page.evaluate((root) => {
                const r = document.querySelector(root);
                const box = r.getBoundingClientRect();
                return [...r.querySelectorAll('.hw-tag, .bh-lab, .bh-box, .bh-lenbtn, .bh-courtlink, .ps-pick, .ps-add-bar, .ps-sort, .ps-add-btn, .bh-actions > *')]
                  .filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > box.right + 1 || b.left < box.left - 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && !e.classList.contains('bh-courtlink')); })
                  .map((e) => `${e.className}: ${e.textContent.trim().slice(0, 30)}`);
              }, root);
              if (out.length) bad.push(`${what}-${tag}: ${out.join(' | ')}`);
              const w = await p.page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
              if (w[0] > w[1]) bad.push(`${what}-${tag}: page ${w[0]} wide`);
            };
            await grow();
            await look('home', `#session-${near}`);
            await gear(p, near);
            const mark = p.page.locator('[data-mark-booked]');
            await mark.waitFor();
            await p.page.waitForTimeout(200);
            await p.page.screenshot({ path: path.join(SHOTS, `mark-booked-${tag}.png`) });
            // Every row can be reached: on screen, or the menu scrolls to it.
            await mark.scrollIntoViewIfNeeded();
            const at = await mark.boundingBox();
            if (at.x < 0 || at.x + at.width > width || at.y < 0 || at.y + at.height > 912) bad.push(`mark-booked-${tag}: ${JSON.stringify(at)}`);
            await p.page.keyboard.press('Escape');
            await openPlayers(p, near);
            await look('players-closed', 'dialog[open]');
            await dlg(p).locator('[data-ps-add-bar]').click();
            await dlg(p).locator('[data-ps-chip]').first().click();
            await p.page.waitForTimeout(300);
            await look('players-open', 'dialog[open]');
            await p.page.keyboard.press('Escape');
            await dlg(p).waitFor({ state: 'detached' });
            await openEdit(p, near);
            await look('edit', 'dialog[open]');
            const noScroll = () => p.page.evaluate(() => { const b = document.querySelector('dialog[open]'); const s = b.querySelector('.sheet-body') || b; return [s.scrollHeight - s.clientHeight, b.scrollHeight - b.clientHeight]; });
            if (width === 420 && !big) assert((await noScroll()).every((x) => x <= 1), `edit scrolls: ${await noScroll()}`);
            await dlg(p).locator('[data-bh-len]').click();
            await look('edit-length', 'dialog[open]');
            if (width === 420 && !big) assert((await noScroll()).every((x) => x <= 1), `edit with lengths scrolls: ${await noScroll()}`);
            await dlg(p).locator('[data-bh-len]').click();
            await dlg(p).locator('[data-courts="2"]').click();
            await look('edit-2courts', 'dialog[open]');
            await p.page.keyboard.press('Escape');
            await dlg(p).waitFor({ state: 'detached' });
            await p.page.locator('button.add-pill').first().click();
            await dlg(p).locator('[data-bh-form="add"]').waitFor();
            await look('add-game', 'dialog[open]');
            if (width === 420 && !big) assert((await noScroll()).every((x) => x <= 1), `add scrolls: ${await noScroll()}`);
            assert(!p.errors.length, p.errors.join('; '));
            await p.ctx.close();
          }
      assert(bad.length === 0, bad.slice(0, 12).join('\n        '));
    });
  } finally {
    await b.close();
  }
  console.log(`zip200: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
