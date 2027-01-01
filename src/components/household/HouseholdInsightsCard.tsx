'use client';

/**
 * HouseholdInsightsCard — Story 13.10
 *
 * Household-framed AI spending insights on the household dashboard. The server sends the
 * facts (aggregates only, private excluded); the sentences are in the reader's language.
 */

import { Box, Card, CardBody, Heading, Skeleton, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useHouseholdInsights } from '@/lib/hooks/useHouseholdInsights';
import { useAppLocale } from '@/i18n/useAppLocale';
import { householdInsightText } from '@/lib/utils/householdInsightText';

export function HouseholdInsightsCard() {
  const t = useTranslations('householdInsights');
  const tInsights = useTranslations('insights');
  const locale = useAppLocale();
  const { insights, isLoading, error } = useHouseholdInsights();

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md" color="fg">
            {t('heading')}
          </Heading>

          {error && insights.length === 0 ? (
            // Not "nothing yet": that is not known. Before the loading state, which every retry
            // enters again. A failed refresh keeps the rows already shown.
            <Text fontSize="sm" color="fg.muted" role="alert">
              {tInsights('failedToLoad')}
            </Text>
          ) : isLoading ? (
            // Skeleton lines, not nothing: an empty card read as "no data" for a moment, and
            // the accessibility gate (which waits for skeletons) measured it unloaded (17-3).
            <VStack
              align="stretch"
              spacing={2}
              data-testid="household-insights-loading"
              aria-busy="true"
            >
              <Skeleton height="16px" />
              <Skeleton height="16px" width="70%" />
            </VStack>
          ) : insights.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              {t('none')}
            </Text>
          ) : (
            insights.map((insight, i) => {
              const text = householdInsightText(
                insight,
                t,
                insight.metadata.currency ?? '',
                locale,
                insights
              );
              return (
                <Box
                  key={`${insight.type}-${insight.metadata.category_id ?? i}`}
                  borderLeftWidth="3px"
                  borderColor="accent"
                  pl={3}
                  py={1}
                >
                  <Text fontSize="sm" fontWeight="semibold" color="fg">
                    {text.title}
                  </Text>
                  <Text fontSize="sm" color="fg.muted">
                    {text.description}
                  </Text>
                </Box>
              );
            })
          )}
        </VStack>
      </CardBody>
    </Card>
  );
}
