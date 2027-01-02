'use client';

import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';

/**
 * ContributionSplitCard — Story 13.7
 *
 * Shows each household member's contribution percentage, fair share of the shared pot,
 * amount contributed, and progress. The caller can set their OWN percentage. No income is
 * ever shown — only percentages and the resulting shared-expense shares.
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
  Button,
  Progress,
  Divider,
  Badge,
  useToast,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useContributions } from '@/lib/hooks/useContributions';
import { formatAmount } from '@/lib/utils/formatAmount';
import { useAppLocale } from '@/i18n/useAppLocale';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

export function ContributionSplitCard() {
  const locale = useAppLocale();
  const t = useTranslations('contribution');
  const tDashboard = useTranslations('dashboard');
  const toast = useToast();
  const errorText = useErrorText();
  const { summary, isLoading, error: readError, mutate } = useContributions();
  const currency = summary?.baseCurrency ?? '';

  const [value, setValue] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [editing, setEditing] = useState(false);

  const splits = summary?.splits ?? [];
  const self = splits.find((s) => s.isSelf) ?? null;
  const sumPct = splits.reduce((sum, s) => sum + (s.percentage ?? 0), 0);
  const showNormalizedHint = sumPct > 0 && Math.round(sumPct) !== 100;

  const beginEdit = () => {
    setValue(self?.percentage != null ? String(self.percentage) : '');
    setEditing(true);
  };

  const handleSave = async () => {
    const pct = parseDecimalInput(value);
    if (pct === null || pct < 0 || pct > 100) {
      toast({ title: t('invalidPercentage'), status: 'error', duration: 3000, isClosable: true });
      return;
    }
    setIsSaving(true);
    try {
      const response = await fetch('/api/households/contribution', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ percentage: pct }),
      });
      if (!response.ok) throw await apiErrorFrom(response);
      await mutate();
      setEditing(false);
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

  if (readError && !summary) {
    return (
      <Box>
        <Divider my={2} />
        <Heading as="h3" size="sm" color="fg" mb={1}>
          {t('heading')}
        </Heading>
        <Text fontSize="sm" color="fg.muted" role="alert">
          {tDashboard('failedToLoadDescription')}
        </Text>
      </Box>
    );
  }
  if (isLoading || !summary) return null;

  return (
    <Box>
      <Divider my={2} />
      <Heading as="h3" size="sm" color="fg" mb={1}>
        {t('heading')}
      </Heading>
      <Text fontSize="sm" color="fg.muted" mb={3}>
        {t('hint')}
      </Text>

      {splits.length === 0 ? (
        <Text fontSize="sm" color="fg.muted">
          {t('none')}
        </Text>
      ) : (
        <VStack align="stretch" spacing={3}>
          {splits.map((s) => {
            const pctDisplay = Math.min(100, Math.round(s.progress * 100));
            return (
              <Box key={s.user_id}>
                <HStack justify="space-between" mb={1}>
                  <HStack spacing={2}>
                    <Text fontSize="sm" fontWeight="medium" color="fg">
                      {s.isSelf ? t('you') : s.email}
                    </Text>
                    {s.percentage != null && (
                      <Badge colorScheme="brand" borderRadius="full" px={2}>
                        {s.percentage}%
                      </Badge>
                    )}
                  </HStack>
                  <Text fontSize="xs" color="fg.subtle">
                    {t('fairShare')}: {formatAmount(s.fairShare, currency, locale)}
                  </Text>
                </HStack>
                <Progress
                  value={pctDisplay}
                  size="sm"
                  borderRadius="full"
                  colorScheme="brand"
                  aria-label={s.isSelf ? t('you') : s.email}
                />
                <Text fontSize="xs" color="fg.subtle" mt={1}>
                  {/* The badge above is the member's TARGET share, not their
                      progress. With one flat bar colour this percentage is the
                      only complete/incomplete signal, so it has to be shown. */}
                  {t('contributed')}: {formatAmount(s.contributed, currency, locale)} · {pctDisplay}
                  %
                </Text>
              </Box>
            );
          })}

          <NotYetConverted count={summary.pendingCount ?? 0} mt={0} />

          {showNormalizedHint && (
            <Text fontSize="xs" color="warning.fg">
              {t('normalizedHint')}
            </Text>
          )}

          {/* Set the caller's own percentage */}
          {editing ? (
            <Stack direction={{ base: 'column', sm: 'row' }} spacing={2} align="stretch">
              <Input
                type="number"
                min={0}
                max={100}
                step="1"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={t('yourPercentage')}
                aria-label={t('yourPercentage')}
                maxW={{ base: 'full', sm: '120px' }}
                minH={{ base: '44px', sm: '40px' }}
              />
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
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(false)}
                isDisabled={isSaving}
                minH={{ base: '44px', sm: '32px' }}
              >
                {t('cancel')}
              </Button>
            </Stack>
          ) : (
            <Button
              size="sm"
              variant="outline"
              alignSelf="flex-start"
              onClick={beginEdit}
              minH={{ base: '44px', sm: '32px' }}
            >
              {t('yourPercentage')}
            </Button>
          )}
        </VStack>
      )}
    </Box>
  );
}
