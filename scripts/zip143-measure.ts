// Zip 143 (🎾143.speed): measures what a player and the organizer feel, on the BUILT site (dist/, as Cloudflare serves it: admin.html for
// /admin, gzip on the wire) with the real server code over a LOCAL copy of the calm preview world (never Cloudflare, never live).
//
//   npm run build && npx vite-node scripts/zip143-measure.ts [-- --json out.json] [--idle]
//
// Prints, per screen: server calls, each call's database trips and server time, the JavaScript and style bytes the phone downloaded
// (gzip, as sent), and the time to the first useful screen. --idle also counts the "did anything change?" checks a player screen sends
// in 60 seconds while it just sits open (slow: a real minute).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';
// Copied from scripts/seed-preview.ts (importing that file would RUN the seed against the preview database).
const LIVE_ON_SINCE_ZIP56 = ['cheaper_fix_on', 'error_alerts_on', 'game_day_text_on', 'home_screen_tip_on', 'christmas_skin_me'];
const ALL_ON_SINCE_ZIP133 = ['alerts_cleanup_on', 'courtreserve_sync_on', 'early_bird_on'];

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const idle = args.includes('--idle');
if (!existsSync(path.join(DIST, 'admin.html'))) throw new Error('Run npm run build first (dist/admin.html is missing).');

// The calm preview world exactly as `npm run db:seed:preview` builds it (the same options and the same extra switch rows).
const at = Date.now();
const built = await buildSmallPreview(at, { calm: true, zip51: false, zip55: true, zip56: false, zip60: true, zip63: false, zip66: true, zip133: false, zip140: true, zip141: true });
const sql =
  built.sql +
  [...LIVE_ON_SINCE_ZIP56, ...ALL_ON_SINCE_ZIP133]
    .map((task) => `INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'preview-${task}', id, NULL, '${task}', 'mark', '${new Date(at).toISOString()}' FROM groups;`)
    .join('\n');
const raw = createNodeD1(':memory:');
raw.raw.exec(sql);

const env: Record<string, unknown> = {
  GO_LINKS: 'on',
  MOTION: 'on',
  MOTION_ADMIN: 'on',
  GAME_DAY_TEST: 'on',
  SECOND_CHANCE_TEST: 'on',
  PREVIEW_CALM: 'on',
  ACTING_FOR_OTHERS_PREVIEW: 'on',
  EXTENDED_TIME_PREVIEW: 'on',
  HOME_SCREEN_TIP_PREVIEW: 'on',
  GAME_DAY_TEXT_PREVIEW: 'on',
  CHRISTMAS_SKIN_PREVIEW: 'on',
};

type ApiLog = { method: string; path: string; status: number; trips: number; statements: number; ms: number; bytes: number };
let apiLog: ApiLog[] = [];

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let staticLog: { path: string; bytes: number }[] = [];

async function api(req: IncomingMessage, res: ServerResponse, body: Buffer) {
  const c: Counted = { trips: 0, statements: 0, sql: [] };
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body });
  const t0 = performance.now();
  const r = await handleApi(request, { ...env, DB: countingDb(raw, c) } as never, Date.now(), () => {});
  const out = Buffer.from(await r.arrayBuffer());
  const ms = performance.now() - t0;
  const gz = gzipSync(out);
  apiLog.push({ method: req.method!, path: req.url!.split('?')[0], status: r.status, trips: c.trips, statements: c.statements, ms, bytes: gz.length });
  res.statusCode = r.status;
  r.headers.forEach((v, k) => k.toLowerCase() !== 'set-cookie' && res.setHeader(k, v));
  const ck = r.headers.getSetCookie();
  if (ck.length) res.setHeader('Set-Cookie', ck);
  res.setHeader('Content-Encoding', 'gzip');
  res.end(gz);
}

function file(req: IncomingMessage, res: ServerResponse) {
  const p = decodeURIComponent(req.url!.split('?')[0]);
  let f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) f = path.join(DIST, /^\/admin(\/|$)/.test(p) ? 'admin.html' : 'index.html');
  const data = readFileSync(f);
  const gz = gzipSync(data);
  staticLog.push({ path: p, bytes: gz.length });
  res.setHeader('Content-Type', TYPES[path.extname(f)] ?? 'application/octet-stream');
  res.setHeader('Content-Encoding', 'gzip');
  if (p.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(gz);
}

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  try {
    if (req.url!.startsWith('/api/')) await api(req, res, Buffer.concat(chunks));
    else file(req, res);
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.end('error');
  }
});
await new Promise<void>((ok) => server.listen(0, ok));
const BASE = `http://localhost:${(server.address() as { port: number }).port}`;

const browser = await chromium.launch();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ctxOpts = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA };

const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`;
const results: Record<string, unknown> = {};

function summarize(name: string, ms: number) {
  const calls = apiLog.filter((a) => a.status !== 0);
  const js = staticLog.filter((s) => s.path.endsWith('.js'));
  const css = staticLog.filter((s) => s.path.endsWith('.css'));
  const other = staticLog.filter((s) => !s.path.endsWith('.js') && !s.path.endsWith('.css'));
  const sum = (a: { bytes: number }[]) => a.reduce((t, x) => t + x.bytes, 0);
  const row = {
    ms: Math.round(ms),
    calls: calls.length,
    trips: calls.reduce((t, a) => t + a.trips, 0),
    serverMs: Math.round(calls.reduce((t, a) => t + a.ms, 0) * 10) / 10,
    apiBytes: sum(calls),
    jsBytes: sum(js),
    cssBytes: sum(css),
    otherBytes: sum(other),
    list: calls.map((a) => `${a.method} ${a.path} ${a.status} trips ${a.trips} stmts ${a.statements} ${a.ms.toFixed(1)} ms ${kb(a.bytes)}`),
    files: staticLog.map((s) => `${s.path} ${kb(s.bytes)}`),
  };
  results[name] = row;
  console.log(`\n== ${name}: ${row.ms} ms to the screen, ${row.calls} server calls (${row.trips} database trips, ${row.serverMs} ms server), JS ${kb(row.jsBytes)}, CSS ${kb(row.cssBytes)}, other ${kb(row.otherBytes)}, data ${kb(row.apiBytes)}`);
  for (const l of row.list) console.log('   ' + l);
  for (const l of row.files) console.log('   file ' + l);
}
const reset = () => {
  apiLog = [];
  staticLog = [];
};

// ---- Player Home (a phone that picked Vic; first visit = empty cache) ----
async function playerLoad(label: string, ctx: any) {
  const page = await ctx.newPage();
  reset();
  const t0 = Date.now();
  await page.goto(BASE + '/');
  page.on('pageerror', (e: Error) => console.log('page error:', e.message));
  await page
    .locator('.schedule:not([data-saved-copy]) [data-tier]')
    .first()
    .waitFor({ timeout: 30000 })
    .catch(async (e: Error) => {
      console.log((await page.locator('body').innerText()).slice(0, 800), apiLog, staticLog.map((x) => x.path));
      throw e;
    });
  const ms = Date.now() - t0;
  await page.waitForTimeout(2500);
  summarize(label, ms);
  return page;
}
{
  const ctx = await browser.newContext(ctxOpts);
  const list = (await (await ctx.request.get(BASE + '/api/group')).json()).players as { id: string; name: string }[];
  const me = await ctx.request.post(BASE + '/api/me', { data: { playerId: list.find((p) => p.name === 'Vic')!.id }, headers: { Origin: BASE } });
  if (!me.ok()) throw new Error(`picking Vic: ${me.status()} ${await me.text()}`);
  const page = await playerLoad('Player Home, first visit (Vic)', ctx);
  await page.close();
  const page2 = await playerLoad('Player Home, repeat visit (Vic)', ctx);
  if (idle) {
    reset();
    await page2.waitForTimeout(60_000);
    const checks = apiLog.filter((a) => a.path === '/api/group/version').length;
    const full = apiLog.filter((a) => a.path === '/api/group').length;
    console.log(`\n== Player Home sitting open 60 s (touched at the start): ${checks} version checks, ${full} full reloads, ${apiLog.length} calls in all`);
    results.playerIdle = { checks, full, all: apiLog.length };
  }
  await ctx.close();
}

// ---- Admin Home and each tab ----
{
  const ctx = await browser.newContext(ctxOpts);
  const ok = (await ctx.request.post(BASE + '/api/admin/login', { data: { pin: previewPin() }, headers: { Origin: BASE } })).ok();
  if (!ok) throw new Error('admin login failed');
  const page = await ctx.newPage();
  reset();
  const t0 = Date.now();
  await page.goto(BASE + '/admin');
  await page.locator('nav.tabbar').waitFor({ timeout: 30000 });
  await page.waitForLoadState('networkidle');
  summarize('Admin Home, first visit', Date.now() - t0);
  for (const tab of ['Players', 'Money', 'History', 'Settings', 'Home']) {
    reset();
    const t1 = Date.now();
    await page.locator('nav.tabbar button', { hasText: tab }).first().click();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(600);
    summarize(`Admin ${tab} tab (tap)`, Date.now() - t1);
  }
  // The tournament card's sheets (Players, gear) when a tournament is open: tap the first tournament card button if there is one.
  await page.close();
  reset();
  const page2 = await ctx.newPage();
  const t2 = Date.now();
  await page2.goto(BASE + '/admin');
  await page2.locator('nav.tabbar').waitFor({ timeout: 30000 });
  await page2.waitForLoadState('networkidle');
  summarize('Admin Home, repeat visit', Date.now() - t2);
  await ctx.close();
}

await browser.close();
server.close();
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
process.exit(0);
