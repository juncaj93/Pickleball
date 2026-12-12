// Zip 141 (🎾141.needs-count, Alex, Tue Dec 8): two wrong counts.
//   A. "Sat 12 PM needs 4 more" with 4 empty balls over a card that showed Alex in. Cause: Zip 121b's only-me rule counted a game whose only
//      seat is the organizer's (auto-in on) as 0 in every count. Now everyone in counts everywhere (shared/autoIn.ts inHeads); only the money
//      side stays (no Finalize ask, Hide from list allowed, Money says not played).
//   B. Sign up, step 1: the pickleballs counted the whole club by its history (each player's latest level), not this tournament's sign-ups.
//      Now one ball per sign-up on the level it picked (shared/tournament.ts signupLevelCounts); nobody signed up: every circle empty.
// Both on the real server code, the preview's own stages (server/zip141Test.ts) and fixed names.
import { describe, expect, it, vi } from 'vitest';
import { PIN, playerPhone, setupGroup } from './harness';
import { inHeads } from '../shared/autoIn';
import { needsCardWords } from '../shared/time';
import { signupLevelCounts, type PlayerTournamentView } from '../shared/tournament';
import { courtDisplay } from '../src/courtDisplay';
import { canHide } from '../src/pages/admin/moneyRework';
import { ZIP141_SAT, ZIP141_TOURNAMENT } from '../server/zip141Test';

vi.setConfig({ testTimeout: 300_000 });

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];
/** Tue Dec 8, 2026, 4:05 PM Eastern: when Alex saw it. */
const SEEN = Date.parse('2026-12-08T21:05:00.000Z');

async function previewWorld() {
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  const byName: Record<string, string> = {};
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  for (const p of (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[]) byName[p.name] = p.id;
  ctx.app.now = SEEN;
  expect((await ctx.organizer.call('POST', '/api/admin/login', { pin: PIN })).status).toBe(200);
  // Alex is the organizer's own player (auto-in puts HIM in, and the only-me rule asks about him).
  expect((await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex', organizerPlayerId: byName.Alex })).status).toBeLessThan(500);
  // As on live: the Money page rework (Hide from list) is on.
  expect((await ctx.organizer.call('PUT', '/api/admin/money-rework', { on: true })).status).toBe(200);
  const c = { ...ctx, byName };
  const raw = (ctx.app.db as any).raw;
  const stage = async (s: string) => {
    const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: s });
    expect(r.status, r.text).toBe(200);
    return r.data as Record<string, any>;
  };
  /** The organizer's View as (the same request the admin screen makes). */
  const viewAs = async (name: string) => {
    const r = await ctx.organizer.call('GET', '/api/group', undefined, { 'X-View-As': byName[name] });
    expect(r.status, r.text).toBe(200);
    return r.data as any;
  };
  const dash = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data as any;
  const tour = async (name: string) => (await (await playerPhone(c, name)).call('GET', '/api/group')).data.tournament as PlayerTournamentView;
  const sql = (q: string, ...args: unknown[]) => raw.prepare(q).run(...args);
  const all = (q: string, ...args: unknown[]) => raw.prepare(q).all(...args);
  return { ctx, c, byName, stage, viewAs, dash, tour, sql, all, raw };
}

describe('zip 141 A: a game with only the organizer in, viewed as another player', () => {
  it('the one count and the words: one name in is 1 in and "needs 3 more"; never "needs 4 more" while a name is in', () => {
    const row = (player_id: string, extra: Record<string, unknown> = {}) => ({ player_id, status: 'confirmed', ...extra }) as any;
    expect(inHeads([row('alex')])).toBe(1);
    expect(needsCardWords(inHeads([row('alex')]))).toBe('needs 3 more');
    expect(needsCardWords(0)).toBe('needs 4 more');
    expect(needsCardWords(3)).toBe('needs 1 more');
    expect(needsCardWords(4)).toBe('has 4 in');
    expect(needsCardWords(inHeads([row('alex', { guest_name: 'Sam', guest_status: 'confirmed' })]))).toBe('needs 2 more');
  });

  it('REGRESSION (Alex, Dec 8): Sat 12 PM with only Alex in, View as Vic: the banner is Saturday, 1 in, "needs 3 more", the same as the card', async () => {
    const w = await previewWorld();
    const made = await w.stage('zip141_needs');
    expect(made.saturday).toBe(ZIP141_SAT);
    const v = await w.viewAs('Vic');
    // The game card: Alex's name, one head.
    const card = v.sessions.find((s: any) => s.id === ZIP141_SAT);
    expect(card.confirmed.map((p: any) => p.name)).toEqual(['Alex']);
    // The banner (the server's pick, then the phone's redraw of an unbooked game, exactly as the screen does it).
    expect(v.suggestion?.sessionId).toBe(ZIP141_SAT);
    expect(v.suggestion.confirmedCount).toBe(1);
    const shown = courtDisplay(v);
    expect(shown.suggestion!.confirmedCount).toBe(1);
    expect(needsCardWords(shown.suggestion!.confirmedCount)).toBe('needs 3 more');
    // The balls under it match the card: one filled.
    expect(shown.suggestion!.confirmedCount).toBe(card.confirmed.length);
    // The card's own count line is a 1-in line, never an empty game's.
    const empty = courtDisplay({ ...v, sessions: [{ ...card, confirmed: [] }] }).sessions[0].countText;
    expect(shown.sessions.find((s: any) => s.id === ZIP141_SAT)!.countText).not.toBe(empty);
    // Every game before Saturday has 4 in: no banner for them (live's Thu Dec 10).
    for (const s of v.sessions.filter((x: any) => Date.parse(x.startsAt) < Date.parse(card.startsAt) && !x.canceled && Date.parse(x.startsAt) > w.ctx.app.now)) {
      expect(s.confirmed.length, s.startsAt).toBeGreaterThanOrEqual(4);
    }
  });

  it('the organizer screens count him too (needs 3), and keep the money side: no "Did you guys play?", no Finalize, Hide from list allowed', async () => {
    const w = await previewWorld();
    await w.stage('zip141_needs');
    const g = (await w.dash()).sessions.find((s: any) => s.id === ZIP141_SAT);
    expect(g.confirmedCount).toBe(1);
    expect(g.soloOrganizer).toBe(true);
    expect(g.state.flags.playersNeeded).toBe(3);
    expect(g.state.flags.underfilled).toBe(true);
    // The organizer's screens still offer Hide from list (the menu row and the Money page use canHide; fresh reviewer, Zip 141).
    expect(canHide(g)).toBe(true);
    // After the game: nothing to finalize, nothing to ask.
    w.ctx.app.now = Date.parse(g.endsAt) + 26 * 3_600_000;
    const after = (await w.dash()).sessions.find((s: any) => s.id === ZIP141_SAT);
    expect(after.needsFinalize).toBe(false);
    expect(after.soloOrganizer).toBe(true);
    const hide = await w.ctx.organizer.call('POST', `/api/admin/sessions/${ZIP141_SAT}/hide-from-list`, { hidden: true });
    expect(hide.status, hide.text).toBe(200);
  });

  it('a second player in: 2 in, a normal game (the money flag goes)', async () => {
    const w = await previewWorld();
    await w.stage('zip141_needs');
    const zoe = await playerPhone(w.c, 'Zoe');
    expect((await zoe.call('POST', `/api/sessions/${ZIP141_SAT}/join`, {})).status).toBe(200);
    const g = (await w.dash()).sessions.find((s: any) => s.id === ZIP141_SAT);
    expect(g.confirmedCount).toBe(2);
    expect(g.soloOrganizer).toBeUndefined();
    expect(canHide(g)).toBe(false);
    const v = await w.viewAs('Vic');
    expect(v.suggestion?.sessionId).toBe(ZIP141_SAT);
    expect(courtDisplay(v).suggestion!.confirmedCount).toBe(2);
  });
});

describe('zip 141 B: Sign up, step 1’s pickleballs count only this tournament’s sign-ups', () => {
  it('the rule: one ball per sign-up on its picked level (old levels on their nearest); none: nothing', () => {
    expect(signupLevelCounts([])).toEqual({});
    expect(signupLevelCounts([{ picked_level: 350 }])).toEqual({ '350': 1 });
    expect(signupLevelCounts([{ picked_level: 300 }, { picked_level: 300 }, { picked_level: 320 }])).toEqual({ '300': 3 });
  });

  it('REGRESSION (Alex, Dec 8): the club has players at several levels, nobody signed up: every circle empty (Vic and Alex); PREVIOUS and RECOMMENDED stay', async () => {
    const w = await previewWorld();
    const made = await w.stage('zip141_levels');
    const tid = made.tournament as string;
    expect(w.all('SELECT COUNT(*) AS n FROM tournament_signups WHERE tournament_id = ?', tid)).toEqual([{ n: 0 }]);
    // The history is there (what used to fill the balls): players with a latest level at 2.5, 3.0 and 3.5.
    const levels = w.all("SELECT COUNT(DISTINCT r.player_id) AS n FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id WHERE t.status = 'ended'") as { n: number }[];
    expect(levels[0].n).toBeGreaterThanOrEqual(10);
    const vic = await w.tour('Vic');
    expect(vic.name).toBe(ZIP141_TOURNAMENT);
    expect(vic.status).toBe('signup');
    expect(vic.levelCounts).toEqual({});
    expect(vic.previousLevel).toBe(300);
    expect(vic.recommendedLevel).toBe(350);
    const alex = await w.tour('Alex');
    expect(alex.levelCounts).toEqual({});
    expect(alex.previousLevel).toBe(350);
  });

  it('one sign-up at 3.5: one ball at 3.5 only; two at 3.0: two balls; a level that changes moves its ball; a back out takes it away', async () => {
    const w = await previewWorld();
    const tid = (await w.stage('zip141_levels')).tournament as string;
    const signUp = async (name: string, level: number) => {
      const p = await playerPhone(w.c, name);
      const t = (await p.call('GET', '/api/group')).data.tournament;
      const r = await p.call('POST', '/api/tournament/signup', { tournamentId: tid, level, dates: [t.openDates[0]] });
      expect(r.status, r.text).toBe(200);
      return p;
    };
    // Alex first (the organizer signs up like anyone).
    await signUp('Alex', 350);
    expect((await w.tour('Vic')).levelCounts).toEqual({ '350': 1 });
    // Two at 3.0.
    await signUp('Quinn', 300);
    const reese = await signUp('Reese', 300);
    expect((await w.tour('Vic')).levelCounts).toEqual({ '300': 2, '350': 1 });
    // A signed-up player's saved level changes (a player picks once, so this is the row itself, as the Zip 127 rewrite does): the ball moves.
    w.sql('UPDATE tournament_signups SET picked_level = 400 WHERE tournament_id = ? AND player_id = ?', tid, w.byName.Quinn);
    expect((await w.tour('Vic')).levelCounts).toEqual({ '300': 1, '350': 1, '400': 1 });
    // Zip 154: the level the organizer sets for someone (Level check) moves their ball: Reese picked 3.0, the organizer made it 2.0.
    expect((await w.ctx.organizer.call('PUT', `/api/admin/tournament/${tid}/level`, { playerId: w.byName.Reese, level: 200 })).status).toBeLessThan(300);
    expect((await w.tour('Vic')).levelCounts).toEqual({ '200': 1, '350': 1, '400': 1 });
    // Reese backs out: the 2.0 ball goes.
    const out = await reese.call('POST', '/api/tournament/back-out', { tournamentId: tid });
    expect(out.status, out.text).toBe(200);
    expect((await w.tour('Vic')).levelCounts).toEqual({ '350': 1, '400': 1 });
    // On the list: no level step, no balls (as before).
    expect((await w.tour('Quinn')).levelCounts).toBeUndefined();
  });
});
