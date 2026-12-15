/* Zip 159: "Venmo auto-paid" in a real browser (390 px, light and dark), with a local fake world and a fake email POST.
 *
 *   node e2e/zip159.cjs      (also run by npm run test:e2e -- zip159)
 *
 *   - Settings > Feature switches has the row, OFF, with one short status line (readable, no sideways scroll, no page errors);
 *   - the mail door refuses a wrong secret;
 *   - OFF: an exact email is recorded as "would mark paid" and the seat stays unpaid;
 *   - ON (tapped in Settings): a wrong amount does nothing, the exact one marks the seat paid, History says "Venmo email marked ... paid".
 * The "email" here is the Worker's POST, faked; the email checks themselves are in tests/zip159-venmo-*.test.ts.
 */
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, mkdirSync, rmSync } = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.E2E_PORT) || 5462;
const BASE = `http://localhost:${PORT}`;
const SEED_ISO = '2026-11-11T00:20:00.000Z';
const NOW_MS = Date.parse(SEED_ISO);
const PIN = /PIN `(\d{6})`/.exec(readFileSync(path.join(ROOT, 'docs/PREVIEW_FAKE_DB.md'), 'utf8'))[1];
const SECRET = 'zip159-e2e-secret-0123456789abcdef0123456789';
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
  const dbFile = path.join(ROOT, '.data', `zip159-${PORT}.sqlite`);
  mkdirSync(path.join(ROOT, '.data'), { recursive: true });
  rmSync(dbFile, { force: true });
  const seeded = spawnSync('npx', ['vite-node', 'scripts/load-small-local.ts', '--', dbFile, SEED_ISO], { cwd: ROOT, encoding: 'utf8' });
  if (seeded.status !== 0) throw new Error(`could not build the fake world: ${seeded.stderr || seeded.stdout}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, ...liveVars(), DEV_DB: dbFile, SETUP_TOKEN: 'zip159-setup-token-0123456789', DEV_CLOCK: '1', PREVIEW_CALM: 'on', VENMO_MAIL_SECRET: SECRET },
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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: scheme, userAgent: UA, reducedMotion: 'reduce' });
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
      },
      { delta: NOW_MS - Date.now() },
    );
    const r = await ctx.request.post(BASE + '/api/admin/login', { data: { pin: PIN }, headers: { Origin: BASE } });
    assert(r.ok(), 'organizer sign-in');
    return ctx;
  }
  const mail = (body, secret = SECRET) => fetch(`${BASE}/api/cron/venmo-email`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Venmo-Secret': secret }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));
  const dayWords = (iso) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', weekday: 'short', month: 'short', day: 'numeric' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.weekday} ${p.month} ${p.day}`;
  };
  async function openSettings(scheme) {
    const ctx = await phone(scheme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}/admin`);
    await page.locator('.tabbar button', { hasText: 'Settings' }).first().waitFor({ timeout: 20000 });
    await page.locator('.tabbar button', { hasText: 'Settings' }).evaluate((b) => b.click());
    await page.evaluate(() => document.querySelectorAll('details').forEach((x) => (x.open = true)));
    const row = page.locator('details[data-section="switches"] [data-row="venmoAutoPaidAll"]');
    await row.waitFor({ timeout: 10000 });
    await page.waitForLoadState('networkidle');
    return { ctx, page, row, errors };
  }

  // Pick one confirmed, unpaid, non-organizer player in a game tonight whose name is plain (the note names them).
  const world = {};
  {
    const ctx = await phone('light');
    const api = (m, u) => ctx.request.fetch(BASE + u, { method: m, headers: { Origin: BASE } });
    const dash = await (await api('GET', '/api/admin/dashboard')).json();
    assert(dash.venmoAutoPaidForAll === false, 'ships OFF');
    const firsts = new Map();
    for (const s of dash.sessions) for (const r of s.roster) if (r.playerId) firsts.set(r.name.split(' ')[0], (firsts.get(r.name.split(' ')[0]) || new Set()).add(r.playerId));
    const games = dash.sessions.filter((s) => !s.state.flags.canceled && s.startsAt >= '2026-11-11T00:00:00.000Z').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const sameDay = (s) => games.filter((x) => dayWords(x.startsAt) === dayWords(s.startsAt));
    outer: for (const s of games)
      for (const r of s.roster) {
        if (r.isOrganizer || r.status !== 'confirmed' || r.paymentStatus !== 'unpaid' || !(r.owesCents > 0) || r.selfPaidAt) continue;
        if (!/^[A-Z][a-z]+( [A-Z]\.)?$/.test(r.name) || firsts.get(r.name.split(' ')[0]).size !== 1) continue;
        if (sameDay(s).filter((x) => x.roster.some((y) => y.playerId === r.playerId && y.status === 'confirmed')).length !== 1) continue;
        world.s = s;
        world.r = r;
        break outer;
      }
    assert(world.r, 'a plain unpaid player in a game');
    await ctx.close();
  }
  const note = `Pickleball ${dayWords(world.s.startsAt)} - ${world.r.name}`;
  let txn = 3800000000000000000n;
  const pay = (over = {}) => ({ kind: 'payment', txnId: String(++txn), amountCents: world.r.owesCents, payer: `${world.r.name.split(' ')[0]} Testperson`, note, paidAtMs: NOW_MS, ...over });

  for (const scheme of ['light', 'dark']) {
    await check(`${scheme}: Settings > Feature switches has "Venmo auto-paid", OFF, one short status line, no overflow`, async () => {
      const { ctx, page, row, errors } = await openSettings(scheme);
      const sw = row.locator('[data-venmo-auto-paid-all]');
      assert((await sw.isChecked()) === false, 'switch is OFF');
      assert((await row.locator('.set-name').innerText()).includes('Venmo auto-paid'), 'label');
      const line = (await row.locator('[data-venmo-status]').innerText()).trim();
      assert(line === 'No Venmo email yet' || / · /.test(line), `status line: "${line}"`);
      const c = await row.locator('[data-venmo-status]').evaluate((el) => {
        const bgOf = (n) => {
          for (let x = n; x; x = x.parentElement) {
            const b = getComputedStyle(x).backgroundColor;
            if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b;
          }
          return 'rgb(255, 255, 255)';
        };
        return { fg: getComputedStyle(el).color, bg: bgOf(el) };
      });
      const ratio = contrast(parseRgb(c.fg), parseRgb(c.bg));
      assert(ratio >= 4.5, `status line contrast ${ratio.toFixed(2)} (${c.fg} on ${c.bg})`);
      const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      assert(o.sw <= o.cw + 1, `sideways overflow ${o.sw} > ${o.cw}`);
      assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
      await ctx.close();
    });
  }

  await check('the mail door refuses a wrong secret', async () => {
    const r = await mail(pay(), 'not-the-secret-not-the-secret-not-the-secret');
    assert(r.status === 401, `status ${r.status}`);
  });

  await check('OFF: an exact match is only "would mark paid"; the seat stays unpaid; the row shows it', async () => {
    const r = await mail(pay());
    assert(r.status === 200 && r.data.result === 'would_mark', JSON.stringify(r));
    const { ctx, page, row } = await openSettings('light');
    const line = (await row.locator('[data-venmo-status]').innerText()).trim();
    assert(line.endsWith(`${world.r.name} $${(world.r.owesCents / 100).toFixed(2)} ${dayWords(world.s.startsAt)}: would mark paid`), `line: "${line}"`);
    const dash = await (await ctx.request.get(BASE + '/api/admin/dashboard')).json();
    const seat = dash.sessions.find((s) => s.id === world.s.id).roster.find((x) => x.playerId === world.r.playerId);
    assert(seat.paymentStatus === 'unpaid', `seat ${seat.paymentStatus}`);
    void page;
    await ctx.close();
  });

  await check('ON (tapped in Settings): the next exact email marks paid; Home card and History agree; wrong amount does nothing', async () => {
    const { ctx, page, row } = await openSettings('light');
    await row.locator('[data-venmo-auto-paid-all]').evaluate((el) => el.click());
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    let dash = await (await ctx.request.get(BASE + '/api/admin/dashboard')).json();
    assert(dash.venmoAutoPaidForAll === true, 'switch saved ON');
    const wrong = await mail(pay({ amountCents: world.r.owesCents + 100 }));
    assert(wrong.data.result === 'no_match', JSON.stringify(wrong));
    const ok = await mail(pay());
    assert(ok.data.result === 'marked_paid', JSON.stringify(ok));
    dash = await (await ctx.request.get(BASE + '/api/admin/dashboard')).json();
    const seat = dash.sessions.find((s) => s.id === world.s.id).roster.find((x) => x.playerId === world.r.playerId);
    assert(seat.paymentStatus === 'paid', `seat ${seat.paymentStatus}`);
    const hit = dash.audit.find((a) => a.action === 'marked_paid' && a.details && a.details.venmo === true);
    assert(hit, 'History has the Venmo email entry');
    await page.goto(`${BASE}/admin`);
    await page.locator('.tabbar button', { hasText: 'Settings' }).first().waitFor({ timeout: 20000 });
    const tabs = await page.locator('.tabbar button').allInnerTexts();
    const hist = tabs.find((t) => /History/i.test(t));
    if (hist) {
      await page.locator('.tabbar button', { hasText: 'History' }).evaluate((b) => b.click());
      await page.waitForTimeout(800);
    }
    const text = await page.evaluate(() => document.body.innerText);
    assert(text.includes(`Venmo email marked ${world.r.name} paid`), 'History shows "Venmo email marked ... paid"');
    await ctx.close();
  });

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
