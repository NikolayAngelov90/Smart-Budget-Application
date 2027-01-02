'use client';

/**
 * A category on „Управление на категории“ (17-10): the colour, the name and the type; what was
 * spent this month, or its budget in one line; and everything that can be done with it in one menu.
 *
 * Budgets are set and changed on /budgets (D1, 17-5): the line is a link there.
 */

import {
  Box,
  Flex,
  IconButton,
  Link as ChakraLink,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Portal,
  Progress,
  Text,
  VisuallyHidden,
} from '@chakra-ui/react';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { BUDGET_STATUS_COLOR } from '@/lib/budgets/statusColor';
import { formatCurrency } from '@/lib/utils/currency';
import type { BudgetSummary } from '@/types/database.types';
import type { Category } from '@/types/category.types';

export interface CategoryCardProps {
  category: Category;
  /** The list it is shown in. */
  among: Category[];
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
  canShare: boolean;
  onToggleShare: (category: Category) => void;
  budget: BudgetSummary | null;
  spent?: number;
  budgetsReady: boolean;
  currencyCode: string;
}

/** From about 160 % text on a phone the name does not fit between the dot and the menu: it goes
 *  under them, and nothing in the card is cut off. (The page is a size container.) */
const STACKED = '@container page (max-width: 12.5rem)';

function DotsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="19" r="2" />
    </svg>
  );
}

export function CategoryCard({
  category,
  among,
  onEdit,
  onDelete,
  canShare,
  onToggleShare,
  budget,
  spent,
  budgetsReady,
  currencyCode,
}: CategoryCardProps) {
  const locale = useAppLocale();
  const t = useTranslations('categories');
  const tCommon = useTranslations('common');
  const name = useCategoryName()(category, among);
  const isShared = !!category.household_id;
  // You can share/un-share your OWN categories (predefined included) when in a household.
  const showShareToggle = canShare && category.isOwn !== false;
  const isOwnExpense = category.type === 'expense' && category.isOwn !== false;
  // ADR-025: budgets apply to your own expense categories, once budgets have loaded
  const canBudget = isOwnExpense && budgetsReady;
  const showBudget = canBudget && budget !== null;
  // Story 16.3: only when it is known. The endpoint omits categories with no spend, so
  // `undefined` is "loading / errored / nothing spent", and €0.00 there would be made up.
  const showSpent = isOwnExpense && !budget && spent !== undefined;

  return (
    <Box
      as="li"
      listStyleType="none"
      px={{ base: 3, sm: 4 }}
      py={2}
      borderWidth="1px"
      borderColor="border"
      borderRadius="xl"
      bg="surface"
      sx={{ [STACKED]: { px: 2 } }}
    >
      <Flex
        align="center"
        gap={3}
        minH="44px"
        sx={{ [STACKED]: { flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 0 } }}
      >
        <Box
          boxSize={3}
          borderRadius="full"
          bg={category.color}
          flexShrink={0}
          aria-hidden="true"
        />
        <Box flex={1} minW={0} sx={{ [STACKED]: { order: 1, flexBasis: '100%' } }}>
          <Text fontWeight={600} color="fg" lineHeight="short" overflowWrap="anywhere">
            {name}
          </Text>
          <Text fontSize="xs" color="fg.muted">
            {category.type === 'income' ? t('income') : t('expense')}
            {isShared && ` · ${t('sharedLabel')}`}
          </Text>
        </Box>
        {/* Share: any category of yours, the ready ones too. Edit and delete: not the ready ones. */}
        {(showShareToggle || !category.is_predefined) && (
          <Menu placement="bottom-end" isLazy>
            <MenuButton
              as={IconButton}
              // Each card's button has its own name; the category's is in „…“, as names are written.
              aria-label={`${t('menu')} „${name}“`}
              icon={<DotsIcon />}
              variant="ghost"
              color="fg.muted"
              mr={-2}
              flexShrink={0}
            />
            <Portal>
              {/* 14rem, as it is; with enlarged text no wider than the screen. */}
              <MenuList minW="min(14rem, calc(100vw - 2rem))" maxW="calc(100vw - 2rem)">
                {!category.is_predefined && (
                  <MenuItem onClick={() => onEdit(category)}>{tCommon('edit')}</MenuItem>
                )}
                {showShareToggle && (
                  <MenuItem onClick={() => onToggleShare(category)}>
                    {isShared ? t('stopSharing') : t('shareWithHousehold')}
                  </MenuItem>
                )}
                {!category.is_predefined && (
                  <MenuItem color="expense" onClick={() => onDelete(category)}>
                    {tCommon('delete')}
                  </MenuItem>
                )}
              </MenuList>
            </Portal>
          </Menu>
        )}
      </Flex>

      {showBudget && <CategoryBudgetLine name={name} budget={budget} currencyCode={currencyCode} />}
      {(showSpent || (canBudget && !budget)) && (
        <Flex justify="space-between" align="center" flexWrap="wrap" columnGap={3}>
          {showSpent && (
            <Text fontSize={{ base: 'xs', sm: 'sm' }} color="fg.muted">
              {t('spentThisMonth')}{' '}
              <Text as="span" className="tnum" fontWeight={600} color="fg" whiteSpace="nowrap">
                {formatCurrency(spent, locale, currencyCode)}
              </Text>
            </Text>
          )}
          {canBudget && !budget && <SetBudgetLink id={category.id} name={name} />}
        </Flex>
      )}
    </Box>
  );
}

function SetBudgetLink({ id, name }: { id: string; name: string }) {
  const t = useTranslations('budgets');
  return (
    <ChakraLink
      as={NextLink}
      href={`/budgets?set=${encodeURIComponent(id)}`}
      color="accent"
      fontSize="sm"
      fontWeight="medium"
      display="inline-flex"
      alignItems="center"
      minH="44px"
    >
      {t('setBudget')}
      {/* Each card's link has its own name (WCAG 2.4.4): a card is not a context a screen reader
          gives. */}
      <VisuallyHidden> „{name}“</VisuallyHidden>
    </ChakraLink>
  );
}

/** The budget in one line and its bar, a link to /budgets, where it is changed. */
function CategoryBudgetLine({
  name,
  budget,
  currencyCode,
}: {
  name: string;
  budget: BudgetSummary;
  currencyCode: string;
}) {
  const locale = useAppLocale();
  const t = useTranslations('budgets');
  const fmt = (amount: number) => formatCurrency(amount, locale, currencyCode);
  return (
    <ChakraLink
      as={NextLink}
      href="/budgets"
      display="flex"
      flexDirection="column"
      justifyContent="center"
      minH="44px"
      _hover={{ textDecoration: 'none' }}
    >
      {/* The name of the link starts with the usage sentence; the bar is that sentence drawn. */}
      <VisuallyHidden>{t('progressAriaLabel', { name, pct: budget.pct_used })}</VisuallyHidden>
      <Flex justify="space-between" flexWrap="wrap" columnGap={2} mb={1} fontSize="sm">
        <Text color="fg.muted" className="tnum">
          {t('spentOfLimit', { spent: fmt(budget.spent), limit: fmt(budget.limit_amount) })}
        </Text>
        {budget.status === 'over' && (
          <Text color="expense" className="tnum">
            {t('overBy', { amount: fmt(Math.abs(budget.remaining)) })}
          </Text>
        )}
      </Flex>
      <Progress
        aria-hidden
        value={Math.min(budget.pct_used, 100)}
        size="xs"
        borderRadius="full"
        colorScheme={BUDGET_STATUS_COLOR[budget.status]}
      />
    </ChakraLink>
  );
}
