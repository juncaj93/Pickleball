import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { buildSmallPreview } from '../scripts/preview-world-small';
import { REVEAL_HOLD_MS } from '../shared/reveal';
import { historyCards } from '../src/pages/admin/historyData';
import { americanoDiffs, doublesScored, prizesOf, signedNumber, type TournamentDetailView } from '../shared/tournamentHistory';

// Zip 125 (🎾125.tourney drilldown): History > Tournaments > one finished tournament (GET /api/admin/tournament-history/:id), on the real server
// code with the preview's own stages and fixed names.
//   - Shape: every kind opens (Locked doubles, Pick your partner, Americano, medals only, and the two old ones), the list's own facts agree.
//   - The standings are the live screens' order: the End card's rows before End, the board players get after it (shared/results.ts boardRows).
//   - The games are the saved games in order with their scores; the prizes are the ledger's award rows to the cent; nothing is written.
//   - Hidden stays hidden; organizer only; old data opens without errors and says what is missing.
//   - Speed: the list stays at 2 trips (5 statements with the sign-in); the detail is the sign-in plus ONE batch; admin Home unchanged.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
/** Thursday Nov 12, 9:00 PM Eastern (the stages' nights started earlier tonight). */
const NIGHT = Date.parse('2026-11-13T02:00:00.000Z');

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  ctx.app.now = NIGHT;
  const c = { ...ctx, byName };
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data as { id: string; ids?: Record<string, string> };
  };
  const list = async () => (await ctx.organizer.call('GET', '/api/admin/tournament-history')).data as { tournaments: { id: string; name: string; date: string; format: string; players: number; first: { name: string; players?: string[] } | null }[] };
  const detail = async (id: string) => {
    const r = await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`);
    expect(r.status, r.text).toBe(200);
    return r.data as TournamentDetailView;
  };
  const group = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data;
  const raw = ctx.app.db.raw;
  /** Every money and result row, to compare before and after a read. */
  const books = () =>
    JSON.stringify([
      raw.prepare('SELECT * FROM credit_ledger ORDER BY rowid').all(),
      raw.prepare('SELECT * FROM tournament_tickets ORDER BY rowid').all(),
      raw.prepare('SELECT * FROM tournament_results ORDER BY rowid').all(),
      raw.prepare('SELECT * FROM tournament_games ORDER BY rowid').all(),
      raw.prepare('SELECT * FROM tournaments ORDER BY rowid').all(),
    ]);
  return { ctx, c, stage, list, detail, group, raw, books };
}

describe('zip 125: the detail page answer', () => {
  it('every kind opens: the list’s facts, the style, the winner, standings then games then prizes; reading writes nothing', async () => {
    const { stage, list, detail, books, raw } = await previewWorld();
    const made = await stage('zip125_history');
    const rows = (await list()).tournaments;
    expect(rows.map((x) => x.name)).toEqual(['The Cold Open', 'Winter Classic', 'Harvest Cup', 'Turkey Trot', 'Summer Slam', 'Spring Fling']);
    const before = books();
    for (const row of rows) {
      const d = await detail(row.id);
      expect(Object.keys(d)).toEqual(expect.arrayContaining(['id', 'name', 'date', 'format', 'style', 'styleName', 'players', 'winner', 'standings', 'standingsNote', 'games', 'prizes', 'paidCents']));
      expect(d).toMatchObject({ id: row.id, name: row.name, date: row.date, format: row.format, players: row.players });
      // The winner is the list's 1st (a team with its players, or one player), with the only medal in the standings.
      expect(d.winner?.name).toBe(row.first?.name);
      expect(d.standings.filter((s) => s.medal)).toHaveLength(1);
      expect(d.standings[0]).toMatchObject({ name: row.first?.name, medal: true });
      // No money ever appears in the standings or games, only in the prizes.
      expect(JSON.stringify([d.standings, d.games])).not.toMatch(/cents|credit|price/i);
    }
    expect(books()).toBe(before);
    const styles = Object.fromEntries(await Promise.all(rows.map(async (x) => [x.name, (await detail(x.id)).styleName] as const)));
    expect(styles).toEqual({
      'The Cold Open': 'Locked doubles',
      'Winter Classic': 'Pick your partner',
      'Harvest Cup': 'Americano',
      'Turkey Trot': 'Americano',
      'Summer Slam': 'Locked doubles',
      'Spring Fling': 'Americano',
    });
    expect((await detail(made.ids!.winter)).style).toBe('partner');
    // Leaf Bash (ended, then hidden) is in the database and nowhere else.
    expect(raw.prepare('SELECT status FROM tournaments WHERE id = ?').get(made.ids!.leaf)).toMatchObject({ status: 'ended' });
  });

  it('Locked doubles: the standings are the End card’s rows and the board players get, in order; every game with its score; $14 each from the ledger', async () => {
    const { ctx, stage, detail, group, raw } = await previewWorld();
    const { id } = await stage('final_done');
    const dash = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    const endCard = dash.end;
    expect(endCard.standings.length).toBe(4);
    const nightGames = dash.day.games as { num: number; scoreA: number | null; scoreB: number | null; winner: string | null; stage: string }[];
    // Before End: not finished, so not in History.
    expect((await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).status).toBe(404);
    const end = await ctx.organizer.call('POST', `/api/admin/tournament/${id}/awards`, { action: 'end', seen: endCard.seen });
    expect(end.status, end.text).toBe(200);
    const d = await detail(id);
    // The End card's rows exactly (name, players, record, the point difference chip, the medal).
    // Zip 139: this stage's night is Thu Nov 12, before the Zip 135 rule (Dec 6), so History keeps its old rows (record, points, difference);
    // the End card shows PPG today. Same names, records and points, in the same order.
    expect(d.standings.map((r) => [r.name, r.record, r.chip])).toEqual(endCard.standings.map((r: { name: string; record: string; chip: string }) => [r.name, r.record, r.chip]));
    // The board players get after End: the same order and records.
    const board = (await group('Vic')).tournament.results.rows as { name: string; record: string; players: string[] }[];
    expect(d.standings.map((r) => [r.name, r.record, r.players])).toEqual(board.map((r) => [r.name, r.record, r.players]));
    // Points scored is the tie rule's last number: the sum of each team's side of every scored game.
    expect(d.standings.every((r) => /^\d+ points scored$/.test(r.detail ?? ''))).toBe(true);
    expect(d.standingsNote).toMatch(/point difference/);
    // Every saved game, in order, with the night's score and result.
    if (d.games.kind !== 'doubles') throw new Error('Locked doubles games');
    expect(d.games.list.map((g) => [g.num, g.scoreA, g.scoreB, g.winner])).toEqual(nightGames.map((g) => [g.num, g.scoreA, g.scoreB, g.winner]));
    const cards = historyCards(d);
    expect(cards.map((g) => g.head)).toEqual(expect.arrayContaining(['Final · Court 1', '3rd place · Court 2']));
    expect(cards.every((g) => g.status === 'done' && !g.needs && !g.fixable)).toBe(true);
    // The prizes: what the ledger holds for this tournament, to the cent.
    const ledger = raw.prepare("SELECT player_id, amount_cents FROM credit_ledger WHERE reason LIKE ? ORDER BY rowid").all(`tour:${id}:%`) as { player_id: string; amount_cents: number }[];
    expect(d.paidCents).toBe(ledger.reduce((s, l) => s + l.amount_cents, 0));
    expect(d.paidCents).toBe(2800);
    expect(d.prizes).toEqual([{ award: 'champion', place: '1st place', team: 'Net Ninjas', medal: true, people: [{ name: 'Vic', cents: 1400 }, { name: 'Wren', cents: 1400 }] }]);
  });

  it('Americano: the standings are the End card’s rows and the reveal board, in order; points as the chip, point difference under it; 1st $14, 2nd $7', async () => {
    const { ctx, stage, detail, group, raw } = await previewWorld();
    const { id } = await stage('zip77_allin');
    const endCard = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament.end;
    const end = await ctx.organizer.call('POST', `/api/admin/tournament/${id}/awards`, { action: 'end', seen: endCard.seen });
    expect(end.status, end.text).toBe(200);
    const d = await detail(id);
    // Zip 139: this stage's night is Thu Nov 12, before the Zip 135 rule (Dec 6), so History keeps its old rows (record, points, difference);
    // the End card shows PPG today. Same names, records and points, in the same order.
    expect(d.standings.map((r) => [r.name, r.record, r.chip])).toEqual(endCard.standings.map((r: { name: string; record: string; chip: string }) => [r.name, r.record, r.chip]));
    ctx.app.now += REVEAL_HOLD_MS + 10_000;
    const board = (await group('Vic')).tournament.results.rows as { name: string; record: string; points: number }[];
    expect(d.standings.map((r) => [r.name, r.record, r.chip])).toEqual(board.map((r) => [r.name, r.record, `${r.points} pts`]));
    // The point difference line is each player's own games, read from the saved scores.
    const diffs = americanoDiffs(d.games.kind === 'americano' ? d.games.list : []);
    const idOf = Object.fromEntries((raw.prepare('SELECT id, display_name FROM players').all() as { id: string; display_name: string }[]).map((p) => [p.display_name, p.id]));
    for (const r of d.standings) expect(r.detail).toBe(`${signedNumber(diffs.get(idOf[r.name]) ?? 0)} point difference`);
    // A night under the new rule (dated after Dec 6) shows points per game and the tiebreak line instead, as the End card does.
    raw.prepare("UPDATE tournaments SET final_date = '2026-12-10' WHERE id = ?").run(id);
    const after = await detail(id);
    expect(after.standings.map((r) => [r.name, r.ppg, r.tie ?? null, r.detail ?? null])).toEqual(endCard.standings.map((r: { name: string; ppg?: string; tie?: string }) => [r.name, r.ppg, r.tie ?? null, null]));
    expect(d.games.kind === 'americano' && d.games.sits.length).toBeGreaterThan(0);
    expect(historyCards(d).every((g) => g.status === 'done')).toBe(true);
    const champ = d.prizes.find((p) => p.award === 'champion')!;
    const second = d.prizes.find((p) => p.award === 'second')!;
    // Who places changes with each run (the seats follow the night's new id), and the organizer never gets credit: $0 and flagged when it is Alex.
    const won = (name: string, cents: number) => (name === 'Alex' ? { name, cents: 0, organizer: true } : { name, cents });
    const [first, next] = [won(d.standings[0].name, 1400), won(d.standings[1].name, 700)];
    expect(champ.people).toEqual([first]);
    expect(second.people).toEqual([next]);
    expect(d.paidCents).toBe(first.cents + next.cents);
  });

  it('medals only (prizes $0): the finishes with No credit, the organizer flagged, nothing paid', async () => {
    const { stage, detail } = await previewWorld();
    const made = await stage('zip125_history');
    const d = await detail(made.ids!.trot);
    expect(d.paidCents).toBe(0);
    expect(d.prizes.flatMap((p) => p.people.map((x) => x.cents))).toEqual([0, 0]);
    // Who places changes with each run (an Americano night's seats follow its new id): the organizer (Alex), whenever placed, is the only one
    // flagged. prizesOf's own test below pins the flag on a fixed case.
    const people = d.prizes.flatMap((p) => p.people);
    expect(people.length).toBe(2);
    for (const x of people) expect(!!x.organizer).toBe(x.name === 'Alex');
  });

  it('old tournaments open: no scores (who won only), no games at all, no teams; each says what is missing', async () => {
    const { stage, detail, raw } = await previewWorld();
    const made = await stage('zip125_history');
    const slam = await detail(made.ids!.slam);
    if (slam.games.kind !== 'doubles') throw new Error('Summer Slam is Locked doubles');
    expect(slam.games.list).toHaveLength(8);
    expect(slam.games.list.every((g) => g.scoreA === null && g.scoreB === null && g.winner === 'a')).toBe(true);
    expect(slam.gamesNote).toBe('Scores were not saved for these games, only who won.');
    expect(slam.standings.every((r) => r.chip === '' && r.detail === undefined)).toBe(true);
    expect(slam.standings.map((r) => r.name)).toEqual(['Kitchen Crew', 'Net Ninjas', 'Third Shot Gang', 'Dink Dynasty']);
    expect(historyCards(slam).find((g) => g.head.startsWith('Final'))).toMatchObject({ status: 'done', winner: 0, scores: [null, null] });
    expect(slam.paidCents).toBe(0);
    const fling = await detail(made.ids!.fling);
    expect(fling.games.list).toEqual([]);
    expect(fling.gamesNote).toBe('No games were saved for this tournament.');
    expect(fling.standings).toHaveLength(8);
    expect(fling.standings.every((r) => r.detail === undefined)).toBe(true);
    expect(fling.prizes.map((p) => p.place)).toEqual(['1st place', '2nd place']);
    // Older still: no teams saved and no team names (a pair shows as its two players); a player removed from the site since.
    raw.prepare('DELETE FROM tournament_teams WHERE tournament_id = ?').run(made.ids!.slam);
    raw.prepare('UPDATE tournament_results SET team_name = NULL WHERE tournament_id = ?').run(made.ids!.slam);
    const bare = await detail(made.ids!.slam);
    expect(bare.games.list).toEqual([]);
    expect(bare.standings[0]).toMatchObject({ name: 'Rowan + Zoe', medal: true, chip: '' });
    expect(bare.prizes[0].team).toBeUndefined();
  });

  it('Pick your partner: its own style name, the pairs as teams, the semifinals and the Final as on the night', async () => {
    const { stage, detail } = await previewWorld();
    const made = await stage('zip125_history');
    const d = await detail(made.ids!.winter);
    expect(d.styleName).toBe('Pick your partner');
    expect(d.format).toBe('doubles');
    const heads = historyCards(d).map((g) => g.head);
    expect(heads.filter((h) => h.startsWith('Semifinal'))).toHaveLength(2);
    expect(heads.some((h) => h.startsWith('Final'))).toBe(true);
    expect(doublesScored(d.games.kind === 'doubles' ? d.games.list : []).size).toBe(4);
  });
});

describe('zip 125: who may read it', () => {
  it('hidden stays hidden; not finished, unknown or bad ids are refused; organizer only; the switch off answers as the list does', async () => {
    const { ctx, c, stage, raw } = await previewWorld();
    const made = await stage('zip125_history');
    const get = (id: string, client = ctx.organizer) => client.call('GET', `/api/admin/tournament-history/${id}`);
    // Hidden: not in the list, and its own address is Not found.
    expect((await get(made.ids!.leaf)).status).toBe(404);
    expect((await ctx.organizer.call('GET', '/api/admin/tournament-history')).data.tournaments.some((x: { name: string }) => x.name === 'Leaf Bash')).toBe(false);
    // Another group's tournament reads as Not found (moved to a second group for the check).
    raw.prepare("INSERT INTO groups (id, name, timezone, group_key, admin_pin_hash, created_at) SELECT 'g2', 'Other', timezone, 'other-key', admin_pin_hash, created_at FROM groups LIMIT 1").run();
    raw.prepare("UPDATE tournaments SET group_id = 'g2' WHERE id = ?").run(made.ids!.fling);
    expect((await get(made.ids!.fling)).status).toBe(404);
    expect((await get('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await get('not-an-id')).status).toBe(400);
    // A player's phone, and no sign-in at all: the organizer's PIN is required.
    const vic = await playerPhone(c, 'Vic');
    expect((await get(made.ids!.cold, vic)).status).toBe(401);
    expect((await get(made.ids!.cold, ctx.app.client())).status).toBe(401);
    // Tournaments switched off: the list's own answer.
    expect((await ctx.organizer.call('PUT', '/api/admin/tournaments-switch', { on: false })).status).toBe(200);
    expect((await get(made.ids!.cold)).status).toBe(403);
    expect((await ctx.organizer.call('GET', '/api/admin/tournament-history')).status).toBe(403);
  });
});

describe('zip 125: pure helpers', () => {
  it('prizes come only from the ledger: an award with no ledger row is $0, a ledger row with no saved award still shows, other tournaments never count', () => {
    const results = [
      { player_id: 'a', display_name: 'Vic', award: 'champion', medal: 1, team_name: 'Net Ninjas' },
      { player_id: 'b', display_name: 'Alex', award: 'champion', medal: 1, team_name: 'Net Ninjas' },
      { player_id: 'c', display_name: 'Wren', award: null, medal: 0 },
    ];
    const ledger = [
      { player_id: 'a', amount_cents: 1400, reason: 'tour:T:champion', display_name: 'Vic' },
      { player_id: 'c', amount_cents: 700, reason: 'tour:T:second', display_name: 'Wren' },
      { player_id: 'a', amount_cents: 1400, reason: 'tour:OTHER:champion', display_name: 'Vic' },
    ];
    expect(prizesOf('T', results, ledger, 'b')).toEqual({
      prizes: [
        { award: 'champion', place: '1st place', team: 'Net Ninjas', medal: true, people: [{ name: 'Vic', cents: 1400 }, { name: 'Alex', cents: 0, organizer: true }] },
        { award: 'second', place: '2nd place', medal: false, people: [{ name: 'Wren', cents: 700 }] },
      ],
      paidCents: 2100,
    });
    expect(prizesOf('T', [], [], null)).toEqual({ prizes: [], paidCents: 0 });
    expect([signedNumber(4), signedNumber(0), signedNumber(-4)]).toEqual(['+4', '0', '−4']);
  });

  it('a game the night never played reads Not played; skipped stays as on the night', () => {
    const base = { round: 1, court: 1, courtNumber: null, pool: null, playTo: 11, resultBy: null } as const;
    const team = (seat: number) => ({ seat, name: `T${seat}`, players: ['x', 'y'] });
    const cards = historyCards({
      games: {
        kind: 'doubles',
        list: [
          { ...base, num: 1, stage: 'pool', a: team(1), b: team(2), winner: 'b', scoreA: 7, scoreB: 11, skipped: false },
          { ...base, num: 2, stage: 'third', a: team(3), b: team(4), winner: null, scoreA: null, scoreB: null, skipped: false },
          { ...base, num: 3, stage: 'pool', a: team(1), b: team(3), winner: null, scoreA: null, scoreB: null, skipped: true },
        ],
      },
    });
    expect(cards.map((g) => [g.status, g.note ?? '', g.needs, g.fixable])).toEqual([
      ['done', '', false, false],
      ['off', 'Not played', false, false],
      ['off', 'Skipped', false, false],
    ]);
  });
});

describe('zip 125: speed (ADMIN SPEED RULE)', () => {
  it('the list stays at 2 trips (5 statements with the sign-in); each detail is the sign-in plus one batch; admin Home and the 5 second check unchanged', async () => {
    const at = Date.parse('2026-12-04T17:00:00.000Z');
    const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip63: true, zip66: true });
    const base = createNodeD1(':memory:');
    base.raw.exec(sql);
    const c: Counted = { trips: 0, statements: 0, sql: [] };
    const env: any = { DB: countingDb(base, c), PREVIEW_CALM: 'on' };
    const call = async (method: string, path: string, cookie = '', body?: unknown) => {
      const h = new Headers({ Origin: 'https://preview.example' });
      if (cookie) h.set('Cookie', cookie);
      if (body !== undefined) h.set('Content-Type', 'application/json');
      c.trips = 0;
      c.statements = 0;
      c.sql = [];
      const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, at, () => {});
      const text = await res.text();
      expect(res.status, text).toBe(200);
      return { data: JSON.parse(text), trips: c.trips, statements: c.statements, res };
    };
    const admin = (await call('POST', '/api/admin/login', '', { pin: '739514' })).res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    await call('POST', '/api/admin/tournament-test', admin, { stage: 'zip125_history' });
    await call('GET', '/api/admin/dashboard', admin);
    const home = await call('GET', '/api/admin/dashboard', admin);
    expect(home.trips).toBe(3); // Zip 181: was 4
    expect((await call('GET', '/api/admin/version', admin)).trips).toBe(2);
    const list = await call('GET', '/api/admin/tournament-history', admin);
    expect([list.trips, list.statements]).toEqual([2, 5]); // Zip 183: + the finished Pickup tourneys, in the same trip
    // Nothing of the detail rides the list: no games, standings or prizes in its answer.
    expect(JSON.stringify(list.data)).not.toMatch(/standings|scoreA|prizes/);
    const signIn = await call('GET', '/api/admin/tournament-history', admin);
    for (const x of list.data.tournaments) {
      const d = await call('GET', `/api/admin/tournament-history/${x.id}`, admin);
      // The sign-in (with the switch rows) and then ONE batch with every read of the detail.
      expect(d.trips).toBe(2);
      expect(c.sql.slice(1)).toEqual([expect.stringMatching(/^BATCH\(9\)$/)]);
      expect(d.statements - signIn.statements).toBe(9 - 3);
    }
  });
});
