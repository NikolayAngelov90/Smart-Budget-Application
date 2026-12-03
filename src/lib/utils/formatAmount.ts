import type { SupportedLocale } from '@/i18n/config';
import { intlLocale } from '@/lib/utils/currency';

/**
 * Formats an amount in the USER's currency, in the APP's language (Phase B,
 * 2026-12-03). The locale is required: until this change this used
 * `Intl.NumberFormat(undefined, ...)`, the BROWSER's language, and four
 * components carried their own copy of it.
 * Falls back to fixed 2dp if the currency is falsy or unrecognised.
 */
export function formatAmount(amount: number, currency: string, locale: SupportedLocale): string {
  if (!currency) return amount.toFixed(2);
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
