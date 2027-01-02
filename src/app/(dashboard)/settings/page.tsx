'use client';

/**
 * Settings index — Story 16.8
 *
 * Was a single 1214-line page of ~12 stacked cards, where feature content (the
 * values plan, achievements) sat above the user's own account info and the two
 * halves of "how the app contacts you" lived in different cards. It is now a
 * short index; each group owns a route and renders through `SettingsSubPage`.
 *
 * Категории is a row again since 17-12: the phone's bottom bar has no place for it, and the „Още“
 * sheet that had it is gone. Its other way there is /insights/categories.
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
import { CategoryIcon } from '@/components/icons/CategoryIcon';
import { HubRow, HubRowGroup } from '@/components/layout/HubRow';
import { DangerZoneSection } from '@/components/settings/sections/DangerZoneSection';

interface SettingsGroup {
  href: string;
  /** i18n keys (settings namespace) */
  labelKey: string;
  descriptionKey: string;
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
    // `from`: the page's back link then says „Настройки“ and comes back here (Niki, 2027-01-02).
    href: '/categories?from=settings',
    labelKey: 'manageCategories',
    descriptionKey: 'categoriesSummary',
    icon: CategoryIcon,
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
    // Niki 2026-12-25: keep „Функции и постижения“ (the achievements switch is still here).
    descriptionKey: 'personalizationSummary',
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
                description={t(group.descriptionKey)}
                // Two lines for a title or a description that needs them (360 px).
                valuePosition="wrap"
              />
            ))}
          </HubRowGroup>

          <DangerZoneSection />
        </VStack>
      </Container>
    </AppLayout>
  );
}
