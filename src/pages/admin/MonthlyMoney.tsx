import { formatPrice } from '../../../shared/money';
import '../../credit-admin.css';

export const STATE_TEXT = { played: '', not_finalized: 'Not finalized yet, paid ahead', canceled: 'Canceled, not counted', upcoming: 'Not played yet', not_played: 'Not played, not counted' };

/** "−$48", but plain "$0" when there is nothing to take off. */
export const minus = (cents: number) => (cents === 0 ? formatPrice(0) : `−${formatPrice(cents)}`);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-10" as "October 2026". */
export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

