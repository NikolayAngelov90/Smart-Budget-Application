'use client';

/**
 * WhatIfSimulator Component — Story 14.4 (FR16); 17-8: the tab Симулатор (/goals/what-if)
 *
 * Exploratory "What If" savings simulator: per-category
 * reduction sliders (0–100% of the 3-month average) and cancel-subscription
 * toggles, with LIVE client-side projection via whatIfEngine on every change
 * (UX spec: "Live calculation, no save"). Nothing is persisted or applied —
 * slider state is local and resets on demand.
 */

import { useMemo, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  Checkbox,
  Divider,
  Flex,
  Link as ChakraLink,
  Skeleton,
  Slider,
  SliderFilledTrack,
  SliderThumb,
  SliderTrack,
  Stat,
  StatLabel,
  StatNumber,
  Text,
  VStack,
} from '@chakra-ui/react';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useWhatIf } from '@/lib/hooks/useWhatIf';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { computeWhatIfProjection } from '@/lib/ai/whatIfEngine';
import { NARROW_PAGE } from '@/lib/utils/largeText';
import { formatCurrency } from '@/lib/utils/currency';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

export function WhatIfSimulator() {
  const locale = useAppLocale();
  const t = useTranslations('whatIf');
  const tHub = useTranslations('insightsHub');
  const shownName = useCategoryName();
  const { data, error, isLoading } = useWhatIf();
  // The currency the amounts ARE in, as the server says.
  const currencyCode = data?.baseCurrency;

  // Exploratory local state only — never persisted (AC #5)
  const [reductions, setReductions] = useState<Record<string, number>>({});
  const [cancelled, setCancelled] = useState<ReadonlySet<string>>(new Set());

  const fmt = (n: number) => formatCurrency(n, locale, currencyCode);

  // Stable references so the projection memo only recomputes on real changes
  const categories = useMemo(() => data?.categories ?? [], [data?.categories]);
  const subscriptions = useMemo(() => data?.subscriptions ?? [], [data?.subscriptions]);

  // Live projection: pure engine, recomputed on every slider/toggle change
  const projection = useMemo(
    () =>
      computeWhatIfProjection({
        adjustments: categories.map((c) => ({
          avgMonthly: c.avg_monthly,
          reductionPct: reductions[c.category_id] ?? 0,
        })),
        cancelledMonthlyAmounts: subscriptions
          .filter((s) => cancelled.has(s.id))
          .map((s) => s.monthly_amount),
        goal: data?.goal
          ? {
              name: data.goal.name,
              targetAmount: data.goal.target_amount,
              currentAmount: data.goal.current_amount,
              deadline: data.goal.deadline,
            }
          : null,
        today: new Date(),
      }),
    [categories, subscriptions, reductions, cancelled, data?.goal]
  );

  // Count only adjustments for items still present — revalidation can drop a
  // category/subscription while its stale local entry lingers (14-4 review)
  const hasAdjustments =
    subscriptions.some((s) => cancelled.has(s.id)) ||
    categories.some((c) => (reductions[c.category_id] ?? 0) > 0);

  const handleReset = () => {
    setReductions({});
    setCancelled(new Set());
  };

  return (
    <Box as="section" aria-label={t('title')}>
      <Text fontSize="sm" color="fg.muted" mb={4}>
        {t('subtitle')}
      </Text>

      {isLoading && !data && (
        <Skeleton height="160px" borderRadius="md" data-testid="what-if-skeleton" />
      )}

      {!isLoading && error && !data && (
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          {t('loadFailed')}
        </Alert>
      )}

      {data && !data.hasData && (
        <Card>
          <CardBody>
            <Text color="fg.subtle" fontSize="sm" textAlign="center" py={2}>
              {t('emptyState')}
            </Text>
          </CardBody>
        </Card>
      )}

      {data && data.hasData && (
        <Card>
          <CardBody sx={{ [NARROW_PAGE]: { p: 2 } }}>
            <Flex direction={{ base: 'column', lg: 'row' }} gap={{ base: 6, lg: 8 }}>
              {/* Adjustments column */}
              <VStack align="stretch" spacing={5} flex={2} minW={0}>
                {categories.map((category) => {
                  const pct = reductions[category.category_id] ?? 0;
                  const reducedTo = category.avg_monthly * (1 - pct / 100);
                  return (
                    <Box key={category.category_id}>
                      <Flex
                        justify="space-between"
                        align="center"
                        mb={1}
                        columnGap={2}
                        flexWrap="wrap"
                      >
                        <Flex align="center" gap={2} minW={0}>
                          <Box
                            w={2.5}
                            h={2.5}
                            borderRadius="full"
                            bg={category.color}
                            flexShrink={0}
                            aria-hidden="true"
                          />
                          <Text fontSize="sm" fontWeight="medium" overflowWrap="anywhere">
                            {shownName(category, categories)}
                          </Text>
                        </Flex>
                        <Text
                          fontSize="sm"
                          color={pct > 0 ? 'income' : 'fg.subtle'}
                          whiteSpace="nowrap"
                        >
                          {pct > 0
                            ? t('reducedTo', { pct, amount: fmt(reducedTo) })
                            : t('avgPerMonth', { amount: fmt(category.avg_monthly) })}
                        </Text>
                      </Flex>
                      <Slider
                        aria-label={t('sliderAriaLabel', {
                          name: shownName(category, categories),
                        })}
                        value={pct}
                        min={0}
                        max={100}
                        step={5}
                        colorScheme="income"
                        onChange={(value) =>
                          setReductions((prev) => ({ ...prev, [category.category_id]: value }))
                        }
                      >
                        <SliderTrack>
                          <SliderFilledTrack />
                        </SliderTrack>
                        {/* On a phone a 44 px target (17-2) that still looks 28 px: a transparent
                            thumb around a visible circle. */}
                        <SliderThumb
                          boxSize={5}
                          // By the pointer, not the width: a touch tablet is md and up.
                          sx={{
                            '@media (pointer: coarse)': {
                              width: '44px',
                              height: '44px',
                              background: 'transparent',
                              boxShadow: 'none',
                            },
                          }}
                        >
                          <Box
                            display="none"
                            sx={{ '@media (pointer: coarse)': { display: 'block' } }}
                            boxSize={7}
                            borderRadius="full"
                            bg="white"
                            boxShadow="base"
                          />
                        </SliderThumb>
                      </Slider>
                    </Box>
                  );
                })}

                {subscriptions.length > 0 && (
                  <>
                    {categories.length > 0 && <Divider />}
                    <VStack align="stretch" spacing={3}>
                      <Text fontSize="sm" fontWeight="medium" color="fg.muted">
                        {t('subscriptionsHeading')}
                      </Text>
                      {/* Honest-projection hint: subscription charges usually sit
                          inside a category's average, so combined savings overlap */}
                      {categories.length > 0 && (
                        <Text fontSize="xs" color="fg.subtle">
                          {t('subscriptionsOverlapHint')}
                        </Text>
                      )}
                      {subscriptions.map((sub) => (
                        <Checkbox
                          key={sub.id}
                          isChecked={cancelled.has(sub.id)}
                          colorScheme="income"
                          py={{ base: 2, md: 0.5 }}
                          onChange={(e) =>
                            setCancelled((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(sub.id);
                              else next.delete(sub.id);
                              return next;
                            })
                          }
                        >
                          <Text fontSize="sm">
                            {t('cancelSubscription', {
                              name: sub.name,
                              amount: fmt(sub.monthly_amount),
                            })}
                          </Text>
                        </Checkbox>
                      ))}
                      <ChakraLink
                        as={NextLink}
                        href="/insights/subscriptions"
                        color="accent"
                        fontSize="sm"
                        fontWeight="medium"
                        alignSelf="flex-start"
                        display="inline-flex"
                        alignItems="center"
                        minH="44px"
                      >
                        {tHub('tile.subscriptions')}
                      </ChakraLink>
                    </VStack>
                  </>
                )}
              </VStack>

              {/* Results column */}
              <VStack
                align="stretch"
                spacing={4}
                flex={1}
                minW={{ lg: '220px' }}
                bg="surface.sunken"
                borderRadius="md"
                p={4}
                sx={{ [NARROW_PAGE]: { p: 2 } }}
                alignSelf={{ lg: 'flex-start' }}
              >
                <Stat>
                  <StatLabel fontSize="xs" color="fg.muted">
                    {t('monthlySavings')}
                  </StatLabel>
                  <StatNumber fontSize="xl" color={hasAdjustments ? 'income' : 'fg'}>
                    {fmt(projection.monthly_savings)}
                  </StatNumber>
                </Stat>
                <Stat>
                  <StatLabel fontSize="xs" color="fg.muted">
                    {t('annualSavings')}
                  </StatLabel>
                  <StatNumber fontSize="xl" color={hasAdjustments ? 'income' : 'fg'}>
                    {fmt(projection.annual_savings)}
                  </StatNumber>
                </Stat>

                {projection.goal_impact && projection.goal_impact.days_earlier > 0 && (
                  <Badge colorScheme="income" px={2} py={1} borderRadius="md" whiteSpace="normal">
                    {projection.goal_impact.months_earlier >= 1
                      ? t('goalEarlierMonths', {
                          goal: projection.goal_impact.goal_name,
                          months: projection.goal_impact.months_earlier,
                        })
                      : t('goalEarlierDays', {
                          goal: projection.goal_impact.goal_name,
                          days: projection.goal_impact.days_earlier,
                        })}
                  </Badge>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleReset}
                  isDisabled={!hasAdjustments}
                  minH={{ base: '44px', md: '32px' }}
                >
                  {t('reset')}
                </Button>

                <Text fontSize="xs" color="fg.subtle">
                  {t('exploratoryDisclaimer')}
                </Text>
              </VStack>
            </Flex>
          </CardBody>
        </Card>
      )}

      {data && <NotYetConverted count={data.pendingCount} />}
    </Box>
  );
}
