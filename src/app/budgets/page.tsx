'use client';

/**
 * Бюджети (/budgets), 17-5; spec section 3, D1 and D2. A topic and its controls together
 * (principle 7): the score with its breakdown, every budget most urgent first with its
 * progress AND its editor, the comeback challenge when one is active, and the achievements
 * list. Primary action: „Задай бюджет“. `/budgets?set=<category id>` (the link on a category
 * card) opens it on that category.
 */

import { useEffect, useMemo, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import {
  Box,
  Button,
  Card,
  CardBody,
  Container,
  Flex,
  Heading,
  Skeleton,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { BudgetHealthCard } from '@/components/dashboard/BudgetHealthCard';
import { BudgetScoreRing } from '@/components/dashboard/BudgetScoreRing';
import { StreakBadge } from '@/components/dashboard/StreakBadge';
import { ComebackChallengeCard } from '@/components/dashboard/ComebackChallengeCard';
import { BackLink } from '@/components/layout/BackLink';
import { AchievementsSection } from '@/components/settings/AchievementsSection';
import {
  BudgetEditor,
  SetBudgetButton,
  type BudgetChoice,
} from '@/components/budgets/BudgetEditor';
import { useBudgets, BUDGETS_KEY } from '@/lib/hooks/useBudgets';
import { SCORE_KEY } from '@/lib/hooks/useBudgetScore';
import { ACHIEVEMENTS_KEY } from '@/lib/hooks/useAchievements';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { sortByCategoryName } from '@/lib/categories/categoryName';
import { useAppLocale } from '@/i18n/useAppLocale';
import type { Category } from '@/types/category.types';

// Throws on HTTP errors, so a failed request is an error and not an empty list. The key is
// shared with /categories and was once cached in two shapes; both are read below.
async function fetchCategories(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

export default function BudgetsPage() {
  const t = useTranslations();
  const { mutate } = useSWRConfig();
  const shownName = useCategoryName();
  const locale = useAppLocale();
  const {
    data: budgets,
    error: budgetsError,
    isLoading,
    isValidating: budgetsValidating,
    mutate: reloadBudgets,
  } = useBudgets();
  const {
    data: categoriesData,
    error: categoriesError,
    isValidating: categoriesValidating,
    mutate: reloadCategories,
  } = useSWR('/api/categories', fetchCategories);

  // A list of what has no budget must come from THIS visit's answers, not from the saved copy
  // of an earlier one: a budget set on another device since then would be offered again, and
  // saving (an upsert) would overwrite it. Once the first answers are in, a later refetch (on
  // focus) does not take the list away from an open form.
  const [budgetsFresh, setBudgetsFresh] = useState(false);
  const [categoriesFresh, setCategoriesFresh] = useState(false);
  useEffect(() => {
    if (budgets && !budgetsValidating) setBudgetsFresh(true);
  }, [budgets, budgetsValidating]);
  useEffect(() => {
    if (categoriesData !== undefined && !categoriesValidating) setCategoriesFresh(true);
  }, [categoriesData, categoriesValidating]);

  // `/budgets?set=<id>`: read once on arrival, then dropped from the address (that parameter
  // only) so a refresh does not open it again. Read from window (not useSearchParams), as
  // /categories does, to avoid a Suspense boundary.
  const [openWith, setOpenWith] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get('set');
    if (id) {
      setOpenWith(id);
      url.searchParams.delete('set');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // Your own expense categories without a budget. Unknown until BOTH lists are here, fresh.
  const choices = useMemo<BudgetChoice[] | undefined>(() => {
    if (!budgets || !budgetsFresh || categoriesData === undefined || !categoriesFresh) {
      return undefined;
    }
    const all: Category[] = Array.isArray(categoriesData)
      ? categoriesData
      : (categoriesData?.data ?? []);
    const budgeted = new Set(budgets.budgets.map((b) => b.category_id));
    const open = all.filter(
      (c) => c.type === 'expense' && c.isOwn !== false && !budgeted.has(c.id)
    );
    return sortByCategoryName(open, locale).map((c) => ({ id: c.id, name: shownName(c, all) }));
  }, [budgets, budgetsFresh, categoriesData, categoriesFresh, shownName, locale]);

  // A budget change moves the budgets, the forecast's at-risk baseline and the score (it
  // counts budget adherence). PREFIX matches: each key carries the client's local `?today=`.
  // The score's request is where a first budget unlocks „Бюджетьор“, so the achievements are
  // refetched after it, or the list below would still show it locked.
  const handleChanged = () => {
    const refetch = (prefix: string) =>
      mutate((key) => typeof key === 'string' && key.startsWith(prefix), undefined, {
        revalidate: true,
      });
    const swallow = () => {
      // swallow-ok: a revalidation only; the save already happened, and the next focus refetches.
    };
    refetch(BUDGETS_KEY).catch(swallow);
    refetch('/api/dashboard/budget-forecast').catch(swallow);
    refetch(SCORE_KEY)
      .catch(swallow)
      .then(() => refetch(ACHIEVEMENTS_KEY))
      .catch(swallow);
  };

  const budgetsFailed = !!budgetsError && !budgets;
  const categoriesFailed = !!categoriesError && categoriesData === undefined;

  return (
    <Container maxW="container.lg" py={{ base: 4, md: 8 }}>
      <VStack align="stretch" spacing={{ base: 6, md: 8 }}>
        <Box>
          <BackLink href="/dashboard" label={t('navigation.dashboard')} phoneOnly mb={3} />
          <Flex justify="space-between" align="center" gap={3} wrap="wrap">
            <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight">
              {t('budgets.title')}
            </Heading>
            <SetBudgetButton choices={choices} openWith={openWith} onChanged={handleChanged} />
          </Flex>
        </Box>
        {/* Why „Задай бюджет“ is disabled, when it is because nothing is left to set. */}
        {choices?.length === 0 && !!budgets?.budgets.length && (
          <Text color="fg.muted" mt={-3} data-testid="budgets-all-set">
            {t('budgets.allSet')}
          </Text>
        )}

        {/* The score and its breakdown, and the logging streak with its weeks (17-6: the home
            page shows the day streak alone). Both gate themselves on gamification. */}
        <Flex gap={4} align="center" wrap="wrap">
          <BudgetScoreRing />
          <StreakBadge />
        </Flex>

        {/* Every budget, most urgent first, each with its editor. A failed load is not "no
            budgets" (unknowable is not zero): it offers Retry instead. A failed category list
            leaves the budgets shown, and offers Retry for what „Задай бюджет“ needs. */}
        {isLoading && !budgets ? (
          <VStack align="stretch" spacing={3} aria-busy="true" data-testid="budgets-loading">
            <Skeleton height="56px" borderRadius="md" />
            <Skeleton height="56px" borderRadius="md" />
          </VStack>
        ) : budgetsFailed ? null : budgets && budgets.budgets.length === 0 ? (
          <Card>
            <CardBody>
              <Text color="fg.muted" data-testid="budgets-empty">
                {t('budgets.empty')}
              </Text>
            </CardBody>
          </Card>
        ) : (
          <BudgetHealthCard
            renderEditor={(budget, name) => (
              <BudgetEditor budget={budget} categoryName={name} onChanged={handleChanged} />
            )}
          />
        )}
        {(budgetsFailed || categoriesFailed) && (
          // `alert`: announced as it appears (a `status` that mounts with its text is not).
          <Box data-testid="budgets-error" role="alert">
            <Text color="fg.muted" mb={2}>
              {/* Only what failed: with the budgets shown, the categories' own text. */}
              {budgetsFailed ? t('budgets.loadFailed') : t('transactions.failedToLoadCategories')}
            </Text>
            <Button
              variant="outline"
              minH="44px"
              onClick={() => {
                if (budgetsFailed) reloadBudgets();
                if (categoriesFailed) {
                  reloadCategories().catch(() => {
                    // swallow-ok: a failed retry shows this box again, from the hook's error.
                  });
                }
              }}
            >
              {t('common.retry')}
            </Button>
          </Box>
        )}

        {/* The comeback challenge's permanent home (spec section 4). */}
        <ComebackChallengeCard />

        {/* D2: the achievements, next to the score. The on/off switch stays in Settings. */}
        <AchievementsSection />
      </VStack>
    </Container>
  );
}
