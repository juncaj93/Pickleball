import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';
import { nsGroupText, nsPersonText, shortClock, signupCloseDefault, signupReminderText } from '../shared/tournamentNudge';
import { missedDate } from '../shared/tournamentNudge';
import type { PlayerTournamentView } from '../shared/tournament';
import { statusWords } from '../shared/tournamentCard';

// Zip 66 (🎾66.admincard): the organizer's card gets each player's vote (the Votes row lists names) and the "Not signed up" row (before the date:
// every active, not hidden player who is not on the list (Zip 147; it was only players who played in the last 3 months); after it: players on the list who did not pick that date and
// have not answered). Players never get either. The player's in-or-out alert is decided from their own sign-up only (missedDate).
// The clock is Monday Oct 26, 2026, 12 PM Eastern (tests/harness.ts).

const TZ = 'America/Detroit';
const DATE = '2026-11-12';
const OTHER = '2026-11-10';
const DATES = ['2026-11-03', '2026-11-05', OTHER, DATE, '2026-11-17'];
const BASE = { name: 'The Cold Open', dates: DATES, ticketCents: 1600, creditCents: 1400 };
const NOW_MS = Date.parse('2026-10-26T16:00:00.000Z');
const PAY_BY_ISO = '2026-11-12T00:00:00.000Z'; // Wed Nov 11, 7:00 PM EST
const CUT_ISO = '2026-11-12T21:30:00.000Z'; // Thu Nov 12, 4:30 PM EST (3 hours before the 7:30 PM start)

type Ctx = Awaited<ReturnType<typeof setupGroup>> & { tid: string; byName: Record<string, string> };

async function world(opts: { visibility?: 'me' | 'all'; format?: string } = {}): Promise<Ctx> {
  const base = await setupGroup();
  await base.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  const players = (await base.organizer.call('GET', '/api/admin/dashboard')).data.players as { id: string; name: string }[];
  const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
  expect((await base.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
  const created = await base.organizer.call('POST', '/api/admin/tournament', { ...BASE, visibility: opts.visibility ?? 'all', format: opts.format ?? 'vote' });
  expect(created.status, created.text).toBe(200);
  return { ...base, byName, tid: created.data.id };
}

async function signUp(ctx: Ctx, name: string, dates: string[], vote = 'locked') {
  const res = await (await playerPhone(ctx, name)).call('POST', '/api/tournament/signup', { tournamentId: ctx.tid, level: 320, dates, formatVote: vote });
  expect(res.status, res.text).toBe(200);
}

/** A game that is over, `daysAgo` days back, with these players in (played unless `notPlayed`). Written straight into the test database. */
let gameN = 0;
function playedGame(ctx: Ctx, daysAgo: number, names: string[], notPlayed: string[] = []) {
  const db = ctx.app.db.raw;
  const group = (db.prepare('SELECT id FROM groups').get() as { id: string }).id;
  const id = `test-game-${++gameN}`;
  const start = new Date(NOW_MS - daysAgo * 86_400_000 + gameN * 60_000).toISOString();
  const end = new Date(Date.parse(start) + 2 * 3_600_000).toISOString();
  db.prepare("INSERT INTO sessions (id, group_id, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'completed', ?, ?)").run(id, group, start, end, start, start);
  for (const [i, n] of names.entries()) {
    db.prepare("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, claim_seq, confirmed_at, confirm_seq, updated_at, played) VALUES (?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?)").run(
      `${id}-${i}`,
      id,
      ctx.byName[n],
      start,
      i,
      start,
      i,
      start,
      notPlayed.includes(n) ? 0 : 1,
    );
  }
}

const dash = async (ctx: Ctx) => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
const groupOf = async (ctx: Ctx, name: string) => (await (await playerPhone(ctx, name)).call('GET', '/api/group')).text;

describe('the reminder words (shared)', () => {
  it('the short day and clock, the copied text', () => {
    expect(shortClock('2026-11-25T01:00:00.000Z', TZ)).toBe('8 PM');
    expect(shortClock('2026-11-25T00:30:00.000Z', TZ)).toBe('7:30 PM');
    expect(signupReminderText(['Vic', 'Reese'], 'The Cold Open', 'pickleball.juncaj.net')).toBe(
      'Vic, Reese: please sign up for The Cold Open on every date you can make. pickleball.juncaj.net',
    );
  });
  it('no close stored before the date: the next Tuesday at 8:00 PM Eastern', () => {
    // Thu Nov 19, 10 AM: Tue Nov 24, 8 PM.
    expect(signupCloseDefault(Date.parse('2026-11-19T15:00:00.000Z'), TZ)).toBe('2026-11-25T01:00:00.000Z');
    // Tue Nov 24, 7 PM: that evening. Tue Nov 24, 9 PM: the Tuesday after.
    expect(signupCloseDefault(Date.parse('2026-11-25T00:00:00.000Z'), TZ)).toBe('2026-11-25T01:00:00.000Z');
    expect(signupCloseDefault(Date.parse('2026-11-25T02:00:00.000Z'), TZ)).toBe('2026-12-02T01:00:00.000Z');
  });
});

describe('Who voted (organizer only)', () => {
  it('each sign-up carries its vote with the counts; the names add up to the counts', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', [DATE], 'locked');
    await signUp(ctx, 'Casey', [DATE], 'americano');
    await signUp(ctx, 'Devon', [OTHER], 'either');
    const t = await dash(ctx);
    expect(t.votes).toEqual({ locked: 1, americano: 1, either: 1 });
    expect(t.signups.map((s: { name: string; vote: string }) => [s.name, s.vote])).toEqual([
      ['Blair', 'locked'],
      ['Casey', 'americano'],
      ['Devon', 'either'],
    ]);
    // After the date: the counts are of those who can make it; the screen lists the same people (votersOf: dates include it).
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    const after = await dash(ctx);
    expect(after.votes).toEqual({ locked: 1, americano: 1, either: 0 });
    const voters = after.signups.filter((s: { dates: string[] }) => s.dates.includes(DATE));
    expect(voters.map((s: { vote: string }) => s.vote).sort()).toEqual(['americano', 'locked']);
  });
  it('a style chosen at Create (no vote): no votes and no vote on any sign-up', async () => {
    const ctx = await world({ format: 'doubles' });
    await signUp(ctx, 'Blair', [DATE]);
    const t = await dash(ctx);
    expect(t.votes).toBeUndefined();
    expect(t.signups[0].vote).toBeUndefined();
  });
  it('no player ever gets a vote, a count or the Not signed up list', async () => {
    const ctx = await world();
    playedGame(ctx, 10, ['Devon', 'Emery']);
    await signUp(ctx, 'Blair', [DATE], 'americano');
    await signUp(ctx, 'Casey', [OTHER], 'locked');
    for (const who of ['Blair', 'Casey', 'Devon']) {
      const text = await groupOf(ctx, who);
      for (const word of ['notSignedUp', '"votes"', '"vote"', 'played lately']) expect(text.includes(word), `${who}: ${word}`).toBe(false);
    }
  });
});

describe('Not signed up, before the date (every active player, Zip 147)', () => {
  it('every active player not on the list, even with no game in 6 months; never the organizer, an inactive or a hidden player', async () => {
    const ctx = await world();
    playedGame(ctx, 14, ['Devon']);
    playedGame(ctx, 200, ['Emery']); // 6+ months ago: still listed now
    await signUp(ctx, 'Casey', [DATE]);
    const names = async () => (await dash(ctx)).notSignedUp.players.map((p: { name: string }) => p.name);
    const t = await dash(ctx);
    expect(t.notSignedUp.mode).toBe('recent');
    expect(t.notSignedUp.closeAt).toBeNull();
    const all = await names();
    expect(all).toContain('Devon');
    expect(all).toContain('Emery'); // no game in 6 months
    expect(all).toContain('Frankie'); // never played
    expect(all).not.toContain('Alex'); // the organizer
    expect(all).not.toContain('Casey'); // signed up
    // An inactive player is left out.
    ctx.app.db.raw.prepare('UPDATE players SET is_active = 0 WHERE id = ?').run(ctx.byName.Devon);
    expect(await names()).not.toContain('Devon');
    // A player the organizer hid is left out.
    const group = (ctx.app.db.raw.prepare('SELECT id FROM groups').get() as { id: string }).id;
    ctx.app.db.raw.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('hid-1', ?, NULL, ?, 'mark', ?)").run(group, `admin_hidden_player:${ctx.byName.Emery}`, new Date().toISOString());
    expect(await names()).not.toContain('Emery');
    expect(await names()).toContain('Frankie');
  });
});

describe('Not signed up, after the date (did not pick it)', () => {
  it('lists who did not pick the date until they answer; closeAt is Pay by, then the 3-hour cutoff, then none', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', [DATE]);
    await signUp(ctx, 'Casey', [OTHER]);
    await signUp(ctx, 'Devon', [OTHER]);
    await signUp(ctx, 'Emery', [OTHER]);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    let t = await dash(ctx);
    expect(t.notSignedUp).toEqual({
      mode: 'missed',
      players: ['Casey', 'Devon', 'Emery'].map((n) => ({ playerId: ctx.byName[n], name: n, level: null })),
      closeAt: PAY_BY_ISO,
    });
    // I'm in (the alert): the picked date goes on Casey's sign-up. Can't make it: Devon backs out.
    expect((await (await playerPhone(ctx, 'Casey')).call('PUT', '/api/tournament/signup', { tournamentId: ctx.tid, dates: [DATE] })).status).toBe(200);
    expect((await (await playerPhone(ctx, 'Devon')).call('POST', '/api/tournament/back-out', { tournamentId: ctx.tid, backCents: 0 })).status).toBe(200);
    t = await dash(ctx);
    expect(t.notSignedUp.players.map((p: { name: string }) => p.name)).toEqual(['Emery']);
    // After Pay by (a spot still open): the text's close is the 3-hour cutoff.
    ctx.app.now = Date.parse(PAY_BY_ISO) + 3_600_000;
    t = await dash(ctx);
    expect(t.notSignedUp.closeAt).toBe(CUT_ISO);
    // Inside the last 3 hours: tickets are closed for them, the row goes.
    ctx.app.now = Date.parse(CUT_ISO) + 60_000;
    expect((await dash(ctx)).notSignedUp).toBeUndefined();
  });
  it('someone who paid or tapped I paid is not asked again', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', [DATE]);
    await signUp(ctx, 'Casey', [OTHER]);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    // Lock my spot on the card (it stays as before for them), then I paid.
    const casey = await playerPhone(ctx, 'Casey');
    const lock = await casey.call('POST', '/api/tournament/lock', { tournamentId: ctx.tid, intent: 'lock', priceCents: 1600 });
    expect(lock.status, lock.text).toBe(200);
    expect((await casey.call('POST', '/api/tournament/paid', { tournamentId: ctx.tid, cents: lock.data.dueCents })).status).toBe(200);
    expect((await dash(ctx)).notSignedUp.players).toEqual([]);
  });
  it('a tournament on Only me sends players nothing at all', async () => {
    const ctx = await world({ visibility: 'me' });
    const text = await groupOf(ctx, 'Blair');
    expect(text.includes('"tournament"')).toBe(false);
    expect(text.includes('The Cold Open')).toBe(false);
  });
});

describe('the in-or-out alert (missedDate, from their own sign-up only)', () => {
  const base = (over: Partial<PlayerTournamentView>): PlayerTournamentView =>
    ({
      id: 't',
      name: 'The Cold Open',
      format: 'doubles',
      status: 'tickets',
      start: 1170,
      minutes: 150,
      openDates: [DATE],
      finalDate: DATE,
      names: ['Blair', 'Casey'],
      me: { level: 320, dates: [OTHER] },
      tickets: { size: 6, full: false, priceCents: 1600, payBy: PAY_BY_ISO, closed: false, started: false, freed: 0, locked: [], line: [], mine: null },
      ...over,
    }) as PlayerTournamentView;
  it('asks only a player on the list who did not pick the date and can still lock a spot', () => {
    expect(missedDate(base({}))).toBe(true);
    expect(missedDate(base({ me: { level: 320, dates: [DATE] } }))).toBe(false);
    expect(missedDate(base({ me: null }))).toBe(false);
    expect(missedDate(base({ tickets: { ...base({}).tickets!, closed: true } }))).toBe(false);
    expect(missedDate(base({ tickets: { ...base({}).tickets!, mine: { place: 'spot', creditCents: 0, paidCents: 1600, claimCents: 0, owedCents: 0 } } }))).toBe(false);
    expect(missedDate(base({ tickets: { ...base({}).tickets!, mine: { place: 'none', creditCents: 0, paidCents: 0, claimCents: 1600, owedCents: 0 } } }))).toBe(false);
    expect(missedDate(base({ status: 'signup', finalDate: null }))).toBe(false);
  });
  it('the server: a player who did not pick the date gets their own dates and the date, nothing else new', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', [DATE]);
    await signUp(ctx, 'Casey', [OTHER]);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    const view = JSON.parse(await groupOf(ctx, 'Casey')).tournament as PlayerTournamentView;
    expect(view.me!.dates).toEqual([OTHER]);
    expect(view.finalDate).toBe(DATE);
    expect(missedDate(view)).toBe(true);
    // Blair (picked it) is not asked.
    expect(missedDate(JSON.parse(await groupOf(ctx, 'Blair')).tournament)).toBe(false);
  });
});

// Zip 146 (🎾146.remind): the "Not signed up" sheet shows each person's level: the organizer's Rec if there is one, else their latest finalized level
// (the last ended tournament's result), else nothing. Both lists (before and after the date) carry it, from rows the admin batch already reads.
describe('Zip 146: the level next to each name on the Not signed up list', () => {
  /** An ended tournament in the group with one result row each: [player name, picked, approved]. */
  function endedWith(ctx: Ctx, finalDate: string, rows: [string, number, number | null][]) {
    const raw = ctx.app.db.raw;
    const gid = (raw.prepare('SELECT group_id AS g FROM tournaments WHERE id = ?').get(ctx.tid) as { g: string }).g;
    const id = `old-${finalDate}`;
    raw
      .prepare(
        `INSERT INTO tournaments (id, group_id, name, size, courts, minutes, start_minutes, ticket_cents, champion_credit_cents, offered_dates, status, visibility, created_at, updated_at, format, final_date, ended_at)
         VALUES (?, ?, 'Old one', 8, 2, 150, 1170, 1600, 0, '[]', 'ended', 'all', ?, ?, 'doubles', ?, ?)`,
      )
      .run(id, gid, `${finalDate}T12:00:00.000Z`, `${finalDate}T12:00:00.000Z`, finalDate, `${finalDate}T23:00:00.000Z`);
    for (const [name, picked, approved] of rows) {
      raw
        .prepare('INSERT INTO tournament_results (id, tournament_id, player_id, picked_level, approved_level, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`r-${finalDate}-${name}`, id, ctx.byName[name], picked, approved, `${finalDate}T23:00:00.000Z`);
    }
  }
  it('before the date: Rec first, else the latest finalized level (the organizer\'s change wins), else null', async () => {
    const ctx = await world();
    playedGame(ctx, 14, ['Devon', 'Emery', 'Frankie', 'Casey']);
    endedWith(ctx, '2026-08-04', [['Devon', 300, null], ['Emery', 300, null]]);
    endedWith(ctx, '2026-09-15', [['Devon', 320, 350], ['Casey', 250, null]]); // the later one counts; Alex changed Devon to 3.5
    ctx.app.db.raw.prepare('UPDATE players SET rec_level = 400 WHERE id = ?').run(ctx.byName.Emery); // a Rec beats Emery's finalized 3.0
    const t = await dash(ctx);
    const by = Object.fromEntries(t.notSignedUp.players.map((p: { name: string; level: number | null }) => [p.name, p.level]));
    expect(by).toEqual({ Blair: null, Devon: 350, Emery: 400, Frankie: null, Casey: 250 });
  });
  it('after the date: the same rule on the players who did not pick it', async () => {
    const ctx = await world();
    await signUp(ctx, 'Blair', [DATE]);
    await signUp(ctx, 'Casey', [OTHER]);
    await signUp(ctx, 'Devon', [OTHER]);
    endedWith(ctx, '2026-09-15', [['Casey', 300, 320]]);
    ctx.app.db.raw.prepare('UPDATE players SET rec_level = 350 WHERE id = ?').run(ctx.byName.Devon);
    expect((await ctx.organizer.call('PUT', `/api/admin/tournament/${ctx.tid}/date`, { date: DATE })).status).toBe(200);
    const t = await dash(ctx);
    expect(t.notSignedUp.mode).toBe('missed');
    expect(t.notSignedUp.players.map((p: { name: string; level: number | null }) => [p.name, p.level])).toEqual([['Casey', 320], ['Devon', 350]]);
  });
  it('players never get the level (the list is the organizer\'s)', async () => {
    const ctx = await world();
    ctx.app.db.raw.prepare('UPDATE players SET rec_level = 350 WHERE id = ?').run(ctx.byName.Devon);
    const res = await (await playerPhone(ctx, 'Casey')).call('GET', '/api/group');
    expect(res.text.includes('notSignedUp')).toBe(false);
  });
});

describe('Zip 146: the card header on the Sign up step', () => {
  it('the line is "Sign up · <style> · $<price>" (no "open") and the steps are three', async () => {
    const ctx = await world({ format: 'americano' });
    const t = await dash(ctx);
    expect(statusWords(t, new Date(ctx.app.now).toISOString(), TZ)).toBe('Sign up · Americano · $16');
    const v = await world({}); // Players vote
    expect(statusWords(await dash(v), new Date(v.app.now).toISOString(), TZ)).toBe('Sign up · Players vote · $16');
  });
});

describe('Zip 146: the Not signed up sheet\'s texts', () => {
  it('before the date: no names in the group text; one person gets Hey <first name>', () => {
    expect(nsGroupText('recent', ['Vic', 'Reese'], 'The Cold Open', 'pickleball.juncaj.net')).toBe(
      "Reminder to those who haven't signed up for The Cold Open: please sign up soon so we can figure out how many courts we need. pickleball.juncaj.net",
    );
    expect(nsPersonText('recent', 'Vic R.', 'The Cold Open', 'pickleball.juncaj.net')).toBe(
      'Hey Vic, just a reminder to sign up for The Cold Open. We just need to figure out how many courts we need. pickleball.juncaj.net',
    );
  });
  it('after the date: the old reminder wording (the group gets the names; one person gets Hey <first name>, and the same words)', () => {
    expect(nsGroupText('missed', ['Vic', 'Reese'], 'The Cold Open', 'pickleball.juncaj.net')).toBe(
      'Vic, Reese: please sign up for The Cold Open on every date you can make. pickleball.juncaj.net',
    );
    expect(nsPersonText('missed', 'Vic', 'The Cold Open', 'pickleball.juncaj.net')).toBe('Hey Vic, please sign up for The Cold Open on every date you can make. pickleball.juncaj.net');
  });
});
