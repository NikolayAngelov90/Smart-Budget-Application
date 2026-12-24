'use client';

/**
 * Signup Page - User Registration with Email/Password + Social Login
 * Story 2.1: User Registration with Email/Password
 * Story 2.2: Social Login (Google and GitHub)
 *
 * Implements email/password registration and social login with:
 * - React Hook Form + Zod validation
 * - Password strength meter
 * - Google and GitHub OAuth
 * - Supabase Auth integration
 * - Chakra UI styling (Trust Blue theme)
 * - Full accessibility (WCAG 2.1 Level A)
 * - Responsive design (mobile-first)
 */

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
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
  Progress,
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
import { useForgetCachedData } from '@/lib/swr/useForgetCachedData';
import { currentReturnPath, rememberReturnPath } from '@/lib/auth/routeAccess';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { createClient } from '@/lib/supabase/client';
import { emailLocaleData, isSupportedLocale } from '@/lib/auth/emailLocale';
import {
  PASSWORD_PROBLEM_KEY,
  passwordProblems,
  passwordStrength,
  serverPasswordRefusal,
  type StrengthLevel,
} from '@/lib/validation/password';

// Zod validation schema. Built with the page's translator, so every message a
// person reads comes from messages/{en,bg}.json.
type Translate = (key: string) => string;

function buildSignupSchema(t: Translate) {
  return z
    .object({
      email: z.string().email(t('emailInvalidFormat')),
      password: z.string().superRefine((password, ctx) => {
        const [first] = passwordProblems(password);
        if (first) ctx.addIssue({ code: 'custom', message: t(PASSWORD_PROBLEM_KEY[first]) });
      }),
      confirmPassword: z.string(),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: t('passwordsDoNotMatch'),
      path: ['confirmPassword'],
    });
}

type SignupFormData = z.infer<ReturnType<typeof buildSignupSchema>>;

const STRENGTH_KEY: Record<StrengthLevel, string> = {
  weak: 'strengthWeak',
  medium: 'strengthMedium',
  strong: 'strengthStrong',
};

const STRENGTH_SCHEME: Record<StrengthLevel, string> = {
  weak: 'red',
  medium: 'orange',
  strong: 'green',
};

const STRENGTH_SCORE: Record<StrengthLevel, number> = { weak: 33, medium: 66, strong: 100 };
const STRENGTH_COLOR: Record<StrengthLevel, string> = {
  weak: 'danger.fg',
  medium: 'warning.fg',
  strong: 'income',
};

function calculatePasswordStrength(password: string): {
  score: number;
  level: StrengthLevel;
  color: string;
} {
  const level = passwordStrength(password);
  return { score: STRENGTH_SCORE[level], level, color: STRENGTH_COLOR[level] };
}

export default function SignupPage() {
  // Nobody is signed in here: the previous person's cached figures go (see the hook).
  useForgetCachedData();
  const router = useRouter();
  const toast = useToast();
  const supabase = createClient();
  // The confirmation email is written in this language (src/lib/auth/emailLocale.ts).
  const pageLocale = useLocale();
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');
  const signupSchema = useMemo(() => buildSignupSchema(t), [t]);

  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState<{
    score: number;
    level: StrengthLevel | null;
    color: string;
  }>({
    score: 0,
    level: null,
    color: 'surface.sunken',
  });
  const strengthText = passwordStrength.level
    ? t('passwordStrength', { level: t(STRENGTH_KEY[passwordStrength.level]) })
    : '';

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isValid },
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
    mode: 'onChange',
  });

  const password = watch('password', '');

  // Update password strength as user types
  useEffect(() => {
    if (password) {
      const strength = calculatePasswordStrength(password);
      setPasswordStrength(strength);
    } else {
      setPasswordStrength({ score: 0, level: null, color: 'surface.sunken' });
    }
  }, [password]);

  // Handle form submission
  const onSubmit = async (data: SignupFormData) => {
    setIsLoading(true);

    try {
      // The confirm-email link comes back through /auth/callback: it reads the return path
      // from a cookie (in this browser; opened elsewhere, the link lands on the start page).
      rememberReturnPath(currentReturnPath(''));
      const { error } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: isSupportedLocale(pageLocale) ? emailLocaleData(pageLocale) : {},
        },
      });

      if (error) {
        // Handle specific Supabase errors
        const refusal = serverPasswordRefusal(error);
        if (refusal) {
          toast({
            title: t('registrationFailedTitle'),
            description: t(refusal),
            status: 'error',
            duration: 5000,
            isClosable: true,
          });
        } else if (error.message.includes('already registered')) {
          toast({
            title: t('emailTakenTitle'),
            description: t('emailTakenBody'),
            status: 'error',
            duration: 5000,
            isClosable: true,
          });
        } else if (error.message.includes('rate limit')) {
          toast({
            title: t('tooManyRequestsTitle'),
            description: t('tooManyRequestsBody'),
            status: 'warning',
            duration: 5000,
            isClosable: true,
          });
        } else {
          toast({
            title: t('registrationFailedTitle'),
            description: tCommon('networkTryAgain'),
            status: 'error',
            duration: 5000,
            isClosable: true,
          });
        }
        setIsLoading(false);
        return;
      }

      // Success case
      // Note: Default categories will be seeded after email verification
      // when the user is redirected through /auth/callback
      toast({
        title: t('accountCreatedTitle'),
        description: t('accountCreatedBody'),
        status: 'success',
        duration: 7000,
        isClosable: true,
      });

      // Redirect to email verification waiting page
      router.push('/verify-email');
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
            {t('signupTitle')}
          </Heading>
          <Text color="fg.muted" fontSize={{ base: 'sm', md: 'md' }}>
            {t('signupSubtitle')}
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

        {/* Signup Form */}
        <Box
          as="form"
          onSubmit={handleSubmit(onSubmit)}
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
                {...register('email')}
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
                  {errors.email.message}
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
                  placeholder={t('signupPasswordPlaceholder')}
                  {...register('password')}
                  aria-label={t('passwordLabel')}
                  aria-required="true"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : 'password-strength'}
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

              {/* Password Strength Meter */}
              {password && (
                <Box mt={2} id="password-strength">
                  <Progress
                    value={passwordStrength.score}
                    size="sm"
                    colorScheme={
                      passwordStrength.level ? STRENGTH_SCHEME[passwordStrength.level] : 'gray'
                    }
                    borderRadius="full"
                    aria-label={strengthText}
                  />
                  <Text fontSize="xs" color={passwordStrength.color} mt={1}>
                    {strengthText}
                  </Text>
                </Box>
              )}

              {errors.password && (
                <FormErrorMessage id="password-error" color="danger.fg" fontSize="sm">
                  {errors.password.message}
                </FormErrorMessage>
              )}

              <Text fontSize="xs" color="fg.subtle" mt={1}>
                {t('passwordRules')}
              </Text>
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
                  placeholder={t('confirmPasswordPlaceholder')}
                  {...register('confirmPassword')}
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
                  {errors.confirmPassword.message}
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
              isLoading={isLoading}
              spinner={<LocalizedSpinner />}
              loadingText={t('creatingAccount')}
              isDisabled={!isValid || isLoading}
              minH="44px"
              w="full"
              fontWeight="semibold"
              aria-label={t('createAccount')}
            >
              {t('createAccount')}
            </Button>
          </VStack>
        </Box>

        {/* Login Link */}
        <Text textAlign="center" fontSize="sm" color="fg.muted">
          {t('haveAccount')}{' '}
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
            {t('signInLink')}
          </Link>
        </Text>
      </VStack>
    </Container>
  );
}
