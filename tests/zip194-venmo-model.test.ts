// Zip 194 (🎾194.audit): random Venmo payments and random taps, checked against a separate count of the money. Whatever comes in (the site's own
// notes for one game or two, pickle and tournament words, pizza, a stranger, somebody with the same first name, the same email twice) and
// whatever is tapped (Apply, Ignore, Undo ignore, Not pickleball, Mark paid by hand):
//   - an email marks exactly its own amount, for the player its note or its sender means, or nothing at all;
//   - Apply adds exactly the payment's amount to one player, Not pickleball takes exactly that off;
//   - no payment ever counts twice, and an answered payment has no card on Home while Settings says paid or ignored.
// More: VENMO_SEEDS=300 npx vitest run tests/zip194-venmo-model.test.ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { world } from './zip175-world';

const HOUR = 3600_000;
// Two Ryans; the rest have a name of their own.
const VENMO: Record<string, string> = { Blair: 'Blair Stone', Casey: 'Casey Moss', Devon: 'Devon Hale', 'Ryan S': 'Ryan Smith', 'Ryan Jones': 'Ryan Jones' };
const NAMES = Object.keys(VENMO);
const WORDS = ['🥒', 'pickle', 'pickleball', 'Pickle ball!', 'tourney', '🏓', 'pizza', '', 'thanks', 'pickleball for Blair', 'rent 🎾'];
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
export const tally: Record<string, number> = {};

async function story(seed: number, steps: number) {
  const rand = rng(seed);
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(rand() * l.length)];
  const w = await world({ players: ['Ryan S', 'Ryan Jones'] });
  const db = w.app.db.raw;
  const games = w.games.slice(0, 3);
  const log: string[] = [];
  const say = () => `seed ${seed}: ${log.join(' | ')}`;
  // Most are in most games from the start, so most payments are for something.
  for (const [i, g] of games.entries()) for (const n of NAMES) if (rand() < 0.75) (log.push(`${n} in ${i}`), await w.join(g.id, n));
  /** Each player's real money by the site: credit plus what is on every seat. An I paid nobody confirmed is not money. */
  const moneyOf = (d: any) =>
    Object.fromEntries(
      NAMES.map((n) => [
        n,
        w.pot(n) +
          d.sessions.reduce((a: number, s: any) => {
            const r = s.roster.find((x: any) => x.name === n);
            if (!r || r.refundedAt) return a;
            const claim = !!db.prepare('SELECT 1 AS x FROM session_players WHERE session_id = ? AND player_id = ? AND self_paid_at IS NOT NULL').get(s.id, w.byName[n]);
            return a + (r.paymentStatus === 'paid' && !claim ? r.paymentAmountCents - r.creditBackCents : r.creditCents + (claim ? r.paymentAmountCents - r.creditCents - r.dropClaimCents : r.paidEarlierCents));
          }, 0),
      ]),
    ) as Record<string, number>;
  const moved = (a: Record<string, number>, b: Record<string, number>) => NAMES.filter((n) => a[n] !== b[n]).map((n) => [n, b[n] - a[n]] as const);
  const owed = (d: any, n: string, sid: string): number => d.sessions.find((s: any) => s.id === sid)?.roster.find((r: any) => r.name === n)?.owesCents ?? 0;
  const count = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);

  for (let i = 0; i < steps; i++) {
    w.app.now += Math.floor(rand() * 90) * 60_000 + 1000;
    if (w.app.now > Date.parse(games[0].startsAt) - 14 * HOUR) w.app.now = Date.parse(games[0].startsAt) - 14 * HOUR + i * 1000;
    const before = await w.dash();
    const was = moneyOf(before);
    const n = pick(NAMES);
    const g = pick(games);
    const at = games.indexOf(g);
    const inn = before.sessions.find((s: any) => s.id === g.id).roster.some((r: any) => r.name === n && r.status === 'confirmed');
    const roll = rand();
    const row = (await w.rows())[rand() < 0.7 ? 0 : 1];
    const id = row?.id;
    if (roll < 0.22) {
      if (inn) continue;
      log.push(`${n} in ${at}`);
      await w.join(g.id, n);
      expect(moved(was, moneyOf(await w.dash())), say()).toEqual([]);
    } else if (roll < 0.28 && inn) {
      log.push(`${n} guest ${at}`);
      await w.organizer.call('POST', `/api/admin/sessions/${g.id}/guest`, { playerId: w.byName[n], name: pick(['Sam', 'Kit']) });
    } else if (roll < 0.31) {
      const c = pick([300, 1400]);
      log.push(`${n} credit ${c}`);
      await w.credit(n, c);
    } else if (roll < 0.36 && inn && owed(before, n, g.id) > 0) {
      log.push(`${n} I paid ${at}`);
      await (await w.phone(n)).call('POST', `/api/sessions/${g.id}/paid`, { paid: true });
      expect(moved(was, moneyOf(await w.dash())), say()).toEqual([]);
    } else if (roll < 0.41 && inn && owed(before, n, g.id) > 0) {
      const c = owed(before, n, g.id);
      log.push(`${n} by hand ${at} ${c}`);
      await w.markPaid(g.id, n);
      expect(moved(was, moneyOf(await w.dash())), say()).toEqual([[n, c]]);
    } else if (roll < 0.72) {
      // An email. Its note names somebody (the site's own), or it is the payer's own words.
      const kind = rand();
      const other = games[(at + 1) % games.length];
      const two = [g, other].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const one = owed(before, n, g.id);
      const both = owed(before, n, two[0].id) + owed(before, n, two[1].id);
      const all = games.reduce((a, x) => a + owed(before, n, x.id), 0);
      const cents = pick([one || 1400, one || 1400, both || 2800, all || 1400, 1400, 2800, 1500, 700]);
      const days = two.map((x) => w.note(games.indexOf(x), n).replace(/^Pickleball /, '').replace(/ - .*$/, ''));
      const note = kind < 0.4 ? w.note(at, n) : kind < 0.55 ? `Pickleball ${days.join(', ')} - ${n}` : pick(WORDS);
      const from = rand() < 0.85 ? VENMO[n] : pick(['Vic Stranger', 'Blair Other', 'Ryan Moore', ...Object.values(VENMO)]);
      const shape = pick(['you', 'account'] as const);
      log.push(`${from} ${usd(cents)} "${note}"`);
      const mail = { from, amount: usd(cents), note, shape, txn: shape === 'you' ? String(5_000_000_000_000_000_000n + BigInt(seed * 1000 + i)) : `9AB${String(seed * 1000 + i).padStart(13, '0')}C` };
      const r = await w.send(mail);
      const now = moneyOf(await w.dash());
      const diff = moved(was, now);
      count(`email ${r.result}${r.reason ? ` ${r.reason}` : ''}`);
      if (r.result === 'marked_paid') {
        expect(diff, `${say()}: exactly its own money`).toEqual([[kind < 0.55 ? n : NAMES.find((x) => VENMO[x] === from), cents]]);
        const left = await w.dash();
        const dropped = games.reduce((a, x) => a + owed(before, diff[0][0], x.id) - owed(left, diff[0][0], x.id), 0);
        // What they said they sent (an I paid) was already off what they owe.
        expect(dropped, say()).toBeLessThanOrEqual(cents);
      } else expect(diff, `${say()}: ${r.result} ${r.reason} moves nothing`).toEqual([]);
      if (/pizza|^thanks$|^$|for Blair/.test(note)) expect(r.result, say()).not.toBe('marked_paid');
      // Forwarded twice: nothing more.
      if (rand() < 0.3) {
        expect((await w.send(mail)).result, say()).toBe('duplicate');
        expect(moved(now, moneyOf(await w.dash())), say()).toEqual([]);
      }
    } else if (id && roll < 0.84 && row.state !== 'paid') {
      const p = row.pick ?? (row.aside ? (await w.organizer.call('GET', `/api/admin/venmo/${id}`)).data.pick : null);
      const f = p?.fits?.length ? pick(p.fits as any[]) : null;
      if (!f) continue;
      log.push(`Apply ${usd(row.cents)} to ${f.name} ${f.label}`);
      const r = await w.act(id, { action: 'apply', playerId: f.playerId, sessionId: f.sessionId, alsoId: f.alsoId });
      count(`apply ${r.status}`);
      const diff = moved(was, moneyOf(await w.dash()));
      if (r.status === 200) expect(diff, say()).toEqual([[f.name, row.cents]]);
      else expect([r.status, diff], `${say()}: ${r.text}`).toEqual([409, []]);
      // Tapped again on another phone: never a second time.
      const now = moneyOf(await w.dash());
      await w.act(id, { action: 'apply', playerId: f.playerId, sessionId: f.sessionId, alsoId: f.alsoId });
      if (r.status === 200) expect(moved(now, moneyOf(await w.dash())), say()).toEqual([]);
    } else if (id && roll < 0.9) {
      const action = row.state === 'ignored' ? 'undo_ignore' : 'ignore';
      log.push(action);
      const r = await w.act(id, { action });
      count(`${action} ${r.status}`);
      expect(moved(was, moneyOf(await w.dash())), say()).toEqual([]);
    } else if (id && row.state === 'paid' && row.mine) {
      log.push(`Not pickleball ${usd(row.cents)}`);
      const r = await w.act(id, { action: 'not_pickleball' });
      count(`not pickleball ${r.status}`);
      const diff = moved(was, moneyOf(await w.dash()));
      if (r.status === 200) expect(diff.map(([, c]) => c), say()).toEqual([-row.cents]);
      else expect([r.status, diff], `${say()}: ${r.text}`).toEqual([409, []]);
    } else continue;

    // Home and Settings say the same.
    const cards = await w.cards();
    for (const r of await w.rows()) {
      const card = cards.some((c) => c.id === r.id);
      if (r.state !== 'open') expect(card, `${say()}: Settings says ${r.status}, so no card`).toBe(false);
    }
    const books = db.prepare(readFileSync('scripts/integrity-checks.sql', 'utf8')).get() as Record<string, number>;
    for (const [k, v] of Object.entries(books)) if (!k.startsWith('info_')) expect(Number(v), `${say()}: ${k}`).toBe(0);
  }
}

describe('Venmo payments, added up a second way', () => {
  const seeds = Number(process.env.VENMO_SEEDS ?? 10);
  const from = Number(process.env.VENMO_FROM ?? 1);
  for (let s = from; s < from + seeds; s++) it(`random payments ${s}`, () => story(s, 45), 90_000);
  it('the stories really happened', () => {
    if (process.env.MODEL_LOG) console.log(JSON.stringify(tally, null, 1));
    expect(tally['email marked_paid']).toBeGreaterThan(0);
  });
});
