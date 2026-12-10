// Zip 148 (🎾148.reads): rows_read per call, measured on Cloudflare's own database engine, locally.
//
//   npx vite-node scripts/zip148-rows.ts -- [--games 35,50,500] [--json out.json] [--detail "player Home"] [--migrations 0034]
//
// What it does: builds the calm preview world, tops it up so it is shaped like live (a long list of finished games with their sign-ups,
// switch rows and History lines; live on Dec 9: 35 games, 89 sign-ups, 70 switch rows, 727 History lines), loads it into a local D1
// (wrangler's workerd, dev/rowsWorker, the engine that bills `rows_read`) and runs the REAL site code (handleApi) against it, one call at a
// time, adding up the `rows_read` D1 reports for every statement. Never Cloudflare, never live. A statement sent through first() is run
// as all() here, which can only over-count a first() that has no LIMIT (the number is then a ceiling).
//
// --skip NNNN: leave migrations/NNNN*.sql out of the world (the "before" picture: 0034 is this zip's index file).
// --migrations NNNN: then apply migrations/NNNN*.sql on top of the world before measuring (the "after" picture without rebuilding).
import { type ChildProcess, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { handleApi } from '../server/app';
import type { D1Database, D1PreparedStatement, D1Result } from '../server/db';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from './seed-preview-world';
import { buildSmallPreview } from './preview-world-small';

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt = (name: string, d = '') => (args.includes(name) ? args[args.indexOf(name) + 1] : d);
const GAMES = opt('--games', '35,50,500').split(',').map(Number);
const jsonOut = opt('--json');
const stmtsOut = opt('--stmts'); // every statement of every call with its rows, for matching against Cloudflare's own list
const detail = opt('--detail');
const extraMigration = opt('--migrations');
const skip = opt('--skip');
const PORT = 8748;
const SCRATCH = process.env.ZIP148_DIR ?? path.join(ROOT, 'node_modules', '.cache', 'zip148');
const NOW = Date.parse('2026-12-09T15:05:00.000Z'); // Wed Dec 9, 10:05 AM Eastern: a calm morning with nothing running
const DAY = 86_400_000;

// ---------- the world ----------
// Task names of the feature-switch rows that are ON on live (read-only, names only, Dec 10), minus the per-person and per-game ones.
const LIVE_SWITCHES = `acting_others_on adjust_credit_on admin_r2_on admin_r3_on admin_undo_on admin_v2_on after_game_card_on alert_cards_on alerts_cleanup_on booking_hours_on
card_cleanup_on card_time_buttons_on cheaper_fix_on checkin_pay_line_on christmas_skin_on color_cleanup_on courtreserve_sync_on early_bird_on error_alerts_on extended_time_on
game_day_card_on game_day_text_on guest_spot_on home_collapse_on home_screen_tip_on instant_taps_on last_call_texts_on late_fee_split_on late_fees_on money_note_on money_rework_on
overachiever_on pay_always_on pay_note_on pay_sheet_on player_cards_on player_fix1_on players_redo_on players_sheet_redo_on seat_dots_on second_chance_on short_games_on
speed_direct_load_on speed_fewer_queries_on speed_last_screen_admin_on speed_last_screen_on spent_totals_on swap_button_on tap_guard_fix_on texts_r2_on time_shift_on tonight_glow_on
totals_refresh_on tournaments_on unpaid_nudge_on venmo_request_on venue_alert_on`.split(/\s+/);

async function buildWorld(games: number, file: string) {
  const { sql } = await buildSmallPreview(NOW, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
  let migDir = path.join(ROOT, 'migrations');
  if (skip) {
    migDir = path.join(SCRATCH, 'migrations-without');
    rmSync(migDir, { recursive: true, force: true });
    mkdirSync(migDir, { recursive: true });
    for (const f of readdirSync(path.join(ROOT, 'migrations'))) if (!f.startsWith(skip)) copyFileSync(path.join(ROOT, 'migrations', f), path.join(migDir, f));
  }
  const raw = createNodeD1(file, migDir).raw;
  raw.exec(sql);
  const gid = (raw.prepare('SELECT id FROM groups').get() as { id: string }).id;
  const iso = (ms: number) => new Date(ms).toISOString();
  // Switch rows: every one that is on live (as on live, with the per-person ones live also has: about 70 rows in all).
  const ins = raw.prepare("INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)");
  // The preview world carries about 40 more per-person and per-night rows than live does (112 against 70); trim them so a switch read costs what it costs on live.
  raw.prepare("DELETE FROM task_log WHERE session_id IS NULL AND kind = 'mark' AND task LIKE '%:%'").run();
  const has = raw.prepare("SELECT 1 x FROM task_log WHERE group_id = ? AND session_id IS NULL AND kind = 'mark' AND task = ?");
  for (const t of LIVE_SWITCHES) if (!has.get(gid, t)) ins.run(randomUUID(), gid, t, iso(NOW - 20 * DAY));
  for (let i = 0; raw.prepare("SELECT COUNT(*) n FROM task_log WHERE group_id = ? AND session_id IS NULL AND kind = 'mark'").get(gid)!.n < 70; i++) ins.run(randomUUID(), gid, `level_check:fake:${i}`, iso(NOW - 10 * DAY));
  // Finished games: clones of the one finished game in the world (its sign-ups, its three marks, its History lines), one every 3.5 days back.
  const tpl = raw.prepare("SELECT * FROM sessions WHERE finalized_at IS NOT NULL ORDER BY starts_at DESC LIMIT 1").get() as Record<string, unknown>;
  const have = (raw.prepare('SELECT COUNT(*) n FROM sessions').get() as { n: number }).n;
  const shiftRow = (row: Record<string, unknown>, ms: number) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(v) ? iso(Date.parse(v) - ms) : v;
    return out;
  };
  const insertRow = (table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row);
    raw.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...(Object.values(row) as never[]));
  };
  const spRows = raw.prepare('SELECT * FROM session_players WHERE session_id = ?').all(tpl.id as string) as Record<string, unknown>[];
  const markRows = raw.prepare("SELECT * FROM task_log WHERE session_id = ? AND kind = 'mark'").all(tpl.id as string) as Record<string, unknown>[];
  const auditRows = raw.prepare('SELECT * FROM admin_audit_log WHERE session_id = ?').all(tpl.id as string) as Record<string, unknown>[];
  const kinds = ['player_join', 'player_withdraw', 'marked_paid', 'player_updated', 'session_note_changed', 'court_booked', 'session_rescheduled', 'session_court_changed', 'player_self_paid'];
  for (let k = 1; k <= Math.max(0, games - have); k++) {
    const ms = Math.round(k * 3.5 * DAY) + 10 * DAY;
    const id = randomUUID();
    insertRow('sessions', { ...shiftRow(tpl, ms), id });
    for (const r of spRows) insertRow('session_players', { ...shiftRow(r, ms), id: randomUUID(), session_id: id });
    for (const r of markRows) insertRow('task_log', { ...shiftRow(r, ms), id: randomUUID(), session_id: id });
    // About 20 History lines a game (live: 727 lines over 35 games), with the few the guilty reads look for.
    for (let a = 0; a < 20; a++) {
      const base = auditRows[a % Math.max(1, auditRows.length)] ?? { group_id: gid, actor_label: 'Alex', device_tag: null, details_json: '{}', created_at: iso(NOW) };
      const action = a === 0 && k % 2 === 0 ? 'session_canceled' : a === 1 && k % 17 === 0 ? 'late_fee_cleared' : kinds[a % kinds.length];
      insertRow('admin_audit_log', { ...shiftRow(base, ms), id: randomUUID(), session_id: id, group_id: gid, action, details_json: '{"player":"Vic","amountCents":1400}' });
    }
  }
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  return { raw, gid };
}

// ---------- the local D1 (workerd) ----------
let worker: ChildProcess | null = null;
async function startWorker(persist: string) {
  worker = spawn(path.join(ROOT, 'node_modules/.bin/wrangler'), ['dev', '--local', '--port', String(PORT), '--persist-to', persist, '--config', path.join(ROOT, 'dev/rowsWorker/wrangler.toml')], { stdio: 'ignore', cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const r = await fetch(`http://localhost:${PORT}`, { method: 'POST', body: JSON.stringify({ sql: 'SELECT 1' }) });
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
  }
  throw new Error('the local database did not start');
}
async function stopWorker() {
  worker?.kill();
  await new Promise((r) => setTimeout(r, 1500));
  worker = null;
}

type Seen = { sql: string; rows: number };
type Tally = { trips: number; statements: number; rowsRead: number; seen: Seen[] };
function d1(t: Tally): D1Database {
  const send = async (payload: unknown) => {
    const r = await fetch(`http://localhost:${PORT}`, { method: 'POST', body: JSON.stringify(payload) });
    const j = (await r.json()) as never as { error?: string };
    if (j.error) throw new Error(j.error);
    return j as never as { rows?: Record<string, unknown>[]; rowsRead: number; results?: { rows: Record<string, unknown>[]; rowsRead: number }[] };
  };
  const mk = (sql: string, params: unknown[] = []): D1PreparedStatement & { __s: { sql: string; params: unknown[] } } => {
    const fix = params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
    const s = {
      __s: { sql, params: fix },
      bind: (...v: unknown[]) => mk(sql, v),
      first: async () => (await s.all()).results[0] ?? null,
      all: async () => {
        const j = await send({ sql, params: fix });
        t.trips++;
        t.statements++;
        t.rowsRead += j.rowsRead;
        t.seen.push({ sql, rows: j.rowsRead });
        return { results: j.rows ?? [], meta: { changes: 0 } } as D1Result;
      },
      run: async () => s.all(),
    };
    return s as never;
  };
  return {
    prepare: (sql: string) => mk(sql),
    batch: async (stmts: D1PreparedStatement[]) => {
      const j = await send({ batch: stmts.map((s) => (s as never as { __s: unknown }).__s) });
      t.trips++;
      stmts.forEach((s, i) => {
        t.statements++;
        t.rowsRead += j.results![i].rowsRead;
        t.seen.push({ sql: (s as never as { __s: { sql: string } }).__s.sql, rows: j.results![i].rowsRead });
      });
      return j.results!.map((r) => ({ results: r.rows, meta: { changes: 0 } })) as D1Result[];
    },
  };
}

// ---------- the seven calls ----------
type Row = Record<string, number>;
async function measure(games: number): Promise<{ rows: Row; detail: Record<string, Seen[]> }> {
  const dir = path.join(SCRATCH, `g${games}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 'world.sqlite');
  const { raw } = await buildWorld(games, src);
  if (extraMigration) {
    const f = readdirSync(path.join(ROOT, 'migrations')).find((x) => x.startsWith(extraMigration));
    if (!f) throw new Error(`no migration ${extraMigration}`);
    raw.exec(readFileSync(path.join(ROOT, 'migrations', f), 'utf8'));
  }
  // Create the local database file once (so its name is known), then swap the world in.
  const persist = path.join(dir, 'state');
  await startWorker(persist);
  await stopWorker();
  const dbDir = path.join(persist, 'v3/d1/miniflare-D1DatabaseObject');
  const target = readdirSync(dbDir).find((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (!target) throw new Error('no local database file');
  for (const ext of ['', '-wal', '-shm']) rmSync(path.join(dbDir, target + ext), { force: true });
  const flat = path.join(dir, 'flat.sqlite');
  rmSync(flat, { force: true });
  raw.exec(`VACUUM INTO '${flat}'`);
  copyFileSync(flat, path.join(dbDir, target));
  raw.close();
  await startWorker(persist);

  const tally: Tally = { trips: 0, statements: 0, rowsRead: 0, seen: [] };
  const db = d1(tally);
  const SECRET = 'z'.repeat(40);
  const env: Record<string, unknown> = { DB: db, PREVIEW_CALM: 'on', CRON_SECRET: SECRET, GO_LINKS: 'on', MOTION: 'on' };
  async function call(method: string, p: string, cookie = '', body?: unknown, extra: Record<string, string> = {}) {
    const h = new Headers(extra);
    if (cookie) h.set('Cookie', cookie);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    tally.trips = tally.statements = tally.rowsRead = 0;
    tally.seen = [];
    const res = await handleApi(new Request('https://preview.example' + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env as never, NOW, () => {});
    const text = await res.text();
    return { res, text, rows: tally.rowsRead, trips: tally.trips, seen: [...tally.seen] };
  }
  const login = await call('POST', '/api/admin/login', '', { pin: previewPin() });
  const admin = login.res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const vic = (JSON.parse((await call('GET', '/api/admin/dashboard', admin)).text).players as { id: string; name: string }[]).find((p) => p.name === 'Vic')!.id;
  const vicPhone = (await call('POST', '/api/me', '', { playerId: vic }, { Origin: 'https://preview.example' })).res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const plan: [string, string, string, string, Record<string, string>?][] = [
    ['player 5-second check', 'GET', '/api/group/version', vicPhone],
    ['player Home load', 'GET', '/api/group', vicPhone],
    ['organizer 5-second check', 'GET', '/api/admin/version', admin],
    ['organizer Home load', 'GET', '/api/admin/dashboard', admin],
    ['Money tab', 'GET', '/api/admin/money', admin],
    ['History tab', 'GET', '/api/admin/activity', admin],
    ['5-minute clock tick', 'POST', '/api/cron/tick', '', { 'X-Cron-Secret': SECRET }],
  ];
  const rows: Row = {};
  const det: Record<string, Seen[]> = {};
  for (const [name, m, p, cookie, extra] of plan) {
    await call(m, p, cookie, m === 'POST' ? {} : undefined, extra); // the first one may do the weekly upkeep (writes); the second is the steady state
    const last = await call(m, p, cookie, m === 'POST' ? {} : undefined, extra);
    if (last.res.status !== 200) console.log(`  ! ${name}: status ${last.res.status} ${last.text.slice(0, 120)}`);
    rows[name] = last.rows;
    det[name] = last.seen;
  }
  await stopWorker();
  return { rows, detail: det };
}

const out: Record<string, Row> = {};
const stmts: Record<string, Record<string, Seen[]>> = {};
for (const g of GAMES) {
  const { rows, detail: det } = await measure(g);
  out[String(g)] = rows;
  stmts[String(g)] = det;
  console.log(`\n== ${g} games${extraMigration ? ` (+ migration ${extraMigration})` : ''}`);
  for (const [k, v] of Object.entries(rows)) console.log(`   ${k.padEnd(28)} ${String(v).padStart(7)} rows read`);
  for (const name of detail ? (detail === 'all' ? Object.keys(det) : [detail]) : []) {
    const byQuery = new Map<string, { n: number; rows: number }>();
    for (const s of det[name] ?? []) {
      const k = s.sql.replace(/\s+/g, ' ').slice(0, 150);
      const e = byQuery.get(k) ?? { n: 0, rows: 0 };
      e.n++;
      e.rows += s.rows;
      byQuery.set(k, e);
    }
    console.log(`   -- ${name}, statement by statement`);
    for (const [k, e] of [...byQuery].sort((a, b) => b[1].rows - a[1].rows).slice(0, 8)) console.log(`   ${String(e.rows).padStart(6)} rows  x${e.n}  ${k}`);
  }
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(out, null, 2));
if (stmtsOut) writeFileSync(stmtsOut, JSON.stringify(stmts));
process.exit(0);
