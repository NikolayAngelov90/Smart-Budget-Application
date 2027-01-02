'use client';

/**
 * The form of „Добави желание“ (17-8): closed by default, opened from the button, like the goal's
 * and the category's. The fields, the checks and the request are those of the old always-open form
 * (Story 14.3). Mounted only while open: it starts empty, and only then asks for the categories.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Button,
  FormControl,
  FormErrorMessage,
  FormHelperText,
  FormLabel,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  chakra,
  useToast,
  VStack,
} from '@chakra-ui/react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { checkName } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { logger } from '@/lib/utils/logger';
import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { sortByCategoryName, type StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';
import { useAppLocale } from '@/i18n/useAppLocale';
import { NARROW_PAGE, PAGE_CONTAINER } from '@/lib/utils/largeText';
import { WRAPPING_BUTTONS } from '@/components/goals/GoalsFrame';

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

interface WishFormProps {
  isOpen: boolean;
  onClose: () => void;
  /** After a wish is saved. */
  onAdded: () => void;
}

export function WishForm({ isOpen, onClose, onAdded }: WishFormProps) {
  const t = useTranslations('goals');
  const tCommon = useTranslations('common');
  const firstField = useRef<HTMLInputElement>(null);
  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered initialFocusRef={firstField}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{t('addWish')}</ModalHeader>
        <ModalCloseButton aria-label={tCommon('close')} />
        <WishFields firstField={firstField} onClose={onClose} onAdded={onAdded} />
      </ModalContent>
    </Modal>
  );
}

function WishFields({
  firstField,
  onClose,
  onAdded,
}: Omit<WishFormProps, 'isOpen'> & { firstField: React.RefObject<HTMLInputElement> }) {
  const t = useTranslations('wishlist');
  const tGoals = useTranslations('goals');
  const locale = useAppLocale();
  const nameMessage = useNameMessage();
  const toast = useToast();
  const errorText = useErrorText();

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
        'WishForm',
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

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault();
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
      onAdded();
      onClose();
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

  return (
    <chakra.form onSubmit={handleAdd} noValidate sx={{ ...PAGE_CONTAINER, ...WRAPPING_BUTTONS }}>
      <ModalBody sx={{ [NARROW_PAGE]: { px: 3 } }}>
        <VStack spacing={4}>
          <FormControl isInvalid={!!nameError}>
            <FormLabel>{t('itemName')}</FormLabel>
            <Input
              ref={firstField}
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
            <FormLabel>{t('price')}</FormLabel>
            <Input
              inputMode="decimal"
              placeholder="0.00"
              value={price}
              onChange={(e) => {
                setPrice(e.target.value);
                setPriceError('');
              }}
            />
            {priceError && <FormErrorMessage>{priceError}</FormErrorMessage>}
          </FormControl>
          <FormControl>
            <FormLabel>{t('categoryOptional')}</FormLabel>
            <Select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              placeholder={t('noCategory')}
              sx={{ [NARROW_PAGE]: { paddingInlineStart: 2 } }}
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
        </VStack>
      </ModalBody>
      <ModalFooter gap={3} flexWrap="wrap">
        <Button variant="ghost" onClick={onClose} isDisabled={isSaving}>
          {tGoals('cancel')}
        </Button>
        <Button
          type="submit"
          colorScheme="brand"
          isLoading={isSaving}
          spinner={<LocalizedSpinner />}
        >
          {t('addItem')}
        </Button>
      </ModalFooter>
    </chakra.form>
  );
}
