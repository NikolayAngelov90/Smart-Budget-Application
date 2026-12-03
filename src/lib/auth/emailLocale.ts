/**
 * The language of the emails Supabase Auth sends (sign-up confirmation, password
 * reset), Phase B (2026-12-03).
 *
 * Those emails are dashboard templates (docs/email-templates/), rendered by
 * Supabase from the user's auth metadata: `{{ .Data.locale }}`. So the app keeps
 * `user_metadata.locale` equal to the person's app language:
 *   - sign-up stores it (`options.data`), from the language the sign-up page was in;
 *   - the OAuth callback sets it when it is missing (a Google account never has it),
 *     from the language cookie;
 *   - the profile API updates it whenever the person changes their language.
 * A template with no locale sends both languages, so nobody gets an email they
 * cannot read.
 */

import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n/config';

/** The key in auth `user_metadata` the email templates read. */
export const EMAIL_LOCALE_KEY = 'locale';

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** The metadata patch that records the email language. */
export function emailLocaleData(locale: SupportedLocale): { [EMAIL_LOCALE_KEY]: SupportedLocale } {
  return { [EMAIL_LOCALE_KEY]: locale };
}

/** The app language from a request's `Cookie` header (NEXT_LOCALE), if it is a supported one. */
export function localeFromCookieHeader(
  cookieHeader: string | null | undefined
): SupportedLocale | undefined {
  const value = cookieHeader?.match(/(?:^|;\s*)NEXT_LOCALE=([^;]+)/)?.[1];
  return isSupportedLocale(value) ? value : undefined;
}

/** The email language already stored in a user's metadata, if any. */
export function storedEmailLocale(
  userMetadata: Record<string, unknown> | null | undefined
): SupportedLocale | undefined {
  const value = userMetadata?.[EMAIL_LOCALE_KEY];
  return isSupportedLocale(value) ? value : undefined;
}
