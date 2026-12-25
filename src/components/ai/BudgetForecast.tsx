'use client';

/**
 * BudgetForecast Component
 * Story 12.2: End-of-Month Budget Projections
 *
 * The end-of-month forecast per category (method C2, see forecastEngine.ts), in whole units
 * with "~". Each row is labelled with text, not colour alone: „Над бюджета“ when an explicit
 * budget is already exceeded, „Риск“ when the forecast passes the budget, „В рамките“ otherwise.
 * A row with nothing spent yet and a forecast says why („Обикновено се харчи по-късно…“); a row
 * with no forecast yet shows what was spent, and the card says from when (F3).
 *
 * Progressive disclosure: renders null when user has no current-month data.
 */

import { Badge, Box, Flex, Heading, Skeleton, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useBudgetForecast } from '@/lib/hooks/useBudgetForecast';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { formatAmount, formatEstimate } from '@/lib/utils/formatAmount';
import type { CategoryForecast } from '@/types/database.types';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

interface ForecastRowProps {
  forecast: CategoryForecast;
  among: CategoryForecast[];
  currency: string;
}

function ForecastRow({ forecast, among, currency }: ForecastRowProps) {
  const locale = useAppLocale();
  const t = useTranslations('budgetForecast');
  const tBudgets = useTranslations('budgets');
  const shownName = useCategoryName();
  const { category_color, spent_so_far, projected_eom, is_at_risk, budget_amount, budget_source } =
    forecast;
  // Optional in the type: a response cached by an older build has no such field.
  const isExceeded = forecast.is_exceeded === true;
  const estimate =
    projected_eom === null ? undefined : formatEstimate(projected_eom, currency, locale);
  const shownForecast = estimate ? t('estimate', { amount: estimate }) : undefined;
  // An amount this month waits for conversion: the converted part alone is no figure to show.
  const waitingNow = forecast.spent_waiting === true;

  // ADR-025 honesty: name the comparison target when it's a user-set budget.
  // Average-baseline rows keep today's exact copy (zero-config must stay unchanged),
  // so the sub-line renders ONLY for explicit budgets.
  // "On track" and the budget line need a forecast: without one they would claim what the
  // card does not know (UI copy rule). „Над бюджета“ needs none: the spending is a fact.
  const hasBaseline = budget_amount > 0 && shownForecast !== undefined;
  // (An exceeded row shows the over-by line in its place; see below.)
  const showBudgetLine = budget_source === 'explicit' && hasBaseline;
  const showOverBy = isExceeded && !waitingNow;
  // A bill late within its week of grace (Niki, 2026-12-25): its 0 spent is explained.
  const showPaidByNow =
    spent_so_far === 0 && shownForecast !== undefined && forecast.usually_paid_by_now === true;
  // The two exclude each other (the engine never sets both); if a payload did, "paid by now" wins.
  const showUsuallyLater =
    spent_so_far === 0 &&
    shownForecast !== undefined &&
    forecast.usually_later === true &&
    !showPaidByNow;

  return (
    <Box px={4} py={3} borderBottom="1px solid" borderColor="border">
      <Flex
        direction={{ base: 'column', md: 'row' }}
        align={{ base: 'stretch', md: 'center' }}
        justify="space-between"
        gap={2}
      >
        {/* Left: color swatch + name + risk badge (own full-width line on mobile) */}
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
            {shownName(forecast, among)}
          </Text>
          {isExceeded ? (
            <Badge colorScheme="red" flexShrink={0}>
              {t('overBudget')}
            </Badge>
          ) : is_at_risk ? (
            <Badge colorScheme="orange" flexShrink={0}>
              {t('atRisk')}
            </Badge>
          ) : hasBaseline ? (
            <Badge colorScheme="green" flexShrink={0}>
              {t('onTrack')}
            </Badge>
          ) : null}
        </Flex>

        {/* Right: spent so far + projected EOM (spread on mobile) */}
        <Flex
          align="center"
          gap={4}
          flexShrink={0}
          w={{ base: 'full', md: 'auto' }}
          justify={{ base: 'space-between', md: 'flex-end' }}
        >
          {!waitingNow && (
            <Box textAlign="right">
              <Text fontSize="xs" color="fg.subtle">
                {t('spentSoFar')}
              </Text>
              <Text fontWeight="medium">{formatAmount(spent_so_far, currency, locale)}</Text>
            </Box>
          )}
          {shownForecast && (
            <Box textAlign="right" minW="90px">
              <Text fontSize="xs" color="fg.subtle">
                {t('projectedEOM')}
              </Text>
              <Text
                fontWeight="semibold"
                color={is_at_risk || isExceeded ? 'warning.fg' : 'fg'}
                // Spoken without the „~“ (read as "tilde", or skipped); "Прогноза" says it
                // is an estimate.
                aria-label={`${t('projectedEOM')}: ${estimate}`}
              >
                {shownForecast}
              </Text>
            </Box>
          )}
        </Flex>
      </Flex>
      {/* Under the figures: the budget line, and why a row with nothing spent has a forecast */}
      {(showBudgetLine || showOverBy || showUsuallyLater || showPaidByNow) && (
        <Box textAlign="right" mt={1}>
          {showOverBy ? (
            <Text fontSize="xs" color="danger.fg" data-testid="forecast-over-by">
              {tBudgets('overBy', {
                amount: formatAmount(spent_so_far - budget_amount, currency, locale),
              })}
            </Text>
          ) : (
            showBudgetLine && (
              <Text fontSize="xs" color="accent">
                {t('vsYourBudget', { amount: formatAmount(budget_amount, currency, locale) })}
              </Text>
            )
          )}
          {showUsuallyLater && (
            <Text fontSize="xs" color="fg.subtle" data-testid="forecast-usually-later">
              {t('usuallyLater')}
            </Text>
          )}
          {showPaidByNow && (
            <Text fontSize="xs" color="fg.subtle" data-testid="forecast-usually-paid-by-now">
              {t('usuallyPaidByNow')}
            </Text>
          )}
        </Box>
      )}
    </Box>
  );
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export function BudgetForecast() {
  const t = useTranslations('budgetForecast');
  const { forecasts, hasCurrentMonthData, baseCurrency, pendingCount, isLoading } =
    useBudgetForecast();

  // Progressive disclosure: hide entirely until there is current-month data
  if (!hasCurrentMonthData && !isLoading) return null;

  if (isLoading) {
    return <Skeleton height="200px" borderRadius="md" data-testid="budget-forecast-skeleton" />;
  }

  // Derive day info from first forecast entry (all entries share the same values)
  const firstForecast = forecasts[0];
  const daysElapsed = firstForecast?.days_elapsed ?? 0;
  const daysInMonth = firstForecast?.days_in_month ?? 0;
  const daysRemaining = daysInMonth - daysElapsed;

  return (
    <Box as="section" aria-label={t('title')}>
      <VStack align="stretch" spacing={4}>
        <VStack align="start" spacing={0}>
          <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg">
            {t('title')}
          </Heading>
          <Text fontSize="sm" color="fg.subtle">
            {t('subtitle', { day: daysElapsed, daysInMonth, daysRemaining })}
          </Text>
        </VStack>

        <Box borderRadius="md" border="1px solid" borderColor="border" overflow="hidden">
          {forecasts.map((f) => (
            <ForecastRow
              key={f.category_id}
              forecast={f}
              among={forecasts}
              currency={baseCurrency}
            />
          ))}
        </Box>
        {forecasts.some((f) => f.no_forecast_reason === 'too_early') && (
          <Text fontSize="sm" color="fg.muted" data-testid="forecast-from-fifth">
            {t('fromTheFifth')}
          </Text>
        )}
        <NotYetConverted count={pendingCount} mt={0} />
      </VStack>
    </Box>
  );
}
