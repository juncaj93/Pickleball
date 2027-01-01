// Zip 217 (🎾217.backup): the monthly backup saves itself to Alex's Drive. The two routes (server/driveBackup.ts), the Home card
// (server/house.ts) and the Google script (scripts/drive-backup.gs), run here against made-up Google services and the site's own answers.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BACKUP_HEADER, PER_HOUR } from '../server/driveBackup';
import { DRIVE_TASK, houseCards } from '../server/house';
import { backupToSql } from '../scripts/restore-backup.mjs';
import { HOUR, setupGroup } from './harness';

const KEY = '0123456789abcdef'.repeat(4);
const at = (s: string) => Date.parse(s);
/** Mon Jan 4, 2027, 9:00 AM Eastern: past the 3rd. */
const JAN4 = at('2027-01-04T14:00:00Z');
const FILE = '/api/cron/backup';
const SAVED = '/api/cron/backup-saved';

async function ready(secret: string | undefined = KEY, now = JAN4) {
  const g = await setupGroup();
  g.app.env.BACKUP_SECRET = secret;
  g.app.now = now;
  expect((await g.organizer.call('POST', '/api/admin/login', { pin: '246810' })).status).toBe(200);
  const script = g.app.client();
  const ask = (key: string | null = KEY) => script.call('GET', FILE, undefined, key === null ? {} : { [BACKUP_HEADER]: key });
  const tell = (body: unknown, key: string | null = KEY) => script.call('POST', SAVED, body, key === null ? {} : { [BACKUP_HEADER]: key });
  const row = () => g.app.db.raw.prepare('SELECT session_id, kind, detail, at FROM task_log WHERE task = ?').all(DRIVE_TASK).map((r) => ({ ...(r as object) }));
  const card = async () => ((await g.organizer.call('GET', '/api/admin/dashboard')).data.house ?? []).find((c: any) => c.key === 'house:backup');
  return { ...g, ask, tell, row, card };
}

describe('the two routes', () => {
  it('no secret set, a short one, a wrong one, none sent, or in the address: 401, and the database is never touched', async () => {
    const cases: [string | undefined, string | null, string][] = [
      [undefined, KEY, ''],
      ['', '', ''],
      ['   ', '   ', ''],
      ['short', 'short', ''],
      [KEY, null, ''],
      [KEY, '', ''],
      [KEY, `${KEY.slice(0, -1)}x`, ''],
      [KEY, `${KEY}0`, ''],
      [KEY, null, `?secret=${KEY}&${BACKUP_HEADER}=${KEY}`],
    ];
    for (const [set, sent, query] of cases) {
      const g = await ready();
      g.app.env.BACKUP_SECRET = set;
      let touched = 0;
      const db = g.app.env.DB;
      g.app.env.DB = { prepare: (sql) => (touched++, db.prepare(sql)), batch: (s) => (touched++, db.batch(s)) };
      const headers: Record<string, string> = sent === null ? {} : { [BACKUP_HEADER]: sent };
      for (const r of [await g.app.client().call('GET', FILE + query, undefined, headers), await g.app.client().call('POST', SAVED + query, { month: '2027-01' }, headers)]) {
        expect(r.status, JSON.stringify([set, sent, query])).toBe(401);
        expect(r.data).toEqual({ error: 'unauthorized', message: 'Unauthorized.' });
      }
      expect(touched).toBe(0);
      expect(g.row()).toEqual([]);
    }
  });

  it('being signed in does not help: not the organizer, not the read-only PIN', async () => {
    const g = await ready();
    g.app.env.ORGANIZER_READONLY_PIN = '58302917';
    const viewer = g.app.client();
    expect((await viewer.call('POST', '/api/admin/login', { pin: '58302917' })).status).toBe(200);
    expect((await g.organizer.call('GET', FILE)).status).toBe(401);
    expect((await g.organizer.call('POST', SAVED, { month: '2027-01' })).status).toBe(401);
    expect((await viewer.call('GET', FILE)).status).toBe(401);
    expect((await viewer.call('POST', SAVED, { month: '2027-01' })).status).toBe(403);
    expect(g.row()).toEqual([]);
  });

  it('the right secret: the very file Settings > Backup gives, and the restore tool reads it. Nothing is marked', async () => {
    const g = await ready();
    const mine = await g.organizer.call('GET', '/api/admin/backup');
    const its = await g.ask();
    expect(its.status).toBe(200);
    expect(its.text).toBe(mine.text);
    for (const h of ['content-type', 'content-disposition', 'cache-control', 'x-content-type-options']) expect(its.headers.get(h), h).toBe(mine.headers.get(h));
    expect(its.headers.get('content-disposition')).toBe('attachment; filename="pickleball-backup-2027-01-04.json"');
    expect(its.headers.get('cache-control')).toBe('no-store');
    expect(backupToSql(JSON.parse(its.text))).toContain('Blair');
    expect(its.text).not.toContain(KEY);
    expect(g.row()).toEqual([]);
    expect(await g.card()).toBeTruthy();
  });

  it('a made-up look-only cookie does not get around the hourly count', async () => {
    const g = await ready();
    const r = await g.app.client().call('GET', FILE, undefined, { [BACKUP_HEADER]: KEY, Cookie: 'pb_admin=ro.fake' });
    expect(r.status).toBe(401);
    expect(r.text).not.toContain('pickleball-backup');
  });

  it('a secret pasted with a space or a new line still works', async () => {
    const g = await ready(` ${KEY}\n`);
    expect((await g.ask()).status).toBe(200);
  });

  it('the month is marked only by the save call, only for this month, in one row written over', async () => {
    const g = await ready();
    for (const month of ['2026-12', '2027-02', '2027-1', '', null, 202701, ['2027-01'], undefined]) {
      expect((await g.tell({ month })).status, String(month)).toBe(400);
    }
    expect(g.row()).toEqual([]);
    expect((await g.tell({ month: '2027-01' })).data).toEqual({ ok: true, month: '2027-01' });
    expect((await g.tell({ month: '2027-01' })).status).toBe(200);
    expect(g.row()).toEqual([{ session_id: null, kind: 'mark', detail: '2027-01', at: '2027-01-04T14:00:00.000Z' }]);
    // 12:30 AM Eastern on the 1st is the new month; an hour before it was still the old one.
    g.app.now = at('2027-02-01T04:30:00Z');
    expect((await g.tell({ month: '2027-02' })).status).toBe(400);
    g.app.now += HOUR;
    expect((await g.tell({ month: '2027-02' })).status).toBe(200);
    expect(g.row()).toMatchObject([{ detail: '2027-02' }]);
  });

  it(`at most ${PER_HOUR} files an hour, whoever asks; refused calls do not count`, async () => {
    const g = await ready();
    for (let i = 0; i < 30; i++) await g.ask('wrong'.repeat(10));
    const from = (ip: string) => g.app.client().call('GET', FILE, undefined, { [BACKUP_HEADER]: KEY, 'CF-Connecting-IP': ip });
    for (let i = 0; i < PER_HOUR; i++) expect((await from(`10.0.0.${i}`)).status).toBe(200);
    const no = await from('10.9.9.9');
    expect(no.status).toBe(429);
    expect(no.text).not.toContain('pickleball-backup');
    // The save call has its own count.
    expect((await g.tell({ month: '2027-01' })).status).toBe(200);
    g.app.now += HOUR + 1000;
    expect((await from('10.9.9.9')).status).toBe(200);
  });
});

describe('the "Monthly backup" card', () => {
  const shows = (now: string, drive: string | null, viewOnly = false) => houseCards({ nowMs: at(now), tz: 'America/Detroit', detail: null, drive, sessions: [], viewOnly }).length === 1;
  it('Drive never used: from the 1st, as before', () => {
    for (const d of ['2027-02-01T05:00:00Z', '2027-02-02T12:00:00Z', '2027-02-03T12:00:00Z', '2027-02-28T12:00:00Z']) expect(shows(d, null), d).toBe(true);
  });
  it('this month saved: never', () => {
    for (const d of ['2027-02-01T05:00:00Z', '2027-02-02T12:00:00Z', '2027-02-03T12:00:00Z', '2027-02-28T12:00:00Z']) expect(shows(d, '2027-02'), d).toBe(false);
  });
  it('saved before, this month missing: from the 3rd, Eastern', () => {
    for (const d of ['2027-02-01T05:00:00Z', '2027-02-02T12:00:00Z', '2027-02-03T04:59:00Z']) expect(shows(d, '2027-01'), d).toBe(false);
    for (const d of ['2027-02-03T05:00:00Z', '2027-02-28T12:00:00Z']) expect(shows(d, '2027-01'), d).toBe(true);
    // Across a new year too, and never for the read-only PIN.
    expect(shows('2028-01-05T12:00:00Z', '2027-12')).toBe(true);
    expect(shows('2027-02-05T12:00:00Z', '2027-01', true)).toBe(false);
  });
  it('on Home itself: there, gone once saved, back on the 3rd of a missed month, the same card, and a download by hand clears it', async () => {
    const g = await ready();
    const before = await g.card();
    expect(before).toEqual({ key: 'house:backup', sig: '2027-01', tone: 'blue', title: 'Monthly backup', lines: [], file: '/api/admin/backup', button: 'Download' });
    await g.tell({ month: '2027-01' });
    expect(await g.card()).toBeUndefined();
    const on = async (iso: string) => {
      g.app.now = at(iso);
      await g.organizer.call('POST', '/api/admin/login', { pin: '246810' });
      return g.card();
    };
    expect(await on('2027-02-02T14:00:00Z')).toBeUndefined();
    expect(await on('2027-02-03T14:00:00Z')).toEqual({ ...before, sig: '2027-02' });
    // What Download does on the page (src/pages/Admin.tsx HouseCards): the card's own X, saved for every device.
    expect((await g.organizer.call('POST', '/api/admin/alerts-dismiss', { close: [{ key: 'house:backup', token: '2027-02' }] })).status).toBe(200);
    expect((await g.organizer.call('GET', '/api/admin/dashboard')).data.alertsClosed).toContain('house:backup#2027-02');
  });
});

// ---------- the Google script ----------

const CODE = readFileSync('scripts/drive-backup.gs', 'utf8');
const GOOD = JSON.stringify({ format: 'pickleball-backup', version: 6, createdAt: 'x', groupName: 'x', tables: { groups: [{ admin_pin_hash: 'PINHASH' }], players: [{ phone: '555-0100' }], sessions: [{}] } });

interface Saved {
  name: string;
  text: string;
  type: string;
  trashed?: boolean;
}
const list = <T,>(all: T[]) => ({ hasNext: () => all.length > 0, next: () => all.shift()! });
class Folder {
  files: Saved[] = [];
  trashed = false;
  constructor(readonly id: string, readonly name: string) {}
  getId = () => this.id;
  isTrashed = () => this.trashed;
  createFile = (b: Saved) => void this.files.push(b);
  getFiles = () => list(this.files.map((f) => ({ getName: () => f.name, isTrashed: () => !!f.trashed })));
}

function google(file = GOOD) {
  const props = new Map<string, string>();
  const triggers: string[] = [];
  const log: string[] = [];
  const calls: { path: string; o: any }[] = [];
  const folders: Folder[] = [];
  const s = { now: '2027-01-04', file: 200, saved: 200, text: file, down: false, ids: 0 };
  const ctx: any = {
    console: { log: (t: string) => log.push(t) },
    UrlFetchApp: {
      fetch: (url: string, o: any) => {
        expect(url.startsWith('https://pickleball.juncaj.net/api/cron/')).toBe(true);
        const path = url.slice('https://pickleball.juncaj.net'.length);
        calls.push({ path, o: JSON.parse(JSON.stringify(o)) });
        if (s.down) throw new Error(`no address, headers ${JSON.stringify(o.headers)}`);
        const status = path === FILE ? s.file : s.saved;
        return { getResponseCode: () => status, getContentText: () => (path === FILE ? s.text : '{"ok":true}') };
      },
    },
    Utilities: {
      getUuid: () => `${String(++s.ids).repeat(8)}-aaaa-4bbb-8ccc-dddddddddddd`,
      formatDate: (_: Date, zone: string, how: string) => {
        expect([zone, how]).toEqual(['America/Detroit', 'yyyy-MM-dd']);
        return s.now;
      },
      newBlob: (text: string, type: string, name: string) => ({ text, type, name }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }) },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t: string) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn: string) => ({ timeBased: () => ({ everyDays: (n: number) => ({ atHour: (h: number) => ({ inTimezone: (z: string) => ({ create: () => triggers.push(`${fn} every ${n} at ${h} ${z}`) }) }) }) }) }),
    },
    DriveApp: {
      getFolderById: (id: string) => {
        const f = folders.find((x) => x.id === id);
        if (!f) throw new Error('no such folder');
        return f;
      },
      getRootFolder: () => ({ getFoldersByName: (n: string) => list(folders.filter((f) => f.name === n)) }),
      createFolder: (n: string) => {
        const f = new Folder(`id${folders.length}`, n);
        folders.push(f);
        return f;
      },
    },
  };
  vm.runInNewContext(CODE, ctx);
  const files = () => folders.flatMap((f) => f.files.map((x) => x.name));
  return { ctx, s, props, triggers, log, calls, folders, files };
}

describe('the Google script', () => {
  it('has no key in it, and no way to delete or replace a file', () => {
    expect(CODE).not.toMatch(/[0-9a-f]{32}/i);
    expect(CODE).not.toMatch(/setTrashed|removeFile|setContent|\.deleteFile|Drive\.Files/);
  });

  it('the whole setup: a key shown once, 401 in plain words, then the month saved; start again makes nothing twice', () => {
    const g = google();
    g.s.file = 401;
    g.ctx.start();
    const key = g.props.get('key')!;
    expect(key).toMatch(/^[0-9a-z]{64}$/);
    expect(g.log[0]).toContain(key);
    expect(g.log[1]).toBe('Not saved yet. The site does not know this key yet. Put it in Cloudflare as BACKUP_SECRET, ask Claude to deploy, then run start again. It also tries again by itself every day.');
    expect(g.triggers).toEqual(['daily every 1 at 4 America/Detroit']);
    expect(g.files()).toEqual([]);

    g.s.file = 200;
    g.ctx.start();
    g.ctx.start();
    expect(g.props.get('key')).toBe(key);
    expect(g.triggers).toHaveLength(1);
    expect(g.files()).toEqual(['pickleball-backup-2027-01-04.json']);
    expect(g.folders.map((f) => f.name)).toEqual(['Pickleball backups']);
    expect(g.folders[0].files[0]).toMatchObject({ text: GOOD, type: 'application/json' });
    expect(g.log.at(-1)).toBe('Done. This month is saved in your Drive, in the folder "Pickleball backups".');
    // The key is in the log once, the file never.
    expect(g.log.filter((l) => l.includes(key))).toHaveLength(1);
    expect(g.log.join()).not.toMatch(/555-0100|PINHASH/);
    // The key travels in the header only, and never follows a redirect somewhere else.
    for (const c of g.calls) {
      expect(c.path).not.toContain(key);
      expect(c.o).toMatchObject({ headers: { 'X-Backup-Secret': key }, followRedirects: false, muteHttpExceptions: true });
      expect(c.o.payload ?? '').not.toContain(key);
    }
    expect(g.calls.at(-1)).toMatchObject({ path: SAVED, o: { method: 'post', contentType: 'application/json', payload: '{"month":"2027-01"}' } });
    g.ctx.stop();
    expect(g.triggers).toEqual([]);
  });

  it('daily: one file a month, silent in between, and older files stay', () => {
    const g = google();
    g.ctx.start();
    const asked = g.calls.length;
    for (const d of ['2027-01-05', '2027-01-31']) {
      g.s.now = d;
      g.ctx.daily();
    }
    expect(g.calls).toHaveLength(asked);
    for (const d of ['2027-02-01', '2027-02-02', '2027-03-01']) {
      g.s.now = d;
      g.ctx.daily();
    }
    expect(g.files()).toEqual(['pickleball-backup-2027-01-04.json', 'pickleball-backup-2027-02-01.json', 'pickleball-backup-2027-03-01.json']);
    expect(g.log).toHaveLength(2);
  });

  it('not a real backup file, the site down, or an error: nothing saved, nothing told, no key or contents in the error, and the next day works', () => {
    const bad = ['', '<!doctype html>', '{}', 'null', '{"format":"pickleball-backup","version":6}', GOOD.slice(0, -5), GOOD.replace('"pickleball-backup"', '"other"'), GOOD.replace('"players":[{"phone":"555-0100"}]', '"players":[]')];
    for (const text of bad) {
      const g = google(text);
      g.ctx.newKey();
      expect(() => g.ctx.daily(), text).toThrow('What the site sent is not a backup file, so nothing was saved.');
      expect(g.files()).toEqual([]);
      expect(g.calls.map((c) => c.path)).toEqual([FILE]);
    }
    const g = google();
    g.ctx.newKey();
    const key = g.props.get('key')!;
    const fails = (set: Partial<typeof g.s>, words: string) => {
      Object.assign(g.s, { file: 200, down: false }, set);
      let said = '';
      try {
        g.ctx.daily();
      } catch (e) {
        said = (e as Error).message;
      }
      expect(said).toBe(words);
      expect(said).not.toContain(key);
      expect(g.files()).toEqual([]);
    };
    fails({ file: 500 }, 'The site did not answer as it should (500).');
    fails({ file: 302 }, 'The site did not answer as it should (302).');
    fails({ file: 429 }, 'Too many tries. Wait an hour.');
    fails({ down: true }, 'The site did not answer as it should (0).');
    const save = g.folders[0].createFile;
    g.folders[0].createFile = () => {
      throw new Error('Drive is full');
    };
    fails({}, 'Drive is full');
    g.folders[0].createFile = save;
    expect(g.calls.some((c) => c.path === SAVED)).toBe(false);
    Object.assign(g.s, { down: false, now: '2027-01-05' });
    g.ctx.daily();
    expect(g.files()).toEqual(['pickleball-backup-2027-01-05.json']);
  });

  it('saved in Drive but the site did not hear it: the next day tells it, with no second file', () => {
    const g = google();
    g.ctx.newKey();
    g.s.saved = 500;
    expect(() => g.ctx.daily()).toThrow('(500)');
    g.s.saved = 200;
    g.s.now = '2027-01-05';
    g.ctx.daily();
    expect(g.files()).toEqual(['pickleball-backup-2027-01-04.json']);
    expect(g.calls.map((c) => c.path)).toEqual([FILE, SAVED, SAVED]);
  });

  it('this month\'s file thrown away, then start: it saves a new one, so "Done" is true', () => {
    const g = google();
    g.ctx.start();
    g.folders[0].files[0].trashed = true;
    g.ctx.start();
    g.ctx.start();
    expect(g.folders[0].files.map((f) => !!f.trashed)).toEqual([true, false]);
  });

  it('the folder: a renamed one is still used, one in the trash is not, and one made earlier is found', () => {
    const g = google();
    g.ctx.start();
    (g.folders[0] as { name: string }).name = 'My stuff';
    g.s.now = '2027-02-01';
    g.ctx.daily();
    expect(g.folders).toHaveLength(1);
    g.folders[0].trashed = true;
    g.s.now = '2027-03-01';
    g.ctx.daily();
    expect(g.folders.map((f) => f.files.length)).toEqual([2, 1]);
    // A new project (its memory is empty) finds the folder by name.
    const made = new Folder('old', 'Pickleball backups');
    const h = google();
    h.folders.push(made);
    h.ctx.start();
    expect(h.folders).toHaveLength(1);
    expect(made.files).toHaveLength(1);
  });

  it('with the real site: its file is taken, and its answer to the script hides the card', async () => {
    const g = await ready();
    const s = google((await g.ask()).text);
    s.props.set('key', KEY);
    s.ctx.start();
    expect(backupToSql(JSON.parse(s.folders[0].files[0].text))).toContain('Blair');
    const told = s.calls.at(-1)!;
    const r = await g.app.client().call('POST', told.path, JSON.parse(told.o.payload), told.o.headers);
    expect(r.data).toEqual({ ok: true, month: '2027-01' });
    expect(await g.card()).toBeUndefined();
  });
});
