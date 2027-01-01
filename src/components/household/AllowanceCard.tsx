'use client';

import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';

/**
 * AllowanceCard — Story 13.6
 *
 * Shows the member's PRIVATE personal allowance: budget, current-month spend, remaining,
 * with a progress bar and an edit form. A lock indicator reinforces that the data is
 * owner-only (no other household member can see it).
 *
 * Rendered by HouseholdSection only when the user belongs to a household.
 */

import { useState } from 'react';
import {
  Box,
  VStack,
  HStack,
  Heading,
  Stack,
  Text,
  Input,
  Select,
  Button,
  Progress,
  Divider,
  Icon,
  useToast,
} from '@chakra-ui/react';
import { LockIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { formatAmount } from '@/lib/utils/formatAmount';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import { getEnabledCurrencies } from '@/lib/config/currencies';
import { useAppLocale } from '@/i18n/useAppLocale';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

export function AllowanceCard() {
  const locale = useAppLocale();
  const t = useTranslations('allowance');
  const tCommon = useTranslations('common');
  const toast = useToast();
  const errorText = useErrorText();
  const tDashboard = useTranslations('dashboard');
  const { status: saved, isLoading, error, mutate } = useAllowance();
  const { household } = useHousehold();
  // The browser's saved copy can still be the former household's after a move: not an answer for
  // this one, so neither its amount nor "none set" is shown.
  const isFormer = !!saved?.allowance && saved.allowance.household_id !== household?.id;
  const status = isFormer ? null : saved;

  const [isEditing, setIsEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [isSaving, setIsSaving] = useState(false);

  const allowance = status?.allowance ?? null;
  const spent = status?.spent ?? 0;
  const displayCurrency = allowance?.currency ?? currency;

  const beginEdit = () => {
    setAmount(allowance ? String(allowance.monthly_amount) : '');
    setCurrency(allowance?.currency ?? DEFAULT_CURRENCY);
    setIsEditing(true);
  };

  const handleSave = async () => {
    const value = parseDecimalInput(amount);
    if (value === null || value < 0) {
      toast({ title: t('invalidAmount'), status: 'error', duration: 3000, isClosable: true });
      return;
    }
    setIsSaving(true);
    try {
      const response = await fetch('/api/allowance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthly_amount: value, currency }),
      });
      if (!response.ok) throw await apiErrorFrom(response);
      await mutate();
      setIsEditing(false);
      toast({ title: t('saved'), status: 'success', duration: 3000, isClosable: true });
    } catch (error) {
      toast({
        title: errorText(error, t('saveFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // No amount, and the last read failed: whether there is one is not known. No "Set up" either,
  // which would write over an amount the person cannot see.
  const isUnread = !!error && !allowance;
  if ((isLoading || isFormer) && !isUnread && !isEditing) return null;

  const remaining = allowance ? allowance.monthly_amount - spent : 0;
  const pct =
    allowance && allowance.monthly_amount > 0
      ? Math.min(100, (spent / allowance.monthly_amount) * 100)
      : 0;

  return (
    <Box>
      <Divider my={2} />
      <HStack justify="space-between" align="center" mb={1}>
        <HStack spacing={2}>
          <Heading as="h3" size="sm" color="fg">
            {t('heading')}
          </Heading>
          <Icon as={LockIcon} boxSize={3} color="fg.subtle" aria-hidden />
        </HStack>
        {!isEditing && !isUnread && (
          <Button size="sm" variant="ghost" onClick={beginEdit} minH={{ base: '44px', sm: '32px' }}>
            {allowance ? t('edit') : t('setup')}
          </Button>
        )}
      </HStack>
      <Text fontSize="xs" color="fg.subtle" mb={3}>
        {t('privacyNote')}
      </Text>

      {isEditing ? (
        <VStack align="stretch" spacing={2}>
          <Stack direction={{ base: 'column', sm: 'row' }} spacing={2}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={t('amountLabel')}
              aria-label={t('amountLabel')}
              minH={{ base: '44px', sm: '40px' }}
            />
            <Select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              aria-label={t('currencyLabel')}
              maxW={{ base: 'full', sm: '100px' }}
              minH={{ base: '44px', sm: '40px' }}
            >
              {getEnabledCurrencies().map(({ code }) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          </Stack>
          <HStack justify="flex-end">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setIsEditing(false)}
              isDisabled={isSaving}
              minH={{ base: '44px', sm: '32px' }}
            >
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              colorScheme="brand"
              onClick={handleSave}
              isLoading={isSaving}
              spinner={<LocalizedSpinner />}
              loadingText={t('save')}
              minH={{ base: '44px', sm: '32px' }}
            >
              {t('save')}
            </Button>
          </HStack>
        </VStack>
      ) : allowance ? (
        <VStack align="stretch" spacing={2}>
          <HStack justify="space-between">
            <Text fontSize="sm" color="fg.muted">
              {t('budgetLabel')}
            </Text>
            <Text fontSize="sm" fontWeight="semibold" color="fg">
              {formatAmount(allowance.monthly_amount, displayCurrency, locale)}
            </Text>
          </HStack>
          <Progress
            value={pct}
            size="sm"
            borderRadius="full"
            colorScheme={remaining < 0 ? 'expense' : 'brand'}
            aria-label={t('spentLabel')}
          />
          <HStack justify="space-between">
            <Text fontSize="xs" color="fg.subtle">
              {t('spentLabel')}: {formatAmount(spent, displayCurrency, locale)}
            </Text>
            <Text fontSize="xs" color={remaining < 0 ? 'expense' : 'fg.subtle'}>
              {t('remainingLabel')}: {formatAmount(remaining, displayCurrency, locale)}
            </Text>
          </HStack>
          {!!status?.pendingCount && (
            <Text fontSize="xs" color="fg.muted" data-testid="allowance-pending-note">
              {tCommon('notYetConverted', { count: status.pendingCount })}
            </Text>
          )}
        </VStack>
      ) : isUnread ? (
        <Text fontSize="sm" color="fg.muted" role="alert">
          {tDashboard('failedToLoadDescription')}
        </Text>
      ) : (
        <Text fontSize="sm" color="fg.muted">
          {t('none')}
        </Text>
      )}
    </Box>
  );
}
