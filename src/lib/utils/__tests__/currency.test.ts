/**
 * Money and number formatting in the APP's language (Phase B, 2026-12-03).
 *
 * Until this change `formatCurrency` mapped a missing language to 'en-US' and
 * none of its 51 calls passed one, so every amount in the app read the American
 * way for everyone. The locale is now required, and these tests pin what REAL
 * Intl produces in both languages (no mocks). Bulgarian puts the symbol after
 * the number with a no-break space (U+00A0), uses a decimal comma, and, by
 * CLDR's rule for Bulgarian, groups digits only from five digits up: "1234,56 €"
 * but "12 345,60 €".
 */

import { formatCurrency, formatCurrencyWithSign, calculateTrend, intlLocale } from '../currency';
import { formatAmount, formatEstimate } from '../formatAmount';

const NBSP = '\u00A0';

describe('formatCurrency: the app language decides the format, the user decides the currency', () => {
  test.each([
    ['en', 'EUR', 1234.56, '€1,234.56'],
    ['en', 'USD', 1234.56, '$1,234.56'],
    ['en', 'EUR', 0, '€0.00'],
    ['bg', 'EUR', 1234.56, `1234,56${NBSP}€`],
    ['bg', 'EUR', 12345.6, `12${NBSP}345,60${NBSP}€`],
    ['bg', 'EUR', 0, `0,00${NBSP}€`],
    ['bg', 'BGN', 1234.56, `1234,56${NBSP}лв.`],
    ['bg', 'USD', 100, `100,00${NBSP}щ.д.`],
  ] as const)('%s %s %d -> %j', (locale, currency, amount, expected) => {
    expect(formatCurrency(amount, locale, currency)).toBe(expected);
  });

  test('the currency defaults to the app default (EUR), never the locale', () => {
    expect(formatCurrency(1234.56, 'en')).toBe('€1,234.56');
    expect(formatCurrency(1234.56, 'bg')).toBe(`1234,56${NBSP}€`);
  });

  test('each app language maps to its Intl locale', () => {
    expect(intlLocale('en')).toBe('en-US');
    expect(intlLocale('bg')).toBe('bg-BG');
  });
});

describe('formatAmount: the same rule (it used the BROWSER language before)', () => {
  test.each([
    ['en', 'EUR', 1234.56, '€1,234.56'],
    ['bg', 'EUR', 1234.56, `1234,56${NBSP}€`],
  ] as const)('%s %s %d -> %j', (locale, currency, amount, expected) => {
    expect(formatAmount(amount, currency, locale)).toBe(expected);
  });

  test('no currency: fixed two decimals, as before', () => {
    expect(formatAmount(12.5, '', 'bg')).toBe('12.50');
  });
});

describe('formatCurrencyWithSign', () => {
  test.each([
    [100, true, 'en', 'USD', '+$100.00'],
    [-100, true, 'en', 'USD', '-$100.00'],
    [0, true, 'en', 'USD', '$0.00'],
    [100, false, 'en', 'USD', '$100.00'],
    [100, true, 'bg', 'EUR', `+100,00${NBSP}€`],
    [-1234.5, true, 'bg', 'EUR', `-1234,50${NBSP}€`],
  ] as const)('%d (sign %s, %s, %s) -> %j', (amount, showSign, locale, currency, expected) => {
    expect(formatCurrencyWithSign(amount, showSign, locale, currency)).toBe(expected);
  });
});

/**
 * The locale is REQUIRED, and that is enforced by the type checker (`npm run
 * type-check` in CI): each line below must stay a type error. If one stops
 * being an error, @ts-expect-error itself fails the type check. The function is
 * never called; it exists for the compiler.
 */
export function localeIsRequired_typeOnly(): void {
  // @ts-expect-error - formatCurrency without a locale
  formatCurrency(1);
  // @ts-expect-error - formatCurrency with an undefined locale
  formatCurrency(1, undefined, 'EUR');
  // @ts-expect-error - formatCurrency with a locale the app does not support
  formatCurrency(1, 'xx', 'EUR');
  // @ts-expect-error - formatAmount without a locale
  formatAmount(1, 'EUR');
  // @ts-expect-error - formatCurrencyWithSign without a locale
  formatCurrencyWithSign(1, true);
}

describe('calculateTrend', () => {
  test('calculates positive trend', () => {
    expect(calculateTrend(150, 100)).toBe(50);
  });

  test('calculates negative trend', () => {
    expect(calculateTrend(50, 100)).toBe(-50);
  });

  test('returns 100 when previous is 0 and current is positive', () => {
    expect(calculateTrend(100, 0)).toBe(100);
  });

  test('returns -100 when previous is 0 and current is negative', () => {
    expect(calculateTrend(-100, 0)).toBe(-100);
  });

  test('returns 0 when both are 0', () => {
    expect(calculateTrend(0, 0)).toBe(0);
  });

  test('sign reflects direction of change when previous is negative', () => {
    expect(calculateTrend(50, -100)).toBe(150);
    expect(calculateTrend(-200, -100)).toBe(-100);
  });
});

describe('formatEstimate: whole units for a forecast (Niki 2026-12-24)', () => {
  it('rounds to whole units in the app language', () => {
    expect(formatEstimate(1758.92, 'EUR', 'bg')).toBe(
      formatAmount(1759, 'EUR', 'bg').replace(',00', '')
    );
    expect(formatEstimate(876.09, 'EUR', 'en')).toBe('€876');
  });

  it('no currency: no figure (never the default currency)', () => {
    expect(formatEstimate(10, undefined, 'en')).toBeUndefined();
  });

  it('a code Intl refuses: the amount as given with the code, still whole', () => {
    expect(formatEstimate(12.4, 'NOT-A-CODE', 'en')).toBe('NOT-A-CODE 12');
  });
});
