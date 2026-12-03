import { describe, expect, it } from 'vitest';

// Zip 119 with Zip 118 live (Alex, Dec 3): no offer while someone is late. A held game keeps its round open, so the night cannot promise
// more games; the offer comes back on They're here (or Not coming), and Yes works again. Built on the preview stages of 118 (Locked doubles,
// fast night, Round 3) and 89 (Americano ahead), with the preview's names.

const NAMES = ['Alex', 'Parker', 'Rowan', 'Sage', 'Christopher Vanderberg', 'Vic', 'Wren', 'Zoe', 'Quinn', 'Reese'];

async function preview(stageName: string, nowIso: string) {
  const { setupGroup } = await import('./harness');
  const ctx = await setupGroup();
  await ctx.organizer.call('PUT', '/api/admin/group', { organizerName: 'Alex' });
  ctx.app.env.PREVIEW_CALM = 'on';
  for (const n of NAMES) await ctx.organizer.call('POST', '/api/admin/players', { name: n });
  ctx.app.now = Date.parse(nowIso);
  const r = await ctx.organizer.call('POST', '/api/admin/tournament-test', { stage: stageName });
  expect(r.status, r.text).toBe(200);
  const id = r.data.id as string;
  const view = async () => {
    const t = (await ctx.organizer.call('GET', '/api/admin/dashboard')).data.tournament;
    return t.format === 'americano' ? t.rounds : t.day;
  };
  const tap = (body: Record<string, unknown>) => ctx.organizer.call('POST', `/api/admin/tournament/${id}/games`, body);
  return { view, tap };
}

describe('zip 119 + 118: the offer waits while someone is late', () => {
  for (const [label, stage, nowIso] of [
    ['Locked doubles, 5 teams, fast night (Round 3)', 'zip118_fast1', '2026-11-13T01:30:00.000Z'],
    ['Americano ahead', 'zip89_am_ahead', '2026-11-13T01:15:00.000Z'],
  ] as const) {
    it(`${label}: marked late, no offer (Yes refused); They're here, the offer is back and Yes works`, async () => {
      const { view, tap } = await preview(stage, nowIso);
      const before = await view();
      expect(before.bonus).toMatchObject({ kind: 'round' });
      const key = before.bonus.key as string;
      // Someone with a game still to start and not on a court now (so nothing steps off a court).
      const onCourt = new Set(
        (before.games as any[])
          .filter((g) => g.started && !g.winner && !g.skipped)
          .flatMap((g) => [g.a?.seat, g.b?.seat, ...(g.a?.ids ?? []), ...(g.b?.ids ?? []), ...(g.players ?? [])]),
      );
      const seatOf = new Map(((before.teams ?? []) as any[]).map((x) => [x.id, x.seat]));
      const who = (before.late.choices as any[]).find((c) => !onCourt.has(seatOf.get(c.unit) ?? c.unit)) ?? before.late.choices[0];
      expect((await tap({ action: 'late', unit: who.unit })).status).toBe(200);
      const late = await view();
      expect(late.late.now.map((x: any) => x.unit)).toEqual([who.unit]);
      expect(late.bonus).toBeUndefined();
      expect((await tap({ action: 'bonus', key })).status).toBe(409);
      expect((await tap({ action: 'here', unit: who.unit })).status).toBe(200);
      const back = await view();
      expect(back.late.now).toEqual([]);
      expect(back.bonus).toMatchObject({ kind: 'round', key });
      expect((await tap({ action: 'bonus', key })).status).toBe(200);
    }, 60_000);
  }
});
