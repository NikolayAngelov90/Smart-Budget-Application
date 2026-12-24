'use client';

/**
 * The categories of a period with their amounts, each opening its transactions (wireframe 3,
 * Анализи → Категории). The same data as the donut above it (one request: the same SWR key),
 * and the same drill-down as a slice, so a row opens the window the page is showing.
 *
 * Renders nothing while loading, on an error or with no categories: the donut above already
 * shows those states.
 */

import NextLink from 'next/link';
import { Box, Flex, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useSpendingByCategory } from '@/lib/hooks/useSpendingByCategory';
import { buildDrillDownQuery } from '@/components/dashboard/CategorySpendingChart';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { useAppLocale } from '@/i18n/useAppLocale';
import { formatCurrency } from '@/lib/utils/currency';
import type { DashboardPeriod } from '@/lib/utils/dashboardPeriod';

interface CategoryBreakdownListProps {
  period: DashboardPeriod;
}

export function CategoryBreakdownList({ period }: CategoryBreakdownListProps) {
  const t = useTranslations();
  const locale = useAppLocale();
  const shownName = useCategoryName();
  const { data, error } = useSpendingByCategory(undefined, period);

  if (error || !data || data.categories.length === 0) return null;
  const rows = [...data.categories].sort((a, b) => b.total - a.total);

  return (
    <Box
      as="ul"
      aria-label={t('dashboard.categoryTableLabel')}
      listStyleType="none"
      bg="surface"
      borderRadius="lg"
      borderWidth="1px"
      borderColor="border"
      overflow="hidden"
      data-testid="category-breakdown"
    >
      {rows.map((cat) => (
        <Box
          as="li"
          key={cat.category_id}
          _notLast={{ borderBottomWidth: '1px' }}
          borderColor="border"
        >
          <Flex
            as={NextLink}
            href={`/transactions?${buildDrillDownQuery(cat.category_id, data)}`}
            align="center"
            gap={3}
            px={4}
            py={3}
            minH="56px"
            _hover={{ bg: 'surface.sunken' }}
            _focusVisible={{ boxShadow: 'focus', outline: 'none' }}
          >
            <Box
              w={3}
              h={3}
              borderRadius="full"
              bg={cat.category_color}
              flexShrink={0}
              aria-hidden="true"
            />
            <Box flex={1} minW={0}>
              <Text noOfLines={1}>{shownName(cat, data.categories)}</Text>
              <Text fontSize="sm" color="fg.muted">
                {t('insightsHub.categoryTransactions', { count: cat.transaction_count })}
              </Text>
            </Box>
            <Text sx={{ fontVariantNumeric: 'tabular-nums' }} flexShrink={0}>
              {formatCurrency(cat.total, locale, data.baseCurrency)}
            </Text>
            <Text as="span" color="fg.subtle" aria-hidden="true">
              ›
            </Text>
          </Flex>
        </Box>
      ))}
    </Box>
  );
}
