'use client';

/**
 * Story 11.2: Subscription Detection
 * Component: SubscriptionGraveyard (the page's title is „Абонаменти“ since 2026-12-24)
 *
 * Main list view of detected subscriptions using Chakra Accordion. "Remove" on every one, with
 * Undo; the removed ones in a collapsed list with "Restore" (Niki, 2026-12-24).
 * Integrated into AI Insights section with progressive disclosure gating.
 * Only rendered when user has 3+ months of transaction data.
 */

import {
  Accordion,
  Box,
  Button,
  Collapse,
  HStack,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSubscriptions } from '@/lib/hooks/useSubscriptions';
import { useFeatureDisclosure } from '@/lib/hooks/useFeatureDisclosure';
import { SubscriptionItem } from './SubscriptionItem';
import { logger } from '@/lib/utils/logger';
import type { DetectedSubscription, SubscriptionStatus } from '@/types/database.types';

/**
 * SubscriptionGraveyard — Accordion-based list of detected subscriptions.
 * Hidden when user has <3 months of data (progressive disclosure per UX spec).
 */
export function SubscriptionGraveyard() {
  const t = useTranslations('subscriptions');
  const tCommon = useTranslations('common');
  const toast = useToast();
  const {
    subscriptions,
    removed,
    removedKnown,
    removedFailed,
    hasHistory,
    isLoading,
    error,
    mutate,
    lastExpenseOn,
  } = useSubscriptions();
  const { isUnlocked } = useFeatureDisclosure();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const toastCount = useRef(0);
  const [showRemoved, setShowRemoved] = useState(false);
  // The open rows, by id: a row leaving the list must not open its neighbour.
  const [openIds, setOpenIds] = useState<string[]>([]);
  // Where focus goes after a row leaves the list: the card's first line. The card has no heading
  // of its own: the page's „Абонаменти“ is the heading (Niki, 2026-12-25).
  const topRef = useRef<HTMLParagraphElement>(null);

  // The removed list closes when it empties, so the next removal does not find it open.
  useEffect(() => {
    if (removed.length === 0) setShowRemoved(false);
  }, [removed.length]);

  /**
   * Sets a status on the server, then refreshes the list from it. Never optimistic: a failure
   * leaves the list as it was and says so (Niki, 2026-12-24). One change at a time: every
   * button is off until the list has been fetched again, so nothing acts on a stale row.
   * Returns the status the server read before the change, or null when nothing was saved.
   */
  const setStatus = useCallback(
    async (id: string, status: SubscriptionStatus): Promise<SubscriptionStatus | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      try {
        let previous: SubscriptionStatus;
        try {
          const response = await fetch(`/api/subscriptions/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
          });
          if (!response.ok) throw new Error(`PATCH ${response.status}`);
          previous = ((await response.json()) as { previous: SubscriptionStatus }).previous;
        } catch (failure) {
          logger.warn('SubscriptionGraveyard', '[SUBS_STATUS] status not saved', failure);
          toast({ title: t('actionError'), status: 'error', duration: 4000, isClosable: true });
          return null;
        }
        await mutate();
        return previous;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [mutate, t, toast]
  );

  const handleKeep = useCallback(
    async (sub: DetectedSubscription) => {
      if (await setStatus(sub.id, 'kept')) {
        toast({ title: t('actionKept'), status: 'success', duration: 3000, isClosable: true });
      }
    },
    [setStatus, t, toast]
  );

  const handleRestore = useCallback(
    async (sub: DetectedSubscription, status: SubscriptionStatus): Promise<boolean> => {
      if (!(await setStatus(sub.id, status))) return false;
      toast({ title: t('restoredToast'), status: 'success', duration: 3000, isClosable: true });
      topRef.current?.focus();
      return true;
    },
    [setStatus, t, toast]
  );

  /** Remove ('dismissed', not a row delete: detection would bring it back), with Undo. */
  const handleRemove = useCallback(
    async (sub: DetectedSubscription) => {
      // The status the SERVER had: the screen's copy may be an old cached one.
      const before = await setStatus(sub.id, 'dismissed');
      if (!before) return;
      topRef.current?.focus();
      toastCount.current += 1;
      const toastId = `removed-${sub.id}-${toastCount.current}`;
      // Built outside the toast call: its words come from t(); "xs"/"outline" are props.
      const undo = (
        <Button
          size="xs"
          variant="outline"
          mt={1}
          onClick={async () => {
            // Undo returns the status it had before; the toast closes once that is saved.
            if (await handleRestore(sub, before)) toast.close(toastId);
          }}
        >
          {t('undo')}
        </Button>
      );
      toast({
        id: toastId,
        title: t('removedToast'),
        status: 'success',
        duration: 6000,
        isClosable: true,
        description: undo,
      });
    },
    [handleRestore, setStatus, t, toast]
  );

  // Story 15.7: usage-threshold gate ON TOP of the data-gate (fail-open while
  // loading so established users are unaffected)
  if (!isUnlocked('subscriptions')) {
    return null;
  }

  // Progressive disclosure: nothing to show without enough history. Rows already found (or
  // removed) are shown whatever the history now says: their Restore must stay reachable.
  // A list that could not be read is not "nothing": a failed first load has no history either.
  const nothingHere = subscriptions.length === 0 && removed.length === 0;
  if (!isLoading && !error && !removedFailed && !hasHistory && nothingHere) {
    return null;
  }

  if (isLoading) {
    return (
      <Card w="full">
        <CardBody>
          <VStack spacing={3}>
            <Skeleton height="20px" width="200px" />
            <Skeleton height="60px" width="full" />
            <Skeleton height="60px" width="full" />
          </VStack>
        </CardBody>
      </Card>
    );
  }

  // The list could not be read: say so, with Retry (it used to show nothing at all). Only with
  // nothing to show: a failed refresh leaves the list that is already on the screen.
  if (error && nothingHere) {
    return (
      <Card w="full" role="alert">
        <CardBody>
          <Text fontSize="sm" color="fg.muted" data-testid="subscriptions-load-failed">
            {t('loadFailed')}
          </Text>
          <Button mt={3} size="sm" variant="outline" minH="44px" onClick={() => void mutate()}>
            {tCommon('retry')}
          </Button>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card w="full">
      <CardHeader pb={2}>
        <Text
          fontSize="xs"
          color="fg.subtle"
          ref={topRef}
          tabIndex={-1}
          _focus={{ outline: 'none' }}
        >
          {t('subtitle')}
        </Text>
      </CardHeader>
      <CardBody pt={0}>
        {subscriptions.length === 0 ? (
          // "None detected yet" is false once some were detected and removed, and unknown when
          // the removed list could not be read.
          removed.length === 0 &&
          removedKnown && (
            <Box py={4}>
              <Text fontSize="sm" color="fg.subtle" textAlign="center">
                {t('emptyState')}
              </Text>
            </Box>
          )
        ) : (
          <Accordion
            allowMultiple
            index={subscriptions.flatMap((sub, i) => (openIds.includes(sub.id) ? [i] : []))}
            onChange={(open) =>
              setOpenIds(
                (Array.isArray(open) ? open : [open]).flatMap((i) => subscriptions[i]?.id ?? [])
              )
            }
          >
            {subscriptions.map((sub) => (
              <SubscriptionItem
                key={sub.id}
                subscription={sub}
                onKeep={handleKeep}
                onRemove={handleRemove}
                isUpdating={busy}
                lastExpenseOn={lastExpenseOn}
              />
            ))}
          </Accordion>
        )}

        {removed.length > 0 && (
          <Box mt={4}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowRemoved((open) => !open)}
              aria-expanded={showRemoved}
              aria-controls="subscriptions-removed"
            >
              {t('removedList', { count: removed.length })}
            </Button>
            <Collapse in={showRemoved} animateOpacity>
              <VStack id="subscriptions-removed" align="stretch" spacing={2} mt={2}>
                {removed.map((sub) => (
                  <HStack
                    key={sub.id}
                    justify="space-between"
                    borderWidth="1px"
                    borderColor="border"
                    borderRadius="md"
                    px={4}
                    py={2}
                  >
                    <Text fontSize="sm" textTransform="capitalize" noOfLines={1}>
                      {sub.merchant_pattern}
                    </Text>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRestore(sub, 'active')}
                      isDisabled={busy}
                    >
                      {t('restore')}
                    </Button>
                  </HStack>
                ))}
              </VStack>
            </Collapse>
          </Box>
        )}

        {/* Only the removed list could not be read: the list above still works. */}
        {removedFailed && (
          <Box mt={4} role="alert" data-testid="subscriptions-removed-load-failed">
            <Text fontSize="sm" color="fg.muted">
              {t('removedLoadFailed')}
            </Text>
            <Button mt={2} size="sm" variant="outline" minH="44px" onClick={() => void mutate()}>
              {tCommon('retry')}
            </Button>
          </Box>
        )}

        <Text fontSize="xs" color="fg.subtle" mt={4}>
          {t('removeNote')}
        </Text>
      </CardBody>
    </Card>
  );
}
