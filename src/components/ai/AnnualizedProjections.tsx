'use client';

/**
 * AnnualizedProjections Component
 * Story 11.4: Annualized Spending Projections
 *
 * Displays annualized spending projections per expense category.
 * Uses progressive disclosure — renders null until user has ≥1 complete
 * past calendar month of expense data.
 *
 * Placement: Dashboard page, below Spending Heatmap (Story 11.3).
 */

import { Badge, Box, Flex, Heading, Skeleton, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useAnnualizedProjections } from '@/lib/hooks/useAnnualizedProjections';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { useFeatureDisclosure } from '@/lib/hooks/useFeatureDisclosure';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { CategoryProjection } from '@/types/database.types';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

interface TrendBadgeProps {
  trend: CategoryProjection['trend'];
  trend_percentage: number | null;
}

function TrendBadge({ trend, trend_percentage }: TrendBadgeProps) {
  const t = useTranslations('projections');

  // No badge when there is no prior period to compare against (AC #4: trend only shown with 4+ months)
  if (trend === 'new') {
    return null;
  }
  if (trend === 'stable') {
    return <Badge colorScheme="gray">{t('trendStable')}</Badge>;
  }
  if (trend === 'up') {
    const pct = trend_percentage !== null ? Math.abs(trend_percentage) : 0;
    return <Badge colorScheme="red">{t('trendUp', { percentage: pct })}</Badge>;
  }
  // down
  const pct = trend_percentage !== null ? Math.abs(trend_percentage) : 0;
  return <Badge colorScheme="green">{t('trendDown', { percentage: pct })}</Badge>;
}

interface ProjectionRowProps {
  projection: CategoryProjection;
  among: CategoryProjection[];
  currency: string;
}

function ProjectionRow({ projection, among, currency }: ProjectionRowProps) {
  const locale = useAppLocale();
  const t = useTranslations('projections');
  const shownName = useCategoryName();
  const {
    category_color,
    monthly_avg,
    annual_projection,
    transaction_count,
    is_recurring,
    trend,
    trend_percentage,
  } = projection;

  return (
    <Flex
      direction={{ base: 'column', md: 'row' }}
      align={{ base: 'stretch', md: 'center' }}
      justify="space-between"
      px={4}
      py={3}
      borderBottom="1px solid"
      borderColor="border"
      gap={2}
    >
      {/* Left: color swatch + name + badges (own full-width line on mobile) */}
      <Flex align="center" gap={2} flex={{ md: 1 }} minW={0}>
        <Box
          w={3}
          h={3}
          borderRadius="full"
          bg={category_color}
          flexShrink={0}
          aria-hidden="true"
        />
        <Text fontWeight="medium" noOfLines={1}>
          {shownName(projection, among)}
        </Text>
        {is_recurring && (
          <Badge colorScheme="purple" flexShrink={0}>
            {t('recurring')}
          </Badge>
        )}
        <TrendBadge trend={trend} trend_percentage={trend_percentage} />
      </Flex>

      {/* Right: transaction count + monthly avg + annual projection (spread on mobile) */}
      <Flex
        align="center"
        gap={4}
        flexShrink={0}
        w={{ base: 'full', md: 'auto' }}
        justify={{ base: 'space-between', md: 'flex-end' }}
      >
        <Box textAlign="right">
          <Text fontSize="xs" color="fg.subtle">
            {t('transactions')}
          </Text>
          <Text fontWeight="medium">{transaction_count}</Text>
        </Box>
        <Box textAlign="right">
          <Text fontSize="xs" color="fg.subtle">
            {t('monthlyAvg')}
          </Text>
          <Text
            fontWeight="medium"
            aria-label={`${t('monthlyAvg')}: ${formatAmount(monthly_avg, currency, locale)}`}
          >
            {formatAmount(monthly_avg, currency, locale)}
          </Text>
        </Box>
        <Box textAlign="right" minW="80px">
          <Text fontSize="xs" color="fg.subtle">
            {t('annualProjection')}
          </Text>
          <Text
            fontWeight="semibold"
            aria-label={`${t('annualProjection')}: ${formatAmount(annual_projection, currency, locale)}`}
          >
            {formatAmount(annual_projection, currency, locale)}
          </Text>
        </Box>
      </Flex>
    </Flex>
  );
}

interface TotalRowProps {
  total: number;
  currency: string;
}

function TotalRow({ total, currency }: TotalRowProps) {
  const locale = useAppLocale();
  const t = useTranslations('projections');
  return (
    <Flex
      align="center"
      justify="space-between"
      px={4}
      py={3}
      bg="surface.sunken"
      flexWrap="wrap"
      gap={2}
    >
      <Text fontWeight="bold">{t('totalLabel')}</Text>
      <Text
        fontWeight="bold"
        aria-label={`${t('totalLabel')}: ${formatAmount(total, currency, locale)}`}
      >
        {formatAmount(total, currency, locale)}
      </Text>
    </Flex>
  );
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export function AnnualizedProjections() {
  const t = useTranslations('projections');
  const { projections, hasEnoughData, months_analyzed, isLoading } = useAnnualizedProjections();
  const { preferences } = useUserPreferences();
  const currency = preferences?.currency_format ?? '';
  const { isUnlocked } = useFeatureDisclosure();

  // Story 15.7: usage-threshold gate ON TOP of the data-gate (fail-open while
  // loading so established users are unaffected)
  if (!isUnlocked('projections')) return null;

  // Progressive disclosure: hide entirely until user has enough data
  if (!hasEnoughData && !isLoading) return null;

  if (isLoading) {
    return <Skeleton height="200px" borderRadius="md" data-testid="projections-skeleton" />;
  }

  const totalAnnual =
    Math.round(projections.reduce((sum, p) => sum + p.annual_projection, 0) * 100) / 100;

  return (
    <Box as="section" aria-label={t('title')}>
      <VStack align="stretch" spacing={4}>
        <VStack align="start" spacing={0}>
          <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg">
            {t('title')}
          </Heading>
          <Text fontSize="sm" color="fg.subtle">
            {t('subtitle', { count: months_analyzed })}
          </Text>
        </VStack>

        <Box borderRadius="md" border="1px solid" borderColor="border" overflow="hidden">
          {projections.map((p) => (
            <ProjectionRow
              key={p.category_id}
              projection={p}
              among={projections}
              currency={currency}
            />
          ))}
          <TotalRow total={totalAnnual} currency={currency} />
        </Box>
      </VStack>
    </Box>
  );
}
