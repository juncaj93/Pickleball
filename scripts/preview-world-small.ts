// The SMALL fake world for the preview database (Alex, Nov 8): the same short list of made-up names in every zip, so the "Who are you?"
// list is short. The fixed list and what each name is for is in docs/PREVIEW_FAKE_DB.md ("The fixed names"); future zips give new
// scenarios to these names instead of adding new ones. `npm run db:seed:preview` builds this world (scripts/seed-preview.ts).
//
// The older, bigger world in scripts/seed-preview-world.ts (Avery to Morgan) stays as it is for the local browser tests, which tap those
// names; it never goes to the preview database any more.
//
// Everything is played out on a throwaway in-memory copy of the real site with a fake clock, through the real site rules (joins, pays,
// cancels, Finalize), so every number on the preview is honest. Nothing here reads or writes anything but that copy.

import { NEW_HOME } from '../shared/newHome';
import { backupToSql } from './backup-sql.mjs';
import { extraRows, FAKE_GROUP_NAME, OFF_ON_LIVE, PREVIEW_SWITCHES_ON, previewPin, SETUP_TOKEN, wipeExtras, World, ZIP13_SWITCHES_ON, type Seed } from './seed-preview-world';
import { lateFeeCutoffMs } from '../shared/lateFees';
import { localParts, zonedTimeToUtc } from '../shared/time';
import { FINAL_CALL_TASK, finalCallMs, finalCallText } from '../shared/finalCall';
import { COURTRESERVE_CANCEL_URL } from '../shared/settings';
import { holidayFor } from '../shared/holidays';
import { testDates } from '../server/tournamentTest';
import { todayKey } from '../server/tournament';
import { ZIP133_IDS } from '../server/zip133Test';
import { ZIP141_SAT, ZIP141_TOURNAMENT } from '../server/zip141Test';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TZ = 'America/Detroit';

/** The organizer (also a player who pays the venue, never the group). */
export const SMALL_ORGANIZER = 'Alex';
/** A long made-up name (it must fit on a Money row next to "Request" and "Mark paid"). */
export const SMALL_LONG = 'Christopher Vanderberg';
/** The eight made-up players every zip reuses, in the order of docs/PREVIEW_FAKE_DB.md. */
export const SMALL_CAST = ['Vic', 'Wren', 'Zoe', 'Quinn', 'Rowan', 'Parker', 'Reese', 'Sage'] as const;
/** Every name on the small preview: the organizer, the eight, the long name. Nothing else. */
export const SMALL_NAMES = [SMALL_ORGANIZER, ...SMALL_CAST, SMALL_LONG] as const;
/** Venmo saved for these; the others show "no Venmo saved". */
export const SMALL_WITH_VENMO = ['Vic', 'Parker', 'Rowan', SMALL_LONG];
/** No phone number saved (Text all skips this one). */
export const SMALL_NO_NUMBER = 'Reese';

/**
 * PREVIEW SWITCHES RULE: the rows that are ON on live (read with the read-only PIN before each re-seed) plus the zip being built.
 * Zips 14, 15 and 16 shipped with their rows OFF; LATER_ON_LIVE lists the ones Alex has switched on since (read on live, see STAGE_NOTES).
 */
// Read on live with the read-only PIN, Sun Nov 8, 7:05 PM Eastern: every Settings row is on, these three included. Unpaid nudge: on live
// since Sun Nov 8 evening (Alex, Zip 18 round 2).
export const LATER_ON_LIVE: readonly string[] = ['game_day_card_on', 'second_chance_on', 'after_game_card_on', 'unpaid_nudge_on'];
/** Being built: Guest spot (Zip 42). Venue charge alert (Zip 43), its row back-dated (smallSwitchRows). Tap guard fix (Zip 35). Extended time (Zip 31) is still being tried too. Check-in pay line (Zip 34) is still being tried too. Players sheet redo (Zip 32) is still being tried too. Acting for others (Zip 30) is still being tried too. Spent matches Totals (Zip 27), Booking hours (Zip 24) and Totals refresh (Zip 23) shipped OFF and are still being tried, so they stay on here too. */
export const BUILDING_ON: readonly string[] = ['credit_next_game_on', 'deadline_notes_on', 'auto_finalize_on', 'quick_tourney_on', 'venue_alert_on', 'totals_refresh_on', 'booking_hours_on', 'spent_totals_on', 'acting_others_on', 'players_sheet_redo_on', 'checkin_pay_line_on', 'extended_time_on', 'tap_guard_fix_on', 'guest_spot_on', 'money_note_on', 'tournaments_on', 'overachiever_on'];

/**
 * `venueNow` (Zip 55's calm profile): the Venue charge alert row is ON (live has it on) but dated NOW, so no past charge day raises a card and
 * organizer Home opens on the tournament alone. Left out: back-dated to the 1st of last month, as Zip 43 needs.
 */
export function smallSwitchRows(nowMs: number, venueNow = false): string {
  const at = new Date(nowMs).toISOString();
  // Zip 43 (Venue charge alert): the preview's row says the switch was turned on at 12:00 AM on the 1st of LAST month (Eastern), so last month's two charge
  // days (the 26th and the last day) are charge days "after the switch was turned on" and there is a card to tap today. Live's row will carry the real moment.
  const q = localParts(nowMs, TZ);
  const venueAt = venueNow ? at : new Date(zonedTimeToUtc(q.month === 1 ? q.year - 1 : q.year, q.month === 1 ? 12 : q.month - 1, 1, 0, 0, TZ)).toISOString();
  const rows = [...PREVIEW_SWITCHES_ON.filter((t) => !OFF_ON_LIVE.includes(t)), ...ZIP13_SWITCHES_ON, ...LATER_ON_LIVE, ...BUILDING_ON];
  // SEED_WITHOUT (a comma list, browser tests only): switches left off in the world built, for a script that tests the rule as it is without them.
  const without = (typeof process === 'undefined' ? '' : (process.env.SEED_WITHOUT ?? '')).split(',');
  return [...new Set(rows)].filter((t) => !without.includes(t)).map((task) => `INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'preview-${task}', id, NULL, '${task}', 'mark', '${task === 'venue_alert_on' ? venueAt : at}' FROM groups;`).join('\n') + '\n';
}

/**
 * PREVIEW CALM RULE (docs/SITE_RULES.md): the default preview opens CALM. After the whole world is built (the same code as the full world, so every
 * scene stays one flag away), everything the zip being tested does not need is taken out: all games except `keep`, their seats, payments, credit
 * and History lines, and every credit entry and cash-out request (so no "haven't paid" piles, no credit chips, no cash-out cards). Empty future
 * regular games stay (the site makes them by itself). The players, their Venmo names, and the switch rows are untouched.
 */
export function calmDown(raw: any, keep: string[], nowMs: number, move?: { id: string; startsAt: string; endsAt: string }, playerOnly: string[] = []): string {
  // `playerOnly` (Zip 38): games the PLAYER screens need (tonight, tomorrow) that stay out of the organizer's Home and Money lists, like the empty regular games.
  const ids = [...keep, ...playerOnly].map((k) => `'${k}'`).join(',');
  const tables = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  const emptyFuture = `SELECT s.id FROM sessions s WHERE s.starts_at > '${new Date(nowMs).toISOString()}' AND s.status <> 'canceled' AND COALESCE(s.is_extra, 0) = 0 AND NOT EXISTS (SELECT 1 FROM session_players p WHERE p.session_id = s.id)`;
  const doomed = `(SELECT id FROM sessions WHERE id NOT IN (${ids}) AND id NOT IN (${emptyFuture}))`;
  for (const t of tables) {
    if (t === 'sessions') continue;
    const cols = (raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    // Zip 42 round 2: a kept game's 'cash' pairs stay ("paid $14 of $28" on a guest's host: the pair nets to nothing in every pot, so no
    // credit chip or card appears). Every other credit entry and cash-out request goes, as before.
    // Zip 76: the calm start's tournament keeps its own money rows (tickets paid with the stage's test credit, the award credit), so Money >
    // Totals and the champions' pots read as the stage made them.
    // Zip 208: its start keeps the $3 it gave a player, and where I'm in put it.
    if (t === 'credit_ledger')
      raw.exec(
        `DELETE FROM credit_ledger WHERE NOT (reason = 'cash' AND session_id IN (${keep.map((k) => `'${k}'`).join(',') || "''"}))
           AND COALESCE(reason, '') NOT LIKE 'tour:%' AND COALESCE(reason, '') <> 'adjusted:Ticket stage credit' AND COALESCE(reason, '') <> 'adjusted:Next game credit'
           AND NOT (reason = 'auto' AND session_id IN (${keep.map((k) => `'${k}'`).join(',') || "''"}) AND player_id IN (SELECT player_id FROM credit_ledger WHERE reason = 'adjusted:Next game credit'))`,
      );
    else if (t === 'refund_requests') raw.exec(`DELETE FROM ${t}`);
    else if (cols.includes('session_id')) raw.exec(`DELETE FROM ${t} WHERE session_id IN ${doomed}`);
  }
  raw.exec(`DELETE FROM sessions WHERE id IN ${doomed}`);
  // The empty regular games that stay are plain "Not booked" games (a Booked game with nobody in raises a red court card on Home).
  raw.exec(`UPDATE sessions SET booking_status = 'needs_booking', status = CASE WHEN status = 'booked' THEN 'planned' ELSE status END WHERE id IN (${emptyFuture}) AND booking_status <> 'needs_booking'`);
  // The empty regular games are taken off the organizer's Home and Money lists with the site's own "Hide from list" mark (the site makes
  // games by itself and would put back any that were deleted; a hidden one stays hidden). Players still see them as plain empty games.
  // (Backup files skip task_log, so these rows are returned as SQL and added to the end of the seed.)
  const hide = (raw.prepare(`SELECT s.id, s.group_id FROM sessions s WHERE s.id IN (${emptyFuture}) AND s.id NOT IN (${ids})`).all() as { id: string; group_id: string }[])
    .map((r) => `INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES ('calm-hide-${r.id}', '${r.group_id}', '${r.id}', 'admin_hidden_game', 'mark', '${new Date(nowMs).toISOString()}');`)
    .join('\n');
  const hidePlayerOnly = playerOnly
    .map((id) => `INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'calm-hide-${id}', group_id, id, 'admin_hidden_game', 'mark', '${new Date(nowMs).toISOString()}' FROM sessions WHERE id = '${id}';`)
    .join('\n');
  // The kept Second Chance game goes to its exact time now that the game that was in its way is gone.
  if (move) raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(move.startsAt, move.endsAt, move.id);
  return hide + '\n' + hidePlayerOnly + '\n';
}

export async function buildSmallPreview(
  startMs = Date.now(),
  /** `zip49`: add Zip 49's three games and keep only them in the calm profile (the preview seed). Left out: the world exactly as before (the local browser tests). */
  /** `zip51`: Zip 51's two late-drop games instead (the preview seed from Zip 51 on). */
  /** `zip55`: the calm profile of Zip 55 (Tournaments): no zip's games, no Venue cards, and a fresh "Winter Classic" on Only me (the preview seed). */
  /** `zip56`: Zip 55's profile, with the tournament's date picked for Everyone (Zip 56: picking the date opens tickets; nobody has paid). */
  /** `zip63`: Zip 60's profile, then the Tournament test page's "Countdown: 2 days left" stage (tickets open, 6 paid; Vic sees the pay countdown). */
  /** `zip60`: Zip 60's profile (the players vote the format): the Zip 55 profile with NO tournament open (Alex taps Create, the default is "Let players vote"; the Tournament test page has the vote stages). */
  /** `zip66`: one more of last month's games, played by Vic, Reese, Rowan and Wren (Zip 66's "Not signed up" row: who played lately). */
  opts: { calm?: boolean; zip49?: boolean; zip51?: boolean; zip55?: boolean; zip56?: boolean; zip60?: boolean; zip63?: boolean; zip66?: boolean; zip133?: boolean; zip140?: boolean; zip141?: boolean; zip145?: boolean; zip169?: boolean; zip172?: boolean; zip179?: boolean; zip182?: boolean; zip183?: boolean; zip186?: boolean; zip188?: boolean; zip192?: boolean; zip193?: boolean; zip195?: boolean; zip200?: boolean; zip204?: boolean; zip205?: boolean; zip208?: boolean; zip211?: boolean; zip212?: boolean; zip215?: boolean } = {},
): Promise<Seed> {
  const keep: string[] = [];
  /** Zip 38 (Christmas skin): the games the player screens need to show it (tonight, tomorrow); kept in the calm profile, hidden from the organizer's lists. */
  const skinKeep: string[] = [];
  /** Zip 43's two last-month booked games (the calm profile keeps them, hidden from the lists). */
  const venueKeep: string[] = [];
  /** Zip 66: last month's game Vic and Reese played (kept in the calm profile, hidden from the organizer's lists). */
  const recentKeep: string[] = [];
  /** Zip 140: tonight's games (Court and Directions buttons), kept for the player screens only. */
  const tonightKeep: string[] = [];
  let lateMove: { id: string; startsAt: string; endsAt: string } | undefined;
  const w = new World();
  const summary: string[] = [];
  const N = startMs;
  const nowDate = new Date(N);
  const monthStartMs = (back: number) => Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - back, 1, 17);
  w.now = monthStartMs(3);
  const phones: Record<string, string | null> = { Alex: '(313) 555-0100', Vic: '(313) 555-0101', Wren: '(313) 555-0102', Zoe: '(313) 555-0103', Quinn: '(313) 555-0104', Rowan: '(313) 555-0105', Parker: '(313) 555-0106', Reese: null, Sage: '(313) 555-0108', [SMALL_LONG]: '(313) 555-0199' };
  await w.org.ok('POST', '/api/setup', {
    setupToken: SETUP_TOKEN,
    groupName: FAKE_GROUP_NAME,
    pin: previewPin(),
    venmoUrl: 'https://venmo.com/u/pickleball-preview-fake',
    players: SMALL_NAMES.filter((n) => phones[n]).map((name) => ({ name, phone: phones[name] })),
  });
  // Zip 50: no built-in Zelle number any more (live has Alex's saved in Settings > Money); the preview gets a fake one.
  await w.org.ok('PUT', '/api/admin/group', { organizerName: SMALL_ORGANIZER, venueName: 'Fake Courts', venueAddress: '1 Made Up Way', zelleNumber: '(313) 555-0100' });
  await w.org.ok('POST', '/api/admin/players', { name: SMALL_NO_NUMBER });
  let dash = await w.org.ok('GET', '/api/admin/dashboard');
  for (const name of SMALL_WITH_VENMO) {
    const p = (dash.players as any[]).find((x) => x.name === name);
    await w.org.ok('PUT', `/api/admin/players/${p.id}`, { name, phone: p.phone, isRegular: p.isRegular, isActive: p.isActive, canReceiveSubstituteInvites: p.canReceiveSubstituteInvites, venmo: `@${name.split(' ')[0].toLowerCase()}-fake` });
  }
  w.groupKey = String(dash.group.privateLink).split('/g/')[1];
  for (const p of dash.players as { id: string; name: string }[]) w.ids[p.name] = p.id;
  for (const n of SMALL_NAMES) if (!w.ids[n]) throw new Error(`setup: no player ${n}`);

  const games = () => (dash.sessions as any[]).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const refresh = async () => {
    dash = await w.org.ok('GET', '/api/admin/dashboard');
  };
  const at = async (ms: number) => {
    const before = w.now;
    w.now = Math.max(w.now, ms);
    if (w.now - before > 6 * HOUR) {
      await w.org.ok('POST', '/api/admin/login', { pin: previewPin() });
      for (const phone of w.phones.values()) phone.cookies.clear();
    }
    await refresh();
  };
  const ms = (iso: string) => Date.parse(iso);
  const eastDate = (t: number) => {
    const q = localParts(t, TZ);
    return `${q.year}-${q.month}-${q.day}`;
  };
  const join = async (name: string, g: any) => (await w.pick(name)).ok('POST', `/api/sessions/${g.id}/join`, {});
  const orgPays = (name: string, g: any) => w.org.ok('POST', `/api/admin/sessions/${g.id}/payment`, { playerId: w.ids[name], paid: true });
  const setCourt = (g: any, status: 'booked' | 'not_booked') => w.org.ok('POST', `/api/admin/sessions/${g.id}/court-status`, { status });
  const orgIn = (g: any) => w.org.ok('POST', `/api/admin/sessions/${g.id}/me`, { in: true });
  /** A new game at this local time, or the next free half hour after it (another step may already have a game there). */
  const makeAt = async (t: number, minutes = 120, note: string | null = null, extra: Record<string, unknown> = {}) => {
    for (const shift of [0, 30, 60, 90, 120, 150, 180]) {
      const start = t + shift * 60_000;
      const res = await w.org.call('POST', '/api/admin/sessions', { startsAt: new Date(start).toISOString(), endsAt: new Date(start + minutes * 60_000).toISOString(), note, ...extra });
      if (res.status === 409) continue;
      if (res.status >= 300) throw new Error(`POST /api/admin/sessions -> ${res.status} ${res.text.slice(0, 300)}`);
      await refresh();
      return games().find((x) => x.id === res.data.id);
    }
    throw new Error(`no free time near ${new Date(t).toISOString()}`);
  };
  /** Like makeAt, but a drop there is late from the seed on (Zip 185: after 10 PM the night before, so a game later the same day): a free half
   *  hour after `t`, else before it. Seeded too late in the evening for one, it is makeAt. */
  const makeLate = async (t: number, minutes = 120, note: string | null = null) => {
    const half = 30 * 60_000;
    const taken = new Set(games().map((g) => ms(g.startsAt)));
    const tries = [0, 1, 2, 3, 4, 5, 6, -1, -2, -3, -4, -5, -6, -7, -8].map((i) => t + i * half);
    const free = tries.find((x) => x > N + half && N > lateFeeCutoffMs(new Date(x).toISOString(), TZ) && !taken.has(x));
    return makeAt(free ?? t, minutes, note);
  };
  const localAt = (dayMs: number, h: number, m = 0) => {
    const q = localParts(dayMs, TZ);
    return zonedTimeToUtc(q.year, q.month, q.day, h, m, TZ);
  };

  // 0. Older months (Money's month list): two games a month for the last three months, 4 players, all paid $14, finalized (no credit moves).
  let oldGames = 0;
  for (let back = 3; back >= 1; back--) {
    const from = monthStartMs(back);
    // Zip 113: on the 1st of a month "last month" ran up to a few days ago; the clock only moves forward, so its games pushed it past the
    // recent games built below ("Pick a time in the future."). The older months stop two weeks back.
    const to = Math.min(monthStartMs(back - 1), N - 14 * DAY);
    await at(from - 5 * DAY);
    const inMonth = games().filter((g) => ms(g.startsAt) >= from && ms(g.startsAt) < to);
    // Zip 113: a short month (see above) can make the two picks the same game; it is played once.
    for (const [k, g] of [...new Set([inMonth[1], inMonth[inMonth.length - 3]])].filter(Boolean).entries()) {
      const names = k === 0 ? ['Parker', 'Rowan', 'Quinn', SMALL_LONG] : ['Sage', 'Parker', 'Reese', SMALL_LONG];
      await at(ms(g.startsAt) - 2 * DAY);
      await setCourt(g, 'booked');
      for (const n of names) await join(n, g);
      for (const n of names) await orgPays(n, g);
      await at(ms(g.endsAt) + 2 * HOUR);
      await w.org.ok('POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
      w.db.raw.prepare('UPDATE sessions SET shown_early = 1 WHERE id = ?').run(g.id);
      // Zip 43 (Venue charge alert): last month's two booked games are what its court card adds up ("2 games x $48 = $96"); the calm profile keeps them,
      // hidden from the organizer's lists (they stay in Money > Totals, which counts a game with money in it, so the card and Totals agree).
      if (back === 1) {
        skinKeep.push(g.id);
        venueKeep.push(g.id);
      }
      oldGames++;
    }
    // Zip 66 (🎾66.admincard): one more of last month's games, played by Vic, Reese, Rowan and Wren (all paid $14, finalized, no credit moves),
    // so the organizer's "Not signed up" row has players who played lately (the calm profile keeps it, hidden from the organizer's lists).
    const extra = inMonth[inMonth.length - 2];
    if (opts.zip66 && back === 1 && extra && extra !== inMonth[1] && extra !== inMonth[inMonth.length - 3]) {
      const names = ['Vic', 'Reese', 'Rowan', 'Wren'];
      await at(ms(extra.startsAt) - 2 * DAY);
      await setCourt(extra, 'booked');
      for (const n of names) await join(n, extra);
      for (const n of names) await orgPays(n, extra);
      await at(ms(extra.endsAt) + 2 * HOUR);
      await w.org.ok('POST', `/api/admin/sessions/${extra.id}/finalize`, { everyone: true });
      w.db.raw.prepare('UPDATE sessions SET shown_early = 1 WHERE id = ?').run(extra.id);
      recentKeep.push(extra.id);
      oldGames++;
    }
  }
  summary.push(`${oldGames} older games over the last three months: 4 players each, all paid $14, finalized (the month list on Money)`);
  await at(N - 12 * DAY);

  // 1. After-game cards (Zip 16), part 1: three morning games 3 and 2 days back, joined and paid now; finalized at the very end (the seed
  //    time), so the credit is brand new and the cards show for 7 days. Rowan and Sage get $8 back over two games; Parker $5; Quinn owes $3 more.
  const morning = async (daysBack: number, h: number) => makeAt(localAt(N - daysBack * DAY, h));
  const ag1 = await morning(3, 10);
  const ag2 = await morning(2, 10);
  const ag3 = await morning(2, 13);
  const agPlan: [any, string[], string[]][] = [
    [ag1, ['Parker', 'Rowan', 'Sage', 'Reese', SMALL_LONG], ['Parker', 'Rowan', 'Sage', 'Reese', SMALL_LONG]],
    [ag2, ['Rowan', 'Sage', 'Reese', SMALL_LONG], ['Rowan', 'Sage', 'Reese', SMALL_LONG]],
    [ag3, ['Quinn', 'Sage', 'Reese', SMALL_LONG], ['Sage', 'Reese', SMALL_LONG]],
  ];
  for (const [g, names, paid] of agPlan) {
    await setCourt(g, 'booked');
    await orgIn(g);
    for (const n of names) await join(n, g);
    for (const n of paid) await orgPays(n, g);
  }
  const agIds = new Set([ag1.id, ag2.id, ag3.id]);

  // Pick the regular games around "now".
  await refresh();
  const ended = games().filter((g) => ms(g.endsAt) <= N && !agIds.has(g.id));
  const coming = games().filter((g) => ms(g.startsAt) > N);
  if (ended.length < 2 || coming.length < 5) throw new Error(`not enough games around now (${ended.length} past, ${coming.length} coming)`);
  const pastBooked = ended[ended.length - 2];
  const pastNeverBooked = ended[ended.length - 1];
  const [u0, u1, u2, u3, u4] = coming;
  await w.org.ok('PUT', '/api/admin/group', { firstSessionDate: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms(pastBooked.startsAt))) });

  // 2. Unpaid nudge (Zip 17): Vic, Wren and Zoe never paid for 1, 2 and 3 past games (7:00 AM games on three different days from the
  //    booked past game on). Alex is in each. Finalized at now (below).
  const nudgeGames: any[] = [];
  for (const day of [0, 1, 2]) nudgeGames.push(await makeAt(localAt(ms(pastBooked.startsAt) + day * DAY, 7)));
  for (const g of nudgeGames) {
    await setCourt(g, 'booked');
    await orgIn(g);
  }
  for (const n of ['Vic', 'Wren', 'Zoe']) await join(n, nudgeGames[0]);
  for (const n of ['Wren', 'Zoe']) await join(n, nudgeGames[1]);
  await join('Zoe', nudgeGames[2]);

  // 3. Money page: a canceled test game with nobody in (the one game that can be hidden), only when there is room before the last past game.
  if (ms(pastNeverBooked.startsAt) - ms(pastBooked.startsAt) >= 4.5 * DAY) {
    const tg = await makeAt(ms(pastBooked.startsAt) + DAY, 120, 'Test game');
    keep.push(tg.id);
    await w.org.ok('POST', `/api/admin/sessions/${tg.id}/decision`, { decision: 'cancel', confirm: true, reason: 'Test game' });
    summary.push('"Test game" (canceled early, nobody in, no money): the game to hide on Money');
  }

  // 4. The booked past game: played, all paid $14, NOT finalized: the organizer's Finalize card.
  await setCourt(pastBooked, 'booked');
  for (const n of ['Parker', 'Rowan', 'Quinn', SMALL_LONG]) await join(n, pastBooked);
  for (const n of ['Parker', 'Rowan', 'Quinn', SMALL_LONG]) await orgPays(n, pastBooked);
  summary.push('past game, booked, played, NOT finalized (Parker, Rowan, Quinn, Christopher Vanderberg, all paid $14): the organizer Finalize card');

  // 5. The last past game was never booked: Alex, Reese and Christopher Vanderberg signed up, nobody answered "Did you guys play?".
  await at(ms(pastNeverBooked.startsAt) - 2 * DAY);
  await orgIn(pastNeverBooked);
  for (const n of [SMALL_NO_NUMBER, SMALL_LONG]) await join(n, pastNeverBooked);
  await at(Math.min(ms(pastNeverBooked.endsAt) + HOUR, N));
  summary.push('past game, never booked (Alex, Reese, Christopher Vanderberg), not finalized: "Did you guys play?"');

  // 6. Organizer's own games earlier this month (Players "Spent" = Money "Your cost so far"), when there is room before now.
  {
    const q = localParts(N, TZ);
    const monthStart = zonedTimeToUtc(q.year, q.month, 1, 0, 0, TZ);
    let t = Math.ceil(Math.max(w.now + 2 * HOUR, monthStart + 2 * HOUR) / (15 * 60_000)) * 15 * 60_000;
    let made = 0;
    for (const names of [['Parker', 'Quinn', SMALL_LONG], ['Rowan', 'Sage', 'Parker']]) {
      let g: any = null;
      while (!g && t + 2.5 * HOUR <= N - 30 * 60_000) {
        const res = await w.org.call('POST', '/api/admin/sessions', { startsAt: new Date(t).toISOString(), endsAt: new Date(t + 2 * HOUR).toISOString(), note: null });
        if (res.status === 409) t += 30 * 60_000;
        else if (res.status >= 300) throw new Error(res.text);
        else {
          await refresh();
          g = games().find((x) => x.id === res.data.id);
        }
      }
      if (!g) break;
      await setCourt(g, 'booked');
      await orgIn(g);
      for (const n of names) await join(n, g);
      for (const n of names) await orgPays(n, g);
      await at(ms(g.endsAt) + 15 * 60_000);
      await w.org.ok('POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
      made++;
      t = Math.ceil((w.now + HOUR) / (15 * 60_000)) * 15 * 60_000;
    }
    summary.push(made === 2 ? 'Alex played 2 four-player games earlier this month (all paid, finalized): Spent = Money "Your cost so far"' : `Alex's games this month: ${made} of 2 fit before now`);
  }

  await at(N);
  // The nudge games are over: Finalize at the flat price (4, 3 and 2 played: $14 each, nobody paid).
  for (const g of nudgeGames) await w.org.ok('POST', `/api/admin/sessions/${g.id}/finalize`, { everyone: true });
  summary.push('Unpaid nudge: Vic owes $14 for 1 past game, Wren $28 for 2, Zoe $42 for 3 (signing up is blocked while Unpaid nudge is on)');

  // 7. A canceled game with a reason: Reese paid $14 first, so it comes back as credit; then Reese asks Alex to cash it out (pending).
  await setCourt(u4, 'booked');
  await join(SMALL_NO_NUMBER, u4);
  await orgPays(SMALL_NO_NUMBER, u4);
  await join('Parker', u4);
  await w.org.ok('POST', `/api/admin/sessions/${u4.id}/decision`, { decision: 'cancel', confirm: true, reason: 'Court closed' });
  await (await w.pick(SMALL_NO_NUMBER)).ok('POST', '/api/me/refund-request', { cents: 1400 });
  summary.push('canceled game "Court closed": Reese paid $14 and got it back as credit, then asked for a $14 cash out (Home card)');

  // 8. The next game: Booked, every payment state. Parker paid cash (I paid, confirmed), Vic and Christopher Vanderberg owe $14; Quinn
  //    tapped I paid and then dropped out (an unanswered claim on Home).
  await setCourt(u0, 'booked');
  await orgIn(u0);
  for (const n of ['Parker', 'Vic', SMALL_LONG]) await join(n, u0);
  await (await w.pick('Parker')).ok('POST', `/api/sessions/${u0.id}/paid`, { paid: true, cents: 1400 });
  await w.org.ok('POST', `/api/admin/sessions/${u0.id}/claim`, { playerId: w.ids.Parker, paid: true });
  await join('Quinn', u0);
  await (await w.pick('Quinn')).ok('POST', `/api/sessions/${u0.id}/paid`, { paid: true, cents: 1400 });
  await (await w.pick('Quinn')).ok('POST', `/api/sessions/${u0.id}/withdraw`, {});
  // Zip 32 (Players sheet redo): Reese said no to this game, so its Players sheet shows the grey "Reese declined" line and a chip to give the spot back.
  await (await w.pick(SMALL_NO_NUMBER)).ok('POST', `/api/sessions/${u0.id}/decline`, {});
  summary.push('game 1 (Booked): Alex in; Parker paid cash; Vic and Christopher Vanderberg owe $14; Quinn tapped I paid, then dropped (claim on Home); Reese declined (Players sheet: "Reese declined")');

  // 9. Court not booked (Zip 86 round 2: no court Waitlist any more), 3 in.
  for (const n of ['Vic', 'Wren', SMALL_LONG]) await join(n, u1);
  summary.push('game 2 (court not booked): Vic, Wren, Christopher Vanderberg in');

  // 10. Not booked, 3 of 4 in.
  for (const n of ['Parker', 'Wren', SMALL_LONG]) await join(n, u2);
  summary.push('game 3 (Not booked): "3 of 4 in" (Parker, Wren, Christopher Vanderberg)');

  // 11. Booked, 8 in (Alex and 7): Parker and Christopher Vanderberg paid, Vic tapped I paid (self-reported), the rest owe.
  await setCourt(u3, 'booked');
  await orgIn(u3);
  for (const n of ['Parker', 'Vic', 'Wren', 'Zoe', 'Quinn', SMALL_NO_NUMBER, SMALL_LONG]) await join(n, u3);
  for (const n of ['Parker', SMALL_LONG]) await orgPays(n, u3);
  await (await w.pick('Vic')).ok('POST', `/api/sessions/${u3.id}/paid`, { paid: true, cents: 1400 });
  summary.push('game 4 (Booked, 8 in): Parker and Christopher Vanderberg paid; Vic tapped I paid (self-reported); the rest owe $14');

  // 12. Late drops: a game 11 hours out (already inside its 12-hour cancel-by), Booked, 4 in, Christopher Vanderberg paid cash.
  const upcomingAt = async (hoursAhead: number, note: string | null) => {
    const g = await makeAt(Math.ceil((N + hoursAhead * HOUR) / (30 * 60_000)) * 30 * 60_000, 120, note);
    await setCourt(g, 'booked');
    return g;
  };
  const lg = await upcomingAt(11, 'Late-fee test');
  // (Not Vic, Wren or Zoe: a drop there is a fee, and their counts must stay 1, 2 and 3.)
  for (const n of ['Quinn', 'Rowan', 'Sage', SMALL_LONG]) await join(n, lg);
  await orgPays(SMALL_LONG, lg);
  summary.push('"Late-fee test" (11 hours out, inside its cancel-by): Quinn, Rowan, Sage, Christopher Vanderberg in; a drop leaves 3 and owes $14');

  // 13. Late-cancel fee split: 10 hours out, Booked, 6 in (Alex, Parker, Vic, Wren, Quinn, Christopher Vanderberg); Parker and Christopher
  //     Vanderberg paid. Cancel it and answer No: each owes $9, the two who paid get $5 back.
  const sg = await upcomingAt(10, 'Fee split test');
  await orgIn(sg);
  for (const n of ['Parker', 'Quinn', 'Rowan', 'Sage', SMALL_LONG]) await join(n, sg);
  for (const n of ['Parker', SMALL_LONG]) await orgPays(n, sg);
  summary.push('"Fee split test" (10 hours out): 6 in (Alex, Parker, Quinn, Rowan, Sage, Christopher Vanderberg), Parker and Christopher Vanderberg paid; Cancel session > No: $9 each');

  // 14. Money page: "Mixed payments" (Parker and Christopher Vanderberg paid; Vic with Venmo and Wren without owe), "All paid" (4 of 4).
  const mixed = await upcomingAt(20, 'Mixed payments');
  for (const n of ['Parker', SMALL_LONG, 'Vic', 'Wren']) await join(n, mixed);
  for (const n of ['Parker', SMALL_LONG]) await orgPays(n, mixed);
  const allPaid = await upcomingAt(44, 'All paid');
  for (const n of ['Parker', 'Vic', 'Quinn', SMALL_LONG]) await join(n, allPaid);
  for (const n of ['Parker', 'Vic', 'Quinn', SMALL_LONG]) await orgPays(n, allPaid);
  // Text all: Parker paid; Vic, Wren and Quinn owe with numbers; Reese owes with NO number (Text all skips Reese).
  const chase = await upcomingAt(68, 'Owes, one no number');
  for (const n of ['Parker', 'Vic', 'Wren', 'Quinn', SMALL_NO_NUMBER]) await join(n, chase);
  await orgPays('Parker', chase);
  summary.push('"Mixed payments", "All paid" and "Owes, one no number" (Reese has no number: Text all skips Reese)');

  // 15. A late-canceled game with the fee split ($11): 5 in (Alex, Parker paid; Quinn, Reese, Christopher Vanderberg owe $11, not $14).
  await w.org.ok('PUT', '/api/admin/late-fees', { on: true });
  await w.org.ok('PUT', '/api/admin/late-fee-split', { on: true });
  const split11 = await upcomingAt(11.5, 'Fee split $11');
  await orgIn(split11);
  // (Not Quinn: one more debt would hide Quinn's "You owe $3 more" card, which shows only for a single owed game.)
  for (const n of ['Parker', 'Rowan', SMALL_NO_NUMBER, SMALL_LONG]) await join(n, split11);
  await orgPays('Parker', split11);
  await w.org.ok('POST', `/api/admin/sessions/${split11.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: false });
  summary.push('"Fee split $11" (canceled late, fee kept): Rowan, Reese and Christopher Vanderberg owe $11; Parker paid $14 and got $3 back');

  // 16. A game TONIGHT and TOMORROW always exist (Tonight glow); 9 PM or later counts the next day as tonight.
  const pt = localParts(N, TZ);
  const dayShift = pt.hour >= 21 ? 1 : 0;
  const hasOpenGameOn = (date: string) => games().some((g) => !g.state.flags.canceled && ms(g.endsAt) > N && eastDate(ms(g.startsAt)) === date);
  const tonightStart = zonedTimeToUtc(pt.year, pt.month, pt.day + dayShift, 20, 15, TZ);
  const tonightDate = eastDate(tonightStart);
  if (!hasOpenGameOn(tonightDate)) {
    const start = Math.max(tonightStart, Math.ceil((N + 30 * 60_000) / 900_000) * 900_000);
    if (eastDate(start) === tonightDate) {
      const tg = await makeAt(start, 120, 'Tonight test');
      skinKeep.push(tg.id);
      tonightKeep.push(tg.id);
      await setCourt(tg, 'booked');
      for (const n of ['Parker', 'Rowan', SMALL_LONG]) await join(n, tg);
      summary.push('"Tonight test": Booked, 3 in (Parker, Rowan, Christopher Vanderberg)');
    }
  }
  const tomorrowStart = zonedTimeToUtc(pt.year, pt.month, pt.day + dayShift + 1, 18, 45, TZ);
  const tomorrowDate = eastDate(tomorrowStart);
  // (Zip 38: when another scene already has a game tomorrow, the calm profile keeps the first one for the player screens.)
  const tomorrowExisting = games().find((g) => !g.state.flags.canceled && ms(g.endsAt) > N && eastDate(ms(g.startsAt)) === tomorrowDate);
  if (tomorrowExisting) skinKeep.push(tomorrowExisting.id);
  if (!hasOpenGameOn(tomorrowDate)) {
    const tm = await makeAt(tomorrowStart, 120, 'Tomorrow test');
    skinKeep.push(tm.id);
    for (const n of ['Sage', SMALL_LONG]) await join(n, tm);
    summary.push('"Tomorrow test": not booked, 2 in (Sage, Christopher Vanderberg)');
  }

  // 17. Short games: one 1.5 hour game about 3 days out, Booked, 4 in: Parker paid $11; Vic, Wren and Quinn owe $11.
  await w.org.ok('PUT', '/api/admin/short-games-switch', { on: true });
  const shortGame = await makeAt(localAt(N + 3 * DAY, 19, 30), 90);
  await setCourt(shortGame, 'booked');
  for (const n of ['Parker', 'Vic', 'Wren', 'Quinn']) await join(n, shortGame);
  await orgPays('Parker', shortGame);
  summary.push('1.5 hour game (Booked, 4 in): Parker paid $11; Vic, Wren and Quinn owe $11');

  // 18. A "1 in" game (Vic). (No waitlist, no cap: the only rule since Zip 113.)
  const one = await makeAt(localAt(N + 2 * DAY, 18), 120);
  await setCourt(one, 'booked');
  await join('Vic', one);
  summary.push('"1 in" game (Booked, Vic). (No 12-in game on the small preview: there are only 10 names.)');

  // 19. Alert cards: a moved game (7:00 to 7:30 PM after Parker, Quinn and Christopher Vanderberg were in), a credit adjustment, two
  //     regulars with a Want in card, and a late drop someone took.
  const moved = await makeAt(localAt(N + 5 * DAY, 19), 120);
  await setCourt(moved, 'booked');
  for (const n of ['Parker', 'Quinn', SMALL_LONG]) await join(n, moved);
  const movedTo = ms(moved.startsAt) + 30 * 60_000;
  await w.org.ok('PUT', `/api/admin/sessions/${moved.id}/time`, { startsAt: new Date(movedTo).toISOString(), endsAt: new Date(movedTo + 2 * HOUR).toISOString() });
  summary.push('moved game (7:00 to 7:30 PM): Parker, Quinn and Christopher Vanderberg see Still in / Can\'t make it');
  const taken = await makeLate(Math.ceil((N + 9 * HOUR) / (30 * 60_000)) * 30 * 60_000);
  await setCourt(taken, 'booked');
  for (const n of [SMALL_NO_NUMBER, 'Parker', 'Quinn', 'Vic']) await join(n, taken);
  await (await w.pick(SMALL_NO_NUMBER)).ok('POST', `/api/sessions/${taken.id}/withdraw`, {});
  await join(SMALL_LONG, taken);
  summary.push('late drop taken: Reese dropped after 10 PM the night before, Christopher Vanderberg took the spot: Reese sees "You no longer owe $14"');

  // 20. Game day card (Zip 14): two extra games tonight, "Court 3" (Parker paid; Vic, Wren, Quinn owe) and "Court TBD".
  {
    const takenStarts = new Set(games().map((g) => ms(g.startsAt)));
    const slots = [[17, 0], [21, 30], [19, 30], [20, 45], [21, 45], [15, 0], [12, 0], [10, 0]].map(([h, m]) => zonedTimeToUtc(pt.year, pt.month, pt.day + dayShift, h, m, TZ));
    const free = slots.filter((t) => t > N + 30 * 60_000 && eastDate(t) === tonightDate && !takenStarts.has(t)).slice(0, 2).sort((a, b) => a - b);
    if (free.length >= 2) {
      for (const [i, start] of free.entries()) {
        const res = await w.org.ok('POST', '/api/admin/sessions', { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 2 * HOUR).toISOString(), note: null, ...(i === 0 ? { court: 3 } : {}) });
        await refresh();
        const g = games().find((x) => x.id === res.id);
        skinKeep.push(g.id);
        tonightKeep.push(g.id);
        await setCourt(g, 'booked');
        // (Not Vic, Wren or Quinn: tonight's money joins the owe card at once, and would change their cards.)
        for (const n of i === 0 ? ['Parker', 'Rowan', 'Sage', SMALL_LONG] : ['Parker', 'Rowan', SMALL_LONG]) await join(n, g);
        if (i === 0) await orgPays('Parker', g);
      }
      await refresh();
      summary.push('game day: two extra games tonight, Court 3 (Parker paid; Rowan, Sage, Christopher Vanderberg owe) and Court TBD (Parker, Rowan, Christopher Vanderberg)');
    } else summary.push('game day: no room for two more games tonight (seeded late); the card shows on the tonight game only');
  }

  // 21. Second Chance (Zip 15): game day D, the next Tue or Thu whose only game is the empty regular one (else the first day with no game).
  {
    const onDay = (t: number) => games().filter((g) => eastDate(ms(g.startsAt)) === eastDate(t));
    let dKey: { y: number; m: number; d: number } | null = null;
    let regular: any = null;
    for (let i = 1; i <= 42 && !dKey; i++) {
      const t = N + i * DAY;
      const q = localParts(t, TZ);
      const wd = new Date(Date.UTC(q.year, q.month - 1, q.day, 12)).getUTCDay();
      const day = onDay(t);
      if ((wd === 2 || wd === 4) && day.length === 1 && !holidayFor(day[0].startsAt, TZ) && !day[0].extra && !day[0].state.flags.canceled && day[0].roster.length === 0) {
        dKey = { y: q.year, m: q.month, d: q.day };
        regular = day[0];
      }
    }
    for (let i = 1; i <= 21 && !dKey; i++) {
      const q = localParts(N + i * DAY, TZ);
      if (onDay(N + i * DAY).length === 0) dKey = { y: q.year, m: q.month, d: q.day };
    }
    if (!dKey) throw new Error('no free day for the Second Chance game day');
    const D = dKey;
    const atD = (h: number, m: number, dayOffset = 0) => zonedTimeToUtc(D.y, D.m, D.d + dayOffset, h, m, TZ);
    const make = async (h: number, m: number) => {
      for (const shift of [0, -30, 30, -60, 60, -90, 90]) {
        const start = atD(h, m) + shift * 60_000;
        const res = await w.org.call('POST', '/api/admin/sessions', { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 2 * HOUR).toISOString(), note: null });
        if (res.status === 409) continue;
        if (res.status >= 300) throw new Error(`POST /api/admin/sessions -> ${res.status} ${res.text.slice(0, 300)}`);
        await refresh();
        return games().find((x) => x.id === res.data.id);
      }
      throw new Error('no free time on game day');
    };
    const chance = regular ?? (await make(19, 30));
    await orgIn(chance);
    for (const n of ['Parker', 'Wren']) await join(n, chance);
    await orgPays('Parker', chance);
    await w.org.ok('POST', `/api/admin/sessions/${chance.id}/decision`, { decision: 'cancel', confirm: true });
    const two = await make(17, 15);
    await orgIn(two);
    await join('Quinn', two);
    await w.org.ok('POST', `/api/admin/sessions/${two.id}/decision`, { decision: 'cancel', confirm: true });
    // Zip 35: a Second Chance game near closing time (8:00 PM to 10:00 PM, the last start that fits the venue hours): Alex, Rowan and Sage in, nobody
    // paid (no money moves), canceled the night before. With Booking hours on, its Reopen picker stops at 8:00 PM (nothing after it fits).
    const late = await make(20, 0);
    keep.push(late.id);
    lateMove = { id: late.id, startsAt: new Date(atD(20, 0)).toISOString(), endsAt: new Date(atD(22, 0)).toISOString() };
    await orgIn(late);
    for (const n of ['Rowan', 'Sage']) await join(n, late);
    await w.org.ok('POST', `/api/admin/sessions/${late.id}/decision`, { decision: 'cancel', confirm: true });
    w.db.raw.prepare('UPDATE sessions SET canceled_at = ? WHERE id IN (?, ?, ?)').run(new Date(atD(21, 0, -1)).toISOString(), chance.id, two.id, late.id);
    const same = await make(20, 15);
    for (const n of [SMALL_LONG, 'Vic', SMALL_NO_NUMBER]) await join(n, same);
    await orgPays(SMALL_LONG, same);
    w.db.raw.prepare('UPDATE sessions SET created_at = ? WHERE id = ?').run(new Date(atD(10, 0)).toISOString(), same.id);
    await refresh();
    summary.push(`Second Chance game day ${D.y}-${String(D.m).padStart(2, '0')}-${String(D.d).padStart(2, '0')}: canceled the night before with 3 in (Alex, Parker paid then credit, Wren); one with 2 in (Alex, Quinn): no card; a same-day game (Christopher Vanderberg paid; Vic and Reese owe); Zip 35: a third Second Chance game at 8:00 PM near closing time (Alex, Rowan, Sage in, nobody paid)`);
  }

  // 22. After-game cards (Zip 16), part 2: finalize the three morning games now. Game 1: 6 played, $9, $5 back. Game 2: 5 played, $11,
  //     $3 back (Rowan and Sage: one card, $8). Game 3: finalized with 5 played ($11), Quinn pays $11, then Reopen and a redo with 4
  //     played ($14): Quinn owes $3 more; Reese did not play: $14 back as credit.
  await w.org.ok('POST', `/api/admin/sessions/${ag1.id}/finalize`, { everyone: true });
  await w.org.ok('POST', `/api/admin/sessions/${ag2.id}/finalize`, { everyone: true });
  await w.org.ok('POST', `/api/admin/sessions/${ag3.id}/finalize`, { everyone: true });
  await w.org.ok('POST', `/api/admin/sessions/${ag3.id}/payment`, { playerId: w.ids.Quinn, paid: true });
  await w.org.ok('POST', `/api/admin/sessions/${ag3.id}/reopen`, {});
  await w.org.ok('POST', `/api/admin/sessions/${ag3.id}/finalize`, { played: [w.ids[SMALL_ORGANIZER], w.ids.Quinn, w.ids.Sage, w.ids[SMALL_LONG]] });
  summary.push('After-game cards: Parker $5 back; Rowan and Sage $8 back from two games; Quinn owes $3 more after a redo');

  // 23. Last, so nothing above spends it: Sage gets a +$5 hand credit adjustment. (Zip 53: the "needs people" card is the same for every
  //     player who is not in the game, so there is no per-player card setup here any more.)
  await w.org.ok('PUT', '/api/admin/adjust-credit-switch', { on: true });
  const sagePot = (await (await w.pick('Sage')).ok('GET', '/api/group')).credit.balanceCents as number;
  await w.org.ok('POST', `/api/admin/players/${w.ids.Sage}/credit-adjust`, { direction: 'add', cents: 500, seen: sagePot, reason: 'Thanks for bringing balls' });
  summary.push(`Sage: credit adjusted +$5 ("Thanks for bringing balls", ${(sagePot + 500) / 100} dollars now)`);

  // 24. Zip 42 "Guest spot": Rowan brings a guest, Sam (a guest is no player record: only a first name on Rowan's own seat). Two games, the
  //     same four people (Rowan + Sam, Parker, Christopher Vanderberg), booked:
  //     "Guest test", the next day at 7:30 PM: Rowan owes $28 (his cancel-by is 7:30 AM that day: after it, Drop out says "you still owe $28").
  //     "Guest paid", about three days out at 7:00 PM: Rowan paid $28 (Remove guest gives $14 back as credit; Drop out says both spots open up).
  {
    await w.org.ok('PUT', '/api/admin/guest-spot-switch', { on: true });
    const guestA = await makeAt(localAt(N + DAY, 19, 30), 120, 'Guest test');
    const guestB = await makeAt(localAt(N + 3 * DAY, 19), 120, 'Guest paid');
    for (const gg of [guestA, guestB]) {
      await setCourt(gg, 'booked');
      for (const n of ['Rowan', 'Parker', SMALL_LONG]) await join(n, gg);
      await w.org.ok('POST', `/api/admin/sessions/${gg.id}/guest`, { playerId: w.ids.Rowan, name: 'Sam' });
    }
    await orgPays('Rowan', guestB);
    // Round 2 (Alex's picture): Parker brings Billy on "Guest test" too. Parker's own $14 is paid, so Parker reads "Paid $14" and Billy
    // "Parker owes $14".
    await w.org.ok('POST', `/api/admin/sessions/${guestA.id}/guest`, { playerId: w.ids.Parker, name: 'Billy' });
    // (The calm profile drops credit entries, so his $14 is recorded as cash: the credit goes back to his pot, then his own share is marked paid.)
    await w.org.ok('POST', `/api/admin/sessions/${guestA.id}/payment`, { playerId: w.ids.Parker, paid: false });
    await w.org.ok('POST', `/api/admin/sessions/${guestA.id}/guest/share`, { playerId: w.ids.Parker, who: 'host', paid: true });
    // Round 3 (Alex): three late drop-out scenes, each Rowan + Sam (guest), the next day at 5:30, 6:00 and 6:30 PM, 2 hours each (inside the
    // venue's booking hours on any day; like "Guest test", the late window, 12 hours before the start, opens that morning). Drop out on each says a different thing (late fees on for that phone):
    //   "Late: 4 seats"   Rowan + Sam, Parker, Christopher Vanderberg (4): both drop, 2 left, "you still owe $28";
    //   "Late: host 4th"  Parker, Christopher Vanderberg, Reese, then Rowan + Sam (5): 3 left, "you still owe $14";
    //   "Late: host 5th"  Parker, Christopher Vanderberg, Reese, Sage, then Rowan + Sam (6): 4 left, "You don't owe anything".
    const half = 30 * 60_000;
    const lateAt = localAt(N + DAY, 17, 30);
    const lateScenes: { note: string; first: string[]; after: string[] }[] = [
      { note: 'Late: 4 seats', first: [], after: ['Parker', SMALL_LONG] },
      { note: 'Late: host 4th', first: ['Parker', SMALL_LONG, 'Reese'], after: [] },
      { note: 'Late: host 5th', first: ['Parker', SMALL_LONG, 'Reese', 'Sage'], after: [] },
    ];
    const lateIds: string[] = [];
    for (const [i, sc] of lateScenes.entries()) {
      const lg = await makeAt(lateAt + i * half, 120, sc.note);
      await setCourt(lg, 'booked');
      for (const n of [...sc.first, 'Rowan', ...sc.after]) await join(n, lg);
      await w.org.ok('POST', `/api/admin/sessions/${lg.id}/guest`, { playerId: w.ids.Rowan, name: 'Sam' });
      lateIds.push(lg.id);
    }
    keep.length = 0;
    keep.push(guestA.id, guestB.id, ...lateIds);
    lateMove = undefined;
    await refresh();
    summary.push('Zip 42 Guest spot: "Guest test" (next day 7:30 PM) and "Guest paid" (3 days out, 7:00 PM), each Rowan + Sam (guest), Parker, Christopher Vanderberg; "Guest test" also Parker + Billy (guest), 5 in; Rowan owes $28 on the first and paid $28 on the second; round 3: "Late: 4 seats", "Late: host 4th", "Late: host 5th" (next day 5:30, 6:00, 6:30 PM, Rowan + Sam in each: Drop out owes $28, $14, nothing)');
  }

  // 25. Zip 49 (money fixes): Alex's three taps. The late games start about 9 and 9.5 hours after the seed (a little later or earlier when that time is taken), so
  //     their late window (from 10 PM the night before) is open from the seed until they start; a later test needs a fresh seed. Rowan + Sam (guest) in each, Rowan tapped I paid $28
  //     (not confirmed yet: that is the case the fix is about).
  //     "Late, 1 short": Parker, Christopher Vanderberg, Reese, then Rowan + Sam (5): Drop out says $14; confirm the I paid: $14 back.
  //     "Late, 2 short": Rowan + Sam, Parker, Christopher Vanderberg (4): Drop out says $28; Sage taps I'm in (takes Sam's spot); confirm: $14 back.
  //     "Text all": the day after at 7:00 PM, Rowan + Sam owe $28, Parker owes $14, Christopher Vanderberg paid: Text all asks for $14.
  if (opts.zip49) {
    const step = 30 * 60_000;
    const lateStart = Math.floor((N + 9.5 * HOUR) / step) * step;
    const one = await makeLate(lateStart - step, 120, 'Late, 1 short');
    const two = await makeLate(lateStart, 120, 'Late, 2 short');
    const text = await makeAt(localAt(N + DAY, 19), 120, 'Text all');
    for (const [gg, first, after] of [
      [one, ['Parker', SMALL_LONG, 'Reese'], []],
      [two, [], ['Parker', SMALL_LONG]],
      [text, [], ['Parker', SMALL_LONG]],
    ] as const) {
      await setCourt(gg, 'booked');
      for (const n of [...first, 'Rowan', ...after]) await join(n, gg);
      await w.org.ok('POST', `/api/admin/sessions/${gg.id}/guest`, { playerId: w.ids.Rowan, name: 'Sam' });
    }
    for (const gg of [one, two]) await (await w.pick('Rowan')).ok('POST', `/api/sessions/${gg.id}/paid`, { paid: true });
    await orgPays(SMALL_LONG, text);
    keep.length = 0;
    keep.push(one.id, two.id, text.id);
    lateMove = undefined;
    await refresh();
    summary.push('Zip 49 money fixes: "Late, 1 short" and "Late, 2 short" (start about 9 and 9.5 hours after the seed; Rowan + Sam in each, Rowan tapped I paid $28, not confirmed) and "Text all" (the day after, 7:00 PM: Rowan + Sam owe $28, Parker owes $14, Christopher Vanderberg paid)');
  }

  // 26. Zip 51 (the last money edge cases): Alex's taps. Two games at 7:00 and 8:00 PM (today when seeded before noon, else tomorrow), so their
  //     late window (12 hours before the start) is open from 7:00 and 8:00 AM until they start; a test after that needs a fresh seed.
  //     "Drop test" (F-16): Parker (paid $14), Quinn, Sage, Christopher Vanderberg (4 in): Parker's Drop out says "you still owe $14". With that
  //     dialog open, Rowan taps I'm in on another phone (5 in); Parker's Drop out then shows "This just changed." and "$14 comes back as credit".
  //     "Back in test" (F-15): Rowan, Reese, Sage, Christopher Vanderberg (4 in). Reese drops out late (owes $14); Alex puts Reese back In from
  //     the Players sheet: Reese's seat reads "$14 due" like any seat and keeps no late-drop mark (after a move to another day, a normal drop
  //     is not tagged "Late drop").
  if (opts.zip51) {
    const base = localParts(N, TZ).hour < 12 ? N : N + DAY;
    const drop = await makeAt(localAt(base, 19), 120, 'Drop test');
    const back = await makeAt(localAt(base, 20), 120, 'Back in test');
    for (const [gg, names] of [
      [drop, ['Parker', 'Quinn', 'Sage', SMALL_LONG]],
      [back, ['Rowan', 'Reese', 'Sage', SMALL_LONG]],
    ] as const) {
      await setCourt(gg, 'booked');
      for (const n of names) await join(n, gg);
    }
    await orgPays('Parker', drop);
    // 27. Zip 51b, Money change note (ON in the preview: BUILDING_ON): "Note test" at 7:30 PM the same day as the two above (its late window opens
    //     at 7:30 AM). Parker, Quinn, Sage, Christopher Vanderberg in. When the seed runs inside that window, Parker has already dropped out late
    //     (owes $14); otherwise Parker taps Drop out first. When Rowan then takes the spot (I'm in, or Add on the organizer's Players sheet),
    //     Parker's screen opens on the amber note "Rowan took your spot. Your $14 is cleared." with Got it.
    const note = await makeAt(localAt(base, 19, 30), 120, 'Note test');
    await setCourt(note, 'booked');
    for (const n of ['Parker', 'Quinn', 'Sage', SMALL_LONG]) await join(n, note);
    if (N >= Date.parse(note.startsAt) - 12 * HOUR) await (await w.pick('Parker')).ok('POST', `/api/sessions/${note.id}/withdraw`, {});
    keep.length = 0;
    keep.push(drop.id, back.id, note.id);
    lateMove = undefined;
    await refresh();
    summary.push('Zip 51b Money change note (on): "Note test" (7:30 PM, the same day): Parker, Quinn, Sage, Christopher Vanderberg in (Parker already dropped out late, owing $14, when the seed ran after 7:30 AM that day); Rowan taking the spot shows Parker the amber note');
    summary.push('Zip 51 edge cases: "Drop test" (7:00 PM: Parker paid $14, Quinn, Sage, Christopher Vanderberg) and "Back in test" (8:00 PM: Rowan, Reese, Sage, Christopher Vanderberg), today when seeded before noon, else tomorrow; their late windows open at 7:00 and 8:00 AM');
  }

  // 28. Zip 55, Tournaments piece 1 (ON in the preview: BUILDING_ON). The calm profile keeps no zip's games: Home opens on the tournament alone.
  //     A fresh "Winter Classic" right after Create: Only me, nobody on the list yet, Tue to Fri of next month and two weeks after offered,
  //     8 players, 2 courts, 2 hours, 7:30 PM, $16 ticket, $14 credit. Alex's own phone (signed in) shows the "Only you can see this" strip and
  //     the card; players see nothing. The Tournament test page (preview builds only) moves it to "Sign-up open" or "Date picked".
  if (opts.zip55) {
    await w.org.ok('PUT', '/api/admin/tournaments-switch', { on: true });
    // Zip 60: Create now starts on "Let players vote"; the older profiles (zip55, zip56) keep the Locked doubles tournament they were built for.
    if (!opts.zip60) await w.org.ok('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: testDates(todayKey(N)), size: 8, courts: 2, minutes: 120, start: 1170, ticketCents: 1600, creditCents: 1400, visibility: 'me', format: 'doubles' });
    keep.length = 0;
    venueKeep.length = 0;
    lateMove = undefined;
    summary.push(
      opts.zip60
        ? 'Zip 60 (🎾60.formatvote), Tournaments on: NO tournament open, so Create tournament (Settings > Schedule) starts on "Let players vote"; no other zip\'s games or cards. The Tournament test page has Format vote open, Date locked with a clear majority and Date locked with a tie'
        : 'Zip 55 Tournaments (on): "Winter Classic" just created, Only me, nobody on the list; no other zip\'s games or cards (the Tournament test page sets the stages)',
    );
  }

  // 29. Zip 56, Tournaments piece 2 (tickets; ON in the preview: BUILDING_ON). The calm preview opens on the Date picked stage (Everyone, 8 on the
  //     list, Sage set to 3.4, the third Thursday of next month picked), made by the Tournament test page's own server half: picking the date
  //     opened tickets (Alex), so organizer Home shows picture 29's card with Tickets and the Plan line, and nobody has paid. Every other ticket
  //     stage is one tap away on the Tournament test page.
  if (opts.zip56 && !opts.zip60) {
    if (!opts.zip55) throw new Error('zip56 builds on the zip55 profile');
    w.env.PREVIEW_CALM = 'on';
    try {
      await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'date_picked' });
    } finally {
      delete w.env.PREVIEW_CALM;
    }
    summary.push('Zip 56 Tournaments piece 2 (on): "Winter Classic" with the date picked for Everyone, so tickets are open (8 on the list, the third Thursday of next month, nobody paid); the Tournament test page has Tickets open (6 paid), All locked in, 7 locked in after Pay by, Canceled and Rescheduled');
  }

  // 30. Zip 63 (🎾63.tickets): the calm preview opens on the Tournament test page's "Countdown: 2 days left" stage: Winter Classic, Everyone,
  //     tickets open, 6 locked in (gold), Vic, Zoe and Reese on the list and unpaid, Pay by 7:00 PM two days after the seed. Vic's Home: the amber
  //     countdown and the card with 9 balls (6 gold); organizer Home: Remind all unpaid (3 unpaid). Every other moment is one tap away.
  if (opts.zip63) {
    if (!opts.zip60) throw new Error('zip63 builds on the zip60 profile');
    w.env.PREVIEW_CALM = 'on';
    try {
      // Zip 57 (🎾57.tourney3): the calm start is game night with no teams yet (The Cold Open, Locked doubles, 8 locked in, tonight, started 10
      // minutes before the seed): organizer Home says "8 locked in. Draft the teams." (Zip 64's start is one tap away on the Tournament test page.)
      // Zip 61 (🎾61.americano): the calm start is the Americano night at Round 3 (rounds 1 and 2 in, the other court's score waiting): View as
      // Vic, Enter score. Zip 57's game night is one tap away on the Tournament test page.
      // Zip 58 (🎾58.tourney4): the calm start is a three-way tie for the final (Kitchen Crew 3-0, the others 1-2 in a circle): organizer Home
      // shows the wheel; one tap spins it. The other stages (Final, End tournament, Tournament ended, History) are one tap away.
      // Zip 70 (🎾70.time): the calm start is The Cold Open as it is on live (Locked doubles, $18, credits $0, 2 courts, 7:30 to 10:00 PM, a
      // Tuesday a week or more out): 6 locked in of 8, Vic and Zoe unpaid. Organizer Home: open the card, tap Time or Plan. Zip 58's tie is one tap away.
      // Zip 71 (🎾71.teams): the calm start was game night, Game 1 being played, no answers yet (zip71_taps).
      // Zip 72 (🎾72.scores): the calm start is the same night (zip72_scores): View as Vic, Enter score (the team names, Submit score); then
      // Parker sees Lost 7–11 and −4 pts; organizer Home: Fix any game with two numbers. The circle settled by points is one tap away.
      // Zip 74 (🎾74.polish): the calm start is that night with games to 9 from Round 2 (zip74_short): View as Vic: the amber alert, the
      // Play to 9 pills. The Final alert, Edit name and the back out sheet are one tap away on the Tournament test page.
      // Zip 76 (🎾76.money fixes): the calm start was The Cold Open ENDED tonight (ended): Money > Totals has the "The Cold Open tournament" row
      // (tap: Tickets, Courts, Prizes); the champions hold $14 award credit. One tap away now (Tournament test > Tournament ended).
      // Zip 77 (🎾77.reveal): the calm start is the Americano night with every game in (zip77_allin): View as Vic: "Final standings coming
      // soon"; organizer Home: Reveal standings. The last round with hidden standings, the reveal running and revealed are one tap away.
      // Zip 78 (🎾78.one look): the calm start is The Cold Open with tickets open (zip70_start: 6 locked in of 8, Vic and Zoe unpaid): View as
      // Vic: the ticket with its green Lock in, the game cards in the one body font; organizer Home: the tournament card (no chevron, 44 px rows),
      // the game card with the one segmented look. Zip 77's night is one tap away (Tournament test).
      // Zip 79 (🎾79.results skills): the calm start is the Americano night just after the reveal (zip79_night): View as Vic: the final board
      // once (X), then the one results row with Your rounds; tap Standings. The day after, gone, Locked doubles, Skills history and the
      // sign-up with a previous rating are one tap away.
      // Zip 80 (🎾80.leftovers): the calm start is The Cold Open with tickets open on Tue Dec 1 (zip70_start), which has a regular Tuesday game
      // too: organizer Home shows "Tue Dec 1 has a regular game and The Cold Open." (Cancel game opens the usual cancel sheet; X hides it on
      // this phone). Americano for 9 (am_switched) and Zip 79's night are one tap away (Tournament test).
      // Zip 82 (🎾82.night admin): the calm start is the Americano night at Round 3 (am_round3): organizer Home: Round 3 · Scores with All rounds
      // (the scoreboard, "Needs a score · 2") and Standings ("After Round 2. Only you see this until the reveal."). Last round in (the End card's
      // standings, Edit awards' suggestion), Final done (Locked doubles), the tie game and History (Vic's 2 medals) are one tap away.
      // Zip 83 (🎾83.champions): the calm start is History with tournaments (history): The Cold Open ended tonight (Net Ninjas, Vic + Wren),
      // with Summer Slam (Vic) and Spring Fling (Parker) before it. The gold cup sits left of light/dark on organizer Home and every player's
      // Home; a tap opens Champions. "Champions: none" (zip83_none, no cup) and every Zip 82 stage are one tap away (Tournament test).
      await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'history' });
    } finally {
      delete w.env.PREVIEW_CALM;
    }
    summary.push('Zip 83 (on, the calm start, history): The Cold Open ended tonight (Vic + Wren, Net Ninjas), plus Summer Slam (Vic) and Spring Fling (Parker). The gold cup left of light/dark on organizer Home and on every player Home (View as Parker): tap it for Champions (Reigning champs, Past champions). Tournament test > Champions: none: no cup');
    summary.push('Zip 82 (one tap away, am_round3): "The Cold Open", Americano, tonight at Round 3. Organizer Home: All rounds (the scoreboard, Needs a score · 2 | All, Enter score / Fix) and Standings (only you see it). Tournament test: Americano: last round in (the End card standings, Edit awards: Suggested and Use these), Final done (Locked doubles), Tie game on (All games), History (View as Parker, tap a medal)');
    summary.push('Zip 80 (one tap away, zip70_start): "The Cold Open", tickets open, Tue Dec 1, and the regular Tue Dec 1 game. Organizer Home: "Tue Dec 1 has a regular game and The Cold Open." with Cancel game (the cancel sheet) and X. Tournament test > Americano: switched from Locked doubles (9 locked in): View as Vic, Your rounds (nobody sits 2 rounds in a row). /setup says Already set up');
    summary.push('Zip 79 (one tap away, zip79_night): "The Cold Open", Americano, tonight, revealed 30 minutes ago. View as Vic: the final board once (X), then the one row (The Cold Open, Standings) with Your rounds; tap Standings. Tournament test: the day after, two days after, both styles, Skills history (History > Skills) and Sign-up with a previous rating (View as Vic, Sign up, pick 3.4, Next: the level up)');
    summary.push('Zip 78 (one tap away, zip70_start): "The Cold Open", tickets open, 6 locked in of 8 (Vic and Zoe unpaid). View as Vic: the ticket (Lock in is green), the game cards in the one body font. Organizer Home: the tournament card opens on a tap (no chevron), every row 44 px. The 12 players groups (Dink group, Drive group) are one tap away (Tournament test > Pools look)');
    summary.push('Zip 77 (one tap away, zip77_allin): "The Cold Open", Americano, tonight, every game in (Vic first). View as Vic: no kicker, a thin divider, "Final standings coming soon" with three bouncing balls, no Standings card. Organizer Home: Edit awards and Reveal standings (the board plays on every phone). One tap away: the last round (standings hidden), the reveal running, revealed');
    summary.push('Zip 76 (one tap away, Tournament test > Tournament ended): "The Cold Open" ended tonight ($14 to each champion). Money > Totals: the "The Cold Open tournament" row (tap: Tickets, Courts, Prizes), Running total: Tournaments 1. View as a champion: I\'m in (credit used), then Drop out: "$14 comes back as credit."');
    summary.push('Zip 74 (one tap away, zip74_short): "The Cold Open", tonight, Game 1 in, games to 9 from Round 2. View as Vic: "Starting Round 2, all games go to 9 points." at the top, Play to 9 points on the Up next card, Play to 9 on Games 2 and 3. One tap away: Final (Vic: You’re in the Final!), Teams published (Edit name), Time and Plan / Late drop (Parker: Drop out)');
    summary.push('Zip 72 (one tap away): "The Cold Open", Locked doubles, tonight, Game 1 on both courts, no scores yet. View as Vic: Enter score, Submit score; then Parker: Lost 7–11, −4 pts. Organizer Home: Fix Game 1 · Court 1 with two numbers. The Tournament test page has the three-way circle settled by points, First score counts: Americano and Projected teams');
    summary.push('Zip 70 (one tap away): "The Cold Open" as on live, Locked doubles, $18, credits $0, Tue 7:30 to 10 PM on 2 courts, 6 locked in of 8 (Vic and Zoe unpaid), Reese on the list without the date. Organizer Home: the card with Time and Plan (You make if it fills +$6). The Tournament test page has the loss, the moved time, the late drop and Finalize for 9');
    summary.push('Zip 58 (one tap away): "The Cold Open", Locked doubles, the four teams, tonight, every pool game in: Kitchen Crew 3-0, Net Ninjas, Third Shot Gang and Dill With It tied 1-2 in a circle (the wheel on organizer Home). The Tournament test page has Final, Final done, Tournament ended, History and Americano: last round in');
    summary.push('Zip 61 Americano (one tap away): "The Cold Open", Americano, all 10 names locked in, tonight at Round 3 (rounds 1 and 2 in, every score in the moment it was entered), courts 1 and 2; View as Vic: Enter score. The Tournament test page has every Americano stage and zip 57\'s');
    summary.push('Zip 57 game day (one tap away): "The Cold Open", Locked doubles, 8 locked in (Net Ninjas Vic and Wren, Dill With It Sage and Christopher, Kitchen Crew Rowan and Zoe, Third Shot Gang Parker and Quinn), tonight, started 10 minutes before the seed, courts 1 and 2; organizer Home: Draft teams. The Tournament test page puts it back to tonight (Game night, no teams yet) or any other stage');
  }

  // 31. Zip 133 (🎾133.guest): the calm preview also has the Tournament test page's "133: organizer guest" stage (server/zip133Test.ts): tomorrow's
  //     game with Alex and four paid (Players > Alex's three dots > Add a guest), and two games that ended today, Alex + Sam and no guest, each
  //     ready to Finalize ($9 and $11 each). Only the real preview seed asks for it (scripts/seed-preview.ts), so other zips' worlds are as before.
  if (opts.zip133) {
    w.env.PREVIEW_CALM = 'on';
    try {
      await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip133_org_guest' });
    } finally {
      delete w.env.PREVIEW_CALM;
    }
    keep.push(...Object.values(ZIP133_IDS));
    summary.unshift('Zip 133 (start here): tomorrow 5 PM, Alex + Parker, Rowan, Sage, Wren paid: Players > Alex’s three dots > Add a guest. Two games that ended today (Alex + Sam, and no guest) wait for Finalize on Home: $9 and $11 each');
  }


  // 32. Zip 140 (🎾140.home-polish): look-only. Player Home (view as Parker) with the games the two fixes need, no alert cards:
  //     tonight's games (Court and Directions buttons), THIS WEEK cards with 1 name, 4 names and a long name, a game label "Stuck on waitlist"
  //     on a THIS WEEK card (1 name), a NEXT WEEK card and a LATER card, and the organizer's other labels ("Court 3" style) as plain outlined pills.
  if (opts.zip140) {
    const dayAt = (days: number, h: number, m = 0) => localAt(N + days * DAY, h, m);
    const mk = async (days: number, h: number, note: string | null, names: string[]) => {
      const g = await makeAt(dayAt(days, h), 120, note);
      await setCourt(g, 'booked');
      for (const n of names) await join(n, g);
      return g;
    };
    const ids: string[] = [];
    // Dated by Eastern weekday so the tiers are right on the day the seed runs: THIS WEEK is Monday to Sunday of the seed day.
    const q0 = localParts(N, TZ);
    const wd = (new Date(Date.UTC(q0.year, q0.month - 1, q0.day)).getUTCDay() + 6) % 7; // Monday = 0
    const toThisWeek = (d: number) => Math.min(d, 6 - wd); // never past this Sunday
    ids.push((await mk(Math.max(1, toThisWeek(2)), 18, 'Stuck on waitlist', ['Parker'])).id);
    ids.push((await mk(Math.max(1, toThisWeek(2)), 20, null, ['Parker', 'Rowan', 'Sage', 'Quinn'])).id);
    ids.push((await mk(Math.max(1, toThisWeek(3)), 19, null, ['Parker', SMALL_LONG, 'Rowan'])).id);
    ids.push((await mk(7 - wd + 2, 19, 'Stuck on waitlist', ['Parker', 'Rowan', 'Sage', 'Quinn'])).id);
    ids.push((await mk(7 - wd + 3, 18, 'Court 3', ['Rowan'])).id);
    ids.push((await mk(14 - wd + 2, 19, 'Stuck on waitlist', ['Rowan', 'Sage'])).id);
    keep.length = 0;
    keep.push(...ids);
    keep.push(...tonightKeep);
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 140 (view as Parker): Home shows tonight (Court and Directions), THIS WEEK cards with 1 name, 4 names and a long name, NEXT WEEK and LATER cards; three games carry the label "Stuck on waitlist" (outlined gray pill), one "Court 3"');
  }

  // 33. Zip 141 (🎾141.needs-count): the Tournament test page's "Both counts" stage (server/zip141Test.ts). Auto-in on, Alex in every
  //     upcoming game; the next Saturday 12 PM has ONLY Alex (the banner game when viewed as Vic: "needs 3 more", one ball), every game
  //     before it has 4 in; and "The Americano Classic" open for sign-up with nobody signed up (five dashed circles on Sign up, step 1).
  if (opts.zip141) {
    w.env.PREVIEW_CALM = 'on';
    let satAt = '';
    try {
      const r = (await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip141_start' })) as { saturdayAt?: string };
      satAt = String(r.saturdayAt ?? '');
    } finally {
      delete w.env.PREVIEW_CALM;
    }
    if (!satAt) throw new Error('zip141_start did not make the Saturday game');
    // Only Saturday is kept (Zip 140's look-only games and tonight's late games go: with Alex auto-in they raise "venue closes" cards and
    // would bury the banner). The stage runs once more after the calm cleanup (below) for the regular games.
    keep.length = 0;
    keep.push(ZIP141_SAT);
    for (let i = summary.length - 1; i >= 0; i--) if (summary[i].startsWith('Zip 140 ')) summary.splice(i, 1);
    await refresh();
    summary.unshift(`Zip 141 (start here): View as Vic, the top banner is "Sat 12 PM needs 3 more" with one ball (Alex in); every game before Saturday has 4 in. "${ZIP141_TOURNAMENT}" is open with nobody signed up: Sign up, step 1 shows five empty dashed circles`);
  }

  await refresh();
  const names = (dash.players as { name: string }[]).map((p) => p.name).sort();
  if (names.join('|') !== [...SMALL_NAMES].sort().join('|')) throw new Error(`the small preview must have exactly the fixed names, has: ${names.join(', ')}`);
  // 32b. Zip 145 (🎾145.tmrw): the calm preview keeps ONE game tonight and ONE game tomorrow, Vic in both (View as Vic: the TONIGHT tile next to the
  //      TMRW tile, each with the green check), plus one game tomorrow Vic is not in (TMRW with no check) and one two days out (weekday).
  if (opts.zip145) {
    const dayAt = (days: number, h: number, m = 0) => localAt(N + (days + dayShift) * DAY, h, m);
    const mk = async (days: number, h: number, m: number, note: string | null, names: string[]) => {
      const g = await makeAt(Math.max(dayAt(days, h, m), Math.ceil((N + 30 * 60_000) / 900_000) * 900_000), 120, note);
      await setCourt(g, 'booked');
      for (const n of names) await join(n, g);
      return g;
    };
    const ids: string[] = [];
    ids.push((await mk(0, 20, 15, 'Tonight (Vic in)', ['Vic', 'Parker', 'Rowan'])).id);
    ids.push((await mk(1, 18, 45, 'Tomorrow (Vic in)', ['Vic', 'Sage', 'Parker'])).id);
    ids.push((await mk(1, 20, 0, 'Tomorrow (Vic out)', ['Rowan', 'Quinn'])).id);
    ids.push((await mk(2, 19, 0, 'Two days out', ['Parker', 'Sage'])).id);
    keep.length = 0;
    keep.push(...ids);
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 145 (view as Vic): tonight 8:15 PM (Vic in, TONIGHT tile) and tomorrow 6:45 PM (Vic in, TMRW tile with the check), tomorrow 8:00 PM (Vic out, TMRW, no check), two days out (weekday)');
  }

  // Zip 200 (🎾200.admin): three games of its own on the next three days, nothing else, so no alert card shows. Day 1 and day 3 are booked
  // (Edit game, Add someone, the grey holiday tag when day 3 is a holiday); day 2 is not booked, so its gear has "Mark booked".
  if (opts.zip200) {
    const plan = [
      { days: 1, hour: 19, court: 4, names: ['Vic', 'Quinn', 'Parker'] },
      { days: 2, hour: 19, court: null, names: ['Rowan', 'Reese', 'Vic'] },
      { days: 3, hour: 18, court: 8, names: ['Sage', SMALL_LONG, 'Parker'] },
    ];
    const games: any[] = [];
    for (const g of plan) {
      const made = await makeAt(localAt(N + g.days * DAY, g.hour), 120);
      for (const n of g.names) await join(n, made);
      if (g.court === null) await setCourt(made, 'not_booked');
      else {
        await setCourt(made, 'booked');
        await w.org.ok('PUT', `/api/admin/sessions/${made.id}/court-number`, { court: g.court });
      }
      games.push(made);
    }
    const holidays = ((await w.org.ok('GET', '/api/admin/dashboard')).sessions as any[]).filter((s) => s.holiday && games.some((g) => g.id === s.id));
    for (const s of holidays) await w.org.ok('POST', `/api/admin/sessions/${s.id}/holiday-hours`, { ok: true });
    keep.length = 0;
    keep.push(...games.map((g) => g.id));
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 200 (start here): three games on the next three days. The first and third are booked (Edit game; the players list for Add someone). The second is not booked: its gear has Mark booked. + Add opens Add game');
  }

  // Zip 204 (🎾204.deadline): four games of its own for the note by Pay, nothing else. Alex is in each one (a seat, as on live). Tonight's
  // seats are taken two days ago (before the 10:00 PM cutoff), so tonight reads "Past deadline: you still owe" for Rowan (with a guest, $28).
  if (opts.zip204) {
    const soon = Math.ceil((N + 30 * 60_000) / 900_000) * 900_000;
    const mk = async (start: number, names: string[]) => {
      const g = await makeAt(start, 120);
      await setCourt(g, 'booked');
      await orgIn(g);
      for (const n of names) await join(n, g);
      return g;
    };
    w.now = N - 2 * DAY;
    const tonight = await mk(Math.max(localAt(N, 20, 15), soon), ['Rowan', 'Quinn']);
    await w.org.ok('PUT', '/api/admin/guest-spot-switch', { on: true });
    await w.org.ok('POST', `/api/admin/sessions/${tonight.id}/guest`, { playerId: w.ids.Rowan, name: 'Sam' });
    w.now = N;
    const tomorrow = await mk(localAt(N + DAY, 19), ['Vic', 'Parker']);
    const twoDays = await mk(localAt(N + 2 * DAY, 19), ['Vic', 'Quinn', 'Sage']);
    await orgPays('Quinn', twoDays);
    const later = await mk(localAt(N + 3 * DAY, 18), ['Vic', 'Rowan', 'Parker', 'Sage']);
    keep.length = 0;
    keep.push(tonight.id, tomorrow.id, twoDays.id, later.id);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 204 (start here): View as Vic (tomorrow, 2 days, 3 days: the three pay-by notes), Quinn (paid, 2 days: Drop by tomorrow night), Rowan (tonight with a guest: Past deadline, you still owe $28)');
  }

  // Zip 205 (🎾205.tilde): four games for the "~" on the time of a game with no court booked, Alex and Vic in each. Only tomorrow's is booked.
  if (opts.zip208) {
    // Zip 208 (Credit to next game): Peter's case with made-up names. Each player's credit is set to exactly what the taps need.
    const mk = async (start: number) => {
      const g = await makeAt(start, 120);
      await setCourt(g, 'booked');
      await orgIn(g);
      return g;
    };
    const first = await mk(localAt(N + 2 * DAY, 19));
    const second = await mk(localAt(N + 3 * DAY, 18));
    const third = await mk(localAt(N + 5 * DAY, 19));
    const potOf = async (name: string) => ((await w.org.ok('GET', '/api/admin/dashboard')).creditLedger as { playerId: string; balanceCents: number }[]).find((l) => l.playerId === w.ids[name])?.balanceCents ?? 0;
    const setPot = async (name: string, cents: number) => {
      const has = await potOf(name);
      if (has !== cents) await w.org.ok('POST', `/api/admin/players/${w.ids[name]}/credit-adjust`, { direction: cents > has ? 'add' : 'remove', cents: Math.abs(cents - has), seen: has, reason: 'Test credit' });
    };
    await setPot('Vic', 0);
    await setPot('Quinn', 0);
    await setPot('Rowan', 0);
    await w.org.ok('POST', `/api/admin/players/${w.ids.Vic}/credit-adjust`, { direction: 'add', cents: 300, seen: 0, reason: 'Next game credit' });
    for (const n of ['Vic', 'Quinn', 'Rowan', 'Sage']) await join(n, first);
    await orgPays('Quinn', first);
    for (const n of ['Vic', 'Quinn', 'Rowan', 'Sage']) await join(n, second);
    await join('Rowan', third);
    keep.length = 0;
    keep.push(first.id, second.id, third.id);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 208 (start here): Vic has $3 on the first game and is in the second; Quinn paid the first and is in the second; Rowan is in all three, no credit');
  }
  if (opts.zip205) {
    const mk = async (start: number, booked: boolean) => {
      const g = await makeAt(start, 120);
      await setCourt(g, booked ? 'booked' : 'not_booked');
      await orgIn(g);
      await join('Vic', g);
      return g;
    };
    const tomorrow = await mk(localAt(N + DAY, 19), true);
    // Four in, so admin Home does not ask about a booked game that is short.
    for (const n of ['Parker', 'Rowan']) await join(n, tomorrow);
    const twoDays = await mk(localAt(N + 2 * DAY, 19, 30), false);
    const nextWeek = await mk(localAt(N + 8 * DAY, 19, 30), false);
    const later = await mk(localAt(N + 15 * DAY, 10, 30), false);
    keep.length = 0;
    keep.push(tomorrow.id, twoDays.id, nextWeek.id, later.id);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 205 (start here): View as Vic. Tomorrow is booked (no "~"); 2 days, next week and Later are not booked ("~" before the time). Mark booked on admin Home takes it off');
  }

  // Zip 211 (🎾211.moneyweek): Money > Games across months. A game tomorrow, one on the 1st of next month (when that is within the week, else
  // in 2 days), and one left from last month that Quinn still owes for. Alex, Parker, Rowan and Sage in each new one, nobody paid.
  if (opts.zip211) {
    const q = localParts(N, TZ);
    const nextFirst = zonedTimeToUtc(q.year, q.month, q.day, 19, 0, TZ) < zonedTimeToUtc(q.year, q.month + 1, 1, 19, 0, TZ) - 7 * DAY ? null : zonedTimeToUtc(q.year, q.month + 1, 1, 19, 0, TZ);
    const mk = async (start: number) => {
      const g = await makeAt(start, 120);
      await setCourt(g, 'booked');
      await orgIn(g);
      for (const n of ['Parker', 'Rowan', 'Sage']) await join(n, g);
      return g;
    };
    const tomorrow = await mk(localAt(N + DAY, 19));
    const next = await mk(nextFirst !== null && nextFirst > localAt(N + DAY, 23) ? nextFirst : localAt(N + 2 * DAY, 19));
    // Left from last month: made as a coming game (the site refuses a past one), then moved back and finalized with Quinn still owing $14.
    const old = await makeAt(localAt(N + 6 * DAY, 9), 120);
    await setCourt(old, 'booked');
    await orgIn(old);
    for (const n of ['Quinn', 'Parker', 'Rowan', 'Sage']) await join(n, old);
    for (const n of ['Parker', 'Rowan', 'Sage']) await orgPays(n, old);
    const oldStart = zonedTimeToUtc(q.year, q.month - 1, 20, 19, 0, TZ);
    w.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ?, shown_early = 1 WHERE id = ?').run(new Date(oldStart).toISOString(), new Date(oldStart + 2 * HOUR).toISOString(), old.id);
    await w.org.ok('POST', `/api/admin/sessions/${old.id}/finalize`, { everyone: true });
    keep.length = 0;
    keep.push(tomorrow.id, next.id, old.id);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    summary.unshift('Zip 211 (start here): Money > Games shows a game Quinn owes for from last month, tomorrow, and one on the 1st of next month, each under its month line');
  }

  // Zip 212 (🎾212.finalcall): the 10 PM final call. One booked game tomorrow at 2:00 PM with 3 in, and the Telegram the clock would send for
  // it that night, shown on admin Home as "would send" (the preview never sends). The words come from the same function the clock uses.
  let finalCallSql = '';
  if (opts.zip212) {
    const g = await makeAt(localAt(N + DAY, 14), 120);
    await setCourt(g, 'booked');
    await orgIn(g);
    for (const n of ['Parker', 'Rowan']) await join(n, g);
    keep.length = 0;
    keep.push(g.id);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    const cancelBy = Date.parse(g.startsAt) - 12 * HOUR;
    const text = finalCallText({ startsAt: g.startsAt, inCount: 3, canceled: false, deadlineMs: cancelBy, nowMs: finalCallMs(cancelBy, TZ), tz: TZ, cancelUrl: COURTRESERVE_CANCEL_URL });
    finalCallSql = `INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) SELECT 'preview-212-final', group_id, id, '${FINAL_CALL_TASK}', 'sent', '${text.replace(/'/g, "''")}', '${new Date(N).toISOString()}' FROM sessions WHERE id = '${g.id}';\n`;
    summary.unshift('Zip 212 (start here): admin Home shows the 10 PM final call for tomorrow at 2:00 PM (3 in, court booked) under "Telegram (preview, not sent)"');
  }

  // Zip 215 (🎾215.adminhome): the new admin Home, its switch on (kept out of BUILDING_ON, so the older browser scripts still test today's look).
  // Tomorrow at 1:00 PM (a note, one payment, a confirmed holiday when that day is one), tomorrow evening canceled with a reason, a game with
  // Reese (no phone number saved), and one with 6 in and no court booked (Mark booked, Pickup tourney).
  let newHomeSql = '';
  if (opts.zip215) {
    const booked = async (start: number, court: number, note: string | null = null) => {
      const g = await makeAt(start, 120, note);
      await setCourt(g, 'booked');
      await w.org.ok('PUT', `/api/admin/sessions/${g.id}/court-number`, { court });
      return g;
    };
    const first = await booked(localAt(N + DAY, 13), 13, 'The OGs');
    await orgIn(first);
    for (const n of ['Parker', 'Quinn', 'Sage']) await join(n, first);
    await orgPays('Parker', first);
    const off = await booked(localAt(N + DAY, 19), 4);
    for (const n of ['Vic', 'Rowan']) await join(n, off);
    const second = await booked(localAt(N + 4 * DAY, 20), 1);
    for (const n of ['Reese', 'Rowan']) await join(n, second);
    const third = await makeAt(localAt(N + 6 * DAY, 20), 120);
    await setCourt(third, 'not_booked');
    await orgIn(third);
    for (const n of ['Vic', 'Quinn', 'Rowan', 'Sage', 'Parker']) await join(n, third);
    const mine = [first.id, off.id, second.id, third.id];
    for (const s of (await w.org.ok('GET', '/api/admin/dashboard')).sessions as any[]) if (s.holiday && mine.includes(s.id)) await w.org.ok('POST', `/api/admin/sessions/${s.id}/holiday-hours`, { ok: true });
    await w.org.ok('POST', `/api/admin/sessions/${off.id}/decision`, { decision: 'cancel', confirm: true, venueWaived: true, reason: 'Holiday' });
    keep.length = 0;
    keep.push(...mine);
    venueKeep.length = 0;
    recentKeep.length = 0;
    lateMove = undefined;
    await refresh();
    newHomeSql = `INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'preview-new_home_on', id, NULL, '${NEW_HOME.task}', 'mark', '${new Date(N).toISOString()}' FROM groups;\n`;
    summary.unshift('Zip 215 (start here): the new admin Home. Tomorrow 1:00 PM (note, 1 of 3 paid), tomorrow 7:00 PM canceled (Edit cancel note), a game with Reese (Missing Reese\u2019s phone #), and one with 6 in and no court (Mark booked, Pickup tourney)');
  }

  let calmSql = '';
  if (opts.calm) {
    // The calm profile keeps the zip's games (Zip 49's three with `zip49`, else Zip 42's guest games and late scenes) and Zip 43's two last-month
    // booked games the Venue charge alert adds up (hidden from the lists). The Zip 38 tonight and tomorrow player games stay in the full world (--full).
    calmSql = calmDown(w.db.raw, keep, N, lateMove, [...venueKeep, ...recentKeep]);
    // Zip 141: the cleanup took out the regular games the stage had filled (they were not empty), and the site makes them again, empty. So
    // the Saturday stage runs once more on the calm world: Alex in every game left (as on live), 4 in every game before Saturday, Saturday
    // his alone. The regular games stay hidden from the organizer's lists (calmDown's marks).
    if (opts.zip141) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip141_needs' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
    }
    // Zip 169 (🎾169.signup-verify): the Tournament test page's "169: sign-up and verifying" stage, on the calm world (the cleanup above empties the
    // games and payments, so the stage runs after it): The Cold Open in 2 weeks (Quinn, Wren, Vic, Zoe, Reese, Parker to View as) and two games.
    if (opts.zip169) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip169_start' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 169 (start here): The Cold Open in 2 weeks, $18. View as Quinn (Sign up opens Pay Entry at once), Wren (new: step 1 of 2, step 2 of 2, Pay later), Vic (Lock in), Zoe (Verifying payment + Didn\u2019t pay?), Reese (Verifying, no link), Parker (locked in); two games: Parker verifying with the link, Sage verifying without it, Rowan Pay (blue). The test page has the night 3 days away (big card)');
    }
    // Zip 172 (🎾172.two-courts): the Tournament test page's "172: two courts" stage, on the calm world (after the cleanup, like 169's).
    if (opts.zip172) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip172_start' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 172 (start here): two 2-court games. Tonight (or tomorrow 7 PM): Court 15+16, 8 in (View as Vic, Drop out: admin Home shows the Telegram it would send). In 2 days: 2 courts, no court numbers, 5 in');
    }
    // Zip 195 (🎾195.cleanup): opens on step a (a payment above the final price).
    if (opts.zip195) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip195_a' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 195 (start here): a payment above the final price (Quinn). Two steps, one at a time (195b: a Pickup tourney somebody left, Add a round): Home > Tournament test, or /admin?step=195a and 195b.');
    }
    // Zip 193 (🎾193.alerts): opens on step a (the time fixed by itself) with step b's game (a late drop, two not paid) beside it.
    if (opts.zip193) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip193_a' });
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip193_b' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 193 (start here): a game moved to its CourtReserve time by itself, and a game in 2 hours with a late drop and two not paid. The three steps: Home > Tournament test, or /admin?step=193a to 193c');
    }
    // Zip 192 (🎾192.tidy): three players, one card each (their links need ?alerts=all: the calm preview hides alert cards). After the
    // money note's row (dated N), so the clear is new enough to be a note.
    if (opts.zip192) {
      w.now = N + 60_000;
      await refresh();
      const soon = Math.ceil((N + 9 * HOUR) / (30 * 60_000)) * 30 * 60_000;
      const lateDrop = async (who: string) => {
        const g = await makeLate(soon);
        await setCourt(g, 'booked');
        for (const n of [who, 'Quinn', 'Vic', 'Sage']) await join(n, g);
        await (await w.pick(who)).ok('POST', `/api/sessions/${g.id}/withdraw`, {});
        return g;
      };
      const noted = await lateDrop('Parker');
      await join('Rowan', noted);
      const cleared = await lateDrop('Wren');
      await w.org.ok('POST', `/api/admin/sessions/${cleared.id}/late-fee`, { playerId: w.ids.Wren, why: 'sub' });
      await w.org.ok('PUT', '/api/admin/adjust-credit-switch', { on: true });
      await w.org.ok('POST', `/api/admin/players/${w.ids.Zoe}/credit-adjust`, { direction: 'add', cents: 500, seen: 0, reason: 'Thanks for bringing balls' });
      summary.unshift('Zip 192 (start here), links need ?alerts=all: Parker (Rowan took your spot), Wren (You no longer owe $14), Zoe (credit adjusted, nothing owed)');
    }
    // Zip 188 (🎾188.autofinal): opens on step a, a game that ended an hour ago.
    if (opts.zip188) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip188_a' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 188 (start here): a game that ended an hour ago finalizes itself tomorrow at noon. The three steps: Home > Tournament test, or /admin?step=188a to 188c');
    }
    // Zip 183 (🎾183.quick tourney): opens on step 1, the game with 8 in on 2 courts.
    if (opts.zip183) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip183_s1' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 183 (start here): one game with 8 in on 2 courts. Its gear > Pickup tourney. The eight steps: Home > Tournament test, or /admin?step=1 to 8');
    }
    // Zip 179 (🎾179.guests): opens on Zip 133's three games (Parker and three more paid): bring guests after paying, then Finalize and a late guest.
    if (opts.zip179) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip133_org_guest' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 179 (start here): tomorrow 5 PM, Parker is Paid. Players, Parker, Add a guest (up to 3): Parker’s own card shows Pay $14 again. Two games that ended today wait for Finalize: finalize one, then Players > Parker > Add a guest');
    }
    // Zip 186 (🎾186.venmo): opens on step v1 (its payments live in tables the backup file leaves out: venmoRows below).
    if (opts.zip186) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip186_v1' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 186 (start here): Settings > Venmo: Parker marked by itself, Vic not. The same card on Home. More: /admin?step=v1 to v5');
    }
    // Zip 182 (🎾182.followups): the "182" stage. Its payment lives in two tables the backup file leaves out, so those rows are written below.
    if (opts.zip182) {
      w.env.PREVIEW_CALM = 'on';
      try {
        await w.org.ok('POST', '/api/admin/tournament-test', { stage: 'zip182_start' });
      } finally {
        delete w.env.PREVIEW_CALM;
      }
      summary.unshift('Zip 182 (start here): admin Home shows a second payment from Parker (only an X) next to the other cards with an X. View as Parker: $12 back to your credit, $6 for you, $6 for Cam. View as Rowan: $6 for you, $6 for Kit, $14 for Lee');
    }
    summary.push(
      opts.zip55
        ? `CALM profile (${opts.zip60 ? 'Zip 60' : 'Zip 55'}): no game of any zip is kept (only the empty regular games, hidden from the organizer lists), no payment, credit entry or cash-out request, and the Venue charge alert row is dated now (no card); npm run db:seed:preview -- --full builds the whole world`
        : `CALM profile (${opts.zip51 ? 'Zip 51' : opts.zip49 ? 'Zip 49' : 'Zip 42'} and 43): that zip's games and last month's two booked games the Venue charge alert adds up (hidden from the lists) are kept; every other game, payment, credit entry and cash-out request is left out (npm run db:seed:preview -- --full builds the whole world)`,
    );
  }
  const backupRes = await w.org.call('GET', '/api/admin/backup');
  const backup = JSON.parse(backupRes.text);
  backup.tables.player_devices = [];
  await w.settle();
  // Zip 56: the backup file (version 3) carries the tournament tables, so they go back with everything else (no second copy: a full
  // tournament's 12-spot cap would refuse a second insert of its spots).
  const sql = wipeExtras() + (backupToSql(backup) as string) + extraRows(w) + smallSwitchRows(N, !!opts.zip55) + calmSql + finalCallSql + newHomeSql + (opts.zip182 || opts.zip186 ? venmoRows(w) : '');
  return { sql, summary };
}

/** The stage's Venmo payments (these tables are not in the backup file). */
function venmoRows(w: World): string {
  const lit = (v: unknown) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  return ['venmo_seen', 'venmo_held', 'venmo_senders']
    .flatMap((t) => (w.db.raw.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]).map((row) => `INSERT INTO ${t} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(lit).join(', ')});\n`))
    .join('');
}
