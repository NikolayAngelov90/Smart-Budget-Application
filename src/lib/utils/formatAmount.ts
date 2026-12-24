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
    // swallow-ok: Intl throws RangeError for a currency code it does not know; the
    // TRUE amount is still shown, with the code as given ("XYZ 12.00"). Nothing is
    // converted or hidden, and logging here would fire on every render.
    return `${currency} ${amount.toFixed(2)}`;
  }
}

/** "4,1" in Bulgarian, "4.1" in English: always exactly `digits` decimals. */
export function formatNumber(value: number, locale: SupportedLocale, digits: number): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** "4,1%" / "4.1%". With `sign`, an increase has a plus. */
export function formatPercent(
  value: number,
  locale: SupportedLocale,
  { digits = 1, sign = false }: { digits?: number; sign?: boolean } = {}
): string {
  return `${sign && value > 0 ? '+' : ''}${formatNumber(value, locale, digits)}%`;
}

/**
 * An estimate ("~" comes from the text around it), in whole units: "1759 €", not "1758,92 €",
 * which would claim a precision an estimate lacks (Niki, 2026-12-24). Undefined without a
 * currency: a figure in an unknown currency is no figure.
 */
export function formatEstimate(
  amount: number,
  currency: string | undefined,
  locale: SupportedLocale
): string | undefined {
  if (!currency) return undefined;
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Math.round(amount));
  } catch {
    // swallow-ok: as formatAmount, an unknown code is shown as given, the amount unchanged.
    return `${currency} ${Math.round(amount)}`;
  }
}
