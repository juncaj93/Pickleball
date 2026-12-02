// Zip 10's "Card cleanup", locked on for good in Zip 113: no waitlist and no Max players cap, no switch, no kill switch, no test link.
// Prices with 11 and 12 players (normal and 1.5 hour games), the 13th refused, an old waitlisted row, and the credit chain with 11 and 12
// players, all through the real API with real dollars. The card look is checked by the browser tests (e2e/zip10.cjs, e2e/zip113.cjs).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alertMessage } from '../shared/alerts';
import { activityText } from '../shared/activity';
import { finalPrice, creditBack } from '../shared/pricing';
import { gameFinalPrice, gamePrice } from '../shared/gameLength';
import { DEFAULT_SETTINGS } from '../shared/settings';
import { wantInSubline } from '../shared/time';
import { MAX_PLAYERS_LIMIT } from '../shared/spots';
import { DB_LIMIT_MESSAGE } from '../shared/zip10';
import { DAY, playerPhone, setupGroup } from './harness';

type Ctx = Awaited<ReturnType<typeof setupGroup>> & { byName: Record<string, string> };
type Phone = Awaited<ReturnType<typeof playerPhone>>;
const MORE = ['Gale', 'Harper', 'Indy', 'Jules', 'Kit', 'Lee', 'Max', 'Nico'];

async function group(): Promise<Ctx> {
  const ctx = (await setupGroup()) as Ctx;
  ctx.app.now = Date.parse('2026-11-06T15:00:00.000Z');
  for (const name of MORE) await ctx.organizer.call('POST', '/api/admin/players', { name, phone: null });
  // The organizer is not one of the players, so N is just the players.
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Robin' });
  const dash = await ctx.organizer.call('GET', '/api/admin/dashboard');
  ctx.byName = Object.fromEntries(dash.data.players.map((p: { name: string; id: string }) => [p.name, p.id]));
  return ctx;
}
const ALL = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie', ...MORE];
const dashboard = async (ctx: Ctx, headers: Record<string, string> = {}) => (await ctx.organizer.call('GET', '/api/admin/dashboard', undefined, headers)).data;
const game = async (ctx: Ctx, id: string) => (await dashboard(ctx)).sessions.find((s: any) => s.id === id);
const potOf = async (ctx: Ctx, name: string) => (await dashboard(ctx)).creditLedger.find((l: any) => l.playerId === ctx.byName[name])?.balanceCents ?? 0;
const phonesOf = async (ctx: Ctx) => {
  const out: Record<string, Phone> = {};
  for (const n of ALL) out[n] = await playerPhone(ctx, n);
  return out;
};
const upcoming = async (ctx: Ctx) => (await dashboard(ctx)).sessions.filter((s: any) => Date.parse(s.startsAt) > ctx.app.now && !s.state.flags.canceled);

/** An extra game on a day from now, 7:30 PM Eastern, `minutes` long. */
async function addGame(ctx: Ctx, daysAhead: number, minutes: number): Promise<string> {
  const day = new Date(ctx.app.now + daysAhead * DAY).toISOString().slice(0, 10);
  const startsAt = new Date(Date.parse(`${day}T00:30:00.000Z`) + DAY).toISOString();
  const endsAt = new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
  const res = await ctx.organizer.call('POST', '/api/admin/sessions', { startsAt, endsAt, note: null });
  expect(res.status, res.text).toBe(200);
  return (await dashboard(ctx)).sessions.find((x: any) => x.startsAt === startsAt).id;
}

describe('the pieces (shared)', () => {
  it('the database limit is 12 and the refusal at 13 never says "full" or "waitlist"', () => {
    expect(MAX_PLAYERS_LIMIT).toBe(12);
    expect(DB_LIMIT_MESSAGE).toMatch(/12/);
    expect(DB_LIMIT_MESSAGE).not.toMatch(/full|waitlist|standby/i);
  });

  it('Telegram: a drop never says "moved up from the waitlist"', () => {
    const base = {
      actor: { playerId: 'a', name: 'Ann' },
      before: [{ playerId: 'a', name: 'Ann' }, { playerId: 'b', name: 'Bo' }, { playerId: 'c', name: 'Cy' }, { playerId: 'd', name: 'Di' }],
      after: [{ playerId: 'b', name: 'Bo' }, { playerId: 'c', name: 'Cy' }, { playerId: 'd', name: 'Di' }, { playerId: 'e', name: 'Ed' }],
      startsAt: '2026-11-10T01:00:00.000Z',
      deadlineMs: Date.parse('2026-11-09T13:00:00.000Z'),
      nowMs: Date.parse('2026-11-09T20:00:00.000Z'),
      timezone: 'America/Detroit',
      prefs: { enabled: true, drop36: true, belowMin: true } as any,
    };
    const text = alertMessage(base)!;
    expect(text).not.toMatch(/waitlist/i);
    expect(text).toMatch(/Ann dropped out/);
    expect(text).toMatch(/4 in now\./);
  });

  it('the "Want in?" line never says waitlist: "You\u2019d make it 11", and at 12 only the count', () => {
    expect(wantInSubline(10, MAX_PLAYERS_LIMIT)).toBe("10 are in. You\u2019d make it 11.");
    expect(wantInSubline(11, MAX_PLAYERS_LIMIT)).toBe("11 are in. You\u2019d make it 12.");
    expect(wantInSubline(12, MAX_PLAYERS_LIMIT)).toBe('12 are in.');
  });

  it('old Activity lines for the removed Settings row still read', () => {
    const e = (action: string) => ({ action, actor: 'organizer', at: '2026-11-06T15:00:00.000Z', details: {}, sessionStartsAt: null }) as any;
    expect(activityText(e('card_cleanup_on'), 'America/Detroit', 'Alex')).toMatch(/switched “Card cleanup” on/);
    expect(activityText(e('card_cleanup_off'), 'America/Detroit', 'Alex')).toMatch(/switched “Card cleanup” off/);
  });

  it('every rule in src/zip10.css is under html:root (on for everyone, the same weight as the old attribute)', () => {
    const css = readFileSync(new URL('../src/zip10.css', import.meta.url), 'utf8');
    const rules = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((r) => r.split('{')[0].trim())
      .filter((sel) => sel && !sel.startsWith('@'));
    expect(rules.length).toBeGreaterThan(20);
    for (const sel of rules) for (const part of sel.split(',')) expect(part.trim(), part).toMatch(/^(html:root|:root)(\s|$)/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/data-card-cleanup/);
  });

  it('the switch, its route, its kill switch and its test link are gone', () => {
    const files = ['../server/app.ts', '../server/admin.ts', '../server/auth.ts', '../src/lib.ts', '../src/pages/admin/SettingsTab.tsx'];
    for (const f of files) {
      const text = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(text, f).not.toMatch(/card-cleanup-switch|CardCleanupRow|X-Card-Cleanup|withCardCleanup|cardCleanupForAll/);
    }
  });
});

describe('prices with 11 and 12 players (the same formula past 10)', () => {
  it('normal game: floor(4 x $14 / N): 11 play $5 ($9 back), 12 play $4 ($10 back); the court ($48) stays covered', () => {
    expect(finalPrice(1400, 11)).toBe(500);
    expect(creditBack(1400, 11)).toBe(900);
    expect(finalPrice(1400, 12)).toBe(400);
    expect(creditBack(1400, 12)).toBe(1000);
    expect(11 * 500).toBeGreaterThanOrEqual(4800);
    expect(12 * 400).toBeGreaterThanOrEqual(4800);
  });

  it('1.5 hour game (Zip 9 table, above 10 pays the 10 price): 11 and 12 play $4 each ($7 back); the $36 court stays covered', () => {
    const p = gamePrice({ startsAt: '2026-11-12T00:30:00.000Z', endsAt: '2026-11-12T02:00:00.000Z' }, DEFAULT_SETTINGS, true);
    expect(p.flatCents).toBe(1100);
    expect(gameFinalPrice(p, 11)).toBe(400);
    expect(gameFinalPrice(p, 12)).toBe(400);
    expect(11 * 400).toBeGreaterThanOrEqual(3600);
  });
});

describe('no cap, no waitlist (for good)', () => {
  it('11 and 12 join as normal players (credit on like anyone), the 13th gets the plain refusal, never a waitlist', async () => {
    const ctx = await group();
    const d0 = await dashboard(ctx);
    expect(d0).not.toHaveProperty('cardCleanup');
    expect(d0).not.toHaveProperty('cardCleanupForAll');
    expect((await ctx.organizer.call('PUT', '/api/admin/card-cleanup-switch', { on: true })).status).toBe(404);
    const phones = await phonesOf(ctx);
    const [s] = await upcoming(ctx);
    for (const n of ALL.slice(0, 12)) {
      const r = await phones[n].call('POST', `/api/sessions/${s.id}/join`, {});
      expect(r.status, r.text).toBe(200);
      expect(r.data.result).toBe('confirmed');
    }
    const view = (await phones.Alex.call('GET', '/api/group')).data.sessions.find((x: any) => x.id === s.id);
    expect(view.confirmed).toHaveLength(12);
    expect(view).toMatchObject({ countText: '12 in', atLimit: true });
    // The old page's fields, always the same harmless values (a phone with the app open across the deploy reads them; fresh review).
    expect(view).toMatchObject({ waitlist: [], full: false, joinAs: 'in' });
    const mineView = (await phones.Alex.call('GET', '/api/group')).data.sessions.find((x: any) => x.id === s.id).mine;
    expect(mineView).toMatchObject({ waitlistPosition: null, promotion: null });
    const adminView = (await dashboard(ctx)).sessions.find((x: any) => x.id === s.id);
    expect(adminView.waitlistCount).toBe(0);
    expect(adminView.roster[0]).toMatchObject({ waitlistPosition: null, promotionReason: null, promotionNotifiedAt: null });
    const thirteenth = await phones[ALL[12]].call('POST', `/api/sessions/${s.id}/join`, {});
    expect(thirteenth.status).toBe(409);
    expect(thirteenth.data).toMatchObject({ error: 'game_limit' });
    expect(thirteenth.text).toContain(DB_LIMIT_MESSAGE);
    // Zip 76: the refusal names the organizer from Settings; the 13th's card says Full (no I'm in that always fails).
    expect(thirteenth.data.message).toMatch(/ Ask [A-Z][a-z]+\.$/);
    expect((await phones[ALL[12]].call('GET', '/api/group')).data.sessions.find((x: any) => x.id === s.id).atLimit).toBe(true);
    // Nobody was put on a waitlist, and the organizer's own In is refused the same way.
    const rows = ctx.app.db.raw.prepare("SELECT COUNT(*) AS n FROM session_players WHERE session_id = ? AND status = 'waitlisted'").get(s.id) as { n: number };
    expect(rows.n).toBe(0);
    const g = await game(ctx, s.id);
    expect(g.state.flags).not.toHaveProperty('full');
    // Every one of the 12 owes $14 up front.
    for (const r of g.roster.filter((x: any) => x.status === 'confirmed')) expect(r.owesCents).toBe(1400);
    // The organizer cannot give a 13th spot or move anyone to a waitlist.
    const give = await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/roster`, { playerId: ctx.byName[ALL[12]], action: 'confirm' });
    expect(give.status).toBe(409);
    expect(give.data.error).toBe('game_limit');
    const toWait = await ctx.organizer.call('POST', `/api/admin/sessions/${s.id}/roster`, { playerId: ctx.byName.Alex, action: 'waitlist' });
    expect(toWait.status).toBe(400);
    // A drop at 12 moves nobody in (there is nobody waiting) and the game is 11.
    expect((await phones.Alex.call('POST', `/api/sessions/${s.id}/withdraw`, {})).status).toBe(200);
    expect((await game(ctx, s.id)).roster.filter((r: any) => r.status === 'confirmed')).toHaveLength(11);
    // Now the 13th person fits.
    expect((await phones[ALL[12]].call('POST', `/api/sessions/${s.id}/join`, {})).data.result).toBe('confirmed');
  });

  it('a Settings save keeps the saved Max players as it was (no longer used for seats, never overwritten)', async () => {
    const ctx = await group();
    const d = await dashboard(ctx);
    expect(d.group.settings.maxPlayers).toBe(10);
    const save = await ctx.organizer.call('PUT', '/api/admin/group', { settings: d.group.settings });
    expect(save.status, save.text).toBe(200);
    const row = ctx.app.db.raw.prepare('SELECT settings_json FROM groups').get() as { settings_json: string };
    expect(JSON.parse(row.settings_json).maxPlayers).toBe(10);
    expect(JSON.parse(row.settings_json)).not.toHaveProperty('noCap');
  });

  it('an old waitlisted row (none on live) reads as not in: I\u2019m in takes a seat like anyone, and nobody is ever moved in by a drop', async () => {
    const ctx = await group();
    const phones = await phonesOf(ctx);
    const [s] = await upcoming(ctx);
    for (const n of ALL.slice(0, 5)) await phones[n].call('POST', `/api/sessions/${s.id}/join`, {});
    const id = ctx.byName[ALL[5]];
    ctx.app.db.raw
      .prepare("INSERT INTO session_players (id, session_id, player_id, status, claimed_at, claim_seq, payment_status, updated_at) VALUES ('legacy-row', ?, ?, 'waitlisted', ?, 99, 'not_applicable', ?)")
      .run(s.id, id, new Date(ctx.app.now).toISOString(), new Date(ctx.app.now).toISOString());
    const v = (await phones[ALL[5]].call('GET', '/api/group')).data.sessions.find((x: any) => x.id === s.id);
    expect(v.mine).toBeNull();
    // A drop moves nobody in.
    expect((await phones.Alex.call('POST', `/api/sessions/${s.id}/withdraw`, {})).status).toBe(200);
    expect((await game(ctx, s.id)).roster.filter((r: any) => r.status === 'confirmed')).toHaveLength(4);
    // Their own I'm in is a normal seat.
    const r = await phones[ALL[5]].call('POST', `/api/sessions/${s.id}/join`, {});
    expect(r.data.result).toBe('confirmed');
    expect((await game(ctx, s.id)).roster.filter((x: any) => x.status === 'confirmed')).toHaveLength(5);
  });
});

describe('credit chain with 11 and 12 players, normal and 1.5 hour games', () => {
  it('$14 at 12, then credit + cash at 11, then a 1.5 hour game at 12 and at 11: every overpayment comes back, nothing lost', async () => {
    const ctx = await group();
    await ctx.organizer.call('PUT', '/api/admin/short-games-switch', { on: true });
    const phones = await phonesOf(ctx);
    const P = 'Blair';
    const others = ALL.filter((n) => n !== P);
    const g1 = await addGame(ctx, 3, 120);
    const g2 = await addGame(ctx, 5, 120);
    const g3 = await addGame(ctx, 7, 90);
    const g4 = await addGame(ctx, 9, 90);
    // players, flat, final price, credit used at I'm in, cash, credit back, pot after (cents)
    const plan = [
      { id: g1, players: 12, flat: 1400, price: 400, creditUsed: 0, cash: 1400, back: 1000, pot: 1000 },
      { id: g2, players: 11, flat: 1400, price: 500, creditUsed: 1000, cash: 400, back: 900, pot: 900 },
      { id: g3, players: 12, flat: 1100, price: 400, creditUsed: 900, cash: 200, back: 700, pot: 700 },
      { id: g4, players: 11, flat: 1100, price: 400, creditUsed: 700, cash: 400, back: 700, pot: 700 },
    ];
    let cash = 0;
    let prices = 0;
    const report: string[] = [];
    for (const [i, step] of plan.entries()) {
      const join = await phones[P].call('POST', `/api/sessions/${step.id}/join`, {});
      expect(join.status, join.text).toBe(200);
      expect(join.data.creditCents ?? 0, `game ${i + 1}: credit at I’m in`).toBe(step.creditUsed);
      let me = (await game(ctx, step.id)).roster.find((r: any) => r.name === P);
      expect(me.owesCents, `game ${i + 1}: owes`).toBe(step.flat - step.creditUsed);
      for (const n of others.slice(0, step.players - 1)) {
        const r = await phones[n].call('POST', `/api/sessions/${step.id}/join`, {});
        expect(r.data.result, `${n} game ${i + 1}`).toBe('confirmed');
        const o = (await game(ctx, step.id)).roster.find((x: any) => x.name === n);
        if (o.paymentStatus !== 'paid') await ctx.organizer.call('POST', `/api/admin/sessions/${step.id}/payment`, { playerId: ctx.byName[n], paid: true });
      }
      if (step.cash > 0) await ctx.organizer.call('POST', `/api/admin/sessions/${step.id}/payment`, { playerId: ctx.byName[P], paid: true });
      me = (await game(ctx, step.id)).roster.find((r: any) => r.name === P);
      expect(me).toMatchObject({ paymentStatus: 'paid', owesCents: 0, paymentAmountCents: step.flat });
      const s = await game(ctx, step.id);
      ctx.app.now = Date.parse(s.endsAt) + 10 * 60_000;
      const fin = await ctx.organizer.call('POST', `/api/admin/sessions/${step.id}/finalize`, { everyone: true });
      expect(fin.status, fin.text).toBe(200);
      const after = await game(ctx, step.id);
      expect(after.finalized, `game ${i + 1}`).toMatchObject({ priceCents: step.price, playedCount: step.players });
      expect(after.roster.find((r: any) => r.name === P).creditBackCents ?? 0, `game ${i + 1}: back`).toBe(step.back);
      expect(await potOf(ctx, P), `game ${i + 1}: pot`).toBe(step.pot);
      expect(step.creditUsed + step.cash - step.price).toBe(step.back);
      // Everyone else paid the flat price in cash: exactly flat - price came back to each.
      for (const n of others.slice(0, step.players - 1)) expect(after.roster.find((r: any) => r.name === n).creditBackCents ?? 0, `${n}`).toBe(step.flat - step.price);
      cash += step.cash;
      prices += step.price;
      report.push(`Game ${i + 1} (${step.flat === 1100 ? '1.5 hours' : '2 hours'}): ${step.players} play, $${step.price / 100} each. Credit $${step.creditUsed / 100} + cash $${step.cash / 100}; back $${step.back / 100}; credit after $${step.pot / 100}.`);
      // The others start the next game with no credit, so only Blair carries credit forward.
      for (const n of others) {
        const p = await potOf(ctx, n);
        if (p > 0) {
          expect((await phones[n].call('POST', '/api/me/refund-request', { cents: p })).status).toBe(200);
          const req = (await dashboard(ctx)).refundRequests.find((x: any) => x.playerId === ctx.byName[n]);
          expect((await ctx.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'refunded' })).status).toBe(200);
        }
      }
    }
    // Cash in = prices + what is left as credit.
    expect(cash).toBe(1400 + 400 + 200 + 400);
    expect(prices).toBe(400 + 500 + 400 + 400);
    expect(cash).toBe(prices + (await potOf(ctx, P)));
    console.log(`CREDIT CHAIN 11 and 12 (${P}):\n${report.join('\n')}\nCash $${cash / 100} = prices $${prices / 100} + credit left $${(await potOf(ctx, P)) / 100}.`);
  });
});
