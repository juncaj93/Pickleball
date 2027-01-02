import type { Ctx } from './context';
import type { D1Database, D1Result } from './db';
import { requireAdmin } from './auth';
import { newId } from './crypto';
import { HttpError } from './http';
import { isPretend } from './pretend';
import { asFewer, SWITCH_READ } from './speed';
import { audit, confirmedOf, GROUP_ID_SUB, type GroupRow, type RosterRow, type SessionRow, visibleFrom } from './repo';
import { COURTRESERVE_SYNC, courtReserveSyncAllowed } from '../shared/courtReserve';
import { HIDDEN_TASK } from './hideGame';
import { HIDDEN_GAME_TASK, sessionHasMoney } from './moneyRework';
import { doneByOthers } from '../shared/activity';
import { guestsInOf } from '../shared/guestSpot';
import { HISTORY_BADGE_SCAN } from '../shared/historyBadge';
import { formatTime, localParts } from '../shared/time';
import {
  circlesFor,
  didOf,
  firstWord,
  HISTORY_OPENED,
  WIDGET_ACTIONS,
  WIDGET_ACTIVITY,
  WIDGET_CACHE_SECONDS,
  WIDGET_FEED_OFF,
  WIDGET_GAMES,
  WIDGET_NEW_MS,
  WIDGET_OFF,
  type WidgetFeed,
  widgetItems,
  widgetNames,
} from '../shared/widgetFeed';

// Zip 219 (🎾219.widget): the public feed for Alex's iPhone widget, "last opened History" on the server, and the feed's Settings switch.
//
// GET /api/widget answers anyone: no cookie, no key. What may be in it is the whole of shared/widgetFeed.ts. It only reads, in two small
// database trips (one while it is off), and Cloudflare keeps the answer for a minute, so a flood of asks costs next to nothing.

// ---------- The feed ----------

/** A game that is marked hidden (server/hideGame.ts, server/moneyRework.ts). "kind IN ('mark', 'sent')" is the index's own condition. */
const MARKED = `EXISTS (SELECT 1 FROM task_log h WHERE h.session_id = s.id AND h.task IN ('${HIDDEN_TASK}', '${HIDDEN_GAME_TASK}') AND h.kind IN ('mark', 'sent') AND h.kind = 'mark')`;

/**
 * The next 2 games a player would see, plus every hidden one: a hidden game is shown again once it has money in it (hiddenFromPlayers), and
 * that is worked out below by the site's own function, not by a second copy of the rule here.
 */
const PICK = `WITH up AS (
    SELECT s.id, s.starts_at, ${MARKED} AS marked FROM sessions s
    WHERE s.group_id = ?1 AND s.ends_at > ?2 AND s.status <> 'canceled' AND (s.starts_at >= ?3 OR s.shown_early = 1)
  ), pick AS (
    SELECT id, marked FROM (SELECT id, marked FROM up WHERE marked = 0 ORDER BY starts_at, id LIMIT ${WIDGET_GAMES})
    UNION ALL SELECT id, marked FROM up WHERE marked = 1
  )`;
const GAMES_SQL = `${PICK} SELECT s.*, pick.marked, EXISTS (SELECT 1 FROM credit_ledger c WHERE c.session_id = s.id) AS has_credit
  FROM pick JOIN sessions s ON s.id = pick.id ORDER BY s.starts_at, s.id`;
const SEATS_SQL = `${PICK} SELECT sp.*, p.display_name FROM pick JOIN session_players sp ON sp.session_id = pick.id JOIN players p ON p.id = sp.player_id`;
const NAMES_SQL = 'SELECT id, display_name, is_active FROM players WHERE group_id = ?1';

/**
 * The newest History lines since `since` about a game that is not canceled. The History badge's own rules (server/historyBadge.ts): the newest
 * 200 at most, and a double tap counts once (a line with a twin up to a minute newer is skipped). Who did it is shared/activity.ts doneByOthers.
 * `after_claim`: a Venmo email for part of a seat with a guest on it (server/guestActions.ts) does not say that the host had tapped I paid.
 */
const LINES_SQL = `SELECT a.session_id, a.actor_label, a.action, a.details_json, s.starts_at, ${MARKED} AS marked,
    a.action = 'marked_paid' AND instr(a.details_json, '"share":true') > 0 AND EXISTS (
      SELECT 1 FROM admin_audit_log c JOIN players p ON p.id = json_extract(a.details_json, '$.playerId') AND c.actor_label = p.display_name
      WHERE c.group_id = a.group_id AND c.action = 'player_self_paid' AND c.created_at < a.created_at
        AND c.created_at > strftime('%Y-%m-%dT%H:%M:%fZ', a.created_at, '-30 days') AND c.session_id = a.session_id
    ) AS after_claim
  FROM (
    SELECT id, group_id, session_id, actor_label, action, details_json, created_at FROM admin_audit_log
    WHERE group_id = ?1 AND created_at > ?2 ORDER BY created_at DESC LIMIT ${HISTORY_BADGE_SCAN}
  ) a CROSS JOIN sessions s ON s.id = a.session_id
  WHERE a.action IN (${WIDGET_ACTIONS.map((x) => `'${x}'`).join(', ')}) AND s.status <> 'canceled'
    AND NOT EXISTS (
      SELECT 1 FROM admin_audit_log b
      WHERE b.group_id = a.group_id
        AND b.created_at >= a.created_at AND b.created_at <= strftime('%Y-%m-%dT%H:%M:%fZ', a.created_at, '+60 seconds')
        AND (b.created_at > a.created_at OR b.id > a.id)
        AND b.actor_label = a.actor_label AND b.action = a.action AND b.session_id IS a.session_id AND b.details_json = a.details_json
    )
  ORDER BY a.created_at DESC, a.id DESC`;

type GameRow = SessionRow & { marked: number; has_credit: number };
interface LineRow {
  session_id: string;
  actor_label: string;
  action: string;
  details_json: string;
  starts_at: string;
  marked: number;
  after_claim: number;
}

const detailsOf = (json: string): Record<string, unknown> => {
  try {
    const d = JSON.parse(json) as unknown;
    return d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** "2027-01-05", the game's day where it is played. */
function dayOf(iso: string, tz: string): string {
  const p = localParts(Date.parse(iso), tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

const rowsOf = <T>(r: D1Result): T[] => r.results as unknown as T[];

export async function widgetFeed(ctx: Ctx): Promise<WidgetFeed> {
  const db = ctx.db;
  const [groups, rows] = await db.batch([
    db.prepare(`SELECT id, timezone, first_session_date, organizer_player_id, organizer_name FROM groups WHERE id = ${GROUP_ID_SUB}`),
    db
      .prepare(`SELECT task, at FROM task_log WHERE group_id = ${GROUP_ID_SUB} AND session_id IS NULL AND kind = 'mark' AND task IN (?, ?, ?)`)
      .bind(WIDGET_FEED_OFF, HISTORY_OPENED, COURTRESERVE_SYNC.task),
  ]);
  const group = rowsOf<Pick<GroupRow, 'id' | 'timezone' | 'first_session_date' | 'organizer_player_id' | 'organizer_name'>>(groups)[0];
  const marks = rowsOf<{ task: string; at: string }>(rows);
  if (!group || marks.some((m) => m.task === WIDGET_FEED_OFF)) return WIDGET_OFF;
  const tz = group.timezone;
  const opened = marks.filter((m) => m.task === HISTORY_OPENED).map((m) => m.at);
  const since = [new Date(ctx.nowMs - WIDGET_NEW_MS).toISOString(), ...opened].sort().at(-1)!;

  const upcoming = [group.id, ctx.nowIso, visibleFrom(group)];
  const [games, seats, people, lines] = await db.batch([
    db.prepare(GAMES_SQL).bind(...upcoming),
    db.prepare(SEATS_SQL).bind(...upcoming),
    db.prepare(NAMES_SQL).bind(group.id),
    db.prepare(LINES_SQL).bind(group.id, since),
  ]);

  const rosters = new Map<string, RosterRow[]>();
  for (const r of rowsOf<RosterRow>(seats)) rosters.set(r.session_id, [...(rosters.get(r.session_id) ?? []), r]);
  const players = rowsOf<{ id: string; display_name: string; is_active: number }>(people);
  // The organizer's own player, as server/repo.ts organizerIdOf finds him: the saved one, else the one with his name.
  const same = (a: string, b: string | null) => a.trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const organizer = players.find((p) => p.id === group.organizer_player_id) ?? players.find((p) => same(p.display_name, group.organizer_name));
  // A line about a seat with guests names them all in `player` ("Rowan and Sam (Rowan's guest)") and the host by id: the host's own name is used.
  const nameOf = new Map(players.map((p) => [p.id, p.display_name]));
  const all = rowsOf<GameRow>(games);
  // The player page's rule, by its own function: a hidden game shows again once it has money in it. (Auto-in on: the organizer alone is nobody in.)
  const autoIn = courtReserveSyncAllowed(ctx.env.COURTRESERVE_SYNC) && marks.some((m) => m.task === COURTRESERVE_SYNC.task);
  const credit = new Set(all.filter((g) => g.has_credit).map((g) => g.id));
  const hidden = new Set(
    all.filter((g) => g.marked && !sessionHasMoney(g, rosters.get(g.id) ?? [], credit, new Map(), autoIn ? (organizer?.id ?? null) : null)).map((g) => g.id),
  );
  const listed = new Set(all.map((g) => g.id));
  const shown = all.filter((g) => !hidden.has(g.id)).slice(0, WIDGET_GAMES);

  const news = widgetItems(
    rowsOf<LineRow>(lines)
      .map((l) => ({ game: l.session_id, startsAt: l.starts_at, marked: !!l.marked, actorLabel: l.actor_label, action: l.action, details: { ...detailsOf(l.details_json), ...(l.after_claim ? { confirmed: true } : {}) } as Record<string, unknown> }))
      .map((l) => ({ ...l, who: nameOf.get(String(l.details.playerId)) ?? (typeof l.details.player === 'string' ? l.details.player : '') }))
      .filter((l) => l.who.trim() !== '' && !(organizer && same(l.who, organizer.display_name)))
      // Never the organizer's own hands. The one line logged as his that is a player paying is an automatic Venmo email (didOf lets no other
      // Mark paid through). A line that is no item (a payment taken back) stays for widgetItems, whoever did it.
      .filter((l) => didOf(l) === null || doneByOthers(l) || l.action === 'marked_paid'),
  )
    // Nothing about a hidden game. A marked one that is over is no longer in the list above: then only a payment proves it was played.
    .filter(({ line, did }) => !line.marked || (!hidden.has(line.game) && (listed.has(line.game) || did === 'paid')))
    .slice(0, WIDGET_ACTIVITY);

  const name = widgetNames([
    ...players.filter((p) => p.is_active).map((p) => p.display_name),
    ...shown.flatMap((g) => confirmedOf(rosters.get(g.id) ?? []).map((r) => r.display_name)),
    ...news.map(({ line }) => line.who),
  ]);
  return {
    on: true,
    games: shown.map((g) => {
      const names = confirmedOf(rosters.get(g.id) ?? []).flatMap((r) => [name(r.display_name), ...guestsInOf(r).map((x) => `${firstWord(x.name)} (guest)`)]);
      return { date: dayOf(g.starts_at, tz), start: formatTime(g.starts_at, tz), names, circles: circlesFor(names.length) };
    }),
    activity: news.map(({ line, did }) => ({ name: name(line.who), did, date: dayOf(line.startsAt, tz) })),
  };
}

// ---------- The answer, kept for a minute ----------

interface EdgeCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
}
/** Cloudflare's own cache. Not there in tests and local runs: every ask is then answered fresh. */
const edge = (): EdgeCache | null => (typeof caches === 'undefined' ? null : ((caches as unknown as { default?: EdgeCache }).default ?? null));
/** One copy whatever follows a "?" in the address, so nobody can get past it with made-up addresses. */
const cacheKey = (ctx: Ctx) => `${ctx.url.origin}/api/widget`;

/** The kept copy goes, so the widget's next ask is answered fresh (Cloudflare drops it where this request ran; anywhere else it ends within the minute). */
const forget = (ctx: Ctx) => void edge()?.delete(cacheKey(ctx)).catch(() => false);

/** GET /api/widget */
export async function widgetRoute(ctx: Ctx): Promise<Response> {
  const cache = isPretend(ctx.db) ? null : edge();
  const kept = await cache?.match(cacheKey(ctx)).catch(() => undefined);
  if (kept) return kept;
  const res = new Response(JSON.stringify(await widgetFeed(ctx)), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // s-maxage is for Cloudflare's copy. The phone itself keeps none, so opening History clears the widget at its next ask.
      'Cache-Control': `public, max-age=0, s-maxage=${WIDGET_CACHE_SECONDS}`,
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
  if (cache) ctx.waitUntil(cache.put(cacheKey(ctx), res.clone()).catch(() => undefined));
  return res;
}

// ---------- When the admin last opened History ----------

const ROW = "group_id = ?1 AND session_id IS NULL AND task = ?2 AND kind = 'mark'";

/**
 * Called when History > Activity loads its first page (server/admin.ts activity). Asked for once the list is read and not waited for, so History is no slower.
 * One row, moved forward in place: the newest time wins, and no open screen takes it for a change (the change check never reads a mark's
 * time, server/stamp.ts). Not in Pretend it's... or with the read-only PIN: those save nothing.
 */
export function historyOpened(ctx: Ctx, groupId: string): void {
  if (isPretend(ctx.db)) return;
  const db: D1Database = asFewer(ctx.db)?.direct() ?? ctx.db;
  const save = async () => {
    await db.batch([
      db.prepare(`UPDATE task_log SET at = ?3 WHERE ${ROW} AND at < ?3`).bind(groupId, HISTORY_OPENED, ctx.nowIso),
      db
        .prepare(`INSERT INTO task_log (id, group_id, session_id, task, kind, at) SELECT ?4, ?1, NULL, ?2, 'mark', ?3 WHERE NOT EXISTS (SELECT 1 FROM task_log WHERE ${ROW})`)
        .bind(groupId, HISTORY_OPENED, ctx.nowIso, newId()),
    ]);
    forget(ctx);
  };
  ctx.waitUntil(save().catch(() => undefined));
}

// ---------- The switch ----------

/** Settings, first row. On unless its row says off. */
export async function widgetFeedOff(db: D1Database, groupId: string): Promise<boolean> {
  // The same words as every switch question, so the dashboard's one read of the switch rows answers it (server/speed.ts).
  return !!(await db.prepare(SWITCH_READ).bind(groupId, WIDGET_FEED_OFF).first().catch(() => null));
}

/** PUT /api/admin/widget-feed-switch { on } */
export async function setWidgetFeedSwitch(ctx: Ctx, body: Record<string, unknown>) {
  const group = await requireAdmin(ctx);
  if (typeof body.on !== 'boolean') throw new HttpError(400, 'invalid_on', 'on must be true or false.');
  await ctx.db.prepare(`DELETE FROM task_log WHERE ${ROW}`).bind(group.id, WIDGET_FEED_OFF).run();
  if (!body.on) await ctx.db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)").bind(newId(), group.id, WIDGET_FEED_OFF, ctx.nowIso).run();
  await audit(ctx.db, group.id, null, body.on ? 'widget_feed_on' : 'widget_feed_off', {}, ctx.nowIso);
  forget(ctx);
  return { ok: true, on: body.on };
}
