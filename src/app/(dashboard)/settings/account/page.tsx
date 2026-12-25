'use client';

import { Heading } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { SettingsSubPage } from '@/components/settings/SettingsSubPage';
import { AccountSection } from '@/components/settings/sections/AccountSection';
import { AccountNoticesCard } from '@/components/dashboard/AccountNoticesCard';
import { useAccountNotices } from '@/lib/hooks/useAccountNotices';

/**
 * The notices' permanent home (17-6; spec section 4): the home page shows them in its attention
 * slot, and here they stay, under „Известия за акаунта“, until each is dismissed. The title only
 * when there are any (the card itself renders nothing without them).
 */
function AccountNotices() {
  const t = useTranslations('settings');
  const { notices } = useAccountNotices();
  if (notices.length === 0) return null;
  return (
    <>
      <Heading as="h2" fontSize={{ base: '1.125rem', md: '1.25rem' }} color="fg" mb={3}>
        {t('accountNotices')}
      </Heading>
      <AccountNoticesCard />
    </>
  );
}

export default function AccountSectionPage() {
  return (
    <SettingsSubPage titleKey="accountInformation">
      <AccountNotices />
      <AccountSection />
    </SettingsSubPage>
  );
}
