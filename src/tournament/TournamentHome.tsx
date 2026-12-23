// Zip 55 "Tournaments", the PLAYER side: the pinned ticket card at the top of Home (mocks 04, 07, 08), the "Only you can see this" strip (mock
// 04), the 2-step sign-up sheet (05, 06), "See who's signed up" (names only), Edit my sign-up (13) and the Back out confirm (13b).
// Zip 56, piece 2 (the pictures 07 to 13b): tickets. The card's states 3 (Tickets open: Lock my spot), 4 (8 spots taken: Join waitlist) and 5
// (You're in), the waitlist, tapping the card for the overlay with Who's in and the waitlist (09, 11, 12), the site's own Pay sheet (10), Back
// out with the money it gives back (13b), and the plain Canceled and "Rescheduled. Pick your dates again" cards. Money moves only on the server
// (server/tournamentTickets.ts); this screen sends what it showed, so a stale screen never pays or gets back a different amount.
//
// This file is its own download (src/TournamentSlot.tsx loads it): a phone fetches it only when the server sends a tournament for it, so with
// the switch off (or a tournament on Only me) a player's download is exactly main's.
import { theName } from '../../shared/credit';
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormatVote, PlayerTicketsView, PlayerTournamentView } from '../../shared/tournament';
import { DEFAULT_FORMAT_VOTE, dayShort, formatLine, formatName, monthsBetween, monthSpan, shortClock, snapLevelOrNull, startLabel, stubParts } from '../../shared/tournament';
import { payByLabel, payCountdown, paySheetLines, placeWord, ticketPayWords, ticketWithCredit } from '../../shared/tournamentTickets';
import { earlyCardOf } from '../../shared/earlyBird';
import { recShown } from '../../shared/levelCheck';
import { levelUpOnNext, signupStartLevel } from '../../shared/levelUp';
import { formatPrice, venmoPayUrl } from '../../shared/money';
import { api, ApiError, useNow, VIEW_ONLY_MESSAGE } from '../lib';
import { serverNow } from '../serverClock';
import { AlertCard } from '../AlertCard';
import { missedDate, ticketStateOf } from '../../shared/tournamentNudge';
import { slimTourOf, type SlimTour } from '../../shared/slimTour';
import { TOUR_ROW_ACTION, TOUR_ROW_UNPAID } from '../TourListRow';
import { ConfirmDialog, Pickleball, Sheet, useToast } from '../ui';
import { type ClaimVia, takeBackUntil } from '../../shared/payCheck';
import { PayBody, type PayBodyProps, PaySheet } from '../PaySheet';
import { TakeBackLink, Verifying } from '../TakeBack';
import type { TournamentPayInfo } from '../TournamentSlot';
import { type DayLook, LevelKey, LevelList, MonthCalendar, useMoreBelow, VoteList } from './parts';
import { DayBody, GamesCard } from './GameDayView';
import { ResultsRow } from './Results';
import { LevelUp } from './LevelUp';
import { RoundsBody, RoundsCard } from './RoundsView';
import { DirectionsArrowIcon } from '../CardButtons';
import { COURT_NAME, directionsUrl } from '../../shared/zip9';
import { dateKeyOf } from '../../shared/bookingHours';
import { firstName, PARTNER_NAME } from '../../shared/partner';
import { FindPartnerSheet, NameTeamSheet, nameIn, PartnerCard, PartnerStep, PartnerWho, pickable, type Roster } from './Partner';

/** Zip 60: the format line on the cards. While the players' vote is open it is "Tournament style TBD" (no other words). */
const formatText = (t: PlayerTournamentView): string => {
  // Zip 115: Pick your partner is decided when it is created (no vote): "Pick your partner", and "· with Parker" once you are a pair.
  if (t.partner) return t.partner.state === 'pair' && t.partner.partner?.name ? `${PARTNER_NAME} · with ${firstName(t.partner.partner.name)}` : PARTNER_NAME;
  return t.formatTbd || t.styleTbd ? 'Tournament style TBD' : formatLine(t.format);
};
/** The card's label for screen readers. */
const cardLabel = (t: PlayerTournamentView): string =>
  t.partner ? `${t.name}, ${PARTNER_NAME} tournament` : t.formatTbd || t.styleTbd ? `${t.name}, style to be decided` : `${t.name}, ${formatName(t.format)} tournament`;

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status === 403 && /view only/i.test(err.message) ? VIEW_ONLY_MESSAGE : err.message;
  return 'That did not work. Try again.';
}

/** The organizer's first name for the players' words ("Pay Alex $16", "once Alex confirms"). */
const firstOf = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || 'the organizer';

// Zip 66: ticketStateOf and missedDate moved to shared/tournamentNudge.ts (pure, so the unit tests can read them); the same rules.

/** Their place in line (1 = first), or 0. */
const linePlace = (k: PlayerTicketsView) => k.line.findIndex((x) => x.me) + 1;

/** Zip 57, PREVIEW BUILDS ONLY: the 12 players pools look (?poolslook=12): the night drawn from made-up rows by the server (look only). */
function usePoolsLook(): PlayerTournamentView['day'] | null {
  const [day, setDay] = useState<PlayerTournamentView['day'] | null>(null);
  const want = __PREVIEW_BUILD__ && typeof location !== 'undefined' && new URLSearchParams(location.search).get('poolslook') === '12';
  useEffect(() => {
    if (!want) return;
    api<{ day: NonNullable<PlayerTournamentView['day']> }>('GET', '/api/tournament/pools-look').then((r) => setDay(r.day), () => setDay(null));
  }, [want]);
  return want ? day : null;
}

export default function TournamentHome({ t: real, onChanged, pay, notice, countdownRoom }: { t: PlayerTournamentView; onChanged: () => Promise<unknown>; pay: TournamentPayInfo; notice?: ReactNode; /** The phone's saved copy: the pay countdown's height (room only, no amount). */ countdownRoom?: number }) {
  const look = usePoolsLook();
  const t = look ? { ...real, day: look } : real;
  const toast = useToast();
  const [sheet, setSheet] = useState<null | 'signup' | 'edit' | 'who' | 'overlay' | 'find' | 'change' | 'name'>(null);
  // Zip 115 (Alex, after testing): a sheet that opens another (Change > Edit my dates, Who's in > the pencil) closes itself first, and that close
  // must not close the one it just opened: each sheet clears only itself.
  const closeSheet = (which: NonNullable<typeof sheet>) => () => setSheet((cur) => (cur === which ? null : cur));
  // Zip 115: Pick your partner. Agree on an ask before signing up opens Sign up with that partner picked (step 2 shows it).
  const [presetPartner, setPresetPartner] = useState<string | null>(null);
  const roster: Roster = pay.roster ?? [];
  const pp = t.partner;
  const [askOut, setAskOut] = useState(false);
  const [askShow, setAskShow] = useState(false);
  const [paying, setPaying] = useState<number | null>(null);
  // Zip 169: the Pay sheet is the Sign up sheet's step 2 of 2 (a new sign-up on a tournament with tickets open); and when this phone has just
  // sent its I paid (Open Venmo, Copy Venmo, I paid): the sheet stays and says "Verifying payment" (`sent`: the moment, on this phone's clock).
  const [flow, setFlow] = useState<'signup' | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  // Zip 162: the Pay sheet's block (name, price, early line, credit), frozen when Lock in answers, so it always matches the title even if the
  // screen reloads under the open sheet (a later price, a deadline passing): the price this tap sent and the credit the server put on.
  const [payBlock, setPayBlock] = useState<ReturnType<typeof paySheetLines> | null>(null);
  const [busy, setBusy] = useState(false);
  const signed = t.me !== null;
  const k = t.tickets ?? null;
  const missed = missedDate(t);
  // Zip 160: the player's usable credit, so every ticket button shows what is left to pay after it (shared/tournamentTickets.ts ticketWithCredit).
  const usable = pay.usableCents ?? 0;
  const org = firstOf(pay.group.organizerName);
  // Zip 162: more than 7 days before the start the big card is ONE slim row with the big card's own main button (shared/slimTour.ts). Checked
  // once a minute, so the big card comes back on its own when the last 7 days start.
  const now = useNow(60_000);
  const slim = __E2E_BIG_TOUR__ || t.quick ? null : slimTourOf(t, now, TZ);
  // Zip 162: Drop out where the big card has it: a player on the list, never once tickets are closed, the night started or Drop out is over.
  const canDropOut = signed && t.status !== 'canceled' && (!k || (!k.started && !k.dropClosed && ticketStateOf(t) !== 'closed'));
  const dropFromSheet = () => {
    setSheet(null);
    setAskOut(true);
  };

  async function run(fn: () => Promise<unknown>, done: string | ((res: any) => string)): Promise<any> {
    if (busy) return null;
    setBusy(true);
    try {
      const res = await fn();
      await onChanged();
      const said = typeof done === 'function' ? done(res) : done;
      if (said) toast(said);
      return res ?? true;
    } catch (err) {
      toast(errorText(err), 'error');
      // Something changed under the sheet (the date was picked, the tournament closed, the spots filled): show what is true now.
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) void onChanged();
      return null;
    } finally {
      setBusy(false);
    }
  }

  /** Lock my spot / Hold my spot: credit goes on at once; what is left opens the Pay sheet. */
  async function lock(intent: 'lock' | 'hold', before?: () => Promise<unknown>, quiet = false): Promise<{ result: string; creditUsedCents: number; dueCents: number } | null> {
    if (!k) return null;
    // Zip 160: the "Can you make it?" card is gone; a player on the list who did not pick the date taps the card's Lock in instead, and that
    // puts the picked date on their sign-up first (exactly what that card's I'm in did). Can't make it is the card's Drop out.
    if (!before && intent === 'lock' && missed && t.finalDate) {
      const day = t.finalDate;
      before = () => api('PUT', '/api/tournament/signup', { tournamentId: t.id, dates: [day] });
    }
    let added = false;
    const res = await run(
      async () => {
        // Zip 66: the picked date goes on their sign-up first (a player who had not picked it), inside the same busy tap.
        if (before) {
          await before();
          added = true;
        }
        return api('POST', '/api/tournament/lock', { tournamentId: t.id, intent, priceCents: k.priceCents });
      },
      (r: { result: string; creditUsedCents: number; dueCents: number }) => {
        const used = r.creditUsedCents > 0 ? ` ${formatPrice(r.creditUsedCents)} credit used.` : '';
        if (r.result === 'locked') return `You’re locked in.${used}`;
        if (r.result === 'held') return `Your spot is held.${used}`;
        // Zip 169: the Pay sheet opens right away from sign-up (its own words), so no toast on top of it.
        if (quiet) return '';
        return r.creditUsedCents > 0 ? `${formatPrice(r.creditUsedCents)} credit used. ${formatPrice(r.dueCents)} left to pay.` : `Pay ${org} ${formatPrice(r.dueCents)}`;
      },
    );
    if (res && res.result === 'due' && res.dueCents > 0) {
      setPayBlock({ ...paySheetLines(k, Date.now(), TZ), creditCents: (k.mine?.creditCents ?? 0) + (res.creditUsedCents ?? 0) });
      setPaying(res.dueCents);
    }
    // The date went on but the lock failed: show what is true now (the alert is gone; Lock my spot is on the card).
    if (!res && added) void onChanged();
    return res ?? null;
  }

  // Zip 160: also sent by Open Venmo or Copy Venmo on the Pay sheet (`via`: History says how, keepalive as the phone hands over to Venmo). The
  // same I paid as the button: it counts as locked in at once (the trust rule), no waiting words.
  async function iPaid(via?: ClaimVia) {
    if (paying === null) return;
    const held = k?.mine?.place === 'line' || ticketStateOf(t) === 'line';
    const cents = paying;
    const post = () => api('POST', '/api/tournament/paid', { tournamentId: t.id, cents, ...(via ? { via } : {}) }, via ? { keepalive: true } : {});
    // Zip 169: a Venmo payer's sheet stays open and turns into "Verifying payment" (Done, and "Didn't pay?" for 5 minutes); the card behind it
    // says the same. No toast on top of it. A failed save shows its error and the Pay buttons again.
    if (pay.paysAnotherWay !== true) {
      setSent(serverNow());
      const ok = await run(post, '');
      if (!ok) setSent(null);
      return;
    }
    // "Pays another way" is as it was (Zip 63): the sheet closes at the tap, so the card (and its new gold ball's pop) is in view when the answer
    // lands. A failed save shows its error and opens the sheet again.
    setPaying(null);
    setFlow(null);
    // Paid from the card's overlay: it closes too, so the card and its new gold ball are what they see.
    setSheet(null);
    // Copy Venmo already said "Copied @alex": no second toast over it (the card itself shows Locked in).
    const ok = await run(post, via === 'copy' ? '' : held ? 'Thanks. Your spot is held.' : 'Thanks. You’re locked in.');
    if (!ok) setPaying(cents);
  }

  /** Zip 169: the Pay sheet goes away (X, swipe down, Pay later, Done): the player stays on the list, whatever they sent or did not. */
  function closePay() {
    setPaying(null);
    setSent(null);
    if (flow === 'signup') {
      setFlow(null);
      setSheet((cur) => (cur === 'signup' ? null : cur));
    }
  }
  const verifyingNow = sent !== null || !!k?.mine?.verifying;
  const verifyUntil = k?.mine?.takeBackUntil ?? (sent !== null ? (takeBackUntil(new Date(sent).toISOString()) ?? undefined) : undefined);
  /** "Didn't pay?": the I paid goes (Zip 167's route); the Pay buttons come back on the sheet, Lock in on the card. */
  const takeBack = async () => {
    const res = await run(() => api('POST', '/api/tournament/unpaid', { tournamentId: t.id }), '');
    // `changed: false` = too late (5 minutes passed) or Alex answered meanwhile: the card tells what is true now, the sheet keeps "Verifying".
    if (res && (res as { changed?: boolean }).changed !== false) setSent(null);
  };
  // Alex answered Not paid (or the claim is gone) while the sheet is open: the Pay buttons are back, so "Verifying payment" must not stay.
  useEffect(() => {
    if (sent !== null && !busy && k?.mine && !k.mine.verifying && k.mine.creditCents + k.mine.paidCents < k.priceCents) setSent(null);
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  // Confirmed while the sheet shows "Verifying payment" (a Venmo email matched, or Alex marked it paid): there is nothing left to do here.
  const settled = sent !== null && !!k?.mine && k.mine.creditCents + k.mine.paidCents >= k.priceCents;
  useEffect(() => {
    if (settled) closePay();
  }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps

  async function joinWaitlist() {
    const ok = await run(() => api('POST', '/api/tournament/waitlist', { tournamentId: t.id }), "You’re on standby");
    if (ok) setSheet('overlay');
  }

  // ---- Zip 115: Pick your partner's taps (server/partner.ts) ----
  const partnerShown = pp?.partner ? nameIn(roster, pp.partner.id, pp.partner.name) : '';
  async function partnerTap(body: Record<string, unknown>, done: string | ((res: any) => string)) {
    return run(() => api('POST', '/api/tournament/partner', { tournamentId: t.id, ...body }), done);
  }
  /** Agree on an ask: on the list, they are a pair at once; not on the list yet, Sign up opens with that partner picked. */
  function agree(id: string) {
    if (!signed) {
      setPresetPartner(id);
      setSheet('signup');
      return;
    }
    void partnerTap({ action: 'agree', partnerId: id }, 'You’re a team');
  }
  /** Pick someone else on an ask: Find a partner (on the list) or Sign up (not yet). */
  function pickElse() {
    if (!signed) {
      setPresetPartner(null);
      setSheet('signup');
      return;
    }
    setSheet('find');
  }
  async function sendAsk(id: string, name: string) {
    const ok = await partnerTap({ action: 'ask', partnerId: id }, (r: { result?: string }) => (r?.result === 'pair' ? 'You’re a team' : `Ask sent to ${firstName(name)}`));
    if (ok) setSheet(null);
  }

  // Back out: what the sheet says comes back is what the server checks (credit and confirmed cash on the ticket, an I paid that waits).
  const mine = k?.mine ?? null;
  const backCents = mine ? mine.creditCents + mine.paidCents + mine.claimCents : 0;
  // Zip 63: no waiting words for players (an I paid still waiting comes back as credit when the organizer answers it, as before).
  const backLine = !mine || backCents === 0 ? '' : ` Your ${formatPrice(backCents)} comes back as credit.`;
  // Zip 70 (Alex, the late drop rule): after Pay by, a drop below 8 on 2 courts gives no credit back unless someone takes the spot.
  const keeps = k?.dropKeeps === true;
  const venmo = venmoPayUrl(pay.group.venmoUrl, paying ?? 0, `${t.name} ticket${pay.meName ? ` - ${pay.meName}` : ''}`);

  /**
   * Zip 169: Sign up. A player whose level is already picked (they were on the list before) with the date already final and no partner to pick
   * has nothing to ask: the tap adds them to the list, unpaid, and opens the Pay Entry sheet (tickets open). Everyone else gets the Sign up sheet.
   */
  function startSignUp() {
    setPresetPartner(null);
    const quick = t.lockedLevel != null && !t.partner && !!t.finalDate && t.openDates.length === 1 && t.openDates[0] === t.finalDate;
    if (quick) void submitSignUp(t.lockedLevel!, [t.finalDate!], null, null, false);
    else setSheet('signup');
  }
  /**
   * Zip 169: the sign-up itself. The name goes on the list UNPAID first. With the date final and tickets open, the Pay sheet follows at once
   * (credit goes on first, as Lock in does): inside the Sign up sheet as its step 2 of 2 (`inSheet`), or on its own as Pay Entry. Backing out of
   * it leaves them on the list, and the card's Lock in opens it again. A date still to pick: the sign-up alone, as before.
   */
  async function submitSignUp(level: number, dates: string[], vote: FormatVote | null, partnerId: string | null, inSheet: boolean) {
    const save = () => api('POST', '/api/tournament/signup', { tournamentId: t.id, level, dates, ...(vote ? { formatVote: vote } : {}), ...(partnerId ? { partnerId } : {}) });
    const payNext = t.status === 'tickets' && !!t.finalDate && !!k && !k.closed && !k.full;
    const ok = await run(save, payNext ? '' : "You’re on the list");
    if (!ok) return;
    if (payNext) {
      const res = await lock('lock', undefined, true);
      if (res && res.result === 'due' && res.dueCents > 0) {
        if (inSheet) setFlow('signup');
        return;
      }
      // Credit covered it (locked in), or it did not go (lock said why): they are on the list either way.
      if (!res) toast('You’re on the list');
    }
    setSheet(null);
  }

  // Zip 169: the Pay sheet's inside, the same for the Pay Entry sheet and for the sign-up's step 2 of 2.
  const payProps: PayBodyProps = {
    g: pay,
    cents: paying ?? 0,
    pay: venmo,
    onTapPay: () => undefined,
    onPaid: () => void iPaid(),
    onClaim: venmo.url ? (via) => void iPaid(via) : undefined,
    busy,
    saving: busy,
    ticket: payBlock ? { name: t.name, ...payBlock } : undefined,
    onLater: closePay,
    verifying: verifyingNow ? { until: verifyUntil, onDone: () => { closePay(); setSheet((cur) => (cur === 'overlay' ? null : cur)); }, onDidntPay: () => void takeBack() } : null,
  };

  // Zip 162: the slim row's one button does exactly what the big card's same button does (the same sheets and flows).
  const slimTap = (sl: SlimTour) => () => {
    if (sl.action === 'signup') {
      startSignUp();
    } else if (sl.action === 'find') setSheet('find');
    else if (sl.action === 'lock') void lock('lock');
    else if (sl.action === 'hold') void lock('hold');
    else if (sl.action === 'join') void joinWaitlist();
    else setSheet(t.status === 'tickets' ? 'overlay' : 'who');
  };

  // Zip 163: the tournament's row in the games list (src/TourListRow.tsx) sends its button here; it runs exactly what the slim row's button runs.
  const slimRef = useRef<(() => void) | null>(null);
  slimRef.current = slim ? slimTap(slim) : null;
  // Zip 169: the same row's "Didn't pay?" (while verifying).
  const takeBackRef = useRef<(() => void) | null>(null);
  takeBackRef.current = () => void takeBack();
  useEffect(() => {
    // Zip 183: that row is the planned tournament's; a Pickup tourney's card beside it never answers for it.
    if (t.quick) return undefined;
    const on = () => slimRef.current?.();
    const off = () => takeBackRef.current?.();
    window.addEventListener(TOUR_ROW_ACTION, on);
    window.addEventListener(TOUR_ROW_UNPAID, off);
    return () => {
      window.removeEventListener(TOUR_ROW_ACTION, on);
      window.removeEventListener(TOUR_ROW_UNPAID, off);
    };
  }, [t.quick]);

  // Zip 79: an ended tournament is one row (the name and Standings); on the night a player in it keeps Your rounds / Your games under it, and an
  // Americano night plays Zip 77's reveal first on this phone (RoundsBody: the row takes the card's top once the board is closed).
  if (t.status === 'ended') {
    return (
      <div className="tc-wrap stack" data-tournament="ended" data-quick={t.quick}>
        {t.day?.kind === 'americano' && t.reveal ? (
          <RoundsBody t={t} day={t.day} onChanged={onChanged} />
        ) : t.day?.kind === 'americano' ? (
          // Zip 183: the first view of a revealed night (the saved copy never keeps the reveal): the row and Your rounds, as the loaded page.
          <div className="tc-gd stack" data-tc-day="revealed" data-tc-americano>
            <ResultsRow t={t} />
            <RoundsCard day={t.day} />
          </div>
        ) : (
          <>
            <ResultsRow t={t} />
            {t.day && t.day.kind !== 'americano' && (
              <div className="tc-gd stack" data-tc-day="ended">
                <GamesCard day={t.day} />
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="tc-wrap stack" data-tournament={t.status} data-quick={t.quick}>
      {/* Zip 63: the pay countdown (mocks 08 to 13), first: only while this player can lock a spot and has not paid, from 3 days before Pay by. */}
      {/* Zip 160: no "Can you make it?" card any more (Zip 66): the Tournament card's Lock in and Drop out answer it. */}
      {k?.saved && countdownRoom ? <div className="saved-hold skel" style={{ height: countdownRoom }} aria-hidden="true" data-saved-countdown /> : null}
      {k && !k.saved && k.payBy && !k.closed && ticketStateOf(t) === 'lock' && <PayCountdownCard t={t} payBy={k.payBy} due={ticketWithCredit(k, usable).payCents} busy={busy} onPay={() => void lock('lock')} />}
      {/* The change alerts, right under the countdown (PlayerHome hands them in): Zip 160's "moved to", the time, the style. */}
      {notice}
      {t.onlyMe && (
        <div className="tc-strip" role="note" data-tc-strip>
          <div className="tc-strip-text">
            <p className="tc-strip-title">Only you can see this</p>
            <p className="tc-strip-sub">Players don’t see {theName(t.name)} yet.</p>
          </div>
          <button type="button" className="btn" onClick={() => setAskShow(true)} data-tc-show>
            Show to everyone
          </button>
        </div>
      )}
      {/* Zip 115: Pick your partner's one card (someone picked you, waiting, still need a partner, you're a team), right above the ticket. */}
      {pp && !t.day?.today && !t.reveal && (
        <PartnerCard
          t={t}
          p={pp}
          roster={roster}
          meName={pay.meName}
          org={org}
          busy={busy}
          onAgree={agree}
          onPickElse={pickElse}
          onName={() => setSheet('name')}
          onFind={signed && pp.state === 'open' && ticketStateOf(t) === 'lock' ? () => setSheet('find') : undefined}
        />
      )}
      {/* Zip 57: on game night (the live window) the live view takes the ticket's place; before it the ticket stays as it is (zip 66's one row). */}
      {t.day?.today || t.reveal ? null : slim ? (
        <SlimRow t={t} slim={slim} busy={busy} onTap={slimTap(slim)} onDidntPay={() => void takeBack()} />
      ) : (
        <TicketCard
          t={t}
          org={org}
          busy={busy}
          partnerName={partnerShown}
          onFind={() => setSheet('find')}
          onChange={() => setSheet('change')}
          onSignUp={startSignUp}
          onWho={() => setSheet(t.status === 'tickets' ? 'overlay' : 'who')}
          onEdit={() => setSheet('edit')}
          onDropOut={() => setAskOut(true)}
          onLock={() => void lock('lock')}
          onHold={() => void lock('hold')}
          onJoin={() => void joinWaitlist()}
          onDidntPay={() => void takeBack()}
          usable={usable}
        />
      )}
      {/* Zip 57: Your team, Your games, All teams or the pools; on game night the one big card, Standings and Currently playing. */}
      {/* Zip 61: the Americano night (Your rounds; on the night the round card, Standings with points, Currently playing). */}
      {t.day?.kind === 'americano' ? <RoundsBody t={t} day={t.day} onChanged={onChanged} /> : t.day && <DayBody t={t} day={t.day} org={org} onChanged={onChanged} />}
      {t.status === 'tickets' && k && signed && (
        <Sheet calmFocus open={sheet === 'overlay'} title={t.name} onClose={() => setSheet((cur) => (cur === 'overlay' ? null : cur))} className="tc-tw-overlay">
          <Overlay
            t={t}
            k={k}
            busy={busy}
            who={pp ? <PartnerWho key="in" p={pp} onName={pp.canName && pp.state === 'pair' ? () => setSheet('name') : undefined} /> : undefined}
            onHold={() => void lock('hold')}
            usable={usable}
            onDropOut={canDropOut ? dropFromSheet : undefined}
            onKeep={() => {
              setSheet(null);
              toast("You’re on standby");
            }}
          />
        </Sheet>
      )}
      {k && <PaySheet {...payProps} open={paying !== null && flow !== 'signup'} onClose={closePay} />}
      <SignUpSheet
        org={org}
        key={`signup-${sheet === 'signup'}-${presetPartner ?? ''}`}
        t={t}
        open={sheet === 'signup'}
        busy={busy}
        roster={roster}
        meId={pay.meId ?? null}
        preset={presetPartner}
        onClose={() => {
          closeSheet('signup')();
          // Zip 169: backing out of the pay step (X, swipe down) leaves them on the list, unpaid.
          setFlow(null);
          setPaying(null);
          setSent(null);
        }}
        // Zip 162: no ticket punch (Zip 59's animation is gone): straight to "You're on the list" (the toast and the card), for everyone.
        // Zip 169: with the date final and tickets open, the Pay step follows inside this sheet.
        onSubmit={(level, dates, vote, partnerId) => submitSignUp(level, dates, vote, partnerId, true)}
        payStep={flow === 'signup' && paying !== null ? <PayBody {...payProps} /> : null}
      />
      {signed && (
        <EditSheet
          key={`edit-${sheet === 'edit'}`}
          t={t}
          open={sheet === 'edit'}
          busy={busy}
          onClose={closeSheet('edit')}
          onBackOut={() => {
            setSheet(null);
            setAskOut(true);
          }}
          onSubmit={async (dates, vote) => {
            // Alex: Edit sign-up changes the dates only (the level was picked once; only the organizer changes it). Zip 60: and the format vote.
            const ok = await run(() => api('PUT', '/api/tournament/signup', { tournamentId: t.id, ...(dates ? { dates } : {}), ...(vote ? { formatVote: vote } : {}) }), 'Saved');
            if (ok) setSheet(null);
          }}
        />
      )}
      <WhoSheet
        t={t}
        open={sheet === 'who'}
        onClose={closeSheet('who')}
        onName={pp?.canName && pp.state === 'pair' ? () => setSheet('name') : undefined}
        onDropOut={canDropOut ? dropFromSheet : undefined}
      />
      {pp && signed && (
        <>
          {/* Zip 115 (PLAYER 7): Find a partner, the open players only. Change: anyone not in a pair, while waiting on someone. */}
          <FindPartnerSheet
            key={`find-${sheet === 'find'}`}
            open={sheet === 'find'}
            mode="find"
            people={pp.open.filter((x) => !x.me && !x.asking).map((x) => ({ id: x.id, name: x.name }))}
            busy={busy}
            onClose={closeSheet('find')}
            onSend={(id, name) => void sendAsk(id, name)}
          />
          <FindPartnerSheet
            key={`change-${sheet === 'change'}`}
            open={sheet === 'change'}
            mode="change"
            people={pickable(roster, pp, pay.meId ?? null)}
            current={pp.state === 'asked' ? (pp.partner?.id ?? null) : null}
            busy={busy}
            onClose={closeSheet('change')}
            onSend={(id, name) => void sendAsk(id, name)}
            onOpenList={async () => {
              const ok = await partnerTap({ action: 'open' }, 'You’re on the open list');
              if (ok) setSheet(null);
            }}
            extra={
              <>
                {t.openDates.length > 1 && (
                  <button type="button" className="tm-quiet-link" onClick={() => setSheet('edit')} data-pp-edit-dates>
                    Edit my dates
                  </button>
                )}
                <button
                  type="button"
                  className="tm-quiet-link"
                  onClick={() => {
                    setSheet(null);
                    setAskOut(true);
                  }}
                  data-tm-backout
                >
                  Drop out of tournament
                </button>
              </>
            }
          />
          {pp.state === 'pair' && (
            <NameTeamSheet
              key={`name-${sheet === 'name'}`}
              open={sheet === 'name'}
              names={`${firstName(pay.meName ?? 'You')} + ${firstName(partnerShown)}`}
              current={pp.teamName ?? null}
              busy={busy}
              onClose={closeSheet('name')}
              onSave={async (name) => {
                const ok = await partnerTap({ action: 'name', name }, 'Team name saved');
                if (ok) setSheet(null);
              }}
            />
          )}
        </>
      )}
      <ConfirmDialog
        open={askOut}
        title={`Drop out of ${theName(t.name)}?`}
        body={
          // Zip 74 (picture pair-6): the real name in the title (never "the The Cold Open"). After Pay by, when the drop would take a 2 court
          // night below 8 (the "kept" case), the body is only the money line; before that, the same meaning as before, shorter.
          keeps ? (
            <p className="tm-confirm-text tc-keep-note" data-tm-backout-keeps>
              Dropping out now means no credit back, unless someone takes your spot. Below 8 players we lose the second court, which is already paid for.
            </p>
          ) : (
            <p className="tm-confirm-text" data-tm-backout-text>
              You come off the list. You can sign up again if you change your mind.{backLine}
            </p>
          )
        }
        cancelLabel="Stay signed up"
        confirmLabel="Yes, drop out"
        danger
        busy={busy}
        onCancel={() => setAskOut(false)}
        onConfirm={async () => {
          const ok = await run(
            // Zip 70: what this sheet said about the money; the server refuses if the rule now says the other (someone else dropped first).
            () => api('POST', '/api/tournament/back-out', { tournamentId: t.id, ...(k ? { backCents, keeps } : {}) }),
            (r: { creditBackCents?: number; creditReturnedCents?: number; waitingCents?: number; keptCents?: number }) => {
              if ((r?.keptCents ?? 0) > 0) return "You’re off the list. No credit back unless someone takes your spot.";
              const back = (r?.creditBackCents ?? 0) + (r?.creditReturnedCents ?? 0);
              if ((r?.waitingCents ?? 0) > 0) return `You’re off the list. Your ${formatPrice((r.waitingCents ?? 0) + back)} comes back as credit.`;
              if (back > 0) return (r.creditBackCents ?? 0) > 0 ? `You’re off the list. ${formatPrice(back)} back as credit.` : `You’re off the list. ${formatPrice(back)} credit returned.`;
              return "You’re off the list";
            },
          );
          if (ok) {
            setAskOut(false);
            setSheet(null);
          }
        }}
      />
      {t.onlyMe && (
        <ConfirmDialog
          open={askShow}
          title="Show to everyone?"
          body={<p className="tm-confirm-text">Every player sees {theName(t.name)} on Home and can sign up.</p>}
          confirmLabel="Show to everyone"
          busy={busy}
          onCancel={() => setAskShow(false)}
          onConfirm={async () => {
            const ok = await run(() => api('PUT', `/api/admin/tournament/${t.id}/visibility`, { visibility: 'all' }), 'Everyone can see it now');
            if (ok) setAskShow(false);
          }}
        />
      )}
    </div>
  );
}

/** The group's time zone for the tournament's clock (the same one the card's countdown and early bird use). */
const TZ = 'America/Detroit';

/**
 * Zip 162 (mocks 1, 2 and 5): the slim tournament row, pinned where the big card sits, while the tournament is more than 7 days away. One
 * row: the name and "Tue, Jan 19 · 7:30 PM" on the left, the big card's main button on the right (lime; Who's in gray, as on the big card).
 * No date block, no balls. Tapping the row itself does nothing.
 */
function SlimRow({ t, slim, busy, onTap, onDidntPay }: { t: PlayerTournamentView; slim: SlimTour; busy: boolean; onTap: () => void; onDidntPay: () => void }) {
  const gray = slim.action === 'who';
  // Zip 169 (mock 6): while their I paid is being verified the row is the name and "Verifying payment" (the link for 5 minutes), no button.
  if (t.me && t.tickets?.mine?.verifying)
    return (
      <section className="tc-slim tc-slim-vf" aria-label={`${t.name}, verifying payment`} data-tc-slim={slim.action} data-tc-slim-verifying>
        <div className="tc-slim-text">
          <h2 className="tc-slim-name">{t.name}</h2>
          <Verifying right={<TakeBackLink until={t.tickets.mine.takeBackUntil} disabled={busy} onTap={onDidntPay} />} />
        </div>
      </section>
    );
  return (
    <section className="tc-slim" aria-label={`${t.name}, ${slim.when}`} data-tc-slim={slim.action}>
      <div className="tc-slim-text">
        <h2 className="tc-slim-name">{t.name}</h2>
        <p className="tc-slim-when">{slim.when}</p>
      </div>
      <button type="button" className={gray ? 'tc-btn tc-gray tc-slim-btn' : 'tc-btn tc-lime tc-slim-btn'} disabled={busy && !gray} onClick={onTap} data-tc-slim-btn={slim.action}>
        {slim.label}
      </button>
    </section>
  );
}

/**
 * Zip 63: the pay countdown (mocks 08 to 13), the site's own alert card: amber, then red on the day, then "Your payment is late" after Pay by
 * (shown only while a spot can still be paid for: the existing late rule). Its button opens the same flow as Lock my spot (credit first, then
 * the Pay sheet). It counts down on its own (a redraw every 15 seconds; "Pretend it's..." holds the clock still). It goes the moment they pay:
 * the card's state is no longer "lock".
 */
function PayCountdownCard({ t, payBy, due, busy, onPay }: { t: PlayerTournamentView; payBy: string; due: number; busy: boolean; onPay: () => void }) {
  const now = useNow(15_000);
  const c = payCountdown(payBy, now, 'America/Detroit', t.name);
  if (!c) return null;
  return (
    <AlertCard
      as="section"
      tone={c.tone}
      icon={c.icon}
      label={c.title}
      title={c.title}
      sub={c.sub}
      data={{ 'data-pay-countdown': c.late ? 'late' : c.tone }}
      action={
        <button type="button" className="ac-btn" disabled={busy} onClick={onPay} data-pay-countdown-btn>
          {/* Zip 160: `due` is after credit; credit that covers it all locks in with no Pay sheet. */}
          {due <= 0 ? 'Lock in · Free' : c.late ? 'Pay now' : `Pay ${formatPrice(due)}`}
        </button>
      }
    />
  );
}

/** The small status line above the name (the lime dot and the words). */
function Kicker({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <p className={muted ? 'tc-kicker tc-kicker-muted' : 'tc-kicker'} data-tc-kicker>
      <span className="tc-kdot" aria-hidden="true" />
      {children}
    </p>
  );
}

/** The card's name, smaller for a long one (17 letters or more) so a long word never breaks in the middle. */
const Title = ({ t }: { t: PlayerTournamentView }) => <h2 className={Array.from(t.name).length >= 17 ? 'tc-title tc-title-long' : 'tc-title'}>{t.name}</h2>;

/** Zip 63: the most pickleballs a card draws (the hidden cap: 16 locked in). */
const MAX_BALLS = 16;

/**
 * Zip 63: the balls' size and gap at 420 px wide (the mocks): up to 10 the usual size, then smaller so 16 still fit one row. On a narrower card
 * both shrink together (from the card's own width, `100cqw` of the row), so a 320 px phone keeps one row too.
 */
function ballSpec(n: number): { size: number; gap: number } {
  // Zip 64: the short ticket's narrower column (mock 00: 21 px balls, 6 px apart, up to 10), then Zip 63's steps down, scaled the same way.
  if (n <= 10) return { size: 21, gap: 6 };
  if (n <= 12) return { size: 18, gap: 5 };
  if (n <= 14) return { size: 16, gap: 4 };
  return { size: 14, gap: 4 };
}

/**
 * Zip 63: one pickleball per person, no counts and no empty rings (mocks 00 to 07). A gold ring marks a ball for each person locked in, filled
 * left to right in the order people pay (the balls are not tied to anyone). A ball that turns gold while the card is on screen pops (the site's
 * m-ball-pop, 240 ms) and its gold glow eases to a steady ring (mocks 03 and 04); the first look is still. CSS only; none with reduced motion.
 */
export function TourBalls({ total, gold }: { total: number; gold: number }) {
  const n = Math.max(0, Math.min(MAX_BALLS, total));
  const lit = Math.max(0, Math.min(n, gold));
  const before = useRef<number | null>(null);
  const [fresh, setFresh] = useState<[number, number] | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = lit;
    if (was === null || lit <= was) return;
    setFresh([was, lit]);
    const timer = setTimeout(() => setFresh(null), 1200);
    return () => clearTimeout(timer);
  }, [lit]);
  if (n === 0) return null;
  const { size, gap } = ballSpec(n);
  const style = { '--tc-ball-size': `min(${size}px, calc(100cqw / ${n + ((n - 1) * gap) / size}))`, '--tc-ball-gap': `calc(var(--tc-ball-size) * ${gap / size})` } as CSSProperties;
  return (
    <div className="tc-balls-row" data-tc-balls={`${lit}/${n}`}>
      <span className="tc-balls" style={style} role="img" aria-label={lit > 0 ? `${n} ${n === 1 ? 'player' : 'players'}, ${lit} locked in` : `${n} ${n === 1 ? 'player' : 'players'}`}>
        {Array.from({ length: n }, (_, i) => (
          <span key={i} className={i < lit ? (fresh && i >= fresh[0] && i < fresh[1] ? 'tc-ball tc-gold tc-gold-new' : 'tc-ball tc-gold') : 'tc-ball'} data-tb={i < lit ? 'gold' : 'ball'}>
            <Pickleball />
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * Zip 63, PREVIEW BUILDS ONLY (`__PREVIEW_BUILD__` is false in every live build, so this is not in the live file): the Tournament test page's
 * "Ball look" links (?balls=16,12) draw that many balls on the card of that page, look only, because the preview's 10 names cannot make 12 to 16.
 */
function previewBalls(): { total: number; gold: number } | null {
  if (!__PREVIEW_BUILD__ || typeof window === 'undefined') return null;
  // Round 2: only while the address has ?balls= (no memory on the phone), so another name opened next shows its real card.
  const m = /^(\d{1,2}),(\d{1,2})$/.exec(new URLSearchParams(window.location.search).get('balls') ?? '');
  return m ? { total: Number(m[1]), gold: Number(m[2]) } : null;
}
const PREVIEW_BALLS = previewBalls();

/** Zip 63: how many balls and how many gold on this card. Before a date: one per sign-up. After: one per player who can make that date. */
function ballsOf(t: PlayerTournamentView): { total: number; gold: number } {
  if (PREVIEW_BALLS) return PREVIEW_BALLS;
  const rows = cardRows(t);
  return rows ? { total: rows.gold.length + rows.rest.length, gold: rows.gold.length } : { total: t.names.length, gold: 0 };
}

type Who = { name: string; me?: true };
/**
 * Zip 63 round 2 (Alex): the people on the card, once a date is picked: the balls and See who's in are always the same people. `gold`: locked
 * in (every spot and every trusted I paid), in the order they paid (after Alex confirms an I paid, by when he confirmed it, as spots always
 * were). Standby players are in their own Standby list, not here. `rest`: everyone else who can make the date and is not on standby, the
 * viewer first (their row sits right under the last gold one), then the others in sign-up order. Null before a date (one ball per sign-up).
 */
function cardRows(t: PlayerTournamentView): { gold: Who[]; rest: Who[] } | null {
  if (!t.finalDate || !t.going) return null;
  const k = t.tickets;
  const gold = k?.locked ?? [];
  const taken = new Set([...gold.map((g) => g.name), ...(k?.line ?? []).map((l) => l.name)]);
  const left = t.going.filter((g) => !taken.has(g.name));
  return { gold, rest: [...left.filter((g) => g.me), ...left.filter((g) => !g.me)] };
}

/** "You're 2nd on standby" (Zip 63: standby, never waitlist). */
const standbyWhere = (place: number) => (place > 0 ? `You’re ${placeWord(place)} on standby` : 'You’re on standby');

/**
 * Zip 64 (🎾64.finalize): the date stub on the left of the short ticket (mocks 00 and 01): the weekday, the day, the month and the start. Before a
 * date is picked: "DATE / TBD / DEC (or DEC–JAN) / ~7:30 PM". Once the organizer finalizes the date, the start is the real one (no "~").
 */
function Stub({ t }: { t: PlayerTournamentView }) {
  const s = t.finalDate ? stubParts(t.finalDate) : null;
  const months = monthSpan(t.openDates.length ? t.openDates : t.me?.dates ?? []);
  const time = `${s && t.startSet ? '' : '~'}${startLabel(t.start)}`;
  // Zip 70 (picture 5): once the times are real, the end under the start ("to 10 PM").
  const end = s && t.startSet ? `to ${shortClock(t.start + t.minutes)}` : null;
  return (
    <div className="tc-stub" aria-label={s ? `On ${s.weekday} ${s.month} ${s.day} at ${startLabel(t.start)}${end ? ` ${end}` : ''}` : `Date not picked yet, around ${startLabel(t.start)}`} data-tc-stub>
      <span className="tc-wd" aria-hidden="true">
        {s ? s.weekday : 'Date'}
      </span>
      <span className={s ? 'tc-day' : 'tc-day tc-day-tbd'} aria-hidden="true">
        {s ? s.day : 'TBD'}
      </span>
      <span className={!s && months.includes('–') ? 'tc-mon tc-mon-span' : 'tc-mon'} aria-hidden="true">
        {s ? s.month : months || ' '}
      </span>
      <span className="tc-time" aria-hidden="true">
        {time}
      </span>
      {end && (
        <span className="tc-time-end" aria-hidden="true" data-tc-stub-end>
          {end}
        </span>
      )}
    </div>
  );
}

/**
 * Zip 64: the short ticket (mocks 00 and 01), every state: the date stub, the notch and the dashed tear line, then the kicker, the name, the format
 * and the balls on the right; one bar along the bottom with the state's one button (and a small link or "Pay by 11/30" on the right).
 */
function CardShell({
  t,
  data,
  balls,
  bar,
  row,
  kicker = 'Tournament',
  muted,
  foot,
}: {
  t: PlayerTournamentView;
  data: string;
  balls?: boolean;
  bar: ReactNode;
  /** Zip 66b: the tickets-open row (Lock in, Who's in, Drop out). */
  row?: boolean;
  kicker?: string;
  muted?: boolean;
  /** Zip 94: one small centered line under the bar (the early bird's "Save $2 for 2 more days" or "Pay by Mon 7 PM"). */
  foot?: ReactNode;
}) {
  const b = ballsOf(t);
  return (
    <section
      className="tc tc-short"
      aria-label={t.status === 'canceled' ? `${t.name}, canceled` : cardLabel(t)}
      data-tc-format={t.formatTbd || t.styleTbd ? 'tbd' : t.format}
      data-tc={data}
    >
      <div className="tc-top">
        <Stub t={t} />
        <div className="tc-main">
          <Kicker muted={muted}>{kicker}</Kicker>
          <Title t={t} />
          {t.status !== 'canceled' && (
            <p className="tc-format" data-tc-format-name>
              {formatText(t)}
            </p>
          )}
          {balls && <TourBalls total={b.total} gold={b.gold} />}
        </div>
      </div>
      <div className={row ? 'tc-bar tc-bar-row' : 'tc-bar'} data-tc-bar>
        {bar}
      </div>
      {foot}
    </section>
  );
}

/**
 * Zip 94 (picture 1, C2): the line under the card's buttons while a player can lock in a tournament with an early bird. Before the deadline:
 * "Save $2 for 2 more days" (gray), on the last day gold and counting hours, then minutes; it re-draws on this phone's clock with no extra call.
 * After the deadline: "Pay by Mon 7 PM". Nothing when there is nothing to say.
 */
function EarlyFoot({ k, tz, finalDate }: { k: PlayerTicketsView; tz: string; finalDate: string | null }) {
  const now = useNow(15_000);
  const c = earlyCardOf(k, (iso) => payByLabel(iso, tz, finalDate), now, tz);
  if (!c?.line) return null;
  return (
    <p className={c.line.gold ? 'tc-early-foot tc-early-gold' : 'tc-early-foot'} data-tc-early={c.strikeCents !== null ? (c.line.gold ? 'last' : 'save') : 'after'}>
      {c.line.text}
    </p>
  );
}

/** Zip 64: the small words on the right of the bar ("Pay by 11/30", "You're locked in"). Plain text, never a link. */
const Aside = ({ children, lime }: { children: ReactNode; lime?: boolean }) => (
  <span className={lime ? 'tc-aside tc-aside-lime' : 'tc-aside'} data-tc-sub>
    {children}
  </span>
);

export function TicketCard({
  t,
  busy,
  onSignUp,
  onWho,
  onEdit,
  onDropOut,
  onLock,
  onHold,
  onJoin,
  onDidntPay,
  tz = 'America/Detroit',
  partnerName = '',
  onFind,
  onChange,
  usable = 0,
}: {
  t: PlayerTournamentView;
  /** Zip 160: the player's usable credit (CreditView.usableCents): the ticket buttons show what is left to pay after it. */
  usable?: number;
  org: string;
  /** Zip 115: Pick your partner: the partner's name (the phone fills one the server left out), Find a partner and Change. */
  partnerName?: string;
  onFind?: () => void;
  onChange?: () => void;
  /** Zip 94: the group's time zone (the early bird's "Pay by Mon 7 PM"). */
  tz?: string;
  busy: boolean;
  onSignUp: () => void;
  onWho: () => void;
  onEdit: () => void;
  onDropOut: () => void;
  onLock: () => void;
  onHold: () => void;
  onJoin: () => void;
  /** Zip 169: "Didn't pay?" on the verifying card (the same take-back the Pay sheet has). */
  onDidntPay?: () => void;
}) {
  const signed = t.me !== null;
  const picked = !!t.finalDate && (t.status === 'date_picked' || t.status === 'tickets');
  const k = t.tickets ?? null;
  const s = ticketStateOf(t);
  // Zip 104 (pictures 1 and 2): on the tournament's own date (Eastern, from midnight) a locked in player gets the lime Directions button in
  // the place of "Locked in", until the night view takes over (then this card is not drawn at all). Checked once a minute (midnight).
  const now = useNow(60_000);
  const tourDay = !!t.finalDate && dateKeyOf(now, tz) === t.finalDate;

  // ---- Zip 56: the plain Canceled card (no balls, no buttons): the kicker in gray, what came back in the bar ----
  if (t.status === 'canceled') {
    // Zip 114: downgraded to a regular game: the notice above says it (and the game's own card shows the money), so no Canceled card.
    if (t.downgraded || t.downgrade) return null;
    const c = t.canceled ?? { backCents: 0, claimCents: 0 };
    const money =
      c.claimCents > 0 ? `Your ${formatPrice(c.claimCents + c.backCents)} comes back as credit.` : c.backCents > 0 ? `Your ${formatPrice(c.backCents)} is back as credit.` : 'This tournament is canceled.';
    return <CardShell t={t} data="canceled" muted kicker="Canceled" bar={<Aside>{t.savedCanceledMoney ? '\u00a0' : money}</Aside>} />;
  }

  // ---- Zip 169 (mock 9): while their I paid is being verified the bar is just that: the spinner, "Verifying payment", "Didn't pay?" for 5
  // minutes on the right and "You can leave this page." under it. No Who's in, no Drop out until it is confirmed (or Alex answers it). ----
  if (k?.mine?.verifying && s)
    return (
      <CardShell
        t={t}
        data="verifying"
        balls
        bar={<Verifying right={<TakeBackLink until={k.mine.takeBackUntil} disabled={busy} onTap={onDidntPay ?? (() => undefined)} />} />}
      />
    );

  const lime = (label: string, fn: () => void, data: string, wide = false) => (
    <button type="button" className={wide ? 'tc-btn tc-lime tc-wide' : 'tc-btn tc-lime'} disabled={busy} onClick={fn} {...{ [data]: '' }}>
      {label}
    </button>
  );
  const gray = (label: string, fn: () => void, data: string) => (
    <button type="button" className="tc-btn tc-gray" onClick={fn} {...{ [data]: '' }}>
      {label}
    </button>
  );

  // ---- Zip 115 (PLAYER 4 and 6): Pick your partner, on the list with no partner yet: the row says so. No partner: Find a partner (lime), Who's
  // in, Drop out. Waiting on someone: "Waiting on Parker", Who's in, Change. Only while it is the next thing to do: before tickets, or once
  // locked in (a player who still has to pay keeps Lock in here; the partner card above has Find a partner then). Teams locked: as before. ----
  const pState = signed && t.partner && !t.partner.locked ? t.partner.state : null;
  if ((pState === 'open' || pState === 'asked') && (!s || s === 'in') && !(k && k.closed && s !== 'in')) {
    const canDrop = !k || (!k.started && !k.dropClosed);
    const who = gray('Who’s in', onWho, 'data-tc-who');
    const bar =
      pState === 'open' ? (
        <>
          {lime('Find a partner', onFind ?? (() => undefined), 'data-pp-find')}
          {who}
          {canDrop && (
            <button type="button" className="tc-link tc-row-drop" onClick={onDropOut} data-tc-drop>
              Drop out
            </button>
          )}
        </>
      ) : (
        <>
          {/* (Alex, after testing: one row, the card as tall as every ticket card; when the row is tight only the name ends in "…".) */}
          <WaitWords name={firstName(partnerName) || 'your partner'} />
          {who}
          {gray('Change', onChange ?? (() => undefined), 'data-pp-change')}
        </>
      );
    // (Before tickets open the card's own buttons are 44 px, as the signed-up card's; with tickets open 48 px, as Locked in: `-tix`.)
    return <CardShell t={t} data={`partner-${pState}${k ? '-tix' : ''}`} balls bar={bar} row />;
  }

  // ---- Zip 66b (pictures A1, A2): tickets open: ONE row in every state. On the left the lime button (Lock in · $16, Join standby) or the
  // state's short words centered in its place (Locked in, Spot held, 2nd on standby, Tickets closed, Started); then the gray Who's in (the
  // Who's in sheet); then Drop out where it is allowed (not once tickets are closed or the night has started). No Pay by on the card (the
  // countdown alert says it). The card itself is not a tap any more. ----
  if (s && k) {
    // Zip 162 (Alex): the button just says "Lock in" (no price, no early strike, no "$18 ticket, $5 credit applied" line): the Pay sheet carries
    // the numbers (paySheetLines). Hold my spot keeps its amount after credit (Zip 160).
    const due = ticketWithCredit(k, usable).payCents;
    const held = k.saved ? k.saved.held : !!k.mine && k.mine.creditCents + k.mine.paidCents + k.mine.claimCents >= k.priceCents;
    // Alex (ship answer 1): on standby and not paid, the lime spot is Hold my spot (the same flow as before); the place in line ("2nd on
    // standby") is in the Who's in sheet. Once held: "Spot held".
    const hold = s === 'line' && !held && !k.closed && !(k.mine && k.mine.claimCents > 0);
    const words = s === 'in' ? 'Locked in' : s === 'line' ? (held ? 'Spot held' : shortStandby(linePlace(k))) : k.started ? 'Started' : 'Tickets closed';
    // A longer label ("Hold my spot · $16") is set a little smaller, so it is never cut on a narrow phone.
    const label = s === 'lock' ? 'Lock in' : s === 'full' ? 'Join standby' : hold ? (k.saved ? 'Hold my spot' : `Hold my spot · ${ticketPayWords(due)}`) : words;
    // Zip 94: the early bird's line under the buttons ("Save $2 for 2 more days", then "Pay by Mon 7 PM") while they can lock in.
    const early = s === 'lock' && !!(k.saved ? k.saved.early : k.early);
    const long = Array.from(label).length > 13 ? (Array.from(label).length > 16 ? ' tc-long tc-longer' : ' tc-long') : '';
    const act = s === 'lock' ? onLock : s === 'full' ? onJoin : hold ? onHold : null;
    const actData = s === 'lock' ? 'data-tc-lock' : s === 'full' ? 'data-tc-join' : 'data-tc-hold';
    const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
    const main =
      s === 'in' && tourDay ? (
        <a className="tc-btn tc-lime tc-dir" href={directionsUrl(COURT_NAME, ua)} target="_blank" rel="noopener noreferrer" data-tc-directions aria-label="Directions to the courts">
          <DirectionsArrowIcon />
          Directions
        </a>
      ) : act ? (
        <button type="button" className={`tc-btn tc-lime${long}`} disabled={busy} onClick={act} {...{ [actData]: '' }}>
          {label}
        </button>
      ) : s === 'in' ? (
        // Zip 169 (mock 10): locked in is a non-tappable outlined button in the site's green, the same size as Lock in: "✓ Locked in".
        <span className="tc-state tc-lockedin" data-tc-sub data-tc-locked>
          <svg className="tc-lockedin-check" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {label}
        </span>
      ) : (
        <span className={`tc-state${long}`} data-tc-sub>
          {label}
        </span>
      );
    // Zip 70 (Alex): Drop out hides 3 hours before the start (the moment tickets close); after that players text the organizer.
    const canDrop = s !== 'closed' && !k.started && !k.dropClosed;
    const bar = (
      <>
        {main}
        {gray('Who’s in', onWho, 'data-tc-who')}
        {canDrop && (
          <button type="button" className="tc-link tc-row-drop" onClick={onDropOut} data-tc-drop>
            Drop out
          </button>
        )}
      </>
    );
    // (The saved copy holds the early line's room, without its amount.)
    const foot = !early ? undefined : k.saved ? <p className="tc-early-foot">{'\u00a0'}</p> : <EarlyFoot k={k} tz={tz} finalDate={t.finalDate} />;
    return <CardShell t={t} data={s} balls bar={bar} row foot={foot} />;
  }

  // ---- Piece 1's states (before you sign up, signed up, the date picked), and a Reschedule ----
  // The picked date has passed: nothing to pick, so no Sign up (the list, Edit and Drop out stay for those on it). (Every offered date passed
  // with none picked: the server sends no card at all.)
  const noDates = t.openDates.length === 0;
  const state = t.status === 'rescheduled' ? 'rescheduled' : picked ? 'date' : signed ? 'listed' : 'open';
  const kicker = t.status === 'rescheduled' ? 'Rescheduled' : 'Tournament';
  let bar: ReactNode;
  if (signed) {
    // Mock 01: the narrower gray button on the left; Edit and Drop out as plain underlined words on the right, wide apart (no mis-taps).
    bar = (
      <>
        {gray(t.partner ? 'Who’s in' : 'See who’s signed up', onWho, 'data-tc-who')}
        <span className="tc-bar-links">
        <button type="button" className="tc-link" onClick={onEdit} data-tc-edit>
          Edit
        </button>
        <button type="button" className="tc-link" onClick={onDropOut} data-tc-drop>
          Drop out
        </button>
      </span>
      </>
    );
  } else if (t.status === 'tickets' && k?.closed) bar = <Aside>Tickets are closed.</Aside>;
  else if (noDates) bar = <Aside>That date has passed.</Aside>;
  // Mock 00: one wide lime Sign up across the whole bar, no hint words.
  else bar = lime('Sign up', onSignUp, 'data-tc-signup', true);
  return <CardShell t={t} data={state} balls bar={bar} kicker={kicker} />;
}

/**
 * Zip 115 (Alex after testing): "Waiting on Parker" on the ticket's one row. When the words cannot fit beside Who's in and Change (320 px, or
 * big text), the label shortens to the name alone, which ends in "…" only if even that is too long; never a second line. Measured here (a
 * hidden copy of the full words against the room the row leaves), again whenever either changes size (text size, rotation, a new name).
 */
function WaitWords({ name }: { name: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const full = useRef<HTMLSpanElement>(null);
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    const probe = full.current;
    if (!el || !probe) return;
    const check = () => setShort(probe.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.5);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    ro.observe(probe);
    return () => ro.disconnect();
  }, [name]);
  return (
    <span ref={box} className="tc-state pp-wait" data-tc-sub data-pp-waiting data-short={short ? '' : undefined} title={`Waiting on ${name}`} aria-label={`Waiting on ${name}`}>
      {!short && <span className="pp-wait-lead">Waiting on&nbsp;</span>}
      <span className="pp-wait-name">{name}</span>
      <span ref={full} className="pp-wait-probe" aria-hidden="true">
        Waiting on&nbsp;{name}
      </span>
    </span>
  );
}

/** Zip 64: "2nd on standby" (the bar's short words next to Hold my spot). */
const shortStandby = (place: number) => (place > 0 ? `${placeWord(place)} on standby` : 'On standby');


// ---------------------------------------------------------------------------------------------------------------------
// Zip 56: the overlay (mocks 09, 11, 12): the card once more with its one action, then Who's in and the waitlist.
// ---------------------------------------------------------------------------------------------------------------------

function Overlay({
  t,
  k,
  busy,
  onHold,
  onKeep,
  who,
  usable = 0,
  onDropOut,
}: {
  t: PlayerTournamentView;
  k: PlayerTicketsView;
  busy: boolean;
  /** Zip 162 (mock 6): the plain "Drop out" link under the list, for a player on it, where the big card has Drop out. */
  onDropOut?: () => void;
  /** Zip 160: the player's usable credit: Hold my spot shows what is left to pay after it. */
  usable?: number;
  onHold: () => void;
  onKeep: () => void;
  /** Zip 115: Pick your partner's Who's in (the pairs) in place of the plain list. */
  who?: ReactNode;
}) {
  // Zip 66b: the Who's in sheet (the card's gray Who's in). The card copy, its button, Edit sign-up and Drop out are gone from here (the card's
  // one row has Lock in, Who's in and Drop out). What only this sheet had stays: on standby, the place in line, Hold my spot or Just keep me on
  // the list, and the "Your spot is held" note. Then Who's in and the standby list.
  const s = ticketStateOf(t) ?? 'full';
  const due = ticketWithCredit(k, usable).payCents;
  const place = linePlace(k);
  const mine = k.mine;
  const paid = !!mine && mine.creditCents + mine.paidCents >= k.priceCents;
  const claim = !!mine && mine.claimCents > 0;
  const lists = [who ?? <WhoIn key="in" t={t} />, k.line.length > 0 ? <Waitlist key="line" k={k} /> : null];
  return (
    <div className="tc-tw stack" data-tw={s}>
      {s === 'line' && (
        <section className="tc tc-hero tc-overlay tc-standby" aria-label="Standby" data-tc-format={t.formatTbd || t.styleTbd ? 'tbd' : t.format} data-tc={s}>
          <div className="tc-row" data-tc-place>
            <span className="tc-tw-num" aria-hidden="true">
              {place || '–'}
            </span>
            <span className="tc-row-text">{standbyWhere(place)}</span>
          </div>
          {!paid && !claim && !k.closed && (
            <div className="tc-choices">
              <button type="button" className="tc-btn tc-lime tc-two" disabled={busy} onClick={onHold} data-tc-hold>
                <span className="tc-two-title">Hold my spot · {ticketPayWords(due)}</span>
                <span className="tc-two-line">If someone drops, you’re locked into that spot.</span>
              </button>
              <button type="button" className="tc-btn tc-gray tc-two" disabled={busy} onClick={onKeep} data-tc-keep>
                <span className="tc-two-title">Just keep me on the list</span>
                <span className="tc-two-line">If a spot opens, whoever pays first gets it.</span>
              </button>
            </div>
          )}
          {(paid || claim) && (
            <p className="tc-note" data-tc-note>
              Your spot is held. If someone drops, you’re locked into that spot.
            </p>
          )}
        </section>
      )}
      {/* On standby, standby comes first (mock 12); otherwise Who's in first. */}
      {s === 'line' ? [...lists].reverse() : lists}
      {onDropOut && <SheetDrop onDropOut={onDropOut} />}
    </div>
  );
}

/**
 * WHO'S IN (Zip 63 round 2, Alex's two mocks): every player on the card, the same people as the balls, numbered down the list. Locked in first,
 * in the order they paid, each ball with a gold ring; then the viewer's own row if they have not paid ("Pay to lock in", plain ball); then the
 * others who have not paid, in sign-up order (plain ball, no words). Only the viewer's own row has words. No count, no open spots, no plan size.
 */
function WhoIn({ t }: { t: PlayerTournamentView }) {
  const rows = cardRows(t) ?? { gold: t.tickets?.locked ?? [], rest: [] };
  // "Pay to lock in" only while they really can (a spot open for them, tickets not closed); otherwise their own row has no words.
  const canLock = ticketStateOf(t) === 'lock';
  const all = [...rows.gold.map((p) => ({ ...p, gold: true })), ...rows.rest.map((p) => ({ ...p, gold: false }))];
  return (
    <section className="tc-tw-card" aria-label="Who’s in" data-tw-in>
      <div className="tc-tw-head">
        <h3 className="tc-tw-label">Who’s in</h3>
      </div>
      <ol className="tc-tw-rows">
        {all.map((p, i) => (
          <li key={`${p.name}-${i}`} className={p.me ? 'tc-tw-me' : undefined} data-tw-row={p.me ? 'me' : p.name} data-tw-gold={p.gold ? '' : undefined}>
            <span className="tc-tw-n">{i + 1}</span>
            <span className={p.gold ? 'tc-tw-ball tc-tw-ball-gold' : 'tc-tw-ball'} aria-hidden="true">
              <Pickleball />
            </span>
            <span className="tc-tw-name">{p.name}</span>
            {p.me && (p.gold || canLock) ? <span className={p.gold ? 'tc-tw-tag tc-tw-gold' : 'tc-tw-tag'}>{p.gold ? 'Locked in' : 'Pay to lock in'}</span> : <span />}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * WAITLIST: everyone in line, in the order they joined it, by name. Alex (ship answer 5): no Paid or Not paid next to anyone else (that is the
 * organizer's screen); the player's own row says You.
 */
function Waitlist({ k }: { k: PlayerTicketsView }) {
  return (
    <section className="tc-tw-card" aria-label="Standby" data-tw-line>
      <div className="tc-tw-head">
        <h3 className="tc-tw-label">Standby</h3>
      </div>
      <ol className="tc-tw-rows">
        {k.line.map((p, i) => (
          <li key={`${p.name}-${i}`} className={p.me ? 'tc-tw-me' : undefined} data-tw-row={p.name}>
            <span />
            <span className="tc-tw-num" aria-hidden="true">
              {i + 1}
            </span>
            <span className="tc-tw-name">{p.name}</span>
            <span className="tc-tw-tag">{p.me ? 'You' : ''}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The months a player's calendar shows: from the first open date's month to the last's. */
function useMonths(days: readonly string[]) {
  return useMemo(() => (days.length ? monthsBetween([...days].sort()[0], [...days].sort()[days.length - 1]) : []), [days]);
}

function DatesPicker({ t, picked, setPicked, summary = true }: { t: PlayerTournamentView; picked: string[]; setPicked: (d: string[]) => void; summary?: boolean }) {
  const months = useMonths(t.openDates);
  const open = new Set(t.openDates);
  const look = (d: string): DayLook => (picked.includes(d) ? 'on' : open.has(d) ? 'open' : 'off');
  return (
    <>
      {summary && (
        <div className="tm-picked" data-tm-picked aria-live="polite">
          <b>{picked.length} picked</b>
          {picked.length > 0 && <span>{picked.map(dayShort).join(' · ')}</span>}
        </div>
      )}
      <MonthCalendar
        months={months}
        variant="pick"
        boxed={false}
        label="Dates that work"
        look={look}
        onTap={(d) => {
          if (!open.has(d)) return;
          setPicked(picked.includes(d) ? picked.filter((x) => x !== d) : [...picked, d].sort());
        }}
      />
    </>
  );
}

/** The sheets' sticky bottom bar. Its soft fade shows only while the sheet has more to scroll (Alex). */
function SheetBottom({ stack, children }: { stack?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useMoreBelow(ref, false);
  return (
    <div ref={ref} className={stack ? 'tm-bottom tm-bottom-stack' : 'tm-bottom'}>
      {children}
    </div>
  );
}

/** Zip 60: the short question under the dates, with its three rows. */
function VoteBlock({ vote, onPick }: { vote: FormatVote; onPick: (v: FormatVote) => void }) {
  return (
    <>
      <p className="tm-eyebrow tm-vote-head" data-tm-vote-head>
        Format you’d like
      </p>
      <VoteList value={vote} onPick={onPick} />
    </>
  );
}

/** Zip 64 (mock 02): the line under "Your dates" in Sign up and Edit sign-up. */
const DATES_HELP = 'Tap every date you can make. We pick the one that works for the most people.';

/**
 * Zip 115 (Alex, every tournament style from now on): Sign up with 2 dates or fewer picked asks first, when more dates are offered than picked
 * (one offered date, or the date already picked, has nothing more to pick). "Pick more dates" keeps the sheet; "Sign up anyway" signs up.
 */
export const fewDates = (picked: number, offered: number): boolean => picked > 0 && picked <= 2 && offered > picked;

function SignUpSheet({
  t,
  org,
  open,
  busy,
  onClose,
  onSubmit,
  roster = [],
  meId = null,
  preset = null,
  payStep = null,
}: {
  t: PlayerTournamentView;
  /** Zip 169 (mock 3): the Pay sheet's inside, shown as this sheet's step 2 of 2 once the name is on the list (null until then). */
  payStep?: ReactNode;
  /** The organizer's first name, for "Not sure? Ask Alex." */
  org: string;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (level: number, dates: string[], vote: FormatVote | null, partnerId: string | null) => void | Promise<unknown>;
  /** Zip 115: Pick your partner's roster (the group's players) and who this phone is; `preset`: Agree on an ask picked that partner. */
  roster?: Roster;
  meId?: string | null;
  preset?: string | null;
}) {
  // Zip 115: Pick your partner has a step for the partner between the level and the dates (all three bars on one line).
  const partnerOn = !!t.partner;
  const [partner, setPartner] = useState<string | null>(preset);
  const [askFew, setAskFew] = useState(false);
  // Zip 60: "Format you'd like" (only while the players' vote is open); Either is fine is preselected.
  const [vote, setVote] = useState<FormatVote>(DEFAULT_FORMAT_VOTE);
  // Alex: a level is picked once. Someone signing up again (after Drop out or Back out) keeps their first level: no level step.
  const locked = t.lockedLevel ?? null;
  // Zip 79: a player who played before starts on the level agreed at their last tournament ("PREVIOUS"). First-timers: as before.
  // Zip 127: an old level (3.2) starts on the nearest of the five (the server snaps it too).
  const previous = locked === null ? snapLevelOrNull(t.previousLevel) : null;
  // Zip 95 (pictures 3 and 4): the level the organizer recommended: a green "RECOMMENDED" tag on its row. Zip 126: the player's Rec, shown
  // when it DIFFERS from the previous level (higher or lower). Zip 127 (Alex, Dec 4; replaces "the previous level stays picked"): the sheet
  // opens with that Rec SELECTED; the previous level keeps its gray PREVIOUS pill and one tap switches back.
  const recommended = recShown(t.recommendedLevel, previous) ? t.recommendedLevel! : null;
  // Steps: 1 level, 2 partner (Pick your partner only), 3 dates, 4 pay (Zip 169). A level picked before skips step 1 (Alex: a level is picked once).
  // Zip 169 (Alex): a date already final has no calendar step; the last question adds the name to the list (unpaid) and, with tickets open, the
  // pay step follows (Step 2 of 2 · Pay your ticket). The pay step is only a picture of what is coming here; its buttons are the parent's.
  const skipDates = !!t.finalDate && t.openDates.length === 1 && t.openDates[0] === t.finalDate;
  const payNext = skipDates && t.status === 'tickets' && !!t.tickets && !t.tickets.closed && !t.tickets.full;
  const stepList: (1 | 2 | 3 | 4)[] = [...(locked === null ? [1 as const] : []), ...(partnerOn ? [2 as const] : []), ...(skipDates ? [] : [3 as const]), ...(payNext ? [4 as const] : [])];
  if (stepList.length === 0) stepList.push(3);
  const firstStep = stepList[0];
  const [step, setStep] = useState<1 | 2 | 3 | 4>(firstStep);
  const steps = stepList;
  const stepNo = (n: number) => steps.indexOf(n as never) + 1;
  const stepWords = (n: number, words: string) => (steps.length > 1 ? `Step ${stepNo(n)} of ${steps.length} · ${words}` : words);
  // The last question before the pay step (or the dates): it sends the sign-up when there are no dates to pick.
  const lastForm = stepList.filter((n) => n !== 3 && n !== 4).at(-1);
  const sendsFrom = (n: 1 | 2) => skipDates && lastForm === n;
  const afterLevel = () => (sendsFrom(1) ? send() : setStep(partnerOn ? 2 : 3));
  const nextWords = payNext ? 'Next' : 'Sign up';
  const [level, setLevel] = useState<number | null>(() => signupStartLevel(locked, previous, recommended));
  // Zip 79: Next on a level HIGHER than the previous one plays the level up first (once per level reached in this sheet: going Back and Next
  // again on the same level does not play it again; picking higher still does). Zip 127: the same moment for a higher Rec the sheet opened on;
  // back on Previous (or a lower level): none. shared/levelUp.ts levelUpOnNext.
  const [levelUp, setLevelUp] = useState<{ from: number; to: number } | null>(null);
  const celebrated = useRef<number | null>(null);
  function next() {
    if (level === null) return;
    const up = levelUpOnNext(previous, level, celebrated.current);
    if (up) {
      celebrated.current = up.to;
      setLevelUp(up);
      return;
    }
    afterLevel();
  }
  // Once the date is picked there is one date to pick: it starts picked.
  const [pickedRaw, setPicked] = useState<string[]>(t.openDates.length === 1 ? [...t.openDates] : []);
  // Only the dates still open count: one that closed while the sheet was open (the date was picked, midnight passed) drops out, never sent.
  const picked = pickedRaw.filter((d) => t.openDates.includes(d));
  const send = (who: string | null = partner) => level !== null && onSubmit(level, picked, t.formatTbd ? vote : null, partnerOn ? who : null);
  const people = partnerOn ? pickable(roster, t.partner, meId) : [];
  return (
    <Sheet calmFocus open={open} title="Sign up" onClose={onClose} className="tm-sheet">
      {steps.length > 1 && (
        <div className={steps.length === 3 ? 'tm-steps tm-steps-3' : 'tm-steps'} aria-hidden="true">
          {steps.map((n) => (
            <span key={n} className={stepNo(n) <= stepNo(payStep ? 4 : step) ? 'on' : undefined} />
          ))}
        </div>
      )}
      {payStep ? (
        <div data-tm-step="pay">
          <p className="tm-eyebrow">{stepWords(4, 'Pay your ticket')}</p>
          {payStep}
        </div>
      ) : step === 1 ? (
        <div data-tm-step="1">
          <p className="tm-eyebrow">{stepWords(1, 'Your level')}</p>
          <LevelList value={level} onPick={setLevel} previous={previous ?? undefined} recommended={recommended ?? undefined} counts={t.levelCounts} />
          {/* Zip 127 (mockups/1): one row, "Not sure?" on the left, the boxed key on the right (its own right-aligned line when it does not fit). */}
          <div className={t.levelCounts ? 'tm-level-foot' : undefined}>
            <p className="tm-help tm-level-note" data-tm-level-note>
              Not sure? Ask {org}.
            </p>
            {t.levelCounts && <LevelKey />}
          </div>
          <SheetBottom>
            <button type="button" className="btn" disabled={level === null || levelUp !== null || (sendsFrom(1) && busy)} onClick={next} data-tm-next>
              {sendsFrom(1) ? (busy ? 'Signing up…' : nextWords) : 'Next'}
            </button>
          </SheetBottom>
          {levelUp && open && (
            <LevelUp
              from={levelUp.from}
              to={levelUp.to}
              onDone={() => {
                setLevelUp(null);
                afterLevel();
                // Review: Next is gone with step 1, so focus moves to the next step (not lost on the page).
                requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-tm-step="partner"] button, [data-tm-step="2"] button, [data-tm-step="2"]')?.focus({ preventScroll: true }));
              }}
            />
          )}
        </div>
      ) : step === 2 ? (
        <div data-tm-step="partner">
          <p className="tm-eyebrow">{stepWords(2, 'Your partner')}</p>
          <PartnerStep
            people={people}
            picked={partner}
            onPick={setPartner}
            onOpen={() => {
              setPartner(null);
              if (sendsFrom(2)) void send(null);
              else setStep(3);
            }}
          />
          <SheetBottom>
            {locked === null && (
              <button type="button" className="btn secondary" onClick={() => setStep(1)} data-tm-back>
                Back
              </button>
            )}
            <button type="button" className="btn" disabled={!partner || (sendsFrom(2) && busy)} onClick={() => (sendsFrom(2) ? send() : setStep(3))} data-tm-next>
              {sendsFrom(2) ? (busy ? 'Signing up…' : nextWords) : 'Next'}
            </button>
          </SheetBottom>
        </div>
      ) : (
        <div data-tm-step="2">
          {/* Zip 64 (mock 02): the clearer words; the start time is on the ticket. */}
          <p className="tm-eyebrow">{stepWords(3, 'Your dates')}</p>
          {!t.finalDate && <p className="tm-help" data-tm-dates-help>{DATES_HELP}</p>}
          <DatesPicker t={t} picked={picked} setPicked={setPicked} />
          {t.formatTbd && <VoteBlock vote={vote} onPick={setVote} />}
          <SheetBottom>
            {steps.length > 1 && (
              <button type="button" className="btn secondary" onClick={() => setStep(partnerOn ? 2 : 1)} data-tm-back>
                Back
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy || picked.length === 0 || level === null}
              onClick={() => (fewDates(picked.length, t.openDates.length) ? setAskFew(true) : send())}
              data-tm-submit
            >
              {busy ? 'Signing up…' : 'Sign up'}
            </button>
          </SheetBottom>
        </div>
      )}
      {/* Zip 115 (PLAYER 3b, every style): 2 dates or fewer picked, more offered. */}
      <ConfirmDialog
        open={askFew && open}
        title={`Only ${picked.length} ${picked.length === 1 ? 'date' : 'dates'} picked`}
        body={
          <p className="tm-confirm-text" data-tm-few-dates>
            Pick every date you can make. More dates means more players, and a better shot at a full night.
          </p>
        }
        cancelLabel="Pick more dates"
        confirmLabel="Sign up anyway"
        danger
        busy={busy}
        onCancel={() => setAskFew(false)}
        onConfirm={() => {
          setAskFew(false);
          send();
        }}
      />
    </Sheet>
  );
}

function EditSheet({
  t,
  open,
  busy,
  onClose,
  onBackOut,
  onSubmit,
}: {
  t: PlayerTournamentView;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onBackOut: () => void;
  /** `dates` null: the dates were not touched (nothing to send). `vote` null: the format vote was not touched. */
  onSubmit: (dates: string[] | null, vote: FormatVote | null) => void;
}) {
  const me = t.me!;
  // Zip 60: their own format vote, changeable until the date is locked.
  const [vote, setVote] = useState<FormatVote>(me.formatVote ?? DEFAULT_FORMAT_VOTE);
  const voteTouched = !!t.formatTbd && vote !== (me.formatVote ?? DEFAULT_FORMAT_VOTE);
  // Only the dates still open count (once the date is picked, that one date). Untouched dates are not sent.
  const [pickedRaw, setPickedRaw] = useState<string[]>(me.dates);
  // Only the dates still open count, also after a reload under the open sheet (a date that closed drops out and is never sent).
  const picked = pickedRaw.filter((d) => t.openDates.includes(d));
  const [touched, setTouched] = useState(false);
  const setPicked = (d: string[]) => {
    setTouched(true);
    setPickedRaw(d);
  };
  return (
    <Sheet calmFocus open={open} title="Edit my sign-up" onClose={onClose} className="tm-sheet">
      {/* Alex: dates only. The level was picked once at sign-up; only the organizer changes it. */}
      {t.openDates.length > 0 && (
        <>
          {/* Zip 64: the same line as Sign up, without the step label (only while the date is still to be picked). */}
          {t.finalDate ? (
            <p className="tm-eyebrow tm-eyebrow-dates">Your date</p>
          ) : (
            <p className="tm-help tm-eyebrow-dates" data-tm-dates-help>
              {DATES_HELP}
            </p>
          )}
          <DatesPicker t={t} picked={picked} setPicked={setPicked} summary={false} />
        </>
      )}
      {t.formatTbd && <VoteBlock vote={vote} onPick={setVote} />}
      <SheetBottom stack>
        <button type="button" className="btn" disabled={busy || (!touched && !voteTouched) || (touched && picked.length === 0)} onClick={() => onSubmit(touched ? picked : null, voteTouched ? vote : null)} data-tm-save>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" className="tm-quiet-link" onClick={onBackOut} data-tm-backout>
          Drop out of tournament
        </button>
      </SheetBottom>
    </Sheet>
  );
}

/** Zip 162 (mock 6): the plain "Drop out" link under a Who's in list; the same confirmation as the big card's Drop out. */
function SheetDrop({ onDropOut }: { onDropOut: () => void }) {
  return (
    <button type="button" className="tm-quiet-link tc-tw-drop" onClick={onDropOut} data-tw-drop>
      Drop out
    </button>
  );
}

function WhoSheet({ t, open, onClose, onName, onDropOut }: { t: PlayerTournamentView; open: boolean; onClose: () => void; onName?: () => void; onDropOut?: () => void }) {
  // Zip 115 (PLAYER 8 and 9): Pick your partner's Who's in: the pairs joined, then the open players, the page-colored sheet like Who's in.
  if (t.partner)
    return (
      <Sheet calmFocus open={open} title={t.name} onClose={onClose} className="tc-tw-overlay">
        <div className="tc-tw stack">
          <PartnerWho p={t.partner} onName={onName} />
          {onDropOut && <SheetDrop onDropOut={onDropOut} />}
        </div>
      </Sheet>
    );
  return (
    <Sheet calmFocus open={open} title="Who’s signed up" onClose={onClose} className="tm-sheet">
      <ol className="tm-who" aria-label="Signed up">
        <li className="tm-who-head" aria-hidden="true">
          <span className="tm-head-label">Signed up</span>
          <span className="tm-chip">{t.names.length}</span>
        </li>
        {t.names.length === 0 && (
          <li>
            <span />
            <span />
            <span className="tm-who-name">Nobody yet</span>
          </li>
        )}
        {t.names.map((name, i) => (
          <li key={`${name}-${i}`} data-tm-who-row>
            <span className="tm-who-n">{i + 1}</span>
            <span className="tm-who-ball" aria-hidden="true">
              <Pickleball />
            </span>
            <span className="tm-who-name">{name}</span>
          </li>
        ))}
      </ol>
      {onDropOut && <SheetDrop onDropOut={onDropOut} />}
    </Sheet>
  );
}
