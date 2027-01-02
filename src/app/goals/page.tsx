'use client';

/**
 * Goals Page
 * Story 11.5: Savings Goals; 17-8: the first of the three tabs of Цели (GoalsFrame)
 *
 * - Lists all goals in a responsive grid
 * - Create/edit goals via modal form
 * - Empty state with CTA when no goals exist
 * - Skeleton loading during data fetch
 */

import { useCallback, useEffect } from 'react';
import {
  Alert,
  AlertIcon,
  Button,
  SimpleGrid,
  Skeleton,
  Text,
  useDisclosure,
  VStack,
} from '@chakra-ui/react';
import { AddIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useGoals } from '@/lib/hooks/useGoals';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { GoalCard } from '@/components/goals/GoalCard';
import { GoalForm } from '@/components/goals/GoalForm';

/** As many columns as fit, also with enlarged text. */
const COLUMNS = 'repeat(auto-fill, minmax(min(100%, 18rem), 1fr))';

export default function GoalsPage() {
  const t = useTranslations('goals');
  const tCommon = useTranslations('common');
  const { goals, isLoading, error, mutate } = useGoals();
  const isEmpty = !isLoading && goals.length === 0;
  const { preferences } = useUserPreferences();
  const currency = preferences?.currency_format ?? '';

  const { isOpen, onOpen, onClose } = useDisclosure();

  // Deep link `/goals?new=1` (the phone's „Още“ sheet had it until 17-12) opens
  // the create form on arrival, then strips the param so a refresh won't reopen it.
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('new') === '1'
    ) {
      onOpen();
      // With the router's own state: on a full page load this runs before the router listens, and
      // without it „back“ to this entry would change the address but not the page.
      window.history.replaceState(window.history.state, '', '/goals');
    }
  }, [onOpen]);

  // M4: stable identity prevents GoalCard's milestone useEffect from re-running on every parent render
  const handleMutate = useCallback(() => void mutate(), [mutate]);

  function handleCreateSuccess() {
    onClose();
    void mutate();
  }

  const createButton = (
    <Button colorScheme="brand" leftIcon={<AddIcon boxSize={3} />} onClick={onOpen}>
      {t('createGoal')}
    </Button>
  );

  return (
    <>
      {isLoading && (
        <SimpleGrid templateColumns={COLUMNS} spacing={4}>
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} height="160px" borderRadius="md" data-testid="goal-skeleton" />
          ))}
        </SimpleGrid>
      )}

      {/* A failed read is said: "set your first goal" would be untrue. */}
      {isEmpty && error && (
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          {tCommon('somethingWentWrong')}
        </Alert>
      )}

      {isEmpty && !error && (
        <VStack py={10} spacing={4} align="center" textAlign="center">
          <Text color="fg.subtle" fontSize="lg" fontWeight="medium">
            {t('emptyState')}
          </Text>
          <Text color="fg.subtle" fontSize="sm">
            {t('emptyStateSubtitle')}
          </Text>
          {createButton}
        </VStack>
      )}

      {goals.length > 0 && (
        <VStack align="stretch" spacing={4}>
          <div>{createButton}</div>
          <SimpleGrid templateColumns={COLUMNS} spacing={{ base: 3, md: 4 }}>
            {goals.map((goal) => (
              <GoalCard key={goal.id} goal={goal} currency={currency} onMutate={handleMutate} />
            ))}
          </SimpleGrid>
        </VStack>
      )}

      {/* Create goal modal */}
      <GoalForm
        isOpen={isOpen}
        onClose={onClose}
        onSuccess={handleCreateSuccess}
        currency={currency || 'EUR'}
      />
    </>
  );
}
