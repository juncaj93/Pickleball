// Zip 185: the check from outside. GET /api/up (server/up.ts), what the error box says about the clock, and scripts/live-check.mjs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check, look, scriptOf } from '../scripts/live-check.mjs';
import { boxStep, emptyBox } from '../shared/errorAlerts';
import { handleBox } from '../worker/box';
import { setupGroup, TestApp } from './harness';

const MIN = 60_000;

async function site() {
  const app = new TestApp();
  const kept = new Map<string, any>();
  const storage = { get: async (k: string) => kept.get(k), put: async (k: string, v: any) => void kept.set(k, v) };
  app.env = { ...app.env, ERROR_BOX: { idFromName: (n: string) => n, get: () => ({ fetch: (r: Request) => handleBox(storage as any, r) }) } as any };
  const w = await setupGroup(app);
  return { ...w, kept, up: async () => (await app.client().call('GET', '/api/up')).data };
}

describe('GET /api/up', () => {
  it('says the data and the clock are fine, and only that', async () => {
    const w = await site();
    w.kept.set('state', { ...emptyBox(), on: true, hb: w.app.now - 4 * MIN });
    expect(await w.up()).toEqual({ ok: true, data: 'ok', clock: 'ok', clockMinutes: 4 });
  });
  it('the clock stopped, the database down, the box not there', async () => {
    const w = await site();
    w.kept.set('state', { ...emptyBox(), on: true, hb: w.app.now - 25 * MIN, last: w.app.now - 25 * MIN });
    expect(await w.up()).toEqual({ ok: false, data: 'ok', clock: 'late', clockMinutes: 25 });
    const db = w.app.env.DB;
    w.app.env.DB = { ...db, prepare: () => ({ bind: () => { throw new Error('D1_ERROR'); }, first: () => Promise.reject(new Error('D1_ERROR')), all: () => Promise.reject(new Error('D1_ERROR')) }), batch: () => Promise.reject(new Error('D1_ERROR')) } as any;
    expect(await w.up()).toMatchObject({ ok: false, data: 'down' });
    w.app.env.DB = db;
    delete (w.app.env as any).ERROR_BOX;
    expect(await w.up()).toEqual({ ok: false, data: 'ok', clock: 'unknown', clockMinutes: null });
  });
  it('Error alerts off: the clock is heard from about once an hour, and that is still fine', async () => {
    const w = await site();
    w.kept.set('state', { ...emptyBox(), on: false, last: w.app.now - 70 * MIN });
    expect((await w.up()).ok).toBe(true);
    w.kept.set('state', { ...emptyBox(), on: false, last: w.app.now - 140 * MIN });
    expect((await w.up()).clock).toBe('late');
  });
});

describe('the box', () => {
  const T = Date.UTC(2026, 10, 1);
  it('a look changes nothing; ticks are remembered with the switch on or off; the switch going on is not a tick', () => {
    let s = boxStep(emptyBox(), { op: 'sync', on: true }, T).state;
    expect(s.last ?? null).toBeNull();
    s = boxStep(s, { op: 'tick', seen: true }, T + MIN).state;
    const r = boxStep(s, { op: 'look' }, T + 9 * MIN);
    expect(r.out).toEqual({ op: 'look', on: true, last: T + MIN });
    expect(r.state).toEqual(s);
    const off = boxStep(s, { op: 'sync', on: false }, T + 60 * MIN).state;
    expect(boxStep(off, { op: 'look' }, T + 61 * MIN).out).toEqual({ op: 'look', on: false, last: T + 60 * MIN });
  });
});

describe('scripts/live-check.mjs', () => {
  const html = '<!doctype html><script type="module" crossorigin src="/assets/index-abc.js"></script>';
  const js = 'x'.repeat(2000);
  const get = (o: Record<string, any> = {}) => async (p: string) => ({ '/': { status: 200, text: html }, '/assets/index-abc.js': { status: 200, text: js }, '/api/up': { status: 200, text: '{"ok":true,"data":"ok","clock":"ok","clockMinutes":2}' }, '/api/group': { status: 200, text: '{"sessions":[]}' }, ...o })[p] ?? { status: 404, text: '' };
  it('all fine', async () => expect((await look(get())).problems).toEqual([]));
  it('finds the page’s own script in the page we really ship', () => expect(scriptOf(readFileSync('index.html', 'utf8').replace('/src/main.tsx', '/assets/index-abc.js'))).toBe('/assets/index-abc.js'));
  it('each thing that breaks, in plain words', async () => {
    const say = async (o: Record<string, any>, built?: string) => (await look(get(o), built)).problems;
    expect(await say({ '/': { status: 500, text: '' } })).toEqual(['The page did not load (500).']);
    expect(await say({ '/assets/index-abc.js': { status: 200, text: html + js } })).toEqual(['The page loads but its script does not.']);
    expect(await say({ '/api/up': { status: 200, text: '{"data":"down","clock":"ok","clockMinutes":2}' } })).toEqual(['The data does not answer.']);
    expect(await say({ '/api/up': { status: 200, text: '{"data":"ok","clock":"late","clockMinutes":45}' } })).toEqual(['The 5 minute clock stopped 45 minutes ago.']);
    expect(await say({ '/api/up': { status: 200, text: '{"data":"ok","clock":"unknown","clockMinutes":null}' } })).toEqual(['Could not tell if the 5 minute clock runs.']);
    expect(await say({ '/api/group': { status: 500, text: '' } })).toEqual(['The game list does not answer (500).']);
    expect(await say({}, '/assets/index-new.js')).toEqual(['The page is still the old version.']);
    expect((await look(async () => { throw new Error('no answer'); })).problems).toEqual(['The site did not answer.', 'The data does not answer.']);
  });
  it('one bad try is not a problem; all of them are', async () => {
    let n = 0;
    const flaky = async (p: string) => (p === '/' && n++ === 0 ? { status: 503, text: '' } : get()(p));
    expect(await check({ get: flaky, tries: 3, waitMs: 1, sleep: async () => {} })).toEqual([]);
    expect(await check({ get: get({ '/': { status: 503, text: '' } }), tries: 3, waitMs: 1, sleep: async () => {} })).toEqual(['The page did not load (503).']);
  });
  it('after a deploy: waits until the clock has run since', async () => {
    let t = 0;
    const live = async (p: string) => (p === '/api/up' ? { status: 200, text: JSON.stringify({ data: 'ok', clock: 'ok', clockMinutes: t < 3 * MIN ? 4 : 0 }) } : get()(p));
    const run = (tries: number) => ((t = 0), check({ get: live, tries, waitMs: MIN, sinceMs: 0, now: () => t, sleep: async (ms) => void (t += ms) }));
    expect(await run(3)).toEqual(['The 5 minute clock has not run since the deploy.']);
    expect(await run(6)).toEqual([]);
  });
});
