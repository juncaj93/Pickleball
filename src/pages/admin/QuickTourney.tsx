// Zip 183 (🎾183.quick tourney): the ORGANIZER's side of a Pickup tourney (server/quick.ts): the setup sheet the gear opens (Alex's mocks 3 and 4),
// choosing the teams (Pick your partner: the Draft teams screen), and its cards on Home: the planned tournaments' own night cards, with End early and
// Throw it away under them. Nothing here shows money: there is none.
import { type ComponentType, useEffect, useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { type AdminQuickView, QUICK, QUICK_SOON_MIN, quickPeople } from '../../../shared/quickTourney';
import { formatShortDate, formatTime } from '../../../shared/time';
import { AlertCard } from '../../AlertCard';
import { api, ApiError } from '../../lib';
import { ConfirmDialog, Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import { DraftCard, TournamentDayCards } from './TournamentDay';
import './quick-tourney.css';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : 'That did not work. Try again.');

/** The gear's sheet: the setup; then, for Locked doubles and Pick your partner, the drafted teams (tap two players to swap them), and Start. */
export function QuickSheets({ ctx, s, onClose }: { ctx: AdminCtx; s: AdminSessionView; onClose: () => void }) {
  const q = ctx.d.quick?.find((x) => x.sessionId === s.id && x.pairing);
  if (q) {
    const later = Date.parse(s.startsAt) - Date.parse(ctx.d.now) > QUICK_SOON_MIN * 60_000;
    const said = later ? `Set. It starts with the game at ${formatTime(s.startsAt, ctx.d.group.timezone)}` : `${QUICK.name} started`;
    const onStarted = () => {
      onClose();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    return (
      <Sheet calmFocus open title={QUICK.name} onClose={onClose} className="qt-sheet">
        <div className="stack qt-teams" data-qt-teams>
          <p className="qt-tip">Tap a player, then another, to swap them.</p>
          <DraftCard ctx={ctx} t={q.tour} d={q.tour.day!} quick={{ said, onStarted }} />
        </div>
      </Sheet>
    );
  }
  return <Setup ctx={ctx} s={s} onClose={onClose} />;
}

type SetupProps = { ctx: AdminCtx; s: AdminSessionView; onClose: () => void };
/** The setup sheet's own file (QuickSetup.tsx): fetched when a gear with the Pickup tourney row opens, so it is here by the tap. */
let setupCode: ComponentType<SetupProps> | null = null;
export const loadQuickSetup = () => import('./QuickSetup').then((m) => (setupCode = m.SetupSheet));

function Setup(p: SetupProps) {
  const toast = useToast();
  const [Code, setCode] = useState(() => setupCode);
  useEffect(() => {
    if (Code) return;
    let live = true;
    loadQuickSetup().then(
      (c) => live && setCode(() => c),
      () => {
        if (!live) return;
        toast('That did not load. Check your signal and try again.', 'error');
        p.onClose();
      },
    );
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return Code ? <Code {...p} /> : null;
}

/** Home: every Pickup tourney being set up or played (almost always none or one). */
export function QuickHomeCards({ ctx }: { ctx: AdminCtx }) {
  if (ctx.d.quickTourney !== true || !ctx.d.quick?.length) return null;
  return (
    <>
      {ctx.d.quick.map((q) => (
        <QuickHome key={q.id} ctx={ctx} q={q} />
      ))}
    </>
  );
}

function QuickHome({ ctx, q }: { ctx: AdminCtx; q: AdminQuickView }) {
  const toast = useToast();
  const [ask, setAsk] = useState<'end' | 'throw' | 'start' | null>(null);
  const [busy, setBusy] = useState(false);
  const s = ctx.d.sessions.find((x) => x.id === q.sessionId);
  const t = q.tour;
  const tz = ctx.d.group.timezone;
  // Before the first score: someone in it is not in the game any more, or the game changed between 1 and 2 courts.
  const inGame = s && new Set(quickPeople(s.roster.filter((r) => r.status === 'confirmed').map((r) => ({ id: r.playerId, name: r.name, guests: (r.guests ?? []).filter((g) => g.status === 'confirmed').map((g) => g.name) }))).map((p) => p.name));
  const gone = inGame && !q.scored && !t.end ? t.signups.map((x) => x.name).filter((x) => !inGame.has(x)) : [];
  const moved = gone.length
    ? `${gone.join(', ')} ${gone.length === 1 ? 'is' : 'are'} not in the game now.`
    : s && !q.scored && !t.end && (s.courts === 2 ? 2 : 1) !== t.courts
      ? `The game is on ${s.courts === 2 ? '2 courts' : '1 court'} now.`
      : null;
  async function go(path: string, body: Record<string, unknown>, done: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api('POST', path, body);
      await ctx.reload().catch(() => undefined);
      setAsk(null);
      toast(done);
    } catch (err) {
      toast(errText(err), 'error');
      if (err instanceof ApiError && err.status === 409) void ctx.reload();
    } finally {
      setBusy(false);
    }
  }
  const throwBtn = (
    <button type="button" className="btn secondary danger qt-act" disabled={busy} onClick={() => setAsk('throw')} data-qt-throw>
      Throw it away
    </button>
  );
  return (
    <section className="stack qt-home" aria-label={QUICK.name} data-qt-home={q.pairing ? 'pairing' : t.end ? 'end' : 'night'}>
      {q.pairing ? (
        <AlertCard
          as="section"
          tone="green"
          icon="trophy"
          label={QUICK.name}
          title="Check the teams, then start"
          sub={`${t.signups.length} playing${s ? ` · ${formatShortDate(s.startsAt, tz)}, ${formatTime(s.startsAt, tz)}` : ''}`}
          data={{ 'data-qt-pairing': true }}
          action={
            <button type="button" className="ac-btn" disabled={busy || !s} onClick={() => ctx.open('quick', q.sessionId)} data-qt-choose>
              See teams
            </button>
          }
        />
      ) : (
        <TournamentDayCards ctx={ctx} t={t} />
      )}
      {moved && (
        <p className="qt-note" role="status" data-qt-moved>
          {moved} To play with who is in, throw this away and start a new one.
        </p>
      )}
      <div className="qt-acts">
        {t.startNow && !q.pairing && (
          <button type="button" className="btn qt-act" disabled={busy} onClick={() => setAsk('start')} data-qt-start-now>
            Start now
          </button>
        )}
        {q.scored && !t.end && (
          <button type="button" className="btn secondary qt-act" disabled={busy} onClick={() => setAsk('end')} data-qt-end-early>
            End early
          </button>
        )}
        {throwBtn}
      </div>
      <ConfirmDialog
        open={ask === 'end'}
        title="End it early?"
        body={<p>The scores so far decide the standings. Games not played stay out.</p>}
        confirmLabel="End early"
        cancelLabel="Keep playing"
        danger
        busy={busy}
        onConfirm={() => void go(`/api/admin/quick-tourney/${q.id}/end`, { early: true }, 'Pickup tourney ended')}
        onCancel={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === 'throw'}
        title="Throw it away?"
        body={<p>The Pickup tourney and its scores leave every screen, and History will not have it. The game stays as it is.</p>}
        confirmLabel="Throw it away"
        cancelLabel="Keep it"
        danger
        busy={busy}
        onConfirm={() => void go(`/api/admin/quick-tourney/${q.id}/throw-away`, {}, 'Pickup tourney thrown away')}
        onCancel={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === 'start'}
        title="Start now?"
        body={<p>The first games begin now, on every phone.</p>}
        confirmLabel="Start now"
        busy={busy}
        onConfirm={() => void go(`/api/admin/tournament/${q.id}/games`, { action: 'start' }, 'Pickup tourney started')}
        onCancel={() => setAsk(null)}
      />
    </section>
  );
}
