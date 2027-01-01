'use client';

/**
 * Story 11.2: Subscription Detection
 * Component: SubscriptionItem
 *
 * One detected subscription: merchant, amount, frequency, status, last charge. "Remove" on every
 * one, whatever its status (Niki, 2026-12-24: a kept one used to be a dead end); "Keep" only
 * while it is active or possibly unused. One that is out of the totals because no charge came
 * (`leftTotalsAsOverdue`, Niki 2026-12-25) says "No charge since {date}" under its amount.
 */

import {
  AccordionItem,
  AccordionButton,
  AccordionPanel,
  AccordionIcon,
  Badge,
  Button,
  HStack,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { DetectedSubscription, SubscriptionStatus } from '@/types/database.types';
import { formatAmount } from '@/lib/utils/formatAmount';
import { intlLocale } from '@/lib/utils/currency';
import { useAppLocale } from '@/i18n/useAppLocale';
import { leftTotalsAsOverdue } from '@/lib/subscriptions/counting';

interface SubscriptionItemProps {
  subscription: DetectedSubscription;
  onKeep: (subscription: DetectedSubscription) => void;
  onRemove: (subscription: DetectedSubscription) => void;
  isUpdating: boolean;
  /** The day of the person's latest expense, for the overdue rule (`countsInTotals`). */
  lastExpenseOn: string | null;
}

const STATUS_COLORS: Record<SubscriptionStatus, string> = {
  active: 'green',
  unused: 'orange',
  dismissed: 'gray',
  kept: 'blue',
};

export function SubscriptionItem({
  subscription,
  onKeep,
  onRemove,
  isUpdating,
  lastExpenseOn,
}: SubscriptionItemProps) {
  const locale = useAppLocale();
  const t = useTranslations('subscriptions');

  const frequencyLabel = t(
    `frequency${subscription.frequency.charAt(0).toUpperCase() + subscription.frequency.slice(1)}` as
      | 'frequencyWeekly'
      | 'frequencyMonthly'
      | 'frequencyQuarterly'
      | 'frequencyAnnual'
  );

  const statusLabel = (() => {
    switch (subscription.status) {
      case 'active':
        return t('statusActive');
      case 'unused':
        return t('statusUnused');
      case 'kept':
        return t('statusKept');
      case 'dismissed':
        return t('statusDismissed');
    }
  })();

  const formattedAmount = formatAmount(
    subscription.estimated_amount,
    subscription.currency || 'EUR',
    locale
  );

  const lastSeenFormatted = new Intl.DateTimeFormat(intlLocale(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(subscription.last_seen_at));

  const canKeep = subscription.status === 'active' || subscription.status === 'unused';
  const overdue = leftTotalsAsOverdue(subscription, new Date(), lastExpenseOn);

  return (
    <AccordionItem border="1px" borderColor="border" borderRadius="md" mb={2}>
      <AccordionButton py={3} px={4} _hover={{ bg: 'surface.sunken' }}>
        <HStack flex="1" spacing={3} align="center">
          <VStack align="start" spacing={0} flex="1">
            <Text fontWeight="semibold" fontSize="sm" textTransform="capitalize">
              {subscription.merchant_pattern}
            </Text>
            <Text fontSize="xs" color="fg.subtle">
              {formattedAmount} · {frequencyLabel}
            </Text>
            {overdue && (
              <Text fontSize="xs" color="fg.muted" data-testid="no-charge-since">
                {t('noChargeSince', { date: lastSeenFormatted })}
              </Text>
            )}
          </VStack>
          <Badge
            colorScheme={STATUS_COLORS[subscription.status]}
            fontSize="xs"
            px={2}
            py={0.5}
            borderRadius="full"
          >
            {statusLabel}
          </Badge>
        </HStack>
        <AccordionIcon ml={2} />
      </AccordionButton>

      <AccordionPanel pb={4} px={4}>
        <VStack align="stretch" spacing={3}>
          <HStack justify="space-between">
            <Text fontSize="sm" color="fg.muted">
              {t('lastCharge')}
            </Text>
            <Text fontSize="sm" fontWeight="medium">
              {lastSeenFormatted}
            </Text>
          </HStack>

          <HStack spacing={2} pt={1}>
            <Button
              size="sm"
              variant="outline"
              colorScheme="gray"
              onClick={() => onRemove(subscription)}
              isDisabled={isUpdating}
              flex="1"
            >
              {t('remove')}
            </Button>
            {canKeep && (
              <Button
                size="sm"
                variant="solid"
                colorScheme="brand"
                onClick={() => onKeep(subscription)}
                isDisabled={isUpdating}
                flex="1"
              >
                {t('keep')}
              </Button>
            )}
          </HStack>
        </VStack>
      </AccordionPanel>
    </AccordionItem>
  );
}
