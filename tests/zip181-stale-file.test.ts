// Zip 181 (🎾181.audit): a code file gone after a deploy (src/staleFile.ts). The page reloads itself once, never while somebody is in the middle of
// something, never in a loop, and a weak signal tries again. The same rules in a real browser: e2e/zip181-stale.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let busy = false;
vi.mock('../src/busy', () => ({ liveIsBusy: () => busy }));

const reload = vi.fn();
let online = true;
let site: () => Promise<{ ok: boolean }>;
let store: Record<string, string>;
let blocked = false;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  busy = false;
  online = true;
  blocked = false;
  store = {};
  reload.mockReset();
  site = async () => ({ ok: true });
  vi.stubGlobal('window', { location: { reload } });
  vi.stubGlobal('navigator', {
    get onLine() {
      return online;
    },
  });
  vi.stubGlobal('fetch', () => site());
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error('blocked');
      store[k] = v;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const stale = () => import('../src/staleFile');
const settle = () => vi.advanceTimersByTimeAsync(0);
const gone = () => Promise.reject(new Error('Importing a module script failed.'));

describe('a code file gone after a deploy', () => {
  it('reloads once; inside the same minute the part is left out and the error is written down', async () => {
    const { orNothing } = await stale();
    void orNothing(gone)();
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const part = await orNothing(gone)();
    expect(reload).toHaveBeenCalledTimes(1);
    expect((part.default as () => unknown)()).toBeNull();
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('somebody opens Pay while the phone asks the site: no reload until they are done', async () => {
    const { orNothing } = await stale();
    let answer!: (r: { ok: boolean }) => void;
    site = () => new Promise((r) => (answer = r));
    void orNothing(gone)();
    await settle();
    busy = true;
    answer({ ok: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(reload).not.toHaveBeenCalled();
    busy = false;
    site = async () => ({ ok: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('left the tab, or a sheet opened since the tap: busy, and nothing is written down', async () => {
    const { reloadForNewFiles } = await stale();
    expect(await reloadForNewFiles(false, () => false)).toBe('busy');
    expect(reload).not.toHaveBeenCalled();
    expect(store).toEqual({});
  });

  it('no signal: never a reload; the file is fetched again a little later', async () => {
    const { orNothing } = await stale();
    online = false;
    const Card = () => null;
    const load = vi.fn<() => Promise<{ default: typeof Card }>>().mockImplementationOnce(gone).mockResolvedValue({ default: Card });
    const part = orNothing(load)();
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await part).default).toBe(Card);
    expect(reload).not.toHaveBeenCalled();
  });

  it('storage blocked: no reload on its own (it could never stop), only after a tap on Try again', async () => {
    const { reloadForNewFiles } = await stale();
    blocked = true;
    expect(await reloadForNewFiles()).toBe('failed');
    expect(reload).not.toHaveBeenCalled();
    expect(await reloadForNewFiles(true)).toBe('reloading');
  });
});
