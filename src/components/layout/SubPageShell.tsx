'use client';

/**
 * Shared chrome for an index-plus-sub-pages screen — Story 17.1.
 *
 * Extracted from `SettingsSubPage` (Story 16.8) so Household can reuse the exact
 * back affordance rather than grow a second copy of it. The link itself is
 * `BackLink` (17-12), which three more pages use on a phone.
 *
 * It takes RESOLVED STRINGS, not i18n keys, so it is not coupled to one
 * namespace — Settings resolves from `settings`, Household from
 * `householdDashboard`. It also does NOT render `AppLayout`: Settings supplies
 * that in `SettingsSubPage` (there is no `(dashboard)/layout.tsx`), while
 * Household supplies it in `src/app/household/layout.tsx`. Wrapping it here
 * would double-wrap one of them.
 */

import { Box, Container, Heading, Text, VStack } from '@chakra-ui/react';
import { BackLink } from './BackLink';

interface SubPageShellProps {
  /** Where the back link goes — the index this sub-page belongs to. */
  backHref: string;
  /** Visible back-link text, already translated (e.g. "Settings", "Household"). */
  backLabel: string;
  /** Accessible name for the back link, already translated. */
  backAriaLabel: string;
  /** Page title, already translated. Rendered as the page's only h1. */
  title: string;
  /** Optional one-line description under the title, already translated. */
  description?: string;
  children: React.ReactNode;
}

export function SubPageShell({
  backHref,
  backLabel,
  backAriaLabel,
  title,
  description,
  children,
}: SubPageShellProps) {
  return (
    <Container maxW="container.md" py={{ base: 4, md: 8 }}>
      <VStack spacing={6} align="stretch">
        <Box>
          <BackLink href={backHref} label={backLabel} ariaLabel={backAriaLabel} mb={3} />

          <Heading as="h1" size="lg" color="fg" fontFamily="heading" letterSpacing="tight">
            {title}
          </Heading>
          {description && (
            <Text color="fg.muted" mt={1}>
              {description}
            </Text>
          )}
        </Box>

        {children}
      </VStack>
    </Container>
  );
}
