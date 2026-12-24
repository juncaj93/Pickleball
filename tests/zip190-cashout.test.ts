// Zip 190 (🎾190.credit): the Telegram cash out message links to that request's card on admin Home, and the card is told when the
// player is marked "Pays another way". The money rules are the same.
import { describe, expect, it } from 'vitest';
import { isAdminPage, linkText } from '../server/telegram-links';
import { playerPhone, setupGroup, TestApp } from './harness';

describe('Zip 190: the link to the request', () => {
  it('a /admin?cashout link is a real link, the plain admin page is not', () => {
    expect(isAdminPage('https://x.test/admin?cashout=abc')).toBe(false);
    expect(isAdminPage('https://x.test/admin')).toBe(true);
    const url = 'https://x.test/admin?cashout=abc';
    const out = linkText(`Cash out: Sam wants $6 back. Open request: ${url}`, () => false, (u) => u === url);
    expect(out.text).toBe('Cash out: Sam wants $6 back. Open request');
    expect(out.entities).toEqual([{ type: 'text_link', offset: out.text.indexOf('Open request'), length: 'Open request'.length, url }]);
  });
});

describe('Zip 190: the request on admin Home', () => {
  it.each([
    ['a Venmo player', false],
    ['a player who pays another way', true],
  ])('%s', async (_who, another) => {
    const sent: any[] = [];
    const app = new TestApp();
    const ctx = await setupGroup(app);
    app.env = {
      ...app.env,
      TELEGRAM_BOT_TOKEN: 't',
      TELEGRAM_CHAT_ID: '1',
      SITE_URL: 'https://pickleball.juncaj.net',
      TELEGRAM_FETCH: (async (_u: unknown, init: { body: string }) => {
        sent.push(JSON.parse(init.body));
        return new Response('{}', { status: 200 });
      }) as never,
    };
    app.db.raw.exec(
      `INSERT INTO credit_ledger (id, group_id, player_id, kind, amount_cents, created_at, reason)
       SELECT 'pot', id, '${ctx.byName.Alex}', 'kept', 600, '2026-10-26T13:00:00.000Z', 'canceled' FROM groups`,
    );
    if (another) expect((await ctx.organizer.call('PUT', `/api/admin/players/${ctx.byName.Alex}/pays-another-way`, { on: true })).status).toBe(200);
    const alex = await playerPhone(ctx, 'Alex');
    expect((await alex.call('POST', '/api/me/refund-request', { cents: 600 })).status).toBe(200);
    await app.settle?.();
    const [req] = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.refundRequests;
    expect(req.paysAnotherWay).toBe(another ? true : undefined);
    const msg = sent.find((m) => m.text.startsWith('Cash out: '));
    expect(msg.text).toBe('Cash out: Alex wants $6 back. Open request');
    expect(msg.entities).toEqual([{ type: 'text_link', offset: msg.text.indexOf('Open'), length: 12, url: `https://pickleball.juncaj.net/admin?cashout=${req.id}` }]);
    // Mark refunded does what it always did: the credit is gone and the card closes.
    expect((await ctx.organizer.call('POST', `/api/admin/refund-requests/${req.id}`, { action: 'refunded', cents: 600 })).status).toBe(200);
    expect((await ctx.organizer.call('GET', '/api/admin/dashboard')).data.refundRequests).toEqual([]);
    expect((await alex.call('GET', '/api/group')).data.credit).toMatchObject({ balanceCents: 0, pending: null });
  });
});
