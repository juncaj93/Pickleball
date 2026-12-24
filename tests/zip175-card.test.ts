// Zip 175 (🎾175.venmo), item 7: the card on admin Home for a Venmo payment the site could not match, and what is kept about it. Fake names.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTodo, homeBadgeCount } from '../src/pages/admin/todo';
import { REASON_WORDS, reasonWords, venmoAmount, venmoCardTitle, venmoDay } from '../shared/venmoAutoPaid';
import { DAY } from './harness';
import { world } from './zip175-world';

const wrong = { from: 'Ryan Smith', amount: '$20.00', who: 'Ryan' } as const;
async function one(opts: Parameters<typeof world>[0] = {}) {
  const w = await world({ players: ['Ryan'], ...opts });
  await w.join(w.games[0].id, 'Ryan');
  expect(await w.send(wrong)).toMatchObject({ result: 'no_match', reason: 'amount' });
  return w;
}

/** $14 for a game Ryan is not in yet; then he joins, so it is exactly what he owes there. */
async function early() {
  const w = await world({ players: ['Ryan'] });
  expect(await w.send({ ...wrong, amount: '$14.00' })).toMatchObject({ result: 'no_match', reason: 'not_in_game' });
  w.app.advance(60_000);
  await w.join(w.games[0].id, 'Ryan');
  return w;
}

describe('the card', () => {
  it('"Ryan Smith sent $14" and why; it counts on the Home badge; the likely game is offered; Apply does what his own Mark paid does', async () => {
    const w = await early();
    const d = await w.dash();
    const [c] = d.venmoCards;
    expect(venmoCardTitle(c)).toBe('Ryan Smith sent $14');
    expect(c).toMatchObject({ why: REASON_WORDS.not_in_game, action: 'pick', sessionId: w.games[0].id, pick: { player: { name: 'Ryan' }, likely: 0, fits: [{ name: 'Ryan', sessionId: w.games[0].id, label: expect.stringMatching(/^(Tue|Thu), \w{3} \d+$/) }] } });
    expect(buildTodo(d).filter((i) => i.kind === 'venmo_card')).toHaveLength(1);
    expect(homeBadgeCount(d)).toBe(homeBadgeCount({ ...d, venmoCards: [] }) + 1);
    expect((await w.tap(c.id, 'apply')).data).toEqual({ ok: true, changed: true });
    expect(w.seat(w.games[0].id, 'Ryan')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 1400, self_paid_at: null });
    expect(w.held()).toEqual([]);
    expect(await w.cards()).toEqual([]);
    expect(w.telegrams).toEqual([]);
  });
  it('a double tap (or a second phone) never pays twice', async () => {
    const w = await early();
    await w.guest(w.games[0].id, 'Ryan', 'Cam');
    const [c] = await w.cards();
    const both = await Promise.all([w.tap(c.id, 'apply'), w.tap(c.id, 'apply')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const row = (await w.dash()).sessions.find((s: any) => s.id === w.games[0].id).roster.find((r: any) => r.name === 'Ryan');
    expect(row.owesCents).toBe(1400);
  });
  it('Ignore: gone, nothing marked; an old page’s Mark paid and Pick who change nothing', async () => {
    const w = await one();
    expect((await w.tap((await w.cards())[0].id, 'ignore')).data).toEqual({ ok: true, changed: true });
    expect(w.held()).toEqual([]);
    await w.send({ from: 'Sam Nobody', amount: '$14.00', who: 'Sam' });
    const [c] = await w.cards();
    expect(c.action).toBe('pick');
    expect((await w.act(c.id, { action: 'paid' })).status).toBe(409);
    expect((await w.tap(c.id, 'pick')).data).toEqual({ ok: true, changed: false });
    expect(await w.cards()).toHaveLength(1);
    expect(w.seat(w.games[0].id, 'Ryan').payment_status).toBe('unpaid');
  });
  it('the seat is marked paid somewhere else: the card and its row go', async () => {
    const w = await one();
    await w.markPaid(w.games[0].id, 'Ryan');
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
  });
  it('the player only taps I paid: that is not Alex’s answer, so the card stays, and there is no second "Check" card for them', async () => {
    const w = await one();
    await w.iPaid(w.games[0].id, 'Ryan');
    w.app.advance(10 * 60_000);
    const d = await w.dash();
    expect(d.venmoCards).toHaveLength(1);
    expect((d.payChecks ?? []).filter((c: any) => c.name === 'Ryan')).toEqual([]);
    // Ignored: the Check card is back, so the I paid is still asked about.
    await w.tap(d.venmoCards[0].id, 'ignore');
    expect(((await w.dash()).payChecks ?? []).filter((c: any) => c.name === 'Ryan')).toHaveLength(1);
  });
  it('two players it could be: the Pick who card goes once both are paid, not before', async () => {
    const w = await world({ players: ['Ryan S.', 'Ryan T.'] });
    await w.join(w.games[0].id, 'Ryan S.', 'Ryan T.');
    await w.send({ from: 'Morgan Vale', amount: '$14.00', who: 'Ryan' });
    expect(await w.cards()).toHaveLength(1);
    w.app.advance(60_000);
    await w.markPaid(w.games[0].id, 'Ryan T.');
    expect(await w.cards()).toHaveLength(1);
    await w.markPaid(w.games[0].id, 'Ryan S.');
    expect(await w.cards()).toEqual([]);
  });
  it('after 14 days it is gone, and its row is deleted', async () => {
    const w = await one();
    w.app.advance(14 * DAY - 3600_000);
    expect(await w.cards()).toHaveLength(1);
    w.app.advance(2 * 3600_000);
    expect(await w.cards()).toEqual([]);
    expect(w.held()).toEqual([]);
  });
  it('the player left the game: nothing to apply it to; a stale Apply is refused and keeps the card', async () => {
    const w = await early();
    const [c] = await w.cards();
    expect((await (await w.phone('Ryan')).call('POST', `/api/sessions/${w.games[0].id}/withdraw`, {})).status).toBe(200);
    expect((await w.tap(c.id, 'apply')).status).toBe(409);
    expect(w.held()).toHaveLength(1);
    expect(await w.cards()).toMatchObject([{ action: 'pick', pick: { fits: [] } }]);
  });
  it('a pair: Apply with $28 pays both, and with $14 only the player’s own share', async () => {
    for (const [amount, owes] of [['$28.00', 0], ['$14.00', 1400]] as const) {
      const w = await world({ players: ['Ryan'] });
      // The email came first; Ryan and Cam joined after.
      await w.send({ from: 'Ryan Smith', amount, who: 'Ryan' });
      await w.join(w.games[0].id, 'Ryan');
      await w.guest(w.games[0].id, 'Ryan', 'Cam');
      expect((await w.tap((await w.cards())[0].id, 'apply')).data.changed).toBe(true);
      const row = (await w.dash()).sessions.find((s: any) => s.id === w.games[0].id).roster.find((r: any) => r.name === 'Ryan');
      expect(row.owesCents, amount).toBe(owes);
    }
  });
});

describe('who sees it, and the switch', () => {
  it('the view-only PIN never sees who paid Alex', async () => {
    const w = await one({ env: { ORGANIZER_READONLY_PIN: '86420975' } });
    const helper = w.app.client();
    expect((await helper.call('POST', '/api/admin/login', { pin: '86420975' })).status).toBe(200);
    const r = await helper.call('GET', '/api/admin/dashboard');
    expect(r.data.viewOnly).toBe(true);
    expect(r.text).not.toContain('Ryan Smith');
    expect(await w.cards()).toHaveLength(1);
  });
  it('never in a player’s answer; the tap needs the organizer', async () => {
    const w = await one();
    const p = await w.phone('Blair');
    for (const path of ['/api/group', '/api/me']) {
      const r = await p.call('GET', path);
      expect(r.text).not.toContain('Ryan Smith');
      expect(r.text).not.toContain('venmoCards');
    }
    const [c] = await w.cards();
    expect((await p.call('POST', `/api/admin/venmo-card/${c.id}`, { action: 'paid' })).status).toBe(401);
    expect((await w.tap(c.id, 'other')).status).toBe(400);
    expect(w.held()).toHaveLength(1);
  });
  it('switch off: nothing marked, nothing kept, no card; turned off later: the cards hide', async () => {
    const off = await world({ on: false, players: ['Ryan'] });
    await off.join(off.games[0].id, 'Ryan');
    expect(await off.send(wrong)).toMatchObject({ result: 'no_match', reason: 'amount' });
    expect(await off.send({ ...wrong, amount: '$14.00' })).toMatchObject({ result: 'would_mark' });
    expect(off.held()).toEqual([]);
    expect(await off.cards()).toEqual([]);
    expect(off.seat(off.games[0].id, 'Ryan').payment_status).toBe('unpaid');
    const w = await one();
    await w.on('venmo-auto-paid', false);
    expect(await w.cards()).toEqual([]);
  });
  it('the kill switch hides them too', async () => {
    const w = await one();
    w.app.env = { ...w.app.env, VENMO_AUTO_PAID: 'off' };
    expect(await w.cards()).toEqual([]);
  });
});

describe('what is kept', () => {
  it('unmatched: the card’s row until it is answered; the email’s own row has the sender’s name (Zip 186) and never a note', async () => {
    const w = await one();
    expect(w.held()).toMatchObject([{ amount_cents: 2000, payer: 'Ryan Smith', note: w.note(0, 'Ryan'), subject: null }]);
    expect(w.log()).toMatchObject([{ result: 'no_match', reason: 'amount', payer: 'Ryan Smith', note: null, player_id: null, session_id: null }]);
    await w.tap((await w.cards())[0].id, 'ignore');
    expect(JSON.stringify(w.held())).not.toContain('Smith');
  });
  it('the matcher breaks halfway: the payment is still shown', async () => {
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    w.app.db.raw.exec('ALTER TABLE credit_ledger RENAME TO credit_ledger_gone');
    expect(await w.send({ ...wrong, amount: '$14.00' })).toMatchObject({ result: 'no_match', reason: 'error' });
    w.app.db.raw.exec('ALTER TABLE credit_ledger_gone RENAME TO credit_ledger');
    expect(await w.cards()).toMatchObject([{ cents: 1400, payer: 'Ryan Smith', action: 'pick' }]);
  });
  it('Home asks the database nothing more than before: the same statements whether or not a payment waits', async () => {
    const count = async (w: Awaited<ReturnType<typeof world>>) => {
      let n = 0;
      const raw = w.app.db.raw as any;
      const real = raw.prepare.bind(raw);
      raw.prepare = (sql: string) => (n++, real(sql));
      await w.organizer.call('GET', '/api/admin/dashboard');
      raw.prepare = real;
      return n;
    };
    const w = await world({ players: ['Ryan'] });
    await w.join(w.games[0].id, 'Ryan');
    const before = await count(w);
    await w.send(wrong);
    expect(w.held()).toHaveLength(1);
    expect((await count(w)) - before).toBeLessThanOrEqual(0);
  });
  it('the database change only adds: one text column and one small table', () => {
    const sql = readFileSync(new URL('../migrations/0038_venmo_held.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
    expect(sql.split(';').filter((s) => s.trim())).toHaveLength(2);
    expect(sql).toMatch(/ALTER TABLE venmo_seen ADD COLUMN reason TEXT/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS venmo_held/);
    expect(sql).not.toMatch(/DROP|DELETE|UPDATE|RENAME|INSERT/i);
  });
});

describe('the words', () => {
  it('every reason is a few words', () => {
    for (const [reason, words] of Object.entries(REASON_WORDS)) {
      expect(reasonWords(reason)).toBe(words);
      expect(words.split(' ').length).toBeLessThanOrEqual(6);
    }
    for (const w of ['two players share the name', 'no game that day', 'two games that day', 'amount did not match', 'already paid', 'note not readable', 'not a payment to you', 'not in the group', 'not a player'])
      expect(Object.values(REASON_WORDS)).toContain(w);
    // A row from before Zip 175 has no reason, and a word this version does not know is not shown.
    for (const odd of [null, undefined, 'something_new']) expect(reasonWords(odd)).toBe(REASON_WORDS.changed);
  });
  it('the day and the amount', () => {
    const now = Date.parse('2026-12-23T15:00:00Z');
    expect(venmoDay('2026-12-23T05:10:00Z', 'America/Detroit', now)).toBe('Today');
    expect(venmoDay('2026-12-23T04:50:00Z', 'America/Detroit', now)).toBe('Dec 22');
    expect([1400, 650, 100000].map(venmoAmount)).toEqual(['$14', '$6.50', '$1000']);
  });
});
