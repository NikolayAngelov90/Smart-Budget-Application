'use client';

/**
 * PendingInviteBanner — Story 13.2 follow-up (in-app invite delivery)
 *
 * Shows the authenticated user any pending household invitation addressed to them, with an
 * Accept button — so they no longer depend on the admin manually sharing the link. Rendered
 * in HouseholdSection's empty state (a user with a household can't accept another).
 */

import { useState } from 'react';
import { Box, VStack, HStack, Text, Button, useToast } from '@chakra-ui/react';
import { useSWRConfig } from 'swr';
import { useTranslations } from 'next-intl';
import { useMyInvitations } from '@/lib/hooks/useMyInvitations';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom, hasErrorCode } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

export function PendingInviteBanner() {
  // SCOPED mutate. The global `mutate` from 'swr' binds to SWR's own default
  // cache while every hook here reads the localStorage provider, so these
  // revalidations were no-ops (15-1).
  const { mutate: globalMutate } = useSWRConfig();

  const t = useTranslations('invitations');
  const toast = useToast();
  const errorText = useErrorText();
  const { invitations, isLoading, mutate } = useMyInvitations();
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  if (isLoading || invitations.length === 0) return null;

  const handleAccept = async (id: string, token: string) => {
    setAcceptingId(id);
    try {
      const response = await fetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) throw await apiErrorFrom(response);
      await mutate();
      await globalMutate('/api/households'); // the user now belongs to a household
      toast({ title: t('joinedSuccess'), status: 'success', duration: 3000, isClosable: true });
    } catch (error) {
      toast({
        title: errorText(error, t('acceptFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
      // Joined or created one elsewhere since this page was read: show it, not the invitations.
      if (hasErrorCode(error, 'ALREADY_IN_HOUSEHOLD')) await globalMutate('/api/households');
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <VStack align="stretch" spacing={2}>
      {invitations.map((inv) => (
        <Box
          key={inv.id}
          borderWidth="1px"
          borderColor="accent"
          bg="accent.subtle"
          borderRadius="md"
          p={3}
        >
          <HStack justify="space-between" align="center" flexWrap="wrap" gap={2}>
            <Text fontSize="sm" color="fg">
              {inv.householdName
                ? t('invitedToJoin', { household: inv.householdName })
                : t('invitedToJoinNoName')}
            </Text>
            <Button
              size="sm"
              colorScheme="brand"
              onClick={() => handleAccept(inv.id, inv.token)}
              isLoading={acceptingId === inv.id}
              // One at a time: a person is in one household only.
              isDisabled={acceptingId !== null}
              spinner={<LocalizedSpinner />}
              loadingText={t('joining')}
              flexShrink={0}
            >
              {t('acceptCta')}
            </Button>
          </HStack>
        </Box>
      ))}
    </VStack>
  );
}
