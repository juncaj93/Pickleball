// Zip 143 (🎾143.speed): the trips half of the SPEED GUARD (docs/SITE_RULES.md). On the calm preview world (the fake names, every switch on
// as on live) at its own start, at "8 locked in" and on a game night, no screen may ask the database more times than this zip left it:
//   admin Home (the dashboard) at most 4 trips, its 5 second check at most 2;
//   player Home (a phone that picked Vic) at most 5 (Zip 144; Zip 143 left it at 6), its 5 second check at most 2 (Zip 143: they were 9 and 4);
//   History > Activity at most 2 (was 5).
// Zip 144 (🎾144.speed2) adds the taps, on the same world (Telegram not connected; tests/zip144-taps-same.test.ts checks them with it):
//   I'm in at most 8 trips (was 20), Drop out at most 6 (was 17 with the dialog's quote), tournament Sign up at most 5 (was 8).
// And the answers are byte for byte what they are with "Fewer database trips" switched off by its kill switch (the old way of reading).
// The size half is scripts/speed-guard.mjs (run by npm run build); the calls each screen makes on load are counted by e2e/zip143.cjs.
import { describe, expect, it } from 'vitest';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { previewPin } from '../scripts/seed-preview-world';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { dropQuote } from '../shared/dropQuote';

export const LIMITS = { adminHome: 4, adminCheck: 2, playerHome: 5, playerCheck: 2, history: 2, imIn: 8, dropOut: 6, signUp: 5 } as const;

const AT = Date.parse('2026-12-09T15:05:00.000Z'); // Wed Dec 9, 10:05 AM Eastern

async function world(extraEnv: Record<string, string> = {}) {
  const { sql } = await buildSmallPreview(AT, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
  const raw = createNodeD1(':memory:');
  raw.raw.exec(sql);
  const c: Counted = { trips: 0, statements: 0, sql: [] };
  const env: Record<string, unknown> = { DB: countingDb(raw, c), PREVIEW_CALM: 'on', ...extraEnv };
  async function call(method: string, path: string, cookie = '', body?: unknown, headers: Record<string, string> = {}) {
    const h = new Headers({ Origin: 'https://preview.example', ...headers });
    if (cookie) h.set('Cookie', cookie);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    c.trips = 0;
    c.statements = 0;
    const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env as never, AT, () => {});
    return { status: res.status, text: await res.text(), trips: c.trips, cookies: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
  }
  const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookies;
  const players = JSON.parse((await call('GET', '/api/group')).text).players as { id: string; name: string }[];
  const vic = (await call('POST', '/api/me', '', { playerId: players.find((p) => p.name === 'Vic')!.id })).cookies;
  const stage = async (s: string) => expect((await call('POST', '/api/admin/tournament-test', admin, { stage: s })).status).toBe(200);
  /** The second of two calls (the first may do upkeep that only happens once). */
  const twice = async (path: string, cookie: string) => {
    await call('GET', path, cookie);
    return call('GET', path, cookie);
  };
  return { call, admin, vic, stage, twice, env, raw };
}

const SCREENS = [
  ['admin Home', '/api/admin/dashboard', 'admin', LIMITS.adminHome],
  ['admin 5 second check', '/api/admin/version', 'admin', LIMITS.adminCheck],
  ['player Home', '/api/group', 'vic', LIMITS.playerHome],
  ['player 5 second check', '/api/group/version', 'vic', LIMITS.playerCheck],
  ['History', '/api/admin/activity', 'admin', LIMITS.history],
] as const;

describe('Zip 143 speed guard: database trips never go back up', () => {
  for (const stage of [null, 'zip87_payday', 'game1'] as const) {
    it(`${stage ?? 'the calm preview as seeded'}: every screen within its limit`, async () => {
      const w = await world();
      if (stage) await w.stage(stage);
      for (const [name, path, who, limit] of SCREENS) {
        const r = await w.twice(path, who === 'admin' ? w.admin : w.vic);
        expect(r.status, name).toBe(200);
        expect(r.trips, `${name}: ${r.trips} trips (limit ${limit})`).toBeLessThanOrEqual(limit);
      }
    });
  }

  it('the exact numbers today (a change here is a change to the speed rule: update docs/SITE_RULES.md SPEED GUARD with it)', async () => {
    const w = await world();
    const got: Record<string, number> = {};
    for (const [name, path, who] of SCREENS) got[name] = (await w.twice(path, who === 'admin' ? w.admin : w.vic)).trips;
    expect(got).toEqual({ 'admin Home': 4, 'admin 5 second check': 2, 'player Home': 5, 'player 5 second check': 2, History: 2 });
  });

  it('the same answers, byte for byte, as the old way of reading (kill switch off), on the same rows', async () => {
    const w = await world();
    for (const [name, path, who] of SCREENS) {
      const cookie = who === 'admin' ? w.admin : w.vic;
      w.env.SPEED_FEWER_QUERIES = undefined;
      const a = await w.twice(path, cookie);
      w.env.SPEED_FEWER_QUERIES = 'off';
      const b = await w.twice(path, cookie);
      w.env.SPEED_FEWER_QUERIES = undefined;
      expect(a.text, name).toBe(b.text);
      expect(a.trips, `${name}: never more trips than the old way`).toBeLessThanOrEqual(b.trips);
    }
  });

  it('a phone with no name picked and a phone whose name was removed still get the right answer in one fewer trip', async () => {
    const w = await world();
    const anon = await w.twice('/api/group/version', '');
    expect(anon.status).toBe(200);
    expect(anon.trips).toBeLessThanOrEqual(2);
    // A cookie that matches no saved phone: no player, exactly as before.
    const stranger = await w.twice('/api/group', 'pb_player=nobody-has-this-token-0123456789');
    expect(stranger.status).toBe(200);
    expect(JSON.parse(stranger.text).me ?? null).toBeNull();
    // Vic's own phone still answers as Vic.
    const mine = JSON.parse((await w.twice('/api/group', w.vic)).text);
    expect(mine.me?.name).toBe('Vic');
  });

  it('the private link (/g/<key>): the same trips and, byte for byte, the same answers as the old way', async () => {
    const w = await world();
    const key = (w.raw.raw.prepare('SELECT group_key AS k FROM groups LIMIT 1').get() as { k: string }).k;
    const vicId = (w.raw.raw.prepare("SELECT id FROM players WHERE display_name = 'Vic'").get() as { id: string }).id;
    const phone = (await w.call('POST', '/api/me', '', { playerId: vicId }, { 'X-Group-Key': key })).cookies;
    for (const [path, limit] of [['/api/group', LIMITS.playerHome], ['/api/group/version', LIMITS.playerCheck]] as const) {
      await w.call('GET', path, phone, undefined, { 'X-Group-Key': key });
      const a = await w.call('GET', path, phone, undefined, { 'X-Group-Key': key });
      expect(a.status).toBe(200);
      expect(a.trips, path).toBeLessThanOrEqual(limit);
      w.env.SPEED_FEWER_QUERIES = 'off';
      const b = await w.call('GET', path, phone, undefined, { 'X-Group-Key': key });
      w.env.SPEED_FEWER_QUERIES = undefined;
      expect(a.text, path).toBe(b.text);
    }
    expect(JSON.parse((await w.call('GET', '/api/group', phone, undefined, { 'X-Group-Key': key })).text).me?.name).toBe('Vic');
    // A wrong key is still refused, with no player.
    expect((await w.call('GET', '/api/group/version', phone, undefined, { 'X-Group-Key': 'x'.repeat(24) })).status).toBe(404);
  });

  it("Zip 144: I'm in, Drop out and tournament Sign up within their limits (and the exact numbers today)", async () => {
    const w = await world();
    const home = async () => JSON.parse((await w.call('GET', '/api/group', w.vic)).text);
    const game = (await home()).sessions.find((s: { canceled?: boolean; past?: boolean; mine?: unknown; started?: boolean }) => !s.canceled && !s.past && !s.mine && !s.started);
    const join = await w.call('POST', `/api/sessions/${game.id}/join`, w.vic, {});
    expect(join.status).toBe(200);
    // The phone sends the quote its Drop out dialog showed (shared/dropQuote.ts), worked out from the seat as Home drew it.
    const seat = (await home()).sessions.find((s: { id: string }) => s.id === game.id)?.mine;
    const drop = await w.call('POST', `/api/sessions/${game.id}/withdraw`, w.vic, { quote: dropQuote(seat) });
    expect(drop.status).toBe(200);
    await w.stage('zip127_signup');
    const t = (await home()).tournament;
    const sign = await w.call('POST', '/api/tournament/signup', w.vic, { tournamentId: t.id, level: 300, dates: (t.openDates ?? []).slice(0, 2), formatVote: 'americano' });
    expect(sign.status).toBe(200);
    expect(join.trips, `I'm in: ${join.trips} trips (limit ${LIMITS.imIn})`).toBeLessThanOrEqual(LIMITS.imIn);
    expect(drop.trips, `Drop out: ${drop.trips} trips (limit ${LIMITS.dropOut})`).toBeLessThanOrEqual(LIMITS.dropOut);
    expect(sign.trips, `Sign up: ${sign.trips} trips (limit ${LIMITS.signUp})`).toBeLessThanOrEqual(LIMITS.signUp);
    expect({ imIn: join.trips, dropOut: drop.trips, signUp: sign.trips }).toEqual({ imIn: 8, dropOut: 6, signUp: 5 });
  });
});
