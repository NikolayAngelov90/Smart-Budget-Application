'use client';

/**
 * Login Page - Email/Password + Social Login
 * Story 2.2: Social Login (Google and GitHub)
 * Story 2.3: Login with Email/Password
 *
 * Implements user login with:
 * - Email/password authentication
 * - Google and GitHub OAuth
 * - Supabase Auth integration
 * - Chakra UI styling (Trust Blue theme)
 * - Full accessibility (WCAG 2.1 Level A)
 * - Responsive design (mobile-first)
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  InputGroup,
  InputRightElement,
  IconButton,
  useToast,
  Divider,
  AbsoluteCenter,
} from '@chakra-ui/react';
import { ViewIcon, ViewOffIcon } from '@chakra-ui/icons';
import { FaGithub } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { useTranslations } from 'next-intl';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { createClient } from '@/lib/supabase/client';
import { useForgetCachedData } from '@/lib/swr/useForgetCachedData';
import {
  currentReturnPath,
  forgetReturnPath,
  rememberReturnPath,
  returnQuery,
} from '@/lib/auth/routeAccess';

export default function LoginPage() {
  // Nobody is signed in here: the previous person's cached figures go (see the hook).
  useForgetCachedData();
  const router = useRouter();
  // The checked ?redirect=, carried to "Sign up" and "Forgot password" (review A6). Read after
  // mount: the server render has no window, and the links must match it first.
  const [returnPath, setReturnPath] = useState('');
  useEffect(() => setReturnPath(currentReturnPath('')), []);
  const toast = useToast();
  const supabase = createClient();
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');

  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{
    email?: string;
    password?: string;
  }>({});

  // Handle email/password login
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Clear previous errors
    setErrors({});

    // Basic validation
    const newErrors: { email?: string; password?: string } = {};
    if (!email) {
      newErrors.email = t('emailRequired');
    } else if (!/\S+@\S+\.\S+/.test(email)) {
      newErrors.email = t('emailInvalid');
    }
    if (!password) newErrors.password = t('passwordRequired');

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        // Specific error handling for different scenarios
        let errorDescription = tCommon('networkTryAgain');

        if (error.message === 'Invalid login credentials') {
          errorDescription = t('invalidCredentials');
        } else if (
          error.message === 'Email not confirmed' ||
          error.message.includes('not verified') ||
          error.message.includes('confirm your email')
        ) {
          errorDescription = t('verifyEmailFirst');
        }

        toast({
          title: t('loginFailedTitle'),
          description: errorDescription,
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
        setIsLoading(false);
        return;
      }

      // Success - redirect to the requested path (e.g. a /join invite link) or home
      toast({
        title: t('welcomeBackTitle'),
        description: t('welcomeBackBody'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });

      // Back where they were going (the checked ?redirect=); a return path left by an abandoned
      // Google attempt is not this sign-in's (review P9).
      forgetReturnPath();
      router.push(currentReturnPath());
      router.refresh();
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

  // Handle social login (Google and GitHub)
  const handleSocialLogin = async (provider: 'google' | 'github') => {
    try {
      // Google leaves the site: /auth/callback reads the return path from a cookie.
      rememberReturnPath(currentReturnPath(''));
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        toast({
          title: t('authFailedTitle'),
          description:
            error.message === 'Authorization cancelled'
              ? t('authCancelled')
              : tCommon('networkTryAgain'),
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
      }
    } catch {
      toast({
        title: t('unexpectedErrorTitle'),
        description: tCommon('networkTryAgain'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  return (
    <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
      <VStack spacing={8} align="stretch">
        {/* Header */}
        <VStack spacing={2} textAlign="center">
          <Heading as="h1" size={{ base: 'xl', md: '2xl' }} color="fg" fontWeight="bold">
            {t('loginTitle')}
          </Heading>
          <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
            {t('loginSubtitle')}
          </Text>
        </VStack>

        {/* Social Login Buttons */}
        <VStack spacing={3} align="stretch">
          <Button
            size="lg"
            variant="outline"
            leftIcon={<FcGoogle />}
            onClick={() => handleSocialLogin('google')}
            borderColor="border.strong"
            _hover={{ bg: 'surface.hover', borderColor: 'accent' }}
            minH="44px"
            fontWeight="medium"
            aria-label={t('continueWithGoogle')}
          >
            {t('continueWithGoogle')}
          </Button>
          <Button
            size="lg"
            variant="outline"
            leftIcon={<FaGithub />}
            onClick={() => handleSocialLogin('github')}
            borderColor="border.strong"
            _hover={{ bg: 'surface.hover', borderColor: 'accent' }}
            minH="44px"
            fontWeight="medium"
            aria-label={t('continueWithGitHub')}
          >
            {t('continueWithGitHub')}
          </Button>
        </VStack>

        {/* Divider with "or" text */}
        <Box position="relative" padding="4">
          <Divider />
          <AbsoluteCenter bg="canvas" px="4">
            <Text fontSize="sm" color="fg.subtle" fontWeight="medium">
              {t('orContinueWithEmail')}
            </Text>
          </AbsoluteCenter>
        </Box>

        {/* Login Form */}
        <Box
          as="form"
          onSubmit={handleSubmit}
          bg="surface"
          p={{ base: '6', md: '8' }}
          borderRadius="xl"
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

            {/* Password Field */}
            <FormControl isInvalid={!!errors.password} isRequired>
              <FormLabel htmlFor="password" fontSize="sm" fontWeight="medium">
                {t('passwordLabel')}
              </FormLabel>
              <InputGroup size="lg">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('loginPasswordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label={t('passwordLabel')}
                  aria-required="true"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  autoComplete="current-password"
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
              {errors.password && (
                <FormErrorMessage id="password-error" color="danger.fg" fontSize="sm">
                  {errors.password}
                </FormErrorMessage>
              )}
            </FormControl>

            {/* Forgot Password Link */}
            <Box display="flex" justifyContent="flex-end" alignItems="center">
              <Link
                href={`/forgot-password${returnQuery(returnPath)}`}
                style={{
                  color: 'var(--chakra-colors-accent)',
                  fontSize: '14px',
                  fontWeight: '600',
                  display: 'inline-flex',
                  alignItems: 'center',
                  minHeight: '44px',
                  // 44 px wide too: a short word „Влезте“ renders 43 px with Linux fonts.
                  minWidth: '44px',
                  justifyContent: 'center',
                }}
              >
                {t('forgotPasswordLink')}
              </Link>
            </Box>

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
              loadingText={t('signingIn')}
              isDisabled={!email || !password}
              minH="44px"
              w="full"
              fontWeight="semibold"
              aria-label={t('signIn')}
            >
              {t('signIn')}
            </Button>
          </VStack>
        </Box>

        {/* Signup Link */}
        <Text textAlign="center" fontSize="sm" color="fg.muted">
          {t('noAccount')}{' '}
          <Link
            href={`/signup${returnQuery(returnPath)}`}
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
            {t('signUpLink')}
          </Link>
        </Text>
      </VStack>
    </Container>
  );
}
