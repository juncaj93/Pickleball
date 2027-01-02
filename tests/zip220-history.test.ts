// Zip 220 "New History": the icon and the short words of every History > Activity line, and the switch.
import { describe, expect, it } from 'vitest';
import { activityText } from '../shared/activity';
import { activityIcon, shortActivity } from '../shared/activityShort';
import { combineActivity } from '../src/pages/admin/combine';
import { setupGroup } from './harness';
import { entry, KINDS, SAMPLES, SWITCHES, type Sample } from './zip220-lines';

const TZ = 'America/Detroit';
const say = (x: Sample) => shortActivity(entry(x), TZ, 'Alex', { names: () => null });
const old = (x: Sample) => activityText(entry(x), TZ, 'Alex', { names: () => null });
const on = (iso: string) => ({ game: `${iso}T01:00:00Z` }); // 8:00 PM Eastern the day before
const P = { player: 'Priya' };

describe('Zip 220: Alex’s approved lines, word for word', () => {
  const rows: [Sample, string, string][] = [
    [{ action: 'session_court_changed', details: { to: 13 }, ...on('2027-01-15') }, 'admin', 'Court 13 set for Thu Jan 14'],
    [{ action: 'session_hidden_from_list', details: {}, ...on('2027-01-17') }, 'admin', 'Hid Sat Jan 16'],
    [{ action: 'marked_paid', details: { ...P, confirmed: true, venmo: true } }, 'venmo', 'Venmo confirmed Priya for Tue Jan 12'],
    [{ action: 'player_self_paid', details: { ...P, cashCents: 1100, payTap: 'venmo' }, actor: 'Priya' }, 'pay', 'Priya opened Venmo ($11) for Tue Jan 12'],
    [{ action: 'player_join', details: { ...P, autoCreditCents: 300 }, actor: 'Priya' }, 'in', 'Priya is in for Tue Jan 12 ($3 cred)'],
    [{ action: 'player_withdraw', details: { player: 'Marco' }, actor: 'Marco', ...on('2027-01-02') }, 'out', 'Marco dropped Fri Jan 1'],
    [{ action: 'player_rec', details: { player: 'Dana' }, game: null }, 'admin', 'Cleared Dana’s Rec'],
    [{ action: 'session_finalized', details: { played: 4, priceCents: 1400 }, ...on('2027-01-02') }, 'admin', 'Finalized Fri Jan 1: 4 played, $14 each'],
    [{ action: 'venue_charge_paid', details: { cents: 55200 }, game: null }, 'admin', 'Venue paid: $552'],
    [{ action: 'christmas_skin_off', details: {}, game: null }, 'admin', 'Christmas skin off'],
    [{ action: 'new_home_on', details: {}, game: null }, 'admin', 'New admin Home on'],
    [{ action: 'session_hidden_from_players', details: {}, ...on('2027-01-01') }, 'admin', 'Hid Thu Dec 31 from players'],
    [{ action: 'session_shown_to_players', details: {}, ...on('2027-01-01') }, 'admin', 'Showed Thu Dec 31 to players'],
    [{ action: 'session_note_changed', details: { to: 'The OGs' }, ...on('2027-01-02') }, 'admin', 'Labeled Fri Jan 1 “The OGs”'],
  ];
  it.each(rows)('%#', (x, icon, text) => {
    expect([activityIcon(entry(x)), say(x)]).toEqual([icon, text]);
  });
});

describe('Zip 220: no line loses anything', () => {
  it('every kind of line has a sample here', () => {
    const have = new Set([...SAMPLES.map((x) => x.action), ...SWITCHES]);
    const notActions = ['player_self_added', 'late_fees_off'];
    expect(KINDS.filter((k) => !have.has(k) && !notActions.includes(k))).toEqual([]);
  });
  it('every name, date, amount, number and word that says what happened is still there', () => {
    const facts = (t: string) => {
      const plain = t.replace(/day, /g, 'day ').replace(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), /g, '$1 ');
      return [
        ...(plain.match(/\$[\d.]+/g) ?? []),
        ...(plain.match(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]* (?:Jan|Dec)[a-z]* \d+/g) ?? []),
        ...(plain.match(/\d+(?::\d+)?/g) ?? []),
        ...(plain.match(/Priya|Marco|Dana|Theo|Sam|Net Ninjas|Dink Duo|Winter Classic|Cold Open|The OGs|Snow day|Americano|Locked doubles|CourtReserve|Brought balls/g) ?? []),
        ...(plain.match(/late drop|late\b|waitlist|standby|guest|credit|owe[sd]?|unpaid|paid\b|waived|not waive|canceled|reopened|did not play|\bmoved|venue/gi) ?? []).map((w) => w.toLowerCase()),
      ];
    };
    // Said another way, with the same meaning: the approved "opened Venmo ($11)", "$3 cred", and "I paid" for a player's own mark.
    const other: [string, RegExp][] = [['paid', /Venmo|I paid/], ['credit', /\$\d+ cred\b/], ['venue', /Venmo/]];
    const lost: string[] = [];
    for (const x of SAMPLES) {
      const now = say(x);
      const low = now.toLowerCase();
      for (const f of facts(old(x))) if (!low.includes(f.toLowerCase()) && !other.some(([w, re]) => w === f && re.test(now))) lost.push(`${f}: ${old(x)} -> ${now}`);
    }
    expect(lost).toEqual([]);
  });
  it('a player who keeps a moved game is named', () => {
    const x = { action: 'player_still_in', details: { ...P, result: 'confirmed_time' }, actor: 'Priya' };
    expect([activityIcon(entry(x)), say(x)]).toEqual(['in', 'Priya is still in for Tue Jan 12 (new time)']);
  });
  it('an admin line never says Alex or starts small; no comma in a date; a switch reads "<name> on"', () => {
    for (const x of SAMPLES) {
      const t = say(x);
      expect(t).not.toMatch(/\u0001|undefined|null|\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, (Jan|Dec)/);
      expect(t.charAt(0)).toBe(t.charAt(0).toUpperCase());
      if (activityIcon(entry(x)) === 'admin' && x.actor !== 'Alex') expect(t).not.toContain('Alex');
    }
    for (const a of SWITCHES) expect(say({ action: a, details: {}, game: null })).toMatch(new RegExp(`^[A-Z0-9][^“”"]* ${a.endsWith('_on') ? 'on' : 'off'}$`, 'i'));
    expect(say({ action: 'courtreserve_sync_on', details: {}, game: null })).toBe('CourtReserve sync on');
  });
});

describe('Zip 220: the icon follows who did it', () => {
  const icon = (action: string, details: Record<string, unknown>, actor = 'organizer') => activityIcon(entry({ action, details, actor }));
  it('the same thing by a player and by Alex', () => {
    expect([icon('player_join', P, 'Priya'), icon('roster_confirm', P), icon('as_player_join', P, 'organizer as Priya')]).toEqual(['in', 'admin', 'admin']);
    expect([icon('player_withdraw', P, 'Priya'), icon('roster_withdraw', P)]).toEqual(['out', 'admin']);
    expect([icon('player_self_paid', P, 'Priya'), icon('marked_paid', P), icon('marked_paid', { ...P, venmo: true }), icon('player_self_paid', P, 'organizer as Priya')]).toEqual(['pay', 'admin', 'venmo', 'admin']);
  });
  it('Alex’s own I’m in or Out is a player’s; a seat the site gave him is automatic', () => {
    const mine = { player: 'Alex', organizer: true };
    expect([icon('player_join', mine, 'Alex'), icon('player_withdraw', mine, 'Alex'), icon('player_join', { ...mine, source: 'auto_in' }, 'Alex')]).toEqual(['in', 'out', 'admin']);
  });
  it('what happens by itself is never a player’s tap, and a player’s other taps are not Alex’s', () => {
    expect([icon('credit_used', { ...P, auto: true }, 'Priya'), icon('late_fee_owed', P, 'Priya'), icon('credit_back', P)]).toEqual(['admin', 'admin', 'admin']);
    expect([icon('tournament_team_named', P, 'Priya'), icon('tournament_team_named', {})]).toEqual(['player', 'admin']);
  });
});

describe('Zip 220: combined lines', () => {
  const at = (x: Sample, min: number) => ({ ...entry(x), id: `${x.action}${min}`, createdAt: new Date(Date.parse('2027-01-02T16:00:00Z') - min * 60_000).toISOString() });
  const rows = (list: ReturnType<typeof at>[], short: boolean) => combineActivity(list, TZ, 'Alex', short).map((r) => (r.lines ? `${r.text} | ${r.sub}` : r.entry.action));
  const add = (player: string, min: number) => at({ action: 'roster_confirm', details: { player, result: 'confirmed' } }, min);
  it('players added, games, switches; off reads as before', () => {
    const adds = [at({ action: 'player_join', details: { player: 'Alex', organizer: true }, actor: 'Alex' }, 0), add('Marco', 1), add('Priya', 2)];
    expect(rows(adds, true)).toEqual(['Added Priya, Marco and Alex | Tue Jan 12 game']);
    expect(rows(adds, false)).toEqual(['Alex added Priya, Marco and himself | Tue, Jan 12 game']);
    const drops = ['2027-01-13', '2027-01-15'].map((d, i) => at({ action: 'player_withdraw', details: P, actor: 'Priya', ...on(d) }, i));
    expect(rows(drops, true)).toEqual(['Priya dropped Jan 12 and Jan 14 | ']);
    const sw = ['second_chance_on', 'error_alerts_on'].map((action, i) => at({ action, details: {}, game: null }, i));
    expect(rows(sw, true)).toEqual(['Switched 2 features on | Error alerts, Second Chance']);
  });
  it('taking a player off a tournament (a name and money) never hides among switches', () => {
    const list = [at({ action: 'second_chance_off', details: {}, game: null }, 0), at({ action: 'tournament_taken_off', details: { ...P, tournament: 'Winter Classic', amountCents: 1600 }, game: null }, 1)];
    expect(rows(list, true)).toEqual(['second_chance_off', 'tournament_taken_off']);
  });
});

describe('Zip 220: the switch', () => {
  it('is on by default, goes off and on again, and is the organizer’s only', async () => {
    const ctx = await setupGroup();
    const dash = async () => (await ctx.organizer.call('GET', '/api/admin/dashboard')).data;
    expect((await dash()).newHistoryOff).toBeUndefined();
    expect((await ctx.app.client().call('PUT', '/api/admin/new-history-switch', { on: false })).status).toBe(401);
    expect((await ctx.organizer.call('PUT', '/api/admin/new-history-switch', { on: 'no' })).status).toBe(400);
    for (const want of [false, false, true]) {
      expect((await ctx.organizer.call('PUT', '/api/admin/new-history-switch', { on: want })).status).toBe(200);
      expect((await dash()).newHistoryOff).toBe(want ? undefined : true);
    }
    const top = (await ctx.organizer.call('GET', '/api/admin/activity')).data.entries[0];
    expect([shortActivity(top, TZ, 'Alex'), activityText(top, TZ, 'Alex')]).toEqual(['New History on', 'Alex switched “New History” on']);
  });
});
