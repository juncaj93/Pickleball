// Zip 191: the outside check tells by Telegram (scripts/outside-tell.mjs). Nothing here reaches Telegram.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plan, send, tell, words, type Told } from '../scripts/outside-tell.mjs';

const NOW = Date.parse('2026-12-24T07:23:00Z');
const env = { TELEGRAM_BOT_TOKEN: '111:secret-token', TELEGRAM_CHAT_ID: '-1009876' };

function world(answer: { status?: number; body?: unknown } = {}) {
  const w = { state: {} as Told, sent: [] as string[], answer };
  const doFetch = (async (_url: string, init: any) => {
    w.sent.push(JSON.parse(init.body).text);
    return new Response(JSON.stringify(w.answer.body ?? { ok: true }), { status: w.answer.status ?? 200 });
  }) as unknown as typeof fetch;
  const run = (fine: boolean, pretend = false, e: Record<string, string | undefined> = env) =>
    tell({ env: e, fine, pretend, problems: fine ? [] : ['- The site did not answer.'], state: w.state, remember: (s) => void (w.state = s), fetch: doFetch, now: NOW });
  return { w, run };
}

describe('the outside check tells by Telegram', () => {
  it('one message down, silence while down, one when fine, silence after', async () => {
    const { w, run } = world();
    await run(true);
    expect(w.sent).toEqual([]);
    await run(false);
    await run(false);
    await run(false);
    await run(true);
    await run(true);
    expect(w.sent).toEqual([
      '🔴 The pickleball site has a problem.\n- The site did not answer.\nSeen Thu, Dec 24, 2:23 AM Eastern.\nhttps://pickleball.juncaj.net',
      '✅ The pickleball site is fine again.\nChecked Thu, Dec 24, 2:23 AM Eastern.\nhttps://pickleball.juncaj.net',
    ]);
  });
  it('the test: marked TEST both ways, and it never stands in for a real outage', async () => {
    const { w, run } = world();
    await run(false, true);
    await run(false, true);
    expect(w.sent).toHaveLength(1);
    await run(false);
    expect(w.state).toEqual({ real: true, test: true });
    await run(true);
    expect(w.sent.map((t) => t.startsWith('TEST: '))).toEqual([true, false, false, true]);
    expect(w.state).toEqual({ real: false, test: false });
    expect(plan({ fine: true, pretend: true, state: { real: true } })).toEqual([]);
  });
  it('a missing secret fails, even when the site is fine', async () => {
    const { w, run } = world();
    await expect(run(true, false, {})).rejects.toThrow('Missing GitHub secret: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.');
    await expect(run(false, false, { ...env, TELEGRAM_CHAT_ID: ' ' })).rejects.toThrow('Missing GitHub secret: TELEGRAM_CHAT_ID.');
    expect(w.sent).toEqual([]);
  });
  it('a refusal fails, remembers nothing, and the next run tries again', async () => {
    const { w, run } = world({ status: 400, body: { ok: false, description: 'Bad Request: chat not found' } });
    await expect(run(false)).rejects.toThrow('Telegram refused the message (400). Bad Request: chat not found');
    expect(w.state).toEqual({});
    w.answer = {};
    await run(false);
    expect(w.state.real).toBe(true);
  });
  it('no error carries the token or the chat ID', async () => {
    const dead = (async (url: string) => Promise.reject(new Error(`fetch failed: ${url}`))) as unknown as typeof fetch;
    await expect(send(env, 'x', dead)).rejects.toThrow(/^Telegram did not answer\.$/);
    const echo = (async () => new Response(JSON.stringify({ ok: false, description: `${env.TELEGRAM_BOT_TOKEN} ${env.TELEGRAM_CHAT_ID}` }), { status: 401 })) as unknown as typeof fetch;
    await expect(send(env, 'x', echo)).rejects.toThrow('Telegram refused the message (401). *** ***');
  });
  it('a check that could not run still says something', () => expect(words({ down: true, test: false, problems: [], now: NOW })).toContain('- The check itself could not run.'));
  it('the workflow: no issues, no email, the secrets only in the telling step', () => {
    const yml = readFileSync('.github/workflows/outside-check.yml', 'utf8');
    expect(yml).not.toMatch(/issues:|gh issue|assignee|@\$OWNER|pull_request/);
    expect(yml.match(/secrets\./g)).toHaveLength(2);
  });
});
