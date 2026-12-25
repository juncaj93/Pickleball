import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { AdminSessionView } from '../../../shared/api';
import { courtStatus, courtSwitchOf } from '../../../shared/court';
import { gameMinutes, lengthWords } from '../../../shared/gameLength';
import { rosterLine } from '../../../shared/guestSpot';
import { cardTime, formatShortDate, formatTime, localParts, weekFade } from '../../../shared/time';
import { paidShort, shortLength } from '../../crBadge';
import { useNow } from '../../lib';
import { RollText, useJustChanged, useLiveChanged } from '../../motion';
import { tsClass, tsKind, tsTime, useCourtFlip, type TsKind } from '../../timeShift';
import { PlayersLine } from '../../ui';
import { adminTileDay } from '../../zip7';
import { DateTile } from '../PlayerHome';
import type { AdminCtx } from '../Admin';
import { ConfirmLine, CourtButton, DirectionsButton, HolidayTab } from './CardR2';
import { circleKind, circleWords, crOn, TileBadge } from './CourtReserveCards';
import { GameMenu } from './GameMenu';
import { courtLine, ShortPanel } from './Sessions';
import { ShortGameTilePill } from './ShortGame';
import { isPlayed, lateDropsAll } from './todo';

/**
 * One PAST game in History > Sessions (the sheet a row opens). Home's games are week rows since Zip 197 (HomeRow.tsx); a past game keeps the
 * card it always had: the tile, the time and the length on the left, the paid pill, the names, and its Played or Canceled line. Every game
 * here is over, so what only a coming game shows (Book, "Opens 12/8", the status button, In / Out, the cancel-by line) is not drawn.
 */
export function PastCard({ ctx, s }: { ctx: AdminCtx; s: AdminSessionView }) {
  const tz = ctx.d.group.timezone;
  const now = useNow();
  const court = courtStatus(
    { ...s, canceled: s.state.flags.canceled, started: s.state.flags.started, past: s.state.flags.past, bookingOpen: s.state.flags.bookingWindowOpen },
    tz,
  );
  if (s.state.flags.canceled && s.cancelReason && s.courtState !== 'not_opened') court.text = `Canceled - ${s.cancelReason}`;
  const switchValue = courtSwitchOf(s);
  const meId = ctx.d.me?.id ?? null;
  const meIn = !!meId && s.roster.some((r) => r.playerId === meId && r.status === 'confirmed');
  // Zip 42 "Guest spot": each guest right after its host (rosterLine gives the plain names when there is no guest).
  const { names: confirmedNames, guestAt } = rosterLine(s.roster);
  const canceled = s.state.flags.canceled;
  const start = cardTime(s.startsAt, s.endsAt, tz).start;
  const inCount = s.payableCount;
  const ts: TsKind | null = tsKind(court.kind);
  const flip = useCourtFlip(`admin-${s.id}`, ts);
  const whoKey = s.roster.filter((r) => r.status === 'confirmed' || r.status === 'waitlisted').map((r) => `${r.playerId}:${r.status}`).join(',');
  const whoChanged = useLiveChanged(whoKey);
  const paidFlash = useLiveChanged(s.paidCount);
  const blink = whoChanged || paidFlash;
  const timeFade = useJustChanged(start, 300);
  const cr = crOn(ctx.d);
  const circle = cr ? circleKind(court) : null;
  const length = lengthWords(gameMinutes(s.startsAt, s.endsAt));
  // Zip 29: the Court | arrow button is for today's game and the coming ones; a game on an earlier day keeps what it showed (the cancel-by clock / nothing).
  const dayNum = (ms: number) => {
    const p = localParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const todayOrComing = dayNum(Date.parse(s.startsAt)) >= dayNum(now);
  // Zip 29: everyone who is in has paid (a green check), or somebody still owes (amber $). Nobody in yet: the plain green $ as before.
  const paidState = inCount > 0 ? (s.paidCount >= inCount ? 'all' : 'owed') : 'none';
  // Zip 158: on the game's own date (Eastern), while the game has not ended and somebody confirmed still owes, the money pill is amber.
  // Before game day it stays gray; once the game is over (or finalized) it behaves as before.
  const gameDayOwed = paidState === 'owed' && !canceled && !isPlayed(s) && dayNum(Date.parse(s.startsAt)) === dayNum(now) && !(now >= Date.parse(s.endsAt));
  // The money pill opens the players list (one opener for the sync-on and sync-off cards).
  const openPlayers = () => ctx.open('roster', s.id);
  if (cr) {
    // Zip 121b layout polish (Alex, Dec 3; only while the sync is on): the tile (the folded row's size) with its court badge, the time and the
    // short length under it, centered on the card; to its right [paid pill] [court button] [gear], then the balls, then the names, each row
    // starting at the pill's left edge. No directions button here (the court button opens the map). Narrow: CrTop puts the pill and the
    // button on their own row (two equal halves) and the gear stays top right. Same data, same taps, same rules as the card above.
    const dayLabel = formatShortDate(s.startsAt, tz);
    const courtShown = todayOrComing;
    const crLength = shortLength(gameMinutes(s.startsAt, s.endsAt));
    return (
      <div className="r2-wrap">
        <article
          id={`session-${s.id}`}
          tabIndex={-1}
          className={`card scard scard-r2 scard86 cr86 court-${court.kind}${blink ? ' m-blink' : ''}`}
          data-court={court.kind}
          data-switch={switchValue}
          data-me-in={meIn ? 'yes' : undefined}
          data-fade={weekFade(s.startsAt, now, tz) || undefined}
          data-remind={s.state.flags.bookingPromptDue || undefined}
          data-r2-card
          data-cr
          aria-labelledby={`as-${s.id}`}
        >
          {/* The card's heading first, as before (screen readers reach it before the buttons). */}
          <h2 id={`as-${s.id}`} className="sr-only">
            {dayLabel}, {formatTime(s.startsAt, tz)}
            {s.courts === 2 ? ', 2 courts' : ''}
          </h2>
          <CrTop foot={!canceled} court={!canceled && courtShown} fit={`${s.paidCount}/${inCount}/${court.kind}/${s.courtNum ?? ''}+${s.courtNum2 ?? ''}`}>
            <div className="scard-tilecol cr-tilecol">
              <div className="cr-tilebox">
                <DateTile iso={s.startsAt} tz={tz} ts={tsClass(ts, flip)} day={adminTileDay(ctx.d, s)} />
                {circle && !canceled && <TileBadge kind={circle} label={`${dayLabel}: ${circleWords(circle, s, tz)}`} />}
              </div>
              <div className={`scard-time${tsClass(ts, flip)}${timeFade ? ' m-time-fade' : ''}`} data-card-time data-ts={ts ?? undefined} aria-hidden="true">
                {tsTime(start, ts)}
              </div>
              {crLength && (
                <div className="scard-length" data-card-length aria-hidden="true">
                  {crLength}
                </div>
              )}
              {/* Zip 172: a 2-court game says so, quietly, under the length (never "1 court"). */}
              {s.courts === 2 && (
                <div className="scard-length" data-card-courts aria-hidden="true">
                  2 courts
                </div>
              )}
              <ShortGameTilePill ctx={ctx} s={s} />
            </div>
            {!canceled && (
              <span className="cr-pair">
                <button
                  type="button"
                  className={`r86-paid cr-paid${paidFlash ? ' m-flash' : ''}`}
                  data-paid-cell
                  data-paid-state={paidState}
                  data-gameday-owed={gameDayOwed ? 'yes' : undefined}
                  data-all-paid={inCount > 0 && s.paidCount === inCount ? 'yes' : undefined}
                  aria-label={`${s.paidCount} of ${inCount} paid. Open the players list.`}
                  onClick={openPlayers}
                >
                  <span className="r86-paid-mark" aria-hidden="true">
                    {/* Zip 121b: the "$" stays in every state (all paid shows in the pill's own color). */}$
                  </span>
                  <span className="r86-paid-text">
                    <RollText text={paidShort(s.paidCount, inCount)} />
                  </span>
                </button>
                {courtShown && (
                  <span className="cr-court">
                    <CourtButton ctx={ctx} s={s} dayLabel={dayLabel} />
                  </span>
                )}
              </span>
            )}
            <div className="r2-gear cr-gear">
              {/* Zip 32: a played (finalized) game has no gear. Zip 121 auto-in: no In or Out here at all. */}
              {!isPlayed(s) && <GameMenu ctx={ctx} s={s} />}
            </div>
            <div className="r2-mid cr-body">
              <div className="court-line top-line">{courtLine(court)}</div>
              {s.hiddenFromPlayers && canceled && (
                <div className="small muted hidden-tag" data-hidden-tag>
                  Not shown to players
                </div>
              )}
              {s.note && (
                <div className="game-note">
                  {s.note}
                </div>
              )}
              {lateDropsAll(s).length > 0 && (
                <div className="late-line">
                  <span className="late-tag">Late drop</span> {lateDropsAll(s).map((r) => `${r.name} ${formatTime(r.lateDropAt!, tz)}`).join(', ')}
                </div>
              )}
              {!canceled && <PlayersLine names={confirmedNames} {...(guestAt ? { guestAt } : {})} everyone={ctx.d.players.map((p) => p.name)} />}
              {s.timeCheck && <ConfirmLine ctx={ctx} s={s} />}
            </div>
          </CrTop>
          {s.state.flags.shortOnPlayers && <ShortPanel ctx={ctx} s={s} />}
        </article>
        {s.holiday && <HolidayTab ctx={ctx} s={s} />}
      </div>
    );
  }
  return (
    <div className="r2-wrap">
      <article
        id={`session-${s.id}`}
        tabIndex={-1}
        className={`card scard scard-r2 scard86 court-${court.kind}${blink ? ' m-blink' : ''}`}
        data-court={court.kind}
        data-switch={switchValue}
        data-me-in={meIn ? 'yes' : undefined}
        data-fade={weekFade(s.startsAt, now, tz) || undefined}
        data-remind={s.state.flags.bookingPromptDue || undefined}
        data-r2-card
        aria-labelledby={`as-${s.id}`}
      >
        <div className="r2-top">
          <div className="scard-tilecol">
            <DateTile iso={s.startsAt} tz={tz} ts={tsClass(ts, flip)} day={adminTileDay(ctx.d, s)} />
            <div className={`scard-time${tsClass(ts, flip)}${timeFade ? ' m-time-fade' : ''}`} data-card-time data-ts={ts ?? undefined} aria-hidden="true">
              {tsTime(start, ts)}
            </div>
            {/* Zip 29: the game's own length ("2 hours", "1.5 hours") in small gray under the time. */}
            {length && (
              <div className="scard-length" data-card-length aria-hidden="true">
                {length}
              </div>
            )}
            {s.courts === 2 && (
              <div className="scard-length" data-card-courts aria-hidden="true">
                2 courts
              </div>
            )}
            <ShortGameTilePill ctx={ctx} s={s} />
          </div>
          <div className="r2-mid">
            <h2 id={`as-${s.id}`} className="sr-only">
              {formatShortDate(s.startsAt, tz)}, {formatTime(s.startsAt, tz)}
            </h2>
            <div className="court-line top-line">{courtLine(court)}</div>
            {s.hiddenFromPlayers && canceled && (
              <div className="small muted hidden-tag" data-hidden-tag>
                Not shown to players
              </div>
            )}
            {s.note && (
              <div className="game-note">
                {s.note}
              </div>
            )}
            {lateDropsAll(s).length > 0 && (
              <div className="late-line">
                <span className="late-tag">Late drop</span> {lateDropsAll(s).map((r) => `${r.name} ${formatTime(r.lateDropAt!, tz)}`).join(', ')}
              </div>
            )}
            {!canceled && (
              <PlayersLine
                names={confirmedNames}
                {...(guestAt ? { guestAt } : {})}
                everyone={ctx.d.players.map((p) => p.name)}
              />
            )}
            {s.timeCheck && <ConfirmLine ctx={ctx} s={s} />}
          </div>
          <div className="r2-gear">
            {/* Zip 32 (bug fix): a played (finalized) game has no gear: its menu (Players, Cancel session) was clipped by the sheet, and Reopen is the way to change it. */}
            {!isPlayed(s) && <GameMenu ctx={ctx} s={s} />}
          </div>
        </div>
        {!canceled && (
          <div className="r86-foot" data-r2-foot>
            {/* Zip 100: the paid pill, then the court (or Book) and directions as one pair. The row sits under the names when it fits, spans
                the card when it does not, and only then puts the paid pill on its own line with the pair together under it (src/admin-card86.css). */}
            <div className="r86-foot-row">
            <button
              type="button"
              className={`r86-paid${paidFlash ? ' m-flash' : ''}`}
              data-paid-cell
              data-paid-state={paidState}
                  data-gameday-owed={gameDayOwed ? 'yes' : undefined}
              data-all-paid={inCount > 0 && s.paidCount === inCount ? 'yes' : undefined}
              aria-label={`${s.paidCount} of ${inCount} paid. Open the players list.`}
              onClick={openPlayers}
            >
              <span className="r86-paid-mark" aria-hidden="true">
                {paidState === 'all' ? (
                  <svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m3.6 8.4 2.8 2.8 6-6.4" />
                  </svg>
                ) : (
                  '$'
                )}
              </span>
              <span className="r86-paid-text">
                <RollText text={`${s.paidCount} of ${inCount} paid`} />
              </span>
            </button>
            {todayOrComing && (
              <span className="r86-foot-end">
                <CourtButton ctx={ctx} s={s} dayLabel={formatShortDate(s.startsAt, tz)} />
                <DirectionsButton dayLabel={formatShortDate(s.startsAt, tz)} />
              </span>
            )}
            </div>
          </div>
        )}
        {s.state.flags.shortOnPlayers && <ShortPanel ctx={ctx} s={s} />}
      </article>
      {s.holiday && <HolidayTab ctx={ctx} s={s} />}
    </div>
  );
}

/**
 * Zip 121b: the open card's grid (src/courtreserve.css). It measures, in the browser, how wide the paid pill and the court button are at
 * their natural width (their real words, at the phone's real text size) and picks the first layout where both fit, never cut, never
 * overlapping:
 *  - wide: [pill] [button] [gear] beside the tile (two equal columns), the balls and the names under them (iPhone Air, 390);
 *  - stack: the pill over the button beside the tile (still the same width), the gear top right, the balls and names across the card under
 *    the tile (320 to 375, bigger text);
 *  - full: each on its own row across the card (Larger Text on the narrowest phones).
 * `fit`: what the words depend on (the check runs again when it changes, and on every width change).
 */
function CrTop({ foot, court, fit, children }: { foot: boolean; court: boolean; fit: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'wide' | 'stack' | 'full'>('wide');
  useLayoutEffect(() => {
    const top = ref.current;
    if (!top || !foot) return;
    // Its width with nothing squeezing it (its own words on one line), then back as it was.
    const natural = (el: HTMLElement | null) => {
      if (!el) return 0;
      const was = el.style.cssText;
      el.style.width = 'max-content';
      el.style.minWidth = 'max-content';
      el.style.flex = 'none';
      const n = el.getBoundingClientRect().width;
      el.style.cssText = was;
      return n;
    };
    const check = () => {
      const gap = parseFloat(getComputedStyle(top).columnGap) || 0;
      const tile = top.querySelector<HTMLElement>('.cr-tilecol')?.getBoundingClientRect().width ?? 58;
      const gear = top.querySelector<HTMLElement>('.cr-gear')?.getBoundingClientRect().width ?? 44;
      const need = Math.max(natural(top.querySelector<HTMLElement>('[data-paid-cell]')), natural(top.querySelector<HTMLElement>('.cr-court > .r86-court')));
      const beside = top.clientWidth - tile - gear - 2 * gap;
      const wide = court ? (beside - gap) / 2 : beside;
      setMode(need <= wide + 0.5 ? 'wide' : need <= beside + 0.5 ? 'stack' : 'full');
    };
    check();
    // Only the card's width and the words' own size can change the answer (the card growing taller from its own layout does not), so the
    // card is watched for a new width and the words for a new size (the text size changed), and nothing loops.
    let width = top.clientWidth;
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            const words = entries.some((e) => e.target !== top);
            if (!words && top.clientWidth === width) return;
            width = top.clientWidth;
            check();
          });
    ro?.observe(top);
    for (const w of top.querySelectorAll('[data-paid-cell] .r86-paid-text, .cr-court .r86-court')) ro?.observe(w);
    // The site's font arrives after the first paint: check again with its real widths.
    document.fonts?.ready.then(check).catch(() => {});
    return () => ro?.disconnect();
  }, [foot, court, fit]);
  return (
    <div
      ref={ref}
      className="cr-top"
      data-foot={foot ? undefined : 'none'}
      data-court-cell={court ? undefined : 'none'}
      data-fit={foot && mode !== 'wide' ? mode : undefined}
    >
      {children}
    </div>
  );
}
