'use client';

/**
 * WishlistSection Component — Story 14.3 (FR15); 17-8: the tab Желания (/goals/wishlist)
 *
 * Wishes with budget-impact analysis: the button for a new one (WishForm), active items with
 * impact lines, and a toggle to view purchased/removed history. Impact recomputes on every load
 * (auto-calculate on save falls out of POST → revalidate).
 */

import { useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Card,
  CardBody,
  Flex,
  Skeleton,
  Text,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import { AddIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useWishlist } from '@/lib/hooks/useWishlist';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { WishForm } from './WishForm';
import { WishlistItem } from './WishlistItem';
import type {
  WishlistItemWithImpact,
  WishlistResponse,
  WishlistStatus,
} from '@/types/database.types';

export function WishlistSection() {
  const t = useTranslations('wishlist');
  const tGoals = useTranslations('goals');
  const toast = useToast();
  const { data, error, isLoading, mutate } = useWishlist();

  const form = useDisclosure();
  const [updatingIds, setUpdatingIds] = useState<ReadonlySet<string>>(new Set());
  const [showHistory, setShowHistory] = useState(false);

  const items = data?.items ?? [];
  const activeItems = items.filter((i) => i.status === 'active');
  const historyItems = items.filter((i) => i.status !== 'active');

  const handleStatusChange = async (item: WishlistItemWithImpact, status: WishlistStatus) => {
    if (!data || updatingIds.has(item.id)) return;
    setUpdatingIds((prev) => new Set(prev).add(item.id));

    const flipStatus = (current: WishlistResponse = data): WishlistResponse => ({
      ...current,
      items: current.items.map((i) => (i.id === item.id ? { ...i, status } : i)),
    });

    try {
      // Optimistic: flip the status in the cache immediately, roll back on error,
      // then revalidate so the server recomputes impact for the new status.
      await mutate(
        async (current) => {
          const response = await fetch(`/api/wishlist/${item.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
          });
          if (!response.ok) throw new Error('Failed to update wishlist item');
          return flipStatus(current);
        },
        { optimisticData: flipStatus, rollbackOnError: true, revalidate: true }
      );
    } catch {
      toast({ title: t('updateFailed'), status: 'error', duration: 4000, isClosable: true });
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  return (
    <Box as="section" aria-label={tGoals('tab.wishlist')} maxW="48rem">
      <Text fontSize="sm" color="fg.muted" mb={3}>
        {t('subtitle')}
      </Text>
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" columnGap={4} rowGap={2}>
        <Button colorScheme="brand" leftIcon={<AddIcon boxSize={3} />} onClick={form.onOpen}>
          {tGoals('addWish')}
        </Button>
        {historyItems.length > 0 && (
          <Button
            size="sm"
            variant="link"
            colorScheme="brand"
            minH="44px"
            onClick={() => setShowHistory(!showHistory)}
          >
            {showHistory ? t('hideHistory') : t('showHistory', { count: historyItems.length })}
          </Button>
        )}
      </Flex>
      <WishForm isOpen={form.isOpen} onClose={form.onClose} onAdded={() => void mutate()} />

      {/* List states — with keepPreviousData, stale data keeps rendering through a
          transient revalidation error; the alert shows only when nothing is cached */}
      {isLoading && !data && (
        <Skeleton height="96px" borderRadius="md" data-testid="wishlist-skeleton" />
      )}

      {!isLoading && error && !data && (
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          {t('loadFailed')}
        </Alert>
      )}

      {data && activeItems.length === 0 && !showHistory && (
        <Card>
          <CardBody>
            <Text color="fg.subtle" fontSize="sm" textAlign="center" py={2}>
              {t('emptyState')}
            </Text>
          </CardBody>
        </Card>
      )}

      {data && activeItems.length > 0 && (
        <Card>
          <CardBody p={0}>
            {activeItems.map((item) => (
              <WishlistItem
                key={item.id}
                item={item}
                // The currency the amounts ARE in, as the server says.
                currencyCode={data.baseCurrency}
                isUpdating={updatingIds.has(item.id)}
                onStatusChange={handleStatusChange}
              />
            ))}
          </CardBody>
        </Card>
      )}

      {data && showHistory && historyItems.length > 0 && (
        <Card mt={4}>
          <CardBody p={0}>
            {historyItems.map((item) => (
              <WishlistItem
                key={item.id}
                item={item}
                currencyCode={data.baseCurrency}
                isUpdating={updatingIds.has(item.id)}
                onStatusChange={handleStatusChange}
              />
            ))}
          </CardBody>
        </Card>
      )}

      {data && <NotYetConverted count={data.pendingCount} />}
    </Box>
  );
}
