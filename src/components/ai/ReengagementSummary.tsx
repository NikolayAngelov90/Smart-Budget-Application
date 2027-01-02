'use client';

/**
 * ReengagementSummary Component
 * Story 12.6 / FR8: Lapsed User Re-engagement Analysis
 *
 * A no-guilt welcome-back banner for users returning after 14+ days away.
 * Re-orients them with typical spend, active subscriptions, goal progress, and
 * one recommended action. Progressive disclosure: renders nothing when there
 * is no summary (active user, new user, or already dismissed).
 */

import { useState } from 'react';
import {
  Badge,
  Box,
  Card,
  CardBody,
  CloseButton,
  Flex,
  Heading,
  HStack,
  Progress,
  Skeleton,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  BODY_FONT,
  ENLARGED_PAGE,
  FITS_ACROSS,
  NARROW_PAGE,
  fitAcross,
} from '@/lib/utils/largeText';
import { useReengagement } from '@/lib/hooks/useReengagement';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { formatAmount } from '@/lib/utils/formatAmount';
import { FinancialDisclaimer } from '@/components/ai/FinancialDisclaimer';
import { useAppLocale } from '@/i18n/useAppLocale';

/** Enlarged text: what does not fit beside goes under. */
const NARROW_ROW = { [NARROW_PAGE]: { flexWrap: 'wrap' } };

export function ReengagementSummary() {
  const locale = useAppLocale();
  const t = useTranslations('reengagement');
  const { summary, isLoading, dismiss } = useReengagement();
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  // Progressive disclosure
  if (!summary && !isLoading) return null;

  if (isLoading) {
    return <Skeleton height="200px" borderRadius="md" data-testid="reengagement-skeleton" />;
  }

  if (!summary) return null;
  const currency = summary.baseCurrency;
  const typicalSpend = formatAmount(summary.typical_monthly_spend, currency, locale);
  const subscriptionsTotal = t('subscriptionsTotal', {
    total: formatAmount(summary.active_subscription_monthly_total, currency, locale),
  });

  const handleDismiss = async () => {
    setBusy(true);
    try {
      await dismiss();
    } catch {
      toast({ title: t('actionFailed'), status: 'error', duration: 4000, isClosable: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      borderLeft="4px solid"
      borderColor="accent"
      bg="accent.subtle"
      as="section"
      aria-label={t('title')}
    >
      <CardBody sx={{ [NARROW_PAGE]: { p: 'min(1.25rem, 6.25vw)' } }}>
        <Flex justify="space-between" align="start" gap={2}>
          <VStack align="start" spacing={1} flex="1">
            <Heading as="h2" size="md" color="fg">
              {t('title')}
            </Heading>
            <Text fontSize="sm" color="fg.muted">
              {t('subtitle', { days: summary.lapsed_days })}
            </Text>
          </VStack>
          <CloseButton
            size="sm"
            onClick={handleDismiss}
            isDisabled={busy}
            aria-label={t('dismiss')}
          />
        </Flex>

        <VStack align="stretch" spacing={3} mt={4} sx={{ containerType: 'inline-size' }}>
          {/* Typical monthly spend */}
          <Flex justify="space-between" align="center" sx={NARROW_ROW}>
            <Text fontSize="sm" color="fg.muted">
              {t('typicalSpend')}
            </Text>
            <Text
              fontWeight="semibold"
              sx={{
                [FITS_ACROSS]: {
                  fontSize: fitAcross(typicalSpend, '1em', BODY_FONT),
                },
              }}
              aria-label={`${t('typicalSpend')}: ${typicalSpend}`}
            >
              {typicalSpend}
            </Text>
          </Flex>

          {/* Subscriptions */}
          {summary.active_subscription_count > 0 && (
            <Flex justify="space-between" align="center" sx={NARROW_ROW}>
              <Text fontSize="sm" color="fg.muted">
                {t('subscriptions', { count: summary.active_subscription_count })}
              </Text>
              <Text
                fontWeight="medium"
                sx={{
                  [FITS_ACROSS]: { fontSize: fitAcross(subscriptionsTotal, '1em', BODY_FONT) },
                }}
              >
                {subscriptionsTotal}
              </Text>
            </Flex>
          )}

          <NotYetConverted count={summary.pendingCount} mt={0} />

          {/* Goals */}
          {summary.goals.length > 0 && (
            <Box>
              <Text fontSize="sm" color="fg.muted" mb={2}>
                {t('goalsHeading')}
              </Text>
              <VStack align="stretch" spacing={2}>
                {summary.goals.map((g) => (
                  <Box key={g.id}>
                    <Flex justify="space-between" mb={1}>
                      <Text
                        fontSize="sm"
                        noOfLines={1}
                        sx={{
                          [ENLARGED_PAGE]: {
                            WebkitLineClamp: 'none',
                            wordBreak: 'normal',
                            overflowWrap: 'anywhere',
                          },
                        }}
                      >
                        {g.name}
                      </Text>
                      <Text fontSize="sm" fontWeight="medium">
                        {g.pct}%
                      </Text>
                    </Flex>
                    <Progress
                      value={Math.min(g.pct, 100)}
                      size="sm"
                      borderRadius="full"
                      colorScheme="green"
                      aria-label={`${g.name} ${g.pct}%`}
                    />
                  </Box>
                ))}
              </VStack>
            </Box>
          )}

          {/* Recommended action */}
          <Box
            bg="surface"
            borderRadius="md"
            p={3}
            border="1px solid"
            borderColor="accent"
            sx={{ [NARROW_PAGE]: { p: 'min(0.75rem, 3.5vw)' } }}
          >
            {/* The step goes under its label when its longest word does not fit beside it. A word
                wider than the whole box (the name of a goal) is broken. */}
            <HStack align="start" spacing={2} flexWrap="wrap">
              <Badge colorScheme="brand" flexShrink={0} maxW="100%" whiteSpace="normal">
                {t('recommendedAction')}
              </Badge>
              <Text
                fontSize="sm"
                color="fg"
                flex="1 1 min-content"
                minW={0}
                maxW="100%"
                overflowWrap="break-word"
              >
                {summary.recommended_action}
              </Text>
            </HStack>
          </Box>

          <FinancialDisclaimer />
        </VStack>
      </CardBody>
    </Card>
  );
}
