'use client';

/**
 * Preferences — regional/display settings: currency, date format, language.
 *
 * Story 16.8: the weekly-digest toggle used to live here; it moved to the
 * Notifications group so it sits with the push controls.
 */

import { useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Button,
  Card,
  CardBody,
  FormControl,
  FormLabel,
  Select,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import {
  SUPPORTED_CURRENCIES,
  getEnabledCurrencies,
  isSelectableCurrency,
} from '@/lib/config/currencies';
import { formatExchangeRate } from '@/lib/utils/currency';
import { LanguageSwitcher } from '@/components/settings/LanguageSwitcher';
import { useSettingsProfile } from '@/lib/hooks/useSettingsProfile';
import type { ExchangeRateResponse } from '@/types/exchangeRate.types';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { SettingsSectionGate } from '@/components/settings/SettingsSectionGate';
import { intlLocale } from '@/lib/utils/currency';
import { useAppLocale } from '@/i18n/useAppLocale';

const exchangeRateFetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json() as Promise<ExchangeRateResponse>;
};

export function PreferencesSection() {
  const locale = useAppLocale();
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const {
    status,
    reload,
    currencyFormat,
    dateFormat,
    language,
    updatePreference,
    changeCurrency,
    updateLanguage,
  } = useSettingsProfile();

  // A currency waits here for the person's yes (T3). The control keeps showing the
  // stored one until the change has really happened.
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  const [isChanging, setIsChanging] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmCurrency = async () => {
    if (!chosenCurrency) return;
    setIsChanging(true);
    await changeCurrency(chosenCurrency);
    setIsChanging(false);
    setChosenCurrency(null);
  };

  // Story 10-5 (AC-10.5.7): exchange rates shown under the currency selector.
  const { data: exchangeRates } = useSWR<ExchangeRateResponse | null>(
    '/api/exchange-rates?base=EUR',
    exchangeRateFetcher,
    { revalidateOnFocus: false, dedupingInterval: 300000 }
  );

  return (
    <SettingsSectionGate status={status} onRetry={reload}>
      <Card>
        <CardBody>
          <VStack spacing={6} align="stretch">
            <FormControl>
              <FormLabel>{t('currencyFormat')}</FormLabel>
              <Select value={currencyFormat} onChange={(e) => setChosenCurrency(e.target.value)}>
                {SUPPORTED_CURRENCIES.map((currency) => (
                  <option
                    key={currency.code}
                    value={currency.code}
                    disabled={!isSelectableCurrency(currency.code)}
                  >
                    {currency.code} ({currency.symbol})
                    {!isSelectableCurrency(currency.code) ? ` - ${tCommon('comingSoon')}` : ''}
                  </option>
                ))}
              </Select>
              <Text fontSize="xs" color="fg.subtle" mt={1}>
                {t('currencyDescription')}
              </Text>
              {exchangeRates && exchangeRates.rates && (
                <VStack
                  align="stretch"
                  mt={2}
                  p={2}
                  bg="accent.subtle"
                  borderRadius="md"
                  spacing={1}
                >
                  {getEnabledCurrencies()
                    .filter((c) => c.code !== 'EUR')
                    .map((c) => (
                      <Text key={c.code} fontSize="xs" color="accent">
                        {formatExchangeRate(
                          'EUR',
                          c.code,
                          exchangeRates.rates[c.code] || 0,
                          locale
                        )}
                      </Text>
                    ))}
                  <Text fontSize="xs" color="fg.subtle">
                    {/* The day the ECB published these rates, not the day we fetched
                        them: a fetch is not news, and the date is the proof of the
                        source (2026-12-18). */}
                    {t('ratesUpdatedAt', {
                      date: new Date(`${exchangeRates.date}T12:00:00`).toLocaleDateString(
                        intlLocale(locale)
                      ),
                    })}
                  </Text>
                </VStack>
              )}
            </FormControl>

            <FormControl>
              <FormLabel>{t('dateFormat')}</FormLabel>
              <Select
                value={dateFormat}
                onChange={(e) => {
                  const newValue = e.target.value as 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';
                  updatePreference('date_format', newValue);
                }}
              >
                <option value="MM/DD/YYYY">{t('dateFormatUs')}</option>
                <option value="DD/MM/YYYY">{t('dateFormatEu')}</option>
                <option value="YYYY-MM-DD">{t('dateFormatIso')}</option>
              </Select>
            </FormControl>

            <LanguageSwitcher currentLocale={language} onLanguageChange={updateLanguage} />
          </VStack>
        </CardBody>
      </Card>

      <AlertDialog
        isOpen={chosenCurrency !== null}
        leastDestructiveRef={cancelRef}
        onClose={() => setChosenCurrency(null)}
        // While it runs there is nothing to cancel: the server finishes it or refuses.
        closeOnEsc={!isChanging}
        closeOnOverlayClick={!isChanging}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              {t('currencyFormat')}
            </AlertDialogHeader>
            <AlertDialogBody>
              {t('currencyChangeConfirm', { currency: chosenCurrency ?? '' })}
            </AlertDialogBody>
            <AlertDialogFooter gap={3}>
              <Button
                ref={cancelRef}
                variant="ghost"
                onClick={() => setChosenCurrency(null)}
                isDisabled={isChanging}
              >
                {tCommon('cancel')}
              </Button>
              <Button
                colorScheme="brand"
                onClick={confirmCurrency}
                isLoading={isChanging}
                spinner={<LocalizedSpinner />}
              >
                {tCommon('confirm')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </SettingsSectionGate>
  );
}
