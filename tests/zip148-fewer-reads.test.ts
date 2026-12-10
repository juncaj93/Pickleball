// Zip 148 (🎾148.reads): spend fewer database rows, change nothing anyone can see.
//
// Two halves, both without Cloudflare:
//  1. SAME ANSWERS. The calm preview world (plus the History lines and marks the new reads look for), as it was before migration 0034 and
//     after it, answers every screen's call with exactly the same bytes: the indexes and the narrower reads change what the database reads,
//     never what it returns.
//  2. THE READS USE THEIR INDEX. SQLite's own plan for each rewritten read names the index migration 0034 adds, so a later edit that makes
//     one scan the whole table again fails here (the rows-read numbers themselves are guarded by tests/zip148-rows-budget.test.ts).
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { previewPin } from '../scripts/seed-preview-world';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { cancelChargesRead } from '../server/repo';
import { marksRead } from '../server/tasks';
import { motionSettingRead } from '../server/motion';
import { crRowsRead } from '../server/courtReserve';
import { adminHiddenPlayersRead } from '../server/adminR2';
import { ALL_SWITCHES_READ, SWITCH_READ } from '../server/speed';
import { prefixRange } from '../server/prefixRange';

const AT = Date.parse('2026-12-09T15:05:00.000Z'); // Wed Dec 9, 10:05 AM Eastern
const MIGRATIONS = path.join(process.cwd(), 'migrations');
const NEW_FILE = '0034_fewer_reads.sql';
const tmp = mkdtempSync(path.join(tmpdir(), 'zip148-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A copy of the migrations folder without the Zip 148 file (the database as it was before this zip). */
function oldMigrations(): string {
  const dir = path.join(tmp, 'old-migrations');
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(MIGRATIONS)) if (f !== NEW_FILE) copyFileSync(path.join(MIGRATIONS, f), path.join(dir, f));
  return dir;
}

/** The lines and marks the narrowed reads look for, added to a world: a canceled game with a charge, an edited charge, a cleared late fee, a hidden player. */
function extras(groupId: string, gameIds: string[], playerId: string): string {
  const at = (n: number) => new Date(AT - n * 3_600_000).toISOString();
  const row = (id: string, session: string | null, action: string, details: string, hoursAgo: number) =>
    `INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) VALUES ('${id}', '${groupId}', ${session ? `'${session}'` : 'NULL'}, 'Alex', '${action}', '${details}', '${at(hoursAgo)}');`;
  return [
    row('z148-a', gameIds[0], 'session_canceled', '{"chargedCents":1400}', 300),
    row('z148-b', gameIds[0], 'charge_edited', '{"chargedCents":900}', 200),
    row('z148-c', gameIds[1], 'session_canceled', '{"chargedCents":0}', 100),
    row('z148-d', gameIds[1], 'late_fee_cleared', `{"player":"Vic","playerId":"${playerId}","why":"sub","amountCents":1400}`, 50),
    row('z148-e', gameIds[0], 'late_fee_cleared', `{"player":"Vic","playerId":"${playerId}","why":"moved","amountCents":1400}`, 40),
    `INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('z148-h', '${groupId}', NULL, 'admin_hidden_player:${playerId}', 'mark', '${at(30)}');`,
    `INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('z148-m', '${groupId}', NULL, 'motion_off', 'mark', '${at(20)}');`,
    `INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('z148-n', '${groupId}', NULL, 'motion_on', 'mark', '${at(10)}');`,
    `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES ('z148-cr', '${groupId}', NULL, 'cr_feed', 'mark', '{"events":[]}', '${at(5)}');`,
    `INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('z148-cs', '${groupId}', NULL, 'cr_broken', 'sent', '${at(4)}');`,
    `UPDATE session_players SET late_drop_at = '${at(250)}' WHERE rowid = (SELECT MIN(rowid) FROM session_players);`,
  ].join('\n');
}

// Built once: both databases hold the very same rows (same ids), so their answers can be compared byte for byte.
let seeded: Promise<string> | null = null;
async function world(migrations: string, file = ':memory:', cookies?: { admin: string; vicPhone: string }) {
  if (file !== ':memory:') return openWorld(createNodeD1(file, migrations), cookies);
  seeded ??= buildSmallPreview(AT, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true }).then((r) => r.sql);
  const sql = await seeded;
  const raw = createNodeD1(':memory:', migrations);
  raw.raw.exec(sql);
  return openWorld(raw, cookies, true);
}

async function openWorld(raw: ReturnType<typeof createNodeD1>, cookies?: { admin: string; vicPhone: string }, fresh = false) {
  const gid = (raw.raw.prepare('SELECT id FROM groups').get() as { id: string }).id;
  const games = (raw.raw.prepare('SELECT id FROM sessions ORDER BY starts_at').all() as { id: string }[]).map((r) => r.id);
  const vic = (raw.raw.prepare("SELECT id FROM players WHERE display_name = 'Vic'").get() as { id: string }).id;
  if (fresh) raw.raw.exec(extras(gid, games, vic));
  const SECRET = 'z'.repeat(40);
  const env: Record<string, unknown> = { DB: raw, PREVIEW_CALM: 'on', CRON_SECRET: SECRET };
  async function call(method: string, p: string, cookie = '', body?: unknown, headers: Record<string, string> = {}) {
    const h = new Headers({ Origin: 'https://preview.example', ...headers });
    if (cookie) h.set('Cookie', cookie);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    const res = await handleApi(new Request('https://preview.example' + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env as never, AT, () => {});
    return { status: res.status, text: await res.text(), cookies: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
  }
  const admin = cookies?.admin ?? (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookies;
  const vicPhone = cookies?.vicPhone ?? (await call('POST', '/api/me', '', { playerId: vic })).cookies;
  return { call, admin, vicPhone, raw, gid, vic };
}

const SCREENS = [
  ['player Home', 'GET', '/api/group', 'vic'],
  ['player 5 second check', 'GET', '/api/group/version', 'vic'],
  ['organizer Home', 'GET', '/api/admin/dashboard', 'admin'],
  ['organizer 5 second check', 'GET', '/api/admin/version', 'admin'],
  ['Money', 'GET', '/api/admin/money', 'admin'],
  ['History', 'GET', '/api/admin/activity', 'admin'],
] as const;

describe('Zip 148: the same answers with and without migration 0034', () => {
  it('every screen answers the same bytes before and after the indexes (and the narrower reads)', async () => {
    // One world, warmed up (the site adds next week's games with random ids on a first visit, and the 5 second codes hash them), then saved as two
    // identical copies: one opened as the database was before migration 0034, one with 0034 applied on top.
    const warm = await world(oldMigrations());
    for (const [, m, p, who] of SCREENS) await warm.call(m, p, who === 'vic' ? warm.vicPhone : warm.admin);
    await warm.call('POST', '/api/cron/tick', '', {}, { 'X-Cron-Secret': 'z'.repeat(40) });
    const f1 = path.join(tmp, 'before.sqlite');
    const f2 = path.join(tmp, 'after.sqlite');
    warm.raw.raw.exec(`VACUUM INTO '${f1}'`);
    warm.raw.raw.exec(`VACUUM INTO '${f2}'`);
    const ck = { admin: warm.admin, vicPhone: warm.vicPhone };
    const before = await world(oldMigrations(), f1, ck);
    const after = await world(MIGRATIONS, f2, ck);
    const idx = (w: typeof before) => (w.raw.raw.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'idx_task_log_marks'").get() as { n: number }).n;
    expect([idx(before), idx(after)]).toEqual([0, 1]);
    for (const [name, m, p, who] of SCREENS) {
      const a = await before.call(m, p, who === 'vic' ? before.vicPhone : before.admin);
      const b = await after.call(m, p, who === 'vic' ? after.vicPhone : after.admin);
      expect(a.status, name).toBe(200);
      expect(b.text, name).toBe(a.text);
    }
    // The 5-minute clock answers the same too (the CourtReserve read is in it).
    const tick = (w: typeof before) => w.call('POST', '/api/cron/tick', '', {}, { 'X-Cron-Secret': 'z'.repeat(40) });
    const [ta, tb] = [await tick(before), await tick(after)];
    expect(tb.status).toBe(ta.status);
    expect(tb.text).toBe(ta.text);
  });

  it('the narrowed reads return the very same rows, in the very same order, as the old statements', async () => {
    const w = await world(MIGRATIONS);
    const db = w.raw.raw;
    const all = (sql: string, ...v: unknown[]) => JSON.stringify(db.prepare(sql).all(...(v as never[])));
    // 1. cancel charges: the old single read with IN (...)
    const c = cancelChargesRead(w.gid);
    expect(all(c.sql, ...c.values)).toBe(all("SELECT session_id, details_json FROM admin_audit_log WHERE group_id = ? AND action IN ('session_canceled', 'charge_edited') AND session_id IS NOT NULL ORDER BY created_at, rowid", w.gid));
    // 2. the group's marks of games that matter: the old join, in the old index order (time, then rowid)
    const m = marksRead(w.gid, AT);
    const oldMarks = `SELECT t.session_id, t.task, t.at FROM task_log t JOIN sessions s ON s.id = t.session_id WHERE t.group_id = ? AND t.kind = 'mark' AND s.ends_at > ? ORDER BY t.at, t.rowid`;
    expect(all(m.sql, ...m.values)).toBe(all(oldMarks, w.gid, m.values[1]));
    // 3. motion: the newer of the two rows
    const mo = motionSettingRead(w.gid, 'player');
    expect(all(mo.sql, ...mo.values)).toBe(all("SELECT task FROM task_log WHERE group_id = ? AND session_id IS NULL AND kind = 'mark' AND task IN (?, ?) ORDER BY at DESC LIMIT 1", ...mo.values));
    expect(JSON.parse(all(mo.sql, ...mo.values))).toEqual([{ task: 'motion_on' }]);
    // 4. hidden players: a prefix as a range finds what LIKE found
    const h = adminHiddenPlayersRead(w.gid);
    expect(all(h.sql, ...h.values)).toBe(all("SELECT task FROM task_log WHERE group_id = ? AND session_id IS NULL AND kind = 'mark' AND task LIKE ?", w.gid, 'admin_hidden_player:%'));
    expect(JSON.parse(all(h.sql, ...h.values))).toHaveLength(1);
    // 5. CourtReserve rows: group rows (marks and sent alike), same order
    const cr = crRowsRead(w.gid, AT);
    // (the old read's first part came back in the order of idx_task_log_switch_rows: kind, time, rowid; written out here so the check does not depend on a plan)
    const oldCr = `SELECT session_id, task, kind, detail, at FROM (SELECT * FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task LIKE 'cr\\_%' ESCAPE '\\' ORDER BY kind, at, rowid)
      UNION ALL SELECT session_id, task, kind, detail, at FROM task_log WHERE session_id IN (SELECT id FROM sessions WHERE group_id = ?1 AND starts_at > ?2)
        AND task >= 'cr_' AND task < 'cr\`' AND kind IN ('mark', 'sent')
      UNION ALL SELECT session_id, task, kind, detail, at FROM task_log WHERE group_id = ?1 AND kind = 'failed' AND session_id IS NOT NULL AND task >= 'cr_' AND task < 'cr\`'`;
    expect(all(cr.sql, ...cr.values)).toBe(all(oldCr, ...cr.values));
    expect(JSON.parse(all(cr.sql, ...cr.values)).map((r: { task: string }) => r.task)).toEqual(['cr_feed', 'cr_broken']);
  });

  it('prefixRange: the range holds the prefix and nothing past it', () => {
    expect(prefixRange('venue_paid:')).toEqual(['venue_paid:', 'venue_paid;']);
    expect(prefixRange('money_note_seen:')).toEqual(['money_note_seen:', 'money_note_seen;']);
    const [lo, hi] = prefixRange('admin_hidden_player:');
    for (const t of ['admin_hidden_player:abc', 'admin_hidden_player:']) expect(t >= lo && t < hi).toBe(true);
    for (const t of ['admin_hidden_player', 'admin_hidden_playes:x', 'admin_hidden_player;']) expect(t >= lo && t < hi).toBe(false);
  });
});

describe('Zip 148: each rewritten read uses the index migration 0034 adds', () => {
  const plan = async (read: { sql: string; values: unknown[] }) => {
    const w = await world(MIGRATIONS);
    const sql = read.sql;
    return (w.raw.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...(read.values as never[])) as { detail: string }[]).map((r) => r.detail).join('\n');
  };
  it('cancel charges: one lookup per kind of History line, never a walk of the whole log', async () => {
    const p = await plan(cancelChargesRead('g'));
    expect(p).toContain('idx_audit_group_action_time (group_id=? AND action=?)');
    expect(p).not.toContain('idx_audit_group_time');
  });
  it('motion: jumps to the two rows by name', async () => {
    expect(await plan(motionSettingRead('g', 'player'))).toContain('idx_task_log_marks');
  });
  it('the marks of the games that matter: starts from the games, then their marks', async () => {
    const p = await plan(marksRead('g', AT));
    expect(p).toMatch(/SEARCH s USING (COVERING )?INDEX idx_sessions_group_ends/);
    expect(p).toContain('idx_task_log_marks');
  });
  it('every switch: only the switch rows, from the index (no table walk, no sort)', async () => {
    const p = await plan({ sql: ALL_SWITCHES_READ, values: [] });
    expect(p).toContain('idx_task_log_marks');
    expect(p).not.toContain('TEMP B-TREE');
  });
  it('one switch: a single lookup', async () => {
    const p = await plan({ sql: SWITCH_READ, values: ['g', 'x'] });
    expect(p).toMatch(/idx_task_log_(marks|marks_by_name|group_names) \(group_id=\? AND (session_id=\? AND task=\?|task=\? AND session_id=\?|task=\?)/);
  });
  it('CourtReserve rows: by name, not by walking every switch row', async () => {
    expect(await plan(crRowsRead('g', AT))).toContain('idx_task_log_group_names');
  });
  it('hidden players: a name range on the index', async () => {
    expect(await plan(adminHiddenPlayersRead('g'))).toMatch(/idx_task_log_(marks|marks_by_name|group_names) .*task>\? AND task<\?/);
  });
  it('the migration adds exactly its five indexes and nothing else', async () => {
    const w0 = await world(oldMigrations());
    const w1 = await world(MIGRATIONS);
    const names = (w: typeof w0) => (w.raw.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
    const added = names(w1).filter((n) => !names(w0).includes(n));
    expect(added.sort()).toEqual(['idx_audit_group_action_time', 'idx_session_players_late_drops', 'idx_task_log_group_names', 'idx_task_log_marks', 'idx_task_log_marks_by_name'].sort());
    expect(names(w0).every((n) => names(w1).includes(n))).toBe(true);
    // Nothing but indexes: the tables hold the same rows.
    for (const t of ['sessions', 'session_players', 'task_log', 'admin_audit_log', 'players', 'credit_ledger']) {
      const n = (w: typeof w0) => (w.raw.raw.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
      expect(n(w1), t).toBe(n(w0));
    }
  });
});
