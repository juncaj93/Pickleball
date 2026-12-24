// Zip 185 (🎾185.autopilot): Venmo auto-paid gets smarter. Alex's rules: never mark when more than one explanation fits (the card shows, as before);
// a 🥒 or 🏓 means pickleball, never enough by itself; the words of a personal note never leave the Worker, only a yes or no. Names are made up.
import { readFileSync } from 'node:fs';
import { join as pjoin } from 'node:path';
import { describe, expect, it } from 'vitest';
import { venmoNote } from '../shared/money';
import { REASON_WORDS } from '../shared/venmoAutoPaid';
import { noteSays, noteFrom, readSiteNote, verifyPaymentBody } from '../shared/venmoMail';
import { handleDenies, handleSpells, payerIs, whoIs } from '../shared/venmoWho';
import { onlySet } from '../server/venmoParts';
import { tournament, type World, world } from './zip175-world';
import { nextTxn } from './venmo-replay';

const TZ = 'America/Detroit';
const INTEGRITY = ['integrity-checks', 'integrity-checks-extension', 'integrity-checks-tournament'].map((f) => readFileSync(pjoin(process.cwd(), `scripts/${f}.sql`), 'utf8'));
/** Every money check of the three files is 0. */
function sound(w: World) {
  for (const sql of INTEGRITY) {
    const row = w.app.db.raw.prepare(sql.replace(/--.*$/gm, '').trim().replace(/;$/, '')).get() as Record<string, number>;
    for (const [k, n] of Object.entries(row)) if (!k.startsWith('info_')) expect(n, k).toBe(0);
  }
}
const paid = (w: World, i: number, name: string) => {
  const r = w.seat(w.games[i].id, name);
  return r?.payment_status === 'paid' && !r.self_paid_at;
};
const several = (w: World, name: string, ...i: number[]) => venmoNote(i.map((n) => w.games[n].startsAt), TZ, name);
/** A share of extra court time from an earlier game: $3 on a game a week ago. */
function share(w: World, name: string, cents = 300) {
  const db = w.app.db.raw;
  const at = new Date(w.app.now - (7 + Object.values(w.byName).indexOf(w.byName[name])) * 86_400_000).toISOString();
  const id = `ext-${name}-${cents}`.toLowerCase();
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(w.games[0].id) as Record<string, any>;
  const g = { ...s, id, starts_at: at, ends_at: new Date(Date.parse(at) + 7_200_000).toISOString(), planned_starts_at: at, finalized_at: at, final_price_cents: 1400, final_played_count: 4, extra_minutes: 30, extra_cost_cents: 1200 };
  db.prepare(`INSERT INTO sessions (${Object.keys(g).join(',')}) VALUES (${Object.keys(g).map(() => '?').join(',')})`).run(...(Object.values(g) as never[]));
  db.prepare(
    `INSERT INTO session_players (id, session_id, player_id, status, claimed_at, confirmed_at, updated_at, payment_status, payment_amount_cents, paid_at, played, ext_cents)
     VALUES (?, ?, ?, 'confirmed', ?, ?, ?, 'paid', 1400, ?, 1, ?)`,
  ).run(`${id}-seat`, id, w.byName[name], at, at, at, at, cents);
  return { id, row: () => db.prepare('SELECT ext_paid_cents, ext_claim_cents, ext_via FROM session_players WHERE id = ?').get(`${id}-seat`) as Record<string, any> };
}

describe('the notes', () => {
  it('reads every note the site writes, and still nothing else', () => {
    expect(readSiteNote('Pickleball Tue Nov 3, Thu Nov 5 - Ryan')).toEqual({ kind: 'games', name: 'Ryan', days: [{ weekday: 'Tue', month: 11, day: 3, count: 1 }, { weekday: 'Thu', month: 11, day: 5, count: 1 }] });
    expect(readSiteNote('Pickleball 4 games on Thu Nov 19 - Rowan')).toEqual({ kind: 'games', name: 'Rowan', days: [{ weekday: 'Thu', month: 11, day: 19, count: 4 }] });
    expect(readSiteNote('Pickleball Tue Nov 17, Thu Nov 19 (3 games) - Rowan')).toMatchObject({ kind: 'games', days: [{ count: 1 }, { count: 3 }] });
    expect(readSiteNote('Pickleball Tue Nov 3 - Ryan + extra time')).toEqual({ kind: 'game', weekday: 'Tue', month: 11, day: 3, name: 'Ryan', extra: true });
    expect(readSiteNote('Pickleball extra court time - Ryan')).toEqual({ kind: 'extra', name: 'Ryan' });
    for (const no of ['Pickleball Tue Nov 3', 'Pickleball Tue Nov 3, lunch - Ryan', 'Pickleball Tue Nov 3, Tue Nov 3 - Ryan', 'Pickleball 1 games on Thu Nov 19 - Ryan', 'Pickleball Tue Nov 3, Thu Nov 5 - Ryan + extra time', 'Pickleball extra court time', 'Pickleball Tue Nov 3 - Ryan + beer', 'Pickleball Tue Nov 41 - Ryan'])
      expect(readSiteNote(no), no).toBeNull();
    expect(noteFrom(['Note: Pickleball 2 games on Thu Nov 19 - Rowan'])).toBe('Pickleball 2 games on Thu Nov 19 - Rowan');
  });
  it('the payer’s own words (Zip 186): a game or a tournament, anywhere in the note', () => {
    for (const yes of ['🥒', '🏓', '🎾', '🥒🏓', '🥒 🙏🏽', 'pickleball', 'Pickleball!', 'PICKLE ball', 'pickle-ball', 'pickle', 'thanks for pickleball', 'pball 🎾', '🥒🍕', 'pickleball and lunch', 'Tuesday pickleball', 'pickleball 12/29', 'pickleball + beer']) expect(noteSays(yes), yes).toBe('game');
    for (const cup of ['tournament', 'TOURNEY', 'pickleball tournament', 'the tourney 🏓', 'Tournament fee']) expect(noteSays(cup), cup).toBe('tournament');
    for (const no of ['', ' ', '🍕', 'thanks', '🔥', 'lunch', 'tour', 'ball', 'pick']) expect(noteSays(no), no).toBeNull();
    // The site's own note with something typed around it may be for somebody else (Zip 175): Alex decides.
    for (const no of ['For Blair: Pickleball Tue Nov 3 - Ryan', 'Pickleball Tue Nov 3 - Ryan and Vic', 'Dinner. Winter Classic ticket - Ryan', 'my pickleball extra court time - Ryan']) expect(noteSays(no), no).toBeNull();
  });
  it('the site takes only the two words, never next to a site note, and still understands the mail Worker before it', () => {
    const body = { txnId: '4200185000000000001', amountCents: 1400, payer: 'Casey Lane', note: null, paidAtMs: 1 };
    expect(verifyPaymentBody({ ...body, says: 'game' })).toMatchObject({ says: 'game' });
    expect(verifyPaymentBody({ ...body, says: 'tournament' })).toMatchObject({ says: 'tournament' });
    expect(verifyPaymentBody({ ...body, pickleball: true })).toMatchObject({ says: 'game' });
    expect(verifyPaymentBody(body)).not.toHaveProperty('says');
    const note = 'Pickleball Tue Nov 3 - Ryan';
    for (const bad of [{ says: 'thanks for pickleball' }, { says: true }, { pickleball: 'yes' }, { pickleball: false }, { pickleball: true, note }, { says: 'game', note }]) expect(verifyPaymentBody({ ...body, ...bad }), JSON.stringify(bad)).toBeNull();
  });
});

describe('who paid', () => {
  const p = (id: string, display_name: string, venmo_handle: string | null = null) => ({ id, display_name, venmo_handle });
  it('a saved handle spells the payer’s name, or somebody else’s', () => {
    for (const h of ['Ryan-Smith', 'ryansmith42', 'Ryan_Smith-7']) expect(handleSpells(h, 'Ryan Smith'), h).toBe(true);
    expect(handleSpells('Ryan-Smith', 'Ryan J Smith')).toBe(true);
    for (const h of ['Ryan-Smithson', 'rsmith', 'id:1234', null]) expect(handleSpells(h, 'Ryan Smith'), String(h)).toBe(false);
    expect(handleSpells('Ryan', 'Ryan')).toBe(false);
    expect(handleDenies('Ryan-Jones', 'Ryan Smith')).toBe(true);
    for (const h of ['Ryan-Smith', 'Ryan-Sm', 'ryan-22', 'BigDill', null]) expect(handleDenies(h, 'Ryan Smith'), String(h)).toBe(false);
  });
  it('the handle is tried first, then the name, then earlier payments', () => {
    const list = [p('a', 'Ryan', 'Ryan-Jones'), p('b', 'Rookie', 'Ryan-Smith-4'), p('c', 'Vic')];
    expect(payerIs(list, 'Ryan Smith', [])?.player.id).toBe('b');
    expect(payerIs(list, 'Ryan Jones', [])?.player.id).toBe('a');
    // Only Ryan has the name, but his handle spells another person.
    expect(payerIs(list, 'Ryan Brown', [])).toBeNull();
    expect(payerIs(list, 'Vic Doe', [])?.player.id).toBe('c');
    expect(payerIs([p('a', 'Ryan'), p('b', 'Ryan T.')], 'Ryan Taylor', [])).toBeNull();
    expect(payerIs(list, 'Victor Doe', [{ playerId: 'c', times: 1 }])).toBeNull();
    expect(payerIs(list, 'Victor Doe', [{ playerId: 'c', times: 2 }])?.player.id).toBe('c');
    expect(payerIs(list, 'Vic Doe', [{ playerId: 'a', times: 1 }])).toMatchObject({ alone: false });
  });
  it('two players with the note’s first name: the handle decides before the name', () => {
    const list = [p('a', 'Ryan', 'Ryan-Jones'), p('b', 'Ryan J.')];
    // By name alone both agree with "Ryan Jones": nobody could say.
    expect(whoIs(list.map((x) => ({ ...x, venmo_handle: null })), 'Ryan', 'Ryan Jones')).toEqual({ why: 'same_name' });
    expect(whoIs(list, 'Ryan', 'Ryan Jones')).toMatchObject({ player: { id: 'a' } });
    // The note names one and the handle the other: a card.
    expect(whoIs(list, 'Ryan J.', 'Ryan Jones')).toEqual({ why: 'same_name' });
  });
  it('one set that adds up, or none', () => {
    const t = (...c: number[]) => c.map((cents) => ({ cents }));
    expect(onlySet(t(1400, 300), 1700)).toHaveLength(2);
    expect(onlySet(t(1400, 1400), 1400)).toBe('more');
    expect(onlySet(t(1400), 1100)).toBeNull();
    expect(onlySet([], 1400)).toBeNull();
  });
});

describe('one payment, two games', () => {
  it('both marked, the credits and History as with two taps, one email row, no card', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair', 'Casey');
    const r = await w.send({ from: 'Blair Stone', amount: '$28.00', note: several(w, 'Blair', 0, 1) });
    expect(r).toMatchObject({ result: 'marked_paid' });
    expect([paid(w, 0, 'Blair'), paid(w, 1, 'Blair'), paid(w, 0, 'Casey'), paid(w, 1, 'Casey')]).toEqual([true, true, false, false]);
    expect(await w.cards()).toEqual([]);
    expect(w.log()).toHaveLength(1);
    expect(await w.line()).toBe('Blair Stone $28 · 2 games');
    const marks = w.app.db.raw.prepare("SELECT details_json FROM admin_audit_log WHERE action = 'marked_paid'").all() as { details_json: string }[];
    expect(marks.map((m) => JSON.parse(m.details_json).venmo)).toEqual([true, true]);
    expect(w.telegrams).toEqual([]);
    sound(w);
    // Sent again for one of them: a second payment, as for any paid spot.
    await w.send({ from: 'Blair Stone', amount: '$14.00', note: w.note(1, 'Blair') });
    expect((await w.cards()).map((c) => c.action)).toEqual(['again']);
  });
  it('I paid tapped on both, credit on one of them, a guest on the other: the amount is what is still owed on all', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair');
    for (const i of [0, 1]) await w.iPaid(w.games[i].id, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$28.00', note: several(w, 'Blair', 0, 1) })).result).toBe('marked_paid');
    expect([paid(w, 0, 'Blair'), paid(w, 1, 'Blair')]).toEqual([true, true]);
    await w.credit('Casey', 400);
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    await w.guest(w.games[1].id, 'Casey', 'Cam');
    expect((await w.send({ from: 'Casey Lane', amount: '$42.00', note: several(w, 'Casey', 0, 1) })).reason).toBe('amount');
    expect((await w.send({ from: 'Casey Lane', amount: '$38.00', note: several(w, 'Casey', 0, 1) })).result).toBe('marked_paid');
    expect([paid(w, 0, 'Casey'), paid(w, 1, 'Casey')]).toEqual([true, true]);
    sound(w);
  });
  it('anything else is the card, and marks nothing', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair', 'Casey');
    await w.join(w.games[0].id, 'Devon');
    const both = (name: string) => several(w, name, 0, 1);
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: both('Blair') })).reason).toBe('amount');
    expect((await w.send({ from: 'Devon Park', amount: '$28.00', note: both('Devon') })).reason).toBe('not_in_game');
    await w.markPaid(w.games[0].id, 'Casey');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: both('Casey') })).reason).toBe('part_paid');
    expect((await w.send({ from: 'Alex Doe', amount: '$28.00', note: both('Alex') })).reason).toBe('organizer');
    expect([paid(w, 0, 'Blair'), paid(w, 1, 'Blair'), paid(w, 1, 'Casey'), paid(w, 0, 'Devon')]).toEqual([false, false, false, false]);
    const cards = await w.cards();
    expect(cards).toHaveLength(4);
    expect(cards.every((c) => c.action === 'pick')).toBe(true);
    expect(cards.map((c) => c.why).sort()).toEqual([REASON_WORDS.organizer, REASON_WORDS.part_paid, REASON_WORDS.not_in_game, REASON_WORDS.amount].sort());
  });
  it('the second game changes at that very moment: the first stays marked, the card keeps the rest of the money', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair');
    // The first mark drops Blair from the second game's list, as another phone could.
    w.app.db.raw.exec(`CREATE TRIGGER race AFTER UPDATE OF payment_status ON session_players WHEN NEW.session_id = '${w.games[0].id}' AND NEW.payment_status = 'paid'
      BEGIN UPDATE session_players SET status = 'withdrawn' WHERE session_id = '${w.games[1].id}' AND player_id = NEW.player_id; END`);
    expect(await w.send({ from: 'Blair Stone', amount: '$28.00', note: several(w, 'Blair', 0, 1) })).toMatchObject({ result: 'no_match', reason: 'changed' });
    expect(paid(w, 0, 'Blair')).toBe(true);
    expect((await w.cards()).map((c) => [c.cents, c.payer])).toEqual([[1400, 'Blair Stone']]);
  });
});

describe('extra court time in the payment', () => {
  it('"$17 due" with the note the site writes: the seat and the share, and Unmark takes both off again', async () => {
    const w = await world();
    await w.on('extended-time');
    await w.join(w.games[0].id, 'Blair');
    const x = share(w, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$17.00', note: `${w.note(0, 'Blair')} + extra time` })).result).toBe('marked_paid');
    expect(paid(w, 0, 'Blair')).toBe(true);
    expect(x.row().ext_paid_cents).toBe(300);
    sound(w);
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/payment`, { playerId: w.byName.Blair, paid: false })).status).toBe(200);
    expect(paid(w, 0, 'Blair')).toBe(false);
    expect(x.row().ext_paid_cents).toBe(0);
    sound(w);
  });
  it('no "+ extra time" in the note, but $17 can only be both; $14 is only the game', async () => {
    const w = await world();
    await w.on('extended-time');
    await w.join(w.games[0].id, 'Blair', 'Casey');
    const x = share(w, 'Blair');
    const y = share(w, 'Casey');
    expect((await w.send({ from: 'Blair Stone', amount: '$17.00', note: w.note(0, 'Blair') })).result).toBe('marked_paid');
    expect(x.row().ext_paid_cents).toBe(300);
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Casey') })).result).toBe('marked_paid');
    expect(y.row().ext_paid_cents).toBe(0);
    sound(w);
  });
  it('the note says extra time and the amount does not fit: a card with no Mark paid on it', async () => {
    const w = await world();
    await w.on('extended-time');
    await w.join(w.games[0].id, 'Blair', 'Casey');
    share(w, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: `${w.note(0, 'Blair')} + extra time` })).reason).toBe('extra_time');
    expect((await w.send({ from: 'Casey Lane', amount: '$17.00', note: `${w.note(0, 'Casey')} + extra time` })).reason).toBe('extra_time');
    expect((await w.cards()).map((c) => c.action)).toEqual(['pick', 'pick']);
    expect(paid(w, 0, 'Blair')).toBe(false);
  });
  it('extra court time by itself: owed, or an I paid on it', async () => {
    const w = await world();
    await w.on('extended-time');
    const x = share(w, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$4.00', note: 'Pickleball extra court time - Blair' })).reason).toBe('amount');
    expect((await w.send({ from: 'Blair Stone', amount: '$3.00', note: 'Pickleball extra court time - Blair' })).result).toBe('marked_paid');
    expect(x.row().ext_paid_cents).toBe(300);
    const y = share(w, 'Casey');
    expect((await (await w.phone('Casey')).call('POST', '/api/me/extension-paid', { cents: 300 })).status).toBe(200);
    expect((await w.send({ from: 'Casey Lane', amount: '$3.00', note: 'Pickleball extra court time - Casey' })).result).toBe('marked_paid');
    expect(y.row()).toMatchObject({ ext_paid_cents: 300, ext_claim_cents: 0 });
    expect((await w.send({ from: 'Devon Park', amount: '$3.00', note: 'Pickleball extra court time - Devon' })).reason).toBe('no_extra');
    sound(w);
  });
  it('the $17 I paid of the player waiting: confirmed together', async () => {
    const w = await world();
    await w.on('extended-time');
    await w.join(w.games[0].id, 'Blair');
    const x = share(w, 'Blair');
    const r = await (await w.phone('Blair')).call('POST', `/api/sessions/${w.games[0].id}/paid`, { paid: true, extCents: 300 });
    expect(r.status, r.text).toBe(200);
    expect(x.row().ext_claim_cents).toBe(300);
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: w.note(0, 'Blair') })).reason).toBe('extra_time');
    expect((await w.send({ from: 'Blair Stone', amount: '$17.00', note: `${w.note(0, 'Blair')} + extra time` })).result).toBe('marked_paid');
    expect(paid(w, 0, 'Blair')).toBe(true);
    expect(x.row()).toMatchObject({ ext_paid_cents: 300, ext_claim_cents: 0 });
    sound(w);
  });
});

describe('the payer’s own words', () => {
  it('a real one (Dec 22): 🥒 alone in the long email, one player, one thing owed: marked; only a yes leaves the Worker', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey', 'Devon');
    const r = await w.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' });
    expect(r).toMatchObject({ result: 'marked_paid' });
    expect(r.sent).toMatchObject({ kind: 'payment', note: null, says: 'game' });
    expect(JSON.stringify(r.sent)).not.toContain('🥒');
    expect(paid(w, 0, 'Casey')).toBe(true);
    expect(w.log()[0]).toMatchObject({ result: 'marked_paid', note: null });
    // The other layout, and the emoji written as a code or as a small picture.
    for (const note of ['🏓', '&#x1F952;', '<img src="https://cdn.example/x.png" alt="🥒">']) {
      const d = await w.send({ from: 'Devon Park', amount: '$14.00', note, shape: note === '🏓' ? 'you' : 'account' });
      expect(d.sent, note).toMatchObject({ says: 'game' });
    }
    expect(paid(w, 0, 'Devon')).toBe(true);
    expect((await w.send({ from: 'Devon Park', amount: '$14.00', note: '<img src="https://cdn.example/y.png">', shape: 'account' })).sent).not.toHaveProperty('says');
    sound(w);
  });
  it('words that could mean something else never leave the Worker, and the payment is the card as before', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey');
    for (const note of ['lunch', 'dinner for Vic', 'thanks', '🍕']) {
      const r = await w.send({ from: 'Casey Lane', amount: '$14.00', note });
      expect(r, note).toMatchObject({ result: 'no_match', reason: 'note' });
      expect(r.sent).not.toHaveProperty('says');
      expect(JSON.stringify([r.sent, w.log(), w.held()])).not.toContain(note);
    }
    expect(paid(w, 0, 'Casey')).toBe(false);
    // $14 is what Casey owes, so each is a card (Alex, Dec 23).
    expect((await w.cards()).map((c) => c.action)).toEqual(['pick', 'pick', 'pick', 'pick']);
  });
  it('never on the emoji alone: two games at $14, a guest at $14, the wrong amount, nothing owed, a stranger', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    const send = (from: string, amount: string) => w.send({ from, amount, note: '🥒' });
    expect((await send('Casey Lane', '$14.00')).reason).toBe('many');
    expect((await send('Casey Lane', '$11.00')).reason).toBe('amount');
    expect((await send('Blair Stone', '$14.00')).reason).toBe('amount');
    expect((await send('Somebody Else', '$14.00')).reason).toBe('not_player');
    expect((await send('Alex Doe', '$14.00')).reason).toBe('note');
    await w.join(w.games[0].id, 'Devon');
    await w.guest(w.games[0].id, 'Devon', 'Cam');
    expect((await send('Devon Park', '$14.00')).reason).toBe('many');
    expect([paid(w, 0, 'Casey'), paid(w, 1, 'Casey'), paid(w, 0, 'Devon')]).toEqual([false, false, false]);
    // $28 is everything Casey owes, and everything Devon and the guest owe: one answer each.
    expect((await send('Casey Lane', '$28.00')).result).toBe('marked_paid');
    expect((await send('Devon Park', '$28.00')).result).toBe('marked_paid');
    expect([paid(w, 0, 'Casey'), paid(w, 1, 'Casey'), paid(w, 0, 'Devon')]).toEqual([true, true, true]);
    sound(w);
  });
  it('marked by hand just before the email came: the same money, so the other game is never marked with it', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    await w.markPaid(w.games[0].id, 'Casey');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' })).reason).toBe('many');
    expect(paid(w, 1, 'Casey')).toBe(false);
    // A day later it is a new payment, and only the second game is left.
    w.app.now += 86_400_000;
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' })).result).toBe('marked_paid');
    expect(paid(w, 1, 'Casey')).toBe(true);
  });
  it('an I paid waiting is confirmed; a late drop that owes the same makes it unclear', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey');
    await w.iPaid(w.games[0].id, 'Casey');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: 'pickleball 🙏' })).result).toBe('marked_paid');
    expect(paid(w, 0, 'Casey')).toBe(true);
    const f = await world();
    must200(await f.organizer.call('PUT', '/api/admin/late-fees', { on: true }));
    for (const i of [0, 1]) await f.join(f.games[i].id, 'Casey', 'Blair', 'Devon', 'Emery');
    f.app.now = Date.parse(f.games[0].startsAt) - 3 * 3600_000;
    must200(await (await f.phone('Casey')).call('POST', `/api/sessions/${f.games[0].id}/withdraw`, {}));
    expect((await f.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' })).reason).toBe('many');
    expect(paid(f, 1, 'Casey')).toBe(false);
  });
  it('someone who has also paid for a friend: a card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey', 'Blair');
    await w.join(w.games[1].id, 'Casey');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Blair') })).result).toBe('marked_paid');
    w.app.now += 86_400_000;
    await w.markPaid(w.games[0].id, 'Casey');
    w.app.now += 3_600_000;
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' })).reason).toBe('note');
    expect(paid(w, 1, 'Casey')).toBe(false);
  });
  it('Zip 186: game words never mark a ticket, tournament words never mark a game, each marks its own', async () => {
    const w = await world();
    const t = await tournament(w, ['Casey', 'Blair'], 1400);
    // Only a ticket owed.
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: 'pickleball' })).result).toBe('no_match');
    expect(t.ticket('Casey')?.paid_cents ?? 0).toBe(0);
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: 'Pickleball TOURNEY!' })).result).toBe('marked_paid');
    expect(t.ticket('Casey')).toMatchObject({ paid_cents: 1400 });
    // A game and a ticket owed, both $14: the word decides.
    await w.join(w.games[0].id, 'Blair');
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: 'tennis 🎾' })).result).toBe('marked_paid');
    expect(t.ticket('Blair')?.paid_cents ?? 0).toBe(0);
    expect(paid(w, 0, 'Blair')).toBe(true);
    await w.join(w.games[1].id, 'Casey');
    w.app.now += 3_600_000;
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: 'tournament' })).result).toBe('no_match');
    expect(paid(w, 1, 'Casey')).toBe(false);
    sound(w);
  });
  it('the switch off: it says what it would do and marks nothing', async () => {
    const w = await world({ on: false });
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    expect((await w.send({ from: 'Casey Lane', amount: '$28.00', note: several(w, 'Casey', 0, 1) })).result).toBe('would_mark');
    expect((await w.send({ from: 'Casey Lane', amount: '$28.00', note: '🥒' })).result).toBe('would_mark');
    expect([paid(w, 0, 'Casey'), paid(w, 1, 'Casey')]).toEqual([false, false]);
  });
  it('two copies of one 🥒 email, and two emails at once for two games', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    const txn = nextTxn();
    const m = { from: 'Casey Lane', amount: '$28.00', note: several(w, 'Casey', 0, 1), txn, shape: 'you' as const };
    const [a, b] = await Promise.all([w.send(m), w.send(m)]);
    expect([a.result, b.result].sort()).toEqual(['duplicate', 'marked_paid']);
    sound(w);
  });
});

describe('Cloudflare allows 50 database calls per visit', () => {
  it('two marks from one email stay well under it; three games are a card', async () => {
    const w = await world();
    await w.on('speed-fewer-queries');
    const db = w.app.db as any;
    let calls = 0;
    const proto = Object.getPrototypeOf(db.prepare('SELECT 1'));
    const kept = Object.fromEntries(['run', 'all', 'first'].map((k) => [k, proto[k]]));
    const batch = db.batch;
    // A batch is one call, whatever is in it (developers.cloudflare.com/d1/platform/limits).
    let inBatch = false;
    for (const k of Object.keys(kept)) proto[k] = function (...a: unknown[]) { if (!inBatch) calls++; return kept[k].apply(this, a); };
    db.batch = async (list: unknown[]) => { calls++; inBatch = true; try { return await batch.call(db, list); } finally { inBatch = false; } };
    try {
      for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair', 'Casey');
      const mail = async (m: any) => { calls = 0; const r = await w.send(m); return { result: r.result, reason: r.reason, calls }; };
      const two = await mail({ from: 'Blair Stone', amount: '$28.00', note: several(w, 'Blair', 0, 1) });
      expect(two.result).toBe('marked_paid');
      expect(two.calls).toBeGreaterThan(20);
      expect(two.calls).toBeLessThanOrEqual(42);
      const own = await mail({ from: 'Casey Lane', amount: '$28.00', note: '🥒' });
      expect(own.result).toBe('marked_paid');
      expect(own.calls).toBeLessThanOrEqual(42);
      expect(await mail({ from: 'Blair Stone', amount: '$42.00', note: 'Pickleball 3 games on Thu Nov 5 - Blair' })).toMatchObject({ reason: 'too_many' });
    } finally {
      Object.assign(proto, kept);
      db.batch = batch;
    }
  });
});

function must200(r: { status: number; text: string }) {
  expect(r.status, r.text).toBe(200);
}

describe('Alex counted the money by hand before the email came', () => {
  const share = (w: World, name: string, i: number) => w.organizer.call('POST', `/api/admin/sessions/${w.games[i].id}/guest/share`, { playerId: w.byName[name], who: 'host', paid: true });
  const guestOwes = async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey');
    await w.guest(w.games[0].id, 'Casey', 'Cam');
    expect((await share(w, 'Casey', 0)).status).toBe(200);
    return w;
  };
  it('one share of a seat with a guest: the same $14 never marks the guest too, whatever the note says', async () => {
    for (const note of ['🥒', 'site']) {
      const w = await guestOwes();
      expect(await w.send({ from: 'Casey Lane', amount: '$14.00', note: note === 'site' ? w.note(0, 'Casey') : note })).toMatchObject({ result: 'no_match', reason: 'many' });
      expect(paid(w, 0, 'Casey')).toBe(false);
      expect(await w.cards()).toHaveLength(1);
      sound(w);
    }
  });
  it('taken back by hand, long before, or marked by another email: the match stands', async () => {
    const w = await guestOwes();
    expect((await w.organizer.call('POST', `/api/admin/sessions/${w.games[0].id}/guest/share`, { playerId: w.byName.Casey, who: 'host', paid: false })).status).toBe(200);
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Casey') })).result).toBe('marked_paid');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Casey') })).result).toBe('marked_paid');
    expect(paid(w, 0, 'Casey')).toBe(true);
    const old = await guestOwes();
    old.app.now += 2 * 3600_000;
    expect((await old.send({ from: 'Casey Lane', amount: '$14.00', note: old.note(0, 'Casey') })).result).toBe('marked_paid');
  });
  it('two games, one share of them by hand: the card', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Casey');
    await w.guest(w.games[0].id, 'Casey', 'Cam');
    await share(w, 'Casey', 0);
    expect((await w.send({ from: 'Casey Lane', amount: '$28.00', note: several(w, 'Casey', 0, 1) })).reason).toBe('many');
    expect([paid(w, 0, 'Casey'), paid(w, 1, 'Casey')]).toEqual([false, false]);
  });
  it('another player marked by hand, or another game named by the note, changes nothing', async () => {
    const w = await world();
    for (const i of [0, 1]) await w.join(w.games[i].id, 'Blair', 'Casey');
    await w.markPaid(w.games[0].id, 'Blair');
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Casey') })).result).toBe('marked_paid');
    expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: w.note(1, 'Blair') })).result).toBe('marked_paid');
  });
  it('two guests: $28 came, Alex marked $14 of it: the card; the rest paid after a share was marked is still a match', async () => {
    for (const after of [true, false]) {
      const w = await world();
      await w.join(w.games[0].id, 'Casey');
      for (const g of ['Cam', 'Dee']) await w.guest(w.games[0].id, 'Casey', g);
      const paidAt = w.app.now;
      w.app.now += 60_000;
      await share(w, 'Casey', 0);
      w.app.now += 60_000;
      const r = await w.send({ from: 'Casey Lane', amount: '$28.00', note: w.note(0, 'Casey'), paidAt: after ? paidAt : w.app.now });
      expect(r.result, String(after)).toBe(after ? 'no_match' : 'marked_paid');
      expect(paid(w, 0, 'Casey')).toBe(!after);
      sound(w);
    }
  });
  it('credit of that very amount given by hand: the site’s own note is the card too', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey');
    await w.on('adjust-credit');
    expect((await w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-adjust`, { direction: 'add', cents: 1400, reason: 'Venmo', seen: 0 })).status).toBe(200);
    expect(await w.send({ from: 'Casey Lane', amount: '$14.00', note: w.note(0, 'Casey') })).toMatchObject({ result: 'no_match' });
  });
  it('credit given by hand for that money: a pickle note is the card', async () => {
    const w = await world();
    await w.join(w.games[0].id, 'Casey');
    await w.on('adjust-credit');
    const r = await w.organizer.call('POST', `/api/admin/players/${w.byName.Casey}/credit-adjust`, { direction: 'add', cents: 500, reason: 'Venmo', seen: 0 });
    expect(r.status, r.text).toBe(200);
    expect((await w.send({ from: 'Casey Lane', amount: '$14.00', note: '🥒' })).result).toBe('no_match');
    expect(paid(w, 0, 'Casey')).toBe(false);
  });
});

it('only a first name to go by, and the site knows them under another Venmo name: the card', async () => {
  const w = await world({ players: ['Vic'] });
  for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
  expect((await w.send({ from: 'Vic Doe', amount: '$14.00', note: w.note(0, 'Vic') })).result).toBe('marked_paid');
  w.app.now += 86_400_000;
  expect((await w.send({ from: 'Vic Other', amount: '$14.00', note: '🥒' })).result).toBe('no_match');
  expect((await w.send({ from: 'Vic Doe', amount: '$14.00', note: '🥒' })).result).toBe('marked_paid');
});

it('a friend who once paid for Vic does not stop Vic’s own payment', async () => {
  const w = await world({ players: ['Vic'] });
  for (const i of [0, 1]) await w.join(w.games[i].id, 'Vic');
  expect((await w.send({ from: 'Blair Stone', amount: '$14.00', note: w.note(0, 'Vic') })).result).toBe('marked_paid');
  w.app.now += 86_400_000;
  expect((await w.send({ from: 'Vic Doe', amount: '$14.00', note: '🥒' })).result).toBe('marked_paid');
});
