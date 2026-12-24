// Zip 115 (🎾115.partner): Pick your partner, the organizer's card: the Pairs button's words and Text group. The Pairs sheet itself is
// PairsSheet.tsx (its own file since Zip 193, loaded when it is first opened).
import type { AdminTournamentView } from '../../../shared/tournament';
import { pairState, pairsLine } from '../../../shared/partner';
import { smsHref } from '../../../shared/messages';
import { isIOS } from '../../lib';
import type { AdminCtx } from '../Admin';
import './partner-pairs.css';

/** The Pairs button's second line, from the sign-ups the card already has (no ratings, no new read): "4 pairs · 2 waiting · 1 looking". */
export function pairsButtonLine(t: AdminTournamentView): string {
  return pairsLine(stateOf(t));
}
/** Waiting on someone (a pair to approve, or an ask not answered): the pill's "2 waiting". */
export function waitingCount(t: AdminTournamentView): number {
  const s = stateOf(t);
  return s.pairs.filter((p) => !p.approved).length + s.asks.length;
}
function stateOf(t: AdminTournamentView) {
  return pairState(
    t.signups.map((x) => ({ playerId: x.playerId, name: x.name, status: 'in', level: x.level, partnerId: x.partnerId ?? null, partnerAt: x.partnerAt ?? null, teamName: x.teamName ?? null, pairOk: x.pairOk ?? null })),
  );
}

/**
 * TEXT GROUP (ADMIN 1, Remind's place on a Pick your partner card): Messages with every active player's number and the invite ("The Cold Open
 * is Pick your partner: sign up and pick who you play with. <link>"). The organizer taps Send; the site never sends a text.
 */
export function textGroupHref(ctx: AdminCtx, t: AdminTournamentView, link: string): { href: string; missing: string[] } {
  const org = ctx.d.me?.id ?? null;
  const list = ctx.d.players.filter((p) => p.isActive && p.id !== org);
  const phones = list.map((p) => p.phone).filter((p): p is string => !!p);
  const body = `${t.name} is Pick your partner. Sign up and pick who you want to play with: ${link}`;
  return { href: smsHref(phones.length ? phones : null, body, isIOS), missing: list.filter((p) => !p.phone).map((p) => p.name) };
}
