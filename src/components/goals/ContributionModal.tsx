'use client';

/**
 * ContributionModal Component
 * Story 11.5: Savings Goals
 *
 * Modal for adding a manual contribution to a savings goal.
 * Uses react-hook-form + zodResolver.
 */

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
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { Goal } from '@/types/database.types';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { ApiError, apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

// ============================================================================
// Validation schema
// ============================================================================

// Built with the form's translator, so every message comes from messages/{en,bg}.json.
const buildContributionSchema = (t: (key: string) => string) =>
  z.object({
    amount: z.number({ error: t('amountRequired') }).positive(t('amountPositive')),
    note: z.string().optional().nullable(),
  });

type ContributionFormValues = z.infer<ReturnType<typeof buildContributionSchema>>;

// ============================================================================
// Component
// ============================================================================

interface ContributionModalProps {
  isOpen: boolean;
  onClose: () => void;
  goalId: string;
  goalName: string;
  /** The goal's currency (fixed at creation) and the one the person pays in. */
  goalCurrency: string;
  contributorCurrency: string;
  onSuccess: (updatedGoal: Goal) => void;
}

export function ContributionModal({
  isOpen,
  onClose,
  goalId,
  goalName,
  goalCurrency,
  contributorCurrency,
  onSuccess,
}: ContributionModalProps) {
  const t = useTranslations('goals');
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const toast = useToast();
  const errorText = useErrorText();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContributionFormValues>({
    resolver: zodResolver(buildContributionSchema(tValidation)),
    defaultValues: { amount: undefined, note: null },
  });

  async function onSubmit(values: ContributionFormValues) {
    try {
      const response = await fetch(`/api/goals/${goalId}/contribute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: values.amount, note: values.note ?? null }),
      });

      if (!response.ok) {
        throw await apiErrorFrom(response);
      }

      const updatedGoal = (await response.json()) as Goal;
      toast({
        title: t('contributeSuccess'),
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
      reset();
      onSuccess(updatedGoal);
    } catch (err) {
      toast({
        // No ECB rate today into the goal's currency: refused, nothing saved (T6).
        title:
          err instanceof ApiError && err.code === 'CONTRIBUTION_RATE_UNAVAILABLE'
            ? t('contributionRateUnavailable', {
                fromCurrency: contributorCurrency,
                toCurrency: goalCurrency,
              })
            : errorText(err),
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
        <ModalHeader>{t('contributionTitle')}</ModalHeader>
        <ModalCloseButton aria-label={tCommon('close')} />
        <form onSubmit={handleSubmit(onSubmit)}>
          <ModalBody>
            <Text fontSize="sm" color="fg.muted" mb={4}>
              {goalName}
            </Text>
            <VStack spacing={4}>
              <FormControl isInvalid={!!errors.amount}>
                <FormLabel>{t('contributionAmount')}</FormLabel>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  {...register('amount', { valueAsNumber: true })}
                />
                <FormErrorMessage>{errors.amount?.message}</FormErrorMessage>
              </FormControl>

              <FormControl isInvalid={!!errors.note}>
                <FormLabel>{t('contributionNote')}</FormLabel>
                <Input placeholder={t('contributionNotePlaceholder')} {...register('note')} />
                <FormErrorMessage>{errors.note?.message}</FormErrorMessage>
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
              {t('add')}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
