// Zip 146 (🎾146.remind): the organizer's "Not signed up" sheet, opened by Remind on the tournament card's Sign up step. One row per person
// (initial, name, level in gray parentheses, a Text button that opens Messages to THAT person), then the group message and "Text the group"
// (Messages with the message filled in and nobody chosen). The site never sends a text: the organizer taps Send in Messages himself.
import { levelLabel, type AdminTournamentView } from '../../../shared/tournament';
import { nsGroupText, nsPersonText } from '../../../shared/tournamentNudge';
import { siteAddress, smsHref } from '../../../shared/messages';
import { isIOS } from '../../lib';
import { Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import './tournament-card146.css';

export function NotSignedUpSheet({ ctx, t, open, onClose }: { ctx: AdminCtx; t: AdminTournamentView; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const ns = t.notSignedUp;
  if (!ns) return null;
  const site = siteAddress(ctx.d.group.playerLink);
  const phoneOf = new Map(ctx.d.players.map((p) => [p.id, p.phone]));
  const people = ns.players;
  const groupBody = nsGroupText(ns.mode, people.map((p) => p.name), t.name, site);
  return (
    <Sheet calmFocus open={open} title="Not signed up" onClose={onClose} className="tm86-sheet tm146-sheet">
      <div className="tm146-body" data-tm146-sheet>
        <p className="tm146-sub" data-tm146-sub>
          {t.name} · {people.length} {people.length === 1 ? 'person' : 'people'}
        </p>
        <ul className="tm146-list">
          {people.map((p) => {
            const phone = phoneOf.get(p.playerId);
            return (
              <li key={p.playerId} className="tm146-row" data-tm146-row>
                <span className="tm146-initial" aria-hidden="true">
                  {p.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="tm146-name">
                  {p.name}
                  {p.level !== null && <span className="tm146-level"> ({levelLabel(p.level)})</span>}
                </span>
                {phone ? (
                  <a className="tm146-text" href={smsHref(phone, nsPersonText(ns.mode, p.name, t.name, site), isIOS)} aria-label={`Text ${p.name}. Opens Messages.`} data-tm146-text>
                    Text
                  </a>
                ) : (
                  <button type="button" className="tm146-text tm146-text-off" aria-disabled="true" aria-label={`No number for ${p.name}`} onClick={() => toast(`No number for ${p.name}`)} data-tm146-text data-tm146-nonumber>
                    Text
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <div className="tm146-group" data-tm146-group>
          <p className="tm146-group-label">GROUP MESSAGE</p>
          <p className="tm146-group-text" data-tm146-group-text>
            {groupBody}
          </p>
        </div>
        <a className="tm146-primary" href={smsHref(null, groupBody, isIOS)} aria-label="Text the group. Opens Messages with the message filled in." data-tm146-textgroup>
          Text the group
        </a>
      </div>
    </Sheet>
  );
}
