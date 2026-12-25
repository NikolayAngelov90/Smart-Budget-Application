'use client';

/**
 * BudgetHealthCard Component — ADR-025
 *
 * Month-to-date progress against the user's set category budgets, most urgent first
 * (over → warning → ok). On /budgets (17-5) each budget also carries its editor, passed in as
 * `renderEditor`; on the home page (until 17-6) it links to /budgets instead.
 *
 * Progressive disclosure: renders null while the user has no budgets —
 * zero-config users never see it (same pattern as AnnualizedProjections).
 */

import {
  Alert,
  AlertIcon,
  Box,
  Card,
  CardBody,
  Flex,
  Heading,
  Link as ChakraLink,
  Progress,
  Text,
  VStack,
} from '@chakra-ui/react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useBudgets } from '@/lib/hooks/useBudgets';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { formatCurrency } from '@/lib/utils/currency';
import type { BudgetSummary } from '@/types/database.types';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';

const STATUS_COLOR: Record<BudgetSummary['status'], string> = {
  ok: 'green',
  warning: 'orange',
  over: 'red',
};

interface BudgetHealthCardProps {
  /** On /budgets: the editor of one budget, given its name as shown. */
  renderEditor?: (budget: BudgetSummary, shownName: string) => ReactNode;
}

export function BudgetHealthCard({ renderEditor }: BudgetHealthCardProps = {}) {
  const locale = useAppLocale();
  const t = useTranslations('budgets');
  const shownName = useCategoryName();
  const { data } = useBudgets();

  // Progressive disclosure: most users have no budgets, so render nothing while
  // loading (no skeleton flash / layout shift) and nothing when empty. With
  // keepPreviousData, stale data keeps the card up through transient errors.
  if (!data || data.budgets.length === 0) return null;

  // The currency the amounts ARE in, as the server says.
  const currencyCode = data.baseCurrency;
  const overCount = data.budgets.filter((b) => b.status === 'over').length;

  return (
    <Box as="section" aria-label={t('healthTitle')} w="full" mb={{ base: 6, md: 8 }}>
      <Flex justify="space-between" align="baseline" mb={4}>
        <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg">
          {t('healthTitle')}
        </Heading>
        {!renderEditor && (
          <ChakraLink
            as={Link}
            href="/budgets"
            color="accent"
            fontWeight="medium"
            fontSize={{ base: 'sm', md: 'md' }}
            display="inline-flex"
            alignItems="center"
            minH="44px"
            _hover={{ color: 'accent', textDecoration: 'underline' }}
          >
            {t('manageBudgets')}
          </ChakraLink>
        )}
      </Flex>

      <Card>
        <CardBody>
          <VStack spacing={4} align="stretch">
            {overCount > 0 && (
              <Alert status="warning" borderRadius="md" py={2}>
                <AlertIcon />
                <Text fontSize="sm">{t('overBudgetWarning', { count: overCount })}</Text>
              </Alert>
            )}

            {data.budgets.map((budget) => (
              // A group named by the category, so each „Редактирай“ is heard with its budget.
              <Box
                key={budget.id}
                role={renderEditor ? 'group' : undefined}
                aria-label={renderEditor ? shownName(budget, data.budgets) : undefined}
              >
                <Flex justify="space-between" align="center" mb={1} gap={2}>
                  <Flex align="center" gap={2} minW={0}>
                    <Box
                      w={2.5}
                      h={2.5}
                      borderRadius="full"
                      bg={budget.category_color}
                      flexShrink={0}
                      aria-hidden="true"
                    />
                    <Text fontSize="sm" fontWeight="medium" noOfLines={1}>
                      {shownName(budget, data.budgets)}
                    </Text>
                  </Flex>
                  <Text
                    fontSize="sm"
                    color={budget.status === 'over' ? 'expense' : 'fg.muted'}
                    whiteSpace="nowrap"
                  >
                    {t('spentOfLimit', {
                      spent: formatCurrency(budget.spent, locale, currencyCode),
                      limit: formatCurrency(budget.limit_amount, locale, currencyCode),
                    })}
                  </Text>
                </Flex>
                <Progress
                  value={Math.min(budget.pct_used, 100)}
                  size="sm"
                  borderRadius="full"
                  colorScheme={STATUS_COLOR[budget.status]}
                  aria-label={t('progressAriaLabel', {
                    name: shownName(budget, data.budgets),
                    pct: budget.pct_used,
                  })}
                />
                <Flex justify="space-between" align="center" gap={2}>
                  {budget.status === 'over' ? (
                    <Text fontSize="xs" color="expense" mt={1}>
                      {t('overBy', {
                        amount: formatCurrency(Math.abs(budget.remaining), locale, currencyCode),
                      })}
                    </Text>
                  ) : (
                    <Text fontSize="xs" color="fg.subtle" mt={1}>
                      {t('remainingThisMonth', {
                        amount: formatCurrency(budget.remaining, locale, currencyCode),
                      })}
                    </Text>
                  )}
                  {renderEditor?.(budget, shownName(budget, data.budgets))}
                </Flex>
              </Box>
            ))}
            <NotYetConverted count={data.pendingCount} mt={0} />
          </VStack>
        </CardBody>
      </Card>
    </Box>
  );
}
