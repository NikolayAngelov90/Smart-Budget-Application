'use client';

/**
 * HouseholdInsightsCard — Story 13.10
 *
 * Household-framed AI spending insights on the household dashboard. The server sends the
 * facts (aggregates only, private excluded); the sentences are in the reader's language.
 */

import { Card, CardBody, VStack, Box, Heading, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useHouseholdInsights } from '@/lib/hooks/useHouseholdInsights';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import { householdInsightText } from '@/lib/utils/householdInsightText';

export function HouseholdInsightsCard() {
  const t = useTranslations('householdInsights');
  const locale = useAppLocale();
  const { preferences } = useUserPreferences();
  const currency = preferences?.currency_format || DEFAULT_CURRENCY;
  const { insights, isLoading } = useHouseholdInsights();

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md" color="fg">
            {t('heading')}
          </Heading>

          {isLoading ? null : insights.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              {t('none')}
            </Text>
          ) : (
            insights.map((insight, i) => {
              const text = householdInsightText(insight, t, currency, locale, insights);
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
