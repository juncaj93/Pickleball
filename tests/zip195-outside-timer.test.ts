// Zip 195: the outside check on a Google timer (scripts/outside-timer.gs), run here against a made-up site, a made-up Telegram and a made-up clock.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const CODE = readFileSync('scripts/outside-timer.gs', 'utf8');
const JS = `console.log(1);${'x'.repeat(1200)}`;

function google(keys = true) {
  const said: string[] = [];
  const props = new Map<string, string>();
  const triggers: string[] = [];
  const s = { site: 'fine' as 'fine' | 'down' | 'late' | 'data', telegram: 200, slept: 0, fetched: 0, fixAfterSleeps: 0 };
  const answer = (status: number, text: string) => ({ getResponseCode: () => status, getContentText: () => text });
  const fetch = (url: string, o: any) => {
    if (url.startsWith('https://api.telegram.org/')) {
      if (s.telegram === 200) said.push(JSON.parse(o.payload).text);
      return answer(s.telegram, '{}');
    }
    s.fetched++;
    if (s.site === 'down') throw new Error('no address');
    const p = url.replace('https://pickleball.juncaj.net', '');
    if (p === '/') return answer(200, '<!doctype html><script type="module" crossorigin src="/assets/index-1.js"></script>');
    if (p === '/assets/index-1.js') return answer(200, JS);
    if (p === '/api/up') return answer(200, JSON.stringify({ ok: s.site === 'fine', data: s.site === 'data' ? 'down' : 'ok', clock: s.site === 'late' ? 'late' : 'ok', clockMinutes: s.site === 'late' ? 45 : 2 }));
    if (p === '/api/group') return answer(200, '{"sessions":[]}');
    return answer(404, '');
  };
  const ctx: any = {
    UrlFetchApp: { fetch },
    Utilities: {
      sleep: () => {
        s.slept++;
        if (s.fixAfterSleeps && s.slept >= s.fixAfterSleeps) s.site = 'fine';
      },
      formatDate: () => 'Thu, Dec 24, 9:05 PM',
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }) },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t: string) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn: string) => ({ timeBased: () => ({ everyMinutes: (n: number) => ({ create: () => triggers.push(`${fn} every ${n}`) }) }) }),
    },
  };
  vm.runInNewContext(keys ? CODE.replace("BOT_TOKEN = ''", "BOT_TOKEN = 'fake'").replace("CHAT_ID = ''", "CHAT_ID = '1'") : CODE, ctx);
  return { ctx, s, said, triggers };
}

describe('the outside check on a Google timer', () => {
  it('no key is in the file', () => {
    expect(CODE).toContain("var BOT_TOKEN = '';");
    expect(CODE).toContain("var CHAT_ID = '';");
    expect(CODE).not.toMatch(/\d{8,}:[\w-]{30,}/);
  });
  it('start: one hello and one timer, however often it is pressed; without the keys it says what is missing', () => {
    const g = google();
    g.ctx.start();
    g.ctx.start();
    expect(g.triggers).toEqual(['check every 10']);
    expect(g.said[0]).toContain('The outside check is on.');
    g.ctx.stop();
    expect(g.triggers).toEqual([]);
    const no = google(false);
    expect(() => no.ctx.start()).toThrow('Put the bot token');
    expect(no.triggers).toEqual([]);
  });
  it('fine: silent. Down: one message after three tries. Fine again: one message', () => {
    const g = google();
    for (let i = 0; i < 5; i++) g.ctx.check();
    expect(g.said).toEqual([]);
    g.s.site = 'down';
    g.ctx.check();
    expect(g.s.slept).toBe(2);
    for (let i = 0; i < 5; i++) g.ctx.check();
    // Told already: it looks once and does not wait.
    expect(g.s.slept).toBe(2);
    expect(g.said).toEqual(['🔴 The pickleball site has a problem.\n- The site did not answer.\n- The data does not answer.\nSeen Thu, Dec 24, 9:05 PM Eastern.\nhttps://pickleball.juncaj.net']);
    g.s.site = 'fine';
    for (let i = 0; i < 3; i++) g.ctx.check();
    expect(g.said.slice(1)).toEqual(['✅ The pickleball site is fine again.\nChecked Thu, Dec 24, 9:05 PM Eastern.\nhttps://pickleball.juncaj.net']);
  });
  it('a hiccup that is over a minute later says nothing', () => {
    const g = google();
    g.s.site = 'down';
    g.s.fixAfterSleeps = 1;
    g.ctx.check();
    expect(g.said).toEqual([]);
  });
  it('a stopped clock and a database that does not answer', () => {
    const g = google();
    g.s.site = 'late';
    g.ctx.check();
    expect(g.said[0]).toContain('- The 5 minute clock stopped 45 minutes ago.');
    const d = google();
    d.s.site = 'data';
    d.ctx.check();
    expect(d.said[0]).toContain('- The data does not answer.');
  });
  it('Telegram did not take it: nothing is remembered, and the next run tries again', () => {
    const g = google();
    g.s.site = 'down';
    g.s.telegram = 500;
    expect(() => g.ctx.check()).toThrow('Telegram did not take the message (500)');
    g.s.telegram = 200;
    g.ctx.check();
    expect(g.said).toHaveLength(1);
  });
});
