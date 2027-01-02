'use client';

/**
 * CombinedSpendingCard — Story 13.8
 *
 * Combined household spending per shared category (the shared pot). Data comes from the
 * membership-gated household_category_period_totals RPC (Story 13.4) — aggregates only, private
 * categories already excluded server-side. category_only rows are tagged "total only".
 */

import {
  Badge,
  Box,
  Card,
  CardBody,
  HStack,
  Heading,
  Progress,
  Skeleton,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { formatAmount } from '@/lib/utils/formatAmount';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

export function CombinedSpendingCard() {
  const locale = useAppLocale();
  const t = useTranslations('householdDashboard');
  const tDashboard = useTranslations('dashboard');
  const shownName = useCategoryName();
  const { totals, baseCurrency, pendingCount, isLoading, error } = useHouseholdCategoryTotals();

  const max = totals.reduce((m, c) => Math.max(m, Number(c.total)), 0);

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={3}>
          <Box>
            <Heading as="h2" size="md" color="fg">
              {t('combinedSpending')}
            </Heading>
            <Text fontSize="xs" color="fg.subtle">
              {t('thisMonth')}
            </Text>
          </Box>

          {error && totals.length === 0 ? (
            // Not "nothing yet": that is not known. Before the loading state, which every retry
            // enters again. A failed refresh keeps the rows already shown.
            <Text fontSize="sm" color="fg.muted" role="alert">
              {tDashboard('failedToLoadDescription')}
            </Text>
          ) : isLoading ? (
            // Skeleton lines, not nothing: an empty card read as "no data" for a moment, and
            // the accessibility gate (which waits for skeletons) measured it unloaded (17-3).
            <VStack
              align="stretch"
              spacing={2}
              data-testid="combined-spending-loading"
              aria-busy="true"
            >
              <Skeleton height="16px" />
              <Skeleton height="16px" width="70%" />
            </VStack>
          ) : totals.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              {t('noSharedCategories')}
            </Text>
          ) : (
            totals.map((c) => (
              <VStack key={c.category_id} align="stretch" spacing={1}>
                <HStack justify="space-between">
                  <HStack spacing={2}>
                    <Text fontSize="sm" color="fg">
                      {shownName(c, totals)}
                    </Text>
                    {c.visibility_level === 'category_only' && (
                      <Badge colorScheme="paper" fontSize="10px">
                        {t('totalOnly')}
                      </Badge>
                    )}
                  </HStack>
                  <Text fontSize="sm" fontWeight="semibold" color="fg">
                    {formatAmount(Number(c.total), baseCurrency, locale)}
                  </Text>
                </HStack>
                <Progress
                  value={max > 0 ? (Number(c.total) / max) * 100 : 0}
                  size="xs"
                  borderRadius="full"
                  colorScheme="brand"
                  aria-label={shownName(c, totals)}
                />
              </VStack>
            ))
          )}
          <NotYetConverted count={pendingCount} mt={0} />
        </VStack>
      </CardBody>
    </Card>
  );
}
