'use client';

/**
 * Categories Management Page
 * Story 4.2: Create Custom Categories
 * Story 4.3: Edit and Delete Custom Categories
 *
 * Displays list of user categories (predefined + custom) with ability to:
 * - View all categories with visual color badges
 * - Create new custom categories via modal
 * - Edit custom categories (name and color)
 * - Delete custom categories with confirmation
 * - Filter by type (income/expense)
 *
 * Integrates with:
 * - GET /api/categories for fetching categories
 * - PUT /api/categories/:id for updating categories
 * - DELETE /api/categories/:id for deleting categories
 * - CategoryModal for category creation and editing
 * - SWR for data fetching and cache management
 */

import React, { Suspense, useState, useEffect } from 'react';
import {
  Box,
  Container,
  Heading,
  Button,
  VStack,
  Text,
  Grid,
  Select,
  useDisclosure,
  useToast,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  IconButton,
  AlertDialog,
  AlertDialogBody,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogContent,
  AlertDialogOverlay,
  Flex,
} from '@chakra-ui/react';
import { useSearchParams } from 'next/navigation';
import { AddIcon } from '@chakra-ui/icons';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { AppLayout } from '@/components/layout/AppLayout';
import { BackLink } from '@/components/layout/BackLink';
import { CategoryModal } from '@/components/categories/CategoryModal';
import { CategoryCard } from '@/components/categories/CategoryCard';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useBudgets } from '@/lib/hooks/useBudgets';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import { EmptyState } from '@/components/shared/EmptyState';
import type { BudgetSummary } from '@/types/database.types';
import type { Category } from '@/types/category.types';
import { useDatedParams } from '@/lib/hooks/useClientToday';
import { useAppLocale } from '@/i18n/useAppLocale';
import { ENLARGED_PAGE, PAGE_CONTAINER } from '@/lib/utils/largeText';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { sortByCategoryName } from '@/lib/categories/categoryName';
import { readResponseJson } from '@/lib/http/readResponseJson';

// Throws on HTTP errors so SWR surfaces the error state instead of treating
// an error payload as a successful (empty) categories response.
const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Request failed with status ${res.status}`);
  }
  return res.json();
};

/**
 * On a phone, back to where the page was opened from: Настройки (`?from=settings`, its row there),
 * else the topic it manages, „Категории“ under Анализи (17-12; Niki, 2027-01-02).
 */
function WayBack({ from }: { from: string | null }) {
  const t = useTranslations('navigation');
  return from === 'settings' ? (
    <BackLink href="/settings" label={t('settings')} phoneOnly mb={3} />
  ) : (
    <BackLink href="/insights/categories" label={t('categories')} phoneOnly mb={3} />
  );
}

function WayBackFromAddress() {
  return <WayBack from={useSearchParams().get('from')} />;
}

/** With enlarged text a button takes the lines it needs. */
const WRAPPING_BUTTONS = {
  [ENLARGED_PAGE]: {
    '.chakra-button': { h: 'auto', minH: '44px', py: 1, whiteSpace: 'normal' },
  },
};

/** The tabs, in their order. */
const TYPES = ['all', 'expense', 'income'] as const;

export default function CategoriesPage() {
  const t = useTranslations('categories');
  const locale = useAppLocale();
  const shownName = useCategoryName();
  const tToast = useTranslations('toast');
  const tCommon = useTranslations('common');
  const errorText = useErrorText();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: isDeleteOpen, onOpen: onDeleteOpen, onClose: onDeleteClose } = useDisclosure();
  const toast = useToast();
  const [selectedType, setSelectedType] = useState<'all' | 'income' | 'expense'>('all');
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // Reassign-then-delete: when the category is in use the server answers 409 and
  // we switch the dialog to "move its N transactions to <target>" mode.
  const [reassignCount, setReassignCount] = useState<number | null>(null);
  const [reassignTarget, setReassignTarget] = useState<string>('');

  // Deep link `/categories?new=1` (the phone's „Още“ sheet had it until 17-12)
  // opens the create modal on arrival, then strips the param so a refresh won't
  // reopen it. Only that one: `from` decides the back link.
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('new') === '1'
    ) {
      onOpen();
      const url = new URL(window.location.href);
      url.searchParams.delete('new');
      // With the router's own state: on a full page load this runs before the router listens, and
      // without it „back“ to this entry would change the address but not the page.
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    }
  }, [onOpen]);

  // Fetch categories with SWR
  const { data, error, isLoading, mutate } = useSWR('/api/categories', fetcher);
  const { household } = useHousehold();
  const canShare = !!household;

  // ADR-025: personal monthly budgets per category (with current-month usage)
  const { data: budgetsData, mutate: mutateBudgets } = useBudgets();
  const { preferences } = useUserPreferences();
  const budgetByCategory = new Map<string, BudgetSummary>(
    (budgetsData?.budgets ?? []).map((b) => [b.category_id, b])
  );

  // Story 16.3: current-month spend per category (expenses) for the card caption.
  // HP-7: live local day, so this key rolls over at midnight in an idle tab.
  const dated = useDatedParams();
  const { data: spendingData, mutate: mutateSpending } = useSWR(
    `/api/dashboard/spending-by-category?${dated}`,
    fetcher
  );
  // The currency the server's amounts are in; the setting until its answer is here.
  const currencyCode: string =
    spendingData?.baseCurrency ?? preferences?.currency_format ?? DEFAULT_CURRENCY;
  const spentByCategory = new Map<string, number>(
    (Array.isArray(spendingData?.categories)
      ? (spendingData.categories as Array<{ category_id: string; total: number }>)
      : []
    ).map((c) => [c.category_id, c.total])
  );
  // Until budgets load, show no budget line: a "Set a budget" link over an unseen
  // existing limit would invite a silent overwrite.
  const budgetsReady = budgetsData !== undefined;

  // Defensive: the `/api/categories` SWR key is shared and was historically
  // cached in two shapes (bare array vs `{ data }`). Tolerate both so a stale
  // localStorage cache can't blank the page (see FilterBreadcrumbs fetcher note).
  const categories: Category[] = Array.isArray(data) ? data : (data?.data ?? []);

  // Story 13.5 follow-up: share / un-share any of the user's own categories (incl. default).
  const handleToggleShare = async (category: Category) => {
    const next = !category.household_id;
    try {
      const response = await fetch(`/api/categories/${category.id}/share`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shared: next }),
      });
      if (!response.ok) throw new Error('share failed');
      await mutate();
      toast({
        title: next
          ? t('sharedToHousehold', { name: shownName(category) })
          : t('unsharedFromHousehold', { name: shownName(category) }),
        status: 'success',
        duration: 2500,
        isClosable: true,
      });
    } catch {
      toast({ title: t('shareFailed'), status: 'error', duration: 3500, isClosable: true });
    }
  };

  // Filter categories by type
  const filteredCategories = sortByCategoryName(
    selectedType === 'all' ? categories : categories.filter((cat) => cat.type === selectedType),
    locale
  );

  const handleCategoryCreated = (newCategory: Category) => {
    // Optimistic UI update
    mutate(
      {
        data: [...categories, newCategory],
        count: categories.length + 1,
      },
      false
    );

    toast({
      title: t('createdSuccess', { name: shownName(newCategory) }),
      status: 'success',
      duration: 3000,
      isClosable: true,
    });

    onClose();
  };

  const handleCategoryUpdated = (updatedCategory: Category) => {
    // Optimistic UI update
    mutate(
      {
        data: categories.map((cat) => (cat.id === updatedCategory.id ? updatedCategory : cat)),
        count: categories.length,
      },
      false
    );

    toast({
      title: t('updatedSuccess', { name: shownName(updatedCategory) }),
      status: 'success',
      duration: 3000,
      isClosable: true,
    });

    setSelectedCategory(null);
    onClose();
  };

  const handleEditClick = (category: Category) => {
    setSelectedCategory(category);
    onOpen();
  };

  const handleDeleteClick = (category: Category) => {
    setCategoryToDelete(category);
    setReassignCount(null);
    setReassignTarget('');
    onDeleteOpen();
  };

  const handleDeleteConfirm = async () => {
    if (!categoryToDelete) return;

    setIsDeleting(true);

    try {
      const response = await fetch(`/api/categories/${categoryToDelete.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        // Once a target has been chosen, send it; the first attempt sends none.
        body: JSON.stringify(reassignTarget ? { reassignTo: reassignTarget } : {}),
      });

      // 409 = the category is in use; switch the dialog to reassign mode.
      if (response.status === 409) {
        const result = ((await readResponseJson(response)) ?? {}) as {
          sharedInUse?: boolean;
          otherMemberTransactionCount?: number;
          requiresReassign?: boolean;
          transactionCount?: number;
        };

        // DW-5 #3: a shared category still labelling other members' spending is
        // refused outright. Reassigning on their behalf would rewrite someone
        // else's history, so there is nothing for the user to resolve here —
        // say why rather than offering a reassign picker that cannot help.
        if (result.sharedInUse) {
          setIsDeleting(false);
          setCategoryToDelete(null);
          toast({
            title: t('deleteSharedInUse', {
              count: result.otherMemberTransactionCount ?? 0,
            }),
            status: 'info',
            duration: 6000,
            isClosable: true,
          });
          return;
        }

        if (result.requiresReassign) {
          setReassignCount(result.transactionCount ?? 0);
          setIsDeleting(false);
          return;
        }
      }

      if (!response.ok) {
        throw await apiErrorFrom(response);
      }

      // Optimistic list update; refresh spend + budgets since reassigning moved
      // transactions to the target and the deleted category's budget cascaded away.
      mutate(
        {
          data: categories.filter((cat) => cat.id !== categoryToDelete.id),
          count: categories.length - 1,
        },
        false
      );
      mutateSpending();
      mutateBudgets();

      toast({
        title: t('deletedSuccessNamed', { name: shownName(categoryToDelete) }),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });

      setCategoryToDelete(null);
      setReassignCount(null);
      setReassignTarget('');
      onDeleteClose();
    } catch (error) {
      console.error('Delete category error:', error);
      toast({
        title: tToast('error'),
        description: errorText(error, t('failedToDelete')),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleModalClose = () => {
    setSelectedCategory(null);
    onClose();
  };

  return (
    <AppLayout>
      <Container maxW="container.xl" px={{ base: 0, md: 4 }} py={{ base: 0, md: 8 }}>
        <VStack align="stretch" spacing={4} sx={{ ...PAGE_CONTAINER, ...WRAPPING_BUTTONS }}>
          {/* Header */}
          <Box>
            {/* useSearchParams needs a boundary to build. */}
            <Suspense fallback={<WayBack from={null} />}>
              <WayBackFromAddress />
            </Suspense>
            {/* On a phone the button is an icon with that name, so the title stays on one line. */}
            <Flex justify="space-between" align="center" gap={3} flexWrap="wrap">
              <Heading
                as="h1"
                fontSize={{ base: 'xl', sm: '2xl', md: '3xl' }}
                color="fg"
                fontFamily="heading"
                letterSpacing="tight"
                // The button goes under it only when its longest word leaves no room (large text).
                flex="1 1 min-content"
                minW={0}
              >
                {t('manageCategories')}
              </Heading>
              <IconButton
                display={{ base: 'inline-flex', sm: 'none' }}
                aria-label={t('addCategory')}
                icon={<AddIcon />}
                onClick={onOpen}
                flexShrink={0}
              />
              <Button
                display={{ base: 'none', sm: 'inline-flex' }}
                leftIcon={<AddIcon />}
                onClick={onOpen}
                flexShrink={0}
              >
                {t('addCategory')}
              </Button>
            </Flex>
          </Box>

          {/* Filter Tabs */}
          <Tabs
            variant="soft-rounded"
            colorScheme="brand"
            isLazy
            onChange={(index) => setSelectedType(TYPES[index] ?? 'all')}
          >
            <TabList flexWrap="wrap">
              <Tab px={{ base: 3, sm: 4 }}>{t('allCategories')}</Tab>
              <Tab px={{ base: 3, sm: 4 }}>{t('expense')}</Tab>
              <Tab px={{ base: 3, sm: 4 }}>{t('income')}</Tab>
            </TabList>
            <TabPanels>
              {TYPES.map((type) => (
                <TabPanel key={type} px={0} pb={0}>
                  <CategoryList
                    categories={filteredCategories}
                    isLoading={isLoading}
                    error={error}
                    onEdit={handleEditClick}
                    onDelete={handleDeleteClick}
                    canShare={canShare}
                    onToggleShare={handleToggleShare}
                    budgetByCategory={budgetByCategory}
                    spentByCategory={spentByCategory}
                    budgetsReady={budgetsReady}
                    currencyCode={currencyCode}
                  />
                </TabPanel>
              ))}
            </TabPanels>
          </Tabs>
          {/* T10: the spent amounts on the cards leave these out */}
          {!!spendingData?.pendingCount && (
            <Text fontSize="xs" color="fg.muted" mt={3} data-testid="spent-pending-note">
              {tCommon('notYetConverted', { count: spendingData.pendingCount })}
            </Text>
          )}

          {/* Category Modal */}
          <CategoryModal
            isOpen={isOpen}
            onClose={handleModalClose}
            onSuccess={selectedCategory ? handleCategoryUpdated : handleCategoryCreated}
            editMode={!!selectedCategory}
            category={selectedCategory}
          />

          {/* Delete Confirmation Modal */}
          {categoryToDelete && (
            <DeleteConfirmationModal
              isOpen={isDeleteOpen}
              onClose={onDeleteClose}
              onConfirm={handleDeleteConfirm}
              category={categoryToDelete}
              isDeleting={isDeleting}
              reassignCount={reassignCount}
              reassignTarget={reassignTarget}
              onSelectTarget={setReassignTarget}
              // Same-type categories the transactions can move to (never the one being deleted).
              reassignOptions={categories.filter(
                (c) => c.type === categoryToDelete.type && c.id !== categoryToDelete.id
              )}
            />
          )}
        </VStack>
      </Container>
    </AppLayout>
  );
}

interface CategoryListProps {
  categories: Category[];
  isLoading: boolean;
  error: unknown;
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
  canShare: boolean;
  onToggleShare: (category: Category) => void;
  budgetByCategory: Map<string, BudgetSummary>;
  spentByCategory: Map<string, number>;
  budgetsReady: boolean;
  currencyCode: string;
}

function CategoryList({
  categories,
  isLoading,
  error,
  onEdit,
  onDelete,
  canShare,
  onToggleShare,
  budgetByCategory,
  spentByCategory,
  budgetsReady,
  currencyCode,
}: CategoryListProps) {
  const t = useTranslations('categories');

  if (isLoading) {
    return (
      <Box textAlign="center" py={10}>
        <LocalizedSpinner size="lg" color="accent" />
        <Text mt={4} color="fg.muted">
          {t('loading')}
        </Text>
      </Box>
    );
  }

  if (error) {
    return (
      <Box textAlign="center" py={10}>
        <Text color="expense" fontWeight="medium">
          {t('failedToLoad')}
        </Text>
      </Box>
    );
  }

  if (categories.length === 0) {
    return (
      <Box mt={4}>
        <EmptyState icon="🏷️" title={t('noCategories')} />
      </Box>
    );
  }

  // As many columns as fit, in rem: with enlarged text fewer. `min(100%, …)`, so the only column
  // is never wider than the screen.
  return (
    <Grid as="ul" templateColumns="repeat(auto-fill, minmax(min(100%, 19rem), 1fr))" gap={3} mt={2}>
      {categories.map((category) => (
        <CategoryCard
          key={category.id}
          category={category}
          among={categories}
          onEdit={onEdit}
          onDelete={onDelete}
          canShare={canShare}
          onToggleShare={onToggleShare}
          budget={budgetByCategory.get(category.id) ?? null}
          spent={spentByCategory.get(category.id)}
          budgetsReady={budgetsReady}
          currencyCode={currencyCode}
        />
      ))}
    </Grid>
  );
}

interface DeleteConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  category: Category;
  isDeleting: boolean;
  /** Non-null once the server reports the category is in use — switches to reassign mode. */
  reassignCount: number | null;
  reassignTarget: string;
  onSelectTarget: (id: string) => void;
  /** Same-type categories the transactions can be moved to. */
  reassignOptions: Category[];
}

function DeleteConfirmationModal({
  isOpen,
  onClose,
  onConfirm,
  category,
  isDeleting,
  reassignCount,
  reassignTarget,
  onSelectTarget,
  reassignOptions,
}: DeleteConfirmationModalProps) {
  const t = useTranslations('categories');
  const tCommon = useTranslations('common');
  const locale = useAppLocale();
  const shownName = useCategoryName();
  const among = [category, ...reassignOptions];
  const cancelRef = React.useRef<HTMLButtonElement>(null);

  const inUse = reassignCount !== null;
  const noTarget = inUse && reassignOptions.length === 0;
  // In reassign mode the delete can only proceed once a target is chosen.
  const confirmDisabled = inUse && (noTarget || !reassignTarget);

  return (
    <AlertDialog isOpen={isOpen} leastDestructiveRef={cancelRef} onClose={onClose} isCentered>
      <AlertDialogOverlay>
        <AlertDialogContent>
          <AlertDialogHeader fontSize="lg" fontWeight="bold">
            {t('deleteConfirmTitle')}
          </AlertDialogHeader>

          <AlertDialogBody>
            {!inUse && (
              <>
                {t('deleteConfirmMessage', { name: shownName(category, among) })}
                <br />
                <br />
                {t('deleteConfirmWarning')}
              </>
            )}

            {inUse && noTarget && <Text>{t('reassignNoTarget', { count: reassignCount })}</Text>}

            {inUse && !noTarget && (
              <>
                <Text mb={3}>
                  {t('reassignPrompt', {
                    name: shownName(category, among),
                    count: reassignCount,
                  })}
                </Text>
                <Select
                  placeholder={t('reassignPlaceholder')}
                  value={reassignTarget}
                  onChange={(e) => onSelectTarget(e.target.value)}
                  aria-label={t('reassignPlaceholder')}
                >
                  {sortByCategoryName(reassignOptions, locale).map((c) => (
                    <option key={c.id} value={c.id}>
                      {shownName(c, among)}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </AlertDialogBody>

          <AlertDialogFooter>
            <Button ref={cancelRef} onClick={onClose} isDisabled={isDeleting}>
              {tCommon('cancel')}
            </Button>
            {!noTarget && (
              <Button
                colorScheme="red"
                onClick={onConfirm}
                ml={3}
                isLoading={isDeleting}
                spinner={<LocalizedSpinner />}
                loadingText={t('deleting')}
                isDisabled={confirmDisabled}
              >
                {inUse ? t('moveAndDelete') : t('deleteAnyway')}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialogOverlay>
    </AlertDialog>
  );
}
