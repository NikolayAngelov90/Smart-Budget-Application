'use client';

/** The page shown instead of a page: not found, or failed to render. */

import NextLink from 'next/link';
import { Button, Container, Heading, HStack, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

interface StatusPageProps {
  kind: 'notFound' | 'error';
  /** Renders the page again. Only where trying again can help. */
  onRetry?: () => void;
}

export function StatusPage({ kind, onRetry }: StatusPageProps) {
  const t = useTranslations('pages');
  const tCommon = useTranslations('common');
  return (
    <Container as="main" maxW="container.sm" py={20}>
      <VStack spacing={4} textAlign="center">
        <Heading as="h1" size="lg" color="fg">
          {t(`${kind}Title`)}
        </Heading>
        <Text color="fg.muted">{t(`${kind}Body`)}</Text>
        <HStack spacing={3} pt={2} flexWrap="wrap" justify="center">
          {onRetry && (
            <Button colorScheme="brand" onClick={onRetry}>
              {tCommon('retry')}
            </Button>
          )}
          <Button
            as={NextLink}
            href="/"
            variant={onRetry ? 'outline' : 'solid'}
            colorScheme="brand"
          >
            {t('goHome')}
          </Button>
        </HStack>
      </VStack>
    </Container>
  );
}
