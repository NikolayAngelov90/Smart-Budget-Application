'use client';

/**
 * Category Modal Component
 * Story 4.2: Create Custom Categories
 * Story 4.3: Edit and Delete Custom Categories
 *
 * Modal for creating and editing custom categories with:
 * - Name input (max 100 characters)
 * - Type selector (Income/Expense) - read-only in edit mode
 * - Color picker (12 predefined theme colors)
 * - Form validation via React Hook Form + Zod
 * - Optimistic UI updates
 * - Error handling for duplicates and network issues
 * - Full keyboard accessibility
 * - Mobile responsive (full-screen on small devices)
 * - Edit mode: pre-fills form with existing category data
 */

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Button,
  FormControl,
  FormLabel,
  FormErrorMessage,
  Input,
  VStack,
  HStack,
  Box,
  Text,
  Grid,
  Checkbox,
  Select,
  useToast,
} from '@chakra-ui/react';
import { useState } from 'react';
import { PRESET_COLORS } from '@/lib/categories/presetColors';
import { useTranslations } from 'next-intl';
import { nameSchema } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import type { Category } from '@/types/category.types';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFromBody } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useAppLocale } from '@/i18n/useAppLocale';
import { categoryName } from '@/lib/categories/categoryName';

// Validation schema (used for both create and edit). The name follows the
// shared rule - any script, normalised - and its error is a problem code that
// is shown translated (spec-cyrillic-names).
const buildCategorySchema = (t: (key: string) => string) =>
  z.object({
    name: nameSchema('category'),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, t('invalidColorFormat')),
    type: z.enum(['income', 'expense']),
  });

type FormData = z.infer<ReturnType<typeof buildCategorySchema>>;

// The first of the 12 preset colours (presetColors.ts).
const DEFAULT_COLOR = PRESET_COLORS[0]?.value ?? '#4299e1';

interface CategoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (category: Category) => void;
  editMode?: boolean;
  category?: Category | null;
}

export function CategoryModal({
  isOpen,
  onClose,
  onSuccess,
  editMode = false,
  category = null,
}: CategoryModalProps) {
  const [selectedColor, setSelectedColor] = useState<string>(DEFAULT_COLOR);
  // A stored colour may differ in case from the preset (#4299E1 is #4299e1).
  const isSelected = (value: string) => selectedColor.toLowerCase() === value.toLowerCase();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [shared, setShared] = useState(false); // Story 13.5: create as a shared household category
  const [visibilityLevel, setVisibilityLevel] = useState<'shared' | 'category_only' | 'private'>(
    'shared'
  ); // Story 13.4
  const { household } = useHousehold();
  const toast = useToast();
  const errorText = useErrorText();
  const t = useTranslations('categories');
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const tTransactions = useTranslations('transactions');
  const nameMessage = useNameMessage();
  const locale = useAppLocale();

  const {
    register,
    handleSubmit,
    formState: { errors, isValid },
    reset,
    setValue,
    watch,
  } = useForm<FormData>({
    resolver: zodResolver(buildCategorySchema(tValidation)),
    mode: 'onChange',
    defaultValues: {
      type: 'expense',
      color: DEFAULT_COLOR,
    },
  });

  const selectedType = watch('type');

  // Pre-fill form when in edit mode
  useEffect(() => {
    if (editMode && category && isOpen) {
      setValue('name', categoryName(category, locale));
      setValue('color', category.color);
      setValue('type', category.type);
      setSelectedColor(category.color);
      setVisibilityLevel(category.visibility_level ?? 'shared');
    } else if (!editMode && isOpen) {
      // Reset to defaults when opening in create mode
      reset();
      setSelectedColor(DEFAULT_COLOR);
      setShared(false);
    }
  }, [editMode, category, isOpen, setValue, reset, locale]);

  const handleColorSelect = (color: string) => {
    setSelectedColor(color);
    setValue('color', color, { shouldValidate: true });
  };

  const onSubmit = async (data: FormData) => {
    setIsSubmitting(true);
    setApiError(null);

    try {
      const url = editMode && category ? `/api/categories/${category.id}` : '/api/categories';
      const method = editMode ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          color: data.color,
          ...(editMode && category
            ? {
                // Only what changed: the server checks the right to rename (an
                // admin) and to change visibility (the owner) whenever the field
                // is present, so sending both unchanged refused an admin's rename
                // and a member's new colour.
                // The form holds the name as it is shown. Left alone, it is not a
                // rename: "Спестявания" must not replace the stored "Savings".
                ...(data.name !== categoryName(category, locale) && { name: data.name }),
                ...(category.household_id && // Story 13.4: visibility on shared categories
                  visibilityLevel !== (category.visibility_level ?? 'shared') && {
                    visibility_level: visibilityLevel,
                  }),
              }
            : { name: data.name, type: data.type, shared }), // Type + shared only in create mode
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        // The code says which refusal it was: a 403 is a built-in category, a
        // non-admin rename, or someone else's visibility, not always the first.
        setApiError(errorText(apiErrorFromBody(response.status, result)));
        setIsSubmitting(false);
        return;
      }

      // Success
      if (onSuccess) {
        onSuccess(result.data);
      }

      // Reset form and close modal
      reset();
      setSelectedColor(DEFAULT_COLOR);
      setShared(false);
      setApiError(null);
      onClose();
    } catch (error) {
      console.error(`Category ${editMode ? 'update' : 'creation'} error:`, error);
      setApiError(tCommon('networkTryAgain'));
      toast({
        title: t('networkError'),
        description: editMode ? t('updateFailedConnection') : t('createFailedConnection'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    reset();
    setSelectedColor(DEFAULT_COLOR);
    setShared(false);
    setApiError(null);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size={{ base: 'full', md: 'md' }}
      motionPreset="slideInBottom"
    >
      <ModalOverlay />
      {/* hp-11. `viewportFit: 'cover'` (layout.tsx) puts the content box at the
          PHYSICAL top of the display, so at `base: 'full'` this drew its title
          under the Dynamic Island and put a bare ModalCloseButton — default
          `top: 2`, i.e. 8px — inside the band where a downward swipe opens
          Control Centre. Same defect hp-9 fixed on InsightDetailModal; pattern
          copied from there, not reinvented.

          Both height tiers live inside `sx` deliberately: `maxH={{ md: … }}`
          emits a `@media` rule and an unscoped `@supports` in `sx` emits another
          at equal specificity, and Emotion places `sx` last — so an unscoped
          block wins at every width and the desktop dialog loses its cap. */}
      <ModalContent
        sx={{
          maxHeight: '100vh',
          '@supports (height: 100dvh)': { maxHeight: '100dvh' },
          '@media screen and (min-width: 48em)': {
            maxHeight: '90vh',
            '@supports (height: 100dvh)': { maxHeight: '90dvh' },
          },
        }}
        m={{ base: 0, md: 4 }}
        pt={{ base: 'env(safe-area-inset-top)', md: 0 }}
        pb={{ base: 'env(safe-area-inset-bottom)', md: 0 }}
      >
        {/* Reserve the absolutely-positioned close button's column so a long
            category name cannot run underneath it. */}
        <ModalHeader pr={{ base: '4rem', md: 6 }}>
          {editMode ? t('editCategory') : t('addCategory')}
        </ModalHeader>
        <ModalCloseButton
          aria-label={tCommon('close')}
          minW="44px"
          minH="44px"
          top={{ base: 'calc(env(safe-area-inset-top) + 0.5rem)', md: 2 }}
        />

        <form onSubmit={handleSubmit(onSubmit)}>
          <ModalBody>
            <VStack spacing={5}>
              {/* Category Name */}
              <FormControl isInvalid={!!errors.name}>
                <FormLabel>{t('categoryName')}</FormLabel>
                <HStack>
                  <Box
                    w={6}
                    h={6}
                    borderRadius="full"
                    bg={selectedColor}
                    flexShrink={0}
                    // A plain div may not carry a name (axe aria-prohibited-attr): an image may.
                    role="img"
                    aria-label={t('selectedColorPreview')}
                  />
                  <Input
                    {...register('name')}
                    placeholder={t('categoryNamePlaceholder')}
                    autoFocus
                  />
                </HStack>
                <FormErrorMessage>{nameMessage(errors.name?.message, 'category')}</FormErrorMessage>
              </FormControl>

              {/* Type Selector */}
              <FormControl isInvalid={!!errors.type}>
                <FormLabel>{tTransactions('type')}</FormLabel>
                <HStack spacing={3}>
                  <Button
                    flex={1}
                    variant={selectedType === 'expense' ? 'solid' : 'outline'}
                    colorScheme={selectedType === 'expense' ? 'red' : 'gray'}
                    onClick={() => setValue('type', 'expense', { shouldValidate: true })}
                    type="button"
                    isDisabled={editMode}
                    cursor={editMode ? 'not-allowed' : 'pointer'}
                  >
                    {tTransactions('expense')}
                  </Button>
                  <Button
                    flex={1}
                    variant={selectedType === 'income' ? 'solid' : 'outline'}
                    colorScheme={selectedType === 'income' ? 'green' : 'gray'}
                    onClick={() => setValue('type', 'income', { shouldValidate: true })}
                    type="button"
                    isDisabled={editMode}
                    cursor={editMode ? 'not-allowed' : 'pointer'}
                  >
                    {tTransactions('income')}
                  </Button>
                </HStack>
                {editMode && (
                  <Text fontSize="xs" color="fg.subtle" mt={1}>
                    {t('typeLocked')}
                  </Text>
                )}
                <FormErrorMessage>{errors.type?.message}</FormErrorMessage>
              </FormControl>

              {/* Story 13.5: Shared with household (create mode, members only) */}
              {!editMode && household && (
                <FormControl>
                  <Checkbox isChecked={shared} onChange={(e) => setShared(e.target.checked)}>
                    {t('sharedWithHousehold')}
                  </Checkbox>
                  <Text fontSize="xs" color="fg.subtle" mt={1}>
                    {t('sharedHint')}
                  </Text>
                </FormControl>
              )}

              {/* Story 13.4: per-category visibility (edit mode, shared categories) */}
              {editMode && category?.household_id && (
                <FormControl>
                  <FormLabel>{t('visibilityLabel')}</FormLabel>
                  <Select
                    value={visibilityLevel}
                    onChange={(e) =>
                      setVisibilityLevel(e.target.value as 'shared' | 'category_only' | 'private')
                    }
                  >
                    <option value="shared">{t('visibilityShared')}</option>
                    <option value="category_only">{t('visibilityCategoryOnly')}</option>
                    <option value="private">{t('visibilityPrivate')}</option>
                  </Select>
                  <Text fontSize="xs" color="fg.subtle" mt={1}>
                    {t('visibilityHint')}
                  </Text>
                </FormControl>
              )}

              {/* Color Picker */}
              <FormControl isInvalid={!!errors.color}>
                <FormLabel>{t('color')}</FormLabel>
                {/* 44 px swatches that wrap on a narrow phone instead of overflowing. */}
                <Grid
                  templateColumns="repeat(auto-fill, 44px)"
                  justifyContent="space-between"
                  gap={2}
                >
                  {PRESET_COLORS.map((color) => (
                    <Box
                      key={color.value}
                      // 44 px: the touch-target minimum (17-2); six fit the modal on a phone.
                      w="44px"
                      h="44px"
                      borderRadius="md"
                      bg={color.value}
                      cursor="pointer"
                      border="3px solid"
                      borderColor={isSelected(color.value) ? 'accent' : 'transparent'}
                      transition="all 0.2s"
                      _hover={{
                        transform: 'scale(1.1)',
                        borderColor: isSelected(color.value) ? 'accent' : 'border.strong',
                      }}
                      onClick={() => handleColorSelect(color.value)}
                      aria-label={t('selectColor', { color: t(color.key) })}
                      aria-pressed={isSelected(color.value)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleColorSelect(color.value);
                        }
                      }}
                    />
                  ))}
                </Grid>
                <FormErrorMessage>{errors.color?.message}</FormErrorMessage>
              </FormControl>

              {/* API Error Display */}
              {apiError && (
                <Box
                  w="full"
                  p={3}
                  bg="danger.subtle"
                  border="1px"
                  borderColor="danger.fg"
                  borderRadius="md"
                >
                  <Text color="danger.fg" fontSize="sm">
                    {apiError}
                  </Text>
                </Box>
              )}
            </VStack>
          </ModalBody>

          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={handleClose} isDisabled={isSubmitting}>
              {tCommon('cancel')}
            </Button>
            <Button
              colorScheme="brand"
              type="submit"
              isLoading={isSubmitting}
              spinner={<LocalizedSpinner />}
              isDisabled={!isValid || isSubmitting}
            >
              {tCommon('save')}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
