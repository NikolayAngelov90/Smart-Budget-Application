'use client';

/**
 * Settings index — Story 16.8
 *
 * Was a single 1214-line page of ~12 stacked cards, where feature content (the
 * values plan, achievements) sat above the user's own account info and the two
 * halves of "how the app contacts you" lived in different cards. It is now a
 * short index; each group owns a route and renders through `SettingsSubPage`.
 *
 * The old "Manage" card linking to Categories/Goals is deliberately gone —
 * both are in the desktop sidebar and the mobile More sheet, so it was a
 * duplicate path into the same screens.
 */

import { Container, Heading, VStack } from '@chakra-ui/react';
import {
  AtSignIcon,
  BellIcon,
  DownloadIcon,
  InfoOutlineIcon,
  LockIcon,
  MoonIcon,
  SettingsIcon,
  StarIcon,
} from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import type { ComponentType } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { HubRow, HubRowGroup } from '@/components/layout/HubRow';
import { DangerZoneSection } from '@/components/settings/sections/DangerZoneSection';

interface SettingsGroup {
  href: string;
  /** i18n keys (settings namespace) */
  labelKey: string;
  /** Absent while a row's description waits for an approved text (17-5: Personalization). */
  descriptionKey?: string;
  icon: ComponentType;
}

/**
 * Order is deliberate: the user's own account first, then how the app LOOKS,
 * then how it BEHAVES, then what it SENDS, then their data, then security, then
 * legal. Destructive actions sit apart at the very end.
 */
const GROUPS: SettingsGroup[] = [
  {
    href: '/settings/account',
    labelKey: 'accountInformation',
    descriptionKey: 'accountSummary',
    icon: AtSignIcon,
  },
  {
    href: '/settings/appearance',
    labelKey: 'appearanceHeading',
    descriptionKey: 'appearanceSummary',
    icon: MoonIcon,
  },
  {
    href: '/settings/preferences',
    labelKey: 'preferences',
    descriptionKey: 'preferencesSummary',
    icon: SettingsIcon,
  },
  {
    href: '/settings/notifications',
    labelKey: 'notificationsHeading',
    descriptionKey: 'notificationsSummary',
    icon: BellIcon,
  },
  {
    href: '/settings/personalization',
    labelKey: 'personalizationHeading',
    // „Функции и постижения“ became false when the achievements moved to /budgets (17-5); the
    // new summary waits for Niki's approval, and until then the row shows its title alone.
    icon: StarIcon,
  },
  {
    href: '/settings/data',
    labelKey: 'exportData',
    descriptionKey: 'dataSummary',
    icon: DownloadIcon,
  },
  {
    href: '/settings/security',
    labelKey: 'privacyAndSecurity',
    descriptionKey: 'securitySummary',
    icon: LockIcon,
  },
  {
    href: '/settings/about',
    labelKey: 'aboutHeading',
    descriptionKey: 'aboutSummary',
    icon: InfoOutlineIcon,
  },
];

export default function SettingsPage() {
  const t = useTranslations('settings');

  return (
    <AppLayout>
      <Container maxW="container.md" py={{ base: 4, md: 8 }}>
        <VStack spacing={6} align="stretch">
          <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight">
            {t('title')}
          </Heading>

          <HubRowGroup>
            {GROUPS.map((group) => (
              <HubRow
                key={group.href}
                href={group.href}
                icon={group.icon}
                title={t(group.labelKey)}
                description={group.descriptionKey ? t(group.descriptionKey) : undefined}
              />
            ))}
          </HubRowGroup>

          <DangerZoneSection />
        </VStack>
      </Container>
    </AppLayout>
  );
}
