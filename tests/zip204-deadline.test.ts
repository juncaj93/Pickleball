// Zip 204 "Deadline notes" (🎾204.deadline): the pay or drop by note on the player's "You're in" card, and the credit sentence in the Drop out
// popup. Words only: who is charged never changes. The last block proves, on the real server, the money the note talks about.
import { describe, expect, it } from 'vitest';
import { DEADLINE_NOTES_HEADER, deadlineNote, deadlineNotesAllowed, type DeadlineInfo } from '../shared/deadlineNote';
import { hostDropText } from '../shared/guestSpot';
import { lateDropDialogText, lateFeeCutoffMs, thenCreditText } from '../shared/lateFees';
import { formatPrice } from '../shared/money';
import { addGuest, admin, at, call, credit, drop, game, health, HOUR, join, markPaid, mineOn, orgIn, owedOf, phone, rowOf, selfPaid, sessOf, view, type W, world } from './zip49-world';

const TZ = 'America/Detroit';
const START = Date.parse('2026-11-11T01:00:00.000Z'); // Tue Nov 10, 8:00 PM Eastern
const CUTOFF = lateFeeCutoffMs(new Date(START).toISOString(), TZ); // Mon Nov 9, 10:00 PM Eastern
const DAY = 24 * HOUR;

/** 12:00 PM Eastern on the day `n` calendar days before game day. */
const noon = (n: number) => Date.parse('2026-11-10T17:00:00.000Z') - n * DAY;

const info = (over: Partial<DeadlineInfo> = {}): DeadlineInfo => ({ cutoffAt: new Date(CUTOFF).toISOString(), dropCents: 1400, joinedLate: false, ...over });
const words = (o: { heads: number; paid?: boolean; nowMs: number; info?: DeadlineInfo; owes?: number }) =>
  deadlineNote({ info: o.info ?? info(), startsAt: new Date(START).toISOString(), heads: o.heads, paid: !!o.paid, owesCents: o.owes ?? ((o.info ?? info()).dropCents || 1400), nowMs: o.nowMs, tz: TZ })?.join(' ') ?? null;
/** What the server would say a drop costs: $14 when the game would be left under 4. */
const solo = (heads: number) => info({ dropCents: heads - 1 < 4 ? 1400 : 0 });

describe('the words', () => {
  // Columns: 2, 3, 4, 5 in. A solo player's drop leaves 1, 2, 3, 4, so it costs them at 2, 3 and 4 in.
  const table: [string, number, boolean, (string | null)[]][] = [
    ['3 days out, not paid', noon(3), false, ['Pay by Mon 10:00 PM', 'Pay by Mon 10:00 PM', 'Pay by Mon 10:00 PM', 'Pay by Mon 10:00 PM']],
    ['3 days out, paid', noon(3), true, [null, null, null, null]],
    ['2 days out, not paid', noon(2), false, ['Pay by tomorrow night', 'Pay or drop by tomorrow night to avoid a charge', 'Pay or drop by tomorrow night to avoid a charge', 'Pay by tomorrow night']],
    ['2 days out, paid', noon(2), true, [null, 'Drop by tomorrow night to avoid a charge', 'Drop by tomorrow night to avoid a charge', null]],
    ['night before, not paid', noon(1), false, [null, 'Pay or drop by 10:00 PM tonight to avoid a charge', 'Pay or drop by 10:00 PM tonight to avoid a charge', 'Pay by 10:00 PM tonight']],
    ['night before, paid', noon(1), true, [null, 'Drop by 10:00 PM tonight to avoid a charge', 'Drop by 10:00 PM tonight to avoid a charge', null]],
    ['after the cutoff, not paid', CUTOFF, false, [null, null, 'Past deadline: you still owe $14', 'Past deadline: please pay']],
    ['game day, not paid', noon(0), false, [null, null, 'Past deadline: you still owe $14', 'Past deadline: please pay']],
    ['after the cutoff, paid', CUTOFF, true, [null, null, null, null]],
  ];
  it.each(table)('%s', (_label, nowMs, paid, want) => {
    expect([2, 3, 4, 5].map((heads) => words({ heads, paid, nowMs, info: solo(heads) }))).toEqual(want);
  });

  it('1 in: the same as 2 in (nothing to push the night before)', () => {
    expect(words({ heads: 1, nowMs: noon(3) })).toBe('Pay by Mon 10:00 PM');
    expect(words({ heads: 1, nowMs: noon(2) })).toBe('Pay by tomorrow night');
    expect(words({ heads: 1, nowMs: noon(1) })).toBeNull();
    expect(words({ heads: 1, nowMs: noon(0) })).toBeNull();
  });

  it('shows the note in the mock’s lines', () => {
    const lines = (heads: number, paid: boolean, nowMs: number) => deadlineNote({ info: solo(heads), startsAt: new Date(START).toISOString(), heads, paid, owesCents: 1400, nowMs, tz: TZ });
    expect(lines(3, false, noon(3))).toEqual(['Pay by', 'Mon 10:00 PM']);
    expect(lines(3, false, noon(2))).toEqual(['Pay or drop by', 'tomorrow night', 'to avoid a charge']);
    expect(lines(3, false, noon(1))).toEqual(['Pay or drop by', '10:00 PM tonight', 'to avoid a charge']);
    expect(lines(5, false, noon(1))).toEqual(['Pay by', '10:00 PM tonight']);
    expect(lines(3, true, noon(2))).toEqual(['Drop by tomorrow night', 'to avoid a charge']);
    expect(lines(3, true, noon(1))).toEqual(['Drop by 10:00 PM', 'tonight to avoid', 'a charge']);
    expect(lines(4, false, CUTOFF)).toEqual(['Past deadline:', 'you still owe $14']);
  });

  it('joined after the cutoff: please pay, never "you still owe"', () => {
    expect(words({ heads: 4, nowMs: CUTOFF, info: info({ joinedLate: true }) })).toBe('Past deadline: please pay');
    expect(words({ heads: 3, nowMs: CUTOFF, info: info({ joinedLate: true }) })).toBeNull();
  });

  it('the amount is the server’s, never a typed $14', () => {
    expect(words({ heads: 4, nowMs: CUTOFF, info: info({ dropCents: 2800 }) })).toBe('Past deadline: you still owe $28');
    expect(words({ heads: 4, nowMs: CUTOFF, info: info({ dropCents: 900 }) })).toBe(`Past deadline: you still owe ${formatPrice(900)}`);
    // Never a number that differs from the Pay button's: a pair with 5 in owes $28 staying, $14 leaving.
    expect(words({ heads: 5, nowMs: CUTOFF, info: info({ dropCents: 1400 }), owes: 2800 })).toBe('Past deadline: please pay');
  });

  it('a pair: 5 in, their drop leaves 3, so they get the charge words and a solo player does not', () => {
    expect(words({ heads: 5, nowMs: noon(1), info: info({ dropCents: 1400 }) })).toBe('Pay or drop by 10:00 PM tonight to avoid a charge');
    expect(words({ heads: 5, nowMs: noon(1), info: info({ dropCents: 0 }) })).toBe('Pay by 10:00 PM tonight');
  });

  it('time edges: 10:00 PM, midnight, 7 days, and the clocks changing', () => {
    expect(words({ heads: 3, nowMs: CUTOFF - 1000 })).toBe('Pay or drop by 10:00 PM tonight to avoid a charge');
    expect(words({ heads: 3, nowMs: CUTOFF })).toBeNull();
    expect(words({ heads: 4, nowMs: CUTOFF })).toBe('Past deadline: you still owe $14');
    const midnightBefore = Date.parse('2026-11-09T05:00:00.000Z'); // 12:00 AM Mon Nov 9
    expect(words({ heads: 3, nowMs: midnightBefore - 1000 })).toBe('Pay or drop by tomorrow night to avoid a charge');
    expect(words({ heads: 3, nowMs: midnightBefore })).toBe('Pay or drop by 10:00 PM tonight to avoid a charge');
    expect(words({ heads: 3, nowMs: midnightBefore - DAY - 1000 })).toBe('Pay by Mon 10:00 PM');
    expect(words({ heads: 3, nowMs: midnightBefore - DAY })).toBe('Pay or drop by tomorrow night to avoid a charge');
    // Game day, one second past midnight.
    expect(words({ heads: 4, nowMs: Date.parse('2026-11-10T05:00:01.000Z') })).toBe('Past deadline: you still owe $14');
    // Only within 7 days of the start.
    expect(words({ heads: 3, nowMs: START - 7 * DAY })).toBe('Pay by Mon 10:00 PM');
    expect(words({ heads: 3, nowMs: START - 7 * DAY - 1000 })).toBeNull();
    // Monday after the clocks go back on Sunday Nov 1: Saturday is still "2 days out".
    const start = Date.parse('2026-11-03T01:00:00.000Z'); // Mon Nov 2, 8:00 PM EST
    const cut = lateFeeCutoffMs(new Date(start).toISOString(), TZ);
    const sat = Date.parse('2026-10-31T16:00:00.000Z');
    expect(deadlineNote({ info: info({ cutoffAt: new Date(cut).toISOString() }), startsAt: new Date(start).toISOString(), heads: 3, paid: true, owesCents: 0, nowMs: sat, tz: TZ })?.join(' ')).toBe('Drop by tomorrow night to avoid a charge');
  });

  it('the popup says a paid player’s money comes back as credit (only with the switch on)', () => {
    const then = thenCreditText();
    expect(lateDropDialogText('Mon 10:00 PM', true, '$14', null, true, then)).toBe('It’s past the Mon 10:00 PM cutoff. Your $14 stays on this game unless someone takes your spot. Then it comes back as credit.');
    expect(lateDropDialogText('Mon 10:00 PM', true, '$14', null, true, thenCreditText('Alex'))).toContain('Then it comes back as credit once Alex confirms your payment.');
    expect(lateDropDialogText('Mon 10:00 PM', true, '$14', null, true)).toBe('It’s past the Mon 10:00 PM cutoff. Your $14 stays on this game unless someone takes your spot.');
    // Not paid, or nothing owed: nothing new.
    expect(lateDropDialogText('Mon 10:00 PM', true, '$14', null, false, then)).toBe('It’s past the Mon 10:00 PM cutoff. If no one takes your spot, you still owe $14.');
    expect(lateDropDialogText('Mon 10:00 PM', false, '$14', null, true, then)).toBe('It’s past the Mon 10:00 PM cutoff. Enough players are still in, so you owe nothing.');
    const pair = { cutoff: 'Mon 10:00 PM', spots: 2, owesCents: 2800, paid: true };
    expect(hostDropText('Sam', { ...pair, then }, formatPrice)).toContain('unless someone takes your 2 spots. Then it comes back as credit.');
    expect(hostDropText('Sam', pair, formatPrice)).not.toContain('comes back');
    expect(hostDropText('Sam', { ...pair, paid: false, then }, formatPrice)).not.toContain('comes back');
  });

  it('the kill switch', () => {
    expect(deadlineNotesAllowed(undefined)).toBe(true);
    expect(deadlineNotesAllowed(' OFF ')).toBe(false);
  });
});

// ---------- the real server ----------

const on = (w: W) => admin(w, 'PUT', '/api/admin/deadline-notes-switch', { on: true });
const setup = async (opts: Parameters<typeof world>[0] = {}, names: string[] = ['Blair', 'Casey', 'Devon'], hoursOut = 30) => {
  const w = await world({ lateFees: true, ...opts });
  expect((await on(w)).status).toBe(200);
  const g = await game(w);
  at(w, g.start, hoursOut);
  await join(w, g.id, names);
  return { w, g };
};
const deadlineOf = async (w: W, name: string, sid: string) => (await mineOn(w, name, sid)).mine?.deadline;
/** The note a player's card would draw now, from the server's answer. */
async function card(w: W, name: string, sid: string): Promise<string | null> {
  const v = await view(w, name);
  const s = v.sessions.find((x) => x.id === sid)!;
  if (!s.mine?.deadline || s.canceled) return null;
  const paid = s.mine.paymentStatus === 'paid' && !(s.mine.claimCents !== undefined && s.mine.oweCents > 0);
  return deadlineNote({ info: s.mine.deadline, startsAt: s.startsAt, heads: s.confirmed.length, paid, owesCents: s.mine.oweCents, nowMs: Date.parse(v.now), tz: v.group.timezone })?.join(' ') ?? null;
}

describe('the server: who gets a note', () => {
  it('the switch: off by default, only the organizer flips it, History says so, the private header and the kill switch', async () => {
    const w = await world();
    const g = await game(w);
    at(w, g.start, 30);
    await join(w, g.id, ['Blair']);
    expect(await deadlineOf(w, 'Blair', g.id)).toBeUndefined();
    const b = await phone(w, 'Blair');
    const viaHeader = await b.call('GET', '/api/group', undefined, { [DEADLINE_NOTES_HEADER]: 'on' });
    expect(viaHeader.data.sessions.find((s: any) => s.id === g.id).mine.deadline).toBeDefined();
    expect((await b.call('PUT', '/api/admin/deadline-notes-switch', { on: true })).status).toBe(401);
    expect((await on(w)).status).toBe(200);
    expect(await deadlineOf(w, 'Blair', g.id)).toBeDefined();
    expect((await w.organizer.call('GET', '/api/admin/dashboard')).data.deadlineNotesForAll).toBe(true);
    w.app.env.DEADLINE_NOTES = 'off';
    expect(await deadlineOf(w, 'Blair', g.id)).toBeUndefined();
  });

  it('never for the organizer, someone not in, late fees off, a canceled game or an ended one', async () => {
    const { w, g } = await setup();
    await orgIn(w, g.id);
    expect((await mineOn(w, 'Alex', g.id)).mine?.deadline).toBeUndefined();
    expect((await mineOn(w, 'Emery', g.id)).mine?.deadline).toBeUndefined();
    expect(await deadlineOf(w, 'Blair', g.id)).toBeDefined();
    w.app.now = g.end + 60_000;
    expect((await view(w, 'Blair')).sessions.find((s) => s.id === g.id)?.mine?.deadline).toBeUndefined();

    const off = await setup({ lateFees: false });
    expect(await deadlineOf(off.w, 'Blair', off.g.id)).toBeUndefined();

    const c = await setup();
    expect((await admin(c.w, 'POST', `/api/admin/sessions/${c.g.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: false })).status).toBe(200);
    expect((await view(c.w, 'Blair')).sessions.find((s) => s.id === c.g.id)?.mine?.deadline).toBeUndefined();
  });

  it('counts every taken seat, guests and the organizer included, and follows joins, drops and payments', async () => {
    const { w, g } = await setup({ guests: true }, ['Blair'], 30);
    expect(await card(w, 'Blair', g.id)).toBeNull(); // 1 in, the night before
    await orgIn(w, g.id);
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(200);
    expect((await mineOn(w, 'Blair', g.id)).confirmed).toHaveLength(3);
    expect(await card(w, 'Blair', g.id)).toBe('Pay or drop by 10:00 PM tonight to avoid a charge');
    await join(w, g.id, ['Casey', 'Devon', 'Emery']);
    expect(await card(w, 'Blair', g.id)).toBe('Pay by 10:00 PM tonight'); // 6 in: the pair's drop leaves 4
    await drop(w, g.id, 'Emery');
    expect(await card(w, 'Blair', g.id)).toBe('Pay or drop by 10:00 PM tonight to avoid a charge'); // 5 in: it leaves 3
    await markPaid(w, g.id, 'Blair');
    expect(await card(w, 'Blair', g.id)).toBe('Drop by 10:00 PM tonight to avoid a charge');
  });

  it('a pair at 5 in: the pair gets the charge words, a solo player does not', async () => {
    const { w, g } = await setup({ guests: true }, ['Blair', 'Casey', 'Devon', 'Emery']);
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(200); // 5 in
    expect(await card(w, 'Blair', g.id)).toBe('Pay or drop by 10:00 PM tonight to avoid a charge');
    expect(await card(w, 'Casey', g.id)).toBe('Pay by 10:00 PM tonight');
    expect((await deadlineOf(w, 'Blair', g.id))!.dropCents).toBe(1400);
  });

  it('2 courts: the same charge point the site uses (under 4)', async () => {
    const { w, g } = await setup({}, ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie']);
    (w.app.db as any).raw.prepare('UPDATE sessions SET courts = 2 WHERE id = ?').run(g.id);
    expect((await deadlineOf(w, 'Blair', g.id))!.dropCents).toBe(0);
    expect((await mineOn(w, 'Blair', g.id)).mine!.lateDrop).toBeUndefined();
  });
});

describe('the server: the money behind the words', () => {
  it('Alex’s case: 4 in, a player and their guest drop as one and owe $28 if nobody takes the spots', async () => {
    const { w, g } = await setup({ guests: true }, ['Blair', 'Casey', 'Devon']);
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(200); // 4 seats: Blair, Sam, Casey, Devon
    expect((await mineOn(w, 'Blair', g.id)).confirmed).toHaveLength(4);
    expect((await deadlineOf(w, 'Blair', g.id))!.dropCents).toBe(2800);
    at(w, g.start, 6);
    expect(await card(w, 'Blair', g.id)).toBe('Past deadline: you still owe $28');
    expect((await mineOn(w, 'Blair', g.id)).mine!.lateDrop).toMatchObject({ owes: true, feeCents: 2800 });
    await drop(w, g.id, 'Blair');
    expect((await owedOf(w, 'Blair', g.id))!.amountCents).toBe(2800);
    expect((await rowOf(w, g.id, 'Blair')).owesCents).toBe(2800);
    expect(health(w)).toEqual({});
  });

  // Cancel after a late drop: today's rule, unchanged. The venue question decides: waived clears the late drop, not waived keeps it.
  it('a solo player at 4 in: "you still owe $14", and dropping owes $14; canceling with the fee waived clears it', async () => {
    const { w, g } = await setup({}, ['Blair', 'Casey', 'Devon', 'Emery']);
    at(w, g.start, 6);
    expect(await card(w, 'Blair', g.id)).toBe('Past deadline: you still owe $14');
    await drop(w, g.id, 'Blair');
    expect((await owedOf(w, 'Blair', g.id))!.amountCents).toBe(1400);
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: true })).status).toBe(200);
    expect(await owedOf(w, 'Blair', g.id)).toBeNull();
    expect(await card(w, 'Casey', g.id)).toBeNull();
    expect(health(w)).toEqual({});
  });

  it('canceled with the venue fee kept: the late drop stays owed, and no card shows a note', async () => {
    const { w, g } = await setup({}, ['Blair', 'Casey', 'Devon', 'Emery']);
    at(w, g.start, 6);
    await drop(w, g.id, 'Blair');
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: false })).status).toBe(200);
    expect((await owedOf(w, 'Blair', g.id))!.amountCents).toBe(1400);
    expect(await card(w, 'Casey', g.id)).toBeNull();
    expect(health(w)).toEqual({});
  });

  it('joined after the cutoff at 4 in: "please pay" (the site would still charge them if they left the game short)', async () => {
    const { w, g } = await setup({}, ['Casey', 'Devon', 'Emery']);
    at(w, g.start, 6);
    await join(w, g.id, ['Blair']);
    expect((await deadlineOf(w, 'Blair', g.id))!.joinedLate).toBe(true);
    expect(await card(w, 'Blair', g.id)).toBe('Past deadline: please pay');
    expect((await mineOn(w, 'Blair', g.id)).mine!.lateDrop).toMatchObject({ owes: true, feeCents: 1400 });
    expect(await card(w, 'Casey', g.id)).toBe('Past deadline: you still owe $14');
  });

  it('paid, dropped late at 4 in: the money stays, and comes back as credit when someone takes the spot', async () => {
    const { w, g } = await setup({}, ['Blair', 'Casey', 'Devon', 'Emery']);
    await markPaid(w, g.id, 'Blair');
    at(w, g.start, 6);
    expect((await mineOn(w, 'Blair', g.id)).mine!.lateDrop).toMatchObject({ owes: true, paid: true });
    await drop(w, g.id, 'Blair');
    expect(await credit(w, 'Blair')).toBe(0);
    await join(w, g.id, ['Frankie']);
    expect(await credit(w, 'Blair')).toBe(1400);
    expect((await sessOf(w, g.id)).confirmedCount).toBe(4);
    expect(health(w)).toEqual({});
  });

  it('an unconfirmed I paid: nothing comes back until the organizer confirms it (so the popup says so)', async () => {
    const { w, g } = await setup({}, ['Blair', 'Casey', 'Devon', 'Emery']);
    await selfPaid(w, g.id, 'Blair');
    at(w, g.start, 6);
    const mine = (await mineOn(w, 'Blair', g.id)).mine!;
    expect(mine).toMatchObject({ selfPaid: true, paymentStatus: 'paid', lateDrop: { owes: true, paid: true } });
    await drop(w, g.id, 'Blair');
    await join(w, g.id, ['Frankie']);
    expect(await credit(w, 'Blair')).toBe(0);
    expect((await admin(w, 'POST', `/api/admin/sessions/${g.id}/claim`, { playerId: w.byName.Blair, paid: true })).status).toBe(200);
    expect(await credit(w, 'Blair')).toBe(1400);
    expect(health(w)).toEqual({});
  });

  it('a pair with 5 in, past the deadline: "please pay" beside Pay $28, never "you still owe $14"', async () => {
    const { w, g } = await setup({ guests: true }, ['Blair', 'Casey', 'Devon', 'Emery']);
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(200);
    at(w, g.start, 6);
    expect((await mineOn(w, 'Blair', g.id)).mine).toMatchObject({ oweCents: 2800, deadline: { dropCents: 1400 } });
    expect(await card(w, 'Blair', g.id)).toBe('Past deadline: please pay');
  });

  it('a guest added or removed by someone else reaches an open phone at once (the note counts guests)', async () => {
    const { w, g } = await setup({ guests: true }, ['Blair', 'Casey']);
    const version = async () => (await view(w, 'Casey')).version;
    const before = await version();
    expect((await addGuest(w, g.id, 'Blair')).status).toBe(200);
    const withGuest = await version();
    expect(withGuest).not.toBe(before);
    expect((await call(w, 'Blair', 'POST', `/api/sessions/${g.id}/remove-guest`, { guest: 'Sam' })).status).toBe(200);
    expect(await version()).not.toBe(withGuest);
  });

  it('the note never changes the money: the same taps with the switch off leave the same books', async () => {
    const books = async (switchOn: boolean) => {
      const w = await world({ lateFees: true, guests: true });
      if (switchOn) await on(w);
      const g = await game(w);
      at(w, g.start, 30);
      await join(w, g.id, ['Blair', 'Casey', 'Devon']);
      await addGuest(w, g.id, 'Blair');
      at(w, g.start, 6);
      await drop(w, g.id, 'Blair');
      await call(w, 'Casey', 'GET', '/api/group');
      return { owed: (await owedOf(w, 'Blair', g.id))!.amountCents, credit: await credit(w, 'Blair') };
    };
    expect(await books(true)).toEqual(await books(false));
  });
});
