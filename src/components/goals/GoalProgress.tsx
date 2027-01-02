'use client';

/**
 * GoalProgress Component
 * Story 11.5: Savings Goals
 *
 * Visual progress bar showing current vs target amount for a savings goal.
 */

import { Badge, Box, Flex, Progress, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { formatAmount } from '@/lib/utils/formatAmount';
import { useAppLocale } from '@/i18n/useAppLocale';

interface GoalProgressProps {
  currentAmount: number;
  targetAmount: number;
  currency: string;
  /** What the bar is the progress of: the goal's name. */
  label: string;
}

export function GoalProgress({ currentAmount, targetAmount, currency, label }: GoalProgressProps) {
  const locale = useAppLocale();
  const t = useTranslations('goals');
  const percentage =
    targetAmount > 0 ? Math.min(100, Math.round((currentAmount / targetAmount) * 100)) : 0;
  const isCompleted = percentage >= 100;

  return (
    <Box>
      <Progress
        value={percentage}
        colorScheme="brand"
        borderRadius="full"
        size="sm"
        mb={2}
        aria-label={label}
      />
      <Flex justify="space-between" align="baseline" flexWrap="wrap" columnGap={3}>
        <Text fontSize="sm" color="fg">
          {formatAmount(currentAmount, currency, locale)} /{' '}
          {formatAmount(targetAmount, currency, locale)}
        </Text>
        {isCompleted ? (
          <Badge colorScheme="income">{t('completed')}</Badge>
        ) : (
          <Text fontSize="xs" color="fg.muted">
            {t('progress', { percentage })}
          </Text>
        )}
      </Flex>
    </Box>
  );
}
