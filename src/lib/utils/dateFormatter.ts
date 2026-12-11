/**
 * Story 8.3: Settings Page and Account Management
 * Story 10-1: i18n Framework Setup & Language Switcher
 * Date Formatting Utilities
 *
 * Formats dates according to user's date format preference and locale
 */

import { format } from 'date-fns';
import { bg, enUS, type Locale } from 'date-fns/locale';
import type { UserPreferences } from '@/types/user.types';
import type { SupportedLocale } from '@/i18n/config';

const DATE_LOCALE: Record<SupportedLocale, Locale> = { en: enUS, bg };

/**
 * The date-fns locale for an APP language. Required and explicit (Phase B,
 * 2026-12-03): it used to return undefined for anything but 'bg', and callers
 * that forgot to pass a language got English month names in Bulgarian.
 */
export function getDateLocale(locale: SupportedLocale): Locale {
  return DATE_LOCALE[locale];
}

/**
 * A day as each language writes it: "Dec 9" / "9 декември", "Dec 9, 2026" /
 * "9 декември 2026" (docs/bg-glossary-and-style.md, rule 8). The order of the parts
 * belongs to the language, so a pattern must not be written where a date is shown.
 */
const DAY: Record<SupportedLocale, { short: string; withYear: string }> = {
  en: { short: 'MMM d', withYear: 'MMM d, yyyy' },
  bg: { short: 'd MMMM', withYear: 'd MMMM yyyy' },
};

export const formatDay = (date: Date, locale: SupportedLocale): string =>
  format(date, DAY[locale].short, { locale: getDateLocale(locale) });

export const formatDayWithYear = (date: Date, locale: SupportedLocale): string =>
  format(date, DAY[locale].withYear, { locale: getDateLocale(locale) });

/**
 * Map user date format preference to date-fns format string
 */
const DATE_FORMAT_MAP: Record<UserPreferences['date_format'], string> = {
  'MM/DD/YYYY': 'MM/dd/yyyy',
  'DD/MM/YYYY': 'dd/MM/yyyy',
  'YYYY-MM-DD': 'yyyy-MM-dd',
};

/**
 * Map user date format preference to month-day format (for short displays)
 */
const SHORT_DATE_FORMAT_MAP: Record<UserPreferences['date_format'], string> = {
  'MM/DD/YYYY': 'MMM dd, yyyy',
  'DD/MM/YYYY': 'dd MMM yyyy',
  'YYYY-MM-DD': 'yyyy-MM-dd',
};

/**
 * Format a date according to user's date format preference
 *
 * @param date - Date to format (Date object or ISO string)
 * @param dateFormat - User's date format preference
 * @param short - If true, uses short format (MMM dd, yyyy style)
 * @returns Formatted date string
 */
export function formatDate(
  date: Date | string,
  dateFormat: UserPreferences['date_format'] = 'MM/DD/YYYY',
  short: boolean,
  locale: SupportedLocale
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;

  if (isNaN(dateObj.getTime())) {
    return 'Invalid date';
  }

  // With the month as a word, Bulgarian has one order, whatever the preference.
  if (short && locale === 'bg' && dateFormat !== 'YYYY-MM-DD') {
    return formatDayWithYear(dateObj, locale);
  }

  const formatString = short ? SHORT_DATE_FORMAT_MAP[dateFormat] : DATE_FORMAT_MAP[dateFormat];

  return format(dateObj, formatString, { locale: getDateLocale(locale) });
}

/**
 * Format a date for display in transactions list
 * Uses short format with user's preference
 *
 * @param date - Date to format
 * @param dateFormat - User's date format preference
 * @returns Formatted date string (e.g., "Jan 15, 2025" or "15 Jan 2025")
 */
export function formatTransactionDate(
  date: Date | string,
  dateFormat: UserPreferences['date_format'],
  locale: SupportedLocale
): string {
  return formatDate(date, dateFormat, true, locale);
}
