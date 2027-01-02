'use client';

/**
 * WishlistItem Component — Story 14.3 (FR15)
 *
 * One wishlist row: name, price, computed impact lines (month balance,
 * category budget, goal delay, value alignment) and status actions.
 * Impact copy is rendered here; the engine supplies numbers/flags only.
 */

import { Badge, Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { formatCurrency } from '@/lib/utils/currency';
import type { WishlistItemWithImpact, WishlistStatus } from '@/types/database.types';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

interface WishlistItemProps {
  item: WishlistItemWithImpact;
  currencyCode: string;
  isUpdating: boolean;
  onStatusChange: (item: WishlistItemWithImpact, status: WishlistStatus) => void;
}

export function WishlistItem({
  item,
  currencyCode,
  isUpdating,
  onStatusChange,
}: WishlistItemProps) {
  const locale = useAppLocale();
  const t = useTranslations('wishlist');
  const shownName = useCategoryName();
  const { impact } = item;
  const isActive = item.status === 'active';

  const fmt = (n: number) => formatCurrency(n, locale, currencyCode);

  return (
    <Box
      px={{ base: 4, md: 5 }}
      py={4}
      borderBottomWidth="1px"
      borderColor="border"
      _last={{ borderBottomWidth: 0 }}
      opacity={isActive ? 1 : 0.65}
    >
      <VStack align="stretch" spacing={2}>
        <VStack align="stretch" spacing={1}>
          <Flex justify="space-between" align="baseline" flexWrap="wrap" columnGap={3}>
            <Text fontWeight="semibold" overflowWrap="anywhere" flex="1 1 auto" maxW="100%">
              {item.name}
            </Text>
            <Text fontWeight="bold" color="fg" whiteSpace="nowrap">
              {fmt(item.price)}
            </Text>
          </Flex>
          <HStack spacing={2} flexWrap="wrap" _empty={{ display: 'none' }}>
            {item.category_name && (
              <Badge colorScheme="paper" fontSize="xs">
                {shownName({
                  category_name: item.category_name,
                  category_key: item.category_key,
                })}
              </Badge>
            )}
            {impact.aligned_value && (
              <Badge colorScheme="amber" fontSize="xs">
                {t('alignsWith', { value: impact.aligned_value })}
              </Badge>
            )}
            {item.status === 'purchased' && (
              <Badge colorScheme="income" fontSize="xs">
                {t('purchased')}
              </Badge>
            )}
            {item.status === 'removed' && (
              <Badge colorScheme="paper" fontSize="xs">
                {t('removed')}
              </Badge>
            )}
          </HStack>

          {/* Impact lines — shown for active items where the decision is still open */}
          {isActive && (
            <VStack align="flex-start" spacing={0.5}>
              {impact.category_budget && (
                <Text
                  fontSize="sm"
                  color={impact.category_budget.exceeds_budget ? 'expense' : 'fg.muted'}
                >
                  {impact.category_budget.exceeds_budget
                    ? t('exceedsBudget', {
                        category: shownName(impact.category_budget),
                        amount: fmt(Math.abs(impact.category_budget.remaining_after)),
                      })
                    : t('leavesBudget', {
                        amount: fmt(impact.category_budget.remaining_after),
                        category: shownName(impact.category_budget),
                        limit: fmt(impact.category_budget.limit_amount),
                      })}
                </Text>
              )}
              {impact.month_balance_after !== null && (
                <Text fontSize="sm" color={impact.month_balance_after < 0 ? 'expense' : 'fg.muted'}>
                  {t('monthBalanceAfter', { amount: fmt(impact.month_balance_after) })}
                </Text>
              )}
              {impact.goal_delay && (
                <Text fontSize="sm" color="warning.fg">
                  {impact.goal_delay.exceeds_cap
                    ? t('goalDelayBeyondCap', { goal: impact.goal_delay.goal_name })
                    : t('goalDelay', {
                        days: impact.goal_delay.delay_days,
                        goal: impact.goal_delay.goal_name,
                      })}
                </Text>
              )}
            </VStack>
          )}
        </VStack>

        <HStack spacing={2} flexWrap="wrap">
          {isActive ? (
            <>
              <Button
                size="sm"
                colorScheme="income"
                variant="outline"
                minH={{ base: '44px', md: '32px' }}
                isDisabled={isUpdating}
                onClick={() => onStatusChange(item, 'purchased')}
              >
                {t('markPurchased')}
              </Button>
              <Button
                size="sm"
                colorScheme="paper"
                variant="outline"
                minH={{ base: '44px', md: '32px' }}
                isDisabled={isUpdating}
                onClick={() => onStatusChange(item, 'removed')}
              >
                {t('markRemoved')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              colorScheme="brand"
              minH={{ base: '44px', md: '32px' }}
              isDisabled={isUpdating}
              onClick={() => onStatusChange(item, 'active')}
            >
              {t('restore')}
            </Button>
          )}
        </HStack>
      </VStack>
    </Box>
  );
}
