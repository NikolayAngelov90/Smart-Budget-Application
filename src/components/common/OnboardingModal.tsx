/**
 * Onboarding Modal Component
 * Story 11.1: Streamlined Onboarding Flow (Phase 2 Redesign)
 *
 * Single-step personalization for new users:
 * - Display name (pre-filled from OAuth if available)
 * - Optional currency preference (default: EUR)
 * - Skip or complete in under 30 seconds
 */

'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  Text,
  VStack,
  FormControl,
  FormLabel,
  FormErrorMessage,
  Input,
  Select,
  Heading,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { checkName, optionalNameSchema } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { getEnabledCurrencies, DEFAULT_CURRENCY } from '@/lib/config/currencies';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';

// Only what the picker offers may be submitted.
const supportedCodes = getEnabledCurrencies().map((c) => c.code) as [string, ...string[]];

const onboardingSchema = z.object({
  // Optional; when given, the shared name rule applies (spec-cyrillic-names).
  displayName: optionalNameSchema('displayName'),
  currencyFormat: z.enum(supportedCodes),
});

type OnboardingFormData = z.infer<typeof onboardingSchema>;

interface OnboardingModalProps {
  isOpen: boolean;
  onComplete: (data: { displayName?: string; currencyFormat: string }) => void;
  onSkip: () => void;
  defaultDisplayName?: string;
}

export function OnboardingModal({
  isOpen,
  onComplete,
  onSkip,
  defaultDisplayName = '',
}: OnboardingModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const t = useTranslations('onboarding');
  const nameMessage = useNameMessage();
  const tCommon = useTranslations('common');
  const enabledCurrencies = getEnabledCurrencies();
  // The pre-filled name (from the sign-in provider) is shown normalised, and
  // only if the shared rule accepts it: a field the person did not type must
  // not open with an error. Left empty, the stored name is not changed.
  const prefill = checkName(defaultDisplayName, 'displayName');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OnboardingFormData>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      displayName: prefill.ok ? prefill.name : '',
      currencyFormat: DEFAULT_CURRENCY,
    },
  });

  const onSubmit = async (data: OnboardingFormData) => {
    setIsSubmitting(true);
    try {
      onComplete({
        displayName: data.displayName || undefined,
        currencyFormat: data.currencyFormat,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onSkip}
      isCentered
      closeOnOverlayClick={false}
      size={{ base: 'full', md: 'md' }}
    >
      <ModalOverlay bg="blackAlpha.700" backdropFilter="blur(4px)" />
      {/* hp-11. THIS IS THE FIRST SCREEN A NEW USER SEES, and at `base: 'full'`
          with `viewportFit: 'cover'` it drew "Welcome" under the Dynamic Island
          and put its footer buttons in the home-indicator strip.

          The old `pt={8}` (32px) did not clear a 59px top inset and `pb={8}`
          (32px) did not clear a 34px bottom one, so both are now ADDED TO the
          inset rather than replaced by it — the padding was there for spacing,
          not for the notch, and dropping it would crowd the heading.

          Height tiers live inside `sx`: an unscoped `@supports` block outranks
          `maxH={{ md: … }}` at equal specificity because Emotion places `sx`
          last, which cost the desktop dialog its cap in hp-9. */}
      <ModalContent
        sx={{
          maxHeight: '100vh',
          '@supports (height: 100dvh)': { maxHeight: '100dvh' },
          '@media screen and (min-width: 48em)': {
            maxHeight: '90vh',
            '@supports (height: 100dvh)': { maxHeight: '90dvh' },
          },
        }}
        mx={{ base: 0, md: 4 }}
        my={{ base: 0, md: 4 }}
      >
        <ModalHeader pt={{ base: 'calc(env(safe-area-inset-top) + 2rem)', md: 8 }} pb={2}>
          <VStack spacing={2} align="stretch">
            <Heading as="h2" size="lg" textAlign="center" color="fg">
              {t('welcome')}
            </Heading>
            <Text fontSize="sm" color="fg.muted" textAlign="center">
              {t('personalizeDescription')}
            </Text>
          </VStack>
        </ModalHeader>

        <ModalBody py={6}>
          <form id="onboarding-form" onSubmit={handleSubmit(onSubmit)}>
            <VStack spacing={5} align="stretch">
              <FormControl isInvalid={!!errors.displayName}>
                <FormLabel htmlFor="displayName" fontSize="sm" fontWeight="medium">
                  {t('displayNameLabel')}
                </FormLabel>
                <Input
                  id="displayName"
                  placeholder={t('displayNamePlaceholder')}
                  size="lg"
                  {...register('displayName')}
                  aria-label={t('displayNameLabel')}
                  autoComplete="name"
                  autoFocus
                  _focus={{
                    borderColor: 'accent',
                    boxShadow: '0 0 0 1px var(--chakra-colors-accent)',
                  }}
                />
                {errors.displayName && (
                  <FormErrorMessage>
                    {nameMessage(errors.displayName.message, 'displayName')}
                  </FormErrorMessage>
                )}
              </FormControl>

              <FormControl>
                <FormLabel htmlFor="currencyFormat" fontSize="sm" fontWeight="medium">
                  {t('currencyLabel')}
                </FormLabel>
                <Select
                  id="currencyFormat"
                  size="lg"
                  {...register('currencyFormat')}
                  aria-label={t('currencyLabel')}
                  _focus={{
                    borderColor: 'accent',
                    boxShadow: '0 0 0 1px var(--chakra-colors-accent)',
                  }}
                >
                  {enabledCurrencies.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.symbol} {currency.name} ({currency.code})
                    </option>
                  ))}
                </Select>
              </FormControl>
            </VStack>
          </form>
        </ModalBody>

        {/* Added to the inset, not replacing it — see the ModalContent note. */}
        <ModalFooter
          justifyContent="space-between"
          pb={{ base: 'calc(env(safe-area-inset-bottom) + 2rem)', md: 8 }}
        >
          <Button
            variant="ghost"
            onClick={onSkip}
            color="fg.muted"
            _hover={{ bg: 'surface.sunken' }}
            aria-label={tCommon('skip')}
          >
            {tCommon('skip')}
          </Button>

          <Button
            type="submit"
            form="onboarding-form"
            bg="accent"
            color="fg.onAccent"
            _hover={{ bg: 'accent.emphasis' }}
            _active={{ bg: 'accent.emphasis' }}
            size="lg"
            minH="44px"
            px={8}
            isLoading={isSubmitting}
            spinner={<LocalizedSpinner />}
            loadingText={t('saving')}
            aria-label={t('getStarted')}
          >
            {t('getStarted')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
