'use client';

/**
 * Reset Password Page
 * Story 2.4: Password Reset Flow
 *
 * Implements password reset with:
 * - Token validation from URL
 * - New password input with validation (8+ chars, complexity)
 * - Password confirmation field
 * - Supabase password update
 * - Chakra UI styling (Trust Blue theme)
 * - Full accessibility (WCAG 2.1 Level A)
 * - Responsive design (mobile-first)
 */

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Box,
  Button,
  Container,
  FormControl,
  FormLabel,
  FormErrorMessage,
  FormHelperText,
  Heading,
  Input,
  Text,
  VStack,
  InputGroup,
  InputRightElement,
  IconButton,
  useToast,
  Alert,
  AlertIcon,
  AlertDescription,
} from '@chakra-ui/react';
import { ViewIcon, ViewOffIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { forgetReturnPath, readReturnPath, returnQuery } from '@/lib/auth/routeAccess';
import { createClient } from '@/lib/supabase/client';
import {
  PASSWORD_PROBLEM_KEY,
  passwordProblems,
  serverPasswordRefusal,
} from '@/lib/validation/password';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const toast = useToast();
  const supabase = createClient();
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');

  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [tokenError, setTokenError] = useState(false);
  const [errors, setErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});

  // Verify session on mount
  useEffect(() => {
    const checkSession = async () => {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      // If no session or error, the reset link may be invalid or expired
      if (error || !session) {
        // Check if there's an error in the URL (Supabase adds error params)
        const errorParam = searchParams.get('error');
        const errorDescription = searchParams.get('error_description');

        if (errorParam || errorDescription) {
          setTokenError(true);
        }
      }
    };

    checkSession();
  }, [searchParams, supabase.auth]);

  const validatePassword = (pwd: string): string | undefined => {
    if (!pwd) return t('passwordRequired');
    const [first] = passwordProblems(pwd);
    return first && t(PASSWORD_PROBLEM_KEY[first]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Clear previous errors
    setErrors({});

    // Validation
    const newErrors: { password?: string; confirmPassword?: string } = {};

    const passwordError = validatePassword(password);
    if (passwordError) {
      newErrors.password = passwordError;
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = t('confirmPasswordRequired');
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = t('passwordsDoNotMatch');
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsLoading(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password: password,
      });

      if (error) {
        // Handle specific errors
        let errorDescription = tCommon('networkTryAgain');
        const refusal = serverPasswordRefusal(error);

        if (refusal) {
          errorDescription = t(refusal);
        } else if (
          error.message.includes('expired') ||
          error.message.includes('invalid') ||
          error.message.includes('not found')
        ) {
          errorDescription = t('resetLinkInvalid');
          setTokenError(true);
        }

        toast({
          title: t('resetFailedTitle'),
          description: errorDescription,
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
        setIsLoading(false);
        return;
      }

      // Success
      toast({
        title: t('passwordUpdatedTitle'),
        description: t('passwordUpdatedBody'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });

      // Sign out to clear session and redirect to login
      await supabase.auth.signOut();

      // Redirect to login page, reloading: no request or cached figure survives (as the header).
      setTimeout(() => {
        // Back to /login with where the person was going, if the request remembered it (A6).
        const back = readReturnPath();
        forgetReturnPath();
        window.location.assign(`/login${returnQuery(back)}`);
      }, 1000);
    } catch {
      toast({
        title: t('unexpectedErrorTitle'),
        description: tCommon('networkTryAgain'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
      setIsLoading(false);
    }
  };

  // Show error state if token is invalid or expired
  if (tokenError) {
    return (
      <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
        <VStack spacing={8} align="stretch">
          {/* Header */}
          <VStack spacing={2} textAlign="center">
            <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
              {t('linkExpiredTitle')}
            </Heading>
            <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
              {t('linkExpiredSubtitle')}
            </Text>
          </VStack>

          {/* Error Alert */}
          <Alert
            status="error"
            variant="subtle"
            borderRadius="lg"
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
            textAlign="center"
            py={6}
          >
            <AlertIcon boxSize="40px" mr={0} />
            <AlertDescription mt={4} maxWidth="sm">
              {t('linkExpiredBody')}
            </AlertDescription>
          </Alert>

          {/* Action Buttons */}
          <VStack spacing={3}>
            <Button
              as={Link}
              href="/forgot-password"
              size="lg"
              bg="accent"
              color="fg.onAccent"
              _hover={{ bg: 'accent.emphasis' }}
              minH="44px"
              w="full"
              fontWeight="semibold"
            >
              {t('requestNewLink')}
            </Button>
            <Button
              as={Link}
              href="/login"
              size="lg"
              variant="outline"
              borderColor="border.strong"
              _hover={{ bg: 'surface.sunken' }}
              minH="44px"
              w="full"
              fontWeight="medium"
            >
              {t('backToLogin')}
            </Button>
          </VStack>
        </VStack>
      </Container>
    );
  }

  // Show password reset form
  return (
    <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
      <VStack spacing={8} align="stretch">
        {/* Header */}
        <VStack spacing={2} textAlign="center">
          <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
            {t('resetTitle')}
          </Heading>
          <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
            {t('resetSubtitle')}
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
            {/* New Password Field */}
            <FormControl isInvalid={!!errors.password} isRequired>
              <FormLabel htmlFor="password" fontSize="sm" fontWeight="medium">
                {t('newPasswordLabel')}
              </FormLabel>
              <InputGroup size="lg">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('newPasswordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label={t('newPasswordLabel')}
                  aria-required="true"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : 'password-helper'}
                  autoComplete="new-password"
                  _focus={{
                    borderColor: 'accent',
                    boxShadow: '0 0 0 1px var(--chakra-colors-accent)',
                  }}
                />
                <InputRightElement>
                  <IconButton
                    aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                    icon={showPassword ? <ViewOffIcon /> : <ViewIcon />}
                    onClick={() => setShowPassword(!showPassword)}
                    variant="ghost"
                    size="sm"
                    tabIndex={-1}
                  />
                </InputRightElement>
              </InputGroup>
              {errors.password ? (
                <FormErrorMessage id="password-error" color="danger.fg" fontSize="sm">
                  {errors.password}
                </FormErrorMessage>
              ) : (
                <FormHelperText id="password-helper" fontSize="xs" color="fg.subtle">
                  {t('passwordRules')}
                </FormHelperText>
              )}
            </FormControl>

            {/* Confirm Password Field */}
            <FormControl isInvalid={!!errors.confirmPassword} isRequired>
              <FormLabel htmlFor="confirmPassword" fontSize="sm" fontWeight="medium">
                {t('confirmPasswordLabel')}
              </FormLabel>
              <InputGroup size="lg">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder={t('confirmNewPasswordPlaceholder')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  aria-label={t('confirmPasswordLabel')}
                  aria-required="true"
                  aria-invalid={!!errors.confirmPassword}
                  aria-describedby={errors.confirmPassword ? 'confirm-password-error' : undefined}
                  autoComplete="new-password"
                  _focus={{
                    borderColor: 'accent',
                    boxShadow: '0 0 0 1px var(--chakra-colors-accent)',
                  }}
                />
                <InputRightElement>
                  <IconButton
                    aria-label={showConfirmPassword ? t('hidePassword') : t('showPassword')}
                    icon={showConfirmPassword ? <ViewOffIcon /> : <ViewIcon />}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    variant="ghost"
                    size="sm"
                    tabIndex={-1}
                  />
                </InputRightElement>
              </InputGroup>
              {errors.confirmPassword && (
                <FormErrorMessage id="confirm-password-error" color="danger.fg" fontSize="sm">
                  {errors.confirmPassword}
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
              loadingText={t('resetSubmitting')}
              isDisabled={!password || !confirmPassword}
              minH="44px"
              w="full"
              fontWeight="semibold"
              aria-label={t('resetSubmit')}
            >
              {t('resetSubmit')}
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

function ResetPasswordLoading() {
  const tCommon = useTranslations('common');
  return (
    <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
      <VStack spacing={8} align="stretch">
        <VStack spacing={2} textAlign="center">
          <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
            {tCommon('loading')}
          </Heading>
        </VStack>
      </VStack>
    </Container>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<ResetPasswordLoading />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
