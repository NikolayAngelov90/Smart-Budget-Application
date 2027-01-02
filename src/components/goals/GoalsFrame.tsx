'use client';

/**
 * The frame of Цели (17-8): the title and three tabs, each with its own address (Цели /goals,
 * Желания /goals/wishlist, Симулатор /goals/what-if). They are links, so the back button, a saved
 * address, the keyboard (Tab, Enter) and a screen reader ("current page") work without more code.
 */

import { Box, Container, Flex, Heading, Link as ChakraLink } from '@chakra-ui/react';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ENLARGED_PAGE, PAGE_CONTAINER } from '@/lib/utils/largeText';

const TABS = [
  { key: 'goals', href: '/goals' },
  { key: 'wishlist', href: '/goals/wishlist' },
  { key: 'whatIf', href: '/goals/what-if' },
] as const;

/** With enlarged text a button takes the lines it needs. */
export const WRAPPING_BUTTONS = {
  [ENLARGED_PAGE]: {
    '.chakra-button': { h: 'auto', minH: '44px', py: 1, whiteSpace: 'normal' },
  },
};

export function GoalsFrame({ children }: { children: React.ReactNode }) {
  const t = useTranslations('goals');
  const pathname = usePathname();
  return (
    <Container maxW="container.xl" px={{ base: 0, md: 6 }} py={{ base: 0, md: 8 }}>
      <Box sx={{ ...PAGE_CONTAINER, ...WRAPPING_BUTTONS }}>
        <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight" mb={3}>
          {t('title')}
        </Heading>
        {/* With enlarged text the tabs take two rows: none is cut off. */}
        <Flex
          as="nav"
          aria-label={t('title')}
          flexWrap="wrap"
          gap={1}
          p={1}
          mb={5}
          maxW="32.5rem"
          bg="surface.sunken"
          borderRadius="xl"
        >
          {TABS.map(({ key, href }) => (
            <ChakraLink
              key={href}
              as={NextLink}
              href={href}
              aria-current={pathname === href ? 'page' : undefined}
              flex="1 1 auto"
              display="flex"
              alignItems="center"
              justifyContent="center"
              minH="44px"
              px={3}
              borderRadius="lg"
              fontSize="sm"
              fontWeight={600}
              whiteSpace="nowrap"
              color="fg.muted"
              _hover={{ color: 'fg', textDecoration: 'none' }}
              _focusVisible={{ boxShadow: 'focus', outline: 'none' }}
              _activeLink={{ bg: 'surface', color: 'fg', boxShadow: 'sm' }}
            >
              {t(`tab.${key}`)}
            </ChakraLink>
          ))}
        </Flex>
        {children}
      </Box>
    </Container>
  );
}
