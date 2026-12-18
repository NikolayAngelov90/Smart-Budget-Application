/**
 * @jest-environment node
 *
 * Every currency the app offers must be one the ECB publishes (Niki,
 * 2026-12-17): every stored conversion uses an ECB rate, so any other currency
 * could never be converted. This fails if the list, the ECB and the pickers
 * drift apart.
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import {
  ECB_REFERENCE_CURRENCIES,
  SUPPORTED_CURRENCIES,
  getEnabledCurrencies,
  isSelectableCurrency,
  selectableCurrencies,
  type CurrencyConfig,
} from '@/lib/config/currencies';

type FrankfurterCurrency = { iso_code: string; end_date: string };

/** Frankfurter's real /v2/currencies?providers=ecb response, saved 2026-12-17. */
const ecbList = JSON.parse(
  readFileSync(
    path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/currencies-ecb.json'),
    'utf8'
  )
) as FrankfurterCurrency[];
const lastPublished = ecbList.reduce((d, c) => (c.end_date > d ? c.end_date : d), '');
/** Still published: the ECB's last day for it is its last day for any currency. */
const published = new Set(
  ecbList.filter((c) => c.end_date === lastPublished).map((c) => c.iso_code)
);

describe('the currencies the app offers are ECB currencies', () => {
  it('ECB_REFERENCE_CURRENCIES is exactly what the ECB still publishes (real response)', () => {
    expect([...ECB_REFERENCE_CURRENCIES].sort()).toEqual([...published].sort());
  });

  it('every currency a picker can offer is published by the ECB', () => {
    for (const c of getEnabledCurrencies()) expect(published.has(c.code)).toBe(true);
    expect(getEnabledCurrencies().map((c) => c.code)).toEqual(['EUR', 'USD']);
  });

  it('must-find: a currency enabled here but not published by the ECB is never offered', () => {
    const planted: CurrencyConfig[] = [
      ...SUPPORTED_CURRENCIES,
      // The lev: the ECB stopped publishing it on 2025-12-31.
      {
        code: 'BGN' as CurrencyConfig['code'],
        symbol: 'лв.',
        name: 'Lev',
        defaultLocale: 'bg-BG',
        enabled: true,
      },
    ];
    expect(selectableCurrencies(planted).map((c) => c.code)).not.toContain('BGN');
    expect(published.has('BGN')).toBe(false);
  });

  it('isSelectableCurrency: enabled AND published; anything else is refused', () => {
    expect(isSelectableCurrency('EUR')).toBe(true);
    expect(isSelectableCurrency('USD')).toBe(true);
    expect(isSelectableCurrency('GBP')).toBe(false); // published, but not enabled here
    expect(isSelectableCurrency('BGN')).toBe(false);
    expect(isSelectableCurrency(undefined)).toBe(false);
  });
});

describe('one list: no picker or validation keeps its own', () => {
  const SRC = path.join(__dirname, '../../..');
  const productFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory())
        return ['__tests__', 'test-utils', '__mocks__'].includes(name) ? [] : productFiles(p);
      return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [p] : [];
    });
  const CONFIG = path.join(SRC, 'lib', 'config', 'currencies.ts');
  // Two or more currency codes in one array literal is a list of currencies.
  const OWN_LIST = /\[\s*['"](EUR|USD|GBP)['"]\s*,\s*['"](EUR|USD|GBP)['"]/;

  it('only src/lib/config/currencies.ts lists currencies', () => {
    const offenders = productFiles(SRC)
      .filter((f) => f !== CONFIG && OWN_LIST.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(SRC, f));
    expect(offenders).toEqual([]);
  });

  it('must-find: the scan sees a planted list', () => {
    expect(OWN_LIST.test("const validCurrencies = ['EUR', 'USD', 'GBP'];")).toBe(true);
  });
});
