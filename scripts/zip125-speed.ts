// Zip 125 (🎾125.tourney drilldown): database trips and statements for History > Tournaments (the list, and each tournament's detail page) and
// admin Home (the dashboard and the 5 second check), on the fake preview world with the Tournament test page's history stage (local sqlite,
// never Cloudflare).  npx vite-node scripts/zip125-speed.ts -- [stage]   (default: zip125_history, else history on code without it)
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';
import { type Counted, countingDb } from '../dev/countingDb';

const stage = process.argv.slice(2).filter((a) => a !== '--')[0] ?? 'zip125_history';
const at = Date.parse('2026-12-04T17:00:00.000Z');
// The preview's own seed (npm run db:seed:preview's default profile).
const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip63: true, zip66: true });
const raw = createNodeD1(':memory:');
raw.raw.exec(sql);
const c: Counted = { trips: 0, statements: 0, sql: [] };
const env: any = { DB: countingDb(raw, c), PREVIEW_CALM: 'on' };
async function call(method: string, path: string, cookie = '', body?: unknown) {
  const h = new Headers();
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
const st = await call('POST', '/api/admin/tournament-test', admin, { stage });
if (st.res.status !== 200) throw new Error(`stage ${stage}: ${st.res.status} ${st.text}`);
async function measure(name: string, path: string) {
  await call('GET', path, admin);
  const times: number[] = [];
  let last: Awaited<ReturnType<typeof call>> | null = null;
  for (let i = 0; i < 15; i++) {
    last = await call('GET', path, admin);
    times.push(last.ms);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(34)} status ${last!.res.status}  trips ${last!.trips}  statements ${String(last!.statements).padStart(3)}  median ${times[7].toFixed(1)} ms  bytes ${last!.text.length}`);
  return JSON.parse(last!.text);
}
await measure('admin Home (dashboard)', '/api/admin/dashboard');
await measure('admin 5 second check (version)', '/api/admin/version');
const list = await measure('History > Tournaments (list)', '/api/admin/tournament-history');
for (const x of list.tournaments ?? []) await measure(`  detail: ${x.name}`, `/api/admin/tournament-history/${x.id}`);
if (process.env.DUMP) for (const x of list.tournaments ?? []) if (x.name === process.env.DUMP) console.log(JSON.stringify(JSON.parse((await call('GET', `/api/admin/tournament-history/${x.id}`, admin)).text), null, 1).slice(0, 6000));
if (process.env.SUMMARY)
  for (const x of list.tournaments ?? []) {
    const d = JSON.parse((await call('GET', `/api/admin/tournament-history/${x.id}`, admin)).text);
    console.log(`\n== ${d.name} · ${d.date} · ${d.styleName} · ${d.players} players · winner ${JSON.stringify(d.winner)}`);
    console.log(`   note: ${d.standingsNote}${d.gamesNote ? ` | games: ${d.gamesNote}` : ''}`);
    for (const r of d.standings) console.log(`   ${r.medal ? 'GOLD' : '    '} ${r.name}${r.players ? ` (${r.players.join(' + ')})` : ''} ${r.record} [${r.chip}] ${r.detail ?? ''}${r.out ? ' OUT' : ''}`);
    const gs = d.games.list as any[];
    console.log(`   games: ${gs.length}; first 3: ${gs.slice(0, 3).map((g) => `#${g.num} R${g.round} ${g.stage ?? ''}${g.tieLabel ?? ''}${g.finalGame ? ` g${g.finalGame}` : ''} ${g.a?.name ?? g.a?.names?.join('+') ?? g.waitA} ${g.scoreA ?? '-'}:${g.scoreB ?? '-'} ${g.b?.name ?? g.b?.names?.join('+') ?? g.waitB} ${g.winner ?? g.status}`).join(' | ')}`);
    console.log(`   last: ${gs.slice(-3).map((g) => `#${g.num} R${g.round} ${g.stage ?? ''}${g.finalGame ? ` g${g.finalGame}` : ''} ${g.a?.name ?? g.a?.names?.join('+') ?? g.waitA} ${g.scoreA ?? '-'}:${g.scoreB ?? '-'} ${g.b?.name ?? g.b?.names?.join('+') ?? g.waitB} ${g.winner ?? g.status}`).join(' | ')}`);
    console.log(`   prizes: ${JSON.stringify(d.prizes)} paid ${d.paidCents}`);
  }
