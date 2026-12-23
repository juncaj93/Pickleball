// Zip 183 (🎾183.quick tourney): a Pickup tourney from a normal game, on the real server code, while a planned tournament is open.
import { describe, expect, it } from 'vitest';
import { quickNeeds, quickPeople, quickProblem, quickTimes } from '../shared/quickTourney';
import { quickSql } from '../server/quick';
import { readLastScreen, saveLastScreen } from '../src/lastScreen';
import { adminTour, books } from './zip58-world';
import { admin, begin, cardOf, dashOf, everyone, homeOf, playAll, type Quick, quickOf, quickWorld, start, theRest } from './zip183-world';
import { playerPhone } from './harness';

const end = async (ctx: Quick, id: string, body?: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/quick-tourney/${id}/end`, body ?? { seen: (await quickOf(ctx)).tour.end.seen });
const toss = (ctx: Quick, id: string) => ctx.organizer.call('POST', `/api/admin/quick-tourney/${id}/throw-away`, {});
const taps = (ctx: Quick, name: string, id: string, body: Record<string, unknown>) => playerPhone(ctx, name).then((p) => p.call('POST', '/api/tournament/game', { tournamentId: id, ...body }));

describe('the rules both sides read', () => {
  it('formats take the counts the planned tournaments take, and nothing else', () => {
    const ok = (f: 'doubles' | 'americano' | 'partner') => Array.from({ length: 20 }, (_, i) => i + 1).filter((n) => !quickProblem(f, n, 120));
    expect(ok('americano')).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    expect(ok('doubles')).toEqual([8, 10, 16]);
    expect(ok('partner')).toEqual([6, 8, 10, 12, 14, 16]);
    expect(quickNeeds('doubles', 7)).toBe('an even number');
    expect(quickNeeds('doubles', 6)).toBe('8, 10 or 16 players');
    expect(quickProblem('americano', 3, 120)).toBe('Pick at least 4 players.');
    expect(quickProblem('americano', 18, 120)).toBe('16 players at most. Leave 2 out.');
    expect(quickProblem('americano', 8, 20)).toBe('Not enough time left in this game.');
  });
  it('time: from now when the game is close or on, else with the game; always to its end', () => {
    expect(quickTimes(1200, 120, 1190)).toEqual({ start: 1190, minutes: 130 });
    expect(quickTimes(1200, 120, 1230)).toEqual({ start: 1230, minutes: 90 });
    expect(quickTimes(1200, 120, 900)).toEqual({ start: 1200, minutes: 120 });
    expect(quickTimes(1200, 120, 1400).minutes).toBe(0);
  });
  it('names: by name, a guest with a taken name says whose guest', () => {
    expect(quickPeople([{ id: 'v', name: 'Vic', guests: ['Sam', 'Wren'] }, { id: 'w', name: 'Wren', guests: [] }]).map((p) => p.name)).toEqual(['Sam', 'Vic', 'Wren', 'Wren (Vic)']);
  });
  it('no statement of the night code can name a planned table once it goes through', () => {
    for (const q of ['SELECT * FROM tournaments t JOIN tournament_signups s JOIN players p JOIN tournament_tickets k', 'UPDATE tournament_games SET a = 1 WHERE tournament_games.id = 1', 'INSERT INTO tournament_ties', 'DELETE FROM tournament_teams'])
      expect(quickSql(q)).not.toMatch(/\btournament_(signups|tickets|games|teams|ties)\b|\btournaments\b|\b(FROM|JOIN) players\b/);
  });
});

describe('a whole night', () => {
  it.each([
    ['americano', 8],
    ['doubles', 8],
  ] as const)('%s (%i players): start, scores, end, results that night, gone the next day, in History; nothing else in the database moves', async (format, players) => {
    const ctx = await quickWorld();
    const rest = theRest(ctx);
    const planned = JSON.stringify(await adminTour(ctx));
    const r = await begin(ctx, format);
    expect(r.status, r.text).toBe(200);
    const id = r.data.id;
    let q = await quickOf(ctx);
    expect(q.sessionId).toBe(ctx.sid);
    expect((q.tour.rounds ?? q.tour.day).courtNumbers).toEqual([4, 6]);
    expect((q.tour.rounds?.players ?? q.tour.day.teams.flatMap((t: any) => t.players)).map((p: any) => p.name).sort()).toEqual(['Alex', 'Billy', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Sam']);
    // Players see it at once: names only.
    const card = await cardOf(ctx, 'Casey');
    expect(card.day.started).toBe(true);
    expect(JSON.stringify(card)).not.toMatch(/level|cents|credit|medal/i);
    // Americano standings stay hidden from players until the reveal; doubles are live.
    if (format === 'americano') expect(card.day.standingsHidden).toBe(true);
    else expect(card.day.standings).toBeTruthy();
    expect(await cardOf(ctx, 'Gale')).toBeUndefined();
    await playAll(ctx, id);
    if (format === 'americano') expect((await cardOf(ctx, 'Casey')).day.waiting).toBe(true);
    q = await quickOf(ctx);
    expect(JSON.stringify(q.tour.end)).not.toMatch(/"medal"|"over"|"money"/);
    expect((await end(ctx, id, { seen: 'old' })).status).toBe(409);
    expect((await end(ctx, id)).status).toBe(200);
    expect((await end(ctx, id, { early: true })).status).toBe(409);
    expect(await quickOf(ctx)).toBeUndefined();
    const done = await cardOf(ctx, 'Casey');
    expect(done.results.rows.length).toBe(format === 'americano' ? 8 : 4);
    expect(JSON.stringify(done)).not.toMatch(/medal|cents/);
    expect((await homeOf(ctx, 'Casey')).tourAwards).toBeUndefined();
    // The next day: gone.
    ctx.app.now += 14 * 3_600_000;
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    const h = (await ctx.organizer.call('GET', '/api/admin/tournament-history')).data;
    expect(h.tournaments).toEqual([]);
    expect(h.wins).toEqual([]);
    expect(h.quick).toHaveLength(1);
    expect(h.quick[0]).toMatchObject({ id, players });
    const d = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).data;
    expect(d).toMatchObject({ quick: true, prizes: [], paidCents: 0, players: 8 });
    expect(d.winner.name).toBe(h.quick[0].first.name);
    expect(d.standings.some((s: any) => s.medal)).toBe(false);
    expect(d.games.list.every((g: any) => g.scoreA !== null)).toBe(true);
    // The planned tournament, the game, the money and every level: untouched.
    expect(theRest(ctx) === rest).toBe(true);
    expect(JSON.stringify(await adminTour(ctx)).length).toBeGreaterThan(planned.length / 2);
    books(ctx);
  });

  it('a player in the game enters the score (guests cannot), the first one counts, only the organizer changes it', async () => {
    const ctx = await quickWorld();
    const id = (await start(ctx, 'americano')).data.id;
    const g = (await quickOf(ctx)).tour.rounds.games.find((x: any) => x.round === 1);
    const names = [...g.a.names, ...g.b.names];
    const [one, two] = names.filter((n) => !['Sam', 'Billy', 'Alex'].includes(n));
    const outside = ['Blair', 'Casey', 'Devon', 'Emery', 'Frankie'].find((n) => !names.includes(n))!;
    const card = await cardOf(ctx, one);
    const mine = card.day.rounds.find((x: any) => x.num === g.num);
    expect((await taps(ctx, outside, id, { num: g.num, key: mine.key, action: 'score', mine: 11, theirs: 5 })).status).toBe(409);
    const first = await taps(ctx, one, id, { num: g.num, key: mine.key, action: 'score', mine: 11, theirs: 5 });
    expect(first.status, first.text).toBe(200);
    const second = await taps(ctx, two ?? one, id, { num: g.num, key: mine.key, action: 'score', mine: 11, theirs: 7 });
    expect(second.status).toBe(409);
    const now = (await quickOf(ctx)).tour.rounds.games.find((x: any) => x.num === g.num);
    expect([now.scoreA, now.scoreB].sort((a, b) => a - b)).toEqual([5, 11]);
    const fix = await admin(ctx, id, 'games', { action: 'score', num: g.num, a: 11, b: 9, seen: now.stamp });
    expect(fix.status, fix.text).toBe(200);
    // Activity names the real player.
    const line = ctx.app.db.raw.prepare("SELECT details_json FROM admin_audit_log WHERE action = 'tournament_result' ORDER BY created_at LIMIT 1").get() as { details_json: string };
    expect(JSON.parse(line.details_json).playerId).toBe(ctx.byName[one]);
  });

  it.each([
    ['partner', 'Pick your partner', 6],
    ['doubles', 'Locked doubles', 6],
  ] as const)('%s: the site drafts the teams, two taps swap players, Start begins it; players see nothing before; ratings and totals are the organizer’s only', async (format, style, games) => {
    const ctx = await quickWorld();
    const id = (await start(ctx, format)).data.id;
    let q = await quickOf(ctx);
    expect(q.pairing).toBe(true);
    expect(q.tour.day).toMatchObject({ phase: 'draft', canDraft: true });
    const teams = () => q.tour.day.teams.map((t: any) => t.players.map((p: any) => p.name));
    expect(teams().flat().sort()).toEqual(['Alex', 'Billy', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Sam']);
    // Nobody has a rating here: each shows the 3.0 the draft uses, and the totals add up.
    const adds = () => expect(q.tour.day.teams.every((t: any) => t.total === t.players[0].level + t.players[1].level && t.players.every((p: any) => p.level === 300))).toBe(true);
    adds();
    // A player gets no rating or total: not while the teams are drafted, not in anything their phone loads.
    const casey = await playerPhone(ctx, 'Casey');
    // (The one level in it is Casey's own pick on the planned tournament's sign-up, as always.)
    const clean = async () => {
      const { data } = await casey.call('GET', '/api/group');
      delete data.tournament.me;
      // (`progress` counts games: 0 of 4.)
      expect(JSON.stringify(data).replace(/"progress":\{[^}]*\}/g, '')).not.toMatch(/"(level|total|pickedLevel|picked_level)":/);
    };
    await clean();
    expect((await casey.call('GET', '/api/admin/dashboard')).status).toBe(401);
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    // Swap, and draw again.
    const [one, two] = [q.tour.day.teams[0].players[0], q.tour.day.teams[1].players[0]];
    const swap = await admin(ctx, id, 'teams', { action: 'swap', a: one.id, b: two.id });
    expect(swap.status, swap.text).toBe(200);
    q = await quickOf(ctx);
    expect([q.tour.day.teams[0].players[0].name, q.tour.day.teams[1].players[0].name]).toEqual([two.name, one.name]);
    expect((await admin(ctx, id, 'teams', { action: 'redo' })).status).toBe(200);
    q = await quickOf(ctx);
    expect(teams()).toHaveLength(4);
    // A swap after the draw is the one that plays.
    await admin(ctx, id, 'teams', { action: 'swap', a: q.tour.day.teams[0].players[1].id, b: q.tour.day.teams[2].players[1].id });
    q = await quickOf(ctx);
    const chosen = teams().map((t: string[]) => t.sort().join('+')).sort();
    // The planned Pick your partner's own pairing is not part of this.
    expect((await admin(ctx, id, 'teams', { action: 'pairs' })).status).toBe(409);
    expect((await ctx.organizer.call('GET', `/api/admin/tournament/${id}/pairs`)).status).toBeGreaterThanOrEqual(400);
    ctx.app.now += 15 * 60_000;
    const go = await admin(ctx, id, 'teams', { action: 'publish' });
    expect(go.status, go.text).toBe(200);
    q = await quickOf(ctx);
    expect(q.pairing).toBeUndefined();
    expect(teams().map((t: string[]) => t.sort().join('+')).sort()).toEqual(chosen);
    expect(q.tour.day.games.length).toBeGreaterThanOrEqual(games);
    // The time left counts from Start.
    expect(q.tour.minutes).toBe(115);
    expect((await cardOf(ctx, 'Casey')).day.team).toBeTruthy();
    await clean();
    await playAll(ctx, id);
    expect((await end(ctx, id)).status).toBe(200);
    expect((await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).data.styleName).toBe(style);
  });

  it('strong and new players are drafted into even teams', async () => {
    const ctx = await quickWorld();
    const lv: Record<string, number> = { Alex: 450, Blair: 400, Casey: 250, Devon: 200 };
    // The levels the draft reads are the ones saved for a player: written as the night reads them.
    const id = (await start(ctx, 'doubles')).data.id;
    for (const [n, l] of Object.entries(lv)) ctx.app.db.raw.prepare('UPDATE quick_people SET picked_level = ? WHERE tournament_id = ? AND display_name = ?').run(l, id, n);
    expect((await admin(ctx, id, 'teams', { action: 'redo' })).status).toBe(200);
    const rows = ctx.app.db.raw.prepare('SELECT a.picked_level + b.picked_level AS total FROM quick_teams t JOIN quick_people a ON a.id = t.player_a JOIN quick_people b ON b.id = t.player_b WHERE t.tournament_id = ?').all(id) as { total: number }[];
    expect(Math.max(...rows.map((r) => r.total)) - Math.min(...rows.map((r) => r.total))).toBeLessThanOrEqual(70);
  });

  it.each(['americano', 'doubles'])('%s: End early uses the scores so far; needs a score', async (format) => {
    const ctx = await quickWorld();
    const id = (await begin(ctx, format)).data.id;
    expect((await end(ctx, id, { early: true })).data.error).toBe('no_scores');
    await playAll(ctx, id, 3);
    const e = await end(ctx, id, { early: true });
    expect(e.status, e.text).toBe(200);
    const d = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).data;
    expect(d.early).toBe(true);
    expect(d.games.list.filter((g: any) => g.scoreA !== null)).toHaveLength(3);
    const rows = (await cardOf(ctx, 'Casey')).results.rows;
    expect(rows).toHaveLength(format === 'americano' ? 8 : 4);
    if (format === 'doubles') expect(rows.map((r: any) => Number(r.record[0]))).toEqual(rows.map((r: any) => Number(r.record[0])).sort((a: number, b: number) => b - a));
  });

  it('Throw it away: off every screen, not in History, and the game can have a new one', async () => {
    const ctx = await quickWorld();
    const id = (await start(ctx, 'americano')).data.id;
    expect((await start(ctx, 'americano')).data.error).toBe('already_on');
    expect((await toss(ctx, id)).status).toBe(200);
    expect(await quickOf(ctx)).toBeUndefined();
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    expect((await ctx.organizer.call('GET', '/api/admin/tournament-history')).data.quick).toBeUndefined();
    expect((await start(ctx, 'doubles')).status).toBe(200);
  });
});

describe('who and when', () => {
  it('six in to start one, at least four ticked, only people in this game, someone left out sees nothing', async () => {
    const small = await quickWorld({ names: ['Alex', 'Blair', 'Casey', 'Devon'], guests: { Blair: ['Sam'] } });
    expect((await start(small, 'americano')).data.error).toBe('few_in');
    const ctx = await quickWorld();
    const all = await everyone(ctx);
    expect(all).toHaveLength(8);
    expect((await start(ctx, 'americano', all.slice(0, 3))).data.message).toBe('Pick at least 4 players.');
    expect((await start(ctx, 'doubles', all.slice(0, 7))).data.message).toBe('Locked doubles needs an even number.');
    expect((await start(ctx, 'americano', [...all, ctx.byName.Gale])).data.error).toBe('game_changed');
    const r = await start(ctx, 'americano', all.filter((k) => k !== ctx.byName.Casey));
    expect(r.status, r.text).toBe(200);
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    expect((await cardOf(ctx, 'Blair')).day.rounds.length).toBeGreaterThan(3);
  });

  it('set up in the afternoon: it waits for the game; Start now begins it; on the day after it leaves the players', async () => {
    const ctx = await quickWorld();
    ctx.app.now = ctx.startMs - 4 * 3_600_000;
    const id = (await start(ctx, 'americano')).data.id;
    let q = await quickOf(ctx);
    expect(q.tour.start).toBe(1200);
    expect(q.tour.startNow).toBe(true);
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    const s = await admin(ctx, id, 'games', { action: 'start' });
    expect(s.status, s.text).toBe(200);
    q = await quickOf(ctx);
    expect(q.tour.startedEarly).toBeTruthy();
    expect((await cardOf(ctx, 'Casey')).day.started).toBe(true);
    // Never ended, no score: gone from everyone the next day. One score in: still the organizer's to end or throw away.
    const at = ctx.app.now;
    ctx.app.now = ctx.startMs + 14 * 3_600_000;
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    expect(await quickOf(ctx)).toBeUndefined();
    ctx.app.now = at;
    await playAll(ctx, id, 1);
    ctx.app.now = ctx.startMs + 14 * 3_600_000;
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    expect((await quickOf(ctx)).id).toBe(id);
  });

  it('a canceled game takes its Pickup tourney off every screen', async () => {
    const ctx = await quickWorld();
    await start(ctx, 'americano');
    ctx.app.db.raw.prepare("UPDATE sessions SET status = 'canceled' WHERE id = ?").run(ctx.sid);
    expect(await quickOf(ctx)).toBeUndefined();
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
  });

  it('odd counts and one court play Americano with sits', async () => {
    const ctx = await quickWorld({ names: ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale'], guests: {}, courts: 1 });
    const id = (await start(ctx, 'americano')).data.id;
    expect((await quickOf(ctx)).tour.rounds.sits.length).toBeGreaterThan(0);
    await playAll(ctx, id);
    expect((await end(ctx, id)).status).toBe(200);
  });
});

describe('the game’s own time (review, Dec 23)', () => {
  it.each(['americano', 'doubles'] as const)('%s with 45 minutes left: a short night, never a 3 hour one', async (format) => {
    const ctx = await quickWorld();
    ctx.app.now = ctx.startMs + 75 * 60_000;
    expect((await begin(ctx, format)).status).toBe(200);
    const q = await quickOf(ctx);
    expect(q.tour.minutes).toBe(45);
    const games = (q.tour.rounds ?? q.tour.day).games;
    expect(games[0].playTo).toBe(7);
    // 2 games at a time, about 12 minutes each at the shortest.
    if (format === 'americano') expect(Math.max(...games.map((g: any) => g.round))).toBeLessThanOrEqual(3);
  });

  it('started past midnight in a game from the evening before: it is that night, not already over', async () => {
    const ctx = await quickWorld({ hours: 6 });
    ctx.app.now = ctx.startMs + (4 * 60 + 20) * 60_000;
    expect((await start(ctx, 'americano')).status).toBe(200);
    const q = await quickOf(ctx);
    expect(q.tour).toMatchObject({ start: 1460, minutes: 100, over: false });
    expect((await cardOf(ctx, 'Casey')).day.started).toBe(true);
    await playAll(ctx, q.id, 1);
  });

  it('the game moves or gets longer before the first score: the night follows; after it, the plan stays', async () => {
    const ctx = await quickWorld();
    ctx.app.now = ctx.startMs - 5 * 3_600_000;
    const id = (await start(ctx, 'americano')).data.id;
    const move = (days: number, hours: number) =>
      ctx.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, court = 7 WHERE id = ?').run(new Date(ctx.startMs + days * 86_400_000).toISOString(), new Date(ctx.startMs + days * 86_400_000 + hours * 3_600_000).toISOString(), ctx.sid);
    const was = (await quickOf(ctx)).tour.finalDate;
    move(1, 3);
    const q = await quickOf(ctx);
    expect(q.tour.finalDate > was).toBe(true);
    expect(q.tour.minutes).toBe(180);
    expect(q.tour.rounds.courtNumbers).toEqual([7, 6]);
    expect(q.tour.gameCourts).toBe(true);
    // No numbers on the game yet: picked on the card, as on a planned night.
    ctx.app.db.raw.prepare('UPDATE sessions SET court2 = NULL WHERE id = ?').run(ctx.sid);
    expect((await quickOf(ctx)).tour.gameCourts).toBeUndefined();
    expect((await admin(ctx, id, 'teams', { action: 'courts', numbers: [3, 5] })).status).toBe(200);
    expect((await quickOf(ctx)).tour.rounds.courtNumbers).toEqual([3, 5]);
    ctx.app.now = ctx.startMs + 60_000;
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    ctx.app.now = ctx.startMs + 86_400_000 + 60_000;
    expect((await cardOf(ctx, 'Casey')).day.started).toBe(true);
    await playAll(ctx, id, 1);
    move(1, 2);
    expect((await quickOf(ctx)).tour).toMatchObject({ minutes: 180, start: 1200 });
  });

  it.each([6, 12, 14])('Pick your partner with %i, set up 3 hours early: Redo the draw, a swap and Start all work', async (count) => {
    const guests = count === 6 ? {} : { Casey: ['Ann'], Devon: ['Bob'], Emery: ['Cal'], Frankie: ['Dot'], ...(count === 14 ? { Gale: ['Eve'], Harper: ['Fay'] } : {}) };
    const names = count === 14 ? ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper'] : count === 12 ? ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', 'Gale', 'Harper'] : ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
    const ctx = await quickWorld({ names, guests });
    ctx.app.now = ctx.startMs - 180 * 60_000;
    expect(await everyone(ctx)).toHaveLength(count);
    const r = await start(ctx, 'partner');
    expect(r.status, r.text).toBe(200);
    const redo = await admin(ctx, r.data.id, 'teams', { action: 'redo' });
    expect(redo.status, redo.text).toBe(200);
    const t = (await quickOf(ctx)).tour.day.teams;
    expect(t).toHaveLength(count / 2);
    expect((await admin(ctx, r.data.id, 'teams', { action: 'swap', a: t[0].players[0].id, b: t[1].players[0].id })).status).toBe(200);
    const go = await admin(ctx, r.data.id, 'teams', { action: 'publish' });
    expect(go.status, go.text).toBe(200);
    expect((await quickOf(ctx)).tour.day.teams).toHaveLength(count / 2);
  });

  it('choosing teams too long: Start is off with the reason, and the server says the same', async () => {
    const ctx = await quickWorld();
    const id = (await start(ctx, 'partner')).data.id;
    ctx.app.now = ctx.startMs + 100 * 60_000;
    const q = await quickOf(ctx);
    expect(q.tour.day).toMatchObject({ canDraft: false, why: 'Not enough time left in this game.' });
    expect((await admin(ctx, id, 'teams', { action: 'publish' })).status).toBe(409);
    expect((await admin(ctx, id, 'teams', { action: 'count', count: 8 })).status).toBe(409);
  });

  it('the phone’s saved copy: tonight’s results stay in it, and leave it the next day like the site’s', async () => {
    const ctx = await quickWorld();
    const id = (await start(ctx, 'americano')).data.id;
    await playAll(ctx, id);
    await end(ctx, id);
    const late = Date.parse(new Date(ctx.startMs + 3 * 3_600_000).toISOString()); // 11 PM
    ctx.app.now = late;
    const v = await homeOf(ctx, 'Casey');
    let text = '';
    const store = { getItem: () => text, setItem: (_k: string, x: string) => void (text = x), removeItem: () => void (text = '') };
    saveLastScreen('plain', { ...v, lastScreen: true }, late, store);
    expect(readLastScreen('plain', late + 30 * 60_000, store)!.view.quickTourney?.id).toBe(id);
    expect(readLastScreen('plain', late + 75 * 60_000, store)!.view.quickTourney).toBeUndefined();
  });

  it('a renamed player has the new name everywhere, a finished one in History too', async () => {
    const ctx = await quickWorld();
    const id = (await start(ctx, 'americano')).data.id;
    const rename = (name: string) => ctx.app.db.raw.prepare('UPDATE players SET display_name = ? WHERE id = ?').run(name, ctx.byName.Casey);
    rename('Cassidy');
    expect((await quickOf(ctx)).tour.rounds.players.map((p: any) => p.name)).toContain('Cassidy');
    await playAll(ctx, id);
    await end(ctx, id);
    rename('Cass');
    const d = (await ctx.organizer.call('GET', `/api/admin/tournament-history/${id}`)).data;
    expect(d.standings.map((s: any) => s.name)).toContain('Cass');
    expect(JSON.stringify(d)).not.toContain('Cassidy');
  });
});

describe('the switch', () => {
  it('off: no row, no reads, no taps; the private link works for that phone only', async () => {
    const ctx = await quickWorld({ on: false });
    const d = await dashOf(ctx);
    expect(d.quickTourney).toBeUndefined();
    expect((await start(ctx, 'americano')).status).toBe(403);
    const link = { 'X-Quick-Tourney': 'on' };
    const mine = (await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, link)).data;
    expect(mine.quickTourney).toBe(true);
    expect(mine.quickTourneyForAll).toBeUndefined();
    const r = await ctx.organizer.call('POST', '/api/admin/quick-tourney', { sessionId: ctx.sid, format: 'americano', play: await everyone(ctx) }, link);
    expect(r.status, r.text).toBe(200);
    expect((await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, link)).data.quick).toHaveLength(1);
    expect((await dashOf(ctx)).quick).toBeUndefined();
    expect(await cardOf(ctx, 'Casey')).toBeUndefined();
    ctx.app.env.QUICK_TOURNEY = 'off';
    expect((await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, link)).data.quickTourney).toBeUndefined();
  });

  it('only the organizer sets one up, and nobody else can tap one they are not in', async () => {
    const ctx = await quickWorld();
    const casey = await playerPhone(ctx, 'Casey');
    expect((await casey.call('POST', '/api/admin/quick-tourney', { sessionId: ctx.sid, format: 'americano', play: [] })).status).toBe(401);
    const id = (await start(ctx, 'americano')).data.id;
    expect((await taps(ctx, 'Gale', id, { num: 1, key: 'x', action: 'score', mine: 11, theirs: 2 })).status).toBe(404);
    // A Pickup tourney's id opens nothing else: tickets, awards, cancel and the rest do not know it.
    for (const path of ['ticket', 'awards', 'cancel', 'hide', 'downgrade']) expect((await admin(ctx, id, path, { action: 'end', seen: '' })).status, path).toBeGreaterThanOrEqual(400);
  });

  it('one read rides the trip the screen already makes: no extra database trips', async () => {
    const count = async (ctx: Quick, fn: () => Promise<unknown>) => {
      const db = ctx.app.env.DB;
      let n = 0;
      ctx.app.env.DB = {
        prepare: (sql) => {
          const wrap = (s: any): any => ({ __s: s, bind: (...v: unknown[]) => wrap(s.bind(...v)), first: (...a: any[]) => (n++, s.first(...a)), all: () => (n++, s.all()), run: () => (n++, s.run()) });
          return wrap(db.prepare(sql));
        },
        batch: (l: any[]) => (n++, db.batch(l.map((x) => x.__s ?? x))),
      } as typeof db;
      await fn();
      ctx.app.env.DB = db;
      return n;
    };
    const ctx = await quickWorld({ on: false });
    await ctx.organizer.call('PUT', '/api/admin/speed-fewer-queries-switch', { on: true });
    const casey = await playerPhone(ctx, 'Casey');
    const seen = [await count(ctx, () => dashOf(ctx)), await count(ctx, () => casey.call('GET', '/api/group'))];
    await ctx.organizer.call('PUT', '/api/admin/quick-tourney-switch', { on: true });
    await start(ctx, 'americano');
    expect([await count(ctx, () => dashOf(ctx)), await count(ctx, () => casey.call('GET', '/api/group'))]).toEqual(seen);
  });
});
