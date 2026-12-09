// Zip 143 (🎾143.speed): database trips, statements and median server time for admin Home (the dashboard and its 5 second check), History, and
// a player's own phone (Vic: Home and its 5 second check), on the calm preview world as seeded, at "8 locked in" (zip87_payday) and a game
// night (game1). Local sqlite, never Cloudflare (on live each trip costs about 40 ms more).  npx vite-node scripts/zip143-speed.ts
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';
import { type Counted, countingDb } from '../dev/countingDb';

const at = Date.parse('2026-12-09T15:05:00.000Z');
const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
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
const vic = (JSON.parse((await call('GET', '/api/admin/dashboard', admin)).text).players as { id: string; name: string }[]).find((p) => p.name === 'Vic')!.id;
const vicPhone = (await call('POST', '/api/me', '', { playerId: vic }, { Origin: 'https://preview.example' })).res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
async function measure(name: string, method: string, path: string, extra: Record<string, string> = {}, cookie = admin) {
  await call(method, path, cookie, method === 'POST' ? {} : undefined, extra);
  const times: number[] = [];
  let last: Awaited<ReturnType<typeof call>> | null = null;
  for (let i = 0; i < 15; i++) {
    last = await call(method, path, cookie, method === 'POST' ? {} : undefined, extra);
    times.push(last.ms);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(46)} status ${last!.res.status}  trips ${last!.trips}  statements ${String(last!.statements).padStart(3)}  median ${times[7].toFixed(1)} ms`);
}
for (const stage of [null, 'zip87_payday', 'game1']) {
  if (stage) {
    const st = await call('POST', '/api/admin/tournament-test', admin, { stage });
    if (st.res.status !== 200) {
      console.log(`${stage}: skipped (${st.res.status})`);
      continue;
    }
  }
  const tag = stage === 'game1' ? 'game night' : stage === 'zip87_payday' ? '8 locked in' : 'calm, as seeded';
  await measure(`admin Home (${tag})`, 'GET', '/api/admin/dashboard');
  await measure(`admin 5 second check (${tag})`, 'GET', '/api/admin/version');
  await measure(`History (${tag})`, 'GET', '/api/admin/activity');
  await measure(`player Home, Vic's phone (${tag})`, 'GET', '/api/group', {}, vicPhone);
  await measure(`player 5 second check (${tag})`, 'GET', '/api/group/version', {}, vicPhone);
}
