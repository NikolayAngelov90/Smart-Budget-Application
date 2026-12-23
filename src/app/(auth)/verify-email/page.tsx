'use client';

/**
 * Email Verification Waiting Page
 * Story 2.1: User Registration with Email/Password
 *
 * Displays after successful signup, prompting user to check their email
 */

import Link from 'next/link';
import { Box, Container, Heading, Text, VStack, Button } from '@chakra-ui/react';
import { CheckCircleIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';

export default function VerifyEmailPage() {
  const t = useTranslations('auth');
  return (
    <Container maxW="md" py={{ base: '12', md: '24' }} px={{ base: '4', md: '8' }}>
      <VStack spacing={8} align="stretch" textAlign="center">
        <Box>
          <CheckCircleIcon boxSize={16} color="income" mb={4} />
          <Heading as="h1" size="xl" color="fg" mb={4}>
            {t('checkEmailTitle')}
          </Heading>
          <Text color="fg.muted" fontSize="md" mb={2}>
            {t('verifySent')}
          </Text>
          <Text color="fg.subtle" fontSize="sm">
            {t('verifySpamHint')}
          </Text>
        </Box>

        <Box bg="accent.subtle" p={6} borderRadius="md" border="1px" borderColor="accent">
          <Text fontSize="sm" color="fg">
            <strong>{t('verifyNextTitle')}</strong>
            <br />
            {t('verifyStep1')}
            <br />
            {t('verifyStep2')}
            <br />
            {t('verifyStep3')}
          </Text>
        </Box>

        <Button
          as={Link}
          href="/login"
          size="lg"
          bg="accent"
          color="fg.onAccent"
          _hover={{ bg: 'accent.emphasis' }}
          minH="44px"
        >
          {t('goToLogin')}
        </Button>

        <Text fontSize="sm" color="fg.subtle">
          {t('verifyNotReceived')}{' '}
          <Link
            href="/signup"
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
            {t('signUpAgain')}
          </Link>
        </Text>
      </VStack>
    </Container>
  );
}
