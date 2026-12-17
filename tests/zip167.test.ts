// Zip 167: a rename sticks everywhere (History lines and Acting for others follow it), and "Didn't pay" takes back an I paid for 5 minutes
// (backed out of Venmo). Fake names, fake codes.
import { describe, expect, it } from 'vitest';
import { firstSession, playerPhone, setupGroup } from './harness';
import { PHONE_TAG_HEADER } from '../shared/actingForOthers';
import { CHECK_AFTER_MS, payChecksShown, takeBackOpen, takeBackUntil, type PayCheck } from '../shared/payCheck';
import { activityText } from '../shared/activity';

const TAG = 'jakesphone000000000001';
const H = { [PHONE_TAG_HEADER]: TAG };
type G = Awaited<ReturnType<typeof setupGroup>>;

async function world() {
  const g = await setupGroup();
  await g.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  await g.organizer.call('PUT', '/api/admin/acting-others-switch', { on: true });
  const s = await firstSession(g);
  return { g, s };
}
const dash = async (g: G) => (await g.organizer.call('GET', '/api/admin/dashboard')).data;
const lines = (g: G) => g.app.db.raw.prepare('SELECT actor_label, action, details_json, device_tag FROM admin_audit_log ORDER BY rowid').all() as { actor_label: string; action: string; details_json: string; device_tag: string | null }[];
const rename = (g: G, name: string, to: string) =>
  g.organizer.call('PUT', `/api/admin/players/${g.byName[name]}`, { name: to, phone: null, isRegular: true, isActive: true, canReceiveSubstituteInvites: true });

describe('a rename sticks everywhere', () => {
  it('History lines and Acting for others follow the new name: one phone, one name', async () => {
    const { g, s } = await world();
    const phone = await playerPhone(g, 'Blair');
    expect((await phone.call('POST', `/api/sessions/${s.id}/join`, {}, H)).status).toBe(200);
    await g.organizer.call('PUT', `/api/admin/sessions/${s.id}/booking`, { bookingStatus: 'booked' });
    expect((await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: true }, H)).status).toBe(200);
    // Alex's own line about Blair keeps the name inside its details.
    await g.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: g.byName.Blair, paid: false });
    expect((await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: true }, H)).status).toBe(200);
    // The rename.
    const r = await rename(g, 'Blair', 'Blake');
    expect(r.status, r.text).toBe(200);
    // The same phone, now acting under the new name (as it does after a rename).
    const phone2 = await playerPhone(g, 'Blair');
    expect((await phone2.call('POST', `/api/sessions/${s.id}/paid`, { paid: false }, H)).status).toBe(200);
    const ls = lines(g);
    expect(ls.filter((l) => l.actor_label === 'Blair')).toEqual([]);
    expect(ls.filter((l) => l.device_tag === TAG).map((l) => l.actor_label)).toEqual(['Blake', 'Blake', 'Blake', 'Blake']);
    expect(ls.some((l) => /"player":"Blair"/.test(l.details_json))).toBe(false);
    const d = await dash(g);
    expect(d.actingOthers).toEqual([]);
    const text = (d.audit as any[]).map((e) => activityText(e, 'America/Detroit', 'Alex'));
    expect(text.some((t) => t.includes('Blair'))).toBe(false);
    expect(text.some((t) => t.includes('Blake'))).toBe(true);
  });

  it('only this player: another player with a similar name, and a rename to the same name, change nothing', async () => {
    const { g, s } = await world();
    for (const n of ['Blair', 'Casey']) expect((await (await playerPhone(g, n)).call('POST', `/api/sessions/${s.id}/join`, {})).status).toBe(200);
    const before = lines(g).map((l) => l.actor_label);
    expect((await rename(g, 'Blair', 'Blair')).status).toBe(200);
    expect(lines(g).filter((l) => l.action !== 'player_updated').map((l) => l.actor_label)).toEqual(before);
    expect((await rename(g, 'Blair', 'Blake')).status).toBe(200);
    expect(lines(g).filter((l) => l.action === 'player_join').map((l) => l.actor_label).sort()).toEqual(['Blake', 'Casey']);
  });

  it('"organizer as <name>" lines follow too, and no other group is touched', async () => {
    const { g } = await world();
    const raw = g.app.db.raw;
    const gid = (raw.prepare('SELECT id FROM groups LIMIT 1').get() as { id: string }).id;
    const ins = raw.prepare("INSERT INTO admin_audit_log (id, group_id, session_id, actor_label, action, details_json, created_at) VALUES (?, ?, NULL, ?, 'player_join', ?, '2026-11-01T00:00:00.000Z')");
    raw.prepare("INSERT INTO groups (id, name, timezone, group_key, admin_pin_hash, created_at) VALUES ('other', 'Other', 'America/Detroit', 'otherkey', 'x', '2026-01-01T00:00:00.000Z')").run();
    ins.run('a1', gid, 'organizer as Blair', '{"player":"Blair"}');
    ins.run('a2', 'other', 'Blair', '{"player":"Blair"}');
    expect((await rename(g, 'Blair', 'Blake')).status).toBe(200);
    const row = (id: string) => raw.prepare('SELECT actor_label, details_json FROM admin_audit_log WHERE id = ?').get(id) as { actor_label: string; details_json: string };
    expect(row('a1')).toEqual({ actor_label: 'organizer as Blake', details_json: '{"player":"Blake"}' });
    expect(row('a2')).toEqual({ actor_label: 'Blair', details_json: '{"player":"Blair"}' });
  });
});

describe('Didn’t pay: taking back an I paid for 5 minutes', () => {
  async function paidWorld() {
    const w = await world();
    const phone = await playerPhone(w.g, 'Blair');
    expect((await phone.call('POST', `/api/sessions/${w.s.id}/join`, {})).status).toBe(200);
    await w.g.organizer.call('PUT', `/api/admin/sessions/${w.s.id}/booking`, { bookingStatus: 'booked' });
    expect((await phone.call('POST', `/api/sessions/${w.s.id}/paid`, { paid: true, via: 'venmo' })).status).toBe(200);
    const mine = async () => ((await phone.call('GET', '/api/group')).data.sessions as any[]).find((x) => x.id === w.s.id)?.mine;
    const seat = () => w.g.app.db.raw.prepare('SELECT payment_status, self_paid_at FROM session_players WHERE session_id = ? AND player_id = ?').get(w.s.id, w.g.byName.Blair) as Record<string, any>;
    const checks = async () => payChecksShown(((await dash(w.g)).payChecks ?? []) as PayCheck[], w.g.app.now);
    return { ...w, phone, mine, seat, checks };
  }

  it('the rule: open for 5 minutes from the tap, then gone', () => {
    const until = takeBackUntil('2026-12-15T20:00:00.000Z')!;
    expect(until).toBe('2026-12-15T20:05:00.000Z');
    expect(takeBackOpen(until, Date.parse('2026-12-15T20:04:59.000Z'))).toBe(true);
    expect(takeBackOpen(until, Date.parse('2026-12-15T20:05:00.000Z'))).toBe(false);
    expect(takeBackOpen(null, 0)).toBe(false);
  });

  it('after Open Venmo the card offers it; tapping it brings Pay back, and Alex’s Check card is gone', async () => {
    const { g, s, phone, mine, seat, checks } = await paidWorld();
    expect((await mine()).takeBackUntil).toBeTruthy();
    // Alex's Check card, 5 minutes later, would show; take it back at 4 minutes instead.
    g.app.advance(CHECK_AFTER_MS - 60_000);
    expect((await mine()).takeBackUntil).toBeTruthy();
    const r = await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: false });
    expect(r.status, r.text).toBe(200);
    expect(seat()).toMatchObject({ payment_status: 'unpaid', self_paid_at: null });
    expect(await mine()).toMatchObject({ paymentStatus: 'unpaid', oweCents: 1400 });
    expect((await mine()).takeBackUntil).toBeUndefined();
    g.app.advance(CHECK_AFTER_MS);
    expect(await checks()).toEqual([]);
  });

  it('after 5 minutes the link is gone from the card (the page decides); Alex’s Check card shows', async () => {
    const { g, mine, checks } = await paidWorld();
    g.app.advance(CHECK_AFTER_MS);
    expect((await mine()).takeBackUntil).toBeUndefined();
    expect((await checks()).map((c) => c.name)).toEqual(['Blair']);
  });

  it('a confirmed payment (Alex’s Paid) can never be undone by this tap, a stale page included', async () => {
    const { g, s, phone, mine, seat } = await paidWorld();
    expect((await g.organizer.call('POST', `/api/admin/sessions/${s.id}/payment`, { playerId: g.byName.Blair, paid: true })).status).toBe(200);
    expect(seat().self_paid_at).toBeNull();
    expect((await mine()).takeBackUntil).toBeUndefined();
    const r = await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: false });
    expect(r.status).toBe(409);
    expect(r.text).toContain('organizer_marked');
    expect(seat().payment_status).toBe('paid');
  });

  it('Pays another way: no link on the card, their I paid flow is unchanged', async () => {
    const w = await world();
    expect((await w.g.organizer.call('PUT', `/api/admin/players/${w.g.byName.Blair}/pays-another-way`, { on: true })).status).toBe(200);
    const phone = await playerPhone(w.g, 'Blair');
    await phone.call('POST', `/api/sessions/${w.s.id}/join`, {});
    await w.g.organizer.call('PUT', `/api/admin/sessions/${w.s.id}/booking`, { bookingStatus: 'booked' });
    await phone.call('POST', `/api/sessions/${w.s.id}/paid`, { paid: true });
    const mine = ((await phone.call('GET', '/api/group')).data.sessions as any[]).find((x) => x.id === w.s.id).mine;
    expect(mine.takeBackUntil).toBeUndefined();
  });

  it('the race: the confirm lands between the read and the undo, the payment stays', async () => {
    const { g, s, seat } = await paidWorld();
    // Confirm directly in the database right before the undo's batch: the undo's own guard (self_paid_at IS NOT NULL) must refuse it.
    const raw = g.app.db.raw;
    const orig = g.app.db.prepare.bind(g.app.db);
    let fired = false;
    (g.app.db as any).prepare = (sql: string) => {
      if (!fired && /UPDATE session_players SET payment_status = CASE/.test(sql)) {
        fired = true;
        raw.prepare('UPDATE session_players SET self_paid_at = NULL WHERE session_id = ? AND player_id = ?').run(s.id, g.byName.Blair);
      }
      return orig(sql);
    };
    const phone = await playerPhone(g, 'Blair');
    const r = await phone.call('POST', `/api/sessions/${s.id}/paid`, { paid: false });
    expect(fired).toBe(true);
    expect(r.status, r.text).toBe(200);
    expect(seat().payment_status).toBe('paid');
  });
});

describe('History words', () => {
  it('a ticket I paid taken back reads plainly', () => {
    const e = { id: 'x', sessionId: null, sessionStartsAt: null, actorLabel: 'Casey', action: 'tournament_i_paid_undone', details: { player: 'Casey', tournament: 'Winter Classic', amountCents: 1600 }, createdAt: '2026-11-02T14:00:00.000Z' } as any;
    expect(activityText(e, 'America/Detroit', 'Alex')).toBe('Casey took back their I paid ($16) for a Winter Classic ticket');
  });
});

describe('Didn’t pay on the tournament ticket', () => {
  async function tour() {
    const w = await world();
    const { g } = w;
    expect((await g.organizer.call('PUT', '/api/admin/tournaments-switch', { on: true })).status).toBe(200);
    const created = await g.organizer.call('POST', '/api/admin/tournament', { name: 'Winter Classic', dates: ['2026-11-10', '2026-11-12'], ticketCents: 1600, creditCents: 1400, visibility: 'all' });
    const tid = created.data.id as string;
    const phone = await playerPhone(g, 'Casey');
    expect((await phone.call('POST', '/api/tournament/signup', { tournamentId: tid, level: 300, dates: ['2026-11-12'] })).status).toBe(200);
    expect((await g.organizer.call('PUT', `/api/admin/tournament/${tid}/date`, { date: '2026-11-12' })).status).toBe(200);
    const l = await phone.call('POST', '/api/tournament/lock', { tournamentId: tid, intent: 'lock', priceCents: 1600 });
    expect((await phone.call('POST', '/api/tournament/paid', { tournamentId: tid, cents: l.data.dueCents, via: 'venmo' })).status).toBe(200);
    const ticket = () => g.app.db.raw.prepare('SELECT * FROM tournament_tickets WHERE tournament_id = ? AND player_id = ?').get(tid, g.byName.Casey) as Record<string, any>;
    const mine = async () => ((await phone.call('GET', '/api/group')).data.tournament?.tickets?.mine ?? null) as Record<string, any> | null;
    return { ...w, tid, phone, ticket, mine };
  }
  it('the ticket card offers it, tapping it takes the I paid back and Alex’s card goes', async () => {
    const { g, tid, phone, ticket, mine } = await tour();
    expect((await mine())?.takeBackUntil).toBeTruthy();
    const r = await phone.call('POST', '/api/tournament/unpaid', { tournamentId: tid });
    expect(r.status, r.text).toBe(200);
    expect(r.data.changed).toBe(true);
    expect(ticket()).toMatchObject({ claim_cents: 0, paid_cents: 0 });
    expect((await mine())?.takeBackUntil).toBeUndefined();
    g.app.advance(CHECK_AFTER_MS);
    expect(payChecksShown(((await dash(g)).payChecks ?? []) as PayCheck[], g.app.now)).toEqual([]);
    // A second tap changes nothing.
    expect((await phone.call('POST', '/api/tournament/unpaid', { tournamentId: tid })).data.changed).toBe(false);
  });
  it('after 5 minutes, or once Alex answered Paid, it changes nothing', async () => {
    const a = await tour();
    a.g.app.advance(CHECK_AFTER_MS);
    expect((await a.phone.call('POST', '/api/tournament/unpaid', { tournamentId: a.tid })).data.changed).toBe(false);
    expect(a.ticket().claim_cents).toBe(1600);
    const b = await tour();
    expect((await b.g.organizer.call('POST', `/api/admin/tournament/${b.tid}/ticket`, { playerId: b.g.byName.Casey, action: 'confirm', cents: 1600 })).status).toBe(200);
    expect((await b.phone.call('POST', '/api/tournament/unpaid', { tournamentId: b.tid })).data.changed).toBe(false);
    expect(b.ticket()).toMatchObject({ claim_cents: 0, paid_cents: 1600 });
  });
});
