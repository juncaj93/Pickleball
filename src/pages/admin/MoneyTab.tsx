import type { AdminCtx } from '../Admin';
import { MoneyTabR2 } from './MoneyR2';
import { MoneyTabRework } from './MoneyReworkScreen';

/**
 * Everything about money in one place: the month at the top, then each
 * session's payments (Mark paid, who played and the final price, Reopen).
 */
export function MoneyTab({ ctx }: { ctx: AdminCtx }) {
  // The Money page rework (MONEY_REWORK): Games and Totals with the month box. Off: exactly as before.
  if (ctx.d.moneyRework === true) return <MoneyTabRework ctx={ctx} />;
  // Admin screens, round 2 (ADMIN_R2): one tight list by date. Off: exactly as before.
  return <MoneyTabR2 ctx={ctx} />;
}

