// Zip 139 (🎾139.ppg): database trips and statements for admin Home (the dashboard and the 5 second check), on the fake preview world at
// "8 locked in" (zip87_payday), a game night (game1) and the organizer-guest stage (zip133_org_guest, after the change only; on main it
// answers Not found and is skipped). Local sqlite, never Cloudflare.  npx vite-node scripts/zip139-speed.ts
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';
import { type Counted, countingDb } from '../dev/countingDb';

const at = Date.parse('2026-12-05T17:00:00.000Z');
const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip63: true, zip66: true });
const raw = createNodeD1(':memory:');
raw.raw.exec(sql);
const c: Counted = { trips: 0, statements: 0, sql: [] };
const SECRET = 'z'.repeat(40);
const env: any = { DB: countingDb(raw, c), PREVIEW_CALM: 'on', CRON_SECRET: SECRET };
async function call(method: string, path: string, cookie = '', body?: unknown, extra: Record<string, string> = {}) {
  const h = new Headers(extra);
  if (cookie) h.set('Cookie', cookie);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  c.trips = 0;
  c.statements = 0;
  c.sql = [];
  c.dbMs = 0;
  const t0 = performance.now();
  const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, at, () => {});
  const ms = performance.now() - t0;
  const text = await res.text();
  return { res, text, trips: c.trips, statements: c.statements, ms };
}
const login = await call('POST', '/api/admin/login', '', { pin: previewPin() });
const admin = login.res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
async function measure(name: string, method: string, path: string, extra: Record<string, string> = {}) {
  await call(method, path, admin, method === 'POST' ? {} : undefined, extra);
  const times: number[] = [];
  let last: Awaited<ReturnType<typeof call>> | null = null;
  for (let i = 0; i < 15; i++) {
    last = await call(method, path, admin, method === 'POST' ? {} : undefined, extra);
    times.push(last.ms);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(46)} status ${last!.res.status}  trips ${last!.trips}  statements ${String(last!.statements).padStart(3)}  median ${times[7].toFixed(1)} ms`);
}
for (const stage of ['zip87_payday', 'game1', 'zip137_s07', 'zip137_s11']) {
  const st = await call('POST', '/api/admin/tournament-test', admin, { stage });
  if (st.res.status !== 200) {
    console.log(`${stage}: skipped (${st.res.status})`);
    continue;
  }
  const tag = stage === 'game1' ? 'game night' : stage === 'zip87_payday' ? '8 locked in' : stage === 'zip137_s07' ? 'Americano night, Round 5' : 'Americano, every round in';
  await measure(`admin Home (${tag})`, 'GET', '/api/admin/dashboard');
  await measure(`5 second check (${tag})`, 'GET', '/api/admin/version');
}
