'use client';

/**
 * WishlistSection Component — Story 14.3 (FR15)
 *
 * Wishlist with budget-impact analysis on the goals page: add form (name,
 * price, optional expense category), active items with impact lines, and a
 * toggle to view purchased/removed history. Impact recomputes on every load
 * (auto-calculate on save falls out of POST → revalidate).
 */

import { useEffect, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Card,
  CardBody,
  Flex,
  FormControl,
  FormErrorMessage,
  FormHelperText,
  FormLabel,
  Heading,
  Input,
  Select,
  SimpleGrid,
  Skeleton,
  Text,
  useToast,
} from '@chakra-ui/react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { checkName } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { useWishlist } from '@/lib/hooks/useWishlist';
import { logger } from '@/lib/utils/logger';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { WishlistItem } from './WishlistItem';
import type {
  WishlistItemWithImpact,
  WishlistResponse,
  WishlistStatus,
} from '@/types/database.types';
import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { sortByCategoryName, type StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';
import { useAppLocale } from '@/i18n/useAppLocale';

interface CategoryOption {
  id: string;
  name: StoredCategoryName;
  system_key?: SystemCategoryKey | null;
  isOwn?: boolean;
}

async function categoriesFetcher(url: string): Promise<{ data: CategoryOption[] }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch categories');
  return res.json();
}

const PRICE_PATTERN = /^\d+([.,]\d{1,2})?$/;

export function WishlistSection() {
  const t = useTranslations('wishlist');
  const locale = useAppLocale();
  const nameMessage = useNameMessage();
  const toast = useToast();
  const errorText = useErrorText();
  const { data, error, isLoading, mutate } = useWishlist();

  // `error` matters here: without it a failed fetch renders a picker holding
  // nothing but the "No category" placeholder, which reads as "you have no
  // categories" rather than "we couldn't load them". The category is optional,
  // so this is enrichment — warn and carry on, never block the add (see the
  // degradation policy in docs/api-conventions.md).
  const { data: categoriesData, error: categoriesError } = useSWR(
    '/api/categories?type=expense',
    categoriesFetcher
  );
  const shownName = useCategoryName();
  const categories = sortByCategoryName(
    (categoriesData?.data ?? []).filter((c) => c.isOwn !== false),
    locale
  );

  // Stale-THROUGH-error, not stale-hidden.
  //
  // The first version of this gated on `categoriesError` alone. SWR keeps
  // `data` when a REVALIDATION fails, so a background 500 disabled a picker
  // that was still holding every option and captioned it "couldn't be loaded" —
  // and if the user had already chosen a category they could no longer change
  // it. `docs/api-conventions.md` names that exact behaviour as the wrong one
  // ("hiding cached data because a background revalidation failed") and lists
  // this hook as the example, so the original comment cited the policy while
  // breaking it. Degrade only when there is genuinely nothing to show.
  const categoriesUnavailable = !!categoriesError && categories.length === 0;

  useEffect(() => {
    if (categoriesError) {
      logger.warn(
        'WishlistSection',
        `category list unavailable (${categories.length} cached):`,
        categoriesError
      );
    }
  }, [categoriesError, categories.length]);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  // Per-field errors so each message is aria-associated with its own input
  const [nameError, setNameError] = useState('');
  const [priceError, setPriceError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [updatingIds, setUpdatingIds] = useState<ReadonlySet<string>>(new Set());
  const [showHistory, setShowHistory] = useState(false);

  const items = data?.items ?? [];
  const activeItems = items.filter((i) => i.status === 'active');
  const historyItems = items.filter((i) => i.status !== 'active');

  const handleAdd = async () => {
    if (isSaving) return;

    // The shared name rule (spec-cyrillic-names): any script, normalised.
    const nameCheck = checkName(name, 'wishlistItem');
    // The second of the two inline copies, replaced by the shared helper. This
    // one had no live defect: PRICE_PATTERN already accepted both separators and
    // gated the parse, so the `.replace(',', '.')` could not truncate. It is
    // replaced anyway, because three implementations is how the next one
    // diverges — and the one that diverged was the primary amount input.
    const parsedPrice = parseDecimalInput(price);
    if (!nameCheck.ok) {
      setNameError(nameMessage(nameCheck.problem, 'wishlistItem') ?? '');
      return;
    }
    const trimmedName = nameCheck.name;
    if (
      !PRICE_PATTERN.test(price.trim()) ||
      parsedPrice === null ||
      parsedPrice <= 0 ||
      parsedPrice > 9_999_999_999.99 // mirror the server cap so the field-level hint shows
    ) {
      setPriceError(t('invalidPrice'));
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch('/api/wishlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          price: Math.round(parsedPrice * 100) / 100,
          category_id: categoryId || null,
        }),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      setName('');
      setPrice('');
      setCategoryId('');
      setNameError('');
      setPriceError('');
      mutate();
      toast({
        title: t('addedSuccess', { name: trimmedName }),
        status: 'success',
        duration: 2500,
        isClosable: true,
      });
    } catch (err) {
      toast({
        title: t('addFailed'),
        description: errorText(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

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
    <Box as="section" aria-label={t('title')} mt={{ base: 10, md: 12 }}>
      <Flex justify="space-between" align="baseline" mb={1} flexWrap="wrap" gap={2}>
        <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg">
          {t('title')}
        </Heading>
        {historyItems.length > 0 && (
          <Button
            size="sm"
            variant="link"
            colorScheme="brand"
            onClick={() => setShowHistory(!showHistory)}
          >
            {showHistory ? t('hideHistory') : t('showHistory', { count: historyItems.length })}
          </Button>
        )}
      </Flex>
      <Text fontSize="sm" color="fg.subtle" mb={4}>
        {t('subtitle')}
      </Text>

      {/* Add form */}
      <Card mb={4}>
        <CardBody>
          <SimpleGrid columns={{ base: 1, md: 4 }} spacing={3} alignItems="end">
            <FormControl isInvalid={!!nameError}>
              <FormLabel fontSize="sm" mb={1}>
                {t('itemName')}
              </FormLabel>
              <Input
                value={name}
                placeholder={t('itemNamePlaceholder')}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError('');
                }}
              />
              {nameError && <FormErrorMessage>{nameError}</FormErrorMessage>}
            </FormControl>
            <FormControl isInvalid={!!priceError}>
              <FormLabel fontSize="sm" mb={1}>
                {t('price')}
              </FormLabel>
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setPriceError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
              />
              {priceError && <FormErrorMessage>{priceError}</FormErrorMessage>}
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm" mb={1}>
                {t('categoryOptional')}
              </FormLabel>
              <Select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                placeholder={t('noCategory')}
                // Only when the list is genuinely empty — a picker still holding
                // cached options stays usable through a failed revalidation.
                isDisabled={categoriesUnavailable}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {shownName(c, categories)}
                  </option>
                ))}
              </Select>
              {/* No explicit id/aria-describedby: FormControl wires the helper
                  text to the field itself, and setting our own overrode the
                  generated id on one side only, breaking the association. */}
              {categoriesUnavailable && (
                <FormHelperText color="fg.muted">{t('categoriesUnavailable')}</FormHelperText>
              )}
            </FormControl>
            <Button
              colorScheme="brand"
              onClick={handleAdd}
              isLoading={isSaving}
              spinner={<LocalizedSpinner />}
              minH={{ base: '44px', md: '40px' }}
            >
              {t('addItem')}
            </Button>
          </SimpleGrid>
        </CardBody>
      </Card>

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
