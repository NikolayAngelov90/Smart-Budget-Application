'use client';

/**
 * ValuesSpendingCard — Story 14.2: Values-Context Spending View
 *
 * Dashboard card: the user's current-month spend grouped by their values (priority order),
 * each with share-of-spend, a trend arrow vs last month, and a gentle "over-spending vs
 * priority" nudge when a low-priority value takes a large share. An "Unassigned" row keeps
 * the picture honest. Progressive disclosure: renders nothing when there's no values plan.
 */

import {
  Box,
  Card,
  CardBody,
  VStack,
  HStack,
  Heading,
  Text,
  Progress,
  Badge,
} from '@chakra-ui/react';
import { TriangleUpIcon, TriangleDownIcon, MinusIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useValuesSpending } from '@/lib/hooks/useValuesSpending';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { ValueSpendRow } from '@/types/database.types';
import { useAppLocale } from '@/i18n/useAppLocale';

function TrendIndicator({ row }: { row: ValueSpendRow }) {
  const t = useTranslations('values');
  if (row.trendDirection === 'up') {
    return (
      <HStack spacing={1} color="expense">
        <TriangleUpIcon boxSize={2.5} />
        <Text fontSize="xs">{t('trendUp', { pct: row.trendPct })}</Text>
      </HStack>
    );
  }
  if (row.trendDirection === 'down') {
    return (
      <HStack spacing={1} color="income">
        <TriangleDownIcon boxSize={2.5} />
        <Text fontSize="xs">{t('trendDown', { pct: row.trendPct })}</Text>
      </HStack>
    );
  }
  return (
    <HStack spacing={1} color="fg.subtle">
      <MinusIcon boxSize={2} />
      <Text fontSize="xs">{t('trendFlat')}</Text>
    </HStack>
  );
}

export function ValuesSpendingCard() {
  const locale = useAppLocale();
  const t = useTranslations('values');
  const { view, baseCurrency: currency, pendingCount, isLoading, error } = useValuesSpending();

  // Progressive disclosure: nothing to show until the user has a values plan.
  if (isLoading || error || !view || !view.hasPlan) return null;

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={4}>
          <Box>
            <Heading as="h2" size="md" color="fg">
              {t('spendingHeading')}
            </Heading>
            <Text fontSize="xs" color="fg.subtle">
              {t('thisMonth')}
            </Text>
          </Box>

          {view.values.map((row) => (
            <VStack key={row.id} align="stretch" spacing={1}>
              <HStack justify="space-between" align="center">
                <HStack spacing={2} minW={0}>
                  <Badge colorScheme="brand" borderRadius="full" px={2} flexShrink={0}>
                    #{row.rank}
                  </Badge>
                  <Text fontSize="sm" color="fg" noOfLines={1}>
                    {row.name}
                  </Text>
                  {row.misaligned && (
                    <Badge colorScheme="orange" fontSize="10px" flexShrink={0}>
                      {t('misaligned')}
                    </Badge>
                  )}
                </HStack>
                <HStack spacing={3} flexShrink={0}>
                  <TrendIndicator row={row} />
                  <Text fontSize="sm" fontWeight="semibold" color="fg">
                    {formatAmount(row.amount, currency, locale)}
                  </Text>
                </HStack>
              </HStack>
              <HStack spacing={2}>
                <Progress
                  value={row.percentage}
                  size="xs"
                  borderRadius="full"
                  colorScheme={row.misaligned ? 'orange' : 'blue'}
                  flex={1}
                  aria-label={row.name}
                />
                <Text fontSize="xs" color="fg.subtle" w="36px" textAlign="right">
                  {row.percentage}%
                </Text>
              </HStack>
            </VStack>
          ))}

          {view.unassigned.amount > 0 && (
            <VStack align="stretch" spacing={1}>
              <HStack justify="space-between" align="center">
                <Text fontSize="sm" color="fg.subtle">
                  {t('unassigned')}
                </Text>
                <Text fontSize="sm" color="fg.subtle">
                  {formatAmount(view.unassigned.amount, currency, locale)}
                </Text>
              </HStack>
              <HStack spacing={2}>
                <Progress
                  value={view.unassigned.percentage}
                  size="xs"
                  borderRadius="full"
                  colorScheme="gray"
                  flex={1}
                  aria-label={t('unassigned')}
                />
                <Text fontSize="xs" color="fg.subtle" w="36px" textAlign="right">
                  {view.unassigned.percentage}%
                </Text>
              </HStack>
              <Text fontSize="xs" color="fg.subtle">
                {t('unassignedHelp')}
              </Text>
            </VStack>
          )}
          <NotYetConverted count={pendingCount} mt={0} />
        </VStack>
      </CardBody>
    </Card>
  );
}
