// Zip 144 (🎾144.speed2): I'm in, Drop out and tournament Sign up now send their independent reads in one trip. This file proves the change
// is HOW the server reads, never WHAT happens: every scenario below runs twice on identical copies of the calm preview world (the fake names,
// every switch on as on live, Telegram connected to a fake), once the old way ("Fewer database trips" off by its kill switch, every read on its
// own, as before Zip 144) and once the new way, and compares, step by step:
//   - every answer (status and body), and the player's Home and the organizer's Home after every tap,
//   - every row of the tables a tap can touch (seats, credit, cash out requests, History, the task log with its alert claims, the games, the
//     tournament sign-ups, levels and tickets, the alert settings and the alert rate rows),
//   - every Telegram alert sent (its exact text, buttons and order, per tap: the same tap sends it, so the timing is the same),
// and that the new way never makes more database trips than the old one. Ids and tokens come from a counter, so both runs make the same ones.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { previewPin } from '../scripts/seed-preview-world';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { dropQuote } from '../shared/dropQuote';

const AT = Date.parse('2026-12-09T15:05:00.000Z'); // Wed Dec 9, 10:05 AM Eastern
const HOUR = 3_600_000;
// The switches live has on beyond the calm world's own (scripts/seed-preview.ts LIVE_ON_SINCE_ZIP56 and ALL_ON_SINCE_ZIP133).
const EXTRA_ON = ['cheaper_fix_on', 'error_alerts_on', 'game_day_text_on', 'home_screen_tip_on', 'christmas_skin_me', 'alerts_cleanup_on', 'courtreserve_sync_on', 'early_bird_on', 'quick_tourney_on'];
const TABLES = [
  'sessions',
  'session_players',
  'credit_ledger',
  'refund_requests',
  'admin_audit_log',
  'task_log',
  'organizer_alerts',
  'rate_events',
  'tournaments',
  'tournament_signups',
  'tournament_level_history',
  'tournament_tickets',
];

let seed = '';
beforeAll(async () => {
  const { sql } = await buildSmallPreview(AT, { calm: true, zip55: true, zip60: true, zip66: true, zip140: true, zip141: true });
  seed =
    sql +
    EXTRA_ON.map((task) => `INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'preview-${task}', id, NULL, '${task}', 'mark', '${new Date(AT).toISOString()}' FROM groups;`).join('\n');
}, 120_000);

afterEach(() => {
  vi.restoreAllMocks();
});

type Step = { name: string; status: number; body: string; trips: number; alerts: string[] };

/** One run of a scenario on a fresh copy of the world: the old way (`old`) or the new way. */
async function run(old: boolean, scenario: (w: World) => Promise<void>, extraEnv: Record<string, string> = {}): Promise<{ steps: Step[]; rows: string }> {
  // The same ids and tokens in both runs (a counter), so the rows can be compared as they are.
  let n = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`);
  let r = 0;
  vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(buf: T): T => {
    const b = buf as unknown as Uint8Array;
    for (let i = 0; i < b.length; i++) b[i] = (++r * 31 + i) & 255;
    return buf;
  });
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: { body?: string }) => {
    sent.push(String(init?.body ?? ''));
    return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const raw = createNodeD1(':memory:');
  raw.raw.exec(seed);
  const c: Counted = { trips: 0, statements: 0, sql: [] };
  // As live: the wrangler.toml vars, Telegram connected (to the fake above), and the kill switch for the old way.
  const env: Record<string, unknown> = {
    DB: countingDb(raw, c),
    SITE_URL: 'https://preview.example',
    GO_LINKS: 'on',
    MOTION: 'on',
    MOTION_ADMIN: 'on',
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_CHAT_ID: '12345',
    ...extraEnv,
    ...(old ? { SPEED_FEWER_QUERIES: 'off' } : {}),
  };
  const steps: Step[] = [];
  async function call(method: string, path: string, cookie = '', body?: unknown, opts: { at?: number; headers?: Record<string, string> } = {}) {
    const h = new Headers({ Origin: 'https://preview.example', ...(opts.headers ?? {}) });
    if (cookie) h.set('Cookie', cookie);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    c.trips = 0;
    const bg: Promise<unknown>[] = [];
    const res = await handleApi(
      new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }),
      env as never,
      opts.at ?? AT,
      (p) => bg.push(p),
    );
    const trips = c.trips;
    // The alert sends that run beside the answer finish before the next tap (on Cloudflare, within the same request's lifetime).
    await Promise.allSettled(bg);
    return { status: res.status, text: await res.text(), trips, cookies: res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
  }
  const admin = (await call('POST', '/api/admin/login', '', { pin: previewPin() })).cookies;
  const players = JSON.parse((await call('GET', '/api/group')).text).players as { id: string; name: string }[];
  const idOf = (name: string) => players.find((p) => p.name === name)!.id;
  const phones = new Map<string, string>();
  const phone = async (name: string) => {
    if (!phones.has(name)) phones.set(name, (await call('POST', '/api/me', '', { playerId: idOf(name) }, { headers: { 'X-Phone-Tag': 'abcdefgh' } })).cookies);
    return phones.get(name)!;
  };
  const w: World = {
    sql: (q, ...v) => raw.raw.prepare(q).run(...(v as never[])),
    one: (q, ...v) => raw.raw.prepare(q).get(...(v as never[])) as Record<string, unknown> | undefined,
    idOf,
    game: (iso) => (raw.raw.prepare('SELECT id FROM sessions WHERE starts_at = ?').get(iso) as { id: string }).id,
    groupKey: () => (raw.raw.prepare('SELECT group_key AS k FROM groups LIMIT 1').get() as { k: string }).k,
    async tap(name, method, path, who, body, opts = {}) {
      const before = sent.length;
      const cookie = who === 'admin' ? admin : who === '' ? '' : await phone(who);
      const r = await call(method, path, cookie, body, { at: opts.at, headers: { 'X-Phone-Tag': 'abcdefgh', ...(opts.headers ?? {}) } });
      steps.push({ name, status: r.status, body: r.text, trips: r.trips, alerts: sent.slice(before) });
      return r;
    },
    async look(name, who, at) {
      const cookie = who === 'admin' ? admin : await phone(who);
      const path = who === 'admin' ? '/api/admin/dashboard' : '/api/group';
      const r = await call('GET', path, cookie, undefined, { at });
      // The version stamp and the answer's own clock are the same in both runs (same rows, same time); kept as they are.
      steps.push({ name: `${name}: ${who === 'admin' ? 'organizer Home' : `${who}'s Home`}`, status: r.status, body: r.text, trips: -1, alerts: [] });
      return JSON.parse(r.text);
    },
    async quote(who, sessionId, at) {
      const g = JSON.parse((await call('GET', '/api/group', await phone(who), undefined, { at })).text);
      return dropQuote(g.sessions.find((s: { id: string }) => s.id === sessionId)?.mine);
    },
    stage: async (s) => expect((await call('POST', '/api/admin/tournament-test', admin, { stage: s })).status).toBe(200),
  };
  await scenario(w);
  // A few ids are made inside the SQL itself (SQLite's randomblob: tickets and some credit rows): named by order of first appearance in this run.
  const made = new Map<string, string>();
  const tidy = (text: string) =>
    text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, (id) => {
      if (id.startsWith('00000000-0000-4000-8000-') || seed.includes(id)) return id;
      if (!made.has(id)) made.set(id, `sql-made-${made.size + 1}`);
      return made.get(id)!;
    });
  for (const st of steps) {
    st.body = tidy(st.body);
    st.alerts = st.alerts.map(tidy);
  }
  const rows = tidy(TABLES.map((t) => `${t}\n${JSON.stringify(raw.raw.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())}`).join('\n'));
  return { steps, rows };
}

interface World {
  sql(q: string, ...v: unknown[]): void;
  one(q: string, ...v: unknown[]): Record<string, unknown> | undefined;
  idOf(name: string): string;
  game(startsAtIso: string): string;
  groupKey(): string;
  tap(name: string, method: string, path: string, who: string, body?: unknown, opts?: { at?: number; headers?: Record<string, string> }): Promise<{ status: number; text: string }>;
  look(name: string, who: string, at?: number): Promise<any>;
  quote(who: string, sessionId: string, at?: number): Promise<string | null>;
  stage(s: string): Promise<void>;
}

async function same(scenario: (w: World) => Promise<void>, extraEnv: Record<string, string> = {}) {
  const before = await run(true, scenario, extraEnv);
  vi.restoreAllMocks();
  const after = await run(false, scenario, extraEnv);
  expect(after.steps.map((s) => s.name)).toEqual(before.steps.map((s) => s.name));
  after.steps.forEach((s, i) => {
    const b = before.steps[i];
    expect({ status: s.status, body: s.body }, s.name).toEqual({ status: b.status, body: b.body });
    expect(s.alerts, `${s.name}: the same Telegram alerts, in the same tap`).toEqual(b.alerts);
    if (s.trips >= 0) expect(s.trips, `${s.name}: ${s.trips} trips, old way ${b.trips}`).toBeLessThanOrEqual(b.trips);
  });
  // Table by table, row by row (so a difference names its table and row).
  const tables = (x: string) => Object.fromEntries(x.split('\n').reduce<[string, string][]>((acc, line, i, all) => (i % 2 === 0 ? [...acc, [line, all[i + 1]]] : acc), []));
  const a = tables(after.rows);
  const b = tables(before.rows);
  for (const t of TABLES) {
    const ra = JSON.parse(a[t]) as unknown[];
    const rb = JSON.parse(b[t]) as unknown[];
    expect(ra.length, `${t}: row count`).toBe(rb.length);
    ra.forEach((row, i) => expect(row, `${t} row ${i + 1}`).toEqual(rb[i]));
  }
  return { before, after };
}

const THU = '2026-12-11T01:00:00.000Z'; // Thu Dec 10, 8 PM: Alex, Parker, Rowan, Sage in, booked
const SAT = '2026-12-12T17:00:00.000Z'; // Sat Dec 12, noon: only Alex, not booked
const NEXT_WED = '2026-12-16T01:00:00.000Z';

describe("Zip 144: I'm in, Drop out and Sign up answer exactly as before, in fewer trips", () => {
  it("I'm in and Drop out: plain, with credit, paid cash, twice, and back in", async () => {
    const { after } = await same(async (w) => {
      const thu = w.game(THU);
      const wed = w.game(NEXT_WED);
      // Wren has $20 credit (auto credit pays the whole seat), Zoe $5 (part of it).
      w.sql("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at, reason) SELECT 'c-wren', id, ?, 'kept', 2000, 0, '2026-12-01T12:00:00.000Z', 'test' FROM groups", w.idOf('Wren'));
      w.sql("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at, reason) SELECT 'c-zoe', id, ?, 'kept', 500, 0, '2026-12-01T12:00:00.000Z', 'test' FROM groups", w.idOf('Zoe'));
      for (const [who, game] of [['Vic', thu], ['Wren', thu], ['Zoe', wed], ['Vic', wed]] as const) {
        await w.tap(`${who} I'm in`, 'POST', `/api/sessions/${game}/join`, who, {});
        await w.look(`${who} in`, who);
      }
      await w.tap("Vic I'm in again (already in)", 'POST', `/api/sessions/${thu}/join`, 'Vic', {});
      // Quinn paid $14 cash (marked paid) on Thursday, then drops: the $14 comes back as credit.
      w.sql("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, claim_seq, confirmed_at, confirm_seq, payment_status, paid_at, payment_amount_cents, updated_at) VALUES ('sp-quinn', ?, ?, 'confirmed', '2026-12-08T12:00:00.000Z', 90, '2026-12-08T12:00:00.000Z', 90, 'paid', '2026-12-08T13:00:00.000Z', 1400, '2026-12-08T13:00:00.000Z')", thu, w.idOf('Quinn'));
      for (const [who, game] of [['Quinn', thu], ['Wren', thu], ['Zoe', wed], ['Vic', thu]] as const) {
        await w.tap(`${who} Drop out`, 'POST', `/api/sessions/${game}/withdraw`, who, { quote: await w.quote(who, game) });
        await w.look(`${who} out`, who);
      }
      await w.tap('Vic Drop out again (already out)', 'POST', `/api/sessions/${thu}/withdraw`, 'Vic', {});
      await w.tap('Vic Drop out with no quote (an older page)', 'POST', `/api/sessions/${wed}/withdraw`, 'Vic', {});
      await w.tap("Wren I'm in again (credit back on the seat)", 'POST', `/api/sessions/${thu}/join`, 'Wren', {});
      await w.look('end', 'admin');
    });
    // The new way with Telegram connected, in numbers (the speed guard's limits, Telegram off, are in tests/zip143-speed-guard.test.ts).
    const trips = (name: string) => after.steps.find((s) => s.name === name)!.trips;
    expect(trips("Vic I'm in")).toBeLessThanOrEqual(9);
    expect(trips('Vic Drop out')).toBeLessThanOrEqual(8);
  });

  it('a late drop that leaves the game short (late fees on), the alert, the debt, and a sub who clears it', async () => {
    await same(async (w) => {
      const thu = w.game(THU);
      const sat = w.game(SAT);
      const late = Date.parse(THU) - 7 * HOUR; // Thu 1 PM: inside the 12 hours
      await w.tap('Parker Drop out late (leaves 3)', 'POST', `/api/sessions/${thu}/withdraw`, 'Parker', { quote: await w.quote('Parker', thu, late) }, { at: late });
      await w.look('after the late drop', 'Parker', late);
      await w.look('after the late drop', 'admin', late);
      await w.tap("Quinn I'm in (takes the spot: the debt clears)", 'POST', `/api/sessions/${thu}/join`, 'Quinn', {}, { at: late + 60_000 });
      await w.look('after the sub', 'Parker', late + 60_000);
      // Saturday's unbooked game is now under 24 hours away: a tap on it runs the Second Chance check and its Telegram.
      const satTap = Date.parse(SAT) - 20 * HOUR;
      await w.tap("Vic I'm in on Saturday (Second Chance check)", 'POST', `/api/sessions/${sat}/join`, 'Vic', {}, { at: satTap });
      await w.tap('Vic Drop out of Saturday', 'POST', `/api/sessions/${sat}/withdraw`, 'Vic', { quote: await w.quote('Vic', sat, satTap) }, { at: satTap + 60_000 });
      await w.look('end', 'admin', satTap + 60_000);
    });
  });

  it('refusals: stale quote, canceled, started, unknown game, bad id, no name picked, the unpaid limit, and the cash out offer', async () => {
    await same(async (w) => {
      const thu = w.game(THU);
      const wed = w.game(NEXT_WED);
      await w.tap("Vic I'm in", 'POST', `/api/sessions/${thu}/join`, 'Vic', {});
      const q = await w.quote('Vic', thu);
      await w.tap("Wren I'm in (Vic's dialog is now stale? no: an early drop's quote does not count heads)", 'POST', `/api/sessions/${thu}/join`, 'Wren', {});
      await w.tap('Vic Drop out with a made-up quote', 'POST', `/api/sessions/${thu}/withdraw`, 'Vic', { quote: 'seat|late:owes:1400:owe|spots:-|back:0|claim:0|guest:-' });
      await w.tap('Vic Drop out with the real quote', 'POST', `/api/sessions/${thu}/withdraw`, 'Vic', { quote: q });
      await w.tap("I'm in on a game that started", 'POST', `/api/sessions/${thu}/join`, 'Zoe', {}, { at: Date.parse(THU) + 60_000 });
      await w.tap('Drop out of a game that started', 'POST', `/api/sessions/${thu}/withdraw`, 'Wren', {}, { at: Date.parse(THU) + 60_000 });
      w.sql("UPDATE sessions SET status = 'canceled', canceled_at = '2026-12-09T12:00:00.000Z' WHERE id = ?", wed);
      await w.tap("I'm in on a canceled game", 'POST', `/api/sessions/${wed}/join`, 'Zoe', {});
      await w.tap('Drop out of a canceled game', 'POST', `/api/sessions/${wed}/withdraw`, 'Zoe', {});
      await w.tap("I'm in on a game that does not exist", 'POST', '/api/sessions/00000000-0000-4000-8000-999999999999/join', 'Zoe', {});
      await w.tap("I'm in with a bad id", 'POST', '/api/sessions/not-an-id!/join', 'Zoe', {});
      await w.tap("I'm in with no name picked", 'POST', `/api/sessions/${thu}/join`, '', {});
      // Reese owes on 3 past games (the unpaid limit): a new I'm in waits.
      const past = ['2026-11-26T01:00:00.000Z', '2026-11-27T01:00:00.000Z', '2026-11-28T01:00:00.000Z'];
      past.forEach((iso, i) => {
        w.sql(
          "INSERT INTO sessions (id, group_id, starts_at, ends_at, planned_starts_at, status, booking_status, created_at, updated_at) SELECT ?, id, ?, ?, ?, 'booked', 'booked', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z' FROM groups",
          `past-${i}`,
          iso,
          new Date(Date.parse(iso) + 2 * HOUR).toISOString(),
          iso,
        );
        w.sql("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, claim_seq, confirmed_at, confirm_seq, payment_status, updated_at) VALUES (?, ?, ?, 'confirmed', ?, 1, ?, 1, 'unpaid', ?)", `sp-past-${i}`, `past-${i}`, w.idOf('Reese'), iso, iso, iso);
      });
      await w.tap("Reese I'm in (3 unpaid: refused)", 'POST', `/api/sessions/${thu}/join`, 'Reese', {});
      // Christopher has $10 credit and asked to cash out $10 of it: I'm in offers to use the request.
      w.sql("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, created_at, reason) SELECT 'c-chris', id, ?, 'kept', 1000, 0, '2026-12-01T12:00:00.000Z', 'test' FROM groups", w.idOf('Christopher Vanderberg'));
      w.sql("INSERT INTO refund_requests (id, group_id, player_id, amount_cents, status, created_at) SELECT 'rr-chris', id, ?, 1000, 'pending', '2026-12-02T12:00:00.000Z' FROM groups", w.idOf('Christopher Vanderberg'));
      await w.tap("Christopher I'm in (cash out offer)", 'POST', `/api/sessions/${thu}/join`, 'Christopher Vanderberg', {});
      await w.look('end', 'Christopher Vanderberg');
      await w.look('end', 'admin');
    });
  });

  it('the private link (/g/<key>): I in and Drop out the same', async () => {
    await same(async (w) => {
      const thu = w.game(THU);
      const key = { headers: { 'X-Group-Key': w.groupKey() } };
      await w.tap("Vic I'm in (private link)", 'POST', `/api/sessions/${thu}/join`, 'Vic', {}, key);
      await w.tap('Vic Drop out (private link)', 'POST', `/api/sessions/${thu}/withdraw`, 'Vic', { quote: await w.quote('Vic', thu) }, key);
      await w.tap("Vic I'm in with a wrong key", 'POST', `/api/sessions/${thu}/join`, 'Vic', {}, { headers: { 'X-Group-Key': 'x'.repeat(24) } });
    });
  });

  for (const stage of ['zip127_signup', 'vote_open', 'tickets_open'] as const) {
    it(`tournament Sign up (${stage}): first sign-up, the same again, new dates, back out and back in`, async () => {
      await same(async (w) => {
        await w.stage(stage);
        for (const who of ['Vic', 'Zoe', 'Alex']) {
          const t = (await w.look(`${stage} before`, who)).tournament;
          if (!t) continue;
          const dates = (t.openDates ?? []).slice(0, 2);
          const body = { tournamentId: t.id, level: 300, dates, formatVote: 'americano' };
          await w.tap(`${who} Sign up`, 'POST', '/api/tournament/signup', who, body);
          await w.tap(`${who} Sign up again, the same`, 'POST', '/api/tournament/signup', who, body);
          await w.tap(`${who} Sign up again, other dates`, 'POST', '/api/tournament/signup', who, { ...body, dates: (t.openDates ?? []).slice(1, 3) });
          await w.tap(`${who} Back out`, 'POST', '/api/tournament/back-out', who, { tournamentId: t.id });
          await w.tap(`${who} Sign up after backing out`, 'POST', '/api/tournament/signup', who, { ...body, level: 350 });
          await w.tap(`${who} Sign up for an old tournament id`, 'POST', '/api/tournament/signup', who, { ...body, tournamentId: '00000000-0000-4000-8000-999999999999' });
          await w.look(`${stage} after`, who);
        }
        await w.tap('Sign up with no level picked', 'POST', '/api/tournament/signup', 'Quinn', { dates: [] });
        await w.look(`${stage} end`, 'admin');
        // The tournament test page is a preview-only route (PREVIEW_CALM): the same in both runs.
      }, { PREVIEW_CALM: 'on' });
    });
  }
});
