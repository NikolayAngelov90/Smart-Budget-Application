'use client';

/**
 * Join Household page — Story 13.3
 *
 * Target of the invite link 13-2 generates (/join?token=…). Requires auth
 * (redirects to login and returns here). Validates the token server-side, shows
 * the household + Accept, or a clear error. Acceptance is server-side and email-bound.
 */

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Box,
  Button,
  Card,
  CardBody,
  Container,
  Heading,
  Text,
  VStack,
  Skeleton,
  useToast,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useSWRConfig } from 'swr';
import { createClient } from '@/lib/supabase/client';
import type { InvitationValidation } from '@/lib/services/invitationService';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

function JoinContent() {
  const t = useTranslations('join');
  const router = useRouter();
  const toast = useToast();
  // SCOPED mutate — the global `mutate` from 'swr' binds to SWR's own default
  // cache, not this app's localStorage provider, so it never revalidated the
  // household key after accepting an invite.
  const { mutate } = useSWRConfig();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [validation, setValidation] = useState<InvitationValidation | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const errorText = useErrorText();

  // Require auth; send to login and return to this exact link afterward.
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        const returnTo = `/join?token=${encodeURIComponent(token)}`;
        router.replace(`/login?redirect=${encodeURIComponent(returnTo)}`);
        return;
      }
      setCheckingAuth(false);
    });
  }, [router, token]);

  // Validate the token (read-only) once authenticated.
  useEffect(() => {
    if (checkingAuth) return;
    if (!token) {
      setValidation({ valid: false, reason: 'invalid' });
      return;
    }
    fetch(`/api/invitations/accept?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((json) =>
        setValidation((json?.data as InvitationValidation) ?? { valid: false, reason: 'invalid' })
      )
      .catch(() => setValidation({ valid: false, reason: 'invalid' }));
  }, [checkingAuth, token]);

  const handleAccept = useCallback(async () => {
    setIsAccepting(true);
    try {
      const response = await fetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      await mutate('/api/households');
      toast({ title: t('joined'), status: 'success', duration: 3000, isClosable: true });
      router.push('/settings');
    } catch (error) {
      toast({
        title: errorText(error, t('acceptFailed')),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
      setIsAccepting(false);
    }
  }, [token, router, toast, t, mutate, errorText]);

  const reasonMessage = (reason: InvitationValidation['reason']): string => {
    switch (reason) {
      case 'not_pending':
        return t('errorUsed');
      case 'expired':
        return t('errorExpired');
      case 'email_mismatch':
        return t('errorEmailMismatch');
      case 'already_in_household':
        return t('errorAlreadyMember');
      default:
        return t('errorInvalid');
    }
  };

  return (
    <Container maxW="md" py={16}>
      <Card>
        <CardBody>
          <VStack spacing={5} align="stretch">
            <Heading as="h1" size="lg" color="fg">
              {t('title')}
            </Heading>

            {checkingAuth || validation === null ? (
              <Skeleton height="80px" borderRadius="md" />
            ) : validation.valid ? (
              <>
                <Text color="fg">
                  {t('invitePrompt', { household: validation.householdName ?? t('aHousehold') })}
                </Text>
                <Button
                  colorScheme="brand"
                  onClick={handleAccept}
                  isLoading={isAccepting}
                  spinner={<LocalizedSpinner />}
                  loadingText={t('joining')}
                  size="lg"
                >
                  {t('accept')}
                </Button>
              </>
            ) : (
              <>
                <Box
                  bg="danger.subtle"
                  border="1px"
                  borderColor="danger.fg"
                  borderRadius="md"
                  p={4}
                >
                  <Text color="danger.fg">{reasonMessage(validation.reason)}</Text>
                </Box>
                <Button as="a" href="/dashboard" variant="outline">
                  {t('goToDashboard')}
                </Button>
              </>
            )}
          </VStack>
        </CardBody>
      </Card>
    </Container>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <Container maxW="md" py={16}>
          <Skeleton height="200px" borderRadius="md" />
        </Container>
      }
    >
      <JoinContent />
    </Suspense>
  );
}
