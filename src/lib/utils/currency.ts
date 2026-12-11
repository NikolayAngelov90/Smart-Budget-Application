/**
 * Currency formatting utility
 * Story 5.2: Financial Summary Cards
 * Story 10-1: i18n Framework Setup & Language Switcher
 * Story 10-3: Multi-Currency User Settings & Configuration
 *
 * Provides consistent currency formatting across the application
 * Supports locale-aware number formatting with multiple currencies
 */

import { DEFAULT_CURRENCY } from '@/lib/config/currencies';
import type { SupportedLocale } from '@/i18n/config';

/**
 * The Intl locale for each APP language (Phase B, 2026-12-03).
 *
 * The locale is the app's language (next-intl), NEVER the browser's, and there
 * is NO fallback: every formatter below takes a `SupportedLocale`, so a call
 * that forgets it is a type error. Until this change, `formatCurrency` mapped a
 * missing language to 'en-US' and none of its 51 calls passed one, so every
 * amount in the app read the American way for everyone ("€1,234.56" for a
 * Bulgarian reader, where bg-BG is "1234,56 €").
 */
const INTL_LOCALE: Record<SupportedLocale, string> = {
  en: 'en-US',
  bg: 'bg-BG',
};

/** The Intl locale for an app language. */
export function intlLocale(locale: SupportedLocale): string {
  return INTL_LOCALE[locale];
}

/**
 * Formats a number as currency with locale-aware formatting
 * AC-10.3.5: Currency symbol displayed correctly
 * AC-10.3.6: Currency formatting respects locale
 *
 * @param amount - The numeric amount to format
 * @param locale - The APP language (required; there is no default)
 * @param currencyCode - ISO 4217 code, the USER's currency (default: DEFAULT_CURRENCY)
 * @returns e.g. "€1,234.56" (en) or "1234,56 €" (bg)
 */
export function formatCurrency(
  amount: number,
  locale: SupportedLocale,
  currencyCode?: string
): string {
  const currency = currencyCode || DEFAULT_CURRENCY;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats a number as currency with + or - prefix
 * AC-10.3.5: Multi-currency support for signed amounts
 *
 * @param amount - The numeric amount to format
 * @param showSign - Whether to show + for positive numbers
 * @param locale - The APP language (required; there is no default)
 * @param currencyCode - ISO 4217 code, the USER's currency (default: DEFAULT_CURRENCY)
 * @returns e.g. "+€1,234.56" (en) or "+1234,56 €" (bg)
 */
export function formatCurrencyWithSign(
  amount: number,
  showSign: boolean,
  locale: SupportedLocale,
  currencyCode?: string
): string {
  const formatted = formatCurrency(Math.abs(amount), locale, currencyCode);

  if (amount > 0 && showSign) {
    return `+${formatted}`;
  } else if (amount < 0) {
    return `-${formatted}`;
  }

  return formatted;
}

/**
 * Calculates trend percentage between two values
 * Formula: ((current - previous) / previous) * 100
 * @param current - Current period value
 * @param previous - Previous period value
 * @returns Trend percentage, or 0 if previous is 0
 */
/**
 * Format exchange rate display string
 * AC-10.5.7: Rate display "1 EUR = X.XX USD"
 *
 * @param fromCurrency - Base currency
 * @param toCurrency - Target currency
 * @param rate - Exchange rate
 * @param locale - App language
 * @returns Formatted rate string
 */
export function formatExchangeRate(
  fromCurrency: string,
  toCurrency: string,
  rate: number,
  locale: SupportedLocale
): string {
  const shown = new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(rate);
  return `1 ${fromCurrency} = ${shown} ${toCurrency}`;
}

export function calculateTrend(current: number, previous: number): number {
  if (previous === 0) {
    if (current > 0) return 100;
    if (current < 0) return -100;
    return 0;
  }

  // Divide by |previous| so the sign always reflects the direction of change,
  // even when the previous value is negative (e.g. a negative monthly balance).
  return ((current - previous) / Math.abs(previous)) * 100;
}
