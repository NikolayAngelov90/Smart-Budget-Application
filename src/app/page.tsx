'use client';

/**
 * Home Page
 * Story 2.6: First-Time User Onboarding
 * Story 11.1: Streamlined Onboarding Flow (Phase 2)
 *
 * Main landing page that serves both authenticated and unauthenticated users.
 * Implements first-time user onboarding.
 *
 * There is no inactivity logout: its dialog and timer were not mounted anywhere after story 5-1
 * (2025-11-24), and Niki decided on 2026-12-23 to delete them rather than bring them back. A
 * shared or lost device is signed out from Settings → Security (revoke device access).
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Container, Heading, Text, Button, VStack, HStack, useToast } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { OnboardingModal } from '@/components/common/OnboardingModal';
import type { User } from '@supabase/supabase-js';
import { logger } from '@/lib/utils/logger';

export default function Home() {
  const supabase = createClient();
  const router = useRouter();
  const toast = useToast();
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Check authentication status and redirect to dashboard if authenticated
  useEffect(() => {
    const checkUser = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      setUser(currentUser);
      setLoading(false);

      // Story 5.1: Redirect authenticated users to dashboard
      if (currentUser) {
        const onboardingCompleted = currentUser.user_metadata?.onboarding_completed === true;

        if (!onboardingCompleted) {
          setShowOnboarding(true);
        } else {
          // Redirect to dashboard (default landing page for authenticated users)
          router.push('/dashboard');
        }
      }
    };

    checkUser();

    // Listen for auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => {
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase.auth]);

  // Story 11.1: Handle onboarding completion with profile data
  const handleOnboardingComplete = async (data: {
    displayName?: string;
    currencyFormat: string;
  }) => {
    setShowOnboarding(false);

    // Save display name, currency, and onboarding_completed to user profile (dual storage consistency)
    try {
      const response = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: data.displayName || undefined,
          preferences: { currency_format: data.currencyFormat, onboarding_completed: true },
        }),
      });

      if (!response.ok) {
        console.error('Failed to save profile preferences');
      }
    } catch (err) {
      console.error('Failed to save profile preferences:', err);
    }

    // Update user metadata to mark onboarding as complete
    const { error } = await supabase.auth.updateUser({
      data: { onboarding_completed: true },
    });

    if (error) {
      console.error('Failed to update onboarding status:', error);
    }

    // Story 11.1 AC#6: Initialize progressive disclosure state (ADR-022)
    await initializeFeatureState();

    toast({
      title: t('welcomeAboardTitle'),
      description: t('welcomeAboardBody'),
      status: 'success',
      duration: 3000,
      isClosable: true,
    });

    router.push('/dashboard');
  };

  // Handle onboarding skip
  const handleOnboardingSkip = async () => {
    setShowOnboarding(false);

    // Still mark as completed even if skipped (dual storage: auth metadata + DB preferences).
    // Neither failure blocks the way to the dashboard: auth metadata is the ONLY
    // value read (the check above), so a failure there shows onboarding again on
    // the next visit, and the profile copy is never read for routing. Both are
    // logged so a failure is visible, not silent.
    const { error: metadataError } = await supabase.auth.updateUser({
      data: { onboarding_completed: true },
    });
    if (metadataError) {
      logger.warn('Onboarding', '[ONBOARDING_FLAG_SAVE_FAILED]', metadataError);
    }

    try {
      const response = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: { onboarding_completed: true } }),
      });
      if (!response.ok) {
        logger.warn('Onboarding', `[ONBOARDING_PREF_SAVE_FAILED] status ${response.status}`);
      }
    } catch (error) {
      logger.warn('Onboarding', '[ONBOARDING_PREF_SAVE_FAILED]', error);
    }

    // Story 11.1 AC#6: Initialize progressive disclosure state even on skip
    await initializeFeatureState();

    // Redirect to dashboard after skipping onboarding
    router.push('/dashboard');
  };

  // Story 11.1 AC#6: Create user_feature_state record for progressive disclosure
  const initializeFeatureState = async () => {
    if (!user) return;
    try {
      const { error: featureStateError } = await supabase.from('user_feature_state').upsert(
        {
          user_id: user.id,
          transactions_count: 0,
          days_active: 0,
          features_unlocked: [],
        },
        { onConflict: 'user_id' }
      );

      if (featureStateError) {
        console.error('Failed to initialize feature state:', featureStateError);
      }
    } catch (err) {
      console.error('Failed to initialize feature state:', err);
    }
  };

  // Extract default display name from OAuth metadata
  const defaultDisplayName = user?.user_metadata?.full_name || user?.user_metadata?.name || '';

  // Show onboarding modal if user is authenticated but hasn't completed onboarding
  if (!loading && user && showOnboarding) {
    return (
      <OnboardingModal
        isOpen={showOnboarding}
        onComplete={handleOnboardingComplete}
        onSkip={handleOnboardingSkip}
        defaultDisplayName={defaultDisplayName}
      />
    );
  }

  // Authenticated users with completed onboarding are redirected to dashboard
  if (!loading && user) {
    return null; // Redirecting to dashboard
  }

  // Unauthenticated user view (loading or not logged in)
  return (
    <Container maxW="container.xl" py={20}>
      <VStack spacing={8} align="center">
        <Heading as="h1" size="2xl" textAlign="center" color="accent">
          {tCommon('appName')}
        </Heading>
        <Text fontSize="xl" textAlign="center" color="fg.muted">
          {t('landingTagline')}
        </Text>
        {loading ? (
          <Text color="fg.subtle">{tCommon('loading')}</Text>
        ) : (
          <HStack spacing={4}>
            <Button as={Link} href="/login" colorScheme="brand" size="lg">
              {t('landingLogin')}
            </Button>
            <Button
              as={Link}
              href="/signup"
              variant="outline"
              borderColor="accent"
              color="accent"
              size="lg"
            >
              {t('landingSignUp')}
            </Button>
          </HStack>
        )}
      </VStack>
    </Container>
  );
}
