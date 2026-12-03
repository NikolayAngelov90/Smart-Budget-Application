'use client';

import { useLocale } from 'next-intl';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from './config';

/**
 * The APP's language, typed (Phase B, 2026-12-03): what every formatter takes,
 * so amounts, numbers and dates follow the language the person chose, never the
 * browser's. next-intl resolves only supported locales (src/i18n/request.ts), so
 * the DEFAULT_LOCALE branch is unreachable; it exists to narrow the type, not as
 * a fallback anyone relies on.
 */
export function useAppLocale(): SupportedLocale {
  const locale = useLocale();
  return (SUPPORTED_LOCALES as readonly string[]).includes(locale)
    ? (locale as SupportedLocale)
    : DEFAULT_LOCALE;
}
