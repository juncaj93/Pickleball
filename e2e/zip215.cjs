/* Zip 215 (🎾215.adminhome): the new admin Home's game menu, its cancel note, the slide and its switch, in a real browser.
 *
 *   node e2e/zip215.cjs            (ZIP215_ONLY=A,B runs some)
 *
 * The preview's own start (four made-up games) with every switch that is on on live, plus "New admin Home". The cards themselves, at every width
 * and text size, are in e2e/zip197.cjs. Made-up names only.
 *   A  time, balls and names sit in exactly the same spot open or closed; opening and closing slides the height (none with Reduce Motion)
 *   B  a regular game's tiles: which, in what order, Edit top right, the bottom row, the missing phone line; no old rows
 *   C  a canceled game's tiles: the order, the eye, an odd last tile across, Reopen; its card's Edit note, Players and gear (Zip 216)
 *      (B and C also hold Zip 216's short menu: the icon beside the name, the sizes)
 *   D  the sheet: the title, tap outside, Escape, Back, never clipped by the card, over the tab bar, 180 / 150 ms like the other sheets
 *   E  every tile does what its old row did (the calls it sends); the texts open inside the sheet
 *   F  Edit cancel note: filled, 40 letters, saves only that, players read it, empty is just "Canceled", clear of a phone's keyboard
 *   G  375, 390 and 420 wide, light and dark, 100 to 200% text: nothing cut or past the sheet; screenshots in .data/zip215-shots
 *   H  the Settings row is first; off is the old menu; the private link is one phone only and the first view follows it
 *   I  History: the gear of a past game opens the same sheet, on top of the game's own sheet
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip215-shots');
const ONLY = process.env.ZIP215_ONLY || '';
const NOW = Date.parse('2026-12-31T17:00:00.000Z'); // Thu Dec 31, 12:00 PM Eastern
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
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ flags: ['--live', '--zip215'], name: 'zip215', port: Number(process.env.E2E_PORT) || 5815, seedIso: '2026-12-31T16:00:00.000Z', nowMs: NOW });
  try {
    const d0 = await b.call('GET', '/api/admin/dashboard');
    assert(d0.newHome === true && d0.newHomeForAll === true, 'the preview start has the switch on');
    const by = (f) => d0.sessions.filter((s) => s.status !== 'finalized' && f(s))[0].id;
    const ids = { one: by((s) => s.note === 'The OGs'), off: by((s) => s.status === 'canceled'), reese: by((s) => s.roster.some((r) => r.name === 'Reese')), six: by((s) => s.confirmedCount === 6) };
    async function home(o = {}) {
      const p = await b.newPage({ width: 420, height: 912, organizer: true, ...o });
      await p.page.goto(`${b.BASE}/admin${o.query || ''}`);
      await p.page.locator('.hw-week').first().waitFor({ timeout: 20_000 });
      await p.page.waitForTimeout(400);
      return p;
    }
    const row = (p, id) => p.page.locator(`#session-${id}`);
    const openGame = async (p, id) => {
      if (await p.page.locator(`#session-${id}.hv2-short`).count()) await row(p, id).locator('.hw-time').click();
      await p.page.locator(`article#session-${id}`).waitFor();
      await p.page.waitForTimeout(300);
    };
    const sheet = (p) => p.page.locator('dialog.gm-sheet[open]');
    const openMenu = async (p, id) => {
      await openGame(p, id);
      await p.page.locator(`[data-game-gear="${id}"]`).click();
      await sheet(p).waitFor();
      await p.page.waitForTimeout(260);
      return sheet(p);
    };
    const gone = (p) => p.page.waitForFunction(() => !document.querySelector('dialog.gm-sheet[open]'));
    const labels = (m) => m.locator('.gm-tile .gm-label').allInnerTexts();
    /** Two across: which column and row each tile is in. */
    const spots = (m) =>
      m.evaluate((e) => {
        const g = e.querySelector('.gm-tiles').getBoundingClientRect();
        return [...e.querySelectorAll('.gm-tile')].map((t) => {
          const r = t.getBoundingClientRect();
          return { t: t.querySelector('.gm-label').textContent, wide: r.width > g.width - 2, right: r.left > g.left + g.width / 2 - 1, top: Math.round(r.top - g.top), h: Math.round(r.height) };
        });
      });

    await check('A the same spot open or closed, and the height slides', async () => {
      const p = await home({ reducedMotion: 'no-preference', query: '?motionadmin=on&motion=on' });
      const spot = (id) =>
        p.page.evaluate((i) => {
          const r = document.getElementById(`session-${i}`);
          const R = r.getBoundingClientRect();
          return ['.hw-date .tile', '.hw-time', '.hw-balls .dots > :first-child', '.hw-balls .dots > :last-child', '.hw-names .names-line', '.court-status', '[data-game-note]'].map((q) => {
            const e = r.querySelector(q);
            const x = e && e.getBoundingClientRect();
            return x ? `${q} ${(x.left - R.left).toFixed(1)} ${(x.top - R.top).toFixed(1)}` : `${q} none`;
          });
        }, id);
      for (const id of Object.values(ids)) {
        const was = await spot(id);
        const wasOpen = await p.page.locator(`article#session-${id}`).count();
        await row(p, id).locator('.hw-time').click();
        await p.page.waitForTimeout(400);
        assert((await p.page.locator(`article#session-${id}`).count()) !== wasOpen, `${id} flipped`);
        const is = await spot(id);
        // The holiday tag may take the note onto its own line on an open game (Zip 203): the time, balls and names never move.
        const core = (l) => l.filter((x) => !x.startsWith('[data-game-note]')).join('|');
        assert(core(was) === core(is), `${core(was)} // ${core(is)}`);
        await row(p, id).locator('.hw-time').click();
        await p.page.waitForTimeout(400);
      }
      // The slide: opening and closing, sampled on every frame.
      const slide = (id) =>
        p.page.evaluate(
          (i) =>
            new Promise((done) => {
              const box = document.getElementById(`session-${i}`).closest('.nh-game');
              const seen = [box.getBoundingClientRect().height];
              const t0 = performance.now();
              document.querySelector(`#session-${i} .hw-time`).click();
              let anim = null;
              const step = () => {
                seen.push(box.getBoundingClientRect().height);
                const a = box.getAnimations()[0];
                if (a && !anim) anim = { ms: a.effect.getTiming().duration, ease: a.effect.getTiming().easing, clip: getComputedStyle(box).overflowY };
                if (performance.now() - t0 < 420) requestAnimationFrame(step);
                else done({ seen, anim, left: box.querySelectorAll('.nh-ghost').length, sliding: box.classList.contains('nh-sliding') });
              };
              requestAnimationFrame(step);
            }),
          id,
        );
      for (const way of ['open', 'close']) {
        const s = await slide(ids.reese);
        const [from, to] = [s.seen[0], s.seen.at(-1)];
        assert(Math.abs(to - from) > 60 && s.seen.some((h) => h > Math.min(from, to) + 5 && h < Math.max(from, to) - 5), `${way}: ${s.seen.map(Math.round)}`);
        assert(s.anim && s.anim.ms === 220 && /cubic-bezier\(0?\.2, 0?\.8, 0?\.2, 1\)/.test(s.anim.ease) && s.anim.clip === 'clip', `${way}: ${JSON.stringify(s.anim)}`);
        assert(s.left === 0 && !s.sliding, `${way}: nothing left behind`);
      }
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
      const calm = await home({ reducedMotion: 'reduce' });
      const n = await calm.page.evaluate((i) => {
        const box = document.getElementById(`session-${i}`).closest('.nh-game');
        document.querySelector(`#session-${i} .hw-time`).click();
        return new Promise((r) => requestAnimationFrame(() => r(box.getAnimations().length + box.querySelectorAll('.nh-ghost').length)));
      }, ids.reese);
      assert(n === 0, 'Reduce Motion: nothing slides');
      await calm.ctx.close();
    });

    /** Zip 216: icon on the left, name beside it; the odd full-width one centered. */
    const short = (m) =>
      m.evaluate((e) => {
        const bad = [];
        const g = e.querySelector('.gm-tiles');
        if (getComputedStyle(g).rowGap !== '8px' || getComputedStyle(g).columnGap !== '8px') bad.push('gaps');
        for (const t of g.children) {
          const [R, I, W, S] = [t, t.querySelector('.gm-ico'), t.querySelector('.gm-words'), t.querySelector('.gm-ico svg')].map((x) => x.getBoundingClientRect());
          const c = getComputedStyle(t);
          const name = t.textContent;
          if (I.width !== 36 || I.height !== 36 || S.width !== 19) bad.push(`${name}: circle ${I.width}, icon ${S.width}`);
          if (c.fontSize !== '15px' || c.borderRadius !== '15px' || R.height < 58) bad.push(`${name}: ${c.fontSize} ${c.borderRadius} ${R.height}`);
          if (W.left < I.right + 9 || Math.abs(W.top + W.height / 2 - (I.top + I.height / 2)) > 1) bad.push(`${name}: not beside`);
          const full = R.width > g.getBoundingClientRect().width - 2;
          if (full ? Math.abs((I.left + W.right) / 2 - (R.left + R.width / 2)) > 1 : Math.abs(I.left - R.left - 10) > 0.5) bad.push(`${name}: ${full ? 'not centered' : 'not at the left'}`);
        }
        return bad;
      });

    await check('B a regular game', async () => {
      const p = await home();
      let m = await openMenu(p, ids.one);
      assert(JSON.stringify(await labels(m)) === JSON.stringify(['Text the group', 'Edit game', 'Text the players', "I'm out, keep game"]), String(await labels(m)));
      let s = await spots(m);
      assert(s[1].right && s[1].top === 0 && !s.some((x) => x.wide), JSON.stringify(s));
      assert(!(await short(m)).length && s[0].h === 58 && s[2].top === 66, `${await short(m)} ${JSON.stringify(s)}`);
      assert((await m.locator('.menu-row, .menu-pop, .missing-numbers, .gm-line').count()) === 0 && !/Missing|No other players/.test(await m.innerText()), 'no old rows or notes');
      const foot = await m.evaluate((e) => [...e.querySelectorAll('.gm-foot > *')].map((x) => [x.innerText.trim(), Math.round(x.offsetWidth), x.offsetHeight]));
      assert(foot.length === 2 && foot[0][0] === 'Undo hours' && foot[0][1] === 108 && foot[1][0] === 'Cancel game' && foot[1][1] === 392 - 108 - 10 && foot[1][2] === 50 && foot[0][2] === 50, JSON.stringify(foot));
      const small = await m.locator('.gm-small').evaluate((e) => { const i = e.querySelector('svg').getBoundingClientRect(); const w = e.querySelector('span').getBoundingClientRect(); return w.left >= i.right && Math.abs(i.top + i.height / 2 - (w.top + w.height / 2)) <= 1; });
      assert(small, 'Undo hours: the icon beside the words');
      await p.page.keyboard.press('Escape');
      await gone(p);
      // Reese has no number; Alex is out of this one.
      m = await openMenu(p, ids.reese);
      assert(JSON.stringify(await labels(m)) === JSON.stringify(['Text the group', 'Edit game', 'Text the players', 'Put me back in']), String(await labels(m)));
      assert((await m.locator('[data-gm=text-players] [data-gm-line]').innerText()) === 'Missing Reese’s phone #', await m.innerText());
      assert((await m.locator('[data-gm=text-players]').getAttribute('href')) === 'sms:+13135550105&body=' || /3135550105/.test(await m.locator('[data-gm=text-players]').getAttribute('href')), 'only the saved number');
      const only = await m.evaluate((e) => [...e.querySelectorAll('.gm-foot > *')].map((x) => [x.innerText.trim(), x.offsetWidth]));
      assert(JSON.stringify(only) === JSON.stringify([['Cancel game', 392]]), JSON.stringify(only));
      await p.page.keyboard.press('Escape');
      await gone(p);
      m = await openMenu(p, ids.six);
      assert(JSON.stringify(await labels(m)) === JSON.stringify(['Text the group', 'Edit game', 'Text the players', "I'm out, keep game", 'Mark booked', 'Pickup tourney']), String(await labels(m)));
      s = await spots(m);
      assert(new Set(s.map((x) => x.h)).size === 1 && !s.some((x) => x.wide), JSON.stringify(s));
      await p.ctx.close();
      // Nobody else in: the tile is dimmed, does nothing and says nothing more.
      const alone = structuredClone(d0);
      const g = alone.sessions.find((x) => x.id === ids.one);
      g.roster = g.roster.filter((r) => r.name === 'Alex');
      const q = await b.newPage({ width: 420, height: 912, organizer: true });
      await q.page.route('**/api/admin/dashboard*', (r) => r.fulfill({ json: alone }));
      await q.page.goto(`${b.BASE}/admin`);
      await q.page.locator('.hw-week').first().waitFor();
      m = await openMenu(q, ids.one);
      const t = m.locator('[data-gm=text-players]');
      assert((await t.getAttribute('aria-disabled')) === 'true' && flat(await t.innerText()) === 'Text the players' && Number(await t.evaluate((e) => getComputedStyle(e).opacity)) < 0.5, 'dimmed, no note');
      await t.click({ force: true });
      assert((await sheet(q).count()) === 1, 'a dimmed tile does nothing');
      await q.ctx.close();
    });

    await check('C a canceled game', async () => {
      const p = await home();
      const m = await openMenu(p, ids.off);
      const s = await spots(m);
      assert(JSON.stringify(s.map((x) => x.t)) === JSON.stringify(['Text the group', 'Edit cancel note', 'Text the players', 'Players', 'Undo hours', 'Hide from players', 'Hide from list']), JSON.stringify(s));
      assert(s[1].right && s[1].top === 0 && s.at(-1).wide && !s.slice(0, -1).some((x) => x.wide), 'the odd last one takes the row');
      assert((await m.locator('[data-eye=off]').count()) === 1, 'Hide from players: the eye with a line');
      const foot = await m.evaluate((e) => [...e.querySelectorAll('.gm-foot > *')].map((x) => [x.innerText.trim(), x.offsetWidth]));
      assert(JSON.stringify(foot) === JSON.stringify([['Reopen game', 392]]), JSON.stringify(foot));
      assert(!(await short(m)).length, String(await short(m)));
      await p.page.keyboard.press('Escape');
      await gone(p);
      // The card (Zip 216): no gear top right; the same gray row as other games, with Edit note, Players and the gear.
      const card = await p.page.evaluate((id) => {
        const a = document.getElementById(`session-${id}`);
        const R = a.getBoundingClientRect();
        const G = a.querySelector('.nh-bar .hw-gear').getBoundingClientRect();
        return { corner: a.querySelectorAll('.hw-head .hw-gear').length, btns: [...a.querySelectorAll('.nh-bar > .hw-btn')].map((e) => e.querySelector(':scope > span').textContent), h: [...a.querySelectorAll('.nh-bar > .hw-btn, .nh-bar .icon-round')].map((e) => e.offsetHeight), gear: Math.round(G.width), right: Math.round(R.right - G.right), bottom: Math.round(R.bottom - G.bottom) };
      }, ids.off);
      assert(JSON.stringify(card) === JSON.stringify({ corner: 0, btns: ['Edit note', 'Players'], h: [44, 44, 44], gear: 64, right: 12, bottom: 10 }), JSON.stringify(card));
      await row(p, ids.off).locator('[data-note-btn]').click();
      await p.page.locator('dialog.cn-sheet[open] .cn-box').waitFor();
      assert((await p.page.locator('.cn-box').inputValue()) === 'Holiday' && (await sheet(p).count()) === 0, 'Edit note: the cancel note sheet itself');
      await p.page.keyboard.press('Escape');
      await p.page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await row(p, ids.off).locator('[data-players-btn]').click();
      await p.page.locator('dialog[open]').waitFor();
      await p.page.keyboard.press('Escape');
      await p.page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await row(p, ids.off).locator('.hw-time').click();
      await p.page.locator(`#session-${ids.off}.hv2-short`).waitFor();
      assert((await row(p, ids.off).locator('button, a, .hw-btns').count()) === 0, 'closed: no buttons');
      await p.ctx.close();
    });

    await check('D it is the site’s sheet', async () => {
      const p = await home({ reducedMotion: 'no-preference', query: '?motionadmin=on&motion=on' });
      const m = await openMenu(p, ids.one);
      assert(flat(await m.locator('h2').innerText()).endsWith('Fri Jan 1, 1:00 PM'), await m.locator('h2').innerText());
      const f = await m.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const bar = document.querySelector('.tabbar').getBoundingClientRect();
        const covered = [...e.querySelectorAll('.gm-tile, .gm-red, .gm-small')].filter((x) => { const q = x.getBoundingClientRect(); return !x.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); }).length;
        const cs = getComputedStyle(e);
        return { l: r.left, w: r.width, bottom: Math.round(innerHeight - r.bottom), over: r.top < bar.top, covered, anim: `${cs.animationName} ${cs.animationDuration}`, ring: document.activeElement === e };
      });
      assert(f.l === 0 && f.w === 420 && f.bottom === 0 && f.over && f.covered === 0 && f.anim === 'm-sheet-up 0.18s', JSON.stringify(f));
      await p.page.mouse.click(200, 20);
      const closing = await p.page.evaluate(() => { const e = document.querySelector('dialog.gm-sheet'); const c = getComputedStyle(e); return `${e.className} ${c.animationName} ${c.animationDuration}`; });
      assert(/m-closing m-sheet-down 0\.15s/.test(closing), closing);
      await gone(p);
      assert((await p.page.locator(`article#session-${ids.one}`).count()) === 1, 'the tap outside did not fold the game');
      await openMenu(p, ids.one);
      await p.page.keyboard.press('Escape');
      await gone(p);
      await openMenu(p, ids.one);
      await p.page.goBack();
      await gone(p);
      assert(p.page.url().includes('/admin'), 'Back closes the sheet and stays');
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('E every tile does what its row did', async () => {
      const p = await home();
      const sent = [];
      await p.page.route(/\/api\/admin\/(?!dashboard|version)/, (r) => {
        if (r.request().method() === 'GET') return r.continue();
        sent.push(`${r.request().method()} ${new URL(r.request().url()).pathname.replace(/[0-9a-f-]{36}/, 'ID')} ${r.request().postData() ?? ''}`);
        return r.fulfill({ json: { ok: true } });
      });
      const tap = async (id, mark) => {
        const m = await openMenu(p, id);
        await m.locator(`[data-gm=${mark}]`).click();
        await gone(p);
      };
      const opens = async (id, mark, words) => {
        await tap(id, mark);
        const o = p.page.locator('dialog[open]').last();
        await o.waitFor();
        await p.page.waitForFunction((w) => [...document.querySelectorAll('dialog[open]')].some((e) => new RegExp(w).test(e.innerText)), words.source);
        await p.page.keyboard.press('Escape');
        await p.page.waitForFunction(() => !document.querySelector('dialog[open]'));
      };
      await opens(ids.one, 'edit', /Edit game/);
      await opens(ids.one, 'cancel', /Cancel/);
      await opens(ids.six, 'quick', /Pickup tourney/);
      await opens(ids.off, 'roster', /Players|Vic/);
      await opens(ids.off, 'hide-list', /Hide .*\?/);
      await opens(ids.off, 'reopen', /Reopen/);
      assert(sent.length === 0, `opening a sheet saves nothing: ${sent}`);
      await tap(ids.off, 'hide');
      await tap(ids.off, 'undo-hours');
      await tap(ids.one, 'undo-hours');
      await tap(ids.reese, 'back');
      await tap(ids.one, 'out');
      await p.page.waitForTimeout(500);
      const want = ['POST /api/admin/sessions/ID/hide {"hidden":true}', 'POST /api/admin/sessions/ID/holiday-hours {"ok":false}', 'POST /api/admin/sessions/ID/holiday-hours {"ok":false}', 'POST /api/admin/sessions/ID/me {"in":true}', 'POST /api/admin/sessions/ID/me {"in":false,"keepCourt":true}'];
      assert(JSON.stringify(sent.slice(0, 5)) === JSON.stringify(want), sent.join('\n'));
      await p.page.keyboard.press('Escape');
      await p.page.waitForTimeout(250);
      // Mark booked keeps its 5 seconds for Undo.
      await tap(ids.six, 'booked');
      await p.page.getByRole('button', { name: 'Undo' }).first().click();
      assert(!sent.some((x) => x.includes('court-status')), 'Mark booked waits for its Undo');
      // The texts.
      const m = await openMenu(p, ids.one);
      await m.locator('[data-gm=group]').click();
      const t = await m.locator('.gm-texts [data-text]').evaluateAll((e) => e.map((x) => [x.dataset.text, x.querySelector('a').getAttribute('href').startsWith('sms:')]));
      assert(t.length === 2 && t[0][0] === 'share' && t[1][0] === 'checkin' && t.every((x) => x[1]), JSON.stringify(t));
      assert((await m.locator('[data-gm=group]').getAttribute('aria-expanded')) === 'true' && !/Missing numbers/.test(await m.innerText()), 'open, no Missing numbers');
      await m.locator('[data-gm=group]').click();
      assert((await m.locator('.gm-texts').count()) === 0, 'a second tap closes the list');
      await p.ctx.close();
    });

    await check('F Edit cancel note', async () => {
      const p = await home();
      const note = async () => {
        const m = await openMenu(p, ids.off);
        await m.locator('[data-gm=cancel-note]').click();
        await p.page.locator('dialog.cn-sheet[open]').waitFor();
        await p.page.waitForTimeout(400);
      };
      const box = p.page.locator('.cn-box');
      await note();
      assert((await box.inputValue()) === 'Holiday' && (await box.evaluate((e) => document.activeElement === e && e.maxLength === 40)), 'filled and ready to type');
      // Clear of the keyboard: the whole card is in the top 55% of the phone (an iPhone keyboard takes the bottom 40%).
      const r = await p.page.locator('dialog.cn-sheet[open]').evaluate((e) => ({ b: e.getBoundingClientRect().bottom / innerHeight, w: e.getBoundingClientRect().width, h: e.querySelector('.cn-save').offsetHeight }));
      assert(r.b < 0.5 && r.w === 396 && r.h === 54, JSON.stringify(r));
      await box.fill('x'.repeat(20));
      await box.press('End');
      await box.pressSequentially('y'.repeat(30));
      assert((await box.inputValue()).length === 40, '40 letters at most');
      const before = await b.call('GET', '/api/admin/dashboard');
      const save = async (words) => {
        await box.fill(words);
        const res = p.page.waitForResponse((x) => x.url().includes('/cancel-note'));
        await p.page.getByRole('button', { name: 'Save' }).click();
        assert((await res).ok(), 'saved');
        await p.page.waitForFunction(() => !document.querySelector('dialog[open]'));
        await p.page.waitForTimeout(300);
      };
      const status = async () => flat(await row(p, ids.off).locator('.court-status').innerText());
      await save('  Thanksgiving  ');
      assert((await status()) === 'Canceled - Thanksgiving', await status());
      const after = await b.call('GET', '/api/admin/dashboard');
      const plain = (d) => JSON.stringify(d.sessions.map((s) => (s.id === ids.off ? { ...s, cancelReason: 0 } : s)));
      assert(plain(before) === plain(after) && after.sessions.find((s) => s.id === ids.off).cancelReason === 'Thanksgiving', 'only the reason changed');
      const vic = await b.phone('Vic');
      const seen = async () => (await (await vic.ctx.request.get(`${b.BASE}/api/group`)).json()).sessions.find((s) => s.id === ids.off)?.cancelReason ?? null;
      assert((await seen()) === 'Thanksgiving', 'players read the new words');
      await note();
      await save('');
      assert((await status()) === 'Canceled' && (await seen()) === null, `empty: ${await status()}`);
      // Nothing changed: closes without a save.
      await note();
      let calls = 0;
      p.page.on('request', (x) => x.url().includes('/cancel-note') && calls++);
      await p.page.getByRole('button', { name: 'Save' }).click();
      await p.page.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert(calls === 0, 'the same words send nothing');
      await b.call('PUT', `/api/admin/sessions/${ids.off}/cancel-note`, { reason: 'Holiday' });
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('G every width, light and dark, text size', async () => {
      const bad = [];
      const one = async ([width, scheme]) => {
        const p = await home({ width, scheme });
        for (const [name, id] of Object.entries(ids)) await openGame(p, id);
        for (const size of ['100%', '150%', '200%']) {
          await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
          for (const [name, id] of Object.entries(ids)) {
            const m = await openMenu(p, id);
            if (name === 'one') await m.locator('[data-gm=group]').click();
            const out = await m.evaluate((e) => {
              const o = [];
              const W = e.getBoundingClientRect();
              if (e.scrollWidth > e.clientWidth) o.push('scrolls sideways');
              if (W.top < innerHeight * 0.1) o.push(`starts at ${W.top}`);
              for (const t of e.querySelectorAll('.gm-tile, .gm-red, .gm-small, .gm-text')) {
                const r = t.getBoundingClientRect();
                if (r.left < W.left + 13 || r.right > W.right - 13) o.push(`${t.textContent} past the sheet`);
                if (r.height < 44) o.push(`${t.textContent} under 44`);
                for (const c of t.querySelectorAll('span, svg')) {
                  const q = document.createRange();
                  q.selectNodeContents(c);
                  const x = c.tagName === 'svg' ? c.getBoundingClientRect() : q.getBoundingClientRect();
                  if (x.left < r.left - 0.5 || x.right > r.right + 0.5 || x.bottom > r.bottom + 0.5) o.push(`${t.textContent} cut`);
                }
              }
              return o;
            });
            // The missing phone line sits under "Text the players", inside the tile, in two lines at most on every iPhone at the normal text size.
            if (name === 'reese' && size === '100%' && width >= 375) {
              const f = await m.locator('[data-gm=text-players]').evaluate((e) => { const l = e.querySelector('[data-gm-line]'); const a = l.getBoundingClientRect(); const b = e.querySelector('.gm-label').getBoundingClientRect(); const r = e.getBoundingClientRect(); return { h: l.offsetHeight, under: a.top >= b.bottom - 0.5, inside: a.bottom <= r.bottom && a.right <= r.right }; });
              if (f.h > 34 || !f.under || !f.inside) out.push(`the missing line: ${JSON.stringify(f)}`);
            }
            bad.push(...out.map((x) => `${width} ${scheme} ${size} ${name}: ${x}`));
            if (size === '100%') await p.page.screenshot({ path: path.join(SHOTS, `${name}-${width}-${scheme}.png`) });
            await p.page.keyboard.press('Escape');
            await gone(p);
          }
        }
        if (p.errors.length) bad.push(p.errors.join('; '));
        await p.ctx.close();
      };
      const all = [[375, 'light'], [375, 'dark'], [390, 'dark'], [420, 'light'], [420, 'dark'], [320, 'light']];
      await Promise.all(all.slice(0, 3).map(one));
      await Promise.all(all.slice(3).map(one));
      assert(!bad.length, `${bad.length}: ${bad.slice(0, 12).join(' | ')}`);
    });

    await check('I a past game’s gear in History', async () => {
      const past = structuredClone(d0);
      const g = past.sessions.find((x) => x.id === ids.off);
      g.startsAt = '2026-12-30T00:00:00.000Z';
      if (g.endsAt) g.endsAt = '2026-12-30T02:30:00.000Z';
      g.state.flags = { ...g.state.flags, past: true, started: true };
      const q = await b.newPage({ width: 420, height: 912, organizer: true });
      await q.page.route('**/api/admin/dashboard*', (r) => r.fulfill({ json: past }));
      await q.page.goto(`${b.BASE}/admin`);
      await q.page.locator('.hw-week').first().waitFor();
      await q.page.getByRole('button', { name: 'History' }).click();
      await q.page.getByRole('button', { name: 'Games', exact: true }).click();
      await q.page.locator('ul.history-list button.history-row', { hasText: 'Canceled' }).first().click();
      await q.page.locator(`dialog[open] [data-game-gear="${ids.off}"]`).click();
      const m = sheet(q);
      await m.waitFor();
      await q.page.waitForTimeout(260);
      const f = await m.evaluate((e) => ({
        w: e.getBoundingClientRect().width,
        bottom: Math.round(innerHeight - e.getBoundingClientRect().bottom),
        covered: [...e.querySelectorAll('.gm-tile, .gm-red')].filter((x) => { const r = x.getBoundingClientRect(); return !x.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).length,
      }));
      assert(f.w === 420 && f.bottom === 0 && f.covered === 0, JSON.stringify(f));
      await q.page.screenshot({ path: path.join(SHOTS, 'history-420-light.png') });
      await m.locator('[data-gm=cancel-note]').click();
      await q.page.locator('dialog.cn-sheet[open] .cn-box').fill('Snow');
      await q.page.keyboard.press('Escape');
      await q.page.waitForFunction(() => !document.querySelector('dialog.cn-sheet[open]'));
      assert((await q.page.locator('dialog[open]').count()) === 1, 'back on the game’s own sheet');
      assert(!q.errors.length, q.errors.join('; '));
      await q.ctx.close();
    });

    await check('H the switch', async () => {
      const p = await home();
      await p.page.getByRole('button', { name: /^Settings/ }).or(p.page.getByRole('tab', { name: /^Settings/ })).first().click();
      const sec = p.page.locator('details[data-section="switches"]');
      await sec.locator('summary').first().click();
      const first = sec.locator('[data-row]').first();
      assert((await first.getAttribute('data-row')) === 'newHomeAll' && /New admin Home/.test(await first.textContent()), await first.getAttribute('data-row'));
      const saved = p.page.waitForResponse((r) => r.url().includes('/new-home-switch'));
      await first.locator('[data-new-home-all]').click();
      assert((await saved).ok(), 'the row saves');
      await p.ctx.close();
      const q = await home();
      assert((await q.page.locator('.nh, .nh-bar, .nh-game').count()) === 0, 'off: the old cards');
      await q.page.locator(`[data-game-gear="${ids.one}"]`).click();
      await q.page.locator('.menu-pop[role=menu]').waitFor();
      // This phone alone.
      await q.page.goto(`${b.BASE}/admin?newhome=on`);
      await q.page.locator('.hw-week.nh').first().waitFor();
      assert((await b.call('GET', '/api/admin/dashboard')).newHome === undefined, 'nobody else');
      // The first view (this phone's kept copy, with the fresh answer held back) is already the new look; =off never shows it.
      let go;
      const wait = new Promise((r) => (go = r));
      await q.page.route('**/api/admin/dashboard*', async (r) => {
        await wait;
        await r.continue();
      });
      await q.page.goto(`${b.BASE}/admin`);
      await q.page.locator('.hw-week.nh').first().waitFor({ timeout: 5000 });
      await q.page.goto(`${b.BASE}/admin?newhome=off`);
      await q.page.waitForTimeout(700);
      assert((await q.page.locator('.nh').count()) === 0, 'off: the first view is not the new look');
      go();
      await q.page.locator('.hw-week:not(.nh)').first().waitFor();
      await b.call('PUT', '/api/admin/new-home-switch', { on: true });
      await q.ctx.close();
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip215: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
