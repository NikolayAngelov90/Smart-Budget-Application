'use client';

import { SettingsSubPage } from '@/components/settings/SettingsSubPage';
import { AccountSection } from '@/components/settings/sections/AccountSection';
import { AccountNoticesCard } from '@/components/dashboard/AccountNoticesCard';

export default function AccountSectionPage() {
  return (
    <SettingsSubPage titleKey="accountInformation">
      {/* The notices' permanent home (17-6; spec section 4): the home page shows them in its
          attention slot, and here they stay until each is dismissed. */}
      <AccountNoticesCard />
      <AccountSection />
    </SettingsSubPage>
  );
}
