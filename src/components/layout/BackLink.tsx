'use client';

/**
 * The way back at the top of a page: a 44 px target with the app's focus ring (the browser's own is
 * near-invisible on the dark canvas). Every sub-page has it (SubPageShell); since 17-12 so do, on a
 * phone only, the pages that open from home and have no tab of their own: the installed app on an
 * iPhone has no browser back button.
 */

import { HStack, Text, type StackProps } from '@chakra-ui/react';
import { ChevronLeftIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';

interface BackLinkProps extends Pick<StackProps, 'mb'> {
  href: string;
  /** The page it goes to, already translated ("Settings"). */
  label: string;
  /** Accessible name when it says more than the label ("Back to household"). */
  ariaLabel?: string;
  /** Not shown from `md` up, where the sidebar lists the page. */
  phoneOnly?: boolean;
}

export function BackLink({ href, label, ariaLabel, phoneOnly = false, mb }: BackLinkProps) {
  return (
    <HStack
      as={NextLink}
      href={href}
      spacing={1}
      color="fg.muted"
      fontSize="sm"
      fontWeight="medium"
      mb={mb}
      minH="44px"
      display={phoneOnly ? { base: 'inline-flex', md: 'none' } : 'inline-flex'}
      alignSelf="flex-start"
      alignItems="center"
      _hover={{ color: 'accent' }}
      _focusVisible={{ boxShadow: 'focus', outline: 'none', borderRadius: 'md' }}
      aria-label={ariaLabel}
    >
      <ChevronLeftIcon boxSize={5} />
      <Text>{label}</Text>
    </HStack>
  );
}
