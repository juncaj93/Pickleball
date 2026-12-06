import { describe, expect, it } from 'vitest';
import type { CreditEntryView, PlayerSessionView } from '../shared/api';
import { planCashOut, planCelebration, tapCelebrates } from '../src/celebrate';
import { applyOverlay, canJoinInstantly } from '../src/optimistic';

// Game on, the cash out notice and the instant I'm in / Drop out: the pure rules.

const session = (id: string, names: string[], mine: 'confirmed' | 'waitlisted' | null, extra: Partial<PlayerSessionView> = {}): PlayerSessionView =>
  ({
    id,
    startsAt: '2026-11-03T01:00:00.000Z',
    endsAt: '2026-11-03T03:00:00.000Z',
    canceled: false,
    started: false,
    confirmed: names.map((name) => ({ name, attendanceConfirmed: false })),
    countText: '',
    courtState: null,
    openSpots: Math.max(0, 10 - names.length),
    mine: mine
      ? { status: mine, attendanceConfirmed: false, shareCents: 1400, paymentStatus: 'unpaid', selfPaid: false, signupAt: 'x', oweCents: 1400, creditCents: 0, paidEarlierCents: 0, paidWithCredit: false, useCreditCents: 0, creditBackCents: 0 }
      : null,
    ...extra,
  }) as unknown as PlayerSessionView;

describe('game on celebration (Zip 134: only my own tap that made the 4th)', () => {
  const tap = (o: Partial<Parameters<typeof tapCelebrates>[0]> = {}) =>
    tapCelebrates({ id: 'a', before: 3, result: 'confirmed', viewAs: false, celebrated: new Set(), ...o });
  it('my tap made the 4th: yes', () => {
    expect(tap()).toBe(true);
  });
  it('my tap made the 5th, or the 3rd: no', () => {
    expect(tap({ before: 4 })).toBe(false);
    expect(tap({ before: 2 })).toBe(false);
  });
  it('a tap the server answered "already in": no; View as: no', () => {
    expect(tap({ result: 'already_confirmed' })).toBe(false);
    expect(tap({ viewAs: true })).toBe(false);
  });
  it('opening the page later, a refresh or a live update never celebrates, and marks the game seen', () => {
    const s = [session('a', ['Me', 'B', 'C', 'D'], 'confirmed')];
    const first = planCelebration(s, new Set());
    expect(first.now).toEqual([]);
    expect(first.next.has('a')).toBe(true);
    expect(planCelebration(s, first.next).now).toEqual([]);
  });
  it('another player on the page live (I was already in, someone else made 4): nothing, and seen', () => {
    const three = [session('a', ['Me', 'B', 'C'], 'confirmed')];
    const four = [session('a', ['Me', 'B', 'C', 'D'], 'confirmed')];
    const p1 = planCelebration(three, new Set());
    expect(p1.next.has('a')).toBe(false);
    const p2 = planCelebration(four, p1.next);
    expect(p2.now).toEqual([]);
    expect(tap({ celebrated: p2.next })).toBe(false);
  });
  it('a waiting-list promotion fills the 4th spot: the promoted player made no tap, the page shows nothing', () => {
    const promoted = [session('a', ['B', 'C', 'D', 'Me'], 'confirmed')];
    expect(planCelebration(promoted, new Set()).now).toEqual([]);
  });
  it('the same game twice: no (my tap made 4, it fell to 3, my tap makes 4 again)', () => {
    const celebrated = new Set<string>();
    expect(tap({ celebrated })).toBe(true);
    celebrated.add('a'); // what markCelebrated does right after
    const three = planCelebration([session('a', ['Me', 'B', 'C'], 'confirmed')], celebrated);
    expect(three.next.has('a')).toBe(true);
    expect(tap({ celebrated: three.next })).toBe(false);
  });
  it('games that reached 4 before this page ever looked are marked seen without showing anything', () => {
    const p = planCelebration([session('a', ['B', 'C', 'D', 'E'], null), session('b', ['Me', 'B', 'C', 'D'], 'confirmed'), session('c', ['Me', 'B'], 'confirmed')], new Set());
    expect(p.now).toEqual([]);
    expect([...p.next].sort()).toEqual(['a', 'b']);
  });
});

const entry = (id: string, kind: CreditEntryView['kind'], at: string, extra: Partial<CreditEntryView> = {}): CreditEntryView =>
  ({ id, kind, cents: 1400, sessionId: null, sessionStartsAt: null, at, endedAt: null, endedReason: null, reason: null, playedCount: null, ...extra }) as CreditEntryView;
const NOW = Date.parse('2026-11-03T15:00:00.000Z');

describe('cash out sent notice', () => {
  it('shows a fresh cash out once', () => {
    const h = [entry('r1', 'refunded', '2026-11-03T14:00:00.000Z')];
    const a = planCashOut(h, new Set(), NOW);
    expect(a.show?.id).toBe('r1');
    expect(planCashOut(h, a.next, NOW).show).toBeNull();
  });
  it('ignores old ones, undone ones, and entries that are not cash outs', () => {
    expect(planCashOut([entry('r1', 'refunded', '2026-09-01T00:00:00.000Z')], new Set(), NOW).show).toBeNull();
    expect(planCashOut([entry('r2', 'refunded', '2026-11-03T14:00:00.000Z', { endedAt: '2026-11-03T14:30:00.000Z' })], new Set(), NOW).show).toBeNull();
    expect(planCashOut([entry('k', 'kept', '2026-11-03T14:00:00.000Z'), entry('u', 'used', '2026-11-03T14:00:00.000Z')], new Set(), NOW).show).toBeNull();
  });
  it('a second cash out later is a new notice', () => {
    const a = planCashOut([entry('r1', 'refunded', '2026-11-03T10:00:00.000Z')], new Set(), NOW);
    const h2 = [entry('r1', 'refunded', '2026-11-03T10:00:00.000Z'), entry('r2', 'refunded', '2026-11-03T14:00:00.000Z', { cents: 900 })];
    expect(planCashOut(h2, a.next, NOW).show?.id).toBe('r2');
  });
});

describe('instant I\'m in and held Drop out', () => {
  const g = (sessions: PlayerSessionView[]) => ({ me: { id: 'p', name: 'Me' }, group: { maxPlayers: 10 }, sessions, payDue: [{ sessionId: 'a' }], owed: [{ sessionId: 'a' }] }) as never;

  it('I\'m in adds me to the count and circles but shows no money yet', () => {
    const out = applyOverlay(g([session('a', ['B', 'C', 'D'], null)]), { a: 'join' });
    const s = out.sessions[0];
    expect(s.confirmed.map((c) => c.name)).toEqual(['B', 'C', 'D', 'Me']);
    expect(s.countText).toBe('4 in');
    expect(s.mine?.status).toBe('confirmed');
    expect(s.mine?.oweCents).toBe(0);
    expect(s.mine?.useCreditCents).toBe(0);
  });
  it('a held drop removes me and the pay card for that game', () => {
    const out = applyOverlay(g([session('a', ['Me', 'B', 'C', 'D'], 'confirmed')]), { a: 'drop' });
    expect(out.sessions[0].confirmed.map((c) => c.name)).toEqual(['B', 'C', 'D']);
    expect(out.sessions[0].countText).toBe('3 of 4 in');
    expect(out.sessions[0].mine).toBeNull();
    expect(out.payDue).toEqual([]);
  });
  it('only a plain open spot is instant', () => {
    expect(canJoinInstantly(session('a', ['B'], null))).toBe(true);
    // Zip 86 round 2 (Alex): no court Waitlist; an old waitlist game reaches the screen as Not booked (courtState null), a plain open spot.
    expect(canJoinInstantly(session('a', ['B'], null, { courtState: null }))).toBe(true);
    expect(canJoinInstantly(session('a', Array.from({ length: 10 }, (_, i) => `P${i}`), null))).toBe(false);
    expect(canJoinInstantly(session('a', ['B'], null, { canceled: true }))).toBe(false);
    expect(canJoinInstantly(session('a', ['B'], 'confirmed'))).toBe(false);
  });
  it('does nothing without an overlay', () => {
    const base = g([session('a', ['B'], null)]);
    expect(applyOverlay(base, {})).toBe(base);
  });
});
