'use client';

/**
 * The attention slot of the home page (17-6; spec section 4): ONE item, never several, in a
 * fixed order: an account notice > the first transaction > welcome back > the comeback challenge
 * > a budget over or near its limit > a feature introduction. Nothing at all when nothing needs
 * attention, and no skeleton (the slot appears or not).
 *
 * The server decides steps 1-4 and sends step 6's data (`/api/attention`, one call instead of
 * four); step 5 comes from the budgets the home page already loads for its tile.
 *
 * Each item is its existing card, unchanged. The card reads its own SWR key, so the slot first
 * writes the server's answer into that key (once per key per visit, before the card mounts: never
 * over a request in flight) and mounts the card with `revalidateOnMount: false`, so showing it
 * costs no second request. The card's own actions (dismiss) work on that key as before.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import NextLink from 'next/link';
import {
  Box,
  Card,
  CardBody,
  Flex,
  Heading,
  Link as ChakraLink,
  Progress,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { AccountNoticesCard } from '@/components/dashboard/AccountNoticesCard';
import { FirstTransactionPrompt } from '@/components/dashboard/FirstTransactionPrompt';
import { ReengagementSummary } from '@/components/ai/ReengagementSummary';
import { ComebackChallengeCard } from '@/components/dashboard/ComebackChallengeCard';
import { FeatureIntroCard } from '@/components/dashboard/FeatureIntroCard';
import { ACCOUNT_NOTICES_KEY } from '@/lib/hooks/useAccountNotices';
import { COMEBACK_KEY } from '@/lib/hooks/useComeback';
import { DISCLOSURE_KEY } from '@/lib/hooks/useFeatureDisclosure';
import { REENGAGEMENT_KEY } from '@/lib/hooks/useReengagement';
import { useBudgets } from '@/lib/hooks/useBudgets';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { useAppLocale } from '@/i18n/useAppLocale';
import { formatCurrency } from '@/lib/utils/currency';
import { BUDGET_STATUS_COLOR } from '@/lib/budgets/statusColor';
import { ATTENTION_KEY, type AttentionResponse } from '@/lib/attention/types';
import type { BudgetSummary } from '@/types/database.types';

async function fetchAttention(url: string): Promise<AttentionResponse> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch attention');
  return res.json();
}

/** Step 5: the most urgent budget over or near its limit, with a link to /budgets. */
function BudgetAttentionCard({
  budget,
  among,
  currency,
}: {
  budget: BudgetSummary;
  among: BudgetSummary[];
  currency: string;
}) {
  const t = useTranslations('budgets');
  const locale = useAppLocale();
  const name = useCategoryName()(budget, among);
  return (
    <Box as="section" aria-label={t('healthTitle')} mb={{ base: 6, md: 8 }}>
      <Card>
        <CardBody>
          <Flex justify="space-between" align="baseline" mb={3} gap={2}>
            <Heading as="h2" fontSize="1.125rem" color="fg">
              {t('healthTitle')}
            </Heading>
            <ChakraLink
              as={NextLink}
              href="/budgets"
              color="accent"
              fontWeight="medium"
              fontSize="sm"
              display="inline-flex"
              alignItems="center"
              minH="44px"
            >
              {t('manageBudgets')}
            </ChakraLink>
          </Flex>
          <Flex justify="space-between" align="center" mb={1} gap={2}>
            <Text fontSize="sm" fontWeight="medium" noOfLines={1}>
              {name}
            </Text>
            <Text
              fontSize="sm"
              color={budget.status === 'over' ? 'expense' : 'fg.muted'}
              whiteSpace="nowrap"
            >
              {t('spentOfLimit', {
                spent: formatCurrency(budget.spent, locale, currency),
                limit: formatCurrency(budget.limit_amount, locale, currency),
              })}
            </Text>
          </Flex>
          <Progress
            value={Math.min(budget.pct_used, 100)}
            size="sm"
            borderRadius="full"
            colorScheme={BUDGET_STATUS_COLOR[budget.status]}
            aria-label={t('progressAriaLabel', { name, pct: budget.pct_used })}
          />
          <Text fontSize="xs" color={budget.status === 'over' ? 'expense' : 'fg.subtle'} mt={1}>
            {budget.status === 'over'
              ? t('overBy', {
                  amount: formatCurrency(Math.abs(budget.remaining), locale, currency),
                })
              : t('remainingThisMonth', {
                  amount: formatCurrency(budget.remaining, locale, currency),
                })}
          </Text>
        </CardBody>
      </Card>
    </Box>
  );
}

type Shown =
  | { key: string; data: unknown; card: ReactNode }
  | { key: null; data: null; card: ReactNode }
  | null;

export function AttentionSlot({ onAddTransaction }: { onAddTransaction: () => void }) {
  const { mutate } = useSWRConfig();
  const { data } = useSWR<AttentionResponse>(ATTENTION_KEY, fetchAttention, {
    dedupingInterval: 5000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
  const { data: budgets } = useBudgets();

  const shown = useMemo<Shown>(() => {
    if (!data) return null;
    const item = data.item;
    if (item?.kind === 'notices') {
      return { key: ACCOUNT_NOTICES_KEY, data: item.notices, card: <AccountNoticesCard /> };
    }
    if (item?.kind === 'firstTransaction') {
      return {
        key: null,
        data: null,
        card: (
          <Box mb={{ base: 6, md: 8 }}>
            <FirstTransactionPrompt onAddTransaction={onAddTransaction} />
          </Box>
        ),
      };
    }
    if (item?.kind === 'welcomeBack') {
      return {
        key: REENGAGEMENT_KEY,
        data: item.reengagement,
        card: (
          <Box mb={{ base: 6, md: 8 }}>
            <ReengagementSummary />
          </Box>
        ),
      };
    }
    if (item?.kind === 'comeback') {
      return { key: COMEBACK_KEY, data: item.comeback, card: <ComebackChallengeCard /> };
    }
    // Step 5 needs the budgets; until they are known, show nothing rather than a feature
    // introduction that a budget would replace a moment later. A failed budgets read leaves
    // `budgets` undefined too: the slot then stays empty (it cannot know the order).
    if (!budgets) return null;
    const urgent = budgets.budgets.find((b) => b.status === 'over' || b.status === 'warning');
    if (urgent) {
      return {
        key: null,
        data: null,
        card: (
          <BudgetAttentionCard
            budget={urgent}
            among={budgets.budgets}
            currency={budgets.baseCurrency}
          />
        ),
      };
    }
    if (data.disclosure && data.disclosure.pending.length > 0) {
      return { key: DISCLOSURE_KEY, data: data.disclosure, card: <FeatureIntroCard /> };
    }
    return null;
  }, [data, budgets, onAddTransaction]);

  // Write the answer into the card's key before the card mounts, once per key per visit.
  const [seeded, setSeeded] = useState<ReadonlySet<string>>(() => new Set());
  const seedKey = shown?.key ?? null;
  const seedData = shown?.data;
  useEffect(() => {
    if (!seedKey || seeded.has(seedKey)) return;
    let live = true;
    mutate(seedKey, seedData, { revalidate: false })
      .catch(() => {
        // swallow-ok: writing a value into the cache does not fetch; the card then reads it.
      })
      .finally(() => {
        if (live) setSeeded((prev) => new Set(prev).add(seedKey));
      });
    return () => {
      live = false;
    };
  }, [seedKey, seedData, seeded, mutate]);

  if (!shown) return null;
  if (shown.key && !seeded.has(shown.key)) return null;
  return <SWRConfig value={{ revalidateOnMount: false }}>{shown.card}</SWRConfig>;
}
