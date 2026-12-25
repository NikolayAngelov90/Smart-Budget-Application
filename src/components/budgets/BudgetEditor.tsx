'use client';

/**
 * The budget editor — ADR-025; moved to /budgets in 17-5 (D1: "/budgets is THE place to set
 * budgets"). Two triggers share one form:
 *
 * - `BudgetEditor`: "Редактирай" on a budget that exists; change its monthly amount or remove it.
 * - `SetBudgetButton`: the page's primary action, „Задай бюджет“; choose one of your expense
 *   categories that has no budget yet, and its monthly amount.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Button,
  FormControl,
  FormErrorMessage,
  FormLabel,
  HStack,
  Input,
  Popover,
  PopoverArrow,
  PopoverBody,
  PopoverContent,
  PopoverTrigger,
  Select,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import { AddIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import type { BudgetSummary } from '@/types/database.types';
import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

/** A category the person may set a budget for, with the name as it is shown. */
export interface BudgetChoice {
  id: string;
  name: string;
}

/**
 * The amount typed, as a number, or null when it is not a valid budget.
 *
 * THIS FILE WAS THE ORIGINAL OF parseDecimalInput, and the reason it is now a function rather
 * than a comment: the reasoning was written down here and in WishlistSection, and the PRIMARY
 * amount input never received it. A comment does not travel. A pasted "1.234,56" is read as
 * 1234.56; at most 2 decimals; above 0 and at most 9 999 999 999.99.
 */
export function parseBudgetAmount(amount: string): number | null {
  const parsed = parseDecimalInput(amount);
  const decimals = amount.trim().split(/[.,]/).slice(1).pop();
  if (
    parsed === null ||
    (decimals !== undefined && decimals.length > 2) ||
    parsed <= 0 ||
    parsed > 9_999_999_999.99
  ) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

/** Save and remove, with the toasts; shared by both triggers. */
function useBudgetActions(onDone: () => void) {
  const t = useTranslations('budgets');
  const toast = useToast();
  const errorText = useErrorText();
  const [isSaving, setIsSaving] = useState(false);

  const save = async (categoryId: string, name: string, amount: number) => {
    setIsSaving(true);
    try {
      const response = await fetch('/api/budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: categoryId, limit_amount: amount }),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      toast({
        title: t('savedSuccess', { name }),
        status: 'success',
        duration: 2500,
        isClosable: true,
      });
      onDone();
    } catch (error) {
      toast({
        title: t('saveFailed'),
        description: errorText(error),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const clear = async (budgetId: string, name: string) => {
    setIsSaving(true);
    try {
      const response = await fetch(`/api/budgets/${budgetId}`, { method: 'DELETE' });
      // 404 = already removed elsewhere (other tab/device) — desired state holds
      if (!response.ok && response.status !== 404) {
        throw await apiErrorFrom(response);
      }
      toast({
        title: t('clearedSuccess', { name }),
        status: 'success',
        duration: 2500,
        isClosable: true,
      });
      onDone();
    } catch (error) {
      // The server's reason, as a failed save shows it.
      toast({
        title: t('clearFailed'),
        description: errorText(error),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return { save, clear, isSaving };
}

/** The amount field, with Enter to save. */
function AmountField({
  id,
  label,
  amount,
  error,
  onChange,
  onEnter,
}: {
  id: string;
  label: string;
  amount: string;
  error: string;
  onChange: (value: string) => void;
  onEnter: () => void;
}) {
  return (
    <FormControl isInvalid={!!error}>
      <FormLabel htmlFor={id} fontSize="sm" mb={1}>
        {label}
      </FormLabel>
      <Input
        id={id}
        size="sm"
        type="text"
        inputMode="decimal"
        placeholder="0.00"
        value={amount}
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      {error && <FormErrorMessage>{error}</FormErrorMessage>}
    </FormControl>
  );
}

interface BudgetEditorProps {
  /** The budget to change. */
  budget: BudgetSummary;
  /** The category's name as it is shown (the page passes it). */
  categoryName: string;
  /** Called after a successful save or removal, so the caller can revalidate. */
  onChanged: () => void;
}

/** „Редактирай“ on a budget that exists: change its amount, or remove it. */
export function BudgetEditor({ budget, categoryName, onChanged }: BudgetEditorProps) {
  const t = useTranslations('budgets');
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [amount, setAmount] = useState('');
  const [inputError, setInputError] = useState('');
  const { save, clear, isSaving } = useBudgetActions(() => {
    onClose();
    onChanged();
  });

  const openEditor = () => {
    setAmount(budget.limit_amount.toFixed(2));
    setInputError('');
    onOpen();
  };

  const handleSave = () => {
    if (isSaving) return; // Enter key has no isLoading guard — block double-submit
    const parsed = parseBudgetAmount(amount);
    if (parsed === null) {
      setInputError(t('invalidAmount'));
      return;
    }
    void save(budget.category_id, categoryName, parsed);
  };

  return (
    <Popover isOpen={isOpen} onClose={onClose} placement="bottom-end" isLazy>
      <PopoverTrigger>
        <Button size="xs" variant="ghost" onClick={openEditor} minH={{ base: '44px', md: '32px' }}>
          {t('edit')}
        </Button>
      </PopoverTrigger>
      <PopoverContent w="240px">
        <PopoverArrow />
        <PopoverBody>
          <AmountField
            id={`budget-amount-${budget.id}`}
            label={t('monthlyLimitFor', { name: categoryName })}
            amount={amount}
            error={inputError}
            onChange={(value) => {
              setAmount(value);
              setInputError('');
            }}
            onEnter={handleSave}
          />
          <HStack mt={3} justify="flex-end" spacing={2}>
            <Button
              size="xs"
              variant="ghost"
              colorScheme="red"
              onClick={() => {
                if (!isSaving) void clear(budget.id, categoryName);
              }}
              isDisabled={isSaving}
              minH={{ base: '44px', md: '32px' }}
            >
              {t('clear')}
            </Button>
            <Button
              size="xs"
              onClick={handleSave}
              isLoading={isSaving}
              spinner={<LocalizedSpinner />}
              minH={{ base: '44px', md: '32px' }}
            >
              {t('save')}
            </Button>
          </HStack>
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
}

interface SetBudgetButtonProps {
  /**
   * Your expense categories with no budget yet. Undefined while the categories or the budgets
   * are still loading: a list made before the budgets arrive would offer a category that
   * already has one, and saving would silently overwrite it.
   */
  choices: BudgetChoice[] | undefined;
  /** Open on arrival with this category chosen (`/budgets?set=<id>`). */
  openWith?: string | null;
  onChanged: () => void;
}

/** The primary action of /budgets: „Задай бюджет“. */
export function SetBudgetButton({ choices, openWith, onChanged }: SetBudgetButtonProps) {
  const t = useTranslations('budgets');
  const tRoot = useTranslations();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [inputError, setInputError] = useState('');
  const { save, isSaving } = useBudgetActions(() => {
    onClose();
    onChanged();
  });

  const open = (preselect: string) => {
    setCategoryId(preselect);
    setAmount('');
    setInputError('');
    onOpen();
  };

  // A link from a category card: open on that category once the list is known, and only if
  // the category is in it (one that already has a budget is in the list below the button).
  // Once per link: a save changes the list, and that must not open it again.
  const handledLink = useRef<string | null>(null);
  useEffect(() => {
    if (!openWith || !choices || handledLink.current === openWith) return;
    handledLink.current = openWith;
    if (!choices.some((c) => c.id === openWith)) return;
    setCategoryId(openWith);
    setAmount('');
    setInputError('');
    onOpen();
  }, [openWith, choices, onOpen]);

  const chosen = choices?.find((c) => c.id === categoryId);

  const handleSave = () => {
    if (isSaving || !chosen) return;
    const parsed = parseBudgetAmount(amount);
    if (parsed === null) {
      setInputError(t('invalidAmount'));
      return;
    }
    void save(chosen.id, chosen.name, parsed);
  };

  return (
    <Popover isOpen={isOpen} onClose={onClose} placement="bottom-end" isLazy>
      <PopoverTrigger>
        <Button
          leftIcon={<AddIcon boxSize={3} />}
          onClick={() => open('')}
          isDisabled={!choices || choices.length === 0}
          minH="44px"
        >
          {t('setBudget')}
        </Button>
      </PopoverTrigger>
      <PopoverContent w="280px">
        <PopoverArrow />
        <PopoverBody>
          <FormControl mb={3}>
            <FormLabel htmlFor="set-budget-category" fontSize="sm" mb={1}>
              {tRoot('transactions.category')}
            </FormLabel>
            <Select
              id="set-budget-category"
              size="sm"
              value={categoryId}
              placeholder={tRoot('transactions.selectCategory')}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setInputError('');
              }}
            >
              {(choices ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormControl>
          {chosen && (
            <AmountField
              id="set-budget-amount"
              label={t('monthlyLimitFor', { name: chosen.name })}
              amount={amount}
              error={inputError}
              onChange={(value) => {
                setAmount(value);
                setInputError('');
              }}
              onEnter={handleSave}
            />
          )}
          <HStack mt={3} justify="flex-end">
            <Button
              size="xs"
              onClick={handleSave}
              isDisabled={!chosen}
              isLoading={isSaving}
              spinner={<LocalizedSpinner />}
              minH={{ base: '44px', md: '32px' }}
            >
              {t('save')}
            </Button>
          </HStack>
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
}
