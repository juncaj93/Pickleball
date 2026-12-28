// Zip 202 (🎾202.venmo): a Venmo request's note with no name ("Pickleball Tue Nov 3", as requests sent before Zip 202 look) is read when the
// payer alone says who it is. Never mark when more than one explanation fits. Names are made up.
import { describe, expect, it } from 'vitest';
import { formatShortDate } from '../shared/time';
import { readBareNote, readSiteNote, verifyPaymentBody } from '../shared/venmoMail';
import { type World, world } from './zip175-world';

const day = (iso: string) => `Pickleball ${formatShortDate(iso, 'America/Detroit').replace(/,/g, '')}`;
const note = (w: World, i = 0) => day(w.games[i].startsAt);
const paid = (w: World, i: number, name: string) => {
  const r = w.seat(w.games[i].id, name);
  return r?.payment_status === 'paid' && !r.self_paid_at;
};
/** A game a week ago that is paid for, with an unpaid $3 share of extra court time on it. */
function share(w: World, name: string, cents = 300) {
  const db = w.app.db.raw;
  const at = new Date(w.app.now - 7 * 86_400_000).toISOString();
  const id = `ext-${name}`.toLowerCase();
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(w.games[0].id) as Record<string, any>;
  const g = { ...s, id, starts_at: at, ends_at: new Date(Date.parse(at) + 7_200_000).toISOString(), planned_starts_at: at, finalized_at: at, final_price_cents: 1400, final_played_count: 4, extra_minutes: 30, extra_cost_cents: 1200 };
  db.prepare(`INSERT INTO sessions (${Object.keys(g).join(',')}) VALUES (${Object.keys(g).map(() => '?').join(',')})`).run(...(Object.values(g) as never[]));
  db.prepare(
    `INSERT INTO session_players (id, session_id, player_id, status, claimed_at, confirmed_at, updated_at, payment_status, payment_amount_cents, paid_at, played, ext_cents)
     VALUES (?, ?, ?, 'confirmed', ?, ?, ?, 'paid', 1400, ?, 1, ?)`,
  ).run(`${id}-seat`, id, w.byName[name], at, at, at, at, cents);
  return { note: day(at), paid: () => (db.prepare('SELECT ext_paid_cents FROM session_players WHERE id = ?').get(`${id}-seat`) as { ext_paid_cents: number | null }).ext_paid_cents ?? 0 };
}
const send = (w: World, from: string, amount: string, n: string, more: Record<string, unknown> = {}) => w.send({ from, amount, note: n, ...more });

describe('the reader', () => {
  it('the site’s note with no name, one day, several days, extra court time, and nothing around it', () => {
    expect(readBareNote('Pickleball Tue Dec 29')).toEqual({ kind: 'game', weekday: 'Tue', month: 12, day: 29 });
    expect(readBareNote('Pickleball Tue Nov 3, Thu Nov 5')).toMatchObject({ kind: 'games', days: [{ day: 3 }, { day: 5 }] });
    expect(readBareNote('Pickleball 4 games on Thu Nov 19')).toMatchObject({ kind: 'games', days: [{ count: 4 }] });
    expect(readBareNote('Pickleball extra court time')).toEqual({ kind: 'extra' });
    for (const no of ['Pickleball Tue Dec 29 - Vic', 'Pickleball Tue Dec 29 for Cam', 'For Cam: Pickleball Tue Dec 29', 'Pickleball Tue Dec 29 🥒', 'Pickleball Tue Dec 29 refund', 'Pickleball Tue Dec 29 + extra time', 'Pickleball'])
      expect(readBareNote(no), no).toBeNull();
    expect(readSiteNote('Pickleball Tue Dec 29')).toBeNull();
    const body = { txnId: '4200202000000000001', amountCents: 1400, payer: 'Vic Doe', paidAtMs: 1 };
    expect(verifyPaymentBody({ ...body, note: 'Pickleball Tue Dec 29' })).toMatchObject({ note: 'Pickleball Tue Dec 29' });
    expect(verifyPaymentBody({ ...body, note: 'Pickleball for Cam' })).toBeNull();
  });
});

describe('a request’s note with no name', () => {
  for (const shape of ['you', 'account'] as const)
    it(`fits: marked, no card (the "${shape}" email)`, async () => {
      const w = await world();
      await w.join(w.games[0].id, 'Blair', 'Casey');
      expect((await send(w, 'Blair Stone', '$14.00', note(w), { shape })).result).toBe('marked_paid');
      expect([paid(w, 0, 'Blair'), paid(w, 0, 'Casey')]).toEqual([true, false]);
      expect(await w.cards()).toEqual([]);
    });
  it('wrong amount: a card, nothing marked', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    expect((await send(w, 'Blair Stone', '$11.00', note(w))).reason).toBe('amount');
    expect(paid(w, 0, 'Blair')).toBe(false);
    expect(await w.cards()).toHaveLength(1);
  });
  it('two players it could be: a card', async () => {
    const w = await world({ players: ['Vic', 'Vic T.'] });
    await w.join(w.games[0].id, 'Vic', 'Vic T.');
    expect((await send(w, 'Vic Taylor', '$14.00', note(w))).reason).toBe('same_name');
    expect([paid(w, 0, 'Vic'), paid(w, 0, 'Vic T.')]).toEqual([false, false]);
    expect(await w.cards()).toHaveLength(1);
  });
  it('a sender who has paid for somebody else: a card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair', 'Casey');
    await w.join(w.games[1].id, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', who: 'Casey' })).result).toBe('marked_paid');
    expect((await send(w, 'Blair Stone', '$14.00', note(w, 1))).reason).toBe('many');
    expect(paid(w, 1, 'Blair')).toBe(false);
  });
  it('owes two days: only the noted day is marked', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair');
    expect((await send(w, 'Blair Stone', '$14.00', note(w, 1))).result).toBe('marked_paid');
    expect([paid(w, 0, 'Blair'), paid(w, 1, 'Blair')]).toEqual([false, true]);
  });
  it('several days: both marked for exactly both', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair');
    expect((await send(w, 'Blair Stone', '$28.00', `${note(w, 0)}, ${note(w, 1).slice('Pickleball '.length)}`)).result).toBe('marked_paid');
    expect([paid(w, 0, 'Blair'), paid(w, 1, 'Blair')]).toEqual([true, true]);
  });
  it('with a guest: everything for both marks both', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair');
    await w.guest(id, 'Blair', 'Cam');
    expect((await send(w, 'Blair Stone', '$28.00', note(w))).result).toBe('marked_paid');
    expect(w.seat(id, 'Blair')).toMatchObject({ payment_status: 'paid', payment_amount_cents: 2800 });
  });
  it('extra court time, requested with the day’s note: the share is marked, named or not', async () => {
    for (const named of [false, true]) {
      const w = await world();
      const s = share(w, 'Blair');
      expect((await send(w, 'Blair Stone', '$3.00', named ? `${s.note} - Blair` : s.note)).result, String(named)).toBe('marked_paid');
      expect(s.paid()).toBe(300);
      expect(await w.cards()).toEqual([]);
    }
  });
  it('that day’s share already marked by hand, and the seat owes the same: a card, the money is not counted twice', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    w.app.db.raw.prepare('UPDATE session_players SET ext_cents = 1400, ext_paid_cents = 1400 WHERE session_id = ? AND player_id = ?').run(w.games[0].id, w.byName.Blair);
    for (const n of [note(w), `${note(w)} - Blair`]) expect((await send(w, 'Blair Stone', '$14.00', n)).reason, n).toBe('many');
    expect(paid(w, 0, 'Blair')).toBe(false);
  });
  it('extra court time by itself', async () => {
    const w = await world();
    const s = share(w, 'Blair');
    expect((await send(w, 'Blair Stone', '$3.00', 'Pickleball extra court time')).result).toBe('marked_paid');
    expect(s.paid()).toBe(300);
  });
  it('already paid: the "Already paid" card, nothing changes', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Blair');
    expect((await send(w, 'Blair Stone', '$14.00', note(w))).result).toBe('marked_paid');
    expect((await send(w, 'Blair Stone', '$14.00', note(w))).reason).toBe('already_paid');
    expect((await w.cards()).map((c) => c.action)).toEqual(['again']);
  });
  it('more words under the note, the body not showing the amount, or Alex as the payer: never marked', async () => {
    const w = await world();
    const id = w.games[0].id;
    await w.join(id, 'Blair');
    const lines = ['<h2>Blair Stone paid you</h2>', '<span>+ $14.00</span>', `<div>${note(w)}</div>`, '<div>for Cam</div>', '<p>Transaction ID</p><p>4200202000000000009</p>'];
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', shape: 'you', lines })).result).not.toBe('marked_paid');
    expect((await send(w, 'Blair Stone', '$14.00', `${note(w)}<br>for Cam`, { shape: 'account' })).result).not.toBe('marked_paid');
    // A second line that is only a number is still more than the note.
    const plusOne = ['<h2>Blair Stone paid you</h2>', '<span>+ $14.00</span>', `<div>${note(w)}</div>`, '<div>+1</div>', '<p>Transaction ID</p><p>4200202000000000010</p>'];
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', shape: 'you', lines: plusOne })).result).not.toBe('marked_paid');
    expect((await send(w, 'Blair Stone', '$14.00', note(w), { bodyAmount: '$41.00' })).result).not.toBe('marked_paid');
    expect((await send(w, 'Alex Stone', '$14.00', note(w))).result).not.toBe('marked_paid');
    expect(paid(w, 0, 'Blair')).toBe(false);
  });
});
