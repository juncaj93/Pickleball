// Zip 178 (🎾178.saved-x): an alert closed with an X or Dismiss stays closed on every phone, saved per player.
import { describe, expect, it } from 'vitest';
import { playerPhone, setupGroup } from './harness';

type Ctx = Awaited<ReturnType<typeof setupGroup>>;
const PATH = '/api/me/alerts-dismiss';
const dismissed = async (c: { call: (m: string, p: string, b?: unknown, h?: Record<string, string>) => Promise<any> }, headers: Record<string, string> = {}) =>
  (await c.call('GET', '/api/group', undefined, headers)).data.dismissed ?? [];
const rows = (ctx: Ctx) => ctx.app.db.raw.prepare('SELECT player_id, alert_key, at FROM alert_dismissals ORDER BY alert_key').all() as { player_id: string; alert_key: string; at: string }[];

describe('closed alerts are saved per player', () => {
  it('two phones for one player agree; another player is not touched; a different alert is not on the list', async () => {
    const ctx = await setupGroup();
    const one = await playerPhone(ctx, 'Blair');
    const two = await playerPhone(ctx, 'Blair');
    const casey = await playerPhone(ctx, 'Casey');
    const before = (await two.call('GET', '/api/group/version')).data.v;
    expect(await dismissed(two)).toEqual([]);
    expect((await one.call('POST', PATH, { keys: ['adjust:2026-10-26T12:00:00.000Z:500'] })).status).toBe(200);
    expect(await dismissed(two)).toEqual(['adjust:2026-10-26T12:00:00.000Z:500']);
    expect(await dismissed(casey)).toEqual([]);
    // The open second phone hears about it through the usual "did anything change?" check.
    expect((await two.call('GET', '/api/group/version')).data.v).not.toBe(before);
    // A second tap, or two phones at once, write nothing more.
    await two.call('POST', PATH, { keys: ['adjust:2026-10-26T12:00:00.000Z:500'] });
    expect(rows(ctx)).toHaveLength(1);
  });

  it('View as saves it under the player being viewed, never under the organizer; it needs the organizer sign-in', async () => {
    const ctx = await setupGroup();
    const headers = { 'X-View-As': ctx.byName.Casey };
    expect((await ctx.organizer.call('POST', PATH, { keys: ['fee:abc'] }, headers)).status).toBe(200);
    expect(rows(ctx).map((r) => r.player_id)).toEqual([ctx.byName.Casey]);
    const casey = await playerPhone(ctx, 'Casey');
    expect(await dismissed(casey)).toEqual(['fee:abc']);
    expect(await dismissed(ctx.organizer, headers)).toEqual(['fee:abc']);
    // A player cannot close somebody else's alerts.
    const blair = await playerPhone(ctx, 'Blair');
    expect((await blair.call('POST', PATH, { keys: ['fee:def'] }, headers)).status).toBe(401);
    expect(rows(ctx)).toHaveLength(1);
  });

  it('refuses a bad list and a phone with no name; rows older than 90 days go when a new one is saved', async () => {
    const ctx = await setupGroup();
    const blair = await playerPhone(ctx, 'Blair');
    for (const keys of [undefined, [], [''], [5], ['x'.repeat(201)], Array(401).fill('a')]) expect((await blair.call('POST', PATH, { keys })).status).toBe(400);
    const nobody = ctx.app.client();
    nobody.groupKey = ctx.groupKey;
    expect((await nobody.call('POST', PATH, { keys: ['fee:a'] })).status).toBe(401);
    await blair.call('POST', PATH, { keys: ['fee:old'] });
    ctx.app.now += 91 * 86_400_000;
    await blair.call('POST', PATH, { keys: ['fee:new'] });
    expect(rows(ctx).map((r) => r.alert_key)).toEqual(['fee:new']);
  });

  it('View as gets the list for its demo copy (the backup file leaves it out)', async () => {
    const ctx = await setupGroup();
    const blair = await playerPhone(ctx, 'Blair');
    await blair.call('POST', PATH, { keys: ['fee:abc'] });
    const extras = (await ctx.organizer.call('GET', '/api/admin/demo-extras')).data;
    expect(extras.dismissals).toEqual([expect.objectContaining({ player_id: ctx.byName.Blair, alert_key: 'fee:abc' })]);
  });
});
