'use client';

/**
 * RecentTransactions Component
 *
 * Dashboard module showing the latest 5 transactions so users can confirm
 * recent activity at a glance without leaving the dashboard.
 * Reuses the transactions API + CategoryBadge, revalidates on realtime events.
 */

import {
  Box,
  Card,
  CardBody,
  Flex,
  Heading,
  HStack,
  Link as ChakraLink,
  Skeleton,
  Text,
  VStack,
  Alert,
  AlertIcon,
} from '@chakra-ui/react';
import Link from 'next/link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { CategoryBadge } from '@/components/categories/CategoryBadge';
import { useRealtimeSubscription } from '@/lib/hooks/useRealtimeSubscription';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { formatTransactionDate } from '@/lib/utils/dateFormatter';
import { formatCurrencyWithSign } from '@/lib/utils/currency';
import { useAppLocale } from '@/i18n/useAppLocale';
import { ENLARGED_PAGE, NARROW_PAGE } from '@/lib/utils/largeText';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

// The home page shows the last 3 (17-6; spec section 3), then „Всички“.
export const RECENT_TRANSACTIONS_KEY = '/api/transactions?limit=3&offset=0';

interface RecentTransaction {
  id: string;
  amount: number;
  type: 'income' | 'expense';
  date: string;
  notes: string | null;
  currency?: string;
  category: {
    id: string;
    name: StoredCategoryName;
    system_key?: SystemCategoryKey | null;
    isOwn?: boolean;
    color: string;
    type: 'income' | 'expense';
  };
}

interface TransactionsResponse {
  data: RecentTransaction[];
  count: number;
}

async function fetcher(url: string): Promise<TransactionsResponse> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Failed to fetch recent transactions');
  }
  return response.json();
}

export function RecentTransactions() {
  const locale = useAppLocale();
  const t = useTranslations('dashboard');
  const tRoot = useTranslations();
  const { preferences } = useUserPreferences();
  const dateFormat = preferences?.date_format || 'MM/DD/YYYY';
  const currencyCode = preferences?.currency_format || 'EUR';

  const { data, error, isLoading, mutate } = useSWR<TransactionsResponse>(
    RECENT_TRANSACTIONS_KEY,
    fetcher,
    {
      dedupingInterval: 5000,
      revalidateOnFocus: true,
      keepPreviousData: true,
    }
  );

  // Keep the list fresh when transactions change anywhere in the app
  useRealtimeSubscription(() => {
    mutate();
  });

  const transactions = data?.data ?? [];

  return (
    <Box w="full">
      <Flex
        justify="space-between"
        align="baseline"
        mb={4}
        sx={{ [NARROW_PAGE]: { flexWrap: 'wrap', columnGap: 3 } }}
      >
        <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg">
          {t('recentTransactions')}
        </Heading>
        <ChakraLink
          as={Link}
          href="/transactions"
          color="accent"
          fontWeight="medium"
          fontSize={{ base: 'sm', md: 'md' }}
          display="inline-flex"
          alignItems="center"
          minH="44px"
          _hover={{ color: 'accent', textDecoration: 'underline' }}
        >
          {tRoot('home.recent.all')}
        </ChakraLink>
      </Flex>

      {isLoading && (
        <VStack spacing={2} align="stretch">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} height="56px" borderRadius="md" />
          ))}
        </VStack>
      )}

      {!isLoading && error && (
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          {t('failedToLoadTransactions')}
        </Alert>
      )}

      {!isLoading && !error && transactions.length === 0 && (
        <Card>
          <CardBody>
            <Text color="fg.subtle" fontSize="sm" textAlign="center" py={2}>
              {t('noRecentTransactions')}
            </Text>
          </CardBody>
        </Card>
      )}

      {!isLoading && !error && transactions.length > 0 && (
        <Card>
          <CardBody p={0}>
            <VStack
              spacing={0}
              align="stretch"
              divider={<Box borderBottomWidth="1px" borderColor="border" />}
            >
              {transactions.map((transaction) => {
                const signedAmount =
                  transaction.type === 'expense' ? -transaction.amount : transaction.amount;
                const formatted = formatCurrencyWithSign(
                  signedAmount,
                  true,
                  locale,
                  transaction.currency || currencyCode
                );

                return (
                  <Flex
                    key={transaction.id}
                    px={{ base: 4, md: 5 }}
                    py={3}
                    justify="space-between"
                    align="center"
                    gap={3}
                    // Enlarged text: the amount on its own line, under the name.
                    sx={{
                      [NARROW_PAGE]: { flexWrap: 'wrap', rowGap: 1, px: 'min(1rem, 5vw)' },
                    }}
                  >
                    <VStack
                      align="flex-start"
                      spacing={0.5}
                      flex={1}
                      minW={0}
                      sx={{ [NARROW_PAGE]: { flexBasis: '100%' } }}
                    >
                      <CategoryBadge category={transaction.category} variant="dot" size="sm" />
                      <HStack
                        spacing={2}
                        maxW="full"
                        sx={{ [ENLARGED_PAGE]: { flexWrap: 'wrap', rowGap: 0 } }}
                      >
                        <Text fontSize="xs" color="fg.subtle" whiteSpace="nowrap">
                          {formatTransactionDate(transaction.date, dateFormat, locale)}
                        </Text>
                        {transaction.notes && (
                          <Text
                            fontSize="xs"
                            color="fg.subtle"
                            noOfLines={1}
                            sx={{
                              [ENLARGED_PAGE]: {
                                WebkitLineClamp: 'none',
                                wordBreak: 'normal',
                                overflowWrap: 'anywhere',
                              },
                            }}
                          >
                            {transaction.notes}
                          </Text>
                        )}
                      </HStack>
                    </VStack>
                    <Text
                      fontSize={{ base: 'sm', md: 'md' }}
                      fontWeight="semibold"
                      color={transaction.type === 'income' ? 'income' : 'expense'}
                      whiteSpace="nowrap"
                    >
                      {formatted}
                    </Text>
                  </Flex>
                );
              })}
            </VStack>
          </CardBody>
        </Card>
      )}
    </Box>
  );
}
