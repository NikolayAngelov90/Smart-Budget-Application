/**
 * Dates in the APP's language (Phase B, 2026-12-03): month and day names, and
 * relative times, follow the language the person chose. `getDateLocale` used to
 * return undefined for anything but 'bg', and callers that forgot a language got
 * English month names in Bulgarian; the locale is now required.
 */

import { formatDistance } from 'date-fns';
import {
  formatDate,
  formatDay,
  formatDayWithYear,
  formatTransactionDate,
  getDateLocale,
} from '../dateFormatter';

describe('formatDate', () => {
  const testDate = new Date('2025-03-15T12:00:00Z');

  test.each([
    ['MM/DD/YYYY', false, 'en', '03/15/2025'],
    ['DD/MM/YYYY', false, 'en', '15/03/2025'],
    ['YYYY-MM-DD', false, 'en', '2025-03-15'],
    ['MM/DD/YYYY', true, 'en', 'Mar 15, 2025'],
    ['DD/MM/YYYY', true, 'en', '15 Mar 2025'],
    ['MM/DD/YYYY', false, 'bg', '03/15/2025'],
    ['MM/DD/YYYY', true, 'bg', '15 март 2025'],
    ['DD/MM/YYYY', true, 'bg', '15 март 2025'],
    ['YYYY-MM-DD', true, 'bg', '2025-03-15'],
  ] as const)('%s (short %s, %s) -> %j', (fmt, short, locale, expected) => {
    expect(formatDate(testDate, fmt, short, locale)).toBe(expected);
  });

  test('returns Invalid date for invalid input', () => {
    expect(formatDate('not-a-date', 'MM/DD/YYYY', false, 'en')).toBe('Invalid date');
  });

  test('accepts string date input', () => {
    expect(formatDate('2025-03-15', 'YYYY-MM-DD', false, 'bg')).toBe('2025-03-15');
  });
});

test('a day, in the order of each language', () => {
  const day = new Date(2026, 11, 9);
  expect([formatDay(day, 'en'), formatDay(day, 'bg')]).toEqual(['Dec 9', '9 декември']);
  expect([formatDayWithYear(day, 'en'), formatDayWithYear(day, 'bg')]).toEqual([
    'Dec 9, 2026',
    '9 декември 2026',
  ]);
});

describe('formatTransactionDate', () => {
  const testDate = new Date('2025-06-20T12:00:00Z');

  test.each([
    ['MM/DD/YYYY', 'en', 'Jun 20, 2025'],
    ['DD/MM/YYYY', 'en', '20 Jun 2025'],
    ['DD/MM/YYYY', 'bg', '20 юни 2025'],
  ] as const)('%s, %s -> %j', (fmt, locale, expected) => {
    expect(formatTransactionDate(testDate, fmt, locale)).toBe(expected);
  });
});

describe('getDateLocale: an explicit locale for each app language', () => {
  test('month names and relative times in Bulgarian and English', () => {
    const now = new Date('2025-03-15T12:00:00Z');
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60_000);
    expect(
      formatDistance(fiveMinutesAgo, now, { addSuffix: true, locale: getDateLocale('bg') })
    ).toBe('преди 5 минути');
    expect(
      formatDistance(fiveMinutesAgo, now, { addSuffix: true, locale: getDateLocale('en') })
    ).toBe('5 minutes ago');
  });
});

/** The locale is required (see currency.test.ts): these must stay type errors. */
export function dateLocaleIsRequired_typeOnly(): void {
  // @ts-expect-error - getDateLocale without a locale
  getDateLocale();
  // @ts-expect-error - formatTransactionDate without a locale
  formatTransactionDate(new Date(), 'MM/DD/YYYY');
}
