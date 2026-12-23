// Zip 183 (🎾183.quick tourney): the setup sheet the gear's Pickup tourney row opens (Alex's mocks 3 and 4). Its own file, fetched when a game's
// gear opens (src/pages/admin/QuickTourney.tsx), so Admin Home's first load does not carry it.
import { useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { QUICK, QUICK_FORMATS, QUICK_MIN_IN, type QuickFormat, quickNeeds, quickPeople, quickProblem, quickTight, quickTimes } from '../../../shared/quickTourney';
import { formatTime, localParts } from '../../../shared/time';
import { api, ApiError } from '../../lib';
import { Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './quick-setup.css';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : 'That did not work. Try again.');

const Check = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

export function SetupSheet({ ctx, s, onClose }: { ctx: AdminCtx; s: AdminSessionView; onClose: () => void }) {
  const toast = useToast();
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [format, setFormat] = useState<QuickFormat>('americano');
  const [busy, setBusy] = useState(false);
  const tz = ctx.d.group.timezone;
  // Everyone in the game, from the card's own roster: someone who joins or drops while this is open is there (ticked) or gone at once.
  const people = quickPeople(s.roster.filter((r) => r.status === 'confirmed').map((r) => ({ id: r.playerId, name: r.name, guests: (r.guests ?? []).filter((g) => g.status === 'confirmed').map((g) => g.name) })));
  const play = people.filter((p) => !out.has(p.key));
  const n = play.length;
  const from = Date.parse(s.startsAt);
  const nowMs = Date.parse(ctx.d.now);
  const p = localParts(from, tz);
  const gameStart = p.hour * 60 + p.minute;
  const time = quickTimes(gameStart, (Date.parse(s.endsAt) - from) / 60_000, gameStart + (nowMs - from) / 60_000);
  // Someone dropped while this was open: the same rule as the gear's row.
  const why = people.length < QUICK_MIN_IN ? `Needs ${QUICK_MIN_IN} or more in the game.` : quickProblem(format, n, time.minutes);
  const tight = quickTight(format, n, s.courts === 2 ? 2 : 1, time.start, time.minutes);
  const later = time.start === gameStart && nowMs < from;
  const flip = (key: string) =>
    setOut((cur) => {
      const next = new Set(cur);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  async function start() {
    if (busy || why) return;
    setBusy(true);
    try {
      await api('POST', '/api/admin/quick-tourney', { sessionId: s.id, format, play: play.map((x) => x.key) });
      await ctx.reload().catch(() => undefined);
      // Locked doubles and Pick your partner: this same sheet goes on to the teams.
      if (format !== 'americano') return;
      toast(later ? `Set. It starts with the game at ${formatTime(s.startsAt, tz)}` : 'Pickup tourney started');
      onClose();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      toast(errText(err), 'error');
      if (err instanceof ApiError && err.status === 409) void ctx.reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet calmFocus open title={QUICK.name} onClose={onClose} className="qt-sheet">
      <div className="stack qt-setup" data-qt-setup>
        <section className="tm-card" aria-label="Playing">
          <div className="tm-card-head">
            <h3 className="tm-label">Playing</h3>
            <span className="tm-chip qt-count" data-qt-count={n} aria-live="polite">
              {n} in
            </span>
          </div>
          <div className="qt-people" role="group" aria-label="Who plays">
            {people.map((x) => (
              <button key={x.key} type="button" className="qt-person" aria-pressed={!out.has(x.key)} onClick={() => flip(x.key)} data-qt-person={x.name}>
                <span>{x.name}</span>
                <Check />
              </button>
            ))}
          </div>
        </section>
        <section className="tm-card" aria-label="Format">
          <div className="tm-card-head">
            <h3 className="tm-label">Format</h3>
          </div>
          <div className="segmented qt-formats" role="group" aria-label="Format">
            {QUICK_FORMATS.map((f) => {
              const needs = quickNeeds(f.key, n);
              return (
                <button key={f.key} type="button" aria-pressed={format === f.key} disabled={!!needs && format !== f.key} onClick={() => setFormat(f.key)} data-qt-format={f.key}>
                  <b>{f.name}</b>
                  <span>{needs ? `Needs ${needs}` : f.sub}</span>
                </button>
              );
            })}
          </div>
        </section>
        <div className="qt-go">
          <p className="qt-line">No prizes or medals. Just bragging rights.</p>
          {(why ?? tight) && (
            <p className="qt-why" role="status" data-qt-why={why ? 'blocked' : 'tight'}>
              {why ?? tight}
            </p>
          )}
          <button type="button" className="btn block big" disabled={busy || !!why} onClick={() => void start()} data-qt-start>
            {format === 'americano' ? 'Start' : 'Draft teams'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
