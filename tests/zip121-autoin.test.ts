// Zip 121 auto-in (Alex, Thu Dec 3; replaces START_HERE's In/Out rule): while the CourtReserve sync is on, the organizer's own player is in
// every game by himself (new games; games already there only by the backfill), never twice; his one way out is the gear's "I'm out, keep game"
// (an organizer tap: no drop Telegram, no late fee, no credit change, the game and its court as they were); "Back in" puts him back.
import { describe, expect, it } from 'vitest';
import { DAY, HOUR, playerPhone, sentText, setupGroup, TestApp } from './harness';

async function world(o: { on?: boolean; env?: Record<string, unknown> } = {}) {
  const app = new TestApp();
  const sent: string[] = [];
  Object.assign(app.env, {
    TELEGRAM_BOT_TOKEN: 'bot-token',
    TELEGRAM_CHAT_ID: '12345',
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      sent.push(sentText(JSON.parse(String(init.body))));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
    ...o.env,
  });
  const w = await setupGroup(app);
  await w.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  if (o.on !== false) expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: true })).status).toBe(200);
  const alex = w.byName.Alex;
  const rows = async (sessionId: string, playerId = alex) =>
    (await app.db.prepare('SELECT status, late_drop_at, payment_status FROM session_players WHERE session_id = ? AND player_id = ?').bind(sessionId, playerId).all<any>()).results;
  const ahead = async () =>
    (await app.db.prepare("SELECT id, starts_at, booking_status FROM sessions WHERE starts_at > ? AND status <> 'canceled' ORDER BY starts_at").bind(new Date(app.now).toISOString()).all<any>()).results;
  const credit = async () => (await app.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS c FROM credit_ledger').first<any>()) as { n: number; c: number };
  const dash = async () => (await w.organizer.call('GET', '/api/admin/dashboard')).data;
  return { ...w, sent, alex, rows, ahead, credit, dash };
}

describe('Zip 121 auto-in', () => {
  it('off (the sync switch off): nothing changes, he is in no game by himself', async () => {
    const w = await world({ on: false });
    w.app.advance(14 * DAY);
    await w.dash();
    for (const g of await w.ahead()) expect(await w.rows(g.id)).toEqual([]);
    expect((await w.organizer.call('POST', '/api/admin/sessions', { startsAt: new Date(w.app.now + 3 * DAY).toISOString(), endsAt: new Date(w.app.now + 3 * DAY + 2 * HOUR).toISOString() })).status).toBe(200);
    for (const g of await w.ahead()) expect(await w.rows(g.id)).toEqual([]);
  });

  it('new games: the weekly upkeep and Add game put him in, once; the games already there wait for the backfill', async () => {
    const w = await world();
    const before = new Set((await w.ahead()).map((g: any) => g.id));
    // Two weeks on: the upkeep makes the new weeks' games.
    w.app.advance(14 * DAY);
    await w.dash();
    const now = await w.ahead();
    const fresh = now.filter((g: any) => !before.has(g.id));
    expect(fresh.length).toBeGreaterThan(0);
    for (const g of fresh) expect((await w.rows(g.id)).map((r: any) => r.status)).toEqual(['confirmed']);
    for (const g of now.filter((x: any) => before.has(x.id))) expect(await w.rows(g.id)).toEqual([]);
    // Add game.
    const at = new Date(w.app.now + 2 * DAY + 3 * HOUR).toISOString();
    const add = await w.organizer.call('POST', '/api/admin/sessions', { startsAt: at, endsAt: new Date(Date.parse(at) + 2 * HOUR).toISOString() });
    expect(add.status).toBe(200);
    expect((await w.rows(add.data.id)).map((r: any) => r.status)).toEqual(['confirmed']);
    // Another upkeep pass changes nothing: never a second row.
    await w.dash();
    for (const g of await w.ahead()) expect((await w.rows(g.id)).length).toBeLessThanOrEqual(1);
  });

  it('his seat: the same money rules as his own In (no credit used, nothing owed, never "paid")', async () => {
    const w = await world();
    w.app.advance(14 * DAY);
    const before = await w.credit();
    const d = await w.dash();
    const g = (await w.ahead()).at(-1);
    expect((await w.rows(g.id))[0].payment_status).toBe('unpaid');
    expect(await w.credit()).toEqual(before);
    const view = d.sessions.find((s: any) => s.id === g.id);
    const me = view.roster.find((r: any) => r.playerId === w.alex);
    expect(me.isOrganizer).toBe(true);
    expect(view.money?.owedCount ?? 0).toBe(0);
    expect(d.sessions.find((s: any) => s.id === g.id).roster.filter((r: any) => !r.isOrganizer && r.status === 'confirmed')).toEqual([]);
  });

  it('Out, keep court: off the roster only (game and court as they were), no late fee, no credit change, no Telegram; Back in', async () => {
    const w = await world({ env: {} });
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const g = (await w.ahead())[0];
    // Booked, and four in: Alex (by hand, as the backfill would) and three players.
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/court-status`, { status: 'booked' })).status).toBe(200);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: true })).status).toBe(200);
    for (const name of ['Blair', 'Casey', 'Devon']) expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${g.id}/join`, {})).status).toBe(200);
    // Inside the 12 hours: an ordinary late drop here would owe.
    w.app.now = Date.parse(g.starts_at) - 3 * HOUR;
    await w.app.settle();
    const sentBefore = w.sent.length;
    const creditBefore = await w.credit();
    const out = await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: false, keepCourt: true });
    expect(out.status).toBe(200);
    expect(out.data.result).toBe('withdrawn');
    expect(out.data.lateFee).toBeUndefined();
    await w.app.settle();
    expect(w.sent.length).toBe(sentBefore);
    expect(await w.credit()).toEqual(creditBefore);
    const [row] = await w.rows(g.id);
    expect(row.status).toBe('withdrawn');
    expect(row.late_drop_at).toBeNull();
    const after = await w.app.db.prepare('SELECT status, booking_status FROM sessions WHERE id = ?').bind(g.id).first<any>();
    expect(after).toEqual({ status: 'booked', booking_status: 'booked' });
    // The counts move as usual (3 in: under 4), and his row carries no late fee.
    const d = await w.dash();
    const view = d.sessions.find((s: any) => s.id === g.id);
    expect(view.confirmedCount).toBe(3);
    expect(view.roster.find((r: any) => r.playerId === w.alex)?.lateFee ?? null).toBeNull();
    // Back in: one row, in again, still nothing owed.
    const back = await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: true });
    expect(back.status).toBe(200);
    expect((await w.rows(g.id)).map((r: any) => r.status)).toEqual(['confirmed']);
    expect(await w.credit()).toEqual(creditBefore);
    expect(w.sent.length).toBe(sentBefore);
  });

  it('control: the same Out at the same moment WITHOUT keep court is a late drop that owes (so the test above proves something)', async () => {
    const w = await world();
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const g = (await w.ahead())[0];
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/court-status`, { status: 'booked' })).status).toBe(200);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: true })).status).toBe(200);
    for (const name of ['Blair', 'Casey', 'Devon']) expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${g.id}/join`, {})).status).toBe(200);
    w.app.now = Date.parse(g.starts_at) - 3 * HOUR;
    const out = await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: false });
    expect(out.data.lateFee).toBeDefined();
    expect((await w.rows(g.id))[0].late_drop_at).not.toBeNull();
  });

  it('a player dropping late still sends its Telegram (the alerts work here), while his Out, keep court never does', async () => {
    const w = await world();
    const g = (await w.ahead())[0];
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: true })).status).toBe(200);
    const phones = [];
    for (const name of ['Blair', 'Casey', 'Devon']) {
      const p = await playerPhone(w, name);
      phones.push(p);
      expect((await p.call('POST', `/api/sessions/${g.id}/join`, {})).status).toBe(200);
    }
    w.app.now = Date.parse(g.starts_at) - 5 * HOUR;
    await w.app.settle();
    const n0 = w.sent.length;
    expect((await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: false, keepCourt: true })).status).toBe(200);
    await w.app.settle();
    expect(w.sent.length).toBe(n0);
    expect((await phones[0].call('POST', `/api/sessions/${g.id}/withdraw`, {})).status).toBe(200);
    await w.app.settle();
    expect(w.sent.length).toBeGreaterThan(n0);
  });

  it('the backfill: counts the games already there without him, puts him in each once (a hidden one too, Zip 121b); skips a game he left', async () => {
    const { autoInBackfill } = await import('../server/autoIn');
    const w = await world();
    const games = await w.ahead();
    expect(games.length).toBeGreaterThan(3);
    // He left the first by choice (a row of his already there), and the second is hidden from the lists.
    expect((await w.organizer.call('POST', `/api/admin/sessions/${games[0].id}/me`, { in: true })).status).toBe(200);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${games[0].id}/me`, { in: false, keepCourt: true })).status).toBe(200);
    await w.app.db
      .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('h1', (SELECT id FROM groups), ?, 'admin_hidden_game', 'mark', ?)")
      .bind(games[1].id, new Date(w.app.now).toISOString())
      .run();
    const group = await w.app.db.prepare('SELECT * FROM groups').first<any>();
    const ctx: any = { db: w.app.db, env: w.app.env, nowMs: w.app.now, nowIso: new Date(w.app.now).toISOString(), req: new Request('https://x.test') };
    const dry = await autoInBackfill(ctx, group, false);
    expect(dry.games).toBe(games.length - 1);
    for (const g of games.slice(1)) expect(await w.rows(g.id)).toEqual([]);
    const run = await autoInBackfill(ctx, group, true);
    expect(run.joined).toBe(games.length - 1);
    for (const g of games.slice(1)) expect((await w.rows(g.id)).map((r: any) => r.status)).toEqual(['confirmed']);
    expect((await w.rows(games[0].id)).map((r: any) => r.status)).toEqual(['withdrawn']);
    // The hidden game: he is in, and with only him in it stays hidden (the only-me rule: no money).
    expect((await w.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
    const d = (await w.organizer.call('GET', '/api/admin/dashboard')).data;
    expect(d.sessions.find((s: any) => s.id === games[1].id).hiddenFromList).toBe(true);
    // Again: nothing left to do, never a second row.
    expect((await autoInBackfill(ctx, group, true)).games).toBe(0);
    for (const g of games) expect((await w.rows(g.id)).length).toBeLessThanOrEqual(1);
  });

  it('his own player screen says autoIn; every other player\'s answer has no such key', async () => {
    const w = await world();
    const alexPhone = await playerPhone(w, 'Alex');
    const blair = await playerPhone(w, 'Blair');
    expect((await alexPhone.call('GET', '/api/group')).data.autoIn).toBe(true);
    const b = (await blair.call('GET', '/api/group')).data;
    expect('autoIn' in b).toBe(false);
    // Off: not even for him.
    expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: false })).status).toBe(200);
    expect('autoIn' in (await alexPhone.call('GET', '/api/group')).data).toBe(false);
  });
  it('review fixes: keep court only while the sync is on; auto-in writes History; a game with a late drop gets him too, and the late fee stays (his seat is never a sub)', async () => {
    const { autoInBackfill } = await import('../server/autoIn');
    const w = await world();
    expect((await w.organizer.call('PUT', '/api/admin/late-fees', { on: true })).status).toBe(200);
    const games = await w.ahead();
    // Blair joins game 0 and drops late: a late drop sits on it. Auto-in must not clear it (his join would count as her sub).
    const blair = await playerPhone(w, 'Blair');
    for (const name of ['Casey', 'Devon', 'Emery']) expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${games[0].id}/join`, {})).status).toBe(200);
    expect((await blair.call('POST', `/api/sessions/${games[0].id}/join`, {})).status).toBe(200);
    const keep = w.app.now;
    w.app.now = Date.parse(games[0].starts_at) - 3 * HOUR;
    expect((await blair.call('POST', `/api/sessions/${games[0].id}/withdraw`, {})).status).toBe(200);
    const lateBefore = await w.rows(games[0].id, w.byName.Blair);
    expect(lateBefore[0].late_drop_at).not.toBeNull();
    const group = await w.app.db.prepare('SELECT * FROM groups').first<any>();
    const ctx: any = { db: w.app.db, env: w.app.env, nowMs: w.app.now, nowIso: new Date(w.app.now).toISOString(), req: new Request('https://x.test') };
    const creditBefore = await w.credit();
    const run = await autoInBackfill(ctx, group, true);
    expect(run.ids).toContain(games[0].id);
    expect((await w.rows(games[0].id)).map((r: any) => r.status)).toEqual(['confirmed']);
    // Blair's late drop is untouched: same row, still owing, no credit moved (his auto-in seat is not a sub).
    expect(await w.rows(games[0].id, w.byName.Blair)).toEqual(lateBefore);
    expect(await w.credit()).toEqual(creditBefore);
    // History: one player_join line per game he was put in, marked auto_in.
    const lines = (await w.app.db.prepare("SELECT session_id, details_json FROM admin_audit_log WHERE action = 'player_join'").all<any>()).results.filter((r: any) => JSON.parse(r.details_json).source === 'auto_in');
    expect(lines.length).toBe(run.joined);
    expect(new Set(lines.map((l: any) => l.session_id)).size).toBe(run.joined);
    // Sync off: a stale page's keepCourt tap is a plain Out, late fee and all.
    w.app.now = keep;
    const g = games[1];
    for (const name of ['Casey', 'Devon', 'Emery']) expect((await (await playerPhone(w, name)).call('POST', `/api/sessions/${g.id}/join`, {})).status).toBe(200);
    expect((await w.organizer.call('PUT', '/api/admin/courtreserve-switch', { on: false })).status).toBe(200);
    w.app.now = Date.parse(g.starts_at) - 3 * HOUR;
    const out = await w.organizer.call('POST', `/api/admin/sessions/${g.id}/me`, { in: false, keepCourt: true });
    expect(out.data.lateFee).toBeDefined();
    expect((await w.rows(g.id))[0].late_drop_at).not.toBeNull();
  });
});
