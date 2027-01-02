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
 * Each item is its existing card, unchanged. The card reads its own SWR key, so the slot writes
 * this visit's answer into that key (before the card mounts, and again when the answer changes)
 * and mounts the card with `revalidateOnMount: false`, so showing it costs no second request.
 * The card's own actions (dismiss) work on that key as before.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import NextLink from 'next/link';
import { Box, Flex, Link as ChakraLink, Text } from '@chakra-ui/react';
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
import { BODY_FONT, ENLARGED_PAGE, FITS_ACROSS, fitAcross } from '@/lib/utils/largeText';
import { ATTENTION_KEY, type AttentionResponse } from '@/lib/attention/types';
import type { BudgetSummary } from '@/types/database.types';

async function fetchAttention(url: string): Promise<AttentionResponse> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch attention');
  return res.json();
}

/**
 * Step 5: the most urgent budget over or near its limit, in the compact form of the approved
 * wireframe: what is wrong, by how much, one link. The first line never wraps: a long name is
 * shortened, the amounts stay whole.
 */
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
  const over = budget.status === 'over';
  const spent = formatCurrency(budget.spent, locale, currency);
  const limit = formatCurrency(budget.limit_amount, locale, currency);
  return (
    <Flex
      as="section"
      aria-label={t('healthTitle')}
      mb={{ base: 6, md: 8 }}
      gap={3}
      align="flex-start"
      px={{ base: 'min(1rem, 5vw)', md: 5 }}
      py={4}
      sx={{ [ENLARGED_PAGE]: { gap: '8px' } }}
      borderRadius="xl"
      borderWidth="1px"
      borderColor="warning.fg"
      bg="warning.subtle"
    >
      <Box
        aria-hidden
        flexShrink={0}
        mt={1}
        w={3}
        h={3}
        borderRadius="full"
        bg={over ? 'expense' : 'warning.fg'}
      />
      <Box minW={0} flex={1} sx={{ containerType: 'inline-size' }}>
        {/* One line, as Niki set: a long name is shortened first; the amounts stay whole. With
            enlarged text the name and the amounts take the lines they need. */}
        <Flex
          fontWeight={600}
          color="fg"
          gap={1}
          minW={0}
          whiteSpace="nowrap"
          sx={{ [ENLARGED_PAGE]: { flexWrap: 'wrap', whiteSpace: 'normal' } }}
        >
          <Text
            as="span"
            noOfLines={1}
            wordBreak="break-all"
            sx={{
              [ENLARGED_PAGE]: {
                WebkitLineClamp: 'none',
                wordBreak: 'normal',
                overflowWrap: 'anywhere',
              },
            }}
          >
            {t('attentionName', { name })}
          </Text>
          <Text
            as="span"
            flexShrink={0}
            className="tnum"
            sx={{
              [ENLARGED_PAGE]: {
                maxW: '100%',
                [FITS_ACROSS]: {
                  fontSize: fitAcross(
                    spent.length > limit.length ? spent : limit,
                    '1em',
                    BODY_FONT
                  ),
                },
              },
            }}
          >
            {t('spentOfLimit', { spent, limit })}
          </Text>
        </Flex>
        <Text fontSize="sm" color="fg.muted" mt={1}>
          {over
            ? t('overBy', { amount: formatCurrency(Math.abs(budget.remaining), locale, currency) })
            : t('remainingThisMonth', {
                amount: formatCurrency(budget.remaining, locale, currency),
              })}
          {'. '}
          <ChakraLink
            as={NextLink}
            href="/budgets"
            color="accent"
            fontWeight="medium"
            display="inline-flex"
            alignItems="center"
            minH="44px"
          >
            {t('toBudgets')}
          </ChakraLink>
        </Text>
      </Box>
    </Flex>
  );
}

type Shown =
  | { key: string; data: unknown; card: ReactNode }
  | { key: null; data: null; card: ReactNode }
  | null;

export function AttentionSlot({ onAddTransaction }: { onAddTransaction: () => void }) {
  const { mutate } = useSWRConfig();
  const { data, isValidating } = useSWR<AttentionResponse>(ATTENTION_KEY, fetchAttention, {
    dedupingInterval: 5000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
  const { data: budgets } = useBudgets();

  // Only THIS visit's answer decides the slot: a saved answer from an earlier visit could carry
  // a notice dismissed since, and writing it into the notices' key would bring it back.
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (data && !isValidating) setFresh(true);
  }, [data, isValidating]);

  const shown = useMemo<Shown>(() => {
    if (!data || !fresh) return null;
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
    // Amounts still waiting for conversion: the statuses are computed without them, so which
    // budget is over is not known (degradation policy: partial is suppressed, never guessed).
    if ((budgets.pendingCount ?? 0) > 0) return null;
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
  }, [data, fresh, budgets, onAddTransaction]);

  // Write the answer into the card's key before the card first mounts, and again whenever a
  // newer answer comes (pull to refresh, focus, a transaction): what was written last, per key.
  const [written, setWritten] = useState<ReadonlyMap<string, unknown>>(() => new Map());
  const seedKey = shown?.key ?? null;
  const seedData = shown?.data;
  useEffect(() => {
    if (!seedKey || written.get(seedKey) === seedData) return;
    let live = true;
    mutate(seedKey, seedData, { revalidate: false })
      .catch(() => {
        // swallow-ok: writing a value into the cache does not fetch; the card then reads it.
      })
      .finally(() => {
        if (live) setWritten((prev) => new Map(prev).set(seedKey, seedData));
      });
    return () => {
      live = false;
    };
  }, [seedKey, seedData, written, mutate]);

  if (!shown) return null;
  if (shown.key && !written.has(shown.key)) return null;
  return <SWRConfig value={{ revalidateOnMount: false }}>{shown.card}</SWRConfig>;
}
