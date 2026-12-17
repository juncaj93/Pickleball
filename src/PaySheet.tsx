// The site's Pay sheet (PAY_SHEET), in its own file since Zip 56 so the tournament's ticket screens (src/tournament/, their own download) show
// exactly the same sheet as a game card: "Pay Alex $16", "Open Venmo", "Copy Venmo @handle", the Apple Pay / Zelle / cash
// line and "I paid". Moved from src/pages/PlayerHome.tsx word for word; the only change is that it needs just the three group facts it reads
// (a game card still passes the whole screen's data).
import type { GroupView } from '../shared/api';
import { formatPrice, parseVenmoHandle } from '../shared/money';
import { copyText, demoOn, openVenmo } from './lib';
import { Sheet, useToast } from './ui';
import type { ClaimVia } from '../shared/payCheck';
import { TakeBackLink, Verifying } from './TakeBack';

/** View as / Pretend (the demo copy): what Pay and I paid say, since nothing is sent or saved (Zip 31; real phones never see these). */
export const DEMO_PAY_TOAST = 'Demo, nothing saved. Venmo would open here.';

export type PayBodyProps = {
  g: { group: Pick<GroupView['group'], 'organizerName' | 'venmoUrl' | 'zelleNumber'> };
  cents: number;
  pay: { url: string | null; appUrl: string | null };
  onTapPay: () => void;
  onPaid: () => void;
  /** Something about this game is being saved (the button is off). */
  busy: boolean;
  /** This button's own save (its label says so). */
  saving: boolean;
  /**
   * Zip 160: Open Venmo and Copy Venmo @handle also send this sheet's I paid at once (the same save as the I paid button, told how it was
   * sent). Left out: those two buttons only open or copy, as before.
   */
  onClaim?: (via: ClaimVia) => void;
  /**
   * Zip 162 (mocks 3 and 4): a tournament ticket's small block between the title and Open Venmo: the name and the full ticket price, the early
   * bird line while it runs, and the credit on the ticket (shared/tournamentTickets.ts paySheetLines). Left out (games): no block, as before.
   */
  ticket?: { name: string; priceCents: number; early: string | null; creditCents: number };
  /**
   * Zip 169 (mock 3): the quiet gray "Pay later" under I paid. It closes the sheet and leaves the player on the list, unpaid (nothing is
   * sent). Tickets only; a game's sheet has none.
   */
  onLater?: () => void;
  /**
   * Zip 169 (mock 5): their I paid is waiting to be verified. The body is the ticket block, "Verifying payment", "You can leave this page.",
   * Done (closes) and "Didn't pay?" under it (5 minutes, `until`; `onDidntPay` takes the I paid back and the Pay buttons come back).
   */
  verifying?: { until: string | undefined; onDone: () => void; onDidntPay: () => void } | null;
};

/** The ticket's name and price block (Zip 162), shared by the pay body and the verifying body. */
function TicketBlock({ ticket }: { ticket: NonNullable<PayBodyProps['ticket']> }) {
  return (
    <div className="tc-pay" data-pay-ticket>
      <div className="tc-pay-row">
        <span className="tc-pay-name">{ticket.name}</span>
        <span className="tc-pay-amt" data-pay-ticket-price>
          {formatPrice(ticket.priceCents)}
        </span>
      </div>
      {ticket.early && (
        <p className="tc-pay-early" data-tc-pay-early>
          {ticket.early}
        </p>
      )}
      {ticket.creditCents > 0 && (
        <div className="tc-pay-row tc-pay-credit" data-tc-pay-credit>
          <span>Credit</span>
          <span className="tc-pay-amt">−{formatPrice(ticket.creditCents)}</span>
        </div>
      )}
    </div>
  );
}

/**
 * The inside of the Pay sheet (Zip 169: its own piece, so the sign-up's step 2 of 2 shows exactly the same buttons inside its own sheet).
 */
export function PayBody({ g, cents, pay, onTapPay, onPaid, busy, saving, onClaim, ticket, onLater, verifying }: PayBodyProps) {
  const toast = useToast();
  const parsed = parseVenmoHandle(g.group.venmoUrl);
  const handle = parsed.ok && parsed.handle && !parsed.handle.startsWith('id:') ? parsed.handle : null;
  const zelle = (g.group.zelleNumber ?? '').trim();
  if (verifying) {
    return (
      <div className="pay-sheet pay-verifying" data-pay-sheet data-pay-verifying>
        {ticket && <TicketBlock ticket={ticket} />}
        <Verifying className="pay-vf" />
        <button type="button" className="btn pay-done" data-pay-done onClick={verifying.onDone}>
          Done
        </button>
        <div className="pay-foot">
          <TakeBackLink until={verifying.until} disabled={busy} onTap={verifying.onDidntPay} />
        </div>
      </div>
    );
  }
  return (
    <div className="pay-sheet" data-pay-sheet>
      {ticket && <TicketBlock ticket={ticket} />}
      <div className="pay-pair">
        <a
          className="btn"
          href={pay.url ?? undefined}
          data-app-href={pay.appUrl ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Pay ${formatPrice(cents)} with the Venmo app`}
          onClick={(e) => {
            // View as / Pretend (the demo copy): Venmo never opens, so the tap says so and marks it paid on the copy (nothing saved).
            if (demoOn()) {
              e.preventDefault();
              toast(DEMO_PAY_TOAST);
              onPaid();
              return;
            }
            onTapPay();
            // Zip 160: the I paid goes first, so it is on its way before the phone hands over to the Venmo app.
            onClaim?.('venmo');
            openVenmo(e, pay);
          }}
        >
          {ticket ? `Open Venmo · ${formatPrice(cents)}` : 'Open Venmo'}
        </a>
        {handle && (
          <button
            className="btn outline"
            data-copy-venmo
            onClick={async () => {
              onTapPay();
              const copied = await copyText(`@${handle}`);
              toast(copied ? `Copied @${handle}` : "Couldn’t copy.", copied ? 'ok' : 'error');
              // Zip 160: copying the handle sends the I paid too (View as / Pretend: marked on the copy only, as I paid is there).
              if (onClaim) {
                if (demoOn()) onPaid();
                else onClaim('copy');
              }
            }}
          >
            Copy Venmo @{handle}
          </button>
        )}
      </div>
      {zelle && (
        <p className="pay-alt">
          No Venmo? Apple Pay or Zelle <span className="nowrap">{zelle}</span>, or cash.
        </p>
      )}
      <button className="btn paid-soft" data-sheet-paid disabled={busy} onClick={onPaid}>
        {!saving && (
          <svg className="paid-check" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {saving ? 'Saving…' : 'I paid'}
      </button>
      {onLater && (
        <div className="pay-foot">
          <button type="button" className="link-btn pay-later" data-pay-later onClick={onLater}>
            Pay later
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * PAY_SHEET: the small bottom sheet a Pay button opens. Title with the amount, the Venmo app link (the same link Pay always
 * had), a button that copies the organizer's Venmo handle (so nobody is left on an "invalid address" page), one gray line for
 * Apple Pay / Zelle / cash, and "I paid" (the same action as the card's own). Nothing else.
 */
export function PaySheet({
  open,
  onClose,
  ...body
}: PayBodyProps & {
  open: boolean;
  onClose: () => void;
}) {
  const first = (body.g.group.organizerName ?? '').trim().split(/\s+/)[0] || 'the organizer';
  // Zip 163 (mock C): a ticket's sheet is "Pay Entry" and its Open Venmo carries the amount ("Open Venmo · $13", the same cents as the link).
  // A game's sheet is unchanged ("Pay Alex $14", "Open Venmo").
  return (
    <Sheet open={open} title={body.ticket ? 'Pay Entry' : `Pay ${first} ${formatPrice(body.cents)}`} onClose={onClose}>
      <PayBody {...body} />
    </Sheet>
  );
}
