import type { CurrencyCode } from '../../types/clinic';
import { formatCurrency } from '../../utils/money';

/**
 * Presentation-only currency wrapper. It calls the existing canonical
 * formatter and isolates the result from RTL bidi reordering.
 * No monetary value is modified, rounded, or converted here.
 */

export interface MoneyProps {
  amount: number;
  currency?: CurrencyCode;
  locale?: 'en' | 'ar';
  className?: string;
}

export function Money({
  amount,
  currency = 'EGP',
  locale = 'en',
  className,
}: MoneyProps) {
  return (
    <span
      dir="ltr"
      className={[
        'font-mono-data ltr-isolate tabular-nums',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {formatCurrency(amount, currency, locale)}
    </span>
  );
}
