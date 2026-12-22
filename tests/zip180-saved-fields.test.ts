// Zip 180: the saved copy (src/lastScreen.ts) draws what the player Home shows. Every field the server sends for Home must be listed there as
// kept or left out with a reason. A new field fails here until someone chooses.
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as L from '../src/lastScreen';

const root = join(__dirname, '..');
const program = ts.createProgram([join(root, 'shared/api.ts'), join(root, 'shared/tournament.ts')], { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: [] });
const checker = program.getTypeChecker();

function typeOf(file: string, name: string): ts.Type {
  const source = program.getSourceFile(join(root, file))!;
  const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).find((s) => s.name === name)!;
  return checker.getDeclaredTypeOfSymbol(symbol);
}
const fieldsOf = (t: ts.Type) => checker.getPropertiesOfType(checker.getNonNullableType(t)).map((p) => p.name).sort();
/** The type of one field; for a list, the type of one entry. */
function step(t: ts.Type, field: string): ts.Type {
  const p = checker.getPropertyOfType(checker.getNonNullableType(t), field)!;
  const got = checker.getNonNullableType(checker.getTypeOfSymbol(p));
  return checker.isArrayType(got) ? checker.getTypeArguments(got as ts.TypeReference)[0] : got;
}

const group = typeOf('shared/api.ts', 'GroupView');
const session = typeOf('shared/api.ts', 'PlayerSessionView');
const tournament = typeOf('shared/tournament.ts', 'PlayerTournamentView');
const awards = typeOf('shared/tournament.ts', 'TourAwardsView');
const mine = step(session, 'mine');
const tickets = step(tournament, 'tickets');

const TABLES: [string, ts.Type, Record<string, L.Rule>][] = [
  ['GroupView', group, L.GROUP_VIEW_FIELDS],
  ['GroupView.group', step(group, 'group'), L.GROUP_FIELDS],
  ['GroupView.me', step(group, 'me'), L.ME_FIELDS],
  ['PlayerSessionView', session, L.SESSION_FIELDS],
  ['PlayerSessionView.confirmed', step(session, 'confirmed'), L.CONFIRMED_FIELDS],
  ['PlayerSessionView.mine', mine, L.MINE_FIELDS],
  ['PlayerSessionView.mine.guests', step(mine, 'guests'), L.GUEST_FIELDS],
  ['TourAwardsView', awards, L.AWARDS_FIELDS],
  ['PlayerTournamentView', tournament, L.TOURNAMENT_FIELDS],
  ['PlayerTournamentView.tickets', tickets, L.TICKETS_FIELDS],
  ['PlayerTournamentView.tickets.mine', step(tickets, 'mine'), L.TICKET_MINE_FIELDS],
];

describe('saved copy: every field of the player Home has a choice', () => {
  it.each(TABLES)('%s: kept in the saved copy, or left out with a reason (src/lastScreen.ts)', (_name, type, table) => {
    const real = fieldsOf(type);
    expect(real.length).toBeGreaterThan(0);
    // A name in the first list is a new field with no choice yet; in the second, a row for a field that is gone.
    expect({ unlisted: real.filter((f) => !(f in table)), gone: Object.keys(table).filter((f) => !real.includes(f)) }).toEqual({ unlisted: [], gone: [] });
    for (const [field, rule] of Object.entries(table)) if (rule !== L.KEEP) expect(rule.out.length, field).toBeGreaterThan(3);
  });

  it('keeps no money from the tournament card, only where the player stands', () => {
    const at = Date.parse('2026-11-07T17:00:00.000Z');
    const v = {
      group: { name: 'G', timezone: 'America/Detroit', venmoUrl: null, organizerName: 'Alex', priceCents: 1400, maxPlayers: 10, usualMinutes: 120 },
      players: [],
      me: { id: 'p1', name: 'Vic' },
      viewingAs: false,
      lastScreen: true,
      now: new Date(at).toISOString(),
      sessions: [],
      owed: [],
      payDue: [],
      credit: { balanceCents: 500, usableCents: 500, pending: null, history: [] },
      tournament: {
        id: 't', name: 'Cold Open', format: 'americano', status: 'tickets', start: 1170, minutes: 150, openDates: ['2027-01-19'], finalDate: '2027-01-19', names: ['Vic'],
        me: { level: 350, dates: ['2027-01-19'] }, levelCounts: { '350': 3 }, previousLevel: 350, recommendedLevel: 400,
        canceled: { backCents: 1600, claimCents: 0 },
        downgrade: { key: 'd', title: 'Now a regular game', sub: '$4 is back as credit' },
        tickets: {
          size: 8, full: false, priceCents: 1600, early: { regularCents: 1800, earlyCents: 1600, until: '2027-01-01T00:00:00.000Z' }, payBy: '2027-01-12T00:00:00.000Z',
          closed: false, started: false, freed: 0, locked: [], line: [{ name: 'Vic', me: true }],
          mine: { place: 'line', creditCents: 500, paidCents: 1100, claimCents: 0, owedCents: 0, verifying: true },
        },
      },
      tourAwards: { medals: { Vic: 2 }, congrats: { key: 'c', creditCents: 1400, medalCounted: true } },
      version: 'v',
    } as unknown as Parameters<typeof L.sanitize>[0];
    const copy = L.sanitize(v, at);
    expect(JSON.stringify(copy)).not.toMatch(/1600|1800|1400|1100|500|400|350|credit is|back as credit|verifying|congrats/);
    expect(copy.tournament!.tickets!.saved).toEqual({ state: 'line', held: true, early: true });
    expect(copy.tournament!.savedCanceledMoney).toBe(true);
    expect(copy.tournament!.downgraded).toBe(true);
    expect(copy.tourAwards).toEqual({ medals: { Vic: 2 } });
    // The header hides an unopened prize's medal, so the copy's header does too.
    let text = '';
    L.saveLastScreen('plain', v, at, { getItem: () => null, setItem: (_k, x) => void (text = x), removeItem: () => {} });
    expect(JSON.parse(text).medals).toBe(1);
  });
});

describe('Zip 180: closed alerts', () => {
  it('a credit alert key (it holds the cents) is not saved', () => {
    const v = { group: {}, me: null, sessions: [], dismissed: ['adjust:2026-10-26T12:00:00.000Z:500', 'format:t1:2026-12-22:p1', 'fee:x', 'paid:a,b'] } as unknown as Parameters<typeof L.sanitize>[0];
    expect(L.sanitize(v, 0).dismissed).toEqual(['format:t1:2026-12-22:p1']);
  });
});
