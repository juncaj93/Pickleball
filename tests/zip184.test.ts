// Zip 184: the Activity line for a credit sign-up, the month of history with "Older", and the two Pickup tourney fixes.
import { describe, expect, it } from 'vitest';
import { activityText, foldAutoCredit } from '../shared/activity';
import type { ActivityEntry } from '../shared/api';
import { historyCutoffMs, onHistoryList } from '../shared/history';
import { isLongName } from '../shared/nameOrder';
import { quickGone } from '../shared/quickTourney';
import { lookbackRead } from '../server/repo';
import { isReadSql } from '../server/viewOnly';
import { DAY, setupGroup } from './harness';
import { admin, cardOf, quickOf, quickWorld, start } from './zip183-world';

const TZ = 'America/New_York';

describe('Activity: a sign-up that used credit is one line', () => {
  const line = (id: string, action: string, details: Record<string, unknown>, createdAt = '2026-12-10T15:00:00.000Z'): ActivityEntry => ({
    id,
    actorLabel: 'Cam',
    action,
    details,
    createdAt,
    sessionStartsAt: '2026-12-16T01:00:00.000Z',
  });
  const join = line('a', 'player_join', { name: 'Cam', status: 'confirmed' });
  const used = line('b', 'credit_used', { player: 'Cam', amountCents: 500, auto: true });

  it('folds the automatic credit line into the sign-up', () => {
    const out = foldAutoCredit([used, join]);
    expect(out).toHaveLength(1);
    expect(activityText(out[0], TZ, 'Alex')).toMatch(/· auto \$5 credit$/);
  });
  it('leaves it alone with no sign-up to join: another player, a later tap, a hand entry', () => {
    expect(foldAutoCredit([used, line('a', 'player_join', { name: 'Dan' })])).toHaveLength(2);
    expect(foldAutoCredit([used, line('a', 'player_join', { name: 'Cam' }, '2026-12-10T16:00:00.000Z')])).toHaveLength(2);
    expect(foldAutoCredit([line('b', 'credit_used', { player: 'Cam', amountCents: 500 }), join])).toHaveLength(2);
  });
});

describe('the history reads are reads', () => {
  // A semicolon inside a comment once made this count as a write, which threw away everything the screen had read.
  it('both forms of the "how far back" read', () => {
    for (const ext of [true, false]) expect(isReadSql(lookbackRead('g', Date.now(), DAY, ext).sql)).toBe(true);
  });
});

describe('History: about a month, then Older; nothing owed ever drops off', () => {
  async function world() {
    const ctx = await setupGroup();
    await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
    const raw = ctx.app.db.raw;
    const gid = (raw.prepare('SELECT id FROM groups').get() as { id: string }).id;
    raw.exec('UPDATE groups SET first_session_date = NULL');
    // As on live: the organizer is saved by id, not only by name.
    raw.prepare('UPDATE groups SET organizer_player_id = ?').run(ctx.byName.Alex);
    const iso = (ms: number) => new Date(ms).toISOString();
    const game = (id: string, daysAgo: number, finalized: boolean, seats: [string, 'unpaid' | 'paid'][] = [], booking = 'booked') => {
      const at = ctx.app.now - daysAgo * DAY;
      raw
        .prepare('INSERT INTO sessions (id, group_id, starts_at, ends_at, booking_status, finalized_at, final_price_cents, final_played_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, gid, iso(at), iso(at + 7_200_000), booking, finalized ? iso(at + 8_000_000) : null, finalized ? 1400 : null, finalized ? seats.length : null, iso(at), iso(at));
      for (const [name, pay] of seats)
        raw
          .prepare("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, updated_at, payment_status, paid_at, payment_amount_cents, played) VALUES (?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, 1)")
          .run(`${id}-${name}`, id, ctx.byName[name], iso(at), iso(at), pay, pay === 'paid' ? iso(at) : null, pay === 'paid' ? 1400 : null);
    };
    game('recent', 10, true, [['Blair', 'paid']]);
    game('old-paid', 50, true, [['Blair', 'paid']]);
    game('old-owed', 120, true, [['Casey', 'unpaid']]);
    game('old-open', 60, false, [['Devon', 'paid']]);
    game('old-nobody', 12, false, [], 'needs_booking');
    game('old-only-me', 13, false, [['Alex', 'unpaid']], 'needs_booking');
    // Nobody in, but the court was booked: that is money, so it stays.
    game('booked-empty', 14, false);
    return ctx;
  }
  const load = async (ctx: Awaited<ReturnType<typeof world>>, q = '') => (await ctx.organizer.call('GET', `/api/admin/dashboard${q}`)).data;
  const listed = (d: any, now: number) =>
    d.sessions.filter((s: any) => Date.parse(s.endsAt) <= now && !s.emptyGame && onHistoryList(s, Date.parse(d.history.cutoff))).map((s: any) => s.id).sort();

  it('lists the last month plus anything open; Older brings more; the money is the same either way', async () => {
    const ctx = await world();
    const first = await load(ctx);
    expect(listed(first, ctx.app.now)).toEqual(['booked-empty', 'old-open', 'old-owed', 'recent']);
    expect(first.history.more).toBe(true);
    const more = await load(ctx, '?older=1');
    expect(listed(more, ctx.app.now)).toEqual(['booked-empty', 'old-open', 'old-owed', 'old-paid', 'recent']);
    const money = (d: any) => d.players.map((p: any) => [p.name, p.creditCents, p.owesCents, p.heldCents, p.balanceCents]);
    expect(money(more)).toEqual(money(first));
    // Nothing left to bring once only listed (still open) games are older than the line.
    expect((await load(ctx, '?older=2')).history.more).toBe(false);
    // Last month is always whole, so Money opens it from the same answer.
    expect(first.history.since <= '2026-09-01T04:00:00.000Z').toBe(true);
    const nobody = first.sessions.find((s: any) => s.id === 'old-nobody');
    expect(nobody.emptyGame).toBe(true);
    expect(first.sessions.find((s: any) => s.id === 'old-only-me').emptyGame).toBe(true);
  });

  it('your own unmarked court seat holds nothing; money paid on an unfinalized game does', async () => {
    const ctx = await world();
    const raw = ctx.app.db.raw;
    const row = (id: string) => raw.prepare('SELECT starts_at, ends_at, group_id FROM sessions WHERE id = ?').get(id) as { starts_at: string; ends_at: string; group_id: string };
    const add = (id: string, daysAgo: number, finalized: boolean, name: string, status: string, pay: string) => {
      const at = ctx.app.now - daysAgo * DAY;
      const iso = new Date(at).toISOString();
      raw
        .prepare('INSERT INTO sessions (id, group_id, starts_at, ends_at, booking_status, finalized_at, final_price_cents, final_played_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, row('recent').group_id, iso, new Date(at + 7_200_000).toISOString(), 'booked', finalized ? iso : null, finalized ? 1400 : null, finalized ? 1 : null, iso, iso);
      raw
        .prepare('INSERT INTO session_players (id, session_id, player_id, status, claimed_at, updated_at, payment_status, paid_at, payment_amount_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(`${id}-s`, id, ctx.byName[name], status, iso, iso, pay, pay === 'paid' ? iso : null, pay === 'paid' ? 1400 : null);
    };
    add('very-old-alex', 300, true, 'Alex', 'confirmed', 'unpaid');
    let d = await load(ctx);
    expect(d.sessions.map((s: any) => s.id)).not.toContain('very-old-alex');
    add('old-left-paid', 70, false, 'Emery', 'withdrawn', 'paid');
    d = await load(ctx);
    expect(listed(d, ctx.app.now)).toContain('old-left-paid');
    expect(d.sessions.find((s: any) => s.id === 'old-left-paid').needsFinalize).toBe(true);
  });

  it('no Older button when the only older game has nothing on it', async () => {
    const ctx = await world();
    const raw = ctx.app.db.raw;
    raw.prepare("DELETE FROM session_players WHERE session_id IN ('old-paid', 'old-owed', 'old-open')").run();
    raw.prepare("UPDATE sessions SET finalized_at = NULL, booking_status = 'needs_booking' WHERE id IN ('old-paid', 'old-owed', 'old-open')").run();
    expect((await load(ctx)).history.more).toBe(false);
  });

  it('a nonsense ?older changes nothing', async () => {
    const ctx = await world();
    for (const q of ['?older=-3', '?older=abc', '?older=1e9']) expect((await load(ctx, q)).history.cutoff >= new Date(historyCutoffMs(ctx.app.now, 60)).toISOString()).toBe(true);
  });
});

describe('Pickup tourney', () => {
  it('Start now, then the game moved to another day before a score: not started, and Start now works again that day', async () => {
    const ctx = await quickWorld();
    ctx.app.now = ctx.startMs - 4 * 3_600_000;
    const id = (await start(ctx, 'americano')).data.id;
    expect((await admin(ctx, id, 'games', { action: 'start' })).status).toBe(200);
    expect((await cardOf(ctx, 'Casey')).day.started).toBe(true);
    const move = ctx.app.db.raw.prepare('SELECT starts_at, ends_at FROM sessions WHERE id = ?').get(ctx.sid) as { starts_at: string; ends_at: string };
    const later = (iso: string) => new Date(Date.parse(iso) + DAY).toISOString();
    ctx.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(later(move.starts_at), later(move.ends_at), ctx.sid);
    expect((await quickOf(ctx)).tour.startedEarly).toBeUndefined();
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    ctx.app.now = ctx.startMs + DAY - 4 * 3_600_000;
    expect((await quickOf(ctx)).tour.startNow).toBe(true);
    expect((await admin(ctx, id, 'games', { action: 'start' })).status).toBe(200);
    expect((await quickOf(ctx)).tour.startedEarly).toBeTruthy();
    expect((await cardOf(ctx, 'Casey')).day.started).toBe(true);
  });

  it('"not in the game now" names the right one when a guest and a player share a name', () => {
    // Set up with the player Sam and Vic's guest Sam: the guest's name carried "(Vic)".
    const who = [
      { name: 'Sam', player: 's', host: null },
      { name: 'Vic', player: 'v', host: null },
      { name: 'Sam (Vic)', player: null, host: 'v' },
    ];
    const vic = { id: 'v', name: 'Vic', guests: ['Sam'] };
    const sam = { id: 's', name: 'Sam', guests: [] };
    expect(quickGone(who, [vic, sam])).toEqual([]);
    // The player Sam drops: it is Sam who is missing, not Vic's guest.
    expect(quickGone(who, [vic])).toEqual(['Sam']);
    // The guest drops: the guest is named.
    expect(quickGone(who, [{ ...vic, guests: [] }, sam])).toEqual(['Sam (Vic)']);
  });

  it('a guest set up alone under a name a player later takes is still the guest', () => {
    const who = [
      { name: 'Vic', player: 'v', host: null },
      { name: 'Sam', player: null, host: 'v' },
    ];
    expect(quickGone(who, [{ id: 'v', name: 'Vic', guests: ['Sam'] }, { id: 's', name: 'Sam', guests: [] }])).toEqual([]);
    expect(quickGone(who, [{ id: 'v', name: 'Vic', guests: [] }, { id: 's', name: 'Sam', guests: [] }])).toEqual(['Sam (Vic)']);
  });
});

describe('Who are you?', () => {
  it('only a long word gets the smaller type', () => {
    expect(['Alex', 'Brandon', 'Sam (Vic)', 'Mary Jane Watson'].filter(isLongName)).toEqual([]);
    expect(['Christopher', 'Bartholomew J'].filter(isLongName)).toHaveLength(2);
  });
});
