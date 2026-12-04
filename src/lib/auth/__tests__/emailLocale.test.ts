/**
 * The language of Supabase's emails is read from `user_metadata.locale`
 * (docs/email-templates/). These helpers are the one place that key and its
 * values are decided.
 */

import {
  EMAIL_LOCALE_KEY,
  emailLocaleData,
  isSupportedLocale,
  localeFromCookieHeader,
  storedEmailLocale,
} from '@/lib/auth/emailLocale';

describe('email locale', () => {
  test('the metadata key is "locale", which the templates read as {{ .Data.locale }}', () => {
    expect(EMAIL_LOCALE_KEY).toBe('locale');
    expect(emailLocaleData('bg')).toEqual({ locale: 'bg' });
  });

  test.each([
    ['NEXT_LOCALE=bg', 'bg'],
    ['a=1; NEXT_LOCALE=en; b=2', 'en'],
    ['NEXT_LOCALE=xx', undefined],
    ['XNEXT_LOCALE=bg', undefined],
    ['', undefined],
    [null, undefined],
  ])('the app language from the cookie header %j -> %s', (header, expected) => {
    expect(localeFromCookieHeader(header)).toBe(expected);
  });

  test('a stored locale is read only if the app supports it', () => {
    expect(storedEmailLocale({ locale: 'bg' })).toBe('bg');
    expect(storedEmailLocale({ locale: 'de' })).toBeUndefined();
    expect(storedEmailLocale({ full_name: 'Иван' })).toBeUndefined();
    expect(storedEmailLocale(undefined)).toBeUndefined();
    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale(42)).toBe(false);
  });
});
