'use client';

/**
 * HouseholdInvites — Story 13.2
 *
 * Admin-only: invite members by email, and manage pending invitations
 * (copy the shareable accept link, revoke). Rendered inside HouseholdSection
 * only when the current user is the household admin.
 */

import { useState } from 'react';
import {
  Box,
  VStack,
  HStack,
  Stack,
  Heading,
  Text,
  Input,
  Button,
  IconButton,
  Badge,
  Divider,
  useToast,
} from '@chakra-ui/react';
import { CopyIcon, CloseIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useInvitations } from '@/lib/hooks/useInvitations';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom, ShownError } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

export function HouseholdInvites() {
  const t = useTranslations('invitations');
  const toast = useToast();
  const errorText = useErrorText();
  const { invitations, mutate } = useInvitations();
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pending = invitations.filter((inv) => inv.status === 'pending');

  const handleInvite = async () => {
    const trimmed = email.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      if (!response.ok) {
        if (response.status === 409) throw new ShownError(t('alreadyInvited'));
        throw await apiErrorFrom(response);
      }
      setEmail('');
      await mutate();
      toast({ title: t('invited'), status: 'success', duration: 3000, isClosable: true });
    } catch (error) {
      toast({
        title: errorText(error, t('inviteFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      const response = await fetch(`/api/invitations/${id}`, { method: 'DELETE' });
      if (!response.ok) throw await apiErrorFrom(response);
      await mutate();
      toast({ title: t('revoked'), status: 'success', duration: 2500, isClosable: true });
    } catch (error) {
      toast({
        title: errorText(error, t('revokeFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const handleCopy = async (link: string | undefined) => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: t('linkCopied'), status: 'success', duration: 2000, isClosable: true });
    } catch {
      toast({ title: t('copyFailed'), status: 'error', duration: 3000, isClosable: true });
    }
  };

  return (
    <Box>
      <Divider my={2} />
      <Heading as="h3" size="sm" color="fg" mb={2}>
        {t('heading')}
      </Heading>

      <Stack direction={{ base: 'column', sm: 'row' }} spacing={2} mb={pending.length > 0 ? 4 : 0}>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('emailPlaceholder')}
          maxLength={254}
          aria-label={t('emailPlaceholder')}
          minH={{ base: '44px', sm: '40px' }}
        />
        <Button
          colorScheme="brand"
          onClick={handleInvite}
          isLoading={isSubmitting}
          spinner={<LocalizedSpinner />}
          loadingText={t('sending')}
          isDisabled={!email.trim()}
          flexShrink={0}
          minH={{ base: '44px', sm: '40px' }}
        >
          {t('send')}
        </Button>
      </Stack>

      {pending.length > 0 && (
        <VStack align="stretch" spacing={2}>
          <Text fontSize="xs" color="fg.subtle" textTransform="uppercase" fontWeight="semibold">
            {t('pendingTitle')}
          </Text>
          {pending.map((inv) => (
            <HStack key={inv.id} justify="space-between" align="center" py={1}>
              <VStack align="flex-start" spacing={0} flex={1} minW={0}>
                <Text fontSize="sm" color="fg" isTruncated maxW="full">
                  {inv.email}
                </Text>
                {inv.isExpired ? (
                  <Badge colorScheme="paper" fontSize="10px">
                    {t('expired')}
                  </Badge>
                ) : (
                  <Text fontSize="xs" color="fg.subtle">
                    {t('expires')}
                  </Text>
                )}
              </VStack>
              <HStack spacing={1} flexShrink={0}>
                <IconButton
                  aria-label={t('copyLink')}
                  icon={<CopyIcon />}
                  size="sm"
                  variant="ghost"
                  onClick={() => handleCopy(inv.acceptLink)}
                />
                <IconButton
                  aria-label={t('revoke')}
                  icon={<CloseIcon />}
                  size="sm"
                  variant="ghost"
                  colorScheme="red"
                  onClick={() => handleRevoke(inv.id)}
                />
              </HStack>
            </HStack>
          ))}
        </VStack>
      )}
    </Box>
  );
}
