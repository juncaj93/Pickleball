// Zip 189: the History > Activity lines that combine (src/pages/admin/combine.ts).
import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../shared/api';
import { combineActivity } from '../src/pages/admin/combine';

const TZ = 'America/Detroit';
let n = 0;
/** `min`: minutes before 11:11 AM Eastern, Wed Dec 23. */
const e = (action: string, details: Record<string, unknown>, o: { min?: number; game?: string | null; actor?: string } = {}): ActivityEntry => ({
  id: `e${n++}`,
  actorLabel: o.actor ?? 'organizer',
  action,
  details,
  createdAt: new Date(Date.parse('2026-12-23T16:11:00Z') - (o.min ?? 0) * 60_000).toISOString(),
  sessionStartsAt: o.game === undefined ? '2026-12-30T01:00:00.000Z' : o.game,
});
const texts = (list: ActivityEntry[]) => combineActivity(list, TZ, 'Alex').map((r) => (r.lines ? `${r.text} | ${r.sub}` : r.entry.action));

describe('Zip 189: combined History lines', () => {
  it('players added to one game, the organizer last as "himself"', () => {
    const list = [
      e('player_join', { player: 'Alex', result: 'confirmed', organizer: true }, { actor: 'Alex' }),
      e('roster_confirm', { player: 'Ryan', result: 'confirmed' }, { min: 1 }),
      e('roster_confirm', { player: 'Vic', result: 'confirmed' }, { min: 2 }),
    ];
    expect(texts(list)).toEqual(['Alex added Vic, Ryan and himself | Tue, Dec 29 game']);
  });
  it('I’m in for several games, by the same person only', () => {
    const join = (player: string, game: string, min: number) => e('player_join', { player, result: 'confirmed' }, { actor: player, game, min });
    expect(texts([join('Cam', '2027-02-10T01:00:00Z', 0), join('Cam', '2027-02-05T01:00:00Z', 3)])).toEqual(['Cam said I’m in for Feb 4 and Feb 9 | ']);
    expect(texts([join('Cam', '2027-02-10T01:00:00Z', 0), join('Lee', '2027-02-05T01:00:00Z', 1)])).toEqual(['player_join', 'player_join']);
  });
  it('several switches, names listed; on and off stay apart', () => {
    const list = [e('second_chance_on', {}, { game: null }), e('error_alerts_on', {}, { game: null, min: 1 }), e('unpaid_nudge_off', {}, { game: null, min: 2 })];
    expect(texts(list)).toEqual(['Alex switched 2 features on | Error alerts, Second Chance', 'unpaid_nudge_off']);
  });
  it('more than 10 minutes apart, one line each', () => {
    const list = [e('roster_confirm', { player: 'Ryan', result: 'confirmed' }), e('roster_confirm', { player: 'Vic', result: 'confirmed' }, { min: 11 })];
    expect(texts(list)).toEqual(['roster_confirm', 'roster_confirm']);
  });
  it('money lines never combine', () => {
    for (const action of ['marked_paid', 'credit_back', 'credit_used', 'refund_marked', 'court_paid', 'player_self_paid', 'credit_adjusted']) {
      const list = [e(action, { player: 'Ryan', amountCents: 500 }), e(action, { player: 'Vic', amountCents: 500 })];
      expect(texts(list)).toEqual([action, action]);
    }
    const credit = (player: string) => e('roster_confirm', { player, result: 'confirmed', autoCreditCents: 500 });
    expect(texts([credit('Ryan'), credit('Vic')])).toEqual(['roster_confirm', 'roster_confirm']);
  });
  it('added, taken out and added again reads in order', () => {
    const list = [
      e('roster_confirm', { player: 'Ryan', result: 'confirmed' }),
      e('roster_withdraw', { player: 'Ryan', result: 'withdrawn' }, { min: 1 }),
      e('roster_confirm', { player: 'Ryan', result: 'confirmed' }, { min: 2 }),
      e('roster_confirm', { player: 'Vic', result: 'confirmed' }, { min: 3 }),
    ];
    expect(texts(list)).toEqual(['roster_confirm', 'roster_withdraw', 'Alex added Vic and Ryan | Tue, Dec 29 game']);
  });
});
