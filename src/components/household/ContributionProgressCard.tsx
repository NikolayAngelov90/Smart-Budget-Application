'use client';

/**
 * ContributionProgressCard — Story 13.8
 *
 * Read-only view of each member's contribution progress (fair share vs contributed) from
 * Story 13.7's household_contributions aggregate. The percentage editor stays in Settings;
 * this is the dashboard summary only.
 */

import { Card, CardBody, VStack, HStack, Heading, Text, Progress, Badge } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useContributions } from '@/lib/hooks/useContributions';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { formatAmount } from '@/lib/utils/formatAmount';
import { useAppLocale } from '@/i18n/useAppLocale';

export function ContributionProgressCard() {
  const locale = useAppLocale();
  const t = useTranslations('householdDashboard');
  const { summary, isLoading } = useContributions();
  const { preferences } = useUserPreferences();
  const currency = preferences?.currency_format || 'EUR';

  const splits = summary?.splits ?? [];

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md" color="fg">
            {t('contributionProgress')}
          </Heading>

          {isLoading ? null : splits.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              {t('noContributions')}
            </Text>
          ) : (
            splits.map((s) => {
              const pct = Math.min(100, Math.round(s.progress * 100));
              return (
                <VStack key={s.user_id} align="stretch" spacing={1}>
                  <HStack justify="space-between">
                    <HStack spacing={2}>
                      <Text fontSize="sm" color="fg">
                        {s.isSelf ? t('you') : s.email}
                      </Text>
                      {s.percentage != null && (
                        <Badge colorScheme="brand" borderRadius="full" px={2}>
                          {s.percentage}%
                        </Badge>
                      )}
                    </HStack>
                    <Text fontSize="xs" color="fg.subtle">
                      {formatAmount(s.contributed, currency, locale)} /{' '}
                      {formatAmount(s.fairShare, currency, locale)}
                    </Text>
                  </HStack>
                  <Progress value={pct} size="xs" borderRadius="full" colorScheme="brand" />
                </VStack>
              );
            })
          )}
        </VStack>
      </CardBody>
    </Card>
  );
}
