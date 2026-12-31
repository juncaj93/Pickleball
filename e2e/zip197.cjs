/* Zip 197 (🎾197.home): admin Home's week cards, in a real browser. Since Zip 215 in the "New admin Home" look (the buttons on their own gray
 * row); ZIP197_OLD=1 runs every check on the look with that switch off.
 *
 *   node e2e/zip197.cjs            (ZIP197_ONLY=A,B runs some)
 *
 * A local server with the preview's made-up world. The games on Home are made up here (the server's own dashboard with its games replaced in
 * the browser only), so every state a game can have is on one page. Made-up names only.
 *   A  one card per week; a game that opens grows inside its week's card; closed rows have no buttons, badge, length or "2 courts"
 *   B  the open row's buttons: the size, the words in every state, and each tap (court, money, gear, fold). Zip 216: a canceled game's
 *      row too (Edit note, Players, gear; none while closed; "Court didn't open" has no note to edit)
 *   C  nothing a card could show is gone: late drop, cancel-by, confirm line and its Text links, short panel, holiday, hidden, canceled, short game
 *   D  the CourtReserve sync off: the status button, In / Out and directions
 *   E  the balls: 1 to 12 players on one line, never over 83 px
 *   F  every width (320, 375, 390, 420), light and dark, text 100 / 150 / 200 %: nothing cut, overlapping or past the card
 *   G  the saved first view (while loading) is the loaded page
 *   K  the switch off is the look before Zip 215: the buttons beside the time, 42 px tall, and the pop-up menu
 *   H  the header: the round eye button, the light/dark button's size, opens View as
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip197-shots');
const ONLY = process.env.ZIP197_ONLY || '';
const NEW = process.env.ZIP197_OLD !== '1';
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
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

const N = ['Alex', 'Vic', 'Rowan', 'Sage', 'Quinn', 'Wren', 'Zoe', 'Reese', 'Christopher Vanderberg', 'Parker', 'Sam', 'Lee'];
/** A made-up game: the server's own game with these facts. */
function game(base, id, day, hm, o = {}) {
  const s = structuredClone(base.sessions[0]);
  const st = new Date(`${day}T${hm}:00-05:00`).toISOString();
  s.id = id;
  s.startsAt = s.plannedStartsAt = st;
  s.endsAt = new Date(Date.parse(st) + (o.min || 120) * 60_000).toISOString();
  const names = N.slice(0, o.n ?? 2);
  s.roster = names.map((name, i) => ({ playerId: i ? `p-${i}` : base.me.id, name, status: 'confirmed', isOrganizer: !i, paymentStatus: 'unpaid', owesCents: i ? 1200 : 0, phone: null, guests: o.guests && i === 1 ? o.guests.map((g) => ({ name: g, status: 'confirmed' })) : [] }));
  for (const name of o.late || []) s.roster.push({ playerId: `l-${name}`, name, status: 'withdrawn', isOrganizer: false, paymentStatus: 'unpaid', owesCents: 0, phone: null, guests: [], lateDrop: true, lateDropAt: new Date(Date.parse(st) - 5 * 3_600_000).toISOString() });
  Object.assign(s, { confirmedCount: names.length, payableCount: Math.max(0, names.length - 1), paidCount: o.paid || 0, note: o.note ?? null, courtNum: o.court ?? null, courtNum2: o.court2 ?? null, courts: o.courts ?? 1, status: 'scheduled', finalized: null, holiday: null, timeCheck: null, hiddenFromPlayers: false, cancelReason: null });
  s.bookingStatus = o.needs || o.later ? 'needs_booking' : 'booked';
  s.bookingOpensAt = o.later ? new Date(`${o.later}T00:00:00-05:00`).toISOString() : new Date(Date.parse(st) - 14 * 86_400_000).toISOString();
  Object.assign(s.state.flags, { canceled: false, started: false, past: false, shortOnPlayers: false, bookingWindowOpen: !o.later }, o.flags || {});
  return Object.assign(s, o.over || {});
}
const wait = (name) => ({ playerId: `w-${name}`, name, phone: '(313) 555-0111', wasStartsAt: '2026-12-29T23:00:00.000Z' });
const states = (d) => [
  game(d, 'tonight', '2026-12-29', '19:30', { n: 7, court: 15, court2: 16, courts: 2, paid: 2, note: 'Bring water', late: ['Mo', 'Jude'], over: { timeCheck: { confirmedCount: 3, inCount: 5, waiting: [wait('Dan'), wait('Christopher')] } } }),
  game(d, 'tmrw', '2026-12-30', '10:30', { n: 3, court: 4, paid: 2, flags: { shortOnPlayers: true, playersNeeded: 1, underfilled: true }, over: { holiday: 'New Year’s Eve Eve' } }),
  game(d, 'nonum', '2026-12-31', '19:30', { n: 5, over: { holiday: 'New Year’s Eve', holidayHoursOk: true } }),
  game(d, 'book', '2027-01-02', '19:30', { n: 6, needs: true }),
  game(d, 'later', '2027-01-05', '19:30', { n: 2, later: '2026-12-31' }),
  game(d, 'empty', '2027-01-06', '17:00', { n: 0, court: 1 }),
  game(d, 'canceled', '2027-01-07', '19:30', { n: 3, note: 'Was the big one', flags: { canceled: true }, over: { status: 'canceled', cancelReason: 'Snow storm, roads are bad', hiddenFromPlayers: true } }),
  game(d, 'short', '2027-01-12', '19:30', { n: 2, guests: ['Mia', 'Ken'], min: 90, court: 2, over: { shortGame: { minutes: 90, flatCents: 1100, courtCents: 3600 } } }),
  game(d, 'full', '2027-01-14', '19:30', { n: 12, court: 12, paid: 11, note: 'A long note that goes on and on to see how it wraps inside the row on a narrow phone' }),
  game(d, 'two', '2027-01-15', '19:30', { n: 9, courts: 2, paid: 1 }),
];

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip197', port: Number(process.env.E2E_PORT) || 5697, seedIso: '2026-12-29T11:00:00.000Z', nowMs: NOW });
  try {
    await b.stage('zip121_icons');
    const base = await b.call('GET', '/api/admin/dashboard');
    assert(base.courtReserve !== undefined && base.sessions.length > 0, 'the stage has the sync on and games');
    const quiet = { ...base, alerts: [], courtReserve: { ...base.courtReserve, cards: [], fixed: [], wouldSend: undefined } };
    /** Home with these games. `all`: every game opened. */
    async function home({ sessions = states(base), sync = true, all = false, look = NEW, ...opts } = {}) {
      const d = { ...quiet, sessions, ...(look ? { newHome: true } : {}) };
      if (!sync) d.courtReserve = undefined;
      const p = await b.newPage({ height: 1000, organizer: true, ...opts });
      p.hold = null;
      await p.page.route('**/api/admin/dashboard*', async (r) => {
        if (p.hold) await p.hold;
        await r.fulfill({ json: d });
      });
      await p.page.goto(`${b.BASE}/admin`);
      await p.page.locator('.hw-week').first().waitFor({ timeout: 20_000 });
      const show = p.page.getByRole('button', { name: /^Show all/ });
      if (await show.count()) await show.first().click();
      if (all) for (const s of sessions) if (await p.page.locator(`#session-${s.id}.hv2-short`).count()) await p.page.locator(`#session-${s.id} .hw-time`).click();
      await p.page.waitForTimeout(350);
      return p;
    }
    const row = (p, id) => p.page.locator(`#session-${id}`);

    await check('A one card per week; opening grows inside it; closed rows are plain', async () => {
      const p = await home();
      const weeks = await p.page.evaluate(() => [...document.querySelectorAll('.hw-week')].map((w) => [...w.querySelectorAll('.hw-row')].map((r) => r.id.replace('session-', ''))));
      assert(JSON.stringify(weeks) === JSON.stringify([['tonight', 'tmrw', 'nonum', 'book'], ['later', 'empty', 'canceled'], ['short', 'full', 'two']]), JSON.stringify(weeks));
      assert((await p.page.locator('.hw-week .card, .hw-week .hw-row:not(.hv2-short):not(.hw-openrow)').count()) === 0, 'a game never has a card of its own');
      const closed = await p.page.evaluate(() => [...document.querySelectorAll('.hv2-short')].map((r) => ({ id: r.id, btn: r.querySelectorAll('.hw-btn, .hw-gear, a, button').length, text: r.innerText })));
      assert(closed.length > 4 && closed.every((c) => c.btn === 0), JSON.stringify(closed));
      const text = await p.page.locator('.hw-week').evaluateAll((w) => w.map((e) => { const c = e.cloneNode(true); c.querySelectorAll('.sr-only, .hv2-a11y').forEach((x) => x.remove()); return c.textContent; }).join('\n'));
      assert(!/\b2 courts\b|\bHR\b|Not booked/.test(text) && (NEW || !/\bCourt \d/.test(text)), text);
      assert((await p.page.locator('[data-cr-badge]').count()) === 0, 'no badge on a date box');
      assert(/Canceled - Snow storm/.test(await row(p, 'canceled').innerText()), 'a closed canceled game says so');
      // Open one: same card, still between its neighbors; tap again: closed.
      await row(p, 'empty').locator('.hw-time').click();
      await p.page.locator('article#session-empty').waitFor();
      const at = await p.page.locator('.hw-week').nth(1).evaluate((w) => [...w.querySelectorAll('.hw-row')].map((r) => `${r.tagName} ${r.id}`));
      assert(JSON.stringify(at) === JSON.stringify(['DIV session-later', 'ARTICLE session-empty', 'DIV session-canceled']), JSON.stringify(at));
      await row(p, 'empty').locator('.hw-time').click();
      await p.page.locator('div#session-empty.hv2-short').waitFor();
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('B the buttons: size, words and taps', async () => {
      const p = await home({ all: true, width: 420 });
      const facts = await p.page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('.hw-openrow')].map((r) => {
            const words = (e) => {
              if (!e) return null;
              const c = e.cloneNode(true);
              c.querySelectorAll('.sr-only').forEach((x) => x.remove());
              return c.textContent.replace(/\s+/g, ' ').trim();
            };
            const c = r.querySelector('.hw-court');
            const m = r.querySelector('.hw-paid');
            const w = (e) => (e ? [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)].join('x') : null);
            return [r.id.replace('session-', ''), { court: words(c), icon: !!c?.querySelector('.gd-court-ic'), cs: w(c), money: words(m), ms: w(m), gs: w(r.querySelector('.hw-gear .icon-round')), day: m?.dataset.gamedayOwed, all: m?.dataset.allPaid }];
          }),
        ),
      );
      const want = { tonight: ['15+16', '$2/6'], tmrw: ['4', '$2/2'], nonum: ['?', '$0/4'], book: ['Book', '$0/5'], later: ['12/31', '$0/1'], empty: ['1', '$0/0'], short: ['2', '$0/1'], full: ['12', '$11/11'], two: ['?', '$1/8'] };
      for (const [id, [court, money]] of Object.entries(want)) {
        const f = facts[id];
        const says = NEW ? [/^\d+$/.test(court) ? `Court ${court}` : court, `${money} paid`] : [court, money];
        assert(f && f.court === says[0] && f.icon && f.money === says[1], `${id}: ${JSON.stringify(f)}`);
        // New (Zip 216): the two share the row evenly, 44 px tall, the gear 64 wide.
        if (NEW) assert(/^1[234]\dx44$/.test(f.cs) && f.cs === f.ms && f.gs === '64x44', `${id} sizes: ${JSON.stringify(f)}`);
        else assert(f.cs === '62x42' && f.ms === '64x42' && f.gs === '40x42', `${id} sizes: ${JSON.stringify(f)}`);
      }
      assert(facts.canceled.court === null && facts.canceled.money === null && facts.canceled.gs === (NEW ? '64x44' : '40x42'), `canceled: no court or money ${JSON.stringify(facts.canceled)}`);
      if (NEW) {
        const bar = await row(p, 'canceled').evaluate((r) => ({
          words: [...r.querySelectorAll('.nh-bar > .hw-btn')].map((e) => { const c = e.cloneNode(true); c.querySelectorAll('.sr-only').forEach((x) => x.remove()); return c.textContent.trim(); }),
          sizes: [...r.querySelectorAll('.nh-bar > .hw-btn')].map((e) => `${Math.round(e.offsetWidth)}x${e.offsetHeight}`),
          icons: [...r.querySelectorAll('.nh-bar > .hw-btn > svg')].map((e) => e.getBoundingClientRect().width),
          looks: [...r.querySelectorAll('.nh-bar > .hw-btn')].map((e) => { const c = getComputedStyle(e); return `${c.backgroundColor} ${c.borderTopColor} ${c.borderRadius} ${c.fontSize}`; }),
          money: (() => { const c = getComputedStyle(document.querySelector('#session-nonum .hw-paid')); return `${c.backgroundColor} ${c.borderTopColor} ${c.borderRadius} ${c.fontSize}`; })(),
          corner: r.querySelectorAll('.hw-head .hw-gear, .hw-head .hw-btns').length,
        }));
        assert(JSON.stringify(bar.words) === JSON.stringify(['Edit note', 'Players']) && bar.sizes[0] === bar.sizes[1] && /x44$/.test(bar.sizes[0]) && bar.icons.every((w) => w === 19) && bar.looks.every((l) => l === bar.money) && bar.corner === 0, `canceled row: ${JSON.stringify(bar)}`);
        await row(p, 'canceled').locator('[data-note-btn]').click();
        await p.page.locator('dialog.cn-sheet[open]').waitFor();
        assert((await p.page.locator('.cn-box').inputValue()) === 'Snow storm, roads are bad', 'the note sheet, filled');
        await p.page.keyboard.press('Escape');
        await p.page.locator('dialog[open]').waitFor({ state: 'detached' });
        await row(p, 'canceled').locator('[data-players-btn]').click();
        await p.page.locator('dialog[open]').waitFor();
        assert(/Vic/.test(await p.page.locator('dialog[open]').innerText()), 'the players list');
        await p.page.keyboard.press('Escape');
        await p.page.locator('dialog[open]').waitFor({ state: 'detached' });
        assert((await p.page.locator('article#session-canceled').count()) === 1, 'the buttons did not fold it');
        await row(p, 'canceled').locator('.hw-time').click();
        await p.page.locator('div#session-canceled.hv2-short').waitFor();
        assert((await row(p, 'canceled').locator('button, a, .hw-btns').count()) === 0, 'closed: no buttons');
      }
      assert(facts.tonight.day === 'yes' && !facts.nonum.day && facts.tmrw.all === 'yes', 'the game day and all paid colors');
      assert((await row(p, 'book').locator('a.hw-book').getAttribute('target')) === '_blank', 'Book opens the booking page');
      // The taps.
      await row(p, 'tmrw').locator('.hw-court').click();
      await p.page.locator('dialog[open]').waitFor();
      await p.page.keyboard.press('Escape');
      await p.page.locator('dialog[open]').waitFor({ state: 'detached' });
      await row(p, 'tmrw').locator('.hw-paid').click();
      await p.page.locator('dialog[open]').waitFor();
      await p.page.keyboard.press('Escape');
      await p.page.locator('dialog[open]').waitFor({ state: 'detached' });
      await row(p, 'nonum').locator('.hw-gear button').first().click();
      const menu = p.page.locator(NEW ? 'dialog.gm-sheet[open]' : '.menu-pop');
      await menu.waitFor();
      // The menu lies over the rows under it: every item is the thing you would tap.
      const covered = await menu.evaluate((m) => [...m.querySelectorAll('button, a')].filter((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.bottom < innerHeight - 90 && r.width > 2 && !e.contains(t); }).map((e) => e.textContent));
      assert(covered.length === 0, `covered: ${covered}`);
      await p.page.keyboard.press('Escape');
      assert((await p.page.locator('article#session-nonum').count()) === 1, 'the gear did not fold it');
      assert(!p.errors.length, p.errors.join('; '));
      await p.ctx.close();
    });

    await check('B canceled: this week it starts open; "Court didn’t open" has no note to edit', async () => {
      if (!NEW) return;
      const off = { flags: { canceled: true }, over: { status: 'canceled', cancelReason: 'Holiday' } };
      const p = await home({ sessions: [game(base, 'cwk', '2026-12-30', '19:30', { n: 3, ...off }), game(base, 'shut', '2026-12-31', '19:30', { n: 3, flags: { canceled: true }, over: { status: 'canceled', courtState: 'not_opened' } })], width: 375 });
      for (const [id, words] of [['cwk', ['Edit note', 'Players']], ['shut', ['Players']]]) {
        const got = await row(p, id).locator('.nh-bar > .hw-btn > span:not(.sr-only)').allInnerTexts();
        assert((await p.page.locator(`article#session-${id}`).count()) === 1 && JSON.stringify(got) === JSON.stringify(words), `${id}: ${got}`);
        const right = await row(p, id).evaluate((r) => Math.round(r.getBoundingClientRect().right - r.querySelector('.nh-bar .hw-gear').getBoundingClientRect().right));
        assert(right === 12, `${id}: the gear stays at the right end (${right})`);
      }
      await p.ctx.close();
    });

    await check('C Zip 207 fixes: an afternoon game says "Cancel court by" the day before; an evening game does not', async () => {
      // Tue Dec 29, 7:00 AM: both games are tomorrow.
      const p = await home({ all: true, sessions: [game(base, 'early', '2026-12-30', '14:00', { n: 4, court: 3 }), game(base, 'eve', '2026-12-30', '19:30', { n: 4, court: 4 })] });
      assert(flat(await row(p, 'early').locator('[data-cancel-by]').innerText()) === 'Cancel court by 2:00 AM', flat(await row(p, 'early').innerText()));
      assert((await row(p, 'eve').locator('[data-cancel-by]').count()) === 0, 'an evening game says it on its own day only');
      await p.ctx.close();
    });

    await check('C Zip 207 fixes: every button on an open row is 44 px to tap', async () => {
      const p = await home({ all: true });
      const small = await p.page.evaluate(() =>
        [...document.querySelectorAll('.hw-openrow .hw-btns :is(button, a)')].flatMap((b) => {
          b.scrollIntoView({ block: 'center' });
          const r = b.getBoundingClientRect();
          if (r.height >= (b.closest('.nh') ? 43.9 : 46)) return [];
          const mine = (y) => b.contains(document.elementFromPoint(r.left + r.width / 2, y));
          return mine(r.top - 0.9) && mine(r.bottom + 0.9) ? [] : [b.getAttribute('aria-label') || b.textContent];
        }),
      );
      assert(!small.length, `under 44 px: ${small}`);
      await p.ctx.close();
    });

    await check('C Zip 216: "Cancel court by" goes at 5 in (1 court) and 9 in (2 courts)', async () => {
      // Tue Dec 29, 7:00 AM: all tomorrow afternoon, so the line is due today. Guests count: the host, the organizer and 2 guests make 4.
      const at = (id, hm, n, courts, guests) => game(base, id, '2026-12-30', hm, { n, courts, court: 3, ...(courts === 2 ? { court2: 4 } : {}), ...(guests ? { guests } : {}) });
      const list = [at('four', '14:00', 4, 1), at('five', '14:10', 5, 1), at('eight', '14:20', 8, 2), at('nine', '14:30', 9, 2), at('guest', '14:40', 3, 1, ['Mia', 'Ken'])];
      const shows = async (p) => {
        const got = {};
        for (const g of list) got[g.id] = await row(p, g.id).locator('[data-cancel-by]').count();
        return JSON.stringify(got);
      };
      const p = await home({ all: true, sessions: list });
      if (NEW) assert((await shows(p)) === JSON.stringify({ four: 1, five: 0, eight: 1, nine: 0, guest: 0 }), await shows(p));
      else assert((await shows(p)) === JSON.stringify({ four: 1, five: 1, eight: 1, nine: 1, guest: 1 }), await shows(p));
      await p.ctx.close();
    });

    await check('C nothing a card could show is gone', async () => {
      const p = await home({ all: true });
      const t = async (id) => flat(await row(p, id).innerText());
      const tonight = await t('tonight');
      for (const w of ['TONIGHT', '7:30 PM', 'Bring water', 'Late drop Mo 2:30 PM, Jude 2:30 PM', 'Cancel court by 7:30 AM', '3 of 5 confirmed', 'Text Dan', 'Text Christopher']) assert(tonight.includes(w), `${w}: ${tonight}`);
      assert((await row(p, 'tonight').locator('a[href^="sms:"]').count()) === 2, 'the Text links');
      const tmrw = await t('tmrw');
      for (const w of ['TMRW', '10:30 AM', 'hours confirmed?', 'Yes', '3 going, 1 more needed', 'Edit', 'Cancel', 'Keep']) assert(tmrw.includes(w), `${w}: ${tmrw}`);
      assert(/New Year’s Eve/.test(await t('nonum')), 'the confirmed holiday');
      const c = await t('canceled');
      for (const w of ['Canceled - Snow storm, roads are bad', 'Was the big one', 'Not shown to players']) assert(c.includes(w), `${w}: ${c}`);
      assert(/1\.5 hr game · \$11 each/.test(await t('short')), await t('short'));
      assert(/Vic \+ Mia \(guest\) \+ Ken \(guest\)/.test(await t('short')), 'guests beside their host');
      assert(/Nobody in yet/.test(await t('empty')), 'nobody in');
      assert(/^Tue, Jan 5, 7:30 PM/.test(flat(await row(p, 'later').locator('h2').textContent())), 'the heading a screen reader hears');
      assert(/2 courts/.test(await row(p, 'two').locator('h2').textContent()), 'two courts are read out');
      await p.ctx.close();
    });

    await check('D the sync off: status, In / Out and directions stay', async () => {
      const p = await home({ all: true, sync: false });
      for (const id of ['tonight', 'nonum', 'book', 'full']) {
        const r = row(p, id);
        assert((await r.locator('.r86-status').count()) === 1 && (await r.locator('.r86-inout').count()) === 1 && (await r.locator('.r86-dir').count()) === 1, id);
      }
      assert(/Booking opens/.test(await row(p, 'later').innerText()), 'the day booking opens');
      await p.ctx.close();
    });

    await check('E the balls: 1 to 12 on one line, never under the buttons', async () => {
      for (const from of [1, 7]) {
        const list = Array.from({ length: 6 }, (_, i) => game(base, `n${from + i}`, `2027-01-0${4 + i > 9 ? 9 : 4 + i}`, `${10 + i}:00`, { n: from + i, court: 3 }));
        const p = await home({ sessions: list, all: true, width: 390 });
        const bad = await p.page.evaluate(() =>
          [...document.querySelectorAll('.hw-row')].flatMap((r) => {
            const balls = [...r.querySelectorAll('.hw-balls .dots > *')].map((x) => x.getBoundingClientRect());
            const n = Number(r.id.replace('session-n', ''));
            const w = balls.at(-1).right - balls[0].left;
            const line = new Set(balls.map((x) => Math.round(x.top))).size;
            return balls.length === Math.max(4, n) && w <= (n <= 4 ? 87.5 : 80.5) && line === 1 && balls.every((x) => Math.abs(x.width - 15) < 0.6) && (r.querySelector('.nh-bar') ? balls[0].bottom <= r.querySelector('.nh-bar').getBoundingClientRect().top - 4 : balls.at(-1).right <= r.querySelector('.hw-btns').getBoundingClientRect().left - 4) ? [] : [`${n}: ${balls.length} balls, ${w} px, ${line} lines, ${balls[0].width}`];
          }),
        );
        assert(!bad.length, bad.join('; '));
        await p.ctx.close();
      }
    });

    await check('F every width, light and dark, text size: nothing cut, overlapping or past the card', async () => {
      const bad = [];
      for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [375, 'light'], [390, 'dark'], [390, 'light'], [420, 'light'], [420, 'dark']]) {
        const p = await home({ all: true, width, scheme });
        for (const size of ['100%', '150%', '200%']) {
          await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
          await p.page.waitForTimeout(200);
          const out = await p.page.evaluate(() => {
            const o = [];
            if (document.documentElement.scrollWidth > innerWidth) o.push(`page ${document.documentElement.scrollWidth} wide`);
            for (const r of document.querySelectorAll('.hw-row')) {
              const R = r.getBoundingClientRect();
              const id = r.id.replace('session-', '');
              const els = [...r.querySelectorAll('.hw-btn, .hw-gear, .hw-date, .hw-time, .hw-balls .dots, .hw-names, .hw-note, .late-line, .r86-cancel-by, .hw-line')].map((e) => [e, e.getBoundingClientRect()]);
              for (const [e, b] of els) if (b.right > R.right - 8 || b.left < R.left + 8 || b.bottom > R.bottom - 6 || b.top < R.top + 6) o.push(`${id}: ${e.className} past the row`);
              for (let i = 0; i < els.length; i++)
                for (let j = i + 1; j < els.length; j++) {
                  const [ea, a] = els[i];
                  const [eb, b] = els[j];
                  if (ea.contains(eb) || eb.contains(ea)) continue;
                  if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) o.push(`${id}: ${ea.className} over ${eb.className}`);
                }
              for (const e of r.querySelectorAll('.hw-btn')) {
                const b = e.getBoundingClientRect();
                for (const c of e.querySelectorAll('svg, span:not(.sr-only):not(.sr-only *)')) {
                  const x = c.getBoundingClientRect();
                  if (x.left < b.left + 1 || x.right > b.right - 1) o.push(`${id}: ${e.className} cuts its words`);
                }
              }
            }
            return [...new Set(o)];
          });
          bad.push(...out.map((x) => `${width} ${scheme} ${size} ${x}`));
          if (size === '100%') await p.page.screenshot({ path: path.join(SHOTS, `home-${width}-${scheme}.png`), fullPage: true });
        }
        if (p.errors.length) bad.push(`${width} ${scheme}: ${p.errors.join('; ')}`);
        await p.ctx.close();
      }
      assert(!bad.length, `${bad.length}: ${bad.slice(0, 12).join(' | ')}`);
    });

    await check('I one line at 420, 390 and 375, with room to spare; 320 may take two rows', async () => {
      const list = [4, 5, 9, 12].map((n, i) => game(base, `o${n}`, `2027-01-0${4 + i}`, ['12:30', '10:30', '19:30', '22:00'][i], { n, court: 16, paid: n - 2 }));
      list.push(game(base, 'o2c', '2027-01-08', '12:30', { n: 12, courts: 2, court: 15, court2: 16, paid: 10 }), game(base, 'obk', '2027-01-09', '12:30', { n: 4, needs: true }));
      for (const width of [420, 390, 375, 320]) {
        const p = await home({ sessions: list, all: true, width, scheme: width === 390 ? 'dark' : 'light' });
        const rows = await p.page.evaluate(() =>
          [...document.querySelectorAll('.hw-openrow')].map((r) => {
            const box = (e) => e.getBoundingClientRect();
            const head = box(r.querySelector('.hw-head'));
            const btns = [...r.querySelectorAll('.hw-btns > .hw-btn, .hw-btns > .hw-gear')].map(box);
            const when = box(r.querySelector('.hw-when'));
            const range = document.createRange();
            range.selectNodeContents(r.querySelector('.hw-time'));
            const balls = [...r.querySelectorAll('.hw-balls .dots > *')].map(box);
            const used = Math.max(range.getBoundingClientRect().right, balls.at(-1).right);
            return { id: r.id, tops: new Set(btns.map((b) => Math.round(b.top))).size, under: btns[0].top >= when.bottom - 1, slack: Math.round((btns[0].left - used) * 10) / 10, over: btns.at(-1).right - head.right, cut: [...r.querySelectorAll('.hw-btns > .hw-btn')].some((e) => { const o = box(e); return [...e.querySelectorAll(':scope > :not(.sr-only)')].some((c) => box(c).left < o.left + 4 || box(c).right > o.right - 4); }), h: Math.round(btns[0].height) };
          }),
        );
        console.log(`        ${width}: least room ${Math.min(...rows.map((r) => r.slack))} px`);
        for (const r of rows) {
          assert((r.tops === 1 || (NEW && width < 375)) && r.over <= 0.5, `${width} ${JSON.stringify(r)}`);
          if (NEW) assert(r.under && !r.cut && r.h === 44, `${width} ${JSON.stringify(r)}`);
          else if (width >= 375) assert(!r.under && r.slack >= 4, `${width} ${JSON.stringify(r)}`);
        }
        await p.page.screenshot({ path: path.join(SHOTS, `oneline-${width}.png`), fullPage: true });
        await p.ctx.close();
      }
    });

    await check('J a closed game that is not open for booking shows its names', async () => {
      const p = await home();
      const t = await row(p, 'later').innerText();
      assert(/Vic/.test(t) && !/Booking opens/.test(t), t);
      assert(/Booking opens/.test(await row(p, 'later').getAttribute('aria-label')), 'still read out');
      await p.ctx.close();
    });

    await check('G the saved first view is the loaded page', async () => {
      const p = await home();
      const look = () => p.page.evaluate(() => [...document.querySelectorAll('.hw-week, .hw-row, .hw-btn, .hw-date, .hw-time, .hw-balls, .hw-names, .hw-note, .topbar .mode-btn')].map((e) => { const r = e.getBoundingClientRect(); return `${e.className} ${[r.left, r.top + scrollY, r.width, r.height].map(Math.round)} ${e.textContent}`; }).join('\n'));
      await p.page.reload();
      await p.page.locator('.hw-week').first().waitFor();
      await p.page.waitForTimeout(600);
      const loaded = await look();
      let go;
      p.hold = new Promise((r) => (go = r));
      await p.page.reload();
      await p.page.locator('.hw-week').first().waitFor({ timeout: 5000 });
      await p.page.waitForTimeout(600);
      const saved = await look();
      go();
      const a = loaded.split('\n');
      const s = saved.split('\n');
      assert(a.length > 40 && loaded === saved, `differs: ${a.filter((x, i) => x !== s[i]).slice(0, 3).join(' | ')} // ${s.filter((x, i) => x !== a[i]).slice(0, 3).join(' | ')}`);
      await p.ctx.close();
    });

    await check('K the switch off is the look before Zip 215', async () => {
      const p = await home({ all: true, look: false, width: 420 });
      const f = await p.page.evaluate(() => ({
        n: document.querySelectorAll('.nh, .nh-bar, .nh-note, .nh-game').length,
        tile: document.querySelector('.hw-date .tile').offsetWidth,
        btn: [...document.querySelectorAll('.hw-openrow .hw-btns > .hw-btn')].map((e) => e.offsetHeight),
        beside: [...document.querySelectorAll('.hw-openrow .hw-btns')].every((e) => e.parentElement.classList.contains('hw-head')),
      }));
      assert(f.n === 0 && f.tile === 58 && f.beside && f.btn.every((h) => h === 42), JSON.stringify(f));
      // Zip 216's "enough people" rule is the new look's only: off, the 7 in on 2 courts and a full 1 court game keep the line.
      const full = await home({ all: true, look: false, sessions: [game(base, 'full1', '2026-12-30', '14:00', { n: 6, court: 3 })] });
      assert((await row(full, 'full1').locator('[data-cancel-by]').count()) === 1, 'switch off: the line as before');
      await full.ctx.close();
      await row(p, 'nonum').locator('.hw-gear button').first().click();
      await p.page.locator('.menu-pop[role=menu]').waitFor();
      assert((await p.page.locator('.gm').count()) === 0 && /Undo hours confirmed/.test(await p.page.locator('.menu-pop').innerText()), 'the pop-up menu as it was');
      await p.ctx.close();
    });

    await check('H the header: the round eye button opens View as', async () => {
      for (const width of [320, 420]) {
        const p = await home({ width });
        const g = await p.page.evaluate(() => [...document.querySelectorAll('.topbar .mode-btn')].map((e) => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label'), w: r.width, h: r.height, x: r.left, r: r.right, text: e.textContent.trim() }; }));
        assert(g.length === 2 && g[0].name === 'View as' && g[0].text === '' && g[0].w === g[1].w && g[0].h === g[1].h && g[0].w >= 44 && g[0].r <= g[1].x + 9, JSON.stringify(g));
        await p.page.getByRole('button', { name: 'View as' }).click();
        await p.page.locator('dialog[open]').waitFor();
        await p.ctx.close();
      }
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip197: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
