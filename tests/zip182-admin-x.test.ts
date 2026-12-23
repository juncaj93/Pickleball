// Zip 182 (🎾182.followups), item 2: an X on an admin Home card hides it on all of the organizer's devices (server/dismissals.ts).
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PIN, setupGroup } from './harness';
import { closedMap, cardKey, isAlertDismissed, outdated, tokenOf } from '../src/pages/admin/alertDismissCore';

const PATH = '/api/admin/alerts-dismiss';
type W = Awaited<ReturnType<typeof setupGroup>>;
const closed = async (c: W['organizer']) => (await c.call('GET', '/api/admin/dashboard')).data.alertsClosed as string[];
const v = async (c: W['organizer']) => (await c.call('GET', '/api/admin/version')).data.v as string;
const second = async (w: W, pin?: string) => {
  const c = w.app.client();
  expect((await c.call('POST', '/api/admin/login', { pin: pin ?? PIN })).status).toBe(200);
  return c;
};

describe('the server', () => {
  it('one phone’s X reaches the other at its next 5 second check; Undo too; a new situation replaces the old one', async () => {
    const w = await setupGroup();
    const ipad = await second(w);
    expect(await closed(ipad)).toEqual([]);
    const v0 = await v(ipad);
    expect((await w.organizer.call('POST', PATH, { close: [{ key: 'owed:g1', token: 'a' }] })).status).toBe(200);
    const v1 = await v(ipad);
    expect(v1).not.toBe(v0);
    expect(await closed(ipad)).toEqual(['owed:g1#a']);
    w.app.advance(1000);
    await ipad.call('POST', PATH, { close: [{ key: 'owed:g1', token: 'b' }] });
    expect(await closed(w.organizer)).toEqual(['owed:g1#b']);
    // An Undo of the old situation touches nothing; of this one, it is back.
    await w.organizer.call('POST', PATH, { open: [{ key: 'owed:g1', token: 'a' }] });
    expect(await closed(ipad)).toEqual(['owed:g1#b']);
    const v2 = await v(ipad);
    await w.organizer.call('POST', PATH, { open: [{ key: 'owed:g1', token: 'b' }] });
    expect(await closed(ipad)).toEqual([]);
    expect(await v(ipad)).not.toBe(v2);
  });
  it('a tap that could not be sent for an hour never wins over a newer one; a phone’s old memory never replaces anything', async () => {
    const w = await setupGroup();
    await w.organizer.call('POST', PATH, { close: [{ key: 'acting', token: '2' }] });
    await w.organizer.call('POST', PATH, { close: [{ key: 'acting', token: '1', agoMs: 3_600_000 }] });
    expect(await closed(w.organizer)).toEqual(['acting#2']);
    await w.organizer.call('POST', PATH, { old: true, close: [{ key: 'acting', token: '0' }, { key: 'tour:x', token: 'seen' }] });
    expect((await closed(w.organizer)).sort()).toEqual(['acting#2', 'tour:x#seen']);
  });
  it('the read-only PIN sees the same cards and can save nothing; a player and a signed out phone are refused; junk is refused', async () => {
    const w = await setupGroup();
    w.app.env.ORGANIZER_READONLY_PIN = '765432';
    const helper = await second(w, '765432');
    await w.organizer.call('POST', PATH, { close: [{ key: 'owed:g1', token: 'a' }] });
    expect(await closed(helper)).toEqual(['owed:g1#a']);
    for (const body of [{ close: [{ key: 'owed:g2', token: 'a' }] }, { open: [{ key: 'owed:g1', token: 'a' }] }]) expect((await helper.call('POST', PATH, body)).status).toBe(403);
    expect((await w.app.client().call('POST', PATH, { close: [{ key: 'x', token: 'a' }] })).status).toBe(401);
    for (const bad of [{}, { close: [] }, { close: 'x' }, { close: [{ key: 'a#b', token: 'a' }] }, { close: [{ key: '*', token: 'a' }] }, { close: [{ key: 'a', token: '' }] }, { close: [{ key: 'a'.repeat(200), token: 'a' }] }])
      expect((await w.organizer.call('POST', PATH, bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await closed(w.organizer)).toEqual(['owed:g1#a']);
  });
  it('90 days and at most 80 cards; players never get the list, and a player’s own list is not touched', async () => {
    const w = await setupGroup();
    w.app.db.raw.prepare('INSERT INTO alert_dismissals SELECT id, ?, ?, ? FROM groups').run(w.byName.Blair, 'after:1', new Date(w.app.now).toISOString());
    await w.organizer.call('POST', PATH, { close: Array.from({ length: 80 }, (_, i) => ({ key: `k${i}`, token: 'a', agoMs: 1000 })) });
    await w.organizer.call('POST', PATH, { close: [{ key: 'new', token: 'a' }] });
    const list = await closed(w.organizer);
    expect(list).toHaveLength(80);
    expect(list).toContain('new#a');
    const { playerPhone } = await import('./harness');
    const g = (await (await playerPhone(w, 'Blair')).call('GET', '/api/group')).data;
    expect(g.dismissed).toEqual(['after:1']);
    expect(JSON.stringify(g)).not.toContain('alertsClosed');
    w.app.advance(91 * 86_400_000);
    expect((await second(w)).call).toBeTruthy();
    const again = await second(w);
    await again.call('POST', PATH, { close: [{ key: 'later', token: 'a' }] });
    expect(await closed(again)).toEqual(['later#a']);
  });
});

describe('the rules', () => {
  it('a card is closed in one situation only; a long name or situation fits the site’s limits', () => {
    const sig = `2026-12-22T01:00:00.000Z|${Array.from({ length: 12 }, (_, i) => `player-${i}-0000-0000-0000-000000000000`).join(',')}`;
    expect(tokenOf(sig).length).toBeLessThan(20);
    expect(tokenOf(sig)).not.toBe(tokenOf(sig + 'x'));
    expect(tokenOf('2026-12-22T01:00:00.000Z')).toBe('2026-12-22T01:00:00.000Z');
    const key = `clash:${sig}`;
    expect(cardKey(key)).toMatch(/^[^#*]{1,120}$/);
    const d = closedMap([`${cardKey(key)}#${tokenOf(sig)}`, 'broken']);
    expect(isAlertDismissed(d, key, sig)).toBe(true);
    expect(isAlertDismissed(d, key, sig + 'x')).toBe(false);
  });
  it('a card that is gone, or about something else, is forgotten; other kinds are left alone', () => {
    const d = closedMap([`night:a#${tokenOf('3')}`, `night:b#${tokenOf('3')}`, `night:c#${tokenOf('3')}`, 'owed:x#1']);
    expect(outdated(d, 'night:', [{ key: 'night:a', token: '3' }, { key: 'night:b', token: '4' }]).map((x) => x.key)).toEqual(['night:b', 'night:c']);
  });
});

// The phone's part, with the browser around it faked.
describe('the phone', () => {
  const store = new Map<string, string>();
  const sent: any[] = [];
  let demo = false;
  let fail: null | 'net' = null;
  /** src/pages/admin/alertDismiss.ts (a page file, so its types are not in this project). */
  let mod: {
    setClosedAlerts(d: unknown): void;
    dismissAlert(key: string, sig: string): () => void;
    forgetAlerts(list: { key: string; token: string }[]): void;
    useAlertDismissals(): Record<string, string>;
    resetAlertDismissalsForTests(): void;
  };
  const FILE = path.join(process.cwd(), 'src/pages/admin/alertDismiss.ts');
  const dash = (over: Record<string, unknown> = {}) => ({ now: new Date(Date.now()).toISOString(), alertsClosed: [], ...over }) as any;
  const tick = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  let snapshot: () => Record<string, string>;
  beforeEach(async () => {
    store.clear();
    sent.length = 0;
    demo = false;
    fail = null;
    vi.resetModules();
    vi.doMock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    vi.doMock('../src/lib', () => {
      class ApiError extends Error {
        constructor(public status: number) {
          super('x');
        }
      }
      return {
        ApiError,
        demoOn: () => demo,
        storageGet: (k: string) => store.get(k) ?? null,
        storageSet: (k: string, x: string) => void store.set(k, x),
        api: async (_m: string, _p: string, body: unknown) => {
          if (fail) throw new ApiError(0);
          sent.push({ demo, ...(body as object) });
          return { ok: true, now: new Date(Date.now()).toISOString() };
        },
      };
    });
    mod = await import(/* @vite-ignore */ FILE);
    snapshot = () => mod.useAlertDismissals();
  });

  it('the tap hides it at once and sends it once; Undo takes it back', async () => {
    mod.setClosedAlerts(dash());
    const undo = mod.dismissAlert('owed:g1', 'sig');
    expect(isAlertDismissed(snapshot(), 'owed:g1', 'sig')).toBe(true);
    await tick();
    expect(sent).toEqual([{ demo: false, close: [{ key: 'owed:g1', token: tokenOf('sig'), agoMs: expect.any(Number) }], open: [] }]);
    undo();
    expect(snapshot()).toEqual({});
    await tick();
    expect(sent[1].open).toHaveLength(1);
  });
  it('no signal: it waits on the phone and goes up with the next visit', async () => {
    mod.setClosedAlerts(dash());
    fail = 'net';
    mod.dismissAlert('owed:g1', 'sig');
    await tick();
    expect(JSON.parse(store.get('pb_admin_x_waiting')!)).toHaveLength(1);
    fail = null;
    mod.resetAlertDismissalsForTests();
    vi.resetModules();
    mod = await import(/* @vite-ignore */ FILE);
    mod.setClosedAlerts(dash());
    expect(isAlertDismissed(mod.useAlertDismissals(), 'owed:g1', 'sig')).toBe(true);
    await tick();
    expect(sent).toHaveLength(1);
    mod.setClosedAlerts(dash({ now: new Date(Date.now() + 5000).toISOString(), alertsClosed: [`owed:g1#${tokenOf('sig')}`] }));
    expect(JSON.parse(store.get('pb_admin_x_waiting')!)).toEqual([]);
  });
  it('a reload right after the X: the phone\u2019s own older copy of Home does not show the card for a moment', async () => {
    const older = dash({ now: new Date(Date.now() - 60_000).toISOString() });
    mod.setClosedAlerts(older);
    mod.dismissAlert('owed:g1', 'sig');
    await tick();
    expect(sent).toHaveLength(1);
    vi.resetModules();
    mod = await import(/* @vite-ignore */ FILE);
    mod.setClosedAlerts({ ...older });
    expect(isAlertDismissed(mod.useAlertDismissals(), 'owed:g1', 'sig')).toBe(true);
    await tick();
    expect(sent).toHaveLength(1);
    // Opened again on another device since: the fresh answer decides.
    mod.setClosedAlerts(dash({ now: new Date(Date.now() + 5000).toISOString() }));
    expect(mod.useAlertDismissals()).toEqual({});
  });
  it('the read-only PIN: hidden on that phone only, nothing is ever sent, not even old memory', async () => {
    store.set('pb_home_alert_dismissed', JSON.stringify({ 'owed:g0': 'old' }));
    mod.setClosedAlerts(dash({ viewOnly: true, alertsClosed: [`owed:g1#${tokenOf('sig')}`] }));
    mod.dismissAlert('owed:g2', 'sig');
    mod.forgetAlerts([{ key: 'owed:g1', token: tokenOf('sig') }]);
    expect(Object.keys(snapshot()).sort()).toEqual(['owed:g1', 'owed:g2']);
    await tick();
    expect(sent).toEqual([]);
    expect(store.get('pb_admin_x_moved')).toBeUndefined();
    // The real PIN on the same phone: the helper's own X does not count.
    mod.setClosedAlerts(dash());
    expect(snapshot()['owed:g2']).toBeUndefined();
  });
  it('Pretend: only the demo copy hears it, and it is forgotten after', async () => {
    store.set('pb_admin_x_moved', '1');
    mod.setClosedAlerts(dash());
    demo = true;
    mod.setClosedAlerts(dash());
    mod.dismissAlert('owed:g1', 'sig');
    mod.forgetAlerts([{ key: 'owed:g3', token: 'x' }]);
    await tick();
    expect(sent).toEqual([{ demo: true, close: [{ key: 'owed:g1', token: tokenOf('sig') }] }]);
    demo = false;
    mod.setClosedAlerts(dash());
    expect(snapshot()).toEqual({});
    await tick();
    expect(sent).toHaveLength(1);
  });
  it('what the phone remembered before goes up once, marked as old', async () => {
    store.set('pb_home_alert_dismissed', JSON.stringify({ 'owed:g1': 'sig' }));
    store.set('pb_card_dismissed', JSON.stringify({ 't1': 'tok' }));
    store.set('pb_tour_style_seen', JSON.stringify(['clash:1']));
    store.set('pb_acting_dismissed', '2026-12-22T01:00:00.000Z');
    mod.setClosedAlerts(dash());
    expect(Object.keys(snapshot()).sort()).toEqual(['acting', 'night:t1', 'owed:g1', 'tour:clash:1']);
    await tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ old: true });
    expect(sent[0].close).toHaveLength(4);
    mod.setClosedAlerts(dash());
    await tick();
    expect(sent).toHaveLength(1);
  });
});
