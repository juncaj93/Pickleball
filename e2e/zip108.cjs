/* Zip 108 (🎾108.badges, Alex's pictures 1 and 2): the green number on the History tab, and Home's red badge in the same spot.
 *
 *   node e2e/zip108.cjs                  (ZIP108_ONLY=A,B runs some)
 *
 * The preview's calm world on a local server, the organizer's phone.
 *   A   "108: new activity" (the Tournament test stage, through the API, its `seen` saved on this phone as the page saves it): a green 3 on
 *       History (Vic, Wren, Zoe; Alex's own entry never counts), screen readers hear "3 new in History" after the tab's name.
 *   B   Opening History hides it at once; History's NEW group shows the four (three green); leaving keeps it gone; a reload keeps it gone.
 *   C   Something new after that (a player's own tap): the badge comes back with 1 on the next check, with no new kind of request (only the
 *       dashboard and the version check), and the dashboard call carries ?seen=.
 *   D   "108: all caught up": no badge. A phone with no last-seen time: it is set to the server's now, no badge (and the first dashboard call
 *       has no ?seen=).
 *   E   View as: no tab bar, no badge.
 *   F   The look: 320 / 375 / 390 / 420 / 440, text 100 / 125 / 150 %, light and dark, with one badge, both, 2 digits and 9+: Home and History
 *       badges 19 px tall, the same size and the same place on their icons (left edge 9 px right of the icon's center), the top above the
 *       bar's top edge, the icon not covered, nothing clipped, the ring the bar's color, tab labels on one line, "9+" not cut, the page never
 *       wider than the screen, no script errors. Home red, History green (#1e6a48 light, #237a52 dark).
 * Screenshots: .data/zip108-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, sleep, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip108-shots');
const ONLY = process.env.ZIP108_ONLY || '';
let passed = 0;
let failed = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((x) => name.split(' ')[0] === x)) return;
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 8).join('\n        ')}`);
  }
}

const KEY = 'pb_history_seen';
const badge = (page, which) =>
  page.evaluate((w) => {
    const b = document.querySelector(`[data-tab-badge="${w}"]`);
    return b ? b.textContent.trim() : null;
  }, which);
const tabName = (page, label) =>
  page.evaluate((l) => {
    const btn = [...document.querySelectorAll('.tabbar button')].find((x) => x.textContent.includes(l));
    // What a screen reader hears: every text node not inside aria-hidden.
    const walk = (n) => (n.nodeType === 3 ? n.textContent : n.getAttribute && n.getAttribute('aria-hidden') === 'true' ? '' : [...n.childNodes].map(walk).join(''));
    return walk(btn).replace(/\s+/g, ' ').trim();
  }, label);

/** Everything the look checks need about the bar and its badges. */
const barFacts = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.tabbar');
    const br = bar.getBoundingClientRect();
    const out = { barTop: br.top, barBg: getComputedStyle(bar).backgroundColor, tabs: [], badges: {} };
    for (const btn of bar.querySelectorAll('button')) {
      const label = [...btn.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      const range = document.createRange();
      const tn = [...btn.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      range.selectNodeContents(tn);
      const rects = [...range.getClientRects()];
      // The label's own width against its tab (a badge may reach past the tab; that is not a cut label).
      const bw = btn.getBoundingClientRect();
      out.tabs.push({ label, lines: new Set(rects.map((r) => Math.round(r.top))).size, cut: rects.some((r) => r.left < bw.left - 0.5 || r.right > bw.right + 0.5) });
    }
    for (const b of bar.querySelectorAll('[data-tab-badge]')) {
      const r = b.getBoundingClientRect();
      const ico = b.parentElement.querySelector('svg').getBoundingClientRect();
      const cs = getComputedStyle(b);
      // Anything between the badge and the page that would clip it.
      const clippers = [];
      for (let e = b.parentElement; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.overflow !== 'visible' || s.clipPath !== 'none') clippers.push(e.className || e.tagName);
      }
      out.badges[b.dataset.tabBadge] = {
        text: b.textContent.trim(),
        w: r.width,
        h: r.height,
        dx: r.left - (ico.left + ico.width / 2),
        dy: r.bottom - (ico.top + ico.height / 2),
        top: r.top,
        // The drawn glyph (its strokes), not the icon's square box: the badge may sit over the box's empty corner, never over a line.
        coversIcon: (() => {
          const svg = b.parentElement.querySelector('svg');
          const vb = svg.viewBox.baseVal;
          const k = ico.width / (vb && vb.width ? vb.width : ico.width);
          const sw = (parseFloat(getComputedStyle(svg).strokeWidth) || 2) * k;
          // Every point along every shape's outline, in screen pixels; covered when one sits inside the badge (with half the stroke).
          for (const el of svg.querySelectorAll('path, circle, line, polyline, rect, ellipse, polygon')) {
            if (typeof el.getTotalLength !== 'function') continue;
            const len = el.getTotalLength();
            for (let i = 0; i <= 80; i++) {
              const pt = el.getPointAtLength((len * i) / 80);
              const x = ico.left + (pt.x - (vb ? vb.x : 0)) * k;
              const y = ico.top + (pt.y - (vb ? vb.y : 0)) * k;
              if (x + sw / 2 > r.left + 2 && y - sw / 2 < r.bottom - 2) return true; // the ring (2 px) may touch a line's edge
            }
          }
          return false;
        })(),
        cut: b.scrollWidth > b.clientWidth + 1,
        bg: cs.backgroundColor,
        color: cs.color,
        ring: cs.boxShadow,
        clippers,
        // On top everywhere (another tab, its green pill, the glide): points just inside the badge hit the badge.
        onTop: (() => {
          b.style.pointerEvents = 'auto';
          const pts = [[r.left + 4, r.top + r.height / 2], [r.right - 4, r.top + r.height / 2], [r.left + r.width / 2, r.top + 3], [r.left + r.width / 2, r.bottom - 3]];
          const ok = pts.every(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit === b || b.contains(hit);
          });
          b.style.pointerEvents = '';
          return ok;
        })(),
      };
    }
    out.wide = document.documentElement.scrollWidth > window.innerWidth;
    return out;
  });

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  // Sun Nov 29, 2026, 3 PM Eastern (a quiet Sunday afternoon; games this week, next week and later in the calm world).
  const NOW = Date.parse('2026-11-29T20:00:00.000Z');
  const b = await boot({ name: 'zip108', port: Number(process.env.E2E_PORT) || 5508, seedIso: '2026-11-29T19:00:00.000Z', nowMs: NOW });
  const BASE = b.BASE;

  /** The organizer's phone with this phone's History last-seen time set (null: none yet), on admin Home. */
  async function adminWith(seen, opts = {}) {
    const p = await b.newPage({ ...opts, organizer: true });
    const calls = [];
    p.page.on('request', (r) => {
      if (r.url().includes('/api/')) calls.push(new URL(r.url()).pathname + new URL(r.url()).search);
    });
    if (seen !== null) await p.ctx.addInitScript(([k, v]) => {
      if (!sessionStorage.getItem('z108-set')) {
        localStorage.setItem(k, v);
        sessionStorage.setItem('z108-set', '1');
      }
    }, [KEY, seen]);
    await p.page.goto(`${BASE}/admin`);
    await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
    await p.page.waitForTimeout(1200);
    return { ...p, calls };
  }
  const tab = (page, label) => page.locator('.tabbar button', { hasText: label }).click();

  await check('A "108: new activity": a green 3 on History; screen readers hear it after the name', async () => {
    const made = await b.stage('zip108_new');
    assert(typeof made.seen === 'string', 'the stage answers seen');
    const p = await adminWith(made.seen);
    assert((await badge(p.page, 'history')) === '3', `History badge: ${await badge(p.page, 'history')}`);
    const name = await tabName(p.page, 'History');
    assert(name === 'History 3 new in History', `heard: "${name}"`);
    assert(p.calls.some((c) => c.startsWith('/api/admin/dashboard?seen=')), `the dashboard call carries seen: ${p.calls.join(', ')}`);
    await p.page.screenshot({ path: path.join(SHOTS, 'A-new-activity-390-light.png') });
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('B opening History hides it at once and it stays gone (leave, reload)', async () => {
    const made = await b.stage('zip108_new');
    const p = await adminWith(made.seen);
    assert((await badge(p.page, 'history')) === '3', 'starts at 3');
    await tab(p.page, 'History');
    assert((await badge(p.page, 'history')) === null, 'gone at once on History');
    await p.page.locator('[data-divider="new"]').waitFor({ timeout: 15000 });
    const fresh = await p.page.evaluate(() => {
      const list = document.querySelector('[aria-label="New activity"]');
      return { n: list.querySelectorAll('li').length, green: list.querySelectorAll('li[data-by-other]').length };
    });
    assert(fresh.n === 4 && fresh.green === 3, `NEW group ${JSON.stringify(fresh)}`);
    await tab(p.page, 'Home');
    assert((await badge(p.page, 'history')) === null, 'gone right after leaving');
    await p.page.waitForTimeout(6500);
    assert((await badge(p.page, 'history')) === null, 'still gone after a check');
    await p.page.reload();
    await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
    await p.page.waitForTimeout(1500);
    assert((await badge(p.page, 'history')) === null, 'still gone after a reload');
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('C something new after that: the badge comes back with 1 on the next check; no new kind of request', async () => {
    const made = await b.stage('zip108_new');
    const p = await adminWith(made.seen);
    await tab(p.page, 'History');
    await p.page.locator('[data-divider="new"]').waitFor({ timeout: 15000 });
    await tab(p.page, 'Home');
    await p.page.waitForTimeout(800);
    const dash = await b.call('GET', '/api/admin/dashboard');
    const game = dash.sessions.find((s) => Date.parse(s.startsAt) > NOW + 2 * 86400_000 && !s.state.flags.canceled && !s.roster.some((r) => r.name === 'Parker' && r.status === 'confirmed'));
    assert(game, 'a game to join');
    const parker = await b.phone('Parker');
    const j = await parker.post(`/api/sessions/${game.id}/join`, {});
    assert(j.ok, `join: ${j.status} ${JSON.stringify(j.body)}`);
    let got = null;
    for (let i = 0; i < 24 && got !== '1'; i++) {
      await sleep(500);
      got = await badge(p.page, 'history');
    }
    assert(got === '1', `after Parker's tap: ${got}`);
    const kinds = new Set(p.calls.map((c) => c.split('?')[0]).filter((c) => c.startsWith('/api/admin/')));
    const unknown = [...kinds].filter((k) => !['/api/admin/dashboard', '/api/admin/version', '/api/admin/activity'].includes(k));
    assert(unknown.length === 0, `other calls: ${unknown.join(', ')}`);
    await parker.post(`/api/sessions/${game.id}/withdraw`, {});
    assert(p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  });

  await check('D "108: all caught up": no badge; a phone with no last-seen time starts now, no badge', async () => {
    const made = await b.stage('zip108_caught_up');
    const p = await adminWith(made.seen);
    assert((await badge(p.page, 'history')) === null, `caught up: ${await badge(p.page, 'history')}`);
    await p.page.screenshot({ path: path.join(SHOTS, 'D-caught-up-390-light.png') });
    await p.ctx.close();
    const q = await adminWith(null);
    const first = q.calls.find((c) => c.startsWith('/api/admin/dashboard'));
    assert(first === '/api/admin/dashboard', `first call: ${first}`);
    const seen = await q.page.evaluate((k) => localStorage.getItem(k), KEY);
    assert(seen && Math.abs(Date.parse(seen) - NOW) < 5 * 60_000, `seen set to now: ${seen}`);
    assert((await badge(q.page, 'history')) === null, 'no badge on a new phone');
    await q.page.reload();
    await q.page.locator('.tabbar').waitFor({ timeout: 30000 });
    await q.page.waitForTimeout(1200);
    assert(q.calls.some((c) => c.startsWith('/api/admin/dashboard?seen=')), 'the next load sends it');
    assert((await badge(q.page, 'history')) === null, 'still none (nothing new since)');
    await q.ctx.close();
  });

  await check('E View as: no tab bar and no badge', async () => {
    const made = await b.stage('zip108_new');
    const p = await adminWith(made.seen);
    // (C's Parker taps are at the same frozen clock time, so the number here can be more than 3.)
    assert(/^[1-9]/.test((await badge(p.page, 'history')) || ''), 'the badge first');
    await p.page.locator('.topbar-btn', { hasText: 'View as' }).click();
    await p.page.locator('dialog .name-grid button', { hasText: 'Vic' }).click();
    await p.page.waitForTimeout(1500);
    assert((await p.page.locator('.tabbar').count()) === 0, 'no tab bar in View as');
    assert((await p.page.locator('[data-tab-badge]').count()) === 0, 'no badge in View as');
    await p.ctx.close();
  });

  await check('F the look: sizes, text 100/125/150 %, light and dark; one badge, both, 2 digits, 9+', async () => {
    const made = await b.stage('zip108_new');
    const problems = [];
    const HIST = { light: 'rgb(30, 106, 72)', dark: 'rgb(35, 122, 82)' };
    // Each case: what History's count and Home's count should be (the dashboard answer adjusted in the browser: a look check).
    const cases = [
      { name: 'history-only', history: 3, home: 0 },
      { name: 'both', history: 3, home: 5 },
      { name: 'two-digits', history: 3, home: 12 },
      { name: '9plus', history: 10, home: 2 },
    ];
    // Motion on (as on live: "Animations, organizer") and off (a phone set to reduce motion).
    for (const [scheme, motion] of [['light', 'reduce'], ['dark', 'reduce'], ['light', 'no-preference'], ['dark', 'no-preference']]) {
      for (const width of [320, 375, 390, 420, 440]) {
        const p = await b.newPage({ organizer: true, width, scheme, reducedMotion: motion });
        let mode = cases[0];
        await p.page.route('**/api/admin/dashboard*', async (route) => {
          const res = await route.fetch();
          const d = await res.json();
          if (typeof d.historySeen === 'string') d.historyNew = mode.history;
          // Home's red number: N cash out requests (each one is a "needs attention" item on Home).
          d.refundRequests = Array.from({ length: mode.home }, (_, i) => ({ id: `z108-r${i}`, playerId: d.players[i % d.players.length].id, name: d.players[i % d.players.length].name, cents: 300, createdAt: d.now, venmo: null }));
          d.sessions = d.sessions.map((s) => ({ ...s, state: { ...s.state, flags: { ...s.state.flags, bookingPromptDue: false } } }));
          await route.fulfill({ response: res, json: d });
        });
        await p.ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, made.seen]);
        // Motion runs: the organizer screens' private test link (the fake world has the switch off; live has it on).
        await p.page.goto(`${BASE}/admin${motion === 'reduce' ? '' : '?motionadmin=on'}`);
        await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
        for (const c of cases) {
          mode = c;
          await p.page.reload();
          await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
          await p.page.waitForTimeout(700);
          // The neighbor's green "you are here" pill beside a badge that reaches past its tab: Players (after Home), Settings (after History).
          if (c.name === 'two-digits') await p.page.locator('.tabbar button', { hasText: 'Players' }).click();
          if (c.name === '9plus') await p.page.locator('.tabbar button', { hasText: 'Settings' }).click();
          await p.page.waitForTimeout(250);
          for (const size of ['100%', '125%', '150%']) {
            await p.page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
            await p.page.waitForTimeout(120);
            const f = await barFacts(p.page);
            const at = `${scheme} ${motion === 'reduce' ? 'still' : 'motion'} ${width} ${size} ${c.name}`;
            const hb = f.badges.history;
            const mb = f.badges.home;
            if (!hb) problems.push(`${at}: no History badge`);
            else if (hb.text !== (c.history > 9 ? '9+' : String(c.history))) problems.push(`${at}: History says ${hb.text}`);
            if (c.home > 0 && !mb) problems.push(`${at}: no Home badge`);
            if (c.home === 0 && mb) problems.push(`${at}: a Home badge with nothing to do`);
            for (const [which, x] of Object.entries(f.badges)) {
              if (Math.abs(x.h - 19) > 0.6) problems.push(`${at} ${which}: ${x.h} px tall`);
              if (Math.abs(x.dx - 9) > 1) problems.push(`${at} ${which}: left edge ${x.dx.toFixed(1)} px from the icon's center`);
              if (Math.abs(x.dy + 4.5) > 1) problems.push(`${at} ${which}: bottom ${x.dy.toFixed(1)} px from the icon's center`);
              if (!(x.top < f.barTop - 2)) problems.push(`${at} ${which}: not above the bar's top edge (${x.top.toFixed(1)} vs ${f.barTop.toFixed(1)})`);
              if (x.coversIcon) problems.push(`${at} ${which}: covers the icon`);
              if (x.cut) problems.push(`${at} ${which}: "${x.text}" cut`);
              if (x.clippers.length) problems.push(`${at} ${which}: clipped by ${x.clippers.join(' | ')}`);
              if (!x.onTop) problems.push(`${at} ${which}: something is drawn over it`);
              if (!/0px 0px 0px 2px/.test(x.ring)) problems.push(`${at} ${which}: ring ${x.ring}`);
            }
            if (hb && hb.bg !== HIST[scheme]) problems.push(`${at}: History green ${hb.bg}`);
            if (hb && hb.color !== 'rgb(255, 255, 255)') problems.push(`${at}: History digits ${hb.color}`);
            // Home stays red: today's red in light (white digits), the picture's red in dark (white digits).
            const RED = { light: ['rgb(161, 28, 28)', 'rgb(255, 255, 255)'], dark: ['rgb(200, 55, 45)', 'rgb(255, 255, 255)'] };
            if (mb && (mb.bg !== RED[scheme][0] || mb.color !== RED[scheme][1])) problems.push(`${at}: Home red ${mb.bg} on ${mb.color}`);
            if (mb && hb && (Math.abs(mb.h - hb.h) > 0.5 || Math.abs(mb.dx - hb.dx) > 0.5 || Math.abs(mb.dy - hb.dy) > 0.5 || Math.abs(mb.top - hb.top) > 0.5))
              problems.push(`${at}: Home and History badges differ ${JSON.stringify([mb, hb].map((x) => [x.h, x.dx, x.dy, x.top]))}`);
            for (const t of f.tabs) {
              if (t.lines !== 1) problems.push(`${at}: "${t.label}" on ${t.lines} lines`);
              if (t.cut) problems.push(`${at}: "${t.label}" cut`);
            }
            if (f.wide) problems.push(`${at}: the page is wider than the screen`);
            if ((width === 390 || width === 320) && size === '100%' && c.name !== 'history-only')
              await p.page.screenshot({ clip: await p.page.evaluate(() => { const r = document.querySelector('.tabbar').getBoundingClientRect(); return { x: 0, y: r.top - 24, width: window.innerWidth, height: r.height + 30 }; }), path: path.join(SHOTS, `F-${c.name}-${width}-${scheme}${motion === 'reduce' ? '' : '-motion'}.png`) });
          }
          await p.page.evaluate(() => (document.documentElement.style.fontSize = ''));
        }
        if (motion !== 'reduce' && !(await p.page.evaluate(() => document.documentElement.getAttribute('data-motion') === 'on'))) problems.push(`${scheme} ${width}: motion did not turn on`);
        if (p.errors.length) problems.push(`${scheme} ${width}: script errors ${p.errors.join(' | ')}`);
        await p.ctx.close();
      }
    }
    assert(problems.length === 0, `${problems.length} problems:\n${problems.slice(0, 30).join('\n')}`);
  });

  console.log(`\nzip108: ${passed} passed, ${failed} failed`);
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
