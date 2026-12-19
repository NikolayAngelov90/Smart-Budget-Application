'use client';

/**
 * GoalForm Component
 * Story 11.5: Savings Goals
 *
 * Modal form for creating and editing savings goals.
 * Uses react-hook-form + zodResolver (same pattern as CategoryModal).
 */

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Button,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  useToast,
  VStack,
  FormHelperText,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { nameSchema } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import type { Goal } from '@/types/database.types';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

// ============================================================================
// Validation schema
// ============================================================================

// Built with the form's translator, so every message comes from
// messages/{en,bg}.json ("validation"). The name's is a problem code instead.
const buildGoalSchema = (t: (key: string) => string) =>
  z
    .object({
      name: nameSchema('goal'), // the shared rule: any script, normalised (spec-cyrillic-names)
      target_amount: z.number({ error: t('amountRequired') }).positive(t('amountPositive')),
      deadline: z.string().optional().nullable(),
    })
    .refine(
      (val) => {
        if (!val.deadline) return true;
        const d = new Date(val.deadline);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        d.setHours(0, 0, 0, 0);
        return d > today;
      },
      { message: t('deadlineFuture'), path: ['deadline'] }
    );

type GoalFormValues = z.infer<ReturnType<typeof buildGoalSchema>>;

// ============================================================================
// Component
// ============================================================================

interface GoalFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (goal: Goal) => void;
  /** Undefined = create mode; defined = edit mode */
  existingGoal?: Goal;
  /**
   * The goal's currency, shown read-only (T8/T9): the person's base currency for
   * a new goal (the database sets exactly that), the goal's own when editing.
   */
  currency: string;
}

export function GoalForm({ isOpen, onClose, onSuccess, existingGoal, currency }: GoalFormProps) {
  const t = useTranslations('goals');
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const nameMessage = useNameMessage();
  const toast = useToast();
  const errorText = useErrorText();
  const isEditMode = existingGoal !== undefined;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<GoalFormValues>({
    resolver: zodResolver(buildGoalSchema(tValidation)),
    defaultValues: {
      name: '',
      target_amount: undefined,
      deadline: null,
    },
  });

  // Pre-fill form in edit mode, or reset to empty when create modal re-opens.
  // isOpen in deps ensures stale values are cleared each time the modal opens.
  useEffect(() => {
    if (!isOpen) return;
    if (existingGoal) {
      reset({
        name: existingGoal.name,
        target_amount: existingGoal.target_amount,
        deadline: existingGoal.deadline ?? undefined,
      });
    } else {
      reset({ name: '', target_amount: undefined, deadline: null });
    }
  }, [isOpen, existingGoal, reset]);

  async function onSubmit(values: GoalFormValues) {
    try {
      const body = {
        name: values.name,
        target_amount: values.target_amount,
        deadline: values.deadline ?? null,
      };

      const url = isEditMode ? `/api/goals/${existingGoal.id}` : '/api/goals';
      const method = isEditMode ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw await apiErrorFrom(response);
      }

      const goal = (await response.json()) as Goal;
      toast({
        title: isEditMode ? t('updateSuccess') : t('createSuccess'),
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
      onSuccess(goal);
    } catch (err) {
      toast({
        title: errorText(err),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{isEditMode ? t('editGoal') : t('createGoal')}</ModalHeader>
        <ModalCloseButton aria-label={tCommon('close')} />
        <form onSubmit={handleSubmit(onSubmit)}>
          <ModalBody>
            <VStack spacing={4}>
              <FormControl isInvalid={!!errors.name}>
                <FormLabel>{t('name')}</FormLabel>
                <Input placeholder={t('namePlaceholder')} {...register('name')} />
                <FormErrorMessage>{nameMessage(errors.name?.message, 'goal')}</FormErrorMessage>
              </FormControl>

              <FormControl isInvalid={!!errors.target_amount}>
                <FormLabel>{t('targetAmount')}</FormLabel>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  {...register('target_amount', { valueAsNumber: true })}
                />
                <FormErrorMessage>{errors.target_amount?.message}</FormErrorMessage>
              </FormControl>

              {/* A goal has one currency, fixed at creation (Niki, 2026-12-17). */}
              <FormControl>
                <FormLabel htmlFor="goal-currency">{t('currencyLabel')}</FormLabel>
                <Text id="goal-currency" data-testid="goal-currency" fontWeight="medium">
                  {existingGoal ? existingGoal.currency : currency}
                </Text>
                <FormHelperText>{t('currencyHelp')}</FormHelperText>
              </FormControl>

              <FormControl isInvalid={!!errors.deadline}>
                <FormLabel>{t('deadlineOptional')}</FormLabel>
                <Input type="date" {...register('deadline')} />
                <FormErrorMessage>{errors.deadline?.message}</FormErrorMessage>
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter gap={3}>
            <Button variant="ghost" onClick={onClose} isDisabled={isSubmitting}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              colorScheme="brand"
              isLoading={isSubmitting}
              spinner={<LocalizedSpinner />}
            >
              {t('save')}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
