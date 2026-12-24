// Zip 121 (🎾121.courtreserve), PREVIEW ONLY: the "121: courtreserve" stages of the Tournament test page (server/tournamentTest.ts calls these
// on the same preview-only route; nothing here runs on live). Each stage puts the games back the way the first 121 stage found them, saves a
// FAKE CourtReserve calendar (task_log 'cr_fake_feed', made from the preview's own games; never the real link) and reads it at once, so Home
// shows the result with no wait. The Telegrams are the preview's visible fake ("Telegram (preview, not sent)" on Home).
//   zip121_icons     the tile badges (Zip 121b): the next game booked on the calendar (green check, Court 4), the one after it not booked inside
//                    the 14 days (blue hourglass, Book), and the games past the 14 days (gray hourglass, a faded "Opens 12/15"). Every other
//                    game inside the 14 days is booked on the calendar, so only those three looks show. Nobody's seat is touched.
//   zip121_created   a booking on a day with no game (Court 6): the game is made, Booked, Alex in, no Telegram.
//   zip121_fixtime   the blue game's day is booked 30 minutes earlier on CourtReserve (later would run past the
//                    venue's 10 PM close, which refuses the move): Zip 193, the read moves the game, "Time fixed to ...".
//   zip121_nocourt   the blue game alone: "No court booked for ..." with Cancel / Keep / Remind me.
//   zip121_alerts    rules 6 to 9 at once: a booking that vanished from a game with people in, two bookings on one day, three courts on a regular
//                    night, and a game canceled on the site whose court is still booked.
//   zip121_long      The Cold Open (Zip 87's Pay by day night) booked 15 minutes shorter than its plan: "may run long" with Got it.
//   zip121_broken    the calendar reads, then breaks (for over an hour, Zip 138): every status stays, one "CourtReserve calendar can't be read".
import type { Ctx } from './context';
import type { D1PreparedStatement } from './db';
import { newId } from './crypto';
import type { requireAdmin } from './auth';
import { autoInBackfill, autoInTally } from './autoIn';
import { courtReserveForAll, pollCourtReserve, setCourtReserveForAll } from './courtReserve';
import { courtOpensMs, CR_FAKE_TASK, dayKey, DOWN_SINCE_TASK } from '../shared/courtReserve';
import { HIDDEN_GAME_TASK } from './moneyRework';
import { ensureSessions, getSession, settingsOf } from './repo';
import { clearLateDrop, joinSession } from './roster';
import { zonedTimeToUtc } from '../shared/time';

export const ZIP121_STAGES = ['zip121_icons', 'zip121_created', 'zip121_fixtime', 'zip121_nocourt', 'zip121_alerts', 'zip121_long', 'zip121_broken', 'zip121_autoin'] as const;
export type Zip121Stage = (typeof ZIP121_STAGES)[number];
export const isZip121Stage = (s: unknown): s is Zip121Stage => typeof s === 'string' && (ZIP121_STAGES as readonly string[]).includes(s);

type Group = Awaited<ReturnType<typeof requireAdmin>>;
/** How the games were before the first 121 stage (put back before each stage). Not a cr_ row, so the calendar rules never read it. */
const SNAP = 'zip121_snap';
/** The games a stage's read made (gone again before the next stage). */
const MADE = 'zip121_made';
/** The seats a stage added to a game with nobody in (Vic, Wren, Zoe), taken away again before the next stage. */
const SEATS = 'zip121_seats';
/** Zip 131 round 4: the late drop stage's own credit row (reason) and the game's deadline before the stage moved it (task_log detail {id, was}). */
const LATE_CREDIT = 'adjusted:131 late drop stage credit';
const LATE_DEADLINE = 'zip131_deadline';
const DAY = 86_400_000;

type Snap = { id: string; b: string; st: string; c: number | null; s: string; e: string; x: string | null; ca: string | null }[];
/** `n`: how many OTHER players are in (auto-in puts the organizer in every game). */
type Game = { id: string; starts_at: string; ends_at: string; status: string; booking_status: string; n: number; hid: number };

const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** One fake VEVENT, the way ical.net writes CourtReserve's (UTC times, the court in DESCRIPTION). */
const ev = (start: string, end: string, courts: number[], uid: string) =>
  [
    'BEGIN:VEVENT',
    `DTEND:${z(end)}`,
    `DTSTART:${z(start)}`,
    'LOCATION:Northville Pickleball Club',
    'SUMMARY:Pickleball',
    `DESCRIPTION:${courts.map((c) => `Court #${c}`).join(', ')}${courts.length === 1 ? ' - JPMorgan Chase' : ''}`,
    `UID:CR_13765@${uid}`,
    'END:VEVENT',
  ].join('\r\n');
const cal = (events: string[]) => ['BEGIN:VCALENDAR', 'PRODID:-//github.com/rianjs/ical.net//NONSGML ical.net 4.0//EN', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
/** A stable fake booking number per game, so a later read matches the same booking. */
const uidOf = (id: string, n = 0) => `9${id.replace(/[^0-9]/g, '').slice(0, 6).padEnd(6, '0')}${n}`;

/** Put the games back, take away what the last stage made, and clear every CourtReserve row (the fake calendar, marks, claims). */
async function reset(ctx: Ctx, group: Group): Promise<void> {
  const snapRow = await ctx.db.prepare("SELECT detail FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, SNAP).first<{ detail: string }>();
  const made = `(SELECT value FROM json_each((SELECT detail FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = '${MADE}' AND kind = 'mark')))`;
  const seats = `(SELECT json_extract(value, '$.p') FROM json_each((SELECT detail FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = '${SEATS}' AND kind = 'mark')))`;
  const seatGame = `(SELECT json_extract(value, '$.s') FROM json_each((SELECT detail FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = '${SEATS}' AND kind = 'mark')))`;
  const stmts: D1PreparedStatement[] = [
    // Zip 131 round 4: the late drop stage's $3 credit, and any credit the stage's players used or got back on the stage's game.
    ctx.db.prepare(`DELETE FROM credit_ledger WHERE group_id = ?1 AND (reason = '${LATE_CREDIT}' OR (session_id IN ${seatGame} AND player_id IN ${seats}))`).bind(group.id),
    ctx.db.prepare(`UPDATE sessions SET cancellation_deadline_at = (SELECT json_extract(detail, '$.was') FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = '${LATE_DEADLINE}' AND kind = 'mark') WHERE group_id = ?1 AND id = (SELECT json_extract(detail, '$.id') FROM task_log WHERE group_id = ?1 AND session_id IS NULL AND task = '${LATE_DEADLINE}' AND kind = 'mark')`).bind(group.id),
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, LATE_DEADLINE),
    ctx.db.prepare(`DELETE FROM session_players WHERE session_id IN ${seatGame} AND player_id IN ${seats}`).bind(group.id),
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, SEATS),
    ctx.db.prepare(`DELETE FROM session_players WHERE session_id IN ${made}`).bind(group.id),
    ctx.db.prepare(`DELETE FROM admin_audit_log WHERE group_id = ?1 AND session_id IN ${made}`).bind(group.id),
    ctx.db.prepare(`DELETE FROM task_log WHERE group_id = ?1 AND session_id IN ${made}`).bind(group.id),
    ctx.db.prepare(`DELETE FROM sessions WHERE group_id = ?1 AND id IN ${made} AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE session_id = sessions.id)`).bind(group.id),
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, MADE),
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND task LIKE 'cr\\_%' ESCAPE '\\'").bind(group.id),
  ];
  if (snapRow) {
    for (const g of JSON.parse(snapRow.detail) as Snap) {
      stmts.push(
        ctx.db
          .prepare('UPDATE sessions SET booking_status = ?, status = ?, court = ?, starts_at = ?, ends_at = ?, canceled_at = ?, cancel_reason = ? WHERE id = ? AND group_id = ?')
          .bind(g.b, g.st, g.c, g.s, g.e, g.ca, g.x, g.id, group.id),
      );
    }
  }
  await ctx.db.batch(stmts);
  // Note every game not noted yet (the first stage: all of them; later: the weeks that came since), as it is now, before a stage touches it.
  const snap: Snap = snapRow ? (JSON.parse(snapRow.detail) as Snap) : [];
  const known = new Set(snap.map((g) => g.id));
  const { results } = await ctx.db
    .prepare('SELECT id, booking_status, status, court, starts_at, ends_at, cancel_reason, canceled_at FROM sessions WHERE group_id = ? AND starts_at > ?')
    .bind(group.id, new Date(ctx.nowMs - DAY).toISOString())
    .all<{ id: string; booking_status: string; status: string; court: number | null; starts_at: string; ends_at: string; cancel_reason: string | null; canceled_at: string | null }>();
  const fresh = results.filter((r) => !known.has(r.id));
  if (fresh.length || !snapRow) {
    for (const r of fresh) snap.push({ id: r.id, b: r.booking_status, st: r.status, c: r.court, s: r.starts_at, e: r.ends_at, x: r.cancel_reason, ca: r.canceled_at });
    await ctx.db.batch([
      ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, SNAP),
      ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, SNAP, JSON.stringify(snap), ctx.nowIso),
    ]);
  }
}

/**
 * The games still ahead (not canceled), soonest first, with how many are in and whether the organizer hid it from the list (Money page rework:
 * hidden only while it is not booked and has no money, so a stage looks closely only at games without that mark; the marked ones are booked
 * in the background, which shows them as normal games).
 */
async function games(ctx: Ctx, group: Group): Promise<Game[]> {
  const { results } = await ctx.db
    .prepare(
      `SELECT s.id, s.starts_at, s.ends_at, s.status, s.booking_status,
         (SELECT COUNT(*) FROM session_players sp WHERE sp.session_id = s.id AND sp.status = 'confirmed'
            AND sp.player_id IS NOT (SELECT organizer_player_id FROM groups WHERE id = s.group_id)) AS n,
         EXISTS (SELECT 1 FROM task_log h WHERE h.session_id = s.id AND h.task = ? AND h.kind = 'mark') AS hid
       FROM sessions s WHERE s.group_id = ? AND s.starts_at > ? AND s.status <> 'canceled' AND s.finalized_at IS NULL
       ORDER BY s.starts_at`,
    )
    .bind(HIDDEN_GAME_TASK, group.id, new Date(ctx.nowMs + 3600_000).toISOString())
    .all<Game>();
  return results;
}

async function saveFeed(ctx: Ctx, group: Group, text: string): Promise<void> {
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM task_log WHERE group_id = ? AND session_id IS NULL AND task = ? AND kind = 'mark'").bind(group.id, CR_FAKE_TASK),
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, CR_FAKE_TASK, text, ctx.nowIso),
  ]);
}

/** Save the fake calendar and read it now (the preview's Telegrams are kept as "would send", never sent). */
async function read(ctx: Ctx, group: Group, events: string[]): Promise<void> {
  await saveFeed(ctx, group, cal(events));
  await pollCourtReserve(ctx, group, true);
}

/** Booking is open for this game (14 days before, 7 AM Eastern): the window the No court card and the blue hourglass use. */
const inWindow = (ctx: Ctx, g: Game, tz: string) => courtOpensMs(Date.parse(g.starts_at), tz) <= ctx.nowMs;
const booking = (g: Game, court: number, n = 0) => ev(g.starts_at, g.ends_at, [court], uidOf(g.id, n));

export async function zip121Stage(ctx: Ctx, group: Group, stage: Zip121Stage, other: (stage: string) => Promise<unknown>): Promise<unknown> {
  // A calm Home first: no tournament (the long stage brings The Cold Open back), the games as they were.
  if (stage === 'zip121_long') await other('zip87_payday');
  else await other('none');
  // The weeks ahead exist even if nobody opened Home yet (the dashboard's own upkeep), before the games are put back and noted.
  await ensureSessions(ctx.db, group, ctx.nowMs);
  await reset(ctx, group);
  // The preview follows its own Settings row, like live: a 121 stage switches it on (preview data only) if it was off.
  if (!(await courtReserveForAll(ctx.db, group.id))) await setCourtReserveForAll(ctx.db, group.id, true, ctx.nowIso);
  const all = await games(ctx, group);
  const near = all.filter((g) => inWindow(ctx, g, group.timezone));
  const first = near[0];
  const second = near.find((g) => g !== first && !g.hid);
  if (!first || !second) return { ok: false, stage, note: 'Not enough games in the next 14 days on this preview.' };
  const restNear = near.filter((g) => g !== first && g !== second);
  // Everything inside the 14 days that a stage does not look at: booked on the calendar (Court 1, 2, ...), so only its own cards show.
  const background = (skip: readonly Game[]) => restNear.filter((g) => !skip.includes(g)).map((g, i) => booking(g, 1 + (i % 12)));
  const notBooked = (g: Game) => ctx.db.prepare("UPDATE sessions SET booking_status = 'needs_booking', status = 'planned' WHERE id = ? AND status <> 'canceled'").bind(g.id).run();
  await notBooked(second);
  const alex = await ctx.db.prepare('SELECT organizer_player_id AS id FROM groups WHERE id = ?').bind(group.id).first<{ id: string | null }>();

  if (stage === 'zip121_autoin') {
    // Zip 121 auto-in: Home as the first stage (the next game booked, the rest of the two weeks booked), then the backfill of EVERY game already
    // there (this preview only; Zip 121b: hidden games and games with a late drop too): first counted, then run. A game a last run left him
    // out of (Out, keep court) is put back first, so the picture starts clean. Then the check line: upcoming games against games he is in.
    await read(ctx, group, [booking(first, 4), ...background([])]);
    let restored = 0;
    if (alex?.id) {
      const { results: left } = await ctx.db
        .prepare(
          `SELECT s.id FROM sessions s JOIN session_players sp ON sp.session_id = s.id AND sp.player_id = ?
           WHERE s.group_id = ? AND s.status <> 'canceled' AND s.finalized_at IS NULL AND s.starts_at > ? AND sp.status <> 'confirmed'`,
        )
        .bind(alex.id, group.id, ctx.nowIso)
        .all<{ id: string }>();
      for (const r of left) {
        const session = await getSession(ctx.db, group.id, r.id);
        if (!session) continue;
        const res = await joinSession(ctx.db, session, alex.id, ctx.nowMs, 'organizer', settingsOf(group), { noSub: true }).catch(() => null);
        await clearLateDrop(ctx.db, session.id, alex.id);
        if (res?.result === 'confirmed') restored++;
      }
    }
    const would = await autoInBackfill(ctx, group, false);
    const done = await autoInBackfill(ctx, group, true);
    const t = await autoInTally(ctx, group);
    const tally = `Upcoming games: ${t.upcoming} · Games I am in: ${t.in}${t.out ? ` · Left by Out, keep court: ${t.out}` : ''}${t.upcoming === t.in ? ' ✓' : ' ✗'}`;
    const target = (await games(ctx, group)).find((g) => g.n === 0 && !g.hid);
    const backfill = { games: would.games, joined: done.joined, restored };
    if (!alex?.id || !target) return { ok: false, stage, note: 'No game with nobody else in on this preview.', backfill, tally, upcoming: t.upcoming, in: t.in };
    return { ok: t.upcoming === t.in, stage, game: target.id, organizer: alex.id, backfill, tally, upcoming: t.upcoming, in: t.in };
  }
  if (stage === 'zip121_icons' || stage === 'zip121_nocourt') {
    await read(ctx, group, [booking(first, 4), ...background([])]);
    return { ok: true, stage, yellow: second.id, organizer: alex?.id ?? null };
  }
  if (stage === 'zip121_created') {
    // The first free day from tomorrow on, 7:00 to 9:00 PM Eastern, Court 6.
    const busy = new Set(all.map((g) => dayKey(Date.parse(g.starts_at), group.timezone)));
    let start: string | null = null;
    for (let i = 1; i < 14 && !start; i++) {
      const key = dayKey(ctx.nowMs + i * DAY, group.timezone);
      if (busy.has(key)) continue;
      const [y, m, d] = key.split('-').map(Number);
      start = new Date(zonedTimeToUtc(y, m, d, 19, 0, group.timezone)).toISOString();
    }
    if (!start) return { ok: false, stage, note: 'No free day in the next two weeks on this preview.' };
    const before = new Set((await ctx.db.prepare('SELECT id FROM sessions WHERE group_id = ?').bind(group.id).all<{ id: string }>()).results.map((r) => r.id));
    await read(ctx, group, [booking(first, 4), booking(second, 5), ...background([]), ev(start, plus(start, 2 * 3600_000), [6], '9121006')]);
    const made = (await ctx.db.prepare('SELECT id FROM sessions WHERE group_id = ?').bind(group.id).all<{ id: string }>()).results.map((r) => r.id).filter((id) => !before.has(id));
    await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, MADE, JSON.stringify(made), ctx.nowIso).run();
    return { ok: true, stage, made };
  }
  if (stage === 'zip121_fixtime') {
    await read(ctx, group, [booking(first, 4), ev(plus(second.starts_at, -30 * 60_000), plus(second.ends_at, -30 * 60_000), [5], uidOf(second.id)), ...background([])]);
    return { ok: true, stage, game: second.id };
  }
  if (stage === 'zip121_alerts') {
    // Four games: the one with the most people in loses its booking; two bookings on another's day; three courts on a third; the fourth
    // canceled. The vanished and the canceled one are games not hidden from the list (their cards must show); the other two get booked.
    const open = [second, first, ...restNear, ...all.filter((g) => !inWindow(ctx, g, group.timezone))].filter((g) => !g.hid);
    const gone = [...open].sort((a, b) => b.n - a.n)[0];
    const canceled = open.filter((g) => g !== gone).find((g) => g.n === 0);
    const [two, twoCourts] = all.filter((g) => g !== gone && g !== canceled);
    if (!gone || !canceled || !two || !twoCourts) return { ok: false, stage, note: 'Not enough games on this preview.' };
    if (gone.n === 0) {
      // Nobody in: Vic, Wren and Zoe join it as players do (fake database only; taken away again before the next stage).
      const session = await getSession(ctx.db, group.id, gone.id);
      const added: { s: string; p: string }[] = [];
      for (const name of ['Vic', 'Wren', 'Zoe']) {
        const p = await ctx.db.prepare('SELECT id FROM players WHERE group_id = ? AND display_name = ? AND is_active = 1').bind(group.id, name).first<{ id: string }>();
        if (session && p) {
          await joinSession(ctx.db, session, p.id, ctx.nowMs, 'auto', settingsOf(group));
          added.push({ s: gone.id, p: p.id });
        }
      }
      await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, SEATS, JSON.stringify(added), ctx.nowIso).run();
    }
    // Only the fake database: canceled by hand here (no seats, no money: the reset puts it back).
    await ctx.db.prepare("UPDATE sessions SET status = 'canceled', canceled_at = ?, cancel_reason = 'Not enough players' WHERE id = ?").bind(ctx.nowIso, canceled.id).run();
    const rest = background([gone, two, twoCourts, canceled]);
    await read(ctx, group, [booking(gone, 3), ...rest]);
    await read(ctx, group, [
      booking(two, 7, 1),
      ev(plus(two.starts_at, 3600_000), plus(two.ends_at, 3600_000), [8], uidOf(two.id, 2)), // Zip 165: overlaps the first by an hour (back to back is quiet now)
      ev(twoCourts.starts_at, twoCourts.ends_at, [3, 4, 5], uidOf(twoCourts.id, 3)), // Zip 172: 2 courts is a normal game now, 3 still asks
      booking(canceled, 9, 4),
      ...rest,
    ]);
    return { ok: true, stage, gone: gone.id, two: two.id, twoCourts: twoCourts.id, canceled: canceled.id };
  }
  if (stage === 'zip121_long') {
    const t = await ctx.db
      .prepare("SELECT final_date, start_minutes, minutes FROM tournaments WHERE group_id = ? AND final_date IS NOT NULL AND status NOT IN ('canceled', 'ended') ORDER BY created_at DESC LIMIT 1")
      .bind(group.id)
      .first<{ final_date: string; start_minutes: number; minutes: number }>();
    if (!t) return { ok: false, stage, note: 'This preview has no tournament night.' };
    const [y, m, d] = t.final_date.split('-').map(Number);
    const start = new Date(zonedTimeToUtc(y, m, d, Math.floor(t.start_minutes / 60), t.start_minutes % 60, group.timezone)).toISOString();
    const end = plus(start, (t.minutes - 15) * 60_000);
    const onTourDay = (g: Game) => dayKey(Date.parse(g.starts_at), group.timezone) === t.final_date;
    await read(ctx, group, [ev(start, end, [15, 16], '9121015'), ...[first, second, ...restNear].filter((g) => !onTourDay(g)).map((g, i) => booking(g, 1 + (i % 12)))]);
    return { ok: true, stage };
  }
  // zip121_broken: a good read first (the statuses it sets stay), then the calendar answers with nothing.
  await read(ctx, group, [booking(first, 4), booking(second, 5), ...background([])]);
  await saveFeed(ctx, group, '');
  // Zip 138: the can't-read Telegram waits for an hour of failed reads. This stage plays the calendar having been down since an hour and a
  // minute ago (the streak's start, as the first failed read would have left it), so the one Telegram shows in the dashed box right away.
  await ctx.db
    .prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', NULL, ?)")
    .bind(newId(), group.id, DOWN_SINCE_TASK, new Date(ctx.nowMs - 61 * 60_000).toISOString())
    .run();
  await pollCourtReserve(ctx, group, true);
  return { ok: true, stage };
}

/**
 * Zip 131 (🎾131.cleanup), PREVIEW ONLY: "131: cleanup (start here)". Zip 121's auto-in picture first (Alex in every game, the fake calendar
 * read), then one game TONIGHT at 8 PM (tomorrow at 8 PM once it is past 7:30 PM) booked on Court 4 on the fake calendar, with Parker, Quinn
 * and Vic in and not paid: the TONIGHT tile on admin Home, Parker's game day card with the Court button, and a Check-in with the pay line.
 * The other games keep only Alex (Need players, under 4). What this stage adds goes again at the next 121 or 131 stage (reset above).
 */
export async function zip131Start(ctx: Ctx, group: Group, other: (stage: string) => Promise<unknown>): Promise<unknown> {
  const base = (await zip121Stage(ctx, group, 'zip121_autoin', other)) as { ok?: boolean };
  const tz = group.timezone;
  const today = dayKey(ctx.nowMs, tz);
  const [y, m, d] = today.split('-').map(Number);
  const late = ctx.nowMs >= zonedTimeToUtc(y, m, d, 19, 30, tz);
  const key = late ? dayKey(ctx.nowMs + DAY, tz) : today;
  const [yy, mm, dd] = key.split('-').map(Number);
  const start = new Date(zonedTimeToUtc(yy, mm, dd, 20, 0, tz)).toISOString();
  const all = await games(ctx, group);
  const near = all.filter((g) => inWindow(ctx, g, tz));
  const there = all.find((g) => dayKey(Date.parse(g.starts_at), tz) === key);
  const before = new Set((await ctx.db.prepare('SELECT id FROM sessions WHERE group_id = ?').bind(group.id).all<{ id: string }>()).results.map((r) => r.id));
  // Every game inside the 14 days booked (Courts 1, 2, ...), tonight's on Court 4: a game made from its booking when the day had none.
  const events = near.filter((g) => g !== there).map((g, i) => booking(g, 1 + (i % 12)));
  events.push(there ? booking(there, 4) : ev(start, plus(start, 2 * 3600_000), [4], '9131004'));
  await read(ctx, group, events);
  const made = (await ctx.db.prepare('SELECT id FROM sessions WHERE group_id = ?').bind(group.id).all<{ id: string }>()).results.map((r) => r.id).filter((id) => !before.has(id));
  const gameId = there?.id ?? made[0];
  if (!gameId) return { ok: false, stage: 'zip131_start', note: 'Could not make tonight’s game on this preview.' };
  const writes: D1PreparedStatement[] = [ctx.db.prepare("UPDATE sessions SET booking_status = 'booked', court = 4 WHERE id = ? AND group_id = ?").bind(gameId, group.id)];
  if (made.length) writes.push(ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, MADE, JSON.stringify(made), ctx.nowIso));
  await ctx.db.batch(writes);
  // Parker, Quinn and Vic join as players do (fake database only), not paid: 4 in with Alex, someone owes.
  const session = await getSession(ctx.db, group.id, gameId);
  const added: { s: string; p: string }[] = [];
  let already = 0;
  for (const name of ['Parker', 'Quinn', 'Vic']) {
    const p = await ctx.db.prepare('SELECT id FROM players WHERE group_id = ? AND display_name = ? AND is_active = 1').bind(group.id, name).first<{ id: string }>();
    if (!session || !p) continue;
    const res = await joinSession(ctx.db, session, p.id, ctx.nowMs, 'auto', settingsOf(group)).catch(() => null);
    if (res?.result === 'confirmed') added.push({ s: gameId, p: p.id });
    else if (res?.result === 'already_confirmed') already += 1;
  }
  await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, SEATS, JSON.stringify(added), ctx.nowIso).run();
  return { ok: base.ok !== false && added.length + already === 3, stage: 'zip131_start', game: gameId, tonight: !late, joined: added.length + already };
}

/**
 * Zip 131 round 4, PREVIEW ONLY: "131: late drop". The start-here picture (tonight on Court 4, Parker, Quinn and Vic in, not paid), plus $3 of
 * credit for Vic and the game's cancel-by moved to a minute ago, so a drop now is a late drop. Then, as a player would: /?as=Vic, Use credit
 * ($14 less $3 = $11 to pay), Drop out: 3 left, Vic owes $11 unless someone takes the spot. Everything goes again at the next 121 or 131 stage.
 */
export async function zip131LateDrop(ctx: Ctx, group: Group, other: (stage: string) => Promise<unknown>): Promise<unknown> {
  const made = (await zip131Start(ctx, group, other)) as { ok?: boolean; game?: string };
  if (!made.game) return { ...made, stage: 'zip131_late_drop' };
  const vic = await ctx.db.prepare("SELECT id FROM players WHERE group_id = ? AND display_name = 'Vic' AND is_active = 1").bind(group.id).first<{ id: string }>();
  const game = await ctx.db.prepare('SELECT cancellation_deadline_at AS was FROM sessions WHERE id = ? AND group_id = ?').bind(made.game, group.id).first<{ was: string | null }>();
  if (!vic || !game) return { ok: false, stage: 'zip131_late_drop', note: 'No Vic on this preview.' };
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, five_cents, session_id, created_at, reason) VALUES (?, ?, ?, 'kept', 300, 0, NULL, ?, ?)").bind(newId(), group.id, vic.id, ctx.nowIso, LATE_CREDIT),
    ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, detail, at) VALUES (?, ?, NULL, ?, 'mark', ?, ?)").bind(newId(), group.id, LATE_DEADLINE, JSON.stringify({ id: made.game, was: game.was }), ctx.nowIso),
    ctx.db.prepare('UPDATE sessions SET cancellation_deadline_at = ? WHERE id = ? AND group_id = ?').bind(new Date(ctx.nowMs - 60_000).toISOString(), made.game, group.id),
  ]);
  return { ...made, stage: 'zip131_late_drop', vic: vic.id };
}
