/**
 * Currency Configuration
 * Story 10-3: Multi-Currency User Settings & Configuration
 *
 * Centralized currency definitions for the application.
 * AC-10.3.2: Supported currencies array with code, symbol, name, locale
 * AC-10.3.3: Initial supported currencies: EUR (default), USD
 */

/**
 * Currency configuration type
 */
export interface CurrencyConfig {
  /** ISO 4217 currency code */
  code: 'EUR' | 'USD' | 'GBP';
  /** Currency symbol */
  symbol: string;
  /** Full currency name (English) */
  name: string;
  /** Default Intl locale for formatting this currency */
  defaultLocale: string;
  /** Whether this currency is currently enabled */
  enabled: boolean;
}

/**
 * All supported currencies with configuration
 * AC-10.3.3: EUR is default, USD is secondary
 */
export const SUPPORTED_CURRENCIES: CurrencyConfig[] = [
  {
    code: 'EUR',
    symbol: '€',
    name: 'Euro',
    defaultLocale: 'de-DE',
    enabled: true,
  },
  {
    code: 'USD',
    symbol: '$',
    name: 'US Dollar',
    defaultLocale: 'en-US',
    enabled: true,
  },
  {
    code: 'GBP',
    symbol: '£',
    name: 'British Pound',
    defaultLocale: 'en-GB',
    enabled: false,
  },
];

/**
 * Default currency code for new users
 */
export const DEFAULT_CURRENCY: CurrencyConfig['code'] = 'EUR';

/**
 * Get currency configuration by code
 * @param code - ISO 4217 currency code
 * @returns CurrencyConfig or undefined if not found
 */
export function getCurrencyConfig(code: string): CurrencyConfig | undefined {
  return SUPPORTED_CURRENCIES.find((c) => c.code === code);
}

/**
 * The currencies the ECB publishes a reference rate for TODAY (Frankfurter,
 * providers=ecb; snapshot 2026-12-17: every code whose end_date is current).
 * Every stored conversion uses an ECB rate, so a currency the ECB does not
 * publish could never be converted: the app must not offer it.
 * src/lib/config/__tests__/currencies-ecb.test.ts checks this list against the
 * real Frankfurter response and fails if a picker could offer anything outside it.
 */
export const ECB_REFERENCE_CURRENCIES: ReadonlySet<string> = new Set([
  'AUD',
  'BRL',
  'CAD',
  'CHF',
  'CNY',
  'CZK',
  'DKK',
  'EUR',
  'GBP',
  'HKD',
  'HUF',
  'IDR',
  'ILS',
  'INR',
  'ISK',
  'JPY',
  'KRW',
  'MXN',
  'MYR',
  'NOK',
  'NZD',
  'PHP',
  'PLN',
  'RON',
  'SEK',
  'SGD',
  'THB',
  'TRY',
  'USD',
  'ZAR',
]);

/** Selectable = enabled here AND published by the ECB. Pure, for the test. */
export function selectableCurrencies(
  currencies: readonly CurrencyConfig[],
  ecb: ReadonlySet<string> = ECB_REFERENCE_CURRENCIES
): CurrencyConfig[] {
  return currencies.filter((c) => c.enabled && ecb.has(c.code));
}

/**
 * The currencies a person may pick, everywhere: every currency picker and every
 * server-side validation goes through this (or isSelectableCurrency).
 */
export function getEnabledCurrencies(): CurrencyConfig[] {
  return selectableCurrencies(SUPPORTED_CURRENCIES);
}

/** Whether `code` may be stored as a transaction's, an allowance's or a person's currency. */
export function isSelectableCurrency(code: unknown): code is CurrencyConfig['code'] {
  return typeof code === 'string' && getEnabledCurrencies().some((c) => c.code === code);
}

/**
 * Get the default currency configuration
 * @returns Default CurrencyConfig (EUR)
 */
export function getDefaultCurrencyConfig(): CurrencyConfig {
  return SUPPORTED_CURRENCIES.find((c) => c.code === DEFAULT_CURRENCY)!;
}
