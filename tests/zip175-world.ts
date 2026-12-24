// Zip 175: a fake group for the replay tests: Alex (the organizer) and made-up players, Venmo auto-paid on, and one line to send an email.
import { playerPhone, setupGroup, TestApp } from './harness';
import { fakeVenmoMail, type FakeMail, gameNote, replayEnv, replayVenmo } from './venmo-replay';
import { type VenmoCard, type VenmoRow, venmoAmount } from '../shared/venmoAutoPaid';

/** Every set-up call has to work (no vitest here: scripts/replay-venmo.ts uses this too). */
function must(r: { status: number; text: string }) {
  if (r.status !== 200) throw new Error(`the fake group could not be set up: ${r.status} ${r.text}`);
}

export async function world(opts: { on?: boolean; players?: string[]; env?: Record<string, unknown>; now?: string } = {}) {
  const fresh = new TestApp();
  if (opts.now) fresh.now = Date.parse(opts.now);
  const base = await setupGroup(fresh);
  const { app, organizer } = base;
  const telegrams: unknown[] = [];
  app.env = {
    ...replayEnv(app.env),
    TELEGRAM_BOT_TOKEN: '123456:FAKE-test-token-never-real',
    TELEGRAM_CHAT_ID: '9988776655',
    TELEGRAM_FETCH: (async (_url: string, init: RequestInit) => {
      telegrams.push(JSON.parse(String(init.body)));
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch,
    ...opts.env,
  };
  must(await organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' }));
  const on = async (sw: string, v = true) => must(await organizer.call('PUT', `/api/admin/${sw}-switch`, { on: v }));
  await on('guest-spot');
  await on('adjust-credit');
  if (opts.on !== false) await on('venmo-auto-paid');
  const byName: Record<string, string> = { ...base.byName };
  const addPlayer = async (name: string) => {
    const r = await organizer.call('POST', '/api/admin/players', { name });
    must(r);
    byName[name] = r.data.id;
  };
  for (const n of opts.players ?? []) await addPlayer(n);
  const phone = (name: string) => playerPhone({ ...base, byName }, name);
  const shown = new Map<string, VenmoCard>();
  const dash = async () => {
    const r = await organizer.call('GET', '/api/admin/dashboard');
    must(r);
    await app.settle();
    for (const c of (r.data.venmoCards ?? []) as VenmoCard[]) shown.set(c.id, c);
    return r.data;
  };
  const games = (await dash()).sessions.filter((s: any) => Date.parse(s.startsAt) > app.now) as { id: string; startsAt: string }[];
  const db = app.db.raw;
  const pot = (name: string) =>
    Number((db.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'kept' THEN amount_cents WHEN 'used' THEN -amount_cents ELSE -(amount_cents - five_cents) END), 0) AS c FROM credit_ledger WHERE player_id = ? AND ended_at IS NULL").get(byName[name]) as { c: number }).c);
  return {
    app,
    organizer,
    byName,
    games,
    telegrams,
    on,
    addPlayer,
    phone,
    dash,
    pot,
    cards: async (): Promise<VenmoCard[]> => (await dash()).venmoCards ?? [],
    held: () => db.prepare('SELECT * FROM venmo_held').all() as Record<string, any>[],
    log: () => db.prepare('SELECT * FROM venmo_seen ORDER BY received_at, rowid').all() as Record<string, any>[],
    /** The last payment, the way Settings says it: "Ryan Smith $14 · Tue, Nov 3 game". */
    line: async () => {
      const [r] = (await organizer.call('GET', '/api/admin/venmo')).data.rows as VenmoRow[];
      return r ? `${r.name} ${venmoAmount(r.cents)} · ${r.status}` : '';
    },
    seat: (sid: string, name: string) => db.prepare('SELECT * FROM session_players WHERE session_id = ? AND player_id = ?').get(sid, byName[name]) as Record<string, any>,
    join: async (sid: string, ...names: string[]) => {
      for (const n of names) {
        const r = await (await phone(n)).call('POST', `/api/sessions/${sid}/join`, {});
        must(r);
      }
    },
    guest: async (sid: string, host: string, name: string) => {
      const r = await organizer.call('POST', `/api/admin/sessions/${sid}/guest`, { playerId: byName[host], name });
      must(r);
    },
    credit: async (name: string, cents: number) => {
      const r = await organizer.call('POST', `/api/admin/players/${byName[name]}/credit-adjust`, { direction: 'add', cents, reason: 'Test credit', seen: pot(name) });
      must(r);
    },
    iPaid: async (sid: string, name: string) => {
      const r = await (await phone(name)).call('POST', `/api/sessions/${sid}/paid`, { paid: true });
      must(r);
    },
    markPaid: async (sid: string, name: string) => {
      const r = await organizer.call('POST', `/api/admin/sessions/${sid}/payment`, { playerId: byName[name], paid: true });
      must(r);
    },
    finalize: async (sid: string) => {
      app.now = Math.max(app.now, Date.parse(games.find((g) => g.id === sid)!.startsAt) + 3 * 3600_000);
      const r = await organizer.call('POST', `/api/admin/sessions/${sid}/finalize`, { everyone: true });
      must(r);
      return r.data.priceCents as number;
    },
    /**
     * A button of the Home card. 'apply' (Zip 186): Apply on what the card showed when it was last looked at (the likely one, else the first of its
     * player's games, else the first there is); with nothing to apply to, a made-up Apply for its player and game, which has to be refused.
     */
    tap: (id: string, action: string) => {
      if (action !== 'apply') return organizer.call('POST', `/api/admin/venmo-card/${id}`, { action });
      const c = shown.get(id);
      const pick = c?.pick;
      const f = pick && (pick.fits[pick.likely ?? -1] ?? pick.fits.find((x) => x.playerId === pick.player?.id) ?? pick.fits[0]);
      const to = f ?? { playerId: c?.playerId ?? pick?.player?.id ?? Object.values(byName)[0], sessionId: c?.tournamentId ? undefined : (c?.sessionId ?? games[0].id), tournamentId: c?.tournamentId };
      return organizer.call('POST', `/api/admin/venmo-card/${id}`, { action, playerId: to.playerId, sessionId: to.sessionId, tournamentId: to.tournamentId });
    },
    /** Any call the Venmo screens make, with its whole body. */
    act: (id: string, body: Record<string, unknown>) => organizer.call('POST', `/api/admin/venmo-card/${id}`, body),
    /** The Venmo card in Settings. */
    rows: async (): Promise<VenmoRow[]> => (await organizer.call('GET', '/api/admin/venmo')).data.rows,
    note: (n: number, name: string) => gameNote(games[n].startsAt, name),
    /** Replay one email. `at`: which game its note names (the first one when left out), unless `note` says something else. */
    send: async (m: Omit<FakeMail, 'atMs'> & { who?: string; at?: number; paidAt?: number }) => {
      const { who, at = 0, paidAt = app.now, ...rest } = m;
      return replayVenmo(app, await fakeVenmoMail({ ...(who ? { note: gameNote(games[at].startsAt, who) } : {}), ...rest, atMs: paidAt }));
    },
  };
}
export type World = Awaited<ReturnType<typeof world>>;

export async function tournament(w: World, names: string[], ticketCents = 1600) {
  await w.on('tournaments');
  const made = await w.organizer.call('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: ['2026-11-05', '2026-11-12'], ticketCents, creditCents: 1400, visibility: 'all' });
  must(made);
  const tid = made.data.id as string;
  for (const n of names) {
    const r = await (await w.phone(n)).call('POST', '/api/tournament/signup', { tournamentId: tid, level: 320, dates: ['2026-11-12'] });
    must(r);
  }
  must(await w.organizer.call('PUT', `/api/admin/tournament/${tid}/date`, { date: '2026-11-12' }));
  const ticket = (name: string) => w.app.db.raw.prepare('SELECT price_cents, paid_cents, credit_cents, claim_cents FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(tid, w.byName[name]) as Record<string, number> | undefined;
  const lock = async (name: string) => (await w.phone(name)).call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: ticketCents });
  return { tid, ticket, lock, note: (name: string) => `Winter Classic ticket - ${name}` };
}
