/* Zip 158: the money pill on the organizer's Home game card is amber on game day while somebody confirmed still owes.
 *
 *   node e2e/zip158.cjs      (also run by npm run test:e2e -- zip158)
 *
 * Three states, light and dark, 390 px:
 *   - a game on a LATER day with people unpaid: gray (the old look);
 *   - tonight's game (game day) with at least one unpaid: amber (the site's warn tones), text readable (4.5 : 1);
 *   - tonight's game with everyone paid: the green "$" circle, as before.
 * Starts its own dev server with the fake group, clock set to Tue Nov 10, 7:20 PM Eastern.
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5458;
const BASE = `http://localhost:${PORT}`;
const SEED_ISO = '2026-11-11T00:20:00.000Z';
const NOW_MS = Date.parse(SEED_ISO);
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${String(err && err.message ? err.message : err).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 900)}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function liveVars() {
  const toml = readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  const top = toml.slice(toml.indexOf('[vars]'), toml.indexOf('[env.preview]'));
  const out = {};
  for (const m of top.matchAll(/^([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"/gm)) if (m[1] !== 'SITE_URL') out[m[1]] = m[2];
  return out;
}
const parseRgb = (s) => {
  const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(s || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const lum = (c) => {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

async function main() {
  const dbFile = path.join(ROOT, '.data', `zip158-${PORT}.sqlite`);
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-small-local.ts', '--', dbFile, SEED_ISO], { cwd: ROOT, encoding: 'utf8' });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, ...liveVars(), DEV_DB: dbFile, SETUP_TOKEN: 'zip158-setup-token-0123456789', DEV_CLOCK: '1', PREVIEW_CALM: 'on' },
    stdio: 'ignore',
    detached: true,
  });
  process.on('exit', () => {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) break;
    } catch {}
    await sleep(500);
  }
  await fetch(`${BASE}/__dev/clock`, { method: 'POST', body: JSON.stringify({ atMs: NOW_MS }) });
  const browser = await playwright.chromium.launch();

  async function phone(scheme) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA, reducedMotion: 'reduce' });
    await ctx.addInitScript(
      ({ delta }) => {
        const Real = Date;
        class Shifted extends Real {
          constructor(...x) {
            if (x.length === 0) super(Real.now() + delta);
            else super(...x);
          }
          static now() {
            return Real.now() + delta;
          }
        }
        window.Date = Shifted;
        try {
          localStorage.setItem('pb_games_filter', 'all');
        } catch {}
      },
      { delta: NOW_MS - Date.now() },
    );
    const r = await ctx.request.post(BASE + '/api/admin/login', { data: { pin: PIN }, headers: { Origin: BASE } });
    assert(r.ok(), 'organizer sign-in');
    return ctx;
  }

  // The world: tonight has several games. The first has someone unpaid; the last gets everybody paid. A game on a later day stays unpaid.
  const world = {};
  {
    const ctx = await phone('light');
    const api = (m, u, data) => ctx.request.fetch(BASE + u, { method: m, data: data ?? {}, headers: { Origin: BASE } });
    const dash = await (await api('GET', '/api/admin/dashboard')).json();
    const tonight = dash.sessions.filter((s) => s.startsAt >= '2026-11-11T00:00:00.000Z' && s.startsAt < '2026-11-11T05:00:00.000Z' && !s.state.flags.canceled).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const unpaidOf = (s) => s.roster.filter((r) => !r.isOrganizer && r.status === 'confirmed' && r.paymentStatus === 'unpaid');
    const owed = tonight.find((s) => unpaidOf(s).length > 0);
    assert(owed, 'a game tonight with somebody unpaid');
    const last = tonight[tonight.length - 1];
    for (const r of unpaidOf(last)) assert((await api('POST', `/api/admin/sessions/${last.id}/payment`, { playerId: r.playerId, paid: true, seen: r.moneySeen, cents: r.owesCents })).ok(), `mark ${r.name} paid`);
    world.dash = dash.sessions.filter((x) => x.startsAt >= '2026-11-12T00:00:00.000Z' && !x.state.flags.canceled && unpaidOf(x).length > 0).map((x) => x.id);
    const later = dash.sessions.find((s) => s.startsAt >= '2026-11-12T00:00:00.000Z' && s.startsAt < '2026-11-16T00:00:00.000Z' && !s.state.flags.canceled && unpaidOf(s).length > 0);
    assert(later, 'a later-day game with somebody unpaid');
    world.owedId = owed.id;
    world.paidId = last.id;
    world.laterId = later.id;
    assert(owed.id !== last.id, 'two different games tonight');
    await ctx.close();
  }

  for (const scheme of ['light', 'dark']) {
    const ctx = await phone(scheme);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin?alerts=all`);
    await page.locator('[data-r2-card]').first().waitFor({ timeout: 20000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    const read = (id) =>
      page.evaluate((id) => {
        const card = document.getElementById(`session-${id}`);
        const pill = card && card.querySelector('[data-paid-cell]');
        if (!pill) return null;
        const mark = pill.querySelector('.hw-dollar');
        const cs = getComputedStyle(pill);
        const r = pill.getBoundingClientRect();
        return { state: pill.getAttribute('data-paid-state'), gd: pill.getAttribute('data-gameday-owed'), bg: cs.backgroundColor, ink: cs.color, markBg: getComputedStyle(mark).backgroundColor, markInk: getComputedStyle(mark).color, w: r.width, h: r.height, text: pill.textContent.trim() };
      }, id);
    if (process.env.DBG) console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[data-r2-card]')].map((c) => [c.id, !!c.querySelector('[data-paid-cell]')]))), world);
    const shown = await page.evaluate(() => [...document.querySelectorAll('[data-r2-card]')].map((c) => c.id.replace('session-', '')));
    world.laterId = shown.find((id) => world.dash.includes(id)) || world.laterId;
    const states = { owed: await read(world.owedId), paid: await read(world.paidId), later: await read(world.laterId) };
    await check(`${scheme}: a later day with people unpaid stays gray`, async () => {
      const s = states.later;
      assert(s && s.state === 'owed' && !s.gd, `later-day pill: ${JSON.stringify(s)}`);
      assert(s.bg === states.paid.bg || s.bg !== states.owed.bg, 'later-day pill must not look like the amber one');
    });
    await check(`${scheme}: game day with somebody unpaid is amber, readable`, async () => {
      const s = states.owed;
      assert(s && s.state === 'owed' && s.gd === 'yes', `game-day pill: ${JSON.stringify(s)}`);
      const wantBg = await page.evaluate(() => {
        const d = document.createElement('div');
        d.style.background = 'var(--warn-bg)';
        d.style.color = 'var(--warn-fg)';
        document.body.appendChild(d);
        const cs = getComputedStyle(d);
        const o = { bg: cs.backgroundColor, fg: cs.color };
        d.remove();
        return o;
      });
      assert(s.bg === wantBg.bg && s.ink === wantBg.fg, `amber tones: got ${s.bg} / ${s.ink}, wanted ${wantBg.bg} / ${wantBg.fg}`);
      const c = contrast(parseRgb(s.ink), parseRgb(s.bg));
      assert(c >= 4.5, `text contrast ${c.toFixed(2)}`);
      const cm = contrast(parseRgb(s.markInk), parseRgb(s.bg)); // Zip 197: no circle, the "$" sits on the button
      assert(cm >= 4.5, `$ contrast ${cm.toFixed(2)}`);
    });
    await check(`${scheme}: game day with everyone paid is green, not amber`, async () => {
      const s = states.paid;
      assert(s && s.state === 'all' && !s.gd, `all-paid pill: ${JSON.stringify(s)}`);
      const rgb = parseRgb(s.markInk);
      assert(rgb[1] > rgb[0] && rgb[1] > rgb[2], `the $ should be green: ${s.markInk}`);
    });
    await check(`${scheme}: same size (text width aside), same words`, async () => {
      const a = states.owed;
      const l = states.later;
      assert(Math.abs(a.w - l.w) < 4 && Math.abs(a.h - l.h) < 1, `size ${a.w}x${a.h} vs ${l.w}x${l.h}`);
      assert(/^\$\s*\d+\/\d+$/.test(a.text.replace(/\s+/g, ' ')), `words: "${a.text}"`);
    });
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
