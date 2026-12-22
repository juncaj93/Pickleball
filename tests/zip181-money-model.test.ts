// Zip 181 (🎾181.audit): the money checked against a second, separate sum. Random games (guests up to 3, 1 or 2 courts, credit, drops, cancel,
// Finalize with people who did not play, a guest added after Finalize, Reopen) run on the real server. After every tap the test does its own
// arithmetic, with nothing from shared/pricing.ts or the credit code, and every screen has to agree: the organizer's Players sheet, the player's own
// page, the credit list and, at the end, Money > Totals and the player's Spent. More games: MODEL_SEEDS=400 npx vitest run tests/zip181-money-model.test.ts
import { describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { addGuest, admin, call, dash, finalize, game, health, HOUR, ORG, view, type W, world } from './zip49-world';

const FLAT = 1400;
const COURT = 4800;
/** Alex's rule, written out again: 4 seats a court share the flat price, whole dollars, never more than flat. */
const finalOf = (n: number, courts: number) => (n < 4 ? FLAT : Math.min(FLAT, Math.floor((courts * 4 * 14) / n) * 100));
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const NAMES = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper'];
const GUESTS = ['Sam', 'Kit', 'Lee', 'Max'];

interface Seat {
  guests: { name: string; out?: boolean; after?: boolean }[];
  played?: boolean;
}
interface Game {
  id: string;
  start: number;
  end: number;
  courts: number;
  canceled: boolean;
  final: number | null;
  /** Reopened: someone who paid the lower final price in cash reads paid until the redo settles it (as designed). */
  reopened?: boolean;
  /** What the venue charged for a canceled game. */
  charged?: number;
  seats: Map<string, Seat>;
  /** Cash each player sent for this game, by the test's own count (what an Unmark must take off, to the cent). */
  cash: Map<string, number>;
}

/** What the group really holds for one seat, read off the organizer's Players sheet. */
const heldOf = (r: any): number => (r.paymentStatus === 'paid' && !r.refundedAt ? r.paymentAmountCents - r.creditBackCents : r.creditCents + r.paidEarlierCents);

async function play(seed: number, steps: number) {
  const rand = rng(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const w: W = await world({ guests: true, lateFees: false });
  for (const [path, on] of [['money-rework', true], ['totals-refresh-switch', true], ['spent-totals-switch', true], ['players-redo-switch', true], ['adjust-credit-switch', true]] as const)
    expect((await admin(w, 'PUT', `/api/admin/${path}`, { on })).status).toBe(200);
  const games: Game[] = [];
  for (let i = 0; i < 2; i++) games.push({ ...(await game(w, i)), courts: 1, canceled: false, final: null, seats: new Map(), cash: new Map() });
  w.app.now = games[0].start - 40 * HOUR;
  /** Real money: what each player sent, plus credit given by hand, minus cash handed back. */
  const cash: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const log: string[] = [];
  const due = (g: Game, name: string): number => {
    const s = g.seats.get(name);
    if (!s || g.canceled || name === ORG) return 0;
    if (g.final === null) return FLAT * (1 + s.guests.length);
    return s.played ? g.final * (1 + s.guests.filter((x) => !x.out).length) : 0;
  };

  const check = async (what: string) => {
    const d = await dash(w);
    const say = `seed ${seed} after: ${log.join(' | ')} | ${what}`;
    const pots: Record<string, number> = {};
    for (const n of NAMES) pots[n] = d.creditLedger.find((c: any) => c.playerId === w.byName[n])?.balanceCents ?? 0;
    const held: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]));
    for (const g of games) {
      const s = d.sessions.find((x: any) => x.id === g.id);
      for (const n of NAMES) {
        const r = s?.roster.find((x: any) => x.name === n);
        const want = due(g, n);
        if (!r || (r.status !== 'confirmed' && !g.seats.has(n)) || g.canceled || (g.final !== null && !g.seats.get(n)?.played)) {
          if (r && !g.canceled) expect(r.owesCents, `${say}: ${n} owes on a seat that owes nothing`).toBe(0);
          continue;
        }
        const h = heldOf(r);
        held[n] += h;
        if (g.reopened && g.final === null && r.paymentStatus === 'paid' && h < want) {
          expect(r.owesCents, `${say}: ${n} already paid the final price`).toBe(0);
          continue;
        }
        expect(r.shareCents, `${say}: ${n} share`).toBe(want);
        expect(h, `${say}: ${n} holds more than the price`).toBeLessThanOrEqual(want);
        expect(r.owesCents, `${say}: ${n} owes`).toBe(want - h);
        if (r.guests?.some((x: any) => x.played !== false)) {
          const parts = r.hostShare.owesCents + r.guests.reduce((a: number, x: any) => a + (x.owesCents ?? 0), 0);
          expect(parts, `${say}: ${n}'s rows add up`).toBe(want - h);
        }
      }
    }
    for (const n of NAMES) expect(pots[n] + held[n], `${say}: ${n}'s money in = money on games + credit`).toBe(cash[n]);
    const who = pick(NAMES);
    const v = await view(w, who);
    expect(v.credit.balanceCents, `${say}: ${who}'s own credit`).toBe(pots[who]);
    for (const g of games) {
      const m = v.sessions.find((s) => s.id === g.id)?.mine;
      const o = v.owed.find((x) => x.sessionId === g.id);
      const r = d.sessions.find((x: any) => x.id === g.id)?.roster.find((x: any) => x.name === who);
      if (m?.status === 'confirmed' && !g.canceled) expect(m.oweCents, `${say}: ${who}'s card`).toBe(r?.owesCents ?? 0);
      expect(o?.amountCents ?? 0, `${say}: ${who}'s owed row`).toBe(r?.owesCents ?? 0);
    }
    expect(health(w), say).toEqual({});
    return { d };
  };

  for (let i = 0; i < steps; i++) {
    const g = pick(games);
    const open = !g.canceled && g.final === null;
    const over = w.app.now >= g.end;
    const name = pick(NAMES);
    const seat = g.seats.get(name);
    const id = w.byName[name];
    const d = await dash(w);
    const row = d.sessions.find((x: any) => x.id === g.id)?.roster.find((x: any) => x.name === name);
    // Once a game is over most taps are the ones that matter there: Finalize, a late guest, payments, unmark, Reopen.
    const roll = over && rand() < 0.7 ? (g.final === null ? pick([0.8, 0.8, 0.5, 0.3]) : pick([0.3, 0.38, 0.5, 0.5, 0.91, 0.99, 0.99])) : rand();
    let what = '';
    const ok = (r: { status: number; text: string }) => expect(r.status, `seed ${seed} after: ${log.join(' | ')} | ${what}: ${r.text}`).toBe(200);
    if (roll < 0.24 && open && !over && !seat) {
      what = `${name} in`;
      const heads = [...g.seats.values()].reduce((a, s) => a + 1 + s.guests.length, 0);
      if (heads >= 11) continue;
      ok(await call(w, name, 'POST', `/api/sessions/${g.id}/join`, {}));
      g.seats.set(name, { guests: [] });
    } else if (roll >= 0.24 && roll < 0.36 && !g.canceled && seat && (g.final === null || seat.played) && seat.guests.length < 3) {
      const guest = GUESTS.find((x) => !seat.guests.some((y) => y.name === x))!;
      const heads = [...g.seats.values()].reduce((a, s) => a + 1 + s.guests.length, 0);
      if (heads >= 11) continue;
      what = `${name} + ${guest}${g.final !== null ? ' after Finalize' : ''}`;
      ok(await addGuest(w, g.id, name, guest));
      seat.guests.push({ name: guest, ...(g.final !== null ? { after: true } : {}) });
    } else if (roll >= 0.36 && roll < 0.42 && !g.canceled && seat?.guests.some((x) => g.final === null || x.after)) {
      const guest = pick(seat.guests.filter((x) => g.final === null || x.after));
      what = `${name} - ${guest.name}`;
      ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/guest/remove`, { playerId: id, guest: guest.name }));
      seat.guests = seat.guests.filter((x) => x !== guest);
    } else if (roll >= 0.42 && roll < 0.6 && !g.canceled && seat && row?.owesCents > 0) {
      const guest = seat.guests.filter((x) => !x.out).length && rand() < 0.5 ? pick([null, ...seat.guests.filter((x) => !x.out)]) : undefined;
      if (guest === undefined) {
        what = `${name} paid ${row.owesCents}`;
        ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: id, paid: true }));
        cash[name] += row.owesCents;
        g.cash.set(name, (g.cash.get(name) ?? 0) + row.owesCents);
      } else {
        const cents = guest ? row.guests.find((x: any) => x.name === guest.name).owesCents : row.hostShare.owesCents;
        what = `${name}'s share for ${guest?.name ?? 'self'} paid ${cents}`;
        ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/guest/share`, { playerId: id, ...(guest ? { who: 'guest', guest: guest.name } : { who: 'host' }), paid: true }));
        cash[name] += cents;
        g.cash.set(name, (g.cash.get(name) ?? 0) + cents);
      }
    } else if (roll >= 0.98 && !g.canceled && seat && row?.paymentStatus === 'paid' && !row.guests?.length) {
      // Not paid after all: exactly the cash that seat got comes off (credit the player used on it goes back to their credit).
      what = `${name} unmark`;
      const before = (d.creditLedger.find((c: any) => c.playerId === id)?.balanceCents ?? 0) + heldOf(row);
      const r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: id, paid: false });
      if (r.status !== 200) expect(r.status, `seed ${seed}: ${r.text}`).toBe(409);
      else {
        const d2 = await dash(w);
        const r2 = d2.sessions.find((x: any) => x.id === g.id).roster.find((x: any) => x.name === name);
        const gone = before - (d2.creditLedger.find((c: any) => c.playerId === id)?.balanceCents ?? 0) - heldOf(r2);
        expect(gone, `seed ${seed} after: ${log.join(' | ')} | ${what}: takes off exactly the cash they sent for this game`).toBe(g.cash.get(name) ?? 0);
        g.cash.delete(name);
        cash[name] -= gone;
      }
    } else if (roll >= 0.6 && roll < 0.605 && open && !over) {
      const inn = !g.seats.has(ORG);
      what = `${ORG} ${inn ? 'in' : 'out'}`;
      ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/me`, { in: inn }));
      if (inn) g.seats.set(ORG, { guests: [] });
      else g.seats.delete(ORG);
    } else if (roll >= 0.605 && roll < 0.66 && open && !over && seat) {
      what = `${name} out`;
      ok(await call(w, name, 'POST', `/api/sessions/${g.id}/withdraw`, {}));
      g.seats.delete(name);
      // Dropped: what they sent is credit now, no longer money on this game.
      g.cash.delete(name);
    } else if (roll >= 0.66 && roll < 0.7) {
      const cents = pick([300, 500, 1400, 2000]);
      what = `${name} hand credit ${cents}`;
      const before = d.creditLedger.find((c: any) => c.playerId === id)?.balanceCents ?? 0;
      ok(await admin(w, 'POST', `/api/admin/players/${id}/credit-adjust`, { direction: 'add', cents, reason: 'Test', seen: before }));
      cash[name] += cents;
    } else if (roll >= 0.7 && roll < 0.75 && open) {
      const n = g.courts === 1 ? 2 : 1;
      what = `${n} courts`;
      ok(await admin(w, 'PUT', `/api/admin/sessions/${g.id}/courts`, { courts: n, fromCourts: g.courts }));
      g.courts = n;
    } else if (roll >= 0.75 && roll < 0.9 && open && over && g.seats.size) {
      const played = [...g.seats.keys()].filter(() => rand() < 0.85);
      const guestsOut: string[] = [];
      for (const [n, s] of g.seats) {
        s.played = played.includes(n);
        for (const x of s.guests) if (s.played && rand() < 0.15) guestsOut.push(`${w.byName[n]}:${x.name}`), (x.out = true);
      }
      const n = played.reduce((a, p) => a + 1 + g.seats.get(p)!.guests.filter((x) => !x.out).length, 0);
      what = `Finalize ${n} (${played.join(',')}; out ${guestsOut.length})`;
      ok(await finalize(w, g.id, played, { guestsOut }));
      g.final = finalOf(n, g.courts);
    } else if (roll >= 0.9 && roll < 0.93 && g.final !== null) {
      what = 'Reopen';
      const r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {});
      // Refused while someone already used that credit: nothing may move then.
      if (r.status === 200) {
        g.final = null;
        g.reopened = true;
        for (const s of g.seats.values()) {
          delete s.played;
          for (const x of s.guests) delete x.out, delete x.after;
        }
      } else expect(r.status, r.text).toBe(409);
    } else if (roll >= 0.93 && roll < 0.945 && open && !over) {
      const charge = pick([0, COURT * g.courts]);
      what = `Cancel, charged ${charge}`;
      ok(await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true, chargedCents: charge }));
      g.canceled = true;
      g.charged = charge;
    } else if (roll >= 0.945 && roll < 0.98) {
      const next = games.find((x) => w.app.now < x.end);
      if (!next || i < steps / 2) continue;
      what = 'game over';
      w.app.now = next.end + HOUR;
    } else continue;
    log.push(what);
    if (process.env.MODEL_LOG) console.log(`TAP ${what.replace(/\d+/g, '#').replace(/\(.*/, '').replace(/^(Alex|Blair|Casey|Devon|Emery|Frankie|Gale|Harper)('s)?/, 'X').replace(/Sam|Kit|Lee|Max/, 'G')}${g.courts === 2 ? ' [2 courts]' : ''}`);
    await check('');
  }

  // Money > Totals, Month by month's games and every player's Spent, from the same separate sum.
  const { d } = await check('end');
  const settled = games.filter((g) => g.final !== null);
  const kept = (g: Game, n: string) => {
    const r = d.sessions.find((x: any) => x.id === g.id)?.roster.find((x: any) => x.name === n);
    if (!r || !g.seats.get(n)?.played) return 0;
    return r.paymentStatus === 'paid' ? heldOf(r) : r.paidEarlierCents;
  };
  const say = `seed ${seed}: ${log.join(' | ')}`;
  const m = (await admin(w, 'GET', '/api/admin/money?month=2026-10')).data;
  const collected = settled.reduce((a, g) => a + NAMES.reduce((b, n) => b + kept(g, n), 0), 0);
  expect(m.rework.collectedCents, `${say}: Players paid`).toBe(collected);
  expect(m.rework.courtCostCents, `${say}: Court costs`).toBe(settled.reduce((a, g) => a + COURT * g.courts, 0) + games.reduce((a, g) => a + (g.charged ?? 0), 0));
  // Projected: the settled games as they are, and every open one at 3 people paying $14 (7 on two courts). A game that is over with nobody in is no game.
  const open = games.filter((g) => g.final === null && !g.canceled && (w.app.now < g.end || g.seats.size > 0));
  expect(m.rework.projected.playersPayCents, `${say}: Projected, players pay`).toBe(collected + open.reduce((a, g) => a + (g.courts === 2 ? 7 : 3) * FLAT, 0));
  expect(m.rework.projected.courtCostCents, `${say}: Projected, court costs`).toBe(m.rework.courtCostCents + open.reduce((a, g) => a + COURT * g.courts, 0));
  for (const n of NAMES) {
    const s = (await admin(w, 'GET', `/api/admin/players/${w.byName[n]}/summary`)).data;
    expect(s.allTime.spentCents, `${say}: ${n}'s Spent`).toBe(settled.reduce((a, g) => a + kept(g, n), 0));
  }
  // Every History line still reads as words (nothing undefined, no NaN).
  for (const a of d.audit) expect(activityText(a, 'America/Detroit', ORG), say).not.toMatch(/undefined|NaN|null/);
}

/**
 * The same, with late fees, the fee split and "made cheaper" on, as live has them. Who owes a late fee is Alex's rule, worked by hand in the late fee tests (tests/late-fees.test.ts, tests/zip49-*.test.ts);
 * here only that no dollar is ever made or lost, and that every screen says the same, through late drops, subs, no-shows and late cancels.
 */
async function playLate(seed: number, steps: number) {
  const rand = rng(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const w = await world({ guests: true, lateFees: true, split: true, cheaper: true });
  expect((await admin(w, 'PUT', '/api/admin/adjust-credit-switch', { on: true })).status).toBe(200);
  const g = await game(w);
  w.app.now = g.start - 40 * HOUR;
  const cash: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const log: string[] = [];
  let phase = 0;
  for (let i = 0; i < steps; i++) {
    const name = pick(NAMES);
    const id = w.byName[name];
    const s = (await dash(w)).sessions.find((x: any) => x.id === g.id);
    const row = s.roster.find((x: any) => x.name === name);
    const inn = row?.status === 'confirmed';
    const roll = phase === 2 && rand() < 0.6 ? pick(s.finalized ? [0.3, 0.5, 0.5, 0.8, 0.945] : [0.5, 0.9, 0.9]) : rand();
    const canceled = s.state.flags.canceled;
    let r: { status: number; text: string } | null = null;
    let what = '';
    if (roll < 0.25 && !inn && phase < 2 && !canceled) (what = `${name} in`), (r = await call(w, name, 'POST', `/api/sessions/${g.id}/join`, {}));
    else if (roll >= 0.25 && roll < 0.35 && inn && !canceled && (row.guests?.length ?? 0) < 3 && s.confirmedCount < 12 && (!s.finalized || row.played)) {
      const guest = GUESTS.find((x) => !row.guests?.some((y: any) => y.name === x))!;
      (what = `${name} + ${guest}`), (r = await addGuest(w, g.id, name, guest));
    } else if (roll >= 0.35 && roll < 0.42 && inn && phase < 2 && row.guests?.some((x: any) => x.status === 'confirmed')) {
      const guest = row.guests.find((x: any) => x.status === 'confirmed').name;
      (what = `${name} removes ${guest}`), (r = await call(w, name, 'POST', `/api/sessions/${g.id}/remove-guest`, { guest }));
    } else if (roll >= 0.42 && roll < 0.6 && row?.owesCents > 0) {
      what = `${name} paid ${row.owesCents}`;
      r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/payment`, { playerId: id, paid: true });
      if (r.status === 200) cash[name] += row.owesCents;
    } else if (roll >= 0.6 && roll < 0.72 && inn && phase < 2 && !canceled) (what = `${name} out`), (r = await call(w, name, 'POST', `/api/sessions/${g.id}/withdraw`, {}));
    else if (roll >= 0.72 && roll < 0.75) {
      const seen = (await dash(w)).creditLedger.find((c: any) => c.playerId === id)?.balanceCents ?? 0;
      what = `${name} hand credit`;
      r = await admin(w, 'POST', `/api/admin/players/${id}/credit-adjust`, { direction: 'add', cents: 1000, reason: 'Test', seen });
      if (r.status === 200) cash[name] += 1000;
    } else if (roll >= 0.75 && roll < 0.79 && phase < 2 && !canceled) {
      what = 'courts';
      const from = s.courts ?? 1;
      r = await admin(w, 'PUT', `/api/admin/sessions/${g.id}/courts`, { courts: from === 1 ? 2 : 1, fromCourts: from });
    } else if (roll >= 0.79 && roll < 0.84 && row?.lateFee) (what = `clear ${name}`), (r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/late-fee`, { playerId: id, why: 'choice' }));
    else if (roll >= 0.84 && roll < 0.86 && phase === 1 && !canceled) {
      what = 'late cancel, not waived';
      r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: false, chargedCents: 4800 });
    } else if (roll >= 0.86 && roll < 0.94 && phase === 2 && !canceled && !s.finalized && s.roster.some((x: any) => x.status === 'confirmed')) {
      const played = s.roster.filter((x: any) => x.status === 'confirmed' && rand() < 0.7).map((x: any) => x.name);
      what = `Finalize ${played.join(',')}`;
      r = await finalize(w, g.id, played);
    } else if (roll >= 0.94 && roll < 0.95 && s.finalized) (what = 'Reopen'), (r = await admin(w, 'POST', `/api/admin/sessions/${g.id}/reopen`, {}));
    else if (roll >= 0.95 && i > (steps * (phase + 1)) / 3 && phase < 2) {
      phase++;
      what = phase === 1 ? 'inside 12 hours' : 'over';
      w.app.now = phase === 1 ? g.start - 6 * HOUR : g.end + HOUR;
    } else continue;
    const say = `late seed ${seed}: ${log.join(' | ')} | ${what}`;
    if (r && r.status !== 200) {
      expect(r.status, `${say}: ${r.text}`).toBe(409);
      what += ' (refused)';
    }
    log.push(what);
    if (process.env.MODEL_LOG) console.log(`TAP late ${what.replace(/\d+/g, '#')}`);
    const d = await dash(w);
    const now = d.sessions.find((x: any) => x.id === g.id);
    for (const n of NAMES) {
      const x = now.roster.find((y: any) => y.name === n);
      const pot = d.creditLedger.find((c: any) => c.playerId === w.byName[n])?.balanceCents ?? 0;
      const on = x && !x.refundedAt ? heldOf(x) : 0;
      expect(pot + on, `${say}: ${n}'s money in = money on the game + credit`).toBe(cash[n]);
      if (x?.owesCents > 0 && x.shareCents) expect(x.owesCents, `${say}: ${n} owes`).toBe(x.shareCents - on);
      const v = await view(w, n);
      expect(v.credit.balanceCents, say).toBe(pot);
      const o = v.owed.find((y) => y.sessionId === g.id);
      expect(o?.amountCents ?? 0, `${say}: ${n}'s own page and the Players sheet`).toBe(x?.owesCents ?? 0);
    }
    expect(health(w), say).toEqual({});
  }
}

describe('the money, added up a second way', () => {
  for (let s = 1; s <= Number(process.env.MODEL_LATE ?? 10); s++) it(`late drops, subs and no-shows ${s}`, () => playLate(s + Number(process.env.MODEL_FROM ?? 0), 90), 60_000);
  const seeds = Number(process.env.MODEL_SEEDS ?? 18);
  const from = Number(process.env.MODEL_FROM ?? 1);
  for (let s = from; s < from + seeds; s++) it(`random games ${s}`, () => play(s, 70), 60_000);
});
