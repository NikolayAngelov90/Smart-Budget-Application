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
import { Box, Button, Container, Flex, Heading, Skeleton, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { BudgetHealthCard } from '@/components/dashboard/BudgetHealthCard';
import { BudgetScoreRing } from '@/components/dashboard/BudgetScoreRing';
import { ComebackChallengeCard } from '@/components/dashboard/ComebackChallengeCard';
import { AchievementsSection } from '@/components/settings/AchievementsSection';
import {
  BudgetEditor,
  SetBudgetButton,
  type BudgetChoice,
} from '@/components/budgets/BudgetEditor';
import { useBudgets, BUDGETS_KEY } from '@/lib/hooks/useBudgets';
import { SCORE_KEY } from '@/lib/hooks/useBudgetScore';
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
  const { data: budgets, error: budgetsError, isLoading, mutate: reloadBudgets } = useBudgets();
  const { data: categoriesData } = useSWR('/api/categories', fetchCategories);

  // `/budgets?set=<id>`: read once on arrival, then dropped from the address so a refresh does
  // not open it again. Read from window (not useSearchParams), as /categories does, to avoid a
  // Suspense boundary.
  const [openWith, setOpenWith] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('set');
    if (id) {
      setOpenWith(id);
      window.history.replaceState(null, '', '/budgets');
    }
  }, []);

  // Your own expense categories without a budget. Unknown until BOTH lists are here.
  const choices = useMemo<BudgetChoice[] | undefined>(() => {
    if (!budgets || categoriesData === undefined) return undefined;
    const all: Category[] = Array.isArray(categoriesData)
      ? categoriesData
      : (categoriesData?.data ?? []);
    const budgeted = new Set(budgets.budgets.map((b) => b.category_id));
    const open = all.filter(
      (c) => c.type === 'expense' && c.isOwn !== false && !budgeted.has(c.id)
    );
    return sortByCategoryName(open, locale).map((c) => ({ id: c.id, name: shownName(c, all) }));
  }, [budgets, categoriesData, shownName, locale]);

  // A budget change moves the budgets, the forecast's at-risk baseline and the score (it
  // counts budget adherence). PREFIX matches: each key carries the client's local `?today=`.
  const handleChanged = () => {
    for (const prefix of [BUDGETS_KEY, '/api/dashboard/budget-forecast', SCORE_KEY]) {
      mutate((key) => typeof key === 'string' && key.startsWith(prefix), undefined, {
        revalidate: true,
      }).catch(() => {
        // swallow-ok: a revalidation only; the save already happened, and the next focus refetches.
      });
    }
  };

  return (
    <Container maxW="container.lg" py={{ base: 4, md: 8 }}>
      <VStack align="stretch" spacing={{ base: 6, md: 8 }}>
        <Flex justify="space-between" align="center" gap={3} wrap="wrap">
          <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight">
            {t('budgets.title')}
          </Heading>
          <SetBudgetButton choices={choices} openWith={openWith} onChanged={handleChanged} />
        </Flex>

        {/* The score and its breakdown (gamification on, scoreable data). */}
        <BudgetScoreRing />

        {/* Every budget, most urgent first, each with its editor. A failed load is not "no
            budgets" (unknowable is not zero): it offers Retry instead. */}
        {isLoading && !budgets ? (
          <VStack align="stretch" spacing={3} aria-busy="true" data-testid="budgets-loading">
            <Skeleton height="56px" borderRadius="md" />
            <Skeleton height="56px" borderRadius="md" />
          </VStack>
        ) : budgetsError && !budgets ? (
          <Box data-testid="budgets-error">
            <Button variant="outline" minH="44px" onClick={() => reloadBudgets()}>
              {t('common.retry')}
            </Button>
          </Box>
        ) : (
          <BudgetHealthCard
            renderEditor={(budget, name) => (
              <BudgetEditor budget={budget} categoryName={name} onChanged={handleChanged} />
            )}
          />
        )}

        {/* The comeback challenge's permanent home (spec section 4). */}
        <ComebackChallengeCard />

        {/* D2: the achievements, next to the score. The on/off switch stays in Settings. */}
        <AchievementsSection />
      </VStack>
    </Container>
  );
}
