// Zip 144 (🎾144.speed2): prints every database trip I'm in, Drop out and tournament sign-up make, in order, on the calm preview world.
//   npx vite-node scripts/zip144-trips.ts [-- --seq --alerts --where --old (the old way, kill switch off) --stage=<name>]
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';
import { dropQuote } from '../shared/dropQuote';
import { type Counted, countingDb } from '../dev/countingDb';

const showSeq = process.argv.includes('--seq');
const at = Date.parse('2026-12-09T15:05:00.000Z');
const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
const raw = createNodeD1(':memory:');
raw.raw.exec(sql);
const c: Counted = { trips: 0, statements: 0, sql: [], seq: [] };
const alerts = process.argv.includes('--alerts');
const where = process.argv.includes('--where');
const sent: string[] = [];
if (alerts) {
  (globalThis as any).fetch = async (url: string, init: any) => {
    sent.push(String(init?.body ?? '').slice(0, 200));
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
const counted = countingDb(raw, c);
// --where: each trip also names the server functions that asked it (from the call stack).
const traced: any = where
  ? {
      prepare: (sql: string) => {
        const st = counted.prepare(sql) as any;
        const wrap = (x: any): any => ({ ...x, bind: (...v: unknown[]) => wrap(x.bind(...v)), first: () => (tag(), x.first()), all: () => (tag(), x.all()), run: () => (tag(), x.run()), __inner: x.__inner });
        return wrap(st);
      },
      batch: (stmts: any[]) => (tag(), counted.batch(stmts)),
    }
  : counted;
function tag() {
  const frames = (new Error().stack ?? '').split('\n').slice(3).map((l) => /at (?:async )?([\w.<>]+) .*?(server|shared)\/(\w+)\.ts:(\d+)/.exec(l)).filter(Boolean).map((m) => `${m![1]}@${m![3]}:${m![4]}`);
  c.seq?.push('      <- ' + frames.slice(0, 6).join(' < '));
}
const env: any = { DB: traced, PREVIEW_CALM: 'on', ...(process.argv.includes('--old') ? { SPEED_FEWER_QUERIES: 'off' } : {}), ...(alerts ? { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_CHAT_ID: '12345' } : {}) };
async function call(method: string, path: string, cookie = '', body?: unknown) {
  const h = new Headers({ Origin: 'https://preview.example' });
  if (cookie) h.set('Cookie', cookie);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  c.trips = 0;
  c.statements = 0;
  c.seq = [];
  const bg: Promise<unknown>[] = [];
  const sentBefore = sent.length;
  const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, at, (p) => bg.push(p));
  const trips = c.trips;
  const statements = c.statements;
  const seq = [...c.seq!];
  await Promise.allSettled(bg);
  return { status: res.status, text: await res.text(), trips, statements, seq, background: c.trips - trips, alerts: sent.slice(sentBefore), cookies: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
}
const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookies;
const g = JSON.parse((await call('GET', '/api/group')).text);
const vicId = g.players.find((p: any) => p.name === 'Vic').id;
const vic = (await call('POST', '/api/me', '', { playerId: vicId })).cookies;
const mineG = JSON.parse((await call('GET', '/api/group', vic)).text);
// (sessions listed with --list)
if (process.argv.includes('--list')) for (const s of mineG.sessions) console.log(s.id, s.startsAt, s.mine ? s.mine.status : '-');
const target = mineG.sessions.find((s: any) => !s.canceled && !s.past && !s.mine && !s.started);
function show(name: string, r: Awaited<ReturnType<typeof call>>) {
  console.log(`\n== ${name}: status ${r.status}, trips ${r.trips}, statements ${r.statements}, after the answer ${r.background}, alerts ${r.alerts.length}`);
  r.alerts.forEach((a) => console.log('   alert:', a));
  console.log(r.text.slice(0, 300));
  if (showSeq) r.seq.forEach((x, i) => console.log(String(i + 1).padStart(3), x));
}
show("I'm in", await call('POST', `/api/sessions/${target.id}/join`, vic, {}));
// The phone sends the quote its Drop out dialog showed (shared/dropQuote.ts), worked out from the seat as Home drew it.
const seat = JSON.parse((await call('GET', '/api/group', vic)).text).sessions.find((s: any) => s.id === target.id)?.mine;
show('Drop out', await call('POST', `/api/sessions/${target.id}/withdraw`, vic, process.argv.includes('--no-quote') ? {} : { quote: dropQuote(seat) }));
const stageName = process.argv.find((a) => a.startsWith('--stage='))?.slice(8) ?? 'zip127_signup';
const st = await call('POST', '/api/admin/tournament-test', admin, { stage: stageName });
console.log('\nstage', stageName, st.status);
const tg = JSON.parse((await call('GET', '/api/group', vic)).text);
const tour = tg.tournament ?? null;
console.log("tournament card keys:", tour ? Object.keys(tour).join(",") : "none"); if (tour) console.log(JSON.stringify(tour).slice(0, 1500));
if (tour) {
  // Back out first so the sign-up is a real one, then sign up again.
  if (tour.me) await call('POST', '/api/tournament/back-out', vic, { tournamentId: tour.id });
  const dates = (tour.openDates ?? []).map((d: any) => (typeof d === 'string' ? d : d.date)).slice(0, 2);
  show('tournament sign-up', await call('POST', '/api/tournament/signup', vic, { tournamentId: tour.id, level: 300, dates }));
}
