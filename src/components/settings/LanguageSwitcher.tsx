/**
 * Story 10-1: i18n Framework Setup & Language Switcher
 * Component: LanguageSwitcher
 *
 * AC-10.1.4: Language Switcher in Settings
 * - Dropdown in preferences section
 * - Switches between supported locales (en, bg)
 * - Updates NEXT_LOCALE cookie + user preferences
 * - Reloads page to apply new locale
 *
 * Silent-catch story (2026-12-16): the SAVE comes first. The stored language is
 * what push and account-notice texts are written in, so a page reloaded into the
 * new language over an unsaved preference would look right and be wrong. If the
 * save fails, the person is told, the cookie is not set, the page does not reload,
 * and the select stays on the current language, ready for another try.
 */

'use client';

import { FormControl, FormLabel, Select, useToast } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n/routing';
import { reloadPage } from '@/lib/browser/reloadPage';
import { logger } from '@/lib/utils/logger';

interface LanguageSwitcherProps {
  currentLocale: string;
  onLanguageChange?: (locale: SupportedLocale) => Promise<void> | void;
}

const LOCALE_LABELS: Record<SupportedLocale, string> = {
  en: 'English',
  bg: 'Български',
};

export function LanguageSwitcher({ currentLocale, onLanguageChange }: LanguageSwitcherProps) {
  const t = useTranslations('settings');
  const toast = useToast();
  const [isChanging, setIsChanging] = useState(false);

  const handleChange = useCallback(
    async (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newLocale = e.target.value as SupportedLocale;
      if (newLocale === currentLocale) return;

      setIsChanging(true);

      // Persist to the user profile FIRST; only a saved choice changes the page.
      if (onLanguageChange) {
        try {
          await onLanguageChange(newLocale);
        } catch (error) {
          logger.warn('Settings', `[LANGUAGE_SAVE_FAILED] ${newLocale}`, error);
          toast({
            title: t('preferencesUpdateFailed'),
            status: 'error',
            duration: 5000,
            isClosable: true,
          });
          setIsChanging(false);
          return;
        }
      }

      // Set the NEXT_LOCALE cookie for server-side locale detection, then reload
      document.cookie = `NEXT_LOCALE=${newLocale};path=/;max-age=31536000;SameSite=Lax`;
      reloadPage();
    },
    [currentLocale, onLanguageChange, t, toast]
  );

  return (
    <FormControl>
      <FormLabel>{t('language')}</FormLabel>
      <Select value={currentLocale} onChange={handleChange} isDisabled={isChanging}>
        {SUPPORTED_LOCALES.map((locale) => (
          <option key={locale} value={locale}>
            {LOCALE_LABELS[locale]}
          </option>
        ))}
      </Select>
    </FormControl>
  );
}
