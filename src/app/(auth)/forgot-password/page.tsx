'use client';

/**
 * Forgot Password Page
 * Story 2.4: Password Reset Flow
 *
 * Implements password reset request with:
 * - Email input field with validation
 * - Supabase password reset email trigger
 * - Chakra UI styling (Trust Blue theme)
 * - Full accessibility (WCAG 2.1 Level A)
 * - Responsive design (mobile-first)
 */

import { useState } from 'react';
import Link from 'next/link';
import {
  Box,
  Button,
  Container,
  FormControl,
  FormLabel,
  FormErrorMessage,
  Heading,
  Input,
  Text,
  VStack,
  useToast,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { currentReturnPath, rememberReturnPath } from '@/lib/auth/routeAccess';
import { createClient } from '@/lib/supabase/client';

export default function ForgotPasswordPage() {
  const toast = useToast();
  const supabase = createClient();
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');

  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [errors, setErrors] = useState<{ email?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Clear previous errors
    setErrors({});

    // Email validation
    const newErrors: { email?: string } = {};
    if (!email) {
      newErrors.email = t('emailRequired');
    } else if (!/\S+@\S+\.\S+/.test(email)) {
      newErrors.email = t('emailInvalid');
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsLoading(true);

    try {
      // The reset ends on /login: it returns there with this path (review A6).
      rememberReturnPath(currentReturnPath(''));
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (error) {
        toast({
          title: t('requestFailedTitle'),
          description: tCommon('networkTryAgain'),
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
        setIsLoading(false);
        return;
      }

      // Success - always show success message for security
      // (Don't reveal if email exists in system)
      setEmailSent(true);
      toast({
        title: t('resetLinkSentTitle'),
        description: t('resetLinkSentBody'),
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
    } catch {
      toast({
        title: t('unexpectedErrorTitle'),
        description: tCommon('networkTryAgain'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Show success state after email is sent
  if (emailSent) {
    return (
      <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
        <VStack spacing={8} align="stretch">
          {/* Header */}
          <VStack spacing={2} textAlign="center">
            <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
              {t('checkEmailTitle')}
            </Heading>
            <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
              {t.rich('resetSentTo', { email, b: (chunks) => <strong>{chunks}</strong> })}
            </Text>
          </VStack>

          {/* Instructions */}
          <Box
            bg="surface"
            p={{ base: '6', md: '8' }}
            borderRadius="lg"
            boxShadow="lg"
            border="1px"
            borderColor="border"
          >
            <VStack spacing={4} align="stretch">
              <Text color="fg" fontSize="sm">
                {t('resetInstructions')}
              </Text>
              <Text color="fg.muted" fontSize="sm">
                {t.rich('resetNotReceived', {
                  retry: (chunks) => (
                    <Button
                      variant="link"
                      color="accent"
                      fontSize="sm"
                      fontWeight="600"
                      onClick={() => setEmailSent(false)}
                    >
                      {chunks}
                    </Button>
                  ),
                })}
              </Text>
            </VStack>
          </Box>

          {/* Back to Login Link */}
          <Text textAlign="center" fontSize="sm" color="fg.muted">
            {t('rememberPassword')}{' '}
            <Link
              href="/login"
              style={{
                color: 'var(--chakra-colors-accent)',
                fontWeight: '600',
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '44px',
                // 44 px wide too: a short word „Влезте“ renders 43 px with Linux fonts.
                minWidth: '44px',
                justifyContent: 'center',
              }}
            >
              {t('backToLogin')}
            </Link>
          </Text>
        </VStack>
      </Container>
    );
  }

  // Show password reset request form
  return (
    <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
      <VStack spacing={8} align="stretch">
        {/* Header */}
        <VStack spacing={2} textAlign="center">
          <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
            {t('forgotTitle')}
          </Heading>
          <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
            {t('forgotSubtitle')}
          </Text>
        </VStack>

        {/* Reset Form */}
        <Box
          as="form"
          onSubmit={handleSubmit}
          bg="surface"
          p={{ base: '6', md: '8' }}
          borderRadius="lg"
          boxShadow="lg"
          border="1px"
          borderColor="border"
        >
          <VStack spacing={5} align="stretch">
            {/* Email Field */}
            <FormControl isInvalid={!!errors.email} isRequired>
              <FormLabel htmlFor="email" fontSize="sm" fontWeight="medium">
                {t('emailLabel')}
              </FormLabel>
              <Input
                id="email"
                type="email"
                placeholder={t('emailPlaceholder')}
                size="lg"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-label={t('emailLabel')}
                aria-required="true"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? 'email-error' : undefined}
                autoComplete="email"
                _focus={{
                  borderColor: 'accent',
                  boxShadow: '0 0 0 1px var(--chakra-colors-accent)',
                }}
              />
              {errors.email && (
                <FormErrorMessage id="email-error" color="danger.fg" fontSize="sm">
                  {errors.email}
                </FormErrorMessage>
              )}
            </FormControl>

            {/* Submit Button */}
            <Button
              type="submit"
              size="lg"
              bg="accent"
              color="fg.onAccent"
              _hover={{ bg: 'accent.emphasis' }}
              _active={{ bg: 'accent.emphasis' }}
              _disabled={{ bg: 'border.strong', cursor: 'not-allowed' }}
              isLoading={isLoading}
              spinner={<LocalizedSpinner />}
              loadingText={t('sendingLink')}
              isDisabled={!email}
              minH="44px"
              w="full"
              fontWeight="semibold"
              aria-label={t('sendResetLink')}
            >
              {t('sendResetLink')}
            </Button>
          </VStack>
        </Box>

        {/* Back to Login Link */}
        <Text textAlign="center" fontSize="sm" color="fg.muted">
          {t('rememberPassword')}{' '}
          <Link
            href="/login"
            style={{
              color: 'var(--chakra-colors-accent)',
              fontWeight: '600',
              display: 'inline-flex',
              alignItems: 'center',
              minHeight: '44px',
              // 44 px wide too: a short word „Влезте“ renders 43 px with Linux fonts.
              minWidth: '44px',
              justifyContent: 'center',
            }}
          >
            {t('backToLogin')}
          </Link>
        </Text>
      </VStack>
    </Container>
  );
}
