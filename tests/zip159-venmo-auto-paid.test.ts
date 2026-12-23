// Zip 159 (🎾159.venmo): the site's side of "Venmo auto-paid". The Venmo mail Worker POSTs a checked payment's facts to /api/cron/venmo-email;
// an exact match (one player, one game or ticket, the exact amount still owed, not already paid) is marked paid through the very code of the
// organizer's Mark paid. Everything else is recorded with only the ID, the amount, the time and the result. Fake names, fake IDs.
import { describe, expect, it } from 'vitest';
import { DAY, playerPhone, setupGroup } from './harness';
import { activityText } from '../shared/activity';
import { venmoStatusLine } from '../shared/venmoAutoPaid';
import { namesAgree, noteDay, pickPlayer } from '../server/venmoAutoPaid';
import { formatShortDate } from '../shared/time';

const SECRET = 'venmo-mail-secret-for-tests-0123456789abcdef';
type G = Awaited<ReturnType<typeof setupGroup>>;
let txn = 4200000000000000000n;
const nextTxn = () => String(++txn);

async function world(opts: { env?: Record<string, unknown>; telegram?: boolean } = {}) {
  const g = await setupGroup();
  const messages: { text: string }[] = [];
  g.app.env = {
    ...g.app.env,
    VENMO_MAIL_SECRET: SECRET,
    ...(opts.telegram ? { TELEGRAM_BOT_TOKEN: '123456:FAKE-test-token-never-real', TELEGRAM_CHAT_ID: '9988776655' } : {}),
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      messages.push(JSON.parse(String(init.body)));
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch,
    ...opts.env,
  };
  await g.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const games = (await g.organizer.call('GET', '/api/admin/dashboard')).data.sessions.filter((s: any) => Date.parse(s.startsAt) > g.app.now);
  return { g, messages, games };
}

const post = async (g: G, body: unknown, secret: string | null = SECRET) => {
  const r = await g.organizer.call('POST', '/api/cron/venmo-email', body, secret === null ? {} : { 'X-Venmo-Secret': secret });
  await g.app.settle();
  return r;
};
const noteFor = (g: G, startsAt: string, name: string) => `Pickleball ${formatShortDate(startsAt, 'America/Detroit').replace(/,/g, '')} - ${name}`;
const payment = (g: G, over: Record<string, unknown>) => ({ kind: 'payment', txnId: nextTxn(), amountCents: 1400, payer: 'Blair Stone', note: null, paidAtMs: g.app.now, ...over });
const join = async (g: G, name: string, id: string) => expect((await (await playerPhone(g, name)).call('POST', `/api/sessions/${id}/join`, {})).status).toBe(200);
const seat = (g: G, sid: string, name: string) =>
  g.app.db.raw.prepare('SELECT payment_status, payment_amount_cents, self_paid_at FROM session_players WHERE session_id = ? AND player_id = ?').get(sid, g.byName[name]) as Record<string, any>;
const rows = (g: G) => g.app.db.raw.prepare('SELECT * FROM venmo_seen ORDER BY received_at, rowid').all() as Record<string, any>[];
const switchOn = async (g: G, on = true) => expect((await g.organizer.call('PUT', '/api/admin/venmo-auto-paid-switch', { on })).status).toBe(200);
const history = async (g: G) => {
  const d = (await g.organizer.call('GET', '/api/admin/dashboard')).data;
  return (d.audit as any[]).map((e) => activityText(e, 'America/Detroit', 'Alex'));
};

describe('the door: only the Venmo mail Worker', () => {
  it('wrong or missing secret: 401, nothing recorded, nothing marked', async () => {
    const { g, games } = await world();
    await join(g, 'Blair', games[0].id);
    const body = payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') });
    expect((await post(g, body, null)).status).toBe(401);
    expect((await post(g, body, 'x'.repeat(44))).status).toBe(401);
    expect(rows(g)).toEqual([]);
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('unpaid');
  });
  it('a site with no secret set refuses everything', async () => {
    const { g } = await world({ env: { VENMO_MAIL_SECRET: undefined } });
    expect((await post(g, payment(g, {}))).status).toBe(401);
  });
  it('bad shapes: 400 (a made-up note format, a fraction of a cent, no ID)', async () => {
    const { g } = await world();
    expect((await post(g, payment(g, { note: 'coffee' }))).status).toBe(400);
    expect((await post(g, payment(g, { amountCents: 14.5 }))).status).toBe(400);
    expect((await post(g, payment(g, { txnId: '' }))).status).toBe(400);
    expect((await post(g, { kind: 'other' })).status).toBe(400);
  });
});

describe('the switch OFF (how it ships): records, marks nothing', () => {
  it('a match is "would mark paid", the seat stays unpaid, History says nothing', async () => {
    const { g, games } = await world();
    await join(g, 'Blair', games[0].id);
    const before = (await history(g)).length;
    const r = await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') }));
    expect(r.data).toEqual({ ok: true, result: 'would_mark' });
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('unpaid');
    expect(await history(g)).toHaveLength(before);
    expect(rows(g)[0]).toMatchObject({ result: 'would_mark', player_id: g.byName.Blair, session_id: games[0].id, payer: 'Blair Stone', amount_cents: 1400 });
    const status = (await g.organizer.call('GET', '/api/admin/venmo-status')).data.line as string;
    expect(status).toMatch(/· Blair \$14\.00 \w{3} \w{3} \d{1,2}: would mark paid$/);
  });
  it('the kill switch (VENMO_AUTO_PAID = off) wins over the Settings row', async () => {
    const { g, games } = await world({ env: { VENMO_AUTO_PAID: 'off' } });
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') }))).data.result).toBe('would_mark');
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('unpaid');
  });
});

describe('the switch ON: an exact match is Mark paid', () => {
  it('marks paid exactly like the tap; History says a Venmo email did it; a second copy of the email does nothing', async () => {
    const { g, games, messages } = await world({ telegram: true });
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    const body = payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') });
    expect((await post(g, body)).data).toEqual({ ok: true, result: 'marked_paid' });
    expect(seat(g, games[0].id, 'Blair')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400, self_paid_at: null });
    expect(await history(g)).toContain('Venmo email marked Blair paid');
    // Replayed or re-forwarded: the Transaction ID is already here.
    expect((await post(g, body)).data).toEqual({ ok: true, result: 'duplicate' });
    expect(rows(g).filter((r) => r.txn_id === body.txnId)).toHaveLength(1);
    // No Telegram on a match (Alex's choice).
    expect(messages).toEqual([]);
    expect((await g.organizer.call('GET', '/api/admin/venmo-status')).data.line).toMatch(/Blair \$14\.00 .*: marked paid$/);
  });
  it('credit covered part: the amount owed after credit matches, the full price does not', async () => {
    const { g, games } = await world();
    await switchOn(g);
    const pot = () => Number((g.app.db.raw.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE 0 END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL").get(g.byName.Casey) as { c: number }).c);
    expect((await g.organizer.call('PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
    expect((await g.organizer.call('POST', `/api/admin/players/${g.byName.Casey}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Test credit', seen: pot() })).status).toBe(200);
    await join(g, 'Casey', games[0].id);
    const note = noteFor(g, games[0].startsAt, 'Casey');
    expect((await post(g, payment(g, { note, payer: 'Casey Jones', amountCents: 1400 }))).data.result).toBe('no_match');
    expect(seat(g, games[0].id, 'Casey').payment_status).toBe('unpaid');
    expect((await post(g, payment(g, { note, payer: 'Casey Jones', amountCents: 900 }))).data.result).toBe('marked_paid');
    expect(seat(g, games[0].id, 'Casey')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400 });
  });
  it('an I paid waiting: the email confirms it (as Mark paid does); History says confirmed by a Venmo email', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Devon', games[0].id);
    expect((await (await playerPhone(g, 'Devon')).call('POST', `/api/sessions/${games[0].id}/paid`, { paid: true })).status).toBe(200);
    expect(seat(g, games[0].id, 'Devon').self_paid_at).not.toBeNull();
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Devon'), payer: 'Devon Park' }))).data.result).toBe('marked_paid');
    expect(seat(g, games[0].id, 'Devon')).toMatchObject({ payment_status: 'paid', self_paid_at: null });
    expect(await history(g)).toContain('Venmo email confirmed Devon’s payment');
  });
});

describe('anything not exact does nothing (and keeps no name or note)', () => {
  it('wrong amount, already paid, not in that game, a different date, a name nobody has, a personal payment', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    await join(g, 'Emery', games[0].id);
    const tries = [
      payment(g, { note: noteFor(g, games[0].startsAt, 'Blair'), amountCents: 1300 }),
      payment(g, { note: noteFor(g, games[1].startsAt, 'Blair') }),
      payment(g, { note: noteFor(g, games[0].startsAt, 'Frankie'), payer: 'Frankie Lane' }),
      payment(g, { note: noteFor(g, games[0].startsAt, 'Nobody'), payer: 'Nobody Here' }),
      payment(g, { note: null, payer: 'Cafe Owner', amountCents: 650 }),
    ];
    for (const t of tries) expect((await post(g, t)).data.result).toBe('no_match');
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('unpaid');
    // Already paid by Alex: a later email changes nothing.
    expect((await g.organizer.call('POST', `/api/admin/sessions/${games[0].id}/payment`, { playerId: g.byName.Emery, paid: true })).status).toBe(200);
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Emery'), payer: 'Emery Ross' }))).data.result).toBe('no_match');
    // PRIVACY: a non-match keeps only the ID, the amount, the time and the result.
    // Zip 182: "already paid" by Alex's own mark keeps the ids of the spot (server/venmoSecond.ts); never a name or a note.
    for (const r of rows(g) as { player_id: string | null }[]) expect(r).toMatchObject({ result: 'no_match', tournament_id: null, payer: null, note: null });
    const spots = (rows(g) as { player_id: string | null; session_id: string | null }[]).filter((r) => r.player_id || r.session_id);
    expect(spots).toMatchObject([{ player_id: g.byName.Emery, session_id: games[0].id }]);
    expect((await g.organizer.call('GET', '/api/admin/venmo-status')).data.line).toMatch(/· \$14\.00: ignored \(already paid\)$/);
  });
  it('the organizer is never marked (he pays the venue, not the group)', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Alex', games[0].id);
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Alex'), payer: 'Alex J' }))).data.result).toBe('no_match');
  });
  it('a canceled game: no match', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    expect((await g.organizer.call('POST', `/api/admin/sessions/${games[0].id}/decision`, { decision: 'cancel', confirm: true })).status).toBe(200);
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') }))).data.result).toBe('no_match');
  });
  it('a rejected email (failed a check in the Worker): recorded with only the ID and the amount, never blocks the real payment of that ID', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    const id = nextTxn();
    expect((await post(g, { kind: 'rejected', txnId: id, amountCents: 1400 })).data.result).toBe('rejected');
    expect(rows(g)[0]).toMatchObject({ result: 'rejected', txn_id: id, amount_cents: 1400, payer: null, note: null });
    expect((await post(g, payment(g, { txnId: id, note: noteFor(g, games[0].startsAt, 'Blair') }))).data.result).toBe('marked_paid');
  });
});

describe('two players with the same first name', () => {
  it("the payer's own name decides; still two (or none): nothing", async () => {
    const { g, games } = await world();
    await switchOn(g);
    g.app.db.raw.prepare("UPDATE players SET display_name = 'Ryan S.' WHERE id = ?").run(g.byName.Blair);
    g.app.db.raw.prepare("UPDATE players SET display_name = 'Ryan T.' WHERE id = ?").run(g.byName.Casey);
    await join(g, 'Blair', games[0].id);
    await join(g, 'Casey', games[0].id);
    const note = `Pickleball ${formatShortDate(games[0].startsAt, 'America/Detroit').replace(/,/g, '')} - Ryan`;
    expect((await post(g, payment(g, { note, payer: 'Ryan Jones' }))).data.result).toBe('no_match');
    expect((await post(g, payment(g, { note, payer: 'Ryan Smith' }))).data.result).toBe('marked_paid');
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('paid');
    expect(seat(g, games[0].id, 'Casey').payment_status).toBe('unpaid');
  });
  it('pure pieces', () => {
    const ps = [
      { id: 'a', display_name: 'Ryan S.' },
      { id: 'b', display_name: 'Ryan T.' },
      { id: 'c', display_name: 'Peter' },
      { id: 'd', display_name: 'Christopher V.' },
    ];
    expect(pickPlayer(ps, 'Peter', 'Whoever Paid')?.id).toBe('c');
    expect(pickPlayer(ps, 'Ryan S.', 'Ryan Smith')?.id).toBe('a');
    expect(pickPlayer(ps, 'Ryan S.', 'Ryan Thomas')).toBeNull();
    expect(pickPlayer(ps, 'Ryan', 'Ryan Turner')?.id).toBe('b');
    expect(pickPlayer(ps, 'Ryan', 'Ryan')).toBeNull();
    expect(pickPlayer(ps, 'Christopher', 'Chris Vance')).toBe(ps[3]);
    expect(pickPlayer(ps, 'Nobody', 'Nobody')).toBeNull();
    expect(namesAgree('Christopher V.', 'Christopher Vance')).toBe(true);
    expect(namesAgree('Christopher V.', 'Christopher Lee')).toBe(false);
    // The note's day: the year that makes it that weekday, nearest the payment.
    expect(noteDay({ weekday: 'Tue', month: 12, day: 15 }, 'America/Detroit', Date.parse('2026-12-15T15:00:00Z'))).toEqual({ y: 2026, m: 12, d: 15 });
    expect(noteDay({ weekday: 'Tue', month: 12, day: 29 }, 'America/Detroit', Date.parse('2027-01-02T15:00:00Z'))).toEqual({ y: 2026, m: 12, d: 29 });
    expect(noteDay({ weekday: 'Wed', month: 12, day: 15 }, 'America/Detroit', Date.parse('2026-12-15T15:00:00Z'))).toBeNull();
  });
});

describe('tournament tickets', () => {
  async function tour() {
    const w = await world();
    const { g } = w;
    expect((await g.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
    const created = await g.organizer.call('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: ['2026-11-10', '2026-11-12'], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
    expect(created.status, created.text).toBe(200);
    const tid = created.data.id as string;
    for (const n of ['Blair', 'Casey']) {
      const r = await (await playerPhone(g, n)).call('POST', '/api/tournament/signup', { tournamentId: tid, level: 300, dates: ['2026-11-12'] });
      expect(r.status, r.text).toBe(200);
    }
    expect((await g.organizer.call('PUT', `/api/admin/tournament/${tid}/date`, { date: '2026-11-12' })).status).toBe(200);
    const ticket = (name: string) => g.app.db.raw.prepare('SELECT * FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(tid, g.byName[name]) as Record<string, any> | undefined;
    return { ...w, tid, ticket };
  }
  it('Mark paid on a ticket ("The Cold Open ticket - Peter" format); the wrong amount does nothing', async () => {
    const { g, ticket } = await tour();
    await switchOn(g);
    expect((await post(g, payment(g, { note: 'Winter Classic ticket - Blair', amountCents: 1500 }))).data.result).toBe('no_match');
    expect(ticket('Blair')).toBeUndefined();
    expect((await post(g, payment(g, { note: 'Winter Classic ticket - Blair', amountCents: 1600 }))).data.result).toBe('marked_paid');
    expect(ticket('Blair')).toMatchObject({ paid_cents: 1600 });
    expect(await history(g)).toContain('Venmo email marked Blair paid $16 for the Winter Classic');
  });
  it('an I paid waiting on a ticket: the email confirms it', async () => {
    const { g, tid, ticket } = await tour();
    await switchOn(g);
    const casey = await playerPhone(g, 'Casey');
    expect((await casey.call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: 1600 })).status).toBe(200);
    expect((await casey.call('POST', '/api/tournament/paid', { tournamentId: tid, cents: 1600 })).status).toBe(200);
    expect(ticket('Casey')).toMatchObject({ claim_cents: 1600 });
    expect((await post(g, payment(g, { note: 'Winter Classic ticket - Casey', payer: 'Casey Jones', amountCents: 1600 }))).data.result).toBe('marked_paid');
    expect(ticket('Casey')).toMatchObject({ claim_cents: 0, paid_cents: 1600 });
  });
  it('a ticket for someone not on the list, or a tournament nobody made: nothing', async () => {
    const { g } = await tour();
    await switchOn(g);
    expect((await post(g, payment(g, { note: 'Winter Classic ticket - Devon', payer: 'Devon Park', amountCents: 1600 }))).data.result).toBe('no_match');
    expect((await post(g, payment(g, { note: 'Summer Slam ticket - Blair', amountCents: 1600 }))).data.result).toBe('no_match');
  });
});

describe('upkeep, limits, Google confirmation', () => {
  it('rows older than 120 days go when the next email arrives', async () => {
    const { g } = await world();
    await post(g, { kind: 'rejected', txnId: nextTxn(), amountCents: 500 });
    g.app.advance(121 * DAY);
    await post(g, { kind: 'rejected', txnId: nextTxn(), amountCents: 600 });
    expect(rows(g).map((r) => r.amount_cents)).toEqual([600]);
  });
  it('at most 60 emails an hour are looked at', async () => {
    const { g } = await world();
    for (let i = 0; i < 60; i++) expect((await post(g, { kind: 'rejected', txnId: null, amountCents: null })).data.result).toBe('rejected');
    expect((await post(g, { kind: 'rejected', txnId: null, amountCents: null })).data).toEqual({ ok: true, result: 'skipped', skipped: 'limit' });
    expect(rows(g)).toHaveLength(60);
  });
  it("Gmail's forwarding confirmation for the new address: ONE Telegram with the code", async () => {
    const { g, messages } = await world({ telegram: true });
    const r = await post(g, { kind: 'gmail_text', subject: '(#123456789) Gmail Forwarding Confirmation - Receive Mail from alexjuncaj@gmail.com', body: 'alexjuncaj@gmail.com has requested to automatically forward mail.', code: '123456789' });
    expect(r.data).toEqual({ ok: true, sent: true });
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toContain('Gmail forwarding code: 123456789');
  });
  it('the switch and the status line are organizer only', async () => {
    const { g } = await world();
    const other = g.app.client();
    expect((await other.call('GET', '/api/admin/venmo-status')).status).toBe(401);
    expect((await other.call('PUT', '/api/admin/venmo-auto-paid-switch', { on: true })).status).toBe(401);
    expect((await g.organizer.call('GET', '/api/admin/venmo-status')).data.line).toBe('No Venmo email yet');
    await switchOn(g);
    expect((await g.organizer.call('GET', '/api/admin/dashboard')).data.venmoAutoPaidForAll).toBe(true);
    expect(await history(g)).toContain('Alex switched “Venmo auto-paid” on');
  });
  it('status line words', () => {
    const at = '2026-12-15T15:31:00Z';
    expect(venmoStatusLine({ at, result: 'marked_paid', amountCents: 1400, player: 'Ryan', gameStartsAt: '2026-12-16T00:00:00Z', tournament: null }, 'America/Detroit')).toBe('Tue 10:31 AM · Ryan $14.00 Tue Dec 15: marked paid');
    expect(venmoStatusLine({ at, result: 'would_mark', amountCents: 1800, player: 'Peter', gameStartsAt: null, tournament: 'The Cold Open' }, 'America/Detroit')).toBe('Tue 10:31 AM · Peter $18.00 The Cold Open: would mark paid');
    expect(venmoStatusLine({ at, result: 'rejected', amountCents: null, player: null, gameStartsAt: null, tournament: null }, 'America/Detroit')).toBe('Tue 10:31 AM · ignored');
    expect(venmoStatusLine(null, 'America/Detroit')).toBe('No Venmo email yet');
  });
});

// Alex, Dec 15: tickets with an EARLY price. The amount must be exactly what the organizer's ticket Mark paid takes at that moment
// (shared/earlyBird.ts ticketPrice through server/tournamentTickets.ts): early before the deadline, the regular price after (a lock in with no
// money on it does not keep the early price), a ticket with money on it its own price. Clock: Mon Oct 26, 12 PM Eastern (tests/harness.ts).
describe('tournament tickets with an early price (The Americano Classic)', () => {
  const UNTIL = '2026-10-30T23:00:00.000Z'; // Fri Oct 30, 7:00 PM EDT
  const NOTE = (name: string) => `The Americano Classic ticket - ${name}`;
  async function early() {
    const w = await world();
    const { g } = w;
    expect((await g.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
    expect((await g.organizer.call('PUT', '/api/admin/early-bird-switch', { on: true })).status).toBe(200);
    const created = await g.organizer.call('POST', '/api/admin/tournament', { name: 'The Americano Classic', dates: ['2026-11-05', '2026-11-12'], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
    expect(created.status, created.text).toBe(200);
    const tid = created.data.id as string;
    for (const n of ['Blair', 'Casey', 'Devon']) {
      const r = await (await playerPhone(g, n)).call('POST', '/api/tournament/signup', { tournamentId: tid, level: 300, dates: ['2026-11-12'] });
      expect(r.status, r.text).toBe(200);
    }
    expect((await g.organizer.call('PUT', `/api/admin/tournament/${tid}/date`, { date: '2026-11-12' })).status).toBe(200);
    const e = await g.organizer.call('PUT', `/api/admin/tournament/${tid}/early`, { earlyCents: 1400, until: UNTIL });
    expect(e.status, e.text).toBe(200);
    await switchOn(g);
    const ticket = (name: string) => g.app.db.raw.prepare('SELECT price_cents, paid_cents, claim_cents FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(tid, g.byName[name]) as Record<string, number> | undefined;
    const pastDeadline = () => g.app.advance(Date.parse(UNTIL) + 3600_000 - g.app.now);
    return { ...w, tid, ticket, pastDeadline };
  }
  it('EARLY price before the deadline: $14 marks paid at $14; the regular $16 does nothing', async () => {
    const { g, ticket } = await early();
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1600 }))).data.result).toBe('no_match');
    expect(ticket('Blair')).toBeUndefined();
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1400 }))).data.result).toBe('marked_paid');
    expect(ticket('Blair')).toMatchObject({ price_cents: 1400, paid_cents: 1400 });
    expect(await history(g)).toContain('Venmo email marked Blair paid $14 for The Americano Classic');
  });
  it('REGULAR price after the deadline: the early $14 does nothing; $16 marks paid at $16', async () => {
    const { g, ticket, pastDeadline } = await early();
    pastDeadline();
    expect((await post(g, payment(g, { note: NOTE('Casey'), payer: 'Casey Jones', amountCents: 1400 }))).data.result).toBe('no_match');
    expect(ticket('Casey')).toBeUndefined();
    expect((await post(g, payment(g, { note: NOTE('Casey'), payer: 'Casey Jones', amountCents: 1600 }))).data.result).toBe('marked_paid');
    expect(ticket('Casey')).toMatchObject({ price_cents: 1600, paid_cents: 1600 });
  });
  it('locked in early but never paid, then the deadline passed: the early $14 does nothing (Mark paid would take $16)', async () => {
    const { g, tid, ticket, pastDeadline } = await early();
    expect((await (await playerPhone(g, 'Devon')).call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: 1400 })).status).toBe(200);
    expect(ticket('Devon')).toMatchObject({ price_cents: 1400, paid_cents: 0, claim_cents: 0 });
    pastDeadline();
    expect((await post(g, payment(g, { note: NOTE('Devon'), payer: 'Devon Park', amountCents: 1400 }))).data.result).toBe('no_match');
    expect((await post(g, payment(g, { note: NOTE('Devon'), payer: 'Devon Park', amountCents: 1600 }))).data.result).toBe('marked_paid');
    expect(ticket('Devon')).toMatchObject({ price_cents: 1600, paid_cents: 1600 });
  });
  it('an I paid of $14 sent before the deadline keeps its price: the $14 email confirms it after the deadline', async () => {
    const { g, tid, ticket, pastDeadline } = await early();
    const blair = await playerPhone(g, 'Blair');
    expect((await blair.call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: 1400 })).status).toBe(200);
    expect((await blair.call('POST', '/api/tournament/paid', { tournamentId: tid, cents: 1400 })).status).toBe(200);
    pastDeadline();
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1600 }))).data.result).toBe('no_match');
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1400 }))).data.result).toBe('marked_paid');
    expect(ticket('Blair')).toMatchObject({ price_cents: 1400, paid_cents: 1400, claim_cents: 0 });
  });
  it('not signed up, a name with no player, already paid: nothing', async () => {
    const { g, ticket } = await early();
    expect((await post(g, payment(g, { note: NOTE('Emery'), payer: 'Emery Ross', amountCents: 1400 }))).data.result).toBe('no_match');
    expect(ticket('Emery')).toBeUndefined();
    expect((await post(g, payment(g, { note: NOTE('Zed'), payer: 'Zed Ross', amountCents: 1400 }))).data.result).toBe('no_match');
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1400 }))).data.result).toBe('marked_paid');
    expect((await post(g, payment(g, { note: NOTE('Blair'), amountCents: 1400 }))).data.result).toBe('no_match');
    expect(ticket('Blair')).toMatchObject({ paid_cents: 1400 });
    for (const r of rows(g).filter((x) => x.result === 'no_match')) expect(r).toMatchObject({ payer: null, note: null, player_id: null, tournament_id: null });
  });
});

describe('review fixes (Dec 15)', () => {
  it('"Ryan" and "Ryan Jones" both in the game: a payment from Ryan Jones with the note "... - Ryan" marks nobody', async () => {
    const { g, games } = await world();
    await switchOn(g);
    g.app.db.raw.prepare("UPDATE players SET display_name = 'Ryan' WHERE id = ?").run(g.byName.Blair);
    g.app.db.raw.prepare("UPDATE players SET display_name = 'Ryan Jones' WHERE id = ?").run(g.byName.Casey);
    await join(g, 'Blair', games[0].id);
    await join(g, 'Casey', games[0].id);
    const note = `Pickleball ${formatShortDate(games[0].startsAt, 'America/Detroit').replace(/,/g, '')} - Ryan`;
    expect((await post(g, payment(g, { note, payer: 'Ryan Jones' }))).data.result).toBe('no_match');
    expect(seat(g, games[0].id, 'Blair').payment_status).toBe('unpaid');
    expect(seat(g, games[0].id, 'Casey').payment_status).toBe('unpaid');
    const ps = [
      { id: 'r', display_name: 'Ryan' },
      { id: 'j', display_name: 'Ryan Jones' },
    ];
    expect(pickPlayer(ps, 'Ryan', 'Ryan Jones')).toBeNull();
    expect(pickPlayer(ps, 'Ryan Jones', 'Ryan Jones')).toBeNull();
    expect(pickPlayer(ps, 'Ryan', 'Ryan Smith')?.id).toBe('r');
    expect(pickPlayer(ps, 'Ryan Jones', 'Ryan Smith')).toBeNull();
  });
  it('a seat with extra time paid together with it ("$17 due"): left for Alex', async () => {
    const { g, games } = await world();
    await switchOn(g);
    await join(g, 'Blair', games[0].id);
    await join(g, 'Blair', games[1].id);
    const seatId = (g.app.db.raw.prepare('SELECT id FROM session_players WHERE session_id = ? AND player_id = ?').get(games[1].id, g.byName.Blair) as { id: string }).id;
    g.app.db.raw.prepare('UPDATE session_players SET ext_via = ? WHERE session_id = ? AND player_id = ?').run(seatId, games[0].id, g.byName.Blair);
    expect((await post(g, payment(g, { note: noteFor(g, games[1].startsAt, 'Blair') }))).data.result).toBe('no_match');
    expect(seat(g, games[1].id, 'Blair').payment_status).toBe('unpaid');
  });
  it('refused emails never use up the places of genuine payments', async () => {
    const { g, games } = await world();
    await join(g, 'Blair', games[0].id);
    for (let i = 0; i < 61; i++) await post(g, { kind: 'rejected', txnId: null, amountCents: null });
    expect((await post(g, payment(g, { note: noteFor(g, games[0].startsAt, 'Blair') }))).data.result).toBe('would_mark');
  });
  it('the note readers take "The Americano Classic ticket - Name" and "The Cold Open ticket - Peter"', async () => {
    const { readSiteNote } = await import('../shared/venmoMail');
    expect(readSiteNote('The Americano Classic ticket - Peter')).toEqual({ kind: 'ticket', tournament: 'The Americano Classic', name: 'Peter' });
    expect(readSiteNote('The Cold Open ticket - Peter')).toEqual({ kind: 'ticket', tournament: 'The Cold Open', name: 'Peter' });
  });
});
